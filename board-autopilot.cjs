// Kanban Otonom Görev Planlayıcı ve Yürütücü (Sıralı + Bilgisayar Saatli Zamanlama + Oturum Zinciri).
'use strict';

const TICK_MS = 10_000;
const VALID_TRIGGERS = new Set(['sequential', 'scheduled', 'manual']);
const VALID_KINDS = new Set(['normal', 'agent', 'team']);
const VALID_SESSION_POLICIES = new Set(['new', 'previous', 'existing']);
const VALID_DEPTHS = new Set(['hızlı', 'dengeli', 'derin']);

function sortLaneTasks(tasks, status = 'Yapılacak') {
  const indexed = [];
  for (let i = 0; i < (tasks || []).length; i++) {
    const t = tasks[i];
    if (t && t.status === status) indexed.push({ t, i });
  }
  indexed.sort((a, b) => {
    const pinDiff = Number(Boolean(b.t.pinned)) - Number(Boolean(a.t.pinned));
    if (pinDiff) return pinDiff;
    const aHas = Number.isFinite(a.t.boardOrder);
    const bHas = Number.isFinite(b.t.boardOrder);
    if (aHas && bHas && a.t.boardOrder !== b.t.boardOrder) return a.t.boardOrder - b.t.boardOrder;
    if (aHas !== bHas) return aHas ? 1 : -1;
    return b.i - a.i;
  });
  return indexed.map(x => x.t);
}

function normalizeTaskAutopilot(raw = {}, fallback = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : {};
  const trigger = VALID_TRIGGERS.has(src.trigger) ? src.trigger : (VALID_TRIGGERS.has(fb.trigger) ? fb.trigger : 'sequential');
  const kind = VALID_KINDS.has(src.kind) ? src.kind : (VALID_KINDS.has(fb.kind) ? fb.kind : 'normal');
  const sessionPolicy = VALID_SESSION_POLICIES.has(src.sessionPolicy)
    ? src.sessionPolicy
    : (VALID_SESSION_POLICIES.has(fb.sessionPolicy) ? fb.sessionPolicy : 'new');
  const scheduledNum = Number(src.scheduledAt ?? fb.scheduledAt ?? 0);
  const scheduledAt = trigger === 'scheduled' && Number.isFinite(scheduledNum) && scheduledNum > 0 ? Math.floor(scheduledNum) : 0;
  return {
    trigger,
    scheduledAt,
    kind,
    engine: String(src.engine ?? fb.engine ?? '').trim().slice(0, 40),
    model: String(src.model ?? fb.model ?? '').trim().slice(0, 200),
    effort: String(src.effort ?? fb.effort ?? '').trim().slice(0, 40),
    targetId: String(src.targetId ?? fb.targetId ?? '').trim().slice(0, 80),
    sessionPolicy,
    sessionId: sessionPolicy === 'existing' ? String(src.sessionId ?? fb.sessionId ?? '').trim().slice(0, 80) : '',
    councilEnabled: Boolean(src.councilEnabled ?? fb.councilEnabled),
    councilEngines: Array.isArray(src.councilEngines ?? fb.councilEngines) ? [...new Set(src.councilEngines ?? fb.councilEngines)].filter(e => ['claude', 'codex', 'gemini', 'opencode'].includes(e)) : [],
    councilDeliver: (src.councilDeliver ?? fb.councilDeliver) === 'paste' ? 'paste' : 'send',
    plan: Boolean(src.plan ?? fb.plan ?? false),
    autoApprove: Boolean(src.autoApprove ?? fb.autoApprove ?? false),
    depth: VALID_DEPTHS.has(src.depth) ? src.depth : (VALID_DEPTHS.has(fb.depth) ? fb.depth : 'dengeli')
  };
}

function ensureAutopilotState(s) {
  if (!s || typeof s !== 'object') return null;
  if (!s.boardAutopilot || typeof s.boardAutopilot !== 'object') {
    s.boardAutopilot = {
      active: false,
      paused: false,
      onError: 'skip',
      startedAt: 0,
      activeTaskId: '',
      lastSession: null,
      runTaskIds: [],
      lastError: '',
      updatedAt: 0
    };
  }
  const ap = s.boardAutopilot;
  if (!Array.isArray(ap.runTaskIds)) ap.runTaskIds = [];
  if (ap.onError !== 'pause' && ap.onError !== 'skip') ap.onError = 'skip';
  return ap;
}

class BoardAutopilot {
  /**
   * @param {object} deps
   * @param {() => object|null} deps.getState
   * @param {(task: object, cfg: object) => Promise<object>} deps.dispatchTask
   * @param {(task: object) => boolean} deps.isTaskRunning
   * @param {(task: object) => boolean} [deps.isTaskQuotaWaiting]
   * @param {() => void} [deps.onSave]
   * @param {() => void} [deps.onChanged]
   * @param {(type: string, title: string, taskId: string, detail?: string) => void} [deps.onEvent]
   * @param {() => number} [deps.now]
   * @param {number} [deps.tickMs]
   */
  constructor(deps = {}) {
    this.getState = deps.getState || (() => null);
    this.dispatchTask = deps.dispatchTask;
    this.isTaskRunning = deps.isTaskRunning || (() => false);
    this.isTaskQuotaWaiting = deps.isTaskQuotaWaiting || (() => false);
    this.onSave = deps.onSave || (() => { });
    this.onChanged = deps.onChanged || (() => { });
    this.onEvent = deps.onEvent || (() => { });
    this.now = deps.now || (() => Date.now());
    this.tickMs = Number(deps.tickMs) > 0 ? Number(deps.tickMs) : TICK_MS;
    this.timer = null;
    this.ticking = false;
  }

  ensureTimer() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, this.tickMs);
    this.timer.unref?.();
  }

  stopTimer() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  dispose() {
    this.stopTimer();
  }

  configureTask(taskId, patch) {
    const s = this.getState();
    if (!s) throw Error('Aktif proje yok.');
    const task = (s.tasks || []).find(t => t.id === taskId);
    if (!task) throw Error('Kart bulunamadı.');
    task.autopilot = normalizeTaskAutopilot(patch, task.autopilot || {});
    const ap = ensureAutopilotState(s);
    ap.updatedAt = this.now();
    this.onSave();
    this.onChanged();
    return task.autopilot;
  }

  applyDefaultsToTodo(patch, { onlyUnconfigured = false } = {}) {
    const s = this.getState();
    if (!s) throw Error('Aktif proje yok.');
    const todos = sortLaneTasks(s.tasks, 'Yapılacak');
    let count = 0;
    for (const t of todos) {
      if (onlyUnconfigured && t.autopilot) continue;
      t.autopilot = normalizeTaskAutopilot(patch, t.autopilot || {});
      count++;
    }
    const ap = ensureAutopilotState(s);
    ap.updatedAt = this.now();
    this.onSave();
    this.onChanged();
    return { updated: count };
  }

  start({ onError } = {}) {
    const s = this.getState();
    if (!s) throw Error('Aktif proje yok.');
    const ap = ensureAutopilotState(s);
    if (onError === 'pause' || onError === 'skip') ap.onError = onError;
    const todos = sortLaneTasks(s.tasks, 'Yapılacak');
    const eligible = todos.filter(t => normalizeTaskAutopilot(t.autopilot).trigger !== 'manual');
    if (!eligible.length) throw Error('Yapılacak sütununda otonoma dahil edilecek kart yok.');
    const existingSet = new Set(ap.active ? ap.runTaskIds : []);
    for (const t of eligible) existingSet.add(t.id);
    ap.active = true;
    ap.paused = false;
    ap.lastError = '';
    if (!ap.startedAt || !ap.activeTaskId) ap.startedAt = this.now();
    ap.runTaskIds = [...existingSet];
    ap.updatedAt = this.now();
    this.onSave();
    this.onChanged();
    this.ensureTimer();
    void this.tick();
    return this.status();
  }

  pause() {
    const s = this.getState();
    if (!s) return this.status();
    const ap = ensureAutopilotState(s);
    if (ap.active) {
      ap.paused = true;
      ap.updatedAt = this.now();
      this.onSave();
      this.onChanged();
    }
    return this.status();
  }

  resume() {
    const s = this.getState();
    if (!s) return this.status();
    const ap = ensureAutopilotState(s);
    if (!ap.active) return this.start();
    ap.paused = false;
    ap.lastError = '';
    ap.updatedAt = this.now();
    this.onSave();
    this.onChanged();
    this.ensureTimer();
    void this.tick();
    return this.status();
  }

  stop() {
    const s = this.getState();
    this.stopTimer();
    if (!s) return this.status();
    const ap = ensureAutopilotState(s);
    ap.active = false;
    ap.paused = false;
    ap.activeTaskId = '';
    ap.lastError = '';
    ap.updatedAt = this.now();
    this.onSave();
    this.onChanged();
    return this.status();
  }

  setOnError(mode) {
    const s = this.getState();
    if (!s) return this.status();
    const ap = ensureAutopilotState(s);
    ap.onError = mode === 'pause' ? 'pause' : 'skip';
    ap.updatedAt = this.now();
    this.onSave();
    this.onChanged();
    return this.status();
  }

  onTaskSettled(taskId) {
    const s = this.getState();
    if (!s) return;
    const ap = ensureAutopilotState(s);
    if (!ap.active) return;
    if (taskId && ap.activeTaskId && ap.activeTaskId !== taskId) {
      // Başka bir görev bittiğinde de bekleyen sırayı kontrol et
      void this.tick();
      return;
    }
    void this.tick();
  }

  resolveSessionId(s, ap, cfg) {
    if (cfg.sessionPolicy === 'new') return '__new__';
    if (cfg.sessionPolicy === 'existing' && cfg.sessionId) {
      if (cfg.kind === 'normal') {
        const exists = (s.normalChats || []).some(c => c.id === cfg.sessionId);
        return exists ? cfg.sessionId : '__new__';
      }
      const exists = (s.sessions || []).some(v => v.id === cfg.sessionId && v.target === cfg.targetId);
      return exists ? cfg.sessionId : '__new__';
    }
    if (cfg.sessionPolicy === 'previous' && ap.lastSession?.sessionId) {
      const prev = ap.lastSession;
      if (prev.kind === cfg.kind) {
        if (cfg.kind === 'normal') {
          if ((s.normalChats || []).some(c => c.id === prev.sessionId)) return prev.sessionId;
        } else if (!cfg.targetId || prev.targetId === cfg.targetId) {
          if ((s.sessions || []).some(v => v.id === prev.sessionId && v.target === prev.targetId)) return prev.sessionId;
        }
      }
    }
    return '__new__';
  }

  pickNextTask(s, nowMs) {
    const todos = sortLaneTasks(s.tasks, 'Yapılacak');
    const dueScheduled = [];
    let hasFutureScheduled = false;
    let firstSequential = null;

    for (const t of todos) {
      const cfg = normalizeTaskAutopilot(t.autopilot);
      if (cfg.trigger === 'manual') continue;
      if (cfg.trigger === 'scheduled') {
        if (cfg.scheduledAt > 0 && cfg.scheduledAt <= nowMs) {
          dueScheduled.push({ task: t, cfg });
        } else if (cfg.scheduledAt > nowMs) {
          hasFutureScheduled = true;
        }
        continue;
      }
      if (!firstSequential) firstSequential = { task: t, cfg };
    }

    if (dueScheduled.length) {
      dueScheduled.sort((a, b) => a.cfg.scheduledAt - b.cfg.scheduledAt);
      return { next: dueScheduled[0], hasFutureScheduled: hasFutureScheduled || dueScheduled.length > 1 };
    }
    return { next: firstSequential, hasFutureScheduled };
  }

  async tick() {
    if (this.ticking) return;
    const s = this.getState();
    if (!s) return;
    const ap = ensureAutopilotState(s);
    if (!ap.active || ap.paused) return;

    this.ticking = true;
    try {
      // 1. Önceki aktif otonom kart hâlâ çalışıyor mu veya kota bekliyor mu?
      if (ap.activeTaskId) {
        const cur = (s.tasks || []).find(t => t.id === ap.activeTaskId);
        if (cur) {
          if (this.isTaskRunning(cur) || this.isTaskQuotaWaiting(cur)) return;
          if (cur.status === 'Beklemede' && cur.error && ap.onError === 'pause') {
            ap.paused = true;
            ap.lastError = String(cur.error).slice(0, 300);
            ap.activeTaskId = '';
            ap.updatedAt = this.now();
            this.onEvent('error', 'Otonom sıra hata nedeniyle duraklatıldı', cur.id, ap.lastError);
            this.onSave();
            this.onChanged();
            return;
          }
        }
        ap.activeTaskId = '';
      }

      // 2. Başka bir görev aktif olarak çalışıyorsa (çakışmayı önlemek için) bekle
      if ((s.tasks || []).some(t => t && this.isTaskRunning(t))) return;

      // 3. Bir sonraki uygun kartı seç (vakti gelen saatli görevler önceliklidir, sonra en üstteki sıralı kart)
      const nowMs = this.now();
      const { next, hasFutureScheduled } = this.pickNextTask(s, nowMs);
      if (!next) {
        if (!hasFutureScheduled) {
          ap.active = false;
          ap.paused = false;
          ap.activeTaskId = '';
          ap.updatedAt = nowMs;
          this.stopTimer();
          this.onEvent('done', 'Otonom görev sırası tamamlandı', '', `${ap.runTaskIds.length} kart işlendi`);
          this.onSave();
          this.onChanged();
        } else {
          this.ensureTimer();
        }
        return;
      }

      const { task, cfg } = next;
      const sessionId = this.resolveSessionId(s, ap, cfg);
      let resolvedTargetId = cfg.targetId;
      if (cfg.kind === 'agent' && !resolvedTargetId) {
        const fallbackAgent = (s.agents || []).find(a => a.enabled);
        resolvedTargetId = fallbackAgent?.id || '';
      } else if (cfg.kind === 'team' && !resolvedTargetId) {
        resolvedTargetId = (s.teams || [])[0]?.id || '';
      }

      const dispatchPayload = {
        id: task.id,
        title: task.title,
        description: task.description,
        files: task.files || [],
        folders: task.folders || [],
        markdownPath: task.markdownPath || '',
        kind: cfg.kind,
        engine: cfg.engine,
        model: cfg.model,
        effort: cfg.effort,
        targetId: resolvedTargetId,
        sessionId,
        ...(cfg.councilEnabled ? { councilEngines: cfg.councilEngines, councilDeliver: cfg.councilDeliver } : {}),
        plan: cfg.plan,
        autoApprove: cfg.autoApprove,
        depth: cfg.depth
      };

      ap.activeTaskId = task.id;
      if (!ap.runTaskIds.includes(task.id)) ap.runTaskIds.push(task.id);
      ap.updatedAt = nowMs;

      try {
        const res = await this.dispatchTask(task, dispatchPayload);
        if (res && res.sessionId) {
          ap.lastSession = {
            kind: res.kind || cfg.kind,
            targetId: res.target && res.target !== '__normal__' ? res.target : resolvedTargetId,
            sessionId: res.sessionId,
            taskId: task.id
          };
        }
        ap.lastError = '';
        this.ensureTimer();
        this.onSave();
        this.onChanged();
      } catch (err) {
        const msg = String(err?.message || err || 'Başlatılamadı').slice(0, 300);
        task.status = 'Beklemede';
        task.error = msg;
        ap.activeTaskId = '';
        ap.lastError = msg;
        if (ap.onError === 'pause') ap.paused = true;
        this.onEvent('error', 'Otonom kart başlatılamadı', task.id, msg);
        this.onSave();
        this.onChanged();
      }
    } finally {
      this.ticking = false;
    }
  }

  status() {
    const s = this.getState();
    if (!s) return { active: false, paused: false, onError: 'skip', total: 0, done: 0, running: 0, waiting: 0, scheduled: 0, failed: 0, activeTaskId: '', lastSession: null, lastError: '' };
    const ap = ensureAutopilotState(s);
    const todos = sortLaneTasks(s.tasks, 'Yapılacak');
    const byId = new Map((s.tasks || []).map(t => [t.id, t]));
    const trackedIds = new Set(ap.runTaskIds);
    for (const t of todos) {
      if (normalizeTaskAutopilot(t.autopilot).trigger !== 'manual') trackedIds.add(t.id);
    }
    let done = 0, running = 0, waiting = 0, scheduled = 0, failed = 0;
    for (const id of trackedIds) {
      const t = byId.get(id);
      if (!t) continue;
      if (t.status === 'Bitti' || t.status === 'Kontrol') done++;
      else if (t.status === 'Yapılıyor' || this.isTaskRunning(t)) running++;
      else if (t.status === 'Beklemede') failed++;
      else if (t.status === 'Yapılacak') {
        const cfg = normalizeTaskAutopilot(t.autopilot);
        if (cfg.trigger === 'scheduled') scheduled++;
        else if (cfg.trigger === 'sequential') waiting++;
      }
    }
    return {
      active: Boolean(ap.active),
      paused: Boolean(ap.paused),
      onError: ap.onError,
      startedAt: ap.startedAt || 0,
      activeTaskId: ap.activeTaskId || '',
      lastSession: ap.lastSession || null,
      lastError: ap.lastError || '',
      total: done + running + waiting + scheduled + failed,
      done,
      running,
      waiting,
      scheduled,
      failed
    };
  }
}

module.exports = {
  BoardAutopilot,
  normalizeTaskAutopilot,
  ensureAutopilotState,
  sortLaneTasks,
  TICK_MS
};

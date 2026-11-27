const { randomUUID: id } = require('node:crypto');
const { compactSession, COMPACTION_SUPPORT } = require('./engine.cjs');
const { memberRole } = require('./profiles.cjs');
const { writeDevamFile, localCheckpoint } = require('./compaction-checkpoint.cjs');

const EXPIRY_MS = 60 * 60 * 1000;
const EARLY_LEAD_MS = 5 * 60 * 1000;
const DEFAULT_POLL_MS = 30 * 1000;
// 4 saatten uzun süredir terk edilmiş eski sohbetlerde arka planda soğuk /compact çağırıp kota yakma.
const MAX_STALE_AUTO_COMPACT_MS = 4 * 60 * 60 * 1000;
// Bağlam 200K uzun-bağlam fiyat eşiğine ulaşmadan önce (varsayılan 155K veya pencerenin %78'i) proaktif sıkıştırma.
const CONTEXT_COMPACT_TOKENS = 155_000;
const CONTEXT_COMPACT_RATIO = 0.78;
// Zaman bazlı (55 dk) otomatik sıkıştırma için minimum bağlam eşiği: küçük bağlamlarda boşuna model çağrısı üretme.
const MIN_TIME_COMPACT_TOKENS = 65_000;
const COMPACT_MODES = ['smart', 'threshold', 'off'];

function exceedsContextThreshold(engine, ctx, { maxTokens = CONTEXT_COMPACT_TOKENS, maxRatio = CONTEXT_COMPACT_RATIO } = {}) {
  if (!COMPACTION_SUPPORT[engine]?.supported) return false;
  const used = Number(ctx?.contextTokens) || 0;
  if (used <= 0) return false;
  const win = Number(ctx?.contextWindow) || 0;
  const ratioLimit = win > 0 ? Math.round(win * maxRatio) : Infinity;
  const limit = Math.min(maxTokens, ratioLimit);
  return used >= limit;
}

function meetsTimeCompactMinimum(ctx, minTokens = 0) {
  const min = Number(minTokens) || 0;
  if (min <= 0) return true;
  const used = Number(ctx?.contextTokens) || 0;
  // Bağlam telemetrisi henüz raporlanmadıysa (ör. eski kayıt) veya eşik üstündeyse izin ver; raporlu küçük bağlamda atla.
  if (ctx?.reported && used > 0 && used < min) return false;
  return true;
}

function isKeyActive(activeKeys, key, prefix = '') {
  if (!activeKeys) return true;
  const set = activeKeys instanceof Set ? activeKeys : new Set(Array.isArray(activeKeys) ? activeKeys : []);
  if (set.has(key)) return true;
  if (prefix && set.has(prefix)) return true;
  return false;
}

function handoffSuffix(devamOk, cp) {
  if (devamOk && cp?.saved) return ' Kaldığın yer devam.md dosyasına ve proje hafızasına kaydedildi.';
  if (devamOk) return ' Kaldığın yer devam.md dosyasına kaydedildi.';
  if (cp) {
    return cp.saved
      ? ' Kaldığımız yer hafızaya kaydedildi; sonraki turda buradan devam edilecek.'
      : ' Kaldığımız yer notu alındı; sonraki turda buradan devam edilecek.';
  }
  return '';
}

function mergeErrors(primary, secondary) {
  const parts = [primary, secondary].map(s => String(s || '').trim()).filter(Boolean);
  return [...new Set(parts)].join(' | ').slice(0, 240);
}

// Takım üyesinin bu oturumdaki konuşmasını kontrol noktası için kullanıcı/ajan dökümüne çevirir.
function memberTranscript(s, target, session, agentId) {
  return (s.messages || [])
    .filter(m => m.target === target && (m.session || '') === (session || '') && (m.who === 'user' || m.who === agentId))
    .slice(-40)
    .map(m => ({ role: m.who === 'user' ? 'user' : 'assistant', text: m.text, time: m.time }));
}

function memberStepsFor(s, taskIds, agentId) {
  return (s.feed || [])
    .filter(f => f && f.agent === agentId && (!f.task || taskIds.has(f.task)))
    .slice(-12)
    .map(f => ({
      type: f.type,
      kind: f.kind || f.type,
      title: f.title || f.stage || '',
      detail: f.detail || '',
      target: f.target || '',
      time: Number(f.time) || 0
    }));
}

function findNativeSessionFor(nativeSessions = {}, target, session, agentId) {
  let foundKey = '';
  let foundVal = '';
  for (const [k, v] of Object.entries(nativeSessions || {})) {
    if (!v || typeof v !== 'string') continue;
    let parsed;
    try { parsed = JSON.parse(k); } catch { continue }
    if (!Array.isArray(parsed) || parsed[0] !== target) continue;
    if ((parsed[1] || '') !== (session || '')) continue;
    if (!parsed.includes(agentId)) continue;
    foundKey = k;
    foundVal = v;
  }
  return { key: foundKey, sessionId: foundVal };
}

function actorLabelFor(s, team, agent) {
  if (!agent) return 'Ajan';
  if (team && team.lead === agent.id) return 'Takım lideri';
  if (team) {
    const rid = memberRole(team, agent);
    const role = (s.roles || []).find(r => r.id === rid);
    return role?.name ? `${agent.name} (${role.name})` : agent.name;
  }
  return agent.name;
}

class AutoCompactManager {
  constructor({
    getOffice,
    getNormalChat,
    compactFn = compactSession,
    checkpointFn = null,
    writeDevamFn = writeDevamFile,
    beforeCompact = null,
    getActiveKeys = null,
    getMode = null,
    mode = 'smart',
    minTimeCompactTokens = 0,
    nowFn = () => Date.now(),
    changed = () => {},
    save = () => {},
    expiryMs = EXPIRY_MS,
    earlyLeadMs = EARLY_LEAD_MS,
    maxStaleMs = MAX_STALE_AUTO_COMPACT_MS,
    pollMs = DEFAULT_POLL_MS
  } = {}) {
    this.getOffice = getOffice;
    this.getNormalChat = getNormalChat;
    this.compactFn = compactFn;
    this.checkpointFn = checkpointFn;
    this.writeDevamFn = writeDevamFn;
    this.beforeCompact = beforeCompact;
    this.getActiveKeys = typeof getActiveKeys === 'function' ? getActiveKeys : null;
    this.getMode = typeof getMode === 'function' ? getMode : null;
    this.mode = COMPACT_MODES.includes(mode) ? mode : 'smart';
    this.minTimeCompactTokens = Math.max(0, Number(minTimeCompactTokens) || 0);
    this.nowFn = nowFn;
    this.changed = changed;
    this.save = save;
    this.expiryMs = expiryMs;
    this.earlyLeadMs = Math.max(0, Math.min(expiryMs, Number(earlyLeadMs) || 0));
    this.maxStaleMs = Math.max(expiryMs, Number(maxStaleMs) || MAX_STALE_AUTO_COMPACT_MS);
    this.pollMs = pollMs;
    this.inFlight = new Set();
    this.handledCycle = new Map();
    this.passiveHandled = new Map();
    this.pendingAfterTurn = new Set();
    this.timer = null;
  }

  triggerAfterMs() {
    return Math.max(0, this.expiryMs - this.earlyLeadMs);
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, this.pollMs);
    this.timer.unref?.();
  }

  resolveMode() {
    const raw = this.getMode ? this.getMode() : this.mode;
    return COMPACT_MODES.includes(raw) ? raw : 'smart';
  }

  // Sıkıştırmadan önce "kaldığımız yer" notu; pasif oturumda yalnızca yerel çıkarım (0 model çağrısı) yapılır.
  async writeCheckpoint(req, { localOnly = false } = {}) {
    if (localOnly) {
      const text = localCheckpoint(req);
      if (!text) return null;
      return { text: String(text).slice(0, 4000), time: this.nowFn(), source: 'local', saved: false };
    }
    if (typeof this.checkpointFn !== 'function') return null;
    try {
      const cp = await this.checkpointFn({ ...req, localOnly: false });
      if (!cp?.text) return null;
      return { text: String(cp.text).slice(0, 4000), time: this.nowFn(), source: String(cp.source || 'local'), saved: Boolean(cp.saved) };
    } catch {
      return null;
    }
  }

  // Sıkıştırmadan önce devam.md yazar; yazma hatası sıkıştırmayı engellemez ama caller'a raporlanır.
  writeDevam(workdir, req) {
    if (typeof this.writeDevamFn !== 'function' || !workdir) return { ok: false, path: '', error: '' };
    try {
      return this.writeDevamFn(workdir, req, { now: this.nowFn() }) || { ok: false, path: '', error: 'devam.md yazılamadı.' };
    } catch (err) {
      return { ok: false, path: '', error: String(err?.message || err).slice(0, 240) };
    }
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.inFlight.clear();
    this.pendingAfterTurn.clear();
  }

  notifyTurnEnded(now = this.nowFn()) {
    void this.tick(now);
  }

  async tick(now = this.nowFn()) {
    if (this.resolveMode() === 'off') return [];
    const office = this.getOffice?.();
    if (!office?.s) return [];
    const activeKeys = this.getActiveKeys ? this.getActiveKeys(office, this.getNormalChat?.()) : null;
    const promises = [];

    // 1. Normal CLI Sohbetleri
    const ncMgr = this.getNormalChat?.();
    for (const chat of office.s.normalChats || []) {
      const p = this.checkNormalChat(chat, ncMgr, office.s.project, now, activeKeys);
      if (p) promises.push(p);
    }

    // 2. Bireysel Ajan ve Ekip Oturumları (Ekip modunda her üye ayrı takip edilir)
    const pairs = new Map();
    for (const m of office.s.messages || []) {
      if (!m?.target || m.who === 'system') continue;
      const sess = m.session || '';
      pairs.set(m.target + '\0' + sess, { target: m.target, session: sess });
    }
    for (const t of office.s.tasks || []) {
      if (!t?.target) continue;
      const sess = t.session || '';
      pairs.set(t.target + '\0' + sess, { target: t.target, session: sess });
    }

    for (const { target, session } of pairs.values()) {
      const team = (office.s.teams || []).find(t => t.id === target);
      const memberIds = team ? (team.members || []) : [target];
      for (const agentId of memberIds) {
        const p = this.checkAgentMember(office, target, session, team || null, agentId, now, activeKeys);
        if (p) promises.push(p);
      }
    }

    if (!promises.length) return [];
    return Promise.allSettled(promises);
  }

  checkNormalChat(chat, ncMgr, projectDir, now, activeKeys = null) {
    if (!chat?.id || !chat.nativeSessionId) return null;
    const mode = this.resolveMode();
    if (mode === 'off') return null;
    const key = 'normal:' + chat.id;
    if (this.inFlight.has(key)) return null;
    if (chat.compaction?.state === 'running') return null;

    const doneReplies = (chat.messages || []).filter(m => m.role === 'assistant' && !m.running);
    if (!doneReplies.length) return null;
    const lastReply = doneReplies.at(-1);
    const lastActiveAt = Math.max(
      Number(lastReply.context?.updatedAt) || 0,
      Number(lastReply.steps?.at(-1)?.time) || 0,
      Number(lastReply.time) || 0
    );
    const elapsed = now - lastActiveAt;
    const latestCtx = lastReply.context || chat.lastContext || null;
    const ctxHigh = exceedsContextThreshold(chat.engine, latestCtx);
    const timeDue = mode !== 'threshold' && elapsed >= this.triggerAfterMs() && elapsed <= this.maxStaleMs && meetsTimeCompactMinimum(latestCtx, this.minTimeCompactTokens);
    if (!lastActiveAt || (!ctxHigh && !timeDue)) return null;

    if (this.handledCycle.get(key) === lastActiveAt || (chat.compaction?.state !== 'parked-local' && chat.compaction?.handledFor === lastActiveAt)) return null;

    const isRunning = Boolean(ncMgr?.isRunning?.(chat.id) || (chat.messages || []).some(m => m.role === 'assistant' && m.running));
    if (isRunning) {
      this.pendingAfterTurn.add(key);
      return null;
    }

    const active = isKeyActive(activeKeys, key);
    const prev = chat.compaction || { count: 0, lastDoneAt: 0 };
    const workdir = ncMgr?.workdir?.(chat) || chat.worktree?.path || projectDir || '';

    // Pasif (terk edilmiş) oturumlarda bağlam kaç token olursa olsun (170K+ eşik üstü dahil) zamanlayıcı ASLA model çağrısı yapmaz:
    // yalnızca yerel devam.md + localCheckpoint alır (0 token). Oturum yeniden aktifleşirse sıkıştırma hakkı korunur.
    if (!active) {
      if (this.passiveHandled.get(key) === lastActiveAt || (prev.state === 'parked-local' && prev.handledFor === lastActiveAt)) return null;
      this.pendingAfterTurn.delete(key);
      this.passiveHandled.set(key, lastActiveAt);
      const cpReq = {
        kind: 'normal',
        key,
        title: chat.title || '',
        messages: chat.messages || [],
        todos: lastReply.todos || null,
        steps: lastReply.steps || [],
        files: lastReply.edited || [],
        error: lastReply.error || '',
        verification: lastReply.verification || null,
        agent: { engine: chat.engine, model: chat.model || '' },
        cwd: workdir
      };
      const cpText = localCheckpoint(cpReq);
      const checkpoint = cpText ? { text: String(cpText).slice(0, 4000), time: now, source: 'local', saved: false } : null;
      const devamRes = this.writeDevam(workdir, { ...cpReq, engine: chat.engine || '', checkpointText: checkpoint?.text || '' });
      const devamOk = Boolean(devamRes?.ok);
      chat.compaction = {
        ...prev,
        state: 'parked-local',
        time: now,
        source: ctxHigh ? 'passive-local-threshold' : 'passive-local',
        handledFor: lastActiveAt,
        devamWritten: devamOk,
        ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : { resumeHintPending: false }),
        ...(checkpoint ? { checkpoint } : {})
      };
      this.save();
      this.changed();
      return null;
    }

    const triggerSource = ctxHigh && elapsed < this.triggerAfterMs()
      ? 'context-threshold'
      : (elapsed < this.expiryMs ? 'cache-early' : 'cache-expiry');
    this.pendingAfterTurn.delete(key);
    this.inFlight.add(key);
    this.handledCycle.set(key, lastActiveAt);

    chat.compaction = { ...prev, state: 'running', time: now, source: triggerSource, handledFor: lastActiveAt };
    this.changed();

    return (async () => {
      try {
        const cpReq = {
          kind: 'normal',
          key: 'normal:' + chat.id,
          title: chat.title || '',
          messages: chat.messages || [],
          todos: lastReply.todos || null,
          steps: lastReply.steps || [],
          files: lastReply.edited || [],
          error: lastReply.error || '',
          verification: lastReply.verification || null,
          agent: { engine: chat.engine, model: chat.model || '' },
          cwd: workdir
        };
        const checkpoint = await this.writeCheckpoint(cpReq);
        const devamRes = this.writeDevam(workdir, {
          ...cpReq,
          engine: chat.engine || '',
          checkpointText: checkpoint?.text || ''
        });
        const devamOk = Boolean(devamRes?.ok);
        const devamError = devamOk ? '' : String(devamRes?.error || '');

        try { this.beforeCompact?.(key, chat.nativeSessionId); } catch {}
        const res = await this.compactFn(chat.engine, {
          sessionId: chat.nativeSessionId,
          cwd: workdir,
          model: chat.model || ''
        });
        const doneAt = this.nowFn();
        if (res?.ok && res?.confirmed) {
          if (res.sessionId) chat.nativeSessionId = String(res.sessionId).slice(0, 160);
          chat.compaction = {
            state: 'done',
            time: doneAt,
            lastDoneAt: doneAt,
            count: (prev.count || 0) + 1,
            source: triggerSource,
            handledFor: lastActiveAt,
            contextBefore: Number(latestCtx?.contextTokens) || 0,
            ...(typeof res.cost === 'number' ? { lastCost: res.cost } : {}),
            ...(res.usage ? { lastUsage: res.usage } : {}),
            devamWritten: devamOk,
            ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : { resumeHintPending: false }),
            ...(devamError ? { lastError: devamError, devamError } : {}),
            ...(checkpoint ? { checkpoint } : {})
          };
          const baseText = triggerSource === 'context-threshold'
            ? 'Bağlam doluluk eşiği aşıldığı için (uzun bağlam maliyetini önlemek adına) oturum otomatik sıkıştırıldı.'
            : (triggerSource === 'cache-early'
              ? 'Önbellek süresi dolmadan önce sohbetin bağlamı otomatik olarak sıkıştırıldı.'
              : '60 dakikalık önbellek süresi dolduğu için sohbetin bağlamı otomatik olarak sıkıştırıldı.');
          chat.messages.push({
            id: id(),
            role: 'system',
            kind: 'compaction',
            text: baseText + handoffSuffix(devamOk, checkpoint),
            time: doneAt
          });
        } else if (res?.unsupported) {
          const reason = String(res.reason || COMPACTION_SUPPORT[chat.engine]?.reason || 'Bu CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.');
          chat.compaction = {
            ...prev,
            state: 'unsupported',
            time: doneAt,
            source: triggerSource,
            reason,
            handledFor: lastActiveAt,
            devamWritten: devamOk,
            ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : { resumeHintPending: false }),
            ...(devamError ? { lastError: devamError, devamError } : {}),
            ...(checkpoint ? { checkpoint } : {})
          };
          chat.messages.push({
            id: id(),
            role: 'system',
            kind: 'compaction-unsupported',
            text: reason + handoffSuffix(devamOk, checkpoint),
            time: doneAt
          });
        } else {
          chat.compaction = {
            ...prev,
            state: 'failed',
            time: doneAt,
            source: triggerSource,
            lastError: mergeErrors(res?.reason || 'Sıkıştırma doğrulanamadı.', devamError),
            handledFor: lastActiveAt,
            devamWritten: devamOk,
            ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : {}),
            ...(devamError ? { devamError } : {}),
            ...(checkpoint ? { checkpoint } : {})
          };
        }
      } catch (err) {
        chat.compaction = {
          ...prev,
          state: 'failed',
          time: this.nowFn(),
          source: triggerSource,
          lastError: String(err?.message || err).slice(0, 240),
          handledFor: lastActiveAt
        };
      } finally {
        this.inFlight.delete(key);
        this.save();
        this.changed();
        try { ncMgr?.drainQueue?.(chat); } catch {}
      }
    })();
  }

  checkAgentMember(office, target, session, team, agentId, now, activeKeys = null) {
    const mode = this.resolveMode();
    if (mode === 'off') return null;
    const s = office.s;
    const agent = (s.agents || []).find(a => a.id === agentId);
    if (!agent) return null;

    const key = `agent:${target}:${session}:${agentId}`;
    const channelKey = `channel:${target}:${session || ''}`;
    if (this.inFlight.has(key)) return null;

    const compKey = JSON.stringify([target, session || '', agentId]);
    const prevComp = s.compactionState?.[compKey] || { count: 0, lastDoneAt: 0 };
    if (prevComp.state === 'running') return null;

    const scopedTasks = (s.tasks || []).filter(t => t.target === target && (t.session || '') === (session || ''));
    const taskIds = new Set(scopedTasks.map(t => t.id));
    let lastActiveAt = 0;
    for (const f of s.feed || []) {
      if (f.type === 'turn-end' && f.agent === agentId && (!f.task || taskIds.has(f.task))) {
        const ft = Number(f.time) || 0;
        if (ft > lastActiveAt) lastActiveAt = ft;
      }
    }
    for (const m of s.messages || []) {
      if (m.target === target && (m.session || '') === (session || '') && m.who === agentId) {
        const mt = Number(m.time) || 0;
        if (mt > lastActiveAt) lastActiveAt = mt;
      }
    }
    const elapsed = now - lastActiveAt;
    const latestCtx = [...scopedTasks].reverse().find(t => t.contextByAgent?.[agentId]?.reported)?.contextByAgent?.[agentId] || null;
    const ctxHigh = exceedsContextThreshold(agent.engine, latestCtx);
    const timeDue = mode !== 'threshold' && elapsed >= this.triggerAfterMs() && elapsed <= this.maxStaleMs && meetsTimeCompactMinimum(latestCtx, this.minTimeCompactTokens);
    if (!lastActiveAt || (!ctxHigh && !timeDue)) return null;

    if (this.handledCycle.get(key) === lastActiveAt || (prevComp.state !== 'parked-local' && prevComp.handledFor === lastActiveAt)) return null;

    const native = findNativeSessionFor(s.nativeSessions, target, session, agentId);
    if (!native.sessionId) return null;

    // Üye şu an bir tur yürütüyorsa sıkıştırmayı tur bitince uygula; diğer üyeleri etkileme.
    if (office.busy?.has?.(agentId)) {
      this.pendingAfterTurn.add(key);
      return null;
    }

    const active = isKeyActive(activeKeys, key, channelKey);
    const sessEntry = (s.sessions || []).find(x => x.id === (session || '') && x.target === target);
    const workdir = (sessEntry?.worktree?.path) || s.project || '';
    const actor = actorLabelFor(s, team, agent);
    const latestTask = scopedTasks.at(-1) || null;
    const memberSteps = memberStepsFor(s, taskIds, agentId);

    // Pasif (terk edilmiş) bireysel/ekip oturumunda bağlam kaç token olursa olsun (170K+ dahil) sıfır model çağrısı:
    // yalnızca yerel devam.md + localCheckpoint.
    if (!active) {
      if (this.passiveHandled.get(key) === lastActiveAt || (prevComp.state === 'parked-local' && prevComp.handledFor === lastActiveAt)) return null;
      this.pendingAfterTurn.delete(key);
      this.passiveHandled.set(key, lastActiveAt);
      const cpReq = {
        kind: team ? 'team' : 'agent',
        key: compKey,
        title: (sessEntry?.title || sessEntry?.name || actor || ''),
        messages: memberTranscript(s, target, session, agentId),
        todos: latestTask?.todos || null,
        steps: memberSteps,
        files: latestTask?.edited || [],
        error: latestTask?.error || '',
        verification: latestTask?.verification || null,
        agent: { engine: agent.engine, model: agent.model || '' },
        cwd: workdir
      };
      const cpText = localCheckpoint(cpReq);
      const checkpoint = cpText ? { text: String(cpText).slice(0, 4000), time: now, source: 'local', saved: false } : null;
      const devamRes = this.writeDevam(workdir, { ...cpReq, engine: agent.engine || '', checkpointText: checkpoint?.text || '' });
      const devamOk = Boolean(devamRes?.ok);
      s.compactionState ||= {};
      s.compactionState[compKey] = {
        ...prevComp,
        state: 'parked-local',
        time: now,
        source: ctxHigh ? 'passive-local-threshold' : 'passive-local',
        agent: agentId,
        handledFor: lastActiveAt,
        devamWritten: devamOk,
        ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : { resumeHintPending: false }),
        ...(checkpoint ? { checkpoint } : {})
      };
      this.save();
      this.changed();
      return null;
    }

    const triggerSource = ctxHigh && elapsed < this.triggerAfterMs()
      ? 'context-threshold'
      : (elapsed < this.expiryMs ? 'cache-early' : 'cache-expiry');
    this.pendingAfterTurn.delete(key);
    this.inFlight.add(key);
    this.handledCycle.set(key, lastActiveAt);

    s.compactionState ||= {};
    s.compactionState[compKey] = {
      ...prevComp,
      state: 'running',
      time: now,
      source: triggerSource,
      agent: agentId,
      handledFor: lastActiveAt
    };
    this.changed();

    return (async () => {
      try {
        const cpReq = {
          kind: team ? 'team' : 'agent',
          key: compKey,
          title: (sessEntry?.title || sessEntry?.name || actor || ''),
          messages: memberTranscript(s, target, session, agentId),
          todos: latestTask?.todos || null,
          steps: memberSteps,
          files: latestTask?.edited || [],
          error: latestTask?.error || '',
          verification: latestTask?.verification || null,
          agent: { engine: agent.engine, model: agent.model || '' },
          cwd: workdir
        };
        const checkpoint = await this.writeCheckpoint(cpReq);
        const devamRes = this.writeDevam(workdir, {
          ...cpReq,
          engine: agent.engine || '',
          checkpointText: checkpoint?.text || ''
        });
        const devamOk = Boolean(devamRes?.ok);
        const devamError = devamOk ? '' : String(devamRes?.error || '');

        try { this.beforeCompact?.(key, native.sessionId); } catch {}
        const res = await this.compactFn(agent.engine, {
          sessionId: native.sessionId,
          cwd: workdir,
          model: agent.model || ''
        });
        const doneAt = this.nowFn();
        if (res?.ok && res?.confirmed) {
          if (res.sessionId && native.key) s.nativeSessions[native.key] = String(res.sessionId).slice(0, 160);
          s.compactionState[compKey] = {
            state: 'done',
            time: doneAt,
            lastDoneAt: doneAt,
            count: (prevComp.count || 0) + 1,
            source: triggerSource,
            agent: agentId,
            handledFor: lastActiveAt,
            contextBefore: Number(latestCtx?.contextTokens) || 0,
            ...(typeof res.cost === 'number' ? { lastCost: res.cost } : {}),
            ...(res.usage ? { lastUsage: res.usage } : {}),
            devamWritten: devamOk,
            ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : { resumeHintPending: false }),
            ...(devamError ? { lastError: devamError, devamError } : {}),
            ...(checkpoint ? { checkpoint } : {})
          };
          const msgText = (team && team.lead === agentId
            ? 'Takım liderinin bağlamı sıkıştırıldı.'
            : (team
              ? `${actor} üyesinin bağlamı sıkıştırıldı.`
              : `${actor} ajanının bağlamı sıkıştırıldı.`)) + handoffSuffix(devamOk, checkpoint);
          s.messages.push({
            id: id(),
            time: doneAt,
            target,
            session: session || '',
            who: 'system',
            kind: 'compaction',
            agent: agentId,
            text: msgText
          });
          s.messages = s.messages.slice(-1200);
          office.event?.('compaction', msgText, agentId, '', triggerSource === 'cache-early' ? 'Önbellek süresi dolmadan erken sıkıştırma' : '60 dakikalık önbellek sayacı doldu');
        } else if (res?.unsupported) {
          const reason = String(res.reason || COMPACTION_SUPPORT[agent.engine]?.reason || 'Bu CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.');
          s.compactionState[compKey] = {
            ...prevComp,
            state: 'unsupported',
            time: doneAt,
            source: triggerSource,
            agent: agentId,
            reason,
            handledFor: lastActiveAt,
            devamWritten: devamOk,
            ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : { resumeHintPending: false }),
            ...(devamError ? { lastError: devamError, devamError } : {}),
            ...(checkpoint ? { checkpoint } : {})
          };
          s.messages.push({
            id: id(),
            time: doneAt,
            target,
            session: session || '',
            who: 'system',
            kind: 'compaction-unsupported',
            agent: agentId,
            text: `${actor}: ${reason}` + handoffSuffix(devamOk, checkpoint)
          });
          s.messages = s.messages.slice(-1200);
        } else {
          s.compactionState[compKey] = {
            ...prevComp,
            state: 'failed',
            time: doneAt,
            source: triggerSource,
            agent: agentId,
            lastError: mergeErrors(res?.reason || 'Sıkıştırma doğrulanamadı.', devamError),
            handledFor: lastActiveAt,
            devamWritten: devamOk,
            ...(devamOk ? { devamPath: devamRes.path, resumeHintPending: true } : {}),
            ...(devamError ? { devamError } : {}),
            ...(checkpoint ? { checkpoint } : {})
          };
        }
      } catch (err) {
        s.compactionState[compKey] = {
          ...prevComp,
          state: 'failed',
          time: this.nowFn(),
          source: triggerSource,
          agent: agentId,
          lastError: String(err?.message || err).slice(0, 240),
          handledFor: lastActiveAt
        };
      } finally {
        this.inFlight.delete(key);
        this.save();
        this.changed();
      }
    })();
  }
}

module.exports = { AutoCompactManager, EXPIRY_MS, EARLY_LEAD_MS, MAX_STALE_AUTO_COMPACT_MS, CONTEXT_COMPACT_TOKENS, CONTEXT_COMPACT_RATIO, MIN_TIME_COMPACT_TOKENS, COMPACT_MODES, exceedsContextThreshold, meetsTimeCompactMinimum, findNativeSessionFor, actorLabelFor };

// Zihin Konseyi, Normal Sohbet ve kod bloğu çalıştırma: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const memory = require('../memory.cjs');
const kanbanTransfer = require('../kanban-transfer.cjs');

// Saf aktarım yardımcıları (Electron dışı birim testleri için dışa aktarılır).
// Yalnızca onay aşamasından geçmiş finalPlan / finalVersion aktarılabilir; lider taslağı (draftPlan) aktarılamaz.
function resolveExportablePlan(c) {
  if (!c || typeof c !== 'object') throw Error('Konsey bulunamadı.');
  const finalPlan = String(c.finalPlan || '').trim();
  if (!finalPlan) {
    if (String(c.draftPlan || '').trim()) {
      throw Error('Bu sürüm henüz onay aşamasından geçmemiş taslak (v' + (Number(c.draftVersion) || Number(c.planVersion) || 1) + '). Onay tamamlanmadan aktarılamaz.');
    }
    throw Error('Konseyin henüz onay aşamasından geçmiş ortak bir planı yok.');
  }
  const version = Number(c.finalVersion) || Number(c.planVersion) || 1;
  const voteOutcome = c.voteSummary?.outcome || (c.consensus ? 'legacy_full' : 'legacy');
  const voteSummaryText = c.voteSummary?.summaryText || (c.consensus ? 'Tam uzlaşma (eski konsey)' : 'Oy kaydı yok');
  return { text: finalPlan, version, voteOutcome, voteSummaryText };
}

function planCouncilBoardExport(c, tasks = [], { updateExisting = false } = {}) {
  const exp = resolveExportablePlan(c);
  const existing = c.boardTaskId && Array.isArray(tasks) ? tasks.find(x => x && x.id === c.boardTaskId) : null;
  if (!existing) {
    return { action: 'create', version: exp.version, text: exp.text, voteOutcome: exp.voteOutcome };
  }
  const boardVer = Number(c.boardPlanVersion) || 0;
  const isStale = boardVer > 0 ? exp.version > boardVer : existing.description !== exp.text;
  if (!isStale) {
    return { action: 'noop', taskId: existing.id, version: exp.version, boardPlanVersion: boardVer || exp.version };
  }
  if (!updateExisting) {
    return {
      action: 'stale',
      stale: true,
      taskId: existing.id,
      boardPlanVersion: boardVer || 1,
      finalVersion: exp.version,
      message: `Görev panosundaki kart eski sürümde (v${boardVer || 1}). Yeni sürüm (v${exp.version}) ile güncellemek ister misin?`
    };
  }
  return { action: 'update', taskId: existing.id, version: exp.version, text: exp.text };
}

function planCouncilMemoryExport(c, { confirmPartial = false } = {}) {
  const exp = resolveExportablePlan(c);
  const needsConfirm = Boolean(c.voteSummary && c.voteSummary.outcome !== 'full');
  if (needsConfirm && !confirmPartial) {
    return {
      action: 'confirm',
      needsConfirm: true,
      version: exp.version,
      outcome: c.voteSummary.outcome,
      summaryText: exp.voteSummaryText,
      message: `Bu plan tam uzlaşma ile bitmedi (${exp.voteSummaryText}). Yine de proje hafızasına "Karar" olarak kaydetmek istiyor musun?`
    };
  }
  return { action: 'save', version: exp.version, text: exp.text, outcome: exp.voteOutcome };
}

function create(K) {
  const councilFiles = files => Array.isArray(files) ? files.slice(0, 100).map(file => {
    const fullPath = path.resolve(String(file?.path || ''));
    if (path.dirname(fullPath) !== K.attachDir()) throw Error('Geçersiz ek dosyası.');
    return { path: fullPath, name: K.str(file.name, 260), size: Number(file.size) || 0 };
  }) : undefined;
  const ops = {
    councilCreate: async (p, s, op) => {
      {
      const c = K.council.create(p || {});
      if (p?.start && c.topic) K.council.start(c.id);
      K.save(); return c.id
    }
    },
    councilBegin: async (p, s, op) => {
      {
      const id = K.str(K.required(p?.id, 80), 80);
      if (p?.topic !== undefined) K.council.setTopic(id, p.topic, p.title, councilFiles(p.files));
      K.council.start(id);
      K.save(); return K.snapshot()
    }
    },
    councilEditAttachment: async p => {
      const c = K.council.find(K.required(p.id, 80));
      if (K.council.isMainRunning(c.id)) throw Error('Konsey çalışırken ekler değiştirilemez.');
      const index = (c.files || []).findIndex(file => file.path === p.path);
      if (index < 0) throw Error('Ek artık bulunamadı.');
      const replacement = p.replacement ? councilFiles([p.replacement]) : [];
      c.files.splice(index, 1, ...replacement);
      K.save(); K.changed();
      return K.snapshot();
    },
    councilStart: async (p, s, op) => {
      { K.council.start(K.str(K.required(p?.id, 80), 80)); K.save(); return K.snapshot() }
    },
    councilProceed: async (p, s, op) => {
      { K.council.proceedDebate(K.str(K.required(p?.id, 80), 80)); K.save(); return K.snapshot() }
    },
    councilStop: async (p, s, op) => {
      { K.council.stop(K.str(K.required(p?.id, 80), 80)); return K.snapshot() }
    },
    councilRemove: async (p, s, op) => {
      { K.council.remove(K.str(K.required(p?.id, 80), 80)); K.save(); return K.snapshot() }
    },
    councilReopen: async (p, s, op) => {
      { K.council.reopen(K.str(K.required(p?.id, 80), 80), K.str(p?.note, 4000), councilFiles(p.files)); K.save(); return K.snapshot() }
    },
    councilUpdateParticipant: async (p, s, op) => {
      {
      K.council.updateParticipant(K.str(K.required(p?.id, 80), 80), K.str(K.required(p?.participantId, 80), 80), {
        ...(p?.model !== undefined ? { model: p.model } : {}),
        ...(p?.effort !== undefined ? { effort: p.effort } : {}),
        ...(Array.isArray(p?.disabled) ? { disabled: p.disabled } : {})
      });
      K.save(); return K.snapshot()
    }
    },
    councilUpdateTools: async (p, s, op) => {
      {
      K.council.updateTools(K.str(K.required(p?.id, 80), 80), {
        participantId: K.str(p?.participantId, 80),
        disabled: Array.isArray(p?.disabled) ? p.disabled : [],
        applyAll: Boolean(p?.applyAll)
      });
      K.save(); return K.snapshot()
    }
    },
    councilUpdateSettings: async (p, s, op) => {
      {
      K.council.updateSettings(K.str(K.required(p?.id, 80), 80), p || {});
      K.save(); return K.snapshot()
    }
    },
    councilAskParticipant: async (p, s, op) => {
      {
      K.council.askParticipant(K.str(K.required(p?.id, 80), 80), K.str(K.required(p?.participantId, 80), 80), K.str(K.required(p?.question, 4000), 4000));
      K.save(); return K.snapshot()
    }
    },
    councilToBoard: async (p, s, op) => {
      {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      const plan = planCouncilBoardExport(c, s.tasks || [], { updateExisting: Boolean(p?.updateExisting) });
      if (plan.action === 'stale') return plan;
      if (plan.action === 'noop') return { ok: true, taskId: plan.taskId, version: plan.version, updated: false };
      if (plan.action === 'update') {
        const existing = s.tasks.find(x => x.id === plan.taskId);
        if (existing) {
          existing.title = K.str('Konsey: ' + c.title, 240);
          existing.description = K.str(plan.text, 40000);
          existing.markdownPath = c.markdownPath || existing.markdownPath || '';
          existing.councilVersion = plan.version;
          c.boardPlanVersion = plan.version;
          c.updated = Date.now();
          K.save(); K.changed();
          return { ok: true, taskId: existing.id, version: plan.version, updated: true, message: `Görev panosundaki kart Plan v${plan.version} ile güncellendi.` };
        }
      }
      const task = { id: randomUUID(), session: '', title: K.str('Konsey: ' + c.title, 240), description: K.str(plan.text, 40000), files: [], folders: [], markdownPath: c.markdownPath || '', councilVersion: plan.version, normalChatId: '', plan: false, goal: '', status: 'Yapılacak', target: '', created: Date.now(), error: '' };
      s.tasks.push(task); c.boardTaskId = task.id; c.boardPlanVersion = plan.version; c.updated = Date.now();
      K.save(); K.changed(); return { ok: true, taskId: task.id, version: plan.version, updated: false, message: `Plan v${plan.version} Görev Panosuna eklendi.` };
    }
    },
    councilSaveMarkdown: async (p, s, op) => {
      {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      const exp = resolveExportablePlan(c);
      let res;
      try {
        res = kanbanTransfer.saveTaskMarkdown(K.root(), {
          title: K.str(c.title || 'Zihin Konseyi Planı', 240),
          description: K.str(exp.text, 40000),
          files: [],
          folders: [],
          existingPath: K.str(c.markdownPath, 500)
        });
      } catch (err) {
        throw Error('Markdown dosyası diske yazılamadı (plan ekranda korundu): ' + String(err?.message || err).slice(0, 220));
      }
      c.markdownPath = res.relPath;
      c.updated = Date.now();
      K.save(); K.changed();
      return { ...res, version: exp.version };
    }
    },
    councilToNotebook: async (p, s, op) => {
      {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      const exp = resolveExportablePlan(c);
      const notes = s.notebook ||= [];
      const existing = c.notebookId && notes.find(n => n.id === c.notebookId);
      const note = { id: existing?.id || randomUUID(), kind: 'text', title: K.str(`Zihin Konseyi (v${exp.version}): ` + c.title, 120), body: K.str(exp.text, 20000), scene: '' };
      K.upsert(notes, note);
      c.notebookId = note.id;
      c.updated = Date.now();
      K.save(); K.changed();
      return note;
    }
    },
    councilToMemory: async (p, s, op) => {
      {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      const plan = planCouncilMemoryExport(c, { confirmPartial: Boolean(p?.confirmPartial) });
      if (plan.action === 'confirm') return plan;
      const dir = K.root();
      const mem = memory.read(dir);
      if (!mem.active) memory.action(dir, 'init', {});
      const added = memory.action(dir, 'add', {
        title: K.str(`Zihin Konseyi (v${plan.version}): ` + c.title, 120),
        body: K.str(plan.text, 6000),
        type: 'Karar',
        tags: ['konsey', 'plan', `v${plan.version}`]
      });
      c.memorySavedAt = Date.now();
      c.updated = Date.now();
      K.refreshFootprints(dir);
      K.save(); K.changed();
      return { ok: true, note: added, version: plan.version };
    }
    },
    councilToProject: async (p, s, op) => {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      const exp = resolveExportablePlan(c);
      const targetId = K.str(p?.projectId, 80);
      const targetFolderReq = K.str(p?.folder, 1000);
      const projects = Array.isArray(K.preferences?.projects) ? K.preferences.projects : [];
      const proj = targetId
        ? projects.find(x => x.id === targetId)
        : projects.find(x => x.folder && x.folder.toLowerCase() === targetFolderReq.toLowerCase());
      if (!proj || !proj.folder) throw Error('Hedef proje bulunamadı.');
      const curRoot = path.resolve(K.root()).toLowerCase();
      const dstRoot = path.resolve(proj.folder).toLowerCase();
      if (curRoot === dstRoot) throw Error('Konsey zaten bu projede açık.');
      if (!fs.existsSync(proj.folder)) throw Error('Hedef proje klasörü diskte bulunamadı: ' + proj.folder);
      const { transferTaskToProjectStore } = require('./task-ops.cjs');
      const curProjName = projects.find(x => x.folder && path.resolve(x.folder).toLowerCase() === curRoot)?.name || path.basename(K.root());
      const status = K.statuses.includes(p?.status) ? p.status : 'Yapılacak';
      const created = transferTaskToProjectStore({
        storeDir: K.base,
        targetFolder: proj.folder,
        taskData: {
          title: K.str('Konsey: ' + c.title, 240),
          description: K.str(exp.text, 40000),
          files: [],
          councilVersion: exp.version,
          plan: false,
          status,
          fromProject: curProjName
        }
      });
      const projLabel = proj.name || path.basename(proj.folder);
      return {
        ok: true,
        taskId: created.id,
        version: exp.version,
        targetProject: projLabel,
        status: created.status,
        message: `Plan v${exp.version} "${projLabel}" projesinin "${created.status}" sütununa gönderildi.`
      };
    },
    prewarmSession: async (p, s, op) => {
      {
      const mode = K.str(p?.mode, 20);
      if (mode === 'normal') {
        const id = K.str(p?.id, 80);
        const chat = (s.normalChats || []).find(c => c.id === id);
        if (chat) K.prewarmNormalChat(chat);
      } else if (mode === 'agent' || mode === 'team') {
        const target = K.str(p?.target, 90);
        const sess = K.str(p?.session, 80);
        if (target) K.prewarmTarget(target, sess);
      }
      return { ok: true, sessionWarmth: K.sessionPool ? K.sessionPool.snapshot() : {} };
    }
    },
    normalChatNew: async (p, s, op) => {
      {
      const entry = K.normalChat.create(p, K.preferences.normalChatDefaults || {});
      K.prewarmNormalChat(entry);
      K.save(); return entry.id
    }
    },
    normalChatConfigure: async (p, s, op) => {
      {
      const defaultDisabled = p.engine !== undefined && p.disabled === undefined ? (K.preferences.normalChatDefaults?.disabledByEngine?.[p.engine] || []) : undefined;
      const updated = K.normalChat.configure({
        id: K.required(p.id, 80),
        ...(p.engine !== undefined ? { engine: p.engine } : {}),
        ...(p.model !== undefined ? { model: p.model } : {}),
        ...(p.effort !== undefined ? { effort: p.effort } : {}),
        ...(p.fast !== undefined ? { fast: p.fast } : {}),
        ...(p.webMode !== undefined ? { webMode: p.webMode } : {}),
        ...(p.cliMode !== undefined ? { cliMode: p.cliMode } : {}),
        ...(p.title !== undefined ? { title: p.title } : {}),
        ...(typeof p.pinned === 'boolean' ? { pinned: p.pinned } : {}),
        ...(p.instruction !== undefined ? { instruction: p.instruction } : {}),
        ...(Array.isArray(p.disabled) ? { disabled: p.disabled } : {}),
        ...(defaultDisabled !== undefined ? { defaultDisabled } : {})
      });
      if (p.saveAsDefault === true && Array.isArray(p.disabled)) {
        const prevDef = K.preferences.normalChatDefaults || {};
        K.preferences.normalChatDefaults = {
          ...prevDef,
          disabledByEngine: { ...(prevDef.disabledByEngine || {}), [updated.engine]: [...(updated.disabled || [])] }
        };
        K.savePreferences();
      }
      K.sessionPool?.invalidate('normal:' + updated.id);
      K.prewarmNormalChat(updated);
      K.save(); return K.snapshot()
    }
    },
    normalChatSend: async (p, s, op) => {
      {
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = K.inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(K.root(), dir) || '.' }))];
      K.normalChat.send({ id: K.required(p.id, 80), text: K.str(p.text, 40000), files, folders, plan: !!p.plan });
      K.save(); return K.snapshot()
    }
    },
    normalChatSteer: async (p, s, op) => {
      {
      const res = await K.normalChat.steer({ id: K.required(p.id, 80), text: K.required(p.text, 4000) });
      K.save(); return { ...res, state: K.snapshot() };
      }
    },
    accountProfiles: async (p, s, op) => {
      {
      const ap = require('../account-profiles.cjs');
      if (p?.mode === 'save') {
        const next = ap.validateConfigState({ enabled: !!p.enabled, termsAccepted: !!p.termsAccepted, profiles: p.profiles });
        K.preferences.accountProfiles = next;
        K.savePreferences();
        return next;
      }
      return ap.validateConfigState(K.preferences.accountProfiles || {});
      }
    },
    normalChatSendNow: async (p, s, op) => {
      {
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = K.inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(K.root(), dir) || '.' }))];
      K.normalChat.sendNow({ id: K.required(p.id, 80), text: K.str(p.text, 40000), files, folders, plan: !!p.plan });
      K.save(); return K.snapshot()
    }
    },
    normalChatBgAction: async (p, s, op) => {
      {
      K.normalChat.bgAction(K.required(p.id, 80), p.mode === 'stop' ? 'stop' : 'check');
      K.save(); return K.snapshot()
    }
    },
    runCodeBlock: async (p, s, op) => {
      {
      const code = K.required(p.code, 20000);
      const lang = K.str(p.lang, 32).toLowerCase();
      const runId = K.str(p.runId, 80) || randomUUID();
      const startedAt = Date.now();
      const cwd = K.root();
      const { spawn } = require('node:child_process');
      const { killTree } = require('../engine.cjs');
      global.__katmanCodeRuns ||= new Map();
      const runs = global.__katmanCodeRuns;
      const old = runs.get(runId);
      if (old?.proc) { try { killTree(old.proc) } catch { } runs.delete(runId) }
      const isPs = ['ps1', 'powershell', 'pwsh'].includes(lang);
      const gitBashPaths = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'];
      const bashExe = process.platform === 'win32' ? gitBashPaths.find(f => fs.existsSync(f)) : '/bin/bash';
      let cmd, args, shellName;
      if (process.platform === 'win32' && !isPs && bashExe) {
        const script = 'set -e\n' + code.replace(/\r\n/g, '\n');
        cmd = bashExe; args = ['-lc', script]; shellName = 'bash';
      } else if (process.platform === 'win32') {
        const script = '$ErrorActionPreference = "Stop"\n' + code;
        cmd = 'powershell.exe'; args = ['-NoLogo', '-NoProfile', '-Command', script]; shellName = 'powershell';
      } else {
        const script = 'set -e\n' + code;
        cmd = '/bin/sh'; args = ['-lc', script]; shellName = 'sh';
      }
      const proc = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, FORCE_COLOR: '0' } });
      const entry = { proc, runId, startedAt, stopped: false };
      runs.set(runId, entry);
      const emit = ev => { if (K.win && !K.win.isDestroyed()) K.win.webContents.send('code-run', ev) };
      proc.stdout?.on('data', b => emit({ runId, type: 'data', stream: 'stdout', chunk: String(b) }));
      proc.stderr?.on('data', b => emit({ runId, type: 'data', stream: 'stderr', chunk: String(b) }));
      proc.on('error', err => {
        if (runs.get(runId) === entry) runs.delete(runId);
        emit({ runId, type: 'done', exitCode: 1, error: String(err.message || err), stopped: entry.stopped, durationMs: Date.now() - startedAt });
      });
      proc.on('close', exitCode => {
        if (runs.get(runId) === entry) runs.delete(runId);
        emit({ runId, type: 'done', exitCode: entry.stopped ? -1 : (exitCode ?? 0), stopped: entry.stopped, durationMs: Date.now() - startedAt });
      });
      return { runId, startedAt, shell: shellName, cwd };
    }
    },
    stopCodeBlock: async (p, s, op) => {
      {
      const runId = K.required(p.runId, 80);
      const runs = global.__katmanCodeRuns;
      const entry = runs?.get(runId);
      if (entry) {
        entry.stopped = true;
        runs.delete(runId);
        try { require('../engine.cjs').killTree(entry.proc) } catch { }
        if (K.win && !K.win.isDestroyed()) {
          K.win.webContents.send('code-run', { runId, type: 'done', exitCode: -1, stopped: true, durationMs: Date.now() - entry.startedAt });
        }
      }
      return { stopped: !!entry };
    }
    },
    normalChatStop: async (p, s, op) => {
      { K.normalChat.stop(K.required(p.id, 80)); return K.snapshot() }
    },
    normalChatUnqueue: async (p, s, op) => {
      { K.normalChat.unqueue(K.required(p.id, 80), K.required(p.queueId, 80)); K.save(); return K.snapshot() }
    },
    normalChatQueueMove: async (p, s, op) => {
      { K.normalChat.moveQueue(K.required(p.id, 80), K.required(p.queueId, 80), p.dir === 'up' ? 'up' : 'down'); K.save(); return K.snapshot() }
    },
    normalChatQueueSendNow: async (p, s, op) => {
      { K.normalChat.sendQueuedNow(K.required(p.id, 80), K.required(p.queueId, 80)); K.save(); return K.snapshot() }
    },
    normalChatResume: async (p, s, op) => {
      { K.normalChat.resume(K.required(p.id, 80)); K.save(); return K.snapshot() }
    },
    normalChatQuotaCancel: async (p, s, op) => {
      { K.normalChat.cancelQuota(K.required(p.id, 80)); K.save(); return K.snapshot() }
    },
    normalChatFork: async (p, s, op) => {
      { const copy = K.normalChat.fork(K.required(p.id, 80), K.str(p.messageId, 80)); K.save(); return copy.id }
    },
    normalChatDelete: async (p, s, op) => {
      {
        const nid = K.required(p.id, 80);
        K.sessionPool?.invalidate('normal:' + nid);
        K.normalChat.delete(nid, { force: Boolean(p?.force) });
        if (s.sessionGroupMap && typeof s.sessionGroupMap === 'object') {
          delete s.sessionGroupMap[JSON.stringify(['__normal__', nid])];
        }
        K.save(); K.changed(); return K.snapshot();
      }
    },
    deleteSessionsBulk: async (p, s, op) => {
      {
      const items = Array.isArray(p?.items) ? p.items : [];
      const force = Boolean(p?.force);
      for (const it of items) {
        const target = K.str(it?.target, 90), id = typeof it?.id === 'string' ? it.id : '';
        if (!target) continue;
        if (s.sessionGroupMap && typeof s.sessionGroupMap === 'object') {
          delete s.sessionGroupMap[JSON.stringify([target, id || ''])];
        }
        if (target === '__normal__') {
          try { K.normalChat.delete(id, { force }) } catch (err) { if (!force) throw err }
          continue;
        }
        const owned = s.tasks.filter(task => task.target === target && (task.session || '') === id);
        const activeOwned = owned.filter(task => K.office.runs.has(task.id));
        if (activeOwned.length && !force) throw Error('Oturumda görev çalışıyor.');
        if (force) {
          for (const task of activeOwned) K.office.runs.get(task.id)?.ctl.abort();
          for (const task of owned) { K.clearQuota(task); if (task.queued) delete task.queued }
        }
        const savedSessions = new Map(s.tasks.map(task => [task.id, task.session || '']));
        s.messages = s.messages.filter(message => message.target !== target || (message.session ?? savedSessions.get(message.task) ?? '') !== id);
        if (id === '') {
          const detached = randomUUID();
          for (const task of owned) task.session = detached;
        }
        s.sessions = s.sessions.filter(session => !(session.target === target && session.id === id));
        for (const key of Object.keys(s.nativeSessions)) {
          const [owner, sess] = JSON.parse(key);
          if (owner === target && sess === id) delete s.nativeSessions[key];
        }
      }
      K.save(); K.changed(); return K.snapshot();
    }
    },
    normalChatWorktree: async (p, s, op) => {
      { const nid = K.required(p.id, 80); K.sessionPool?.invalidate('normal:' + nid); K.normalChat.worktree(nid, K.required(p.mode, 20), require('../worktree.cjs'), K.root()); const ch = (s.normalChats || []).find(c => c.id === nid); if (ch) K.prewarmNormalChat(ch); K.save(); return K.snapshot() }
    },
    listNativeSessions: async (p, s, op) => {
      {
      const {listSessions}=require('../cli-sessions.cjs');
      const result=listSessions(K.root());
      return {claude:result.claude||[],codex:result.codex||[]};
      }
    },
    normalChatImportSession: async (p, s, op) => {
      {
      const {isValidSessionId}=require('../cli-sessions.cjs');
      const chatId=K.required(p.id,80);
      const sessionId=K.str(p.sessionId,160);
      const engine=K.str(p.engine,20);
      if(!sessionId||!isValidSessionId(sessionId))throw Error('Geçersiz oturum kimliği.');
      if(!['claude','codex'].includes(engine))throw Error('Geçersiz motor.');
      if(K.normalChat.isRunning(chatId))throw Error('Sohbet şu anda çalışıyor; oturum içe aktarılamaz.');
      const chat=K.normalChat.find(chatId);
      chat.nativeSessionId=sessionId;
      chat.engine=engine;
      K.sessionPool?.invalidate('normal:'+chatId);
      K.save();
      K.changed();
      return K.snapshot();
      }
    },
    normalChatOpenTerminal: async (p, s, op) => {
      {
      const {isValidSessionId}=require('../cli-sessions.cjs');
      const {resolveTool}=require('../engine.cjs');
      const chatId=K.required(p.id,80);
      const chat=K.normalChat.find(chatId);
      if(K.normalChat.isRunning(chatId))throw Error('Sohbet şu anda çalışıyor; terminal açılamaz.');
      if(!chat.nativeSessionId)throw Error('Bu sohbet yerel bir oturuma bağlı değil.');
      const sessionId=chat.nativeSessionId;
      if(!isValidSessionId(sessionId))throw Error('Geçersiz oturum kimliği formatı.');
      const engine=chat.engine||'claude';
      const cwd=K.root();
      let terminalId;
      if(engine==='claude'){
        const tool=resolveTool(engine);
        const args=['--resume',sessionId];
        terminalId=randomUUID();
        const label='Claude · '+sessionId.slice(0,8)+'...';
        if(tool){
          K.makeTerminal(terminalId,label,'',{file:tool.file,argv:[...(tool.args||[]),...args],engine,cwd,cols:p?.cols,rows:p?.rows});
        }else{
          K.makeTerminal(terminalId,label,'claude --resume '+sessionId,{engine,cwd,cols:p?.cols,rows:p?.rows});
        }
      }else if(engine==='codex'){
        const tool=resolveTool(engine);
        const args=['resume',sessionId];
        terminalId=randomUUID();
        const label='Codex · '+sessionId.slice(0,8)+'...';
        if(tool){
          K.makeTerminal(terminalId,label,'',{file:tool.file,argv:[...(tool.args||[]),...args],engine,cwd,cols:p?.cols,rows:p?.rows});
        }else{
          K.makeTerminal(terminalId,label,'codex resume '+sessionId,{engine,cwd,cols:p?.cols,rows:p?.rows});
        }
      }else{
        throw Error('Motor desteklenmiyor: '+engine);
      }
      return {ok:true,terminalId};
      }
    },
    openSessionTerminal: async (p, s, op) => {
      {
      const {isValidSessionId}=require('../cli-sessions.cjs');
      const {resolveTool}=require('../engine.cjs');
      const target=K.required(p.target,90);
      const session=K.str(p.session,80);
      const agentId=K.str(p.agentId,80);
      const team=(s.teams||[]).find(t=>t.id===target);
      const wantedAgentId=agentId||(team?team.lead:target);
      const agent=(s.agents||[]).find(a=>a.id===wantedAgentId);
      if(!agent)throw Error('Ajan bulunamadı.');
      const entry=Object.entries(s.nativeSessions||{}).find(([k,v])=>{
        if(!v||typeof v!=='string')return false;
        try{const arr=JSON.parse(k);return Array.isArray(arr)&&arr[0]===target&&(arr[1]||'')===session&&arr.includes(agent.id)}catch{return false}
      });
      if(!entry)throw Error('Bu ajan oturumu henüz yerel bir CLI oturumuna bağlı değil.');
      const sessionId=entry[1];
      if(!isValidSessionId(sessionId))throw Error('Geçersiz oturum kimliği formatı.');
      const engine=agent.engine||'claude';
      const sessObj=(s.sessions||[]).find(x=>x.id===session&&x.target===target);
      const cwd=(sessObj?.worktree?.path&&fs.existsSync(sessObj.worktree.path))?sessObj.worktree.path:K.root();
      const tool=resolveTool(engine);
      const terminalId=randomUUID();
      const label=(agent.name||engine)+' · '+sessionId.slice(0,8)+'...';
      if(engine==='claude'){
        const args=['--resume',sessionId];
        if(tool)K.makeTerminal(terminalId,label,'',{file:tool.file,argv:[...(tool.args||[]),...args],engine,cwd,cols:p?.cols,rows:p?.rows});
        else K.makeTerminal(terminalId,label,'claude --resume '+sessionId,{engine,cwd,cols:p?.cols,rows:p?.rows});
      }else if(engine==='codex'){
        const args=['resume',sessionId];
        if(tool)K.makeTerminal(terminalId,label,'',{file:tool.file,argv:[...(tool.args||[]),...args],engine,cwd,cols:p?.cols,rows:p?.rows});
        else K.makeTerminal(terminalId,label,'codex resume '+sessionId,{engine,cwd,cols:p?.cols,rows:p?.rows});
      }else{
        throw Error('Terminalde açma şu an Claude Code ve Codex için desteklenir: '+engine);
      }
      return {ok:true,terminalId,sessionId,engine};
      }
    },
    terminalPopout: async (p, s, op) => {
      {
      const {spawn}=require('node:child_process');
      const cwd=p?.cwd&&fs.existsSync(String(p.cwd))?String(p.cwd):K.root();
      const engine=K.str(p?.engine,20);
      const sessionId=K.str(p?.sessionId,160);
      const {isValidSessionId}=require('../cli-sessions.cjs');
      let cmdLine='';
      if(sessionId&&isValidSessionId(sessionId)){
        if(engine==='claude')cmdLine='claude --resume '+sessionId;
        else if(engine==='codex')cmdLine='codex resume '+sessionId;
      }
      if(process.platform==='win32'){
        const psCmd=cmdLine
          ? `Set-Location -LiteralPath '${cwd.replace(/'/g,"''")}'; ${cmdLine}`
          : `Set-Location -LiteralPath '${cwd.replace(/'/g,"''")}'`;
        const child=spawn('cmd.exe',['/c','start','Katman Terminal','powershell.exe','-NoExit','-Command',psCmd],{cwd,detached:true,stdio:'ignore',windowsHide:false});
        child.unref();
        return {ok:true,popped:true,cwd};
      }
      return {ok:false,popped:false,cwd};
      }
    },
    richResults: async (p, s, op) => {
      const rr = require('../rich-results.cjs');
      return rr.extractRichResults(K.str(p.text, 100000), { projectRoot: K.root(), edited: Array.isArray(p.edited) ? p.edited : [] });
    },
    branchTree: async (p, s, op) => {
      const rr = require('../rich-results.cjs');
      return rr.buildBranchTree(s.normalChats || [], s.sessions || []);
    },
    globalHistorySearch: async (p, s, op) => {
      const rr = require('../rich-results.cjs');
      return { hits: rr.searchAllHistory(s, K.str(p.query, 400), { store: K.store || null, limit: Number(p.limit) || 40 }) };
    },
    modelAdvisorSuggest: async (p, s, op) => {
      const ma = require('../model-advisor.cjs');
      return ma.suggestModelAndEffort(K.str(p.text, 20000), { engine: K.str(p.engine, 20) || 'claude', currentModel: K.str(p.model, 120), currentEffort: K.str(p.effort, 40) });
    },
    costBreakdown: async (p, s, op) => {
      const ma = require('../model-advisor.cjs');
      return ma.computeCostBreakdown(s);
    },
    validateTeamScope: async (p, s, op) => {
      const ma = require('../model-advisor.cjs');
      return ma.validateScopePaths(Array.isArray(p.files) ? p.files : [], { allowPaths: p.allowPaths, denyPaths: p.denyPaths });
    },
    accountProfilesSave: async (p, s, op) => {
      const ap = require('../account-profiles.cjs');
      const cur = ap.validateConfigState(K.preferences.accountProfiles);
      const next = ap.validateConfigState({
        enabled: p?.enabled !== undefined ? Boolean(p.enabled) : cur.enabled,
        termsAccepted: p?.termsAccepted !== undefined ? Boolean(p.termsAccepted) : cur.termsAccepted,
        profiles: Array.isArray(p?.profiles) ? p.profiles : cur.profiles
      });
      if (p?.enabled && !next.termsAccepted) {
        throw Error('Çoklu hesap profillerini açmadan önce sağlayıcı kullanım şartları bildirimini onaylamalısın.');
      }
      K.preferences.accountProfiles = next;
      K.savePreferences();
      K.changed();
      return K.snapshot();
    },
    routineSave: async (p, s, op) => {
      const rt = require('../routines.cjs');
      s.routines ||= [];
      const item = rt.createRoutine(p || {});
      s.routines.push(item);
      K.save(); K.changed();
      return item;
    },
    routineApprove: async (p, s, op) => {
      if (!K.routineManager) throw Error('Rutin yöneticisi aktif değil.');
      const r = K.routineManager.approve(K.required(p.id, 80));
      K.save(); return r;
    },
    routineSnooze: async (p, s, op) => {
      const rt = require('../routines.cjs');
      const item = (s.routines || []).find(r => r.id === K.required(p.id, 80));
      if (!item) throw Error('Rutin bulunamadı.');
      rt.snoozeRoutine(item, Number(p.minutes) || 30);
      K.save(); K.changed();
      return item;
    },
    routineToggle: async (p, s, op) => {
      const item = (s.routines || []).find(r => r.id === K.required(p.id, 80));
      if (!item) throw Error('Rutin bulunamadı.');
      item.enabled = p?.enabled !== undefined ? Boolean(p.enabled) : !item.enabled;
      if (!item.enabled) item.pendingApproval = false;
      K.save(); K.changed();
      return K.snapshot();
    },
    routineDelete: async (p, s, op) => {
      const rid = K.required(p.id, 80);
      s.routines = (s.routines || []).filter(r => r.id !== rid);
      K.save(); K.changed();
      return K.snapshot();
    },
    skillPropose: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      const mem = memory.read(K.root());
      return { proposals: sk.proposeSkillsFromMemory(mem.notes || [], { minRepeat: Number(p?.minRepeat) || 3 }) };
    },
    skillSync: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      const saved = sk.saveSkillVersion(K.root(), K.required(p.name, 80), K.required(p.content, 60000));
      const synced = sk.syncSkillAcrossEngines(K.root(), saved.name, K.required(p.content, 60000), Array.isArray(p.engines) ? p.engines : ['claude', 'codex', 'agents']);
      return { version: saved, synced };
    },
    skillVersions: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      return { versions: sk.listSkillVersions(K.root(), K.required(p.name, 80)) };
    },
    skillRollback: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      const restored = sk.rollbackSkillVersion(K.root(), K.required(p.name, 80), K.required(p.versionId, 80));
      const synced = sk.syncSkillAcrossEngines(K.root(), restored.name, restored.content, Array.isArray(p.engines) ? p.engines : ['claude', 'codex', 'agents']);
      return { restored, synced };
    },
    teamOptimization: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      const team = (s.teams || []).find(t => t.id === K.required(p.teamId, 80));
      if (!team) throw Error('Takım bulunamadı.');
      return sk.analyzeTeamOptimization(team, s.agents || [], s.tasks || [], s.roles || []);
    },
    teamAutonomySet: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      const team = (s.teams || []).find(t => t.id === K.required(p.teamId, 80));
      if (!team) throw Error('Takım bulunamadı.');
      const mode = K.required(p.autonomyMode, 20);
      if (!sk.AUTONOMY_MODES.includes(mode)) throw Error('Geçersiz otonomi modu.');
      team.autonomyMode = mode;
      K.save(); K.changed();
      return K.snapshot();
    },
    teamOptimizationApply: async (p, s, op) => {
      const sk = require('../skill-ops.cjs');
      const team = (s.teams || []).find(t => t.id === K.required(p.teamId, 80));
      if (!team) throw Error('Takım bulunamadı.');
      const analysis = sk.analyzeTeamOptimization(team, s.agents || [], s.tasks || [], s.roles || []);
      const proposal = (analysis?.proposals || []).find(x => x.id === K.required(p.proposalId, 80));
      if (!proposal) throw Error('Uygulanacak ekip önerisi bulunamadı.');
      const res = sk.applyTeamProposalWithUndo(team, proposal);
      s.teamUndoSnapshots ||= {};
      s.teamUndoSnapshots[team.id] = { ...res.undoSnapshot, proposalTitle: proposal.title, at: Date.now() };
      K.save(); K.changed();
      return { applied: true, proposal, snapshot: K.snapshot() };
    },
    teamOptimizationUndo: async (p, s, op) => {
      const team = (s.teams || []).find(t => t.id === K.required(p.teamId, 80));
      if (!team) throw Error('Takım bulunamadı.');
      const undo = s.teamUndoSnapshots?.[team.id];
      if (!undo) throw Error('Geri alınacak ekip değişikliği bulunamadı.');
      if (undo.limits) team.limits = structuredClone(undo.limits);
      if (Array.isArray(undo.members) && undo.members.length) team.members = [...undo.members];
      delete s.teamUndoSnapshots[team.id];
      K.save(); K.changed();
      return K.snapshot();
    },
    cuaEvaluate: async (p, s, op) => {
      if (!K.cuaGate) throw Error('CUA izin kapısı başlatılmadı.');
      const res = K.cuaGate.evaluateAction(p || {});
      K.changed();
      return res;
    },
    cuaApproveDomain: async (p, s, op) => {
      if (!K.cuaGate) throw Error('CUA izin kapısı başlatılmadı.');
      const sessionKey = K.required(p.sessionKey, 120);
      const domain = K.required(p.domain, 160).toLowerCase();
      K.cuaGate.approveDomain(sessionKey, domain);
      K.preferences.cuaApprovedDomains ||= {};
      const list = Array.isArray(K.preferences.cuaApprovedDomains[sessionKey]) ? K.preferences.cuaApprovedDomains[sessionKey] : [];
      if (!list.includes(domain)) K.preferences.cuaApprovedDomains[sessionKey] = [...list, domain];
      K.savePreferences();
      K.changed();
      return { ok: true, snapshot: K.snapshot() };
    },
    cuaRevokeSession: async (p, s, op) => {
      if (!K.cuaGate) throw Error('CUA izin kapısı başlatılmadı.');
      const sessionKey = K.required(p.sessionKey, 120);
      K.cuaGate.revokeSession(sessionKey);
      if (K.preferences.cuaApprovedDomains && sessionKey in K.preferences.cuaApprovedDomains) {
        delete K.preferences.cuaApprovedDomains[sessionKey];
        K.savePreferences();
      }
      K.changed();
      return K.snapshot();
    },
    sessionGroupCreate: async (p, s, op) => {
      const name = K.required(p?.name, 60);
      if (!Array.isArray(s.sessionGroups)) s.sessionGroups = [];
      if (!s.sessionGroupMap || typeof s.sessionGroupMap !== 'object') s.sessionGroupMap = {};
      if (s.sessionGroups.length >= 60) throw Error('En fazla 60 oturum grubu oluşturulabilir.');
      const group = { id: randomUUID(), name, collapsed: false, createdAt: Date.now() };
      s.sessionGroups.push(group);
      const keys = Array.isArray(p?.keys) ? p.keys.filter(k => typeof k === 'string' && k && k.length <= 240).slice(0, 500) : [];
      for (const key of keys) s.sessionGroupMap[key] = group.id;
      K.save(); K.changed();
      return K.snapshot();
    },
    sessionGroupRename: async (p, s, op) => {
      const id = K.required(p?.id, 80);
      const name = K.required(p?.name, 60);
      const group = (Array.isArray(s.sessionGroups) ? s.sessionGroups : []).find(g => g.id === id);
      if (!group) throw Error('Oturum grubu bulunamadı.');
      group.name = name;
      K.save(); K.changed();
      return K.snapshot();
    },
    sessionGroupToggle: async (p, s, op) => {
      const id = K.required(p?.id, 80);
      const group = (Array.isArray(s.sessionGroups) ? s.sessionGroups : []).find(g => g.id === id);
      if (!group) throw Error('Oturum grubu bulunamadı.');
      group.collapsed = !group.collapsed;
      K.save(); K.changed();
      return K.snapshot();
    },
    sessionGroupDelete: async (p, s, op) => {
      const id = K.required(p?.id, 80);
      if (!Array.isArray(s.sessionGroups)) s.sessionGroups = [];
      const exists = s.sessionGroups.some(g => g.id === id);
      if (!exists) throw Error('Oturum grubu bulunamadı.');
      s.sessionGroups = s.sessionGroups.filter(g => g.id !== id);
      if (s.sessionGroupMap && typeof s.sessionGroupMap === 'object') {
        for (const [k, v] of Object.entries(s.sessionGroupMap)) {
          if (v === id) delete s.sessionGroupMap[k];
        }
      }
      K.save(); K.changed();
      return K.snapshot();
    },
    sessionGroupAssign: async (p, s, op) => {
      const rawKeys = Array.isArray(p?.keys) ? p.keys : (typeof p?.key === 'string' ? [p.key] : []);
      const keys = [...new Set(rawKeys.filter(k => typeof k === 'string' && k && k.length <= 240))].slice(0, 500);
      if (!keys.length) throw Error('Taşınacak oturum seçilmedi.');
      const groupId = K.str(p?.groupId, 80);
      if (!Array.isArray(s.sessionGroups)) s.sessionGroups = [];
      if (!s.sessionGroupMap || typeof s.sessionGroupMap !== 'object') s.sessionGroupMap = {};
      if (groupId) {
        const group = s.sessionGroups.find(g => g.id === groupId);
        if (!group) throw Error('Hedef oturum grubu bulunamadı.');
        group.collapsed = false;
        for (const key of keys) s.sessionGroupMap[key] = groupId;
      } else {
        for (const key of keys) delete s.sessionGroupMap[key];
      }
      K.save(); K.changed();
      return K.snapshot();
    },
    browser: async (p, s, op) => {
      const bm = K.browserManager;
      if (!bm) throw Error('Tarayıcı yöneticisi hazır değil.');
      const sub = String(p?.op || 'state');
      if (sub === 'state') return bm.snapshot();
      if (sub === 'open') return bm.setPanelOpen(true);
      if (sub === 'close') return bm.setPanelOpen(false);
      if (sub === 'toggle') return bm.setPanelOpen(!bm.panelOpen);
      if (sub === 'bounds') { bm.setBounds(p?.bounds || p); return { ok: true }; }
      if (sub === 'suspend') { bm.setSuspended(Boolean(p?.value)); return { ok: true }; }
      if (sub === 'newTab') { bm.createNewTab({ url: K.str(p?.url, 2000), activate: true }); return bm.snapshot(); }
      if (sub === 'selectTab') return bm.selectTab(K.required(p?.tabId, 80));
      if (sub === 'closeTab') return bm.closeTab(K.required(p?.tabId, 80));
      if (sub === 'navigate') {
        await bm.navigate(K.required(p?.url, 2000), { newTab: Boolean(p?.newTab), waitForLoad: false });
        return bm.snapshot();
      }
      if (sub === 'back') return bm.goBack();
      if (sub === 'forward') return bm.goForward();
      if (sub === 'reload') return bm.reload();
      if (sub === 'home') return bm.goHome();
      if (sub === 'settings') { bm.updateSettings(p?.settings || p); return bm.snapshot(); }
      if (sub === 'removeHistory') { bm.removeHistoryItem(K.required(p?.key, 400)); return bm.snapshot(); }
      if (sub === 'agentShot') {
        const shot = await bm.captureScreenshot({ saveToAttach: Boolean(p?.saveToAttach), format: 'jpeg', quality: 84 });
        return { url: shot.url, title: shot.title, width: shot.width, height: shot.height, dataUrl: shot.dataUrl, fileName: shot.fileName, file: shot.file };
      }
      if (sub === 'agentShotToKanban') {
        const shot = await bm.captureScreenshot({ saveToAttach: true, format: 'jpeg', quality: 84 });
        if (!shot.file) throw Error('Ekran görüntüsü ek dosyası oluşturulamadı.');
        const targetTaskId = K.str(p?.taskId, 80);
        if (targetTaskId) {
          const existing = (s.tasks || []).find(t => t.id === targetTaskId);
          if (!existing) throw Error('Seçilen Kanban kartı bulunamadı.');
          existing.files = [...(existing.files || []), shot.file];
          const note = K.str(p?.note, 2000).trim();
          const urlLine = shot.url ? `Sayfa: ${shot.url}` : '';
          if (note || urlLine) {
            const extra = [note, urlLine].filter(Boolean).join('\n');
            existing.description = existing.description ? `${existing.description}\n\n${extra}` : extra;
          }
          K.save(); K.changed();
          return { ok: true, mode: 'existing', taskId: existing.id, title: existing.title, file: shot.file, state: K.snapshot() };
        }
        const title = K.str(p?.title, 240).trim() || (`Tarayıcı: ${shot.title || shot.url || 'Ekran görüntüsü'}`).slice(0, 120);
        const note = K.str(p?.note, 4000).trim();
        const desc = [note, shot.url ? `URL: ${shot.url}` : ''].filter(Boolean).join('\n\n') || title;
        const status = K.statuses.includes(p?.status) ? p.status : 'Yapılacak';
        const { randomUUID: mkId } = require('node:crypto');
        const newTask = {
          id: mkId(),
          session: '',
          title,
          description: desc,
          files: [shot.file],
          folders: [],
          markdownPath: '',
          normalChatId: '',
          plan: false,
          depth: 'dengeli',
          goal: '',
          status,
          target: '',
          created: Date.now(),
          error: ''
        };
        s.tasks.push(newTask);
        K.save(); K.changed();
        return { ok: true, mode: 'new', taskId: newTask.id, title: newTask.title, file: shot.file, state: K.snapshot() };
      }
      throw Error('Geçersiz tarayıcı işlemi.');
    },
  };
  return ops;
}

module.exports = { create, resolveExportablePlan, planCouncilBoardExport, planCouncilMemoryExport };

// Zihin Konseyi, Normal Sohbet ve kod bloğu çalıştırma: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const memory = require('../memory.cjs');
const kanbanTransfer = require('../kanban-transfer.cjs');

function create(K) {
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
      if (p?.topic !== undefined) K.council.setTopic(id, p.topic, p.title);
      K.council.start(id);
      K.save(); return K.snapshot()
    }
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
      { K.council.reopen(K.str(K.required(p?.id, 80), 80), K.str(p?.note, 4000)); K.save(); return K.snapshot() }
    },
    councilUpdateParticipant: async (p, s, op) => {
      {
      K.council.updateParticipant(K.str(K.required(p?.id, 80), 80), K.str(K.required(p?.participantId, 80), 80), {
        ...(p?.model !== undefined ? { model: p.model } : {}),
        ...(p?.effort !== undefined ? { effort: p.effort } : {})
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
      if (!c.finalPlan) throw Error('Konseyin henüz ortak bir planı yok.');
      const existing = c.boardTaskId && s.tasks.find(x => x.id === c.boardTaskId);
      if (existing) return existing.id;
      const task = { id: randomUUID(), session: '', title: K.str('Konsey: ' + c.title, 240), description: K.str(c.finalPlan, 40000), files: [], folders: [], markdownPath: c.markdownPath || '', normalChatId: '', plan: false, goal: '', status: 'Yapılacak', target: '', created: Date.now(), error: '' };
      s.tasks.push(task); c.boardTaskId = task.id; c.updated = Date.now();
      K.save(); K.changed(); return task.id
    }
    },
    councilSaveMarkdown: async (p, s, op) => {
      {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      if (!c.finalPlan) throw Error('Konseyin henüz ortak bir planı yok.');
      const res = kanbanTransfer.saveTaskMarkdown(K.root(), {
        title: K.str(c.title || 'Zihin Konseyi Planı', 240),
        description: K.str(c.finalPlan, 40000),
        files: [],
        folders: [],
        existingPath: K.str(c.markdownPath, 500)
      });
      c.markdownPath = res.relPath;
      c.updated = Date.now();
      K.save(); K.changed();
      return res;
    }
    },
    councilToNotebook: async (p, s, op) => {
      {
      const c = K.council.find(K.str(K.required(p?.id, 80), 80));
      if (!c.finalPlan) throw Error('Konseyin henüz ortak bir planı yok.');
      const notes = s.notebook ||= [];
      const existing = c.notebookId && notes.find(n => n.id === c.notebookId);
      const note = { id: existing?.id || randomUUID(), kind: 'text', title: K.str('Zihin Konseyi: ' + c.title, 120), body: K.str(c.finalPlan, 20000), scene: '' };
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
      if (!c.finalPlan) throw Error('Konseyin henüz ortak bir planı yok.');
      const dir = K.root();
      const mem = memory.read(dir);
      if (!mem.active) memory.action(dir, 'init', {});
      const added = memory.action(dir, 'add', {
        title: K.str('Zihin Konseyi: ' + c.title, 120),
        body: K.str(c.finalPlan, 6000),
        type: 'Karar',
        tags: ['konsey', 'plan']
      });
      c.memorySavedAt = Date.now();
      c.updated = Date.now();
      K.refreshFootprints(dir);
      K.save(); K.changed();
      return added;
    }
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
      { const nid = K.required(p.id, 80); K.sessionPool?.invalidate('normal:' + nid); K.normalChat.delete(nid, { force: Boolean(p?.force) }); K.save(); return K.snapshot() }
    },
    deleteSessionsBulk: async (p, s, op) => {
      {
      const items = Array.isArray(p?.items) ? p.items : [];
      const force = Boolean(p?.force);
      for (const it of items) {
        const target = K.str(it?.target, 90), id = typeof it?.id === 'string' ? it.id : '';
        if (!target) continue;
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
  };
  return ops;
}

module.exports = { create };

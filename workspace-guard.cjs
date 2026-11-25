'use strict';
// Üç mod (Normal Sohbet, Bireysel Ajan, Ekip) arasında ortak çalışma klasörü yazma koordinasyonu.
// Aynı çalışma klasörüne (workdir) aynı anda yalnızca bir yazabilir oturum erişir;
// gerçekten salt okunur görevler ve ayrı Git çalışma ağaçları paralel ilerler.
const path = require('node:path');

const MAX_TRACKED_FILES = 16;

function normDir(dir) {
  if (!dir) return '';
  const resolved = path.resolve(String(dir));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

class WorkspaceGuard {
  constructor({ onChange = null, onRelease = null, strictLock = false } = {}) {
    this.leases = new Map();
    this.onChange = onChange;
    this.onRelease = onRelease;
    this.strictLock = Boolean(strictLock);
  }

  blockerFor({ workdir, write = true, sessionKey = '', runId = '' } = {}) {
    if (!this.strictLock || !write) return null;
    const key = normDir(workdir);
    if (!key) return null;
    for (const h of this.leases.values()) {
      if (!h.write) continue;
      if (h.normWorkdir !== key) continue;
      if (runId && h.runId === runId) continue;
      if (sessionKey && h.sessionKey === sessionKey) continue;
      return {
        reason: 'workdir-busy',
        workdir: h.workdir,
        holderRunId: h.runId,
        holderMode: h.mode,
        holderSessionKey: h.sessionKey,
        holderSession: h.sessionName,
        holderTitle: h.title,
        holderTarget: h.target,
        holderSessionId: h.sessionId,
        files: [...h.files].slice(0, 6)
      };
    }
    return null;
  }

  peersIn({ workdir, sessionKey = '', runId = '' } = {}) {
    const key = normDir(workdir);
    if (!key) return [];
    const out = [];
    for (const h of this.leases.values()) {
      if (h.normWorkdir !== key) continue;
      if (runId && h.runId === runId) continue;
      if (sessionKey && h.sessionKey === sessionKey) continue;
      out.push(h);
    }
    return out;
  }

  peerContextFor({ workdir, sessionKey = '', runId = '' } = {}) {
    const peers = this.peersIn({ workdir, sessionKey, runId });
    if (!peers.length) return '';
    const lines = peers.slice(0, 4).map(p => {
      const modeLbl = p.mode === 'team' ? 'Ekip' : p.mode === 'individual' ? 'Bireysel ajan' : 'Normal sohbet';
      const touched = p.files.length ? ` | touched files: ${p.files.slice(0, 6).join(', ')}` : '';
      return `- ${modeLbl} "${p.sessionName}" (${p.write ? 'write' : 'read-only'}): ${p.title || 'active task'}${touched}`;
    });
    return [
      'Parallel sibling sessions currently running in this same project folder:',
      ...lines,
      'Stay strictly within your own task scope and avoid overwriting files actively edited by sibling sessions unless your task explicitly requires it.'
    ].join('\n');
  }

  acquire({ runId, mode, sessionKey, sessionName, target = '', sessionId = '', title = '', workdir, write = true } = {}) {
    if (!runId) throw Error('Çalışma kimliği gerekli.');
    const blocker = this.blockerFor({ workdir, write, sessionKey, runId });
    if (blocker) return { ok: false, blocker };
    const lease = {
      runId: String(runId),
      mode: mode || 'normal',
      sessionKey: String(sessionKey || runId),
      sessionName: String(sessionName || 'Oturum').slice(0, 80),
      target: String(target || ''),
      sessionId: String(sessionId || ''),
      title: String(title || '').slice(0, 120),
      workdir: String(workdir || ''),
      normWorkdir: normDir(workdir),
      write: Boolean(write),
      files: [],
      conflicts: [],
      startedAt: Date.now()
    };
    this.leases.set(lease.runId, lease);
    this.onChange?.();
    return { ok: true, lease };
  }

  noteFile(runId, relPath) {
    const lease = this.leases.get(String(runId || ''));
    const clean = String(relPath || '').replace(/\\/g, '/').trim();
    if (!lease || !clean) return { added: false, conflict: null };
    let added = false;
    if (!lease.files.includes(clean)) {
      lease.files.push(clean);
      if (lease.files.length > MAX_TRACKED_FILES) lease.files = lease.files.slice(-MAX_TRACKED_FILES);
      added = true;
    }
    let conflict = null;
    for (const h of this.leases.values()) {
      if (h.runId === lease.runId || h.sessionKey === lease.sessionKey) continue;
      if (h.normWorkdir !== lease.normWorkdir) continue;
      if (h.files.includes(clean)) {
        conflict = { runId: h.runId, sessionName: h.sessionName, mode: h.mode, file: clean };
        if (!lease.conflicts.includes(clean)) lease.conflicts.push(clean);
        if (!h.conflicts.includes(clean)) h.conflicts.push(clean);
        break;
      }
    }
    if (added || conflict) this.onChange?.();
    return { added, conflict };
  }

  release(runId) {
    const key = String(runId || '');
    const prev = this.leases.get(key);
    if (!prev) return false;
    this.leases.delete(key);
    this.onRelease?.(prev);
    this.onChange?.();
    return true;
  }

  clear() {
    if (!this.leases.size) return;
    this.leases.clear();
    this.onChange?.();
  }

  snapshot() {
    return {
      runs: [...this.leases.values()].map(l => ({
        runId: l.runId,
        mode: l.mode,
        sessionKey: l.sessionKey,
        sessionName: l.sessionName,
        target: l.target,
        sessionId: l.sessionId,
        title: l.title,
        workdir: l.workdir,
        write: l.write,
        files: [...l.files],
        startedAt: l.startedAt
      }))
    };
  }
}

module.exports = { WorkspaceGuard, normDir };

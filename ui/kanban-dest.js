// Kanban kartı için gönderilecek yer / açık oturum hesaplamaları (DOM yok, test edilebilir)
import { sessionRows, visibleRows, NORMAL_TARGET } from './session-list.js';

export function openChatDestinations(s) {
  const rows = visibleRows(sessionRows(s, 'all'));
  return rows.map(row => {
    const kind = row.mode === 'normal' ? 'normal' : row.mode === 'team' ? 'team' : 'agent';
    const agent = kind === 'agent' ? (s?.agents || []).find(a => a.id === row.target) : null;
    const team = kind === 'team' ? (s?.teams || []).find(t => t.id === row.target) : null;
    return {
      key: row.key,
      kind,
      mode: row.mode,
      target: row.target,
      sessionId: row.id || '',
      title: row.name || (kind === 'normal' ? 'Yeni sohbet' : 'Genel sohbet'),
      sub: row.targetName || (team ? team.name : agent ? agent.name : ''),
      engine: row.engine || agent?.engine || '',
      model: row.model || agent?.model || '',
      status: row.status || 'idle',
      count: row.count || 0,
      pinned: !!row.pinned,
      updated: row.updated || 0,
      isNew: false,
      kindLabel: kind === 'normal' ? 'Normal CLI' : kind === 'team' ? 'Ekip' : 'Bireysel ajan'
    };
  });
}

export function resolveTaskDestination(s, task, openList = openChatDestinations(s)) {
  if (task?.normalChatId) {
    const found = openList.find(d => d.kind === 'normal' && d.sessionId === task.normalChatId);
    if (found) return found;
  }
  if (task?.target) {
    const exact = openList.find(d => d.kind !== 'normal' && d.target === task.target && d.sessionId === (task.session || ''));
    if (exact) return exact;
    const team = (s?.teams || []).find(t => t.id === task.target);
    if (team) {
      return {
        key: JSON.stringify([team.id, task.session || '']),
        kind: 'team',
        mode: 'team',
        target: team.id,
        sessionId: task.session || '',
        title: team.name,
        sub: `${(team.members || []).length} ekip üyesi`,
        engine: '',
        model: '',
        status: 'idle',
        count: 0,
        pinned: false,
        updated: 0,
        isNew: false,
        kindLabel: 'Ekip'
      };
    }
    const agent = (s?.agents || []).find(a => a.id === task.target);
    if (agent) {
      return {
        key: JSON.stringify([agent.id, task.session || '']),
        kind: 'agent',
        mode: 'individual',
        target: agent.id,
        sessionId: task.session || '',
        title: agent.name,
        sub: 'Bireysel ajan',
        engine: agent.engine || '',
        model: agent.model || '',
        status: 'idle',
        count: 0,
        pinned: false,
        updated: 0,
        isNew: false,
        kindLabel: 'Bireysel ajan'
      };
    }
  }
  return null;
}

export function describeDestination(dest, registry = {}) {
  if (!dest) {
    return {
      label: 'Gönderilecek yer seç',
      shortLabel: 'Hedef seç',
      sub: 'Açık bir oturum seç veya yeni sohbet aç',
      kindLabel: ''
    };
  }
  if (dest.isNew) {
    if (dest.kind === 'normal') {
      const engName = registry[dest.engine]?.name || dest.engine || 'CLI';
      return {
        label: `Yeni · ${engName}`,
        shortLabel: `Yeni · ${engName}`,
        sub: dest.model ? `${dest.model} · yeni oturum açılır` : 'Yeni Normal CLI sohbeti açılır',
        kindLabel: 'Yeni Normal CLI'
      };
    }
    if (dest.kind === 'team') {
      return {
        label: `Yeni · ${dest.title}`,
        shortLabel: `Yeni · ${dest.title}`,
        sub: 'Ekip için yeni oturum açılır',
        kindLabel: 'Yeni Ekip'
      };
    }
    return {
      label: `Yeni · ${dest.title}`,
      shortLabel: `Yeni · ${dest.title}`,
      sub: 'Bireysel ajan için yeni oturum açılır',
      kindLabel: 'Yeni Ajan'
    };
  }
  return {
    label: dest.title,
    shortLabel: dest.title,
    sub: dest.sub || dest.kindLabel,
    kindLabel: dest.kindLabel || ''
  };
}

// Gönderim biçimi: 'send' = hemen çalıştır, 'paste' = yalnız sohbet kutusuna yapıştır (kullanıcı kendisi gönderir)
export const DELIVER_MODES = Object.freeze(['send', 'paste']);
export const normalizeDeliver = v => (v === 'paste' ? 'paste' : 'send');

export function buildSendPayload(dest, { id = '', title = '', description = '', files = [], folders = [], markdownPath = '', plan = false, deliver = 'send' } = {}) {
  if (!dest) return null;
  const pasteOnly = normalizeDeliver(deliver) === 'paste' ? { deliver: 'paste' } : {};
  if (dest.kind === 'normal') {
    return {
      id,
      title,
      description,
      files,
      folders,
      markdownPath,
      plan: !!plan,
      kind: 'normal',
      sessionId: dest.isNew ? '__new__' : (dest.sessionId || '__new__'),
      engine: dest.engine || '',
      model: dest.model || '',
      ...(dest.isNew && dest.effort ? { effort: dest.effort } : {}),
      ...pasteOnly
    };
  }
  return {
    id,
    title,
    description,
    files,
    folders,
    markdownPath,
    plan: !!plan,
    kind: dest.kind === 'team' ? 'team' : 'agent',
    targetId: dest.target || '',
    sessionId: dest.isNew ? '__new__' : (dest.sessionId || ''),
    ...pasteOnly
  };
}

// Yapıştırılan görev metnini mevcut taslağın sonuna ekler; taslak boşsa metnin kendisini döner.
export function pasteIntoDraft(prev, text) {
  const head = String(prev || '').replace(/\s+$/, '');
  const add = String(text || '').trim();
  if (!add) return head;
  return head ? head + '\n\n' + add : add;
}

// Sohbet bağlamına kart eklerini/klasörlerini tekrarsız ekler; yeni nesne döner.
export function mergeContextItems(ctx = {}, files = [], folders = []) {
  const curFiles = Array.isArray(ctx.files) ? ctx.files : [];
  const curFolders = Array.isArray(ctx.folders) ? ctx.folders : [];
  const seen = new Set(curFiles.map(f => f?.path));
  const addFiles = (Array.isArray(files) ? files : []).filter(f => f?.path && !seen.has(f.path) && seen.add(f.path));
  const addFolders = (Array.isArray(folders) ? folders : []).filter(v => typeof v === 'string' && v);
  return { files: [...curFiles, ...addFiles], folders: [...new Set([...curFolders, ...addFolders])] };
}

export { NORMAL_TARGET };

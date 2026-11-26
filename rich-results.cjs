'use strict';
// Zengin Sonuc Kartlari (N8), Dallanma Agaci ve Global FTS5 Arama (N12).
// Normal Sohbet, Bireysel Ajan ve Ekip Modu icin ortak yardimcilar.

const fs = require('node:fs');
const path = require('node:path');

const LOCALHOST_URL_RE = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}(?:\/[^\s"'<>)]*)?/gi;
const IMAGE_PATH_RE = /(?:`([^`\n]+?\.(?:png|jpe?g|webp|gif))`|((?:[A-Za-z]:\\|\/|\.\/)?[\w .\\/-]+?\.(?:png|jpe?g|webp|gif)))\b/gi;

// Yanit metninden onizlenebilir localhost URL'leri, ekran goruntusu yollarini ve degisen klasorleri cikarir (N8).
function extractRichResults(text, { projectRoot = '', edited = [] } = {}) {
  const src = String(text || '');
  const urls = [...new Set((src.match(LOCALHOST_URL_RE) || []).map(u => u.replace(/[.,;!?]+$/, '')))].slice(0, 6);

  const images = [];
  const seenImg = new Set();
  for (const m of src.matchAll(IMAGE_PATH_RE)) {
    const raw = (m[1] || m[2] || '').trim();
    if (!raw || raw.length > 300 || /^https?:/i.test(raw)) continue;
    const resolved = path.isAbsolute(raw) ? raw : (projectRoot ? path.join(projectRoot, raw) : '');
    if (!resolved || seenImg.has(resolved)) continue;
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        seenImg.add(resolved);
        images.push({ path: resolved, name: path.basename(resolved), rel: projectRoot ? path.relative(projectRoot, resolved).replace(/\\/g, '/') : raw });
      }
    } catch {}
    if (images.length >= 6) break;
  }

  const folders = [...new Set((Array.isArray(edited) ? edited : [])
    .map(f => path.dirname(String(f || '').replace(/\\/g, '/')))
    .filter(d => d && d !== '.'))].slice(0, 6);

  return {
    hasRich: Boolean(urls.length || images.length || folders.length),
    urls,
    images,
    folders
  };
}

// Sohbet dallanma agaci (N12): parentId / forkedFrom iliskilerinden agac yapisi kurar.
function buildBranchTree(normalChats = [], sessions = []) {
  const nodes = [];
  const byId = new Map();

  for (const c of normalChats || []) {
    const n = {
      id: 'normal:' + c.id,
      rawId: c.id,
      mode: 'normal',
      title: c.title || 'Normal sohbet',
      engine: c.engine || '',
      parentId: c.forkedFrom ? 'normal:' + c.forkedFrom : '',
      updatedAt: Number(c.updatedAt) || Number(c.createdAt) || 0,
      messageCount: (c.messages || []).length,
      children: []
    };
    nodes.push(n);
    byId.set(n.id, n);
  }

  for (const sess of sessions || []) {
    const sid = 'sess:' + (sess.target || '') + ':' + (sess.id || '');
    const n = {
      id: sid,
      rawId: sess.id || '',
      target: sess.target || '',
      mode: 'session',
      title: sess.name || 'Oturum',
      parentId: sess.forkedFrom ? 'sess:' + (sess.target || '') + ':' + sess.forkedFrom : '',
      updatedAt: Number(sess.updatedAt) || Number(sess.createdAt) || 0,
      children: []
    };
    nodes.push(n);
    byId.set(n.id, n);
  }

  const roots = [];
  for (const n of nodes) {
    if (n.parentId && byId.has(n.parentId) && n.parentId !== n.id) {
      byId.get(n.parentId).children.push(n);
    } else {
      roots.push(n);
    }
  }
  roots.sort((a, b) => b.updatedAt - a.updatedAt);
  return { roots, total: nodes.length };
}

// Tum gecmiste arama (N12): SQLite FTS5 varsa onu kullanir, yoksa bellek ici tam taramaya duser.
function searchAllHistory(state, query, { store = null, limit = 40 } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const out = [];
  const seen = new Set();

  if (store && typeof store.searchHistory === 'function') {
    try {
      for (const hit of store.searchHistory(q, limit) || []) {
        const key = `${hit.kind}:${hit.id}:${hit.snippet || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...hit, source: 'fts5' });
      }
    } catch {}
  }

  const low = q.toLocaleLowerCase('tr');
  const pushHit = (hit) => {
    const key = `${hit.kind}:${hit.id}`;
    if (seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push(hit);
  };

  for (const c of state?.normalChats || []) {
    for (const m of c.messages || []) {
      const txt = String(m.text || '');
      if (txt.toLocaleLowerCase('tr').includes(low)) {
        pushHit({ kind: 'normal', id: c.id, messageId: m.id, title: c.title || 'Normal sohbet', snippet: txt.slice(0, 220), time: m.time || 0 });
        break;
      }
    }
  }
  for (const m of state?.messages || []) {
    const txt = String(m.text || '');
    if (txt.toLocaleLowerCase('tr').includes(low)) {
      pushHit({ kind: 'chat', id: m.id || String(m.time), target: m.target, session: m.session || '', title: m.who || 'Mesaj', snippet: txt.slice(0, 220), time: m.time || 0 });
    }
  }
  for (const r of state?.reports || []) {
    const txt = String(r.title || '') + ' ' + String(r.text || '');
    if (txt.toLocaleLowerCase('tr').includes(low)) {
      pushHit({ kind: 'report', id: r.id, target: r.target, task: r.task, title: r.title || 'Rapor', snippet: String(r.text || '').slice(0, 220), time: r.time || 0 });
    }
  }
  for (const t of state?.tasks || []) {
    const txt = String(t.title || '') + ' ' + String(t.description || '');
    if (txt.toLocaleLowerCase('tr').includes(low)) {
      pushHit({ kind: 'task', id: t.id, target: t.target, title: t.title || 'Görev', snippet: String(t.description || '').slice(0, 220), time: t.created || 0 });
    }
  }
  return out.slice(0, limit);
}

module.exports = {
  extractRichResults,
  buildBranchTree,
  searchAllHistory
};

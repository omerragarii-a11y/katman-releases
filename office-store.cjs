// Proje ofis durumu deposu: SQLite (node:sqlite) üzerinde satır bazlı, artımlı kayıt.
// Bellekteki durum modeli (office.s) değişmez; yalnızca kalıcı katman değişir.
// - Büyük diziler (sohbetler, görevler, olaylar...) kayıt başına satırdır; yalnız değişen satır yazılır.
// - İlk açılışta eski office-<anahtar>.json içe aktarılır ve .migrated olarak saklanır.
// - Günlük JSON yedeği tutulur; veritabanı bozulursa yedekten kurtarılır.
// - SQLite açılamazsa eski JSON dosyası yoluna düşülür (veri kaybı yerine eski davranış).
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const SCHEMA_VERSION = 1;
const ROW_COLLECTIONS = ['normalChats', 'tasks', 'feed', 'messages', 'reports', 'decisions', 'notes', 'sessions', 'councils'];
const SEARCH_COLLECTIONS = { normalChats: 'sohbet', tasks: 'görev', reports: 'rapor', councils: 'konsey', messages: 'mesaj', decisions: 'karar', notes: 'not' };
const SEARCH_FIELDS = new Set(['title', 'topic', 'text', 'description', 'body', 'summary', 'question', 'answer', 'name']);
const SEARCH_BODY_CAP = 200000, SEARCH_DEPTH = 6, BACKUP_EVERY_MS = 24 * 60 * 60 * 1000, MAX_SEARCH_RESULTS = 50;

const projectKey = folder => crypto.createHash('sha256').update(folder).digest('hex').slice(0, 24);
function filesFor(dir, folder) {
  const base = path.join(dir, 'office-' + projectKey(folder));
  return { db: base + '.db', json: base + '.json', migrated: base + '.json.migrated', backup: base + '.backup.json' };
}
function writeJsonAtomic(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

// Dizinin satır olarak saklanabilmesi için her öğe benzersiz metin kimliğe sahip olmalı.
function rowable(list) {
  if (!Array.isArray(list)) return false;
  const seen = new Set();
  for (const x of list) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || seen.has(x.id)) return false;
    seen.add(x.id);
  }
  return true;
}

// Arama için bir kayıttaki anlamlı metin alanlarını toplar (iç içe mesajlar dahil).
function searchText(item) {
  const parts = [];
  let size = 0;
  const walk = (v, depth) => {
    if (size >= SEARCH_BODY_CAP || depth > SEARCH_DEPTH || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return }
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === 'string' && SEARCH_FIELDS.has(k) && x.trim()) { parts.push(x); size += x.length }
      else if (x && typeof x === 'object') walk(x, depth + 1);
    }
  };
  walk(item, 0);
  return parts.join('\n').slice(0, SEARCH_BODY_CAP);
}
const searchTitle = item => String(item.title || item.topic || item.name || item.description || '').split('\n')[0].slice(0, 200);

class SqliteStore {
  constructor(file) {
    const { DatabaseSync } = require('node:sqlite');
    this.file = file;
    this.db = new DatabaseSync(file);
    try { this.init() } catch (err) { this.close(); throw err }
  }
  init() {
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS doc(key TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS rows(coll TEXT NOT NULL, id TEXT NOT NULL, ord INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY(coll, id));
      CREATE TABLE IF NOT EXISTS colls(coll TEXT PRIMARY KEY);
      CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(coll UNINDEXED, id UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2');`);
    this.db.prepare('INSERT OR IGNORE INTO meta(key, value) VALUES (?, ?)').run('schema', String(SCHEMA_VERSION));
    this.q = {
      docAll: this.db.prepare('SELECT key, json FROM doc'),
      rowAll: this.db.prepare('SELECT coll, id, ord, json FROM rows ORDER BY coll, ord'),
      docPut: this.db.prepare('INSERT INTO doc(key, json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json'),
      docDel: this.db.prepare('DELETE FROM doc WHERE key = ?'),
      rowPut: this.db.prepare('INSERT INTO rows(coll, id, ord, json) VALUES (?, ?, ?, ?) ON CONFLICT(coll, id) DO UPDATE SET ord = excluded.ord, json = excluded.json'),
      rowDel: this.db.prepare('DELETE FROM rows WHERE coll = ? AND id = ?'),
      searchDel: this.db.prepare('DELETE FROM search WHERE coll = ? AND id = ?'),
      searchPut: this.db.prepare('INSERT INTO search(coll, id, title, body) VALUES (?, ?, ?, ?)'),
      search: this.db.prepare(`SELECT coll, id, title, snippet(search, 3, '[', ']', ' … ', 12) AS snippet FROM search WHERE search MATCH ? ORDER BY rank LIMIT ?`),
      metaGet: this.db.prepare('SELECT value FROM meta WHERE key = ?'),
      metaPut: this.db.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
      check: this.db.prepare('PRAGMA quick_check'),
      collAll: this.db.prepare('SELECT coll FROM colls'),
      collPut: this.db.prepare('INSERT OR IGNORE INTO colls(coll) VALUES (?)'),
      collDel: this.db.prepare('DELETE FROM colls WHERE coll = ?'),
    };
    this.docCache = new Map();
    this.rowCache = new Map();
  }
  healthy() { return this.q.check.get()?.quick_check === 'ok' }
  isEmpty() { return !this.q.docAll.all().length && !this.db.prepare('SELECT 1 FROM rows LIMIT 1').get() }
  load() {
    const state = {};
    this.docCache.clear(); this.rowCache.clear();
    for (const r of this.q.collAll.all()) { state[r.coll] = []; this.rowCache.set(r.coll, new Map()) }
    for (const r of this.q.docAll.all()) { state[r.key] = JSON.parse(r.json); this.docCache.set(r.key, r.json) }
    for (const r of this.q.rowAll.all()) {
      if (!Array.isArray(state[r.coll])) state[r.coll] = [];
      state[r.coll].push(JSON.parse(r.json));
      if (!this.rowCache.has(r.coll)) this.rowCache.set(r.coll, new Map());
      this.rowCache.get(r.coll).set(r.id, { json: r.json, ord: r.ord });
    }
    // Anahtar sırası kayıtta tutulur; yüklenen durum kaydedilenle aynı görünür.
    const order = JSON.parse(this.meta('keys') || '[]');
    this.keyOrder = JSON.stringify(order);
    const sorted = {};
    for (const k of order) if (k in state) sorted[k] = state[k];
    for (const k of Object.keys(state)) if (!(k in sorted)) sorted[k] = state[k];
    return sorted;
  }
  save(state, { skipSearch = false } = {}) {
    const db = this.db, q = this.q;
    db.exec('BEGIN');
    try {
      const keys = new Set(Object.keys(state));
      for (const key of keys) {
        const value = state[key];
        if (value === undefined) continue;
        if (ROW_COLLECTIONS.includes(key) && rowable(value)) {
          if (this.docCache.has(key)) { q.docDel.run(key); this.docCache.delete(key) }
          this.saveRows(key, value, { skipSearch });
        } else {
          if (this.rowCache.has(key)) this.dropRows(key);
          const json = JSON.stringify(value);
          if (this.docCache.get(key) !== json) { q.docPut.run(key, json); this.docCache.set(key, json) }
        }
      }
      for (const key of [...this.docCache.keys()]) if (!keys.has(key) || state[key] === undefined) { q.docDel.run(key); this.docCache.delete(key) }
      for (const coll of [...this.rowCache.keys()]) if (!keys.has(coll)) this.dropRows(coll);
      const order = JSON.stringify([...keys].filter(k => state[k] !== undefined));
      if (order !== this.keyOrder) { this.meta('keys', order); this.keyOrder = order }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      // Önbellek veritabanıyla uyumsuz kalabilir; bir sonraki kayıt hepsini yeniden yazsın.
      this.docCache.clear(); this.rowCache.clear();
      throw err;
    }
  }
  saveRows(coll, list, { skipSearch = false } = {}) {
    const q = this.q, cache = this.rowCache.get(coll) || new Map(), seen = new Set(), label = skipSearch ? '' : SEARCH_COLLECTIONS[coll];
    if (!this.rowCache.has(coll)) q.collPut.run(coll);
    list.forEach((item, ord) => {
      seen.add(item.id);
      const json = JSON.stringify(item), prev = cache.get(item.id);
      if (prev && prev.json === json && prev.ord === ord) return;
      q.rowPut.run(coll, item.id, ord, json);
      if (label && (!prev || prev.json !== json)) { q.searchDel.run(coll, item.id); q.searchPut.run(coll, item.id, searchTitle(item), searchText(item)) }
      cache.set(item.id, { json, ord });
    });
    for (const id of [...cache.keys()]) if (!seen.has(id)) { q.rowDel.run(coll, id); q.searchDel.run(coll, id); cache.delete(id) }
    this.rowCache.set(coll, cache);
  }
  dropRows(coll) {
    for (const id of this.rowCache.get(coll)?.keys() || []) { this.q.rowDel.run(coll, id); this.q.searchDel.run(coll, id) }
    this.q.collDel.run(coll);
    this.rowCache.delete(coll);
  }
  search(text, limit = 20) {
    const terms = String(text || '').normalize('NFC').match(/[\p{L}\p{N}_]+/gu) || [];
    if (!terms.length) return [];
    const match = terms.slice(0, 12).map(t => '"' + t.replace(/"/g, '') + '"*').join(' ');
    return this.q.search.all(match, Math.max(1, Math.min(MAX_SEARCH_RESULTS, Number(limit) || 20)))
      .map(r => ({ kind: SEARCH_COLLECTIONS[r.coll] || r.coll, coll: r.coll, id: r.id, title: r.title, snippet: r.snippet }));
  }
  meta(key, value) { if (value === undefined) return this.q.metaGet.get(key)?.value; this.q.metaPut.run(key, String(value)) }
  close() { try { this.db.close() } catch { } }
}

// SQLite kullanılamazsa eski tek-dosya JSON davranışı.
class JsonStore {
  constructor(file, reason) { this.file = file; this.reason = reason }
  load() { return fs.existsSync(this.file) ? readJson(this.file) : null }
  save(state) { writeJsonAtomic(this.file, state) }
  search() { return [] }
  meta() { return undefined }
  close() { }
}

function moveAside(file, suffix) {
  if (!fs.existsSync(file)) return;
  const target = file + suffix;
  try { fs.renameSync(file, target) } catch { }
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(file + ext)) try { fs.renameSync(file + ext, target + ext) } catch { }
}

// Bir projenin deposunu açar. Dönen nesne: { kind, load(), save(state), search(q), close(), backup(state) }.
function openStore(dir, folder, { now = () => Date.now(), log = () => { } } = {}) {
  const f = filesFor(dir, folder);
  let store;
  try {
    store = new SqliteStore(f.db);
    if (!store.healthy()) throw Error('veritabanı bütünlük denetimi başarısız');
  } catch (err) {
    store?.close();
    log('Depo açılamadı, kurtarma deneniyor: ' + err.message);
    moveAside(f.db, '.corrupt-' + now());
    try { store = new SqliteStore(f.db) } catch (err2) {
      log('SQLite kullanılamıyor, JSON dosyasına düşülüyor: ' + err2.message);
      return wrap(new JsonStore(f.json, err2.message), f, now);
    }
    const source = [f.backup, f.migrated, f.json].find(x => fs.existsSync(x));
    if (source) try { store.save(readJson(source)); log('Durum yedekten geri yüklendi: ' + path.basename(source)) } catch (e) { log('Yedek okunamadı: ' + e.message) }
  }
  if (store.isEmpty() && fs.existsSync(f.json)) {
    const legacy = readJson(f.json);
    store.save(legacy);
    store.load();
    writeJsonAtomic(f.backup, legacy);
    try { fs.renameSync(f.json, f.migrated) } catch { }
    store.meta('backupAt', now());
    log('Ofis durumu SQLite deposuna taşındı.');
  }
  return wrap(store, f, now);
}

function wrap(store, f, now) {
  const kind = store instanceof SqliteStore ? 'sqlite' : 'json';
  return {
    kind,
    reason: store.reason || '',
    file: store.file,
    load() { const s = store.load(); return s && Object.keys(s).length ? s : null },
    save(state, opts) { store.save(state, opts) },
    search(text, limit) { return store.search(text, limit) },
    // Günlük JSON yedeği: veritabanı bozulursa buradan geri dönülür.
    backup(state, force = false) {
      if (kind !== 'sqlite') return false;
      const last = Number(store.meta('backupAt')) || 0;
      if (!force && last && now() - last < BACKUP_EVERY_MS) return false;
      writeJsonAtomic(f.backup, state);
      store.meta('backupAt', now());
      return true;
    },
    close() { store.close() },
  };
}

// Başka bir projenin durumunu okuyup değiştirmek için (ör. silinen ajanı diğer takımlardan çıkarma).
function updateProjectDocument(dir, folder, mutate) {
  const f = filesFor(dir, folder);
  if (!fs.existsSync(f.db) && !fs.existsSync(f.json)) return false;
  const store = openStore(dir, folder);
  try {
    const state = store.load();
    if (!state || !mutate(state)) return false;
    store.save(state);
    return true;
  } finally { store.close() }
}

module.exports = { openStore, updateProjectDocument, filesFor, projectKey, rowable, searchText, ROW_COLLECTIONS, SCHEMA_VERSION };

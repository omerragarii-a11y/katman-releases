const { app, BrowserWindow, ipcMain, dialog, Notification, shell, Menu, clipboard, nativeImage, Tray } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { randomUUID } = require('node:crypto');
const { Office, fresh, palette, buildSoloHandoffPackage } = require('./office.cjs');
const { engines, FALLBACK_MODELS, inspect, scanCapabilities, claudeQuota, codexQuota, call, resolveTool, observedQuota, execute, stopHandshakes } = require('./engine.cjs');
const { NormalChatManager, normalizeNormalChats } = require('./normal-chat.cjs');
const { nextWait } = require('./quota.cjs');
const notify = require('./notify.cjs');
if (process.env.KATMAN_PROFILE) app.setPath('userData', path.resolve(process.env.KATMAN_PROFILE));
let win, tray, quitting = false, updateTimer, office, normalChat, engineData = {}, scan, saveTimer, sendTimer, documentFile, preferences, lastScan = 0;
const terminals = new Map();
function showWindow() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus() }
if (!app.requestSingleInstanceLock()) { app.exit(0); return }
app.on('second-instance', () => { showWindow() });
const memory = require('./memory.cjs'), memoryTools = require('./memory-tools.cjs'), gardener = require('./gardener.cjs'), termDir = require('./term-dir.cjs'), kanbanTransfer = require('./kanban-transfer.cjs'), projectStats = require('./project-stats.cjs');
memoryTools.configure({ dir: () => path.join(app.getPath('userData'), 'araclar') });
const GARDEN_TIMEOUT = 10 * 60 * 1000; let gardenRun = null;
const root = () => office.s.project;
const snapshot = () => ({ ...office.s, appVersion: app.getVersion(), normalChats: office.s.normalChats || [], normalChatRunning: normalChat ? [...normalChat.runs.keys()] : [], normalChatDefaults: preferences.normalChatDefaults || null, fallbackModels: FALLBACK_MODELS, projects: preferences.projects, busy: Object.fromEntries(office.busy), running: [...office.runs.keys()], engines: Object.fromEntries(Object.entries(engineData).map(([id, e]) => [id, { ...e, quota: { ...e.quota, ...observedQuota(id) } }])), scanning: !!scan, terminals: [...terminals.values()].map(({ id, label, cwd, closed, startedAt, exitCode, engine, model, effort, profile, working, workSince, activity }) => ({ id, label, cwd, closed, startedAt, exitCode, engine, model, effort, profile, working: !!working, workSince: workSince || 0, activity: activity || '' })) });
const emit = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data) };
function savePreferences() {
  const file = path.join(app.getPath('userData'), 'preferences.json'), tmp = file + '.' + randomUUID();
  try { fs.writeFileSync(tmp, JSON.stringify(preferences), { flag: 'wx' }); fs.renameSync(tmp, file) }
  finally { fs.rmSync(tmp, { force: true }) }
}
function shared() { return preferences.sharedProfiles ||= { agents: [], teams: [], roles: [] } }
function projectDocument(folder) {
  const key = require('node:crypto').createHash('sha256').update(folder).digest('hex').slice(0, 24);
  return path.join(app.getPath('userData'), 'office-' + key + '.json');
}
function removeAgentReferences(state, ids) {
  for (const a of state.agents) if (a.handoffs) a.handoffs = a.handoffs.filter(id => !ids.has(id));
  for (const t of state.teams) {
    t.members = t.members.filter(id => !ids.has(id)); t.paused = t.paused?.filter(id => !ids.has(id)) || [];
    for (const id of ids) if (t.roleOverrides) delete t.roleOverrides[id];
  }
}
function removeTeam(state, id) {
  if (office.runs.size && state.tasks.some(t => t.target === id && office.runs.has(t.id))) throw Error('Takım çalışıyor. Silmeden önce görevi durdur.');
  state.teams = state.teams.filter(t => t.id !== id);
  shared().teams = shared().teams.filter(t => t.id !== id);
}
function otherProjectLeadership(id) {
  const found = [];
  for (const project of preferences.projects) {
    if (project.folder === root()) continue;
    const file = projectDocument(project.folder);
    if (!fs.existsSync(file)) continue;
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const team of saved.teams || []) if (team.scope !== 'global' && team.lead === id) found.push(project.name + ' / ' + team.name);
  }
  return found;
}
function shareRole(s, id) {
  const role = s.roles.find(r => r.id === id); if (role) upsert(shared().roles, role);
}
function save() {
  clearTimeout(saveTimer); saveTimer = null; if (!office) return;
  const { agents, teams, roles, ...rest } = office.s, library = shared();
  const local = { ...rest, agents: agents.filter(a => a.scope !== 'global'), teams: teams.filter(t => t.scope !== 'global'), roles: roles.filter(r => !library.roles.some(g => g.id === r.id)) };
  const tmp = documentFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(local)); fs.renameSync(tmp, documentFile);
}
function mergeShared(state) {
  const library = shared();
  const removed = new Set(library.removedAgents || []);
  state.agents = state.agents.filter(a => !removed.has(a.id));
  removeAgentReferences(state, removed);
  for (const role of library.roles) upsert(state.roles, structuredClone(role));
  for (const agent of library.agents) upsert(state.agents, { ...structuredClone(agent), floor: Math.min(agent.floor || 1, state.floors.length) });
  for (const team of library.teams) upsert(state.teams, { ...structuredClone(team), floor: Math.min(team.floor || 1, state.floors.length) });
}
function shareAgent(s, agent) {
  if (agent.scope === 'global') { shareRole(s, agent.role); upsert(shared().agents, structuredClone(agent)) }
  else shared().agents = shared().agents.filter(a => a.id !== agent.id);
}
function shareTeam(s, team) {
  if (team.scope === 'global') {
    for (const agent of s.agents.filter(a => team.members.includes(a.id))) { agent.scope = 'global'; shareAgent(s, agent) }
    for (const role of Object.values(team.roleOverrides)) shareRole(s, role);
    upsert(shared().teams, structuredClone(team));
  } else shared().teams = shared().teams.filter(t => t.id !== team.id);
}
function teamLimits(value = {}) {
  const integer = (n, min, max, fallback) => Number.isInteger(Number(n)) && Number(n) >= min && Number(n) <= max ? Number(n) : fallback;
  return {
    steps: integer(value.steps, 1, 30, 12), turns: integer(value.turns, 1, 300, null),
    reviews: integer(value.reviews, 0, 10, 2), parallel: value.parallel !== false, cost: Number(value.cost) > 0 && Number(value.cost) <= 1000 ? Number(value.cost) : null
  };
}
function changed() { if (!saveTimer) saveTimer = setTimeout(save, 350); if (!sendTimer) sendTimer = setTimeout(() => { sendTimer = null; emit('state', snapshot()); notifyNew() }, 100) }
// Masaüstü bildirimi: yalnız pencere arka plandayken; proje değişince mevcut olaylar sessizce tohumlanır.
const NOTICE_BURST = 3, liveNotices = new Set();
let noticeSeen = new Set(), noticeProject = null;
function notifyNew() {
  if (!office) return;
  const seed = office.s.project !== noticeProject;
  if (seed) { noticeProject = office.s.project; noticeSeen = new Set() }
  const list = notify.fresh(office.s, noticeSeen, { seed });
  if (!list.length || !notify.background(win) || !Notification.isSupported()) return;
  for (const e of list.slice(-NOTICE_BURST)) {
    const n = new Notification({ title: e.title, body: e.body, silent: e.key.startsWith('done:') });
    const drop = () => liveNotices.delete(n); liveNotices.add(n);
    n.on('close', drop);
    n.on('click', () => { drop(); if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); emit('focus-chat', e.target) });
    n.show();
  }
}
function setProject(folder) {
  const base = app.getPath('userData');
  const f = projectDocument(folder); let s;
  if (fs.existsSync(f)) { s = JSON.parse(fs.readFileSync(f, 'utf8')); for (const task of s.tasks) if (['Yapılıyor', 'Kontrol'].includes(task.status) && task.active) { task.status = 'Beklemede'; task.active = false; task.interrupted = true; task.error = 'Yarım kaldı: uygulama kapandı.' } for (const task of s.tasks) if (task.queued) { delete task.queued; task.status = 'Beklemede'; task.error = 'Sıradayken uygulama kapandı.' } for (const task of s.tasks) if (task.quotaWait) { delete task.quotaWait; delete task.quotaTries } for (const d of s.decisions) if (['Yanıt bekleniyor', 'Onay bekliyor'].includes(d.status)) d.status = 'Oturum kapandı' } else {
    s = fresh(folder, { empty: true }); s.setup = !!preferences.setup;
  }
  if (office) save(); normalChat?.abortAll(); s.normalChats = normalizeNormalChats(s.normalChats); mergeShared(s); documentFile = f; office = new Office(s, changed); const diffHooks = watchLiveDiff(office);
  normalChat = new NormalChatManager(() => office.s, changed, execute, {
    getEngineData: () => Object.fromEntries(Object.entries(engineData).map(([id, e]) => [id, { ...e, quota: { ...e.quota, ...observedQuota(id) } }])),
    onDefaults: d => { preferences.normalChatDefaults = d; savePreferences() },
    onWrite: () => office?.onWrite?.(),
    ...diffHooks,
    onQuotaWait: (chat, reply, wait) => {
      if (!office || !chat || !wait) return;
      office.event('quota', 'Limit doldu · 1 dakika sonra kontrol edilecek (Kontrol #' + (wait.tries || 1) + ')', null, reply?.id || chat.id, String(wait.error || '').slice(0, 240), { normalChat: chat.id, engine: chat.engine, sessionTitle: chat.title || 'Yeni sohbet' });
    },
    onTurnEnd: async (reply, chat) => {
      await diffHooks.onTurnEnd?.(reply);
      if (office && reply && chat) {
        const engine = reply.engine || chat.engine;
        backgroundRefreshQuota(engine);
        const snippet = reply.error
          ? String(reply.error).slice(0, 240)
          : String(reply.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
        office.event(
          reply.error ? 'error' : 'done',
          reply.error ? (chat.quotaWait ? 'Limit doldu · otomatik kontrol bekleniyor' : 'CLI oturumu durdu') : 'CLI yanıtı tamamlandı',
          null,
          reply.id,
          snippet,
          { normalChat: chat.id, engine, sessionTitle: chat.title || 'Yeni sohbet' }
        );
      }
    }
  });
  preferences.folder = folder;
  preferences.projects ||= [{ id: randomUUID(), name: path.basename(folder), description: '', folder, operations: [] }];
  savePreferences(); changed();
}
async function refresh(refreshModels = false) {
  if (scan) return scan;
  const project = root(); lastScan = Date.now(); const pending = Promise.all(Object.keys(engines).map(async k => {
    try { const data = await inspect(k, project, { refreshModels }); if (project === root()) { data.availableUpdate = engineData[k]?.version === data.version ? engineData[k]?.availableUpdate : undefined; engineData[k] = data; void checkEngineUpdate(k, data) } }
    catch (e) { if (project === root()) engineData[k] = { id: k, ...engines[k], installed: false, error: e.message, models: [], skills: [], mcp: [], plugins: [] } }
    changed();
  })); scan = pending; changed(); try { await pending } finally { if (scan === pending) scan = null; changed() }
}
async function checkEngineUpdate(key, data) {
  const installed = /\b(\d+\.\d+\.\d+)(?:-[\w.]+)?/.exec(data.version || '')?.[1];
  if (!data.installed || !installed || !engines[key].pkg) return;
  try {
    const endpoint = new URL('/' + encodeURIComponent(engines[key].pkg) + '/latest', ['https:', '', 'registry.npmjs.org'].join('/'));
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return;
    const { version: latest } = await response.json();
    if (typeof latest !== 'string' || !/^\d+\.\d+\.\d+$/.test(latest) || engineData[key] !== data) return;
    const current = installed.split('.').map(Number), remote = latest.split('.').map(Number);
    const difference = remote.findIndex((part, i) => part !== current[i]);
    data.availableUpdate = difference !== -1 && remote[difference] > current[difference] ? latest : undefined;
    changed();
  } catch { }
}
function endTerminal() { for (const t of terminals.values()) { clearTimeout(t.workTimer); if (!t.closed) try { t.p.kill() } catch { } } terminals.clear() }
const { stripVTControlCharacters } = require('node:util');
const TERM_IDLE_MS = 2600;
function markTerminalIdle(t) {
  clearTimeout(t.workTimer); t.workTimer = null;
  if (!t.working && !t.activity) return;
  t.working = false; t.workSince = 0; t.activity = ''; t.submittedAt = 0; changed();
}
function makeTerminal(id = 'shell', label = 'PowerShell', command = '', meta = {}) {
  const existing = terminals.get(id); if (existing && !existing.closed) return existing;
  const pty = require('node-pty');
  const cwd = meta.cwd ? termDir.resolveDir(meta.cwd, root()) : root();
  const cols = Number.isFinite(Number(meta.cols)) ? Math.max(16, Math.min(500, Math.floor(Number(meta.cols)))) : 120;
  const rows = Number.isFinite(Number(meta.rows)) ? Math.max(4, Math.min(200, Math.floor(Number(meta.rows)))) : 32;
  let spawnCmd, spawnArgs;
  if (meta.file) {
    spawnCmd = meta.file;
    spawnArgs = Array.isArray(meta.argv) ? meta.argv : [];
  } else {
    spawnCmd = resolveTool('pwsh')?.file || 'powershell.exe';
    spawnArgs = ['-NoLogo', '-NoProfile']; if (command) spawnArgs.push('-Command', command);
  }
  const p = pty.spawn(spawnCmd, spawnArgs, { cwd, cols, rows, name: 'xterm-256color', env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' } });
  let complete; const finished = new Promise(resolve => complete = resolve); const t = { id, label, p, cwd, closed: false, finished, startedAt: Date.now(), output: '', engine: meta.engine || '', model: meta.model || '', effort: meta.effort || '', profile: meta.profile || (meta.engine ? '' : 'powershell'), working: false, workSince: 0, submittedAt: 0, activity: '', workTimer: null }; p.onExit(complete); terminals.set(id, t); changed();
  const write = data => {
    if (terminals.get(id) === t) {
      if (id.startsWith('op-')) t.output = (t.output + data).slice(-64000);
      if (t.engine && t.submittedAt && !t.closed) {
        const clean = stripVTControlCharacters(String(data || '')).replace(/[\r\n]+/g, ' ').trim();
        const elapsed = Date.now() - t.submittedAt;
        if (t.working || (elapsed >= 80 && (clean.length >= 2 || data.length >= 16))) {
          const wasWorking = t.working;
          const nextAct = termDir.inferTermActivity(clean) || t.activity || 'Çalışıyor';
          const actChanged = nextAct !== t.activity;
          t.working = true; t.workSince ||= Date.now(); t.activity = nextAct;
          clearTimeout(t.workTimer);
          t.workTimer = setTimeout(() => { if (terminals.get(id) === t) markTerminalIdle(t) }, TERM_IDLE_MS);
          if (!wasWorking || actChanged) changed();
        }
      }
      emit('terminal', { id, data });
    }
  };
  p.onData(write); p.onExit(async ({ exitCode }) => { if (terminals.get(id) !== t) return; clearTimeout(t.workTimer); t.workTimer = null; t.working = false; t.workSince = 0; t.activity = ''; t.closed = true; t.exitCode = exitCode; write('\r\n[Oturum kapandı · ' + exitCode + ']\r\n'); changed(); if (command && !id.startsWith('op-')) { if (scan) await scan; void refresh(true) } });
  return t;
}
const str = (v, n = 20000) => typeof v === 'string' ? v.trim().slice(0, n) : '';
function required(v, n) { const r = str(v, n); if (!r) throw Error('Gerekli alanı doldur.'); return r }
// İlk görev başlığından kısa oturum adı.
const SESSION_TITLE_MAX = 48;
const sessionTitle = t => { const line = String(t || '').replace(/\s+/g, ' ').trim() || 'Yeni sohbet'; return line.length > SESSION_TITLE_MAX ? line.slice(0, SESSION_TITLE_MAX - 1).trimEnd() + '…' : line };
function free() { if (office.runs.size || normalChat?.isBusy()) throw Error('Önce çalışan görevleri veya sohbetleri tamamla ya da durdur.') }
function editable(id) { if (id && [...office.runs.values()].some(r => r.ids.includes(id))) throw Error('Bu ajan çalışırken ayarları değiştirilemez.') }
function inside(rel) {
  const dir = fs.realpathSync(root()), p = fs.realpathSync(path.resolve(dir, str(rel, 4096)));
  const r = path.relative(dir, p); if (r === '..' || r.startsWith('..' + path.sep) || path.isAbsolute(r)) throw Error('Proje dışı yol.');
  return p;
}
const git = (args, extra) => call('git', args, { cwd: root(), ...extra });
async function readGitHubIdentity() {
  try {
    const raw = await call('gh', ['api', 'user'], { cwd: root(), timeout: 4500 });
    const u = JSON.parse(String(raw || '{}'));
    if (!u?.login) return null;
    const login = String(u.login).trim();
    const name = String(u.name || login).trim();
    const email = String(u.email || (u.id ? `${u.id}+${login}@users.noreply.github.com` : `${login}@users.noreply.github.com`)).trim();
    return { login, name, email };
  } catch { return null }
}
async function gitIdentity(dir = root()) {
  const opts = { cwd: dir, timeout: 4000 };
  const [name, email, gh] = await Promise.all([
    git(['config', '--get', 'user.name'], opts).catch(() => ''),
    git(['config', '--get', 'user.email'], opts).catch(() => ''),
    readGitHubIdentity()
  ]);
  const n = String(name || '').trim(), em = String(email || '').trim();
  return { name: n, email: em, githubLogin: gh?.login || '', githubName: gh?.name || '', githubEmail: gh?.email || '', githubConnected: Boolean(gh?.login), missing: !(n && em) };
}
async function setGitIdentity(dir, { name, email, global = true }) {
  const n = required(name, 120), em = required(email, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw Error('Geçerli bir e-posta adresi gir.');
  const scope = global ? ['--global'] : [];
  await git(['config', ...scope, 'user.name', n], { cwd: dir });
  await git(['config', ...scope, 'user.email', em], { cwd: dir });
  return { name: n, email: em };
}
async function repo(dir = root()) {
  try {
    const opts = { cwd: dir };
    const parseNumstat = buf => {
      const map = {};
      for (const row of String(buf || '').split('\0')) {
        const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
        if (m) map[m[3]] = { add: Number(m[1]) || 0, del: Number(m[2]) || 0, binary: m[1] === '-' };
      }
      return map;
    };
    const [branch, raw, history, stash, upstream, identity, diff, stagedRaw, unstagedRaw] = await Promise.all([
      git(['branch', '--show-current'], opts),
      git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { ...opts, encoding: 'buffer' }),
      git(['log', '-30', '--format=%h%x09%ad%x09%s', '--date=short'], opts).catch(() => ''),
      git(['stash', 'list', '--format=%gd%x09%s'], opts).catch(() => ''),
      git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], opts).catch(() => ''),
      gitIdentity(dir),
      deliveryDiff(dir).catch(() => null),
      git(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', '--cached', '--'], { ...opts, encoding: 'buffer' }).catch(() => Buffer.alloc(0)),
      git(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', '--'], { ...opts, encoding: 'buffer' }).catch(() => Buffer.alloc(0))
    ]);
    const files = parseStatus(raw);
    const totalMap = Object.fromEntries((diff?.files || []).map(f => [f.name, { add: f.add || 0, del: f.del || 0, binary: !!f.binary }]));
    const stagedStats = parseNumstat(stagedRaw), unstagedStats = parseNumstat(unstagedRaw);
    const diffSummary = {
      count: Math.max(files.length, diff?.count || 0),
      add: diff?.add || 0,
      del: diff?.del || 0
    };
    return { branch, files, history, stash, upstream, identity, diffSummary, fileStats: { total: totalMap, staged: stagedStats, unstaged: unstagedStats } };
  } catch (e) { return { noRepo: /not a git repository/i.test(String(e.stderr || e.message)), error: String(e.stderr || e.message).trim().slice(-1200), files: [] } }
}
function parseStatus(raw) { const rows = String(raw).split('\0'), files = []; for (let i = 0; i < rows.length; i++) { const x = rows[i]; if (!x) continue; files.push({ code: x.slice(0, 2), name: x.slice(3) }); if (/[RC]/.test(x.slice(0, 2))) i++ } return files }
const LIVE_DIFF_DEBOUNCE_MS = 550;
function watchLiveDiff(target) {
  let timer = null, poll = null, busy = false;
  const activeTurns = new Map(); // turnObj -> { folder, baseline: Map<rel, {add,del,status}>, ready: Promise }
  const snapshotMap = async folder => {
    const d = await deliveryDiff(folder).catch(() => null);
    const map = new Map();
    for (const f of d?.files || []) map.set(String(f.name).replace(/\\/g, '/'), { add: f.add || 0, del: f.del || 0, status: f.status || 'modified' });
    return { map, hasGit: Boolean(d) };
  };
  const computeTurnChanges = async (turnObj, entry) => {
    if (!turnObj || !entry) return;
    if (entry.ready) await entry.ready.catch(() => { });
    const folder = entry.folder;
    const cur = await deliveryDiff(folder).catch(() => null);
    const base = entry.baseline || new Map();
    const editedSet = new Set((turnObj.edited || []).map(x => String(x || '').replace(/\\/g, '/')));
    const byName = new Map();
    if (cur?.files) {
      for (const f of cur.files) {
        const rel = String(f.name || '').replace(/\\/g, '/');
        const prev = base.get(rel);
        const touchedByTool = editedSet.has(rel);
        if (!prev) {
          byName.set(rel, { name: rel, fullPath: f.fullPath || path.join(folder, rel), status: f.status || 'added', add: f.add || 0, del: f.del || 0, binary: !!f.binary });
        } else if (f.add !== prev.add || f.del !== prev.del || f.status !== prev.status) {
          byName.set(rel, {
            name: rel,
            fullPath: f.fullPath || path.join(folder, rel),
            status: f.status || 'modified',
            add: Math.max(0, (f.add || 0) - (prev.add || 0)),
            del: Math.max(0, (f.del || 0) - (prev.del || 0)),
            binary: !!f.binary
          });
        } else if (touchedByTool) {
          byName.set(rel, { name: rel, fullPath: f.fullPath || path.join(folder, rel), status: f.status || 'modified', add: f.add || 0, del: f.del || 0, binary: !!f.binary });
        }
      }
    }
    for (const rel of editedSet) {
      if (byName.has(rel)) continue;
      const full = path.join(folder, rel);
      let addCount = 0;
      if (!cur) {
        try {
          const st = fs.statSync(full);
          if (st.isFile() && st.size < 512000) {
            const b = fs.readFileSync(full);
            if (!b.includes(0)) addCount = b.length ? b.toString('utf8').split('\n').length - (b[b.length - 1] === 10 ? 1 : 0) : 0;
          }
        } catch { }
      }
      byName.set(rel, { name: rel, fullPath: full, status: 'modified', add: addCount, del: 0, binary: false, noGit: !cur });
    }
    const list = [...byName.values()];
    const nextSig = list.map(x => `${x.name}:${x.status}:${x.add}:${x.del}`).join('|');
    const prevSig = (turnObj.sessionChanges || []).map(x => `${x.name}:${x.status}:${x.add}:${x.del}`).join('|');
    if (nextSig !== prevSig) {
      turnObj.sessionChanges = list;
      if (office === target) changed();
    }
  };
  const syncAllActiveTurns = async () => {
    if (busy || office !== target) return;
    busy = true;
    try {
      for (const [turnObj, entry] of [...activeTurns.entries()]) {
        await computeTurnChanges(turnObj, entry);
      }
      const diff = await deliveryDiff(target.s.project).catch(() => null);
      if (office !== target) return;
      const prevSig = target.s.liveDiff?.signature || '';
      const nextSig = diff?.signature || '';
      if (nextSig !== prevSig || Boolean(diff) !== Boolean(target.s.liveDiff)) {
        target.s.liveDiff = diff ? { time: Date.now(), ...diff } : null;
        changed();
      }
    } finally {
      busy = false;
    }
  };
  const ensurePoll = () => {
    const active = activeTurns.size > 0;
    if (active && !poll) {
      poll = setInterval(() => {
        if (office !== target || !activeTurns.size) { clearInterval(poll); poll = null; return }
        void syncAllActiveTurns();
      }, 1200);
    } else if (!active && poll) {
      clearInterval(poll); poll = null;
    }
  };
  const hooks = {
    onTurnStart(turnObj, folder) {
      if (!turnObj || !folder) return;
      const entry = { folder, baseline: new Map(), ready: null };
      entry.ready = snapshotMap(folder).then(r => { entry.baseline = r.map }).catch(() => { });
      activeTurns.set(turnObj, entry);
      ensurePoll();
    },
    onTurnProgress(turnObj) {
      if (!turnObj || !activeTurns.has(turnObj)) return;
      clearTimeout(timer);
      timer = setTimeout(() => { void syncAllActiveTurns() }, LIVE_DIFF_DEBOUNCE_MS);
    },
    async onTurnEnd(turnObj) {
      const entry = activeTurns.get(turnObj);
      if (entry) {
        await computeTurnChanges(turnObj, entry).catch(() => { });
        activeTurns.delete(turnObj);
      }
      ensurePoll();
    }
  };
  target.onTurnStart = hooks.onTurnStart;
  target.onTurnProgress = hooks.onTurnProgress;
  target.onTurnEnd = hooks.onTurnEnd;
  target.onWrite = (immediate = false) => {
    clearTimeout(timer);
    ensurePoll();
    if (immediate) { void syncAllActiveTurns(); return }
    timer = setTimeout(() => { ensurePoll(); void syncAllActiveTurns() }, LIVE_DIFF_DEBOUNCE_MS);
  };
  return hooks;
}
async function deliveryDiff(folder) {
  const run = args => call('git', args, { cwd: folder, encoding: 'buffer', timeout: 8000 });
  const files = [];
  const tracked = await run(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', 'HEAD', '--']).catch(() => null);
  const untracked = await run(['ls-files', '--others', '--exclude-standard', '-z']).catch(() => null);
  if (!untracked) return null;
  for (const row of (tracked || '').toString().split('\0')) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
    if (match) {
      const name = match[3], fullPath = path.join(folder, name);
      const exists = fs.existsSync(fullPath);
      files.push({ name, fullPath, status: exists ? 'modified' : 'deleted', add: Number(match[1]) || 0, del: Number(match[2]) || 0, binary: match[1] === '-' });
    }
  }
  const newFiles = untracked.toString().split('\0').filter(Boolean);
  for (const name of newFiles.slice(0, 200)) {
    const p = path.join(folder, name); let count = null;
    try { const stat = await fs.promises.lstat(p); if (stat.isFile() && stat.size < 512000) { const b = await fs.promises.readFile(p); if (!b.includes(0)) count = b.length ? b.toString('utf8').split('\n').length - (b[b.length - 1] === 10 ? 1 : 0) : 0 } } catch { }
    files.push({ name, fullPath: p, status: 'added', add: count || 0, del: 0, binary: count === null });
  }
  const outFiles = files.slice(0, 200);
  const signature = outFiles.map(f => `${f.name}:${f.status}:${f.add}:${f.del}`).join('|');
  return { count: files.length + Math.max(0, newFiles.length - 200), add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0), files: outFiles, signature, limited: newFiles.length > 200 || files.some(f => f.binary) || !tracked };
}
const attachDir = () => path.join(app.getPath('userData'), 'attachments');
async function attachments() {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }); if (res.canceled) return [];
  return copyAttachments(res.filePaths);
}
async function copyAttachments(paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 100) throw Error('Bir seferde 1–100 dosya seç.');
  const dir = attachDir(); await fs.promises.mkdir(dir, { recursive: true }); const copied = [];
  try {
    for (const file of paths) {
      if (typeof file !== 'string' || !path.isAbsolute(file)) throw Error('Geçersiz dosya.');
      const stat = await fs.promises.stat(file); if (!stat.isFile()) throw Error('Klasörleri + menüsünden ekle.');
      const name = path.basename(file), dst = path.join(dir, randomUUID() + '-' + name); copied.push({ name, path: dst, size: stat.size }); await fs.promises.copyFile(file, dst);
    } return copied
  } catch (error) { await Promise.all(copied.map(f => fs.promises.unlink(f.path).catch(() => { }))); throw error }
}
function preview(file) {
  const stat = fs.statSync(file), ext = path.extname(file).toLowerCase();
  if (!stat.isFile()) throw Error('Dosya seç.');
  const images = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp', '.gif': 'gif' };
  if (images[ext] && stat.size <= 12 * 1024 * 1024) return { image: 'data:image/' + images[ext] + ';base64,' + fs.readFileSync(file).toString('base64') };
  if (stat.size > 1024 * 1024) return { text: 'Önizleme sınırı 1 MB. Dosya boyutu ' + Math.ceil(stat.size / 1024) + ' KB.' };
  const b = fs.readFileSync(file); return { text: b.includes(0) ? 'İkili dosya · ' + b.length + ' bayt' : b.toString('utf8') };
}
const MAX_QUEUED = 20;
function nextQueueStamp(tasks) {
  let max = 0;
  for (const t of tasks || []) if (t.queued && t.queued > max) max = t.queued;
  return Math.max(Date.now(), max + 1);
}
// Starts queued messages oldest-first once their agents are free.
function drainQueue() {
  for (const t of office.s.tasks.filter(t => t.queued).sort((a, b) => a.queued - b.queued)) {
    if (office.runs.has(t.id)) { delete t.queued; continue }
    try { if (office.isBusy(t, t.target) || quotaHeld(t)) continue; delete t.queued; runTask(t, t.target) }
    catch (e) { delete t.queued; t.status = 'Beklemede'; t.error = e.message }
  }
}
function backgroundRefreshQuota(engine) {
  if (engine === 'claude') void claudeQuota({ force: false }).then(q => { if (q && engineData.claude) { engineData.claude.quota = q; changed() } }).catch(() => { });
  else if (engine === 'codex') void codexQuota({ force: false }).then(q => { if (q && engineData.codex) { engineData.codex.quota = q; changed() } }).catch(() => { });
}
// Kota beklemesi: kotası dolan motorun görevi sıfırlanma saatinde aynı oturumla yeniden denenir.
const quotaTimers = new Map();
function engineOf(task) {
  const s = office.s, team = s.teams.find(t => t.id === task.target);
  return s.agents.find(a => a.id === (team ? team.lead : task.responder || task.target))?.engine || '';
}
// Aynı motorda kota bekleyen başka görev varsa yeni iş başlatılmaz, sıraya girer.
function quotaHeld(task) {
  const engine = engineOf(task);
  return !!engine && office.s.tasks.some(t => t.id !== task.id && t.quotaWait && t.quotaWait.engine === engine);
}
function clearQuota(task, { keepTries = false } = {}) {
  clearTimeout(quotaTimers.get(task.id)); quotaTimers.delete(task.id); delete task.quotaWait; if (!keepTries) delete task.quotaTries;
}
function scheduleQuota(old, task, target) {
  const engine = engineOf(task);
  const wait = nextWait(task.error, task.quotaTries || 0, Date.now(), { ...engineData[engine]?.quota, ...observedQuota(engine) });
  if (!wait) { delete task.quotaTries; return false }
  clearTimeout(quotaTimers.get(task.id));
  task.quotaTries = wait.tries;
  task.quotaWait = {
    until: wait.until,
    pollMs: wait.pollMs,
    resetAt: wait.resetAt || null,
    engine,
    known: wait.known,
    tries: wait.tries,
    checking: false
  };
  old.event('quota', 'Limit doldu · ' + (wait.until - Date.now() >= 50000 ? '1 dakika sonra' : 'kısa süre sonra') + ' kontrol edilecek (Kontrol #' + wait.tries + ')', null, task.id, String(task.error || '').slice(0, 240));
  const timer = setTimeout(() => {
    quotaTimers.delete(task.id);
    if (old !== office || !task.quotaWait || task.status !== 'Beklemede' || office.runs.has(task.id)) return;
    task.quotaWait = { ...task.quotaWait, checking: true };
    changed();
    try { runTask(task, target, { resume: true, fromQuota: true }) } catch (e) { clearQuota(task); task.error = e.message; changed() }
  }, Math.max(100, wait.until - Date.now()));
  timer.unref?.();
  quotaTimers.set(task.id, timer);
  return true;
}
function runTask(task, target, options) {
  if (!target) throw Error('Ajan veya takım seç.');
  const assigned = office.s.teams.find(t => t.id === target);
  if (assigned?.workspace && preferences.projects.find(x => x.id === assigned.workspace)?.folder !== root()) throw Error('Görevi başlatmak için önce takımın proje sohbetini aç.');
  const old = office;
  const fromQuota = Boolean(options?.fromQuota || (options?.resume && task.quotaWait));
  clearTimeout(quotaTimers.get(task.id)); quotaTimers.delete(task.id);
  const result = office.start(task, target, options);
  if (fromQuota) {
    task.quotaWait = { ...(task.quotaWait || {}), engine: engineOf(task), checking: true, tries: task.quotaTries || 1 };
  } else {
    clearQuota(task);
  }
  task.active = true; changed();
  result.then(async () => {
    task.active = false;
    const quota = task.status === 'Beklemede' && old === office && scheduleQuota(old, task, target);
    if (task.status !== 'Beklemede' || !quota) clearQuota(task);
    backgroundRefreshQuota(engineOf(task));
    if (old === office) drainQueue(); changed(); if (task.status !== 'Bitti') return;
    const report = old.s.reports.findLast(r => r.task === task.id);
    if (report) { const team = old.s.teams.find(t => t.id === target), author = old.s.agents.find(a => a.id === (team ? team.lead : target)); memory.suggest(old.s.project, task, report.text, old.s.decisions, { author: author && { engine: author.engine, agent: author.name, role: team ? 'Takım lideri' : old.s.roles.find(r => r.id === author.role)?.name }, confidence: team ? 80 : 60 }); report.memoryPending = memory.read(old.s.project).notes.some(n => n.task === task.id && n.status === 'pending'); changed(); for (const k of old.s.autoIndexes || []) void memoryTools.index(old.s.project, k).catch(() => { }); const diff = await deliveryDiff(old.s.project); if (diff && office === old) { report.diff = diff; changed() } }
  }).catch(err => console.error('Teslim kaydı:', err.message));
}
const statuses = ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'];
async function action(op, p = {}) {
  const s = office.s;
  switch (op) {
    case 'memoryMcp': { s.memoryMcp ||= []; const name = required(p.name, 48); if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name)) throw Error('Sunucu adı harf ile başlamalı.'); if (p.remove) s.memoryMcp = s.memoryMcp.filter(x => x.name !== name); else { const u = new URL(required(p.url, 2048)); if (u.protocol !== 'https:' || u.username || u.password || u.search) throw Error('Kimlik bilgisi içermeyen bir HTTPS MCP adresi gir.'); s.memoryMcp = s.memoryMcp.filter(x => x.name !== name).concat({ name, url: u.href }) } if (memory.read(root()).active) memory.change(root(), m => { m.mcp = s.memoryMcp }); changed(); return }
    case 'memory': return memory.open(root());
    case 'gardenStats': return { ...gardener.stats(root()), superseded: gardener.superseded(root()), running: !!gardenRun };
    case 'gardenAnalyze': case 'gardenSummary': {
      if (gardenRun) throw Error('Bahçıvan zaten çalışıyor.');
      const engine = required(p.engine, 20); if (!engines[engine]) throw Error('Geçersiz motor.');
      const opts = { engine, model: str(p.model, 120), effort: str(p.effort, 40) };
      gardenRun = new AbortController(); const timer = setTimeout(() => gardenRun?.abort(), GARDEN_TIMEOUT);
      try { return op === 'gardenAnalyze' ? await gardener.analyze(root(), root(), execute, opts, gardenRun.signal) : (await gardener.summarize(root(), root(), execute, opts, gardenRun.signal), changed(), memory.read(root())) }
      finally { clearTimeout(timer); gardenRun = null }
    }
    case 'gardenCancel': gardenRun?.abort(); return;
    case 'gardenApply': { if (!p.plan || typeof p.plan !== 'object') throw Error('Plan gerekli.'); const r = gardener.apply(root(), p.plan); changed(); return r }
    case 'gardenUndo': { const r = gardener.undo(root()); changed(); return r }
    case 'memoryGlobal': { const g = memory.globalRoot(app.getPath('userData')); return p.op ? memory.action(g, p.op, p) : memory.open(g) }
    case 'memoryShare': { const n = memory.read(root()).notes.find(n => n.id === p.id); if (!n) throw Error('Geçersiz not.'); const g = memory.globalRoot(app.getPath('userData')); if (!memory.read(g).active) memory.action(g, 'init', {}); return memory.action(g, 'add', { title: n.title, body: n.body, type: n.type, tags: n.tags, source: path.basename(root()) }) }
    case 'memoryCli': return p.engine ? memory.linkCli(root(), String(p.engine)) : memory.cliStatus(root());
    case 'memoryExport': { const m = memory.read(root()); if (!m.active) throw Error('Önce proje hafızasını başlat.'); const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), 'katman-hafiza-' + path.basename(root()) + '.' + (p.format === 'json' ? 'json' : 'md')), filters: p.format === 'json' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: 'Markdown', extensions: ['md'] }] }); if (r.canceled) return null; fs.writeFileSync(r.filePath, p.format === 'json' ? JSON.stringify(m.notes, null, 2) : fs.readFileSync(path.join(memory.location(root()), 'MEMORY.md'), 'utf8')); return r.filePath }
    case 'memoryAction': { const m = memory.action(root(), p.op, p); for (const r of s.reports) r.memoryPending = m.notes.some(n => n.task === r.task && n.status === 'pending'); changed(); return m }
    case 'memoryFolder': {
      const dir = p.id ? memoryTools.folder(root(), p.id) : memory.location(root());
      if (!fs.existsSync(dir)) throw Error('Bu klasör henüz oluşmadı.');
      const error = await shell.openPath(dir); if (error) throw Error(error); return
    }
    case 'memoryGraph': return memoryTools.graphData(root(), p.id);
    case 'memoryPlugins': return memoryTools.list(root()).map(t => ({ ...t, auto: (s.autoIndexes || []).includes(t.id) }));
    case 'memoryToolsDetect': return memoryTools.detect(root(), null, !!p.force);
    case 'memoryToolVerify': {
      const dir = root();
      const scope = ['project', 'global', 'both'].includes(p?.scope) ? p.scope : 'both';
      if (p?.all) return memoryTools.verifyAll(dir, scope);
      if (!memoryTools.tools.includes(p?.id)) throw Error('Geçersiz araç.');
      return memoryTools.verify(dir, p.id, scope);
    }
    case 'memoryTool': {
      const dir = root(), k = p.id; if (!memoryTools.tools.includes(k)) throw Error('Geçersiz araç.');
      const progress = job => job.finally(() => changed());
      if (p.mode === 'auto') { if (memoryTools.NON_INDEX_TOOLS.has(k) || !memoryTools.state(dir)[k]?.linked) throw Error('İndeks aracı bağla.'); s.autoIndexes = (s.autoIndexes || []).filter(v => v !== k); if (p.value) s.autoIndexes.push(k); changed(); return }
      if (p.mode === 'unlink') { s.autoIndexes = (s.autoIndexes || []).filter(v => v !== k); memoryTools.unlink(dir, k); changed(); return }
      if (p.mode === 'index') return progress(memoryTools.index(dir, k));
      if (p.mode === 'install') return progress(memoryTools.install(dir, k, { scope: ['project', 'global', 'auto'].includes(p.scope) ? p.scope : 'auto', engines: Array.isArray(p.engines) ? p.engines : [], reinstall: Boolean(p.reinstall), profile: str(p.profile, 40) || 'default' }).then(res => { for (const ek of Object.keys(engineData)) { try { const caps = scanCapabilities(ek, dir); engineData[ek] = { ...engineData[ek], ...caps } } catch { } } return res }));
      if (p.mode === 'update') return progress(memoryTools.update(dir, k));
      if (p.mode === 'cancel') return memoryTools.cancel(dir, k);
      if (p.mode === 'check') return memoryTools.checkUpdate(dir, k);
      throw Error('Geçersiz eklenti işlemi.')
    }
    case 'session': {
      const target = required(p.target, 90);
      if (!s.agents.some(a => a.id === target) && !s.teams.some(t => t.id === target)) throw Error('Sohbet hedefi bulunamadı.');
      if (p.mode === 'new') {
        const name = str(p.name, 80);
        const entry = { id: randomUUID(), target, name: name || 'Yeni sohbet', pinned: false, auto: !name };
        s.sessions.push(entry); changed(); return entry.id;
      }
      const id = typeof p.id === 'string' ? p.id : null;
      const stored = s.sessions.find(entry => entry.id === id && entry.target === target);
      const entry = stored || (id === '' ? { id: '', target, name: 'Genel sohbet', pinned: false } : null);
      if (!entry) throw Error('Oturum bulunamadı.');
      if (p.mode === 'fork' || p.mode === 'compact') {
        // Fork: history up to a message. Compact: whole history as a short ledger in a fresh CLI session.
        let upTo = Date.now();
        if (p.mode === 'fork') { const t = s.tasks.find(t => t.id === required(p.task, 80) && t.target === target && (t.session || '') === id); if (!t) throw Error('Mesaj bu oturumda bulunamadı.'); upTo = t.created || 0 }
        else if (s.tasks.some(t => t.target === target && (t.session || '') === id && office.runs.has(t.id))) throw Error('Oturumda görev çalışırken özetlenemez.');
        const fresh = { id: randomUUID(), target, name: ((p.mode === 'fork' ? 'Çatal: ' : 'Devam: ') + entry.name).slice(0, 80), pinned: false, auto: false, fork: { session: id, upTo }, instruction: entry.instruction || '' };
        s.sessions.push(fresh); changed(); return fresh.id;
      }
      if (p.mode === 'worktree' || p.mode === 'merge' || p.mode === 'discard') {
        const wt = require('./worktree.cjs'), busy = s.tasks.some(t => t.target === target && (t.session || '') === id && office.runs.has(t.id));
        if (busy) throw Error('Oturumda görev çalışırken çalışma ağacı değiştirilemez.');
        if (p.mode === 'worktree') { if (entry.worktree) throw Error('Oturum zaten yalıtılmış.'); entry.worktree = wt.create(root(), id || target) }
        else {
          if (!entry.worktree) throw Error('Oturumun çalışma ağacı yok.');
          if (p.mode === 'merge') wt.merge(root(), entry.worktree, entry.name); else wt.remove(root(), entry.worktree);
          delete entry.worktree;
        }
        if (!stored) s.sessions.push(entry);
        changed(); return true;
      }
      if (p.mode === 'instruction') {
        entry.instruction = str(p.text, 4000);
        if (!stored) s.sessions.push(entry);
      } else if (p.mode === 'rename' || p.mode === 'pin') {
        if (p.mode === 'rename') { entry.name = required(p.name, 80); entry.auto = false }
        else entry.pinned = !entry.pinned;
        if (!stored) s.sessions.push(entry);
      } else if (p.mode === 'delete') {
        const owned = s.tasks.filter(task => task.target === target && (task.session || '') === id);
        const activeOwned = owned.filter(task => office.runs.has(task.id));
        if (activeOwned.length && !p.force) throw Error('Oturumda görev çalışıyor.');
        if (p.force) {
          for (const task of activeOwned) office.runs.get(task.id)?.ctl.abort();
          for (const task of owned) {
            clearQuota(task);
            if (task.queued) delete task.queued;
          }
          s.tasks = s.tasks.filter(task => !(task.target === target && (task.session || '') === id && !office.runs.has(task.id) && task.queued));
        }
        const savedSessions = new Map(s.tasks.map(task => [task.id, task.session || '']));
        s.messages = s.messages.filter(message => message.target !== target || (message.session ?? savedSessions.get(message.task) ?? '') !== id);
        if (id === '') {
          // Preserve board cards without carrying them into the fresh general chat.
          const detached = randomUUID();
          for (const task of owned) task.session = detached;
        }
        s.sessions = s.sessions.filter(session => session !== stored);
        for (const key of Object.keys(s.nativeSessions)) {
          const [owner, session] = JSON.parse(key);
          if (owner === target && session === id) delete s.nativeSessions[key];
        }
      } else throw Error('Geçersiz oturum işlemi.');
      changed(); return;
    }
    case 'projects': return preferences.projects;
    case 'pickFolder': { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : fs.realpathSync(r.filePaths[0]) }
    case 'detectOps': return require('./projects.cjs').detect(fs.realpathSync(required(p.folder, 4096)));
    case 'saveProject': {
      const folder = fs.realpathSync(required(p.folder, 4096)); if (!fs.statSync(folder).isDirectory()) throw Error('Klasör seç.');
      const entry = preferences.projects.find(x => x.id === p.id); if (entry && entry.folder !== folder && entry.folder === root()) throw Error('Açık projenin klasörünü değiştirmek için önce başka projeye geç.');
      if (preferences.projects.some(x => x.id !== p.id && x.folder.toLowerCase() === folder.toLowerCase())) throw Error('Bu klasör zaten ekli.');
      const ops = (p.operations || []).map(v => ({ id: v.id || randomUUID(), name: required(v.name, 120), command: required(v.command, 8192) }));
      if (entry?.folder === root() && entry.operations.some(v => { const t = terminals.get('op-' + v.id); return t && !t.closed && !ops.some(x => x.id === v.id && x.command === v.command) })) throw Error('Çalışan işlemi düzenlemeden veya kaldırmadan önce durdur.');
      upsert(preferences.projects, { id: entry?.id || randomUUID(), name: required(p.name, 80), description: str(p.description, 1200), folder, operations: ops }); break
    }
    case 'openProject': case 'removeProject': {
      const item = preferences.projects.find(x => x.id === p.id); if (!item) throw Error('Proje bulunamadı.');
      if (op === 'openProject' || item.folder === root()) {
        const next = op === 'openProject' ? item : preferences.projects.find(x => x.id !== item.id && fs.existsSync(x.folder)) || { folder: path.join(app.getPath('userData'), 'Stüdyo') };
        if (next.folder !== root()) { free(); if ([...terminals.values()].some(t => !t.closed && t.id !== 'shell')) throw Error('Proje değiştirmeden önce etkin terminal işlemini bitir.'); const dir = fs.realpathSync(next.folder); endTerminal(); setProject(dir); if (scan) await scan; void refresh() }
      }
      if (op === 'removeProject') preferences.projects = preferences.projects.filter(x => x.id !== item.id); break
    }
    case 'openTeamProject': {
      const team = s.teams.find(t => t.id === p.id);
      if (!team?.workspace) return snapshot();
      const project = preferences.projects.find(x => x.id === team.workspace);
      if (!project) throw Error('Takıma atanmış proje kaldırılmış. Takım ayarlarından yeni proje seç.');
      if (project.folder === root()) return snapshot();
      free();
      if ([...terminals.values()].some(t => !t.closed && t.id !== 'shell')) throw Error('Proje değiştirmeden önce etkin terminal işlemini bitir.');
      const folder = fs.realpathSync(project.folder);
      const agents = s.agents.filter(a => team.members.includes(a.id));
      const roleIds = new Set([...agents.map(a => a.role), ...Object.values(team.roleOverrides || {})]);
      const roles = s.roles.filter(r => roleIds.has(r.id));
      endTerminal(); setProject(folder);
      const destination = office.s;
      for (const role of roles) if (!destination.roles.some(r => r.id === role.id)) destination.roles.push(role);
      const teamFloor = destination.teams.find(t => t.id === team.id)?.floor || Math.min(team.floor || 1, destination.floors.length);
      let availableFloor = teamFloor;
      const occupied = n => destination.teams.filter(t => t.id !== team.id && (t.floor || destination.agents.find(a => a.id === t.lead)?.floor || 1) === n).length;
      if (occupied(availableFloor) >= 2) {
        availableFloor = destination.floors.findIndex((_, i) => occupied(i + 1) < 2) + 1;
        if (!availableFloor) { destination.floors.push('Takım katı'); availableFloor = destination.floors.length }
      }
      for (const agent of agents) if (!destination.agents.some(a => a.id === agent.id)) destination.agents.push({ ...agent, floor: availableFloor });
      upsert(destination.teams, { ...team, floor: availableFloor }); changed(); void refresh(); return snapshot()
    }
    case 'operationOutput': return require('node:util').stripVTControlCharacters(terminals.get('op-' + p.id)?.output || '');
    case 'operation': {
      const item = preferences.projects.find(x => x.folder === root())?.operations.find(x => x.id === p.id); if (!item) throw Error('İşlem bulunamadı.');
      const id = 'op-' + item.id, t = terminals.get(id); if (t && !t.closed && ['stop', 'restart'].includes(p.mode)) { t.p.kill(); await t.finished } if (p.mode !== 'stop') makeTerminal(id, item.name, item.command); return id
    }
    case 'removeFloor': {
      free(); const n = Number(p.floor), to = Number(p.to); if (!Number.isInteger(n) || !s.floors[n - 1] || s.floors.length === 1) throw Error('En az bir kat gerekli.');
      const people = s.agents.filter(a => a.floor === n); if (people.length && (!Number.isInteger(to) || !s.floors[to - 1] || to === n || s.agents.filter(a => a.floor === to).length + people.length > 40)) throw Error('Ajanlar için yeterli masası olan başka bir kat seç.');
      if (s.teams.some(t => (t.floor || s.agents.find(a => a.id === t.lead)?.floor) === n)) throw Error('Önce bu kattaki takımları başka kata taşı.');
      for (const t of s.teams) if (t.floor > n) t.floor--; for (const a of people) a.floor = to; for (const a of s.agents) if (a.floor > n) a.floor--; s.floors.splice(n - 1, 1); break
    }
    case 'state': return snapshot();
    case 'scan': void refresh(true); void Promise.all([claudeQuota({ force: true }).then(q => { if (q && engineData.claude) { engineData.claude.quota = q; changed() } }), codexQuota({ force: true }).then(q => { if (q && engineData.codex) { engineData.codex.quota = q; changed() } })]); return;
    case 'refreshQuotas': {
      const force = Boolean(p?.force);
      const [cq, xq] = await Promise.all([claudeQuota({ force }).catch(() => null), codexQuota({ force }).catch(() => null)]);
      if (cq && engineData.claude) engineData.claude.quota = cq;
      if (xq && engineData.codex) engineData.codex.quota = xq;
      changed(); return snapshot();
    }
    case 'rescanCapabilities': {
      const targets = p?.engine && engines[p.engine] ? [p.engine] : Object.keys(engines);
      const project = root();
      await Promise.all(targets.map(async k => {
        try {
          const caps = await scanCapabilities(k, project);
          if (project !== root()) return;
          const prev = engineData[k] || { id: k, ...engines[k], installed: !!resolveTool(k), models: [], controls: { skills: 'individual', plugins: k === 'opencode' ? 'group' : 'individual', mcp: 'individual' } };
          engineData[k] = { ...prev, skills: caps.skills || [], plugins: caps.plugins || [], mcp: caps.mcp || [], additionalModels: caps.additionalModels || [] };
        } catch { }
      }));
      changed(); return snapshot();
    }
    case 'setup': s.setup = true; preferences.setup = true; fs.writeFileSync(path.join(app.getPath('userData'), 'preferences.json'), JSON.stringify(preferences)); break;
    case 'project': { free(); const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); if (!r.canceled) { endTerminal(); setProject(fs.realpathSync(r.filePaths[0])); if (preferences.setup) office.s.setup = true; if (scan) await scan; void refresh() } break }
    case 'renameFloor': { const i = Number(p.floor) - 1; if (!Number.isInteger(i) || !s.floors[i]) throw Error('Kat bulunamadı.'); s.floors[i] = required(p.name, 40); break }
    case 'floor': s.floors.push(required(p.name, 40)); break;
    case 'role': {
      for (const a of s.agents.filter(a => a.role === p.id || s.teams.some(t => t.roleOverrides?.[a.id] === p.id))) editable(a.id);
      const role = { id: p.id || randomUUID(), name: required(p.name, 60), functionName: str(p.functionName, 80) || required(p.name, 60), instructions: required(p.instructions, 16000), kind: ['lead', 'work', 'qa'].includes(p.kind) ? p.kind : 'work', template: str(p.template, 80) };
      upsert(s.roles, role); if (shared().roles.some(r => r.id === role.id)) { shareRole(s, role.id); savePreferences() } break
    }
    case 'agent': {
      editable(p.id); const floor = Number(p.floor); if (!Number.isInteger(floor) || !s.floors[floor - 1]) throw Error('Kat seç.');
      if (s.agents.filter(a => a.floor === floor && a.id !== p.id).length >= 40) throw Error('Bir katta en fazla 40 ajan çalışabilir.');
      const isExistingInTeam = p.id && s.teams.some(t => t.members.includes(p.id));
      if (!isExistingInTeam && s.agents.filter(a => a.floor === floor && a.id !== p.id && !s.teams.some(t => t.members.includes(a.id))).length >= 20) throw Error('Bu katta iki bireysel oda (20 masa) dolu. Yeni kat ekle veya başka kat seç.');
      if (!engines[p.engine]) throw Error('Motor seç.');
      const scope = p.scope === undefined ? s.agents.find(a => a.id === p.id)?.scope || 'project' : p.scope === 'global' ? 'global' : 'project';
      if (scope !== 'global' && shared().teams.some(t => t.members.includes(p.id))) throw Error('Bu ajan global bir takımda. Önce takımdan çıkar.');
      let roleId = p.role;
      const roleTemplates = require('./profiles.cjs').roleTemplates;
      const checkRole = s.roles.find(r => r.id === roleId) || roleTemplates.find(r => r.id === roleId);
      if (!isExistingInTeam && (roleId === 'lead' || checkRole?.kind === 'lead')) {
        roleId = s.roles.find(r => r.id === 'dev')?.id || s.roles.find(r => r.kind !== 'lead')?.id || 'dev';
      }
      const template = roleTemplates.find(r => r.id === roleId);
      if (!s.roles.some(r => r.id === roleId) && !template) throw Error('Rol seç.');
      const effectiveAccess = !isExistingInTeam ? 'full' : (p.access || undefined);
      const a = require('./profiles.cjs').agentProfile(s, { ...p, role: roleId, access: effectiveAccess }, { id: p.id || randomUUID(), name: required(p.name, 48), engine: p.engine, role: roleId, floor, model: str(p.model, 200), effort: str(p.effort, 40), fast: str(p.fast, 40), enabled: !!p.enabled, disabled: Array.isArray(p.disabled) ? p.disabled.map(x => str(x, 300)) : [] });
      if (template && !s.roles.some(r => r.id === roleId)) s.roles.push({ ...template });
      a.scope = scope; upsert(s.agents, a); shareAgent(s, a); savePreferences(); save(); break
    }
    case 'deleteTeam': {
      if (!s.teams.some(t => t.id === p.id)) throw Error('Takım bulunamadı.');
      removeTeam(s, p.id); savePreferences(); save(); break
    }
    case 'deleteAgent': {
      const agent = s.agents.find(a => a.id === p.id);
      if (!agent) throw Error('Ajan bulunamadı.');
      editable(agent.id);
      if (agent.scope === 'global') {
        const projects = otherProjectLeadership(agent.id);
        if (projects.length) throw Error('Önce şu takımlarda lideri değiştir: ' + projects.join(', '));
      }
      const teams = s.teams.filter(t => t.members.includes(agent.id));
      const assignments = teams.filter(t => t.lead === agent.id).map(team => {
        const member = p.leaders?.[team.id];
        if (team.members.length === 1 && p.removeTeams?.includes(team.id)) return { team, remove: true };
        if (member === agent.id || !team.members.includes(member) || !s.agents.find(a => a.id === member)?.enabled)
          throw Error(team.name + ' için etkin bir yeni lider seç.');
        return { team, member };
      });
      if (teams.some(team => s.tasks.some(t => t.target === team.id && office.runs.has(t.id)))) throw Error('Bu ajanın üye olduğu takımlardan biri çalışıyor.');
      for (const { team, member, remove } of assignments) {
        if (remove) removeTeam(s, team.id);
        else {
          team.lead = member;
          team.paused = (team.paused || []).filter(id => id !== member);
        }
      }
      const ids = new Set([agent.id]);
      s.agents = s.agents.filter(a => a.id !== agent.id);
      removeAgentReferences(s, ids);
      if (agent.scope === 'global') {
        const library = shared(); library.agents = library.agents.filter(a => a.id !== agent.id);
        library.removedAgents = [...new Set([...(library.removedAgents || []), agent.id])];
        removeAgentReferences(library, ids);
      }
      for (const team of teams) if (s.teams.includes(team) && team.scope === 'global') shareTeam(s, team);
      for (const current of s.agents) if (current.scope === 'global') shareAgent(s, current);
      savePreferences(); save(); break
    }
    case 'toggle': { editable(p.id); const a = s.agents.find(a => a.id === p.id); if (a) { a.enabled = !a.enabled; shareAgent(s, a); savePreferences() } break }
    case 'setupTeam': {
      const floor = Number(p.floor), scope = p.scope === 'global' ? 'global' : 'project';
      const old = p.id ? s.teams.find(t => t.id === p.id) : null;
      if (p.id && !old) throw Error('Takım bulunamadı.');
      if (old && s.tasks.some(t => t.target === old.id && office.runs.has(t.id))) throw Error('Takım şu anda çalışıyor.');
      if (!s.floors[floor - 1] || !Number.isInteger(floor)) throw Error('Kat seç.');
      if (s.teams.filter(t => t !== old && (t.floor || s.agents.find(a => a.id === t.lead)?.floor || 1) === floor).length >= 2) throw Error('Bu katta iki takım odası dolu. Yeni takım için başka kat seç veya kat ekle.');
      if (!Array.isArray(p.roster) || p.roster.length < 1 || p.roster.length > 10) throw Error('1–10 ajan seç.');
      const { roleTemplates, agentProfile, suggestAgentName } = require('./profiles.cjs');
      const newCount = p.roster.filter(e => !e?.agentId).length;
      if (s.agents.filter(a => a.floor === floor).length + newCount > 40) throw Error('Katta yeterli masa yok.');
      const roles = new Map(), created = [], memberIds = [], roleOverrides = {}, usedNames = s.agents.map(a => a.name), pickedIds = new Set();
      p.roster.forEach((entry, i) => {
        if (entry.agentId) {
          const existing = s.agents.find(a => a.id === entry.agentId);
          if (!existing) throw Error('Seçilen ajan ofiste bulunamadı.');
          if (pickedIds.has(existing.id)) throw Error('Aynı ajan bir takıma iki kez eklenemez.');
          pickedIds.add(existing.id); memberIds.push(existing.id);
          // Mevcut ajan kendi profil rolünü korur; yalnızca 0. sıra (lider) olarak seçildiyse lider rolü atanır.
          if (i === 0) {
            const leadRole = s.roles.find(r => r.id === 'lead') || roleTemplates.find(r => r.id === 'lead');
            if (leadRole) roles.set(leadRole.id, leadRole);
            if (existing.role !== 'lead') roleOverrides[existing.id] = 'lead';
          } else {
            const ownRole = s.roles.find(r => r.id === existing.role) || roleTemplates.find(r => r.id === existing.role);
            if (ownRole) roles.set(ownRole.id, ownRole);
          }
          return;
        }
        const role = s.roles.find(r => r.id === entry.role) || roleTemplates.find(r => r.id === entry.role);
        if (!role) throw Error('Her üye için rol seç.');
        if (i === 0 && role.kind !== 'lead') throw Error('İlk üye lider olmalı.');
        roles.set(role.id, role);
        if (!engines[entry.engine]) throw Error('Her ajan için rol ve motor seç.');
        const rawName = str(entry.name, 48);
        const name = rawName && rawName.toLocaleLowerCase('tr') !== role.name.toLocaleLowerCase('tr') ? rawName : suggestAgentName(role.id, usedNames, i);
        usedNames.push(name);
        const createdAgent = {
          ...agentProfile(s, { look: i, description: str(entry.description, 4000) || role.functionName, roleDefinition: str(entry.roleDefinition, 16000) || role.instructions, access: role.kind === 'work' ? (entry.access === 'read' ? 'read' : 'write') : 'read' },
            { id: randomUUID(), name, engine: entry.engine, role: role.id, floor, model: str(entry.model, 200), effort: str(entry.effort, 40), enabled: true, disabled: [] }), scope
        };
        created.push(createdAgent); memberIds.push(createdAgent.id); pickedIds.add(createdAgent.id);
      });
      const team = {
        id: old?.id || randomUUID(), name: required(p.name, 60), description: old?.description || '', lead: memberIds[0],
        members: memberIds, scope, floor, workspace: scope === 'global' ? '' : old?.workspace || '', paused: [], roleOverrides, limits: teamLimits(old?.limits)
      };
      for (const role of roles.values()) if (!s.roles.some(r => r.id === role.id)) s.roles.push({ ...role });
      if (created.length) s.agents.push(...created);
      upsert(s.teams, team);
      if (scope !== 'global') for (const agent of created) shareAgent(s, agent);
      shareTeam(s, team); savePreferences(); save(); changed(); return snapshot()
    }
    case 'teamPause': { const t = s.teams.find(t => t.id === p.id); if (!t?.members.includes(p.agent) || t.lead === p.agent) throw Error('Takım üyesi seç.'); if (s.tasks.some(k => k.target === t.id && office.runs.has(k.id))) throw Error('Takım şu anda çalışıyor.'); const muted = new Set(t.paused || []); if (muted.has(p.agent)) muted.delete(p.agent); else muted.add(p.agent); t.paused = [...muted]; shareTeam(s, t); savePreferences(); break }
    case 'team': {
      if (s.tasks.some(t => t.target === p.id && office.runs.has(t.id))) throw Error('Takım şu anda çalışıyor.');
      const members = [...new Set((p.members || []).filter(k => s.agents.some(a => a.id === k)))]; if (!members.includes(p.lead)) throw Error('Lider takım üyelerinden biri olmalı.');
      const old = s.teams.find(t => t.id === p.id), paused = (old?.paused || []).filter(id => members.includes(id) && id !== p.lead);
      if (members.length > 10) throw Error('Bir takımda en fazla 10 ajan olabilir.');
      const teamFloor = Number(p.floor || old?.floor || s.agents.find(a => a.id === p.lead)?.floor || 1);
      if (!Number.isInteger(teamFloor) || !s.floors[teamFloor - 1]) throw Error('Takım katı bulunamadı.');
      const homeFloor = t => t.floor || s.agents.find(a => a.id === t.lead)?.floor || 1;
      if (s.teams.filter(t => t.id !== p.id && homeFloor(t) === teamFloor).length >= 2) throw Error('Bu katta iki takım odası dolu. Yeni takım için başka kat seç veya kat ekle.');
      const scope = p.scope === undefined ? old?.scope || 'project' : p.scope === 'global' ? 'global' : 'project';
      const workspace = scope === 'global' ? '' : p.workspace || '';
      if (workspace && !preferences.projects.some(project => project.id === workspace)) throw Error('Proje bulunamadı.');
      const roleOverrides = Object.fromEntries(Object.entries(p.roleOverrides ?? old?.roleOverrides ?? {}).filter(([k, v]) => members.includes(k) && s.roles.some(r => r.id === v)));
      const team = { id: p.id || randomUUID(), name: required(p.name, 60), description: str(p.description ?? old?.description, 4000), lead: p.lead, members, paused, roleOverrides, floor: teamFloor, workspace, scope, limits: teamLimits(p.limits ?? old?.limits) };
      upsert(s.teams, team); shareTeam(s, team); savePreferences(); save(); break
    }
    case 'attachments': return attachments();
    case 'attachmentThumb': { const f = path.resolve(p.path); if (path.dirname(f) !== attachDir() || !/[.](png|webp|jpe?g|gif|bmp)$/i.test(f) || !fs.existsSync(f) || fs.statSync(f).size > 12 * 1024 * 1024) return ''; const image = require('electron').nativeImage.createFromPath(f); if (image.isEmpty()) return ''; return image.resize({ width: 240 }).toDataURL() }
    case 'dropAttachments': return copyAttachments(p.paths);
    case 'pasteClipboard': {
      const dir = attachDir();
      if (typeof p?.dataUrl === 'string') {
        const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(p.dataUrl);
        if (!m || p.dataUrl.length > 20000000) throw Error('Geçersiz pano görseli.');
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const rawName = str(p.name, 120).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\.[^.]+$/, '') || ('gorsel-' + Date.now().toString().slice(-6));
        const name = `${rawName}.${ext}`, dst = path.join(dir, randomUUID() + '-' + name), buf = Buffer.from(m[2], 'base64');
        await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.writeFile(dst, buf, { flag: 'wx' });
        return [{ path: dst, name, size: buf.length }];
      }
      const dropped = [];
      if (process.platform === 'win32') {
        try {
          if (clipboard.has('CF_HDROP')) {
            const buf = clipboard.readBuffer('CF_HDROP');
            if (buf.length >= 20) {
              const off = buf.readUInt32LE(0), wide = buf.readUInt32LE(16) !== 0;
              const raw = buf.subarray(off).toString(wide ? 'utf16le' : 'latin1');
              for (const part of raw.split('\0')) { if (!part) break; dropped.push(part) }
            }
          } else if (clipboard.has('FileNameW')) {
            const raw = clipboard.readBuffer('FileNameW').toString('utf16le').split('\0')[0];
            if (raw) dropped.push(raw);
          }
        } catch { }
      }
      if (dropped.length) {
        const files = dropped.filter(fp => { try { return path.isAbsolute(fp) && fs.statSync(fp).isFile() } catch { return false } });
        if (files.length) return copyAttachments(files.slice(0, 100));
      }
      const img = clipboard.readImage();
      if (!img.isEmpty()) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
        const name = `ekran-${stamp}.png`, dst = path.join(dir, randomUUID() + '-' + name), buf = img.toPNG();
        await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.writeFile(dst, buf, { flag: 'wx' });
        return [{ path: dst, name, size: buf.length }];
      }
      return [];
    }
    case 'saveAnnotatedImage': {
      const orig = path.resolve(String(p?.path || ''));
      if (path.dirname(orig) !== attachDir()) throw Error('Ek bulunamadı.');
      if (typeof p?.png !== 'string' || p.png.length > 20000000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.png)) throw Error('Geçersiz çizim görseli.');
      const baseName = (path.basename(orig).slice(37).replace(/\.[^.]+$/, '') || 'gorsel').slice(0, 80);
      const name = `${baseName}.png`, dst = path.join(attachDir(), randomUUID() + '-' + name), buf = Buffer.from(p.png.slice(22), 'base64');
      await fs.promises.writeFile(dst, buf, { flag: 'wx' });
      return { path: dst, name, size: buf.length };
    }
    case 'contextFolder': { const r = await dialog.showOpenDialog(win, { defaultPath: root(), properties: ['openDirectory'] }); if (r.canceled) return null; return path.relative(root(), inside(r.filePaths[0])) || '.' }
    case 'deleteTask': { const t = s.tasks.find(t => t.id === p.id); if (!t || office.runs.has(t.id)) throw Error('Çalışan veya bulunamayan kart silinemez.'); clearQuota(t); s.tasks = s.tasks.filter(k => k.id !== p.id); break }
    case 'saveTaskMarkdown': {
      const t = p?.id ? s.tasks.find(x => x.id === p.id) : null;
      const res = kanbanTransfer.saveTaskMarkdown(root(), {
        title: str(p?.title, 240),
        description: str(p?.description, 40000),
        files: Array.isArray(p?.files) ? p.files : [],
        folders: Array.isArray(p?.folders) ? p.folders : [],
        existingPath: str(p?.existingPath || t?.markdownPath, 500)
      });
      if (t) { t.markdownPath = res.relPath; save(); changed() }
      return res;
    }
    case 'taskMarkdownStatus': return kanbanTransfer.resolveMarkdownStatus(root(), str(p?.path, 500));
    case 'revealProjectFile': {
      const st = kanbanTransfer.resolveMarkdownStatus(root(), str(p?.path, 500));
      if (!st.exists) throw Error('Dosya artık bu konumda bulunmuyor.');
      shell.showItemInFolder(st.fullPath);
      return { ok: true };
    }
    case 'warpTargets': return kanbanTransfer.listWarpTargets(root());
    case 'antigravityTargets': return kanbanTransfer.listAntigravityTargets(root());
    case 'copyImageToClipboard': {
      let filePath = typeof p?.path === 'string' ? p.path.trim() : '';
      let tmpFile = '';
      try {
        if (!filePath && typeof p?.dataUrl === 'string') {
          const m = /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(p.dataUrl.trim());
          if (!m || p.dataUrl.length > 25000000) throw Error('Geçersiz görsel verisi.');
          const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
          tmpFile = path.join(os.tmpdir(), `katman-clip-${randomUUID()}.${ext}`);
          fs.writeFileSync(tmpFile, Buffer.from(m[2].replace(/\s+/g, ''), 'base64'));
          filePath = tmpFile;
        }
        if (!filePath || !fs.existsSync(filePath)) throw Error('Kopyalanacak görsel bulunamadı.');
        let ok = false;
        if (process.platform === 'win32') {
          try { ok = await kanbanTransfer.writeImageToClipboardWin32(filePath); } catch { }
        }
        if (!ok) {
          const img = nativeImage.createFromPath(filePath);
          if (!img || img.isEmpty()) throw Error('Görsel panoya kopyalanamadı.');
          clipboard.writeImage(img);
          ok = true;
        }
        return { ok };
      } finally {
        if (tmpFile) { try { fs.unlinkSync(tmpFile); } catch { } }
      }
    }
    case 'desktopAppsStatus': return kanbanTransfer.detectDesktopApps();
    case 'sendToWarp': return kanbanTransfer.sendToWarp({
      targetId: str(p?.targetId, 80),
      text: str(p?.text, 200000),
      files: Array.isArray(p?.files) ? p.files : [],
      folders: Array.isArray(p?.folders) ? p.folders : [],
      markdownPath: str(p?.markdownPath, 500),
      projectDir: root(),
      submit: Boolean(p?.submit),
      submitKey: p?.submitKey === 'ctrl-enter' ? 'ctrl-enter' : 'enter',
      writeClipboard: v => clipboard.writeText(String(v || '')),
      writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || ''))
    });
    case 'sendToAntigravity': return kanbanTransfer.sendToAntigravity({
      targetId: str(p?.targetId, 80),
      title: str(p?.title, 240),
      text: str(p?.text, 200000),
      files: Array.isArray(p?.files) ? p.files : [],
      folders: Array.isArray(p?.folders) ? p.folders : [],
      markdownPath: str(p?.markdownPath, 500),
      projectDir: root(),
      newChat: Boolean(p?.newChat),
      submit: Boolean(p?.submit),
      writeClipboard: v => clipboard.writeText(String(v || '')),
      writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || ''))
    });
    case 'sendToDesktopApp': return kanbanTransfer.sendToDesktopApp({
      app: str(p?.app, 20),
      mode: p?.mode === 'deeplink' ? 'deeplink' : 'paste',
      title: str(p?.title, 240),
      text: str(p?.text, 200000),
      files: Array.isArray(p?.files) ? p.files : [],
      folders: Array.isArray(p?.folders) ? p.folders : [],
      markdownPath: str(p?.markdownPath, 500),
      projectDir: root(),
      newChat: Boolean(p?.newChat),
      submit: Boolean(p?.submit),
      writeClipboard: v => clipboard.writeText(String(v || '')),
      writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || '')),
      openExternal: u => shell.openExternal(u)
    });
    case 'sendToKatmanTerminal': {
      const termId = str(p?.terminalId, 120);
      const term = terminals.get(termId);
      if (!term || term.closed) throw Error('Seçilen Katman terminali artık açık değil. Listeyi yenileyip tekrar seç.');
      const files = Array.isArray(p?.files) ? p.files : [];
      const folders = Array.isArray(p?.folders) ? p.folders : [];
      const { images, others } = kanbanTransfer.splitAttachments(files);
      const rawText = str(p?.text, 200000);
      const mdPath = str(p?.markdownPath, 500);
      const checkPayload = kanbanTransfer.buildDeliveryPayload({ description: rawText, files: others, folders, markdownPath: mdPath, projectDir: root() });
      if (!checkPayload.trim() && !images.length) throw Error('Gönderilecek görev metni veya ek boş.');

      const sleepMs = ms => new Promise(r => setTimeout(r, ms));
      let pastedImages = 0;

      // Öncelik 1: Görselleri doğrudan gerçek PNG+Bitmap pano görseli olarak yapıştır (dosya yolu asla yazılmaz!)
      for (const imgFile of images) {
        let copied = false;
        if (process.platform === 'win32') {
          try { copied = await kanbanTransfer.writeImageToClipboardWin32(String(imgFile.path || '')); } catch { }
        }
        if (!copied) {
          try {
            const img = nativeImage.createFromPath(String(imgFile.path || ''));
            if (img && !img.isEmpty()) { clipboard.writeImage(img); copied = true }
          } catch { }
        }
        if (!copied) throw Error(`Görsel panoya kopyalanamadı: ${imgFile.name || path.basename(String(imgFile.path || ''))}`);
        await sleepMs(160);
        if (term.closed) throw Error('Hedef Katman terminali gönderim sırasında kapandı.');
        // Claude Code Windows'ta görsel yapıştırma için Alt+V (\x1bv), diğer CLI'lar Ctrl+V (\x16) kullanır
        const pasteSeq = term.engine === 'claude' ? '\x1bv' : '\x16';
        term.p.write(pasteSeq);
        pastedImages++;
        // CLI'nin Windows panosundan görseli okuması için yeterli bekleme süresi
        await sleepMs(term.engine === 'claude' ? 1200 : 950);
      }

      // Öncelik 2: Metin + görsel olmayan ekler doğrudan PTY'ye yazılır (panodaki görsel bozulmaz!)
      const payload = kanbanTransfer.buildDeliveryPayload({ description: rawText, files: others, folders, markdownPath: mdPath, projectDir: root() });
      let pastedText = false;
      if (payload.trim()) {
        await sleepMs(90);
        if (term.closed) throw Error('Hedef Katman terminali gönderim sırasında kapandı.');
        const useBracketed = Boolean(term.engine) || await termDir.hasBusyChild(term.p.pid).catch(() => false);
        const normalized = payload.replace(/\r\n/g, '\n');
        term.p.write(useBracketed ? `\x1b[200~${normalized}\x1b[201~` : normalized.replace(/\n/g, ' '));
        pastedText = true;
      }

      if (p?.submit) {
        await sleepMs(200);
        if (!term.closed) {
          if (term.engine) term.submittedAt = Date.now();
          term.p.write('\r');
        }
      }

      const parts = [];
      if (pastedImages > 0) parts.push(`${pastedImages} görsel`);
      if (pastedText) parts.push('görev metni');
      const what = parts.length ? parts.join(' ve ') : 'Görev';
      const extra = others.length > 0 ? ` (${others.length} ek dosya yoluyla eklendi)` : '';
      const targetTitle = term.label || term.engine || 'Katman Terminal';
      return {
        ok: true,
        pasted: pastedImages > 0 || pastedText,
        pastedImages,
        pastedText,
        pathFilesCount: others.length,
        submitted: Boolean(p?.submit),
        targetTitle,
        message: p?.submit
          ? `${what} "${targetTitle}" terminaline doğrudan yapıştırıldı ve başlatıldı${extra}.`
          : `${what} "${targetTitle}" terminaline doğrudan yapıştırıldı${extra}.`
      };
    }
    case 'deleteReports': {
      if (p?.all) { s.reports = []; save(); break }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek rapor seçilmedi.');
      s.reports = s.reports.filter(r => !ids.has(r.id));
      save(); break
    }
    case 'deleteDecisions': {
      const isLive = d => office.questions.has(d.id) || office.reviews.has(d.id);
      if (p?.all) { s.decisions = s.decisions.filter(isLive); save(); break }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek karar seçilmedi.');
      if (ids.size === 1) {
        const only = s.decisions.find(d => ids.has(d.id));
        if (only && isLive(only)) throw Error('Aktif görevde yanıt veya onay bekleyen karar silinemez.');
      }
      s.decisions = s.decisions.filter(d => !ids.has(d.id) || isLive(d));
      save(); break
    }
    case 'deleteFeed': {
      const feedKey = e => e?.id || `${e?.time || 0}:${e?.type || ''}:${e?.title || ''}`;
      const types = Array.isArray(p?.types) && p.types.length ? new Set(p.types.filter(x => typeof x === 'string')) : null;
      if (p?.all) {
        s.feed = types ? s.feed.filter(e => !types.has(e.type)) : [];
        save(); break;
      }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek kayıt seçilmedi.');
      s.feed = s.feed.filter(e => !ids.has(feedKey(e)));
      save(); break;
    }
    case 'previewAttachment': { const f = path.resolve(p.path); if (path.dirname(f) !== attachDir()) throw Error('Ek bulunamadı.'); return preview(f) }
    case 'task': {
      const old = s.tasks.find(v => v.id === p.id); if (old && office.runs.has(old.id)) throw Error('Çalışan kart düzenlenemez.');
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const description = str(p.description, 40000), title = str(p.title, 240) || required(description, 100).split('\n')[0];
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(root(), dir) || '.' }))];
      const session = p.session || old?.session || ''; if (session && !(old?.session === session && old.target === p.target) && !s.sessions.some(v => v.id === session && v.target === p.target)) throw Error('Oturum hedefi geçersiz.');
      const task = { id: old?.id || randomUUID(), session, title, description, files, folders, markdownPath: str(p.markdownPath ?? old?.markdownPath, 500), approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval, autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff, autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove, plan: !!p.plan, goal: str(p.goal, 2000), status: statuses.includes(p.status) ? p.status : 'Yapılacak', target: str(p.target, 80), created: old?.created || Date.now(), error: old?.error || '' };
      const responder = str(p.responder, 80); if (responder && responder !== task.target) { if (!s.agents.some(a => a.id === task.target)) throw Error('Ajan değiştirme yalnız bireysel sohbette yapılabilir.'); if (!s.agents.some(a => a.id === responder && a.enabled)) throw Error('Seçilen ajan bulunamadı veya kapalı.'); task.responder = responder }
      const mention = str(p.mention, 80); if (mention) { const team = s.teams.find(t => t.id === task.target); if (!team) throw Error('Üye etiketi yalnız takım sohbetinde kullanılabilir.'); if (!team.members.includes(mention) || team.paused?.includes(mention) || !s.agents.some(a => a.id === mention && a.enabled)) throw Error('Etiketlenen üye takımda değil veya kapalı.'); task.mention = mention; if (p.soloConsult === true) task.soloConsult = true }
      if (p.run) {
        if (office.isBusy(task, task.target) || quotaHeld(task)) {
          if (!old?.queued && s.tasks.filter(t => t.queued && t.target === task.target).length >= MAX_QUEUED) throw Error('Sırada en fazla ' + MAX_QUEUED + ' mesaj bekleyebilir.');
          task.queued = old?.queued || nextQueueStamp(s.tasks);
        } else runTask(task, task.target);
      }
      upsert(s.tasks, task);
      const named = s.sessions.find(v => v.id === session && v.target === task.target && v.auto);
      if (named) { named.name = sessionTitle(title); named.auto = false }
      changed(); return task.id
    }
    case 'escalateToTeam': {
      const teamId = required(p.teamId, 80), session = str(p.session, 80), taskId = required(p.taskId, 80), note = str(p.note, 4000);
      const pkg = buildSoloHandoffPackage(s, teamId, session, taskId);
      const escalatedFrom = { ...pkg, note, preferSameAgent: p.preferSameAgent === true };
      const title = ('Takıma devir: ' + pkg.agentName + ' çalışması').slice(0, 240);
      const description = [
        `${pkg.agentName} (${pkg.roleName}) tarafından tek başına yürütülen çalışma takıma yönlendirildi.`,
        note ? `Kullanıcı notu: ${note}` : 'Takım lideri yapılan işlemleri, test sonuçlarını ve raporu inceleyerek sonraki adımları belirlesin.'
      ].join('\n');
      const task = { id: randomUUID(), session, title, description, files: [], folders: [], approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : undefined, autoHandoff: true, autoApprove: !!p.autoApprove, plan: !!p.plan, goal: '', status: 'Yapılacak', target: teamId, created: Date.now(), error: '', escalatedFrom };
      if (office.isBusy(task, teamId) || quotaHeld(task)) {
        if (s.tasks.filter(t => t.queued && t.target === teamId).length >= MAX_QUEUED) throw Error('Sırada en fazla ' + MAX_QUEUED + ' mesaj bekleyebilir.');
        task.queued = Date.now();
      } else runTask(task, teamId);
      upsert(s.tasks, task);
      changed(); return task.id
    }
    case 'normalChatNew': {
      const entry = normalChat.create(p, preferences.normalChatDefaults || {});
      save(); return entry.id
    }
    case 'normalChatConfigure': {
      normalChat.configure({ id: required(p.id, 80), ...(p.engine !== undefined ? { engine: p.engine } : {}), ...(p.model !== undefined ? { model: p.model } : {}), ...(p.effort !== undefined ? { effort: p.effort } : {}), ...(p.fast !== undefined ? { fast: p.fast } : {}), ...(p.webMode !== undefined ? { webMode: p.webMode } : {}), ...(p.cliMode !== undefined ? { cliMode: p.cliMode } : {}), ...(p.title !== undefined ? { title: p.title } : {}), ...(typeof p.pinned === 'boolean' ? { pinned: p.pinned } : {}), ...(p.instruction !== undefined ? { instruction: p.instruction } : {}) });
      save(); return snapshot()
    }
    case 'normalChatSend': {
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(root(), dir) || '.' }))];
      normalChat.send({ id: required(p.id, 80), text: str(p.text, 40000), files, folders, plan: !!p.plan });
      save(); return snapshot()
    }
    case 'normalChatStop': { normalChat.stop(required(p.id, 80)); return snapshot() }
    case 'normalChatUnqueue': { normalChat.unqueue(required(p.id, 80), required(p.queueId, 80)); save(); return snapshot() }
    case 'normalChatQueueMove': { normalChat.moveQueue(required(p.id, 80), required(p.queueId, 80), p.dir === 'up' ? 'up' : 'down'); save(); return snapshot() }
    case 'normalChatQueueSendNow': { normalChat.sendQueuedNow(required(p.id, 80), required(p.queueId, 80)); save(); return snapshot() }
    case 'normalChatResume': { normalChat.resume(required(p.id, 80)); save(); return snapshot() }
    case 'normalChatQuotaCancel': { normalChat.cancelQuota(required(p.id, 80)); save(); return snapshot() }
    case 'normalChatFork': { const copy = normalChat.fork(required(p.id, 80), str(p.messageId, 80)); save(); return copy.id }
    case 'normalChatDelete': { normalChat.delete(required(p.id, 80), { force: Boolean(p?.force) }); save(); return snapshot() }
    case 'deleteSessionsBulk': {
      const items = Array.isArray(p?.items) ? p.items : [];
      const force = Boolean(p?.force);
      for (const it of items) {
        const target = str(it?.target, 90), id = typeof it?.id === 'string' ? it.id : '';
        if (!target) continue;
        if (target === '__normal__') {
          try { normalChat.delete(id, { force }) } catch (err) { if (!force) throw err }
          continue;
        }
        const owned = s.tasks.filter(task => task.target === target && (task.session || '') === id);
        const activeOwned = owned.filter(task => office.runs.has(task.id));
        if (activeOwned.length && !force) throw Error('Oturumda görev çalışıyor.');
        if (force) {
          for (const task of activeOwned) office.runs.get(task.id)?.ctl.abort();
          for (const task of owned) { clearQuota(task); if (task.queued) delete task.queued }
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
      save(); changed(); return snapshot();
    }
    case 'normalChatWorktree': { normalChat.worktree(required(p.id, 80), required(p.mode, 20), require('./worktree.cjs'), root()); save(); return snapshot() }
    case 'move': { const t = s.tasks.find(t => t.id === p.id); if (!t || office.runs.has(t.id) || !statuses.includes(p.status)) throw Error('Kart taşınamadı.'); t.status = p.status; break }
    case 'run': { const t = s.tasks.find(t => t.id === p.id); if (!t) throw Error('Kart bulunamadı.'); runTask(t, p.target || t.target); break }
    case 'recover': {
      // Startup offer for tasks cut off by a crash/close: resume all or dismiss.
      const list = s.tasks.filter(t => t.interrupted && t.status === 'Beklemede' && !office.runs.has(t.id));
      for (const t of list) { delete t.interrupted; if (p.mode === 'all' && t.target) runTask(t, t.target, { resume: true }) }
      break
    }
    case 'resume': { const t = s.tasks.find(t => t.id === required(p.id, 80)); if (!t) throw Error('Kart bulunamadı.'); if (!t.target) throw Error('Kartın sahibi yok.'); if (office.runs.has(t.id)) throw Error('Kart zaten çalışıyor.'); delete t.interrupted; clearQuota(t); runTask(t, t.target, { resume: true }); break }
    case 'quotaCancel': { const t = s.tasks.find(t => t.id === required(p.id, 80)); if (!t?.quotaWait) throw Error('Kota bekleyen görev bulunamadı.'); clearQuota(t); t.error = 'Kota beklemesi iptal edildi. ' + t.error.slice(0, 300); drainQueue(); break }
    case 'stop': office.runs.get(p.id)?.ctl.abort(); break;
    case 'unqueue': { const t = s.tasks.find(t => t.id === p.id); if (!t?.queued || office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.'); s.tasks = s.tasks.filter(k => k.id !== t.id); break }
    case 'queueMove': {
      const t = s.tasks.find(t => t.id === required(p.id, 80));
      if (!t?.queued || office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.');
      const group = s.tasks.filter(k => k.queued && k.target === t.target && (k.session || '') === (t.session || '')).sort((a, b) => a.queued - b.queued);
      const idx = group.findIndex(k => k.id === t.id);
      const nextIdx = p.dir === 'up' ? idx - 1 : idx + 1;
      if (idx >= 0 && nextIdx >= 0 && nextIdx < group.length) {
        const tmp = group[idx].queued;
        group[idx].queued = group[nextIdx].queued;
        group[nextIdx].queued = tmp;
        if (group[idx].queued === group[nextIdx].queued) group[nextIdx].queued += 1;
      }
      break;
    }
    case 'queueSendNow': {
      const t = s.tasks.find(t => t.id === required(p.id, 80));
      if (!t?.queued || office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.');
      const minQ = s.tasks.filter(k => k.queued).reduce((m, k) => Math.min(m, k.queued), Date.now());
      t.queued = minQ - 1;
      const { ids } = office.participants(t, t.target);
      const blocking = [...office.runs.entries()].filter(([, r]) => ids.some(k => r.ids.includes(k)));
      for (const qTask of s.tasks.filter(k => k.quotaWait && engineOf(k) === engineOf(t))) clearQuota(qTask);
      if (blocking.length) {
        for (const [, r] of blocking) r.ctl.abort();
      } else {
        drainQueue();
      }
      break;
    }
    case 'answer': office.answer(p.id, required(p.text, 10000)); break;
    case 'planReview': {
      const d = s.decisions.find(d => d.id === p.decision && d.kind === 'plan'); if (!d || d.task !== p.task) throw Error('Onay bekleyen plan bulunamadı.');
      const jobs = p.action === 'edit' ? (Array.isArray(p.jobs) ? p.jobs.slice(0, 30) : []).map(j => ({ id: required(j?.id, 40), agent: required(j?.agent, 80), task: required(j?.task, 4000), after: (Array.isArray(j?.after) ? j.after : []).slice(0, 30).map(k => required(k, 40)) })) : undefined;
      office.planReview(d.id, p.action, jobs, str(p.note, 4000)); break;
    }
    case 'notebook': return s.notebook || [];
    case 'saveNote': {
      if (p.project !== root()) throw Error('Proje değişti.');
      const notes = s.notebook ||= ([]);
      const old = notes.find(n => n.id === p.id);
      if (p.id && !old) throw Error('Not bulunamadı.');
      if (!old && notes.length >= 400) throw Error('Not defteri dolu.');
      const scene = typeof p.scene === 'string' ? p.scene : '';
      if (scene.length > 4000000) throw Error('Çizim çok büyük.');
      const note = { id: old?.id || randomUUID(), kind: p.kind === 'sketch' ? 'sketch' : 'text', title: str(p.title, 120) || 'Başlıksız', body: str(p.body, 20000), scene };
      upsert(notes, note); save(); return note
    }
    case 'deleteNote': {
      if (p.project !== root()) throw Error('Proje değişti.');
      const notes = s.notebook ||= ([]);
      if (p?.all) { s.notebook = []; save(); return [] }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek not seçilmedi.');
      s.notebook = notes.filter(n => !ids.has(n.id));
      save(); return s.notebook
    }
    case 'noteImage': {
      if (p.project !== root()) throw Error('Proje değişti.');
      if (typeof p.png !== 'string' || p.png.length > 8000000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.png)) throw Error('Geçersiz çizim eki.');
      const dir = attachDir(), file = path.join(dir, randomUUID() + '-cizim.png');
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, Buffer.from(p.png.slice(22), 'base64'), { flag: 'wx' }); return { path: file, name: 'cizim.png' }
    }
    case 'fileReveal': {
      const target = p?.rel ? inside(p.rel) : fs.realpathSync(root());
      if (p?.rel && fs.existsSync(target)) shell.showItemInFolder(target);
      else await shell.openPath(target);
      return { ok: true, path: target };
    }
    case 'fileMenu': {
      const realRoot = fs.realpathSync(root());
      if (!p?.rel) {
        return new Promise(resolve => {
          const menu = Menu.buildFromTemplate([
            { label: 'Yeni dosya…', click: () => resolve('newFile') },
            { label: 'Yeni klasör…', click: () => resolve('newFolder') },
            { type: 'separator' },
            { label: 'Ağacı yenile', click: () => resolve('refresh') },
            { label: 'Tüm klasörleri daralt', click: () => resolve('collapseAll') },
            { type: 'separator' },
            { label: 'Proje klasörünü Gezgin’de aç', click: () => { void shell.openPath(realRoot); resolve('') } },
            { label: 'Proje yolunu kopyala', click: () => { clipboard.writeText(realRoot); resolve('') } }
          ]);
          menu.popup({ window: win, callback: () => resolve('') });
        });
      }
      const file = inside(p.rel); if (file === realRoot || path.basename(file) === '.git') return '';
      const isDir = fs.existsSync(file) && fs.statSync(file).isDirectory();
      return new Promise(resolve => {
        const menu = Menu.buildFromTemplate([
          ...(isDir ? [
            { label: 'Yeni dosya…', click: () => resolve('newFile') },
            { label: 'Yeni klasör…', click: () => resolve('newFolder') },
            { type: 'separator' }
          ] : [
            { label: 'Aynı klasörde yeni dosya…', click: () => resolve('newFileSibling') },
            { label: 'Aynı klasörde yeni klasör…', click: () => resolve('newFolderSibling') },
            { type: 'separator' }
          ]),
          { label: 'Yeniden adlandır', click: () => resolve('rename') },
          { label: 'Geri Dönüşüm Kutusu’na taşı', click: () => resolve('trash') },
          { type: 'separator' },
          { label: 'Gezgin’de göster', click: () => { shell.showItemInFolder(file); resolve('') } },
          { label: 'Yolu kopyala', click: () => { clipboard.writeText(file); resolve('') } }
        ]);
        menu.popup({ window: win, callback: () => resolve('') });
      })
    }
    case 'fileEdit': {
      if (p.project !== root()) throw Error('Proje değişti.');
      const file = inside(p.rel);
      if (file === fs.realpathSync(root()) || path.relative(root(), file).split(path.sep).includes('.git') || path.relative(root(), file).split(path.sep)[0] === 'Katman Office') throw Error('Bu yol düzenlenemez.');
      if (p.mode === 'trash') { await shell.trashItem(file); return }
      const name = required(p.name, 255);
      if (/[<>:"/\\|?*]/.test(name) || /[. ]$/.test(name)) throw Error('Geçersiz dosya adı.');
      const dest = path.join(path.dirname(file), name);
      if (dest === file) return;
      if (fs.existsSync(dest)) throw Error('Bu ad zaten kullanılıyor.');
      fs.renameSync(file, dest); return
    }
    case 'fileWrite': {
      if (p.project !== root()) throw Error('Proje değişti.');
      const file = inside(p.rel);
      const relParts = path.relative(root(), file).split(path.sep);
      if (file === fs.realpathSync(root()) || relParts.includes('.git')) throw Error('Bu dosya düzenlenemez.');
      if (typeof p.text !== 'string' || p.text.length > 5 * 1024 * 1024) throw Error('Dosya içeriği geçersiz veya çok büyük.');
      fs.writeFileSync(file, p.text, 'utf8');
      return { ok: true, size: Buffer.byteLength(p.text, 'utf8') };
    }
    case 'fileCreate': {
      if (p.project !== root()) throw Error('Proje değişti.');
      const rawName = required(p.name, 255).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const segs = rawName.split('/').filter(Boolean);
      if (!segs.length || segs.some(seg => seg === '.' || seg === '..' || seg === '.git' || /[<>:"|?*]/.test(seg) || /[. ]$/.test(seg))) throw Error('Geçersiz dosya adı.');
      const baseDir = p.dir ? inside(p.dir) : fs.realpathSync(root());
      if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) throw Error('Hedef klasör bulunamadı.');
      const target = path.resolve(baseDir, ...segs);
      const realRoot = fs.realpathSync(root());
      const relOut = path.relative(realRoot, target);
      if (!relOut || relOut.startsWith('..') || path.isAbsolute(relOut)) throw Error('Proje dışına dosya oluşturulamaz.');
      if (fs.existsSync(target)) throw Error('Bu adla bir dosya veya klasör zaten var.');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const body = typeof p.content === 'string' ? p.content.slice(0, 2 * 1024 * 1024) : '';
      fs.writeFileSync(target, body, { encoding: 'utf8', flag: 'wx' });
      return { ok: true, rel: relOut.replace(/\\/g, '/') };
    }
    case 'folderCreate': {
      if (p.project !== root()) throw Error('Proje değişti.');
      const rawName = required(p.name, 255).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const segs = rawName.split('/').filter(Boolean);
      if (!segs.length || segs.some(seg => seg === '.' || seg === '..' || seg === '.git' || /[<>:"|?*]/.test(seg) || /[. ]$/.test(seg))) throw Error('Geçersiz klasör adı.');
      const baseDir = p.dir ? inside(p.dir) : fs.realpathSync(root());
      if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) throw Error('Hedef klasör bulunamadı.');
      const target = path.resolve(baseDir, ...segs);
      const realRoot = fs.realpathSync(root());
      const relOut = path.relative(realRoot, target);
      if (!relOut || relOut.startsWith('..') || path.isAbsolute(relOut)) throw Error('Proje dışına klasör oluşturulamaz.');
      if (fs.existsSync(target)) throw Error('Bu adla bir dosya veya klasör zaten var.');
      fs.mkdirSync(target, { recursive: true });
      return { ok: true, rel: relOut.replace(/\\/g, '/') };
    }
    case 'tree': return fs.readdirSync(inside(p.rel || ''), { withFileTypes: true }).filter(e => !['node_modules', '.git'].includes(e.name) && !e.isSymbolicLink()).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name)).map(e => ({ name: e.name, dir: e.isDirectory(), rel: path.join(p.rel || '', e.name) }));
    case 'projectStats': return projectStats.computeProjectStats(root(), { subDir: str(p?.subDir, 400) });
    case 'chatChangesReview': {
      const proj = root();
      const rel = required(p?.file, 400).replace(/\\/g, '/');
      const full = inside(rel);
      let diffText = await git(['diff', '--no-ext-diff', 'HEAD', '--', rel], { cwd: proj }).catch(() => '');
      let isNew = false;
      if (!diffText.trim() && fs.existsSync(full)) {
        isNew = true;
        const st = fs.statSync(full);
        if (st.size <= 512000) {
          const raw = fs.readFileSync(full, 'utf8');
          diffText = raw.split(/\r?\n/).map(l => '+' + l).join('\n');
        } else {
          diffText = 'Dosya önizleme sınırını (512 KB) aşıyor.';
        }
      }
      return { name: rel, fullPath: full, isNew, diffText: diffText || 'Fark bulunamadı.' };
    }
    case 'termBrowseDirs': return termDir.browseDirectories(p?.dir, root());
    case 'termTree': return termDir.listTreeEntries(p?.cwd, p?.rel, root());
    case 'file': return preview(inside(p.rel));
    case 'git': return repo();
    case 'termGitSummary': {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      try {
        const [branch, rawStatus, rawBranches, diff] = await Promise.all([
          git(['branch', '--show-current'], { cwd: gitDir }).catch(() => ''),
          git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: gitDir, encoding: 'buffer' }).catch(() => Buffer.alloc(0)),
          git(['branch', '--format=%(refname:short)'], { cwd: gitDir }).catch(() => ''),
          deliveryDiff(gitDir).catch(() => null)
        ]);
        const statusList = parseStatus(rawStatus);
        const statusMap = new Map(statusList.map(f => [f.name, f.code]));
        const diffMap = new Map((diff?.files || []).map(f => [f.name, f]));
        const allPaths = [...new Set([...statusList.map(f => f.name), ...(diff?.files || []).map(f => f.name)])];
        const changedFiles = allPaths.slice(0, 200).map(pName => {
          const code = statusMap.get(pName) || ' M';
          const d = diffMap.get(pName);
          const status = code === '??' ? 'A' : (code[0] !== ' ' ? code[0] : code[1]) || 'M';
          return { path: pName, status, added: d?.add || 0, removed: d?.del || 0, binary: !!d?.binary };
        });
        const branches = String(rawBranches || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean);
        return {
          isRepo: true,
          branch: branch || 'HEAD',
          branches,
          filesCount: Math.max(statusList.length, diff?.count || 0),
          added: diff?.add || 0,
          removed: diff?.del || 0,
          changedFiles
        };
      } catch (e) {
        return { isRepo: false, branch: '', branches: [], filesCount: 0, added: 0, removed: 0, changedFiles: [] };
      }
    }
    case 'gitCheckout': {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      const target = required(p.branch, 120);
      if (target.startsWith('-') || /\s|\.\./.test(target)) throw Error('Geçersiz dal adı.');
      const rawBranches = await git(['branch', '--format=%(refname:short)'], { cwd: gitDir });
      const branches = String(rawBranches || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean);
      if (!branches.includes(target)) throw Error('Yerel dal bulunamadı.');
      await git(['checkout', target], { cwd: gitDir });
      return { ok: true, branch: target };
    }
    case 'initGit': await git(['init']); return repo();
    case 'diff': { const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root(); const selected = required(p.name, 4096); const args = ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-color', ...(p.staged ? ['--cached'] : []), '--', selected]; return await git(args, { cwd: gitDir }) || 'Görüntülenecek fark yok.' }
    case 'stageAll': { const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root(); await git(['add', '-A', '--', '.'], { cwd: gitDir }); return repo(gitDir) }
    case 'gitPull': await git(['pull', '--ff-only'], { timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); return repo();
    case 'stage': await git(['--literal-pathspecs', 'add', '--', required(p.name, 4096)]); return repo();
    case 'unstage': { const f = required(p.name, 4096); let head = true; try { await git(['rev-parse', '--verify', 'HEAD']) } catch { head = false } await git(head ? ['--literal-pathspecs', 'restore', '--staged', '--', f] : ['--literal-pathspecs', 'rm', '--cached', '--', f]); return repo() }
    case 'gitIdentity': { const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root(); return gitIdentity(gitDir) }
    case 'gitSetIdentity': {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      await setGitIdentity(gitDir, { name: p.name, email: p.email, global: p.global !== false });
      return repo(gitDir);
    }
    case 'commit': {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      const msg = required(p.message, 4000);
      let id = await gitIdentity(gitDir);
      if (id.missing && p.authorName && p.authorEmail) {
        await setGitIdentity(gitDir, { name: p.authorName, email: p.authorEmail, global: p.global !== false });
        id = await gitIdentity(gitDir);
      }
      if (id.missing && id.githubConnected && id.githubName && id.githubEmail) {
        await setGitIdentity(gitDir, { name: id.githubName, email: id.githubEmail, global: true });
        id = await gitIdentity(gitDir);
      }
      if (id.missing) throw Error('GIT_IDENTITY_MISSING: Commit oluşturmak için Git kullanıcı adı ve e-posta (veya bağlı GitHub hesabı) gerekli.');
      await git(['commit', '-m', msg], { cwd: gitDir, timeout: 90000 });
      return repo(gitDir);
    }
    case 'gitDeleteCommits': {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      const keepChanges = p?.keepChanges !== false;
      const revRaw = await git(['rev-list', 'HEAD'], { cwd: gitDir }).catch(() => '');
      const revList = String(revRaw).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      if (!revList.length) throw Error('Silinecek commit bulunamadı.');
      const targetSet = new Set();
      if (p?.all) {
        for (const h of revList) targetSet.add(h);
      } else {
        const rawHashes = (Array.isArray(p?.hashes) ? p.hashes : [p?.hash]).filter(x => typeof x === 'string' && /^[0-9a-f]{4,40}$/i.test(x.trim()));
        if (!rawHashes.length) throw Error('Silinecek commit seçilmedi.');
        for (const h of rawHashes) {
          const full = (await git(['rev-parse', '--verify', h.trim() + '^{commit}'], { cwd: gitDir })).trim();
          if (revList.includes(full)) targetSet.add(full);
        }
        if (!targetSet.size) throw Error('Seçilen commit mevcut dalda bulunamadı.');
      }
      // 1) Tüm commit'ler siliniyorsa dal referansını güvenle kaldır (dosyalar korunur)
      if (targetSet.size >= revList.length) {
        const ref = await git(['symbolic-ref', 'HEAD'], { cwd: gitDir }).catch(() => '');
        if (ref) await git(['update-ref', '-d', ref.trim()], { cwd: gitDir });
        else await git(['update-ref', '-d', 'HEAD'], { cwd: gitDir });
        if (!keepChanges) await git(['reset', '--hard'], { cwd: gitDir }).catch(() => { });
        return repo(gitDir);
      }
      // 2) Seçilenler HEAD'den başlayarak ardışık en güncel commit'lerse doğrudan reset
      let prefixLen = 0;
      while (prefixLen < revList.length && targetSet.has(revList[prefixLen])) prefixLen++;
      if (prefixLen === targetSet.size) {
        await git(['reset', keepChanges ? '--soft' : '--hard', revList[prefixLen]], { cwd: gitDir });
        return repo(gitDir);
      }
      // 3) Ortadaki veya dağınık commit'leri kaldırmak için etkileşimsiz rebase drop
      const dirty = Boolean((await git(['status', '--porcelain'], { cwd: gitDir })).trim());
      let stashed = false;
      if (dirty) {
        await git(['stash', 'push', '-u', '-m', 'katman-delete-commits'], { cwd: gitDir });
        stashed = true;
      }
      const indices = revList.map((h, i) => targetSet.has(h) ? i : -1).filter(i => i >= 0);
      const oldestIdx = Math.max(...indices);
      const baseArg = oldestIdx === revList.length - 1 ? '--root' : revList[oldestIdx + 1];
      const editorScript = path.join(os.tmpdir(), `katman-git-drop-${randomUUID()}.cjs`);
      const dropArr = [...targetSet].map(h => h.toLowerCase());
      fs.writeFileSync(editorScript, `const fs=require('fs');const drops=${JSON.stringify(dropArr)};const f=process.argv[2];const out=fs.readFileSync(f,'utf8').split(/\\r?\\n/).filter(l=>{const m=/^(?:pick|p|reword|r|edit|e|squash|s|fixup|f)\\s+([0-9a-f]{4,40})\\b/i.exec(l.trim());if(!m)return true;const h=m[1].toLowerCase();return !drops.some(d=>d.startsWith(h)||h.startsWith(d));}).join('\\n')+'\\n';fs.writeFileSync(f,out,'utf8');`, 'utf8');
      try {
        await git(['rebase', '-i', baseArg], {
          cwd: gitDir,
          timeout: 90000,
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: '1',
            GIT_TERMINAL_PROMPT: '0',
            GIT_SEQUENCE_EDITOR: `"${process.execPath.replace(/\\/g, '/')}" "${editorScript.replace(/\\/g, '/')}"`
          }
        });
      } catch (err) {
        await git(['rebase', '--abort'], { cwd: gitDir }).catch(() => { });
        if (stashed) await git(['stash', 'pop'], { cwd: gitDir }).catch(() => { });
        throw Error('Seçilen commit daha yeni commit’lerle çakıştığı için işlem geri alındı. Önce üstteki commit’leri silmeyi dene.');
      } finally {
        fs.rmSync(editorScript, { force: true });
      }
      if (stashed) await git(['stash', 'pop'], { cwd: gitDir }).catch(() => { });
      return repo(gitDir);
    }
    case 'gitDeleteStashes': {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      if (p?.all) {
        await git(['stash', 'clear'], { cwd: gitDir });
        return repo(gitDir);
      }
      const refs = (Array.isArray(p?.refs) ? p.refs : [p?.ref])
        .filter(x => typeof x === 'string' && /^stash@\{\d+\}$/.test(x.trim()))
        .map(x => ({ ref: x.trim(), idx: Number(/\{(\d+)\}/.exec(x)[1]) }))
        .sort((a, b) => b.idx - a.idx);
      if (!refs.length) throw Error('Silinecek zula seçilmedi.');
      for (const item of refs) await git(['stash', 'drop', item.ref], { cwd: gitDir });
      return repo(gitDir);
    }
    case 'termNew': {
      const profiles = { powershell: ['PowerShell', ''], cmd: ['Komut İstemi', 'cmd.exe'], node: ['Node.js', 'node'] };
      if (!Object.hasOwn(profiles, p.profile)) throw Error('Terminal profili bulunamadı.');
      const cwd = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      const id = randomUUID(), [label, command] = profiles[p.profile]; makeTerminal(id, label, command, { profile: p.profile, cwd, cols: p?.cols, rows: p?.rows }); return id
    }
    case 'termAgent': {
      if (!Object.hasOwn(engines, p.engine)) throw Error('Motor bulunamadı.');
      const cwd = p?.cwd ? termDir.resolveDir(p.cwd, root()) : root();
      const e = engines[p.engine], bin = e.bin || p.engine;
      const tool = resolveTool(p.engine);
      const built = termDir.buildAgentArgs(p.engine, p.model, p.effort);
      const id = randomUUID(), label = e.name + (built.effort ? ' · ' + built.effort : '');
      if (tool) {
        makeTerminal(id, label, '', { file: tool.file, argv: [...(tool.args || []), ...built.args], engine: p.engine, model: built.model, effort: built.effort, cwd, cols: p?.cols, rows: p?.rows });
      } else {
        const fallback = termDir.buildAgentCommand(p.engine, bin, p.model, p.effort);
        makeTerminal(id, label, fallback.cmd, { engine: p.engine, model: fallback.model, effort: fallback.effort, cwd, cols: p?.cols, rows: p?.rows });
      }
      return id
    }
    case 'termChdir': {
      const dir = termDir.resolveDir(p?.cwd, root());
      const t = terminals.get(p?.id);
      if (!t || t.closed) return { changed: false, closed: !t || t.closed, cwd: dir };
      const cmd = termDir.buildCdCommand(t.engine ? '' : t.profile, dir);
      if (!cmd) return { changed: false, nonShell: true, cwd: t.cwd || root() };
      if (await termDir.hasBusyChild(t.p.pid)) return { changed: false, busy: true, cwd: t.cwd || root() };
      t.cwd = dir; t.p.write(cmd); changed();
      return { changed: true, cwd: dir };
    }
    case 'termClose': {
      const t = terminals.get(p.id); if (!t) return;
      clearTimeout(t.workTimer); t.workTimer = null;
      if (!t.closed) t.p.kill();
      terminals.delete(p.id); changed(); return
    }
    case 'terminal': if (!p?.id || p.id === 'shell') makeTerminal('shell', 'PowerShell', '', { cwd: p?.cwd ? termDir.resolveDir(p.cwd, root()) : root(), cols: p?.cols, rows: p?.rows }); return;
    case 'termwrite': { const t = terminals.get(p.id || 'shell') || (!p.id || p.id === 'shell' ? makeTerminal() : null); if (t && !t.closed) { const strData = String(p.data); if (t.engine && strData.includes('\r')) t.submittedAt = Date.now(); t.p.write(strData) } return }
    case 'termsize': { const t = terminals.get(p.id || 'shell'); if (t && !t.closed) t.p.resize(Math.max(12, Math.min(500, Math.floor(p.cols))), Math.max(4, Math.min(200, Math.floor(p.rows)))); return }
    case 'engineCmd': {
      let cmd;
      if (p.engine === 'github') cmd = p.kind === 'push' ? 'git push' : p.kind === 'publish' ? 'gh repo create --source=. --private --push' : 'gh auth login';
      else { const e = engines[p.engine], info = engineData[p.engine]; if (!e) throw Error('Motor bulunamadı.'); cmd = p.kind === 'install' ? (info?.installCommand || 'npm install -g ' + e.pkg + '@latest') : p.kind === 'update' ? (info?.updateCommand || e.update || 'npm install -g ' + e.pkg + '@latest') : p.kind === 'login' ? e.login : null }
      if (!cmd) throw Error('İşlem bulunamadı.');
      const id = p.engine + '-' + p.kind; makeTerminal(id, (engines[p.engine]?.name || 'GitHub') + ' · ' + ({ install: 'Kurulum', update: 'Güncelleme', login: 'Hesap', push: 'Push', publish: 'Yayın' }[p.kind]), cmd); return id
    }
    case 'docs': if (engines[p.id]) await shell.openExternal(engines[p.id].docs); return;
    default: throw Error('Bilinmeyen işlem');
  }
  if (['saveProject', 'removeProject', 'openProject'].includes(op)) fs.writeFileSync(path.join(app.getPath('userData'), 'preferences.json'), JSON.stringify(preferences)); changed(); return snapshot();
}
function upsert(list, item) { const i = list.findIndex(x => x.id === item.id); if (i < 0) list.push(item); else list[i] = item }
app.whenReady().then(() => {
  const base = app.getPath('userData'); fs.mkdirSync(base, { recursive: true }); preferences = {}; memory.setGlobal(memory.globalRoot(base));
  const pref = path.join(base, 'preferences.json'); if (fs.existsSync(pref)) preferences = JSON.parse(fs.readFileSync(pref, 'utf8'));
  const scratch = path.join(base, 'Stüdyo'); fs.mkdirSync(scratch, { recursive: true }); setProject(preferences.folder && fs.existsSync(preferences.folder) ? preferences.folder : scratch);
  app.setAppUserModelId('Katman.AgentStudio');
  win = new BrowserWindow({ title: 'Katman — Ajan Ofisi', icon: path.join(__dirname, 'assets', 'katman.png'), width: 1530, height: 940, minWidth: 920, minHeight: 640, backgroundColor: '#161917', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  ipcMain.handle('office', async (e, op, p) => { if (e.senderFrame !== win.webContents.mainFrame) throw Error('Geçersiz pencere.'); return action(op, p) });
  win.loadFile(path.join(__dirname, 'ui/index.html'));
  win.on('focus', () => { if (Date.now() - lastScan > 15 * 60 * 1000) void refresh(true) });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide() } });
  tray = new Tray(path.join(__dirname, 'assets', 'katman.ico'));
  tray.setToolTip('Katman — Ajan Ofisi');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Katman’ı aç', click: showWindow }, { type: 'separator' }, { label: 'Katman’dan çık', click: () => app.quit() }]));
  tray.on('click', showWindow); tray.on('double-click', showWindow);
  void refresh();
  updateTimer = setInterval(() => void refresh(), 60 * 60 * 1000);
});
app.on('before-quit', e => {
  if (!quitting && (office?.runs.size || normalChat?.isBusy()) && dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Çıkışı iptal et', 'Görevleri durdur ve çık'], defaultId: 0, cancelId: 0, message: 'Katman’dan çıkmak çalışan ajan görevlerini ve aktif CLI sohbetlerini durdurur.' }) === 0) { e.preventDefault(); return }
  quitting = true; clearInterval(updateTimer); tray?.destroy(); for (const r of office?.runs.values() || []) r.ctl.abort(); normalChat?.abortAll(); stopHandshakes(); endTerminal(); save()
});
app.on('window-all-closed', () => app.quit());


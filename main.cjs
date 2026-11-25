const { app, BrowserWindow, ipcMain, dialog, Notification, shell, Menu, clipboard, nativeImage, Tray } = require('electron');

function planBulkTaskDelete(tasks, ids, runningIds, extra = {}) {
  if (!Array.isArray(ids) || !ids.length) throw Error('Silinecek kart listesi boş olamaz.');
  if (ids.length > 500) throw Error('Tek seferde en fazla 500 kart silinebilir.');
  const requested = new Set();
  for (const id of ids) {
    if (typeof id !== 'string' || !id || id.length > 200) throw Error('Geçersiz kart kimliği.');
    requested.add(id);
  }
  const list = Array.isArray(tasks) ? tasks : [];
  const normalRunningTaskIds = new Set();
  const ncRuns = extra?.normalChatRuns;
  if (ncRuns && typeof ncRuns.has === 'function' && Array.isArray(extra?.normalChats)) {
    for (const c of extra.normalChats) {
      if (!c || !ncRuns.has(c.id) || !Array.isArray(c.messages)) continue;
      for (const m of c.messages) {
        if (m?.running && typeof m.kanbanTaskId === 'string' && m.kanbanTaskId) {
          normalRunningTaskIds.add(m.kanbanTaskId);
        }
      }
    }
  }
  const isRunning = id => Boolean(
    (runningIds && typeof runningIds.has === 'function' && runningIds.has(id))
    || normalRunningTaskIds.has(id)
  );
  const byId = new Map(list.map(t => [t.id, t]));
  const deleteIds = new Set();
  const toDelete = [];
  const skippedRunning = [];
  const skippedMissing = [];
  for (const id of requested) {
    const t = byId.get(id);
    if (!t) { skippedMissing.push(id); continue; }
    if (isRunning(id)) { skippedRunning.push(id); continue; }
    deleteIds.add(id);
    toDelete.push(t);
  }
  const remaining = list.filter(t => !deleteIds.has(t.id));
  return { toDelete, remaining, skippedRunning, skippedMissing };
}

module.exports = { planBulkTaskDelete };
if (!app || typeof app.whenReady !== 'function') return;

const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { randomUUID } = require('node:crypto');
const { Office, fresh, palette, buildSoloHandoffPackage } = require('./office.cjs');
const { engines, FALLBACK_MODELS, inspect, scanCapabilities, config: engineDiskConfig, claudeQuota, codexQuota, geminiQuota, call, resolveTool, observedQuota, execute, stopHandshakes } = require('./engine.cjs');
const { NormalChatManager, normalizeNormalChats } = require('./normal-chat.cjs');
const { settleStaleTodos } = require('./continuity.cjs');
const { WorkspaceGuard } = require('./workspace-guard.cjs');
const { planQuotaWait, mergeQuotaWindows, createQuotaTracker, TRACKED_QUOTA_ENGINES } = require('./quota.cjs');
const notify = require('./notify.cjs');
if (process.env.KATMAN_PROFILE) app.setPath('userData', path.resolve(process.env.KATMAN_PROFILE));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
let win, tray, quitting = false, updateTimer, office, normalChat, workspaceGuard, autoCompactor, engineData = {}, scan, saveTimer, sendTimer, documentFile, preferences, lastScan = 0;
const terminals = new Map();
function showWindow() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus() }
if (!app.requestSingleInstanceLock()) { app.exit(0); return }
app.on('second-instance', () => { showWindow() });
const memory = require('./memory.cjs'), memoryTools = require('./memory-tools.cjs'), gardener = require('./gardener.cjs'), termDir = require('./term-dir.cjs'), kanbanTransfer = require('./kanban-transfer.cjs'), projectStats = require('./project-stats.cjs'), assistantMod = require('./assistant.cjs'), todoMod = require('./todo-planner.cjs'), { computeScopedTurnChanges } = require('./session-changes.cjs'), appUpdater = require('./app-updater.cjs'), { AutoCompactManager } = require('./auto-compact.cjs'), compactionCheckpoint = require('./compaction-checkpoint.cjs');
const { openAssistantSession, closeAssistantSession } = require('./assistant-session.cjs');
const { createGitTools } = require('./git-tools.cjs');
const speechRequests = new Map();
let liveAssistantTurn;
let lastLiveUserTranscript = '';
memoryTools.configure({ dir: () => path.join(app.getPath('userData'), 'araclar') });
const GARDEN_TIMEOUT = 10 * 60 * 1000;
const gardenJob = { ctrl: null, running: false, kind: '', project: '', engine: '', model: '', startedAt: 0, finishedAt: 0, activity: '', steps: [], result: null, error: '' };
const gardenStatus = (dir = root()) => {
  const same = !gardenJob.project || gardenJob.project === dir;
  return {
    running: same && gardenJob.running,
    kind: same ? gardenJob.kind : '',
    engine: same ? gardenJob.engine : '',
    model: same ? gardenJob.model : '',
    startedAt: same ? gardenJob.startedAt : 0,
    finishedAt: same ? gardenJob.finishedAt : 0,
    activity: same ? gardenJob.activity : '',
    steps: same ? gardenJob.steps : [],
    hasResult: same && Boolean(gardenJob.result),
    result: same ? gardenJob.result : null,
    error: same ? gardenJob.error : ''
  };
};
function pushGardenStep(title, detail = '') {
  const text = String(detail || '').trim().slice(0, 260);
  const head = String(title || '').trim().slice(0, 90);
  const line = text ? (head ? head + ' · ' + text : text) : head;
  if (!line) return;
  gardenJob.activity = line;
  const last = gardenJob.steps.at(-1);
  if (last && last.line === line) { last.time = Date.now(); return }
  gardenJob.steps.push({ time: Date.now(), title: head || 'Adım', detail: text, line });
  if (gardenJob.steps.length > 40) gardenJob.steps = gardenJob.steps.slice(-40);
}
function refreshFootprints(dir = root()) {
  if (!dir) return;
  for (const k of Object.keys(engines)) {
    try {
      const disk = engineDiskConfig(k, dir);
      const prev = engineData[k] || { id: k, ...engines[k], installed: !!resolveTool(k), models: [] };
      engineData[k] = {
        ...prev,
        skills: disk.skills || prev.skills || [],
        plugins: disk.plugins || prev.plugins || [],
        mcp: disk.mcp || prev.mcp || [],
        footprint: disk.footprint || prev.footprint || null
      };
    } catch { }
  }
}
const root = () => office.s.project;
let appUpdateCache = { at: 0, value: { available: false, currentVersion: '' } };
function getAppUpdate(force = false) {
  const now = Date.now();
  if (!force && now - appUpdateCache.at < 15000) return appUpdateCache.value;
  let buildTime = 0;
  try { buildTime = fs.statSync(path.join(__dirname, 'main.cjs')).mtimeMs || 0; } catch { }
  const dirs = [
    path.join(__dirname, 'dist'),
    office?.s?.project ? path.join(office.s.project, 'dist') : '',
    ...(preferences?.projects || []).map(pr => pr?.folder ? path.join(pr.folder, 'dist') : '')
  ];
  try { dirs.push(path.dirname(app.getPath('exe')), path.resolve(path.dirname(app.getPath('exe')), '..')); } catch { }
  const val = appUpdater.detectAppUpdate({ currentVersion: app.getVersion(), currentBuildTime: buildTime, searchDirs: dirs });
  appUpdateCache = { at: now, value: val };
  return val;
}
const assistantApiHints = () => {
  const keys = preferences?.assistantApiKeys || {};
  return Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, assistantMod.maskKey(v)]));
};
const snapshot = () => ({ ...office.s, todoPlanner: todoMod.ensureTodoState(office.s), appVersion: app.getVersion(), appUpdate: getAppUpdate(false), assistantApiHints: assistantApiHints(), assistantApiModels: preferences?.assistantApiModels || {}, gardenRunning: gardenJob.running && gardenJob.project === root(), gardenReady: Boolean(gardenJob.result && gardenJob.project === root()), normalChats: office.s.normalChats || [], normalChatRunning: normalChat ? [...normalChat.runs.keys()] : [], normalChatDefaults: preferences.normalChatDefaults || null, compactionCheckpoint: compactionCheckpoint.normalizeSettings(preferences?.compactionCheckpoint), workspaceRuns: workspaceGuard ? workspaceGuard.snapshot().runs : [], fallbackModels: FALLBACK_MODELS, projects: preferences.projects, busy: Object.fromEntries(office.busy), running: [...office.runs.keys()], engines: Object.fromEntries(Object.entries(engineData).map(([id, e]) => [id, { ...e, quota: { ...e.quota, ...observedQuota(id) } }])), scanning: !!scan, terminals: [...terminals.values()].map(({ id, label, cwd, closed, startedAt, exitCode, engine, model, effort, profile, working, workSince, activity }) => ({ id, label, cwd, closed, startedAt, exitCode, engine, model, effort, profile, working: !!working, workSince: workSince || 0, activity: activity || '' })) });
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
function cleanupOtherProjectTeams(agentId) {
  const library = shared();
  for (const project of preferences.projects) {
    if (project.folder === root()) continue;
    const file = projectDocument(project.folder);
    if (!fs.existsSync(file)) continue;
    let saved;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    if (!Array.isArray(saved.teams) || !saved.teams.length) continue;
    let dirty = false;
    const allAgents = [...(saved.agents || []), ...(library.agents || [])];
    const nextTeams = [];
    for (const team of saved.teams) {
      if (team.scope === 'global') { nextTeams.push(team); continue; }
      const hadMember = Array.isArray(team.members) && team.members.includes(agentId);
      const wasLead = team.lead === agentId;
      if (!hadMember && !wasLead) { nextTeams.push(team); continue; }
      dirty = true;
      team.members = (team.members || []).filter(m => m !== agentId);
      if (Array.isArray(team.paused)) team.paused = team.paused.filter(m => m !== agentId);
      if (team.roleOverrides && agentId in team.roleOverrides) delete team.roleOverrides[agentId];
      if (!team.members.length) continue; // Tek üyeli takım boşaldıysa temizce kaldır
      if (wasLead) {
        const nextLead = team.members.find(mid => allAgents.find(a => a.id === mid && a.enabled !== false)) || team.members[0];
        team.lead = nextLead;
        if (Array.isArray(team.paused)) team.paused = team.paused.filter(m => m !== nextLead);
      }
      nextTeams.push(team);
    }
    if (dirty) {
      saved.teams = nextTeams;
      const tmp = file + '.tmp';
      try { fs.writeFileSync(tmp, JSON.stringify(saved)); fs.renameSync(tmp, file); } catch { }
    }
  }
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
  const hidden = new Set(Array.isArray(state.hiddenGlobalAgents) ? state.hiddenGlobalAgents : []);
  state.agents = state.agents.filter(a => !removed.has(a.id));
  removeAgentReferences(state, removed);
  for (const role of library.roles) upsert(state.roles, structuredClone(role));
  for (const agent of library.agents) {
    if (hidden.has(agent.id) && !library.teams.some(t => t.members.includes(agent.id))) continue;
    upsert(state.agents, { ...structuredClone(agent), floor: Math.min(agent.floor || 1, state.floors.length) });
  }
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
  // Boş alan ('' / null) 0 sayılmasın, varsayılana dönsün; açıkça yazılmış 0 geçerli kalır.
  const integer = (n, min, max, fallback) => n !== '' && n != null && Number.isInteger(Number(n)) && Number(n) >= min && Number(n) <= max ? Number(n) : fallback;
  return {
    steps: integer(value.steps, 1, 30, 12), turns: integer(value.turns, 1, 300, null),
    reviews: integer(value.reviews, 0, 10, 2), recoveries: integer(value.recoveries, 0, 5, 1), parallel: value.parallel !== false,
    maxParallel: integer(value.maxParallel, 1, 8, 3), jobMinutes: integer(value.jobMinutes, 1, 240, null),
    // Yanıtsız soru bu kadar dakika sonra lidere devredilir; 0 = kapalı.
    questionMinutes: integer(value.questionMinutes, 0, 240, 10), cost: Number(value.cost) > 0 && Number(value.cost) <= 1000 ? Number(value.cost) : null
  };
}
function sendState() { if (!sendTimer) sendTimer = setTimeout(() => { sendTimer = null; emit('state', snapshot()); notifyNew() }, 100) }
function changed() { if (!saveTimer) saveTimer = setTimeout(save, 350); sendState() }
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
  liveAssistantTurn?.controller.abort();
  closeAssistantSession();
  const base = app.getPath('userData');
  const f = projectDocument(folder); let s;
  if (fs.existsSync(f)) { s = JSON.parse(fs.readFileSync(f, 'utf8')); for (const task of s.tasks) if (['Yapılıyor', 'Kontrol'].includes(task.status) && task.active) { task.status = 'Beklemede'; task.active = false; task.interrupted = true; task.error = 'Yarım kaldı: uygulama kapandı.' } for (const task of s.tasks) if (task.todos?.items?.length && task.todos.owner !== 'leader' && (task.status === 'Bitti' || task.error)) task.todos = settleStaleTodos(task.todos, { steps: (s.feed || []).filter(e => e.task === task.id), verification: task.verification, reportText: (s.reports || []).findLast(r => r.task === task.id)?.text || '', failed: task.status !== 'Bitti', error: task.error || '' }); for (const task of s.tasks) if (task.queued) { delete task.queued; task.status = 'Beklemede'; task.error = 'Sıradayken uygulama kapandı.' } for (const task of s.tasks) if (task.quotaWait) { delete task.quotaWait; delete task.quotaTries } for (const d of s.decisions) if (['Yanıt bekleniyor', 'Onay bekliyor', 'Lider karar veriyor'].includes(d.status)) d.status = 'Oturum kapandı' } else {
    s = fresh(folder, { empty: true }); s.setup = !!preferences.setup;
  }
  if (office) save(); normalChat?.abortAll(); workspaceGuard?.clear(); autoCompactor?.stop(); s.normalChats = normalizeNormalChats(s.normalChats); mergeShared(s); documentFile = f; office = new Office(s, changed);
  workspaceGuard = new WorkspaceGuard({
    onChange: () => { refreshWaitInfos(); changed() }
  });
  office.workspaceGuard = workspaceGuard;
  const diffHooks = watchLiveDiff(office);
  office.trackGit = true;
  const origOfficeTurnEnd = office.onTurnEnd;
  office.onTurnEnd = async (...args) => { await origOfficeTurnEnd?.(...args); autoCompactor?.notifyTurnEnded(); };
  office.onTurnStart = (task, workdir) => {
    diffHooks.onTurnStart?.(task, workdir);
    if (!task || !office) return;
    const team = office.s.teams.find(t => t.id === task.target);
    const candidates = team
      ? [...new Set(team.members.map(id => office.s.agents.find(a => a.id === id)?.engine).filter(Boolean))]
      : [engineOf(task)].filter(Boolean);
    turnQuotaTracker.begin(task, candidates.length ? candidates : TRACKED_QUOTA_ENGINES);
  };
  office.onTurnEnd = async (task) => {
    await diffHooks.onTurnEnd?.(task);
    if (!task || !office || task.status !== 'Bitti') return;
    const team = office.s.teams.find(t => t.id === task.target);
    const fromMetrics = (task.metrics || []).map(m => {
      const ag = office.s.agents.find(a => a.id === m.agent);
      return { engine: m.engine || ag?.engine || '', model: m.resolvedModel || ag?.model || '' };
    }).filter(x => x.engine);
    const fallbackEngine = engineOf(task);
    const fallbackAgent = office.s.agents.find(a => a.id === (team ? (task.soloAgent || task.mention || team.lead) : (task.responder || task.target)));
    const usedEntries = fromMetrics.length
      ? fromMetrics
      : (fallbackEngine ? [{ engine: fallbackEngine, model: fallbackAgent?.model || '' }] : []);
    const mode = team && !(task.soloAgent || task.mention) ? 'team' : 'agent';
    await turnQuotaTracker.finish(task, usedEntries, {
      mode,
      onUpdate: () => { save(); changed() }
    });
  };
  normalChat = new NormalChatManager(() => office.s, changed, execute, {
    getEngineData: () => Object.fromEntries(Object.entries(engineData).map(([id, e]) => [id, { ...e, quota: mergeQuotaWindows(e.quota, observedQuota(id)) || e.quota }])),
    onDefaults: d => { preferences.normalChatDefaults = { ...(preferences.normalChatDefaults || {}), ...d }; savePreferences() },
    onWrite: () => office?.onWrite?.(),
    workspaceGuard,
    onDrainAll: () => drainQueue(),
    ...diffHooks,
    onTurnStart: (reply, workdir) => {
      diffHooks.onTurnStart?.(reply, workdir);
      if (reply?.engine) turnQuotaTracker.begin(reply, [reply.engine]);
      if (office && reply?.kanbanTaskId) {
        const kt = office.s.tasks.find(x => x.id === reply.kanbanTaskId);
        if (kt && kt.status !== 'Yapılıyor') {
          kt.status = 'Yapılıyor';
          kt.error = '';
          save();
          changed();
        }
      }
    },
    onQuotaWait: (chat, reply, wait, title) => {
      if (!office || !chat || !wait) return;
      office.event('quota', title || 'Limit doldu · kontrol edilecek (Kontrol #' + (wait.tries || 1) + ')', null, reply?.id || chat.id, String(wait.error || '').slice(0, 240), { normalChat: chat.id, engine: chat.engine, sessionTitle: chat.title || 'Yeni sohbet' });
    },
    onTurnEnd: async (reply, chat) => {
      await diffHooks.onTurnEnd?.(reply);
      if (office && reply && chat) {
        const engine = reply.engine || chat.engine;
        if (!reply.error && !chat.quotaWait) {
          refreshFootprints(root());
          await turnQuotaTracker.finish(reply, [{ engine, model: reply.model || chat.model || '' }], {
            mode: 'normal',
            onUpdate: () => { save(); changed() }
          });
        } else {
          backgroundRefreshQuota(engine);
        }
        const snippet = reply.error
          ? String(reply.error).slice(0, 240)
          : String(reply.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
        if (reply.kanbanTaskId) {
          const kt = office.s.tasks.find(x => x.id === reply.kanbanTaskId);
          if (kt) {
            if (!reply.error) {
              kt.status = 'Bitti';
              kt.error = '';
              office.event('done', 'Kanban kartı sohbette tamamlandı', null, kt.id, snippet, { normalChat: chat.id, engine, sessionTitle: chat.title || 'Yeni sohbet' });
            } else if (!chat.quotaWait) {
              kt.status = 'Beklemede';
              kt.error = String(reply.error).slice(0, 400);
              office.event('error', 'Kanban kartı sohbette durdu', null, kt.id, snippet, { normalChat: chat.id, engine, sessionTitle: chat.title || 'Yeni sohbet' });
            }
            save();
            changed();
          }
        }
        office.event(
          reply.error ? 'error' : 'done',
          reply.error ? (chat.quotaWait ? 'Limit doldu · otomatik kontrol bekleniyor' : 'CLI oturumu durdu') : 'CLI yanıtı tamamlandı',
          null,
          reply.id,
          snippet,
          { normalChat: chat.id, engine, sessionTitle: chat.title || 'Yeni sohbet' }
        );
        autoCompactor?.notifyTurnEnded();
      }
    }
  });
  autoCompactor = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => normalChat,
    changed,
    save,
    checkpointFn: async req => {
      const project = office?.s?.project || '';
      const cp = await compactionCheckpoint.createCheckpoint({
        settings: preferences.compactionCheckpoint,
        kind: req.kind === 'normal' ? 'normal' : 'team',
        title: req.title,
        messages: req.messages,
        agent: req.agent,
        cwd: req.cwd || project,
        runFn: (agent, prompt, cwd, signal) => execute(agent, prompt, cwd || project, signal)
      });
      if (!cp?.text) return null;
      const saved = compactionCheckpoint.saveToMemory(memory, project, { key: req.key, title: req.title, text: cp.text });
      return { ...cp, saved };
    }
  });
  autoCompactor.start();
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
function endTerminal() { for (const t of terminals.values()) { clearTimeout(t.workTimer); clearTimeout(t.outputTimer); if (!t.closed) try { t.p.kill() } catch { } } terminals.clear() }
const { stripVTControlCharacters } = require('node:util');
const TERM_IDLE_MS = 2600;
const TERM_OUTPUT_DELAY_MS = 8;
const TERM_OUTPUT_BATCH_SIZE = 64 * 1024;
const TERM_ACTIVITY_INTERVAL_MS = 120;
function markTerminalIdle(t) {
  clearTimeout(t.workTimer); t.workTimer = null;
  if (!t.working && !t.activity) return;
  t.working = false; t.workSince = 0; t.activity = ''; t.submittedAt = 0; sendState();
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
  let complete; const finished = new Promise(resolve => complete = resolve); const t = { id, label, p, cwd, closed: false, finished, startedAt: Date.now(), output: '', engine: meta.engine || '', model: meta.model || '', effort: meta.effort || '', profile: meta.profile || (meta.engine ? '' : 'powershell'), working: false, workSince: 0, submittedAt: 0, activity: '', workTimer: null, outputTimer: null }; p.onExit(complete); terminals.set(id, t); sendState();
  let pendingOutput = '', lastActivityCheck = 0;
  const isOperation = id.startsWith('op-');
  const flushOutput = () => {
    clearTimeout(t.outputTimer);
    t.outputTimer = null;
    const data = pendingOutput;
    pendingOutput = '';
    if (!data || terminals.get(id) !== t) return;
    if (isOperation) t.output = (t.output + data).slice(-64000);
    if (t.engine && t.submittedAt && !t.closed) {
      const now = Date.now();
      if (now - t.submittedAt >= 80 && now - lastActivityCheck >= TERM_ACTIVITY_INTERVAL_MS) {
        const clean = stripVTControlCharacters(data).replace(/[\r\n]+/g, ' ').trim();
        if (t.working || clean.length >= 2 || data.length >= 16) {
          lastActivityCheck = now;
          const activity = termDir.inferTermActivity(clean) || t.activity || 'Çalışıyor';
          const didChange = !t.working || activity !== t.activity;
          t.working = true;
          t.workSince ||= now;
          t.activity = activity;
          if (didChange) sendState();
        }
      }
      if (t.working) {
        if (t.workTimer) t.workTimer.refresh();
        else t.workTimer = setTimeout(() => markTerminalIdle(t), TERM_IDLE_MS);
      }
    }
    emit('terminal', { id, data });
  };
  const write = data => {
    if (terminals.get(id) !== t) return;
    pendingOutput += data;
    if (pendingOutput.length >= TERM_OUTPUT_BATCH_SIZE) flushOutput();
    else if (!t.outputTimer) t.outputTimer = setTimeout(flushOutput, TERM_OUTPUT_DELAY_MS);
  };
  p.onData(write); p.onExit(async ({ exitCode }) => { if (terminals.get(id) !== t) return; clearTimeout(t.workTimer); t.workTimer = null; t.working = false; t.workSince = 0; t.activity = ''; t.closed = true; t.exitCode = exitCode; pendingOutput += '\r\n[Oturum kapandı · ' + exitCode + ']\r\n'; flushOutput(); sendState(); if (command && !isOperation) { if (scan) await scan; void refresh(true) } });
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
const { gitOutputLog, git, gitRootOf, insideDir, gitIdentity, setGitIdentity } = createGitTools({ call, root, str, required });
async function repo(dir = root()) {
  try {
    const repoTop = await gitRootOf(dir);
    const opts = { cwd: repoTop };
    const parseNumstat = buf => {
      const map = {};
      for (const row of String(buf || '').split('\0')) {
        const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
        if (m) map[m[3]] = { add: Number(m[1]) || 0, del: Number(m[2]) || 0, binary: m[1] === '-' };
      }
      return map;
    };
    const [branch, raw, history, graphRaw, stash, upstream, branchesRaw, remotesRaw, tagsRaw, headHash, identity, diff, stagedRaw, unstagedRaw] = await Promise.all([
      git(['branch', '--show-current'], opts).catch(() => ''),
      git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { ...opts, encoding: 'buffer' }),
      git(['log', '-30', '--format=%h%x09%ad%x09%s', '--date=short'], opts).catch(() => ''),
      git(['log', '-40', '--format=%H%x09%h%x09%an%x09%ad%x09%D%x09%s', '--date=short'], opts).catch(() => ''),
      git(['stash', 'list', '--format=%gd%x09%s'], opts).catch(() => ''),
      git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], opts).catch(() => ''),
      git(['branch', '--format=%(refname:short)'], opts).catch(() => ''),
      git(['remote', '-v'], opts).catch(() => ''),
      git(['tag', '--sort=-creatordate'], opts).catch(() => ''),
      git(['rev-parse', '--short', 'HEAD'], opts).catch(() => ''),
      gitIdentity(repoTop),
      deliveryDiff(repoTop).catch(() => null),
      git(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', '--cached', '--'], { ...opts, encoding: 'buffer' }).catch(() => Buffer.alloc(0)),
      git(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', '--'], { ...opts, encoding: 'buffer' }).catch(() => Buffer.alloc(0))
    ]);
    let aheadBehind = { ahead: 0, behind: 0 };
    if (upstream) {
      const abRaw = await git(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'], opts).catch(() => '');
      const m = /^(\d+)\s+(\d+)$/.exec(String(abRaw || '').trim());
      if (m) aheadBehind = { ahead: Number(m[1]) || 0, behind: Number(m[2]) || 0 };
    }
    const files = parseStatus(raw);
    const totalMap = Object.fromEntries((diff?.files || []).map(f => [f.name, { add: f.add || 0, del: f.del || 0, binary: !!f.binary }]));
    const stagedStats = parseNumstat(stagedRaw), unstagedStats = parseNumstat(unstagedRaw);
    const diffSummary = {
      count: Math.max(files.length, diff?.count || 0),
      add: diff?.add || 0,
      del: diff?.del || 0
    };
    const headShort = String(headHash || '').trim();
    const graph = String(graphRaw || '').split(/\r?\n/).filter(Boolean).map((line, idx) => {
      const [fullHash = '', hash = '', author = '', date = '', refsStr = '', ...subjParts] = line.split('\t');
      const subject = subjParts.join('\t').trim();
      const refs = refsStr.split(',').map(r => r.trim()).filter(Boolean).map(r => r.replace(/^HEAD -> /, ''));
      const isHead = idx === 0 || (headShort && hash.trim() === headShort);
      return { fullHash: fullHash.trim(), hash: hash.trim(), author: author.trim(), date: date.trim(), refs: [...new Set(refs)], subject, isHead };
    });
    const branches = String(branchesRaw || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean);
    const remoteMap = new Map();
    for (const rLine of String(remotesRaw || '').split(/\r?\n/).filter(Boolean)) {
      const rm = /^(\S+)\s+(\S+)/.exec(rLine.trim());
      if (rm && !remoteMap.has(rm[1])) remoteMap.set(rm[1], { name: rm[1], url: rm[2] });
    }
    const remotes = [...remoteMap.values()];
    const tags = String(tagsRaw || '').split(/\r?\n/).map(t => t.trim()).filter(Boolean).slice(0, 50);
    const inSubfolder = path.resolve(repoTop).toLowerCase() !== path.resolve(dir).toLowerCase();
    return { branch, repoRoot: repoTop, inSubfolder, files, history, graph, stash, upstream: String(upstream || '').trim(), aheadBehind, branches, remotes, tags, identity, diffSummary, fileStats: { total: totalMap, staged: stagedStats, unstaged: unstagedStats } };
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
    const projectRoot = target?.s?.project || '';
    const isolated = Boolean(folder && projectRoot && path.resolve(folder).toLowerCase() !== path.resolve(projectRoot).toLowerCase());
    const hasEdited = Array.isArray(turnObj.edited) && turnObj.edited.length > 0;
    // Paylaşımlı çalışma alanında bu tur hiç dosya düzenlemediyse harici IDE / diğer oturum değişikliklerini kesinlikle gösterme.
    const cur = (isolated || hasEdited) ? await deliveryDiff(folder).catch(() => null) : null;
    const list = computeScopedTurnChanges({
      curFiles: cur?.files || null,
      baseline: entry.baseline || new Map(),
      edited: turnObj.edited || [],
      editedStats: turnObj.editedStats || null,
      folder,
      isolated
    });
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
// Keeps waitInfo (including live edited files of the active writer) fresh on queued items across all 3 modes.
function refreshWaitInfos() {
  if (!office || !workspaceGuard) return;
  for (const t of office.s.tasks || []) {
    if (!t.queued) { if (t.waitInfo) delete t.waitInfo; continue }
    try {
      const b = office.workdirBlocker(t, t.target);
      if (b) t.waitInfo = b;
      else if (t.waitInfo?.reason === 'workdir-busy') delete t.waitInfo;
    } catch { }
  }
  for (const c of office.s.normalChats || []) {
    for (const q of c.queue || []) {
      const b = normalChat?.workdirBlocker(c, !!q.plan) || null;
      if (b) q.waitInfo = b;
      else if (q.waitInfo?.reason === 'workdir-busy') delete q.waitInfo;
    }
  }
}
// Starts queued messages oldest-first across Normal Chat, Individual Agent, and Team Mode once agents and workdir are free.
function drainQueue() {
  if (!office) return;
  const candidates = [];
  for (const t of office.s.tasks || []) {
    if (t.queued) candidates.push({ kind: 'task', time: Number(t.queued) || 0, task: t });
  }
  for (const c of office.s.normalChats || []) {
    if (!normalChat?.isRunning(c.id) && c.queue?.length) {
      candidates.push({ kind: 'normal', time: Number(c.queue[0].time) || 0, chat: c });
    }
  }
  candidates.sort((a, b) => a.time - b.time);
  for (const item of candidates) {
    if (item.kind === 'task') {
      const t = item.task;
      if (office.runs.has(t.id)) { delete t.queued; delete t.waitInfo; continue }
      try {
        if (office.isBusy(t, t.target) || quotaHeld(t)) {
          if (t.waitInfo?.reason === 'workdir-busy') delete t.waitInfo;
          continue;
        }
        const blocker = office.workdirBlocker(t, t.target);
        if (blocker) { t.waitInfo = blocker; continue }
        delete t.queued; delete t.waitInfo;
        runTask(t, t.target);
      } catch (e) { delete t.queued; delete t.waitInfo; t.status = 'Beklemede'; t.error = e.message }
    } else {
      normalChat?.drainQueue(item.chat);
    }
  }
  refreshWaitInfos();
}
function currentEngineQuota(engine) {
  if (!engine) return null;
  return mergeQuotaWindows(engineData[engine]?.quota, observedQuota(engine));
}
async function fetchAndStoreQuota(engine, opts = {}) {
  try {
    let q = null;
    if (engine === 'claude') q = await claudeQuota(opts);
    else if (engine === 'codex') q = await codexQuota(opts);
    else if (engine === 'gemini') q = await geminiQuota(opts);
    if (q && engineData[engine]) {
      engineData[engine].quota = mergeQuotaWindows(engineData[engine].quota, q) || q;
      changed();
    }
    return currentEngineQuota(engine);
  } catch {
    return currentEngineQuota(engine);
  }
}
const turnQuotaTracker = createQuotaTracker({
  getQuota: currentEngineQuota,
  refreshQuota: fetchAndStoreQuota
});
function backgroundRefreshQuota(engine) {
  if (engine === 'claude' || engine === 'codex' || engine === 'gemini') void fetchAndStoreQuota(engine, { force: false });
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
  // Normal sohbetle ortak plan: saklanan ve gözlenen pencereler tarihe göre birleşir (eski gözlem yeniyi ezmez).
  const wait = planQuotaWait(task.error, { tries: task.quotaTries || 0, engine, stored: engineData[engine]?.quota, observed: observedQuota(engine) });
  if (!wait) { delete task.quotaTries; return false }
  clearTimeout(quotaTimers.get(task.id));
  task.quotaTries = wait.tries;
  task.quotaWait = wait.state;
  old.event('quota', wait.title, null, task.id, String(task.error || '').slice(0, 240));
  const timer = setTimeout(() => {
    quotaTimers.delete(task.id);
    if (old !== office || !task.quotaWait || task.status !== 'Beklemede' || office.runs.has(task.id)) return;
    task.quotaWait = { ...task.quotaWait, checking: true };
    changed();
    try { runTask(task, target, { resume: true, fromQuota: true }) } catch (e) { clearQuota(task); task.error = e.message; changed() }
  }, Math.max(100, wait.state.until - Date.now()));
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
    if (task.status !== 'Bitti') backgroundRefreshQuota(engineOf(task));
    if (old === office) drainQueue(); changed(); if (task.status !== 'Bitti') return;
    const report = old.s.reports.findLast(r => r.task === task.id);
    if (report) {
      const team = old.s.teams.find(t => t.id === target);
      const soloId = team ? (task.soloAgent || task.mention || '') : (task.responder || target);
      const author = old.s.agents.find(a => a.id === (team ? (soloId || team.lead) : soloId));
      const authorRole = team && !soloId ? 'Takım lideri' : old.s.roles.find(r => r.id === author?.role)?.name;
      try {
        const memRes = memory.suggest(old.s.project, task, report.text, old.s.decisions, { author: author && { engine: author.engine, agent: author.name, role: authorRole }, confidence: team && !soloId ? 80 : 60 });
        if (memRes?.added > 0) refreshFootprints(old.s.project);
      } catch (memErr) {
        console.error('Teslim hafıza kaydı:', memErr?.message || memErr);
      }
      report.memoryPending = memory.read(old.s.project).notes.some(n => n.task === task.id && n.status === 'pending');
      changed();
      for (const k of old.s.autoIndexes || []) void memoryTools.index(old.s.project, k).catch(() => { });
      const diff = await deliveryDiff(old.s.project);
      if (diff && office === old) { report.diff = diff; changed() }
    }
  }).catch(err => console.error('Teslim kaydı:', err.message));
}
const statuses = ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'];
async function action(op, p = {}) {
  const s = office.s;
  switch (op) {
    case 'memoryMcp': { s.memoryMcp ||= []; const name = required(p.name, 48); if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name)) throw Error('Sunucu adı harf ile başlamalı.'); if (p.remove) s.memoryMcp = s.memoryMcp.filter(x => x.name !== name); else { const u = new URL(required(p.url, 2048)); if (u.protocol !== 'https:' || u.username || u.password || u.search) throw Error('Kimlik bilgisi içermeyen bir HTTPS MCP adresi gir.'); s.memoryMcp = s.memoryMcp.filter(x => x.name !== name).concat({ name, url: u.href }) } if (memory.read(root()).active) memory.change(root(), m => { m.mcp = s.memoryMcp }); changed(); return }
    case 'memory': return memory.open(root());
    case 'gardenStats': return { ...gardener.stats(root()), superseded: gardener.superseded(root()), running: gardenJob.running && gardenJob.project === root(), job: gardenStatus(root()) };
    case 'gardenStatus': return gardenStatus(root());
    case 'gardenDismiss': { if (!gardenJob.running) { gardenJob.result = null; gardenJob.error = ''; gardenJob.steps = []; gardenJob.activity = ''; changed() } return gardenStatus(root()) }
    case 'gardenAnalyze': case 'gardenSummary': {
      if (gardenJob.running) throw Error('Bahçıvan zaten arka planda çalışıyor.');
      const engine = required(p.engine, 20); if (!engines[engine]) throw Error('Geçersiz motor.');
      const dir = root();
      const opts = { engine, model: str(p.model, 120), effort: str(p.effort, 40), ...(Number(p.targetTokens) ? { targetTokens: Number(p.targetTokens) } : {}) };
      const ctrl = new AbortController();
      const kind = op === 'gardenAnalyze' ? 'analyze' : 'summary';
      Object.assign(gardenJob, {
        ctrl, running: true, kind, project: dir, engine, model: opts.model,
        startedAt: Date.now(), finishedAt: 0, activity: kind === 'analyze' ? 'Bahçıvan analizi başlatılıyor…' : 'Proje özeti hazırlanıyor…',
        steps: [{ time: Date.now(), title: 'Başlatıldı', detail: (engines[engine]?.name || engine) + (opts.model ? ' · ' + opts.model : ''), line: 'Başlatıldı · ' + (engines[engine]?.name || engine) }],
        result: null, error: ''
      });
      const timer = setTimeout(() => ctrl.abort(), GARDEN_TIMEOUT);
      const onActivity = detail => {
        if (!gardenJob.running) return;
        if (detail?.info) pushGardenStep(detail.info.title || 'CLI', detail.info.text || '');
        else if (detail?.focus) pushGardenStep('Odak', detail.focus);
        else if (typeof detail === 'string') pushGardenStep('İşlem', detail);
      };
      changed();
      (async () => {
        try {
          if (kind === 'analyze') {
            const res = await gardener.analyze(dir, dir, execute, opts, ctrl.signal, onActivity);
            gardenJob.result = res;
            pushGardenStep('Plan hazır', `${res.total} işlem önerildi${res.tokenEstimate ? ` · tahmini ${Math.round(res.tokenEstimate.beforeTokens / 100) / 10}K → ${Math.round(res.tokenEstimate.afterTokens / 100) / 10}K token` : ''}`);
          } else {
            await gardener.summarize(dir, dir, execute, opts, ctrl.signal, onActivity);
            refreshFootprints(dir);
            pushGardenStep('Özet hazır', 'Proje özeti Gelen kutusuna eklendi.');
          }
        } catch (err) {
          gardenJob.error = ctrl.signal.aborted ? 'Bahçıvan durduruldu.' : String(err?.message || err);
          pushGardenStep(ctrl.signal.aborted ? 'Durduruldu' : 'Hata', gardenJob.error);
        } finally {
          clearTimeout(timer);
          gardenJob.running = false;
          gardenJob.ctrl = null;
          gardenJob.finishedAt = Date.now();
          changed();
        }
      })();
      return gardenStatus(dir);
    }
    case 'gardenCancel': { gardenJob.ctrl?.abort(); return gardenStatus(root()) }
    case 'gardenApply': { if (!p.plan || typeof p.plan !== 'object') throw Error('Plan gerekli.'); const r = gardener.apply(root(), p.plan); gardenJob.result = null; gardenJob.error = ''; refreshFootprints(root()); changed(); return r }
    case 'gardenUndo': { const r = gardener.undo(root()); refreshFootprints(root()); changed(); return r }
    case 'refreshContext': { refreshFootprints(root()); return snapshot() }
    case 'checkAppUpdate': { const u = getAppUpdate(true); changed(); return u }
    case 'installAppUpdate': {
      const u = getAppUpdate(true);
      if (!u.available || !u.installerPath) throw Error('Kurulacak yeni Katman sürümü bulunamadı.');
      return appUpdater.launchAppUpdate(u.installerPath);
    }
    case 'memoryGlobal': { const g = memory.globalRoot(app.getPath('userData')); return p.op ? memory.action(g, p.op, p) : memory.open(g) }
    case 'memoryShare': { const n = memory.read(root()).notes.find(n => n.id === p.id); if (!n) throw Error('Geçersiz not.'); const g = memory.globalRoot(app.getPath('userData')); if (!memory.read(g).active) memory.action(g, 'init', {}); return memory.action(g, 'add', { title: n.title, body: n.body, type: n.type, tags: n.tags, source: path.basename(root()) }) }
    case 'memoryCli': return p.engine ? memory.linkCli(root(), String(p.engine)) : memory.cliStatus(root());
    case 'memoryExport': { const m = memory.read(root()); if (!m.active) throw Error('Önce proje hafızasını başlat.'); const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), 'katman-hafiza-' + path.basename(root()) + '.' + (p.format === 'json' ? 'json' : 'md')), filters: p.format === 'json' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: 'Markdown', extensions: ['md'] }] }); if (r.canceled) return null; fs.writeFileSync(r.filePath, p.format === 'json' ? JSON.stringify(m.notes, null, 2) : fs.readFileSync(path.join(memory.location(root()), 'MEMORY.md'), 'utf8')); return r.filePath }
    case 'memoryAction': {
      const m = memory.action(root(), p.op, p);
      for (const r of s.reports) r.memoryPending = m.notes.some(n => n.task === r.task && n.status === 'pending');
      for (const nc of s.normalChats || []) for (const msg of nc.messages || []) if (msg.memoryPending) msg.memoryPending = m.notes.some(n => n.task === msg.id && n.status === 'pending');
      refreshFootprints(root()); changed(); return m;
    }
    case 'memorySaveReport': {
      const dir = root();
      const current = memory.read(dir);
      if (!current.active) return { active: false, auto: false, extracted: 0, added: 0, existing: 0, pending: 0, activeAdded: 0, pendingAdded: 0, alreadySaved: false };
      const sameText = (a, b) => String(a || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr') === String(b || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
      if (p.mode === 'normal') {
        const nc = (s.normalChats || []).find(c => c.id === p.chatId);
        const msg = nc?.messages?.find(x => x.id === p.messageId);
        if (!msg?.text) throw Error('Yanıt bulunamadı.');
        const title = nc.title || 'Normal sohbet';
        const res = memory.suggest(dir, { id: msg.id, title }, msg.text, [], { author: { engine: msg.engine || nc.engine, agent: 'Normal sohbet' }, confidence: 50 });
        msg.memoryPending = res.pending > 0;
        const alreadySaved = res.extracted === 0 && memory.read(dir).notes.some(n => sameText(n.body, msg.text));
        if (res.added > 0) refreshFootprints(dir);
        save(); changed();
        return { ...res, alreadySaved, title, text: msg.text, source: 'Normal sohbet', taskId: msg.id };
      }
      const msg = (s.messages || []).find(v => v.id === p.messageId);
      if (!msg?.text) throw Error('Yanıt bulunamadı.');
      const task = msg.task ? s.tasks.find(t => t.id === msg.task) : null;
      const report = msg.task ? s.reports.findLast(r => r.task === msg.task) : null;
      const team = s.teams.find(t => t.id === msg.target);
      const agent = s.agents.find(a => a.id === msg.who);
      const lastForTask = msg.task ? (s.messages || []).findLast(v => v.task === msg.task && v.who !== 'user') : null;
      const isFinalReport = Boolean(report && lastForTask?.id === msg.id);
      const rawText = isFinalReport ? report.text : msg.text;
      const decisions = isFinalReport ? s.decisions : [];
      const isLead = Boolean(team && agent && agent.id === team.lead && !(task?.soloAgent || task?.mention));
      const roleName = isLead ? 'Takım lideri' : s.roles.find(r => r.id === agent?.role)?.name;
      const taskRef = { id: task?.id || msg.id, title: task?.title || 'Sohbet yanıtı' };
      const res = memory.suggest(dir, taskRef, rawText, decisions, { author: agent && { engine: agent.engine, agent: agent.name, role: roleName }, confidence: isLead ? 80 : 60 });
      if (report) report.memoryPending = memory.read(dir).notes.some(n => n.task === report.task && n.status === 'pending');
      const alreadySaved = res.extracted === 0 && memory.read(dir).notes.some(n => sameText(n.body, rawText));
      if (res.added > 0) refreshFootprints(dir);
      save(); changed();
      return { ...res, alreadySaved, title: taskRef.title, text: rawText, source: agent?.name || 'Ajan', taskId: task?.id || msg.id };
    }
    case 'memoryFolder': {
      const dir = p.id ? memoryTools.folder(root(), p.id) : memory.location(root());
      if (!fs.existsSync(dir)) throw Error('Bu klasör henüz oluşmadı.');
      const error = await shell.openPath(dir); if (error) throw Error(error); return
    }
    case 'memoryGraph': return memoryTools.graphData(root(), p.id);
    case 'memoryPlugins': return memoryTools.list(root()).map(t => ({ ...t, auto: (s.autoIndexes || []).includes(t.id) }));
    case 'memoryToolsScan': return memoryTools.scanProject(root());
    case 'memoryToolsUnify': {
      const res = await memoryTools.unifyProject(root(), {
        linkTools: Array.isArray(p?.linkTools) ? p.linkTools : [],
        dedupeTools: Array.isArray(p?.dedupeTools) ? p.dedupeTools : [],
        mergeMemories: Array.isArray(p?.mergeMemories) ? p.mergeMemories : [],
        archiveExternal: Boolean(p?.archiveExternal)
      });
      for (const ek of Object.keys(engineData)) { try { const caps = scanCapabilities(ek, root()); engineData[ek] = { ...engineData[ek], ...caps } } catch { } }
      changed();
      return res;
    }
    case 'memoryToolsDetect': return memoryTools.detect(root(), null, !!p.force);
    case 'memoryToolsCheckAll': return memoryTools.checkUpdatesAll(root(), Array.isArray(p?.ids) ? p.ids : null);
    case 'memoryToolsBulkUpgrade': {
      const res = await memoryTools.bulkUpgrade(root(), Array.isArray(p?.ids) ? p.ids : []);
      for (const ek of Object.keys(engineData)) { try { const caps = scanCapabilities(ek, root()); engineData[ek] = { ...engineData[ek], ...caps } } catch { } }
      changed();
      return res;
    }
    case 'memoryToolsBulkIndex': {
      const res = await memoryTools.bulkIndex(root(), Array.isArray(p?.ids) ? p.ids : []);
      changed();
      return res;
    }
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
      if (p.mode === 'upgrade') return progress(memoryTools.upgradeTool(dir, k).then(res => { for (const ek of Object.keys(engineData)) { try { const caps = scanCapabilities(ek, dir); engineData[ek] = { ...engineData[ek], ...caps } } catch { } } return res }));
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
    case 'scan': void refresh(true); void Promise.all([claudeQuota({ force: true }).then(q => { if (q && engineData.claude) { engineData.claude.quota = q; changed() } }), codexQuota({ force: true }).then(q => { if (q && engineData.codex) { engineData.codex.quota = q; changed() } }), geminiQuota({ force: true }).then(q => { if (q && engineData.gemini) { engineData.gemini.quota = q; changed() } })]); return;
    case 'refreshQuotas': {
      const force = Boolean(p?.force);
      const [cq, xq, gq] = await Promise.all([claudeQuota({ force }).catch(() => null), codexQuota({ force }).catch(() => null), geminiQuota({ force }).catch(() => null)]);
      if (cq && engineData.claude) engineData.claude.quota = cq;
      if (xq && engineData.codex) engineData.codex.quota = xq;
      if (gq && engineData.gemini) engineData.gemini.quota = gq;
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
          engineData[k] = { ...prev, skills: caps.skills || [], plugins: caps.plugins || [], mcp: caps.mcp || [], additionalModels: caps.additionalModels || [], footprint: caps.footprint || prev.footprint };
        } catch { }
      }));
      changed(); return snapshot();
    }
    case 'compactionCheckpoint': {
      const cur = compactionCheckpoint.normalizeSettings(preferences.compactionCheckpoint);
      const next = compactionCheckpoint.normalizeSettings({ ...cur, ...(p && typeof p === 'object' ? p : {}) });
      if (next.engine && !engines[next.engine]) throw Error('Bilinmeyen motor.');
      preferences.compactionCheckpoint = next; savePreferences(); break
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
      a.scope = scope; upsert(s.agents, a); if (Array.isArray(s.hiddenGlobalAgents)) s.hiddenGlobalAgents = s.hiddenGlobalAgents.filter(x => x !== a.id); shareAgent(s, a); savePreferences(); save(); break
    }
    case 'deleteTeam': {
      if (!s.teams.some(t => t.id === p.id)) throw Error('Takım bulunamadı.');
      removeTeam(s, p.id); savePreferences(); save(); break
    }
    case 'deleteAgent': {
      const agent = s.agents.find(a => a.id === p.id);
      if (!agent) throw Error('Ajan bulunamadı.');
      editable(agent.id);
      const projectOnly = agent.scope === 'global' && p.mode === 'project';
      if (projectOnly && shared().teams.some(t => t.members.includes(agent.id))) {
        throw Error('Bu ajan global bir takımda. Önce global takımdan çıkar veya tüm projelerden sil.');
      }
      const teams = s.teams.filter(t => t.members.includes(agent.id));
      const assignments = teams.filter(t => t.lead === agent.id).map(team => {
        const member = p.leaders?.[team.id];
        if (team.members.length === 1 && (p.removeTeams?.includes(team.id) || !member)) return { team, remove: true };
        const fallback = member || team.members.find(mid => mid !== agent.id && s.agents.find(a => a.id === mid)?.enabled);
        if (!fallback || fallback === agent.id || !team.members.includes(fallback) || !s.agents.find(a => a.id === fallback)?.enabled)
          throw Error(team.name + ' için etkin bir yeni lider seç.');
        return { team, member: fallback };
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
      if (projectOnly) {
        s.hiddenGlobalAgents = [...new Set([...(s.hiddenGlobalAgents || []), agent.id])];
      } else if (agent.scope === 'global') {
        cleanupOtherProjectTeams(agent.id);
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
    case 'deleteTasks': {
      const { toDelete, remaining } = planBulkTaskDelete(s.tasks, p?.ids, office.runs, {
        normalChats: s.normalChats,
        normalChatRuns: normalChat?.runs
      });
      for (const t of toDelete) clearQuota(t);
      s.tasks = remaining;
      break;
    }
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
      const task = { id: old?.id || randomUUID(), session, title, description, files, folders, markdownPath: str(p.markdownPath ?? old?.markdownPath, 500), normalChatId: str(p.normalChatId ?? old?.normalChatId, 80), approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval, autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff, autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove, plan: !!p.plan, goal: str(p.goal, 2000), status: statuses.includes(p.status) ? p.status : 'Yapılacak', target: str(p.target, 80), created: old?.created || Date.now(), error: old?.error || '' };
      const responder = str(p.responder, 80); if (responder && responder !== task.target) { if (!s.agents.some(a => a.id === task.target)) throw Error('Ajan değiştirme yalnız bireysel sohbette yapılabilir.'); if (!s.agents.some(a => a.id === responder && a.enabled)) throw Error('Seçilen ajan bulunamadı veya kapalı.'); task.responder = responder }
      const mention = str(p.mention, 80); if (mention) { const team = s.teams.find(t => t.id === task.target); if (!team) throw Error('Üye etiketi yalnız takım sohbetinde kullanılabilir.'); if (!team.members.includes(mention) || team.paused?.includes(mention) || !s.agents.some(a => a.id === mention && a.enabled)) throw Error('Etiketlenen üye takımda değil veya kapalı.'); task.mention = mention; if (p.soloConsult === true) task.soloConsult = true }
      if (p.run) {
        const blocker = office.workdirBlocker(task, task.target);
        const busy = office.isBusy(task, task.target) || quotaHeld(task);
        if (p.sendNow && (busy || blocker)) {
          const minQ = s.tasks.filter(k => k.queued).reduce((m, k) => Math.min(m, k.queued), Date.now());
          task.queued = minQ - 1;
          if (blocker) task.waitInfo = blocker; else delete task.waitInfo;
          upsert(s.tasks, task);
          const { ids } = office.participants(task, task.target);
          const blocking = [...office.runs.entries()].filter(([, r]) => ids.some(k => r.ids.includes(k)));
          for (const qTask of s.tasks.filter(k => k.quotaWait && engineOf(k) === engineOf(task))) clearQuota(qTask);
          if (blocking.length) {
            for (const [, r] of blocking) r.ctl.abort();
          } else if (!blocker) {
            drainQueue();
          }
          const named = s.sessions.find(v => v.id === session && v.target === task.target && v.auto);
          if (named) { named.name = sessionTitle(title); named.auto = false }
          changed(); return task.id;
        }
        if (busy || blocker) {
          if (!old?.queued && s.tasks.filter(t => t.queued && t.target === task.target).length >= MAX_QUEUED) throw Error('Sırada en fazla ' + MAX_QUEUED + ' mesaj bekleyebilir.');
          task.queued = old?.queued || nextQueueStamp(s.tasks);
          if (blocker) task.waitInfo = blocker; else delete task.waitInfo;
        } else { delete task.waitInfo; runTask(task, task.target) }
      }
      upsert(s.tasks, task);
      const named = s.sessions.find(v => v.id === session && v.target === task.target && v.auto);
      if (named) { named.name = sessionTitle(title); named.auto = false }
      changed(); return task.id
    }
    case 'kanbanSendToChat': {
      const old = p.id ? s.tasks.find(v => v.id === p.id) : null;
      if (old && office.runs.has(old.id)) throw Error('Çalışan kart yeniden gönderilemez.');
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const description = str(p.description, 40000);
      if (!description && !files.length) throw Error('Göndermek için önce görev metni yaz veya dosya ekle.');
      const title = str(p.title, 240) || (description ? description.split('\n')[0].trim().slice(0, 100) : (files[0]?.name || 'Görev'));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(root(), dir) || '.' }))];
      const kind = ['normal', 'agent', 'team'].includes(p.kind) ? p.kind : 'normal';
      const reqSession = str(p.sessionId, 80);
      const task = {
        id: old?.id || randomUUID(),
        session: '',
        title,
        description,
        files,
        folders,
        markdownPath: str(p.markdownPath ?? old?.markdownPath, 500),
        normalChatId: '',
        approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval,
        autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff,
        autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove,
        plan: !!p.plan,
        goal: str(p.goal, 2000),
        status: 'Yapılacak',
        target: '',
        created: old?.created || Date.now(),
        error: ''
      };
      if (kind === 'normal') {
        let chat = reqSession && reqSession !== '__new__' ? normalChat.list().find(c => c.id === reqSession) : null;
        if (!chat) {
          chat = normalChat.create({
            engine: str(p.engine, 40) || undefined,
            model: str(p.model, 200) || undefined,
            title: title.slice(0, 80)
          }, preferences.normalChatDefaults || {});
        }
        const willQueue = normalChat.isRunning(chat.id);
        task.normalChatId = chat.id;
        task.status = willQueue ? 'Yapılacak' : 'Yapılıyor';
        upsert(s.tasks, task);
        office.event('task', willQueue ? 'Kanban görevi sohbet sırasına eklendi' : 'Kanban görevi sohbete gönderildi', null, task.id, chat.title || 'Normal CLI', { normalChat: chat.id, engine: chat.engine });
        normalChat.send({ id: chat.id, text: description || title, files, folders, plan: !!p.plan, kanbanTaskId: task.id });
        save();
        changed();
        return { kind: 'normal', target: '__normal__', sessionId: chat.id, taskId: task.id, title: chat.title, queued: willQueue };
      }
      const targetId = required(p.targetId, 80);
      if (kind === 'team') {
        if (!s.teams.some(t => t.id === targetId)) throw Error('Seçilen ekip bulunamadı.');
      } else {
        const ag = s.agents.find(a => a.id === targetId);
        if (!ag || !ag.enabled) throw Error('Seçilen ajan bulunamadı veya kapalı.');
      }
      let sid = '';
      if (reqSession === '__new__') {
        sid = randomUUID();
        s.sessions ||= [];
        s.sessions.push({ id: sid, target: targetId, name: sessionTitle(title), pinned: false, auto: false });
      } else if (reqSession && s.sessions.some(v => v.id === reqSession && v.target === targetId)) {
        sid = reqSession;
      }
      task.target = targetId;
      task.session = sid;
      const willQueue = office.isBusy(task, targetId) || quotaHeld(task);
      if (willQueue) {
        if (!old?.queued && s.tasks.filter(t => t.queued && t.target === targetId).length >= MAX_QUEUED) throw Error('Sırada en fazla ' + MAX_QUEUED + ' mesaj bekleyebilir.');
        task.queued = old?.queued || nextQueueStamp(s.tasks);
        task.status = 'Yapılacak';
      } else {
        runTask(task, targetId);
      }
      upsert(s.tasks, task);
      const named = s.sessions.find(v => v.id === sid && v.target === targetId && v.auto);
      if (named) { named.name = sessionTitle(title); named.auto = false }
      save();
      changed();
      return { kind, target: targetId, sessionId: sid, taskId: task.id, queued: willQueue };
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
      const defaultDisabled = p.engine !== undefined && p.disabled === undefined ? (preferences.normalChatDefaults?.disabledByEngine?.[p.engine] || []) : undefined;
      const updated = normalChat.configure({
        id: required(p.id, 80),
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
        const prevDef = preferences.normalChatDefaults || {};
        preferences.normalChatDefaults = {
          ...prevDef,
          disabledByEngine: { ...(prevDef.disabledByEngine || {}), [updated.engine]: [...(updated.disabled || [])] }
        };
        savePreferences();
      }
      save(); return snapshot()
    }
    case 'normalChatSend': {
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(root(), dir) || '.' }))];
      normalChat.send({ id: required(p.id, 80), text: str(p.text, 40000), files, folders, plan: !!p.plan });
      save(); return snapshot()
    }
    case 'normalChatSendNow': {
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(root(), dir) || '.' }))];
      normalChat.sendNow({ id: required(p.id, 80), text: str(p.text, 40000), files, folders, plan: !!p.plan });
      save(); return snapshot()
    }
    case 'normalChatBgAction': {
      normalChat.bgAction(required(p.id, 80), p.mode === 'stop' ? 'stop' : 'check');
      save(); return snapshot()
    }
    case 'runCodeBlock': {
      const code = required(p.code, 20000);
      const lang = str(p.lang, 32).toLowerCase();
      const runId = str(p.runId, 80) || randomUUID();
      const startedAt = Date.now();
      const cwd = root();
      const { spawn } = require('node:child_process');
      const { killTree } = require('./engine.cjs');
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
      const emit = ev => { if (win && !win.isDestroyed()) win.webContents.send('code-run', ev) };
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
    case 'stopCodeBlock': {
      const runId = required(p.runId, 80);
      const runs = global.__katmanCodeRuns;
      const entry = runs?.get(runId);
      if (entry) {
        entry.stopped = true;
        runs.delete(runId);
        try { require('./engine.cjs').killTree(entry.proc) } catch { }
        if (win && !win.isDestroyed()) {
          win.webContents.send('code-run', { runId, type: 'done', exitCode: -1, stopped: true, durationMs: Date.now() - entry.startedAt });
        }
      }
      return { stopped: !!entry };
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
    case 'resume': {
      const t = s.tasks.find(t => t.id === required(p.id, 80));
      if (!t) throw Error('Kart bulunamadı.');
      if (!t.target) throw Error('Kartın sahibi yok.');
      if (office.runs.has(t.id)) throw Error('Kart zaten çalışıyor.');
      const blocker = office.workdirBlocker(t, t.target);
      if (blocker) throw Error(`Ortak klasörde başka bir oturum yazıyor (${blocker.holderSession}). O işlem bitince devam edebilir veya oturumu yalıtabilirsin.`);
      delete t.interrupted; clearQuota(t); runTask(t, t.target, { resume: true }); break;
    }
    case 'quotaCancel': { const t = s.tasks.find(t => t.id === required(p.id, 80)); if (!t?.quotaWait) throw Error('Kota bekleyen görev bulunamadı.'); clearQuota(t); t.error = 'Kota beklemesi iptal edildi. ' + t.error.slice(0, 300); drainQueue(); break }
    case 'stop': office.runs.get(p.id)?.ctl.abort(); break;
    case 'leaderNote': office.leaderNote(required(p.task, 80), required(p.text, 1000)); break;
    case 'jobControl': office.jobControl(required(p.task, 80), required(p.job, 80), required(p.action, 10)); break;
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
    case 'delegateQuestion': {
      // Ön kontroller hemen hata verir; liderin kararı arka planda beklenir, sonucu olay akışına düşer.
      const key = required(p.id, 80), run = office.delegateQuestion(key);
      if (s.decisions.find(d => d.id === key)?.status === 'Lider karar veriyor') run.catch(() => {});
      else await run;
      break;
    }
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
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const target = required(p.branch, 120);
      if (target.startsWith('-') || /\s|\.\./.test(target)) throw Error('Geçersiz dal adı.');
      const rawBranches = await git(['branch', '--format=%(refname:short)'], { cwd: gitDir });
      const branches = String(rawBranches || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean);
      if (!branches.includes(target)) throw Error('Yerel dal bulunamadı.');
      await git(['checkout', target], { cwd: gitDir });
      return { ok: true, branch: target };
    }
    case 'initGit': await git(['init']); return repo();
    case 'diff': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const selected = required(p.name, 4096);
      if (p?.code === '??') {
        const targetFile = insideDir(gitDir, selected);
        return preview(targetFile).text || 'Görsel veya ikili dosya.';
      }
      const args = ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-color', ...(p.staged ? ['--cached'] : []), '--', selected];
      return await git(args, { cwd: gitDir }) || 'Görüntülenecek fark yok.';
    }
    case 'gitDiffAll': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const args = ['diff', '--no-ext-diff', '--no-color', ...(p?.staged ? ['--cached'] : [])];
      return await git(args, { cwd: gitDir }) || 'Görüntülenecek fark yok.';
    }
    case 'gitCommitDetail': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const hash = required(p?.hash, 80);
      if (!/^[0-9a-f]{4,40}$/i.test(hash)) throw Error('Geçersiz commit kimliği.');
      return await git(['show', '--stat', '--patch', '--no-color', hash], { cwd: gitDir }) || 'Commit detayı bulunamadı.';
    }
    case 'gitOutput': return gitOutputLog;
    case 'stageAll': { const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root()); await git(['add', '-A', '--', '.'], { cwd: gitDir }); return repo(gitDir) }
    case 'gitUnstageAll': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      let head = true;
      try { await git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false }
      await git(head ? ['restore', '--staged', '.'] : ['rm', '-r', '--cached', '.'], { cwd: gitDir });
      return repo(gitDir);
    }
    case 'gitDiscard': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const f = required(p?.name, 4096);
      const rawStatus = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', f], { cwd: gitDir, encoding: 'buffer' }).catch(() => Buffer.alloc(0));
      const entry = parseStatus(rawStatus)[0];
      if (entry?.code === '??') {
        const targetPath = insideDir(gitDir, f);
        fs.rmSync(targetPath, { recursive: true, force: true });
      } else {
        let head = true;
        try { await git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false }
        if (head) await git(['--literal-pathspecs', 'checkout', 'HEAD', '--', f], { cwd: gitDir });
        else await git(['--literal-pathspecs', 'checkout', '--', f], { cwd: gitDir });
      }
      return repo(gitDir);
    }
    case 'gitDiscardAll': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      let head = true;
      try { await git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false }
      if (head) await git(['reset', '--hard', 'HEAD'], { cwd: gitDir }).catch(async () => { await git(['checkout', '--', '.'], { cwd: gitDir }) });
      else await git(['checkout', '--', '.'], { cwd: gitDir }).catch(() => { });
      if (p?.includeUntracked !== false) await git(['clean', '-fd'], { cwd: gitDir }).catch(() => { });
      return repo(gitDir);
    }
    case 'gitGenerateMessage': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const info = await repo(gitDir);
      const files = info.files || [];
      if (!files.length) throw Error('Commit mesajı üretmek için değişen dosya yok.');
      const staged = files.filter(f => ![' ', '?', '!'].includes(f.code[0]));
      const targetList = staged.length ? staged : files;
      const added = targetList.filter(f => f.code === '??' || f.code.includes('A'));
      const deleted = targetList.filter(f => f.code.includes('D'));
      const modified = targetList.filter(f => !added.includes(f) && !deleted.includes(f));
      const dirs = [...new Set(targetList.map(f => {
        const parts = f.name.replace(/\\/g, '/').split('/');
        return parts.length > 1 ? parts[0] : 'core';
      }))];
      const scope = dirs.length === 1 && dirs[0] !== 'core' ? `(${dirs[0]})` : (targetList.every(f => /^tests?[\\/]/i.test(f.name) || /\.test\./i.test(f.name)) ? '(test)' : targetList.every(f => /^ui[\\/]/i.test(f.name)) ? '(ui)' : '');
      const type = added.length && !modified.length && !deleted.length ? 'feat' : (targetList.every(f => /\.test\./i.test(f.name)) ? 'test' : (targetList.every(f => /\.(md|txt)$/i.test(f.name)) ? 'docs' : (added.length > modified.length ? 'feat' : 'chore')));
      const shortNames = targetList.slice(0, 3).map(f => f.name.replace(/\\/g, '/').split('/').pop());
      const tail = targetList.length > 3 ? ` ve +${targetList.length - 3} dosya` : '';
      const verb = added.length && !modified.length ? 'ekle' : deleted.length && !modified.length && !added.length ? 'kaldır' : 'güncelle';
      return { message: `${type}${scope}: ${shortNames.join(', ')}${tail} ${verb}` };
    }
    case 'gitAction': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      const kind = required(p?.kind, 60);
      const noPromptEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
      const ensureIdentity = async () => {
        let id = await gitIdentity(gitDir);
        if (id.missing && id.githubConnected && id.githubName && id.githubEmail) {
          await setGitIdentity(gitDir, { name: id.githubName, email: id.githubEmail, global: true });
          id = await gitIdentity(gitDir);
        }
        if (id.missing) throw Error('GIT_IDENTITY_MISSING: Commit oluşturmak için Git kullanıcı adı ve e-posta gerekli.');
      };
      const ensureStagedIfNeeded = async (autoStage = false) => {
        const raw = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: gitDir, encoding: 'buffer' });
        const list = parseStatus(raw);
        const stg = list.filter(f => ![' ', '?', '!'].includes(f.code[0]));
        if (!stg.length && (autoStage || list.length)) await git(['add', '-A', '--', '.'], { cwd: gitDir });
      };
      if (kind === 'commitAll') {
        await ensureIdentity();
        await git(['add', '-A', '--', '.'], { cwd: gitDir });
        await git(['commit', '-m', required(p?.message, 4000)], { cwd: gitDir, timeout: 90000 });
      } else if (kind === 'commitAmend') {
        await ensureIdentity();
        await ensureStagedIfNeeded(false);
        const msg = str(p?.message, 4000);
        await git(msg ? ['commit', '--amend', '-m', msg] : ['commit', '--amend', '--no-edit'], { cwd: gitDir, timeout: 90000 });
      } else if (kind === 'commitAndPush' || kind === 'commitAndSync') {
        await ensureIdentity();
        await ensureStagedIfNeeded(true);
        await git(['commit', '-m', required(p?.message, 4000)], { cwd: gitDir, timeout: 90000 });
        if (kind === 'commitAndSync') await git(['pull', '--rebase'], { cwd: gitDir, timeout: 90000, env: noPromptEnv }).catch(() => { });
        const br = (await git(['branch', '--show-current'], { cwd: gitDir }).catch(() => '')).trim() || 'HEAD';
        await git(['push', '-u', 'origin', br], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'undoLastCommit') {
        await git(['reset', '--soft', 'HEAD~1'], { cwd: gitDir });
      } else if (kind === 'fetch') {
        await git(['fetch', '--all', '--prune'], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'pull') {
        await git(['pull', '--ff-only'], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'pullRebase') {
        await git(['pull', '--rebase'], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'push' || kind === 'pushForce') {
        const br = (await git(['branch', '--show-current'], { cwd: gitDir }).catch(() => '')).trim() || 'HEAD';
        const args = kind === 'pushForce' ? ['push', '--force-with-lease', '-u', 'origin', br] : ['push', '-u', 'origin', br];
        await git(args, { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'sync') {
        const br = (await git(['branch', '--show-current'], { cwd: gitDir }).catch(() => '')).trim() || 'HEAD';
        await git(['pull', '--rebase'], { cwd: gitDir, timeout: 90000, env: noPromptEnv }).catch(() => { });
        await git(['push', '-u', 'origin', br], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'createBranch') {
        const name = required(p?.name, 120);
        if (name.startsWith('-') || /\s|\.\./.test(name)) throw Error('Geçersiz dal adı.');
        await git(['checkout', '-b', name], { cwd: gitDir });
      } else if (kind === 'renameBranch') {
        const name = required(p?.name, 120);
        if (name.startsWith('-') || /\s|\.\./.test(name)) throw Error('Geçersiz dal adı.');
        await git(['branch', '-m', name], { cwd: gitDir });
      } else if (kind === 'deleteBranch') {
        const name = required(p?.name, 120);
        await git(['branch', p?.force ? '-D' : '-d', name], { cwd: gitDir });
      } else if (kind === 'mergeBranch') {
        const name = required(p?.name, 120);
        await git(['merge', name], { cwd: gitDir });
      } else if (kind === 'addRemote') {
        const name = required(p?.name, 80), url = required(p?.url, 500);
        await git(['remote', 'add', name, url], { cwd: gitDir });
      } else if (kind === 'removeRemote') {
        const name = required(p?.name, 80);
        await git(['remote', 'remove', name], { cwd: gitDir });
      } else if (kind === 'stashPush' || kind === 'stashPushUntracked') {
        const msg = str(p?.message, 240);
        const args = ['stash', 'push', ...(kind === 'stashPushUntracked' ? ['-u'] : []), ...(msg ? ['-m', msg] : [])];
        await git(args, { cwd: gitDir });
      } else if (kind === 'stashPop') {
        await git(['stash', 'pop'], { cwd: gitDir });
      } else if (kind === 'stashApply') {
        await git(['stash', 'apply'], { cwd: gitDir });
      } else if (kind === 'createTag') {
        const name = required(p?.name, 120), msg = str(p?.message, 400);
        if (name.startsWith('-') || /\s/.test(name)) throw Error('Geçersiz etiket adı.');
        await git(msg ? ['tag', '-a', name, '-m', msg] : ['tag', name], { cwd: gitDir });
      } else if (kind === 'deleteTag') {
        const name = required(p?.name, 120);
        await git(['tag', '-d', name], { cwd: gitDir });
      } else if (kind === 'clone') {
        const url = required(p?.url, 600), sub = str(p?.folder, 200);
        const args = ['clone', url, ...(sub ? [sub] : [])];
        await git(args, { cwd: gitDir, timeout: 180000, env: noPromptEnv });
      } else {
        throw Error('Bilinmeyen Git işlemi: ' + kind);
      }
      return repo(gitDir);
    }
    case 'gitPull': { const gitDir = await gitRootOf(root()); await git(['pull', '--ff-only'], { cwd: gitDir, timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); return repo(gitDir) }
    case 'stage': { const gitDir = await gitRootOf(root()); await git(['--literal-pathspecs', 'add', '--', required(p.name, 4096)], { cwd: gitDir }); return repo(gitDir) }
    case 'unstage': { const gitDir = await gitRootOf(root()); const f = required(p.name, 4096); let head = true; try { await git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false } await git(head ? ['--literal-pathspecs', 'restore', '--staged', '--', f] : ['--literal-pathspecs', 'rm', '--cached', '--', f], { cwd: gitDir }); return repo(gitDir) }
    case 'gitIdentity': { const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root()); return gitIdentity(gitDir) }
    case 'gitSetIdentity': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
      await setGitIdentity(gitDir, { name: p.name, email: p.email, global: p.global !== false });
      return repo(gitDir);
    }
    case 'commit': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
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
      const raw = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: gitDir, encoding: 'buffer' });
      const list = parseStatus(raw);
      const stg = list.filter(f => ![' ', '?', '!'].includes(f.code[0]));
      if (!stg.length && list.length && p?.autoStage !== false) {
        await git(['add', '-A', '--', '.'], { cwd: gitDir });
      }
      await git(['commit', '-m', msg], { cwd: gitDir, timeout: 90000 });
      return repo(gitDir);
    }
    case 'gitDeleteCommits': {
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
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
      const gitDir = await gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, root()) : root());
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
      clearTimeout(t.outputTimer);
      if (!t.closed) t.p.kill();
      terminals.delete(p.id); sendState(); return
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
    case 'assistantConfig': {
      const a = assistantMod.ensureAssistantState(s);
      const oldModel = [a.authMode, a.engine, a.model, a.apiProvider, a.apiModel, a.apiBaseUrl, a.voiceEngine].join('\0');
      const oldWhisper = a.whisperModel;
      if (typeof p?.mascot === 'string' && p.mascot.trim()) a.mascot = p.mascot.trim().slice(0, 32);
      if (typeof p?.floatingVisible === 'boolean') a.floatingVisible = p.floatingVisible;
      if (assistantMod.WATCH_MODES.includes(p?.watchMode)) {
        a.watchMode = p.watchMode;
        a.watchActions = p.watchMode !== 'off';
      } else if (typeof p?.watchActions === 'boolean') {
        a.watchActions = p.watchActions;
        a.watchMode = p.watchActions ? (a.watchMode === 'detailed' ? 'detailed' : 'normal') : 'off';
      }
      if (assistantMod.WATCH_SPEEDS.includes(p?.watchSpeed)) a.watchSpeed = p.watchSpeed;
      if (typeof p?.ttsEnabled === 'boolean') a.ttsEnabled = p.ttsEnabled;
      if (typeof p?.autoExecute === 'boolean') a.autoExecute = p.autoExecute;
      if (Number.isFinite(Number(p?.silenceMs))) a.silenceMs = Math.max(300, Math.min(4000, Math.round(Number(p.silenceMs))));
      if (['gemini', 'local'].includes(p?.voiceEngine)) {
        a.voiceEngine = p.voiceEngine;
        if (p.voiceEngine === 'gemini') {
          if (!p?.ttsEngine && !a.ttsEngine) a.ttsEngine = 'gemini';
          if (!p?.authMode) a.authMode = 'api';
          if (!p?.apiProvider) a.apiProvider = 'gemini';
          if (!a.apiModel) a.apiModel = 'gemini-3-flash-preview';
        } else if (a.ttsEngine === 'gemini' && !p?.ttsEngine) {
          a.ttsEngine = 'edge';
        }
      }
      if (['gemini', 'ema', 'antalia', 'edge'].includes(p?.ttsEngine)) a.ttsEngine = p.ttsEngine;
      if (assistantMod.GEMINI_VOICES.some(v => v.id === p?.geminiVoice)) a.geminiVoice = p.geminiVoice;
      if (assistantMod.EMA_VOICES.some(v => v.id === p?.emaVoice)) a.emaVoice = p.emaVoice;
      if (assistantMod.ANTALIA_VOICES.some(v => v.id === p?.antaliaVoice)) a.antaliaVoice = p.antaliaVoice;
      if (assistantMod.TTS_VOICES.some(v => v.id === p?.ttsVoice)) a.ttsVoice = p.ttsVoice;
      if (typeof p?.ttsRate === 'string' && assistantMod.TTS_RATES.includes(p.ttsRate)) a.ttsRate = p.ttsRate;
      if (typeof p?.whisperModel === 'string' && ['tiny', 'base', 'small'].includes(p.whisperModel)) a.whisperModel = p.whisperModel;
      if (['subscription', 'api'].includes(p?.authMode)) a.authMode = p.authMode;
      if (typeof p?.engine === 'string') a.engine = p.engine.trim().slice(0, 32);
      if (typeof p?.model === 'string') a.model = p.model.trim().slice(0, 120);
      if (typeof p?.apiProvider === 'string' && assistantMod.API_PROVIDERS[p.apiProvider]) a.apiProvider = p.apiProvider;
      if (typeof p?.apiModel === 'string') a.apiModel = p.apiModel.trim().slice(0, 120);
      if (typeof p?.apiBaseUrl === 'string') a.apiBaseUrl = p.apiBaseUrl.trim().slice(0, 300);
      if (p?.wakeWord && typeof p.wakeWord === 'object') {
        a.wakeWord = assistantMod.normalizeWakeConfig({ ...a.wakeWord, ...p.wakeWord });
      }
      if (p?.externalControl && typeof p.externalControl === 'object') {
        const nextCaps = p.externalControl.capabilities && typeof p.externalControl.capabilities === 'object'
          ? { ...(a.externalControl?.capabilities || {}), ...p.externalControl.capabilities }
          : a.externalControl?.capabilities;
        a.externalControl = assistantMod.normalizeExternalControl({
          ...a.externalControl,
          ...p.externalControl,
          ...(nextCaps ? { capabilities: nextCaps } : {})
        });
      }
      const apiKey = str(p?.apiKey, 300);
      const dictationGeminiKey = str(p?.dictationGeminiKey, 300);
      if (apiKey || dictationGeminiKey) {
        const keys = preferences.assistantApiKeys ||= {};
        if (apiKey) keys[a.apiProvider] = apiKey;
        if (dictationGeminiKey) keys.gemini = dictationGeminiKey;
        savePreferences();
      }
      if (oldModel !== [a.authMode, a.engine, a.model, a.apiProvider, a.apiModel, a.apiBaseUrl, a.voiceEngine].join('\0')) {
        liveAssistantTurn?.controller.abort();
        closeAssistantSession();
      }
      if (a.voiceEngine !== 'gemini' && oldWhisper !== a.whisperModel) {
        void assistantMod.warmupWhisper(a.whisperModel);
      }
      if (p?.ttsEngine === 'ema' || a.ttsEngine === 'ema') void assistantMod.warmupEma();
      if (p?.ttsEngine === 'antalia' || a.ttsEngine === 'antalia') void assistantMod.warmupAntalia();
      save(); changed(); return snapshot();
    }
    case 'assistantSetApiKey': {
      const a = assistantMod.ensureAssistantState(s);
      const prov = assistantMod.API_PROVIDERS[p?.provider] ? p.provider : a.apiProvider;
      a.apiProvider = prov;
      if (typeof p?.apiModel === 'string') a.apiModel = p.apiModel.trim().slice(0, 120);
      if (typeof p?.apiBaseUrl === 'string') a.apiBaseUrl = p.apiBaseUrl.trim().slice(0, 300);
      preferences.assistantApiKeys = preferences.assistantApiKeys || {};
      if (typeof p?.apiKey === 'string' && p.apiKey.trim()) {
        preferences.assistantApiKeys[prov] = p.apiKey.trim().slice(0, 300);
      }
      const activeKey = preferences.assistantApiKeys[prov] || '';
      if (activeKey) {
        try {
          const detected = await assistantMod.fetchApiModels({ provider: prov, apiKey: activeKey, baseUrl: a.apiBaseUrl });
          if (detected.length) {
            preferences.assistantApiModels = preferences.assistantApiModels || {};
            preferences.assistantApiModels[prov] = detected;
            if (!a.apiModel && prov === 'gemini') {
              const g3 = detected.find(m => /gemini-3(?:\.\d+)?-flash/i.test(m.id));
              a.apiModel = g3 ? g3.id : detected[0].id;
            }
          }
        } catch { }
      }
      savePreferences(); save(); changed(); return snapshot();
    }
    case 'assistantRefreshApiModels': {
      const a = assistantMod.ensureAssistantState(s);
      const prov = assistantMod.API_PROVIDERS[p?.provider] ? p.provider : a.apiProvider;
      const activeKey = preferences?.assistantApiKeys?.[prov] || '';
      if (!activeKey) throw Error('Önce bu sağlayıcı için API anahtarını kaydet.');
      const detected = await assistantMod.fetchApiModels({ provider: prov, apiKey: activeKey, baseUrl: a.apiBaseUrl });
      preferences.assistantApiModels = preferences.assistantApiModels || {};
      preferences.assistantApiModels[prov] = detected;
      if (!a.apiModel && prov === 'gemini' && detected.length) {
        const g3 = detected.find(m => /gemini-3(?:\.\d+)?-flash/i.test(m.id));
        a.apiModel = g3 ? g3.id : detected[0].id;
      }
      savePreferences(); save(); changed(); return snapshot();
    }
    case 'assistantVoiceStatus': {
      const a = assistantMod.ensureAssistantState(s);
      const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const caps = await assistantMod.getVoiceCapabilities();
      if (caps.whisper && a.voiceEngine !== 'gemini') {
        void assistantMod.warmupWhisper(a.whisperModel || 'tiny');
      }
      if (caps.ema && a.ttsEngine === 'ema') {
        void assistantMod.warmupEma();
      }
      if (caps.antalia && a.ttsEngine === 'antalia') {
        void assistantMod.warmupAntalia();
      }
      return { ...caps, ready: Boolean(caps.ready || geminiKey), geminiDirect: Boolean(geminiKey) };
    }
    case 'assistantInstallEma': {
      const bundledUv = path.join(process.env.LOCALAPPDATA || '', 'hermes', 'bin', 'uv.exe');
      return assistantMod.installEma(resolveTool('uv') || (fs.existsSync(bundledUv) ? { file: bundledUv, args: [] } : null));
    }
    case 'assistantInstallWakeWord': {
      const bundledUv = path.join(process.env.LOCALAPPDATA || '', 'hermes', 'bin', 'uv.exe');
      return assistantMod.installWakeWord(resolveTool('uv') || (fs.existsSync(bundledUv) ? { file: bundledUv, args: [] } : null));
    }
    case 'assistantListMics': {
      return { mics: await assistantMod.listVoiceMics() };
    }
    case 'assistantWakeStart': {
      const a = assistantMod.ensureAssistantState(s);
      return assistantMod.startWakeWordListener({
        mascot: a.mascot,
        wakeWord: a.wakeWord,
        whisperModel: a.whisperModel || 'base'
      });
    }
    case 'assistantWakeStop': {
      return assistantMod.stopWakeWordListener();
    }
    case 'assistantExtAddSite': {
      const a = assistantMod.ensureAssistantState(s);
      const name = str(p?.name, 60);
      const url = assistantMod.sanitizeSafeUrl(p?.url);
      if (!name) throw Error('Site adı boş olamaz.');
      if (!url) throw Error('Geçerli bir http veya https adresi gir (ör. https://www.trtizle.com).');
      const sites = [...(a.externalControl.allowedSites || [])];
      const existing = sites.find(x => x.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr') || x.url === url);
      if (existing) {
        existing.name = name;
        existing.url = url;
        existing.enabled = true;
      } else {
        sites.unshift({ id: 'site_' + randomUUID().slice(0, 8), name, url, enabled: true });
      }
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, allowedSites: sites });
      save(); changed(); return snapshot();
    }
    case 'assistantExtToggleSite': {
      const a = assistantMod.ensureAssistantState(s);
      const sites = (a.externalControl.allowedSites || []).map(x => x.id === p?.id ? { ...x, enabled: !x.enabled } : x);
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, allowedSites: sites });
      save(); changed(); return snapshot();
    }
    case 'assistantExtRemoveSite': {
      const a = assistantMod.ensureAssistantState(s);
      const sites = (a.externalControl.allowedSites || []).filter(x => x.id !== p?.id);
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, allowedSites: sites });
      save(); changed(); return snapshot();
    }
    case 'assistantExtAddApp': {
      const a = assistantMod.ensureAssistantState(s);
      const name = str(p?.name, 60);
      const target = str(p?.target, 260);
      if (!name || !target) throw Error('Uygulama adı ve yolu/komutu gerekli.');
      if (/[;&|`$<>]/.test(target)) throw Error('Uygulama hedefinde güvenli olmayan karakterler kullanılamaz.');
      const customApps = [...(a.externalControl.customApps || []), { id: 'app_' + randomUUID().slice(0, 8), name, target, enabled: true }];
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, customApps });
      save(); changed(); return snapshot();
    }
    case 'assistantExtRemoveApp': {
      const a = assistantMod.ensureAssistantState(s);
      const customApps = (a.externalControl.customApps || []).filter(x => x.id !== p?.id);
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, customApps });
      save(); changed(); return snapshot();
    }
    case 'assistantSpeak': {
      const a = assistantMod.ensureAssistantState(s);
      const txt = str(p?.text, 1200);
      if (!txt) return null;
      const requestId = str(p?.requestId, 64);
      const controller = new AbortController();
      if (requestId) speechRequests.set(requestId, controller);
      const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const chosenTts = ['gemini', 'ema', 'antalia', 'edge'].includes(p?.engine)
        ? p.engine
        : (['gemini', 'ema', 'antalia', 'edge'].includes(a.ttsEngine) ? a.ttsEngine : (a.voiceEngine === 'gemini' ? 'gemini' : 'edge'));
      try {
        return await assistantMod.synthesizeSpeech({
          text: txt,
          engine: chosenTts,
          voice: str(p?.voice, 64) || a.ttsVoice,
          geminiVoice: str(p?.geminiVoice, 48) || a.geminiVoice || 'Kore',
          emaVoice: str(p?.emaVoice, 48) || a.emaVoice || 'ema:natural',
          antaliaVoice: str(p?.antaliaVoice, 48) || a.antaliaVoice || 'antalia:natural',
          geminiApiKey: geminiKey,
          rate: str(p?.rate, 16) || a.ttsRate,
          signal: controller.signal,
          onChunk: requestId ? ({ chunk, sampleRate }) => emit('assistant-stream', { requestId, chunk, sampleRate }) : null
        });
      } finally {
        speechRequests.delete(requestId);
      }
    }
    case 'assistantCancelSpeech': {
      for (const id of (Array.isArray(p?.ids) ? p.ids.slice(0, 40) : [])) speechRequests.get(id)?.abort();
      return null;
    }
    case 'assistantLiveStart': {
      const a = assistantMod.ensureAssistantState(s);
      const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      if (a.ttsEngine === 'ema') void assistantMod.warmupEma();
      if (a.ttsEngine === 'antalia') void assistantMod.warmupAntalia();
      if (a.voiceEngine === 'gemini' && geminiKey) {
        // Saf Gemini 3 Flash modu: Whisper / CLI oturumu baslatma!
        return null;
      }
      void assistantMod.warmupWhisper(a.whisperModel);
      const { engine, model } = assistantMod.resolveEngineAndModel(a.engine, a.model, engineData);
      if (a.authMode !== 'api' && ['claude', 'codex'].includes(engine) && engineData?.[engine]?.installed) {
        try {
          void openAssistantSession(engine, model, root(), {
            systemPrompt: assistantMod.buildLiveSystemPrompt()
          }).ready.catch(() => { });
        } catch { }
      }
      return null;
    }
    case 'assistantLiveCancel': {
      if (p?.close || p?.cancelPendingPlan || (p?.token && liveAssistantTurn?.token === p.token)) liveAssistantTurn?.controller.abort();
      if (p?.cancelPendingPlan) {
        const a = assistantMod.ensureAssistantState(s);
        a.pendingPlan = null;
        a.status = 'idle';
        save(); changed();
      }
      if (p?.close) {
        lastLiveUserTranscript = '';
        closeAssistantSession();
      }
      return null;
    }
    case 'assistantTranscribeLive': {
      const a = assistantMod.ensureAssistantState(s);
      const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      if (a.voiceEngine === 'gemini' && geminiKey) {
        // Saf Gemini modunda yerel Whisper kesinlikle cagrilmaz
        return { text: '' };
      }
      const text = await assistantMod.transcribeLivePcm({
        base64Audio: String(p?.base64Audio || ''),
        whisperModel: a.whisperModel || 'tiny'
      });
      return { text };
    }
    case 'assistantAnalyze':
    case 'assistantVoice':
    case 'assistantLiveTurn': {
      const a = assistantMod.ensureAssistantState(s);
      const turnStartedAt = Date.now();
      const elapsedTurnMs = () => Math.max(100, Date.now() - turnStartedAt);
      const isLive = op === 'assistantLiveTurn' || Boolean(p?.liveMode);
      const wantAutoExec = typeof p?.autoExecute === 'boolean' ? p.autoExecute : (a.autoExecute !== false);
      const streamToken = str(p?.streamToken, 48);
      const turn = isLive ? { token: streamToken, controller: new AbortController() } : null;
      if (turn) {
        liveAssistantTurn?.controller.abort();
        liveAssistantTurn = turn;
      }
      const signal = turn?.controller.signal || AbortSignal.timeout(30000);
      a.status = 'analyzing'; changed();
      try {
        const via = (op === 'assistantVoice' || (op === 'assistantLiveTurn' && p?.base64Audio)) ? 'voice' : 'text';
        const hasAudio = Boolean((op === 'assistantVoice' || op === 'assistantLiveTurn') && p?.base64Audio);
        const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
        const pureGeminiMode = a.voiceEngine === 'gemini' && Boolean(geminiKey);
        let useDirectGeminiAudio = hasAudio && (op === 'assistantVoice' || pureGeminiMode);

        let inputText = str(p?.text, 20000);
        let audioInline = null;
        let localSleepTranscript = '';

        // Probe short live PCM utterances for a named sleep command before sending audio to Gemini.
        if (isLive && useDirectGeminiAudio && p?.mimeType === 'audio/wav' && p.base64Audio.length <= 140000) {
          const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(1500)]);
          const transcript = await assistantMod.transcribeLivePcm({
            base64Audio: String(p.base64Audio), whisperModel: a.whisperModel, signal: probeSignal
          }).catch(() => '');
          signal.throwIfAborted();
          if (assistantMod.getMascotSleepTarget(transcript)) {
            localSleepTranscript = transcript;
            useDirectGeminiAudio = false;
          }
        }

        if (useDirectGeminiAudio) {
          audioInline = { base64: String(p.base64Audio), mimeType: str(p?.mimeType, 80) || 'audio/wav' };
          inputText = str(p?.fallbackText, 12000);
        } else if (hasAudio) {
          inputText = localSleepTranscript || await assistantMod.transcribeLivePcm({
            base64Audio: String(p?.base64Audio || ''),
            whisperModel: a.whisperModel,
            signal
          });
          signal.throwIfAborted();
          if (!inputText) {
            a.status = 'idle';
            if (isLive) {
              changed();
              return { state: snapshot(), empty: true };
            }
            a.lastReply = 'Ses kaydından net bir konuşma çözümlenemedi. Biraz daha net konuşabilir veya yazabilirsin.';
            changed();
            return { state: snapshot(), error: a.lastReply };
          }
        }

        const rawInterrupted = (p?.interruptedContext && typeof p.interruptedContext === 'object') ? p.interruptedContext : null;
        const interruptedContext = rawInterrupted ? {
          phase: str(rawInterrupted.phase, 24),
          prevUserText: str(rawInterrupted.prevUserText, 400) || (isLive ? lastLiveUserTranscript : ''),
          completedSteps: Array.isArray(rawInterrupted.completedSteps) ? rawInterrupted.completedSteps.slice(0, 6) : [],
          remainingSteps: Array.isArray(rawInterrupted.remainingSteps) ? rawInterrupted.remainingSteps.slice(0, 6) : []
        } : null;
        if (interruptedContext && a.pendingPlan) a.pendingPlan = null;
        if (isLive && inputText && !useDirectGeminiAudio) lastLiveUserTranscript = inputText;

        const activeSessPre = useDirectGeminiAudio
          ? assistantMod.ensureActiveSession(a)
          : assistantMod.appendSessionTurn(a, 'user', inputText, { via });
        let memInfo = null;
        try {
          const mr = memory.read(root());
          memInfo = { active: Boolean(mr?.active), count: (mr?.notes || []).length, titles: (mr?.notes || []).slice(0, 8).map(n => n.title) };
        } catch { }
        let topFiles = [];
        try {
          topFiles = fs.readdirSync(root()).filter(n => !n.startsWith('.') && n !== 'node_modules' && n !== 'dist').slice(0, 25);
        } catch { }
        const liveEngines = Object.fromEntries(Object.entries(engineData).map(([id, e]) => [id, { ...e, quota: { ...e.quota, ...observedQuota(id) } }]));
        const { stripVTControlCharacters } = require('node:util');
        const opOutputs = {};
        const projForOps = (preferences.projects || []).find(pj => pj.folder === root());
        for (const o of (projForOps?.operations || []).slice(0, 40)) {
          const ot = terminals.get('op-' + o.id);
          if (ot?.output) opOutputs[o.id] = stripVTControlCharacters(ot.output).slice(-320);
        }
        const liveUi = (p?.uiSnapshot && typeof p.uiSnapshot === 'object') ? p.uiSnapshot : null;
        const snap = assistantMod.buildAppContextSnapshot({
          ...s,
          appVersion: app.getVersion(),
          currentPage: str(p?.currentPage, 40),
          projects: preferences.projects || [],
          todoPlanner: todoMod.ensureTodoState(s),
          engines: liveEngines,
          terminals: [...terminals.values()].map(t => ({
            id: t.id, label: t.label, engine: t.engine, closed: t.closed, working: t.working, exitCode: t.exitCode,
            outputTail: t.output ? stripVTControlCharacters(t.output).slice(-320) : ''
          })),
          operationOutputs: opOutputs,
          memoryInfo: memInfo,
          topFiles,
          liveUi
        });
        const onStream = streamToken
          ? ev => { if (!signal.aborted) emit('assistant-stream', { token: streamToken, ...ev }); }
          : null;
        const plan = await assistantMod.analyzeRequest({
          text: inputText,
          audioInline,
          onStream,
          appSnap: snap,
          pendingPlan: a.pendingPlan,
          interruptedContext,
          sessionTurns: activeSessPre?.turns || [],
          revising: Boolean(p?.revising),
          liveMode: isLive,
          autoExecute: wantAutoExec,
          authMode: pureGeminiMode ? 'api' : (a.authMode || 'subscription'),
          engine: a.engine,
          model: a.model,
          apiProvider: pureGeminiMode ? 'gemini' : (a.apiProvider || 'gemini'),
          apiModel: pureGeminiMode ? (a.apiModel || 'gemini-3-flash-preview') : (a.apiModel || ''),
          apiBaseUrl: a.apiBaseUrl || '',
          apiKeys: { ...preferences?.assistantApiKeys, gemini: geminiKey },
          engineData,
          workdir: root(),
          executeFn: execute,
          signal,
          runLiveModel: (turn && !pureGeminiMode) ? (engine, model, prompt, onDelta, liveOpts = {}) =>
            openAssistantSession(engine, model, root(), { systemPrompt: liveOpts?.systemPrompt || assistantMod.buildLiveSystemPrompt() })
              .run(prompt, onDelta, signal, { outputSchema: liveOpts?.outputSchema || null }) : null
        });
        signal.throwIfAborted();
        if (plan?.empty) {
          a.status = 'idle';
          changed();
          return { state: snapshot(), empty: true };
        }
        if (useDirectGeminiAudio) {
          inputText = str(plan.transcript || inputText, 20000) || '(Sesli mesaj)';
          if (isLive) lastLiveUserTranscript = inputText;
          assistantMod.appendSessionTurn(a, 'user', inputText, { via: 'voice' });
        }
        if (plan.intent === 'sleep' || plan.shouldSleep) {
          const durationMs = elapsedTurnMs();
          a.lastReply = plan.reply || 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.';
          assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', durationMs });
          a.pendingPlan = null;
          a.status = 'idle';
          save(); changed();
          return { state: snapshot(), plan, transcript: inputText, shouldSleep: true, durationMs };
        }
        if (plan.intent === 'confirm' && a.pendingPlan?.items?.length) {
          const durationMs = elapsedTurnMs();
          a.lastReply = plan.reply || a.lastReply;
          assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', itemsCount: a.pendingPlan.items.length, durationMs });
          a.status = 'idle';
          save(); changed();
          return { state: snapshot(), plan, transcript: inputText, needsConfirmExecution: true, durationMs };
        }
        if (plan.intent === 'reject') {
          const durationMs = elapsedTurnMs();
          a.lastReply = plan.reply || a.lastReply;
          assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', durationMs });
          a.pendingPlan = null;
          a.status = 'idle';
          save(); changed();
          return { state: snapshot(), plan, transcript: inputText, durationMs };
        }
        const now = Date.now();
        if (plan.items?.length && wantAutoExec && assistantMod.isSafeForAutoExec(plan)) {
          // Yaptıklarını İzle AÇIKSA: 3B Sanal El ile kullanıcının gözü önünde adım adım uygulamak üzere planı hazırla
          if (isLive || a.watchActions !== false) {
            const niceReply = plan.reply && !/onaylaman yeterli|başla.? demen/i.test(plan.reply)
              ? plan.reply
              : `Tamamdır, istediğin ${plan.items.length === 1 ? 'işlemi' : plan.items.length + ' işlemi'} hemen yapıyorum.`;
            a.pendingPlan = {
              id: 'plan_' + randomUUID().slice(0, 8),
              createdAt: now,
              startedAt: turnStartedAt,
              transcript: plan.transcript || inputText,
              summary: plan.summary || '',
              reply: niceReply,
              warnings: [],
              filteredOutCount: plan.filteredOutCount || 0,
              items: plan.items
            };
            a.lastReply = niceReply;
            a.history.unshift({
              id: 'hist_' + randomUUID().slice(0, 8),
              timestamp: now,
              transcript: plan.transcript || inputText,
              summary: plan.summary || '',
              reply: niceReply,
              filteredOutCount: plan.filteredOutCount || 0,
              itemCount: plan.items.length
            });
            a.history = a.history.slice(0, 40);
            a.status = 'idle';
            save(); changed();
            return { state: snapshot(), plan: { ...plan, reply: niceReply }, transcript: inputText, autoExecWatch: true, durationMs: elapsedTurnMs() };
          }
          // Yaptıklarını İzle KAPALIYSA: arka planda anında uygula
          a.status = 'executing'; changed();
          const executedItems = [];
          const uiEffects = [];
          let navPage = '';
          for (const item of plan.items) {
            signal.throwIfAborted();
            const r = await executeSingleAssistantItem(s, a, item);
            if (r.navPage && item.action?.type === 'navigate') navPage = r.navPage;
            if (r.uiEffect) uiEffects.push(r.uiEffect);
            executedItems.push({
              title: item.title,
              type: item.action?.type || 'checklist_only',
              status: item.status,
              resultMessage: item.resultMessage || ''
            });
          }
          const okCount = executedItems.filter(x => x.status === 'done').length;
          const finalReply = assistantMod.buildCompletionReply(plan.items, plan.reply);
          const durationMs = elapsedTurnMs();
          a.lastReply = finalReply;
          a.pendingPlan = null;
          assistantMod.appendSessionTurn(a, 'assistant', finalReply, { via: 'text', executed: true, itemsCount: okCount, actions: executedItems, durationMs });
          a.history.unshift({
            id: 'hist_' + randomUUID().slice(0, 8),
            timestamp: now,
            transcript: plan.transcript || inputText,
            summary: plan.summary || '',
            reply: finalReply,
            filteredOutCount: plan.filteredOutCount || 0,
            itemCount: plan.items.length
          });
          a.history = a.history.slice(0, 40);
          a.status = 'idle';
          save(); changed();
          return { state: snapshot(), plan: { ...plan, reply: finalReply }, transcript: inputText, executedItems, navigatePage: navPage, uiEffects, didAutoExecBackground: true, durationMs };
        }
        const durationMs = elapsedTurnMs();
        a.lastReply = plan.reply || a.lastReply;
        assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', itemsCount: (plan.items || []).length, durationMs });
        if (plan.items?.length) {
          a.pendingPlan = {
            id: 'plan_' + randomUUID().slice(0, 8),
            createdAt: now,
            startedAt: turnStartedAt,
            transcript: plan.transcript || inputText,
            summary: plan.summary || '',
            reply: plan.reply || '',
            warnings: plan.warnings || [],
            filteredOutCount: plan.filteredOutCount || 0,
            items: plan.items
          };
          a.history.unshift({
            id: 'hist_' + randomUUID().slice(0, 8),
            timestamp: now,
            transcript: plan.transcript || inputText,
            summary: plan.summary || '',
            reply: plan.reply || '',
            filteredOutCount: plan.filteredOutCount || 0,
            itemCount: plan.items.length
          });
          a.history = a.history.slice(0, 40);
        }
        a.status = 'idle';
        save(); changed();
        return { state: snapshot(), plan, transcript: inputText, durationMs };
      } catch (err) {
        if (turn && signal.aborted) {
          if (liveAssistantTurn === turn) { a.status = 'idle'; changed(); }
          return { cancelled: true };
        }
        a.status = 'idle';
        a.lastReply = 'İsteğini incelerken bir hata oluştu: ' + String(err?.message || err);
        changed();
        throw err;
      } finally {
        if (turn && liveAssistantTurn === turn) liveAssistantTurn = undefined;
      }
    }
    case 'assistantExecItem': {
      const a = assistantMod.ensureAssistantState(s);
      const plan = a.pendingPlan;
      const idx = Number(p?.index);
      if (!plan?.items?.[idx] || (p?.planId && p.planId !== plan.id)) throw Error('Uygulanacak adım bulunamadı.');
      a.status = 'executing';
      const item = plan.items[idx];
      let navPage = '';
      let uiEffect = null;
      if (p?.uiAlreadyExecuted) {
        item.status = p?.uiError ? 'error' : 'done';
        if (typeof p?.resultMessage === 'string' && p.resultMessage.trim()) {
          item.resultMessage = str(p.resultMessage, 500);
        } else if (!item.resultMessage) {
          item.resultMessage = item.doneNarration || `${item.title} tamamlandı.`;
        }
        save(); changed();
      } else {
        ({ navPage, uiEffect } = await executeSingleAssistantItem(s, a, item));
      }
      const allDone = plan.items.every(x => x.status === 'done' || x.status === 'error');
      let summary = '';
      let durationMs = 0;
      if (allDone) {
        const okCount = plan.items.filter(x => x.status === 'done').length;
        const doneActs = plan.items.map(it => ({ title: it.title, type: it.action?.type || 'checklist_only', status: it.status, resultMessage: it.resultMessage || '' }));
        summary = `${okCount}/${plan.items.length} madde sırayla uygulandı.`;
        durationMs = Math.max(100, Date.now() - Number(plan.startedAt || plan.createdAt || Date.now()));
        a.lastReply = assistantMod.buildCompletionReply(plan.items, plan.reply);
        assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { executed: true, itemsCount: okCount, actions: doneActs, durationMs });
        a.pendingPlan = null;
        a.status = 'idle';
      }
      save(); changed();
      return {
        state: snapshot(),
        navigatePage: navPage || '',
        uiEffect: uiEffect || null,
        itemResultMessage: item.commandSummary || item.resultMessage || item.doneNarration || '',
        itemStatus: item.status,
        done: allDone,
        summary,
        ...(durationMs > 0 ? { durationMs } : {})
      };
    }
    case 'assistantConfirm': {
      const a = assistantMod.ensureAssistantState(s);
      if (!a.pendingPlan?.items?.length) throw Error('Onay bekleyen bir plan bulunmuyor.');
      const execRes = await executeAssistantPendingPlan(s, a);
      return { state: snapshot(), navigatePage: execRes.navigatePage || '', uiEffects: execRes.uiEffects || [], summary: execRes.summary };
    }
    case 'assistantReject': {
      const a = assistantMod.ensureAssistantState(s);
      a.pendingPlan = null;
      a.status = 'idle';
      a.lastReply = 'Tamam, iptal ettim. Sorun ne? İsteğinde neyi değiştirmemi veya düzeltmemi istersin? Sesle ya da yazarak anlat, hemen güncelleyeyim.';
      assistantMod.appendSessionTurn(a, 'assistant', a.lastReply);
      save(); changed(); return snapshot();
    }
    case 'assistantEndSession': {
      const a = assistantMod.ensureAssistantState(s);
      assistantMod.closeActiveSession(a);
      save(); changed(); return snapshot();
    }
    case 'assistantDeleteSession': {
      const a = assistantMod.ensureAssistantState(s);
      a.sessions = a.sessions.filter(x => x.id !== p?.id);
      if (a.activeSessionId === p?.id) a.activeSessionId = '';
      save(); changed(); return snapshot();
    }
    case 'assistantClearSessions': {
      const a = assistantMod.ensureAssistantState(s);
      a.sessions = [];
      a.activeSessionId = '';
      save(); changed(); return snapshot();
    }
    case 'assistantToggleTask': {
      const a = assistantMod.ensureAssistantState(s);
      const t = a.tasks.find(x => x.id === p?.id);
      if (t) t.completed = !t.completed;
      save(); changed(); return snapshot();
    }
    case 'assistantUpdateTask': {
      const a = assistantMod.ensureAssistantState(s);
      const t = a.tasks.find(x => x.id === p?.id);
      if (t) {
        if (typeof p?.title === 'string' && p.title.trim()) t.title = p.title.trim().slice(0, 200);
        if (['high', 'medium', 'low'].includes(p?.priority)) t.priority = p.priority;
      }
      save(); changed(); return snapshot();
    }
    case 'assistantDeleteTask': {
      const a = assistantMod.ensureAssistantState(s);
      a.tasks = a.tasks.filter(x => x.id !== p?.id);
      save(); changed(); return snapshot();
    }
    case 'assistantClearTasks': {
      const a = assistantMod.ensureAssistantState(s);
      a.tasks = p?.mode === 'completed' ? a.tasks.filter(x => !x.completed) : [];
      save(); changed(); return snapshot();
    }
    case 'assistantDeleteHistory': {
      const a = assistantMod.ensureAssistantState(s);
      a.history = a.history.filter(x => x.id !== p?.id);
      save(); changed(); return snapshot();
    }
    case 'assistantClearHistory': {
      const a = assistantMod.ensureAssistantState(s);
      a.history = [];
      save(); changed(); return snapshot();
    }
    /* ==================== BAĞIMSIZ TO-DO LIST (DİKTE) İŞLEMLERİ ==================== */
    case 'todoDictateVoice': {
      const tp = todoMod.ensureTodoState(s);
      const base64Audio = String(p?.base64Audio || '').trim();
      const fallbackText = str(p?.fallbackText, 12000);
      if (!base64Audio && !fallbackText) throw Error('Analiz edilecek ses kaydı bulunamadı.');
      const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const result = await todoMod.distillTodosWithGemini({
        text: fallbackText,
        audioInline: base64Audio ? { base64: base64Audio, mimeType: str(p?.mimeType, 80) || 'audio/wav' } : null,
        apiKey: geminiKey,
        model: 'gemini-3-flash-preview',
        signal: AbortSignal.timeout(35000)
      });
      const { added, session } = todoMod.applyDistilledTodos(tp, result);
      save(); changed();
      return { state: snapshot(), result, addedCount: added.length, session };
    }
    case 'todoAnalyzeText': {
      const tp = todoMod.ensureTodoState(s);
      const text = str(p?.text, 20000);
      if (!text) throw Error('Analiz edilecek bir metin yaz.');
      const geminiKey = preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const result = await todoMod.distillTodosWithGemini({
        text,
        apiKey: geminiKey,
        model: 'gemini-3-flash-preview',
        signal: AbortSignal.timeout(30000)
      });
      const { added, session } = todoMod.applyDistilledTodos(tp, result);
      save(); changed();
      return { state: snapshot(), result, addedCount: added.length, session };
    }
    case 'todoAddManual': {
      const tp = todoMod.ensureTodoState(s);
      const item = todoMod.normalizeTodoItem({
        title: str(p?.title, 220),
        category: str(p?.category, 40),
        priority: str(p?.priority, 16),
        timeframe: str(p?.timeframe, 80),
        detail: str(p?.detail, 600)
      });
      if (!item) throw Error('Görev başlığı boş olamaz.');
      tp.tasks.unshift(item);
      tp.tasks = tp.tasks.slice(0, 300);
      save(); changed();
      return { state: snapshot(), item };
    }
    case 'todoToggle': {
      const tp = todoMod.ensureTodoState(s);
      const t = tp.tasks.find(x => x.id === p?.id);
      if (t) t.completed = !t.completed;
      save(); changed(); return snapshot();
    }
    case 'todoUpdate': {
      const tp = todoMod.ensureTodoState(s);
      const t = tp.tasks.find(x => x.id === p?.id);
      if (t) {
        if (typeof p?.title === 'string' && p.title.trim()) t.title = p.title.trim().slice(0, 220);
        if (typeof p?.detail === 'string') t.detail = p.detail.trim().slice(0, 600);
        if (typeof p?.timeframe === 'string') t.timeframe = p.timeframe.trim().slice(0, 80);
        if (todoMod.TODO_CATEGORIES.includes(p?.category)) t.category = p.category;
        if (todoMod.TODO_PRIORITIES.includes(p?.priority)) t.priority = p.priority;
      }
      save(); changed(); return snapshot();
    }
    case 'todoDelete': {
      const tp = todoMod.ensureTodoState(s);
      const delIds = new Set(Array.isArray(p?.ids) ? p.ids.map(String) : (p?.id ? [String(p.id)] : []));
      if (delIds.size) tp.tasks = tp.tasks.filter(x => !delIds.has(x.id));
      save(); changed(); return snapshot();
    }
    case 'todoClear': {
      const tp = todoMod.ensureTodoState(s);
      tp.tasks = p?.mode === 'completed' ? tp.tasks.filter(x => !x.completed) : [];
      save(); changed(); return snapshot();
    }
    case 'todoDeleteSession': {
      const tp = todoMod.ensureTodoState(s);
      tp.sessions = tp.sessions.filter(x => x.id !== p?.id);
      if (tp.activeSessionId === p?.id) tp.activeSessionId = tp.sessions[0]?.id || '';
      save(); changed(); return snapshot();
    }
    case 'todoClearSessions': {
      const tp = todoMod.ensureTodoState(s);
      tp.sessions = [];
      tp.activeSessionId = '';
      save(); changed(); return snapshot();
    }
    case 'todoMarkSent': {
      const tp = todoMod.ensureTodoState(s);
      const idSet = new Set(Array.isArray(p?.ids) ? p.ids.map(String) : []);
      const destLabel = str(p?.destLabel, 80) || 'Gönderildi';
      for (const t of tp.tasks) {
        if (idSet.has(t.id)) {
          t.sentCount = (Number(t.sentCount) || 0) + 1;
          t.lastSentTo = destLabel;
        }
      }
      save(); changed(); return snapshot();
    }
    case 'todoSendToBoard': {
      const tp = todoMod.ensureTodoState(s);
      const idList = Array.isArray(p?.ids) ? p.ids.map(String) : [];
      const picked = idList.length
        ? idList.map(id => tp.tasks.find(x => x.id === id)).filter(Boolean)
        : [];
      const customTitle = str(p?.title, 240);
      const customDesc = str(p?.description, 16000);
      const mode = p?.mode === 'per_task' && picked.length > 1 ? 'per_task' : 'single';
      const created = [];
      const now = Date.now();
      if (mode === 'per_task') {
        for (const item of picked) {
          const fmt = todoMod.formatTodosForSend([item]);
          const card = {
            id: randomUUID(),
            session: '',
            title: fmt.title || item.title.slice(0, 240),
            description: fmt.description || item.title,
            files: [],
            folders: [],
            status: 'Yapılacak',
            target: '',
            created: now,
            error: ''
          };
          s.tasks.push(card);
          created.push(card);
          item.sentCount = (Number(item.sentCount) || 0) + 1;
          item.lastSentTo = 'Görev Panosu';
        }
      } else {
        const fmt = todoMod.formatTodosForSend(picked);
        const title = customTitle || fmt.title;
        const description = customDesc || fmt.description || title;
        if (!title && !description) throw Error('Gönderilecek görev içeriği boş.');
        const card = {
          id: randomUUID(),
          session: '',
          title: (title || description.split('\n')[0]).slice(0, 240),
          description,
          files: [],
          folders: [],
          status: 'Yapılacak',
          target: '',
          created: now,
          error: ''
        };
        s.tasks.push(card);
        created.push(card);
        for (const item of picked) {
          item.sentCount = (Number(item.sentCount) || 0) + 1;
          item.lastSentTo = 'Görev Panosu';
        }
      }
      save(); changed();
      return { state: snapshot(), createdCount: created.length, cards: created };
    }
    default: throw Error('Bilinmeyen işlem');
  }
  if (['saveProject', 'removeProject', 'openProject'].includes(op)) fs.writeFileSync(path.join(app.getPath('userData'), 'preferences.json'), JSON.stringify(preferences)); changed(); return snapshot();
}

async function waitForTerminalResult(term, { timeoutMs = 55000, idleSettleMs = 4200, minWaitMs = 2400 } = {}) {
  const { stripVTControlCharacters } = require('node:util');
  if (!term) return { completed: false, stillRunning: false, exitCode: null, output: '' };
  const startedAt = Date.now();
  let lastLen = String(term.output || '').length;
  let lastGrowthAt = startedAt;

  if (term.closed) {
    return {
      completed: true,
      stillRunning: false,
      exitCode: term.exitCode ?? 0,
      output: stripVTControlCharacters(term.output || '')
    };
  }

  return await new Promise(resolve => {
    let settled = false;
    const finish = (completed) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(hardTimer);
      resolve({
        completed,
        stillRunning: !term.closed,
        exitCode: term.closed ? (term.exitCode ?? 0) : null,
        output: stripVTControlCharacters(term.output || '')
      });
    };

    void Promise.resolve(term.finished).then(() => {
      setTimeout(() => finish(true), 120);
    }, () => finish(true));

    const poll = setInterval(() => {
      if (term.closed) return finish(true);
      const now = Date.now();
      const curLen = String(term.output || '').length;
      if (curLen > lastLen) {
        lastLen = curLen;
        lastGrowthAt = now;
      }
      if (lastLen > 60 && (now - startedAt) >= minWaitMs + idleSettleMs && (now - lastGrowthAt) >= idleSettleMs) {
        const clean = stripVTControlCharacters(term.output || '');
        if (/(?:listening|ready in|local:|http:\/\/localhost|http:\/\/127\.0\.0\.1|watching for|compiled successfully|server running)/i.test(clean)) {
          return finish(false);
        }
      }
    }, 300);

    const hardTimer = setTimeout(() => finish(Boolean(term.closed)), timeoutMs);
  });
}

async function executeSingleAssistantItem(s, a, item) {
  const norm = v => String(v || '').trim().toLocaleLowerCase('tr');
  const findTask = q => {
    const nq = norm(q);
    if (!nq) return null;
    return s.tasks.find(t => !t.queued && norm(t.title) === nq)
      || s.tasks.find(t => !t.queued && (norm(t.title).includes(nq) || nq.includes(norm(t.title))));
  };
  const findAgent = q => {
    const nq = norm(q);
    if (!nq) return null;
    return s.agents.find(ag => norm(ag.name) === nq) || s.agents.find(ag => norm(ag.name).includes(nq) || nq.includes(norm(ag.name)));
  };
  const findTeam = q => {
    const nq = norm(q);
    if (!nq) return null;
    return s.teams.find(tm => norm(tm.name) === nq) || s.teams.find(tm => norm(tm.name).includes(nq) || nq.includes(norm(tm.name)));
  };
  const findOperation = (ops, q) => {
    const list = Array.isArray(ops) ? ops : [];
    const nq = norm(q);
    if (!list.length) return null;
    if (!nq) return list[0];
    const exact = list.find(o => norm(o.name) === nq || norm(o.command) === nq);
    if (exact) return exact;
    const partial = list.find(o => norm(o.name).includes(nq) || nq.includes(norm(o.name)) || (o.command && (norm(o.command).includes(nq) || nq.includes(norm(o.command)))));
    if (partial) return partial;
    const tokens = nq.split(/[^a-zçğıöşü0-9]+/iu).filter(t => t.length >= 2);
    if (!tokens.length) return null;
    let best = null, bestHits = 0;
    for (const o of list) {
      const hay = norm(`${o.name} ${o.command || ''}`);
      const hits = tokens.filter(t => hay.includes(t)).length;
      if (hits > bestHits) { bestHits = hits; best = o; }
    }
    return bestHits > 0 ? best : null;
  };
  const profilesMod = require('./profiles.cjs');
  const { stripVTControlCharacters } = require('node:util');
  let navPage = '';
  let uiEffect = null;
  item.status = 'running';
  changed();
  try {
    const act = item.action || { type: 'checklist_only', params: {} };
    const pr = act.params || {};
    if (act.type === 'board_task') {
      const targetByName = pr.targetName ? (findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || '') : '';
      const newTask = {
        id: randomUUID(), session: '',
        title: str(pr.title || item.title, 240),
        description: str(pr.description || item.detail || item.title, 10000),
        files: [], folders: [],
        status: statuses.includes(pr.status) ? pr.status : 'Yapılacak',
        target: targetByName, created: Date.now(), error: ''
      };
      s.tasks.push(newTask);
      navPage = 'tasks';
      item.resultMessage = `Görev panosundaki "${newTask.status}" sütununa "${newTask.title}" kartını oluşturdum ve kaydettim.`;
    } else if (act.type === 'move_task') {
      const tk = findTask(pr.titleQuery || item.title);
      if (!tk) throw Error('Taşınacak pano kartı bulunamadı.');
      tk.status = statuses.includes(pr.status) ? pr.status : 'Bitti';
      navPage = 'tasks';
      item.resultMessage = `"${tk.title}" kartı "${tk.status}" sütununa taşındı.`;
    } else if (act.type === 'update_task') {
      const tk = findTask(pr.titleQuery || item.title);
      if (!tk) throw Error('Düzenlenecek pano kartı bulunamadı.');
      if (pr.newTitle) tk.title = str(pr.newTitle, 240);
      if (pr.description) tk.description = str(pr.description, 10000);
      if (statuses.includes(pr.status)) tk.status = pr.status;
      if (pr.targetName) tk.target = findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || tk.target;
      navPage = 'tasks';
      item.resultMessage = `"${tk.title}" kartı güncellendi.`;
    } else if (act.type === 'delete_task') {
      const tk = findTask(pr.titleQuery || item.title);
      if (!tk) throw Error('Silinecek pano kartı bulunamadı.');
      if (office.runs.has(tk.id)) throw Error('Çalışan kart silinemez.');
      s.tasks = s.tasks.filter(x => x.id !== tk.id);
      navPage = 'tasks';
      item.resultMessage = `"${tk.title}" kartı panodan silindi.`;
    } else if (act.type === 'send_task_to_chat') {
      const tk = findTask(pr.titleQuery || item.title);
      if (!tk) throw Error('Sohbete gönderilecek pano kartı bulunamadı.');
      const tId = pr.targetName ? (findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || '') : tk.target;
      if (tId) {
        tk.target = tId;
        runTask(tk, tId);
        item.resultMessage = `"${tk.title}" kartı sohbete gönderilip başlatıldı.`;
      } else {
        const nc = s.normalChats?.[0] || normalChat.create({ engine: assistantMod.pickBestEngine(engineData, a.engine) });
        normalChat.send({ id: nc.id, text: tk.title + (tk.description ? '\n\n' + tk.description : ''), files: tk.files || [], folders: tk.folders || [], plan: !!tk.plan, kanbanTaskId: tk.id });
        item.resultMessage = `"${tk.title}" kartı Normal CLI sohbetine gönderildi.`;
      }
      navPage = 'chat';
    } else if (act.type === 'create_agent') {
      const chosenEng = engines[pr.engine] ? pr.engine : assistantMod.pickBestEngine(engineData, a.engine);
      let roleId = String(pr.role || 'dev').toLowerCase();
      const tmpl = profilesMod.roleTemplates.find(r => r.id === roleId);
      if (!s.roles.some(r => r.id === roleId) && !tmpl) roleId = 'dev';
      if (roleId === 'lead') roleId = 'dev';
      if (tmpl && !s.roles.some(r => r.id === roleId)) s.roles.push({ ...tmpl });
      const existingNames = new Set(s.agents.map(ag => norm(ag.name)));
      const fallbackNames = ['Deniz', 'Selin', 'Kaan', 'Elif', 'Mert', 'Ada', 'Bora', 'Ece'];
      const agName = str(pr.name, 48) || fallbackNames.find(n => !existingNames.has(norm(n))) || ('Ajan ' + (s.agents.length + 1));
      const ag = profilesMod.agentProfile(s, { role: roleId, access: 'full', description: str(pr.description || item.detail, 500) }, {
        id: randomUUID(), name: agName, engine: chosenEng, role: roleId, floor: 1,
        model: str(pr.model, 160), effort: str(pr.effort, 40), fast: '', enabled: true, disabled: []
      });
      ag.scope = 'project';
      s.agents.push(ag);
      navPage = 'agents';
      item.resultMessage = `Ajan oluşturuldu: ${ag.name} (${engines[ag.engine]?.name || ag.engine})`;
    } else if (act.type === 'update_agent') {
      const ag = findAgent(pr.name || item.title);
      if (!ag) throw Error('Düzenlenecek ajan bulunamadı.');
      if (pr.newName) ag.name = str(pr.newName, 48);
      if (pr.engine && engines[pr.engine]) ag.engine = pr.engine;
      if (typeof pr.model === 'string' && pr.model.trim()) ag.model = str(pr.model, 160);
      if (typeof pr.effort === 'string' && pr.effort.trim()) ag.effort = str(pr.effort, 40);
      if (pr.role && (s.roles.some(r => r.id === pr.role) || profilesMod.roleTemplates.some(r => r.id === pr.role))) ag.role = pr.role;
      if (typeof pr.enabled === 'boolean') ag.enabled = pr.enabled;
      navPage = 'agents';
      item.resultMessage = `${ag.name} ajanı güncellendi.`;
    } else if (act.type === 'delete_agent') {
      const ag = findAgent(pr.name || item.title);
      if (!ag) throw Error('Silinecek ajan bulunamadı.');
      if (office.busy.has(ag.id)) throw Error('Çalışan ajan silinemez.');
      s.agents = s.agents.filter(x => x.id !== ag.id);
      for (const tm of s.teams) tm.members = (tm.members || []).filter(mid => mid !== ag.id);
      navPage = 'agents';
      item.resultMessage = `${ag.name} ajanı silindi.`;
    } else if (act.type === 'create_team') {
      const tName = str(pr.name || item.title, 60) || 'Yeni Takım';
      const lead = (pr.leadName && findAgent(pr.leadName)) || s.agents.find(ag => ag.enabled) || null;
      if (!lead) throw Error('Takım oluşturmak için önce en az bir ajan olmalı.');
      const memberIds = [lead.id];
      for (const mn of (Array.isArray(pr.memberNames) ? pr.memberNames : [])) {
        const hit = findAgent(mn);
        if (hit && !memberIds.includes(hit.id)) memberIds.push(hit.id);
      }
      s.teams.push({ id: randomUUID(), name: tName, description: str(pr.description || item.detail, 400), floor: 1, lead: lead.id, members: memberIds, paused: [], workspace: 'shared', scope: 'project' });
      navPage = 'agents';
      item.resultMessage = 'Takım oluşturuldu: ' + tName;
    } else if (act.type === 'update_team') {
      const tm = findTeam(pr.name || item.title);
      if (!tm) throw Error('Düzenlenecek takım bulunamadı.');
      if (pr.newName) tm.name = str(pr.newName, 60);
      for (const mn of (Array.isArray(pr.addMembers) ? pr.addMembers : [])) {
        const hit = findAgent(mn);
        if (hit && !tm.members.includes(hit.id)) tm.members.push(hit.id);
      }
      for (const mn of (Array.isArray(pr.removeMembers) ? pr.removeMembers : [])) {
        const hit = findAgent(mn);
        if (hit && hit.id !== tm.lead) tm.members = tm.members.filter(x => x !== hit.id);
      }
      if (pr.leadName) {
        const hit = findAgent(pr.leadName);
        if (hit) { if (!tm.members.includes(hit.id)) tm.members.push(hit.id); tm.lead = hit.id; }
      }
      navPage = 'agents';
      item.resultMessage = `${tm.name} takımı güncellendi.`;
    } else if (act.type === 'delete_team') {
      const tm = findTeam(pr.name || item.title);
      if (!tm) throw Error('Silinecek takım bulunamadı.');
      s.teams = s.teams.filter(x => x.id !== tm.id);
      navPage = 'agents';
      item.resultMessage = `${tm.name} takımı silindi.`;
    } else if (act.type === 'run_terminal') {
      const cmd = str(pr.command || '', 2000);
      const tid = 'asst-term-' + randomUUID().slice(0, 6);
      const lbl = str(pr.label || (cmd ? cmd.slice(0, 36) : 'Asistan Terminal'), 60);
      const term = makeTerminal(tid, lbl, cmd, { cwd: root() });
      navPage = 'terminal';
      if (cmd && (pr.waitForResult || pr.readOutput)) {
        item.resultMessage = `"${lbl}" komutu çalıştırılıyor, bitmesini bekliyorum…`;
        changed();
        const waitRes = await waitForTerminalResult(term, { timeoutMs: 55000 });
        const spoken = assistantMod.summarizeCommandOutput(lbl, waitRes);
        item.commandSummary = spoken;
        item.commandOutput = String(waitRes.output || '').slice(-1500);
        item.resultMessage = spoken;
      } else {
        item.resultMessage = cmd ? `Terminalde "${cmd.slice(0, 80)}" komutunu çalıştırdım.` : 'Yeni terminal açtım.';
      }
    } else if (act.type === 'read_terminal_output') {
      const list = [...terminals.values()];
      const lq = norm(pr.labelQuery || '');
      const hit = (lq ? list.findLast(t => norm(t.label).includes(lq) || norm(t.id).includes(lq)) : null) || list.at(-1) || null;
      if (!hit) throw Error('Okunacak açık veya yakın zamanda çalışmış terminal bulunamadı.');
      const cleanOut = stripVTControlCharacters(hit.output || '');
      const spoken = assistantMod.summarizeCommandOutput(hit.label || 'Terminal', {
        completed: Boolean(hit.closed),
        stillRunning: !hit.closed,
        exitCode: hit.closed ? (hit.exitCode ?? 0) : null,
        output: cleanOut
      });
      navPage = 'terminal';
      item.commandSummary = spoken;
      item.commandOutput = cleanOut.slice(-1500);
      item.resultMessage = spoken;
    } else if (act.type === 'git_action') {
      const op = String(pr.op || 'status');
      const { execFileSync } = require('node:child_process');
      const runGit = args => execFileSync('git', args, { cwd: root(), encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim();
      if (op === 'stage') { runGit(['add', '-A']); item.resultMessage = 'Tüm değişiklikler commit için hazırlandı.'; }
      else if (op === 'commit') { runGit(['add', '-A']); runGit(['commit', '-m', str(pr.message || item.title, 200)]); item.resultMessage = 'Değişiklikler commit edildi.'; }
      else if (op === 'push') { runGit(['push']); item.resultMessage = 'Değişiklikler uzak depoya gönderildi (push).'; }
      else if (op === 'stash') { runGit(['stash', 'push', '-m', str(pr.message || 'asistan', 120)]); item.resultMessage = 'Değişiklikler zulaya alındı (stash).'; }
      else if (op === 'branch' && pr.branchName) { runGit(['checkout', '-b', str(pr.branchName, 80)]); item.resultMessage = 'Yeni dal oluşturuldu: ' + pr.branchName; }
      else { const st = runGit(['status', '--short']); item.resultMessage = st ? `${st.split('\n').length} değişen dosya var.` : 'Çalışma ağacı temiz.'; }
      navPage = 'git';
    } else if (act.type === 'switch_project') {
      const proj = (preferences.projects || []).find(pj => norm(pj.name) === norm(pr.projectName) || norm(pj.name).includes(norm(pr.projectName)));
      if (!proj || !fs.existsSync(proj.folder)) throw Error('İstenen kayıtlı proje bulunamadı.');
      setProject(proj.folder);
      preferences.folder = proj.folder;
      savePreferences();
      item.resultMessage = `Projeye geçildi: ${proj.name}`;
    } else if (act.type === 'remove_project') {
      const list = Array.isArray(preferences.projects) ? preferences.projects : [];
      const q = norm(pr.projectName || item.title);
      const proj = list.find(pj => norm(pj.name) === q) || list.find(pj => q && (norm(pj.name).includes(q) || q.includes(norm(pj.name))));
      if (!proj) throw Error('Çalışma alanında kaldırılacak proje bulunamadı.');
      preferences.projects = list.filter(pj => pj.id !== proj.id);
      if (preferences.folder === proj.folder) {
        const next = preferences.projects.find(pj => fs.existsSync(pj.folder));
        if (next) { setProject(next.folder); preferences.folder = next.folder; }
      }
      savePreferences();
      navPage = 'projects';
      item.resultMessage = `"${proj.name}" projesini çalışma alanından kaldırdım.`;
    } else if (act.type === 'add_project') {
      const folderPath = str(pr.folder || '', 600);
      if (folderPath && !pr.openOnly && fs.existsSync(folderPath)) {
        const list = Array.isArray(preferences.projects) ? preferences.projects : [];
        const pName = str(pr.name || path.basename(folderPath), 80);
        const rec = { id: randomUUID(), name: pName, folder: folderPath, description: str(pr.description || '', 500), operations: [] };
        preferences.projects = [...list, rec];
        savePreferences();
        navPage = 'projects';
        item.resultMessage = `"${pName}" projesini çalışma alanına ekledim.`;
      } else {
        navPage = 'projects';
        uiEffect = {
          type: 'fillUi',
          page: 'projects',
          openAction: 'projectEdit',
          openTrigger: 'Proje ekle',
          fields: [
            ...(pr.name ? [{ field: 'name', value: str(pr.name, 80) }] : []),
            ...(pr.description ? [{ field: 'description', value: str(pr.description, 500) }] : [])
          ],
          submit: false
        };
        item.resultMessage = pr.name
          ? `Proje ekle penceresini açtım ve adını "${pr.name}" olarak doldurdum. Şu an ekranda açık görebilirsin.`
          : 'Proje ekle penceresini açtım. Şu an ekranda açık görebilirsin.';
      }
    } else if (act.type === 'rename_session') {
      const newName = str(pr.newName || pr.title || '', 80);
      if (!newName) throw Error('Yeni sohbet adı belirtilmedi.');
      const tq = norm(pr.titleQuery || '');
      const ncList = Array.isArray(s.normalChats) ? s.normalChats : [];
      let hitNc = tq ? ncList.find(c => norm(c.title) === tq || norm(c.title).includes(tq)) : ncList[0];
      if (hitNc) {
        hitNc.title = newName;
        hitNc.updated = Date.now();
        navPage = 'chat';
        uiEffect = { type: 'openNormalChat', id: hitNc.id };
        item.resultMessage = `Sohbetin adını "${newName}" olarak güncelledim.`;
      } else {
        const sessList = Array.isArray(s.sessions) ? s.sessions : [];
        const hitSess = (tq ? sessList.find(x => norm(x.name).includes(tq)) : sessList[0]) || null;
        if (!hitSess) throw Error('Yeniden adlandırılacak sohbet oturumu bulunamadı.');
        hitSess.name = newName;
        navPage = 'chat';
        item.resultMessage = `Oturumun adını "${newName}" olarak güncelledim.`;
      }
    } else if (act.type === 'fill_ui') {
      if (pr.page) navPage = String(pr.page).trim();
      const fields = Array.isArray(pr.fields) ? pr.fields.slice(0, 12).map(f => ({
        field: str(f?.field || f?.name || f?.label || '', 80),
        value: str(f?.value ?? '', 2000),
        kind: str(f?.kind || '', 24)
      })).filter(f => f.field) : [];
      uiEffect = {
        type: 'fillUi',
        page: navPage,
        tab: str(pr.tab || '', 60),
        openAction: str(pr.openAction || '', 60),
        openTrigger: str(pr.openTrigger || '', 80),
        openCardQuery: str(pr.openCardQuery || '', 100),
        fields,
        submit: Boolean(pr.submit),
        submitLabel: str(pr.submitLabel || '', 60)
      };
      const fieldSummary = fields.map(f => `${f.field}="${f.value.slice(0, 40)}"`).join(', ');
      item.resultMessage = pr.submit
        ? `Form alanlarını doldurup kaydettim${fieldSummary ? ` (${fieldSummary})` : ''}.`
        : `${pr.openTrigger ? `"${pr.openTrigger}" penceresini açtım` : 'Formu hazırladım'}${fieldSummary ? ` ve ${fieldSummary} bilgisini girdim` : ''}. Şu an ekranda açık, görebilirsin.`;
    } else if (act.type === 'close_modal') {
      uiEffect = { type: 'closeModal' };
      item.resultMessage = 'Açık pencereyi kapattım.';
    } else if (act.type === 'add_note') {
      s.notebook = Array.isArray(s.notebook) ? s.notebook : [];
      const note = { id: randomUUID(), title: str(pr.title || item.title, 120), body: str(pr.body || item.detail || item.title, 20000), updated: Date.now(), created: Date.now() };
      s.notebook.unshift(note);
      item.resultMessage = 'Not defterine kaydedildi: ' + note.title;
    } else if (act.type === 'add_memory') {
      if (!memory.read(root()).active) memory.action(root(), 'init', {});
      memory.action(root(), 'add', { title: str(pr.title || item.title, 120), body: str(pr.body || item.detail || item.title, 4000), type: ['Karar', 'Ders', 'Bilgi'].includes(pr.type) ? pr.type : 'Bilgi', tags: ['asistan'] });
      refreshFootprints(root());
      item.resultMessage = 'Proje hafızasına kaydedildi.';
    } else if (act.type === 'send_chat') {
      const msgText = str(pr.text || item.detail || item.title, 12000);
      const target = pr.targetName ? (findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || '') : '';
      if (target) {
        const tk = { id: randomUUID(), session: '', title: msgText.split('\n')[0].slice(0, 100), description: msgText, files: [], folders: [], status: 'Yapılacak', target, created: Date.now(), error: '' };
        s.tasks.push(tk);
        runTask(tk, target);
        item.resultMessage = 'Sohbete gönderildi ve başlatıldı.';
      } else {
        const nc = s.normalChats?.[0] || normalChat.create({ engine: engines[pr.engine] ? pr.engine : assistantMod.pickBestEngine(engineData, a.engine) });
        normalChat.send({ id: nc.id, text: msgText });
        item.resultMessage = 'Normal CLI sohbetine gönderildi.';
      }
      navPage = 'chat';
    } else if (act.type === 'todos_to_board') {
      const tp = todoMod.ensureTodoState(s);
      const pool = pr.includeCompleted ? tp.tasks : tp.tasks.filter(t => !t.completed);
      if (!pool.length) throw Error('To-Do List’te taşınacak aktif görev bulunamadı.');
      const mode = pr.mode === 'per_task' && pool.length > 1 ? 'per_task' : 'single';
      const now = Date.now();
      if (mode === 'per_task') {
        for (const td of pool) {
          const fmt = todoMod.formatTodosForSend([td]);
          s.tasks.push({ id: randomUUID(), session: '', title: fmt.title || td.title.slice(0, 240), description: fmt.description || td.title, files: [], folders: [], status: 'Yapılacak', target: '', created: now, error: '' });
          td.sentCount = (Number(td.sentCount) || 0) + 1;
          td.lastSentTo = 'Görev Panosu';
        }
        item.resultMessage = `To-Do List’teki ${pool.length} görev ayrı Yapılacak kartları olarak Görev Panosuna eklendi.`;
      } else {
        const fmt = todoMod.formatTodosForSend(pool);
        const title = str(pr.title || fmt.title || `To-Do Görevleri (${pool.length})`, 240);
        s.tasks.push({ id: randomUUID(), session: '', title, description: fmt.description || title, files: [], folders: [], status: 'Yapılacak', target: '', created: now, error: '' });
        for (const td of pool) { td.sentCount = (Number(td.sentCount) || 0) + 1; td.lastSentTo = 'Görev Panosu'; }
        item.resultMessage = `To-Do List’teki ${pool.length} görev tek bir yeni Yapılacak kartına taşındı: ${title}`;
      }
      navPage = 'tasks';
    } else if (act.type === 'create_normal_chat') {
      const chosenEng = engines[pr.engine] ? pr.engine : assistantMod.pickBestEngine(engineData, a.engine, pr.model);
      const nc = normalChat.create({
        engine: chosenEng,
        model: str(pr.model, 160),
        effort: str(pr.effort, 40) || 'medium',
        title: str(pr.title, 80) || ''
      });
      const msgText = str(pr.text || item.detail || '', 16000);
      if (msgText) {
        normalChat.send({ id: nc.id, text: msgText });
      }
      navPage = 'chat';
      uiEffect = { type: 'openNormalChat', id: nc.id };
      item.resultMessage = `Yeni Normal CLI sohbeti açıldı (${engines[chosenEng]?.name || chosenEng}${nc.model ? ' · ' + nc.model : ''}${nc.effort ? ' · ' + nc.effort : ''})${msgText ? ' ve görev gönderildi.' : '.'}`;
    } else if (act.type === 'delete_note') {
      s.notebook = Array.isArray(s.notebook) ? s.notebook : [];
      const nq = norm(pr.titleQuery || item.title);
      const hit = s.notebook.find(n => norm(n.title) === nq) || s.notebook.find(n => nq && (norm(n.title).includes(nq) || nq.includes(norm(n.title))));
      if (!hit) throw Error('Silinecek not bulunamadı.');
      s.notebook = s.notebook.filter(n => n.id !== hit.id);
      item.resultMessage = `"${hit.title}" notu silindi.`;
    } else if (act.type === 'open_notebook') {
      uiEffect = { type: 'openNotebook' };
      item.resultMessage = 'Not defteri açıldı.';
    } else if (act.type === 'open_memory') {
      uiEffect = { type: 'openMemory' };
      item.resultMessage = 'Proje hafızası açıldı.';
    } else if (act.type === 'office_control') {
      if (pr.addFloorName) {
        s.floors = Array.isArray(s.floors) ? s.floors : ['Stüdyo'];
        s.floors.push(str(pr.addFloorName, 40));
      }
      navPage = 'office';
      uiEffect = {
        type: 'officeControl',
        viewMode: ['iso', 'top', 'fps'].includes(pr.viewMode) ? pr.viewMode : '',
        floor: Number.isFinite(Number(pr.floor)) ? Number(pr.floor) : 0,
        weather: ['clear', 'rain'].includes(pr.weather) ? pr.weather : ''
      };
      item.resultMessage = pr.addFloorName
        ? `Ofise yeni kat eklendi: ${pr.addFloorName}`
        : `Ofis görünümü güncellendi${pr.viewMode ? ' (' + pr.viewMode.toUpperCase() + ')' : ''}.`;
    } else if (act.type === 'open_file') {
      const q = norm(pr.pathQuery || item.title);
      let rel = String(pr.pathQuery || '').trim().replace(/\\/g, '/');
      try {
        const entries = fs.readdirSync(root());
        const exact = entries.find(e => norm(e) === q) || entries.find(e => norm(e).includes(q));
        if (exact) rel = exact;
      } catch { }
      navPage = 'files';
      uiEffect = { type: 'openFile', rel };
      item.resultMessage = `Dosya açılıyor: ${rel || 'Dosyalar'}`;
    } else if (act.type === 'run_operation') {
      const projObj = (preferences.projects || []).find(pj => pj.folder === root());
      const ops = projObj?.operations || [];
      const hit = findOperation(ops, pr.nameQuery || pr.command || item.title);
      if (!hit) throw Error('Bu projede eşleşen kayıtlı bir işlem bulunamadı.');
      const opKind = ['stop', 'restart'].includes(pr.op) ? pr.op : 'start';
      const tid = 'op-' + hit.id;
      if (opKind === 'stop' || opKind === 'restart') {
        const cur = terminals.get(tid);
        if (cur && !cur.closed) { try { cur.p.kill(); await cur.finished; } catch { } cur.closed = true; }
      }
      let term = terminals.get(tid) || null;
      if (opKind === 'start' || opKind === 'restart') {
        term = makeTerminal(tid, 'İşlem · ' + hit.name, hit.command || '', { cwd: hit.cwd ? path.resolve(root(), hit.cwd) : root() });
      }
      navPage = 'operations';
      uiEffect = { type: 'expandOperation', id: hit.id };
      if ((opKind === 'start' || opKind === 'restart') && term && (pr.waitForResult || pr.readOutput)) {
        item.resultMessage = `"${hit.name}" işlemi çalışıyor, tamamlanmasını bekliyorum…`;
        changed();
        const waitRes = await waitForTerminalResult(term, { timeoutMs: 55000 });
        const spoken = assistantMod.summarizeCommandOutput(hit.name, waitRes);
        item.commandSummary = spoken;
        item.commandOutput = String(waitRes.output || '').slice(-1500);
        item.resultMessage = spoken;
      } else {
        item.resultMessage = `"${hit.name}" işlemini ${opKind === 'stop' ? 'durdurdum' : opKind === 'restart' ? 'yeniden başlattım' : 'başlattım'}.`;
      }
    } else if (act.type === 'read_operation_output') {
      const projObj = (preferences.projects || []).find(pj => pj.folder === root());
      const ops = projObj?.operations || [];
      const hit = findOperation(ops, pr.nameQuery || item.title);
      if (!hit) throw Error('Çıktısı okunacak kayıtlı işlem bulunamadı.');
      const term = terminals.get('op-' + hit.id);
      if (!term) throw Error(`"${hit.name}" işlemi henüz çalıştırılmamış.`);
      const cleanOut = stripVTControlCharacters(term.output || '');
      const spoken = assistantMod.summarizeCommandOutput(hit.name, {
        completed: Boolean(term.closed),
        stillRunning: !term.closed,
        exitCode: term.closed ? (term.exitCode ?? 0) : null,
        output: cleanOut
      });
      navPage = 'operations';
      uiEffect = { type: 'expandOperation', id: hit.id };
      item.commandSummary = spoken;
      item.commandOutput = cleanOut.slice(-1500);
      item.resultMessage = spoken;
    } else if (act.type === 'approve_decision') {
      const nq = norm(pr.titleQuery || '');
      const pending = (s.decisions || []).filter(d => d.status === 'Onay bekliyor');
      const hit = (nq ? pending.find(d => norm(d.title).includes(nq)) : null) || pending[0];
      if (!hit) throw Error('Onay bekleyen karar/plan bulunamadı.');
      office.planReview(hit.id, 'approve');
      navPage = 'decisions';
      item.resultMessage = `Karar/plan onaylandı: ${hit.title}`;
    } else if (act.type === 'answer_decision') {
      const nq = norm(pr.titleQuery || '');
      const pending = (s.decisions || []).filter(d => d.status === 'Yanıt bekleniyor');
      const hit = (nq ? pending.find(d => norm(d.title).includes(nq)) : null) || pending[0];
      if (!hit) throw Error('Yanıt bekleyen karar sorusu bulunamadı.');
      const ans = str(pr.answer || item.detail || item.title, 4000);
      office.answer(hit.id, ans);
      navPage = 'decisions';
      item.resultMessage = `Karar yanıtlandı: ${hit.title}`;
    } else if (act.type === 'refresh_quotas') {
      navPage = 'motors';
      uiEffect = { type: 'refreshQuotas' };
      item.resultMessage = 'Araçlar sayfasını açtım ve motor kotalarını yeniledim.';
    } else if (act.type === 'replay_splash') {
      navPage = 'about';
      uiEffect = { type: 'replaySplash' };
      item.resultMessage = 'Hakkında sayfasına geçtim ve açılış animasyonunu başlattım.';
    } else if (act.type === 'click_ui') {
      if (pr.page) navPage = String(pr.page).trim();
      uiEffect = {
        type: 'clickUi',
        page: navPage,
        label: str(pr.label || item.title, 120),
        action: str(pr.action || '', 60),
        id: str(pr.id || '', 80),
        cardQuery: str(pr.cardQuery || '', 120)
      };
      item.resultMessage = `"${pr.label || pr.action || item.title}" butonuna tıkladım.`;
    } else if (act.type === 'navigate') {
      navPage = assistantMod.normalizePageKey(pr.page || pr.target || item.title) || String(pr.page || '').trim();
      const pageNames = { office: 'Ofis', agents: 'Takımlar ve Ajanlar', chat: 'Sohbetler', assistant: 'Akıllı Asistan', tasks: 'Görev Panosu', todo: 'To-Do List', reports: 'Raporlar', decisions: 'Kararlar', files: 'Dosyalar', git: 'Kaynak Kontrolü', terminal: 'Terminal', operations: 'İşlemler', motors: 'Araçlar', about: 'Hakkında', projects: 'Çalışma Alanı' };
      item.resultMessage = `${pageNames[navPage] || navPage || 'İlgili'} sayfasını açtım.`;
    } else if (act.type === 'complete_todo') {
      const tp = todoMod.ensureTodoState(s);
      const nq = norm(pr.titleQuery || item.title);
      const hit = tp.tasks.find(t => norm(t.title) === nq) || tp.tasks.find(t => nq && (norm(t.title).includes(nq) || nq.includes(norm(t.title))));
      if (!hit) throw Error('To-Do List içinde tamamlanacak madde bulunamadı.');
      hit.completed = pr.completed === false ? false : true;
      navPage = 'todo';
      item.resultMessage = hit.completed ? `"${hit.title}" To-Do List’te tamamlandı.` : `"${hit.title}" tekrar aktif yapıldı.`;
    } else if (act.type === 'delete_todo') {
      const tp = todoMod.ensureTodoState(s);
      const nq = norm(pr.titleQuery || item.title);
      const hit = tp.tasks.find(t => norm(t.title) === nq) || tp.tasks.find(t => nq && (norm(t.title).includes(nq) || nq.includes(norm(t.title))));
      if (!hit) throw Error('To-Do List içinde silinecek madde bulunamadı.');
      tp.tasks = tp.tasks.filter(t => t.id !== hit.id);
      navPage = 'todo';
      item.resultMessage = `"${hit.title}" To-Do List’ten silindi.`;
    } else if (act.type === 'clear_completed_todos') {
      const tp = todoMod.ensureTodoState(s);
      const before = tp.tasks.length;
      tp.tasks = tp.tasks.filter(t => !t.completed);
      navPage = 'todo';
      item.resultMessage = `To-Do List’ten ${before - tp.tasks.length} tamamlanan madde temizlendi.`;
    } else if (act.type === 'sleep_assistant') {
      uiEffect = { type: 'sleepAssistant' };
      item.resultMessage = 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.';
    } else if (act.type === 'ext_clock') {
      const nowDt = new Date();
      const hhmm = nowDt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      const dayStr = nowDt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
      item.resultMessage = `Saat ${hhmm}, bugün ${dayStr}.`;
    } else if (['ext_open_website', 'ext_web_search', 'ext_youtube', 'ext_open_app', 'ext_desktop_folder', 'ext_create_doc', 'ext_lock_screen'].includes(act.type)) {
      const perm = assistantMod.checkExternalPermission(a.externalControl, act.type, pr);
      if (!perm.allowed) {
        item.resultMessage = perm.reason;
      } else if (act.type === 'ext_open_website') {
        await shell.openExternal(perm.resolvedUrl);
        item.resultMessage = `${perm.resolvedName || 'Web sitesi'} tarayıcıda açıldı.`;
      } else if (act.type === 'ext_web_search') {
        const q = str(pr.query || item.title, 240);
        if (!q) throw Error('Aranacak bir ifade belirtilmedi.');
        await shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q));
        item.resultMessage = `"${q}" için Google araması açıldı.`;
      } else if (act.type === 'ext_youtube') {
        const q = str(pr.query || item.title, 240);
        const url = q ? ('https://www.youtube.com/results?search_query=' + encodeURIComponent(q)) : 'https://www.youtube.com';
        await shell.openExternal(url);
        item.resultMessage = q ? `YouTube’da "${q}" araması açıldı.` : 'YouTube açıldı.';
      } else if (act.type === 'ext_open_app') {
        const appQ = str(pr.appQuery || item.title, 120);
        const resolvedApp = assistantMod.resolveExternalApp(a.externalControl, appQ);
        if (!resolvedApp) {
          item.resultMessage = `"${appQ}" uygulaması kayıtlı uygulamalar listesinde bulunamadı. İstersen Akıllı Asistan ayarlarındaki Program Dışı bölümünden özel uygulama olarak ekleyebilirsin.`;
        } else if (resolvedApp.kind === 'url' || resolvedApp.kind === 'uri') {
          await shell.openExternal(resolvedApp.target);
          item.resultMessage = `${resolvedApp.name} açıldı.`;
        } else {
          if (fs.existsSync(resolvedApp.target)) {
            await shell.openPath(resolvedApp.target);
          } else {
            const { spawn } = require('node:child_process');
            const child = spawn(resolvedApp.target, [], { detached: true, stdio: 'ignore', shell: false });
            child.unref();
          }
          item.resultMessage = `${resolvedApp.name} açıldı.`;
        }
      } else if (act.type === 'ext_desktop_folder') {
        const rawName = str(pr.name || item.title, 80).replace(/[<>:"/\\|?*]+/g, '').trim() || 'Yeni Klasör';
        let desktopDir = '';
        try { desktopDir = app.getPath('desktop'); } catch { }
        if (!desktopDir || !fs.existsSync(desktopDir)) {
          const homeDir = process.env.USERPROFILE || require('node:os').homedir();
          desktopDir = [
            path.join(homeDir, 'OneDrive', 'Masaüstü'),
            path.join(homeDir, 'OneDrive', 'Desktop'),
            path.join(homeDir, 'Desktop'),
            path.join(homeDir, 'Masaüstü')
          ].find(d => fs.existsSync(d)) || homeDir;
        }
        const folderPath = path.join(desktopDir, rawName);
        fs.mkdirSync(folderPath, { recursive: true });
        await shell.openPath(folderPath);
        item.resultMessage = `Masaüstünde "${rawName}" klasörünü oluşturdum ve açtım.`;
      } else if (act.type === 'ext_create_doc') {
        const topic = str(pr.topic || item.title, 100) || 'Belge';
        const safeBase = topic.replace(/[<>:"/\\|?*]+/g, '').trim().slice(0, 50) || 'Belge';
        const rawContent = str(pr.content || item.detail || `${topic} hakkında hazırlanan belge.`, 12000);
        const paragraphs = rawContent.split(/\n+/).map(x => x.trim()).filter(Boolean);
        let desktopDir = '';
        try { desktopDir = app.getPath('desktop'); } catch { }
        if (!desktopDir || !fs.existsSync(desktopDir)) desktopDir = require('node:os').homedir();
        let savedPath = '';
        try {
          const caps = await assistantMod.getVoiceCapabilities();
          if (caps.docx) {
            const docxPath = path.join(desktopDir, safeBase + '.docx');
            await assistantMod.createDocxWithWorker(docxPath, topic, paragraphs);
            savedPath = docxPath;
          }
        } catch { }
        if (!savedPath) {
          savedPath = path.join(desktopDir, safeBase + '.rtf');
          fs.writeFileSync(savedPath, assistantMod.buildRtfDocument(topic, paragraphs), 'utf8');
        }
        await shell.openPath(savedPath);
        item.resultMessage = `"${topic}" hakkında belgeyi oluşturup masaüstüne kaydettim ve açtım.`;
      } else if (act.type === 'ext_lock_screen') {
        const { execFile } = require('node:child_process');
        if (process.platform === 'win32') {
          execFile('rundll32.exe', ['user32.dll,LockWorkStation'], () => { });
        } else if (process.platform === 'darwin') {
          execFile('pmset', ['displaysleepnow'], () => { });
        }
        item.resultMessage = 'Ekranı kilitliyorum.';
      }
    } else {
      // Yalnızca açıkça To-Do List'e ekleme (checklist_only) istendiğinde To-Do List'e yaz
      const tp = todoMod.ensureTodoState(s);
      const created = todoMod.normalizeTodoItem({
        title: item.title,
        detail: item.detail || '',
        category: item.category || 'Diğer',
        priority: item.priority || 'medium',
        timeframe: item.timeframe || ''
      });
      if (created) {
        tp.tasks.unshift(created);
        tp.tasks = tp.tasks.slice(0, 300);
      }
      navPage = 'todo';
      item.resultMessage = 'To-Do List’e eklendi: ' + item.title;
    }
    item.status = 'done';
  } catch (err) {
    item.status = 'error';
    item.resultMessage = String(err?.message || err);
  }
  save(); changed();
  return { navPage, uiEffect };
}

async function executeAssistantPendingPlan(s, a) {
  const plan = a.pendingPlan;
  if (!plan?.items?.length) return { summary: 'Uygulanacak madde yok.', navigatePage: '', uiEffects: [] };
  a.status = 'executing';
  changed();
  let okCount = 0, navPage = '';
  const uiEffects = [];
  for (const item of plan.items) {
    const r = await executeSingleAssistantItem(s, a, item);
    if (r.navPage && (a.watchActions !== false || item.action?.type === 'navigate')) navPage = r.navPage;
    if (r.uiEffect) uiEffects.push(r.uiEffect);
    if (item.status === 'done') okCount++;
  }
  const summary = `${okCount}/${plan.items.length} madde sırayla uygulandı.`;
  const durationMs = Math.max(100, Date.now() - Number(plan.startedAt || plan.createdAt || Date.now()));
  a.lastReply = assistantMod.buildCompletionReply(plan.items, plan.reply);
  assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { executed: true, itemsCount: okCount, durationMs });
  a.pendingPlan = null;
  a.status = 'idle';
  save(); changed();
  return { summary, navigatePage: navPage, uiEffects, durationMs };
}
function upsert(list, item) { const i = list.findIndex(x => x.id === item.id); if (i < 0) list.push(item); else list[i] = item }
app.whenReady().then(() => {
  const base = app.getPath('userData'); fs.mkdirSync(base, { recursive: true }); preferences = {}; memory.setGlobal(memory.globalRoot(base)); assistantMod.configureVoice({ userData: base });
  assistantMod.setWakeEventHandler(ev => emit('assistant-stream', { wakeEvent: ev }));
  const pref = path.join(base, 'preferences.json'); if (fs.existsSync(pref)) preferences = JSON.parse(fs.readFileSync(pref, 'utf8'));
  const scratch = path.join(base, 'Stüdyo'); fs.mkdirSync(scratch, { recursive: true }); setProject(preferences.folder && fs.existsSync(preferences.folder) ? preferences.folder : scratch);
  app.setAppUserModelId('Katman.AgentStudio');
  win = new BrowserWindow({ title: 'Katman — Ajan Ofisi', icon: path.join(__dirname, 'assets', 'katman.png'), width: 1530, height: 940, minWidth: 920, minHeight: 640, show: false, backgroundColor: '#0d100e', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  let shown = false;
  const revealWindow = () => { if (shown || !win || win.isDestroyed()) return; shown = true; win.show() };
  win.once('ready-to-show', revealWindow);
  setTimeout(revealWindow, 1500);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media' || permission === 'microphone' || permission === 'clipboard-read' || permission === 'clipboard-sanitized-write');
  });
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => {
    return permission === 'media' || permission === 'microphone';
  });
  ipcMain.handle('office', async (e, op, p) => { if (e.senderFrame !== win.webContents.mainFrame) throw Error('Geçersiz pencere.'); return action(op, p) });
  win.loadFile(path.join(__dirname, 'ui/index.html'));
  win.on('focus', () => { if (Date.now() - lastScan > 15 * 60 * 1000) void refresh(true) });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide() } });
  tray = new Tray(path.join(__dirname, 'assets', 'katman.ico'));
  tray.setToolTip('Katman — Ajan Ofisi');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Katman’ı aç', click: showWindow }, { type: 'separator' }, { label: 'Katman’dan çık', click: () => app.quit() }]));
  tray.on('click', showWindow); tray.on('double-click', showWindow);
  void refresh();
  // Yalnizca yerel ses motoru seciliyse Faster-Whisper/EMA modellerini arka planda isit (Saf Gemini modunda Python acilmaz!)
  setTimeout(() => {
    try {
      const a = office?.s ? assistantMod.ensureAssistantState(office.s) : null;
      if (a?.ttsEngine === 'ema') void assistantMod.warmupEma();
      if (a?.voiceEngine === 'gemini') return;
      void assistantMod.warmupWhisper(a?.whisperModel || 'base');
    } catch { }
  }, 1500);
  updateTimer = setInterval(() => void refresh(), 60 * 60 * 1000);
});
app.on('before-quit', e => {
  if (!quitting && (office?.runs.size || normalChat?.isBusy()) && dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Çıkışı iptal et', 'Görevleri durdur ve çık'], defaultId: 0, cancelId: 0, message: 'Katman’dan çıkmak çalışan ajan görevlerini ve aktif CLI sohbetlerini durdurur.' }) === 0) { e.preventDefault(); return }
  quitting = true; clearInterval(updateTimer); autoCompactor?.stop(); tray?.destroy(); for (const r of office?.runs.values() || []) r.ctl.abort(); normalChat?.abortAll(); stopHandshakes(); closeAssistantSession(); assistantMod.stopVoiceWorker(); endTerminal(); save()
});
app.on('window-all-closed', () => app.quit());


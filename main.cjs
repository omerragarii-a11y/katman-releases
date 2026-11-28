const { app, BrowserWindow, ipcMain, dialog, Notification, shell, Menu, clipboard, nativeImage, Tray, screen } = require('electron');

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

function normalizeUiZoom(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return 100;
  const n = Number(value);
  if (!Number.isFinite(n)) return 100;
  return Math.max(80, Math.min(150, Math.round(n)));
}

module.exports = { planBulkTaskDelete, normalizeUiZoom };
if (!app || typeof app.whenReady !== 'function') return;

const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { randomUUID } = require('node:crypto');
const { Office, fresh, palette, buildSoloHandoffPackage } = require('./office.cjs');
const { beginTaskTiming, endTaskTiming, settleTaskTimingsOnLoad } = require('./task-timing.cjs');
const { engines, FALLBACK_MODELS, inspect, scanCapabilities, config: engineDiskConfig, clearConfigCache, claudeQuota, codexQuota, geminiQuota, call, resolveTool, observedQuota, execute, stopHandshakes, activityKind: engineActivityKind, computeSmartLeanDisabled, cleanupStaleMcpFiles } = require('./engine.cjs');
const { SessionPool } = require('./session-pool.cjs');
const { KatmanMcpBridge } = require('./katman-mcp-bridge.cjs');
const { DEFAULT_RUNTIME_FILE: KANBAN_MCP_RUNTIME_FILE } = require('./katman-kanban-mcp.cjs');
const { CuaPermissionGate } = require('./skill-ops.cjs');
const { RoutineManager } = require('./routines.cjs');
const { BoardAutopilot } = require('./board-autopilot.cjs');
const { BrowserManager } = require('./browser-manager.cjs');
const accountProfiles = require('./account-profiles.cjs');
const { workflowHints } = require('./workflow-hints.cjs');
const { NormalChatManager, normalizeNormalChats } = require('./normal-chat.cjs');
const { CouncilManager, normalizeCouncils } = require('./council.cjs');
const { settleStaleTodos } = require('./continuity.cjs');
const { WorkspaceGuard } = require('./workspace-guard.cjs');
const { planQuotaWait, restoreQuotaWait, mergeQuotaWindows, createQuotaTracker, TRACKED_QUOTA_ENGINES } = require('./quota.cjs');
const notify = require('./notify.cjs');
const { createPerfMonitor } = require('./perf-monitor.cjs');
const { openStore, updateProjectDocument, projectKey } = require('./office-store.cjs');
let store = null;
const perf = createPerfMonitor();
if (process.env.KATMAN_PROFILE) app.setPath('userData', path.resolve(process.env.KATMAN_PROFILE));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
let win, tray, quitting = false, updateTimer, office, normalChat, council, workspaceGuard, autoCompactor, sessionPool, mcpBridge, cuaGate = new CuaPermissionGate(), routineManager, boardAutopilot, browserManager, engineData = {}, scan, saveTimer, sendTimer, documentFile, preferences, lastScan = 0, activeUiSessionKey = '';
const terminals = new Map();
function showWindow() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus() }
if (!app.requestSingleInstanceLock()) { app.exit(0); return }
app.on('second-instance', () => { showWindow() });
const memory = require('./memory.cjs'), memoryTools = require('./memory-tools.cjs'), gardener = require('./gardener.cjs'), termDir = require('./term-dir.cjs'), kanbanTransfer = require('./kanban-transfer.cjs'), projectStats = require('./project-stats.cjs'), assistantMod = require('./assistant.cjs'), todoMod = require('./todo-planner.cjs'), { computeScopedTurnChanges } = require('./session-changes.cjs'), appUpdater = require('./app-updater.cjs'), { AutoCompactManager, MIN_TIME_COMPACT_TOKENS } = require('./auto-compact.cjs'), compactionCheckpoint = require('./compaction-checkpoint.cjs');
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
let lastFootprintAt = 0, lastFootprintDir = '';
const FOOTPRINT_CACHE_MS = 45 * 1000;
function refreshFootprints(dir = root(), force = false) {
  if (!dir) return;
  const now = Date.now();
  if (!force && lastFootprintDir === dir && now - lastFootprintAt < FOOTPRINT_CACHE_MS) return;
  if (force) clearConfigCache();
  lastFootprintDir = dir;
  lastFootprintAt = now;
  for (const k of Object.keys(engines)) {
    try {
      const disk = engineDiskConfig(k, dir, { force });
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
function executeWithPool(agent, prompt, workdir, signal, onActivity, files = []) {
  const pooled = !!(sessionPool && agent?.sessionKey && !agent?.schema);
  const turn = perf.trackTurn({ engine: agent?.engine, model: agent?.model, pooled, kind: agent?.normalChat ? 'sohbet' : 'ajan' });
  const tracked = detail => { turn.activity(detail); return onActivity?.(detail) };
  const run = pooled
    ? sessionPool.execute(agent.sessionKey, agent, prompt, workdir, signal, tracked, files)
    : execute(agent, prompt, workdir, signal, tracked, files);
  return Promise.resolve(run).then(r => { turn.end(true); return r }, e => { turn.end(false); throw e });
}
function prewarmNormalChat(chat) {
  if (chat?.id) activeUiSessionKey = 'normal:' + chat.id;
  if (!sessionPool || !chat?.id || !office?.s) return null;
  if (normalChat?.isRunning?.(chat.id)) return null;
  const workdir = normalChat?.workdir?.(chat) || chat.worktree?.path || office.s.project || '';
  if (!workdir) return null;
  const memState = memory.read(office.s.project);
  const memGuide = memState.active ? memory.guidance(office.s.project) : '';
  const memPrompt = memState.active ? memory.prompt : '';
  const hints = workflowHints({ engine: chat.engine, progress: true, extra: [memGuide, memPrompt] });
  return sessionPool.prepare('normal:' + chat.id, {
    engine: chat.engine,
    model: chat.model || '',
    effort: chat.effort || '',
    fast: chat.fast || '',
    webMode: chat.webMode || 'default',
    access: chat.cliMode || 'write',
    write: (chat.cliMode || 'write') !== 'read',
    resumeId: chat.nativeSessionId || undefined,
    normalChat: true,
    systemHint: hints.system,
    disabled: Array.isArray(chat.disabled) ? [...new Set(chat.disabled.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 300)))] : []
  }, workdir);
}
function prewarmTarget(target, session = '') {
  if (target) activeUiSessionKey = 'channel:' + target + ':' + (session || '');
  if (!sessionPool || !office?.s || !target) return null;
  const s = office.s;
  const team = (s.teams || []).find(t => t.id === target) || null;
  const agent = team
    ? (s.agents || []).find(a => a.id === team.lead && a.enabled)
    : (s.agents || []).find(a => a.id === target && a.enabled);
  if (!agent || office.busy?.has?.(agent.id)) return null;
  const curSess = (s.sessions || []).find(v => v.id === (session || '') && v.target === target);
  const workdir = curSess?.worktree?.path || s.project || '';
  if (!workdir) return null;
  const memState = memory.read(s.project);
  const memGuide = memState.active ? memory.guidance(s.project) : '';
  const hints = workflowHints({ engine: agent.engine, extra: [memGuide] });
  const key = 'agent:' + target + ':' + (session || '') + ':' + agent.id;
  return sessionPool.prepare(key, {
    ...agent,
    memoryMcp: s.memoryMcp || [],
    systemHint: hints.system
  }, workdir);
}
function prewarmTeamMembers(run) {
  if (!sessionPool || !office?.s || !run?.jobs?.length) return;
  const s = office.s;
  const curSess = (s.sessions || []).find(v => v.id === (run.task?.session || '') && v.target === run.target);
  const workdir = curSess?.worktree?.path || s.project || '';
  if (!workdir) return;
  const seen = new Set();
  for (const job of run.jobs) {
    if (!job?.agent || seen.has(job.agent)) continue;
    seen.add(job.agent);
    const ag = run.byId?.get(job.agent);
    if (!ag || office.busy?.has?.(ag.id)) continue;
    const key = 'agent:' + run.target + ':' + (run.task?.session || '') + ':' + ag.id;
    // Planlanan ekip üyeleri için yerel ön hazırlık (binary + envanter); en fazla ilk 2 üye için sıcak süreç aç.
    // QA işleri schema turudur: oturum anahtarı ve ekip MCP'si almaz, sıcak süreç boşa açılmasın.
    const isQa = office.roleKind?.(ag) === 'qa';
    const canPersist = !isQa && seen.size <= 2 && (ag.engine === 'claude' || ag.engine === 'codex');
    const katmanMcp = !isQa && run.mcpForAgent ? run.mcpForAgent(ag.id) : null;
    sessionPool.prepare(key, { ...ag, memoryMcp: s.memoryMcp || [], ...(katmanMcp ? { katmanMcp } : {}) }, workdir, { persistent: canPersist });
  }
}
const root = () => office.s.project;
let appUpdateCache = { at: 0, value: { available: false, currentVersion: '' } };
const updateRepository = require('./package.json').updateRepository || '';
let remoteAppUpdate = null;
let remoteUpdateCheck = null;
let downloadingAppUpdate = false;
function checkRemoteAppUpdate() {
  if (!updateRepository) return;
  remoteUpdateCheck ??= appUpdater.checkGitHubUpdate(updateRepository, app.getVersion()).then(update => {
    remoteAppUpdate = update;
    appUpdateCache.at = 0;
    sendState();
  }).catch(error => console.warn('Katman GitHub güncelleme kontrolü:', error.message)).finally(() => { remoteUpdateCheck = null; });
  return remoteUpdateCheck;
}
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
  const local = appUpdater.detectAppUpdate({ currentVersion: app.getVersion(), currentBuildTime: buildTime, searchDirs: dirs });
  const val = remoteAppUpdate && (!local.available || appUpdater.compareVer(remoteAppUpdate.version, local.version) >= 0) ? remoteAppUpdate : local;
  appUpdateCache = { at: now, value: val };
  return val;
}
const assistantApiHints = () => {
  const keys = preferences?.assistantApiKeys || {};
  return Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, assistantMod.maskKey(v)]));
};
const cuaSnapshot = () => {
  if (!cuaGate) return { approvedDomains: {}, auditLog: [] };
  const approvedDomains = Object.fromEntries([...cuaGate.approvedDomains.entries()].map(([k, set]) => [k, [...set].sort()]));
  return { approvedDomains, auditLog: cuaGate.auditLog.slice(-60).reverse() };
};
const snapshot = () => ({ ...office.s, browser: browserManager ? browserManager.snapshot() : (office.s.browser || null), uiZoom: normalizeUiZoom(preferences?.uiZoom), todoPlanner: todoMod.ensureTodoState(office.s), appVersion: app.getVersion(), appUpdate: getAppUpdate(false), assistantApiHints: assistantApiHints(), assistantApiModels: preferences?.assistantApiModels || {}, gardenRunning: gardenJob.running && gardenJob.project === root(), gardenReady: Boolean(gardenJob.result && gardenJob.project === root()), normalChats: office.s.normalChats || [], normalChatRunning: normalChat ? [...normalChat.runs.keys()] : [], councils: office.s.councils || [], councilRunning: council ? [...council.runs.keys()] : [], normalChatDefaults: preferences.normalChatDefaults || null, compactionCheckpoint: compactionCheckpoint.normalizeSettings(preferences?.compactionCheckpoint), accountProfiles: accountProfiles.validateConfigState(preferences?.accountProfiles), routines: office.s.routines || [], teamUndoSnapshots: office.s.teamUndoSnapshots || {}, cuaState: cuaSnapshot(), workspaceRuns: workspaceGuard ? workspaceGuard.snapshot().runs : [], sessionWarmth: sessionPool ? sessionPool.snapshot() : {}, perf: perf.summary(), fallbackModels: FALLBACK_MODELS, projects: preferences.projects, busy: Object.fromEntries(office.busy), running: [...office.runs.keys()], engines: Object.fromEntries(Object.entries(engineData).map(([id, e]) => [id, { ...e, quota: { ...e.quota, ...observedQuota(id) } }])), scanning: !!scan, terminals: [...terminals.values()].map(({ id, label, cwd, closed, startedAt, exitCode, engine, model, effort, profile, working, workSince, activity }) => ({ id, label, cwd, closed, startedAt, exitCode, engine, model, effort, profile, working: !!working, workSince: workSince || 0, activity: activity || '' })) });
const emit = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data) };
function savePreferences() {
  const file = path.join(app.getPath('userData'), 'preferences.json'), tmp = file + '.' + randomUUID();
  try { fs.writeFileSync(tmp, JSON.stringify(preferences), { flag: 'wx' }); fs.renameSync(tmp, file) }
  finally { fs.rmSync(tmp, { force: true }) }
}
function shared() { return preferences.sharedProfiles ||= { agents: [], teams: [], roles: [] } }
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
    try { updateProjectDocument(app.getPath('userData'), project.folder, saved => removeAgentFromTeams(saved, agentId, library)) }
    catch (err) { console.warn('Diğer proje takımları güncellenemedi:', err.message) }
  }
}
function removeAgentFromTeams(saved, agentId, library) {
  if (!Array.isArray(saved.teams) || !saved.teams.length) return false;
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
  if (dirty) saved.teams = nextTeams;
  return dirty;
}
function shareRole(s, id) {
  const role = s.roles.find(r => r.id === id); if (role) upsert(shared().roles, role);
}
function save({ skipSearch = false } = {}) {
  clearTimeout(saveTimer); saveTimer = null; if (!office) return;
  const { agents, teams, roles, ...rest } = office.s, library = shared();
  const local = { ...rest, agents: agents.filter(a => a.scope !== 'global'), teams: teams.filter(t => t.scope !== 'global'), roles: roles.filter(r => !library.roles.some(g => g.id === r.id)) };
  try { store.save(local, { skipSearch }); if (!skipSearch) store.backup(local) }
  catch (err) {
    // Depo yazılamadıysa veri kaybetmemek için acil JSON kopyası bırak.
    console.error('Ofis durumu kaydedilemedi:', err.message);
    try { const tmp = documentFile + '.emergency.tmp'; fs.writeFileSync(tmp, JSON.stringify(local)); fs.renameSync(tmp, documentFile + '.emergency') } catch { }
  }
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
    questionMinutes: integer(value.questionMinutes, 0, 240, 10), cost: Number(value.cost) > 0 && Number(value.cost) <= 1000 ? Number(value.cost) : null,
    hybridCollab: value.hybridCollab === true
  };
}
function sendState() { if (!sendTimer) sendTimer = setTimeout(() => { sendTimer = null; emit('state', snapshot()); notifyNew() }, 100) }
function changed() { if (!saveTimer) saveTimer = setTimeout(save, 350); sendState() }
// Canlı akış (metin parçası, adım, araç olayı): tam durum ve disk yazımı yerine küçük yama.
// Disk kaydı en geç LIVE_SAVE_MS içinde FTS5 indeksini kilitlemeden yapılır; tur bitince changed() tam kaydeder.
const LIVE_EMIT_MS = 120, LIVE_SAVE_MS = 15000;
let liveTimer = null, liveSaveTimer = null;
function livePatch() {
  const s = office.s, runningChats = normalChat ? normalChat.runs : new Map(), runningCouncils = council ? council.runs : new Map();
  return {
    project: s.project, live: s.live, busy: Object.fromEntries(office.busy), running: [...office.runs.keys()],
    tasks: s.tasks.filter(t => office.runs.has(t.id)), feed: s.feed.slice(-40),
    normalChats: (s.normalChats || []).filter(c => runningChats.has(c.id)).map(c => ({ ...c, messages: (c.messages || []).slice(-3) })),
    normalChatRunning: [...runningChats.keys()],
    councils: (s.councils || []).filter(c => runningCouncils.has(c.id)), councilRunning: [...runningCouncils.keys()],
    sessionWarmth: sessionPool ? sessionPool.snapshot() : {}, perf: perf.summary()
  };
}
function liveChanged() {
  if (!liveSaveTimer) { liveSaveTimer = setTimeout(() => { liveSaveTimer = null; if (!saveTimer) save({ skipSearch: true }) }, LIVE_SAVE_MS); liveSaveTimer.unref?.() }
  if (liveTimer || sendTimer) return;
  liveTimer = setTimeout(() => { liveTimer = null; if (!sendTimer && office) emit('live', livePatch()) }, LIVE_EMIT_MS);
}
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
  const nextStore = openStore(base, folder, { log: m => console.warn('[depo]', m) }), loaded = nextStore.load(); let s;
  if (loaded) { s = loaded; for (const task of s.tasks) if (['Yapılıyor', 'Kontrol'].includes(task.status) && task.active) { task.status = 'Beklemede'; task.active = false; task.interrupted = true; task.error = 'Yarım kaldı: uygulama kapandı.' } settleTaskTimingsOnLoad(s.tasks); for (const task of s.tasks) if (task.todos?.items?.length && task.todos.owner !== 'leader' && (task.status === 'Bitti' || task.error)) task.todos = settleStaleTodos(task.todos, { steps: (s.feed || []).filter(e => e.task === task.id), verification: task.verification, reportText: (s.reports || []).findLast(r => r.task === task.id)?.text || '', failed: task.status !== 'Bitti', error: task.error || '' }); for (const task of s.tasks) if (task.queued) { delete task.queued; task.status = 'Beklemede'; task.error = 'Sıradayken uygulama kapandı.' } for (const task of s.tasks) if (task.quotaWait) { const kept = task.status === 'Beklemede' && restoreQuotaWait(task.quotaWait); if (kept) task.quotaWait = kept; else { delete task.quotaWait; delete task.quotaTries } } for (const d of s.decisions) if (['Yanıt bekleniyor', 'Onay bekliyor', 'Lider karar veriyor'].includes(d.status)) d.status = 'Oturum kapandı' } else {
    s = fresh(folder, { empty: true }); s.setup = !!preferences.setup;
  }
  if (office) { office.abortAllConsults?.(); save(); } normalChat?.abortAll(); council?.abortAll(); workspaceGuard?.clear(); autoCompactor?.stop(); sessionPool?.clear(); s.normalChats = normalizeNormalChats(s.normalChats); s.councils = normalizeCouncils(s.councils); mergeShared(s); store?.close(); store = nextStore; documentFile = path.join(base, 'office-' + projectKey(folder) + '.json');
  if (s.setup) preferences.setup = true;
  else if (preferences.setup) s.setup = true;
  sessionPool = new SessionPool({ fallbackExecute: execute, onChange: () => changed() });
  office = new Office(s, changed, executeWithPool);
  office.onLive = liveChanged;
  office.sessionPool = sessionPool;
  office.mcpTmpDir = path.join(base, 'tmp-mcp');
  if (!browserManager) {
    browserManager = new BrowserManager({
      getWin: () => win,
      getState: () => office?.s || null,
      getAttachDir: () => attachDir(),
      onSave: () => save(),
      onChanged: () => changed(),
      onEvent: snap => emit('browser', snap)
    });
  }
  void mcpBridge?.stop();
  mcpBridge = new KatmanMcpBridge({
    getState: () => office?.s || {},
    onChanged: () => changed(),
    onSave: () => save(),
    runtimeFile: KANBAN_MCP_RUNTIME_FILE,
    getBrowser: () => browserManager,
    onBrowserScreenshot: (ctx, shot, note) => {
      if (!office || !shot?.file?.path) return;
      const item = { path: shot.file.path, name: shot.file.name, size: shot.file.size, url: shot.url || '', title: shot.title || '', note: note || '', time: Date.now() };
      const sk = String(ctx?.sessionKey || '');
      if (sk.startsWith('normal:')) {
        const cid = sk.slice(7);
        const nc = (office.s.normalChats || []).find(c => c.id === cid);
        const liveRep = nc?.messages?.findLast?.(m => m.role === 'assistant' && m.running) || nc?.messages?.findLast?.(m => m.role === 'assistant');
        if (liveRep) {
          liveRep.screenshots = [...(liveRep.screenshots || []), item].slice(-8);
          liveChanged();
          save();
        }
      } else {
        const runningTask = (office.s.tasks || []).find(t => t.id === ctx?.taskId) || (office.s.tasks || []).findLast?.(t => office.runs.has(t.id));
        if (runningTask) {
          runningTask.screenshots = [...(runningTask.screenshots || []), item].slice(-8);
          liveChanged();
          save();
        }
      }
    },
    onKanbanExternalDone: ({ task, status }) => {
      try {
        const src = task?.externalRun?.label || 'Dış ajan';
        notify.send({ title: `Görev ${status}: ${src}`, body: String(task?.title || '').slice(0, 120) });
      } catch { }
      if (task?.id) boardAutopilot?.onTaskSettled(task.id);
    },
    getRunContext: ctx => office?.getHybridRunContext?.(ctx),
    onRoomPost: (ctx, entry, runInfo) => office?.handleRoomPostEvent?.(ctx, entry, runInfo),
    onDelegate: async (ctx, job) => office.dynamicDelegate(ctx.taskId, job),
    onWithdraw: async (ctx, req) => office.dynamicWithdraw(ctx.taskId, req),
    onConsultAgent: async (ctx, targetAgent, question, runInfo) => office.consultAgent(ctx, targetAgent, question, runInfo)
  });
  office.mcpBridge = mcpBridge;
  void mcpBridge.start().catch(() => {});
  routineManager?.stop();
  routineManager = new RoutineManager({
    getRoutines: () => office?.s?.routines || [],
    onChanged: () => changed(),
    onDue: r => {
      if (!r?.prompt) return;
      if (r.mode === 'normal' && normalChat) {
        const ch = normalChat.list()[0] || normalChat.create({ title: r.title });
        try { normalChat.send({ id: ch.id, text: r.prompt }); } catch {}
      } else if (r.target && office?.s) {
        const t = { id: randomUUID(), session: '', title: r.title, description: r.prompt, files: [], folders: [], status: 'Yapılacak', target: r.target, created: Date.now(), error: '' };
        office.s.tasks.push(t);
        try { runTask(t, r.target); } catch {}
      }
    }
  });
  routineManager.start();
  office.onPrewarmMembers = run => prewarmTeamMembers(run);
  council = new CouncilManager({
    getState: () => office.s,
    changed,
    runner: executeWithPool,
    memory,
    activityKind: engineActivityKind,
    getInstalled: () => { const ids = Object.entries(engineData || {}).filter(([, e]) => e?.installed).map(([k]) => k); return ids.length ? ids : null }
  });
  workspaceGuard = new WorkspaceGuard({
    onChange: () => { refreshWaitInfos(); changed() }
  });
  office.workspaceGuard = workspaceGuard;
  const diffHooks = watchLiveDiff(office);
  office.trackGit = true;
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
    try {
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
      void turnQuotaTracker.finish(task, usedEntries, {
        mode,
        onUpdate: () => { save(); changed() }
      });
    } finally {
      autoCompactor?.notifyTurnEnded();
    }
  };
  normalChat = new NormalChatManager(() => office.s, changed, executeWithPool, {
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
        if (kt) beginTaskTiming(kt, Date.now(), { resume: kt.status === 'Beklemede' });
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
          setTimeout(() => { try { refreshFootprints(root()); } catch { } }, 0);
          void turnQuotaTracker.finish(reply, [{ engine, model: reply.model || chat.model || '' }], {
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
            if (!reply.error || !chat.quotaWait) endTaskTiming(kt);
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
            boardAutopilot?.onTaskSettled(kt.id);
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
    beforeCompact: (key, sid) => sessionPool?.releaseForCompaction(key, sid),
    minTimeCompactTokens: MIN_TIME_COMPACT_TOKENS,
    getMode: () => preferences?.autoCompactMode || 'smart',
    getActiveKeys: (off, nc) => {
      const keys = new Set();
      if (activeUiSessionKey) keys.add(activeUiSessionKey);
      for (const cid of nc?.runs?.keys?.() || []) keys.add('normal:' + cid);
      // Arayüzde seçili olmasa bile çalışmakta olan bireysel ajan ve ekip görevleri aktif oturum kapsamındadır.
      for (const taskId of off?.runs?.keys?.() || []) {
        const tk = (off?.s?.tasks || []).find(t => t.id === taskId);
        if (!tk?.target) continue;
        keys.add('channel:' + tk.target + ':' + (tk.session || ''));
        const team = (off?.s?.teams || []).find(tm => tm.id === tk.target);
        const members = team ? (team.members || []) : [tk.target];
        for (const mid of members) keys.add('agent:' + tk.target + ':' + (tk.session || '') + ':' + mid);
      }
      for (const agentId of off?.busy?.keys?.() || []) {
        for (const tk of (off?.s?.tasks || []).filter(t => t.status === 'Çalışıyor' || t.status === 'Kontrol')) {
          keys.add('agent:' + tk.target + ':' + (tk.session || '') + ':' + agentId);
          keys.add('channel:' + tk.target + ':' + (tk.session || ''));
        }
      }
      return keys;
    },
    changed,
    save,
    checkpointFn: async req => {
      const project = office?.s?.project || '';
      const isLocalOnly = Boolean(req?.localOnly);
      const cp = await compactionCheckpoint.createCheckpoint({
        settings: isLocalOnly ? { normal: 'local', team: 'local' } : preferences.compactionCheckpoint,
        kind: req.kind === 'normal' ? 'normal' : 'team',
        title: req.title,
        messages: req.messages,
        todos: req.todos,
        steps: req.steps,
        files: req.files,
        error: req.error,
        verification: req.verification,
        agent: req.agent,
        cwd: req.cwd || project,
        runFn: isLocalOnly ? null : ((agent, prompt, cwd, signal) => execute(agent, prompt, cwd || project, signal))
      });
      if (!cp?.text) return null;
      const saved = compactionCheckpoint.saveToMemory(memory, project, { key: req.key, title: req.title, text: cp.text });
      return { ...cp, saved };
    }
  });
  autoCompactor.start();
  normalChat.onLive = liveChanged; council.onLive = liveChanged;
  boardAutopilot?.dispose();
  boardAutopilot = new BoardAutopilot({
    getState: () => office?.s || null,
    dispatchTask: async (_task, payload) => Array.isArray(payload.councilEngines)
      ? domainOps.kanbanSendToCouncil({ ...payload, engines: payload.councilEngines, start: true, destination: { ...payload, deliver: payload.councilDeliver } }, office.s)
      : domainOps.kanbanSendToChat(payload, office.s, 'kanbanSendToChat'),
    isTaskRunning: t => Boolean(
      office?.runs?.has(t.id) ||
      (t.normalChatId && normalChat?.runs?.has(t.normalChatId) && (office?.s?.normalChats || []).find(c => c.id === t.normalChatId)?.messages?.some(m => m.running && m.kanbanTaskId === t.id))
    ),
    isTaskQuotaWaiting: t => Boolean(
      t?.quotaWait ||
      (t?.normalChatId && (office?.s?.normalChats || []).find(c => c.id === t.normalChatId)?.quotaWait)
    ),
    onSave: () => save(),
    onChanged: () => changed(),
    onEvent: (type, title, taskId, detail) => office?.event?.(type, title, null, taskId, detail)
  });
  if (s.boardAutopilot?.active && !s.boardAutopilot?.paused) {
    boardAutopilot.ensureTimer();
    setTimeout(() => { void boardAutopilot?.tick(); }, 1500);
  }
  // Uygulama kapalıyken bekleyen kota devamları: sıfırlanma saatinde kaldığı yerden sürer.
  normalChat.sessionPool = sessionPool;
  normalChat.mcpBridge = mcpBridge;
  rearmTaskQuotas(); normalChat.rearmQuota();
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
function completeLinkedTerminalTask(t, { fromExit = false, exitCode = 0 } = {}) {
  if (!t?.linkedTaskId || !office?.s?.tasks) return;
  const minRunMs = fromExit ? 400 : 1200;
  const ranEnough = t.workSince && (Date.now() - t.workSince >= minRunMs);
  if (!ranEnough && !fromExit) return;
  const task = office.s.tasks.find(x => x.id === t.linkedTaskId);
  const nextStatus = t.linkedTaskCompleteStatus === 'Kontrol' ? 'Kontrol' : 'Bitti';
  t.linkedTaskId = '';
  t.linkedTaskCompleteStatus = '';
  if (!task || task.status !== 'Yapılıyor') return;
  if (task.externalRun?.terminalId && task.externalRun.terminalId !== t.id) return;
  if (fromExit && exitCode !== 0) return;
  task.status = nextStatus;
  endTaskTiming(task);
  if (task.externalRun) {
    task.externalRun.completedAt = Date.now();
    task.externalRun.completedBy = 'katman-terminal';
  }
  save();
  changed();
}
function markTerminalIdle(t) {
  clearTimeout(t.workTimer); t.workTimer = null;
  if (!t.working && !t.activity) return;
  completeLinkedTerminalTask(t, { fromExit: false });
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
  let complete; const finished = new Promise(resolve => complete = resolve); const t = { id, label, p, cwd, closed: false, finished, startedAt: Date.now(), output: '', engine: meta.engine || '', model: meta.model || '', effort: meta.effort || '', profile: meta.profile || (meta.engine ? '' : 'powershell'), working: false, workSince: 0, submittedAt: 0, activity: '', workTimer: null, outputTimer: null, linkedTaskId: '', linkedTaskCompleteStatus: 'Bitti' }; p.onExit(complete); terminals.set(id, t); sendState();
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
  p.onData(write); p.onExit(async ({ exitCode }) => { if (terminals.get(id) !== t) return; clearTimeout(t.workTimer); t.workTimer = null; completeLinkedTerminalTask(t, { fromExit: true, exitCode }); t.working = false; t.workSince = 0; t.activity = ''; t.closed = true; t.exitCode = exitCode; pendingOutput += '\r\n[Oturum kapandı · ' + exitCode + ']\r\n'; flushOutput(); sendState(); if (command && !isOperation) { if (scan) await scan; void refresh(true) } });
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
  armQuotaTimer(old, task, target);
  return true;
}
// Kota bekleyen görevi sıfırlanma saatinde yeniden başlatır (yeni bekleme ve açılışta geri kurulan bekleme ortak).
function armQuotaTimer(old, task, target) {
  clearTimeout(quotaTimers.get(task.id));
  const timer = setTimeout(() => {
    quotaTimers.delete(task.id);
    if (old !== office || !task.quotaWait || task.status !== 'Beklemede' || office.runs.has(task.id)) return;
    task.quotaWait = { ...task.quotaWait, checking: true };
    changed();
    try { runTask(task, target, { resume: true, fromQuota: true }) } catch (e) { clearQuota(task); task.error = e.message; changed() }
  }, Math.max(100, (Number(task.quotaWait?.until) || 0) - Date.now()));
  timer.unref?.();
  quotaTimers.set(task.id, timer);
}
function rearmTaskQuotas() {
  for (const task of office.s.tasks) if (task.quotaWait && task.target && !quotaTimers.has(task.id)) armQuotaTimer(office, task, task.target);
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
    if (old === office) { drainQueue(); boardAutopilot?.onTaskSettled(task.id); } changed(); if (task.status !== 'Bitti') return;
    const report = old.s.reports.findLast(r => r.task === task.id);
    if (report) {
      const team = old.s.teams.find(t => t.id === target);
      const soloId = team ? (task.soloAgent || task.mention || '') : (task.responder || target);
      const author = old.s.agents.find(a => a.id === (team ? (soloId || team.lead) : soloId));
      const authorRole = team && !soloId ? 'Takım lideri' : old.s.roles.find(r => r.id === author?.role)?.name;
      try {
        const memRes = memory.suggest(old.s.project, task, report.text, old.s.decisions, { author: author && { engine: author.engine, agent: author.name, role: authorRole }, confidence: team && !soloId ? 80 : 60, edited: task.edited || [] });
        if (memRes?.added > 0) refreshFootprints(old.s.project);
        report.memoryResult = {
          status: !memRes?.active ? 'closed' : memRes.pending > 0 ? 'pending' : memRes.added > 0 ? 'saved' : memRes.existing > 0 ? 'existing' : 'none',
          auto: Boolean(memRes?.auto),
          added: memRes?.added || 0,
          pending: memRes?.pending || 0,
          existing: memRes?.existing || 0
        };
      } catch (memErr) {
        console.error('Teslim hafıza kaydı:', memErr?.message || memErr);
        report.memoryResult = { status: 'error', auto: false, added: 0, pending: 0, existing: 0, error: String(memErr?.message || memErr).slice(0, 200) };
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
// Canlı bağlam: actions/*.cjs modülleri main.cjs durumuna bu getter/setter'lar üzerinden erişir.
const K = {
  get GARDEN_TIMEOUT() { return GARDEN_TIMEOUT },
  get MAX_QUEUED() { return MAX_QUEUED },
  get attachDir() { return attachDir },
  get attachments() { return attachments },
  get base() { return app.getPath('userData') },
  get changed() { return changed },
  get clearQuota() { return clearQuota },
  get copyAttachments() { return copyAttachments },
  get council() { return council },
  get deliveryDiff() { return deliveryDiff },
  get drainQueue() { return drainQueue },
  get emit() { return emit },
  get engineData() { return engineData },
  get engineOf() { return engineOf },
  get gardenJob() { return gardenJob },
  get gardenStatus() { return gardenStatus },
  get git() { return git },
  get gitIdentity() { return gitIdentity },
  get gitOutputLog() { return gitOutputLog },
  get gitRootOf() { return gitRootOf },
  get inside() { return inside },
  get insideDir() { return insideDir },
  get lastLiveUserTranscript() { return lastLiveUserTranscript }, set lastLiveUserTranscript(v) { lastLiveUserTranscript = v },
  get liveAssistantTurn() { return liveAssistantTurn }, set liveAssistantTurn(v) { liveAssistantTurn = v },
  get makeTerminal() { return makeTerminal },
  get nextQueueStamp() { return nextQueueStamp },
  get normalChat() { return normalChat },
  get office() { return office },
  get parseStatus() { return parseStatus },
  get planBulkTaskDelete() { return planBulkTaskDelete },
  get preferences() { return preferences },
  get preview() { return preview },
  get prewarmNormalChat() { return prewarmNormalChat },
  get prewarmTarget() { return prewarmTarget },
  get pushGardenStep() { return pushGardenStep },
  get quotaHeld() { return quotaHeld },
  get refreshFootprints() { return refreshFootprints },
  get repo() { return repo },
  get required() { return required },
  get root() { return root },
  get runTask() { return runTask },
  get save() { return save },
  get savePreferences() { return savePreferences },
  get sendState() { return sendState },
  get sessionPool() { return sessionPool },
  get mcpBridge() { return mcpBridge },
  get cuaGate() { return cuaGate },
  get routineManager() { return routineManager },
  get boardAutopilot() { return boardAutopilot },
  get browserManager() { return browserManager },
  get sessionTitle() { return sessionTitle },
  get setGitIdentity() { return setGitIdentity },
  get setProject() { return setProject },
  get snapshot() { return snapshot },
  get speechRequests() { return speechRequests },
  get statuses() { return statuses },
  get str() { return str },
  get terminals() { return terminals },
  get upsert() { return upsert },
  get win() { return win },
  get waitForTerminalResult() { return waitForTerminalResult },
  get executeSingleAssistantItem() { return executeSingleAssistantItem },
  get executeAssistantPendingPlan() { return executeAssistantPendingPlan },
};
const { waitForTerminalResult, executeSingleAssistantItem, executeAssistantPendingPlan } = require('./actions/assistant-exec.cjs').create(K);
const domainOps = Object.assign(Object.create(null),
  require('./actions/memory-ops.cjs').create(K),
  require('./actions/task-ops.cjs').create(K),
  require('./actions/chat-ops.cjs').create(K),
  require('./actions/file-ops.cjs').create(K),
  require('./actions/git-ops.cjs').create(K),
  require('./actions/terminal-ops.cjs').create(K),
  require('./actions/assistant-ops.cjs').create(K),
  require('./actions/todo-ops.cjs').create(K),
);

async function action(op, p = {}) {
  const s = office.s;
  if (domainOps[op]) return domainOps[op](p, s, op);
  switch (op) {
    case 'searchHistory': return store ? store.search(str(p.q, 200), p.limit) : [];
    case 'storageInfo': return { kind: store?.kind || 'yok', reason: store?.reason || '', file: store?.file || '' };
    case 'perfStall': { perf.rendererStalls(p.stalls); return { ok: true } }
    case 'refreshContext': { refreshFootprints(root(), true); return snapshot() }
    case 'checkAppUpdate': { await checkRemoteAppUpdate(); return getAppUpdate(true) }
    case 'installAppUpdate': {
      const u = getAppUpdate(true);
      const options = {
        installDir: app.isPackaged ? path.dirname(app.getPath('exe')) : undefined,
        onStarted: app.isPackaged ? () => { quitting = true; app.quit(); } : undefined,
        onError: err => dialog.showErrorBox('Katman güncellemesi', String(err.message || err))
      };
      if (u.source === 'github') {
        if (downloadingAppUpdate) throw Error('Güncelleme zaten indiriliyor.');
        downloadingAppUpdate = true;
        try {
          const installer = await appUpdater.downloadGitHubUpdate(u, app.getPath('temp'));
          return appUpdater.launchAppUpdate(installer, options);
        } finally { downloadingAppUpdate = false; }
      }
      if (!u.available || !u.installerPath) throw Error('Kurulacak yeni Katman sürümü bulunamadı.');
      return appUpdater.launchAppUpdate(u.installerPath, options);
    }
    case 'session': {
      const target = required(p.target, 90);
      if (!s.agents.some(a => a.id === target) && !s.teams.some(t => t.id === target)) throw Error('Sohbet hedefi bulunamadı.');
      if (p.mode === 'new') {
        const name = str(p.name, 80);
        const entry = { id: randomUUID(), target, name: name || 'Yeni sohbet', pinned: false, auto: !name };
        s.sessions.push(entry); prewarmTarget(target, entry.id); changed(); return entry.id;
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
        if (p.mode === 'worktree') { if (entry.worktree) throw Error('Oturum zaten yalıtılmış.'); entry.worktree = wt.create(root(), id || target); for (const w of entry.worktree.warnings || []) office.event('note', 'Çalışma ağacı uyarısı', null, null, w) }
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
        if (s.sessionGroupMap && typeof s.sessionGroupMap === 'object') {
          delete s.sessionGroupMap[JSON.stringify([target, id || ''])];
        }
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
    case 'themeStyles': {
      const ui = path.join(__dirname, 'ui');
      const files = (await fs.promises.readdir(ui, {withFileTypes: true}))
        .filter(file => file.isFile() && path.extname(file.name) === '.css');
      return Object.fromEntries(await Promise.all(files.map(async ({name}) =>
        [name, await fs.promises.readFile(path.join(ui, name), 'utf8')])));
    }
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
    case 'uiZoom': {
      const zoom = normalizeUiZoom(p?.zoom);
      preferences.uiZoom = zoom;
      savePreferences();
      if (win && !win.isDestroyed()) win.webContents.setZoomFactor(zoom / 100);
      browserManager?.setBounds?.(browserManager.bounds); // re-scale embedded browser view to the new zoom
      break
    }
    case 'setup': s.setup = true; preferences.setup = true; savePreferences(); break;
    case 'githubRepositories': {
      const login = String(await call('gh', ['api', 'user', '--jq', '.login'])).trim();
      const pages = JSON.parse(await call('gh', ['api', '--paginate', '--slurp', 'user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100']));
      return { login, repositories: pages.flat().filter(repo => repo.permissions?.push && !repo.archived).map(repo => repo.full_name) };
    }
    case 'githubLinkRepository': {
      const cwd = root();
      const top = String(await git(['rev-parse', '--show-toplevel'], { cwd }).catch(() => '')).trim();
      if (top && path.resolve(top).toLowerCase() !== path.resolve(cwd).toLowerCase()) throw Error('Önce Git deposunun kök klasörünü proje olarak aç.');
      const name = String(p.name || '').trim();
      const create = p.create === true;
      if (!(create ? /^[a-z\d_][\w.-]{0,99}$/i : /^[a-z\d][\w.-]*\/[a-z\d_.][\w.-]*$/i).test(name) || name.split('/').some(part => part === '.' || part === '..')) throw Error('Geçerli bir depo adı gir.');
      const origin = top ? String(await git(['config', '--get', 'remote.origin.url'], { cwd }).catch(() => '')).trim() : '';
      if (origin && create) throw Error('Bu projeye zaten bir origin bağlı. Yeni depo oluşturmadan önce farklı bir proje aç.');
      if (create) await call('gh', ['repo', 'create', name, '--private'], { cwd });
      const repo = JSON.parse(await call('gh', ['repo', 'view', name, '--json', 'nameWithOwner,url,viewerPermission'], { cwd }));
      if (!['ADMIN', 'MAINTAIN', 'WRITE'].includes(repo.viewerPermission) || repo.url !== `https://github.com/${repo.nameWithOwner}`) throw Error('Bu depoya yazma izni bulunamadı.');
      if (origin && origin !== repo.url && origin !== `${repo.url}.git` && origin !== `git@github.com:${repo.nameWithOwner}.git`) throw Error('Bu projeye farklı bir origin bağlı. Var olan bağlantı korundu.');
      if (!top) await git(['init'], { cwd });
      if (!origin) await git(['remote', 'add', 'origin', `${repo.url}.git`], { cwd });
      await git(['config', '--local', 'credential.https://github.com.helper', '!gh auth git-credential'], { cwd });
      await git(['config', '--local', 'push.autoSetupRemote', 'true'], { cwd });
      await git(['config', '--local', 'katman.githubRepository', repo.nameWithOwner], { cwd });
      return repo.nameWithOwner;
    }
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
      const existingDisabled = s.agents.find(x => x.id === p.id)?.disabled;
      const resolvedDisabled = Array.isArray(p.disabled)
        ? p.disabled.map(x => str(x, 300))
        : (p.id && Array.isArray(existingDisabled) ? existingDisabled : computeSmartLeanDisabled(p.engine, engineData[p.engine]));
      const a = require('./profiles.cjs').agentProfile(s, { ...p, role: roleId, access: effectiveAccess }, { id: p.id || randomUUID(), name: required(p.name, 48), engine: p.engine, role: roleId, floor, model: str(p.model, 200), effort: str(p.effort, 40), fast: str(p.fast, 40), enabled: !!p.enabled, disabled: resolvedDisabled });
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
            { id: randomUUID(), name, engine: entry.engine, role: role.id, floor, model: str(entry.model, 200), effort: str(entry.effort, 40), enabled: true, disabled: computeSmartLeanDisabled(entry.engine, engineData[entry.engine]) }), scope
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
    /* ==================== BAĞIMSIZ TO-DO LIST (DİKTE) İŞLEMLERİ ==================== */
    default: throw Error('Bilinmeyen işlem');
  }
  if (['saveProject', 'removeProject', 'openProject'].includes(op)) fs.writeFileSync(path.join(app.getPath('userData'), 'preferences.json'), JSON.stringify(preferences)); changed(); return snapshot();
}



function upsert(list, item) { const i = list.findIndex(x => x.id === item.id); if (i < 0) list.push(item); else list[i] = item }
app.whenReady().then(() => {
  perf.start();
  const base = app.getPath('userData'); fs.mkdirSync(base, { recursive: true }); cleanupStaleMcpFiles(path.join(base, 'tmp-mcp')); preferences = {}; memory.setGlobal(memory.globalRoot(base)); assistantMod.configureVoice({ userData: base });
  assistantMod.setWakeEventHandler(ev => emit('assistant-stream', { wakeEvent: ev }));
  const pref = path.join(base, 'preferences.json'); if (fs.existsSync(pref)) preferences = JSON.parse(fs.readFileSync(pref, 'utf8'));
  if (preferences?.cuaApprovedDomains && typeof preferences.cuaApprovedDomains === 'object') {
    for (const [sk, list] of Object.entries(preferences.cuaApprovedDomains)) {
      if (!Array.isArray(list)) continue;
      for (const dom of list) { try { cuaGate.approveDomain(sk, dom, { by: 'saved' }); } catch { } }
    }
  }
  const scratch = path.join(base, 'Stüdyo'); fs.mkdirSync(scratch, { recursive: true }); setProject(preferences.folder && fs.existsSync(preferences.folder) ? preferences.folder : scratch);
  app.setAppUserModelId('Katman.AgentStudio');
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const minWidth = Math.min(920, area.width), minHeight = Math.min(640, area.height);
  const width = Math.max(minWidth, Math.min(1530, area.width - 32));
  const height = Math.max(minHeight, Math.min(940, area.height - 32));
  const x = area.x + Math.round((area.width - width) / 2);
  const y = area.y + Math.round((area.height - height) / 2);
  win = new BrowserWindow({ title: 'Katman — Ajan Ofisi', icon: path.join(__dirname, 'assets', 'katman.png'), x, y, width, height, minWidth, minHeight, show: false, backgroundColor: '#0d100e', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  let shown = false;
  const revealWindow = () => { if (shown || !win || win.isDestroyed()) return; shown = true; win.show() };
  win.once('ready-to-show', revealWindow);
  if (updateRepository) {
    void checkRemoteAppUpdate();
    setInterval(checkRemoteAppUpdate, 30 * 60 * 1000).unref();
  }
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
  const applySavedZoom = () => { if (win && !win.isDestroyed()) win.webContents.setZoomFactor(normalizeUiZoom(preferences?.uiZoom) / 100) };
  applySavedZoom();
  win.webContents.on('did-finish-load', applySavedZoom);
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
  quitting = true; clearInterval(updateTimer); autoCompactor?.stop(); sessionPool?.clear(); office?.abortAllConsults?.(); void mcpBridge?.stop(); routineManager?.stop(); tray?.destroy(); for (const r of office?.runs.values() || []) r.ctl.abort(); normalChat?.abortAll({ keepQuota: true }); council?.abortAll(); stopHandshakes(); closeAssistantSession(); assistantMod.stopVoiceWorker(); endTerminal(); save(); store?.close()
});
app.on('window-all-closed', () => app.quit());


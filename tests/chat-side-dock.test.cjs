const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
}

async function loadUiModules() {
  const toUrl = (rel) => pathToFileURL(path.join(__dirname, '..', 'ui', rel)).href;
  const dock = await import(toUrl('chat-side-dock.js'));
  const chatViewMod = await import(toUrl('chat-view.js'));
  const normalViewMod = await import(toUrl('normal-chat-view.js'));
  return { dock, chatView: chatViewMod.chatView, normalChatView: normalViewMod.normalChatView };
}

function baseState() {
  return {
    project: 'C:/repo',
    projects: [{ folder: 'C:/repo', name: 'Demo Repo' }],
    agents: [
      { id: 'lead', name: 'Lider', role: 'Takım Lideri', engine: 'claude', model: 'sonnet', enabled: true, disabled: [] },
      { id: 'dev', name: 'Geliştirici', role: 'Geliştirici', engine: 'codex', model: 'gpt-5', enabled: true, disabled: ['mcp:foo'] }
    ],
    teams: [{ id: 'team1', name: 'Çekirdek Ekip', lead: 'lead', members: ['lead', 'dev'] }],
    sessions: [{ id: 'sess1', target: 'team1', name: 'Görev planı', worktree: { branch: 'wt/1' }, instruction: 'Kısa yaz' }],
    messages: [],
    tasks: [],
    feed: [],
    reports: [],
    decisions: [],
    running: [],
    busy: {},
    engines: { claude: { ok: true }, codex: { ok: true } },
    sessionWarmth: {},
    normalChats: []
  };
}

test('chatSideDockHtml renders buttons with wave classes, badges and actions', async () => {
  const { dock } = await loadUiModules();
  const html = dock.chatSideDockHtml([
    { action: 'sessionWorktree', label: 'Yalıtılmış ⑂', ico: 'git-branch', cls: 'is-active-wt', badge: '⑂', title: 'Yalıtım' },
    null,
    { action: 'chatTools', label: 'Araçlar · 2 kapalı', ico: 'wrench', cls: 'is-active-tools', badge: '2' }
  ]);
  assert.match(html, /id="chatSideDock"/);
  assert.match(html, /class="chat-side-dock"/);
  assert.match(html, /data-action="sessionWorktree"/);
  assert.match(html, /is-active-wt/);
  assert.match(html, /<span class="chat-dock-badge" aria-hidden="true">⑂<\/span>/);
  assert.match(html, /data-action="chatTools"/);
  assert.match(html, /Araçlar · 2 kapalı/);
  assert.equal(dock.chatSideDockHtml([]), '');
});

test('team chatView moves tools to right side dock and keeps header clean', async () => {
  const { chatView } = await loadUiModules();
  const s = baseState();
  const html = chatView(s, 'team1', '', [], 'sess1', {}, '');
  assert.match(html, /<div class="chat-header-metrics">/);
  assert.doesNotMatch(html, /chat-toolbar-capsule/);
  assert.match(html, /id="chatSideDock"/);
  assert.match(html, /data-action="sessions"/);
  assert.match(html, /data-action="sessionWorktree"/);
  assert.match(html, /data-action="sessionInstruction"/);
  assert.match(html, /data-action="chatTools"/);
  assert.match(html, /data-action="openGlobalSearch"/);
  assert.match(html, /data-action="chatRecords"/);
  // Header should not contain worktree/tools buttons anymore
  const headerPart = html.slice(html.indexOf('<header class="chat-header">'), html.indexOf('</header>'));
  assert.doesNotMatch(headerPart, /data-action="sessionWorktree"/);
  assert.doesNotMatch(headerPart, /data-action="chatTools"/);
  assert.match(headerPart, /data-action="sessionUsage"/);
  assert.match(headerPart, /data-action="deleteCurrentSession"/);
  assert.match(headerPart, /data-action="chatPanel"/);
});

test('individual agent chatView renders single terminal button in side dock when nativeId exists', async () => {
  const { chatView } = await loadUiModules();
  const s = baseState();
  s.agents.push({ id: 'solo', name: 'Mimar', role: 'Mimar', engine: 'claude', model: 'opus', enabled: true, disabled: [] });
  s.sessions.push({ id: 's-solo', target: 'solo', name: 'Analiz', nativeSessions: { solo: 'nat-123' } });
  const html = chatView(s, 'solo', '', [], 's-solo', {}, '');
  assert.match(html, /id="chatSideDock"/);
  const terminalMatches = html.match(/data-action="openSessionTerminal"/g) || [];
  assert.ok(terminalMatches.length <= 1, 'Terminalde aç butonu çiftlenmemeli');
});

test('normalChatView moves tools to right side dock and keeps header clean', async () => {
  const { normalChatView } = await loadUiModules();
  const s = baseState();
  const chat = {
    id: 'nc-1',
    title: 'Deneme CLI',
    engine: 'claude',
    model: 'sonnet',
    worktree: { branch: 'wt/nc' },
    instruction: 'Türkçe yanıtla',
    nativeSessionId: 'cli-sess-99',
    disabled: ['mcp:a', 'mcp:b'],
    messages: []
  };
  const html = normalChatView(s, chat, '', {}, '');
  assert.match(html, /<div class="chat-header-metrics">/);
  assert.doesNotMatch(html, /chat-toolbar-capsule/);
  assert.match(html, /id="chatSideDock"/);
  assert.match(html, /data-action="normalChatWorktree"/);
  assert.match(html, /data-action="normalChatImport"/);
  assert.match(html, /data-action="normalChatOpenTerminal"/);
  assert.match(html, /data-action="normalChatInstruction"/);
  assert.match(html, /data-action="normalChatTools"/);
  assert.match(html, /data-action="openGlobalSearch"/);
  const headerPart = html.slice(html.indexOf('<header class="chat-header">'), html.indexOf('</header>'));
  assert.doesNotMatch(headerPart, /data-action="normalChatWorktree"/);
  assert.doesNotMatch(headerPart, /data-action="normalChatTools"/);
  assert.match(headerPart, /data-action="openCostBreakdown"/);
  assert.match(headerPart, /data-action="deleteCurrentSession"/);
  assert.match(headerPart, /data-action="chatPanel"/);
});

test('Özet/Detaylı geçişi tüm sohbet modlarında alt composer-scope çubuğunda sabit görünür', async () => {
  const { chatView, normalChatView } = await loadUiModules();

  // 1. Ekip modu
  const sTeam = baseState();
  sTeam.messages.push({ id: 'm1', who: 'user', target: 'team1', session: 'sess1', text: 'Merhaba', time: '10:00' });
  const teamHtml = chatView(sTeam, 'team1', '', [], 'sess1', {}, '');
  const teamScope = teamHtml.slice(teamHtml.indexOf('<div class="composer-scope">'), teamHtml.indexOf('<textarea id="chatInput"'));
  assert.match(teamScope, /class="composer-view-switch"/);
  assert.match(teamScope, /data-activity-view="ozet"/);
  assert.match(teamScope, /data-activity-view="detayli"/);
  assert.doesNotMatch(teamHtml, /class="chat-view-bar"/);

  // 2. Bireysel ajan modu
  const sSolo = baseState();
  sSolo.agents.push({ id: 'solo', name: 'Mimar', role: 'Mimar', engine: 'claude', model: 'opus', enabled: true, disabled: [] });
  sSolo.sessions.push({ id: 's-solo', target: 'solo', name: 'Analiz' });
  sSolo.messages.push({ id: 'm2', who: 'user', target: 'solo', session: 's-solo', text: 'Bak', time: '10:01' });
  const soloHtml = chatView(sSolo, 'solo', '', [], 's-solo', {}, '');
  const soloScope = soloHtml.slice(soloHtml.indexOf('<div class="composer-scope">'), soloHtml.indexOf('<textarea id="chatInput"'));
  assert.match(soloScope, /class="composer-view-switch"/);
  assert.match(soloScope, /data-activity-view="ozet"/);
  assert.match(soloScope, /data-activity-view="detayli"/);
  assert.doesNotMatch(soloHtml, /class="chat-view-bar"/);

  // 3. Normal CLI modu
  const sNormal = baseState();
  const chat = {
    id: 'nc-view',
    title: 'Normal Test',
    engine: 'claude',
    model: 'sonnet',
    messages: [{ id: 'nm1', role: 'user', text: 'Test', time: '10:02' }]
  };
  const normalHtml = normalChatView(sNormal, chat, '', {}, '');
  const normalScope = normalHtml.slice(normalHtml.indexOf('<div class="composer-scope normal-scope">'), normalHtml.indexOf('<textarea id="chatInput"'));
  assert.match(normalScope, /class="composer-view-switch"/);
  assert.match(normalScope, /data-activity-view="ozet"/);
  assert.match(normalScope, /data-activity-view="detayli"/);
  assert.doesNotMatch(normalHtml, /class="chat-view-bar"/);
});

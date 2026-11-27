const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
}

test('collectTurnCapabilities classifies tools, MCPs, skills, and commands accurately', async () => {
  const { collectTurnCapabilities, reportCapRailHtml } = await import(
    pathToFileURL(path.join(__dirname, '..', 'ui', 'report-cap-rail.js')).href
  );

  const events = [
    { type: 'tool', detail: 'Read · src/app.js', kind: 'okuyor' },
    { type: 'tool', detail: 'Read · src/util.js', kind: 'okuyor' },
    { type: 'tool', detail: 'Edit · src/app.js (+10 -2)', kind: 'yazıyor' },
    { type: 'tool', detail: 'mcp__codegraph__explore · find handlers', kind: 'okuyor' },
    { type: 'tool', detail: 'mcp__context7__query_docs · react', kind: 'okuyor' },
    { type: 'tool', detail: 'Read · C:/Users/Avsta/.agents/skills/clean-code/SKILL.md', kind: 'okuyor' },
    { type: 'tool', detail: 'Skill · frontend-patterns', kind: 'okuyor' },
    { type: 'tool', detail: 'Bash · npm test', kind: 'komut' },
    { type: 'test-pass', detail: 'npm test' },
    { type: 'tool', detail: 'Yanıt hazırlanıyor', kind: 'düşünüyor' }
  ];

  const caps = collectTurnCapabilities(events);
  assert.equal(caps.tools.find(x => x.name === 'Read')?.count, 3);
  assert.equal(caps.tools.find(x => x.name === 'Edit')?.count, 1);
  assert.equal(caps.mcps.length, 2);
  assert.ok(caps.mcps.some(x => x.name === 'codegraph · explore'));
  assert.equal(caps.skills.length, 2);
  assert.ok(caps.skills.some(x => x.name === 'clean-code'));
  assert.ok(caps.skills.some(x => x.name === 'frontend-patterns'));
  assert.equal(caps.testPassed, 1);
  assert.ok(caps.commands.some(x => x.name === 'npm test'));

  const html = reportCapRailHtml(events);
  assert.match(html, /class="report-cap-rail"/);
  assert.match(html, /codegraph · explore/);
  assert.match(html, /clean-code/);
  assert.match(html, /1 test geçti/);

  // Hiç araç kullanılmayan turda boş mesajları gösterir
  const emptyHtml = reportCapRailHtml([]);
  assert.match(emptyHtml, /Bu görevde MCP kullanılmadı\./);
  assert.match(emptyHtml, /Bu görevde beceri \(skill\) kullanılmadı\./);
});

test('report-cap-rail renders beside report cards in Normal CLI, Individual Agent, and Team Mode', async () => {
  const { normalChatView } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'normal-chat-view.js')).href);
  const { chatView } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'chat-view.js')).href);

  const base = {
    project: 'C:/repo',
    projects: [{ folder: 'C:/repo', name: 'Repo' }],
    agents: [
      { id: 'lead', name: 'Lider', role: 'Lider', engine: 'claude', model: 'sonnet', enabled: true, disabled: [] },
      { id: 'dev', name: 'Dev', role: 'Dev', engine: 'codex', model: 'gpt-5', enabled: true, disabled: [] }
    ],
    teams: [{ id: 'tm1', name: 'Ekip', lead: 'lead', members: ['lead', 'dev'] }],
    sessions: [
      { id: 's-tm', target: 'tm1', name: 'Ekip Oturumu' },
      { id: 's-ag', target: 'lead', name: 'Bireysel Oturum' }
    ],
    tasks: [
      { id: 'tk-tm', target: 'tm1', session: 's-tm', title: 'Ekip görevi', status: 'Bitti', created: Date.now() },
      { id: 'tk-ag', target: 'lead', session: 's-ag', title: 'Bireysel görev', status: 'Bitti', created: Date.now() }
    ],
    reports: [
      { task: 'tk-tm', text: 'Ekip raporu.' },
      { task: 'tk-ag', text: 'Bireysel rapor.' }
    ],
    feed: [
      { task: 'tk-tm', type: 'tool', detail: 'mcp__graft__find_code · auth', kind: 'okuyor' },
      { task: 'tk-ag', type: 'tool', detail: 'Read · index.js', kind: 'okuyor' }
    ],
    decisions: [], running: [], busy: {}, engines: { claude: { ok: true }, codex: { ok: true } }, sessionWarmth: {}, normalChats: []
  };

  // 1. Normal CLI
  const nc = {
    id: 'nc1', title: 'CLI', engine: 'claude', model: 'sonnet',
    messages: [{ id: 'm1', role: 'assistant', text: 'Rapor hazır.', time: Date.now(), steps: [{ type: 'tool', detail: 'Edit · app.js', kind: 'yazıyor' }] }]
  };
  const ncHtml = normalChatView(base, nc, '', {}, '');
  assert.match(ncHtml, /class="report-card-row"/);
  assert.match(ncHtml, /class="report-cap-rail"/);

  // 2. Team Mode
  const teamMsgs = [{ id: 'mt1', who: 'lead', target: 'tm1', session: 's-tm', task: 'tk-tm', text: 'Ekip raporu.', time: Date.now() }];
  const teamHtml = chatView(base, 'tm1', '', teamMsgs, 's-tm', {}, '');
  assert.match(teamHtml, /class="report-cap-rail"/);
  assert.match(teamHtml, /graft · find_code/);

  // 3. Individual Agent
  const agMsgs = [{ id: 'ma1', who: 'lead', target: 'lead', session: 's-ag', task: 'tk-ag', text: 'Bireysel rapor.', time: Date.now() }];
  const agHtml = chatView(base, 'lead', '', agMsgs, 's-ag', {}, '');
  assert.match(agHtml, /class="report-cap-rail"/);
  assert.match(agHtml, />Read</);
});

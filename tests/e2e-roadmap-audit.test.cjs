'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { invocation, LAZY_MCP_ON } = require('../engine.cjs');
const { Office } = require('../office.cjs');

test('Audit N2: LAZY_MCP_ON belirteci Claude MCP sunucularini lazy proxy ile sarar ve UI anahtari mevcuttur', async () => {
  const { buildToolsModalHtml, LAZY_MCP_ON: uiTok } = await import('../ui/chat-tools-modal.js');
  assert.equal(uiTok, LAZY_MCP_ON);
  const s = { project: 'C:/p', engines: { claude: { installed: true, mcp: ['demo'], skills: [], plugins: [] } } };
  const html = buildToolsModalHtml({ s, mode: 'normal', engine: 'claude', disabled: [LAZY_MCP_ON], members: [], tab: 'mcp', query: '' });
  assert.match(html, /data-ctm-wildcard="mcp:lazy" checked/);
  const inv = invocation({ engine: 'claude', access: 'write', disabled: [LAZY_MCP_ON] }, 'hi', process.cwd());
  assert.ok(inv.flags.includes('--strict-mcp-config'));
});

test('Audit N5+B5+E8+N8: etkilesimli izin/karar kartlari ve zengin sonuc cubugu UI tarafinda render edilir', async () => {
  const { interactionCardsHtml, richResultStripHtml } = await import('../ui/interaction-cards.js');
  const html = interactionCardsHtml({
    permissionCards: [{ id: 'P-0001', kind: 'mcp_trust', toolName: 'deploy', summary: 'Yayınla', riskLevel: 'high', sessionKey: 'normal:c1', state: 'bekliyor' }],
    decisionCards: [{ id: 'K-0001', title: 'Veritabanı', type: 'tek', options: [{ label: 'SQLite' }, { label: 'Postgres' }], recommendation: 'SQLite', rationale: 'Yerel hızlı', irreversible: true, state: 'bekliyor' }]
  }, { sessionKey: 'normal:c1' });
  assert.match(html, /P-0001/);
  assert.match(html, /K-0001/);
  assert.match(html, /data-action="permissionDecide"/);
  assert.match(html, /data-action="decisionCardQuickAnswer"/);

  const rich = richResultStripHtml('Hazır: http://localhost:3000/app', ['ui/app.js']);
  assert.match(rich, /localhost:3000\/app/);
  assert.match(rich, /Klasörde göster/);
});

test('Audit E6: Office dynamicDelegate ve dynamicWithdraw calisan ekibe is ekleyip cekebilir', () => {
  const s = {
    project: '',
    agents: [
      { id: 'lead', name: 'Lider', role: 'r1', engine: 'claude', enabled: true, handoffs: ['dev'] },
      { id: 'dev', name: 'Dev', role: 'r2', engine: 'claude', enabled: true, handoffs: ['lead'] }
    ],
    roles: [{ id: 'r1', kind: 'lead' }, { id: 'r2', kind: 'dev' }],
    teams: [{ id: 't1', lead: 'lead', members: ['lead', 'dev'] }],
    tasks: [], messages: [], feed: [], reports: [], decisions: [], sessions: [], nativeSessions: {}, usage: {}, live: {}
  };
  const office = new Office(s, () => {}, async () => ({ text: 'ok' }));
  const run = {
    lead: s.agents[0],
    byId: new Map(s.agents.map(a => [a.id, a])),
    jobs: [{ id: 'j1', agent: 'dev', task: 'ilk iş', after: [] }],
    active: new Set(),
    done: new Set(),
    signal: new AbortController().signal,
    task: { id: 'task-dyn', teamRun: { jobs: [] } },
    syncTodos: () => {}
  };
  office.teamRuns.set('task-dyn', run);
  const added = office.dynamicDelegate('task-dyn', { jobId: 'j2', agentId: 'dev', task: 'ek güvenlik testi', after: ['j1'] });
  assert.equal(added.ok, true);
  assert.equal(run.jobs.length, 2);
  const w = office.dynamicWithdraw('task-dyn', { jobId: 'j2', reason: 'gerek kalmadı' });
  assert.equal(w.withdrawn, 'j2');
  assert.equal(run.jobs.length, 1);
});

test('Audit E3+E14+A4+B6: main.cjs mcpBridge.start, RoutineManager ve team-exec receiveWorkerReport + scope dogrulama baglidir', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(mainSrc, /mcpBridge\.start\(\)/);
  assert.match(mainSrc, /onDelegate:/);
  assert.match(mainSrc, /routineManager\.start\(\)/);
  const teSrc = fs.readFileSync(path.join(__dirname, '..', 'team-exec.cjs'), 'utf8');
  assert.match(teSrc, /receiveWorkerReport\(/);
  assert.match(teSrc, /validateScopePaths/);
  assert.match(teSrc, /jobWorktrees/);
});

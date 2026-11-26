'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const rr = require('../rich-results.cjs');
const ma = require('../model-advisor.cjs');
const rt = require('../routines.cjs');
const sk = require('../skill-ops.cjs');
const { Office } = require('../office.cjs');

test('Step 23 (N8): zengin sonuc karti localhost URL, gercek gorsel ve degisen klasorleri cikarir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-n8-'));
  fs.writeFileSync(path.join(dir, 'shot.png'), Buffer.from([137, 80, 78, 71]));
  const res = rr.extractRichResults('Sunucu http://localhost:5173/dashboard adresinde hazir. Ekran goruntusu: `shot.png`', {
    projectRoot: dir,
    edited: ['src/ui/app.js', 'tests/a.test.cjs']
  });
  assert.equal(res.hasRich, true);
  assert.deepEqual(res.urls, ['http://localhost:5173/dashboard']);
  assert.equal(res.images.length, 1);
  assert.equal(res.images[0].name, 'shot.png');
  assert.deepEqual(res.folders, ['src/ui', 'tests']);
});

test('Step 24 (N12): dallanma agaci catallari hiyerarsik kurar ve global arama tum gecmiste bulur', () => {
  const tree = rr.buildBranchTree([
    { id: 'c1', title: 'Ana', updatedAt: 100, messages: [{}] },
    { id: 'c2', title: 'Catal', forkedFrom: 'c1', updatedAt: 200, messages: [{}, {}] }
  ], []);
  assert.equal(tree.roots.length, 1);
  assert.equal(tree.roots[0].children.length, 1);
  assert.equal(tree.roots[0].children[0].rawId, 'c2');

  const hits = rr.searchAllHistory({
    normalChats: [{ id: 'c1', title: 'Sohbet', messages: [{ id: 'm1', text: 'Önbellek optimizasyonu yapıldı', time: 10 }] }],
    reports: [{ id: 'r1', title: 'QA', text: 'Önbellek testi geçti', time: 20 }],
    tasks: [],
    messages: []
  }, 'önbellek');
  assert.equal(hits.length, 2);
});

test('Step 25 (N10+E14): model onerici yalniz oneri uretir, maliyet dokumu ve kapsam siniri dogru calisir', () => {
  const fast = ma.suggestModelAndEffort('Merhaba, özet geçer misin?', { engine: 'claude' });
  assert.equal(fast.suggestionOnly, true);
  assert.equal(fast.tier, 'fast');
  const deep = ma.suggestModelAndEffort('Tüm proje mimari refactor ve security audit yap', { engine: 'claude' });
  assert.equal(deep.tier, 'deep');

  const cost = ma.computeCostBreakdown({
    normalChats: [{ id: 'c1', engine: 'claude', messages: [{ id: 'a1', role: 'assistant', tokens: 500, cost: 0.12, usageBreakdown: { cacheRead: 4000, cacheWrite: 200 } }] }],
    tasks: [{ id: 't1', metrics: [{ agent: 'dev1', engine: 'codex', stage: 'job', tokens: 1200, cost: 0.08 }] }]
  });
  assert.equal(cost.totalCost, 0.2);
  assert.equal(cost.byAgent[0].agentId, 'dev1');
  assert.equal(cost.byStage.job.count, 1);

  const scope = ma.validateScopePaths(['src/app.js', 'infra/prod.tf', '../disari.js'], { allowPaths: ['src', 'tests'], denyPaths: ['infra'] });
  assert.equal(scope.ok, false);
  assert.equal(scope.violations.length, 2);
});

test('Step 26 (B6): ajan rutinleri kullanici onayi bekler, ertelenebilir ve onaylaninca calisir', () => {
  const ran = [];
  const item = rt.createRoutine({ title: 'Test kontrol', prompt: 'Testleri kontrol et', intervalMin: 10, requireApproval: true, now: 1000 });
  const mgr = new rt.RoutineManager({ getRoutines: () => [item], onDue: r => ran.push(r.id) });
  const due = mgr.tick(1000 + 11 * 60 * 1000);
  assert.equal(due[0].action, 'awaiting_approval');
  assert.equal(ran.length, 0);
  rt.snoozeRoutine(item, 30, 1000 + 11 * 60 * 1000);
  assert.equal(item.pendingApproval, false);
  mgr.approve(item.id, 1000 + 50 * 60 * 1000);
  assert.deepEqual(ran, [item.id]);
});

test('Step 27 (E3): lider baglam tazeleme sirasinda gelen isci raporlari refreshHold ile tamponlanir ve sonra islenir', async () => {
  const s = { project: '', agents: [], roles: [], teams: [], tasks: [], messages: [], feed: [], reports: [], decisions: [], sessions: [], nativeSessions: { '["t1","","lead"]': 'old-sid' }, usage: {}, live: {} };
  const office = new Office(s, () => {}, async () => ({ text: 'ok' }));
  const run = {
    target: 't1',
    lead: { id: 'lead' },
    task: { id: 'task-1', teamRun: { outputs: {} } },
    outputs: new Map(),
    done: new Set(),
    syncTodos: () => {}
  };
  const refreshP = office.refreshLeaderContext(run, async () => {
    const r = office.receiveWorkerReport(run, 'j1', 'İşçi raporu tazeleme sırasında geldi');
    assert.equal(r.buffered, true);
    assert.equal(run.outputs.has('j1'), false, 'tazeleme bitmeden ana haritaya dusmemeli');
  });
  const res = await refreshP;
  assert.equal(res.ok, true);
  assert.equal(res.flushed, 1);
  assert.equal(run.outputs.get('j1'), 'İşçi raporu tazeleme sırasında geldi');
});

test('Step 29 (B10): hafiza tekrarindan skill onerisi, surum/geri alma, motorlar arasi senkron ve sir engeli', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-b10-'));
  const proposals = sk.proposeSkillsFromMemory([
    { status: 'active', title: 'Not 1', body: 'Kural 1', tags: ['windows'] },
    { status: 'active', title: 'Not 2', body: 'Kural 2', tags: ['windows'] },
    { status: 'active', title: 'Not 3', body: 'Kural 3', tags: ['windows'] }
  ]);
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].skillName, 'windows');

  assert.throws(() => sk.saveSkillVersion(root, 'bad-skill', 'token=ghp_123456789012345678901234567890123456'), /gizli bilgi/);

  const v1 = sk.saveSkillVersion(root, 'win-rules', '# v1');
  const v2 = sk.saveSkillVersion(root, 'win-rules', '# v2');
  assert.equal(sk.listSkillVersions(root, 'win-rules').length, 2);

  const synced = sk.syncSkillAcrossEngines(root, 'win-rules', '# v2', ['claude', 'codex']);
  assert.equal(synced.written.length, 2);
  assert.ok(fs.existsSync(path.join(root, '.claude', 'skills', 'win-rules', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(root, '.codex', 'skills', 'win-rules', 'SKILL.md')));

  const rb = sk.rollbackSkillVersion(root, 'win-rules', v1.versionId, synced.written[0].path);
  assert.equal(rb.content, '# v1');
  assert.equal(fs.readFileSync(synced.written[0].path, 'utf8'), '# v1');
});

test('Step 30 (E11) & Step 31 (B11): ekip optimizasyon onerisi + undo ve CUA izin kapisi denetim kaydi', () => {
  const team = { id: 't1', members: ['a1'], limits: { maxParallel: 3 } };
  const opt = sk.analyzeTeamOptimization(
    team,
    [{ id: 'a1', name: 'Dev', role: 'r1', engine: 'claude' }],
    [{ id: 'k1', target: 't1', status: 'Beklemede', error: 'err1' }, { id: 'k2', target: 't1', status: 'Beklemede', error: 'err2' }],
    [{ id: 'r1', kind: 'dev' }]
  );
  assert.ok(opt.proposals.some(p => p.id === 'prop-add-qa'));
  const tune = opt.proposals.find(p => p.id === 'prop-serial-guard');
  const applied = sk.applyTeamProposalWithUndo(team, tune);
  assert.equal(team.limits.maxParallel, 2);
  assert.equal(applied.undoSnapshot.limits.maxParallel, 3);

  const gate = new sk.CuaPermissionGate();
  const blocked = gate.evaluateAction({ sessionKey: 's1', url: 'https://bank.example/payment', summary: 'ödeme yap', explicitUserConsent: true });
  assert.equal(blocked.allowed, false);
  const needs = gate.evaluateAction({ sessionKey: 's1', url: 'https://docs.example.com/api', summary: 'doküman oku' });
  assert.equal(needs.needsApproval, true);
  gate.approveDomain('s1', 'docs.example.com');
  const ok = gate.evaluateAction({ sessionKey: 's1', url: 'https://docs.example.com/api', summary: 'doküman oku' });
  assert.equal(ok.allowed, true);
  assert.equal(gate.auditLog.length, 4);
});

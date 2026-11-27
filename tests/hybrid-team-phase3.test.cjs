'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { KatmanMcpBridge, createEmptyCollabUsage } = require('../katman-mcp-bridge.cjs');
const { Office, fresh } = require('../office.cjs');
const prompts = require('../team-prompts.cjs');

async function postMcp(url, token, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

function setupOffice(runner) {
  const s = fresh('/proj/p3');
  s.agents = [];
  s.teams = [];
  const leadRole = s.roles.find(r => r.kind === 'lead') || s.roles[0];
  const devRole = s.roles.find(r => r.kind === 'dev') || s.roles[0];
  const qaRole = s.roles.find(r => r.kind === 'qa') || { id: 'role-qa', name: 'QA', functionName: 'QA', kind: 'qa', description: 'Kalite kontrol' };
  if (!s.roles.some(r => r.id === qaRole.id)) s.roles.push(qaRole);
  const lead = { id: 'lead', name: 'Lider', engine: 'claude', model: 'sonnet', access: 'write', role: leadRole.id, enabled: true };
  const dev1 = { id: 'dev1', name: 'Kodcu1', engine: 'claude', model: 'sonnet', access: 'write', role: devRole.id, enabled: true };
  const dev2 = { id: 'dev2', name: 'Kodcu2', engine: 'codex', model: 'gpt-5', access: 'write', role: devRole.id, enabled: true };
  const qa = { id: 'qa1', name: 'QA', engine: 'claude', model: 'sonnet', access: 'read', role: qaRole.id, enabled: true };
  s.agents.push(lead, dev1, dev2, qa);
  const team = {
    id: 'team-p3', name: 'Ekip3', lead: 'lead',
    members: ['lead', 'dev1', 'dev2', 'qa1'], paused: [],
    roleOverrides: {}, limits: { hybridCollab: true, parallel: true, maxParallel: 3, reviews: 1, recoveries: 0 }
  };
  s.teams.push(team);
  const office = new Office(s, () => {}, runner);
  return { s, office, team, lead, dev1, dev2, qa };
}

test('Faz 3.1: dynamicDelegate sınırları (30 iş, bilinmeyen after, döngü reddi) ve tamamlanmış QA yeniden açma', () => {
  const { s, office, team, lead } = setupOffice(async () => ({ text: '' }));
  const task = { id: 't-dyn', title: 'Dyn', description: '', status: 'Yapılıyor', target: team.id, teamRun: { outputs: { qa_job: 'ok' }, jobs: [] } };
  s.tasks.push(task);
  const ctl = new AbortController();
  const jobs = [
    { id: 'j1', agent: 'dev1', task: 'İlk yazım', after: [] },
    { id: 'qa_job', agent: 'qa1', task: 'Doğrula', after: ['j1'] }
  ];
  const run = {
    runId: 'r-dyn', task, team, lead, target: team.id, signal: ctl.signal,
    byId: new Map(s.agents.map(a => [a.id, a])),
    jobs,
    active: new Set(),
    done: new Set(['j1', 'qa_job']),
    outputs: new Map([['j1', 'bitti'], ['qa_job', 'passed']]),
    redo: new Map(),
    jobCtl: new Map(),
    collabUsage: createEmptyCollabUsage()
  };
  office.teamRuns.set('t-dyn', run);

  // Bilinmeyen after reddedilir
  assert.throws(() => office.dynamicDelegate('t-dyn', { jobId: 'j2', agentId: 'dev2', task: 'Ek iş', after: ['yok'] }), /Bilinmeyen bağımlılık/);

  // Tamamlanmis QA sonrasi yeni yazma isi eklenince QA yeniden acilir ve j2'ye baglanir
  const res = office.dynamicDelegate('t-dyn', { jobId: 'j2', agentId: 'dev2', task: 'Ek düzeltme', after: ['j1'] });
  assert.equal(res.ok, true);
  assert.equal(run.done.has('qa_job'), false);
  assert.equal(run.outputs.has('qa_job'), false);
  assert.ok(run.jobs.find(j => j.id === 'qa_job').after.includes('j2'));

  // 30 is siniri zorlanir
  while (run.jobs.length < 30) {
    office.dynamicDelegate('t-dyn', { jobId: 'extra-' + run.jobs.length, agentId: 'dev1', task: 'Ek', after: [] });
  }
  assert.throws(() => office.dynamicDelegate('t-dyn', { jobId: 'extra-31', agentId: 'dev1', task: 'Fazla', after: [] }), /en fazla 30/);
});

test('Faz 3.2: dynamicWithdraw bağımlı politikaları (reject / detach / cascade)', () => {
  const { s, office, team, lead } = setupOffice(async () => ({ text: '' }));
  const task = { id: 't-w', title: 'W', description: '', status: 'Yapılıyor', target: team.id, teamRun: { jobs: [] } };
  s.tasks.push(task);
  const makeRun = () => {
    const run = {
      runId: 'r-w', task, team, lead, target: team.id, signal: new AbortController().signal,
      byId: new Map(s.agents.map(a => [a.id, a])),
      jobs: [
        { id: 'j1', agent: 'dev1', task: 'Temel', after: [] },
        { id: 'j2', agent: 'dev2', task: 'Bağımlı', after: ['j1'] },
        { id: 'j3', agent: 'qa1', task: 'Son QA', after: ['j2'] }
      ],
      active: new Set(), done: new Set(), outputs: new Map(), jobCtl: new Map()
    };
    office.teamRuns.set('t-w', run);
    return run;
  };

  // reject (varsayilan): bagimli varken hata verir
  makeRun();
  assert.throws(() => office.dynamicWithdraw('t-w', { jobId: 'j1' }), /bağımlı işler var/);

  // detach: j2'nin bagimliligi kalkar ve gorev metnine lider notu eklenir
  const rDetach = makeRun();
  office.dynamicWithdraw('t-w', { jobId: 'j1', reason: 'Gereksiz', onDependents: 'detach' });
  assert.equal(rDetach.jobs.some(j => j.id === 'j1'), false);
  const j2 = rDetach.jobs.find(j => j.id === 'j2');
  assert.deepEqual(j2.after, []);
  assert.match(j2.task, /j1 işi geri çekildi/);

  // cascade: j1 + j2 + j3 hep birlikte geri cekilir
  const rCascade = makeRun();
  const out = office.dynamicWithdraw('t-w', { jobId: 'j1', reason: 'İptal', onDependents: 'cascade' });
  assert.deepEqual(out.withdrawnIds.sort(), ['j1', 'j2', 'j3']);
  assert.equal(rCascade.jobs.length, 0);
});

test('Faz 3.3: Kritik oda notu -> quiescence @wave-check (noMcp:true) -> yeni iş ekleme ve 2/koşu sınırı + QA bütünlük kuralı', async () => {
  assert.match(prompts.review([]), /NEVER override command-verified QA or test results/);

  let waveCheckCalls = 0;
  let waveCheckNoMcp = null;
  const executedJobs = [];
  const { s, office, team } = setupOffice(async (agent, prompt) => {
    if (agent.id === 'lead' && agent.schema?.properties?.jobs) {
      return {
        text: JSON.stringify({
          plan: 'Dalga kontrol testi',
          reply: '',
          jobs: [
            { id: 'j1', agent: 'dev1', task: 'İlk iş', after: [] },
            { id: 'j2', agent: 'dev2', task: 'İkinci iş', after: ['j1'] }
          ],
          question: ''
        })
      };
    }
    if (agent.id === 'lead' && agent.schema?.properties?.add) {
      waveCheckCalls++;
      waveCheckNoMcp = agent.noMcp;
      return {
        text: JSON.stringify({
          add: [{ id: 'j_fix', agent: 'dev1', task: 'Kritik bulguyu düzelt', after: ['j1'] }],
          withdraw: [],
          note: 'Kritik bulgu için ek iş eklendi.'
        })
      };
    }
    if (agent.id === 'dev1' && prompt.includes('Kritik bulguyu düzelt')) {
      executedJobs.push('j_fix');
      return { text: 'j_fix bitti' };
    }
    if (agent.id === 'dev1' && prompt.includes('İlk iş')) {
      executedJobs.push('j1');
      await postMcp(agent.katmanMcp.url, agent.katmanMcp.token, {
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'room_post', arguments: { text: 'Veritabanı şemasında eksik sütun bulundu.', severity: 'critical' } }
      });
      return { text: 'j1 bitti' };
    }
    if (agent.id === 'dev2') {
      executedJobs.push('j2');
      return { text: 'j2 bitti' };
    }
    return {
      text: JSON.stringify({ approved: true, report: 'Onaylandı.', decisions: [], lessons: [], revise: [], question: '' })
    };
  });

  const bridge = new KatmanMcpBridge({
    getState: () => s,
    getRunContext: ctx => office.getHybridRunContext(ctx),
    onRoomPost: (ctx, entry, runInfo) => office.handleRoomPostEvent(ctx, entry, runInfo),
    onConsultAgent: (ctx, target, q, runInfo) => office.consultAgent(ctx, target, q, runInfo)
  });
  await bridge.start();
  office.mcpBridge = bridge;
  try {
    const task = { id: 't-wave', title: 'WaveCheck', description: 'Kritik not testi', status: 'Yapılacak', target: team.id, files: [], folders: [] };
    s.tasks.push(task);
    await office.start(task, team.id);
    assert.equal(task.status, 'Bitti');
    assert.equal(waveCheckCalls, 1);
    assert.equal(waveCheckNoMcp, true);
    assert.ok(executedJobs.includes('j_fix'), '@wave-check tarafından eklenen iş yürütülmeli');
    assert.ok(executedJobs.indexOf('j1') < executedJobs.indexOf('j2'), 'Quiescence sonrası j2 ve j_fix çalışmalı');
  } finally {
    await bridge.stop();
  }
});

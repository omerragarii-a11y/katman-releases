'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const {
  KatmanMcpBridge,
  HYBRID_MEMBER_TOOLS,
  createEmptyCollabUsage
} = require('../katman-mcp-bridge.cjs');
const { Office, fresh } = require('../office.cjs');

async function postMcp(url, token, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

function makeOfficeWithTeam(runner) {
  const s = fresh('/proj/hybrid');
  s.agents = [];
  s.teams = [];
  const leadRole = s.roles.find(r => r.kind === 'lead') || s.roles[0];
  const devRole = s.roles.find(r => r.kind === 'dev') || s.roles[0];
  const lead = { id: 'lead', name: 'Lider', engine: 'claude', model: 'sonnet', access: 'write', role: leadRole.id, enabled: true };
  const m1 = { id: 'm1', name: 'Kodcu', engine: 'claude', model: 'sonnet', access: 'write', role: devRole.id, enabled: true };
  const m2 = { id: 'm2', name: 'Mimar', engine: 'codex', model: 'gpt-5', access: 'write', role: devRole.id, enabled: true };
  const m3 = { id: 'm3', name: 'GeminiUye', engine: 'gemini', model: '', access: 'write', role: devRole.id, enabled: true };
  const outsider = { id: 'out1', name: 'DisAjan', engine: 'claude', model: 'sonnet', access: 'read', role: devRole.id, enabled: true };
  const pausedAgent = { id: 'p1', name: 'Duraklatilan', engine: 'claude', model: 'sonnet', access: 'read', role: devRole.id, enabled: true };
  s.agents.push(lead, m1, m2, m3, outsider, pausedAgent);
  const team = {
    id: 'team-1', name: 'Ekip', lead: 'lead',
    members: ['lead', 'm1', 'm2', 'm3', 'p1'], paused: ['p1'],
    roleOverrides: {}, limits: { hybridCollab: true, parallel: true, maxParallel: 3, reviews: 1, recoveries: 0 }
  };
  s.teams.push(team);
  const office = new Office(s, () => {}, runner);
  return { s, office, team, lead, m1, m2, m3, outsider, pausedAgent };
}

test('Faz 2.1: ask_agent aynı takım zorunluluğu, meşgul hedef kota yakmama, 2/iş kota, depth=1 (noMcp:true) ve maliyet muhasebesi', async () => {
  const consultCalls = [];
  const { s, office } = makeOfficeWithTeam(async (agent, prompt) => {
    consultCalls.push({ agent, prompt });
    return {
      text: 'Kısa mimari yanıt: auth middleware src/auth.js içinde.',
      usage: { input_tokens: 120, output_tokens: 45 },
      cost: 0.012
    };
  });
  const task = { id: 'task-1', title: 'Auth yenile', description: 'JWT ekle', status: 'Yapılıyor', target: 'team-1' };
  s.tasks.push(task);
  const ctl = new AbortController();
  const collabUsage = createEmptyCollabUsage();
  const run = {
    runId: 'run-1', task, team: s.teams[0], lead: s.agents[0], target: 'team-1',
    signal: ctl.signal, byId: new Map(s.agents.map(a => [a.id, a])),
    jobs: [{ id: 'j1', agent: 'm1', task: 'src/auth.js yaz', after: [] }],
    active: new Set(['j1']), done: new Set(), outputs: new Map(), jobCtl: new Map(),
    collabUsage
  };
  office.teamRuns.set('task-1', run);
  office.runs.set('task-1', { ctl, ids: ['lead', 'm1', 'm2'], budget: { cost: 0, turns: 0 } });

  const bridge = new KatmanMcpBridge({
    getState: () => s,
    getRunContext: ctx => office.getHybridRunContext(ctx),
    onConsultAgent: (ctx, target, q, runInfo) => office.consultAgent(ctx, target, q, runInfo)
  });
  const { url } = await bridge.start();
  try {
    const { token } = bridge.issueTicket({
      agentId: 'm1', teamId: 'team-1', taskId: 'task-1', runId: 'run-1', jobId: 'j1',
      project: s.project, allowedTools: HYBRID_MEMBER_TOOLS
    });

    // Takim disi ajan reddedilir, kota yakmaz
    const outRes = await postMcp(url, token, {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'ask_agent', arguments: { targetAgentId: 'out1', question: 'Nasil?' } }
    });
    assert.equal(outRes.json.result.isError, true);
    assert.equal(collabUsage.totalConsults, 0);

    // Duraklatilmis uye reddedilir, kota yakmaz
    const pausedRes = await postMcp(url, token, {
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'ask_agent', arguments: { targetAgentId: 'p1', question: 'Nasil?' } }
    });
    assert.equal(pausedRes.json.result.isError, true);
    assert.equal(collabUsage.totalConsults, 0);

    // Mesgul hedef hizlica reddedilir ve KOTA YAKMAZ
    office.busy.set('m2', { stage: 'Çalışıyor', task: 'task-1' });
    const busyRes = await postMcp(url, token, {
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'ask_agent', arguments: { targetAgentId: 'm2', question: 'Nasil?' } }
    });
    assert.equal(busyRes.json.result.isError, true);
    assert.match(busyRes.json.result.content[0].text, /başka bir iş yürütüyor/);
    assert.equal(collabUsage.totalConsults, 0);
    office.busy.delete('m2');

    // 1. basarili danisma: read-only, noMcp: true, katmanMcp: null (depth=1 garantisi)
    const ok1 = await postMcp(url, token, {
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'ask_agent', arguments: { targetAgentId: 'm2', question: 'JWT imzası nerede?' } }
    });
    assert.equal(ok1.json.result.isError, undefined);
    assert.equal(consultCalls.length, 1);
    assert.equal(consultCalls[0].agent.access, 'read');
    assert.equal(consultCalls[0].agent.write, false);
    assert.equal(consultCalls[0].agent.noMcp, true);
    assert.equal(consultCalls[0].agent.katmanMcp, null);

    // Maliyet ve token muhasebesi task.metrics + s.usage + budget.cost icine yazilir
    assert.equal(task.metrics.length, 1);
    assert.equal(task.metrics[0].stage, 'consult');
    assert.equal(task.metrics[0].tokens, 165);
    assert.equal(s.usage.m2.tokens, 165);
    assert.ok(office.runs.get('task-1').budget.cost >= 0.012);

    // Tek ID'li consult feed kaydi 'answered' durumuna guncellenmistir
    const consultFeed = s.feed.filter(e => e.type === 'consult');
    assert.equal(consultFeed.length, 1);
    assert.equal(consultFeed[0].status, 'answered');

    // 2. basarili danisma -> 3. danisma j1 kotasini (2/is) asar
    const ok2 = await postMcp(url, token, {
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'ask_agent', arguments: { targetAgentId: 'm2', question: 'Refresh token süresi?' } }
    });
    assert.equal(ok2.json.result.isError, undefined);
    const over = await postMcp(url, token, {
      jsonrpc: '2.0', id: 6, method: 'tools/call',
      params: { name: 'ask_agent', arguments: { targetAgentId: 'm2', question: '3. soru' } }
    });
    assert.equal(over.json.result.isError, true);
    assert.match(over.json.result.content[0].text, /danışma kotası/);
  } finally {
    await bridge.stop();
  }
});

test('Faz 2.2: İptal (stop / proje değişimi) aktif danışmayı anında iptal eder ve geç yanıtı çöpe atar', async () => {
  let abortedObserved = false;
  let resolveSlow;
  const { s, office } = makeOfficeWithTeam((_agent, _prompt, _cwd, signal) => new Promise((res, rej) => {
    signal.addEventListener('abort', () => { abortedObserved = true; rej(Error('aborted')); }, { once: true });
    resolveSlow = () => res({ text: 'Geç gelen yanıt' });
  }));
  const task = { id: 'task-2', title: 'Test', description: '', status: 'Yapılıyor', target: 'team-1' };
  s.tasks.push(task);
  const ctl = new AbortController();
  office.teamRuns.set('task-2', {
    runId: 'run-2', task, team: s.teams[0], lead: s.agents[0], target: 'team-1',
    signal: ctl.signal, byId: new Map(s.agents.map(a => [a.id, a])),
    jobs: [], active: new Set(), done: new Set(), outputs: new Map(), jobCtl: new Map(),
    collabUsage: createEmptyCollabUsage()
  });

  const p = office.consultAgent({ agentId: 'm1', taskId: 'task-2', runId: 'run-2', jobId: 'j1' }, s.agents[2], 'Soru?');
  office.abortAllConsults();
  await assert.rejects(p);
  assert.equal(abortedObserved, true);
  if (resolveSlow) resolveSlow();
});

test('Faz 2.3: UI interleaved-stream tek ID consult yaşam döngüsü ve room-note kartlarını tekilleştirerek render eder', async () => {
  const modUrl = pathToFileURL(path.resolve(__dirname, '../ui/interleaved-stream.js')).href;
  const { buildInterleavedSegments, renderInterleavedTimelineHtml } = await import(modUrl);
  const raw = [
    { id: 'c1', type: 'consult', task: 't1', time: 1000, title: 'Danışma · Kodcu → Mimar', question: 'Şema?', reply: '', status: 'started', jobId: 'j1' },
    { id: 'c1', type: 'consult', task: 't1', time: 1000, title: 'Danışma · Kodcu → Mimar', question: 'Şema?', reply: 'v2 kullan', status: 'answered', durationMs: 4200, jobId: 'j1' },
    { id: 'n1', type: 'room-note', task: 't1', time: 2000, title: 'Ekip notu · Kodcu', detail: 'API kırıldı', severity: 'critical', jobId: 'j1' },
    { id: 'n1', type: 'room-note', task: 't1', time: 2000, title: 'Ekip notu · Kodcu', detail: 'API kırıldı', severity: 'critical', jobId: 'j1' }
  ];
  const { segments } = buildInterleavedSegments(raw, 't1');
  assert.equal(segments.length, 2);
  assert.equal(segments[0].kind, 'consult');
  assert.equal(segments[0].status, 'answered');
  assert.equal(segments[1].kind, 'room-note');
  assert.equal(segments[1].severity, 'critical');

  const html = renderInterleavedTimelineHtml(segments);
  assert.match(html, /il-consult-card is-answered/);
  assert.match(html, /Yanıtlandı/);
  assert.match(html, /v2 kullan/);
  assert.match(html, /il-room-note is-critical/);
  assert.match(html, /Kritik/);
  assert.match(html, /API kırıldı/);
});

test('Faz 2.4: İki paralel üye + oda notu + danışma + <team_notes type="data-only"> aktarımı + Gemini hariç tutma uçtan uca akış', async () => {
  const seenPrompts = new Map();
  let bridge;
  const { s, office, team } = makeOfficeWithTeam(async (agent, prompt) => {
    seenPrompts.set(agent.id + ':' + (seenPrompts.size), { agent, prompt });
    if (agent.id === 'lead' && agent.schema?.properties?.jobs) {
      return {
        text: JSON.stringify({
          plan: 'Hibrit ekip testi',
          reply: '',
          jobs: [
            { id: 'j1', agent: 'm1', task: 'API tasarla', after: [] },
            { id: 'j2', agent: 'm3', task: 'Gemini döküman yaz', after: [] },
            { id: 'j3', agent: 'm2', task: 'Entegre et', after: ['j1', 'j2'] }
          ],
          question: ''
        })
      };
    }
    if (agent.id === 'm1') {
      // m1 gercek MCP koprusune room_post atar
      assert.ok(agent.katmanMcp?.token, 'Claude üyesine katmanMcp bileti verilmiş olmalı');
      await postMcp(agent.katmanMcp.url, agent.katmanMcp.token, {
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'room_post', arguments: { text: 'Endpoint /v2/login olarak güncellendi.', severity: 'info' } }
      });
      return { text: 'j1 tamamlandı.' };
    }
    if (agent.id === 'm3') {
      // Gemini uyesine katmanMcp verilmez ve team_status istemi eklenmez
      assert.equal(agent.katmanMcp, undefined);
      assert.ok(!prompt.includes('team_status'));
      return { text: 'j2 tamamlandı.' };
    }
    if (agent.id === 'm2') {
      // j3, j1'in yazdigi oda notunu <team_notes type="data-only"> icinde alir
      assert.ok(prompt.includes('<team_notes type="data-only">'));
      assert.ok(prompt.includes('/v2/login'));
      return { text: 'j3 tamamlandı.' };
    }
    return {
      text: JSON.stringify({ approved: true, report: 'Tüm işler uyumlu tamamlandı.', decisions: [], lessons: [], revise: [], question: '' })
    };
  });

  bridge = new KatmanMcpBridge({
    getState: () => s,
    getRunContext: ctx => office.getHybridRunContext(ctx),
    onRoomPost: (ctx, entry, runInfo) => office.handleRoomPostEvent(ctx, entry, runInfo),
    onConsultAgent: (ctx, target, q, runInfo) => office.consultAgent(ctx, target, q, runInfo)
  });
  await bridge.start();
  office.mcpBridge = bridge;
  try {
    const task = { id: 'task-e2e', title: 'Login v2', description: 'API + entegrasyon', status: 'Yapılacak', target: team.id, files: [], folders: [] };
    s.tasks.push(task);
    await office.start(task, team.id);
    assert.equal(task.status, 'Bitti');
    assert.equal(bridge.tickets.size, 0, 'Koşu sonunda tüm MCP biletleri iptal edilmeli');
    assert.ok(s.feed.some(e => e.type === 'room-note' && e.detail.includes('/v2/login')));
  } finally {
    await bridge.stop();
  }
});

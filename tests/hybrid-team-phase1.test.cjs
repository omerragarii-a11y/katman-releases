'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  KatmanMcpBridge,
  HYBRID_MEMBER_TOOLS,
  HYBRID_LIMITS,
  createEmptyCollabUsage,
  pruneRoomMessages
} = require('../katman-mcp-bridge.cjs');
const {
  invocation,
  supportsTeamMcp,
  writeEphemeralMcpConfig,
  cleanupStaleMcpFiles
} = require('../engine.cjs');
const { SessionPool, sessionSignature } = require('../session-pool.cjs');
const { Office, fresh, restoreCheckpoint } = require('../office.cjs');
const taskOps = require('../actions/task-ops.cjs');

async function reqMcp(url, { method = 'POST', token = '', body = undefined } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, text, json };
}

test('Faz 1.1: HTTP /mcp sözleşmesi (GET 405, DELETE 204, notifications 202, protocolVersion, isError)', async () => {
  const state = { project: '/proj/a', tasks: [], agents: [], teams: [], roomMessages: [] };
  const bridge = new KatmanMcpBridge({ getState: () => state });
  const { url } = await bridge.start();
  try {
    const getRes = await reqMcp(url, { method: 'GET' });
    assert.equal(getRes.status, 405);

    const { token } = bridge.issueTicket({
      sessionKey: 'team:t1:m1',
      access: 'write',
      agentId: 'm1',
      teamId: 't1',
      taskId: 'task-1',
      runId: 'run-1',
      project: '/proj/a',
      allowedTools: HYBRID_MEMBER_TOOLS
    });

    const init = await reqMcp(url, {
      token,
      body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }
    });
    assert.equal(init.status, 200);
    assert.equal(init.json.result.protocolVersion, '2025-03-26');

    const notif = await reqMcp(url, {
      token,
      body: { jsonrpc: '2.0', method: 'notifications/initialized', params: {} }
    });
    assert.equal(notif.status, 202);

    // Hybrid bilet yalniz 3 araci gorur.
    const list = await reqMcp(url, { token, body: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
    const names = list.json.result.tools.map(t => t.name).sort();
    assert.deepEqual(names, ['ask_agent', 'room_post', 'team_status']);

    // Izin verilmeyen araclar reddedilir.
    for (const forbidden of ['kanban_list', 'kanban_claim', 'team_delegate', 'team_withdraw', 'decision_ask', 'permission_request']) {
      const denied = await reqMcp(url, {
        token,
        body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: forbidden, arguments: {} } }
      });
      assert.match(denied.json.error.message, /Erişim reddedildi/);
    }

    // Gecerli aracta alan hatasi (bos metin) MCP isError: true olarak doner.
    const badRoom = await reqMcp(url, {
      token,
      body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'room_post', arguments: { text: '' } } }
    });
    assert.equal(badRoom.status, 200);
    assert.equal(badRoom.json.result.isError, true);

    // DELETE 204
    const delRes = await reqMcp(url, { method: 'DELETE', token });
    assert.equal(delRes.status, 204);
  } finally {
    await bridge.stop();
  }
});

test('Faz 1.2: Bilet TTL, revokeRun, proje/runId izolasyonu, team_status 3 dosya ayrımı ve room_post kota + secrets.redact', async () => {
  const state = {
    project: '/proj/a',
    tasks: [{ id: 'task-1', title: 'API', status: 'Yapılıyor', target: 'team-1' }],
    agents: [
      { id: 'lead', name: 'Lider', enabled: true },
      { id: 'm1', name: 'Kodcu', enabled: true },
      { id: 'm2', name: 'Testci', enabled: true }
    ],
    teams: [{ id: 'team-1', lead: 'lead', members: ['lead', 'm1', 'm2'], paused: [] }],
    roomMessages: []
  };
  const usage = createEmptyCollabUsage();
  let activeRunId = 'run-1';
  const postedEvents = [];
  const bridge = new KatmanMcpBridge({
    getState: () => state,
    getRunContext: ctx => {
      if (ctx.taskId !== 'task-1' || ctx.runId !== activeRunId) return null;
      return {
        project: '/proj/a',
        runId: activeRunId,
        teamId: 'team-1',
        collabUsage: usage,
        jobs: [
          { id: 'j1', agentId: 'm1', agentName: 'Kodcu', status: 'active', after: [] },
          { id: 'j2', agentId: 'm2', agentName: 'Testci', status: 'pending', after: ['j1'] }
        ],
        plannedFiles: ['src/auth.js', 'tests/auth.test.js'],
        reservedFiles: ['src/auth.js'],
        observedChangedFiles: ['src/token.js']
      };
    },
    onRoomPost: (_ctx, entry) => postedEvents.push(entry)
  });
  const { url } = await bridge.start();
  try {
    // TTL dolmus bilet 401 doner.
    const expired = bridge.issueTicket({
      agentId: 'm1', teamId: 'team-1', taskId: 'task-1', runId: 'run-1', project: '/proj/a',
      allowedTools: HYBRID_MEMBER_TOOLS
    });
    expired.expiresAt = Date.now() - 10;
    const expRes = await reqMcp(url, { token: expired.token, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    assert.equal(expRes.status, 401);

    const { token } = bridge.issueTicket({
      agentId: 'm1', teamId: 'team-1', taskId: 'task-1', runId: 'run-1', project: '/proj/a',
      jobId: 'j1', allowedTools: HYBRID_MEMBER_TOOLS
    });

    // team_status 3 ayri dosya listesi dondurur.
    const stRes = await reqMcp(url, { token, body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'team_status', arguments: {} } } });
    const sc = stRes.json.result.structuredContent;
    assert.deepEqual(sc.files.plannedFiles, ['src/auth.js', 'tests/auth.test.js']);
    assert.deepEqual(sc.files.reservedFiles, ['src/auth.js']);
    assert.deepEqual(sc.files.observedChangedFiles, ['src/token.js']);

    // room_post secrets.redact uygular ve job kotasini (4) uygular.
    const secretNote = 'Token sk-1234567890abcdef1234567890abcdef bulundu';
    const post1 = await reqMcp(url, {
      token,
      body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'room_post', arguments: { text: secretNote, severity: 'warning' } } }
    });
    assert.equal(post1.json.result.isError, undefined);
    assert.ok(!state.roomMessages[0].text.includes('sk-1234567890abcdef1234567890abcdef'));
    assert.equal(postedEvents.length, 1);

    // 2., 3., 4. notlar gecer, 5. not ayni j1 isinde reddedilir.
    for (let i = 2; i <= HYBRID_LIMITS.maxRoomPostsPerJob; i++) {
      const r = await reqMcp(url, { token, body: { jsonrpc: '2.0', id: 10 + i, method: 'tools/call', params: { name: 'room_post', arguments: { text: 'Not ' + i } } } });
      assert.equal(r.json.result.isError, undefined);
    }
    const overJob = await reqMcp(url, { token, body: { jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'room_post', arguments: { text: 'Not 5' } } } });
    assert.equal(overJob.json.result.isError, true);
    assert.match(overJob.json.result.content[0].text, /oda notu kotası/);

    // Yeni kosuda (runId degisince) eski kosunun bileti reddedilir.
    activeRunId = 'run-2';
    const stale = await reqMcp(url, { token, body: { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'team_status', arguments: {} } } });
    assert.equal(stale.json.result.isError, true);
    assert.match(stale.json.result.content[0].text, /aktif değil/);

    // revokeRun bileti tamamen siler (401).
    bridge.revokeRun('run-1');
    const afterRevoke = await reqMcp(url, { token, body: { jsonrpc: '2.0', id: 22, method: 'tools/list' } });
    assert.equal(afterRevoke.status, 401);
  } finally {
    await bridge.stop();
  }
});

test('Faz 1.3: roomMessages saklama budaması ve deleteTask / deleteTasks temizliği', async () => {
  const list = [];
  for (let i = 0; i < 55; i++) list.push({ id: 'a' + i, taskId: 't1', time: i, text: 'x' });
  for (let i = 0; i < 5; i++) list.push({ id: 'b' + i, taskId: 't2', time: 100 + i, text: 'y' });
  const pruned = pruneRoomMessages(list);
  assert.equal(pruned.filter(x => x.taskId === 't1').length, HYBRID_LIMITS.maxRoomMessagesPerTask);
  assert.equal(pruned.filter(x => x.taskId === 't2').length, 5);

  const s = {
    tasks: [{ id: 't1', title: 'A', status: 'Bitti' }, { id: 't2', title: 'B', status: 'Bitti' }, { id: 't3', title: 'C', status: 'Bitti' }],
    messages: [], feed: [], reports: [], decisions: [],
    roomMessages: [{ id: 'r1', taskId: 't1' }, { id: 'r2', taskId: 't2' }, { id: 'r3', taskId: 't3' }]
  };
  const K = {
    s,
    office: { runs: new Map() },
    normalChat: null,
    changed() {},
    snapshot() { return s; },
    save() {},
    clearQuota() {},
    planBulkTaskDelete: (tasks, ids) => ({
      toDelete: tasks.filter(t => ids.includes(t.id)),
      remaining: tasks.filter(t => !ids.includes(t.id)),
      skippedRunning: [],
      skippedMissing: []
    })
  };
  const ops = taskOps.create(K);
  await ops.deleteTask({ id: 't1' }, s, 'deleteTask');
  assert.deepEqual(s.roomMessages.map(m => m.taskId), ['t2', 't3']);
  await ops.deleteTasks({ ids: ['t2'] }, s, 'deleteTasks');
  assert.deepEqual(s.roomMessages.map(m => m.taskId), ['t3']);
});

test('Faz 1.4: Motor MCP enjeksiyonu (token argv dışı, noMcp:true kapalı, Gemini hariç, temp temizliği ve SessionPool imzası)', () => {
  assert.equal(supportsTeamMcp('claude'), true);
  assert.equal(supportsTeamMcp('codex'), true);
  assert.equal(supportsTeamMcp('opencode'), true);
  assert.equal(supportsTeamMcp('gemini'), false);

  const secretToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const katmanMcp = { url: 'http://127.0.0.1:43210/mcp', token: secretToken, tmpDir: os.tmpdir() };

  // Claude: token flags'te yok, mcpConfigFileData + MCP_TOOL_TIMEOUT var
  const cl = invocation({ engine: 'claude', access: 'write', katmanMcp }, 'merhaba', '/proj');
  assert.ok(!cl.flags.join(' ').includes(secretToken));
  assert.equal(cl.extraEnv.MCP_TOOL_TIMEOUT, '120000');
  assert.equal(cl.mcpConfigFileData.mcpServers.katman_team.headers.Authorization, 'Bearer ' + secretToken);

  // Codex: bearer_token_env_var + extraEnv.KATMAN_MCP_TOKEN + tool_timeout_sec=120, token flags'te yok
  const cx = invocation({ engine: 'codex', access: 'write', katmanMcp }, 'merhaba', '/proj');
  assert.ok(!cx.flags.join(' ').includes(secretToken));
  assert.equal(cx.extraEnv.KATMAN_MCP_TOKEN, secretToken);
  assert.ok(cx.flags.some(f => f.includes('bearer_token_env_var="KATMAN_MCP_TOKEN"')));
  assert.ok(cx.flags.some(f => f.includes('tool_timeout_sec=120')));

  // OpenCode: OPENCODE_CONFIG_CONTENT icinde katman_team
  const oc = invocation({ engine: 'opencode', access: 'write', katmanMcp }, 'merhaba', '/proj');
  assert.ok(!oc.flags.join(' ').includes(secretToken));
  const ocCfg = JSON.parse(oc.extraEnv.OPENCODE_CONFIG_CONTENT);
  assert.equal(ocCfg.mcp.katman_team.headers.Authorization, 'Bearer ' + secretToken);

  // Gemini: enjekte edilmez
  const gm = invocation({ engine: 'gemini', access: 'write', katmanMcp }, 'merhaba', '/proj');
  assert.ok(!gm.flags.join(' ').includes(secretToken));
  assert.equal(gm.mcpConfigFileData, null);

  // noMcp: true tum motorlarda enjeksiyonu kapatir
  for (const eng of ['claude', 'codex', 'opencode']) {
    const res = invocation({ engine: eng, access: 'read', noMcp: true, katmanMcp }, 'soru', '/proj');
    assert.equal(res.mcpConfigFileData, null);
    assert.equal(res.extraEnv?.KATMAN_MCP_TOKEN, undefined);
    assert.ok(!String(res.extraEnv?.OPENCODE_CONFIG_CONTENT || '').includes('katman_team'));
  }

  // Temp MCP config yazimi ve eski dosya temizligi
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-mcp-test-'));
  try {
    const file = writeEphemeralMcpConfig(cl.mcpConfigFileData, tmpDir);
    assert.ok(fs.existsSync(file));
    const removed = cleanupStaleMcpFiles(tmpDir);
    assert.equal(removed, 1);
    assert.ok(!fs.existsSync(file));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // SessionPool imzasi katmanMcp degisince degisir
  const sigWithout = sessionSignature({ id: 'm1', engine: 'claude', model: 'sonnet', access: 'write' }, '/proj');
  const sigWith = sessionSignature({ id: 'm1', engine: 'claude', model: 'sonnet', access: 'write', katmanMcp }, '/proj');
  assert.notEqual(sigWithout, sigWith);

  // SessionPool closeEntry gecici MCP dosyasini siler
  const pool = new SessionPool();
  const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-pool-mcp-'));
  try {
    const f = writeEphemeralMcpConfig(cl.mcpConfigFileData, tmpDir2);
    pool.warm.set('k1', { key: 'k1', tempFiles: [f], proc: { pid: null, kill() {} }, rejectReady() {} });
    pool.closeEntry('k1');
    assert.ok(!fs.existsSync(f));
  } finally {
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  }
});

test('Faz 1.5: Checkpoint restore runId ve collabUsage korur (Devam Et vs Yeniden Başlat ayrımı)', () => {
  const s = fresh('/proj/a');
  const lead = { id: 'lead', name: 'Lider', engine: 'claude', model: '', access: 'write', role: s.roles[0].id, enabled: true };
  const m1 = { id: 'm1', name: 'Kodcu', engine: 'claude', model: '', access: 'write', role: s.roles[0].id, enabled: true };
  const byId = new Map([[lead.id, lead], [m1.id, m1]]);
  const saved = {
    plan: 'Plan',
    runId: 'run-persisted-1',
    collabUsage: {
      runNotes: 3,
      runConsults: 2,
      byJob: { j1: { notes: 3, consults: 2 } }
    },
    jobs: [{ id: 'j1', agent: 'm1', task: 'Kod yaz', after: [] }],
    outputs: {}
  };
  const restored = restoreCheckpoint(saved, byId, lead);
  assert.equal(restored.runId, 'run-persisted-1');
  assert.equal(restored.collabUsage.runNotes, 3);
  assert.equal(restored.collabUsage.byJob.j1.consults, 2);
});

test('Bilet kayan TTL: setActiveJob süreyi tazeler, süresi dolmuş bileti diriltmez', () => {
  const bridge = new KatmanMcpBridge({ getState: () => ({}) });
  const t0 = Date.now();
  const ticket = bridge.issueTicket({ agentId: 'm1', runId: 'run-ttl', allowedTools: HYBRID_MEMBER_TOOLS, ttlMs: 10000 });
  bridge.setActiveJob(ticket.token, 'j1', t0 + 8000);
  assert.equal(ticket.jobId, 'j1');
  assert.ok(ticket.expiresAt >= t0 + 18000, 'iş başlangıcı TTL\'i tazelemeli');
  assert.ok(bridge.authenticate('Bearer ' + ticket.token));

  const old = bridge.issueTicket({ agentId: 'm2', runId: 'run-ttl', ttlMs: 1000 });
  bridge.setActiveJob(old.token, 'j2', Date.now() + 5000);
  assert.equal(bridge.tickets.has(old.token), false, 'süresi dolan bilet silinmeli');
  assert.equal(old.jobId, '');
});

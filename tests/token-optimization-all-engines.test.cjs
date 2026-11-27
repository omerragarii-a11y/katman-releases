'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { invocation, computeSmartLeanDisabled, SUBAGENTS_OFF } = require('../engine.cjs');
const { sessionSignature, buildWarmCodexFlags } = require('../session-pool.cjs');
const cp = require('../compaction-checkpoint.cjs');
const { buildContinuityContext } = require('../continuity.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');
const { CouncilManager } = require('../council.cjs');
const memory = require('../memory.cjs');

test('Tüm 4 motor (Claude, Codex, Antigravity/Gemini, OpenCode): schema ve noMcp turlarında MCP, beceri ve alt ajan yükü kesilir', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-tok-eng-'));
  // Claude Code içinden çalışınca bu değişken miras gelir ve engine extraEnv'e eklemez; testi ortamdan bağımsız tut.
  const prevTraffic = process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC;
  delete process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC;
  t.after(() => { if (prevTraffic !== undefined) process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = prevTraffic; });
  try {
    // 1. Claude: --strict-mcp-config {"mcpServers":{}}, --disable-slash-commands, --setting-sources project,local, Agent/Task kapalı
    const claudeSchema = invocation({ engine: 'claude', access: 'read', normalChat: true, schema: { type: 'object' } }, 'plan', dir);
    assert.ok(claudeSchema.flags.includes('--strict-mcp-config'));
    const mcpIdx = claudeSchema.flags.indexOf('--mcp-config');
    assert.ok(mcpIdx >= 0);
    assert.deepEqual(JSON.parse(claudeSchema.flags[mcpIdx + 1]), { mcpServers: {} });
    assert.ok(claudeSchema.flags.includes('--disable-slash-commands'));
    assert.ok(claudeSchema.flags.includes('--setting-sources'));
    const denyIdx = claudeSchema.flags.indexOf('--disallowedTools');
    assert.ok(denyIdx >= 0 && claudeSchema.flags.slice(denyIdx).includes('Agent'));
    assert.equal(claudeSchema.extraEnv.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1');

    // Claude noMcp: aynı sert izolasyon
    const claudeNoMcp = invocation({ engine: 'claude', access: 'read', normalChat: true, noMcp: true }, 'özet', dir);
    assert.ok(claudeNoMcp.flags.includes('--strict-mcp-config'));
    assert.ok(claudeNoMcp.flags.includes('--disable-slash-commands'));

    // 2. Gemini / Antigravity: schema ve noMcp turlarında --disable-slash-commands eklenir
    const gemSchema = invocation({ engine: 'gemini', access: 'read', schema: { type: 'object' } }, 'plan', dir);
    assert.ok(gemSchema.flags.includes('--disable-slash-commands'));
    const gemNoMcp = invocation({ engine: 'gemini', access: 'read', noMcp: true }, 'özet', dir);
    assert.ok(gemNoMcp.flags.includes('--disable-slash-commands'));

    // 3. OpenCode: schema / noMcp turlarında plugin: [] ve task: deny uygulanır
    const ocSchema = invocation({ engine: 'opencode', access: 'read', schema: { type: 'object' } }, 'plan', dir);
    const ocCfg = JSON.parse(ocSchema.extraEnv.OPENCODE_CONFIG_CONTENT);
    assert.deepEqual(ocCfg.plugin, []);
    assert.equal(ocCfg.permission.task, 'deny');

    // 4. Codex: features.multi_agent=false + warm app-server -c bayrak aktarımı
    const codexWarm = buildWarmCodexFlags({ engine: 'codex', access: 'write', effort: 'medium', webMode: 'off', noMcp: true }, dir);
    assert.ok(codexWarm.flags.includes('features.multi_agent=false'));
    assert.ok(codexWarm.flags.includes('web_search="disabled"'));
    assert.ok(codexWarm.flags.includes('model_reasoning_effort="medium"'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('computeSmartLeanDisabled ağır MCP sunucularını ayıklar, tasarruf araçlarını korur; NormalChatManager yeni sohbete akıllı varsayılanı uygular', () => {
  const inv = { mcp: ['codegraph', 'graft', 'codebase-memory-mcp', 'context-mode', 'token-savior', 'rea', 'blender', 'testsprite', 'context7', 'my.dot'] };
  const claudeLean = computeSmartLeanDisabled('claude', inv);
  assert.ok(claudeLean.includes('mcp:rea'));
  assert.ok(claudeLean.includes('mcp:blender'));
  assert.ok(claudeLean.includes('mcp:testsprite'));
  for (const keep of ['codegraph', 'graft', 'codebase-memory-mcp', 'context-mode', 'token-savior', 'context7']) {
    assert.ok(!claudeLean.includes('mcp:' + keep), keep + ' tasarruf/yardımcı MCP açık kalmalı');
  }
  assert.ok(claudeLean.includes('mcp:lazy'), 'Claude varsayılanında Lazy MCP açık olmalı');
  assert.ok(claudeLean.includes(SUBAGENTS_OFF), 'Claude varsayılanında alt ajan kota koruması açık olmalı');

  const codexLean = computeSmartLeanDisabled('codex', inv);
  assert.ok(codexLean.includes('mcp:rea'));
  assert.ok(!codexLean.includes('mcp:my.dot'), 'Codex noktalı MCP adlarını kapatmaya çalışmamalı');
  assert.ok(!codexLean.includes(SUBAGENTS_OFF));

  assert.deepEqual(computeSmartLeanDisabled('claude', { mcp: [] }), [], 'envanter boşsa varsayılan boş kalmalı');
  assert.deepEqual(computeSmartLeanDisabled('claude', { installed: true, mcp: [] }), [SUBAGENTS_OFF], 'kurulu Claude boş MCP ile bile alt ajan korumasını açmalı');

  const state = { project: '', normalChats: [] };
  const mgr = new NormalChatManager(() => state, () => {}, async () => ({ text: 'ok' }), {
    getEngineData: () => ({
      claude: { installed: true, models: [{ id: 'claude-opus-5-5' }], mcp: ['codegraph', 'graft', 'rea'] }
    })
  });
  const autoChat = mgr.create({ engine: 'claude' });
  assert.ok(autoChat.disabled.includes('mcp:rea'));
  assert.ok(!autoChat.disabled.includes('mcp:graft'), 'graft tasarruf MCP açık kalmalı');
  assert.ok(autoChat.disabled.includes('mcp:lazy'));
  assert.ok(autoChat.disabled.includes(SUBAGENTS_OFF));

  // Kullanıcının kayıtlı özel varsayılanı varsa ezilmez
  const customChat = mgr.create({ engine: 'claude' }, { disabledByEngine: { claude: [] } });
  assert.deepEqual(customChat.disabled, []);
});

test('compaction-checkpoint varsayılan olarak yerel (0 token) çalışır; model seçilirse MCP/skill/alt ajan kapalı çağırır', async () => {
  assert.equal(cp.DEFAULTS.normal, 'local');
  assert.equal(cp.DEFAULTS.team, 'local');

  let called = false;
  const msgs = [{ role: 'user', text: 'A işi' }, { role: 'assistant', text: 'B bitti' }];
  const defRes = await cp.createCheckpoint({ messages: msgs, agent: { engine: 'claude' }, runFn: async () => { called = true; return { text: 'x' }; } });
  assert.equal(called, false);
  assert.equal(defRes.source, 'local');

  let seenAgent = null;
  await cp.createCheckpoint({
    settings: { normal: 'agent' },
    messages: msgs,
    agent: { engine: 'claude', model: 'claude-opus-5-5' },
    runFn: async agent => { seenAgent = agent; return { text: 'Hedef: tamam' }; }
  });
  assert.equal(seenAgent.noMcp, true);
  assert.ok(seenAgent.disabled.includes('mcp:*'));
  assert.ok(seenAgent.disabled.includes('skills:*'));
  assert.ok(seenAgent.disabled.includes('context:user'));
  assert.ok(seenAgent.disabled.includes('subagents:off'));
});

test('Bireysel Ajan ve Ekip Modu devam turlarında aynı hafıza notlarını tekrar enjekte etmez ve planTeam/recoverJobs noMcp kullanır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-tok-office-'));
  try {
    memory.action(root, 'init', {});
    memory.action(root, 'add', { title: 'Önbellek Kuralı', body: 'Önbellek önekini bozma ve token koru.' });
    const s = fresh(root);
    const solo = s.agents[3];
    s.teams[0].members = s.teams[0].members.filter(x => x !== solo.id);
    const seen = [];
    const office = new Office(s, () => {}, async (agent, prompt) => {
      seen.push({ agent, prompt });
      return { text: 'Tamamlandı', sessionId: 'solo-sess-1234567890' };
    });

    await office.start({ id: 's1', title: 'Önbellek görevi 1', description: 'Önbellek kuralını kontrol et', files: [] }, solo.id);
    await office.start({ id: 's2', title: 'Önbellek görevi 2', description: 'Önbellek kuralına göre devam et', files: [] }, solo.id);
    assert.match(seen[0].prompt, /Shared project reference notes/);
    assert.ok(!seen[1].prompt.includes('Shared project reference notes'), 'devam eden bireysel oturumda aynı hafıza notu tekrarlanmamalı');

    // Ekip planlama turunda noMcp: true gider
    const team = s.teams[0];
    const teamSeen = [];
    const teamOffice = new Office(s, () => {}, async agent => {
      teamSeen.push({ id: agent.id, schema: Boolean(agent.schema), noMcp: Boolean(agent.noMcp) });
      return { text: JSON.stringify({ reply: 'Doğrudan yanıtlandı.' }) };
    });
    await teamOffice.start({ id: 'tm1', title: 'Kısa soru', description: 'Merhaba', depth: 'hızlı', files: [] }, team.id);
    assert.equal(teamSeen[0].schema, true);
    assert.equal(teamSeen[0].noMcp, true, 'planTeam şema turu MCP başlatmamalı');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('continuity.cjs aktif native oturumda "devam et" için son raporu tekrar enjekte etmez ama sıkıştırma sonrası korur', () => {
  const msgs = [
    { role: 'user', text: 'Plan çıkar', time: 1 },
    { role: 'assistant', text: '### Plan\n1. Birinci\n2. İkinci\n3. Üçüncü', time: 2 },
    { role: 'user', text: '1. maddeyi yap', time: 3 },
    { role: 'assistant', text: '1. madde tamamlandı.\n\nEK_DETAY_BLOKU_XYZ', time: 4 }
  ];
  const liveNative = buildContinuityContext({ userText: '2. maddeden devam et', messages: msgs, hasNativeSession: true, compacted: false, idleMs: 5000 });
  assert.match(liveNative, /2\.\s+\[BURADAN DEVAM ET\]/);
  assert.ok(!liveNative.includes('EK_DETAY_BLOKU_XYZ'), 'aktif yerel oturumda son rapor gövdesi yinelenmemeli');

  const afterCompact = buildContinuityContext({ userText: '2. maddeden devam et', messages: msgs, hasNativeSession: true, compacted: true, idleMs: 5000 });
  assert.match(afterCompact, /EK_DETAY_BLOKU_XYZ/, 'sıkıştırma sonrası son rapor bağlamı korunmalı');
});

test('Council tüm turlarda alt ajanları kapatır ve hızlı modda noMcp uygular; memory.cjs ham JSON planı not olarak ayıklamaz ve MEMORY.md gövdesini sınırlar', async () => {
  const state = { project: 'C:/proje', councils: [] };
  const specs = [];
  const mgr = new CouncilManager({
    getState: () => state,
    changed: () => {},
    runner: async spec => { specs.push(spec); return { text: 'Plan\nKARAR: KATILIYORUM', sessionId: spec.engine + '-1' }; }
  });
  const c = mgr.create({ topic: 'Mimari', participants: [{ engine: 'claude' }, { engine: 'codex' }], contextOptions: { deepInspect: false } });
  await mgr.start(c.id).promise;
  assert.ok(specs.every(sp => Array.isArray(sp.disabled) && sp.disabled.includes('subagents:off')));
  assert.ok(specs.every(sp => sp.noMcp === true));

  // sessionSignature noMcp ve lazyMcp farkını ayırt eder
  assert.notEqual(
    sessionSignature({ engine: 'claude', noMcp: false }, 'C:/p'),
    sessionSignature({ engine: 'claude', noMcp: true }, 'C:/p')
  );

  // memory.cjs ham JSON ekip planını not olarak ayıklamaz ve MEMORY.md'de tek notu 1200 karakterle sınırlar
  assert.deepEqual(memory.extractNotes(JSON.stringify({ plan: 'Karar: sahte', jobs: [] })), []);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-tok-mem-'));
  try {
    memory.action(root, 'init', {});
    memory.action(root, 'add', { title: 'Uzun Not', body: 'A'.repeat(4000) });
    const md = fs.readFileSync(path.join(root, 'Katman Office', 'hafiza', 'MEMORY.md'), 'utf8');
    assert.ok(md.length < 1500, 'MEMORY.md tek notta şişmemeli');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Bahçıvan noMcp/kapalı beceriyle çalışır ve AutoCompact 4 saatten eski terk edilmiş sohbetlerde soğuk /compact yakmaz', async () => {
  const gardener = require('../gardener.cjs');
  const { AutoCompactManager, MAX_STALE_AUTO_COMPACT_MS } = require('../auto-compact.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-gardener-tok-'));
  try {
    memory.action(root, 'init', {});
    memory.action(root, 'add', { title: 'Not 1', body: 'Detay 1' });
    memory.action(root, 'add', { title: 'Not 2', body: 'Detay 2' });
    let seenAgent = null;
    await gardener.analyze(root, root, async agent => {
      seenAgent = agent;
      return { text: '{"merge":[],"compact":[],"archive":[],"tag":[],"redact":[]}' };
    }, { engine: 'claude' });
    assert.equal(seenAgent.noMcp, true);
    assert.ok(seenAgent.disabled.includes('mcp:*'));
    assert.ok(seenAgent.disabled.includes('skills:*'));
    assert.ok(seenAgent.disabled.includes('subagents:off'));

    // 6 saat önce terk edilmiş eski sohbet (yüksek bağlam uyarısı yok) açılışta soğuk /compact tetiklememeli
    const now = 1_800_000_000_000;
    let compacted = 0;
    const oldChat = {
      id: 'old-1',
      engine: 'claude',
      nativeSessionId: 'sess-ancient-1234',
      messages: [
        { id: 'u1', role: 'user', text: 'eski', time: now - MAX_STALE_AUTO_COMPACT_MS - 60_000 },
        { id: 'a1', role: 'assistant', text: 'yanıt', running: false, time: now - MAX_STALE_AUTO_COMPACT_MS - 30_000 }
      ]
    };
    const mgr = new AutoCompactManager({
      getOffice: () => ({ s: { project: root, normalChats: [oldChat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() }),
      getNormalChat: () => ({ isRunning: () => false, workdir: () => root }),
      compactFn: async () => { compacted++; return { ok: true, confirmed: true, sessionId: 'sess-ancient-1234' }; },
      nowFn: () => now
    });
    await mgr.tick(now);
    assert.equal(compacted, 0, '4 saatten eski terk edilmiş sohbette arka planda soğuk /compact çalışmamalı');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

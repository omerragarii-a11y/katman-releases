const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const loadCtx = () => import(pathToFileURL(path.resolve(__dirname, '../ui/context-inspector.js')).href);
const loadNormal = () => import(pathToFileURL(path.resolve(__dirname, '../ui/normal-chat-view.js')).href);
const loadChat = () => import(pathToFileURL(path.resolve(__dirname, '../ui/chat-view.js')).href);

test('contextWindowFor motor ve modele göre doğru bağlam penceresi döndürür', async () => {
  const { contextWindowFor, fmtTokens } = await loadCtx();
  assert.equal(contextWindowFor('antigravity', 'gemini-4-neon-high'), 1_000_000);
  assert.equal(contextWindowFor('claude', 'claude-opus-4-6'), 1_000_000);
  assert.equal(contextWindowFor('claude', 'claude-opus-4-5'), 200_000);
  assert.equal(contextWindowFor('codex', 'gpt-5.4'), 400_000);
  assert.equal(fmtTokens(136600), '137K');
  assert.equal(fmtTokens(17100), '17.1K');
  assert.equal(fmtTokens(1_000_000), '1M');
});

test('computeContextSnapshot ve contextInspectorHtml Normal CLI, Bireysel ve Ekip modlarında gerçek verilerle çalışır', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { computeContextSnapshot, contextInspectorHtml } = await loadCtx();
  const { normalChatView } = await loadNormal();
  const { chatView } = await loadChat();

  const state = {
    project: 'C:\\proj\\katman',
    projects: [{ id: 'p1', name: 'Katman', folder: 'C:\\proj\\katman' }],
    engines: {
      gemini: { installed: true, auth: 'Bağlı', mcp: ['codebase-memory-mcp', 'codegraph'], skills: [{ name: 'frontend-design' }, { name: 'clean-code' }], plugins: ['katman-pack'], models: [] },
      claude: { installed: true, auth: 'Bağlı', mcp: ['context7', 'codebase-memory-mcp', 'codegraph'], skills: [{ name: 'tdd' }], plugins: [], models: [] },
      codex: { installed: true, auth: 'Bağlı', mcp: ['codegraph'], skills: [], plugins: [], models: [] }
    },
    agents: [
      { id: 'a1', name: 'Lider', engine: 'claude', model: 'claude-opus-4-6', role: 'r1', enabled: true, disabled: ['mcp:context7'] },
      { id: 'a2', name: 'Dev', engine: 'gemini', model: 'gemini-4-neon-high', role: 'r2', enabled: true, disabled: [] },
      { id: 'a3', name: 'Ömer', engine: 'claude', model: 'claude-opus-4-5', role: 'r2', enabled: true, disabled: [] }
    ],
    roles: [
      { id: 'r1', name: 'Takım Lideri', prompt: 'Planla ve denetle' },
      { id: 'r2', name: 'Geliştirici', prompt: 'Temiz kod yaz' }
    ],
    teams: [{ id: 't1', name: 'Stüdyo', members: ['a1', 'a2'], lead: 'a1' }],
    sessions: [],
    tasks: [{ id: 'tk1', target: 't1', session: '', title: 'Görev', description: 'Görev', status: 'Bitti', metrics: [{ agent: 'a1', engine: 'claude', tokens: 120000, known: true }] }],
    messages: [{ id: 'ms1', target: 't1', who: 'user', text: 'Bunu geliştir', time: Date.now() }],
    reports: [],
    decisions: [],
    feed: [],
    busy: {},
    running: [],
    normalChatRunning: [],
    notes: [{ id: 'n1', text: 'Proje mimari notu' }],
    normalChats: [{
      id: 'nc1',
      title: 'Test CLI',
      engine: 'gemini',
      model: 'gemini-4-neon-high',
      effort: 'high',
      cliMode: 'full',
      nativeSessionId: '1bb2519d-0ab6',
      messages: [
        { id: 'u1', role: 'user', text: 'Merhaba', time: Date.now() },
        { id: 'r1', role: 'assistant', text: 'Hazır', tokens: 140000, usage: { input_tokens: 130000, output_tokens: 10000 }, time: Date.now() }
      ],
      queue: []
    }]
  };

  // 1) Normal CLI
  const nSnap = computeContextSnapshot(state, { mode: 'normal', chat: state.normalChats[0] });
  assert.equal(nSnap.windowSize, 1_000_000);
  assert.equal(nSnap.reported, true);
  assert.equal(nSnap.usedPct, 14);
  assert.equal(nSnap.activeMcp.length, 2);
  const normalHtml = normalChatView(state, state.normalChats[0], '', { inspectorTab: 'context' }, '');
  assert.match(normalHtml, /data-action="inspectorTab"[^>]*data-tab="context"/);
  assert.match(normalHtml, /%14 kullanıldı/);
  assert.match(normalHtml, /Bağlayıcılar \(MCP\)/);
  assert.match(normalHtml, /Codebase memory mcp/);

  // 2) Ekip Modu (üye seçici + devre dışı MCP görünümü)
  const teamHtml = chatView(state, 't1', '', state.messages, '', { inspectorTab: 'context', inspectorMember: 'a1' }, '');
  assert.match(teamHtml, /ctx-member-strip/);
  assert.match(teamHtml, /data-action="inspectorMember"[^>]*data-member="a2"/);
  assert.match(teamHtml, /Context7/);
  assert.match(teamHtml, /Kapalı/);

  // 3) Bireysel Ajan
  const soloHtml = contextInspectorHtml(state, { mode: 'individual', target: 'a3', session: '' });
  assert.doesNotMatch(soloHtml, /ctx-member-strip/);
  assert.match(soloHtml, /Claude Code/);
  assert.match(soloHtml, /Otomatik sıkıştırma tamponu/);
  assert.match(soloHtml, /Boş alan/);
});

test('normalizeContextTelemetry ve contextInspectorHtml tüm motorların gerçek bağlam ve önbellek (cache) değerlerini doğru hesaplar', async () => {
  const { normalizeContextTelemetry } = require('../engine.cjs');
  const { computeContextSnapshot, contextInspectorHtml } = await loadCtx();

  // Claude: input + cache_read + cache_creation + output (eklemeli)
  const cTel = normalizeContextTelemetry('claude', {
    input_tokens: 4000,
    cache_read_input_tokens: 116000,
    cache_creation_input_tokens: 12000,
    output_tokens: 2000
  });
  assert.equal(cTel.contextTokens, 134000);
  assert.equal(cTel.cacheRead, 116000);
  assert.equal(cTel.cacheWrite, 12000);
  assert.equal(cTel.cacheHitPct, 88);

  // Codex (OpenAI): cached_input_tokens input_tokens'ın alt kümesidir (çift sayılmaz!)
  const xTel = normalizeContextTelemetry('codex', {
    input_tokens: 50000,
    cached_input_tokens: 40000,
    output_tokens: 1000
  });
  assert.equal(xTel.contextTokens, 51000);
  assert.equal(xTel.input, 10000);
  assert.equal(xTel.cacheRead, 40000);
  assert.equal(xTel.cacheHitPct, 80);

  // OpenCode: cache.{read,write} + reasoning
  const oTel = normalizeContextTelemetry('opencode', {
    input: 3000,
    output: 500,
    reasoning: 200,
    cache: { read: 27000, write: 0 }
  });
  assert.equal(oTel.contextTokens, 30700);
  assert.equal(oTel.cacheRead, 27000);
  assert.equal(oTel.cacheHitPct, 90);

  // UI'da Gerçek · CLI rozeti, modelUsage contextWindow ve Önbellek (Cache) kartı görünmeli
  const st = {
    project: 'C:\\proj',
    projects: [{ id: 'p1', name: 'Proj', folder: 'C:\\proj' }],
    engines: {
      claude: {
        installed: true,
        mcp: ['codegraph'],
        skills: [{ name: 'clean-code' }],
        plugins: [],
        footprint: { memoryFiles: [{ name: 'CLAUDE.md', bytes: 4800, tokens: 1264 }], skillsHeaderTokens: 450 }
      }
    },
    agents: [],
    teams: [],
    normalChatRunning: [],
    normalChats: [{
      id: 'nc-real',
      title: 'Gerçek telemetri',
      engine: 'claude',
      model: 'default',
      messages: [
        { id: 'u1', role: 'user', text: 'Analiz et', time: Date.now() },
        { id: 'a1', role: 'assistant', text: 'Tamam', time: Date.now(), context: { ...cTel, resolvedModel: 'claude-opus-4-6[1m]', contextWindow: 1_000_000, runtimeMcpTools: 14, runtimeSysTools: 16 } }
      ]
    }]
  };
  const snap = computeContextSnapshot(st, { mode: 'normal', chat: st.normalChats[0] });
  assert.equal(snap.reported, true);
  assert.equal(snap.windowSize, 1_000_000);
  assert.equal(snap.usedTokens, 134000);
  assert.equal(snap.cache.hitPct, 88);
  assert.equal(snap.cache.cacheRead, 116000);
  const html = contextInspectorHtml(st, { mode: 'normal', chat: st.normalChats[0] });
  assert.match(html, /Gerçek · CLI/);
  assert.match(html, /claude-opus-4-6\[1m\]/);
  assert.match(html, /Önbellek \(Cache\)/);
  assert.match(html, /%88 isabet/);
  assert.match(html, /116K/);
  assert.match(html, /CLAUDE\.md/);
});

test('computeCacheWarmth sıcaklık eşiklerini doğru hesaplar ve tekil/ekip modunda doğru görünür', async () => {
  const fs = require('node:fs');
  const { computeCacheWarmth, computeContextSnapshot, contextInspectorHtml } = await loadCtx();
  const now = 1_700_000_000_000;

  assert.equal(computeCacheWarmth(0, { now }).level, 'idle');
  assert.equal(computeCacheWarmth(now - 90 * 60_000, { running: true, now }).level, 'live');
  assert.equal(computeCacheWarmth(now - 2 * 60_000, { now }).level, 'hot');
  const w20 = computeCacheWarmth(now - 20 * 60_000, { now });
  assert.equal(w20.level, 'warm');
  assert.match(w20.label, /Yavaş yavaş soğumaya başlıyor/);
  assert.equal(w20.warn, false);
  const w35 = computeCacheWarmth(now - 35 * 60_000, { now });
  assert.equal(w35.level, 'warm');
  assert.equal(w35.warn, true);
  const w50 = computeCacheWarmth(now - 50 * 60_000, { now });
  assert.equal(w50.level, 'cooling');
  assert.match(w50.label, /Üşümeye başladı/);
  assert.equal(w50.warn, true);
  const w65 = computeCacheWarmth(now - 65 * 60_000, { now });
  assert.equal(w65.level, 'cold');
  assert.equal(w65.label, 'Soğudu');
  assert.equal(w65.pct, 0);
  // Görev başladığı an 60 dakikadan geri sayar
  const liveRun = computeCacheWarmth(0, { running: true, startedAt: now - 5 * 60_000, now });
  assert.equal(liveRun.level, 'live');
  assert.equal(liveRun.remainText, '55:00 kaldı');

  // Normal CLI: tekil ısınma kartı + canlı sıkıştırılıyor rozeti
  const normalState = {
    project: 'C:\\proj',
    projects: [{ id: 'p1', name: 'Proj', folder: 'C:\\proj' }],
    engines: { claude: { installed: true, mcp: [], skills: [], plugins: [] } },
    agents: [],
    teams: [],
    normalChatRunning: [],
    normalChats: [{
      id: 'nc-warm',
      title: 'Sıcak test',
      engine: 'claude',
      model: 'claude-opus-4-6',
      compaction: { state: 'running', count: 0, lastDoneAt: 0, time: now, source: 'cli' },
      messages: [
        { id: 'u1', role: 'user', text: 'Merhaba', time: now - 70 * 60_000 },
        { id: 'a1', role: 'assistant', text: 'Yanıt', time: now - 68 * 60_000 }
      ]
    }]
  };
  const nSnap = computeContextSnapshot(normalState, { mode: 'normal', chat: normalState.normalChats[0], now });
  assert.equal(nSnap.warmth.level, 'cold');
  assert.equal(nSnap.compaction.state, 'running');
  const nHtml = contextInspectorHtml(normalState, { mode: 'normal', chat: normalState.normalChats[0], now });
  assert.match(nHtml, /Isınma durumu/);
  assert.doesNotMatch(nHtml, /Ekip ısınma durumu/);
  assert.match(nHtml, /Soğudu/);
  assert.match(nHtml, /Sıkıştırılıyor…/);
  assert.match(nHtml, /1 saatlik pencereyi aştığı için soğudu/);

  // Ekip modu: üye bazlı ısınma (Lider soğudu, Geliştirici çalışıyor) + tamamlanmış sıkıştırma kaydı
  const teamState = {
    project: 'C:\\proj',
    projects: [{ id: 'p1', name: 'Proj', folder: 'C:\\proj' }],
    engines: {
      claude: { installed: true, mcp: [], skills: [], plugins: [] },
      codex: { installed: true, mcp: [], skills: [], plugins: [] }
    },
    roles: [
      { id: 'r1', name: 'Takım Lideri', prompt: 'Planla' },
      { id: 'r2', name: 'Geliştirici', prompt: 'Kodla' }
    ],
    agents: [
      { id: 'a1', name: 'Kerem', engine: 'claude', model: 'claude-opus-4-6', role: 'r1', enabled: true },
      { id: 'a2', name: 'Mert', engine: 'codex', model: 'gpt-5.4', role: 'r2', enabled: true }
    ],
    teams: [{ id: 't1', name: 'Stüdyo', members: ['a1', 'a2'], lead: 'a1' }],
    sessions: [],
    tasks: [{
      id: 'tk1',
      target: 't1',
      session: '',
      title: 'Özellik',
      status: 'Yapılıyor',
      created: now - 70 * 60_000,
      contextByAgent: { a1: { reported: true, contextTokens: 40000, updatedAt: now - 65 * 60_000 } }
    }],
    messages: [],
    feed: [{ id: 'f1', type: 'turn-end', agent: 'a1', task: 'tk1', time: now - 65 * 60_000 }],
    busy: { a2: { stage: 'Kodluyor', since: now - 10_000 } },
    running: ['tk1'],
    compactionState: {
      [JSON.stringify(['t1', ''])]: { state: 'done', count: 2, lastDoneAt: now - 5 * 60_000, time: now - 5 * 60_000, source: 'ledger', agent: 'a1' }
    }
  };
  const tSnap = computeContextSnapshot(teamState, { mode: 'team', target: 't1', session: '', now });
  assert.equal(tSnap.memberWarmth.length, 2);
  assert.equal(tSnap.memberWarmth[0].warmth.level, 'cold');
  assert.equal(tSnap.memberWarmth[1].warmth.level, 'live');
  assert.equal(tSnap.compaction.count, 2);
  const tHtml = contextInspectorHtml(teamState, { mode: 'team', target: 't1', session: '', now });
  assert.match(tHtml, /Ekip ısınma durumu/);
  assert.match(tHtml, /Takım Lideri/);
  assert.match(tHtml, /Kerem/);
  assert.match(tHtml, /Mert/);
  assert.match(tHtml, /Çalışıyor/);
  assert.match(tHtml, /Soğudu/);
  assert.match(tHtml, /Sıkıştırıldı/);
  assert.match(tHtml, /\(2×\)/);

  // Bağlam panelinin kaydırılabilir olması için CSS kuralı bulunmalı
  const css = fs.readFileSync(path.resolve(__dirname, '../ui/chat-studio.css'), 'utf8');
  assert.match(css, /main\.is-chat\s+\.chat-inspector\s*>\s*\.insp-pane[\s\S]*overflow-y:\s*auto/);
});

test('Bağlam denetçisi yetkiyi çalışma zamanıyla aynı kuralla gösterir (bağımsız ajan tam erişim)', async () => {
  const { computeContextSnapshot } = await loadCtx();
  const state = {
    project: 'C:\proj\katman', projects: [], engines: {}, roles: [],
    agents: [
      { id: 'solo', name: 'Solo', engine: 'claude', access: 'read' },
      { id: 'm1', name: 'Üye', engine: 'claude', access: 'read' }
    ],
    teams: [{ id: 't1', name: 'Ekip', lead: 'm1', members: ['m1'] }],
    sessions: [], messages: [], feed: [], busy: {}, running: []
  };
  assert.equal(computeContextSnapshot(state, { mode: 'agent', target: 'solo' }).accessLabel, 'Tam erişim');
  assert.equal(computeContextSnapshot(state, { mode: 'team', target: 't1' }).accessLabel, 'Salt okunur');
});

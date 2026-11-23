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

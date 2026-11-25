const test = require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert = require('node:assert/strict');
const { NormalChatManager, normalizeNormalChats } = require('../normal-chat.cjs');

test('NormalChatManager disabled araçları oturumda, çatalda, varsayılanlarda ve CLI çalıştırmasında uygular', async () => {
  const state = { project: TMP_PROJECT, normalChats: [] };
  let capturedSpec = null;
  const runner = async (spec) => {
    capturedSpec = spec;
    return { text: 'Tamamlandı', usage: { input_tokens: 100, output_tokens: 20 } };
  };
  const mgr = new NormalChatManager(() => state, () => {}, runner, {
    getEngineData: () => ({
      claude: { installed: true, models: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5', efforts: ['medium'] }] },
      codex: { installed: true, models: [{ id: 'gpt-6.2-codex', name: 'GPT-6.2', efforts: ['medium'] }] }
    })
  });

  const c1 = mgr.create(
    { engine: 'claude' },
    { engine: 'claude', disabledByEngine: { claude: ['mcp:rea', 'skills:caveman'] } }
  );
  assert.deepEqual(c1.disabled, ['mcp:rea', 'skills:caveman']);

  mgr.configure({ id: c1.id, disabled: ['mcp:rea', 'skills:*', 'plugins:foo'] });
  assert.deepEqual(c1.disabled, ['mcp:rea', 'skills:*', 'plugins:foo']);

  const res = mgr.send({ id: c1.id, text: 'Merhaba' });
  await (res?.promise || new Promise(r => setTimeout(r, 40)));
  while (mgr.isRunning(c1.id)) await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(capturedSpec.disabled, ['mcp:rea', 'skills:*', 'plugins:foo']);

  const forked = mgr.fork(c1.id);
  assert.deepEqual(forked.disabled, ['mcp:rea', 'skills:*', 'plugins:foo']);

  // Motor değiştiğinde yeni motorun varsayılanları yüklenir
  mgr.configure({ id: c1.id, engine: 'codex', defaultDisabled: ['mcp:graft'] });
  assert.equal(c1.engine, 'codex');
  assert.deepEqual(c1.disabled, ['mcp:graft']);

  // normalizeNormalChats temizler ve tekilleştirir
  const normalized = normalizeNormalChats([{ ...c1, disabled: ['mcp:graft', 'mcp:graft', '', 123] }]);
  assert.deepEqual(normalized[0].disabled, ['mcp:graft']);
});

test('chat-tools-modal ve context-inspector kapalı MCP, beceri ve eklentileri doğru sayar ve bağlamdan düşer', async () => {
  const { engineToolSupport, countDisabledTools, buildToolsModalHtml } = await import('../ui/chat-tools-modal.js');
  const { computeContextSnapshot, contextInspectorHtml } = await import('../ui/context-inspector.js');

  assert.equal(engineToolSupport('claude').skillsAll, true);
  assert.equal(engineToolSupport('codex').noDotMcpPlugins, true);
  assert.equal(engineToolSupport('opencode').plugins, 'group');
  assert.equal(engineToolSupport('gemini').mcp, 'none');
  assert.equal(engineToolSupport('gemini').skills, 'group');

  const s = {
    project: 'C:/demo/proj',
    projects: [{ folder: 'C:/demo/proj', name: 'Demo' }],
    engines: {
      claude: {
        installed: true,
        mcp: ['codegraph', 'graft', 'rea'],
        skills: [{ name: 'caveman' }, { name: 'brainstorm' }, { name: 'clean-code' }],
        plugins: ['plugin-a', 'plugin-b'],
        footprint: { memoryFiles: [{ name: 'CLAUDE.md', bytes: 800, tokens: 200 }], skillsHeaderTokens: 3000 }
      },
      codex: {
        installed: true,
        mcp: ['codegraph', 'my.dotted'],
        skills: [{ name: 'caveman' }],
        plugins: ['p1']
      },
      gemini: {
        installed: true,
        mcp: ['codegraph'],
        skills: [{ name: 'caveman' }, { name: 'brainstorm' }],
        plugins: []
      }
    },
    agents: [],
    teams: [],
    sessions: [],
    messages: [],
    tasks: [],
    notes: [],
    terminals: [],
    normalChatRunning: []
  };

  assert.equal(countDisabledTools(s, 'claude', ['mcp:rea', 'skills:caveman', 'plugins:plugin-a']), 3);
  assert.equal(countDisabledTools(s, 'claude', ['skills:*']), 3);
  assert.equal(countDisabledTools(s, 'gemini', ['skills:*']), 2);
  assert.equal(countDisabledTools(s, 'gemini', ['mcp:codegraph']), 0);

  const chat = { id: 'nc1', engine: 'claude', model: 'claude-opus-5-5', cliMode: 'write', disabled: ['mcp:rea', 'skills:*', 'plugins:plugin-b'], messages: [] };
  const snap = computeContextSnapshot(s, { mode: 'normal', chat });
  assert.equal(snap.activeMcp.length, 2);
  assert.equal(snap.skills.length, 0);
  assert.equal(snap.plugins.length, 1);

  const ctxHtml = contextInspectorHtml(s, { mode: 'normal', chat });
  assert.match(ctxHtml, /2\/3/);
  assert.match(ctxHtml, /Kapalı/);
  assert.match(ctxHtml, /data-action="normalChatTools"/);

  const modalClaude = buildToolsModalHtml({ s, mode: 'normal', engine: 'claude', disabled: chat.disabled, tab: 'skills' });
  assert.match(modalClaude, /Tüm becerileri devre dışı bırak/);
  assert.match(modalClaude, /--disable-slash-commands/);
  assert.match(modalClaude, /varsayılan yap/);

  const modalCodex = buildToolsModalHtml({ s, mode: 'normal', engine: 'codex', disabled: [], tab: 'mcp' });
  assert.match(modalCodex, /Noktalı ad/);

  const modalAgy = buildToolsModalHtml({ s, mode: 'normal', engine: 'gemini', disabled: [], tab: 'mcp' });
  assert.match(modalAgy, /Antigravity CLI/);
});

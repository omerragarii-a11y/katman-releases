const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { computeScopedTurnChanges } = require('../session-changes.cjs');
const { editedPath, editedPaths, extractInlineDiff } = require('../office.cjs');
const { buildChildCliEnv, cliInfo } = require('../engine.cjs');
const loadChatView = () => import(pathToFileURL(path.resolve(__dirname, '../ui/chat-view.js')).href);

test('harici IDE veya diğer Katman oturumu dosya değiştirse bile kod düzenlemeyen oturumda dosya değişti görünmez', () => {
  const baseline = new Map();
  // Harici IDE 4 dosya değiştirdi (+625 -0), ancak bu oturum yalnızca komut/test çalıştırdı (edited: [])
  const curFiles = [
    { name: 'assistant.cjs', status: 'modified', add: 180, del: 0 },
    { name: 'main.cjs', status: 'modified', add: 145, del: 0 },
    { name: 'ui/assistant-hand.js', status: 'modified', add: 200, del: 0 },
    { name: 'ui/assistant-ui-inspector.js', status: 'added', add: 100, del: 0 }
  ];
  const changes = computeScopedTurnChanges({
    curFiles,
    baseline,
    edited: [],
    folder: 'C:\\proj',
    isolated: false
  });
  assert.deepEqual(changes, []);
});

test('eşzamanlı çalışan Ekip ve Normal CLI oturumları birbirinin değiştirdiği dosyaları görmez', () => {
  const baseline = new Map([
    ['src/shared.js', { add: 5, del: 1, status: 'modified' }]
  ]);
  const curFiles = [
    { name: 'src/team-only.js', status: 'added', add: 42, del: 0 },
    { name: 'src/cli-only.js', status: 'modified', add: 18, del: 4 },
    { name: 'src/external-ide.js', status: 'added', add: 300, del: 0 }
  ];

  const teamChanges = computeScopedTurnChanges({
    curFiles,
    baseline,
    edited: ['src/team-only.js'],
    editedStats: { 'src/team-only.js': { add: 42, del: 0 } },
    folder: 'C:\\proj',
    isolated: false
  });
  const cliChanges = computeScopedTurnChanges({
    curFiles,
    baseline,
    edited: ['src/cli-only.js'],
    editedStats: { 'src/cli-only.js': { add: 18, del: 4 } },
    folder: 'C:\\proj',
    isolated: false
  });

  assert.deepEqual(teamChanges.map(x => x.name), ['src/team-only.js']);
  assert.equal(teamChanges[0].add, 42);
  assert.deepEqual(cliChanges.map(x => x.name), ['src/cli-only.js']);
  assert.equal(cliChanges[0].add, 18);
  assert.equal(cliChanges[0].del, 4);
});

test('izole git worktree oturumunda worktree içindeki tüm yeni değişiklikler takip edilir', () => {
  const changes = computeScopedTurnChanges({
    curFiles: [{ name: 'dist/gen.js', status: 'added', add: 15, del: 0 }],
    baseline: new Map(),
    edited: [],
    folder: 'C:\\proj\\.worktrees\\cli-1',
    isolated: true
  });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].name, 'dist/gen.js');
});

test('editedPath / editedPaths satır farkı etiketlerini (+N -M), çift boşluklu proje klasörlerini ve çoklu Codex yollarını doğru ayıklar', async () => {
  assert.equal(editedPath('Edit · C:\\proje\\src\\a.js (+14 -3)', 'C:\\proje'), 'src/a.js');
  assert.equal(editedPath('Write · src/new.cjs (+80)', 'C:\\proje'), 'src/new.cjs');
  assert.equal(
    editedPath('Edit · C:\\Users\\Avsta\\Documents\\ChatGPT\\ai ofis 3d  pixxel\\ui\\chat-view.js (+124 -12)', 'C:\\Users\\Avsta\\Documents\\ChatGPT\\ai ofis 3d  pixxel'),
    'ui/chat-view.js'
  );
  assert.deepEqual(extractInlineDiff('Edit · src/a.js (+14 -3)'), { add: 14, del: 3 });
  assert.deepEqual(extractInlineDiff('Write · src/new.cjs (+80)'), { add: 80, del: 0 });
  assert.deepEqual(editedPaths('Edit · src/a.js, src/b.js', 'C:\\proje'), ['src/a.js', 'src/b.js']);

  // Canlı tur sırasında git diff henüz gelmeden editedStats +N -M anında gösterilmeli
  const { collectSessionChanges, changesDockHtml } = await loadChatView();
  const liveItems = collectSessionChanges([{
    edited: ['ui/chat-view.js'],
    editedStats: { 'ui/chat-view.js': { add: 25, del: 4 } }
  }], 'C:\\Users\\Avsta\\Documents\\ChatGPT\\ai ofis 3d  pixxel');
  assert.equal(liveItems.length, 1);
  assert.equal(liveItems[0].add, 25);
  assert.equal(liveItems[0].del, 4);
  assert.equal(liveItems[0].noGit, false);
  const dock = changesDockHtml({ project: 'C:\\Users\\Avsta\\Documents\\ChatGPT\\ai ofis 3d  pixxel' }, { running: true, items: liveItems });
  assert.match(dock, /1 dosya değişti/);
  assert.match(dock, /\+25/);
  assert.match(dock, /-4/);
});

test('liveDiff sağ paneli kapsamlı boş liste verildiğinde global repo diffini sızdırmaz', async () => {
  const { liveDiff } = await loadChatView();
  const s = { liveDiff: { count: 4, add: 625, del: 0, time: Date.now(), files: [{ name: 'a.js', add: 625, del: 0 }] } };
  assert.equal(liveDiff(s, 1, []), '');
  const scopedHtml = liveDiff(s, 1, [{ name: 'own.js', add: 9, del: 2 }]);
  assert.match(scopedHtml, /own\.js/);
  assert.doesNotMatch(scopedHtml, /625/);
});

test('buildChildCliEnv Electron ve iç içe CLI değişkenlerini temizler, UTF-8 ve pager koruması ekler', () => {
  const prevElectron = process.env.ELECTRON_RUN_AS_NODE;
  const prevClaude = process.env.CLAUDECODE;
  process.env.ELECTRON_RUN_AS_NODE = '1';
  process.env.CLAUDECODE = '1';
  try {
    const env = buildChildCliEnv({ CUSTOM_FLAG: 'yes' });
    assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(env.CLAUDECODE, undefined);
    assert.equal(env.GIT_TERMINAL_PROMPT, '0');
    assert.equal(env.GIT_PAGER, 'cat');
    assert.equal(env.PYTHONIOENCODING, 'utf-8');
    assert.equal(env.CUSTOM_FLAG, 'yes');
  } finally {
    if (prevElectron === undefined) delete process.env.ELECTRON_RUN_AS_NODE; else process.env.ELECTRON_RUN_AS_NODE = prevElectron;
    if (prevClaude === undefined) delete process.env.CLAUDECODE; else process.env.CLAUDECODE = prevClaude;
  }
});

test('tüm 4 motorda (Claude, Codex, Antigravity, OpenCode) başarısız araç çağrıları tutarlı raporlanır', () => {
  const c1 = cliInfo({ engine: 'claude' }, { type: 'user', message: { content: [{ type: 'tool_result', is_error: true, content: '<tool_use_error>Exit code 255 stopped 14704</tool_use_error>' }] } }, {});
  assert.equal(c1[0].info.title, 'Araç başarısız');
  assert.match(c1[0].info.text, /Exit code 255/);
  assert.doesNotMatch(c1[0].info.text, /tool_use_error/);

  const c2 = cliInfo({ engine: 'codex' }, { type: 'item.completed', item: { type: 'command_execution', command: 'dir missing', exit_code: 2, aggregated_output: 'not found' } }, {});
  assert.equal(c2[0].info.title, 'Araç başarısız');
  assert.match(c2[0].info.text, /Çıkış kodu 2/);

  const c3 = cliInfo({ engine: 'gemini' }, { event: 'step_update', step_update: { step_type: 'tool', state: 'ERROR', tool_name: 'run_command', tool_info: { output: 'permission denied' } } }, {});
  assert.equal(c3[0].info.title, 'Araç başarısız');
  assert.match(c3[0].info.text, /permission denied/);

  const c4 = cliInfo({ engine: 'opencode' }, { type: 'tool_use', part: { tool: 'bash', state: { status: 'error', error: 'command failed' } } }, {});
  assert.equal(c4[0].info.title, 'Araç başarısız');
  assert.match(c4[0].info.text, /command failed/);
});

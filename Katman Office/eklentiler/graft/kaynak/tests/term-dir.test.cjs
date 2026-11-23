const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  resolveDir,
  browseDirectories,
  listTreeEntries,
  buildCdCommand,
  buildAgentArgs,
  buildAgentCommand,
  inferTermActivity
} = require('../term-dir.cjs');

test('term-dir: klasör gezinme, üst dizine çıkış ve ağaç listeleme', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'katman-termdir-')));
  const subA = path.join(base, 'Alpha');
  const subB = path.join(base, 'beta');
  const dotDir = path.join(base, '.hidden');
  const nested = path.join(subA, 'Child');
  fs.mkdirSync(nested, { recursive: true });
  fs.mkdirSync(subB, { recursive: true });
  fs.mkdirSync(dotDir, { recursive: true });
  fs.writeFileSync(path.join(base, 'not-a-dir.txt'), 'hi');
  fs.writeFileSync(path.join(subA, 'hello.js'), 'console.log(1);');

  try {
    assert.equal(resolveDir('', base), base);
    assert.throws(() => resolveDir(path.join(base, 'not-a-dir.txt'), base), /Klasör bulunamadı/);

    const top = browseDirectories(base, base);
    assert.equal(top.current, base);
    assert.equal(top.parent, path.dirname(base));
    assert.deepEqual(top.dirs.map(d => d.name), ['Alpha', 'beta', '.hidden']);

    const insideA = browseDirectories(subA, base);
    assert.equal(insideA.current, subA);
    assert.equal(insideA.parent, base);
    assert.deepEqual(insideA.dirs.map(d => d.name), ['Child']);

    const tree = listTreeEntries(subA, '', base);
    assert.deepEqual(tree.map(e => [e.name, e.dir]), [['Child', true], ['hello.js', false]]);
    assert.throws(() => listTreeEntries(subA, '..', base), /Dizin dışı yol/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('term-dir: cd komut biçimlendirmesi tırnak ve profilleri doğru işler', () => {
  assert.equal(
    buildCdCommand('powershell', "C:\\Users\\O'Brien\\Proje"),
    "Set-Location -LiteralPath 'C:\\Users\\O''Brien\\Proje'\r"
  );
  assert.equal(
    buildCdCommand('cmd', 'C:\\Users\\Test\\Proje'),
    'cd /d "C:\\Users\\Test\\Proje"\r'
  );
  assert.equal(buildCdCommand('node', 'C:\\Users\\Test'), null);
});

test('term-dir: buildAgentCommand ve buildAgentArgs desteklenen tüm motorlar için model ve efor bayraklarını kurar', () => {
  assert.deepEqual(
    buildAgentCommand('claude', 'claude', 'claude-opus-5-5', 'xhigh'),
    { cmd: 'claude --model claude-opus-5-5 --effort xhigh', model: 'claude-opus-5-5', effort: 'xhigh' }
  );
  assert.deepEqual(
    buildAgentCommand('claude', 'claude', 'default', 'high'),
    { cmd: 'claude --effort high', model: 'default', effort: 'high' }
  );
  assert.deepEqual(
    buildAgentCommand('codex', 'codex', 'gpt-6.2-sol', 'ultra'),
    { cmd: 'codex -m gpt-6.2-sol -c model_reasoning_effort=ultra', model: 'gpt-6.2-sol', effort: 'ultra' }
  );
  assert.deepEqual(
    buildAgentCommand('gemini', 'agy', 'gemini-4-neon-high', 'medium'),
    { cmd: 'agy --model gemini-4-neon-high --effort medium', model: 'gemini-4-neon-high', effort: 'medium' }
  );
  assert.deepEqual(
    buildAgentCommand('opencode', 'opencode', 'evren/deepseek-v4.1-flash', 'high'),
    { cmd: "opencode -m 'evren/deepseek-v4.1-flash#high'", model: 'evren/deepseek-v4.1-flash', effort: 'high' }
  );
  assert.deepEqual(
    buildAgentArgs('claude', 'claude-opus-5-5', 'xhigh'),
    { args: ['--model', 'claude-opus-5-5', '--effort', 'xhigh'], model: 'claude-opus-5-5', effort: 'xhigh' }
  );
  assert.throws(() => buildAgentCommand('claude', 'claude', 'bad; rm -rf', 'high'), /Geçersiz model kimliği/);
});

test('term-dir: inferTermActivity terminal çıktısından çalışma aşamasını sınıflar', () => {
  assert.equal(inferTermActivity('Reading src/app.js'), 'Dosya okuyor');
  assert.equal(inferTermActivity('Editing ui/scene.js'), 'Düzenliyor');
  assert.equal(inferTermActivity('Writing tests/unit.test.cjs'), 'Yazıyor');
  assert.equal(inferTermActivity('Running npm test'), 'Komut çalıştırıyor');
  assert.equal(inferTermActivity('Thinking about plan'), 'Düşünüyor');
  assert.equal(inferTermActivity('   '), '');
});

test('shared: terminalAgentsOf ve terminalBusyOf canlı ajan terminallerini 3B ofis ajanı yapar', async () => {
  const { terminalAgentsOf, terminalBusyOf } = await import('../ui/shared.js');
  const state = {
    project: 'C:\\proj',
    terminals: [
      { id: 'shell', engine: '', profile: 'powershell', closed: false },
      { id: 't1', engine: 'claude', model: 'claude-opus-5-5', effort: 'high', cwd: 'C:\\other', working: true, activity: 'Yazıyor', workSince: 1000, closed: false },
      { id: 't2', engine: 'codex', closed: true, working: true }
    ]
  };
  const agents = terminalAgentsOf(state);
  assert.equal(agents.length, 1);
  assert.equal(agents[0].id, 'term-agent:t1');
  assert.equal(agents[0].roleTag, 'Terminal Bireysel Ajanı');
  assert.equal(agents[0].model, 'claude-opus-5-5');
  assert.equal(agents[0].cwd, 'C:\\other');
  const busy = terminalBusyOf(state);
  assert.deepEqual(Object.keys(busy), ['term-agent:t1']);
  assert.equal(busy['term-agent:t1'].stage, 'Yazıyor');
});

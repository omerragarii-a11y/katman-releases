const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { invocation, CONTEXT_USER_OFF } = require('../engine.cjs');

const flagsOf = (engine, disabled) => invocation({ engine, access: 'write', disabled }, 'deneme', process.cwd()).flags;

test('yalnız proje bağlamı Claude çağrısına --setting-sources project,local ekler', () => {
  const on = flagsOf('claude', [CONTEXT_USER_OFF]);
  const i = on.indexOf('--setting-sources');
  assert.ok(i >= 0);
  assert.equal(on[i + 1], 'project,local');
  assert.ok(!flagsOf('claude', []).includes('--setting-sources'));
});

test('bağlam belirteci diğer motorlarda çağrıyı bozmaz', () => {
  for (const engine of ['codex', 'gemini', 'opencode']) {
    const flags = flagsOf(engine, [CONTEXT_USER_OFF]);
    assert.ok(!flags.includes('--setting-sources'), engine);
  }
});

test('araç penceresi bağlam kapsamı anahtarını gösterir; Claude dışı motorda kilitli', async () => {
  const { buildToolsModalHtml, CONTEXT_USER_OFF: uiToken } = await import('../ui/chat-tools-modal.js');
  assert.equal(uiToken, CONTEXT_USER_OFF);
  const s = { project: 'C:/p', engines: { claude: { installed: true, mcp: [], skills: [], plugins: [] }, codex: { installed: true, mcp: [], skills: [], plugins: [] } } };
  const claude = buildToolsModalHtml({ s, mode: 'normal', engine: 'claude', disabled: [CONTEXT_USER_OFF], members: [], tab: 'mcp', query: '' });
  assert.match(claude, /data-ctm-wildcard="context:user" checked/);
  const codex = buildToolsModalHtml({ s, mode: 'individual', engine: 'codex', disabled: [], members: [], tab: 'mcp', query: '' });
  assert.match(codex, /data-ctm-wildcard="context:user"\s+disabled/);
});

test('bağlam denetçisi yalnız proje bağlamında kullanıcı düzeyi talimat dosyasını sabit yükten düşer', async () => {
  const { computeContextSnapshot } = await import('../ui/context-inspector.js');
  const memoryFiles = [{ name: '~/.claude/CLAUDE.md', bytes: 38000, tokens: 10000, scope: 'user' }, { name: 'CLAUDE.md', bytes: 3800, tokens: 1000, scope: 'project' }];
  const s = { project: 'C:/p', engines: { claude: { installed: true, mcp: [], skills: [], plugins: [], footprint: { memoryFiles, skillsHeaderTokens: 0 } } }, normalChats: [] };
  const snap = disabled => computeContextSnapshot(s, { mode: 'normal', chat: { id: 'c1', engine: 'claude', model: '', disabled, messages: [] } });
  const memTokens = x => x.segments.find(g => g.id === 'memory').tokens;
  assert.equal(memTokens(snap([])), 11000);
  const scoped = snap([CONTEXT_USER_OFF]);
  assert.equal(memTokens(scoped), 1000);
  assert.deepEqual(scoped.diskMemFiles.map(f => f.name), ['CLAUDE.md']);
});

test('rol tanımlı ajan istemi proje talimatlarını kimlik değil bağlam olarak çerçeveler', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'office.cjs'), 'utf8');
  assert.match(src, /const ROLE_CONTEXT_NOTE='Instruction files found in the project or its parent folders/);
  assert.match(src, /build=lite=>\[injected\.text,lite\?'':scopedIdentity,/);
  assert.match(src, /stableSig=roleHash\(\[scopedIdentity,/);
});

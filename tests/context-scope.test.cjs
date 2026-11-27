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

test('tasarruf hookları normal/bireysel/ekip turlarında açık; yalnız proje bağlamında kullanıcı hookları geri eklenir', t => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-hooks-'));
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  t.after(() => { if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev; fs.rmSync(dir, { recursive: true, force: true }); });
  const hooks = { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] }] };
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
    hooks,
    skillListingMaxDescChars: 60,
    skillListingBudgetFraction: 0.005,
    includeGitInstructions: false,
    env: {
      ENABLE_TOOL_SEARCH: 'true',
      MAX_THINKING_TOKENS: '10000',
      CLAUDE_CODE_CONTEXT_WINDOW_RATIO: '0.70'
    }
  }));
  const invOf = agent => invocation({ engine: 'claude', access: 'write', ...agent }, 'deneme', process.cwd());
  const settingsOf = agent => { const f = invOf(agent).flags; return JSON.parse(f[f.indexOf('--settings') + 1]); };

  for (const agent of [{ normalChat: true, disabled: [] }, { disabled: [] }, { disabled: [], schema: { type: 'object' } }]) {
    assert.equal(settingsOf(agent).disableAllHooks, undefined, JSON.stringify(agent));
  }
  const scopedInv = invOf({ normalChat: true, disabled: [CONTEXT_USER_OFF] });
  const scopedSettings = JSON.parse(scopedInv.flags[scopedInv.flags.indexOf('--settings') + 1]);
  assert.deepEqual(scopedSettings.hooks, hooks);
  assert.equal(scopedSettings.skillListingMaxDescChars, 60, 'skill bütçe sınırı context:user açıkken korunmalı');
  assert.equal(scopedSettings.skillListingBudgetFraction, 0.005);
  assert.equal(scopedSettings.includeGitInstructions, false);
  assert.equal(scopedInv.extraEnv.ENABLE_TOOL_SEARCH, 'true', 'ENABLE_TOOL_SEARCH context:user açıkken korunmalı');
  assert.equal(scopedInv.extraEnv.MAX_THINKING_TOKENS, '10000', 'MAX_THINKING_TOKENS context:user açıkken korunmalı');
  assert.equal(scopedInv.extraEnv.CLAUDE_CODE_CONTEXT_WINDOW_RATIO, '0.70');
  // Açık agent.toolSearch=false tercihi ezilmez
  assert.equal(invOf({ normalChat: true, toolSearch: false, disabled: [CONTEXT_USER_OFF] }).extraEnv.ENABLE_TOOL_SEARCH, 'false');
  assert.equal(settingsOf({ normalChat: true, disabled: [] }).hooks, undefined, 'kullanıcı kaynağı zaten yüklüyken çift eklenmemeli');
  assert.equal(settingsOf({ noMcp: true, disabled: [] }).disableAllHooks, true, 'araçsız iç çağrıda hook gereksiz');
  assert.equal(invOf({ noMcp: true, disabled: [] }).extraEnv.MAX_THINKING_TOKENS, undefined, 'araçsız iç çağrıya kullanıcı env sızmamalı');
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
  assert.match(claude, /kullanıcı düzeyine \(~\/\.claude\) kurduysan bunu kapalı bırak/i);
  const modalSrc = fs.readFileSync(path.join(__dirname, '..', 'ui', 'chat-tools-modal.js'), 'utf8');
  assert.doesNotMatch(modalSrc, /if\(eng==='claude'\)\{set\.add\(CONTEXT_USER_OFF\)/, 'Yalın profil context:user tikini otomatik işaretlememeli');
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

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const memory = require('../memory.cjs');
const { invocation, filterCodeToolHooks, CONTEXT_USER_OFF, TOOL_SEARCH_ON, computeSmartLeanDisabled } = require('../engine.cjs');
const { workflowHints, BACKGROUND_RULE, CHECKLIST_RULE } = require('../workflow-hints.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');
const { AutoCompactManager, MIN_TIME_COMPACT_TOKENS } = require('../auto-compact.cjs');
const { approvePlans } = require('./plan-helper.cjs');

test('v3-1: MEMORY.md toplam boyut bütçesine uyar, önemli kararları önceliklendirir ve tam arşivi index.json içinde korur', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-mem-'));
  try {
    memory.action(root, 'init', {});
    for (let i = 0; i < 20; i++) {
      memory.action(root, 'add', { type: 'Bilgi', title: 'Rutin bilgi ' + i, body: 'Detay '.repeat(140) + i });
    }
    memory.action(root, 'add', { type: 'Uyarı', title: 'Kritik üretim uyarısı', body: 'Production veritabanına doğrudan yazma.' });
    memory.action(root, 'add', { type: 'Karar', title: 'Mimari karar', body: 'Tüm motorlarda 8 kod aracı korunur.' });

    const md = fs.readFileSync(path.join(root, 'Katman Office', 'hafiza', 'MEMORY.md'), 'utf8');
    const idx = JSON.parse(fs.readFileSync(path.join(root, 'Katman Office', 'hafiza', 'index.json'), 'utf8'));

    assert.equal(idx.notes.length, 22, 'tam arşivde tüm notlar kayıpsız saklanmalı');
    assert.ok(md.length <= memory.MAX_MEMORY_MD_CHARS + 220, 'MEMORY.md boyut bütçesini aşmamalı');
    assert.match(md, /Kritik üretim uyarısı/, 'Uyarı notu özette öncelikli olmalı');
    assert.match(md, /Mimari karar/, 'Karar notu özette öncelikli olmalı');
    assert.match(md, /index\.json/, 'dışarıda kalan notlar için tam arşiv referansı olmalı');

    memory.syncAllCli(root);
    for (const f of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) {
      const txt = fs.readFileSync(path.join(root, f), 'utf8');
      assert.match(txt, /hedefli ara/, f + ' toplu okuma yerine hedefli arama yönlendirmeli');
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v3-2: Devam turlarında tekrarlı kurallar kesilir; yeni oturum, sıkıştırma ve sağlayıcı değişiminde tekrar iletilir', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-hints-'));
  try {
    const state = { project: root, normalChats: [] };
    const calls = [];
    const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
      calls.push({ engine: spec.engine, resumeId: spec.resumeId, systemHint: spec.systemHint, prompt });
      return { text: 'Tamamlandı', sessionId: spec.engine + '-sess-1' };
    });

    const chat = mgr.create({ engine: 'codex' });
    // 1. Yeni oturum -> kurallar prompt'a gider
    await mgr.send({ id: chat.id, text: 'İlk uzun görev isteği burada analiz yapalım' }).done;
    assert.ok(calls[0].prompt.includes(BACKGROUND_RULE));
    assert.ok(calls[0].prompt.includes(CHECKLIST_RULE));

    // 2. Aynı devam eden oturum -> kurallar tekrar yazılmaz
    await mgr.send({ id: chat.id, text: 'İkinci uzun devam isteği burada devam edelim' }).done;
    assert.equal(calls[1].resumeId, 'codex-sess-1');
    assert.equal(calls[1].prompt.includes(BACKGROUND_RULE), false);
    assert.equal(calls[1].prompt.includes(CHECKLIST_RULE), false);

    // 3. Sıkıştırma sonrası -> kurallar tekrar iletilir
    chat.compaction = { state: 'done', count: 1, lastDoneAt: Date.now() + 1000, time: Date.now() + 1000 };
    await mgr.send({ id: chat.id, text: 'Sıkıştırma sonrası yeni uzun görev isteği' }).done;
    assert.ok(calls[2].prompt.includes(BACKGROUND_RULE), 'sıkıştırma sonrası kurallar yeniden ulaşmalı');
    assert.ok(calls[2].prompt.includes(CHECKLIST_RULE));

    // 4. Sağlayıcı değişimi (codex -> gemini) -> kurallar yeni sağlayıcıya iletilir
    mgr.configure({ id: chat.id, engine: 'gemini' });
    await mgr.send({ id: chat.id, text: 'Sağlayıcı değiştikten sonraki uzun görev isteği' }).done;
    assert.equal(calls[3].engine, 'gemini');
    assert.ok(calls[3].prompt.includes(BACKGROUND_RULE), 'sağlayıcı değişimi sonrası kurallar yeniden ulaşmalı');

    // OpenCode devam turu testi
    assert.deepEqual(workflowHints({ engine: 'opencode', resumed: true }).prompt, []);
    assert.ok(workflowHints({ engine: 'opencode', resumed: false }).prompt.includes(BACKGROUND_RULE));
    // Claude systemHint devam turunda da sabit kalır
    assert.ok(workflowHints({ engine: 'claude', resumed: true }).system.includes(BACKGROUND_RULE));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v3-3: Ekip modunda kod inceleyen planlama, QA ve son değerlendirme 8 kod aracını ve JSON şemasını birlikte korur; hızlı plan ve kurtarma noMcp kalır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-team-'));
  try {
    const s = fresh(root);
    const team = s.teams[0];
    // QA rolünü ve üyeleri hazırla
    const dev = s.agents[1];
    const qa = s.agents[2];
    const qaRole = s.roles.find(r => r.id === qa.role);
    if (qaRole) qaRole.name = 'QA Uzmanı';
    const seen = [];
    const office = new Office(s, () => {}, async (agent, prompt) => {
      seen.push({
        id: agent.id,
        engine: agent.engine,
        schema: Boolean(agent.schema),
        noMcp: Boolean(agent.noMcp),
        keepCodeTools: Boolean(agent.keepCodeTools)
      });
      if (agent.id === team.lead && seen.filter(x => x.id === team.lead).length === 1) {
        return { text: JSON.stringify({ plan: 'Kod incele ve test et', jobs: [{ id: 'j1', agent: dev.id, task: 'Düzenle', after: [] }, { id: 'j2', agent: qa.id, task: 'Doğrula', after: ['j1'] }] }) };
      }
      if (agent.id === qa.id) {
        return { text: JSON.stringify({ passed: true, report: 'Tüm testler geçti.' }) };
      }
      if (agent.id === team.lead) {
        return { text: JSON.stringify({ approved: true, report: 'İnceleme onaylandı.', decisions: [], lessons: [] }) };
      }
      return { text: 'Kod düzenlendi.' };
    });
    approvePlans(office);
    await office.start({ id: 'tk-deep', title: 'Derin görev', description: 'Kodu incele, düzelt ve doğrula', depth: 'derin', files: [] }, team.id);

    const leadPlan = seen[0];
    const qaStep = seen.find(x => x.id === qa.id);
    const leadReview = seen.at(-1);

    assert.equal(leadPlan.schema, true);
    assert.equal(leadPlan.noMcp, false, 'derin planlama kod araçlarını kapatmamalı');
    assert.equal(leadPlan.keepCodeTools, true);

    assert.equal(qaStep.schema, true);
    assert.equal(qaStep.noMcp, false);
    assert.equal(qaStep.keepCodeTools, true, 'QA adımı kod araçlarına erişebilmeli');

    assert.equal(leadReview.schema, true);
    assert.equal(leadReview.noMcp, false, 'son inceleme kod araçlarını kapatmamalı');
    assert.equal(leadReview.keepCodeTools, true);

    // 4 sağlayıcının tamamında keepCodeTools=true + schema ile JSON şema korunur ve MCP/hook engellenmez
    for (const eng of ['claude', 'codex', 'gemini', 'opencode']) {
      const lean = computeSmartLeanDisabled(eng, { installed: true, mcp: ['codegraph', 'graft', 'codebase-memory-mcp', 'rea'] });
      const inv = invocation({ engine: eng, access: 'read', schema: { type: 'object' }, keepCodeTools: true, disabled: lean }, 'deneme', root);
      if (eng === 'claude') {
        assert.ok(inv.flags.includes('--json-schema'), 'Claude JSON şema korunmalı');
        const settings = JSON.parse(inv.flags[inv.flags.indexOf('--settings') + 1]);
        assert.equal(settings.disableAllHooks, undefined, 'Claude tasarruf hookları açık kalmalı');
        assert.ok(!inv.flags.includes('--disable-slash-commands'), 'Claude kod araç becerileri korunmalı');
      } else if (eng === 'codex') {
        assert.ok(inv.schema, 'Codex output-schema korunmalı');
        assert.ok(!inv.flags.some(f => f === 'mcp_servers.codegraph.enabled=false'), 'Codex codegraph MCP korunmalı');
      } else if (eng === 'gemini') {
        assert.ok(!inv.flags.includes('--disable-slash-commands'));
      } else if (eng === 'opencode') {
        const oc = JSON.parse(inv.extraEnv.OPENCODE_CONFIG_CONTENT);
        assert.equal(oc.mcp.codegraph, undefined, 'OpenCode codegraph MCP korunmalı');
        assert.equal(oc.plugin, undefined, 'OpenCode eklentileri korunmalı');
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v3-4: Seçici hook filtresi 8 kod aracı hooklarını korur, dış gürültü hooklarını ayıklar ve çift tetiklenmeyi engeller; TOOL_SEARCH kontrollü çalışır', t => {
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-hooks-cfg-'));
  const projDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-hooks-proj-'));
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = cfgDir;
  t.after(() => {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev;
    fs.rmSync(cfgDir, { recursive: true, force: true });
    fs.rmSync(projDir, { recursive: true, force: true });
  });

  const userHooks = {
    PreToolUse: [
      { matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] },
      { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "C:/Users/x/.claude/helpers/graft-hooks.cjs" pre-bash' }] }
    ],
    SessionStart: [
      { matcher: '*', hooks: [{ type: 'command', command: 'powershell -File "C:\\Users\\x\\.claude\\hooks\\herdr-agent-state.ps1" session' }] }
    ],
    UserPromptSubmit: [
      { hooks: [{ type: 'command', command: 'node "C:/Users/x/evren-agent-hook.cjs" start' }] },
      { hooks: [{ type: 'command', command: 'node "C:/Users/x/.claude/helpers/graft-hooks.cjs" prompt' }] }
    ]
  };
  fs.writeFileSync(path.join(cfgDir, 'settings.json'), JSON.stringify({ hooks: userHooks }));
  // Proje ayarında zaten rtk hook varsa --settings ile ikinci kez eklenmemeli (çift çalışma koruması)
  fs.mkdirSync(path.join(projDir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(projDir, '.claude', 'settings.json'), JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] }] }
  }));

  const invScoped = invocation({ engine: 'claude', access: 'write', normalChat: true, disabled: [CONTEXT_USER_OFF] }, 'test', projDir);
  const settings = JSON.parse(invScoped.flags[invScoped.flags.indexOf('--settings') + 1]);
  assert.ok(settings.hooks, 'tasarruf hookları geri eklenmeli');
  assert.equal(settings.hooks.SessionStart, undefined, 'herdr-agent-state gürültü hooku filtrelenmeli');
  const preCmds = (settings.hooks.PreToolUse || []).flatMap(g => g.hooks.map(h => h.command));
  assert.equal(preCmds.includes('rtk hook claude'), false, 'projede zaten bulunan rtk hook ikinci kez eklenmemeli');
  assert.ok(preCmds.some(c => c.includes('graft-hooks.cjs')), 'graft-hooks korunmalı');
  const promptCmds = (settings.hooks.UserPromptSubmit || []).flatMap(g => g.hooks.map(h => h.command));
  assert.equal(promptCmds.some(c => c.includes('evren-agent-hook')), false, 'evren-agent-hook filtrelenmeli');
  assert.ok(promptCmds.some(c => c.includes('graft-hooks.cjs')));

  // Saf filtre testi: tekrarlayan komutlar tekilleştirilir
  const deduped = filterCodeToolHooks({
    PreToolUse: [
      { matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }, { type: 'command', command: 'rtk hook claude' }] }
    ]
  });
  assert.equal(deduped.PreToolUse[0].hooks.length, 1);

  // ENABLE_TOOL_SEARCH körü körüne zorlanmaz; açıkça seçildiğinde atanır
  const invDefault = invocation({ engine: 'claude', access: 'write', disabled: [] }, 'test', projDir);
  assert.equal(invDefault.extraEnv.ENABLE_TOOL_SEARCH, undefined);
  const invToolSearch = invocation({ engine: 'claude', access: 'write', disabled: [TOOL_SEARCH_ON] }, 'test', projDir);
  assert.equal(invToolSearch.extraEnv.ENABLE_TOOL_SEARCH, 'true');
});

test('v3-5: Pasif oturum zamanlayıcısında SIFIR model çağrısı yapılır; çalışan ajan/ekip görevi aktif sayılır; küçük bağlamda zaman bazlı sıkıştırma atlanır', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-compact-'));
  try {
    const now = 1_800_000_000_000;
    const passiveChat = {
      id: 'nc-passive',
      title: 'Terk edilen sohbet',
      engine: 'claude',
      model: 'claude-opus-5-5',
      nativeSessionId: 'sess-passive',
      messages: [
        { id: 'u1', role: 'user', text: 'Görev X', time: now - 60 * 60_000 },
        { id: 'a1', role: 'assistant', text: 'Yanıt X', running: false, time: now - 56 * 60_000, context: { reported: true, contextTokens: 90_000 } }
      ]
    };
    const smallActiveChat = {
      id: 'nc-small',
      title: 'Küçük bağlamlı aktif sohbet',
      engine: 'claude',
      model: 'claude-opus-5-5',
      nativeSessionId: 'sess-small',
      messages: [
        { id: 'u2', role: 'user', text: 'Kısa soru', time: now - 60 * 60_000 },
        { id: 'a2', role: 'assistant', text: 'Kısa yanıt', running: false, time: now - 56 * 60_000, context: { reported: true, contextTokens: 25_000 } }
      ]
    };
    const leadKey = JSON.stringify(['team-1', 'S1', 'lead-1', 'claude']);
    const office = {
      s: {
        project: dir,
        normalChats: [passiveChat, smallActiveChat],
        roles: [{ id: 'lead', name: 'Lider' }],
        agents: [{ id: 'lead-1', name: 'Ada', role: 'lead', engine: 'claude', model: 'claude-opus-5-5' }],
        teams: [{ id: 'team-1', name: 'Ekip', lead: 'lead-1', members: ['lead-1'] }],
        sessions: [{ id: 'S1', target: 'team-1', name: 'Ana' }],
        tasks: [{ id: 'tk-1', target: 'team-1', session: 'S1', title: 'Aktif görev', contextByAgent: { 'lead-1': { reported: true, contextTokens: 95_000 } } }],
        messages: [{ id: 'm1', target: 'team-1', session: 'S1', who: 'lead-1', text: 'Planlandı', time: now - 56 * 60_000 }],
        feed: [{ type: 'turn-end', agent: 'lead-1', task: 'tk-1', time: now - 56 * 60_000 }],
        nativeSessions: { [leadKey]: 'lead-sess-1' },
        compactionState: {}
      },
      busy: new Map(),
      event() {}
    };

    const compactCalls = [];
    const checkpointModelCalls = [];
    const mgr = new AutoCompactManager({
      getOffice: () => office,
      getNormalChat: () => ({ isRunning: () => false, workdir: () => dir }),
      minTimeCompactTokens: MIN_TIME_COMPACT_TOKENS,
      // UI'da nc-small seçili, ayrıca team-1/S1 çalışır görev olduğu için aktif listesinde; nc-passive pasif!
      getActiveKeys: () => new Set(['normal:nc-small', 'channel:team-1:S1']),
      checkpointFn: async req => {
        checkpointModelCalls.push(req.key);
        return { text: 'model checkpoint', source: 'model', saved: false };
      },
      compactFn: async (eng, opts) => {
        compactCalls.push({ eng, sid: opts.sessionId });
        return { ok: true, confirmed: true, sessionId: opts.sessionId, cost: 0.12 };
      },
      nowFn: () => now
    });

    await mgr.tick(now);

    // 1. Pasif sohbette SIFIR model çağrısı (ne compactFn ne checkpointFn çağrıldı), ama devam.md yerel yazıldı
    assert.equal(compactCalls.some(c => c.sid === 'sess-passive'), false, 'pasif sohbette /compact çağrılmamalı');
    assert.equal(checkpointModelCalls.includes('normal:nc-passive'), false, 'pasif sohbette model checkpointFn çağrılmamalı');
    assert.equal(passiveChat.compaction.state, 'parked-local');
    assert.equal(passiveChat.compaction.devamWritten, true);
    assert.equal(fs.existsSync(path.join(dir, 'devam.md')), true);

    // 2. Küçük bağlamlı (25K < 65K) aktif sohbette zaman bazlı sıkıştırma çalışmamalı
    assert.equal(compactCalls.some(c => c.sid === 'sess-small'), false, 'küçük bağlamda zaman bazlı /compact çalışmamalı');

    // 3. Aktif ekip görevi (95K >= 65K) sıkıştırılır ve maliyet kaydedilir
    assert.equal(compactCalls.length, 1);
    assert.equal(compactCalls[0].sid, 'lead-sess-1');
    const compRec = office.s.compactionState[JSON.stringify(['team-1', 'S1', 'lead-1'])];
    assert.equal(compRec.state, 'done');
    assert.equal(compRec.lastCost, 0.12);
    assert.equal(compRec.contextBefore, 95_000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v3-5b: Eşik üstü (170K >= 155K) pasif oturumlarda Normal Sohbet, Bireysel Ajan ve Ekip için SIFIR model çağrısı yapılır', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-passive-170k-'));
  try {
    const now = 1_800_000_000_000;
    const passiveNormal170k = {
      id: 'nc-p170',
      title: '170K Pasif Normal',
      engine: 'claude',
      model: 'claude-opus-5-5',
      nativeSessionId: 'sess-nc-170k',
      messages: [
        { id: 'u1', role: 'user', text: 'Büyük iş', time: now - 10 * 60_000 },
        { id: 'a1', role: 'assistant', text: 'Tamamlandı', running: false, time: now - 2 * 60_000, context: { reported: true, contextTokens: 170_000, contextWindow: 1_000_000 } }
      ]
    };
    const soloKey = JSON.stringify(['solo-1', '', 'solo-1', 'claude']);
    const teamLeadKey = JSON.stringify(['team-2', 'S2', 'lead-2', 'claude']);
    const office = {
      s: {
        project: dir,
        normalChats: [passiveNormal170k],
        roles: [{ id: 'dev', name: 'Geliştirici' }, { id: 'lead', name: 'Lider' }],
        agents: [
          { id: 'solo-1', name: 'Ege', role: 'dev', engine: 'claude', model: 'claude-opus-5-5' },
          { id: 'lead-2', name: 'Ada', role: 'lead', engine: 'claude', model: 'claude-opus-5-5' }
        ],
        teams: [{ id: 'team-2', name: 'Ekip 2', lead: 'lead-2', members: ['lead-2'] }],
        sessions: [{ id: 'S2', target: 'team-2', name: 'Pasif Ekip Oturumu' }],
        tasks: [
          { id: 'tk-solo', target: 'solo-1', session: '', title: 'Pasif Bireysel 170K', contextByAgent: { 'solo-1': { reported: true, contextTokens: 175_000, contextWindow: 1_000_000 } } },
          { id: 'tk-team', target: 'team-2', session: 'S2', title: 'Pasif Ekip 170K', contextByAgent: { 'lead-2': { reported: true, contextTokens: 180_000, contextWindow: 1_000_000 } } }
        ],
        messages: [
          { id: 'ms1', target: 'solo-1', session: '', who: 'solo-1', text: 'Bireysel çıktı', time: now - 2 * 60_000 },
          { id: 'ms2', target: 'team-2', session: 'S2', who: 'lead-2', text: 'Ekip çıktısı', time: now - 2 * 60_000 }
        ],
        feed: [
          { type: 'turn-end', agent: 'solo-1', task: 'tk-solo', time: now - 2 * 60_000 },
          { type: 'turn-end', agent: 'lead-2', task: 'tk-team', time: now - 2 * 60_000 }
        ],
        nativeSessions: { [soloKey]: 'solo-sess-170k', [teamLeadKey]: 'team-sess-170k' },
        compactionState: {}
      },
      busy: new Map(),
      event() {}
    };

    let activeSet = new Set(['normal:baska-bir-sohbet']);
    const compactCalls = [];
    const checkpointCalls = [];
    const mgr = new AutoCompactManager({
      getOffice: () => office,
      getNormalChat: () => ({ isRunning: () => false, workdir: () => dir }),
      minTimeCompactTokens: MIN_TIME_COMPACT_TOKENS,
      getActiveKeys: () => activeSet,
      checkpointFn: async req => { checkpointCalls.push(req.key); return { text: 'llm', source: 'model' }; },
      compactFn: async (eng, opts) => { compactCalls.push(opts.sessionId); return { ok: true, confirmed: true, sessionId: opts.sessionId }; },
      nowFn: () => now
    });

    await mgr.tick(now);
    // Tekrarlı tick de sıfır model çağrısı yapmalı
    await mgr.tick(now + 30_000);

    assert.equal(compactCalls.length, 0, '170K+ pasif normal/bireysel/ekip oturumlarında sıfır /compact çağrısı');
    assert.equal(checkpointCalls.length, 0, '170K+ pasif oturumlarda sıfır model checkpointFn çağrısı');
    assert.equal(passiveNormal170k.compaction.state, 'parked-local');
    assert.equal(passiveNormal170k.compaction.source, 'passive-local-threshold');
    assert.equal(office.s.compactionState[JSON.stringify(['solo-1', '', 'solo-1'])].state, 'parked-local');
    assert.equal(office.s.compactionState[JSON.stringify(['team-2', 'S2', 'lead-2'])].state, 'parked-local');

    // Oturum kullanıcı tarafından tekrar aktif seçildiğinde 170K eşiği artık sıkıştırılabilir olmalı
    activeSet = new Set(['normal:nc-p170']);
    await mgr.tick(now + 60_000);
    assert.deepEqual(compactCalls, ['sess-nc-170k'], 'yeniden aktif olan 170K sohbet sıkıştırılabilmeli');
    assert.equal(passiveNormal170k.compaction.state, 'done');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v3-6: Yanıt metnindeki "arka planda çalışıyor" ifadesi otomatik ek tur başlatmaz; yüksek bağlamda da otomatik takip yapılmaz', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v3-bg-'));
  try {
    const state = { project: root, normalChats: [] };
    let runs = 0;
    const mgr = new NormalChatManager(() => state, () => {}, async (_spec, _prompt, _wd, _sig, onAct) => {
      runs++;
      if (runs === 1) {
        return { text: 'Bilgi: bu servis genelde arka planda çalışıyor, bitince sonucu loga düşer.', sessionId: 'bg-1' };
      }
      onAct({ bgTask: { id: 'b1', status: 'background', label: 'Build', command: 'npm run build', isBackground: true } });
      return { text: 'Build başlatıldı.', sessionId: 'bg-1', context: { reported: true, contextTokens: 140_000 } };
    });

    const chat = mgr.create({ engine: 'claude' });
    await mgr.send({ id: chat.id, text: 'Servis nasıl çalışır?' }).done;
    assert.equal(chat.bgWait, undefined, 'yalnızca metin eşleşmesi otomatik takip zamanlayıcısı kurmamalı');
    assert.equal(chat.bgHint?.manualOnly, true);
    assert.equal(chat.bgHint?.reason, 'text-mention');

    // Yüksek bağlamda (140K >= 100K) gerçek openBg olsa bile otomatik ek tur zamanlayıcısı kurulmaz
    await mgr.send({ id: chat.id, text: 'Build başlat' }).done;
    assert.equal(chat.bgWait, undefined, 'yüksek bağlamda otomatik takip turu bağlamı tekrar okutmamalı');
    assert.equal(chat.bgHint?.manualOnly, true);
    assert.equal(chat.bgHint?.reason, 'high-context');
    mgr.abortAll();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

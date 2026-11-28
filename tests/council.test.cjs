const test = require('node:test');
const assert = require('node:assert/strict');
const { CouncilManager, normalizeCouncils, parseVerdict, stripVerdict, computeCouncilStats, MAX_ROUNDS } = require('../council.cjs');

// Sahte runner: her çağrıyı kaydeder, yanıtı reply(spec, prompt, n) belirler.
function setup({ reply, installed = null, memory = null } = {}) {
  const state = { project: 'C:/proje', councils: [] };
  const calls = [];
  const runner = async (spec, prompt, root, signal, onActivity, files) => {
    calls.push({ spec, prompt, root, files });
    onActivity({ kind: 'say', text: 'inceliyorum' });
    const out = await reply(spec, prompt, calls.length, signal);
    return { sessionId: spec.engine + '-sid', text: out, context: { contextTokens: 1000 } };
  };
  const mgr = new CouncilManager({ getState: () => state, changed: () => { }, runner, memory, getInstalled: () => installed });
  return { state, calls, mgr };
}
const two = [{ engine: 'claude' }, { engine: 'codex' }];
const agree = async () => 'Plan: önce testler.\nKARAR: KATILIYORUM';
const object = async () => 'Eksik var.\nKARAR: İTİRAZ';
const systemTexts = c => c.messages.filter(m => m.kind === 'system').map(m => m.text);

test('Council passes image and document attachments to every participating engine', async () => {
  const { mgr, calls } = setup({ reply: agree });
  const c = mgr.create({ topic: 'Review attachments', participants: two });
  const files = [{ name: 'design.png', path: 'C:/attachments/design.png' }, { name: 'notes.txt', path: 'C:/attachments/notes.txt' }];
  mgr.setTopic(c.id, c.topic, undefined, files);
  await mgr.start(c.id).promise;
  assert.ok(calls.some(call => call.spec.engine === 'claude'));
  assert.ok(calls.some(call => call.spec.engine === 'codex'));
  for (const call of calls) {
    assert.deepEqual(call.files, files);
    assert.ok(call.prompt.includes(files[0].path));
    assert.ok(call.prompt.includes(files[1].path));
  }
});

test('parseVerdict son KARAR satırını okur, stripVerdict onu temizler', () => {
  assert.equal(parseVerdict('a\nKARAR: KATILIYORUM'), 'agree');
  assert.equal(parseVerdict('**KARAR:** ONAYLIYORUM'), 'agree');
  assert.equal(parseVerdict('KARAR: KATILIYORUM\nsonra\nKARAR: İTİRAZ'), 'object');
  assert.equal(parseVerdict('KARAR: KATILMIYORUM'), 'object');
  assert.equal(parseVerdict('karar yok'), 'unknown');
  assert.equal(stripVerdict('# Plan\n1. adım\nKARAR: ONAYLIYORUM'), '# Plan\n1. adım');
});

test('create girdiyi doğrular ve tur sayısını sınırlar', () => {
  const { mgr } = setup({ reply: agree, installed: ['claude', 'codex'] });
  assert.throws(() => mgr.create({ topic: '', participants: two }), /konuyu/);
  assert.throws(() => mgr.create({ topic: 'x', participants: [two[0]] }), /en az 2/);
  assert.throws(() => mgr.create({ topic: 'x', participants: [...two, ...two, two[0]] }), /en fazla/);
  assert.throws(() => mgr.create({ topic: 'x', participants: [{ engine: 'yok' }, two[0]] }), /Geçersiz motor/);
  assert.throws(() => mgr.create({ topic: 'x', participants: [{ engine: 'gemini' }, two[0]] }), /kurulu değil/);
  const c = mgr.create({ topic: 'Ödeme modülü\nayrıntı', participants: [two[0], two[0]], maxRounds: 99, moderator: 1 });
  assert.equal(c.title, 'Ödeme modülü');
  assert.equal(c.maxRounds, MAX_ROUNDS);
  assert.deepEqual(c.participants.map(p => p.name), ['Claude Code', 'Claude Code #2']);
  assert.equal(c.moderator, c.participants[1].id);
  assert.equal(c.project, 'C:/proje');
});

test('herkes ilk turda katılırsa uzlaşma ile tamamlanır', async () => {
  const memory = { inject: () => ({ text: '- Karar: testler önce' }), guidance: () => 'Hafıza rehberi' };
  const { mgr, calls } = setup({ reply: agree, memory });
  const c = mgr.create({ topic: 'Konu', participants: two });
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, true);
  assert.equal(c.round, 1);
  assert.equal(c.finalPlan, 'Plan: önce testler.');
  assert.deepEqual(c.messages.filter(m => m.kind !== 'system').map(m => m.kind), ['plan', 'plan', 'review', 'review', 'final', 'approval']);
  assert.equal(calls.length, 6);
  assert.ok(calls.every(x => x.spec.access === 'read' && x.spec.write === false && x.root === 'C:/proje'));
  assert.ok(calls[0].spec.systemHint.includes('Hafıza rehberi'));
  assert.ok(calls[0].prompt.includes('testler önce'));
  // İlk turdan sonra yerel oturum devam ettirilir.
  assert.equal(calls[0].spec.resumeId, undefined);
  assert.equal(calls[2].spec.resumeId, 'claude-sid');
  assert.ok(c.participants.every(p => p.status === 'done' && p.turns === 3));
  assert.equal(mgr.isRunning(c.id), false);
});

test('itirazlar sürerse tur sınırında durur, plan görüş ayrılığıyla kaydedilir', async () => {
  const { mgr } = setup({ reply: object });
  const c = mgr.create({ topic: 'Konu', participants: two, maxRounds: 2 });
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, false);
  assert.equal(c.round, 2);
  assert.equal(c.messages.filter(m => m.kind === 'review').length, 4);
  // İlk yazım + 2 revizyon.
  assert.equal(c.messages.filter(m => m.kind === 'final').length, 3);
  assert.ok(systemTexts(c).some(t => t.includes('görüş ayrılıklarıyla')));
});

test('başarısız motor düşürülür, kalan motor planı tek başına bitirir', async () => {
  const { mgr } = setup({ reply: async spec => { if (spec.engine === 'codex') throw Error('codex çöktü'); return 'Plan\nKARAR: KATILIYORUM'; } });
  const c = mgr.create({ topic: 'Konu', participants: two });
  await mgr.start(c.id).promise;
  const codex = c.participants.find(p => p.engine === 'codex');
  assert.equal(codex.status, 'failed');
  assert.match(codex.error, /codex çöktü/);
  assert.equal(c.phase, 'done');
  assert.equal(c.messages.filter(m => m.kind === 'review').length, 0);
  assert.equal(c.finalPlan, 'Plan');
});

test('hiçbir motor plan üretemezse konsey hata ile durur', async () => {
  const { mgr } = setup({ reply: async () => '   ' });
  const c = mgr.create({ topic: 'Konu', participants: two });
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'failed');
  assert.match(c.error, /plan üretemedi/);
});

test('durdurma çalışan turu keser, sonra yeniden tartışma planı korur', async () => {
  let block = true;
  const { mgr, calls } = setup({
    reply: (spec, prompt, n, signal) => block
      ? new Promise((_, rej) => signal.addEventListener('abort', () => rej(Error('iptal')), { once: true }))
      : agree()
  });
  const c = mgr.create({ topic: 'Konu', participants: two });
  const run = mgr.start(c.id);
  assert.throws(() => mgr.start(c.id), /zaten çalışıyor/);
  assert.throws(() => mgr.remove(c.id), /silinemez/);
  await new Promise(r => setImmediate(r));
  assert.equal(mgr.stop(c.id), true);
  await run.promise;
  assert.equal(c.phase, 'stopped');
  assert.ok(c.participants.every(p => p.status === 'stopped' && p.liveStatus === null));

  block = false;
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.throws(() => mgr.start(c.id), /Yeniden tartış/);

  const before = calls.length;
  await mgr.reopen(c.id, 'Güvenliği de düşünün').promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.messages.filter(m => m.kind === 'plan').length, 2, 'planlar tekrar üretilmez');
  assert.ok(calls.slice(before).every(x => !x.prompt || x.prompt.includes('Güvenliği de düşünün')));
  mgr.remove(c.id);
  assert.equal(mgr.list().length, 0);
});

test('normalizeCouncils yarım kalan konseyleri durmuş olarak yükler', () => {
  const out = normalizeCouncils([
    { id: 'a', phase: 'debate', participants: [{ status: 'running', liveStatus: { kind: 'x' } }] },
    { id: 'b', phase: 'done', messages: 'bozuk' },
    null,
    { phase: 'draft' }
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].phase, 'stopped');
  assert.match(out[0].error, /yarım kaldı/);
  assert.deepEqual(out[0].participants[0], { status: 'stopped', liveStatus: null });
  assert.equal(out[1].phase, 'done');
  assert.deepEqual(out[1].messages, []);
  assert.deepEqual(normalizeCouncils('x'), []);
});

test('oda önce boş konuyla kurulabilir, aşama kapısında bekler ve proceedDebate ile tamamlanır', async () => {
  const { mgr } = setup({ reply: agree });
  const c = mgr.create({ allowEmptyTopic: true, participants: two, gateAfterPlanning: true });
  assert.equal(c.phase, 'draft');
  assert.equal(c.topic, '');
  assert.throws(() => mgr.start(c.id), /konuyu/);
  mgr.setTopic(c.id, 'Yeni modül tasarımı');
  assert.equal(c.title, 'Yeni modül tasarımı');
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'awaiting_debate');
  assert.equal(c.messages.filter(m => m.kind === 'plan').length, 2);
  assert.equal(c.messages.filter(m => m.kind === 'review').length, 0);
  const stMid = computeCouncilStats(c);
  assert.equal(stMid.consensusPct, 30);
  await mgr.proceedDebate(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, true);
  assert.equal(computeCouncilStats(c).consensusPct, 100);
});

test('lider protokolü önce liderin planını üretir, diğerleri taslağı görerek yanıtlar', async () => {
  const order = [];
  const { mgr, calls } = setup({
    reply: async (spec, prompt) => {
      order.push(spec.engine);
      return spec.engine === 'claude' ? 'Lider Mimari Taslak\nKARAR: KATILIYORUM' : 'Denetim Planı\nKARAR: KATILIYORUM';
    }
  });
  const c = mgr.create({ topic: 'Lider testi', participants: two, protocol: 'leader', moderator: 0 });
  await mgr.start(c.id).promise;
  assert.equal(order[0], 'claude');
  assert.equal(order[1], 'codex');
  assert.ok(calls[1].prompt.includes('Lider Mimari Taslak'));
  assert.equal(c.phase, 'done');
});

test('katılımcı ayarları güncellenir ve özel zihin sorusu salt okunur çalışır', async () => {
  const { mgr, calls } = setup({ reply: async () => 'Özel derin analiz yanıtı' });
  const c = mgr.create({ allowEmptyTopic: true, participants: two });
  const p = c.participants[0];
  mgr.updateParticipant(c.id, p.id, { model: 'claude-opus-4-6', effort: 'high' });
  assert.equal(p.model, 'claude-opus-4-6');
  assert.equal(p.effort, 'high');
  mgr.updateSettings(c.id, { contextOptions: { memory: false }, maxRounds: 5 });
  assert.equal(c.contextOptions.memory, false);
  assert.equal(c.maxRounds, 5);
  await mgr.askParticipant(c.id, p.id, 'Cache katmanını nasıl ayırmalıyız?').promise;
  assert.equal(c.privateChats[p.id].length, 2);
  assert.equal(c.privateChats[p.id][0].role, 'user');
  assert.equal(c.privateChats[p.id][1].role, 'assistant');
  assert.equal(calls.at(-1).spec.access, 'read');
  assert.equal(calls.at(-1).spec.effort, 'high');
});

test('context-inspector konsey modunda her katılımcının bağlam ve ısınma bilgisini hesaplar', async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const ci = await import(pathToFileURL(path.resolve(__dirname, '..', 'ui', 'context-inspector.js')).href);
  const now = Date.now();
  const council = {
    id: 'c1',
    topic: 'Mimari plan',
    updated: now,
    participants: [
      { id: 'p1', engine: 'claude', name: 'Claude Code', model: 'claude-opus-4-6', effort: 'high', status: 'done', turns: 2, tokens: 42000, lastActiveAt: now - 60000, lastContext: { reported: true, contextTokens: 42000, input: 10000, output: 2000, cacheRead: 30000, cacheWrite: 0, totalInput: 40000, cacheHitPct: 75 } },
      { id: 'p2', engine: 'codex', name: 'Codex', model: 'gpt-5.3-codex', effort: 'high', status: 'running', turns: 1, tokens: 18000, startedAt: now - 5000, liveStatus: { text: 'Dosyalar okunuyor', since: now - 5000 } }
    ],
    messages: [{ by: 'p1', kind: 'plan', text: 'Plan metni' }],
    privateChats: {}
  };
  const s = { project: 'C:/proje', projects: [{ name: 'Proje', folder: 'C:/proje' }], engines: { claude: { installed: true, mcp: ['katman_memory'], skills: [] }, codex: { installed: true, mcp: [], skills: [] } }, notes: [] };
  const snap = ci.computeContextSnapshot(s, { mode: 'council', council, selectedMember: 'p1', now });
  assert.equal(snap.mode, 'council');
  assert.equal(snap.reported, true);
  assert.equal(snap.usedTokens, 42000);
  assert.equal(snap.cache.hitPct, 75);
  const html = ci.contextInspectorHtml(s, { mode: 'council', council, selectedMember: 'p1', now });
  assert.ok(html.includes('Salt okunur (Konsey)'));
  assert.ok(html.includes('Claude Code'));
  assert.ok(html.includes('Codex'));
});

test('Mod 1 (parallel): tartışma sırayla yürür, birleşik taslak ve nihai plan Katman Office/konsey içine yazılır', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-council-m1-'));
  try {
    const state = { project: tmpRoot, councils: [] };
    const calls = [];
    let inFlightDebate = 0;
    let maxConcurrentDebate = 0;
    const runner = async (spec, prompt) => {
      const isDebate = prompt.includes('sıralı tartışma turu');
      if (isDebate) {
        inFlightDebate++;
        maxConcurrentDebate = Math.max(maxConcurrentDebate, inFlightDebate);
        await new Promise(r => setTimeout(r, 10));
        inFlightDebate--;
      }
      calls.push({ spec, prompt });
      let text = '# Ortak Nihai Plan\n1. Birleştirilmiş adım\nKARAR: ONAYLIYORUM';
      if (prompt.includes('bağımsız plan')) text = `# ${spec.engine} Planı\n1. Adım ${spec.engine}`;
      else if (isDebate) text = `${spec.engine} değerlendirmesi: diğerlerini okudum.\nKARAR: KATILIYORUM`;
      return { sessionId: spec.engine + '-sid', text, context: { contextTokens: 1000 } };
    };
    const mgr = new CouncilManager({ getState: () => state, changed: () => { }, runner });
    const c = mgr.create({
      topic: 'Önbellek katmanı tasarımı',
      participants: [{ engine: 'claude' }, { engine: 'codex' }, { engine: 'gemini' }],
      protocol: 'parallel',
      instruction: 'Kesin sonuca 2 turda ulaş.'
    });
    await mgr.start(c.id).promise;
    assert.equal(c.phase, 'done');
    assert.equal(c.consensus, true);
    assert.equal(maxConcurrentDebate, 1, 'Tartışma turu paralel değil, strictly sıralı çalışmalı');
    // 2. konuşmacı (codex) aynı turda 1. konuşmacının (claude) görüşünü görmeli
    const debateCalls = calls.filter(x => x.prompt.includes('sıralı tartışma turu'));
    assert.equal(debateCalls.length, 3);
    assert.ok(debateCalls[1].prompt.includes('claude değerlendirmesi'));
    assert.ok(debateCalls[2].prompt.includes('codex değerlendirmesi'));
    // Konsey özel talimatı ve uzlaşma kuralı systemHint içinde olmalı
    assert.ok(calls[0].spec.systemHint.includes('Kesin sonuca 2 turda ulaş.'));
    assert.ok(calls[0].spec.systemHint.includes('sonsuz tartışma döngüsüne girme'));
    // Katman Office/konsey içine hem taslak hem nihai .md yazılmalı
    assert.ok(c.draftMarkdownPath.startsWith('Katman Office/konsey/'));
    assert.ok(c.markdownPath.startsWith('Katman Office/konsey/'));
    assert.ok(fs.existsSync(path.join(tmpRoot, c.draftMarkdownPath)));
    assert.ok(fs.existsSync(path.join(tmpRoot, c.markdownPath)));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Mod 2 (leader): Ana Beyin v1 yazar, 2 motor sırayla madde bildirir, Ana Beyin hepsini birleştirip v2 yazar ve ikisi onaylar', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-council-m2-'));
  try {
    const state = { project: tmpRoot, councils: [] };
    const sequence = [];
    const prompts = [];
    let activeConsults = 0;
    let maxConcurrentConsults = 0;
    const runner = async (spec, prompt) => {
      sequence.push(spec.engine);
      prompts.push({ engine: spec.engine, prompt });
      if (prompt.includes('İnceleme Turu')) {
        activeConsults++;
        maxConcurrentConsults = Math.max(maxConcurrentConsults, activeConsults);
        await new Promise(r => setTimeout(r, 8));
        activeConsults--;
        const text = prompt.includes('v1')
          ? (spec.engine === 'codex'
            ? '1. Codex maddesi: Hata yakalama ekle.\nKARAR: İTİRAZ'
            : '1. Antigravity maddesi: Test matrisi ekle.\nKARAR: İTİRAZ')
          : 'Hem kendi maddem hem diğer ajanın maddesi eklenmiş, uygulanabilir.\nKARAR: ONAYLIYORUM';
        return { sessionId: spec.engine + '-sid', text, context: { contextTokens: 1000 } };
      }
      if (prompt.includes('Birleşik Revizyonu (Plan v2)')) {
        return { sessionId: spec.engine + '-sid', text: '## Revizyon Özeti\nCodex ve Antigravity maddeleri eklendi.\n\n# Plan v2\n1. Hata yakalama\n2. Test matrisi', context: { contextTokens: 1200 } };
      }
      return { sessionId: spec.engine + '-sid', text: '# Plan v1\n1. İlk mimari taslak', context: { contextTokens: 900 } };
    };
    const mgr = new CouncilManager({ getState: () => state, changed: () => { }, runner });
    const c = mgr.create({
      topic: 'Hibrit ekip modu planı',
      participants: [{ engine: 'claude' }, { engine: 'codex' }, { engine: 'gemini' }],
      protocol: 'leader',
      moderator: 0,
      maxRounds: 3
    });
    await mgr.start(c.id).promise;
    assert.equal(c.phase, 'done');
    assert.equal(c.consensus, true);
    assert.equal(c.planVersion, 2);
    assert.equal(maxConcurrentConsults, 1, 'İnceleyicilere tek tek sırayla danışılmalı');
    // Sıra: claude(v1) -> codex(itiraz) -> gemini(itiraz) -> claude(v2 birleşik revizyon) -> codex(onay) -> gemini(onay)
    assert.deepEqual(sequence, ['claude', 'codex', 'gemini', 'claude', 'codex', 'gemini']);
    // 2. inceleyici (gemini) aynı turda 1. inceleyicinin (codex) notlarını anında görmeli
    const geminiConsultPrompt = prompts[2].prompt;
    assert.ok(geminiConsultPrompt.includes('Bu turda senden önce inceleyen motorların notları'));
    assert.ok(geminiConsultPrompt.includes('Codex maddesi: Hata yakalama ekle'));
    // Ana Beyin revizyon prompt'u HEM Codex HEM Antigravity maddelerini birlikte almalı
    const revisePrompt = prompts[3].prompt;
    assert.ok(revisePrompt.includes('Codex maddesi: Hata yakalama ekle'));
    assert.ok(revisePrompt.includes('Antigravity maddesi: Test matrisi ekle'));
    assert.ok(c.finalPlan.includes('# Plan v2'));
    assert.ok(c.markdownPath.startsWith('Katman Office/konsey/'));
    const diskMd = fs.readFileSync(path.join(tmpRoot, c.markdownPath), 'utf8');
    assert.ok(diskMd.includes('# Plan v2'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Mod 2 (leader) maxRounds sınırında taze revizyonu tekrar sentezlemeden doğrudan son onaya geçer', async () => {
  const sequence = [];
  const state = { project: '', councils: [] };
  const runner = async (spec, prompt) => {
    sequence.push({ engine: spec.engine, isApproval: prompt.startsWith('# Konsey · son onay'), isSynth: prompt.startsWith('# Konsey · ortak nihai plan') });
    if (prompt.includes('İnceleme Turu')) return { sessionId: spec.engine + '-s', text: 'Eksik var.\nKARAR: İTİRAZ' };
    if (prompt.includes('Birleşik Revizyonu (Plan v2)')) return { sessionId: spec.engine + '-s', text: '# Plan v2 (Taze Revizyon)\n1. Düzeltildi' };
    if (prompt.startsWith('# Konsey · son onay')) return { sessionId: spec.engine + '-s', text: 'Uygun.\nKARAR: KATILIYORUM' };
    return { sessionId: spec.engine + '-s', text: '# Plan v1' };
  };
  const mgr = new CouncilManager({ getState: () => state, changed: () => { }, runner });
  const c = mgr.create({
    topic: 'Tek tur lider testi',
    participants: [{ engine: 'claude' }, { engine: 'codex' }],
    protocol: 'leader',
    moderator: 0,
    maxRounds: 1
  });
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, true);
  assert.equal(sequence.some(x => x.isSynth), false, 'Taze lider revizyonu üzerine gereksiz tekrar sentez çalışmamalı');
  assert.equal(sequence.some(x => x.isApproval && x.engine === 'codex'), true, 'İnceleyici son onaya alınmalı');
  assert.ok(c.finalPlan.includes('Plan v2 (Taze Revizyon)'));
});

test('updateTools ortak ve motor bazlı CLI araç filtrelerini kaydeder ve spec/context-inspector içine yansır', async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const { mgr, calls } = setup({ reply: agree });
  const c = mgr.create({ topic: 'Araç filtresi testi', participants: two });
  mgr.updateTools(c.id, { disabled: ['subagents:off', 'mcp:rea', 'mcp:lazy'], applyAll: true });
  assert.deepEqual(c.participants[0].disabled, ['subagents:off', 'mcp:rea', 'mcp:lazy']);
  assert.deepEqual(c.participants[1].disabled, ['subagents:off', 'mcp:rea', 'mcp:lazy']);
  mgr.updateTools(c.id, { participantId: c.participants[1].id, disabled: ['mcp:blender'], applyAll: false });
  assert.deepEqual(c.participants[1].disabled, ['mcp:blender']);
  mgr.updateSettings(c.id, { instruction: 'Yalnızca kritik risklere odaklan.' });
  await mgr.start(c.id).promise;
  const claudeCall = calls.find(x => x.spec.engine === 'claude');
  assert.deepEqual(claudeCall.spec.disabled, ['subagents:off', 'mcp:rea', 'mcp:lazy']);
  assert.ok(claudeCall.spec.systemHint.includes('Yalnızca kritik risklere odaklan.'));

  const ci = await import(pathToFileURL(path.resolve(__dirname, '..', 'ui', 'context-inspector.js')).href);
  const sMock = {
    project: 'C:/proje',
    engines: { claude: { installed: true, mcp: ['rea', 'codegraph'], skills: [], plugins: [] } }
  };
  const snap = ci.computeContextSnapshot(sMock, { mode: 'council', council: c, selectedMember: c.participants[0].id });
  assert.equal(snap.mcp.find(m => m.name === 'rea')?.active, false);
  assert.equal(snap.mcp.find(m => m.name === 'codegraph')?.active, true);
  const html = ci.contextInspectorHtml(sMock, { mode: 'council', council: c, selectedMember: c.participants[0].id });
  assert.ok(html.includes('data-cn="openTools"'), 'Konsey bağlam panelinde MCP Yönet butonu bulunmalı');
});


test('evaluateVotes: sıfır oy, tam onay, eksik/hatalı oy (partial), itiraz ve tek motor durumlarını ayırır', () => {
  const { evaluateVotes } = require('../council.cjs');
  const solo = evaluateVotes([], []);
  assert.equal(solo.outcome, 'solo');
  assert.equal(solo.consensus, false);

  const zero = evaluateVotes(['p1', 'p2'], []);
  assert.equal(zero.outcome, 'partial');
  assert.equal(zero.missingCount, 2);
  assert.equal(zero.consensus, false);

  const partialFail = evaluateVotes(['p1', 'p2'], [
    { by: 'p1', verdict: 'agree' },
    { by: 'p2', verdict: 'failed', status: 'failed' }
  ]);
  assert.equal(partialFail.outcome, 'partial');
  assert.equal(partialFail.agreedCount, 1);
  assert.equal(partialFail.failedCount, 1);
  assert.equal(partialFail.consensus, false);

  const both = evaluateVotes(['p1', 'p2'], [
    { by: 'p1', verdict: 'object' },
    { by: 'p2', verdict: 'failed', status: 'failed' }
  ]);
  assert.equal(both.outcome, 'objection');
  assert.equal(both.objectCount, 1);
  assert.equal(both.failedCount, 1);
  assert.equal(both.hasMissing, true);
  assert.equal(both.consensus, false);

  const full = evaluateVotes(['p1', 'p2'], [
    { by: 'p1', verdict: 'agree' },
    { by: 'p2', verdict: 'agree' }
  ]);
  assert.equal(full.outcome, 'full');
  assert.equal(full.consensus, true);
});

test('son onayda bir motor hata verirse partial olur ve consensus false kalır', async () => {
  let failOnApproval = true;
  const { mgr } = setup({
    reply: async (spec, prompt) => {
      if (prompt.startsWith('# Konsey · son onay') && spec.engine === 'gemini' && failOnApproval) {
        throw Error('gemini zaman aşımı');
      }
      return 'Plan metni\nKARAR: KATILIYORUM';
    }
  });
  const c = mgr.create({ topic: 'Kısmi onay testi', participants: [{ engine: 'claude' }, { engine: 'codex' }, { engine: 'gemini' }] });
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, false);
  assert.equal(c.voteSummary.outcome, 'partial');
  assert.equal(c.voteSummary.agreedCount, 1);
  assert.equal(c.voteSummary.failedCount, 1);
  assert.equal(c.voteSummary.expectedCount, 2);
});

test('unknown karar için en çok bir kez kısa soru sorulur; yine unknown kalırsa revizyon açılmaz ve partial kaydedilir', async () => {
  let clarifyCount = 0;
  let synthCount = 0;
  const { mgr } = setup({
    reply: async (spec, prompt) => {
      if (prompt.includes('Karar Netleştirme')) { clarifyCount++; return 'Hâlâ karar satırı yok'; }
      if (prompt.startsWith('# Konsey · ortak nihai plan')) { synthCount++; return '# Ortak Plan v' + synthCount; }
      if (prompt.startsWith('# Konsey · son onay')) return 'Genel olarak fena değil.'; // KARAR satırı yok
      return 'Plan önerisi\nKARAR: KATILIYORUM';
    }
  });
  const c = mgr.create({ topic: 'Unknown oy testi', participants: two });
  await mgr.start(c.id).promise;
  assert.equal(clarifyCount, 1, 'Unknown için yalnızca bir kez kısa soru sorulmalı');
  assert.equal(synthCount, 1, 'Unknown oy gereksiz revizyon açmamalı');
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, false);
  assert.equal(c.voteSummary.outcome, 'partial');
  assert.equal(c.voteSummary.unknownCount, 1);
});

test('revizyondan sonra eski sürümün oyu sayılmaz ve hata veren motor sonraki sürümde de eksik görünür', async () => {
  let codexApprovalCalls = 0;
  const { mgr } = setup({
    reply: async (spec, prompt) => {
      if (prompt.startsWith('# Konsey · ortak nihai plan')) return '# Ortak Plan';
      if (prompt.startsWith('# Konsey · son onay')) {
        if (spec.engine === 'gemini') throw Error('gemini çöktü');
        codexApprovalCalls++;
        return codexApprovalCalls === 1 ? 'Düzeltme lazım.\nKARAR: İTİRAZ' : 'Tamamlandı.\nKARAR: KATILIYORUM';
      }
      return 'Görüş\nKARAR: KATILIYORUM';
    }
  });
  const c = mgr.create({ topic: 'Sabit inceleyici testi', participants: [{ engine: 'claude' }, { engine: 'codex' }, { engine: 'gemini' }] });
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.planVersion, 2);
  assert.ok(c.votes.v1 && c.votes.v2, 'Her sürümün oyları ayrı saklanmalı');
  assert.equal(c.votes.v1.outcome, 'objection');
  assert.equal(c.votes.v2.outcome, 'partial', 'Hata veren gemini v2 sürümünde de eksik görünmeli, sessizce full olmamalı');
  assert.equal(c.votes.v2.failedCount, 1);
  assert.equal(c.consensus, false);
});

test('6. turdan sonra yeniden açma (reopen) iki protokolde de yeni tartışma döngüsü başlatır ve kullanıcı notunu taşır', async () => {
  for (const protocol of ['parallel', 'leader']) {
    let phaseToggle = 'object';
    const { mgr, calls } = setup({
      reply: async (spec, prompt) => {
        if (prompt.includes('Ortak nihai plan') || prompt.startsWith('# Konsey · ortak nihai plan')) return '# Nihai Plan';
        if (prompt.includes('Birleşik Revizyonu')) return '# Revize Plan';
        if (prompt.startsWith('# Konsey · son onay')) return 'Onay.\nKARAR: KATILIYORUM';
        if (phaseToggle === 'object') return 'İtiraz var.\nKARAR: İTİRAZ';
        return 'Yeni döngüde anlaştık.\nKARAR: ONAYLIYORUM';
      }
    });
    const c = mgr.create({ topic: 'Altı tur testi ' + protocol, participants: two, protocol, maxRounds: MAX_ROUNDS });
    await mgr.start(c.id).promise;
    assert.equal(c.round, MAX_ROUNDS);
    assert.equal(c.phase, 'done');

    phaseToggle = 'agree';
    const before = calls.length;
    await mgr.reopen(c.id, 'Performans kısıtını mutlaka ekleyin').promise;
    assert.equal(c.phase, 'done');
    assert.equal(c.cycle, 2);
    assert.ok(c.round > MAX_ROUNDS, `${protocol}: 6. turdan sonra yeniden açma yeni tartışma turu açmalı`);
    assert.ok(c.previousPlan.length > 0, 'Önceki plan saklanmalı');
    const newCalls = calls.slice(before);
    assert.ok(newCalls[0].prompt.includes('Performans kısıtını mutlaka ekleyin'), `${protocol}: ilk tartışma istemi kullanıcı notunu içermeli`);
  }
});

test('roundMode auto (motorlar karar versin) sabit tur sınırı olmadan uzlaşana kadar sürer', async () => {
  let debateCount = 0;
  const { mgr } = setup({
    reply: async (spec, prompt) => {
      if (prompt.includes('sıralı tartışma turu')) {
        debateCount++;
        return debateCount <= 14 ? 'Henüz eksik var.\nKARAR: İTİRAZ' : 'Artık uyumlu.\nKARAR: KATILIYORUM';
      }
      return 'Plan\nKARAR: KATILIYORUM';
    }
  });
  const c = mgr.create({ topic: 'Otonom uzun tartışma', participants: two, roundMode: 'auto' });
  assert.equal(c.roundMode, 'auto');
  assert.equal(c.maxRounds, 0);
  await mgr.start(c.id).promise;
  assert.equal(c.phase, 'done');
  assert.equal(c.consensus, true);
  assert.ok(c.round > MAX_ROUNDS, 'Otonom mod MAX_ROUNDS=6 sınırını aşarak uzlaşmaya gidebilmeli');
});

test('contextOptions.hooks kapalıysa spec.disableHooks true olur, engine.cjs disableAllHooks yazar ve context-inspector yansıtır', async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const engine = require('../engine.cjs');
  const { mgr, calls } = setup({ reply: agree });
  const c = mgr.create({ topic: 'Hook testi', participants: two, contextOptions: { hooks: false } });
  await mgr.start(c.id).promise;
  const claudeCall = calls.find(x => x.spec.engine === 'claude');
  assert.equal(claudeCall.spec.disableHooks, true);
  assert.equal(claudeCall.spec.noMcp, false, 'Hook seçeneği MCP ayarından bağımsız olmalı');

  const inv = engine.invocation(claudeCall.spec, 'test', 'C:/proje', []);
  const settingsIdx = inv.flags.indexOf('--settings');
  assert.ok(settingsIdx >= 0);
  const parsed = JSON.parse(inv.flags[settingsIdx + 1]);
  assert.equal(parsed.disableAllHooks, true);

  const ci = await import(pathToFileURL(path.resolve(__dirname, '..', 'ui', 'context-inspector.js')).href);
  const html = ci.contextInspectorHtml({ project: 'C:/proje', engines: { claude: { installed: true, mcp: [] } } }, { mode: 'council', council: c, selectedMember: c.participants[0].id });
  assert.ok(html.includes('Hook kapalı'));
});

test('clipWords kelime ortasında kesmez; humanizeActivity ve delta canlı konuşma metni üretir', () => {
  const { clipWords, humanizeActivity } = require('../council.cjs');
  assert.equal(clipWords('kısa metin', 40), 'kısa metin');
  const clipped = clipWords('Zihin Konseyi mimari planlama doğrulama', 24);
  assert.ok(clipped.endsWith('…'));
  assert.ok(!clipped.includes('planlam…'), 'Kelime ortasında kesmemeli');
  assert.match(humanizeActivity('Bash · sed -n 303,375p council.cjs'), /council\.cjs.*303-375/);

  const { mgr } = setup({ reply: agree });
  const c = mgr.create({ topic: 'Canlı konuşma', participants: two });
  const p = c.participants[0];
  mgr.activity(c, p, 'Bash · sed -n 10,40p council.cjs');
  assert.match(p.liveStatus.humanText, /council\.cjs/);
  assert.match(p.liveStatus.cmdText, /sed -n 10,40p/);
  mgr.activity(c, p, { delta: 'Mevcut oylama mantığını inceledim ve iki hata buldum.' });
  assert.equal(p.liveStatus.kind, 'yazıyor');
  assert.match(p.liveStatus.speechText, /iki hata buldum/);
  assert.match(p.liveStatus.cmdText, /sed -n 10,40p/, 'Alt terminal bilgisi saklanmamalı');
});

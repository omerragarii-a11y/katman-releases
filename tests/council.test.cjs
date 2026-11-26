const test = require('node:test');
const assert = require('node:assert/strict');
const { CouncilManager, normalizeCouncils, parseVerdict, stripVerdict, computeCouncilStats, MAX_ROUNDS } = require('../council.cjs');

// Sahte runner: her çağrıyı kaydeder, yanıtı reply(spec, prompt, n) belirler.
function setup({ reply, installed = null, memory = null } = {}) {
  const state = { project: 'C:/proje', councils: [] };
  const calls = [];
  const runner = async (spec, prompt, root, signal, onActivity) => {
    calls.push({ spec, prompt, root });
    onActivity({ kind: 'say', text: 'inceliyorum' });
    const out = await reply(spec, prompt, calls.length, signal);
    return { sessionId: spec.engine + '-sid', text: out, context: { contextTokens: 1000 } };
  };
  const mgr = new CouncilManager({ getState: () => state, changed: () => {}, runner, memory, getInstalled: () => installed });
  return { state, calls, mgr };
}
const two = [{ engine: 'claude' }, { engine: 'codex' }];
const agree = async () => 'Plan: önce testler.\nKARAR: KATILIYORUM';
const object = async () => 'Eksik var.\nKARAR: İTİRAZ';
const systemTexts = c => c.messages.filter(m => m.kind === 'system').map(m => m.text);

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

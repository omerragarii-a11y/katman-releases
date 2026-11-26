'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const dc = require('../decision-cards.cjs');
const { KatmanMcpBridge, allowedToolsFor, sanitizeConsultationText } = require('../katman-mcp-bridge.cjs');

async function postMcp(url, token, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

test('Step 18 (B5+E8): karar karti sozlesmesi zorunlu oneri, geri alinamaz kilit, son tarih ve el sikisma akisini uygular', () => {
  assert.throws(() => dc.createDecisionCard({ title: 'Soru', type: 'evet_hayir', recommendation: '', rationale: 'neden' }), /önerisi/);
  assert.throws(() => dc.createDecisionCard({ title: 'Soru', type: 'tek', options: ['Tek'], recommendation: 'Tek', rationale: 'neden' }), /en az 2/);

  const card = dc.createDecisionCard({
    title: 'Veritabani tablosunu sil?',
    type: 'evet_hayir',
    recommendation: 'Hayır, yedek almadan silme',
    rationale: 'Geri dönüşü olmayan veri kaybı riski var',
    irreversible: true,
    deadlineMs: 60_000,
    expiryPolicy: 'escalate_lead'
  }, []);
  assert.match(card.id, /^K-\d{4}$/);
  assert.equal(card.state, 'bekliyor');

  assert.throws(() => dc.answerDecision(card, false), /Geri alınamaz işlem kilidi/);
  dc.answerDecision(card, false, { confirmIrreversible: true });
  assert.equal(card.state, 'cevaplandi');
  dc.acknowledgeDecision(card);
  assert.equal(card.state, 'anlasildi');
  dc.markDecisionApplied(card, 'Tablo korundu ve yedek alındı.');
  assert.equal(card.state, 'uygulandi');

  const expCard = dc.createDecisionCard({
    title: 'Varsayılan port?',
    type: 'tek',
    options: ['3000', '8080'],
    recommendation: '3000',
    rationale: 'Mevcut dokümanla uyumlu',
    deadlineMs: 1000,
    expiryPolicy: 'use_recommendation',
    now: 1000
  }, [card]);
  const ev = dc.evaluateExpiredDecisions([expCard], 5000);
  assert.equal(ev[0].action, 'auto_recommended');
  assert.equal(expCard.state, 'cevaplandi');
  assert.equal(expCard.answer, '3000');
});

test('Step 16-21 (A4+N5+E6+E13+B9): KatmanMcpBridge bilet dogrular, yetkiye gore arac filtreler, Kanban/delegasyon/danisma calistirir', async () => {
  const state = {
    tasks: [{ id: 't1', title: 'Login duzelt', status: 'Yapılacak', target: 'team1' }],
    agents: [
      { id: 'lead', name: 'Lider', enabled: true },
      { id: 'sec', name: 'Guvenlik', enabled: true }
    ],
    teams: [{ id: 'team1', lead: 'lead', members: ['lead', 'sec'] }],
    decisionCards: [],
    permissionCards: [],
    roomMessages: []
  };
  const delegated = [];
  const bridge = new KatmanMcpBridge({
    getState: () => state,
    onDelegate: async (_ctx, job) => { delegated.push(job); return { ok: true, jobId: job.jobId || 'dyn-1' }; },
    onWithdraw: async (_ctx, req) => ({ ok: true, withdrawn: req.jobId }),
    onConsultAgent: async (_ctx, target, q) => `(${target.name}) İnceledim: ${q.slice(0, 40)}`
  });
  const { url } = await bridge.start();
  try {
    // Bilet olmadan 401
    const unauth = await postMcp(url, '', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(unauth.status, 401);

    // Read yetkili bilette yazma ve lider araclari gorunmez
    const readTok = bridge.issueTicket({ sessionKey: 'normal:c1', access: 'read', agentId: 'sec' }).token;
    const readList = await postMcp(url, readTok, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const readNames = readList.json.result.tools.map(t => t.name);
    assert.ok(readNames.includes('kanban_list'));
    assert.ok(!readNames.includes('kanban_claim'));
    assert.ok(!readNames.includes('team_delegate'));

    // Read biletiyle yazma araci cagirma reddedilir
    const denied = await postMcp(url, readTok, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'kanban_claim', arguments: { taskId: 't1' } } });
    assert.match(denied.json.error.message, /Erişim reddedildi/);

    // Lider write bileti: Kanban claim/update, delegasyon, oda mesaji, izin karti, ajan danisma hepsi calisir
    const leadTok = bridge.issueTicket({ sessionKey: 'team:team1', access: 'write', agentId: 'lead', teamId: 'team1', taskId: 't1', isLead: true }).token;
    const claim = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'kanban_claim', arguments: { taskId: 't1' } } });
    assert.equal(claim.json.result.structuredContent.status, 'Yapılıyor');

    const upd = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'kanban_update', arguments: { taskId: 't1', dodText: 'Unit test gecti', dodDone: true } } });
    assert.equal(upd.json.result.structuredContent.dod[0].done, true);

    const del = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'team_delegate', arguments: { agentId: 'sec', task: 'Güvenlik taraması yap' } } });
    assert.equal(del.json.result.structuredContent.ok, true);
    assert.equal(delegated.length, 1);

    const room = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'room_post', arguments: { text: '@Guvenlik auth dosyasina bak', mentionAgentId: 'sec' } } });
    assert.equal(room.json.result.structuredContent.ok, true);
    assert.equal(state.roomMessages.length, 1);

    // Danismada gizli bilgi + ozel not temizlenir (B9)
    const consult = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'ask_agent', arguments: { targetAgentId: 'sec', question: 'password=mysecretpassword123456 [PRIVATE]gizli[/PRIVATE] auth uygun mu?' } } });
    assert.equal(consult.json.result.structuredContent.ok, true);
    assert.ok(!consult.json.result.structuredContent.reply.includes('mysecretpassword123456'));
    assert.ok(!sanitizeConsultationText('[PRIVATE]gizli[/PRIVATE]').includes('gizli'));

    // Izin karti + oturum onayi onbellegi (N5)
    const perm = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'permission_request', arguments: { kind: 'mcp_trust', toolName: 'deploy', serverName: 'cloud', summary: 'Üretime yayınla', riskLevel: 'high' } } });
    assert.equal(perm.json.result.structuredContent.pending, true);
    assert.equal(state.permissionCards.length, 1);
    bridge.recordSessionApproval('team:team1', 'deploy');
    const perm2 = await postMcp(url, leadTok, { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'permission_request', arguments: { toolName: 'deploy', summary: 'Tekrar' } } });
    assert.equal(perm2.json.result.structuredContent.cached, true);
  } finally {
    await bridge.stop();
  }
});

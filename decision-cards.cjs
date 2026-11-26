'use strict';
// Yapilandirilmis Karar Kartlari (K-xxxx, B5+E8) ve Izin/Guardrail/MCP Guven Kartlari (P-xxxx, N5).
// Normal Sohbet, Bireysel Ajan ve Ekip Modu icin ortak sozlesme ve el sikisma durum makinesi.

const DECISION_TYPES = ['tek', 'coklu', 'evet_hayir', 'metin', 'sayi'];
const EXPIRY_POLICIES = ['pause', 'escalate_lead', 'use_recommendation'];
const HANDSHAKE_STATES = ['bekliyor', 'cevaplandi', 'anlasildi', 'uygulandi', 'suresi_doldu', 'iptal'];

let seqK = 0;
let seqP = 0;

function nextDecisionId(existing = []) {
  let max = seqK;
  for (const c of existing || []) {
    const m = /^K-(\d+)$/.exec(String(c?.id || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  seqK = max + 1;
  return 'K-' + String(seqK).padStart(4, '0');
}

function nextPermissionId(existing = []) {
  let max = seqP;
  for (const c of existing || []) {
    const m = /^P-(\d+)$/.exec(String(c?.id || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  seqP = max + 1;
  return 'P-' + String(seqP).padStart(4, '0');
}

function createDecisionCard(input = {}, existing = []) {
  const title = String(input.title || input.question || '').trim().slice(0, 240);
  if (!title) throw Error('Karar kartı başlığı/sorusu gerekli.');

  const type = DECISION_TYPES.includes(input.type) ? input.type : 'tek';
  const recommendation = String(input.recommendation || '').trim().slice(0, 400);
  const rationale = String(input.rationale || '').trim().slice(0, 1000);
  if (!recommendation) throw Error('Karar kartında ajanın önerisi (recommendation) zorunludur.');
  if (!rationale) throw Error('Karar kartında öneri gerekçesi (rationale) zorunludur.');

  const options = Array.isArray(input.options)
    ? input.options.map(o => typeof o === 'string'
      ? { id: o.slice(0, 80), label: o.slice(0, 160), detail: '' }
      : { id: String(o?.id || o?.label || '').slice(0, 80), label: String(o?.label || o?.id || '').slice(0, 160), detail: String(o?.detail || '').slice(0, 300) }
    ).filter(o => o.label)
    : [];

  if ((type === 'tek' || type === 'coklu') && options.length < 2) {
    throw Error('Seçmeli karar kartı en az 2 seçenek içermelidir.');
  }

  const now = Number(input.now) || Date.now();
  const deadlineMs = Number(input.deadlineMs) > 0 ? Math.min(24 * 60 * 60 * 1000, Number(input.deadlineMs)) : 0;
  const expiryPolicy = EXPIRY_POLICIES.includes(input.expiryPolicy) ? input.expiryPolicy : 'pause';

  return {
    id: nextDecisionId(existing),
    kind: 'decision_card',
    type,
    title,
    context: String(input.context || '').trim().slice(0, 2000),
    options,
    recommendation,
    rationale,
    irreversible: Boolean(input.irreversible),
    nonBlocking: input.nonBlocking !== false, // Ekipte paralel uyeleri bloklamaz
    taskId: String(input.taskId || '').slice(0, 80),
    agentId: String(input.agentId || '').slice(0, 80),
    teamId: String(input.teamId || '').slice(0, 80),
    state: 'bekliyor',
    answer: null,
    answeredBy: '',
    answeredAt: 0,
    acknowledgedAt: 0,
    appliedAt: 0,
    appliedEvidence: '',
    createdAt: now,
    deadlineAt: deadlineMs ? now + deadlineMs : 0,
    expiryPolicy
  };
}

function answerDecision(card, value, { confirmIrreversible = false, by = 'user', now = Date.now() } = {}) {
  if (!card || card.state !== 'bekliyor') throw Error('Bu karar kartı şu an yanıt beklemiyor.');
  if (card.irreversible && !confirmIrreversible) {
    throw Error('Geri alınamaz işlem kilidi: bu kararı onaylamak için açık onay (confirmIrreversible) gerekli.');
  }
  if (card.type === 'evet_hayir') {
    if (typeof value !== 'boolean') throw Error('evet_hayir kararı boolean değer bekler.');
  } else if (card.type === 'sayi') {
    if (!Number.isFinite(Number(value))) throw Error('sayi kararı geçerli bir sayı bekler.');
    value = Number(value);
  } else if (card.type === 'coklu') {
    if (!Array.isArray(value) || !value.length) throw Error('coklu karar en az bir seçim bekler.');
  } else if (card.type === 'tek') {
    const str = String(value || '').trim();
    if (!str) throw Error('Bir seçenek seçmelisiniz.');
    value = str;
  } else {
    const str = String(value || '').trim();
    if (!str) throw Error('Metin yanıtı boş olamaz.');
    value = str.slice(0, 4000);
  }
  card.answer = value;
  card.answeredBy = String(by || 'user').slice(0, 60);
  card.answeredAt = now;
  card.state = 'cevaplandi';
  return card;
}

function acknowledgeDecision(card, now = Date.now()) {
  if (!card || card.state !== 'cevaplandi') throw Error('Yalnız cevaplanmış karar anlaşıldı olarak işaretlenebilir.');
  card.state = 'anlasildi';
  card.acknowledgedAt = now;
  return card;
}

function markDecisionApplied(card, evidence = '', now = Date.now()) {
  if (!card || !['cevaplandi', 'anlasildi'].includes(card.state)) {
    throw Error('Karar önce cevaplanmış veya anlaşılmış olmalıdır.');
  }
  card.state = 'uygulandi';
  card.appliedAt = now;
  card.appliedEvidence = String(evidence || '').trim().slice(0, 1000);
  return card;
}

function evaluateExpiredDecisions(cards = [], now = Date.now()) {
  const events = [];
  for (const c of cards || []) {
    if (!c || c.state !== 'bekliyor' || !c.deadlineAt || now < c.deadlineAt) continue;
    if (c.expiryPolicy === 'use_recommendation' && !c.irreversible) {
      c.answer = c.recommendation;
      c.answeredBy = 'auto-expiry';
      c.answeredAt = now;
      c.state = 'cevaplandi';
      events.push({ id: c.id, action: 'auto_recommended' });
    } else if (c.expiryPolicy === 'escalate_lead') {
      c.escalatedToLead = true;
      events.push({ id: c.id, action: 'escalated_lead' });
    } else {
      c.state = 'suresi_doldu';
      events.push({ id: c.id, action: 'expired_paused' });
    }
  }
  return events;
}

// Izin / Guardrail / MCP Guven Karti (N5)
function createPermissionCard(input = {}, existing = []) {
  const kind = ['tool', 'guardrail', 'mcp_trust', 'elicitation'].includes(input.kind) ? input.kind : 'tool';
  const summary = String(input.summary || input.toolName || '').trim().slice(0, 400);
  if (!summary) throw Error('İzin kartı açıklaması gerekli.');
  return {
    id: nextPermissionId(existing),
    kind,
    toolName: String(input.toolName || '').slice(0, 120),
    serverName: String(input.serverName || '').slice(0, 120),
    summary,
    detail: String(input.detail || '').slice(0, 2000),
    riskLevel: ['low', 'medium', 'high'].includes(input.riskLevel) ? input.riskLevel : 'medium',
    reversible: input.reversible !== false,
    sessionKey: String(input.sessionKey || '').slice(0, 120),
    agentId: String(input.agentId || '').slice(0, 80),
    state: 'bekliyor', // bekliyor | approved_once | approved_session | denied
    decisionBy: '',
    decidedAt: 0,
    createdAt: Number(input.now) || Date.now()
  };
}

function decidePermissionCard(card, decision, { by = 'user', now = Date.now() } = {}) {
  if (!card || card.state !== 'bekliyor') throw Error('İzin kartı artık beklemiyor.');
  if (!['approved_once', 'approved_session', 'denied'].includes(decision)) {
    throw Error('Geçersiz izin kararı.');
  }
  card.state = decision;
  card.decisionBy = String(by || 'user').slice(0, 60);
  card.decidedAt = now;
  return card;
}

module.exports = {
  DECISION_TYPES,
  EXPIRY_POLICIES,
  HANDSHAKE_STATES,
  createDecisionCard,
  answerDecision,
  acknowledgeDecision,
  markDecisionApplied,
  evaluateExpiredDecisions,
  createPermissionCard,
  decidePermissionCard
};

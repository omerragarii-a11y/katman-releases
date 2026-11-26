'use strict';
// Model Yonlendirici (Oneri Modu, N10), Maliyet Dokumu (E14) ve Takim Kapsam Siniri (E14).
// Katman kullanicinin haberi olmadan model degistirmez; yalniz gerekceli oneri sunar.

const path = require('node:path');

const LIGHT_RE = /^(merhaba|selam|sa|hi|hello|tesekkur|teşekkür|tamam|ok|evet|hayir|hayır|nedir|nasil|nasıl|ozet|özet|kısaca)\b/i;
const HEAVY_RE = /\b(mimari|refactor|güvenlik|security|audit|migration|paralel|optimiz|kök neden|root cause|distributed|kernel|reverse|decompile|tüm proje)\b/i;

function suggestModelAndEffort(promptText, { engine = 'claude', currentModel = '', currentEffort = '' } = {}) {
  const txt = String(promptText || '').trim();
  const len = txt.length;
  const isLight = len < 90 && (LIGHT_RE.test(txt) || !/[{};\n]/.test(txt));
  const isHeavy = len > 800 || HEAVY_RE.test(txt);

  let tier = 'balanced';
  let reason = 'Standart kodlama görevi: hız ve kalite dengesi uygun.';
  if (isLight && !isHeavy) {
    tier = 'fast';
    reason = 'Kısa ve hafif istek: hızlı/ekonomik model ve düşük efor ile kotadan tasarruf edilebilir.';
  } else if (isHeavy) {
    tier = 'deep';
    reason = 'Kapsamlı mimari veya çok adımlı görev: yüksek akıl yürütme düzeyi önerilir.';
  }

  const recs = {
    claude: {
      fast: { model: 'sonnet', effort: 'low' },
      balanced: { model: 'sonnet', effort: 'medium' },
      deep: { model: 'opus', effort: 'high' }
    },
    codex: {
      fast: { model: 'gpt-5.6-luna', effort: 'low' },
      balanced: { model: 'gpt-5.6-terra', effort: 'medium' },
      deep: { model: 'gpt-5.6-codex', effort: 'high' }
    },
    gemini: {
      fast: { model: 'gemini-3.8-flash-low', effort: 'low' },
      balanced: { model: 'gemini-4-neon-medium', effort: 'medium' },
      deep: { model: 'gemini-4-carbon-xhigh', effort: 'high' }
    }
  };
  const pick = (recs[engine] || recs.claude)[tier];
  const alreadyMatches = Boolean(
    currentModel && currentModel.toLowerCase().includes(pick.model.toLowerCase()) &&
    (!currentEffort || currentEffort === pick.effort)
  );
  return {
    suggestionOnly: true,
    engine,
    tier,
    recommendedModel: pick.model,
    recommendedEffort: pick.effort,
    reason,
    alreadyMatches
  };
}

// Mesaj / ajan / uye / dalga bazinda ayrintili maliyet ve token dokumu (N10 + E14).
function computeCostBreakdown(state = {}) {
  const byNormalChat = [];
  let totalCost = 0;
  let totalTokens = 0;
  let totalCacheRead = 0;
  let totalCacheWrite = 0;

  for (const c of state.normalChats || []) {
    const turns = [];
    let chatCost = 0, chatTokens = 0, cRead = 0, cWrite = 0;
    for (const m of c.messages || []) {
      if (m.role !== 'assistant' || m.running) continue;
      const cost = typeof m.cost === 'number' ? m.cost : 0;
      const tok = Number(m.tokens) || 0;
      const cr = Number(m.usageBreakdown?.cacheRead) || 0;
      const cw = Number(m.usageBreakdown?.cacheWrite) || 0;
      chatCost += cost; chatTokens += tok; cRead += cr; cWrite += cw;
      turns.push({ id: m.id, model: m.model || c.model || '', tokens: tok, cacheRead: cr, cacheWrite: cw, cost, time: m.time || 0 });
    }
    totalCost += chatCost; totalTokens += chatTokens; totalCacheRead += cRead; totalCacheWrite += cWrite;
    byNormalChat.push({ id: c.id, title: c.title || 'Normal sohbet', engine: c.engine, cost: chatCost, tokens: chatTokens, cacheRead: cRead, cacheWrite: cWrite, turns });
  }

  const byAgent = new Map();
  const byStage = { plan: { cost: 0, tokens: 0, count: 0 }, job: { cost: 0, tokens: 0, count: 0 }, qa: { cost: 0, tokens: 0, count: 0 }, review: { cost: 0, tokens: 0, count: 0 }, solo: { cost: 0, tokens: 0, count: 0 } };
  for (const t of state.tasks || []) {
    for (const m of t.metrics || []) {
      const aid = m.agent || 'unknown';
      const cur = byAgent.get(aid) || { agentId: aid, engine: m.engine || '', cost: 0, tokens: 0, cacheRead: 0, cacheWrite: 0, turns: 0 };
      const cost = typeof m.cost === 'number' ? m.cost : 0;
      const tok = Number(m.tokens) || 0;
      const cr = Number(m.cacheRead) || 0;
      const cw = Number(m.cacheWrite) || 0;
      cur.cost += cost; cur.tokens += tok; cur.cacheRead += cr; cur.cacheWrite += cw; cur.turns++;
      byAgent.set(aid, cur);
      totalCost += cost; totalTokens += tok; totalCacheRead += cr; totalCacheWrite += cw;
      const stg = byStage[m.stage] ? m.stage : 'solo';
      byStage[stg].cost += cost; byStage[stg].tokens += tok; byStage[stg].count++;
    }
  }

  return {
    totalCost: Number(totalCost.toFixed(6)),
    totalTokens,
    totalCacheRead,
    totalCacheWrite,
    byNormalChat,
    byAgent: [...byAgent.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
    byStage
  };
}

// Takim kapsam siniri (E14): izinli ve yasakli klasor desenlerine gore dosya yolunu denetler.
function normRel(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function matchesPrefix(rel, pattern) {
  const clean = normRel(pattern).replace(/\/\*+$/, '').replace(/\/+$/, '');
  if (!clean || clean === '.') return true;
  return rel === clean || rel.startsWith(clean + '/');
}

function validateScopePaths(files = [], { allowPaths = [], denyPaths = [] } = {}) {
  const allow = (Array.isArray(allowPaths) ? allowPaths : []).map(normRel).filter(Boolean);
  const deny = (Array.isArray(denyPaths) ? denyPaths : []).map(normRel).filter(Boolean);
  const violations = [];
  for (const f of files || []) {
    const rel = normRel(f);
    if (!rel) continue;
    if (rel.includes('..') || path.isAbsolute(f)) {
      violations.push({ file: f, reason: 'Proje kökü dışında veya geçersiz yol.' });
      continue;
    }
    const deniedBy = deny.find(p => matchesPrefix(rel, p));
    if (deniedBy) {
      violations.push({ file: rel, reason: `Yasaklı kapsam içinde: ${deniedBy}` });
      continue;
    }
    if (allow.length && !allow.some(p => matchesPrefix(rel, p))) {
      violations.push({ file: rel, reason: `İzinli klasörler dışında (${allow.join(', ')})` });
    }
  }
  return { ok: violations.length === 0, violations };
}

module.exports = {
  suggestModelAndEffort,
  computeCostBreakdown,
  validateScopePaths
};

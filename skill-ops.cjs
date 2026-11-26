'use strict';
// Skill Onerisi, Surumleme / Geri Alma, Motorlar Arasi Senkron ve Sir Taramasi (B10).
// + Ekip Kompozisyonu Onerisi ve Optimizasyon (E11).
// + Izinli Tarayici / Bilgisayar Kullanimi Kapisi (B11).

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { findSecrets } = require('./secrets.cjs');

// === B10: Skill Operations ===

function safeSkillName(name) {
  const clean = String(name || '').trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!clean) throw Error('Geçersiz beceri (skill) adı.');
  return clean;
}

// Hafizada tekrarlanan etiket/ders gruplarindan yeni SKILL.md taslagi onerir.
function proposeSkillsFromMemory(notes = [], { minRepeat = 3 } = {}) {
  const byTag = new Map();
  for (const n of notes || []) {
    if (!n || n.status !== 'active') continue;
    for (const tag of n.tags || []) {
      const k = String(tag).toLowerCase();
      if (!byTag.has(k)) byTag.set(k, []);
      byTag.get(k).push(n);
    }
  }
  const proposals = [];
  for (const [tag, group] of byTag.entries()) {
    if (group.length < minRepeat) continue;
    const bullets = group.slice(0, 8).map(n => `- **${n.title}**: ${String(n.body || '').replace(/\s+/g, ' ').slice(0, 220)}`).join('\n');
    const draft = `---\nname: ${safeSkillName(tag)}\ndescription: Katman hafızasındaki tekrarlayan #${tag} kuralları\n---\n\n# ${tag}\n\n${bullets}\n`;
    proposals.push({
      skillName: safeSkillName(tag),
      tag,
      noteCount: group.length,
      draft
    });
  }
  return proposals.sort((a, b) => b.noteCount - a.noteCount);
}

function scanSkillSecrets(content) {
  const hits = findSecrets(String(content || ''));
  return { clean: hits.length === 0, secrets: hits };
}

function saveSkillVersion(root, skillName, content) {
  const name = safeSkillName(skillName);
  const scan = scanSkillSecrets(content);
  if (!scan.clean) {
    throw Error('Güvenlik engeli: beceri içeriğinde gizli bilgi tespit edildi (' + scan.secrets.join(', ') + ').');
  }
  const verDir = path.join(root, '.katman', 'skill-versions', name);
  fs.mkdirSync(verDir, { recursive: true });
  const versionId = 'v-' + Date.now() + '-' + randomUUID().slice(0, 6);
  const file = path.join(verDir, versionId + '.md');
  fs.writeFileSync(file, String(content || ''), 'utf8');
  return { name, versionId, file };
}

function listSkillVersions(root, skillName) {
  const name = safeSkillName(skillName);
  const verDir = path.join(root, '.katman', 'skill-versions', name);
  if (!fs.existsSync(verDir)) return [];
  return fs.readdirSync(verDir)
    .filter(f => f.endsWith('.md'))
    .sort()
    .reverse()
    .map(f => ({ versionId: f.replace(/\.md$/, ''), file: path.join(verDir, f) }));
}

function rollbackSkillVersion(root, skillName, versionId, targetSkillFile) {
  const name = safeSkillName(skillName);
  const cleanVer = String(versionId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const verFile = path.join(root, '.katman', 'skill-versions', name, cleanVer + '.md');
  if (!fs.existsSync(verFile)) throw Error('Geri alınacak beceri sürümü bulunamadı.');
  const content = fs.readFileSync(verFile, 'utf8');
  if (targetSkillFile) {
    fs.mkdirSync(path.dirname(targetSkillFile), { recursive: true });
    fs.writeFileSync(targetSkillFile, content, 'utf8');
  }
  return { name, versionId: cleanVer, content };
}

// Motorlar arasi skill senkronu: proje ici .claude/skills, .codex/skills, .agents/skills hedeflerine yazar (sir taramali).
function syncSkillAcrossEngines(root, skillName, content, engines = ['claude', 'codex', 'agents']) {
  const name = safeSkillName(skillName);
  const scan = scanSkillSecrets(content);
  if (!scan.clean) {
    throw Error('Güvenlik engeli: senkron öncesi beceride gizli bilgi bulundu (' + scan.secrets.join(', ') + ').');
  }
  const dirMap = {
    claude: path.join(root, '.claude', 'skills', name, 'SKILL.md'),
    codex: path.join(root, '.codex', 'skills', name, 'SKILL.md'),
    agents: path.join(root, '.agents', 'skills', name, 'SKILL.md')
  };
  const written = [];
  for (const eng of engines) {
    const dest = dirMap[eng];
    if (!dest) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, String(content || ''), 'utf8');
    written.push({ engine: eng, path: dest });
  }
  return { name, written };
}

// === E11: Team Composition Proposals & Optimization ===

const AUTONOMY_MODES = ['oneri', 'onayli', 'otomatik'];

function analyzeTeamOptimization(team, agents = [], tasks = [], roles = []) {
  if (!team) return null;
  const members = (team.members || []).map(id => agents.find(a => a.id === id)).filter(Boolean);
  const roleKinds = new Set(members.map(m => roles.find(r => r.id === m.role)?.kind || ''));
  const teamTasks = (tasks || []).filter(t => t.target === team.id);
  const proposals = [];

  if (!roleKinds.has('qa') && teamTasks.length >= 2) {
    proposals.push({
      id: 'prop-add-qa',
      kind: 'add_role',
      roleKind: 'qa',
      title: 'Takıma QA / Doğrulama üyesi ekle',
      rationale: `${teamTasks.length} görev yürütüldü ancak takımda ayrı bir QA rolü bulunmuyor.`
    });
  }
  const failCount = teamTasks.filter(t => t.status === 'Beklemede' && t.error).length;
  if (failCount >= 2 && members.length > 0) {
    proposals.push({
      id: 'prop-serial-guard',
      kind: 'tune_limits',
      patch: { maxParallel: 2, recoveries: 2 },
      title: 'Paralelliği 2 ile sınırla ve kurtarma turunu artır',
      rationale: `Son görevlerde ${failCount} hata görüldü; daha kontrollü dalga boyutu kararlılığı artırır.`
    });
  }

  const memberStats = members.map(m => {
    const metrics = teamTasks.flatMap(t => (t.metrics || []).filter(x => x.agent === m.id));
    const cost = metrics.reduce((s, x) => s + (typeof x.cost === 'number' ? x.cost : 0), 0);
    const tokens = metrics.reduce((s, x) => s + (Number(x.tokens) || 0), 0);
    const avgMs = metrics.length ? Math.round(metrics.reduce((s, x) => s + (Number(x.timings?.totalMs) || 0), 0) / metrics.length) : 0;
    return { id: m.id, name: m.name, engine: m.engine, turns: metrics.length, tokens, cost: Number(cost.toFixed(4)), avgMs };
  });

  return {
    teamId: team.id,
    autonomyMode: AUTONOMY_MODES.includes(team.autonomyMode) ? team.autonomyMode : 'oneri',
    proposals,
    memberStats
  };
}

function applyTeamProposalWithUndo(team, proposal) {
  if (!team || !proposal) throw Error('Geçersiz ekip önerisi.');
  const undoSnapshot = structuredClone({ limits: team.limits || {}, members: [...(team.members || [])] });
  if (proposal.kind === 'tune_limits' && proposal.patch) {
    team.limits = { ...(team.limits || {}), ...proposal.patch };
  }
  return { applied: true, undoSnapshot };
}

// === B11: Permission-Gated Browser / CUA Bridge ===

const FORBIDDEN_CUA_RE = /\b(odeme|ödeme|payment|checkout|credit\s*card|kredi\s*karti|password|sifre|şifre|banka|2fa|otp)\b/i;

class CuaPermissionGate {
  constructor() {
    this.approvedDomains = new Map(); // sessionKey -> Set(domain)
    this.auditLog = [];
  }

  approveDomain(sessionKey, domain, { by = 'user' } = {}) {
    const key = String(sessionKey || '');
    const dom = String(domain || '').toLowerCase().trim();
    if (!key || !dom) throw Error('Oturum ve alan adı gerekli.');
    if (!this.approvedDomains.has(key)) this.approvedDomains.set(key, new Set());
    this.approvedDomains.get(key).add(dom);
    this.auditLog.push({ type: 'approve_domain', sessionKey: key, domain: dom, by, time: Date.now() });
    return true;
  }

  revokeSession(sessionKey) {
    this.approvedDomains.delete(String(sessionKey || ''));
  }

  evaluateAction({ sessionKey = '', action = 'navigate', url = '', summary = '', explicitUserConsent = false } = {}) {
    const text = `${url} ${summary}`;
    const entry = { action, url: String(url || '').slice(0, 300), summary: String(summary || '').slice(0, 200), sessionKey, time: Date.now() };

    if (FORBIDDEN_CUA_RE.test(text)) {
      const res = { allowed: false, reason: 'Hassas işlem (ödeme, şifre, 2FA veya banka alanı) CUA kapısı tarafından engellendi.' };
      this.auditLog.push({ ...entry, decision: 'blocked_sensitive' });
      return res;
    }

    let domain = '';
    if (url) {
      try { domain = new URL(url).hostname.toLowerCase(); } catch { domain = ''; }
    }
    const domainApproved = Boolean(domain && this.approvedDomains.get(String(sessionKey))?.has(domain));
    if (!explicitUserConsent && !domainApproved) {
      const res = { allowed: false, needsApproval: true, domain, reason: 'Tarayıcı / bilgisayar kullanımı için açık kullanıcı onayı gerekli.' };
      this.auditLog.push({ ...entry, decision: 'needs_approval', domain });
      return res;
    }

    this.auditLog.push({ ...entry, decision: 'allowed', domain });
    return { allowed: true, domain };
  }
}

module.exports = {
  safeSkillName,
  proposeSkillsFromMemory,
  scanSkillSecrets,
  saveSkillVersion,
  listSkillVersions,
  rollbackSkillVersion,
  syncSkillAcrossEngines,
  AUTONOMY_MODES,
  analyzeTeamOptimization,
  applyTeamProposalWithUndo,
  CuaPermissionGate
};

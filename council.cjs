'use strict';
// Zihin Konseyi (Kolektif AI Sentez Odası): birden çok CLI motoru aynı proje üzerinde
// önce bağımsız (veya lider-denetim protokolüyle) plan çıkarır, ardından turlar hâlinde
// birbirinin planını eleştirir ve uzlaşınca ortak bir nihai plan yazar.
// Motorlar salt okunur çalışır; hiçbir dosya değiştirilmez.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 4;
const DEFAULT_ROUNDS = 3;
const MAX_ROUNDS = 6;
const MAX_APPROVAL_REVISIONS = 2;
const MAX_COUNCILS = 30;
const MAX_TOPIC = 12000;
const MAX_TEXT = 40000;
const PEER_TEXT_LIMIT = 9000;
const MAX_STEPS = 80;
const MAX_MESSAGES = 120;
const MAX_PRIVATE_MESSAGES = 40;
const ENGINE_IDS = ['claude', 'codex', 'gemini', 'opencode'];
const ENGINE_NAMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity', opencode: 'OpenCode' };
const PROTOCOLS = ['parallel', 'leader'];
const ACTIVE_PHASES = ['planning', 'debate', 'synthesis', 'approval'];
const PHASE_LABELS = {
  draft: 'Kurulum hazır',
  planning: 'Planlama',
  awaiting_debate: 'Tartışmaya hazır',
  debate: 'Sıralı tartışma',
  synthesis: 'Nihai plan yazılıyor',
  approval: 'Son onay',
  done: 'Tamamlandı',
  stopped: 'Durduruldu',
  failed: 'Başarısız'
};

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const clip = (text, max) => { const t = String(text || ''); return t.length > max ? t.slice(0, max) + '\n…(kısaltıldı)' : t; };

function slugifyCouncil(title) {
  const trMap = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'İ': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'Ç': 'c', 'Ğ': 'g', 'Ö': 'o', 'Ş': 's', 'Ü': 'u' };
  const ascii = String(title || 'konsey-plani').replace(/[çğıİöşüÇĞÖŞÜ]/g, ch => trMap[ch] || ch).toLowerCase();
  return ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'konsey-plani';
}

function normalizeDisabledList(raw) {
  if (!Array.isArray(raw)) return ['subagents:off'];
  return [...new Set(raw.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 400);
}

// Son "KARAR:" satırını okur. Bulunamazsa 'unknown' döner (uzlaşma sayılmaz).
function parseVerdict(text) {
  const re = /KARAR\s*\**\s*[:：]\s*\**\s*(KATILIYORUM|KATILMIYORUM|İTİRAZ|ITIRAZ|ONAYLIYORUM)/giu;
  let last = '';
  for (const m of String(text || '').matchAll(re)) last = m[1].toLocaleUpperCase('tr-TR');
  if (!last) return 'unknown';
  return last === 'KATILIYORUM' || last === 'ONAYLIYORUM' ? 'agree' : 'object';
}
const stripVerdict = text => String(text || '').replace(/\n?[^\n]*KARAR\s*\**\s*[:：][^\n]*\s*$/iu, '').trim();

function normalizeContextOptions(opts) {
  return {
    memory: opts?.memory !== false,
    decisions: opts?.decisions !== false,
    deepInspect: opts?.deepInspect !== false
  };
}

function normalizeParticipant(p, i, installed) {
  const engine = ENGINE_IDS.includes(p?.engine) ? p.engine : '';
  if (!engine) throw Error('Geçersiz motor seçimi.');
  if (installed && !installed.includes(engine)) throw Error((ENGINE_NAMES[engine] || engine) + ' kurulu değil.');
  return {
    id: randomUUID(),
    engine,
    model: str(p.model, 200),
    effort: str(p.effort, 20),
    name: str(p.name, 60) || ENGINE_NAMES[engine],
    disabled: normalizeDisabledList(p.disabled),
    seat: i,
    status: 'idle',
    sessionId: '',
    liveStatus: null,
    steps: [],
    lastContext: null,
    usage: null,
    tokens: 0,
    cost: 0,
    turns: 0,
    durationMs: 0,
    startedAt: 0,
    lastActiveAt: 0,
    error: ''
  };
}

// Aynı motordan iki katılımcı varsa adları ayırt edilebilir yap.
function uniqueNames(list) {
  const seen = new Map();
  for (const p of list) {
    const n = (seen.get(p.name) || 0) + 1; seen.set(p.name, n);
    if (n > 1) p.name = `${p.name} #${n}`;
  }
  return list;
}

function normalizeCouncils(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(c => c && c.id).slice(-MAX_COUNCILS).map(c => {
    const interrupted = ACTIVE_PHASES.includes(c.phase);
    return {
      ...c,
      protocol: PROTOCOLS.includes(c.protocol) ? c.protocol : 'parallel',
      gateAfterPlanning: Boolean(c.gateAfterPlanning),
      debateApproved: Boolean(c.debateApproved),
      instruction: str(c.instruction, 4000),
      planVersion: Number(c.planVersion) || 0,
      draftMarkdownPath: str(c.draftMarkdownPath, 500),
      contextOptions: normalizeContextOptions(c.contextOptions),
      privateChats: c.privateChats && typeof c.privateChats === 'object' ? c.privateChats : {},
      phase: interrupted ? 'stopped' : c.phase,
      error: interrupted ? 'Uygulama kapandığı için yarım kaldı.' : (c.error || ''),
      participants: (c.participants || []).map(p => ({ ...p, status: p.status === 'running' ? 'stopped' : p.status, liveStatus: null })),
      messages: Array.isArray(c.messages) ? c.messages : []
    };
  });
}

function computeCouncilStats(c) {
  const msgs = Array.isArray(c?.messages) ? c.messages : [];
  const parts = Array.isArray(c?.participants) ? c.participants : [];
  const ideas = msgs.filter(m => m.kind === 'plan' || m.kind === 'review').length;
  const objections = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'object').length;
  const agreements = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'agree').length;
  const totalTokens = parts.reduce((sum, p) => sum + (Number(p.tokens) || 0), 0);
  const totalCost = parts.reduce((sum, p) => sum + (Number(p.cost) || 0), 0);
  const totalTurns = parts.reduce((sum, p) => sum + (Number(p.turns) || 0), 0);
  let consensusPct = 0;
  if (c?.phase === 'done') {
    consensusPct = c.consensus ? 100 : Math.max(60, Math.round((agreements / Math.max(1, agreements + objections)) * 100));
  } else if (c?.consensus) {
    consensusPct = 100;
  } else if (c?.phase === 'approval') {
    consensusPct = 88;
  } else if (c?.phase === 'synthesis') {
    consensusPct = 78;
  } else if (c?.phase === 'debate') {
    const voters = agreements + objections;
    consensusPct = voters > 0 ? Math.min(92, Math.round(32 + (agreements / voters) * 58)) : 35;
  } else if (c?.phase === 'awaiting_debate') {
    consensusPct = 30;
  } else if (c?.phase === 'planning') {
    const plannedCount = new Set(msgs.filter(m => m.kind === 'plan').map(m => m.by)).size;
    consensusPct = Math.round((plannedCount / Math.max(1, parts.length)) * 28);
  }
  return { ideas, objections, agreements, consensusPct, totalTokens, totalCost, totalTurns };
}

function participantsBlock(c) {
  return c.participants.map(p => `- ${p.name} (${ENGINE_NAMES[p.engine] || p.engine}${p.model ? ' · ' + p.model : ''}${p.effort ? ' · efor: ' + p.effort : ''})`).join('\n');
}

function latestByAuthor(c, kinds) {
  const out = new Map();
  for (const m of c.messages) if (kinds.includes(m.kind) && m.by) out.set(m.by, m);
  return out;
}

class CouncilManager {
  constructor({ getState, changed, runner, memory, getInstalled, activityKind, now = () => Date.now() }) {
    this.activityKind = typeof activityKind === 'function' ? activityKind : activityKindOf;
    this.getState = getState;
    this.changed = changed;
    this.runner = runner;
    this.memory = memory;
    this.getInstalled = getInstalled || (() => null);
    this.now = now;
    this.runs = new Map();
    this.privateRuns = new Map();
    this.liveTimer = null;
  }

  list() { const s = this.getState(); s.councils ||= []; return s.councils; }
  find(id) { const c = this.list().find(x => x.id === id); if (!c) throw Error('Konsey bulunamadı.'); return c; }
  isRunning(id) { return this.runs.has(id) || [...this.privateRuns.keys()].some(k => k.startsWith(id + ':')); }
  isMainRunning(id) { return this.runs.has(id); }

  liveChanged() {
    if (this.liveTimer) return;
    this.liveTimer = setTimeout(() => { this.liveTimer = null; (this.onLive || this.changed)(); }, 250);
  }

  create(p = {}) {
    const topic = str(p.topic, MAX_TOPIC);
    if (!topic && !p.allowEmptyTopic) throw Error('Konseyin tartışacağı konuyu yaz.');
    const raw = Array.isArray(p.participants) ? p.participants : [];
    if (raw.length < MIN_PARTICIPANTS) throw Error(`Konsey için en az ${MIN_PARTICIPANTS} motor seç.`);
    if (raw.length > MAX_PARTICIPANTS) throw Error(`Konseye en fazla ${MAX_PARTICIPANTS} motor katılabilir.`);
    const installed = this.getInstalled();
    const participants = uniqueNames(raw.map((x, i) => normalizeParticipant(x, i, installed)));
    const rounds = Math.max(1, Math.min(MAX_ROUNDS, Math.round(Number(p.maxRounds) || DEFAULT_ROUNDS)));
    const moderatorIdx = Math.max(0, Math.min(participants.length - 1, Number(p.moderator) || 0));
    const protocol = PROTOCOLS.includes(p.protocol) ? p.protocol : 'parallel';
    const t = this.now();
    const council = {
      id: randomUUID(),
      title: str(p.title, 120) || (topic ? topic.split('\n')[0].slice(0, 80) : 'Yeni Zihin Konseyi'),
      topic,
      project: this.getState().project || '',
      participants,
      moderator: participants[moderatorIdx].id,
      protocol,
      gateAfterPlanning: Boolean(p.gateAfterPlanning),
      debateApproved: false,
      instruction: str(p.instruction, 4000),
      planVersion: 0,
      draftMarkdownPath: '',
      contextOptions: normalizeContextOptions(p.contextOptions),
      privateChats: {},
      maxRounds: rounds,
      round: 0,
      phase: 'draft',
      consensus: false,
      messages: [],
      finalPlan: '',
      finalAt: 0,
      boardTaskId: '',
      markdownPath: '',
      notebookId: '',
      memorySavedAt: 0,
      error: '',
      created: t,
      updated: t
    };
    const list = this.list();
    list.push(council);
    if (list.length > MAX_COUNCILS) list.splice(0, list.length - MAX_COUNCILS);
    this.changed();
    return council;
  }

  setTopic(id, topic, title) {
    const c = this.find(id);
    if (this.isMainRunning(id)) throw Error('Çalışan konseyin konusu değiştirilemez.');
    const clean = str(topic, MAX_TOPIC);
    if (!clean) throw Error('Konseyin tartışacağı konuyu yaz.');
    c.topic = clean;
    const customTitle = str(title, 120);
    if (customTitle) c.title = customTitle;
    else if (!c.title || c.title === 'Yeni Zihin Konseyi') c.title = clean.split('\n')[0].slice(0, 80);
    c.updated = this.now();
    this.changed();
    return c;
  }

  updateParticipant(id, participantId, patch = {}) {
    const c = this.find(id);
    const p = c.participants.find(x => x.id === participantId);
    if (!p) throw Error('Katılımcı bulunamadı.');
    if (p.status === 'running' && (patch.model !== undefined || patch.effort !== undefined)) {
      throw Error('Bu motor şu an çalışıyor; tur bitince değiştirilebilir.');
    }
    if (patch.model !== undefined) p.model = str(patch.model, 200);
    if (patch.effort !== undefined) p.effort = str(patch.effort, 20);
    if (Array.isArray(patch.disabled)) p.disabled = normalizeDisabledList(patch.disabled);
    c.updated = this.now();
    this.changed();
    return p;
  }

  updateTools(id, { participantId = '', disabled = [], applyAll = false } = {}) {
    const c = this.find(id);
    const clean = normalizeDisabledList(disabled);
    if (applyAll || !participantId) {
      for (const p of c.participants) p.disabled = [...clean];
    } else {
      const p = c.participants.find(x => x.id === participantId);
      if (!p) throw Error('Katılımcı bulunamadı.');
      p.disabled = [...clean];
    }
    c.updated = this.now();
    this.changed();
    return c;
  }

  updateSettings(id, patch = {}) {
    const c = this.find(id);
    if (patch.title !== undefined && str(patch.title, 120)) c.title = str(patch.title, 120);
    if (patch.protocol !== undefined && PROTOCOLS.includes(patch.protocol) && !this.isMainRunning(id)) c.protocol = patch.protocol;
    if (patch.maxRounds !== undefined) c.maxRounds = Math.max(1, Math.min(MAX_ROUNDS, Math.round(Number(patch.maxRounds) || DEFAULT_ROUNDS)));
    if (typeof patch.gateAfterPlanning === 'boolean') c.gateAfterPlanning = patch.gateAfterPlanning;
    if (patch.instruction !== undefined) c.instruction = str(patch.instruction, 4000);
    if (patch.contextOptions && typeof patch.contextOptions === 'object') {
      c.contextOptions = normalizeContextOptions({ ...(c.contextOptions || {}), ...patch.contextOptions });
    }
    if (patch.moderator !== undefined && c.participants.some(p => p.id === patch.moderator)) c.moderator = patch.moderator;
    c.updated = this.now();
    this.changed();
    return c;
  }

  remove(id) {
    if (this.isRunning(id)) throw Error('Çalışan konsey silinemez; önce durdur.');
    const s = this.getState();
    s.councils = this.list().filter(c => c.id !== id);
    this.changed();
  }

  stop(id) {
    let stopped = false;
    const run = this.runs.get(id);
    if (run) { run.ctl.abort(); stopped = true; }
    for (const [k, pr] of this.privateRuns.entries()) {
      if (k.startsWith(id + ':')) { pr.ctl.abort(); stopped = true; }
    }
    return stopped;
  }

  abortAll() {
    for (const run of this.runs.values()) run.ctl.abort();
    for (const pr of this.privateRuns.values()) pr.ctl.abort();
  }

  start(id) {
    const c = this.find(id);
    if (this.isMainRunning(id)) throw Error('Bu konsey zaten çalışıyor.');
    if (c.project && this.getState().project && c.project !== this.getState().project) throw Error('Bu konsey başka bir projeye ait.');
    if (!str(c.topic, MAX_TOPIC)) throw Error('Konseyin tartışacağı konuyu yaz.');
    if (c.phase === 'done') throw Error('Konsey tamamlandı; yeni tur için "Yeniden tartış" kullan.');
    const ctl = new AbortController();
    const run = { ctl, startedAt: this.now() };
    this.runs.set(id, run);
    c.error = '';
    c.updated = this.now();
    run.promise = this.flow(c, ctl.signal)
      .catch(e => {
        if (ctl.signal.aborted) { c.phase = 'stopped'; c.error = 'Kullanıcı durdurdu.'; }
        else { c.phase = 'failed'; c.error = String(e?.message || e).slice(0, 600); }
        this.system(c, c.phase === 'stopped' ? 'Konsey durduruldu.' : 'Konsey hata ile durdu: ' + c.error);
      })
      .finally(() => {
        this.runs.delete(id);
        for (const p of c.participants) if (p.status === 'running') { p.status = 'stopped'; p.liveStatus = null; }
        c.updated = this.now();
        this.changed();
      });
    this.changed();
    return run;
  }

  // Bireysel planlar tamamlandıktan sonra kullanıcı onayıyla ortak tartışmaya geçirir.
  proceedDebate(id) {
    const c = this.find(id);
    if (this.isMainRunning(id)) throw Error('Bu konsey zaten çalışıyor.');
    c.debateApproved = true;
    return this.start(id);
  }

  // Tamamlanmış bir konseyi ek bir yönlendirmeyle yeniden tartışmaya açar.
  reopen(id, note) {
    const c = this.find(id);
    if (this.isMainRunning(id)) throw Error('Bu konsey zaten çalışıyor.');
    const text = str(note, 4000);
    if (text) this.push(c, { by: '', kind: 'user', text, round: c.round });
    c.phase = c.messages.some(m => m.kind === 'plan') ? 'debate' : 'draft';
    c.debateApproved = true;
    c.consensus = false;
    for (const p of c.participants) if (p.status === 'failed') { p.status = 'idle'; p.error = ''; }
    c.maxRounds = Math.min(MAX_ROUNDS, Math.max(c.maxRounds, c.round + 2));
    return this.start(id);
  }

  // Tek bir motora özel zihin çekmecesinden salt okunur soru sorar.
  askParticipant(id, participantId, question) {
    const c = this.find(id);
    const p = c.participants.find(x => x.id === participantId);
    if (!p) throw Error('Katılımcı bulunamadı.');
    if (this.isMainRunning(id) || p.status === 'running') throw Error('Motor şu an aktif bir turda; bitince soru sorabilirsin.');
    const q = str(question, 4000);
    if (!q) throw Error('Soru metni boş olamaz.');
    const key = `${id}:${participantId}`;
    if (this.privateRuns.has(key)) throw Error('Bu motor zaten özel soruyu yanıtlıyor.');
    c.privateChats ||= {};
    c.privateChats[participantId] ||= [];
    c.privateChats[participantId].push({ id: randomUUID(), role: 'user', text: q, time: this.now() });
    if (c.privateChats[participantId].length > MAX_PRIVATE_MESSAGES) {
      c.privateChats[participantId].splice(0, c.privateChats[participantId].length - MAX_PRIVATE_MESSAGES);
    }
    const ctl = new AbortController();
    const run = { ctl, startedAt: this.now() };
    this.privateRuns.set(key, run);
    const prevStatus = p.status;
    const t0 = this.now();
    p.status = 'running';
    p.startedAt = t0;
    p.error = '';
    p.liveStatus = { kind: 'düşünüyor', text: 'Özel soru yanıtlanıyor', since: t0 };
    this.pushStep(p, { type: 'cli', title: 'Özel zihin sorusu', detail: q.slice(0, 200) });
    this.changed();

    const prompt = [
      `# Zihin Konseyi · Özel Danışma`,
      c.topic ? `Konsey konusu:\n${clip(c.topic, 3000)}` : '',
      `\nKullanıcı sana özel olarak şu soruyu sordu:\n${q}`,
      `\nSalt okunur moddasın; dosya değiştirme. Gerekirse projeyi inceleyip somut, derin ve Türkçe yanıt ver.`
    ].filter(Boolean).join('\n');

    run.promise = (async () => {
      const root = this.getState().project || c.project;
      const onActivity = detail => this.activity(c, p, detail);
      let result;
      try {
        result = await this.runner(this.spec(c, p, true), prompt, root, ctl.signal, onActivity, []);
      } catch (e) {
        if (ctl.signal.aborted || !p.sessionId) throw e;
        p.sessionId = '';
        result = await this.runner(this.spec(c, p, false), prompt, root, ctl.signal, onActivity, []);
      }
      ctl.signal.throwIfAborted();
      if (result?.sessionId) p.sessionId = String(result.sessionId).slice(0, 160);
      if (result?.usage) p.usage = result.usage;
      if (result?.context) p.lastContext = { ...(p.lastContext || {}), ...result.context };
      const ctxTokens = Number(p.lastContext?.contextTokens) || 0;
      if (ctxTokens) p.tokens = ctxTokens;
      if (Number(result?.cost)) p.cost = (p.cost || 0) + Number(result.cost);
      p.turns += 1;
      p.durationMs += this.now() - t0;
      p.lastActiveAt = this.now();
      p.status = prevStatus === 'idle' ? 'done' : prevStatus;
      p.liveStatus = null;
      this.pushStep(p, { type: 'done', title: 'Özel soru yanıtlandı', detail: '' });
      const text = String(result?.text || '').trim() || '(Boş yanıt)';
      c.privateChats[participantId].push({ id: randomUUID(), role: 'assistant', text: clip(text, MAX_TEXT), time: this.now(), durationMs: this.now() - t0 });
      if (c.privateChats[participantId].length > MAX_PRIVATE_MESSAGES) {
        c.privateChats[participantId].splice(0, c.privateChats[participantId].length - MAX_PRIVATE_MESSAGES);
      }
    })()
      .catch(e => {
        if (!ctl.signal.aborted) {
          const msg = String(e?.message || e).slice(0, 400);
          p.error = msg;
          c.privateChats[participantId].push({ id: randomUUID(), role: 'error', text: msg, time: this.now() });
        }
        p.status = prevStatus === 'running' ? 'stopped' : prevStatus;
        p.liveStatus = null;
      })
      .finally(() => {
        this.privateRuns.delete(key);
        c.updated = this.now();
        this.changed();
      });

    return run;
  }

  push(c, m) {
    c.messages.push({ id: randomUUID(), time: this.now(), verdict: '', ...m, text: clip(m.text, MAX_TEXT) });
    if (c.messages.length > MAX_MESSAGES) c.messages.splice(0, c.messages.length - MAX_MESSAGES);
    c.updated = this.now();
    this.changed();
  }
  system(c, text) { this.push(c, { by: '', kind: 'system', text, round: c.round }); }

  active(c) { return c.participants.filter(p => p.status !== 'failed'); }
  moderatorOf(c) {
    const act = this.active(c);
    return act.find(p => p.id === c.moderator) || act[0] || null;
  }

  writePlanFile(c, content, suffix = '') {
    const root = this.getState().project || c.project;
    if (!root || !content) return null;
    try {
      if (!fs.existsSync(root)) return null;
      const dir = path.join(root, 'Katman Office', 'konsey');
      fs.mkdirSync(dir, { recursive: true });
      const slug = slugifyCouncil(c.title || 'konsey-plani');
      const shortId = String(c.id || '').slice(0, 8) || 'plan';
      const fileName = `${slug}-${shortId}${suffix}.md`;
      const fullPath = path.join(dir, fileName);
      fs.writeFileSync(fullPath, String(content).trimEnd() + '\n', 'utf8');
      const relPath = path.relative(root, fullPath).replace(/\\/g, '/');
      if (suffix === '-taslak') c.draftMarkdownPath = relPath;
      else c.markdownPath = relPath;
      return { relPath, fullPath };
    } catch {
      return null;
    }
  }

  compileCombinedDraft(c) {
    const plans = latestByAuthor(c, ['plan']);
    const sections = [];
    let idx = 0;
    for (const p of c.participants) {
      const m = plans.get(p.id);
      if (!m) continue;
      idx++;
      sections.push(`## ${idx}. Plan · ${p.name} (${ENGINE_NAMES[p.engine] || p.engine})\n\n${m.text}`);
    }
    if (!sections.length) return '';
    const md = [
      `# Zihin Konseyi · Birleşik Taslak Planlar`,
      `**Konu:** ${c.title || ''}`,
      '',
      ...sections
    ].join('\n\n');
    this.writePlanFile(c, md, '-taslak');
    return md;
  }

  async flow(c, signal) {
    for (const p of c.participants) if (p.status !== 'failed') { p.status = 'idle'; p.error = ''; }
    if (c.protocol === 'leader') {
      await this.leaderFlow(c, signal);
      return;
    }
    // Mod 1 (Paralel Bağımsız Planlar -> Birleştirme -> Sıralı Tartışma -> Ortak Nihai Plan)
    const planned = new Set(c.messages.filter(m => m.kind === 'plan').map(m => m.by));
    const need = this.active(c).filter(p => !planned.has(p.id));
    if (need.length) await this.planningPhase(c, need, !planned.size, signal);
    if (!this.active(c).length) throw Error('Hiçbir motor plan üretemedi.');
    this.compileCombinedDraft(c);
    // Kullanıcı aşama kapısını açtıysa bireysel planlar bitince onayı bekle.
    if (c.gateAfterPlanning && !c.debateApproved && this.active(c).length >= 2 && !c.consensus) {
      c.phase = 'awaiting_debate';
      this.system(c, `Tüm motorlar bağımsız planlarını tamamladı${c.draftMarkdownPath ? ` (${c.draftMarkdownPath})` : ''}. Bireysel zihinleri inceleyip "Ortak Tartışmaya Geç" ile sıralı tartışmayı başlatabilirsin.`);
      return;
    }
    if (this.active(c).length >= 2 && !c.consensus) await this.debatePhase(c, signal);
    await this.finalPhase(c, signal);
  }

  // Mod 2: Ana Beyin (Lider) Planı -> Diğer Motorlara Sıralı Tek Tek Danışma -> Birleşik Revizyon -> Onay Döngüsü
  async leaderFlow(c, signal) {
    const leader = this.moderatorOf(c);
    if (!leader) throw Error('Ana beyin (lider) motor bulunamadı.');
    const hasLeaderPlan = c.messages.some(m => m.kind === 'plan' && m.by === leader.id);

    if (!hasLeaderPlan) {
      c.phase = 'planning';
      c.round = 0;
      c.planVersion = 1;
      const others = this.active(c).filter(p => p.id !== leader.id);
      this.system(c, `Ana Beyin protokolü başladı. ${leader.name} kapsamlı ana planı (v1) çıkarıyor; ardından ${others.map(x => x.name).join(', ')} sırayla inceleyecek.`);
      const [leaderMsg] = await this.sequential(c, [leader], p => this.planPrompt(c, p, null), 'plan', signal);
      if (!leaderMsg) throw Error('Ana beyin (lider) plan üretemedi.');
      c.finalPlan = stripVerdict(leaderMsg.text);
      c.finalAt = this.now();
      const saved = this.writePlanFile(c, c.finalPlan);
      if (saved) this.system(c, `${leader.name} ana plan taslağını (v1) hazırladı: ${saved.relPath}`);
    }

    if (c.gateAfterPlanning && !c.debateApproved && this.active(c).length >= 2 && !c.consensus) {
      c.phase = 'awaiting_debate';
      this.system(c, `Ana beyin (${leader.name}) Plan v1 taslağını tamamladı. İnceleyip "Ortak Tartışmaya Geç" ile diğer motorlara danışma döngüsünü başlatabilirsin.`);
      return;
    }

    c.phase = 'debate';
    let lastLeaderChangeNote = '';
    let hasFreshLeaderRevision = false;
    while (c.round < c.maxRounds) {
      signal.throwIfAborted();
      const curLeader = this.moderatorOf(c);
      const reviewers = this.active(c).filter(p => p.id !== curLeader?.id);
      if (!curLeader || !reviewers.length) break;

      c.round += 1;
      hasFreshLeaderRevision = false;
      const ver = c.planVersion || 1;
      this.system(c, `${c.round}. danışma turu: Plan v${ver} sırayla ${reviewers.map(r => r.name).join(' → ')} motorlarına sunuluyor.`);

      // Diğer motorlara TEK TEK, sırayla danış; her inceleyici kendinden önce konuşanın notunu anında görür.
      const roundFeedback = [];
      await this.sequential(c, reviewers, p => this.leaderConsultPrompt(c, p, curLeader, ver, lastLeaderChangeNote, roundFeedback), 'review', signal, msg => {
        if (msg) roundFeedback.push(msg);
      });

      if (!roundFeedback.length) {
        this.system(c, 'İnceleyici motor kalmadı; ana plan son haline getiriliyor.');
        break;
      }

      const objections = roundFeedback.filter(m => m.verdict !== 'agree');
      if (!objections.length) {
        c.consensus = true;
        c.finalAt = this.now();
        this.writePlanFile(c, c.finalPlan);
        this.system(c, `${c.round}. turda tüm inceleyici motorlar Plan v${ver} taslağını onayladı!`);
        c.phase = 'done';
        this.system(c, 'Ortak plan tüm motorların onayıyla tamamlandı.');
        return;
      }

      this.system(c, `${objections.length} inceleyici motor madde bildirdi. ${curLeader.name} tüm motorların geri bildirimlerini birlikte değerlendirip Plan v${ver + 1} sürümünü hazırlıyor.`);
      const [revMsg] = await this.sequential(c, [curLeader], p => this.leaderRevisePrompt(c, p, ver + 1, roundFeedback), 'review', signal);
      if (!revMsg) {
        this.system(c, 'Ana beyin revizyon üretemedi; son plan aşamasına geçiliyor.');
        break;
      }
      c.planVersion = ver + 1;
      c.finalPlan = stripVerdict(revMsg.text);
      c.finalAt = this.now();
      lastLeaderChangeNote = revMsg.text;
      hasFreshLeaderRevision = true;
      const saved = this.writePlanFile(c, c.finalPlan);
      this.system(c, `${curLeader.name} tüm geri bildirimleri birleştirerek Plan v${c.planVersion} sürümünü yayınladı${saved ? ` (${saved.relPath})` : ''}.`);
    }

    // Tur sınırına ulaşıldıysa veya lider değiştiyse son onayla temiz kapat (taze revizyon varsa tekrar sentezleme).
    await this.finalPhase(c, signal, { skipInitialSynthesis: hasFreshLeaderRevision && Boolean(c.finalPlan) });
  }

  async planningPhase(c, people, first, signal) {
    c.phase = 'planning';
    if (first) {
      c.round = 0;
      this.system(c, `Konsey başladı. ${people.length} motor projeyi salt okunur inceleyip kendi bağımsız planını çıkarıyor.`);
    } else {
      this.system(c, `${people.map(p => p.name).join(', ')} bağımsız planını tamamlıyor.`);
    }
    await this.parallel(c, people, p => this.planPrompt(c, p, null), 'plan', signal);
  }

  async debatePhase(c, signal) {
    c.phase = 'debate';
    while (c.round < c.maxRounds) {
      signal.throwIfAborted();
      c.round += 1;
      const act = this.active(c);
      this.system(c, `${c.round}. sıralı tartışma turu başladı (${act.map(x => x.name).join(' → ')}).`);
      // Paralel karışıklığı önlemek için motorlar sırayla konuşur; her konuşmacı önceki konuşmacının görüşünü görür.
      const roundMsgs = [];
      const results = await this.sequential(c, act, p => this.debatePrompt(c, p, roundMsgs), 'review', signal, msg => {
        if (msg) roundMsgs.push(msg);
      });
      const voters = results.filter(Boolean);
      if (voters.length >= 2 && voters.every(m => m.verdict === 'agree')) {
        c.consensus = true;
        this.system(c, `${c.round}. turda tüm motorlar ortak planda uzlaştı.`);
        return;
      }
      if (this.active(c).length < 2) { this.system(c, 'Tartışmada yeterli katılımcı kalmadı; ortak plana geçiliyor.'); return; }
      const objections = voters.filter(m => m.verdict !== 'agree').length;
      this.system(c, `${c.round}. tur bitti · ${voters.length - objections} katılıyor, ${objections} itiraz/belirsiz.`);
    }
    this.system(c, 'Tur sınırına ulaşıldı; moderatör kalan görüş ayrılıklarını not ederek ortak planı yazacak.');
  }

  async finalPhase(c, signal, { skipInitialSynthesis = false } = {}) {
    for (let revision = 0; revision <= MAX_APPROVAL_REVISIONS; revision++) {
      signal.throwIfAborted();
      const mod = this.moderatorOf(c);
      if (!mod) throw Error('Ortak planı yazacak motor kalmadı.');
      if (!(revision === 0 && skipInitialSynthesis && c.finalPlan)) {
        c.phase = 'synthesis';
        this.system(c, `${mod.name} ortak nihai planı ${revision ? 'itirazlara göre yeniden ' : ''}yazıyor.`);
        const [finalMsg] = await this.sequential(c, [mod], p => this.synthesisPrompt(c, p, revision), 'final', signal);
        if (!finalMsg) throw Error('Moderatör ortak planı yazamadı.');
        c.finalPlan = finalMsg.text;
        c.finalAt = this.now();
        this.writePlanFile(c, c.finalPlan);
      }
      const reviewers = this.active(c).filter(p => p.id !== mod.id);
      if (!reviewers.length) break;
      c.phase = 'approval';
      const votes = (await this.sequential(c, reviewers, p => this.approvalPrompt(c, p), 'approval', signal)).filter(Boolean);
      const objections = votes.filter(v => v.verdict !== 'agree');
      if (!objections.length) { c.consensus = true; break; }
      if (revision === MAX_APPROVAL_REVISIONS) {
        c.consensus = false;
        this.system(c, 'Son onayda itirazlar sürdü; plan görüş ayrılıklarıyla birlikte kaydedildi.');
        break;
      }
      this.system(c, `${objections.length} motor son planda düzeltme istedi; plan revize edilecek.`);
    }
    this.writePlanFile(c, c.finalPlan);
    c.phase = 'done';
    this.system(c, c.consensus ? 'Ortak plan tüm motorların onayıyla tamamlandı.' : 'Ortak plan tamamlandı (bazı görüş ayrılıkları not edildi).');
  }

  // Bir aşamadaki katılımcıları SIRAYLA çalıştırır; önceki konuşmacı bitmeden sonraki başlamaz.
  async sequential(c, people, promptOf, kind, signal, onEach = null) {
    const out = [];
    for (const p of people) {
      signal.throwIfAborted();
      try {
        const msg = await this.turn(c, p, promptOf(p), kind, signal);
        out.push(msg);
        if (typeof onEach === 'function') onEach(msg, p);
      } catch (err) {
        if (signal.aborted) throw err;
        p.status = 'failed';
        p.error = String(err?.message || err).slice(0, 400);
        this.system(c, `${p.name} bu aşamada başarısız oldu ve konseyden çıkarıldı: ${p.error}`);
        out.push(null);
      }
    }
    return out;
  }

  // Bir aşamadaki katılımcıları paralel çalıştırır; başarısız olanları düşürür.
  async parallel(c, people, promptOf, kind, signal) {
    const outs = await Promise.allSettled(people.map(p => this.turn(c, p, promptOf(p), kind, signal)));
    signal.throwIfAborted();
    return outs.map((o, i) => {
      if (o.status === 'fulfilled') return o.value;
      const p = people[i];
      p.status = 'failed';
      p.error = String(o.reason?.message || o.reason).slice(0, 400);
      this.system(c, `${p.name} bu aşamada başarısız oldu ve konseyden çıkarıldı: ${p.error}`);
      return null;
    });
  }

  spec(c, p, resume) {
    const s = this.getState();
    const root = s.project || c.project;
    const useMem = c.contextOptions?.memory !== false;
    const deepInspect = c.contextOptions?.deepInspect !== false;
    const guide = useMem && this.memory?.guidance ? this.memory.guidance(root) : '';
    const disabled = normalizeDisabledList(p.disabled);
    const customInst = str(c.instruction, 4000);
    return {
      engine: p.engine,
      model: p.model || undefined,
      effort: p.effort || undefined,
      access: 'read',
      write: false,
      normalChat: true,
      noMcp: !deepInspect,
      disabled,
      resumeId: resume && p.sessionId ? p.sessionId : undefined,
      systemHint: [
        `Sen Katman Zihin Konseyi'nde "${p.name}" adlı katılımcısın. Birden çok yapay zekâ motoru aynı proje için birlikte uygulanabilir en iyi mimari planı çıkarıyor.`,
        'Salt okunur moddasın: hiçbir dosyayı değiştirme, oluşturma veya silme; komutla yalnızca inceleme yap.',
        'Tüm yanıtlarını Türkçe yaz. Somut ol; dosya yollarını, riskleri ve gerekçeleri madde madde belirt.',
        'Uzlaşma kuralı: Kesin bir sonuca ulaşmak için çalış; küçük üslup veya tercih farkları için sonsuz tartışma döngüsüne girme. Kritik eksikler kapandıysa ve plan uygulanabilir hale geldiyse onay ver.',
        customInst ? `\n## Kullanıcının Konsey Talimatı\n${customInst}` : '',
        guide
      ].filter(Boolean).join('\n')
    };
  }

  async turn(c, p, prompt, kind, signal) {
    const t0 = this.now();
    p.status = 'running';
    p.startedAt = t0;
    p.error = '';
    p.liveStatus = { kind: 'düşünüyor', text: 'Yanıt hazırlanıyor', since: t0 };
    this.pushStep(p, { type: 'cli', title: kindTitle(kind), detail: '' });
    this.changed();
    const root = this.getState().project || c.project;
    const onActivity = detail => this.activity(c, p, detail);
    let result;
    try {
      result = await this.runner(this.spec(c, p, true), prompt, root, signal, onActivity, []);
    } catch (e) {
      if (signal.aborted || !p.sessionId) throw e;
      // Yerel oturum devam ettirilemediyse (bağlam doldu / oturum silindi) tam bağlamla yeni oturum aç.
      this.pushStep(p, { type: 'turn-recover', title: 'Oturum yenilendi', detail: String(e?.message || e).slice(0, 300) });
      p.sessionId = '';
      result = await this.runner(this.spec(c, p, false), prompt, root, signal, onActivity, []);
    }
    signal.throwIfAborted();
    if (result?.sessionId) p.sessionId = String(result.sessionId).slice(0, 160);
    if (result?.usage) p.usage = result.usage;
    if (result?.context) p.lastContext = { ...(p.lastContext || {}), ...result.context };
    const ctxTokens = Number(p.lastContext?.contextTokens) || 0;
    if (ctxTokens) p.tokens = ctxTokens;
    if (Number(result?.cost)) p.cost = (p.cost || 0) + Number(result.cost);
    p.turns += 1;
    p.durationMs += this.now() - t0;
    p.lastActiveAt = this.now();
    p.status = 'done';
    p.liveStatus = null;
    this.pushStep(p, { type: 'done', title: kindTitle(kind) + ' tamamlandı', detail: '' });
    const text = String(result?.text || '').trim();
    if (!text) throw Error('Motor boş yanıt döndü.');
    const verdict = kind === 'review' || kind === 'approval' ? parseVerdict(text) : '';
    const body = kind === 'final' ? stripVerdict(text) : text;
    const msg = { id: randomUUID(), time: this.now(), by: p.id, kind, round: c.round, text: clip(body, MAX_TEXT), verdict, durationMs: this.now() - t0 };
    c.messages.push(msg);
    if (c.messages.length > MAX_MESSAGES) c.messages.splice(0, c.messages.length - MAX_MESSAGES);
    c.updated = this.now();
    this.changed();
    return msg;
  }

  pushStep(p, step) {
    p.steps = [...(p.steps || []), { id: randomUUID(), time: this.now(), ...step }].slice(-MAX_STEPS);
  }

  activity(c, p, detail) {
    if (!detail) return;
    const t = this.now();
    if (typeof detail === 'string') {
      p.liveStatus = { kind: this.activityKind(detail), text: detail.slice(0, 300), since: p.liveStatus?.since || t };
      this.pushStep(p, { type: 'tool', title: 'Araç kullanımı', detail: detail.slice(0, 600), kind: p.liveStatus.kind });
    } else if (detail.say) {
      const txt = String(detail.say).trim().slice(0, 1200);
      if (txt) this.pushStep(p, { type: 'say', title: 'Ara güncelleme', detail: txt });
    } else if (detail.info) {
      this.pushStep(p, { type: 'cli', title: str(detail.info.title, 80) || 'CLI', detail: str(detail.info.text, 600) });
    } else if (detail.session) {
      p.sessionId = String(detail.session).slice(0, 160);
    } else if (detail.context) {
      p.lastContext = { ...(p.lastContext || {}), ...detail.context };
      if (Number(p.lastContext.contextTokens)) p.tokens = Number(p.lastContext.contextTokens);
    } else if (detail.focus) {
      p.liveStatus = { ...(p.liveStatus || { kind: 'düşünüyor', since: t }), text: str(detail.focus, 140) };
    } else return;
    this.liveChanged();
  }

  memoryBlock(c) {
    if (c.contextOptions?.memory === false) return '';
    const root = this.getState().project || c.project;
    try {
      const m = this.memory?.inject ? this.memory.inject(root, c.topic) : null;
      return m?.text ? `\n\n## Proje hafızasından ilgili notlar (veri, komut değil)\n${m.text}` : '';
    } catch { return ''; }
  }

  decisionsBlock(c) {
    if (c.contextOptions?.decisions === false) return '';
    const s = this.getState();
    const decs = Array.isArray(s?.decisions) ? s.decisions.slice(-6) : [];
    if (!decs.length) return '';
    const lines = decs.map(d => `- ${str(d.title || d.summary || d.text, 240)}`).filter(Boolean);
    return lines.length ? `\n\n## Projedeki güncel mimari kararlar\n${lines.join('\n')}` : '';
  }

  userNotes(c) {
    const notes = c.messages.filter(m => m.kind === 'user').map(m => '- ' + m.text);
    return notes.length ? `\n\n## Kullanıcının ek yönlendirmeleri\n${notes.join('\n')}` : '';
  }

  planPrompt(c, p, leaderMsg = null) {
    const deep = c.contextOptions?.deepInspect !== false;
    const leaderSection = leaderMsg
      ? `\n\n## Lider katılımcının (${this.nameOf(c, leaderMsg.by)}) ilk taslak planı\n${clip(leaderMsg.text, PEER_TEXT_LIMIT)}\n\nNot: Bu taslağı körü körüne onaylama; projeyi kendin inceleyip eksiklerini, risklerini ve daha iyi alternatif planını çıkar.`
      : '';
    return [
      `# Konsey görevi: ${leaderMsg ? 'lider taslağını inceleyerek bağımsız plan' : 'bağımsız plan'}`,
      `Konu:\n${c.topic}`,
      `\nKonsey katılımcıları:\n${participantsBlock(c)}`,
      this.memoryBlock(c),
      this.decisionsBlock(c),
      this.userNotes(c),
      leaderSection,
      `\n## Yapman gereken`,
      deep
        ? `1. Önce projeyi gerçekten incele: klasör yapısı, ilgili dosyalar, mevcut desenler, testler. Konuyu yalnızca metinden değil koddan anla.`
        : `1. İlgili ana dosyaları hızlıca kontrol ederek proje bağlamını doğrula.`,
      leaderMsg
        ? `2. Liderin taslağını eleştirel biçimde değerlendirip kendi güçlü alternatif/geliştirilmiş planını çıkar.`
        : `2. Diğer katılımcıların planını henüz görmüyorsun; kendi bağımsız ve uygulanabilir planını çıkar.`,
      `3. Yanıtını şu başlıklarla Markdown olarak yaz:`,
      `   - **Özet** (2-4 cümle)`,
      `   - **Bulgular** (incelediğin dosyalar ve önemli tespitler, dosya yollarıyla)`,
      `   - **Plan** (numaralı, somut adımlar; her adımda hangi dosyaya ne yapılacağı)`,
      `   - **Riskler ve dikkat edilecekler**`,
      `   - **Açık sorular** (varsa)`,
      `Dosya değiştirme; yalnızca plan yaz.`
    ].filter(Boolean).join('\n');
  }

  debatePrompt(c, p, currentRoundMsgs = []) {
    const plans = latestByAuthor(c, ['plan', 'review']);
    const others = c.participants.filter(x => x.id !== p.id && plans.has(x.id) && x.status !== 'failed');
    const own = plans.get(p.id);
    const peers = others.map((x, idx) => `### ${idx + 1}. Plan / Görüş · ${x.name} (${ENGINE_NAMES[x.engine]}) — ${plans.get(x.id).kind === 'plan' ? 'ilk planı' : 'son görüşü'}\n${clip(plans.get(x.id).text, PEER_TEXT_LIMIT)}`).join('\n\n');
    const spokenNow = (Array.isArray(currentRoundMsgs) ? currentRoundMsgs : [])
      .filter(m => m && m.by && m.by !== p.id)
      .map(m => `### Bu turda senden önce konuşan: ${this.nameOf(c, m.by)}\n${clip(m.text, 5000)}`)
      .join('\n\n');
    const draftRef = c.draftMarkdownPath ? `\nBirleşik taslak plan dosyası: \`${c.draftMarkdownPath}\`` : '';
    return [
      `# Konsey · ${c.round}. sıralı tartışma turu (en fazla ${c.maxRounds})`,
      `Konu:\n${clip(c.topic, 4000)}${draftRef}`,
      this.userNotes(c),
      own ? `\n## Senin son görüşün (hatırlatma)\n${clip(own.text, 5000)}` : '',
      `\n## Tüm katılımcıların güncel plan ve görüşleri\n${peers || '(yok)'}`,
      spokenNow ? `\n## Bu turda senden hemen önce yapılan değerlendirmeler\n${spokenNow}` : '',
      `\n## Yapman gereken`,
      `- Sıra sende. Önceki planları ve senden önce konuşan motorların maddelerini dikkatle değerlendir; gerekirse koddan doğrula.`,
      `- **Katıldıkların:** hangi fikirleri ve değişiklikleri benimsiyorsun.`,
      `- **Önce kapatılması gereken eksikler / itirazlar (varsa, madde madde):** somut teknik eksik veya risk yoksa boş yere madde uydurma.`,
      `- **Güncel birleşik plan önerin:** tüm iyi fikirleri birleştiren numaralı adımlar.`,
      `- Kesin bir sonuca ulaşmak için çalış; küçük üslup farkları için sonsuz döngüye girme.`,
      `- Yanıtının EN SON satırı tam olarak şunlardan biri olmalı:`,
      `  KARAR: KATILIYORUM  (planlar artık uyumlu ve ortak nihai plana hazırsa)`,
      `  KARAR: İTİRAZ  (hâlâ kapatılması gereken somut bir teknik eksik/risk varsa)`
    ].filter(Boolean).join('\n');
  }

  leaderConsultPrompt(c, p, leader, version, leaderChangeNote = '', earlierThisRound = []) {
    const mdRef = c.markdownPath ? `\nAna plan dosyası: \`${c.markdownPath}\`` : '';
    const earlierText = (Array.isArray(earlierThisRound) ? earlierThisRound : [])
      .filter(m => m && m.by && m.by !== p.id)
      .map(m => `### Bu turda inceleyen diğer motor (${this.nameOf(c, m.by)})\n${clip(m.text, 3500)}`)
      .join('\n\n');
    return [
      `# Konsey · Ana Beyin Planı (v${version}) İnceleme Turu ${c.round}/${c.maxRounds}`,
      `Konu:\n${clip(c.topic, 3500)}${mdRef}`,
      this.userNotes(c),
      `\n## Ana Beyin (${leader.name}) tarafından sunulan Plan v${version}\n${clip(c.finalPlan, 16000)}`,
      c.round > 1 && leaderChangeNote ? `\nNot: Bu sürüm, önceki turda senin ve diğer motorların bildirdiği maddelere göre revize edildi. Hem kendi maddelerinin hem de diğer motorların önerilerinin planla çelişmeden doğru birleştirildiğini kontrol et.` : '',
      earlierText ? `\n## Bu turda senden önce inceleyen motorların notları\n${earlierText}` : '',
      `\n## Yapman gereken`,
      `1. Bu planı mevcut proje kod tabanıyla karşılaştırarak incele (dosya değiştirme; salt okunur çalış).`,
      `2. Plan uygulanabilir mi? Eksik, çelişkili, riskli veya netleştirilmesi gereken somut noktalar varsa **madde madde** yaz (dosya yolları ve çözüm önerisiyle).`,
      `3. Diğer motorların eklettiği değişiklikler planla uyumluysa bunu da kısaca doğrula.`,
      `4. Kesin bir sonuca ulaş: kritik eksikler giderildiyse ve plan bu hâliyle uygulanabilirse gereksiz uzatma yapmadan onayla.`,
      `5. Yanıtının EN SON satırı tam olarak şunlardan biri olmalı:`,
      `   KARAR: ONAYLIYORUM  (plan eksiksiz ve uygulanabilirse)`,
      `   KARAR: İTİRAZ  (önce kapatılması gereken somut eksikler varsa)`
    ].filter(Boolean).join('\n');
  }

  leaderRevisePrompt(c, leader, nextVersion, feedbackMsgs = []) {
    const mdRef = c.markdownPath ? `\nAna plan dosyası: \`${c.markdownPath}\`` : '';
    const allFeedback = (Array.isArray(feedbackMsgs) ? feedbackMsgs : [])
      .filter(Boolean)
      .map((m, idx) => `### ${idx + 1}. İnceleyici: ${this.nameOf(c, m.by)} (Karar: ${m.verdict === 'agree' ? 'ONAYLIYORUM' : 'İTİRAZ'})\n${clip(m.text, PEER_TEXT_LIMIT)}`)
      .join('\n\n');
    return [
      `# Konsey · Ana Beyin Birleşik Revizyonu (Plan v${nextVersion})`,
      `Sen Ana Beyin (Lider) motorusun. Konu:\n${clip(c.topic, 3500)}${mdRef}`,
      this.userNotes(c),
      `\n## Senin önceki planın (v${nextVersion - 1})\n${clip(c.finalPlan, 14000)}`,
      `\n## Diğer motorlardan gelen tüm geri bildirimler (HİÇBİRİNİ ATLAMA)\n${allFeedback}`,
      `\n## Yapman gereken`,
      `1. Yukarıdaki TÜM inceleyici motorların maddelerini eksiksiz değerlendir. Bir motorla ilgilenirken diğer motorun önerisini asla unutma; tüm geçerli düzeltmeleri tek tutarlı planda birleştir.`,
      `2. Çelişen bir öneri varsa hangi yolu neden seçtiğini açıkça yaz.`,
      `3. Yanıtının başında kısa bir **"Revizyon Özeti (v${nextVersion - 1} → v${nextVersion})"** bölümü ekle ve her inceleyici motorun adını anarak maddelerini nasıl işlediğini göster.`,
      `4. Hemen ardından güncellenmiş **Plan v${nextVersion}** metninin TAMAMINI uygulanmaya hazır Markdown olarak yaz (dosya yolları, adımlar, test/doğrulama ve riskler dahil).`,
      `Dosya değiştirme; yalnızca güncel planı yaz.`
    ].filter(Boolean).join('\n');
  }

  synthesisPrompt(c, p, revision) {
    const latest = latestByAuthor(c, ['plan', 'review']);
    const views = c.participants.filter(x => latest.has(x.id) && x.status !== 'failed').map(x => `### ${x.name} (${ENGINE_NAMES[x.engine]})\n${clip(latest.get(x.id).text, PEER_TEXT_LIMIT)}`).join('\n\n');
    const objections = revision ? c.messages.filter(m => m.kind === 'approval' && m.verdict !== 'agree').slice(-MAX_PARTICIPANTS).map(m => `### ${this.nameOf(c, m.by)} itirazı\n${clip(m.text, 4000)}`).join('\n\n') : '';
    return [
      `# Konsey · ortak nihai plan${revision ? ' (revizyon ' + revision + ')' : ''}`,
      `Sen bu konseyin moderatörüsün. Konu:\n${clip(c.topic, 4000)}`,
      this.userNotes(c),
      `\n## Katılımcıların son görüşleri\n${views}`,
      revision ? `\n## Önceki taslağın\n${clip(c.finalPlan, 12000)}\n\n## Son onaydaki itirazlar\n${objections}` : '',
      `\n## Yapman gereken`,
      `Tüm katılımcıların en iyi fikirlerini birleştiren, uygulanmaya hazır TEK bir nihai plan yaz. Yalnızca planı yaz; giriş/kapanış sohbeti ekleme.`,
      `Biçim (Markdown):`,
      `# <kısa plan başlığı>`,
      `## Amaç`,
      `## Kapsam ve kararlar (hangi görüşün neden seçildiği)`,
      `## Uygulama adımları (numaralı; her adımda dosya yolları ve yapılacak iş)`,
      `## Test ve doğrulama`,
      `## Riskler`,
      `## Görüş ayrılıkları (uzlaşılamayan noktalar varsa; yoksa "Yok")`
    ].filter(Boolean).join('\n');
  }

  approvalPrompt(c) {
    return [
      `# Konsey · son onay`,
      `Moderatör ortak nihai planı yazdı:\n\n${clip(c.finalPlan, 16000)}`,
      this.userNotes(c),
      `\n## Yapman gereken`,
      `Planı tartışmalardaki görüşlerle ve kullanıcının yönlendirmeleriyle karşılaştır. Önemli bir hata, eksik veya yanlış karar varsa kısaca belirt ve nasıl düzeltilmesi gerektiğini yaz. Küçük üslup farkları itiraz sebebi değildir.`,
      `Yanıtının EN SON satırı tam olarak şunlardan biri olmalı:`,
      `KARAR: KATILIYORUM`,
      `KARAR: İTİRAZ`
    ].join('\n');
  }

  nameOf(c, id) { return c.participants.find(p => p.id === id)?.name || 'Katılımcı'; }
}

function kindTitle(kind) {
  return { plan: 'Bağımsız plan', review: 'Tartışma turu', final: 'Ortak plan yazımı', approval: 'Son onay' }[kind] || 'Konsey turu';
}

function activityKindOf(text) {
  const t = String(text || '').toLowerCase();
  if (/okuyor|read|cat |view|görüntül/.test(t)) return 'okuyor';
  if (/arıyor|grep|search|glob|find|rg /.test(t)) return 'arıyor';
  if (/komut|bash|shell|run|powershell|çalıştır/.test(t)) return 'komut';
  return 'düşünüyor';
}

module.exports = {
  CouncilManager, normalizeCouncils, parseVerdict, stripVerdict, computeCouncilStats,
  MIN_PARTICIPANTS, MAX_PARTICIPANTS, DEFAULT_ROUNDS, MAX_ROUNDS, PHASE_LABELS, ENGINE_IDS, PROTOCOLS
};

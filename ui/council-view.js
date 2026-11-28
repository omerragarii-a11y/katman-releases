// Zihin Konseyi (Kolektif AI Sentez Odası) - 3B toplantı sahnesi, robot yanı yüzen durum/konuşma balonları,
// çoklu motor canlı şeridi, dallı oturum arşivi, karşılıklı ortak tartışma sohbeti,
// plan evrimi/birleşim izlenebilirliği, gerçek sürümlü oy durumu ve tam aktarım çubuğu.
import { esc, icon, registry, mark, modelsForEngine, effortLabel, stamp, empty } from './shared.js';
import { formatRichReport } from './chat-view.js';
import { computeContextSnapshot, contextInspectorHtml, fmtTokens } from './context-inspector.js';
import { openChatDestinations, describeDestination, buildSendPayload } from './kanban-dest.js';
import { openChatToolsModal, countDisabledTools } from './chat-tools-modal.js';
import { modal } from './forms.js';
import { createCouncilScene } from './council-scene.js';
import { openImageAnnotator, pasteIntoContext, thumbnail } from './composer.js';

const ENGINES = ['claude', 'codex', 'gemini', 'opencode'];
const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 4;
const MAX_ROUNDS = 6;
const ACTIVE_PHASES = ['planning', 'debate', 'synthesis', 'approval'];

const PHASES = {
  draft: 'Kurulum hazır',
  planning: 'Bağımsız planlar',
  awaiting_debate: 'Tartışmaya hazır',
  debate: 'Ortak tartışma',
  synthesis: 'Nihai plan yazılıyor',
  approval: 'Son onay',
  done: 'Tamamlandı',
  stopped: 'Durduruldu',
  failed: 'Başarısız'
};

const KINDS = {
  plan: 'Bağımsız Plan',
  review: 'Tartışma',
  final: 'Nihai Plan',
  approval: 'Son Onay',
  user: 'Yönlendirme',
  system: 'Sistem'
};

const VERDICTS = {
  agree: ['Onayladı', 'is-agree'],
  object: ['İtiraz', 'is-object'],
  unknown: ['Karar belirtmedi', 'is-unknown'],
  failed: ['Hata verdi', 'is-failed'],
  missing: ['Yanıt yok', 'is-unknown']
};

const OUTCOME_BADGES = {
  full: ['Tam Uzlaşma', 'is-agree'],
  partial: ['Eksik Onay', 'is-warn'],
  objection: ['İtiraz Var', 'is-object'],
  solo: ['Tek Motor', 'is-unknown'],
  legacy: ['Oy kaydı yok (eski konsey)', 'is-unknown']
};

const PARTICIPANT_STATUS = {
  idle: 'Hazır',
  running: 'Çalışıyor',
  done: 'Tamamlandı',
  failed: 'Hata',
  stopped: 'Durdu'
};

const ENGINE_META = {
  claude: {
    color: '#e07a5f',
    role: 'Baş Sistem Mimarı ve Derin Analist',
    specialty: 'Sistem bütünlüğü, uzun bağlam muhakemesi ve kenar durum tespiti',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg>`
  },
  codex: {
    color: '#10b981',
    role: 'Algoritma ve Ölçeklenebilirlik Uzmanı',
    specialty: 'Performans darboğazları, veri yapıları, dağıtık mimari ve test stratejisi',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 20.5 7 20.5 17 12 22 3.5 17 3.5 7 12 2"/><circle cx="12" cy="12" r="3.4"/><path d="M12 2v6.5M20.5 7l-5.5 3.2M20.5 17l-5.5-3.2M12 22v-6.5M3.5 17l5.5-3.2M3.5 7l5.5 3.2"/></svg>`
  },
  gemini: {
    color: '#38bdf8',
    role: 'Stratejist ve Sentez Lideri',
    specialty: 'Geniş ekosistem entegrasyonu, çoklu katman mimarisi ve yaratıcı çözümler',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4L12 2z" fill="currentColor" fill-opacity="0.22"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-30 12 12)"/></svg>`
  },
  opencode: {
    color: '#c4f135',
    role: 'Pratik Uygulama ve Güvenlik Denetçisi',
    specialty: 'Açık standartlar, yalın mimari, güvenlik ve bakım maliyeti optimizasyonu',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 8 3 12 7 16"/><polyline points="17 8 21 12 17 16"/><line x1="14" y1="4" x2="10" y2="20"/></svg>`
  }
};

const SAMPLE_PROMPTS = [
  {
    id: 'arch',
    label: 'Mimari Yeniden Yapılandırma',
    text: 'Bu projedeki en kritik mimari darboğazları, bağımlılık risklerini ve teknik borcu incele. Sıfır kesintiyle uygulanabilecek, testlerle güvence altına alınmış aşamalı bir yeniden yapılandırma planı çıkar.'
  },
  {
    id: 'feature',
    label: 'Yeni Büyük Özellik Tasarımı',
    text: 'Mevcut kod tabanındaki desenlere tam uyumlu olacak şekilde uçtan uca yeni bir özellik mimarisi tasarla: veri modeli, arka uç sözleşmeleri, arayüz akışı, hata yönetimi ve doğrulama stratejisini belirle.'
  },
  {
    id: 'perf',
    label: 'Performans ve Güvenlik Denetimi',
    text: 'Projeyi performans, bellek tüketimi, eşzamanlılık ve güvenlik açısından derinlemesine tara. Öncelik sıralı, ölçülebilir ve somut dosya yollarına bağlı bir iyileştirme planı hazırla.'
  }
];

const DEFAULT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

const installedEngines = s => ENGINES.filter(k => s?.engines?.[k]?.installed);
const engineName = k => registry[k]?.name || k;

function effortsFor(s, engine, modelId) {
  const models = modelsForEngine(s, engine);
  const picked = models.find(m => m.id === modelId);
  if (Array.isArray(picked?.efforts) && picked.efforts.length) return picked.efforts;
  const any = models.find(m => Array.isArray(m.efforts) && m.efforts.length);
  return any ? any.efforts : DEFAULT_EFFORTS;
}

function durationText(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (sec < 60) return `${sec} sn`;
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  if (m < 60) return `${m} dk ${s} sn`;
  const h = Math.floor(m / 60);
  const remM = String(m % 60).padStart(2, '0');
  return `${h} sa ${remM} dk`;
}

function durationClock(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${s}`;
  return `${String(m).padStart(2, '0')}:${s}`;
}

function participantDurationBase(p) {
  return Math.max(0, Number(p?.durationMs) || 0);
}

function participantElapsedMs(p, now = Date.now()) {
  const base = participantDurationBase(p);
  if (p?.status === 'running' && Number(p.startedAt) > 0) {
    return base + Math.max(0, now - Number(p.startedAt));
  }
  return base;
}

function councilDurationParts(c, running) {
  const parts = Array.isArray(c?.participants) ? c.participants : [];
  let base = Math.max(0, Number(c?.activeMs) || 0);
  const since = running && Number(c?.runStartedAt) > 0 ? Number(c.runStartedAt) : 0;
  if (!base && !since) {
    const partSum = parts.reduce((acc, p) => acc + (Number(p.durationMs) || 0), 0);
    if (c?.finalAt && c?.created && c.finalAt > c.created) base = c.finalAt - c.created;
    else if (partSum > 0) base = partSum;
  }
  return { base, since };
}

function timerSpan(baseMs, sinceMs, { clock = false, cls = '' } = {}) {
  const now = Date.now();
  const total = Math.max(0, Number(baseMs) || 0) + (sinceMs > 0 ? Math.max(0, now - sinceMs) : 0);
  const text = clock ? durationClock(total) : durationText(total);
  return `<span class="cn-timer mono ${cls}" data-cn-timer-base="${Math.max(0, Math.round(Number(baseMs) || 0))}" data-cn-timer-since="${Math.max(0, Math.round(Number(sinceMs) || 0))}" data-cn-timer-fmt="${clock ? 'clock' : 'text'}">${esc(text)}</span>`;
}

// Eski veya yeni kayıtlardan okunaklı konuşma metni / durum cümlesi üretir.
function humanSpeechFor(p, c) {
  if (!p) return { speech: '', cmd: '', kindLabel: 'Hazır' };
  const ls = p.liveStatus || null;
  if (p.status === 'running') {
    const kind = ls?.kind || 'düşünüyor';
    const speech = ls?.speechText || p.liveSpeech || ls?.humanText || p.phaseLabel || 'Projeyi inceleyip plan hazırlıyor…';
    const cmd = ls?.cmdText || p.liveCmd || (ls?.text && ls.text !== speech ? ls.text : '');
    const kindLabel = {
      yazıyor: 'Yazıyor',
      konuşuyor: 'Konuşuyor',
      okuyor: 'Kod okuyor',
      arıyor: 'Kod arıyor',
      komut: 'İnceliyor',
      düşünüyor: 'Düşünüyor'
    }[kind] || kind;
    return { speech, cmd, kindLabel };
  }
  if (p.status === 'failed') {
    return { speech: p.error || 'Bu aşamada hata verdi.', cmd: '', kindLabel: 'Hata' };
  }
  const ownMsgs = (c?.messages || []).filter(m => m.by === p.id);
  const last = ownMsgs.at(-1);
  if (last) {
    const clean = String(last.text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/^#+\s*/gm, '')
      .replace(/[*_`>]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 150);
    if (last.verdict && VERDICTS[last.verdict]) {
      return { speech: clean ? clean + '…' : VERDICTS[last.verdict][0], cmd: '', kindLabel: VERDICTS[last.verdict][0] };
    }
    const waiting = ACTIVE_PHASES.includes(c?.phase);
    return {
      speech: waiting ? 'Sırasını bekliyor · son görüşü hazır.' : (clean ? clean + '…' : 'Görevini tamamladı.'),
      cmd: '',
      kindLabel: waiting ? 'Sıra bekliyor' : (KINDS[last.kind] || 'Tamamlandı')
    };
  }
  const waiting = ACTIVE_PHASES.includes(c?.phase);
  return {
    speech: waiting ? 'Sırasını bekliyor…' : 'Masada hazır bekliyor.',
    cmd: '',
    kindLabel: waiting ? 'Sıra bekliyor' : (PARTICIPANT_STATUS[p.status] || p.status)
  };
}

function computeStats(c, running = false) {
  const msgs = Array.isArray(c?.messages) ? c.messages : [];
  const parts = Array.isArray(c?.participants) ? c.participants : [];
  const ideas = msgs.filter(m => m.kind === 'plan' || m.kind === 'review').length;
  const objections = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'object').length;
  const agreements = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'agree').length;
  const unknowns = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'unknown').length;
  const totalTokens = parts.reduce((sum, p) => sum + (Number(p.tokens) || 0), 0);
  const totalTurns = parts.reduce((sum, p) => sum + (Number(p.turns) || 0), 0);

  const vs = c?.voteSummary && typeof c.voteSummary === 'object' ? c.voteSummary : null;
  const hasVoteProof = Boolean(vs && Array.isArray(vs.expected));
  const outcome = hasVoteProof ? vs.outcome : (c?.phase === 'done' ? 'legacy' : '');
  const badge = outcome ? (OUTCOME_BADGES[outcome] || OUTCOME_BADGES.legacy) : null;

  let statusHeadline = PHASES[c?.phase] || c?.phase || 'Hazır';
  if (hasVoteProof) {
    statusHeadline = vs.summaryText;
  } else if (c?.phase === 'done') {
    statusHeadline = 'Oy kaydı yok (eski konsey)';
  } else if (c?.phase === 'planning') {
    const plannedCnt = new Set(msgs.filter(m => m.kind === 'plan').map(m => m.by)).size;
    statusHeadline = c.protocol === 'leader'
      ? 'Ana Beyin taslak (v1) çıkarıyor'
      : `Bireysel planlar · ${plannedCnt}/${parts.length} tamam`;
  } else if (c?.phase === 'debate') {
    statusHeadline = `Ortak tartışma · Tur ${c.round || 1}${c.roundMode === 'auto' ? ' (otonom)' : '/' + (c.maxRounds || 3)}`;
  } else if (c?.phase === 'synthesis') {
    statusHeadline = `Plan v${(Number(c.planVersion) || 0) + 1} sentezleniyor`;
  } else if (c?.phase === 'approval') {
    const appMsgs = msgs.filter(m => m.kind === 'approval' && (!c.planVersion || m.planVersion === c.planVersion));
    const expected = Math.max(1, parts.length - 1);
    statusHeadline = `Son onay (v${c.planVersion || 1}) · ${appMsgs.length}/${expected} yanıt`;
  }

  let ratio = c?.round ? `T${c.round}` : 'HAZIR';
  let ringPct = 0;
  if (hasVoteProof) {
    if (vs.outcome === 'solo') { ratio = 'TEK'; ringPct = 50; }
    else {
      ratio = `${vs.agreedCount}/${vs.expectedCount}`;
      ringPct = vs.expectedCount > 0 ? Math.round((vs.agreedCount / vs.expectedCount) * 100) : 0;
    }
  } else if (c?.phase === 'planning') {
    const plannedCnt = new Set(msgs.filter(m => m.kind === 'plan').map(m => m.by)).size;
    ratio = `${plannedCnt}/${parts.length}`;
    ringPct = Math.round((plannedCnt / Math.max(1, parts.length)) * 100);
  } else if (c?.phase === 'done') {
    ratio = c.consensus ? 'ONAY' : 'BİTTİ';
    ringPct = c.consensus ? 100 : 60;
  }

  const dur = councilDurationParts(c, running);
  return {
    ideas,
    objections,
    agreements,
    unknowns,
    totalTokens,
    totalTurns,
    hasVoteProof,
    voteSummary: vs,
    outcome,
    badge,
    statusHeadline,
    ratio,
    ringPct,
    durBase: dur.base,
    durSince: dur.since
  };
}

// İki plan sürümü arasındaki eklenen/değişen başlık ve madde farklarını özetler.
function extractHeadingsAndBullets(md) {
  const headings = [];
  const bullets = [];
  for (const raw of String(md || '').split('\n')) {
    const line = raw.trim();
    if (/^#{1,4}\s+/.test(line)) headings.push(line.replace(/^#+\s+/, '').trim());
    else if (/^(?:[-*+]|\d+[.)])\s+/.test(line)) {
      const clean = line.replace(/^(?:[-*+]|\d+[.)])\s+/, '').replace(/[*_`]+/g, '').trim();
      if (clean.length > 8) bullets.push(clean);
    }
  }
  return { headings, bullets };
}

function extractSection(md, pattern) {
  const lines = String(md || '').split('\n');
  let start = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,4})\s+(.*)$/);
    if (m) {
      if (start >= 0 && m[1].length <= level) return lines.slice(start + 1, i).join('\n').trim();
      if (start < 0 && pattern.test(m[2])) { start = i; level = m[1].length; }
    }
  }
  if (start >= 0) return lines.slice(start + 1).join('\n').trim();
  return '';
}

function computePlanDiffSummary(prevText, nextText) {
  if (!prevText || !nextText || prevText === nextText) return null;
  const a = extractHeadingsAndBullets(prevText);
  const b = extractHeadingsAndBullets(nextText);
  const norm = s => s.toLowerCase().replace(/[^a-zçğıöşü0-9]+/gi, ' ').trim().slice(0, 64);
  const aSet = new Set(a.bullets.map(norm));
  const bSet = new Set(b.bullets.map(norm));
  const aHeadSet = new Set(a.headings.map(norm));
  const addedHeadings = b.headings.filter(h => !aHeadSet.has(norm(h))).slice(0, 6);
  const addedBullets = b.bullets.filter(x => !aSet.has(norm(x))).slice(0, 10);
  const removedBullets = a.bullets.filter(x => !bSet.has(norm(x))).slice(0, 6);
  return { addedHeadings, addedBullets, removedBullets };
}

export function createCouncilController({ getState, api, apply, toast, errorMsg, isPage, onOpenChat }) {
  const draftFiles = new Map();
  const ui = {
    selected: '',
    creating: false,
    historyOpen: false,
    expandedHistory: new Set(),
    rightOpen: true,
    rightTab: 'status', // 'status' | 'context'
    ctxParticipantId: '',
    feedTab: 'chat', // 'chat' | 'shared' | 'compare' | 'consensus'
    deckPreset: 'balanced', // 'stage' | 'balanced' | 'reading'
    bubblesVisible: true,
    composerExpanded: false,
    focusedId: '',
    cameraMode: 'director',
    modalOpen: false,
    transferDrawer: '',
    busy: false,
    deckHeight: 410,
    draft: {
      selected: [],
      configs: {
        claude: { model: '', effort: '' },
        codex: { model: '', effort: '' },
        gemini: { model: '', effort: '' },
        opencode: { model: '', effort: '' }
      },
      moderatorEngine: '',
      protocol: 'parallel',
      gateAfterPlanning: false,
      roundMode: 'auto', // varsayılan: motorlar karar versin (uzlaşana kadar)
      rounds: 'auto',
      hooks: true,
      title: '',
      instruction: ''
    }
  };

  let hostEl = null;
  let scene3D = null;
  let timerInterval = null;
  let lastSigs = {};
  let transferDataCache = {};
  let latestAnchors = [];

  const list = s => (Array.isArray(s?.councils) ? s.councils : []).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const isRunning = (s, id) => {
    if (Array.isArray(s?.councilRunning) && s.councilRunning.includes(id)) return true;
    const c = list(s).find(x => x.id === id);
    return Boolean(c?.participants?.some(p => p.status === 'running'));
  };
  const isMainRunning = (s, id) => Array.isArray(s?.councilRunning) && s.councilRunning.includes(id);
  const current = s => list(s).find(c => c.id === ui.selected) || null;

  function ensureDraftDefaults(s) {
    const avail = installedEngines(s);
    if (!ui.draft.selected.length) {
      ui.draft.selected = (avail.length >= 2 ? avail.slice(0, 3) : ENGINES.slice(0, 2));
    } else if (avail.length) {
      ui.draft.selected = ui.draft.selected.filter(k => avail.includes(k));
      if (!ui.draft.selected.length) ui.draft.selected = avail.slice(0, 3);
    }
    if (!ui.draft.moderatorEngine || !ui.draft.selected.includes(ui.draft.moderatorEngine)) {
      ui.draft.moderatorEngine = ui.draft.selected[0] || '';
    }
  }

  function tickTimers() {
    if (!hostEl) return;
    const now = Date.now();
    hostEl.querySelectorAll('[data-cn-timer-since]').forEach(el => {
      const since = Number(el.dataset.cnTimerSince) || 0;
      if (!since) return;
      const base = Number(el.dataset.cnTimerBase) || 0;
      const total = base + Math.max(0, now - since);
      const next = el.dataset.cnTimerFmt === 'clock' ? durationClock(total) : durationText(total);
      if (el.textContent !== next) el.textContent = next;
    });
  }

  function applyBubblePositions(anchors) {
    latestAnchors = anchors || [];
    if (!hostEl || !ui.bubblesVisible) return;
    const layer = hostEl.querySelector('#cnBubblesLayer');
    if (!layer) return;
    const items = [...layer.querySelectorAll('.cn-bubble')];
    if (!items.length) return;

    // Ekran genişliğine göre çakışmayı önleyen konumlandırma
    const placed = [];
    for (const el of items) {
      const pid = el.dataset.pid;
      const anc = latestAnchors.find(a => a.id === pid);
      if (!anc || !anc.visible || anc.width < 260 || anc.height < 140) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        continue;
      }
      const bw = Math.min(230, Math.max(168, Math.floor(anc.width * 0.25)));
      el.style.width = `${bw}px`;
      const bh = el.offsetHeight || 74;
      const side = anc.side;
      let tx = side === 'left' ? (anc.x - bw - 26) : (anc.x + 26);
      // Eğer kenara çok yakınsa robotun üst/iç tarafına kaydır
      if (tx < 12) tx = Math.min(anc.width - bw - 12, anc.x + 24);
      if (tx + bw > anc.width - 12) tx = Math.max(12, anc.x - bw - 24);
      let ty = Math.max(46, Math.min(anc.height - bh - 92, anc.y - bh * 0.55));

      // Diğer balonlarla üst üste binmeyi önle
      for (const prev of placed) {
        const overlapX = Math.abs((tx + bw / 2) - (prev.x + prev.w / 2)) < (bw + prev.w) * 0.48;
        const overlapY = Math.abs((ty + bh / 2) - (prev.y + prev.h / 2)) < (bh + prev.h) * 0.52;
        if (overlapX && overlapY) {
          ty = Math.max(46, prev.y - bh - 8);
          if (ty <= 48) ty = Math.min(anc.height - bh - 92, prev.y + prev.h + 8);
        }
      }
      placed.push({ x: tx, y: ty, w: bw, h: bh });
      const tailSide = (tx + bw / 2) < anc.x ? 'is-tail-right' : 'is-tail-left';
      el.classList.toggle('is-tail-right', tailSide === 'is-tail-right');
      el.classList.toggle('is-tail-left', tailSide === 'is-tail-left');
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
      el.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
    }
  }

  function shellHtml() {
    return `<div class="cn-studio" id="cnStudio">
      <header class="cn-topbar">
        <div class="cn-topbar-left">
          <button type="button" class="cn-icon-pill" data-cn="toggleHistory" id="cnHistoryBtn" title="Konsey geçmişi ve motor çalışma dalları">
            ${icon('clock')}<span>Oturumlar</span><em class="cn-count-pill mono" id="cnHistoryCount">0</em>
          </button>
          <div class="cn-title-wrap">
            <div class="cn-eyebrow-row">
              <span class="cn-eyebrow-tag">KOLEKTİF ZİHİN SENTEZİ</span>
              <span class="cn-sep">/</span>
              <span class="cn-phase-tag mono" id="cnHeaderPhase">Kurulum</span>
              <span class="cn-sep" id="cnHeaderDurSep" hidden>·</span>
              <span class="cn-header-dur" id="cnHeaderDur"></span>
            </div>
            <h1 class="cn-session-title" id="cnHeaderTitle">Zihin Konseyi</h1>
          </div>
        </div>
        <div class="cn-topbar-right" id="cnHeaderActions"></div>
      </header>

      <div class="cn-workspace">
        <aside class="cn-history" id="cnHistoryPanel" hidden>
          <div class="cn-history-head">
            <div>
              <strong>Konsey Arşivi</strong>
              <small>Oturumlar, motor dalları ve çalışma süreleri</small>
            </div>
            <button type="button" class="icon-btn" data-cn="toggleHistory" title="Kapat">${icon('x')}</button>
          </div>
          <div class="cn-history-list" id="cnHistoryList"></div>
        </aside>

        <div class="cn-center">
          <section class="cn-setup" id="cnViewSetup" hidden></section>

          <section class="cn-room" id="cnViewRoom" hidden>
            <div class="cn-stage-wrap" id="cnStageWrap">
              <div class="cn-canvas-host" id="cnCanvasHost">
                <div class="cn-hud-tl">
                  <div class="cn-glass-pill cn-live-badge" id="cnStagePhasePill">
                    <i class="cn-dot" id="cnStageDot"></i>
                    <span class="mono" id="cnStagePhaseText">KONSEY HAZIR</span>
                    <span class="cn-hud-timer" id="cnStageTimer"></span>
                  </div>
                  <div class="cn-agent-pills" id="cnStageAgentPills"></div>
                </div>

                <div class="cn-hud-tr">
                  <button type="button" class="cn-glass-btn is-active" id="cnBubblesToggle" data-cn="toggleBubbles" title="Robotların yanındaki canlı durum balonlarını aç/kapat">
                    ${icon('message-circle')}<span>Balonlar</span>
                  </button>
                  <div class="cn-cam-bar" role="group" aria-label="Kamera açıları">
                    <button type="button" class="cn-cam-btn is-active" data-cn="cam" data-cam="director">Yönetmen</button>
                    <button type="button" class="cn-cam-btn" data-cn="cam" data-cam="front">Karşıdan</button>
                    <button type="button" class="cn-cam-btn" data-cn="cam" data-cam="iso">3B İzometrik</button>
                    <button type="button" class="cn-cam-btn" data-cn="cam" data-cam="top">Üstten</button>
                  </div>
                </div>

                <div class="cn-bubbles-layer" id="cnBubblesLayer"></div>

                <div class="cn-live-dock" id="cnLiveDock" hidden></div>

                <div class="cn-hud-bl" id="cnHudHint">
                  <span>Sürükle: Çevir</span>
                  <span>·</span>
                  <span>Tekerlek: Yakınlaş</span>
                  <span>·</span>
                  <span class="is-accent">Motora Tıkla: Özel Zihin</span>
                </div>

                <div class="cn-phase-gate" id="cnPhaseGate" hidden>
                  <div class="cn-gate-card">
                    <div class="cn-gate-ico">${icon('circle-check')}</div>
                    <div class="cn-gate-copy">
                      <strong>İlk planlar tamamlandı</strong>
                      <small>Motorların üstüne tıklayıp bireysel analizleri inceleyebilir veya ortak tartışmayı başlatabilirsin.</small>
                    </div>
                    <button type="button" class="primary cn-gate-btn" data-cn="proceed">
                      <span>Ortak Tartışmaya Geç</span>${icon('chevron-right')}
                    </button>
                  </div>
                </div>
              </div>

              <aside class="cn-private-drawer" id="cnPrivateDrawer" hidden>
                <div class="cn-private-head" id="cnPrivateHead"></div>
                <div class="cn-private-body" id="cnPrivateBody"></div>
                <div class="cn-private-foot">
                  <input type="text" id="cnPrivateInput" maxlength="4000" placeholder="Bu motora özel soru sor veya analizini derinleştir..." autocomplete="off">
                  <button type="button" class="primary mini" data-cn="askPrivate" id="cnPrivateSendBtn">${icon('send')}<span>Sor</span></button>
                </div>
              </aside>
            </div>

            <div class="cn-deck-resizer" id="cnDeckResizer" title="Sahne ve tartışma alanı yüksekliğini sürükleyerek ayarla">
              <span class="cn-resizer-grip"></span>
            </div>

            <div class="cn-deck" id="cnDeck">
              <div class="cn-deck-bar">
                <div class="cn-feed-tabs" role="tablist" aria-label="Konsey görünümleri">
                  <button type="button" role="tab" class="cn-feed-tab is-active" data-cn="feedTab" data-tab="chat">${icon('messages-square')}<span>Ortak Tartışma Sohbeti</span></button>
                  <button type="button" role="tab" class="cn-feed-tab" data-cn="feedTab" data-tab="shared">${icon('layers')}<span>Tüm Akış</span></button>
                  <button type="button" role="tab" class="cn-feed-tab" data-cn="feedTab" data-tab="compare">${icon('git-compare')}<span>Plan Birleşimi & Matris</span></button>
                  <button type="button" role="tab" class="cn-feed-tab" data-cn="feedTab" data-tab="consensus">${icon('file-check-2')}<span>Nihai Plan</span><i class="cn-plan-dot" id="cnPlanDot" hidden></i></button>
                </div>
                <div class="cn-deck-right">
                  <div class="cn-deck-meta mono" id="cnDeckMeta"></div>
                  <div class="cn-layout-pills" role="group" aria-label="Alan boyutu">
                    <button type="button" class="cn-lay-btn" data-cn="deckPreset" data-preset="stage" title="3B Sahneyi büyüt">Sahne</button>
                    <button type="button" class="cn-lay-btn is-active" data-cn="deckPreset" data-preset="balanced" title="Dengeli görünüm">Dengeli</button>
                    <button type="button" class="cn-lay-btn" data-cn="deckPreset" data-preset="reading" title="Okuma ve tartışma alanını genişlet">Geniş Okuma</button>
                  </div>
                </div>
              </div>

              <div class="cn-feed-pane" id="cnFeedChat"></div>
              <div class="cn-feed-pane" id="cnFeedShared" hidden></div>
              <div class="cn-feed-pane" id="cnFeedCompare" hidden></div>
              <div class="cn-feed-pane" id="cnFeedConsensus" hidden></div>

              <div class="cn-prompt-bar" id="cnPromptBar">
                <div class="cn-composer-box" id="cnComposerBox">
                  <div class="cn-composer-scope" id="cnComposerScope"></div>
                  <textarea id="cnPromptInput" rows="2" maxlength="12000" placeholder="Ne yapmak istediğini, hedeflerini, kısıtlarını ve vizyonunu anlat... (Enter: başlat, Shift+Enter: yeni satır)"></textarea>
                  <div id="cnAttachments" class="cn-attachments"></div>
                  <div class="cn-composer-foot">
                    <button type="button" class="mini" id="cnAttachBtn" data-cn="attach">${icon('paperclip')} Ekle</button>
                    <span class="cn-composer-hint"><kbd>Enter</kbd> ile başlat · <kbd>Shift</kbd> + <kbd>Enter</kbd> yeni satır</span>
                    <button type="button" class="primary cn-think-btn" id="cnThinkBtn" data-cn="submitPrompt">
                      ${icon('brain-circuit')}<span id="cnThinkLabel">Düşünmeye Başla</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <aside class="cn-right" id="cnRightPanel">
          <div class="cn-right-head">
            <div class="cn-right-tabs" role="tablist" aria-label="Durum ve Bağlam">
              <button type="button" role="tab" class="cn-rtab is-active" data-cn="rightTab" data-tab="status">${icon('activity')}<span>Durum</span></button>
              <button type="button" role="tab" class="cn-rtab" data-cn="rightTab" data-tab="context">${icon('layers')}<span>Bağlam</span><em class="mono" id="cnRightCtxPct">0%</em></button>
            </div>
          </div>
          <div class="cn-right-body" id="cnRightBody"></div>
        </aside>
      </div>

      <div class="cn-modal-backdrop" id="cnPlanModal" hidden>
        <div class="cn-modal-card">
          <div class="cn-modal-head" id="cnPlanModalHead"></div>
          <div class="cn-modal-body" id="cnPlanModalBody"></div>
          <div class="cn-modal-foot" id="cnPlanModalFoot"></div>
        </div>
      </div>
    </div>`;
  }

  function setupHtml(s) {
    ensureDraftDefaults(s);
    const avail = installedEngines(s);
    const d = ui.draft;
    const count = d.selected.length;
    const canLaunch = count >= MIN_PARTICIPANTS && avail.length >= MIN_PARTICIPANTS;

    const cards = ENGINES.map(k => {
      const meta = ENGINE_META[k];
      const info = s?.engines?.[k] || {};
      const installed = Boolean(info.installed);
      const isSel = d.selected.includes(k);
      const isMod = d.moderatorEngine === k && isSel;
      const cfg = d.configs[k] || { model: '', effort: '' };
      const models = modelsForEngine(s, k);
      const effs = effortsFor(s, k, cfg.model);
      const modelOpts = [`<option value="">Motor varsayılanı</option>`, ...models.map(m => `<option value="${esc(m.id)}" ${m.id === cfg.model ? 'selected' : ''}>${esc(m.name || m.id)}</option>`)].join('');
      const effOpts = [`<option value="">Varsayılan efor</option>`, ...effs.map(e => `<option value="${esc(e)}" ${e === cfg.effort ? 'selected' : ''}>${esc(effortLabel(e))}</option>`)].join('');
      const statusBadge = installed
        ? `<span class="cn-eng-badge is-ok">${esc(info.auth || 'Kurulu')}</span>`
        : `<span class="cn-eng-badge is-off">Kurulu değil</span>`;

      return `<div class="cn-eng-card${isSel ? ' is-selected' : ''}${installed ? '' : ' is-disabled'}" data-cn="toggleEngine" data-engine="${esc(k)}" style="--eng-c:${meta.color}">
        <div class="cn-eng-top">
          <div class="cn-eng-id">
            <div class="cn-eng-logo">${meta.svg}</div>
            <div>
              <div class="cn-eng-name-row">
                <strong>${esc(engineName(k))}</strong>
                <span class="mono cn-eng-vendor">${esc(registry[k]?.vendor || '')}</span>
                ${statusBadge}
              </div>
              <div class="cn-eng-role">${esc(meta.role)}</div>
            </div>
          </div>
          <div class="cn-eng-right">
            ${isSel ? `<button type="button" class="cn-mod-pill${isMod ? ' is-active' : ''}" data-cn="pickMod" data-engine="${esc(k)}" title="Ortak planı yazacak moderatör / lider motor">${d.protocol === 'leader' ? (isMod ? 'LİDER' : 'Lider yap') : (isMod ? 'MODERATÖR' : 'Moderatör')}</button>` : ''}
            <span class="cn-check-ring">${isSel ? icon('check') : ''}</span>
          </div>
        </div>
        <p class="cn-eng-spec">${esc(meta.specialty)}</p>
        <div class="cn-eng-fields">
          <label class="cn-mini-field">
            <span>Model</span>
            <select data-cn-setup="model" data-engine="${esc(k)}" ${installed ? '' : 'disabled'}>${modelOpts}</select>
          </label>
          <label class="cn-mini-field">
            <span>Efor seviyesi</span>
            <select data-cn-setup="effort" data-engine="${esc(k)}" ${installed ? '' : 'disabled'}>${effOpts}</select>
          </label>
        </div>
      </div>`;
    }).join('');

    const isAutoRounds = d.rounds === 'auto' || d.roundMode === 'auto';
    const roundOpts = [
      `<option value="auto" ${isAutoRounds ? 'selected' : ''}>Motorlar karar versin · Uzlaşana kadar (önerilen)</option>`,
      ...Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1)
        .map(n => `<option value="${n}" ${!isAutoRounds && Number(d.rounds) === n ? 'selected' : ''}>En fazla ${n} sabit tartışma turu</option>`)
    ].join('');

    const installWarn = avail.length < MIN_PARTICIPANTS
      ? `<div class="cn-warn-banner">${icon('triangle-alert')}<span>Zihin Konseyi için en az ${MIN_PARTICIPANTS} kurulu motor gerekir. Araçlar bölümünden en az iki motoru kurup bağlayın.</span></div>`
      : '';

    return `<div class="cn-setup-inner">
      <div class="cn-hero-card">
        <div class="cn-hero-copy">
          <div class="cn-hero-tag"><i class="cn-dot"></i>KODLAMA YOK · PROJE TABANLI DOĞRULAMA · DERİN SENTEZ</div>
          <h2>Zihin Konseyini Oluştur</h2>
          <p>En az <b>2 yapay zekâ motorunu</b> aynı toplantı masasına oturt. Her motor projeyi salt okunur tarayarak kendi planını çıkarır, ardından ortak tartışmada birbirinin iddialarını koddan doğrulayıp gerçek uzlaşmayla <b>sürümlü Nihai Büyük Plan</b> sentezler.</p>
        </div>
        <div class="cn-hero-stat">
          <span class="cn-hero-stat-lbl">Seçilen Motorlar</span>
          <div class="cn-hero-counter"><strong class="mono">${count}</strong><span>/ ${MAX_PARTICIPANTS}</span></div>
          <span class="cn-hero-hint ${count >= MIN_PARTICIPANTS ? 'is-ok' : 'is-warn'}">${count >= MIN_PARTICIPANTS ? `${count} beyin senteze hazır` : 'En az 2 motor seçmelisiniz'}</span>
        </div>
      </div>

      ${installWarn}

      <div class="cn-setup-sec">
        <div class="cn-setup-sec-head">
          <span>1. MASAYA OTURACAK MOTORLARI SEÇİN (MİN 2 · MAKS 4)</span>
          <button type="button" class="linkbtn" data-cn="selectRecommended">Kurulu Motorları Önerilen Düzende Seç</button>
        </div>
        <div class="cn-eng-grid">${cards}</div>
      </div>

      <div class="cn-setup-bottom">
        <div class="cn-setup-box">
          <div class="cn-setup-sec-head"><span>2. KONSEY DÜŞÜNCE PROTOKOLÜ</span></div>
          <div class="cn-proto-list">
            <label class="cn-proto-card${d.protocol === 'parallel' ? ' is-active' : ''}" data-cn="setProtocol" data-protocol="parallel">
              <input type="radio" name="cnProto" value="parallel" ${d.protocol === 'parallel' ? 'checked' : ''}>
              <div>
                <strong>Mod 1 · Bağımsız Planlar → Birleştirme → Sıralı Tartışma</strong>
                <small>Her motor önce projeyi tarayıp bağımsız planını çıkarır. Planlar birleştirilir; ardından motorlar sırayla birbirini koddan doğrulayarak tartışır ve hangi maddenin hangi plandan alındığını göstererek tek nihai plana ulaşır.</small>
              </div>
            </label>
            <label class="cn-proto-card${d.protocol === 'leader' ? ' is-active' : ''}" data-cn="setProtocol" data-protocol="leader">
              <input type="radio" name="cnProto" value="leader" ${d.protocol === 'leader' ? 'checked' : ''}>
              <div>
                <strong>Mod 2 · Ana Beyin Planı → Sıralı Danışma → Sürümlü Revizyon</strong>
                <small>Seçilen Ana Beyin (Lider) v1 taslağını çıkarır; diğer motorlara sırayla danışır, tüm maddeleri tek potada birleştirip v2, v3… olarak günceller. Plan ancak gerçek onaydan geçince nihai sürüm olur.</small>
              </div>
            </label>
          </div>
          <label class="cn-gate-toggle">
            <input type="checkbox" data-cn-setup="gate" ${d.gateAfterPlanning ? 'checked' : ''}>
            <span>İlk planlar bitince onayım olmadan danışma/tartışma turuna geçme (Aşama kapısı)</span>
          </label>
          <label class="cn-gate-toggle">
            <input type="checkbox" data-cn-setup="hooks" ${d.hooks !== false ? 'checked' : ''}>
            <span>Tasarruf hook’ları (rtk, context-mode) — kapatırsan motorlar ham kod çıktılarını eksiksiz görür</span>
          </label>
        </div>

        <div class="cn-setup-box cn-setup-launch-box">
          <div class="cn-setup-sec-head"><span>3. OTURUM ADI, TARTIŞMA SÜRECİ VE TALİMAT</span></div>
          <label class="cn-mini-field">
            <span>Oturum Başlığı (isteğe bağlı)</span>
            <input type="text" id="cnSetupTitle" data-cn-setup="title" maxlength="120" value="${esc(d.title)}" placeholder="Örn: Dağıtık Ödeme ve Kimlik Mimarisi...">
          </label>
          <label class="cn-mini-field">
            <span>Tartışma Turu Politikası</span>
            <select data-cn-setup="rounds">${roundOpts}</select>
          </label>
          <p class="cn-setup-subhint">${isAutoRounds
            ? 'Motorlar sabit tur kısıtı olmadan projeyi her turda tekrar tarayarak gerçek bir teknik uzlaşmaya ulaşana kadar tartışır. İstediğin an durdurabilirsin.'
            : `Tartışma en fazla ${d.rounds} tur sürer; ardından moderatör kalan görüş ayrılıklarını not ederek nihai planı sentezler.`}</p>
          <label class="cn-mini-field">
            <span>Konsey Özel Talimatı (isteğe bağlı)</span>
            <textarea id="cnSetupInst" data-cn-setup="instruction" rows="2" maxlength="4000" placeholder="Örn: Her kritik öneri için dosya yolu ve test senaryosu iste, mevcut akışı bozma...">${esc(d.instruction || '')}</textarea>
          </label>
          <button type="button" class="primary cn-launch-btn" data-cn="launchRoom" ${canLaunch && !ui.busy ? '' : 'disabled'}>
            ${icon('zap')}
            <span>${count < MIN_PARTICIPANTS ? `En Az ${MIN_PARTICIPANTS} Motor Seçin (${count}/${MIN_PARTICIPANTS})` : `Zihin Konseyini Kur (${count} Motorla Odayı Aç)`}</span>
          </button>
        </div>
      </div>
    </div>`;
  }

  // Sol Oturum Arşivi + Dallı Motor Ağacı (Görsel 1 · Kırmızı Çizim)
  function historyHtml(s) {
    const items = list(s);
    if (!items.length) return empty('Henüz konsey oturumu yok', 'Yeni konsey kurup en az 2 motorla düşünmeye başla.', 'brain-circuit');
    return items.map(c => {
      const running = isRunning(s, c.id);
      const stats = computeStats(c, running);
      const active = !ui.creating && c.id === ui.selected;
      const expanded = active || running || ui.expandedHistory.has(c.id);
      const dots = (c.participants || []).map(p => `<span class="cn-hist-dot${p.status === 'running' ? ' is-live' : ''}" style="background:${ENGINE_META[p.engine]?.color || '#d3ed94'}" title="${esc(p.name)}"></span>`).join('');
      const badgeHtml = running
        ? `<span class="cn-hist-badge is-live"><i class="cn-dot is-live"></i>Çalışıyor</span>`
        : stats.badge
          ? `<span class="cn-hist-badge ${stats.badge[1]}">${esc(stats.badge[0])}</span>`
          : `<span class="cn-hist-badge">${esc(PHASES[c.phase] || c.phase)}</span>`;

      const branchesHtml = expanded ? `<div class="cn-hist-branches">
        ${(c.participants || []).map(p => {
          const col = ENGINE_META[p.engine]?.color || '#d3ed94';
          const info = humanSpeechFor(p, c);
          const isMod = p.id === c.moderator;
          const isFocused = active && ui.focusedId === p.id;
          const pBase = participantDurationBase(p);
          const pSince = p.status === 'running' && Number(p.startedAt) > 0 ? Number(p.startedAt) : 0;
          const voteEntry = c.voteSummary?.byParticipant?.[p.id];
          const voteBadge = voteEntry && VERDICTS[voteEntry.verdict]
            ? `<span class="cn-branch-verdict ${VERDICTS[voteEntry.verdict][1]}">${esc(VERDICTS[voteEntry.verdict][0])}</span>`
            : `<span class="cn-branch-state${p.status === 'running' ? ' is-live' : ''}">${esc(info.kindLabel)}</span>`;
          return `<button type="button" class="cn-branch-item${p.status === 'running' ? ' is-running' : ''}${isFocused ? ' is-focused' : ''}" data-cn="selectBranch" data-id="${esc(c.id)}" data-pid="${esc(p.id)}" style="--eng-c:${col}">
            <div class="cn-branch-top">
              <span class="cn-branch-who">
                <i class="cn-branch-dot"></i>
                <strong>${esc(p.name)}</strong>
                ${isMod ? `<em class="mono">${c.protocol === 'leader' ? 'LİDER' : 'MOD'}</em>` : ''}
              </span>
              ${timerSpan(pBase, pSince, { clock: false, cls: 'cn-branch-dur' })}
            </div>
            <div class="cn-branch-sub">
              ${voteBadge}
              <span class="cn-branch-copy">${esc(info.speech)}</span>
            </div>
          </button>`;
        }).join('')}
      </div>` : '';

      return `<div class="cn-hist-group${active ? ' is-active' : ''}${running ? ' is-running' : ''}">
        <div class="cn-hist-item${active ? ' is-active' : ''}" data-cn="selectCouncil" data-id="${esc(c.id)}">
          <div class="cn-hist-top">
            <button type="button" class="cn-hist-chevron" data-cn="toggleBranch" data-id="${esc(c.id)}" title="${expanded ? 'Motor dallarını gizle' : 'Motor dallarını göster'}">
              ${icon(expanded ? 'chevron-down' : 'chevron-right')}
            </button>
            <strong title="${esc(c.title)}">${esc(c.title)}</strong>
          </div>
          <div class="cn-hist-row2">
            ${badgeHtml}
            ${timerSpan(stats.durBase, stats.durSince, { clock: false, cls: 'cn-hist-dur' })}
          </div>
          <div class="cn-hist-meta">
            <span class="cn-hist-dots">${dots}</span>
            <small>${esc(PHASES[c.phase] || c.phase)}${c.round ? ` · T${c.round}` : ''} · ${esc(stamp(c.updated || c.created))}</small>
          </div>
          ${!running ? `<button type="button" class="cn-hist-del" data-cn="deleteCouncil" data-id="${esc(c.id)}" title="Oturumu sil">${icon('trash-2')}</button>` : ''}
        </div>
        ${branchesHtml}
      </div>`;
    }).join('');
  }

  // 3B Sahne Üstü Robot Yanı Yüzen Durum/Konuşma Balonları (Görsel 1 · 3 Numara Mavi Çizim)
  function bubblesHtml(c) {
    if (!c || !ui.bubblesVisible) return '';
    const parts = c.participants || [];
    if (!parts.length) return '';
    return parts.map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const info = humanSpeechFor(p, c);
      const isRun = p.status === 'running';
      const pBase = participantDurationBase(p);
      const pSince = isRun && Number(p.startedAt) > 0 ? Number(p.startedAt) : 0;
      const isMod = p.id === c.moderator;
      const voteEntry = c.voteSummary?.byParticipant?.[p.id];
      const tagText = isRun
        ? info.kindLabel
        : (voteEntry && VERDICTS[voteEntry.verdict] ? VERDICTS[voteEntry.verdict][0] : info.kindLabel);
      const tagCls = isRun
        ? 'is-live'
        : (voteEntry && VERDICTS[voteEntry.verdict] ? VERDICTS[voteEntry.verdict][1] : '');
      const shortCmd = info.cmd ? info.cmd.replace(/^Bash\s*·\s*/i, '').slice(0, 56) : '';
      return `<button type="button" class="cn-bubble${isRun ? ' is-running' : ''}${ui.focusedId === p.id ? ' is-focused' : ''}" data-cn="focusAgent" data-id="${esc(p.id)}" data-pid="${esc(p.id)}" style="--eng-c:${col}">
        <div class="cn-bubble-head">
          <span class="cn-bubble-who"><i class="cn-bubble-dot"></i><strong>${esc(p.name)}</strong>${isMod ? `<em class="mono">${c.protocol === 'leader' ? 'L' : 'M'}</em>` : ''}</span>
          <span class="cn-bubble-right">
            ${timerSpan(pBase, pSince, { clock: true, cls: 'cn-bubble-dur' })}
            <span class="cn-bubble-tag mono ${tagCls}">${esc(tagText)}</span>
          </span>
        </div>
        <div class="cn-bubble-speech">${esc(info.speech)}</div>
        ${shortCmd ? `<div class="cn-bubble-cmd mono">${esc(shortCmd)}</div>` : ''}
        <span class="cn-bubble-tail" aria-hidden="true"></span>
      </button>`;
    }).join('');
  }

  // Sahne Altı Çoklu Motor Canlı Şeridi (Görsel 1 · 2 Numara + Görsel 3: Üstte Konuşma Metni, Altta Terminal Komutu)
  function liveDockHtml(c) {
    if (!c) return '';
    const parts = c.participants || [];
    if (!parts.length) return '';
    const anyRunning = parts.some(p => p.status === 'running');
    const isActivePhase = ACTIVE_PHASES.includes(c.phase);
    if (!anyRunning && !isActivePhase && c.phase !== 'done') return '';

    const modeTag = c.phase === 'planning'
      ? (c.protocol === 'leader' ? 'ANA BEYİN PLANLAMA' : 'BİREYSEL PLANLAMA · EŞZAMANLI')
      : c.phase === 'debate'
        ? `ORTAK TARTIŞMA · SIRALI (TUR ${c.round || 1})`
        : c.phase === 'synthesis'
          ? `ORTAK SENTEZ · PLAN v${(Number(c.planVersion) || 0) + 1}`
          : c.phase === 'approval'
            ? `SON ONAY · PLAN v${c.planVersion || 1}`
            : c.voteSummary?.summaryText?.toUpperCase() || 'OTURUM TAMAMLANDI';

    const cards = parts.map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const info = humanSpeechFor(p, c);
      const isRun = p.status === 'running';
      const pBase = participantDurationBase(p);
      const pSince = isRun && Number(p.startedAt) > 0 ? Number(p.startedAt) : 0;
      const voteEntry = c.voteSummary?.byParticipant?.[p.id];
      const badgeText = isRun
        ? info.kindLabel
        : (voteEntry && VERDICTS[voteEntry.verdict] ? VERDICTS[voteEntry.verdict][0] : info.kindLabel);
      const badgeCls = isRun ? 'is-live' : (voteEntry && VERDICTS[voteEntry.verdict] ? VERDICTS[voteEntry.verdict][1] : '');
      return `<button type="button" class="cn-dock-card${isRun ? ' is-running' : ''}${ui.focusedId === p.id ? ' is-focused' : ''}" data-cn="focusAgent" data-id="${esc(p.id)}" style="--eng-c:${col}">
        <div class="cn-dock-top">
          <span class="cn-dock-who">
            <i class="cn-dock-dot"></i>
            <strong>${esc(p.name)}</strong>
            <span class="cn-dock-tag mono ${badgeCls}">${esc(badgeText)}</span>
          </span>
          <span class="cn-dock-right">
            ${timerSpan(pBase, pSince, { clock: true, cls: 'cn-dock-dur' })}
            ${isRun ? '<span class="cn-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : ''}
          </span>
        </div>
        <p class="cn-dock-speech">${esc(info.speech)}</p>
        ${info.cmd ? `<div class="cn-dock-cmd mono" title="${esc(info.cmd)}">${icon('terminal')}<span>${esc(info.cmd)}</span></div>` : ''}
      </button>`;
    }).join('');

    return `<div class="cn-dock-shell" data-cols="${Math.min(4, Math.max(2, parts.length))}">
      <div class="cn-dock-mode mono"><span>${esc(modeTag)}</span></div>
      <div class="cn-dock-grid">${cards}</div>
    </div>`;
  }

  // Sonuç & Oy Özeti Kartı (Tartışma bittiğini, kimin ne oy verdiğini kristal netliğinde gösterir)
  function outcomeBannerHtml(c, stats) {
    if (!c || c.phase !== 'done') return '';
    const parts = c.participants || [];
    const vs = stats.voteSummary;
    const badge = stats.badge || OUTCOME_BADGES.legacy;
    const mod = parts.find(p => p.id === c.moderator);
    const chips = parts.map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const v = vs?.byParticipant?.[p.id];
      let lbl = p.id === c.moderator ? (c.protocol === 'leader' ? 'Ana Beyin' : 'Moderatör') : 'İnceleyici';
      let cls = 'is-mod';
      if (v && VERDICTS[v.verdict]) {
        lbl = VERDICTS[v.verdict][0];
        cls = VERDICTS[v.verdict][1];
      } else if (p.status === 'failed') {
        lbl = 'Hata verdi';
        cls = 'is-failed';
      }
      return `<span class="cn-vote-chip ${cls}" style="--eng-c:${col}"><i></i><b>${esc(p.name)}</b><em>${esc(lbl)}</em></span>`;
    }).join('');

    return `<section class="cn-outcome-card ${badge[1]}">
      <div class="cn-outcome-top">
        <div class="cn-outcome-title">
          <span class="cn-verdict ${badge[1]}">${esc(badge[0])}</span>
          <strong>${c.finalVersion ? `Plan v${c.finalVersion} tamamlandı` : 'Konsey tamamlandı'}</strong>
          <span class="cn-outcome-sub">${esc(stats.statusHeadline)} · Toplam süre: ${durationText(stats.durBase)}</span>
        </div>
        <div class="cn-outcome-actions">
          <button type="button" class="mini" data-cn="feedTab" data-tab="compare">${icon('git-compare')}<span>Birleşim Detayları</span></button>
          ${c.finalPlan ? `<button type="button" class="primary mini" data-cn="feedTab" data-tab="consensus">${icon('file-check-2')}<span>Nihai Planı Gör</span></button>` : ''}
        </div>
      </div>
      <div class="cn-vote-chips">${chips}${mod ? `<span class="cn-outcome-meta mono">${c.round || 0} tur · ${stats.totalTokens ? fmtTokens(stats.totalTokens) + ' token' : ''}</span>` : ''}</div>
    </section>`;
  }

  // Görsel 4 — Karşılıklı Ortak Tartışma Sohbeti (WhatsApp/Slack benzeri sol-sağ mesajlaşma balonu)
  function debateChatHtml(s, c) {
    if (!c) return '';
    const running = isMainRunning(s, c.id);
    const stats = computeStats(c, running);
    const parts = c.participants || [];
    if (!c.topic && !(c.messages || []).length) {
      return `<div class="cn-welcome">
        <div class="cn-welcome-eyebrow mono">TOPLANTI ODASI HAZIR · ${parts.length} MOTOR MASADA</div>
        <h3>Büyük fikrini veya sistem gereksinimlerini masaya koy</h3>
        <p>Motorlar önce projeyi salt okunur tarayıp bağımsız planlarını çıkaracak, ardından burada karşılıklı mesajlaşıyor gibi konuşup gerçek uzlaşmaya varacak.</p>
        <div class="cn-starters">
          ${SAMPLE_PROMPTS.map(sp => `<button type="button" class="cn-starter-btn" data-cn="fillStarter" data-starter="${esc(sp.id)}">${icon('sparkles')}<span>${esc(sp.label)}</span></button>`).join('')}
        </div>
      </div>`;
    }

    // Motorları sol/sağ taraflara yerleştir: Moderatör/1. motor sola, 2. motor sağa, 3. sola, 4. sağa
    const sideOf = pid => {
      const idx = parts.findIndex(p => p.id === pid);
      return idx % 2 === 1 ? 'right' : 'left';
    };

    const topicBanner = c.topic ? `<div class="cn-chat-topic">
      <div class="cn-chat-topic-head">
        <span>${icon('compass')}<strong>Konsey Gündemi</strong></span>
        <span class="cn-badge mono">${c.protocol === 'leader' ? 'Ana Beyin Lider' : 'Paralel + Sıralı Sentez'} · ${c.roundMode === 'auto' ? 'Otonom Tur' : `Maks ${c.maxRounds} Tur`}</span>
      </div>
      <div class="cn-chat-topic-body">${formatRichReport(c.topic)}</div>
    </div>` : '';

    const items = [];
    let lastStageKey = '';
    for (const m of c.messages || []) {
      if (m.kind === 'system') {
        items.push(`<div class="cn-chat-divider"><span>${esc(m.text)}</span><time class="mono">${esc(stamp(m.time))}</time></div>`);
        continue;
      }
      const stageKey = `${m.kind}:${m.round || 0}`;
      if (stageKey !== lastStageKey && m.kind !== 'user') {
        lastStageKey = stageKey;
        const stageLabel = m.kind === 'plan'
          ? (c.protocol === 'leader' ? 'Ana Beyin İlk Planı (v1)' : 'Bireysel Bağımsız Planlar')
          : m.kind === 'review'
            ? `Ortak Tartışma · ${m.round}. Tur`
            : m.kind === 'final'
              ? `Ortak Nihai Plan Sentezi${m.planVersion ? ` (v${m.planVersion})` : ''}`
              : `Son Onay Oylaması${m.planVersion ? ` (v${m.planVersion})` : ''}`;
        items.push(`<div class="cn-chat-stage mono"><i></i><span>${esc(stageLabel)}</span><i></i></div>`);
      }

      if (m.kind === 'user') {
        items.push(`<div class="cn-chat-row is-user">
          <div class="cn-chat-bubble is-user">
            <header><strong>Sen (Yönlendirme)</strong><time class="mono">${esc(stamp(m.time))}</time></header>
            <div class="cn-msg-body">${formatRichReport(m.text)}</div>
          </div>
        </div>`);
        continue;
      }

      const who = parts.find(p => p.id === m.by);
      const col = who ? (ENGINE_META[who.engine]?.color || '#d3ed94') : '#d3ed94';
      const side = sideOf(m.by);
      const verdict = m.verdict && VERDICTS[m.verdict] ? VERDICTS[m.verdict] : null;
      const isLongPlan = m.kind === 'plan' || m.kind === 'final';
      const dur = m.durationMs ? `<span class="cn-chat-dur mono">${durationText(m.durationMs)}</span>` : '';
      const verTag = m.planVersion ? `<span class="cn-badge mono">v${m.planVersion}</span>` : '';
      const clarifyTag = m.isClarify ? `<span class="cn-badge mono">Karar netleştirme</span>` : '';

      items.push(`<div class="cn-chat-row is-${side}">
        <button type="button" class="cn-chat-avatar" data-cn="focusAgent" data-id="${esc(m.by)}" style="--eng-c:${col}" title="${esc(who?.name || 'Motor')} · Özel zihni aç">
          ${who ? mark(who.engine) : icon('bot')}
        </button>
        <article class="cn-chat-bubble is-${side} is-${esc(m.kind)}" style="--eng-c:${col}">
          <header>
            <button type="button" class="cn-chat-author" data-cn="focusAgent" data-id="${esc(m.by)}">${esc(who?.name || 'Motor')}</button>
            <span class="cn-badge mono">${esc(KINDS[m.kind] || m.kind)}${m.round ? ' · T' + m.round : ''}</span>
            ${verTag}${clarifyTag}
            ${verdict ? `<span class="cn-verdict ${verdict[1]}">${esc(verdict[0])}</span>` : ''}
            ${dur}
            <time class="mono">${esc(stamp(m.time))}</time>
          </header>
          <div class="cn-msg-body${isLongPlan ? ' is-plan-body' : ''}">${formatRichReport(m.text)}</div>
        </article>
      </div>`);
    }

    // Canlı yazan/konuşan motorların sohbet balonları (kelime kelime canlı akış + altta terminal izi)
    const liveBubbles = parts.filter(p => p.status === 'running').map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const side = sideOf(p.id);
      const info = humanSpeechFor(p, c);
      const pBase = participantDurationBase(p);
      const pSince = Number(p.startedAt) > 0 ? Number(p.startedAt) : Date.now();
      const recentSteps = (p.steps || []).filter(st => st.type === 'tool').slice(-6);
      return `<div class="cn-chat-row is-${side} is-live-row">
        <button type="button" class="cn-chat-avatar is-live" data-cn="focusAgent" data-id="${esc(p.id)}" style="--eng-c:${col}">
          ${mark(p.engine)}
        </button>
        <div class="cn-chat-bubble is-${side} is-live-bubble" style="--eng-c:${col}">
          <header>
            <button type="button" class="cn-chat-author" data-cn="focusAgent" data-id="${esc(p.id)}">${esc(p.name)}</button>
            <span class="cn-badge mono is-live">${esc(info.kindLabel)}</span>
            ${timerSpan(pBase, pSince, { clock: true, cls: 'cn-chat-dur' })}
            <span class="cn-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          </header>
          <div class="cn-live-speech-body">${esc(info.speech)}</div>
          ${info.cmd ? `<div class="cn-live-cmd-line mono">${icon('terminal')}<span>${esc(info.cmd)}</span></div>` : ''}
          ${recentSteps.length > 1 ? `<details class="cn-chat-trace">
            <summary class="mono">İnceleme izi (${recentSteps.length} adım)</summary>
            <div class="cn-chat-trace-list">${recentSteps.map(st => `<div class="mono"><span>${esc(st.human || st.detail || st.title)}</span></div>`).join('')}</div>
          </details>` : ''}
        </div>
      </div>`;
    }).join('');

    const outcomeCard = outcomeBannerHtml(c, stats);
    const errBanner = c.error && !running
      ? `<div class="cn-warn-banner">${icon('triangle-alert')}<span>${esc(c.error)}</span></div>` : '';

    return `<div class="cn-chat-thread">${topicBanner}${items.join('')}${liveBubbles}${outcomeCard}${errBanner}</div>`;
  }

  function sharedFeedHtml(s, c) {
    if (!c) return '';
    const running = isMainRunning(s, c.id);
    const stats = computeStats(c, running);
    if (!c.topic && !(c.messages || []).length) {
      return debateChatHtml(s, c);
    }

    const topicCard = c.topic ? `<article class="cn-msg is-topic">
      <header>
        <span class="cn-msg-who">${icon('compass')}<strong>Konsey Gündemi (Sen)</strong></span>
        <span class="cn-badge mono">${c.protocol === 'leader' ? 'LİDER PROTOKOLÜ' : 'PARALEL SENTEZ'}</span>
        <time class="mono">${esc(stamp(c.created))}</time>
      </header>
      <div class="cn-msg-body">${formatRichReport(c.topic)}</div>
    </article>` : '';

    const msgCards = (c.messages || []).map(m => {
      const who = (c.participants || []).find(p => p.id === m.by);
      const color = who ? (ENGINE_META[who.engine]?.color || '#d3ed94') : '#d3ed94';
      if (m.kind === 'system') {
        return `<div class="cn-sys-line">${icon('layers')}<span>${esc(m.text)}</span><time class="mono">${esc(stamp(m.time))}</time></div>`;
      }
      const verdict = VERDICTS[m.verdict];
      const verdictPill = verdict && (m.kind === 'review' || m.kind === 'approval')
        ? `<span class="cn-verdict ${verdict[1]}">${esc(verdict[0])}</span>` : '';
      const authorHtml = who
        ? `<button type="button" class="cn-msg-author-btn" data-cn="focusAgent" data-id="${esc(who.id)}" title="Özel zihin çekmecesini aç">${mark(who.engine)}<strong>${esc(who.name)}</strong></button>`
        : `<span class="cn-msg-who">${icon('message-square')}<strong>Sen (Ek Yönlendirme)</strong></span>`;
      const dur = m.durationMs ? `<span class="cn-msg-dur mono">${durationText(m.durationMs)}</span>` : '';
      return `<article class="cn-msg is-${esc(m.kind)}" style="--msg-c:${color}">
        <header>
          ${authorHtml}
          <span class="cn-badge mono">${esc(KINDS[m.kind] || m.kind)}${m.round ? ' · Tur ' + m.round : ''}${m.planVersion ? ' · v' + m.planVersion : ''}</span>
          ${verdictPill}
          ${dur}
          <time class="mono">${esc(stamp(m.time))}</time>
        </header>
        <div class="cn-msg-body">${formatRichReport(m.text)}</div>
      </article>`;
    }).join('');

    const liveCards = (c.participants || []).filter(p => p.status === 'running').map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const info = humanSpeechFor(p, c);
      const pBase = participantDurationBase(p);
      const pSince = Number(p.startedAt) > 0 ? Number(p.startedAt) : Date.now();
      return `<div class="cn-live-card" data-cn="focusAgent" data-id="${esc(p.id)}" style="--msg-c:${col}">
        ${mark(p.engine)}
        <div class="cn-live-copy">
          <div class="cn-live-top"><strong>${esc(p.name)}</strong><span class="cn-badge mono">${esc(info.kindLabel)}</span>${timerSpan(pBase, pSince, { clock: true, cls: 'cn-msg-dur' })}</div>
          <p class="cn-live-human">${esc(info.speech)}</p>
          ${info.cmd ? `<small class="mono">${esc(info.cmd)}</small>` : ''}
        </div>
        <span class="cn-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      </div>`;
    }).join('');

    const errBanner = c.error && !running
      ? `<div class="cn-warn-banner">${icon('triangle-alert')}<span>${esc(c.error)}</span></div>` : '';

    return `<div class="cn-thread">${topicCard}${msgCards}${liveCards}${outcomeBannerHtml(c, stats)}${errBanner}</div>`;
  }

  // Plan Birleşimi, Sürüm Evrimi ve Kaynak İzlenebilirliği Matrisi
  function compareMatrixHtml(c) {
    if (!c) return '';
    const parts = c.participants || [];
    const latestPlanBy = new Map();
    const reviewsBy = new Map();
    for (const m of c.messages || []) {
      if (m.kind === 'plan' && m.by) latestPlanBy.set(m.by, m);
      if ((m.kind === 'review' || m.kind === 'approval') && m.by) {
        if (!reviewsBy.has(m.by)) reviewsBy.set(m.by, []);
        reviewsBy.get(m.by).push(m);
      }
    }

    const snapshots = Array.isArray(c.planSnapshots) ? c.planSnapshots : [];
    const activePlanText = c.finalPlan || c.draftPlan || '';
    const mergeSection = extractSection(activePlanText, /birleştirme|kaynak izlenebilir|revizyon özeti|kapsam ve kararlar/i);
    const diffSummary = computePlanDiffSummary(
      c.previousPlan || (snapshots.length >= 2 ? snapshots[snapshots.length - 2].text : (c.protocol === 'leader' ? latestPlanBy.get(c.moderator)?.text : '')),
      activePlanText
    );

    if (!latestPlanBy.size && !snapshots.length && !activePlanText) {
      return empty('Karşılaştırma ve birleşim verisi henüz yok', 'Motorlar ilk planlarını tamamladığında bireysel planlar, sürüm evrimi ve hangi maddenin hangi motordan eklendiği burada görünecek.', 'git-compare');
    }

    // 1. Sürüm Evrimi & Kaynak İzlenebilirliği Özeti
    const versionCards = snapshots.length ? `<div class="cn-ev-timeline">
      ${snapshots.map(snap => {
        const vote = c.votes?.[`v${snap.version}`];
        const vBadge = vote ? (OUTCOME_BADGES[vote.outcome] || OUTCOME_BADGES.legacy) : null;
        const isFinal = c.finalVersion === snap.version && Boolean(c.finalPlan);
        return `<div class="cn-ev-node${isFinal ? ' is-final' : ''}">
          <div class="cn-ev-head">
            <span class="cn-badge mono">Plan v${snap.version}${isFinal ? ' · NİHAİ' : ' · TASLAK'}</span>
            <strong>${esc(snap.byName || 'Konsey')}</strong>
            ${vBadge ? `<span class="cn-verdict ${vBadge[1]}">${esc(vBadge[0])}</span>` : ''}
            <time class="mono">${esc(stamp(snap.at))}</time>
          </div>
          ${snap.summary ? `<p>${esc(snap.summary)}</p>` : ''}
          ${vote ? `<div class="cn-ev-votes mono">${esc(vote.summaryText)}</div>` : ''}
        </div>`;
      }).join('')}
    </div>` : '';

    // 2. Motor Bazlı Katkı / İtiraz / Kabul Özeti (Mod 1 & Mod 2 için)
    const contribCards = parts.map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const revs = reviewsBy.get(p.id) || [];
      const lastRev = revs.at(-1);
      const planMsg = latestPlanBy.get(p.id);
      const planHeadings = planMsg ? extractHeadingsAndBullets(planMsg.text).headings.slice(0, 4) : [];
      const revBullets = lastRev ? extractHeadingsAndBullets(lastRev.text).bullets.slice(0, 3) : [];
      const finalVote = c.voteSummary?.byParticipant?.[p.id];
      const vBadge = finalVote && VERDICTS[finalVote.verdict]
        ? VERDICTS[finalVote.verdict]
        : (lastRev?.verdict && VERDICTS[lastRev.verdict] ? VERDICTS[lastRev.verdict] : null);
      return `<div class="cn-contrib-card" style="--eng-c:${col}">
        <div class="cn-contrib-top">
          <span class="cn-contrib-who">${mark(p.engine)}<strong>${esc(p.name)}</strong>${p.id === c.moderator ? `<em class="mono">${c.protocol === 'leader' ? 'LİDER' : 'MOD'}</em>` : ''}</span>
          ${vBadge ? `<span class="cn-verdict ${vBadge[1]}">${esc(vBadge[0])}</span>` : `<span class="cn-badge mono">${esc(PARTICIPANT_STATUS[p.status] || p.status)}</span>`}
        </div>
        <div class="cn-contrib-meta mono">
          <span>${p.turns || 0} tur</span>
          <span>${durationText(participantElapsedMs(p))}</span>
          <span>${p.tokens ? fmtTokens(p.tokens) + ' tok' : '0 tok'}</span>
        </div>
        ${planHeadings.length ? `<div class="cn-contrib-sec"><small>Öne çıkan plan başlıkları</small><div class="cn-chip-row">${planHeadings.map(h => `<span>${esc(h)}</span>`).join('')}</div></div>` : ''}
        ${revBullets.length ? `<div class="cn-contrib-sec"><small>Tartışmada getirdiği kritik maddeler</small><ul>${revBullets.map(b => `<li>${esc(b.slice(0, 140))}</li>`).join('')}</ul></div>` : ''}
      </div>`;
    }).join('');

    const diffHtml = diffSummary && (diffSummary.addedHeadings.length || diffSummary.addedBullets.length) ? `<section class="cn-merge-box">
      <header>
        <strong>${icon('git-merge')}<span>Son Revizyonda Eklenen & Güncellenen Maddeler</span></strong>
        <span class="cn-badge mono">${c.protocol === 'leader' ? 'Ana Beyin Birleşimi' : 'Paralel Sentez Farkı'}</span>
      </header>
      ${diffSummary.addedHeadings.length ? `<div class="cn-chip-row">${diffSummary.addedHeadings.map(h => `<span class="is-add">+ ${esc(h)}</span>`).join('')}</div>` : ''}
      ${diffSummary.addedBullets.length ? `<ul class="cn-diff-list">${diffSummary.addedBullets.map(b => `<li><b>+</b><span>${esc(b)}</span></li>`).join('')}</ul>` : ''}
    </section>` : '';

    const mergeNotesHtml = mergeSection ? `<section class="cn-merge-box is-highlight">
      <header>
        <strong>${icon('sparkles')}<span>Plan Birleştirme ve Karar İzlenebilirliği (Nihai Plandan)</span></strong>
        <span class="cn-badge mono">${c.finalVersion ? `v${c.finalVersion}` : 'Güncel'}</span>
      </header>
      <div class="cn-msg-body">${formatRichReport(mergeSection)}</div>
    </section>` : '';

    const planGrid = latestPlanBy.size ? `<div class="cn-compare-sec-title mono">BİREYSEL MOTOR PLANLARI (YAN YANA)</div>
      <div class="cn-compare-grid">${parts.map(p => {
        const plan = latestPlanBy.get(p.id);
        const rev = (reviewsBy.get(p.id) || []).at(-1);
        const col = ENGINE_META[p.engine]?.color || '#d3ed94';
        const verdict = rev?.verdict ? VERDICTS[rev.verdict] : null;
        return `<article class="cn-compare-card" style="--eng-c:${col}">
          <header>
            <div class="cn-compare-who">
              ${mark(p.engine)}
              <div>
                <strong>${esc(p.name)}</strong>
                <small class="mono">${esc(p.model || 'Varsayılan')}${p.effort ? ' · ' + esc(p.effort) : ''} · ${durationText(participantElapsedMs(p))}</small>
              </div>
            </div>
            ${verdict ? `<span class="cn-verdict ${verdict[1]}">${esc(verdict[0])}</span>` : `<span class="cn-badge mono">${esc(PARTICIPANT_STATUS[p.status] || p.status)}</span>`}
          </header>
          <div class="cn-compare-body">
            ${plan ? formatRichReport(plan.text) : `<p class="muted">${c.protocol === 'leader' && p.id !== c.moderator ? 'Ana Beyin protokolünde bu motor inceleyici olarak görev aldı; görüşleri üstteki katkı kartında ve sohbette.' : 'Plan henüz hazırlanmadı.'}</p>`}
          </div>
          <footer>
            <span class="mono">${p.tokens ? fmtTokens(p.tokens) + ' token' : '—'}</span>
            <button type="button" class="mini" data-cn="focusAgent" data-id="${esc(p.id)}">${icon('eye')}<span>Özel Zihni Aç</span></button>
          </footer>
        </article>`;
      }).join('')}</div>` : '';

    return `<div class="cn-compare-wrap">
      ${versionCards ? `<div class="cn-compare-sec-title mono">PLAN SÜRÜM EVRİMİ</div>${versionCards}` : ''}
      ${mergeNotesHtml}
      ${diffHtml}
      <div class="cn-compare-sec-title mono">MOTOR KATKILARI VE OY DURUMU</div>
      <div class="cn-contrib-grid">${contribCards}</div>
      ${planGrid}
    </div>`;
  }

  function transferToolbarHtml(s, c) {
    const finalVer = Number(c.finalVersion) || Number(c.planVersion) || 1;
    const boardVer = Number(c.boardPlanVersion) || 0;
    const isBoardStale = Boolean(c.boardTaskId && boardVer > 0 && finalVer > boardVer);
    const mdPathBar = c.markdownPath ? `<div class="cn-md-bar">
      <span class="cn-md-path">${icon('file-text')}<code title="${esc(c.markdownPath)}">${esc(c.markdownPath)}</code></span>
      <span class="cn-md-btns">
        <button type="button" class="mini" data-cn="revealMd">${icon('folder-open')}<span>Klasörde aç</span></button>
        <button type="button" class="mini" data-cn="copyMdPath">${icon('copy')}<span>Yolu kopyala</span></button>
      </span>
    </div>` : '';

    const boardBtnLabel = isBoardStale
      ? `Kartı v${finalVer} ile güncelle`
      : c.boardTaskId
        ? `Görev panosunda (v${boardVer || finalVer})`
        : 'Görev panosuna gönder';

    return `${mdPathBar}
    <div class="cn-transfer-shell" role="toolbar" aria-label="Nihai plan aktarım araçları">
      <div class="cn-transfer-strip">
        <button type="button" class="cn-xfer-btn" data-cn="copyPlan">${icon('copy')}<span>Kopyala</span></button>
        <button type="button" class="cn-xfer-btn${c.markdownPath ? ' is-saved' : ''}" data-cn="saveMd">${icon('file-down')}<span>${c.markdownPath ? 'Markdown güncelle' : 'Markdown kaydet'}</span></button>
        <button type="button" class="cn-xfer-btn is-ag${ui.transferDrawer === 'antigravity' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="antigravity">${icon('orbit')}<span>Antigravity’ye gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'warp' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="warp">${icon('terminal')}<span>Warp’a gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'katmanTerm' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="katmanTerm">${icon('square-terminal')}<span>Katman Terminal’e gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'claude' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="claude">${icon('sparkles')}<span>Claude Desktop’a gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'codex' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="codex">${icon('cpu')}<span>Codex’e gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'team' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="team">${icon('users')}<span>Agent takımına gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'agent' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="agent">${icon('bot')}<span>Ajana gönder</span></button>
        <button type="button" class="cn-xfer-btn is-chat-hi${ui.transferDrawer === 'normal' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="normal">${icon('message-square')}<span>Planı sohbette uygula</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'project' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="project">${icon('folder-output')}<span>Başka projeye gönder</span></button>
        <button type="button" class="cn-xfer-btn is-lime" data-cn="toBoard" ${c.boardTaskId && !isBoardStale ? 'disabled' : ''}>${icon('columns-3')}<span>${esc(boardBtnLabel)}</span></button>
        <button type="button" class="cn-xfer-btn${c.notebookId ? ' is-saved' : ''}" data-cn="toNotebook">${icon('notebook-pen')}<span>${c.notebookId ? 'Not defterinde' : 'Not defteri'}</span></button>
        <button type="button" class="cn-xfer-btn${c.memorySavedAt ? ' is-saved' : ''}" data-cn="toMemory">${icon('brain')}<span>${c.memorySavedAt ? 'Hafızada' : 'Hafızaya kaydet'}</span></button>
      </div>
    </div>
    ${transferDrawerHtml(s, c)}`;
  }

  function transferDrawerHtml(s, c) {
    const kind = ui.transferDrawer;
    if (!kind) return '';
    if (kind === 'normal' || kind === 'agent' || kind === 'team') {
      const dests = openChatDestinations(s).filter(d => d.kind === kind);
      const headingMap = { normal: 'Normal CLI Sohbetine Gönder', agent: 'Bireysel Ajana Gönder', team: 'Agent Takımına Gönder' };
      const rows = dests.slice(0, 12).map(d => {
        const info = describeDestination(d, registry);
        return `<button type="button" class="cn-xfer-row" data-cn="sendPlanToOpen" data-key="${esc(d.key)}">
          <span class="cn-xfer-row-l"><strong>${esc(info.label)}</strong><small>${esc(info.sub)}</small></span>
          <span class="cn-badge mono">${esc(info.kindLabel)}</span>
          ${icon('send')}
        </button>`;
      }).join('');
      const teams = s?.teams || [];
      const agents = (s?.agents || []).filter(a => a.enabled);
      const installed = installedEngines(s);
      const quickNew = kind === 'team'
        ? teams.map(t => `<button type="button" class="mini" data-cn="sendPlanToNew" data-kind="team" data-target="${esc(t.id)}">${icon('users')}<span>Yeni · ${esc(t.name)}</span></button>`).join('')
        : kind === 'agent'
          ? agents.slice(0, 8).map(a => `<button type="button" class="mini" data-cn="sendPlanToNew" data-kind="agent" data-target="${esc(a.id)}">${icon('bot')}<span>Yeni · ${esc(a.name)}</span></button>`).join('')
          : installed.map(e => `<button type="button" class="mini" data-cn="sendPlanToNew" data-kind="normal" data-engine="${esc(e)}">${icon('terminal')}<span>Yeni · ${esc(engineName(e))}</span></button>`).join('');
      return `<div class="cn-xfer-drawer">
        <div class="cn-xfer-head"><strong>${headingMap[kind]}</strong><button type="button" class="icon-btn mini" data-cn="toggleTransfer" data-target="">${icon('x')}</button></div>
        <label class="check-row"><input type="checkbox" data-cn-plan-draft><span>Sohbet kutusuna taslak olarak ekle</span></label>
        ${c.planDestination?.kind === kind ? '<button type="button" class="mini" data-cn="sendPlanToConfigured">Otonom ayardaki hedefte aç</button>' : ''}
        ${rows ? `<div class="cn-xfer-list">${rows}</div>` : '<small class="muted">Açık oturum yok; aşağıdan tek tıkla yeni oturum açıp gönderebilirsin.</small>'}
        ${quickNew ? `<div class="cn-xfer-quick">${quickNew}</div>` : '<small class="muted">Bu türde kayıtlı hedef bulunamadı.</small>'}
      </div>`;
    }
    if (kind === 'project') {
      const curNorm = String(s?.project || '').replace(/[\\/]+$/, '').toLowerCase();
      const others = (s?.projects || []).filter(p => p?.folder && String(p.folder).replace(/[\\/]+$/, '').toLowerCase() !== curNorm);
      return `<div class="cn-xfer-drawer">
        <div class="cn-xfer-head"><strong>Başka Projenin Görev Panosuna Gönder</strong><button type="button" class="icon-btn mini" data-cn="toggleTransfer" data-target="">${icon('x')}</button></div>
        ${others.length ? `<div class="cn-xfer-list">${others.map(p => `<button type="button" class="cn-xfer-row" data-cn="sendPlanToProject" data-pid="${esc(p.id || '')}" data-folder="${esc(p.folder)}">
          <span class="cn-xfer-row-l"><strong>${esc(p.name || p.folder.split(/[\\/]/).pop())}</strong><small class="mono">${esc(p.folder)}</small></span>
          <span class="cn-badge mono">Yapılacak</span>
          ${icon('folder-output')}
        </button>`).join('')}</div>` : '<small class="muted">Başka kayıtlı proje bulunamadı.</small>'}
      </div>`;
    }
    if (kind === 'katmanTerm') {
      const terms = (s?.terminals || []).filter(t => !t.closed);
      return `<div class="cn-xfer-drawer">
        <div class="cn-xfer-head"><strong>Katman Terminal Oturumuna Gönder</strong><button type="button" class="icon-btn mini" data-cn="toggleTransfer" data-target="">${icon('x')}</button></div>
        ${terms.length ? `<div class="cn-xfer-list">${terms.map(t => `<button type="button" class="cn-xfer-row" data-cn="sendPlanKatmanTerm" data-term="${esc(t.id)}">
          <span class="cn-xfer-row-l"><strong>${esc(t.label || t.engine || 'Terminal')}</strong><small class="mono">${esc(t.cwd || s.project || '')}</small></span>
          ${icon('send')}
        </button>`).join('')}</div>` : '<small class="muted">Açık Katman terminali yok. Önce Terminal sayfasından bir oturum açın.</small>'}
      </div>`;
    }
    if (kind === 'antigravity' || kind === 'warp') {
      const info = transferDataCache[kind];
      const title = kind === 'antigravity' ? 'Antigravity’ye Gönder' : 'Warp’a Gönder';
      const targets = info?.targets || [];
      return `<div class="cn-xfer-drawer">
        <div class="cn-xfer-head">
          <strong>${title}</strong>
          <div class="row">
            <button type="button" class="mini" data-cn="refreshExternal" data-target="${kind}">${icon('rotate-ccw')}<span>Yenile</span></button>
            <button type="button" class="icon-btn mini" data-cn="toggleTransfer" data-target="">${icon('x')}</button>
          </div>
        </div>
        ${!info ? '<small class="muted">Açık pencereler taranıyor...</small>' : targets.length
          ? `<div class="cn-xfer-list">${targets.map(w => `<button type="button" class="cn-xfer-row" data-cn="sendPlanExternal" data-app="${kind}" data-wid="${esc(w.id)}">
              <span class="cn-xfer-row-l"><strong>${esc(w.title || w.windowLabel || 'Pencere')}</strong><small class="mono">${esc(w.windowLabel || '')}${w.matchesProject ? ' · Bu proje' : ''}</small></span>
              ${icon('send')}
            </button>`).join('')}</div>`
          : `<div class="row"><small class="muted">${esc(info.message || 'Açık pencere bulunamadı.')}</small><button type="button" class="primary mini" data-cn="sendPlanExternal" data-app="${kind}" data-wid="">${icon('send')}<span>Yine de Gönder</span></button></div>`}
      </div>`;
    }
    if (kind === 'claude' || kind === 'codex') {
      const label = kind === 'claude' ? 'Claude Desktop' : 'Codex Uygulaması';
      return `<div class="cn-xfer-drawer">
        <div class="cn-xfer-head"><strong>${label} ile Paylaş</strong><button type="button" class="icon-btn mini" data-cn="toggleTransfer" data-target="">${icon('x')}</button></div>
        <div class="row">
          <small class="muted">Nihai plan panoya alınır ve ${label} penceresine yapıştırılır.</small>
          <button type="button" class="primary mini" data-cn="sendPlanDesktop" data-app="${kind}">${icon('send')}<span>${label}’a Gönder</span></button>
        </div>
      </div>`;
    }
    return '';
  }

  function consensusTabHtml(s, c) {
    if (!c) return '';
    const stats = computeStats(c, isMainRunning(s, c.id));
    const hasFinal = Boolean(c.finalPlan);
    const hasDraftOnly = !hasFinal && Boolean(c.draftPlan);
    const hasNewerDraft = Boolean(hasFinal && c.draftPlan && (Number(c.draftVersion) || 0) > (Number(c.finalVersion) || 0));

    if (!hasFinal && !hasDraftOnly) {
      return empty('Nihai plan henüz oluşmadı', 'Motorlar tartışmayı tamamlayıp onay aşamasından geçtiğinde sürümlü Nihai Büyük Plan ve aktarım araçları burada açılacak.', 'gavel');
    }

    if (hasDraftOnly) {
      return `<div class="cn-plan-wrap">
        <div class="cn-warn-banner">${icon('clock')}<span><strong>Onay Bekleyen Taslak (v${c.draftVersion || c.planVersion || 1}):</strong> Bu taslak henüz diğer motorların onay aşamasından geçmedi. Panoya veya hafızaya aktarım, onay tamamlanınca açılacak.</span></div>
        <div class="cn-plan-body">${formatRichReport(c.draftPlan)}</div>
      </div>`;
    }

    const badge = stats.badge || OUTCOME_BADGES.legacy;
    const vs = stats.voteSummary;
    const voteRow = (c.participants || []).map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const v = vs?.byParticipant?.[p.id];
      const lbl = v && VERDICTS[v.verdict] ? VERDICTS[v.verdict][0] : (p.id === c.moderator ? (c.protocol === 'leader' ? 'Ana Beyin' : 'Moderatör') : 'Oy kaydı yok');
      const cls = v && VERDICTS[v.verdict] ? VERDICTS[v.verdict][1] : 'is-mod';
      return `<span class="cn-vote-chip ${cls}" style="--eng-c:${col}"><i></i><b>${esc(p.name)}</b><em>${esc(lbl)}</em></span>`;
    }).join('');

    return `<div class="cn-plan-wrap">
      ${hasNewerDraft ? `<div class="cn-warn-banner">${icon('sparkles')}<span>Üzerinde çalışılan yeni bir taslak (v${c.draftVersion}) mevcut. Aşağıda son tamamlanmış onaylı sürüm (v${c.finalVersion}) gösteriliyor.</span></div>` : ''}
      <div class="cn-plan-head">
        <div>
          <div class="cn-plan-badges">
            <span class="cn-verdict ${badge[1]}">${esc(badge[0])}</span>
            <span class="cn-badge mono">Plan v${c.finalVersion || c.planVersion || 1}</span>
            <span class="mono muted">${esc(stats.statusHeadline)}</span>
            ${c.finalAt ? `<span class="mono muted">· ${esc(stamp(c.finalAt))}</span>` : ''}
          </div>
          <h3>${esc(c.title)}</h3>
        </div>
        <button type="button" class="mini" data-cn="openModal">${icon('eye')}<span>Tam Ekran Aç</span></button>
      </div>
      <div class="cn-vote-chips">${voteRow}</div>
      ${transferToolbarHtml(s, c)}
      <div class="cn-plan-body">${formatRichReport(c.finalPlan)}</div>
    </div>`;
  }

  function privateDrawerHtml(c, p) {
    if (!c || !p) return { head: '', body: '' };
    const meta = ENGINE_META[p.engine] || ENGINE_META.claude;
    const info = humanSpeechFor(p, c);
    const pBase = participantDurationBase(p);
    const pSince = p.status === 'running' && Number(p.startedAt) > 0 ? Number(p.startedAt) : 0;
    const head = `<div class="cn-priv-who">
      <div class="cn-priv-ico" style="color:${meta.color};border-color:${meta.color}55;background:${meta.color}18">${meta.svg}</div>
      <div class="clip">
        <div class="cn-priv-name-row">
          <strong>${esc(p.name)}</strong>
          <span class="cn-badge mono">${esc(info.kindLabel)}</span>
          ${timerSpan(pBase, pSince, { clock: false, cls: 'cn-priv-dur' })}
        </div>
        <small class="mono">${esc(p.model || 'Varsayılan')}${p.effort ? ' · ' + esc(p.effort) : ''}${p.tokens ? ' · ' + fmtTokens(p.tokens) + ' tok' : ''}</small>
      </div>
    </div>
    <button type="button" class="mini" data-cn="exitFocus">${icon('chevron-left')}<span>Ortak Masaya Dön</span></button>`;

    const steps = (p.steps || []).slice(-30);
    const stepsHtml = steps.length ? `<details class="cn-priv-steps"${p.status === 'running' ? ' open' : ''}>
      <summary>${icon('activity')}<span>CLI İnceleme ve Düşünce Adımları</span><em class="mono">${steps.length}</em></summary>
      <div class="cn-priv-steps-list">${steps.map(st => `<div class="cn-priv-step">
        <span class="cn-priv-step-kind mono">${esc(st.kind || st.type || 'adım')}</span>
        <span class="cn-priv-step-txt">${esc(st.human || st.detail || st.title || '')}${st.human && st.detail ? `<code class="cn-priv-step-cmd">${esc(st.detail.slice(0, 140))}</code>` : ''}</span>
      </div>`).join('')}</div>
    </details>` : '';

    const ownMsgs = (c.messages || []).filter(m => m.by === p.id);
    const ownHtml = ownMsgs.map(m => `<article class="cn-priv-card is-${esc(m.kind)}">
      <header>
        <span class="cn-badge mono">${esc(KINDS[m.kind] || m.kind)}${m.round ? ' · Tur ' + m.round : ''}${m.planVersion ? ' · v' + m.planVersion : ''}</span>
        ${m.verdict && VERDICTS[m.verdict] ? `<span class="cn-verdict ${VERDICTS[m.verdict][1]}">${esc(VERDICTS[m.verdict][0])}</span>` : ''}
        ${m.durationMs ? `<span class="mono muted">${durationText(m.durationMs)}</span>` : ''}
        <time class="mono">${esc(stamp(m.time))}</time>
      </header>
      <div class="cn-msg-body">${formatRichReport(m.text)}</div>
    </article>`).join('');

    const privChats = c.privateChats?.[p.id] || [];
    const privHtml = privChats.map(pm => `<article class="cn-priv-card is-chat-${esc(pm.role)}">
      <header>
        <strong>${pm.role === 'user' ? 'Sen (Özel Soru)' : pm.role === 'error' ? 'Hata' : p.name + ' (Özel Yanıt)'}</strong>
        <time class="mono">${esc(stamp(pm.time))}</time>
      </header>
      <div class="cn-msg-body">${pm.role === 'user' ? esc(pm.text) : formatRichReport(pm.text)}</div>
    </article>`).join('');

    const liveNote = p.status === 'running'
      ? `<div class="cn-priv-live">
          <div class="cn-priv-live-top"><span class="cn-wave"><i></i><i></i><i></i><i></i></span><strong>${esc(info.speech)}</strong></div>
          ${info.cmd ? `<div class="cn-priv-live-cmd mono">${esc(info.cmd)}</div>` : ''}
        </div>` : '';

    const body = (stepsHtml || ownHtml || privHtml || liveNote)
      ? `${liveNote}${stepsHtml}${ownHtml}${privHtml}`
      : empty('Bireysel analiz bekleniyor', 'Bu motor düşünmeye başladığında proje inceleme adımları ve özel planı burada canlı akacak.', 'brain');

    return { head, body };
  }

  function rightStatusHtml(s, c) {
    if (!c) {
      ensureDraftDefaults(s);
      const sel = ui.draft.selected;
      return `<div class="cn-status-stack">
        <div class="cn-stat-card">
          <div class="cn-stat-head"><span>Konsey Hazırlığı</span><strong class="mono">${sel.length} / ${MAX_PARTICIPANTS}</strong></div>
          <div class="cn-progress"><i style="width:${Math.min(100, Math.round((sel.length / MIN_PARTICIPANTS) * 100))}%"></i></div>
          <small class="muted">En az 2 kurulu motor seçerek toplantı odasını oluşturabilirsin.</small>
        </div>
        <div class="cn-right-sec">
          <div class="cn-right-sec-title">SEÇİLİ MOTORLAR</div>
          ${sel.length ? sel.map(k => `<div class="cn-mini-eng">
            ${mark(k)}
            <div class="clip"><strong>${esc(engineName(k))}</strong><small class="mono">${esc(ui.draft.configs[k]?.model || 'Motor varsayılanı')} · ${esc(ui.draft.configs[k]?.effort || 'Varsayılan')}</small></div>
          </div>`).join('') : '<small class="muted">Henüz motor seçilmedi.</small>'}
        </div>
        <div class="cn-stat-card cn-proto-summary">
          <div class="cn-right-sec-title">PROTOKOL ÖZETİ</div>
          <div class="cn-kv"><span>Mod</span><strong>${ui.draft.protocol === 'leader' ? 'Ana Beyin + Danışma' : 'Paralel Sentez'}</strong></div>
          <div class="cn-kv"><span>Tur Politikası</span><strong class="is-ok mono">${ui.draft.rounds === 'auto' ? 'OTONOM (Motorlar)' : `MAKS ${ui.draft.rounds} TUR`}</strong></div>
          <div class="cn-kv"><span>Kod Yazımı</span><strong class="is-warn mono">KAPALI (Salt Okunur)</strong></div>
          <div class="cn-kv"><span>Tasarruf Hook’ları</span><strong class="mono">${ui.draft.hooks !== false ? 'AÇIK' : 'KAPALI'}</strong></div>
        </div>
      </div>`;
    }

    const running = isMainRunning(s, c.id);
    const stats = computeStats(c, running);
    const ctxOpts = { memory: true, decisions: true, deepInspect: true, hooks: true, ...(c.contextOptions || {}) };

    const engineCards = (c.participants || []).map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const models = modelsForEngine(s, p.engine);
      const effs = effortsFor(s, p.engine, p.model);
      const modelOpts = [`<option value="">Varsayılan</option>`, ...models.map(m => `<option value="${esc(m.id)}" ${m.id === p.model ? 'selected' : ''}>${esc(m.name || m.id)}</option>`)].join('');
      const effOpts = [`<option value="">Varsayılan</option>`, ...effs.map(e => `<option value="${esc(e)}" ${e === p.effort ? 'selected' : ''}>${esc(effortLabel(e))}</option>`)].join('');
      const isFocused = ui.focusedId === p.id;
      const locked = p.status === 'running';
      const info = humanSpeechFor(p, c);
      const pBase = participantDurationBase(p);
      const pSince = locked && Number(p.startedAt) > 0 ? Number(p.startedAt) : 0;
      const voteEntry = c.voteSummary?.byParticipant?.[p.id];
      const stBadge = locked
        ? `<span class="cn-seat-st is-live mono">${esc(info.kindLabel)}</span>`
        : voteEntry && VERDICTS[voteEntry.verdict]
          ? `<span class="cn-verdict ${VERDICTS[voteEntry.verdict][1]}">${esc(VERDICTS[voteEntry.verdict][0])}</span>`
          : `<span class="cn-seat-st mono">${esc(PARTICIPANT_STATUS[p.status] || p.status)}</span>`;

      return `<div class="cn-seat-cfg${isFocused ? ' is-focused' : ''}${locked ? ' is-running' : ''}" style="--eng-c:${col}">
        <div class="cn-seat-cfg-top">
          <button type="button" class="cn-seat-focus-btn" data-cn="focusAgent" data-id="${esc(p.id)}" title="3B sahnede odakla ve özel zihni aç">
            <i class="cn-seat-dot"></i>
            <strong>${esc(p.name)}</strong>
            ${p.id === c.moderator ? `<em class="mono">${c.protocol === 'leader' ? 'LİDER' : 'MOD'}</em>` : ''}
          </button>
          ${stBadge}
        </div>
        ${locked ? `<div class="cn-seat-live">${esc(info.speech)}</div>${info.cmd ? `<div class="cn-seat-cmd mono">${esc(info.cmd)}</div>` : ''}` : ''}
        <div class="cn-seat-cfg-grid">
          <select data-cn-live="model" data-pid="${esc(p.id)}" ${locked ? 'disabled' : ''} aria-label="Model">${modelOpts}</select>
          <select data-cn-live="effort" data-pid="${esc(p.id)}" ${locked ? 'disabled' : ''} aria-label="Efor">${effOpts}</select>
        </div>
        <div class="cn-seat-telemetry mono">
          <span>${p.turns || 0} tur</span>
          <span>${p.tokens ? fmtTokens(p.tokens) + ' tok' : '0 tok'}</span>
          ${timerSpan(pBase, pSince, { clock: false })}
        </div>
      </div>`;
    }).join('');

    const badge = stats.badge;
    const statusPillHtml = running
      ? `<span class="cn-verdict is-live">ÇALIŞIYOR</span>`
      : badge
        ? `<span class="cn-verdict ${badge[1]}">${esc(badge[0])}</span>`
        : `<span class="cn-badge mono">${esc(PHASES[c.phase] || c.phase)}</span>`;

    return `<div class="cn-status-stack">
      <div class="cn-stat-card">
        <div class="cn-stat-head">
          <span>Konsey Durumu</span>
          ${statusPillHtml}
        </div>
        <div class="cn-stat-headline">${esc(stats.statusHeadline)}</div>
        <div class="cn-stat-dur-row">
          <span>Toplam Çalışma Süresi</span>
          ${timerSpan(stats.durBase, stats.durSince, { clock: false, cls: 'is-lime' })}
        </div>
        <div class="cn-stat-tri">
          <div><strong class="mono">${stats.ideas}</strong><small>Görüş</small></div>
          <div><strong class="mono is-warn">${stats.objections}</strong><small>İtiraz</small></div>
          <div><strong class="mono is-ok">${stats.agreements}</strong><small>Onay</small></div>
        </div>
      </div>

      <div class="cn-right-sec">
        <div class="cn-right-sec-title">MASADAKİ MOTORLAR VE EFOR</div>
        <div class="cn-seat-cfg-list">${engineCards}</div>
      </div>

      <div class="cn-right-sec">
        <div class="cn-right-sec-title">ARAÇLAR VE KONSEY TALİMATI</div>
        <div class="cn-tools-quick-grid">
          <button type="button" class="cn-quick-ctrl" data-cn="openTools" title="MCP sunucuları, Beceriler, Eklentiler ve kota koruma ayarları">
            ${icon('wrench')}
            <span><b>CLI Araçları</b><small>${(c.participants || []).reduce((sum, p) => sum + countDisabledTools(s, p.engine, p.disabled), 0) ? (c.participants || []).reduce((sum, p) => sum + countDisabledTools(s, p.engine, p.disabled), 0) + ' kapalı filtre' : 'MCP · Beceri · Eklenti'}</small></span>
          </button>
          <button type="button" class="cn-quick-ctrl${c.instruction ? ' is-on' : ''}" data-cn="openInstruction" title="Bu konseye özel talimat ve uzlaşma kuralları">
            ${icon('scroll-text')}
            <span><b>Konsey Talimatı</b><small>${c.instruction ? esc(c.instruction.slice(0, 34)) + (c.instruction.length > 34 ? '…' : '') : 'Özel talimat ekle'}</small></span>
          </button>
        </div>
        ${(c.markdownPath || c.draftMarkdownPath) ? `<div class="cn-right-md-pill">
          ${icon('file-text')}
          <code title="${esc(c.markdownPath || c.draftMarkdownPath)}">${esc((c.markdownPath || c.draftMarkdownPath).split('/').pop())}</code>
          <button type="button" class="icon-btn mini" data-cn="revealMd" title="Klasörde göster">${icon('folder-open')}</button>
        </div>` : ''}
      </div>

      <div class="cn-right-sec">
        <div class="cn-right-sec-title">ENJEKTE EDİLEN BAĞLAM & HOOK</div>
        <label class="cn-ctx-check"><input type="checkbox" data-cn-opt="memory" ${ctxOpts.memory ? 'checked' : ''}><span>Proje Hafızası (MEMORY.md)</span></label>
        <label class="cn-ctx-check"><input type="checkbox" data-cn-opt="decisions" ${ctxOpts.decisions ? 'checked' : ''}><span>Mimari Kurallar ve Kararlar</span></label>
        <label class="cn-ctx-check"><input type="checkbox" data-cn-opt="deepInspect" ${ctxOpts.deepInspect ? 'checked' : ''}><span>Derin Kod Tabanı İncelemesi</span></label>
        <label class="cn-ctx-check" title="Kapatıldığında motorlar ham dosya/komut çıktılarını kırpmadan doğrudan okur"><input type="checkbox" data-cn-opt="hooks" ${ctxOpts.hooks ? 'checked' : ''}><span>Tasarruf hook’ları (rtk, context-mode)</span></label>
      </div>

      <div class="cn-stat-card cn-proto-summary">
        <div class="cn-right-sec-title">PROTOKOL ÖZETİ</div>
        <div class="cn-kv"><span>Mod</span><strong>${c.protocol === 'leader' ? 'Ana Beyin + Danışma' : 'Sıralı Sentez'}</strong></div>
        <div class="cn-kv"><span>Kod Yazımı</span><strong class="is-warn mono">KAPALI (Salt Okunur)</strong></div>
        <div class="cn-kv"><span>Tur / Sürüm</span><strong class="mono">${c.round || 0} / ${c.roundMode === 'auto' ? '∞' : c.maxRounds}${c.planVersion ? ` · v${c.planVersion}` : ''}${c.cycle > 1 ? ` · D${c.cycle}` : ''}</strong></div>
        <label class="cn-ctx-check is-compact"><input type="checkbox" data-cn-opt="gateAfterPlanning" ${c.gateAfterPlanning ? 'checked' : ''} ${running ? 'disabled' : ''}><span>İlk plan sonrası aşama kapısı</span></label>
      </div>
    </div>`;
  }

  function updatePromptBar(s, c) {
    if (!hostEl) return;
    const scopeEl = hostEl.querySelector('#cnComposerScope');
    const boxEl = hostEl.querySelector('#cnComposerBox');
    const running = c ? isMainRunning(s, c.id) : false;
    const hasTopic = Boolean(c?.topic);
    const shouldCompact = Boolean(hasTopic && !ui.composerExpanded && (running || c?.phase === 'done' || c?.phase === 'awaiting_debate'));
    if (boxEl) boxEl.classList.toggle('is-compact', shouldCompact);

    if (scopeEl && c) {
      const disabledCnt = (c.participants || []).reduce((sum, p) => sum + countDisabledTools(s, p.engine, p.disabled), 0);
      const protoLabel = c.protocol === 'leader' ? 'Ana Beyin Lider' : 'Bağımsız + Sıralı Sentez';
      const roundTag = c.roundMode === 'auto' ? 'Otonom Tur' : `Maks ${c.maxRounds} Tur`;
      const mdPath = c.markdownPath || c.draftMarkdownPath || '';
      const scopeSig = `${c.id}|${c.protocol}|${c.roundMode}|${c.maxRounds}|${c.planVersion || 0}|${disabledCnt}|${c.instruction ? 1 : 0}|${mdPath}`;
      if (lastSigs.scope !== scopeSig) {
        lastSigs.scope = scopeSig;
        scopeEl.innerHTML = `<div class="cn-scope-left">
          <span class="cn-scope-pill is-proto">${icon(c.protocol === 'leader' ? 'crown' : 'git-merge')}<span>${protoLabel}</span><em class="mono">${roundTag}</em>${c.planVersion ? `<em class="mono">v${c.planVersion}</em>` : ''}</span>
          ${mdPath ? `<button type="button" class="cn-scope-pill is-md" data-cn="revealMd" title="${esc(mdPath)}">${icon('file-text')}<span>${esc(mdPath.split('/').pop())}</span></button>` : ''}
        </div>
        <div class="cn-scope-right">
          <button type="button" class="cn-scope-btn${disabledCnt ? ' is-active' : ''}" data-cn="openTools" title="MCP sunucuları, Beceriler, Eklentiler ve kota koruma">${icon('wrench')}<span>Araçlar${disabledCnt ? ` · ${disabledCnt}` : ''}</span></button>
          <button type="button" class="cn-scope-btn${c.instruction ? ' is-active' : ''}" data-cn="openInstruction" title="Bu konsey oturumuna özel talimat">${icon('scroll-text')}<span>${c.instruction ? 'Talimat ✓' : 'Talimat'}</span></button>
        </div>`;
      }
    }
    const btn = hostEl.querySelector('#cnThinkBtn');
    const lbl = hostEl.querySelector('#cnThinkLabel');
    const inp = hostEl.querySelector('#cnPromptInput');
    if (!btn || !lbl || !inp) return;
    const attach = hostEl.querySelector('#cnAttachBtn');
    if (attach) attach.disabled = running || !c || (Boolean(c.topic) && ['stopped', 'failed'].includes(c.phase));
    hostEl.querySelector('#cnPromptBar').dataset.councilId = c?.id || '';
    renderAttachments(c, running);

    if (running) {
      btn.classList.remove('primary');
      btn.classList.add('danger');
      btn.dataset.cn = 'stop';
      lbl.textContent = 'Durdur';
      inp.disabled = true;
      inp.placeholder = 'Konsey şu an projeyi tarıyor, tartışıyor ve sentezliyor...';
    } else if (c?.phase === 'awaiting_debate') {
      btn.classList.add('primary');
      btn.classList.remove('danger');
      btn.dataset.cn = 'proceed';
      lbl.textContent = 'Ortak Tartışmaya Geç';
      inp.disabled = false;
      inp.placeholder = 'Tartışma öncesi ek yönlendirme yaz veya "Ortak Tartışmaya Geç"e bas...';
    } else if (c && ['done', 'stopped', 'failed'].includes(c.phase) && c.topic) {
      btn.classList.add('primary');
      btn.classList.remove('danger');
      btn.dataset.cn = c.phase === 'done' ? 'reopen' : 'resume';
      lbl.textContent = c.phase === 'done' ? 'Yeniden Tartış' : 'Kaldığı Yerden Sürdür';
      inp.disabled = false;
      inp.placeholder = c.phase === 'done'
        ? 'Ek yönlendirme veya itiraz yazıp yeni tartışma döngüsü aç...'
        : 'Kaldığı yerden devam etmek için bas veya ek yönlendirme yaz...';
    } else {
      btn.classList.add('primary');
      btn.classList.remove('danger');
      btn.dataset.cn = 'submitPrompt';
      lbl.textContent = 'Düşünmeye Başla';
      inp.disabled = false;
      if (c?.sourceTaskId && c.phase === 'draft' && !inp.value) inp.value = c.topic || '';
      inp.placeholder = 'Ne yapmak istediğini, hedeflerini, kısıtlarını ve vizyonunu detaylıca anlat... (Enter: başlat, Shift+Enter: yeni satır)';
    }
  }

  function applyDeckPreset(preset) {
    ui.deckPreset = preset;
    const roomEl = hostEl?.querySelector('#cnViewRoom');
    const deckEl = hostEl?.querySelector('#cnDeck');
    if (!roomEl || !deckEl) return;
    const totalH = roomEl.clientHeight || 760;
    if (preset === 'reading') ui.deckHeight = Math.max(420, Math.round(totalH * 0.78));
    else if (preset === 'stage') ui.deckHeight = Math.max(220, Math.round(totalH * 0.30));
    else ui.deckHeight = Math.max(360, Math.round(totalH * 0.50));
    deckEl.style.height = `${ui.deckHeight}px`;
    hostEl.querySelectorAll('.cn-lay-btn').forEach(b => b.classList.toggle('is-active', b.dataset.preset === preset));
    setTimeout(() => scene3D?.resize(), 30);
  }

  function syncModal(s, c) {
    const modalEl = hostEl?.querySelector('#cnPlanModal');
    if (!modalEl) return;
    if (!ui.modalOpen || !c?.finalPlan) {
      modalEl.hidden = true;
      return;
    }
    modalEl.hidden = false;
    const head = modalEl.querySelector('#cnPlanModalHead');
    const body = modalEl.querySelector('#cnPlanModalBody');
    const foot = modalEl.querySelector('#cnPlanModalFoot');
    const stats = computeStats(c, isMainRunning(s, c.id));
    const badge = stats.badge || OUTCOME_BADGES.legacy;
    const sig = `${c.id}|${c.finalAt}|${c.finalVersion}|${c.boardPlanVersion}|${c.markdownPath}|${c.boardTaskId}|${c.notebookId}|${c.memorySavedAt}|${ui.transferDrawer}|${JSON.stringify(transferDataCache[ui.transferDrawer]?.targets?.length || 0)}`;
    if (lastSigs.modal === sig) return;
    lastSigs.modal = sig;
    head.innerHTML = `<div class="cn-modal-title-wrap">
      <div class="cn-plan-badges">
        <span class="cn-verdict ${badge[1]}">${esc(badge[0])}</span>
        <span class="cn-badge mono">Plan v${c.finalVersion || c.planVersion || 1}</span>
        ${c.finalAt ? `<span class="mono muted">${esc(stamp(c.finalAt))}</span>` : ''}
      </div>
      <h2>${esc(c.title)}</h2>
    </div>
    <button type="button" class="icon-btn" data-cn="closeModal" title="Kapat">${icon('x')}</button>`;
    body.innerHTML = `<div class="cn-plan-body">${formatRichReport(c.finalPlan)}</div>`;
    foot.innerHTML = transferToolbarHtml(s, c);
  }

  function sync(s) {
    if (!hostEl || !s) return;
    const items = list(s);
    if (!ui.creating && !current(s)) ui.selected = items[0]?.id || '';
    if (!items.length && !ui.selected) ui.creating = true;
    const c = ui.creating ? null : current(s);
    const inRoom = Boolean(c && !ui.creating);

    if (c && ui.focusedId && !(c.participants || []).some(p => p.id === ui.focusedId)) {
      ui.focusedId = '';
    }
    if (c && (!ui.ctxParticipantId || !(c.participants || []).some(p => p.id === ui.ctxParticipantId))) {
      ui.ctxParticipantId = c.participants?.[0]?.id || '';
    }

    // Header
    const histCnt = hostEl.querySelector('#cnHistoryCount');
    if (histCnt) histCnt.textContent = String(items.length);
    const hdrPhase = hostEl.querySelector('#cnHeaderPhase');
    const hdrTitle = hostEl.querySelector('#cnHeaderTitle');
    const hdrDur = hostEl.querySelector('#cnHeaderDur');
    const hdrDurSep = hostEl.querySelector('#cnHeaderDurSep');
    const running = c ? isMainRunning(s, c.id) : false;
    const stats = c ? computeStats(c, running) : null;
    if (hdrPhase) hdrPhase.textContent = c ? stats.statusHeadline : 'Yeni Oturum Kurulumu';
    if (hdrTitle) hdrTitle.textContent = c ? c.title : 'Zihin Konseyi';
    if (hdrDur && hdrDurSep) {
      if (c && (stats.durBase > 0 || stats.durSince > 0)) {
        hdrDurSep.hidden = false;
        const dSig = `${c.id}|${stats.durBase}|${stats.durSince}`;
        if (lastSigs.hdrDur !== dSig) {
          lastSigs.hdrDur = dSig;
          hdrDur.innerHTML = timerSpan(stats.durBase, stats.durSince, { clock: false, cls: running ? 'is-live' : '' });
        }
      } else {
        hdrDurSep.hidden = true;
        hdrDur.innerHTML = '';
        lastSigs.hdrDur = '';
      }
    }

    const hdrActions = hostEl.querySelector('#cnHeaderActions');
    if (hdrActions) {
      const actSig = `${c?.id || ''}|${c?.finalPlan ? 1 : 0}|${running ? 1 : 0}|${ui.rightOpen ? 1 : 0}|${ui.creating ? 1 : 0}`;
      if (lastSigs.hdrAct !== actSig) {
        lastSigs.hdrAct = actSig;
        hdrActions.innerHTML = [
          c?.finalPlan ? `<button type="button" class="cn-btn-plan" data-cn="openModal">${icon('circle-check')}<span>Nihai Planı Aç (v${c.finalVersion || c.planVersion || 1})</span></button>` : '',
          running ? `<button type="button" class="danger mini" data-cn="stop">${icon('square')}<span>Durdur</span></button>` : '',
          `<button type="button" class="primary mini" data-cn="new">${icon('plus')}<span>Yeni Konsey</span></button>`,
          `<button type="button" class="icon-btn${ui.rightOpen ? ' is-on' : ''}" data-cn="toggleRight" title="Durum ve Bağlam panelini aç/kapat">${icon('sliders-horizontal')}</button>`
        ].join('');
      }
    }

    // History drawer (dallı motor ağacı)
    const histPanel = hostEl.querySelector('#cnHistoryPanel');
    if (histPanel) {
      histPanel.hidden = !ui.historyOpen;
      const histList = hostEl.querySelector('#cnHistoryList');
      const hSig = items.map(x => `${x.id}:${x.updated}:${x.phase}:${x.activeMs || 0}:${x.runStartedAt || 0}:${isRunning(s, x.id) ? 1 : 0}:${(x.participants || []).map(p => `${p.status}:${p.durationMs || 0}:${p.liveStatus?.humanText || p.liveStatus?.text || ''}`).join(',')}`).join('|')
        + '|' + ui.selected + '|' + ui.focusedId + '|' + (ui.creating ? 1 : 0) + '|' + [...ui.expandedHistory].join(',');
      if (histList && lastSigs.hist !== hSig) {
        lastSigs.hist = hSig;
        histList.innerHTML = historyHtml(s);
      }
    }

    // Setup vs Room visibility
    const setupEl = hostEl.querySelector('#cnViewSetup');
    const roomEl = hostEl.querySelector('#cnViewRoom');
    if (setupEl) setupEl.hidden = inRoom;
    if (roomEl) roomEl.hidden = !inRoom;

    if (!inRoom && setupEl) {
      const activeInSetup = document.activeElement && setupEl.contains(document.activeElement) && document.activeElement.matches('input,select,textarea');
      const availKey = installedEngines(s).join(',');
      const sSig = JSON.stringify({ d: ui.draft, availKey, busy: ui.busy });
      if (!activeInSetup && lastSigs.setup !== sSig) {
        lastSigs.setup = sSig;
        setupEl.innerHTML = setupHtml(s);
      }
    }

    if (inRoom && roomEl) {
      const deckEl = hostEl.querySelector('#cnDeck');
      if (deckEl) deckEl.style.height = `${ui.deckHeight}px`;
      hostEl.querySelectorAll('.cn-lay-btn').forEach(b => b.classList.toggle('is-active', b.dataset.preset === ui.deckPreset));

      // Init 3D scene lazily once the room is visible
      const canvasHost = hostEl.querySelector('#cnCanvasHost');
      if (canvasHost && !scene3D) {
        scene3D = createCouncilScene(canvasHost, {
          onSelectParticipant: pid => {
            ui.focusedId = ui.focusedId === pid ? '' : pid;
            if (ui.focusedId) ui.ctxParticipantId = ui.focusedId;
            sync(getState());
          },
          onProjectAnchors: anchors => applyBubblePositions(anchors)
        });
      }

      const msgs = c.messages || [];
      const nonSysMsgs = msgs.filter(m => m.kind !== 'system' && m.by);
      const latestMsg = nonSysMsgs.at(-1) || null;
      const runningParts = (c.participants || []).filter(p => p.status === 'running');
      const runningIds = runningParts.map(p => p.id);
      const speakingId = runningParts.length === 1
        ? runningParts[0].id
        : (runningParts.length === 0 && latestMsg && Date.now() - (latestMsg.time || 0) < 25000 ? latestMsg.by : null);

      const lastVerdictBy = new Map();
      for (const m of msgs) if (m.by && m.verdict) lastVerdictBy.set(m.by, m.verdict);

      if (scene3D) {
        scene3D.syncState({
          councilId: c.id,
          participants: (c.participants || []).map(p => ({ ...p, lastVerdict: lastVerdictBy.get(p.id) || '' })),
          speakingId,
          runningIds,
          focusedId: ui.focusedId || null,
          phase: c.phase,
          phaseLabel: PHASES[c.phase] || c.phase,
          title: c.title,
          round: c.round || 0,
          maxRounds: c.maxRounds || 0,
          consensusPct: stats.ringPct,
          consensus: Boolean(c.consensus),
          voteLabel: stats.badge ? stats.badge[0] : (PHASES[c.phase] || ''),
          voteRatio: stats.ratio,
          voteOutcome: stats.outcome,
          latestMessage: latestMsg,
          prevSpeakerId: nonSysMsgs.length >= 2 ? nonSysMsgs[nonSysMsgs.length - 2].by : null
        });
        scene3D.resize();
      }

      // Stage HUD
      const phaseDot = hostEl.querySelector('#cnStageDot');
      const phaseTxt = hostEl.querySelector('#cnStagePhaseText');
      const stageTimerEl = hostEl.querySelector('#cnStageTimer');
      if (phaseDot) phaseDot.className = 'cn-dot' + (isRunning(s, c.id) ? ' is-live' : c.phase === 'done' ? ' is-done' : c.phase === 'failed' ? ' is-err' : '');
      if (phaseTxt) {
        const roundPart = c.round ? (c.roundMode === 'auto' ? ` · TUR ${c.round}` : ` · TUR ${c.round}/${c.maxRounds}`) : '';
        const modePart = c.phase === 'planning' && c.protocol === 'parallel' ? ' · BİREYSEL' : c.phase === 'debate' ? ' · SIRALI' : '';
        phaseTxt.textContent = `${(PHASES[c.phase] || c.phase).toUpperCase()}${modePart}${roundPart}`;
      }
      if (stageTimerEl) {
        const tSig = `${c.id}|${stats.durBase}|${stats.durSince}`;
        if (lastSigs.stageTimer !== tSig) {
          lastSigs.stageTimer = tSig;
          stageTimerEl.innerHTML = (stats.durBase > 0 || stats.durSince > 0)
            ? `· ${timerSpan(stats.durBase, stats.durSince, { clock: true })}`
            : '';
        }
      }

      const pillsHost = hostEl.querySelector('#cnStageAgentPills');
      const pillsSig = (c.participants || []).map(p => `${p.id}:${p.status}:${p.id === ui.focusedId ? 1 : 0}`).join('|');
      if (pillsHost && lastSigs.pills !== pillsSig) {
        lastSigs.pills = pillsSig;
        pillsHost.innerHTML = (c.participants || []).map(p => {
          const col = ENGINE_META[p.engine]?.color || '#d3ed94';
          return `<button type="button" class="cn-agent-pill${ui.focusedId === p.id ? ' is-active' : ''}${p.status === 'running' ? ' is-live' : ''}" data-cn="focusAgent" data-id="${esc(p.id)}" style="--eng-c:${col}">
            <i></i><span>${esc(p.name)}</span>
          </button>`;
        }).join('');
      }

      const bubToggle = hostEl.querySelector('#cnBubblesToggle');
      if (bubToggle) bubToggle.classList.toggle('is-active', ui.bubblesVisible);
      hostEl.querySelectorAll('.cn-cam-btn').forEach(b => b.classList.toggle('is-active', b.dataset.cam === ui.cameraMode));

      // 3B Robot Yanı Yüzen Balonlar
      const bubLayer = hostEl.querySelector('#cnBubblesLayer');
      const liveSig = (c.participants || []).map(p => `${p.id}:${p.status}:${p.startedAt || 0}:${p.durationMs || 0}:${p.liveStatus?.kind || ''}:${p.liveStatus?.speechText || ''}:${p.liveStatus?.humanText || ''}:${p.liveStatus?.cmdText || ''}`).join('|');
      if (bubLayer) {
        bubLayer.hidden = !ui.bubblesVisible;
        const bSig = `${c.id}|${c.phase}|${ui.bubblesVisible ? 1 : 0}|${ui.focusedId}|${msgs.length}|${liveSig}|${c.voteSummary?.outcome || ''}`;
        if (lastSigs.bubbles !== bSig) {
          lastSigs.bubbles = bSig;
          bubLayer.innerHTML = bubblesHtml(c);
          applyBubblePositions(latestAnchors);
        }
      }

      // Çoklu Motor Alt Canlı Şeridi (Görsel 1 · #2 & Görsel 3)
      const dockEl = hostEl.querySelector('#cnLiveDock');
      const hintEl = hostEl.querySelector('#cnHudHint');
      if (dockEl) {
        const dockSig = `${c.id}|${c.phase}|${c.round}|${ui.focusedId}|${msgs.length}|${liveSig}|${c.voteSummary?.outcome || ''}`;
        if (lastSigs.dock !== dockSig) {
          lastSigs.dock = dockSig;
          const html = liveDockHtml(c);
          dockEl.innerHTML = html;
          dockEl.hidden = !html || c.phase === 'awaiting_debate';
        }
        if (hintEl) hintEl.hidden = !dockEl.hidden;
      }

      // Phase Gate Banner
      const gateEl = hostEl.querySelector('#cnPhaseGate');
      if (gateEl) gateEl.hidden = c.phase !== 'awaiting_debate' || running;

      // Private Agent Drawer
      const privDrawer = hostEl.querySelector('#cnPrivateDrawer');
      if (privDrawer) {
        const focusedPart = ui.focusedId ? (c.participants || []).find(p => p.id === ui.focusedId) : null;
        privDrawer.hidden = !focusedPart;
        if (focusedPart) {
          const pSig = `${c.id}|${focusedPart.id}|${focusedPart.status}|${focusedPart.steps?.length || 0}|${focusedPart.liveStatus?.speechText || focusedPart.liveStatus?.text || ''}|${msgs.length}|${(c.privateChats?.[focusedPart.id] || []).length}|${focusedPart.tokens}`;
          if (lastSigs.priv !== pSig) {
            lastSigs.priv = pSig;
            const { head, body } = privateDrawerHtml(c, focusedPart);
            const bodyEl = privDrawer.querySelector('#cnPrivateBody');
            const atBottom = bodyEl ? bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 120 : true;
            const prevTop = bodyEl?.scrollTop || 0;
            privDrawer.querySelector('#cnPrivateHead').innerHTML = head;
            bodyEl.innerHTML = body;
            bodyEl.scrollTop = atBottom ? bodyEl.scrollHeight : prevTop;
          }
          const sendBtn = privDrawer.querySelector('#cnPrivateSendBtn');
          if (sendBtn) sendBtn.disabled = focusedPart.status === 'running' || running;
        }
      }

      // Feed Tabs
      hostEl.querySelectorAll('.cn-feed-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === ui.feedTab));
      const planDot = hostEl.querySelector('#cnPlanDot');
      if (planDot) planDot.hidden = !c.finalPlan;
      const deckMeta = hostEl.querySelector('#cnDeckMeta');
      if (deckMeta) {
        const metaParts = [
          stats.totalTokens ? fmtTokens(stats.totalTokens) + ' token' : '',
          stats.totalTurns ? stats.totalTurns + ' tur' : '',
          stats.statusHeadline
        ].filter(Boolean);
        deckMeta.textContent = metaParts.join(' · ');
      }

      const fChat = hostEl.querySelector('#cnFeedChat');
      const fShared = hostEl.querySelector('#cnFeedShared');
      const fCompare = hostEl.querySelector('#cnFeedCompare');
      const fCons = hostEl.querySelector('#cnFeedConsensus');
      if (fChat) fChat.hidden = ui.feedTab !== 'chat';
      if (fShared) fShared.hidden = ui.feedTab !== 'shared';
      if (fCompare) fCompare.hidden = ui.feedTab !== 'compare';
      if (fCons) fCons.hidden = ui.feedTab !== 'consensus';

      const chatSig = `${c.id}|${c.topic}|${c.phase}|${c.error}|${msgs.length}|${liveSig}|${c.voteSummary?.outcome || ''}|${c.finalVersion || 0}`;
      if (fChat && ui.feedTab === 'chat' && lastSigs.chat !== chatSig) {
        const atBottom = fChat.scrollHeight - fChat.scrollTop - fChat.clientHeight < 120;
        const prevTop = fChat.scrollTop;
        lastSigs.chat = chatSig;
        fChat.innerHTML = debateChatHtml(s, c);
        fChat.scrollTop = atBottom ? fChat.scrollHeight : prevTop;
      }

      if (fShared && ui.feedTab === 'shared' && lastSigs.shared !== chatSig) {
        const atBottom = fShared.scrollHeight - fShared.scrollTop - fShared.clientHeight < 120;
        const prevTop = fShared.scrollTop;
        lastSigs.shared = chatSig;
        fShared.innerHTML = sharedFeedHtml(s, c);
        fShared.scrollTop = atBottom ? fShared.scrollHeight : prevTop;
      }

      const compSig = `${c.id}|${msgs.length}|${(c.planSnapshots || []).length}|${c.finalVersion || 0}|${c.draftVersion || 0}|${liveSig}`;
      if (fCompare && ui.feedTab === 'compare' && lastSigs.compare !== compSig) {
        lastSigs.compare = compSig;
        fCompare.innerHTML = compareMatrixHtml(c);
      }

      const consSig = `${c.id}|${c.finalAt}|${c.finalVersion}|${c.draftVersion}|${c.boardPlanVersion}|${c.consensus}|${c.voteSummary?.outcome || ''}|${c.markdownPath}|${c.boardTaskId}|${c.notebookId}|${c.memorySavedAt}|${ui.transferDrawer}|${(s.terminals || []).length}|${JSON.stringify(transferDataCache[ui.transferDrawer]?.targets?.length || 0)}`;
      if (fCons && ui.feedTab === 'consensus' && lastSigs.cons !== consSig) {
        lastSigs.cons = consSig;
        fCons.innerHTML = consensusTabHtml(s, c);
      }

      updatePromptBar(s, c);
    }

    // Right Panel: Durum & Bağlam
    const rightPanel = hostEl.querySelector('#cnRightPanel');
    if (rightPanel) {
      rightPanel.hidden = !ui.rightOpen;
      hostEl.querySelectorAll('.cn-rtab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === ui.rightTab));

      const ctxPctEl = hostEl.querySelector('#cnRightCtxPct');
      if (ctxPctEl) {
        if (c) {
          const snap = computeContextSnapshot(s, { mode: 'council', council: c, selectedMember: ui.ctxParticipantId });
          ctxPctEl.textContent = snap.usedPct + '%';
        } else {
          ctxPctEl.textContent = '0%';
        }
      }

      const rightBody = hostEl.querySelector('#cnRightBody');
      const activeInRight = document.activeElement && rightBody?.contains(document.activeElement) && document.activeElement.matches('select,input');
      if (rightBody && !activeInRight) {
        const rSig = ui.rightTab === 'context'
          ? `ctx|${c?.id || ''}|${ui.ctxParticipantId}|${c?.updated || 0}|${c?.instruction || ''}|${JSON.stringify(c?.contextOptions || {})}|${(c?.participants || []).map(p => `${p.id}:${p.tokens}:${p.status}:${p.turns}:${(p.disabled || []).join(';')}`).join(',')}`
          : `st|${c?.id || 'setup'}|${ui.focusedId}|${c?.updated || 0}|${c?.phase || ''}|${c?.round || 0}|${c?.cycle || 1}|${c?.voteSummary?.outcome || ''}|${c?.instruction || ''}|${c?.markdownPath || ''}|${c?.draftMarkdownPath || ''}|${c?.planVersion || 0}|${JSON.stringify(c?.contextOptions || {})}|${(c?.participants || []).map(p => `${p.id}:${p.status}:${p.model}:${p.effort}:${p.tokens}:${p.durationMs || 0}:${(p.disabled || []).join(';')}:${p.liveStatus?.speechText || p.liveStatus?.humanText || ''}`).join(',')}|${!c ? JSON.stringify(ui.draft) : ''}`;
        if (lastSigs.right !== rSig) {
          const prevScroll = rightBody.scrollTop;
          lastSigs.right = rSig;
          rightBody.innerHTML = ui.rightTab === 'context'
            ? (c
              ? contextInspectorHtml(s, { mode: 'council', council: c, selectedMember: ui.ctxParticipantId })
              : empty('Bağlam henüz aktif değil', 'Konsey odası açıldığında her motorun gerçek bağlam penceresi, önbellek isabeti ve MCP araçları burada görünür.', 'layers'))
            : rightStatusHtml(s, c);
          rightBody.scrollTop = prevScroll;
        }
      }
    }

    syncModal(s, c);
  }

  function renderAttachments(c, running = false) {
    const list = hostEl?.querySelector('#cnAttachments');
    if (!list) return;
    const stored = c?.files || [];
    const files = [...stored, ...(draftFiles.get(c?.id) || [])];
    const key = JSON.stringify([c?.id, running, stored.length, files.map(f => [f.path, f.name])]);
    if (list.dataset.key === key) return;
    list.dataset.key = key;
    list.innerHTML = files.map((file, index) => {
      const image = /\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif)$/i.test(file.name || file.path);
      const saved = index < stored.length;
      const attrs = 'data-path="' + esc(file.path) + '" data-saved="' + (saved ? '1' : '0') + '"';
      const label = image
        ? `<button type="button" class="cn-attachment-preview" data-cn="annotateAttachment" ${attrs} ${running ? 'disabled' : ''} title="Görüntüle ve çiz"><img alt="" hidden>${icon('image')}<span>${esc(file.name)}</span></button>`
        : `<span>${icon('paperclip')} ${esc(file.name)}</span>`;
      return `<span class="badge cn-attachment">${label}<button type="button" class="mini" data-cn="removeAttachment" ${attrs} ${running ? 'disabled' : ''} aria-label="${esc(file.name)} ekini kaldır">${icon('x')}</button></span>`;
    }).join('');
    for (const button of list.querySelectorAll('[data-cn="annotateAttachment"]')) {
      void thumbnail(button.dataset.path).then(src => {
        if (!src || !button.isConnected) return;
        const image = button.querySelector('img');
        image.src = src;
        image.hidden = false;
        button.querySelector('.ico')?.remove();
      }).catch(() => {});
    }
  }

  async function addAttachments(c, pending) {
    try {
      const files = await pending;
      if (!files?.length) return;
      const previous = draftFiles.get(c.id) || [];
      draftFiles.set(c.id, [...previous, ...files].slice(0, 100));
      const state = getState();
      const current = list(state).find(item => item.id === c.id);
      if (current && hostEl?.querySelector('#cnPromptBar')?.dataset.councilId === c.id) {
        renderAttachments(current, isMainRunning(state, c.id));
      }
    } catch (err) { toast(errorMsg(err)); }
  }

  async function call(op, payload, okText) {
    try {
      const res = await api(op, payload);
      if (okText) toast(okText);
      return res;
    } catch (err) {
      toast(errorMsg(err));
      return null;
    }
  }

  async function loadExternalTargets(kind) {
    try {
      const info = await api(kind === 'antigravity' ? 'antigravityTargets' : 'warpTargets', {});
      transferDataCache[kind] = info || { targets: [] };
    } catch (err) {
      transferDataCache[kind] = { targets: [], message: errorMsg(err) };
    }
    lastSigs.cons = '';
    lastSigs.modal = '';
    sync(getState());
  }

  async function handleAction(action, el) {
    const s = getState();
    const c = ui.creating ? null : current(s);

    switch (action) {
      case 'toggleHistory':
        ui.historyOpen = !ui.historyOpen;
        setTimeout(() => scene3D?.resize(), 60);
        return sync(s);
      case 'toggleBranch': {
        const id = el.dataset.id || '';
        if (ui.expandedHistory.has(id)) ui.expandedHistory.delete(id);
        else ui.expandedHistory.add(id);
        lastSigs.hist = '';
        return sync(s);
      }
      case 'selectBranch': {
        const id = el.dataset.id || '';
        const pid = el.dataset.pid || '';
        ui.selected = id;
        ui.creating = false;
        ui.focusedId = ui.focusedId === pid ? '' : pid;
        if (ui.focusedId) ui.ctxParticipantId = ui.focusedId;
        lastSigs.priv = '';
        sync(s);
        setTimeout(() => scene3D?.resize(), 60);
        return;
      }
      case 'toggleBubbles':
        ui.bubblesVisible = !ui.bubblesVisible;
        lastSigs.bubbles = '';
        return sync(s);
      case 'deckPreset':
        applyDeckPreset(el.dataset.preset || 'balanced');
        return;
      case 'toggleRight':
        ui.rightOpen = !ui.rightOpen;
        setTimeout(() => scene3D?.resize(), 60);
        return sync(s);
      case 'rightTab':
        ui.rightTab = el.dataset.tab === 'context' ? 'context' : 'status';
        return sync(s);
      case 'ctxMember':
        ui.ctxParticipantId = el.dataset.id || '';
        lastSigs.right = '';
        return sync(s);
      case 'new':
        ui.creating = true;
        ui.focusedId = '';
        ui.modalOpen = false;
        ui.transferDrawer = '';
        lastSigs.setup = '';
        return sync(s);
      case 'selectCouncil':
        ui.selected = el.dataset.id || '';
        ui.creating = false;
        ui.focusedId = '';
        ui.feedTab = 'chat';
        ui.transferDrawer = '';
        lastSigs.chat = lastSigs.shared = lastSigs.compare = lastSigs.cons = '';
        return sync(s);
      case 'deleteCouncil': {
        const id = el.dataset.id;
        const target = list(s).find(x => x.id === id);
        if (!target) return;
        if (!confirm(`"${target.title}" konsey oturumu silinsin mi?`)) return;
        if (await call('councilRemove', { id }, 'Konsey oturumu silindi.')) {
          if (ui.selected === id) { ui.selected = ''; ui.focusedId = ''; }
          sync(getState());
        }
        return;
      }
      case 'toggleEngine': {
        const eng = el.dataset.engine;
        if (!s?.engines?.[eng]?.installed) return toast(`${engineName(eng)} kurulu değil. Araçlar bölümünden kurabilirsiniz.`);
        const idx = ui.draft.selected.indexOf(eng);
        if (idx >= 0) ui.draft.selected.splice(idx, 1);
        else if (ui.draft.selected.length < MAX_PARTICIPANTS) ui.draft.selected.push(eng);
        if (!ui.draft.selected.includes(ui.draft.moderatorEngine)) {
          ui.draft.moderatorEngine = ui.draft.selected[0] || '';
        }
        lastSigs.setup = '';
        return sync(s);
      }
      case 'pickMod': {
        const eng = el.dataset.engine;
        if (ui.draft.selected.includes(eng)) ui.draft.moderatorEngine = eng;
        lastSigs.setup = '';
        return sync(s);
      }
      case 'selectRecommended': {
        const avail = installedEngines(s);
        if (avail.length < MIN_PARTICIPANTS) return toast('En az 2 kurulu motor gerekiyor.');
        ui.draft.selected = avail.slice(0, Math.min(3, avail.length));
        ui.draft.moderatorEngine = ui.draft.selected[0];
        lastSigs.setup = '';
        toast(`Önerilen ${ui.draft.selected.length} motor seçildi.`);
        return sync(s);
      }
      case 'setProtocol':
        ui.draft.protocol = el.dataset.protocol === 'leader' ? 'leader' : 'parallel';
        lastSigs.setup = '';
        return sync(s);
      case 'launchRoom': {
        if (ui.busy) return;
        const sel = ui.draft.selected.filter(k => s?.engines?.[k]?.installed);
        if (sel.length < MIN_PARTICIPANTS) return toast('En az 2 kurulu motor seçmelisiniz.');
        const modIdx = Math.max(0, sel.indexOf(ui.draft.moderatorEngine));
        const participants = sel.map(k => ({
          engine: k,
          model: ui.draft.configs[k]?.model || '',
          effort: ui.draft.configs[k]?.effort || ''
        }));
        const isAuto = ui.draft.rounds === 'auto' || ui.draft.roundMode === 'auto';
        ui.busy = true;
        const id = await call('councilCreate', {
          allowEmptyTopic: true,
          title: ui.draft.title,
          instruction: ui.draft.instruction,
          protocol: ui.draft.protocol,
          gateAfterPlanning: ui.draft.gateAfterPlanning,
          roundMode: isAuto ? 'auto' : 'fixed',
          maxRounds: isAuto ? 0 : Number(ui.draft.rounds) || 3,
          contextOptions: { memory: true, decisions: true, deepInspect: true, hooks: ui.draft.hooks !== false },
          moderator: modIdx,
          participants,
          start: false
        }, 'Zihin Konseyi odası kuruldu. Fikrini yazıp Düşünmeye Başla.');
        ui.busy = false;
        if (id) {
          ui.selected = id;
          ui.creating = false;
          ui.focusedId = '';
          ui.feedTab = 'chat';
          ui.composerExpanded = true;
          ui.draft.title = '';
          ui.draft.instruction = '';
          sync(getState());
          setTimeout(() => {
            scene3D?.playReveal();
            hostEl?.querySelector('#cnPromptInput')?.focus();
          }, 80);
        }
        return;
      }
      case 'fillStarter': {
        const sp = SAMPLE_PROMPTS.find(x => x.id === el.dataset.starter);
        const inp = hostEl?.querySelector('#cnPromptInput');
        if (sp && inp) { ui.composerExpanded = true; inp.value = sp.text; inp.focus(); updatePromptBar(s, c); }
        return;
      }
      case 'attach':
        if (c) await addAttachments(c, api('attachments', {}));
        return;
      case 'removeAttachment':
      case 'annotateAttachment': {
        if (!c || isMainRunning(s, c.id)) return;
        const saved = el.dataset.saved === '1';
        const files = saved ? c.files || [] : draftFiles.get(c.id) || [];
        const file = files.find(item => item.path === el.dataset.path);
        if (!file) return;
        const replace = async replacement => {
          if (saved) {
            const state = await api('councilEditAttachment', { id: c.id, path: file.path, replacement });
            apply(state);
          } else {
            const pending = draftFiles.get(c.id) || [];
            const index = pending.findIndex(item => item.path === file.path);
            if (index < 0) throw Error('Ek artık bulunamadı.');
            pending.splice(index, 1, ...(replacement ? [replacement] : []));
            const state = getState();
            const current = list(state).find(item => item.id === c.id);
            if (current && hostEl?.querySelector('#cnPromptBar')?.dataset.councilId === c.id) {
              renderAttachments(current, isMainRunning(state, c.id));
            }
          }
        };
        try {
          if (action === 'removeAttachment') await replace();
          else {
            const preview = await api('previewAttachment', { path: file.path });
            if (!preview?.image) throw Error('Bu görsel çizim düzenleyicisinde açılamadı.');
            openImageAnnotator({ ...file }, preview.image, replace, err => toast(errorMsg(err)));
          }
        } catch (err) { toast(errorMsg(err)); }
        return;
      }
      case 'submitPrompt': {
        if (!c) return;
        const inp = hostEl?.querySelector('#cnPromptInput');
        const files = [...(c.files || []), ...(draftFiles.get(c.id) || [])];
        const text = String(inp?.value || '').trim() || c.topic || (files.length ? 'Ekleri inceleyin.' : '');
        if (!text) return toast('Önce konseyin düşüneceği konuyu yazın.');
        const res = await call('councilBegin', { id: c.id, topic: text, files: files.map(({ path, name, size }) => ({ path, name, size })) }, 'Zihin Konseyi düşünmeye başladı.');
        if (res) {
          if (inp) inp.value = '';
          draftFiles.delete(c.id);
          renderAttachments(c);
          ui.composerExpanded = false;
          scene3D?.playReveal();
          sync(getState());
        }
        return;
      }
      case 'proceed': {
        if (!c) return;
        const inp = hostEl?.querySelector('#cnPromptInput');
        const files = (draftFiles.get(c.id) || []).map(({ path, name, size }) => ({ path, name, size }));
        const note = String(inp?.value || '').trim() || (files.length ? 'Yeni ekleri inceleyin.' : '');
        if (note) {
          const res = await call('councilReopen', { id: c.id, note, files }, 'Yönlendirme eklendi, ortak tartışma başlıyor.');
          if (!res) return;
        } else {
          const res = await call('councilProceed', { id: c.id }, 'Ortak tartışma aşaması başladı.');
          if (!res) return;
        }
        if (inp) inp.value = '';
        draftFiles.delete(c.id);
        renderAttachments(c);
        ui.composerExpanded = false;
        scene3D?.playReveal();
        return;
      }
      case 'resume':
        if (c) await call('councilStart', { id: c.id }, 'Konsey kaldığı yerden sürdürülüyor.');
        return;
      case 'reopen': {
        if (!c) return;
        const inp = hostEl?.querySelector('#cnPromptInput');
        const files = (draftFiles.get(c.id) || []).map(({ path, name, size }) => ({ path, name, size }));
        const note = String(inp?.value || '').trim() || (files.length ? 'Yeni ekleri inceleyin.' : '');
        const res = await call('councilReopen', { id: c.id, note, files }, 'Konsey yeni tartışma döngüsü için açıldı.');
        if (!res) return;
        if (inp) inp.value = '';
        draftFiles.delete(c.id);
        renderAttachments(c);
        ui.composerExpanded = false;
        return;
      }
      case 'stop':
        if (c) await call('councilStop', { id: c.id }, 'Konsey durduruluyor.');
        return;
      case 'cam':
        ui.cameraMode = el.dataset.cam || 'director';
        scene3D?.setCameraMode(ui.cameraMode, false);
        hostEl?.querySelectorAll('.cn-cam-btn').forEach(b => b.classList.toggle('is-active', b.dataset.cam === ui.cameraMode));
        return;
      case 'focusAgent': {
        const pid = el.dataset.id || '';
        ui.focusedId = ui.focusedId === pid ? '' : pid;
        if (ui.focusedId) ui.ctxParticipantId = ui.focusedId;
        lastSigs.priv = '';
        sync(s);
        setTimeout(() => scene3D?.resize(), 60);
        return;
      }
      case 'exitFocus':
        ui.focusedId = '';
        sync(s);
        setTimeout(() => scene3D?.resize(), 60);
        return;
      case 'askPrivate': {
        if (!c || !ui.focusedId) return;
        const inp = hostEl?.querySelector('#cnPrivateInput');
        const q = String(inp?.value || '').trim();
        if (!q) return;
        inp.value = '';
        const pid = ui.focusedId;
        const part = (c.participants || []).find(p => p.id === pid);
        const colHex = parseInt((ENGINE_META[part?.engine]?.color || '#c4f135').replace('#', ''), 16) || 0xc4f135;
        scene3D?.spawnEnergyPulse(pid, null, colHex);
        await call('councilAskParticipant', { id: c.id, participantId: pid, question: q });
        return;
      }
      case 'feedTab':
        ui.feedTab = el.dataset.tab || 'chat';
        lastSigs.chat = lastSigs.shared = lastSigs.compare = lastSigs.cons = '';
        return sync(s);
      case 'openModal':
        ui.modalOpen = true;
        lastSigs.modal = '';
        return sync(s);
      case 'closeModal':
        ui.modalOpen = false;
        return sync(s);
      case 'copyPlan':
        if (!c?.finalPlan) return;
        try { await navigator.clipboard.writeText(c.finalPlan); toast('Nihai plan panoya kopyalandı.'); } catch { toast('Kopyalanamadı.'); }
        return;
      case 'saveMd':
        if (!c?.finalPlan) return;
        if (await call('councilSaveMarkdown', { id: c.id })) toast('Nihai plan Markdown (.md) olarak kaydedildi.');
        return;
      case 'revealMd':
        if (c?.markdownPath || c?.draftMarkdownPath) await call('revealProjectFile', { path: c.markdownPath || c.draftMarkdownPath });
        return;
      case 'copyMdPath':
        if (c?.markdownPath || c?.draftMarkdownPath) {
          try { await navigator.clipboard.writeText(c.markdownPath || c.draftMarkdownPath); toast('Dosya yolu kopyalandı.'); } catch { toast('Kopyalanamadı.'); }
        }
        return;
      case 'openTools':
        if (!c) return;
        openChatToolsModal({
          s,
          mode: 'council',
          council: c,
          initialMemberId: ui.focusedId || ui.ctxParticipantId || c.participants?.[0]?.id || '',
          api,
          apply: next => { apply?.(next); lastSigs.right = ''; lastSigs.scope = ''; sync(getState()); },
          toast,
          errorMsg
        });
        return;
      case 'openInstruction':
        if (!c) return;
        modal(
          'Zihin Konseyi Özel Talimatı',
          `<div class="bodytext">Bu talimat bu Zihin Konseyi oturumundaki tüm motorlara iletilir. Her turda proje kodundan doğrulama ve kesin sonuca ulaşma kuralları zaten etkindir; ek kurallarını buraya yazabilirsin.</div><label class="field"><span>Konsey talimatı</span><textarea name="instruction" rows="5" maxlength="4000" autofocus placeholder="Örn: Mevcut testleri bozmayın, performans ve güvenliği önceliklendirin...">${esc(c.instruction || '')}</textarea></label>`,
          `<button type="button" data-action="close">Vazgeç</button><button type="submit" class="primary">${icon('check')}Kaydet</button>`,
          async f => {
            const next = await call('councilUpdateSettings', { id: c.id, instruction: String(f.get('instruction') || '') }, 'Konsey talimatı kaydedildi.');
            if (next) { apply?.(next); lastSigs.right = ''; lastSigs.scope = ''; sync(getState()); }
          },
          { glyph: 'scroll-text' }
        );
        return;
      case 'sendPlanToProject': {
        if (!c?.finalPlan) return;
        const res = await call('councilToProject', { id: c.id, projectId: el.dataset.pid || '', folder: el.dataset.folder || '', status: 'Yapılacak' });
        if (res?.message) {
          ui.transferDrawer = '';
          toast(res.message);
          lastSigs.cons = '';
          lastSigs.modal = '';
          sync(getState());
        }
        return;
      }
      case 'toNotebook':
        if (c?.finalPlan) await call('councilToNotebook', { id: c.id }, 'Nihai plan Not Defterine kaydedildi.');
        return;
      case 'toMemory': {
        if (!c?.finalPlan) return;
        const res = await call('councilToMemory', { id: c.id });
        if (res?.needsConfirm) {
          if (confirm(res.message || 'Plan tam uzlaşma ile bitmedi. Yine de proje hafızasına "Karar" olarak kaydetmek istiyor musun?')) {
            const forced = await call('councilToMemory', { id: c.id, confirmPartial: true }, 'Nihai plan Proje Hafızasına eklendi.');
            if (forced) sync(getState());
          }
        } else if (res?.ok) {
          toast('Nihai plan Proje Hafızasına eklendi.');
          sync(getState());
        }
        return;
      }
      case 'toBoard': {
        if (!c?.finalPlan) return;
        const res = await call('councilToBoard', { id: c.id });
        if (res?.stale) {
          if (confirm(res.message || `Görev panosundaki kartı yeni sürüm (v${res.finalVersion}) ile güncellemek ister misin?`)) {
            const upd = await call('councilToBoard', { id: c.id, updateExisting: true });
            if (upd?.message) toast(upd.message);
            sync(getState());
          }
        } else if (res?.ok) {
          toast(res.message || 'Nihai plan Görev Panosuna eklendi.');
          sync(getState());
        }
        return;
      }
      case 'toggleTransfer': {
        const t = el.dataset.target || '';
        ui.transferDrawer = ui.transferDrawer === t ? '' : t;
        lastSigs.cons = '';
        lastSigs.modal = '';
        sync(s);
        if (ui.transferDrawer === 'antigravity' || ui.transferDrawer === 'warp') {
          void loadExternalTargets(ui.transferDrawer);
        }
        return;
      }
      case 'refreshExternal':
        if (el.dataset.target) void loadExternalTargets(el.dataset.target);
        return;
      case 'sendPlanToOpen':
      case 'sendPlanToNew':
      case 'sendPlanToConfigured': {
        if (!c?.finalPlan || el.disabled) return;
        let destination = c.planDestination;
        if (action !== 'sendPlanToConfigured') {
          const kind = el.dataset.kind;
          const dest = action === 'sendPlanToOpen'
            ? openChatDestinations(s).find(d => d.key === el.dataset.key)
            : { isNew: true, kind, engine: el.dataset.engine || '', target: el.dataset.target || '' };
          if (!dest) return toast('Hedef oturum artık bulunamadı.');
          destination = buildSendPayload(dest, { deliver: el.closest('.cn-xfer-drawer')?.querySelector('[data-cn-plan-draft]')?.checked ? 'paste' : 'send' });
        }
        el.disabled = true;
        try {
          const res = await call('kanbanApplyCouncilPlan', { id: c.id, destination }, destination?.deliver === 'paste' ? 'Plan sohbet taslağına eklendi.' : 'Plan uygulama için gönderildi.');
          if (!res) return;
          ui.transferDrawer = '';
          ui.modalOpen = false;
          if (res.draft) {
            window.dispatchEvent(new CustomEvent('katman-open-chat', { detail: { target: res.target, sessionId: res.sessionId, paste: res.draft } }));
          } else onOpenChat?.(res.target, res.sessionId);
        } finally { el.disabled = false; }
        return;
      }
      case 'sendPlanKatmanTerm': {
        if (!c?.finalPlan) return;
        const res = await call('sendToKatmanTerminal', { terminalId: el.dataset.term, text: c.finalPlan, markdownPath: c.markdownPath || '', submit: false });
        if (res?.message) toast(res.message);
        return;
      }
      case 'sendPlanExternal': {
        if (!c?.finalPlan) return;
        const app = el.dataset.app;
        const op = app === 'antigravity' ? 'sendToAntigravity' : 'sendToWarp';
        const res = await call(op, { targetId: el.dataset.wid || '', title: c.title, text: c.finalPlan, markdownPath: c.markdownPath || '', submit: false });
        if (res) toast(res.message || 'Plan aktarıldı.');
        return;
      }
      case 'sendPlanDesktop': {
        if (!c?.finalPlan) return;
        const res = await call('sendToDesktopApp', { app: el.dataset.app, title: c.title, text: c.finalPlan, markdownPath: c.markdownPath || '', submit: false });
        if (res) toast(res.message || 'Plan aktarıldı.');
        return;
      }
      default: return;
    }
  }

  function bindEvents() {
    if (!hostEl) return;

    hostEl.addEventListener('click', e => {
      if (!isPage()) return;
      if (e.target.closest('select, option, input[type="text"], textarea')) return;
      const el = e.target.closest('[data-cn]');
      if (!el || el.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      void handleAction(el.dataset.cn, el);
    });

    hostEl.addEventListener('dragover', e => {
      if (!e.target.closest('#cnComposerBox') || !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = hostEl.querySelector('#cnAttachBtn')?.disabled ? 'none' : 'copy';
    });
    hostEl.addEventListener('drop', e => {
      if (!e.target.closest('#cnComposerBox') || !e.dataTransfer.files.length) return;
      e.preventDefault();
      e.stopPropagation();
      const id = hostEl.querySelector('#cnPromptBar')?.dataset.councilId;
      if (id && !hostEl.querySelector('#cnAttachBtn')?.disabled) {
        void addAttachments({ id }, window.katman.dropFiles(Array.from(e.dataTransfer.files)));
      }
    });
    hostEl.addEventListener('paste', e => {
      if (e.target.id !== 'cnPromptInput' || hostEl.querySelector('#cnAttachBtn')?.disabled) return;
      const id = hostEl.querySelector('#cnPromptBar')?.dataset.councilId;
      if (!id) return;
      void pasteIntoContext(e, { files: [] }, files => {
        void addAttachments({ id }, Promise.resolve(files));
      }, err => toast(errorMsg(err)));
    });
    hostEl.addEventListener('focusin', e => {
      if (!isPage()) return;
      if (e.target.id === 'cnPromptInput') {
        ui.composerExpanded = true;
        hostEl?.querySelector('#cnComposerBox')?.classList.remove('is-compact');
      }
    });

    hostEl.addEventListener('focusout', e => {
      if (!isPage()) return;
      if (e.target.id === 'cnPromptInput' && !String(e.target.value || '').trim()) {
        ui.composerExpanded = false;
        const s = getState();
        const c = ui.creating ? null : current(s);
        if (c) updatePromptBar(s, c);
      }
    });

    hostEl.addEventListener('change', e => {
      if (!isPage()) return;
      const t = e.target;
      const s = getState();
      const c = ui.creating ? null : current(s);

      if (t.dataset?.cnSetup) {
        const kind = t.dataset.cnSetup;
        const eng = t.dataset.engine;
        if ((kind === 'model' || kind === 'effort') && eng) {
          ui.draft.configs[eng] = { ...(ui.draft.configs[eng] || {}), [kind]: t.value };
          if (kind === 'model') {
            ui.draft.configs[eng].effort = '';
            lastSigs.setup = '';
            sync(s);
          }
        } else if (kind === 'rounds') {
          if (t.value === 'auto') {
            ui.draft.roundMode = 'auto';
            ui.draft.rounds = 'auto';
          } else {
            ui.draft.roundMode = 'fixed';
            ui.draft.rounds = Number(t.value) || 3;
          }
          lastSigs.setup = '';
          sync(s);
        } else if (kind === 'gate') {
          ui.draft.gateAfterPlanning = Boolean(t.checked);
        } else if (kind === 'hooks') {
          ui.draft.hooks = Boolean(t.checked);
          lastSigs.right = '';
          sync(s);
        }
        return;
      }

      if (t.dataset?.cnLive && c) {
        const pid = t.dataset.pid;
        const field = t.dataset.cnLive;
        void call('councilUpdateParticipant', { id: c.id, participantId: pid, [field]: t.value }, 'Motor ayarı güncellendi.');
        return;
      }

      if (t.dataset?.cnOpt && c) {
        const opt = t.dataset.cnOpt;
        if (opt === 'gateAfterPlanning') {
          void call('councilUpdateSettings', { id: c.id, gateAfterPlanning: Boolean(t.checked) }, 'Aşama kapısı güncellendi.');
        } else {
          const nextOpts = { memory: true, decisions: true, deepInspect: true, hooks: true, ...(c.contextOptions || {}), [opt]: Boolean(t.checked) };
          void call('councilUpdateSettings', { id: c.id, contextOptions: nextOpts }, 'Bağlam ayarı güncellendi.');
        }
      }
    });

    hostEl.addEventListener('input', e => {
      if (!isPage()) return;
      const t = e.target;
      if (t.dataset?.cnSetup === 'title') {
        ui.draft.title = t.value;
      } else if (t.dataset?.cnSetup === 'instruction') {
        ui.draft.instruction = t.value;
      }
    });

    hostEl.addEventListener('keydown', e => {
      if (!isPage()) return;
      if (e.target.id === 'cnPromptInput' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const btn = hostEl.querySelector('#cnThinkBtn');
        if (btn && !btn.disabled) void handleAction(btn.dataset.cn, btn);
      } else if (e.target.id === 'cnPrivateInput' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const btn = hostEl.querySelector('#cnPrivateSendBtn');
        if (btn && !btn.disabled) void handleAction('askPrivate', btn);
      }
    });

    // Alt tartışma alanı yükseklik sürükleyicisi (geniş aralık: 180px - %84)
    const resizer = hostEl.querySelector('#cnDeckResizer');
    if (resizer) {
      resizer.addEventListener('mousedown', e => {
        e.preventDefault();
        const startY = e.clientY;
        const startH = ui.deckHeight;
        const roomH = hostEl?.querySelector('#cnViewRoom')?.clientHeight || 820;
        const maxH = Math.max(500, Math.round(roomH * 0.84));
        const onMove = ev => {
          ui.deckHeight = Math.max(180, Math.min(maxH, startH - (ev.clientY - startY)));
          const deckEl = hostEl?.querySelector('#cnDeck');
          if (deckEl) deckEl.style.height = `${ui.deckHeight}px`;
          scene3D?.resize();
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    }
  }

  function mount(container, s) {
    if (hostEl && hostEl.parentElement === container) {
      sync(s);
      return;
    }
    unmount();
    container.innerHTML = shellHtml();
    hostEl = container.querySelector('#cnStudio');
    lastSigs = {};
    bindEvents();
    timerInterval = setInterval(tickTimers, 1000);
    sync(s);
  }

  function unmount() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    if (scene3D) {
      scene3D.dispose();
      scene3D = null;
    }
    hostEl = null;
    lastSigs = {};
    latestAnchors = [];
  }

  return { mount, sync, unmount, ui };
}

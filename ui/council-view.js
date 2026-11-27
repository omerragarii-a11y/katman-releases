// Zihin Konseyi (Kolektif AI Sentez Odası) - 3B toplantı sahnesi, özel motor zihin çekmecesi,
// aşama kapısı, plan karşılaştırma matrisi, gerçek CLI bağlam denetçisi ve tam aktarım çubuğu.
import { esc, icon, registry, mark, modelsForEngine, effortLabel, stamp, empty, option } from './shared.js';
import { formatRichReport } from './chat-view.js';
import { computeContextSnapshot, contextInspectorHtml, fmtTokens } from './context-inspector.js';
import { openChatDestinations, describeDestination, buildSendPayload } from './kanban-dest.js';
import { openChatToolsModal, countDisabledTools } from './chat-tools-modal.js';
import { modal } from './forms.js';
import { createCouncilScene } from './council-scene.js';

const ENGINES = ['claude', 'codex', 'gemini', 'opencode'];
const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 4;
const DEFAULT_ROUNDS = 3;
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
  agree: ['Katılıyor', 'is-agree'],
  object: ['İtiraz', 'is-object'],
  unknown: ['Karar yok', 'is-unknown']
};

const PARTICIPANT_STATUS = {
  idle: 'Hazır',
  running: 'Düşünüyor',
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

function computeStats(c) {
  const msgs = Array.isArray(c?.messages) ? c.messages : [];
  const parts = Array.isArray(c?.participants) ? c.participants : [];
  const ideas = msgs.filter(m => m.kind === 'plan' || m.kind === 'review').length;
  const objections = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'object').length;
  const agreements = msgs.filter(m => (m.kind === 'review' || m.kind === 'approval') && m.verdict === 'agree').length;
  const totalTokens = parts.reduce((sum, p) => sum + (Number(p.tokens) || 0), 0);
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
  return { ideas, objections, agreements, consensusPct, totalTokens, totalTurns };
}

function durationText(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (sec < 60) return `${sec} sn`;
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m} dk ${s} sn`;
}

export function createCouncilController({ getState, api, apply, toast, errorMsg, isPage, onOpenChat }) {
  const ui = {
    selected: '',
    creating: false,
    historyOpen: false,
    rightOpen: true,
    rightTab: 'status', // 'status' | 'context'
    ctxParticipantId: '',
    feedTab: 'shared', // 'shared' | 'compare' | 'consensus'
    focusedId: '',
    cameraMode: 'director',
    modalOpen: false,
    transferDrawer: '', // '' | 'normal' | 'agent' | 'team' | 'project' | 'antigravity' | 'warp' | 'katmanTerm' | 'claude' | 'codex'
    busy: false,
    deckHeight: 330,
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
      rounds: DEFAULT_ROUNDS,
      title: '',
      instruction: ''
    }
  };

  let hostEl = null;
  let scene3D = null;
  let lastSigs = {};
  let transferDataCache = {};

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
    } else {
      // Kurulu olmayanları filtrele (eğer kurulu listesi yüklendiyse)
      if (avail.length) {
        ui.draft.selected = ui.draft.selected.filter(k => avail.includes(k));
        if (!ui.draft.selected.length) ui.draft.selected = avail.slice(0, 3);
      }
    }
    if (!ui.draft.moderatorEngine || !ui.draft.selected.includes(ui.draft.moderatorEngine)) {
      ui.draft.moderatorEngine = ui.draft.selected[0] || '';
    }
  }

  function shellHtml() {
    return `<div class="cn-studio" id="cnStudio">
      <header class="cn-topbar">
        <div class="cn-topbar-left">
          <button type="button" class="cn-icon-pill" data-cn="toggleHistory" id="cnHistoryBtn" title="Konsey geçmişi">
            ${icon('clock')}<span>Oturumlar</span><em class="cn-count-pill mono" id="cnHistoryCount">0</em>
          </button>
          <div class="cn-title-wrap">
            <div class="cn-eyebrow-row">
              <span class="cn-eyebrow-tag">KOLEKTİF ZİHİN SENTEZİ</span>
              <span class="cn-sep">/</span>
              <span class="cn-phase-tag mono" id="cnHeaderPhase">Kurulum</span>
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
              <small>Önceki çoklu beyin oturumları</small>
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
                  </div>
                  <div class="cn-agent-pills" id="cnStageAgentPills"></div>
                </div>

                <div class="cn-hud-tr">
                  <div class="cn-cam-bar" role="group" aria-label="Kamera açıları">
                    <button type="button" class="cn-cam-btn is-active" data-cn="cam" data-cam="director">Yönetmen</button>
                    <button type="button" class="cn-cam-btn" data-cn="cam" data-cam="front">Karşıdan</button>
                    <button type="button" class="cn-cam-btn" data-cn="cam" data-cam="iso">3B İzometrik</button>
                    <button type="button" class="cn-cam-btn" data-cn="cam" data-cam="top">Üstten</button>
                  </div>
                </div>

                <div class="cn-subtitle" id="cnSubtitle" hidden>
                  <div class="cn-subtitle-head">
                    <span class="cn-sub-who"><i class="cn-sub-dot" id="cnSubDot"></i><strong id="cnSubName"></strong><span class="cn-sub-tag mono" id="cnSubTag"></span></span>
                    <span class="cn-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                  </div>
                  <p id="cnSubText"></p>
                </div>

                <div class="cn-hud-bl">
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
                      <strong>Tüm motorlar bireysel planlarını tamamladı</strong>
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

            <div class="cn-deck-resizer" id="cnDeckResizer" title="Sahne yüksekliğini ayarla"></div>

            <div class="cn-deck" id="cnDeck">
              <div class="cn-deck-bar">
                <div class="cn-feed-tabs" role="tablist" aria-label="Konsey görünümleri">
                  <button type="button" role="tab" class="cn-feed-tab is-active" data-cn="feedTab" data-tab="shared">Ortak Konsey Masası</button>
                  <button type="button" role="tab" class="cn-feed-tab" data-cn="feedTab" data-tab="compare">Plan Karşılaştırma Matrisi</button>
                  <button type="button" role="tab" class="cn-feed-tab" data-cn="feedTab" data-tab="consensus">Nihai Plan <i class="cn-plan-dot" id="cnPlanDot" hidden></i></button>
                </div>
                <div class="cn-deck-meta mono" id="cnDeckMeta"></div>
              </div>

              <div class="cn-feed-pane" id="cnFeedShared"></div>
              <div class="cn-feed-pane" id="cnFeedCompare" hidden></div>
              <div class="cn-feed-pane" id="cnFeedConsensus" hidden></div>

              <div class="cn-prompt-bar" id="cnPromptBar">
                <div class="cn-composer-box">
                  <div class="cn-composer-scope" id="cnComposerScope"></div>
                  <textarea id="cnPromptInput" rows="2" maxlength="12000" placeholder="Ne yapmak istediğini, hedeflerini, kısıtlarını ve vizyonunu anlat... (Enter: başlat, Shift+Enter: yeni satır)"></textarea>
                  <div class="cn-composer-foot">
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

    const roundOpts = Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1)
      .map(n => `<option value="${n}" ${n === d.rounds ? 'selected' : ''}>${n} tartışma turu</option>`).join('');

    const installWarn = avail.length < MIN_PARTICIPANTS
      ? `<div class="cn-warn-banner">${icon('triangle-alert')}<span>Zihin Konseyi için en az ${MIN_PARTICIPANTS} kurulu motor gerekir. Araçlar bölümünden en az iki motoru kurup bağlayın.</span></div>`
      : '';

    return `<div class="cn-setup-inner">
      <div class="cn-hero-card">
        <div class="cn-hero-copy">
          <div class="cn-hero-tag"><i class="cn-dot"></i>KODLAMA YOK · SAF STRATEJİ, MİMARİ VE DERİN SENTEZ</div>
          <h2>Zihin Konseyini Oluştur</h2>
          <p>En az <b>2 yapay zekâ motorunu</b> aynı toplantı masasına oturt. Her motor mevcut projeyi salt okunur inceleyip kendi derin planını çıkarır, ardından masada birbirlerinin planlarını tartışıp itirazlarla tek bir <b>Nihai Büyük Plan</b> sentezler.</p>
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
                <small>Her motor önce kendi bağımsız planını çıkarır (kod yazma yok). Planlar tek Markdown taslakta birleştirilir; ardından motorlar sırayla birbirini değerlendirip kesin ortak plana ulaşır.</small>
              </div>
            </label>
            <label class="cn-proto-card${d.protocol === 'leader' ? ' is-active' : ''}" data-cn="setProtocol" data-protocol="leader">
              <input type="radio" name="cnProto" value="leader" ${d.protocol === 'leader' ? 'checked' : ''}>
              <div>
                <strong>Mod 2 · Ana Beyin Planı → Sıralı Tek Tek Danışma → Birleşik Revizyon</strong>
                <small>Seçilen Ana Beyin (Lider) kapsamlı planı çıkarır; diğer motorlara sırayla danışıp her birinin maddelerini tek potada birleştirerek tüm motorlar onaylayana dek planı günceller.</small>
              </div>
            </label>
          </div>
          <label class="cn-gate-toggle">
            <input type="checkbox" data-cn-setup="gate" ${d.gateAfterPlanning ? 'checked' : ''}>
            <span>İlk planlar bitince onayım olmadan danışma/tartışma turuna geçme (Aşama kapısı)</span>
          </label>
        </div>

        <div class="cn-setup-box cn-setup-launch-box">
          <div class="cn-setup-sec-head"><span>3. OTURUM ADI, TUR LİMİTİ VE KONSEY TALİMATI</span></div>
          <label class="cn-mini-field">
            <span>Oturum Başlığı (isteğe bağlı)</span>
            <input type="text" id="cnSetupTitle" data-cn-setup="title" maxlength="120" value="${esc(d.title)}" placeholder="Örn: Dağıtık Ödeme ve Kimlik Mimarisi...">
          </label>
          <label class="cn-mini-field">
            <span>En Fazla Tartışma / Revizyon Turu (Sonsuz Döngü Sınırı)</span>
            <select data-cn-setup="rounds">${roundOpts}</select>
          </label>
          <label class="cn-mini-field">
            <span>Konsey Özel Talimatı (isteğe bağlı)</span>
            <textarea id="cnSetupInst" data-cn-setup="instruction" rows="2" maxlength="4000" placeholder="Örn: Kesin bir sonuca varın, gereksiz uzatma yapmayın, mevcut test yapısını koruyun...">${esc(d.instruction || '')}</textarea>
          </label>
          <p class="cn-setup-note">Odayı açtığında motorlar 3B toplantı masasına oturur; ardından ne yapmak istediğini yazıp <b>Düşünmeye Başla</b> ile süreci başlatabilirsin.</p>
          <button type="button" class="primary cn-launch-btn" data-cn="launchRoom" ${canLaunch && !ui.busy ? '' : 'disabled'}>
            ${icon('zap')}
            <span>${count < MIN_PARTICIPANTS ? `En Az ${MIN_PARTICIPANTS} Motor Seçin (${count}/${MIN_PARTICIPANTS})` : `Zihin Konseyini Kur (${count} Motorla Odayı Aç)`}</span>
          </button>
        </div>
      </div>
    </div>`;
  }

  function historyHtml(s) {
    const items = list(s);
    if (!items.length) return empty('Henüz konsey oturumu yok', 'Yeni konsey kurup en az 2 motorla düşünmeye başla.', 'brain-circuit');
    return items.map(c => {
      const running = isRunning(s, c.id);
      const stats = computeStats(c);
      const active = !ui.creating && c.id === ui.selected;
      const dots = (c.participants || []).map(p => `<span class="cn-hist-dot" style="background:${ENGINE_META[p.engine]?.color || '#d3ed94'}" title="${esc(p.name)}"></span>`).join('');
      return `<div class="cn-hist-item${active ? ' is-active' : ''}" data-cn="selectCouncil" data-id="${esc(c.id)}">
        <div class="cn-hist-top">
          <strong title="${esc(c.title)}">${esc(c.title)}</strong>
          ${running ? '<i class="cn-dot is-live"></i>' : `<span class="cn-hist-pct mono">%${stats.consensusPct}</span>`}
        </div>
        <div class="cn-hist-meta">
          <span class="cn-hist-dots">${dots}</span>
          <small>${esc(PHASES[c.phase] || c.phase)} · ${esc(stamp(c.updated || c.created))}</small>
        </div>
        ${!running ? `<button type="button" class="cn-hist-del" data-cn="deleteCouncil" data-id="${esc(c.id)}" title="Oturumu sil">${icon('trash-2')}</button>` : ''}
      </div>`;
    }).join('');
  }

  function sharedFeedHtml(s, c) {
    if (!c) return '';
    const running = isMainRunning(s, c.id);
    if (!c.topic && !(c.messages || []).length) {
      return `<div class="cn-welcome">
        <div class="cn-welcome-eyebrow mono">TOPLANTI ODASI HAZIR · ${(c.participants || []).length} MOTOR MASADA</div>
        <h3>Büyük fikrini veya sistem gereksinimlerini masaya koy</h3>
        <p>Seçtiğin motorlar bu projeyi salt okunur inceleyip önce kendi bireysel planlarını çıkaracak, ardından masada tartışıp eleştirerek ortak nihai planı üretecek.</p>
        <div class="cn-starters">
          ${SAMPLE_PROMPTS.map(sp => `<button type="button" class="cn-starter-btn" data-cn="fillStarter" data-starter="${esc(sp.id)}">${icon('sparkles')}<span>${esc(sp.label)}</span></button>`).join('')}
        </div>
      </div>`;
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
          <span class="cn-badge mono">${esc(KINDS[m.kind] || m.kind)}${m.round ? ' · Tur ' + m.round : ''}</span>
          ${verdictPill}
          ${dur}
          <time class="mono">${esc(stamp(m.time))}</time>
        </header>
        <div class="cn-msg-body">${formatRichReport(m.text)}</div>
      </article>`;
    }).join('');

    const liveCards = (c.participants || []).filter(p => p.status === 'running').map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const txt = p.liveStatus?.text || 'Proje inceleniyor ve düşünülüyor...';
      const kind = p.liveStatus?.kind || 'düşünüyor';
      return `<div class="cn-live-card" data-cn="focusAgent" data-id="${esc(p.id)}" style="--msg-c:${col}">
        ${mark(p.engine)}
        <div class="cn-live-copy">
          <div class="cn-live-top"><strong>${esc(p.name)}</strong><span class="cn-badge mono">${esc(kind)}</span></div>
          <small>${esc(txt)}</small>
        </div>
        <span class="cn-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      </div>`;
    }).join('');

    const errBanner = c.error && !running
      ? `<div class="cn-warn-banner">${icon('triangle-alert')}<span>${esc(c.error)}</span></div>` : '';

    return `<div class="cn-thread">${topicCard}${msgCards}${liveCards}${errBanner}</div>`;
  }

  function compareMatrixHtml(c) {
    if (!c) return '';
    const parts = c.participants || [];
    const latestPlanBy = new Map();
    const latestReviewBy = new Map();
    for (const m of c.messages || []) {
      if (m.kind === 'plan' && m.by) latestPlanBy.set(m.by, m);
      if ((m.kind === 'review' || m.kind === 'approval') && m.by) latestReviewBy.set(m.by, m);
    }
    if (!latestPlanBy.size) {
      return empty('Karşılaştırma verisi henüz yok', 'Motorlar bireysel planlarını tamamladığında yan yana karşılaştırma kartları burada açılacak.', 'git-compare');
    }
    return `<div class="cn-compare-grid">${parts.map(p => {
      const plan = latestPlanBy.get(p.id);
      const rev = latestReviewBy.get(p.id);
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const verdict = rev?.verdict ? VERDICTS[rev.verdict] : null;
      return `<article class="cn-compare-card" style="--eng-c:${col}">
        <header>
          <div class="cn-compare-who">
            ${mark(p.engine)}
            <div>
              <strong>${esc(p.name)}</strong>
              <small class="mono">${esc(p.model || 'Varsayılan')}${p.effort ? ' · ' + esc(p.effort) : ''}</small>
            </div>
          </div>
          ${verdict ? `<span class="cn-verdict ${verdict[1]}">${esc(verdict[0])}</span>` : `<span class="cn-badge mono">${esc(PARTICIPANT_STATUS[p.status] || p.status)}</span>`}
        </header>
        <div class="cn-compare-body">
          ${plan ? formatRichReport(plan.text) : `<p class="muted">Plan henüz hazırlanmadı.</p>`}
        </div>
        <footer>
          <span class="mono">${p.tokens ? fmtTokens(p.tokens) + ' token' : '—'}</span>
          <button type="button" class="mini" data-cn="focusAgent" data-id="${esc(p.id)}">${icon('eye')}<span>Özel Zihni Aç</span></button>
        </footer>
      </article>`;
    }).join('')}</div>`;
  }

  function transferToolbarHtml(s, c) {
    const mdPathBar = c.markdownPath ? `<div class="cn-md-bar">
      <span class="cn-md-path">${icon('file-text')}<code title="${esc(c.markdownPath)}">${esc(c.markdownPath)}</code></span>
      <span class="cn-md-btns">
        <button type="button" class="mini" data-cn="revealMd">${icon('folder-open')}<span>Klasörde aç</span></button>
        <button type="button" class="mini" data-cn="copyMdPath">${icon('copy')}<span>Yolu kopyala</span></button>
      </span>
    </div>` : '';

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
        <button type="button" class="cn-xfer-btn is-chat-hi${ui.transferDrawer === 'normal' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="normal">${icon('message-square')}<span>Sohbete gönder</span></button>
        <button type="button" class="cn-xfer-btn${ui.transferDrawer === 'project' ? ' is-open' : ''}" data-cn="toggleTransfer" data-target="project">${icon('folder-output')}<span>Başka projeye gönder</span></button>
        <button type="button" class="cn-xfer-btn is-lime" data-cn="toBoard" ${c.boardTaskId ? 'disabled' : ''}>${icon('columns-3')}<span>${c.boardTaskId ? 'Görev panosunda' : 'Görev panosuna gönder'}</span></button>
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
    if (!c?.finalPlan) {
      return empty('Nihai plan henüz oluşmadı', 'Motorlar tartışmayı tamamlayıp ortak uzlaşmaya vardığında Nihai Büyük Plan ve aktarım araçları burada açılacak.', 'gavel');
    }
    return `<div class="cn-plan-wrap">
      <div class="cn-plan-head">
        <div>
          <div class="cn-plan-badges">
            <span class="cn-verdict ${c.consensus ? 'is-agree' : 'is-object'}">${c.consensus ? '%100 KONSEY ONAYLI' : 'GÖRÜŞ AYRILIKLARIYLA KAYDEDİLDİ'}</span>
            ${c.finalAt ? `<span class="mono muted">${esc(stamp(c.finalAt))}</span>` : ''}
          </div>
          <h3>${esc(c.title)}</h3>
        </div>
        <button type="button" class="mini" data-cn="openModal">${icon('eye')}<span>Tam Ekran Aç</span></button>
      </div>
      ${transferToolbarHtml(s, c)}
      <div class="cn-plan-body">${formatRichReport(c.finalPlan)}</div>
    </div>`;
  }

  function privateDrawerHtml(c, p) {
    if (!c || !p) return { head: '', body: '' };
    const meta = ENGINE_META[p.engine] || ENGINE_META.claude;
    const stLabel = PARTICIPANT_STATUS[p.status] || p.status;
    const head = `<div class="cn-priv-who">
      <div class="cn-priv-ico" style="color:${meta.color};border-color:${meta.color}55;background:${meta.color}18">${meta.svg}</div>
      <div class="clip">
        <div class="cn-priv-name-row">
          <strong>${esc(p.name)}</strong>
          <span class="cn-badge mono">${esc(stLabel)}</span>
        </div>
        <small class="mono">${esc(p.model || 'Varsayılan')}${p.effort ? ' · ' + esc(p.effort) : ''}${p.tokens ? ' · ' + fmtTokens(p.tokens) + ' tok' : ''}</small>
      </div>
    </div>
    <button type="button" class="mini" data-cn="exitFocus">${icon('chevron-left')}<span>Ortak Masaya Dön</span></button>`;

    const steps = (p.steps || []).slice(-25);
    const stepsHtml = steps.length ? `<details class="cn-priv-steps"${p.status === 'running' ? ' open' : ''}>
      <summary>${icon('activity')}<span>CLI İnceleme ve Düşünce Adımları</span><em class="mono">${steps.length}</em></summary>
      <div class="cn-priv-steps-list">${steps.map(st => `<div class="cn-priv-step">
        <span class="cn-priv-step-kind mono">${esc(st.kind || st.type || 'adım')}</span>
        <span class="cn-priv-step-txt">${esc(st.detail || st.title || '')}</span>
      </div>`).join('')}</div>
    </details>` : '';

    const ownMsgs = (c.messages || []).filter(m => m.by === p.id);
    const ownHtml = ownMsgs.map(m => `<article class="cn-priv-card is-${esc(m.kind)}">
      <header>
        <span class="cn-badge mono">${esc(KINDS[m.kind] || m.kind)}${m.round ? ' · Tur ' + m.round : ''}</span>
        ${m.verdict && VERDICTS[m.verdict] ? `<span class="cn-verdict ${VERDICTS[m.verdict][1]}">${esc(VERDICTS[m.verdict][0])}</span>` : ''}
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
      ? `<div class="cn-priv-live"><span class="cn-wave"><i></i><i></i><i></i><i></i></span><span>${esc(p.liveStatus?.text || 'Düşünüyor...')}</span></div>` : '';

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
          <div class="cn-kv"><span>Mod</span><strong>${ui.draft.protocol === 'leader' ? 'Lider + Denetim' : 'Paralel Sentez'}</strong></div>
          <div class="cn-kv"><span>Kod Yazımı</span><strong class="is-warn mono">KAPALI (Salt Okunur)</strong></div>
          <div class="cn-kv"><span>Aşama Kapısı</span><strong class="is-ok mono">${ui.draft.gateAfterPlanning ? 'AÇIK' : 'OTOMATİK'}</strong></div>
        </div>
      </div>`;
    }

    const stats = computeStats(c);
    const ctxOpts = c.contextOptions || { memory: true, decisions: true, deepInspect: true };
    const running = isMainRunning(s, c.id);

    const engineCards = (c.participants || []).map(p => {
      const col = ENGINE_META[p.engine]?.color || '#d3ed94';
      const models = modelsForEngine(s, p.engine);
      const effs = effortsFor(s, p.engine, p.model);
      const modelOpts = [`<option value="">Varsayılan</option>`, ...models.map(m => `<option value="${esc(m.id)}" ${m.id === p.model ? 'selected' : ''}>${esc(m.name || m.id)}</option>`)].join('');
      const effOpts = [`<option value="">Varsayılan</option>`, ...effs.map(e => `<option value="${esc(e)}" ${e === p.effort ? 'selected' : ''}>${esc(effortLabel(e))}</option>`)].join('');
      const isFocused = ui.focusedId === p.id;
      const locked = p.status === 'running';
      return `<div class="cn-seat-cfg${isFocused ? ' is-focused' : ''}${p.status === 'running' ? ' is-running' : ''}" style="--eng-c:${col}">
        <div class="cn-seat-cfg-top">
          <button type="button" class="cn-seat-focus-btn" data-cn="focusAgent" data-id="${esc(p.id)}" title="3B sahnede odakla ve özel zihni aç">
            <i class="cn-seat-dot"></i>
            <strong>${esc(p.name)}</strong>
            ${p.id === c.moderator ? '<em class="mono">MOD</em>' : ''}
          </button>
          <span class="cn-seat-st mono">${esc(PARTICIPANT_STATUS[p.status] || p.status)}</span>
        </div>
        ${p.status === 'running' && p.liveStatus?.text ? `<div class="cn-seat-live">${esc(p.liveStatus.text)}</div>` : ''}
        <div class="cn-seat-cfg-grid">
          <select data-cn-live="model" data-pid="${esc(p.id)}" ${locked ? 'disabled' : ''} aria-label="Model">${modelOpts}</select>
          <select data-cn-live="effort" data-pid="${esc(p.id)}" ${locked ? 'disabled' : ''} aria-label="Efor">${effOpts}</select>
        </div>
        <div class="cn-seat-telemetry mono">
          <span>${p.turns || 0} tur</span>
          <span>${p.tokens ? fmtTokens(p.tokens) + ' tok' : '0 tok'}</span>
          <span>${p.durationMs ? durationText(p.durationMs) : '—'}</span>
        </div>
      </div>`;
    }).join('');

    return `<div class="cn-status-stack">
      <div class="cn-stat-card">
        <div class="cn-stat-head"><span>Konsey Uzlaşma Skoru</span><strong class="mono is-lime">%${stats.consensusPct}</strong></div>
        <div class="cn-progress"><i style="width:${stats.consensusPct}%"></i></div>
        <div class="cn-stat-tri">
          <div><strong class="mono">${stats.ideas}</strong><small>Öneri</small></div>
          <div><strong class="mono is-warn">${stats.objections}</strong><small>İtiraz</small></div>
          <div><strong class="mono is-ok">${stats.agreements}</strong><small>Uzlaşı</small></div>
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
        <div class="cn-right-sec-title">ENJEKTE EDİLEN BAĞLAM</div>
        <label class="cn-ctx-check"><input type="checkbox" data-cn-opt="memory" ${ctxOpts.memory ? 'checked' : ''}><span>Proje Hafızası (MEMORY.md)</span></label>
        <label class="cn-ctx-check"><input type="checkbox" data-cn-opt="decisions" ${ctxOpts.decisions ? 'checked' : ''}><span>Mimari Kurallar ve Kararlar</span></label>
        <label class="cn-ctx-check"><input type="checkbox" data-cn-opt="deepInspect" ${ctxOpts.deepInspect ? 'checked' : ''}><span>Derin Kod Tabanı İncelemesi</span></label>
      </div>

      <div class="cn-stat-card cn-proto-summary">
        <div class="cn-right-sec-title">PROTOKOL ÖZETİ</div>
        <div class="cn-kv"><span>Mod</span><strong>${c.protocol === 'leader' ? 'Ana Beyin + Danışma' : 'Sıralı Sentez'}</strong></div>
        <div class="cn-kv"><span>Kod Yazımı</span><strong class="is-warn mono">KAPALI (Salt Okunur)</strong></div>
        <div class="cn-kv"><span>Tur / Sürüm</span><strong class="mono">${c.round || 0} / ${c.maxRounds}${c.planVersion ? ` · v${c.planVersion}` : ''}</strong></div>
        <label class="cn-ctx-check is-compact"><input type="checkbox" data-cn-opt="gateAfterPlanning" ${c.gateAfterPlanning ? 'checked' : ''} ${running ? 'disabled' : ''}><span>İlk plan sonrası aşama kapısı</span></label>
      </div>
    </div>`;
  }

  function updatePromptBar(s, c) {
    if (!hostEl) return;
    const scopeEl = hostEl.querySelector('#cnComposerScope');
    if (scopeEl && c) {
      const disabledCnt = (c.participants || []).reduce((sum, p) => sum + countDisabledTools(s, p.engine, p.disabled), 0);
      const protoLabel = c.protocol === 'leader' ? 'Ana Beyin Lider' : 'Bağımsız + Sıralı Sentez';
      const mdPath = c.markdownPath || c.draftMarkdownPath || '';
      const scopeSig = `${c.id}|${c.protocol}|${c.planVersion || 0}|${disabledCnt}|${c.instruction ? 1 : 0}|${mdPath}`;
      if (lastSigs.scope !== scopeSig) {
        lastSigs.scope = scopeSig;
        scopeEl.innerHTML = `<div class="cn-scope-left">
          <span class="cn-scope-pill is-proto">${icon(c.protocol === 'leader' ? 'crown' : 'git-merge')}<span>${protoLabel}</span>${c.planVersion ? `<em class="mono">v${c.planVersion}</em>` : ''}</span>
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
    const running = c ? isMainRunning(s, c.id) : false;

    if (running) {
      btn.classList.remove('primary');
      btn.classList.add('danger');
      btn.dataset.cn = 'stop';
      lbl.textContent = 'Durdur';
      inp.disabled = true;
      inp.placeholder = 'Konsey şu an aktif olarak düşünüyor ve projeyi inceliyor...';
    } else if (c?.phase === 'awaiting_debate') {
      btn.classList.add('primary');
      btn.classList.remove('danger');
      btn.dataset.cn = 'proceed';
      lbl.textContent = 'Ortak Tartışmaya Geç';
      inp.disabled = false;
      inp.placeholder = 'İstersen tartışma öncesi ek yönlendirme yaz ya da direkt "Ortak Tartışmaya Geç"e bas...';
    } else if (c && ['done', 'stopped', 'failed'].includes(c.phase) && c.topic) {
      btn.classList.add('primary');
      btn.classList.remove('danger');
      btn.dataset.cn = c.phase === 'done' ? 'reopen' : 'resume';
      lbl.textContent = c.phase === 'done' ? 'Yeniden Tartış' : 'Kaldığı Yerden Sürdür';
      inp.disabled = false;
      inp.placeholder = c.phase === 'done'
        ? 'Ek yönlendirme veya itiraz yazıp konseyi yeni bir tartışma turuna aç...'
        : 'Kaldığı yerden devam etmek için butona bas veya yeni yönlendirme yaz...';
    } else {
      btn.classList.add('primary');
      btn.classList.remove('danger');
      btn.dataset.cn = 'submitPrompt';
      lbl.textContent = 'Düşünmeye Başla';
      inp.disabled = false;
      inp.placeholder = 'Ne yapmak istediğini, hedeflerini, kısıtlarını ve vizyonunu detaylıca anlat... (Enter: başlat, Shift+Enter: yeni satır)';
    }
  }

  function syncModal(s, c) {
    const modal = hostEl?.querySelector('#cnPlanModal');
    if (!modal) return;
    if (!ui.modalOpen || !c?.finalPlan) {
      modal.hidden = true;
      return;
    }
    modal.hidden = false;
    const head = modal.querySelector('#cnPlanModalHead');
    const body = modal.querySelector('#cnPlanModalBody');
    const foot = modal.querySelector('#cnPlanModalFoot');
    const sig = `${c.id}|${c.finalAt}|${c.markdownPath}|${c.boardTaskId}|${c.notebookId}|${c.memorySavedAt}|${ui.transferDrawer}|${JSON.stringify(transferDataCache[ui.transferDrawer]?.targets?.length || 0)}`;
    if (lastSigs.modal === sig) return;
    lastSigs.modal = sig;
    head.innerHTML = `<div class="cn-modal-title-wrap">
      <div class="cn-plan-badges">
        <span class="cn-verdict ${c.consensus ? 'is-agree' : 'is-object'}">${c.consensus ? '%100 KONSEY ONAYLI' : 'ORTAK PLAN'}</span>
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
    if (hdrPhase) hdrPhase.textContent = c ? (PHASES[c.phase] || c.phase) : 'Yeni Oturum Kurulumu';
    if (hdrTitle) hdrTitle.textContent = c ? c.title : 'Zihin Konseyi';

    const hdrActions = hostEl.querySelector('#cnHeaderActions');
    if (hdrActions) {
      const running = c ? isMainRunning(s, c.id) : false;
      const actSig = `${c?.id || ''}|${c?.finalPlan ? 1 : 0}|${running ? 1 : 0}|${ui.rightOpen ? 1 : 0}|${ui.creating ? 1 : 0}`;
      if (lastSigs.hdrAct !== actSig) {
        lastSigs.hdrAct = actSig;
        hdrActions.innerHTML = [
          c?.finalPlan ? `<button type="button" class="cn-btn-plan" data-cn="openModal">${icon('circle-check')}<span>Nihai Planı Aç</span></button>` : '',
          running ? `<button type="button" class="danger mini" data-cn="stop">${icon('square')}<span>Durdur</span></button>` : '',
          `<button type="button" class="primary mini" data-cn="new">${icon('plus')}<span>Yeni Konsey</span></button>`,
          `<button type="button" class="icon-btn${ui.rightOpen ? ' is-on' : ''}" data-cn="toggleRight" title="Durum ve Bağlam panelini aç/kapat">${icon('sliders-horizontal')}</button>`
        ].join('');
      }
    }

    // History drawer
    const histPanel = hostEl.querySelector('#cnHistoryPanel');
    if (histPanel) {
      histPanel.hidden = !ui.historyOpen;
      const histList = hostEl.querySelector('#cnHistoryList');
      const hSig = items.map(x => `${x.id}:${x.updated}:${x.phase}:${isRunning(s, x.id) ? 1 : 0}`).join('|') + '|' + ui.selected + '|' + (ui.creating ? 1 : 0);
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
      // Deck height
      const deckEl = hostEl.querySelector('#cnDeck');
      if (deckEl) deckEl.style.height = `${ui.deckHeight}px`;

      // Init 3D scene lazily once the room is visible
      const canvasHost = hostEl.querySelector('#cnCanvasHost');
      if (canvasHost && !scene3D) {
        scene3D = createCouncilScene(canvasHost, {
          onSelectParticipant: pid => {
            ui.focusedId = ui.focusedId === pid ? '' : pid;
            if (ui.focusedId) ui.ctxParticipantId = ui.focusedId;
            sync(getState());
          }
        });
      }

      // Compute latest speaking/active participant for 3D choreography & subtitle
      const stats = computeStats(c);
      const msgs = c.messages || [];
      const nonSysMsgs = msgs.filter(m => m.kind !== 'system' && m.by);
      const latestMsg = nonSysMsgs.at(-1) || null;
      const runningPart = (c.participants || []).find(p => p.status === 'running') || null;
      const speakingId = runningPart ? runningPart.id : (latestMsg && Date.now() - (latestMsg.time || 0) < 25000 ? latestMsg.by : null);

      const lastVerdictBy = new Map();
      for (const m of msgs) if (m.by && m.verdict) lastVerdictBy.set(m.by, m.verdict);

      if (scene3D) {
        scene3D.syncState({
          councilId: c.id,
          participants: (c.participants || []).map(p => ({ ...p, lastVerdict: lastVerdictBy.get(p.id) || '' })),
          speakingId,
          focusedId: ui.focusedId || null,
          phase: c.phase,
          phaseLabel: PHASES[c.phase] || c.phase,
          title: c.title,
          round: c.round || 0,
          maxRounds: c.maxRounds || DEFAULT_ROUNDS,
          consensusPct: stats.consensusPct,
          consensus: Boolean(c.consensus),
          latestMessage: latestMsg,
          prevSpeakerId: nonSysMsgs.length >= 2 ? nonSysMsgs[nonSysMsgs.length - 2].by : null
        });
        scene3D.resize();
      }

      // Stage HUD
      const phaseDot = hostEl.querySelector('#cnStageDot');
      const phaseTxt = hostEl.querySelector('#cnStagePhaseText');
      if (phaseDot) phaseDot.className = 'cn-dot' + (isRunning(s, c.id) ? ' is-live' : c.phase === 'done' ? ' is-done' : c.phase === 'failed' ? ' is-err' : '');
      if (phaseTxt) phaseTxt.textContent = `${(PHASES[c.phase] || c.phase).toUpperCase()}${c.round ? ` · TUR ${c.round}/${c.maxRounds}` : ''}`;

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

      // Camera buttons
      hostEl.querySelectorAll('.cn-cam-btn').forEach(b => b.classList.toggle('is-active', b.dataset.cam === ui.cameraMode));

      // Cinematic subtitle bar
      const subEl = hostEl.querySelector('#cnSubtitle');
      if (subEl) {
        if (runningPart) {
          const col = ENGINE_META[runningPart.engine]?.color || '#d3ed94';
          subEl.hidden = false;
          subEl.querySelector('#cnSubDot').style.background = col;
          subEl.querySelector('#cnSubName').textContent = runningPart.name;
          subEl.querySelector('#cnSubTag').textContent = (runningPart.liveStatus?.kind || 'düşünüyor').toUpperCase();
          subEl.querySelector('#cnSubText').textContent = runningPart.liveStatus?.text || 'Proje dosyaları inceleniyor ve analiz hazırlanıyor...';
        } else if (latestMsg && c.phase !== 'awaiting_debate' && Date.now() - (latestMsg.time || 0) < 18000) {
          const who = (c.participants || []).find(p => p.id === latestMsg.by);
          const col = who ? (ENGINE_META[who.engine]?.color || '#d3ed94') : '#d3ed94';
          subEl.hidden = false;
          subEl.querySelector('#cnSubDot').style.background = col;
          subEl.querySelector('#cnSubName').textContent = who?.name || 'Konsey';
          subEl.querySelector('#cnSubTag').textContent = (KINDS[latestMsg.kind] || latestMsg.kind).toUpperCase();
          subEl.querySelector('#cnSubText').textContent = String(latestMsg.text || '').replace(/[#*`>_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
        } else {
          subEl.hidden = true;
        }
      }

      // Phase Gate Banner
      const gateEl = hostEl.querySelector('#cnPhaseGate');
      if (gateEl) gateEl.hidden = c.phase !== 'awaiting_debate' || isMainRunning(s, c.id);

      // Private Agent Drawer
      const privDrawer = hostEl.querySelector('#cnPrivateDrawer');
      if (privDrawer) {
        const focusedPart = ui.focusedId ? (c.participants || []).find(p => p.id === ui.focusedId) : null;
        privDrawer.hidden = !focusedPart;
        if (focusedPart) {
          const pSig = `${c.id}|${focusedPart.id}|${focusedPart.status}|${focusedPart.steps?.length || 0}|${focusedPart.liveStatus?.text || ''}|${(c.messages || []).length}|${(c.privateChats?.[focusedPart.id] || []).length}|${focusedPart.tokens}`;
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
          if (sendBtn) sendBtn.disabled = focusedPart.status === 'running' || isMainRunning(s, c.id);
        }
      }

      // Feed Tabs
      hostEl.querySelectorAll('.cn-feed-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === ui.feedTab));
      const planDot = hostEl.querySelector('#cnPlanDot');
      if (planDot) planDot.hidden = !c.finalPlan;
      const deckMeta = hostEl.querySelector('#cnDeckMeta');
      if (deckMeta) deckMeta.textContent = `${stats.totalTokens ? fmtTokens(stats.totalTokens) + ' token · ' : ''}${stats.totalTurns} tur · Uzlaşı %${stats.consensusPct}`;

      const fShared = hostEl.querySelector('#cnFeedShared');
      const fCompare = hostEl.querySelector('#cnFeedCompare');
      const fCons = hostEl.querySelector('#cnFeedConsensus');
      if (fShared) fShared.hidden = ui.feedTab !== 'shared';
      if (fCompare) fCompare.hidden = ui.feedTab !== 'compare';
      if (fCons) fCons.hidden = ui.feedTab !== 'consensus';

      const liveSig = (c.participants || []).map(p => `${p.id}:${p.status}:${p.liveStatus?.text || ''}`).join('|');
      const sharedSig = `${c.id}|${c.topic}|${c.phase}|${c.error}|${(c.messages || []).length}|${liveSig}`;
      if (fShared && ui.feedTab === 'shared' && lastSigs.shared !== sharedSig) {
        const atBottom = fShared.scrollHeight - fShared.scrollTop - fShared.clientHeight < 120;
        const prevTop = fShared.scrollTop;
        lastSigs.shared = sharedSig;
        fShared.innerHTML = sharedFeedHtml(s, c);
        fShared.scrollTop = atBottom ? fShared.scrollHeight : prevTop;
      }

      const compSig = `${c.id}|${(c.messages || []).length}|${liveSig}`;
      if (fCompare && ui.feedTab === 'compare' && lastSigs.compare !== compSig) {
        lastSigs.compare = compSig;
        fCompare.innerHTML = compareMatrixHtml(c);
      }

      const consSig = `${c.id}|${c.finalAt}|${c.consensus}|${c.markdownPath}|${c.boardTaskId}|${c.notebookId}|${c.memorySavedAt}|${ui.transferDrawer}|${(s.terminals || []).length}|${JSON.stringify(transferDataCache[ui.transferDrawer]?.targets?.length || 0)}`;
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
          ? `ctx|${c?.id || ''}|${ui.ctxParticipantId}|${c?.updated || 0}|${c?.instruction || ''}|${(c?.participants || []).map(p => `${p.id}:${p.tokens}:${p.status}:${p.turns}:${(p.disabled || []).join(';')}`).join(',')}`
          : `st|${c?.id || 'setup'}|${ui.focusedId}|${c?.updated || 0}|${c?.instruction || ''}|${c?.markdownPath || ''}|${c?.draftMarkdownPath || ''}|${c?.planVersion || 0}|${JSON.stringify(c?.contextOptions || {})}|${(c?.participants || []).map(p => `${p.id}:${p.status}:${p.model}:${p.effort}:${p.tokens}:${(p.disabled || []).join(';')}:${p.liveStatus?.text || ''}`).join(',')}|${!c ? JSON.stringify(ui.draft) : ''}`;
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
        return sync(s);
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
        ui.feedTab = 'shared';
        ui.transferDrawer = '';
        ui.historyOpen = false;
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
        ui.busy = true;
        const id = await call('councilCreate', {
          allowEmptyTopic: true,
          title: ui.draft.title,
          instruction: ui.draft.instruction,
          protocol: ui.draft.protocol,
          gateAfterPlanning: ui.draft.gateAfterPlanning,
          maxRounds: ui.draft.rounds,
          moderator: modIdx,
          participants,
          start: false
        }, 'Zihin Konseyi odası kuruldu. Fikrini yazıp Düşünmeye Başla.');
        ui.busy = false;
        if (id) {
          ui.selected = id;
          ui.creating = false;
          ui.focusedId = '';
          ui.feedTab = 'shared';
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
        if (sp && inp) { inp.value = sp.text; inp.focus(); }
        return;
      }
      case 'submitPrompt': {
        if (!c) return;
        const inp = hostEl?.querySelector('#cnPromptInput');
        const text = String(inp?.value || '').trim();
        if (!text) return toast('Önce konseyin düşüneceği konuyu yazın.');
        if (inp) inp.value = '';
        const res = await call('councilBegin', { id: c.id, topic: text }, 'Zihin Konseyi düşünmeye başladı.');
        if (res) {
          scene3D?.playReveal();
          sync(getState());
        }
        return;
      }
      case 'proceed': {
        if (!c) return;
        const inp = hostEl?.querySelector('#cnPromptInput');
        const note = String(inp?.value || '').trim();
        if (inp) inp.value = '';
        if (note) {
          await call('councilReopen', { id: c.id, note }, 'Yönlendirme eklendi, ortak tartışma başlıyor.');
        } else {
          await call('councilProceed', { id: c.id }, 'Ortak tartışma aşaması başladı.');
        }
        scene3D?.playReveal();
        return;
      }
      case 'resume':
        if (c) await call('councilStart', { id: c.id }, 'Konsey kaldığı yerden sürdürülüyor.');
        return;
      case 'reopen': {
        if (!c) return;
        const inp = hostEl?.querySelector('#cnPromptInput');
        const note = String(inp?.value || '').trim();
        if (inp) inp.value = '';
        await call('councilReopen', { id: c.id, note }, 'Konsey yeni tartışma turu için açıldı.');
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
        ui.feedTab = el.dataset.tab || 'shared';
        lastSigs.shared = lastSigs.compare = lastSigs.cons = '';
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
          `<div class="bodytext">Bu talimat bu Zihin Konseyi oturumundaki tüm motorlara iletilir. Sonsuz döngüye girmeme ve kesin sonuca ulaşma kuralı zaten varsayılan olarak etkindir; ek kurallarını buraya yazabilirsin.</div><label class="field"><span>Konsey talimatı</span><textarea name="instruction" rows="5" maxlength="4000" autofocus placeholder="Örn: Mevcut testleri bozmayın, performans ve token tasarrufunu önceliklendirin, 2 tur içinde kesin karara varın...">${esc(c.instruction || '')}</textarea></label>`,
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
      case 'toMemory':
        if (c?.finalPlan) await call('councilToMemory', { id: c.id }, 'Nihai plan Proje Hafızasına eklendi.');
        return;
      case 'toBoard':
        if (c?.finalPlan) await call('councilToBoard', { id: c.id }, 'Nihai plan Görev Panosuna eklendi.');
        return;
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
      case 'sendPlanToOpen': {
        if (!c?.finalPlan) return;
        const dest = openChatDestinations(s).find(d => d.key === el.dataset.key);
        if (!dest) return toast('Hedef oturum artık bulunamadı.');
        const payload = buildSendPayload(dest, { title: 'Konsey: ' + c.title, description: c.finalPlan, markdownPath: c.markdownPath || '' });
        const res = await call('kanbanSendToChat', payload, 'Nihai plan seçilen oturuma gönderildi.');
        if (res) {
          ui.transferDrawer = '';
          ui.modalOpen = false;
          onOpenChat?.(res.target, res.sessionId);
        }
        return;
      }
      case 'sendPlanToNew': {
        if (!c?.finalPlan) return;
        const kind = el.dataset.kind;
        const dest = kind === 'normal'
          ? { isNew: true, kind: 'normal', engine: el.dataset.engine || 'claude', model: '' }
          : { isNew: true, kind, target: el.dataset.target || '' };
        const payload = buildSendPayload(dest, { title: 'Konsey: ' + c.title, description: c.finalPlan, markdownPath: c.markdownPath || '' });
        const res = await call('kanbanSendToChat', payload, 'Yeni oturum açıldı ve nihai plan gönderildi.');
        if (res) {
          ui.transferDrawer = '';
          ui.modalOpen = false;
          onOpenChat?.(res.target, res.sessionId);
        }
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
          ui.draft.rounds = Number(t.value) || DEFAULT_ROUNDS;
        } else if (kind === 'gate') {
          ui.draft.gateAfterPlanning = Boolean(t.checked);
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
          const nextOpts = { ...(c.contextOptions || { memory: true, decisions: true, deepInspect: true }), [opt]: Boolean(t.checked) };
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

    // Alt tartışma alanı yükseklik sürükleyicisi
    const resizer = hostEl.querySelector('#cnDeckResizer');
    if (resizer) {
      resizer.addEventListener('mousedown', e => {
        e.preventDefault();
        const startY = e.clientY;
        const startH = ui.deckHeight;
        const onMove = ev => {
          ui.deckHeight = Math.max(190, Math.min(520, startH - (ev.clientY - startY)));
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
    sync(s);
  }

  function unmount() {
    if (scene3D) {
      scene3D.dispose();
      scene3D = null;
    }
    hostEl = null;
    lastSigs = {};
  }

  return { mount, sync, unmount, ui };
}

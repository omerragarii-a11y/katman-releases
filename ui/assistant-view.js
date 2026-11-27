// Katman Akıllı Asistan (DİKTE) tam sayfa stüdyosu, çerçevesiz 3B sürüklenebilir maskot,
// ekran sınırlarına tam uyumlu baloncuk/pencere, Edge-TTS seslendirme ve 3B Sanal El izleyicisi.
import { esc, icon, registry, modelsForEngine } from './shared.js';
import { MASCOTS, MASCOT_ANIMATIONS, mascotById, renderMascotAvatar } from './assistant-mascots.js';
import { playAssistantHandStep, highlightAssistantResult, hideAssistantHand } from './assistant-hand.js';
import { captureLiveUiSnapshot } from './assistant-ui-inspector.js';

export const ASST_CATEGORIES = ['Tümü', 'Görev Panosu', 'Ajan & Ekip', 'Sohbet', 'Terminal & Git', 'Hafıza & Not', 'İş & Proje', 'Yazılım', 'Kişisel', 'Diğer'];

export function formatTurnDuration(ms = 0) {
  const safe = Math.max(0, Number(ms) || 0);
  const totalSec = Math.floor(safe / 1000);
  if (totalSec < 60) {
    return `${(safe / 1000).toFixed(1)} sn`;
  }
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs} sa ${String(mins).padStart(2, '0')} dk ${String(secs).padStart(2, '0')} sn`;
  }
  return `${mins} dk ${String(secs).padStart(2, '0')} sn`;
}

function liveElapsedMsOf(ui = {}) {
  if (ui?.turnTimerRunning && ui.turnTimerStartedAt > 0) {
    return Math.max(0, Date.now() - ui.turnTimerStartedAt);
  }
  return Math.max(0, Number(ui?.turnElapsedMs) || 0);
}

function elapsedPillHtml(ms, { running = false, liveAttr = false, extraCls = '' } = {}) {
  const txt = formatTurnDuration(ms);
  return `<span class="asst-elapsed-pill mono${running ? ' is-running' : ''}${extraCls ? ' ' + extraCls : ''}"${liveAttr ? ' data-asst-elapsed' : ''} title="${running ? 'Düşünme / işlem süresi' : 'Toplam geçen süre'}">${icon('clock')}<span${liveAttr ? ' data-asst-elapsed-txt' : ''}>${esc(txt)}</span></span>`;
}

const ACTION_BADGE = {
  board_task: ['Panoya Kart', 'columns-3', 'is-board'],
  todos_to_board: ['To-Do → Pano', 'columns-3', 'is-board'],
  move_task: ['Kartı Taşı', 'arrow-right', 'is-board'],
  update_task: ['Kartı Düzenle', 'pencil', 'is-board'],
  delete_task: ['Kartı Sil', 'trash-2', 'is-danger'],
  send_task_to_chat: ['Sohbete Gönder', 'send', 'is-chat'],
  create_agent: ['Yeni Ajan', 'user-plus', 'is-agent'],
  update_agent: ['Ajanı Düzenle', 'user-cog', 'is-agent'],
  delete_agent: ['Ajanı Sil', 'user-x', 'is-danger'],
  create_team: ['Yeni Takım', 'users', 'is-agent'],
  update_team: ['Takımı Düzenle', 'users', 'is-agent'],
  delete_team: ['Takımı Sil', 'trash-2', 'is-danger'],
  create_normal_chat: ['Normal CLI Sohbet', 'messages-square', 'is-chat'],
  rename_session: ['Sohbeti Adlandır', 'pencil', 'is-chat'],
  send_chat: ['Sohbete Yaz', 'send', 'is-chat'],
  run_terminal: ['Terminal Komutu', 'terminal', 'is-term'],
  read_terminal_output: ['Terminal Çıktısı', 'terminal', 'is-term'],
  git_action: ['Git İşlemi', 'git-branch', 'is-term'],
  add_note: ['Not Defteri', 'notebook-pen', 'is-note'],
  delete_note: ['Notu Sil', 'trash-2', 'is-danger'],
  open_notebook: ['Not Defterini Aç', 'notebook-pen', 'is-nav'],
  add_memory: ['Proje Hafızası', 'brain', 'is-note'],
  open_memory: ['Hafızayı Aç', 'brain', 'is-nav'],
  office_control: ['3B Ofis Kontrol', 'layers', 'is-nav'],
  open_file: ['Dosyayı Aç', 'folder-tree', 'is-nav'],
  run_operation: ['İşlem Çalıştır', 'play', 'is-term'],
  read_operation_output: ['İşlem Çıktısı', 'terminal', 'is-term'],
  approve_decision: ['Kararı Onayla', 'check', 'is-board'],
  answer_decision: ['Kararı Yanıtla', 'git-pull-request-arrow', 'is-board'],
  refresh_quotas: ['Kotaları Yenile', 'refresh-cw', 'is-nav'],
  replay_splash: ['Açılış Animasyonu', 'sparkles', 'is-nav'],
  click_ui: ['Butona Tıkla', 'mouse-pointer-click', 'is-nav'],
  fill_ui: ['Form Doldur', 'text-cursor-input', 'is-nav'],
  close_modal: ['Pencereyi Kapat', 'x', 'is-nav'],
  switch_project: ['Proje Değiştir', 'folder-open', 'is-nav'],
  add_project: ['Proje Ekle', 'folder-plus', 'is-nav'],
  remove_project: ['Projeyi Kaldır', 'trash-2', 'is-danger'],
  navigate: ['Sayfaya Git', 'compass', 'is-nav'],
  checklist_only: ['Yapılacak Ekle', 'square-check', 'is-plan'],
  complete_todo: ['Yapılacak Tamamla', 'circle-check', 'is-plan'],
  delete_todo: ['Yapılacak Sil', 'trash-2', 'is-danger'],
  clear_completed_todos: ['Bitenleri Temizle', 'trash-2', 'is-danger'],
  sleep_assistant: ['Uykuya Geç', 'moon', 'is-nav'],
  ext_open_website: ['Web Sitesi Aç', 'globe', 'is-ext'],
  ext_web_search: ['Web’de Ara', 'search', 'is-ext'],
  ext_youtube: ['YouTube’da Aç', 'play', 'is-ext'],
  ext_open_app: ['Uygulama Aç', 'app-window', 'is-ext'],
  ext_desktop_folder: ['Masaüstü Klasör', 'folder-plus', 'is-ext'],
  ext_create_doc: ['Belge Yaz', 'file-text', 'is-ext'],
  ext_lock_screen: ['Ekranı Kilitle', 'lock', 'is-danger'],
  ext_clock: ['Saat & Tarih', 'clock', 'is-nav']
};

const EXT_CAP_DEFS = [
  { id: 'openWebsites', label: 'Web Siteleri Açma', desc: 'İzinli URL listesindeki siteleri tarayıcıda açar.' },
  { id: 'webSearch', label: 'Web’de Arama', desc: 'Google’da doğrudan arama sayfası açar.' },
  { id: 'youtubeSearch', label: 'YouTube Arama & Müzik', desc: 'YouTube’da video/müzik araması açar.' },
  { id: 'openApps', label: 'Bilgisayar Uygulamaları', desc: 'Not Defteri, Hesap Makinesi, Paint, Gezgin, Ayarlar ve eklediğin programları açar.' },
  { id: 'desktopFolder', label: 'Masaüstünde Klasör', desc: 'Masaüstünde klasör oluşturup açar.' },
  { id: 'createDocument', label: 'Belge / Word Yazma', desc: 'Verilen konuda belge üretip masaüstünde açar.' },
  { id: 'lockScreen', label: 'Ekranı Kilitleme', desc: 'Oturumu kilitler (güvenlik için varsayılan kapalı).' }
];

function mascotWakePhrases(mascotId) {
  const name = mascotById(mascotId)?.name || 'Luma';
  return [`Hey ${name}`, `Uyan ${name}`];
}

function browserMatchesWake(transcript, mascotId) {
  const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\u0307/g, '').replace(/[.,!?;:"'`()[\]{}\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
  const text = norm(transcript);
  if (!text) return '';
  const m = mascotById(mascotId);
  const mName = norm(m?.name || 'luma');
  const aliasMap = {
    luma: ['luma', 'lüma', 'lumaa', 'looma', 'loma', 'luna', 'duma'],
    zuzu: ['zuzu', 'züzu', 'züzü', 'suzu', 'zuzo', 'susu'],
    piko: ['piko', 'pico', 'piku', 'biko', 'peko', 'pigo', 'pikoo'],
    momo: ['momo', 'momu', 'mumu', 'mamo', 'momoo'],
    kibo: ['kibo', 'kipo', 'kibu', 'gibo', 'kebo', 'kibe', 'kipa', 'kivo', 'çibo', 'cibo', 'kigo', 'keyboard', 'kiboo'],
    mira: ['mira', 'mıra', 'meera', 'mera', 'miro', 'miraa'],
    nova: ['nova', 'nava', 'nuva', 'nofa', 'nowa', 'novaa'],
    taktik: ['taktik', 'tactik', 'taktık', 'takti']
  };
  const prefixAliases = { hey: ['hey', 'heyy', 'heyyy', 'ey', 'eyy', 'he'], uyan: ['uyan', 'uyann', 'uyannn'] };
  const targets = aliasMap[m?.id] || [mName];
  const phrases = mascotWakePhrases(mascotId);
  const words = text.split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (const phrase of phrases) {
      const p0 = norm(phrase).split(' ')[0];
      const pList = prefixAliases[p0] || [p0];
      for (const pAl of pList) {
        if (w.startsWith(pAl) && targets.includes(w.slice(pAl.length))) return phrase;
      }
      if (pList.includes(w) && i + 1 < words.length) {
        if (targets.includes(words[i + 1])) return phrase;
        if (i + 2 < words.length && targets.includes(words[i + 1] + words[i + 2])) return phrase;
      }
    }
  }
  return '';
}

const WATCH_MODE_OPTIONS = [
  { id: 'off', label: 'Kapalı', short: 'Kapalı', ico: 'eye-off', desc: 'Arka planda sessizce ve hızlıca uygular; el animasyonu göstermez.' },
  { id: 'normal', label: 'Normal', short: 'Normal', ico: 'hand', desc: 'İlgili sayfaya gidip ana işlemi gösterir; küçük adımları hızlıca tamamlar.' },
  { id: 'detailed', label: 'Detaylı', short: 'Detaylı', ico: 'mouse-pointer-click', desc: 'Tüm pencereleri ve formları açar, alanları tek tek yazar ve her butona görünür tıklar.' }
];

function resolveWatchMode(asst) {
  if (['off', 'normal', 'detailed'].includes(asst?.watchMode)) return asst.watchMode;
  return asst?.watchActions === false ? 'off' : 'normal';
}

function renderWatchMenu(asst, ui, { compact = false, id = 'page' } = {}) {
  const cur = resolveWatchMode(asst);
  const meta = WATCH_MODE_OPTIONS.find(o => o.id === cur) || WATCH_MODE_OPTIONS[1];
  const isOpen = ui.watchMenuOpen === id;
  const cls = `asst-pill-btn${compact ? ' is-xs' : ''}${cur === 'detailed' ? ' is-on is-detailed' : cur === 'normal' ? ' is-on' : ''}`;
  return `<div class="asst-watch-menu-wrap" data-watch-menu-id="${esc(id)}">
    <button type="button" class="${cls}" data-asst="toggleWatchMenu" data-menu-id="${esc(id)}" aria-haspopup="menu" aria-expanded="${isOpen}" title="Yaptıklarını İzle modu (${esc(meta.label)}): Kapalı, Normal veya Detaylı seç">
      ${icon(meta.ico)}
      <span>Yaptıklarını İzle: ${esc(meta.short)}</span>
      <span class="asst-watch-chev">${icon('chevron-down')}</span>
    </button>
    ${isOpen ? `<div class="asst-watch-pop" role="menu" aria-label="Yaptıklarını İzle Modu">
      <div class="asst-watch-pop-head">Yaptıklarını İzle Modu</div>
      ${WATCH_MODE_OPTIONS.map(o => `<button type="button" class="asst-watch-opt${cur === o.id ? ' is-active' : ''}" role="menuitemradio" aria-checked="${cur === o.id}" data-asst="setWatchMode" data-val="${o.id}">
        <span class="asst-watch-opt-ico">${icon(o.ico)}</span>
        <span class="asst-watch-opt-copy"><strong>${esc(o.label)}</strong><small>${esc(o.desc)}</small></span>
        ${cur === o.id ? `<span class="asst-watch-opt-chk">${icon('check')}</span>` : ''}
      </button>`).join('')}
    </div>` : ''}
  </div>`;
}

const API_PROVIDER_MODELS = {
  gemini: { label: 'Google AI Studio (Gemini)', models: ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'] },
  openai: { label: 'OpenAI (ChatGPT)', models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1', 'gpt-4o'] },
  anthropic: { label: 'Anthropic (Claude)', models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-5'] },
  custom: { label: 'Özel (OpenAI Uyumlu)', models: [] }
};

const GEMINI_VOICE_OPTIONS = [
  ['Kore', 'Kore (Gemini · Kadın · Doğal & Net)'],
  ['Aoede', 'Aoede (Gemini · Kadın · Sıcak)'],
  ['Leda', 'Leda (Gemini · Kadın · Yumuşak)'],
  ['Zephyr', 'Zephyr (Gemini · Kadın · Canlı)'],
  ['Puck', 'Puck (Gemini · Erkek · Enerjik)'],
  ['Charon', 'Charon (Gemini · Erkek · Tok)'],
  ['Fenrir', 'Fenrir (Gemini · Erkek · Güçlü)'],
  ['Orus', 'Orus (Gemini · Erkek · Dengeli)']
];

const EMA_VOICE_OPTIONS = [
  ['ema:natural', 'EMA Kadın · Doğal Türkçe (1.0x)'],
  ['ema:fast', 'EMA Kadın · Hızlı Asistan (1.14x)'],
  ['ema:calm', 'EMA Kadın · Sakin Anlatıcı (0.92x)']
];

const ANTALIA_VOICE_OPTIONS = [
  ['antalia:natural', 'Antalia Erkek · Doğal Türkçe (0.95x)'],
  ['antalia:fast', 'Antalia Erkek · Hızlı Asistan (1.10x)'],
  ['antalia:calm', 'Antalia Erkek · Sakin Anlatıcı (0.88x)']
];

const TTS_VOICE_OPTIONS = [
  ['tr-TR-EmelNeural', 'Emel (Türkçe · Kadın · Doğal)'],
  ['tr-TR-AhmetNeural', 'Ahmet (Türkçe · Erkek · Doğal)'],
  ['en-US-AvaMultilingualNeural', 'Ava (Çok Dilli TR · Kadın · Sıcak)'],
  ['en-US-AndrewMultilingualNeural', 'Andrew (Çok Dilli TR · Erkek · Akıcı)'],
  ['en-US-EmmaMultilingualNeural', 'Emma (Çok Dilli TR · Kadın · Enerjik)'],
  ['en-US-BrianMultilingualNeural', 'Brian (Çok Dilli TR · Erkek · Tok)'],
  ['fr-FR-VivienneMultilingualNeural', 'Vivienne (Çok Dilli TR · Kadın · Yumuşak)'],
  ['fr-FR-RemyMultilingualNeural', 'Remy (Çok Dilli TR · Erkek · Doğal)']
];

const TTS_RATE_OPTIONS = [
  ['+0%', 'Normal'],
  ['+10%', 'Akıcı (+%10 · Önerilen)'],
  ['+18%', 'Hızlı (+%18)'],
  ['+25%', 'Çok Hızlı (+%25)']
];

const PRIORITY_LABEL = {
  high: ['Yüksek', 'is-high'],
  medium: ['Orta', 'is-med'],
  low: ['Normal', 'is-low']
};

const DEMO_SCENARIOS = [
  'Ya bugün bayağı yoğunum ama toparlayalım. Önce görev panosuna ödeme ekranındaki API hatasını düzelt kartı açalım. Sonrasında bir tane QA ajanı oluştur, adı Selin olsun ve Claude kullansın. Bir de akşam eve geçerken filtre kahve alacağım.',
  'Kafam biraz dağınık ama şunları sırayla yapalım: proje hafızasına v1.5.2 sürümünün Akıllı Asistanla çıktığını karar olarak kaydet. Ayrıca görev panosuna mobil tasarım kontrollerini tamamla kartı ekle.'
];

const fmtDateLong = () => {
  try {
    const f = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    return f.charAt(0).toUpperCase() + f.slice(1);
  } catch {
    return new Date().toLocaleDateString('tr-TR');
  }
};

const fmtShortStamp = ts => {
  try {
    return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts || Date.now()));
  } catch {
    return '';
  }
};

const fmtTimeOnly = ts => {
  try {
    return new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts || Date.now()));
  } catch {
    return '';
  }
};

const fmtTimer = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

function currentMood(asst, ui) {
  if (ui.previewMood) return ui.previewMood;
  if (ui.liveActive || ui.liveOpen) {
    if (ui.livePhase === 'speaking' || ui.speaking) return 'talking';
    if (ui.livePhase === 'thinking') return 'thinking';
    if (ui.livePhase === 'executing') return 'working';
    if (ui.livePhase === 'listening') return 'listening';
  }
  if (ui.dockState === 'recording' || ui.dockState === 'demo') return 'listening';
  if (ui.speaking) return 'talking';
  if (ui.dockState === 'processing' || asst.status === 'analyzing') return 'thinking';
  if (ui.executing || asst.status === 'executing') return 'working';
  if (ui.justFinished) return 'happy';
  return 'idle';
}

function livePhaseLabel(phase, hasSpoken, silenceMs, liveNarration = '') {
  if (phase === 'muted') return 'Mikrofon sessize alındı';
  if (phase === 'thinking') return 'Düşünüyor ve hazırlıyor…';
  if (phase === 'executing') return liveNarration || 'İşlemler uygulanıyor…';
  if (phase === 'speaking') return 'Konuşuyor · Sözünü kesmek için konuşman yeterli';
  return hasSpoken
    ? `Seni dinliyorum… (${(silenceMs / 1000).toFixed(1)} sn susunca yanıtlar)`
    : 'Seni dinliyorum… Konuşmaya başla';
}

function renderActionChip(action) {
  const type = action?.type || 'checklist_only';
  const [label, ico, tone] = ACTION_BADGE[type] || ACTION_BADGE.checklist_only;
  return `<span class="asst-act-chip ${tone}">${icon(ico)}<span>${esc(label)}</span></span>`;
}

function renderStatusChip(status) {
  if (status === 'running') return `<span class="asst-exec-chip is-run"><i class="asst-spin-dot"></i>Uygulanıyor…</span>`;
  if (status === 'done') return `<span class="asst-exec-chip is-done">${icon('circle-check')}Uygulandı</span>`;
  if (status === 'error') return `<span class="asst-exec-chip is-err">${icon('triangle-alert')}Hata</span>`;
  return '';
}

export function assistantPageHtml(s, ui = {}) {
  const asst = { mascot: 'luma', floatingVisible: true, watchActions: true, ttsEnabled: true, geminiVoice: 'Kore', ttsVoice: 'tr-TR-EmelNeural', whisperModel: 'base', authMode: 'api', apiProvider: 'gemini', tasks: [], history: [], sessions: [], pendingPlan: null, lastReply: '', ...s?.assistant, ...ui.settingsDraft };
  const voiceEngine = (asst.voiceEngine === 'gemini' || asst.voiceEngine === 'local')
    ? asst.voiceEngine
    : ((asst.ttsEngine === 'edge' || asst.ttsEngine === 'ema') ? 'local' : 'gemini');
  const isPureGemini = voiceEngine === 'gemini';
  const ttsEngine = asst.ttsEngine || (isPureGemini ? 'gemini' : 'edge');
  const apiHints = s?.assistantApiHints || {};
  const voiceCaps = ui.voiceCaps || s?.voiceCaps || null;
  const activeMascot = mascotById(asst.mascot);
  const mood = currentMood(asst, ui);
  const tasks = Array.isArray(asst.tasks) ? asst.tasks : [];
  const sessions = Array.isArray(asst.sessions) ? asst.sessions : [];
  const pending = asst.pendingPlan || null;
  const completedCnt = tasks.filter(t => t.completed).length;
  const activeCnt = tasks.length - completedCnt;
  const pct = tasks.length ? Math.round((completedCnt / tasks.length) * 100) : 0;

  const activeCategory = ui.category || 'Tümü';
  const activeStatus = ui.statusFilter || 'all';
  const searchQuery = String(ui.search || '').trim().toLocaleLowerCase('tr');

  const counts = {};
  for (const c of ASST_CATEGORIES) counts[c] = 0;
  for (const t of tasks) {
    counts['Tümü']++;
    if (counts[t.category] !== undefined) counts[t.category]++;
    else counts['Diğer']++;
  }

  const pWeight = { high: 0, medium: 1, low: 2 };
  const filtered = tasks.filter(t => {
    if (activeCategory !== 'Tümü' && t.category !== activeCategory) return false;
    if (activeStatus === 'active' && t.completed) return false;
    if (activeStatus === 'completed' && !t.completed) return false;
    if (searchQuery) {
      const hay = `${t.title} ${t.detail || ''} ${t.category || ''} ${t.timeframe || ''}`.toLocaleLowerCase('tr');
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (!!a.completed !== !!b.completed) return a.completed ? 1 : -1;
    const pw = (pWeight[a.priority] ?? 1) - (pWeight[b.priority] ?? 1);
    if (pw !== 0) return pw;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const installedEngines = Object.entries(registry).filter(([k]) => s?.engines?.[k]?.installed);
  const selectedEngine = asst.engine || installedEngines[0]?.[0] || 'gemini';
  const availModels = modelsForEngine(s, selectedEngine);
  const selectedModel = asst.model || '';
  const authMode = asst.authMode === 'api' ? 'api' : 'subscription';
  const apiProv = API_PROVIDER_MODELS[asst.apiProvider] ? asst.apiProvider : 'gemini';
  const apiProvMeta = API_PROVIDER_MODELS[apiProv];
  const activeKeyHint = apiHints[apiProv] || '';
  const detectedApiModels = Array.isArray(s?.assistantApiModels?.[apiProv]) && s.assistantApiModels[apiProv].length
    ? s.assistantApiModels[apiProv]
    : apiProvMeta.models.map(id => ({ id, name: id }));
  const detectedCount = Array.isArray(s?.assistantApiModels?.[apiProv]) ? s.assistantApiModels[apiProv].length : 0;

  const activeSess = sessions.find(x => x.id === (ui.selectedSessionId || asst.activeSessionId)) || sessions[0] || null;
  const openSess = sessions.find(x => x.id === asst.activeSessionId && !x.closed) || null;
  const executing = Boolean(ui.executing || asst.status === 'executing');
  const execDone = pending ? (pending.items || []).filter(x => x.status === 'done').length : 0;
  const execTotal = pending ? (pending.items || []).length : 0;

  const pendingHtml = pending && execTotal > 0 ? `<section class="asst-pending-card${executing ? ' is-executing' : ''}">
    <div class="asst-pending-head">
      <div class="asst-pending-who">
        ${renderMascotAvatar(activeMascot.id, { size: 48, mood, uid: 'pg-pend' })}
        <div>
          <div class="asst-pending-eyebrow">${executing ? `Sırayla uygulanıyor · ${execDone}/${execTotal}` : `Onay bekleyen plan · ${execTotal} madde`}</div>
          <p class="asst-pending-reply">${esc(asst.lastReply || pending.summary || '')}</p>
        </div>
      </div>
      <div class="asst-pending-actions">
        ${executing
      ? `<span class="asst-exec-chip is-run"><i class="asst-spin-dot"></i>Çalışıyor (${execDone}/${execTotal})</span>`
      : `<button type="button" class="asst-btn-primary" data-asst="confirmPlan">${icon('check')}<span>Onayla ve Başla</span></button>
             <button type="button" class="asst-btn-ghost" data-asst="rejectPlan">${icon('x')}<span>Düzelt / İptal</span></button>`}
      </div>
    </div>
    ${(pending.warnings || []).length ? `<div class="asst-warn-box">${icon('triangle-alert')}<div>${pending.warnings.map(w => `<p>${esc(w)}</p>`).join('')}</div></div>` : ''}
    <ol class="asst-pending-list">
      ${(pending.items || []).map((it, idx) => `<li class="asst-pending-item is-st-${esc(it.status || 'pending')}">
        <span class="asst-step-num mono">${idx + 1}</span>
        <div class="asst-pending-copy">
          <strong>${esc(it.title)}</strong>
          ${it.detail ? `<small>${esc(it.detail)}</small>` : ''}
          ${it.resultMessage ? `<em class="asst-res-msg">${esc(it.resultMessage)}</em>` : ''}
        </div>
        <div class="asst-pending-meta">
          ${renderActionChip(it.action)}
          ${renderStatusChip(it.status)}
        </div>
      </li>`).join('')}
    </ol>
  </section>` : '';

  const dockState = ui.dockState || 'idle';
  const showCaption = dockState !== 'idle' || Boolean(ui.captionText);

  const wakeCfg = asst.wakeWord || { enabled: false, micDeviceId: '', micIndex: null };
  const wakePhrases = mascotWakePhrases(activeMascot.id);
  const extCfg = asst.externalControl || { enabled: false, allowAnyWebsite: false, capabilities: {}, allowedSites: [], customApps: [] };
  const extCaps = extCfg.capabilities || {};
  const extSites = Array.isArray(extCfg.allowedSites) ? extCfg.allowedSites : [];
  const extCustomApps = Array.isArray(extCfg.customApps) ? extCfg.customApps : [];
  const micList = Array.isArray(ui.mics) ? ui.mics : [];
  const pyMicList = Array.isArray(ui.pyMics) ? ui.pyMics : [];

  return `<div class="asst-page" data-asst-page>
    <header class="asst-topbar">
      <div class="asst-brand">
        <div class="asst-brand-mark"><i></i><i></i><i></i><i></i></div>
        <strong>AKILLI ASİSTAN</strong>
        <span class="asst-brand-sep"></span>
        <span class="asst-brand-date">${esc(fmtDateLong())}</span>
        ${isPureGemini
      ? `<span class="asst-voice-badge${s?.assistantApiHints?.gemini ? ' is-ok' : ''}" title="Saf Gemini 3 Flash direkt ses ve seçili seslendirme kategorisi">Gemini 3 Flash · Direkt Ses ${s?.assistantApiHints?.gemini ? '✓' : '—'} · ${ttsEngine === 'ema' ? (voiceCaps?.ema ? 'EMA Lightning ✓' : 'EMA Lightning') : ttsEngine === 'antalia' ? (voiceCaps?.antalia ? 'Antalia-2 Mini ✓' : 'Antalia-2 Mini') : ttsEngine === 'edge' ? (voiceCaps?.edgeTts ? 'Edge-TTS ✓' : 'Edge-TTS') : 'Gemini TTS'}</span>`
      : (voiceCaps ? `<span class="asst-voice-badge${voiceCaps.fasterWhisper && (ttsEngine === 'ema' ? voiceCaps.ema : ttsEngine === 'antalia' ? voiceCaps.antalia : voiceCaps.edgeTts) ? ' is-ok' : ''}" title="Canlı dikte ve seçili ses motorunun durumu">${voiceCaps.fasterWhisper ? (voiceCaps.cuda ? 'Faster-Whisper GPU ✓' : 'Faster-Whisper ✓') : 'Faster-Whisper —'} · ${ttsEngine === 'ema' ? (voiceCaps.ema ? 'EMA Lightning ✓' : 'EMA Lightning kurulu değil') : ttsEngine === 'antalia' ? (voiceCaps.antalia ? 'Antalia-2 Mini ✓' : 'Antalia-2 Mini kurulu değil') : ttsEngine === 'gemini' ? 'Gemini TTS' : (voiceCaps.edgeTts ? 'Edge-TTS ✓' : 'Edge-TTS —')}</span>` : '')}
      </div>
      <div class="asst-top-controls">
        <button type="button" class="asst-pill-btn is-live-cta${ui.liveActive ? ' is-live-on' : ''}" data-asst="toggleLiveVoice" title="${ui.liveActive ? 'Canlı sesli iletişimi kapat' : 'Aynı ekranda canlı sesli iletişim başlat'}">
          ${icon(ui.liveActive ? 'phone-off' : 'audio-lines')}
          <span>${ui.liveActive ? 'Canlı İletişimi Bitir' : 'Sesli İletişimi Başlat'}</span>
        </button>
        <button type="button" class="asst-pill-btn${wakeCfg.enabled ? ' is-wake-on' : ''}" data-asst="toggleWakeWord" title="Sesle uyandırmayı aç/kapat («${esc(wakePhrases[0])}» dediğinde Canlı Sesli İletişim otomatik açılır)">
          ${wakeCfg.enabled && ui.wakeListening ? '<i class="asst-wake-dot" aria-hidden="true"></i>' : icon('ear')}
          <span>Uyandırma: ${esc(wakePhrases[0])}</span>
        </button>
        <button type="button" class="asst-pill-btn${extCfg.enabled ? ' is-ext-on' : ''}" data-asst="toggleExternalControl" title="Program dışı çalışma iznini aç/kapat (web siteleri, bilgisayar uygulamaları, masaüstü klasör, belge)">
          ${icon('globe')}
          <span>Program Dışı${extCfg.enabled ? ' · Açık' : ''}</span>
        </button>
        <button type="button" class="asst-pill-btn${asst.autoExecute !== false ? ' is-on' : ''}" data-asst="toggleAutoExec" title="Açıkken canlı sesli sohbette güvenli Katman aksiyonları (pano kartı, not, hafıza, ajan, To-Do komutu) anında uygulanır">
          ${icon('zap')}
          <span>Anında Uygula</span>
        </button>
        ${renderWatchMenu(asst, ui, { compact: false, id: 'page' })}
        <select class="asst-live-sel" data-asst-cfg="watchSpeed" title="3B Sanal El izleme hızı (Çok Yavaş · Orta · Hızlı)">
          <option value="very_slow"${asst.watchSpeed === 'very_slow' ? ' selected' : ''}>El Hızı: Çok Yavaş</option>
          <option value="medium"${(!asst.watchSpeed || asst.watchSpeed === 'medium') ? ' selected' : ''}>El Hızı: Orta</option>
          <option value="fast"${asst.watchSpeed === 'fast' ? ' selected' : ''}>El Hızı: Hızlı</option>
        </select>
        <button type="button" class="asst-pill-btn${asst.ttsEnabled !== false ? ' is-on' : ''}" data-asst="toggleTts" title="Türkçe sesli yanıtı aç/kapat">
          ${icon(asst.ttsEnabled !== false ? 'volume-2' : 'volume-x')}
          <span>Sesli Yanıt</span>
        </button>
        <button type="button" class="asst-pill-btn${asst.floatingVisible !== false ? ' is-on' : ''}" data-asst="toggleFloating" title="Yüzen akıllı asistan maskotunu aç/kapat">
          ${icon(asst.floatingVisible !== false ? 'eye' : 'eye-off')}
          <span>Maskot</span>
        </button>
      </div>
    </header>

    <div class="asst-workspace">
      <section class="asst-col-main">
        ${pendingHtml}

        <div class="asst-head-row">
          <div>
            <h1>Canlı Sesli Asistan &amp; Katman Kontrolü</h1>
            <p>${isPureGemini ? 'Saf Gemini 3 Flash ile canlı sohbet et, pano/ajan/terminal yönet; istersen ayrıca To-Do List’ini de sesle düzenlet.' : 'Canlı sesli iletişim ve tek seferlik dikte ile sohbet et, Katman’ı sesle kontrol et.'}</p>
          </div>
          <button type="button" class="asst-pill-btn" data-page="todo" title="Bağımsız To-Do List (DİKTE) sayfasına git">${icon('list-todo')}<span>To-Do List’i Aç</span></button>
        </div>

        <section class="asst-side-card asst-conv-card">
          <header class="asst-side-head">
            <span class="asst-side-title"><i class="asst-dot"></i>GEÇMİŞ KONUŞMALAR VE SES KAYITLARI</span>
            <div class="asst-hist-head-r">
              ${openSess ? `<button type="button" class="asst-pill-btn is-xs" data-asst="endSession" title="Aktif ses kaydını kapatıp yeni kayıt başlat">${icon('plus')}<span>Oturumu Bitir (${esc(openSess.title)})</span></button>` : ''}
              ${sessions.length ? `<button type="button" class="asst-hist-clear" data-asst="clearSessions">Tümünü Sil</button>` : ''}
            </div>
          </header>
          <div class="asst-conv-layout">
            <div class="asst-sess-list">
              ${sessions.length
      ? sessions.map(sess => `<div class="asst-sess-row${activeSess?.id === sess.id ? ' is-active' : ''}" data-asst="selectSession" data-id="${esc(sess.id)}">
                    <div class="asst-sess-top">
                      <strong>${esc(sess.title)}${!sess.closed && sess.id === asst.activeSessionId ? ' <em class="asst-live-tag">Aktif</em>' : ''}</strong>
                      <button type="button" class="asst-hist-del" data-asst="deleteSession" data-id="${esc(sess.id)}" title="Bu kaydı sil">${icon('x')}</button>
                    </div>
                    <div class="asst-sess-meta mono">
                      <span>${esc(fmtShortStamp(sess.startedAt))}</span>
                      <span>${(sess.turns || []).length} mesaj</span>
                    </div>
                  </div>`).join('')
      : `<p class="asst-muted-txt">Konuşmaya başladığında «Ses Kaydı #1» otomatik açılır; oturumu bitirene kadar tüm soru-cevaplar tek kayıt altında saklanır.</p>`}
            </div>
            <div class="asst-sess-thread">
              ${activeSess && (activeSess.turns || []).length
      ? activeSess.turns.map(tr => `<div class="asst-turn is-${tr.role}">
                    <div class="asst-turn-head">
                      <strong>${tr.role === 'user' ? 'Sen' : esc(activeMascot.name)}</strong>
                      <span class="mono">${esc(fmtTimeOnly(tr.time))}${tr.via === 'voice' ? ' · Sesli' : ''}</span>
                      ${tr.role === 'assistant' && tr.durationMs > 0 ? elapsedPillHtml(tr.durationMs, { extraCls: 'is-xs' }) : ''}
                      ${tr.role === 'assistant' ? `<button type="button" class="asst-turn-play" data-asst="speakText" data-text="${esc(tr.text.slice(0, 600))}" title="Tekrar sesli dinle">${icon('volume-2')}</button>` : ''}
                    </div>
                    <p>${esc(tr.text)}</p>
                    ${Array.isArray(tr.actions) && tr.actions.length ? `<div class="asst-turn-acts">${tr.actions.map(ac => `<span class="asst-turn-act-tag">${esc((ACTION_BADGE[ac.type]?.[0] || 'İşlem') + ': ' + (ac.title || '').slice(0, 48))}</span>`).join('')}</div>` : ''}
                  </div>`).join('')
      : `<div class="asst-empty is-compact">
                    <div class="asst-empty-ico">${icon('audio-lines')}</div>
                    <h3>${esc(activeMascot.name)} seni dinlemeye hazır</h3>
                    <p>Alttaki mikrofonla tek seferlik sesli komut ver, «Sesli İletişimi Başlat» ile canlı konuş veya sağdan yazarak Katman’ı yönet.</p>
                  </div>`}
            </div>
          </div>
        </section>
      </section>

      <aside class="asst-col-side">
        <section class="asst-side-card" data-asst-settings>
          <header class="asst-side-head">
            <span class="asst-side-title">YAPAY ZEKÂ BAĞLANTISI &amp; SES</span>
            <div class="asst-seg is-sm">
              <button type="button" class="${authMode === 'subscription' ? 'is-active' : ''}" data-asst="setAuthMode" data-val="subscription">Abonelik (CLI)</button>
              <button type="button" class="${authMode === 'api' ? 'is-active' : ''}" data-asst="setAuthMode" data-val="api">API Anahtarı</button>
            </div>
          </header>

          ${authMode === 'subscription'
      ? `<div class="asst-cfg-grid">
                <label class="asst-field"><span>CLI Motoru</span>
                  <select data-asst-cfg="engine">
                    ${Object.entries(registry).map(([k, r]) => `<option value="${esc(k)}"${selectedEngine === k ? ' selected' : ''}>${esc(r.name)}${s?.engines?.[k]?.installed ? '' : ' (Kurulu değil)'}</option>`).join('')}
                  </select>
                </label>
                <label class="asst-field"><span>Model</span>
                  <select data-asst-cfg="model">
                    <option value="">Varsayılan</option>
                    ${availModels.map(m => `<option value="${esc(m.id)}"${selectedModel === m.id ? ' selected' : ''}>${esc(m.name || m.id)}</option>`).join('')}
                  </select>
                </label>
              </div>`
      : `<form class="asst-api-form" data-asst-api-form>
                <div class="asst-cfg-grid">
                  <label class="asst-field"><span>API Sağlayıcı</span>
                    <select name="apiProvider" data-asst-cfg="apiProvider">
                      ${Object.entries(API_PROVIDER_MODELS).map(([k, v]) => `<option value="${esc(k)}"${apiProv === k ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}
                    </select>
                  </label>
                  <label class="asst-field">
                    <span class="asst-field-head">
                      <span>Model ${detectedCount ? `<em class="asst-key-saved mono">${detectedCount} algılandı</em>` : ''}</span>
                      ${activeKeyHint ? `<button type="button" class="asst-mini-ref" data-asst="refreshApiModels" title="API anahtarının erişebildiği modelleri şimdi tara">${icon('refresh-cw')}</button>` : ''}
                    </span>
                    ${detectedApiModels.length
        ? `<select name="apiModel" data-asst-cfg="apiModel">
                          <option value="">Varsayılan (${esc(detectedApiModels[0].id)})</option>
                          ${detectedApiModels.map(m => `<option value="${esc(m.id)}"${asst.apiModel === m.id ? ' selected' : ''}>${esc(m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id)}</option>`).join('')}
                        </select>`
        : `<input type="text" name="apiModel" data-asst-cfg-text="apiModel" value="${esc(asst.apiModel || '')}" placeholder="Örn. gemini-3-flash-preview">`}
                  </label>
                </div>
                ${apiProv === 'custom' ? `<label class="asst-field"><span>Base URL</span><input type="url" name="apiBaseUrl" value="${esc(asst.apiBaseUrl || '')}" placeholder="https://openrouter.ai/api/v1"></label>` : ''}
                <label class="asst-field">
                  <span>API Anahtarı ${activeKeyHint ? `<em class="asst-key-saved mono">Kayıtlı: ${esc(activeKeyHint)}</em>` : ''}</span>
                  <div class="asst-key-row">
                    <input type="password" name="apiKey" placeholder="${activeKeyHint ? 'Değiştirmek için yeni anahtar gir…' : 'API anahtarı'}" autocomplete="off">
                  </div>
                </label>
              </form>`}

          <div class="asst-cfg-grid">
            <label class="asst-field"><span>Ses &amp; Dikte Modu</span>
              <select data-asst-cfg="voiceEngine">
                <option value="gemini"${isPureGemini ? ' selected' : ''}>Saf Gemini 3 Flash (Direkt Ses + Gemini TTS)</option>
                <option value="local"${!isPureGemini ? ' selected' : ''}>Yerel Motorlar (Faster-Whisper + EMA / Edge-TTS)</option>
              </select>
            </label>
            <label class="asst-field"><span>Sessizlik Algılama (VAD)</span>
              <select data-asst-cfg="silenceMs">
                ${[[400, '0.4 sn (Ultra Hızlı)'], [550, '0.55 sn (Hızlı · Önerilen)'], [900, '0.9 sn (Dengeli)'], [1500, '1.5 sn (Rahat)'], [2000, '2.0 sn (Uzun)']].map(([ms, lbl]) => `<option value="${ms}"${(Number(asst.silenceMs) || 550) === ms ? ' selected' : ''}>${lbl}</option>`).join('')}
              </select>
            </label>
          </div>

          <div class="asst-cfg-grid">
            <label class="asst-field"><span>Ses Kategorisi (TTS)</span>
              <select data-asst-cfg="ttsEngine">
                <option value="ema"${ttsEngine === 'ema' ? ' selected' : ''}>EMA Lightning (Yerel Türkçe · Kadın)</option>
                <option value="antalia"${ttsEngine === 'antalia' ? ' selected' : ''}>Antalia-2 Mini (Yerel Türkçe · Erkek)</option>
                <option value="edge"${ttsEngine === 'edge' ? ' selected' : ''}>Microsoft Edge-TTS (Türkçe · Kadın &amp; Erkek)</option>
                <option value="gemini"${ttsEngine === 'gemini' ? ' selected' : ''}>Gemini TTS (Bulut · API Kotalı)</option>
              </select>
            </label>
            <div class="asst-field">
              <span class="asst-field-head">
                <span>${ttsEngine === 'ema' ? 'EMA Kadın Dublaj Profili' : ttsEngine === 'antalia' ? 'Antalia Erkek Dublaj Profili' : ttsEngine === 'edge' ? 'Edge-TTS Ses Karakteri' : 'Gemini Ses Karakteri'}</span>
                <button type="button" class="asst-mini-ref" data-asst="previewVoice" title="Seçili sesi hemen dinle">${icon('volume-2')}</button>
              </span>
              ${ttsEngine === 'ema'
      ? `<select data-asst-cfg="emaVoice">
                    ${EMA_VOICE_OPTIONS.map(([id, lbl]) => `<option value="${esc(id)}"${(asst.emaVoice || 'ema:natural') === id ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                  </select>`
      : ttsEngine === 'antalia'
        ? `<select data-asst-cfg="antaliaVoice">
                      ${ANTALIA_VOICE_OPTIONS.map(([id, lbl]) => `<option value="${esc(id)}"${(asst.antaliaVoice || 'antalia:natural') === id ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                    </select>`
        : ttsEngine === 'edge'
          ? `<select data-asst-cfg="ttsVoice">
                        ${TTS_VOICE_OPTIONS.map(([id, lbl]) => `<option value="${esc(id)}"${(asst.ttsVoice || 'tr-TR-EmelNeural') === id ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                      </select>`
          : `<select data-asst-cfg="geminiVoice">
                        ${GEMINI_VOICE_OPTIONS.map(([id, lbl]) => `<option value="${esc(id)}"${(asst.geminiVoice || 'Kore') === id ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                      </select>`}
            </div>
          </div>

          ${ttsEngine !== 'gemini'
      ? `<div class="asst-cfg-grid">
                <label class="asst-field"><span>Konuşma Hızı</span>
                  <select data-asst-cfg="ttsRate">
                    ${TTS_RATE_OPTIONS.map(([val, lbl]) => `<option value="${esc(val)}"${(asst.ttsRate || '+10%') === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                  </select>
                </label>
                ${(ttsEngine === 'ema' || ttsEngine === 'antalia')
        ? `<label class="asst-field"><span>${ttsEngine === 'antalia' ? 'Antalia-2 Mini Durumu' : 'EMA Lightning Durumu'}</span>
                      <select disabled aria-label="Yerel ses motoru durumu">
                        <option>${(ttsEngine === 'antalia' ? voiceCaps?.antalia : voiceCaps?.ema) ? 'Kurulu ve Hazır · Yerel Türkçe' : 'Kurulu değil · Aşağıdan tek tıkla kur'}</option>
                      </select>
                    </label>`
        : ''}
              </div>`
      : ''}

          ${isPureGemini
      ? `${authMode !== 'api' ? `<label class="asst-field"><span>Gemini API Anahtarı ${s?.assistantApiHints?.gemini ? '<em class="asst-key-saved">Anahtar kayıtlı</em>' : ''}</span>
                <input type="password" name="dictationGeminiKey" placeholder="Gemini API anahtarı" autocomplete="off">
              </label>` : ''}
              <p class="asst-muted-txt" style="margin:6px 0 0">Ses algılama doğrudan Gemini 3 Flash ile çalışır; seslendirme seçtiğin kategoriyle (${ttsEngine === 'ema' ? 'EMA Lightning · Kadın' : ttsEngine === 'antalia' ? 'Antalia-2 Mini · Erkek' : ttsEngine === 'edge' ? 'Microsoft Edge-TTS' : 'Gemini TTS'}) yapılır.</p>`
      : `<div class="asst-cfg-grid">
                <label class="asst-field"><span>Ses Algılama (STT)</span>
                  <select disabled aria-label="Canlı ses algılama">
                    <option>Canlı · Yerel Faster-Whisper</option>
                  </select>
                </label>
                <label class="asst-field"><span>Whisper Modeli</span>
                  <select data-asst-cfg="whisperModel">
                    <option value="tiny"${asst.whisperModel === 'tiny' ? ' selected' : ''}>tiny (En Hafif)</option>
                    <option value="base"${(asst.whisperModel || 'base') === 'base' ? ' selected' : ''}>base (Hızlı &amp; Net · Önerilen)</option>
                    <option value="small"${asst.whisperModel === 'small' ? ' selected' : ''}>small (En Yüksek Türkçe)</option>
                  </select>
                </label>
              </div>
              <label class="asst-field"><span>Tek Seferlik Dikte · Gemini Flash ${s?.assistantApiHints?.gemini ? '<em class="asst-key-saved">Anahtar kayıtlı</em>' : ''}</span>
                <input type="password" name="dictationGeminiKey" placeholder="Gemini API anahtarı" autocomplete="off">
              </label>`}
          <div class="asst-settings-actions">
            <button type="button" class="asst-btn-primary is-sm" data-asst="saveVoiceSettings"${ui.savingVoiceSettings ? ' disabled' : ''}>Kaydet</button>
            ${((ttsEngine === 'ema' && !voiceCaps?.ema) || (ttsEngine === 'antalia' && !voiceCaps?.antalia)) ? `<button type="button" class="asst-btn-ghost is-sm" data-asst="installEma"${ui.installingEma ? ' disabled' : ''}>${ui.installingEma ? 'EMA &amp; Antalia kuruluyor…' : 'EMA &amp; Antalia’yı Kur'}</button>` : ''}
          </div>
        </section>

        <section class="asst-side-card">
          <header class="asst-side-head">
            <span class="asst-side-title">HIZLI METİN VEYA KOMUT</span>
            <span class="asst-model-tag mono">${esc(authMode === 'api' ? apiProvMeta.label.split(' ')[0] : (registry[selectedEngine]?.name || selectedEngine))}</span>
          </header>
          <textarea class="asst-dump-ta" data-asst-dump rows="3" placeholder="Sohbet et veya görev/komut yaz. Örn: 'Görev panosuna login hatasını ekle, sonra Selin adında QA ajanı oluştur…'">${esc(ui.dumpDraft || '')}</textarea>
          <div class="asst-dump-foot">
            <button type="button" class="asst-link-btn" data-asst="demo" data-idx="0">Örnek Sesli Senaryo →</button>
            <button type="button" class="asst-btn-primary is-sm" data-asst="analyzeDump"${dockState === 'processing' ? ' disabled' : ''}>Gönder / Ayıkla</button>
          </div>
        </section>

        <section class="asst-side-card">
          <header class="asst-side-head">
            <span class="asst-side-title">3B MASKOT STÜDYOSU</span>
            <span class="asst-model-tag">${esc(activeMascot.name)} · ${esc(activeMascot.title)}</span>
          </header>
          <div class="asst-mascot-stage">
            ${renderMascotAvatar(activeMascot.id, { size: 84, mood, uid: 'stage-main' })}
            <div class="asst-anim-pills">
              ${MASCOT_ANIMATIONS.map(a => `<button type="button" class="asst-anim-chip${(ui.previewMood || mood) === a.id ? ' is-active' : ''}" data-asst="previewMood" data-val="${esc(a.id)}" title="${esc(a.hint)}">${esc(a.label)}</button>`).join('')}
            </div>
          </div>
          <div class="asst-mascot-grid">
            ${MASCOTS.map(m => `<button type="button" class="asst-mascot-opt${m.id === activeMascot.id ? ' is-selected' : ''}" data-asst="pickMascot" data-id="${esc(m.id)}" title="${esc(m.name + ' · ' + m.tagline)}">
              ${renderMascotAvatar(m.id, { size: 46, mood: m.id === activeMascot.id ? mood : 'idle', uid: 'gal-' + m.id })}
              <strong>${esc(m.name)}</strong>
              <small>${esc(m.title)}</small>
            </button>`).join('')}
          </div>
        </section>

        <section class="asst-side-card" data-asst-wake-card>
          <header class="asst-side-head">
            <span class="asst-side-title">${icon('ear')}SESLE UYANDIRMA</span>
            <button type="button" class="asst-switch-btn is-wake${wakeCfg.enabled ? ' is-on' : ''}" data-asst="toggleWakeWord" aria-pressed="${Boolean(wakeCfg.enabled)}">
              ${wakeCfg.enabled && ui.wakeListening ? '<i class="asst-wake-dot" aria-hidden="true"></i>' : ''}
              <span>${wakeCfg.enabled ? (ui.wakeListening ? 'Açık (Dinliyor)' : 'Açık') : 'Kapalı'}</span>
            </button>
          </header>
          <p class="asst-muted-txt">Aşağıdaki ifadeler <strong>Canlı Sesli İletişim</strong>i açar. «${esc(activeMascot.name)}, uyu» veya «${esc(activeMascot.name)}, kapan» dediğinde asistan tekrar uyandırma beklemeye döner.</p>
          <div class="asst-wake-phrases" aria-label="Aktif uyandırma ifadeleri">
            ${wakePhrases.map(p => `<span class="asst-wake-chip">«${esc(p)}»</span>`).join('')}
          </div>
          <div class="asst-cfg-grid">
            <label class="asst-field">
              <span class="asst-field-head">
                <span>Mikrofon</span>
                <button type="button" class="asst-mini-ref" data-asst="refreshMics" title="Mikrofonları yenile">${icon('refresh-cw')}</button>
              </span>
              <select data-asst-wake="mic">
                <option value="">Varsayılan Sistem Mikrofonu</option>
                ${pyMicList.length
                  ? pyMicList.map(m => `<option value="py:${m.index}"${wakeCfg.micIndex === m.index ? ' selected' : ''}>${esc(m.name)}${m.isDefault ? ' (Varsayılan)' : ''}</option>`).join('')
                  : micList.map(m => `<option value="web:${esc(m.deviceId)}"${wakeCfg.micDeviceId === m.deviceId ? ' selected' : ''}>${esc(m.label || 'Mikrofon')}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="asst-wake-status-row${wakeCfg.enabled && ui.wakeListening ? ' is-live' : ''}">
            <span>${esc(ui.wakeListening
              ? `${ui.wakeSource || 'Türkçe uyandırma'} · ${ui.wakeLastHeard ? `Duyulan: «${ui.wakeLastHeard}»` : 'Bekleniyor…'}`
              : (wakeCfg.enabled && ui.wakeError) || (wakeCfg.enabled ? 'Dinleyici başlatılıyor…' : 'Uyandırma kapalı'))}</span>
            ${voiceCaps && (!voiceCaps.sounddevice || !voiceCaps.whisper)
              ? `<button type="button" class="asst-btn-ghost is-xs" data-asst="installWakeWord"${ui.installingWake ? ' disabled' : ''}>${ui.installingWake ? 'Kuruluyor…' : 'Uyandırma Desteğini Kur'}</button>`
              : ''}
          </div>
        </section>

        <section class="asst-side-card" data-asst-ext-card>
          <header class="asst-side-head">
            <span class="asst-side-title">${icon('globe')}PROGRAM DIŞI ÇALIŞABİLME &amp; İZİNLER</span>
            <button type="button" class="asst-switch-btn is-ext${extCfg.enabled ? ' is-on' : ''}" data-asst="toggleExternalControl" aria-pressed="${Boolean(extCfg.enabled)}">
              <span>${extCfg.enabled ? 'Açık' : 'Kapalı'}</span>
            </button>
          </header>
          <p class="asst-muted-txt">${extCfg.enabled
            ? 'Aktif. Aşağıdan izin verdiğin yetenekleri ve web sitelerini kullanabilir; kapalı olan bir özellik istenirse sana bunu açman gerektiğini söyler.'
            : 'Kapalı. Açtığında asistan yalnızca aşağıdan seçtiğin program dışı yetenekleri ve izinli web sitelerini kullanabilir.'}</p>

          <div class="asst-ext-grid">
            ${EXT_CAP_DEFS.map(c => {
              const on = Boolean(extCaps[c.id]);
              return `<label class="asst-ext-cap${on ? ' is-on' : ''}${!extCfg.enabled ? ' is-muted' : ''}">
                <input type="checkbox" data-asst-ext-cap="${esc(c.id)}"${on ? ' checked' : ''}>
                <span><strong>${esc(c.label)}</strong><small>${esc(c.desc)}</small></span>
              </label>`;
            }).join('')}
          </div>

          <div class="asst-ext-subhead">
            <span>İzinli Web Siteleri (${extSites.filter(x => x.enabled).length}/${extSites.length})</span>
            <label class="asst-ext-inline-chk">
              <input type="checkbox" data-asst-ext-flag="allowAnyWebsite"${extCfg.allowAnyWebsite ? ' checked' : ''}>
              <span>Listede olmayan sitelere de izin ver</span>
            </label>
          </div>
          <div class="asst-site-list">
            ${extSites.map(site => `<div class="asst-site-row${site.enabled ? '' : ' is-off'}">
              <input type="checkbox" data-asst="extToggleSite" data-id="${esc(site.id)}"${site.enabled ? ' checked' : ''} title="Bu siteyi aç/kapat">
              <strong>${esc(site.name)}</strong>
              <span class="asst-site-url mono" title="${esc(site.url)}">${esc(site.url.replace(/^https?:\/\//, ''))}</span>
              <button type="button" class="asst-hist-del" data-asst="extRemoveSite" data-id="${esc(site.id)}" title="Listeden kaldır">${icon('x')}</button>
            </div>`).join('')}
          </div>
          <form class="asst-site-add" data-asst-ext-site-form>
            <input type="text" name="siteName" placeholder="Site adı (ör. TRT)" required>
            <input type="text" name="siteUrl" placeholder="https://www.trtizle.com" required>
            <button type="submit" class="asst-btn-primary is-xs">+ Ekle</button>
          </form>

          <div class="asst-ext-subhead">
            <span>Özel Uygulamalar (${extCustomApps.length})</span>
            <small class="asst-muted-txt" style="font-size:10px">Not Defteri, Hesap Makinesi, Paint, Gezgin, Ayarlar yerleşiktir</small>
          </div>
          ${extCustomApps.length ? `<div class="asst-site-list">
            ${extCustomApps.map(app => `<div class="asst-site-row">
              <strong>${esc(app.name)}</strong>
              <span class="asst-site-url mono" title="${esc(app.target)}">${esc(app.target)}</span>
              <button type="button" class="asst-hist-del" data-asst="extRemoveApp" data-id="${esc(app.id)}" title="Uygulamayı kaldır">${icon('x')}</button>
            </div>`).join('')}
          </div>` : ''}
          <form class="asst-site-add" data-asst-ext-app-form>
            <input type="text" name="appName" placeholder="Adı (ör. VS Code)" required>
            <input type="text" name="appTarget" placeholder="code.exe veya tam yol" required>
            <button type="submit" class="asst-btn-primary is-xs">+ Ekle</button>
          </form>
        </section>
      </aside>
    </div>

    <div class="asst-dock-wrap">
      <div class="asst-dock-inner">
        ${(() => {
      const isLive = Boolean(ui.liveActive);
      const phase = ui.livePhase || 'listening';
      const silMs = Number(asst.silenceMs) || 550;
      const capVisible = isLive || showCaption;
      const capDotCls = isLive ? `is-live-${phase}` : `is-${dockState}`;
      const capTitle = isLive ? `CANLI · ${livePhaseLabel(phase, ui.liveHasSpoken, silMs, ui.liveNarration)}` : (ui.statusTitle || 'Dinleniyor');
      const capHint = isLive ? (ui.liveHasSpoken && phase === 'listening' ? `${(silMs / 1000).toFixed(1)} sn sessizlikte gönderilir` : (phase === 'speaking' ? 'Araya girersen susar' : 'Sürekli açık')) : (ui.statusHint || 'Bitirmek için durdurun');
      const capBody = isLive
        ? (ui.liveHasSpoken || ui.liveUserDraft ? (ui.liveUserDraft || 'Dinleniyor…') : (phase === 'thinking' ? 'Yanıt hazırlanıyor…' : (asst.lastReply || 'Konuşmaya başlayabilirsin…')))
        : (ui.captionText || 'Konuşmaya başlayabilirsiniz…');
      return `<div class="asst-caption-pill${capVisible ? '' : ' is-hidden'}${isLive ? ' is-live-cap' : ''}" data-asst-caption>
            <span class="asst-cap-dot ${esc(capDotCls)}"></span>
            <div class="asst-cap-body">
              <div class="asst-cap-head">
                <span data-asst-cap-title>${esc(capTitle)}</span>
                ${(ui.turnTimerRunning || ui.turnElapsedMs > 0) ? elapsedPillHtml(liveElapsedMsOf(ui), { running: Boolean(ui.turnTimerRunning), liveAttr: true, extraCls: 'is-xs' }) : ''}
                <span class="mono" data-asst-cap-hint>${esc(capHint)}</span>
              </div>
              <p data-asst-cap-text data-asst-live-interim-text>${esc(capBody)}</p>
              ${isLive ? `<div class="asst-live-silence-bar is-dock" data-asst-silence-bar${ui.liveHasSpoken && phase === 'listening' ? '' : ' hidden'}><i data-asst-silence-fill></i></div>` : ''}
            </div>
          </div>
          <div class="asst-voice-dock ${isLive ? 'is-live-dock' : 'is-' + esc(dockState)}">
            ${isLive
          ? `<button type="button" class="asst-mini-orb-btn" data-asst="liveOrbTap" title="${phase === 'speaking' ? 'Sözünü kesmek için tıkla veya konuş' : 'Hemen gönder / dinle'}" aria-label="Canlı ses küresi">
                  <canvas data-asst-orb-mini width="84" height="84"></canvas>
                </button>`
          : `<button type="button" class="asst-mic-btn is-${esc(dockState)}" data-asst="toggleVoice" aria-label="Tek seferlik sesli dikteyi başlat veya durdur" title="Tek seferlik sesli dikte">
                  ${dockState === 'recording' || dockState === 'demo'
            ? '<span class="asst-stop-sq"></span>'
            : dockState === 'processing'
              ? '<span class="asst-spinner"></span>'
              : icon('mic')}
                </button>`}
            <div class="asst-wave-box" data-asst="${isLive ? 'liveOrbTap' : 'toggleVoice'}" title="${isLive ? 'Canlı sesli iletişim aktif' : 'Tek seferlik dikte başlat / durdur'}">
              <canvas data-asst-wave="page"></canvas>
            </div>
            <div class="asst-dock-right">
              ${isLive
          ? `${ui.liveHasSpoken && phase === 'listening' ? `<button type="button" class="asst-live-ico-btn is-sm is-send" data-asst="liveCommitNow" title="Beklemeden hemen gönder">${icon('arrow-up')}</button>` : ''}
                   <button type="button" class="asst-live-ico-btn is-sm${ui.liveMuted ? ' is-muted' : ''}" data-asst="toggleLiveMute" title="${ui.liveMuted ? 'Mikrofonu aç' : 'Mikrofonu sessize al'}">${icon(ui.liveMuted ? 'mic-off' : 'mic')}</button>
                   <button type="button" class="asst-live-ico-btn is-sm" data-asst="expandLiveVoice" title="Tam ekran canlı görünüme genişlet">${icon('maximize-2')}</button>
                   <button type="button" class="asst-live-ico-btn is-sm is-end" data-asst="stopLiveVoice" title="Canlı sesli iletişimi bitir">${icon('x')}</button>`
          : `${dockState === 'recording' ? `<span class="asst-timer mono" data-asst-timer>${fmtTimer(ui.recordingSeconds || 0)}</span>` : ''}
                   ${(dockState === 'recording' || dockState === 'demo') ? `<button type="button" class="asst-cancel-btn" data-asst="cancelVoice" title="Kaydı iptal et">${icon('x')}</button>` : ''}
                   ${dockState === 'idle' ? `<span class="asst-space-kbd mono">SPACE</span>` : ''}
                   <button type="button" class="asst-live-launch" data-asst="startLiveVoice" data-tip="Sesli iletişimi başlat" aria-label="Sesli iletişimi başlat"><i></i><i></i><i></i><i></i><i></i></button>`}
            </div>
          </div>`;
    })()}
      </div>
    </div>
  </div>`;
}

export function assistantLiveOverlayHtml(s, ui = {}) {
  if (!ui.liveExpanded && !ui.liveOpen) return '';
  const asst = s?.assistant || {};
  const m = mascotById(asst.mascot);
  const mood = currentMood(asst, ui);
  const sessions = Array.isArray(asst.sessions) ? asst.sessions : [];
  const activeSess = sessions.find(x => x.id === asst.activeSessionId && !x.closed) || sessions[0] || null;
  const turns = activeSess?.turns || [];
  const pending = asst.pendingPlan || null;
  const authMode = asst.authMode === 'api' ? 'api' : 'subscription';
  const installedEngines = Object.entries(registry).filter(([k]) => s?.engines?.[k]?.installed);
  const selectedEngine = asst.engine || installedEngines[0]?.[0] || 'gemini';
  const modelLabel = authMode === 'api'
    ? (asst.apiModel || API_PROVIDER_MODELS[asst.apiProvider]?.models?.[0] || 'API')
    : (asst.model || registry[selectedEngine]?.name || selectedEngine);
  const silenceMs = Number(asst.silenceMs) || 550;
  const phase = ui.livePhase || 'listening';
  const statusText = livePhaseLabel(phase, ui.liveHasSpoken, silenceMs, ui.liveNarration);

  return `<div class="asst-live-overlay" data-asst-live-overlay role="dialog" aria-label="Canlı Sesli İletişim">
    <header class="asst-live-head">
      <div class="asst-live-id">
        ${renderMascotAvatar(m.id, { size: 42, mood, uid: 'live-hdr' })}
        <div>
          <strong>${esc(m.name)} · Canlı Sesli İletişim</strong>
          <small>${esc(activeSess ? activeSess.title : 'Yeni Ses Kaydı')} · Konuşmalar otomatik kaydedilir</small>
        </div>
        <span class="asst-live-badge"><i></i>CANLI</span>
      </div>
      <div class="asst-live-tools">
        ${renderWatchMenu(asst, ui, { compact: true, id: 'live' })}
        <select class="asst-live-sel" data-asst-cfg="watchSpeed" title="3B Sanal El izleme hızı">
          <option value="very_slow"${asst.watchSpeed === 'very_slow' ? ' selected' : ''}>Çok Yavaş</option>
          <option value="medium"${(!asst.watchSpeed || asst.watchSpeed === 'medium') ? ' selected' : ''}>Orta Hız</option>
          <option value="fast"${asst.watchSpeed === 'fast' ? ' selected' : ''}>Hızlı</option>
        </select>
        <button type="button" class="asst-pill-btn is-xs${asst.autoExecute !== false ? ' is-on' : ''}" data-asst="toggleAutoExec" title="Güvenli komutları onay sormadan anında uygula">
          ${icon('zap')}<span>Anında Uygula</span>
        </button>
        <select class="asst-live-sel" data-asst-cfg="silenceMs" title="Cümle bitişi sessizlik süresi">
          <option value="400"${silenceMs <= 450 ? ' selected' : ''}>0.4 sn</option>
          <option value="550"${silenceMs > 450 && silenceMs <= 700 ? ' selected' : ''}>0.55 sn</option>
          <option value="900"${silenceMs > 700 && silenceMs <= 1200 ? ' selected' : ''}>0.9 sn</option>
          <option value="1500"${silenceMs > 1200 && silenceMs <= 1750 ? ' selected' : ''}>1.5 sn</option>
          <option value="2000"${silenceMs > 1750 ? ' selected' : ''}>2.0 sn</option>
        </select>
        <button type="button" class="asst-pill-btn is-xs" data-asst="collapseLiveVoice" title="Sohbeti kapatmadan normal görünüme küçült">
          ${icon('minimize-2')}<span>Küçült</span>
        </button>
      </div>
    </header>

    <div class="asst-live-body">
      <div class="asst-live-feed" data-asst-live-feed>
        ${!turns.length && !ui.liveHasSpoken && !ui.liveUserDraft
      ? `<div class="asst-live-empty">
              <h2>${esc(m.name)} seni dinlemeye hazır</h2>
              <p>Normal sohbet eder gibi konuş. Cümleni bitirip ${(silenceMs / 1000).toFixed(1)} saniye sustuğunda seni hemen anlar, gerekiyorsa Katman içinde yapılacaklarını/kartlarını ekler ve Türkçe sesli yanıt verir. Konuşurken araya girersen anında susup seni dinler.</p>
            </div>`
      : turns.map(tr => {
        const isTyping = tr.role === 'assistant' && ui.liveTypingId === tr.id;
        const shownText = isTyping ? (ui.liveTypingText || '') : tr.text;
        return `<div class="asst-live-msg is-${tr.role}" data-turn-id="${esc(tr.id)}">
              <div class="asst-live-meta">
                <span>${tr.role === 'user' ? 'Sen' : esc(m.name)}</span>
                <span class="mono">${esc(fmtTimeOnly(tr.time))}</span>
                ${tr.role === 'assistant' && tr.durationMs > 0 ? elapsedPillHtml(tr.durationMs, { extraCls: 'is-xs' }) : ''}
                ${tr.role === 'assistant' ? `<button type="button" class="asst-turn-play" data-asst="speakText" data-text="${esc(tr.text.slice(0, 600))}" title="Tekrar dinle">${icon('volume-2')}</button>` : ''}
              </div>
              <div class="asst-live-bubble" ${isTyping ? 'data-asst-live-typing' : ''}>${esc(shownText)}</div>
              ${Array.isArray(tr.actions) && tr.actions.length ? `<div class="asst-live-acts">${tr.actions.map(ac => `<span class="asst-live-act-pill${ac.status === 'error' ? ' is-err' : ''}">${icon(ac.status === 'error' ? 'triangle-alert' : 'circle-check')}<span>${esc((ACTION_BADGE[ac.type]?.[0] || 'İşlem') + ': ' + (ac.title || ac.resultMessage || '').slice(0, 56))}</span></span>`).join('')}</div>` : ''}
            </div>`;
      }).join('')}

        ${(ui.liveHasSpoken || ui.liveUserDraft) && phase !== 'thinking'
      ? `<div class="asst-live-msg is-user is-interim" data-asst-live-interim>
              <div class="asst-live-meta"><span>Sen</span><span class="mono">Canlı dikte…</span></div>
              <div class="asst-live-bubble" data-asst-live-interim-text>${esc(ui.liveUserDraft || 'Dinleniyor…')}</div>
            </div>`
      : ''}

        ${pending?.items?.length ? `<div class="asst-live-pending">
          <div class="asst-pending-eyebrow">Onay bekleyen işlem (${pending.items.length}) · "Başla" veya "İptal" diyebilirsin</div>
          ${(pending.warnings || []).map(w => `<div class="asst-md-warn">${icon('triangle-alert')}<span>${esc(w)}</span></div>`).join('')}
          <div class="asst-live-pending-acts">
            <button type="button" class="asst-btn-primary is-sm" data-asst="confirmPlan">${icon('check')}<span>Onayla ve Başla</span></button>
            <button type="button" class="asst-btn-ghost is-sm" data-asst="rejectPlan">${icon('x')}<span>İptal Et</span></button>
          </div>
        </div>` : ''}
      </div>

      <div class="asst-live-orb-stage">
        <button type="button" class="asst-live-orb-btn is-${esc(phase)}" data-asst="liveOrbTap" title="${phase === 'speaking' ? 'Sözünü kesmek için tıkla veya konuş' : 'Göndermek veya dinlemeyi tetiklemek için tıkla'}" aria-label="Canlı ses küresi">
          <canvas data-asst-orb width="232" height="232"></canvas>
        </button>
        <div class="asst-live-status-row">
          <span data-asst-live-status>${esc(statusText)}</span>
          ${(ui.turnTimerRunning || ui.turnElapsedMs > 0) ? elapsedPillHtml(liveElapsedMsOf(ui), { running: Boolean(ui.turnTimerRunning), liveAttr: true }) : ''}
          <div class="asst-live-silence-bar" data-asst-silence-bar${ui.liveHasSpoken && phase === 'listening' ? '' : ' hidden'}><i data-asst-silence-fill></i></div>
        </div>
      </div>
    </div>

    <div class="asst-live-foot">
      <form class="asst-live-bar" data-asst-live-form>
        <input type="text" name="text" placeholder="Yaz veya doğrudan konuş…" autocomplete="off">
        <span class="asst-live-model-pill mono" title="Bağlı yapay zekâ modeli">${esc(String(modelLabel).slice(0, 26))}</span>
        ${ui.liveHasSpoken && phase === 'listening' ? `<button type="button" class="asst-live-ico-btn is-send" data-asst="liveCommitNow" title="Beklemeden hemen gönder">${icon('arrow-up')}</button>` : ''}
        <button type="button" class="asst-live-ico-btn${ui.liveMuted ? ' is-muted' : ''}" data-asst="toggleLiveMute" title="${ui.liveMuted ? 'Mikrofonu aç' : 'Mikrofonu sessize al'}">${icon(ui.liveMuted ? 'mic-off' : 'mic')}</button>
        <button type="button" class="asst-live-ico-btn is-end" data-asst="stopLiveVoice" title="Sesli iletişimi kapat">${icon('x')}</button>
      </form>
    </div>
  </div>`;
}

// Çerçevesiz, ekran dışına asla taşmayan bağımsız konumlandırılmış yüzen maskot + baloncuk + mini pencere + isteğe bağlı genişletilmiş canlı görünüm
export function assistantWidgetHtml(s, ui = {}) {
  const asst = s?.assistant || { mascot: 'luma', floatingVisible: true, tasks: [], pendingPlan: null, lastReply: '' };
  const isLive = Boolean(ui.liveActive);
  const isExpanded = Boolean(ui.liveExpanded || ui.liveOpen);
  if (asst.floatingVisible === false && !isExpanded && !isLive) return '';
  if (isExpanded) {
    return `<div class="asst-layer" id="smartAssistantWidget">${assistantLiveOverlayHtml(s, ui)}</div>`;
  }
  const m = mascotById(asst.mascot);
  const mood = currentMood(asst, ui);
  const dockState = ui.dockState || 'idle';
  const phase = ui.livePhase || 'listening';
  const silMs = Number(asst.silenceMs) || 550;
  const pending = asst.pendingPlan;
  const items = pending?.items?.length ? pending.items : (asst.tasks || []).slice(0, 6);
  const hasPending = Boolean(pending?.items?.length);
  const executing = Boolean(ui.executing || asst.status === 'executing' || (isLive && phase === 'executing'));
  const execDone = hasPending ? pending.items.filter(x => x.status === 'done').length : 0;
  const badgeCount = hasPending ? pending.items.length : (asst.tasks || []).filter(t => !t.completed).length;
  const sessions = Array.isArray(asst.sessions) ? asst.sessions : [];
  const activeSess = sessions.find(x => x.id === asst.activeSessionId && !x.closed) || sessions[0] || null;
  const recentTurns = (activeSess?.turns || []).slice(-5);
  const lastAsstDurationMs = [...(activeSess?.turns || [])].reverse().find(t => t.role === 'assistant' && t.durationMs > 0)?.durationMs || 0;
  const bubbleElapsedRunning = Boolean(ui.turnTimerRunning);
  const bubbleElapsedMs = bubbleElapsedRunning ? liveElapsedMsOf(ui) : (Number(ui.turnElapsedMs) || lastAsstDurationMs);

  const bubbleMsg = isLive
    ? (executing
      ? (ui.liveNarration || `Maddeleri sırayla uyguluyorum (${execDone}/${pending?.items?.length || 0})…`)
      : (ui.liveHasSpoken || ui.liveUserDraft
        ? (ui.liveUserDraft || 'Seni dinliyorum…')
        : (phase === 'thinking'
          ? 'Düşünüyor ve yanıt hazırlıyor…'
          : (asst.lastReply || 'Canlı sesli iletişim açık. Konuşmaya başlayabilirsin…'))))
    : dockState === 'recording'
      ? (ui.captionText && ui.captionText !== 'Konuşmaya başlayabilirsiniz…' ? ui.captionText : 'Seni dinliyorum… Konuşman bitince durdur.')
      : dockState === 'processing'
        ? 'Ses kaydın alındı. Gemini Flash inceliyor…'
        : executing
          ? (ui.liveNarration || `Maddeleri sırayla uyguluyorum (${execDone}/${pending?.items?.length || 0})…`)
          : ui.revising
            ? 'Sorun ne? İsteğinde neyi değiştirmemi veya düzeltmemi istersin? Sesle ya da yazarak anlat.'
            : (ui.bubbleOpen || hasPending ? (asst.lastReply || '') : '');

  const showBubble = Boolean(bubbleMsg) && !ui.open && (ui.bubbleOpen || isLive || dockState !== 'idle' || hasPending || executing || ui.revising);
  const fabStyle = Number.isFinite(ui.posX) && Number.isFinite(ui.posY)
    ? `left:${ui.posX}px;top:${ui.posY}px;right:auto;bottom:auto;`
    : 'right:22px;bottom:22px;';

  return `<div class="asst-layer" id="smartAssistantWidget">
    <button type="button" class="asst-fab${dockState === 'recording' ? ' is-rec' : ''}${isLive ? ' is-live' : ''}${hasPending ? ' has-plan' : ''}" data-asst-fab style="${fabStyle}" title="${esc(m.name + ' · Akıllı Asistan (Tıkla: aç, Sürükle: taşı, Sağ tık: menü)')}" aria-label="Akıllı Asistan">
      ${renderMascotAvatar(m.id, { size: 70, mood, uid: 'fab' })}
      ${isLive ? `<em class="asst-fab-live-dot" title="Canlı sesli iletişim açık"></em>` : (badgeCount > 0 ? `<em class="asst-fab-badge mono">${badgeCount}</em>` : '')}
    </button>

    ${showBubble ? `<div class="asst-speech-bubble asst-pop-anchor${hasPending ? ' is-confirm' : ''}${isLive ? ' is-live-bub' : ''}" data-asst-popover="bubble">
      <div class="asst-bubble-head">
        <strong>${esc(m.name)}</strong>
        ${isLive ? `<span class="asst-live-mini-tag">CANLI</span>` : ''}
        ${(bubbleElapsedRunning || bubbleElapsedMs > 0) ? elapsedPillHtml(bubbleElapsedMs, { running: bubbleElapsedRunning, liveAttr: true, extraCls: 'is-xs' }) : ''}
        ${hasPending ? `<span class="mono">${pending.items.length} madde</span>` : ''}
        ${isLive ? `<button type="button" class="asst-bubble-x" data-asst="toggleLiveMute" title="${ui.liveMuted ? 'Mikrofonu aç' : 'Mikrofonu sessize al'}">${icon(ui.liveMuted ? 'mic-off' : 'mic')}</button>
          <button type="button" class="asst-bubble-x" data-asst="expandLiveVoice" title="Tam ekran canlı görünüme genişlet">${icon('maximize-2')}</button>
          <button type="button" class="asst-bubble-x" data-asst="stopLiveVoice" title="Canlı iletişimi bitir">${icon('x')}</button>`
        : `${ui.speaking ? `<button type="button" class="asst-bubble-x" data-asst="stopSpeech" title="Sesi durdur">${icon('volume-x')}</button>` : ''}
             <button type="button" class="asst-bubble-x" data-asst="dismissBubble" title="Balonu gizle">${icon('x')}</button>`}
      </div>
      <p${isLive ? ' data-asst-live-interim-text' : ''}>${esc(bubbleMsg)}</p>
      ${isLive ? `<div class="asst-bub-live-foot">
        <small data-asst-live-status>${esc(livePhaseLabel(phase, ui.liveHasSpoken, silMs, ui.liveNarration))}</small>
        <div class="asst-live-silence-bar is-mini" data-asst-silence-bar${ui.liveHasSpoken && phase === 'listening' ? '' : ' hidden'}><i data-asst-silence-fill></i></div>
      </div>` : ''}
      ${dockState === 'recording' ? `<div class="asst-mini-wave-pill"><canvas data-asst-wave="mini"></canvas><span class="mono" data-asst-timer>${fmtTimer(ui.recordingSeconds || 0)}</span><button type="button" class="asst-mw-stop" data-asst="toggleVoice" title="Bitir ve analiz et">${icon('square')}</button></div>` : ''}
      ${hasPending && !executing ? `<div class="asst-bubble-acts">
        <button type="button" class="asst-b-ok" data-asst="confirmPlan" title="Onayla ve sırayla başlat">${icon('check')}<span>Başla</span></button>
        <button type="button" class="asst-b-no" data-asst="rejectPlan" title="Reddet / düzelt">${icon('x')}<span>Düzelt</span></button>
        <button type="button" class="asst-b-mic" data-asst="toggleVoice" title="Sesle 'Başla' de veya düzelt">${icon('mic')}</button>
        <button type="button" class="asst-b-open" data-asst="toggleMiniDrawer" title="Maddeleri gör">${icon('list-checks')}</button>
      </div>` : ''}
    </div>` : ''}

    ${ui.open ? `<div class="asst-mini-drawer asst-pop-anchor${isLive ? ' is-live-drawer' : ''}" data-asst-popover="drawer" role="dialog" aria-label="Akıllı Asistan">
      <header class="asst-md-head">
        <div class="asst-md-id">
          ${renderMascotAvatar(m.id, { size: 38, mood, uid: 'md-hdr' })}
          <div><strong>${esc(m.name)}</strong><small>${isLive ? 'Canlı Sesli İletişim · Açık' : esc(m.title)}</small></div>
        </div>
        <div class="asst-md-tools">
          ${(() => {
            const wm = resolveWatchMode(asst);
            const lbl = wm === 'detailed' ? 'Detaylı' : wm === 'normal' ? 'Normal' : 'Kapalı';
            return `<button type="button" class="asst-md-ico${wm === 'detailed' ? ' is-on is-detailed' : wm === 'normal' ? ' is-on' : ''}" data-asst="toggleWatch" title="Yaptıklarını İzle: ${lbl} (tıkla: Kapalı / Normal / Detaylı)">${icon(wm === 'off' ? 'eye-off' : wm === 'detailed' ? 'mouse-pointer-click' : 'hand')}</button>`;
          })()}
          <button type="button" class="asst-md-ico${asst.ttsEnabled !== false ? ' is-on' : ''}" data-asst="toggleTts" title="Sesli Yanıt">${icon(asst.ttsEnabled !== false ? 'volume-2' : 'volume-x')}</button>
          <button type="button" class="asst-md-ico" data-asst="${isLive ? 'expandLiveVoice' : 'openFullPage'}" title="${isLive ? 'Tam ekran canlı görünüme genişlet' : 'Akıllı Asistan sayfasını aç'}">${icon('maximize-2')}</button>
          <button type="button" class="asst-md-ico" data-asst="toggleMiniDrawer" title="Küçült">${icon('minus')}</button>
        </div>
      </header>

      ${isLive
        ? `<div class="asst-md-live-strip">
            <button type="button" class="asst-mini-orb-btn is-xs" data-asst="liveOrbTap" title="${phase === 'speaking' ? 'Sözünü kesmek için tıkla veya konuş' : 'Dinle / Gönder'}">
              <canvas data-asst-orb-mini width="72" height="72"></canvas>
            </button>
            <div class="asst-md-live-info">
              <strong data-asst-live-status>${esc(livePhaseLabel(phase, ui.liveHasSpoken, silMs, ui.liveNarration))}</strong>
              ${(bubbleElapsedRunning || bubbleElapsedMs > 0) ? elapsedPillHtml(bubbleElapsedMs, { running: bubbleElapsedRunning, liveAttr: true, extraCls: 'is-xs' }) : ''}
              <div class="asst-live-silence-bar is-mini" data-asst-silence-bar${ui.liveHasSpoken && phase === 'listening' ? '' : ' hidden'}><i data-asst-silence-fill></i></div>
            </div>
            <div class="asst-md-live-btns">
              ${ui.liveHasSpoken && phase === 'listening' ? `<button type="button" class="asst-live-ico-btn is-xs is-send" data-asst="liveCommitNow" title="Hemen gönder">${icon('arrow-up')}</button>` : ''}
              <button type="button" class="asst-live-ico-btn is-xs${ui.liveMuted ? ' is-muted' : ''}" data-asst="toggleLiveMute" title="${ui.liveMuted ? 'Mikrofonu aç' : 'Mikrofonu sessize al'}">${icon(ui.liveMuted ? 'mic-off' : 'mic')}</button>
              <button type="button" class="asst-live-ico-btn is-xs is-end" data-asst="stopLiveVoice" title="Canlı iletişimi bitir">${icon('x')}</button>
            </div>
          </div>
          <div class="asst-md-live-chat" data-asst-live-feed>
            ${recentTurns.length
          ? recentTurns.map(tr => `<div class="asst-md-turn is-${tr.role}">
                  <div class="asst-md-turn-head">
                    <span class="asst-md-turn-who">${tr.role === 'user' ? 'Sen' : esc(m.name)}</span>
                    ${tr.role === 'assistant' && tr.durationMs > 0 ? elapsedPillHtml(tr.durationMs, { extraCls: 'is-xs' }) : ''}
                  </div>
                  <p>${esc(tr.text)}</p>
                </div>`).join('')
          : `<p class="asst-muted-txt">Konuşmaya başla; seni dinleyip Türkçe sesli cevap vereceğim.</p>`}
            ${(ui.liveHasSpoken || ui.liveUserDraft) && phase !== 'thinking'
          ? `<div class="asst-md-turn is-user is-interim" data-asst-live-interim>
                  <span class="asst-md-turn-who">Sen · Dinleniyor</span>
                  <p data-asst-live-interim-text>${esc(ui.liveUserDraft || 'Dinleniyor…')}</p>
                </div>`
          : ''}
          </div>`
        : `<div class="asst-md-bubble">
            <p>${esc(bubbleMsg || asst.lastReply || 'Mikrofona basıp sohbet edebilir veya yapmak istediklerini anlatabilirsin.')}</p>
            ${(pending?.warnings || []).length ? `<div class="asst-md-warn">${icon('triangle-alert')}<span>${esc(pending.warnings[0])}</span></div>` : ''}
          </div>
          ${dockState === 'recording' || dockState === 'processing' || dockState === 'demo'
          ? `<div class="asst-mini-wave-pill is-in-drawer">
                <canvas data-asst-wave="mini"></canvas>
                ${dockState === 'recording' ? `<span class="mono" data-asst-timer>${fmtTimer(ui.recordingSeconds || 0)}</span>` : ''}
                ${dockState === 'recording'
            ? `<button type="button" class="asst-mw-stop" data-asst="toggleVoice" title="Durdur ve analiz et">${icon('square')}</button>
                     <button type="button" class="asst-mw-cancel" data-asst="cancelVoice" title="İptal">${icon('x')}</button>`
            : `<span class="asst-spinner is-sm"></span>`}
              </div>`
          : `<div class="asst-md-talk-bar">
                <button type="button" class="asst-talk-cta is-live" data-asst="startLiveVoice">${icon('audio-lines')}<span>Canlı Sesli İletişim</span></button>
                <button type="button" class="asst-talk-cta is-sec" data-asst="toggleVoice" title="Tek seferlik sesli dikte">${icon('mic')}</button>
              </div>`}`}

      <form class="asst-md-input-row" data-asst-mini-form>
        <input type="text" name="text" placeholder="${ui.revising ? 'Neyi düzelteyim? Yazıp Enter’a bas…' : 'Veya yazarak sohbet et / komut ver…'}" autocomplete="off">
        <button type="submit" title="Gönder">${icon('arrow-up')}</button>
      </form>

      ${items.length && !isLive ? `<div class="asst-md-list-wrap">
        <div class="asst-md-list-head">
          <span>${hasPending ? (executing ? `Uygulanıyor (${execDone}/${pending.items.length})` : `Çıkarılan maddeler (${pending.items.length})`) : `Son plan (${items.length})`}</span>
          ${hasPending && !executing ? `<div class="asst-md-confirm">
            <button type="button" class="asst-b-ok" data-asst="confirmPlan">${icon('check')}<span>Başla</span></button>
            <button type="button" class="asst-b-no" data-asst="rejectPlan">${icon('x')}</button>
          </div>` : ''}
        </div>
        <ol class="asst-md-list">
          ${items.map((it, i) => `<li class="asst-md-item is-st-${esc(it.status || it.execStatus || (it.completed ? 'done' : 'pending'))}">
            <span class="asst-md-num mono">${i + 1}</span>
            <div class="asst-md-copy">
              <strong>${esc(it.title)}</strong>
              <div class="asst-md-tags">${renderActionChip(it.action)}${renderStatusChip(it.status || it.execStatus)}</div>
            </div>
          </li>`).join('')}
        </ol>
      </div>` : ''}
      ${isLive && hasPending && !executing ? `<div class="asst-live-pending is-compact">
        <div class="asst-pending-eyebrow">Onay bekleniyor (${pending.items.length})</div>
        <div class="asst-live-pending-acts">
          <button type="button" class="asst-b-ok" data-asst="confirmPlan">${icon('check')}<span>Başla</span></button>
          <button type="button" class="asst-b-no" data-asst="rejectPlan">${icon('x')}<span>İptal</span></button>
        </div>
      </div>` : ''}
    </div>` : ''}

    ${ui.ctxMenu ? `<div class="asst-ctx-menu asst-pop-anchor" data-asst-popover="menu" role="menu">
      <button type="button" role="menuitem" data-asst="toggleLiveVoice">${icon('audio-lines')}<span>${isLive ? 'Canlı Sesli İletişimi Bitir' : 'Canlı Sesli İletişimi Başlat'}</span></button>
      <button type="button" role="menuitem" data-asst="ctxTalk">${icon('mic')}<span>Tek Seferlik Dikte</span></button>
      <button type="button" role="menuitem" data-asst="toggleWatch">${icon('hand')}<span>İzleme Modu: ${resolveWatchMode(asst) === 'detailed' ? 'Detaylı' : resolveWatchMode(asst) === 'normal' ? 'Normal' : 'Kapalı'}</span></button>
      <button type="button" role="menuitem" data-asst="openFullPage">${icon('layout-dashboard')}<span>Asistan Sayfasını Aç</span></button>
      <button type="button" role="menuitem" data-asst="toggleFloating">${icon('eye-off')}<span>Küçük Görünümü Kapat</span></button>
    </div>` : ''}
  </div>`;
}

export function createAssistantController({ getState, setState, api, toast, errorMsg, goPage, isAssistantPage, renderPage, getCurrentPage, runUiEffect }) {
  const posSaved = (() => {
    try { return JSON.parse(localStorage.getItem('katman-asst-pos') || 'null'); } catch { return null; }
  })();

  const ui = {
    open: false,
    bubbleOpen: false,
    ctxMenu: false,
    watchMenuOpen: '',
    revising: false,
    justFinished: false,
    speaking: false,
    executing: false,
    liveNarration: '',
    previewMood: '',
    voiceCaps: null,
    dockState: 'idle',
    recordingSeconds: 0,
    statusTitle: 'Dinleniyor',
    statusHint: 'Bitirmek için durdurun veya SPACE',
    captionText: '',
    category: 'Tümü',
    statusFilter: 'all',
    search: '',
    dumpDraft: '',
    selectedSessionId: '',
    posX: Number.isFinite(posSaved?.x) ? posSaved.x : null,
    posY: Number.isFinite(posSaved?.y) ? posSaved.y : null,
    // Birleşik Canlı Sesli İletişim durumları (aynı ekranda çalışır, Genişlet ile isteğe bağlı tam ekran olur)
    liveActive: false,
    liveExpanded: false,
    livePhase: 'listening', // 'listening' | 'thinking' | 'speaking' | 'executing' | 'muted'
    liveMuted: false,
    liveHasSpoken: false,
    liveUserDraft: '',
    liveTypingId: '',
    liveTypingText: ''
  };

  let audioContext = null, analyser = null, micStream = null, mediaRecorder = null;
  let audioChunks = [], timerInterval = null, demoInterval = null;
  let apiKeyDraft = '', dictationKeyDraft = '';
  let isCancelled = false, rafId = 0, freqData = null;
  let speechToken = 0;
  // Gerçek zamanlı akışlı ilk-cümle paralel TTS kuyruğu
  let activeStreamToken = '', streamQueue = [], streamPlaying = false, streamStarted = false, streamSpeechTok = 0;
  let streamDrainResolvers = [];
  // Canlı sesli sohbet PCM / VAD / Barge-in / Typewriter kaynakları
  let liveAudioCtx = null, liveMicStream = null, liveAnalyser = null, liveProcessor = null, liveMuteGain = null;
  let liveSessionGen = 0, liveStarting = false;
  let preRollRing = [], preRollSamples = 0;
  let liveUtteranceChunks = [], liveUtteranceSamples = 0;
  let liveNoiseFloor = 0.012, liveMicRms = 0, liveSmoothAmp = 0.08;
  let liveSpeechFrames = 0, liveBargeFrames = 0;
  let liveSpeechStartAt = 0, liveLastSpeechAt = 0, liveSpeakStartedAt = 0;
  let liveInterimBusy = false, liveLastInterimAt = 0, liveTypewriterTimer = null;
  const PRE_ROLL_MAX_SAMPLES = 8000; // 500ms @ 16kHz
  const smoothPage = new Float32Array(48).fill(0.08);
  const smoothMini = new Float32Array(12).fill(0.18);

  const root = () => document.getElementById('assistantRoot');

  // Baloncuk, mini pencere ve sağ-tık menüsünü ekran sınırları içine milimetrik olarak hizala!
  function positionPopovers() {
    const wrap = document.getElementById('smartAssistantWidget');
    const fab = wrap?.querySelector('[data-asst-fab]');
    if (!wrap || !fab) return;
    const vw = window.innerWidth, vh = window.innerHeight, pad = 12;

    // Maskotun kendisini de ekran boyut değişiminde dışarı taşmayacak şekilde sınırla
    if (Number.isFinite(ui.posX) && Number.isFinite(ui.posY)) {
      const cx = Math.max(pad, Math.min(vw - 82, ui.posX));
      const cy = Math.max(pad, Math.min(vh - 82, ui.posY));
      if (cx !== ui.posX || cy !== ui.posY) {
        ui.posX = cx; ui.posY = cy;
        fab.style.left = cx + 'px'; fab.style.top = cy + 'px';
      }
    }

    const fr = fab.getBoundingClientRect();
    const fabCx = fr.left + fr.width / 2;
    const openAbove = fr.top > vh * 0.42;

    for (const pop of wrap.querySelectorAll('[data-asst-popover]')) {
      const pr = pop.getBoundingClientRect();
      const pw = pr.width || 320;
      const ph = pr.height || 200;

      // Yatayda ekran sınırları içinde tut (sağ taraftaysa sağa, soldaysa sola hizala, asla taşmasın)
      let left = fabCx > vw / 2 ? (fr.right - pw) : fr.left;
      left = Math.max(pad, Math.min(vw - pw - pad, left));

      // Dikeyde boş olan tarafa (üst veya alt) yerleştir ve max-height'ı ekrana uydur
      let top, maxH;
      if (openAbove) {
        maxH = Math.max(180, fr.top - pad * 2);
        const effH = Math.min(ph, maxH);
        top = Math.max(pad, fr.top - effH - 12);
        pop.classList.remove('is-below');
        pop.classList.add('is-above');
      } else {
        maxH = Math.max(180, vh - fr.bottom - pad * 2);
        top = Math.min(vh - pad - Math.min(ph, maxH), fr.bottom + 12);
        pop.classList.remove('is-above');
        pop.classList.add('is-below');
      }
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
      pop.style.maxHeight = Math.round(maxH) + 'px';
      // Baloncuk okunu tam maskotun merkezine hizala
      const tailX = Math.max(20, Math.min(pw - 24, Math.round(fabCx - left)));
      pop.style.setProperty('--tail-x', tailX + 'px');
    }
  }

  function patchLiveOverlayInPlace(overlayEl, s, curUi) {
    const tpl = document.createElement('template');
    tpl.innerHTML = assistantLiveOverlayHtml(s, curUi);
    const next = tpl.content.querySelector('[data-asst-live-overlay]');
    if (!next) return false;

    const curId = overlayEl.querySelector('.asst-live-id');
    const nextId = next.querySelector('.asst-live-id');
    if (curId && nextId && curId.innerHTML !== nextId.innerHTML) curId.innerHTML = nextId.innerHTML;

    const curTools = overlayEl.querySelector('.asst-live-tools');
    const nextTools = next.querySelector('.asst-live-tools');
    if (curTools && nextTools && !curTools.contains(document.activeElement) && curTools.innerHTML !== nextTools.innerHTML) {
      curTools.innerHTML = nextTools.innerHTML;
    }

    const curFeed = overlayEl.querySelector('[data-asst-live-feed]');
    const nextFeed = next.querySelector('[data-asst-live-feed]');
    if (curFeed && nextFeed && curFeed.innerHTML !== nextFeed.innerHTML) {
      const nearBottom = (curFeed.scrollHeight - curFeed.scrollTop - curFeed.clientHeight) < 120;
      curFeed.innerHTML = nextFeed.innerHTML;
      if (nearBottom) curFeed.scrollTop = curFeed.scrollHeight;
    }

    // Canlı ses küresinin <canvas data-asst-orb> öğesini ASLA yok etme — sadece sınıf/başlık güncelle
    const curOrbBtn = overlayEl.querySelector('.asst-live-orb-btn');
    const nextOrbBtn = next.querySelector('.asst-live-orb-btn');
    if (curOrbBtn && nextOrbBtn) {
      if (curOrbBtn.className !== nextOrbBtn.className) curOrbBtn.className = nextOrbBtn.className;
      if (curOrbBtn.title !== nextOrbBtn.title) curOrbBtn.title = nextOrbBtn.title;
    }

    const curStatus = overlayEl.querySelector('[data-asst-live-status]');
    const nextStatus = next.querySelector('[data-asst-live-status]');
    if (curStatus && nextStatus && curStatus.textContent !== nextStatus.textContent) {
      curStatus.textContent = nextStatus.textContent;
    }

    const curBar = overlayEl.querySelector('[data-asst-silence-bar]');
    const nextBar = next.querySelector('[data-asst-silence-bar]');
    if (curBar && nextBar) {
      const wantHidden = nextBar.hasAttribute('hidden');
      if (curBar.hidden !== wantHidden) curBar.hidden = wantHidden;
    }

    // Alt çubuktaki <input name="text"> öğesine dokunmadan yalnız dinamik butonları ve model etiketini güncelle
    const curForm = overlayEl.querySelector('[data-asst-live-form]');
    const nextForm = next.querySelector('[data-asst-live-form]');
    if (curForm && nextForm) {
      const curPill = curForm.querySelector('.asst-live-model-pill');
      const nextPill = nextForm.querySelector('.asst-live-model-pill');
      if (curPill && nextPill && curPill.textContent !== nextPill.textContent) curPill.textContent = nextPill.textContent;

      const curMute = curForm.querySelector('[data-asst="toggleLiveMute"]');
      const nextMute = nextForm.querySelector('[data-asst="toggleLiveMute"]');
      if (curMute && nextMute) {
        if (curMute.className !== nextMute.className) curMute.className = nextMute.className;
        if (curMute.title !== nextMute.title) curMute.title = nextMute.title;
        if (curMute.innerHTML !== nextMute.innerHTML) curMute.innerHTML = nextMute.innerHTML;
      }

      const curSend = curForm.querySelector('[data-asst="liveCommitNow"]');
      const nextSend = nextForm.querySelector('[data-asst="liveCommitNow"]');
      if (nextSend && !curSend && curMute) curForm.insertBefore(nextSend.cloneNode(true), curMute);
      else if (!nextSend && curSend) curSend.remove();
    }
    return true;
  }

  function renderWidget() {
    const el = root();
    const s = getState();
    if (!el || !s) return;
    const existingOverlay = el.querySelector('[data-asst-live-overlay]');
    if (ui.liveExpanded && existingOverlay) {
      // Tam ekran canlı iletişim zaten açıksa overlay'i YIKIP YENİDEN KURMA (kapanıp açılma / yanıp sönme tamamen biter!)
      if (patchLiveOverlayInPlace(existingOverlay, s, ui)) return;
    }
    const prevInp = el.querySelector('[data-asst-live-form] input[name="text"], [data-asst-mini-form] input[name="text"]');
    const hadFocus = Boolean(prevInp && document.activeElement === prevInp);
    const savedVal = prevInp ? prevInp.value : '';
    el.innerHTML = assistantWidgetHtml(s, ui);
    const feed = el.querySelector('[data-asst-live-feed]');
    if (feed) feed.scrollTop = feed.scrollHeight;
    if (ui.liveExpanded) {
      const mountedOverlay = el.querySelector('[data-asst-live-overlay]');
      if (mountedOverlay && !existingOverlay) {
        mountedOverlay.classList.add('is-entering');
        setTimeout(() => mountedOverlay.classList.remove('is-entering'), 220);
      }
      const nextInp = el.querySelector('[data-asst-live-form] input[name="text"]');
      if (nextInp && savedVal) nextInp.value = savedVal;
      if (nextInp && hadFocus) nextInp.focus();
      return;
    }
    const nextMini = el.querySelector('[data-asst-mini-form] input[name="text"]');
    if (nextMini && savedVal) nextMini.value = savedVal;
    if (nextMini && hadFocus) nextMini.focus();
    bindWidgetDrag();
    positionPopovers();
  }

  function renderBoth() {
    renderWidget();
    if (isAssistantPage() && !ui.liveExpanded) {
      renderPage();
      const thread = document.querySelector('.asst-sess-thread');
      if (thread) thread.scrollTop = thread.scrollHeight;
    }
  }

  function base64ToBlobUrl(base64, mimeType = 'audio/mpeg') {
    const bin = atob(base64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  }

  function splitClientTtsChunks(text, maxChars = 210) {
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/[*_`#~|<>[\]]+/g, ' ')
      .replace(/[«»"""]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    if (!clean) return [];
    if (clean.length <= maxChars) return [clean];
    const parts = clean.split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(Boolean);
    const chunks = [];
    let buf = '';
    for (const p of parts) {
      if (buf && buf.length + 1 + p.length > maxChars) {
        chunks.push(buf);
        buf = p;
      } else {
        buf = buf ? (buf + ' ' + p) : p;
      }
    }
    if (buf) chunks.push(buf);
    return chunks.slice(0, 6);
  }

  const speechEntries = new Map();
  let speechAudioCtx = null, stopAudioPlayback = null, speechRequestSeq = 0;

  function stopSpeech() {
    speechToken++;
    activeStreamToken = '';
    const ids = Array.from(speechEntries.keys());
    for (const entry of speechEntries.values()) entry.wake?.();
    speechEntries.clear();
    if (ids.length) void api('assistantCancelSpeech', { ids }).catch(() => { });
    streamQueue = [];
    streamPlaying = false;
    streamStarted = false;
    for (const resolve of streamDrainResolvers.splice(0)) resolve();
    stopAudioPlayback?.();
    stopAudioPlayback = null;
    if (speechAudioCtx) void speechAudioCtx.close().catch(() => { });
    speechAudioCtx = null;
    if (ui.speaking) {
      ui.speaking = false;
      if (!ui.liveActive) renderWidget();
    }
  }

  function speakBrowserFallback(text, token, onStart) {
    if (typeof window === 'undefined' || !window.speechSynthesis || !String(text || '').trim()) return Promise.resolve(false);
    return new Promise(resolve => {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(String(text));
        u.lang = 'tr-TR';
        u.rate = 1.06;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const tr = voices.find(v => /^tr/i.test(v.lang || ''));
        if (tr) u.voice = tr;
        stopAudioPlayback = () => { try { window.speechSynthesis.cancel(); } catch { } resolve(false); };
        u.onstart = () => { if (token === speechToken) onStart?.(); };
        u.onend = () => resolve(true);
        u.onerror = () => resolve(false);
        window.speechSynthesis.speak(u);
      } catch { resolve(false); }
    });
  }

  function requestSpeech(text, settings = {}) {
    const requestId = 'speech_' + Date.now() + '_' + (++speechRequestSeq);
    const entry = { text: String(text || ''), chunks: [], done: false, wake: null, result: null, error: null };
    speechEntries.set(requestId, entry);
    void api('assistantSpeak', { text, requestId, ...settings })
      .then(result => { entry.result = result; }, error => { entry.error = error; })
      .finally(() => { entry.done = true; entry.wake?.(); speechEntries.delete(requestId); });
    return entry;
  }

  async function playSpeech(entry, token, onStart) {
    let lastAudio = null;
    let nextTime = 0;
    while (token === speechToken) {
      const chunk = entry.chunks.shift();
      if (!chunk) {
        if (entry.done) break;
        await new Promise(resolve => { entry.wake = resolve; });
        continue;
      }
      const ctx = speechAudioCtx ||= new AudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      if (token !== speechToken) return;
      const raw = atob(chunk.chunk);
      const sampleCount = Math.floor(raw.length / 2);
      if (sampleCount < 2) continue;
      const buffer = ctx.createBuffer(1, sampleCount, chunk.sampleRate || 24000);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        samples[i] = ((raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)) << 16 >> 16) / 32768;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      const start = Math.max(nextTime, ctx.currentTime + 0.015);
      lastAudio = new Promise(resolve => { source.onended = resolve; });
      source.start(start);
      nextTime = start + buffer.duration;
      onStart();
    }
    if (token !== speechToken) return entry.result;
    if (lastAudio) await Promise.race([lastAudio, new Promise(resolve => { stopAudioPlayback = resolve; })]);
    if (token !== speechToken) return entry.result;
    if (entry.error) throw entry.error;
    if (!entry.result?.base64) return entry.result;
    const url = base64ToBlobUrl(entry.result.base64, entry.result.mimeType);
    const audio = new Audio(url);
    try {
      await new Promise((resolve, reject) => {
        stopAudioPlayback = () => { audio.pause(); audio.removeAttribute('src'); resolve(); };
        audio.onended = resolve;
        audio.onerror = () => reject(Error('Ses oynatılamadı.'));
        audio.play().then(() => { if (token === speechToken) onStart(); }, reject);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    return entry.result;
  }

  function beginStreamSession(token) {
    stopSpeech();
    activeStreamToken = token;
    streamSpeechTok = speechToken;
  }

  async function pumpStreamTtsQueue() {
    if (streamPlaying) return;
    streamPlaying = true;
    const token = streamSpeechTok;
    try {
      while (streamQueue.length && token === speechToken) {
        const queued = streamQueue.shift();
        const entry = typeof queued === 'string' ? requestSpeech(queued) : queued;
        let audioStarted = false;
        const onStart = () => {
          audioStarted = true;
          if (ui.speaking) return;
          ui.speaking = true;
          if (ui.liveActive && ui.livePhase !== 'executing') {
            ui.livePhase = 'speaking';
            liveSpeakStartedAt = performance.now();
            liveBargeFrames = 0;
            renderBoth();
          }
        };
        try {
          await playSpeech(entry, token, onStart);
        } catch (err) {
          if (token !== speechToken) break;
          const ok = !audioStarted && await speakBrowserFallback(entry?.text, token, onStart);
          if (!ok && token === speechToken) toast('Seslendirme başarısız: ' + errorMsg(err));
        }
      }
    } finally {
      if (token === speechToken) {
        streamQueue = [];
        streamPlaying = false;
        ui.speaking = false;
        for (const resolve of streamDrainResolvers.splice(0)) resolve();
      }
    }
  }

  function enqueueStreamSentence(text, token) {
    const settings = getState()?.assistant;
    if (!text.trim() || token !== activeStreamToken || settings?.ttsEnabled === false) return;
    streamStarted = true;
    streamQueue.push(requestSpeech(text));
    void pumpStreamTtsQueue();
  }

  function waitStreamTtsDone() {
    if (!streamPlaying && !streamQueue.length) return Promise.resolve();
    return new Promise(resolve => streamDrainResolvers.push(resolve));
  }

  async function speakText(text, { force = false, onPlaybackStart = null, settings = {}, noBrowserFallback = false } = {}) {
    const asst = getState()?.assistant;
    if ((!force && asst?.ttsEnabled === false) || !String(text || '').trim()) return null;
    stopSpeech();
    const token = speechToken;
    const onStart = () => {
      if (ui.speaking) return;
      ui.speaking = true;
      onPlaybackStart?.();
      if (!ui.liveActive) renderWidget();
    };
    try {
      return await playSpeech(requestSpeech(text, settings), token, onStart);
    } catch (err) {
      if (token === speechToken) {
        if (noBrowserFallback) {
          toast('Seslendirme başarısız: ' + errorMsg(err));
          return null;
        }
        const ok = await speakBrowserFallback(text, token, onStart);
        if (!ok && token === speechToken) toast('Seslendirme başarısız: ' + errorMsg(err));
      }
      return null;
    } finally {
      if (token === speechToken) {
        ui.speaking = false;
        if (!ui.liveActive) renderWidget();
      }
    }
  }

  /* ==================== CANLI SESLİ İLETİŞİM (PCM VAD + BARGE-IN + ORB) ==================== */
  function downsampleTo16k(float32, inputRate) {
    if (!float32?.length) return new Int16Array(0);
    if (inputRate === 16000) {
      const out = new Int16Array(float32.length);
      for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return out;
    }
    const ratio = inputRate / 16000;
    const outLen = Math.max(1, Math.floor(float32.length / ratio));
    const out = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = float32[idx] || 0;
      const b = float32[Math.min(float32.length - 1, idx + 1)] || a;
      const s = Math.max(-1, Math.min(1, a + (b - a) * frac));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function encodePcm16WavBase64(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    if (!total) return '';
    const buf = new ArrayBuffer(44 + total * 2);
    const view = new DataView(buf);
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + total * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, total * 2, true);
    let offset = 44;
    for (const c of chunks) {
      for (let i = 0; i < c.length; i++) {
        view.setInt16(offset, c[i], true);
        offset += 2;
      }
    }
    const bytes = new Uint8Array(buf);
    let bin = '';
    const STEP = 0x8000;
    for (let i = 0; i < bytes.length; i += STEP) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
    }
    return btoa(bin);
  }

  function stopLiveTypewriter(finishFull = true) {
    if (liveTypewriterTimer) { clearInterval(liveTypewriterTimer); liveTypewriterTimer = null; }
    if (finishFull && ui.liveTypingId) {
      ui.liveTypingId = '';
      ui.liveTypingText = '';
    }
  }

  function startLiveTypewriter(turnId, fullText) {
    stopLiveTypewriter(true);
    const words = String(fullText || '').split(/(\s+)/);
    if (!turnId || words.length <= 2) return;
    ui.liveTypingId = turnId;
    ui.liveTypingText = '';
    let idx = 0;
    renderWidget();
    liveTypewriterTimer = setInterval(() => {
      idx = Math.min(words.length, idx + 2);
      ui.liveTypingText = words.slice(0, idx).join('');
      const el = document.querySelector('[data-asst-live-typing]');
      if (el) {
        el.textContent = ui.liveTypingText;
        const feed = document.querySelector('[data-asst-live-feed]');
        if (feed) feed.scrollTop = feed.scrollHeight;
      }
      if (idx >= words.length) {
        stopLiveTypewriter(true);
      }
    }, 55);
  }

  function updateLiveInterimDom() {
    const els = document.querySelectorAll('[data-asst-live-interim-text]');
    if (els.length) {
      const txt = ui.liveUserDraft || 'Dinleniyor…';
      for (const el of els) el.textContent = txt;
      for (const feed of document.querySelectorAll('[data-asst-live-feed]')) feed.scrollTop = feed.scrollHeight;
      positionPopovers();
    } else if (ui.liveActive && (ui.liveHasSpoken || ui.liveUserDraft)) {
      renderBoth();
    }
  }

  function updateLiveSilenceBar(ratio) {
    const show = Boolean(ui.liveHasSpoken && ui.livePhase === 'listening');
    const pct = `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
    for (const bar of document.querySelectorAll('[data-asst-silence-bar]')) bar.hidden = !show;
    for (const fill of document.querySelectorAll('[data-asst-silence-fill]')) fill.style.width = pct;
  }

  let liveInterruptedContext = null;
  let liveCurrentUserText = '';
  let livePhaseStartedAt = 0;
  let turnTimerInterval = null;

  function updateElapsedDom() {
    const ms = liveElapsedMsOf(ui);
    const txt = formatTurnDuration(ms);
    for (const el of document.querySelectorAll('[data-asst-elapsed]')) {
      el.classList.toggle('is-running', Boolean(ui.turnTimerRunning));
      const t = el.querySelector('[data-asst-elapsed-txt]');
      if (t) t.textContent = txt;
    }
  }

  function startTurnTimer() {
    clearInterval(turnTimerInterval);
    ui.turnTimerStartedAt = Date.now();
    ui.turnTimerRunning = true;
    ui.turnElapsedMs = 0;
    turnTimerInterval = setInterval(() => {
      if (!ui.turnTimerRunning) {
        clearInterval(turnTimerInterval);
        turnTimerInterval = null;
        return;
      }
      ui.turnElapsedMs = Math.max(0, Date.now() - ui.turnTimerStartedAt);
      updateElapsedDom();
    }, 100);
    updateElapsedDom();
  }

  function freezeTurnTimer(finalMs = 0) {
    clearInterval(turnTimerInterval);
    turnTimerInterval = null;
    const computed = ui.turnTimerStartedAt > 0 ? Math.max(0, Date.now() - ui.turnTimerStartedAt) : (ui.turnElapsedMs || 0);
    ui.turnTimerRunning = false;
    ui.turnElapsedMs = Number.isFinite(Number(finalMs)) && Number(finalMs) > 0 ? Math.round(Number(finalMs)) : computed;
    updateElapsedDom();
  }

  function resetTurnTimer({ keepLast = false } = {}) {
    clearInterval(turnTimerInterval);
    turnTimerInterval = null;
    ui.turnTimerRunning = false;
    ui.turnTimerStartedAt = 0;
    if (!keepLast) ui.turnElapsedMs = 0;
    updateElapsedDom();
  }

  function buildInterruptedContext(prevPhase, wasExecuting) {
    const s = getState();
    const pending = s?.assistant?.pendingPlan;
    const activeSess = (s?.assistant?.sessions || []).find(x => x.id === s?.assistant?.activeSessionId);
    const lastUserTurn = [...(activeSess?.turns || [])].reverse().find(t => t.role === 'user');
    const prevText = String(
      (wasExecuting && pending?.transcript)
      || liveCurrentUserText
      || lastUserTurn?.text
      || ''
    ).trim().slice(0, 320);

    const completedSteps = (wasExecuting && Array.isArray(pending?.items))
      ? pending.items.filter(x => x.status === 'done').map(x => ({
        title: String(x.title || '').slice(0, 120),
        type: String(x.action?.type || ''),
        result: String(x.resultMessage || '').slice(0, 140)
      }))
      : [];
    const remainingSteps = (wasExecuting && Array.isArray(pending?.items))
      ? pending.items.filter(x => x.status !== 'done' && x.status !== 'error').map(x => ({
        title: String(x.title || '').slice(0, 120),
        type: String(x.action?.type || ''),
        params: x.action?.params || {}
      }))
      : [];

    // Art arda birden fazla araya girme olursa önceki yarım kalan bağlamı da koru
    const chainedText = liveInterruptedContext?.prevUserText && prevText && liveInterruptedContext.prevUserText !== prevText
      ? `${liveInterruptedContext.prevUserText} -> ${prevText}`.slice(0, 380)
      : (prevText || liveInterruptedContext?.prevUserText || '');
    const chainedRemaining = remainingSteps.length ? remainingSteps : (liveInterruptedContext?.remainingSteps || []);
    const chainedCompleted = completedSteps.length ? completedSteps : (liveInterruptedContext?.completedSteps || []);

    if (!chainedText && !chainedRemaining.length && !chainedCompleted.length) return null;
    return {
      phase: prevPhase,
      prevUserText: chainedText,
      completedSteps: chainedCompleted.slice(0, 6),
      remainingSteps: chainedRemaining.slice(0, 6),
      interruptedAt: Date.now()
    };
  }

  function triggerBargeIn(initialText = '') {
    if (!ui.liveActive || !['speaking', 'thinking', 'executing'].includes(ui.livePhase)) return;
    const prevPhase = ui.livePhase;
    const wasExecuting = Boolean(ui.executing || prevPhase === 'executing');
    const nextCtx = buildInterruptedContext(prevPhase, wasExecuting);
    if (nextCtx) liveInterruptedContext = nextCtx;
    if (activeStreamToken || wasExecuting) {
      void api('assistantLiveCancel', {
        token: activeStreamToken || '',
        cancelPendingPlan: wasExecuting
      }).catch(() => { });
    }
    liveSessionGen++;
    resetTurnTimer();
    stopSpeech();
    stopLiveTypewriter(true);
    if (wasExecuting) {
      hideAssistantHand();
      ui.executing = false;
      ui.liveNarration = '';
    }
    ui.livePhase = 'listening';
    livePhaseStartedAt = performance.now();
    ui.liveHasSpoken = true;
    ui.liveUserDraft = initialText || '';
    liveSpeechFrames = 0;
    liveBargeFrames = 0;
    liveSpeechStartAt = performance.now();
    liveLastSpeechAt = liveSpeechStartAt;
    liveLastInterimAt = liveSpeechStartAt;
    liveUtteranceChunks = [...preRollRing];
    liveUtteranceSamples = preRollSamples;
    renderBoth();
  }

  async function requestLiveInterimWhisper() {
    if (liveInterimBusy || !ui.liveActive || ui.livePhase !== 'listening' || !ui.liveHasSpoken) return;
    if (liveUtteranceSamples < 14000) return;
    liveInterimBusy = true;
    const myGen = liveSessionGen;
    try {
      const wavB64 = encodePcm16WavBase64(liveUtteranceChunks);
      if (!wavB64) return;
      const res = await api('assistantTranscribeLive', { base64Audio: wavB64 });
      if (myGen !== liveSessionGen || !ui.liveActive || ui.livePhase !== 'listening' || !ui.liveHasSpoken) return;
      const txt = String(res?.text || '').trim();
      if (txt && txt.length >= 2) {
        ui.liveUserDraft = txt;
        updateLiveInterimDom();
      }
    } catch { } finally {
      liveInterimBusy = false;
    }
  }

  let lastSpokenNorm = '';
  let liveTaskSpeech = new Set();
  const normSpoken = txt => String(txt || '').toLocaleLowerCase('tr').replace(/[^a-zçğıöşü0-9]+/giu, ' ').trim();
  const isDuplicateSpeech = txt => {
    const n = normSpoken(txt);
    if (!n) return true;
    if (!lastSpokenNorm) return false;
    return n === lastSpokenNorm || (n.length > 14 && lastSpokenNorm.includes(n)) || (lastSpokenNorm.length > 14 && n.includes(lastSpokenNorm));
  };
  const markSpoken = txt => { const n = normSpoken(txt); if (n) lastSpokenNorm = n; };

  function queueLiveTaskSpeech(text) {
    const norm = normSpoken(text);
    if (!norm || liveTaskSpeech.has(norm) || getState()?.assistant?.ttsEnabled === false) return;
    liveTaskSpeech.add(norm);
    streamQueue.push(text);
    void pumpStreamTtsQueue();
  }

  // Canlı Sesli İletişimde "Yaptıklarını İzle" (3B Sanal El) adım adım yürütücüsü — tekrarsız durum & geçmiş zaman kapanış!
  async function executeLiveWatchPlan(myGen, { introText = '' } = {}) {
    const s = getState();
    const pending = s?.assistant?.pendingPlan;
    if (ui.executing) return;
    if (!pending?.items?.length) {
      ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
      renderBoth();
      return;
    }
    const watchMode = resolveWatchMode(s?.assistant);
    const watch = watchMode !== 'off';
    liveTaskSpeech = new Set();
    if (!activeStreamToken) beginStreamSession('live-task-' + myGen);
    if (watch) {
      ui.liveExpanded = false;
      ui.open = false;
      ui.bubbleOpen = true;
    }
    ui.executing = true;
    ui.livePhase = 'executing';
    livePhaseStartedAt = performance.now();
    liveBargeFrames = 0;
    renderBoth();
    if (watch) queueLiveTaskSpeech(introText || 'Tamam, başlıyorum.');
    try {
      const total = pending.items.length;
      let lastRes = null;
      for (let i = 0; i < total; i++) {
        if (myGen !== liveSessionGen || !ui.liveActive) break;
        const curPlan = getState()?.assistant?.pendingPlan;
        if (curPlan?.id !== pending.id) break;
        const item = curPlan?.items?.[i];
        if (!item) break;
        if (item.status === 'done' || item.status === 'error') continue;
        const actType = item.action?.type || '';
        const stepNarration = item.narration || `${item.title} uygulanıyor.`;
        ui.liveNarration = stepNarration;
        renderWidget();
        const speed = getState()?.assistant?.watchSpeed || 'medium';
        const curWatchMode = resolveWatchMode(getState()?.assistant);
        const handRes = watch ? await playAssistantHandStep(item, {
          goPage,
          getCurrentPage,
          speed,
          mode: curWatchMode,
          onPhase: phaseTxt => {
            if (!phaseTxt || myGen !== liveSessionGen) return;
            ui.liveNarration = phaseTxt;
            renderWidget();
          }
        }) : null;
        if (handRes?.aborted || myGen !== liveSessionGen || !ui.liveActive) return;
        const willWaitCmd = !handRes?.uiHandled && (actType === 'run_operation' || actType === 'run_terminal') && (item.action?.params?.waitForResult || item.action?.params?.readOutput);
        if (willWaitCmd) {
          ui.liveNarration = 'Çalıştırdım, tamamlanmasını bekliyorum…';
          renderWidget();
        }
        lastRes = await api('assistantExecItem', {
          index: i,
          planId: pending.id,
          ...(handRes?.uiHandled ? { uiAlreadyExecuted: true, uiError: handRes.uiError, resultMessage: handRes.resultMessage || '' } : {})
        });
        if (myGen !== liveSessionGen || !ui.liveActive) return;
        if (lastRes?.state) setState(lastRes.state);
        if (!handRes?.uiHandled) {
          if (lastRes?.navigatePage && (watch || actType === 'navigate')) await goPage(lastRes.navigatePage);
          if (lastRes?.uiEffect) await runUiEffect?.(lastRes.uiEffect);
        }
        renderBoth();
        if (watch && lastRes?.itemStatus === 'done') await highlightAssistantResult(item, { speed, mode: curWatchMode });
        if (myGen !== liveSessionGen || !ui.liveActive) return;
        const stepDoneMsg = lastRes?.itemResultMessage || '';
        if (stepDoneMsg) {
          ui.liveNarration = stepDoneMsg;
          renderWidget();
          if (watch && !lastRes.done && lastRes.itemStatus === 'done') queueLiveTaskSpeech(stepDoneMsg);
        }
      }
      hideAssistantHand();
      ui.liveNarration = '';
      ui.revising = false;
      ui.justFinished = true;
      setTimeout(() => { ui.justFinished = false; renderWidget(); }, 3000);
      if (myGen !== liveSessionGen || !ui.liveActive) return;
      if (!lastRes?.done) return;
      freezeTurnTimer(lastRes?.durationMs);
      const fullReply = lastRes.state?.assistant?.lastReply || lastRes.summary || '';
      const allSucceeded = lastRes?.summary?.startsWith(`${total}/${total} `);
      const doneMsg = total > 1 && allSucceeded && lastRes.itemResultMessage
        ? lastRes.itemResultMessage : fullReply;
      if (watch) {
        queueLiveTaskSpeech(doneMsg);
        await waitStreamTtsDone();
      }
    } catch (err) {
      resetTurnTimer();
      if (myGen === liveSessionGen && ui.liveActive) toast(errorMsg(err));
    } finally {
      if (myGen === liveSessionGen && ui.liveActive) {
        if (ui.turnTimerRunning) freezeTurnTimer();
        hideAssistantHand();
        ui.executing = false;
        ui.liveNarration = '';
        liveUtteranceChunks = [];
        liveUtteranceSamples = 0;
        preRollRing = [];
        preRollSamples = 0;
        ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
        renderBoth();
      }
    }
  }

  async function speakInLiveMode(reply, myGen) {
    if (!ui.liveActive || myGen !== liveSessionGen) return;
    if (!reply) {
      ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
      renderBoth();
      return;
    }
    const latestSess = (getState()?.assistant?.sessions || []).find(x => x.id === getState()?.assistant?.activeSessionId);
    const lastTurn = latestSess?.turns?.at(-1);
    ui.livePhase = 'speaking';
    liveSpeakStartedAt = performance.now();
    liveBargeFrames = 0;
    if (ui.liveExpanded && lastTurn?.role === 'assistant') startLiveTypewriter(lastTurn.id, reply);
    else renderBoth();
    await speakText(reply, { force: true, onPlaybackStart: () => { liveSpeakStartedAt = performance.now(); } });
    if (myGen !== liveSessionGen || !ui.liveActive) return;
    if (ui.livePhase === 'speaking') {
      ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
      renderBoth();
    }
  }

  async function commitLiveUtterance({ typedText = '' } = {}) {
    if (!ui.liveActive) return;
    const isTyped = Boolean(typedText);
    if (isTyped && ['speaking', 'thinking', 'executing'].includes(ui.livePhase)) {
      triggerBargeIn(typedText);
    }
    if (ui.executing || ui.livePhase === 'thinking') return;
    const myGen = liveSessionGen;
    const chunks = isTyped ? [] : [...liveUtteranceChunks];
    liveUtteranceChunks = [];
    liveUtteranceSamples = 0;
    liveSpeechFrames = 0;
    liveBargeFrames = 0;
    ui.liveHasSpoken = false;
    updateLiveSilenceBar(0);

    if (!isTyped && chunks.length === 0) {
      ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
      ui.liveUserDraft = '';
      renderBoth();
      return;
    }

    const ctxToSend = liveInterruptedContext;
    liveInterruptedContext = null;
    liveCurrentUserText = isTyped ? typedText : (ui.liveUserDraft || '');
    const myStreamTok = 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    beginStreamSession(myStreamTok);
    ui.livePhase = 'thinking';
    livePhaseStartedAt = performance.now();
    startTurnTimer();
    renderBoth();

    try {
      const autoExecute = getState()?.assistant?.autoExecute !== false;
      const currentPage = getCurrentPage?.() || '';
      const uiSnapshot = captureLiveUiSnapshot({ page: currentPage });
      const payload = isTyped
        ? { text: typedText, revising: ui.revising, liveMode: true, autoExecute, currentPage, uiSnapshot, streamToken: myStreamTok, ...(ctxToSend ? { interruptedContext: ctxToSend } : {}) }
        : { base64Audio: encodePcm16WavBase64(chunks), mimeType: 'audio/wav', revising: ui.revising, liveMode: true, autoExecute, currentPage, uiSnapshot, streamToken: myStreamTok, ...(ctxToSend ? { interruptedContext: ctxToSend } : {}) };
      const res = await api('assistantLiveTurn', payload);
      if (myGen !== liveSessionGen || !ui.liveActive) return;

      ui.liveUserDraft = '';
      if (res?.transcript) liveCurrentUserText = res.transcript;
      if (res?.state) setState(res.state);
      if (res?.navigatePage) goPage(res.navigatePage);
      for (const ef of res?.uiEffects || []) await runUiEffect?.(ef);
      if (res?.empty || res?.cancelled) {
        resetTurnTimer({ keepLast: true });
        stopSpeech();
        ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
        renderBoth();
        return;
      }

      ui.revising = res?.plan?.intent === 'reject';
      if (res?.autoExecWatch || res?.needsConfirmExecution) {
        await executeLiveWatchPlan(myGen, { introText: res?.plan?.reply });
        return;
      }

      freezeTurnTimer(res?.durationMs);
      const reply = res?.plan?.reply || res?.state?.assistant?.lastReply || '';
      const shouldSleep = Boolean(res?.shouldSleep || res?.plan?.shouldSleep || res?.plan?.intent === 'sleep');
      if (res?.plan?.directSleep) {
        stopLiveVoice({ fromSleep: true });
        return;
      }
      if (streamStarted && activeStreamToken === myStreamTok) {
        renderBoth();
        await waitStreamTtsDone();
        if (shouldSleep && myGen === liveSessionGen && ui.liveActive) {
          stopLiveVoice({ fromSleep: true });
          return;
        }
        // Arka planda anında uygulama bittiyse ve final geçmiş-zaman sonuç girişten farklıysa onu da bir kez oku!
        if (res?.didAutoExecBackground && reply && !isDuplicateSpeech(reply) && myGen === liveSessionGen && ui.liveActive) {
          markSpoken(reply);
          await speakInLiveMode(reply, myGen);
          return;
        }
        if (myGen === liveSessionGen && ui.liveActive && ['speaking', 'thinking'].includes(ui.livePhase)) {
          ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
          renderBoth();
        }
        return;
      }
      await speakInLiveMode(reply, myGen);
      if (shouldSleep && myGen === liveSessionGen && ui.liveActive) {
        stopLiveVoice({ fromSleep: true });
      }
    } catch (err) {
      if (myGen !== liveSessionGen || !ui.liveActive) return;
      resetTurnTimer();
      stopSpeech();
      ui.liveUserDraft = '';
      ui.livePhase = ui.liveMuted ? 'muted' : 'listening';
      toast(errorMsg(err));
      renderBoth();
    }
  }

  let wakeBrowserRec = null;
  let wakeResumeTimer = null;
  let wakeLastTriggeredAt = 0;
  let wakeStarting = false;
  let wakeAutoBooted = false;

  async function refreshMicList() {
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devs = await navigator.mediaDevices.enumerateDevices();
        ui.mics = devs.filter(d => d.kind === 'audioinput').map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Mikrofon #${i + 1}`
        }));
      }
    } catch { }
    try {
      const r = await api('assistantListMics', {});
      ui.pyMics = Array.isArray(r?.mics) ? r.mics : [];
    } catch { }
    if (isAssistantPage()) renderPage();
  }

  function stopBrowserWake() {
    if (wakeBrowserRec) {
      try { wakeBrowserRec.onend = null; wakeBrowserRec.onresult = null; wakeBrowserRec.stop(); } catch { }
      wakeBrowserRec = null;
    }
  }

  async function stopWakeListener({ silent = false } = {}) {
    clearTimeout(wakeResumeTimer);
    wakeResumeTimer = null;
    wakeStarting = false;
    stopBrowserWake();
    ui.wakeListening = false;
    ui.wakeError = '';
    ui.wakeLastHeard = '';
    try { await api('assistantWakeStop', {}); } catch { }
    if (!silent) renderBoth();
  }

  async function startWakeListener({ browserOnly = false } = {}) {
    const asst = getState()?.assistant;
    const wakeCfg = asst?.wakeWord;
    if (!wakeCfg?.enabled) return;
    if (ui.liveActive || liveStarting || ui.dockState !== 'idle' || wakeStarting) return;
    clearTimeout(wakeResumeTimer);
    wakeResumeTimer = null;
    wakeStarting = true;
    try {
      if (!ui.voiceCaps && !browserOnly) {
        try { ui.voiceCaps = await api('assistantVoiceStatus', {}); } catch { }
      }
      if (!getState()?.assistant?.wakeWord?.enabled || ui.liveActive || liveStarting) return;
      const caps = ui.voiceCaps;
      if (!browserOnly && caps?.sounddevice && caps?.whisper) {
        stopBrowserWake();
        try {
          await api('assistantWakeStart', {});
          ui.wakeError = '';
          return;
        } catch (err) { ui.wakeError = errorMsg(err); }
      }

      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        ui.wakeListening = false;
        ui.wakeError ||= 'Türkçe uyandırma başlatılamadı. Mikrofonu ve yerel Whisper kurulumunu kontrol et.';
        renderBoth();
        return;
      }
      stopBrowserWake();
      try {
        const rec = new SR();
        rec.lang = 'tr-TR';
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = ev => {
          if (ui.liveActive || liveStarting || ui.dockState !== 'idle') return;
          const latest = getState()?.assistant;
          if (!latest?.wakeWord?.enabled) return;
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const text = ev.results[i]?.[0]?.transcript || '';
            const hit = browserMatchesWake(text, latest.mascot);
            if (hit) {
              void onWakeTriggered({ source: 'browser', phrase: hit, transcript: text });
              return;
            }
          }
        };
        rec.onend = () => {
          if (wakeBrowserRec !== rec) return;
          const latest = getState()?.assistant;
          if (latest?.wakeWord?.enabled && !ui.liveActive && !liveStarting && ui.dockState === 'idle') {
            wakeResumeTimer = setTimeout(() => { void startWakeListener({ browserOnly: true }); }, 600);
          } else {
            ui.wakeListening = false;
            renderBoth();
          }
        };
        rec.onstart = () => {
          if (wakeBrowserRec !== rec) return;
          ui.wakeListening = true;
          ui.wakeError = '';
          ui.wakeSource = 'Türkçe · Tarayıcı';
          renderBoth();
        };
        rec.onerror = ev => {
          if (wakeBrowserRec !== rec || ev.error === 'no-speech') return;
          stopBrowserWake();
          ui.wakeListening = false;
          ui.wakeError = `Tarayıcı mikrofonu başlatılamadı (${ev.error}).`;
          renderBoth();
        };
        wakeBrowserRec = rec;
        rec.start();
        renderBoth();
      } catch {
        ui.wakeListening = false;
        renderBoth();
      }
    } finally {
      wakeStarting = false;
    }
  }

  function scheduleWakeResume(delayMs = 700) {
    clearTimeout(wakeResumeTimer);
    const wakeCfg = getState()?.assistant?.wakeWord;
    if (!wakeCfg?.enabled) return;
    wakeResumeTimer = setTimeout(() => {
      if (!ui.liveActive && !liveStarting && ui.dockState === 'idle' && getState()?.assistant?.wakeWord?.enabled) {
        void startWakeListener();
      }
    }, delayMs);
  }

  async function onWakeTriggered(ev = {}) {
    const now = Date.now();
    if (now - wakeLastTriggeredAt < 2000) return;
    const assistant = getState()?.assistant;
    if (ui.liveActive || liveStarting || !assistant?.wakeWord?.enabled) return;
    if (!mascotWakePhrases(assistant.mascot).includes(ev.phrase)) return;
    wakeLastTriggeredAt = now;
    await stopWakeListener({ silent: true });
    toast(`Uyandırıldı (${ev.phrase}) · Canlı sesli iletişim açılıyor.`);
    await startLiveVoice({ expanded: false, fromWake: true });
    if (ui.liveActive && getState()?.assistant?.ttsEnabled !== false) {
      await speakInLiveMode('Efendim?', liveSessionGen);
    }
  }

  function cleanupLiveAudio() {
    liveSessionGen++;
    stopLiveTypewriter(true);
    if (liveProcessor) { liveProcessor.port.close(); liveProcessor.disconnect(); liveProcessor = null; }
    if (liveMuteGain) { try { liveMuteGain.disconnect(); } catch { } liveMuteGain = null; }
    if (liveMicStream) { liveMicStream.getTracks().forEach(t => t.stop()); liveMicStream = null; }
    if (liveAudioCtx) { try { liveAudioCtx.close(); } catch { } liveAudioCtx = null; }
    liveAnalyser = null;
    preRollRing = []; preRollSamples = 0;
    liveUtteranceChunks = []; liveUtteranceSamples = 0;
    liveMicRms = 0; liveSpeechFrames = 0; liveBargeFrames = 0; liveInterimBusy = false;
  }

  async function startLiveVoice({ expanded = false, fromWake = false } = {}) {
    if (ui.liveActive) {
      if (expanded && !ui.liveExpanded) { ui.liveExpanded = true; renderBoth(); }
      return;
    }
    if (liveStarting || ui.dockState === 'processing') return;
    if (ui.dockState === 'recording' || ui.dockState === 'demo') stopVoice(true);
    await stopWakeListener({ silent: true });
    stopSpeech();
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Mikrofon erişimi desteklenmiyor.');
      return;
    }
    liveStarting = true;
    try {
      liveNoiseFloor = 0.012;
      preRollRing = []; preRollSamples = 0;
      liveUtteranceChunks = []; liveUtteranceSamples = 0;
      liveSpeechFrames = 0; liveBargeFrames = 0;

      const selectedMicId = getState()?.assistant?.wakeWord?.micDeviceId || '';
      liveMicStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(selectedMicId ? { deviceId: { ideal: selectedMicId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        }
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      liveAudioCtx = new AudioCtx();
      if (liveAudioCtx.state === 'suspended') await liveAudioCtx.resume();
      const src = liveAudioCtx.createMediaStreamSource(liveMicStream);
      liveAnalyser = liveAudioCtx.createAnalyser();
      liveAnalyser.fftSize = 256;
      src.connect(liveAnalyser);

      const inputRate = liveAudioCtx.sampleRate || 48000;
      await liveAudioCtx.audioWorklet.addModule(new URL('./assistant-mic.js', import.meta.url));
      liveProcessor = new AudioWorkletNode(liveAudioCtx, 'assistant-microphone', { channelCount: 1 });
      liveMuteGain = liveAudioCtx.createGain();
      liveMuteGain.gain.value = 0;
      src.connect(liveProcessor);
      liveProcessor.connect(liveMuteGain);
      liveMuteGain.connect(liveAudioCtx.destination);

      liveProcessor.port.onmessage = ev => {
        if (!ui.liveActive || ui.liveMuted) { liveMicRms = 0; return; }
        const input = ev.data;
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const rms = Math.sqrt(sumSq / input.length);
        liveMicRms = rms;

        const pcm16 = downsampleTo16k(input, inputRate);
        preRollRing.push(pcm16);
        preRollSamples += pcm16.length;
        while (preRollSamples > PRE_ROLL_MAX_SAMPLES && preRollRing.length > 1) {
          preRollSamples -= preRollRing.shift().length;
        }

        const now = performance.now();
        const speechThresh = Math.max(0.022, liveNoiseFloor * 2.6);
        const audioPlaying = ui.livePhase === 'speaking' || Boolean(ui.speaking);
        const bargeThresh = audioPlaying
          ? Math.max(0.042, liveNoiseFloor * 3.2)
          : Math.max(0.026, liveNoiseFloor * 2.8);

        if (['speaking', 'thinking', 'executing'].includes(ui.livePhase)) {
          const phaseAge = now - Math.max(audioPlaying ? liveSpeakStartedAt : 0, livePhaseStartedAt);
          if (phaseAge > (audioPlaying ? 220 : 260)) {
            if (rms > bargeThresh) {
              liveBargeFrames++;
              if (liveBargeFrames >= 3) triggerBargeIn('');
            } else {
              liveBargeFrames = Math.max(0, liveBargeFrames - 1);
            }
          }
          return;
        }

        if (ui.livePhase !== 'listening') return;

        if (!ui.liveHasSpoken) {
          if (rms < speechThresh) {
            liveNoiseFloor = Math.max(0.006, Math.min(0.032, liveNoiseFloor * 0.96 + rms * 0.04));
            liveSpeechFrames = Math.max(0, liveSpeechFrames - 1);
          } else {
            liveSpeechFrames++;
            if (liveSpeechFrames >= 2) {
              ui.liveHasSpoken = true;
              ui.liveUserDraft = '';
              liveSpeechStartAt = now;
              liveLastSpeechAt = now;
              liveLastInterimAt = now;
              liveUtteranceChunks = [...preRollRing];
              liveUtteranceSamples = preRollSamples;
              renderBoth();
            }
          }
        } else {
          liveUtteranceChunks.push(pcm16);
          liveUtteranceSamples += pcm16.length;
          if (rms > speechThresh * 0.82) {
            liveLastSpeechAt = now;
            updateLiveSilenceBar(0);
          } else {
            const silenceTarget = Number(getState()?.assistant?.silenceMs) || 550;
            const silentMs = now - liveLastSpeechAt;
            updateLiveSilenceBar(silentMs / silenceTarget);
            if (silentMs >= silenceTarget && (now - liveSpeechStartAt) >= 320) {
              void commitLiveUtterance();
              return;
            }
          }
          if (now - liveSpeechStartAt >= 28000) {
            void commitLiveUtterance();
            return;
          }
          if (!liveInterimBusy && getState()?.assistant?.voiceEngine !== 'gemini' && now - liveLastInterimAt >= 1500 && now - liveLastSpeechAt < 120) {
            liveLastInterimAt = now;
            void requestLiveInterimWhisper();
          }
        }
      };

      // Ayrı tam ekran pencere açma — bulunduğun yerde birleşik başla! (Genişlet butonuyla tam ekran opsiyonel)
      ui.liveActive = true;
      ui.liveExpanded = Boolean(expanded);
      ui.liveMuted = false;
      ui.livePhase = 'listening';
      ui.liveHasSpoken = false;
      ui.liveUserDraft = '';
      if (!isAssistantPage() && !ui.liveExpanded) ui.bubbleOpen = true;
      void api('assistantLiveStart', {}).catch(() => { });
      renderBoth();
    } catch (err) {
      cleanupLiveAudio();
      ui.liveActive = false;
      ui.liveExpanded = false;
      renderBoth();
      toast('Canlı sesli iletişim başlatılamadı: ' + errorMsg(err));
    } finally {
      liveStarting = false;
    }
  }

  function stopLiveVoice({ fromSleep = false } = {}) {
    if (!ui.liveActive) return;
    void api('assistantLiveCancel', { close: true }).catch(() => { });
    stopSpeech();
    cleanupLiveAudio();
    resetTurnTimer({ keepLast: true });
    liveInterruptedContext = null;
    liveCurrentUserText = '';
    ui.liveActive = false;
    ui.executing = false;
    ui.liveNarration = '';
    hideAssistantHand();
    ui.liveExpanded = false;
    ui.livePhase = 'listening';
    ui.liveHasSpoken = false;
    ui.liveUserDraft = '';
    if (fromSleep && !isAssistantPage()) ui.bubbleOpen = false;
    renderBoth();
    scheduleWakeResume(700);
  }

  function toggleLiveMute() {
    if (!ui.liveActive) return;
    ui.liveMuted = !ui.liveMuted;
    if (ui.liveMuted) {
      if (ui.livePhase === 'listening') {
        ui.livePhase = 'muted';
        ui.liveHasSpoken = false;
        liveUtteranceChunks = []; liveUtteranceSamples = 0;
      }
    } else {
      if (ui.livePhase === 'muted') ui.livePhase = 'listening';
    }
    renderBoth();
  }

  function drawLiveOrb(canvas, t) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);

    const phase = ui.livePhase || 'listening';
    const targetAmp = phase === 'muted'
      ? 0.04
      : phase === 'listening'
        ? Math.min(1, liveMicRms * 8.5 + (ui.liveHasSpoken ? 0.14 : 0.05))
        : phase === 'speaking'
          ? 0.34 + 0.24 * Math.abs(Math.sin(t * 5.2)) + 0.14 * Math.abs(Math.cos(t * 8.1))
          : phase === 'thinking' || phase === 'executing'
            ? 0.22 + 0.1 * Math.sin(t * 3.8)
            : 0.08;
    liveSmoothAmp += (targetAmp - liveSmoothAmp) * (targetAmp > liveSmoothAmp ? 0.32 : 0.14);

    const baseR = (Math.min(w, h) * 0.275) + liveSmoothAmp * (Math.min(w, h) * 0.08);
    const c1 = phase === 'muted' ? '#64748b' : phase === 'listening' ? '#fef08a' : phase === 'thinking' ? '#fde047' : '#ffffff';
    const c2 = phase === 'muted' ? '#334155' : phase === 'listening' ? '#d2f47a' : phase === 'thinking' ? '#f59e0b' : '#facc15';
    const c3 = phase === 'muted' ? '#1e293b' : phase === 'listening' ? '#65a30d' : phase === 'thinking' ? '#b45309' : '#d97706';

    // Dış yumuşak hale
    const halo = ctx.createRadialGradient(cx, cy, baseR * 0.65, cx, cy, baseR * 1.48);
    halo.addColorStop(0, phase === 'muted' ? 'rgba(100,116,139,0.22)' : 'rgba(234,179,8,0.34)');
    halo.addColorStop(1, 'rgba(234,179,8,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.48, 0, Math.PI * 2);
    ctx.fill();

    // Organik hareketli ana küre
    const ox = Math.sin(t * 2.1) * 10;
    const oy = Math.cos(t * 1.7) * 10;
    const grad = ctx.createRadialGradient(cx - 16 + ox * 0.4, cy + 16 + oy * 0.4, 8, cx, cy, baseR);
    grad.addColorStop(0, c1);
    grad.addColorStop(0.55, c2);
    grad.addColorStop(1, c3);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.fill();

    // Üst parlak cam yansıması
    const sheen = ctx.createRadialGradient(cx - baseR * 0.28, cy - baseR * 0.32, 4, cx - baseR * 0.2, cy - baseR * 0.2, baseR * 0.72);
    sheen.addColorStop(0, 'rgba(255,255,255,0.45)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.fill();
  }

  function updateCaptionDom() {
    const titleEl = document.querySelector('[data-asst-cap-title]');
    const hintEl = document.querySelector('[data-asst-cap-hint]');
    const textEl = document.querySelector('[data-asst-cap-text]');
    if (titleEl) titleEl.textContent = ui.statusTitle;
    if (hintEl) hintEl.textContent = ui.statusHint;
    if (textEl) textEl.textContent = ui.captionText || 'Konuşmaya başlayabilirsiniz…';
    for (const tEl of document.querySelectorAll('[data-asst-timer]')) tEl.textContent = fmtTimer(ui.recordingSeconds);
    const bubP = document.querySelector('#smartAssistantWidget .asst-speech-bubble p, #smartAssistantWidget .asst-md-bubble p');
    if (bubP && ui.dockState === 'recording' && ui.captionText) {
      bubP.textContent = ui.captionText;
      positionPopovers();
    }
  }

  function drawRoundedBar(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
    ctx.fill();
  }

  function drawWaveCanvas(canvas, smoothArr, isMini, t) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(rect.width), h = Math.floor(rect.height);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const count = isMini ? 9 : Math.max(24, Math.min(48, Math.floor((w - 16) / 9)));
    const barW = isMini ? 3 : 2.8;
    const span = isMini ? Math.min(w - 8, count * 6.5) : (w - 16);
    const step = count > 1 ? span / (count - 1) : 0;
    const startX = (w - span) / 2;
    const centerY = h / 2;
    const maxH = h * 0.84;

    const activeAnalyser = (ui.dockState === 'recording' && analyser) ? analyser : (ui.liveActive && liveAnalyser ? liveAnalyser : null);
    if (activeAnalyser) {
      if (!freqData || freqData.length !== activeAnalyser.frequencyBinCount) freqData = new Uint8Array(activeAnalyser.frequencyBinCount);
      activeAnalyser.getByteFrequencyData(freqData);
    }

    for (let i = 0; i < count; i++) {
      const norm = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
      const bell = Math.exp(-2.3 * norm * norm);
      const env = 0.16 + 0.84 * bell;
      let target = 0.1;
      if ((ui.dockState === 'recording' || (ui.liveActive && ui.livePhase === 'listening')) && activeAnalyser && freqData) {
        const usable = Math.floor(freqData.length * 0.58);
        const bin = Math.min(usable - 1, Math.max(1, Math.floor(Math.abs(norm) * usable)));
        const raw = (freqData[bin] * 0.6 + freqData[Math.max(0, bin - 1)] * 0.2 + freqData[Math.min(usable - 1, bin + 1)] * 0.2) / 255;
        target = Math.min(1, Math.max(0.12, (Math.pow(raw, 0.8) * 1.22 + 0.05 * Math.sin(t * 7 + i * 0.7)) * env));
      } else if (ui.liveActive && ui.livePhase === 'speaking') {
        const wave = 0.26 + 0.5 * Math.abs(Math.sin(t * 6.5 + i * 0.44)) * (0.55 + 0.45 * Math.sin(t * 3.1));
        target = Math.min(0.95, wave * env);
      } else if (ui.dockState === 'demo') {
        const gate = Math.max(0, Math.sin(t * 3.1) * 0.5 + Math.sin(t * 7.3) * 0.35 + 0.45);
        target = Math.min(0.95, (0.12 + (Math.abs(Math.sin(t * 8.5 + i * 0.52)) * 0.55 + Math.abs(Math.cos(t * 5.2 - i * 0.31)) * 0.35) * gate) * env);
      } else if (ui.dockState === 'processing' || (ui.liveActive && (ui.livePhase === 'thinking' || ui.livePhase === 'executing'))) {
        target = (0.14 + (Math.sin(t * 4.5 - i * 0.3) * 0.5 + 0.5) * 0.42) * env;
      } else {
        target = (0.08 + 0.06 * Math.sin(t * 1.5 + i * 0.3) + 0.14 * Math.abs(Math.sin(i * 0.95 + 0.4))) * env;
      }
      const prev = smoothArr[i] || 0.1;
      smoothArr[i] = prev + (target - prev) * (target > prev ? 0.38 : 0.17);
      const bh = Math.max(4, smoothArr[i] * maxH);
      const isActiveColor = ui.dockState === 'recording' || ui.dockState === 'demo' || ui.liveActive;
      const alpha = isActiveColor ? Math.min(0.98, 0.48 + smoothArr[i] * 0.52) : 0.36 + bell * 0.38;
      ctx.fillStyle = isMini
        ? `rgba(244, 255, 224, ${alpha.toFixed(3)})`
        : (ui.liveActive && ui.livePhase === 'speaking')
          ? `rgba(250, 204, 21, ${alpha.toFixed(3)})`
          : (ui.dockState === 'recording' || ui.liveActive)
            ? `rgba(210, 244, 122, ${alpha.toFixed(3)})`
            : `rgba(226, 232, 225, ${alpha.toFixed(3)})`;
      drawRoundedBar(ctx, startX + i * step - barW / 2, centerY - bh / 2, barW, bh, barW / 2);
    }
  }

  function startWaveLoop() {
    if (rafId) return;
    const loop = ts => {
      rafId = requestAnimationFrame(loop);
      const t = ts * 0.001;
      const pageC = document.querySelector('canvas[data-asst-wave="page"]');
      if (pageC) drawWaveCanvas(pageC, smoothPage, false, t);
      const miniC = document.querySelector('canvas[data-asst-wave="mini"]');
      if (miniC) drawWaveCanvas(miniC, smoothMini, true, t);
      if (ui.liveActive || ui.liveExpanded) {
        const orbC = document.querySelector('canvas[data-asst-orb]');
        if (orbC) drawLiveOrb(orbC, t);
        for (const mOrb of document.querySelectorAll('canvas[data-asst-orb-mini]')) drawLiveOrb(mOrb, t);
      }
    };
    rafId = requestAnimationFrame(loop);
  }

  function cleanupAudio() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (demoInterval) { clearInterval(demoInterval); demoInterval = null; }
    if (micStream) { micStream.getTracks().forEach(tr => tr.stop()); micStream = null; }
    if (audioContext) { try { audioContext.close(); } catch { } audioContext = null; }
    analyser = null; freqData = null; mediaRecorder = null; audioChunks = [];
  }

  async function executeApprovedPlan({ streamIntroActive = false, introText = '' } = {}) {
    const s = getState();
    const pending = s?.assistant?.pendingPlan;
    if (ui.executing || !pending?.items?.length) return;
    if (ui.liveActive) {
      await executeLiveWatchPlan(liveSessionGen, { introText });
      return;
    }
    const watchMode = resolveWatchMode(s?.assistant);
    const watch = watchMode !== 'off';
    lastSpokenNorm = introText ? normSpoken(introText) : '';

    if (!watch) {
      if (streamIntroActive) stopSpeech();
      const res = await api('assistantConfirm', {});
      freezeTurnTimer(res?.durationMs);
      if (res?.state) setState(res.state);
      ui.revising = false; ui.justFinished = true;
      setTimeout(() => { ui.justFinished = false; renderWidget(); }, 3500);
      if (res?.navigatePage) goPage(res.navigatePage);
      for (const ef of res?.uiEffects || []) await runUiEffect?.(ef);
      renderBoth();
      toast(res?.summary || 'Plan maddeleri uygulandı.');
      return;
    }

    // "Yaptıklarını İzle" AÇIK (Normal veya Detaylı): her adımı 3B Sanal El animasyonu + tekrarsız canlı anlatımla sırayla uygula!
    ui.executing = true;
    ui.open = false;
    ui.bubbleOpen = true;
    renderBoth();
    liveTaskSpeech = new Set(introText ? [normSpoken(introText)] : []);
    if (!streamIntroActive) {
      beginStreamSession('watch-task-' + pending.id);
      liveTaskSpeech.clear();
      queueLiveTaskSpeech(introText || 'Tamam, başlıyorum.');
    }
    try {
      const total = pending.items.length;
      let lastRes = null;
      for (let i = 0; i < total; i++) {
        const curPlan = getState()?.assistant?.pendingPlan;
        if (curPlan?.id !== pending.id) break;
        const item = curPlan?.items?.[i];
        if (!item) break;
        if (item.status === 'done' || item.status === 'error') continue;
        const actType = item.action?.type || '';
        const stepNarration = item.narration || `${item.title} uygulanıyor.`;
        ui.liveNarration = stepNarration;
        renderWidget();
        const speed = getState()?.assistant?.watchSpeed || 'medium';
        const curWatchMode = resolveWatchMode(getState()?.assistant);
        const handRes = await playAssistantHandStep(item, {
          goPage,
          getCurrentPage,
          speed,
          mode: curWatchMode,
          onPhase: phaseTxt => {
            if (!phaseTxt) return;
            ui.liveNarration = phaseTxt;
            renderWidget();
          }
        });
        const willWaitCmd = !handRes?.uiHandled && (actType === 'run_operation' || actType === 'run_terminal') && (item.action?.params?.waitForResult || item.action?.params?.readOutput);
        if (willWaitCmd) {
          ui.liveNarration = 'Çalıştırdım, tamamlanmasını bekliyorum…';
          renderWidget();
        }
        lastRes = await api('assistantExecItem', {
          index: i,
          planId: pending.id,
          ...(handRes?.uiHandled ? { uiAlreadyExecuted: true, uiError: handRes.uiError, resultMessage: handRes.resultMessage || '' } : {})
        });
        if (lastRes?.state) setState(lastRes.state);
        if (!handRes?.uiHandled) {
          if (lastRes?.navigatePage) await goPage(lastRes.navigatePage);
          if (lastRes?.uiEffect) await runUiEffect?.(lastRes.uiEffect);
        }
        renderBoth();
        if (lastRes?.itemStatus === 'done') await highlightAssistantResult(item, { speed, mode: curWatchMode });
        const stepDoneMsg = lastRes?.itemResultMessage || item.doneNarration || '';
        if (stepDoneMsg) {
          ui.liveNarration = stepDoneMsg;
          renderWidget();
        }
      }
      hideAssistantHand();
      freezeTurnTimer(lastRes?.durationMs);
      ui.executing = false;
      ui.liveNarration = '';
      ui.revising = false;
      ui.justFinished = true;
      setTimeout(() => { ui.justFinished = false; renderWidget(); }, 3500);
      renderBoth();
      const doneMsg = lastRes?.state?.assistant?.lastReply || lastRes?.summary || 'Tüm maddeler tamamlandı!';
      toast(lastRes?.summary || 'Tüm maddeler uygulandı.');
      if (lastRes?.done) queueLiveTaskSpeech(doneMsg);
    } catch (err) {
      resetTurnTimer();
      hideAssistantHand();
      ui.executing = false;
      ui.liveNarration = '';
      renderBoth();
      toast(errorMsg(err));
    }
  }

  async function startVoice() {
    if (ui.dockState !== 'idle' || liveStarting) return;
    if (ui.liveActive) stopLiveVoice();
    stopSpeech();
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Mikrofon erişimi desteklenmiyor; metin girişini kullanabilirsin.');
      return;
    }
    try {
      isCancelled = false;
      ui.recordingSeconds = 0;
      ui.statusTitle = 'Dinleniyor';
      ui.statusHint = 'Bitirmek için durdurun veya SPACE';
      ui.captionText = 'Konuşmaya başlayabilirsiniz…';
      ui.bubbleOpen = true;
      audioChunks = [];

      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioContext = new AudioCtx();
      if (audioContext.state === 'suspended') await audioContext.resume();
      const src = audioContext.createMediaStreamSource(micStream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser);
      freqData = new Uint8Array(analyser.frequencyBinCount);

      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
      mediaRecorder = mime ? new MediaRecorder(micStream, { mimeType: mime }) : new MediaRecorder(micStream);
      mediaRecorder.ondataavailable = ev => { if (ev.data?.size > 0) audioChunks.push(ev.data); };
      mediaRecorder.onstop = async () => {
        const chunks = [...audioChunks];
        const recMime = mediaRecorder?.mimeType || 'audio/webm';
        cleanupAudio();
        if (isCancelled) { ui.dockState = 'idle'; ui.captionText = ''; renderBoth(); toast('Ses kaydı iptal edildi.'); return; }
        const blob = new Blob(chunks, { type: recMime });
        if (blob.size < 500) { ui.dockState = 'idle'; ui.captionText = ''; renderBoth(); toast('Ses algılanmadı; lütfen biraz daha net konuş.'); return; }
        await submitVoiceBlob(blob);
      };
      mediaRecorder.start(250);

      ui.dockState = 'recording';
      renderBoth();
      timerInterval = setInterval(() => { ui.recordingSeconds++; updateCaptionDom(); }, 1000);
    } catch (err) {
      cleanupAudio(); ui.dockState = 'idle'; ui.captionText = '';
      renderBoth(); toast('Mikrofon izni alınamadı: ' + errorMsg(err));
    }
  }

  function stopVoice(cancel = false) {
    if (ui.dockState === 'demo') { cleanupAudio(); ui.dockState = 'idle'; ui.captionText = ''; renderBoth(); return; }
    if (ui.dockState !== 'recording') return;
    isCancelled = cancel;
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
    else { cleanupAudio(); ui.dockState = 'idle'; ui.captionText = ''; renderBoth(); }
  }

  async function handleAnalyzeResponse(res, streamTok = '') {
    if (res?.state) setState(res.state);
    if (res?.navigatePage) goPage(res.navigatePage);
    for (const ef of res?.uiEffects || []) await runUiEffect?.(ef);
    if (res?.didAutoExecBackground && resolveWatchMode(getState()?.assistant) === 'off') {
      freezeTurnTimer(res?.durationMs);
      stopSpeech();
      renderBoth();
      return;
    }
    ui.revising = res?.plan?.intent === 'reject';
    if (res?.autoExecWatch || res?.needsConfirmExecution) {
      renderBoth();
      const introStreamed = Boolean(streamTok && streamStarted && activeStreamToken === streamTok);
      const introText = res?.plan?.reply || '';
      if (!introStreamed) stopSpeech();
      await executeApprovedPlan({ streamIntroActive: introStreamed, introText });
      return;
    }
    freezeTurnTimer(res?.durationMs);
    renderBoth();
    const reply = res?.plan?.reply || res?.state?.assistant?.lastReply || res?.error || '';
    if (streamTok && streamStarted && activeStreamToken === streamTok) {
      await waitStreamTtsDone();
      if (res?.didAutoExecBackground && reply && !isDuplicateSpeech(reply)) {
        markSpoken(reply);
        void speakText(reply);
      }
      return;
    }
    if (reply) {
      markSpoken(reply);
      void speakText(reply);
    }
  }

  async function submitVoiceBlob(blob) {
    const myStreamTok = 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    beginStreamSession(myStreamTok);
    ui.dockState = 'processing';
    ui.statusTitle = 'Ses Kaydın Alındı';
    ui.statusHint = 'Gemini 3 Flash sesini doğrudan dinliyor…';
    ui.captionText = 'Doğrudan Gemini 3 Flash ile işleniyor…';
    ui.bubbleOpen = true;
    startTurnTimer();
    renderBoth();
    try {
      const ab = await blob.arrayBuffer();
      let base64Audio = '';
      let mimeType = 'audio/wav';
      try {
        const decoder = new OfflineAudioContext(1, 1, 16000);
        const decoded = await decoder.decodeAudioData(ab.slice(0));
        const pcm = downsampleTo16k(decoded.getChannelData(0), decoded.sampleRate);
        base64Audio = encodePcm16WavBase64([pcm]);
      } catch {
        const bytes = new Uint8Array(ab);
        let bin = '';
        const STEP = 0x8000;
        for (let i = 0; i < bytes.length; i += STEP) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
        base64Audio = btoa(bin);
        mimeType = (blob.type || 'audio/webm').split(';')[0];
      }
      const autoExecute = getState()?.assistant?.autoExecute !== false;
      const currentPage = getCurrentPage?.() || '';
      const uiSnapshot = captureLiveUiSnapshot({ page: currentPage });
      const res = await api('assistantVoice', { base64Audio, mimeType, revising: ui.revising, autoExecute, currentPage, uiSnapshot, streamToken: myStreamTok });
      ui.dockState = 'idle'; ui.captionText = '';
      await handleAnalyzeResponse(res, myStreamTok);
    } catch (err) {
      resetTurnTimer();
      stopSpeech();
      ui.dockState = 'idle'; ui.captionText = '';
      renderBoth(); toast(errorMsg(err));
    }
  }

  async function submitText(text) {
    const clean = String(text || '').trim();
    if (!clean) return toast('Analiz edilecek bir metin yaz.');
    const myStreamTok = 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    beginStreamSession(myStreamTok);
    ui.dockState = 'processing';
    ui.statusTitle = 'İsteğin İnceleniyor';
    ui.statusHint = 'Analiz ediliyor…';
    ui.captionText = clean;
    ui.bubbleOpen = true;
    startTurnTimer();
    renderBoth();
    try {
      const autoExecute = getState()?.assistant?.autoExecute !== false;
      const currentPage = getCurrentPage?.() || '';
      const uiSnapshot = captureLiveUiSnapshot({ page: currentPage });
      const res = await api('assistantAnalyze', { text: clean, revising: ui.revising, autoExecute, currentPage, uiSnapshot, streamToken: myStreamTok });
      ui.dockState = 'idle'; ui.captionText = '';
      await handleAnalyzeResponse(res, myStreamTok);
    } catch (err) {
      resetTurnTimer();
      stopSpeech();
      ui.dockState = 'idle'; ui.captionText = '';
      renderBoth(); toast(errorMsg(err));
    }
  }

  function runDemo(idx = 0) {
    if (ui.dockState !== 'idle') return;
    const text = DEMO_SCENARIOS[idx % DEMO_SCENARIOS.length];
    const words = text.split(' ');
    let cur = 0;
    ui.dockState = 'demo'; ui.statusTitle = 'Örnek Sesli Dikte'; ui.statusHint = 'Canlı ses dalgası simülasyonu';
    ui.captionText = ''; ui.bubbleOpen = true;
    renderBoth();
    demoInterval = setInterval(async () => {
      cur += 3; ui.captionText = words.slice(0, cur).join(' '); updateCaptionDom();
      if (cur >= words.length) {
        clearInterval(demoInterval); demoInterval = null;
        ui.dockState = 'idle';
        await submitText(text);
      }
    }, 110);
  }

  function bindWidgetDrag() {
    const wrap = document.getElementById('smartAssistantWidget');
    const fab = wrap?.querySelector('[data-asst-fab]');
    if (!wrap || !fab) return;
    let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;

    fab.oncontextmenu = e => { e.preventDefault(); ui.ctxMenu = !ui.ctxMenu; renderWidget(); };
    fab.onpointerdown = e => {
      if (e.button !== 0) return;
      dragging = true; moved = false;
      const r = fab.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      fab.setPointerCapture?.(e.pointerId);
    };
    fab.onpointermove = e => {
      if (!dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      const nx = Math.max(12, Math.min(window.innerWidth - 82, Math.round(ox + dx)));
      const ny = Math.max(12, Math.min(window.innerHeight - 82, Math.round(oy + dy)));
      ui.posX = nx; ui.posY = ny;
      fab.style.left = nx + 'px'; fab.style.top = ny + 'px'; fab.style.right = 'auto'; fab.style.bottom = 'auto';
      positionPopovers();
    };
    const endDrag = e => {
      if (!dragging) return;
      dragging = false;
      try { fab.releasePointerCapture?.(e.pointerId); } catch { }
      if (moved) {
        try { localStorage.setItem('katman-asst-pos', JSON.stringify({ x: ui.posX, y: ui.posY })); } catch { }
      } else {
        ui.ctxMenu = false;
        ui.open = !ui.open;
        if (ui.open) ui.bubbleOpen = true;
        renderWidget();
      }
    };
    fab.onpointerup = endDrag;
    fab.onpointercancel = endDrag;
  }

  async function handleAction(act, el) {
    ui.ctxMenu = false;
    if (act === 'toggleLiveVoice') return ui.liveActive ? stopLiveVoice() : startLiveVoice({ expanded: false });
    if (act === 'startLiveVoice') return startLiveVoice({ expanded: false });
    if (act === 'expandLiveVoice') {
      if (!ui.liveActive) return startLiveVoice({ expanded: true });
      ui.liveExpanded = true;
      renderBoth(); return;
    }
    if (act === 'collapseLiveVoice') {
      ui.liveExpanded = false;
      renderBoth(); return;
    }
    if (act === 'stopLiveVoice') return stopLiveVoice();
    if (act === 'toggleLiveMute') return toggleLiveMute();
    if (act === 'liveCommitNow') return commitLiveUtterance();
    if (act === 'liveOrbTap') {
      if (['speaking', 'thinking', 'executing'].includes(ui.livePhase)) return triggerBargeIn('');
      if (ui.livePhase === 'listening' && ui.liveHasSpoken) return commitLiveUtterance();
      if (ui.liveMuted) return toggleLiveMute();
      return;
    }
    if (act === 'toggleAutoExec') {
      const cur = getState()?.assistant?.autoExecute !== false;
      setState(await api('assistantConfig', { autoExecute: !cur }));
      toast(!cur ? 'Anında Uygula açıldı: canlı sohbette güvenli komutlar hemen uygulanır.' : 'Anında Uygula kapatıldı: her işlem öncesi onay sorulur.');
      renderBoth(); return;
    }
    if (act === 'toggleVoice') {
      if (ui.dockState === 'idle') return startVoice();
      if (ui.dockState === 'recording' || ui.dockState === 'demo') return stopVoice(false);
      return;
    }
    if (act === 'cancelVoice') return stopVoice(true);
    if (act === 'stopSpeech') return stopSpeech();
    if (act === 'speakText') return speakText(el.dataset.text || '', { force: true });
    if (act === 'previewVoice') {
      const settings = { ...getState()?.assistant, ...ui.settingsDraft };
      const domTts = document.querySelector('[data-asst-settings] [data-asst-cfg="ttsEngine"]')?.value;
      const domEma = document.querySelector('[data-asst-settings] [data-asst-cfg="emaVoice"]')?.value;
      const domAntalia = document.querySelector('[data-asst-settings] [data-asst-cfg="antaliaVoice"]')?.value;
      const domGem = document.querySelector('[data-asst-settings] [data-asst-cfg="geminiVoice"]')?.value;
      const domEdge = document.querySelector('[data-asst-settings] [data-asst-cfg="ttsVoice"]')?.value;
      const domRate = document.querySelector('[data-asst-settings] [data-asst-cfg="ttsRate"]')?.value;
      const chosenTts = ['gemini', 'ema', 'antalia', 'edge'].includes(domTts)
        ? domTts
        : (['gemini', 'ema', 'antalia', 'edge'].includes(settings.ttsEngine) ? settings.ttsEngine : 'ema');
      const reqSettings = chosenTts === 'gemini'
        ? { engine: 'gemini', geminiVoice: domGem || settings.geminiVoice || 'Kore' }
        : chosenTts === 'ema'
          ? { engine: 'ema', emaVoice: domEma || settings.emaVoice || 'ema:natural', rate: domRate || settings.ttsRate }
          : chosenTts === 'antalia'
            ? { engine: 'antalia', antaliaVoice: domAntalia || settings.antaliaVoice || 'antalia:natural', rate: domRate || settings.ttsRate }
            : { engine: 'edge', voice: domEdge || settings.ttsVoice, rate: domRate || settings.ttsRate };
      const res = await speakText('Merhaba! Ben senin akıllı asistanınım, sesim nasıl geliyor?', {
        force: true,
        noBrowserFallback: true,
        settings: reqSettings
      });
      if (res?.quotaFallback) {
        toast('Gemini TTS ücretsiz kotası (429) dolu; cinsiyete uygun yerel ses yedeği çalındı.');
      }
      return;
    }
    if (act === 'saveVoiceSettings') return saveVoiceSettings();
    if (act === 'installEma') {
      if (ui.installingEma) return;
      ui.installingEma = true;
      renderPage();
      try {
        ui.voiceCaps = await api('assistantInstallEma', {});
        Object.assign(ui.settingsDraft ||= {}, { ttsEngine: 'ema' });
        await saveVoiceSettings();
        toast('EMA Lightning ve Antalia kuruldu.');
      } catch (err) {
        toast(errorMsg(err));
      } finally {
        ui.installingEma = false;
        renderPage();
      }
      return;
    }
    if (act === 'ctxTalk') { ui.open = true; ui.bubbleOpen = true; renderWidget(); return startVoice(); }
    if (act === 'toggleMiniDrawer') { ui.open = !ui.open; renderWidget(); return; }
    if (act === 'dismissBubble') { ui.bubbleOpen = false; renderWidget(); return; }
    if (act === 'openFullPage') { ui.open = false; renderWidget(); goPage('assistant'); return; }
    if (act === 'toggleFloating') {
      const cur = getState()?.assistant?.floatingVisible !== false;
      setState(await api('assistantConfig', { floatingVisible: !cur }));
      if (!cur) { ui.bubbleOpen = true; toast('Yüzen Akıllı Asistan açıldı.'); }
      else { ui.open = false; toast('Yüzen görünüm kapatıldı. Sol menüdeki mikrofon simgesinden tekrar açabilirsin.'); }
      renderBoth(); return;
    }
    if (act === 'toggleWatchMenu') {
      const id = el.dataset.menuId || 'page';
      ui.watchMenuOpen = ui.watchMenuOpen === id ? '' : id;
      renderBoth(); return;
    }
    if (act === 'setWatchMode') {
      const mode = ['off', 'normal', 'detailed'].includes(el.dataset.val) ? el.dataset.val : 'normal';
      ui.watchMenuOpen = '';
      setState(await api('assistantConfig', { watchMode: mode, watchActions: mode !== 'off' }));
      const msg = mode === 'detailed'
        ? 'Yaptıklarını İzle: Detaylı (tüm pencereler, formlar ve yazımlar canlı izlenir).'
        : mode === 'normal'
          ? 'Yaptıklarını İzle: Normal (sayfa geçişleri ve ana adımlar gösterilir).'
          : 'Yaptıklarını İzle: Kapalı (arka planda hızlı ve sessiz uygulama).';
      toast(msg);
      renderBoth(); return;
    }
    if (act === 'toggleWatch') {
      const cur = resolveWatchMode(getState()?.assistant);
      const next = cur === 'off' ? 'normal' : cur === 'normal' ? 'detailed' : 'off';
      ui.watchMenuOpen = '';
      setState(await api('assistantConfig', { watchMode: next, watchActions: next !== 'off' }));
      toast(next === 'detailed' ? 'İzleme modu: Detaylı.' : next === 'normal' ? 'İzleme modu: Normal.' : 'İzleme modu: Kapalı.');
      renderBoth(); return;
    }
    if (act === 'toggleTts') {
      const cur = getState()?.assistant?.ttsEnabled !== false;
      if (cur) stopSpeech();
      setState(await api('assistantConfig', { ttsEnabled: !cur }));
      toast(!cur ? 'Türkçe sesli yanıt açıldı.' : 'Sesli yanıt kapatıldı.');
      renderBoth(); return;
    }
    if (act === 'setAuthMode') {
      (ui.settingsDraft ||= {}).authMode = el.dataset.val === 'api' ? 'api' : 'subscription';
      renderPage(); return;
    }
    if (act === 'refreshApiModels') {
      try {
        const next = await api('assistantRefreshApiModels', { provider: ui.settingsDraft?.apiProvider });
        setState(next);
        const prov = ui.settingsDraft?.apiProvider || next?.assistant?.apiProvider || 'gemini';
        const cnt = (next?.assistantApiModels?.[prov] || []).length;
        toast(cnt ? `${cnt} güncel model algılandı ve listelendi.` : 'Yeni model bulunamadı.');
        renderBoth();
      } catch (err) { toast(errorMsg(err)); }
      return;
    }
    if (act === 'pickMascot') {
      setState(await api('assistantConfig', { mascot: el.dataset.id }));
      const mName = mascotById(el.dataset.id).name;
      toast(`${mName} aktif maskot seçildi.`);
      renderBoth();
      if (getState()?.assistant?.wakeWord?.enabled && !ui.liveActive) {
        await stopWakeListener({ silent: true });
        void startWakeListener();
      }
      return;
    }
    if (act === 'toggleWakeWord') {
      const cur = Boolean(getState()?.assistant?.wakeWord?.enabled);
      const next = !cur;
      setState(await api('assistantConfig', { wakeWord: { enabled: next } }));
      if (next) {
        const phrase = mascotWakePhrases(getState()?.assistant?.mascot)[0];
        toast(`Sesle uyandırma açıldı: «${phrase}» dediğinde Canlı İletişim başlar.`);
        void refreshMicList();
        void startWakeListener();
      } else {
        await stopWakeListener({ silent: true });
        toast('Sesle uyandırma kapatıldı.');
      }
      renderBoth(); return;
    }
    if (act === 'refreshMics') {
      await refreshMicList();
      toast('Mikrofon listesi yenilendi.');
      return;
    }
    if (act === 'installWakeWord') {
      if (ui.installingWake) return;
      ui.installingWake = true;
      renderPage();
      try {
        ui.voiceCaps = await api('assistantInstallWakeWord', {});
        await refreshMicList();
        toast('Türkçe uyandırma ve mikrofon desteği kuruldu.');
        if (getState()?.assistant?.wakeWord?.enabled && !ui.liveActive) void startWakeListener();
      } catch (err) {
        toast(errorMsg(err));
      } finally {
        ui.installingWake = false;
        renderPage();
      }
      return;
    }
    if (act === 'toggleExternalControl') {
      const cur = Boolean(getState()?.assistant?.externalControl?.enabled);
      setState(await api('assistantConfig', { externalControl: { enabled: !cur } }));
      toast(!cur ? 'Program dışı çalışma açıldı. Yalnızca seçtiğin yetenekler ve izinli siteler kullanılabilir.' : 'Program dışı çalışma kapatıldı. Asistan yalnızca Katman içinde çalışır.');
      renderBoth(); return;
    }
    if (act === 'extToggleSite') {
      setState(await api('assistantExtToggleSite', { id: el.dataset.id }));
      renderBoth(); return;
    }
    if (act === 'extRemoveSite') {
      setState(await api('assistantExtRemoveSite', { id: el.dataset.id }));
      toast('Web sitesi listeden kaldırıldı.');
      renderBoth(); return;
    }
    if (act === 'extRemoveApp') {
      setState(await api('assistantExtRemoveApp', { id: el.dataset.id }));
      toast('Özel uygulama kaldırıldı.');
      renderBoth(); return;
    }
    if (act === 'previewMood') {
      ui.previewMood = ui.previewMood === el.dataset.val ? '' : el.dataset.val;
      renderBoth(); return;
    }
    if (act === 'confirmPlan') return executeApprovedPlan();
    if (act === 'rejectPlan') {
      const next = await api('assistantReject', {});
      setState(next); ui.revising = true; ui.bubbleOpen = true;
      const rejReply = next?.assistant?.lastReply || 'Tamam, iptal ettim. İsteğinde neyi düzelteyim?';
      if (ui.liveActive) {
        await speakInLiveMode(rejReply, liveSessionGen);
        return;
      }
      renderBoth();
      void speakText(rejReply);
      return;
    }
    if (act === 'analyzeDump') {
      const ta = document.querySelector('[data-asst-dump]');
      const txt = (ta?.value || ui.dumpDraft || '').trim();
      ui.dumpDraft = ''; if (ta) ta.value = '';
      return submitText(txt);
    }
    if (act === 'demo') return runDemo(Number(el.dataset.idx || 0));
    if (act === 'statusFilter') { ui.statusFilter = el.dataset.val || 'all'; renderPage(); return; }
    if (act === 'catFilter') { ui.category = el.dataset.val || 'Tümü'; renderPage(); return; }
    if (act === 'toggleTask') { setState(await api('assistantToggleTask', { id: el.dataset.id })); renderBoth(); return; }
    if (act === 'deleteTask') { setState(await api('assistantDeleteTask', { id: el.dataset.id })); renderBoth(); return; }
    if (act === 'cyclePriority') {
      const t = (getState()?.assistant?.tasks || []).find(x => x.id === el.dataset.id);
      const ord = ['low', 'medium', 'high'];
      setState(await api('assistantUpdateTask', { id: el.dataset.id, priority: ord[(ord.indexOf(t?.priority || 'medium') + 1) % ord.length] }));
      renderBoth(); return;
    }
    if (act === 'editTask') {
      if (el.dataset.editing) return;
      const id = el.dataset.id, orig = el.textContent.trim();
      el.dataset.editing = '1';
      const inp = document.createElement('input');
      inp.type = 'text'; inp.value = orig; inp.className = 'asst-inline-edit';
      let done = false;
      const commit = async () => {
        if (done) return; done = true;
        const val = inp.value.trim();
        if (val && val !== orig) setState(await api('assistantUpdateTask', { id, title: val }));
        renderBoth();
      };
      inp.onblur = commit;
      inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } else if (ev.key === 'Escape') { done = true; renderBoth(); } };
      el.textContent = ''; el.appendChild(inp); inp.focus(); inp.select();
      return;
    }
    if (act === 'clearCompleted') { setState(await api('assistantClearTasks', { mode: 'completed' })); toast('Tamamlananlar temizlendi.'); renderBoth(); return; }
    if (act === 'clearAllTasks') { setState(await api('assistantClearTasks', { mode: 'all' })); toast('Plan listesi sıfırlandı.'); renderBoth(); return; }
    if (act === 'endSession') {
      setState(await api('assistantEndSession', {}));
      ui.selectedSessionId = '';
      toast('Aktif ses kaydı kapatıldı; sonraki konuşman yeni kayıt açacak.');
      renderBoth(); return;
    }
    if (act === 'selectSession') { ui.selectedSessionId = el.dataset.id; renderPage(); return; }
    if (act === 'deleteSession') {
      setState(await api('assistantDeleteSession', { id: el.dataset.id }));
      if (ui.selectedSessionId === el.dataset.id) ui.selectedSessionId = '';
      toast('Konuşma kaydı silindi.'); renderBoth(); return;
    }
    if (act === 'clearSessions') {
      setState(await api('assistantClearSessions', {}));
      ui.selectedSessionId = '';
      toast('Tüm konuşma geçmişi temizlendi.'); renderBoth(); return;
    }
    if (act === 'copyList') {
      const list = getState()?.assistant?.tasks || [];
      if (!list.length) return toast('Kopyalanacak madde yok.');
      const txt = 'Katman DİKTE Planı\n\n' + list.map(t => `${t.completed ? '[x]' : '[ ]'} ${t.title}${t.timeframe ? ` (${t.timeframe})` : ''} · ${t.category || 'Diğer'}`).join('\n');
      await navigator.clipboard.writeText(txt);
      toast('Plan listesi panoya kopyalandı.'); return;
    }
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-asst]');
    if (btn) { e.stopPropagation(); void handleAction(btn.dataset.asst, btn); return; }
    if (ui.watchMenuOpen && !e.target.closest('.asst-watch-menu-wrap')) { ui.watchMenuOpen = ''; renderBoth(); }
    if (ui.ctxMenu && !e.target.closest('.asst-ctx-menu')) { ui.ctxMenu = false; renderWidget(); }
  });

  async function saveVoiceSettings() {
    if (ui.savingVoiceSettings) return;
    ui.savingVoiceSettings = true;
    const patch = { ...ui.settingsDraft, apiKey: apiKeyDraft, dictationGeminiKey: dictationKeyDraft };
    try {
      const state = await api('assistantConfig', patch);
      setState(state);
      ui.settingsDraft = {};
      apiKeyDraft = dictationKeyDraft = '';
      const section = document.querySelector('[data-asst-settings]');
      for (const input of section?.querySelectorAll('input[type="password"]') || []) input.value = '';
      renderBoth();
      toast('Bağlantı ve ses ayarları kaydedildi.');
      if (ui.liveActive) void api('assistantLiveStart', {}).catch(() => { });
    } catch (err) {
      toast(errorMsg(err));
    } finally {
      ui.savingVoiceSettings = false;
      renderPage();
    }
  }

  document.addEventListener('change', async e => {
    const wakeSel = e.target.closest('[data-asst-wake="mic"]');
    if (wakeSel) {
      const val = wakeSel.value;
      const wakePatch = {
        micDeviceId: val.startsWith('web:') ? val.slice(4) : '',
        micIndex: val.startsWith('py:') ? Number(val.slice(3)) : null,
        micLabel: val ? wakeSel.selectedOptions?.[0]?.textContent?.trim() || '' : ''
      };
      try {
        setState(await api('assistantConfig', { wakeWord: wakePatch }));
        renderBoth();
        if (getState()?.assistant?.wakeWord?.enabled && !ui.liveActive) {
          await stopWakeListener({ silent: true });
          void startWakeListener();
        }
      } catch (err) { toast(errorMsg(err)); }
      return;
    }

    const extCap = e.target.closest('[data-asst-ext-cap]');
    if (extCap) {
      const capId = extCap.dataset.asstExtCap;
      try {
        setState(await api('assistantConfig', { externalControl: { capabilities: { [capId]: Boolean(extCap.checked) } } }));
        renderBoth();
      } catch (err) { toast(errorMsg(err)); }
      return;
    }

    const extFlag = e.target.closest('[data-asst-ext-flag]');
    if (extFlag) {
      const flagId = extFlag.dataset.asstExtFlag;
      try {
        setState(await api('assistantConfig', { externalControl: { [flagId]: Boolean(extFlag.checked) } }));
        renderBoth();
      } catch (err) { toast(errorMsg(err)); }
      return;
    }

    const sel = e.target.closest('[data-asst-cfg]');
    if (!sel) return;
    const key = sel.dataset.asstCfg;
    let patch;
    if (key === 'engine') {
      patch = { engine: sel.value, model: '' };
    } else if (key === 'model') {
      // Model seçilirken bağlı CLI motorunu da her zaman senkron kaydet (motor-model uyuşmazlığını önler!)
      const engEl = document.querySelector('[data-asst-cfg="engine"]');
      const s = getState();
      const firstInst = Object.entries(registry).find(([k]) => s?.engines?.[k]?.installed)?.[0] || '';
      const activeEng = engEl?.value || s?.assistant?.engine || firstInst;
      patch = activeEng ? { engine: activeEng, model: sel.value } : { model: sel.value };
    } else if (key === 'apiProvider') {
      patch = { apiProvider: sel.value, apiModel: '' };
    } else if (key === 'voiceEngine') {
      const curTts = ui.settingsDraft?.ttsEngine || getState()?.assistant?.ttsEngine || 'ema';
      patch = sel.value === 'gemini'
        ? { voiceEngine: 'gemini', ttsEngine: ['gemini', 'ema', 'antalia', 'edge'].includes(curTts) ? curTts : 'ema', authMode: 'api', apiProvider: 'gemini' }
        : { voiceEngine: 'local', ttsEngine: ['ema', 'antalia', 'edge'].includes(curTts) ? curTts : 'ema' };
    } else if (key === 'silenceMs') {
      patch = { silenceMs: Number(sel.value) || 550 };
    } else {
      patch = { [key]: sel.value };
    }
    const instantKeys = ['ttsEngine', 'emaVoice', 'antaliaVoice', 'geminiVoice', 'ttsVoice', 'ttsRate', 'silenceMs', 'whisperModel', 'voiceEngine', 'watchSpeed'];
    if (instantKeys.includes(key) || !sel.closest('[data-asst-settings]')) {
      if (ui.settingsDraft) {
        for (const k of Object.keys(patch)) delete ui.settingsDraft[k];
      }
      try {
        setState(await api('assistantConfig', patch));
        renderBoth();
      } catch (err) {
        toast(errorMsg(err));
      }
    } else {
      if (key === 'apiProvider') apiKeyDraft = '';
      Object.assign(ui.settingsDraft ||= {}, patch);
      if (['engine', 'apiProvider'].includes(key)) renderPage();
    }
  });

  document.addEventListener('input', e => {
    if (e.target.matches('[data-asst-search]')) { ui.search = e.target.value; renderPage(); }
    else if (e.target.matches('[data-asst-dump]')) { ui.dumpDraft = e.target.value; }
    else if (e.target.closest('[data-asst-settings]')) {
      const { name, value } = e.target;
      if (name === 'apiKey') apiKeyDraft = value;
      if (name === 'dictationGeminiKey') dictationKeyDraft = value;
      if (name === 'apiModel' || name === 'apiBaseUrl') (ui.settingsDraft ||= {})[name] = value;
    }
  });

  document.addEventListener('submit', async e => {
    const extSiteForm = e.target.closest('[data-asst-ext-site-form]');
    if (extSiteForm) {
      e.preventDefault();
      const name = extSiteForm.querySelector('input[name="siteName"]')?.value?.trim() || '';
      const url = extSiteForm.querySelector('input[name="siteUrl"]')?.value?.trim() || '';
      if (!name || !url) return;
      try {
        setState(await api('assistantExtAddSite', { name, url }));
        extSiteForm.reset();
        toast(`«${name}» izinli web sitelerine eklendi.`);
        renderBoth();
      } catch (err) { toast(errorMsg(err)); }
      return;
    }
    const extAppForm = e.target.closest('[data-asst-ext-app-form]');
    if (extAppForm) {
      e.preventDefault();
      const name = extAppForm.querySelector('input[name="appName"]')?.value?.trim() || '';
      const target = extAppForm.querySelector('input[name="appTarget"]')?.value?.trim() || '';
      if (!name || !target) return;
      try {
        setState(await api('assistantExtAddApp', { name, target }));
        extAppForm.reset();
        toast(`«${name}» özel uygulamalara eklendi.`);
        renderBoth();
      } catch (err) { toast(errorMsg(err)); }
      return;
    }
    const liveForm = e.target.closest('[data-asst-live-form]');
    if (liveForm) {
      e.preventDefault();
      const inp = liveForm.querySelector('input[name="text"]');
      const txt = (inp?.value || '').trim();
      if (!txt) return;
      inp.value = '';
      void commitLiveUtterance({ typedText: txt });
      return;
    }
    const miniForm = e.target.closest('[data-asst-mini-form]');
    if (miniForm) {
      e.preventDefault();
      const inp = miniForm.querySelector('input[name="text"]');
      const txt = (inp?.value || '').trim();
      if (!txt) return;
      inp.value = '';
      if (ui.liveActive) void commitLiveUtterance({ typedText: txt });
      else void submitText(txt);
      return;
    }
    const apiForm = e.target.closest('[data-asst-api-form]');
    if (apiForm) {
      e.preventDefault();
      await saveVoiceSettings();
    }
  });

  document.addEventListener('keydown', e => {
    if (ui.liveExpanded && e.key === 'Escape') {
      e.preventDefault();
      ui.liveExpanded = false;
      renderBoth();
      return;
    }
    if (!isAssistantPage() || ui.liveExpanded) return;
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
    if (e.key === 'Escape' && (ui.dockState === 'recording' || ui.dockState === 'demo')) stopVoice(true);
    else if (e.code === 'Space' && !typing && !document.querySelector('#modal[open]')) {
      e.preventDefault();
      if (ui.liveActive) {
        if (['speaking', 'thinking', 'executing'].includes(ui.livePhase)) triggerBargeIn('');
        else if (ui.liveHasSpoken) void commitLiveUtterance();
      } else if (ui.dockState === 'idle') void startVoice();
      else if (ui.dockState === 'recording') stopVoice(false);
    }
  });

  window.addEventListener('resize', () => positionPopovers(), { passive: true });
  startWaveLoop();

  if (typeof window !== 'undefined' && window.katman?.onAssistantStream) {
    window.katman.onAssistantStream(ev => {
      if (ev?.wakeEvent) {
        const we = ev.wakeEvent;
        if (we.event === 'wake') {
          ui.wakeLastHeard = '';
          void onWakeTriggered(we);
        } else if (we.event === 'wake_heard') {
          ui.wakeLastHeard = String(we.text || '').trim().slice(0, 60);
          if (isAssistantPage()) renderPage();
        } else if (we.event === 'wake_status') {
          ui.wakeListening = Boolean(we.listening && getState()?.assistant?.wakeWord?.enabled && !ui.liveActive);
          ui.wakeError = we.error || '';
          ui.wakeSource = 'Türkçe · Whisper';
          renderBoth();
          if (we.error && !ui.liveActive) void startWakeListener({ browserOnly: true });
        }
        return;
      }
      if (ev?.requestId) {
        const entry = speechEntries.get(ev.requestId);
        if (entry && ev.chunk) { entry.chunks.push(ev); entry.wake?.(); }
        return;
      }
      if (!ev?.token || ev.token !== activeStreamToken) return;
      if (ev.text) {
        const capEl = document.querySelector('[data-asst-cap-text]');
        if (capEl && ((ui.liveActive && !ui.liveHasSpoken) || ui.dockState === 'processing')) capEl.textContent = ev.text;
      }
      if (ev.sentence && !ui.liveActive && resolveWatchMode(getState()?.assistant) !== 'off') {
        enqueueStreamSentence(ev.sentence, ev.token);
      }
    });
  }

  // Ses motoru durumunu, mikrofon listesini ve kayıtlıysa uyandırma dinleyicisini başlat
  setTimeout(() => {
    api('assistantVoiceStatus', {}).then(v => {
      ui.voiceCaps = v;
      void refreshMicList();
      if (getState()?.assistant?.wakeWord?.enabled && !ui.liveActive) {
        wakeAutoBooted = true;
        void startWakeListener();
      }
      if (isAssistantPage()) renderPage();
    }).catch(() => { });
  }, 1200);

  return {
    ui,
    renderWidget: () => {
      renderWidget();
      if (!wakeAutoBooted && !ui.wakeListening && !wakeStarting && !ui.liveActive && ui.dockState === 'idle' && getState()?.assistant?.wakeWord?.enabled) {
        wakeAutoBooted = true;
        void startWakeListener();
      }
    },
    stopLiveVoice,
    renderPageHtml: s => assistantPageHtml(s, ui),
    openMiniMascot: async () => {
      const s = getState();
      if (s?.assistant?.floatingVisible === false) setState(await api('assistantConfig', { floatingVisible: true }));
      ui.open = true; ui.bubbleOpen = true;
      renderBoth();
    }
  };
}

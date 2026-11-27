// Katman To-Do List (DİKTE — Sesli Görev Planlayıcı)
// Akıllı Asistan'dan tamamen bağımsız: Gemini 3 Flash ile sesli/metin görev ayıklama,
// toplu/tekil seçim ve Görev Panosu (yeni Yapılacak kartı) + Sohbet + dış araçlara gönderim.
import { esc, icon, registry, avatar, mark, modelsForEngine, memberDisplay } from './shared.js';
import { modal } from './forms.js';
import { openChatDestinations, buildSendPayload } from './kanban-dest.js';

export const TODO_FILTER_CATEGORIES = ['Tümü', 'İş & Proje', 'Yazılım', 'Alışveriş', 'Kişisel', 'Toplantı', 'Diğer'];

const PRIORITY_META = {
  high: ['Yüksek', 'is-high'],
  medium: ['Orta', 'is-med'],
  low: ['Normal', 'is-low']
};

const DEMO_SCENARIOS = [
  'Ya bugün gerçekten kafam çok dağınık, sabah kahvemi bile soğuk içtim. Neyse odaklanalım; önce şu ödeme ekranındaki API hatasını düzeltmem gerekiyor, kod tarafı öğlene kadar bitmeli. Bir de saat 16:00’da müşteriye güncel prototipi teslim edeceğim, linkleri kontrol etmeyi unutmayayım. Akşam eve geçerken de mutlaka markete uğrayıp zeytinyağı, süt ve filtre kahve alacağım.',
  'Of dün gece hiç uyuyamadım ama bugünkü işleri toparlamam lazım. İlk olarak yeni gelen mobil tasarım dosyasını inceleyip ekip arkadaşlarına geri bildirim yazacağım. Öğleden sonra 14:30’da proje durum toplantısına katılmam gerekiyor. Bir de akşamüstü elektrik faturasını ödeyip spor çantamı hazırlasam iyi olur.'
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

const fmtTimer = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

export function formatTodosText(list) {
  const items = (Array.isArray(list) ? list : []).filter(t => t && String(t.title || '').trim());
  if (!items.length) return { title: '', description: '' };
  if (items.length === 1) {
    const t = items[0];
    const meta = [t.category, t.timeframe, t.priority === 'high' ? 'Yüksek Öncelik' : ''].filter(Boolean).join(' · ');
    const lines = [t.title];
    if (t.detail) lines.push('', t.detail);
    if (meta) lines.push('', `[${meta}]`);
    return { title: t.title.slice(0, 180), description: lines.join('\n') };
  }
  const title = `To-Do Planı (${items.length} görev): ${items[0].title.slice(0, 60)}`;
  const lines = items.map((t, idx) => {
    const extras = [t.timeframe, t.category].filter(Boolean).join(' · ');
    const head = `${idx + 1}. ${t.title}${extras ? ` (${extras})` : ''}`;
    return t.detail ? `${head}\n   ${t.detail}` : head;
  });
  return { title: title.slice(0, 180), description: lines.join('\n') };
}

export function todoPageHtml(s, ui = {}) {
  const tp = s?.todoPlanner || { tasks: [], sessions: [], activeSessionId: '' };
  const tasks = Array.isArray(tp.tasks) ? tp.tasks : [];
  const sessions = Array.isArray(tp.sessions) ? tp.sessions : [];
  const selectedIds = ui.selected instanceof Set ? ui.selected : new Set();

  const total = tasks.length;
  const completedCnt = tasks.filter(t => t.completed).length;
  const activeCnt = total - completedCnt;
  const pct = total ? Math.round((completedCnt / total) * 100) : 0;

  const activeCategory = ui.category || 'Tümü';
  const activeStatus = ui.statusFilter || 'all';
  const searchQuery = String(ui.search || '').trim().toLocaleLowerCase('tr');

  const counts = {};
  for (const c of TODO_FILTER_CATEGORIES) counts[c] = 0;
  for (const t of tasks) {
    counts['Tümü']++;
    if (counts[t.category] !== undefined) counts[t.category]++;
    else counts['Diğer']++;
  }

  const pWeight = { high: 0, medium: 1, low: 2 };
  const filtered = tasks.filter(t => {
    if (activeCategory !== 'Tümü' && (t.category || 'Diğer') !== activeCategory) return false;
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

  const visibleIds = filtered.map(t => t.id);
  const selectedVisibleCnt = visibleIds.filter(id => selectedIds.has(id)).length;
  const allVisibleSel = visibleIds.length > 0 && selectedVisibleCnt === visibleIds.length;
  const selectedTotal = tasks.filter(t => selectedIds.has(t.id)).length;

  const activeSess = sessions.find(x => x.id === (ui.selectedSessionId || tp.activeSessionId)) || sessions[0] || null;
  const hasGeminiKey = Boolean(s?.assistantApiHints?.gemini);

  const taskRowsHtml = total === 0
    ? `<div class="todo-empty">
        <div class="todo-empty-ico">${icon('mic')}</div>
        <h3>Sesli dikte ile günlük planınızı oluşturun</h3>
        <p>Aşağıdaki ses çubuğundan konuşun veya dağınık notlarınızı yapıştırın. Gemini 3 Flash gereksiz detayları eleyip yalnızca net görevleri çıkarır; ardından tek tek veya topluca Görev Panosuna ya da sohbetlere gönderebilirsiniz.</p>
        <div class="todo-empty-demos">
          <button type="button" class="todo-btn-primary" data-todo="demo" data-idx="0">Örnek 1: Yazılım &amp; Alışveriş</button>
          <button type="button" class="todo-btn-ghost" data-todo="demo" data-idx="1">Örnek 2: Tasarım &amp; Toplantı</button>
        </div>
      </div>`
    : filtered.length === 0
      ? `<div class="todo-empty is-compact"><p>Seçili filtre veya arama kriterine uyan görev bulunamadı.</p></div>`
      : filtered.map(t => {
        const [pLbl, pCls] = PRIORITY_META[t.priority] || PRIORITY_META.medium;
        const isSel = selectedIds.has(t.id);
        return `<div class="todo-row${t.completed ? ' is-done' : ''}${isSel ? ' is-selected' : ''}" data-todo-row="${esc(t.id)}">
          <label class="todo-sel-wrap" title="Toplu gönderim veya silme için seç">
            <input type="checkbox" class="todo-sel-cb" data-todo-sel="${esc(t.id)}"${isSel ? ' checked' : ''} aria-label="${esc(t.title)} seç">
          </label>
          <button type="button" class="todo-done-btn${t.completed ? ' is-on' : ''}" data-todo="toggle" data-id="${esc(t.id)}" title="${t.completed ? 'Aktif yap' : 'Tamamlandı işaretle'}" aria-label="Görevi tamamla">${t.completed ? icon('check') : ''}</button>
          <div class="todo-row-main">
            <div class="todo-row-top">
              <p class="todo-row-title" data-todo="editTitle" data-id="${esc(t.id)}" title="Düzenlemek için tıkla">${esc(t.title)}</p>
              <div class="todo-row-acts">
                <button type="button" class="todo-send-btn" data-todo="openSend" data-id="${esc(t.id)}" title="Görev Panosuna, sohbete veya dış uygulamaya gönder">${icon('send')}<span>Gönder</span></button>
                <button type="button" class="todo-del-btn" data-todo="delete" data-id="${esc(t.id)}" title="Sil">${icon('x')}</button>
              </div>
            </div>
            ${t.detail ? `<p class="todo-row-detail">${esc(t.detail)}</p>` : ''}
            <div class="todo-row-pills">
              <span class="todo-cat-pill">${esc(t.category || 'Diğer')}</span>
              <button type="button" class="todo-prio-pill ${pCls}" data-todo="cyclePriority" data-id="${esc(t.id)}" title="Önceliği değiştir"><i></i><span>${pLbl}</span></button>
              ${t.timeframe ? `<span class="todo-time-pill mono">${icon('clock')}<span>${esc(t.timeframe)}</span></span>` : ''}
              ${t.sentCount > 0 ? `<span class="todo-sent-pill" title="Daha önce gönderildi">${icon('check-check')}<span>${esc(t.lastSentTo || 'Gönderildi')}${t.sentCount > 1 ? ` ×${t.sentCount}` : ''}</span></span>` : ''}
            </div>
          </div>
        </div>`;
      }).join('');

  const dockState = ui.dockState || 'idle';
  const showCaption = dockState !== 'idle' || Boolean(ui.captionText);

  return `<div class="todo-page" data-todo-page>
    <header class="todo-topbar">
      <div class="todo-brand">
        <div class="todo-brand-mark"><i></i><i></i><i></i><i></i></div>
        <strong>TO-DO LIST</strong>
        <span class="todo-brand-sub mono">DİKTE</span>
        <span class="todo-brand-sep"></span>
        <span class="todo-brand-date">${esc(fmtDateLong())}</span>
        <span class="todo-engine-badge${hasGeminiKey ? ' is-ok' : ''}" title="To-Do List sesli diktesi Akıllı Asistan'dan bağımsız olarak doğrudan Gemini 3 Flash ile çalışır">Gemini 3 Flash ${hasGeminiKey ? '✓' : '· Anahtar yok'}</span>
      </div>
      <div class="todo-top-controls">
        <div class="todo-prog-pill">
          <span class="mono">${completedCnt}/${total}</span>
          <div class="todo-prog-track"><i style="width:${pct}%"></i></div>
        </div>
        <button type="button" class="todo-pill-btn" data-todo="copyList" title="Görev listesini panoya kopyala">${icon('copy')}<span>Kopyala</span></button>
        <button type="button" class="todo-btn-primary is-sm" data-todo="openManualModal" title="Manuel görev veya metin ekle">${icon('plus')}<span>Metin / Görev</span></button>
      </div>
    </header>

    <div class="todo-workspace">
      <section class="todo-col-main">
        <div class="todo-head-row">
          <div>
            <h1>Günlük Plan</h1>
            <p>Konuşmalarınızdan süzülen net aksiyon maddeleri.</p>
          </div>
          <div class="todo-seg" role="group" aria-label="Durum filtresi">
            ${[['all', 'Tümü'], ['active', 'Aktif'], ['completed', 'Biten']].map(([k, lbl]) => `<button type="button" class="${activeStatus === k ? 'is-active' : ''}" data-todo="statusFilter" data-val="${k}">${lbl}</button>`).join('')}
          </div>
        </div>

        <div class="todo-filter-row">
          <div class="todo-cats">
            ${TODO_FILTER_CATEGORIES.map(cat => `<button type="button" class="todo-cat-btn${activeCategory === cat ? ' is-active' : ''}" data-todo="catFilter" data-val="${esc(cat)}"><span>${esc(cat)}</span>${counts[cat] > 0 ? `<em class="mono">${counts[cat]}</em>` : ''}</button>`).join('')}
          </div>
          <div class="todo-search">
            ${icon('search')}
            <input type="search" data-todo-search value="${esc(ui.search || '')}" placeholder="Görevlerde ara…">
          </div>
        </div>

        ${filtered.length ? `<div class="todo-bulk-bar${selectedTotal > 0 ? ' is-active' : ''}">
          <label class="todo-sel-all">
            <input type="checkbox" id="todoSelectAllCb"${allVisibleSel ? ' checked' : ''} aria-label="Listelenen tüm görevleri seç">
            <span>${selectedTotal > 0 ? `${selectedTotal} görev seçildi` : 'Toplu seçim (Tümünü seç)'}</span>
          </label>
          <div class="todo-bulk-acts">
            ${selectedTotal > 0 ? `
              <button type="button" class="todo-btn-primary is-sm" data-todo="openSendSelected">${icon('send')}<span>Seçilileri Gönder (${selectedTotal})</span></button>
              <button type="button" class="todo-pill-btn is-board" data-todo="openSendSelectedBoard" title="Seçili görevleri Görev Panosuna yeni Yapılacak kartı olarak gönder">${icon('columns-3')}<span>Panoya Gönder (${selectedTotal})</span></button>
              <button type="button" class="todo-pill-btn is-danger" data-todo="deleteSelected" title="Seçili görevleri sil">${icon('trash-2')}<span>Sil</span></button>
              <button type="button" class="todo-pill-btn" data-todo="clearSelection" title="Seçimi temizle">${icon('x')}</button>
            ` : `<span class="todo-bulk-hint">Soldaki kutucuklardan birden fazla görev seçip tek seferde gönderebilirsin.</span>`}
          </div>
        </div>` : ''}

        <div class="todo-list-card">
          <div class="todo-list-body">${taskRowsHtml}</div>
          ${total > 0 ? `<div class="todo-list-foot">
            <span class="mono">${activeCnt} aktif · ${completedCnt} tamamlanan</span>
            <div class="todo-foot-acts">
              ${completedCnt > 0 ? `<button type="button" data-todo="clearCompleted">Tamamlananları Temizle</button>` : ''}
              <button type="button" class="is-danger" data-todo="clearAll">Tümünü Sıfırla</button>
            </div>
          </div>` : ''}
        </div>
      </section>

      <aside class="todo-col-side">
        <section class="todo-side-card">
          <header class="todo-side-head">
            <span class="todo-side-title"><i class="todo-dot"></i>SON DİKTE ANALİZİ</span>
            ${activeSess && activeSess.filteredOutCount > 0 ? `<span class="todo-filter-badge mono">${activeSess.filteredOutCount} gereksiz elendi</span>` : ''}
          </header>
          <div class="todo-summary-box">
            ${activeSess
              ? `<p>${esc(activeSess.summary || 'Görevler ayıklandı.')}</p>`
              : `<p class="todo-muted">Henüz bir sesli kayıt işlenmedi. Aşağıdaki ses çubuğundan konuşmaya başlayın; gereksiz cümleler filtrelenip özetlenecektir.</p>`}
          </div>
          ${activeSess?.transcript ? `<div class="todo-raw-transcript">
            <div class="todo-raw-head">
              <span>Ham Ses Dökümü</span>
              <button type="button" class="todo-link-btn" data-todo="reprocessTranscript">Düzenle &amp; Yeniden Ayıkla</button>
            </div>
            <p class="todo-raw-body">${esc(activeSess.transcript)}</p>
          </div>` : ''}
        </section>

        <section class="todo-side-card">
          <header class="todo-side-head">
            <span class="todo-side-title">HIZLI METİN AYIKLAMA</span>
            <span class="todo-model-tag mono">Gemini 3 Flash</span>
          </header>
          <textarea class="todo-dump-ta" data-todo-dump rows="3" placeholder="Aklınızdakileri dağınık biçimde yazıp yapıştırabilirsiniz. Örn: 'Bugün çok yorgunum ama yarın login hatasını düzeltmem ve akşam marketten kahve almam lazım…'">${esc(ui.dumpDraft || '')}</textarea>
          <div class="todo-dump-foot">
            <button type="button" class="todo-link-btn" data-todo="demo" data-idx="0">Örnek Sesli Senaryo Dene →</button>
            <button type="button" class="todo-btn-primary is-sm" data-todo="analyzeDump"${dockState === 'processing' ? ' disabled' : ''}>Görevlere Ayır</button>
          </div>
        </section>

        <section class="todo-side-card">
          <header class="todo-side-head">
            <span class="todo-side-title">DİKTE GEÇMİŞİ</span>
            <div class="todo-hist-r">
              <span class="mono todo-hist-cnt">${sessions.length} kayıt</span>
              ${sessions.length ? `<button type="button" class="todo-hist-clear" data-todo="clearSessions">Temizle</button>` : ''}
            </div>
          </header>
          <div class="todo-hist-list">
            ${sessions.length
              ? sessions.map(sess => `<div class="todo-hist-row${activeSess?.id === sess.id ? ' is-active' : ''}" data-todo="selectSession" data-id="${esc(sess.id)}">
                  <div class="todo-hist-top">
                    <span class="mono">${esc(fmtShortStamp(sess.timestamp))}</span>
                    <div class="todo-hist-top-r">
                      <em class="mono">${sess.taskCount || 0} görev</em>
                      <button type="button" class="todo-hist-del" data-todo="deleteSession" data-id="${esc(sess.id)}" title="Kaydı sil">${icon('x')}</button>
                    </div>
                  </div>
                  <p>${esc(sess.summary || sess.transcript || '')}</p>
                </div>`).join('')
              : `<p class="todo-muted">Kayıt geçmişi burada listelenir.</p>`}
          </div>
        </section>
      </aside>
    </div>

    <div class="todo-dock-wrap">
      <div class="todo-dock-inner">
        <div class="todo-caption-pill${showCaption ? '' : ' is-hidden'}" data-todo-caption>
          <span class="todo-cap-dot is-${esc(dockState)}"></span>
          <div class="todo-cap-body">
            <div class="todo-cap-head">
              <span data-todo-cap-title>${esc(ui.statusTitle || 'Dinleniyor')}</span>
              <span class="mono" data-todo-cap-hint>${esc(ui.statusHint || 'Bitirmek için durdurun veya SPACE')}</span>
            </div>
            <p data-todo-cap-text>${esc(ui.captionText || 'Konuşmaya başlayabilirsiniz…')}</p>
          </div>
        </div>
        <div class="todo-voice-dock is-${esc(dockState)}">
          <button type="button" class="todo-mic-btn is-${esc(dockState)}" data-todo="toggleVoice" aria-label="To-Do List sesli dikteyi başlat veya durdur" title="Sesli dikte (Gemini 3 Flash)">
            ${dockState === 'recording' || dockState === 'demo'
              ? '<span class="todo-stop-sq"></span>'
              : dockState === 'processing'
                ? '<span class="todo-spinner"></span>'
                : icon('mic')}
          </button>
          <div class="todo-wave-box" data-todo="toggleVoice" title="Sesli dikteyi başlat / durdur">
            <canvas data-todo-wave></canvas>
          </div>
          <div class="todo-dock-right">
            ${dockState === 'recording' ? `<span class="todo-timer mono" data-todo-timer>${fmtTimer(ui.recordingSeconds || 0)}</span>` : ''}
            ${(dockState === 'recording' || dockState === 'demo') ? `<button type="button" class="todo-cancel-btn" data-todo="cancelVoice" title="Kaydı iptal et">${icon('x')}</button>` : ''}
            ${dockState === 'idle' ? `<span class="todo-space-kbd mono">SPACE</span>` : ''}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

export function createTodoController({ getState, setState, api, toast, errorMsg, goPage, isTodoPage, renderPage }) {
  const ui = {
    category: 'Tümü',
    statusFilter: 'all',
    search: '',
    dumpDraft: '',
    selectedSessionId: '',
    selected: new Set(),
    dockState: 'idle', // 'idle' | 'recording' | 'processing' | 'demo'
    recordingSeconds: 0,
    statusTitle: 'Dinleniyor',
    statusHint: 'Bitirmek için durdurun veya SPACE',
    captionText: ''
  };

  let audioContext = null, analyser = null, micStream = null, mediaRecorder = null;
  let audioChunks = [], timerInterval = null, demoInterval = null;
  let isCancelled = false, rafId = 0, freqData = null;
  const smoothBars = new Float32Array(48).fill(0.08);

  function syncSelectionWithState() {
    const valid = new Set((getState()?.todoPlanner?.tasks || []).map(t => t.id));
    for (const id of [...ui.selected]) if (!valid.has(id)) ui.selected.delete(id);
  }

  function refreshView() {
    syncSelectionWithState();
    if (!isTodoPage()) return;
    renderPage();
    const selAll = document.getElementById('todoSelectAllCb');
    if (selAll) {
      const cbs = [...document.querySelectorAll('.todo-sel-cb')];
      const checkedCnt = cbs.filter(c => c.checked).length;
      selAll.indeterminate = checkedCnt > 0 && checkedCnt < cbs.length;
    }
  }

  function updateCaptionDom() {
    const tEl = document.querySelector('[data-todo-cap-title]');
    const hEl = document.querySelector('[data-todo-cap-hint]');
    const cEl = document.querySelector('[data-todo-cap-text]');
    if (tEl) tEl.textContent = ui.statusTitle;
    if (hEl) hEl.textContent = ui.statusHint;
    if (cEl) cEl.textContent = ui.captionText || 'Konuşmaya başlayabilirsiniz…';
    for (const tm of document.querySelectorAll('[data-todo-timer]')) tm.textContent = fmtTimer(ui.recordingSeconds);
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

  function drawWave(canvas, t) {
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

    const count = Math.max(24, Math.min(48, Math.floor((w - 16) / 9)));
    const barW = 2.8;
    const span = w - 16;
    const step = count > 1 ? span / (count - 1) : 0;
    const startX = (w - span) / 2;
    const centerY = h / 2;
    const maxH = h * 0.84;

    if (ui.dockState === 'recording' && analyser) {
      if (!freqData || freqData.length !== analyser.frequencyBinCount) freqData = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(freqData);
    }

    for (let i = 0; i < count; i++) {
      const norm = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
      const bell = Math.exp(-2.35 * norm * norm);
      const env = 0.14 + 0.86 * bell;
      let target = 0.08;
      if (ui.dockState === 'recording' && analyser && freqData) {
        const usable = Math.floor(freqData.length * 0.58);
        const bin = Math.min(usable - 1, Math.max(1, Math.floor(Math.abs(norm) * usable)));
        const raw = (freqData[bin] * 0.6 + freqData[Math.max(0, bin - 1)] * 0.2 + freqData[Math.min(usable - 1, bin + 1)] * 0.2) / 255;
        target = Math.min(1, Math.max(0.1, (Math.pow(raw, 0.82) * 1.18 + 0.04 * Math.sin(t * 7 + i * 0.7)) * env));
      } else if (ui.dockState === 'demo') {
        const gate = Math.max(0, Math.sin(t * 3.1) * 0.5 + Math.sin(t * 7.3) * 0.35 + 0.45);
        target = Math.min(0.95, (0.1 + (Math.abs(Math.sin(t * 8.5 + i * 0.52)) * 0.55 + Math.abs(Math.cos(t * 5.2 - i * 0.31)) * 0.35) * gate) * env);
      } else if (ui.dockState === 'processing') {
        target = (0.12 + (Math.sin(t * 4.5 - i * 0.25) * 0.5 + 0.5) * 0.38) * env;
      } else {
        target = (0.07 + 0.06 * Math.sin(t * 1.45 + i * 0.28) + 0.14 * Math.abs(Math.sin(i * 0.95 + 0.4))) * env;
      }
      const prev = smoothBars[i] || 0.08;
      smoothBars[i] = prev + (target - prev) * (target > prev ? 0.38 : 0.16);
      const bh = Math.max(4, smoothBars[i] * maxH);
      const alpha = (ui.dockState === 'recording' || ui.dockState === 'demo')
        ? Math.min(0.96, 0.44 + smoothBars[i] * 0.54)
        : 0.36 + bell * 0.36;
      ctx.fillStyle = ui.dockState === 'recording'
        ? `rgba(210, 244, 122, ${alpha.toFixed(3)})`
        : `rgba(226, 228, 233, ${alpha.toFixed(3)})`;
      drawRoundedBar(ctx, startX + i * step - barW / 2, centerY - bh / 2, barW, bh, barW / 2);
    }
  }

  function startWaveLoop() {
    if (rafId) return;
    const loop = ts => {
      rafId = requestAnimationFrame(loop);
      const c = document.querySelector('canvas[data-todo-wave]');
      if (c) drawWave(c, ts * 0.001);
    };
    rafId = requestAnimationFrame(loop);
  }

  function downsampleTo16k(float32, inputRate) {
    if (!float32?.length) return new Int16Array(0);
    if (inputRate === 16000) {
      const out = new Int16Array(float32.length);
      for (let i = 0; i < float32.length; i++) {
        const v = Math.max(-1, Math.min(1, float32[i]));
        out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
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
      const v = Math.max(-1, Math.min(1, a + (b - a) * frac));
      out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    return out;
  }

  function encodePcm16WavBase64(pcm) {
    const total = pcm.length;
    if (!total) return '';
    const buf = new ArrayBuffer(44 + total * 2);
    const view = new DataView(buf);
    const wStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    wStr(0, 'RIFF'); view.setUint32(4, 36 + total * 2, true); wStr(8, 'WAVE');
    wStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    wStr(36, 'data'); view.setUint32(40, total * 2, true);
    let offset = 44;
    for (let i = 0; i < total; i++) { view.setInt16(offset, pcm[i], true); offset += 2; }
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function cleanupAudio() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (demoInterval) { clearInterval(demoInterval); demoInterval = null; }
    if (micStream) { micStream.getTracks().forEach(tr => tr.stop()); micStream = null; }
    if (audioContext) { try { audioContext.close(); } catch { } audioContext = null; }
    analyser = null; freqData = null; mediaRecorder = null; audioChunks = [];
  }

  async function submitVoiceBlob(blob) {
    ui.dockState = 'processing';
    ui.statusTitle = 'Gemini 3 Flash Analiz Ediyor';
    ui.statusHint = 'Gereksiz detaylar ayıklanıyor…';
    ui.captionText = 'Ses kaydından net görevler çıkarılıyor…';
    refreshView();
    try {
      const ab = await blob.arrayBuffer();
      let base64Audio = '';
      let mimeType = 'audio/wav';
      try {
        const dec = new OfflineAudioContext(1, 1, 16000);
        const decoded = await dec.decodeAudioData(ab.slice(0));
        base64Audio = encodePcm16WavBase64(downsampleTo16k(decoded.getChannelData(0), decoded.sampleRate));
      } catch {
        const bytes = new Uint8Array(ab);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        base64Audio = btoa(bin);
        mimeType = (blob.type || 'audio/webm').split(';')[0];
      }
      const res = await api('todoDictateVoice', { base64Audio, mimeType });
      ui.dockState = 'idle'; ui.captionText = '';
      if (res?.state) setState(res.state);
      if (res?.session?.id) ui.selectedSessionId = res.session.id;
      refreshView();
      toast(res?.addedCount > 0
        ? `${res.addedCount} net görev ayıklandı ve To-Do List’e eklendi.`
        : 'Konuşma çözümlendi ancak net bir görev aksiyonu tespit edilmedi.');
    } catch (err) {
      ui.dockState = 'idle'; ui.captionText = '';
      refreshView();
      toast(errorMsg(err));
    }
  }

  async function startVoice() {
    if (ui.dockState !== 'idle') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Mikrofon erişimi desteklenmiyor; sağdaki metin alanını kullanabilirsin.');
      return;
    }
    try {
      isCancelled = false;
      ui.recordingSeconds = 0;
      ui.statusTitle = 'Dinleniyor';
      ui.statusHint = 'Bitirmek için durdurun veya SPACE';
      ui.captionText = 'Yapılacakları doğal şekilde anlatabilirsiniz…';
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
        if (isCancelled) { ui.dockState = 'idle'; ui.captionText = ''; refreshView(); toast('Kayıt iptal edildi.'); return; }
        const blob = new Blob(chunks, { type: recMime });
        if (blob.size < 500) { ui.dockState = 'idle'; ui.captionText = ''; refreshView(); toast('Ses algılanmadı; lütfen biraz daha net konuş.'); return; }
        await submitVoiceBlob(blob);
      };
      mediaRecorder.start(250);
      ui.dockState = 'recording';
      refreshView();
      timerInterval = setInterval(() => { ui.recordingSeconds++; updateCaptionDom(); }, 1000);
    } catch (err) {
      cleanupAudio(); ui.dockState = 'idle'; ui.captionText = '';
      refreshView(); toast('Mikrofon izni alınamadı: ' + errorMsg(err));
    }
  }

  function stopVoice(cancel = false) {
    if (ui.dockState === 'demo') { cleanupAudio(); ui.dockState = 'idle'; ui.captionText = ''; refreshView(); return; }
    if (ui.dockState !== 'recording') return;
    isCancelled = cancel;
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
    else { cleanupAudio(); ui.dockState = 'idle'; ui.captionText = ''; refreshView(); }
  }

  async function submitRawText(rawText) {
    const clean = String(rawText || '').trim();
    if (!clean) return toast('Analiz edilecek bir metin gir.');
    ui.dockState = 'processing';
    ui.statusTitle = 'Metin Ayıklanıyor';
    ui.statusHint = 'Gemini 3 Flash gereksiz ifadeleri eliyor…';
    ui.captionText = clean.slice(0, 180);
    refreshView();
    try {
      const res = await api('todoAnalyzeText', { text: clean });
      ui.dockState = 'idle'; ui.captionText = '';
      if (res?.state) setState(res.state);
      if (res?.session?.id) ui.selectedSessionId = res.session.id;
      refreshView();
      toast(res?.addedCount > 0
        ? `${res.addedCount} net görev ayıklandı ve eklendi.`
        : 'Metin incelendi ancak net görev tespit edilmedi.');
    } catch (err) {
      ui.dockState = 'idle'; ui.captionText = '';
      refreshView();
      toast(errorMsg(err));
    }
  }

  function runDemo(idx = 0) {
    if (ui.dockState !== 'idle') return;
    const text = DEMO_SCENARIOS[idx % DEMO_SCENARIOS.length];
    const words = text.split(' ');
    let cur = 0;
    ui.dockState = 'demo';
    ui.statusTitle = 'Örnek Sesli Dikte';
    ui.statusHint = 'Canlı ses dalgası simülasyonu';
    ui.captionText = '';
    refreshView();
    demoInterval = setInterval(async () => {
      cur += 3;
      ui.captionText = words.slice(0, cur).join(' ');
      updateCaptionDom();
      if (cur >= words.length) {
        clearInterval(demoInterval); demoInterval = null;
        ui.dockState = 'idle';
        await submitRawText(text);
      }
    }, 105);
  }

  /* ==================== MANUEL GÖREV / AI METİN MODALI ==================== */
  function openManualModal(prefillText = '', defaultTab = 'ai') {
    let tab = prefillText ? 'ai' : defaultTab;
    const body = `<div class="todo-m-wrap">
      <div class="todo-m-tabs" role="tablist">
        <button type="button" class="todo-m-tab${tab === 'ai' ? ' is-active' : ''}" data-tm-tab="ai">${icon('sparkles')}<span>Yapay Zeka ile Ayıkla</span></button>
        <button type="button" class="todo-m-tab${tab === 'direct' ? ' is-active' : ''}" data-tm-tab="direct">${icon('plus')}<span>Tekil Görev Ekle</span></button>
      </div>
      <div data-tm-pane="ai"${tab === 'ai' ? '' : ' hidden'}>
        <p class="todo-m-note">Düzensiz notlarınızı veya günlük düşüncelerinizi yazın. Gemini 3 Flash gereksiz ifadeleri çıkarıp net görevlere dönüştürsün.</p>
        <label class="field"><span>Dikte / Not Metni</span>
          <textarea name="aiText" rows="5" placeholder="Örn: Önce login sayfasındaki hatayı düzelteceğim, sonra akşam marketten kahve alacağım…">${esc(prefillText)}</textarea>
        </label>
      </div>
      <div data-tm-pane="direct"${tab === 'direct' ? '' : ' hidden'}>
        <div class="fields">
          <label class="field"><span>Görev Başlığı</span><input name="title" maxlength="220" placeholder="Örn: Müşteriye son revizyon teslim edilecek"></label>
          <div class="two-fields">
            <label class="field"><span>Kategori</span>
              <select name="category">
                ${TODO_FILTER_CATEGORIES.filter(c => c !== 'Tümü').map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
              </select>
            </label>
            <label class="field"><span>Öncelik</span>
              <select name="priority">
                <option value="medium">Orta</option>
                <option value="high">Yüksek</option>
                <option value="low">Normal</option>
              </select>
            </label>
          </div>
          <div class="two-fields">
            <label class="field"><span>Zaman (İsteğe bağlı)</span><input name="timeframe" maxlength="80" placeholder="Örn: Yarın 14:00"></label>
            <label class="field"><span>Kısa Not (İsteğe bağlı)</span><input name="detail" maxlength="600" placeholder="Örn: PDF formatında"></label>
          </div>
        </div>
      </div>
    </div>`;

    modal('Görev veya Dikte Metni Ekle', body,
      `<button type="button" data-action="close">İptal</button><button type="submit" class="primary" id="todoManualSubmitBtn">${icon('check')}<span>${tab === 'ai' ? 'Analiz Et ve Ekle' : 'Listeye Ekle'}</span></button>`,
      async f => {
        if (tab === 'ai') {
          const txt = String(f.get('aiText') || '').trim();
          if (!txt) throw Error('Analiz edilecek bir metin yaz.');
          setTimeout(() => void submitRawText(txt), 10);
        } else {
          const title = String(f.get('title') || '').trim();
          if (!title) throw Error('Görev başlığı gerekli.');
          const res = await api('todoAddManual', {
            title,
            category: String(f.get('category') || 'İş & Proje'),
            priority: String(f.get('priority') || 'medium'),
            timeframe: String(f.get('timeframe') || ''),
            detail: String(f.get('detail') || '')
          });
          if (res?.state) setState(res.state);
          refreshView();
          toast('Görev To-Do List’e eklendi.');
        }
      }, { glyph: 'list-todo' });

    const form = document.getElementById('form');
    if (!form) return;
    const subBtn = form.querySelector('#todoManualSubmitBtn span');
    for (const b of form.querySelectorAll('[data-tm-tab]')) {
      b.onclick = () => {
        tab = b.dataset.tmTab;
        for (const x of form.querySelectorAll('[data-tm-tab]')) x.classList.toggle('is-active', x === b);
        for (const p of form.querySelectorAll('[data-tm-pane]')) p.hidden = p.dataset.tmPane !== tab;
        if (subBtn) subBtn.textContent = tab === 'ai' ? 'Analiz Et ve Ekle' : 'Listeye Ekle';
      };
    }
  }

  /* ==================== GÖNDER MODALI (KANBAN KARTI + GÖREV PANOSU + DIŞ ARAÇLAR) ==================== */
  function openSendModal(items, { initialDrawer = 'board' } = {}) {
    const picked = (Array.isArray(items) ? items : []).filter(Boolean);
    if (!picked.length) return toast('Gönderilecek en az bir görev seç.');
    const pickedIds = picked.map(t => t.id);
    let liveState = getState();
    const formatted = formatTodosText(picked);
    const engineIds = Object.keys(registry);
    const defaultEngine = () => engineIds.find(k => liveState?.engines?.[k]?.installed) || engineIds[0] || 'claude';

    let activeDrawer = '';
    let openDests = openChatDestinations(liveState);
    let chatTab = openDests.length ? 'open' : 'new';
    let chatNewKind = 'normal';
    let pickedEngine = defaultEngine();
    let pickedModel = '';
    let pickedAgent = liveState?.agents?.find(a => a.enabled)?.id || '';
    let pickedTeam = liveState?.teams?.[0]?.id || '';

    const modalTitle = picked.length === 1
      ? 'Görevi Gönder'
      : `Seçili ${picked.length} Görevi Gönder`;

    const body = `<div class="todo-send-modal">
      <div class="todo-send-preview">
        <label class="field"><span>Başlık</span><input type="text" id="todoSendTitle" value="${esc(formatted.title)}" maxlength="240"></label>
        <label class="field"><span>Gönderilecek Görev İçeriği</span><textarea id="todoSendDesc" rows="${picked.length > 1 ? 5 : 3}">${esc(formatted.description)}</textarea></label>
      </div>
      <div class="task-transfer-strip todo-send-strip" role="toolbar" aria-label="Gönderim hedefleri">
        <button type="button" id="tdSendBoardBtn" class="task-xfer-btn is-board-send">${icon('columns-3')}<span>Görev Panosuna Gönder</span></button>
        <button type="button" id="tdSendChatBtn" class="task-xfer-btn is-chat-send">${icon('message-square')}<span>Sohbete Gönder</span></button>
        ${liveState?.teams?.length ? `<button type="button" id="tdSendTeamBtn" class="task-xfer-btn">${icon('users')}<span>Agent Takımına Gönder</span></button>` : ''}
        ${liveState?.agents?.some(a => a.enabled) ? `<button type="button" id="tdSendAgentBtn" class="task-xfer-btn">${icon('bot')}<span>Ajana Gönder</span></button>` : ''}
        <button type="button" id="tdSendKatmanTermBtn" class="task-xfer-btn">${icon('square-terminal')}<span>Katman Terminal’e Gönder</span></button>
        <button type="button" id="tdSendAgyBtn" class="task-xfer-btn is-antigravity">${icon('orbit')}<span>Antigravity’ye Gönder</span></button>
        <button type="button" id="tdSendWarpBtn" class="task-xfer-btn">${icon('terminal')}<span>Warp’a Gönder</span></button>
        <button type="button" id="tdSendClaudeBtn" class="task-xfer-btn">${icon('sparkles')}<span>Claude Desktop’a Gönder</span></button>
        <button type="button" id="tdSendCodexBtn" class="task-xfer-btn">${icon('cpu')}<span>Codex’e Gönder</span></button>
        <button type="button" id="tdSendCopyBtn" class="task-xfer-btn">${icon('copy')}<span>Kopyala</span></button>
      </div>
      <div id="tdSendDrawer" class="task-xfer-drawer" hidden></div>
    </div>`;

    modal(modalTitle, body, `<button type="button" data-action="close">Kapat</button>`, null, { kind: 'todo-send', glyph: 'send' });

    const dlg = document.getElementById('modal');
    const titleEl = document.getElementById('todoSendTitle');
    const descEl = document.getElementById('todoSendDesc');
    const drawer = document.getElementById('tdSendDrawer');
    const setErr = msg => {
      const eEl = dlg?.querySelector('.form-error');
      if (eEl) eEl.textContent = msg ? errorMsg(msg) : '';
    };
    const getPayloadText = () => {
      const t = (titleEl?.value || '').trim();
      const d = (descEl?.value || '').trim();
      return { title: t || d.split('\n')[0]?.slice(0, 140) || 'Görev', text: d || t };
    };
    const markDispatched = async destLabel => {
      try {
        const next = await api('todoMarkSent', { ids: pickedIds, destLabel });
        if (next?.agents) setState(next);
      } catch { }
      for (const id of pickedIds) ui.selected.delete(id);
      refreshView();
    };
    const setActiveStripBtn = id => {
      for (const b of dlg.querySelectorAll('.todo-send-strip .task-xfer-btn')) {
        b.classList.toggle('is-active-dest', b.id === id);
      }
    };
    const closeDrawer = () => { activeDrawer = ''; setActiveStripBtn(''); if (drawer) { drawer.hidden = true; drawer.innerHTML = ''; } };

    /* --- 1. GÖREV PANOSUNA GÖNDER (YALNIZCA YENİ "YAPILACAK" KARTI) --- */
    function openBoardDrawer() {
      activeDrawer = 'board';
      setActiveStripBtn('tdSendBoardBtn');
      drawer.hidden = false;
      drawer.innerHTML = `<div class="task-xfer-head">
          <div><strong>${icon('columns-3')}Görev Panosuna Gönder</strong><small>Mevcut kartlara dokunmadan doğrudan <b>Yapılacak</b> sütununa yeni kart oluşturur.</small></div>
          <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
        </div>
        ${picked.length > 1 ? `<div class="task-xfer-targets">
          <label class="task-xfer-opt"><input type="radio" name="tdBoardMode" value="single" checked><span><b>Tek yeni "Yapılacak" kartında birleştir (Önerilen)</b><small>Seçili ${picked.length} görevi yukarıdaki içerikle tek kart olarak ekler.</small></span></label>
          <label class="task-xfer-opt"><input type="radio" name="tdBoardMode" value="per_task"><span><b>Her görev için ayrı yeni "Yapılacak" kartı oluştur</b><small>Görev panosundaki Yapılacak sütununa ${picked.length} ayrı yeni kart ekler.</small></span></label>
        </div>` : `<p class="task-xfer-note">Görev panosundaki <b>Yapılacak</b> sütununa yeni bir kart olarak eklenecek.</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="tdBoardGoChk"><span>Gönderdikten sonra Görev Panosuna git</span></label>
          <button type="button" class="primary mini" id="tdBoardGoBtn">${icon('plus')}Yapılacak Kartı Oluştur</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      drawer.querySelector('#tdBoardGoBtn').onclick = async () => {
        setErr('');
        const { title, text } = getPayloadText();
        const mode = drawer.querySelector('input[name="tdBoardMode"]:checked')?.value || 'single';
        const goBoard = Boolean(drawer.querySelector('#tdBoardGoChk')?.checked);
        const btn = drawer.querySelector('#tdBoardGoBtn');
        btn.disabled = true;
        try {
          const res = await api('todoSendToBoard', { ids: pickedIds, mode, title, description: text });
          if (res?.state) setState(res.state);
          for (const id of pickedIds) ui.selected.delete(id);
          dlg?.close();
          refreshView();
          toast(res?.createdCount > 1
            ? `${res.createdCount} yeni "Yapılacak" kartı Görev Panosuna eklendi.`
            : 'Yeni "Yapılacak" kartı Görev Panosuna eklendi.');
          if (goBoard) goPage('tasks');
        } catch (err) { setErr(err); } finally { if (btn.isConnected) btn.disabled = false; }
      };
    }

    /* --- 2. SOHBETE / TAKIMA / AJANA GÖNDER --- */
    const destGlyphHtml = dest => {
      if (!dest) return `<span class="channel-team">${icon('compass')}</span>`;
      if (dest.kind === 'normal') return `<span class="channel-team is-normal-cli">${mark(dest.engine || 'claude')}</span>`;
      if (dest.kind === 'team') return `<span class="channel-team">${icon('users')}</span>`;
      const ag = (liveState?.agents || []).find(a => a.id === dest.target);
      return ag ? avatar(ag) : `<span class="channel-team">${icon('bot')}</span>`;
    };
    const buildNewDest = kind => {
      if (kind === 'normal') {
        const eng = registry[pickedEngine] ? pickedEngine : defaultEngine();
        const mods = modelsForEngine(liveState, eng);
        const mod = pickedModel && mods.some(m => m.id === pickedModel) ? pickedModel : (mods[0]?.id || '');
        return { kind: 'normal', mode: 'normal', target: '__normal__', sessionId: '__new__', engine: eng, model: mod, title: registry[eng]?.name || eng, isNew: true };
      }
      if (kind === 'team') {
        const tm = (liveState?.teams || []).find(x => x.id === pickedTeam) || liveState?.teams?.[0];
        return tm ? { kind: 'team', mode: 'team', target: tm.id, sessionId: '__new__', title: tm.name, isNew: true } : null;
      }
      const ag = (liveState?.agents || []).find(a => a.enabled && a.id === pickedAgent) || (liveState?.agents || []).find(a => a.enabled);
      return ag ? { kind: 'agent', mode: 'individual', target: ag.id, sessionId: '__new__', title: ag.name, engine: ag.engine, isNew: true } : null;
    };

    async function sendToChatDest(dest, triggerBtn) {
      if (!dest) return;
      setErr('');
      const { title, text } = getPayloadText();
      if (!text) return setErr('Gönderilecek metin boş.');
      const payload = buildSendPayload(dest, { title, description: text, files: [], folders: [], plan: false });
      if (!payload) return;
      if (triggerBtn) triggerBtn.disabled = true;
      try {
        const res = await api('kanbanSendToChat', payload);
        await markDispatched(dest.title || 'Sohbet');
        dlg?.close();
        toast(dest.isNew ? 'Yeni sohbet açıldı ve görev gönderildi.' : 'Görev sohbete gönderildi.');
        window.dispatchEvent(new CustomEvent('katman-open-chat', { detail: { target: res.target, sessionId: res.sessionId } }));
      } catch (err) { setErr(err); } finally { if (triggerBtn?.isConnected) triggerBtn.disabled = false; }
    }

    async function openChatDrawer(presetNewKind = '') {
      activeDrawer = presetNewKind ? ('chat-' + presetNewKind) : 'chat';
      setActiveStripBtn(presetNewKind === 'team' ? 'tdSendTeamBtn' : presetNewKind === 'agent' ? 'tdSendAgentBtn' : 'tdSendChatBtn');
      drawer.hidden = false;
      try {
        const fresh = await api('state');
        if (fresh?.agents) { liveState = fresh; openDests = openChatDestinations(liveState); }
      } catch { }
      if (presetNewKind) { chatTab = 'new'; chatNewKind = presetNewKind; }
      else chatTab = openDests.length ? 'open' : 'new';

      const render = () => {
        if (!drawer.isConnected) return;
        const enabledAgents = (liveState?.agents || []).filter(a => a.enabled);
        const teams = liveState?.teams || [];
        const isNew = chatTab === 'new';
        const modeBtns = `<div class="task-dest-modes">
          <button type="button" class="task-dest-mode${chatNewKind === 'normal' ? ' is-active' : ''}" data-td-nk="normal">${icon('terminal')}<span>Normal sohbet</span></button>
          <button type="button" class="task-dest-mode${chatNewKind === 'agent' ? ' is-active' : ''}" data-td-nk="agent"${enabledAgents.length ? '' : ' disabled'}>${icon('bot')}<span>Bireysel ajan</span></button>
          <button type="button" class="task-dest-mode${chatNewKind === 'team' ? ' is-active' : ''}" data-td-nk="team"${teams.length ? '' : ' disabled'}>${icon('users')}<span>Ekip</span></button>
        </div>`;

        let newControls = modeBtns;
        if (chatNewKind === 'normal') {
          const eng = registry[pickedEngine] ? pickedEngine : defaultEngine();
          pickedEngine = eng;
          const mods = modelsForEngine(liveState, eng);
          if (!pickedModel || !mods.some(m => m.id === pickedModel)) pickedModel = mods[0]?.id || '';
          newControls += `<div class="task-eng-grid">${engineIds.map(k => `<button type="button" class="task-eng-chip${eng === k ? ' is-active' : ''}" data-td-eng="${esc(k)}">${mark(k)}<span><b>${esc(registry[k].name)}</b><small>${liveState?.engines?.[k]?.installed ? 'Kurulu' : 'CLI'}</small></span></button>`).join('')}</div>`
            + (mods.length ? `<label class="task-dest-field"><span>Model</span><select data-td-mod>${mods.map(m => `<option value="${esc(m.id)}"${m.id === pickedModel ? ' selected' : ''}>${esc(m.label || m.id)}</option>`).join('')}</select></label>` : '');
        } else if (chatNewKind === 'team') {
          if (!teams.some(x => x.id === pickedTeam)) pickedTeam = teams[0]?.id || '';
          newControls += teams.length
            ? `<div class="task-pick-list">${teams.map(tm => `<button type="button" class="task-pick-row${pickedTeam === tm.id ? ' is-active' : ''}" data-td-tm="${esc(tm.id)}"><span class="channel-team">${icon('users')}</span><span class="task-pick-copy"><b>${esc(tm.name)}</b><small>${tm.members.length} ekip üyesi · yeni oturum</small></span></button>`).join('')}</div>`
            : `<p class="task-xfer-note">Henüz oluşturulmuş bir ekip yok.</p>`;
        } else {
          if (!enabledAgents.some(a => a.id === pickedAgent)) pickedAgent = enabledAgents[0]?.id || '';
          newControls += enabledAgents.length
            ? `<div class="task-pick-list">${enabledAgents.map(ag => `<button type="button" class="task-pick-row${pickedAgent === ag.id ? ' is-active' : ''}" data-td-ag="${esc(ag.id)}">${avatar(ag)}<span class="task-pick-copy"><b>${esc(ag.name)}</b><small>${esc(memberDisplay(liveState, ag).roleTitle)} · ${esc(registry[ag.engine]?.name || ag.engine)}</small></span></button>`).join('')}</div>`
            : `<p class="task-xfer-note">Etkin bireysel ajan bulunamadı.</p>`;
        }

        drawer.innerHTML = `<div class="task-xfer-head">
            <div><strong>${icon('message-square')}${isNew ? 'Yeni oturum aç ve gönder' : 'Sohbete gönder · Açık oturumlar'}</strong><small>${isNew ? 'Normal CLI sohbeti, bireysel ajan veya ekip için yeni oturum başlatır.' : 'Açık bir oturuma tıklayıp anında gönder.'}</small></div>
            <div class="task-xfer-head-btns">
              ${isNew && openDests.length ? `<button type="button" class="mini" id="tdChatOpenTab">${icon('arrow-left')}Açık (${openDests.length})</button>` : ''}
              ${!isNew ? `<button type="button" class="mini primary" id="tdChatNewTab">${icon('plus')}Yeni</button>` : ''}
              <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
            </div>
          </div>
          ${isNew
            ? `${newControls}<div class="task-xfer-controls"><span class="task-xfer-note">Seçili hedef için yeni oturum açılır.</span><button type="button" class="primary mini" id="tdChatCreateSend">${icon('send')}Yeni Oturum Aç ve Gönder</button></div>`
            : `<div class="task-dest-list is-drawer">${openDests.map(d => `<div class="task-dest-row"><button type="button" class="task-dest-row-main" data-td-open="${esc(d.key)}">${destGlyphHtml(d)}<span class="task-dest-row-copy"><span class="task-dest-row-top"><b>${esc(d.title)}</b><span class="task-dest-kind is-${d.kind}">${esc(d.kindLabel)}</span></span><small>${esc(d.sub || d.kindLabel)}</small></span></button><button type="button" class="task-dest-send-mini" data-td-open="${esc(d.key)}">${icon('send')}<span>Gönder</span></button></div>`).join('')}</div>`}`;

        drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
        const openTabBtn = drawer.querySelector('#tdChatOpenTab');
        if (openTabBtn) openTabBtn.onclick = () => { chatTab = 'open'; render(); };
        const newTabBtn = drawer.querySelector('#tdChatNewTab');
        if (newTabBtn) newTabBtn.onclick = () => { chatTab = 'new'; render(); };
        for (const b of drawer.querySelectorAll('[data-td-open]')) b.onclick = () => {
          const hit = openDests.find(d => d.key === b.dataset.tdOpen);
          if (hit) void sendToChatDest(hit, b);
        };
        for (const b of drawer.querySelectorAll('[data-td-nk]')) b.onclick = () => { chatNewKind = b.dataset.tdNk; render(); };
        for (const b of drawer.querySelectorAll('[data-td-eng]')) b.onclick = () => { pickedEngine = b.dataset.tdEng; pickedModel = ''; render(); };
        const modSel = drawer.querySelector('[data-td-mod]');
        if (modSel) modSel.onchange = () => { pickedModel = modSel.value; };
        for (const b of drawer.querySelectorAll('[data-td-ag]')) b.onclick = () => { pickedAgent = b.dataset.tdAg; render(); };
        for (const b of drawer.querySelectorAll('[data-td-tm]')) b.onclick = () => { pickedTeam = b.dataset.tdTm; render(); };
        const goNew = drawer.querySelector('#tdChatCreateSend');
        if (goNew) goNew.onclick = () => {
          const d = buildNewDest(chatNewKind);
          if (!d) return setErr('Geçerli bir hedef seç.');
          void sendToChatDest(d, goNew);
        };
      };
      render();
    }

    /* --- 3. KATMAN TERMINAL --- */
    async function openTerminalDrawer() {
      activeDrawer = 'term';
      setActiveStripBtn('tdSendKatmanTermBtn');
      drawer.hidden = false;
      drawer.innerHTML = `<div class="task-xfer-head"><strong>Katman Terminal’e gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div><p class="task-xfer-note">Açık Katman terminalleri taranıyor…</p>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      let terms = [];
      try { const fr = await api('state'); terms = (fr?.terminals || []).filter(x => !x.closed); } catch { }
      if (activeDrawer !== 'term' || !drawer.isConnected) return;
      const def = terms.find(x => x.engine) || terms[0];
      drawer.innerHTML = `<div class="task-xfer-head">
          <div><strong>${icon('square-terminal')}Katman Terminal’e gönder</strong><small>${terms.length ? `${terms.length} açık terminal hazır` : 'Açık terminal yok'}</small></div>
          <div class="task-xfer-head-btns"><button type="button" class="mini" id="tdTermRef">${icon('refresh-cw')}Yenile</button><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div>
        </div>
        ${terms.length
          ? `<div class="task-xfer-targets">${terms.map(tm => `<label class="task-xfer-opt"><input type="radio" name="tdTermId" value="${esc(tm.id)}"${def?.id === tm.id ? ' checked' : ''}><span><b>${esc(tm.label || tm.engine || 'PowerShell')}</b><small class="mono">${esc(tm.cwd || liveState?.project || '')}</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">Açık Katman terminali yok. Önce Terminal sayfasından bir terminal açıp Yenile’ye bas.</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="tdTermSubmit"><span>Yapıştırdıktan sonra Enter ile başlat</span></label>
          <button type="button" class="primary mini" id="tdTermGo"${!terms.length ? ' disabled' : ''}>${icon('send')}Terminale Gönder</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      drawer.querySelector('#tdTermRef').onclick = () => void openTerminalDrawer();
      drawer.querySelector('#tdTermGo').onclick = async () => {
        setErr('');
        const { text } = getPayloadText();
        const tid = drawer.querySelector('input[name="tdTermId"]:checked')?.value || '';
        if (!tid) return setErr('Önce bir terminal seç.');
        const submit = Boolean(drawer.querySelector('#tdTermSubmit')?.checked);
        const btn = drawer.querySelector('#tdTermGo'); btn.disabled = true;
        try {
          const res = await api('sendToKatmanTerminal', { terminalId: tid, text, files: [], folders: [], pasteImages: false, submit });
          await markDispatched('Katman Terminal');
          dlg?.close();
          toast(res?.message || 'Katman Terminal’e gönderildi.');
          window.dispatchEvent(new CustomEvent('katman-open-terminal', { detail: { id: tid } }));
        } catch (err) { setErr(err); } finally { if (btn.isConnected) btn.disabled = false; }
      };
    }

    /* --- 4. ANTIGRAVITY --- */
    async function openAgyDrawer() {
      activeDrawer = 'agy';
      setActiveStripBtn('tdSendAgyBtn');
      drawer.hidden = false;
      drawer.innerHTML = `<div class="task-xfer-head"><strong>Antigravity’ye gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div><p class="task-xfer-note">Açık Antigravity pencereleri taranıyor…</p>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      let info = { installed: false, targets: [], message: '' };
      try { info = await api('antigravityTargets', {}); } catch (err) { info.message = errorMsg(err); }
      if (activeDrawer !== 'agy' || !drawer.isConnected) return;
      const list = info.targets || [];
      const def = list.find(x => x.matchesProject) || list[0];
      drawer.innerHTML = `<div class="task-xfer-head">
          <div><strong>${icon('orbit')}Antigravity’ye gönder</strong><small>${esc(info.message || 'Açık sohbetteki giriş alanına yapıştırır.')}</small></div>
          <div class="task-xfer-head-btns"><button type="button" class="mini" id="tdAgyRef">${icon('refresh-cw')}Yenile</button><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div>
        </div>
        ${list.length
          ? `<div class="task-xfer-targets">${list.map(w => `<label class="task-xfer-opt"><input type="radio" name="tdAgyId" value="${esc(w.id)}"${def?.id === w.id ? ' checked' : ''}><span><b>${esc(w.title)}</b><small class="mono">${esc(w.windowLabel)}${w.matchesProject ? ' · Bu proje' : ''}</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">${info.installed ? 'Açık Antigravity penceresi bulunamadı; Gönder dediğinde başlatılır.' : 'Antigravity kurulu görünmüyor.'}</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="tdAgyNew"><span>Yeni sohbet (Ctrl+Shift+L)</span></label>
          <label class="checkrow"><input type="checkbox" id="tdAgySubmit"><span>Enter ile gönder</span></label>
          <button type="button" class="primary mini" id="tdAgyGo"${!(list.length || info.installed) ? ' disabled' : ''}>${icon('send')}Antigravity’ye Gönder</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      drawer.querySelector('#tdAgyRef').onclick = () => void openAgyDrawer();
      drawer.querySelector('#tdAgyGo').onclick = async () => {
        setErr('');
        const { title, text } = getPayloadText();
        const pickedId = drawer.querySelector('input[name="tdAgyId"]:checked')?.value || '';
        const newChat = Boolean(drawer.querySelector('#tdAgyNew')?.checked);
        const submit = Boolean(drawer.querySelector('#tdAgySubmit')?.checked);
        const btn = drawer.querySelector('#tdAgyGo'); btn.disabled = true;
        try {
          const res = await api('sendToAntigravity', { targetId: pickedId, title, text, files: [], folders: [], newChat, submit });
          await markDispatched('Antigravity');
          dlg?.close();
          toast(res?.message || 'Antigravity’ye gönderildi.');
        } catch (err) { setErr(err); } finally { if (btn.isConnected) btn.disabled = false; }
      };
    }

    /* --- 5. WARP --- */
    async function openWarpDrawer() {
      activeDrawer = 'warp';
      setActiveStripBtn('tdSendWarpBtn');
      drawer.hidden = false;
      drawer.innerHTML = `<div class="task-xfer-head"><strong>Warp’a gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div><p class="task-xfer-note">Açık Warp pencereleri taranıyor…</p>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      let info = { targets: [], message: '' };
      try { info = await api('warpTargets', {}); } catch (err) { info.message = errorMsg(err); }
      if (activeDrawer !== 'warp' || !drawer.isConnected) return;
      const list = info.targets || [];
      const def = list.find(x => x.matchesProject && x.active) || list.find(x => x.matchesProject) || list[0];
      drawer.innerHTML = `<div class="task-xfer-head">
          <div><strong>${icon('terminal')}Warp’a gönder</strong><small>${esc(info.message || '')}</small></div>
          <div class="task-xfer-head-btns"><button type="button" class="mini" id="tdWarpRef">${icon('refresh-cw')}Yenile</button><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div>
        </div>
        ${list.length
          ? `<div class="task-xfer-targets">${list.map(w => `<label class="task-xfer-opt"><input type="radio" name="tdWarpId" value="${esc(w.id)}"${def?.id === w.id ? ' checked' : ''}><span><b>${esc(w.windowLabel)} · Sekme ${w.tabIndex}: ${esc(w.title)}</b><small class="mono">${esc(w.cwd || 'Açık pencere')}</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">Açık Warp penceresi bulunamadı. Bir Warp penceresi açıp Yenile’ye bas.</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="tdWarpSubmit"><span>Yapıştırdıktan sonra Enter ile başlat</span></label>
          <button type="button" class="primary mini" id="tdWarpGo"${!list.length ? ' disabled' : ''}>${icon('send')}Warp’a Gönder</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      drawer.querySelector('#tdWarpRef').onclick = () => void openWarpDrawer();
      drawer.querySelector('#tdWarpGo').onclick = async () => {
        setErr('');
        const { text } = getPayloadText();
        const pickedId = drawer.querySelector('input[name="tdWarpId"]:checked')?.value || '';
        if (!pickedId) return setErr('Önce bir Warp sekmesi seç.');
        const submit = Boolean(drawer.querySelector('#tdWarpSubmit')?.checked);
        const btn = drawer.querySelector('#tdWarpGo'); btn.disabled = true;
        try {
          const res = await api('sendToWarp', { targetId: pickedId, text, files: [], folders: [], submit });
          await markDispatched('Warp');
          dlg?.close();
          toast(res?.message || 'Warp’a gönderildi.');
        } catch (err) { setErr(err); } finally { if (btn.isConnected) btn.disabled = false; }
      };
    }

    /* --- 6. CLAUDE DESKTOP / CODEX --- */
    async function openDesktopDrawer(appKey) {
      activeDrawer = appKey;
      setActiveStripBtn(appKey === 'claude' ? 'tdSendClaudeBtn' : 'tdSendCodexBtn');
      drawer.hidden = false;
      const appName = appKey === 'claude' ? 'Claude Desktop' : 'Codex';
      drawer.innerHTML = `<div class="task-xfer-head"><strong>${esc(appName)}’a gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div><p class="task-xfer-note">Uygulama durumu kontrol ediliyor…</p>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      let st = {};
      try { st = (await api('desktopAppsStatus', {}))[appKey] || {}; } catch { }
      if (activeDrawer !== appKey || !drawer.isConnected) return;
      const stTxt = st.running ? 'Açık ve hazır' : st.installed || st.protocol ? 'Kurulu (otomatik açılacak)' : 'Kurulu değil (pano fallback)';
      drawer.innerHTML = `<div class="task-xfer-head">
          <div><strong>${icon(appKey === 'claude' ? 'sparkles' : 'cpu')}${esc(appName)}’a gönder</strong><small>${esc(stTxt)}</small></div>
          <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
        </div>
        <div class="task-xfer-targets">
          <label class="task-xfer-opt"><input type="radio" name="tdDeskMode" value="paste" checked><span><b>Otomatik odakla ve yapıştır (Önerilen)</b><small>Görev metnini doğrudan ${esc(appName)} penceresine yapıştırır.</small></span></label>
          <label class="task-xfer-opt"><input type="radio" name="tdDeskMode" value="deeplink"><span><b>Derin bağlantı (${appKey}://)</b><small>Yeni sohbet bağlantısıyla açar ve metni panoya kopyalar.</small></span></label>
          ${appKey === 'codex' ? `<label class="task-xfer-opt"><input type="radio" name="tdDeskMode" value="katman-cli"><span><b>Katman Normal Codex CLI Sohbeti</b><small>Uygulama içinden doğrudan Codex CLI oturumu başlatır.</small></span></label>` : ''}
        </div>
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="tdDeskNew"><span>Yeni sohbet (Ctrl+N)</span></label>
          <label class="checkrow"><input type="checkbox" id="tdDeskSubmit"><span>Enter ile gönder</span></label>
          <button type="button" class="primary mini" id="tdDeskGo">${icon('send')}${esc(appName)}’a Gönder</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      drawer.querySelector('#tdDeskGo').onclick = async () => {
        setErr('');
        const { title, text } = getPayloadText();
        const mode = drawer.querySelector('input[name="tdDeskMode"]:checked')?.value || 'paste';
        const newChat = Boolean(drawer.querySelector('#tdDeskNew')?.checked);
        const submit = Boolean(drawer.querySelector('#tdDeskSubmit')?.checked);
        const btn = drawer.querySelector('#tdDeskGo'); btn.disabled = true;
        try {
          if (mode === 'katman-cli') {
            await sendToChatDest({ kind: 'normal', mode: 'normal', target: '__normal__', sessionId: '__new__', engine: 'codex', model: '', title: 'Codex', isNew: true }, btn);
            return;
          }
          const res = await api('sendToDesktopApp', { app: appKey, mode, title, text, files: [], folders: [], newChat, submit });
          await markDispatched(appName);
          dlg?.close();
          toast(res?.message || `${appName}’a gönderildi.`);
        } catch (err) { setErr(err); } finally { if (btn.isConnected) btn.disabled = false; }
      };
    }

    document.getElementById('tdSendBoardBtn').onclick = () => openBoardDrawer();
    document.getElementById('tdSendChatBtn').onclick = () => void openChatDrawer('');
    const teamBtn = document.getElementById('tdSendTeamBtn');
    if (teamBtn) teamBtn.onclick = () => void openChatDrawer('team');
    const agBtn = document.getElementById('tdSendAgentBtn');
    if (agBtn) agBtn.onclick = () => void openChatDrawer('agent');
    document.getElementById('tdSendKatmanTermBtn').onclick = () => void openTerminalDrawer();
    document.getElementById('tdSendAgyBtn').onclick = () => void openAgyDrawer();
    document.getElementById('tdSendWarpBtn').onclick = () => void openWarpDrawer();
    document.getElementById('tdSendClaudeBtn').onclick = () => void openDesktopDrawer('claude');
    document.getElementById('tdSendCodexBtn').onclick = () => void openDesktopDrawer('codex');
    document.getElementById('tdSendCopyBtn').onclick = async () => {
      const { text } = getPayloadText();
      if (!text) return toast('Kopyalanacak metin boş.');
      await navigator.clipboard.writeText(text);
      toast('Görev metni panoya kopyalandı.');
    };

    if (initialDrawer === 'board') openBoardDrawer();
    else if (initialDrawer === 'chat') void openChatDrawer('');
  }

  /* ==================== OLAY YÖNETİCİLERİ ==================== */
  async function handleAction(act, el) {
    const tp = getState()?.todoPlanner || { tasks: [], sessions: [] };
    if (act === 'toggleVoice') {
      if (ui.dockState === 'idle') return startVoice();
      if (ui.dockState === 'recording' || ui.dockState === 'demo') return stopVoice(false);
      return;
    }
    if (act === 'cancelVoice') return stopVoice(true);
    if (act === 'demo') return runDemo(Number(el.dataset.idx || 0));
    if (act === 'statusFilter') { ui.statusFilter = el.dataset.val || 'all'; refreshView(); return; }
    if (act === 'catFilter') { ui.category = el.dataset.val || 'Tümü'; refreshView(); return; }
    if (act === 'openManualModal') return openManualModal('', 'ai');
    if (act === 'reprocessTranscript') {
      const activeSess = (tp.sessions || []).find(x => x.id === (ui.selectedSessionId || tp.activeSessionId)) || tp.sessions?.[0];
      return openManualModal(activeSess?.transcript || '', 'ai');
    }
    if (act === 'analyzeDump') {
      const ta = document.querySelector('[data-todo-dump]');
      const txt = (ta?.value || ui.dumpDraft || '').trim();
      ui.dumpDraft = ''; if (ta) ta.value = '';
      return submitRawText(txt);
    }
    if (act === 'toggle') {
      setState(await api('todoToggle', { id: el.dataset.id }));
      refreshView(); return;
    }
    if (act === 'delete') {
      ui.selected.delete(el.dataset.id);
      setState(await api('todoDelete', { id: el.dataset.id }));
      refreshView(); return;
    }
    if (act === 'deleteSelected') {
      const ids = [...ui.selected];
      if (!ids.length) return;
      ui.selected.clear();
      setState(await api('todoDelete', { ids }));
      toast(`${ids.length} görev silindi.`);
      refreshView(); return;
    }
    if (act === 'clearSelection') { ui.selected.clear(); refreshView(); return; }
    if (act === 'cyclePriority') {
      const item = (tp.tasks || []).find(x => x.id === el.dataset.id);
      const ord = ['low', 'medium', 'high'];
      const nextPrio = ord[(ord.indexOf(item?.priority || 'medium') + 1) % ord.length];
      setState(await api('todoUpdate', { id: el.dataset.id, priority: nextPrio }));
      refreshView(); return;
    }
    if (act === 'editTitle') {
      if (el.dataset.editing) return;
      const id = el.dataset.id, orig = el.textContent.trim();
      el.dataset.editing = '1';
      const inp = document.createElement('input');
      inp.type = 'text'; inp.value = orig; inp.className = 'todo-inline-edit';
      let done = false;
      const commit = async () => {
        if (done) return; done = true;
        const val = inp.value.trim();
        if (val && val !== orig) setState(await api('todoUpdate', { id, title: val }));
        refreshView();
      };
      inp.onblur = commit;
      inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } else if (ev.key === 'Escape') { done = true; refreshView(); } };
      el.textContent = ''; el.appendChild(inp); inp.focus(); inp.select();
      return;
    }
    if (act === 'openSend') {
      const item = (tp.tasks || []).find(x => x.id === el.dataset.id);
      if (!item) return;
      return openSendModal([item], { initialDrawer: 'board' });
    }
    if (act === 'openSendSelected' || act === 'openSendSelectedBoard') {
      const items = (tp.tasks || []).filter(t => ui.selected.has(t.id));
      if (!items.length) return toast('Önce göndermek istediğin görevleri seç.');
      return openSendModal(items, { initialDrawer: 'board' });
    }
    if (act === 'clearCompleted') {
      setState(await api('todoClear', { mode: 'completed' }));
      toast('Tamamlanan görevler temizlendi.'); refreshView(); return;
    }
    if (act === 'clearAll') {
      modal('Tüm görevler sıfırlansın mı?', '<p>To-Do List içindeki tüm görev maddeleri kalıcı olarak silinecek.</p>',
        `<button type="button" data-action="close">Vazgeç</button><button type="submit" class="danger">${icon('trash-2')}Tümünü Sil</button>`,
        async () => {
          ui.selected.clear();
          setState(await api('todoClear', { mode: 'all' }));
          toast('Tüm görevler temizlendi.'); refreshView();
        }, { glyph: 'trash-2' });
      return;
    }
    if (act === 'selectSession') { ui.selectedSessionId = el.dataset.id; refreshView(); return; }
    if (act === 'deleteSession') {
      setState(await api('todoDeleteSession', { id: el.dataset.id }));
      if (ui.selectedSessionId === el.dataset.id) ui.selectedSessionId = '';
      refreshView(); return;
    }
    if (act === 'clearSessions') {
      setState(await api('todoClearSessions', {}));
      ui.selectedSessionId = '';
      toast('Dikte geçmişi temizlendi.'); refreshView(); return;
    }
    if (act === 'copyList') {
      const list = tp.tasks || [];
      if (!list.length) return toast('Kopyalanacak görev yok.');
      const txt = 'Katman To-Do List (DİKTE)\n\n' + list.map(t => `${t.completed ? '[x]' : '[ ]'} ${t.title}${t.timeframe ? ` (${t.timeframe})` : ''} · ${t.category || 'Diğer'}`).join('\n');
      await navigator.clipboard.writeText(txt);
      toast('Görev listesi panoya kopyalandı.'); return;
    }
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-todo]');
    if (!btn) return;
    e.stopPropagation();
    void handleAction(btn.dataset.todo, btn);
  });

  document.addEventListener('change', e => {
    if (e.target.matches('[data-todo-sel]')) {
      const id = e.target.dataset.todoSel;
      if (e.target.checked) ui.selected.add(id); else ui.selected.delete(id);
      refreshView();
      return;
    }
    if (e.target.id === 'todoSelectAllCb') {
      const cbs = [...document.querySelectorAll('.todo-sel-cb')];
      for (const cb of cbs) {
        const id = cb.dataset.todoSel;
        if (e.target.checked) ui.selected.add(id); else ui.selected.delete(id);
      }
      refreshView();
    }
  });

  document.addEventListener('input', e => {
    if (e.target.matches('[data-todo-search]')) {
      const pos = e.target.selectionStart;
      ui.search = e.target.value;
      refreshView();
      const nextEl = document.querySelector('[data-todo-search]');
      if (nextEl) { nextEl.focus(); nextEl.setSelectionRange(pos, pos); }
    } else if (e.target.matches('[data-todo-dump]')) {
      ui.dumpDraft = e.target.value;
    }
  });

  document.addEventListener('keydown', e => {
    if (!isTodoPage()) return;
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
    if (e.key === 'Escape' && (ui.dockState === 'recording' || ui.dockState === 'demo')) {
      stopVoice(true);
    } else if (e.code === 'Space' && !typing && !document.querySelector('#modal[open]')) {
      e.preventDefault();
      if (ui.dockState === 'idle') void startVoice();
      else if (ui.dockState === 'recording') stopVoice(false);
    }
  });

  startWaveLoop();

  return {
    reset: () => {
      ui.selected.clear();
      ui.selectedSessionId = '';
    },
    renderPageHtml: s => {
      syncSelectionWithState();
      return todoPageHtml(s, ui);
    },
    postRender: () => {
      const selAll = document.getElementById('todoSelectAllCb');
      if (selAll) {
        const cbs = [...document.querySelectorAll('.todo-sel-cb')];
        const checkedCnt = cbs.filter(c => c.checked).length;
        selAll.indeterminate = checkedCnt > 0 && checkedCnt < cbs.length;
      }
    }
  };
}

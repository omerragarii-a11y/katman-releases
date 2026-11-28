// Katman Gömülü Yapay Zekâ Tarayıcı Paneli (Claude/Codex/Ego-Lite tarzı bölünmüş ekran + Proje Geçmişi + AgentShot).
import { esc, icon, option } from './shared.js';
import { modal } from './forms.js';

const STARTER_SITES = [
  { label: 'Google', url: 'https://www.google.com', ico: 'search', desc: 'Web araması' },
  { label: 'YouTube', url: 'https://www.youtube.com', ico: 'play-circle', desc: 'Video & içerik' },
  { label: 'Play Console', url: 'https://play.google.com/console', ico: 'smartphone', desc: 'Google Play yönetimi' },
  { label: 'GitHub', url: 'https://github.com', ico: 'git-branch', desc: 'Kod & repolar' },
  { label: 'Localhost :3000', url: 'http://localhost:3000', ico: 'terminal', desc: 'Yerel geliştirme sunucusu' },
  { label: 'Localhost :5173', url: 'http://localhost:5173', ico: 'zap', desc: 'Vite geliştirme sunucusu' }
];

const TOKEN_OPTIONS = [
  [600, '600 token · Ultra ekonomik'],
  [1200, '1.200 token · Dengeli (Önerilen)'],
  [2400, '2.400 token · Geniş sayfa'],
  [4000, '4.000 token · Derin inceleme']
];

export function browserPanelHtml(bState, { wide = false, settingsOpen = false } = {}) {
  if (!bState?.open) return '';
  const tabs = Array.isArray(bState.tabs) ? bState.tabs : [];
  const activeTab = tabs.find(t => t.id === bState.activeTabId) || tabs[0] || { id: '', title: 'Yeni sekme', url: '', isNewTab: true, loading: false, canGoBack: false, canGoForward: false };
  const settings = bState.settings || { agentEnabled: true, maxSnapshotTokens: 1200, autoOpenOnAgent: true };
  const history = Array.isArray(bState.history) ? bState.history : [];

  const tabsHtml = tabs.map(t => {
    const isAct = t.id === activeTab.id;
    return `<div class="kb-tab${isAct ? ' is-active' : ''}" data-kb-tab="${esc(t.id)}" role="tab" aria-selected="${isAct}">
      <button type="button" class="kb-tab-main" data-kb-select="${esc(t.id)}" title="${esc(t.url || t.title || 'Yeni sekme')}">
        <span class="kb-tab-ico">${t.loading ? icon('loader-2') : icon('globe')}</span>
        <span class="kb-tab-title">${esc(t.title || 'Yeni sekme')}</span>
      </button>
      <button type="button" class="kb-tab-x" data-kb-close="${esc(t.id)}" title="Sekmeyi kapat" aria-label="Sekmeyi kapat">${icon('x')}</button>
    </div>`;
  }).join('');

  const settingsPop = settingsOpen
    ? `<div class="kb-settings-pop" id="kbSettingsPop">
        <div class="kb-set-head"><strong>Tarayıcı &amp; Ajan Ayarları</strong><small>Token koruması</small></div>
        <label class="kb-set-row">
          <span><b>Ajan tarayıcı erişimi</b><small>Normal CLI, Bireysel ve Ekip ajanları sayfayı görebilir</small></span>
          <input type="checkbox" data-kb-set="agentEnabled" ${settings.agentEnabled !== false ? 'checked' : ''}>
        </label>
        <label class="kb-set-row">
          <span><b>Ajan kullanınca otomatik aç</b><small>Ajan web kontrolü başlattığında panel açılır</small></span>
          <input type="checkbox" data-kb-set="autoOpenOnAgent" ${settings.autoOpenOnAgent !== false ? 'checked' : ''}>
        </label>
        <label class="kb-set-field">
          <span>Sayfa okuma token limiti</span>
          <select data-kb-set="maxSnapshotTokens">${TOKEN_OPTIONS.map(([v, l]) => option(String(v), l, String(settings.maxSnapshotTokens || 1200))).join('')}</select>
        </label>
        <small class="kb-set-note">Paylaşımlı kalıcı oturum (persist:katman-browser): giriş yaptığın siteler (YouTube, Play Console vb.) açık kalır.</small>
      </div>`
    : '';

  const historyCardsHtml = history.length
    ? `<div class="kb-home-sec">
        <div class="kb-home-head"><span>Bu projedeki siteler</span><small>${history.length} kayıtlı</small></div>
        <div class="kb-quick-grid">${history.slice(0, 8).map(h => `<div class="kb-quick-card">
          <button type="button" class="kb-quick-open" data-kb-go="${esc(h.url)}" title="${esc(h.url)}">
            <span class="kb-quick-ico">${icon('globe')}</span>
            <strong>${esc(h.label || h.host || h.url)}</strong>
            <small>${esc(h.host || h.url)}</small>
          </button>
          <button type="button" class="kb-quick-del" data-kb-rm-hist="${esc(h.key || h.url)}" title="Geçmişten kaldır" aria-label="Kaldır">${icon('x')}</button>
        </div>`).join('')}</div>
      </div>`
    : '';

  const starterCardsHtml = `<div class="kb-home-sec">
    <div class="kb-home-head"><span>Hızlı Başlat</span><small>Tek tıkla aç</small></div>
    <div class="kb-quick-grid">${STARTER_SITES.map(st => `<div class="kb-quick-card">
      <button type="button" class="kb-quick-open" data-kb-go="${esc(st.url)}" title="${esc(st.url)}">
        <span class="kb-quick-ico">${icon(st.ico)}</span>
        <strong>${esc(st.label)}</strong>
        <small>${esc(st.desc)}</small>
      </button>
    </div>`).join('')}</div>
  </div>`;

  const viewportHtml = activeTab.isNewTab
    ? `<div class="kb-home">
        <div class="kb-home-hero">
          <div class="kb-home-brand">${icon('globe')}<span>Katman Tarayıcı</span><em>Kalıcı oturum · Token korumalı</em></div>
          <form class="kb-home-search" data-kb-nav-form>
            ${icon('search')}
            <input type="text" name="url" placeholder="Bir URL gir (ör. localhost:3000, youtube.com) veya ara…" autocomplete="off" autofocus>
            <button type="submit" class="mini primary">Git</button>
          </form>
        </div>
        ${historyCardsHtml}
        ${starterCardsHtml}
      </div>`
    : `<div class="kb-native-slot" id="kbNativeSlot" data-loading="${activeTab.loading ? '1' : '0'}">${activeTab.loading ? `<div class="kb-loading-pill">${icon('loader-2')}<span>Sayfa yükleniyor…</span></div>` : ''}</div>`;

  return `<aside id="katmanBrowserPane" class="panel katman-browser-pane${wide ? ' is-wide' : ''}" aria-label="Katman gömülü tarayıcı">
    <div class="kb-tabbar">
      <div class="kb-tabs" role="tablist">${tabsHtml}<button type="button" class="kb-tab-add" data-kb-act="newTab" title="Yeni sekme" aria-label="Yeni sekme">${icon('plus')}</button></div>
      <div class="kb-win-acts">
        <button type="button" class="kb-ico-btn${settingsOpen ? ' is-on' : ''}" data-kb-act="toggleSettings" title="Tarayıcı ve token limit ayarları" aria-label="Tarayıcı ayarları">${icon('sliders-horizontal')}</button>
        <button type="button" class="kb-ico-btn" data-kb-act="toggleWide" title="${wide ? 'Standart genişlik' : 'Tarayıcıyı genişlet'}" aria-label="Genişliği değiştir">${icon(wide ? 'minimize-2' : 'maximize-2')}</button>
        <button type="button" class="kb-ico-btn" data-kb-act="closePanel" title="Tarayıcı panelini kapat" aria-label="Tarayıcıyı kapat">${icon('x')}</button>
      </div>
      ${settingsPop}
    </div>
    <div class="kb-navbar">
      <div class="kb-nav-btns">
        <button type="button" class="kb-ico-btn" data-kb-act="back" title="Geri" aria-label="Geri" ${activeTab.canGoBack ? '' : 'disabled'}>${icon('arrow-left')}</button>
        <button type="button" class="kb-ico-btn" data-kb-act="forward" title="İleri" aria-label="İleri" ${activeTab.canGoForward ? '' : 'disabled'}>${icon('arrow-right')}</button>
        <button type="button" class="kb-ico-btn" data-kb-act="reload" title="Yenile" aria-label="Yenile" ${activeTab.isNewTab ? 'disabled' : ''}>${icon('refresh-cw')}</button>
        <button type="button" class="kb-ico-btn" data-kb-act="home" title="Başlangıç &amp; proje geçmişi" aria-label="Başlangıç">${icon('home')}</button>
      </div>
      <form class="kb-url-form" data-kb-nav-form>
        <input type="text" class="kb-url-input" name="url" value="${esc(activeTab.url || '')}" placeholder="URL gir veya ara…" autocomplete="off" aria-label="Adres çubuğu">
      </form>
      <div class="kb-nav-right">
        <button type="button" class="kb-shot-btn" data-kb-act="agentShot" title="AgentShot: Cihaza kaydetmeden anlık ekran görüntüsü al ve sohbete veya Kanban'a gönder" ${activeTab.isNewTab ? 'disabled' : ''}>${icon('camera')}<span>AgentShot</span></button>
        <button type="button" class="kb-agent-pill${settings.agentEnabled !== false ? ' is-on' : ''}" data-kb-act="toggleAgent" title="${settings.agentEnabled !== false ? 'Ajan erişimi açık (' + (settings.maxSnapshotTokens || 1200) + ' token limiti) · Kapatmak için tıkla' : 'Ajan erişimi kapalı · Açmak için tıkla'}">${icon('bot')}<span>${settings.agentEnabled !== false ? 'Ajan' : 'Kapalı'}</span></button>
      </div>
    </div>
    <div class="kb-viewport">${viewportHtml}</div>
  </aside>`;
}

export function openAgentShotModal({ shot, s, api, apply, toast, errorMsg, onAttachToChat }) {
  const tasks = (s?.tasks || []).filter(t => t && t.status !== 'Bitti');
  const taskOpts = tasks.map(t => option(t.id, `[${t.status}] ${t.title || 'Başlıksız'}`, tasks[0]?.id || '')).join('');
  const statuses = ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Beklemede'];
  const body = `<div class="kb-shot-modal">
    <div class="kb-shot-preview">
      <img src="${shot.dataUrl}" alt="AgentShot önizleme">
      <div class="kb-shot-meta"><strong>${esc(shot.title || 'Tarayıcı görüntüsü')}</strong><small class="mono">${esc(shot.url || '')} · ${shot.width}×${shot.height}</small></div>
    </div>
    <div class="kb-shot-actions">
      <button type="button" class="primary" data-shot-chat>${icon('message-square-plus')}<span>Aktif sohbete ekle</span></button>
      <div class="kb-shot-divider"><span>veya Kanban görev panosuna gönder</span></div>
      <div class="kb-shot-kanban-grid">
        <div class="kb-shot-box">
          <strong>Yeni Kanban kartı oluştur</strong>
          <input type="text" id="shotNewTitle" maxlength="240" value="${esc(('Tarayıcı: ' + (shot.title || 'İnceleme')).slice(0, 120))}" placeholder="Kart başlığı">
          <div class="kb-shot-row2">
            <select id="shotNewStatus">${statuses.map(st => option(st, st, 'Yapılacak')).join('')}</select>
            <button type="button" class="mini primary" data-shot-new-card>${icon('plus')}<span>Kart oluştur</span></button>
          </div>
          <textarea id="shotNewNote" rows="2" placeholder="İsteğe bağlı not / yapılacak detay…"></textarea>
        </div>
        <div class="kb-shot-box">
          <strong>Mevcut Kanban kartına ekle</strong>
          <select id="shotExistTask" ${tasks.length ? '' : 'disabled'}>${taskOpts || option('', 'Açık kart yok', '')}</select>
          <textarea id="shotExistNote" rows="2" placeholder="Karta eklenecek not (isteğe bağlı)…"></textarea>
          <button type="button" class="mini" data-shot-exist-card ${tasks.length ? '' : 'disabled'}>${icon('paperclip')}<span>Seçili karta ekle</span></button>
        </div>
      </div>
    </div>
  </div>`;

  modal('AgentShot · Anlık Tarayıcı Yakalama', body, '<button type="button" data-action="close">Kapat</button>', null, { kind: 'agentshot', glyph: 'camera' });
  const form = document.querySelector('#form');
  if (!form) return;

  form.querySelector('[data-shot-chat]')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const saved = await api('browser', { op: 'agentShot', saveToAttach: true });
      if (saved?.file) {
        onAttachToChat?.(saved.file, saved.url, saved.title);
        document.querySelector('#modal')?.close();
        toast('AgentShot aktif sohbete eklendi (cihaza kaydedilmedi).');
      }
    } catch (err) { toast(errorMsg(err)); } finally { b.disabled = false; }
  });

  form.querySelector('[data-shot-new-card]')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const title = document.querySelector('#shotNewTitle')?.value || '';
      const status = document.querySelector('#shotNewStatus')?.value || 'Yapılacak';
      const note = document.querySelector('#shotNewNote')?.value || '';
      const res = await api('browser', { op: 'agentShotToKanban', title, status, note });
      if (res?.state) apply(res.state);
      document.querySelector('#modal')?.close();
      toast(`Yeni Kanban kartı oluşturuldu: "${res?.title || title}"`);
    } catch (err) { toast(errorMsg(err)); } finally { b.disabled = false; }
  });

  form.querySelector('[data-shot-exist-card]')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const taskId = document.querySelector('#shotExistTask')?.value || '';
      const note = document.querySelector('#shotExistNote')?.value || '';
      if (!taskId) return;
      const res = await api('browser', { op: 'agentShotToKanban', taskId, note });
      if (res?.state) apply(res.state);
      document.querySelector('#modal')?.close();
      toast(`AgentShot "${res?.title || 'kart'}" içine eklendi.`);
    } catch (err) { toast(errorMsg(err)); } finally { b.disabled = false; }
  });
}

export function createBrowserController({ getState, api, apply, toast, errorMsg, onAttachToChat }) {
  let bState = null;
  let wide = false;
  let preferredWidth = null;
  let settingsOpen = false;
  let resizeObs = null;
  let boundsRaf = 0;
  let lastRenderKey = '';

  const syncBounds = () => {
    cancelAnimationFrame(boundsRaf);
    boundsRaf = requestAnimationFrame(() => {
      const slot = document.querySelector('#kbNativeSlot');
      if (!slot || !slot.isConnected) {
        void api('browser', { op: 'bounds', bounds: { x: 0, y: 0, width: 0, height: 0 } }).catch(() => { });
        return;
      }
      const r = slot.getBoundingClientRect();
      void api('browser', {
        op: 'bounds',
        bounds: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }
      }).catch(() => { });
    });
  };

  const syncOverlaySuspension = () => {
    const modalOpen = Boolean(document.querySelector('#modal')?.open);
    const readerOpen = Boolean(document.querySelector('#docReaderOverlay') && !document.querySelector('#docReaderOverlay').hidden);
    const shouldSuspend = modalOpen || readerOpen || settingsOpen;
    void api('browser', { op: 'suspend', value: shouldSuspend }).catch(() => { });
  };

  // Modal veya belge okuyucu açıldığında yerel WebContentsView'i geçici gizle ki üstüne binmesin
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    const mo = new MutationObserver(() => { if (bState?.open) syncOverlaySuspension(); });
    const modalEl = document.querySelector('#modal');
    if (modalEl) mo.observe(modalEl, { attributes: true, attributeFilter: ['open'] });
    mo.observe(document.body, { childList: true, subtree: false });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => { if (bState?.open) syncBounds(); });
  }

  const mountIntoChat = () => {
    const grid = document.querySelector('.conversation-grid');
    if (!grid) {
      if (bState?.open) void api('browser', { op: 'suspend', value: true }).catch(() => { });
      return;
    }
    const existing = grid.querySelector('#katmanBrowserPane');
    if (!bState?.open) {
      existing?.remove();
      grid.classList.remove('has-browser-pane', 'has-browser-wide');
      grid.style.removeProperty('--kb-width');
      resizeObs?.disconnect();
      resizeObs = null;
      lastRenderKey = '';
      return;
    }
    grid.classList.add('has-browser-pane');
    grid.classList.toggle('has-browser-wide', wide);
    if (preferredWidth !== null) grid.style.setProperty('--kb-width', preferredWidth + '%');
    else grid.style.removeProperty('--kb-width');

    const renderKey = JSON.stringify([bState, wide, settingsOpen]);
    if (existing && existing.isConnected && lastRenderKey === renderKey) {
      syncOverlaySuspension();
      syncBounds();
      return;
    }
    lastRenderKey = renderKey;

    const urlFocused = document.activeElement?.classList?.contains('kb-url-input');
    const urlVal = urlFocused ? document.activeElement.value : null;

    const tpl = document.createElement('template');
    tpl.innerHTML = browserPanelHtml(bState, { wide, settingsOpen });
    const nextPane = tpl.content.firstElementChild;
    if (existing) existing.replaceWith(nextPane);
    else grid.appendChild(nextPane);

    if (urlFocused && urlVal !== null) {
      const inp = nextPane.querySelector('.kb-url-input');
      if (inp) { inp.value = urlVal; inp.focus(); }
    }

    const divider = document.createElement('div');
    divider.className = 'kb-divider';
    divider.tabIndex = 0;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-orientation', 'vertical');
    divider.setAttribute('aria-label', 'Tarayıcı panelinin genişliği');
    divider.setAttribute('aria-valuemin', '22');
    divider.setAttribute('aria-valuemax', '65');
    const resize = percent => {
      const width = grid.getBoundingClientRect().width;
      const reserved = Array.from(grid.children).reduce((total, child) => {
        if (child === nextPane || child.getClientRects().length === 0) return total;
        return total + (child.matches('.chat-main') ? 300 : child.getBoundingClientRect().width);
      }, 0);
      const max = Math.max(22, Math.min(65, 100 * (width - reserved) / width));
      preferredWidth = Math.min(max, Math.max(22, percent));
      divider.setAttribute('aria-valuenow', String(Math.round(preferredWidth)));
      grid.style.setProperty('--kb-width', preferredWidth + '%');
      syncBounds();
    };
    const current = () => 100 * nextPane.getBoundingClientRect().width / grid.getBoundingClientRect().width;
    divider.setAttribute('aria-valuenow', String(Math.round(current())));
    divider.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      divider.focus();
      divider.setPointerCapture(e.pointerId);
    });
    divider.addEventListener('pointermove', e => {
      if (!divider.hasPointerCapture(e.pointerId)) return;
      const rect = grid.getBoundingClientRect();
      resize(100 * (rect.right - e.clientX) / rect.width);
    });
    divider.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      resize(current() + (e.key === 'ArrowLeft' ? 3 : -3));
    });
    nextPane.prepend(divider);
    bindPane(nextPane);
    resizeObs?.disconnect();
    const slot = nextPane.querySelector('#kbNativeSlot');
    if (slot && typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(syncBounds);
      resizeObs.observe(slot);
    }
    syncOverlaySuspension();
    syncBounds();
  };

  const bindPane = (pane) => {
    if (!pane) return;
    pane.addEventListener('submit', async e => {
      const form = e.target.closest?.('[data-kb-nav-form]');
      if (!form) return;
      e.preventDefault();
      const val = String(form.querySelector('input[name="url"]')?.value || '').trim();
      if (!val) return;
      try {
        setState(await api('browser', { op: 'navigate', url: val }));
      } catch (err) { toast(errorMsg(err)); }
    });

    pane.addEventListener('change', async e => {
      const setEl = e.target.closest?.('[data-kb-set]');
      if (!setEl) return;
      const k = setEl.dataset.kbSet;
      const val = setEl.type === 'checkbox' ? setEl.checked : Number(setEl.value);
      try {
        setState(await api('browser', { op: 'settings', settings: { [k]: val } }));
      } catch (err) { toast(errorMsg(err)); }
    });

    pane.addEventListener('click', async e => {
      const goBtn = e.target.closest?.('[data-kb-go]');
      if (goBtn) {
        try { setState(await api('browser', { op: 'navigate', url: goBtn.dataset.kbGo })); } catch (err) { toast(errorMsg(err)); }
        return;
      }
      const rmHist = e.target.closest?.('[data-kb-rm-hist]');
      if (rmHist) {
        try { setState(await api('browser', { op: 'removeHistory', key: rmHist.dataset.kbRmHist })); } catch (err) { toast(errorMsg(err)); }
        return;
      }
      const selTab = e.target.closest?.('[data-kb-select]');
      if (selTab) {
        try { setState(await api('browser', { op: 'selectTab', tabId: selTab.dataset.kbSelect })); } catch (err) { toast(errorMsg(err)); }
        return;
      }
      const clsTab = e.target.closest?.('[data-kb-close]');
      if (clsTab) {
        try { setState(await api('browser', { op: 'closeTab', tabId: clsTab.dataset.kbClose })); } catch (err) { toast(errorMsg(err)); }
        return;
      }
      const actBtn = e.target.closest?.('[data-kb-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.kbAct;
      try {
        if (act === 'closePanel') {
          settingsOpen = false;
          setState(await api('browser', { op: 'close' }));
          return;
        }
        if (act === 'toggleWide') {
          preferredWidth = null;
          wide = !wide;
          mountIntoChat();
          return;
        }
        if (act === 'toggleSettings') {
          settingsOpen = !settingsOpen;
          mountIntoChat();
          return;
        }
        if (act === 'toggleAgent') {
          const cur = bState?.settings?.agentEnabled !== false;
          setState(await api('browser', { op: 'settings', settings: { agentEnabled: !cur } }));
          toast(!cur ? 'Ajan tarayıcı erişimi açıldı.' : 'Ajan tarayıcı erişimi kapatıldı.');
          return;
        }
        if (act === 'agentShot') {
          actBtn.disabled = true;
          try {
            const shot = await api('browser', { op: 'agentShot', saveToAttach: false });
            openAgentShotModal({ shot, s: getState(), api, apply, toast, errorMsg, onAttachToChat });
          } finally {
            actBtn.disabled = false;
          }
          return;
        }
        if (['newTab', 'back', 'forward', 'reload', 'home'].includes(act)) {
          setState(await api('browser', { op: act }));
        }
      } catch (err) { toast(errorMsg(err)); }
    });
  };

  const setState = (next) => {
    if (!next || typeof next !== 'object') return;
    bState = next;
    mountIntoChat();
    // Yan dock'taki Tarayıcı butonunun aktif rozetini tazele
    const dockBtn = document.querySelector('#chatSideDock [data-action="toggleBrowserPane"]');
    if (dockBtn) dockBtn.classList.toggle('is-active-browser', Boolean(bState.open));
  };

  return {
    getState: () => bState,
    setState,
    mountIntoChat,
    syncBounds,
    suspend: (v) => void api('browser', { op: 'suspend', value: Boolean(v) }).catch(() => { }),
    toggle: async () => {
      const next = await api('browser', { op: 'toggle' });
      setState(next);
      return next;
    }
  };
}

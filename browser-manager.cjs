// Katman Gömülü Yapay Zekâ Tarayıcısı (Electron WebContentsView + Kalıcı Oturum + Token-Bütçeli DOM + AgentShot).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const BROWSER_PARTITION = 'persist:katman-browser';
const VALID_TOKEN_BUDGETS = new Set([600, 1200, 2400, 4000]);
const DEFAULT_BROWSER_SETTINGS = Object.freeze({
  agentEnabled: true,
  maxSnapshotTokens: 1200,
  maxScreenshotWidth: 1024,
  autoOpenOnAgent: true
});
const MAX_HISTORY_ITEMS = 24;
const MAX_TABS = 12;

function normalizeBrowserSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const tok = Number(src.maxSnapshotTokens);
  const w = Number(src.maxScreenshotWidth);
  return {
    agentEnabled: src.agentEnabled !== false,
    maxSnapshotTokens: VALID_TOKEN_BUDGETS.has(tok) ? tok : DEFAULT_BROWSER_SETTINGS.maxSnapshotTokens,
    maxScreenshotWidth: Number.isFinite(w) && w >= 480 && w <= 1920 ? Math.round(w) : DEFAULT_BROWSER_SETTINGS.maxScreenshotWidth,
    autoOpenOnAgent: src.autoOpenOnAgent !== false
  };
}

function ensureBrowserState(s) {
  if (!s || typeof s !== 'object') return null;
  if (!s.browser || typeof s.browser !== 'object') {
    s.browser = { settings: { ...DEFAULT_BROWSER_SETTINGS }, history: [], lastUrl: '' };
  }
  s.browser.settings = normalizeBrowserSettings(s.browser.settings);
  if (!Array.isArray(s.browser.history)) s.browser.history = [];
  if (typeof s.browser.lastUrl !== 'string') s.browser.lastUrl = '';
  return s.browser;
}

function normalizeBrowserUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^(javascript|file|vbscript|data):/i.test(raw)) {
    throw Error('Güvenlik nedeniyle bu URL şeması tarayıcıda açılamaz.');
  }
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/.*)?$/i.test(raw)) {
    return 'http://' + raw;
  }
  if (!/\s/.test(raw) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(raw)) {
    return 'https://' + raw;
  }
  return 'https://www.google.com/search?q=' + encodeURIComponent(raw);
}

function friendlySiteLabel(url, title) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./i, '');
    const t = String(title || '').trim();
    if (/youtube\.com$/i.test(host)) return { host, label: 'YouTube', fullTitle: t || 'YouTube' };
    if (/play\.google\.com$/i.test(host) && /console/i.test(u.pathname)) return { host, label: 'Play Console', fullTitle: t || 'Google Play Console' };
    if (/github\.com$/i.test(host)) return { host, label: 'GitHub', fullTitle: t || 'GitHub' };
    if (/figma\.com$/i.test(host)) return { host, label: 'Figma', fullTitle: t || 'Figma' };
    if (/localhost|127\.0\.0\.1/i.test(host)) return { host: u.host, label: 'Localhost' + (u.port ? ':' + u.port : ''), fullTitle: t || u.host };
    const cleanTitle = t ? t.split(/\s+[-|·—]\s+/)[0].trim().slice(0, 32) : host;
    return { host, label: cleanTitle || host, fullTitle: t || host };
  } catch {
    return { host: '', label: String(title || url || 'Sayfa').slice(0, 32), fullTitle: String(title || url || '') };
  }
}

function recordProjectHistory(s, url, title = '') {
  const st = ensureBrowserState(s);
  if (!st || !/^https?:\/\//i.test(String(url || ''))) return;
  if (/google\.com\/search\?/i.test(url)) return;
  const info = friendlySiteLabel(url, title);
  const key = (() => {
    try {
      const u = new URL(url);
      if (/play\.google\.com/i.test(u.hostname) && /console/i.test(u.pathname)) return 'play.google.com/console';
      return u.origin.toLowerCase();
    } catch { return url.toLowerCase(); }
  })();
  const now = Date.now();
  const idx = st.history.findIndex(x => x && x.key === key);
  if (idx >= 0) {
    const prev = st.history[idx];
    st.history.splice(idx, 1);
    st.history.unshift({
      ...prev,
      url,
      host: info.host,
      label: info.label,
      title: info.fullTitle,
      visitedAt: now,
      visits: (prev.visits || 1) + 1
    });
  } else {
    st.history.unshift({
      key,
      url,
      host: info.host,
      label: info.label,
      title: info.fullTitle,
      visitedAt: now,
      visits: 1
    });
  }
  st.history = st.history.slice(0, MAX_HISTORY_ITEMS);
  st.lastUrl = url;
}

// Sayfa içinde çalışıp düşük tokenlı etkileşimli öğe listesi + özet metin döndüren JS kodu.
function buildSnapshotScript(maxChars = 4800) {
  const cap = Math.max(800, Math.min(20000, Number(maxChars) || 4800));
  const textCap = Math.max(400, Math.floor(cap * 0.55));
  return `(() => {
    const refs = Object.create(null);
    window.__katmanRefs = refs;
    const isVis = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
      return r.bottom >= -40 && r.top <= window.innerHeight + 240;
    };
    const labelOf = (el) => {
      const parts = [
        el.getAttribute('aria-label'),
        el.getAttribute('placeholder'),
        el.getAttribute('title'),
        el.tagName === 'INPUT' ? el.value : '',
        el.innerText || el.textContent
      ].map(s => String(s || '').replace(/\\s+/g, ' ').trim()).filter(Boolean);
      return (parts[0] || '').slice(0, 80);
    };
    const sel = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[contenteditable="true"]';
    const els = [];
    let idx = 0;
    for (const el of document.querySelectorAll(sel)) {
      if (idx >= 55) break;
      if (!isVis(el)) continue;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? (el.type || 'input') : tag);
      const lbl = labelOf(el);
      if (!lbl && tag !== 'input' && tag !== 'textarea' && tag !== 'select') continue;
      const ref = 'e' + (++idx);
      refs[ref] = el;
      const href = tag === 'a' ? String(el.getAttribute('href') || '').slice(0, 90) : '';
      els.push({ ref, role, label: lbl, ...(href ? { href } : {}) });
    }
    const rawText = String(document.body?.innerText || '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
    const text = rawText.length > ${textCap} ? rawText.slice(0, ${textCap}) + '… [kırpıldı]' : rawText;
    return {
      url: location.href,
      title: document.title || '',
      scroll: { y: Math.round(window.scrollY), height: Math.round(document.documentElement.scrollHeight), viewport: window.innerHeight },
      elements: els,
      text
    };
  })()`;
}

function buildClickScript(refOrSelector) {
  const target = JSON.stringify(String(refOrSelector || '').trim());
  return `(() => {
    const q = ${target};
    const refKey = q.replace(/^@/, '');
    let el = (window.__katmanRefs && window.__katmanRefs[refKey]) || null;
    if (el && !el.isConnected) el = null;
    if (!el && q.startsWith('text=') && q.slice(5).trim()) {
      const normalize = value => String(value || '').replace(/\\s+/g, ' ').trim();
      const label = normalize(q.slice(5));
      const matches = Array.from(document.querySelectorAll('a,button,[role="link"],[role="button"],[role="tab"],[role="menuitem"]'))
        .filter(node => node.getClientRects().length && [node.getAttribute('aria-label'), node.innerText].some(text => normalize(text) === label));
      if (matches.length > 1) return { ok: false, error: 'Birden fazla eşleşme var. Güncel browser_snapshot içinden öğe referansını seçin: ' + q };
      el = matches[0];
    } else if (!el && q) { try { el = document.querySelector(q); } catch {} }
    if (!el) return { ok: false, error: 'Öğe bulunamadı. Güncel browser_snapshot ile öğe referansını doğrulayın: ' + q };
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    el.focus?.({ preventScroll: true });
    const rect = el.getBoundingClientRect();
    if (rect.width && rect.height) {
      const marker = document.createElement('span');
      const style = marker.style;
      style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:22px;height:22px;border-radius:50%;border:2px solid #cde990;background:#1c342766;box-shadow:0 0 0 2px #25341a;';
      style.left = (Math.max(0, Math.min(innerWidth - 1, rect.left + rect.width / 2)) - 11) + 'px';
      style.top = (Math.max(0, Math.min(innerHeight - 1, rect.top + rect.height / 2)) - 11) + 'px';
      const pointer = document.createElement('span');
      pointer.style.cssText = 'position:absolute;left:10px;top:10px;width:14px;height:19px;background:#e0f5a4;clip-path:polygon(0 0,100% 66%,60% 70%,76% 100%,54% 100%,38% 73%,0 100%);';
      marker.appendChild(pointer);
      document.documentElement.appendChild(marker);
      marker.animate([{ transform: 'scale(.7)' }, { transform: 'scale(1.65)', opacity: 0 }], { duration: 420, fill: 'forwards' });
      setTimeout(() => marker.remove(), 450);
    }
    el.click();
    return { ok: true, tag: el.tagName.toLowerCase(), label: String(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 80) };
  })()`;
}

function buildTypeScript(refOrSelector, text, submit = false) {
  const target = JSON.stringify(String(refOrSelector || '').trim());
  const val = JSON.stringify(String(text || ''));
  const sub = Boolean(submit);
  return `(() => {
    const q = ${target};
    const refKey = q.replace(/^@/, '');
    let el = (window.__katmanRefs && window.__katmanRefs[refKey]) || null;
    if (!el && q) { try { el = document.querySelector(q); } catch {} }
    if (!el) return { ok: false, error: 'Giriş alanı bulunamadı: ' + q };
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    el.focus();
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'INPUT' ? HTMLInputElement.prototype : null;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, ${val});
    else if ('value' in el) el.value = ${val};
    else if (el.isContentEditable) el.textContent = ${val};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (${sub}) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
    }
    return { ok: true, tag: el.tagName.toLowerCase(), submitted: ${sub} };
  })()`;
}

function buildScrollScript(direction = 'down', amount = 600) {
  const dir = JSON.stringify(String(direction || 'down').toLowerCase());
  const amt = Math.max(100, Math.min(4000, Number(amount) || 600));
  return `(() => {
    const d = ${dir};
    if (d === 'top') window.scrollTo(0, 0);
    else if (d === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight);
    else window.scrollBy(0, d === 'up' ? -${amt} : ${amt});
    return { ok: true, y: Math.round(window.scrollY), height: Math.round(document.documentElement.scrollHeight), viewport: window.innerHeight };
  })()`;
}

class BrowserManager {
  /**
   * @param {object} deps
   * @param {() => Electron.BrowserWindow|null} deps.getWin
   * @param {() => object|null} deps.getState
   * @param {() => string} deps.getAttachDir
   * @param {() => void} [deps.onSave]
   * @param {() => void} [deps.onChanged]
   * @param {(ev: object) => void} [deps.onEvent]
   * @param {() => any} [deps.createView] - Testlerde mock WebContentsView enjekte etmek için
   */
  constructor(deps = {}) {
    this.getWin = deps.getWin || (() => null);
    this.getState = deps.getState || (() => null);
    this.getAttachDir = deps.getAttachDir || (() => '');
    this.onSave = deps.onSave || (() => { });
    this.onChanged = deps.onChanged || (() => { });
    this.onEvent = deps.onEvent || (() => { });
    this.createViewFn = deps.createView || null;

    this.tabs = [];
    this.activeTabId = '';
    this.panelOpen = false;
    this.suspended = false;
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
    this.attachedView = null;
  }

  _makeNativeView() {
    if (typeof this.createViewFn === 'function') return this.createViewFn();
    const { WebContentsView } = require('electron');
    const view = new WebContentsView({
      webPreferences: {
        partition: BROWSER_PARTITION,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false
      }
    });
    view.setBackgroundColor('#0f1411');
    return view;
  }

  _emitState() {
    this.onEvent(this.snapshot());
  }

  _attachActiveView() {
    const win = this.getWin();
    if (!win || win.isDestroyed?.()) return;
    const tab = this.tabs.find(t => t.id === this.activeTabId) || null;
    const shouldShow = Boolean(
      this.panelOpen &&
      !this.suspended &&
      tab &&
      !tab.isNewTab &&
      tab.view &&
      this.bounds.width >= 80 &&
      this.bounds.height >= 80
    );

    if (this.attachedView && (!shouldShow || this.attachedView !== tab?.view)) {
      try { win.contentView.removeChildView(this.attachedView); } catch { }
      this.attachedView = null;
    }

    if (shouldShow && tab?.view) {
      if (this.attachedView !== tab.view) {
        try { win.contentView.addChildView(tab.view); } catch { }
        this.attachedView = tab.view;
      }
      // Arayüz CSS pikseli gönderir; WebContentsView pencere DIP ister. UI zoom != 1 ise ölçekle, yoksa görünüm panelden taşar.
      let z = 1;
      try { z = Number(win.webContents?.getZoomFactor?.()) || 1; } catch { }
      try {
        tab.view.setBounds({
          x: Math.round(this.bounds.x * z),
          y: Math.round(this.bounds.y * z),
          width: Math.round(this.bounds.width * z),
          height: Math.round(this.bounds.height * z)
        });
      } catch { }
    }
  }

  _bindTabView(tab) {
    const wc = tab.view?.webContents;
    if (!wc) return;
    const syncNav = () => {
      try {
        const u = wc.getURL?.() || tab.url || '';
        const title = wc.getTitle?.() || tab.title || '';
        if (u && u !== 'about:blank') {
          tab.url = u;
          tab.isNewTab = false;
        }
        if (title) tab.title = title.slice(0, 80);
        tab.canGoBack = Boolean(wc.navigationHistory?.canGoBack?.() ?? wc.canGoBack?.());
        tab.canGoForward = Boolean(wc.navigationHistory?.canGoForward?.() ?? wc.canGoForward?.());
      } catch { }
      this._emitState();
    };
    wc.on?.('did-start-loading', () => { tab.loading = true; this._emitState(); });
    wc.on?.('did-stop-loading', () => {
      tab.loading = false;
      syncNav();
      if (tab.url && /^https?:\/\//i.test(tab.url)) {
        const s = this.getState();
        if (s) {
          recordProjectHistory(s, tab.url, tab.title);
          this.onSave();
          this.onChanged();
        }
      }
    });
    wc.on?.('page-title-updated', (_e, title) => {
      tab.title = String(title || '').slice(0, 80);
      if (tab.url && /^https?:\/\//i.test(tab.url)) {
        const s = this.getState();
        if (s) recordProjectHistory(s, tab.url, tab.title);
      }
      this._emitState();
    });
    wc.on?.('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) console.warn('[Katman browser] Navigation failed:', code, description);
    });
    wc.on?.('render-process-gone', (_event, details) => {
      console.warn('[Katman browser] Renderer exited:', details?.reason, details?.exitCode);
      tab.loading = false;
      this._emitState();
    });
    wc.on?.('did-navigate', syncNav);
    wc.on?.('did-navigate-in-page', syncNav);
    wc.on?.('page-favicon-updated', (_e, icons) => {
      if (Array.isArray(icons) && icons[0]) {
        tab.favicon = String(icons[0]).slice(0, 400);
        this._emitState();
      }
    });
    // Yeni pencere (target="_blank") isteklerini Katman içinde yeni sekme olarak aç
    wc.setWindowOpenHandler?.(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        void this.openTab({ url, activate: true });
      }
      return { action: 'deny' };
    });
  }

  ensureTab() {
    if (this.tabs.length) {
      if (!this.tabs.some(t => t.id === this.activeTabId)) this.activeTabId = this.tabs[0].id;
      return this.tabs.find(t => t.id === this.activeTabId);
    }
    return this.createNewTab({ url: '', activate: true });
  }

  createNewTab({ url = '', activate = true } = {}) {
    if (this.tabs.length >= MAX_TABS) {
      const oldest = this.tabs.find(t => t.id !== this.activeTabId) || this.tabs[0];
      if (oldest) this.closeTab(oldest.id);
    }
    const normalized = url ? normalizeBrowserUrl(url) : '';
    const tab = {
      id: randomUUID(),
      title: normalized ? friendlySiteLabel(normalized, '').label : 'Yeni sekme',
      url: normalized,
      isNewTab: !normalized,
      loading: Boolean(normalized),
      canGoBack: false,
      canGoForward: false,
      favicon: '',
      view: null
    };
    this.tabs.push(tab);
    if (activate || !this.activeTabId) this.activeTabId = tab.id;
    if (normalized) {
      tab.view = this._makeNativeView();
      this._bindTabView(tab);
      void tab.view.webContents?.loadURL?.(normalized).catch(() => { tab.loading = false; this._emitState(); });
    }
    this._attachActiveView();
    this._emitState();
    return tab;
  }

  async openTab({ url = '', activate = true, waitForLoad = false } = {}) {
    const tab = this.createNewTab({ url, activate });
    if (waitForLoad && tab.view && tab.url) {
      await this._waitForLoad(tab.view, 10_000);
    }
    return tab;
  }

  _waitForLoad(view, timeoutMs = 10_000) {
    const wc = view?.webContents;
    if (!wc || typeof wc.once !== 'function') return Promise.resolve();
    if (typeof wc.isLoading === 'function' && !wc.isLoading()) return Promise.resolve();
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        wc.removeListener?.('did-stop-loading', finish);
        wc.removeListener?.('did-fail-load', fail);
        resolve();
      };
      const fail = (_event, code, _description, _url, isMainFrame) => {
        if (isMainFrame !== false && code !== -3) finish();
      };
      const t = setTimeout(finish, timeoutMs);
      wc.once('did-stop-loading', finish);
      wc.on('did-fail-load', fail);
    });
  }

  setPanelOpen(open) {
    this.panelOpen = Boolean(open);
    if (this.panelOpen) this.ensureTab();
    this._attachActiveView();
    this._emitState();
    return this.snapshot();
  }

  setBounds(bounds) {
    if (!bounds || typeof bounds !== 'object') return;
    this.bounds = {
      x: Math.max(0, Number(bounds.x) || 0),
      y: Math.max(0, Number(bounds.y) || 0),
      width: Math.max(0, Number(bounds.width) || 0),
      height: Math.max(0, Number(bounds.height) || 0)
    };
    this._attachActiveView();
  }

  setSuspended(flag) {
    const next = Boolean(flag);
    if (this.suspended === next) return;
    this.suspended = next;
    this._attachActiveView();
  }

  selectTab(tabId) {
    if (!this.tabs.some(t => t.id === tabId)) return this.snapshot();
    this.activeTabId = tabId;
    this._attachActiveView();
    this._emitState();
    return this.snapshot();
  }

  closeTab(tabId) {
    const idx = this.tabs.findIndex(t => t.id === tabId);
    if (idx < 0) return this.snapshot();
    const [tab] = this.tabs.splice(idx, 1);
    if (tab.view) {
      const win = this.getWin();
      if (this.attachedView === tab.view) {
        try { win?.contentView?.removeChildView(tab.view); } catch { }
        this.attachedView = null;
      }
      try { tab.view.webContents?.close?.(); } catch { }
    }
    if (this.activeTabId === tabId) {
      this.activeTabId = this.tabs[Math.max(0, idx - 1)]?.id || this.tabs[0]?.id || '';
    }
    if (!this.tabs.length && this.panelOpen) {
      this.createNewTab({ url: '', activate: true });
    } else {
      this._attachActiveView();
      this._emitState();
    }
    return this.snapshot();
  }

  async navigate(url, { newTab = false, waitForLoad = false, fromAgent = false } = {}) {
    const normalized = normalizeBrowserUrl(url);
    if (!normalized) throw Error('Geçerli bir URL veya arama metni gir.');
    const s = this.getState();
    const settings = ensureBrowserState(s)?.settings || DEFAULT_BROWSER_SETTINGS;
    if (fromAgent && settings.autoOpenOnAgent && !this.panelOpen) {
      this.panelOpen = true;
    }
    let tab;
    if (newTab || !this.tabs.length) {
      tab = this.createNewTab({ url: normalized, activate: true });
    } else {
      tab = this.ensureTab();
      tab.url = normalized;
      tab.isNewTab = false;
      tab.loading = true;
      tab.title = friendlySiteLabel(normalized, '').label;
      if (!tab.view) {
        tab.view = this._makeNativeView();
        this._bindTabView(tab);
      }
      this._attachActiveView();
      this._emitState();
      try {
        await tab.view.webContents?.loadURL?.(normalized);
      } catch (err) {
        // ERR_ABORTED normal yönlendirmelerde oluşabilir
        if (!/ERR_ABORTED/i.test(String(err?.message || ''))) {
          tab.loading = false;
          this._emitState();
          throw err;
        }
      }
    }
    if (waitForLoad && tab.view) await this._waitForLoad(tab.view, 12_000);
    if (s && /^https?:\/\//i.test(tab.url)) {
      recordProjectHistory(s, tab.url, tab.title);
      this.onSave();
      this.onChanged();
    }
    this._emitState();
    return { tabId: tab.id, url: tab.url, title: tab.title };
  }

  goBack() {
    const tab = this.tabs.find(t => t.id === this.activeTabId);
    const wc = tab?.view?.webContents;
    if (wc?.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
    else if (wc?.canGoBack?.()) wc.goBack();
    return this.snapshot();
  }

  goForward() {
    const tab = this.tabs.find(t => t.id === this.activeTabId);
    const wc = tab?.view?.webContents;
    if (wc?.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
    else if (wc?.canGoForward?.()) wc.goForward();
    return this.snapshot();
  }

  reload() {
    const tab = this.tabs.find(t => t.id === this.activeTabId);
    tab?.view?.webContents?.reload?.();
    return this.snapshot();
  }

  goHome() {
    const tab = this.tabs.find(t => t.id === this.activeTabId);
    if (!tab) return this.snapshot();
    tab.isNewTab = true;
    tab.url = '';
    tab.title = 'Yeni sekme';
    tab.loading = false;
    this._attachActiveView();
    this._emitState();
    return this.snapshot();
  }

  updateSettings(patch) {
    const s = this.getState();
    const st = ensureBrowserState(s);
    if (!st) return { ...DEFAULT_BROWSER_SETTINGS };
    st.settings = normalizeBrowserSettings({ ...st.settings, ...(patch || {}) });
    this.onSave();
    this.onChanged();
    this._emitState();
    return st.settings;
  }

  removeHistoryItem(key) {
    const s = this.getState();
    const st = ensureBrowserState(s);
    if (!st) return [];
    st.history = st.history.filter(x => x.key !== key && x.url !== key);
    this.onSave();
    this.onChanged();
    this._emitState();
    return st.history;
  }

  _requireActiveWebContents() {
    const tab = this.tabs.find(t => t.id === this.activeTabId);
    if (!tab || tab.isNewTab || !tab.view?.webContents) {
      throw Error('Tarayıcıda açık bir web sayfası yok. Önce browser_open(url) çağır.');
    }
    return { tab, wc: tab.view.webContents };
  }

  async getDomSnapshot({ maxTokens } = {}) {
    const { wc } = this._requireActiveWebContents();
    const s = this.getState();
    const settings = ensureBrowserState(s)?.settings || DEFAULT_BROWSER_SETTINGS;
    const budgetTokens = Math.min(
      settings.maxSnapshotTokens,
      Number(maxTokens) > 0 ? Number(maxTokens) : settings.maxSnapshotTokens
    );
    const maxChars = Math.max(800, budgetTokens * 4);
    if (wc.isLoadingMainFrame?.()) await this._waitForLoad({ webContents: wc });
    const res = await wc.executeJavaScript(buildSnapshotScript(maxChars), true);
    return { ...res, tokenBudget: budgetTokens };
  }

  async clickElement(refOrSelector) {
    const { wc } = this._requireActiveWebContents();
    const res = await wc.executeJavaScript(buildClickScript(refOrSelector), true);
    if (!res?.ok) throw Error(res?.error || 'Öğe tıklanamadı.');
    return res;
  }

  async typeElement(refOrSelector, text, { submit = false } = {}) {
    const { wc } = this._requireActiveWebContents();
    const res = await wc.executeJavaScript(buildTypeScript(refOrSelector, text, submit), true);
    if (!res?.ok) throw Error(res?.error || 'Metin yazılamadı.');
    return res;
  }

  async scrollPage(direction = 'down', amount = 600) {
    const { wc } = this._requireActiveWebContents();
    return wc.executeJavaScript(buildScrollScript(direction, amount), true);
  }

  async captureScreenshot({ saveToAttach = false, format = 'jpeg', quality = 82 } = {}) {
    const { tab, wc } = this._requireActiveWebContents();
    const s = this.getState();
    const settings = ensureBrowserState(s)?.settings || DEFAULT_BROWSER_SETTINGS;
    const img = await wc.capturePage();
    if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) {
      throw Error('Sayfa görüntüsü alınamadı (sayfa henüz yüklenmemiş olabilir).');
    }
    let finalImg = img;
    const origSize = img.getSize ? img.getSize() : { width: 1024, height: 640 };
    if (origSize.width > settings.maxScreenshotWidth && typeof img.resize === 'function') {
      finalImg = img.resize({ width: settings.maxScreenshotWidth, quality: 'good' });
    }
    const sz = finalImg.getSize ? finalImg.getSize() : origSize;
    const isJpeg = format === 'jpeg' && typeof finalImg.toJPEG === 'function';
    const buf = isJpeg ? finalImg.toJPEG(quality) : finalImg.toPNG();
    const mimeType = isJpeg ? 'image/jpeg' : 'image/png';
    const ext = isJpeg ? 'jpg' : 'png';
    const base64 = buf.toString('base64');
    const dataUrl = `data:${mimeType};base64,${base64}`;
    const safeHost = friendlySiteLabel(tab.url, tab.title).label.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 28) || 'sayfa';
    const fileName = `agentshot-${safeHost}.${ext}`;

    let savedFile = null;
    if (saveToAttach) {
      const dir = this.getAttachDir();
      if (!dir) throw Error('Ek klasörü hazır değil.');
      fs.mkdirSync(dir, { recursive: true });
      const diskName = `${randomUUID()}-${fileName}`;
      const fullPath = path.join(dir, diskName);
      fs.writeFileSync(fullPath, buf);
      savedFile = { path: fullPath, name: fileName, size: buf.length };
    }

    return {
      url: tab.url,
      title: tab.title,
      width: sz.width,
      height: sz.height,
      mimeType,
      base64,
      dataUrl,
      fileName,
      file: savedFile
    };
  }

  snapshot() {
    const s = this.getState();
    const st = ensureBrowserState(s) || { settings: { ...DEFAULT_BROWSER_SETTINGS }, history: [], lastUrl: '' };
    return {
      open: this.panelOpen,
      activeTabId: this.activeTabId,
      tabs: this.tabs.map(({ id, title, url, isNewTab, loading, canGoBack, canGoForward, favicon }) => ({
        id, title, url, isNewTab, loading, canGoBack, canGoForward, favicon
      })),
      settings: st.settings,
      history: st.history
    };
  }

  dispose() {
    const win = this.getWin();
    for (const tab of this.tabs) {
      if (tab.view) {
        try { win?.contentView?.removeChildView(tab.view); } catch { }
        try { tab.view.webContents?.close?.(); } catch { }
      }
    }
    this.tabs = [];
    this.activeTabId = '';
    this.attachedView = null;
    this.panelOpen = false;
  }
}

module.exports = {
  BrowserManager,
  BROWSER_PARTITION,
  DEFAULT_BROWSER_SETTINGS,
  VALID_TOKEN_BUDGETS,
  normalizeBrowserSettings,
  ensureBrowserState,
  normalizeBrowserUrl,
  friendlySiteLabel,
  recordProjectHistory,
  buildSnapshotScript
};

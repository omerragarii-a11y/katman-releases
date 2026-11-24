// Katman açılış animasyonu ve Agari Software özel logotype bileşenleri.

export function katmanLogoSvg(cls = 'ks-logo-svg') {
  if (globalThis.__katmanSplash?.katmanLogoSvg) return globalThis.__katmanSplash.katmanLogoSvg(cls);
  return `<svg class="${cls}" viewBox="0 0 96 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="ksTopGrad" x1="12" y1="6" x2="84" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#ecfad0"/>
        <stop offset="52%" stop-color="#d3ed94"/>
        <stop offset="100%" stop-color="#aad268"/>
      </linearGradient>
      <linearGradient id="ksMidGrad" x1="12" y1="26" x2="84" y2="74" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#b4d584"/>
        <stop offset="100%" stop-color="#80a457"/>
      </linearGradient>
      <linearGradient id="ksBotGrad" x1="12" y1="46" x2="84" y2="94" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#7c985a"/>
        <stop offset="100%" stop-color="#526a39"/>
      </linearGradient>
    </defs>
    <g class="ks-layer ks-layer-1">
      <polygon points="8,62 48,40 88,62 88,73 48,95 8,73" fill="url(#ksBotGrad)"/>
      <polygon points="8,62 48,40 88,62 48,84" fill="#779355" fill-opacity="0.45"/>
    </g>
    <g class="ks-layer ks-layer-2">
      <polygon points="8,43 48,21 88,43 88,54 48,76 8,54" fill="url(#ksMidGrad)"/>
      <polygon points="8,43 48,21 88,43 48,65" fill="#b4d585" fill-opacity="0.38"/>
    </g>
    <g class="ks-layer ks-layer-3">
      <polygon points="8,24 48,2 88,24 88,35 48,57 8,35" fill="url(#ksTopGrad)"/>
      <polyline points="10,24 48,4 86,24" stroke="#f5fee4" stroke-opacity="0.78" stroke-width="1.5" fill="none"/>
    </g>
  </svg>`;
}

export function agariEmblemSvg() {
  if (globalThis.__katmanSplash?.agariEmblemSvg) return globalThis.__katmanSplash.agariEmblemSvg();
  return `<svg class="agari-mark-svg" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M18 3L32.5 31H26.2L18 14.8L9.8 31H3.5L18 3Z" fill="currentColor"/>
    <polygon points="12.2,24.4 23.8,24.4 25.8,28.4 10.2,28.4" fill="#d3ed94"/>
    <path d="M18 3L21.1 9.2L18 11.4L14.9 9.2L18 3Z" fill="#ecfad0"/>
  </svg>`;
}

export function agariWordmarkHtml(variant = 'hero') {
  return `<div class="agari-wordmark is-${variant}" aria-label="Agari Software">
    <span class="agari-monogram" aria-hidden="true">${agariEmblemSvg()}</span>
    <span class="agari-text">
      <strong class="agari-name">AGARI</strong>
      <span class="agari-sub">SOFTWARE</span>
    </span>
  </div>`;
}

export function splashMarkupHtml() {
  if (globalThis.__katmanSplash?.splashMarkupHtml) return globalThis.__katmanSplash.splashMarkupHtml();
  const letters = 'Katman'.split('').map((ch, idx) => `<span class="ks-char" data-idx="${idx}">${ch}</span>`).join('');
  return `<div class="ks-bg" aria-hidden="true">
      <div class="ks-grid"></div>
      <div class="ks-glow"></div>
    </div>
    <div class="ks-stage">
      <div class="ks-lockup">
        <div class="ks-logo-wrap">${katmanLogoSvg()}</div>
        <div class="ks-divider" aria-hidden="true"></div>
        <div class="ks-title-slot">
          <div class="ks-title-main" aria-label="Katman">${letters}<span class="ks-caret" aria-hidden="true"></span></div>
          <div class="ks-title-sub">AJAN OFİSİ</div>
        </div>
      </div>
      <div class="ks-agari-wrap">
        <div class="ks-agari-lockup">
          <span class="ks-agari-emblem">${agariEmblemSvg()}</span>
          <span class="ks-agari-stack">
            <span class="ks-agari-primary">AGARI</span>
            <span class="ks-agari-secondary">SOFTWARE</span>
          </span>
        </div>
        <div class="ks-agari-rule" aria-hidden="true"></div>
      </div>
    </div>
    <div class="ks-footer">
      <span class="ks-credit">AGARI SOFTWARE</span>
      <span class="ks-skip-hint">Atlamak için tıkla</span>
    </div>`;
}

export function initSplash() {
  if (globalThis.__katmanSplash?.controller) return globalThis.__katmanSplash.controller;
  const el = globalThis.document?.getElementById('katmanSplash');
  if (!el) return { ready() {}, dismiss() {}, whenExiting: () => Promise.resolve() };
  if (!el.querySelector('.ks-stage')) el.innerHTML = splashMarkupHtml();
  if (globalThis.__katmanSplash?.startSequence) {
    globalThis.__katmanSplash.controller = globalThis.__katmanSplash.startSequence(el, { waitReady: true });
    return globalThis.__katmanSplash.controller;
  }
  return { ready() { el.remove(); }, dismiss() { el.remove(); }, whenExiting: () => Promise.resolve() };
}

export function replaySplash() {
  if (!globalThis.document) return { ready() {}, dismiss() {}, whenExiting: () => Promise.resolve() };
  document.getElementById('katmanSplash')?.remove();
  const el = document.createElement('div');
  el.id = 'katmanSplash';
  el.className = 'katman-splash';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', 'Katman açılış animasyonu');
  el.innerHTML = splashMarkupHtml();
  document.body.append(el);
  if (globalThis.__katmanSplash?.startSequence) {
    return globalThis.__katmanSplash.startSequence(el, { waitReady: false });
  }
  return { ready() {}, dismiss() { el.remove(); }, whenExiting: () => Promise.resolve() };
}

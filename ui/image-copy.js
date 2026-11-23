// Uygulama genelinde herhangi bir görseli sağ tık menüsü veya Ctrl+C ile gerçek resim (PNG+Bitmap) olarak panoya kopyalar.
import { esc, icon } from './shared.js';

const IMG_TARGET_SELECTOR = [
  '[data-copy-image-path]',
  '.ctx-chip.is-image',
  '.ctx-imagebutton',
  '.taskcard-cover',
  'canvas.annotator-canvas',
  'img'
].join(',');

export function hasActiveTextSelection(doc = document, win = window) {
  const active = doc?.activeElement;
  if (active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && /^(text|search|url|email|tel|password|number)$/i.test(active.type || 'text')))) {
    try {
      if (typeof active.selectionStart === 'number' && typeof active.selectionEnd === 'number' && active.selectionStart !== active.selectionEnd) {
        return true;
      }
    } catch {}
  }
  try {
    const sel = win?.getSelection?.();
    if (sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0) return true;
  } catch {}
  return false;
}

export function resolveImageTarget(node) {
  if (!node || typeof node.closest !== 'function') return null;

  // 1) Çizim / önizleme tuvali (annotator)
  const annCanvas = node.closest('canvas.annotator-canvas');
  if (annCanvas) {
    return {
      kind: 'annotator',
      element: annCanvas,
      path: annCanvas.dataset?.copyImagePath || '',
      name: annCanvas.dataset?.copyImageName || 'gorsel.png'
    };
  }

  // 2) Tam çözünürlüklü dosya yolu taşıyan kart/ek/sohbet görselleri
  const explicit = node.closest('[data-copy-image-path]');
  if (explicit) {
    return {
      kind: 'path',
      element: explicit,
      path: explicit.dataset.copyImagePath || '',
      name: explicit.dataset.copyImageName || explicit.getAttribute('title') || 'gorsel.png',
      canOpenAnnotator: explicit.matches('.ctx-chip.is-image')
    };
  }

  const sentWrap = node.closest('.ctx-imagebutton');
  if (sentWrap) {
    const img = sentWrap.querySelector('img[data-image]');
    if (img?.dataset?.image) {
      return {
        kind: 'path',
        element: sentWrap,
        path: img.dataset.image,
        name: img.getAttribute('alt') || sentWrap.getAttribute('title') || 'gorsel.png'
      };
    }
  }

  const cover = node.closest('.taskcard-cover');
  if (cover) {
    const img = cover.querySelector('img[data-thumb]');
    if (img?.dataset?.thumb) {
      return {
        kind: 'path',
        element: cover,
        path: img.dataset.thumb,
        name: img.getAttribute('alt') || 'gorsel.png'
      };
    }
  }

  // 3) Doğrudan <img> öğesi (avatarlar, dosya önizlemeleri, sohbet resimleri, diğer her yer)
  const img = node.closest('img');
  if (img) {
    const filePath = img.dataset?.copyImagePath || img.dataset?.image || img.dataset?.thumb || '';
    if (filePath) {
      return {
        kind: 'path',
        element: img,
        path: filePath,
        name: img.getAttribute('alt') || 'gorsel.png'
      };
    }
    const src = img.currentSrc || img.getAttribute('src') || '';
    if (src) {
      return {
        kind: 'img',
        element: img,
        src,
        name: img.getAttribute('alt') || 'gorsel.png'
      };
    }
  }

  return null;
}

function imageToPngDataUrl(img) {
  if (!img) return '';
  const src = img.currentSrc || img.getAttribute('src') || '';
  if (/^data:image\/png;base64,/i.test(src)) return src;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (!w || !h) return /^data:image\//i.test(src) ? src : '';
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

function flashCopiedElement(el) {
  if (!el || !el.classList) return;
  el.classList.remove('is-img-copied');
  void el.offsetWidth;
  el.classList.add('is-img-copied');
  setTimeout(() => el.classList?.remove('is-img-copied'), 520);
}

export async function copyImageTarget(target, { api, toast } = {}) {
  if (!target || typeof api !== 'function') return false;
  let payload = null;

  if (target.kind === 'annotator') {
    const exported = typeof target.element?._katmanExportPng === 'function' ? target.element._katmanExportPng() : '';
    if (exported) payload = { dataUrl: exported };
    else if (target.path) payload = { path: target.path };
    else if (target.element?.toDataURL) payload = { dataUrl: target.element.toDataURL('image/png') };
  } else if (target.kind === 'path' && target.path) {
    payload = { path: target.path };
  } else if (target.kind === 'img') {
    const dataUrl = imageToPngDataUrl(target.element);
    if (dataUrl) payload = { dataUrl };
  }

  if (!payload) return false;
  const res = await api('copyImageToClipboard', payload);
  if (res?.ok) {
    flashCopiedElement(target.element);
    toast?.('Resim panoya kopyalandı.');
    return true;
  }
  return false;
}

export function initGlobalImageCopy({ api, toast } = {}) {
  if (typeof document === 'undefined' || document.documentElement.dataset.katmanImgCopyBound === '1') return;
  document.documentElement.dataset.katmanImgCopyBound = '1';

  let hoveredTarget = null;
  let menuEl = null;

  const closeMenu = () => {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  };

  const openMenu = (x, y, target) => {
    closeMenu();
    const host = target.element?.closest?.('dialog[open]') || document.body;
    const menu = document.createElement('div');
    menu.id = 'katmanImgCtxMenu';
    menu.className = 'img-ctx-menu';
    menu.setAttribute('role', 'menu');
    const shortName = String(target.name || 'Resim').split(/[\\/]/).pop().slice(0, 42);
    const annotateItem = target.canOpenAnnotator
      ? `<button type="button" class="img-ctx-item" data-img-act="annotate" role="menuitem">${icon('pencil')}<span>Görüntüle ve çiz</span></button>`
      : '';
    menu.innerHTML = `<div class="img-ctx-head">${icon('image')}<span>${esc(shortName)}</span></div>
      <button type="button" class="img-ctx-item is-primary" data-img-act="copy" role="menuitem">${icon('copy')}<span>Resmi kopyala</span><kbd>Ctrl+C</kbd></button>
      ${annotateItem}`;

    host.append(menu);
    menuEl = menu;

    const pad = 10;
    const rect = menu.getBoundingClientRect();
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';

    menu.addEventListener('click', async ev => {
      const btn = ev.target.closest('[data-img-act]');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      const act = btn.dataset.imgAct;
      closeMenu();
      if (act === 'copy') {
        try { await copyImageTarget(target, { api, toast }); }
        catch (err) { toast?.(String(err?.message || err || 'Resim kopyalanamadı.')); }
      } else if (act === 'annotate') {
        target.element?.querySelector?.('[data-preview]')?.click();
      }
    });
  };

  document.addEventListener('pointermove', e => {
    if (menuEl && menuEl.contains(e.target)) return;
    hoveredTarget = resolveImageTarget(e.target);
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    hoveredTarget = null;
  });

  document.addEventListener('pointerdown', e => {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  }, true);

  document.addEventListener('scroll', closeMenu, true);
  window.addEventListener('blur', closeMenu);

  // Sağ tık: uygulama içindeki herhangi bir görselde "Resmi kopyala" menüsünü aç
  document.addEventListener('contextmenu', e => {
    const target = resolveImageTarget(e.target);
    if (!target) {
      closeMenu();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    hoveredTarget = target;
    openMenu(e.clientX, e.clientY, target);
  }, true);

  // Ctrl+C / Cmd+C: metin seçili değilse fare altındaki, odaktaki veya açık çizim penceresindeki görseli kopyala
  document.addEventListener('keydown', async e => {
    if (e.key === 'Escape') {
      closeMenu();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'c') return;
    if (hasActiveTextSelection(document, window)) return;

    let target = hoveredTarget && hoveredTarget.element?.isConnected ? hoveredTarget : null;
    if (!target) target = resolveImageTarget(document.activeElement);
    if (!target) {
      const openAnnotator = document.querySelector('dialog.ctx-preview.is-annotator[open] canvas.annotator-canvas');
      if (openAnnotator) target = resolveImageTarget(openAnnotator);
    }
    if (!target) return;

    e.preventDefault();
    e.stopPropagation();
    closeMenu();
    try {
      await copyImageTarget(target, { api, toast });
    } catch (err) {
      toast?.(String(err?.message || err || 'Resim kopyalanamadı.'));
    }
  }, true);
}

export { IMG_TARGET_SELECTOR };

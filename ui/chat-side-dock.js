// Sohbet sağ kenar yüzen araç menüsü (.chat-side-dock):
// Ekip modu, bireysel ajan ve normal CLI sohbeti için ortak modern dikey dock.
// Üzerine gelinen buton öne çıkıp kapsül şeklinde açılır, komşular dalgalı biçimde eşlik eder, diğerleri geride kalır.
import { esc, icon } from './shared.js';

/**
 * @typedef {Object} SideDockItem
 * @property {string} action - data-action değeri
 * @property {string} label - Açıldığında görünen etiket
 * @property {string} ico - icon() adı
 * @property {string} [title] - Tooltip açıklaması
 * @property {string} [cls] - Ek sınıflar (ör. is-active-wt, is-active-inst, is-active-tools)
 * @property {string} [attrs] - Ek HTML öznitelikleri (ör. data-id="...")
 * @property {string} [badge] - İkon köşesinde küçük durum göstergesi (ör. "1" veya "✓")
 */

/**
 * Dikey yan araç dock HTML'i üretir.
 * @param {SideDockItem[]} items
 * @param {{ ariaLabel?: string }} [opts]
 */
export function chatSideDockHtml(items = [], opts = {}) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return '';
  const buttons = list.map((item, idx) => {
    const cls = ['chat-dock-btn', item.cls || ''].filter(Boolean).join(' ');
    const titleAttr = item.title ? ` title="${esc(item.title)}"` : '';
    const extraAttrs = item.attrs ? ` ${item.attrs}` : '';
    const rawBadge = item.badge == null ? '' : String(item.badge).trim();
    const numBadge = /^\d+$/.test(rawBadge) ? Number(rawBadge) : NaN;
    const badgeText = Number.isFinite(numBadge) && numBadge > 99 ? '99+' : rawBadge;
    const badgeHtml = badgeText
      ? `<span class="chat-dock-badge" aria-hidden="true">${esc(badgeText)}</span>`
      : '';
    return `<button type="button" class="${cls}" data-action="${esc(item.action)}" data-dock-idx="${idx}" aria-label="${esc(item.label)}"${titleAttr}${extraAttrs}><span class="chat-dock-label">${esc(item.label)}</span><span class="chat-dock-ico">${icon(item.ico)}${badgeHtml}</span></button>`;
  }).join('');
  return `<nav class="chat-side-dock" id="chatSideDock" aria-label="${esc(opts.ariaLabel || 'Sohbet araçları')}">${buttons}</nav>`;
}

/**
 * Dalgalı (wave) ve odak-derinlik (focus-depth) animasyonunu bağlar.
 * İmleç hareket ettikçe hedef buton öne çıkar, komşular yumuşak dalga oluşturur, uzak butonlar geri çekilir.
 * @param {HTMLElement|null} dockEl
 * @returns {() => void} temizleme fonksiyonu
 */
export function bindChatSideDock(dockEl) {
  if (!dockEl) return () => {};
  const btns = [...dockEl.querySelectorAll('.chat-dock-btn')];
  if (!btns.length) return () => {};

  let activeIdx = -1;
  let rafId = 0;

  const applyWave = (focusIdx) => {
    activeIdx = focusIdx;
    const isActive = focusIdx >= 0;
    dockEl.classList.toggle('is-hovering', isActive);
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      if (!isActive) {
        b.classList.remove('is-focused', 'is-near-1', 'is-near-2', 'is-receded');
        b.style.removeProperty('--dock-shift');
        b.style.removeProperty('--dock-scale');
        b.style.removeProperty('--dock-opacity');
        b.style.removeProperty('--dock-z');
        continue;
      }
      const dist = Math.abs(i - focusIdx);
      b.classList.toggle('is-focused', dist === 0);
      b.classList.toggle('is-near-1', dist === 1);
      b.classList.toggle('is-near-2', dist === 2);
      b.classList.toggle('is-receded', dist >= 2);
      if (dist === 0) {
        b.style.setProperty('--dock-shift', '-8px');
        b.style.setProperty('--dock-scale', '1.06');
        b.style.setProperty('--dock-opacity', '1');
        b.style.setProperty('--dock-z', '20');
      } else if (dist === 1) {
        b.style.setProperty('--dock-shift', '-4px');
        b.style.setProperty('--dock-scale', '0.99');
        b.style.setProperty('--dock-opacity', '0.78');
        b.style.setProperty('--dock-z', '12');
      } else if (dist === 2) {
        b.style.setProperty('--dock-shift', '-1.5px');
        b.style.setProperty('--dock-scale', '0.95');
        b.style.setProperty('--dock-opacity', '0.58');
        b.style.setProperty('--dock-z', '6');
      } else {
        b.style.setProperty('--dock-shift', '0px');
        b.style.setProperty('--dock-scale', '0.92');
        b.style.setProperty('--dock-opacity', '0.44');
        b.style.setProperty('--dock-z', '2');
      }
    }
  };

  const onPointerOver = (e) => {
    const btn = e.target.closest?.('.chat-dock-btn');
    if (!btn || !dockEl.contains(btn)) return;
    const idx = btns.indexOf(btn);
    if (idx === activeIdx) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      applyWave(idx);
    });
  };

  const onPointerLeave = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    applyWave(-1);
  };

  const onFocusIn = (e) => {
    const btn = e.target.closest?.('.chat-dock-btn');
    if (!btn || !dockEl.contains(btn)) return;
    const idx = btns.indexOf(btn);
    if (idx >= 0) applyWave(idx);
  };

  const onFocusOut = (e) => {
    if (!dockEl.contains(e.relatedTarget)) applyWave(-1);
  };

  dockEl.addEventListener('pointerover', onPointerOver);
  dockEl.addEventListener('pointerleave', onPointerLeave);
  dockEl.addEventListener('focusin', onFocusIn);
  dockEl.addEventListener('focusout', onFocusOut);

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    dockEl.removeEventListener('pointerover', onPointerOver);
    dockEl.removeEventListener('pointerleave', onPointerLeave);
    dockEl.removeEventListener('focusin', onFocusIn);
    dockEl.removeEventListener('focusout', onFocusOut);
  };
}

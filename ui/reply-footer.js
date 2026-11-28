// Yanıt altı: süre/adım pili ve hızlı eylemler her zaman görünür; kota ve
// diğer araçlar küçük bir düğmeyle animasyonlu açılan çekmecede durur.
import { esc, icon } from './shared.js';

const openFooters = new Set();

/**
 * Hafıza durumu rozeti (onay bekliyor / kaydedildi / güncel).
 * @param {{status?: string, pending?: number, added?: number}|undefined} mr
 * @param {boolean} pending
 * @returns {{html: string, urgent: boolean}}
 */
export function replyMemoryBadge(mr, pending) {
  if (pending || mr?.status === 'pending') {
    return { urgent: true, html: `<button type="button" class="mini reply-memory-pill is-pending" data-action="memoryInbox" title="Onay bekleyen hafıza önerilerini incele">${icon('brain')}<span>Hafızaya eklensin mi?${mr?.pending > 1 ? ' (' + mr.pending + ')' : ''}</span></button>` };
  }
  if (mr?.status === 'saved') {
    return { urgent: false, html: `<button type="button" class="mini reply-memory-pill is-saved" data-action="memory" title="Otomatik hafıza güncellendi · proje notlarını aç">${icon('brain')}<span>Otomatik hafıza güncellendi${mr.added > 0 ? ' (+' + mr.added + ')' : ''}</span></button>` };
  }
  if (mr?.status === 'existing') {
    return { urgent: false, html: `<button type="button" class="mini reply-memory-pill is-existing" data-action="memory" title="Bu yanıttaki notlar zaten proje hafızasında">${icon('brain')}<span>Hafızada güncel</span></button>` };
  }
  return { urgent: false, html: '' };
}

/**
 * @param {{key: string, stepsHtml?: string, pinnedHtml?: string, quotaHtml?: string, toolsHtml?: string}} p
 * @returns {string}
 */
export function replyFooterHtml({ key, stepsHtml = '', pinnedHtml = '', quotaHtml = '', toolsHtml = '' }) {
  const hasDrawer = Boolean(quotaHtml || toolsHtml);
  if (!stepsHtml && !pinnedHtml && !hasDrawer) return '';
  const open = hasDrawer && openFooters.has(key);
  const toggle = hasDrawer
    ? `<button type="button" class="reply-footer-toggle" data-action="replyFooterToggle" data-footer="${esc(key)}" aria-expanded="${open}" title="Ayrıntılar ve araçlar"><span>Ayrıntılar</span>${icon('chevron-down')}</button>`
    : '';
  const drawer = hasDrawer
    ? `<div class="reply-footer-drawer"><div class="reply-footer-drawer-inner">${quotaHtml ? `<div class="reply-footer-quota">${quotaHtml}</div>` : ''}${toolsHtml ? `<div class="reply-tools">${toolsHtml}</div>` : ''}</div></div>`
    : '';
  return `<div class="reply-footer${open ? ' is-open' : ''}" data-footer-key="${esc(key)}"><div class="reply-footer-row"><div class="reply-footer-steps">${stepsHtml}</div><div class="reply-footer-pinned">${pinnedHtml}${toggle}</div></div>${drawer}</div>`;
}

/** Çekmeceyi yeniden çizmeden aç/kapat; durum sonraki render'larda korunur. */
export function toggleReplyFooter(button) {
  const footer = button.closest('.reply-footer');
  const key = button.dataset.footer;
  if (!footer || !key) return;
  const open = !footer.classList.contains('is-open');
  if (open) openFooters.add(key); else openFooters.delete(key);
  footer.classList.toggle('is-open', open);
  button.setAttribute('aria-expanded', String(open));
}

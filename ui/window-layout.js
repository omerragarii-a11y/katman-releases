const menuSelector = '.session-new, #twProfilePop';

function placeMenu(details) {
  const menu = details.querySelector('.session-new-menu, #twProfileMenu');
  const anchor = details.querySelector('summary');
  if (!menu || !anchor) return;
  if (!details.open) {
    delete menu.dataset.placed;
    return;
  }

  const inset = 8;
  const gap = 6;
  const rect = anchor.getBoundingClientRect();
  const below = Math.max(0, innerHeight - rect.bottom - gap - inset);
  const above = Math.max(0, rect.top - gap - inset);
  const fullHeight = menu.scrollHeight + (menu.offsetHeight - menu.clientHeight);
  const opensUp = below < fullHeight && above > below;
  const maxHeight = opensUp ? above : below;
  const left = Math.max(inset, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - inset));
  const top = opensUp ? Math.max(inset, rect.top - gap - Math.min(fullHeight,maxHeight)) : rect.bottom + gap;

  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  menu.style.maxHeight = maxHeight + 'px';
  menu.dataset.placed = '';
}

export function initWindowLayout() {
  document.addEventListener('toggle', event => {
    if (event.target.matches?.(menuSelector)) placeMenu(event.target);
  },true);

  window.addEventListener('resize', () => {
    document.querySelectorAll('.session-new[open], #twProfilePop[open]').forEach(placeMenu);
  });
}

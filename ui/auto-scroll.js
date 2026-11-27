// Dinamik yapışkan otomatik kaydırma (sticky auto-scroll):
// Kullanıcı en alttayken yeni mesaj, adım veya boyut artışı geldikçe akıcı biçimde en altı takip eder;
// kullanıcı yukarı kaydırdığında takibi bırakır ve "En alta in" düğmesini gösterir.

export function distanceFromBottom(el) {
  if (!el) return 0;
  const sh = Number(el.scrollHeight) || 0;
  const st = Number(el.scrollTop) || 0;
  const ch = Number(el.clientHeight) || 0;
  return Math.max(0, sh - st - ch);
}

export function createAutoScrollState({ initialFollowing = true, releaseThreshold = 84, lockThreshold = 52 } = {}) {
  let following = Boolean(initialFollowing);
  return {
    isFollowing: () => following,
    pinBottom: () => { following = true; },
    unpin: () => { following = false; },
    onScroll: (metrics, { userInitiated = true } = {}) => {
      const dist = distanceFromBottom(metrics);
      if (dist <= lockThreshold) {
        following = true;
      } else if (userInitiated && dist > releaseThreshold) {
        following = false;
      }
      return following;
    },
    shouldShowButton: metrics => !following && distanceFromBottom(metrics) > releaseThreshold
  };
}

export function bindAutoScroll(el, { button = null, initialFollowing = true, releaseThreshold = 84, lockThreshold = 52 } = {}) {
  if (!el) {
    return {
      follow: () => {},
      pinBottom: () => {},
      unpin: () => {},
      isFollowing: () => true,
      sync: () => {},
      dispose: () => {}
    };
  }

  const state = createAutoScrollState({ initialFollowing, releaseThreshold, lockThreshold });
  let ignoreScrollUntil = 0;
  let userIntentUntil = 0;
  let rafId = 0;
  let disposed = false;

  const markUserIntent = () => { userIntentUntil = Date.now() + 450; };
  const syncButton = () => {
    if (!button) return;
    button.hidden = !state.shouldShowButton(el);
  };

  const scrollToEnd = ({ smooth = false } = {}) => {
    if (disposed || !el.isConnected) return;
    ignoreScrollUntil = Date.now() + (smooth ? 380 : 120);
    if (smooth && typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    syncButton();
  };

  const scheduleFollow = () => {
    if (disposed || !state.isFollowing()) { syncButton(); return; }
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!disposed && state.isFollowing()) scrollToEnd();
      else syncButton();
    });
  };

  const onWheel = e => {
    if (e.deltaY < 0) {
      markUserIntent();
      state.unpin();
      syncButton();
    } else if (e.deltaY > 0) {
      markUserIntent();
    }
  };
  const onPointerDown = () => markUserIntent();
  const onTouchStart = () => markUserIntent();
  const onKeyDown = e => {
    if (['ArrowUp', 'PageUp', 'Home', 'ArrowDown', 'PageDown', 'End'].includes(e.key)) {
      markUserIntent();
    }
  };
  const onScroll = () => {
    if (disposed) return;
    if (Date.now() < ignoreScrollUntil) { syncButton(); return; }
    const dist = distanceFromBottom(el);
    const userInitiated = Date.now() < userIntentUntil || dist > releaseThreshold + 120;
    state.onScroll(el, { userInitiated });
    syncButton();
  };

  el.addEventListener('wheel', onWheel, { passive: true });
  el.addEventListener('pointerdown', onPointerDown, { passive: true });
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('keydown', onKeyDown, { passive: true });
  el.addEventListener('scroll', onScroll, { passive: true });

  const onBtnClick = () => {
    state.pinBottom();
    scrollToEnd({ smooth: true });
  };
  if (button) button.addEventListener('click', onBtnClick);

  let resizeObs = null;
  if (typeof ResizeObserver === 'function') {
    resizeObs = new ResizeObserver(() => scheduleFollow());
    resizeObs.observe(el);
    if (el.firstElementChild) resizeObs.observe(el.firstElementChild);
  }

  let mutObs = null;
  if (typeof MutationObserver === 'function') {
    mutObs = new MutationObserver(() => scheduleFollow());
    mutObs.observe(el, { childList: true, subtree: true, characterData: true });
  }

  if (initialFollowing) scrollToEnd();
  else syncButton();

  return {
    follow: () => scheduleFollow(),
    pinBottom: ({ smooth = false } = {}) => {
      state.pinBottom();
      scrollToEnd({ smooth });
    },
    unpin: () => {
      state.unpin();
      syncButton();
    },
    isFollowing: () => state.isFollowing(),
    sync: () => syncButton(),
    dispose: () => {
      disposed = true;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('scroll', onScroll);
      if (button) button.removeEventListener('click', onBtnClick);
      resizeObs?.disconnect();
      mutObs?.disconnect();
    }
  };
}

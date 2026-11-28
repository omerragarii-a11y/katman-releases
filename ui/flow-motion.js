// Akış Animasyonları, Görünüm Tercihleri ve Flash'sız Canlı DOM Yamalama Motoru.
// Normal CLI, Bireysel Ajan ve Ekip Modu için ortak çalışır.
import { esc, icon } from './shared.js';

export const FLOW_PREFS_KEY = 'katman.appearancePrefs.v1';

export const FLOW_MOTION_STYLES = Object.freeze([
  {
    id: 'ticker',
    name: 'Dikey Makara',
    badge: 'Varsayılan',
    desc: 'Eski durum yukarı yumuşakça süzülüp çıkarken yenisi alttan yerine kayar. Gözü en az yoran, en sakin geçiş.'
  },
  {
    id: 'reveal',
    name: 'Soldan Perde Açılışı',
    badge: 'Seri',
    desc: 'Yeni durum ve adım satırları soldan sağa pürüzsüz bir perde hareketiyle çizilerek açılır.'
  },
  {
    id: 'blur-sweep',
    name: 'Odak Kayışı & Işık İzli',
    badge: 'Modern',
    desc: 'Hafif bulanıklıktan netleşerek soldan kayar; yerleşirken üzerinden tek seferlik sakin bir ışık süzülür.'
  },
  {
    id: 'crossfade',
    name: 'Yumuşak Çözülme',
    badge: 'Sakin',
    desc: 'Konum sıçraması olmadan yumuşak opaklık geçişiyle güncellenir. Minimum ekran hareketi isteyenler için.'
  },
  {
    id: 'cascade',
    name: 'Kademeli Satır Şeridi',
    badge: 'Ekip dostu',
    desc: 'Sol kenar vurgu çizgisi anlık parlayıp ardından metin ve kart yumuşak yaylanarak yerine oturur.'
  },
  {
    id: 'soft-lift',
    name: 'Yumuşak Yükseliş',
    badge: 'Hafif',
    desc: 'Yeni adım birkaç piksel yukarı süzülerek netleşir. Satır yüksekliği sabit kalır.'
  },
  {
    id: 'instant',
    name: 'Anlık (Animasyonsuz)',
    badge: 'Sade',
    desc: 'Hareket olmadan yalnız flash engelli yerinde güncelleme. En yüksek hız ve sıfır animasyon.'
  }
]);

const VALID_MOTIONS = new Set(FLOW_MOTION_STYLES.map(m => m.id));
const VALID_SPEEDS = { fast: 160, balanced: 230, calm: 330 };
const VALID_COALESCE = new Set([0, 180, 320]);
const VALID_DIFF_HOVER_DELAY = new Set([0, 600, 1200, 1800, 2500]);
const VALID_DENSITY = new Set(['cozy', 'balanced', 'compact']);
const VALID_NEON = new Set(['on', 'subtle', 'off']);
const VALID_TEAM_LAYOUT = new Set(['separate', 'leader-focus']);
const VALID_TEAM_ACCENT = new Set(['vivid', 'minimal']);

export const DEFAULT_FLOW_PREFS = Object.freeze({
  stepMotion: 'ticker',
  teamMotion: 'same',
  motionSpeed: 'balanced',
  coalesceMs: 180,
  diffHoverDelayMs: 1200,
  stepDensity: 'balanced',
  neonOrbit: 'on',
  teamLayout: 'separate',
  teamRoleAccent: 'vivid'
});

export function normalizeFlowPrefs(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const stepMotion = VALID_MOTIONS.has(r.stepMotion) ? r.stepMotion : DEFAULT_FLOW_PREFS.stepMotion;
  const teamMotion = r.teamMotion === 'same' || VALID_MOTIONS.has(r.teamMotion) ? r.teamMotion : DEFAULT_FLOW_PREFS.teamMotion;
  const motionSpeed = Object.hasOwn(VALID_SPEEDS, r.motionSpeed) ? r.motionSpeed : DEFAULT_FLOW_PREFS.motionSpeed;
  const cNum = Number(r.coalesceMs);
  const coalesceMs = VALID_COALESCE.has(cNum) ? cNum : DEFAULT_FLOW_PREFS.coalesceMs;
  const dhNum = Number(r.diffHoverDelayMs);
  const diffHoverDelayMs = VALID_DIFF_HOVER_DELAY.has(dhNum) ? dhNum : DEFAULT_FLOW_PREFS.diffHoverDelayMs;
  const stepDensity = VALID_DENSITY.has(r.stepDensity) ? r.stepDensity : DEFAULT_FLOW_PREFS.stepDensity;
  const neonOrbit = VALID_NEON.has(r.neonOrbit) ? r.neonOrbit : DEFAULT_FLOW_PREFS.neonOrbit;
  const teamLayout = VALID_TEAM_LAYOUT.has(r.teamLayout) ? r.teamLayout : DEFAULT_FLOW_PREFS.teamLayout;
  const teamRoleAccent = VALID_TEAM_ACCENT.has(r.teamRoleAccent) ? r.teamRoleAccent : DEFAULT_FLOW_PREFS.teamRoleAccent;
  return { stepMotion, teamMotion, motionSpeed, coalesceMs, diffHoverDelayMs, stepDensity, neonOrbit, teamLayout, teamRoleAccent };
}

export function loadFlowPrefs() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_FLOW_PREFS };
    const txt = localStorage.getItem(FLOW_PREFS_KEY);
    if (!txt) return { ...DEFAULT_FLOW_PREFS };
    return normalizeFlowPrefs(JSON.parse(txt));
  } catch {
    return { ...DEFAULT_FLOW_PREFS };
  }
}

export function saveFlowPrefs(patch = {}) {
  const next = normalizeFlowPrefs({ ...loadFlowPrefs(), ...patch });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FLOW_PREFS_KEY, JSON.stringify(next));
    }
  } catch { /* ignore quota errors */ }
  applyFlowPrefsToDocument(next);
  return next;
}

export function resetFlowPrefs() {
  const next = { ...DEFAULT_FLOW_PREFS };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FLOW_PREFS_KEY, JSON.stringify(next));
    }
  } catch { /* ignore */ }
  applyFlowPrefsToDocument(next);
  return next;
}

export function effectiveMotionFor(prefs, scope = 'solo') {
  const p = normalizeFlowPrefs(prefs);
  if (scope === 'team' && p.teamMotion !== 'same') return p.teamMotion;
  return p.stepMotion;
}

export function applyFlowPrefsToDocument(prefs = loadFlowPrefs()) {
  if (typeof document === 'undefined' || !document.documentElement) return prefs;
  const p = normalizeFlowPrefs(prefs);
  const root = document.documentElement;
  root.dataset.flowMotion = p.stepMotion;
  root.dataset.flowTeamMotion = effectiveMotionFor(p, 'team');
  root.dataset.flowDensity = p.stepDensity;
  root.dataset.flowNeon = p.neonOrbit;
  root.dataset.flowTeamLayout = p.teamLayout;
  root.dataset.flowTeamAccent = p.teamRoleAccent;
  root.style.setProperty('--flow-dur', (VALID_SPEEDS[p.motionSpeed] || 230) + 'ms');
  return p;
}

// --- Flash'sız Akıllı DOM Yamalama Motoru ---

const swapStateMap = new WeakMap();

function getSwapState(el) {
  let st = swapStateMap.get(el);
  if (!st) {
    st = { lastAppliedAt: 0, timer: 0, pendingText: null, pendingTitle: '', pendingFocus: false, ghostTimer: 0 };
    swapStateMap.set(el, st);
  }
  return st;
}

function triggerReflowAnim(el, cls, durMs = 360) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  clearTimeout(el._flowAnimTimer);
  el._flowAnimTimer = setTimeout(() => {
    if (el.isConnected) el.classList.remove(cls);
  }, durMs + 90);
}

/**
 * Tek bir .summary-live-text öğesini flash yapmadan seçili animasyonla günceller.
 */
export function transitionStatusText(textEl, nextText, { title = '', isFocus = false, motion = 'ticker', durMs = 230, coalesceMs = 180 } = {}) {
  if (!textEl) return;
  const cleanNext = String(nextText ?? '');
  const curText = textEl.dataset.flowCurText ?? textEl.textContent ?? '';
  const st = getSwapState(textEl);
  if (curText === cleanNext) {
    clearTimeout(st.timer);
    st.timer = 0;
    st.pendingText = null;
    textEl.classList.toggle('is-focus', Boolean(isFocus));
    if (title) textEl.title = title;
    return;
  }

  const commit = (val, tVal, focusVal) => {
    st.timer = 0;
    st.pendingText = null;
    const prevVal = textEl.dataset.flowCurText ?? textEl.textContent ?? '';
    if (prevVal === val) return;
    st.lastAppliedAt = Date.now();
    textEl.dataset.flowCurText = val;
    textEl.classList.toggle('is-focus', Boolean(focusVal));
    textEl.title = tVal || val;
    clearTimeout(st.ghostTimer);
    clearTimeout(textEl._flowAnimTimer);
    textEl.classList.remove('is-ticker-host', 'is-flow-swap');

    if (motion === 'instant' || !prevVal) {
      textEl.textContent = val;
      return;
    }

    if (motion === 'ticker') {
      textEl.classList.add('is-ticker-host');
      textEl.innerHTML = `<span class="flow-ticker-out" aria-hidden="true">${esc(prevVal)}</span><span class="flow-ticker-in">${esc(val)}</span>`;
      st.ghostTimer = setTimeout(() => {
        if (!textEl.isConnected) return;
        if (textEl.dataset.flowCurText === val) {
          textEl.textContent = val;
          textEl.classList.remove('is-ticker-host');
        }
      }, durMs + 80);
      return;
    }

    textEl.textContent = val;
    triggerReflowAnim(textEl, 'is-flow-swap', durMs);
  };

  const elapsed = Date.now() - st.lastAppliedAt;
  if (coalesceMs > 0 && st.lastAppliedAt > 0 && elapsed < coalesceMs) {
    st.pendingText = cleanNext;
    st.pendingTitle = title;
    st.pendingFocus = isFocus;
    if (!st.timer) {
      const wait = Math.max(40, coalesceMs - elapsed);
      st.timer = setTimeout(() => {
        if (textEl.isConnected && st.pendingText !== null) {
          commit(st.pendingText, st.pendingTitle, st.pendingFocus);
        }
      }, wait);
    }
    return;
  }

  if (st.timer) {
    clearTimeout(st.timer);
    st.timer = 0;
  }
  commit(cleanNext, title, isFocus);
}

function streamNodeKey(node, idx) {
  if (!node || node.nodeType !== 1) return `n-${idx}`;
  if (node.dataset?.traceId) return 'tr:' + node.dataset.traceId;
  if (node.classList.contains('il-say-block')) {
    const time = node.querySelector('.il-say-time')?.textContent || '';
    const who = node.querySelector('.il-say-author')?.textContent || '';
    const snippet = (node.querySelector('.il-say-body')?.textContent || '').slice(0, 48);
    return `say:${who}:${time}:${snippet}`;
  }
  return `el:${node.tagName}:${idx}`;
}

function patchIlStream(curStream, nextStream, durMs, motion) {
  const curChildren = [...curStream.children];
  const nextChildren = [...nextStream.children];
  const curByKey = new Map();
  curChildren.forEach((el, i) => curByKey.set(streamNodeKey(el, i), el));

  const nextKeys = new Set();
  nextChildren.forEach((nextChild, i) => {
    const key = streamNodeKey(nextChild, i);
    nextKeys.add(key);
    const existing = curByKey.get(key);
    if (!existing) {
      const imported = nextChild.cloneNode(true);
      curStream.appendChild(imported);
      if (motion !== 'instant') triggerReflowAnim(imported, 'is-flow-enter', durMs + 60);
      return;
    }
    // Mevcut düğüm: .il-step-group ise open durumunu koruyarak yalnız değişen parçaları güncelle
    if (existing.matches('details.il-step-group') && nextChild.matches('details.il-step-group')) {
      const wasOpen = existing.open;
      const isEntering = existing.classList.contains('is-flow-enter');
      existing.className = nextChild.className;
      if (isEntering) existing.classList.add('is-flow-enter');
      const curSum = existing.querySelector(':scope > summary');
      const nextSum = nextChild.querySelector(':scope > summary');
      if (curSum && nextSum && curSum.innerHTML !== nextSum.innerHTML) {
        const summaryChanged = curSum.querySelector('.il-step-sum')?.textContent !== nextSum.querySelector('.il-step-sum')?.textContent;
        curSum.innerHTML = nextSum.innerHTML;
        if (summaryChanged && motion !== 'instant') triggerReflowAnim(curSum, 'is-flow-enter', durMs);
      }
      const curBody = existing.querySelector(':scope > .il-step-body');
      const nextBody = nextChild.querySelector(':scope > .il-step-body');
      if (curBody && nextBody && curBody.innerHTML !== nextBody.innerHTML) {
        curBody.innerHTML = nextBody.innerHTML;
      } else if (!curBody && nextBody) {
        existing.appendChild(nextBody.cloneNode(true));
      } else if (curBody && !nextBody) {
        curBody.remove();
      }
      existing.open = wasOpen;
    } else if (existing.innerHTML !== nextChild.innerHTML) {
      // Örneğin streaming ara konuşma metni büyüyorsa iç gövdeyi yerinde güncelle
      const curBody = existing.querySelector('.il-say-body');
      const nextBody = nextChild.querySelector('.il-say-body');
      if (curBody && nextBody) {
        if (curBody.innerHTML !== nextBody.innerHTML) curBody.innerHTML = nextBody.innerHTML;
      } else {
        existing.innerHTML = nextChild.innerHTML;
      }
    }
  });

  for (const [key, el] of curByKey.entries()) {
    if (!nextKeys.has(key)) el.remove();
  }
}

function patchLiveRow(curRow, nextRow, { motion, durMs, coalesceMs }) {
  const prevStatus = curRow.dataset.status || '';
  const nextStatus = nextRow.dataset.status || '';
  const prevAnim = curRow.dataset.anim || '';
  const nextAnim = nextRow.dataset.anim || '';
  curRow.dataset.status = nextStatus;
  curRow.dataset.anim = nextAnim;
  curRow.classList.toggle('is-team-lead', nextRow.classList.contains('is-team-lead'));

  // Avatar & dönen neon halka korunur — hiç dokunulmaz!

  // Başlık (isim/rol/saat) yalnız değiştiyse güncellenir
  const curName = curRow.querySelector('.summary-live-name');
  const nextName = nextRow.querySelector('.summary-live-name');
  if (curName && nextName && curName.textContent !== nextName.textContent) {
    curName.textContent = nextName.textContent;
  }

  // Durum ikonu (glyph) yalnız status/anim tipi değiştiyse güncellenir (spinner sıfırlanmaz!)
  if (prevStatus !== nextStatus || prevAnim !== nextAnim) {
    const curGlyph = curRow.querySelector('.status-glyph, .live-glyph');
    const nextGlyph = nextRow.querySelector('.status-glyph, .live-glyph');
    if (curGlyph && nextGlyph && curGlyph.outerHTML !== nextGlyph.outerHTML) {
      curGlyph.replaceWith(nextGlyph.cloneNode(true));
    }
  }

  // Durum metni (animasyonlu & anti-flash geçiş)
  const curTextEl = curRow.querySelector('.summary-live-text');
  const nextTextEl = nextRow.querySelector('.summary-live-text');
  if (curTextEl && nextTextEl) {
    transitionStatusText(curTextEl, nextTextEl.textContent || '', {
      title: nextTextEl.getAttribute('title') || '',
      isFocus: nextTextEl.classList.contains('is-focus'),
      motion,
      durMs,
      coalesceMs
    });
  }

  // Dosya ipucu çipi (.summary-live-file)
  const statusBar = curRow.querySelector('.summary-live-status');
  const curFile = curRow.querySelector('.summary-live-file');
  const nextFile = nextRow.querySelector('.summary-live-file');
  if (nextFile) {
    if (curFile) {
      if (curFile.textContent !== nextFile.textContent) {
        curFile.textContent = nextFile.textContent;
        curFile.title = nextFile.getAttribute('title') || '';
        if (motion !== 'instant') triggerReflowAnim(curFile, 'is-flow-chip-swap', durMs);
      }
    } else if (statusBar && curTextEl) {
      const cloned = nextFile.cloneNode(true);
      curTextEl.insertAdjacentElement('afterend', cloned);
      if (motion !== 'instant') triggerReflowAnim(cloned, 'is-flow-chip-swap', durMs);
    }
  } else if (curFile) {
    curFile.remove();
  }

  // Süre sayacı (<time data-since>): yalnız başlangıç damgası değiştiyse veya metni güncelle
  const curTime = curRow.querySelector('.summary-live-elapsed');
  const nextTime = nextRow.querySelector('.summary-live-elapsed');
  if (curTime && nextTime) {
    const ns = nextTime.getAttribute('data-since') || '';
    if (curTime.getAttribute('data-since') !== ns) curTime.setAttribute('data-since', ns);
    if (curTime.textContent !== nextTime.textContent) curTime.textContent = nextTime.textContent;
  }

  // Heartbeat kapsülü varsa yerinde güncelle
  const curHb = curRow.querySelector('.hb-status-line, .hb-inline, .hb-pill');
  const nextHb = nextRow.querySelector('.hb-status-line, .hb-inline, .hb-pill');
  if (curHb && nextHb) {
    if (curHb.outerHTML !== nextHb.outerHTML) curHb.replaceWith(nextHb.cloneNode(true));
  } else if (!curHb && nextHb && curTime) {
    curTime.insertAdjacentElement('afterend', nextHb.cloneNode(true));
  } else if (curHb && !nextHb) {
    curHb.remove();
  }

  // Canlı metin snippet'i (.summary-live-stream)
  const body = curRow.querySelector('.summary-live-body');
  const curStreamTxt = curRow.querySelector('.summary-live-stream');
  const nextStreamTxt = nextRow.querySelector('.summary-live-stream');
  if (nextStreamTxt) {
    if (curStreamTxt) {
      if (curStreamTxt.textContent !== nextStreamTxt.textContent) {
        curStreamTxt.textContent = nextStreamTxt.textContent;
      }
    } else if (body) {
      const el = nextStreamTxt.cloneNode(true);
      body.appendChild(el);
      if (motion !== 'instant') triggerReflowAnim(el, 'is-flow-enter', durMs);
    }
  } else if (curStreamTxt) {
    curStreamTxt.remove();
  }
}

/**
 * #normalSummaryLive ve #chatSummaryLive konteynerlerini flash yapmadan yerinde yamalar.
 */
export function patchSummaryLiveContainer(hostEl, nextHtml, { isTeam = false, coalesce = true } = {}) {
  if (!hostEl) return;
  const html = String(nextHtml || '').trim();
  if (!html) {
    if (hostEl.innerHTML) hostEl.innerHTML = '';
    return;
  }
  const prefs = loadFlowPrefs();
  const scope = isTeam ? 'team' : 'solo';
  const motion = effectiveMotionFor(prefs, scope);
  const durMs = VALID_SPEEDS[prefs.motionSpeed] || 230;
  const coalesceMs = coalesce ? prefs.coalesceMs : 0;

  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const nextStack = tpl.content.querySelector('.summary-live-stack');
  const curStack = hostEl.querySelector('.summary-live-stack');

  if (!nextStack || !curStack) {
    hostEl.innerHTML = html;
    const inserted = hostEl.querySelector('.summary-live-stack');
    if (inserted) {
      inserted.dataset.flowScope = scope;
      if (motion !== 'instant') {
        inserted.querySelectorAll('.summary-live-row').forEach(r => triggerReflowAnim(r, 'is-flow-enter', durMs + 60));
      }
    }
    return;
  }

  curStack.dataset.flowScope = scope;

  // 1. Üstteki ara konuşma / adım grupları (.il-stream)
  const curIl = curStack.querySelector(':scope > .il-stream');
  const nextIl = nextStack.querySelector(':scope > .il-stream');
  if (nextIl) {
    if (curIl) {
      patchIlStream(curIl, nextIl, durMs, motion);
    } else {
      const cloned = nextIl.cloneNode(true);
      curStack.prepend(cloned);
      if (motion !== 'instant') {
        [...cloned.children].forEach(c => triggerReflowAnim(c, 'is-flow-enter', durMs + 60));
      }
    }
  } else if (curIl) {
    curIl.remove();
  }

  // 2. Canlı durum satırları (.summary-live-row)
  const curRows = [...curStack.querySelectorAll(':scope > .summary-live-row')];
  const nextRows = [...nextStack.querySelectorAll(':scope > .summary-live-row')];
  const rowKeyOf = (r, idx) => r.dataset.agent || (r.classList.contains('is-normal') ? 'normal' : 'row-' + idx);
  const curMap = new Map(curRows.map((r, i) => [rowKeyOf(r, i), r]));
  const nextKeys = new Set();

  nextRows.forEach((nextRow, i) => {
    const key = rowKeyOf(nextRow, i);
    nextKeys.add(key);
    const existing = curMap.get(key);
    if (existing) {
      patchLiveRow(existing, nextRow, { motion, durMs, coalesceMs });
    } else {
      const cloned = nextRow.cloneNode(true);
      curStack.appendChild(cloned);
      const tEl = cloned.querySelector('.summary-live-text');
      if (tEl) tEl.dataset.flowCurText = tEl.textContent || '';
      if (motion !== 'instant') triggerReflowAnim(cloned, 'is-flow-enter', durMs + 60);
    }
  });

  for (const [key, row] of curMap.entries()) {
    if (!nextKeys.has(key)) row.remove();
  }
}

/**
 * #normalSteps ve #chatSteps konteynerlerini mevcut adımları silmeden yerinde yamalar.
 */
export function patchStepsContainer(hostEl, nextHtml, { isTeam = false } = {}) {
  if (!hostEl) return;
  const html = String(nextHtml || '').trim();
  if (!html) {
    if (hostEl.innerHTML) hostEl.innerHTML = '';
    return;
  }
  const prefs = loadFlowPrefs();
  const scope = isTeam ? 'team' : 'solo';
  const motion = effectiveMotionFor(prefs, scope);
  const durMs = VALID_SPEEDS[prefs.motionSpeed] || 230;

  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const curIl = hostEl.querySelector(':scope > .il-stream');
  const nextChildren = [...tpl.content.children];
  const nextIl = nextChildren.find(child => child.matches('.il-stream'));

  // Aynı .il-stream yapısındaysa yerinde yama (önceki kartlar sıfırlanmaz!)
  if (curIl && nextIl) {
    hostEl.dataset.flowScope = scope;
    patchIlStream(curIl, nextIl, durMs, motion);

    // Varsa sondaki .step-cards veya .live-stream-preview öğelerini yerinde güncelle
    const syncTail = (selector) => {
      const curTail = hostEl.querySelector(':scope > ' + selector);
      const nextTail = nextChildren.find(child => child.matches(selector));
      if (nextTail) {
        if (curTail) {
          if (curTail.innerHTML !== nextTail.innerHTML) {
            const wasOpen = curTail.tagName === 'DETAILS' ? curTail.open : undefined;
            const prevOlderOpen = curTail.querySelector('.step-older')?.open;
            curTail.innerHTML = nextTail.innerHTML;
            if (wasOpen !== undefined) curTail.open = wasOpen;
            if (prevOlderOpen && curTail.querySelector('.step-older')) curTail.querySelector('.step-older').open = true;
          }
        } else {
          const el = nextTail.cloneNode(true);
          hostEl.appendChild(el);
          if (motion !== 'instant') triggerReflowAnim(el, 'is-flow-enter', durMs + 60);
        }
      } else if (curTail) {
        curTail.remove();
      }
    };
    syncTail('.step-cards');
    const currentStreams = [...hostEl.querySelectorAll(':scope > .live-stream-preview')];
    const existingStreams = new Map(currentStreams.map(el => [el.dataset.agent || '', el]));
    let previous = hostEl.querySelector(':scope > .step-cards') || curIl;
    for (const nextStream of nextChildren.filter(child => child.matches('.live-stream-preview'))) {
      const key = nextStream.dataset.agent || '';
      const stream = existingStreams.get(key) || nextStream.cloneNode(true);
      const isNew = !stream.isConnected;
      if (stream.innerHTML !== nextStream.innerHTML) stream.innerHTML = nextStream.innerHTML;
      if (previous.nextElementSibling !== stream) previous.after(stream);
      if (isNew && motion !== 'instant') triggerReflowAnim(stream, 'is-flow-enter', durMs);
      existingStreams.delete(key);
      previous = stream;
    }
    for (const removed of existingStreams.values()) removed.remove();
    return;
  }

  hostEl.dataset.flowScope = scope;
  hostEl.innerHTML = html;
  if (motion !== 'instant') {
    hostEl.querySelectorAll(':scope > .il-stream > *, :scope > .step-cards').forEach(el => {
      triggerReflowAnim(el, 'is-flow-enter', durMs + 60);
    });
  }
}

// --- Ayarlar > Görünüm & Animasyonlar Paneli + Canlı Önizleme ---

export function restoreLiveFlow(previous, current, isTeam = false) {
  current.forEach((host, index) => {
    if (!host) return;
    const html = host.innerHTML;
    const stable = previous[index];
    if (stable) host.replaceWith(stable);
    else host.replaceChildren();
    const patch = index === 0 ? patchSummaryLiveContainer : patchStepsContainer;
    patch(stable || host, html, { isTeam });
  });
}

const PREVIEW_SOLO_STEPS = [
  { status: 'okuma', text: 'Proje dosyaları okunuyor', file: 'ui/app.js', chip: '2 dosya okundu · 1 sn' },
  { status: 'komut', text: 'Terminal günlükleri okunuyor', file: 'npm test', chip: '1 komut çalıştırıldı · 3 sn' },
  { status: 'yazma', text: 'Bileşen kodu güncelleniyor', file: 'ui/flow-motion.js', chip: '2 dosya düzenlendi +48 -12' },
  { status: 'test', text: 'Test paketi doğrulanıyor', file: 'doc-reader.test.cjs', chip: '28 test geçti · 2 sn' }
];

const PREVIEW_TEAM_STEPS = [
  { lead: 'Görev planı koordine ediliyor', dev: 'Arayüz akışı düzenleniyor', devFile: 'ui/chat-studio.css', qa: 'Kontrol için bekliyor' },
  { lead: 'Üye çıktıları birleştiriliyor', dev: 'DOM yamalama bağlanıyor', devFile: 'ui/app.js', qa: 'Regresyon testleri hazırlanıyor' },
  { lead: 'Son doğrulama raporu yazılıyor', dev: 'Stil geçişleri tamamlandı', devFile: 'ui/flow-motion.js', qa: 'Tüm testler çalıştırılıyor' }
];

export function renderAppearanceSettingsHtml({ prefs = loadFlowPrefs(), currentActivityView = 'ozet' } = {}) {
  const p = normalizeFlowPrefs(prefs);
  const styleCards = FLOW_MOTION_STYLES.map(m => {
    const on = p.stepMotion === m.id;
    return `<button type="button" class="flow-style-card${on ? ' is-active' : ''}" data-flow-pref="stepMotion" data-flow-val="${esc(m.id)}" aria-pressed="${on}">
      <div class="flow-style-top">
        <strong>${esc(m.name)}</strong>
        <span class="flow-style-badge${m.id === 'ticker' ? ' is-default' : ''}">${esc(m.badge)}</span>
      </div>
      <p>${esc(m.desc)}</p>
      <div class="flow-mini-demo is-demo-${esc(m.id)}" aria-hidden="true"><span></span><i></i></div>
    </button>`;
  }).join('');

  const seg = (key, cur, items) => `<div class="flow-seg" role="group">${items.map(([val, lbl]) => {
    const on = String(cur) === String(val);
    return `<button type="button" class="flow-seg-btn${on ? ' is-active' : ''}" data-flow-pref="${esc(key)}" data-flow-val="${esc(val)}" aria-pressed="${on}">${esc(lbl)}</button>`;
  }).join('')}</div>`;

  const teamMotionOptions = [
    `<option value="same"${p.teamMotion === 'same' ? ' selected' : ''}>Ortak animasyonu kullan (${esc(FLOW_MOTION_STYLES.find(x => x.id === p.stepMotion)?.name || 'Dikey Makara')})</option>`,
    ...FLOW_MOTION_STYLES.map(m => `<option value="${esc(m.id)}"${p.teamMotion === m.id ? ' selected' : ''}>${esc(m.name)}</option>`)
  ].join('');

  return `<section class="panel flow-settings-card" id="flowAppearanceCard" aria-label="Görünüm ve akış animasyonları">
    <header class="settings-zoom-head">
      <div class="settings-zoom-title">
        <span class="settings-zoom-ico">${icon('sparkles')}</span>
        <div>
          <h2>Görünüm ve Akış Animasyonları</h2>
          <p>Normal sohbet, bireysel ajan ve ekip modunda adımlar ile canlı durum satırlarının flash atmadan nasıl akacağını özelleştir.</p>
        </div>
      </div>
      <button type="button" class="mini" data-flow-reset title="Görünüm ayarlarını varsayılana döndür">${icon('rotate-ccw')}<span>Varsayılana dön</span></button>
    </header>

    <div class="flow-preview-box" id="flowPreviewBox" data-preview-mode="solo" data-preview-activity-view="${currentActivityView === 'detayli' ? 'detayli' : 'ozet'}">
      <div class="flow-preview-head">
        <span class="flow-preview-lbl">${icon('eye')}<strong>Canlı Önizleme</strong></span>
        <div class="flow-preview-controls">
          <div class="flow-seg is-sm" role="group" aria-label="Önizleme modu">
            <button type="button" class="flow-seg-btn is-active" data-flow-preview-mode="solo" aria-pressed="true">Normal / Bireysel</button>
            <button type="button" class="flow-seg-btn" data-flow-preview-mode="team" aria-pressed="false">Ekip Modu</button>
          </div>
          <button type="button" class="mini" data-flow-preview-step title="Bir sonraki adımı hemen oynat">${icon('play')}<span>Adım oynat</span></button>
        </div>
      </div>
      <div class="flow-preview-stage" id="flowPreviewStage"></div>
    </div>

    <div class="flow-section">
      <div class="flow-section-head">
        <h3>Adım ve Durum Geçiş Tarzı</h3>
        <small>Seçtiğinde yukarıdaki önizlemede anında oynar · Varsayılan: Dikey Makara</small>
      </div>
      <div class="flow-style-grid">${styleCards}</div>
    </div>

    <div class="flow-section flow-opts-grid">
      <div class="flow-opt-item">
        <div class="flow-opt-copy">
          <strong>Geçiş hızı</strong>
          <small>Adım ve durum geçiş animasyonlarının süresi</small>
        </div>
        ${seg('motionSpeed', p.motionSpeed, [['fast', 'Hızlı'], ['balanced', 'Dengeli'], ['calm', 'Sakin']])}
      </div>

      <div class="flow-opt-item">
        <div class="flow-opt-copy">
          <strong>Hızlı adım yumuşatma (Anti-flash)</strong>
          <small>Çok sık arka arkaya gelen araç durumlarını tek akışta birleştirir</small>
        </div>
        ${seg('coalesceMs', p.coalesceMs, [[0, 'Kapalı'], [180, 'Dengeli'], [320, 'Sakin']])}
      </div>

      <div class="flow-opt-item">
        <div class="flow-opt-copy">
          <strong>Varsayılan adım görünümü</strong>
          <small>Sohbet açıldığında adımların özet mi detaylı mı görüneceği</small>
        </div>
        <div class="flow-seg" role="group">
          <button type="button" class="flow-seg-btn${currentActivityView === 'ozet' ? ' is-active' : ''}" data-flow-activity-view="ozet" aria-pressed="${currentActivityView === 'ozet'}">Özet akış</button>
          <button type="button" class="flow-seg-btn${currentActivityView === 'detayli' ? ' is-active' : ''}" data-flow-activity-view="detayli" aria-pressed="${currentActivityView === 'detayli'}">Detaylı akış</button>
        </div>
      </div>

      <div class="flow-opt-item">
        <div class="flow-opt-copy">
          <strong>Adım kartı yoğunluğu</strong>
          <small>Adım grupları ve canlı durum satırlarının dikey aralığı</small>
        </div>
        ${seg('stepDensity', p.stepDensity, [['cozy', 'Rahat'], ['balanced', 'Dengeli'], ['compact', 'Kompakt']])}
      </div>

      <div class="flow-opt-item">
        <div class="flow-opt-copy">
          <strong>Neon çerçeve ışığı</strong>
          <small>Rapor ve çalışan görev kartlarındaki dönen ışık halkası</small>
        </div>
        ${seg('neonOrbit', p.neonOrbit, [['on', 'Açık'], ['subtle', 'Sakin'], ['off', 'Kapalı']])}
      </div>

      <div class="flow-opt-item">
        <div class="flow-opt-copy">
          <strong>Kod farkı önizleme gecikmesi</strong>
          <small>Dosya satırının üzerine gelindiğinde kod farkı penceresinin açılmadan önce bekleme süresi</small>
        </div>
        ${seg('diffHoverDelayMs', p.diffHoverDelayMs, [[0, 'Kapalı'], [600, '0.6 sn'], [1200, '1.2 sn'], [1800, '1.8 sn'], [2500, '2.5 sn']])}
      </div>
    </div>

    <div class="flow-section flow-team-section">
      <div class="flow-section-head">
        <h3>${icon('users-round')}Ekip Modu Özel Akış Ayarları</h3>
        <small>Lider ve paralel çalışan üyeler için bağımsız görünüm ve animasyon denetimi</small>
      </div>
      <div class="flow-opts-grid">
        <div class="flow-opt-item">
          <div class="flow-opt-copy">
            <strong>Ekip modu animasyon tarzı</strong>
            <small>Ekip çalışırken normal sohbetten farklı bir geçiş seçebilirsin</small>
          </div>
          <select class="flow-select" data-flow-select="teamMotion" aria-label="Ekip modu animasyon tarzı">${teamMotionOptions}</select>
        </div>

        <div class="flow-opt-item">
          <div class="flow-opt-copy">
            <strong>Ekip canlı durum düzeni</strong>
            <small>Lider ve aktif üyelerin canlı akışta nasıl dizileceği</small>
          </div>
          ${seg('teamLayout', p.teamLayout, [['separate', 'Ayrı satırlar'], ['leader-focus', 'Lider odaklı']])}
        </div>

        <div class="flow-opt-item">
          <div class="flow-opt-copy">
            <strong>Lider / Üye vurgu tonu</strong>
            <small>Ekip akışında lider ve üye satırları arasındaki görsel ayrım</small>
          </div>
          ${seg('teamRoleAccent', p.teamRoleAccent, [['vivid', 'Belirgin'], ['minimal', 'Sade']])}
        </div>
      </div>
    </div>
  </section>`;
}

/**
 * Ayarlar sayfasındaki Canlı Önizleme kutusunu canlandırır.
 * @param {HTMLElement|null} boxEl
 * @returns {{ stepNow: ()=>void, setMode: (m:'solo'|'team')=>void, setActivityView: (view:'ozet'|'detayli')=>void, dispose: ()=>void }|null}
 */
export function mountAppearancePreview(boxEl) {
  const stage = boxEl?.querySelector('#flowPreviewStage');
  if (!stage) return null;

  let mode = boxEl.dataset.previewMode === 'team' ? 'team' : 'solo';
  let activityView = boxEl.dataset.previewActivityView;
  let idx = 0;
  let timer = 0;

  const buildSoloHtml = (stepIdx) => {
    const cur = PREVIEW_SOLO_STEPS[stepIdx % PREVIEW_SOLO_STEPS.length];
    const prev = PREVIEW_SOLO_STEPS[(stepIdx + PREVIEW_SOLO_STEPS.length - 1) % PREVIEW_SOLO_STEPS.length];
    return `<div class="summary-live-stack is-normal-summary-live" data-flow-scope="solo">
      <div class="il-stream">
        <details class="il-step-group" data-trace-id="pv-prev-${stepIdx}"><summary><span class="il-step-sum">${esc(prev.chip)}</span><span class="il-step-cnt">4 adım</span></summary></details>
      </div>
      <div class="summary-live-row is-normal" data-status="${esc(cur.status)}" data-anim="spin">
        <div class="summary-live-avatar is-normal-mark"><span class="engine-mark" style="--c:#efa680">${icon('asterisk')}</span></div>
        <div class="summary-live-body">
          <div class="summary-live-head"><strong class="summary-live-name">Claude Code</strong><span class="summary-live-clock">21:30</span></div>
          <div class="summary-live-status">
            <span class="status-glyph is-live"><i class="sg-spin"></i></span>
            <span class="summary-live-text">${esc(cur.text)}</span>
            <code class="summary-live-file">${esc(cur.file)}</code>
            <span class="summary-live-dot">·</span>
            <time class="summary-live-elapsed">14 sn</time>
          </div>
        </div>
      </div>
    </div>`;
  };

  const buildTeamHtml = (stepIdx) => {
    const cur = PREVIEW_TEAM_STEPS[stepIdx % PREVIEW_TEAM_STEPS.length];
    return `<div class="summary-live-stack is-team-preview" data-flow-scope="team">
      <div class="summary-live-row is-team-lead" data-agent="pv-lead" data-status="plan" data-anim="spin">
        <div class="summary-live-avatar"><span class="engine-mark" style="--c:#d2f47a">${icon('users-round')}</span></div>
        <div class="summary-live-body">
          <div class="summary-live-head"><strong class="summary-live-name">Ömer</strong><span class="summary-live-sep">·</span><span class="summary-live-role">Takım Lideri</span><span class="summary-live-clock">21:30</span></div>
          <div class="summary-live-status">
            <span class="status-glyph is-live"><i class="sg-spin"></i></span>
            <span class="summary-live-text">${esc(cur.lead)}</span>
            <span class="summary-live-dot">·</span>
            <time class="summary-live-elapsed">38 sn</time>
          </div>
        </div>
      </div>
      <div class="summary-live-row" data-agent="pv-dev" data-status="yazma" data-anim="spin">
        <div class="summary-live-avatar"><span class="engine-mark" style="--c:#99ccaa">${icon('terminal')}</span></div>
        <div class="summary-live-body">
          <div class="summary-live-head"><strong class="summary-live-name">Selin</strong><span class="summary-live-sep">·</span><span class="summary-live-role">Geliştirici</span><span class="summary-live-clock">21:31</span></div>
          <div class="summary-live-status">
            <span class="status-glyph is-live"><i class="sg-spin"></i></span>
            <span class="summary-live-text">${esc(cur.dev)}</span>
            <code class="summary-live-file">${esc(cur.devFile)}</code>
            <span class="summary-live-dot">·</span>
            <time class="summary-live-elapsed">12 sn</time>
          </div>
        </div>
      </div>
      <div class="summary-live-row" data-agent="pv-qa" data-status="test" data-anim="spin">
        <div class="summary-live-avatar"><span class="engine-mark" style="--c:#99b8fa">${icon('shield-check')}</span></div>
        <div class="summary-live-body">
          <div class="summary-live-head"><strong class="summary-live-name">Deniz</strong><span class="summary-live-sep">·</span><span class="summary-live-role">Kalite Uzmanı</span><span class="summary-live-clock">21:31</span></div>
          <div class="summary-live-status">
            <span class="status-glyph is-live"><i class="sg-spin"></i></span>
            <span class="summary-live-text">${esc(cur.qa)}</span>
            <span class="summary-live-dot">·</span>
            <time class="summary-live-elapsed">6 sn</time>
          </div>
        </div>
      </div>
    </div>`;
  };

  const paint = (reset = false) => {
    if (!stage.isConnected) { dispose(); return }
    if (reset) stage.innerHTML = '';
    if (activityView === 'detayli') {
      const cur = PREVIEW_SOLO_STEPS[idx % PREVIEW_SOLO_STEPS.length];
      const team = PREVIEW_TEAM_STEPS[idx % PREVIEW_TEAM_STEPS.length];
      const steps = mode === 'team' ? [['Lider', team.lead, ''], ['Geliştirici', team.dev, team.devFile], ['Kontrol', team.qa, '']] : [['', cur.text, cur.file]];
      patchStepsContainer(stage, `<div class="il-stream">${steps.map(([role, content, file], index) => `<details class="il-step-group is-live" data-trace-id="preview-detailed-${index}" open><summary><span class="il-step-sum">${role ? `${esc(role)} · ` : ''}${esc(content)}</span>${mode === 'solo' ? `<span class="il-step-cnt">${esc(cur.chip)}</span>` : ''}</summary>${file ? `<div class="il-step-body"><code>${esc(file)}</code></div>` : ''}</details>`).join('')}</div>`, { isTeam: mode === 'team' });
      return;
    }
    const html = mode === 'team' ? buildTeamHtml(idx) : buildSoloHtml(idx);
    patchSummaryLiveContainer(stage, html, { isTeam: mode === 'team', coalesce: false });
  };

  const stepNow = () => {
    idx++;
    paint(false);
  };

  const setMode = (nextMode) => {
    mode = nextMode === 'team' ? 'team' : 'solo';
    boxEl.dataset.previewMode = mode;
    boxEl.querySelectorAll('[data-flow-preview-mode]').forEach(b => {
      const on = b.dataset.flowPreviewMode === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    idx = 0;
    paint(true);
  };

  const setActivityView = view => {
    activityView = view;
    paint(true);
  };

  const dispose = () => {
    if (timer) { clearInterval(timer); timer = 0; }
  };

  paint(true);
  timer = setInterval(() => {
    if (!stage.isConnected) { dispose(); return }
    stepNow();
  }, 2100);

  return { stepNow, setMode, setActivityView, dispose };
}

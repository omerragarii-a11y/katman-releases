// Katman Akıllı Asistan 3B Sanal El İmleci ("Yaptıklarını İzle" — Normal & Detaylı mod).
// Tüm 16 sayfadaki menülere, sekmelere, kartlara, butonlara ve açılan pencerelerdeki (modal)
// gerçek form alanlarına tam isabetli kaydırma, tıklama ve canlı harf harf yazma uygular.
import { esc } from './shared.js';
import { isVisibleElement, describeFieldLabel } from './assistant-ui-inspector.js';

let handAbortGen = 0;
const handWaitCancelers = new Set();

function cancelPendingHandWaits() {
  handAbortGen++;
  for (const fn of handWaitCancelers) {
    try { fn(); } catch { }
  }
  handWaitCancelers.clear();
}

const wait = (ms, gen = handAbortGen) => new Promise(resolve => {
  if (gen !== handAbortGen) return resolve();
  const done = () => {
    clearTimeout(t);
    handWaitCancelers.delete(done);
    resolve();
  };
  const t = setTimeout(done, ms);
  handWaitCancelers.add(done);
});
const nextPaint = () => new Promise(resolve => requestAnimationFrame(resolve));

export const WATCH_SPEED_PRESETS = {
  very_slow: { label: 'Çok Yavaş', moveMs: 960, settleMs: 360, clickMs: 360, pageSettleMs: 540, modalSettleMs: 380, typeStepMs: 54, afterStepMs: 520 },
  medium:    { label: 'Orta',      moveMs: 680, settleMs: 250, clickMs: 280, pageSettleMs: 360, modalSettleMs: 260, typeStepMs: 36, afterStepMs: 360 },
  fast:      { label: 'Hızlı',     moveMs: 440, settleMs: 160, clickMs: 200, pageSettleMs: 220, modalSettleMs: 160, typeStepMs: 22, afterStepMs: 220 }
};

function speedOf(key, mode = 'detailed') {
  const preset = WATCH_SPEED_PRESETS[key] || WATCH_SPEED_PRESETS.medium;
  if (mode === 'detailed') return preset;
  // Normal mod: detaylıya göre daha seri ama elin hareketi ve tıklaması her zaman net görünür
  return {
    ...preset,
    moveMs: Math.max(320, Math.round(preset.moveMs * 0.65)),
    settleMs: Math.max(120, Math.round(preset.settleMs * 0.65)),
    clickMs: Math.max(190, Math.round(preset.clickMs * 0.82)),
    pageSettleMs: Math.max(150, Math.round(preset.pageSettleMs * 0.52)),
    modalSettleMs: Math.max(120, Math.round(preset.modalSettleMs * 0.55)),
    afterStepMs: Math.max(180, Math.round(preset.afterStepMs * 0.65))
  };
}

function normTr(v) {
  return String(v || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
}

function scoreTextMatch(haystack, query) {
  const h = normTr(haystack);
  const q = normTr(query);
  if (!h || !q) return 0;
  if (h === q) return 100;
  if (h.startsWith(q)) return 85;
  if (h.includes(q)) return 70;
  if (q.length >= 4 && q.includes(h) && h.length >= 3) return 55;
  const qTokens = q.split(/[^a-zçğıöşü0-9]+/iu).filter(t => t.length >= 2);
  if (!qTokens.length) return 0;
  let hits = 0;
  for (const t of qTokens) if (h.includes(t)) hits++;
  if (!hits) return 0;
  return Math.round((hits / qTokens.length) * 50);
}

const HAND_SVG = `<svg viewBox="0 0 48 48" class="ah-hand-svg" aria-hidden="true">
  <defs>
    <radialGradient id="ah-g1" cx="34%" cy="22%" r="76%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="36%" stop-color="#ecfccb"/>
      <stop offset="72%" stop-color="#bef264"/>
      <stop offset="100%" stop-color="#22c55e"/>
    </radialGradient>
    <linearGradient id="ah-cuff" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <path d="M18 5.5 C18 2.8 23.2 2.8 23.2 5.5 L23.2 19.6 L26.2 18.2 C28.4 17.2 31 18.8 31 21 L31 22.1 L33.5 21 C35.6 20.2 38.2 21.8 38.2 24.2 L38.2 31.2 C38.2 38.8 32.2 44.2 24.2 44.2 C17.6 44.2 13.4 39.8 11.4 33.4 L8.4 25.8 C7.3 23.1 9.5 20.4 12.1 21.5 L16 23.4 L16 5.5 Z"
    fill="url(#ah-g1)" stroke="#09110b" stroke-width="2.1" stroke-linejoin="round"/>
  <path d="M19.8 7.5 L19.8 18.5" stroke="rgba(255,255,255,0.9)" stroke-width="1.9" stroke-linecap="round"/>
  <path d="M27.4 21.5 L27.4 27.5 M33.2 23.6 L33.2 28.8" stroke="rgba(15,23,42,0.28)" stroke-width="1.2" stroke-linecap="round"/>
  <rect x="17.5" y="40.2" width="13.4" height="4.4" rx="2.2" fill="url(#ah-cuff)" stroke="#d2f47a" stroke-width="1.1"/>
</svg>`;

const handPos = { x: 0, y: 0, initialized: false };

function ensureHandEl() {
  let el = document.getElementById('assistantGhostHand');
  if (!el) {
    el = document.createElement('div');
    el.id = 'assistantGhostHand';
    el.className = 'asst-ghost-hand';
    el.setAttribute('popover', 'manual');
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="ah-pointer"><span class="ah-tip-dot"></span>${HAND_SVG}<span class="ah-ripple"></span><span class="ah-ripple-2"></span></div><div class="ah-tag" hidden></div>`;
    document.body.appendChild(el);
  }
  return el;
}

async function bringHandToFront(el) {
  if (!el) return;
  const modal = document.querySelector('#modal[open]');
  const isOpen = el.matches?.(':popover-open');
  if (isOpen && modal === el.visibleOverModal) return;
  const prevTransition = el.style.transition;
  el.style.transition = 'none';
  if (isOpen) {
    try { el.hidePopover(); } catch { }
  }
  try { el.showPopover?.(); } catch { }
  el.visibleOverModal = modal;
  if (handPos.initialized) {
    el.style.transform = `translate3d(${Math.round(handPos.x)}px, ${Math.round(handPos.y)}px, 0)`;
  }
  el.getBoundingClientRect();
  await nextPaint();
  el.style.transition = prevTransition;
}

async function spawnHandAtStart(el) {
  if (!el) return;
  if (el.classList.contains('is-visible') && el.matches?.(':popover-open') && handPos.initialized) {
    await bringHandToFront(el);
    return;
  }
  const fab = centerOf('#smartAssistantWidget [data-asst-fab]');
  const sx = fab ? fab.x : Math.max(40, window.innerWidth - 72);
  const sy = fab ? fab.y : Math.max(40, window.innerHeight - 72);
  handPos.x = sx;
  handPos.y = sy;
  handPos.initialized = true;
  el.style.transition = 'none';
  try {
    if (!el.matches?.(':popover-open')) el.showPopover?.();
  } catch { }
  el.visibleOverModal = document.querySelector('#modal[open]');
  el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0)`;
  el.classList.add('is-visible');
  el.getBoundingClientRect();
  await nextPaint();
  el.style.transition = '';
  await nextPaint();
}

function centerOf(sel) {
  if (!sel) return null;
  const node = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!node || !isVisibleElement(node)) return null;
  const r = node.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  return {
    x: Math.max(8, Math.min(window.innerWidth - 8, Math.round(r.left + r.width / 2))),
    y: Math.max(8, Math.min(window.innerHeight - 8, Math.round(r.top + r.height / 2))),
    el: node
  };
}

async function scrollAndCenter(node) {
  if (!node) return null;
  if (!isVisibleElement(node)) return null;
  const r0 = node.getBoundingClientRect();
  const outOfView = r0.top < 8 || r0.bottom > window.innerHeight - 8 || r0.left < 8 || r0.right > window.innerWidth - 8;
  if (outOfView && typeof node.scrollIntoView === 'function') {
    node.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    await nextPaint();
  }
  return centerOf(node);
}

async function waitForElement(finder, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const hit = finder();
    if (hit && isVisibleElement(hit)) return hit;
    await wait(65);
  }
  const last = finder();
  return last && isVisibleElement(last) ? last : null;
}

function bestMatchingNode(nodes, query, textOf) {
  if (!nodes?.length) return null;
  const visible = [...nodes].filter(isVisibleElement);
  if (!visible.length) return null;
  const q = normTr(query);
  if (!q) return visible[0];
  let best = null, bestScore = 0;
  for (const n of visible) {
    const sc = scoreTextMatch(textOf(n), q);
    if (sc > bestScore) { bestScore = sc; best = n; }
  }
  return bestScore > 0 ? best : null;
}

export function findClickableControl({ label = '', action = '', id = '', cardQuery = '' } = {}) {
  const modalEl = document.getElementById('modal');
  const roots = [];
  if (modalEl?.open) roots.push(modalEl);
  const mainEl = document.getElementById('main');
  const termEl = document.getElementById('terminalPage');
  const navEl = document.getElementById('mainNav');
  const topEl = document.querySelector('.topbar');
  if (mainEl && !mainEl.hidden) roots.push(mainEl);
  if (termEl && !termEl.hidden) roots.push(termEl);
  if (navEl) roots.push(navEl);
  if (topEl) roots.push(topEl);

  const actAttrSelectors = a => {
    const escA = CSS.escape(a);
    return [
      `[data-action="${escA}"]`,
      `[data-tools="${escA}"]`,
      `[data-tools-tab="${escA}"]`,
      `[data-todo="${escA}"]`,
      `[data-sc-act="${escA}"]`,
      `[data-mem="${escA}"]`,
      `[data-asst="${escA}"]`,
      `[data-op-filter="${escA}"]`,
      `[data-vsc-act="${escA}"]`,
      `[data-ast-tab="${escA}"]`,
      `[data-role-card="${escA}"]`,
      `[data-eng-card="${escA}"]`,
      `[data-perm-mode="${escA}"]`,
      `[data-new-sub="${escA}"]`,
      `[data-page="${escA}"]`
    ].join(', ');
  };

  for (const root of roots) {
    let scopeRoot = root;
    if (cardQuery) {
      const cards = root.querySelectorAll('.operation-card, .taskcard, .agent-showcase-card, .engine-card, .tool-card, .record, .todo-row, .panel.card, .mem-row, .notebook-page-row, .session-row');
      const cardHit = bestMatchingNode(cards, cardQuery, c => `${c.querySelector('h2, h3, .taskcard-title, .todo-row-title, .session-title-clip')?.textContent || ''} ${c.dataset?.opSearch || ''} ${c.textContent || ''}`);
      if (cardHit) scopeRoot = cardHit;
    }

    if (action) {
      const candidates = [...scopeRoot.querySelectorAll(actAttrSelectors(action))].filter(el => isVisibleElement(el) && !el.disabled);
      if (id) {
        const byId = candidates.find(el => el.dataset?.id === id || el.dataset?.opId === id || el.dataset?.session === id);
        if (byId) return byId;
      }
      if (label && candidates.length > 1) {
        const byLbl = bestMatchingNode(candidates, label, n => `${n.textContent || ''} ${n.getAttribute('title') || ''} ${n.getAttribute('aria-label') || ''}`);
        if (byLbl) return byLbl;
      }
      if (candidates[0]) return candidates[0];
    }

    if (label) {
      const clickables = [...scopeRoot.querySelectorAll('button, [role="button"], [role="tab"], summary, a, label.ast-engine-card, label.handoff-mode-card')].filter(el => isVisibleElement(el) && !el.disabled && !el.closest('#assistantRoot'));
      const hit = bestMatchingNode(clickables, label, n => `${n.textContent || ''} ${n.getAttribute('title') || ''} ${n.getAttribute('aria-label') || ''}`);
      if (hit) return hit;
    }
  }
  return null;
}

const FIELD_ALIAS_MAP = {
  name: ['name', 'ad', 'adı', 'adi', 'isim', 'ismi', 'ajan adı', 'proje adı', 'takım adı', 'oturum adı'],
  title: ['title', 'başlık', 'baslik', 'name', 'ad', 'görev adı'],
  description: ['description', 'açıklama', 'aciklama', 'detay', 'metin', 'içerik', 'icerik', 'body', 'görev', 'not', 'profil notu'],
  body: ['body', 'içerik', 'icerik', 'not', 'metin', 'description'],
  folder: ['folder', 'klasör', 'klasor', 'dizin', 'yol'],
  floor: ['floor', 'kat', 'ofis katı'],
  status: ['status', 'durum', 'sütun', 'sutun'],
  role: ['role', 'rol', 'uzmanlık'],
  engine: ['engine', 'motor', 'sağlayıcı']
};

export function findFormField(root, query) {
  const scope = root || (document.getElementById('modal')?.open ? document.getElementById('modal') : document.getElementById('main'));
  if (!scope) return null;
  const inputs = [...scope.querySelectorAll('input:not([type="hidden"]), textarea, select')].filter(el => isVisibleElement(el) && !el.disabled && !el.closest('#assistantRoot'));
  if (!inputs.length) return null;
  const q = normTr(query);
  if (!q) return inputs[0];

  const aliases = [q];
  for (const [canon, list] of Object.entries(FIELD_ALIAS_MAP)) {
    if (q === canon || list.some(al => q === al || q.includes(al))) {
      aliases.push(canon, ...list);
    }
  }

  let best = null, bestScore = 0;
  for (const inp of inputs) {
    const nameN = normTr(inp.name);
    const idN = normTr(inp.id);
    const lblN = normTr(describeFieldLabel(inp));
    const phN = normTr(inp.getAttribute('placeholder'));
    let sc = 0;
    for (const al of aliases) {
      if (nameN && nameN === al) sc = Math.max(sc, 120);
      if (idN && idN === al) sc = Math.max(sc, 110);
      sc = Math.max(sc, scoreTextMatch(lblN, al), scoreTextMatch(phN, al), scoreTextMatch(nameN, al));
    }
    if (sc > bestScore) { bestScore = sc; best = inp; }
  }
  return bestScore > 0 ? best : null;
}

function setNativeInputValue(el, value) {
  const strVal = String(value ?? '');
  const proto = el.tagName === 'TEXTAREA'
    ? window.HTMLTextAreaElement?.prototype
    : el.tagName === 'SELECT'
      ? window.HTMLSelectElement?.prototype
      : window.HTMLInputElement?.prototype;
  const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
  if (setter) setter.call(el, strVal);
  else el.value = strVal;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function moveHand(el, x, y, label = '', sp = WATCH_SPEED_PRESETS.medium) {
  if (!el) return;
  await spawnHandAtStart(el);
  await bringHandToFront(el);
  const rx = Math.round(x), ry = Math.round(y);
  const dist = Math.hypot(rx - handPos.x, ry - handPos.y);
  // Mesafeye orantılı doğal kayma süresi (çok kısa hareketlerde bile net izlenebilir)
  const effMoveMs = dist < 12 ? Math.min(180, sp.moveMs) : Math.max(Math.round(sp.moveMs * 0.72), Math.min(Math.round(sp.moveMs * 1.25), Math.round(sp.moveMs * (0.65 + dist / 900))));
  el.style.setProperty('--ah-move-ms', effMoveMs + 'ms');
  el.classList.add('is-visible');
  el.classList.toggle('is-leftward', rx > window.innerWidth - 340 && rx > 340);
  el.classList.toggle('is-upward', ry > window.innerHeight - 90);
  handPos.x = rx;
  handPos.y = ry;
  handPos.initialized = true;
  el.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
  const tag = el.querySelector('.ah-tag');
  if (tag) {
    if (label) { tag.hidden = false; tag.innerHTML = esc(label); }
    else tag.hidden = true;
  }
  await wait(effMoveMs + sp.settleMs);
}

async function clickRipple(el, targetEl = null, sp = WATCH_SPEED_PRESETS.medium, extraGlowEl = null) {
  if (!el) return;
  el.classList.remove('is-clicking');
  el.getBoundingClientRect();
  el.classList.add('is-clicking');
  targetEl?.classList?.add('ah-target-glow');
  extraGlowEl?.classList?.add('ah-target-glow');
  await wait(sp.clickMs);
  el.classList.remove('is-clicking');
  setTimeout(() => {
    targetEl?.classList?.remove('ah-target-glow');
    extraGlowEl?.classList?.remove('ah-target-glow');
  }, Math.max(680, sp.moveMs));
}

async function clickRealControl(handEl, targetEl, label, sp, { extraGlowEl = null, actuallyClick = true, reselect = null } = {}) {
  const gen = handAbortGen;
  let node = targetEl;
  if ((!node || !node.isConnected || !isVisibleElement(node)) && typeof reselect === 'function') node = reselect();
  if (!node || !node.isConnected || node.disabled || !isVisibleElement(node)) return false;
  const pt = await scrollAndCenter(node);
  if (!pt || gen !== handAbortGen) return false;
  if (handEl) {
    await moveHand(handEl, pt.x, pt.y, label || '', sp);
  }
  if (gen !== handAbortGen) return false;
  let liveEl = pt.el;
  if ((!liveEl || !liveEl.isConnected || !isVisibleElement(liveEl)) && typeof reselect === 'function') {
    const fresh = reselect();
    if (fresh && fresh.isConnected && !fresh.disabled && isVisibleElement(fresh)) liveEl = fresh;
  }
  if (!liveEl || !liveEl.isConnected || liveEl.disabled || !isVisibleElement(liveEl)) return false;
  const ripple = clickRipple(handEl, liveEl, sp, extraGlowEl && extraGlowEl !== liveEl ? extraGlowEl : null);
  if (actuallyClick) {
    if (liveEl.tagName === 'SUMMARY' && liveEl.parentElement?.tagName === 'DETAILS') {
      liveEl.parentElement.open = true;
    } else {
      liveEl.click();
    }
    await nextPaint();
    if (gen !== handAbortGen) return false;
    if (handEl) await bringHandToFront(handEl);
  }
  await ripple;
  return gen === handAbortGen;
}

async function submitDialog(handEl, button, label, sp) {
  const form = button?.form;
  const dialog = form?.closest('dialog');
  if (!dialog?.open) return { ok: false, error: 'Kaydedilecek form bulunamadı.' };
  const errorText = () => form.querySelector('.form-error')?.textContent?.trim() || '';
  if (!form.checkValidity()) return { ok: false, error: 'Formdaki gerekli alanlar doldurulamadı.' };
  if (!await clickRealControl(handEl, button, label, sp)) return { ok: false, error: 'Kaydet düğmesi kullanılamadı.' };
  const deadline = Date.now() + 8000;
  while (dialog.open && dialog.contains(form) && !errorText() && Date.now() < deadline) await wait(50);
  if (errorText()) return { ok: false, error: errorText() };
  if (dialog.open && dialog.contains(form)) return { ok: false, error: 'Kaydetme işlemi henüz doğrulanamadı.' };
  if (handEl) await bringHandToFront(handEl);
  return { ok: true };
}

async function typeIntoRealInput(handEl, inputEl, text, { detailed = true, sp = WATCH_SPEED_PRESETS.medium, onPhase = null } = {}) {
  if (!inputEl?.isConnected || inputEl.disabled) return false;
  const label = describeFieldLabel(inputEl) || inputEl.name || 'Alan';
  const pt = await scrollAndCenter(inputEl);
  if (handEl && pt) {
    onPhase?.(`${label} alanına yazılıyor`);
    await moveHand(handEl, pt.x, pt.y, `${label}`, sp);
    await clickRipple(handEl, pt.el, sp);
  }
  if (!inputEl.isConnected) return false;
  inputEl.focus?.();

  if (inputEl.tagName === 'SELECT') {
    const q = normTr(text);
    const opts = [...inputEl.options];
    const hit = opts.find(o => normTr(o.value) === q || normTr(o.textContent) === q)
      || opts.find(o => normTr(o.textContent).includes(q) || q.includes(normTr(o.textContent)));
    if (hit) setNativeInputValue(inputEl, hit.value);
    await wait(handEl ? sp.afterStepMs : 40);
    return Boolean(hit);
  }

  if (inputEl.type === 'checkbox' || inputEl.type === 'radio') {
    const want = /^(true|1|evet|açık|acik|on|yes)$/i.test(String(text));
    if (inputEl.type === 'radio' || Boolean(inputEl.checked) !== want) inputEl.click();
    await wait(handEl ? sp.afterStepMs : 40);
    return true;
  }

  const full = String(text ?? '');
  if (!detailed || !handEl) {
    setNativeInputValue(inputEl, full);
    await wait(handEl ? Math.min(220, sp.afterStepMs) : 30);
    return true;
  }

  // Detaylı mod: gerçek input içine harf harf görünür yazım!
  const tag = handEl.querySelector('.ah-tag');
  if (inputEl.value) {
    inputEl.select?.();
    await wait(Math.min(180, sp.settleMs));
    setNativeInputValue(inputEl, '');
  }
  const chunk = Math.max(1, Math.ceil(full.length / 32));
  for (let i = chunk; i <= full.length; i += chunk) {
    if (!inputEl.isConnected) return false;
    const cur = full.slice(0, i);
    setNativeInputValue(inputEl, cur);
    if (tag) {
      tag.hidden = false;
      tag.innerHTML = `<b>${esc(label)}:</b> <span>${esc(cur.slice(-46))}</span><i class="ah-caret"></i>`;
    }
    await wait(sp.typeStepMs);
  }
  setNativeInputValue(inputEl, full);
  if (tag) {
    tag.hidden = false;
    tag.innerHTML = `<b>${esc(label)}:</b> <span>${esc(full.slice(0, 48))}</span>`;
  }
  await wait(sp.afterStepMs);
  return true;
}

async function typePreview(el, prefix, text, sp = WATCH_SPEED_PRESETS.medium) {
  const tag = el.querySelector('.ah-tag');
  if (!tag) return;
  const full = String(text || '').slice(0, 84);
  tag.hidden = false;
  const step = Math.max(2, Math.ceil(full.length / 20));
  for (let i = step; i <= full.length; i += step) {
    tag.innerHTML = `<b>${esc(prefix)}</b> <span>${esc(full.slice(0, i))}</span><i class="ah-caret"></i>`;
    await wait(sp.typeStepMs);
  }
  tag.innerHTML = `<b>${esc(prefix)}</b> <span>${esc(full)}</span>`;
  await wait(sp.afterStepMs);
}

const PAGE_LABELS = {
  office: 'Ofis',
  agents: 'Takımlar ve Ajanlar',
  chat: 'Sohbetler',
  assistant: 'Akıllı Asistan',
  tasks: 'Görev Panosu',
  todo: 'To-Do List',
  reports: 'Raporlar',
  decisions: 'Kararlar',
  files: 'Dosyalar',
  git: 'Kaynak Kontrolü',
  terminal: 'Terminal',
  operations: 'İşlemler',
  motors: 'Araçlar',
  about: 'Hakkında',
  projects: 'Çalışma Alanı'
};

const PAGE_ALIAS_MAP = {
  office: 'office', ofis: 'office', '3d ofis': 'office', '3b ofis': 'office', stüdyo: 'office',
  agents: 'agents', teams: 'agents', ajanlar: 'agents', takımlar: 'agents', 'takımlar ve ajanlar': 'agents', 'ajanlar ve takımlar': 'agents', roller: 'agents', ekip: 'agents', ekipler: 'agents',
  chat: 'chat', chats: 'chat', sohbet: 'chat', sohbetler: 'chat', konuşmalar: 'chat',
  assistant: 'assistant', asistan: 'assistant', 'akıllı asistan': 'assistant',
  tasks: 'tasks', task: 'tasks', board: 'tasks', kanban: 'tasks', pano: 'tasks', 'görev panosu': 'tasks', 'görev paneli': 'tasks', 'görevler': 'tasks', 'görev tahtası': 'tasks',
  todo: 'todo', todos: 'todo', 'to-do': 'todo', 'to-do list': 'todo', 'to do': 'todo', 'to do list': 'todo', yapılacaklar: 'todo', 'yapılacaklar listesi': 'todo',
  reports: 'reports', report: 'reports', rapor: 'reports', raporlar: 'reports',
  decisions: 'decisions', decision: 'decisions', karar: 'decisions', kararlar: 'decisions',
  files: 'files', file: 'files', dosya: 'files', dosyalar: 'files',
  git: 'git', 'source control': 'git', 'kaynak kontrolü': 'git', 'kaynak kontrol': 'git',
  terminal: 'terminal', terminals: 'terminal', terminaller: 'terminal', konsol: 'terminal',
  operations: 'operations', operation: 'operations', ops: 'operations', işlem: 'operations', işlemler: 'operations',
  motors: 'motors', tools: 'motors', engines: 'motors', araçlar: 'motors', motorlar: 'motors',
  about: 'about', hakkında: 'about',
  projects: 'projects', project: 'projects', workspace: 'projects', proje: 'projects', projeler: 'projects', 'çalışma alanı': 'projects', 'projeleri yönet': 'projects'
};

export function normalizePageKey(raw = '') {
  const n = normTr(raw)
    .replace(/\b(?:sayfası(?:nı|na)?|sekmesi(?:ni|ne)?|bölümü(?:nü|ne)?|alanı(?:nı|na)?|ekranı(?:nı|na)?|menüsü(?:nü|ne)?)\b/giu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!n) return '';
  if (PAGE_ALIAS_MAP[n]) return PAGE_ALIAS_MAP[n];
  for (const [alias, canon] of Object.entries(PAGE_ALIAS_MAP)) {
    if (alias.length >= 4 && (n === alias || n.includes(alias))) return canon;
  }
  return PAGE_LABELS[n] ? n : '';
}

// Katman'ın tüm 16 bölümü için [hedefSayfa, solMenüSeçici, altAdımEtiketi]
const ACTION_PAGE_MAP = {
  board_task:            ['tasks',      '[data-page="tasks"]',      'Yeni görev kartı ekleniyor'],
  todos_to_board:        ['tasks',      '[data-page="tasks"]',      'To-Do görevleri Yapılacak kartına taşınıyor'],
  move_task:             ['tasks',      '[data-page="tasks"]',      'Kart sütunu güncelleniyor'],
  update_task:           ['tasks',      '[data-page="tasks"]',      'Kart düzenleniyor'],
  delete_task:           ['tasks',      '[data-page="tasks"]',      'Kart siliniyor'],
  send_task_to_chat:     ['tasks',      '[data-page="tasks"]',      'Kart sohbete gönderiliyor'],
  create_agent:          ['agents',     '[data-page="agents"]',     'Yeni ajan oluşturuluyor'],
  update_agent:          ['agents',     '[data-page="agents"]',     'Ajan güncelleniyor'],
  delete_agent:          ['agents',     '[data-page="agents"]',     'Ajan siliniyor'],
  create_team:           ['agents',     '[data-page="agents"]',     'Yeni takım kuruluyor'],
  update_team:           ['agents',     '[data-page="agents"]',     'Takım güncelleniyor'],
  delete_team:           ['agents',     '[data-page="agents"]',     'Takım siliniyor'],
  create_normal_chat:    ['chat',       '[data-page="chat"]',       'Yeni Normal CLI sohbeti açılıyor'],
  rename_session:        ['chat',       '[data-page="chat"]',       'Sohbet yeniden adlandırılıyor'],
  send_chat:             ['chat',       '[data-page="chat"]',       'Sohbete mesaj gönderiliyor'],
  office_control:        ['office',     '[data-page="office"]',     'Ofis görünümü ayarlanıyor'],
  run_terminal:          ['terminal',   '[data-page="terminal"]',   'Terminal komutu hazırlanıyor'],
  read_terminal_output:  ['terminal',   '[data-page="terminal"]',   'Terminal çıktısı okunuyor'],
  git_action:            ['git',        '[data-page="git"]',        'Kaynak kontrolü işleniyor'],
  open_file:             ['files',      '[data-page="files"]',      'Dosya açılıyor'],
  run_operation:         ['operations', '[data-page="operations"]', 'İşlem satırı seçiliyor'],
  read_operation_output: ['operations', '[data-page="operations"]', 'İşlem çıktısı okunuyor'],
  approve_decision:      ['decisions',  '[data-page="decisions"]',  'Karar onaylanıyor'],
  answer_decision:       ['decisions',  '[data-page="decisions"]',  'Karar yanıtlanıyor'],
  refresh_quotas:        ['motors',     '[data-page="motors"]',     'Motor kotaları yenileniyor'],
  replay_splash:         ['about',      '[data-page="about"]',      'Açılış animasyonu başlatılıyor'],
  add_note:              ['',           '[data-action="notebook"]', 'Not defterine ekleniyor'],
  delete_note:           ['',           '[data-action="notebook"]', 'Not siliniyor'],
  open_notebook:         ['',           '[data-action="notebook"]', 'Not defteri açılıyor'],
  add_memory:            ['',           '[data-action="memory"]',   'Proje hafızasına kaydediliyor'],
  open_memory:           ['',           '[data-action="memory"]',   'Proje hafızası açılıyor'],
  checklist_only:        ['todo',       '[data-page="todo"]',       'To-Do List’e ekleniyor'],
  complete_todo:         ['todo',       '[data-page="todo"]',       'To-Do maddesi tamamlanıyor'],
  delete_todo:           ['todo',       '[data-page="todo"]',       'To-Do maddesi siliniyor'],
  clear_completed_todos: ['todo',       '[data-page="todo"]',       'Bitenler temizleniyor'],
  switch_project:        ['projects',   '[data-action="project"]',  'Proje değiştiriliyor'],
  add_project:           ['projects',   '[data-action="project"]',  'Proje ekle penceresi açılıyor'],
  remove_project:        ['projects',   '[data-action="project"]',  'Proje çalışma alanından kaldırılıyor'],
  click_ui:              ['',           '',                         'Arayüz butonuna tıklanıyor'],
  fill_ui:               ['',           '',                         'Form alanları dolduruluyor'],
  close_modal:           ['',           '',                         'Açık pencere kapatılıyor'],
  navigate:              ['',           '',                         'Sayfaya geçiliyor'],
  ext_open_website:      ['',           '',                         'Web sitesi tarayıcıda açılıyor'],
  ext_web_search:        ['',           '',                         'Google araması açılıyor'],
  ext_youtube:           ['',           '',                         'YouTube’da açılıyor'],
  ext_open_app:          ['',           '',                         'Uygulama başlatılıyor'],
  ext_desktop_folder:    ['',           '',                         'Masaüstünde klasör oluşturuluyor'],
  ext_create_doc:        ['',           '',                         'Belge yazılıyor ve açılıyor'],
  ext_lock_screen:       ['',           '',                         'Ekran kilitleniyor'],
  ext_clock:             ['',           '',                         'Saat okunuyor']
};

function navSelectorForPage(targetPage, fallbackSel = '') {
  if (targetPage === 'projects') return '[data-action="project"]';
  if (targetPage) return `[data-page="${CSS.escape(targetPage)}"]`;
  return fallbackSel || '';
}

function pageReadyElement(expectedPage) {
  const main = document.getElementById('main');
  if (expectedPage === 'terminal') {
    const tp = document.getElementById('terminalPage');
    return tp && !tp.hidden ? (tp.querySelector('#twLaunchBtn, .tw-pane') || tp) : null;
  }
  if (!main || main.hidden) return null;
  if (main.dataset.renderedPage && main.dataset.renderedPage !== expectedPage) return null;
  let hit = null;
  if (expectedPage === 'tasks') hit = main.querySelector('.board-bar, .lane, .lanegrid');
  else if (expectedPage === 'agents') hit = main.querySelector('[data-action="peopleTab"], [data-action="teamsTab"], [data-action="agent"]');
  else if (expectedPage === 'chat') hit = main.querySelector('#chatDirectory, #chatInput, .normal-start-card');
  else if (expectedPage === 'operations') hit = main.querySelector('#opsGrid, .operation-card, [data-action="opAdd"]');
  else if (expectedPage === 'todo') hit = main.querySelector('[data-todo="openManualModal"], .todo-page');
  else if (expectedPage === 'projects') hit = main.querySelector('[data-action="projectEdit"], .grid-cards, .page-bar');
  else if (expectedPage === 'office') hit = main.querySelector('#officeCanvas, [data-action="iso"], .office');
  else if (expectedPage === 'files') hit = main.querySelector('#fileStructure, .vsc-workspace');
  else if (expectedPage === 'git') hit = main.querySelector('#gitBox, [data-action="gitRefresh"]');
  else if (expectedPage === 'motors') hit = main.querySelector('.engine-card, .page-bar, h1, h2');
  else if (expectedPage === 'about') hit = main.querySelector('[data-action="replaySplash"], .ab-replay-btn, .about-page');
  else if (expectedPage === 'assistant') hit = main.querySelector('[data-asst-page]');
  if (hit && isVisibleElement(hit)) return hit;
  if (main.dataset.renderedPage === expectedPage && main.childElementCount > 0) return main;
  return hit || (main.dataset.renderedPage === expectedPage ? main : null);
}

async function navigateVisibly(handEl, targetPage, navSel, { goPage, getCurrentPage, sp, onPhase, forceNav = false } = {}) {
  const normalizedTarget = normalizePageKey(targetPage) || String(targetPage || '').trim();
  if (!normalizedTarget) return true;
  const expectedPage = normalizedTarget === 'teams' ? 'agents' : normalizedTarget;
  const resolvedNavSel = navSel || navSelectorForPage(expectedPage);
  const curPage = getCurrentPage?.() || '';
  const needNav = curPage !== expectedPage || forceNav;
  const navNode = resolvedNavSel ? document.querySelector(resolvedNavSel) : null;
  const pageTitle = PAGE_LABELS[expectedPage] || navNode?.textContent?.trim() || 'Sayfa';
  if (needNav) {
    onPhase?.(`${pageTitle} sayfasına gidiliyor`);
    const navVisible = Boolean(navNode && isVisibleElement(navNode));
    const isDirectRouteBtn = navVisible && (navNode.dataset?.page === expectedPage || (expectedPage === 'projects' && navNode.dataset?.action === 'project'));
    if (handEl && isDirectRouteBtn) {
      await clickRealControl(handEl, navNode, `${pageTitle} açılıyor`, sp, {
        reselect: () => (resolvedNavSel ? document.querySelector(resolvedNavSel) : null)
      });
    } else {
      if (handEl && navVisible) {
        await clickRealControl(handEl, navNode, `${pageTitle} açılıyor`, sp, {
          actuallyClick: false,
          reselect: () => (resolvedNavSel ? document.querySelector(resolvedNavSel) : null)
        });
      } else if (handEl) {
        const crumbPt = centerOf('.topbar .crumb') || centerOf('[data-action="panel"]');
        if (crumbPt) {
          await moveHand(handEl, crumbPt.x, crumbPt.y, `${pageTitle} açılıyor`, sp);
          await clickRipple(handEl, crumbPt.el, sp);
        }
      }
      await goPage?.(expectedPage);
      await nextPaint();
    }
    if (getCurrentPage && getCurrentPage() !== expectedPage) {
      await goPage?.(expectedPage);
      await nextPaint();
    }
  }
  const ready = await waitForElement(() => {
    if (getCurrentPage && getCurrentPage() !== expectedPage) return null;
    return pageReadyElement(expectedPage);
  }, 2400);
  if (ready && needNav) {
    await nextPaint();
    // Sayfa açıldıktan sonra kullanıcının gözünün yeni sayfayı netçe görmesi için kısa yerleşme süresi
    await wait(sp.pageSettleMs || 260);
    onPhase?.(`${pageTitle} açıldı`);
  }
  return Boolean(ready) || (Boolean(getCurrentPage) && getCurrentPage() === expectedPage);
}

export async function performUiFill(params = {}, { handEl = null, goPage, getCurrentPage, detailed = true, speed = 'medium', onPhase = null } = {}) {
  const sp = speedOf(speed, detailed ? 'detailed' : 'normal');
  const page = String(params.page || '').trim();
  if (page) {
    if (!await navigateVisibly(handEl, page, navSelectorForPage(page), { goPage, getCurrentPage, sp, onPhase })) {
      return { ok: false, filledCount: 0, submitted: false };
    }
  }
  if (params.tab) {
    const tabEl = await waitForElement(() => findClickableControl({ action: params.tab, label: params.tab }));
    if (!tabEl) return { ok: false, filledCount: 0, submitted: false };
    if (tabEl && !tabEl.classList.contains('selected') && !tabEl.classList.contains('is-active')) {
      onPhase?.(`${tabEl.textContent?.trim() || params.tab} sekmesine geçiliyor`);
      if (!await clickRealControl(handEl, tabEl, tabEl.textContent?.trim() || 'Sekme', sp)) {
        return { ok: false, filledCount: 0, submitted: false };
      }
    }
  }
  if (params.openAction || params.openTrigger) {
    const triggerEl = await waitForElement(() => findClickableControl({
      action: params.openAction || '',
      label: params.openTrigger || '',
      cardQuery: params.openCardQuery || ''
    }));
    if (triggerEl) {
      const lbl = params.openTrigger || triggerEl.textContent?.trim() || 'Pencere açılıyor';
      onPhase?.(`${lbl} açılıyor`);
      if (!await clickRealControl(handEl, triggerEl, lbl, sp)) return { ok: false, filledCount: 0, submitted: false };
      const opened = await waitForElement(() => document.querySelector('#modal[open] input:not([type="hidden"]), #modal[open] textarea, #modal[open] button[type="submit"], form.session-rename input'), 1400);
      if (!opened) return { ok: false, filledCount: 0, submitted: false };
    } else return { ok: false, filledCount: 0, submitted: false };
  }

  const root = document.getElementById('modal')?.open ? document.getElementById('modal') : document.getElementById('main');
  const fields = Array.isArray(params.fields) ? params.fields : [];
  let filledCount = 0;

  for (const f of fields) {
    const fName = String(f?.field || f?.name || f?.label || '').trim();
    const fVal = String(f?.value ?? '');
    if (!fName) continue;
    const fNorm = normTr(fName);

    // Ajan Stüdyosu sekmesi, rol kartı veya motor kartı seçimi
    if (fNorm === 'tab' || fNorm === 'sekme') {
      const tabBtn = findClickableControl({ action: fVal, label: fVal });
      if (tabBtn) { await clickRealControl(handEl, tabBtn, fVal, sp, { actuallyClick: true }); filledCount++; continue; }
    }
    if (fNorm === 'role' || fNorm === 'rol') {
      const roleCard = root?.querySelector(`[data-role-card="${CSS.escape(fVal.toLowerCase())}"]`) || findClickableControl({ label: fVal });
      if (roleCard && roleCard.matches?.('[data-role-card]')) {
        await clickRealControl(handEl, roleCard, `Rol: ${fVal}`, sp, { actuallyClick: true });
        filledCount++;
        continue;
      }
    }
    if (fNorm === 'engine' || fNorm === 'motor') {
      const engTab = root?.querySelector('[data-ast-tab="engine"]');
      if (engTab && !engTab.classList.contains('is-active')) {
        await clickRealControl(handEl, engTab, 'Motor & Yetki', sp, { actuallyClick: true });
        await wait(140);
      }
      const engCard = root?.querySelector(`[data-eng-card="${CSS.escape(fVal.toLowerCase())}"]`);
      if (engCard) {
        await clickRealControl(handEl, engCard, `Motor: ${fVal}`, sp, { actuallyClick: true });
        filledCount++;
        continue;
      }
    }

    const inp = await waitForElement(() => findFormField(root, fName), 900);
    if (inp && await typeIntoRealInput(handEl, inp, fVal, { detailed, sp, onPhase })) {
      filledCount++;
    } else {
      return { ok: false, filledCount, submitted: false };
    }
  }

  let submitted = false;
  if (params.submit) {
    const subBtn = (params.submitLabel ? findClickableControl({ label: params.submitLabel }) : null)
      || root?.querySelector('button[type="submit"]:not([disabled])');
    if (subBtn && isVisibleElement(subBtn)) {
      onPhase?.('Kaydediliyor');
      const label = subBtn.textContent?.trim() || 'Kaydet';
      if (subBtn.closest('dialog')) {
        const saved = await submitDialog(handEl, subBtn, label, sp);
        return { ok: saved.ok, filledCount, submitted: saved.ok, error: saved.error };
      }
      submitted = await clickRealControl(handEl, subBtn, label, sp);
    }
  }
  return { ok: !params.submit || submitted, filledCount, submitted };
}

export async function runSilentUiFill(params = {}, { goPage, getCurrentPage } = {}) {
  return performUiFill(params, { handEl: null, goPage, getCurrentPage, detailed: false, speed: 'fast' });
}

function resolveActionTarget(act, item) {
  const pr = act.params || {};
  const type = act.type;

  if (type === 'remove_project' || type === 'switch_project') {
    const cards = document.querySelectorAll('#main .grid-cards > .card');
    const q = pr.projectName || item.title || '';
    const card = bestMatchingNode(cards, q, c => `${c.querySelector('h2')?.textContent || ''} ${c.querySelector('.code')?.textContent || ''}`);
    if (!card) return { target: null, card: null };
    const btn = card.querySelector(type === 'remove_project' ? '[data-action="projectRemove"]' : '[data-action="projectOpen"]') || card;
    const pName = card.querySelector('h2')?.textContent?.trim() || q;
    return { target: btn, card, label: type === 'remove_project' ? `"${pName}" projesini kaldırıyorum` : `"${pName}" projesini açıyorum` };
  }

  if (type === 'add_project') {
    return { target: document.querySelector('[data-action="projectEdit"]'), card: null, label: 'Proje ekle penceresini açıyorum' };
  }

  if (type === 'run_operation' || type === 'read_operation_output') {
    const cards = document.querySelectorAll('#opsGrid .operation-card, .operation-card');
    const q = pr.nameQuery || pr.command || item.title || '';
    const card = bestMatchingNode(cards, q, c => `${c.querySelector('h2')?.textContent || ''} ${c.querySelector('.op-cmd-code')?.textContent || ''} ${c.dataset.opSearch || ''}`)
      || [...cards].find(isVisibleElement) || null;
    if (!card) return { target: null, card: null };
    if (type === 'read_operation_output') {
      const btn = card.querySelector('.op-details-sum, [data-action="opTerm"]') || card;
      return { target: btn, card, label: `${card.querySelector('h2')?.textContent?.trim() || 'İşlem'} çıktısını açıyorum` };
    }
    const op = pr.op || 'start';
    let btn = null;
    if (op === 'stop') btn = card.querySelector('[data-action="opStop"]');
    else if (op === 'restart') btn = card.querySelector('[data-action="opRestart"], [data-action="opStart"]');
    else btn = card.querySelector('[data-action="opStart"], [data-action="opRestart"]');
    const opName = card.querySelector('h2')?.textContent?.trim() || pr.nameQuery || 'İşlem';
    return {
      target: (btn && isVisibleElement(btn)) ? btn : card,
      card,
      label: op === 'stop' ? `${opName} işlemini durduruyorum` : op === 'restart' ? `${opName} işlemini yeniden başlatıyorum` : `${opName} işlemini çalıştırıyorum`
    };
  }

  if (type === 'board_task') {
    const st = pr.status || 'Yapılacak';
    const laneAdd = document.querySelector(`.lane[data-lane="${CSS.escape(st)}"] .lane-add`);
    const newBtn = document.querySelector('.board-new-btn, [data-action="task"]');
    return { target: (laneAdd && isVisibleElement(laneAdd)) ? laneAdd : newBtn, card: null, label: `${st} sütununa yeni kart oluşturuyorum` };
  }

  if (type === 'todos_to_board') {
    const laneAdd = document.querySelector('.lane[data-lane="Yapılacak"] .lane-add, .board-new-btn');
    return { target: laneAdd, card: null, label: 'To-Do görevlerini Görev Panosuna ekliyorum' };
  }

  if (['move_task', 'update_task', 'delete_task', 'send_task_to_chat'].includes(type)) {
    const cards = document.querySelectorAll('.taskcard');
    const hit = bestMatchingNode(cards, pr.titleQuery || item.title, c => `${c.querySelector('.taskcard-title')?.textContent || ''} ${c.textContent || ''}`);
    return { target: hit, card: hit };
  }

  if (type === 'update_agent' || type === 'delete_agent') {
    const cards = document.querySelectorAll('.agent-showcase-card');
    const card = bestMatchingNode(cards, pr.name || item.title, c => c.textContent || '');
    const btn = card?.querySelector('[data-action="agent"]') || card;
    return { target: btn, card };
  }

  if (type === 'update_team' || type === 'delete_team') {
    const cards = document.querySelectorAll('#main .grid-cards > .card');
    const card = bestMatchingNode(cards, pr.name || item.title, c => c.querySelector('h2')?.textContent || c.textContent || '');
    const btn = card?.querySelector('[data-action="team"]') || card;
    return { target: btn, card };
  }

  if (type === 'create_normal_chat') {
    const btn = document.querySelector('details.session-new > summary, [data-action="newNormalChat"], #chatInput');
    return { target: btn, card: null };
  }

  if (type === 'rename_session') {
    const rows = document.querySelectorAll('#chatDirectory .session-row');
    const row = (pr.titleQuery ? bestMatchingNode(rows, pr.titleQuery, r => r.textContent || '') : null)
      || document.querySelector('#chatDirectory .session-row.active')
      || rows[0] || null;
    const btn = row?.querySelector('[data-action="sessionRename"]') || row;
    return { target: btn, card: row };
  }

  if (type === 'send_chat') {
    const inp = document.querySelector('#chatInput, .composer textarea');
    return { target: inp, card: null };
  }

  if (type === 'office_control') {
    if (pr.addFloorName) return { target: document.querySelector('[data-action="floor"]'), card: null };
    if (pr.viewMode) return { target: document.querySelector(`[data-action="${CSS.escape(pr.viewMode)}"]`), card: null };
    if (pr.floor) return { target: document.querySelector('#floorButton'), card: null };
    if (pr.weather) return { target: document.querySelector('.campus-settings summary'), card: null };
    return { target: document.querySelector('[data-action="iso"]'), card: null };
  }

  if (type === 'open_file') {
    const rows = document.querySelectorAll('#fileStructure .vsc-file-row, #fileStructure [data-rel]');
    const hit = bestMatchingNode(rows, pr.pathQuery || item.title, r => `${r.dataset?.rel || ''} ${r.textContent || ''}`);
    return { target: hit || document.querySelector('#fileStructure'), card: null };
  }

  if (type === 'git_action') {
    const op = pr.op || 'status';
    const selMap = {
      stage: '[data-sc-act="stageAll"], [data-action="stage"]',
      commit: '[data-sc-act="commitPrimary"], #scCommitInput',
      push: '[data-sc-act="push"], [data-action="engineCmd"][data-kind="push"]',
      stash: '[data-sc-act="stashModal"]',
      branch: '[data-sc-act="createBranchModal"], [data-sc-act="checkoutModal"]',
      status: '[data-action="gitRefresh"]'
    };
    const btn = document.querySelector(selMap[op] || '[data-action="gitRefresh"]');
    return { target: btn || document.querySelector('#gitBox'), card: null };
  }

  if (type === 'run_terminal' || type === 'read_terminal_output') {
    const pane = document.querySelector('#terminalPage .tw-pane.is-active, #terminalPage .tw-pane, #terminalPage');
    return { target: pane, card: null };
  }

  if (type === 'approve_decision' || type === 'answer_decision') {
    const recs = document.querySelectorAll('.record.is-pending, .record');
    const card = bestMatchingNode(recs, pr.titleQuery || '', r => `${r.querySelector('h3')?.textContent || ''} ${r.textContent || ''}`) || recs[0] || null;
    const btn = card?.querySelector(type === 'answer_decision' ? '[data-action="answer"]' : '[data-action="planApprove"], [data-action="answer"]') || card;
    return { target: btn, card };
  }

  if (type === 'refresh_quotas') {
    return { target: document.querySelector('[data-action="quotaDockRefresh"], .engine-card'), card: null };
  }

  if (type === 'replay_splash') {
    return { target: document.querySelector('[data-action="replaySplash"], .ab-replay-btn'), card: null };
  }

  if (type === 'checklist_only') {
    return { target: document.querySelector('[data-todo="openManualModal"], .todo-list-card'), card: null };
  }

  if (type === 'complete_todo' || type === 'delete_todo') {
    const rows = document.querySelectorAll('.todo-row');
    const row = bestMatchingNode(rows, pr.titleQuery || item.title, r => r.querySelector('.todo-row-title')?.textContent || r.textContent || '');
    const btn = row?.querySelector(type === 'delete_todo' ? '.todo-del-btn' : '.todo-done-btn') || row;
    return { target: btn, card: row };
  }

  if (type === 'clear_completed_todos') {
    return { target: document.querySelector('[data-todo="clearCompleted"], .todo-list-card'), card: null };
  }

  if (type === 'click_ui') {
    const hit = findClickableControl({
      label: pr.label || item.title,
      action: pr.action || '',
      id: pr.id || '',
      cardQuery: pr.cardQuery || ''
    });
    return { target: hit, card: hit?.closest('.operation-card, .taskcard, .agent-showcase-card, .engine-card, .tool-card, .record, .todo-row, .panel.card, .session-row') || null };
  }

  if (type === 'close_modal') {
    return { target: document.querySelector('#modal[open] [data-action="close"]'), card: null, label: 'Pencereyi kapatıyorum' };
  }

  return { target: null, card: null };
}

// Detaylı modda gerçek Katman pencere, form ve butonlarını kullanıcı gibi adım adım yürütür.
async function executeDetailedChoreography(handEl, item, { goPage, getCurrentPage, sp, onPhase, mode } = {}) {
  const act = item?.action || {};
  const pr = act.params || {};
  const type = act.type;
  const detailed = mode === 'detailed';

  // Evrensel UI aksiyonları (hem normal hem detaylı modda doğrudan gerçek DOM üzerinde çalışır)
  if (type === 'fill_ui') {
    const r = await performUiFill(pr, { handEl, goPage, getCurrentPage, detailed, speed: Object.keys(WATCH_SPEED_PRESETS).find(k => WATCH_SPEED_PRESETS[k] === sp) || 'medium', onPhase });
    const fNames = (pr.fields || []).map(f => `${f.field}="${String(f.value || '').slice(0, 36)}"`).join(', ');
    const msg = r.submitted
      ? `Formu doldurdum ve kaydettim${fNames ? ` (${fNames})` : ''}.`
      : `${pr.openTrigger ? `"${pr.openTrigger}" penceresini açtım` : 'Alanları doldurdum'}${fNames ? ` ve ${fNames} bilgisini girdim` : ''}. Şu an ekranda açık, görebilirsin.`;
    return { uiHandled: true, uiError: !r.ok, resultMessage: r.ok ? msg : r.error || 'Form açılamadı veya işlem tamamlanamadı.' };
  }

  if (type === 'click_ui') {
    if (pr.tab) {
      const tabEl = findClickableControl({ action: pr.tab, label: pr.tab });
      if (tabEl) {
        await clickRealControl(handEl, tabEl, tabEl.textContent?.trim() || pr.tab, sp, { actuallyClick: true });
        await wait(140);
      }
    }
    const { target, card } = resolveActionTarget(act, item);
    if (target) {
      const lbl = pr.label || target.textContent?.trim() || 'Butona tıklanıyor';
      onPhase?.(`"${lbl}" tıklanıyor`);
      const clicked = await clickRealControl(handEl, target, lbl, sp, { extraGlowEl: card, actuallyClick: true });
      return { uiHandled: true, uiError: !clicked, resultMessage: clicked ? `"${lbl}" butonuna tıkladım.` : `"${lbl}" butonu artık kullanılabilir değil.` };
    }
    return { uiHandled: true, uiError: true, resultMessage: 'Tıklanacak kontrol bulunamadı.' };
  }

  if (type === 'close_modal') {
    const closeBtn = document.querySelector('#modal[open] [data-action="close"]');
    if (closeBtn) {
      await clickRealControl(handEl, closeBtn, 'Pencereyi kapatıyorum', sp, { actuallyClick: true });
      return { uiHandled: true, resultMessage: 'Açık pencereyi kapattım.' };
    }
    return { uiHandled: true, resultMessage: 'Kapatılacak açık pencere yoktu.' };
  }

  // Aşağıdaki tam pencere/form koreografileri yalnızca DETAYLI modda (veya openOnly istendiğinde) çalışır
  if (!detailed && !pr.openOnly) return { uiHandled: false };

  if (type === 'remove_project') {
    const { target, card, label } = resolveActionTarget(act, item);
    if (!target) return { uiHandled: false };
    const pName = card?.querySelector('h2')?.textContent?.trim() || pr.projectName || 'Proje';
    onPhase?.(label || `"${pName}" kaldırılıyor`);
    await clickRealControl(handEl, target, `Kaldır: ${pName}`, sp, { extraGlowEl: card, actuallyClick: true });
    const confirmBtn = await waitForElement(() => document.querySelector('#modal[open] button[type="submit"].danger, #modal[open] button[type="submit"]'), 1400);
    if (confirmBtn) {
      await wait(sp.modalSettleMs || 220);
      onPhase?.(`"${pName}" için onay veriliyor`);
      const saved = await submitDialog(handEl, confirmBtn, 'Kaldır', sp);
      return { uiHandled: true, uiError: !saved.ok, resultMessage: saved.ok ? `"${pName}" projesini çalışma alanından kaldırdım.` : saved.error };
    }
    return { uiHandled: true, uiError: true, resultMessage: 'Kaldırma onayı açılamadı.' };
  }

  if (type === 'add_project') {
    const addBtn = document.querySelector('[data-action="projectEdit"]');
    if (!addBtn) return { uiHandled: false };
    onPhase?.('Proje ekle penceresini açıyorum');
    await clickRealControl(handEl, addBtn, 'Proje ekle', sp, { actuallyClick: true });
    const nameInp = await waitForElement(() => document.querySelector('#modal[open] input[name="name"]'), 1400);
    if (!nameInp) return { uiHandled: false };
    await wait(sp.modalSettleMs || 220);
    if (pr.name) await typeIntoRealInput(handEl, nameInp, pr.name, { detailed, sp, onPhase });
    if (pr.description) {
      const descInp = document.querySelector('#modal[open] textarea[name="description"]');
      if (descInp) await typeIntoRealInput(handEl, descInp, pr.description, { detailed, sp, onPhase });
    }
    if (pr.folder && !pr.openOnly) {
      const fInp = document.querySelector('#modal[open] #pFolder');
      if (fInp) setNativeInputValue(fInp, pr.folder);
      const saveBtn = document.querySelector('#modal[open] button[type="submit"]');
      if (saveBtn) {
        const saved = await submitDialog(handEl, saveBtn, 'Kaydet', sp);
        return { uiHandled: true, uiError: !saved.ok, resultMessage: saved.ok ? `"${pr.name || pr.folder}" projesini çalışma alanına ekledim.` : saved.error };
      }
    }
    return {
      uiHandled: true,
      resultMessage: pr.name
        ? `Proje ekle penceresini açtım ve adını "${pr.name}" olarak girdim. Şu an ekranda açık, klasörü seçip kaydedebilirsin.`
        : 'Proje ekle penceresini açtım. Şu an ekranda açık görebilirsin.'
    };
  }

  if (type === 'create_agent') {
    const tabBtn = document.querySelector('[data-action="peopleTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(handEl, tabBtn, 'Ajanlar sekmesi', sp, { actuallyClick: true });
      await wait(sp.modalSettleMs || 180);
    }
    const createBtn = document.querySelector('[data-action="agent"]');
    if (!createBtn) return { uiHandled: false };
    onPhase?.('Ajan oluştur penceresini açıyorum');
    await clickRealControl(handEl, createBtn, 'Ajan oluştur', sp, { actuallyClick: true });
    const nameInp = await waitForElement(() => document.querySelector('#modal[open] #astNameInput, #modal[open] input[name="name"]'), 1600);
    if (!nameInp) return { uiHandled: false };
    await wait(sp.modalSettleMs || 220);
    if (pr.name) await typeIntoRealInput(handEl, nameInp, pr.name, { detailed, sp, onPhase });
    if (pr.role) {
      const roleCard = document.querySelector(`#modal[open] [data-role-card="${CSS.escape(String(pr.role).toLowerCase())}"]`);
      if (roleCard) await clickRealControl(handEl, roleCard, `Rol: ${pr.role}`, sp, { actuallyClick: true });
    }
    if (pr.description) {
      const descInp = document.querySelector('#modal[open] #astDescInput, #modal[open] input[name="description"]');
      if (descInp) await typeIntoRealInput(handEl, descInp, pr.description, { detailed, sp, onPhase });
    }
    if (pr.engine) {
      const engTab = document.querySelector('#modal[open] [data-ast-tab="engine"]');
      if (engTab) {
        await clickRealControl(handEl, engTab, 'Motor & Yetki', sp, { actuallyClick: true });
        await wait(sp.modalSettleMs || 180);
        const engCard = document.querySelector(`#modal[open] [data-eng-card="${CSS.escape(String(pr.engine).toLowerCase())}"]`);
        if (engCard) await clickRealControl(handEl, engCard, `Motor: ${pr.engine}`, sp, { actuallyClick: true });
      }
    }
    if (pr.openOnly) {
      return {
        uiHandled: true,
        resultMessage: pr.name
          ? `Ajan oluştur penceresini açtım ve adını "${pr.name}" olarak girdim. Şu an ekranda açık, görebilirsin.`
          : 'Ajan oluştur penceresini açtım. Şu an ekranda açık görebilirsin.'
      };
    }
    const saveBtn = document.querySelector('#modal[open] button[type="submit"]');
    if (saveBtn) {
      onPhase?.('Ajan kaydediliyor');
      const saved = await submitDialog(handEl, saveBtn, saveBtn.textContent?.trim() || 'Oluştur', sp);
      return { uiHandled: true, uiError: !saved.ok, resultMessage: saved.ok ? `${pr.name || nameInp.value || 'Yeni'} ajanını oluşturdum ve kaydettim.` : saved.error };
    }
    return { uiHandled: false };
  }

  if (type === 'create_team') {
    const tabBtn = document.querySelector('[data-action="teamsTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(handEl, tabBtn, 'Takımlar sekmesi', sp, { actuallyClick: true });
      await wait(sp.modalSettleMs || 180);
    }
    const createBtn = document.querySelector('[data-action="roomAdd"]');
    if (!createBtn) return { uiHandled: false };
    onPhase?.('Takım kur penceresini açıyorum');
    await clickRealControl(handEl, createBtn, 'Takım kur', sp, { actuallyClick: true });
    const nameInp = await waitForElement(() => document.querySelector('#modal[open] input[name="name"]'), 1500);
    if (!nameInp) return { uiHandled: false };
    await wait(sp.modalSettleMs || 220);
    if (pr.name) await typeIntoRealInput(handEl, nameInp, pr.name, { detailed, sp, onPhase });
    if (pr.description) {
      const descInp = document.querySelector('#modal[open] textarea[name="description"], #modal[open] input[name="description"]');
      if (descInp) await typeIntoRealInput(handEl, descInp, pr.description, { detailed, sp, onPhase });
    }
    if (pr.openOnly) {
      return { uiHandled: true, resultMessage: `Takım kur penceresini açtım${pr.name ? ` ve adını "${pr.name}" olarak girdim` : ''}. Şu an ekranda açık görebilirsin.` };
    }
    const saveBtn = document.querySelector('#modal[open] button[type="submit"]');
    if (saveBtn) {
      const saved = await submitDialog(handEl, saveBtn, saveBtn.textContent?.trim() || 'Oluştur', sp);
      return { uiHandled: true, uiError: !saved.ok, resultMessage: saved.ok ? `"${pr.name || nameInp.value || 'Yeni'}" takımını oluşturdum ve kaydettim.` : saved.error };
    }
    return { uiHandled: false };
  }

  if (type === 'board_task') {
    if (pr.targetName) return { uiHandled: false };
    const st = pr.status || 'Yapılacak';
    const laneButton = st === 'Yapılacak' ? null : document.querySelector(`.lane[data-lane="${CSS.escape(st)}"] .lane-add`);
    laneButton?.classList.add('ah-target-glow');
    const trigger = await waitForElement(() => laneButton || document.querySelector('.board-new-btn'), 900);
    if (!trigger) return { uiHandled: false };
    onPhase?.('Görev kartı penceresini açıyorum');
    if (!await clickRealControl(handEl, trigger, `${st} + Kart`, sp)) return { uiHandled: false };
    const descArea = await waitForElement(() => document.querySelector('#modal[open] textarea[name="description"]'), 1400);
    if (!descArea) return { uiHandled: true, uiError: true, resultMessage: 'Görev kartı formu açılamadı.' };
    await wait(sp.modalSettleMs || 220);
    const title = pr.title || item.title || '';
    const description = pr.description || item.detail || item.title || '';
    if (!await typeIntoRealInput(handEl, descArea, description, { detailed, sp, onPhase })) {
      return { uiHandled: true, uiError: true, resultMessage: 'Görev metni girilemedi.' };
    }
    const saveBtn = document.querySelector('#modal[open] button[type="submit"]');
    const addTitle = event => event.formData.set('title', title);
    descArea.form.addEventListener('formdata', addTitle, { once: true });
    onPhase?.('Kart kaydediliyor');
    const saved = await submitDialog(handEl, saveBtn, 'Kaydet', sp);
    descArea.form?.removeEventListener('formdata', addTitle);
    return { uiHandled: true, uiError: !saved.ok, resultMessage: saved.ok
      ? `Görev panosundaki "${st}" sütununa "${title}" kartını oluşturdum ve kaydettim.`
      : saved.error };
  }

  if (type === 'create_normal_chat') {
    const newSummary = document.querySelector('details.session-new > summary');
    if (!newSummary) return { uiHandled: false };
    onPhase?.('+ Yeni sohbet menüsünü açıyorum');
    await clickRealControl(handEl, newSummary, '+ Yeni', sp, { actuallyClick: true });
    const normBtn = await waitForElement(() => document.querySelector('details.session-new [data-action="newNormalChat"]'), 1000);
    if (!normBtn) return { uiHandled: false };
    const previousSession = document.querySelector('#chatDirectory .session-row.active [data-session]')?.dataset.session;
    onPhase?.('Yeni Normal Sohbet oluşturuyorum');
    if (!await clickRealControl(handEl, normBtn, 'Normal Sohbet', sp)) {
      return { uiHandled: true, uiError: true, resultMessage: 'Normal Sohbet düğmesine ulaşılamadı.' };
    }
    const activeRow = await waitForElement(() => {
      const row = document.querySelector('#chatDirectory .session-row.active.is-normal-row');
      const session = row?.querySelector('[data-session]')?.dataset.session;
      return session && session !== previousSession ? row : null;
    }, 2200);
    if (!activeRow) return { uiHandled: true, uiError: true, resultMessage: 'Yeni sohbetin açıldığı doğrulanamadı.' };

    const newTitle = String(pr.title || '').trim();
    if (newTitle) {
      const renBtn = await waitForElement(() => document.querySelector('#chatDirectory .session-row.active [data-action="sessionRename"]'), 1200);
      if (renBtn) {
        onPhase?.('Sohbet adını düzenliyorum');
        await clickRealControl(handEl, renBtn, 'Yeniden adlandır', sp, { actuallyClick: true });
        const renInp = await waitForElement(() => document.querySelector('#chatDirectory form.session-rename input[name="name"]'), 1000);
        if (renInp) {
          await typeIntoRealInput(handEl, renInp, newTitle, { detailed, sp, onPhase });
          const renSave = document.querySelector('#chatDirectory form.session-rename button[type="submit"]');
          if (renSave) {
            await clickRealControl(handEl, renSave, 'Kaydet', sp, { actuallyClick: true });
            await wait(260);
          }
        }
      }
    }

    const msgText = String(pr.text || '').trim();
    if (msgText) {
      const chatInp = await waitForElement(() => document.querySelector('#chatInput'), 1000);
      if (chatInp) {
        await typeIntoRealInput(handEl, chatInp, msgText, { detailed, sp, onPhase });
        const sendBtn = document.querySelector('#normalComposer button[type="submit"], .conversation-send');
        if (sendBtn) await clickRealControl(handEl, sendBtn, 'Gönder', sp, { actuallyClick: true });
      }
    }
    return {
      uiHandled: true,
      resultMessage: newTitle
        ? `Yeni sohbeti açtım ve adını "${newTitle}" olarak kaydettim${msgText ? ', mesajı da gönderdim' : ''}.`
        : `Yeni Normal CLI sohbetini açtım${msgText ? ' ve mesajı gönderdim' : ''}.`
    };
  }

  if (type === 'rename_session') {
    const rows = document.querySelectorAll('#chatDirectory .session-row');
    const row = (pr.titleQuery ? bestMatchingNode(rows, pr.titleQuery, r => r.textContent || '') : null)
      || document.querySelector('#chatDirectory .session-row.active')
      || rows[0] || null;
    const renBtn = row?.querySelector('[data-action="sessionRename"]');
    if (!renBtn || !pr.newName) return { uiHandled: false };
    onPhase?.('Sohbet yeniden adlandırma açılıyor');
    await clickRealControl(handEl, renBtn, 'Yeniden adlandır', sp, { extraGlowEl: row, actuallyClick: true });
    const renInp = await waitForElement(() => document.querySelector('#chatDirectory form.session-rename input[name="name"]'), 1000);
    if (!renInp) return { uiHandled: false };
    await typeIntoRealInput(handEl, renInp, pr.newName, { detailed, sp, onPhase });
    const renSave = document.querySelector('#chatDirectory form.session-rename button[type="submit"]');
    if (renSave) {
      await clickRealControl(handEl, renSave, 'Kaydet', sp, { actuallyClick: true });
      await wait(240);
      return { uiHandled: true, resultMessage: `Sohbetin adını "${pr.newName}" olarak değiştirdim.` };
    }
    return { uiHandled: false };
  }

  if (type === 'checklist_only') {
    const openBtn = await waitForElement(() => document.querySelector('[data-todo="openManualModal"]'), 1200);
    if (!openBtn) return { uiHandled: false };
    onPhase?.('Yeni görev ekleme penceresini açıyorum');
    if (!await clickRealControl(handEl, openBtn, 'Metin / Görev', sp)) return { uiHandled: false };
    const directTab = await waitForElement(() => document.querySelector('#modal[open] [data-tm-tab="direct"]'), 1400);
    if (!directTab) return { uiHandled: false };
    await wait(sp.modalSettleMs || 220);
    if (!directTab.classList.contains('is-active')) {
      onPhase?.('Tekil Görev Ekle sekmesine geçiyorum');
      await clickRealControl(handEl, directTab, 'Tekil Görev Ekle', sp);
      await wait(160);
    }
    const titleInp = await waitForElement(() => document.querySelector('#modal[open] input[name="title"]'), 1000);
    if (!titleInp) return { uiHandled: false };
    const title = pr.title || item.title || '';
    if (!await typeIntoRealInput(handEl, titleInp, title, { detailed, sp, onPhase })) return { uiHandled: false };
    if (item.timeframe) {
      const tfInp = document.querySelector('#modal[open] input[name="timeframe"]');
      if (tfInp) await typeIntoRealInput(handEl, tfInp, item.timeframe, { detailed, sp, onPhase });
    }
    if (item.detail && item.detail !== title) {
      const detInp = document.querySelector('#modal[open] input[name="detail"]');
      if (detInp) await typeIntoRealInput(handEl, detInp, item.detail, { detailed, sp, onPhase });
    }
    const saveBtn = document.querySelector('#modal[open] #todoManualSubmitBtn, #modal[open] button[type="submit"]');
    if (saveBtn) {
      onPhase?.('To-Do List’e kaydediliyor');
      const saved = await submitDialog(handEl, saveBtn, 'Listeye Ekle', sp);
      return { uiHandled: true, uiError: !saved.ok, resultMessage: saved.ok ? `To-Do List’e "${title}" maddesini ekledim.` : saved.error };
    }
    return { uiHandled: false };
  }

  if (type === 'complete_todo' || type === 'delete_todo') {
    const rows = document.querySelectorAll('.todo-row');
    const row = bestMatchingNode(rows, pr.titleQuery || item.title, r => r.querySelector('.todo-row-title')?.textContent || r.textContent || '');
    const btn = row?.querySelector(type === 'delete_todo' ? '.todo-del-btn' : '.todo-done-btn');
    if (!row || !btn) return { uiHandled: false };
    const rowTitle = row.querySelector('.todo-row-title')?.textContent?.trim() || pr.titleQuery || item.title;
    const lbl = type === 'delete_todo' ? `Sil: ${rowTitle}` : `Tamamla: ${rowTitle}`;
    onPhase?.(lbl);
    const ok = await clickRealControl(handEl, btn, lbl, sp, { extraGlowEl: row, actuallyClick: true });
    await wait(sp.afterStepMs);
    return {
      uiHandled: ok,
      resultMessage: type === 'delete_todo' ? `"${rowTitle}" To-Do List’ten silindi.` : `"${rowTitle}" To-Do List’te tamamlandı.`
    };
  }

  if (type === 'send_chat') {
    const msgText = String(pr.text || item.detail || item.title || '').trim();
    if (!msgText) return { uiHandled: false };
    if (pr.targetName) {
      const rows = document.querySelectorAll('#chatDirectory .session-row');
      const hitRow = bestMatchingNode(rows, pr.targetName, r => r.textContent || '');
      if (hitRow && !hitRow.classList.contains('active')) {
        onPhase?.(`"${pr.targetName}" sohbetine geçiliyor`);
        await clickRealControl(handEl, hitRow, pr.targetName, sp, { actuallyClick: true });
        await wait(sp.pageSettleMs || 260);
      }
    }
    const chatInp = await waitForElement(() => document.querySelector('#chatInput'), 1400);
    const sendBtn = document.querySelector('#normalComposer button[type="submit"], #composer button[type="submit"], .conversation-send');
    if (!chatInp || !sendBtn) return { uiHandled: false };
    await typeIntoRealInput(handEl, chatInp, msgText, { detailed, sp, onPhase });
    onPhase?.('Mesaj gönderiliyor');
    const ok = await clickRealControl(handEl, sendBtn, 'Gönder', sp, { actuallyClick: true });
    await wait(sp.afterStepMs);
    return { uiHandled: ok, resultMessage: `Mesajı sohbete gönderdim.` };
  }

  if (type === 'office_control' && pr.viewMode) {
    const modeBtn = document.querySelector(`[data-action="${CSS.escape(pr.viewMode)}"]`);
    if (modeBtn && isVisibleElement(modeBtn)) {
      const lbl = pr.viewMode === 'top' ? 'Üstten görünüm' : pr.viewMode === 'fps' ? 'FPS görünümü' : 'İzometrik görünüm';
      onPhase?.(`${lbl} seçiliyor`);
      await clickRealControl(handEl, modeBtn, lbl, sp, { actuallyClick: true });
      await wait(sp.afterStepMs);
      return { uiHandled: true, resultMessage: `Ofis kamerasını ${lbl} moduna aldım.` };
    }
  }

  if (type === 'replay_splash') {
    const btn = await waitForElement(() => document.querySelector('[data-action="replaySplash"], .ab-replay-btn'), 1200);
    if (btn) {
      onPhase?.('Açılış animasyonu başlatılıyor');
      await clickRealControl(handEl, btn, 'Açılış animasyonunu izle', sp, { actuallyClick: true });
      return { uiHandled: true, resultMessage: 'Hakkında sayfasına geçtim ve açılış animasyonunu başlattım.' };
    }
  }

  if (type === 'refresh_quotas') {
    const btn = document.querySelector('[data-action="quotaDockRefresh"]');
    if (btn && isVisibleElement(btn)) {
      onPhase?.('Motor kotaları yenileniyor');
      await clickRealControl(handEl, btn, 'Kotaları yenile', sp, { actuallyClick: true });
      await wait(sp.afterStepMs);
      return { uiHandled: true, resultMessage: 'Araçlar sayfasını açtım ve motor kotalarını yeniledim.' };
    }
  }

  return { uiHandled: false };
}

export async function playAssistantHandStep(item, { goPage, getCurrentPage, speed = 'medium', mode = 'normal', onPhase = null } = {}) {
  if (mode === 'off') return { uiHandled: false };
  const gen = handAbortGen;
  const sp = speedOf(speed, mode);
  const el = ensureHandEl();
  const act = item?.action || { type: 'checklist_only', params: {} };
  const pr = act.params || {};
  const mapped = ACTION_PAGE_MAP[act.type] || ['', '', item?.title];
  const rawTargetPage = ['navigate', 'click_ui', 'fill_ui'].includes(act.type)
    ? String(pr.page || (act.type === 'navigate' ? (pr.target || item?.title || '') : '') || mapped[0] || '')
    : (mapped[0] || '');
  const targetPage = normalizePageKey(rawTargetPage) || rawTargetPage;
  const navSel = navSelectorForPage(targetPage, mapped[1] || '');
  const stepHint = mapped[2] || item.title || 'İşlem hazırlanıyor';

  // Başlangıç konumu: top-layer'da maskotun üstünden pürüzsüz çıkış (asla ışınlanmaz!)
  await spawnHandAtStart(el);
  if (gen !== handAbortGen) return { uiHandled: true, aborted: true };

  // 1) Sol menüdeki ilgili sayfaya / kısayola yumuşakça kay ve tıkla, sayfa açılana kadar bekle
  const pageReady = await navigateVisibly(el, targetPage, navSel, {
    goPage,
    getCurrentPage,
    sp,
    onPhase,
    forceNav: act.type === 'navigate'
  });
  if (gen !== handAbortGen) return { uiHandled: true, aborted: true };
  if (!pageReady) return { uiHandled: true, uiError: true, resultMessage: `${PAGE_LABELS[targetPage] || targetPage} hazır olmadığı için adım uygulanamadı.` };

  if (act.type === 'navigate') {
    await wait(sp.afterStepMs, gen);
    if (gen !== handAbortGen) return { uiHandled: true, aborted: true };
    return { uiHandled: true, resultMessage: `${PAGE_LABELS[targetPage] || targetPage} sayfasını açtım.` };
  }

  // 2) Detaylı modda (veya evrensel UI/form aksiyonlarında) gerçek UI pencere & form koreografisi
  const detailedRes = await executeDetailedChoreography(el, item, { goPage, getCurrentPage, sp, onPhase, mode });
  if (gen !== handAbortGen) return { uiHandled: true, aborted: true };
  if (detailedRes?.uiHandled) return detailedRes;

  // 3) Normal mod: hızlı, öz ve nokta atışı sekme/buton tıklama + net görsel geri bildirim
  if (['create_agent', 'update_agent', 'delete_agent'].includes(act.type)) {
    const tabBtn = document.querySelector('[data-action="peopleTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(el, tabBtn, 'Ajanlar sekmesi', sp, { actuallyClick: true });
      await wait(sp.modalSettleMs || 160);
    }
    if (act.type === 'create_agent') {
      const createBtn = document.querySelector('[data-action="agent"]');
      if (createBtn) await clickRealControl(el, createBtn, 'Ajan oluştur', sp, { actuallyClick: false });
      const summary = [pr.name || 'Yeni Ajan', pr.role || 'dev', pr.effort ? `efor: ${pr.effort}` : ''].filter(Boolean).join(' · ');
      if (mode === 'detailed') await typePreview(el, 'Ajan:', summary, sp);
      return { uiHandled: false };
    }
  }

  if (['create_team', 'update_team', 'delete_team'].includes(act.type)) {
    const tabBtn = document.querySelector('[data-action="teamsTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(el, tabBtn, 'Takımlar sekmesi', sp, { actuallyClick: true });
      await wait(sp.modalSettleMs || 160);
    }
    if (act.type === 'create_team') {
      const createBtn = document.querySelector('[data-action="roomAdd"]');
      if (createBtn) await clickRealControl(el, createBtn, 'Takım kur', sp, { actuallyClick: false });
      if (mode === 'detailed') await typePreview(el, 'Takım:', pr.name || item.title || 'Yeni Takım', sp);
      return { uiHandled: false };
    }
  }

  const { target, card, label: customHint } = resolveActionTarget(act, item);
  const label = customHint || stepHint;
  const cue = target || (!targetPage && navSel ? document.querySelector(navSel) : null);
  const actPt = cue ? await scrollAndCenter(cue) : null;
  if (actPt) {
    onPhase?.(label);
    await moveHand(el, actPt.x, actPt.y, label, sp);
    await clickRipple(el, actPt.el, sp, card && card !== actPt.el ? card : null);

    if (act.type === 'move_task' && pr.status) {
      const laneHead = document.querySelector(`.lane[data-lane="${CSS.escape(pr.status)}"] .lane-head`);
      const lanePt = laneHead ? await scrollAndCenter(laneHead) : null;
      if (lanePt) {
        onPhase?.(`"${pr.status}" sütununa taşınıyor`);
        await moveHand(el, lanePt.x, lanePt.y, `${pr.status} sütunu`, sp);
        await clickRipple(el, lanePt.el, sp);
      }
      return { uiHandled: false };
    }
  } else {
    onPhase?.(label);
    const fallbackX = Math.round(window.innerWidth * 0.5);
    const fallbackY = Math.round(window.innerHeight * 0.42);
    await moveHand(el, fallbackX, fallbackY, label, sp);
    await clickRipple(el, null, sp);
  }

  const previewText = pr.title || pr.newTitle || pr.newName || pr.name || pr.projectName || pr.command || pr.text || pr.pathQuery || (act.type === 'todos_to_board' ? 'To-Do List -> Yapılacak Kartı' : '') || '';
  if (mode === 'detailed' && previewText && !['navigate', 'replay_splash', 'run_operation', 'read_operation_output', 'click_ui', 'refresh_quotas', 'open_memory', 'open_notebook', 'remove_project'].includes(act.type)) {
    onPhase?.(`İçerik yazılıyor: ${String(previewText).slice(0, 60)}`);
    await typePreview(el, 'Yazılıyor:', previewText, sp);
    if (actPt) await clickRipple(el, actPt.el, sp, card && card !== actPt.el ? card : null);
  } else {
    await wait(sp.afterStepMs);
  }
  return { uiHandled: false };
}

export async function highlightAssistantResult(item, { speed = 'medium', mode = 'normal' } = {}) {
  if (mode === 'off') return;
  const act = item?.action || {};
  const pr = act.params || {};
  let node = null;
  if (act.type === 'board_task' || act.type === 'todos_to_board' || act.type === 'move_task' || act.type === 'update_task') {
    const q = pr.newTitle || pr.title || pr.titleQuery || item.title || '';
    node = bestMatchingNode(document.querySelectorAll('.taskcard'), q, c => c.querySelector('.taskcard-title')?.textContent || c.textContent || '');
  } else if (act.type === 'run_operation' || act.type === 'read_operation_output') {
    const q = pr.nameQuery || item.title || '';
    node = bestMatchingNode(document.querySelectorAll('.operation-card'), q, c => `${c.querySelector('h2')?.textContent || ''} ${c.dataset.opSearch || ''}`);
  } else if (act.type === 'create_agent' || act.type === 'update_agent') {
    node = bestMatchingNode(document.querySelectorAll('.agent-showcase-card'), pr.newName || pr.name || '', c => c.textContent || '');
  } else if (act.type === 'checklist_only' || act.type === 'complete_todo') {
    node = bestMatchingNode(document.querySelectorAll('.todo-row'), pr.titleQuery || item.title || '', r => r.textContent || '');
  } else if (act.type === 'create_normal_chat' || act.type === 'rename_session') {
    node = document.querySelector('#chatDirectory .session-row.active');
  }
  if (!node) return;
  const sp = speedOf(speed, mode);
  const el = ensureHandEl();
  const pt = await scrollAndCenter(node);
  if (pt) {
    await moveHand(el, pt.x, pt.y, 'Tamamlandı', { ...sp, moveMs: Math.min(480, sp.moveMs), settleMs: 180 });
    node.classList.add('ah-target-glow');
    setTimeout(() => node.classList.remove('ah-target-glow'), 1100);
  }
}

export function hideAssistantHand() {
  cancelPendingHandWaits();
  const el = document.getElementById('assistantGhostHand');
  handPos.initialized = false;
  if (!el) return;
  el.classList.remove('is-visible', 'is-clicking');
  el.visibleOverModal = null;
  try {
    if (el.matches?.(':popover-open')) el.hidePopover();
  } catch { }
}

// Katman Akıllı Asistan 3B Sanal El İmleci ("Yaptıklarını İzle" — Normal & Detaylı mod).
// Tüm 16 sayfadaki menülere, sekmelere, kartlara, butonlara ve açılan pencerelerdeki (modal)
// gerçek form alanlarına tam isabetli kaydırma, tıklama ve canlı harf harf yazma uygular.
import { esc } from './shared.js';
import { isVisibleElement, describeFieldLabel } from './assistant-ui-inspector.js';

const wait = ms => new Promise(r => setTimeout(r, ms));

export const WATCH_SPEED_PRESETS = {
  very_slow: { label: 'Çok Yavaş', moveMs: 920, settleMs: 360, clickMs: 340, typeStepMs: 56, afterStepMs: 520 },
  medium:    { label: 'Orta',      moveMs: 620, settleMs: 240, clickMs: 250, typeStepMs: 36, afterStepMs: 340 },
  fast:      { label: 'Hızlı',     moveMs: 390, settleMs: 150, clickMs: 180, typeStepMs: 20, afterStepMs: 200 }
};

function speedOf(key) {
  return WATCH_SPEED_PRESETS[key] || WATCH_SPEED_PRESETS.medium;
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
    <radialGradient id="ah-g1" cx="35%" cy="24%" r="74%">
      <stop offset="0%" stop-color="#f7fee7"/>
      <stop offset="42%" stop-color="#d2f47a"/>
      <stop offset="100%" stop-color="#15803d"/>
    </radialGradient>
  </defs>
  <path d="M18 6 C18 3.5 23 3.5 23 6 L23 20 L26 18.5 C28 17.5 30.5 19 30.5 21 L30.5 22 L33 21 C35 20.3 37.5 21.8 37.5 24 L37.5 31 C37.5 39 31.5 44 24 44 C17.5 44 13.5 39.5 11.5 33 L8.5 25.5 C7.5 23 9.5 20.5 12 21.5 L16 23.5 L16 6 Z"
    fill="url(#ah-g1)" stroke="#0d120e" stroke-width="1.8" stroke-linejoin="round"/>
  <path d="M19.5 8 L19.5 17" stroke="rgba(255,255,255,0.72)" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

function ensureHandEl() {
  let el = document.getElementById('assistantGhostHand');
  if (!el) {
    el = document.createElement('div');
    el.id = 'assistantGhostHand';
    el.className = 'asst-ghost-hand';
    el.innerHTML = `<div class="ah-pointer">${HAND_SVG}<span class="ah-ripple"></span></div><div class="ah-tag" hidden></div>`;
    document.body.appendChild(el);
  }
  return el;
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
  const outOfView = r0.top < 44 || r0.bottom > window.innerHeight - 44 || r0.left < 16 || r0.right > window.innerWidth - 16;
  if (outOfView && typeof node.scrollIntoView === 'function') {
    node.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    await wait(240);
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
  el.style.setProperty('--ah-move-ms', sp.moveMs + 'ms');
  el.classList.add('is-visible');
  el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  const tag = el.querySelector('.ah-tag');
  if (tag) {
    if (label) { tag.hidden = false; tag.innerHTML = esc(label); }
    else tag.hidden = true;
  }
  await wait(sp.moveMs + sp.settleMs);
}

async function clickRipple(el, targetEl = null, sp = WATCH_SPEED_PRESETS.medium, extraGlowEl = null) {
  if (!el) return;
  el.classList.add('is-clicking');
  targetEl?.classList?.add('ah-target-glow');
  extraGlowEl?.classList?.add('ah-target-glow');
  await wait(sp.clickMs);
  el.classList.remove('is-clicking');
  setTimeout(() => {
    targetEl?.classList?.remove('ah-target-glow');
    extraGlowEl?.classList?.remove('ah-target-glow');
  }, Math.max(520, sp.moveMs));
}

async function clickRealControl(handEl, targetEl, label, sp, { extraGlowEl = null, actuallyClick = true } = {}) {
  if (!targetEl || !isVisibleElement(targetEl)) return false;
  const pt = await scrollAndCenter(targetEl);
  if (!pt) return false;
  if (handEl) {
    await moveHand(handEl, pt.x, pt.y, label || '', sp);
    await clickRipple(handEl, pt.el, sp, extraGlowEl && extraGlowEl !== pt.el ? extraGlowEl : null);
  }
  if (actuallyClick) {
    if (pt.el.tagName === 'SUMMARY' && pt.el.parentElement?.tagName === 'DETAILS') {
      pt.el.parentElement.open = true;
    } else {
      pt.el.click();
    }
    await wait(handEl ? Math.max(120, sp.settleMs) : 90);
  }
  return true;
}

async function typeIntoRealInput(handEl, inputEl, text, { detailed = true, sp = WATCH_SPEED_PRESETS.medium, onPhase = null } = {}) {
  if (!inputEl) return false;
  const label = describeFieldLabel(inputEl) || inputEl.name || 'Alan';
  const pt = await scrollAndCenter(inputEl);
  if (handEl && pt) {
    onPhase?.(`${label} alanına yazılıyor`);
    await moveHand(handEl, pt.x, pt.y, `${label}`, sp);
    await clickRipple(handEl, pt.el, sp);
  }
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
  const chunk = full.length > 90 ? 4 : full.length > 40 ? 2 : 1;
  for (let i = chunk; i <= full.length; i += chunk) {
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
  navigate:              ['',           '',                         'Sayfaya geçiliyor']
};

function navSelectorForPage(targetPage, fallbackSel = '') {
  if (targetPage === 'projects') return '[data-action="project"]';
  if (targetPage) return `[data-page="${CSS.escape(targetPage)}"]`;
  return fallbackSel || '';
}

async function navigateVisibly(handEl, targetPage, navSel, { goPage, getCurrentPage, sp, onPhase, forceNav = false } = {}) {
  const curPage = typeof getCurrentPage === 'function' ? getCurrentPage() : '';
  const needNav = Boolean(navSel && (!targetPage || curPage !== targetPage || forceNav));
  if (!needNav && targetPage && curPage !== targetPage && typeof goPage === 'function') {
    goPage(targetPage);
    await wait(handEl ? sp.settleMs + 140 : 120);
    return;
  }
  if (!needNav) return;

  const navNode = document.querySelector(navSel);
  const pageTitle = PAGE_LABELS[targetPage] || navNode?.textContent?.trim() || 'Sayfa';
  if (handEl && navNode && isVisibleElement(navNode)) {
    const navPt = await scrollAndCenter(navNode);
    if (navPt) {
      onPhase?.(`${pageTitle} açılıyor`);
      await moveHand(handEl, navPt.x, navPt.y, `${pageTitle} açılıyor`, sp);
      await clickRipple(handEl, navPt.el, sp);
    }
  }
  if (targetPage && typeof goPage === 'function') {
    goPage(targetPage);
    await wait(handEl ? sp.settleMs + 150 : 120);
    onPhase?.(`${pageTitle} açıldı`);
  } else if (navNode && !targetPage && handEl) {
    navNode.click();
    await wait(sp.settleMs + 150);
  }
}

export async function performUiFill(params = {}, { handEl = null, goPage, getCurrentPage, detailed = true, speed = 'medium', onPhase = null } = {}) {
  const sp = speedOf(speed);
  const page = String(params.page || '').trim();
  if (page) {
    await navigateVisibly(handEl, page, navSelectorForPage(page), { goPage, getCurrentPage, sp, onPhase });
  }
  if (params.tab) {
    const tabEl = findClickableControl({ action: params.tab, label: params.tab });
    if (tabEl && !tabEl.classList.contains('selected') && !tabEl.classList.contains('is-active')) {
      onPhase?.(`${tabEl.textContent?.trim() || params.tab} sekmesine geçiliyor`);
      await clickRealControl(handEl, tabEl, tabEl.textContent?.trim() || 'Sekme', sp, { actuallyClick: true });
      await wait(140);
    }
  }
  if (params.openAction || params.openTrigger) {
    const triggerEl = findClickableControl({
      action: params.openAction || '',
      label: params.openTrigger || '',
      cardQuery: params.openCardQuery || ''
    });
    if (triggerEl) {
      const lbl = params.openTrigger || triggerEl.textContent?.trim() || 'Pencere açılıyor';
      onPhase?.(`${lbl} açılıyor`);
      await clickRealControl(handEl, triggerEl, lbl, sp, { actuallyClick: true });
      await waitForElement(() => document.querySelector('#modal[open] input:not([type="hidden"]), #modal[open] textarea, #modal[open] button[type="submit"], form.session-rename input'), 1400);
    }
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

    const inp = findFormField(root, fName);
    if (inp) {
      await typeIntoRealInput(handEl, inp, fVal, { detailed, sp, onPhase });
      filledCount++;
    }
  }

  let submitted = false;
  if (params.submit) {
    const subBtn = (params.submitLabel ? findClickableControl({ label: params.submitLabel }) : null)
      || root?.querySelector('button[type="submit"]:not([disabled])');
    if (subBtn && isVisibleElement(subBtn)) {
      onPhase?.('Kaydediliyor');
      await clickRealControl(handEl, subBtn, subBtn.textContent?.trim() || 'Kaydet', sp, { actuallyClick: true });
      await wait(240);
      submitted = true;
    }
  }
  return { ok: true, filledCount, submitted };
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
    return { uiHandled: true, resultMessage: msg };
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
      await clickRealControl(handEl, target, lbl, sp, { extraGlowEl: card, actuallyClick: true });
      return { uiHandled: true, resultMessage: `"${lbl}" butonuna tıkladım.` };
    }
    return { uiHandled: false };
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
      onPhase?.(`"${pName}" için onay veriliyor`);
      await clickRealControl(handEl, confirmBtn, 'Kaldır', sp, { actuallyClick: true });
      await wait(280);
      return { uiHandled: true, resultMessage: `"${pName}" projesini çalışma alanından kaldırdım.` };
    }
    return { uiHandled: false };
  }

  if (type === 'add_project') {
    const addBtn = document.querySelector('[data-action="projectEdit"]');
    if (!addBtn) return { uiHandled: false };
    onPhase?.('Proje ekle penceresini açıyorum');
    await clickRealControl(handEl, addBtn, 'Proje ekle', sp, { actuallyClick: true });
    const nameInp = await waitForElement(() => document.querySelector('#modal[open] input[name="name"]'), 1400);
    if (!nameInp) return { uiHandled: false };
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
        await clickRealControl(handEl, saveBtn, 'Kaydet', sp, { actuallyClick: true });
        await wait(280);
        return { uiHandled: true, resultMessage: `"${pr.name || pr.folder}" projesini çalışma alanına ekledim.` };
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
      await wait(140);
    }
    const createBtn = document.querySelector('[data-action="agent"]');
    if (!createBtn) return { uiHandled: false };
    onPhase?.('Ajan oluştur penceresini açıyorum');
    await clickRealControl(handEl, createBtn, 'Ajan oluştur', sp, { actuallyClick: true });
    const nameInp = await waitForElement(() => document.querySelector('#modal[open] #astNameInput, #modal[open] input[name="name"]'), 1600);
    if (!nameInp) return { uiHandled: false };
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
        await wait(140);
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
      await clickRealControl(handEl, saveBtn, saveBtn.textContent?.trim() || 'Oluştur', sp, { actuallyClick: true });
      await wait(300);
      return { uiHandled: true, resultMessage: `${pr.name || nameInp.value || 'Yeni'} ajanını oluşturdum ve kaydettim.` };
    }
    return { uiHandled: false };
  }

  if (type === 'create_team') {
    const tabBtn = document.querySelector('[data-action="teamsTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(handEl, tabBtn, 'Takımlar sekmesi', sp, { actuallyClick: true });
      await wait(140);
    }
    const createBtn = document.querySelector('[data-action="roomAdd"]');
    if (!createBtn) return { uiHandled: false };
    onPhase?.('Takım kur penceresini açıyorum');
    await clickRealControl(handEl, createBtn, 'Takım kur', sp, { actuallyClick: true });
    const nameInp = await waitForElement(() => document.querySelector('#modal[open] input[name="name"]'), 1500);
    if (!nameInp) return { uiHandled: false };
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
      await clickRealControl(handEl, saveBtn, saveBtn.textContent?.trim() || 'Oluştur', sp, { actuallyClick: true });
      await wait(300);
      return { uiHandled: true, resultMessage: `"${pr.name || nameInp.value || 'Yeni'}" takımını oluşturdum ve kaydettim.` };
    }
    return { uiHandled: false };
  }

  if (type === 'board_task') {
    const st = pr.status || 'Yapılacak';
    const trigger = document.querySelector(`.lane[data-lane="${CSS.escape(st)}"] .lane-add`) || document.querySelector('.board-new-btn, [data-action="task"]');
    if (!trigger) return { uiHandled: false };
    onPhase?.('Görev kartı penceresini açıyorum');
    await clickRealControl(handEl, trigger, `${st} + Kart`, sp, { actuallyClick: true });
    const descArea = await waitForElement(() => document.querySelector('#modal[open] textarea[name="description"]'), 1400);
    if (!descArea) return { uiHandled: false };
    const fullText = pr.title && pr.description && pr.description !== pr.title
      ? `${pr.title}\n\n${pr.description}`
      : (pr.title || pr.description || item.title || '');
    await typeIntoRealInput(handEl, descArea, fullText, { detailed, sp, onPhase });
    const saveBtn = document.querySelector('#modal[open] button[type="submit"]');
    if (saveBtn) {
      onPhase?.('Kartı kaydediyorum');
      await clickRealControl(handEl, saveBtn, saveBtn.textContent?.trim() || 'Kaydet', sp, { actuallyClick: true });
      await wait(300);
      return { uiHandled: true, resultMessage: `Görev panosundaki "${st}" sütununa "${pr.title || item.title}" kartını oluşturdum ve kaydettim.` };
    }
    return { uiHandled: false };
  }

  if (type === 'create_normal_chat') {
    const newSummary = document.querySelector('details.session-new > summary');
    if (!newSummary) return { uiHandled: false };
    onPhase?.('+ Yeni sohbet menüsünü açıyorum');
    await clickRealControl(handEl, newSummary, '+ Yeni', sp, { actuallyClick: true });
    const normBtn = await waitForElement(() => document.querySelector('details.session-new [data-action="newNormalChat"]'), 1000);
    if (!normBtn) return { uiHandled: false };
    onPhase?.('Yeni Normal Sohbet oluşturuyorum');
    await clickRealControl(handEl, normBtn, 'Normal Sohbet', sp, { actuallyClick: true });
    await wait(340);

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

  return { uiHandled: false };
}

export async function playAssistantHandStep(item, { goPage, getCurrentPage, speed = 'medium', mode = 'normal', onPhase = null } = {}) {
  const sp = speedOf(speed);
  const el = ensureHandEl();
  const act = item?.action || { type: 'checklist_only', params: {} };
  const pr = act.params || {};
  const mapped = ACTION_PAGE_MAP[act.type] || ACTION_PAGE_MAP.navigate;
  const targetPage = ['navigate', 'click_ui', 'fill_ui'].includes(act.type)
    ? String(pr.page || mapped[0] || '')
    : (mapped[0] || '');
  const navSel = navSelectorForPage(targetPage, mapped[1] || '');
  const stepHint = mapped[2] || item.title || 'İşlem hazırlanıyor';

  // Başlangıç konumu: maskotun üstünden yumuşakça çıksın
  const fab = centerOf('#smartAssistantWidget [data-asst-fab]');
  if (!el.classList.contains('is-visible')) {
    const sx = fab ? fab.x : window.innerWidth - 64;
    const sy = fab ? fab.y : window.innerHeight - 64;
    el.style.transition = 'none';
    el.style.transform = `translate3d(${sx}px, ${sy}px, 0)`;
    el.offsetHeight;
    el.style.transition = '';
  }

  // 1) Sol menüdeki ilgili sayfaya / kısayola yumuşakça kay ve tıkla
  await navigateVisibly(el, targetPage, navSel, {
    goPage,
    getCurrentPage,
    sp,
    onPhase,
    forceNav: act.type === 'navigate'
  });

  if (act.type === 'navigate') {
    await wait(sp.afterStepMs);
    return { uiHandled: false };
  }

  // 2) Detaylı modda (veya evrensel UI/form aksiyonlarında) gerçek UI pencere & form koreografisi
  const detailedRes = await executeDetailedChoreography(el, item, { goPage, getCurrentPage, sp, onPhase, mode });
  if (detailedRes?.uiHandled) return detailedRes;

  // 3) Normal mod: hızlı, öz ve nokta atışı sekme/buton tıklama + kısa önizleme
  if (['create_agent', 'update_agent', 'delete_agent'].includes(act.type)) {
    const tabBtn = document.querySelector('[data-action="peopleTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(el, tabBtn, 'Ajanlar sekmesi', sp, { actuallyClick: true });
      await wait(120);
    }
    if (act.type === 'create_agent') {
      const createBtn = document.querySelector('[data-action="agent"]');
      if (createBtn) await clickRealControl(el, createBtn, 'Ajan oluştur', sp, { actuallyClick: false });
      const summary = [pr.name || 'Yeni Ajan', pr.role || 'dev', pr.effort ? `efor: ${pr.effort}` : ''].filter(Boolean).join(' · ');
      await typePreview(el, 'Ajan:', summary, sp);
      return { uiHandled: false };
    }
  }

  if (['create_team', 'update_team', 'delete_team'].includes(act.type)) {
    const tabBtn = document.querySelector('[data-action="teamsTab"]');
    if (tabBtn && !tabBtn.classList.contains('selected')) {
      await clickRealControl(el, tabBtn, 'Takımlar sekmesi', sp, { actuallyClick: true });
      await wait(120);
    }
    if (act.type === 'create_team') {
      const createBtn = document.querySelector('[data-action="roomAdd"]');
      if (createBtn) await clickRealControl(el, createBtn, 'Takım kur', sp, { actuallyClick: false });
      await typePreview(el, 'Takım:', pr.name || item.title || 'Yeni Takım', sp);
      return { uiHandled: false };
    }
  }

  const { target, card, label: customHint } = resolveActionTarget(act, item);
  const label = customHint || stepHint;
  const actPt = target ? await scrollAndCenter(target) : null;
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
  }

  const previewText = pr.title || pr.newTitle || pr.newName || pr.name || pr.projectName || pr.command || pr.text || pr.pathQuery || (act.type === 'todos_to_board' ? 'To-Do List -> Yapılacak Kartı' : '') || '';
  if (previewText && !['navigate', 'replay_splash', 'run_operation', 'read_operation_output', 'click_ui', 'refresh_quotas', 'open_memory', 'open_notebook', 'remove_project'].includes(act.type)) {
    onPhase?.(`İçerik yazılıyor: ${String(previewText).slice(0, 60)}`);
    await typePreview(el, 'Yazılıyor:', previewText, sp);
    if (actPt) await clickRipple(el, actPt.el, sp, card && card !== actPt.el ? card : null);
  } else {
    await wait(sp.afterStepMs);
  }
  return { uiHandled: false };
}

export async function highlightAssistantResult(item, { speed = 'medium' } = {}) {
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
  const sp = speedOf(speed);
  const el = ensureHandEl();
  const pt = await scrollAndCenter(node);
  if (pt) {
    await moveHand(el, pt.x, pt.y, 'Tamamlandı', { ...sp, moveMs: Math.min(420, sp.moveMs), settleMs: 120 });
    node.classList.add('ah-target-glow');
    setTimeout(() => node.classList.remove('ah-target-glow'), 900);
  }
}

export function hideAssistantHand() {
  const el = document.getElementById('assistantGhostHand');
  if (!el) return;
  el.classList.remove('is-visible', 'is-clicking');
}

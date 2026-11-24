// Katman Akıllı Asistan Canlı Arayüz Okuyucu (DOM Inspector)
// Uygulamanın tüm 15 sayfasındaki ve açık modallardaki gerçek zamanlı arayüz öğelerini,
// butonları, sekmeleri, kartları, işlem durumlarını ve metinleri anlık olarak okuyup
// Akıllı Asistan bağlamına aktarır.

function normSpace(v) {
  return String(v || '').replace(/\s+/g, ' ').trim();
}

function clip(v, max = 100) {
  const t = normSpace(v);
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

export function isVisibleElement(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  if (el.hidden || el.closest('[hidden]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
  }
  return true;
}

function controlActionOf(el) {
  const d = el?.dataset || {};
  return d.action || d.tools || d.toolsTab || d.todo || d.scAct || d.mem || d.asst || d.opFilter || d.vscAct || d.share || d.create || d.astTab || d.roleCard || d.engCard || d.permMode || d.newSub || d.page || '';
}

export function describeFieldLabel(el) {
  if (!el) return '';
  let fromLabel = '';
  if (el.id && typeof document !== 'undefined') {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl) fromLabel = normSpace(lbl.textContent);
  }
  if (!fromLabel) {
    const wrap = el.closest?.('label, .field, .ast-field');
    const lblEl = wrap?.tagName === 'LABEL' ? wrap : wrap?.querySelector?.('label, span');
    if (lblEl) {
      const clone = lblEl.cloneNode(true);
      for (const inp of clone.querySelectorAll?.('input, textarea, select, button') || []) inp.remove();
      fromLabel = normSpace(clone.textContent);
    }
  }
  return clip(
    fromLabel
    || el.getAttribute?.('aria-label')
    || el.getAttribute?.('placeholder')
    || el.getAttribute?.('title')
    || el.name
    || el.id
    || '',
    60
  );
}

function controlLabelOf(el) {
  return clip(
    normSpace(el.textContent)
    || el.getAttribute('aria-label')
    || el.getAttribute('title')
    || el.getAttribute('placeholder')
    || controlActionOf(el),
    60
  );
}

function collectControls(root, limit = 44) {
  if (!root) return [];
  const out = [];
  const seen = new Set();
  const nodes = root.querySelectorAll('button, [role="button"], [role="tab"], summary, a[href], select, input[type="search"], input[type="text"]');
  for (const el of nodes) {
    if (out.length >= limit) break;
    if (!isVisibleElement(el)) continue;
    if (el.closest('#assistantRoot')) continue;
    const label = controlLabelOf(el);
    const action = controlActionOf(el);
    const id = el.dataset?.id || el.dataset?.opId || el.dataset?.noteId || el.dataset?.rel || el.dataset?.session || '';
    if (!label && !action) continue;
    const cardEl = el.closest('.operation-card, .taskcard, .agent-showcase-card, .engine-card, .tool-card, .record, .todo-row, .panel.card, .session-row');
    const cardName = cardEl ? clip(cardEl.querySelector('h2, h3, .taskcard-title, .todo-row-title, .session-title-clip')?.textContent || '', 42) : '';
    const key = `${cardName}|${label}|${action}|${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = { label };
    if (action) entry.action = action;
    if (id) entry.id = id;
    if (cardName && cardName !== label) entry.card = cardName;
    if (el.disabled) entry.disabled = true;
    const pressed = el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'page' || el.classList.contains('selected') || el.classList.contains('is-active') || el.classList.contains('active');
    if (pressed) entry.active = true;
    out.push(entry);
  }
  return out;
}

function collectFormFields(root, limit = 20) {
  if (!root) return [];
  const out = [];
  const seen = new Set();
  const nodes = root.querySelectorAll('input:not([type="hidden"]), textarea, select');
  for (const inp of nodes) {
    if (out.length >= limit) break;
    if (!isVisibleElement(inp)) continue;
    if (inp.closest('#assistantRoot')) continue;
    const name = inp.name || inp.id || '';
    const label = describeFieldLabel(inp);
    const key = `${name}|${label}|${inp.type || inp.tagName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = {
      name,
      ...(inp.id ? { id: inp.id } : {}),
      type: inp.tagName === 'SELECT' ? 'select' : (inp.tagName === 'TEXTAREA' ? 'textarea' : (inp.type || 'text')),
      label,
      value: inp.type === 'password' ? '***' : (inp.type === 'checkbox' || inp.type === 'radio' ? String(Boolean(inp.checked)) : clip(inp.value || '', 48))
    };
    if (inp.tagName === 'SELECT') {
      entry.options = [...inp.options].slice(0, 12).map(o => clip(o.textContent || o.value, 36)).filter(Boolean);
    }
    if (inp.readOnly) entry.readonly = true;
    if (inp.required) entry.required = true;
    out.push(entry);
  }
  return out;
}

function capturePageSpecificDetails(page, mainEl, termEl) {
  if (page === 'operations' && mainEl) {
    const cards = [...mainEl.querySelectorAll('.operation-card')].slice(0, 35).map(c => {
      const id = c.dataset.opId || '';
      const name = clip(c.querySelector('h2')?.textContent || '', 64);
      const command = clip(c.querySelector('.op-cmd-code')?.textContent || '', 90);
      const state = clip(c.querySelector('.op-status')?.textContent || c.dataset.opState || '', 30);
      const buttons = [...c.querySelectorAll('.op-card-actions button')].filter(isVisibleElement).map(b => controlLabelOf(b));
      const logEl = c.querySelector('[data-op-log]');
      const logTail = logEl && c.querySelector('[data-op-details]')?.open ? clip(logEl.textContent?.slice(-240) || '', 180) : '';
      return { id, name, command, state, buttons, ...(logTail ? { logTail } : {}) };
    });
    return { kind: 'operations', count: cards.length, items: cards };
  }

  if (page === 'office' && mainEl) {
    const floor = clip(mainEl.querySelector('#floorButton')?.textContent || '', 40);
    const caption = clip(mainEl.querySelector('#floorCaption')?.textContent || '', 40);
    const counter = clip(mainEl.querySelector('#officeCounter')?.textContent || '', 50);
    const viewMode = clip(mainEl.querySelector('.segment > button.selected')?.textContent || '', 30);
    const roomSel = mainEl.querySelector('#roomTeamSelect');
    const activeRoom = roomSel ? clip(roomSel.options?.[roomSel.selectedIndex]?.textContent || '', 48) : '';
    const roster = [...mainEl.querySelectorAll('#officeRail .person')].slice(0, 14).map(p => clip(p.textContent, 56));
    const liveCount = clip(mainEl.querySelector('#officeLiveCount')?.textContent || '', 24);
    return { kind: 'office', floor, caption, counter, viewMode, activeRoom, liveCount, roster };
  }

  if (page === 'agents' && mainEl) {
    const activeTab = clip(mainEl.querySelector('.page-seg button.selected, .page-seg [aria-selected="true"]')?.textContent || '', 36);
    const cards = [...mainEl.querySelectorAll('.agent-showcase-card, .grid-cards > .card')].slice(0, 24).map(c => ({
      name: clip(c.querySelector('h2')?.textContent || '', 48),
      meta: clip([...c.querySelectorAll('.badge, .agent-stage-status, .agent-stage-eng')].map(x => x.textContent).join(' · '), 70)
    }));
    return { kind: 'agents', activeTab, count: cards.length, items: cards };
  }

  if (page === 'tasks' && mainEl) {
    const lanes = [...mainEl.querySelectorAll('.lane[data-lane]')].map(l => ({
      lane: l.dataset.lane || '',
      count: Number(l.querySelector('.lane-count')?.textContent || 0),
      cards: [...l.querySelectorAll('.taskcard')].slice(0, 10).map(c => ({
        id: c.dataset.id || '',
        title: clip(c.querySelector('.taskcard-title')?.textContent || '', 60),
        assignee: clip(c.querySelector('.taskcard-assignee-name')?.textContent || '', 30),
        running: c.classList.contains('is-running')
      }))
    }));
    return { kind: 'tasks', lanes };
  }

  if (page === 'todo' && mainEl) {
    const rows = [...mainEl.querySelectorAll('.todo-row')].slice(0, 25).map(r => ({
      id: r.dataset.todoRow || '',
      title: clip(r.querySelector('.todo-row-title')?.textContent || '', 72),
      done: r.classList.contains('is-done'),
      category: clip(r.querySelector('.todo-cat-pill')?.textContent || '', 24),
      priority: clip(r.querySelector('.todo-prio-pill')?.textContent || '', 16)
    }));
    return { kind: 'todo', count: rows.length, items: rows };
  }

  if (page === 'chat' && mainEl) {
    const title = clip(mainEl.querySelector('.chat-header h2, .chat-header b, .chat-title')?.textContent || '', 60);
    const sessions = [...mainEl.querySelectorAll('#chatDirectory .session-row')].slice(0, 14).map(r => {
      const openBtn = r.querySelector('[data-action="openSession"]');
      return {
        name: clip(r.querySelector('.session-title-clip')?.textContent || r.textContent, 50),
        target: openBtn?.dataset?.target || '',
        id: openBtn?.dataset?.session || '',
        active: r.classList.contains('active')
      };
    });
    const newMenuOpen = Boolean(mainEl.querySelector('details.session-new')?.open);
    return { kind: 'chat', activeChat: title, newMenuOpen, visibleSessions: sessions };
  }

  if ((page === 'reports' || page === 'decisions') && mainEl) {
    const records = [...mainEl.querySelectorAll('.record')].slice(0, 18).map(r => ({
      id: r.dataset.recordId || '',
      title: clip(r.querySelector('h3')?.textContent || '', 72),
      meta: clip(r.querySelector('small.mono')?.textContent || '', 50),
      pending: r.classList.contains('is-pending'),
      actions: [...r.querySelectorAll('.record-actions button')].map(b => controlLabelOf(b)).filter(Boolean)
    }));
    return { kind: page, count: records.length, items: records };
  }

  if (page === 'files' && mainEl) {
    const activeFile = clip(mainEl.querySelector('#fileName, .vsc-file-path, .vsc-head-left')?.textContent || '', 80);
    const visibleFiles = [...mainEl.querySelectorAll('#fileStructure .vsc-file-row, #fileStructure details.treebranch > summary')].slice(0, 28).map(n => clip(n.dataset?.rel || n.textContent, 50));
    const stats = clip(mainEl.querySelector('#vscStatsPill')?.textContent || '', 70);
    return { kind: 'files', activeFile, stats, visibleFiles };
  }

  if (page === 'git' && mainEl) {
    const pills = [...mainEl.querySelectorAll('.page-bar .page-pill')].map(p => clip(p.textContent, 44));
    const files = [...mainEl.querySelectorAll('#gitBox .sc-file-row')].slice(0, 20).map(r => ({
      file: r.dataset.scFile || '',
      staged: r.dataset.staged === 'true',
      status: clip(r.querySelector('.sc-status-letter')?.textContent || '', 4)
    }));
    return { kind: 'git', pills, changedFiles: files };
  }

  if (page === 'terminal' && termEl) {
    const panes = [...termEl.querySelectorAll('.tw-pane, [data-pane-id]')].slice(0, 10).map(p => clip(p.querySelector('.tw-pane-title, .tw-tab-title')?.textContent || p.dataset.paneId || 'Terminal', 50));
    return { kind: 'terminal', panes };
  }

  if (page === 'motors' && mainEl) {
    const activeTab = clip(mainEl.querySelector('[data-tools-tab][aria-current="page"]')?.textContent || 'Motorlar', 32);
    const cards = [...mainEl.querySelectorAll('.engine-card, .tool-card, .grid-cards > .card')].slice(0, 20).map(c => ({
      name: clip(c.querySelector('h2')?.textContent || '', 48),
      badges: [...c.querySelectorAll('.badge, .tool-ver-pill')].slice(0, 5).map(b => clip(b.textContent, 32)),
      buttons: [...c.querySelectorAll('button')].filter(isVisibleElement).slice(0, 6).map(b => controlLabelOf(b)).filter(Boolean)
    }));
    return { kind: 'motors', activeTab, count: cards.length, items: cards };
  }

  if (page === 'about' && mainEl) {
    const version = clip(mainEl.querySelector('.ab-ver-pill')?.textContent || '', 24);
    const buttons = [...mainEl.querySelectorAll('button')].filter(isVisibleElement).map(b => controlLabelOf(b)).filter(Boolean);
    return { kind: 'about', version, buttons };
  }

  if (page === 'projects' && mainEl) {
    const cards = [...mainEl.querySelectorAll('.grid-cards > .card')].slice(0, 20).map(c => {
      const id = c.querySelector('[data-id]')?.dataset?.id || '';
      const buttons = [...c.querySelectorAll('button')].filter(isVisibleElement).map(b => controlLabelOf(b) || controlActionOf(b)).filter(Boolean);
      return {
        id,
        name: clip(c.querySelector('h2')?.textContent || '', 48),
        current: c.classList.contains('is-current-proj'),
        folder: clip(c.querySelector('.code')?.textContent || '', 80),
        buttons
      };
    });
    return { kind: 'projects', count: cards.length, items: cards };
  }

  return null;
}

export function captureLiveUiSnapshot({ page = '' } = {}) {
  if (typeof document === 'undefined') return null;
  const mainEl = document.getElementById('main');
  const termEl = document.getElementById('terminalPage');
  const modalEl = document.getElementById('modal');
  const crumb = clip(document.getElementById('crumb')?.textContent || '', 50);

  const modalOpen = Boolean(modalEl && modalEl.open);
  let modal = null;
  if (modalOpen) {
    const modalTitle = clip(modalEl.querySelector('#dialogTitle, h2, h3')?.textContent || 'Pencere', 60);
    const memRows = [...modalEl.querySelectorAll('.mem-row')].slice(0, 16).map(r => clip(r.querySelector('.mem-open b')?.textContent || r.textContent, 64));
    const noteRows = [...modalEl.querySelectorAll('.notebook-page-btn')].slice(0, 16).map(r => clip(r.textContent, 64));
    const tabs = [...modalEl.querySelectorAll('[role="tab"], [data-ast-tab], .todo-m-tab')].filter(isVisibleElement).slice(0, 10).map(t => ({
      label: clip(t.textContent, 36),
      action: controlActionOf(t),
      active: t.getAttribute('aria-selected') === 'true' || t.classList.contains('is-active')
    }));
    const inputs = collectFormFields(modalEl, 20);
    const submitBtn = modalEl.querySelector('button[type="submit"]');
    const submitLabel = submitBtn && isVisibleElement(submitBtn) ? clip(submitBtn.textContent, 40) : '';
    modal = {
      title: modalTitle,
      kind: modalEl.dataset?.kind || '',
      ...(submitLabel ? { submitLabel } : {}),
      ...(tabs.length ? { tabs } : {}),
      controls: collectControls(modalEl, 28),
      ...(memRows.length ? { memoryNotes: memRows } : {}),
      ...(noteRows.length ? { notebookPages: noteRows } : {}),
      ...(inputs.length ? { inputs } : {})
    };
  }

  const activeHost = page === 'terminal' ? termEl : mainEl;
  const activeTabs = [...(activeHost?.querySelectorAll('[aria-selected="true"], [aria-current="page"], [aria-pressed="true"], .page-seg .selected, .todo-seg .is-active') || [])]
    .filter(isVisibleElement)
    .slice(0, 8)
    .map(el => clip(el.textContent, 40))
    .filter(Boolean);

  const statusPills = [...(activeHost?.querySelectorAll('.page-pill, .board-stat-pill, #floorCaption, #officeCounter') || [])]
    .filter(isVisibleElement)
    .slice(0, 10)
    .map(el => clip(el.textContent, 50))
    .filter(Boolean);

  const details = capturePageSpecificDetails(page, mainEl, termEl);
  const controls = collectControls(modalOpen ? modalEl : activeHost, 40);
  const pageInputs = !modalOpen ? collectFormFields(activeHost, 12) : [];

  return {
    page,
    crumb,
    modalOpen,
    ...(modal ? { modal } : {}),
    ...(activeTabs.length ? { activeTabs } : {}),
    ...(statusPills.length ? { statusPills } : {}),
    ...(details ? { details } : {}),
    ...(pageInputs.length ? { inputs: pageInputs } : {}),
    controls
  };
}

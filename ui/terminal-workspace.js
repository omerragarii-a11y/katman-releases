import { activeTheme, activeThemeId, DEFAULT_THEME, onThemeChange } from './themes.js';
import { esc, icon, registry, modelsForEngine } from './shared.js';
import {
  collectPanes,
  findPane,
  findPaneBySession,
  splitNode,
  removeNode,
  replacePane
} from './terminal-tree.js';
import {
  computeTerminalClickMove,
  computeTerminalSelectionEdit,
  mouseEventToTerminalCell
} from './terminal-edit.js';

const PERMISSION_MODES = [
  { label: 'auto mode on', cls: 'tw-tel-amber' },
  { label: 'bypass permissions on', cls: 'tw-tel-rose' },
  { label: 'ask before edits', cls: 'tw-tel-sky' }
];

const QUICK_PROMPTS = [
  { title: 'Değişiklikleri incele', text: 'Tüm değişiklikleri incele, hata varsa düzelt ve kısa özet çıkar' },
  { title: 'Testleri çalıştır', text: 'Projede ilgili testleri çalıştır ve başarısız olanları düzelt' },
  { title: 'Git durumunu özetle', text: 'git status' },
  { title: 'Son hatayı ayıkla', text: 'Son karşılaşılan hatanın kök nedenini bul ve çözüm öner' }
];

const AGENT_META = {
  claude: { name: 'Claude Code', short: 'Claude', dot: '#34d399', tone: 'orange' },
  codex: { name: 'Codex', short: 'Codex', dot: '#34d399', tone: 'emerald' },
  gemini: { name: 'Antigravity', short: 'Antigravity', dot: '#38bdf8', tone: 'sky' },
  opencode: { name: 'OpenCode', short: 'OpenCode', dot: '#c4b5fd', tone: 'violet' },
  powershell: { name: 'PowerShell', short: 'PS', dot: '#bef264', tone: 'zinc' },
  cmd: { name: 'Komut İstemi', short: 'CMD', dot: '#a1a1aa', tone: 'zinc' },
  node: { name: 'Node.js', short: 'Node', dot: '#86efac', tone: 'emerald' }
};

function effortLabel(effort) {
  return {
    '': 'Oto efor',
    low: 'Düşük efor',
    medium: 'Orta efor',
    high: 'Yüksek efor',
    xhigh: 'Çok yüksek',
    max: 'Maks efor',
    ultra: 'Ultra efor'
  }[effort || ''] || effort;
}

const DEFAULT_TERMINAL_THEME = {
  background: '#0c0f0c',
  foreground: '#e4e8e4',
  cursor: '#bef264',
  cursorAccent: '#090b09',
  selectionBackground: 'rgba(190, 242, 100, 0.24)',
  black: '#111511',
  red: '#fb7185',
  green: '#4ade80',
  yellow: '#fcd34d',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#38bdf8',
  white: '#e4e8e4',
  brightBlack: '#52525b',
  brightRed: '#fda4af',
  brightGreen: '#bef264',
  brightYellow: '#fde68a',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#7dd3fc',
  brightWhite: '#ffffff'
};

function terminalTheme() {
  if (activeThemeId() === DEFAULT_THEME) return DEFAULT_TERMINAL_THEME;
  const theme = activeTheme();
  const light = theme.mode === 'light';
  const ansi = light ? {
    black: '#24282d', red: '#a62040', green: '#24672d', yellow: '#80500b',
    blue: '#244bab', magenta: '#71308c', cyan: '#096276', white: '#4c5662',
    brightBlack: '#586271', brightRed: '#872039', brightGreen: '#185e28',
    brightYellow: '#694205', brightBlue: '#1c468e', brightMagenta: '#5b2474',
    brightCyan: '#075569', brightWhite: theme.ink
  } : DEFAULT_TERMINAL_THEME;
  return {
    ...ansi, background: theme.bg, foreground: theme.ink,
    cursor: theme.accent, cursorAccent: theme.bg,
    selectionBackground: theme.accent + '45', brightGreen: light ? ansi.brightGreen : '#86efac'
  };
}

const AI_LAUNCH_KEYS = new Set(['claude', 'codex', 'gemini', 'opencode']);
const isAiLaunch = key => AI_LAUNCH_KEYS.has(key);

function shortPath(full) {
  if (!full) return '';
  return String(full).replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~');
}

function metaFor(pane, session) {
  const key = session?.engine || pane.engine || session?.profile || pane.profile || 'powershell';
  const base = AGENT_META[key] || { name: session?.label || pane.title || 'PowerShell', short: 'Shell', dot: '#bef264', tone: 'zinc' };
  return {
    key,
    name: session?.label || pane.title || base.name,
    short: base.short,
    dot: base.dot,
    tone: base.tone
  };
}

export function createTerminalWorkspace({ container, api, toast, errorMsg, isVisible }) {
  let paneSeq = 1;
  let wsSeq = 1;
  const genPaneId = () => `pane-${paneSeq++}`;
  const genWsId = () => `ws-${wsSeq++}`;

  const views = new Map(); // sessionId -> { host, terminal }
  onThemeChange(() => {
    for (const {terminal} of views.values()) terminal.options.theme = terminalTheme();
  });
  const buffers = new Map(); // sessionId -> buffered pty output
  const pendingGrids = new Map(); // sessionId -> { cols, rows }
  const dirCache = new Map(); // relPath -> entries[]
  const expandedDirs = new Set(['']);

  let appState = null;
  let shellMounted = false;
  let userClosedAll = false;
  let resizeObserver = null;
  let fitFrame = 0;
  let gitPollTimer = null;
  let speechRec = null;
  let ctrlXPending = false;
  let ctrlXTimer = null;

  const ui = {
    sidebarOpen: true,
    sidebarTab: 'tree', // 'tree' | 'files'
    gitDrawerOpen: false,
    richInput: false,
    remoteActive: false,
    micRecording: false,
    maximizedPaneId: null,
    selectedLaunch: 'claude',
    selectedModel: '',
    modelByEngine: {},
    selectedEffort: '',
    contextPaneId: null,
    selectedDiffFile: '',
    selectedDiffText: '',
    paletteOpen: false,
    paletteIdx: 0,
    remoteOpen: false,
    termCwd: null,
    workspaces: [],
    activeWorkspaceId: null,
    git: {
      isRepo: false,
      branch: '',
      branches: [],
      filesCount: 0,
      added: 0,
      removed: 0,
      changedFiles: []
    }
  };

  const cwdPop = {
    open: false,
    current: '',
    parent: null,
    isDrives: false,
    dirs: [],
    query: '',
    selectedIdx: 0,
    loading: false,
    error: ''
  };

  const currentTermCwd = () => ui.termCwd || appState?.project || '';
  const isCustomCwd = () => Boolean(ui.termCwd && appState?.project && ui.termCwd !== appState.project);

  function makePaneRecord(sessionId, opts = {}) {
    return {
      type: 'pane',
      id: genPaneId(),
      sessionId,
      engine: opts.engine || '',
      model: opts.model || '',
      profile: opts.profile || (opts.engine ? '' : 'powershell'),
      effort: opts.effort || '',
      title: opts.title || 'PowerShell',
      cwd: opts.cwd || currentTermCwd(),
      permissionIdx: 0,
      pluginOpen: false,
      inputText: '',
      history: [],
      historyIdx: -1
    };
  }

  function ensureInitialWorkspace() {
    if (ui.workspaces.length || userClosedAll) return;
    const p = makePaneRecord('shell', { profile: 'powershell', title: 'PowerShell' });
    const ws = { id: genWsId(), name: 'PowerShell', root: p, activePaneId: p.id };
    ui.workspaces.push(ws);
    ui.activeWorkspaceId = ws.id;
  }

  function activeWorkspace() {
    ensureInitialWorkspace();
    return ui.workspaces.find(w => w.id === ui.activeWorkspaceId) || ui.workspaces[0] || null;
  }

  function activePane() {
    const ws = activeWorkspace();
    if (!ws) return null;
    const found = findPane(ws.root, ws.activePaneId);
    if (found) return found;
    const all = collectPanes(ws.root);
    if (all[0]) {
      ws.activePaneId = all[0].id;
      return all[0];
    }
    return null;
  }

  function findSession(sessionId) {
    return (appState?.terminals || []).find(t => t.id === sessionId) || null;
  }

  function measurePaneGrid(targetPaneId = null, splitDir = null) {
    let cellW = 7.82, cellH = 17.0;
    for (const { terminal } of views.values()) {
      const dim = terminal._core?._renderService?.dimensions?.css?.cell;
      if (dim?.width > 2 && dim?.height > 4) { cellW = dim.width; cellH = dim.height; break; }
    }
    const targetCard = targetPaneId ? container.querySelector(`.tw-pane-card[data-pane-id="${targetPaneId}"] .tw-xterm-host`) : null;
    const stageEl = container.querySelector('#terminal');
    let w = targetCard?.clientWidth || (stageEl ? Math.max(240, stageEl.clientWidth - 34) : 960);
    let h = targetCard?.clientHeight || (stageEl ? Math.max(180, stageEl.clientHeight - 108) : 520);
    if (splitDir === 'row') w = Math.max(160, Math.floor((w - 14) / 2));
    if (splitDir === 'col') h = Math.max(120, Math.floor((h - 90) / 2));
    return {
      cols: Math.max(40, Math.min(300, Math.floor((w - 10) / cellW))),
      rows: Math.max(10, Math.min(120, Math.floor((h - 2) / cellH)))
    };
  }

  function ensureXterm(sessionId) {
    if (views.has(sessionId)) return views.get(sessionId);
    const grid = pendingGrids.get(sessionId);
    pendingGrids.delete(sessionId);
    const host = document.createElement('div');
    host.className = 'tw-xterm-host';
    host.dataset.session = sessionId;
    const isWin = /Windows/i.test(navigator.userAgent);
    const terminal = new window.Terminal({
      cols: grid?.cols || 120,
      rows: grid?.rows || 32,
      windowsPty: isWin ? { backend: 'conpty', buildNumber: 22621 } : undefined,
      fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.28,
      scrollback: 5000,
      scrollOnUserInput: true,
      smoothScrollDuration: 0,
      cursorBlink: true,
      theme: terminalTheme()
    });
    // Fare ile tek tıkta aktif istem satırında imleci tıklanan konuma (kelime sağı dahil) taşı
    let clickStart = null;
    host.addEventListener('mousedown', ev => {
      if (ev.button !== 0 || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.metaKey || ev.detail > 1) {
        clickStart = null;
        return;
      }
      clickStart = { x: ev.clientX, y: ev.clientY, t: Date.now() };
    });
    host.addEventListener('mouseup', ev => {
      const down = clickStart;
      clickStart = null;
      if (!down || ev.button !== 0 || ev.detail > 1) return;
      if (ev.ctrlKey || ev.shiftKey || ev.altKey || ev.metaKey) return;
      if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 4) return;
      if (Date.now() - down.t > 450) return;
      if (usesNativeTerminalInput(terminal)) return;
      const clientX = ev.clientX;
      const clientY = ev.clientY;
      setTimeout(() => {
        if (!host.isConnected || usesNativeTerminalInput(terminal) || terminal.hasSelection()) return;
        const buf = terminal.buffer?.active;
        if (!buf || buf.viewportY !== buf.baseY) return;
        const cell = mouseEventToTerminalCell(terminal, host, { clientX, clientY });
        if (!cell) return;
        const seq = computeTerminalClickMove(terminal, cell.absRow, cell.col);
        if (seq) {
          void api('termwrite', { id: sessionId, data: seq }).catch(e => toast(errorMsg(e)));
        }
        terminal.focus();
      }, 0);
    });
    terminal.attachCustomKeyEventHandler(ev => {
      if (usesNativeTerminalInput(terminal)) return true;
      if (ev.key === 'Enter' && ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
        if (ev.type === 'keydown' && !ev.isComposing) {
          ev.preventDefault();
          const sess = findSession(sessionId);
          const isPsShell = !sess?.engine && (!sess?.profile || sess.profile === 'powershell');
          const seq = isPsShell ? '\x1b[13;28;13;1;16;1_\x1b[13;28;13;0;16;0_' : '\n';
          void api('termwrite', { id: sessionId, data: seq }).catch(e => toast(errorMsg(e)));
        }
        return false;
      }
      if (ev.type !== 'keydown') return true;
      const k = ev.key.toLowerCase();
      if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ['k', 'b', 'g'].includes(k)) return false;
      if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ['d', 'e'].includes(k)) return false;
      // Fareyle seçili istem metnini Backspace / Delete veya yeni karakterle doğrudan sil / değiştir
      if (!ev.isComposing && !ev.ctrlKey && !ev.altKey && !ev.metaKey && terminal.hasSelection()) {
        const isDel = ev.key === 'Backspace' || ev.key === 'Delete';
        const isChar = !isDel && ev.key.length === 1;
        if (isDel || isChar) {
          const seq = computeTerminalSelectionEdit(terminal, terminal.getSelectionPosition(), isChar ? ev.key : '');
          if (seq) {
            ev.preventDefault();
            terminal.clearSelection();
            void api('termwrite', { id: sessionId, data: seq }).catch(e => toast(errorMsg(e)));
            return false;
          }
        }
      }
      return true;
    });
    terminal.onData(data => {
      if (data) void api('termwrite', { id: sessionId, data }).catch(e => toast(errorMsg(e)));
    });
    const entry = { host, terminal, opened: false, ptyGrid: grid || null };
    views.set(sessionId, entry);
    return entry;
  }

  function usesNativeTerminalInput(terminal) {
    const mouse = terminal?.modes?.mouseTrackingMode;
    return terminal?.buffer?.active?.type === 'alternate' || Boolean(mouse && mouse !== 'none');
  }

  function scheduleFit() {
    if (fitFrame) return;
    fitFrame = requestAnimationFrame(() => {
      fitFrame = 0;
      fitAll();
    });
  }

  function fitAll() {
    if (!isVisible()) return;
    for (const [id, entry] of views) {
      const { host, terminal } = entry;
      if (!host.isConnected || !host.clientWidth || !host.clientHeight) continue;
      if (!entry.opened) {
        terminal.open(host);
        entry.opened = true;
        resizeObserver?.observe(host);
      }
      const dim = terminal._core?._renderService?.dimensions?.css?.cell;
      if (!dim?.width || !dim?.height) continue;
      const cols = Math.max(16, Math.min(500, Math.floor((host.clientWidth - 10) / dim.width)));
      const rows = Math.max(4, Math.min(200, Math.floor((host.clientHeight - 2) / dim.height)));
      if (terminal.cols !== cols || terminal.rows !== rows) terminal.resize(cols, rows);
      if (entry.ptyGrid?.cols !== cols || entry.ptyGrid?.rows !== rows) {
        const grid = { cols, rows };
        entry.ptyGrid = grid;
        void api('termsize', { id, ...grid }).catch(() => {
          if (entry.ptyGrid === grid) entry.ptyGrid = null;
        });
      }
      if (buffers.has(id)) {
        terminal.write(buffers.get(id));
        buffers.delete(id);
      }
    }
  }

  function focusActive() {
    const pane = activePane();
    if (!pane) return;
    requestAnimationFrame(() => {
      if (ui.richInput) {
        const ta = container.querySelector(`textarea[data-pane-input="${pane.id}"]`);
        if (ta) { ta.focus(); return; }
      }
      views.get(pane.sessionId)?.terminal.focus();
    });
  }

  async function spawnBackendSession(launchKey, effort = '', model = '', grid = null) {
    const cwd = currentTermCwd();
    const { cols, rows } = grid || measurePaneGrid();
    if (isAiLaunch(launchKey)) {
      const chosenModel = model || '';
      const id = await api('termAgent', { engine: launchKey, model: chosenModel, effort, cwd, cols, rows });
      pendingGrids.set(id, { cols, rows });
      return { sessionId: id, engine: launchKey, model: chosenModel, effort, profile: '', cwd, title: (registry[launchKey]?.name || launchKey) + (effort ? ' · ' + effort : '') };
    }
    const profile = ['powershell', 'cmd', 'node'].includes(launchKey) ? launchKey : 'powershell';
    const id = await api('termNew', { profile, cwd, cols, rows });
    pendingGrids.set(id, { cols, rows });
    const title = AGENT_META[profile]?.name || 'PowerShell';
    return { sessionId: id, engine: '', model: '', effort: '', profile, cwd, title };
  }

  async function splitPaneAction(targetPaneId, direction = 'row', launchKey = null) {
    try {
      const key = launchKey || ui.selectedLaunch || 'powershell';
      const ws = activeWorkspace();
      if (!ws) return createWorkspaceAction(key);
      const target = findPane(ws.root, targetPaneId) || activePane();
      if (!target) return createWorkspaceAction(key);
      const mod = isAiLaunch(key) ? (key === ui.selectedLaunch ? ui.selectedModel : (ui.modelByEngine[key] || '')) : '';
      const eff = isAiLaunch(key) && key === ui.selectedLaunch ? (ui.selectedEffort || '') : '';
      const grid = measurePaneGrid(target.id, direction);
      const created = await spawnBackendSession(key, eff, mod, grid);
      const nextPane = makePaneRecord(created.sessionId, created);
      ws.root = splitNode(ws.root, target.id, direction, nextPane);
      ws.activePaneId = nextPane.id;
      ui.maximizedPaneId = null;
      appState = await api('state');
      renderAll();
      requestAnimationFrame(() => { fitAll(); focusActive(); });
      toast(`${created.title} ${direction === 'row' ? 'sağa' : 'aşağı'} bölündü.`);
    } catch (err) {
      toast(errorMsg(err));
    }
  }

  function nextWorkspaceTitle(baseTitle) {
    const base = String(baseTitle || 'Terminal').trim();
    const used = new Set(ui.workspaces.map(w => w.name));
    if (!used.has(base)) return base;
    let n = 2;
    while (used.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  async function launchInActiveOrSplit(splitRight = false) {
    const key = ui.selectedLaunch || 'claude';
    const mod = isAiLaunch(key) ? (ui.selectedModel || '') : '';
    const eff = isAiLaunch(key) ? (ui.selectedEffort || '') : '';
    const active = activePane();
    if (splitRight && active) {
      return splitPaneAction(active.id, 'row', key);
    }
    try {
      userClosedAll = false;
      const created = await spawnBackendSession(key, eff, mod);
      const nextPane = makePaneRecord(created.sessionId, created);
      const newWs = { id: genWsId(), name: nextWorkspaceTitle(created.title), root: nextPane, activePaneId: nextPane.id };
      ui.workspaces.push(newWs);
      ui.activeWorkspaceId = newWs.id;
      ui.maximizedPaneId = null;
      appState = await api('state');
      renderAll();
      requestAnimationFrame(() => { fitAll(); focusActive(); });
      toast(`${newWs.name} yeni sekmede başlatıldı.`);
    } catch (err) {
      toast(errorMsg(err));
    }
  }

  async function createWorkspaceAction(launchKey = 'powershell') {
    try {
      userClosedAll = false;
      const mod = isAiLaunch(launchKey) ? (launchKey === ui.selectedLaunch ? ui.selectedModel : (ui.modelByEngine[launchKey] || '')) : '';
      const eff = isAiLaunch(launchKey) && launchKey === ui.selectedLaunch ? (ui.selectedEffort || '') : '';
      const created = await spawnBackendSession(launchKey, eff, mod);
      const pane = makePaneRecord(created.sessionId, created);
      const ws = { id: genWsId(), name: nextWorkspaceTitle(created.title), root: pane, activePaneId: pane.id };
      ui.workspaces.push(ws);
      ui.activeWorkspaceId = ws.id;
      ui.maximizedPaneId = null;
      appState = await api('state');
      renderAll();
      requestAnimationFrame(() => { fitAll(); focusActive(); });
    } catch (err) {
      toast(errorMsg(err));
    }
  }

  function disposeSessionView(sessionId) {
    const v = views.get(sessionId);
    if (v) {
      resizeObserver?.unobserve(v.host);
      v.terminal.dispose();
      v.host.remove();
      views.delete(sessionId);
    }
    buffers.delete(sessionId);
  }

  async function closePaneAction(targetPaneId) {
    try {
      const ws = activeWorkspace();
      if (!ws) return;
      const target = findPane(ws.root, targetPaneId);
      if (!target) return;
      const all = collectPanes(ws.root);

      if (all.length <= 1) {
        return closeWorkspaceAction(ws.id);
      }

      await api('termClose', { id: target.sessionId });
      disposeSessionView(target.sessionId);
      ws.root = removeNode(ws.root, target.id);
      if (ui.maximizedPaneId === target.id) ui.maximizedPaneId = null;
      const remaining = collectPanes(ws.root);
      if (!findPane(ws.root, ws.activePaneId) && remaining.length) {
        ws.activePaneId = remaining[remaining.length - 1].id;
      }
      appState = await api('state');
      renderAll();
      requestAnimationFrame(() => { fitAll(); focusActive(); });
      toast('Bölme kapatıldı.');
    } catch (err) {
      toast(errorMsg(err));
    }
  }

  async function closeWorkspaceAction(wsId) {
    const idx = ui.workspaces.findIndex(w => w.id === wsId);
    if (idx === -1) return;
    try {
      const panesToClose = collectPanes(ui.workspaces[idx].root);
      for (const p of panesToClose) {
        await api('termClose', { id: p.sessionId }).catch(() => { });
        disposeSessionView(p.sessionId);
      }
      ui.workspaces.splice(idx, 1);
      if (ui.workspaces.length === 0) {
        userClosedAll = true;
        ui.activeWorkspaceId = null;
      } else if (ui.activeWorkspaceId === wsId) {
        ui.activeWorkspaceId = ui.workspaces[Math.max(0, idx - 1)].id;
      }
      ui.maximizedPaneId = null;
      appState = await api('state');
      renderAll();
      requestAnimationFrame(() => { fitAll(); focusActive(); });
      if (ui.workspaces.length === 0) toast('Tüm terminaller kapatıldı.');
    } catch (err) {
      toast(errorMsg(err));
    }
  }

  async function refreshGitSummary() {
    if (!isVisible()) return;
    try {
      const data = await api('termGitSummary', { cwd: currentTermCwd() });
      if (data) {
        ui.git = data;
        updateGitUI();
      }
    } catch { }
  }

  async function loadDir(rel = '') {
    try {
      const entries = await api('termTree', { cwd: currentTermCwd(), rel });
      dirCache.set(rel, entries || []);
      renderFileExplorer();
    } catch { }
  }

  function insertTextIntoActive(text, submit = false) {
    const pane = activePane();
    if (!pane) return;
    if (ui.richInput && !submit) {
      const ta = container.querySelector(`textarea[data-pane-input="${pane.id}"]`);
      if (ta) {
        const next = (ta.value ? ta.value + ' ' : '') + text + ' ';
        ta.value = next;
        pane.inputText = next;
        autoResizeTextarea(ta);
        ta.focus();
        return;
      }
    }
    void api('termwrite', { id: pane.sessionId, data: submit ? text + '\r' : text + ' ' }).catch(e => toast(errorMsg(e)));
    views.get(pane.sessionId)?.terminal.focus();
  }

  function executeRichCommand(pane, rawText) {
    const text = String(rawText || '').trim();
    if (!text) return;
    pane.history.push(text);
    pane.historyIdx = -1;
    pane.inputText = '';

    if (text === '/clear' || text === 'clear' || text === 'cls') {
      views.get(pane.sessionId)?.terminal.clear();
      void api('termwrite', { id: pane.sessionId, data: 'clear\r' }).catch(() => { });
      renderStage();
      focusActive();
      return;
    }
    if (text === '/split-right') {
      void splitPaneAction(pane.id, 'row');
      return;
    }
    if (text === '/split-down') {
      void splitPaneAction(pane.id, 'col');
      return;
    }
    if (text === '/remote-control') {
      openRemoteModal();
      return;
    }

    // Gerçek PTY oturumuna gönder (çok satırlı girdiler satır sonunu korur)
    const normalized = text.replace(/\r\n/g, '\n');
    void api('termwrite', { id: pane.sessionId, data: normalized + '\r' }).catch(e => toast(errorMsg(e)));
    const ta = container.querySelector(`textarea[data-pane-input="${pane.id}"]`);
    if (ta) {
      ta.value = '';
      autoResizeTextarea(ta);
    }
  }

  /* =========================================================================
     SKELETON DOM KURULUMU (Bir kez kurulur, iç kısımlar güncellenir)
     ========================================================================= */
  function mountShell() {
    if (shellMounted) return;
    shellMounted = true;

    container.innerHTML = `
      <header class="tw-header">
        <div class="tw-header-tabs">
          <button type="button" id="twToggleSidebar" class="tw-icon-btn is-active" title="Ajan Ağacı & Dosya Gezgini (Ctrl+B)" aria-label="Kenar çubuğu">${icon('panel-left')}</button>
          <div class="tw-tabs-wrap">
            <div id="twTabsRail" class="tw-tabs-rail"></div>
            <button type="button" id="twNewWs" class="tw-add-ws-btn" title="Yeni Terminal Sekmesi Aç (PowerShell)" aria-label="Yeni terminal sekmesi">${icon('plus')}</button>
          </div>
          <div class="tw-tabs-meta">
            <button type="button" id="twOpenPalette" class="tw-search-trigger" title="Komut Paleti & Arama (Ctrl+K)">
              <span class="tw-search-trigger-left">${icon('search')}<span>Ara</span></span>
              <kbd class="tw-kbd">Ctrl K</kbd>
            </button>
            <button type="button" id="twTopDiff" class="tw-diff-badge" title="Commit Edilmemiş Değişiklikleri Gör">
              <span class="tw-diff-pm">±</span>
              <span id="twTopAdd" class="tw-diff-add">+0</span>
              <span id="twTopDel" class="tw-diff-del">-0</span>
            </button>
          </div>
        </div>

        <div class="tw-header-tools">
          <div class="tw-capsule tw-launch-capsule" title="Ajan CLI motorunu, modelini ve eforunu seçip yeni sekmede başlat">
            <button type="button" id="twQuickAiSplit" class="tw-spark-btn" title="Aktif bölmenin yanına seçili AI ajanını böl">${icon('sparkles')}</button>
            <select id="twLaunchSelect" class="tw-select tw-select-engine" aria-label="Ajan veya kabuk"></select>
            <select id="twModelSelect" class="tw-select tw-select-model" aria-label="Model seçimi" hidden></select>
            <select id="twEffortSelect" class="tw-select tw-select-effort" aria-label="Efor düzeyi"></select>
            <button type="button" id="twLaunchBtn" class="tw-launch-btn" title="Yeni sekmede başlat (Shift+Tık: Yanına bölerek aç)">${icon('play')}<span>Başlat</span></button>
          </div>

          <div class="tw-capsule">
            <button type="button" id="twSplitRight" class="tw-tool-btn" title="Sağa Böl (Ctrl+Shift+D)" aria-label="Sağa böl">${icon('columns-2')}</button>
            <button type="button" id="twSplitDown" class="tw-tool-btn" title="Aşağı Böl (Ctrl+Shift+E)" aria-label="Aşağı böl">${icon('rows-2')}</button>
            <details id="twProfilePop" class="tw-profile-pop">
              <summary title="Kabuk ve Ajan Profilleri">${icon('sliders-horizontal')}<span>Profiller</span></summary>
              <div class="tw-dropdown-menu" id="twProfileMenu">
                <div class="tw-dropdown-title">Kabuk Profilleri</div>
                <button type="button" data-tw-profile="powershell"><span>${icon('terminal')} PowerShell</span><span class="tw-ctx-hint">Yeni</span></button>
                <button type="button" data-tw-profile="cmd"><span>${icon('square-terminal')} Komut İstemi</span><span class="tw-ctx-hint">Yeni</span></button>
                <button type="button" data-tw-profile="node"><span>${icon('code')} Node.js</span><span class="tw-ctx-hint">Yeni</span></button>
                <div class="tw-ctx-divider"></div>
                <div class="tw-dropdown-title">AI Ajan Profilleri</div>
                <button type="button" data-tw-profile="claude"><span>● Claude Code</span><span class="tw-ctx-hint">CLI</span></button>
                <button type="button" data-tw-profile="codex"><span>◈ Codex</span><span class="tw-ctx-hint">CLI</span></button>
                <button type="button" data-tw-profile="gemini"><span>✦ Antigravity</span><span class="tw-ctx-hint">CLI</span></button>
                <button type="button" data-tw-profile="opencode"><span>◆ OpenCode</span><span class="tw-ctx-hint">CLI</span></button>
              </div>
            </details>
            <button type="button" id="twCopySel" class="tw-tool-btn" title="Seçili Metni Kopyala" aria-label="Seçimi kopyala">${icon('copy')}</button>
            <button type="button" id="twMaxPane" class="tw-tool-btn" title="Aktif Bölmeyi Odakla / Geri Al" aria-label="Odak modu">${icon('maximize-2')}</button>
          </div>
        </div>
      </header>

      <div class="tw-body">
        <aside id="twSidebar" class="tw-sidebar">
          <div class="tw-sidebar-tabs">
            <button type="button" data-tw-stab="tree" class="tw-sidebar-tab is-active">${icon('git-branch')}<span>Ajan Ağacı</span></button>
            <button type="button" data-tw-stab="files" class="tw-sidebar-tab">${icon('folder-open')}<span>Dosyalar</span></button>
          </div>

          <div id="twPanelTree" class="tw-sidebar-panel">
            <div class="tw-sec-head">
              <span class="tw-sec-label">Aktif Grup Hiyerarşisi</span>
              <button type="button" id="twTreeAddAi" class="tw-mini-lime-btn" title="Gruba Yeni AI Bölmesi Ekle">+ AI Böl</button>
            </div>
            <div id="twTreeContainer" class="tw-tree-root"></div>

            <div class="tw-quick-spawn-wrap">
              <span class="tw-sec-label" style="padding:0 4px">Yanına Hızlı Ekle</span>
              <div class="tw-quick-spawn-grid">
                <button type="button" data-tw-spawn="claude" class="tw-spawn-card">
                  <span class="tw-spawn-title" style="color:var(--tw-orange)">● Claude</span>
                  <span class="tw-spawn-sub">Claude Code</span>
                </button>
                <button type="button" data-tw-spawn="gemini" data-tone="sky" class="tw-spawn-card">
                  <span class="tw-spawn-title" style="color:var(--tw-sky)">✦ Antigravity</span>
                  <span class="tw-spawn-sub">Google CLI</span>
                </button>
                <button type="button" data-tw-spawn="codex" data-tone="emerald" class="tw-spawn-card">
                  <span class="tw-spawn-title" style="color:var(--tw-emerald)">◈ Codex</span>
                  <span class="tw-spawn-sub">OpenAI CLI</span>
                </button>
                <button type="button" data-tw-spawn="powershell" class="tw-spawn-card">
                  <span class="tw-spawn-title" style="color:var(--tw-zinc-200)">›_ Shell</span>
                  <span class="tw-spawn-sub">PowerShell</span>
                </button>
              </div>
            </div>
          </div>

          <div id="twPanelFiles" class="tw-sidebar-panel" hidden>
            <div class="tw-sec-head">
              <span id="twFilesProject" class="tw-sec-label" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Proje</span>
              <span id="twFilesModCount" style="font-size:10px;font-family:var(--mono);color:var(--tw-amber)">0 mod</span>
            </div>
            <div id="twFileList" class="tw-file-list"></div>
          </div>

          <div class="tw-sidebar-foot">
            <span class="tw-sidebar-foot-left">
              <span class="tw-pane-dot tw-pulse" style="width:7px;height:7px"></span>
              <span id="twSidebarCount">1 aktif bölme</span>
            </span>
            <span style="font-family:var(--mono);font-size:10px;color:var(--tw-zinc-500)">Electron PTY</span>
          </div>
        </aside>

        <main id="terminal" class="tw-stage"></main>

        <aside id="twGitDrawer" class="tw-git-drawer" hidden>
          <div class="tw-drawer-head">
            <div class="tw-drawer-title">
              <span class="tw-pane-dot" style="background:var(--tw-amber);box-shadow:0 0 7px rgba(252,211,77,.5)"></span>
              <span>Git & Kod İstatistikleri</span>
            </div>
            <div style="display:flex;align-items:center;gap:4px">
              <button type="button" id="twGitRefresh" class="tw-drawer-close" title="Yenile">${icon('refresh-cw')}</button>
              <button type="button" id="twCloseGitDrawer" class="tw-drawer-close" title="Kapat">✕</button>
            </div>
          </div>

          <div class="tw-stat-grid">
            <div class="tw-stat-card">
              <div class="tw-stat-label">Değişen</div>
              <div id="twDrawerFiles" class="tw-stat-val">0</div>
            </div>
            <div class="tw-stat-card is-add">
              <div class="tw-stat-label">Yazılan</div>
              <div id="twDrawerAdd" class="tw-stat-val">+0</div>
            </div>
            <div class="tw-stat-card is-del">
              <div class="tw-stat-label">Silinen</div>
              <div id="twDrawerDel" class="tw-stat-val">-0</div>
            </div>
          </div>

          <div id="twGitFilesList" class="tw-git-files"></div>
          <div id="twGitDiffBox" class="tw-git-diff-preview" hidden></div>

          <div class="tw-commit-box">
            <input id="twCommitInput" class="tw-commit-input" type="text" placeholder="Commit mesajı yaz… (örn: feat: terminal UI)" />
            <button type="button" id="twQuickCommit" class="tw-commit-btn"><span>✓</span><span>Commit & Senkronize Et</span></button>
          </div>
        </aside>
      </div>

      <footer class="tw-footer">
        <div class="tw-footer-left">
          <button type="button" id="twFootSpark" class="tw-foot-btn is-square is-amber" title="Hızlı AI Komut Şablonları">${icon('sparkles')}</button>
          <button type="button" id="twFootPlus" class="tw-foot-btn is-square" title="Sağa Yeni Bölme Aç">${icon('plus')}</button>
          <button type="button" id="twFootMic" class="tw-foot-btn" title="Sesli Komut Başlat / Durdur">
            <span id="twMicIcon">${icon('mic')}</span>
            <span id="twMicWaves" class="tw-voice-waves" hidden><i class="tw-voice-bar"></i><i class="tw-voice-bar"></i><i class="tw-voice-bar"></i></span>
          </button>

          <div class="tw-foot-sep"></div>

          <button type="button" id="twFootGit" class="tw-foot-btn is-pill" title="Commit Edilmemiş Dosya & Satır İstatistikleri">
            ${icon('file-diff')}
            <span id="twFootFiles" style="color:var(--tw-zinc-200);font-weight:650">0</span>
            <span style="color:var(--tw-zinc-600)">•</span>
            <span id="twFootAdd" style="color:var(--tw-amber);font-weight:650">+0</span>
          </button>

          <button type="button" id="twFootRemote" class="tw-foot-btn" title="Uzaktan Erişim Oturumu (/remote-control)">
            ${icon('monitor')}
            <span style="font-family:var(--mono)">/remote-control</span>
            <span id="twRemoteDot" class="tw-pane-dot tw-pulse" style="width:6px;height:6px" hidden></span>
          </button>

          <button type="button" id="twFootExplorer" class="tw-foot-btn is-explorer-on" title="Dosya Gezgini & Ajan Ağacı">
            <span style="color:var(--tw-lime-hi);display:inline-flex">${icon('folder-open')}</span>
            <span>File explorer</span>
          </button>

          <button type="button" id="twFootRich" class="tw-foot-btn" title="Zengin Çok Satırlı Girdi Modu (Ctrl+G)">
            ${icon('pencil')}
            <span>Rich Input</span>
            <kbd class="tw-kbd" style="font-size:9.5px;padding:1px 4px">Ctrl G</kbd>
          </button>
        </div>

        <div class="tw-footer-right">
          <button type="button" id="twFootCwd" class="tw-foot-btn is-pill tw-foot-cwd" title="Çalışma dizinini seç veya değiştir">
            <span style="color:var(--tw-amber);display:inline-flex">${icon('folder')}</span>
            <span id="twFootCwdText">~</span>
          </button>
          <button type="button" id="twFootBranch" class="tw-foot-btn is-pill" title="Git Dalını Değiştir">
            <span style="color:var(--tw-lime);display:inline-flex">${icon('git-branch')}</span>
            <span id="twFootBranchText">—</span>
          </button>
        </div>
      </footer>

      <!-- Çalışma Dizini Ağacı & Seçici Popover -->
      <div id="twCwdPop" class="tw-cwd-pop" hidden>
        <div class="tw-cwd-search-row">
          <input id="twCwdSearch" class="tw-cwd-input" type="text" placeholder="Search directories…" autocomplete="off" spellcheck="false" />
          <div class="tw-cwd-search-actions">
            <button type="button" id="twCwdReset" class="tw-cwd-icon-btn" title="Proje klasörüne dön" hidden>${icon('rotate-ccw')}</button>
            <button type="button" id="twCwdCopy" class="tw-cwd-icon-btn" title="Yolu panoya kopyala">${icon('copy')}</button>
          </div>
        </div>
        <div id="twCwdList" class="tw-cwd-list"></div>
        <div class="tw-cwd-bar">
          <span id="twCwdCurrent" class="tw-cwd-current" title="">~</span>
          <button type="button" id="twCwdUseBtn" class="tw-cwd-use-btn">${icon('check')}<span>Burayı Seç</span></button>
        </div>
        <div class="tw-cwd-foot">Tıkla: aç · Çift tık / Seç: uygula · ↑↓ gezin · Esc: kapat</div>
      </div>

      <!-- Floating Sağ Tık Bağlam Menüsü -->
      <div id="twCtxMenu" class="tw-ctx-menu" hidden>
        <div class="tw-ctx-head"><span>Bölme İşlemleri</span><span id="twCtxLabel" style="font-family:var(--mono);color:var(--tw-lime-hi)"></span></div>
        <button type="button" data-tw-ctx="split-right" class="tw-ctx-item"><span>◫ Sağa Böl (Yana Ekle)</span><span class="tw-ctx-hint">Ctrl+⇧+D</span></button>
        <button type="button" data-tw-ctx="split-down" class="tw-ctx-item"><span>⬓ Aşağı Böl (Alta Ekle)</span><span class="tw-ctx-hint">Ctrl+⇧+E</span></button>
        <div class="tw-ctx-divider"></div>
        <div class="tw-ctx-head"><span>Yanına Hızlı Yapay Zeka Aç</span></div>
        <button type="button" data-tw-ctx="ai-claude" class="tw-ctx-item is-orange"><span><b style="color:var(--tw-orange)">●</b> Claude Code</span><span class="tw-ctx-hint">Sağa</span></button>
        <button type="button" data-tw-ctx="ai-gemini" class="tw-ctx-item is-sky"><span><b style="color:var(--tw-sky)">✦</b> Antigravity</span><span class="tw-ctx-hint">Sağa</span></button>
        <button type="button" data-tw-ctx="ai-codex" class="tw-ctx-item is-emerald"><span><b style="color:var(--tw-emerald)">◈</b> Codex</span><span class="tw-ctx-hint">Aşağı</span></button>
        <button type="button" data-tw-ctx="ai-opencode" class="tw-ctx-item"><span><b style="color:var(--tw-violet)">◆</b> OpenCode</span><span class="tw-ctx-hint">Aşağı</span></button>
        <div class="tw-ctx-divider"></div>
        <button type="button" data-tw-ctx="maximize" class="tw-ctx-item"><span>⤢ Odak Modu (Büyüt / Küçült)</span></button>
        <button type="button" data-tw-ctx="copy" class="tw-ctx-item"><span>⎘ Seçimi Kopyala</span></button>
        <button type="button" data-tw-ctx="clear" class="tw-ctx-item"><span>⌫ Terminali Temizle</span></button>
        <button type="button" data-tw-ctx="close" class="tw-ctx-item is-danger"><span>✕ Bölmeyi Kapat</span><span class="tw-ctx-hint">Ctrl+W</span></button>
      </div>

      <!-- Hızlı Popover (Şablonlar veya Git Dalları) -->
      <div id="twQuickPop" class="tw-ctx-menu" hidden></div>

      <!-- Komut Paleti Modalı (Ctrl+K) -->
      <div id="twPaletteModal" class="tw-modal-backdrop" hidden>
        <div class="tw-palette-box">
          <div class="tw-palette-head">
            ${icon('search')}
            <input id="twPaletteInput" class="tw-palette-input" type="text" placeholder="Oturum, ajan, dosya veya komut ara…" />
            <kbd class="tw-kbd">ESC</kbd>
          </div>
          <div id="twPaletteList" class="tw-palette-list"></div>
        </div>
      </div>

      <!-- Remote Control Modalı -->
      <div id="twRemoteModal" class="tw-modal-backdrop is-center" hidden>
        <div class="tw-remote-box">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <div style="display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;color:var(--tw-zinc-200)">
              <span class="tw-pane-dot tw-pulse"></span>
              <span>Remote Control (/remote-control)</span>
            </div>
            <button type="button" id="twCloseRemote" class="tw-drawer-close">✕</button>
          </div>
          <p style="font-size:12px;color:var(--tw-zinc-400);line-height:1.55">
            Aktif terminal oturumuna <code>/remote-control</code> komutunu göndererek Claude Code / CLI uzaktan erişim oturumunu doğrudan başlatabilirsin.
          </p>
          <div class="tw-remote-card">
            <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--tw-zinc-500)">
              <span>HEDEF BÖLME</span>
              <span style="color:var(--tw-emerald)">YEREL PTY</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span id="twRemoteTarget" style="color:var(--tw-lime-hi);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">PowerShell</span>
              <button type="button" id="twCopyRemoteCmd" class="tw-mini-lime-btn">Komutu Kopyala</button>
            </div>
          </div>
          <div class="tw-remote-actions">
            <button type="button" id="twSendRemoteCmd" class="tw-launch-btn" style="height:32px;padding:0 14px !important"><span>/remote-control Çalıştır</span></button>
          </div>
        </div>
      </div>
    `;

    populateLaunchOptions();
    bindShellEvents();

    resizeObserver = new ResizeObserver(scheduleFit);
    resizeObserver.observe(container.querySelector('#terminal'));
    void document.fonts?.ready.then(scheduleFit);
  }

  function populateModelAndEffortOptions() {
    const modelSel = container.querySelector('#twModelSelect');
    const effSel = container.querySelector('#twEffortSelect');
    const quickBtn = container.querySelector('#twQuickAiSplit');
    const ai = isAiLaunch(ui.selectedLaunch);

    if (quickBtn) {
      quickBtn.title = ai ? 'Aktif bölmenin yanına seçili AI ajanını böl' : 'Aktif bölmenin yanına seçili kabuğu böl';
    }

    if (!ai) {
      ui.selectedModel = '';
      ui.selectedEffort = '';
      if (modelSel) {
        modelSel.innerHTML = '';
        modelSel.hidden = true;
      }
      if (effSel) {
        effSel.innerHTML = '';
        effSel.hidden = true;
      }
      return;
    }

    const models = modelsForEngine(appState, ui.selectedLaunch);
    const savedModel = ui.modelByEngine[ui.selectedLaunch] ?? '';
    ui.selectedModel = savedModel && models.some(m => m.id === savedModel) ? savedModel : '';

    if (modelSel) {
      modelSel.hidden = false;
      const opts = [
        '<option value="">Oto model</option>',
        ...models.map(m => `<option value="${esc(m.id)}"${m.id === ui.selectedModel ? ' selected' : ''}>${esc(m.name || m.id)}</option>`)
      ];
      modelSel.innerHTML = opts.join('');
      modelSel.value = ui.selectedModel;
      const activeModel = models.find(m => m.id === ui.selectedModel);
      modelSel.title = activeModel
        ? `${activeModel.name || activeModel.id}${activeModel.id !== activeModel.name ? ` (${activeModel.id})` : ''}${activeModel.desc ? ` — ${activeModel.desc}` : ''}`
        : `Model (${models.length} desteklenen model)`;
    }

    const activeModel = models.find(m => m.id === ui.selectedModel);
    const fallbackEfforts = ui.selectedLaunch === 'codex'
      ? ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
      : ['low', 'medium', 'high', 'xhigh', 'max'];
    const supportedEfforts = activeModel
      ? (Array.isArray(activeModel.efforts) ? activeModel.efforts : [])
      : fallbackEfforts;

    if (effSel) {
      if (!supportedEfforts.length) {
        ui.selectedEffort = '';
        effSel.innerHTML = '';
        effSel.hidden = true;
      } else {
        if (!supportedEfforts.includes(ui.selectedEffort)) ui.selectedEffort = '';
        effSel.hidden = false;
        effSel.innerHTML = [
          '<option value="">Oto efor</option>',
          ...supportedEfforts.map(e => `<option value="${esc(e)}"${e === ui.selectedEffort ? ' selected' : ''}>${esc(effortLabel(e))}</option>`)
        ].join('');
        effSel.value = ui.selectedEffort;
      }
    }
  }

  function populateLaunchOptions() {
    const sel = container.querySelector('#twLaunchSelect');
    if (!sel) return;
    const items = [
      ['claude', 'Claude Code'],
      ['codex', 'Codex'],
      ['gemini', 'Antigravity'],
      ['opencode', 'OpenCode'],
      ['powershell', 'PowerShell'],
      ['cmd', 'Komut İstemi'],
      ['node', 'Node.js']
    ];
    sel.innerHTML = items.map(([val, label]) => `<option value="${val}"${val === ui.selectedLaunch ? ' selected' : ''}>${esc(label)}</option>`).join('');
    populateModelAndEffortOptions();
  }

  /* =========================================================================
     RENDER FONKSİYONLARI
     ========================================================================= */
  function renderAll() {
    if (!shellMounted) mountShell();
    ensureInitialWorkspace();
    renderWorkspaceTabs();
    renderSidebarTree();
    renderFileExplorer();
    renderStage();
    updateGitUI();
    updateFooterUI();
  }

  function renderWorkspaceTabs() {
    const rail = container.querySelector('#twTabsRail');
    if (!rail) return;
    rail.innerHTML = '';
    let activeEl = null;

    for (const ws of ui.workspaces) {
      const isActive = ws.id === ui.activeWorkspaceId;
      const panes = collectPanes(ws.root);
      const count = panes.length;
      const leadPane = findPane(ws.root, ws.activePaneId) || panes[0];
      const leadSess = leadPane ? findSession(leadPane.sessionId) : null;
      const meta = leadPane ? metaFor(leadPane, leadSess) : { dot: '#bef264' };
      const tab = document.createElement('div');
      tab.className = `tw-ws-tab${isActive ? ' is-active' : ''}`;
      tab.dataset.wsId = ws.id;
      tab.title = ws.name + (count > 1 ? ` (${count} bölme)` : '');
      tab.innerHTML = `
        <span class="tw-ws-tab-dot" style="background:${meta.dot}"></span>
        <span class="tw-ws-tab-name">${esc(ws.name)}</span>
        ${count > 1 ? `<span class="tw-ws-tab-count" title="Bu grupta ${count} alt bölme var">${count}</span>` : ''}
        <button type="button" class="tw-ws-tab-close" title="Terminali kapat" aria-label="Terminali kapat">✕</button>
      `;
      tab.addEventListener('auxclick', e => {
        if (e.button === 1) {
          e.preventDefault();
          void closeWorkspaceAction(ws.id);
        }
      });
      tab.addEventListener('click', e => {
        if (e.target.closest('.tw-ws-tab-close')) {
          e.stopPropagation();
          void closeWorkspaceAction(ws.id);
          return;
        }
        ui.activeWorkspaceId = ws.id;
        ui.maximizedPaneId = null;
        renderAll();
        requestAnimationFrame(() => { fitAll(); focusActive(); });
      });
      rail.appendChild(tab);
      if (isActive) activeEl = tab;
    }
    if (activeEl) {
      requestAnimationFrame(() => activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
    }
  }

  function renderSidebarTree() {
    const box = container.querySelector('#twTreeContainer');
    if (!box) return;
    const ws = activeWorkspace();
    const countEl = container.querySelector('#twSidebarCount');
    box.innerHTML = '';
    if (!ws) {
      if (countEl) countEl.textContent = '0 aktif bölme';
      box.innerHTML = '<div class="tw-tree-empty">Açık terminal yok.</div>';
      return;
    }
    const all = collectPanes(ws.root);
    if (countEl) countEl.textContent = `${all.length} aktif bölme`;

    function buildNode(node, depth = 0) {
      const wrap = document.createElement('div');
      if (depth > 0) wrap.className = 'tw-tree-branch';

      if (node.type === 'split') {
        const grp = document.createElement('div');
        grp.className = 'tw-tree-group';
        grp.innerHTML = `
          <span><span style="color:var(--tw-lime-hi)">${node.direction === 'row' ? '◫' : '⬓'}</span> ${node.direction === 'row' ? 'Yatay Grup' : 'Dikey Grup'}</span>
          <span class="tw-tree-group-ratio">${Math.round(node.ratio)}%</span>
        `;
        wrap.appendChild(grp);
        wrap.appendChild(buildNode(node.first, depth + 1));
        wrap.appendChild(buildNode(node.second, depth + 1));
        return wrap;
      }

      const sess = findSession(node.sessionId);
      const m = metaFor(node, sess);
      const isActive = node.id === ws.activePaneId;
      const isWorking = Boolean(sess && !sess.closed && sess.working);
      const paneModel = sess?.model || node.model || '';
      const paneEffort = sess?.effort || node.effort || '';
      const subParts = [isAiLaunch(m.key) ? 'Terminal Bireysel Ajanı' : m.short];
      if (paneModel && paneModel !== 'default') subParts.push(paneModel);
      if (isAiLaunch(m.key) || paneEffort) {
        subParts.push(isWorking ? (sess.activity || 'Çalışıyor') : effortLabel(paneEffort));
      }
      const leaf = document.createElement('div');
      leaf.className = `tw-tree-leaf${isActive ? ' is-active' : ''}${isWorking ? ' is-working' : ''}`;
      leaf.innerHTML = `
        <div class="tw-tree-leaf-info">
          <span class="tw-pane-dot${sess?.closed ? ' is-closed' : ''}" style="${sess?.closed ? '' : `background:${m.dot}`}"></span>
          <div style="min-width:0">
            <div class="tw-tree-leaf-title">${esc(m.name)}</div>
            <div class="tw-tree-leaf-sub" title="${esc(subParts.join(' · '))}">${esc(subParts.join(' · '))}</div>
          </div>
        </div>
        <div class="tw-tree-leaf-actions">
          <button type="button" data-act="row" class="tw-tree-act-btn" title="Sağa Böl">◫</button>
          <button type="button" data-act="col" class="tw-tree-act-btn" title="Aşağı Böl">⬓</button>
          <button type="button" data-act="close" class="tw-tree-act-btn is-close" title="Kapat">✕</button>
        </div>
      `;
      leaf.addEventListener('click', e => {
        const btnEl = e.target.closest('[data-act]');
        if (btnEl) {
          e.stopPropagation();
          const act = btnEl.dataset.act;
          if (act === 'row' || act === 'col') void splitPaneAction(node.id, act);
          if (act === 'close') void closePaneAction(node.id);
          return;
        }
        ws.activePaneId = node.id;
        ui.maximizedPaneId = null;
        renderAll();
        requestAnimationFrame(() => { fitAll(); focusActive(); });
      });
      leaf.addEventListener('contextmenu', e => {
        e.preventDefault();
        openContextMenu(e.clientX, e.clientY, node.id);
      });
      wrap.appendChild(leaf);
      return wrap;
    }

    box.appendChild(buildNode(ws.root, 0));
  }

  function renderFileExplorer() {
    const listEl = container.querySelector('#twFileList');
    const projEl = container.querySelector('#twFilesProject');
    const modEl = container.querySelector('#twFilesModCount');
    if (!listEl) return;

    const cwdNow = currentTermCwd();
    const projName = (!isCustomCwd() && appState?.projects?.find(p => p.folder === cwdNow)?.name)
      || cwdNow.split(/[\\/]/).filter(Boolean).pop()
      || 'Proje';
    if (projEl) {
      projEl.textContent = projName;
      projEl.title = cwdNow;
    }
    if (modEl) modEl.textContent = `${ui.git.filesCount || 0} mod`;

    const modMap = new Map((ui.git.changedFiles || []).map(f => [f.path.replace(/\\/g, '/'), f.status]));
    listEl.innerHTML = '';

    function renderEntries(rel, depth) {
      const entries = dirCache.get(rel);
      if (!entries) return;
      for (const entry of entries) {
        const normRel = String(entry.rel || entry.name).replace(/\\/g, '/');
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'tw-file-row';
        row.style.paddingLeft = `${8 + depth * 12}px`;

        if (entry.dir) {
          const isOpen = expandedDirs.has(normRel);
          row.innerHTML = `<span class="tw-file-row-name"><span style="color:var(--tw-amber)">${isOpen ? '▾' : '▸'}</span><span>${esc(entry.name)}/</span></span>`;
          row.addEventListener('click', () => {
            if (expandedDirs.has(normRel)) {
              expandedDirs.delete(normRel);
              renderFileExplorer();
            } else {
              expandedDirs.add(normRel);
              if (!dirCache.has(normRel)) void loadDir(normRel);
              else renderFileExplorer();
            }
          });
          listEl.appendChild(row);
          if (isOpen) renderEntries(normRel, depth + 1);
        } else {
          const st = modMap.get(normRel) || '';
          const stCls = st === 'A' ? 'is-a' : st === 'D' ? 'is-d' : 'is-m';
          row.title = `Aktif terminale ekle: @${normRel}`;
          row.innerHTML = `<span class="tw-file-row-name"><span>${esc(entry.name)}</span></span>${st ? `<span class="tw-file-mod ${stCls}">${esc(st)}</span>` : ''}`;
          row.addEventListener('click', () => {
            insertTextIntoActive(`@${normRel}`, false);
            toast(`@${normRel} eklendi.`);
          });
          listEl.appendChild(row);
        }
      }
    }

    if (!dirCache.has('')) {
      listEl.innerHTML = '<div style="padding:8px;color:var(--tw-zinc-500);font-size:11px">Dosyalar yükleniyor…</div>';
      void loadDir('');
    } else {
      renderEntries('', 0);
    }
  }

  function renderStage() {
    const stage = container.querySelector('#terminal');
    if (!stage) return;
    const ws = activeWorkspace();
    const focusedTerminal = [...views.values()].find(({ host }) => host.contains(document.activeElement));

    const scrollState = new Map();
    for (const [id, { host, terminal }] of views) {
      const buf = terminal.buffer?.active;
      if (buf) scrollState.set(id, { atBottom: buf.viewportY >= buf.baseY, line: buf.viewportY });
      if (host.parentNode) host.parentNode.removeChild(host);
    }
    stage.innerHTML = '';

    const maxBtn = container.querySelector('#twMaxPane');
    if (maxBtn) maxBtn.classList.toggle('is-active', Boolean(ui.maximizedPaneId));

    if (!ws) {
      stage.innerHTML = `<div class="tw-empty-stage" id="twEmptyState">
        <div class="tw-empty-card">
          <div class="tw-empty-ico">${icon('terminal')}</div>
          <h3>Açık terminal yok</h3>
          <p>Tüm terminaller kapatıldı. Buradan yeni bir PowerShell kabuğu veya yapay zekâ CLI ajanı başlatabilirsin.</p>
          <div class="tw-empty-actions">
            <button type="button" class="tw-empty-btn is-primary" data-tw-empty-launch="powershell">${icon('plus')}<span>PowerShell</span></button>
            <button type="button" class="tw-empty-btn" data-tw-empty-launch="claude"><span style="color:var(--tw-orange)">●</span><span>Claude Code</span></button>
            <button type="button" class="tw-empty-btn" data-tw-empty-launch="codex"><span style="color:var(--tw-emerald)">◈</span><span>Codex</span></button>
            <button type="button" class="tw-empty-btn" data-tw-empty-launch="gemini"><span style="color:var(--tw-sky)">✦</span><span>Antigravity</span></button>
            <button type="button" class="tw-empty-btn" data-tw-empty-launch="opencode"><span style="color:var(--tw-violet)">◆</span><span>OpenCode</span></button>
          </div>
        </div>
      </div>`;
      stage.querySelectorAll('[data-tw-empty-launch]').forEach(b => {
        b.onclick = () => void createWorkspaceAction(b.dataset.twEmptyLaunch);
      });
      return;
    }

    const restoreAndFit = () => {
      fitAll();
      for (const [id, { host, terminal }] of views) {
        if (!host.isConnected) continue;
        const st = scrollState.get(id);
        if (st?.atBottom) terminal.scrollToBottom();
        else if (st && Number.isFinite(st.line)) terminal.scrollToLine(st.line);
        terminal.refresh(0, terminal.rows - 1);
      }
      if (focusedTerminal?.host.isConnected && document.activeElement === document.body) focusedTerminal.terminal.focus();
    };

    if (ui.maximizedPaneId) {
      const target = findPane(ws.root, ui.maximizedPaneId);
      if (target) {
        stage.appendChild(renderPaneCard(target, ws));
        requestAnimationFrame(restoreAndFit);
        return;
      }
      ui.maximizedPaneId = null;
    }

    stage.appendChild(renderSplitNode(ws.root, ws));
    requestAnimationFrame(restoreAndFit);
  }

  function renderSplitNode(node, ws) {
    if (node.type === 'pane') {
      return renderPaneCard(node, ws);
    }

    const isRow = node.direction === 'row';
    const box = document.createElement('div');
    box.className = `tw-split-box ${isRow ? 'is-row' : 'is-col'}`;

    const firstSlot = document.createElement('div');
    firstSlot.className = 'tw-split-slot';
    firstSlot.style.flex = `0 0 calc(${node.ratio}% - 3px)`;
    firstSlot.appendChild(renderSplitNode(node.first, ws));

    const gutter = document.createElement('div');
    gutter.className = `tw-split-gutter ${isRow ? 'is-row' : 'is-col'}`;
    gutter.title = 'Sürükleyerek boyutlandır';

    const secondSlot = document.createElement('div');
    secondSlot.className = 'tw-split-slot is-second';
    secondSlot.appendChild(renderSplitNode(node.second, ws));

    gutter.addEventListener('pointerdown', e => {
      e.preventDefault();
      gutter.setPointerCapture(e.pointerId);
      gutter.classList.add('is-dragging');
      const rect = box.getBoundingClientRect();

      const onMove = ev => {
        const pos = isRow ? ev.clientX - rect.left : ev.clientY - rect.top;
        const total = isRow ? rect.width : rect.height;
        if (total <= 0) return;
        const ratio = Math.min(82, Math.max(18, (pos / total) * 100));
        node.ratio = ratio;
        firstSlot.style.flex = `0 0 calc(${ratio}% - 3px)`;
        scheduleFit();
      };

      const onUp = () => {
        gutter.classList.remove('is-dragging');
        gutter.removeEventListener('pointermove', onMove);
        gutter.removeEventListener('pointerup', onUp);
        gutter.removeEventListener('pointercancel', onUp);
        renderSidebarTree();
        scheduleFit();
      };

      gutter.addEventListener('pointermove', onMove);
      gutter.addEventListener('pointerup', onUp);
      gutter.addEventListener('pointercancel', onUp);
    });

    box.append(firstSlot, gutter, secondSlot);
    return box;
  }

  function installedPluginChips() {
    const engines = appState?.engines || {};
    const chips = [];
    for (const [k, e] of Object.entries(engines)) {
      if (!e?.installed) continue;
      const mcpCount = (e.mcp || []).length;
      const skillCount = (e.skills || []).length;
      chips.push(`<span class="tw-plugin-chip">✓ ${esc(registry[k]?.name || k)}${mcpCount ? ` · ${mcpCount} MCP` : ''}${skillCount ? ` · ${skillCount} beceri` : ''}</span>`);
    }
    chips.push('<span class="tw-plugin-chip is-amber">⚡ electron-pty</span>');
    if (ui.git.isRepo) {
      chips.push(`<span class="tw-plugin-chip is-sky">⎇ git:${esc(ui.git.branch || 'HEAD')}</span>`);
    }
    return chips.join('');
  }

  function renderPluginBar(bar, pane) {
    bar.innerHTML = `
      <button type="button" class="tw-plugin-toggle" aria-expanded="${pane.pluginOpen}">
        <span>${pane.pluginOpen ? '▾' : '▸'}</span>
        <span>plugin panel ${pane.pluginOpen ? 'visible' : 'hidden'} · ctrl+x ctrl+a or click to ${pane.pluginOpen ? 'hide' : 'show'}</span>
      </button>
      ${pane.pluginOpen ? `<div class="tw-plugin-chips">${installedPluginChips()}</div>` : ''}
    `;
  }

  function renderPaneCard(pane, ws) {
    const sess = findSession(pane.sessionId);
    const m = metaFor(pane, sess);
    const isActive = pane.id === ws.activePaneId;
    const isAi = isAiLaunch(m.key);
    const isWorking = Boolean(sess && !sess.closed && sess.working);
    const perm = PERMISSION_MODES[pane.permissionIdx % PERMISSION_MODES.length];
    const totalPanes = collectPanes(ws.root).length;

    const card = document.createElement('section');
    card.className = `tw-pane-card terminal-pane${isActive ? ' is-active' : ''}${isWorking ? ' is-working' : ''}`;
    card.dataset.paneId = pane.id;
    card.dataset.session = pane.sessionId;
    card.dataset.engine = m.key;

    card.addEventListener('mousedown', () => {
      if (ws.activePaneId !== pane.id) {
        ws.activePaneId = pane.id;
        container.querySelectorAll('.tw-pane-card').forEach(el => {
          el.classList.toggle('is-active', el.dataset.paneId === pane.id);
        });
        renderSidebarTree();
      }
    });

    card.addEventListener('contextmenu', e => {
      e.preventDefault();
      ws.activePaneId = pane.id;
      openContextMenu(e.clientX, e.clientY, pane.id);
    });

    // 1. Başlık Şeridi
    const paneModel = sess?.model || pane.model || '';
    const head = document.createElement('div');
    head.className = 'tw-pane-head';
    head.innerHTML = `
      <div class="tw-pane-head-left">
        <span class="tw-pane-dot${sess?.closed ? ' is-closed' : ''}" style="${sess?.closed ? '' : `background:${m.dot}`}"></span>
        <span class="tw-pane-title">${esc(m.name)}${sess?.closed ? ' · Kapalı' : ''}</span>
        <span class="tw-pane-badge" data-eng="${esc(m.key)}">${esc(m.short)}</span>
        ${isAi ? '<span class="tw-pane-role-tag">Terminal Bireysel Ajanı</span>' : ''}
        ${paneModel && paneModel !== 'default' ? `<span class="tw-pane-model" title="${esc(paneModel)}">${esc(paneModel)}</span>` : ''}
        <span class="tw-pane-effort">${esc(effortLabel(sess?.effort || pane.effort))}</span>
        ${isAi ? `<span class="tw-pane-state${isWorking ? ' is-working' : ''}">${isWorking ? '● ' + esc(sess?.activity || 'Çalışıyor') : '● Hazır'}</span>` : ''}
      </div>
      <div class="tw-pane-head-right">
        <span class="tw-pane-cwd" title="${esc(pane.cwd || sess?.cwd || currentTermCwd())}">${esc(shortPath(pane.cwd || sess?.cwd || currentTermCwd()))}</span>
        <span class="tw-pane-hint">Sağ tık: böl / kapat</span>
        <div class="tw-pane-controls">
          <button type="button" data-pact="row" class="tw-pane-ctl" title="Sağa Böl">◫</button>
          <button type="button" data-pact="col" class="tw-pane-ctl" title="Aşağı Böl">⬓</button>
          <button type="button" data-pact="max" class="tw-pane-ctl" title="Odak Modu">⤢</button>
          <button type="button" data-pact="close" class="tw-pane-ctl is-close" title="Bölmeyi Kapat">✕</button>
        </div>
      </div>
    `;
    head.addEventListener('click', e => {
      const btnEl = e.target.closest('[data-pact]');
      if (!btnEl) return;
      e.stopPropagation();
      const act = btnEl.dataset.pact;
      if (act === 'row' || act === 'col') void splitPaneAction(pane.id, act);
      else if (act === 'max') {
        ui.maximizedPaneId = ui.maximizedPaneId === pane.id ? null : pane.id;
        renderStage();
      } else if (act === 'close') void closePaneAction(pane.id);
    });

    // 2. Gerçek xterm.js Alanı
    const xtermWrap = document.createElement('div');
    xtermWrap.className = 'tw-xterm-wrap';
    const view = ensureXterm(pane.sessionId);
    xtermWrap.appendChild(view.host);

    // 3. Plugin / Araç Şeridi
    const pluginBar = document.createElement('div');
    pluginBar.className = 'tw-plugin-bar';
    renderPluginBar(pluginBar, pane);
    pluginBar.addEventListener('click', e => {
      if (!e.target.closest('.tw-plugin-toggle')) return;
      pane.pluginOpen = !pane.pluginOpen;
      renderPluginBar(pluginBar, pane);
      pluginBar.querySelector('.tw-plugin-toggle')?.focus();
    });

    // 4. Rich Multiline Input (Ctrl+G ile açılır/kapanır)
    const composer = document.createElement('div');
    composer.className = 'tw-composer';
    composer.hidden = !ui.richInput;

    const inputRow = document.createElement('div');
    inputRow.className = 'tw-composer-row';

    const promptGlyph = document.createElement('span');
    promptGlyph.className = 'tw-composer-prompt';
    promptGlyph.textContent = '›';

    const ta = document.createElement('textarea');
    ta.rows = 1;
    ta.className = 'tw-composer-input';
    ta.dataset.paneInput = pane.id;
    ta.value = pane.inputText || '';
    ta.placeholder = 'Komut veya prompt yaz… (Shift+Enter: alt satır)';

    ta.addEventListener('input', () => {
      pane.inputText = ta.value;
      autoResizeTextarea(ta);
    });
    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        executeRichCommand(pane, ta.value);
        return;
      }
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        pane.permissionIdx = (pane.permissionIdx + 1) % PERMISSION_MODES.length;
        renderStage();
        focusActive();
        return;
      }
      if (e.key === 'ArrowUp' && !ta.value.includes('\n') && pane.history.length) {
        e.preventDefault();
        pane.historyIdx = pane.historyIdx === -1 ? pane.history.length - 1 : Math.max(0, pane.historyIdx - 1);
        ta.value = pane.history[pane.historyIdx];
        pane.inputText = ta.value;
        autoResizeTextarea(ta);
      } else if (e.key === 'ArrowDown' && !ta.value.includes('\n') && pane.historyIdx !== -1) {
        e.preventDefault();
        if (pane.historyIdx < pane.history.length - 1) {
          pane.historyIdx++;
          ta.value = pane.history[pane.historyIdx];
        } else {
          pane.historyIdx = -1;
          ta.value = '';
        }
        pane.inputText = ta.value;
        autoResizeTextarea(ta);
      }
    });

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'tw-composer-send';
    sendBtn.title = 'PTY’ye Gönder (Enter)';
    sendBtn.textContent = '↵';
    sendBtn.addEventListener('click', () => executeRichCommand(pane, ta.value));

    inputRow.append(promptGlyph, ta, sendBtn);
    composer.appendChild(inputRow);

    const hintRow = document.createElement('div');
    hintRow.className = 'tw-composer-hints';
    hintRow.innerHTML = `
      <div class="tw-composer-chips">
        <span class="tw-composer-chip">Shift+Enter: Yeni Satır</span>
        <span class="tw-composer-chip">/split-right</span>
        <span class="tw-composer-chip">/split-down</span>
        <span class="tw-composer-chip">@dosya</span>
      </div>
      <span class="tw-composer-mode-tag" style="color:rgba(190,242,100,0.75)">Rich Multiline</span>
    `;
    composer.appendChild(hintRow);

    // 5. Bölme Alt Telemetri Şeridi
    const telemetry = document.createElement('div');
    telemetry.className = 'tw-telemetry';
    const installedCount = Object.values(appState?.engines || {}).filter(e => e?.installed).length;
    telemetry.innerHTML = `
      <div class="tw-telemetry-left">
        <span>▸</span>
        <span class="tw-tel-indigo">katman-pty</span>
        <span>· ${installedCount} CLI motor ·</span>
        <span class="${sess?.closed ? 'tw-tel-rose' : 'tw-tel-sky'}">${sess?.closed ? '✕ kapalı' : '✓ canlı'}</span>
      </div>
      <div class="tw-telemetry-right">
        <button type="button" class="tw-tel-btn ${perm.cls}">▸▸ ${esc(perm.label)} <span style="color:var(--tw-zinc-500)">(shift+tab)</span></button>
        <span style="color:var(--tw-zinc-600)">·</span>
        <span style="color:var(--tw-zinc-400)">← ${totalPanes} bölme</span>
      </div>
    `;
    telemetry.querySelector('.tw-tel-btn').addEventListener('click', () => {
      pane.permissionIdx = (pane.permissionIdx + 1) % PERMISSION_MODES.length;
      // Claude Code gibi CLI'larda Shift+Tab göndermek için ESC[Z de opsiyonel
      renderStage();
    });

    card.append(head, xtermWrap, pluginBar, composer, telemetry);
    if (ui.richInput) requestAnimationFrame(() => autoResizeTextarea(ta));
    return card;
  }

  function autoResizeTextarea(ta) {
    if (!ta) return;
    ta.style.height = '22px';
    const next = Math.min(Math.max(22, ta.scrollHeight), 120);
    ta.style.height = next + 'px';
    ta.style.overflowY = ta.scrollHeight > 120 ? 'auto' : 'hidden';
  }

  /* =========================================================================
     GIT & FOOTER UI GÜNCELLEMELERİ
     ========================================================================= */
  function updateGitUI() {
    const g = ui.git;
    const setText = (sel, txt) => { const el = container.querySelector(sel); if (el) el.textContent = txt; };
    setText('#twTopAdd', `+${g.added || 0}`);
    setText('#twTopDel', `-${g.removed || 0}`);
    setText('#twDrawerFiles', String(g.filesCount || 0));
    setText('#twDrawerAdd', `+${g.added || 0}`);
    setText('#twDrawerDel', `-${g.removed || 0}`);
    setText('#twFootFiles', String(g.filesCount || 0));
    setText('#twFootAdd', `+${g.added || 0}`);
    setText('#twFootBranchText', g.isRepo ? (g.branch || 'HEAD') : 'git yok');
    setText('#twFilesModCount', `${g.filesCount || 0} mod`);

    const listEl = container.querySelector('#twGitFilesList');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (!g.isRepo) {
      listEl.innerHTML = '<div style="padding:12px;color:var(--tw-zinc-500);font-size:11.5px;line-height:1.5">Bu klasörde henüz Git deposu başlatılmamış.</div>';
      return;
    }
    if (!g.changedFiles?.length) {
      listEl.innerHTML = '<div style="padding:12px;color:var(--tw-zinc-500);font-size:11.5px">Çalışma ağacı temiz — bekleyen değişiklik yok.</div>';
      return;
    }

    for (const item of g.changedFiles) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'tw-git-file-row';
      const stCls = item.status === 'A' ? 'is-a' : item.status === 'D' ? 'is-d' : '';
      row.innerHTML = `
        <span class="tw-git-file-left">
          <span class="tw-git-status ${stCls}">${esc(item.status || 'M')}</span>
          <span class="tw-git-path" title="${esc(item.path)}">${esc(item.path)}</span>
        </span>
        <span class="tw-git-nums">
          <span style="color:var(--tw-emerald)">+${item.added || 0}</span>
          <span style="color:var(--tw-rose)">-${item.removed || 0}</span>
        </span>
      `;
      row.addEventListener('click', () => void previewGitFileDiff(item.path));
      listEl.appendChild(row);
    }
  }

  async function previewGitFileDiff(filePath) {
    const box = container.querySelector('#twGitDiffBox');
    if (!box) return;
    if (ui.selectedDiffFile === filePath && !box.hidden) {
      box.hidden = true;
      ui.selectedDiffFile = '';
      return;
    }
    ui.selectedDiffFile = filePath;
    box.hidden = false;
    box.textContent = 'Diff yükleniyor…';
    try {
      const diffText = await api('diff', { name: filePath, staged: false, cwd: currentTermCwd() });
      const lines = String(diffText || 'Görüntülenecek fark yok.').split('\n').slice(0, 120);
      box.innerHTML = lines.map(line => {
        const cls = line.startsWith('+') && !line.startsWith('+++')
          ? 'dl-add'
          : line.startsWith('-') && !line.startsWith('---')
            ? 'dl-del'
            : 'dl-ctx';
        return `<span class="${cls}">${esc(line)}</span>`;
      }).join('');
    } catch (err) {
      box.textContent = errorMsg(err);
    }
  }

  function updateFooterUI() {
    const cwdNow = currentTermCwd();
    const cwdEl = container.querySelector('#twFootCwdText');
    if (cwdEl) cwdEl.textContent = shortPath(cwdNow || '~');
    const cwdBtn = container.querySelector('#twFootCwd');
    if (cwdBtn) {
      const custom = isCustomCwd();
      cwdBtn.classList.toggle('is-custom', custom);
      cwdBtn.classList.toggle('is-active', cwdPop.open);
      cwdBtn.title = custom
        ? `Özel çalışma dizini: ${cwdNow}\nProje: ${appState?.project || ''}\nDeğiştirmek için tıkla`
        : `Çalışma dizini: ${cwdNow || '~'}\nDeğiştirmek için tıkla`;
    }

    const richBtn = container.querySelector('#twFootRich');
    if (richBtn) richBtn.classList.toggle('is-active', ui.richInput);

    const expBtn = container.querySelector('#twFootExplorer');
    if (expBtn) expBtn.classList.toggle('is-explorer-on', ui.sidebarOpen);

    const sideToggle = container.querySelector('#twToggleSidebar');
    if (sideToggle) sideToggle.classList.toggle('is-active', ui.sidebarOpen);

    const remoteDot = container.querySelector('#twRemoteDot');
    if (remoteDot) remoteDot.hidden = !ui.remoteActive;
  }

  /* =========================================================================
     BAĞLAM MENÜSÜ, POPOVER, PALET & REMOTE MODAL
     ========================================================================= */
  function openContextMenu(x, y, paneId) {
    closeQuickPop();
    ui.contextPaneId = paneId;
    const menu = container.querySelector('#twCtxMenu');
    const ws = activeWorkspace();
    if (!menu || !ws) return;
    const pane = findPane(ws.root, paneId);
    const m = pane ? metaFor(pane, findSession(pane.sessionId)) : null;
    const lbl = container.querySelector('#twCtxLabel');
    if (lbl) lbl.textContent = m ? m.short : '';

    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 10);
    const top = Math.min(y, window.innerHeight - rect.height - 10);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  }

  function closeContextMenu() {
    const menu = container.querySelector('#twCtxMenu');
    if (menu) menu.hidden = true;
    ui.contextPaneId = null;
  }

  function openQuickPop(anchorEl, html, onPick) {
    closeContextMenu();
    const pop = container.querySelector('#twQuickPop');
    if (!pop) return;
    pop.innerHTML = html;
    pop.hidden = false;
    const a = anchorEl.getBoundingClientRect();
    const p = pop.getBoundingClientRect();
    const left = Math.min(Math.max(8, a.left), window.innerWidth - p.width - 10);
    const top = Math.max(8, a.top - p.height - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.onclick = e => {
      const btnEl = e.target.closest('[data-pop-val]');
      if (!btnEl) return;
      const val = btnEl.dataset.popVal;
      closeQuickPop();
      onPick(val);
    };
  }

  function closeQuickPop() {
    const pop = container.querySelector('#twQuickPop');
    if (pop) { pop.hidden = true; pop.onclick = null; }
  }

  function cwdPopEntries() {
    const items = [];
    const q = cwdPop.query.trim().toLowerCase();
    if (cwdPop.parent && (!q || '..'.includes(q) || 'parent'.includes(q) || 'üst'.includes(q))) {
      items.push({ kind: 'parent', name: '.. (Parent Directory)', path: cwdPop.parent });
    }
    for (const d of cwdPop.dirs) {
      if (!q || d.name.toLowerCase().includes(q)) {
        items.push({ kind: 'dir', name: d.name, path: d.path, hidden: d.hidden, isDrive: d.isDrive });
      }
    }
    return items;
  }

  function positionCwdPop() {
    const pop = container.querySelector('#twCwdPop');
    const anchor = container.querySelector('#twFootCwd');
    if (!pop || !anchor || pop.hidden) return;
    const a = anchor.getBoundingClientRect();
    const p = pop.getBoundingClientRect();
    const left = Math.min(Math.max(8, a.left), window.innerWidth - p.width - 10);
    const top = Math.max(8, a.top - p.height - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function renderCwdPop() {
    const list = container.querySelector('#twCwdList');
    const curEl = container.querySelector('#twCwdCurrent');
    const useBtn = container.querySelector('#twCwdUseBtn');
    const resetBtn = container.querySelector('#twCwdReset');
    if (!list) return;

    if (curEl) {
      curEl.textContent = cwdPop.isDrives ? 'Bilgisayar · Sürücüler' : shortPath(cwdPop.current || currentTermCwd() || '~');
      curEl.title = cwdPop.isDrives ? 'Bir sürücü seç' : (cwdPop.current || '');
    }
    if (useBtn) useBtn.disabled = cwdPop.isDrives || cwdPop.loading || !cwdPop.current;
    if (resetBtn) {
      const showReset = Boolean(appState?.project && (cwdPop.current !== appState.project || isCustomCwd()));
      resetBtn.hidden = !showReset;
    }

    if (cwdPop.loading) {
      list.innerHTML = '<div class="tw-cwd-empty">Klasörler yükleniyor…</div>';
      positionCwdPop();
      return;
    }
    if (cwdPop.error) {
      list.innerHTML = `<div class="tw-cwd-empty is-err">${esc(cwdPop.error)}</div>`;
      positionCwdPop();
      return;
    }

    const items = cwdPopEntries();
    if (!items.length) {
      list.innerHTML = '<div class="tw-cwd-empty">Eşleşen alt klasör yok</div>';
      positionCwdPop();
      return;
    }

    if (cwdPop.selectedIdx >= items.length) cwdPop.selectedIdx = items.length - 1;
    if (cwdPop.selectedIdx < 0) cwdPop.selectedIdx = 0;

    list.innerHTML = '';
    items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `tw-cwd-item${idx === cwdPop.selectedIdx ? ' is-selected' : ''}${item.hidden ? ' is-hidden-dir' : ''}`;
      row.dataset.idx = String(idx);

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'tw-cwd-item-main';
      if (item.kind === 'parent') {
        mainBtn.innerHTML = `<span class="tw-cwd-ico is-up">${icon('arrow-up')}</span><span class="tw-cwd-name">${esc(item.name)}</span>`;
        mainBtn.onclick = () => void loadCwdBrowser(item.path);
      } else {
        const icoName = item.isDrive ? 'hard-drive' : 'folder';
        mainBtn.innerHTML = `<span class="tw-cwd-ico">${icon(icoName)}</span><span class="tw-cwd-name">${esc(item.name)}</span>`;
        mainBtn.onclick = () => void loadCwdBrowser(item.path);
        mainBtn.ondblclick = e => {
          e.preventDefault();
          void selectTermCwd(item.path);
        };
      }
      row.appendChild(mainBtn);

      if (item.kind === 'dir') {
        const pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'tw-cwd-pick';
        pickBtn.title = `${item.name} klasörünü seç`;
        pickBtn.textContent = 'Seç';
        pickBtn.onclick = e => {
          e.stopPropagation();
          void selectTermCwd(item.path);
        };
        row.appendChild(pickBtn);
      }

      row.onmouseenter = () => {
        if (cwdPop.selectedIdx !== idx) {
          cwdPop.selectedIdx = idx;
          list.querySelectorAll('.tw-cwd-item').forEach((el, i) => el.classList.toggle('is-selected', i === idx));
        }
      };

      list.appendChild(row);
    });

    positionCwdPop();
    const selEl = list.children[cwdPop.selectedIdx];
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });
  }

  async function loadCwdBrowser(targetDir) {
    cwdPop.loading = true;
    cwdPop.error = '';
    cwdPop.query = '';
    const search = container.querySelector('#twCwdSearch');
    if (search) search.value = '';
    renderCwdPop();
    try {
      const res = await api('termBrowseDirs', { dir: targetDir || currentTermCwd() });
      cwdPop.current = res.current;
      cwdPop.parent = res.parent || null;
      cwdPop.isDrives = Boolean(res.isDrives);
      cwdPop.dirs = res.dirs || [];
      cwdPop.loading = false;
      cwdPop.selectedIdx = cwdPop.parent && cwdPop.dirs.length ? 1 : 0;
      renderCwdPop();
      search?.focus();
    } catch (err) {
      cwdPop.loading = false;
      cwdPop.error = errorMsg(err);
      renderCwdPop();
    }
  }

  function openCwdPop() {
    closeContextMenu();
    closeQuickPop();
    const pop = container.querySelector('#twCwdPop');
    if (!pop) return;
    cwdPop.open = true;
    pop.hidden = false;
    updateFooterUI();
    void loadCwdBrowser(currentTermCwd());
    requestAnimationFrame(() => {
      positionCwdPop();
      container.querySelector('#twCwdSearch')?.focus();
    });
  }

  function closeCwdPop() {
    if (!cwdPop.open) return;
    cwdPop.open = false;
    const pop = container.querySelector('#twCwdPop');
    if (pop) pop.hidden = true;
    updateFooterUI();
  }

  async function selectTermCwd(nextDir) {
    if (!nextDir || nextDir === '__DRIVES__') return;
    closeCwdPop();
    try {
      const check = await api('termBrowseDirs', { dir: nextDir });
      const resolved = check.current;
      ui.termCwd = resolved === appState?.project ? null : resolved;

      dirCache.clear();
      expandedDirs.clear();
      expandedDirs.add('');

      const ws = activeWorkspace();
      const panes = ws ? collectPanes(ws.root) : [];
      let movedCount = 0;
      let hasSkippedLive = false;
      for (const pane of panes) {
        const sess = findSession(pane.sessionId);
        if ((!sess || !sess.closed) && !pane.engine && ['powershell', 'cmd', ''].includes(pane.profile || '')) {
          const res = await api('termChdir', { id: pane.sessionId, cwd: resolved }).catch(() => ({ changed: false }));
          if (res?.changed) {
            pane.cwd = res.cwd || resolved;
            movedCount++;
          } else {
            hasSkippedLive = true;
          }
        } else if (sess?.closed) {
          pane.cwd = resolved;
        } else {
          hasSkippedLive = true;
        }
      }

      void loadDir('');
      void refreshGitSummary();
      renderFileExplorer();
      renderStage();
      updateFooterUI();
      focusActive();

      const label = shortPath(resolved);
      if (movedCount > 0 && !hasSkippedLive) {
        toast(`Çalışma dizini değiştirildi: ${label}`);
      } else if (movedCount > 0) {
        toast(`Çalışma dizini: ${label} (Boştaki kabuklar taşındı; yeni oturumlar burada başlar)`);
      } else {
        toast(`Çalışma dizini seçildi: ${label} (Yeni oturumlar bu dizinde başlar)`);
      }
    } catch (err) {
      toast(errorMsg(err));
    }
  }

  function paletteItems() {
    const items = [];
    // Açık oturumlar
    for (const ws of ui.workspaces) {
      for (const p of collectPanes(ws.root)) {
        const m = metaFor(p, findSession(p.sessionId));
        items.push({
          label: `Oturuma geç: ${m.name} (${ws.name})`,
          hint: 'Oturum',
          run: () => {
            ui.activeWorkspaceId = ws.id;
            ws.activePaneId = p.id;
            ui.maximizedPaneId = null;
            renderAll();
            requestAnimationFrame(() => { fitAll(); focusActive(); });
          }
        });
      }
    }
    items.push(
      { label: 'Sağa Böl (Yanına Yeni Bölme Aç)', hint: 'Ctrl+Shift+D', run: () => void splitPaneAction(activePane()?.id, 'row') },
      { label: 'Aşağı Böl (Altına Yeni Bölme Aç)', hint: 'Ctrl+Shift+E', run: () => void splitPaneAction(activePane()?.id, 'col') },
      { label: 'Yanına Claude Code Aç', hint: 'Hızlı AI', run: () => void splitPaneAction(activePane()?.id, 'row', 'claude') },
      { label: 'Yanına Antigravity CLI Aç', hint: 'Hızlı AI', run: () => void splitPaneAction(activePane()?.id, 'row', 'gemini') },
      { label: 'Yanına Codex CLI Aç', hint: 'Hızlı AI', run: () => void splitPaneAction(activePane()?.id, 'row', 'codex') },
      { label: 'Yanına OpenCode CLI Aç', hint: 'Hızlı AI', run: () => void splitPaneAction(activePane()?.id, 'row', 'opencode') },
      { label: 'Remote Control (/remote-control)', hint: 'Ağ', run: () => openRemoteModal() },
      { label: `Git Değişiklik & Commit Paneli (+${ui.git.added || 0})`, hint: 'Git', run: () => toggleGitDrawer(true) },
      { label: 'Rich Input Çok Satırlı Modunu Değiştir', hint: 'Ctrl+G', run: () => toggleRichInput() },
      { label: 'Ajan Ağacı / Dosya Gezgini Aç-Kapa', hint: 'Ctrl+B', run: () => toggleSidebar() }
    );
    return items;
  }

  function openPalette() {
    ui.paletteOpen = true;
    ui.paletteIdx = 0;
    const modal = container.querySelector('#twPaletteModal');
    const input = container.querySelector('#twPaletteInput');
    if (!modal || !input) return;
    modal.hidden = false;
    input.value = '';
    renderPaletteList('');
    input.focus();
  }

  function closePalette() {
    ui.paletteOpen = false;
    const modal = container.querySelector('#twPaletteModal');
    if (modal) modal.hidden = true;
  }

  function renderPaletteList(query) {
    const list = container.querySelector('#twPaletteList');
    if (!list) return;
    const q = String(query || '').toLowerCase().trim();
    const filtered = paletteItems().filter(i => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q));
    ui.paletteIdx = Math.min(ui.paletteIdx, Math.max(0, filtered.length - 1));
    list.innerHTML = '';

    filtered.forEach((item, idx) => {
      const btnEl = document.createElement('button');
      btnEl.type = 'button';
      btnEl.className = `tw-palette-item${idx === ui.paletteIdx ? ' is-selected' : ''}`;
      btnEl.innerHTML = `<span>${esc(item.label)}</span><kbd class="tw-kbd">${esc(item.hint)}</kbd>`;
      btnEl.addEventListener('click', () => {
        closePalette();
        item.run();
      });
      list.appendChild(btnEl);
    });
    list._filtered = filtered;
  }

  function openRemoteModal() {
    ui.remoteOpen = true;
    const modal = container.querySelector('#twRemoteModal');
    const targetEl = container.querySelector('#twRemoteTarget');
    const p = activePane();
    if (targetEl && p) targetEl.textContent = metaFor(p, findSession(p.sessionId)).name;
    if (modal) modal.hidden = false;
  }

  function closeRemoteModal() {
    ui.remoteOpen = false;
    const modal = container.querySelector('#twRemoteModal');
    if (modal) modal.hidden = true;
  }

  /* =========================================================================
     PANEL TOGGLE & SESLİ KOMUT
     ========================================================================= */
  function toggleSidebar(forceTab = null) {
    const el = container.querySelector('#twSidebar');
    if (!el) return;
    if (forceTab && ui.sidebarOpen && ui.sidebarTab !== forceTab) {
      switchSidebarTab(forceTab);
      return;
    }
    ui.sidebarOpen = !ui.sidebarOpen;
    el.classList.toggle('is-hidden', !ui.sidebarOpen);
    if (forceTab && ui.sidebarOpen) switchSidebarTab(forceTab);
    updateFooterUI();
    scheduleFit();
  }

  function switchSidebarTab(tab) {
    ui.sidebarTab = tab;
    const pTree = container.querySelector('#twPanelTree');
    const pFiles = container.querySelector('#twPanelFiles');
    if (pTree) pTree.hidden = tab !== 'tree';
    if (pFiles) pFiles.hidden = tab !== 'files';
    container.querySelectorAll('[data-tw-stab]').forEach(b => {
      b.classList.toggle('is-active', b.dataset.twStab === tab);
    });
    if (tab === 'files' && !dirCache.has('')) void loadDir('');
  }

  function toggleGitDrawer(force = null) {
    ui.gitDrawerOpen = force !== null ? force : !ui.gitDrawerOpen;
    const drawer = container.querySelector('#twGitDrawer');
    if (drawer) drawer.hidden = !ui.gitDrawerOpen;
    if (ui.gitDrawerOpen) void refreshGitSummary();
    scheduleFit();
  }

  function toggleRichInput() {
    ui.richInput = !ui.richInput;
    renderStage();
    updateFooterUI();
    focusActive();
    toast(ui.richInput ? 'Rich Input (Shift+Enter) aktif.' : 'Doğrudan terminal girdisi aktif.');
  }

  function toggleVoice() {
    const btn = container.querySelector('#twFootMic');
    const micIcon = container.querySelector('#twMicIcon');
    const waves = container.querySelector('#twMicWaves');
    if (!btn) return;

    ui.micRecording = !ui.micRecording;
    btn.classList.toggle('is-active', ui.micRecording);
    if (micIcon) micIcon.hidden = ui.micRecording;
    if (waves) waves.hidden = !ui.micRecording;

    if (!ui.micRecording) {
      if (speechRec) {
        try { speechRec.stop(); } catch { }
        speechRec = null;
      }
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      ui.micRecording = false;
      btn.classList.remove('is-active');
      if (micIcon) micIcon.hidden = false;
      if (waves) waves.hidden = true;
      toast('Bu ortamda tarayıcı ses tanıma servisi kullanılamıyor.');
      return;
    }

    try {
      speechRec = new SpeechRecognition();
      speechRec.lang = 'tr-TR';
      speechRec.interimResults = false;
      speechRec.onresult = ev => {
        const text = ev.results?.[0]?.[0]?.transcript || '';
        if (text) {
          insertTextIntoActive(text, false);
          toast('Sesli metin eklendi.');
        }
        if (ui.micRecording) toggleVoice();
      };
      speechRec.onerror = () => {
        toast('Ses tanıma başlatılamadı (mikrofon izni veya ağ gerekli).');
        if (ui.micRecording) toggleVoice();
      };
      speechRec.onend = () => {
        if (ui.micRecording) toggleVoice();
      };
      speechRec.start();
      toast('Mikrofon dinleniyor… Konuşabilirsin.');
    } catch {
      if (ui.micRecording) toggleVoice();
      toast('Ses tanıma başlatılamadı.');
    }
  }

  /* =========================================================================
     OLAY BAĞLANTILARI
     ========================================================================= */
  function bindShellEvents() {
    const $id = id => container.querySelector(id);

    $id('#twToggleSidebar').onclick = () => toggleSidebar();
    $id('#twNewWs').onclick = () => void createWorkspaceAction('powershell');
    $id('#twTabsRail').addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.currentTarget.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
    $id('#twOpenPalette').onclick = () => openPalette();
    $id('#twTopDiff').onclick = () => toggleGitDrawer();

    $id('#twLaunchSelect').onchange = e => {
      ui.selectedLaunch = e.target.value;
      populateModelAndEffortOptions();
    };
    $id('#twModelSelect').onchange = e => {
      ui.selectedModel = e.target.value;
      if (isAiLaunch(ui.selectedLaunch)) ui.modelByEngine[ui.selectedLaunch] = ui.selectedModel;
      populateModelAndEffortOptions();
    };
    $id('#twEffortSelect').onchange = e => { ui.selectedEffort = e.target.value; };
    $id('#twQuickAiSplit').onclick = () => void splitPaneAction(activePane()?.id, 'row', ui.selectedLaunch || 'claude');
    $id('#twLaunchBtn').onclick = e => void launchInActiveOrSplit(e.shiftKey);

    $id('#twSplitRight').onclick = () => void splitPaneAction(activePane()?.id, 'row', 'powershell');
    $id('#twSplitDown').onclick = () => void splitPaneAction(activePane()?.id, 'col', 'powershell');
    $id('#twCopySel').onclick = async () => {
      const p = activePane();
      const term = p ? views.get(p.sessionId)?.terminal : null;
      if (term?.hasSelection()) {
        await navigator.clipboard.writeText(term.getSelection());
        toast('Seçili metin kopyalandı.');
      } else {
        toast('Önce terminalde metin seç.');
      }
    };
    $id('#twMaxPane').onclick = () => {
      const p = activePane();
      if (!p) return;
      ui.maximizedPaneId = ui.maximizedPaneId === p.id ? null : p.id;
      renderStage();
    };

    $id('#twProfileMenu').onclick = e => {
      const btnEl = e.target.closest('[data-tw-profile]');
      if (!btnEl) return;
      $id('#twProfilePop').open = false;
      void createWorkspaceAction(btnEl.dataset.twProfile);
    };

    container.querySelectorAll('[data-tw-stab]').forEach(btnEl => {
      btnEl.onclick = () => switchSidebarTab(btnEl.dataset.twStab);
    });
    $id('#twTreeAddAi').onclick = () => void splitPaneAction(activePane()?.id, 'row', ui.selectedLaunch || 'claude');
    container.querySelectorAll('[data-tw-spawn]').forEach(btnEl => {
      btnEl.onclick = () => void splitPaneAction(activePane()?.id, 'row', btnEl.dataset.twSpawn);
    });

    // Git Drawer
    $id('#twCloseGitDrawer').onclick = () => toggleGitDrawer(false);
    $id('#twGitRefresh').onclick = () => void refreshGitSummary();
    $id('#twQuickCommit').onclick = async () => {
      const input = $id('#twCommitInput');
      const msg = input.value.trim();
      if (!ui.git.isRepo) return toast('Bu klasörde Git deposu yok.');
      if (!msg) { input.focus(); return toast('Önce bir commit mesajı yaz.'); }
      try {
        await api('stageAll', { cwd: currentTermCwd() });
        await api('commit', { message: msg, cwd: currentTermCwd() });
        input.value = '';
        ui.selectedDiffFile = '';
        $id('#twGitDiffBox').hidden = true;
        await refreshGitSummary();
        toast(`Commit oluşturuldu: "${msg}"`);
      } catch (err) {
        toast(errorMsg(err));
      }
    };

    // Footer kontrolleri
    $id('#twFootSpark').onclick = e => {
      const html = '<div class="tw-ctx-head"><span>Hızlı AI Komut Şablonları</span></div>'
        + QUICK_PROMPTS.map((q, i) => `<button type="button" data-pop-val="${i}" class="tw-ctx-item"><span>✦ ${esc(q.title)}</span></button>`).join('');
      openQuickPop(e.currentTarget, html, idx => {
        const picked = QUICK_PROMPTS[Number(idx)];
        if (!picked) return;
        if (!ui.richInput) toggleRichInput();
        insertTextIntoActive(picked.text, false);
      });
    };
    $id('#twFootPlus').onclick = () => void splitPaneAction(activePane()?.id, 'row', 'powershell');
    $id('#twFootMic').onclick = () => toggleVoice();
    $id('#twFootGit').onclick = () => toggleGitDrawer();
    $id('#twFootRemote').onclick = () => openRemoteModal();
    $id('#twFootExplorer').onclick = () => toggleSidebar('files');
    $id('#twFootRich').onclick = () => toggleRichInput();

    $id('#twFootCwd').onclick = () => {
      if (cwdPop.open) closeCwdPop();
      else openCwdPop();
    };
    $id('#twCwdPop').onclick = e => e.stopPropagation();
    $id('#twCwdUseBtn').onclick = () => {
      if (!cwdPop.isDrives && cwdPop.current) void selectTermCwd(cwdPop.current);
    };
    $id('#twCwdReset').onclick = () => {
      if (appState?.project) void selectTermCwd(appState.project);
    };
    $id('#twCwdCopy').onclick = async () => {
      const pathToCopy = (!cwdPop.isDrives && cwdPop.current) || currentTermCwd();
      if (pathToCopy) {
        await navigator.clipboard.writeText(pathToCopy).catch(() => { });
        toast('Dizin yolu panoya kopyalandı.');
      }
    };
    $id('#twCwdSearch').oninput = e => {
      cwdPop.query = e.target.value;
      cwdPop.selectedIdx = 0;
      renderCwdPop();
    };
    $id('#twCwdSearch').onkeydown = e => {
      const items = cwdPopEntries();
      if (e.key === 'ArrowDown' && items.length) {
        e.preventDefault();
        cwdPop.selectedIdx = (cwdPop.selectedIdx + 1) % items.length;
        renderCwdPop();
      } else if (e.key === 'ArrowUp' && items.length) {
        e.preventDefault();
        cwdPop.selectedIdx = (cwdPop.selectedIdx - 1 + items.length) % items.length;
        renderCwdPop();
      } else if (e.key === 'ArrowRight' && items[cwdPop.selectedIdx]?.kind === 'dir') {
        e.preventDefault();
        void loadCwdBrowser(items[cwdPop.selectedIdx].path);
      } else if ((e.key === 'ArrowLeft' || (e.key === 'Backspace' && !e.target.value)) && cwdPop.parent) {
        e.preventDefault();
        void loadCwdBrowser(cwdPop.parent);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const cur = items[cwdPop.selectedIdx];
        if ((e.ctrlKey || e.metaKey || e.shiftKey) && cur?.kind === 'dir') {
          void selectTermCwd(cur.path);
        } else if ((e.ctrlKey || e.metaKey || e.shiftKey) && !cwdPop.isDrives && cwdPop.current) {
          void selectTermCwd(cwdPop.current);
        } else if (cur) {
          void loadCwdBrowser(cur.path);
        } else if (!cwdPop.isDrives && cwdPop.current) {
          void selectTermCwd(cwdPop.current);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeCwdPop();
        focusActive();
      }
    };
    $id('#twFootBranch').onclick = async e => {
      await refreshGitSummary();
      if (!ui.git.isRepo || !ui.git.branches?.length) return toast('Değiştirilecek yerel Git dalı bulunamadı.');
      const html = '<div class="tw-ctx-head"><span>Git Dalına Geç</span></div>'
        + ui.git.branches.map(b => `<button type="button" data-pop-val="${esc(b)}" class="tw-ctx-item"><span>${b === ui.git.branch ? '✓ ' : '  '}${esc(b)}</span></button>`).join('');
      openQuickPop(e.currentTarget, html, async branch => {
        if (branch === ui.git.branch) return;
        try {
          await api('gitCheckout', { branch, cwd: currentTermCwd() });
          await refreshGitSummary();
          toast(`Git dalı değiştirildi: ${branch}`);
        } catch (err) {
          toast(errorMsg(err));
        }
      });
    };

    // Context Menu
    $id('#twCtxMenu').onclick = async e => {
      const btnEl = e.target.closest('[data-tw-ctx]');
      if (!btnEl || !ui.contextPaneId) return;
      const act = btnEl.dataset.twCtx;
      const targetId = ui.contextPaneId;
      closeContextMenu();

      if (act === 'split-right') void splitPaneAction(targetId, 'row', 'powershell');
      else if (act === 'split-down') void splitPaneAction(targetId, 'col', 'powershell');
      else if (act === 'ai-claude') void splitPaneAction(targetId, 'row', 'claude');
      else if (act === 'ai-gemini') void splitPaneAction(targetId, 'row', 'gemini');
      else if (act === 'ai-codex') void splitPaneAction(targetId, 'col', 'codex');
      else if (act === 'ai-opencode') void splitPaneAction(targetId, 'col', 'opencode');
      else if (act === 'maximize') {
        ui.maximizedPaneId = ui.maximizedPaneId === targetId ? null : targetId;
        renderStage();
      } else if (act === 'copy') {
        const ws = activeWorkspace();
        const p = ws ? findPane(ws.root, targetId) : null;
        const term = p ? views.get(p.sessionId)?.terminal : null;
        if (term?.hasSelection()) {
          await navigator.clipboard.writeText(term.getSelection());
          toast('Seçili metin kopyalandı.');
        } else toast('Önce terminalde metin seç.');
      } else if (act === 'clear') {
        const ws = activeWorkspace();
        const p = ws ? findPane(ws.root, targetId) : null;
        if (p) views.get(p.sessionId)?.terminal.clear();
      } else if (act === 'close') {
        void closePaneAction(targetId);
      }
    };

    // Palet olayları
    $id('#twPaletteInput').oninput = e => {
      ui.paletteIdx = 0;
      renderPaletteList(e.target.value);
    };
    $id('#twPaletteInput').onkeydown = e => {
      const list = $id('#twPaletteList');
      const items = list?._filtered || [];
      if (e.key === 'ArrowDown' && items.length) {
        e.preventDefault();
        ui.paletteIdx = (ui.paletteIdx + 1) % items.length;
        renderPaletteList(e.target.value);
      } else if (e.key === 'ArrowUp' && items.length) {
        e.preventDefault();
        ui.paletteIdx = (ui.paletteIdx - 1 + items.length) % items.length;
        renderPaletteList(e.target.value);
      } else if (e.key === 'Enter' && items[ui.paletteIdx]) {
        e.preventDefault();
        const chosen = items[ui.paletteIdx];
        closePalette();
        chosen.run();
      }
    };
    $id('#twPaletteModal').onclick = e => {
      if (e.target.id === 'twPaletteModal') closePalette();
    };

    // Remote Modal
    $id('#twCloseRemote').onclick = () => closeRemoteModal();
    $id('#twRemoteModal').onclick = e => {
      if (e.target.id === 'twRemoteModal') closeRemoteModal();
    };
    $id('#twCopyRemoteCmd').onclick = async () => {
      await navigator.clipboard.writeText('/remote-control').catch(() => { });
      toast('/remote-control panoya kopyalandı.');
    };
    $id('#twSendRemoteCmd').onclick = () => {
      const p = activePane();
      if (!p) return;
      ui.remoteActive = true;
      updateFooterUI();
      closeRemoteModal();
      void api('termwrite', { id: p.sessionId, data: '/remote-control\r' }).catch(err => toast(errorMsg(err)));
      toast('/remote-control aktif terminale gönderildi.');
    };

    // Dış tıklama menü kapatma
    document.addEventListener('click', e => {
      if (!isVisible()) return;
      if (!e.target.closest('#twCtxMenu')) closeContextMenu();
      if (!e.target.closest('#twQuickPop') && !e.target.closest('#twFootSpark') && !e.target.closest('#twFootBranch')) closeQuickPop();
      if (!e.composedPath().some(el => el?.id === 'twCwdPop' || el?.id === 'twFootCwd')) closeCwdPop();
      const pop = $id('#twProfilePop');
      if (pop?.open && !pop.contains(e.target)) pop.open = false;
    });

    // Global kısayollar (yalnızca terminal sayfası açıkken; capture fazında xterm'den önce yakalar)
    window.addEventListener('keydown', e => {
      if (!isVisible()) return;
      const terminal = views.get(activePane()?.sessionId)?.terminal;
      if (e.target.closest?.('.tw-xterm-host') && usesNativeTerminalInput(terminal)) return;
      const key = e.key.toLowerCase();

      if ((e.ctrlKey || e.metaKey) && key === 'x') {
        ctrlXPending = true;
        clearTimeout(ctrlXTimer);
        ctrlXTimer = setTimeout(() => { ctrlXPending = false; }, 1200);
        return;
      }
      if (ctrlXPending && (e.ctrlKey || e.metaKey) && key === 'a') {
        e.preventDefault();
        ctrlXPending = false;
        const p = activePane();
        if (p) {
          p.pluginOpen = !p.pluginOpen;
          const bar = views.get(p.sessionId)?.host.closest('.tw-pane-card')?.querySelector('.tw-plugin-bar');
          if (bar) renderPluginBar(bar, p);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'k') {
        e.preventDefault();
        ui.paletteOpen ? closePalette() : openPalette();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'g') {
        e.preventDefault();
        toggleRichInput();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'b') {
        e.preventDefault();
        toggleSidebar();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'd') {
        e.preventDefault();
        void splitPaneAction(activePane()?.id, 'row', 'powershell');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'e') {
        e.preventDefault();
        void splitPaneAction(activePane()?.id, 'col', 'powershell');
      } else if (e.key === 'Escape') {
        closePalette();
        closeContextMenu();
        closeQuickPop();
        closeCwdPop();
        closeRemoteModal();
      }
    }, true);

    window.addEventListener('resize', () => {
      if (isVisible()) scheduleFit();
    });
  }

  /* =========================================================================
     DIŞA AÇIK KONTROL ARAYÜZÜ (app.js entegrasyonu)
     ========================================================================= */
  function updatePaneWorkingStates() {
    container.querySelectorAll('.tw-pane-card').forEach(card => {
      const sid = card.dataset.session;
      const sess = findSession(sid);
      const isWorking = Boolean(sess && !sess.closed && sess.working);
      card.classList.toggle('is-working', isWorking);
      const stateEl = card.querySelector('.tw-pane-state');
      if (stateEl) {
        stateEl.classList.toggle('is-working', isWorking);
        stateEl.textContent = isWorking ? `● ${sess?.activity || 'Çalışıyor'}` : (sess?.closed ? '✕ Kapalı' : '● Hazır');
      }
    });
  }

  return {
    setState(nextState) {
      appState = nextState;
      if (!shellMounted) return;
      populateModelAndEffortOptions();
      // Backend'deki oturum adlarını workspace başlıklarıyla senkron tut
      for (const ws of ui.workspaces) {
        const panes = collectPanes(ws.root);
        if (panes.length === 1) {
          const sess = findSession(panes[0].sessionId);
          if (sess?.label) ws.name = sess.label;
        }
      }
      if (isVisible()) {
        renderWorkspaceTabs();
        renderSidebarTree();
        updatePaneWorkingStates();
        updateFooterUI();
      }
    },

    async activate(focusSessionId = null) {
      mountShell();
      ensureInitialWorkspace();

      if (focusSessionId) {
        this.openSession(focusSessionId);
      } else {
        const p = activePane();
        if (p && p.sessionId === 'shell' && !(appState?.terminals || []).some(t => t.id === 'shell' && !t.closed)) {
          renderStage();
          fitAll();
          const entry = views.get('shell');
          const grid = entry?.opened ? { cols: entry.terminal.cols, rows: entry.terminal.rows } : measurePaneGrid(p.id);
          await api('terminal', { id: 'shell', cwd: currentTermCwd(), ...grid }).catch(e => toast(errorMsg(e)));
          appState = await api('state').catch(() => appState);
        }
      }

      renderAll();
      void refreshGitSummary();
      if (!dirCache.has('')) void loadDir('');
      clearInterval(gitPollTimer);
      gitPollTimer = setInterval(() => {
        if (isVisible()) void refreshGitSummary();
      }, 6000);
      requestAnimationFrame(() => {
        fitAll();
        focusActive();
      });
    },

    openSession(sessionId) {
      if (!sessionId) return;
      userClosedAll = false;
      mountShell();
      ensureInitialWorkspace();
      for (const ws of ui.workspaces) {
        const found = findPaneBySession(ws.root, sessionId);
        if (found) {
          ui.activeWorkspaceId = ws.id;
          ws.activePaneId = found.id;
          ui.maximizedPaneId = null;
          if (isVisible()) {
            renderAll();
            requestAnimationFrame(() => { fitAll(); focusActive(); });
          }
          return;
        }
      }
      const sess = findSession(sessionId);
      const pane = makePaneRecord(sessionId, {
        engine: sess?.engine || '',
        model: sess?.model || '',
        effort: sess?.effort || '',
        profile: sess?.profile || '',
        cwd: sess?.cwd || currentTermCwd(),
        title: sess?.label || 'Terminal'
      });
      const ws = { id: genWsId(), name: pane.title, root: pane, activePaneId: pane.id };
      ui.workspaces.push(ws);
      ui.activeWorkspaceId = ws.id;
      ui.maximizedPaneId = null;
      if (isVisible()) {
        renderAll();
        requestAnimationFrame(() => { fitAll(); focusActive(); });
      }
    },

    onData({ id, data }) {
      const v = views.get(id);
      if (v?.opened) v.terminal.write(data);
      else buffers.set(id, ((buffers.get(id) || '') + data).slice(-120000));
    },

    fit() {
      scheduleFit();
    },

    reset() {
      closeCwdPop();
      ui.termCwd = null;
      clearInterval(gitPollTimer);
      gitPollTimer = null;
      for (const v of views.values()) {
        resizeObserver?.unobserve(v.host);
        v.terminal.dispose();
        v.host.remove();
      }
      views.clear();
      buffers.clear();
      dirCache.clear();
      expandedDirs.clear();
      expandedDirs.add('');
      userClosedAll = false;
      ui.workspaces = [];
      ui.activeWorkspaceId = null;
      ui.maximizedPaneId = null;
      ui.selectedDiffFile = '';
      ui.selectedDiffText = '';
      ui.git = { isRepo: false, branch: '', branches: [], filesCount: 0, added: 0, removed: 0, changedFiles: [] };
      if (shellMounted) {
        ensureInitialWorkspace();
        renderAll();
      }
    }
  };
}

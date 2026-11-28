'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const {
  BrowserManager,
  BROWSER_PARTITION,
  normalizeBrowserUrl,
  friendlySiteLabel,
  recordProjectHistory
} = require('../browser-manager.cjs');
const { KatmanMcpBridge, BROWSER_TOOLS } = require('../katman-mcp-bridge.cjs');

function createMockView() {
  let currentUrl = '';
  let currentTitle = 'Mock Page';
  const listeners = new Map();
  const executed = [];
  const view = {
    bounds: null,
    setBounds(b) { this.bounds = b; },
    setBackgroundColor() { },
    webContents: {
      executed,
      async loadURL(u) {
        currentUrl = u;
        if (u.includes('youtube.com')) currentTitle = 'YouTube';
        else if (u.includes('localhost:3000')) currentTitle = 'Local Dev App';
        else currentTitle = 'Example Title';
      },
      getURL: () => currentUrl,
      getTitle: () => currentTitle,
      isLoading: () => false,
      canGoBack: () => true,
      canGoForward: () => false,
      on(ev, fn) {
        const list = listeners.get(ev) || [];
        list.push(fn);
        listeners.set(ev, list);
      },
      once(ev, fn) {
        this.on(ev, fn);
      },
      setWindowOpenHandler() { },
      async executeJavaScript(script) {
        executed.push(script);
        if (script.includes('__katmanRefs')) {
          if (script.includes('el.click()')) return { ok: true, tag: 'button', label: 'Submit' };
          if (script.includes('dispatchEvent')) return { ok: true, tag: 'input', submitted: true };
          return {
            url: currentUrl || 'http://localhost:3000',
            title: currentTitle,
            scroll: { y: 0, height: 1800, viewport: 720 },
            elements: [{ ref: 'e1', role: 'button', label: 'Submit' }],
            text: 'Merhaba Katman Tarayıcı'
          };
        }
        return { ok: true, y: 600, height: 1800, viewport: 720 };
      },
      async capturePage() {
        const makeImg = (w, h) => ({
          isEmpty: () => false,
          getSize: () => ({ width: w, height: h }),
          resize: ({ width }) => makeImg(width, Math.round(h * (width / w))),
          toJPEG: () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
          toPNG: () => Buffer.from([0x89, 0x50, 0x4e, 0x47])
        });
        return makeImg(1920, 1080);
      },
      close() { }
    }
  };
  return view;
}

function createMockWin() {
  const attached = new Set();
  return {
    attached,
    isDestroyed: () => false,
    contentView: {
      addChildView(v) { attached.add(v); },
      removeChildView(v) { attached.delete(v); }
    }
  };
}

test('normalizeBrowserUrl: localhost, domain, search and scheme security', () => {
  assert.equal(normalizeBrowserUrl('localhost:3000'), 'http://localhost:3000');
  assert.equal(normalizeBrowserUrl('127.0.0.1:5173/app'), 'http://127.0.0.1:5173/app');
  assert.equal(normalizeBrowserUrl('youtube.com'), 'https://youtube.com');
  assert.equal(normalizeBrowserUrl('https://github.com/openai'), 'https://github.com/openai');
  assert.match(normalizeBrowserUrl('katman electron browser'), /^https:\/\/www\.google\.com\/search\?q=/);

  assert.throws(() => normalizeBrowserUrl('javascript:alert(1)'), /Güvenlik/);
  assert.throws(() => normalizeBrowserUrl('file:///C:/Windows/win.ini'), /Güvenlik/);
  assert.throws(() => normalizeBrowserUrl('data:text/html,<h1>x</h1>'), /Güvenlik/);
  assert.equal(BROWSER_PARTITION, 'persist:katman-browser');
});

test('recordProjectHistory: friendly labels, deduplication, and Google search skip', () => {
  const s = {};
  recordProjectHistory(s, 'https://www.youtube.com/watch?v=123', 'Video - YouTube');
  recordProjectHistory(s, 'https://play.google.com/console/u/0/developers', 'Google Play Console');
  recordProjectHistory(s, 'https://www.google.com/search?q=test', 'test - Google');
  recordProjectHistory(s, 'https://www.youtube.com/feed/subscriptions', 'Subscriptions - YouTube');

  assert.equal(s.browser.history.length, 2);
  assert.equal(s.browser.history[0].label, 'YouTube');
  assert.equal(s.browser.history[0].visits, 2);
  assert.equal(s.browser.history[1].label, 'Play Console');
  assert.equal(friendlySiteLabel('http://localhost:5173/test', '').label, 'Localhost:5173');
});

test('BrowserManager: tabs, bounds, suspension, token-budget snapshot, and AgentShot', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-browser-test-'));
  try {
    const s = {};
    const win = createMockWin();
    const bm = new BrowserManager({
      getWin: () => win,
      getState: () => s,
      getAttachDir: () => tmpDir,
      createView: createMockView
    });

    const snap0 = bm.setPanelOpen(true);
    assert.equal(snap0.open, true);
    assert.equal(snap0.tabs.length, 1);
    assert.equal(snap0.tabs[0].isNewTab, true);
    assert.equal(win.attached.size, 0);

    bm.setBounds({ x: 500, y: 80, width: 620, height: 700 });
    await bm.navigate('localhost:3000', { fromAgent: true });
    assert.equal(win.attached.size, 1);
    assert.equal(s.browser.history.length, 1);

    bm.setSuspended(true);
    assert.equal(win.attached.size, 0);
    bm.setSuspended(false);
    assert.equal(win.attached.size, 1);

    bm.updateSettings({ maxSnapshotTokens: 600 });
    const dom = await bm.getDomSnapshot({ maxTokens: 4000 });
    assert.equal(dom.tokenBudget, 600);
    assert.equal(dom.elements[0].ref, 'e1');

    const shot = await bm.captureScreenshot({ saveToAttach: true });
    assert.equal(shot.width, 1024);
    assert.equal(shot.mimeType, 'image/jpeg');
    assert.ok(shot.file && fs.existsSync(shot.file.path));
    assert.ok(shot.file.path.startsWith(tmpDir));

    bm.removeHistoryItem(s.browser.history[0].key);
    assert.equal(s.browser.history.length, 0);
    bm.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BrowserManager: native view bounds follow UI zoom (CSS px -> window DIP)', async () => {
  const win = { ...createMockWin(), webContents: { getZoomFactor: () => 1.25 } };
  const bm = new BrowserManager({ getWin: () => win, getState: () => ({}), getAttachDir: () => os.tmpdir(), createView: createMockView });
  bm.setPanelOpen(true);
  bm.setBounds({ x: 400, y: 80, width: 640, height: 720 });
  await bm.navigate('localhost:3000');
  const [view] = win.attached;
  assert.deepEqual(view.bounds, { x: 500, y: 100, width: 800, height: 900 });
  bm.dispose();
});

test('KatmanMcpBridge: browser MCP tools, screenshot image block, and agentEnabled guard', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-browser-mcp-'));
  const s = {};
  const win = createMockWin();
  const bm = new BrowserManager({
    getWin: () => win,
    getState: () => s,
    getAttachDir: () => tmpDir,
    createView: createMockView
  });
  const capturedHooks = [];
  const bridge = new KatmanMcpBridge({
    getBrowser: () => bm,
    onBrowserScreenshot: (ctx, shot, note) => {
      capturedHooks.push({ sessionKey: ctx.sessionKey, note, file: shot.file?.path });
    }
  });

  try {
    const info = await bridge.start();
    const ticket = bridge.issueBrowserTicket({ sessionKey: 'normal:c1', access: 'full', project: tmpDir });
    // engine.invocation url+token ister; url yoksa katman_team sunucusu hiç bağlanmaz.
    assert.equal(ticket.url, info.url);
    const again = bridge.issueBrowserTicket({ sessionKey: 'normal:c1', access: 'full', project: tmpDir });
    assert.equal(again.token, ticket.token, 'Aynı oturum aynı bileti yeniden kullanmalı');
    const inv = require('../engine.cjs').invocation({ engine: 'codex', access: 'full', katmanMcp: ticket }, 'x', tmpDir);
    assert.ok(inv.flags.some(f => String(f).includes('mcp_servers.katman_team.url')), 'Codex çağrısı katman_team sunucusunu bağlamalı');

    const rpc = async (method, params = {}) => {
      const res = await fetch(info.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${ticket.token}`,
          'mcp-protocol-version': '2025-03-26'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      return res.json();
    };

    const listed = await rpc('tools/list');
    const names = listed.result.tools.map(t => t.name);
    for (const tool of BROWSER_TOOLS) assert.ok(names.includes(tool), `Eksik MCP aracı: ${tool}`);

    const opened = await rpc('tools/call', { name: 'browser_open', arguments: { url: 'localhost:3000' } });
    assert.equal(opened.result.isError, undefined);
    assert.equal(bm.panelOpen, true);

    const snapped = await rpc('tools/call', { name: 'browser_snapshot', arguments: {} });
    const snapJson = JSON.parse(snapped.result.content[0].text);
    assert.equal(snapJson.elements[0].ref, 'e1');

    const clicked = await rpc('tools/call', { name: 'browser_click', arguments: { target: '@e1' } });
    assert.equal(JSON.parse(clicked.result.content[0].text).ok, true);

    const typed = await rpc('tools/call', { name: 'browser_type', arguments: { target: '@e1', text: 'test', submit: true } });
    assert.equal(JSON.parse(typed.result.content[0].text).ok, true);

    const scrolled = await rpc('tools/call', { name: 'browser_scroll', arguments: { direction: 'down', amount: 400 } });
    assert.equal(JSON.parse(scrolled.result.content[0].text).ok, true);

    const shotRes = await rpc('tools/call', { name: 'browser_screenshot', arguments: { note: 'Ana ekran' } });
    assert.equal(shotRes.result.content.length, 2);
    assert.equal(shotRes.result.content[1].type, 'image');
    assert.equal(shotRes.result.content[1].mimeType, 'image/jpeg');
    assert.equal(capturedHooks.length, 1);
    assert.equal(capturedHooks[0].note, 'Ana ekran');
    assert.ok(capturedHooks[0].file && fs.existsSync(capturedHooks[0].file));

    bm.updateSettings({ agentEnabled: false });
    const denied = await rpc('tools/call', { name: 'browser_snapshot', arguments: {} });
    assert.equal(denied.result.isError, true);
    assert.match(denied.result.content[0].text, /kapattı/i);
  } finally {
    await bridge.stop();
    bm.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('browserPanelHtml: renders tabs, AgentShot button, and per-project history cards', async () => {
  const mod = await import(pathToFileURL(path.resolve(__dirname, '../ui/browser-panel.js')).href);
  const html = mod.browserPanelHtml({
    open: true,
    activeTabId: 't1',
    tabs: [{ id: 't1', title: 'Yeni sekme', url: '', isNewTab: true, loading: false, canGoBack: false, canGoForward: false }],
    settings: { agentEnabled: true, maxSnapshotTokens: 1200, autoOpenOnAgent: true },
    history: [{ key: 'https://www.youtube.com', url: 'https://www.youtube.com', host: 'youtube.com', label: 'YouTube' }]
  }, { settingsOpen: true });

  assert.match(html, /id="katmanBrowserPane"/);
  assert.match(html, /AgentShot/);
  assert.match(html, /YouTube/);
  assert.match(html, /Bu projedeki siteler/);
  assert.match(html, /1\.200 token/);
});

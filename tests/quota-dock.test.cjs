const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const loadDock = () => import(pathToFileURL(path.resolve(__dirname, '../ui/quota-dock.js')).href);
const loadDir = () => import(pathToFileURL(path.resolve(__dirname, '../ui/session-directory.js')).href);

function fakeStorage() {
  const map = new Map();
  return {
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
}

test('quotaDockHtml seçilen motorlar için 5 saatlik ve haftalık limitleri kompakt gösterir', async () => {
  globalThis.localStorage = fakeStorage();
  const { quotaDockHtml, toggleQuotaDockEngine, toggleQuotaDockCollapsed, quotaDockEngines } = await loadDock();

  assert.deepEqual(quotaDockEngines(), ['claude', 'codex']);
  const now = Math.floor(Date.now() / 1000);
  const state = {
    engines: {
      claude: { installed: true, auth: 'Bağlı', quota: { primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: now + 7200 }, secondary: { usedPercent: 78, windowDurationMins: 10080, resetsAt: now + 172800 } } },
      codex: { installed: true, auth: 'Bağlı', quota: { primary: { usedPercent: 93, windowDurationMins: 300, resetsAt: now + 3600 }, secondary: { usedPercent: 18, windowDurationMins: 10080 } } },
      gemini: { installed: true, auth: 'Bağlı', quota: {} }
    }
  };

  const html = quotaDockHtml(state);
  assert.match(html, /Limitler/);
  assert.match(html, /data-dq-engine="claude"/);
  assert.match(html, /data-dq-engine="codex"/);
  assert.doesNotMatch(html, /data-dq-engine="gemini"/);
  assert.match(html, /%42/);
  assert.match(html, /%78/);
  assert.match(html, /%93/);
  assert.match(html, /is-warn/);
  assert.match(html, /is-crit/);

  // Motor seçimi: codex kapat, gemini ekle
  toggleQuotaDockEngine('codex');
  toggleQuotaDockEngine('gemini');
  const html2 = quotaDockHtml(state, { settingsOpen: true });
  assert.match(html2, /data-dq-engine="claude"/);
  assert.match(html2, /data-dq-engine="gemini"/);
  assert.doesNotMatch(html2, /data-dq-engine="codex"/);
  assert.match(html2, /Gösterilecek motorlar/);

  // Daraltma durumu
  toggleQuotaDockCollapsed();
  const collapsed = quotaDockHtml(state);
  assert.match(collapsed, /is-collapsed/);
  assert.doesNotMatch(collapsed, /dq-body/);
});

test('sessionDirectory sol panelin altına dirQuotaDock bileşenini oturum listesiyle çakışmadan yerleştirir', async () => {
  globalThis.localStorage = fakeStorage();
  const { sessionDirectory } = await loadDir();
  const state = {
    agents: [],
    teams: [],
    engines: { claude: { installed: true, quota: { primary: { usedPercent: 25, windowDurationMins: 300 } } } }
  };
  const html = sessionDirectory(state, { mode: 'normal', rows: [], current: '', seen: {}, ui: { query: '', filter: 'all' } });
  const listIdx = html.indexOf('class="session-list"');
  const dockIdx = html.indexOf('id="dirQuotaDock"');
  assert.ok(listIdx > 0 && dockIdx > listIdx, 'Limit kutusu oturum listesinin altında yer almalı');
});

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

test('parseAgyUsage Antigravity /usage JSON çıktısından 5 saatlik, haftalık ve model grubu limitlerini çıkarır', async () => {
  const { parseAgyUsage } = require('../engine.cjs');
  const raw = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            description: 'Gemini 4 Neon, Hydrogen, Flash',
            buckets: [
              { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.22, reset_time: '2026-11-28T14:00:56Z' },
              { id: 'gemini-5h', window: '5h', remaining_fraction: 0.03, reset_time: '2026-11-23T15:55:06Z' }
            ]
          },
          {
            name: 'Claude and GPT models',
            buckets: [
              { id: '3p-weekly', window: 'weekly', remaining_fraction: 0.35, reset_time: '2026-11-27T23:15:47Z' },
              { id: '3p-5h', window: '5h', remaining_fraction: 1, reset_time: '2026-11-23T20:38:21Z' }
            ]
          },
          {
            name: 'Gemini 4 Argon',
            buckets: [
              { id: 'gemini-argon-wtu-weekly', window: 'weekly', remaining_fraction: 0.8, reset_time: '2026-11-30T15:38:21Z' }
            ]
          }
        ]
      }
    }
  });
  const parsed = parseAgyUsage(raw, 1700000000000);
  assert.ok(parsed);
  assert.equal(parsed.primary.usedPercent, 97);
  assert.equal(parsed.primary.remainingPercent, 3);
  assert.equal(parsed.primary.windowDurationMins, 300);
  assert.equal(parsed.secondary.usedPercent, 78);
  assert.equal(parsed.secondary.windowDurationMins, 10080);
  assert.equal(parsed.groups.length, 3);
  assert.deepEqual(parsed.groups.map(g => g.id), ['gemini', 'claude-gpt', 'argon']);
  assert.equal(parsed.groups[1].primary.usedPercent, 0);
  assert.equal(parsed.groups[1].secondary.usedPercent, 65);
  assert.equal(parsed.groups[2].secondary.usedPercent, 20);

  globalThis.localStorage = fakeStorage();
  const { quotaDockHtml, setQuotaDockEngines } = await loadDock();
  setQuotaDockEngines(['gemini']);
  const html = quotaDockHtml({ engines: { gemini: { installed: true, auth: 'Bağlı', quota: parsed } } });
  assert.match(html, /data-dq-engine="gemini"/);
  assert.match(html, /data-dq-group="gemini"/);
  assert.match(html, /data-dq-group="claude-gpt"/);
  assert.match(html, /data-dq-group="argon"/);
  assert.match(html, /%97/);
  assert.match(html, /%78/);
  assert.match(html, /%65/);
  assert.match(html, /%20/);
});

test('quotaStripHtml ofis başlığında yalnız kurulu motorları ve en dolu grup penceresini gösterir', async () => {
  globalThis.localStorage = fakeStorage();
  const { quotaStripHtml, quotaDockEngines, toggleQuotaDockEngine, setQuotaDockEngines } = await loadDock();
  const html = quotaStripHtml({
    engines: {
      claude: { installed: true, auth: 'Bağlı', quota: { primary: { usedPercent: 42 }, secondary: { usedPercent: 91 } } },
      codex: { installed: false, quota: {} },
      gemini: { installed: true, quota: { groups: [
        { id: 'a', name: 'Pro', primary: { usedPercent: 12 }, secondary: { usedPercent: 30 } },
        { id: 'b', name: 'Flash', primary: { usedPercent: 64 }, secondary: { usedPercent: 5 } }
      ] } },
      opencode: { installed: true, auth: 'Bağlı', quota: {} }
    }
  });
  assert.match(html, /data-dq-engine="claude"/);
  assert.doesNotMatch(html, /data-dq-engine="codex"/);
  assert.match(html, /%42/);
  assert.match(html, /is-crit/);
  assert.match(html, /%64/);
  assert.match(html, /Flash · 5 saatlik limit/);
  assert.match(html, /%30/);
  assert.match(html, /oq-card is-compact" data-dq-engine="opencode"[\s\S]*Bağlı/);
  assert.equal(quotaStripHtml({ engines: {} }), '');
  toggleQuotaDockEngine('opencode', 'office');
  assert.deepEqual(quotaDockEngines('office'), ['claude', 'codex', 'gemini']);
  assert.deepEqual(quotaDockEngines(), ['claude', 'codex']);
  setQuotaDockEngines([], 'office');
  assert.equal(quotaStripHtml({ engines: { claude: { installed: true } } }), '');
});

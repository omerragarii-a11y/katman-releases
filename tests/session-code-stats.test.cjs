const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
}

async function loadModules() {
  const toUrl = (rel) => pathToFileURL(path.join(__dirname, '..', 'ui', rel)).href;
  const statsMod = await import(toUrl('session-code-stats.js'));
  const normalMod = await import(toUrl('normal-chat-view.js'));
  const compMod = await import(toUrl('composer.js'));
  return { statsMod, normalMod, compMod };
}

test('buildSessionCodeStats aggregates session totals and per-task files accurately', async () => {
  const { statsMod } = await loadModules();
  const res = statsMod.buildSessionCodeStats([
    {
      id: 't1',
      title: 'İlk görev: parser düzeltmesi',
      sessionChanges: [
        { name: 'src/a.js', add: 40, del: 10 },
        { name: 'src/b.js', add: 12, del: 4 }
      ]
    },
    {
      id: 't2',
      title: 'İkinci görev: test ekleme',
      sessionChanges: [
        { name: 'src/a.js', add: 15, del: 3 },
        { name: 'tests/a.test.cjs', add: 55, del: 0 }
      ]
    }
  ]);

  assert.equal(res.totalAdd, 122);
  assert.equal(res.totalDel, 17);
  assert.equal(res.net, 105);
  assert.equal(res.uniqueFileCount, 3);
  assert.equal(res.tasks.length, 2);
  assert.equal(res.tasks[0].index, 1);
  assert.equal(res.tasks[0].add, 52);
  assert.equal(res.tasks[0].del, 14);
  assert.equal(res.tasks[1].index, 2);
  assert.equal(res.tasks[1].add, 70);
  assert.equal(res.tasks[1].del, 3);
});

test('normalInspectorHtml and composer roster render session code stats card with per-task details', async () => {
  const { normalMod, compMod } = await loadModules();
  const now = Date.now();
  const s = {
    project: 'C:/repo',
    agents: [{ id: 'a1', name: 'Selin', role: 'Geliştirici', engine: 'claude', model: 'sonnet', enabled: true }],
    teams: [],
    tasks: [
      { id: 'tk1', target: 'a1', title: 'Birinci görev', status: 'Bitti', sessionChanges: [{ name: 'ui/app.js', add: 30, del: 5 }] },
      { id: 'tk2', target: 'a1', title: 'İkinci görev', status: 'Bitti', sessionChanges: [{ name: 'ui/chat.css', add: 20, del: 8 }] }
    ],
    feed: [],
    busy: {},
    engines: { claude: { installed: true, auth: 'Bağlı' } }
  };

  const normalHtml = normalMod.normalInspectorHtml(s, {
    id: 'nc1',
    engine: 'claude',
    model: 'sonnet',
    messages: [
      { id: 'u1', role: 'user', text: 'İlk görevi yap', time: now - 5000 },
      { id: 'm1', role: 'assistant', text: 'Tamam', time: now - 4000, sessionChanges: [{ name: 'src/a.ts', add: 42, del: 6 }] },
      { id: 'u2', role: 'user', text: 'İkinci görevi yap', time: now - 2000 },
      { id: 'm2', role: 'assistant', text: 'Tamam', time: now - 1000, sessionChanges: [{ name: 'src/b.ts', add: 18, del: 4 }] }
    ]
  });
  assert.match(normalHtml, /class="ni-code-card"/);
  assert.match(normalHtml, /\+60/);
  assert.match(normalHtml, /-10/);
  assert.match(normalHtml, /İlk görevi yap/);
  assert.match(normalHtml, /İkinci görevi yap/);
  assert.match(normalHtml, /data-cd-open="src\/a\.ts"/);

  const rosterHtml = compMod.roster(s, 'a1');
  assert.match(rosterHtml, /class="ni-code-card"/);
  assert.match(rosterHtml, /\+50/);
  assert.match(rosterHtml, /-13/);
  assert.match(rosterHtml, /Birinci görev/);
  assert.match(rosterHtml, /İkinci görev/);
});

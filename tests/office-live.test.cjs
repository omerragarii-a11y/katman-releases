const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadOfficeLive() {
  return import(pathToFileURL(path.resolve(__dirname, '../ui/office-live.js')).href);
}

function baseState() {
  const now = 1_750_000_000_000;
  return {
    now,
    project: 'C:\\demo',
    roles: [
      { id: 'lead', name: 'Takım Lideri', kind: 'lead' },
      { id: 'dev', name: 'Geliştirici', kind: 'work' },
      { id: 'qa', name: 'Kalite Uzmanı', kind: 'qa' }
    ],
    agents: [
      { id: 'a1', name: 'Selin', role: 'lead', engine: 'claude', floor: 1, enabled: true, look: 2, color: '#a8d86b' },
      { id: 'a2', name: 'Ömer', role: 'dev', engine: 'codex', floor: 1, enabled: true, look: 5, color: '#7cadd8' },
      { id: 'a3', name: 'Deniz', role: 'qa', engine: 'gemini', floor: 1, enabled: true, look: 9, color: '#e2bb64' }
    ],
    teams: [
      { id: 't1', name: 'Ürün Ekibi', lead: 'a1', members: ['a1', 'a2'], floor: 1 }
    ],
    sessions: [
      { id: 's-team', target: 't1', name: 'Ödeme Akışı' },
      { id: 's-solo', target: 'a3', name: 'Test Denetimi' }
    ],
    tasks: [],
    running: [],
    busy: {},
    live: {},
    feed: [],
    normalChats: [],
    normalChatRunning: [],
    terminals: []
  };
}

test('collectLiveSessions boş durumda boş dizi döner', async () => {
  const { collectLiveSessions } = await loadOfficeLive();
  const s = baseState();
  assert.deepEqual(collectLiveSessions(s, s.now), []);
});

test('collectLiveSessions Ekip, Bireysel, Normal CLI ve Terminal oturumlarını canlı durum ve süreyle toplar', async () => {
  const { collectLiveSessions, renderLiveCard } = await loadOfficeLive();
  const s = baseState();
  const t0 = s.now - 45_000;

  s.tasks = [
    { id: 'task-team', target: 't1', session: 's-team', title: 'Sepet servisi', created: t0 },
    { id: 'task-solo', target: 'a3', session: 's-solo', title: 'Smoke kontrolleri', created: t0 + 5_000 }
  ];
  s.running = ['task-team', 'task-solo'];
  s.busy = {
    a1: { task: 'task-team', stage: 'Planlıyor', since: t0, team: true },
    a2: { task: 'task-team', stage: 'Kodluyor', since: t0 + 2_000, team: true },
    a3: { task: 'task-solo', stage: 'İnceliyor', since: t0 + 5_000, team: false }
  };
  s.live = {
    a1: { kind: 'yazıyor', text: 'Edit · ui/app.js', time: s.now - 1_000 },
    a3: { kind: 'okuyor', text: 'Read · tests/office.test.cjs', time: s.now - 500 }
  };
  s.normalChats = [
    {
      id: 'nc-1',
      title: 'Hızlı API İncelemesi',
      engine: 'codex',
      model: 'gpt-5',
      updatedAt: t0 + 10_000,
      messages: [
        { id: 'u1', role: 'user', text: 'API yapısını incele', time: t0 + 10_000 },
        {
          id: 'm1',
          role: 'assistant',
          running: true,
          engine: 'codex',
          time: t0 + 10_000,
          liveStatus: { kind: 'düşünüyor', text: 'Düşünüyor', since: t0 + 10_000 },
          steps: [{ id: 'st1', time: s.now - 1_000, type: 'tool', kind: 'okuyor', title: 'Araç kullanımı', detail: 'Read · main.cjs' }]
        }
      ]
    }
  ];
  s.normalChatRunning = ['nc-1'];
  s.terminals = [
    { id: 'term-1', engine: 'claude', model: 'sonnet', closed: false, working: true, workSince: t0 + 15_000, activity: 'npm test', cwd: 'C:\\demo' }
  ];

  const list = collectLiveSessions(s, s.now);
  assert.equal(list.length, 4);
  assert.deepEqual(list.map(x => x.mode), ['team', 'individual', 'normal', 'terminal']);

  // Ekip oturumu
  assert.equal(list[0].sessionName, 'Ödeme Akışı');
  assert.equal(list[0].activeCount, 2);
  assert.equal(list[0].status.text, 'Kod düzenliyor');
  assert.equal(list[0].fileHint, 'app.js');

  // Bireysel oturum
  assert.equal(list[1].sessionName, 'Test Denetimi');
  assert.equal(list[1].status.text, 'Dosya okuyor');
  assert.equal(list[1].fileHint, 'office.test.cjs');

  // Normal CLI oturumu
  assert.equal(list[2].sessionName, 'Hızlı API İncelemesi');
  assert.equal(list[2].status.text, 'Dosya okuyor');
  assert.equal(list[2].fileHint, 'main.cjs');

  // Terminal oturumu
  assert.equal(list[3].action, 'watchTerminal');
  assert.equal(list[3].label, 'Terminal');

  // Kart HTML doğrulaması
  const teamHtml = renderLiveCard(list[0], s.now);
  assert.match(teamHtml, /data-action="openSession"/);
  assert.match(teamHtml, /Ödeme Akışı/);
  assert.match(teamHtml, /2 ajan çalışıyor/);
  assert.match(teamHtml, /app\.js/);
  assert.match(teamHtml, /data-since="/);

  const cliHtml = renderLiveCard(list[2], s.now);
  assert.match(cliHtml, /CLI Sohbet/);
  assert.match(cliHtml, /Hızlı API İncelemesi/);
  assert.match(cliHtml, /main\.cjs/);
});

test('Karusel kaydırma 6 görünür slot ve tek tek ok adımı sınırlarını korur', async () => {
  const { visibleSlotsForWidth, clampLiveOffset, LIVE_MAX_VISIBLE } = await loadOfficeLive();
  assert.equal(LIVE_MAX_VISIBLE, 6);
  assert.equal(visibleSlotsForWidth(1280), 6);
  assert.equal(visibleSlotsForWidth(900), 4);
  assert.equal(visibleSlotsForWidth(700), 3);
  assert.equal(visibleSlotsForWidth(450), 2);
  assert.equal(visibleSlotsForWidth(320), 1);

  // 8 oturumda 6 görünür: offset 0 -> 1 (2..7) -> 2 (3..8), sınır aşmaz
  assert.equal(clampLiveOffset(-1, 8, 6), 0);
  assert.equal(clampLiveOffset(0, 8, 6), 0);
  assert.equal(clampLiveOffset(1, 8, 6), 1);
  assert.equal(clampLiveOffset(2, 8, 6), 2);
  assert.equal(clampLiveOffset(5, 8, 6), 2);
  // 4 oturumda 6 görünür: kaydırma gerekmez
  assert.equal(clampLiveOffset(2, 4, 6), 0);
});

test('recentOfficeFeed yüksek sinyalli hareketleri ve Normal CLI turlarını birleştirir', async () => {
  const { recentOfficeFeed, renderOfficeFlowHtml } = await loadOfficeLive();
  const s = baseState();
  s.tasks = [{ id: 'tk1', target: 't1', session: 's-team', title: 'Ödeme kontrolü' }];
  s.feed = [
    { id: 'f1', time: s.now - 30_000, type: 'tool', title: 'Araç kullanımı', agent: 'a1', task: 'tk1' },
    { id: 'f2', time: s.now - 20_000, type: 'done', title: 'Görev tamamlandı', agent: 'a1', task: 'tk1', detail: 'Tüm kontroller geçti.' }
  ];
  s.normalChats = [
    {
      id: 'nc-2',
      title: 'CLI Özet',
      engine: 'claude',
      updatedAt: s.now - 5_000,
      messages: [
        { id: 'nm-1', role: 'assistant', running: false, engine: 'claude', time: s.now - 6_000, durationMs: 1_500, text: 'Mimari özetlendi.' }
      ]
    }
  ];

  const feed = recentOfficeFeed(s, 5);
  assert.equal(feed.length, 2);
  assert.equal(feed[0].normalChat, 'nc-2');
  assert.equal(feed[1].id, 'f2');

  const html = renderOfficeFlowHtml(s, 5);
  assert.match(html, /CLI yanıtı tamamlandı/);
  assert.match(html, /Görev tamamlandı/);
  assert.match(html, /data-action="openSession"/);
});

test('collectLiveSessions harici uygulamaya gönderilmiş ve süren görevi Harici kartı olarak gösterir', async () => {
  const { collectLiveSessions, renderLiveCard } = await loadOfficeLive();
  const s = baseState();
  s.tasks = [
    {
      id: 'k1', title: 'Giriş ekranı', status: 'Yapılıyor',
      notes: [{ by: 'mcp', text: 'Form doğrulaması yazılıyor' }],
      externalRun: { app: 'antigravity', label: 'Antigravity', targetTitle: 'katman', startedAt: s.now - 125_000, viaMcp: true }
    },
    { id: 'k2', title: 'Bitti', status: 'Kontrol', externalRun: { app: 'claude', label: 'Claude', startedAt: s.now - 5000, completedAt: s.now } },
    { id: 'k3', title: 'Bekliyor', status: 'Yapılacak', externalRun: { app: 'codex', label: 'Codex', startedAt: s.now - 5000 } }
  ];
  const list = collectLiveSessions(s, s.now);
  assert.equal(list.length, 1);
  const ext = list[0];
  assert.equal(ext.mode, 'external');
  assert.equal(ext.label, 'Antigravity');
  assert.equal(ext.since, s.now - 125_000);
  assert.match(ext.subtitle, /MCP bağlı/);
  const html = renderLiveCard(ext, s.now);
  assert.match(html, /is-external/);
  assert.match(html, /data-action="task" data-id="k1"/);
  assert.match(html, /Görevi aç/);
  assert.match(html, /Antigravity/);
});

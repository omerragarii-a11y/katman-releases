const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { planBulkTaskDelete } = require('../main.cjs');

function loadTaskOpsWithFakeElectron() {
  const origLoad = Module._load;
  const target = require.resolve('../actions/task-ops.cjs');
  delete require.cache[target];
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { dialog: {}, shell: {}, clipboard: {}, nativeImage: {} };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    return require('../actions/task-ops.cjs');
  } finally {
    Module._load = origLoad;
  }
}

function makeHarness(overrides = {}) {
  const s = {
    project: 'C:/proj-a',
    agents: [],
    teams: [],
    tasks: [
      { id: 't1', title: 'Kart 1', status: 'Yapılacak' },
      { id: 't2', title: 'Kart 2', status: 'Yapılacak' },
      { id: 't3', title: 'Sırada', status: 'Yapılacak', queued: 100 }
    ],
    reports: [
      { id: 'r1', title: 'Rapor 1' },
      { id: 'r2', title: 'Rapor 2' }
    ],
    decisions: [
      { id: 'd1', title: 'Karar 1', status: 'Yanıtlandı' },
      { id: 'd2', title: 'Aktif Karar', status: 'Yanıt bekleniyor' }
    ],
    feed: [
      { id: 'f1', type: 'done', title: 'Bitti', time: 10 },
      { id: 'f2', type: 'info', title: 'Bilgi', time: 20 }
    ],
    normalChats: [],
    ...overrides
  };

  let saveCalls = 0;
  let changedCalls = 0;
  let clearedQuotas = [];

  const K = {
    save: () => { saveCalls++; },
    changed: () => { changedCalls++; },
    snapshot: () => ({
      project: s.project,
      agents: s.agents,
      tasks: [...s.tasks],
      reports: [...s.reports],
      decisions: [...s.decisions],
      feed: [...s.feed]
    }),
    clearQuota: t => { clearedQuotas.push(t.id); },
    planBulkTaskDelete,
    statuses: ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'],
    office: {
      runs: new Map(),
      questions: new Set(['d2']),
      reviews: new Set()
    },
    normalChat: { runs: new Map() }
  };

  const { create } = loadTaskOpsWithFakeElectron();
  const ops = create(K);
  return {
    s, K, ops,
    counts: () => ({ saveCalls, changedCalls, clearedQuotas })
  };
}

test('deleteTask: kartı siler, kaydeder, changed tetikler ve güncel snapshot döner', async () => {
  const { s, ops, counts } = makeHarness();
  const snap = await ops.deleteTask({ id: 't1' }, s, 'deleteTask');
  assert.ok(snap && Array.isArray(snap.tasks));
  assert.deepEqual(snap.tasks.map(t => t.id), ['t2', 't3']);
  assert.equal(counts().saveCalls, 1);
  assert.equal(counts().changedCalls, 1);
  assert.deepEqual(counts().clearedQuotas, ['t1']);
});

test('deleteTask: aktif normal sohbette çalışan kartı reddeder', async () => {
  const { s, K, ops } = makeHarness({
    tasks: [{ id: 't-nc', title: 'Sohbet kartı', normalChatId: 'nc-1' }],
    normalChats: [{ id: 'nc-1', messages: [{ running: true, kanbanTaskId: 't-nc' }] }]
  });
  K.normalChat.runs.set('nc-1', {});
  await assert.rejects(() => ops.deleteTask({ id: 't-nc' }, s, 'deleteTask'), /silinemez/i);
});

test('deleteTasks: toplu siler, kaydeder, changed tetikler ve güncel snapshot döner', async () => {
  const { s, ops, counts } = makeHarness();
  const snap = await ops.deleteTasks({ ids: ['t1', 't2'] }, s, 'deleteTasks');
  assert.ok(snap && Array.isArray(snap.tasks));
  assert.deepEqual(snap.tasks.map(t => t.id), ['t3']);
  assert.equal(counts().saveCalls, 1);
  assert.equal(counts().changedCalls, 1);
});

test('deleteReports: tekli ve tümünü silmede changed tetikler ve snapshot döner', async () => {
  const { s, ops, counts } = makeHarness();
  const snap1 = await ops.deleteReports({ ids: ['r1'] }, s, 'deleteReports');
  assert.deepEqual(snap1.reports.map(r => r.id), ['r2']);
  assert.equal(counts().changedCalls, 1);

  const snap2 = await ops.deleteReports({ all: true }, s, 'deleteReports');
  assert.deepEqual(snap2.reports, []);
  assert.equal(counts().changedCalls, 2);
});

test('deleteDecisions: canlı kararı korur, silinenlerde changed ve snapshot döner', async () => {
  const { s, ops, counts } = makeHarness();
  const snap1 = await ops.deleteDecisions({ ids: ['d1'] }, s, 'deleteDecisions');
  assert.deepEqual(snap1.decisions.map(d => d.id), ['d2']);
  assert.equal(counts().changedCalls, 1);

  const snap2 = await ops.deleteDecisions({ all: true }, s, 'deleteDecisions');
  assert.deepEqual(snap2.decisions.map(d => d.id), ['d2']);
  assert.equal(counts().changedCalls, 2);
});

test('deleteFeed: bildirim ve çalışma akışı silmede changed ve snapshot döner', async () => {
  const { s, ops, counts } = makeHarness();
  const snap1 = await ops.deleteFeed({ ids: ['f1'] }, s, 'deleteFeed');
  assert.deepEqual(snap1.feed.map(e => e.id), ['f2']);
  assert.equal(counts().changedCalls, 1);

  const snap2 = await ops.deleteFeed({ all: true }, s, 'deleteFeed');
  assert.deepEqual(snap2.feed, []);
  assert.equal(counts().changedCalls, 2);
});

test('move ve unqueue: changed tetikler ve güncel snapshot döner', async () => {
  const { s, ops, counts } = makeHarness();
  const snap1 = await ops.move({ id: 't1', status: 'Bitti' }, s, 'move');
  assert.equal(snap1.tasks.find(t => t.id === 't1').status, 'Bitti');
  assert.equal(counts().changedCalls, 1);

  const snap2 = await ops.unqueue({ id: 't3' }, s, 'unqueue');
  assert.deepEqual(snap2.tasks.map(t => t.id), ['t1', 't2']);
  assert.equal(counts().changedCalls, 2);
});

test('pinTask ve move: kartı sabitler, sütun içinde 2. sıradakini 1. sıraya taşır ve sırayı korur', async () => {
  const { sortLaneTasks } = loadTaskOpsWithFakeElectron();
  const { s, ops, counts } = makeHarness({
    tasks: [
      { id: 't1', title: 'İlk eklenen', status: 'Yapılacak' },
      { id: 't2', title: 'İkinci', status: 'Yapılacak' },
      { id: 't3', title: 'Üçüncü', status: 'Yapılacak' }
    ]
  });

  // Başlangıçta en yeni üstte: t3, t2, t1
  assert.deepEqual(sortLaneTasks(s.tasks, 'Yapılacak').map(t => t.id), ['t1', 't2', 't3'].reverse());

  // t1 sabitlenince en üste çıkar: t1, t3, t2
  const snapPin = await ops.pinTask({ id: 't1' }, s, 'pinTask');
  assert.equal(snapPin.tasks.find(t => t.id === 't1').pinned, true);
  assert.deepEqual(sortLaneTasks(snapPin.tasks, 'Yapılacak').map(t => t.id), ['t1', 't3', 't2']);
  assert.equal(counts().saveCalls, 1);

  // t2 kartını t3 kartının üstüne (before) sürükle -> t1 (sabit), t2, t3
  const snapReorder = await ops.move({ id: 't2', status: 'Yapılacak', targetId: 't3', position: 'before' }, s, 'move');
  assert.deepEqual(sortLaneTasks(snapReorder.tasks, 'Yapılacak').map(t => t.id), ['t1', 't2', 't3']);

  // t2 kartını sabitli t1'in üstüne (before) sürükle -> t2 sabitlenir ve 1. sıraya geçer: t2, t1, t3
  const snapTop = await ops.move({ id: 't2', status: 'Yapılacak', targetId: 't1', position: 'before' }, s, 'move');
  assert.equal(snapTop.tasks.find(t => t.id === 't2').pinned, true);
  assert.deepEqual(sortLaneTasks(snapTop.tasks, 'Yapılacak').map(t => t.id), ['t2', 't1', 't3']);

  // Sabitlemeyi kaldırınca t2 sabit olmayanların başına iner
  const snapUnpin = await ops.pinTask({ id: 't2' }, s, 'pinTask');
  assert.equal(snapUnpin.tasks.find(t => t.id === 't2').pinned, false);
  assert.deepEqual(sortLaneTasks(snapUnpin.tasks, 'Yapılacak').map(t => t.id), ['t1', 't2', 't3']);
});

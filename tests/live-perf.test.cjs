const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createPerfMonitor, median } = require('../perf-monitor.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');

const loadMerge = () => import(pathToFileURL(path.join(__dirname, '..', 'ui', 'live-merge.js')).href);

test('canlı yama çalışan sohbetin mesajını günceller, diğerlerine dokunmaz', async () => {
  const { mergeLive } = await loadMerge();
  const state = {
    project: 'P', tasks: [{ id: 't1', status: 'Yapılıyor' }], feed: [{ id: 'f1' }],
    normalChats: [
      { id: 'c1', title: 'A', messages: [{ id: 'm1', text: 'soru' }, { id: 'm2', text: '' }] },
      { id: 'c2', title: 'B', messages: [{ id: 'x1', text: 'eski' }] },
    ],
    councils: [],
  };
  const patch = {
    project: 'P', live: { a1: { text: 'yazıyor' } }, busy: {}, running: ['t1'],
    tasks: [{ id: 't1', status: 'Yapılıyor', liveStreams: { a1: { text: 'parça' } } }],
    feed: [{ id: 'f1' }, { id: 'f2' }],
    normalChats: [{ id: 'c1', title: 'A', running: true, messages: [{ id: 'm2', text: 'akan metin' }, { id: 'm3', text: 'yeni' }] }],
  };
  const merged = mergeLive(state, patch);
  assert.deepEqual(merged.normalChats[0].messages.map(m => m.text), ['soru', 'akan metin', 'yeni']);
  assert.equal(merged.normalChats[1], state.normalChats[1]);
  assert.equal(merged.tasks[0].liveStreams.a1.text, 'parça');
  assert.deepEqual(merged.feed.map(f => f.id), ['f1', 'f2']);
  assert.equal(state.normalChats[0].messages[1].text, '', 'girdi durum değiştirilmemeli');
});

test('başka projeye ait canlı yama yok sayılır', async () => {
  const { mergeLive } = await loadMerge();
  assert.equal(mergeLive({ project: 'A', normalChats: [] }, { project: 'B' }), null);
  assert.equal(mergeLive(null, { project: 'B' }), null);
});

test('ana süreç donması eşik üstünde kaydedilir', () => {
  let t = 0;
  const perf = createPerfMonitor({ intervalMs: 250, thresholdMs: 250, now: () => t, clock: () => 1000 });
  perf.start(); perf.stop();
  t = 260; perf.sample();
  t = 1010; perf.sample();
  const s = perf.summary();
  assert.equal(s.mainStalls, 1);
  assert.equal(s.worstStallMs, 500);
});

test('renderer donma bildirimi doğrulanır ve sınırlanır', () => {
  const perf = createPerfMonitor();
  perf.rendererStalls([{ ms: 700, page: 'office' }, { ms: 'x' }, { ms: -5 }, { ms: 9e9 }]);
  perf.rendererStalls('bozuk');
  const s = perf.summary();
  assert.equal(s.rendererStalls, 2);
  assert.equal(s.worstStallMs, 600000);
});

test('tur telemetrisi ilk olay, ilk metin ve toplam süreyi motor bazında özetler', () => {
  let t = 0;
  const perf = createPerfMonitor({ now: () => t });
  const a = perf.trackTurn({ engine: 'claude', pooled: true });
  t = 100; a.activity({ info: {} });
  t = 300; a.activity({ delta: 'm' });
  t = 900; a.end(true); a.end(false);
  const b = perf.trackTurn({ engine: 'claude', pooled: false });
  t = 2900; b.activity({ delta: 'x' });
  t = 3900; b.end(false);
  const e = perf.summary().engines.claude;
  assert.equal(e.turns, 2);
  assert.equal(e.failed, 1);
  assert.equal(e.warmFirstEventMs, 100);
  assert.equal(e.coldFirstEventMs, 2000);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([]), null);
});

test('canlı değişiklik onLive varsa tam kayıt yerine ona gider (sohbet ve ofis)', async () => {
  let full = 0, live = 0;
  const chat = new NormalChatManager(() => ({ normalChats: [] }), () => { full++ }, async () => ({ text: 'ok' }));
  chat.onLive = () => { live++ };
  chat.liveChanged();
  const office = new Office(fresh(), () => { full++ });
  office.onLive = () => { live++ };
  office.liveChanged();
  await new Promise(r => setTimeout(r, 320));
  assert.equal(live, 2);
  assert.equal(full, 0);
});

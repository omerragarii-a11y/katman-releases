const test = require('node:test');
const assert = require('node:assert/strict');
const { planBulkTaskDelete } = require('../main.cjs');

test('planBulkTaskDelete: çalışan kartı atlar', () => {
  const tasks = [
    { id: 't1', title: 'Görev 1' },
    { id: 't2', title: 'Görev 2' }
  ];
  const running = new Map([['t1', { ctl: {} }]]);

  const res = planBulkTaskDelete(tasks, ['t1'], running);
  assert.equal(res.toDelete.length, 0);
  assert.deepEqual(res.remaining.map(t => t.id), ['t1', 't2']);
  assert.deepEqual(res.skippedRunning, ['t1']);
  assert.deepEqual(res.skippedMissing, []);
});

test('planBulkTaskDelete: bilinmeyen kimliği atlar', () => {
  const tasks = [{ id: 't1', title: 'Görev 1' }];
  const res = planBulkTaskDelete(tasks, ['yok-1', 'yok-2'], new Set());

  assert.equal(res.toDelete.length, 0);
  assert.deepEqual(res.remaining.map(t => t.id), ['t1']);
  assert.deepEqual(res.skippedRunning, []);
  assert.deepEqual(res.skippedMissing, ['yok-1', 'yok-2']);
});

test('planBulkTaskDelete: geçersiz girdileri Türkçe hata ile reddeder', () => {
  const tasks = [{ id: 't1', title: 'Görev 1' }];

  assert.throws(() => planBulkTaskDelete(tasks, null, new Set()), /boş olamaz/i);
  assert.throws(() => planBulkTaskDelete(tasks, 't1', new Set()), /boş olamaz/i);
  assert.throws(() => planBulkTaskDelete(tasks, [], new Set()), /boş olamaz/i);

  const tooMany = Array.from({ length: 501 }, (_, i) => `t${i}`);
  assert.throws(() => planBulkTaskDelete(tasks, tooMany, new Set()), /en fazla 500/i);

  assert.throws(() => planBulkTaskDelete(tasks, [123], new Set()), /Geçersiz kart kimliği/i);
  assert.throws(() => planBulkTaskDelete(tasks, [''], new Set()), /Geçersiz kart kimliği/i);
  assert.throws(() => planBulkTaskDelete(tasks, ['x'.repeat(201)], new Set()), /Geçersiz kart kimliği/i);
});

test('planBulkTaskDelete: karışık listede doğru sayıda siler ve yinelenenleri tekilleştirir', () => {
  const tasks = [
    { id: 't1', title: 'Normal 1' },
    { id: 't2', title: 'Çalışan' },
    { id: 't3', title: 'Normal 2' },
    { id: 't4', title: 'Kalan' }
  ];
  const running = new Set(['t2']);

  const res = planBulkTaskDelete(tasks, ['t1', 't2', 't3', 't1', 'bilinmeyen'], running);
  assert.deepEqual(res.toDelete.map(t => t.id), ['t1', 't3']);
  assert.deepEqual(res.remaining.map(t => t.id), ['t2', 't4']);
  assert.deepEqual(res.skippedRunning, ['t2']);
  assert.deepEqual(res.skippedMissing, ['bilinmeyen']);
});

test('planBulkTaskDelete: normal sohbet üzerinden çalışan kartı atlar, tamamlananı siler', () => {
  const tasks = [
    { id: 't-nc-run', title: 'Normal sohbette çalışan', normalChatId: 'nc-1' },
    { id: 't-nc-done', title: 'Normal sohbette bitmiş', normalChatId: 'nc-1' },
    { id: 't-nc-idle', title: 'Durmuş sohbetteki kart', normalChatId: 'nc-2' }
  ];
  const normalChats = [
    {
      id: 'nc-1',
      messages: [
        { id: 'm1', running: false, kanbanTaskId: 't-nc-done' },
        { id: 'm2', running: true, kanbanTaskId: 't-nc-run' }
      ]
    },
    {
      id: 'nc-2',
      messages: [
        { id: 'm3', running: true, kanbanTaskId: 't-nc-idle' }
      ]
    }
  ];
  const normalChatRuns = new Map([['nc-1', {}]]);

  const res = planBulkTaskDelete(tasks, ['t-nc-run', 't-nc-done', 't-nc-idle'], new Map(), {
    normalChats,
    normalChatRuns
  });
  assert.deepEqual(res.toDelete.map(t => t.id), ['t-nc-done', 't-nc-idle']);
  assert.deepEqual(res.remaining.map(t => t.id), ['t-nc-run']);
  assert.deepEqual(res.skippedRunning, ['t-nc-run']);
  assert.deepEqual(res.skippedMissing, []);
});

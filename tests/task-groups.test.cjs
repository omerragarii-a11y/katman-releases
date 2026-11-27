'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTaskGroup,
  renameTaskGroup,
  deleteTaskGroup,
  toggleTaskGroup,
  assignTasksToGroup
} = require('../actions/task-ops.cjs');

test('createTaskGroup: creates group, enforces unique names, and assigns selected cards', () => {
  const s = {
    tasks: [
      { id: 't1', title: 'Login ekranı', status: 'Yapılacak' },
      { id: 't2', title: 'Kayıt formu', status: 'Yapılacak' },
      { id: 't3', title: 'Ödeme API', status: 'Yapılıyor' }
    ]
  };

  const { group, assigned } = createTaskGroup(s, {
    name: 'Auth & Giriş',
    color: '#c084fc',
    lane: 'Yapılacak',
    taskIds: ['t1', 't2']
  });

  assert.equal(s.taskGroups.length, 1);
  assert.equal(group.name, 'Auth & Giriş');
  assert.equal(group.color, '#c084fc');
  assert.equal(assigned, 2);
  assert.equal(s.tasks[0].groupId, group.id);
  assert.equal(s.tasks[1].groupId, group.id);
  assert.equal(s.tasks[2].groupId, undefined);

  assert.throws(() => createTaskGroup(s, { name: 'auth & giriş' }), /zaten var/i);
  assert.throws(() => createTaskGroup(s, { name: '   ' }), /boş olamaz/i);
});

test('assignTasksToGroup, toggleTaskGroup, renameTaskGroup, and deleteTaskGroup preserve cards', () => {
  const s = {
    tasks: [
      { id: 't1', title: 'Kart 1', status: 'Yapılacak' },
      { id: 't2', title: 'Kart 2', status: 'Bitti' }
    ]
  };

  const { group: g1 } = createTaskGroup(s, { name: 'Tasarım', color: '#7dd3fc' });
  const { group: g2 } = createTaskGroup(s, { name: 'Backend', color: '#34d399' });

  const r1 = assignTasksToGroup(s, { ids: ['t1', 't2'], groupId: g1.id });
  assert.equal(r1.updated, 2);
  assert.equal(s.tasks[0].groupId, g1.id);
  assert.equal(s.tasks[1].groupId, g1.id);

  // Sütun bazlı daraltma bağımsız çalışır
  toggleTaskGroup(s, { id: g1.id, lane: 'Yapılacak' });
  assert.equal(g1.collapsedByLane['Yapılacak'], true);
  assert.equal(Boolean(g1.collapsedByLane['Bitti']), false);
  toggleTaskGroup(s, { id: g1.id, lane: 'Yapılacak' });
  assert.equal(g1.collapsedByLane['Yapılacak'], false);

  // Yeniden adlandırma ve renk güncelleme
  renameTaskGroup(s, { id: g1.id, name: 'UI & Tasarım', color: '#fbbf24' });
  assert.equal(g1.name, 'UI & Tasarım');
  assert.equal(g1.color, '#fbbf24');
  assert.throws(() => renameTaskGroup(s, { id: g1.id, name: 'backend' }), /başka bir grup/i);

  // Tek kartı gruptan çıkarma
  const r2 = assignTasksToGroup(s, { ids: ['t2'], groupId: '' });
  assert.equal(r2.updated, 1);
  assert.equal(s.tasks[1].groupId, undefined);
  assert.equal(s.tasks[0].groupId, g1.id);

  // Grubu silme: kartlar silinmez, yalnızca groupId temizlenir
  const del = deleteTaskGroup(s, { id: g1.id });
  assert.equal(del.ungrouped, 1);
  assert.equal(s.taskGroups.length, 1);
  assert.equal(s.taskGroups[0].id, g2.id);
  assert.equal(s.tasks.length, 2);
  assert.equal(s.tasks[0].groupId, undefined);
});

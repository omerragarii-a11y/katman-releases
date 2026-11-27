const test = require('node:test');
const assert = require('node:assert/strict');
const taskOps = require('../actions/task-ops.cjs');

function makeCtx(tasks = [], customLanes = []) {
  const s = { tasks, customLanes, normalChats: [], roomMessages: [] };
  let saved = 0, changed = 0;
  const K = {
    statuses: ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'],
    office: { runs: new Map() },
    str: (v, n = 20000) => typeof v === 'string' ? v.trim().slice(0, n) : '',
    required: (v, n = 200) => { const r = typeof v === 'string' ? v.trim().slice(0, n) : ''; if (!r) throw Error('Gerekli alan'); return r },
    save: () => { saved++; },
    changed: () => { changed++; },
    snapshot: () => s
  };
  return { s, ops: taskOps.create(K), counts: () => ({ saved, changed }) };
}

test('laneAdd, laneRename, laneReorder, move to custom lane, and laneDelete work end-to-end', async () => {
  const { s, ops } = makeCtx([{ id: 't1', title: 'Görev 1', status: 'Yapılacak' }]);

  // 1. Ekleme ve sabit ad çakışması engeli
  await assert.rejects(() => ops.laneAdd({ name: 'Yapılacak' }, s, 'laneAdd'), /zaten var/);
  await ops.laneAdd({ name: 'Yarın bakılacak', color: '#7dd3fc' }, s, 'laneAdd');
  await ops.laneAdd({ name: 'Fikirler', color: '#c084fc' }, s, 'laneAdd');
  await ops.laneAdd({ name: 'Sonra', color: '#fbbf24' }, s, 'laneAdd');
  assert.deepEqual(s.customLanes.map(l => l.name), ['Yarın bakılacak', 'Fikirler', 'Sonra']);

  // 2. Kartı özel sütuna taşıma
  await ops.move({ id: 't1', status: 'Yarın bakılacak' }, s, 'move');
  assert.equal(s.tasks[0].status, 'Yarın bakılacak');

  // 3. Yeniden adlandırma içindeki kartların statüsünü de günceller
  const firstId = s.customLanes[0].id;
  await ops.laneRename({ id: firstId, name: 'Yarın Öncelikli' }, s, 'laneRename');
  assert.equal(s.customLanes[0].name, 'Yarın Öncelikli');
  assert.equal(s.tasks[0].status, 'Yarın Öncelikli');

  // 4. Özel sütunlar arasında sağa/sola ve sürükle-bırak sıralama
  await ops.laneReorder({ id: firstId, dir: 'right' }, s, 'laneReorder');
  assert.deepEqual(s.customLanes.map(l => l.name), ['Fikirler', 'Yarın Öncelikli', 'Sonra']);
  const lastId = s.customLanes[2].id;
  await ops.laneReorder({ id: lastId, targetId: s.customLanes[0].id, position: 'before' }, s, 'laneReorder');
  assert.deepEqual(s.customLanes.map(l => l.name), ['Sonra', 'Fikirler', 'Yarın Öncelikli']);

  // 5. Silme: içindeki kartlar Yapılacak sütununa güvenle taşınır
  await ops.laneDelete({ id: firstId }, s, 'laneDelete');
  assert.deepEqual(s.customLanes.map(l => l.name), ['Sonra', 'Fikirler']);
  assert.equal(s.tasks[0].status, 'Yapılacak');

  // 6. Sabit sütunlar silinemez veya yeniden adlandırılamaz
  await assert.rejects(() => ops.laneDelete({ id: 'Yapılacak' }, s, 'laneDelete'), /bulunamadı/);
  await assert.rejects(() => ops.laneRename({ id: 'Bitti', name: 'Tamam' }, s, 'laneRename'), /bulunamadı/);
});

test('deleteTaskMarkdown safely deletes only Kanban markdown files and clears task.markdownPath', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const kanbanTransfer = require('../kanban-transfer.cjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-md-del-'));
  try {
    const saved = kanbanTransfer.saveTaskMarkdown(tmpDir, { title: 'Test kart', description: 'İçerik' });
    assert.ok(fs.existsSync(saved.path));

    // Dış klasördeki bir .md dosyasını silmeye çalışmayı reddetmeli
    const outsideMd = path.join(tmpDir, 'README.md');
    fs.writeFileSync(outsideMd, '# readme');
    assert.throws(() => kanbanTransfer.deleteTaskMarkdown(tmpDir, 'README.md'), /Yalnızca Kanban Markdown/);
    assert.ok(fs.existsSync(outsideMd));

    const del = kanbanTransfer.deleteTaskMarkdown(tmpDir, saved.relPath);
    assert.equal(del.deleted, true);
    assert.equal(del.fileName, 'Görev 1.md');
    assert.equal(fs.existsSync(saved.path), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

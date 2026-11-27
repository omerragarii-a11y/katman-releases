const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeTaskCards } = require('../actions/task-ops.cjs');

test('mergeTaskCards combines 2 cards in order with blank line and merges images/files/folders without duplicates', () => {
  const tasks = [
    {
      id: 't1',
      title: 'Giriş ekranı butonu',
      description: 'Giriş butonunu yeşile çevir',
      status: 'Yapılacak',
      files: [
        { path: 'C:/att/a-img1.png', name: 'img1.png', size: 1200 },
        { path: 'C:/att/shared.png', name: 'shared.png', size: 900 }
      ],
      folders: ['src/ui'],
      goal: 'Görsel uyum',
      boardOrder: 10
    },
    {
      id: 't2',
      title: 'Kayıt ekranı',
      description: 'Kayıt ekranı',
      status: 'Beklemede',
      files: [
        { path: 'C:/att/shared.png', name: 'shared.png', size: 900 },
        { path: 'C:/att/b-img2.webp', name: 'img2.webp', size: 2400 }
      ],
      folders: ['src/ui', 'src/auth'],
      pinned: true
    },
    {
      id: 't3',
      title: 'Alakasız kart',
      description: 'Dokunulmayacak',
      status: 'Bitti'
    }
  ];

  const res = mergeTaskCards(tasks, ['t1', 't2'], { title: 'Auth ekran düzenlemeleri', status: 'Yapılacak', makeId: () => 'merged-1' });
  assert.equal(res.mergedCount, 2);
  assert.equal(res.skippedRunning, 0);
  assert.equal(res.merged.id, 'merged-1');
  assert.equal(res.merged.title, 'Auth ekran düzenlemeleri');
  assert.equal(res.merged.status, 'Yapılacak');
  assert.equal(res.merged.pinned, true);
  assert.equal(res.merged.boardOrder, 10);
  // İçerikler karıştırılmadan sırayla ve aralarında bir boşluk bırakılarak birleşir
  assert.equal(res.merged.description, 'Giriş ekranı butonu\nGiriş butonunu yeşile çevir\n\nKayıt ekranı');
  // Görseller/ekler sırayla ve tekilleştirilmiş olarak korunur
  assert.deepEqual(res.merged.files.map(f => f.name), ['img1.png', 'shared.png', 'img2.webp']);
  assert.deepEqual(res.merged.folders, ['src/ui', 'src/auth']);
  // Kaynak kartlar silinip birleşik kart ilk kartın yerine konur
  assert.deepEqual(res.tasks.map(t => t.id), ['merged-1', 't3']);
});

test('mergeTaskCards handles unlimited card count (10 cards) in exact selection order', () => {
  const tasks = Array.from({ length: 10 }, (_, i) => ({
    id: `c${i + 1}`,
    title: `Madde ${i + 1}`,
    description: `Açıklama ${i + 1}`,
    status: 'Yapılacak',
    files: [{ path: `C:/att/p${i + 1}.png`, name: `p${i + 1}.png`, size: 100 + i }]
  }));
  // Ters sırada seçip birleştirelim (10 -> 1)
  const reverseIds = tasks.map(t => t.id).reverse();
  const res = mergeTaskCards(tasks, reverseIds, { makeId: () => 'merged-10' });
  assert.equal(res.mergedCount, 10);
  assert.equal(res.merged.files.length, 10);
  assert.equal(res.merged.files[0].name, 'p10.png');
  assert.equal(res.merged.files[9].name, 'p1.png');
  const blocks = res.merged.description.split('\n\n');
  assert.equal(blocks.length, 10);
  assert.equal(blocks[0], 'Madde 10\nAçıklama 10');
  assert.equal(blocks[9], 'Madde 1\nAçıklama 1');
  assert.equal(res.tasks.length, 1);
});

test('mergeTaskCards skips running cards, supports keepOriginals, and validates minimum count', () => {
  const tasks = [
    { id: 'r1', title: 'Çalışan', description: 'Çalışıyor', status: 'Yapılıyor' },
    { id: 'k1', title: 'Kart A', description: 'A metni', status: 'Yapılacak' },
    { id: 'k2', title: 'Kart B', description: 'B metni', status: 'Yarın bakılacak' }
  ];

  // Çalışan atlanır, kalan 2 kart birleşir, keepOriginals: true ile orijinaller korunur
  const res = mergeTaskCards(tasks, ['r1', 'k1', 'k2'], {
    status: 'Yarın bakılacak',
    keepOriginals: true,
    isRunning: t => t.id === 'r1',
    makeId: () => 'm-keep'
  });
  assert.equal(res.skippedRunning, 1);
  assert.equal(res.mergedCount, 2);
  assert.equal(res.merged.status, 'Yarın bakılacak');
  assert.equal(res.tasks.length, 4);
  assert.equal(res.removed.length, 0);

  // Tek kart seçilirse hata verir
  assert.throws(() => mergeTaskCards(tasks, ['k1']), /en az 2 kart/);
  // Biri çalışan 2 kart seçilirse hata verir
  assert.throws(() => mergeTaskCards(tasks, ['r1', 'k1'], { isRunning: t => t.id === 'r1' }), /Çalışan kartlar birleştirilemez/);
});

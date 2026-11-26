const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openStore, updateProjectDocument, filesFor, rowable, searchText } = require('../office-store.cjs');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'katman-store-'));
const sample = () => ({
  project: 'C:/proje', setup: true, floors: [{ id: 1, name: 'Zemin' }],
  agents: [{ id: 'a1', name: 'Ada' }], teams: [{ id: 't1', members: ['a1'], lead: 'a1' }],
  tasks: [{ id: 'k1', title: 'Giriş ekranı', description: 'Oturum açma formunu düzelt', status: 'Bitti' }],
  feed: [{ id: 'f1', title: 'Başladı' }, { id: 'f2', title: 'Bitti' }],
  normalChats: [{ id: 'c1', title: 'Hata ayıklama', messages: [{ id: 'm1', text: 'Çökme yığın izini incele' }] }],
  notes: [],
});

test('eski JSON ilk açılışta içe aktarılır, .migrated ve yedek bırakılır', () => {
  const dir = tmpDir(), f = filesFor(dir, 'C:/proje');
  fs.writeFileSync(f.json, JSON.stringify(sample()));
  const store = openStore(dir, 'C:/proje');
  assert.equal(store.kind, 'sqlite');
  assert.deepEqual(store.load(), sample());
  assert.ok(!fs.existsSync(f.json));
  assert.ok(fs.existsSync(f.migrated));
  assert.ok(fs.existsSync(f.backup));
  store.close();
});

test('kayıt-yükleme turu durumu aynen korur; silinen kayıt ve anahtar kaldırılır', () => {
  const dir = tmpDir();
  let store = openStore(dir, 'C:/proje');
  assert.equal(store.load(), null);
  const s = sample();
  store.save(s);
  s.feed.push({ id: 'f3', title: 'Yeni olay' });
  s.tasks = [];
  delete s.setup;
  s.normalChats[0].messages.push({ id: 'm2', text: 'ikinci' });
  store.save(s);
  store.close();
  store = openStore(dir, 'C:/proje');
  assert.deepEqual(store.load(), s);
  store.close();
});

test('yalnız değişen satır yazılır (sıra değişimi dahil)', () => {
  const dir = tmpDir(), store = openStore(dir, 'C:/proje'), s = sample();
  store.save(s);
  s.feed.reverse();
  store.save(s);
  store.close();
  const again = openStore(dir, 'C:/proje');
  assert.deepEqual(again.load().feed.map(x => x.id), ['f2', 'f1']);
  again.close();
});

test('tam metin arama sohbet ve görevlerde, Türkçe karakter ve önek ile bulur', () => {
  const dir = tmpDir(), store = openStore(dir, 'C:/proje');
  store.save(sample());
  const chat = store.search('çökme');
  assert.equal(chat[0]?.id, 'c1');
  assert.equal(chat[0]?.kind, 'sohbet');
  assert.equal(store.search('oturu')[0]?.id, 'k1');
  assert.deepEqual(store.search('   '), []);
  assert.deepEqual(store.search('" OR *'), []);
  const s = sample(); s.normalChats = [];
  store.save(s);
  assert.deepEqual(store.search('çökme'), []);
  store.close();
});

test('bozuk veritabanı kenara alınır ve yedekten geri yüklenir', () => {
  const dir = tmpDir(), f = filesFor(dir, 'C:/proje');
  const store = openStore(dir, 'C:/proje');
  store.save(sample()); store.backup(sample(), true); store.close();
  for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(f.db + ext)) fs.rmSync(f.db + ext);
  fs.writeFileSync(f.db, 'bu bir sqlite dosyası değil'.repeat(100));
  const logs = [];
  const recovered = openStore(dir, 'C:/proje', { log: m => logs.push(m) });
  assert.deepEqual(recovered.load(), sample());
  assert.ok(fs.readdirSync(dir).some(n => n.includes('.corrupt-')));
  assert.ok(logs.some(m => m.includes('yedekten')));
  recovered.close();
});

test('günlük yedek günde bir kez yazılır', () => {
  let t = 1000;
  const dir = tmpDir(), store = openStore(dir, 'C:/proje', { now: () => t });
  assert.equal(store.backup(sample()), true);
  t += 60 * 1000;
  assert.equal(store.backup(sample()), false);
  t += 25 * 60 * 60 * 1000;
  assert.equal(store.backup(sample()), true);
  store.close();
});

test('başka projenin durumu depo üzerinden güncellenir', () => {
  const dir = tmpDir(), f = filesFor(dir, 'C:/diger');
  assert.equal(updateProjectDocument(dir, 'C:/diger', () => true), false);
  fs.writeFileSync(f.json, JSON.stringify(sample()));
  assert.equal(updateProjectDocument(dir, 'C:/diger', s => { s.teams = []; return true }), true);
  assert.equal(updateProjectDocument(dir, 'C:/diger', () => false), false);
  const store = openStore(dir, 'C:/diger');
  assert.deepEqual(store.load().teams, []);
  store.close();
});

test('satır uygunluğu ve arama metni çıkarımı', () => {
  assert.equal(rowable([{ id: 'a' }, { id: 'b' }]), true);
  assert.equal(rowable([{ id: 'a' }, { id: 'a' }]), false);
  assert.equal(rowable([{ id: 1 }]), false);
  assert.equal(rowable({}), false);
  assert.match(searchText({ title: 'Başlık', messages: [{ text: 'gövde' }], secret: 'gizli' }), /Başlık\ngövde/);
  assert.doesNotMatch(searchText({ secret: 'gizli' }), /gizli/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const kt = require('../kanban-transfer.cjs');

test('Kanban Markdown kaydetme boşluk dolduran Görev N.md sırası izler', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-md-'));
  try {
    const r1 = kt.saveTaskMarkdown(proj, { description: 'İlk görev içeriği' });
    assert.equal(r1.fileName, 'Görev 1.md');
    assert.equal(r1.relPath, 'Katman Office/Kanban Markdown Dosyaları/Görev 1.md');
    assert.equal(r1.updated, false);
    assert.ok(fs.existsSync(r1.path));

    const r2 = kt.saveTaskMarkdown(proj, { description: 'İkinci görev içeriği' });
    assert.equal(r2.fileName, 'Görev 2.md');

    const r3 = kt.saveTaskMarkdown(proj, { description: 'Üçüncü görev içeriği' });
    assert.equal(r3.fileName, 'Görev 3.md');

    // Görev 1.md silinince yeni kart Görev 4.md değil, Görev 1.md olmalı!
    fs.unlinkSync(r1.path);
    assert.equal(kt.resolveMarkdownStatus(proj, r1.relPath).exists, false);

    const rNew = kt.saveTaskMarkdown(proj, { description: 'Silinen 1 yerine gelen görev' });
    assert.equal(rNew.fileName, 'Görev 1.md');
    assert.equal(rNew.number, 1);

    // Görev 2.md silinince yeni kart Görev 2.md olmalı!
    fs.unlinkSync(r2.path);
    const rFill2 = kt.saveTaskMarkdown(proj, { description: 'Silinen 2 yerine gelen görev' });
    assert.equal(rFill2.fileName, 'Görev 2.md');

    // Mevcut dosya duruyorsa aynı kartı tekrar kaydetmek aynı dosyayı günceller
    const rUpdate = kt.saveTaskMarkdown(proj, { description: 'Güncellenmiş 3. görev', existingPath: r3.relPath });
    assert.equal(rUpdate.fileName, 'Görev 3.md');
    assert.equal(rUpdate.updated, true);
    assert.match(fs.readFileSync(r3.path, 'utf8'), /Güncellenmiş 3\. görev/);

    // Dosya diskten silindiyse aynı kart yeniden kaydedilirken en küçük boş numarayı alır
    fs.unlinkSync(r3.path);
    const rRelink = kt.saveTaskMarkdown(proj, { description: 'Tekrar kaydedilen görev', existingPath: r3.relPath });
    assert.equal(rRelink.fileName, 'Görev 3.md');
    assert.equal(rRelink.updated, false);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
  }
});

test('buildDeliveryPayload görev metni, Markdown yolu ve ekleri eksiksiz birleştirir', () => {
  const text = kt.buildDeliveryPayload({
    description: 'Login hatasını düzelt',
    markdownPath: 'C:\\proje\\Katman Office\\Kanban Markdown Dosyaları\\Görev 1.md',
    files: [{ name: 'ekran.png', path: 'C:\\ek\\ekran.png' }],
    folders: ['ui']
  });
  assert.match(text, /Login hatasını düzelt/);
  assert.match(text, /Görev 1\.md/);
  assert.match(text, /ekran\.png/);
  assert.match(text, /ui/);
});

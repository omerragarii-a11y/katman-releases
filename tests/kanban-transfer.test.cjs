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

test('matchWarpFrames çoklu pencereleri DPI ölçeği ve başlıkla doğru eşler; sendToWarp yeni pencere açmaz', async () => {
  const frames = [
    { handle: '101', title: 'Proje A — Warp', x: 150, y: 150, width: 1500, height: 900, scale: 1.5, iconic: false },
    { handle: '202', title: 'Proje B — Warp', x: 1800, y: 150, width: 1200, height: 900, scale: 1.5, iconic: true }
  ];
  const state = {
    windows: [
      { id: 1, active_tab_index: 0, origin_x: 100, origin_y: 100, window_width: 1000, window_height: 600 },
      { id: 2, active_tab_index: 0, origin_x: 1200, origin_y: 100, window_width: 800, window_height: 600 }
    ],
    tabs: [
      { id: 10, window_id: 1, title: 'Proje A' },
      { id: 20, window_id: 2, title: 'Proje B' }
    ],
    panes: []
  };
  const matched = kt.matchWarpFrames(frames, state);
  assert.equal(matched.get(1)?.handle, '101');
  assert.equal(matched.get(2)?.handle, '202');

  let openedUrl = false;
  await assert.rejects(
    () => kt.sendToWarp({ targetId: '', text: 'Test görevi', writeClipboard: () => {}, openExternal: () => { openedUrl = true; } }),
    /açık bir Warp penceresi/i
  );
  assert.equal(openedUrl, false, 'sendToWarp asla yeni Warp penceresi/sekmesi açmamalı');
});

test('deliverImagesAndText görselleri doğrudan resim olarak yapıştırır, diğer dosyaları dosya yolu olarak metne ekler', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-img-paste-'));
  try {
    const imgPath = path.join(tmp, 'ekran.png');
    const pdfPath = path.join(tmp, 'dokuman.pdf');
    fs.writeFileSync(imgPath, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    fs.writeFileSync(pdfPath, 'PDF');

    const pastedImgs = [];
    const pastedTexts = [];
    const calls = [];
    const res = await kt.deliverImagesAndText({
      handle: '999',
      digit: 2,
      newChat: true,
      text: 'Bu görseldeki hatayı düzelt',
      files: [
        { name: 'ekran.png', path: imgPath },
        { name: 'dokuman.pdf', path: pdfPath }
      ],
      submit: true,
      writeImageClipboard: p => { pastedImgs.push(p); return true; },
      writeClipboard: t => { pastedTexts.push(t); },
      runDeliver: async cmd => { calls.push(cmd); },
      wait: async () => {}
    });

    assert.equal(res.pastedImages, 1);
    assert.equal(res.pastedText, true);
    assert.equal(res.pathFilesCount, 1);
    assert.deepEqual(pastedImgs, [imgPath]);
    assert.equal(pastedTexts.length, 1);
    assert.doesNotMatch(pastedTexts[0], /ekran\.png/, 'Doğrudan yapıştırılan görselin dosya yolu metne yazılmamalı');
    assert.match(pastedTexts[0], /dokuman\.pdf/, 'Görsel olmayan dosyanın yolu metne eklenmeli');
    assert.equal(calls.length, 2, '1. çağrı görseli yapıştırır (sekme+yeni sohbet), 2. çağrı metni yapıştırıp gönderir');
    assert.match(calls[0], /FocusAndDeliver\(999, 2, \$true, \$true, \$false, \$false\)/);
    assert.match(calls[1], /FocusAndDeliver\(999, 0, \$false, \$true, \$true, \$false\)/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('splitAttachments ve deliverImagesAndText görselleri asla dosya yolu olarak metne yazmaz (webp/gif/avif dahil)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-img-nopath-'));
  try {
    const webpPath = path.join(tmp, 'ekran.webp');
    const missingImg = path.join(tmp, 'eksik.png');
    const txtPath = path.join(tmp, 'not.txt');
    fs.writeFileSync(webpPath, Buffer.from([82, 73, 70, 70]));
    fs.writeFileSync(txtPath, 'merhaba');

    const { images, others } = kt.splitAttachments([
      { name: 'ekran.webp', path: webpPath },
      { name: 'eksik.png', path: missingImg },
      { name: 'not.txt', path: txtPath }
    ]);
    assert.equal(images.length, 1);
    assert.equal(images[0].path, webpPath);
    assert.equal(others.length, 1);
    assert.equal(others[0].path, txtPath);

    await assert.rejects(
      () => kt.deliverImagesAndText({
        handle: '555',
        text: 'Kontrol et',
        files: [{ name: 'ekran.webp', path: webpPath }],
        writeImageClipboard: () => false,
        writeClipboard: () => {},
        runDeliver: async () => {},
        wait: async () => {}
      }),
      /panoya kopyalanamadı/i
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Antigravity algılama ve Win32 STA PNG+DIB pano yazıcı derlenip çalışır', async () => {
  const apps = await kt.detectDesktopApps();
  assert.ok(apps && typeof apps.antigravity === 'object', 'detectDesktopApps antigravity alanı içermeli');

  const agyList = await kt.listAntigravityTargets(process.cwd());
  assert.ok(Array.isArray(agyList.targets), 'listAntigravityTargets targets dizisi dönmeli');

  if (process.platform === 'win32') {
    // 1x1 şeffaf PNG dosyası oluşturup Win32 STA SetImageFromFile derlemesini ve çalışmasını doğrula
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-png-clip-'));
    try {
      const pngPath = path.join(tmp, 'pixel.png');
      const tinyPng = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
        'base64'
      );
      fs.writeFileSync(pngPath, tinyPng);
      const ok = await kt.writeImageToClipboardWin32(pngPath);
      assert.equal(ok, true, 'Win32 STA PNG+Bitmap pano yazımı başarılı olmalı');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
});

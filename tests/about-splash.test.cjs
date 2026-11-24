const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const loadSplash = () => import(pathToFileURL(path.resolve(__dirname, '../ui/splash.js')).href);
const loadAbout = () => import(pathToFileURL(path.resolve(__dirname, '../ui/about.js')).href);

test('Açılış animasyonu markupı büyük 3 katmanlı logo, özel logotype Agari Software ve harf harf yazılan Katman içerir', async () => {
  const { splashMarkupHtml, katmanLogoSvg, agariWordmarkHtml } = await loadSplash();
  const logo = katmanLogoSvg();
  assert.match(logo, /ks-layer-1/);
  assert.match(logo, /ks-layer-2/);
  assert.match(logo, /ks-layer-3/);

  const wm = agariWordmarkHtml('card');
  assert.match(wm, /AGARI/);
  assert.match(wm, /SOFTWARE/);
  assert.match(wm, /agari-mark-svg/);

  const html = splashMarkupHtml();
  assert.match(html, /ks-lockup/);
  assert.match(html, /ks-agari-emblem/);
  assert.match(html, /ks-caret/);
  const chars = [...html.matchAll(/class="ks-char"[^>]*>([^<])<\/span>/g)].map(m => m[1]).join('');
  assert.equal(chars, 'Katman', 'Katman harf harf daktilo animasyonu için ayrı spanlara bölünmeli');
  assert.match(html, /AJAN OFİSİ/);
  assert.match(html, /AGARI/);
  assert.match(html, /SOFTWARE/);
});

test('Hakkında sayfası Agari Software kimliğini, çoklu ajan mimari vizyonunu ve kurulu motorları üretir', async () => {
  const { aboutPage } = await loadAbout();
  const html = aboutPage({
    appVersion: '1.5.2',
    engines: {
      claude: { installed: true },
      codex: { installed: true },
      gemini: { installed: true },
      opencode: { installed: false }
    }
  });
  assert.match(html, /Agari Software/);
  assert.match(html, /AGARI/);
  assert.match(html, /v1\.5\.2/);
  assert.match(html, /Neden tek model değil, çoklu ajan ofisi/);
  assert.match(html, /Claude Code/);
  assert.match(html, /Antigravity/);
  assert.match(html, /data-action="replaySplash"/);
});

test('Özel marka fontları yerel woff2 olarak paketlidir, splash-boot anlık yüklenir ve pencere boş açılmaz', () => {
  const root = path.resolve(__dirname, '..');
  for (const font of ['syne-latin.woff2', 'syne-latin-ext.woff2', 'unbounded-latin.woff2', 'unbounded-latin-ext.woff2']) {
    const stat = fs.statSync(path.join(root, 'ui/fonts', font));
    assert.ok(stat.size > 10000, font + ' geçerli woff2 dosyası olmalı');
  }
  const html = fs.readFileSync(path.join(root, 'ui/index.html'), 'utf8');
  assert.match(html, /id="katmanSplash"/);
  assert.match(html, /<script src="splash-boot\.js"><\/script>/);
  assert.ok(html.indexOf('splash-boot.js') < html.indexOf('xterm.js'), 'splash-boot xterm ve app.js öncesinde anlık çalışmalı');
  const bottom = html.match(/<div class="nav-bottom">[\s\S]*?<\/div><\/aside>/)?.[0] || '';
  assert.match(bottom, /data-page="about"/);
  assert.match(bottom, /Hakkında/);
  assert.doesNotMatch(bottom, /Proje aç/);
  assert.match(html, /class="workspace" data-action="project"/, 'Üstteki çalışma alanı/proje seçici korunmalı');
  const mainSrc = fs.readFileSync(path.join(root, 'main.cjs'), 'utf8');
  assert.match(mainSrc, /show:\s*false/);
  assert.match(mainSrc, /ready-to-show/);
});

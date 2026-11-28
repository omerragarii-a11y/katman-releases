const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { normalizeUiZoom } = require('../main.cjs');

test('normalizeUiZoom: alt sınır %80, üst sınır %150 olarak sabitler', () => {
  assert.equal(normalizeUiZoom(undefined), 100);
  assert.equal(normalizeUiZoom(null), 100);
  assert.equal(normalizeUiZoom('abc'), 100);
  assert.equal(normalizeUiZoom(50), 80);
  assert.equal(normalizeUiZoom(99), 99);
  assert.equal(normalizeUiZoom(''), 100);
  assert.equal(normalizeUiZoom(90), 90);
  assert.equal(normalizeUiZoom(100), 100);
  assert.equal(normalizeUiZoom(110), 110);
  assert.equal(normalizeUiZoom(125.4), 125);
  assert.equal(normalizeUiZoom(150), 150);
  assert.equal(normalizeUiZoom(200), 150);
});

test('Araçlar & Ayarlar menü etiketi ve Ayarlar yakınlaştırma sekmesi doğru üretilir', async () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../ui/index.html'), 'utf8');
  assert.match(html, /data-page="motors".*Araçlar &amp; Ayarlar/);

  const tools = await import(pathToFileURL(path.resolve(__dirname, '../ui/tools.js')).href);
  const tabsHtml = tools.toolTabs();
  assert.match(tabsHtml, /data-tools-tab="settings"/);
  assert.match(tabsHtml, />Ayarlar</);
});

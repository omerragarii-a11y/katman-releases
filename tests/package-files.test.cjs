const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

// package.cjs kopyalanacak kök dosyaları elle listeler; main.cjs'den erişilen her yerel
// modül listede olmalı, yoksa paketlenmiş uygulama açılışta "Cannot find module" ile çöker.
function packagedEntries() {
  const src = fs.readFileSync(path.join(ROOT, 'package.cjs'), 'utf8');
  const m = src.match(/for\s*\(\s*const\s+f\s+of\s*\[([^\]]+)\]\s*\)\s*copy\s*\(/);
  assert.ok(m, 'package.cjs dosya listesi bulunamadı');
  return new Set([...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]));
}

function localRequires(file) {
  const src = fs.readFileSync(file, 'utf8');
  return [...src.matchAll(/require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)].map(x => path.resolve(path.dirname(file), x[1]));
}

test('main.cjs ile erişilen tüm yerel modüller paket listesinde', () => {
  const entries = packagedEntries();
  const seen = new Set();
  const queue = [path.join(ROOT, 'main.cjs'), path.join(ROOT, 'preload.cjs')];
  const missing = [];
  while (queue.length) {
    let file = queue.pop();
    if (!fs.existsSync(file) && fs.existsSync(file + '.cjs')) file += '.cjs';
    if (seen.has(file) || !fs.existsSync(file) || !/\.c?js$/.test(file)) continue;
    seen.add(file);
    const top = path.relative(ROOT, file).split(path.sep)[0];
    if (!entries.has(top)) missing.push(top);
    queue.push(...localRequires(file));
  }
  assert.deepEqual([...new Set(missing)], []);
});

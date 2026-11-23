const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { computeProjectStats, countTextLines } = require('../project-stats.cjs');

test('countTextLines boş, yorum ve net kod satırlarını doğru ayırır', () => {
  const sample = Buffer.from('// başlık\nconst a = 1;\n\n/* blok\nyorum */\nconst b = 2;\n', 'utf8');
  const res = countTextLines(sample, 'c');
  assert.equal(res.binary, false);
  assert.equal(res.lines, 6);
  assert.equal(res.blankLines, 1);
  assert.equal(res.commentLines, 3);
  assert.equal(res.codeLines, 2);
});

test('computeProjectStats klasör, dosya, satır ve dil dağılımını doğru hesaplar ve node_modules atlar', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-pstats-'));
  try {
    fs.mkdirSync(path.join(dir, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'index.js'), '// giriş\nexport const x = 1;\nexport const y = 2;\n');
    fs.writeFileSync(path.join(dir, 'src', 'components', 'app.css'), '.a {\n  color: red;\n}\n');
    fs.writeFileSync(path.join(dir, 'README.md'), '# Merhaba\n\nAçıklama\n');
    fs.writeFileSync(path.join(dir, 'logo.png'), Buffer.from([137, 80, 78, 71, 0, 0, 0]));
    fs.writeFileSync(path.join(dir, 'node_modules', 'pkg', 'huge.js'), 'x\n'.repeat(500));

    const all = computeProjectStats(dir);
    assert.equal(all.folders, 2);
    assert.equal(all.files, 4);
    assert.equal(all.codeFiles, 3);
    assert.equal(all.assetFiles, 1);
    assert.equal(all.lines, 9);
    assert.ok(all.skippedDirs.includes('node_modules'));
    assert.equal(all.languages.length, 3);
    assert.equal(all.largestFiles[0].lines, 3);

    const sub = computeProjectStats(dir, { subDir: 'src' });
    assert.equal(sub.folders, 1);
    assert.equal(sub.files, 2);
    assert.equal(sub.lines, 6);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

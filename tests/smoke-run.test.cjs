const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, listSmokeTests } = require('../smoke-run.cjs');

test('smoke betiği bayrakları ve filtreleri ayırır', () => {
  assert.deepEqual(parseArgs(['--no-package', 'Quota', '--bail']), { skipPackage: true, bail: true, filters: ['quota'] });
  assert.deepEqual(parseArgs([]), { skipPackage: false, bail: false, filters: [] });
});

test('smoke betiği yalnız *-smoke.cjs dosyalarını sıralı ve filtreli listeler', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-smoke-'));
  try {
    for (const f of ['b-smoke.cjs', 'a-smoke.cjs', 'x.test.cjs', 'quota-smoke.cjs']) fs.writeFileSync(path.join(dir, f), '');
    assert.deepEqual(listSmokeTests(dir), ['a-smoke.cjs', 'b-smoke.cjs', 'quota-smoke.cjs']);
    assert.deepEqual(listSmokeTests(dir, ['quota']), ['quota-smoke.cjs']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('package.json smoke betiğini tanımlar', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.smoke, 'node smoke-run.cjs');
});

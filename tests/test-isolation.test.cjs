const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Turns write Katman memory (uses counters, session notes) into state.project; tests must never point it at the repo.
test('turn çalıştıran testler gerçek proje klasörünü proje olarak kullanmaz', () => {
  const bad = /fresh\(\s*process\.cwd\(\)\s*\)|project\s*:\s*process\.cwd\(\)/;
  const offenders = fs.readdirSync(__dirname)
    .filter(f => f.endsWith('.test.cjs') && f !== path.basename(__filename))
    .filter(f => bad.test(fs.readFileSync(path.join(__dirname, f), 'utf8')));
  assert.deepEqual(offenders, [], 'TMP_PROJECT (tests/tmp-project.cjs) kullanılmalı');
});

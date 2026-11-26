// Paketlenmiş uygulamayla tüm *-smoke.cjs testlerini sırayla çalıştırır.
// Kullanım: npm run smoke            (önce paketler)
//           npm run smoke -- --no-package   (mevcut dist/Katman ile)
//           npm run smoke -- quota resume  (yalnız adında bu kelimeler geçenler)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = __dirname;
const TEST_DIR = path.join(ROOT, 'tests');
const EXE = path.join(ROOT, 'dist', 'Katman', 'Katman.exe');
const PER_TEST_TIMEOUT_MS = 10 * 60 * 1000;

function parseArgs(argv) {
  const flags = new Set(argv.filter(a => a.startsWith('--')));
  const filters = argv.filter(a => !a.startsWith('--')).map(a => a.toLowerCase());
  return { skipPackage: flags.has('--no-package'), bail: flags.has('--bail'), filters };
}

function listSmokeTests(dir, filters = []) {
  return fs.readdirSync(dir)
    .filter(name => name.endsWith('-smoke.cjs'))
    .filter(name => !filters.length || filters.some(f => name.toLowerCase().includes(f)))
    .sort();
}

function run(cmd, args) {
  return spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', timeout: PER_TEST_TIMEOUT_MS, shell: false });
}

function main() {
  const { skipPackage, bail, filters } = parseArgs(process.argv.slice(2));
  if (!skipPackage) {
    const pkg = run(process.execPath, [path.join(ROOT, 'package.cjs')]);
    if (pkg.status !== 0) { process.stderr.write('Paketleme başarısız; smoke testleri çalıştırılmadı.\n'); process.exit(1); }
  }
  if (!fs.existsSync(EXE)) { process.stderr.write('Paket bulunamadı: ' + EXE + '\nÖnce npm run package çalıştırın.\n'); process.exit(1); }
  const tests = listSmokeTests(TEST_DIR, filters);
  if (!tests.length) { process.stderr.write('Eşleşen smoke testi yok.\n'); process.exit(1); }
  const failed = [];
  for (const name of tests) {
    process.stdout.write('\n=== ' + name + ' ===\n');
    const started = Date.now();
    const res = run(process.execPath, [path.join(TEST_DIR, name)]);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    if (res.status === 0) process.stdout.write('GEÇTİ ' + name + ' (' + secs + ' sn)\n');
    else {
      failed.push(name);
      process.stdout.write('KALDI ' + name + ' (' + secs + ' sn, kod ' + (res.status ?? res.signal ?? 'zaman aşımı') + ')\n');
      if (bail) break;
    }
  }
  process.stdout.write('\nSmoke özeti: ' + (tests.length - failed.length) + '/' + tests.length + ' geçti.\n');
  if (failed.length) { process.stdout.write('Kalanlar: ' + failed.join(', ') + '\n'); process.exit(1); }
}

if (require.main === module) main();
module.exports = { parseArgs, listSmokeTests };

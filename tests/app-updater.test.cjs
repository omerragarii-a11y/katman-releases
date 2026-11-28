const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detectAppUpdate, launchAppUpdate, compareVer } = require('../app-updater.cjs');

test('compareVer ve detectAppUpdate yeni sürüm ile aynı sürüm yeni derlemeyi algılar', () => {
  assert.ok(compareVer('1.5.4', '1.5.3') > 0);
  assert.equal(compareVer('1.5.3', '1.5.3'), 0);
  assert.ok(compareVer('1.5.2', '1.5.3') < 0);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-upd-'));
  const oldExe = path.join(dir, 'Katman-Kurulum-v1.5.3.exe');
  fs.writeFileSync(oldExe, 'x'.repeat(2048));
  const now = Date.now();
  fs.utimesSync(oldExe, new Date(now), new Date(now));

  // Aynı sürümde tarih farklı olsa bile yanlış güncelleme uyarısı vermez
  const same = detectAppUpdate({ currentVersion: '1.5.3', currentBuildTime: now, searchDirs: [dir] });
  assert.equal(same.available, false);

  const sameNewerMtime = detectAppUpdate({ currentVersion: '1.5.3', currentBuildTime: now - 120_000, searchDirs: [dir] });
  assert.equal(sameNewerMtime.available, false);

  // Daha yüksek semver → öncelikli güncelleme
  const newerExe = path.join(dir, 'Katman-Kurulum-v1.5.4.exe');
  fs.writeFileSync(newerExe, 'y'.repeat(2048));
  const newer = detectAppUpdate({ currentVersion: '1.5.3', currentBuildTime: now, searchDirs: [dir] });
  assert.equal(newer.available, true);
  assert.equal(newer.version, '1.5.4');
  assert.equal(newer.label, 'v1.5.4');

  // launchAppUpdate geçersiz dosyayı reddeder, geçerliyi detached başlatır
  assert.throws(() => launchAppUpdate(path.join(dir, 'evil.exe')), /Geçersiz/);
  let spawned = null;
  const r = launchAppUpdate(newerExe, {
    spawnFn: (file, args, opts) => { spawned = { file, args, opts }; return { unref() {} }; }
  });
  assert.equal(r.launched, true);
  assert.equal(spawned.file, newerExe);
  assert.equal(spawned.opts.detached, true);
});

test('installer.iss akıllı güncelleme (IsUpdateMode, ShouldCopyRuntime) ve kapatma onayı içerir', () => {
  const iss = fs.readFileSync(path.join(__dirname, '..', 'installer.iss'), 'utf8');
  assert.match(iss, /function IsUpdateMode\(\): Boolean/);
  assert.match(iss, /function ShouldCopyRuntime\(\): Boolean/);
  assert.match(iss, /function AskAndCloseKatman\(\): Boolean/);
  assert.match(iss, /Check: ShouldCopyRuntime/);
});

test('update callbacks distinguish Windows installer launch from a spawn error', () => {
  const { EventEmitter } = require('node:events');
  for (const event of ['spawn', 'error']) {
    const child = new EventEmitter();
    const calls = [];
    launchAppUpdate('Katman-Kurulum-v9.0.0.exe', {
      spawnFn: () => child,
      fsMod: { existsSync: () => true },
      onStarted: () => calls.push('started'),
      onError: err => calls.push(err.message)
    });
    assert.deepEqual(calls, []);
    child.emit(event, new Error('Launch failed'));
    assert.deepEqual(calls, [event === 'spawn' ? 'started' : 'Launch failed']);
  }
});

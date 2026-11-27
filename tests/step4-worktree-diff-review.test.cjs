'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const wt = require('../worktree.cjs');
const dr = require('../diff-review.cjs');

function initRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-wt-'));
  const g = args => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  g(['init']);
  g(['config', 'user.name', 'Test']);
  g(['config', 'user.email', 'test@local']);
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n.env\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'v1\n');
  fs.mkdirSync(path.join(dir, 'node_modules', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'demo', 'index.js'), 'module.exports=1;');
  fs.writeFileSync(path.join(dir, '.env'), 'DEV_PORT=3000\n');
  g(['add', '.gitignore', 'a.txt']);
  g(['commit', '-m', 'init']);
  return { dir, g };
}

test('Step 12 (E1+B7): worktree node_modules junction, izinli .env, gizli dosya yasagi, max limit ve merge-tree cakisma kontrolu', () => {
  const { dir, g } = initRepo();
  assert.equal(wt.isForbiddenSecretFile('.env.production'), true);
  assert.equal(wt.isForbiddenSecretFile('keys/server.pem'), true);
  assert.equal(wt.isForbiddenSecretFile('.env'), false);

  const w1 = wt.create(dir, 'sess1', { maxWorktrees: 2 });
  assert.ok(fs.existsSync(w1.path));
  const nmLink = path.join(w1.path, 'node_modules');
  if (w1.linked.includes('node_modules')) {
    assert.ok(fs.existsSync(path.join(nmLink, 'demo', 'index.js')), 'node_modules junction baglanmali');
  } else {
    // Junction okunamayan ortam: bozuk bag birakilmamali, kullaniciya uyari donmeli.
    assert.ok(w1.warnings.some(w => /node_modules/.test(w)), 'node_modules uyarisi donmeli');
    assert.throws(() => fs.lstatSync(nmLink), 'okunamayan bag kaldirilmali');
  }
  assert.ok(fs.existsSync(path.join(w1.path, '.env')), 'izinli .env kopyalanmali');

  const w2 = wt.create(dir, 'sess2', { maxWorktrees: 2 });
  assert.throws(() => wt.create(dir, 'sess3', { maxWorktrees: 2 }), /En fazla 2/);

  // Gizli dosya birlestirme engeli
  fs.writeFileSync(path.join(w2.path, 'id_rsa'), 'PRIVATE KEY');
  assert.throws(() => wt.merge(dir, w2, 'secret test'), /Güvenlik engeli/);
  fs.unlinkSync(path.join(w2.path, 'id_rsa'));

  // Cakisma on kontrolu (merge-tree)
  fs.writeFileSync(path.join(w1.path, 'a.txt'), 'branch-change\n');
  execFileSync('git', ['add', 'a.txt'], { cwd: w1.path, windowsHide: true });
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@l', 'commit', '-m', 'b1'], { cwd: w1.path, windowsHide: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'main-change\n');
  g(['add', 'a.txt']);
  g(['commit', '-m', 'main-conflict']);

  const pre = wt.checkMergeConflicts(dir, w1.branch);
  if (pre.supported) {
    assert.equal(pre.clean, false);
    assert.ok(pre.conflicts.includes('a.txt'));
  }

  const reaped = wt.reapStale(dir, { activePaths: [w1.path], maxAgeMs: 0 });
  assert.deepEqual(reaped, [wt.slug('sess2')]);
  wt.remove(dir, w1);
  assert.equal(wt.list(dir).length, 0);
});

test('Step 13 (E12): tur bazli diff inceleme yorumu, degisiklik istegi, kanit kapisi, DoD ve coklu repo taramasi', () => {
  const state = {};
  const rev = dr.getOrCreateReview(state, 'normal:c1:r1', { files: ['app.js'], title: 'Ozellik' });
  const c = dr.addFileComment(rev, { file: 'app.js', line: 42, text: 'Null kontrolu ekle' });
  assert.equal(c.line, 42);

  // Kanit ve DoD eksik -> kapidan gecemez
  const g1 = dr.checkEvidenceGate(rev, { editedCount: 1 });
  assert.equal(g1.passed, false);
  assert.ok(g1.issues.length >= 2);

  // Degisiklik istegi promptu uretilir ve tur artar
  const reqPrompt = dr.buildChangeRequestPrompt(rev, 'Testleri de ekle');
  assert.equal(rev.round, 2);
  assert.match(reqPrompt, /app\.js:42/);
  assert.match(reqPrompt, /Null kontrolu ekle/);

  // Yorum coz + DoD isaretle + test kaniti ekle -> kapidan gecer
  c.resolved = true;
  dr.toggleDodItem(rev, 'dod-diff', true);
  dr.toggleDodItem(rev, 'dod-tests', true);
  const g2 = dr.checkEvidenceGate(rev, { editedCount: 1, verification: { status: 'passed' } });
  assert.equal(g2.passed, true);

  // Coklu repo taramasi
  const { dir } = initRepo();
  const sub = path.join(dir, 'subrepo');
  fs.mkdirSync(sub);
  execFileSync('git', ['init'], { cwd: sub, windowsHide: true });
  execFileSync('git', ['config', 'user.name', 'T'], { cwd: sub, windowsHide: true });
  execFileSync('git', ['config', 'user.email', 't@l'], { cwd: sub, windowsHide: true });
  fs.writeFileSync(path.join(sub, 'x.js'), '1');
  execFileSync('git', ['add', 'x.js'], { cwd: sub, windowsHide: true });
  execFileSync('git', ['commit', '-m', 'sub'], { cwd: sub, windowsHide: true });
  fs.writeFileSync(path.join(sub, 'x.js'), '2');

  const repos = dr.scanMultiRepoDiffs(dir);
  assert.equal(repos.length, 2);
  const subRepo = repos.find(r => r.name === 'subrepo');
  assert.equal(subRepo.changedCount, 1);
});

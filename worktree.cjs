'use strict';
// Gelismis Git Worktree cekirdegi (E1 + B7):
// Normal Sohbet, Bireysel Ajan ve Ekip is bazli yalitilmis calisma agaclari.
// - Disk alani kontrolu, max 6 worktree limiti, Windows node_modules junction
// - Izinli .env baglama + gizli dosya (.pem/.key/.env.production vb.) yasagi
// - git merge-tree --write-tree ile on cakisma denetimi ve bayat worktree temizligi

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_WORKTREES = 6;
const MIN_DISK_FREE_BYTES = 500 * 1024 * 1024; // 500 MB
const ALLOWED_ENV_FILES = ['.env', '.env.local', '.env.development'];
const FORBIDDEN_SECRET_RE = /(?:^|[\\/])(\.env\.prod(?:uction)?|id_rsa|id_ed25519|.*\.pem|.*\.key|.*\.p12|.*\.pfx|credentials\.json|secrets\.json|service-account.*\.json)$/i;

const git = (cwd, args) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30000,
  stdio: ['ignore', 'pipe', 'pipe']
}).trim();

const fail = (e, fallback) => Error((String(e?.stderr || '').trim().split(/\r?\n/).pop()) || fallback);

function slug(id) {
  return String(id || 'genel').replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'genel';
}

function isForbiddenSecretFile(relPath) {
  return FORBIDDEN_SECRET_RE.test(String(relPath || '').trim());
}

function checkDiskHeadroom(project, minBytes = MIN_DISK_FREE_BYTES) {
  if (!minBytes || minBytes <= 0 || typeof fs.statfsSync !== 'function') return { ok: true, freeBytes: null };
  try {
    const st = fs.statfsSync(project);
    const freeBytes = Number(st.bavail) * Number(st.bsize);
    if (Number.isFinite(freeBytes) && freeBytes < minBytes) {
      return { ok: false, freeBytes };
    }
    return { ok: true, freeBytes };
  } catch {
    return { ok: true, freeBytes: null };
  }
}

function worktreeRoot(project) {
  return path.join(project, '.katman', 'worktrees');
}

function list(project) {
  const root = worktreeRoot(project);
  if (!fs.existsSync(root)) return [];
  const out = [];
  try {
    for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const full = path.join(root, ent.name);
      let mtimeMs = 0;
      try { mtimeMs = fs.statSync(full).mtimeMs; } catch {}
      out.push({ name: ent.name, path: full, branch: 'katman/' + ent.name, mtimeMs });
    }
  } catch {}
  return out;
}

// Bağlantı oluşsa bile bazı Windows ortamlarında (kısıtlı jeton/güvenlik ilkesi) okunamaz.
// Okunamayan bağlantıyı bırakmak npm/node araçlarını "UNKNOWN" hatasıyla bozar; doğrula, değilse kaldır.
function linkReadable(link) {
  try { fs.readdirSync(link); return true; } catch { return false; }
}

function removeLink(link) {
  try { fs.unlinkSync(link); return; } catch {}
  try { fs.rmdirSync(link); } catch {}
}

// existsSync okunamayan junction icin false doner; lstat bagin kendisine bakar.
function unlinkNodeModules(nm) {
  try { if (fs.lstatSync(nm).isSymbolicLink()) removeLink(nm); } catch {}
}

function linkNodeModulesDir(project, dir, linked, warnings) {
  const srcNm = path.join(project, 'node_modules');
  const dstNm = path.join(dir, 'node_modules');
  if (!fs.existsSync(srcNm)) return;
  let present = false;
  try { fs.lstatSync(dstNm); present = true; } catch {}
  if (present) return;
  try {
    fs.symlinkSync(srcNm, dstNm, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (e) {
    warnings.push('node_modules bağlanamadı (' + (e.code || 'hata') + '); çalışma ağacında bağımlılıkları kurmanız gerekebilir.');
    return;
  }
  if (linkReadable(dstNm)) {
    linked.push('node_modules');
    return;
  }
  removeLink(dstNm);
  warnings.push('node_modules bağlantısı bu sistemde okunamadı ve kaldırıldı; çalışma ağacında bağımlılıkları kurmanız gerekebilir.');
}

function linkDependencies(project, dir, { linkNodeModules = true, linkEnv = true } = {}) {
  const linked = [];
  const warnings = [];
  if (linkNodeModules) linkNodeModulesDir(project, dir, linked, warnings);
  if (linkEnv) {
    for (const envName of ALLOWED_ENV_FILES) {
      if (isForbiddenSecretFile(envName)) continue;
      const src = path.join(project, envName);
      const dst = path.join(dir, envName);
      try {
        if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
        const st = fs.lstatSync(src);
        if (!st.isFile() || st.isSymbolicLink() || st.size > 256 * 1024) continue;
        fs.copyFileSync(src, dst);
        linked.push(envName);
      } catch {}
    }
  }
  return { linked, warnings };
}

// Creates .katman/worktrees/<slug> on branch katman/<slug>; returns {path,branch,base,linked}.
function create(project, sessionId, opts = {}) {
  try { git(project, ['rev-parse', '--is-inside-work-tree']); } catch { throw Error('Proje bir git deposu değil; yalıtılmış çalışma için önce git init gerekir.'); }
  try { git(project, ['rev-parse', '--verify', 'HEAD']); } catch { throw Error('Depoda henüz commit yok; yalıtılmış çalışma için ilk commit gerekir.'); }

  const maxWorktrees = Math.max(1, Number(opts.maxWorktrees) || MAX_WORKTREES);
  const existing = list(project);
  if (existing.length >= maxWorktrees) {
    throw Error(`En fazla ${maxWorktrees} eş zamanlı çalışma ağacı açılabilir; önce eski bir çalışma ağacını birleştirin veya silin.`);
  }

  const disk = checkDiskHeadroom(project, opts.minDiskBytes ?? MIN_DISK_FREE_BYTES);
  if (!disk.ok) {
    const mb = Math.round((disk.freeBytes || 0) / (1024 * 1024));
    throw Error(`Yetersiz disk alanı (${mb} MB boş); yeni çalışma ağacı için en az 500 MB boş alan gerekir.`);
  }

  const name = slug(sessionId), dir = path.join(worktreeRoot(project), name), branch = 'katman/' + name;
  // Keep worktrees out of the main checkout's status.
  try {
    const exclude = path.join(git(project, ['rev-parse', '--absolute-git-dir']), 'info', 'exclude');
    const cur = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
    if (!/^\/?\.katman\/worktrees\/?$/m.test(cur)) {
      fs.mkdirSync(path.dirname(exclude), { recursive: true });
      fs.appendFileSync(exclude, (cur && !cur.endsWith('\n') ? '\n' : '') + '/.katman/worktrees/\n');
    }
  } catch {}
  if (fs.existsSync(dir)) throw Error('Bu oturum için çalışma ağacı zaten var.');
  const base = git(project, ['rev-parse', '--abbrev-ref', 'HEAD']);
  try { git(project, ['worktree', 'add', '-b', branch, dir]); } catch (e) { throw fail(e, 'Çalışma ağacı oluşturulamadı.'); }
  const { linked, warnings } = linkDependencies(project, dir, {
    linkNodeModules: opts.linkNodeModules !== false,
    linkEnv: opts.linkEnv !== false
  });
  return { path: dir, branch, base, linked, warnings, createdAt: Date.now() };
}

function dirty(dir) {
  return git(dir, ['status', '--porcelain']).length > 0;
}

// Ana calisma agacina dokunmadan git merge-tree --write-tree ile on cakisma denetimi yapar.
function checkMergeConflicts(project, branch) {
  if (!branch) return { clean: true, conflicts: [], supported: false };
  try {
    execFileSync('git', ['merge-tree', '--write-tree', 'HEAD', branch], {
      cwd: project,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { clean: true, conflicts: [], supported: true };
  } catch (e) {
    const out = String(e?.stdout || '') + '\n' + String(e?.stderr || '');
    if (/unknown option|usage:\s*git merge-tree <base-tree>/i.test(out)) {
      return { clean: true, conflicts: [], supported: false };
    }
    const conflicts = [];
    for (const line of out.split(/\r?\n/)) {
      const m = /^CONFLICT \([^)]+\): .*? in (.+)$/i.exec(line.trim());
      if (m && m[1]) conflicts.push(m[1].trim());
    }
    return { clean: false, conflicts: [...new Set(conflicts)], supported: true };
  }
}

// Commits pending work (excluding forbidden secrets & linked node_modules), merges branch into current branch, then removes worktree.
function merge(project, wt, message = 'Katman oturumu') {
  if (!wt?.path || !fs.existsSync(wt.path)) throw Error('Çalışma ağacı bulunamadı.');
  if (dirty(project)) throw Error('Ana çalışma klasöründe kaydedilmemiş değişiklik var; birleştirmeden önce commit edin.');
  // Junction node_modules ve izinli .env dosyalarini commit oncesi temizle ki ana dala bulasmasin.
  const nm = path.join(wt.path, 'node_modules');
  unlinkNodeModules(nm);
  if (dirty(wt.path)) {
    const statusLines = git(wt.path, ['status', '--porcelain']).split(/\r?\n/).filter(Boolean);
    for (const l of statusLines) {
      const rel = l.slice(3).trim();
      if (isForbiddenSecretFile(rel)) {
        throw Error('Güvenlik engeli: gizli dosya çalışma ağacından birleştirilemez (' + rel + ').');
      }
    }
    git(wt.path, ['add', '-A']);
    git(wt.path, ['-c', 'user.name=Katman', '-c', 'user.email=katman@local', 'commit', '-m', message.slice(0, 120)]);
  }
  const ahead = Number(git(project, ['rev-list', '--count', 'HEAD..' + wt.branch])) || 0;
  if (ahead) {
    const pre = checkMergeConflicts(project, wt.branch);
    if (pre.supported && !pre.clean) {
      throw Error('Birleştirme çakıştı, geri alındı' + (pre.conflicts.length ? ': ' + pre.conflicts.slice(0, 5).join(', ') : '.'));
    }
    try {
      git(project, ['-c', 'user.name=Katman', '-c', 'user.email=katman@local', 'merge', '--no-ff', '-m', 'Birleştir: ' + message.slice(0, 100), wt.branch]);
    } catch (e) {
      const files = (() => { try { return git(project, ['diff', '--name-only', '--diff-filter=U']).split(/\r?\n/).filter(Boolean); } catch { return []; } })();
      try { git(project, ['merge', '--abort']); } catch {}
      throw Error('Birleştirme çakıştı, geri alındı' + (files.length ? ': ' + files.slice(0, 5).join(', ') : '.'));
    }
  }
  remove(project, wt);
  return { merged: ahead };
}

function remove(project, wt) {
  if (wt?.path) {
    const nm = path.join(wt.path, 'node_modules');
    unlinkNodeModules(nm);
  }
  try { git(project, ['worktree', 'remove', '--force', wt.path]); } catch {
    try { fs.rmSync(wt.path, { recursive: true, force: true }); git(project, ['worktree', 'prune']); } catch {}
  }
  try { git(project, ['branch', '-D', wt.branch]); } catch {}
}

// Bayat veya sahipsiz calisma agaclarini temizler.
function reapStale(project, { activePaths = [], maxAgeMs = 24 * 60 * 60 * 1000, now = Date.now() } = {}) {
  const activeSet = new Set((activePaths || []).map(p => path.resolve(String(p || ''))));
  const removed = [];
  for (const item of list(project)) {
    const resolved = path.resolve(item.path);
    if (activeSet.has(resolved)) continue;
    if (maxAgeMs > 0 && item.mtimeMs && (now - item.mtimeMs) < maxAgeMs) continue;
    remove(project, item);
    removed.push(item.name);
  }
  try { git(project, ['worktree', 'prune']); } catch {}
  return removed;
}

module.exports = {
  create,
  merge,
  remove,
  dirty,
  slug,
  list,
  reapStale,
  checkMergeConflicts,
  checkDiskHeadroom,
  isForbiddenSecretFile,
  MAX_WORKTREES,
  MIN_DISK_FREE_BYTES,
  ALLOWED_ENV_FILES
};

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const INSTALLER_RE = /^Katman-Kurulum-v(\d+)\.(\d+)\.(\d+)\.exe$/i;
const REBUILD_GRACE_MS = 30 * 1000;

function parseVer(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function compareVer(a, b) {
  const pa = parseVer(a), pb = parseVer(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function detectAppUpdate({
  currentVersion = '0.0.0',
  currentBuildTime = 0,
  searchDirs = [],
  fsMod = fs
} = {}) {
  const seen = new Set();
  const candidates = [];
  for (const rawDir of searchDirs || []) {
    if (!rawDir) continue;
    const dir = path.resolve(String(rawDir));
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (!fsMod.existsSync(dir) || !fsMod.statSync(dir).isDirectory()) continue;
      for (const name of fsMod.readdirSync(dir)) {
        const m = INSTALLER_RE.exec(name);
        if (!m) continue;
        const full = path.join(dir, name);
        let st;
        try { st = fsMod.statSync(full); } catch { continue }
        if (!st.isFile() || st.size < 1024) continue;
        const version = `${m[1]}.${m[2]}.${m[3]}`;
        candidates.push({ version, installerPath: full, mtimeMs: Number(st.mtimeMs) || 0, size: st.size });
      }
    } catch { }
  }

  candidates.sort((a, b) => compareVer(b.version, a.version) || (b.mtimeMs - a.mtimeMs));
  const best = candidates[0];
  if (!best) return { available: false, currentVersion };

  const cmp = compareVer(best.version, currentVersion);
  if (cmp <= 0) {
    return { available: false, currentVersion };
  }

  return {
    available: true,
    version: best.version,
    currentVersion,
    installerPath: best.installerPath,
    mtimeMs: best.mtimeMs,
    size: best.size,
    key: best.version,
    label: `v${best.version}`
  };
}

function launchAppUpdate(installerPath, { spawnFn = spawn, fsMod = fs } = {}) {
  const full = path.resolve(String(installerPath || ''));
  const base = path.basename(full);
  if (!INSTALLER_RE.test(base)) throw Error('Geçersiz kurulum dosyası.');
  if (!fsMod.existsSync(full)) throw Error('Güncelleme kurulum dosyası bulunamadı.');
  const child = spawnFn(full, [], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref?.();
  return { launched: true, installerPath: full };
}

module.exports = { parseVer, compareVer, detectAppUpdate, launchAppUpdate };

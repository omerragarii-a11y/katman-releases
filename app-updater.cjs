const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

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

function launchAppUpdate(installerPath, { spawnFn = spawn, fsMod = fs, installDir, onStarted, onError } = {}) {
  const full = path.resolve(String(installerPath || ''));
  const base = path.basename(full);
  if (!INSTALLER_RE.test(base)) throw Error('Geçersiz kurulum dosyası.');
  if (!fsMod.existsSync(full)) throw Error('Güncelleme kurulum dosyası bulunamadı.');
  const args = installDir ? ['/KATMANRELAUNCH=1', `/DIR=${installDir}`] : [];
  const child = spawnFn(full, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.once?.('spawn', () => onStarted?.());
  child.once?.('error', err => onError?.(err));
  child.unref?.();
  return { launched: true, installerPath: full };
}

async function checkGitHubUpdate(repo, currentVersion, fetchFn = fetch) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some(part => part === '.' || part === '..')) return null;
  const response = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`GitHub güncelleme kontrolü başarısız (${response.status}).`);
  const release = await response.json();
  const tag = release.tag_name || '';
  if (release.draft || release.prerelease || !/^v?\d+\.\d+\.\d+$/.test(tag) || compareVer(tag, currentVersion) <= 0) return null;
  const version = tag.replace(/^v/, '');
  const name = `Katman-Kurulum-v${version}.exe`;
  const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
  const asset = release.assets?.find(item => item.name === name && item.browser_download_url === url && /^sha256:[a-f0-9]{64}$/i.test(item.digest) && Number.isSafeInteger(item.size) && item.size >= 1024 && item.size <= 1024 ** 3);
  return asset ? { available: true, source: 'github', version, currentVersion, key: version, label: `v${version}`, name, url, size: asset.size, digest: asset.digest.slice(7).toLowerCase() } : null;
}

async function downloadGitHubUpdate(update, directory, fetchFn = fetch) {
  const dir = await fs.promises.mkdtemp(path.join(directory, 'katman-update-'));
  const target = path.join(dir, update.name);
  try {
    const response = await fetchFn(update.url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!response.ok || !response.body) throw Error('GitHub güncelleme dosyası indirilemedi.');
    const hash = createHash('sha256');
    let size = 0;
    const verify = new Transform({ transform(chunk, encoding, callback) {
      size += chunk.length;
      if (size > update.size) return callback(Error('Güncelleme dosyası beklenenden büyük.'));
      hash.update(chunk);
      callback(null, chunk);
    } });
    await pipeline(response.body, verify, fs.createWriteStream(target, { flags: 'wx' }));
    if (size !== update.size || hash.digest('hex') !== update.digest) throw Error('Güncelleme dosyası doğrulanamadı.');
    return target;
  } catch (error) {
    await fs.promises.unlink(target).catch(() => {});
    await fs.promises.rmdir(dir).catch(() => {});
    throw error;
  }
}

module.exports = { parseVer, compareVer, detectAppUpdate, launchAppUpdate, checkGitHubUpdate, downloadGitHubUpdate };

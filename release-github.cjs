const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline/promises');
const { compareVer } = require('./app-updater.cjs');

const root = __dirname;
const options = process.argv.slice(2);
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function gh(args, capture = false) {
  return execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
}

function updateFile(file, pattern, version) {
  const target = path.join(root, file);
  const before = fs.readFileSync(target, 'utf8');
  if (!pattern.test(before)) throw Error(`Sürüm alanı bulunamadı: ${file}`);
  return { target, before, after: before.replace(pattern, (_match, prefix, suffix) => prefix + version + suffix) };
}

async function writeVersionFile(target, content) {
  for (let attempt = 0; ; attempt++) {
    try {
      // Open separately so an access failure cannot be mistaken for a partial write.
      const handle = fs.openSync(target, 'r+');
      try {
        const bytes = Buffer.from(content, 'utf8');
        fs.writeFileSync(handle, bytes);
        fs.ftruncateSync(handle, bytes.length);
      } finally { fs.closeSync(handle); }
      return;
    } catch (error) {
      if (attempt >= 3 || !['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
}

async function main() {
  const versionFlag = options.find(option => option.startsWith('--version='));
  const modes = options.filter(option => option === '--auto' || option === '--retry' || option.startsWith('--version='));
  if (modes.length > 1 || options.some(option => !['--auto', '--dry-run', '--retry'].includes(option) && !option.startsWith('--version='))) throw Error('Seçenekler: --auto, --version=1.9.0, --retry, --dry-run');
  const pkg = require('./package.json');
  if (!versionPattern.test(pkg.version) || !/^[\w.-]+\/[\w.-]+$/.test(pkg.updateRepository || '')) throw Error('package.json içinde sürüm ve GitHub güncelleme deposu gerekli.');
  const retry = options.includes('--retry');
  const [major, minor, patch] = pkg.version.split('.');
  const automatic = `${major}.${minor}.${Number(patch) + 1}`;
  let version = retry ? pkg.version : versionFlag ? versionFlag.slice('--version='.length).replace(/^v/, '') : automatic;
  if (!modes.length && !options.includes('--dry-run') && process.stdin.isTTY) {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try {
      version = (await input.question(`Yeni sürüm numarasını yaz veya otomatik ${automatic} için Enter’a bas: `)).trim().replace(/^v/, '') || automatic;
    } finally { input.close(); }
  }
  if (!versionPattern.test(version) || (!retry && compareVer(version, pkg.version) <= 0)) throw Error(`Sürüm X.Y.Z biçiminde ve ${pkg.version} sürümünden büyük olmalı.`);
  const tag = `v${version}`;
  const asset = path.join('dist', `Katman-Kurulum-${tag}.exe`);
  const assetPath = path.join(root, asset);
  const files = [
    updateFile('package.json', /("version"\s*:\s*")\d+\.\d+\.\d+(")/, version),
    updateFile('installer.iss', /(#define MyAppVersion ")\d+\.\d+\.\d+(")/, version),
    updateFile('ui/index.html', /(<b id="appVersionBadge"[^>]*>v)\d+\.\d+\.\d+(<\/b>)/, version)
  ];
  console.log(`${tag} → ${pkg.updateRepository} → ${asset}`);
  if (options.includes('--dry-run')) return;

  const lock = path.join(root, '.katman-release.lock');
  const lockHandle = fs.openSync(lock, 'wx');
  try {
    gh(['auth', 'status', '--hostname', 'github.com']);
    const repo = JSON.parse(gh(['repo', 'view', pkg.updateRepository, '--json', 'nameWithOwner,isPrivate'], true));
    if (repo.isPrivate || repo.nameWithOwner !== pkg.updateRepository) throw Error('Yayın deposu herkese açık olmalı ve package.json ile eşleşmeli.');

    const previous = fs.statSync(assetPath, { throwIfNoEntry: false });
    const attempted = [];
    try {
      for (const file of files) {
        if (file.before === file.after) continue;
        attempted.push(file);
        await writeVersionFile(file.target, file.after);
      }
      const userCompiler = path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'Programs', 'Inno Setup 6', 'ISCC.exe');
      const env = { ...process.env };
      if (!env.ISCC && fs.existsSync(userCompiler)) env.ISCC = userCompiler;
      execFileSync(process.execPath, [path.join(root, 'package.cjs')], { cwd: root, env, stdio: 'inherit' });
      const built = fs.statSync(assetPath, { throwIfNoEntry: false });
      if (!built?.isFile() || built.size < 1024 || built.mtimeMs === previous?.mtimeMs) throw Error(`Yeni kurulum paketi oluşmadı: ${asset}. Inno Setup derleyicisini kontrol et.`);
    } catch (error) {
      for (const file of attempted.reverse()) {
        try {
          if (fs.readFileSync(file.target, 'utf8') !== file.before) await writeVersionFile(file.target, file.before);
        } catch (rollbackError) { console.error(`Sürüm geri alınamadı: ${file.target} (${rollbackError.code || rollbackError.message})`); }
      }
      throw error;
    }

    try {
      gh(['release', 'create', tag, asset, '--repo', pkg.updateRepository, '--title', `Katman ${tag}`, '--notes', `Katman ${tag} Windows kurulum paketi.`, '--latest']);
    } catch (error) {
      console.error(`Paket hazır. GitHub'da ${tag} yayın durumunu kontrol et. Henüz yayınlanmadıysa aynı sürüm için: npm run release:github -- --retry`);
      throw error;
    }
  } finally {
    fs.closeSync(lockHandle);
    fs.unlinkSync(lock);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });

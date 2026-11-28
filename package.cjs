require('./sketch-build.cjs');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const base = __dirname, pkgMeta = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8')), appVer = pkgMeta.version || '1.5.0', out = path.join(base, 'dist', 'Katman'), dest = path.join(out, 'resources', 'app');
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Bu dağıtım Windows x64 içindir.');
fs.mkdirSync(dest, { recursive: true });
function copy(from, to, filter) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.cpSync(from, to, { recursive: true, filter }) }
function branding(dir) {
  const n = 128, raw = Buffer.alloc(n * (n * 4 + 1));
  for (let y = 0; y < n; y++)for (let x = 0; x < n; x++) {
    let rgb = [25, 30, 25]; const px = x - 64;
    for (const [cy, col] of [[80, [110, 137, 79]], [61, [158, 190, 111]], [42, [211, 237, 148]]]) {
      const y0 = cy - 21 + Math.abs(px) * .47;
      if (Math.abs(px) <= 45 && y >= y0 && y <= cy + 25 - Math.abs(px) * .45 + 9) rgb = col;
    }
    const i = y * (1 + n * 4) + 1 + x * 4; raw[i] = rgb[0]; raw[i + 1] = rgb[1]; raw[i + 2] = rgb[2]; raw[i + 3] = 255;
  }
  function chunk(name, bytes) {
    const t = Buffer.from(name), len = Buffer.alloc(4), sum = Buffer.alloc(4); let crc = -1;
    for (const b of Buffer.concat([t, bytes])) { crc ^= b; for (let i = 0; i < 8; i++)crc = crc >>> 1 ^ ((crc & 1) ? 0xedb88320 : 0) }
    len.writeUInt32BE(bytes.length); sum.writeUInt32BE((crc ^ -1) >>> 0); return Buffer.concat([len, t, bytes, sum])
  }
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(n); hdr.writeUInt32BE(n, 4); hdr[8] = 8; hdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const ico = Buffer.alloc(22); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico[6] = ico[7] = n; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'katman.png'), png); fs.writeFileSync(path.join(dir, 'katman.ico'), Buffer.concat([ico, png]));
}
branding(path.join(base, 'assets'));
const runtime = path.dirname(require('electron'));
for (const e of fs.readdirSync(runtime)) {
  if (e === 'electron.exe') { fs.copyFileSync(path.join(runtime, e), path.join(out, 'Katman.exe')); continue }
  copy(path.join(runtime, e), path.join(out, e), p => path.basename(p) !== 'default_app.asar');
}
for (const f of ['package.json', 'main.cjs', 'preload.cjs', 'office.cjs', 'normal-chat.cjs', 'council.cjs', 'session-changes.cjs', 'session-pool.cjs', 'worktree.cjs', 'workspace-guard.cjs', 'continuity.cjs', 'engine.cjs', 'profiles.cjs', 'team-prompts.cjs', 'team-exec.cjs', 'git-tools.cjs', 'projects.cjs', 'term-dir.cjs', 'kanban-transfer.cjs', 'task-timing.cjs', 'board-autopilot.cjs', 'browser-manager.cjs', 'project-stats.cjs', 'memory.cjs', 'memory-tools.cjs', 'gardener.cjs', 'secrets.cjs', 'quota.cjs', 'workflow-hints.cjs', 'notify.cjs', 'assistant.cjs', 'assistant-ext.cjs', 'assistant-session.cjs', 'todo-planner.cjs', 'app-updater.cjs', 'auto-compact.cjs', 'compaction-checkpoint.cjs', 'perf-monitor.cjs', 'office-store.cjs', 'cli-sessions.cjs', 'supervisor.cjs', 'heartbeat.cjs', 'mcp-lazy-proxy.cjs', 'account-profiles.cjs', 'diff-review.cjs', 'decision-cards.cjs', 'katman-mcp-bridge.cjs', 'katman-kanban-mcp.cjs', 'rich-results.cjs', 'model-advisor.cjs', 'routines.cjs', 'skill-ops.cjs', 'voice-worker.py', 'actions', 'ui', 'assets']) copy(path.join(base, f), path.join(dest, f));
const electronVer = JSON.parse(fs.readFileSync(path.join(base, 'node_modules', 'electron', 'package.json'), 'utf8')).version || '0';
for (const frame of [0, 4, 8]) {
  const poster = path.join('installer-art', `office-${frame}.png`);
  copy(path.join(base, poster), path.join(dest, poster));
}
fs.writeFileSync(path.join(out, 'runtime-version.txt'), electronVer + '\n');
function dep(p) { copy(path.join(base, 'node_modules', p), path.join(dest, 'node_modules', p), f => !/\.(map|pdb)$/i.test(f) && !f.endsWith('.test.js')) }
for (const p of ['three/build/three.module.js', 'three/build/three.core.js', 'three/LICENSE', 'lucide/icons', 'lucide/LICENSE', '@xterm/xterm/lib/xterm.js', '@xterm/xterm/css', '@xterm/xterm/LICENSE', 'node-pty/package.json', 'node-pty/lib', 'node-pty/prebuilds/win32-x64', 'node-pty/LICENSE', 'smol-toml/package.json', 'smol-toml/dist', 'smol-toml/LICENSE']) dep(p);
console.log('Taşınabilir uygulama:', path.join(out, 'Katman.exe'));
const iscc = [process.env.ISCC, path.join(process.env.LOCALAPPDATA, 'Programs', 'Inno Setup 6', 'ISCC.exe'), path.join(process.env['ProgramFiles(x86)'] || '', 'Inno Setup 6', 'ISCC.exe')].find(p => p && fs.existsSync(p));
if (iscc && !process.argv.includes('--portable')) { execFileSync(iscc, ['/Q', '/DMyAppVersion=' + appVer, '/DMyElectronVersion=' + electronVer, path.join(base, 'installer.iss')], { stdio: 'inherit' }); console.log('Kurulum:', path.join(base, 'dist', 'Katman-Kurulum-v' + appVer + '.exe')) }


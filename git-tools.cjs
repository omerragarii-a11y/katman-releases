// Git yardımcıları: komut günlüğü, git çağrısı, depo kökü, yol koruması ve kimlik.
// main.cjs'ten ayrıldı; durum bağımlılıkları (call, root, str, required) dışarıdan verilir.
const fs = require('node:fs'), path = require('node:path');

function createGitTools({ call, root, str, required }) {
  const gitOutputLog = [];
  function pushGitLog(args, out, isErr = false) {
    const cmd = 'git ' + (Array.isArray(args) ? args.map(a => /\s/.test(a) ? `"${a}"` : a).join(' ') : String(args));
    const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const text = Buffer.isBuffer(out) ? `<binary ${out.length} bytes>` : String(out || '').trim().slice(0, 1200);
    gitOutputLog.push({ time, cmd, text, isErr });
    if (gitOutputLog.length > 80) gitOutputLog.shift();
  }
  const git = async (args, extra) => {
    const quiet = Array.isArray(args) && (args[0] === 'status' || args[0] === 'diff' || args[0] === 'rev-parse' || args[0] === 'config');
    try {
      const res = await call('git', args, { cwd: root(), ...extra });
      if (!quiet) pushGitLog(args, res, false);
      return res;
    } catch (err) {
      const detail = String(err?.stderr || err?.stdout || '').trim();
      if (!quiet) pushGitLog(args, detail || err?.message || err, true);
      if (detail) {
        const clean = detail.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(-6).join('\n');
        const wrapped = Error(clean || err.message);
        wrapped.stderr = err.stderr;
        wrapped.stdout = err.stdout;
        throw wrapped;
      }
      throw err;
    }
  };
  async function gitRootOf(dir = root()) {
    try {
      const top = String(await call('git', ['rev-parse', '--show-toplevel'], { cwd: dir, timeout: 4000 }) || '').trim();
      if (top && fs.existsSync(top)) return path.resolve(top);
    } catch { }
    return path.resolve(dir);
  }
  function insideDir(baseDir, rel) {
    const dir = fs.realpathSync(baseDir), p = path.resolve(dir, str(rel, 4096));
    const resolved = fs.existsSync(p) ? fs.realpathSync(p) : p;
    const r = path.relative(dir, resolved);
    if (r === '..' || r.startsWith('..' + path.sep) || path.isAbsolute(r)) throw Error('Depo dışı yol.');
    return resolved;
  }
  async function readGitHubIdentity() {
    try {
      const raw = await call('gh', ['api', 'user'], { cwd: root(), timeout: 4500 });
      const u = JSON.parse(String(raw || '{}'));
      if (!u?.login) return null;
      const login = String(u.login).trim();
      const name = String(u.name || login).trim();
      const email = String(u.email || (u.id ? `${u.id}+${login}@users.noreply.github.com` : `${login}@users.noreply.github.com`)).trim();
      return { login, name, email };
    } catch { return null }
  }
  async function gitIdentity(dir = root()) {
    const opts = { cwd: dir, timeout: 4000 };
    const [name, email, gh] = await Promise.all([
      git(['config', '--get', 'user.name'], opts).catch(() => ''),
      git(['config', '--get', 'user.email'], opts).catch(() => ''),
      readGitHubIdentity()
    ]);
    const n = String(name || '').trim(), em = String(email || '').trim();
    return { name: n, email: em, githubLogin: gh?.login || '', githubName: gh?.name || '', githubEmail: gh?.email || '', githubConnected: Boolean(gh?.login), missing: !(n && em) };
  }
  async function setGitIdentity(dir, { name, email, global = true }) {
    const n = required(name, 120), em = required(email, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw Error('Geçerli bir e-posta adresi gir.');
    const scope = global ? ['--global'] : [];
    await git(['config', ...scope, 'user.name', n], { cwd: dir });
    await git(['config', ...scope, 'user.email', em], { cwd: dir });
    return { name: n, email: em };
  }
  return { gitOutputLog, pushGitLog, git, gitRootOf, insideDir, readGitHubIdentity, gitIdentity, setGitIdentity };
}

module.exports = { createGitTools };

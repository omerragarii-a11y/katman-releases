// Terminaller ve motor komutları: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const { shell } = require('electron');
const { randomUUID } = require('node:crypto');
const { engines, resolveTool } = require('../engine.cjs');
const termDir = require('../term-dir.cjs');

function create(K) {
  const ops = {
    termNew: async (p, s, op) => {
      {
      const profiles = { powershell: ['PowerShell', ''], cmd: ['Komut İstemi', 'cmd.exe'], node: ['Node.js', 'node'] };
      if (!Object.hasOwn(profiles, p.profile)) throw Error('Terminal profili bulunamadı.');
      const cwd = p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root();
      const id = randomUUID(), [label, command] = profiles[p.profile]; K.makeTerminal(id, label, command, { profile: p.profile, cwd, cols: p?.cols, rows: p?.rows }); return id
    }
    },
    termAgent: async (p, s, op) => {
      {
      if (!Object.hasOwn(engines, p.engine)) throw Error('Motor bulunamadı.');
      const cwd = p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root();
      const e = engines[p.engine], bin = e.bin || p.engine;
      const tool = resolveTool(p.engine);
      const built = termDir.buildAgentArgs(p.engine, p.model, p.effort);
      const id = randomUUID(), label = e.name + (built.effort ? ' · ' + built.effort : '');
      if (tool) {
        K.makeTerminal(id, label, '', { file: tool.file, argv: [...(tool.args || []), ...built.args], engine: p.engine, model: built.model, effort: built.effort, cwd, cols: p?.cols, rows: p?.rows });
      } else {
        const fallback = termDir.buildAgentCommand(p.engine, bin, p.model, p.effort);
        K.makeTerminal(id, label, fallback.cmd, { engine: p.engine, model: fallback.model, effort: fallback.effort, cwd, cols: p?.cols, rows: p?.rows });
      }
      return id
    }
    },
    termChdir: async (p, s, op) => {
      {
      const dir = termDir.resolveDir(p?.cwd, K.root());
      const t = K.terminals.get(p?.id);
      if (!t || t.closed) return { changed: false, closed: !t || t.closed, cwd: dir };
      const cmd = termDir.buildCdCommand(t.engine ? '' : t.profile, dir);
      if (!cmd) return { changed: false, nonShell: true, cwd: t.cwd || K.root() };
      if (await termDir.hasBusyChild(t.p.pid)) return { changed: false, busy: true, cwd: t.cwd || K.root() };
      t.cwd = dir; t.p.write(cmd); K.changed();
      return { changed: true, cwd: dir };
    }
    },
    termClose: async (p, s, op) => {
      {
      const t = K.terminals.get(p.id); if (!t) return;
      clearTimeout(t.workTimer); t.workTimer = null;
      clearTimeout(t.outputTimer);
      if (!t.closed) t.p.kill();
      K.terminals.delete(p.id); K.sendState(); return
    }
    },
    terminal: async (p, s, op) => {
      if (!p?.id || p.id === 'shell') K.makeTerminal('shell', 'PowerShell', '', { cwd: p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root(), cols: p?.cols, rows: p?.rows }); return;
    },
    termwrite: async (p, s, op) => {
      { const t = K.terminals.get(p.id || 'shell') || (!p.id || p.id === 'shell' ? K.makeTerminal() : null); if (t && !t.closed) { const strData = String(p.data); if (t.engine && strData.includes('\r')) t.submittedAt = Date.now(); t.p.write(strData) } return }
    },
    termsize: async (p, s, op) => {
      { const t = K.terminals.get(p.id || 'shell'); if (t && !t.closed) t.p.resize(Math.max(12, Math.min(500, Math.floor(p.cols))), Math.max(4, Math.min(200, Math.floor(p.rows)))); return }
    },
    engineCmd: async (p, s, op) => {
      {
      let cmd;
      if (p.engine === 'github') {
        cmd = p.kind === 'push' ? 'git push' : p.kind === 'publish' ? 'gh repo create --source=. --private --push' : 'gh auth login';
        if (p.kind === 'push') {
          const linked = String(await K.git(['config', '--local', '--get', 'katman.githubRepository']).catch(() => '')).trim();
          if (linked) {
            const pushUrls = String(await K.git(['remote', 'get-url', '--push', '--all', 'origin'])).trim().split(/\r?\n/);
            const allowed = [`https://github.com/${linked}`, `https://github.com/${linked}.git`, `git@github.com:${linked}.git`];
            if (pushUrls.length !== 1 || !allowed.includes(pushUrls[0])) throw Error('GitHub gönderme adresi değişmiş. Göndermeden önce depoyu kontrol et.');
            cmd = 'git push --set-upstream origin HEAD';
          }
        }
      }
      else { const e = engines[p.engine], info = K.engineData[p.engine]; if (!e) throw Error('Motor bulunamadı.'); cmd = p.kind === 'install' ? (info?.installCommand || 'npm install -g ' + e.pkg + '@latest') : p.kind === 'update' ? (info?.updateCommand || e.update || 'npm install -g ' + e.pkg + '@latest') : p.kind === 'login' ? e.login : null }
      if (!cmd) throw Error('İşlem bulunamadı.');
      const id = p.engine + '-' + p.kind; K.makeTerminal(id, (engines[p.engine]?.name || 'GitHub') + ' · ' + ({ install: 'Kurulum', update: 'Güncelleme', login: 'Hesap', push: 'Push', publish: 'Yayın' }[p.kind]), cmd); return id
    }
    },
    docs: async (p, s, op) => {
      if (engines[p.id]) await shell.openExternal(engines[p.id].docs); return;
    },
  };
  return ops;
}

module.exports = { create };

// Not defteri, dosya gezgini ve dosya işlemleri: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const { shell, Menu, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const termDir = require('../term-dir.cjs');
const projectStats = require('../project-stats.cjs');

function create(K) {
  const ops = {
    notebook: async (p, s, op) => {
      return s.notebook || [];
    },
    saveNote: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      const notes = s.notebook ||= ([]);
      const old = notes.find(n => n.id === p.id);
      if (p.id && !old) throw Error('Not bulunamadı.');
      if (!old && notes.length >= 400) throw Error('Not defteri dolu.');
      const scene = typeof p.scene === 'string' ? p.scene : '';
      if (scene.length > 4000000) throw Error('Çizim çok büyük.');
      const note = { id: old?.id || randomUUID(), kind: p.kind === 'sketch' ? 'sketch' : 'text', title: K.str(p.title, 120) || 'Başlıksız', body: K.str(p.body, 20000), scene };
      K.upsert(notes, note); K.save(); return note
    }
    },
    deleteNote: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      const notes = s.notebook ||= ([]);
      if (p?.all) { s.notebook = []; K.save(); return [] }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek not seçilmedi.');
      s.notebook = notes.filter(n => !ids.has(n.id));
      K.save(); return s.notebook
    }
    },
    noteImage: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      if (typeof p.png !== 'string' || p.png.length > 8000000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.png)) throw Error('Geçersiz çizim eki.');
      const dir = K.attachDir(), file = path.join(dir, randomUUID() + '-cizim.png');
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, Buffer.from(p.png.slice(22), 'base64'), { flag: 'wx' }); return { path: file, name: 'cizim.png' }
    }
    },
    fileReveal: async (p, s, op) => {
      {
      const target = p?.rel ? K.inside(p.rel) : fs.realpathSync(K.root());
      if (p?.rel && fs.existsSync(target)) shell.showItemInFolder(target);
      else await shell.openPath(target);
      return { ok: true, path: target };
    }
    },
    fileMenu: async (p, s, op) => {
      {
      const realRoot = fs.realpathSync(K.root());
      if (!p?.rel) {
        return new Promise(resolve => {
          const menu = Menu.buildFromTemplate([
            { label: 'Yeni dosya…', click: () => resolve('newFile') },
            { label: 'Yeni klasör…', click: () => resolve('newFolder') },
            { type: 'separator' },
            { label: 'Ağacı yenile', click: () => resolve('refresh') },
            { label: 'Tüm klasörleri daralt', click: () => resolve('collapseAll') },
            { type: 'separator' },
            { label: 'Proje klasörünü Gezgin’de aç', click: () => { void shell.openPath(realRoot); resolve('') } },
            { label: 'Proje yolunu kopyala', click: () => { clipboard.writeText(realRoot); resolve('') } }
          ]);
          menu.popup({ window: K.win, callback: () => resolve('') });
        });
      }
      const file = K.inside(p.rel); if (file === realRoot || path.basename(file) === '.git') return '';
      const isDir = fs.existsSync(file) && fs.statSync(file).isDirectory();
      return new Promise(resolve => {
        const menu = Menu.buildFromTemplate([
          ...(isDir ? [
            { label: 'Yeni dosya…', click: () => resolve('newFile') },
            { label: 'Yeni klasör…', click: () => resolve('newFolder') },
            { type: 'separator' }
          ] : [
            { label: 'Aynı klasörde yeni dosya…', click: () => resolve('newFileSibling') },
            { label: 'Aynı klasörde yeni klasör…', click: () => resolve('newFolderSibling') },
            { type: 'separator' }
          ]),
          { label: 'Yeniden adlandır', click: () => resolve('rename') },
          { label: 'Geri Dönüşüm Kutusu’na taşı', click: () => resolve('trash') },
          { type: 'separator' },
          { label: 'Gezgin’de göster', click: () => { shell.showItemInFolder(file); resolve('') } },
          { label: 'Yolu kopyala', click: () => { clipboard.writeText(file); resolve('') } }
        ]);
        menu.popup({ window: K.win, callback: () => resolve('') });
      })
    }
    },
    fileEdit: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      const file = K.inside(p.rel);
      if (file === fs.realpathSync(K.root()) || path.relative(K.root(), file).split(path.sep).includes('.git') || path.relative(K.root(), file).split(path.sep)[0] === 'Katman Office') throw Error('Bu yol düzenlenemez.');
      if (p.mode === 'trash') { await shell.trashItem(file); return }
      const name = K.required(p.name, 255);
      if (/[<>:"/\\|?*]/.test(name) || /[. ]$/.test(name)) throw Error('Geçersiz dosya adı.');
      const dest = path.join(path.dirname(file), name);
      if (dest === file) return;
      if (fs.existsSync(dest)) throw Error('Bu ad zaten kullanılıyor.');
      fs.renameSync(file, dest); return
    }
    },
    fileWrite: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      const file = K.inside(p.rel);
      const relParts = path.relative(K.root(), file).split(path.sep);
      if (file === fs.realpathSync(K.root()) || relParts.includes('.git')) throw Error('Bu dosya düzenlenemez.');
      if (typeof p.text !== 'string' || p.text.length > 5 * 1024 * 1024) throw Error('Dosya içeriği geçersiz veya çok büyük.');
      fs.writeFileSync(file, p.text, 'utf8');
      return { ok: true, size: Buffer.byteLength(p.text, 'utf8') };
    }
    },
    fileCreate: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      const rawName = K.required(p.name, 255).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const segs = rawName.split('/').filter(Boolean);
      if (!segs.length || segs.some(seg => seg === '.' || seg === '..' || seg === '.git' || /[<>:"|?*]/.test(seg) || /[. ]$/.test(seg))) throw Error('Geçersiz dosya adı.');
      const baseDir = p.dir ? K.inside(p.dir) : fs.realpathSync(K.root());
      if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) throw Error('Hedef klasör bulunamadı.');
      const target = path.resolve(baseDir, ...segs);
      const realRoot = fs.realpathSync(K.root());
      const relOut = path.relative(realRoot, target);
      if (!relOut || relOut.startsWith('..') || path.isAbsolute(relOut)) throw Error('Proje dışına dosya oluşturulamaz.');
      if (fs.existsSync(target)) throw Error('Bu adla bir dosya veya klasör zaten var.');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const body = typeof p.content === 'string' ? p.content.slice(0, 2 * 1024 * 1024) : '';
      fs.writeFileSync(target, body, { encoding: 'utf8', flag: 'wx' });
      return { ok: true, rel: relOut.replace(/\\/g, '/') };
    }
    },
    folderCreate: async (p, s, op) => {
      {
      if (p.project !== K.root()) throw Error('Proje değişti.');
      const rawName = K.required(p.name, 255).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const segs = rawName.split('/').filter(Boolean);
      if (!segs.length || segs.some(seg => seg === '.' || seg === '..' || seg === '.git' || /[<>:"|?*]/.test(seg) || /[. ]$/.test(seg))) throw Error('Geçersiz klasör adı.');
      const baseDir = p.dir ? K.inside(p.dir) : fs.realpathSync(K.root());
      if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) throw Error('Hedef klasör bulunamadı.');
      const target = path.resolve(baseDir, ...segs);
      const realRoot = fs.realpathSync(K.root());
      const relOut = path.relative(realRoot, target);
      if (!relOut || relOut.startsWith('..') || path.isAbsolute(relOut)) throw Error('Proje dışına klasör oluşturulamaz.');
      if (fs.existsSync(target)) throw Error('Bu adla bir dosya veya klasör zaten var.');
      fs.mkdirSync(target, { recursive: true });
      return { ok: true, rel: relOut.replace(/\\/g, '/') };
    }
    },
    tree: async (p, s, op) => {
      return fs.readdirSync(K.inside(p.rel || ''), { withFileTypes: true }).filter(e => !['node_modules', '.git'].includes(e.name) && !e.isSymbolicLink()).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name)).map(e => ({ name: e.name, dir: e.isDirectory(), rel: path.join(p.rel || '', e.name) }));
    },
    projectStats: async (p, s, op) => {
      return projectStats.computeProjectStats(K.root(), { subDir: K.str(p?.subDir, 400) });
    },
    chatChangesReview: async (p, s, op) => {
      {
      const proj = K.root();
      const rel = K.required(p?.file, 400).replace(/\\/g, '/');
      const full = K.inside(rel);
      let diffText = await K.git(['diff', '--no-ext-diff', 'HEAD', '--', rel], { cwd: proj }).catch(() => '');
      let isNew = false;
      if (!diffText.trim() && fs.existsSync(full)) {
        isNew = true;
        const st = fs.statSync(full);
        if (st.size <= 512000) {
          const raw = fs.readFileSync(full, 'utf8');
          diffText = raw.split(/\r?\n/).map(l => '+' + l).join('\n');
        } else {
          diffText = 'Dosya önizleme sınırını (512 KB) aşıyor.';
        }
      }
      return { name: rel, fullPath: full, isNew, diffText: diffText || 'Fark bulunamadı.' };
    }
    },
    termBrowseDirs: async (p, s, op) => {
      return termDir.browseDirectories(p?.dir, K.root());
    },
    termTree: async (p, s, op) => {
      return termDir.listTreeEntries(p?.cwd, p?.rel, K.root());
    },
    file: async (p, s, op) => {
      return K.preview(K.inside(p.rel));
    },
  };
  return ops;
}

module.exports = { create };

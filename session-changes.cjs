const fs = require('node:fs');
const path = require('node:path');

function normRel(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function lineCountOfFile(fullPath, fsMod = fs) {
  try {
    const st = fsMod.statSync(fullPath);
    if (!st.isFile() || st.size >= 512000) return 0;
    const b = fsMod.readFileSync(fullPath);
    if (b.includes(0)) return 0;
    return b.length ? b.toString('utf8').split('\n').length - (b[b.length - 1] === 10 ? 1 : 0) : 0;
  } catch {
    return 0;
  }
}

// Her sohbet/görev turu için YALNIZCA o turda değiştirilen dosyaları hesaplar.
// Paylaşımlı çalışma alanında (isolated=false) harici IDE'lerin veya eşzamanlı çalışan diğer
// Katman oturumlarının yaptığı disk değişiklikleri bu tura kesinlikle bulaşmaz.
// İzole git worktree içinde (isolated=true) ise worktree bu oturuma özel olduğundan tam fark alınır.
function computeScopedTurnChanges({
  curFiles = null,
  baseline = new Map(),
  edited = [],
  editedStats = null,
  folder = '',
  isolated = false,
  fsMod = fs
} = {}) {
  const hasGit = Array.isArray(curFiles);
  const curByName = new Map();
  if (hasGit) {
    for (const f of curFiles) {
      const rel = normRel(f?.name);
      if (rel) curByName.set(rel, f);
    }
  }
  const base = baseline instanceof Map ? baseline : new Map();
  const editedSet = new Set((Array.isArray(edited) ? edited : []).map(normRel).filter(Boolean));
  const statsMap = editedStats && typeof editedStats === 'object' ? editedStats : {};
  const byName = new Map();

  if (isolated && hasGit) {
    for (const [rel, f] of curByName.entries()) {
      const prev = base.get(rel);
      const touchedByTool = editedSet.has(rel);
      if (!prev) {
        byName.set(rel, {
          name: rel,
          fullPath: f.fullPath || (folder ? path.join(folder, rel) : rel),
          status: f.status || 'added',
          add: Number(f.add) || 0,
          del: Number(f.del) || 0,
          binary: Boolean(f.binary)
        });
      } else if (f.add !== prev.add || f.del !== prev.del || f.status !== prev.status) {
        byName.set(rel, {
          name: rel,
          fullPath: f.fullPath || (folder ? path.join(folder, rel) : rel),
          status: f.status || 'modified',
          add: Math.max(0, (Number(f.add) || 0) - (Number(prev.add) || 0)),
          del: Math.max(0, (Number(f.del) || 0) - (Number(prev.del) || 0)),
          binary: Boolean(f.binary)
        });
      } else if (touchedByTool) {
        const st = statsMap[rel];
        byName.set(rel, {
          name: rel,
          fullPath: f.fullPath || (folder ? path.join(folder, rel) : rel),
          status: f.status || 'modified',
          add: st ? (Number(st.add) || 0) : (Number(f.add) || 0),
          del: st ? (Number(st.del) || 0) : (Number(f.del) || 0),
          binary: Boolean(f.binary)
        });
      }
    }
  }

  // Paylaşımlı klasörde YALNIZCA bu turun kendi araçlarıyla düzenlediği dosyalar (editedSet) eklenir.
  for (const rel of editedSet) {
    if (byName.has(rel)) continue;
    const f = curByName.get(rel);
    const prev = base.get(rel);
    const st = statsMap[rel];
    const full = f?.fullPath || (folder ? path.join(folder, rel) : rel);

    if (f) {
      let add = 0;
      let del = 0;
      let status = f.status || 'modified';
      if (!prev) {
        add = Number(f.add) || 0;
        del = Number(f.del) || 0;
        status = f.status || 'added';
      } else if (f.add !== prev.add || f.del !== prev.del || f.status !== prev.status) {
        add = Math.max(0, (Number(f.add) || 0) - (Number(prev.add) || 0));
        del = Math.max(0, (Number(f.del) || 0) - (Number(prev.del) || 0));
      } else if (st && (st.add || st.del)) {
        add = Number(st.add) || 0;
        del = Number(st.del) || 0;
      } else {
        add = Number(f.add) || 0;
        del = Number(f.del) || 0;
      }
      // Git farkı 0 çıkarsa ama aracın kendi satır sayısı biliniyorsa onu koru
      if (!add && !del && st && (st.add || st.del)) {
        add = Number(st.add) || 0;
        del = Number(st.del) || 0;
      }
      byName.set(rel, { name: rel, fullPath: full, status, add, del, binary: Boolean(f.binary) });
    } else {
      const hasInline = Boolean(st && (st.add || st.del));
      const addCount = hasInline ? (Number(st.add) || 0) : (!hasGit && folder ? lineCountOfFile(full, fsMod) : 0);
      const delCount = hasInline ? (Number(st.del) || 0) : 0;
      byName.set(rel, {
        name: rel,
        fullPath: full,
        status: 'modified',
        add: addCount,
        del: delCount,
        binary: false,
        noGit: !hasGit && !hasInline
      });
    }
  }

  return [...byName.values()];
}

module.exports = { computeScopedTurnChanges };

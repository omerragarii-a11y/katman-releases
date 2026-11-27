// Sağ Durum paneli için oturum toplam + görev bazlı kod değişimi (eklenen/çıkarılan satır ve dosya detayı) kartı.
// Normal CLI, Bireysel Ajan ve Ekip Modu için ortak bileşen.
import { esc, icon } from './shared.js';

function normalizeTurnFiles(turn = {}) {
  const byName = new Map();
  for (const ch of turn?.sessionChanges || []) {
    const rel = String(ch?.name || '').replace(/\\/g, '/').trim();
    if (!rel) continue;
    const prev = byName.get(rel);
    const add = Number(ch.add) || 0;
    const del = Number(ch.del) || 0;
    if (!prev) {
      byName.set(rel, {
        name: rel,
        add,
        del,
        status: ch.status || 'modified',
        binary: Boolean(ch.binary),
        noGit: Boolean(ch.noGit)
      });
    } else {
      prev.add += add;
      prev.del += del;
      prev.binary = prev.binary || Boolean(ch.binary);
      prev.noGit = prev.noGit && Boolean(ch.noGit);
    }
  }
  for (const rawRel of turn?.edited || []) {
    const rel = String(rawRel || '').replace(/\\/g, '/').trim();
    if (!rel || byName.has(rel)) continue;
    const st = turn?.editedStats?.[rel];
    const add = st ? (Number(st.add) || 0) : 0;
    const del = st ? (Number(st.del) || 0) : 0;
    byName.set(rel, {
      name: rel,
      add,
      del,
      status: 'modified',
      binary: false,
      noGit: !(add || del)
    });
  }
  return [...byName.values()];
}

/**
 * Oturumdaki görev/tur listesinden toplam ve görev bazlı kod değişimi özetini hesaplar.
 * @param {Array<{id?:string, title?:string, sessionChanges?:Array, edited?:Array, editedStats?:Object}>} turns
 */
export function buildSessionCodeStats(turns = []) {
  const list = Array.isArray(turns) ? turns : [];
  const taskItems = [];
  const uniqueFiles = new Set();
  let totalAdd = 0;
  let totalDel = 0;
  let hasLineCounts = false;

  list.forEach((turn, idx) => {
    const files = normalizeTurnFiles(turn);
    if (!files.length) return;
    let add = 0;
    let del = 0;
    let taskHasCounts = false;
    for (const f of files) {
      uniqueFiles.add(f.name);
      if (!f.binary && !f.noGit) {
        add += f.add;
        del += f.del;
        taskHasCounts = true;
        hasLineCounts = true;
      }
    }
    totalAdd += add;
    totalDel += del;
    const rawTitle = String(turn?.title || '').replace(/\s+/g, ' ').trim();
    const title = rawTitle ? (rawTitle.length > 56 ? rawTitle.slice(0, 55).trimEnd() + '…' : rawTitle) : `${idx + 1}. görev`;
    taskItems.push({
      index: idx + 1,
      id: String(turn?.id || `t-${idx + 1}`),
      title,
      files,
      add,
      del,
      hasCounts: taskHasCounts
    });
  });

  return {
    totalAdd,
    totalDel,
    net: totalAdd - totalDel,
    hasLineCounts,
    uniqueFileCount: uniqueFiles.size,
    totalTaskCount: list.length,
    tasks: taskItems
  };
}

/**
 * Sağ Durum paneli için Oturum Kod Değişimi + Görev Bazlı Detay kartı HTML'i üretir.
 */
export function renderSessionCodeStatsCard(turns = [], { label = 'Oturum kod değişimi' } = {}) {
  const stats = buildSessionCodeStats(turns);
  if (!stats.tasks.length) return '';

  const totalChanged = stats.totalAdd + stats.totalDel;
  const addPct = totalChanged > 0 ? Math.round((stats.totalAdd / totalChanged) * 100) : 0;
  const delPct = totalChanged > 0 ? (100 - addPct) : 0;
  const netSign = stats.net > 0 ? '+' : '';

  const headlineHtml = stats.hasLineCounts
    ? `<div class="ni-code-totals">
        <div class="ni-code-nums mono">
          <span class="ni-code-add">+${stats.totalAdd.toLocaleString('tr-TR')}</span>
          <span class="ni-code-del">-${stats.totalDel.toLocaleString('tr-TR')}</span>
        </div>
        <span class="ni-code-net mono">net ${netSign}${stats.net.toLocaleString('tr-TR')} satır</span>
      </div>
      <div class="ni-code-bar" aria-hidden="true">
        ${addPct > 0 ? `<i class="is-add" style="width:${addPct}%"></i>` : ''}
        ${delPct > 0 ? `<i class="is-del" style="width:${delPct}%"></i>` : ''}
      </div>`
    : `<div class="ni-code-totals"><span class="ni-code-net">${stats.uniqueFileCount} dosya düzenlendi</span></div>`;

  const taskRowsHtml = stats.tasks.map((tk, i) => {
    const isLast = i === stats.tasks.length - 1;
    const countHtml = tk.hasCounts
      ? `<span class="ni-ct-stat mono"><i class="is-add">+${tk.add}</i><i class="is-del">-${tk.del}</i></span>`
      : `<span class="ni-ct-stat mono is-muted">${tk.files.length} dosya</span>`;
    const filesHtml = tk.files.map(f => {
      const base = f.name.split('/').at(-1) || f.name;
      const stat = f.binary
        ? '<span class="ni-cf-stat mono is-muted">ikili</span>'
        : f.noGit
          ? '<span class="ni-cf-stat mono is-muted">düzenlendi</span>'
          : `<span class="ni-cf-stat mono"><i class="is-add">+${f.add}</i><i class="is-del">-${f.del}</i></span>`;
      return `<div class="ni-code-file-row">
        <button type="button" class="ni-code-file-btn" data-cd-open="${esc(f.name)}" data-diff-hover="${esc(f.name)}" title="Farkı incele: ${esc(f.name)}">
          <span class="ni-cf-name mono">${esc(base)}</span>
          ${stat}
        </button>
        <button type="button" class="ni-code-file-read" data-cd-read="${esc(f.name)}" title="Belge okuyucuda aç">${icon('book-open')}</button>
      </div>`;
    }).join('');

    return `<details class="ni-code-task" data-code-task="${esc(tk.id)}"${isLast && stats.tasks.length <= 2 ? ' open' : ''}>
      <summary class="ni-code-task-sum">
        <span class="ni-ct-no mono">#${tk.index}</span>
        <span class="ni-ct-title" title="${esc(tk.title)}">${esc(tk.title)}</span>
        ${countHtml}
        <span class="ni-ct-chev">${icon('chevron-down')}</span>
      </summary>
      <div class="ni-code-task-files">${filesHtml}</div>
    </details>`;
  }).join('');

  return `<div class="ni-code-card" aria-label="${esc(label)}">
    <header class="ni-code-head">
      <span class="ni-code-lbl">${icon('file-diff')}<span>${esc(label)}</span></span>
      <span class="ni-code-meta mono">${stats.uniqueFileCount} dosya · ${stats.tasks.length} görev</span>
    </header>
    ${headlineHtml}
    <div class="ni-code-tasks">${taskRowsHtml}</div>
  </div>`;
}

// Zengin Editoryal Belge Okuyucu, Yüzen İçindekiler (TOC) ve Çok Sekmeli Okuyucu Katmanı.
// Dosyalar sayfası, Normal CLI sohbeti, Bireysel Ajan ve Ekip Modu (rapor, plan, oluşan dosya) için ortak bileşen.
import { esc, icon } from './shared.js';
import { detectLanguage, fileBadgeHtml, highlightCode, lineNumbersHtml } from './code-editor.js';

const MD_EXT_RE = /\.(md|mdx|markdown)$/i;
const DOC_TEXT_EXT_RE = /\.(md|mdx|markdown|txt)$/i;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const TASK_ITEM_RE = /^(\s*)[-•*]\s+\[([ xX~✓✔-])\]\s+(.+)$/;
const BOLD_HEADING_RE = /^\*\*([^*\n]{2,90}?)(:)?\*\*(\s*[:：])?\s*(.*)$/;

export function isMarkdownFile(rel = '') {
  return MD_EXT_RE.test(String(rel || '').trim());
}

export function isDocumentFile(rel = '') {
  return DOC_TEXT_EXT_RE.test(String(rel || '').trim());
}

function slugifyHeading(text, used) {
  const base = String(text || '')
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48) || 'bolum';
  let id = 'doc-sec-' + base;
  let n = 2;
  while (used.has(id)) {
    id = 'doc-sec-' + base + '-' + n++;
  }
  used.add(id);
  return id;
}

function stripInlineMd(str) {
  return String(str || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .trim();
}

function inlineMd(str) {
  const tokens = [];
  const raw = String(str ?? '').replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = tokens.push(`<code class="doc-inline-code">${esc(code)}</code>`) - 1;
    return `\u0000DCODE${idx}\u0000`;
  });
  let out = esc(raw)
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => `<a class="doc-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?:;])/g, '$1<em>$2</em>');
  return out.replace(/\u0000DCODE(\d+)\u0000/g, (_, i) => tokens[Number(i)] || '');
}

function splitTableCells(line) {
  let s = String(line || '').trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

function tableAlignments(sepLine) {
  return splitTableCells(sepLine).map(c => {
    const t = c.trim();
    if (t.startsWith(':') && t.endsWith(':')) return 'center';
    if (t.endsWith(':')) return 'right';
    return 'left';
  });
}

function renderProseSegment(block, state) {
  const lines = String(block || '').replace(/\r\n/g, '\n').split('\n');
  let out = '';
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue }

    // Başlık (# .. ####)
    const h = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const rawTitle = h[2].trim();
      const plainTitle = stripInlineMd(rawTitle);
      const id = slugifyHeading(plainTitle, state.usedIds);
      state.headings.push({ id, level, text: plainTitle });
      out += `<h${level} class="doc-h doc-h${level}" id="${esc(id)}" data-doc-heading="${esc(id)}">${inlineMd(rawTitle)}</h${level}>`;
      i++;
      continue;
    }

    // GFM Tablo
    if (trimmed.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1].trim())) {
      const headers = splitTableCells(trimmed);
      const aligns = tableAlignments(lines[i + 1].trim());
      i += 2;
      const rows = [];
      while (i < lines.length) {
        const rl = lines[i].trim();
        if (!rl || !rl.includes('|') || TABLE_SEP_RE.test(rl)) break;
        rows.push(splitTableCells(rl));
        i++;
      }
      const colCount = Math.max(headers.length, ...rows.map(r => r.length));
      const thHtml = Array.from({ length: colCount }, (_, c) => `<th style="text-align:${aligns[c] || 'left'}">${inlineMd(headers[c] || '')}</th>`).join('');
      const tbHtml = rows.map(r => `<tr>${Array.from({ length: colCount }, (_, c) => `<td style="text-align:${aligns[c] || 'left'}">${inlineMd(r[c] || '')}</td>`).join('')}</tr>`).join('');
      const tblIdx = state.tableCount++;
      out += `<div class="doc-table-card" data-doc-table="${tblIdx}"><button type="button" class="doc-table-expand" data-doc-table-expand="${tblIdx}" title="Tabloyu tam genişlikte incele" aria-label="Tabloyu büyüt">${icon('maximize-2')}</button><div class="doc-table-scroll"><table class="doc-table"><thead><tr>${thHtml}</tr></thead>${tbHtml ? `<tbody>${tbHtml}</tbody>` : ''}</table></div></div>`;
      continue;
    }

    // Yatay ayırıcı
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out += '<hr class="doc-hr">';
      i++;
      continue;
    }

    // Alıntı bloğu
    if (/^>\s?/.test(trimmed)) {
      const qLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out += `<blockquote class="doc-quote">${qLines.map(ql => ql ? `<p>${inlineMd(ql)}</p>` : '').join('')}</blockquote>`;
      continue;
    }

    // Görev listesi
    if (TASK_ITEM_RE.test(line)) {
      let items = '';
      while (i < lines.length) {
        const m = TASK_ITEM_RE.exec(lines[i]);
        if (!m) break;
        const isSub = m[1].length >= 2;
        const done = /[xX✓✔]/.test(m[2]);
        const active = /[~-]/.test(m[2]);
        const cls = done ? 'is-done' : active ? 'is-active' : 'is-pending';
        const glyph = done ? icon('check') : active ? '<i class="doc-check-dot"></i>' : '';
        items += `<li class="doc-task ${cls}${isSub ? ' is-sub' : ''}"><span class="doc-check" aria-hidden="true">${glyph}</span><div>${inlineMd(m[3])}</div></li>`;
        i++;
      }
      out += `<ul class="doc-checklist">${items}</ul>`;
      continue;
    }

    // Sırasız liste
    if (/^\s*[-•*]\s+/.test(line)) {
      let items = '';
      while (i < lines.length && /^\s*[-•*]\s+/.test(lines[i]) && !TASK_ITEM_RE.test(lines[i])) {
        const lm = /^(\s*)[-•*]\s+(.+)$/.exec(lines[i]);
        const isSub = lm[1].length >= 2;
        items += `<li class="${isSub ? 'is-sub' : ''}">${inlineMd(lm[2])}</li>`;
        i++;
      }
      out += `<ul class="doc-ul">${items}</ul>`;
      continue;
    }

    // Numaralı liste
    if (/^\s*\d+\.\s+/.test(line)) {
      let items = '';
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const nm = /^\s*(\d+)\.\s+(.+)$/.exec(lines[i]);
        items += `<li value="${esc(nm[1])}">${inlineMd(nm[2])}</li>`;
        i++;
      }
      out += `<ol class="doc-ol">${items}</ol>`;
      continue;
    }

    // Raporlarda / yanıtlarda kalın satır başı alt başlığı (**Ne oluyordu:** ... veya **Düzeltmeler:**)
    if (state.detectBoldSections) {
      const bm = BOLD_HEADING_RE.exec(trimmed);
      if (bm) {
        const rawLabel = bm[1].trim();
        const colon = bm[2] || bm[3] ? ':' : '';
        const rest = (bm[4] || '').trim();
        const plainTitle = stripInlineMd(rawLabel);
        if (!rest && plainTitle.length >= 3) {
          const id = slugifyHeading(plainTitle, state.usedIds);
          state.softHeadings.push({ id, level: 2, text: plainTitle });
          out += `<h3 class="doc-h doc-h3 doc-soft-h" id="${esc(id)}" data-doc-heading="${esc(id)}">${inlineMd(rawLabel + colon)}</h3>`;
          i++;
          continue;
        }
        if (rest && colon && plainTitle.length <= 42) {
          const id = slugifyHeading(plainTitle, state.usedIds);
          state.softHeadings.push({ id, level: 3, text: plainTitle });
          out += `<p class="doc-p doc-lead-p" id="${esc(id)}" data-doc-heading="${esc(id)}"><strong>${inlineMd(rawLabel + ':')}</strong> ${inlineMd(rest)}</p>`;
          i++;
          continue;
        }
      }
    }

    // Düz paragraf (ardışık düz satırları birleştir)
    const pLines = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nt = next.trim();
      if (!nt || /^#{1,4}\s/.test(nt) || /^>\s?/.test(nt) || /^(?:---+|\*\*\*+|___+)$/.test(nt)
        || /^\s*[-•*]\s+/.test(next) || /^\s*\d+\.\s+/.test(next)
        || (nt.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1].trim()))
        || (state.detectBoldSections && BOLD_HEADING_RE.test(nt))) {
        break;
      }
      pLines.push(nt);
      i++;
    }
    out += `<p class="doc-p">${pLines.map(inlineMd).join('<br>')}</p>`;
  }

  return out;
}

/**
 * Markdown / rapor metnini editoryal HTML + TOC başlık listesine dönüştürür.
 * @param {string} text
 * @param {{ detectBoldSections?: boolean }} [opts]
 * @returns {{ html: string, headings: Array<{id:string, level:number, text:string}> }}
 */
export function renderEditorialMarkdown(text, opts = {}) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  const state = {
    headings: [],
    softHeadings: [],
    usedIds: new Set(),
    tableCount: 0,
    detectBoldSections: Boolean(opts.detectBoldSections)
  };
  const parts = src.split(/```([^\n`]*)\n?([\s\S]*?)```/g);
  let html = '';
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 0) {
      if (parts[i]) html += renderProseSegment(parts[i], state);
    } else if (i % 3 === 1) {
      const rawTag = (parts[i] || '').trim();
      const first = rawTag.split(/\s+/)[0] || '';
      const langObj = first ? detectLanguage(first.includes('.') ? first : 'x.' + first) : { id: 'plain', label: 'Kod' };
      const code = String(parts[i + 1] || '').replace(/\n$/, '');
      const highlighted = highlightCode(code, langObj.id);
      const label = first || langObj.label || 'kod';
      html += `<div class="doc-code-card"><div class="doc-code-head"><span class="doc-code-lang">${esc(label)}</span><button type="button" class="doc-code-copy" data-doc-copy-code>${icon('copy')}<span>Kopyala</span></button></div><pre class="doc-code-pre"><code>${highlighted}</code></pre></div>`;
      i++;
    }
  }
  const headings = state.headings.length >= 2
    ? state.headings
    : state.headings.length === 1 && state.softHeadings.length
      ? [...state.headings, ...state.softHeadings]
      : state.softHeadings.length >= 2
        ? state.softHeadings
        : state.headings;
  return { html, headings };
}

/**
 * Kod dosyalarından (JS/TS/Py/CSS/HTML) sembol / bölüm TOC listesi çıkarır.
 */
export function extractCodeOutline(text = '', langId = 'plain') {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const items = [];
  for (let i = 0; i < lines.length && items.length < 48; i++) {
    const line = lines[i];
    let match = null;
    let level = 2;
    if (langId === 'js') {
      match = /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|class\s+([A-Za-z_$][\w$]*)|(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/.exec(line);
      if (match) {
        const name = match[1] || match[2] || match[3];
        level = match[2] ? 1 : 2;
        items.push({ id: `code-line-${i + 1}`, line: i + 1, level, text: name });
      }
    } else if (langId === 'py') {
      match = /^(\s*)(?:async\s+)?(def|class)\s+([A-Za-z_][\w]*)/.exec(line);
      if (match) {
        level = match[2] === 'class' ? 1 : (match[1].length >= 2 ? 3 : 2);
        items.push({ id: `code-line-${i + 1}`, line: i + 1, level, text: match[3] });
      }
    } else if (langId === 'css') {
      match = /^\/\*\s*(?:=+\s*)?([^*\/]{4,60}?)\s*(?:=+)?\s*\*\/$/.exec(line.trim());
      if (match && !/^[-=]+$/.test(match[1])) {
        items.push({ id: `code-line-${i + 1}`, line: i + 1, level: 2, text: match[1].trim() });
      }
    }
  }
  return items;
}

/**
 * Ekip modu plan kararını editoryal Markdown belgesine dönüştürür.
 */
export function buildPlanMarkdown(decision, state = {}) {
  if (!decision) return '';
  const agents = state.agents || [];
  const teams = state.teams || [];
  const author = agents.find(a => a.id === decision.agent);
  const team = teams.find(t => t.lead === decision.agent || (t.members || []).includes(decision.agent));
  const jobs = Array.isArray(decision.jobs) ? decision.jobs : [];
  const stepRef = ref => {
    const idx = jobs.findIndex(j => j.id === ref);
    return idx < 0 ? ref : `Adım #${idx + 1}`;
  };
  const memberLabel = agentId => {
    const m = agents.find(a => a.id === agentId);
    if (!m) return agentId || 'Üye';
    return m.role ? `${m.role} · ${m.name}` : m.name;
  };

  const lines = [
    `# ${decision.title || 'Ekip Çalışma Planı'}`,
    '',
    `> **Hazırlayan:** ${author ? memberLabel(author.id) : 'Takım Lideri'}${team ? ` · **Ekip:** ${team.name}` : ''} · **Toplam Adım:** ${jobs.length} · **Durum:** ${decision.status || 'Onay bekliyor'}`,
    ''
  ];

  if (decision.detail || decision.summary) {
    lines.push('## Plan Özeti', '', String(decision.detail || decision.summary).trim(), '');
  }

  lines.push('## Uygulama Adımları', '');
  lines.push('| # | Sorumlu | Bağımlılık | Görev Özeti |');
  lines.push('| --- | --- | --- | --- |');
  jobs.forEach((j, idx) => {
    const deps = (j.after || []).length ? j.after.map(stepRef).join(', ') : 'Bağımsız';
    const shortTask = String(j.task || '').replace(/\s+/g, ' ').trim();
    const clip = shortTask.length > 90 ? shortTask.slice(0, 87) + '…' : shortTask;
    lines.push(`| ${idx + 1} | ${memberLabel(j.agent).replace(/\|/g, '\\|')} | ${deps.replace(/\|/g, '\\|')} | ${clip.replace(/\|/g, '\\|')} |`);
  });
  lines.push('');

  jobs.forEach((j, idx) => {
    const deps = (j.after || []).length ? j.after.map(stepRef).join(', ') : 'Başlangıç adımı (bağımlılık yok)';
    lines.push(`### ${idx + 1}. ${memberLabel(j.agent)}`);
    lines.push('');
    lines.push(`- **Bağımlılık:** ${deps}`);
    if (j.files?.length) lines.push(`- **Hedef Dosyalar:** ${j.files.map(f => '`' + f + '`').join(', ')}`);
    lines.push('');
    lines.push(String(j.task || '').trim());
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * Sol kenar yüzen İçindekiler (TOC) menüsü HTML'i.
 * Varsayılan durumda ince yatay çizgiler hâlinde durur; üzerine gelince tüm başlık ağacı açılır.
 */
export function docTocHtml(headings = []) {
  if (!Array.isArray(headings) || headings.length < 2) return '';
  const minLevel = Math.min(...headings.map(h => h.level || 1));
  const rows = headings.map((h, idx) => {
    const depth = Math.max(0, Math.min(3, (h.level || 1) - minLevel));
    const lineAttr = h.line ? ` data-doc-toc-line="${h.line}"` : '';
    return `<button type="button" class="doc-toc-item is-depth-${depth}${idx === 0 ? ' is-active' : ''}" data-doc-toc-target="${esc(h.id)}"${lineAttr} title="${esc(h.text)}"><span class="doc-toc-tick" aria-hidden="true"></span><span class="doc-toc-text">${esc(h.text)}</span></button>`;
  }).join('');
  return `<aside class="doc-toc" data-doc-toc aria-label="Belge içindekiler"><div class="doc-toc-head"><span class="doc-toc-title">${icon('align-left')}<span>İçindekiler</span></span><button type="button" class="doc-toc-pin" data-doc-toc-pin title="İçindekiler menüsünü sabitle" aria-pressed="false">${icon('pin')}</button></div><div class="doc-toc-list">${rows}</div></aside>`;
}

/**
 * Dosya / Rapor / Plan için gömülü veya katman içi okuma yüzeyi üretir.
 */
export function renderDocSurfaceHtml({
  title = '',
  subtitle = '',
  rel = '',
  text = '',
  kind = 'markdown', // 'markdown' | 'report' | 'plan' | 'code'
  rawMode = false,
  metaBadges = [],
  editedFiles = []
} = {}) {
  const isCode = kind === 'code' || rawMode;
  let bodyHtml = '';
  let headings = [];

  if (isCode) {
    const lang = detectLanguage(rel || (kind === 'markdown' ? 'belge.md' : 'dosya.txt'));
    const highlighted = highlightCode(text, lang.id);
    headings = extractCodeOutline(text, lang.id);
    bodyHtml = `<div class="doc-raw-wrap"><div class="vsc-viewer-grid is-doc-raw"><div class="vsc-gutter" aria-hidden="true">${lineNumbersHtml(text)}</div><pre class="vsc-code-view"><code>${highlighted}</code></pre></div></div>`;
  } else {
    const rendered = renderEditorialMarkdown(text, { detectBoldSections: kind === 'report' });
    headings = rendered.headings;
    const hasTopH1 = /^\s*#\s+/m.test(String(text || ''));
    const headerBlock = title && !hasTopH1
      ? `<header class="doc-article-head">
          ${subtitle ? `<div class="doc-article-kicker">${esc(subtitle)}</div>` : ''}
          <h1 class="doc-h doc-h1">${esc(title)}</h1>
          ${metaBadges.length ? `<div class="doc-article-badges">${metaBadges.map(b => `<span class="doc-meta-badge">${esc(b)}</span>`).join('')}</div>` : ''}
        </header>`
      : (metaBadges.length
        ? `<div class="doc-article-badges is-top-only">${metaBadges.map(b => `<span class="doc-meta-badge">${esc(b)}</span>`).join('')}</div>`
        : '');

    const filesSection = editedFiles.length
      ? `<section class="doc-files-foot" aria-label="İlgili dosyalar"><h4>${icon('file-text')}İlgili Dosyalar (${editedFiles.length})</h4><div class="doc-files-chips">${editedFiles.map(f => {
        const norm = String(f || '').replace(/\\/g, '/');
        const base = norm.split('/').at(-1) || norm;
        return `<button type="button" class="doc-file-chip" data-doc-open-file="${esc(norm)}" title="${esc(norm)}">${fileBadgeHtml(base)}<span>${esc(norm)}</span></button>`;
      }).join('')}</div></section>`
      : '';

    bodyHtml = `<article class="doc-article">${headerBlock}<div class="doc-prose">${rendered.html}</div>${filesSection}</article>`;
  }

  const tocHtml = docTocHtml(headings);
  return `<div class="doc-surface${tocHtml ? ' has-toc' : ''}${isCode ? ' is-raw-mode' : ''}" data-doc-surface>
    ${tocHtml}
    <div class="doc-scroll" data-doc-scroll>${bodyHtml}</div>
  </div>`;
}

/**
 * Belge okuma yüzeyindeki TOC kaydırma, aktif bölüm takibi, kod kopyalama ve tablo büyütme etkileşimlerini bağlar.
 * @param {HTMLElement|null} rootEl
 * @param {{ toast?: (m:string)=>void, onOpenFile?: (rel:string)=>void }} [opts]
 * @returns {() => void}
 */
export function bindDocSurface(rootEl, opts = {}) {
  if (!rootEl) return () => {};
  const scrollEl = rootEl.querySelector('[data-doc-scroll]');
  const tocEl = rootEl.querySelector('[data-doc-toc]');
  const tocItems = tocEl ? [...tocEl.querySelectorAll('[data-doc-toc-target]')] : [];

  const setActiveToc = (id) => {
    for (const item of tocItems) {
      item.classList.toggle('is-active', item.dataset.docTocTarget === id);
    }
  };

  let scrollRaf = 0;
  const syncActiveOnScroll = () => {
    scrollRaf = 0;
    if (!scrollEl || !tocItems.length) return;
    const headingEls = [...scrollEl.querySelectorAll('[data-doc-heading]')];
    if (!headingEls.length) return;
    const scrollRect = scrollEl.getBoundingClientRect();
    let current = headingEls[0].dataset.docHeading;
    for (const el of headingEls) {
      if (el.getBoundingClientRect().top - scrollRect.top <= 110) {
        current = el.dataset.docHeading;
      } else {
        break;
      }
    }
    setActiveToc(current);
  };

  const onScroll = () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(syncActiveOnScroll);
  };

  const openTableLightbox = (tableCard) => {
    const tbl = tableCard?.querySelector('table');
    if (!tbl) return;
    document.getElementById('docTableLightbox')?.remove();
    const box = document.createElement('div');
    box.id = 'docTableLightbox';
    box.className = 'doc-table-lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Genişletilmiş tablo');
    box.innerHTML = `<div class="doc-tbl-lb-panel"><header><span>${icon('table-2')}<strong>Tablo Görünümü</strong></span><button type="button" class="icon-btn" data-lb-close aria-label="Kapat">${icon('x')}</button></header><div class="doc-tbl-lb-body">${tbl.outerHTML}</div></div>`;
    const closeLb = () => {
      box.remove();
      document.removeEventListener('keydown', onEsc);
    };
    const onEsc = (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); closeLb(); }
    };
    box.addEventListener('click', (ev) => {
      if (ev.target === box || ev.target.closest('[data-lb-close]')) closeLb();
    });
    document.addEventListener('keydown', onEsc, true);
    document.body.appendChild(box);
  };

  const onClick = (e) => {
    const pinBtn = e.target.closest('[data-doc-toc-pin]');
    if (pinBtn && tocEl) {
      const pinned = !tocEl.classList.contains('is-pinned');
      tocEl.classList.toggle('is-pinned', pinned);
      rootEl.classList.toggle('is-toc-pinned', pinned);
      pinBtn.setAttribute('aria-pressed', String(pinned));
      return;
    }

    const tocBtn = e.target.closest('[data-doc-toc-target]');
    if (tocBtn && scrollEl) {
      const targetId = tocBtn.dataset.docTocTarget;
      const lineNo = Number(tocBtn.dataset.docTocLine || 0);
      setActiveToc(targetId);
      if (lineNo > 0) {
        const pre = scrollEl.querySelector('.vsc-code-view');
        if (pre) {
          const lineH = parseFloat(getComputedStyle(pre).lineHeight) || 20;
          scrollEl.scrollTo({ top: Math.max(0, (lineNo - 3) * lineH), behavior: 'smooth' });
        }
        return;
      }
      const targetEl = scrollEl.querySelector(`[data-doc-heading="${CSS.escape(targetId)}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        targetEl.classList.remove('is-sec-flash');
        void targetEl.offsetWidth;
        targetEl.classList.add('is-sec-flash');
        setTimeout(() => targetEl.classList.remove('is-sec-flash'), 1200);
      }
      return;
    }

    const copyBtn = e.target.closest('[data-doc-copy-code]');
    if (copyBtn) {
      const code = copyBtn.closest('.doc-code-card')?.querySelector('pre code')?.textContent || '';
      navigator.clipboard?.writeText(code).then(() => {
        const span = copyBtn.querySelector('span');
        if (span) {
          const prev = span.textContent;
          span.textContent = 'Kopyalandı';
          setTimeout(() => { if (span.isConnected) span.textContent = prev }, 1400);
        }
        opts.toast?.('Kod kopyalandı.');
      }).catch(() => {});
      return;
    }

    const expandBtn = e.target.closest('[data-doc-table-expand]');
    if (expandBtn) {
      openTableLightbox(expandBtn.closest('.doc-table-card'));
      return;
    }

    const openFileBtn = e.target.closest('[data-doc-open-file]');
    if (openFileBtn && opts.onOpenFile) {
      opts.onOpenFile(openFileBtn.dataset.docOpenFile);
    }
  };

  if (scrollEl) scrollEl.addEventListener('scroll', onScroll, { passive: true });
  rootEl.addEventListener('click', onClick);

  return () => {
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    if (scrollEl) scrollEl.removeEventListener('scroll', onScroll);
    rootEl.removeEventListener('click', onClick);
  };
}

/**
 * Çok sekmeli, tam ekran büyütülebilen global Belge Okuyucu katmanı.
 */
export function createDocReaderOverlay({ api, toast, errorMsg, onOpenInFiles, onFooterAction } = {}) {
  let overlayEl = null;
  let tabs = [];
  let activeId = '';
  let fullscreen = false;
  let stopSurface = null;

  const ensureDom = () => {
    if (overlayEl && overlayEl.isConnected) return overlayEl;
    overlayEl = document.createElement('div');
    overlayEl.id = 'docReaderOverlay';
    overlayEl.className = 'doc-ov-backdrop';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.setAttribute('aria-label', 'Belge okuyucu');
    overlayEl.hidden = true;
    document.body.appendChild(overlayEl);

    overlayEl.addEventListener('click', (e) => {
      if (e.target === overlayEl) { close(); return }
      const tabClose = e.target.closest('[data-ov-tab-close]');
      if (tabClose) {
        e.stopPropagation();
        closeTab(tabClose.dataset.ovTabClose);
        return;
      }
      const tabSel = e.target.closest('[data-ov-tab]');
      if (tabSel) {
        activeId = tabSel.dataset.ovTab;
        renderOverlay();
        return;
      }
      const actBtn = e.target.closest('[data-ov-act]');
      if (actBtn) {
        handleAction(actBtn.dataset.ovAct);
        return;
      }
      const footBtn = e.target.closest('[data-ov-foot-action]');
      if (footBtn && onFooterAction) {
        const res = onFooterAction(footBtn.dataset.ovFootAction, {
          id: footBtn.dataset.id || '',
          kind: footBtn.dataset.kind || '',
          tab: getActive()
        });
        if (footBtn.dataset.ovCloseAfter === '1') close();
        return res;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (!overlayEl || overlayEl.hidden) return;
      if (document.getElementById('docTableLightbox')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    return overlayEl;
  };

  const getActive = () => tabs.find(t => t.id === activeId) || tabs[0] || null;

  const handleAction = async (act) => {
    const cur = getActive();
    if (!cur) return;
    if (act === 'close') { close(); return }
    if (act === 'fullscreen') { fullscreen = !fullscreen; renderOverlay(); return }
    if (act === 'toggleRaw') { cur.rawMode = !cur.rawMode; renderOverlay(); return }
    if (act === 'copy') {
      try {
        await navigator.clipboard.writeText(cur.text || '');
        toast?.('İçerik panoya kopyalandı.');
      } catch { toast?.('Kopyalanamadı.') }
      return;
    }
    if (act === 'openInFiles' && cur.rel && onOpenInFiles) {
      close();
      onOpenInFiles(cur.rel);
    }
  };

  const closeTab = (id) => {
    const idx = tabs.findIndex(t => t.id === id);
    if (idx < 0) return;
    tabs.splice(idx, 1);
    if (!tabs.length) { close(); return }
    if (activeId === id) {
      activeId = tabs[Math.max(0, idx - 1)].id;
    }
    renderOverlay();
  };

  const close = () => {
    stopSurface?.();
    stopSurface = null;
    if (overlayEl) overlayEl.hidden = true;
    document.getElementById('docTableLightbox')?.remove();
  };

  const renderOverlay = () => {
    const el = ensureDom();
    const cur = getActive();
    if (!cur) { close(); return }

    const tabBarHtml = tabs.map(t => {
      const on = t.id === cur.id;
      const ico = t.kind === 'plan' ? 'list-checks' : t.kind === 'report' ? 'file-text' : t.kind === 'code' ? 'file-code-2' : 'book-open';
      return `<div class="doc-ov-tab${on ? ' is-active' : ''}" data-ov-tab="${esc(t.id)}" role="tab" aria-selected="${on}" title="${esc(t.crumb || t.title)}"><span class="doc-ov-tab-ico">${icon(ico)}</span><span class="doc-ov-tab-name">${esc(t.tabLabel || t.title)}</span><button type="button" class="doc-ov-tab-x" data-ov-tab-close="${esc(t.id)}" aria-label="Sekmeyi kapat">${icon('x')}</button></div>`;
    }).join('');

    const crumbParts = String(cur.crumb || cur.rel || cur.title || '').replace(/\\/g, '/').split('/').filter(Boolean);
    const crumbHtml = crumbParts.length > 1
      ? crumbParts.map((p, i) => `<span class="${i === crumbParts.length - 1 ? 'is-leaf' : 'is-dir'}">${esc(p)}</span>`).join('<span class="doc-ov-sep">\\</span>')
      : `<span class="is-leaf">${esc(cur.crumb || cur.title)}</span>`;

    const canToggleRaw = cur.kind !== 'code' && !cur.image;
    const toolsHtml = [
      canToggleRaw
        ? `<button type="button" class="mini${cur.rawMode ? ' active' : ''}" data-ov-act="toggleRaw" title="${cur.rawMode ? 'Editoryal okuma görünümü' : 'Ham metin / kaynak görünümü'}">${icon(cur.rawMode ? 'book-open' : 'file-code-2')}<span>${cur.rawMode ? 'Okuma' : 'Kaynak'}</span></button>`
        : '',
      cur.rel && onOpenInFiles
        ? `<button type="button" class="mini" data-ov-act="openInFiles" title="Dosyalar sekmesinde aç ve düzenle">${icon('external-link')}<span>Editörde aç</span></button>`
        : '',
      !cur.image
        ? `<button type="button" class="mini" data-ov-act="copy" title="Tüm içeriği kopyala">${icon('copy')}<span>Kopyala</span></button>`
        : '',
      `<button type="button" class="icon-btn" data-ov-act="fullscreen" title="${fullscreen ? 'Normal boyut' : 'Tam ekran'}" aria-label="${fullscreen ? 'Normal boyut' : 'Tam ekran'}">${icon(fullscreen ? 'minimize-2' : 'maximize-2')}</button>`,
      `<button type="button" class="icon-btn" data-ov-act="close" title="Kapat (Esc)" aria-label="Kapat">${icon('x')}</button>`
    ].filter(Boolean).join('');

    const bodyHtml = cur.loading
      ? `<div class="doc-ov-loading">${icon('book-open')}<span>Belge yükleniyor…</span></div>`
      : cur.image
        ? `<div class="vsc-image-wrap"><img class="preview-img" alt="${esc(cur.title)}" src="${cur.image}"></div>`
        : renderDocSurfaceHtml({
          title: cur.title,
          subtitle: cur.subtitle,
          rel: cur.rel,
          text: cur.text,
          kind: cur.kind,
          rawMode: cur.rawMode,
          metaBadges: cur.metaBadges || [],
          editedFiles: cur.editedFiles || []
        });

    const footerHtml = cur.footerActions?.length
      ? `<footer class="doc-ov-foot">${cur.footerNote ? `<span class="doc-ov-foot-note">${esc(cur.footerNote)}</span>` : ''}<div class="doc-ov-foot-acts">${cur.footerActions.map(a => `<button type="button" class="${esc(a.cls || 'mini')}" data-ov-foot-action="${esc(a.action)}" data-id="${esc(a.id || '')}" data-kind="${esc(a.kind || '')}" data-ov-close-after="${a.closeAfter ? '1' : '0'}">${a.ico ? icon(a.ico) : ''}<span>${esc(a.label)}</span></button>`).join('')}</div></footer>`
      : '';

    el.innerHTML = `<div class="doc-ov-window${fullscreen ? ' is-fullscreen' : ''}">
      <div class="doc-ov-topbar">
        <div class="doc-ov-tabs" role="tablist">${tabBarHtml}</div>
        <div class="doc-ov-tools">${toolsHtml}</div>
      </div>
      <div class="doc-ov-crumbbar">
        <div class="doc-ov-crumb">${cur.rel ? fileBadgeHtml(cur.rel) : ''}${crumbHtml}</div>
        ${cur.subtitle ? `<span class="doc-ov-sub">${esc(cur.subtitle)}</span>` : ''}
      </div>
      <div class="doc-ov-body" id="docOvBody">${bodyHtml}</div>
      ${footerHtml}
    </div>`;

    el.hidden = false;
    stopSurface?.();
    const surfaceEl = el.querySelector('[data-doc-surface]');
    stopSurface = surfaceEl
      ? bindDocSurface(surfaceEl, { toast, onOpenFile: (rel) => void openFile(rel) })
      : null;
  };

  const open = (doc) => {
    if (!doc) return;
    const id = doc.id || `${doc.kind || 'doc'}:${doc.rel || doc.title || Date.now()}`;
    const existing = tabs.find(t => t.id === id);
    if (existing) {
      Object.assign(existing, doc, { id });
      activeId = id;
    } else {
      tabs.push({ rawMode: false, ...doc, id });
      if (tabs.length > 8) tabs.shift();
      activeId = id;
    }
    renderOverlay();
  };

  const openFile = async (rel) => {
    const normRel = String(rel || '').replace(/\\/g, '/').trim();
    if (!normRel || !api) return;
    const base = normRel.split('/').at(-1) || normRel;
    const id = 'file:' + normRel;
    open({
      id,
      rel: normRel,
      tabLabel: base,
      title: base,
      crumb: normRel,
      subtitle: 'Proje dosyası',
      kind: isMarkdownFile(normRel) ? 'markdown' : 'code',
      loading: true,
      text: ''
    });
    try {
      const res = await api('file', { rel: normRel });
      const target = tabs.find(t => t.id === id);
      if (!target) return;
      target.loading = false;
      target.image = res?.image || '';
      target.text = res?.text ?? '';
      target.kind = res?.image ? 'image' : (isMarkdownFile(normRel) ? 'markdown' : 'code');
      if (activeId === id && overlayEl && !overlayEl.hidden) renderOverlay();
    } catch (err) {
      closeTab(id);
      toast?.(errorMsg ? errorMsg(err) : String(err?.message || err));
    }
  };

  return {
    open,
    openFile,
    close,
    isOpen: () => Boolean(overlayEl && !overlayEl.hidden)
  };
}

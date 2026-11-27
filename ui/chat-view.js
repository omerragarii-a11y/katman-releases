import { commandPopHtml } from './commands.js';
import { avatar, livingAvatar, btn, describe, esc, icon, idAttr, mark, stamp, registry, memberDisplay, teamOf } from './shared.js';
import { identity } from './chat-settings.js';
import { filterBar } from './member-filter.js';
import { stepCards, liveTimelineHtml, summaryLiveHtml, collectSteps, STEP_META } from './step-cards.js';
import { statusHtml } from './live-status.js';
import { renderTaskStepsPill, deriveAutoTodos, todoDockHtml, resolveAgentTodoDock } from './todos.js';
import { renderTurnQuotaPill } from './quota-report.js';
import { queueList, sendButton } from './queue.js';
import { issueBox } from './resume.js';
import { activityView, messageContext, messageImages, roster, trace, viewToggle } from './composer.js';
import { computeContextSnapshot, contextInspectorHtml, inspectorTabBar, warmthAlertHtml } from './context-inspector.js';
import { countDisabledTools } from './chat-tools-modal.js';
import { agentChatTurns, turnRailHtml } from './turn-rail.js';
import { chatSideDockHtml } from './chat-side-dock.js';
import { fileLink, projectRel } from './file-link.js';
import { overBudget, totals, teamBudget, teamBudgetLabel } from './sessions.js';
import { mentionTarget } from './mention.js';
import { verifyBadge } from './verify.js';
import { buildInterleavedSegments, renderInterleavedTimelineHtml, renderRichStepRows } from './interleaved-stream.js';
import { heartbeatBadgeHtml, summarizeHeartbeats } from './heartbeat-display.js';
import { richResultStripHtml, interactionCardsHtml } from './interaction-cards.js';
import { reportCapRailHtml } from './report-cap-rail.js';

const LIVE_DIFF_FILES = 8;
export function liveDiff(s, active, scopedItems = null) {
  if (!active) return '';
  let d = null;
  if (Array.isArray(scopedItems)) {
    if (!scopedItems.length) return '';
    d = {
      count: scopedItems.length,
      add: scopedItems.reduce((n, f) => n + (Number(f.add) || 0), 0),
      del: scopedItems.reduce((n, f) => n + (Number(f.del) || 0), 0),
      time: s?.liveDiff?.time || Date.now(),
      files: scopedItems
    };
  } else {
    d = s?.liveDiff;
  }
  if (!d?.files?.length) return '';
  const counts = (a, r) => `<span class="diff-add">+${a}</span> <span class="diff-del">−${r}</span>`;
  const rows = d.files.slice(0, LIVE_DIFF_FILES).map(f => `<li><code>${esc(f.name)}</code> <small>${f.binary ? 'ikili' : counts(f.add || 0, f.del || 0)}</small></li>`).join('');
  const more = d.count > LIVE_DIFF_FILES ? `<small>+${d.count - LIVE_DIFF_FILES} dosya daha</small>` : '';
  return `<details class="live-diff" open><summary>Canlı değişiklikler · ${d.count} dosya <small>${counts(d.add || 0, d.del || 0)} · ${stamp(d.time)}</small></summary><ul>${rows}</ul>${more}</details>`;
}

function shortMiddlePath(fullPath, maxLen = 58) {
  const p = String(fullPath || '');
  if (p.length <= maxLen) return p;
  return '…' + p.slice(-(maxLen - 1));
}

export function collectSessionChanges(turns = [], projectDir = '') {
  const projRoot = String(projectDir || '').replace(/[\\/]+$/, '');
  const byName = new Map();
  for (const turn of turns || []) {
    for (const ch of turn?.sessionChanges || []) {
      const rel = String(ch?.name || '').replace(/\\/g, '/');
      if (!rel) continue;
      const prev = byName.get(rel);
      if (!prev) {
        byName.set(rel, {
          name: rel,
          fullPath: ch.fullPath || (projRoot ? `${projRoot}\\${rel.replace(/\//g, '\\')}` : rel),
          status: ch.status || 'modified',
          add: Number(ch.add) || 0,
          del: Number(ch.del) || 0,
          binary: Boolean(ch.binary),
          noGit: Boolean(ch.noGit)
        });
      } else {
        prev.add += Number(ch.add) || 0;
        prev.del += Number(ch.del) || 0;
        prev.binary = prev.binary || Boolean(ch.binary);
        prev.noGit = prev.noGit && Boolean(ch.noGit);
        if (ch.status && prev.status !== 'added') prev.status = ch.status;
      }
    }
    for (const rawRel of turn?.edited || []) {
      const rel = String(rawRel || '').replace(/\\/g, '/');
      if (!rel || byName.has(rel)) continue;
      const st = turn?.editedStats?.[rel];
      const hasInline = Boolean(st && (Number(st.add) || Number(st.del)));
      byName.set(rel, {
        name: rel,
        fullPath: projRoot ? `${projRoot}\\${rel.replace(/\//g, '\\')}` : rel,
        status: 'modified',
        add: hasInline ? (Number(st.add) || 0) : 0,
        del: hasInline ? (Number(st.del) || 0) : 0,
        binary: false,
        noGit: !hasInline
      });
    }
  }
  return [...byName.values()];
}

export function changesDockHtml(s, { running = false, items = [], open = true, scopeLabel = '', id = 'live', compact = false } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const projRoot = String(s.project || '').replace(/[\\/]+$/, '');
  let totalAdd = 0, totalDel = 0, hasCounts = false;
  for (const f of items) {
    if (!f.noGit && !f.binary) {
      totalAdd += Number(f.add) || 0;
      totalDel += Number(f.del) || 0;
      hasCounts = true;
    }
  }
  const rowsHtml = items.map(f => {
    const rel = String(f.name || '').replace(/\\/g, '/');
    const base = rel.split('/').at(-1) || rel;
    const full = f.fullPath || (projRoot ? `${projRoot}\\${rel.replace(/\//g, '\\')}` : rel);
    const st = f.status || 'modified';
    const statClass = st === 'added' ? 'is-added' : st === 'deleted' ? 'is-deleted' : 'is-modified';
    const countsHtml = f.noGit
      ? `<span class="cd-stat cd-muted">düzenlendi</span>`
      : f.binary
        ? `<span class="cd-stat cd-muted">ikili</span>`
        : `<span class="cd-stat"><span class="cd-add">+${f.add || 0}</span><span class="cd-del">-${f.del || 0}</span></span>`;
    return `<div class="changes-dock-row ${statClass}" data-cd-file="${esc(rel)}">
      <button type="button" class="cd-row-main" data-cd-open="${esc(rel)}" title="Değişikliği incele: ${esc(full)}">
        <span class="cd-dot ${statClass}" aria-hidden="true"><i></i></span>
        ${countsHtml}
        <strong class="cd-name">${esc(base)}</strong>
        <span class="cd-path mono">${esc(shortMiddlePath(full))}</span>
      </button>
      <div class="cd-row-acts">
        <button type="button" class="cd-row-btn" data-cd-read="${esc(rel)}" title="Belge okuyucuda aç">${icon('book-open')}</button>
        <button type="button" class="cd-row-btn" data-cd-edit="${esc(rel)}" title="Editörde aç">${icon('external-link')}</button>
      </div>
    </div>`;
  }).join('');

  const totalCountsHtml = hasCounts
    ? `<span class="cd-bar-counts"><span class="cd-add">+${totalAdd}</span><span class="cd-del">-${totalDel}</span></span>`
    : '';
  const label = scopeLabel || (running ? 'Aktif görev' : 'Bu görev');

  return `<section class="changes-dock is-in-thread${compact ? ' is-per-task' : ''}${open ? ' is-open' : ''}${running ? ' is-live' : ''}" data-cd-id="${esc(id)}" aria-label="${esc(label)} değişen dosyalar">
    <div class="changes-dock-bar">
      <button type="button" class="cd-bar-toggle" data-cd-toggle aria-expanded="${open}">
        ${icon('file-diff')}
        <strong>${items.length} dosya değişti</strong>
        ${totalCountsHtml}
        ${running ? '<span class="cd-live-pill"><i></i>Canlı</span>' : ''}
        <span class="cd-chev">${icon(open ? 'chevron-down' : 'chevron-right')}</span>
      </button>
      <button type="button" class="cd-review-btn" data-action="openDiffReview" data-id="${esc(id)}" title="Tur bazlı diff incelemesi, dosya yorumları ve DoD">${icon('files')}<span>Tur İncele</span></button>
      <button type="button" class="cd-review-btn" data-cd-toggle title="Değişiklik listesini aç/kapat">${icon('chevron-down')}</button>
    </div>
    <div class="changes-dock-list" ${open ? '' : 'hidden'}>${rowsHtml}</div>
  </section>`;
}

const starters = {
  team: [
    ['list-checks', 'Plan çıkar', 'Görevleri ekibe dağıt ve her adım için kabul ölçütü oluştur', 'Bu iş için bir plan çıkar. Görevleri ekibe dağıt ve her adımın kabul ölçütünü yaz: '],
    ['git-pull-request', 'Değişiklikleri incele', 'Son değişiklikleri ekipçe tara ve bulguları önem sırasıyla özetle', 'Projedeki son değişiklikleri ekipçe inceleyin. Bulguları önem sırasıyla özetleyin.'],
    ['clipboard-check', 'Teslimi doğrula', 'Kontrolleri çalıştırıp sonucu net bir rapor olarak sun', 'Mevcut işi doğrulayın. Yapabildiğiniz kontrolleri çalıştırın ve sonuçları raporlayın.']
  ],
  agent: [
    ['compass', 'Projeyi tanı', 'Klasör yapısını ve temel bileşenleri hızlıca özetle', 'Projenin yapısını ve başlıca bileşenlerini özetle.'],
    ['search', 'Bir konuyu araştır', 'Kod tabanını inceleyip bulguları dayanaklarıyla raporla', 'Şu konuyu incele ve bulgularını dayanaklarıyla özetle: '],
    ['lightbulb', 'Yaklaşım öner', 'Uygulanabilir bir çözüm planı ve risk analizini çıkar', 'Şu iş için uygulanabilir bir yaklaşım öner ve riskleri belirt: ']
  ]
};

const stampClock = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// Leading "@Member" in team messages is shown as a chip; the rest stays escaped text.
const tagged = (text, members) => { const id = mentionTarget(text, members), a = id && members.find(m => m.id === id); if (!a) return esc(text); const lead = text.length - text.trimStart().length, end = lead + 1 + a.name.length; return esc(text.slice(0, lead)) + '<span class="mention-chip">@' + esc(a.name) + '</span>' + esc(text.slice(end)) };

const inlineFmt = str => {
  const tokens = [];
  const raw = String(str ?? '').replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = tokens.push(`<code class="msg-inline-code">${esc(code)}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  let out = esc(raw)
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => `<a class="rpt-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+)~~/g, '<del class="rpt-del">$1</del>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?:;])/g, '$1<em>$2</em>');
  return out.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => tokens[Number(i)] || '');
};

const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const TASK_ITEM_RE = /^(\s*)[-•*]\s+\[([ xX~✓✔-])\]\s+(.+)$/;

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

function renderTaskRow(indent, mark, body) {
  const isSub = indent.length >= 2;
  const done = /[xX✓✔]/.test(mark);
  const active = /[~-]/.test(mark);
  const stateCls = done ? 'is-done' : active ? 'is-active' : 'is-pending';
  const box = done ? icon('check') : active ? '<i class="rpt-check-dot"></i>' : '';
  return `<div class="rpt-task ${stateCls}${isSub ? ' is-sub' : ''}"><span class="rpt-check" aria-hidden="true">${box}</span><div class="rpt-task-text">${inlineFmt(body)}</div></div>`;
}

function formatRichProse(block) {
  const lines = String(block || '').replace(/\r\n/g, '\n').split('\n');
  let out = '';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { out += '<div class="rpt-gap"></div>'; i++; continue }

    // GFM Markdown Tablo (| Başlık | ... | + |---|---|)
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
      const thHtml = Array.from({ length: colCount }, (_, c) => {
        const al = aligns[c] || 'left';
        return `<th style="text-align:${al}">${inlineFmt(headers[c] || '')}</th>`;
      }).join('');
      const tbHtml = rows.map(r => `<tr>${Array.from({ length: colCount }, (_, c) => {
        const al = aligns[c] || 'left';
        return `<td style="text-align:${al}">${inlineFmt(r[c] || '')}</td>`;
      }).join('')}</tr>`).join('');
      out += `<div class="rpt-table-wrap"><table class="rpt-table"><thead><tr>${thHtml}</tr></thead>${tbHtml ? `<tbody>${tbHtml}</tbody>` : ''}</table></div>`;
      continue;
    }

    // Görev listesi (- [x] / - [~] / - [ ])
    if (TASK_ITEM_RE.test(line)) {
      let itemsHtml = '';
      while (i < lines.length) {
        const m = TASK_ITEM_RE.exec(lines[i]);
        if (!m) break;
        itemsHtml += renderTaskRow(m[1], m[2], m[3]);
        i++;
      }
      out += `<div class="rpt-checklist">${itemsHtml}</div>`;
      continue;
    }

    // Yatay ayırıcı (--- / *** / ___)
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out += '<hr class="rpt-hr">';
      i++;
      continue;
    }

    // Alıntı bloğu (> ...)
    if (/^>\s?/.test(trimmed)) {
      const qLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out += `<blockquote class="rpt-quote">${qLines.map(ql => ql ? `<p class="rpt-p">${inlineFmt(ql)}</p>` : '<div class="rpt-gap"></div>').join('')}</blockquote>`;
      continue;
    }

    const sub = /^\s{2,}[-•*]\s+(.+)$/.exec(line);
    if (sub) { out += `<div class="rpt-subbullet"><i class="rpt-ring"></i><div>${inlineFmt(sub[1])}</div></div>`; i++; continue }
    const bul = /^[-•*]\s+(.+)$/.exec(trimmed);
    if (bul) { out += `<div class="rpt-bullet"><i class="rpt-dot"></i><div>${inlineFmt(bul[1])}</div></div>`; i++; continue }
    const num = /^(\d+\.)\s+(.+)$/.exec(trimmed);
    if (num) { out += `<div class="rpt-num"><span class="rpt-no">${esc(num[1])}</span><div>${inlineFmt(num[2])}</div></div>`; i++; continue }
    const h = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (h) {
      const lvl = h[1].length;
      const tag = lvl === 1 ? 'h3' : 'h4';
      out += `<${tag} class="rpt-h rpt-h${lvl}">${inlineFmt(h[2])}</${tag}>`;
      i++;
      continue;
    }
    out += `<p class="rpt-p">${inlineFmt(trimmed)}</p>`;
    i++;
  }
  return out;
}

const SHELL_LANG_RE = /^(sh|bash|zsh|shell|ps1|powershell|pwsh|cmd|bat|terminal|console)$/i;
const SHELL_CMD_RE = /^(cd|npm|npx|pnpm|yarn|bun|node|git|gh|python|python3|py|pip|pip3|uv|cargo|go|dotnet|docker|adb|eas|expo|gradlew|\.\/|\.\\|flutter|mvn|gradle|curl|wget|rm|mkdir|cp|mv|ls|dir|cat|echo|set|export|powershell|pwsh|claude|codex|agy|opencode|choco|winget|brew|apt|ssh|scp|tar|unzip|zip)\b/i;

export function isRunnableCodeBlock(lang, code) {
  const l = String(lang || '').trim().toLowerCase();
  if (SHELL_LANG_RE.test(l)) return true;
  if (l && l !== 'kod' && l !== 'text' && l !== 'txt' && l !== 'plain') return false;
  const lines = String(code || '').split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith('#') && !x.startsWith('//'));
  if (!lines.length || lines.length > 25) return false;
  return SHELL_CMD_RE.test(lines[0]);
}

export function formatRichReport(text) {
  const src = String(text || '');
  if (!src.includes('```')) return formatRichProse(src);
  const parts = src.split(/```([^\n`]*)\n?([\s\S]*?)```/g);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 0) { if (parts[i]) out += formatRichProse(parts[i]) }
    else if (i % 3 === 1) {
      const rawTag = (parts[i] || '').trim();
      const [first = '', second = ''] = rawTag.split(/\s+/);
      const isFile = /[./]/.test(first);
      const lang = isFile ? (first.split('.').pop() || 'kod') : (first || 'kod');
      const code = String(parts[i + 1] || '').replace(/\n$/, '');
      const runnable = !isFile && isRunnableCodeBlock(lang, code);
      const title = isFile ? first : (second || first || (runnable ? 'terminal' : 'kod'));
      const displayLang = runnable && lang === 'kod' ? 'terminal' : lang;
      const runBtnHtml = runnable
        ? `<button type="button" class="code-run-btn" data-run-code data-run-lang="${esc(displayLang)}" title="Bu komutu proje klasöründe çalıştır">${icon('play')}<span>Çalıştır</span></button>`
        : '';
      out += `<div class="code-card${runnable ? ' is-runnable' : ''}"><div class="code-card-head"><span class="code-card-title"><i class="dot"></i><b>${esc(title)}</b><small>${esc(displayLang)}</small></span><div class="code-card-acts">${runBtnHtml}<button type="button" class="code-copy-btn" data-copy-code>${icon('copy')}<span>Kopyala</span></button></div></div><pre><code>${esc(code)}</code></pre></div>`;
      i++;
    }
  }
  return out;
}

export function extractSummary(raw) {
  const clean = String(raw || '').replace(/```[\s\S]*?```/g, '').trim();
  const lines = clean.split('\n').map(l => l.trim()).filter(l => l && !TABLE_SEP_RE.test(l));
  if (!lines.length) return { headline: '', collapsible: false };
  const strip = s => s.replace(/^#{1,4}\s+/, '').replace(/^[-•*]\s+(?:\[[ xX~✓✔-]\]\s+)?/, '').replace(/\*\*/g, '').replace(/`/g, '').trim();
  const nonTaskIdx = lines.findIndex(l => !TASK_ITEM_RE.test(l) && !l.startsWith('|'));
  const startIdx = nonTaskIdx >= 0 ? nonTaskIdx : 0;
  const first = strip(lines[startIdx]);
  const nextLine = lines[startIdx + 1] || '';
  const second = nextLine && !/^[-•*#\d|>]/.test(nextLine) ? strip(nextLine) : '';
  const isLong = lines.length >= 4 || clean.length > 220 || /```/.test(raw) || /^[-•*]\s+/m.test(raw) || TABLE_SEP_RE.test(raw);
  let headline = first;
  if (first.length < 95 && second && !/^LEAD KARARI:/i.test(second)) headline = first + ' ' + second;
  if (headline.length > 210) headline = headline.slice(0, 207) + '…';
  return { headline, collapsible: isLong };
}

function renderMessageTrace(s, m, a, isLead, isDetailed, prevTime = 0) {
  if (!m.task) return '';
  const allEvents = s.feed.filter(e => e.task === m.task);
  const ownEvents = a ? allEvents.filter(e => !e.agent || e.agent === a.id) : allEvents;
  const scoped = ownEvents.length ? ownEvents : allEvents;
  // Ekip revizyonlarında her üye raporu yalnız kendi tur aralığındaki adımları ve ara konuşmaları gösterir.
  const windowed = (prevTime > 0 || m.time)
    ? scoped.filter(e => {
      const t = Number(e.time) || 0;
      return (!prevTime || t > prevTime) && (!m.time || t <= Number(m.time) + 500);
    })
    : scoped;
  const events = windowed.length ? windowed : scoped;
  if (!events.length) return '';
  const team = s.teams.find(t => t.id === m.target);
  const { segments } = buildInterleavedSegments(events, m.task, { finalText: m.text || '', splitByAgent: Boolean(team && !a) });
  if (!segments.length) return '';
  const authorFor = seg => {
    const ag = s.agents.find(x => x.id === seg.agent) || a;
    if (!ag) return { glyph: `<span class="il-say-glyph">${icon('bot')}</span>`, name: isLead ? 'Lead' : 'Ajan', tag: '' };
    const md = memberDisplay(s, ag, team);
    const leadHere = Boolean(team && ag.id === team.lead);
    return {
      glyph: `<span class="il-say-glyph is-avatar">${avatar(ag)}</span>`,
      name: team ? `${md.roleTop} · ${md.nameBottom}` : ag.name,
      tag: leadHere ? 'Lider' : (team ? 'Üye' : 'Ajan')
    };
  };
  const stepAuthorFor = team ? seg => {
    const ag = s.agents.find(x => x.id === seg.agent) || a;
    if (!ag) return null;
    const md = memberDisplay(s, ag, team);
    return { glyph: `<span class="il-step-avatar">${avatar(ag)}</span>`, name: md.roleTop };
  } : null;
  return renderInterleavedTimelineHtml(segments, {
    project: s.project,
    liveDiff: s.liveDiff || null,
    idPrefix: 'tr-' + (m.id || m.task),
    openGroups: isDetailed,
    authorFor,
    stepAuthorFor,
    formatText: formatRichReport
  });
}

const LIVE_KIND_LABEL = {
  'yazıyor': 'Kod düzenliyor',
  'düzenleme': 'Kod düzenliyor',
  'okuyor': 'Dosya okuyor',
  'okuma': 'Dosya okuyor',
  'arama': 'Kodda arıyor',
  'komut': 'Komut çalıştırıyor',
  'test': 'Test çalıştırıyor',
  'düşünüyor': 'Düşünüyor',
  'düşünme': 'Düşünüyor',
  'plan': 'Plan hazırlıyor',
  'web': 'Web arıyor'
};

function shortLiveFile(rawText) {
  const s = String(rawText || '').split('\n')[0];
  const idx = s.indexOf(' · ');
  if (idx < 0) return '';
  const tail = s.slice(idx + 3).replace(/\s*\(\+\d+(?:\s+-\d+)?\)\s*$/, '').trim();
  if (!tail || tail.length > 180) return '';
  const cleaned = tail.replace(/^["'`]|["'`]$/g, '').replace(/\\/g, '/');
  const base = cleaned.split('/').at(-1) || '';
  if (!base || base.length > 36 || /\s{2,}/.test(base)) return '';
  return /\.[a-z0-9]{1,8}$/i.test(base) ? base : '';
}

export function composerLiveStripHtml(s, target, session = '') {
  if (!s || !target) return '';
  const team = (s.teams || []).find(t => t.id === target);
  const taskIds = new Set((s.tasks || []).filter(t => t.target === target && (t.session || '') === (session || '')).map(t => t.id));
  const entries = Object.entries(s.busy || {}).filter(([, b]) => b && taskIds.has(b.task));
  if (!entries.length) return '';
  const chips = entries.slice(0, 4).map(([agentId, b]) => {
    const agent = (s.agents || []).find(a => a.id === agentId);
    const who = agent ? (team ? memberDisplay(s, agent, team).roleTop : agent.name) : 'Ajan';
    const live = s.live?.[agentId];
    const focus = String(live?.focus || '').trim();
    const kindLbl = LIVE_KIND_LABEL[live?.kind] || '';
    const act = focus || kindLbl || String(b.stage || 'Çalışıyor').trim();
    const file = shortLiveFile(live?.text || b.activity || '');
    const eng = agent?.engine || '';
    const hb = b.lastEventAt ? { startedAt: Number(b.since) || Date.now(), lastEventAt: Number(b.lastEventAt) || Date.now(), elapsedMs: Math.max(0, Date.now() - (Number(b.since) || Date.now())), silentMs: Math.max(0, Date.now() - (Number(b.lastEventAt) || Date.now())), state: (Date.now() - (Number(b.lastEventAt) || Date.now())) > 120000 ? 'sessiz' : 'calisiyor' } : null;
    const hbBadge = hb && hb.state !== 'calisiyor' ? heartbeatBadgeHtml(hb) : '';
    return `<span class="cls-chip" title="${esc(who + ' · ' + act + (file ? ' · ' + file : ''))}">`
      + `<span class="cls-dot" aria-hidden="true"></span>`
      + (eng ? `<span class="cls-mark">${mark(eng)}</span>` : '')
      + `<strong class="cls-who">${esc(who)}</strong>`
      + `<span class="cls-sep" aria-hidden="true">·</span>`
      + `<span class="cls-act">${esc(act.slice(0, 56))}</span>`
      + (file ? `<code class="cls-file">${esc(file)}</code>` : '')
      + hbBadge
      + `</span>`;
  }).join('');
  return `<span class="cls-kicker">${icon('activity')}<span>Şu an çalışıyor</span></span><div class="cls-chips">${chips}</div>`;
}

export function chatView(s, target, draft, messages, session = '', settings = {}, directory = '') {
  const team = s.teams.find(t => t.id === target);
  const person = s.agents.find(a => a.id === target);
  const members = team ? team.members.map(id => s.agents.find(a => a.id === id)).filter(Boolean) : person ? [person] : [];
  const activeMembers = members.filter(a => a.enabled && !team?.paused?.includes(a.id));
  const name = team?.name || (person ? memberDisplay(s, person).independentLabel : 'Sohbet seç');
  const leader = members.find(a => a.id === team?.lead);
  const leaderDisp = leader && team ? memberDisplay(s, leader, team) : null;
  const active = members.filter(a => s.busy[a.id]).length;
  const running = s.tasks.find(t => s.running.includes(t.id) && t.target === target);
  const question = s.decisions.find(d => d.status === 'Yanıt bekleniyor' && s.tasks.some(t => t.id === d.task && t.target === target));
  const pendingPlan = s.decisions.find(d => d.kind === 'plan' && d.status === 'Onay bekliyor' && s.tasks.some(t => t.id === d.task && t.target === target));
  const lastTask = s.tasks.filter(t => t.target === target && !t.queued && (t.session || '') === (session || '')).at(-1), issue = lastTask?.error;
  const isDetailed = activityView() === 'detayli';
  const faces = members.slice(0, 4).map(a => livingAvatar(a, s.busy[a.id] ? 'work' : 'wave')).join('');
  const prompts = starters[team ? 'team' : 'agent'].map(([k, label, desc, value]) => `<button type="button" data-action="chatPrompt" class="chat-starter" data-prompt="${esc(value)}"><span class="chat-starter-top"><b>${esc(label)}</b><span class="chat-starter-ico">${icon(k)}</span></span><span class="chat-starter-desc">${esc(desc)}</span></button>`).join('');
  const personLiving = person ? livingAvatar(person, s.busy[person.id] ? 'work' : 'wave') : '';
  const welcome = `<div class="chat-welcome"><div class="chat-emblem${person || team ? ' is-living-emblem' : ''}">${team ? '<span class="chat-avatar-stack">' + faces + '</span>' : person ? personLiving : icon('messages-square')}</div><h2>${esc(team ? team.name + ' ile çalış' : person ? memberDisplay(s, person).independentLabel : 'Bir sohbet seç')}</h2><p>${team ? 'Görevi tüm ekibe ver ya da @ ile tek bir üyeyi seçip bağımsız çalıştır.' : 'Bağımsız ajanla doğrudan konuş, dosya bağla veya görev ver.'}</p>${target ? '<div class="chat-starters">' + prompts + '</div>' : ''}</div>`;
  const soloAvailable = s.agents.filter(a => a.enabled && !teamOf(s, a.id));
  const modeCards = '<div class="chat-mode-cards is-triple">'
    + btn('newNormalChat', '<b>Normal Sohbet</b><small>Ajansız doğrudan CLI</small>', 'terminal', '')
    + (soloAvailable.length
      ? btn('channel', '<b>Bireysel</b><small>Bağımsız ajanla çalış</small>', 'message-square', !team ? 'active' : '', idAttr((person && !teamOf(s, person.id) ? person : soloAvailable[0]).id))
      : btn('agent', '<b>Bireysel</b><small>Bağımsız ajan oluştur</small>', 'user-plus', ''))
    + (s.teams.length
      ? btn('channel', '<b>Ekip</b><small>Lider veya @üye çalışır</small>', 'users', team ? 'active' : '', idAttr(team?.id || s.teams[0].id))
      : btn('roomAdd', '<b>Ekip</b><small>Yeni takım kur</small>', 'users', '')) + '</div>';

  const soloMember = team && settings.soloMember ? activeMembers.find(a => a.id === settings.soloMember) : null;
  const soloMemberDisp = soloMember ? memberDisplay(s, soloMember, team) : null;

  const teamTargetPicker = team ? `<details class="chat-recipient team-target-pick">
    <summary aria-label="Ekip içi görev hedefi" title="Tüm ekibe veya tek bir üyeye görev ver">
      ${soloMember ? avatar(soloMember) + `<span class="team-target-label"><small>Tek ajan</small><b>@${esc(soloMember.name)}</b></span>` : `${icon('users')}<span class="team-target-label"><small>Görev hedefi</small><b>Tüm ekip</b></span>`}
      ${icon('chevrons-up-down')}
    </summary>
    <div class="chat-recipient-pop">
      <div class="pop-head"><span>Görev hedefi seç</span><em>Aynı oturumda</em></div>
      <div class="chat-recipient-list">
        ${btn('pickTeamMember', `<span class="session-team-ico is-mini">${icon('users')}</span><span><b>Tüm ekip</b><small>Lider planlar ve işi ekibe dağıtır</small></span>`, '', !soloMember ? 'listbtn active' : 'listbtn', 'data-member=""')}
        ${activeMembers.map(a => { const md = memberDisplay(s, a, team); return btn('pickTeamMember', avatar(a) + `<span class="member-stack"><small class="member-role-top">${esc(md.roleTop)}</small><b>${esc(md.nameBottom)}</b></span>`, '', soloMember?.id === a.id ? 'listbtn active' : 'listbtn', 'data-member="' + esc(a.id) + '"') }).join('')}
      </div>
      <small class="chat-agent-hint">Tek üye seçildiğinde yalnızca o ajan bağımsız çalışır, testlerini yapar ve rapor sunar.</small>
    </div>
  </details>${soloMember ? btn('pickTeamMember', 'Tüm ekibe dön', 'x', 'mini subtle team-target-clear', 'data-member=""') : ''}` : '';

  const recipients = [...s.teams.map(t => ({ id: t.id, name: t.name, label: 'Ekip · ' + t.members.length + ' üye' })), ...s.agents.filter(a => a.enabled && !teamOf(s, a.id)).map(a => ({ ...a, label: memberDisplay(s, a).roleTitle + ' · ' + registry[a.engine].name }))];
  const picker = '<details class="chat-recipient"><summary aria-label="Alıcı seç">' + icon('at-sign') + ' ' + esc(name) + '</summary><div class="chat-recipient-pop"><input id="recipientSearch" placeholder="Alıcı ara" aria-label="Alıcı ara"><div class="chat-recipient-list">' + recipients.map(a => btn('channel', (a.engine ? avatar(a) : icon('users')) + '<span><b>' + esc(a.name) + '</b><small>' + esc(a.label) + '</small></span>', '', 'listbtn', 'data-recipient="' + esc(a.name) + '" ' + idAttr(a.id))).join('') + '</div></div></details>';

  const viewModePill = `<div class="composer-view-switch" role="group" aria-label="Sohbet görünüm modu">
    <i class="dot ${isDetailed ? 'is-det' : 'is-sum'}" aria-hidden="true"></i>
    <button type="button" data-activity-view="ozet" class="${!isDetailed ? 'active' : ''}" aria-pressed="${!isDetailed}" title="Özet modu · Canlı kısa ajan durumu ve temiz özet raporları">Özet</button>
    <button type="button" data-activity-view="detayli" class="${isDetailed ? 'active' : ''}" aria-pressed="${isDetailed}" title="Detaylı mod · Ajan adımları, araç çağrıları, ayrıntılar ve kod blokları">Detaylı</button>
  </div>`;

  const lastAgentMsgByTask = new Map();
  for (const m of messages) { if (m.who !== 'user' && m.task) lastAgentMsgByTask.set(m.task, m.id || m.time) }
  const openDocks = settings.openChangeDocks instanceof Set ? settings.openChangeDocks : new Set();

  const prevAgentTimeByTask = new Map();
  const history = messages.map((m, msgIdx) => {
    if (m.who === 'system') {
      const isWarn = m.kind === 'compaction-unsupported';
      return `<div class="chat-sys-notice${isWarn ? ' is-warn' : ''}" role="status">${icon(isWarn ? 'info' : 'layers')}<span>${esc(m.text)}</span><time class="mono">${stampClock(m.time)}</time></div>`;
    }
    const a = s.agents.find(a => a.id === m.who), own = m.who === 'user';
    const taskObj = m.task ? s.tasks.find(t => t.id === m.task) : null;
    const raw = describe(own && taskObj && m.text === taskObj.title + '\n' + taskObj.description && taskObj.description.startsWith(taskObj.title) ? taskObj.description : m.text);
    if (own) {
      const soloBanner = team && taskObj?.mention ? (() => { const ma = members.find(x => x.id === taskObj.mention); return ma ? `<span class="solo-task-pill">${icon('user-check')}Tek ajan: ${esc(ma.name)}${taskObj.soloConsult ? ' · danışma açık' : ''}</span>` : '' })() : '';
      const anchorId = 'turn-' + String(m.id || m.task || msgIdx);
      return `<article class="conversation-message is-user" data-who="user" data-turn-anchor="${esc(anchorId)}"><div class="message-avatar">${icon('user-round')}</div><div class="message-content"><div class="message-meta"><strong>Sen</strong>${soloBanner}<time>${stamp(m.time)}</time></div>${messageImages(taskObj)}<div class="message-text">${tagged(raw, team ? members : [])}</div>${m.task ? '<div class="reply-tools">' + btn('sessionFork', 'Buradan çatalla', 'git-branch', 'mini', idAttr(m.task)) + '</div>' : ''}${messageContext(taskObj)}</div></article>`;
    }
    const isLead = Boolean(team && a && a.id === team.lead);
    const md = a ? memberDisplay(s, a, team) : null;
    const prevKey = (m.task || '') + ':' + (m.who || '');
    const prevTime = prevAgentTimeByTask.get(prevKey) || 0;
    if (m.time) prevAgentTimeByTask.set(prevKey, Number(m.time));
    const traceHtml = renderMessageTrace(s, m, a, isLead, isDetailed, prevTime);
    const isFinalTaskMsg = Boolean(taskObj && (m.id || m.time) === lastAgentMsgByTask.get(taskObj.id) && !(s.running || []).includes(taskObj.id));
    const taskDurationMs = isFinalTaskMsg ? ((s.feed || []).filter(e => e.task === taskObj.id && e.type === 'turn-end').reduce((sum, e) => sum + (Number(e.durationMs) || 0), 0) || Math.max(0, (m.time || 0) - (taskObj.created || 0))) : 0;
    const doneTaskTodos = isFinalTaskMsg
      ? (taskObj?.todos?.items?.length ? taskObj.todos.items : (taskObj?.status === 'Bitti' ? deriveAutoTodos(collectSteps(s.feed || [], taskObj.id), { running: false }) : []))
      : [];
    const taskStepsHtml = doneTaskTodos.length
      ? renderTaskStepsPill({ items: doneTaskTodos, durationMs: taskDurationMs, id: 'ts-' + taskObj.id, title: taskObj.title })
      : '';
    const taskQuotaHtml = isFinalTaskMsg && taskObj?.status === 'Bitti' && taskObj.quotaReport
      ? renderTurnQuotaPill(taskObj.quotaReport, { id: 'tq-' + taskObj.id })
      : '';
    const taskMetaBarHtml = (taskStepsHtml || taskQuotaHtml)
      ? `<div class="turn-meta-bar">${taskStepsHtml}${taskQuotaHtml}</div>`
      : '';
    const taskChangeItems = isFinalTaskMsg ? collectSessionChanges([taskObj], s.project) : [];
    const taskDockId = taskObj ? 'cd-' + taskObj.id : '';
    const taskChangesHtml = taskChangeItems.length
      ? changesDockHtml(s, { running: false, items: taskChangeItems, open: openDocks.has(taskDockId), scopeLabel: 'Bu görev', id: taskDockId, compact: true })
      : '';
    const { headline, collapsible } = extractSummary(raw);
    const isSoloMemberTurn = Boolean(team && taskObj && (taskObj.soloAgent || taskObj.mention) && a && a.id === (taskObj.soloAgent || taskObj.mention));
    const badgeLabel = isSoloMemberTurn ? 'Tek ajan raporu' : isLead ? 'Lead kararı' : (team ? 'Üye raporu' : 'Özet rapor');
    const reportId = `rp-${m.id || m.time}`;
    const displayName = team && md ? `${md.roleTop} · ${md.nameBottom}` : (md ? md.independentLabel : 'Katman');
    const guestTag = a && person ? `<span class="message-agent-tag${a.id !== person.id ? ' is-guest' : ''}" title="Yanıtlayan ajan">${esc(registry[a.engine]?.name || a.engine)}${a.id !== person.id ? ' · konuk' : ''}</span>` : '';
    const richBody = formatRichReport(raw);
    const cardBody = !isDetailed && collapsible
      ? `<p class="report-headline">${esc(headline)}</p><div class="report-divider"></div><details class="report-accordion" data-report-id="${esc(reportId)}"><summary>${icon('chevron-right')}<span>Raporun tamamı</span></summary><div class="report-full-body">${richBody}</div></details>`
      : `<div class="report-full-body">${richBody}</div>`;
    const canHandoff = Boolean(isSoloMemberTurn && taskObj?.status === 'Bitti' && !s.running.includes(taskObj.id));
    const soloFollowBar = canHandoff ? `<div class="solo-handoff-bar" role="group" aria-label="Tek ajan sonrası karar">
      <div class="solo-handoff-info">
        ${icon('user-check')}
        <span><strong>${esc(a.name)}</strong> çalışmayı tek başına tamamladı</span>
        ${verifyBadge(taskObj, { compact: true })}
      </div>
      <div class="solo-handoff-actions">
        ${btn('continueSoloAgent', esc(a.name) + ' ile devam et', 'message-square', 'mini', 'data-member="' + esc(a.id) + '"')}
        ${btn('openEscalateModal', 'Görevi takıma yönlendir', 'forward', 'mini primary', 'data-task="' + esc(taskObj.id) + '" data-team="' + esc(team.id) + '"')}
      </div>
    </div>`: '';
    return `<div class="agent-turn" data-who="${esc(m.who || '')}">
      ${traceHtml}
      <article class="conversation-message is-agent" data-who="${esc(m.who || '')}" data-turn-anchor="${esc('reply-' + String(m.id || m.time || msgIdx))}">
        <div class="message-avatar is-living-frame${isLead ? ' is-lead' : ''}">${a ? livingAvatar(a, 'wave') : icon('message-circle')}</div>
        <div class="message-content">
          <div class="report-card-row">
            <div class="message-text report-card${isDetailed ? ' is-detailed' : ''}${isLead ? ' is-lead' : ''}${isSoloMemberTurn ? ' is-solo-member' : ''}">
              <div class="report-head">
                <div class="report-head-left">
                  <strong class="report-author">${esc(displayName)}</strong>
                  <span class="report-badge${isLead ? ' is-lead' : ''}">${icon('clipboard-check')}${esc(badgeLabel)}</span>
                  ${guestTag}
                </div>
                <div class="report-head-right">
                  <time class="report-time">${stampClock(m.time)}</time>
                  <button type="button" class="report-expand-btn" data-action="openAgentReplyReader" ${idAttr(m.id)} title="Detaylı belge okuyucuda aç" aria-label="Detaylı belge okuyucuda aç">${icon('maximize-2')}</button>
                </div>
              </div>
              ${cardBody}
            </div>
            ${isFinalTaskMsg ? reportCapRailHtml((s.feed || []).filter(e => e.task === m.task)) : ''}
          </div>
          ${isFinalTaskMsg ? richResultStripHtml(raw, taskObj?.edited || []) : ''}
          ${isFinalTaskMsg && Array.isArray(taskObj?.screenshots) && taskObj.screenshots.length ? `<div class="chat-shot-strip" aria-label="Tarayıcı ekran görüntüleri">${messageImages(taskObj.screenshots)}</div>` : ''}
          ${taskChangesHtml}
          ${taskMetaBarHtml}
          ${soloFollowBar}
          <div class="reply-tools">${btn('openAgentReplyReader', 'Detaylı aç', 'book-open', 'mini', idAttr(m.id))}${btn('replyCopy', 'Kopyala', 'copy', 'mini', idAttr(m.id))}${btn('replyMemory', 'Hafızaya ekle', 'brain', 'mini', idAttr(m.id))}${(() => {
            if (!isFinalTaskMsg) return '';
            const rep = s.reports.findLast(r => r.task === m.task);
            const mr = rep?.memoryResult;
            if (rep?.memoryPending || mr?.status === 'pending') {
              return `<button type="button" class="mini reply-memory-pill is-pending" data-action="memoryInbox" title="Onay bekleyen hafıza önerilerini incele">${icon('brain')}<span>Hafızaya eklensin mi?${mr?.pending > 1 ? ' (' + mr.pending + ')' : ''}</span></button>`;
            }
            if (mr?.status === 'saved') {
              return `<button type="button" class="mini reply-memory-pill is-saved" data-action="memory" title="Otomatik hafıza güncellendi · proje notlarını aç">${icon('brain')}<span>Otomatik hafıza güncellendi${mr.added > 0 ? ' (+' + mr.added + ')' : ''}</span></button>`;
            }
            if (mr?.status === 'existing') {
              return `<button type="button" class="mini reply-memory-pill is-existing" data-action="memory" title="Bu yanıttaki notlar zaten proje hafızasında">${icon('brain')}<span>Hafızada güncel</span></button>`;
            }
            return '';
          })()}</div>
        </div>
      </article>
    </div>`;
  }).join('');

  const planCard = d => {
    const author = s.agents.find(a => a.id === d.agent), nameOf = id => { const m = s.agents.find(a => a.id === id); if (!m) return id; const md = memberDisplay(s, m, team); return md.roleTop + ' · ' + md.nameBottom };
    const stepOf = ref => { const i = d.jobs.findIndex(j => j.id === ref); return i < 0 ? ref : '#' + (i + 1); };
    const steps = d.jobs.map((j, i) => `<li class="plan-step"><span class="plan-step-no">${i + 1}</span><div><div class="plan-step-head"><b>${esc(nameOf(j.agent))}</b>${(j.after || []).length ? '<small>' + icon('corner-down-right') + ' ' + esc(j.after.map(stepOf).join(', ')) + ' sonrası</small>' : ''}</div><p>${esc(j.task)}</p></div></li>`).join('');
    return `<article class="plan-card" role="group" aria-label="Plan onayı"><header>${icon('list-checks')}<div class="plan-head-copy"><strong>${esc(d.title)}</strong><small>${esc(author?.name || 'Lider')} hazırladı · ${d.jobs.length} adım · onayın bekleniyor</small></div>${btn('openPlanReader', 'Detaylı aç', 'book-open', 'mini plan-reader-btn', idAttr(d.id))}</header><ol class="plan-steps">${steps}</ol><footer>${btn('planReject', 'Reddet', 'x', '', idAttr(d.id))}${btn('planSoloLead', 'Sen tek başına yap', 'user-check', '', idAttr(d.id))}${btn('plan', 'Düzenle', 'pencil', '', idAttr(d.id))}${btn('planApprove', 'Onayla ve başlat', 'check', 'primary', idAttr(d.id))}</footer></article>`;
  };
  const teamLabel = team ? `<span class="channel-team">${icon('users-round')}</span><div><h2>${esc(name)}</h2><small>${members.length} üye${leaderDisp ? ' · ' + esc(leaderDisp.roleTop) + ': ' + esc(leaderDisp.nameBottom) : ''}</small></div>` : person ? identity(s, person) : esc(name);
  const model = person ? registry[person.engine].name + ' · ' + (person.model || 'Varsayılan model') : 'Ekip motorları';
  const engineOf = a => registry[a.engine].name + ' · ' + (a.model || 'Varsayılan model') + (a.effort ? ' · ' + a.effort : '');
  const speaker = person && s.agents.find(a => a.id === settings.responder && a.enabled) || person;
  const speakerDisp = speaker ? memberDisplay(s, speaker) : null;
  const pickableAgents = s.agents.filter(a => (a.enabled || a.id === speaker?.id) && (!teamOf(s, a.id) || a.id === person?.id || a.id === speaker?.id));
  const agentPick = person && !team ? '<details class="chat-recipient chat-agent-pick"><summary aria-label="Yanıtlayacak ajanı seç" title="Yanıtlayacak ajan · oturum ve geçmiş korunur">' + avatar(speaker) + '<span class="chat-agent-name"><b>' + esc(speakerDisp.independentLabel) + '</b><small>' + esc(engineOf(speaker)) + '</small></span>' + icon('chevrons-up-down') + '</summary><div class="chat-recipient-pop"><input id="recipientSearch" placeholder="Ajan ara" aria-label="Ajan ara"><div class="chat-recipient-list">' + pickableAgents.map(a => { const md = memberDisplay(s, a); return btn('pickResponder', avatar(a) + '<span><b>' + esc(md.independentLabel) + (a.id === person.id ? ' <em>oturum sahibi</em>' : '') + '</b><small>' + esc(engineOf(a)) + '</small></span>', '', a.id === speaker.id ? 'listbtn active' : 'listbtn', 'data-recipient="' + esc(md.independentLabel + ' ' + engineOf(a)) + '" ' + idAttr(a.id)) }).join('') + '</div><small class="chat-agent-hint">Ajan değişse de oturum ve geçmiş bu sohbette kalır.</small>' + btn('agent', 'Ajan ayarları', 'settings', 'mini chat-agent-settings', idAttr(speaker.id)) + '</div></details>' : '';
  const permissions = [['', 'Profil izinleri', 'Ajanların kayıtlı çalışma yetkilerini kullan'], ['read', 'Salt okunur', 'Dosyaları incele, değişiklik yapma'], ['write', 'Düzenlemelere izin ver', 'Motorun proje yazma modunu kullan'], ['full', 'Oto onay · Tam erişim', 'Motor destekliyorsa izin istemlerini atla. Ajanın soruları yine sana gelir.']];
  const approval = '<details class="composer-permissions"><summary>' + icon('shield-check') + ' ' + esc(permissions.find(([v]) => v === (settings.approval || ''))[1]) + '</summary><div class="permission-pop"><b>Bu görevde çalışma izni</b>' + permissions.map(([key, title, detail]) => '<label><input type="radio" name="approval" value="' + key + '" ' + ((settings.approval || '') === key ? 'checked' : '') + '><span><strong>' + title + '</strong><small>' + detail + '</small></span></label>').join('') + '</div></details>';
  const handoff = team ? (soloMember
    ? '<label class="composer-handoff" title="Kapalı (varsayılan): Seçilen üye işi tek başına yürütür, test eder ve raporlar; takımla iletişime geçmez. Açık: Gerekirse izinli takım arkadaşlarına devir yapabilir."><input type="checkbox" name="soloConsult" ' + (settings.soloConsult ? 'checked' : '') + '>Takıma danışma</label>'
    : '<label class="composer-handoff"><input type="checkbox" name="autoHandoff" ' + (settings.autoHandoff !== false ? 'checked' : '') + '>Oto devir</label><label class="composer-handoff" title="Kritik olmayan soruları lider yanıtlar; kritik olanlar sana gelir"><input type="checkbox" name="autoApprove" ' + (settings.autoApprove ? 'checked' : '') + '>Oto onay</label><label class="composer-depth" title="Ekip derinliği: Hızlı (kısa soruda lider doğrudan yanıtlar), Dengeli, Derin (QA ve inceleme ağırlıklı)"><select name="depth" aria-label="Ekip derinliği"><option value="hızlı"' + (settings.depth === 'hızlı' ? ' selected' : '') + '>Hızlı</option><option value="dengeli"' + (!settings.depth || settings.depth === 'dengeli' ? ' selected' : '') + '>Dengeli</option><option value="derin"' + (settings.depth === 'derin' ? ' selected' : '') + '>Derin</option></select></label>') : '';
  const curEntry = s.sessions.find(v => v.id === session && v.target === target);
  const usageWarn = overBudget(s);
  const budget = team ? teamBudget(s, team, session) : null;
  const budgetPill = budget ? `<span class="chat-budget-pill${budget.full ? ' is-full' : budget.warn ? ' is-warn' : ''}" title="${esc(budget.full ? 'Takım bütçesi doldu; yeni görev başlarsa durur. Sınırı Takım ayarları > Yönlendirme ve bütçe kısmından artırabilirsin.' : 'Bu oturumda harcanan / takım sınırı' + (budget.warn ? ' · %80 eşiği aşıldı' : '') + (budget.maxCost && budget.costKnown !== 'all' ? ' · Bazı motorlar maliyet bildirmiyor; o turlar maliyet sınırına sayılmaz, tur sınırı yine geçerli.' : ''))}">${icon('wallet')}${esc(teamBudgetLabel(budget))}</span>` : '';
  const placeholderText = team
    ? (soloMember ? `@${soloMember.name} (${soloMemberDisp.roleTop}) için bağımsız görev yaz… · Yalnız ${soloMember.name} çalışır`
      : (settings.autoHandoff !== false ? 'Ekibe yaz · Lider yönlendirir · @ ile tek üye seç · / komutlar' : 'Takım liderine yaz · @ ile tek üye seç · / komutlar'))
    : esc(name) + ' için mesaj yaz… · / komutlar';

  const inspTab = settings.inspectorTab === 'context' ? 'context' : 'status';
  const inspMember = settings.inspectorMember || '';
  const ctxSnap = computeContextSnapshot(s, { mode: team ? 'team' : 'individual', target, session, selectedMember: inspMember });
  const ctxHtml = inspTab === 'context' ? contextInspectorHtml(s, { mode: team ? 'team' : 'individual', target, session, selectedMember: inspMember }) : '';
  const activeTaskItems = running ? collectSessionChanges([running], s.project) : [];
  const toolsDisabledCount = team
    ? members.reduce((sum, m) => sum + countDisabledTools(s, m.engine, m.disabled), 0)
    : (speaker ? countDisabledTools(s, speaker.engine, speaker.disabled) : 0);
  const sideDockItems = [
    {
      action: 'sessions',
      label: curEntry?.name || 'Genel sohbet',
      ico: 'messages-square',
      title: 'Oturumlar arasında geçiş yap veya yeni oturum aç'
    },
    {
      action: 'sessionWorktree',
      label: curEntry?.worktree ? 'Yalıtılmış ⑂' : 'Yalıt',
      ico: 'git-branch',
      cls: curEntry?.worktree ? 'is-active-wt' : '',
      badge: curEntry?.worktree ? '⑂' : '',
      title: 'Oturumu ayrı git çalışma ağacında çalıştır'
    },
    {
      action: 'sessionInstruction',
      label: curEntry?.instruction ? 'Talimat ✓' : 'Talimat',
      ico: 'scroll-text',
      cls: curEntry?.instruction ? 'is-active-inst' : '',
      badge: curEntry?.instruction ? '✓' : '',
      title: 'Bu oturumdaki her göreve eklenecek talimat'
    },
    target ? {
      action: 'chatTools',
      label: toolsDisabledCount ? 'Araçlar · ' + toolsDisabledCount + ' kapalı' : 'Araçlar',
      ico: 'wrench',
      cls: toolsDisabledCount ? 'is-active-tools' : '',
      badge: toolsDisabledCount ? String(toolsDisabledCount) : '',
      title: 'MCP sunucuları, beceriler ve eklentileri aç/kapat'
    } : null,
    target && ctxSnap.nativeId ? {
      action: 'openSessionTerminal',
      label: 'Terminalde aç',
      ico: 'terminal',
      title: 'Bu oturumun yerel CLI oturumunu terminalde aç'
    } : null,
    {
      action: 'openGlobalSearch',
      label: 'Ara & Dallar',
      ico: 'search',
      title: 'Tüm geçmişte arama ve dallanma ağacı'
    },
    {
      action: 'toggleBrowserPane',
      label: s.browser?.open ? 'Tarayıcıyı gizle' : 'Tarayıcı',
      ico: 'globe',
      cls: s.browser?.open ? 'is-active-browser' : '',
      title: 'Gömülü AI Tarayıcı: kalıcı oturum, proje geçmişi ve AgentShot'
    },
    messages.length ? {
      action: 'sessionCompact',
      label: 'Özetle',
      ico: 'fold-vertical',
      title: 'Geçmişi kısa özetle yeni oturumda sürdür'
    } : null,
    {
      action: 'chatRecords',
      label: 'Kayıtlar',
      ico: 'notebook-text',
      title: 'Konuşma kayıtları: revizyonlar, raporlar, kararlar, yapılacaklar'
    }
  ];
  const sideDockHtml = chatSideDockHtml(sideDockItems, { ariaLabel: team ? 'Ekip sohbeti araçları' : 'Ajan sohbeti araçları' });
  const todoDockMarkup = settings.todoDockHtml ?? todoDockHtml(resolveAgentTodoDock(s, target, session, collectSteps), { open: settings.todoOpen !== false });
  const liveStripMarkup = composerLiveStripHtml(s, target, session);
  const warmOwnerId = team ? team.lead : target;
  const warmRec = warmOwnerId ? (s.sessionWarmth?.['agent:' + target + ':' + (session || '') + ':' + warmOwnerId] || null) : null;
  const warmPillHtml = warmRec && !running
    ? (warmRec.state === 'warming'
      ? `<span class="session-warm-pill is-warming" title="CLI ve araçlar arka planda hazırlanıyor"><i></i>Hazırlanıyor…</span>`
      : warmRec.state === 'ready'
        ? `<span class="session-warm-pill is-ready" title="Sıcak CLI oturumu hazır${warmRec.readyMs ? ' (' + warmRec.readyMs + ' ms)' : ''}"><i></i>Sıcak hazır</span>`
        : warmRec.state === 'local-ready'
          ? `<span class="session-warm-pill is-local" title="Yerel CLI yolu ve ayarlar önceden hazırlandı"><i></i>Hazır</span>`
          : '')
    : '';
  return `<div class="conversation-space"><div class="chats conversation-grid">
    ${directory}
    <section class="panel chat-main" aria-label="Aktif sohbet">
      <header class="chat-header"><div class="chat-header-identity row">${teamLabel}</div><div class="chat-header-actions"><div class="chat-header-metrics">${btn('sessionUsage', (usageWarn ? '⚠ ' : '') + totals(s).tokens + ' token · ' + (totals(s).price === 'Bildirilmiyor' ? '$ —' : totals(s).price), 'gauge', 'mini' + (usageWarn ? ' is-warn' : ''), 'title="Maliyet ve kullanım"')}${budgetPill}</div>${running ? btn('stop', 'Durdur', 'square', 'mini danger', idAttr(running.id)) : ''}<div class="chat-toolbar-icons">${btn('deleteCurrentSession', '', 'trash-2', 'icon-btn', 'title="' + (running ? 'Ajanı durdur ve oturumu sil' : 'Bu oturumu sil') + '" aria-label="' + (running ? 'Ajanı durdur ve oturumu sil' : 'Bu oturumu sil') + '"')}${btn('chatPanel', '', 'panel-right', 'icon-btn chat-panel-toggle', 'title="Çalışma ayrıntıları" aria-label="Çalışma ayrıntıları" aria-controls="chatInspector" aria-expanded="false"')}</div></div></header>${team ? filterBar(members, settings.memberFilter) : ''}
      <div class="chat-log-wrap">${turnRailHtml(agentChatTurns(messages, s.tasks))}${sideDockHtml}<div class="chat-log conversation-log" id="chatLog" aria-label="Mesaj geçmişi"><div class="conversation-thread ${isDetailed ? 'is-detailed-mode' : 'is-summary-mode'}">${history || modeCards + welcome}${s.reports.some(r => r.memoryPending) ? btn('memoryInbox', 'Hafızaya eklensin mi? Önerileri incele', 'brain', 'chat-question') : ''}<div id="chatSummaryLive">${summaryLiveHtml(s, target, session)}</div><div id="chatSteps">${liveTimelineHtml(s, target, session, { formatText: formatRichReport })}</div><div id="chatChangesDock">${changesDockHtml(s, { running: Boolean(running || active), items: activeTaskItems, open: settings.changesOpen !== false, scopeLabel: 'Aktif görev', id: 'live', compact: true })}</div>${interactionCardsHtml(s, { sessionKey: 'chat:' + target + ':' + (session || ''), taskId: running?.id || '', teamId: team ? team.id : '' })}${pendingPlan ? planCard(pendingPlan) : ''}${question ? btn('answer', esc(question.title), 'reply', 'chat-question', idAttr(question.id)) : ''}${(issue || lastTask?.quotaWait) ? issueBox(lastTask, issue || '') : ''}</div></div><button type="button" id="btnScrollBottom" class="chat-scroll-btn" title="En alta in" aria-label="En alta in" hidden>${icon('arrow-down')}</button></div>
      <div class="chat-fixed-docks"><div id="todoDock" class="todo-dock-host">${todoDockMarkup}</div><div id="bgTasksDock" class="bg-dock-host">${settings.bgDockHtml || ''}</div></div>
      <div id="chatWarmthAlert" data-warmth-alert-host data-warmth-expires="${ctxSnap.warmth?.expiresAt || 0}" data-compaction-state="${esc(ctxSnap.compaction?.state || 'idle')}">${warmthAlertHtml(ctxSnap.warmth, ctxSnap.compaction)}</div>
      <div id="chatQueue" class="queue-dock-host">${queueList(s, target, session, { open: settings.queueOpen !== false })}</div>
      <form class="ctx-composer conversation-composer" id="composer"><div class="conversation-editor"><div id="composerLiveStrip" class="composer-live-strip${liveStripMarkup ? ' is-active' : ''}" role="status" aria-live="polite">${liveStripMarkup}</div><div class="composer-scope">${team ? teamTargetPicker : (agentPick ? '' : picker)}<span title="${esc(s.project)}">${icon('folder-open')} ${esc(s.projects?.find(p => p.folder === s.project)?.name || s.project.split(/[\\/]/).at(-1))}</span><div class="composer-scope-right">${warmPillHtml}${viewModePill}</div></div>
        ${team ? '<div class="mention-pop" id="mentionPop" role="listbox" aria-label="Üye etiketle" hidden><div class="pop-head"><span>@ Tek Üye Seç</span><em>↑↓ · Enter</em></div>' + activeMembers.map(a => { const md = memberDisplay(s, a, team); return '<button type="button" role="option" class="mention-option" data-mention="' + esc(a.id) + '" data-name="' + esc(a.name) + '">' + avatar(a) + '<span class="member-stack"><small class="member-role-top">' + esc(md.roleTop) + '</small><b>' + esc(md.nameBottom) + '</b></span></button>' }).join('') + '</div>' : ''}${commandPopHtml()}<textarea id="chatInput" data-target="${esc(target)}" placeholder="${placeholderText}" aria-label="Mesaj" required rows="2">${esc(draft || '')}</textarea>
        <div class="conversation-toolbar"><div id="chatContext" class="ctx-context"></div><div class="conversation-controls">${approval}${handoff}${btn('notebook', '', 'notebook-pen', 'icon-btn', 'aria-label="Not defteri"')}${agentPick || btn('chatSettings', esc(model), 'sliders-horizontal', 'chat-model', 'title="Ekip motoru: üyelerin motor, model ve araç ayarları"')}${running ? `<button type="button" id="chatSteerBtn" class="send-now-icon-btn" data-task="${esc(running.id)}" title="Çalışan turu kesmeden canlı yönlendir" aria-label="Çalışan turu kesmeden canlı yönlendir">${icon('navigation')}</button>` : ''}${sendButton(!!running, target)}</div></div>
      </div><small class="conversation-key"><span>Komutlar için <kbd>/</kbd> yaz${team ? ' · Tek üye için <kbd>@</kbd>' : ''}</span><span><kbd>Enter</kbd> ile gönder · <kbd>Shift</kbd> + <kbd>Enter</kbd> yeni satır</span></small></form>
    </section>
    <aside id="chatInspector" class="panel chat-inspector${isDetailed ? ' is-detailed' : ' is-summary'}" aria-label="Çalışma ayrıntıları"><header><h2>${team ? 'Ekip durumu' : 'Ajan durumu'}</h2><span class="chat-status"><i class="dot ${active ? 'warm' : 'off'}"></i>${active ? active + ' çalışıyor' : 'Çalışma yok'}</span></header>${inspectorTabBar(inspTab, ctxSnap.usedPct)}<div class="insp-pane" data-insp-pane="status"${inspTab === 'context' ? ' hidden' : ''}>${viewToggle()}<div id="ctxRoster">${roster(s, target)}</div><div id="ctxTrace">${trace(s, target)}</div><div id="ctxDiff">${liveDiff(s, active, activeTaskItems)}</div></div><div id="ctxContextPanel" class="insp-pane" data-insp-pane="context"${inspTab !== 'context' ? ' hidden' : ''}>${ctxHtml}</div></aside>
  </div></div>`;
}

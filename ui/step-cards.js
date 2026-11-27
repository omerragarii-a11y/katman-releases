// Sohbet içi adım kartları: görevin feed olaylarını okunur adımlara çevirir.
import { avatar, livingAvatar, esc, icon, memberDisplay, stamp } from './shared.js';
import { verifyBadge } from './verify.js';
import { fileLink, projectRel } from './file-link.js';
import { shortFileHint, statusFor, statusGlyphHtml, statusHtml } from './live-status.js';
import { todoPanel, renderTodoCard, deriveAutoTodos } from './todos.js';
import { buildInterleavedSegments, renderInterleavedTimelineHtml } from './interleaved-stream.js';

const OPEN_STEPS = 3;
const STEP_TYPES = new Set(['turn-start', 'tool', 'handoff', 'question', 'plan', 'done', 'error', 'turn-recover', 'test-pass', 'test-fail', 'quota', 'resume', 'cli']);
const SEARCH_TOOL = /^(grep|glob|search|find|list|ls|rg|web_?search|websearch|codegraph)/i;
const TOOL_KIND = { okuyor: 'okuma', yazıyor: 'düzenleme', komut: 'komut', test: 'test', düşünüyor: 'düşünme' };
const TYPE_KIND = { 'turn-start': 'başla', handoff: 'devir', question: 'soru', plan: 'plan', done: 'bitti', error: 'hata', 'turn-recover': 'hata', 'test-pass': 'geçti', 'test-fail': 'kaldı', quota: 'kota', resume: 'devam', cli: 'cli' };
export const STEP_META = Object.freeze({
  arama: ['search', 'Arıyor'], okuma: ['file-text', 'Okuyor'], düzenleme: ['pencil', 'Düzenliyor'], komut: ['terminal', 'Komut'], test: ['flask-conical', 'Test'],
  düşünme: ['sparkles', 'Düşünüyor'], başla: ['play', 'Başladı'], devir: ['arrow-right-left', 'Devir'], soru: ['message-circle-question', 'Soru'],
  plan: ['list-checks', 'Plan'], bitti: ['circle-check', 'Tamamlandı'], hata: ['circle-alert', 'Sorun'], geçti: ['circle-check', 'Testler geçti'], kaldı: ['circle-x', 'Testler kaldı'], kota: ['hourglass', 'Kota bekleniyor'], devam: ['rotate-cw', 'Devam'], cli: ['cpu', 'CLI'], diğer: ['sparkles', 'İşlem']
});

// "Edit · src/a.js (+49 -12)" → {tool:'Edit', target:'src/a.js', basePath:'src/a.js', lineRange:'', inlineDiff:{add:49,del:12}, rest:'...'}
export function parseTool(detail) {
  const [first = '', ...more] = String(detail || '').split('\n'), i = first.indexOf(' · ');
  const tool = (i < 0 ? first : first.slice(0, i)).trim();
  let rawTarget = i < 0 ? '' : first.slice(i + 3).trim();
  let inlineDiff = null;
  const dm = /\s*\(\+(\d+)(?:\s+-(\d+))?\)\s*$/.exec(rawTarget);
  if (dm) {
    inlineDiff = { add: Number(dm[1]) || 0, del: Number(dm[2]) || 0 };
    rawTarget = rawTarget.slice(0, dm.index).trim();
  }
  let lineRange = '', basePath = rawTarget;
  const lm = /(#L\d+(?:-\d+)?)$/.exec(rawTarget);
  if (lm) {
    lineRange = lm[1];
    basePath = rawTarget.slice(0, lm.index);
  }
  return { tool, target: rawTarget, basePath, lineRange, inlineDiff, rest: more.join('\n').trim() };
}

export function stepKind(e) {
  if (e.type !== 'tool') return TYPE_KIND[e.type] || 'diğer';
  const { tool } = parseTool(e.detail);
  if (SEARCH_TOOL.test(tool) && e.kind !== 'yazıyor') return 'arama';
  return TOOL_KIND[e.kind] || 'diğer';
}

const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/#L\d+(?:-\d+)?$/, '');
// Düzenlenen dosyanın canlı farkı (+/-) varsa eşleştirir.
export function diffFor(path, liveDiff) {
  const p = norm(path);
  if (!p || !liveDiff?.files) return null;
  return liveDiff.files.find(f => { const n = norm(f.name); return n === p || p.endsWith('/' + n) || n.endsWith('/' + p) }) || null;
}

export function fileExtBadgeHtml(filePath) {
  const clean = norm(filePath);
  const base = clean.split('/').at(-1) || '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot >= base.length - 1) return '';
  const ext = base.slice(dot + 1).toLowerCase();
  if (!/^[a-z0-9]{1,5}$/.test(ext)) return '';
  const map = {
    js: ['JS', 'is-js'], cjs: ['JS', 'is-js'], mjs: ['JS', 'is-js'],
    ts: ['TS', 'is-ts'], tsx: ['TSX', 'is-ts'], jsx: ['JSX', 'is-js'],
    css: ['CSS', 'is-css'], scss: ['CSS', 'is-css'], html: ['HTML', 'is-html'],
    json: ['JSON', 'is-json'], md: ['MD', 'is-md'], py: ['PY', 'is-py'],
    sh: ['SH', 'is-sh'], ps1: ['PS', 'is-sh'], yml: ['YML', 'is-json'], yaml: ['YML', 'is-json'],
    gradle: ['GR', 'is-cfg'], kt: ['KT', 'is-ts'], java: ['JV', 'is-html']
  };
  const [lbl, cls] = map[ext] || [ext.toUpperCase(), 'is-other'];
  return `<span class="step-ext-badge ${cls}">${lbl}</span>`;
}

// Ardışık aynı ajan + tür + hedef olayları tek adımda toplar; ara token gürültüsünü temizler.
export function collectSteps(feed, taskId) {
  const steps = [];
  for (const e of feed) {
    if (e.task !== taskId || !STEP_TYPES.has(e.type)) continue;
    // Ara token ve yinelenen 'Yanıt yazıyor' satırları zaman çizelgesini kirletmesin (final Token kullanımı ve canlı Bağlam telemetrisi korunur).
    if (e.type === 'cli' && (e.title === 'Token (ara)' || e.title === 'Yanıt yazıyor')) continue;
    const kind = stepKind(e);
    const parsed = e.type === 'tool' ? parseTool(e.detail) : { tool: '', target: '', basePath: '', lineRange: '', inlineDiff: null, rest: String(e.detail || '') };
    const { tool = '', target, basePath, lineRange, inlineDiff, rest } = parsed;
    const last = steps.at(-1);
    if (e.type === 'cli' && e.merge && last?.type === 'cli' && last.agent === e.agent && last.title === e.title) { last.rest = rest; last.time = e.time; continue }
    if (last && e.type === 'tool' && last.type === 'tool' && last.agent === e.agent && last.kind === kind && last.target === target) {
      last.count++; last.time = e.time; last.rest = rest || last.rest;
      if (Number.isFinite(e.durationMs)) last.durationMs = (Number(last.durationMs) || 0) + Number(e.durationMs);
      if (e.repeated) last.repeated = true;
      if (inlineDiff) last.inlineDiff = { add: (last.inlineDiff?.add || 0) + inlineDiff.add, del: (last.inlineDiff?.del || 0) + inlineDiff.del };
      continue;
    }
    steps.push({ id: e.id, type: e.type, kind, tool, agent: e.agent, title: e.title, target, basePath, lineRange, inlineDiff, rest, time: e.time, count: 1, ...(Number.isFinite(e.durationMs) ? { durationMs: Number(e.durationMs) } : {}), ...(e.repeated ? { repeated: true } : {}) });
  }
  return steps;
}

export function taskFor(s, target, session = '') {
  const own = s.tasks.filter(t => t.target === target && (t.session || '') === (session || '') && s.feed.some(e => e.task === t.id));
  return own.find(t => s.running.includes(t.id)) || own.at(-1) || null;
}

function formatStepTargetHtml(step, project) {
  const isFileStep = step.kind === 'düzenleme' || step.kind === 'okuma';
  let rawWhat = step.type === 'tool' ? step.target : step.type === 'handoff' ? step.title : (step.title || step.rest || '');
  const stText = statusFor(step).text;
  if (step.type === 'cli' && step.title === 'Araç başarısız' && step.rest) {
    const cleanErr = String(step.rest).replace(/<\/?tool_use_error>/gi, '').replace(/^Araç başarısız:\s*/i, '').replace(/^Exit code\s+(-?\d+)/i, 'Çıkış kodu $1').trim();
    return `<code class="step-target" title="${esc(cleanErr)}">${esc(cleanErr.slice(0, 160))}</code>`;
  }
  // "Araç işlemi başarısız · Araç başarısız" gibi aynı anlamlı tekrarları gizle.
  if (step.type === 'cli' && rawWhat && (rawWhat === stText || rawWhat === 'Araç başarısız' || rawWhat === 'CLI başlatıldı' || rawWhat === 'CLI yükledi' || rawWhat === 'Gerçek model')) {
    return '';
  }
  if (!rawWhat) return '';
  if (isFileStep && step.type === 'tool') {
    const cleanPath = step.basePath || step.target;
    const rel = project ? projectRel(cleanPath, project) : '';
    const display = (rel || cleanPath) + (step.lineRange || '');
    const extBadge = fileExtBadgeHtml(cleanPath);
    return extBadge + (rel ? fileLink(rel, display.slice(0, 140)) : `<code class="step-target" title="${esc(display)}">${esc(display.slice(0, 140))}</code>`);
  }
  return `<code class="step-target" title="${esc(rawWhat)}">${esc(String(rawWhat).slice(0, 160))}</code>`;
}

function stepDiffHtml(step, liveDiff) {
  const diff = step.inlineDiff || (step.kind === 'düzenleme' && diffFor(step.basePath || step.target, liveDiff));
  if (!diff || diff.binary || (!diff.add && !diff.del)) return '';
  return '<span class="step-diff">' + (diff.add ? '<span class="diff-add">+' + diff.add + '</span>' : '') + (diff.del ? ' <span class="diff-del">−' + diff.del + '</span>' : '') + '</span>';
}

function stepRow(s, step, { open, live }) {
  const [ico] = STEP_META[step.kind] || STEP_META.diğer, label = statusHtml(step, { live }), who = s.agents.find(a => a.id === step.agent)?.name || 'Katman';
  const counts = stepDiffHtml(step, s.liveDiff);
  const what = step.type === 'tool' ? step.target : step.type === 'handoff' ? step.title : step.rest || step.title;
  const dots = step.kind === 'devir' && live ? '<span class="handoff-dots" aria-hidden="true"><i></i><i></i><i></i></span>' : '';
  const more = open && step.rest && step.type !== 'turn-start' && what !== step.rest ? '<pre class="step-detail">' + esc(step.rest.slice(0, 600)) + '</pre>' : '';
  const target = formatStepTargetHtml(step, s.project);
  const durHtml = Number.isFinite(step.durationMs) && step.durationMs >= 200
    ? '<small class="trace-step-dur mono">' + (step.durationMs < 10000 ? (step.durationMs / 1000).toFixed(1) + ' sn' : Math.round(step.durationMs / 1000) + ' sn') + '</small>'
    : '';
  const repHtml = step.repeated ? '<small class="trace-step-rep" title="Aynı araç bu turda yeniden çağrıldı">tekrar</small>' : '';
  return '<li class="step-card step-' + esc(step.kind) + (live ? ' is-live' : '') + '" data-step="' + esc(step.id) + '">' + icon(ico) +
    '<div class="step-main"><div class="step-line"><b>' + esc(who) + '</b><span class="step-label">' + label + '</span>' + target +
    (step.count > 1 ? '<small class="step-count">×' + step.count + '</small>' : '') + counts + durHtml + repHtml + dots + '<time>' + stamp(step.time) + '</time></div>' + more + '</div></li>';
}

function makeAuthorResolvers(s, team) {
  const authorFor = seg => {
    const ag = (s?.agents || []).find(a => a.id === seg.agent);
    if (!ag) return { glyph: `<span class="il-say-glyph">${icon('bot')}</span>`, name: 'Ajan', tag: '' };
    const md = memberDisplay(s, ag, team);
    const isLead = Boolean(team && ag.id === team.lead);
    return {
      glyph: `<span class="il-say-glyph is-avatar">${avatar(ag)}</span>`,
      name: team ? `${md.roleTop} · ${md.nameBottom}` : ag.name,
      tag: isLead ? 'Lider' : (team ? 'Üye' : 'Ajan')
    };
  };
  const stepAuthorFor = seg => {
    const ag = (s?.agents || []).find(a => a.id === seg.agent);
    if (!ag) return null;
    const md = memberDisplay(s, ag, team);
    return {
      glyph: `<span class="il-step-avatar">${avatar(ag)}</span>`,
      name: team ? md.roleTop : ag.name
    };
  };
  return { authorFor, stepAuthorFor };
}

// Görevin zaten sohbet geçmişinde rapor kartı olarak basılmış son mesajından sonraki canlı olayları alır.
function liveEventsAfterReports(s, taskId, target, session = '') {
  const all = (s?.feed || []).filter(e => e.task === taskId);
  if (!all.length) return [];
  const lastReportMsg = (s?.messages || []).findLast(m => m.task === taskId && m.who !== 'user' && m.who !== 'system' && m.target === target && (m.session || '') === (session || ''));
  if (!lastReportMsg?.time) return all;
  const fresh = all.filter(e => (Number(e.time) || 0) > Number(lastReportMsg.time));
  return fresh.length ? fresh : all.slice(-6);
}

// Paralel ekip üyelerinin ve bireysel ajanın canlı metin akışını birbirini ezmeden ajan bazlı kartlar olarak çizer.
export function renderAgentLiveStreamsHtml(s, task, team, { formatText } = {}) {
  const streams = task?.liveStreams && typeof task.liveStreams === 'object' ? task.liveStreams : null;
  if (!streams) return '';
  const entries = Object.entries(streams)
    .filter(([, v]) => v && String(v.text || '').trim())
    .sort((a, b) => (Number(a[1].time) || 0) - (Number(b[1].time) || 0));
  if (!entries.length) return '';
  const fmt = typeof formatText === 'function' ? formatText : (txt => `<p class="rpt-p">${esc(txt)}</p>`);
  return entries.map(([agentId, rec]) => {
    const ag = (s?.agents || []).find(a => a.id === agentId);
    const md = ag ? memberDisplay(s, ag, team) : null;
    const label = ag ? (team ? `${md.roleTop} · ${md.nameBottom}` : ag.name) : 'Ajan';
    const isLead = Boolean(team && ag && ag.id === team.lead);
    const tag = isLead ? 'Lider' : (team ? 'Üye' : 'Ajan');
    const body = fmt(String(rec.text).trim().slice(-3000));
    return `<div class="live-stream-preview is-agent-stream" data-agent="${esc(agentId)}" role="status" aria-live="polite">`
      + `<div class="live-stream-head">${ag ? avatar(ag) : icon('bot')}<strong>${esc(label)}</strong><span class="live-stream-tag">${esc(tag)}</span><span class="live-stream-pill"><i></i>yazıyor…</span></div>`
      + `<div class="live-stream-body">${body}</div>`
      + `</div>`;
  }).join('');
}

// Detaylı modda Ekip ve Bireysel ajan için Normal Sohbet ile birebir aynı modern .il-stream canlı zaman çizelgesi.
export function liveTimelineHtml(s, target, session = '', { formatText } = {}) {
  const runningIds = Array.isArray(s?.running) ? s.running : [];
  const task = (s?.tasks || []).find(t => runningIds.includes(t.id) && t.target === target && (t.session || '') === (session || ''));
  if (!task) return '';
  const team = (s?.teams || []).find(t => t.id === target);
  const events = liveEventsAfterReports(s, task.id, target, session);
  const { segments } = buildInterleavedSegments(events, task.id, { splitByAgent: Boolean(team) });
  const streamsHtml = renderAgentLiveStreamsHtml(s, task, team, { formatText });
  if (!segments.length) return streamsHtml;
  const { authorFor, stepAuthorFor } = makeAuthorResolvers(s, team);
  return renderInterleavedTimelineHtml(segments, {
    project: s.project || '',
    liveDiff: s.liveDiff || null,
    idPrefix: 'alv-' + task.id,
    openGroups: false,
    openLastGroup: true,
    liveLastGroup: true,
    authorFor,
    stepAuthorFor: team ? stepAuthorFor : null,
    liveVerifyHtml: verifyBadge(task, { compact: true }),
    ...(formatText ? { formatText } : {})
  }) + streamsHtml;
}

export function stepCards(s, target, session = '') {
  const task = taskFor(s, target, session);
  if (!task) return '';
  const allSteps = collectSteps(s.feed, task.id);
  const running = s.running.includes(task.id);
  const team = (s.teams || []).find(t => t.id === target);
  const { hasNarration, segments } = buildInterleavedSegments(s.feed, task.id);
  if (!allSteps.length && !hasNarration) return '';
  const authorFor = seg => {
    const ag = (s.agents || []).find(a => a.id === seg.agent);
    if (!ag) return { glyph: `<span class="il-say-glyph">${icon('bot')}</span>`, name: 'Ajan', tag: '' };
    const md = memberDisplay(s, ag, team);
    const isLead = Boolean(team && ag.id === team.lead);
    return {
      glyph: `<span class="il-say-glyph is-avatar">${avatar(ag)}</span>`,
      name: team ? `${md.roleTop} · ${md.nameBottom}` : ag.name,
      tag: isLead ? 'Lider' : (team ? 'Üye' : 'Ajan')
    };
  };
  const interleavedHtml = running && hasNarration
    ? renderInterleavedTimelineHtml(segments, {
      project: s.project,
      idPrefix: 'alv-' + task.id,
      openGroups: false,
      skipTrailingSteps: true,
      authorFor
    })
    : '';
  const steps = running && hasNarration
    ? (segments.at(-1)?.kind === 'steps' ? segments.at(-1).steps : [])
    : allSteps;
  const older = steps.slice(0, -OPEN_STEPS), recent = steps.slice(-OPEN_STEPS);
  const rows = (list, open) => list.map((st, i) => stepRow(s, st, { open, live: running && open && i === list.length - 1 })).join('');
  const head = '<span>' + icon('activity') + 'Adımlar · ' + esc(task.title || 'Görev') + '</span><small>' + allSteps.length + ' adım' + (running ? ' · sürüyor' : '') + '</small>' + verifyBadge(task, { compact: true });
  const body = (older.length ? '<details class="step-older"><summary>' + older.length + ' önceki adım</summary><ol class="step-list">' + rows(older, false) + '</ol></details>' : '') + (recent.length ? '<ol class="step-list">' + rows(recent, true) + '</ol>' : '');
  return running
    ? interleavedHtml + '<section class="step-cards is-running" aria-label="Görev adımları" aria-live="polite"><header>' + head + '</header>' + body + '</section>'
    : '<details class="step-cards"><summary>' + head + '</summary>' + body + '</details>';
}

const shortClock = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const elapsedText = ms => { const sec = Math.max(0, Math.floor((ms || 0) / 1000)); return sec < 60 ? sec + ' sn' : Math.floor(sec / 60) + ' dk ' + String(sec % 60).padStart(2, '0') + ' sn' };

function stepFromLive(live, busy) {
  if (live?.text) {
    const { tool, target, rest } = parseTool(live.text);
    const kind = live.kind === 'okuyor' && SEARCH_TOOL.test(tool) ? 'arama' : (TOOL_KIND[live.kind] || 'düşünme');
    return { type: 'tool', kind, tool, target, rest, title: live.text, time: live.time || Date.now() };
  }
  if (busy?.activity) {
    const { tool, target, rest } = parseTool(busy.activity);
    if (target) return { type: 'tool', kind: SEARCH_TOOL.test(tool) ? 'arama' : 'diğer', tool, target, rest, title: busy.activity, time: busy.since || Date.now() };
    return { type: 'cli', kind: /düşün|yanıt|hazırlan/i.test(busy.activity) ? 'düşünme' : 'cli', title: busy.activity, target: '', rest: '', time: busy.since || Date.now() };
  }
  if (busy?.stage) {
    return { type: 'turn-start', kind: /plan/i.test(busy.stage) ? 'plan' : 'başla', title: busy.stage, target: '', rest: '', time: busy.since || Date.now() };
  }
  return { type: 'turn-start', kind: 'başla', title: 'Başlatılıyor', target: '', rest: '', time: Date.now() };
}

// Özet modda çalışan ajanlar için sade canlı durum satırı (avatar + ad/rol + animasyon + kısa durum + süre).
export function summaryLiveHtml(s, target, session = '') {
  const runningIds = Array.isArray(s?.running) ? s.running : [];
  const tasks = Array.isArray(s?.tasks) ? s.tasks : [];
  const runningTask = tasks.find(t => runningIds.includes(t.id) && t.target === target && (t.session || '') === (session || ''))
    || tasks.find(t => runningIds.includes(t.id) && t.target === target);
  const team = (s?.teams || []).find(t => t.id === target);
  const person = (s?.agents || []).find(a => a.id === target);
  const members = team ? team.members.map(id => (s?.agents || []).find(a => a.id === id)).filter(Boolean) : person ? [person] : [];
  const busyMap = s?.busy || {};
  let activeAgents = members.filter(a => busyMap[a.id]);
  if (!runningTask && !activeAgents.length) return '';
  if (!activeAgents.length && runningTask) {
    const hintId = runningTask.soloAgent || runningTask.mention || (team ? team.lead : person?.id);
    const fallback = (s?.agents || []).find(a => a.id === hintId) || members[0];
    if (fallback) activeAgents = [fallback];
  }
  if (!activeAgents.length) return '';
  if (team && activeAgents.length > 1) {
    activeAgents = [...activeAgents].sort((a, b) => (a.id === team.lead ? -1 : b.id === team.lead ? 1 : 0));
  }

  const allSteps = runningTask ? collectSteps(s?.feed || [], runningTask.id) : [];
  const rows = activeAgents.map(a => {
    const md = memberDisplay(s, a, team);
    const isLeadRow = Boolean(team && a.id === team.lead);
    const busy = busyMap[a.id];
    const live = s?.live?.[a.id];
    const lastStep = [...allSteps].reverse().find(st => st.agent === a.id) || (activeAgents.length === 1 ? allSteps.at(-1) : null);
    const useLive = live?.text && (!lastStep || (live.time || 0) >= (lastStep.time || 0));
    const bestStep = useLive ? stepFromLive(live, busy) : (lastStep || stepFromLive(live, busy));
    const st = statusFor(bestStep, { live: true });
    const fileHint = shortFileHint(bestStep);
    const focusText = live?.focus && (!live.task || !runningTask || live.task === runningTask.id) ? String(live.focus).trim() : '';
    const statusLabelText = focusText || st.text;
    const since = busy?.since || runningTask?.created || bestStep?.time || Date.now();
    const displayName = md.isAuto ? md.roleTop : (team ? md.nameBottom : a.name);
    const roleText = md.isAuto ? '' : (team ? md.roleTop : md.roleTitle);
    const liveStreamTxt = String(runningTask?.liveStreams?.[a.id]?.text || '').trim();
    const liveSnippet = liveStreamTxt ? liveStreamTxt.slice(-260).replace(/\s+/g, ' ') : '';
    return `<div class="summary-live-row${isLeadRow ? ' is-team-lead' : ''}" data-agent="${esc(a.id)}" data-status="${st.id}" data-anim="${esc(st.anim)}">`
      + `<div class="summary-live-avatar is-living-frame">${typeof document !== 'undefined' ? livingAvatar(a, 'work') : icon('bot')}</div>`
      + `<div class="summary-live-body">`
      + `<div class="summary-live-head">`
      + `<strong class="summary-live-name">${esc(displayName)}</strong>`
      + (roleText ? `<span class="summary-live-sep" aria-hidden="true">—</span><span class="summary-live-role">${esc(roleText)}</span>` : '')
      + `<span class="summary-live-clock">${esc(shortClock(since))}</span>`
      + `</div>`
      + `<div class="summary-live-status">`
      + statusGlyphHtml(st, { live: true })
      + `<span class="summary-live-text${focusText ? ' is-focus' : ''}" title="${esc(statusLabelText)}">${esc(statusLabelText)}</span>`
      + (fileHint ? `<code class="summary-live-file" title="${esc(fileHint)}">${esc(fileHint)}</code>` : '')
      + `<span class="summary-live-dot" aria-hidden="true">·</span>`
      + `<time class="summary-live-elapsed" data-since="${since}" data-compact-time="1">${elapsedText(Date.now() - since)}</time>`
      + `<button type="button" class="summary-live-peek" data-activity-view="detayli" title="Detaylı adımları aç" aria-label="Detaylı adımları aç">${icon('chevron-right')}</button>`
      + `</div>`
      + (liveSnippet ? `<div class="summary-live-stream">${esc(liveSnippet)}</div>` : '')
      + `</div>`
      + `</div>`;
  }).join('');

  let narrationHtml = '';
  if (runningTask) {
    const liveEvents = liveEventsAfterReports(s, runningTask.id, target, session);
    const { hasNarration, segments } = buildInterleavedSegments(liveEvents, runningTask.id, { splitByAgent: Boolean(team) });
    const hasCompletedGroups = segments.length > 1 || (segments.length === 1 && segments[0].kind === 'say');
    if (hasNarration || hasCompletedGroups) {
      const { authorFor, stepAuthorFor } = makeAuthorResolvers(s, team);
      narrationHtml = renderInterleavedTimelineHtml(segments, {
        project: s?.project || '',
        liveDiff: s?.liveDiff || null,
        idPrefix: 'asum-' + runningTask.id,
        openGroups: false,
        skipTrailingSteps: true,
        authorFor,
        stepAuthorFor: team ? stepAuthorFor : null
      });
    }
  }
  return `<div class="summary-live-stack${team ? ' is-team-summary-live' : ''}" data-flow-scope="${team ? 'team' : 'solo'}" role="status" aria-live="polite" aria-label="Canlı ajan durumu">${narrationHtml}${rows}</div>`;
}

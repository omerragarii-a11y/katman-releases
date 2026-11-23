// Sohbet içi adım kartları: görevin feed olaylarını okunur adımlara çevirir.
import { avatar, livingAvatar, esc, icon, memberDisplay, stamp } from './shared.js';
import { verifyBadge } from './verify.js';
import { fileLink, projectRel } from './file-link.js';
import { shortFileHint, statusFor, statusGlyphHtml, statusHtml } from './live-status.js';
import { todoPanel } from './todos.js';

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

// "Edit · src/a.js" → {tool:'Edit', target:'src/a.js', rest:'sonraki satırlar'}
export function parseTool(detail) {
  const [first = '', ...more] = String(detail || '').split('\n'), i = first.indexOf(' · ');
  return { tool: (i < 0 ? first : first.slice(0, i)).trim(), target: i < 0 ? '' : first.slice(i + 3).trim(), rest: more.join('\n').trim() };
}

export function stepKind(e) {
  if (e.type !== 'tool') return TYPE_KIND[e.type] || 'diğer';
  const { tool } = parseTool(e.detail);
  if (SEARCH_TOOL.test(tool) && e.kind !== 'yazıyor') return 'arama';
  return TOOL_KIND[e.kind] || 'diğer';
}

const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
// Düzenlenen dosyanın canlı farkı (+/-) varsa eşleştirir.
export function diffFor(path, liveDiff) {
  const p = norm(path);
  if (!p || !liveDiff?.files) return null;
  return liveDiff.files.find(f => { const n = norm(f.name); return n === p || p.endsWith('/' + n) || n.endsWith('/' + p) }) || null;
}

// Ardışık aynı ajan + tür + hedef olayları tek adımda toplar.
export function collectSteps(feed, taskId) {
  const steps = [];
  for (const e of feed) {
    if (e.task !== taskId || !STEP_TYPES.has(e.type)) continue;
    const kind = stepKind(e), { tool = '', target, rest } = e.type === 'tool' ? parseTool(e.detail) : { target: '', rest: String(e.detail || '') };
    const last = steps.at(-1);
    // Ara token satırları üst üste binmesin: aynı ajanın ardışık ara değeri öncekini günceller.
    if (e.type === 'cli' && e.merge && last?.type === 'cli' && last.agent === e.agent && last.title === e.title) { last.rest = rest; last.time = e.time; continue }
    if (last && e.type === 'tool' && last.type === 'tool' && last.agent === e.agent && last.kind === kind && last.target === target) { last.count++; last.time = e.time; last.rest = rest || last.rest; continue }
    steps.push({ id: e.id, type: e.type, kind, tool, agent: e.agent, title: e.title, target, rest, time: e.time, count: 1 });
  }
  return steps;
}

export function taskFor(s, target, session = '') {
  const own = s.tasks.filter(t => t.target === target && (t.session || '') === (session || '') && s.feed.some(e => e.task === t.id));
  return own.find(t => s.running.includes(t.id)) || own.at(-1) || null;
}

function stepRow(s, step, { open, live }) {
  const [ico] = STEP_META[step.kind] || STEP_META.diğer, label = statusHtml(step, { live }), who = s.agents.find(a => a.id === step.agent)?.name || 'Katman';
  const diff = step.kind === 'düzenleme' && diffFor(step.target, s.liveDiff);
  const counts = diff && !diff.binary ? '<span class="step-diff"><span class="diff-add">+' + diff.add + '</span> <span class="diff-del">−' + diff.del + '</span></span>' : '';
  const what = step.type === 'tool' ? step.target : step.type === 'handoff' ? step.title : step.rest || step.title;
  const dots = step.kind === 'devir' && live ? '<span class="handoff-dots" aria-hidden="true"><i></i><i></i><i></i></span>' : '';
  const more = open && step.rest && step.type !== 'turn-start' && what !== step.rest ? '<pre class="step-detail">' + esc(step.rest.slice(0, 600)) + '</pre>' : '';
  const rel = step.kind === 'düzenleme' && projectRel(step.target, s.project);
  const target = rel ? fileLink(rel, String(what).slice(0, 160)) : what ? '<code class="step-target" title="' + esc(what) + '">' + esc(String(what).slice(0, 160)) + '</code>' : '';
  return '<li class="step-card step-' + esc(step.kind) + (live ? ' is-live' : '') + '" data-step="' + esc(step.id) + '">' + icon(ico) +
    '<div class="step-main"><div class="step-line"><b>' + esc(who) + '</b><span class="step-label">' + label + '</span>' + target +
    (step.count > 1 ? '<small class="step-count">×' + step.count + '</small>' : '') + counts + dots + '<time>' + stamp(step.time) + '</time></div>' + more + '</div></li>';
}

export function stepCards(s, target, session = '') {
  const task = taskFor(s, target, session);
  if (!task) return '';
  const steps = collectSteps(s.feed, task.id);
  if (!steps.length) return '';
  const running = s.running.includes(task.id), older = steps.slice(0, -OPEN_STEPS), recent = steps.slice(-OPEN_STEPS);
  const rows = (list, open) => list.map((st, i) => stepRow(s, st, { open, live: running && open && i === list.length - 1 })).join('');
  const head = '<span>' + icon('activity') + 'Adımlar · ' + esc(task.title || 'Görev') + '</span><small>' + steps.length + ' adım' + (running ? ' · sürüyor' : '') + '</small>' + verifyBadge(task, { compact: true });
  const body = (older.length ? '<details class="step-older"><summary>' + older.length + ' önceki adım</summary><ol class="step-list">' + rows(older, false) + '</ol></details>' : '') + '<ol class="step-list">' + rows(recent, true) + '</ol>';
  return running
    ? '<section class="step-cards is-running" aria-label="Görev adımları" aria-live="polite"><header>' + head + '</header>' + body + '</section>'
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

  const allSteps = runningTask ? collectSteps(s?.feed || [], runningTask.id) : [];
  const rows = activeAgents.map(a => {
    const md = memberDisplay(s, a, team);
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
    return `<div class="summary-live-row" data-agent="${esc(a.id)}" data-status="${st.id}" data-anim="${esc(st.anim)}">`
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
      + `</div>`
      + `</div>`;
  }).join('');

  const checklistHtml = todoPanel(s, target, session, { compact: true });
  return `<div class="summary-live-stack" role="status" aria-live="polite" aria-label="Canlı ajan durumu">${checklistHtml}${rows}</div>`;
}

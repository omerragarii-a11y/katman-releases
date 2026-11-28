// Ofis görünümü altındaki Canlı Oturumlar (Ekip, Bireysel, Normal CLI, Terminal) ve geliştirilmiş Çalışma Akışı.
import { avatar, livingAvatar, esc, icon, mark, registry, memberDisplay, stamp, terminalAgentsOf } from './shared.js';
import { collectSteps, parseTool } from './step-cards.js';
import { shortFileHint, statusFor, statusGlyphHtml } from './live-status.js';
import { NORMAL_TARGET, GENERAL_NAME } from './session-list.js';

export const LIVE_MAX_VISIBLE = 6;

const SEARCH_TOOL = /^(grep|glob|search|find|list|ls|rg|web_?search|websearch|codegraph)/i;
const TOOL_KIND = { okuyor: 'okuma', yazıyor: 'düzenleme', komut: 'komut', test: 'test', düşünüyor: 'düşünme' };

const MODE_META = Object.freeze({
  team: { label: 'Ekip', icon: 'users', tone: 'team' },
  individual: { label: 'Bireysel', icon: 'user', tone: 'individual' },
  normal: { label: 'CLI Sohbet', icon: 'terminal', tone: 'normal' },
  terminal: { label: 'Terminal', icon: 'square-terminal', tone: 'terminal' },
  external: { label: 'Harici', icon: 'orbit', tone: 'external' }
});

const EXTERNAL_APP_ICON = Object.freeze({ antigravity: 'orbit', claude: 'sparkles', codex: 'cpu' });
const EXTERNAL_FALLBACK_STATUS = 'Harici uygulamada çalışıyor';

function externalAppIcon(app) {
  return EXTERNAL_APP_ICON[app] || 'external-link';
}

// Görev panosundan harici uygulamaya (Antigravity, Claude, Codex) gönderilmiş ve hâlâ süren işler.
export function collectExternalRuns(tasks, now = Date.now()) {
  const out = [];
  for (const task of Array.isArray(tasks) ? tasks : []) {
    const run = task?.externalRun;
    if (!run || typeof run !== 'object' || !run.label) continue;
    if (run.completedAt || task.status !== 'Yapılıyor') continue;
    const lastNote = Array.isArray(task.notes) ? task.notes.at(-1) : null;
    const noteText = String(lastNote?.text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const step = { type: 'cli', kind: 'cli', title: noteText || EXTERNAL_FALLBACK_STATUS, target: '', rest: '' };
    const label = String(run.label);
    out.push({
      key: `external:${task.id}`,
      mode: 'external',
      ...MODE_META.external,
      label,
      icon: externalAppIcon(run.app),
      app: String(run.app || ''),
      target: task.id,
      sessionId: task.id,
      sessionName: task.title || 'Görev',
      subtitle: [label, run.targetTitle, run.viaMcp ? 'MCP bağlı' : ''].filter(Boolean).join(' · '),
      taskTitle: task.title || '',
      primaryAgent: null,
      activeAgents: [],
      activeCount: 1,
      engine: '',
      status: statusFor(step, { live: true }),
      fileHint: '',
      since: Number(run.startedAt) || Number(task.timing?.runningSince) || now,
      action: 'openTask'
    });
  }
  return out;
}

export function formatLiveElapsed(ms) {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  if (sec < 60) return `${sec} sn`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} dk ${String(sec % 60).padStart(2, '0')} sn`;
  const hr = Math.floor(min / 60);
  return `${hr} sa ${String(min % 60).padStart(2, '0')} dk`;
}

export function visibleSlotsForWidth(width, maxVisible = LIVE_MAX_VISIBLE) {
  const w = Number(width) || 0;
  if (w >= 1040) return Math.min(maxVisible, 6);
  if (w >= 840) return Math.min(maxVisible, 4);
  if (w >= 620) return Math.min(maxVisible, 3);
  if (w >= 410) return Math.min(maxVisible, 2);
  return 1;
}

export function clampLiveOffset(offset, total, visible) {
  const maxOffset = Math.max(0, (Number(total) || 0) - Math.max(1, Number(visible) || 1));
  return Math.max(0, Math.min(Number(offset) || 0, maxOffset));
}

function stepFromLive(live, busy, fallbackText = 'Çalışıyor') {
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
  return { type: 'tool', kind: 'düşünme', title: fallbackText, target: '', rest: '', time: Date.now() };
}

function sessionTitleFor(s, target, sessionId, task) {
  const entry = (s?.sessions || []).find(v => v.target === target && (v.id || '') === (sessionId || ''));
  if (entry?.name) return entry.name;
  if (task?.title) {
    const clean = String(task.title).trim();
    if (clean) return clean.length > 48 ? clean.slice(0, 45) + '…' : clean;
  }
  return GENERAL_NAME;
}

// Tüm modlarda (Ekip, Bireysel, Normal CLI, Ajantik Terminal) şu an aktif çalışan oturumları toplar.
export function collectLiveSessions(s, now = Date.now()) {
  if (!s) return [];
  const items = [];
  const seenKeys = new Set();
  const runningIds = new Set(Array.isArray(s.running) ? s.running : []);
  const tasks = Array.isArray(s.tasks) ? s.tasks : [];
  const teams = Array.isArray(s.teams) ? s.teams : [];
  const agents = Array.isArray(s.agents) ? s.agents : [];
  const busyMap = s.busy || {};
  const liveMap = s.live || {};
  const feed = Array.isArray(s.feed) ? s.feed : [];

  const teamById = new Map(teams.map(t => [t.id, t]));
  const agentById = new Map(agents.map(a => [a.id, a]));
  const coveredAgents = new Set();

  // 1 & 2) Çalışan Ekip ve Bireysel görev oturumları
  for (const task of tasks) {
    if (!runningIds.has(task.id)) continue;
    const team = teamById.get(task.target) || null;
    const soloAgent = !team ? (agentById.get(task.target) || null) : null;
    if (!team && !soloAgent) continue;

    const mode = team ? 'team' : 'individual';
    const sessionId = task.session || '';
    const key = `${mode}:${task.target}:${sessionId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const members = team
      ? (team.members || []).map(id => agentById.get(id)).filter(Boolean)
      : [soloAgent];

    let activeAgents = members.filter(a => busyMap[a.id] && (!busyMap[a.id].task || busyMap[a.id].task === task.id));
    if (!activeAgents.length) activeAgents = members.filter(a => busyMap[a.id]);
    if (!activeAgents.length) {
      const hintId = task.soloAgent || task.mention || (team ? team.lead : soloAgent.id);
      const fallback = agentById.get(hintId) || members[0];
      if (fallback) activeAgents = [fallback];
    }
    for (const a of activeAgents) coveredAgents.add(a.id);

    const primary = activeAgents[0] || null;
    const md = primary ? memberDisplay(s, primary, team) : null;
    const busy = primary ? busyMap[primary.id] : null;
    const live = primary ? liveMap[primary.id] : null;
    const allSteps = collectSteps(feed, task.id);
    const lastStep = (primary && [...allSteps].reverse().find(st => st.agent === primary.id)) || allSteps.at(-1) || null;
    const useLive = Boolean(live?.text && (!lastStep || (live.time || 0) >= (lastStep.time || 0)));
    const bestStep = useLive ? stepFromLive(live, busy) : (lastStep || stepFromLive(live, busy));
    const baseStatus = statusFor(bestStep, { live: true });
    const focusText = live?.focus && (!live.task || live.task === task.id) ? String(live.focus).trim() : '';
    const status = focusText ? { ...baseStatus, text: focusText } : baseStatus;
    const fileHint = shortFileHint(bestStep);

    const activeSinces = activeAgents.map(a => Number(busyMap[a.id]?.since) || 0).filter(Boolean);
    const since = activeSinces.length ? Math.min(...activeSinces) : (Number(task.created) || Number(bestStep?.time) || now);

    const sessionName = sessionTitleFor(s, task.target, sessionId, task);
    const agentLabel = primary ? (md.isAuto ? md.roleTop : (team ? md.nameBottom : primary.name)) : '';
    const subtitle = team
      ? [team.name, agentLabel].filter(Boolean).join(' · ')
      : [agentLabel, md?.isAuto ? '' : md?.roleTitle].filter(Boolean).join(' · ');

    items.push({
      key,
      mode,
      ...MODE_META[mode],
      target: task.target,
      sessionId,
      sessionName,
      subtitle,
      taskTitle: task.title || '',
      primaryAgent: primary,
      activeAgents,
      activeCount: Math.max(1, activeAgents.length),
      engine: primary?.engine || '',
      status,
      fileHint,
      since,
      action: 'openSession'
    });
  }

  // Fallback: runningIds henüz yansımasa bile s.busy içinde kalan ajanlar
  for (const [agentId, busy] of Object.entries(busyMap)) {
    if (!busy || coveredAgents.has(agentId)) continue;
    const agent = agentById.get(agentId);
    if (!agent) continue;
    const task = busy.task ? tasks.find(t => t.id === busy.task) : null;
    const team = (task && teamById.get(task.target)) || (busy.team ? teams.find(t => (t.members || []).includes(agentId)) : null);
    const mode = team ? 'team' : 'individual';
    const target = team ? team.id : agent.id;
    const sessionId = task?.session || '';
    const key = `${mode}:${target}:${sessionId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const md = memberDisplay(s, agent, team);
    const live = liveMap[agent.id];
    const bestStep = stepFromLive(live, busy);
    const baseStatus = statusFor(bestStep, { live: true });
    const focusText = String(live?.focus || '').trim();
    const status = focusText ? { ...baseStatus, text: focusText } : baseStatus;
    const fileHint = shortFileHint(bestStep);
    const since = Number(busy.since) || Number(task?.created) || now;
    const sessionName = sessionTitleFor(s, target, sessionId, task);
    const agentLabel = md.isAuto ? md.roleTop : (team ? md.nameBottom : agent.name);
    const subtitle = team ? `${team.name} · ${agentLabel}` : [agentLabel, md.isAuto ? '' : md.roleTitle].filter(Boolean).join(' · ');

    items.push({
      key,
      mode,
      ...MODE_META[mode],
      target,
      sessionId,
      sessionName,
      subtitle,
      taskTitle: task?.title || '',
      primaryAgent: agent,
      activeAgents: [agent],
      activeCount: 1,
      engine: agent.engine || '',
      status,
      fileHint,
      since,
      action: 'openSession'
    });
  }

  // 3) Normal Sohbet / Doğrudan CLI oturumları
  const normalRunningSet = new Set(Array.isArray(s.normalChatRunning) ? s.normalChatRunning : []);
  for (const chat of s.normalChats || []) {
    const liveMsg = (chat.messages || []).findLast(m => m.role === 'assistant' && m.running);
    const isRunning = normalRunningSet.has(chat.id) || Boolean(liveMsg);
    if (!isRunning) continue;

    const key = `normal:${chat.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const msgSteps = liveMsg ? collectSteps((liveMsg.steps || []).map(st => ({ ...st, task: liveMsg.id })), liveMsg.id) : [];
    const lastStep = msgSteps.at(-1) || null;
    const rawStatus = liveMsg?.liveStatus?.text || '';
    let bestStep = lastStep;
    if (!bestStep) {
      if (rawStatus && !/^yanıt hazırlanıyor/i.test(rawStatus)) {
        const { tool, target, rest } = parseTool(rawStatus);
        bestStep = target
          ? { type: 'tool', kind: SEARCH_TOOL.test(tool) ? 'arama' : 'diğer', tool, target, rest, title: rawStatus }
          : { type: 'cli', kind: 'cli', title: rawStatus, target: '', rest: '' };
      } else {
        bestStep = { type: 'tool', kind: 'düşünme', title: 'Düşünüyor', target: '', rest: '' };
      }
    }
    const baseStatus = statusFor(bestStep, { live: true });
    const focusText = String(liveMsg?.liveFocus?.text || '').trim();
    const status = focusText ? { ...baseStatus, text: focusText } : baseStatus;
    const fileHint = shortFileHint(bestStep);
    const engine = liveMsg?.engine || chat.engine || 'codex';
    const provider = registry[engine]?.name || engine;
    const since = Number(liveMsg?.liveStatus?.since) || Number(liveMsg?.time) || Number(chat.updatedAt) || now;

    items.push({
      key,
      mode: 'normal',
      ...MODE_META.normal,
      target: NORMAL_TARGET,
      sessionId: chat.id,
      sessionName: chat.title || 'Yeni sohbet',
      subtitle: [provider, chat.model || 'Doğrudan CLI'].filter(Boolean).join(' · '),
      taskTitle: '',
      primaryAgent: null,
      activeAgents: [],
      activeCount: 1,
      engine,
      status,
      fileHint,
      since,
      action: 'openSession'
    });
  }

  // 4) Çalışan Ajantik Terminal oturumları
  for (const termAgent of terminalAgentsOf(s)) {
    if (!termAgent.working) continue;
    const key = `terminal:${termAgent.terminalId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const raw = termAgent.activity || 'Terminalde çalışıyor';
    const { tool, target, rest } = parseTool(raw);
    const bestStep = target
      ? { type: 'tool', kind: 'komut', tool, target, rest, title: raw }
      : { type: 'tool', kind: 'komut', tool: '', target: raw, rest: '', title: raw };
    const status = statusFor(bestStep, { live: true });
    const fileHint = shortFileHint(bestStep);
    const provider = registry[termAgent.engine]?.name || termAgent.engine;
    const since = Number(termAgent.workSince) || Number(termAgent.startedAt) || now;

    items.push({
      key,
      mode: 'terminal',
      ...MODE_META.terminal,
      target: termAgent.terminalId,
      sessionId: termAgent.terminalId,
      sessionName: termAgent.name,
      subtitle: [provider, termAgent.model || 'Canlı terminal'].filter(Boolean).join(' · '),
      taskTitle: '',
      primaryAgent: termAgent,
      activeAgents: [termAgent],
      activeCount: 1,
      engine: termAgent.engine || '',
      status,
      fileHint,
      since,
      action: 'watchTerminal'
    });
  }

  // 4b) Harici uygulamaya gönderilmiş görevler (Antigravity, Claude, Codex)
  for (const ext of collectExternalRuns(tasks, now)) {
    if (seenKeys.has(ext.key)) continue;
    seenKeys.add(ext.key);
    items.push(ext);
  }

  // 5) Ortak klasör yazma kilidi bekleyen oturumlar (Normal CLI, Bireysel, Ekip)
  for (const task of tasks) {
    if (!task.queued || task.waitInfo?.reason !== 'workdir-busy') continue;
    const team = teamById.get(task.target) || null;
    const soloAgent = !team ? (agentById.get(task.target) || null) : null;
    if (!team && !soloAgent) continue;
    const mode = team ? 'team' : 'individual';
    const sessionId = task.session || '';
    const key = `${mode}:${task.target}:${sessionId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const primary = team ? (agentById.get(task.soloAgent || task.mention || team.lead) || null) : soloAgent;
    const w = task.waitInfo;
    const holder = [w.holderSession || 'Başka oturum', w.files?.length ? w.files.slice(0, 2).join(', ') : ''].filter(Boolean).join(' · ');
    items.push({
      key,
      mode,
      ...MODE_META[mode],
      target: task.target,
      sessionId,
      sessionName: sessionTitleFor(s, task.target, sessionId, task),
      subtitle: 'Bekliyor · ' + holder,
      taskTitle: task.title || '',
      primaryAgent: primary,
      activeAgents: primary ? [primary] : [],
      activeCount: 1,
      engine: primary?.engine || '',
      status: { id: 'wait', text: 'Yazma kilidi bekleniyor', icon: 'lock', anim: 'none' },
      fileHint: w.files?.[0] || '',
      since: Number(task.queued) || now,
      waiting: true,
      action: 'openSession'
    });
  }
  for (const chat of s.normalChats || []) {
    const waitingItem = (chat.queue || []).find(q => q.waitInfo?.reason === 'workdir-busy');
    if (!waitingItem) continue;
    const key = `normal:${chat.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const w = waitingItem.waitInfo;
    const holder = [w.holderSession || 'Başka oturum', w.files?.length ? w.files.slice(0, 2).join(', ') : ''].filter(Boolean).join(' · ');
    items.push({
      key,
      mode: 'normal',
      ...MODE_META.normal,
      target: NORMAL_TARGET,
      sessionId: chat.id,
      sessionName: chat.title || 'Yeni sohbet',
      subtitle: 'Bekliyor · ' + holder,
      taskTitle: '',
      primaryAgent: null,
      activeAgents: [],
      activeCount: 1,
      engine: chat.engine || 'codex',
      status: { id: 'wait', text: 'Yazma kilidi bekleniyor', icon: 'lock', anim: 'none' },
      fileHint: w.files?.[0] || '',
      since: Number(waitingItem.time) || now,
      waiting: true,
      action: 'openSession'
    });
  }

  // Kararlı sıralama: başlangıç zamanı artan, eşitse key ile deterministik (yeni oturum gelince kartlar zıplamaz).
  return items.sort((a, b) => (a.since - b.since) || a.key.localeCompare(b.key));
}

function avatarHtmlForItem(item) {
  if (item.primaryAgent) {
    const extraCount = item.activeCount > 1 ? item.activeCount - 1 : 0;
    const mainPortrait = livingAvatar(item.primaryAgent, 'work');
    const extras = extraCount
      ? `<span class="ls-extra-badge" title="${item.activeCount} ajan birlikte çalışıyor">+${extraCount}</span>`
      : '';
    return `<div class="ls-avatar is-agent">${mainPortrait}<span class="ls-live-dot" aria-hidden="true"></span>${extras}</div>`;
  }
  if (item.mode === 'external') {
    return `<div class="ls-avatar is-cli is-external"><span class="ls-ext-mark">${icon(externalAppIcon(item.app))}</span><span class="ls-cli-orbit" aria-hidden="true"></span><span class="ls-live-dot" aria-hidden="true"></span></div>`;
  }
  return `<div class="ls-avatar is-cli">${mark(item.engine)}<span class="ls-cli-orbit" aria-hidden="true"></span><span class="ls-live-dot" aria-hidden="true"></span></div>`;
}

function cardAttrs(item) {
  if (item.action === 'watchTerminal') {
    return `data-action="watchTerminal" data-id="${esc(item.sessionId)}"`;
  }
  if (item.action === 'openTask') {
    return `data-action="task" data-id="${esc(item.sessionId)}"`;
  }
  return `data-action="openSession" data-target="${esc(item.target)}" data-session="${esc(item.sessionId)}"`;
}

function statusInnerHtml(item) {
  const filePart = item.fileHint
    ? `<code class="ls-status-file" title="${esc(item.fileHint)}">${esc(item.fileHint)}</code>`
    : '';
  return statusGlyphHtml(item.status, { live: true })
    + `<span class="ls-status-text" title="${esc(item.status.text)}">${esc(item.status.text)}</span>`
    + filePart;
}

export function renderLiveCard(item, now = Date.now()) {
  const footLabel = item.mode === 'team' && item.activeCount > 1
    ? `${item.activeCount} ajan çalışıyor`
    : 'Şu an çalışıyor';
  const elapsed = formatLiveElapsed(now - item.since);
  const fullTitle = [item.sessionName, item.subtitle, item.status?.text].filter(Boolean).join(' · ');

  return `<button type="button" class="ls-card is-${esc(item.tone)}" data-live-key="${esc(item.key)}" data-mode="${esc(item.mode)}" data-status="${item.status.id}" data-anim="${esc(item.status.anim)}" ${cardAttrs(item)} title="${esc(fullTitle)}">
    <span class="ls-top-rail" aria-hidden="true"><i></i></span>
    <div class="ls-card-meta">
      <span class="ls-mode-pill is-${esc(item.tone)}">${icon(item.icon)}<span>${esc(item.label)}</span></span>
      <time class="ls-elapsed mono" data-since="${item.since}" data-compact-time="1">${esc(elapsed)}</time>
    </div>
    <div class="ls-card-head">
      ${avatarHtmlForItem(item)}
      <div class="ls-ident">
        <strong class="ls-title">${esc(item.sessionName)}</strong>
        <small class="ls-sub">${esc(item.subtitle)}</small>
      </div>
    </div>
    <div class="ls-status-bar" data-ls-status>
      ${statusInnerHtml(item)}
    </div>
    <div class="ls-card-foot">
      <span class="ls-state-tag"><i class="ls-beacon" aria-hidden="true"></i><span data-ls-foot-label>${esc(footLabel)}</span></span>
      <span class="ls-open-cue">${item.action === 'openTask' ? 'Görevi aç' : 'İzle'} ${icon('arrow-up-right')}</span>
    </div>
  </button>`;
}

function modeSummaryHtml(items) {
  const counts = { team: 0, individual: 0, normal: 0, terminal: 0, external: 0 };
  for (const it of items) if (it.mode in counts) counts[it.mode]++;
  const parts = [];
  if (counts.external) parts.push(`<span class="ls-sum-chip is-external">${counts.external} Harici</span>`);
  if (counts.team) parts.push(`<span class="ls-sum-chip is-team">${counts.team} Ekip</span>`);
  if (counts.individual) parts.push(`<span class="ls-sum-chip is-individual">${counts.individual} Bireysel</span>`);
  if (counts.normal) parts.push(`<span class="ls-sum-chip is-normal">${counts.normal} CLI</span>`);
  if (counts.terminal) parts.push(`<span class="ls-sum-chip is-terminal">${counts.terminal} Terminal</span>`);
  return parts.join('');
}

// Modül içi karusel ve titreşimsiz güncelleme durumu
const carousel = {
  offset: 0,
  visible: LIVE_MAX_VISIBLE,
  total: 0,
  lastKeys: '',
  ro: null,
  hostRef: null
};

function syncCarouselDom(host) {
  if (!host) return;
  const viewport = host.querySelector('.ls-viewport');
  const track = host.querySelector('.ls-track');
  if (!viewport || !track) return;

  const vis = visibleSlotsForWidth(viewport.clientWidth || host.clientWidth || 1200, LIVE_MAX_VISIBLE);
  carousel.visible = vis;
  carousel.offset = clampLiveOffset(carousel.offset, carousel.total, vis);

  const overflow = carousel.total > vis;
  const displayCols = overflow ? vis : Math.max(1, carousel.total);
  host.classList.toggle('is-overflow', overflow);
  host.classList.toggle('is-compact-count', !overflow && carousel.total > 0 && carousel.total <= 3);
  track.style.setProperty('--ls-vis', String(overflow ? vis : displayCols));
  track.style.setProperty('--ls-offset', String(carousel.offset));

  const maxOffset = Math.max(0, carousel.total - vis);
  const prevBtn = host.querySelector('[data-live-nav="prev"]');
  const nextBtn = host.querySelector('[data-live-nav="next"]');
  if (prevBtn) {
    prevBtn.hidden = !overflow;
    prevBtn.disabled = carousel.offset <= 0;
  }
  if (nextBtn) {
    nextBtn.hidden = !overflow;
    nextBtn.disabled = carousel.offset >= maxOffset;
  }
  const rangeEl = host.querySelector('[data-ls-range]');
  if (rangeEl) {
    if (overflow) {
      const start = carousel.offset + 1;
      const end = Math.min(carousel.total, carousel.offset + vis);
      rangeEl.textContent = `${start}–${end} / ${carousel.total}`;
      rangeEl.hidden = false;
    } else {
      rangeEl.hidden = true;
    }
  }
}

export function stepLiveCarousel(host, delta) {
  if (!host || !carousel.total) return;
  carousel.offset = clampLiveOffset(carousel.offset + delta, carousel.total, carousel.visible);
  syncCarouselDom(host);
}

export function resetLiveCarouselState() {
  carousel.offset = 0;
  carousel.total = 0;
  carousel.lastKeys = '';
  if (carousel.ro) {
    try { carousel.ro.disconnect(); } catch {}
    carousel.ro = null;
  }
  carousel.hostRef = null;
}

function bindLiveCarousel(host) {
  if (host.dataset.lsBound === '1') return;
  host.dataset.lsBound = '1';

  host.addEventListener('click', e => {
    const navBtn = e.target.closest('[data-live-nav]');
    if (!navBtn || navBtn.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    stepLiveCarousel(host, navBtn.dataset.liveNav === 'next' ? 1 : -1);
  });

  host.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') {
      if (carousel.total > carousel.visible) {
        e.preventDefault();
        stepLiveCarousel(host, 1);
      }
    } else if (e.key === 'ArrowLeft') {
      if (carousel.total > carousel.visible) {
        e.preventDefault();
        stepLiveCarousel(host, -1);
      }
    }
  });

  let wheelLock = 0;
  host.addEventListener('wheel', e => {
    if (carousel.total <= carousel.visible) return;
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (!dx) return;
    e.preventDefault();
    const now = Date.now();
    if (now - wheelLock < 140) return;
    wheelLock = now;
    stepLiveCarousel(host, dx > 0 ? 1 : -1);
  }, { passive: false });

  if (typeof ResizeObserver !== 'undefined') {
    if (carousel.ro) {
      try { carousel.ro.disconnect(); } catch {}
    }
    carousel.ro = new ResizeObserver(() => syncCarouselDom(host));
    carousel.ro.observe(host);
  }
  carousel.hostRef = host;
}

function patchExistingCards(host, items) {
  const byKey = new Map(items.map(it => [it.key, it]));
  for (const card of host.querySelectorAll('.ls-card[data-live-key]')) {
    const item = byKey.get(card.dataset.liveKey);
    if (!item) continue;
    card.dataset.status = String(item.status.id);
    card.dataset.anim = item.status.anim;

    const titleEl = card.querySelector('.ls-title');
    if (titleEl && titleEl.textContent !== item.sessionName) titleEl.textContent = item.sessionName;

    const subEl = card.querySelector('.ls-sub');
    if (subEl && subEl.textContent !== item.subtitle) subEl.textContent = item.subtitle;

    const statusBar = card.querySelector('[data-ls-status]');
    if (statusBar) {
      const nextStatusSig = `${item.status.id}|${item.status.anim}|${item.status.text}|${item.fileHint}`;
      if (statusBar.dataset.sig !== nextStatusSig) {
        statusBar.dataset.sig = nextStatusSig;
        statusBar.innerHTML = statusInnerHtml(item);
      }
    }

    const timeEl = card.querySelector('time[data-since]');
    if (timeEl && Number(timeEl.dataset.since) !== item.since) {
      timeEl.dataset.since = String(item.since);
      timeEl.textContent = formatLiveElapsed(Date.now() - item.since);
    }

    const footEl = card.querySelector('[data-ls-foot-label]');
    const nextFoot = item.mode === 'team' && item.activeCount > 1 ? `${item.activeCount} ajan çalışıyor` : 'Şu an çalışıyor';
    if (footEl && footEl.textContent !== nextFoot) footEl.textContent = nextFoot;
  }
}

export function renderLiveSessionsPanel(host, s) {
  if (!host) return;
  bindLiveCarousel(host);

  const items = collectLiveSessions(s);
  const count = items.length;
  carousel.total = count;

  const badgeEl = document.getElementById('officeLiveCount');
  if (badgeEl) {
    badgeEl.className = 'ls-count-pill' + (count ? ' is-active' : '');
    badgeEl.innerHTML = count
      ? `<i class="ls-beacon" aria-hidden="true"></i><span>${count} çalışıyor</span>`
      : `<i class="ls-idle-dot" aria-hidden="true"></i><span>0 çalışıyor</span>`;
  }
  const sumEl = document.getElementById('officeLiveSummary');
  if (sumEl) sumEl.innerHTML = modeSummaryHtml(items);

  if (!count) {
    if (carousel.lastKeys !== '__empty__') {
      carousel.lastKeys = '__empty__';
      carousel.offset = 0;
      host.classList.remove('is-overflow', 'is-compact-count');
      host.innerHTML = `<div class="ls-empty" role="status">
        <div class="ls-empty-emblem" aria-hidden="true">${icon('radio')}</div>
        <div class="ls-empty-copy">
          <strong>Şu an çalışan oturum yok</strong>
          <small>Ekip modu, bireysel ajan, normal CLI sohbeti veya terminal başlattığında canlı durum, ajan görüntüsü ve geçen süre burada anlık görünür.</small>
        </div>
        <div class="ls-empty-acts">
          <button type="button" class="mini" data-page="chat">${icon('messages-square')}Sohbetlere git</button>
          <button type="button" class="mini primary" data-action="task">${icon('plus')}Görev ver</button>
        </div>
      </div>`;
    }
    return;
  }

  const nextKeys = items.map(it => `${it.key}:${it.primaryAgent?.id || it.engine}:${it.activeCount}`).join('|');
  if (carousel.lastKeys === nextKeys && host.querySelector('.ls-track')) {
    patchExistingCards(host, items);
    syncCarouselDom(host);
    return;
  }

  carousel.lastKeys = nextKeys;
  const now = Date.now();
  host.innerHTML = `<div class="ls-shell" tabindex="0" role="region" aria-label="Canlı çalışan oturumlar">
    <button type="button" class="ls-nav-btn is-prev" data-live-nav="prev" aria-label="Önceki oturuma kaydır" title="Önceki oturum (Sol ok)">${icon('chevron-left')}</button>
    <div class="ls-viewport">
      <div class="ls-track">${items.map(it => renderLiveCard(it, now)).join('')}</div>
    </div>
    <button type="button" class="ls-nav-btn is-next" data-live-nav="next" aria-label="Sonraki oturuma kaydır" title="Sonraki oturum (Sağ ok)">${icon('chevron-right')}</button>
  </div>
  <div class="ls-rail-meta">
    <span class="ls-hint">${icon('mouse-pointer-click')}Kartlara tıklayarak ilgili canlı oturuma geçebilirsin</span>
    <span class="ls-range mono" data-ls-range hidden></span>
  </div>`;

  // Her kartın ilk status imzasını kaydet ki ilk patch'te gereksiz repaint olmasın
  const byKey = new Map(items.map(it => [it.key, it]));
  for (const card of host.querySelectorAll('.ls-card[data-live-key]')) {
    const it = byKey.get(card.dataset.liveKey);
    const sb = card.querySelector('[data-ls-status]');
    if (it && sb) sb.dataset.sig = `${it.status.id}|${it.status.anim}|${it.status.text}|${it.fileHint}`;
  }
  syncCarouselDom(host);
}

// ============================================================================
// GELİŞTİRİLMİŞ ÇALIŞMA AKIŞI (Ofis alt akışı)
// ============================================================================
const HIGH_SIGNAL_TYPES = new Set(['done', 'error', 'question', 'plan', 'handoff', 'conflict', 'test-pass', 'test-fail', 'resume', 'quota']);
const FLOW_ICONS = {
  plan: 'list-checks',
  done: 'circle-check',
  question: 'message-circle-question',
  tool: 'square-terminal',
  handoff: 'route',
  error: 'circle-alert',
  conflict: 'triangle-alert',
  'test-pass': 'circle-check-big',
  'test-fail': 'circle-x',
  resume: 'rotate-cw',
  quota: 'hourglass',
  retry: 'refresh-cw'
};
const FLOW_TONES = {
  done: 'mint',
  'test-pass': 'mint',
  error: 'coral',
  'test-fail': 'coral',
  conflict: 'amber',
  question: 'amber',
  plan: 'acid',
  handoff: 'violet',
  resume: 'ice',
  quota: 'amber',
  retry: 'amber'
};

// Ofis altındaki "Çalışma akışı" için en anlamlı son hareketleri (ajan + ekip + normal CLI) birleştirir.
export function recentOfficeFeed(s, limit = 5) {
  if (!s) return [];
  const rawFeed = Array.isArray(s.feed) ? s.feed : [];
  const highSignal = rawFeed.filter(e => HIGH_SIGNAL_TYPES.has(e.type));
  const pool = highSignal.length ? [...highSignal] : rawFeed.filter(e => e.type !== 'turn-end');

  // Normal CLI sohbetlerinin biten/hatalı son turları feed'de henüz yoksa akışa yansıt
  const feedNormalIds = new Set(rawFeed.filter(e => e.normalChat).map(e => e.task));
  for (const chat of s.normalChats || []) {
    const finished = [...(chat.messages || [])].reverse().find(m => m.role === 'assistant' && !m.running && (m.text || m.error));
    if (!finished || feedNormalIds.has(finished.id)) continue;
    pool.push({
      id: 'nc-flow:' + finished.id,
      time: Number(finished.time || chat.updatedAt || 0) + Number(finished.durationMs || 0),
      type: finished.error ? 'error' : 'done',
      title: finished.error ? 'CLI oturumu durdu' : 'CLI yanıtı tamamlandı',
      agent: null,
      task: finished.id,
      detail: finished.error || String(finished.text || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      normalChat: chat.id,
      engine: finished.engine || chat.engine,
      sessionTitle: chat.title || 'Yeni sohbet'
    });
  }

  return pool
    .sort((a, b) => (Number(b.time) || 0) - (Number(a.time) || 0))
    .slice(0, limit);
}

export function renderOfficeFlowHtml(s, limit = 5) {
  const items = recentOfficeFeed(s, limit);
  if (!items.length) {
    return `<div class="feedempty"><div class="square">${icon('activity')}</div><div><strong>Henüz bir çalışma başlamadı</strong><small>İlk görevi bir ajana, takıma veya normal CLI sohbetine gönder. Devirleri, yanıtları ve sonuçları burada izleyebilirsin.</small></div></div>`;
  }

  const agents = Array.isArray(s.agents) ? s.agents : [];
  const teams = Array.isArray(s.teams) ? s.teams : [];
  const tasks = Array.isArray(s.tasks) ? s.tasks : [];

  return items.map(e => {
    const tone = FLOW_TONES[e.type] || 'neutral';
    const ico = FLOW_ICONS[e.type] || 'activity';
    const task = e.task ? tasks.find(t => t.id === e.task) : null;
    const agent = e.agent ? agents.find(a => a.id === e.agent) : null;
    const team = task ? teams.find(t => t.id === task.target) : null;

    let modeBadge = '';
    let jumpBtn = '';
    let metaParts = [];

    if (e.normalChat) {
      const prov = registry[e.engine]?.name || e.engine || 'CLI';
      modeBadge = `<span class="of-chip is-normal">${icon('terminal')}CLI</span>`;
      metaParts = [prov, e.sessionTitle || 'Normal sohbet'].filter(Boolean);
      jumpBtn = `<button type="button" class="mini subtle of-jump" data-action="openSession" data-target="${esc(NORMAL_TARGET)}" data-session="${esc(e.normalChat)}" title="Oturumu aç">Aç ${icon('arrow-up-right')}</button>`;
    } else if (team) {
      modeBadge = `<span class="of-chip is-team">${icon('users')}Ekip</span>`;
      metaParts = [team.name, agent?.name, task?.title].filter(Boolean);
      jumpBtn = `<button type="button" class="mini subtle of-jump" data-action="openSession" data-target="${esc(team.id)}" data-session="${esc(task?.session || '')}" title="Takım sohbetini aç">Aç ${icon('arrow-up-right')}</button>`;
    } else if (agent || task?.target) {
      modeBadge = `<span class="of-chip is-individual">${icon('user')}Bireysel</span>`;
      metaParts = [agent?.name, task?.title].filter(Boolean);
      const tgt = task?.target || agent?.id || '';
      if (tgt) jumpBtn = `<button type="button" class="mini subtle of-jump" data-action="openSession" data-target="${esc(tgt)}" data-session="${esc(task?.session || '')}" title="Ajan sohbetini aç">Aç ${icon('arrow-up-right')}</button>`;
    }

    const detailSnippet = e.detail ? String(e.detail).replace(/\s+/g, ' ').trim() : '';

    return `<div class="feedrow of-row is-${esc(tone)}">
      <div class="event-icon of-ico is-${esc(tone)}">${icon(ico)}</div>
      <div class="clip grow">
        <div class="of-row-head">
          <b>${esc(e.title)}</b>
          ${modeBadge}
        </div>
        <small class="timeline-title">${esc(metaParts.join(' · ') || detailSnippet.slice(0, 120))}</small>
        ${metaParts.length && detailSnippet ? `<small class="of-detail">${esc(detailSnippet.slice(0, 140))}</small>` : ''}
      </div>
      <time>${stamp(e.time)}</time>
      ${jumpBtn}
    </div>`;
  }).join('');
}

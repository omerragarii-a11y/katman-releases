import { setupTeam, teamOverview } from './team-studio.js';
import { mergeLive } from './live-merge.js';
import { hydrateFigureStages } from './appearance.js';
import { notebook } from './notebook.js';
import { applyPanels, flipPanel, panelOpen } from './panels.js';
const NARROW_CHAT = 950; // chat.css @container eşiğiyle aynı
import { bindContext, contextFor, chatContext, roster, trace, hydrateMessageImages, setActivityView } from './composer.js';
import { pasteIntoDraft, mergeContextItems } from './kanban-dest.js';
import { memoryWindow, saveReply, saveReportToMemory } from './memory.js';
import { scope, manage, usage } from './sessions.js';
import { chatView, composerLiveStripHtml, liveDiff, changesDockHtml, collectSessionChanges, formatRichReport } from './chat-view.js';
import { normalChatView, normalStepsHtml, normalSummaryLiveHtml, normalInspectorHtml } from './normal-chat-view.js';
import { sessionDirectory } from './session-directory.js';
import { CHAT_MODES, NORMAL_TARGET, sessionKey, sessionRows, visibleRows, modeOf, resolveTaskChatTarget } from './session-list.js';
import { $, esc, icon, btn, idAttr, heading, empty, option, stamp, mark, registry, statuses, avatar, describe, teamOf, teamsOf, memberDisplay, wordCount, roleLabel, terminalAgentsOf, terminalBusyOf } from './shared.js';
import { forms, modal, targets, escalateForm } from './forms.js';
import { recordsBody, bindRecordTabs } from './revisions.js';
import { createScene } from './scene.js';
import { chatSettings } from './chat-settings.js';
import { bindMentions, mentionTarget } from './mention.js';
import { bindCommands, parseCommand, helpText } from './commands.js';
import { applyMemberFilter } from './member-filter.js';
import { stepCards, liveTimelineHtml, summaryLiveHtml, collectSteps } from './step-cards.js';
import { bgTasksDockHtml } from './interleaved-stream.js';
import { renderLiveSessionsPanel, renderOfficeFlowHtml, resetLiveCarouselState } from './office-live.js';
import { initGlobalImageCopy } from './image-copy.js';
import { detectLanguage, fileBadgeHtml, smartTemplateFor, highlightCode, lineNumbersHtml, cursorLineCol, renderFileHeader, renderCodeView } from './code-editor.js';
import { verifyBadge } from './verify.js';
import { taskDurationHtml, startTaskDurationTicker } from './task-duration.js';
import { notifyPopups } from './notify-popup.js';
import { reportFiles, findRepoFile, initGlobalDiffHover } from './file-link.js';
import { initGlobalReportCapHover } from './report-cap-rail.js';
import { todoPanel, todoProgress, todoDockHtml, resolveNormalTodoDock, resolveAgentTodoDock } from './todos.js';
import { toggleReplyFooter } from './reply-footer.js';
import { busyRun, queueList, sendButton } from './queue.js';
import { tickQuota } from './resume.js';
import { contextInspectorHtml, computeContextSnapshot } from './context-inspector.js';
import { openChatToolsModal } from './chat-tools-modal.js';
import { openDiffReviewModal } from './diff-review-modal.js';
import { bindTurnRail } from './turn-rail.js';
import { bindChatSideDock } from './chat-side-dock.js';
import { isMarkdownFile, buildPlanMarkdown, renderDocSurfaceHtml, bindDocSurface, createDocReaderOverlay } from './doc-reader.js';
import { applyFlowPrefsToDocument, patchSummaryLiveContainer, patchStepsContainer, restoreLiveFlow } from './flow-motion.js';
import { bindAutoScroll, distanceFromBottom } from './auto-scroll.js';
import { quotaDockHtml, quotaStripHtml, quotaDockEngines, toggleQuotaDockEngine, toggleQuotaDockCollapsed } from './quota-dock.js';
import { initSplash, replaySplash } from './splash.js';
import { aboutPage } from './about.js';
import { gitUiState, renderSourceControlSidebarHtml } from './git-panel.js';
import { createAssistantController } from './assistant-view.js';
import { createTodoController } from './todo-view.js';
import { createCouncilController } from './council-view.js';
// Adım kartlarının ve mesaj rapor/iz akordiyonlarının açık/kapalı durumunu yeniden çizimde korur.
const stepsOpen = () => ({
  older: $('#chatSteps .step-older, #normalSteps .step-older')?.open,
  done: $('#chatSteps details.step-cards, #normalSteps details.step-cards')?.open,
  todo: $('#chatSteps details.todo-panel, #normalSteps details.todo-panel')?.open,
  taskSteps: [...document.querySelectorAll('#chatLog .task-steps-pill[data-task-steps]')].map(el => [el.dataset.taskSteps, el.open]),
  turnQuotas: [...document.querySelectorAll('#chatLog .turn-quota-pill[data-turn-quota]')].map(el => [el.dataset.turnQuota, el.open]),
  traces: [...document.querySelectorAll('#chatLog .msg-trace-card[data-trace-id]')].map(el => [el.dataset.traceId, el.open]),
  reports: [...document.querySelectorAll('#chatLog .report-accordion[data-report-id]')].map(el => [el.dataset.reportId, el.open])
});
const restoreSteps = o => {
  const a = $('#chatSteps .step-older, #normalSteps .step-older'), b = $('#chatSteps details.step-cards, #normalSteps details.step-cards');
  if (a && o.older) a.open = true;
  if (b && o.done) b.open = true;
  const t = $('#chatSteps details.todo-panel, #normalSteps details.todo-panel');
  if (t && o.todo) t.open = true;
  for (const [id, isOpen] of o.taskSteps || []) { const el = document.querySelector(`#chatLog .task-steps-pill[data-task-steps="${id}"]`); if (el) el.open = isOpen }
  for (const [id, isOpen] of o.turnQuotas || []) { const el = document.querySelector(`#chatLog .turn-quota-pill[data-turn-quota="${id}"]`); if (el) el.open = isOpen }
  for (const [id, isOpen] of o.traces || []) { const el = document.querySelector(`#chatLog .msg-trace-card[data-trace-id="${id}"]`); if (el) el.open = isOpen }
  for (const [id, isOpen] of o.reports || []) { const el = document.querySelector(`#chatLog .report-accordion[data-report-id="${id}"]`); if (el) el.open = isOpen }
};
const memberFilters = new Map();
const soloMembers = new Map();
const soloConsultMap = new Map();
import { projectPage, projectAction, refreshOperationLogs, expandOperation } from './projects.js';
import { findClickableControl, runSilentUiFill } from './assistant-hand.js';
import { initTools, toolTabs, toolsBody, toolsHeadButton, toolsTab, afterToolsRender, settingsView } from './tools.js';
import { renderThemeSettings, applyThemePreview } from './theme-settings.js';
import { initTheme } from './themes.js';
import { initWindowLayout } from './window-layout.js';
import { createTerminalWorkspace } from './terminal-workspace.js';
import { openBoardAutopilotModal, refreshBoardAutopilotModalIfOpen, autopilotLaneSummary, taskAutopilotPillHtml } from './board-autopilot.js';
import { createBrowserController } from './browser-panel.js';
const api = (op, p) => window.katman.do(op, p);
const menus = [
  ['STÜDYO', [['office', 'Ofis', 'layers'], ['agents', 'Takımlar ve Ajanlar', 'users'], ['council', 'Zihin Konseyi', 'brain-circuit'], ['chat', 'Sohbetler', 'messages-square'], ['assistant', 'Akıllı Asistan', 'sparkles']]],
  ['ÇALIŞMA', [['tasks', 'Görev panosu', 'columns-3'], ['todo', 'To-Do List', 'list-todo'], ['reports', 'Raporlar', 'notebook-text'], ['decisions', 'Kararlar', 'git-pull-request-arrow']]],
  ['PROJE', [['files', 'Dosyalar', 'folder-tree'], ['git', 'Kaynak kontrolü', 'git-branch'], ['terminal', 'Terminal', 'terminal'], ['operations', 'İşlemler', 'play']]]
];
const names = Object.fromEntries(menus.flatMap(m => m[1].map(([k, n]) => [k, n])));
names.agents = 'Takımlar · Ajanlar · Roller';
names.teams = 'Takımlar · Ajanlar · Roller';
names.motors = 'Araçlar & Ayarlar';
names.about = 'Hakkında';
names.projects = 'Projeleri yönet';
let s, page = 'office', floor = 1, mode = 'iso', scene, sceneKey = '', agentTab = 'people', mgmtQuery = '', chatId = '', selectedNormalId = '', timer, frame = 0, treeRel = '', filePreview = '', repoInfo, gitPreview = '', fileReq = 0, gitReq = 0, project = '', lastChat = '', lastNormalStruct = '', lastNormalInspHtml = '', lastNormalChangesHtml = '', lastNormalInspAt = 0, feedSeen = Number(localStorage.getItem('seen') || 0);
let gitTab = 'changes', boardQuery = '', boardTarget = '', boardGroupFilter = '', justDroppedId = '', recordsQuery = '', decisionFilter = 'all', pendingTermSession = '';
const boardUi = { selectMode: false, selected: new Set() };
function resetBoardSelection() { boardUi.selectMode = false; boardUi.selected.clear(); }
let outdoorVisible = localStorage.getItem('campus-outside') !== 'off', campusWeather = localStorage.getItem('campus-weather') === 'rain' ? 'rain' : 'clear';
let selectedTeam = '', focusedAgent = '';
const draft = new Map(); const thumbCache = new Map(); const pendingThumbs = new Set();
const getAgent = k => s.agents.find(a => a.id === k) || terminalAgentsOf(s).find(a => a.id === k);
// Takım kartında o an çalışan tüm üyeler: lider listesindeki "Çalışıyor" maddelerinin sorumluları.
const TEAM_ACTIVE_AVATARS = 3;
const teamActiveHtml = (t, isRunning) => {
  if (!isRunning) return '';
  // Ajan id'siyle eşleşir; aynı adlı iki ajan karışmaz. assigneeId'siz eski kayıtlar adla eşleşir.
  const seen = new Map();
  for (const x of (t.todos?.items || [])) {
    if (x.status !== 'in_progress' || !(x.assigneeId || x.assignee)) continue;
    const agent = (x.assigneeId && s.agents.find(a => a.id === x.assigneeId)) || (!x.assigneeId ? s.agents.find(a => a.name === x.assignee) : null);
    const key = agent?.id || x.assigneeId || 'name:' + x.assignee;
    if (!seen.has(key)) seen.set(key, { agent, name: agent?.name || x.assignee || '' });
  }
  const active = [...seen.values()];
  if (!active.length) return '';
  const shown = active.filter(x => x.agent).slice(0, TEAM_ACTIVE_AVATARS);
  const extra = active.length - shown.length;
  return `<span class="taskcard-active" title="Şu an çalışan: ${esc(active.map(x => x.name).join(', '))}">${shown.map(x => avatar(x.agent)).join('')}${extra > 0 ? `<em>+${extra}</em>` : ''}</span>`;
};
const targetName = k => getAgent(k)?.name || s.teams.find(t => t.id === k)?.name || 'Atanmamış';
const roleName = k => s.roles.find(r => r.id === k)?.name || 'Uzman';
const toast = m => { clearTimeout(timer); $('#toast').textContent = m; timer = setTimeout(() => $('#toast').textContent = '', 4400) };
const errorMsg = e => String(e?.message || e).replace(/^Error invoking remote method 'office': Error: /, '');
const terminalWorkspace = createTerminalWorkspace({ container: $('#terminalPage'), api, toast, errorMsg, isVisible: () => page === 'terminal' });
const assistantCtrl = createAssistantController({
  getState: () => s,
  setState: next => { if (next?.agents) s = next; },
  api,
  toast,
  errorMsg,
  goPage: p => go(p),
  getCurrentPage: () => page,
  isAssistantPage: () => page === 'assistant',
  renderPage: () => { if (page === 'assistant' && s) $('#main').innerHTML = assistantCtrl.renderPageHtml(s); },
  runUiEffect: async effect => {
    if (!effect || typeof effect !== 'object') return;
    if (effect.type === 'replaySplash') {
      go('about');
      setTimeout(() => replaySplash(), 260);
      return;
    }
    if (effect.type === 'openMemory') {
      if (s) await memoryWindow(s);
      return;
    }
    if (effect.type === 'openNotebook') {
      if (s) await notebook(s);
      return;
    }
    if (effect.type === 'openFile') {
      go('files');
      if (effect.rel) await file(effect.rel);
      return;
    }
    if (effect.type === 'officeControl') {
      if (Number(effect.floor) >= 1 && s?.floors?.length) floor = Math.min(s.floors.length, Number(effect.floor));
      if (['iso', 'top', 'fps'].includes(effect.viewMode)) mode = effect.viewMode;
      if (['clear', 'rain'].includes(effect.weather)) {
        campusWeather = effect.weather;
        localStorage.setItem('campus-weather', campusWeather);
      }
      go('office');
      setTimeout(() => {
        if (scene) {
          scene.view(mode);
          scene.exterior(outdoorVisible, campusWeather);
        }
      }, 120);
      return;
    }
    if (effect.type === 'openNormalChat') {
      if (effect.id) await openSession(NORMAL_TARGET, effect.id);
      else go('chat');
      return;
    }
    if (effect.type === 'refreshQuotas') {
      go('motors');
      setTimeout(() => { pollLiveQuotas(true); }, 120);
      return;
    }
    if (effect.type === 'expandOperation') {
      go('operations');
      if (effect.id) await expandOperation(effect.id);
      return;
    }
    if (effect.type === 'clickUi') {
      if (effect.page && names[effect.page] && page !== effect.page) go(effect.page);
      const target = findClickableControl({
        label: effect.label || '',
        action: effect.action || '',
        id: effect.id || '',
        cardQuery: effect.cardQuery || ''
      });
      if (target) target.click();
      return;
    }
    if (effect.type === 'fillUi') {
      await runSilentUiFill(effect, { goPage: p => go(p), getCurrentPage: () => page });
      return;
    }
    if (effect.type === 'closeModal') {
      const m = $('#modal');
      if (m?.open) m.close();
      return;
    }
    if (effect.type === 'sleepAssistant') {
      assistantCtrl.stopLiveVoice?.({ fromSleep: true });
    }
  }
});
const todoCtrl = createTodoController({
  getState: () => s,
  setState: next => { if (next?.agents) { s = next; nav(); } },
  api,
  toast,
  errorMsg,
  goPage: p => go(p),
  isTodoPage: () => page === 'todo',
  renderPage: () => { if (page === 'todo' && s) { $('#main').innerHTML = todoCtrl.renderPageHtml(s); todoCtrl.postRender(); } }
});
const councilCtrl = createCouncilController({
  getState: () => s,
  api,
  apply,
  toast,
  errorMsg,
  isPage: () => page === 'council',
  onOpenChat: (target, sessionId) => { if (target) void openSession(target, sessionId || ''); else go('chat'); }
});
const browserCtrl = createBrowserController({
  getState: () => s,
  api,
  apply,
  toast,
  errorMsg,
  onAttachToChat: (file) => {
    if (!file?.path || !s) return;
    const key = chatKey();
    const ctx = chatContext(s.project, key);
    if (!ctx.files.some(f => f.path === file.path)) ctx.files.push(file);
    const formEl = $('#normalComposer') || $('#composer');
    if ($('#chatContext') && formEl) {
      bindContext($('#chatContext'), ctx, e => toast(errorMsg(e)), formEl, { pasteTarget: formEl });
    }
    $('#chatInput')?.focus();
  }
});
function go(p) {
  if (p === 'teams') { agentTab = 'teams'; p = 'agents' }
  if (!names[p]) return;
  if (page === 'chat' && $('#chatInput')) draft.set(chatKey(), $('#chatInput').value);
  if (page !== p) { if (page === 'chat') browserCtrl.suspend(true); if (page === 'council') councilCtrl.unmount(); chatScrollCtrl?.dispose(); chatScrollCtrl = null; resetBoardSelection(); focusedAgent = ''; scene?.dispose(); scene = null; sceneKey = ''; resetLiveCarouselState(); }
  page = p; render(true);
}
function apply(state) {
  if (!state?.agents) return;
  if (project && state.project !== project) { resetBoardSelection(); boardGroupFilter = ''; selectedRecords.reports.clear(); selectedRecords.decisions.clear(); selectedNotifs.clear(); selectedInbox.clear(); todoCtrl.reset?.(); endTermUI(); resetLiveCarouselState(); floor = 1; focusedAgent = ''; scene?.view(mode); chatId = ''; selectedNormalId = ''; lastNormalStruct = ''; soloMembers.clear(); soloConsultMap.clear(); treeRel = ''; gitTab = 'changes'; repoInfo = null; filePreview = ''; gitPreview = ''; draft.clear(); sceneKey = ''; if (page === 'files') setTimeout(() => loadTree('')); if (page === 'git') setTimeout(loadRepo) }
  const prevProject = project;
  project = state.project; s = state; floor = Math.min(floor, s.floors.length) || 1;
  popNewNotifs(prevProject);
  terminalWorkspace.setState(s);
  if (state.browser) browserCtrl.setState(state.browser);
  if (chatId === NORMAL_TARGET) {
    const list = s.normalChats || [];
    if (selectedNormalId && !list.some(c => c.id === selectedNormalId)) selectedNormalId = list[0]?.id || '';
    else if (!selectedNormalId && list.length) selectedNormalId = list[0].id;
  } else if (![...s.teams, ...s.agents].some(entry => entry.id === chatId)) {
    if (chatMode === 'normal') { chatId = NORMAL_TARGET; selectedNormalId = s.normalChats?.[0]?.id || ''; }
    else if (chatMode === 'individual') { chatId = s.agents.find(a => !teamOf(s, a.id))?.id || s.teams[0]?.id || s.agents[0]?.id || NORMAL_TARGET; }
    else { chatId = s.teams[0]?.id || s.agents.find(a => !teamOf(s, a.id))?.id || s.agents[0]?.id || NORMAL_TARGET; }
  }
  if (focusedAgent && !getAgent(focusedAgent)) { focusedAgent = ''; scene?.view(mode) }
  refreshBoardAutopilotModalIfOpen(s);
  cancelAnimationFrame(frame); frame = requestAnimationFrame(() => render(false));
}
let lastNavHtml = '';
function nav() {
  const gitCount = repoInfo && !repoInfo.noRepo && Array.isArray(repoInfo.files) ? repoInfo.files.length : 0;
  const todoCount = (s?.todoPlanner?.tasks || []).filter(t => !t.completed).length;
  const councilLive = (s?.councilRunning || []).length > 0;
  const floatOn = s?.assistant?.floatingVisible !== false;
  const nextNavHtml = menus.map(([group, items]) => `<div class="navgroup">${group}</div>${items.map(([k, n, i]) => k === 'assistant'
    ? `<div class="nav-asst-row"><button data-page="assistant" class="${k === page ? 'active' : ''}">${icon(i)}<span>${n}</span></button><button type="button" class="nav-asst-pop${floatOn ? ' is-on' : ''}" data-action="assistantMiniOpen" title="Yüzen küçük maskot asistanı aç">${icon('mic')}</button></div>`
    : `<button data-page="${k}" class="${k === page ? 'active' : ''}"${k === 'git' && gitCount ? ` title="Kaynak kontrolü (Ctrl+Shift+G) - ${gitCount} bekleyen değişiklik"` : ''}>${icon(i)}<span>${n}</span>${k === 'git' && gitCount ? `<span class="nav-count-badge">${gitCount}</span>` : (k === 'todo' && todoCount ? `<span class="nav-count-badge">${todoCount}</span>` : (k === 'council' && councilLive ? `<span class="dot warm" style="margin-left:auto"></span>` : ''))}</button>`).join('')}`).join('');
  if (nextNavHtml !== lastNavHtml) {
    $('#navigation').innerHTML = nextNavHtml;
    lastNavHtml = nextNavHtml;
  }
  for (const b of document.querySelectorAll('.nav-bottom [data-page]')) b.classList.toggle('active', b.dataset.page === page);
  $('#workspaceName').textContent = s.projects?.find(p => p.folder === s.project)?.name || s.project.split(/[\\/]/).pop(); $('#crumb').textContent = names[page];
  if (s.appVersion) { const vb = $('#appVersionBadge'); if (vb) vb.textContent = 'v' + s.appVersion; document.title = 'Katman v' + s.appVersion + ' · Ajan Ofisi'; }
  const appUp = s.appUpdate?.available ? s.appUpdate : null;
  const upBtn = $('#appUpdateBtn');
  if (upBtn) {
    upBtn.hidden = !appUp;
    if (appUp) {
      upBtn.innerHTML = icon('arrow-up-circle') + '<span>Katman ' + esc(appUp.label || ('v' + appUp.version)) + ' · Güncelle</span>';
      upBtn.title = 'Yeni Katman sürümünü akıllı güncelleme ile kur (' + (appUp.installerPath || '') + ')';
    }
  }
  const hasUnseenAppUpdate = Boolean(appUp && localStorage.getItem('katmanUpdateSeen') !== appUp.key);
  $('#bellCount').classList.toggle('on', hasUnseenAppUpdate || s.feed.some(f => f.time > Number(localStorage.getItem('notices:' + s.project) || 0) && ['done', 'question', 'error'].includes(f.type)) || engineUpdates().some(([k, e]) => localStorage.getItem('update:' + k) !== e.availableUpdate)); $('#motorDot').className = 'dot ' + (Object.values(s.engines).some(e => e.installed) ? '' : 'off');
}
let splashHold = Boolean(document.getElementById('katmanSplash'));
let updateDownloadPending = false;
function showAppUpdate(automatic = false) {
  const update = s?.appUpdate;
  if (!update?.available) return;
  const dialog = $('#modal');
  const key = `katman.updatePrompt.${update.key || update.version}`;
  if (automatic && (!s.setup || splashHold || dialog.open || localStorage.getItem(key))) return;
  if (dialog.open && dialog.dataset.kind === 'app-update') return;
  localStorage.setItem(key, '1');
  const posters = [0, 4, 8].map(frame => `<img src="../installer-art/office-${frame}.png" alt="">`).join('');
  const body = `<div class="katman-update-panel"><div class="katman-update-posters" aria-hidden="true">${posters}</div><div class="katman-update-copy"><strong>v${esc(update.version)}</strong><p>Katman’ın yeni sürümü hazır. Güncellemeyi şimdi başlatabilir veya sağ üstteki düğmeden daha sonra açabilirsin.</p><small>Kurulu sürüm v${esc(update.currentVersion || s.appVersion || '')}</small><p data-update-progress role="status" hidden></p></div></div>`;
  modal('Yeni bir sürüm var', body, `${btn('close', 'Daha sonra')}<button type="submit" class="primary" ${updateDownloadPending ? 'disabled' : ''}>${icon('download')} Güncelle</button>`, async () => {
    if (updateDownloadPending) return;
    updateDownloadPending = true;
    const status = dialog.querySelector('[data-update-progress]');
    status.hidden = false;
    status.textContent = update.source === 'github' ? 'Kurulum paketi indiriliyor ve doğrulanıyor…' : 'Kurulum paketi açılıyor…';
    try {
      await api('installAppUpdate');
      toast('Katman güncelleme penceresi açıldı.');
    } finally {
      updateDownloadPending = false;
      status.hidden = true;
    }
  }, { kind: 'app-update', glyph: 'arrow-up-circle' });
}
function render(force) {
  if (!s) return; nav(); $('#main').hidden = page === 'terminal'; $('#terminalPage').hidden = page !== 'terminal';
  document.body.classList.toggle('katman-onboarding', (!s.setup || onboardingReopened) && page === 'office');
  showAppUpdate(true);
  $('#main').dataset.renderedPage = page;
  $('#main').classList.toggle('is-board', page === 'tasks');
  $('#main').classList.toggle('is-chat', page === 'chat');
  $('#main').classList.toggle('is-council', page === 'council');
  $('#main').classList.toggle('is-studio-page', ['files', 'git'].includes(page));
  $('#main').classList.toggle('is-studio-scroll', ['agents', 'reports', 'decisions', 'projects', 'operations', 'motors', 'about', 'assistant', 'todo'].includes(page));
  assistantCtrl.renderWidget();
  // Açılış animasyonu sürerken ağır 3B WebGL sahnesini beklet ki animasyon 60fps aksın.
  if (splashHold && page === 'office') return;
  if (page === 'terminal') { if (force || pendingTermSession) { const sid = pendingTermSession; pendingTermSession = ''; void terminalWorkspace.activate(sid || null) } return }
  if (page === 'office') return s.setup && !onboardingReopened ? office() : renderOnboarding(force);
  if (page === 'agents' || page === 'teams') return agents();
  if (page === 'assistant') {
    const activeInMain = document.activeElement && $('#main')?.contains(document.activeElement) && document.activeElement.matches('select, input, textarea');
    if (!force && (activeInMain || assistantCtrl.ui?.liveExpanded)) return;
    $('#main').innerHTML = assistantCtrl.renderPageHtml(s);
    return;
  }
  if (page === 'council') {
    councilCtrl.mount($('#main'), s);
    return;
  }
  if (page === 'todo') {
    const activeInMain = document.activeElement && $('#main')?.contains(document.activeElement) && document.activeElement.matches('select, input, textarea');
    if (!force && activeInMain) return;
    $('#main').innerHTML = todoCtrl.renderPageHtml(s);
    todoCtrl.postRender();
    return;
  }
  if (page === 'projects' || page === 'operations') return projectPage(s, page === 'operations');
  if (page === 'motors') return motors(force);
  if (page === 'about') { $('#main').innerHTML = aboutPage(s); return }
  if (page === 'tasks') return board();
  if (page === 'reports' || page === 'decisions') return records();
  if (page === 'chat') return chat(force);
  if (page === 'files' && (force || !$('#fileStructure'))) return files();
  if (page === 'git' && (force || !$('#gitBox'))) return gitPage();
}
function floorTeams() { return s.teams.filter(t => (t.floor || getAgent(t.lead)?.floor || 1) === floor) }
function floorSoloAgents() { return [...s.agents.filter(a => a.floor === floor && !teamOf(s, a.id)), ...terminalAgentsOf(s).filter(a => a.floor === floor)] }
function floorRoomSlots() {
  const teams = floorTeams().slice(0, 2);
  const solo = floorSoloAgents();
  const s1 = solo.slice(0, 10), s2 = solo.slice(10, 20);
  const teamSlot = t => t ? { id: t.id, kind: 'team', name: t.name, lead: t.lead, workspace: t.workspace, agents: t.members.map(getAgent).filter(Boolean) } : null;
  const solo1 = { id: '__solo_1__', kind: 'solo', name: 'Bireysel Oda 1', vacantLabel: 'Bireysel ajan oluştur', agents: s1 };
  const solo2 = { id: '__solo_2__', kind: 'solo', name: 'Bireysel Oda 2', vacantLabel: s1.length ? 'Bireysel Oda 2 · Ekle' : 'Bireysel ajan oluştur', agents: s2 };
  // Çapraz yerleşim: [0] Sol Üst Takım 1, [1] Sağ Üst Bireysel 1, [2] Sol Alt Bireysel 2, [3] Sağ Alt Takım 2
  return [teamSlot(teams[0]), solo1, solo2, teamSlot(teams[1])];
}
const activeCount = () => Object.keys(s.busy).length;
const feedIcons = { plan: 'list-checks', done: 'circle-check', question: 'message-circle-question', tool: 'square-terminal', handoff: 'route', error: 'circle-alert' };
const feedSub = e => e.normalChat
  ? [registry[e.engine]?.name || e.engine || 'CLI', e.sessionTitle].filter(Boolean).join(' · ')
  : [getAgent(e.agent)?.name, s.tasks.find(t => t.id === e.task)?.title].filter(Boolean).join(' · ');
const POPUP_TYPES = ['done', 'question', 'error'];
let popupSince = 0;
// Yeni proje bildirimlerini sağ altta kart + sesle göster; ilk yüklemede/proje değişiminde eskileri atla
function popNewNotifs(prevProject) {
  const notifs = (s.feed || []).filter(e => POPUP_TYPES.includes(e.type));
  const latest = notifs.reduce((m, e) => Math.max(m, Number(e.time) || 0), 0);
  if (prevProject !== s.project) { popupSince = Math.max(latest, Date.now() - 2000); return }
  const fresh = notifs.filter(e => Number(e.time) > popupSince);
  popupSince = Math.max(popupSince, latest);
  notifyPopups(fresh.map(e => ({ type: e.type, title: e.title, sub: feedSub(e), detail: e.detail, iconHtml: icon(feedIcons[e.type] || 'bell') })), () => notifications());
}
function feedRows(items) {
  return items.length ? items.map(e => {
    const sub = feedSub(e);
    return `<div class="feedrow"><div class="event-icon">${icon(feedIcons[e.type] || 'activity')}</div><div class="clip"><b>${esc(e.title)}</b><small class="timeline-title">${esc(sub)}</small>${e.detail ? '<details><summary><small>Ayrıntı</small></summary><div class="bodytext">' + esc(e.detail) + '</div></details>' : ''}</div><time>${stamp(e.time)}</time></div>`;
  }).join('') : empty('Henüz bir çalışma başlamadı', 'İlk görevi bir ajana, takıma veya normal CLI sohbetine gönder. Devirleri ve araç kullanımını burada izleyebilirsin.', 'activity');
}
function setupSide() {
  return `<div class="setup"><div class="eyebrow">İLK KURULUM</div><h2>Motorlarını bağla</h2><p>Yerel CLI oturumların bu ofiste kullanılabilir. Motor seçerek hesabını bağlayabilirsin.</p>${Object.entries(registry).map(([k, r]) => { const e = s.engines[k]; return `<div class="engine-row">${mark(k)}<div class="engine-name"><b>${r.name}</b><small>${e?.installed ? esc(e.auth || 'Kurulu') : e ? 'Kurulu değil' : 'Taranıyor…'}</small></div>${e ? btn('engineCmd', e.installed ? 'Bağlan' : 'Kur', '', 'mini', `data-engine="${k}" data-kind="${e.installed ? 'login' : 'install'}"`) : ''}</div>` }).join('')}${btn('setup', 'Ofise geç', 'arrow-right', 'primary')}</div>`;
}

const onboardingSteps = ['Hoş geldin', 'Motorlar', 'Kaynak kontrolü', 'Görünüm', 'Tema'];
let onboardingStep = 0;
let onboardingReopened = false;
let setupGitHub = null;
let linkedSetupProject = null;

function githubSetupFields() {
  const linked = linkedSetupProject?.folder === s.project ? linkedSetupProject.name : '';
  return `<div class="katman-start-fields"><p>Commit’ler yerelde oluşturulur. GitHub’a göndermek için Kaynak Kontrolü ekranında Push kullan.</p><small>${esc(s.project)}</small>
    <div class="row">${command('github', 'login', 'GitHub hesabına bağlan')}${btn('setupGitHubList', 'Hesabı ve depoları getir', 'refresh-cw', 'mini')}</div>
    ${setupGitHub ? `<p>Bağlı hesap <b>@${esc(setupGitHub.login)}</b></p><label class="field">GitHub deposu<select data-setup-repo><option value="">Depo seç</option>${setupGitHub.repositories.map(repo => option(repo, repo, linked)).join('')}</select></label>${btn('setupGitHubLink', 'Seçili depoyu bağla', 'link', 'mini')}
    <label class="field">Yeni özel depo adı<input data-setup-new-repo maxlength="100" placeholder="ornek-proje"></label>${btn('setupGitHubCreate', 'Özel depo oluştur ve bağla', 'plus', 'mini')}` : ''}
    ${linked ? `<p role="status">Bağlı depo <b>${esc(linked)}</b></p>` : ''}</div>`;
}

function renderOnboarding(force = true) {
  const host = $('#main');
  const prior = host.querySelector('.katman-start');
  if (prior && !force && (onboardingStep !== 1 || prior.dataset.scan === JSON.stringify([s.scanning, s.engines]))) return;
  const sections = [
    () => `<div class="katman-start-welcome"><img src="../installer-art/office-0.png" alt="Katman ajan ofisi"><div><h1>Katman’a hoş geldin</h1><p>İlk açılışta motorlarını, kaynak kontrolünü ve çalışma alanının görünümünü ayarla.</p><label class="field">Başlangıç sohbet modu<select id="setupChatMode">${[['normal','Normal sohbet'],['individual','Bireysel ajan'],['team','Ekip modu']].map(([value,title]) => option(value,title,localStorage.getItem('katman-chat-mode') || 'individual')).join('')}</select></label></div></div>`,
    () => `<div class="katman-start-fields"><h1>Motorlarını hazırla</h1><p>Katman, kurulu motorları ve hesap durumlarını tarar.</p>${btn('scan', s.scanning ? 'Taranıyor…' : 'Yeniden tara', 'refresh-cw', 'mini', s.scanning ? 'disabled' : '')}${Object.entries(registry).map(([id, engine]) => { const status = s.engines[id]; return `<div class="engine-row">${mark(id)}<div class="engine-name"><b>${esc(engine.name)}</b><small>${esc(status?.installed ? status.auth || 'Kurulu · Hesap durumu bilinmiyor' : s.scanning ? 'Taranıyor…' : 'Kurulu değil')}</small></div>${status?.installed && status.auth === 'Bağlı' ? '' : command(id, status?.installed ? 'login' : 'install', status?.installed ? 'Bağlan' : 'Kur')}</div>`; }).join('')}</div>`,
    () => `<h1>Kaynak kontrolü</h1><label class="field">Çalışma biçimi<select id="setupGitMode"><option value="local">Yerel Git ile çalış</option><option value="github" ${onboardingUseGithub ? 'selected' : ''}>GitHub hesabımı bağla</option></select></label>${onboardingUseGithub ? githubSetupFields() : '<p>Bu adımı yerel Git ile geçebilir, daha sonra Kaynak Kontrolü ekranından depo bağlayabilirsin.</p>'}`,
    () => `<h1>Görünüm ve akış</h1>${settingsView(s, { inWizard: true })}`,
    () => `<h1>Temanı seç</h1>${renderThemeSettings()}`
  ];
  host.innerHTML = `<section class="katman-start panel" data-scan="${onboardingStep === 1 ? esc(JSON.stringify([s.scanning, s.engines])) : ''}"><ol aria-label="Kurulum adımları">${onboardingSteps.map((name, index) => `<li ${index === onboardingStep ? 'aria-current="step"' : ''}>${index + 1}. ${name}</li>`).join('')}</ol><div class="katman-start-content">${sections[onboardingStep]()}</div><footer>${onboardingStep ? btn('setupBack', 'Geri', 'arrow-left') : ''}${btn('setupNext', onboardingStep === 4 ? 'Kurulumu tamamla' : 'Devam et', 'arrow-right', 'primary')}</footer></section>`;
  if (onboardingStep === 3) afterToolsRender();
  if (onboardingReopened) host.querySelector('.katman-start > footer').insertAdjacentHTML('afterbegin', btn('setupExit', 'Ayarlara dön', 'x'));
}

let onboardingUseGithub = false;
function showGitHubSetup() {
  modal('GitHub deposu bağla', githubSetupFields(), btn('close', 'Kapat'), null, { kind: 'github-link', glyph: 'github' });
}
function office() {
  const slots = floorRoomSlots();
  const occupiedSlots = slots.filter(r => r && (r.kind === 'team' || r.agents.length > 0));
  const activeSlot = occupiedSlots.find(r => r.id === selectedTeam) || occupiedSlots[0] || null;
  selectedTeam = activeSlot?.id || '';
  const people = activeSlot ? activeSlot.agents : floorSoloAgents().slice(0, 10);
  const isSoloRoom = activeSlot?.kind === 'solo';
  const officeBusy = { ...s.busy, ...terminalBusyOf(s) };
  const busy = people.filter(a => officeBusy[a.id]).length;
  const activeTeamObj = !isSoloRoom && activeSlot ? s.teams.find(t => t.id === activeSlot.id) : null;
  if (!$('#diorama') || !scene) {
    resetLiveCarouselState();
    $('#main').innerHTML = ('<div class="office-toolbar"><div id="officeQuota" class="office-quota" role="group" aria-label="Bağlı motorlar ve kullanım limitleri"></div>' + btn('floor', 'Kat ekle', 'layers-2', 'subtle') + btn('task', 'Görev ver', 'plus', 'primary') + '</div>') + `<div class="office-grid"><section class="panel scene-panel"><div class="panel-head"><div class="meta"><span class="floor-num">${icon('building-2')}</span><div><select id="floorSelect" hidden aria-label="Kat seç"></select><button id="floorButton" data-action="floorMenu" class="floor-pick" aria-label="Kat seç ve yönet"></button><small id="floorCaption" class="stat"></small></div></div><div class="segment"><details class="campus-settings"><summary aria-label="Çevre ayarları">${icon('trees')} Çevre</summary><div><label><input id="campusOutside" type="checkbox"> Dış alanları göster</label><label>Hava <select id="campusWeather"><option value="clear">Açık</option><option value="rain">Yağmurlu</option></select></label></div></details>${btn('iso', '3B İzometrik') + btn('top', 'Üstten') + btn('fps', 'FPS Kamera', 'footprints')}</div></div><div class="scene-wrap"><div id="diorama" class="scene-host"></div><div class="scene-room-label" id="sceneRoomLabel"></div><span class="scene-tag"><i class="dot"></i> OFİS CANLI</span><div class="scene-tools">${btn('resetOffice', '', 'maximize-2', '', 'aria-label="Haritaya dön" title="Haritaya dön"')}${btn('zoomOut', '', 'minus', '', 'aria-label="Uzaklaştır" title="Uzaklaştır"') + btn('zoomIn', '', 'plus', '', 'aria-label="Yakınlaştır" title="Yakınlaştır"') + btn('rotate', '', 'rotate-cw', '', 'aria-label="Döndür" title="Döndür"')}</div></div><div class="panel-foot"><span class="row">${icon('mouse-pointer-2')}Odayı seç · 2 Takım + 2 Bireysel oda · Ajana ulaşmak için masasına tıkla</span><span id="officeCounter" class="mono"></span></div></section><aside id="officeRail" class="panel right-rail"></aside></div><section class="office-live-section" aria-label="Canlı oturumlar"><div class="office-live-head"><div class="office-live-title"><h2>Canlı oturumlar</h2><span id="officeLiveCount" class="ls-count-pill"></span></div><div id="officeLiveSummary" class="office-live-summary"></div></div><div class="panel office-live-panel" id="officeLiveSessions"></div></section><div class="section-start"><div class="section-title"><h2>Çalışma akışı</h2>${btn('inbox', 'Tüm hareketler', 'arrow-up-right', 'linkbtn')}</div><div class="panel" id="officeFeed"></div></div>`;
    scene = createScene($('#diorama'), id => inspectAgent(id), (id, kind) => {
      if (!id) { if (kind === 'solo') return forms('agent', s, null, floor); return setupTeam(s, floor, apply) }
      focusedAgent = ''; selectedTeam = id; office(); scene.focusRoom(id);
    }, nextMode => {
      mode = nextMode;
      $('.scene-wrap')?.classList.toggle('is-fps', mode === 'fps');
      document.querySelectorAll('.segment > button').forEach(b => b.classList.toggle('selected', b.dataset.action === mode));
    }); scene.view(mode); scene.exterior(outdoorVisible, campusWeather); sceneKey = '';
    const outside = $('#campusOutside'), weather = $('#campusWeather'); outside.checked = outdoorVisible; weather.value = campusWeather; weather.disabled = !outdoorVisible;
    const applyEnvironment = () => { outdoorVisible = outside.checked; campusWeather = weather.value; weather.disabled = !outdoorVisible; localStorage.setItem('campus-outside', outdoorVisible ? 'on' : 'off'); localStorage.setItem('campus-weather', campusWeather); scene.exterior(outdoorVisible, campusWeather) };
    outside.onchange = weather.onchange = applyEnvironment;
    $('#floorSelect').onchange = e => { floor = Number(e.target.value); render() };
  }
  updateQuotaDockInPlace();
  pollLiveQuotas(false);
  const floorOpts = s.floors.map((f, i) => option(i + 1, floor === i + 1 ? f : (i + 1) + '. kat · ' + f, floor)).join(''); if ($('#floorSelect').innerHTML !== floorOpts) $('#floorSelect').innerHTML = floorOpts;
  $('#sceneRoomLabel').textContent = s.floors[floor - 1];
  const totalFloorAgents = s.agents.filter(a => a.floor === floor).length + terminalAgentsOf(s).filter(a => a.floor === floor).length;
  $('#floorButton').innerHTML = esc(s.floors[floor - 1]) + ' ' + icon('chevron-down'); $('#floorCaption').textContent = 'KAT ' + String(floor).padStart(2, '0') + '  /  ' + totalFloorAgents + ' MASA'; $('#officeCounter').textContent = busy + ' çalışıyor · ' + people.filter(a => a.enabled && !officeBusy[a.id]).length + ' hazır';
  document.querySelectorAll('.segment > button').forEach(b => b.classList.toggle('selected', b.dataset.action === mode));
  const key = JSON.stringify([slots, officeBusy, selectedTeam, floor]); if (key !== sceneKey) { scene.update(slots, officeBusy, selectedTeam); sceneKey = key }
  const railTitle = isSoloRoom ? 'Bireysel oda' : 'Takım odası';
  const railBottom = isSoloRoom
    ? `<div class="rail-bottom"><small>Ortak çalışma alanı · lider modu yok</small><div style="margin:5px 0 10px"><b>${esc(activeSlot.name)} (${people.length}/10)</b></div>${btn('agent', 'Bireysel ajan oluştur', 'user-plus', 'subtle')}</div>`
    : `<div class="rail-bottom"><small>${esc(s.projects.find(p => p.id === activeTeamObj?.workspace)?.name || 'Takım sohbeti')}</small><div style="margin:5px 0 10px"><b>${esc(activeTeamObj?.name || 'Takım oluştur')}</b></div>${btn('openChat', 'Sohbeti aç', 'messages-square', 'subtle', idAttr(activeTeamObj?.id || ''))}</div>`;
  $('#officeRail').innerHTML = !s.setup ? setupSide() : `<div class="rail-top"><div class="row"><h2>${railTitle}</h2><span class="count">${String(people.length).padStart(2, '0')}</span></div>${btn('agent', '', 'user-plus', 'icon-btn', 'aria-label="Ajan oluştur" title="Ajan oluştur"')}</div>${occupiedSlots.length ? '<label class="room-select">Oda<select id="roomTeamSelect">' + occupiedSlots.map(r => option(r.id, (r.kind === 'solo' ? 'Bireysel · ' : 'Takım · ') + r.name, selectedTeam)).join('') + '</select></label>' : ''}<div class="roster">${people.map(a => { if (a.isTerminalAgent) { const b = officeBusy[a.id]; return `<button class="person" data-action="inspect" ${idAttr(a.id)}>${avatar(a)}<span class="text member-stack"><small class="member-role-top">Terminal Bireysel Ajanı</small><b>${esc(a.name)}</b><small>${esc(b?.stage || (a.model || 'Terminal · Hazır'))}</small></span><i class="dot ${b ? 'warm' : ''}" title="${b ? 'Çalışıyor' : 'Hazır'}"></i></button>` } const md = memberDisplay(s, a, activeTeamObj || null); return `<button class="person" data-action="inspect" ${idAttr(a.id)}>${avatar(a)}${activeTeamObj ? `<span class="text member-stack"><small class="member-role-top">${esc(md.roleTop)}</small><b>${esc(md.nameBottom)}</b><small>${esc(officeBusy[a.id]?.stage || registry[a.engine].name)}</small></span>` : `<span class="text"><b>${esc(md.independentLabel)}</b><small>${esc(officeBusy[a.id]?.stage || registry[a.engine].name)}</small></span>`}<i class="dot ${officeBusy[a.id] ? 'warm' : a.enabled ? '' : 'off'}" title="${officeBusy[a.id] ? 'Çalışıyor' : a.enabled ? 'Hazır' : 'Kapalı'}"></i></button>` }).join('') || empty('Bu kat boş', 'Takım kur veya bireysel ajan oluşturarak ilk masayı aç.', 'armchair')}</div>${railBottom}`;
  if (focusedAgent) { const a = getAgent(focusedAgent); if (a) $('#officeRail').innerHTML = '<div class="content-pad fields"><h2>' + esc(a.name) + '</h2>' + agentDetails(a) + '<div class="row">' + agentActions(a.id) + '</div>' + btn('resetOffice', 'Ofise dön', 'maximize-2', 'mini') + '</div>' }
  if ($('#roomTeamSelect')) $('#roomTeamSelect').onchange = e => { selectedTeam = e.target.value; office(); scene.focusRoom(selectedTeam) };
  renderLiveSessionsPanel($('#officeLiveSessions'), s);
  const nextFlow = renderOfficeFlowHtml(s, 5);
  if ($('#officeFeed') && $('#officeFeed').innerHTML !== nextFlow) $('#officeFeed').innerHTML = nextFlow;
}
function modelInfo(a) { return '<span class="badge">' + esc(a.model || 'Motor varsayılanı') + '</span><span class="badge">Efor · ' + esc(a.effort || 'Otomatik') + '</span>' }
function agentActions(id) {
  const a = getAgent(id);
  if (a?.isTerminalAgent) return btn('watchTerminal', 'Terminale git / İzle', 'terminal', 'primary', idAttr(a.terminalId)) + btn('closeTermAgent', 'Oturumu kapat', 'power', 'danger', idAttr(a.terminalId));
  const team = teamOf(s, id); return btn('agent', 'Ayarlar', 'settings-2', '', idAttr(id)) + (team ? btn('openChat', 'Takım sohbeti', 'messages-square', 'primary', idAttr(team.id)) : btn('openChat', 'Ajana yaz', 'message-circle', 'primary', idAttr(id)));
}
function agentDetails(a) {
  if (a?.isTerminalAgent) {
    const b = terminalBusyOf(s)[a.id];
    return `<div class="fields"><div class="cardtop row">${avatar(a)}<div class="member-stack"><small class="member-role-top">Terminal Bireysel Ajanı</small><h3>${esc(a.name)}</h3><small>${esc(s.floors[a.floor - 1] || '1. kat')} · ${esc(registry[a.engine]?.name || a.engine)}</small></div></div><div class="chips"><span class="badge tint">${esc(b?.stage || 'Hazır · Bekliyor')}</span><span class="badge">Bireysel terminal oturumu</span>${modelInfo(a)}</div><div class="info-text">Çalışma dizini: <code>${esc(a.cwd || s.project)}</code><br>Bu ajan Terminal sayfasındaki canlı oturuma bağlıdır; görev verdiğinde hem terminal çevresindeki neon şeritten hem de 3B ofisten izleyebilirsin.</div></div>`;
  }
  const u = s.usage[a.id], b = s.busy[a.id], last = s.feed.filter(e => e.agent === a.id).slice(-4).reverse();
  const myTeams = teamsOf(s, a.id), md = memberDisplay(s, a, myTeams[0] || null);
  return `<div class="fields"><div class="cardtop row">${avatar(a)}<div class="member-stack"><small class="member-role-top">${esc(myTeams.length ? md.roleTop : md.roleTitle)}</small><h3>${esc(myTeams.length ? md.nameBottom : md.independentLabel)}</h3><small>${esc(s.floors[a.floor - 1])} · ${registry[a.engine].name}</small></div></div><div class="chips"><span class="badge tint">${esc(b?.stage || (a.enabled ? 'Hazır' : 'Göreve kapalı'))}</span><span class="badge">${esc(myTeams.length ? 'Takım: ' + myTeams.map(t => t.name).join(', ') : 'Bağımsız ajan')}</span>${modelInfo(a)}</div><div class="info-text">${esc(a.description || 'Özel açıklama eklenmemiş.')}<span> · İzinler: Sohbetler &gt; Profil İzinleri</span></div><div><small>Motorun bildirdiği kullanım</small><div>${(u?.tokens || 0).toLocaleString('tr-TR')} token · ${u?.turns || 0} tur</div></div>${last.length ? '<div><h3>Son hareketler</h3>' + feedRows(last) + '</div>' : ''}</div>`;
}
function inspectAgent(id) {
  const a = getAgent(id); if (!a) return;
  if (page === 'office' && scene?.focusAgent(id, selectedTeam)) { focusedAgent = id; return office() }
  modal(a.name, agentDetails(a), agentActions(id));
}
function agents() {
  const searchFocused = document.activeElement?.id === 'mgmtSearch';
  const caret = searchFocused ? document.activeElement.selectionStart : 0;
  const q = mgmtQuery.trim().toLocaleLowerCase('tr');
  const isTeams = agentTab === 'teams', isRoles = agentTab === 'roles', isPeople = !isTeams && !isRoles;
  const tabSeg = `<div class="page-seg" role="tablist" aria-label="Yönetim sekmeleri">
    ${btn('teamsTab', 'Takımlar · ' + s.teams.length, 'users', isTeams ? 'selected' : '', 'role="tab" aria-selected="' + isTeams + '"')}
    ${btn('peopleTab', 'Ajanlar · ' + s.agents.length, 'contact', isPeople ? 'selected' : '', 'role="tab" aria-selected="' + isPeople + '"')}
    ${btn('rolesTab', 'Roller · ' + s.roles.length, 'badge-check', isRoles ? 'selected' : '', 'role="tab" aria-selected="' + isRoles + '"')}
  </div>`;
  const rightBtns = isTeams
    ? (s.agents.length ? btn('teamExisting', 'Mevcut ajanlarla', 'users-round', 'mini') : '') + btn('roomAdd', 'Takım kur', 'plus', 'primary')
    : isRoles ? btn('role', 'Rol oluştur', 'plus', 'primary')
      : btn('roomAdd', 'Takım kur', 'users', 'mini') + btn('agent', 'Ajan oluştur', 'plus', 'primary');
  const bar = `<div class="page-bar">
    <div class="page-bar-left">
      ${tabSeg}
      <div class="page-search">${icon('search')}<input id="mgmtSearch" type="search" placeholder="${isTeams ? 'Takımlarda ara…' : isRoles ? 'Rollerde ara…' : 'Ajanlarda ara…'}" value="${esc(mgmtQuery)}" aria-label="Yönetim alanında ara"></div>
    </div>
    <div class="page-bar-right">${rightBtns}</div>
  </div>`;

  let body = '';
  if (isTeams) {
    const list = s.teams.filter(t => {
      if (!q) return true;
      const memberText = t.members.map(getAgent).filter(Boolean).map(a => { const md = memberDisplay(s, a, t); return md.roleTop + ' ' + md.nameBottom }).join(' ');
      return [t.name, t.description, memberText].join(' ').toLocaleLowerCase('tr').includes(q);
    });
    body = !s.teams.length
      ? '<div class="panel content-pad">' + empty('Bu projede henüz takım yok', 'İlk kadronu oluşturmak için takım kurulumunu aç veya mevcut ajanlarla bir takım kur.', 'users') + btn('roomAdd', 'Takım kur', 'users', 'primary') + '</div>'
      : !list.length
        ? '<div class="panel content-pad">' + empty('Eşleşen takım yok', 'Arama ifadesini temizleyip tüm takımları görebilirsin.', 'search') + '</div>'
        : '<div class="grid-cards">' + list.map(t => {
          const lead = getAgent(t.lead), leadDisp = lead ? memberDisplay(s, lead, t) : null;
          const members = t.members.map(getAgent).filter(Boolean);
          return `<article class="panel card">
            <div class="cardtop"><div class="square">${icon('users')}</div><h2 class="grow">${esc(t.name)}</h2><span class="badge ${t.scope === 'global' ? 'tint' : ''}">${t.scope === 'global' ? 'Global' : 'Bu proje'}</span>${btn('team', '', 'settings-2', 'icon-btn', idAttr(t.id) + ' aria-label="Takımı düzenle"')}</div>
            <p class="info-text">${esc(t.description || 'Takım açıklaması eklenmemiş.')}</p>
            ${lead ? `<div class="mgmt-leader-box is-3d" data-figure-hover>
              <div class="mgmt-leader-copy">
                <div class="mgmt-leader-head">${avatar(lead)}<div class="member-stack"><small class="member-role-top">${icon('crown')}${esc(leadDisp.roleTop)}</small><b>${esc(leadDisp.nameBottom)}</b></div></div>
                <div class="mgmt-leader-meta"><span class="badge">${esc(registry[lead.engine]?.name || lead.engine)}</span>${lead.model ? `<span class="badge mono">${esc(lead.model)}</span>` : ''}</div>
              </div>
              <div class="mgmt-leader-stage" title="Lider 3B karakter vitrini">
                <canvas class="voxel-figure-stage" data-figure-agent="${esc(lead.id)}" data-figure-accent="#d2f87c" data-fig-w="78" data-fig-h="92" width="78" height="92"></canvas>
              </div>
            </div>` : ''}
            <div class="chips" style="flex-wrap:wrap;margin-top:10px">${members.map(a => {
            const md = memberDisplay(s, a, t);
            const active = a.enabled && !t.paused?.includes(a.id);
            return `<button class="badge team-member-chip" data-action="teamPause" data-id="${t.id}" data-agent="${a.id}" ${a.id === t.lead ? 'disabled' : ''} title="Takım görevlerine katılımı aç/kapat"><i class="dot ${active ? '' : 'off'}"></i><span class="member-stack"><small class="member-role-top">${esc(md.roleTop)}</small><b>${esc(md.nameBottom)}</b></span></button>`;
          }).join('')}</div>
            <div class="cardfoot">${btn('teamOverview', 'Genel bakış', 'network', 'mini', idAttr(t.id))}${btn('assignedTask', 'Görev ver', 'send', 'mini', idAttr(t.id))}${btn('openChat', 'Takım sohbeti', 'messages-square', 'mini', idAttr(t.id))}</div>
          </article>`;
        }).join('') + '</div>';
  } else if (isRoles) {
    const list = s.roles.filter(r => !q || [r.name, r.functionName, r.instructions].join(' ').toLocaleLowerCase('tr').includes(q));
    body = !list.length
      ? '<div class="panel content-pad">' + empty(s.roles.length ? 'Eşleşen rol yok' : 'Bu projenin rol listesi boş', 'Bir şablon seçerek veya kendi talimatlarını yazarak rol ekleyebilirsin.', 'badge-check') + '</div>'
      : `<div class="grid-cards">${list.map(r => {
        const kindLabel = { lead: 'Lider', qa: 'Kalite kapısı', work: 'Uygulayıcı' }[r.kind] || 'Uzman';
        const wc = wordCount(r.instructions);
        const usedBy = s.agents.filter(a => a.role === r.id).length;
        return `<article class="card panel">
          <div class="cardtop"><div class="square">${icon(r.kind === 'lead' ? 'crown' : r.kind === 'qa' ? 'list-checks' : 'briefcase-business')}</div><div class="grow"><h2>${esc(roleLabel(r))}</h2><small>${esc(r.functionName || kindLabel)}</small></div></div>
          <div class="chips" style="margin-bottom:10px"><span class="badge tint">${esc(kindLabel)}</span><span class="badge mono">${wc} kelime</span><span class="badge">${usedBy} ajan</span></div>
          <p class="info-text role-preview">${esc(r.instructions)}</p>
          <div class="cardfoot"><small>${r.template ? 'Yerleşik / düzenlenebilir' : 'Özel rol'}</small>${btn('role', 'Düzenle', 'pencil', 'mini', idAttr(r.id))}</div>
        </article>`;
      }).join('')}</div>`;
  } else {
    const matchAgent = (a, team) => {
      if (!q) return true;
      const md = memberDisplay(s, a, team);
      return [a.name, md.roleTop, md.roleTitle, a.description, registry[a.engine]?.name || a.engine, team?.name || ''].join(' ').toLocaleLowerCase('tr').includes(q);
    };
    const solo = s.agents.filter(a => !teamOf(s, a.id) && matchAgent(a, null));
    const card = (a, team) => {
      const md = memberDisplay(s, a, team);
      const isTeamLead = Boolean(team && team.lead === a.id);
      const isBusy = Boolean(s.busy?.[a.id]);
      const accent = isTeamLead ? '#fde047' : (registry[a.engine]?.color || '#d2f87c');
      const headingHtml = team
        ? `<div class="grow member-stack"><small class="member-role-top">${esc(md.roleTop)}</small><h2>${esc(md.nameBottom)}</h2></div>`
        : `<div class="grow"><h2>${esc(md.independentLabel)}</h2><small>Bağımsız ajan · takım bağlantısı yok</small></div>`;
      return `<article class="card panel agent-showcase-card" data-figure-hover>
        <div class="agent-stage-hero" style="--ag-accent:${esc(accent)}">
          <div class="agent-stage-top">
            <span class="agent-stage-status${isBusy ? ' is-busy' : a.enabled ? ' is-on' : ' is-off'}"><i></i>${isBusy ? 'Çalışıyor' : a.enabled ? 'Hazır' : 'Kapalı'}</span>
            <div class="agent-stage-quick">
              <span class="agent-stage-eng">${esc(registry[a.engine].name)}</span>
              ${btn('agent', '', 'settings-2', 'icon-btn mini', idAttr(a.id) + ' title="Hızlı ayarlar ve görünüm" aria-label="Ajanı düzenle"')}
            </div>
          </div>
          <div class="agent-stage-canvas-wrap" data-action="agent" ${idAttr(a.id)} title="Karakter görünümünü ve ayarlarını aç">
            <canvas class="voxel-figure-stage" data-figure-agent="${esc(a.id)}" data-figure-accent="${esc(accent)}" data-fig-w="118" data-fig-h="126" width="118" height="126"></canvas>
          </div>
        </div>
        <div class="cardtop">${avatar(a)}${headingHtml}</div>
        ${a.description ? `<p class="info-text" style="margin-bottom:10px">${esc(a.description.slice(0, 140))}</p>` : ''}
        <div class="chips"><span class="badge">${a.floor}. kat</span><span class="badge ${a.scope === 'global' ? 'tint' : ''}">${a.scope === 'global' ? 'Global' : 'Bu proje'}</span>${modelInfo(a)}</div>
        <div class="cardfoot">${btn('toggle', a.enabled ? 'Göreve açık' : 'Kapalı', a.enabled ? 'toggle-right' : 'toggle-left', 'mini', idAttr(a.id))}${team ? btn('openChat', 'Takım sohbeti', 'messages-square', 'mini', idAttr(team.id)) : btn('openChat', 'Sohbet', 'message-circle', 'mini', idAttr(a.id))}</div>
      </article>`;
    };
    if (!s.agents.length) {
      body = '<div class="panel content-pad">' + empty('Bu projede henüz ajan yok', 'Bağımsız bir ajan oluşturabilir veya takım kurulumundan başlayabilirsin.', 'contact') + btn('roomAdd', 'Takım kur', 'users', 'primary') + '</div>';
    } else {
      const teamBlocks = s.teams.map(t => {
        const members = t.members.map(getAgent).filter(Boolean).filter(a => matchAgent(a, t));
        return members.length ? `<div class="mgmt-section-head"><span>${icon('users')} Takım · ${esc(t.name)} · ${members.length} üye</span>${btn('teamOverview', 'Takım akışı', 'network', 'mini subtle', idAttr(t.id))}</div><div class="grid-cards">${members.map(a => card(a, t)).join('')}</div>` : '';
      }).join('');
      const soloBlock = `<div class="mgmt-section-head"><span>${icon('user')} Bağımsız ajanlar · ${solo.length}</span><small>Takım bağlantısı ve görev devri yoktur</small></div>`
        + (solo.length ? `<div class="grid-cards">${solo.map(a => card(a, null)).join('')}</div>` : `<div class="panel content-pad"><small>${q ? 'Aramayla eşleşen bağımsız ajan yok.' : 'Bağımsız ajan yok. “Ajan oluştur” ile tek başına çalışacak bir ajan ekleyebilirsin.'}</small></div>`);
      body = soloBlock + teamBlocks;
    }
  }
  $('#main').innerHTML = bar + body;
  hydrateFigureStages($('#main'), s.agents);
  const searchEl = $('#mgmtSearch');
  if (searchEl) {
    searchEl.oninput = e => { mgmtQuery = e.target.value; agents() };
    if (searchFocused) { searchEl.focus(); searchEl.setSelectionRange(caret, caret) }
  }
}
function command(k, kind, title, cls = 'mini') { return btn('engineCmd', title, kind === 'login' ? 'key-round' : 'download', cls, `data-engine="${k}" data-kind="${kind}"`) }
let lastQuotaRefresh = 0;
function updateQuotaDockInPlace() {
  const host = $('#dirQuotaDock');
  if (host && s) host.innerHTML = quotaDockHtml(s, { settingsOpen: !!sessionUi.quotaSettingsOpen, refreshing: !!sessionUi.quotaRefreshing });
  const strip = $('#officeQuota');
  if (strip && s) {
    const html = quotaStripHtml(s, { refreshing: !!sessionUi.quotaRefreshing });
    if (strip._html !== html) { strip.innerHTML = html; strip._html = html } // office() her state push'ta çağrılır; gereksiz DOM yenilemesini önle
  }
}
function pollLiveQuotas(force = false) {
  if (!s) return;
  if (!force && Date.now() - lastQuotaRefresh < 45000) return;
  lastQuotaRefresh = Date.now();
  if (force) { sessionUi.quotaRefreshing = true; if (page === 'motors' && toolsTab() === 'engines') motors(); else updateQuotaDockInPlace() }
  api('refreshQuotas', { force }).then(next => {
    sessionUi.quotaRefreshing = false;
    if (next) {
      s = next;
      if (page === 'motors' && toolsTab() === 'engines') motors();
      else if (page === 'chat' || page === 'office') updateQuotaDockInPlace();
    } else if (page === 'motors' && toolsTab() === 'engines') motors();
    else updateQuotaDockInPlace();
  }).catch(() => { sessionUi.quotaRefreshing = false; if (page === 'motors' && toolsTab() === 'engines') motors(); else updateQuotaDockInPlace() });
}
function updateContextPanePreservingScroll(pane, html) {
  if (!pane) return;
  const y = pane.scrollTop;
  const openSummaries = new Set([...pane.querySelectorAll('details[open] > summary')].map(el => el.textContent.trim()));
  pane.innerHTML = html;
  if (openSummaries.size) {
    for (const d of pane.querySelectorAll('details')) {
      const sum = d.querySelector(':scope > summary')?.textContent?.trim() || '';
      if (openSummaries.has(sum)) d.open = true;
    }
  }
  pane.scrollTop = y;
}
function refreshOpenContextInspector() {
  if (page !== 'chat' || inspectorTab !== 'context') return;
  const pane = $('#ctxContextPanel');
  if (!pane || pane.hidden) return;
  const pctEl = $('#chatInspector .insp-tab-pct');
  if (chatId === NORMAL_TARGET) {
    const nc = (s.normalChats || []).find(c => c.id === selectedNormalId) || s.normalChats?.[0] || null;
    if (!nc) return;
    updateContextPanePreservingScroll(pane, contextInspectorHtml(s, { mode: 'normal', chat: nc }));
    if (pctEl) pctEl.textContent = computeContextSnapshot(s, { mode: 'normal', chat: nc }).usedPct + '%';
  } else if (chatId) {
    const session = sessionId(), view = scope(s, chatId, session), team = s.teams.find(t => t.id === chatId);
    const selMem = team ? inspectorMembers.get(chatKey()) || '' : '';
    updateContextPanePreservingScroll(pane, contextInspectorHtml(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: selMem }));
    if (pctEl) pctEl.textContent = computeContextSnapshot(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: selMem }).usedPct + '%';
  }
}
setInterval(() => {
  if (document.hidden) return;
  if (page === 'chat' || page === 'office' || (page === 'motors' && toolsTab() === 'engines')) pollLiveQuotas(false);
}, 60000);
setInterval(() => {
  if (document.hidden) return;
  refreshOpenContextInspector();
}, 30000);
startTaskDurationTicker();
function motors(force = true) {
  const tokens = {};
  if (!force && toolsTab() === 'settings' && $('#settingsZoomValue')?.textContent === `%${s.uiZoom ?? 100}`) return;
  if (toolsTab() !== 'engines') { $('#main').innerHTML = `<div class="page-bar"><div class="page-bar-left">${toolTabs()}</div><div class="page-bar-right">${toolsHeadButton()}</div></div>` + toolsBody(s); afterToolsRender(); return }
  afterToolsRender();
  pollLiveQuotas(false);
  const pinnedDock = new Set(quotaDockEngines());
  const officeDock = new Set(quotaDockEngines('office'));
  for (const task of s.tasks) for (const metric of task.metrics || []) if (metric.engine && metric.known) tokens[metric.engine] = (tokens[metric.engine] || 0) + metric.tokens;
  const installedCount = Object.values(s.engines).filter(e => e?.installed).length;
  const renderQuotaWin = v => {
    const has = Number.isFinite(v?.usedPercent);
    const pct = has ? Math.min(100, Math.max(0, Math.round(v.usedPercent))) : null;
    const tone = !has ? '' : pct >= 90 ? ' is-crit' : pct >= 70 ? ' is-warn' : '';
    const lbl = v.windowDurationMins === 10080 ? 'Haftalık' : v.windowDurationMins ? Math.round(v.windowDurationMins / 60) + ' saat' : 'Dönem';
    const remTxt = has && Number.isFinite(v.remainingPercent) ? ` (%${Math.round(v.remainingPercent)} kaldı)` : '';
    return `<small>${lbl} · ${has ? '%' + pct + ' kullanıldı' + remTxt : 'Veri bekleniyor'}</small>${has ? '<div class="progress' + tone + '"><i style="width:' + pct + '%"></i></div>' : ''}${v.resetsAt ? '<small>Sıfırlama ' + stamp(v.resetsAt * 1000) + '</small>' : ''}`;
  };
  $('#main').innerHTML = `<div class="page-bar"><div class="page-bar-left">${toolTabs()}<span class="page-pill">${installedCount} / ${Object.keys(registry).length} motor kurulu</span></div><div class="page-bar-right">${btn('quotaDockRefresh', sessionUi.quotaRefreshing ? 'Limitler yenileniyor…' : 'Limitleri yenile', 'gauge', '', sessionUi.quotaRefreshing ? 'disabled' : '')}${btn('scan', s.scanning ? 'Taranıyor…' : 'Yeniden tara', 'refresh-cw', '', s.scanning ? 'disabled' : '')}</div></div><div class="grid-cards">${Object.entries(registry).map(([k, r]) => { const e = s.engines[k], q = e?.quota || {}; const shownInChat = pinnedDock.has(k), shownInOffice = officeDock.has(k); const groups = Array.isArray(q.groups) && q.groups.length ? q.groups : null; const windows = k === 'claude' || k === 'codex' || k === 'gemini' ? [q.primary || { windowDurationMins: 300 }, q.secondary || { windowDurationMins: 10080 }] : [q.primary, q.secondary].filter(Boolean); const quotaHtml = groups ? groups.map(g => `<div class="engine-quota-group"><div class="engine-qgroup-title" title="${esc(g.description || g.name)}">${esc(g.name)}</div>${[g.primary, g.secondary].filter(Boolean).map(renderQuotaWin).join('')}</div>`).join('') : windows.length ? windows.map(renderQuotaWin).join('') : (e?.installed && e?.auth === 'Bağlı' ? '<small>Sağlayıcı aktif · Kota penceresi bildirilmiyor</small>' : '<small>Bu motor için sağlayıcı kota yüzdesi gelmedi.</small>'); return `<article class="panel card engine-card"><div class="engineHeader">${mark(k)}<div><h2>${r.name}</h2><small>${r.vendor}</small></div><button type="button" class="mini engine-dock-toggle${shownInChat ? ' is-on' : ''}" data-action="quotaDockPick" data-engine="${esc(k)}" title="Sohbet sol alt limit panelinde göster/gizle" aria-pressed="${shownInChat}">${icon(shownInChat ? 'eye' : 'eye-off')}<span>Sohbet</span></button><button type="button" class="mini engine-dock-toggle${shownInOffice ? ' is-on' : ''}" data-action="quotaDockPick" data-scope="office" data-engine="${esc(k)}" aria-pressed="${shownInOffice}" title="Ofis limit kartını göster veya gizle">${icon(shownInOffice ? 'eye' : 'eye-off')}<span>Ofis</span></button></div><div class="row"><span class="badge ${e?.installed ? 'tint' : ''}">${e?.installed ? 'Kurulu' : e ? 'Kurulu değil' : 'Taranıyor'}</span>${e?.auth ? '<span class="badge">' + esc(e.auth) + (e.accountKind ? ' · ' + esc(e.accountKind) : '') + '</span>' : ''}</div>${e?.notice ? '<small class="engine-notice" style="color:#f0a197">' + esc(e.notice) + '</small>' : ''}<div class="tagline">SÜRÜM</div><small class="mono">${esc(e?.version || '—')}</small><div class="tagline">MODELLER VE YETENEKLER</div><small>${e?.models?.length || 0} model · ${e?.skills?.length || 0} yetenek · ${e?.mcp?.length || 0} MCP</small><div class="tagline">KULLANIM LİMİTİ</div>${quotaHtml}<small>Bu projede kaydedilen kullanım · ${tokens[k] === undefined ? '—' : tokens[k].toLocaleString('tr-TR') + ' token'}</small><div class="cardfoot"><div class="row">${e?.installed ? command(k, 'login', e.auth === 'Bağlı' ? 'Hesap değiştir' : 'Bağlan') + command(k, 'update', 'Güncelle') : command(k, 'install', 'Kur', 'primary mini')}</div>${btn('docs', '', 'book-open', 'icon-btn', idAttr(k) + ' aria-label="Resmî belgeler"')}</div></article>` }).join('')}</div>`;
}
const LANE_META = {
  'Yapılacak': { ico: 'circle-dashed', empty: 'Henüz görev yok', hint: 'Yeni kart ekle veya buraya sürükle' },
  'Yapılıyor': { ico: 'circle-play', empty: 'Aktif çalışma yok', hint: 'Başlatılan görevler burada görünür' },
  'Kontrol': { ico: 'shield-check', empty: 'Kontrolde kart yok', hint: 'Doğrulama bekleyen işler burada toplanır' },
  'Bitti': { ico: 'circle-check', empty: 'Tamamlanan kart yok', hint: 'Biten görevler burada arşivlenir' },
  'Beklemede': { ico: 'circle-pause', empty: 'Bekleyen kart yok', hint: 'Duraklatılan işler buraya alınır' }
};
function isBoardTaskRunning(t) {
  if (!t || !s) return false;
  return (s.running || []).includes(t.id) || Boolean(t.normalChatId && (s.normalChatRunning || []).includes(t.normalChatId) && (s.normalChats || []).find(c => c.id === t.normalChatId)?.messages?.some(m => m.running && m.kanbanTaskId === t.id));
}
const BOARD_GROUP_PALETTE = ['#7dd3fc', '#c084fc', '#fbbf24', '#34d399', '#f472b6', '#fb923c', '#93c5fd', '#d2f47a'];
function taskGroupsOf(state = s) {
  return Array.isArray(state?.taskGroups) ? state.taskGroups.filter(g => g && g.id && g.name) : [];
}
function visibleBoardTasks() {
  const q = boardQuery.trim().toLocaleLowerCase('tr');
  const allTasks = s?.tasks || [];
  const grpById = new Map(taskGroupsOf(s).map(g => [g.id, g]));
  return allTasks.filter(t => {
    if (boardTarget === '__unassigned__' && (t.target || t.normalChatId)) return false;
    if (boardTarget && boardTarget !== '__unassigned__' && t.target !== boardTarget) return false;
    const validGid = t.groupId && grpById.has(t.groupId) ? t.groupId : '';
    if (boardGroupFilter === '__ungrouped__' && validGid) return false;
    if (boardGroupFilter && boardGroupFilter !== '__ungrouped__' && validGid !== boardGroupFilter) return false;
    if (!q) return true;
    const nc = t.normalChatId ? (s.normalChats || []).find(c => c.id === t.normalChatId) : null;
    const grpName = validGid ? (grpById.get(validGid)?.name || '') : '';
    const hay = [t.title, t.description, grpName, targetName(t.target), nc?.title || '', ...(t.files || []).map(f => f.name)].join(' ').toLocaleLowerCase('tr');
    return hay.includes(q);
  });
}
function openBoardGroupCreateModal({ taskIds = [], defaultLane = 'Yapılacak' } = {}) {
  const groups = taskGroupsOf(s);
  const defColor = BOARD_GROUP_PALETTE[groups.length % BOARD_GROUP_PALETTE.length];
  const swatches = BOARD_GROUP_PALETTE.map(c => `<label class="lane-color-opt"><input type="radio" name="color" value="${c}" ${c === defColor ? 'checked' : ''}><span style="--sw:${c}"></span></label>`).join('');
  modal(
    taskIds.length ? `Yeni kart grubu (${taskIds.length} kart)` : 'Yeni kart grubu',
    `<div class="fields">
      <label class="field"><span>Grup adı <small>(ör. Tasarım, Ödeme, Buglar, Sprint 2)</small></span><input name="name" required maxlength="60" autofocus placeholder="Örn. Arayüz düzenlemeleri"></label>
      <div class="field"><span>Grup rengi</span><div class="lane-color-swatches">${swatches}</div></div>
      <small>Gruplar sütun içinde daraltılıp açılabilir; kartları sürükleyip gruba bırakabilir veya seçim moduyla topluca gruplayabilirsin.</small>
    </div>`,
    btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon('folder-plus')}${taskIds.length ? `Oluştur ve grupla (${taskIds.length})` : 'Grubu oluştur'}</button>`,
    async f => {
      const name = String(f.get('name') || '').trim();
      const color = String(f.get('color') || defColor);
      const res = await api('taskGroupCreate', { name, color, lane: defaultLane, taskIds });
      if (res?.state) apply(res.state);
      if (taskIds.length) resetBoardSelection();
      if (page === 'tasks') board();
      toast(res?.assigned ? `“${name}” grubu oluşturuldu ve ${res.assigned} kart içine alındı.` : `“${name}” grubu oluşturuldu.`);
    },
    { glyph: 'folder-plus' }
  );
}
function openBoardGroupMoveModal(ids, singleTitle = '') {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean))];
  if (!cleanIds.length) return;
  const groups = taskGroupsOf(s);
  const byId = new Map((s?.tasks || []).map(t => [t.id, t]));
  const picked = cleanIds.map(id => byId.get(id)).filter(Boolean);
  const validGroupIds = new Set(groups.map(g => g.id));
  const counts = new Map();
  for (const t of s?.tasks || []) {
    if (t?.groupId && validGroupIds.has(t.groupId)) counts.set(t.groupId, (counts.get(t.groupId) || 0) + 1);
  }
  const hasGrouped = picked.some(t => t.groupId && validGroupIds.has(t.groupId));
  const commonGid = picked.length && picked.every(t => t.groupId && t.groupId === picked[0].groupId) ? picked[0].groupId : '';
  const defColor = BOARD_GROUP_PALETTE[groups.length % BOARD_GROUP_PALETTE.length];
  const swatches = BOARD_GROUP_PALETTE.map(c => `<label class="lane-color-opt"><input type="radio" name="color" value="${c}" ${c === defColor ? 'checked' : ''}><span style="--sw:${c}"></span></label>`).join('');
  const listHtml = groups.length
    ? `<div class="bg-move-list">${groups.map(g => {
      const isCur = commonGid === g.id;
      const cnt = counts.get(g.id) || 0;
      return `<button type="button" class="bg-move-item${isCur ? ' is-current' : ''}" data-pick-tgrp="${esc(g.id)}" style="--grp-c:${esc(g.color || '#7dd3fc')}">
        <span class="bg-move-dot"></span>
        <span class="bg-move-name">${esc(g.name)}</span>
        <span class="bg-move-cnt">${cnt} kart</span>
        ${isCur ? `<span class="bg-move-cur">${icon('check')}</span>` : ''}
      </button>`;
    }).join('')}${hasGrouped ? `<button type="button" class="bg-move-item is-ungroup" data-pick-tgrp="">
      <span class="bg-move-ico">${icon('folder-minus')}</span>
      <span class="bg-move-name">Gruptan çıkar (Grupsuz)</span>
      <span class="bg-move-cnt">Ana sütun</span>
    </button>` : ''}</div>`
    : `<p class="bodytext">Henüz kart grubun yok. Aşağıdan hemen yeni grup oluşturup seçili kartları içine alabilirsin.</p>`;

  const headingLabel = cleanIds.length === 1 && singleTitle
    ? `Gruba al · ${singleTitle.slice(0, 42)}`
    : `Kartları grupla (${cleanIds.length} kart)`;

  modal(
    headingLabel,
    `<div class="bg-move-modal">
      ${listHtml}
      <div class="bg-move-divider"><span>veya yeni grup oluştur ve içine al</span></div>
      <div class="fields">
        <label class="field"><span>Yeni grup adı</span><input name="name" maxlength="60" placeholder="Örn. Tasarım, Mobil, Acil işler" ${groups.length ? '' : 'autofocus'}></label>
        <div class="field"><span>Grup rengi</span><div class="lane-color-swatches">${swatches}</div></div>
      </div>
    </div>`,
    btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon('folder-plus')}Yeni gruba al (${cleanIds.length})</button>`,
    async f => {
      const name = String(f.get('name') || '').trim();
      if (!name) { toast('Yeni grup oluşturmak için bir ad yaz veya yukarıdan mevcut bir gruba tıkla.'); return; }
      const color = String(f.get('color') || defColor);
      const firstLane = picked[0]?.status || 'Yapılacak';
      const res = await api('taskGroupCreate', { name, color, lane: firstLane, taskIds: cleanIds });
      if (res?.state) apply(res.state);
      resetBoardSelection();
      if (page === 'tasks') board();
      toast(`“${name}” grubu oluşturuldu ve ${res?.assigned || cleanIds.length} kart içine alındı.`);
    },
    { glyph: 'folder-plus' }
  );

  $('#modalBody .bg-move-list')?.addEventListener('click', async e => {
    const pick = e.target.closest('[data-pick-tgrp]');
    if (!pick) return;
    const gid = pick.dataset.pickTgrp || '';
    try {
      const res = await api('taskGroupAssign', { ids: cleanIds, groupId: gid });
      if (res?.state) apply(res.state);
      $('#modal')?.close();
      resetBoardSelection();
      if (page === 'tasks') board();
      if (!gid) toast(`${res?.updated || cleanIds.length} kart gruptan çıkarıldı.`);
      else {
        const gName = groups.find(g => g.id === gid)?.name || 'grup';
        toast(`${res?.updated || cleanIds.length} kart “${gName}” grubuna alındı.`);
      }
    } catch (err) { toast(errorMsg(err)); }
  });
}
function openBoardGroupRenameModal(gid) {
  const grp = taskGroupsOf(s).find(g => g.id === gid);
  if (!grp) return;
  const defColor = grp.color || BOARD_GROUP_PALETTE[0];
  const swatches = BOARD_GROUP_PALETTE.map(c => `<label class="lane-color-opt"><input type="radio" name="color" value="${c}" ${c === defColor ? 'checked' : ''}><span style="--sw:${c}"></span></label>`).join('');
  modal(
    'Kart grubunu düzenle',
    `<div class="fields">
      <label class="field"><span>Grup adı</span><input name="name" maxlength="60" required autofocus value="${esc(grp.name)}"></label>
      <div class="field"><span>Grup rengi</span><div class="lane-color-swatches">${swatches}</div></div>
    </div>`,
    btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon('check')}Kaydet</button>`,
    async f => {
      const name = String(f.get('name') || '').trim();
      const color = String(f.get('color') || defColor);
      const res = await api('taskGroupRename', { id: gid, name, color });
      if (res?.state) apply(res.state);
      if (page === 'tasks') board();
      toast('Grup güncellendi.');
    },
    { glyph: 'pencil' }
  );
}
function openBoardGroupDeleteModal(gid) {
  const grp = taskGroupsOf(s).find(g => g.id === gid);
  if (!grp) return;
  const cnt = (s?.tasks || []).filter(t => t.groupId === gid).length;
  modal(
    'Kart grubunu kaldır',
    `<div class="bodytext"><strong>${esc(grp.name)}</strong> grubu kaldırılacak.${cnt ? ` İçindeki <strong>${cnt} kart</strong> silinmez, normal sütun kartı olarak kalır.` : ''}</div>`,
    btn('close', 'Vazgeç') + `<button type="submit" class="danger">${icon('trash-2')}Grubu kaldır</button>`,
    async () => {
      const res = await api('taskGroupDelete', { id: gid });
      if (boardGroupFilter === gid) boardGroupFilter = '';
      if (res?.state) apply(res.state);
      if (page === 'tasks') board();
      toast(`“${grp.name}” grubu kaldırıldı; kartlar korundu.`);
    },
    { glyph: 'trash-2' }
  );
}
function openBoardMergeModal() {
  const visibleIds = new Set(visibleBoardTasks().map(t => t.id));
  for (const id of [...boardUi.selected]) if (!visibleIds.has(id)) boardUi.selected.delete(id);
  const allIds = [...boardUi.selected];
  const tasksById = new Map((s?.tasks || []).map(t => [t.id, t]));
  const runningCount = allIds.filter(id => { const t = tasksById.get(id); return t && isBoardTaskRunning(t); }).length;
  let orderedIds = allIds.filter(id => { const t = tasksById.get(id); return t && !isBoardTaskRunning(t); });
  if (orderedIds.length < 2) {
    toast(runningCount > 0
      ? 'Çalışan kartlar birleştirilemez. En az 2 durgun kart seç.'
      : 'Birleştirmek için en az 2 kart seçmelisin.');
    return;
  }
  const first = tasksById.get(orderedIds[0]);
  const customLanes = Array.isArray(s?.customLanes) ? s.customLanes.filter(l => l && l.name) : [];
  const laneNames = [...statuses, ...customLanes.map(l => l.name)];
  const defaultStatus = laneNames.includes(first?.status) ? first.status : 'Yapılacak';
  const totalFiles = new Set(orderedIds.flatMap(id => (tasksById.get(id)?.files || []).map(f => f.path || f.name))).size;
  const totalImages = new Set(orderedIds.flatMap(id => (tasksById.get(id)?.files || []).filter(f => /\.(png|webp|jpe?g|gif)$/i.test(f.name || '')).map(f => f.path || f.name))).size;
  const totalFolders = new Set(orderedIds.flatMap(id => tasksById.get(id)?.folders || [])).size;

  const renderOrderRows = () => orderedIds.map((id, idx) => {
    const t = tasksById.get(id);
    if (!t) return '';
    const fCnt = t.files?.length || 0;
    const imgCnt = (t.files || []).filter(f => /\.(png|webp|jpe?g|gif)$/i.test(f.name || '')).length;
    return `<div class="merge-order-row" data-merge-id="${esc(id)}">
      <span class="merge-order-idx">${idx + 1}</span>
      <div class="merge-order-copy">
        <strong>${esc(t.title || 'Başlıksız görev')}</strong>
        <small>${esc(t.status || 'Yapılacak')}${imgCnt ? ` · ${imgCnt} görsel` : ''}${fCnt > imgCnt ? ` · ${fCnt - imgCnt} dosya` : ''}</small>
      </div>
      <div class="merge-order-acts">
        <button type="button" class="mini" data-merge-move="up" data-idx="${idx}" title="Yukarı al" aria-label="Yukarı al"${idx === 0 ? ' disabled' : ''}>${icon('chevron-up')}</button>
        <button type="button" class="mini" data-merge-move="down" data-idx="${idx}" title="Aşağı al" aria-label="Aşağı al"${idx === orderedIds.length - 1 ? ' disabled' : ''}>${icon('chevron-down')}</button>
      </div>
    </div>`;
  }).join('');

  const body = `<div class="merge-modal-body">
    <p class="bodytext">Seçilen <strong>${orderedIds.length} kart</strong> aşağıdaki sırayla, içerikleri karıştırılmadan ve aralarında bir boşluk bırakılarak tek kartta birleştirilir.${runningCount ? ` (${runningCount} çalışan kart atlandı.)` : ''}</p>
    <div class="fields">
      <label class="field"><span>Birleşik kart başlığı</span><input name="title" maxlength="240" value="${esc(first?.title || '')}" placeholder="Başlık yaz…" required></label>
      <label class="field"><span>Hedef sütun</span><select name="status">${laneNames.map(st => option(st, st, defaultStatus)).join('')}</select></label>
    </div>
    <div class="merge-summary-bar">
      <span>${icon('layers')} ${orderedIds.length} kart</span>
      ${totalImages ? `<span>${icon('image')} ${totalImages} görsel</span>` : ''}
      ${totalFiles > totalImages ? `<span>${icon('paperclip')} ${totalFiles - totalImages} dosya</span>` : ''}
      ${totalFolders ? `<span>${icon('folder')} ${totalFolders} klasör</span>` : ''}
    </div>
    <div class="merge-order-head"><span>Birleştirme sırası</span><small>Üstten alta sırayla eklenir</small></div>
    <div class="merge-order-list" id="mergeOrderList">${renderOrderRows()}</div>
    <label class="check-row merge-keep-opt"><input type="checkbox" name="keepOriginals" value="1"><span>Kaynak kartları silmeden yeni birleşik kart oluştur</span></label>
  </div>`;

  modal(
    `Kartları birleştir (${orderedIds.length})`,
    body,
    btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon('combine')}Birleştir (${orderedIds.length} kart)</button>`,
    async f => {
      try {
        const res = await api('mergeTasks', {
          ids: orderedIds,
          title: String(f.get('title') || '').trim(),
          status: String(f.get('status') || defaultStatus),
          keepOriginals: f.get('keepOriginals') === '1'
        });
        if (res?.state) apply(res.state);
        resetBoardSelection();
        if (page === 'tasks') board();
        toast(`${res?.mergedCount || orderedIds.length} kart tek kartta birleştirildi.`);
      } catch (err) {
        toast(errorMsg(err));
      }
    },
    { glyph: 'combine' }
  );

  const listEl = $('#mergeOrderList');
  if (listEl) {
    listEl.onclick = e => {
      const mv = e.target.closest('[data-merge-move]');
      if (!mv) return;
      const idx = Number(mv.dataset.idx);
      const dir = mv.dataset.mergeMove;
      const nextIdx = dir === 'up' ? idx - 1 : idx + 1;
      if (nextIdx < 0 || nextIdx >= orderedIds.length) return;
      const copy = orderedIds.slice();
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      orderedIds = copy;
      listEl.innerHTML = renderOrderRows();
    };
  }
}
function openBoardBulkTransferModal() {
  const visibleIds = new Set(visibleBoardTasks().map(t => t.id));
  for (const id of [...boardUi.selected]) if (!visibleIds.has(id)) boardUi.selected.delete(id);
  const ids = [...boardUi.selected];
  if (!ids.length) return;
  const curNorm = String(s?.project || '').replace(/[\\/]+$/, '').toLowerCase();
  const others = (s?.projects || []).filter(p => p?.folder && String(p.folder).replace(/[\\/]+$/, '').toLowerCase() !== curNorm);
  if (!others.length) {
    toast('Gönderilebilecek başka kayıtlı proje bulunamadı.');
    return;
  }
  const statusOpts = `<option value="__keep__">Her kartın mevcut sütununu koru</option>`
    + statuses.map(st => option(st, st, 'Yapılacak')).join('');
  const body = `<div class="merge-modal-body">
    <p class="bodytext">Seçilen <strong>${ids.length} kart</strong> hedef projenin görev panosuna gönderilecek.</p>
    <div class="fields">
      <label class="field"><span>Hedef proje</span><select name="projectId" required>${others.map(p => option(p.id || p.folder, `${p.name || p.folder.split(/[\\/]/).pop()} (${p.folder})`, others[0].id || others[0].folder)).join('')}</select></label>
      <label class="field"><span>Hedef sütun</span><select name="status">${statusOpts}</select></label>
    </div>
    <label class="check-row merge-keep-opt"><input type="checkbox" name="removeFromCurrent" value="1"><span>Bu projeden taşı (gönderdikten sonra buradan sil)</span></label>
  </div>`;
  modal(
    `Başka projeye gönder (${ids.length} kart)`,
    body,
    btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon('folder-output')}Gönder (${ids.length})</button>`,
    async f => {
      try {
        const pickedVal = String(f.get('projectId') || '');
        const targetProj = others.find(p => (p.id || p.folder) === pickedVal) || others[0];
        const stVal = String(f.get('status') || 'Yapılacak');
        const res = await api('sendTasksToProject', {
          ids,
          projectId: targetProj.id || '',
          folder: targetProj.folder,
          status: stVal === '__keep__' ? 'Yapılacak' : stVal,
          keepStatus: stVal === '__keep__',
          removeFromCurrent: f.get('removeFromCurrent') === '1'
        });
        if (res?.state) apply(res.state);
        resetBoardSelection();
        if (page === 'tasks') board();
        const extra = res?.skippedRunningMove ? ` (${res.skippedRunningMove} çalışan kart buradan silinmedi)` : '';
        toast(`${res?.count || ids.length} kart "${res?.targetProjectName || targetProj.name}" projesine ${res?.movedCount ? 'taşındı' : 'gönderildi'}.${extra}`);
      } catch (err) {
        toast(errorMsg(err));
      }
    },
    { glyph: 'folder-output' }
  );
}
function openBoardBulkDeleteModal() {
  const visibleIds = new Set(visibleBoardTasks().map(t => t.id));
  for (const id of [...boardUi.selected]) if (!visibleIds.has(id)) boardUi.selected.delete(id);
  const ids = [...boardUi.selected];
  if (!ids.length) return;
  const tasksById = new Map((s?.tasks || []).map(t => [t.id, t]));
  const runningSelected = ids.filter(id => { const t = tasksById.get(id); return t && isBoardTaskRunning(t); });
  const deletableCount = ids.filter(id => { const t = tasksById.get(id); return t && !isBoardTaskRunning(t); }).length;
  modal(
    'Kartlar silinsin mi?',
    `<div class="bodytext">${ids.length} kart silinsin mi? Çalışan kartlar atlanır. Sohbet ve rapor kayıtları korunur.</div>`,
    btn('close', 'Vazgeç') + `<button type="submit" class="danger">${icon('trash-2')}Seçilenleri sil (${ids.length})</button>`,
    async () => {
      try {
        apply(await api('deleteTasks', { ids }));
        resetBoardSelection();
        if (page === 'tasks') board();
        if (runningSelected.length && deletableCount > 0) {
          toast(`${deletableCount} kart silindi, ${runningSelected.length} çalışan kart atlandı.`);
        } else if (runningSelected.length) {
          toast(`${runningSelected.length} çalışan kart atlandı.`);
        } else {
          toast(`${deletableCount} kart silindi.`);
        }
      } catch (err) {
        toast(errorMsg(err));
      }
    },
    { glyph: 'trash-2' }
  );
}
async function moveSelectedBoardTasks(ids, status) {
  const tasksById = new Map((s?.tasks || []).map(t => [t.id, t]));
  const picked = ids.map(id => tasksById.get(id)).filter(Boolean);
  const skipped = picked.filter(t => isBoardTaskRunning(t)).length;
  const moved = picked.filter(t => !isBoardTaskRunning(t) && t.status !== status).length;
  try {
    apply(await api('moveTasks', { ids, status }));
    resetBoardSelection();
    if (page === 'tasks') board();
    toast(`${moved} kart "${status}" sütununa taşındı.` + (skipped ? ` ${skipped} çalışan kart atlandı.` : ''));
  } catch (err) {
    toast(errorMsg(err));
  }
}
function openBoardBulkMoveModal() {
  const visibleIds = new Set(visibleBoardTasks().map(t => t.id));
  for (const id of [...boardUi.selected]) if (!visibleIds.has(id)) boardUi.selected.delete(id);
  const ids = [...boardUi.selected];
  if (!ids.length) return;
  const customLanes = Array.isArray(s?.customLanes) ? s.customLanes.filter(l => l && l.name) : [];
  const laneNames = [...statuses, ...customLanes.map(l => l.name)];
  const first = (s?.tasks || []).find(t => t.id === ids[0]);
  const defaultStatus = laneNames.find(n => n !== first?.status) || laneNames[0];
  modal(
    'Kartlar taşınsın mı?',
    `<div class="bodytext">${ids.length} kart seçilen sütuna taşınacak. Çalışan kartlar atlanır.</div>
      <label class="field"><span>Hedef sütun</span><select name="status">${laneNames.map(st => option(st, st, defaultStatus)).join('')}</select></label>`,
    btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon('columns-3')}Taşı (${ids.length})</button>`,
    f => moveSelectedBoardTasks(ids, String(f.get('status') || defaultStatus)),
    { glyph: 'columns-3' }
  );
}
function board() {
  const searchFocused = document.activeElement?.id === 'boardSearch';
  const caret = searchFocused ? document.activeElement.selectionStart : 0;
  const prevGridScrollLeft = $('.lanegrid')?.scrollLeft || 0;
  const scrollMap = new Map([...document.querySelectorAll('.lane[data-lane] .lane-body')].map(el => [el.closest('[data-lane]').dataset.lane, el.scrollTop]));
  const q = boardQuery.trim().toLocaleLowerCase('tr');
  const allTasks = s.tasks || [];
  const filtered = visibleBoardTasks();
  const visibleIds = new Set(filtered.map(t => t.id));
  for (const id of [...boardUi.selected]) if (!visibleIds.has(id)) boardUi.selected.delete(id);
  const runningCount = allTasks.filter(isBoardTaskRunning).length;
  const selectedCount = boardUi.selected.size;
  const taskGroups = taskGroupsOf(s);
  const groupById = new Map(taskGroups.map(g => [g.id, g]));
  if (boardGroupFilter && boardGroupFilter !== '__ungrouped__' && !groupById.has(boardGroupFilter)) boardGroupFilter = '';
  const totalCountByGroup = new Map();
  for (const t of allTasks) {
    if (t?.groupId && groupById.has(t.groupId)) totalCountByGroup.set(t.groupId, (totalCountByGroup.get(t.groupId) || 0) + 1);
  }
  const assigneeOpts = '<option value="">Tüm atamalar</option><option value="__unassigned__"' + (boardTarget === '__unassigned__' ? ' selected' : '') + '>Atanmamış</option>' +
    (s.teams.length ? '<optgroup label="Takımlar">' + s.teams.map(t => option(t.id, t.name, boardTarget)).join('') + '</optgroup>' : '') +
    (s.agents.length ? '<optgroup label="Ajanlar">' + s.agents.map(a => option(a.id, a.name, boardTarget)).join('') + '</optgroup>' : '');
  const groupFilterHtml = taskGroups.length
    ? `<select id="boardGroupFilter" class="board-filter" aria-label="Gruba göre filtrele"><option value="">Tüm gruplar (${taskGroups.length})</option><option value="__ungrouped__"${boardGroupFilter === '__ungrouped__' ? ' selected' : ''}>Grupsuz</option>${taskGroups.map(g => option(g.id, `${g.name} (${totalCountByGroup.get(g.id) || 0})`, boardGroupFilter)).join('')}</select>`
    : '';
  const bulkControls = boardUi.selectMode
    ? `<div class="board-bulk-bar" role="toolbar" aria-label="Toplu seçim araçları">
        ${btn('boardSelectAll', 'Tümünü seç', 'check-check', 'mini board-bulk-btn', filtered.length ? '' : 'disabled')}
        ${btn('boardClearSelection', 'Seçimi kaldır', 'square', 'mini board-bulk-btn', selectedCount ? '' : 'disabled')}
        ${btn('boardGroupSelected', `Grupla (${selectedCount})`, 'folder-plus', 'mini board-bulk-group', selectedCount ? '' : 'disabled')}
        ${btn('boardMergeSelected', `Birleştir (${selectedCount})`, 'combine', 'mini primary board-bulk-merge', selectedCount >= 2 ? '' : 'disabled')}
        ${btn('boardMoveSelected', `Sütuna taşı (${selectedCount})`, 'columns-3', 'mini board-bulk-btn board-bulk-move', selectedCount ? '' : 'disabled')}
        ${btn('boardTransferSelected', `Başka projeye (${selectedCount})`, 'folder-output', 'mini board-bulk-btn', selectedCount ? '' : 'disabled')}
        ${btn('boardDeleteSelected', `Seçilenleri sil (${selectedCount})`, 'trash-2', 'mini danger board-bulk-del', selectedCount ? '' : 'disabled')}
        ${btn('boardSelectClose', 'Kapat', 'x', 'mini board-bulk-btn')}
      </div>`
    : btn('boardSelectMode', 'Seçim modu', 'check-square', 'board-select-btn');
  const bar = `<div class="board-bar${boardUi.selectMode ? ' is-select-mode' : ''}">
    <div class="board-bar-left">
      <div class="board-search">${icon('search')}<input id="boardSearch" type="search" placeholder="Kartlarda veya gruplarda ara…" value="${esc(boardQuery)}" aria-label="Kartlarda ara">${boardQuery ? btn('boardClearSearch', '', 'x', 'board-search-clear', 'aria-label="Aramayı temizle"') : ''}</div>
      <select id="boardTargetFilter" class="board-filter" aria-label="Atamaya göre filtrele">${assigneeOpts}</select>
      ${groupFilterHtml}
      <div class="board-stats">
        <span class="board-stat-pill">${filtered.length}${filtered.length !== allTasks.length ? ' / ' + allTasks.length : ''} kart</span>
        ${runningCount ? '<span class="board-stat-pill is-live"><i class="dot"></i>' + runningCount + ' çalışıyor</span>' : ''}
      </div>
    </div>
    <div class="board-bar-right">${bulkControls}${btn('boardGroupCreate', 'Grup ekle', 'folder-plus', 'board-select-btn')}${btn('laneAdd', 'Sütun ekle', 'columns-3', 'board-select-btn')}${btn('task', 'Yeni kart', 'plus', 'primary board-new-btn')}</div>
  </div>`;
  const selectedOrder = new Map([...boardUi.selected].map((id, i) => [id, i + 1]));
  const renderCard = t => {
    const nc = t.normalChatId ? (s.normalChats || []).find(c => c.id === t.normalChatId) : null;
    const isRunning = isBoardTaskRunning(t);
    const isSelected = boardUi.selected.has(t.id);
    const selNum = selectedOrder.get(t.id) || 0;
    const images = (t.files || []).filter(f => /\.(png|webp|jpe?g|gif)$/i.test(f.name));
    const photo = images[0];
    const titleStr = String(t.title || '').trim();
    const descStr = String(t.description || '').trim();
    const showDesc = descStr && descStr.toLocaleLowerCase('tr') !== titleStr.toLocaleLowerCase('tr');
    const agent = getAgent(t.target), team = s.teams.find(v => v.id === t.target);
    const chatLink = resolveTaskChatTarget(s, t);
    const hasChatRef = Boolean(t.normalChatId || t.target);
    const canJump = hasChatRef && !boardUi.selectMode;
    const jumpAttrs = canJump
      ? ` role="button" tabindex="0" data-action="taskGoToChat" ${idAttr(t.id)} title="${chatLink.deleted ? 'Oturum silinmiştir' : 'Göreve git — sohbette bu mesaja atla'}"`
      : '';
    const goOverlay = canJump
      ? (chatLink.deleted
        ? `<span class="taskcard-assignee-go is-gone">${icon('ban')}Oturum silindi</span>`
        : `<span class="taskcard-assignee-go">${icon('arrow-up-right')}Göreve git</span>`)
      : '';
    const jumpCls = canJump ? ` is-jumpable${chatLink.deleted ? ' is-deleted-session' : ''}` : '';
    const extRun = t.externalRun && t.externalRun.label ? t.externalRun : null;
    const isExternalActive = Boolean(extRun && t.status === 'Yapılıyor' && !extRun.completedAt);
    const extIco = extRun?.app === 'antigravity' ? 'orbit' : extRun?.app === 'claude' ? 'sparkles' : extRun?.app === 'codex' ? 'cpu' : 'terminal';
    const assigneeHtml = agent
      ? `<span class="taskcard-assignee${jumpCls}"${jumpAttrs}><span class="taskcard-assignee-main">${avatar(agent)}<span class="taskcard-assignee-name">${esc(agent.name)}</span></span>${goOverlay}</span>`
      : team
        ? `<span class="taskcard-assignee${jumpCls}"${jumpAttrs}><span class="taskcard-assignee-main"><span class="taskcard-assignee-ico">${icon('users')}</span><span class="taskcard-assignee-name">${esc(team.name)}</span>${teamActiveHtml(t, isRunning)}</span>${goOverlay}</span>`
        : nc
          ? `<span class="taskcard-assignee is-normal${jumpCls}"${jumpAttrs}><span class="taskcard-assignee-main">${mark(nc.engine || 'claude')}<span class="taskcard-assignee-name">${esc(nc.title || 'Normal CLI')}</span></span>${goOverlay}</span>`
          : extRun
            ? `<span class="taskcard-assignee is-external${isExternalActive ? ' is-ext-live' : ''}" title="${esc(extRun.label + (extRun.targetTitle ? ' · ' + extRun.targetTitle : '') + (extRun.viaMcp ? ' · MCP Bitti bildirimi aktif' : ''))}"><span class="taskcard-assignee-main"><span class="taskcard-assignee-ico">${icon(extIco)}</span><span class="taskcard-assignee-name">${esc(extRun.label)}</span>${extRun.viaMcp ? '<em class="taskcard-mcp-tag">MCP</em>' : ''}</span></span>`
            : chatLink.deleted
              ? `<span class="taskcard-assignee is-deleted-session${jumpCls}"${jumpAttrs}><span class="taskcard-assignee-main"><span class="taskcard-assignee-ico is-gone">${icon('ban')}</span><span class="taskcard-assignee-name">Oturum silindi</span></span>${goOverlay}</span>`
              : `<span class="taskcard-assignee is-unassigned"><span class="taskcard-assignee-name">Hedef yok</span></span>`;
    const todoHtml = t.todos?.items?.length ? (() => { const { done, total } = todoProgress(t.todos.items); const pct = total ? Math.round(done / total * 100) : 0; const failedCount = t.todos.items.filter(x => x.status === 'failed').length; return `<div class="taskcard-todos"><span class="taskcard-todos-bar"><i style="width:${pct}%"></i></span><span>${done}/${total}</span>${failedCount ? `<span class="taskcard-todos-fail" title="Hata veren iş sayısı">${icon('circle-alert')}${failedCount}</span>` : ''}</div>` })() : '';
    const fileCount = t.files?.length || 0, folderCount = t.folders?.length || 0;
    const mdName = t.markdownPath ? String(t.markdownPath).split(/[\\/]/).pop() : '';
    const tTime = t.created ? new Date(t.created).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }) : '';
    const isPinned = Boolean(t.pinned);
    const cardGroup = t.groupId && groupById.has(t.groupId) ? groupById.get(t.groupId) : null;
    const extDoneBtn = isExternalActive && !boardUi.selectMode
      ? `<span role="button" tabindex="0" class="taskcard-ext-done" data-action="taskMarkDone" ${idAttr(t.id)} title="Görevi Bitti olarak işaretle" aria-label="Görevi Bitti olarak işaretle">${icon('check')}<span>Bitti</span></span>`
      : '';
    const cardHeadActs = boardUi.selectMode
      ? ''
      : `<span class="taskcard-head-acts"><span role="button" tabindex="0" class="taskcard-grp-btn${cardGroup ? ' has-group' : ''}" data-action="taskGroupMove" ${idAttr(t.id)} title="${cardGroup ? 'Grup: ' + esc(cardGroup.name) + ' · Değiştir veya çıkar' : 'Gruba al'}" aria-label="Gruba al"${cardGroup ? ` style="--grp-c:${esc(cardGroup.color || '#7dd3fc')}"` : ''}>${icon(cardGroup ? 'folder-open' : 'folder-plus')}</span><span role="button" tabindex="0" class="taskcard-pin${isPinned ? ' is-pinned' : ''}" data-action="taskPin" ${idAttr(t.id)} title="${isPinned ? 'Sabitlemeyi kaldır' : 'Öncelikli olarak sabitle'}" aria-label="${isPinned ? 'Sabitlemeyi kaldır' : 'Öncelikli olarak sabitle'}">${icon(isPinned ? 'pin-off' : 'pin')}</span></span>`;
    return `<button type="button" class="taskcard${isRunning || isExternalActive ? ' is-running' : ''}${isPinned ? ' is-pinned' : ''}${justDroppedId === t.id ? ' is-dropped' : ''}${isSelected ? ' is-selected' : ''}" data-action="task" ${idAttr(t.id)} aria-selected="${isSelected ? 'true' : 'false'}" draggable="${!isRunning}">
      ${boardUi.selectMode ? `<span class="taskcard-check${isSelected ? ' is-checked' : ''}" aria-hidden="true">${isSelected ? `<em class="taskcard-check-num">${selNum}</em>` : ''}</span>` : ''}
      ${photo ? `<div class="taskcard-cover" hidden><img class="preview-img" data-thumb="${esc(photo.path)}" alt="${esc(photo.name)}">${images.length > 1 ? '<span class="taskcard-cover-count">' + icon('image') + images.length + '</span>' : ''}</div>` : ''}
      <div class="taskcard-head"><span class="taskcard-title">${isPinned ? `<span class="taskcard-pin-mark" aria-hidden="true">${icon('pin')}</span>` : ''}${esc(titleStr || 'Başlıksız görev')}</span>${isRunning ? '<span class="taskcard-live"><i class="dot"></i>Çalışıyor</span>' : isExternalActive ? `<span class="taskcard-live is-ext"><i class="dot"></i>${esc(extRun.label)}</span>` : ''}${cardHeadActs}</div>
      ${showDesc ? '<span class="taskcard-desc">' + esc(descStr.slice(0, 140)) + '</span>' : ''}
      ${todoHtml}
      ${t.error ? '<div class="taskcard-error" data-failure="' + esc(t.failure?.class || '') + '">' + icon('triangle-alert') + (t.failure?.label ? '<b class="taskcard-failure">' + esc(t.failure.label) + '</b>' : '') + '<span>' + esc(t.error.slice(0, 95)) + '</span></div>' : ''}
      <div class="taskcard-foot">${assigneeHtml}<span class="taskcard-meta">${extDoneBtn}${taskAutopilotPillHtml(t, s)}${t.fromProject ? '<span class="taskcard-pill" title="Başka projeden gönderildi: ' + esc(t.fromProject) + '">' + icon('folder-input') + esc(t.fromProject) + '</span>' : ''}${verifyBadge(t, { compact: true })}${taskDurationHtml(t)}${mdName ? '<span class="taskcard-pill is-md" title="' + esc(t.markdownPath) + '">' + icon('file-text') + esc(mdName) + '</span>' : ''}${t.plan ? '<span class="taskcard-pill is-plan" title="Plan modu açık">' + icon('list-checks') + 'Plan</span>' : ''}${fileCount ? '<span class="taskcard-pill" title="' + fileCount + ' ek">' + icon('paperclip') + fileCount + '</span>' : ''}${folderCount ? '<span class="taskcard-pill" title="' + folderCount + ' klasör">' + icon('folder') + folderCount + '</span>' : ''}${tTime ? '<span class="taskcard-time">' + esc(tTime) + '</span>' : ''}</span></div>
    </button>`;
  };
  const orderIndex = new Map(allTasks.map((t, idx) => [t.id, idx]));
  const customLanes = Array.isArray(s.customLanes) ? s.customLanes.filter(l => l && l.id && l.name) : [];
  const laneEntries = [
    ...statuses.map(name => ({ name, custom: false, id: '', color: '' })),
    ...customLanes.map((cl, idx) => ({ name: cl.name, custom: true, id: cl.id, color: cl.color || '#7dd3fc', customIdx: idx, customTotal: customLanes.length }))
  ];
  const lanes = laneEntries.map(entry => {
    const status = entry.name;
    const meta = LANE_META[status] || { ico: 'bookmark', empty: 'Kart yok', hint: 'Buraya sürükle' };
    const items = filtered.filter(t => t.status === status).slice().sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff) return pinDiff;
      const aHas = Number.isFinite(a.boardOrder);
      const bHas = Number.isFinite(b.boardOrder);
      if (aHas && bHas && a.boardOrder !== b.boardOrder) return a.boardOrder - b.boardOrder;
      if (aHas !== bHas) return aHas ? 1 : -1;
      return (orderIndex.get(b.id) ?? 0) - (orderIndex.get(a.id) ?? 0);
    });
    const customControls = entry.custom
      ? `<div class="lane-custom-acts">
          <button type="button" class="lane-act-btn" data-action="laneMoveLeft" data-id="${esc(entry.id)}" title="Özel sütunu sola al" aria-label="Sola al"${entry.customIdx === 0 ? ' disabled' : ''}>${icon('chevron-left')}</button>
          <button type="button" class="lane-act-btn" data-action="laneMoveRight" data-id="${esc(entry.id)}" title="Özel sütunu sağa al" aria-label="Sağa al"${entry.customIdx === entry.customTotal - 1 ? ' disabled' : ''}>${icon('chevron-right')}</button>
          <button type="button" class="lane-act-btn" data-action="laneRename" data-id="${esc(entry.id)}" title="Sütun adını ve rengini düzenle" aria-label="Sütunu düzenle">${icon('pencil')}</button>
          <button type="button" class="lane-act-btn is-del" data-action="laneDelete" data-id="${esc(entry.id)}" title="Sütunu kaldır (kartlar Yapılacak'a taşınır)" aria-label="Sütunu kaldır">${icon('trash-2')}</button>
        </div>`
      : '';
    const apSum = status === 'Yapılacak' ? autopilotLaneSummary(s) : null;
    const apBtn = status === 'Yapılacak'
      ? `<button type="button" class="lane-ap-btn${apSum.active ? (apSum.paused ? ' is-paused' : ' is-live') : ''}" data-action="boardAutopilotOpen" title="Otonom görev planlayıcı — sıralı veya saate göre otomatik yürütme" aria-label="Otonom görev planlayıcı">${apSum.active && !apSum.paused ? '<i class="dot"></i>' : icon('bot')}<span>${apSum.active ? (apSum.paused ? `Duraklatıldı · ${apSum.done}/${apSum.total}` : `Otonom · ${apSum.done}/${apSum.total}`) : 'Otonom'}</span></button>`
      : '';
    const groupedBuckets = new Map();
    const ungroupedItems = [];
    for (const item of items) {
      if (item.groupId && groupById.has(item.groupId)) {
        if (!groupedBuckets.has(item.groupId)) groupedBuckets.set(item.groupId, []);
        groupedBuckets.get(item.groupId).push(item);
      } else {
        ungroupedItems.push(item);
      }
    }
    const groupsInLane = taskGroups.filter(g => {
      if (groupedBuckets.has(g.id)) return true;
      const totalInBoard = totalCountByGroup.get(g.id) || 0;
      return totalInBoard === 0 && !q && !boardTarget && (!boardGroupFilter || boardGroupFilter === g.id) && (g.lane || 'Yapılacak') === status;
    });
    const groupsMarkup = groupsInLane.map(g => {
      const gItems = groupedBuckets.get(g.id) || [];
      const collapsed = !q && Boolean(g.collapsedByLane ? g.collapsedByLane[status] : g.collapsed);
      const anyLive = gItems.some(isBoardTaskRunning);
      const selInGrp = gItems.filter(it => boardUi.selected.has(it.id)).length;
      const bodyMarkup = collapsed
        ? ''
        : `<div class="board-group-body">${gItems.length ? gItems.map(renderCard).join('') : '<div class="board-group-empty">Kartı buraya sürükle veya seçim modunda ekle</div>'}</div>`;
      return `<section class="board-group${collapsed ? ' is-collapsed' : ''}${anyLive ? ' has-running' : ''}" data-group-id="${esc(g.id)}" data-group-lane="${esc(status)}" style="--grp-c:${esc(g.color || '#7dd3fc')}">
        <header class="board-group-head">
          <button type="button" class="board-group-toggle" data-action="boardGroupToggle" data-id="${esc(g.id)}" data-lane="${esc(status)}" aria-expanded="${!collapsed}">
            <span class="board-group-chev">${icon(collapsed ? 'chevron-right' : 'chevron-down')}</span>
            <span class="board-group-ico">${icon(collapsed ? 'folder' : 'folder-open')}</span>
            <span class="board-group-name" title="${esc(g.name)}">${esc(g.name)}</span>
            ${anyLive ? '<i class="dot board-group-live" title="Bu grupta çalışan görev var"></i>' : ''}
            <span class="board-group-count">${selInGrp ? `${selInGrp}/${gItems.length}` : gItems.length}</span>
          </button>
          <div class="board-group-acts">
            ${gItems.length ? `<button type="button" class="board-group-act" data-action="boardGroupSelect" data-id="${esc(g.id)}" data-lane="${esc(status)}" title="Bu gruptaki kartları seç" aria-label="Bu gruptaki kartları seç">${icon('check-square')}</button>` : ''}
            <button type="button" class="board-group-act" data-action="boardGroupRename" data-id="${esc(g.id)}" title="Grubu düzenle" aria-label="Grubu düzenle">${icon('pencil')}</button>
            <button type="button" class="board-group-act is-del" data-action="boardGroupDelete" data-id="${esc(g.id)}" title="Grubu kaldır (kartlar korunur)" aria-label="Grubu kaldır">${icon('trash-2')}</button>
          </div>
        </header>
        ${bodyMarkup}
      </section>`;
    }).join('');
    const laneCardsMarkup = (groupsMarkup || ungroupedItems.length)
      ? `${groupsMarkup}${ungroupedItems.length ? `<div class="lane-ungrouped">${ungroupedItems.map(renderCard).join('')}</div>` : ''}`
      : `<div class="lane-empty">${icon(meta.ico)}<span>${esc(q || boardTarget || boardGroupFilter ? 'Eşleşen kart yok' : meta.empty)}</span><small>${esc(q || boardTarget || boardGroupFilter ? 'Filtreyi değiştirerek tüm kartları gör' : meta.hint)}</small></div>`;
    return `<section class="lane${entry.custom ? ' is-custom-lane' : ''}" data-lane="${esc(status)}"${entry.custom ? ` data-custom-lane-id="${esc(entry.id)}" style="--lane-accent:${esc(entry.color)}"` : ''}>
      <header class="lane-head"${entry.custom ? ` draggable="true" data-lane-drag="${esc(entry.id)}" title="Özel sütunu sürükleyerek yerini değiştir"` : ''}>
        <span class="lane-ico">${icon(meta.ico)}</span>
        <span class="lane-title" title="${esc(status)}">${esc(status)}</span>
        <span class="lane-count">${items.length}</span>
        ${apBtn}
        ${customControls}
        <button type="button" class="lane-add" data-action="taskInLane" data-status="${esc(status)}" title="${esc(status)} sütununa kart ekle" aria-label="${esc(status)} sütununa kart ekle">${icon('plus')}</button>
      </header>
      <div class="lane-body">
        <div class="lane-drop-hint">${icon('cloud-upload')}Buraya bırak</div>
        ${laneCardsMarkup}
      </div>
    </section>`;
  }).join('');
  $('#main').innerHTML = bar + `<div class="lanegrid${boardUi.selectMode ? ' is-select-mode' : ''}${customLanes.length ? ' has-custom-lanes' : ''}">` + lanes + '</div>';
  justDroppedId = '';
  const gridEl = $('.lanegrid');
  if (gridEl && prevGridScrollLeft > 0) gridEl.scrollLeft = prevGridScrollLeft;
  for (const [laneName, y] of scrollMap) { const b = document.querySelector(`.lane[data-lane="${CSS.escape(laneName)}"] .lane-body`); if (b) b.scrollTop = y }
  const searchEl = $('#boardSearch');
  if (searchEl) {
    searchEl.oninput = e => { boardQuery = e.target.value; board() };
    if (searchFocused) { searchEl.focus(); searchEl.setSelectionRange(caret, caret) }
  }
  const filterEl = $('#boardTargetFilter');
  if (filterEl) filterEl.onchange = e => { boardTarget = e.target.value; board() };
  const grpFilterEl = $('#boardGroupFilter');
  if (grpFilterEl) grpFilterEl.onchange = e => { boardGroupFilter = e.target.value; board() };
  for (const el of document.querySelectorAll('[data-thumb]')) {
    const f = el.dataset.thumb, wrap = el.closest('.taskcard-cover');
    if (thumbCache.has(f)) { if (thumbCache.get(f)) { el.src = thumbCache.get(f); if (wrap) wrap.hidden = false } }
    else if (!pendingThumbs.has(f)) { pendingThumbs.add(f); api('previewAttachment', { path: f }).then(v => { thumbCache.set(f, v.image || ''); if (thumbCache.size > 24) thumbCache.delete(thumbCache.keys().next().value); if (el.isConnected && v.image) { el.src = v.image; if (wrap) wrap.hidden = false } }).catch(() => { }).finally(() => pendingThumbs.delete(f)) }
  }
}
const selectedRecords = { reports: new Set(), decisions: new Set() };
function recordItems(isReport) {
  const all = (isReport ? s.reports : s.decisions).slice().reverse();
  const q = recordsQuery.trim().toLocaleLowerCase('tr');
  const items = all.filter(r => {
    if (!isReport && decisionFilter === 'pending' && r.status !== 'Yanıt bekleniyor' && r.status !== 'Onay bekliyor') return false;
    if (!isReport && decisionFilter === 'done' && (r.status === 'Yanıt bekleniyor' || r.status === 'Onay bekliyor')) return false;
    if (!q) return true;
    return [r.title, r.text, r.answer, r.detail, targetName(r.target || r.agent)].join(' ').toLocaleLowerCase('tr').includes(q);
  });
  return { all, items };
}
function records() {
  const searchFocused = document.activeElement?.id === 'recordsSearch';
  const caret = searchFocused ? document.activeElement.selectionStart : 0;
  const isReport = page === 'reports', bucket = isReport ? 'reports' : 'decisions';
  const sel = selectedRecords[bucket];
  const { all, items } = recordItems(isReport);
  const existingIds = new Set(all.map(x => x.id));
  for (const id of [...sel]) if (!existingIds.has(id)) sel.delete(id);
  const visibleIds = items.map(x => x.id);
  const selectedVisible = visibleIds.filter(id => sel.has(id));
  const allSelected = visibleIds.length > 0 && selectedVisible.length === visibleIds.length;
  const someSelected = selectedVisible.length > 0 && !allSelected;
  const pendingCount = !isReport ? all.filter(d => d.status === 'Yanıt bekleniyor' || d.status === 'Onay bekliyor').length : 0;
  const filterSeg = !isReport ? `<div class="page-seg" role="group" aria-label="Karar filtresi">${[['all', 'Tümü'], ['pending', 'Bekleyen' + (pendingCount ? ' · ' + pendingCount : '')], ['done', 'Tamamlanan']].map(([k, lbl]) => `<button type="button" data-action="decisionFilter" data-id="${k}" aria-pressed="${decisionFilter === k}">${lbl}</button>`).join('')}</div>` : '';
  const bulkRight = items.length ? `<div class="page-bar-right record-bulk-bar">
    <label class="record-select-all"><input type="checkbox" id="recordsSelectAll" ${allSelected ? 'checked' : ''} aria-label="Tümünü seç"><span>Tümünü seç</span></label>
    ${sel.size ? btn('deleteSelectedRecords', 'Seçilileri sil (' + sel.size + ')', 'trash-2', 'mini danger', 'data-kind="' + bucket + '"') : ''}
    ${btn('deleteAllRecords', 'Tümünü sil', 'trash-2', 'mini subtle-danger', 'data-kind="' + bucket + '"')}
  </div>`: '';
  const bar = `<div class="page-bar"><div class="page-bar-left"><div class="page-search">${icon('search')}<input id="recordsSearch" type="search" placeholder="${isReport ? 'Raporlarda ara…' : 'Kararlarda ara…'}" value="${esc(recordsQuery)}" aria-label="Ara"></div>${filterSeg}<span class="page-pill">${items.length}${items.length !== all.length ? ' / ' + all.length : ''} ${isReport ? 'rapor' : 'karar'}</span></div>${bulkRight}</div>`;
  $('#main').innerHTML = bar + (!items.length ? '<div class="panel">' + empty(isReport ? (all.length ? 'Eşleşen rapor yok' : 'Henüz rapor yok') : (all.length ? 'Eşleşen karar yok' : 'Henüz karar yok'), isReport ? 'Tamamlanan görevlerin teslim raporları burada görünür.' : 'Liderin planları ve ajanların senden beklediği yanıtlar burada görünür.', isReport ? 'notebook-text' : 'git-pull-request-arrow') + '</div>' : '<div class="simple-list">' + items.map(r => {
    const pending = !isReport && (r.status === 'Yanıt bekleniyor' || r.status === 'Onay bekliyor');
    const checked = sel.has(r.id);
    const primaryAct = isReport
      ? btn('report', 'Raporu aç', 'arrow-up-right', 'mini', idAttr(r.id))
      : r.status === 'Yanıt bekleniyor' ? btn('answer', 'Yanıtla', 'reply', 'primary mini', idAttr(r.id)) : '<span class="badge' + (pending ? ' tint' : '') + '">' + esc(r.status) + '</span>';
    const delBtn = btn('deleteRecord', '', 'trash-2', 'icon-btn record-del-btn', `data-kind="${bucket}" ${idAttr(r.id)} title="${isReport ? 'Raporu sil' : 'Kararı sil'}" aria-label="${isReport ? 'Raporu sil' : 'Kararı sil'}"`);
    return `<article class="panel record${pending ? ' is-pending' : ''}${checked ? ' is-selected' : ''}" data-record-id="${esc(r.id)}"><div class="section-title"><div class="record-head-left"><label class="record-check" title="Toplu silme için seç"><input type="checkbox" class="record-checkbox" data-record-kind="${bucket}" value="${esc(r.id)}" ${checked ? 'checked' : ''} aria-label="${esc(r.title)} seç"></label><div><small class="mono">${stamp(r.time)} · ${esc(targetName(r.target || r.agent))}</small><h3>${esc(r.title)}</h3>${isReport ? verifyBadge(s.tasks.find(t => t.id === r.task)) : ''}</div></div><div class="record-actions">${primaryAct}${delBtn}</div></div><div class="bodytext">${esc(isReport ? r.text.slice(0, 320) : r.answer || r.detail || '')}</div>${isReport ? reportFiles(r) : ''}</article>`;
  }).join('') + '</div>');
  const el = $('#recordsSearch');
  if (el) { el.oninput = e => { recordsQuery = e.target.value; records() }; if (searchFocused) { el.focus(); el.setSelectionRange(caret, caret) } }
  const selAll = $('#recordsSelectAll');
  if (selAll) {
    selAll.indeterminate = someSelected;
    selAll.onchange = () => { if (selAll.checked) for (const id of visibleIds) sel.add(id); else for (const id of visibleIds) sel.delete(id); records() };
  }
  for (const cb of document.querySelectorAll('.record-checkbox')) {
    cb.onchange = () => { if (cb.checked) sel.add(cb.value); else sel.delete(cb.value); records() };
  }
}
let stopImageObserver;
let stopTurnRail;
let stopSideDock;
let stopFileDocSurface;
let docReaderOverlay;
function getDocReader() {
  if (!docReaderOverlay) {
    docReaderOverlay = createDocReaderOverlay({
      api,
      toast,
      errorMsg,
      onOpenInFiles: (rel) => { go('files'); void file(rel); },
      onFooterAction: (act, payload) => { void dispatch(act, { id: payload.id, kind: payload.kind }); }
    });
  }
  return docReaderOverlay;
}
let chatScrollCtrl;
let stopAvatarObserver;
function observeLivingAvatars(root) {
  stopAvatarObserver?.();
  stopAvatarObserver = null;
  if (!root || typeof IntersectionObserver !== 'function') return;
  const nodes = [...root.querySelectorAll('.living-avatar')];
  if (!nodes.length) return;
  const io = new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.classList.toggle('is-paused', !entry.isIntersecting);
  }, { root: root.id === 'chatLog' ? root : null, rootMargin: '80px 0px' });
  for (const el of nodes) io.observe(el);
  stopAvatarObserver = () => io.disconnect();
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.body?.classList.toggle('is-bg-hidden', document.hidden));
}
const selectedSessions = new Map();
const RESPONDER_KEY = 'katman-responders';
const responders = (() => { try { return new Map(JSON.parse(localStorage.getItem(RESPONDER_KEY) || '[]')) } catch { return new Map() } })();
function setResponder(key, id) { if (id) responders.set(key, id); else responders.delete(key); localStorage.setItem(RESPONDER_KEY, JSON.stringify([...responders].slice(-200))) }
const sessionId = () => chatId === NORMAL_TARGET ? (selectedNormalId || s.normalChats?.[0]?.id || '') : (selectedSessions.get(JSON.stringify([s.project, chatId])) || '');
const chatKey = () => JSON.stringify([s.project, chatId, sessionId()]);
let chatMode = CHAT_MODES.includes(localStorage.getItem('katman-chat-mode')) ? localStorage.getItem('katman-chat-mode') : 'individual';
const sessionUi = { query: '', filter: 'all', editing: '', confirming: '', newSub: '', selectMode: false, selected: new Set() };
const seenStore = () => 'katman-session-seen:' + s.project;
function seenSessions() { try { return JSON.parse(localStorage.getItem(seenStore())) || {} } catch { return {} } }
function setChatMode(next) { chatMode = next; localStorage.setItem('katman-chat-mode', next); sessionUi.editing = sessionUi.confirming = ''; if (next === 'individual' || next === 'team') sessionUi.newSub = next }
function currentDirectoryRows() {
  const current = chatId ? sessionKey(chatId, sessionId()) : '';
  const rows = sessionRows(s, 'all', { current });
  const valid = new Set(rows.map(r => r.key));
  for (const k of [...sessionUi.selected]) if (!valid.has(k)) sessionUi.selected.delete(k);
  return { current, rows, shown: visibleRows(rows, sessionUi) };
}
function directoryHtml() {
  const { current, rows } = currentDirectoryRows(), seen = seenSessions();
  const open = rows.find(r => r.key === current);
  if (open && open.updated > (seen[current] || 0)) { seen[current] = open.updated; localStorage.setItem(seenStore(), JSON.stringify(seen)) }
  return sessionDirectory(s, { mode: chatMode, rows, current, seen, ui: sessionUi });
}
function bindDirectory() {
  const dir = $('#chatDirectory'); if (!dir) return;
  dir.querySelector('#sessionSearch').oninput = e => { sessionUi.query = e.target.value; refreshDirectory() };
  const selAll = dir.querySelector('#sessionSelectAll');
  if (selAll) {
    const { shown } = currentDirectoryRows();
    const selCount = shown.filter(r => sessionUi.selected.has(r.key)).length;
    selAll.indeterminate = selCount > 0 && selCount < shown.length;
    selAll.onchange = () => { if (selAll.checked) shown.forEach(r => sessionUi.selected.add(r.key)); else shown.forEach(r => sessionUi.selected.delete(r.key)); refreshDirectory() };
  }
  dir.querySelectorAll('.session-bulk-cb').forEach(cb => {
    cb.onchange = () => { if (cb.checked) sessionUi.selected.add(cb.value); else sessionUi.selected.delete(cb.value); refreshDirectory() };
  });
  dir.querySelectorAll('[data-new-sub]').forEach(tab => {
    tab.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      const next = tab.dataset.newSub;
      sessionUi.newSub = next;
      dir.querySelectorAll('[data-new-sub]').forEach(t => { const on = t.dataset.newSub === next; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)) });
      dir.querySelectorAll('[data-sub-panel]').forEach(p => { p.hidden = p.dataset.subPanel !== next });
    };
  });
  dir.onsubmit = async e => {
    e.preventDefault(); const f = e.target.closest('.session-rename'); if (!f) return;
    try {
      const nextName = String(new FormData(f).get('name') || '').trim();
      if (f.dataset.target === NORMAL_TARGET) await api('normalChatConfigure', { id: f.dataset.session, title: nextName });
      else await api('session', { mode: 'rename', target: f.dataset.target, id: f.dataset.session, name: nextName });
      sessionUi.editing = ''; s = await api('state'); chat(true);
    } catch (err) { toast(errorMsg(err)) }
  };
  dir.onkeydown = e => { if (e.key === 'Escape' && (sessionUi.editing || sessionUi.confirming)) { sessionUi.editing = sessionUi.confirming = ''; refreshDirectory() } };
  const clearDropHints = () => dir.querySelectorAll('.is-drop-target').forEach(el => el.classList.remove('is-drop-target'));
  dir.ondragstart = e => {
    const rowEl = e.target.closest('.session-row[data-session-key]');
    if (!rowEl || e.target.closest('.session-rename, .session-actions, .session-confirm')) return;
    const key = rowEl.dataset.sessionKey;
    if (!key) return;
    draggedSessionKeys = sessionUi.selectMode && sessionUi.selected.has(key) && sessionUi.selected.size > 1
      ? [...sessionUi.selected]
      : [key];
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', JSON.stringify(draggedSessionKeys));
    } catch { }
    for (const k of draggedSessionKeys) {
      dir.querySelector(`.session-row[data-session-key="${CSS.escape(k)}"]`)?.classList.add('is-dragging');
    }
  };
  dir.ondragend = () => {
    draggedSessionKeys = [];
    dir.querySelectorAll('.is-dragging').forEach(el => el.classList.remove('is-dragging'));
    clearDropHints();
  };
  dir.ondragover = e => {
    if (!draggedSessionKeys.length) return;
    const zone = e.target.closest('.session-group[data-group-id], .session-ungrouped-zone[data-group-drop]');
    if (!zone) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (!zone.classList.contains('is-drop-target')) {
      clearDropHints();
      zone.classList.add('is-drop-target');
    }
  };
  dir.ondragleave = e => {
    if (!e.relatedTarget || !dir.contains(e.relatedTarget)) clearDropHints();
  };
  dir.ondrop = async e => {
    const zone = e.target.closest('.session-group[data-group-id], .session-ungrouped-zone[data-group-drop]');
    clearDropHints();
    dir.querySelectorAll('.is-dragging').forEach(el => el.classList.remove('is-dragging'));
    if (!zone) { draggedSessionKeys = []; return; }
    e.preventDefault();
    let keys = draggedSessionKeys.slice();
    draggedSessionKeys = [];
    if (!keys.length) {
      try {
        const parsed = JSON.parse(e.dataTransfer?.getData('text/plain') || '[]');
        if (Array.isArray(parsed)) keys = parsed;
      } catch { }
    }
    if (!keys.length) return;
    const groupId = zone.dataset.groupId || '';
    const map = s.sessionGroupMap || {};
    if (keys.every(k => (map[k] || '') === groupId)) return;
    try {
      const next = await api('sessionGroupAssign', { keys, groupId });
      apply(next);
      refreshDirectory();
      const grp = (s.sessionGroups || []).find(g => g.id === groupId);
      const who = keys.length === 1 ? 'Oturum' : `${keys.length} oturum`;
      toast(groupId && grp ? `${who} “${grp.name}” grubuna taşındı.` : `${who} gruptan çıkarıldı.`);
    } catch (err) { toast(errorMsg(err)) }
  };
  dir.querySelector('.session-rename input')?.select();
}
let draggedSessionKeys = [];
function openSessionGroupMoveModal(keys, label = '') {
  const uniqueKeys = [...new Set((keys || []).filter(Boolean))];
  if (!uniqueKeys.length) return;
  const groups = Array.isArray(s.sessionGroups) ? s.sessionGroups : [];
  const map = s.sessionGroupMap || {};
  const currentGroupId = uniqueKeys.length === 1 ? (map[uniqueKeys[0]] || '') : '';
  const opts = [
    `<option value=""${!currentGroupId ? ' selected' : ''}>Grupsuz (ana liste)</option>`,
    ...groups.map(g => `<option value="${esc(g.id)}"${currentGroupId === g.id ? ' selected' : ''}>${esc(g.name)}</option>`)
  ].join('');
  const heading = uniqueKeys.length === 1
    ? `“${esc(label || 'Oturum')}” için grup seç`
    : `${uniqueKeys.length} oturum için grup seç`;
  modal(
    'Oturumu gruba taşı',
    `<div class="fields">
      <p>${heading}</p>
      ${groups.length ? `<label class="field"><span>Mevcut grup</span><select name="groupId">${opts}</select></label>` : ''}
      <label class="field"><span>${groups.length ? 'Veya yeni grup oluştur' : 'Yeni grup adı'}</span><input name="newGroup" maxlength="60" placeholder="Örn. Tasarım, Backend, Hata ayıklama"${groups.length ? '' : ' autofocus'}></label>
    </div>`,
    btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('folder')}Kaydet</button>`,
    async f => {
      const newName = String(f.get('newGroup') || '').trim();
      const chosenId = String(f.get('groupId') || '').trim();
      if (newName) {
        const next = await api('sessionGroupCreate', { name: newName, keys: uniqueKeys });
        apply(next);
        if (sessionUi.selectMode) { sessionUi.selected.clear(); sessionUi.selectMode = false; }
        refreshDirectory();
        toast(`“${newName}” grubu oluşturuldu ve ${uniqueKeys.length === 1 ? 'oturum' : uniqueKeys.length + ' oturum'} taşındı.`);
        return;
      }
      if (!groups.length) throw Error('Yeni bir grup adı yaz.');
      const next = await api('sessionGroupAssign', { keys: uniqueKeys, groupId: chosenId });
      apply(next);
      if (sessionUi.selectMode) { sessionUi.selected.clear(); sessionUi.selectMode = false; }
      refreshDirectory();
      const grp = (s.sessionGroups || []).find(g => g.id === chosenId);
      const who = uniqueKeys.length === 1 ? 'Oturum' : `${uniqueKeys.length} oturum`;
      toast(chosenId && grp ? `${who} “${grp.name}” grubuna taşındı.` : `${who} gruptan çıkarıldı.`);
    },
    { glyph: 'folder' }
  );
}
function switchAfterSessionDelete(deletedKeys) {
  const curKey = chatId ? sessionKey(chatId, sessionId()) : '';
  if (!deletedKeys.has(curKey)) return;
  const remaining = visibleRows(sessionRows(s, 'all', { current: null }), { query: '', filter: 'all' });
  if (remaining.length) {
    const next = remaining[0];
    if (next.target === NORMAL_TARGET) {
      chatId = NORMAL_TARGET; selectedNormalId = next.id; setChatMode('normal');
    } else {
      chatId = next.target; selectedSessions.set(JSON.stringify([s.project, next.target]), next.id); setChatMode(modeOf(s, next.target));
    }
  } else {
    chatId = NORMAL_TARGET; selectedNormalId = ''; setChatMode('normal');
  }
  lastChat = ''; lastNormalStruct = '';
}
async function performSessionsDelete(rowsToDelete, { force = false } = {}) {
  const items = rowsToDelete.map(r => ({ target: r.target, id: r.id }));
  if (!items.length) return;
  const deletedKeys = new Set(items.map(it => sessionKey(it.target, it.id)));
  if (items.length === 1) {
    const it = items[0];
    if (it.target === NORMAL_TARGET) await api('normalChatDelete', { id: it.id, force });
    else await api('session', { mode: 'delete', target: it.target, id: it.id, force });
  } else {
    await api('deleteSessionsBulk', { items, force });
  }
  for (const it of items) {
    const dKey = JSON.stringify([s.project, it.target, it.id]);
    draft.delete(dKey);
    Object.assign(chatContext(s.project, dKey), contextFor());
    sessionUi.selected.delete(sessionKey(it.target, it.id));
  }
  sessionUi.confirming = '';
  if (!sessionUi.selected.size) sessionUi.selectMode = false;
  s = await api('state');
  switchAfterSessionDelete(deletedKeys);
  chat(true);
  toast(items.length === 1 ? (force ? 'Çalışma durduruldu ve oturum silindi.' : 'Oturum silindi.') : `${items.length} oturum silindi.`);
}
function openSessionDeleteModal(rowsToDelete, { all = false } = {}) {
  if (!rowsToDelete.length) return;
  const runningRows = rowsToDelete.filter(r => r.status === 'running');
  const hasRunning = runningRows.length > 0;
  const single = rowsToDelete.length === 1 ? rowsToDelete[0] : null;
  const title = hasRunning
    ? (single ? 'Çalışan oturumu sil' : 'Çalışan oturumları sil')
    : (all ? 'Tüm oturumları sil' : single ? 'Oturumu sil' : `Seçili ${rowsToDelete.length} oturumu sil`);
  const body = hasRunning
    ? (single
      ? `<div class="fields"><h3>${esc(single.name)}</h3><p>Bu oturumda şu an <b>bir ajan aktif olarak çalışıyor</b>. Ajanı durdurup oturumu kalıcı olarak silebilir ya da yalnızca çalışmayı durdurabilirsin.</p></div>`
      : `<div class="fields"><p>Seçili <b>${rowsToDelete.length}</b> oturumdan <b>${runningRows.length}</b> tanesinde şu an çalışan ajan var. Çalışan ajanlar durdurulup tüm seçili oturumlar silinecek.</p></div>`)
    : (single
      ? `<div class="fields"><h3>${esc(single.name)}</h3><p>Bu oturum ve mesaj geçmişi kaldırılacak.</p></div>`
      : `<div class="fields"><p>${all ? 'Listelenen tüm' : 'Seçili'} <b>${rowsToDelete.length}</b> oturum ve mesaj geçmişleri kaldırılacak.</p></div>`);
  const stopOnlyBtn = hasRunning && single ? `<button type="button" id="sessionStopOnlyBtn" class="mini">${icon('square')}Sadece ajanı durdur</button>` : '';
  const confirmLabel = hasRunning
    ? (single ? 'Ajanı durdur ve oturumu sil' : `Ajanları durdur ve sil (${rowsToDelete.length})`)
    : (all ? `Tümünü sil (${rowsToDelete.length})` : single ? 'Oturumu sil' : `Seçilileri sil (${rowsToDelete.length})`);
  modal(title, body, btn('close', 'Vazgeç', '', 'mini') + stopOnlyBtn + '<button type="submit" class="danger">' + icon('trash-2') + confirmLabel + '</button>', async () => {
    try { await performSessionsDelete(rowsToDelete, { force: hasRunning }) } catch (err) { toast(errorMsg(err)) }
  }, { glyph: 'trash-2' });
  const stopBtn = $('#sessionStopOnlyBtn');
  if (stopBtn && single) stopBtn.onclick = async () => {
    $('#modal').close();
    try {
      if (single.target === NORMAL_TARGET) {
        apply(await api('normalChatStop', { id: single.id }));
      } else {
        const runTask = s.tasks.find(t => t.target === single.target && (t.session || '') === single.id && s.running.includes(t.id));
        if (runTask) apply(await api('stop', { id: runTask.id }));
      }
      toast('Ajan durduruldu; oturum korundu.');
    } catch (err) { toast(errorMsg(err)) }
  };
}
let lastDirectoryHtml = '';
function refreshDirectory() {
  const old = $('#chatDirectory'); if (!old) return;
  const nextHtml = directoryHtml();
  if (nextHtml === lastDirectoryHtml && old.dataset.rendered === '1') return;
  lastDirectoryHtml = nextHtml;
  const search = document.activeElement?.id === 'sessionSearch', caret = search ? document.activeElement.selectionStart : 0, menu = old.querySelector('.session-new')?.open, scroll = old.querySelector('.session-list')?.scrollTop || 0;
  old.outerHTML = nextHtml;
  const dir = $('#chatDirectory'); if (!dir) return;
  dir.dataset.rendered = '1';
  if (menu) dir.querySelector('.session-new').open = true; dir.querySelector('.session-list').scrollTop = scroll;
  if (search) { const input = dir.querySelector('#sessionSearch'); input.focus(); input.setSelectionRange(caret, caret) }
  bindDirectory();
}
async function openSession(target, session) {
  if ($('#chatInput')) draft.set(chatKey(), $('#chatInput').value);
  if (target === NORMAL_TARGET) {
    chatId = NORMAL_TARGET; selectedNormalId = session || s.normalChats?.[0]?.id || ''; setChatMode('normal');
    lastChat = ''; lastNormalStruct = '';
    return page === 'chat' ? chat(true) : go('chat');
  }
  if (target !== chatId && s.teams.find(t => t.id === target)?.workspace) apply(await api('openTeamProject', { id: target }));
  chatId = target; selectedSessions.set(JSON.stringify([s.project, target]), session); setChatMode(modeOf(s, target));
  lastChat = ''; lastNormalStruct = '';
  return page === 'chat' ? chat(true) : go('chat');
}
let recordsTab = 'revisions';
function recordsModal(view, decisions, reports, tab) {
  if (tab) recordsTab = tab;
  modal('Konuşma kayıtları', recordsBody(view, decisions, reports, recordsTab), '', null, { glyph: 'notebook-text' });
  bindRecordTabs($('#modalBody'), key => { recordsTab = key });
}
let changesDockOpen = true;
const openChangeDocks = new Set();
let queueDockOpen = true;
let inspectorTab = 'status';
const inspectorMembers = new Map();
function openFileDiffPreviewModal(rel) {
  api('chatChangesReview', { file: rel }).then(res => {
    const linesHtml = String(res?.diffText || '').split('\n').map(line => {
      const cls = line.startsWith('@@') ? 'is-hunk' : line.startsWith('+') && !line.startsWith('+++') ? 'is-add' : line.startsWith('-') && !line.startsWith('---') ? 'is-del' : '';
      return `<span class="diff-line ${cls}">${esc(line)}</span>`;
    }).join('');
    const body = `<div class="fields"><small class="mono">${esc(res?.fullPath || rel)}${res?.isNew ? ' · Yeni dosya' : ''}</small><pre class="cd-diff-pre">${linesHtml}</pre></div>`;
    modal('Dosya değişikliği · ' + rel.split('/').at(-1), body,
      `<button type="button" id="cdModalOpenRead" class="mini">${icon('book-open')}Okuyucuda aç</button>` + `<button type="button" id="cdModalOpenEdit" class="mini">${icon('external-link')}Editörde aç</button>` + btn('close', 'Kapat', '', 'mini'),
      null, { glyph: 'file-diff' });
    const readBtn = $('#cdModalOpenRead');
    if (readBtn) readBtn.onclick = () => { $('#modal').close(); void getDocReader().openFile(rel) };
    const openBtn = $('#cdModalOpenEdit');
    if (openBtn) openBtn.onclick = async () => { $('#modal').close(); go('files'); await file(rel) };
  }).catch(err => toast(errorMsg(err)));
}
function bindCommonChatSpace(onViewChange) {
  $('.conversation-space')?.addEventListener('click', e => {
    const b = e.target.closest('[data-activity-view]');
    if (b) {
      const next = b.dataset.activityView;
      setActivityView(next);
      document.querySelectorAll('#chatLog .msg-trace-card[data-trace-id]').forEach(el => { el.open = next === 'detayli' });
      onViewChange();
      return;
    }
    const cdToggle = e.target.closest('[data-cd-toggle]');
    if (cdToggle) {
      const dock = cdToggle.closest('.changes-dock');
      const listEl = dock?.querySelector('.changes-dock-list');
      if (dock && listEl) {
        const dockId = dock.dataset.cdId || 'live';
        const nextOpen = !dock.classList.contains('is-open');
        if (dockId === 'live') changesDockOpen = nextOpen;
        else if (nextOpen) openChangeDocks.add(dockId);
        else openChangeDocks.delete(dockId);
        dock.classList.toggle('is-open', nextOpen);
        listEl.hidden = !nextOpen;
        const barToggle = dock.querySelector('.cd-bar-toggle');
        if (barToggle) {
          barToggle.setAttribute('aria-expanded', String(nextOpen));
          const ch = barToggle.querySelector('.cd-chev');
          if (ch) ch.innerHTML = icon(nextOpen ? 'chevron-down' : 'chevron-right');
        }
      }
      return;
    }
    const cdOpen = e.target.closest('[data-cd-open]');
    if (cdOpen) { openFileDiffPreviewModal(cdOpen.dataset.cdOpen); return }
    const cdRead = e.target.closest('[data-cd-read]');
    if (cdRead) { void getDocReader().openFile(cdRead.dataset.cdRead); return }
    const cdEdit = e.target.closest('[data-cd-edit]');
    if (cdEdit) { go('files'); void file(cdEdit.dataset.cdEdit); return }
    const copyBtn = e.target.closest('[data-copy-code]');
    if (copyBtn) {
      const code = copyBtn.closest('.code-card')?.querySelector('pre code')?.textContent || '';
      navigator.clipboard.writeText(code).then(() => {
        const lbl = copyBtn.querySelector('span');
        if (lbl) { const prev = lbl.textContent; lbl.textContent = 'Kopyalandı'; setTimeout(() => { if (lbl.isConnected) lbl.textContent = prev }, 1600) }
        toast('Kod panoya kopyalandı.');
      }).catch(() => { });
      return;
    }
    const bgToggle = e.target.closest('[data-bg-dock-toggle]');
    if (bgToggle) {
      bgDockOpen = !bgDockOpen;
      refreshBgDock();
      return;
    }
    const todoToggle = e.target.closest('[data-todo-dock-toggle]');
    if (todoToggle) {
      todoDockOpen = !todoDockOpen;
      refreshTodoDock();
      return;
    }
    const bgStopCode = e.target.closest('[data-bg-stop-code]');
    if (bgStopCode) {
      api('stopCodeBlock', { runId: bgStopCode.dataset.bgStopCode }).catch(err => toast(errorMsg(err)));
      return;
    }
    const runCloseBtn = e.target.closest('[data-code-run-close]');
    if (runCloseBtn) {
      runCloseBtn.closest('.code-run-panel')?.remove();
      return;
    }
    const runBtn = e.target.closest('[data-run-code]');
    if (runBtn) {
      const card = runBtn.closest('.code-card');
      const code = card?.querySelector('pre code')?.textContent?.trim() || '';
      if (!code) return;
      const existingId = runBtn.dataset.runningId || '';
      if (existingId) {
        api('stopCodeBlock', { runId: existingId }).catch(err => toast(errorMsg(err)));
        return;
      }
      const lang = runBtn.dataset.runLang || '';
      let panel = card.querySelector('.code-run-panel');
      if (!panel) {
        panel = document.createElement('div');
        panel.className = 'code-run-panel';
        card.appendChild(panel);
      }
      const startedAt = Date.now();
      panel.className = 'code-run-panel is-running';
      panel.innerHTML = `<div class="code-run-bar">
        <span class="code-run-state"><i class="code-run-dot"></i><b>Çalışıyor…</b><time class="code-run-time" data-since="${startedAt}">0 sn</time></span>
        <button type="button" class="code-run-close" data-code-run-close title="Çıktıyı kapat">${icon('x')}</button>
      </div><pre class="code-run-out"></pre>`;
      runBtn.classList.add('is-running');
      runBtn.innerHTML = `${icon('square')}<span>Durdur</span>`;
      api('runCodeBlock', { code, lang }).then(res => {
        const runId = res?.runId || '';
        if (!runId) return;
        runBtn.dataset.runningId = runId;
        const firstLine = code.split(/\r?\n/).map(x => x.trim()).find(Boolean) || 'Terminal komutu';
        activeCodeRuns.set(runId, { card, btn: runBtn, panel, outEl: panel.querySelector('.code-run-out'), startedAt: res.startedAt || startedAt, label: firstLine.slice(0, 90), command: code.slice(0, 260), buf: '' });
        refreshBgDock();
      }).catch(err => {
        runBtn.classList.remove('is-running');
        runBtn.innerHTML = `${icon('play')}<span>Çalıştır</span>`;
        panel.className = 'code-run-panel is-error';
        const st = panel.querySelector('.code-run-state b');
        if (st) st.textContent = 'Başlatılamadı';
        const out = panel.querySelector('.code-run-out');
        if (out) out.textContent = errorMsg(err);
      });
    }
  });
}
const activeCodeRuns = new Map();
let bgDockOpen = true;
let todoDockOpen = true;
function collectBgDockItems({ nc = null, running = false, activeTask = null } = {}) {
  const items = [];
  if (nc) {
    if (nc.bgWait) {
      items.push({ id: 'bgw-' + nc.id, kind: 'normal', chatId: nc.id, label: nc.bgWait.label || 'Arka plan işlemi', command: nc.bgWait.command || '', output: nc.bgWait.output || '', since: nc.bgWait.since || Date.now(), waiting: true });
    } else if (running && nc.activeBg && (nc.activeBg.status === 'running' || nc.activeBg.status === 'background')) {
      items.push({ id: nc.activeBg.id || ('bga-' + nc.id), kind: 'normal', chatId: nc.id, label: nc.activeBg.label || 'Komut çalışıyor', command: nc.activeBg.command || '', output: nc.activeBg.output || '', since: nc.activeBg.startedAt || Date.now(), waiting: false });
    }
  }
  if (activeTask && activeTask.activeBg && (activeTask.activeBg.status === 'running' || activeTask.activeBg.status === 'background')) {
    items.push({ id: activeTask.activeBg.id || ('bgt-' + activeTask.id), kind: 'task', taskId: activeTask.id, label: activeTask.activeBg.label || 'Komut çalışıyor', command: activeTask.activeBg.command || '', output: activeTask.activeBg.output || '', since: activeTask.activeBg.startedAt || Date.now(), waiting: false });
  }
  for (const [runId, rec] of activeCodeRuns.entries()) {
    items.push({ id: 'code-' + runId, kind: 'code', runId, label: rec.label || 'Komut çalışıyor', command: rec.command || '', output: rec.buf || '', since: rec.startedAt || Date.now(), waiting: false });
  }
  return items;
}
function refreshBgDock(override = null) {
  const host = $('#bgTasksDock');
  if (!host) return;
  let opts = override;
  if (!opts && s) {
    if (chatId === NORMAL_TARGET) {
      const nc = (s.normalChats || []).find(c => c.id === selectedNormalId) || s.normalChats?.[0] || null;
      const running = !!nc && (s.normalChatRunning || []).includes(nc.id);
      opts = { nc, running };
    } else {
      const session = sessionId();
      const activeTask = (s.tasks || []).find(t => (s.running || []).includes(t.id) && t.target === chatId && (t.session || '') === (session || '')) || null;
      opts = { activeTask };
    }
  }
  const to = openTraceIds(host);
  host.innerHTML = bgTasksDockHtml(collectBgDockItems(opts || {}), { open: bgDockOpen });
  restoreTraceIds(host, to);
}
function refreshTodoDock(override = null) {
  const host = $('#todoDock');
  if (!host) return;
  let todoState = null;
  if (override && 'nc' in override) {
    todoState = resolveNormalTodoDock(override.nc, collectSteps);
  } else if (override && 'view' in override) {
    todoState = resolveAgentTodoDock(override.view, override.target, override.session || '', collectSteps);
  } else if (s) {
    if (chatId === NORMAL_TARGET) {
      const nc = (s.normalChats || []).find(c => c.id === selectedNormalId) || s.normalChats?.[0] || null;
      todoState = resolveNormalTodoDock(nc, collectSteps);
    } else {
      const session = sessionId();
      const view = scope(s, chatId, session);
      todoState = resolveAgentTodoDock(view, chatId, session, collectSteps);
    }
  }
  host.innerHTML = todoDockHtml(todoState, { open: todoDockOpen });
}
window.katman?.onCodeRun?.(ev => {
  if (!ev?.runId) return;
  const rec = activeCodeRuns.get(ev.runId);
  if (!rec) return;
  if (ev.type === 'data') {
    rec.buf = (rec.buf + String(ev.chunk || '')).slice(-40000);
    if (rec.outEl?.isConnected) {
      rec.outEl.textContent = rec.buf;
      rec.outEl.scrollTop = rec.outEl.scrollHeight;
    }
    return;
  }
  if (ev.type === 'done') {
    activeCodeRuns.delete(ev.runId);
    refreshBgDock();
    const sec = Math.max(0, Math.round((Number(ev.durationMs) || 0) / 1000));
    const durStr = sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${String(sec % 60).padStart(2, '0')} sn`;
    if (rec.btn?.isConnected) {
      delete rec.btn.dataset.runningId;
      rec.btn.classList.remove('is-running');
      rec.btn.innerHTML = `${icon('play')}<span>Tekrar çalıştır</span>`;
    }
    if (rec.panel?.isConnected) {
      const ok = !ev.stopped && ev.exitCode === 0;
      rec.panel.className = 'code-run-panel ' + (ev.stopped ? 'is-stopped' : ok ? 'is-done' : 'is-error');
      const stateEl = rec.panel.querySelector('.code-run-state');
      if (stateEl) {
        stateEl.innerHTML = ev.stopped
          ? `${icon('square')}<b>Durduruldu · ${durStr}</b>`
          : ok
            ? `${icon('check-circle-2')}<b>Tamamlandı · ${durStr}</b>`
            : `${icon('triangle-alert')}<b>Hata (çıkış: ${ev.exitCode}) · ${durStr}</b>`;
      }
      if (ev.error && rec.outEl?.isConnected && !rec.buf.trim()) {
        rec.outEl.textContent = ev.error;
      } else if (ok && rec.outEl?.isConnected && !rec.buf.trim()) {
        rec.outEl.textContent = '(Çıktı üretmeden başarıyla tamamlandı.)';
      }
    }
    if (!ev.stopped) toast(ev.exitCode === 0 ? 'Komut başarıyla tamamlandı.' : `Komut hata koduyla bitti (${ev.exitCode}).`);
  }
});
const openTraceIds = root => root ? new Set([...root.querySelectorAll('details[data-trace-id][open]')].map(d => d.dataset.traceId)) : new Set();
const restoreTraceIds = (root, ids) => { if (!root || !ids?.size) return; for (const d of root.querySelectorAll('details[data-trace-id]')) if (ids.has(d.dataset.traceId)) d.open = true; };
let lastPrewarmKey = '';
function requestPrewarm(payload) {
  const k = JSON.stringify([s?.project || '', payload]);
  if (k === lastPrewarmKey) return;
  lastPrewarmKey = k;
  void api('prewarmSession', payload).catch(() => { if (lastPrewarmKey === k) lastPrewarmKey = ''; });
}
function renderNormalChat(force) {
  const list = s.normalChats || [];
  const nc = list.find(c => c.id === selectedNormalId) || list[0] || null;
  selectedNormalId = nc?.id || '';
  if (nc?.id && !(s.normalChatRunning || []).includes(nc.id)) {
    requestPrewarm({ mode: 'normal', id: nc.id });
  }
  const key = chatKey(), ctx = chatContext(s.project, key);
  const running = !!nc && (s.normalChatRunning || []).includes(nc.id);
  const doneMsgs = nc ? (nc.messages || []).filter(m => !m.running) : [];
  const liveMsg = nc ? (nc.messages || []).findLast(m => m.role === 'assistant' && m.running) : null;
  const structKey = JSON.stringify([nc?.id || '', nc?.title, nc?.engine, nc?.model, nc?.effort, nc?.fast, nc?.webMode, nc?.cliMode, nc?.instruction, nc?.disabled || [], nc?.worktree, running, s.sessionWarmth?.['normal:' + (nc?.id || '')]?.state || '', nc?.quotaWait?.until || 0, !!nc?.quotaWait?.checking, nc?.quotaWait?.tries || 0, nc?.bgWait?.since || 0, nc?.bgWait?.tries || 0, (nc?.messages || []).some(m => m.memoryPending), doneMsgs.at(-1)?.memoryResult?.status || '', doneMsgs.at(-1)?.memoryResult?.added || 0, doneMsgs.length, doneMsgs.at(-1)?.id, doneMsgs.at(-1)?.text?.length, doneMsgs.at(-1)?.error, doneMsgs.at(-1)?.edited?.length || 0, doneMsgs.at(-1)?.screenshots?.length || 0, (doneMsgs.at(-1)?.sessionChanges || []).map(c => `${c.name}:${c.add}:${c.del}`), (nc?.queue || []).map(q => [q.id, q.waitInfo?.holderRunId || '', (q.waitInfo?.files || []).join(',')]), list.length, Object.entries(s.engines || {}).map(([k, v]) => [k, v?.installed, v?.models?.length, v?.mcp?.length, v?.skills?.length, v?.plugins?.length])]);
  const memFootprintKey = Object.entries(s.engines || {}).map(([k, v]) => [k, (v?.footprint?.memoryFiles || []).reduce((a, f) => a + (f.bytes || 0), 0), v?.footprint?.skillsHeaderTokens || 0]);
  const liveKey = JSON.stringify([structKey, memFootprintKey, liveMsg?.steps?.length, liveMsg?.liveStatus?.text, liveMsg?.liveFocus?.text, liveMsg?.liveStream?.length || 0, liveMsg?.context?.updatedAt, nc?.lastContext?.updatedAt, nc?.compaction?.state, nc?.compaction?.count, nc?.compaction?.time, nc?.activeBg?.id, nc?.activeBg?.status, nc?.activeBg?.output?.length, (liveMsg?.todos?.items || []).map(t => [t.text, t.status]), (nc?.messages || []).length, liveMsg?.edited?.length || 0, liveMsg?.sessionChanges?.length || 0, s.liveDiff?.time]);
  if (!force && lastNormalStruct === structKey && $('#normalComposer') && $('#normalComposer').dataset.normalId === (nc?.id || '')) {
    if (lastChat !== liveKey) {
      lastChat = liveKey;
      const logEl = $('#chatLog');
      const shouldFollow = chatScrollCtrl ? chatScrollCtrl.isFollowing() : (!logEl || distanceFromBottom(logEl) < 120);
      const so = stepsOpen();
      if ($('#normalSteps')) { const to = openTraceIds($('#normalSteps')); patchStepsContainer($('#normalSteps'), normalStepsHtml(s, nc), { isTeam: false }); restoreTraceIds($('#normalSteps'), to); }
      if ($('#normalSummaryLive')) { const to = openTraceIds($('#normalSummaryLive')); patchSummaryLiveContainer($('#normalSummaryLive'), normalSummaryLiveHtml(s, nc), { isTeam: false }); restoreTraceIds($('#normalSummaryLive'), to); }
      restoreSteps(so);
      const nowTick = Date.now();
      if ($('#normalInspector') && (!running || nowTick - lastNormalInspAt >= 600)) {
        const nextInsp = normalInspectorHtml(s, nc);
        if (nextInsp !== lastNormalInspHtml) { $('#normalInspector').innerHTML = nextInsp; lastNormalInspHtml = nextInsp; }
        lastNormalInspAt = nowTick;
      }
      if (inspectorTab === 'context' && $('#ctxContextPanel')) updateContextPanePreservingScroll($('#ctxContextPanel'), contextInspectorHtml(s, { mode: 'normal', chat: nc }));
      const pctEl = $('#chatInspector .insp-tab-pct');
      if (pctEl && nc) pctEl.textContent = computeContextSnapshot(s, { mode: 'normal', chat: nc }).usedPct + '%';
      if ($('#chatChangesDock')) {
        const nextChg = changesDockHtml(s, { running, items: liveMsg ? collectSessionChanges([liveMsg], s.project) : [], open: changesDockOpen, scopeLabel: 'Aktif görev', id: 'live', compact: true });
        if (nextChg !== lastNormalChangesHtml) { $('#chatChangesDock').innerHTML = nextChg; lastNormalChangesHtml = nextChg; }
      }
      refreshTodoDock({ nc });
      refreshBgDock({ nc, running });
      if (shouldFollow) { if (chatScrollCtrl) chatScrollCtrl.follow(); else if (logEl) logEl.scrollTop = logEl.scrollHeight; }
      else chatScrollCtrl?.sync();
    }
    if (!running) refreshDirectory();
    return;
  }
  const old = $('#chatInput'); if (old && old.dataset.key === key) draft.set(key, old.value);
  const oldLog = $('#chatLog'), sameNormalSession = $('#normalComposer')?.dataset.normalId === (nc?.id || '');
  const normalFlow = sameNormalSession ? [$('#normalSummaryLive'), $('#normalSteps')] : [];
  const wasBottom = !oldLog || !sameNormalSession || (chatScrollCtrl ? chatScrollCtrl.isFollowing() : distanceFromBottom(oldLog) < 90), oldY = oldLog?.scrollTop || 0, focused = old && document.activeElement === old;
  chatScrollCtrl?.dispose(); chatScrollCtrl = null;
  lastNormalStruct = structKey; lastChat = liveKey; lastNormalInspHtml = ''; lastNormalChangesHtml = ''; lastNormalInspAt = 0;
  const so = stepsOpen();
  const bgDockHtml = bgTasksDockHtml(collectBgDockItems({ nc, running }), { open: bgDockOpen });
  const todoDockMarkup = todoDockHtml(resolveNormalTodoDock(nc, collectSteps), { open: todoDockOpen });
  $('#main').innerHTML = normalChatView(s, nc, draft.get(key), { ...ctx, changesOpen: changesDockOpen, openChangeDocks, queueOpen: queueDockOpen, inspectorTab, bgDockHtml, todoOpen: todoDockOpen, todoDockHtml: todoDockMarkup }, directoryHtml());
  restoreLiveFlow(normalFlow, [$('#normalSummaryLive'), $('#normalSteps')]);
  if ($('#chatInput')) $('#chatInput').dataset.key = key;
  restoreSteps(so);
  bindDirectory();
  applyPanels();
  document.body.classList.remove('dir-closed');
  document.body.classList.remove('dir-closed');
  if (($('.conversation-space')?.clientWidth || 0) > NARROW_CHAT) $('[data-action="chatPanel"]')?.setAttribute('aria-expanded', String(panelOpen('insp')));
  bindCommonChatSpace(() => chat(true));
  if (nc) {
    bindContext($('#chatContext'), ctx, e => toast(errorMsg(e)), $('#normalComposer'), { pasteTarget: $('#normalComposer') });
    const chatLogEl = $('#chatLog'), scrollBtn = $('#btnScrollBottom');
    if (chatLogEl) {
      const hasMsgs = Boolean((nc.messages || []).length);
      if (!hasMsgs) chatLogEl.scrollTop = 0;
      else if (!wasBottom) chatLogEl.scrollTop = oldY;
      chatScrollCtrl = bindAutoScroll(chatLogEl, { button: scrollBtn, initialFollowing: !hasMsgs || wasBottom });
      stopImageObserver?.(); stopImageObserver = hydrateMessageImages($('#main'));
      stopTurnRail?.(); stopTurnRail = bindTurnRail(chatLogEl, $('#turnRail'));
      stopSideDock?.(); stopSideDock = bindChatSideDock($('#chatSideDock'));
      tickQuota($('#main'));
    }
    if (focused && $('#chatInput')) $('#chatInput').focus();
    const form = $('#normalComposer');
    form.onchange = async e => {
      const el = e.target;
      try {
        if (el.dataset.normalSetting) {
          apply(await api('normalChatConfigure', { id: nc.id, [el.dataset.normalSetting]: el.value }));
          return;
        }
        if (el.name === 'normalCliMode') {
          el.closest('details')?.removeAttribute('open');
          apply(await api('normalChatConfigure', { id: nc.id, cliMode: el.value }));
        }
      } catch (err) { toast(errorMsg(err)) }
    };
    const modelPicker = $('#normalModelPicker'), modelSearch = $('#normalModelSearch');
    if (modelPicker) {
      modelPicker.addEventListener('toggle', () => { if (modelPicker.open && modelSearch) { modelSearch.value = ''; modelSearch.dispatchEvent(new Event('input')); modelSearch.focus() } });
      modelPicker.addEventListener('click', async e => {
        const b = e.target.closest('[data-normal-model]'); if (!b) return;
        modelPicker.open = false;
        try { apply(await api('normalChatConfigure', { id: nc.id, model: b.dataset.normalModel })) } catch (err) { toast(errorMsg(err)) }
      });
    }
    if (modelSearch) {
      modelSearch.oninput = () => {
        const q = modelSearch.value.trim().toLocaleLowerCase('tr');
        for (const b of modelPicker.querySelectorAll('[data-normal-model]')) b.hidden = !!q && !(b.dataset.modelSearch || '').toLocaleLowerCase('tr').includes(q);
      };
    }
    const submitNormal = async (now = false) => {
      const text = $('#chatInput').value.trim(); if (!text && !ctx.files.length) return;
      const fromCouncil = Boolean(ctx.councilId);
      try {
        if (fromCouncil) {
          await sendCouncilChatDraft(ctx, text, { kind: 'normal', sessionId: nc.id });
        } else {
          await api(now ? 'normalChatSendNow' : 'normalChatSend', { id: nc.id, text, files: ctx.files, folders: ctx.folders, plan: !!ctx.plan });
        }
        Object.assign(ctx, contextFor()); draft.delete(key);
        if ($('#chatInput')) $('#chatInput').value = '';
        s = await api('state'); chat(true);
        if (now && !fromCouncil) toast('Mevcut işlem durduruldu, mesajın şimdi gönderiliyor.');
      } catch (err) { toast(errorMsg(err)) }
    };
    form.onsubmit = async e => { e.preventDefault(); await submitNormal(false) };
    const steerBtn = $('#normalSteerBtn');
    if (steerBtn) steerBtn.onclick = () => {
      const txt = $('#chatInput')?.value?.trim() || '';
      if (!txt) return toast('Yönlendirme için mesaj yaz.');
      steerBtn.disabled = true;
      void api('normalChatSteer', { id: nc.id, text: txt }).then(r => {
        if (r?.state) apply(r.state);
        if (chatKey() === key && $('#chatInput')?.value.trim() === txt) { draft.delete(key); $('#chatInput').value = ''; }
        toast(r?.live ? 'Yönlendirme çalışan tura canlı iletildi.' : r?.queued ? 'Yönlendirme öncelikli sıraya alındı.' : 'Mesaj gönderildi.');
      }).catch(err => toast(errorMsg(err))).finally(() => { steerBtn.disabled = false; });
    };
    const sendNowBtn = $('#normalSendNowBtn');
    if (sendNowBtn) sendNowBtn.onclick = () => void submitNormal(true);
    $('#chatInput').addEventListener('keydown', e => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); form.requestSubmit() }
    });
  }
  browserCtrl.mountIntoChat();
}
function chat(force) {
  pollLiveQuotas(false);
  if (chatId === NORMAL_TARGET) return renderNormalChat(force);
  const session = sessionId(), key = chatKey(), view = scope(s, chatId, session), ctx = chatContext(s.project, key);
  const expanded = new Set([...document.querySelectorAll('#ctxRoster [data-activity][open]')].map(el => el.dataset.activity));
  const msgs = view.messages;
  const team = s.teams.find(t => t.id === chatId), individual = getAgent(chatId);
  if ((team || individual) && !busyRun(view, chatId)) {
    requestPrewarm({ mode: team ? 'team' : 'agent', target: chatId, session });
  }
  const warmOwnerId = team ? team.lead : chatId;
  const warmStateStr = s.sessionWarmth?.['agent:' + chatId + ':' + (session || '') + ':' + warmOwnerId]?.state || '';
  const lockedSolo = team ? soloMembers.get(key) || '' : '';
  const consultOn = team ? Boolean(soloConsultMap.get(key)) : false;
  const memFootprintKey = Object.entries(s.engines || {}).map(([ek, v]) => [ek, (v?.footprint?.memoryFiles || []).reduce((a, f) => a + (f.bytes || 0), 0), v?.footprint?.skillsHeaderTokens || 0]);
  const k = JSON.stringify([chatId, session, warmStateStr, lockedSolo, consultOn, memFootprintKey, s.sessions, view.feed.at(-1)?.id, view.reports.some(r => r.memoryPending), view.reports.at(-1)?.memoryResult?.status || '', view.reports.at(-1)?.memoryResult?.added || 0, msgs.length, s.running, s.busy, s.decisions.map(d => d.status), s.reports.length, view.tasks.filter(t => t.target === chatId && (t.session || '') === (session || '') && !(view.running || []).includes(t.id)).slice(-3).map(t => [t.id, t.edited?.length || 0, t.screenshots?.length || 0, (t.sessionChanges || []).map(c => `${c.name}:${c.add}:${c.del}`)]), s.tasks.filter(t => t.quotaWait || t.queued).map(t => [t.id, t.quotaWait?.until, !!t.quotaWait?.checking, t.quotaWait?.tries, t.queued, t.waitInfo?.holderRunId || '', (t.waitInfo?.files || []).join(','), t.status]), s.agents.map(a => [a.name, a.model, a.engine, a.effort, a.enabled, a.disabled || [], a.look, a.color, a.gender, a.details]), s.teams]);
  const activeTask = view.tasks.find(t => (view.running || []).includes(t.id) && t.target === chatId && (t.session || '') === (session || '')) || null;
  const activeTaskItems = activeTask ? collectSessionChanges([activeTask], view.project) : [];
  const isChatRunning = Boolean(busyRun(view, chatId) || Object.keys(view.busy || {}).length);
  const inspMember = team ? inspectorMembers.get(key) || '' : '';
  if (!force && lastChat === k && $('#chatInput')) { const logEl = $('#chatLog'), atBottom = chatScrollCtrl ? chatScrollCtrl.isFollowing() : (!logEl || distanceFromBottom(logEl) < 120); const opened = $('#ctxTrace details')?.open; $('#ctxTrace').innerHTML = trace(view, chatId); if (opened === false && $('#ctxTrace details')) $('#ctxTrace details').open = false; $('#ctxRoster').innerHTML = roster(view, chatId, expanded); if ($('#ctxDiff')) $('#ctxDiff').innerHTML = liveDiff(view, Object.keys(view.busy || {}).length, activeTaskItems); if (inspectorTab === 'context' && $('#ctxContextPanel')) updateContextPanePreservingScroll($('#ctxContextPanel'), contextInspectorHtml(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: inspMember })); const pctEl = $('#chatInspector .insp-tab-pct'); if (pctEl) pctEl.textContent = computeContextSnapshot(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: inspMember }).usedPct + '%'; if ($('#chatChangesDock')) $('#chatChangesDock').innerHTML = changesDockHtml(view, { running: isChatRunning, items: activeTaskItems, open: changesDockOpen, scopeLabel: 'Aktif görev', id: 'live', compact: true }); const stripEl = $('#composerLiveStrip'); if (stripEl) { const nextStrip = composerLiveStripHtml(view, chatId, session); if (stripEl.innerHTML !== nextStrip) { stripEl.innerHTML = nextStrip; stripEl.classList.toggle('is-active', Boolean(nextStrip)); } } refreshTodoDock({ view, target: chatId, session }); refreshBgDock({ activeTask }); if ($('#chatSummaryLive')) { const so = openTraceIds($('#chatSummaryLive')); patchSummaryLiveContainer($('#chatSummaryLive'), summaryLiveHtml(view, chatId, session), { isTeam: Boolean(team) }); restoreTraceIds($('#chatSummaryLive'), so); } if ($('#chatSteps')) { const so = stepsOpen(); const to = openTraceIds($('#chatSteps')); patchStepsContainer($('#chatSteps'), liveTimelineHtml(view, chatId, session, { formatText: formatRichReport }), { isTeam: Boolean(team) }); restoreSteps(so); restoreTraceIds($('#chatSteps'), to); } if (team) applyMemberFilter($('#chatLog'), $('.member-filter-chip.active')?.dataset.memberFilter || ''); if ($('#chatQueue')) { $('#chatQueue').innerHTML = queueList(view, chatId, session, { open: queueDockOpen }); hydrateMessageImages($('#chatQueue')) } const sendWrap = $('.send-btn-group') || $('.conversation-send'); if (sendWrap) sendWrap.outerHTML = sendButton(!!busyRun(view, chatId), chatId); if (atBottom) { if (chatScrollCtrl) chatScrollCtrl.follow(); else if (logEl) logEl.scrollTop = logEl.scrollHeight; } else chatScrollCtrl?.sync(); refreshDirectory(); return; }
  const old = $('#chatInput'); if (old && old.dataset.key === key) draft.set(key, old.value);
  const oldLog = $('#chatLog'), sameAgentSession = old?.dataset.key === key;
  const wasBottom = !oldLog || !sameAgentSession || (chatScrollCtrl ? chatScrollCtrl.isFollowing() : distanceFromBottom(oldLog) < 90), oldY = oldLog?.scrollTop || 0, focused = old && document.activeElement === old;
  chatScrollCtrl?.dispose(); chatScrollCtrl = null;
  lastChat = k; lastNormalStruct = ''; const so = stepsOpen();
  const agentFlow = sameAgentSession ? [$('#chatSummaryLive'), $('#chatSteps')] : [];
  const bgDockHtml = bgTasksDockHtml(collectBgDockItems({ activeTask }), { open: bgDockOpen });
  const todoDockMarkup = todoDockHtml(resolveAgentTodoDock(view, chatId, session, collectSteps), { open: todoDockOpen });
  $('#main').innerHTML = chatView(view, chatId, draft.get(key), msgs, session, { ...ctx, changesOpen: changesDockOpen, openChangeDocks, queueOpen: queueDockOpen, bgDockHtml, todoOpen: todoDockOpen, todoDockHtml: todoDockMarkup, inspectorTab, inspectorMember: inspMember, responder: individual ? responders.get(key) : '', memberFilter: team ? memberFilters.get(key) || '' : '', soloMember: lockedSolo, soloConsult: consultOn }, directoryHtml()); $('#chatInput').dataset.key = key; restoreSteps(so); bindDirectory();
  $('#ctxRoster').innerHTML = roster(view, chatId, expanded); applyPanels();
  restoreLiveFlow(agentFlow, [$('#chatSummaryLive'), $('#chatSteps')], Boolean(team));
  document.body.classList.remove('dir-closed'); document.body.classList.remove('dir-closed');
  if (($('.conversation-space')?.clientWidth || 0) > NARROW_CHAT) $('[data-action="chatPanel"]')?.setAttribute('aria-expanded', String(panelOpen('insp')));
  bindCommonChatSpace(() => chat(true));
  applyMemberFilter($('#chatLog'), team ? $('.member-filter-chip.active')?.dataset.memberFilter || '' : '');
  $('.member-filter')?.addEventListener('click', e => { const b = e.target.closest('[data-member-filter]'); if (!b) return; const id = b.dataset.memberFilter; if (id) memberFilters.set(key, id); else memberFilters.delete(key); document.querySelectorAll('.member-filter-chip').forEach(c => { const on = c === b; c.classList.toggle('active', on); c.setAttribute('aria-pressed', String(on)) }); applyMemberFilter($('#chatLog'), id) });
  bindContext($('#chatContext'), ctx, e => toast(errorMsg(e)), $('#composer'), { pasteTarget: $('#composer') });
  const chatLogEl = $('#chatLog'), scrollBtn = $('#btnScrollBottom');
  if (chatLogEl) {
    if (!msgs.length) chatLogEl.scrollTop = 0;
    else if (!wasBottom) chatLogEl.scrollTop = oldY;
    chatScrollCtrl = bindAutoScroll(chatLogEl, { button: scrollBtn, initialFollowing: !msgs.length || wasBottom });
  }
  if (focused) $('#chatInput').focus();
  stopImageObserver?.(); stopImageObserver = hydrateMessageImages($('#main'));
  stopTurnRail?.(); stopTurnRail = bindTurnRail($('#chatLog'), $('#turnRail'));
  stopSideDock?.(); stopSideDock = bindChatSideDock($('#chatSideDock'));
  observeLivingAvatars($('#chatLog'));
  tickQuota($('#main'));
  $('#composer').onchange = e => {
    const input = e.target;
    if (input.name === 'approval') { ctx.approval = input.value; const details = input.closest('details'); details.querySelector('summary').lastChild.textContent = ' ' + input.nextElementSibling.querySelector('strong').textContent; details.open = false }
    if (input.name === 'autoHandoff') { ctx.autoHandoff = input.checked; $('#chatInput').placeholder = input.checked ? 'Ekibe yaz · Lider yönlendirir · @ ile tek üye seç · / komutlar' : 'Takım liderine yaz · @ ile tek üye seç · / komutlar' }
    if (input.name === 'autoApprove') ctx.autoApprove = input.checked;
    if (input.name === 'depth') ctx.depth = input.value || 'dengeli';
    if (input.name === 'soloConsult') soloConsultMap.set(key, input.checked);
  };
  const submitAgentTask = async (now = false) => {
    let text = $('#chatInput').value.trim(); if (!text) return; const target = chatId; const command = parseCommand(text); let planOnce = false;
    if (command) {
      const clear = () => { draft.delete(key); $('#chatInput').value = '' };
      if (!command.name) return toast('Bilinmeyen komut: /' + command.raw + ' · /yardim ile listele');
      if (command.name === 'yardim') { clear(); return toast(helpText()) }
      if (command.name === 'rapor') { clear(); return dispatch('chatRecords', {}) }
      if (command.name === 'durdur') { clear(); const stop = document.querySelector('.chat-header [data-action=stop]'); return stop ? dispatch('stop', { id: stop.dataset.id }) : toast('Bu oturumda çalışan görev yok.') }
      if (command.name === 'yeni') { clear(); try { const next = await api('session', { mode: 'new', target, name: command.arg.slice(0, 80) }); s = await api('state'); return openSession(target, next) } catch (err) { return toast(errorMsg(err)) } }
      if (command.name === 'plan') { if (!command.arg) return toast('Kullanım: /plan <mesaj>'); text = command.arg; planOnce = true }
    }
    try {
      const responder = individual ? responders.get(key) : '';
      const activeTeamMembers = team ? s.agents.filter(a => team.members.includes(a.id) && a.enabled && !team.paused?.includes(a.id)) : [];
      const typedMention = team ? mentionTarget(text, activeTeamMembers) : '';
      const locked = team ? soloMembers.get(key) || '' : '';
      const mention = typedMention || (activeTeamMembers.some(a => a.id === locked) ? locked : '');
      const soloConsult = Boolean(mention && soloConsultMap.get(key));
      const fromCouncil = Boolean(ctx.councilId);
      if (fromCouncil) {
        await sendCouncilChatDraft(ctx, text, { kind: team ? 'team' : 'agent', targetId: target, sessionId: session });
      } else await api('task', { description: text, target, session, ...ctx, ...(planOnce ? { plan: true } : {}), ...(responder && responder !== target ? { responder } : {}), ...(mention ? { mention, soloConsult } : {}), run: true, ...(now ? { sendNow: true } : {}) });
      Object.assign(ctx, contextFor()); draft.delete(key);
      if (chatKey() === key && $('#chatInput')) { $('#chatInput').value = ''; chat(true) }
      if (now && !fromCouncil) toast('Mevcut işlem durduruldu, mesajın şimdi gönderiliyor.');
    } catch (err) { toast(errorMsg(err)) }
  };
  $('#composer').onsubmit = async e => { e.preventDefault(); await submitAgentTask(false) };
  const steerTask = $('#chatSteerBtn');
  if (steerTask) steerTask.onclick = async () => {
    const input = $('#chatInput');
    const text = input?.value.trim();
    if (!text) return toast('Yönlendirme için mesaj yaz.');
    steerTask.disabled = true;
    try {
      const result = await api('taskSteer', { task: steerTask.dataset.task, text });
      if (result?.live || result?.liveCount) {
        if (chatKey() === key && $('#chatInput')?.value.trim() === text) { draft.delete(key); $('#chatInput').value = ''; }
        toast('Yönlendirme çalışan tura iletildi.');
      } else {
        toast('Canlı yönlendirme bu turda kullanılamıyor.');
      }
    } catch (err) { toast(errorMsg(err)); } finally { steerTask.disabled = false; }
  };
  $('#composer').addEventListener('click', e => {
    const b = e.target.closest('#chatSendNowBtn');
    if (b && !b.disabled) { e.preventDefault(); void submitAgentTask(true) }
  });
  const picker = $('.chat-recipient'), search = $('#recipientSearch');
  if (picker && search) {
    search.oninput = () => { for (const b of picker.querySelectorAll('[data-recipient]')) b.hidden = !b.dataset.recipient.toLocaleLowerCase('tr').includes(search.value.toLocaleLowerCase('tr')) };
    picker.addEventListener('toggle', () => { if (picker.open) search.focus() });
    picker.onkeydown = e => {
      if (e.key === 'Escape') { picker.open = false; $('#chatInput').focus(); return }
      const visible = [...picker.querySelectorAll('[data-recipient]:not([hidden])')];
      const index = visible.indexOf(document.activeElement);
      if (e.key === 'Enter' && e.target === search && visible.length) { e.preventDefault(); visible[0].click() }
      if (['ArrowUp', 'ArrowDown'].includes(e.key) && visible.length) { e.preventDefault(); visible[Math.max(0, Math.min(visible.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))].focus() }
    };
  }
  if (team) bindMentions($('#chatInput'), $('#mentionPop'));
  bindCommands($('#chatInput'), $('#commandPop'));
  $('#chatInput').addEventListener('keydown', e => { if (!team && picker && e.key === '@' && !e.target.value.trim()) { e.preventDefault(); picker.open = true } });
  $('#chatInput').addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); $('#composer').requestSubmit() }
  });
  browserCtrl.mountIntoChat();
}
const fileState = { rel: '', text: '', draft: '', image: '', editing: false, wrap: false, readerMode: true, selectedDir: '', cursor: { line: 1, col: 1 }, stats: null, statsProject: '' };
function fmtInt(n) { return Number(n || 0).toLocaleString('tr-TR') }
function fmtCompactInt(n) { const v = Number(n || 0); return v >= 10000 ? (v / 1000).toFixed(1).replace('.', ',') + 'B' : fmtInt(v) }
function fmtBytes(b) {
  const v = Number(b || 0);
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1).replace('.', ',') + ' KB';
  if (v < 1024 * 1024 * 1024) return (v / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB';
  return (v / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',') + ' GB';
}
function renderProjectStatsUi() {
  const st = fileState.stats && fileState.statsProject === s.project ? fileState.stats : null;
  const pill = $('#vscStatsPill'), foot = $('#vscTreeFoot');
  if (pill) {
    if (!st) {
      pill.innerHTML = `${icon('bar-chart-3')}<span>Hesaplanıyor…</span>`;
    } else {
      const topLang = st.languages?.[0];
      const langDot = topLang ? `<i class="vsc-lang-dot" style="background:${esc(topLang.color)}"></i>` : '';
      pill.innerHTML = `${icon('bar-chart-3')}<span><b>${fmtInt(st.folders)}</b> klasör</span><i class="vsc-st-sep">·</i><span><b>${fmtInt(st.files)}</b> dosya</span><i class="vsc-st-sep">·</i><span class="vsc-st-lines"><b>${fmtInt(st.lines)}</b> satır</span><i class="vsc-st-sep">·</i><span class="vsc-st-size">${fmtBytes(st.bytes)}</span>${langDot}`;
      pill.title = `Proje özeti · ${fmtInt(st.folders)} klasör, ${fmtInt(st.files)} dosya (${fmtInt(st.codeFiles)} kod), ${fmtInt(st.lines)} toplam / ${fmtInt(st.codeLines)} net kod satırı, ${fmtBytes(st.bytes)} · Detaylı dil dağılımı için tıkla`;
    }
  }
  if (foot) {
    if (!st) {
      foot.innerHTML = `<span class="vsc-tf-loading">Proje ölçülüyor…</span>`;
    } else {
      foot.innerHTML = `<span class="vsc-tf-metrics"><span>${icon('folder')}${fmtInt(st.folders)}</span><span>${icon('file-code-2')}${fmtInt(st.files)}</span><span class="is-lines">${icon('code-2')}${fmtCompactInt(st.lines)} satır</span></span><span class="vsc-tf-more" title="Dil dağılımı ve büyük dosyalar">${icon('pie-chart')}</span>`;
    }
  }
}
async function loadProjectStats({ force = false } = {}) {
  if (!force && fileState.stats && fileState.statsProject === s.project) { renderProjectStatsUi(); return fileState.stats }
  const proj = s.project;
  try {
    const st = await api('projectStats', {});
    if (proj !== s.project) return null;
    fileState.stats = st;
    fileState.statsProject = proj;
    renderProjectStatsUi();
    return st;
  } catch {
    return null;
  }
}
async function openProjectStatsModal(initialSubDir = '') {
  let activeSub = initialSubDir;
  const renderBody = st => {
    if (!st) return '<div class="fields"><p>İstatistikler hesaplanıyor…</p></div>';
    const langBar = st.languages.length
      ? `<div class="vsc-lang-bar">${st.languages.slice(0, 8).map(l => `<span style="width:${Math.max(1.2, l.pct)}%;background:${esc(l.color)}" title="${esc(l.label)} · %${l.pct} (${fmtInt(l.lines)} satır)"></span>`).join('')}</div>`
      : '';
    const langRows = st.languages.length
      ? `<div class="vsc-lang-list">${st.languages.slice(0, 10).map(l => `<div class="vsc-lang-row">
          <span class="vsc-lang-name"><i class="vsc-lang-dot" style="background:${esc(l.color)}"></i><b>${esc(l.label)}</b><small>${fmtInt(l.files)} dosya</small></span>
          <span class="vsc-lang-nums mono"><b>${fmtInt(l.lines)}</b> satır <small>(%${l.pct})</small></span>
        </div>`).join('')}</div>`
      : '<p class="vsc-stats-empty">Bu kapsamda metin/kod dosyası bulunamadı.</p>';
    const bigRows = st.largestFiles.length
      ? `<div class="vsc-big-list">${st.largestFiles.map(f => `<button type="button" class="vsc-big-row" data-stats-open="${esc(f.rel)}">
          <span class="vsc-big-left"><i class="vsc-lang-dot" style="background:${esc(f.color)}"></i><span class="mono clip" title="${esc(f.rel)}">${esc(f.rel)}</span></span>
          <span class="vsc-big-right mono"><b>${fmtInt(f.lines)}</b> satır · ${fmtBytes(f.bytes)}</span>
        </button>`).join('')}</div>`
      : '';
    const scopeTabs = fileState.selectedDir
      ? `<div class="vsc-stats-scope"><button type="button" class="mini${!activeSub ? ' primary' : ''}" data-stats-scope="">Tüm proje</button><button type="button" class="mini${activeSub ? ' primary' : ''}" data-stats-scope="${esc(fileState.selectedDir)}">${icon('folder')}Seçili klasör: ${esc(fileState.selectedDir)}</button></div>`
      : '';
    const skipped = st.skippedDirs?.length
      ? `<small class="vsc-stats-foot mono">Hariç tutulanlar: ${esc(st.skippedDirs.join(', '))} · ${st.durationMs} ms</small>`
      : `<small class="vsc-stats-foot mono">Analiz süresi: ${st.durationMs} ms</small>`;
    return `<div class="fields vsc-stats-modal">
      ${scopeTabs}
      <div class="vsc-kpi-grid">
        <div class="vsc-kpi"><span>Klasör</span><strong>${fmtInt(st.folders)}</strong></div>
        <div class="vsc-kpi"><span>Dosya</span><strong>${fmtInt(st.files)}</strong><small>${fmtInt(st.codeFiles)} kod · ${fmtInt(st.assetFiles)} medya</small></div>
        <div class="vsc-kpi is-accent"><span>Toplam satır</span><strong>${fmtInt(st.lines)}</strong><small>${fmtInt(st.blankLines)} boş · ${fmtInt(st.commentLines)} yorum</small></div>
        <div class="vsc-kpi"><span>Net kod satırı</span><strong>${fmtInt(st.codeLines)}</strong><small>boş &amp; yorum hariç</small></div>
        <div class="vsc-kpi"><span>Toplam boyut</span><strong>${fmtBytes(st.bytes)}</strong><small>${st.truncated ? 'sınırlandı' : 'tam tarama'}</small></div>
      </div>
      <div class="vsc-stats-sec"><h4>Dil dağılımı</h4>${langBar}${langRows}</div>
      ${bigRows ? `<div class="vsc-stats-sec"><h4>En yoğun kod dosyaları <small>(açmak için tıkla)</small></h4>${bigRows}</div>` : ''}
      ${skipped}
    </div>`;
  };
  const bindEvents = () => {
    const body = $('#modalBody');
    if (!body) return;
    body.querySelectorAll('[data-stats-scope]').forEach(b => b.onclick = async () => {
      activeSub = b.dataset.statsScope || '';
      const next = await api('projectStats', { subDir: activeSub }).catch(() => null);
      if (next && body.isConnected) { body.innerHTML = renderBody(next); bindEvents() }
    });
    body.querySelectorAll('[data-stats-open]').forEach(b => b.onclick = async () => {
      const rel = b.dataset.statsOpen;
      $('#modal').close();
      await file(rel);
    });
  };
  const current = activeSub ? await api('projectStats', { subDir: activeSub }).catch(() => null) : await loadProjectStats();
  modal('Proje kod istatistikleri', renderBody(current), `<button type="button" id="vscStatsRefresh" class="mini">${icon('refresh-cw')}Yeniden hesapla</button>` + btn('close', 'Kapat', '', 'mini'), null, { glyph: 'bar-chart-3', kind: 'project-stats' });
  bindEvents();
  const refBtn = $('#vscStatsRefresh');
  if (refBtn) refBtn.onclick = async () => {
    refBtn.disabled = true;
    const next = activeSub ? await api('projectStats', { subDir: activeSub }).catch(() => null) : await loadProjectStats({ force: true });
    if ($('#modalBody') && next) { $('#modalBody').innerHTML = renderBody(next); bindEvents() }
    if (refBtn.isConnected) refBtn.disabled = false;
  };
}
function openNewFileModal(targetDir = '') {
  const dirLabel = targetDir || 'Proje kökü';
  const body = `<div class="fields">
    <small class="mono">Hedef klasör: ${esc(dirLabel)}</small>
    <label class="field"><span>Dosya adı <small>(örn. index.html, components/Card.tsx, app.py)</small></span><input id="newFileName" name="name" required maxlength="255" autofocus placeholder="index.html"></label>
    <div class="vsc-smart-hint" id="newFileSmartHint">${icon('sparkles')}<span>Uzantı yazdığında akıllı dosya formatı otomatik algılanır</span></div>
    <label class="checkrow"><input type="checkbox" name="useTemplate" checked><span>Uzantıya uygun akıllı başlangıç şablonu oluştur</span></label>
  </div>`;
  modal('Yeni dosya oluştur', body, '<button type="submit" class="primary">' + icon('file-plus') + 'Oluştur ve aç</button>', async f => {
    const name = String(f.get('name') || '').trim();
    const content = f.has('useTemplate') ? smartTemplateFor(name) : '';
    const res = await api('fileCreate', { project: s.project, dir: targetDir, name, content });
    await loadTree('', { keepOpen: true });
    void loadProjectStats({ force: true });
    await file(res.rel, { startEditing: true });
    toast('Dosya oluşturuldu: ' + res.rel);
  }, { glyph: 'file-plus' });
  const inp = $('#newFileName'), hint = $('#newFileSmartHint');
  if (inp && hint) {
    const sync = () => {
      const val = inp.value.trim();
      if (!val) { hint.innerHTML = `${icon('sparkles')}<span>Uzantı yazdığında akıllı dosya formatı otomatik algılanır</span>`; return }
      const lang = detectLanguage(val), hasTpl = Boolean(smartTemplateFor(val));
      hint.innerHTML = `${fileBadgeHtml(val)}<span><b>${esc(lang.label)}</b> · ${hasTpl ? 'Akıllı başlangıç şablonu hazır' : 'Boş dosya olarak oluşturulacak'}</span>`;
    };
    inp.oninput = sync;
  }
}
function openNewFolderModal(targetDir = '') {
  const dirLabel = targetDir || 'Proje kökü';
  modal('Yeni klasör oluştur', `<div class="fields"><small class="mono">Hedef klasör: ${esc(dirLabel)}</small><label class="field"><span>Klasör adı <small>(örn. components veya src/utils)</small></span><input name="name" required maxlength="255" autofocus placeholder="yeni-klasor"></label></div>`, '<button type="submit" class="primary">' + icon('folder-plus') + 'Oluştur</button>', async f => {
    const res = await api('folderCreate', { project: s.project, dir: targetDir, name: String(f.get('name') || '').trim() });
    fileState.selectedDir = res.rel;
    await loadTree('', { keepOpen: true });
    void loadProjectStats({ force: true });
    toast('Klasör oluşturuldu: ' + res.rel);
  }, { glyph: 'folder-plus' });
}
function renderEditorArea() {
  const head = $('#fileHead'), host = $('#fileContent');
  if (!head || !host) return;
  if (!fileState.rel) {
    head.innerHTML = '<b id="fileName" class="mono">Önizleme</b>';
    host.innerHTML = empty('Dosya seç veya yeni dosya oluştur', 'Soldaki ağaçtan bir dosya seç ya da + Yeni dosya ile Visual Studio tarzında kod yazmaya başla.', 'file-code-2');
    return;
  }
  const dirty = fileState.editing && fileState.draft !== fileState.text;
  const canReader = !fileState.image && isMarkdownFile(fileState.rel);
  const useReader = canReader && !fileState.editing && fileState.readerMode;
  head.innerHTML = renderFileHeader(fileState.rel, { editing: fileState.editing, dirty, isImage: Boolean(fileState.image), wrap: fileState.wrap, readerMode: useReader, canReader });
  stopFileDocSurface?.(); stopFileDocSurface = null;
  if (useReader) {
    host.innerHTML = renderDocSurfaceHtml({ rel: fileState.rel, text: fileState.text, kind: 'markdown' });
    stopFileDocSurface = bindDocSurface(host.querySelector('[data-doc-surface]'), {
      toast,
      onOpenFile: (rel) => void file(rel)
    });
  } else {
    host.innerHTML = renderCodeView({ rel: fileState.rel, text: fileState.editing ? fileState.draft : fileState.text, image: fileState.image, editing: fileState.editing, wrap: fileState.wrap, cursor: fileState.cursor });
  }
  const saveActiveFile = async () => {
    if (!fileState.rel || !fileState.editing) return;
    try {
      await api('fileWrite', { project: s.project, rel: fileState.rel, text: fileState.draft });
      fileState.text = fileState.draft;
      renderEditorArea();
      void loadProjectStats({ force: true });
      toast('Kaydedildi: ' + fileState.rel);
    } catch (err) { toast(errorMsg(err)) }
  };
  head.onclick = async e => {
    const b = e.target.closest('[data-vsc-act]'); if (!b) return;
    const act = b.dataset.vscAct;
    if (act === 'reader') { fileState.readerMode = true; renderEditorArea(); return }
    if (act === 'source') { fileState.readerMode = false; renderEditorArea(); return }
    if (act === 'popout') {
      const base = fileState.rel.split('/').at(-1) || fileState.rel;
      getDocReader().open({
        id: 'file:' + fileState.rel,
        rel: fileState.rel,
        tabLabel: base,
        title: base,
        crumb: fileState.rel,
        subtitle: 'Proje dosyası',
        kind: fileState.image ? 'image' : (isMarkdownFile(fileState.rel) ? 'markdown' : 'code'),
        text: fileState.editing ? fileState.draft : fileState.text,
        image: fileState.image
      });
      return;
    }
    if (act === 'edit') { fileState.editing = true; fileState.draft = fileState.text; renderEditorArea(); $('#vscTextarea')?.focus(); return }
    if (act === 'cancel') { fileState.editing = false; fileState.draft = fileState.text; renderEditorArea(); return }
    if (act === 'save') { await saveActiveFile(); return }
    if (act === 'wrap') { fileState.wrap = !fileState.wrap; renderEditorArea(); return }
    if (act === 'copy') { await navigator.clipboard.writeText(fileState.editing ? fileState.draft : fileState.text); toast('Dosya içeriği kopyalandı.'); return }
    if (act === 'copyPath') { await navigator.clipboard.writeText(fileState.rel); toast('Dosya yolu kopyalandı.'); return }
  };
  const ta = $('#vscTextarea'), hl = $('#vscHighlight'), gut = $('#vscGutter'), curEl = $('#vscCursorPos');
  if (ta && hl && gut) {
    const lang = detectLanguage(fileState.rel);
    const syncEditor = () => {
      fileState.draft = ta.value;
      hl.innerHTML = '<code>' + highlightCode(ta.value, lang.id) + '\n</code>';
      gut.innerHTML = lineNumbersHtml(ta.value);
      fileState.cursor = cursorLineCol(ta.value, ta.selectionStart);
      if (curEl) curEl.textContent = `Satır ${fileState.cursor.line}, Sütun ${fileState.cursor.col}`;
      const dirtyNow = fileState.draft !== fileState.text;
      const dot = head.querySelector('.vsc-dirty-dot');
      if (dirtyNow && !dot) head.querySelector('.vsc-head-left')?.insertAdjacentHTML('beforeend', '<span class="vsc-dirty-dot" title="Kaydedilmemiş değişiklik">● Kaydedilmedi</span>');
      else if (!dirtyNow && dot) dot.remove();
    };
    const syncScroll = () => { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop };
    ta.oninput = syncEditor;
    ta.onscroll = syncScroll;
    ta.onclick = ta.onkeyup = () => { fileState.cursor = cursorLineCol(ta.value, ta.selectionStart); if (curEl) curEl.textContent = `Satır ${fileState.cursor.line}, Sütun ${fileState.cursor.col}` };
    ta.onkeydown = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveActiveFile(); return }
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = ta.selectionStart, end = ta.selectionEnd, val = ta.value;
        if (e.shiftKey) {
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          if (val.slice(lineStart, lineStart + 2) === '  ') {
            ta.value = val.slice(0, lineStart) + val.slice(lineStart + 2);
            ta.selectionStart = Math.max(lineStart, start - 2);
            ta.selectionEnd = Math.max(lineStart, end - 2);
            syncEditor();
          }
        } else {
          ta.value = val.slice(0, start) + '  ' + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + 2;
          syncEditor();
        }
        return;
      }
      if (e.key === 'Enter') {
        const start = ta.selectionStart, end = ta.selectionEnd, val = ta.value;
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const curLine = val.slice(lineStart, start);
        const indent = /^[\t ]*/.exec(curLine)?.[0] || '';
        const extra = /[{[(:\>]\s*$/.test(curLine.trimEnd()) && !/<\/\w+>\s*$/.test(curLine.trimEnd()) ? '  ' : '';
        e.preventDefault();
        const insert = '\n' + indent + extra;
        ta.value = val.slice(0, start) + insert + val.slice(end);
        ta.selectionStart = ta.selectionEnd = start + insert.length;
        syncEditor();
      }
    };
  }
}
function files() {
  const projName = s.projects?.find(p => p.folder === s.project)?.name || s.project.split(/[\\/]/).at(-1);
  $('#main').innerHTML = `<div class="page-bar"><div class="page-bar-left"><span class="page-pill">${icon('folder-open')}${esc(projName)}</span><span class="page-pill" title="${esc(s.project)}">${esc(s.project)}</span><button type="button" id="vscStatsPill" class="page-pill vsc-stats-pill" title="Proje kod ve dosya istatistikleri · Ayrıntılar için tıkla">${icon('bar-chart-3')}<span>Hesaplanıyor…</span></button></div><div class="page-bar-right">${btn('notebook', 'Not defteri', 'notebook-pen', 'mini')}${btn('project', 'Klasör aç', 'folder-open', 'mini')}</div></div><div class="studio-split vsc-files-split"><section class="panel vsc-explorer-panel"><div class="panel-head vsc-explorer-head"><h3>Proje ağacı</h3><div class="vsc-tree-tools"><button type="button" id="vscNewFileBtn" class="icon-btn" title="Yeni dosya oluştur" aria-label="Yeni dosya oluştur">${icon('file-plus')}</button><button type="button" id="vscNewFolderBtn" class="icon-btn" title="Yeni klasör oluştur" aria-label="Yeni klasör oluştur">${icon('folder-plus')}</button><button type="button" id="vscRefreshTreeBtn" class="icon-btn" title="Ağacı yenile" aria-label="Ağacı yenile">${icon('refresh-cw')}</button>${btn('parent', '', 'arrow-up', 'icon-btn', 'aria-label="Üst klasör" title="Üst klasör"')}</div></div><div class="vsc-target-bar" id="vscTargetBar"><span>Hedef: <code class="mono">${esc(fileState.selectedDir || 'Proje kökü')}</code></span>${fileState.selectedDir ? '<button type="button" id="vscClearTarget" class="vsc-clear-target" title="Kök klasöre dön">×</button>' : ''}</div><div class="file-list vsc-tree" id="fileStructure"></div><button type="button" class="vsc-tree-foot" id="vscTreeFoot" title="Proje klasör, dosya ve kod satırı özeti · Detaylı dağılım için tıkla"><span class="vsc-tf-loading">Proje ölçülüyor…</span></button></section><section class="panel vsc-editor-panel"><div class="panel-head vsc-editor-head" id="fileHead"><b id="fileName" class="mono">Önizleme</b></div><div class="file-preview vsc-editor-body" id="fileContent"></div></section></div>`;
  $('#vscNewFileBtn').onclick = () => openNewFileModal(fileState.selectedDir);
  $('#vscNewFolderBtn').onclick = () => openNewFolderModal(fileState.selectedDir);
  $('#vscRefreshTreeBtn').onclick = () => { void loadTree('', { keepOpen: true }); void loadProjectStats({ force: true }) };
  $('#vscStatsPill').onclick = () => void openProjectStatsModal('');
  $('#vscTreeFoot').onclick = () => void openProjectStatsModal('');
  if ($('#vscClearTarget')) $('#vscClearTarget').onclick = () => { fileState.selectedDir = ''; updateSelectedDirUi() };
  renderProjectStatsUi();
  renderEditorArea();
  void loadTree(treeRel);
  void loadProjectStats();
}
function updateSelectedDirUi() {
  const bar = $('#vscTargetBar');
  if (bar) {
    bar.innerHTML = `<span>Hedef: <code class="mono">${esc(fileState.selectedDir || 'Proje kökü')}</code></span>${fileState.selectedDir ? '<button type="button" id="vscClearTarget" class="vsc-clear-target" title="Kök klasöre dön">×</button>' : ''}`;
    if ($('#vscClearTarget')) $('#vscClearTarget').onclick = () => { fileState.selectedDir = ''; updateSelectedDirUi() };
  }
  for (const d of document.querySelectorAll('#fileStructure details.treebranch')) d.classList.toggle('is-dir-selected', d.dataset.rel === fileState.selectedDir);
}
async function loadTree(rel, { keepOpen = false } = {}) {
  const host = $('#fileStructure'); if (!host) return; treeRel = '';
  const openSet = keepOpen ? new Set([...host.querySelectorAll('details.treebranch[open]')].map(d => d.dataset.rel)) : new Set();
  if (fileState.selectedDir) {
    const parts = fileState.selectedDir.replace(/\\/g, '/').split('/');
    for (let i = 1; i <= parts.length; i++)openSet.add(parts.slice(0, i).join('/'));
  }
  const root = document.createElement('div'); host.replaceChildren(root);
  async function expand(parent, folder) {
    const list = await api('tree', { rel: folder }); if (!parent.isConnected) return;
    if (!list.length && folder) {
      parent.insertAdjacentHTML('beforeend', `<div class="vsc-empty-dir"><span>Boş klasör</span><button type="button" class="vsc-empty-act" data-dir-add-file="${esc(folder)}">+ Dosya</button></div>`);
      return;
    }
    for (const x of list) {
      const normRel = String(x.rel || '').replace(/\\/g, '/');
      if (!x.dir) {
        parent.insertAdjacentHTML('beforeend', `<button type="button" data-action="file" class="listbtn vsc-file-row${normRel === fileState.rel ? ' active' : ''}" data-rel="${esc(normRel)}">${fileBadgeHtml(x.name)}<span class="clip">${esc(x.name)}</span></button>`);
        continue;
      }
      const node = document.createElement('details');
      node.className = 'treebranch' + (normRel === fileState.selectedDir ? ' is-dir-selected' : '');
      node.dataset.rel = normRel;
      node.innerHTML = `<summary><span class="vsc-dir-label">${icon('folder')}<span class="clip">${esc(x.name)}</span></span><span class="vsc-dir-acts"><button type="button" class="vsc-dir-btn" data-dir-add-file="${esc(normRel)}" title="Bu klasöre yeni dosya ekle">${icon('file-plus')}</button><button type="button" class="vsc-dir-btn" data-dir-add-folder="${esc(normRel)}" title="Bu klasöre alt klasör ekle">${icon('folder-plus')}</button></span></summary><div></div>`;
      parent.append(node);
      node.querySelector('summary').addEventListener('click', ev => {
        const addFile = ev.target.closest('[data-dir-add-file]');
        if (addFile) { ev.preventDefault(); ev.stopPropagation(); fileState.selectedDir = addFile.dataset.dirAddFile; updateSelectedDirUi(); openNewFileModal(addFile.dataset.dirAddFile); return }
        const addFold = ev.target.closest('[data-dir-add-folder]');
        if (addFold) { ev.preventDefault(); ev.stopPropagation(); fileState.selectedDir = addFold.dataset.dirAddFolder; updateSelectedDirUi(); openNewFolderModal(addFold.dataset.dirAddFolder); return }
        fileState.selectedDir = normRel; updateSelectedDirUi();
      });
      node.ontoggle = () => { const sub = node.lastElementChild; if (node.open && !node.dataset.loaded) { node.dataset.loaded = '1'; expand(sub, normRel).catch(e => { delete node.dataset.loaded; toast(errorMsg(e)) }) } };
      if (openSet.has(normRel)) { node.open = true }
    }
  }
  host.onclick = ev => {
    const addFile = ev.target.closest('[data-dir-add-file]');
    if (addFile) { ev.stopPropagation(); const dir = addFile.dataset.dirAddFile || ''; fileState.selectedDir = dir; updateSelectedDirUi(); openNewFileModal(dir); return }
    const addFolder = ev.target.closest('[data-dir-add-folder]');
    if (addFolder) { ev.stopPropagation(); const dir = addFolder.dataset.dirAddFolder || ''; fileState.selectedDir = dir; updateSelectedDirUi(); openNewFolderModal(dir); return }
    const voidMenu = ev.target.closest('[data-vsc-void-menu]');
    if (voidMenu) {
      ev.stopPropagation();
      fileState.selectedDir = '';
      updateSelectedDirUi();
      const r = voidMenu.getBoundingClientRect();
      openVscContextMenu({ x: r.left, y: r.bottom + 6, rel: '', isDir: true });
      return;
    }
    // Boş alana sol tıklayınca seçili klasörü temizleyip hedefi proje köküne al (VS Code Explorer davranışı)
    if (!ev.target.closest('[data-rel]') && !ev.target.closest('button')) {
      if (fileState.selectedDir) {
        fileState.selectedDir = '';
        updateSelectedDirUi();
      }
      const voidBox = host.querySelector('.vsc-tree-void');
      if (voidBox) {
        voidBox.classList.add('is-root-active');
        clearTimeout(voidBox._t);
        voidBox._t = setTimeout(() => voidBox.classList.remove('is-root-active'), 2200);
      }
    }
  };
  try { await expand(root, '') } catch (e) { toast(errorMsg(e)) }
  if (host.isConnected) {
    const voidEl = document.createElement('div');
    voidEl.className = 'vsc-tree-void';
    voidEl.dataset.vscVoid = '1';
    voidEl.innerHTML = `<div class="vsc-void-bar">
      <div class="vsc-void-acts">
        <button type="button" class="vsc-void-btn" data-dir-add-file="" title="Proje kökünde yeni dosya oluştur">${icon('file-plus')}<span>Yeni dosya</span></button>
        <button type="button" class="vsc-void-btn" data-dir-add-folder="" title="Proje kökünde yeni klasör oluştur">${icon('folder-plus')}<span>Yeni klasör</span></button>
      </div>
      <span class="vsc-void-hint">Boş alana sağ tıkla · Proje kökü</span>
    </div>`;
    host.append(voidEl);
  }
}
function closeVscContextMenu() {
  document.getElementById('vscCtxMenu')?.remove();
}
function openVscContextMenu({ x, y, rel = '', isDir = true }) {
  closeVscContextMenu();
  const normRel = String(rel || '').replace(/\\/g, '/');
  const parentDir = normRel.includes('/') ? normRel.slice(0, normRel.lastIndexOf('/')) : '';
  const targetDir = isDir ? normRel : parentDir;
  const headerLabel = normRel || 'Proje kökü';
  const items = !normRel ? [
    { act: 'newFile', icon: 'file-plus', label: 'Yeni dosya…', hint: 'Kök' },
    { act: 'newFolder', icon: 'folder-plus', label: 'Yeni klasör…', hint: 'Kök' },
    { sep: true },
    { act: 'refresh', icon: 'refresh-cw', label: 'Ağacı yenile' },
    { act: 'collapseAll', icon: 'minimize-2', label: 'Tüm klasörleri daralt' },
    { sep: true },
    { act: 'reveal', icon: 'folder-open', label: 'Gezgin’de aç' },
    { act: 'copyPath', icon: 'copy', label: 'Proje yolunu kopyala' }
  ] : isDir ? [
    { act: 'newFile', icon: 'file-plus', label: 'Yeni dosya…' },
    { act: 'newFolder', icon: 'folder-plus', label: 'Yeni klasör…' },
    { sep: true },
    { act: 'rename', icon: 'pencil', label: 'Yeniden adlandır' },
    { act: 'trash', icon: 'trash-2', label: 'Geri Dönüşüm Kutusu’na taşı', danger: true },
    { sep: true },
    { act: 'reveal', icon: 'folder-open', label: 'Gezgin’de göster' },
    { act: 'copyRel', icon: 'copy', label: 'Göreli yolu kopyala' }
  ] : [
    { act: 'edit', icon: 'pencil', label: 'Düzenle' },
    { act: 'newFile', icon: 'file-plus', label: 'Aynı klasörde yeni dosya…' },
    { act: 'newFolder', icon: 'folder-plus', label: 'Aynı klasörde yeni klasör…' },
    { sep: true },
    { act: 'rename', icon: 'file-text', label: 'Yeniden adlandır' },
    { act: 'trash', icon: 'trash-2', label: 'Geri Dönüşüm Kutusu’na taşı', danger: true },
    { sep: true },
    { act: 'reveal', icon: 'folder-open', label: 'Gezgin’de göster' },
    { act: 'copyRel', icon: 'copy', label: 'Göreli yolu kopyala' }
  ];

  const menu = document.createElement('div');
  menu.id = 'vscCtxMenu';
  menu.className = 'vsc-ctx-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `<div class="vsc-ctx-head mono" title="${esc(headerLabel)}">${icon(isDir ? 'folder' : 'file-code-2')}<span>${esc(headerLabel)}</span></div>` +
    items.map(it => it.sep
      ? '<div class="vsc-ctx-sep"></div>'
      : `<button type="button" class="vsc-ctx-item${it.danger ? ' is-danger' : ''}" role="menuitem" data-vsc-ctx="${it.act}">${icon(it.icon)}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`
    ).join('');
  document.body.append(menu);

  const mw = menu.offsetWidth || 230, mh = menu.offsetHeight || 220;
  const left = Math.max(8, Math.min(x, window.innerWidth - mw - 10));
  const top = Math.max(8, Math.min(y, window.innerHeight - mh - 10));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';

  const project = s.project;
  menu.onclick = async ev => {
    const b = ev.target.closest('[data-vsc-ctx]');
    if (!b) return;
    const act = b.dataset.vscCtx;
    closeVscContextMenu();
    try {
      if (act === 'newFile') { fileState.selectedDir = targetDir; updateSelectedDirUi(); openNewFileModal(targetDir); return }
      if (act === 'newFolder') { fileState.selectedDir = targetDir; updateSelectedDirUi(); openNewFolderModal(targetDir); return }
      if (act === 'refresh') { await loadTree('', { keepOpen: true }); toast('Proje ağacı yenilendi.'); return }
      if (act === 'collapseAll') {
        for (const d of document.querySelectorAll('#fileStructure details.treebranch[open]')) d.open = false;
        fileState.selectedDir = '';
        updateSelectedDirUi();
        return;
      }
      if (act === 'edit' && normRel) { await file(normRel, { startEditing: true }); return }
      if (act === 'reveal') { await api('fileReveal', { rel: normRel }); return }
      if (act === 'copyPath') { await navigator.clipboard.writeText(s.project); toast('Proje yolu kopyalandı.'); return }
      if (act === 'copyRel') { await navigator.clipboard.writeText(normRel); toast('Göreli yol kopyalandı.'); return }
      if ((act === 'rename' || act === 'trash') && normRel) {
        const name = normRel.split('/').at(-1);
        const rename = act === 'rename';
        const body = rename ? '<label class="field">Yeni ad<input name="name" required maxlength="255" value="' + esc(name) + '"></label>' : '<p>' + esc(name) + ' Geri Dönüşüm Kutusu’na taşınacak.</p>';
        modal(rename ? 'Yeniden adlandır' : 'Geri Dönüşüm Kutusu’na taşı', body, '<button class="' + (rename ? 'primary' : 'danger') + '">' + (rename ? 'Kaydet' : 'Taşı') + '</button>', async f => {
          await api('fileEdit', { project, rel: normRel, mode: act, name: f.get('name') });
          if (fileState.rel === normRel) { fileState.rel = ''; fileState.text = ''; fileState.image = ''; fileState.editing = false }
          files();
        });
      }
    } catch (error) { toast(errorMsg(error)) }
  };
}
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#vscCtxMenu')) closeVscContextMenu();
});
// Modal <dialog> arka planına tıklama Esc gibi kapatır; pencere içinde başlayıp dışarıda biten sürükleme kapatmaz.
const outsideOpenDialog = e => {
  const d = e.target;
  if (!(d instanceof HTMLDialogElement) || !d.open || !d.matches(':modal')) return null;
  const r = d.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom ? d : null;
};
let dialogPressedOutside = null;
document.addEventListener('pointerdown', e => { dialogPressedOutside = e.button === 0 ? outsideOpenDialog(e) : null }, true);
document.addEventListener('click', e => {
  const d = outsideOpenDialog(e);
  const pressed = dialogPressedOutside;
  dialogPressedOutside = null;
  if (!d || d !== pressed) return;
  if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close();
}, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeVscContextMenu();
});
document.addEventListener('contextmenu', e => {
  const treeHost = e.target.closest('#fileStructure');
  if (!treeHost) { closeVscContextMenu(); return }
  e.preventDefault();
  const entry = e.target.closest('#fileStructure [data-rel]');
  if (!entry) {
    fileState.selectedDir = '';
    updateSelectedDirUi();
    openVscContextMenu({ x: e.clientX, y: e.clientY, rel: '', isDir: true });
    return;
  }
  const rel = entry.dataset.rel || '';
  const isDir = entry.matches('details.treebranch');
  if (isDir) { fileState.selectedDir = rel; updateSelectedDirUi() }
  openVscContextMenu({ x: e.clientX, y: e.clientY, rel, isDir });
});
async function file(rel, { startEditing = false } = {}) {
  const normRel = String(rel || '').replace(/\\/g, '/');
  const n = ++fileReq, p = await api('file', { rel: normRel }); if (page !== 'files' || n !== fileReq) return;
  fileState.rel = normRel;
  fileState.image = p.image || '';
  fileState.text = p.text ?? '';
  fileState.draft = fileState.text;
  fileState.editing = Boolean(startEditing && !fileState.image);
  fileState.readerMode = !fileState.editing && isMarkdownFile(normRel);
  fileState.cursor = { line: 1, col: 1 };
  const dirPart = normRel.includes('/') ? normRel.slice(0, normRel.lastIndexOf('/')) : '';
  fileState.selectedDir = dirPart;
  updateSelectedDirUi();
  for (const row of document.querySelectorAll('#fileStructure .vsc-file-row')) row.classList.toggle('active', row.dataset.rel === normRel);
  renderEditorArea();
  if (fileState.editing) $('#vscTextarea')?.focus();
}
function gitFileStat(name, staged) {
  const bucket = staged ? repoInfo?.fileStats?.staged : repoInfo?.fileStats?.unstaged;
  return bucket?.[name] || repoInfo?.fileStats?.total?.[name] || null;
}
function gitStatBadgeHtml(stat) {
  if (!stat) return '';
  if (stat.binary) return '<span class="git-stat-pill"><span class="git-stat-bin">ikili</span></span>';
  if (!stat.add && !stat.del) return '';
  return `<span class="git-stat-pill">${stat.add ? `<span class="git-stat-add">+${stat.add}</span>` : ''}${stat.del ? `<span class="git-stat-del">−${stat.del}</span>` : ''}</span>`;
}
let activeGitFile = '', activeGitStaged = false;
function formatDiffHtml(output) {
  return `<pre class="code">${String(output || '').split('\n').map(line => { const cls = line.startsWith('@@') ? 'is-hunk' : line.startsWith('+') && !line.startsWith('+++') ? 'is-add' : line.startsWith('-') && !line.startsWith('---') ? 'is-del' : ''; return `<span class="diff-line ${cls}">${esc(line)}</span>` }).join('')}</pre>`;
}
async function showDiff(name, code, staged) {
  activeGitFile = name; activeGitStaged = Boolean(staged); gitUiState.selectedCommit = '';
  const output = await api('diff', { name, staged, code });
  gitPreview = formatDiffHtml(output);
  const box = $('#gitDiff'); if (box) box.innerHTML = gitPreview;
  const title = $('#gitDiffTitle'); if (title) title.innerHTML = `<span>${esc(name)}</span>${gitStatBadgeHtml(gitFileStat(name, staged))}`;
  document.querySelectorAll('#gitBox .sc-file-row').forEach(x => x.classList.toggle('is-active', x.dataset.scFile === name && x.dataset.staged === String(Boolean(staged))));
  document.querySelectorAll('#gitBox .sc-graph-row').forEach(x => x.classList.remove('is-selected'));
}
async function openGitIdentityModal(pendingCommitMessage = '') {
  const id = repoInfo?.identity || await api('gitIdentity', {}).catch(() => ({ name: '', email: '', githubConnected: false }));
  const ghBanner = id.githubConnected
    ? `<div class="vsc-smart-hint"><span>${icon('check-circle-2')}GitHub bağlı: <b>@${esc(id.githubLogin)}</b> (${esc(id.githubEmail)})</span><button type="button" id="gitFillGhBtn" class="mini primary">Hesaptan doldur</button></div>`
    : `<div class="vsc-smart-hint"><span>${icon('github')}GitHub CLI bağlı değil. İstersen doğrudan ad/e-posta gir ya da GitHub hesabını bağla.</span>${command('github', 'login', 'GitHub’a bağlan', 'mini')}</div>`;
  const initName = id.name || id.githubName || '';
  const initEmail = id.email || id.githubEmail || '';
  modal(pendingCommitMessage ? 'Commit için Git kimliği gerekli' : 'Git & GitHub Kimliği',
    `<div class="fields">${ghBanner}
      <label class="field"><span>Ad / Kullanıcı adı (user.name)</span><input id="gitUserName" name="name" required maxlength="120" autofocus value="${esc(initName)}" placeholder="Örn. Ahmet Yılmaz"></label>
      <label class="field"><span>E-posta (user.email)</span><input id="gitUserEmail" name="email" type="email" required maxlength="200" value="${esc(initEmail)}" placeholder="ornek@email.com"></label>
      <label class="checkrow"><input type="checkbox" name="global" checked><span>Tüm projelerde varsayılan Git kimliği yap (--global)</span></label>
    </div>`,
    btn('close', 'Vazgeç', '', 'mini') + '<button type="submit" class="primary">' + icon('check') + (pendingCommitMessage ? 'Kaydet ve commit oluştur' : 'Kimliği kaydet') + '</button>',
    async f => {
      const name = String(f.get('name') || '').trim(), email = String(f.get('email') || '').trim(), global = f.has('global');
      repoInfo = await api('gitSetIdentity', { name, email, global });
      if (pendingCommitMessage) {
        repoInfo = await api('commit', { message: pendingCommitMessage });
        gitPreview = '';
        toast('Git kimliği kaydedildi ve commit oluşturuldu.');
      } else {
        toast('Git kimliği kaydedildi: ' + name + ' <' + email + '>');
      }
      if (page === 'git') gitPage(false);
    }, { glyph: 'user-check' });
  const fillBtn = $('#gitFillGhBtn');
  if (fillBtn && id.githubConnected) fillBtn.onclick = () => {
    if ($('#gitUserName')) $('#gitUserName').value = id.githubName || id.githubLogin;
    if ($('#gitUserEmail')) $('#gitUserEmail').value = id.githubEmail;
  };
}
const selectedGitItems = { history: new Set(), stash: new Set() };
let scStatusTimer = null;
let scFlashTimer = null;
function setScBanner(tone, text, { autoClearMs = 0 } = {}) {
  clearTimeout(scStatusTimer);
  scStatusTimer = null;
  gitUiState.statusBanner = text ? { tone, text } : null;
  if (autoClearMs > 0 && text) {
    scStatusTimer = setTimeout(() => {
      if (gitUiState.statusBanner?.text === text && !gitUiState.busyKind) {
        gitUiState.statusBanner = null;
        if (page === 'git') gitPage(false);
      }
    }, autoClearMs);
  }
}
async function runWithScBusy(kind, label, fn, { minMs = 220 } = {}) {
  if (gitUiState.busyKind) return { skipped: true };
  const startedAt = Date.now();
  gitUiState.moreMenuOpen = false;
  gitUiState.commitMenuOpen = false;
  gitUiState.busyKind = kind;
  gitUiState.busyLabel = label;
  setScBanner('working', label);
  if (page === 'git') gitPage(false);
  try {
    const result = await fn();
    const waitLeft = minMs - (Date.now() - startedAt);
    if (waitLeft > 0) await new Promise(r => setTimeout(r, waitLeft));
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: err };
  } finally {
    gitUiState.busyKind = '';
    gitUiState.busyLabel = '';
  }
}
async function loadRepo() {
  const n = ++gitReq;
  const hadRepo = Boolean(repoInfo && !repoInfo.noRepo);
  if (hadRepo && page === 'git' && !gitUiState.busyKind) {
    gitUiState.busyKind = 'refresh';
    gitUiState.busyLabel = 'Depo yenileniyor…';
    setScBanner('working', 'Depo durumu yenileniyor…');
    gitPage(false);
  }
  const startedAt = Date.now();
  try {
    const r = await api('git');
    if (n !== gitReq) return;
    if (hadRepo) {
      const waitLeft = 180 - (Date.now() - startedAt);
      if (waitLeft > 0) await new Promise(res => setTimeout(res, waitLeft));
    }
    repoInfo = r;
    if (gitUiState.busyKind === 'refresh') {
      gitUiState.busyKind = '';
      gitUiState.busyLabel = '';
      setScBanner('success', 'Kaynak kontrolü güncellendi.', { autoClearMs: 2200 });
    }
    nav();
    if (page === 'git') gitPage(false);
  } catch (e) {
    if (gitUiState.busyKind === 'refresh') {
      gitUiState.busyKind = '';
      gitUiState.busyLabel = '';
      setScBanner('error', errorMsg(e));
      if (page === 'git') gitPage(false);
    }
    toast(errorMsg(e));
  }
}
function confirmDeleteGitItems(kind, ids, { all = false } = {}) {
  const isHistory = kind === 'history';
  const count = ids.length;
  if (!all && !count) return;
  const title = isHistory ? (all ? 'Tüm commit’leri sil' : count === 1 ? 'Commit’i sil' : `Seçili ${count} commit’i sil`) : (all ? 'Tüm zulaları sil' : count === 1 ? 'Zulayı sil' : `Seçili ${count} zulayı sil`);
  const lead = isHistory
    ? (all ? `Bu daldaki tüm <b>${count}</b> commit geçmişten kaldırılacak.` : count === 1 ? `<code class="mono">${esc(ids[0])}</code> commit’i geçmişten kaldırılacak.` : `Seçili <b>${count}</b> commit geçmişten kaldırılacak.`)
    : (all ? `Tüm <b>${count}</b> zula kaydı kalıcı olarak silinecek.` : count === 1 ? `<code class="mono">${esc(ids[0])}</code> zula kaydı silinecek.` : `Seçili <b>${count}</b> zula kaydı silinecek.`);
  const keepOpt = isHistory ? `<label class="checkrow"><input type="checkbox" name="keepChanges" checked><span>Dosya değişikliklerini koru (önerilen · çalışma dosyaları silinmez)</span></label>` : '';
  modal(title, `<div class="fields"><p>${lead}</p>${keepOpt}</div>`,
    btn('close', 'Vazgeç', '', 'mini') + '<button type="submit" class="danger">' + icon('trash-2') + (all ? `Tümünü sil (${count})` : count === 1 ? 'Sil' : `Seçilileri sil (${count})`) + '</button>',
    async f => {
      try {
        if (isHistory) {
          repoInfo = await api('gitDeleteCommits', all ? { all: true, keepChanges: f.has('keepChanges') } : { hashes: ids, keepChanges: f.has('keepChanges') });
        } else {
          repoInfo = await api('gitDeleteStashes', all ? { all: true } : { refs: ids });
        }
        selectedGitItems[kind].clear();
        gitPreview = '';
        if (page === 'git') gitPage(false);
        toast(isHistory ? (all ? 'Tüm commit geçmişi silindi.' : `${count} commit silindi.`) : (all ? 'Tüm zulalar silindi.' : `${count} zula silindi.`));
      } catch (err) { toast(errorMsg(err)) }
    }, { glyph: 'trash-2' });
}
function gitPage(reload = true) {
  const branchBadge = repoInfo?.branch ? `<span class="page-pill is-live">${icon('git-branch')}${esc(repoInfo.branch)}</span>` : '';
  const sum = repoInfo?.diffSummary;
  const diffPill = repoInfo && !repoInfo.noRepo && !repoInfo.error && sum ? `<span class="page-pill git-diff-summary-pill" title="Değişen dosya ve toplam eklenen / silinen satır sayısı">${icon('file-diff')}<b>${sum.count}</b><span class="git-sum-dot">·</span><span class="git-stat-add">+${sum.add}</span><span class="git-stat-del">−${sum.del}</span></span>` : '';
  const idInfo = repoInfo?.identity;
  const idPill = idInfo ? (idInfo.missing
    ? `<button type="button" data-action="gitIdentity" class="page-pill is-warn" title="Commit yapabilmek için Git kullanıcı adı ve e-posta ayarla">${icon('triangle-alert')}Git kimliği ayarla</button>`
    : `<button type="button" data-action="gitIdentity" class="page-pill" title="${esc(idInfo.name + ' <' + idInfo.email + '>')}">${icon('user-check')}${esc(idInfo.githubLogin ? '@' + idInfo.githubLogin : idInfo.name)}</button>`) : '';
  const tabs = repoInfo && !repoInfo.noRepo && !repoInfo.error ? '<div class="page-seg">' + [['changes', 'Değişiklikler · ' + repoInfo.files.length, 'git-compare'], ['history', 'Geçmiş', 'history'], ['stash', 'Zula', 'archive']].map(([id, title, glyph]) => btn('gitTab', title, glyph, gitTab === id ? 'selected' : '', idAttr(id))).join('') + '</div>' : '';
  const rightActions = (repoInfo && !repoInfo.noRepo && !repoInfo.error ? command('github', 'push', 'Push') + command('github', 'publish', 'Özel depo yayımla') : '') + command('github', 'login', 'GitHub hesabı') + btn('gitRefresh', 'Yenile', 'refresh-cw', 'mini');
  $('#main').innerHTML = `<div class="page-bar"><div class="page-bar-left">${branchBadge}${diffPill}${idPill}${tabs}</div><div class="page-bar-right">${rightActions}${btn('setupGitHubOpen', 'Depo bağla', 'link', 'mini')}</div></div><div id="gitBox" style="flex:1;min-height:0;display:flex;flex-direction:column"></div>`;
  if (reload) { void loadRepo(); return }
  if (!repoInfo) return;
  if (repoInfo.noRepo) { $('#gitBox').innerHTML = '<div class="panel card"><div class="engineHeader"><span class="channel-team">' + icon('git-branch') + '</span><div><h2>Bu klasörde Git deposu yok</h2><small>' + esc(s.project) + '</small></div></div><div class="row">' + btn('initGit', 'Yerel depo başlat', 'git-branch', 'primary') + btn('project', 'Projeleri yönet', 'folder-open') + '</div></div>'; return }
  if (repoInfo.error) { $('#gitBox').innerHTML = '<div class="panel card"><h2>Git deposu açılamadı</h2><p class="work-error">' + esc(repoInfo.error) + '</p>' + btn('gitRefresh', 'Tekrar dene', 'refresh-cw') + '</div>'; return }
  const codeCls = c => c.includes('D') ? 'is-del' : c.includes('M') ? 'is-mod' : 'is-add';
  const rows = (title, list, staged) => {
    let addSum = 0, delSum = 0;
    for (const f of list) { const st = gitFileStat(f.name, staged); if (st) { addSum += st.add || 0; delSum += st.del || 0 } }
    const headStats = addSum || delSum ? `<span class="git-group-stats"><span class="git-stat-add">+${addSum}</span><span class="git-stat-del">−${delSum}</span></span>` : '';
    return `<div class="navgroup git-navgroup"><span>${title} · ${list.length}</span>${headStats}</div>${list.map(f => `<div class="git-row"><button class="listbtn" data-action="diff" data-name="${esc(f.name)}" data-staged="${staged}" data-code="${esc(f.code)}"><span class="git-code-badge ${codeCls(f.code)}">${esc(f.code.trim())}</span><span class="clip">${esc(f.name)}</span>${gitStatBadgeHtml(gitFileStat(f.name, staged))}</button>${btn(staged ? 'unstage' : 'stage', '', staged ? 'minus' : 'plus', 'icon-btn', `data-name="${esc(f.name)}" aria-label="${staged ? 'Hazırlıktan çıkar' : 'Commit için hazırla'}"`)}</div>`).join('')}`;
  };
  const staged = repoInfo.files.filter(f => ![' ', '?', '!'].includes(f.code[0])), changes = repoInfo.files.filter(f => f.code[1] !== ' ');
  if (gitTab !== 'changes') {
    const isHistory = gitTab === 'history';
    const sel = selectedGitItems[gitTab] || (selectedGitItems[gitTab] = new Set());
    const entries = (repoInfo[gitTab] || '').split('\n').filter(Boolean).map(line => { const [id, ...details] = line.split('\t'); return { id: id.trim(), details: details.join(' · ') } });
    const validIds = new Set(entries.map(e => e.id));
    for (const id of [...sel]) if (!validIds.has(id)) sel.delete(id);
    const allSel = entries.length > 0 && entries.every(e => sel.has(e.id));
    const someSel = entries.some(e => sel.has(e.id)) && !allSel;
    const bulkBar = entries.length ? `<div class="feed-bulk-bar" style="margin-bottom:10px">
      <label class="record-select-all"><input type="checkbox" id="gitHistSelectAll" ${allSel ? 'checked' : ''} aria-label="Tümünü seç"><span>Tümünü seç (${entries.length})</span></label>
      <div class="feed-bulk-acts">
        ${sel.size ? `<button type="button" class="mini danger" id="gitHistDeleteSel">${icon('trash-2')}Seçilileri sil (${sel.size})</button>` : ''}
        <button type="button" class="mini subtle-danger" id="gitHistDeleteAll">${icon('trash-2')}Tümünü sil (${entries.length})</button>
      </div>
    </div>`: '';
    const listHtml = entries.length ? `<div class="inbox-list">${entries.map((entry, idx) => {
      const checked = sel.has(entry.id);
      return `<div class="inbox-row git-hist-row${checked ? ' is-selected' : ''}" data-git-id="${esc(entry.id)}">
        <label class="record-check" title="Toplu silme için seç"><input type="checkbox" class="git-hist-cb" value="${esc(entry.id)}" ${checked ? 'checked' : ''} aria-label="${esc(entry.id)} seç"></label>
        <div class="git-hist-main">
          <span class="badge mono">${esc(entry.id)}</span>
          ${isHistory && idx === 0 ? '<span class="badge tint">HEAD</span>' : ''}
          <span class="clip">${esc(entry.details)}</span>
        </div>
        <button type="button" class="icon-btn feed-del-btn" data-git-del="${esc(entry.id)}" title="${isHistory ? 'Commit’i sil' : 'Zulayı sil'}" aria-label="${isHistory ? 'Commit’i sil' : 'Zulayı sil'}">${icon('trash-2')}</button>
      </div>`;
    }).join('')}</div>` : '<p class="empty">Bu bölümde kayıt yok.</p>';
    $('#gitBox').innerHTML = `<section class="panel content-pad" style="overflow:auto;flex:1"><div class="git-hist-head"><h3>${esc(repoInfo.branch || 'HEAD')}</h3><span class="page-pill">${entries.length} ${isHistory ? 'commit' : 'zula'}</span></div>${bulkBar}${listHtml}</section>`;
    const box = $('#gitBox');
    const selAll = box.querySelector('#gitHistSelectAll');
    if (selAll) {
      selAll.indeterminate = someSel;
      selAll.onchange = () => { if (selAll.checked) entries.forEach(e => sel.add(e.id)); else sel.clear(); gitPage(false) };
    }
    box.querySelectorAll('.git-hist-cb').forEach(cb => {
      cb.onchange = () => { if (cb.checked) sel.add(cb.value); else sel.delete(cb.value); gitPage(false) };
    });
    box.querySelectorAll('[data-git-del]').forEach(b => {
      b.onclick = () => confirmDeleteGitItems(gitTab, [b.dataset.gitDel]);
    });
    const delSel = box.querySelector('#gitHistDeleteSel');
    if (delSel) delSel.onclick = () => confirmDeleteGitItems(gitTab, [...sel]);
    const delAll = box.querySelector('#gitHistDeleteAll');
    if (delAll) delAll.onclick = () => confirmDeleteGitItems(gitTab, entries.map(e => e.id), { all: true });
    return;
  }
  const prevChangesScroll = document.querySelector('#gitBox .sc-changes-scroll')?.scrollTop || 0;
  const prevGraphScroll = document.querySelector('#gitBox .sc-graph-list')?.scrollTop || 0;
  const commitWasFocused = document.activeElement?.id === 'scCommitInput';
  const commitSelStart = commitWasFocused ? document.activeElement.selectionStart : null;
  const commitSelEnd = commitWasFocused ? document.activeElement.selectionEnd : null;
  const sidebarHtml = renderSourceControlSidebarHtml(repoInfo, {
    state: gitUiState,
    activeFile: activeGitFile,
    activeStaged: activeGitStaged,
    statBadgeHtml: (n, stg) => gitStatBadgeHtml(gitFileStat(n, stg))
  });
  $('#gitBox').innerHTML = `<div class="studio-split sc-studio-split">${sidebarHtml}<section class="panel sc-preview-panel"><div class="panel-head"><b id="gitDiffTitle" class="mono">Değişiklik önizlemesi</b></div><div class="file-preview" id="gitDiff">${gitPreview || empty('Dosya veya commit farkı', 'Değişen satırları incelemek için soldaki listeden bir dosya ya da alttaki Graph bölümünden bir commit seç.', 'git-compare')}</div></section></div>`;
  const nextChangesScroll = document.querySelector('#gitBox .sc-changes-scroll');
  if (nextChangesScroll && prevChangesScroll > 0) nextChangesScroll.scrollTop = prevChangesScroll;
  const nextGraphScroll = document.querySelector('#gitBox .sc-graph-list');
  if (nextGraphScroll && prevGraphScroll > 0) nextGraphScroll.scrollTop = prevGraphScroll;
  const commitInp = $('#scCommitInput');
  if (commitInp) {
    commitInp.oninput = e => { gitUiState.commitDraft = e.target.value };
    commitInp.onkeydown = e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleScAction('commitPrimary');
      }
    };
    if (commitWasFocused && !commitInp.disabled) {
      commitInp.focus();
      if (commitSelStart !== null && commitSelEnd !== null) commitInp.setSelectionRange(commitSelStart, commitSelEnd);
    }
  }
}

async function runScCommit(mode = 'commitPrimary') {
  const inp = $('#scCommitInput');
  const message = String(inp ? inp.value : gitUiState.commitDraft || '').trim();
  if (!message && mode !== 'commitAmend') {
    inp?.focus();
    setScBanner('error', 'Önce bir commit mesajı yaz veya "Generate" ile otomatik üret.', { autoClearMs: 4000 });
    if (page === 'git') gitPage(false);
    toast('Önce bir commit mesajı yaz veya "Generate" ile otomatik üret.');
    return;
  }
  const files = repoInfo?.files || [];
  const staged = files.filter(f => ![' ', '?', '!'].includes(f.code[0]));
  if (mode === 'commitStaged' && !staged.length) {
    setScBanner('error', 'Hazırlanmış (staged) dosya yok. Önce + ile dosya hazırla.', { autoClearMs: 4000 });
    if (page === 'git') gitPage(false);
    toast('Hazırlanmış (staged) dosya yok. Önce + ile dosya hazırla.');
    return;
  }
  const busyLabels = {
    commitPrimary: 'Commit ediliyor…',
    commitStaged: 'Hazırlananlar commit ediliyor…',
    commitAll: 'Tüm değişiklikler commit ediliyor…',
    commitAmend: 'Son commit güncelleniyor…',
    commitAndPush: 'Commit & Push yapılıyor…',
    commitAndSync: 'Commit & Sync yapılıyor…'
  };
  const run = await runWithScBusy('commit', busyLabels[mode] || 'Commit ediliyor…', async () => {
    if (mode === 'commitPrimary') return api('commit', { message, autoStage: true });
    if (mode === 'commitStaged') return api('commit', { message, autoStage: false });
    return api('gitAction', { kind: mode, message });
  }, { minMs: 260 });
  if (run.skipped) return;
  if (run.ok) {
    repoInfo = run.result;
    gitUiState.commitDraft = '';
    gitPreview = '';
    activeGitFile = '';
    const doneMsg = mode === 'commitAndPush'
      ? 'Commit oluşturuldu ve uzak depoya gönderildi.'
      : mode === 'commitAndSync'
        ? 'Commit oluşturuldu ve uzak depoyla eşitlendi.'
        : mode === 'commitAmend'
          ? 'Son commit güncellendi (amend).'
          : 'Commit başarıyla oluşturuldu.';
    setScBanner('success', doneMsg, { autoClearMs: 3600 });
    nav();
    if (page === 'git') gitPage(false);
    toast(doneMsg);
  } else {
    const msg = errorMsg(run.error);
    if (msg.includes('GIT_IDENTITY_MISSING') || /Author identity unknown|user\.email|user\.name/i.test(msg)) {
      setScBanner('error', 'Commit için Git kimliği (ad ve e-posta) gerekli.');
      if (page === 'git') gitPage(false);
      void openGitIdentityModal(message || ' güncelleme');
      return;
    }
    setScBanner('error', msg);
    if (page === 'git') gitPage(false);
    toast(msg);
  }
}

async function handleScAction(act, d = {}) {
  if (act === 'dismissStatus') {
    setScBanner('', '');
    gitPage(false);
    return;
  }
  if (act === 'toggleMoreMenu') {
    gitUiState.moreMenuOpen = !gitUiState.moreMenuOpen;
    gitUiState.commitMenuOpen = false;
    gitPage(false);
    return;
  }
  if (act === 'toggleCommitMenu') {
    gitUiState.commitMenuOpen = !gitUiState.commitMenuOpen;
    gitUiState.moreMenuOpen = false;
    gitPage(false);
    return;
  }
  gitUiState.moreMenuOpen = false;
  gitUiState.commitMenuOpen = false;

  if (act === 'toggleViewMode') { gitUiState.viewMode = gitUiState.viewMode === 'tree' ? 'list' : 'tree'; gitPage(false); return }
  if (act === 'setSort') { gitUiState.sortBy = d.sort || 'path'; gitPage(false); return }
  if (act === 'toggleChanges') { gitUiState.changesOpen = !gitUiState.changesOpen; gitPage(false); return }
  if (act === 'toggleStaged') { gitUiState.stagedOpen = !gitUiState.stagedOpen; gitPage(false); return }
  if (act === 'toggleGraph') { gitUiState.graphOpen = !gitUiState.graphOpen; gitPage(false); return }
  if (act === 'toggleGraphAuto') { gitUiState.graphAuto = !gitUiState.graphAuto; gitPage(false); return }
  if (act === 'graphGoHead') {
    const first = repoInfo?.graph?.[0];
    if (first) await handleScAction('inspectCommit', { hash: first.hash });
    document.querySelector('.sc-graph-list')?.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  if (act === 'generateMsg') {
    const run = await runWithScBusy('generate', 'Commit mesajı üretiliyor…', () => api('gitGenerateMessage', {}), { minMs: 280 });
    if (run.skipped) return;
    if (run.ok && run.result?.message) {
      gitUiState.commitDraft = run.result.message;
      gitUiState.inputFlash = true;
      clearTimeout(scFlashTimer);
      scFlashTimer = setTimeout(() => { gitUiState.inputFlash = false; }, 950);
      setScBanner('success', 'Commit mesajı otomatik üretildi.', { autoClearMs: 2800 });
      if (page === 'git') gitPage(false);
      const inp = $('#scCommitInput');
      if (inp) { inp.value = run.result.message; inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (!run.ok) {
      const msg = errorMsg(run.error);
      setScBanner('error', msg, { autoClearMs: 4200 });
      if (page === 'git') gitPage(false);
      toast(msg);
    }
    return;
  }
  if (['commitPrimary', 'commitStaged', 'commitAll', 'commitAmend', 'commitAndPush', 'commitAndSync'].includes(act)) {
    await runScCommit(act);
    return;
  }
  if (act === 'undoLastCommit') {
    const run = await runWithScBusy('undo', 'Son commit geri alınıyor…', () => api('gitAction', { kind: 'undoLastCommit' }), { minMs: 220 });
    if (run.skipped) return;
    if (run.ok) {
      repoInfo = run.result;
      setScBanner('success', 'Son commit geri alındı (değişiklikler korundu).', { autoClearMs: 3400 });
      nav(); gitPage(false); toast('Son commit geri alındı (değişiklikler korundu).');
    } else {
      setScBanner('error', errorMsg(run.error));
      gitPage(false); toast(errorMsg(run.error));
    }
    return;
  }
  if (act === 'stageAll') {
    const run = await runWithScBusy('stage', 'Tüm dosyalar hazırlanıyor…', () => api('stageAll', {}), { minMs: 180 });
    if (run.skipped) return;
    if (run.ok) {
      repoInfo = run.result;
      setScBanner('success', 'Tüm değişiklikler commit için hazırlandı.', { autoClearMs: 2400 });
      nav(); gitPage(false);
    } else {
      setScBanner('error', errorMsg(run.error));
      gitPage(false); toast(errorMsg(run.error));
    }
    return;
  }
  if (act === 'unstageAll') {
    const run = await runWithScBusy('stage', 'Hazırlananlar çıkarılıyor…', () => api('gitUnstageAll', {}), { minMs: 180 });
    if (run.skipped) return;
    if (run.ok) {
      repoInfo = run.result;
      setScBanner('success', 'Tüm dosyalar hazırlıktan çıkarıldı.', { autoClearMs: 2400 });
      nav(); gitPage(false);
    } else {
      setScBanner('error', errorMsg(run.error));
      gitPage(false); toast(errorMsg(run.error));
    }
    return;
  }
  if (act === 'openFile') {
    const name = d.name;
    if (!name) return;
    go('files');
    setTimeout(() => void file(name.replace(/\\/g, '/')), 40);
    return;
  }
  if (act === 'openAllDiff') {
    const staged = d.staged === 'true';
    if ($('#gitDiff')) $('#gitDiff').innerHTML = '<div class="sc-diff-loading"><span class="sc-spin-dot"></span><span>Değişiklik farkları yükleniyor…</span></div>';
    const out = await api('gitDiffAll', { staged });
    activeGitFile = ''; gitUiState.selectedCommit = '';
    gitPreview = `<div class="sc-diff-fade">${formatDiffHtml(out)}</div>`;
    if ($('#gitDiff')) $('#gitDiff').innerHTML = gitPreview;
    if ($('#gitDiffTitle')) $('#gitDiffTitle').innerHTML = `<span>${staged ? 'Hazırlanan tüm değişiklikler' : 'Tüm çalışma ağacı değişiklikleri'}</span>`;
    return;
  }
  if (act === 'inspectCommit') {
    const hash = d.hash;
    if (!hash) return;
    gitUiState.selectedCommit = hash;
    activeGitFile = '';
    document.querySelectorAll('#gitBox .sc-graph-row').forEach(x => x.classList.toggle('is-selected', x.dataset.hash === hash));
    document.querySelectorAll('#gitBox .sc-file-row').forEach(x => x.classList.remove('is-active'));
    if ($('#gitDiffTitle')) $('#gitDiffTitle').innerHTML = `<span>Commit · ${esc(hash)}</span>`;
    if ($('#gitDiff')) $('#gitDiff').innerHTML = '<div class="sc-diff-loading"><span class="sc-spin-dot"></span><span>Commit içeriği yükleniyor…</span></div>';
    const out = await api('gitCommitDetail', { hash });
    gitPreview = `<div class="sc-diff-fade">${formatDiffHtml(out)}</div>`;
    if ($('#gitDiff')) $('#gitDiff').innerHTML = gitPreview;
    return;
  }
  if (act === 'discardFile') {
    const name = d.name;
    if (!name) return;
    const isUntracked = d.code === '??';
    modal('Değişiklikleri geri al (Discard Changes)',
      `<div class="fields"><p><code class="mono">${esc(name)}</code> dosyasındaki ${isUntracked ? 'yeni oluşturulan içerik silinecek' : 'kaydedilmemiş değişiklikler son commit (HEAD) haline döndürülecek'}.</p><small class="muted">Bu işlem geri alınamaz.</small></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="danger">${icon('undo-2')}Değişiklikleri geri al</button>`,
      async () => {
        const run = await runWithScBusy('discard', 'Değişiklikler geri alınıyor…', () => api('gitDiscard', { name }), { minMs: 180 });
        if (run.ok) {
          repoInfo = run.result;
          if (activeGitFile === name) { activeGitFile = ''; gitPreview = '' }
          setScBanner('success', name + ' değişiklikleri geri alındı.', { autoClearMs: 3000 });
          nav(); gitPage(false); toast(name + ' değişiklikleri geri alındı.');
        } else if (!run.skipped) {
          setScBanner('error', errorMsg(run.error));
          gitPage(false); toast(errorMsg(run.error));
        }
      }, { glyph: 'undo-2' });
    return;
  }
  if (act === 'discardAll') {
    const changes = (repoInfo?.files || []).filter(f => f.code[1] !== ' ');
    if (!changes.length) return;
    modal('Tüm değişiklikleri geri al (Discard All Changes)',
      `<div class="fields"><p>Çalışma alanındaki <b>${changes.length} dosyada</b> yapılan tüm değişiklikler geri alınacak.</p><label class="checkrow"><input type="checkbox" name="includeUntracked" checked><span>Takipsiz (Untracked / U) yeni dosyaları da temizle</span></label><small class="muted">Bu işlem geri alınamaz.</small></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="danger">${icon('undo-2')}Tümünü geri al (${changes.length})</button>`,
      async f => {
        const run = await runWithScBusy('discard', 'Tüm değişiklikler geri alınıyor…', () => api('gitDiscardAll', { includeUntracked: f.has('includeUntracked') }), { minMs: 220 });
        if (run.ok) {
          repoInfo = run.result;
          activeGitFile = ''; gitPreview = '';
          setScBanner('success', 'Tüm değişiklikler geri alındı.', { autoClearMs: 3000 });
          nav(); gitPage(false); toast('Tüm değişiklikler geri alındı.');
        } else if (!run.skipped) {
          setScBanner('error', errorMsg(run.error));
          gitPage(false); toast(errorMsg(run.error));
        }
      }, { glyph: 'undo-2' });
    return;
  }
  if (['pull', 'pullRebase', 'push', 'pushForce', 'fetch', 'sync', 'stashPop', 'stashApply'].includes(act)) {
    const workingLabels = {
      pull: 'Uzak değişiklikler çekiliyor (Pull)…',
      pullRebase: 'Rebase ile çekiliyor…',
      push: 'Uzak depoya gönderiliyor (Push)…',
      pushForce: 'Force with Lease ile gönderiliyor…',
      fetch: 'Uzak depo kontrol ediliyor (Fetch)…',
      sync: 'Uzak depoyla eşitleniyor (Sync)…',
      stashPop: 'Son zula uygulanıyor…',
      stashApply: 'Son zula uygulanıyor…'
    };
    const doneLabels = {
      pull: 'Uzak değişiklikler çekildi (Pull).',
      pullRebase: 'Uzak değişiklikler rebase ile çekildi.',
      push: 'Commit’ler uzak depoya gönderildi (Push).',
      pushForce: 'Force with Lease ile gönderildi.',
      fetch: 'Uzak dal bilgileri güncellendi (Fetch).',
      sync: 'Uzak depoyla eşitlendi (Sync).',
      stashPop: 'Son zula uygulandı ve listeden çıkarıldı.',
      stashApply: 'Son zula çalışma alanına uygulandı.'
    };
    const kindMap = { pullRebase: 'pull', pushForce: 'push', stashPop: 'stash', stashApply: 'stash' };
    const run = await runWithScBusy(kindMap[act] || act, workingLabels[act] || 'Git işlemi çalışıyor…', () => api('gitAction', { kind: act }), { minMs: 260 });
    if (run.skipped) return;
    if (run.ok) {
      repoInfo = run.result;
      setScBanner('success', doneLabels[act] || 'Git işlemi tamamlandı.', { autoClearMs: 3600 });
      nav(); gitPage(false); toast(doneLabels[act] || 'Git işlemi tamamlandı.');
    } else {
      const msg = errorMsg(run.error);
      setScBanner('error', msg);
      if (page === 'git') gitPage(false);
      toast(msg);
    }
    return;
  }
  if (act === 'checkoutModal') {
    const branches = repoInfo?.branches || [];
    const cur = repoInfo?.branch || '';
    const opts = branches.map(b => `<option value="${esc(b)}" ${b === cur ? 'selected' : ''}>${esc(b)}${b === cur ? ' (aktif)' : ''}</option>`).join('');
    modal('Dal değiştir veya yeni dal oluştur (Checkout to...)',
      `<div class="fields">
        ${branches.length ? `<label class="field"><span>Mevcut yerel dalı seç</span><select name="branch">${opts}</select></label>` : ''}
        <label class="field"><span>Veya yeni dal oluşturup geç (isteğe bağlı)</span><input name="newBranch" maxlength="120" placeholder="Örn. feat/yeni-ozellik"></label>
      </div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('git-branch')}Dala geç</button>`,
      async f => {
        const nb = String(f.get('newBranch') || '').trim();
        const b = String(f.get('branch') || '').trim();
        if (nb) {
          repoInfo = await api('gitAction', { kind: 'createBranch', name: nb });
          toast(nb + ' dalı oluşturuldu ve geçildi.');
        } else if (b) {
          await api('gitCheckout', { branch: b });
          repoInfo = await api('git');
          toast(b + ' dalına geçildi.');
        }
        nav(); gitPage(false);
      }, { glyph: 'git-branch' });
    return;
  }
  if (act === 'createBranchModal' || act === 'renameBranchModal') {
    const isRename = act === 'renameBranchModal';
    modal(isRename ? 'Dalı yeniden adlandır (Rename Branch)' : 'Yeni dal oluştur (Create Branch)',
      `<div class="fields"><label class="field"><span>${isRename ? 'Yeni dal adı' : 'Dal adı'}</span><input name="name" required maxlength="120" autofocus value="${isRename ? esc(repoInfo?.branch || '') : ''}" placeholder="Örn. feat/ajan-ofisi"></label></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('git-branch')}${isRename ? 'Yeniden adlandır' : 'Oluştur ve geç'}</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        repoInfo = await api('gitAction', { kind: isRename ? 'renameBranch' : 'createBranch', name });
        nav(); gitPage(false); toast(isRename ? 'Dal adı güncellendi: ' + name : 'Yeni dal oluşturuldu: ' + name);
      }, { glyph: 'git-branch' });
    return;
  }
  if (act === 'mergeBranchModal' || act === 'deleteBranchModal') {
    const isDel = act === 'deleteBranchModal';
    const others = (repoInfo?.branches || []).filter(b => b !== repoInfo?.branch);
    if (!others.length) { toast('İşlem yapılabilecek başka yerel dal yok.'); return }
    const opts = others.map(b => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
    modal(isDel ? 'Dalı sil (Delete Branch)' : 'Dal birleştir (Merge Branch)',
      `<div class="fields"><label class="field"><span>Hedef dal</span><select name="name">${opts}</select></label>${isDel ? '<label class="checkrow"><input type="checkbox" name="force"><span>Birleşmemiş olsa bile zorla sil (-D)</span></label>' : ''}</div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="${isDel ? 'danger' : 'primary'}">${icon(isDel ? 'trash-2' : 'git-merge')}${isDel ? 'Dalı sil' : 'Birleştir'}</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        repoInfo = await api('gitAction', { kind: isDel ? 'deleteBranch' : 'mergeBranch', name, force: f.has('force') });
        nav(); gitPage(false); toast(isDel ? name + ' dalı silindi.' : name + ' dalı mevcut dala birleştirildi.');
      }, { glyph: isDel ? 'trash-2' : 'git-merge' });
    return;
  }
  if (act === 'addRemoteModal') {
    modal('Uzak depo ekle (Add Remote)',
      `<div class="fields">
        <label class="field"><span>Uzak depo adı</span><input name="name" required maxlength="80" value="origin"></label>
        <label class="field"><span>Uzak depo URL</span><input name="url" required maxlength="500" autofocus placeholder="https://github.com/kullanici/depo.git"></label>
      </div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('cloud')}Ekle</button>`,
      async f => {
        const name = String(f.get('name') || '').trim(), url = String(f.get('url') || '').trim();
        repoInfo = await api('gitAction', { kind: 'addRemote', name, url });
        gitPage(false); toast(name + ' uzak deposu eklendi.');
      }, { glyph: 'cloud' });
    return;
  }
  if (act === 'removeRemoteModal') {
    const remotes = repoInfo?.remotes || [];
    if (!remotes.length) { toast('Kayıtlı uzak depo (remote) bulunamadı.'); return }
    const opts = remotes.map(r => `<option value="${esc(r.name)}">${esc(r.name)} (${esc(r.url)})</option>`).join('');
    modal('Uzak depoyu kaldır (Remove Remote)',
      `<div class="fields"><label class="field"><span>Silinecek uzak depo</span><select name="name">${opts}</select></label></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="danger">${icon('trash-2')}Kaldır</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        repoInfo = await api('gitAction', { kind: 'removeRemote', name });
        gitPage(false); toast(name + ' uzak deposu kaldırıldı.');
      }, { glyph: 'trash-2' });
    return;
  }
  if (act === 'stashModal' || act === 'stashUntrackedModal') {
    const inc = act === 'stashUntrackedModal';
    modal(inc ? 'Takipsiz dosyalarla zulala (Stash Include Untracked)' : 'Değişiklikleri zulala (Stash Changes)',
      `<div class="fields"><label class="field"><span>Zula notu (isteğe bağlı)</span><input name="message" maxlength="240" autofocus placeholder="Örn. WIP: arayüz düzenlemesi"></label></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('archive')}Zulala</button>`,
      async f => {
        repoInfo = await api('gitAction', { kind: inc ? 'stashPushUntracked' : 'stashPush', message: String(f.get('message') || '').trim() });
        nav(); gitPage(false); toast('Değişiklikler zulaya alındı.');
      }, { glyph: 'archive' });
    return;
  }
  if (act === 'stashManage') { gitTab = 'stash'; gitPage(false); return }
  if (act === 'createTagModal') {
    modal('Etiket oluştur (Create Tag)',
      `<div class="fields">
        <label class="field"><span>Etiket adı</span><input name="name" required maxlength="120" autofocus placeholder="Örn. v1.5.1"></label>
        <label class="field"><span>Açıklama (isteğe bağlı)</span><input name="message" maxlength="400" placeholder="Sürüm notu"></label>
      </div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('tag')}Etiket oluştur</button>`,
      async f => {
        const name = String(f.get('name') || '').trim(), message = String(f.get('message') || '').trim();
        repoInfo = await api('gitAction', { kind: 'createTag', name, message });
        gitPage(false); toast(name + ' etiketi oluşturuldu.');
      }, { glyph: 'tag' });
    return;
  }
  if (act === 'deleteTagModal') {
    const tags = repoInfo?.tags || [];
    if (!tags.length) { toast('Bu depoda kayıtlı etiket (tag) yok.'); return }
    const opts = tags.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    modal('Etiket sil (Delete Tag)',
      `<div class="fields"><label class="field"><span>Silinecek etiket</span><select name="name">${opts}</select></label></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="danger">${icon('trash-2')}Etiketi sil</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        repoInfo = await api('gitAction', { kind: 'deleteTag', name });
        gitPage(false); toast(name + ' etiketi silindi.');
      }, { glyph: 'trash-2' });
    return;
  }
  if (act === 'cloneModal') {
    modal('Depo klonla (Clone Repository)',
      `<div class="fields">
        <label class="field"><span>Depo URL</span><input name="url" required maxlength="600" autofocus placeholder="https://github.com/kullanici/depo.git"></label>
        <label class="field"><span>Hedef alt klasör (isteğe bağlı)</span><input name="folder" maxlength="200" placeholder="Boş bırakılırsa depo adıyla açılır"></label>
      </div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('download')}Klonla</button>`,
      async f => {
        const url = String(f.get('url') || '').trim(), folder = String(f.get('folder') || '').trim();
        repoInfo = await api('gitAction', { kind: 'clone', url, folder });
        gitPage(false); toast('Depo klonlandı.');
      }, { glyph: 'download' });
    return;
  }
  if (act === 'showGitOutput') {
    const logs = await api('gitOutput', {});
    const rows = Array.isArray(logs) && logs.length
      ? logs.slice().reverse().map(l => `<div class="sc-out-entry${l.isErr ? ' is-err' : ''}"><div class="sc-out-cmd mono"><span>[${esc(l.time)}]</span> <b>$ ${esc(l.cmd)}</b></div>${l.text ? `<pre class="sc-out-txt mono">${esc(l.text)}</pre>` : ''}</div>`).join('')
      : '<div class="empty">Henüz kaydedilmiş Git komutu çıktısı yok.</div>';
    modal('Git Çıktısı (Git Output)', `<div class="sc-out-box">${rows}</div>`, btn('close', 'Kapat', '', 'mini'), null, { glyph: 'terminal' });
  }
}
function endTermUI() { terminalWorkspace.reset() }
window.katman.onTerminal(({ id, data }) => { if (page === 'operations' && id.startsWith('op-')) refreshOperationLogs(); terminalWorkspace.onData({ id, data }) });
function engineUpdates() { return Object.entries(s.engines).filter(([, engine]) => engine.installed && engine.availableUpdate) }
const feedKey = e => e?.id || `${e?.time || 0}:${e?.type || ''}:${e?.title || ''}`;
const selectedNotifs = new Set();
const selectedInbox = new Set();
function notifications() {
  const updates = engineUpdates();
  const appUp = s.appUpdate?.available ? s.appUpdate : null;
  if (appUp?.key) localStorage.setItem('katmanUpdateSeen', appUp.key);
  for (const [key, engine] of updates) localStorage.setItem('update:' + key, engine.availableUpdate);
  localStorage.setItem('notices:' + s.project, Date.now()); nav();
  const notifTypes = ['done', 'question', 'error'];
  const allNotifs = s.feed.filter(e => notifTypes.includes(e.type));
  const shown = allNotifs.slice(-35).reverse();
  const shownKeys = shown.map(feedKey);
  const validSet = new Set(allNotifs.map(feedKey));
  for (const k of [...selectedNotifs]) if (!validSet.has(k)) selectedNotifs.delete(k);
  const allSel = shownKeys.length > 0 && shownKeys.every(k => selectedNotifs.has(k));
  const someSel = shownKeys.some(k => selectedNotifs.has(k)) && !allSel;
  const cards = updates.map(([key, engine]) => '<div class="notif-card"><div class="feedrow">' + mark(key) + '<div class="grow"><b>' + esc(registry[key].name) + ' güncellemesi</b><small class="mono">' + esc(engine.version) + ' → ' + esc(engine.availableUpdate) + '</small></div>' + command(key, 'update', 'Güncelle', 'primary mini') + '</div></div>').join('');
  const bulkBar = allNotifs.length ? `<div class="feed-bulk-bar">
    <label class="record-select-all"><input type="checkbox" id="notifSelectAll" ${allSel ? 'checked' : ''} aria-label="Tüm bildirimleri seç"><span>Tümünü seç</span></label>
    <div class="feed-bulk-acts">
      ${selectedNotifs.size ? `<button type="button" class="mini danger" id="notifDeleteSel">${icon('trash-2')}Seçilileri sil (${selectedNotifs.size})</button>` : ''}
      <button type="button" class="mini subtle-danger" id="notifDeleteAll">${icon('trash-2')}Tümünü sil (${allNotifs.length})</button>
    </div>
  </div>`: '';
  const activity = shown.map(e => {
    const key = feedKey(e);
    const checked = selectedNotifs.has(key);
    const task = s.tasks.find(t => t.id === e.task);
    const decision = e.type === 'question' && s.decisions.find(d => d.task === e.task && d.status === 'Yanıt bekleniyor');
    const report = e.type === 'done' && s.reports.find(r => r.task === e.task);
    const open = decision ? btn('answer', 'Yanıtla', 'reply', 'mini primary', idAttr(decision.id)) : report ? btn('report', 'Raporu aç', 'notebook-text', 'mini', idAttr(report.id)) : task ? btn('task', 'Görevi aç', 'list-todo', 'mini', idAttr(task.id)) : '';
    return `<div class="notif-card${checked ? ' is-selected' : ''}" data-feed-key="${esc(key)}">
      <div class="notif-card-row">
        <label class="record-check" title="Toplu silme için seç"><input type="checkbox" class="notif-cb" value="${esc(key)}" ${checked ? 'checked' : ''} aria-label="${esc(e.title || 'Bildirim')} seç"></label>
        <div class="grow">${feedRows([e])}</div>
        <button type="button" class="icon-btn feed-del-btn" data-notif-del="${esc(key)}" title="Bildirimi sil" aria-label="Bildirimi sil">${icon('trash-2')}</button>
      </div>
      ${open ? '<div class="notif-card-foot">' + open + '</div>' : ''}
    </div>`;
  }).join('');
  const appUpdateCard = appUp
    ? `<div class="notif-card"><div class="feedrow"><div class="event-icon">${icon('arrow-up-circle')}</div><div class="grow"><b>Katman yeni sürümü hazır</b><small class="mono">v${esc(appUp.currentVersion || s.appVersion || '')} → ${esc(appUp.label || ('v' + appUp.version))}</small></div>${btn('installAppUpdate', 'Şimdi güncelle', 'download', 'primary mini')}</div></div>`
    : '<small class="muted">Katman güncel (v' + esc(s.appVersion || '') + ').</small>';
  modal('Bildirimler', `<div class="fields">
    <section class="notif-section"><div class="notif-section-head"><span>Katman uygulaması</span><span>${appUp ? 1 : 0}</span></div>${appUpdateCard}</section>
    <section class="notif-section"><div class="notif-section-head"><span>Motor güncellemeleri</span><span>${updates.length}</span></div>${cards || '<small class="muted">Yeni sürüm bildirimi yok.</small>'}</section>
    <section class="notif-section"><div class="notif-section-head"><span>Proje bildirimleri</span><span>${allNotifs.length}</span></div>${bulkBar}${activity || '<small class="muted">Bu projede henüz bildirim yok.</small>'}</section>
  </div>`, btn('close', 'Kapat'), null, { kind: 'notifications', glyph: 'bell' });
  const body = $('#modalBody');
  const selAll = body?.querySelector('#notifSelectAll');
  if (selAll) {
    selAll.indeterminate = someSel;
    selAll.onchange = () => { if (selAll.checked) shownKeys.forEach(k => selectedNotifs.add(k)); else shownKeys.forEach(k => selectedNotifs.delete(k)); notifications() };
  }
  body?.querySelectorAll('.notif-cb').forEach(cb => {
    cb.onchange = () => { if (cb.checked) selectedNotifs.add(cb.value); else selectedNotifs.delete(cb.value); notifications() };
  });
  body?.querySelectorAll('[data-notif-del]').forEach(b => {
    b.onclick = async () => {
      const key = b.dataset.notifDel;
      try { apply(await api('deleteFeed', { ids: [key] })); selectedNotifs.delete(key); toast('Bildirim silindi.'); notifications() } catch (err) { toast(errorMsg(err)) }
    };
  });
  const delSel = body?.querySelector('#notifDeleteSel');
  if (delSel) delSel.onclick = async () => {
    const ids = [...selectedNotifs]; if (!ids.length) return;
    try { apply(await api('deleteFeed', { ids })); selectedNotifs.clear(); toast(ids.length + ' bildirim silindi.'); notifications() } catch (err) { toast(errorMsg(err)) }
  };
  const delAll = body?.querySelector('#notifDeleteAll');
  if (delAll) delAll.onclick = async () => {
    try { apply(await api('deleteFeed', { all: true, types: notifTypes })); selectedNotifs.clear(); toast('Tüm proje bildirimleri silindi.'); notifications() } catch (err) { toast(errorMsg(err)) }
  };
}
function displayInbox() {
  feedSeen = Date.now(); localStorage.setItem('seen', feedSeen); nav();
  const total = s.feed.length;
  const shown = s.feed.slice(-100).reverse();
  const shownKeys = shown.map(feedKey);
  const validSet = new Set(s.feed.map(feedKey));
  for (const k of [...selectedInbox]) if (!validSet.has(k)) selectedInbox.delete(k);
  const allSel = shownKeys.length > 0 && shownKeys.every(k => selectedInbox.has(k));
  const someSel = shownKeys.some(k => selectedInbox.has(k)) && !allSel;
  const bulkBar = total ? `<div class="feed-bulk-bar">
    <label class="record-select-all"><input type="checkbox" id="inboxSelectAll" ${allSel ? 'checked' : ''} aria-label="Tüm çalışma akışını seç"><span>Tümünü seç</span></label>
    <div class="feed-bulk-acts">
      ${selectedInbox.size ? `<button type="button" class="mini danger" id="inboxDeleteSel">${icon('trash-2')}Seçilileri sil (${selectedInbox.size})</button>` : ''}
      <button type="button" class="mini subtle-danger" id="inboxDeleteAll">${icon('trash-2')}Tümünü sil (${total})</button>
    </div>
  </div>`: '';
  const rows = shown.length ? `<div class="inbox-list">${shown.map(e => {
    const key = feedKey(e);
    const checked = selectedInbox.has(key);
    return `<div class="inbox-row${checked ? ' is-selected' : ''}" data-feed-key="${esc(key)}">
      <label class="record-check" title="Toplu silme için seç"><input type="checkbox" class="inbox-cb" value="${esc(key)}" ${checked ? 'checked' : ''} aria-label="${esc(e.title || 'Kayıt')} seç"></label>
      <div class="grow">${feedRows([e])}</div>
      <button type="button" class="icon-btn feed-del-btn" data-inbox-del="${esc(key)}" title="Kaydı sil" aria-label="Kaydı sil">${icon('trash-2')}</button>
    </div>`;
  }).join('')}</div>` : feedRows([]);
  modal('Çalışma akışı', `<div class="fields">${bulkBar}${rows}</div>`, btn('close', 'Kapat'), null, { kind: 'inbox', glyph: 'activity' });
  const body = $('#modalBody');
  const selAll = body?.querySelector('#inboxSelectAll');
  if (selAll) {
    selAll.indeterminate = someSel;
    selAll.onchange = () => { if (selAll.checked) shownKeys.forEach(k => selectedInbox.add(k)); else shownKeys.forEach(k => selectedInbox.delete(k)); displayInbox() };
  }
  body?.querySelectorAll('.inbox-cb').forEach(cb => {
    cb.onchange = () => { if (cb.checked) selectedInbox.add(cb.value); else selectedInbox.delete(cb.value); displayInbox() };
  });
  body?.querySelectorAll('[data-inbox-del]').forEach(b => {
    b.onclick = async () => {
      const key = b.dataset.inboxDel;
      try { apply(await api('deleteFeed', { ids: [key] })); selectedInbox.delete(key); toast('Akış kaydı silindi.'); displayInbox() } catch (err) { toast(errorMsg(err)) }
    };
  });
  const delSel = body?.querySelector('#inboxDeleteSel');
  if (delSel) delSel.onclick = async () => {
    const ids = [...selectedInbox]; if (!ids.length) return;
    try { apply(await api('deleteFeed', { ids })); selectedInbox.clear(); toast(ids.length + ' akış kaydı silindi.'); displayInbox() } catch (err) { toast(errorMsg(err)) }
  };
  const delAll = body?.querySelector('#inboxDeleteAll');
  if (delAll) delAll.onclick = async () => {
    try { apply(await api('deleteFeed', { all: true })); selectedInbox.clear(); toast('Tüm çalışma akışı silindi.'); displayInbox() } catch (err) { toast(errorMsg(err)) }
  };
}
function confirmPublish(k, kind) {
  const publish = kind === 'publish'; modal(publish ? 'Özel GitHub deposu yayımla' : 'Uzak depoya gönder', `<div class="bodytext">${publish ? 'Seçili proje için GitHub hesabında özel depo oluşturulacak ve commit’ler gönderilecek.' : 'Seçili dalın commit’leri yapılandırılmış uzak depoya gönderilecek.'}</div><p class="info-text" style="margin-top:10px">${esc(s.project)}</p>`, btn('close', 'Vazgeç') + btn('launchCommand', publish ? 'Depo yayımla' : 'Push', 'upload', 'primary', `data-engine="${k}" data-kind="${kind}"`));
}
async function dispatch(action, d) {
  const id = d.id;
  if (action === 'roomTeam') { selectedTeam = id; return office() }
  if (action === 'roomAdd' || action === 'team' && !id) return setupTeam(s, floor, apply);
  if (action === 'confirmDeleteAgent' || action === 'confirmDeleteTeam') {
    const isAgent = action === 'confirmDeleteAgent';
    const entry = (isAgent ? s.agents : s.teams).find(item => item.id === id); if (!entry) return;
    const teams = isAgent ? s.teams.filter(t => t.members.includes(id)) : [];
    const inGlobalTeam = isAgent && s.teams.some(t => t.scope === 'global' && t.members.includes(id));
    const canProjectOnly = isAgent && entry.scope === 'global' && !inGlobalTeam;
    const assignments = teams.filter(t => t.lead === id).map(t => {
      if (t.members.length === 1) return '<label class="checkrow"><input type="checkbox" name="emptyTeam" value="' + esc(t.id) + '" checked required> ' + esc(t.name) + ' tek üyeli. Takımı da sil.</label>';
      const candidates = s.agents.filter(a => a.id !== id && a.enabled && t.members.includes(a.id));
      return '<label class="field">' + esc(t.name) + ' için yeni lider<select name="lead:' + esc(t.id) + '" required>' + option('', 'Lider seç') + candidates.map(a => option(a.id, a.name)).join('') + '</select></label>';
    }).join('');
    const scopeChoices = canProjectOnly
      ? '<div class="fields" style="gap:8px;margin-top:4px">'
      + '<label class="checkrow"><input type="radio" name="deleteScope" value="project" checked><span><b>Yalnız bu projeden kaldır</b><small style="display:block">Diğer projelerdeki profil ve takımlar korunur.</small></span></label>'
      + '<label class="checkrow"><input type="radio" name="deleteScope" value="global"><span><b>Tüm projelerden kalıcı sil</b><small style="display:block">Başka projelerde lider olduğu takımlarda lider otomatik devredilir veya tek üyeli takım kaldırılır.</small></span></label>'
      + '</div>'
      : '';
    const scope = !canProjectOnly && entry.scope === 'global' ? ' Tüm projeler etkilenir.' : '';
    const message = isAgent
      ? (canProjectOnly ? 'Bu ajan tüm projelerde paylaşılan (Global) bir profil.' : 'Ajan profili silinecek ve takım üyelikleri kaldırılacak.')
      : 'Takım silinecek. Ajan profilleri kullanılabilir kalacak.';
    const affected = teams.length ? '<small>Etkilenen takımlar · ' + esc(teams.map(t => t.name).join(', ')) + '</small>' : '';
    modal(isAgent ? 'Ajanı sil' : 'Takımı sil',
      '<div class="fields"><h3>' + esc(entry.name) + '</h3><p>' + message + scope + '</p>' + scopeChoices + affected + assignments + '<small>Mevcut görev kartları ve raporlar saklanır.</small></div>',
      btn(isAgent ? 'agent' : 'team', 'Vazgeç', '', 'mini', idAttr(id)) + '<button type="submit" class="danger">' + (isAgent ? 'Ajanı sil' : 'Takımı sil') + '</button>',
      async data => {
        const leaders = Object.fromEntries([...data].filter(([key]) => key.startsWith('lead:')).map(([key, value]) => [key.slice(5), value]));
        const delMode = data.get('deleteScope') || 'global';
        apply(await api(isAgent ? 'deleteAgent' : 'deleteTeam', { id, ...(isAgent ? { mode: delMode } : {}), leaders, removeTeams: data.getAll('emptyTeam') }));
      }, { glyph: 'trash-2' });
    return;
  }
  if (action === 'teamOverview' || (action === 'team' && id)) { const team = s.teams.find(t => t.id === id); if (team) return teamOverview(s, team, apply) }
  if (action === 'teamRebuild') { const team = s.teams.find(t => t.id === id); if (team) return setupTeam(s, team.floor || floor, apply, team) }
  if (action === 'floorMenu') { modal('Ofis katları', '<div class="fields">' + s.floors.map((n, i) => '<div class="floor-row"><span class="floor-num">' + String(i + 1).padStart(2, '0') + '</span><div class="grow"><b>' + esc(n) + '</b><small>' + s.agents.filter(a => a.floor === i + 1).length + ' / 40 ajan</small></div>' + btn('chooseFloor', 'Aç', '', 'mini', 'data-id="' + (i + 1) + '"') + btn('renameFloor', '', 'pencil', 'icon-btn', 'aria-label="Kat adını düzenle" ' + idAttr(i + 1)) + (s.floors.length > 1 ? btn('removeFloor', '', 'trash-2', 'icon-btn danger', 'aria-label="Katı sil" data-id="' + (i + 1) + '"') : '') + '</div>').join('') + '</div>', btn('floor', 'Kat ekle', 'plus')); return }
  if (action === 'renameFloor') return modal('Kat adını düzenle', '<label class="field">Kat adı<input name="name" maxlength="40" required autofocus value="' + esc(s.floors[Number(id) - 1]) + '"></label>', '<button class="primary">Kaydet</button>', async f => apply(await api('renameFloor', { floor: Number(id), name: f.get('name') })));
  if (action === 'chooseFloor') { focusedAgent = ''; scene?.view(mode); floor = Number(id); $('#modal').close(); return office() }
  if (action === 'removeFloor') { const n = Number(id), people = s.agents.filter(a => a.floor === n); modal('Kat silinsin mi?', esc(s.floors[n - 1]) + ' ofisten kaldırılacak.' + (people.length ? '<label class="field">Bu kattaki ajanları taşı<select name="to" required>' + s.floors.flatMap((v, i) => i + 1 !== n && s.agents.filter(a => a.floor === i + 1).length + people.length <= 40 ? [option(i + 1, v)] : []).join('') + '</select></label>' : ''), '<button class="danger" type="submit">Katı sil</button>', async f => { apply(await api('removeFloor', { floor: n, to: Number(f.get('to')) })) }); return }
  if (action === 'close') return $('#modal').close();
  if (action === 'jobControl') {
    const ask = { stop: ' işi durdurulsun mu? Lider kurtarma turunda karar verir.', retry: ' işi baştan yeniden başlatılsın mı?', skip: ' işi atlansın mı? Ekip bu iş olmadan devam eder.' }[d.op];
    if (!ask || !confirm(d.job + ask)) return;
    apply(await api('jobControl', { task: id, job: d.job, action: d.op })); toast('İşleme alındı: ' + d.job); return;
  }
  if (action === 'planApprove') { const d = s.decisions.find(x => x.id === id && x.kind === 'plan' && x.status === 'Onay bekliyor'); if (d) apply(await api('planReview', { decision: d.id, task: d.task, action: 'approve' })); return }
  if (action === 'planSoloLead') { const d = s.decisions.find(x => x.id === id && x.kind === 'plan' && x.status === 'Onay bekliyor'); if (d) { apply(await api('planReview', { decision: d.id, task: d.task, action: 'solo' })); toast('Görev lidere tek başına devredildi.') } return }
  if (action === 'planSoloLead') { const d = s.decisions.find(x => x.id === id && x.kind === 'plan' && x.status === 'Onay bekliyor'); if (d) { apply(await api('planReview', { decision: d.id, task: d.task, action: 'solo' })); toast('Lider görevi tek başına yürütüyor.'); } return }
  if (action === 'report') {
    const r = s.reports.find(x => x.id === id);
    if (!r) return;
    if ($('#modal')?.open) $('#modal').close();
    const author = s.agents.find(a => a.id === r.agent);
    getDocReader().open({
      id: 'report:' + r.id,
      tabLabel: (r.title || 'Teslim Raporu').slice(0, 30),
      title: r.title || 'Teslim Raporu',
      crumb: `Raporlar / ${r.title || 'Teslim Raporu'}`,
      subtitle: `${author ? author.name + ' · ' : ''}${stamp(r.time)}`,
      kind: 'report',
      text: r.text || '',
      metaBadges: [
        author ? author.name : null,
        stamp(r.time),
        r.files?.length ? `${r.files.length} dosya` : null
      ].filter(Boolean),
      editedFiles: r.files || [],
      footerActions: [
        { action: 'deleteRecord', id: r.id, kind: 'reports', label: 'Raporu sil', ico: 'trash-2', cls: 'mini danger', closeAfter: true }
      ]
    });
    return;
  }
  if (action === 'openDocFile') {
    const rel = d.rel || d.name || d.path || '';
    if (rel) void getDocReader().openFile(rel);
    return;
  }
  if (action === 'openPlanReader') {
    const planDec = s.decisions.find(x => x.id === id && x.kind === 'plan');
    if (!planDec) return;
    const author = s.agents.find(a => a.id === planDec.agent);
    const pending = planDec.status === 'Onay bekliyor';
    getDocReader().open({
      id: 'plan:' + planDec.id,
      tabLabel: (planDec.title || 'Ekip Planı').slice(0, 30),
      title: planDec.title || 'Ekip Çalışma Planı',
      crumb: `Ekip Planı / ${planDec.title || 'Plan'}`,
      subtitle: `${author?.name || 'Takım Lideri'} · ${(planDec.jobs || []).length} adım · ${planDec.status || ''}`,
      kind: 'plan',
      text: buildPlanMarkdown(planDec, s),
      metaBadges: [
        author ? 'Lider: ' + author.name : 'Takım Lideri',
        `${(planDec.jobs || []).length} adım`,
        planDec.status || 'Onay bekliyor'
      ],
      footerNote: pending ? 'Planı inceledikten sonra doğrudan buradan onaylayabilir veya düzenleyebilirsin.' : '',
      footerActions: pending ? [
        { action: 'planReject', id: planDec.id, label: 'Reddet', ico: 'x', cls: 'mini', closeAfter: true },
        { action: 'planSoloLead', id: planDec.id, label: 'Sen tek başına yap', ico: 'user-check', cls: 'mini', closeAfter: true },
        { action: 'plan', id: planDec.id, label: 'Düzenle', ico: 'pencil', cls: 'mini', closeAfter: true },
        { action: 'planApprove', id: planDec.id, label: 'Onayla ve başlat', ico: 'check', cls: 'mini primary', closeAfter: true }
      ] : []
    });
    return;
  }
  if (action === 'openAgentReplyReader') {
    const m = s.messages.find(v => v.id === id);
    if (!m?.text) return;
    const agent = s.agents.find(a => a.id === m.who);
    const team = s.teams.find(t => t.id === m.target);
    const taskObj = m.task ? s.tasks.find(t => t.id === m.task) : null;
    const whoName = agent ? (team ? `${memberDisplay(s, agent, team).roleTop} · ${agent.name}` : agent.name) : 'Ajan';
    const scopeName = team ? team.name : (agent?.name || 'Sohbet');
    getDocReader().open({
      id: 'agent-reply:' + m.id,
      tabLabel: (taskObj?.title || whoName).slice(0, 30),
      title: taskObj?.title || `${whoName} Raporu`,
      crumb: `${team ? 'Ekip' : 'Ajan'} / ${scopeName} / ${whoName}`,
      subtitle: `${whoName} · ${stamp(m.time)}`,
      kind: 'report',
      text: m.text,
      metaBadges: [
        whoName,
        agent ? (registry[agent.engine]?.name || agent.engine) : null,
        agent?.model || null,
        stamp(m.time)
      ].filter(Boolean),
      editedFiles: taskObj?.edited || []
    });
    return;
  }
  if (action === 'openNormalReplyReader') {
    const nc = (s.normalChats || []).find(c => c.id === id);
    const m = nc?.messages?.find(x => x.id === d.message);
    if (!nc || !m?.text) return;
    const prov = registry[m.engine || nc.engine]?.name || m.engine || nc.engine || 'CLI';
    getDocReader().open({
      id: 'normal-reply:' + nc.id + ':' + m.id,
      tabLabel: (nc.title || prov).slice(0, 30),
      title: nc.title || `${prov} Yanıtı`,
      crumb: `Normal CLI / ${nc.title || 'Sohbet'} / Yanıt`,
      subtitle: `${prov}${m.model || nc.model ? ' · ' + (m.model || nc.model) : ''}${m.effort ? ' · ' + m.effort : ''} · ${stamp(m.time)}`,
      kind: 'report',
      text: m.text,
      metaBadges: [
        prov,
        m.model || nc.model || null,
        m.effort || null,
        stamp(m.time)
      ].filter(Boolean),
      editedFiles: m.edited || []
    });
    return;
  }
  if (['agent', 'role', 'team', 'floor', 'task', 'answer', 'plan', 'planReject', 'leaderNote'].includes(action)) return forms(action, s, id, floor, { after: () => { floor = s.floors.length + 1 } });
  if (action === 'taskInLane') return forms('task', s, null, floor, { status: d.status });
  if (action === 'boardClearSearch') { boardQuery = ''; board(); $('#boardSearch')?.focus(); return }
  if (action === 'boardSelectMode') { boardUi.selectMode = true; board(); return }
  if (action === 'boardSelectClose') { resetBoardSelection(); board(); return }
  if (action === 'boardSelectAll') {
    const items = visibleBoardTasks();
    boardUi.selected.clear();
    for (const t of items) boardUi.selected.add(t.id);
    if (items.length) boardUi.selectMode = true;
    board();
    return;
  }
  if (action === 'boardClearSelection') { boardUi.selected.clear(); board(); return }
  if (action === 'boardMergeSelected') { openBoardMergeModal(); return }
  if (action === 'boardGroupCreate') { openBoardGroupCreateModal(); return }
  if (action === 'boardGroupSelected') {
    const visibleIds = new Set(visibleBoardTasks().map(t => t.id));
    const ids = [...boardUi.selected].filter(cid => visibleIds.has(cid));
    if (!ids.length) { toast('Önce gruplanacak kartları seç.'); return; }
    openBoardGroupMoveModal(ids);
    return;
  }
  if (action === 'taskGroupMove') {
    const t = (s?.tasks || []).find(x => x.id === id);
    if (!t) return;
    openBoardGroupMoveModal([t.id], t.title || '');
    return;
  }
  if (action === 'boardGroupToggle') {
    try {
      const res = await api('taskGroupToggle', { id, lane: d.lane || '' });
      if (res?.state) apply(res.state);
      if (page === 'tasks') board();
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'boardGroupSelect') {
    const laneName = d.lane || '';
    const items = visibleBoardTasks().filter(t => t.groupId === id && (!laneName || t.status === laneName));
    if (!items.length) return;
    const allIn = items.every(t => boardUi.selected.has(t.id));
    boardUi.selectMode = true;
    for (const t of items) {
      if (allIn) boardUi.selected.delete(t.id);
      else boardUi.selected.add(t.id);
    }
    board();
    return;
  }
  if (action === 'boardGroupRename') { openBoardGroupRenameModal(id); return }
  if (action === 'boardGroupDelete') { openBoardGroupDeleteModal(id); return }
  if (action === 'boardTransferSelected') { openBoardBulkTransferModal(); return }
  if (action === 'boardMoveSelected') { openBoardBulkMoveModal(); return }
  if (action === 'boardAutopilotOpen') {
    openBoardAutopilotModal({
      getState: () => s,
      api,
      apply,
      toast,
      errorMsg,
      onGoToChat: async (taskId) => {
        const task = (s.tasks || []).find(x => x.id === taskId);
        if (!task) return;
        const link = resolveTaskChatTarget(s, task);
        if (!link.exists) { toast(link.reason || 'Oturum silinmiştir.'); return }
        await openSession(link.target, link.sessionId);
      }
    });
    return;
  }
  if (action === 'boardDeleteSelected') { openBoardBulkDeleteModal(); return }
  if (action === 'taskPin') {
    try { apply(await api('pinTask', { id })) } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'taskMarkDone') {
    try { apply(await api('taskMarkExternalDone', { id, status: 'Bitti' })); toast('Kart "Bitti" olarak işaretlendi.') } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'laneAdd' || action === 'laneRename') {
    const palette = ['#7dd3fc', '#c084fc', '#fbbf24', '#34d399', '#f472b6', '#fb923c', '#93c5fd', '#d2f47a'];
    const existing = action === 'laneRename' ? (s.customLanes || []).find(l => l.id === id) : null;
    if (action === 'laneRename' && !existing) return;
    const defColor = existing?.color || palette[(s.customLanes?.length || 0) % palette.length];
    const swatches = palette.map(c => `<label class="lane-color-opt"><input type="radio" name="color" value="${c}" ${c === defColor ? 'checked' : ''}><span style="--sw:${c}"></span></label>`).join('');
    modal(
      existing ? 'Özel sütunu düzenle' : 'Yeni görev sütunu ekle',
      `<div class="fields">
        <label class="field"><span>Sütun adı <small>(ör. Yarın bakılacak, Fikirler, İnceleme)</small></span><input name="name" required maxlength="40" autofocus value="${esc(existing?.name || '')}" placeholder="Yarın bakılacak"></label>
        <div class="field"><span>Vurgu rengi</span><div class="lane-color-swatches">${swatches}</div></div>
      </div>`,
      btn('close', 'Vazgeç') + `<button type="submit" class="primary">${icon(existing ? 'save' : 'plus')}${existing ? 'Kaydet' : 'Sütun ekle'}</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        const color = String(f.get('color') || defColor);
        apply(await api(existing ? 'laneRename' : 'laneAdd', existing ? { id: existing.id, name, color } : { name, color }));
        toast(existing ? `Sütun güncellendi: ${name}` : `Yeni sütun eklendi: ${name}`);
        requestAnimationFrame(() => {
          const g = $('.lanegrid');
          if (!existing && g) g.scrollTo({ left: g.scrollWidth, behavior: 'smooth' });
        });
      },
      { glyph: 'columns-3' }
    );
    return;
  }
  if (action === 'laneDelete') {
    const existing = (s.customLanes || []).find(l => l.id === id);
    if (!existing) return;
    const count = (s.tasks || []).filter(t => t.status === existing.name).length;
    modal(
      'Özel sütunu kaldır',
      `<div class="bodytext"><b>${esc(existing.name)}</b> sütunu kaldırılacak.${count ? ` İçindeki <b>${count} kart</b> kaybolmaz, otomatik olarak <b>Yapılacak</b> sütununa taşınır.` : ''}</div>`,
      btn('close', 'Vazgeç') + `<button type="submit" class="danger">${icon('trash-2')}Sütunu kaldır</button>`,
      async () => {
        apply(await api('laneDelete', { id: existing.id }));
        toast(`"${existing.name}" sütunu kaldırıldı.`);
      },
      { glyph: 'trash-2' }
    );
    return;
  }
  if (action === 'laneMoveLeft' || action === 'laneMoveRight') {
    try { apply(await api('laneReorder', { id, dir: action === 'laneMoveLeft' ? 'left' : 'right' })) } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'taskGoToChat') {
    const task = (s.tasks || []).find(x => x.id === id);
    if (!task) return;
    const link = resolveTaskChatTarget(s, task);
    if (!link.exists) {
      toast(link.reason || 'Oturum silinmiştir.');
      return;
    }
    await openSession(link.target, link.sessionId);
    if (link.anchorId) {
      const scrollToAnchor = (attempt = 0) => {
        const logEl = $('#chatLog');
        const anchor = logEl?.querySelector(`[data-turn-anchor="${CSS.escape(link.anchorId)}"]`);
        if (anchor) {
          chatScrollCtrl?.unpin();
          anchor.scrollIntoView({ behavior: 'smooth', block: 'center' });
          anchor.classList.remove('is-turn-flash');
          void anchor.offsetWidth;
          anchor.classList.add('is-turn-flash');
          setTimeout(() => anchor.classList.remove('is-turn-flash'), 1400);
          return;
        }
        if (attempt < 4) requestAnimationFrame(() => scrollToAnchor(attempt + 1));
      };
      requestAnimationFrame(() => scrollToAnchor(0));
    }
    return;
  }
  if (action === 'assignedTask') { if (s.teams.find(t => t.id === id)?.workspace) apply(await api('openTeamProject', { id })); return forms('task', s, null, floor, { target: id }) }
  if (action === 'inspect') return inspectAgent(id);
  if (action === 'notifications') return notifications();
  if (action === 'installAppUpdate') {
    return showAppUpdate();
  }
  if (action === 'inbox') return displayInbox();
  if (action === 'scan') { await api('scan'); toast('Yerel motorlar ve model listeleri taranıyor.'); return }
  if (action === 'decisionFilter') { decisionFilter = id || 'all'; return records() }
  if (action === 'gitIdentity') return void openGitIdentityModal('');
  if (action === 'deleteRecord') {
    const isReport = (d.kind || page) === 'reports', bucket = isReport ? 'reports' : 'decisions';
    const item = (isReport ? s.reports : s.decisions).find(x => x.id === id);
    if (!item) return;
    modal(isReport ? 'Raporu sil' : 'Kararı sil',
      `<div class="fields"><h3>${esc(item.title || 'Kayıt')}</h3><p>${isReport ? 'Bu rapor kalıcı olarak silinecek.' : 'Bu karar kaydı kalıcı olarak silinecek.'}</p></div>`,
      btn('close', 'Vazgeç', '', 'mini') + '<button type="submit" class="danger">' + icon('trash-2') + 'Sil</button>',
      async () => {
        try {
          apply(await api(isReport ? 'deleteReports' : 'deleteDecisions', { ids: [id] }));
          selectedRecords[bucket].delete(id);
          toast(isReport ? 'Rapor silindi.' : 'Karar silindi.');
        } catch (err) { toast(errorMsg(err)) }
      }, { glyph: 'trash-2' });
    return;
  }
  if (action === 'deleteSelectedRecords') {
    const isReport = (d.kind || page) === 'reports', bucket = isReport ? 'reports' : 'decisions';
    const ids = [...selectedRecords[bucket]];
    if (!ids.length) return;
    modal(isReport ? 'Seçili raporları sil' : 'Seçili kararları sil',
      `<div class="fields"><p>Seçili <b>${ids.length}</b> ${isReport ? 'rapor' : 'karar'} kalıcı olarak silinecek.${!isReport ? ' Aktif görevde yanıt bekleyen kararlar korunur.' : ''}</p></div>`,
      btn('close', 'Vazgeç', '', 'mini') + '<button type="submit" class="danger">' + icon('trash-2') + 'Seçilileri sil (' + ids.length + ')</button>',
      async () => {
        try {
          apply(await api(isReport ? 'deleteReports' : 'deleteDecisions', { ids }));
          for (const x of ids) selectedRecords[bucket].delete(x);
          toast(ids.length + (isReport ? ' rapor silindi.' : ' karar silindi.'));
        } catch (err) { toast(errorMsg(err)) }
      }, { glyph: 'trash-2' });
    return;
  }
  if (action === 'deleteAllRecords') {
    const isReport = (d.kind || page) === 'reports', bucket = isReport ? 'reports' : 'decisions';
    const { all, items } = recordItems(isReport);
    const filtered = items.length !== all.length;
    const ids = items.map(x => x.id);
    if (!ids.length) return;
    const count = ids.length;
    modal(isReport ? (filtered ? 'Listelenen raporları sil' : 'Tüm raporları sil') : (filtered ? 'Listelenen kararları sil' : 'Tüm kararları sil'),
      `<div class="fields"><p>${filtered ? 'Filtrelenen' : 'Tüm'} <b>${count}</b> ${isReport ? 'rapor' : 'karar'} kalıcı olarak silinecek.${!isReport ? ' Aktif görevde yanıt bekleyen kararlar korunur.' : ''}</p></div>`,
      btn('close', 'Vazgeç', '', 'mini') + '<button type="submit" class="danger">' + icon('trash-2') + 'Tümünü sil (' + count + ')</button>',
      async () => {
        try {
          apply(await api(isReport ? 'deleteReports' : 'deleteDecisions', filtered ? { ids } : { all: true }));
          selectedRecords[bucket].clear();
          toast(count + (isReport ? ' rapor silindi.' : ' karar silindi.'));
        } catch (err) { toast(errorMsg(err)) }
      }, { glyph: 'trash-2' });
    return;
  }
  if (action === 'setup') { apply(await api('setup')); return }
  if (action === 'setupReopen' && s.setup) {
    onboardingReopened = true;
    onboardingStep = 0;
    return go('office');
  }
  if (action === 'setupExit' && onboardingReopened) {
    onboardingReopened = false;
    return go('motors');
  }
  if (action === 'setupBack') { onboardingStep = Math.max(0, onboardingStep - 1); return renderOnboarding(); }
  if (action === 'setupNext') {
    if (onboardingStep === 4) {
      const themeButton = $('[data-tools="applyTheme"]');
      if (themeButton && !themeButton.disabled) await applyThemePreview(themeButton);
      if (onboardingReopened) {
        onboardingReopened = false;
        return go('motors');
      }
      apply(await api('setup'));
      return;
    }
    onboardingStep++;
    renderOnboarding();
    if (onboardingStep === 1 && !s.scanning) void api('scan').catch(error => toast(errorMsg(error)));
    return;
  }
  if (action === 'setupGitHubOpen') return showGitHubSetup();
  if (['setupGitHubList', 'setupGitHubLink', 'setupGitHubCreate'].includes(action)) {
    const inDialog = $('#modal').open && $('#modal').dataset.kind === 'github-link';
    const scope = inDialog ? $('#modal') : $('#main');
    if (action === 'setupGitHubList') setupGitHub = await api('githubRepositories');
    else {
      const create = action === 'setupGitHubCreate';
      const name = scope.querySelector(create ? '[data-setup-new-repo]' : '[data-setup-repo]')?.value.trim();
      if (!name) return toast(create ? 'Yeni depo adını yaz.' : 'Bağlanacak depoyu seç.');
      const folder = s.project;
      linkedSetupProject = { folder, name: await api('githubLinkRepository', { name, create }) };
      if (create && !setupGitHub.repositories.includes(linkedSetupProject.name)) setupGitHub.repositories.unshift(linkedSetupProject.name);
      toast(`${linkedSetupProject.name} bağlandı.`);
    }
    if (inDialog && $('#modal').open && $('#modal').dataset.kind === 'github-link') showGitHubSetup();
    else if ((!s.setup || onboardingReopened) && page === 'office' && onboardingStep === 2) renderOnboarding();
    return;
  }
  if (action === 'project') return go('projects');
  if (['projectOpen', 'projectRemove', 'projectEdit', 'opStart', 'opStop', 'opRestart', 'opTerm'].includes(action)) return projectAction(action, id, s, sid => { pendingTermSession = sid; go('terminal') }, apply);
  if (action === 'teamPause') { apply(await api('teamPause', { id, agent: d.agent })); return }
  if (action === 'toggle') { apply(await api('toggle', { id })); return }
  if (action === 'stop') { await api('stop', { id }); $('#modal').close(); return }
  if (action === 'quotaDockToggle') {
    toggleQuotaDockCollapsed();
    sessionUi.quotaSettingsOpen = false;
    updateQuotaDockInPlace();
    return;
  }
  if (action === 'quotaDockConfig') {
    sessionUi.quotaSettingsOpen = !sessionUi.quotaSettingsOpen;
    updateQuotaDockInPlace();
    return;
  }
  if (action === 'quotaDockPick') {
    if (d.engine) toggleQuotaDockEngine(d.engine,d.scope);
    if (page === 'motors' && toolsTab() === 'engines') motors();
    else updateQuotaDockInPlace();
    return;
  }
  if (action === 'quotaDockRefresh') {
    pollLiveQuotas(true);
    return;
  }
  const renderFreshContext = async () => {
    const ctxPane = $('#ctxContextPanel');
    const tag = ctxPane?.querySelector('.ctx-source-tag');
    if (tag) tag.textContent = 'Yenileniyor…';
    try {
      const fresh = await api('refreshContext');
      if (fresh?.agents) s = fresh;
    } catch { }
    const pane = $('#ctxContextPanel');
    const pctEl = $('#chatInspector .insp-tab-pct');
    if (chatId === NORMAL_TARGET) {
      const nc = (s.normalChats || []).find(c => c.id === selectedNormalId) || s.normalChats?.[0] || null;
      if (pane && inspectorTab === 'context') updateContextPanePreservingScroll(pane, contextInspectorHtml(s, { mode: 'normal', chat: nc }));
      if (pctEl && nc) pctEl.textContent = computeContextSnapshot(s, { mode: 'normal', chat: nc }).usedPct + '%';
    } else {
      const session = sessionId(), view = scope(s, chatId, session), team = s.teams.find(t => t.id === chatId);
      const selMem = team ? inspectorMembers.get(chatKey()) || '' : '';
      if (pane && inspectorTab === 'context') updateContextPanePreservingScroll(pane, contextInspectorHtml(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: selMem }));
      if (pctEl) pctEl.textContent = computeContextSnapshot(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: selMem }).usedPct + '%';
    }
  };
  if (action === 'refreshContext') {
    void renderFreshContext();
    return;
  }
  if (action === 'inspectorTab') {
    inspectorTab = d.tab === 'context' ? 'context' : 'status';
    const insp = $('#chatInspector');
    if (insp) {
      for (const b of insp.querySelectorAll('.insp-tab')) {
        const on = b.dataset.tab === inspectorTab;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      }
      const stPane = insp.querySelector('[data-insp-pane="status"]');
      const ctxPane = insp.querySelector('[data-insp-pane="context"]');
      if (stPane) stPane.hidden = inspectorTab === 'context';
      if (ctxPane) {
        ctxPane.hidden = inspectorTab !== 'context';
        if (inspectorTab === 'context') {
          if (chatId === NORMAL_TARGET) {
            const nc = (s.normalChats || []).find(c => c.id === selectedNormalId) || s.normalChats?.[0] || null;
            ctxPane.innerHTML = contextInspectorHtml(s, { mode: 'normal', chat: nc });
          } else {
            const session = sessionId(), view = scope(s, chatId, session), team = s.teams.find(t => t.id === chatId);
            ctxPane.innerHTML = contextInspectorHtml(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: team ? inspectorMembers.get(chatKey()) || '' : '' });
          }
          // Her Bağlam sekmesi açılışında diskteki gerçek MEMORY.md / CLAUDE.md / beceri boyutlarını anında tazele
          void renderFreshContext();
        }
      }
    }
    return;
  }
  if (action === 'inspectorMember') {
    const key = chatKey();
    if (d.member) inspectorMembers.set(key, d.member); else inspectorMembers.delete(key);
    const ctxPane = $('#ctxContextPanel');
    if (ctxPane && chatId !== NORMAL_TARGET) {
      const session = sessionId(), view = scope(s, chatId, session), team = s.teams.find(t => t.id === chatId);
      ctxPane.innerHTML = contextInspectorHtml(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: inspectorMembers.get(key) || '' });
      const pctEl = $('#chatInspector .insp-tab-pct');
      if (pctEl) pctEl.textContent = computeContextSnapshot(view, { mode: team ? 'team' : 'individual', target: chatId, session, selectedMember: inspectorMembers.get(key) || '' }).usedPct + '%';
    }
    return;
  }
  if (action === 'queueToggle') {
    queueDockOpen = !queueDockOpen;
    lastChat = ''; lastNormalStruct = '';
    chat(true);
    return;
  }
  if (action === 'unqueue') { await api('unqueue', { id }); return }
  if (action === 'queueMove') { await api('queueMove', { id, dir: d.dir || 'up' }); return }
  if (action === 'queueSendNow') { await api('queueSendNow', { id }); toast('Sıradaki mesaj şimdi gönderiliyor.'); return }
  if (action === 'queueEdit') {
    const t = s.tasks.find(x => x.id === id);
    if (!t?.queued) return;
    await api('unqueue', { id: t.id });
    const key = chatKey(), ctx = chatContext(s.project, key);
    const nextText = t.description || t.title || '';
    draft.set(key, nextText);
    ctx.files = Array.isArray(t.files) ? t.files.map(f => ({ ...f })) : [];
    ctx.folders = Array.isArray(t.folders) ? [...t.folders] : [];
    ctx.plan = !!t.plan;
    ctx.goal = t.goal || '';
    s = await api('state');
    chat(true);
    const inp = $('#chatInput');
    if (inp) { inp.value = nextText; inp.focus(); inp.setSelectionRange(nextText.length, nextText.length); }
    toast('Mesaj düzenlemek için giriş kutusuna alındı.');
    return;
  }
  if (action === 'resume') { await api('resume', { id }); return }
  if (action === 'quotaCancel') { await api('quotaCancel', { id }); return }
  if (action === 'docs') { await api('docs', { id }); return }
  if (action === 'teamsTab' || action === 'peopleTab' || action === 'rolesTab') { agentTab = action === 'teamsTab' ? 'teams' : action === 'peopleTab' ? 'people' : 'roles'; return agents() }
  if (action === 'teamExisting') return forms('team', s, null, floor);
  if (action === 'pickTeamMember') {
    const key = chatKey();
    if (d.member) { soloMembers.set(key, d.member) } else { soloMembers.delete(key); soloConsultMap.delete(key) }
    document.querySelector('.team-target-pick')?.removeAttribute('open');
    lastChat = ''; chat(true); $('#chatInput')?.focus(); return;
  }
  if (action === 'continueSoloAgent') {
    const key = chatKey();
    if (d.member) soloMembers.set(key, d.member);
    lastChat = ''; chat(true); $('#chatInput')?.focus();
    const ag = getAgent(d.member);
    if (ag) toast(ag.name + ' ile tek ajan olarak devam ediliyor.');
    return;
  }
  if (action === 'openEscalateModal') {
    const key = chatKey(), ctx = chatContext(s.project, key);
    return escalateForm(s, { teamId: d.team || chatId, session: sessionId(), taskId: d.task, approval: ctx.approval || '', autoApprove: !!ctx.autoApprove }, async () => {
      soloMembers.delete(key); soloConsultMap.delete(key);
      s = await api('state'); lastChat = ''; chat(true);
      toast('Görev tüm geçmişi ve raporlarıyla takım liderine aktarıldı.');
    });
  }
  if (action === 'newNormalChat') {
    try {
      const res = await api('normalChatNew', { engine: d.engine || undefined });
      s = await api('state');
      const nextId = typeof res === 'string' ? res : (res?.chat?.id || res?.id || s.normalChats?.[0]?.id || '');
      if (nextId) { await openSession(NORMAL_TARGET, nextId); $('#chatInput')?.focus() }
      return;
    } catch (err) { return toast(errorMsg(err)) }
  }
  if (action === 'previewSentImage') {
    if (!d.path) return;
    try {
      const p = await api('previewAttachment', { path: d.path });
      if (!p?.image) return toast('Görsel önizlemesi yüklenemedi.');
      const panel = document.createElement('dialog');
      panel.className = 'ctx-preview ctx-image-lightbox';
      panel.innerHTML = `<header class="dialog-head"><h3>${icon('image')}<span>${esc(d.name || 'Görsel')}</span></h3><div class="ctx-preview-actions"><button type="button" class="mini" data-copy-lightbox>${icon('copy')}Kopyala</button><button type="button" class="iconbtn" data-close-lightbox aria-label="Kapat">×</button></div></header><div class="dialog-body"><img class="preview-img" src="${esc(p.image)}" alt="${esc(d.name || 'Görsel')}" data-copy-image-path="${esc(d.path)}" data-copy-image-name="${esc(d.name || 'Görsel')}"></div>`;
      document.body.append(panel);
      panel.querySelector('[data-close-lightbox]').onclick = () => panel.close();
      panel.querySelector('[data-copy-lightbox]').onclick = async () => {
        try { await api('copyImageToClipboard', { path: d.path }); toast('Resim panoya kopyalandı.') }
        catch (err) { toast(errorMsg(err)) }
      };
      panel.addEventListener('click', ev => { if (ev.target === panel) panel.close() });
      panel.onclose = () => panel.remove();
      panel.showModal();
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'normalChatStop') { await api('normalChatStop', { id }); return }
  if (action === 'normalChatBgStop') { apply(await api('normalChatBgAction', { id, mode: 'stop' })); toast('Arka plan işlemi durduruldu; oturum iptal bilgisiyle devam ediyor.'); return }
  if (action === 'normalChatBgCheck') { apply(await api('normalChatBgAction', { id, mode: 'check' })); toast('Arka plan işlemi kontrol ediliyor…'); return }
  if (action === 'normalChatUnqueue') { apply(await api('normalChatUnqueue', { id, queueId: d.queue })); return }
  if (action === 'normalChatQueueMove') { apply(await api('normalChatQueueMove', { id, queueId: d.queue, dir: d.dir || 'up' })); return }
  if (action === 'normalChatQueueSendNow') { apply(await api('normalChatQueueSendNow', { id, queueId: d.queue })); toast('Sıradaki mesaj şimdi gönderiliyor.'); return }
  if (action === 'normalChatQueueEdit') {
    const nc = (s.normalChats || []).find(c => c.id === id);
    const q = nc?.queue?.find(x => x.id === d.queue);
    if (!nc || !q) return;
    s = await api('normalChatUnqueue', { id: nc.id, queueId: q.id });
    const key = chatKey(), ctx = chatContext(s.project, key);
    const nextText = q.text || '';
    draft.set(key, nextText);
    ctx.files = Array.isArray(q.files) ? q.files.map(f => ({ ...f })) : [];
    ctx.folders = Array.isArray(q.folders) ? [...q.folders] : [];
    ctx.plan = !!q.plan;
    lastNormalStruct = '';
    chat(true);
    const inp = $('#chatInput');
    if (inp) { inp.value = nextText; inp.focus(); inp.setSelectionRange(nextText.length, nextText.length); }
    toast('Mesaj düzenlemek için giriş kutusuna alındı.');
    return;
  }
  if (action === 'normalChatResume') { await api('normalChatResume', { id }); return }
  if (action === 'normalChatQuotaCancel') { apply(await api('normalChatQuotaCancel', { id })); return }
  if (action === 'normalChatFork') {
    try { const res = await api('normalChatFork', { id, messageId: d.message }); s = await api('state'); const nextId = typeof res === 'string' ? res : (res?.chat?.id || res?.id || ''); toast('Normal sohbet çatallandı.'); if (nextId) return openSession(NORMAL_TARGET, nextId) } catch (err) { return toast(errorMsg(err)) }
  }
  if (action === 'normalChatWorktree') {
    const nc = (s.normalChats || []).find(c => c.id === id); if (!nc) return;
    const wt = nc.worktree;
    const run = async mode => { try { apply(await api('normalChatWorktree', { id: nc.id, mode })); toast({ worktree: 'Normal CLI oturumu yalıtıldı.', merge: 'Değişiklikler ana dala birleştirildi.', discard: 'Çalışma ağacı silindi.' }[mode]) } catch (err) { toast(errorMsg(err)) } };
    if (!wt) return modal('Yalıtılmış CLI çalışması', '<div class="bodytext">Bu normal CLI sohbeti <b>.katman/worktrees</b> altında ayrı bir git dalında çalışır; ana klasör etkilenmez.</div>', '<button class="primary" type="submit">' + icon('git-branch') + 'Yalıt</button>', async () => run('worktree'), { glyph: 'git-branch' });
    modal('Yalıtılmış CLI çalışması', '<div class="bodytext">Dal: <b>' + esc(wt.branch) + '</b> · temel: ' + esc(wt.base || '') + '<br>Klasör: <code>' + esc(wt.path) + '</code></div>', '<button class="danger" type="button" data-wt="discard">' + icon('trash-2') + 'Sil</button><button class="primary" type="submit">' + icon('git-merge') + 'Birleştir</button>', async () => run('merge'), { glyph: 'git-branch' });
    $('#modalBody [data-wt=discard]')?.addEventListener('click', () => { if (!confirm('Daldaki tüm değişiklikler silinsin mi?')) return; $('#modal').close(); run('discard') });
    return;
  }
  if (action === 'normalChatInstruction') {
    const nc = (s.normalChats || []).find(c => c.id === id); if (!nc) return;
    modal('CLI sohbet talimatı', '<div class="bodytext">Bu normal CLI oturumundaki her mesaja eklenecek özel talimat. Proje genelinde geçerli olsun istersen aşağıdan proje geneline geçirebilirsin.</div><label class="field"><span>Oturum talimatı</span><textarea name="text" rows="5" maxlength="4000" autofocus>' + esc(nc.instruction || '') + '</textarea></label>', '<button type="button" class="mini" data-inst-open-global>' + icon('globe') + 'Proje talimatları</button><button type="button" class="mini" data-inst-promote>' + icon('corner-up-right') + 'Proje geneline geçir</button><button class="primary" type="submit">' + icon('check') + 'Kaydet</button>', async f => { apply(await api('normalChatConfigure', { id: nc.id, instruction: String(f.get('text') || '') })) }, { glyph: 'scroll-text' });
    const formEl = $('#form');
    formEl?.querySelector('[data-inst-open-global]')?.addEventListener('click', () => void memoryWindow(s, 'instructions'));
    formEl?.querySelector('[data-inst-promote]')?.addEventListener('click', async () => {
      const txt = String(formEl.querySelector('textarea[name="text"]')?.value || '').trim();
      if (!txt) { toast('Proje geneline geçirmek için önce bir talimat yaz.'); return }
      try {
        const res = await api('projectInstruction', { op: 'promote', title: nc.title || 'Normal CLI', text: txt, fromSession: nc.title || 'Normal CLI' });
        toast(res?.duplicate ? 'Bu talimat zaten proje genelinde kayıtlı.' : 'Talimat proje geneline geçirildi — tüm oturumlarda uygulanacak.');
      } catch (err) { toast(errorMsg(err)) }
    });
    return;
  }
  if (action === 'openGlobalSearch') {
    const renderSearch = async q => {
      const [sr, tr] = await Promise.all([
        q ? api('globalHistorySearch', { query: q, limit: 30 }) : Promise.resolve({ hits: [] }),
        api('branchTree', {})
      ]);
      const hitsHtml = (sr?.hits || []).length
        ? sr.hits.map(h => `<div class="dr-comment"><b>[${esc(h.kind)}] ${esc(h.title || '')}</b><p>${esc(h.snippet || '')}</p></div>`).join('')
        : (q ? '<div class="records-empty">Eşleşen kayıt bulunamadı.</div>' : '<div class="records-empty">Tüm sohbet, görev ve raporlarda aramak için yukarıya yazın.</div>');
      const renderBranch = (node, depth = 0) => `<div style="padding-left:${depth * 14}px" class="dr-repo-row"><strong>${depth ? '↳ ' : ''}${esc(node.title)}</strong><small class="mono">${esc(node.mode)}${node.engine ? ' · ' + esc(node.engine) : ''}</small></div>` + (node.children || []).map(ch => renderBranch(ch, depth + 1)).join('');
      const treeHtml = (tr?.roots || []).slice(0, 25).map(r => renderBranch(r, 0)).join('') || '<div class="records-empty">Henüz oturum yok.</div>';
      const host = $('#gsResults');
      if (host) host.innerHTML = `<div class="dr-section"><h4>Arama Sonuçları</h4>${hitsHtml}</div><div class="dr-section"><h4>Dallanma Ağacı (${tr?.total || 0})</h4>${treeHtml}</div>`;
    };
    modal('Tüm Geçmişte Arama & Dallar', '<div class="ctm-search-wrap"><input type="search" id="gsInput" placeholder="Sohbetler, görevler, raporlar içinde ara…" autofocus></div><div id="gsResults"></div>', '', null, { glyph: 'search' });
    void renderSearch('');
    $('#gsInput')?.addEventListener('input', ev => { void renderSearch(ev.target.value.trim()) });
    return;
  }
  if (action === 'toggleBrowserPane') {
    try { await browserCtrl.toggle(); } catch (err) { toast(errorMsg(err)); }
    return;
  }
  if (action === 'openCostBreakdown') {
    try {
      const cb = await api('costBreakdown', {});
      const stages = Object.entries(cb.byStage || {}).filter(([, v]) => v.count > 0).map(([k, v]) => `<div class="dr-repo-row"><strong>${esc(k)}</strong><span>${v.count} tur · ${v.tokens.toLocaleString('tr-TR')} tok · $${v.cost.toFixed(4)}</span></div>`).join('');
      const agents = (cb.byAgent || []).slice(0, 12).map(a => `<div class="dr-repo-row"><strong>${esc(a.agentId)} (${esc(a.engine)})</strong><span>${a.turns} tur · ${a.tokens.toLocaleString('tr-TR')} tok · $${a.cost.toFixed(4)}</span></div>`).join('');
      modal('Ayrıntılı Maliyet ve Önbellek Dökümü',
        `<div class="dr-shell"><div class="dr-head"><b>Toplam: $${Number(cb.totalCost || 0).toFixed(4)}</b><span>Doğrudan: ${Number(cb.totalTokens || 0).toLocaleString('tr-TR')} · Önbellek Yazma: ${Number(cb.totalCacheWrite || 0).toLocaleString('tr-TR')} · Okuma: ${Number(cb.totalCacheRead || 0).toLocaleString('tr-TR')}</span></div>${stages ? '<div class="dr-section"><h4>Aşama Bazlı</h4>' + stages + '</div>' : ''}${agents ? '<div class="dr-section"><h4>Ajan Bazlı</h4>' + agents + '</div>' : ''}</div>`,
        '', null, { glyph: 'gauge' });
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'revealEditedFile') {
    if (d.path) { api('revealProjectFile', { path: d.path }).catch(err => toast(errorMsg(err))) }
    return;
  }
  if (action === 'permissionDecide') {
    try { apply(await api('permissionCardDecide', { id, decision: d.decision })); toast('İzin kararı kaydedildi.') }
    catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'decisionCardQuickAnswer') {
    const isIrrev = d.irrev === '1';
    if (isIrrev && !confirm('Bu işlem geri alınamaz olarak işaretli. Kararı onaylıyor musunuz?')) return;
    const val = d.val === '__true__' ? true : d.val === '__false__' ? false : d.val;
    try { apply(await api('decisionCardAnswer', { id, value: val, confirmIrreversible: isIrrev })); toast('Karar kaydedildi: ' + id) }
    catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'openDiffReview') {
    const key = String(id || 'live');
    const nc = chatId === NORMAL_TARGET ? (s.normalChats || []).find(c => c.id === selectedNormalId) : null;
    const files = nc ? [...new Set((nc.messages || []).flatMap(m => m.edited || []))] : [...new Set((s.tasks || []).filter(t => t.target === chatId).flatMap(t => t.edited || []))];
    void openDiffReviewModal({
      key: (nc ? 'normal:' + nc.id : 'chat:' + chatId) + ':' + key,
      title: nc ? nc.title : 'Oturum',
      files,
      api,
      toast,
      onRequestChanges: promptText => {
        const inp = $('#chatInput');
        if (inp) { inp.value = promptText; inp.focus(); }
      }
    });
    return;
  }
  if (action === 'normalChatTools') {
    const nc = (s.normalChats || []).find(c => c.id === (id || selectedNormalId)); if (!nc) return;
    return openChatToolsModal({ s, mode: 'normal', chat: nc, api, apply, toast, errorMsg });
  }
  if (action === 'normalChatImport') {
    const nc = (s.normalChats || []).find(c => c.id === (id || selectedNormalId)); if (!nc) return;
    try {
      const listed = await api('listNativeSessions', {});
      const all = [...(listed?.claude || []), ...(listed?.codex || [])].sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
      if (!all.length) return toast('Bu proje için yerel Claude veya Codex CLI oturumu bulunamadı.');
      const rows = all.slice(0, 40).map(item => `<button type="button" class="listbtn" data-import-sid="${esc(item.id)}" data-import-eng="${esc(item.engine)}"><span><b>${esc(item.title || 'Başlıksız oturum')}</b><small class="mono">${esc(item.engine)} · ${esc(item.id.slice(0, 14))}… · ${Number(item.messageCount || 0)} satır</small></span></button>`).join('');
      modal('CLI oturumu içe aktar', `<div class="bodytext">Mevcut bir Claude Code veya Codex oturumunu bu sohbete bağlayıp kaldığı yerden devam et.</div><div class="chat-recipient-list" id="nativeImportList">${rows}</div>`, '', null, { glyph: 'download' });
      $('#nativeImportList')?.addEventListener('click', async e => {
        const b = e.target.closest('[data-import-sid]'); if (!b) return;
        try {
          apply(await api('normalChatImportSession', { id: nc.id, sessionId: b.dataset.importSid, engine: b.dataset.importEng }));
          $('#modal').close();
          toast('Yerel CLI oturumu içe aktarıldı.');
        } catch (err) { toast(errorMsg(err)) }
      });
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'normalChatOpenTerminal') {
    const nc = (s.normalChats || []).find(c => c.id === (id || selectedNormalId)); if (!nc) return;
    try {
      const res = await api('normalChatOpenTerminal', { id: nc.id });
      if (res?.terminalId) { openTerminalDrawer?.(res.terminalId); toast('CLI oturumu terminalde açıldı.') }
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'openSessionTerminal') {
    try {
      const res = await api('openSessionTerminal', { target: chatId, session: sessionId(), agentId: d.agent || '' });
      if (res?.terminalId) { openTerminalDrawer?.(res.terminalId); toast('Ajan oturumu terminalde açıldı.') }
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'chatTools') {
    if (chatId === NORMAL_TARGET) {
      const nc = (s.normalChats || []).find(c => c.id === selectedNormalId); if (!nc) return;
      return openChatToolsModal({ s, mode: 'normal', chat: nc, api, apply, toast, errorMsg });
    }
    const team = s.teams.find(t => t.id === chatId);
    if (team) {
      const key = chatKey();
      const focusMember = inspectorMembers.get(key) || soloMembers.get(key) || team.lead;
      return openChatToolsModal({ s, mode: 'team', target: team.id, initialMemberId: focusMember, api, apply, toast, errorMsg });
    }
    const key = chatKey();
    const targetAgent = responders.get(key) || chatId;
    if (!getAgent(targetAgent)) return;
    return openChatToolsModal({ s, mode: 'individual', target: targetAgent, api, apply, toast, errorMsg });
  }
  if (action === 'normalReplyCopy') {
    const nc = (s.normalChats || []).find(c => c.id === id);
    const m = nc?.messages?.find(x => x.id === d.message);
    if (!m?.text) return;
    await navigator.clipboard.writeText(m.text); return toast('Yanıt kopyalandı.');
  }
  if (action === 'normalReplyMemory') {
    try { return await saveReportToMemory(s, { mode: 'normal', chatId: id, messageId: d.message }, toast) }
    catch (err) { return toast(errorMsg(err)) }
  }
  if (action === 'resetOffice') { focusedAgent = ''; if (mode === 'fps') mode = 'iso'; scene?.view(mode); $('.scene-wrap')?.classList.toggle('is-fps', false); return office() }
  if (action === 'iso' || action === 'top' || action === 'fps') {
    focusedAgent = '';
    if (action === 'fps' && !outdoorVisible) {
      outdoorVisible = true;
      localStorage.setItem('campus-outside', 'on');
      const chk = $('#campusOutside'); if (chk) chk.checked = true;
      const wSel = $('#campusWeather'); if (wSel) wSel.disabled = false;
      scene?.exterior(true, campusWeather);
    }
    mode = action;
    scene?.view(mode);
    $('.scene-wrap')?.classList.toggle('is-fps', mode === 'fps');
    return office();
  }
  if (action === 'zoomIn' || action === 'zoomOut') { scene?.zoom(action === 'zoomIn' ? 1 : -1); return }
  if (action === 'rotate') return scene?.rotate();
  if (action === 'memoryInbox') return memoryWindow(s, 'pending');
  if (action === 'notebook') return notebook(s);
  if (action === 'memory') return memoryWindow(s);
  if (action === 'replyCopy' || action === 'replyMemory') { const m = s.messages.find(v => v.id === id); if (!m) return; if (action === 'replyMemory') { try { return await saveReportToMemory(s, { mode: 'chat', messageId: id }, toast) } catch (err) { return toast(errorMsg(err)) } } await navigator.clipboard.writeText(m.text); return toast('Yanıt kopyalandı.') }
  if (action === 'sessions' && !chatId) return toast('Önce bir ajan veya takım oluştur.');
  if (action === 'sessions') return manage(s, chatId, sessionId(), async (next, deleted) => {
    const input = $('#chatInput');
    if (deleted === sessionId() && input) input.value = '';
    draft.set(chatKey(), input?.value || '');
    if (deleted !== null) { const key = JSON.stringify([s.project, chatId, deleted]); draft.delete(key); Object.assign(chatContext(s.project, key), contextFor()); }
    selectedSessions.set(JSON.stringify([s.project, chatId]), next); s = await api('state'); chat(true); return s
  });
  if (action === 'chatMode') {
    if (CHAT_MODES.includes(d.mode)) setChatMode(d.mode);
    if (d.mode === 'normal' && chatId !== NORMAL_TARGET) { chatId = NORMAL_TARGET; selectedNormalId = s.normalChats?.[0]?.id || ''; lastChat = ''; lastNormalStruct = ''; return chat(true) }
    if (d.mode !== 'normal' && chatId === NORMAL_TARGET) {
      const nextTarget = d.mode === 'team' ? (s.teams[0]?.id || '') : (s.agents.find(a => !teamOf(s, a.id))?.id || s.agents[0]?.id || '');
      if (nextTarget) { chatId = nextTarget; lastChat = ''; lastNormalStruct = ''; return chat(true) }
    }
    return refreshDirectory();
  }
  if (action === 'sessionFilter') { sessionUi.filter = d.filter; return refreshDirectory() }
  if (action === 'openSession') return openSession(d.target, d.session);
  if (action === 'newSession') { try { const next = await api('session', { mode: 'new', target: d.target }); s = await api('state'); return openSession(d.target, next) } catch (err) { return toast(errorMsg(err)) } }
  if (action === 'sessionPin') {
    try {
      if (d.target === NORMAL_TARGET) {
        const nc = (s.normalChats || []).find(c => c.id === d.session);
        if (nc) await api('normalChatConfigure', { id: nc.id, pinned: !nc.pinned });
      } else await api('session', { mode: 'pin', target: d.target, id: d.session });
      s = await api('state'); return chat(true);
    } catch (err) { return toast(errorMsg(err)) }
  }
  if (action === 'sessionRename') { sessionUi.editing = sessionKey(d.target, d.session); sessionUi.confirming = ''; return refreshDirectory() }
  if (action === 'sessionAskDelete') {
    const key = sessionKey(d.target, d.session);
    const { rows } = currentDirectoryRows();
    const row = rows.find(r => r.key === key);
    if (row?.status === 'running' || d.running === '1') {
      return openSessionDeleteModal([row || { key, target: d.target, id: d.session || '', name: 'Oturum', status: 'running' }]);
    }
    sessionUi.confirming = key; sessionUi.editing = ''; return refreshDirectory();
  }
  if (action === 'sessionCancel') { sessionUi.confirming = sessionUi.editing = ''; return refreshDirectory() }
  if (action === 'sessionDelete') {
    const key = sessionKey(d.target, d.session);
    const { rows } = currentDirectoryRows();
    const row = rows.find(r => r.key === key) || { key, target: d.target, id: d.session || '', name: 'Oturum', status: 'idle' };
    if (row.status === 'running') return openSessionDeleteModal([row]);
    try { return await performSessionsDelete([row], { force: false }) } catch (err) {
      if (/çalışıyor|sürerken/i.test(errorMsg(err))) return openSessionDeleteModal([{ ...row, status: 'running' }]);
      return toast(errorMsg(err));
    }
  }
  if (action === 'deleteCurrentSession') {
    const curTarget = chatId, curSess = sessionId();
    if (!curTarget || (curTarget === NORMAL_TARGET && !curSess)) return toast('Silinecek açık oturum yok.');
    const key = sessionKey(curTarget, curSess);
    const { rows } = currentDirectoryRows();
    const row = rows.find(r => r.key === key) || { key, target: curTarget, id: curSess, name: 'Mevcut oturum', status: 'idle' };
    return openSessionDeleteModal([row]);
  }
  if (action === 'sessionToggleSelect') {
    sessionUi.selectMode = !sessionUi.selectMode;
    if (!sessionUi.selectMode) sessionUi.selected.clear();
    sessionUi.confirming = sessionUi.editing = '';
    return refreshDirectory();
  }
  if (action === 'sessionDeleteSelected') {
    const { shown } = currentDirectoryRows();
    const picked = shown.filter(r => sessionUi.selected.has(r.key));
    if (!picked.length) return toast('Önce silinecek oturumları seç.');
    return openSessionDeleteModal(picked);
  }
  if (action === 'sessionDeleteAll') {
    const { shown } = currentDirectoryRows();
    if (!shown.length) return toast('Silinecek oturum yok.');
    return openSessionDeleteModal(shown, { all: true });
  }
  if (action === 'sessionGroupCreate') {
    return modal(
      'Yeni oturum grubu',
      `<div class="fields"><label class="field"><span>Grup adı</span><input name="name" maxlength="60" required autofocus placeholder="Örn. Tasarım, Backend, Raporlar"></label><small>Oluşturduktan sonra oturumları sürükleyip bırakabilir veya klasör simgesiyle taşıyabilirsin.</small></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('folder-plus')}Oluştur</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        const next = await api('sessionGroupCreate', { name });
        apply(next);
        refreshDirectory();
        toast(`“${name}” grubu oluşturuldu.`);
      },
      { glyph: 'folder-plus' }
    );
  }
  if (action === 'sessionGroupToggle') {
    const gid = d.groupId;
    if (!gid) return;
    try {
      apply(await api('sessionGroupToggle', { id: gid }));
      refreshDirectory();
    } catch (err) { toast(errorMsg(err)) }
    return;
  }
  if (action === 'sessionGroupRename') {
    const gid = d.groupId;
    const grp = (s.sessionGroups || []).find(g => g.id === gid);
    if (!grp) return;
    return modal(
      'Grubu yeniden adlandır',
      `<div class="fields"><label class="field"><span>Grup adı</span><input name="name" maxlength="60" required autofocus value="${esc(grp.name)}"></label></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="primary">${icon('check')}Kaydet</button>`,
      async f => {
        const name = String(f.get('name') || '').trim();
        apply(await api('sessionGroupRename', { id: gid, name }));
        refreshDirectory();
        toast('Grup adı güncellendi.');
      },
      { glyph: 'pencil' }
    );
  }
  if (action === 'sessionGroupDelete') {
    const gid = d.groupId;
    const grp = (s.sessionGroups || []).find(g => g.id === gid);
    if (!grp) return;
    return modal(
      'Grubu sil',
      `<div class="fields"><h3>${esc(grp.name)}</h3><p>Yalnızca grup klasörü kaldırılır. İçindeki oturumlar silinmez, ana listeye döner.</p></div>`,
      btn('close', 'Vazgeç', '', 'mini') + `<button type="submit" class="danger">${icon('trash-2')}Grubu sil</button>`,
      async () => {
        apply(await api('sessionGroupDelete', { id: gid }));
        refreshDirectory();
        toast(`“${grp.name}” grubu silindi; oturumlar korundu.`);
      },
      { glyph: 'trash-2' }
    );
  }
  if (action === 'sessionGroupMove') {
    const key = sessionKey(d.target, d.session);
    const { rows } = currentDirectoryRows();
    const row = rows.find(r => r.key === key);
    return openSessionGroupMoveModal([key], row?.name || 'Oturum');
  }
  if (action === 'sessionGroupMoveSelected') {
    const { shown } = currentDirectoryRows();
    const keys = shown.filter(r => sessionUi.selected.has(r.key)).map(r => r.key);
    if (!keys.length) return toast('Önce gruplanacak oturumları seç.');
    return openSessionGroupMoveModal(keys);
  }
  if (action === 'sessionFork' || action === 'sessionCompact') { try { const next = await api('session', { mode: action === 'sessionFork' ? 'fork' : 'compact', target: chatId, id: sessionId(), task: id }); s = await api('state'); toast(action === 'sessionFork' ? 'Çatal oturum açıldı.' : 'Özetli yeni oturum açıldı.'); return openSession(chatId, next) } catch (err) { return toast(errorMsg(err)) } }
  if (action === 'sessionWorktree') {
    const entry = s.sessions.find(v => v.id === sessionId() && v.target === chatId), target = chatId, session = sessionId(), wt = entry?.worktree;
    const run = async mode => { try { await api('session', { mode, target, id: session }); s = await api('state'); chat(true); toast({ worktree: 'Oturum yalıtıldı: ' + (s.sessions.find(v => v.id === session && v.target === target)?.worktree?.branch || ''), merge: 'Değişiklikler ana dala birleştirildi', discard: 'Çalışma ağacı silindi' }[mode]) } catch (err) { toast(errorMsg(err)) } };
    if (!wt) return modal('Yalıtılmış çalışma', '<div class="bodytext">Bu oturumun görevleri <b>.katman/worktrees</b> altında ayrı bir git dalında çalışır; ana klasör etkilenmez. İş bitince “Birleştir” ile ana dala alınır.</div>', '<button class="primary" type="submit">' + icon('git-branch') + 'Yalıt</button>', async () => run('worktree'), { glyph: 'git-branch' });
    modal('Yalıtılmış çalışma', '<div class="bodytext">Dal: <b>' + esc(wt.branch) + '</b> · temel: ' + esc(wt.base || '') + '<br>Klasör: <code>' + esc(wt.path) + '</code><br>Birleştir: bekleyen değişiklikler commit edilir ve ana dala merge edilir; çakışma olursa geri alınır. Sil: dal ve değişiklikler atılır.</div>', '<button class="danger" type="button" data-wt="discard">' + icon('trash-2') + 'Sil</button><button class="primary" type="submit">' + icon('git-merge') + 'Birleştir</button>', async () => run('merge'), { glyph: 'git-branch' });
    $('#modalBody [data-wt=discard]')?.addEventListener('click', () => { if (!confirm('Daldaki tüm değişiklikler silinsin mi?')) return; $('#modal').close(); run('discard') });
    return;
  }
  if (action === 'sessionInstruction') {
    const entry = s.sessions.find(v => v.id === sessionId() && v.target === chatId), target = chatId, session = sessionId();
    const sessLabel = entry?.name || 'Oturum';
    modal('Oturum talimatı', '<div class="bodytext">Bu oturumdaki her göreve eklenir (ör. “yalnızca Türkçe yanıt ver”, “testleri çalıştırmadan bitirme”). Tüm oturumlarda kalıcı olsun istersen proje geneline geçirebilirsin.</div><label class="field"><span>Oturum talimatı</span><textarea name="text" rows="5" maxlength="4000" autofocus>' + esc(entry?.instruction || '') + '</textarea></label>', '<button type="button" class="mini" data-inst-open-global>' + icon('globe') + 'Proje talimatları</button><button type="button" class="mini" data-inst-promote>' + icon('corner-up-right') + 'Proje geneline geçir</button><button class="primary" type="submit">' + icon('check') + 'Kaydet</button>', async f => { await api('session', { mode: 'instruction', target, id: session, text: String(f.get('text') || '') }); s = await api('state'); chat(true) }, { glyph: 'scroll-text' });
    const formEl = $('#form');
    formEl?.querySelector('[data-inst-open-global]')?.addEventListener('click', () => void memoryWindow(s, 'instructions'));
    formEl?.querySelector('[data-inst-promote]')?.addEventListener('click', async () => {
      const txt = String(formEl.querySelector('textarea[name="text"]')?.value || '').trim();
      if (!txt) { toast('Proje geneline geçirmek için önce bir talimat yaz.'); return }
      try {
        const res = await api('projectInstruction', { op: 'promote', title: sessLabel, text: txt, fromSession: sessLabel });
        toast(res?.duplicate ? 'Bu talimat zaten proje genelinde kayıtlı.' : 'Talimat proje geneline geçirildi — tüm oturumlarda uygulanacak.');
      } catch (err) { toast(errorMsg(err)) }
    });
    return;
  }
  if (action === 'recoverAll' || action === 'recoverDismiss') { try { await api('recover', { mode: action === 'recoverAll' ? 'all' : 'dismiss' }); s = await api('state'); $('#recoverBar')?.remove(); return chat(true) } catch (err) { return toast(errorMsg(err)) } }
  if (action === 'sessionUsage') return usage(scope(s, chatId, sessionId()));
  if (action === 'chatSettings') return chatSettings(s, chatId);
  if (action === 'panel') return void flipPanel(d.panel);
  if (action === 'chatPanel') {
    if (($('.conversation-space')?.clientWidth || 0) > NARROW_CHAT) return void flipPanel('insp');
    const open = $('#chatInspector').classList.toggle('inspector-open');
    $('[data-action="chatPanel"]').setAttribute('aria-expanded', String(open));
    return;
  }
  if (action === 'chatPrompt') {
    const input = $('#chatInput');
    if (!input) return;
    input.focus();
    input.setRangeText(d.prompt, input.selectionStart, input.selectionEnd, 'end');
    return;
  }
  if (action === 'chatRecords') { const view = scope(s, chatId, sessionId()); const owned = new Set(view.tasks.map(t => t.id)); const ds = s.decisions.filter(d => owned.has(d.task)).reverse(), rs = s.reports.filter(r => owned.has(r.task)).reverse(); recordsModal(view, ds, rs, d.tab); return }
  if (action === 'pickResponder') { const key = chatKey(); setResponder(key, id === chatId ? '' : id); document.querySelector('.chat-agent-pick')?.removeAttribute('open'); lastChat = ''; return chat(true) }
  if (action === 'channel' || action === 'openChat') { if ($('#chatInput')) draft.set(chatKey(), $('#chatInput').value); if (s.teams.find(t => t.id === id)?.workspace) apply(await api('openTeamProject', { id })); chatId = id || s.teams[0]?.id; if (chatId) setChatMode(modeOf(s, chatId)); $('#modal').close(); return go('chat') }
  if (action === 'file') return file(d.rel);
  if (action === 'dir') return loadTree(d.rel);
  if (action === 'parent') return loadTree(treeRel.split(/[\\/]/).slice(0, -1).join('/'));
  if (action === 'gitTab') { gitTab = id; return gitPage(false) }
  if (action === 'gitRefresh') return loadRepo();
  if (action === 'initGit' || action === 'stage' || action === 'unstage' || action === 'stageAll' || action === 'gitPull') { repoInfo = await api(action, { name: d.name }); gitPreview = ''; return gitPage(false) }
  if (action === 'gitFile') {
    if ($('#modal').open) $('#modal').close();
    gitTab = 'changes'; go('git');
    const n = ++gitReq; repoInfo = await api('git'); if (n !== gitReq || page !== 'git') return; gitPage(false);
    const f = findRepoFile(repoInfo.files, d.name);
    if (!f) return toast(d.name + ' için bekleyen değişiklik yok; dosya commit edilmiş olabilir.');
    const staged = f.code[1] === ' ' && f.code[0] !== '?';
    return showDiff(f.name, f.code, staged);
  }
  if (action === 'diff') {
    return showDiff(d.name, d.code, d.staged === 'true');
  }
  if (action === 'engineCmd' && ['publish', 'push'].includes(d.kind)) return confirmPublish(d.engine, d.kind);
  if (action === 'engineCmd' || action === 'launchCommand') {
    $('#modal').close(); const sid = await api('engineCmd', { engine: d.engine, kind: d.kind }); pendingTermSession = sid; go('terminal'); return;
  }
  if (action === 'watchTerminal') { pendingTermSession = id; $('#modal').close(); go('terminal'); return }
  if (action === 'closeTermAgent') { await api('termClose', { id }); focusedAgent = ''; $('#modal').close(); s = await api('state'); return office() }
  if (action === 'replaySplash') { replaySplash(); return }
  if (action === 'assistantMiniOpen') { return assistantCtrl.openMiniMascot() }
}
document.addEventListener('change', async e => {
  const el = e.target?.closest?.('[data-ccp]');
  if (!el) return;
  try { s = await api('compactionCheckpoint', { [el.dataset.ccp]: String(el.value || '').trim().slice(0, 120) }); render(); toast('Sıkıştırma hafıza ayarı kaydedildi.') }
  catch (err) { toast(String(err?.message || err)) }
});
document.addEventListener('click', async e => {
  for (const pop of document.querySelectorAll('details[open].composer-permissions,details[open].chat-agent-pick,details[open].chat-recipient,details[open].team-target-pick,details[open].normal-model-picker,details[open].normal-cli-mode,details[open].session-new,details[open].term-profile-pop,#chatContext details[open],.ctx-tools details[open]')) {
    if (!pop.contains(e.target)) pop.open = false;
  }
  if ((gitUiState.moreMenuOpen || gitUiState.commitMenuOpen) && !e.target.closest('.sc-menu-anchor')) {
    gitUiState.moreMenuOpen = false;
    gitUiState.commitMenuOpen = false;
    if (page === 'git') gitPage(false);
  }
  const scBtn = e.target.closest('[data-sc-act]');
  if (scBtn && !scBtn.disabled) {
    try { await handleScAction(scBtn.dataset.scAct, scBtn.dataset) } catch (err) { toast(errorMsg(err)) }
    return;
  }
  const b = e.target.closest('[data-action],[data-page]'); if (!b || b.disabled) return;
  b.closest('details.chat-agent-pick,details.team-target-pick,details.session-new,details.term-profile-pop')?.removeAttribute('open');
  if (b.dataset.action === 'replyFooterToggle') { toggleReplyFooter(b); return; }
  if (b.dataset.action === 'task' && b.classList.contains('taskcard') && b.dataset.id) {
    if (boardUi.selectMode) {
      e.preventDefault();
      if (boardUi.selected.has(b.dataset.id)) boardUi.selected.delete(b.dataset.id);
      else boardUi.selected.add(b.dataset.id);
      board();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      boardUi.selectMode = true;
      boardUi.selected.add(b.dataset.id);
      board();
      return;
    }
  }
  try { if (b.dataset.page) return go(b.dataset.page); await dispatch(b.dataset.action, b.dataset) } catch (err) { toast(errorMsg(err)) }
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && page !== 'terminal') {
    const k = e.key;
    if (k === '+' || k === '=' || k === '-' || k === '_' || k === '0') {
      e.preventDefault();
      const cur = Number(s?.uiZoom) || 100;
      const next = k === '0' ? 100 : (k === '-' || k === '_' ? Math.max(80, cur - 10) : Math.min(150, cur + 10));
      if (next !== cur) void api('uiZoom', { zoom: next }).then(apply).catch(() => { });
      return;
    }
  }
  if (e.key === 'Escape') {
    for (const pop of document.querySelectorAll('details[open].composer-permissions,details[open].chat-agent-pick,details[open].chat-recipient,details[open].team-target-pick,details[open].normal-model-picker,details[open].normal-cli-mode,details[open].session-new,#chatContext details[open],.ctx-tools details[open]')) pop.open = false;
  }
  if (page !== 'tasks' || $('#modal')?.open) return;
  const target = e.target;
  const inEditable = Boolean(target && (target.matches?.('input, textarea, select') || target.isContentEditable || target.closest?.('[contenteditable="true"], [contenteditable=""]')));
  if (inEditable) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    const items = visibleBoardTasks();
    boardUi.selected.clear();
    if (!items.length) { board(); return; }
    boardUi.selectMode = true;
    for (const t of items) boardUi.selected.add(t.id);
    board();
    return;
  }
  if (e.key === 'Escape' && (boardUi.selectMode || boardUi.selected.size)) {
    e.preventDefault();
    resetBoardSelection();
    board();
    return;
  }
  if (e.key === 'Delete' && boardUi.selected.size) {
    e.preventDefault();
    openBoardBulkDeleteModal();
  }
});
let draggedBoardTaskId = '';
let draggedCustomLaneId = '';
let boardDropTarget = null;
let laneDropTarget = null;
let boardAutoScrollRaf = 0;
let boardDragPointer = null;

function stopBoardAutoScroll() {
  if (boardAutoScrollRaf) {
    cancelAnimationFrame(boardAutoScrollRaf);
    boardAutoScrollRaf = 0;
  }
  boardDragPointer = null;
}

function tickBoardAutoScroll() {
  if (!boardDragPointer || (!draggedBoardTaskId && !draggedCustomLaneId)) {
    boardAutoScrollRaf = 0;
    return;
  }
  const { x, y } = boardDragPointer;
  const grid = $('.lanegrid');
  if (grid) {
    const gr = grid.getBoundingClientRect();
    const edgeX = 104;
    if (x > gr.right - edgeX && grid.scrollLeft < grid.scrollWidth - grid.clientWidth) {
      const ratio = Math.min(1, Math.max(0, (x - (gr.right - edgeX)) / edgeX));
      grid.scrollLeft += Math.round(5 + ratio * 20);
    } else if (x < gr.left + edgeX && grid.scrollLeft > 0) {
      const ratio = Math.min(1, Math.max(0, ((gr.left + edgeX) - x) / edgeX));
      grid.scrollLeft -= Math.round(5 + ratio * 20);
    }
    if (draggedBoardTaskId) {
      const under = document.elementFromPoint(x, y);
      const body = under?.closest?.('.lane-body');
      if (body) {
        const br = body.getBoundingClientRect();
        const edgeY = 78;
        if (y > br.bottom - edgeY && body.scrollTop < body.scrollHeight - body.clientHeight) {
          const ratio = Math.min(1, Math.max(0, (y - (br.bottom - edgeY)) / edgeY));
          body.scrollTop += Math.round(4 + ratio * 16);
        } else if (y < br.top + edgeY && body.scrollTop > 0) {
          const ratio = Math.min(1, Math.max(0, ((br.top + edgeY) - y) / edgeY));
          body.scrollTop -= Math.round(4 + ratio * 16);
        }
      }
    }
  }
  boardAutoScrollRaf = requestAnimationFrame(tickBoardAutoScroll);
}

function updateBoardAutoScroll(x, y) {
  boardDragPointer = { x, y };
  if (!boardAutoScrollRaf) boardAutoScrollRaf = requestAnimationFrame(tickBoardAutoScroll);
}

function clearBoardDropIndicators() {
  document.querySelectorAll('.taskcard.drop-before,.taskcard.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
  document.querySelectorAll('.board-group.is-group-drop').forEach(el => el.classList.remove('is-group-drop'));
  document.querySelectorAll('.lane.dragover,.lane.has-card-drop,.lane.drop-lane-left,.lane.drop-lane-right,.lane.is-lane-dragging').forEach(el => el.classList.remove('dragover', 'has-card-drop', 'drop-lane-left', 'drop-lane-right', 'is-lane-dragging'));
  boardDropTarget = null;
  laneDropTarget = null;
}
document.addEventListener('dragstart', e => {
  const laneHead = e.target.closest('[data-lane-drag]');
  if (laneHead && !e.target.closest('button')) {
    draggedCustomLaneId = laneHead.dataset.laneDrag || '';
    draggedBoardTaskId = '';
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'lane:' + draggedCustomLaneId);
    const sec = laneHead.closest('.lane');
    requestAnimationFrame(() => sec?.classList.add('is-lane-dragging'));
    return;
  }
  const c = e.target.closest('.taskcard');
  if (!c?.draggable) return;
  draggedCustomLaneId = '';
  draggedBoardTaskId = c.dataset.id || '';
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggedBoardTaskId);
  requestAnimationFrame(() => c.classList.add('is-dragging'));
});
document.addEventListener('dragend', () => {
  draggedBoardTaskId = '';
  draggedCustomLaneId = '';
  stopBoardAutoScroll();
  document.querySelectorAll('.taskcard.is-dragging').forEach(el => el.classList.remove('is-dragging'));
  clearBoardDropIndicators();
});
document.addEventListener('dragover', e => {
  if (draggedBoardTaskId || draggedCustomLaneId) {
    updateBoardAutoScroll(e.clientX, e.clientY);
  }
  if (draggedCustomLaneId) {
    const customLane = e.target.closest('.lane.is-custom-lane');
    if (!customLane || customLane.dataset.customLaneId === draggedCustomLaneId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = customLane.getBoundingClientRect();
    const pos = (e.clientX - rect.left) < rect.width / 2 ? 'before' : 'after';
    document.querySelectorAll('.lane.drop-lane-left,.lane.drop-lane-right').forEach(el => { if (el !== customLane) el.classList.remove('drop-lane-left', 'drop-lane-right') });
    customLane.classList.toggle('drop-lane-left', pos === 'before');
    customLane.classList.toggle('drop-lane-right', pos === 'after');
    laneDropTarget = { id: customLane.dataset.customLaneId, pos };
    return;
  }
  const lane = e.target.closest('[data-lane]');
  if (!lane || !draggedBoardTaskId) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.lane.dragover').forEach(el => { if (el !== lane) el.classList.remove('dragover', 'has-card-drop') });
  lane.classList.add('dragover');
  const overGroup = e.target.closest('.board-group[data-group-id]');
  document.querySelectorAll('.board-group.is-group-drop').forEach(el => { if (el !== overGroup) el.classList.remove('is-group-drop') });
  if (overGroup && lane.contains(overGroup)) overGroup.classList.add('is-group-drop');
  const overCard = e.target.closest('.taskcard');
  if (overCard && overCard.dataset.id && overCard.dataset.id !== draggedBoardTaskId && lane.contains(overCard)) {
    const rect = overCard.getBoundingClientRect();
    const pos = (e.clientY - rect.top) < rect.height / 2 ? 'before' : 'after';
    if (!boardDropTarget || boardDropTarget.id !== overCard.dataset.id || boardDropTarget.pos !== pos) {
      document.querySelectorAll('.taskcard.drop-before,.taskcard.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
      overCard.classList.add(pos === 'before' ? 'drop-before' : 'drop-after');
      boardDropTarget = { id: overCard.dataset.id, pos };
    }
    lane.classList.add('has-card-drop');
  } else {
    document.querySelectorAll('.taskcard.drop-before,.taskcard.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
    lane.classList.remove('has-card-drop');
    boardDropTarget = null;
  }
});
document.addEventListener('dragleave', e => {
  const lane = e.target.closest('[data-lane]');
  if (lane && !lane.contains(e.relatedTarget)) {
    lane.classList.remove('dragover', 'has-card-drop', 'drop-lane-left', 'drop-lane-right');
    lane.querySelectorAll('.board-group.is-group-drop').forEach(el => el.classList.remove('is-group-drop'));
    lane.querySelectorAll('.taskcard.drop-before,.taskcard.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
    if (boardDropTarget && lane.querySelector(`.taskcard[data-id="${CSS.escape(boardDropTarget.id)}"]`)) boardDropTarget = null;
  }
});
document.addEventListener('drop', async e => {
  stopBoardAutoScroll();
  if (draggedCustomLaneId) {
    const customLane = e.target.closest('.lane.is-custom-lane');
    const movingId = draggedCustomLaneId;
    const dropInfo = laneDropTarget ? { ...laneDropTarget } : null;
    draggedCustomLaneId = '';
    clearBoardDropIndicators();
    if (!customLane || !dropInfo || dropInfo.id === movingId) return;
    e.preventDefault();
    try {
      apply(await api('laneReorder', { id: movingId, targetId: dropInfo.id, position: dropInfo.pos }));
    } catch (x) { toast(errorMsg(x)) }
    return;
  }
  const lane = e.target.closest('[data-lane]');
  if (!lane) return;
  e.preventDefault();
  const dropGroupEl = e.target.closest('.board-group[data-group-id]');
  const dropGroupId = dropGroupEl && lane.contains(dropGroupEl) ? (dropGroupEl.dataset.groupId || '') : '';
  const target = boardDropTarget ? { ...boardDropTarget } : null;
  const id = draggedBoardTaskId || e.dataTransfer.getData('text/plain');
  draggedBoardTaskId = '';
  clearBoardDropIndicators();
  if (!id || id.startsWith('lane:')) return;
  const draggedTask = (s?.tasks || []).find(t => t.id === id);
  if (boardUi.selected.has(id) && boardUi.selected.size > 1 && draggedTask && draggedTask.status !== lane.dataset.lane) {
    const visibleIds = new Set(visibleBoardTasks().map(t => t.id));
    const ids = [...boardUi.selected].filter(x => visibleIds.has(x));
    await moveSelectedBoardTasks(ids, lane.dataset.lane);
    return;
  }
  justDroppedId = id;
  try {
    apply(await api('move', {
      id,
      status: lane.dataset.lane,
      targetId: target?.id || '',
      position: target?.pos || '',
      groupId: dropGroupId
    }));
  } catch (x) { justDroppedId = ''; toast(errorMsg(x)) }
});
const splash = initSplash();
splash.whenExiting?.().then(() => {
  if (!splashHold) return;
  splashHold = false;
  if (s) render(true);
});
applyPanels();
document.body.classList.remove('dir-closed');
for (const node of document.querySelectorAll('[data-ico]')) node.style.setProperty('--icon', `url('../node_modules/lucide/icons/${node.dataset.ico}.svg')`);
applyFlowPrefsToDocument();
await initTheme();
initWindowLayout();
document.documentElement.dataset.interfaceFont = localStorage.getItem('katman.interfaceFont') || 'system';
$('#modal').addEventListener('close', () => showAppUpdate(true));
initTools({ api, apply, toast, errorMsg, rerender: () => { if (page === 'motors' || ((!s?.setup || onboardingReopened) && page === 'office')) render(true) } });
document.addEventListener('change', event => {
  if (event.target.id === 'setupChatMode') { setChatMode(event.target.value); chatId = ''; }
  if (event.target.id === 'setupGitMode') {
    onboardingUseGithub = event.target.value === 'github';
    renderOnboarding();
  }
});
initGlobalImageCopy({ api, toast });
initGlobalDiffHover({ api });
initGlobalReportCapHover();
window.katman.onState(apply); apply(await api('state'));
window.katman.onBrowser?.(b => browserCtrl.setState(b));
window.katman.onLive?.(patch => {
  const merged = mergeLive(s, patch);
  if (!merged) return;
  s = merged;
  if (page === 'chat' && !document.hidden) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => chat(false));
  } else {
    apply(merged);
  }
});
initRendererStallReporter();
// Renderer donma izleyici: 500 ms üstü uzun görevleri toplayıp ana sürece bildirir.
function initRendererStallReporter() {
  if (typeof PerformanceObserver !== 'function') return;
  const pending = [];
  let flushTimer = 0;
  const flush = () => { flushTimer = 0; const batch = pending.splice(0); if (batch.length) api('perfStall', { stalls: batch }).catch(() => {}) };
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (e.duration >= 500) pending.push({ ms: Math.round(e.duration), at: Date.now(), page });
      if (pending.length && !flushTimer) flushTimer = setTimeout(flush, 2000);
    }).observe({ type: 'longtask', buffered: false });
  } catch { /* longtask desteklenmiyorsa izleyici kapalı kalır */ }
}
void loadRepo();
splash.ready();
{ // Crash recovery: offer to resume tasks cut off when the app last closed.
  const cut = (s.tasks || []).filter(t => t.interrupted && t.status === 'Beklemede');
  if (cut.length) {
    const bar = document.createElement('div'); bar.id = 'recoverBar'; bar.className = 'recover-bar'; bar.setAttribute('role', 'alert');
    bar.innerHTML = '<span>' + icon('life-buoy') + cut.length + ' görev uygulama kapanırken yarım kaldı.</span>' + btn('recoverAll', 'Hepsini sürdür', 'play', 'mini primary') + btn('recoverDismiss', 'Bekletmede bırak', 'x', 'mini');
    document.body.append(bar)
  }
}
window.addEventListener('katman-toast', e => { if (e?.detail) toast(String(e.detail)) });
window.addEventListener('katman-open-terminal', e => {
  const sid = e?.detail?.id || '';
  if (sid) pendingTermSession = sid;
  go('terminal');
});
// "Sohbete yapıştır": metni hedef oturumun taslağına ekler, ekleri bağlama koyar; göndermez.
async function sendCouncilChatDraft(ctx, text, destination) {
  await api('kanbanApplyCouncilPlan', {
    id: ctx.councilId, destination,
    editedDraft: { text, files: ctx.files, folders: ctx.folders }
  });
  delete ctx.councilId;
}
function pasteIntoChatDraft(target, session, paste) {
  const key = JSON.stringify([s.project, target, session]);
  const live = $('#chatInput');
  const isLive = live && live.dataset.key === key;
  const ctx = chatContext(s.project, key);
  if (paste.councilId && ctx.councilId && ctx.councilId !== paste.councilId) {
    toast('Bu sohbette başka bir Konsey planı taslakta bekliyor.');
    return;
  }
  const next = pasteIntoDraft(isLive ? live.value : (draft.get(key) || ''), paste.text);
  draft.set(key, next);
  if (isLive) live.value = next;
  if (paste.councilId) ctx.councilId = paste.councilId;
  const merged = mergeContextItems(ctx, paste.files, paste.folders);
  ctx.files = merged.files; ctx.folders = merged.folders;
}
function focusChatInputEnd() {
  requestAnimationFrame(() => {
    const ta = $('#chatInput'); if (!ta) return;
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
window.addEventListener('katman-open-council', async e => {
  try {
    const state = await api('state');
    const id = e.detail?.id;
    if (!state.councils?.some(c => c.id === id)) return toast('Konsey oturumu bulunamadı.');
    s = state;
    Object.assign(councilCtrl.ui, { selected: id, creating: false, focusedId: '', transferDrawer: '', feedTab: 'chat' });
    go('council');
  } catch (err) { toast(errorMsg(err)); }
});
window.addEventListener('katman-open-chat', async e => {
  const detail = e?.detail || {};
  try { s = await api('state') } catch { }
  const target = detail.target === NORMAL_TARGET ? NORMAL_TARGET : detail.target;
  if (!target) return;
  const session = target === NORMAL_TARGET ? (detail.sessionId || s.normalChats?.[0]?.id || '') : (detail.sessionId || '');
  if (detail.paste) pasteIntoChatDraft(target, session, detail.paste);
  await openSession(target, session);
  if (detail.paste) focusChatInputEnd();
});
window.katman.onFocusChat?.(id => { if (id) dispatch('openChat', { id }).catch(e => toast(e.message)) });



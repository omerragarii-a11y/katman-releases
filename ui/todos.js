// Canlı yapılacaklar: AI (Ekip lideri, bireysel ajan veya Normal CLI) tarafından oluşturulan canlı adım listesi.
import { esc, icon } from './shared.js';

export const TODO_META = Object.freeze({
  pending: ['circle', 'Bekliyor'],
  in_progress: ['loader-circle', 'Çalışıyor'],
  completed: ['circle-check', 'Tamamlandı'],
  interrupted: ['circle-pause', 'Yarım kaldı'],
  unverified: ['circle-help', 'Durum doğrulanamadı'],
  failed: ['circle-alert', 'Hata'],
  blocked: ['circle-slash', 'Engelli: bağlı olduğu iş hata verdi'],
  cancelled: ['circle-x', 'İptal']
});

export function todoProgress(items = []) {
  const list = items.filter(t => t.status !== 'cancelled');
  return { done: list.filter(t => t.status === 'completed').length, total: list.length };
}

// Model native TodoWrite/TaskCreate çağırmazsa, gerçek araç adımlarından canlı 3-4 maddelik Türkçe yapılacaklar listesi üretir.
export function deriveAutoTodos(steps = [], { running = false } = {}) {
  const work = (steps || []).filter(st => ['okuma', 'arama', 'düzenleme', 'komut', 'test', 'geçti', 'kaldı'].includes(st?.kind));
  if (!work.length) return [];
  const hasInspect = work.some(st => st.kind === 'okuma' || st.kind === 'arama');
  const edits = work.filter(st => st.kind === 'düzenleme');
  const hasEdit = edits.length > 0;
  const hasCmd = work.some(st => st.kind === 'komut' || st.kind === 'test' || st.kind === 'geçti' || st.kind === 'kaldı');
  const lastKind = work.at(-1)?.kind || '';
  const lastEditFile = edits.at(-1)?.basePath || edits.at(-1)?.target || '';
  const shortFile = lastEditFile ? String(lastEditFile).replace(/\\/g, '/').split('/').at(-1) : '';

  const items = [];
  if (hasInspect) {
    const active = running && !hasEdit && !hasCmd && (lastKind === 'okuma' || lastKind === 'arama');
    items.push({ text: 'Proje ve ilgili dosyaları incele', status: active ? 'in_progress' : 'completed' });
  }
  if (hasEdit) {
    const active = running && lastKind === 'düzenleme';
    items.push({ text: shortFile ? `Kod değişikliklerini uygula (${shortFile})` : 'Kod değişikliklerini uygula', status: active ? 'in_progress' : 'completed' });
  }
  if (hasCmd) {
    const active = running && (lastKind === 'komut' || lastKind === 'test');
    items.push({ text: work.some(st => st.kind === 'test' || st.kind === 'geçti' || st.kind === 'kaldı') ? 'Test ve doğrulamaları çalıştır' : 'Komutları çalıştır ve doğrula', status: active ? 'in_progress' : 'completed' });
  }
  if (running) {
    const anyInProgress = items.some(it => it.status === 'in_progress');
    items.push({ text: 'Sonucu özetle ve teslim et', status: anyInProgress ? 'pending' : 'in_progress' });
  } else if (items.length >= 2) {
    items.push({ text: 'Sonucu özetle ve teslim et', status: 'completed' });
  }
  return items.length >= 2 ? items : [];
}

// Bu sohbetteki en güncel listeli görev; çalışan görev önceliklidir.
export function todoTask(s, target, session = '') {
  const own = (s.tasks || []).filter(t => t.target === target && (t.session || '') === (session || '') && t.todos?.items?.length);
  return own.find(t => (s.running || []).includes(t.id)) || own.sort((a, b) => (a.todos.time || 0) - (b.todos.time || 0)).at(-1) || null;
}

function statusGlyph(status) {
  if (status === 'in_progress') {
    return '<span class="todo-ico todo-ico-work" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  }
  const [ico] = TODO_META[status] || TODO_META.pending;
  return '<span class="todo-ico" aria-hidden="true">' + icon(ico) + '</span>';
}

// Ekip çalışırken kullanıcı tek bir işi yönetir; çalışan iş durdurulur / yeniden başlatılır, bitmemiş iş atlanır.
const JOB_BUTTONS = [['stop', 'square', 'Bu işi durdur; lider kurtarma turunda karar verir'], ['retry', 'rotate-ccw', 'Bu işi baştan yeniden başlat'], ['skip', 'skip-forward', 'Bu işi atla; ekip onsuz devam eder']];
function jobControlsHtml(t, taskId) {
  if (!taskId || !t?.job || t.status === 'completed') return '';
  const allowed = t.status === 'in_progress' ? JOB_BUTTONS : JOB_BUTTONS.filter(([a]) => a === 'skip');
  return '<span class="todo-job-ctl">' + allowed.map(([action, ico, tip]) => '<button type="button" class="mini" data-action="jobControl" data-id="' + esc(taskId) + '" data-job="' + esc(t.job) + '" data-op="' + action + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '">' + icon(ico) + '</button>').join('') + '</span>';
}

export function todoRowHtml(t, taskId = '') {
  if (typeof taskId !== 'string') taskId = '';
  const status = t?.status || 'pending';
  const [, label] = TODO_META[status] || TODO_META.pending;
  const assignee = t?.assignee ? '<em class="todo-assignee">' + esc(t.assignee) + '</em>' : '';
  const stateBadge = status === 'unverified'
    ? '<em class="todo-state-tag is-unverified">doğrulanamadı</em>'
    : (status === 'interrupted' ? '<em class="todo-state-tag is-interrupted">yarım kaldı</em>' : '');
  const rev = Number(t?.revision) > 0 ? '<em class="todo-rev" title="Lider bu işi ' + Number(t.revision) + ' kez revizyona gönderdi">' + icon('rotate-ccw') + 'Revizyon ' + Number(t.revision) + '</em>' : '';
  return '<li class="todo-item todo-' + esc(status) + '" title="' + esc(label) + '">'
    + statusGlyph(status)
    + '<span class="todo-text">' + esc(t?.text || '') + '</span>'
    + stateBadge
    + rev
    + assignee
    + jobControlsHtml(t, taskId)
    + '</li>';
}

// Hem Özet modundaki sade canlı kartta hem Detaylı moddaki panelde ortak kullanılır.
export function renderTodoCard({ items = [], title = 'Yapılacaklar', running = false, compact = false } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const { done, total } = todoProgress(items);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const body = '<ol class="todo-list">' + items.map(todoRowHtml).join('') + '</ol>';
  if (compact && running) {
    return '<section class="todo-panel is-running is-summary-card" aria-label="Canlı yapılacaklar" aria-live="polite">' + body + '</section>';
  }
  const head = '<span>' + icon('list-checks') + esc(title) + '</span><small>' + done + '/' + total + '</small>'
    + '<span class="todo-bar" role="progressbar" aria-label="İlerleme" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '"><i style="width:' + pct + '%"></i></span>';
  return running
    ? '<section class="todo-panel is-running" aria-label="Canlı yapılacaklar" aria-live="polite"><header>' + head + '</header>' + body + '</section>'
    : '<details class="todo-panel"><summary>' + head + '</summary>' + body + '</details>';
}

export function formatWorkedTime(ms) {
  const sec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (!sec) return '';
  if (sec < 60) return sec + ' sn çalıştı';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + ' dk çalıştı';
  const hr = Math.floor(min / 60);
  const rem = min % 60;
  return rem ? hr + ' sa ' + rem + ' dk çalıştı' : hr + ' sa çalıştı';
}

// Tamamlanmış tek bir göreve/tura ait açılır-kapanır adım özeti ("4 dk çalıştı › · 2/3 adım")
export function renderTaskStepsPill({ items = [], durationMs = 0, id = '', open = false, title = '' } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const { done, total } = todoProgress(items);
  const allDone = total > 0 && done >= total;
  const unverifiedCount = items.filter(t => t.status === 'unverified').length;
  const failedCount = items.filter(t => t.status === 'failed').length;
  const interruptedCount = items.filter(t => t.status === 'interrupted').length;
  const ratioCls = allDone ? ' is-done' : (failedCount ? ' is-failed' : (unverifiedCount ? ' is-unverified' : (interruptedCount ? ' is-interrupted' : '')));
  const ratioIco = allDone ? 'circle-check' : (failedCount ? 'circle-alert' : (unverifiedCount ? 'circle-help' : (interruptedCount ? 'circle-pause' : 'circle')));
  const warnTag = unverifiedCount
    ? `<span class="task-steps-warn" title="${unverifiedCount} adımın tamamlandığı doğrulanamadı">· doğrulanamadı</span>`
    : (interruptedCount && !allDone ? '<span class="task-steps-warn is-interrupted" title="Görev yarım kaldı">· yarım kaldı</span>' : '');
  const worked = formatWorkedTime(durationMs);
  const body = '<ol class="todo-list">' + items.map(todoRowHtml).join('') + '</ol>';
  return '<details class="task-steps-pill' + (allDone ? ' is-all-done' : '') + (unverifiedCount ? ' has-unverified' : '') + '" data-task-steps="' + esc(id || 'steps') + '"' + (open ? ' open' : '') + '>'
    + '<summary title="' + esc(title || 'Görev adımlarını aç/kapat') + '">'
      + '<span class="task-steps-worked">' + esc(worked || 'Görev adımları') + icon('chevron-right') + '</span>'
      + '<span class="task-steps-ratio' + ratioCls + '">' + icon(ratioIco) + '<span>' + done + '/' + total + ' adım</span>' + warnTag + '</span>'
    + '</summary>'
    + '<div class="todo-panel is-task-drawer">' + body + '</div>'
  + '</details>';
}

export function todoPanel(s, target, session = '', { compact = false, runningOnly = false } = {}) {
  const task = todoTask(s, target, session);
  if (!task) return '';
  const running = (s.running || []).includes(task.id);
  if (runningOnly && !running) return '';
  const items = task.todos.items;
  const who = s.agents?.find(a => a.id === task.todos.agent)?.name || 'Ajan';
  const title = task.todos.owner === 'leader' ? 'Lider planı · ' + who : 'Yapılacaklar · ' + who;
  return renderTodoCard({ items, title, running, compact });
}

// Normal CLI oturumu için sabit dock'ta gösterilecek CANLI (yalnızca çalışırken) to-do durumunu seçer.
export function resolveNormalTodoDock(chat, collectStepsFn) {
  if (!chat) return null;
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  const liveMsg = msgs.findLast(m => m.role === 'assistant' && m.running);
  if (!liveMsg) return null;
  const steps = typeof collectStepsFn === 'function'
    ? collectStepsFn((liveMsg.steps || []).map(st => ({ ...st, task: liveMsg.id })), liveMsg.id)
    : [];
  const items = liveMsg.todos?.items?.length ? liveMsg.todos.items : deriveAutoTodos(steps, { running: true });
  return items.length ? { items, title: 'Yapılacaklar', running: true, durationMs: 0 } : null;
}

// Bireysel ajan veya ekip oturumu için sabit dock'ta gösterilecek CANLI (yalnızca çalışırken) to-do durumunu seçer.
export function resolveAgentTodoDock(s, target, session = '', collectStepsFn) {
  if (!s || !target) return null;
  const own = (s.tasks || []).filter(t => t.target === target && !t.queued && (t.session || '') === (session || ''));
  if (!own.length) return null;
  const runningIds = Array.isArray(s.running) ? s.running : [];
  const runningTask = own.find(t => runningIds.includes(t.id));
  if (!runningTask) return null;
  const steps = !runningTask.todos?.items?.length && typeof collectStepsFn === 'function'
    ? collectStepsFn(s.feed || [], runningTask.id)
    : [];
  const items = runningTask.todos?.items?.length ? runningTask.todos.items : deriveAutoTodos(steps, { running: true });
  if (!items.length) return null;
  const title = runningTask.todos?.owner === 'leader'
    ? 'Lider planı · ' + (s.agents?.find(a => a.id === runningTask.todos.agent)?.name || 'Lider')
    : 'Yapılacaklar';
  return { items, title, running: true, durationMs: 0, noteTask: runningTask.teamRun ? runningTask.id : '' };
}

// Sohbet alanında (composer üstü sol alt) sabit duran açılır-kapanır Yapılacaklar dock bileşeni.
export function todoDockHtml(state, { open = true } = {}) {
  const items = Array.isArray(state?.items) ? state.items : [];
  if (!items.length) return '';
  const running = Boolean(state?.running);
  const title = state?.title || 'Yapılacaklar';
  const { done, total } = todoProgress(items);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const allDone = !running && total > 0 && done >= total;
  const worked = !running ? formatWorkedTime(state?.durationMs || 0) : '';
  const activeItem = running ? items.find(t => t.status === 'in_progress') : null;
  const rowsHtml = items.map(t => todoRowHtml(t, running ? state?.noteTask || '' : '')).join('');
  return `<div class="todo-dock${open ? ' is-open' : ''}${running ? ' is-running' : ''}${allDone ? ' is-done' : ''}" role="region" aria-label="Yapılacaklar listesi">`
    + (open ? `<div class="todo-dock-card">`
      + `<div class="todo-dock-head">`
        + `<span class="todo-dock-head-title">${running ? '<span class="todo-dock-dot" aria-hidden="true"></span>' : icon(allDone ? 'circle-check' : 'list-checks')}<span>${esc(title)}</span></span>`
        + `<span class="todo-dock-head-meta">`
          + (worked ? `<span class="todo-dock-dur">${esc(worked)}</span>` : '')
          + `<small>${done}/${total} adım</small>`
          + `<span class="todo-bar" role="progressbar" aria-label="İlerleme" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="width:${pct}%"></i></span>`
          + (running && state?.noteTask ? `<button type="button" class="mini todo-dock-note" data-action="leaderNote" data-id="${esc(state.noteTask)}" title="Ekibi durdurmadan lidere ve sıradaki işlere not ilet">${icon('message-square-plus')}<span>Lidere not</span></button>` : '')
          + `<button type="button" class="todo-dock-close" data-todo-dock-toggle title="Küçült" aria-label="Yapılacaklar listesini küçült">${icon('chevron-down')}</button>`
        + `</span>`
      + `</div>`
      + `<ol class="todo-list todo-dock-list">${rowsHtml}</ol>`
    + `</div>` : '')
    + `<button type="button" class="todo-dock-trigger" data-todo-dock-toggle aria-expanded="${open}">`
      + (running ? '<span class="todo-dock-dot" aria-hidden="true"></span>' : `<span class="todo-dock-trig-ico">${icon(allDone ? 'circle-check' : 'list-checks')}</span>`)
      + `<span class="todo-dock-trig-label">${esc(title)}</span>`
      + `<span class="todo-dock-trig-ratio">${done}/${total} adım</span>`
      + (!open && activeItem?.text ? `<span class="todo-dock-trig-now" title="${esc(activeItem.text)}">${esc(activeItem.text)}</span>` : '')
      + (!open && !running && worked ? `<span class="todo-dock-trig-dur">${esc(worked)}</span>` : '')
      + `<span class="todo-dock-trig-chev">${icon(open ? 'chevron-down' : 'chevron-up')}</span>`
    + `</button>`
  + `</div>`;
}

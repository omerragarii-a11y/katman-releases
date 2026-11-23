// Canlı yapılacaklar: AI (Ekip lideri, bireysel ajan veya Normal CLI) tarafından oluşturulan canlı adım listesi.
import { esc, icon } from './shared.js';

export const TODO_META = Object.freeze({
  pending: ['circle', 'Bekliyor'],
  in_progress: ['loader-circle', 'Çalışıyor'],
  completed: ['circle-check', 'Tamamlandı'],
  cancelled: ['circle-x', 'İptal']
});

export function todoProgress(items = []) {
  const list = items.filter(t => t.status !== 'cancelled');
  return { done: list.filter(t => t.status === 'completed').length, total: list.length };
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

export function todoRowHtml(t) {
  const status = t?.status || 'pending';
  const [, label] = TODO_META[status] || TODO_META.pending;
  const assignee = t?.assignee ? '<em class="todo-assignee">' + esc(t.assignee) + '</em>' : '';
  return '<li class="todo-item todo-' + esc(status) + '" title="' + esc(label) + '">'
    + statusGlyph(status)
    + '<span class="todo-text">' + esc(t?.text || '') + '</span>'
    + assignee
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
  return running && done < total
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
  const worked = formatWorkedTime(durationMs);
  const body = '<ol class="todo-list">' + items.map(todoRowHtml).join('') + '</ol>';
  return '<details class="task-steps-pill' + (allDone ? ' is-all-done' : '') + '" data-task-steps="' + esc(id || 'steps') + '"' + (open ? ' open' : '') + '>'
    + '<summary title="' + esc(title || 'Görev adımlarını aç/kapat') + '">'
      + '<span class="task-steps-worked">' + esc(worked || 'Görev adımları') + icon('chevron-right') + '</span>'
      + '<span class="task-steps-ratio' + (allDone ? ' is-done' : '') + '">' + icon(allDone ? 'circle-check' : 'circle') + '<span>' + done + '/' + total + ' adım</span></span>'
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

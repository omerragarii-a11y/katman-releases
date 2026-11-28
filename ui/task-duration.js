// Görev kartı çalışma süresi rozeti. task.timing = { startedAt, runningSince, workedMs, endedAt } (bkz. task-timing.cjs).
import { esc, icon } from './shared.js';

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const TICK_MS = 1000;
const pad = n => String(n).padStart(2, '0');
const num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

export function formatDuration(ms) {
  const total = Math.max(0, Math.floor(num(ms) / SECOND));
  const d = Math.floor(total / 86400), h = Math.floor((total % 86400) / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (d) return `${d}g ${h}sa ${pad(m)}dk`;
  if (h) return `${h}sa ${pad(m)}dk ${pad(s)}sn`;
  if (m) return `${m}dk ${pad(s)}sn`;
  return `${s}sn`;
}

export function taskWorkedMs(task, now = Date.now()) {
  const t = task && task.timing && typeof task.timing === 'object' ? task.timing : null;
  if (!t) return 0;
  const since = num(t.runningSince);
  return num(t.workedMs) + (since ? Math.max(0, now - since) : 0);
}

export function taskDurationHtml(task, now = Date.now()) {
  const t = task && task.timing && typeof task.timing === 'object' ? task.timing : null;
  if (!t || !num(t.startedAt)) return '';
  const since = num(t.runningSince);
  const ms = taskWorkedMs(task, now);
  if (since) {
    return `<span class="taskcard-pill taskcard-duration is-running" title="Çalışma süresi (canlı)" data-task-timer="${esc(String(since))}" data-task-worked="${esc(String(num(t.workedMs)))}">${icon('timer')}<span class="taskcard-duration-val">${formatDuration(ms)}</span></span>`;
  }
  if (!ms) return '';
  const done = task.status === 'Bitti';
  const title = done ? `Toplam çalışma süresi: ${formatDuration(ms)}` : `Şimdiye kadar çalıştı: ${formatDuration(ms)}`;
  return `<span class="taskcard-pill taskcard-duration${done ? ' is-done' : ''}" title="${esc(title)}">${icon(done ? 'circle-check' : 'clock')}<span class="taskcard-duration-val">${formatDuration(ms)}</span></span>`;
}

// Panoyu yeniden çizmeden canlı sayaçları günceller.
function tickTimers() {
  if (document.hidden) return;
  const now = Date.now();
  for (const el of document.querySelectorAll('[data-task-timer]')) {
    const since = num(el.dataset.taskTimer);
    if (!since) continue;
    const val = el.querySelector('.taskcard-duration-val');
    const text = formatDuration(num(el.dataset.taskWorked) + Math.max(0, now - since));
    if (val && val.textContent !== text) val.textContent = text;
  }
}

let ticker = 0;
export function startTaskDurationTicker() {
  if (!ticker) ticker = setInterval(tickTimers, TICK_MS);
}

export const DURATION_UNITS = { SECOND, MINUTE, HOUR, DAY };

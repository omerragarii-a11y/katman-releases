'use strict';
// Ajan Rutinleri ve Hatirlaticilar (B6):
// Uygulama acikken zamanlanmis veya olay tetikli rutinler; erteleme (snooze) ve kullanici onayi kapisi.

const { randomUUID } = require('node:crypto');

const TRIGGERS = ['interval', 'daily', 'on_project_open', 'on_test_fail'];

function createRoutine(input = {}) {
  const title = String(input.title || '').trim().slice(0, 140);
  const prompt = String(input.prompt || '').trim().slice(0, 4000);
  if (!title || !prompt) throw Error('Rutin başlığı ve görev metni gerekli.');
  const trigger = TRIGGERS.includes(input.trigger) ? input.trigger : 'interval';
  const intervalMin = Math.max(5, Math.min(24 * 60, Number(input.intervalMin) || 60));
  const now = Number(input.now) || Date.now();
  return {
    id: randomUUID(),
    title,
    prompt,
    target: String(input.target || '').slice(0, 90),
    mode: ['individual', 'team', 'normal'].includes(input.mode) ? input.mode : 'individual',
    trigger,
    intervalMin,
    requireApproval: input.requireApproval !== false, // varsayilan acik kullanici onayi
    enabled: input.enabled !== false,
    snoozedUntil: 0,
    lastRunAt: 0,
    nextRunAt: trigger === 'interval' ? now + intervalMin * 60 * 1000 : 0,
    pendingApproval: false,
    createdAt: now
  };
}

function snoozeRoutine(routine, minutes = 30, now = Date.now()) {
  if (!routine) throw Error('Rutin bulunamadı.');
  const mins = Math.max(1, Math.min(24 * 60, Number(minutes) || 30));
  routine.snoozedUntil = now + mins * 60 * 1000;
  routine.pendingApproval = false;
  return routine;
}

class RoutineManager {
  constructor({ getRoutines = () => [], onDue = () => {}, onChanged = () => {}, nowFn = () => Date.now() } = {}) {
    this.getRoutines = getRoutines;
    this.onDue = onDue;
    this.onChanged = onChanged;
    this.nowFn = nowFn;
    this.timer = null;
  }

  start(pollMs = 30_000) {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), pollMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  tick(now = this.nowFn()) {
    const due = [];
    for (const r of this.getRoutines() || []) {
      if (!r || !r.enabled || r.trigger !== 'interval') continue;
      if (r.snoozedUntil && now < r.snoozedUntil) continue;
      if (r.pendingApproval) continue;
      if (r.nextRunAt && now < r.nextRunAt) continue;
      if (r.requireApproval) {
        r.pendingApproval = true;
        due.push({ routine: r, action: 'awaiting_approval' });
      } else {
        r.lastRunAt = now;
        r.nextRunAt = now + (Number(r.intervalMin) || 60) * 60 * 1000;
        due.push({ routine: r, action: 'run' });
        try { this.onDue(r); } catch {}
      }
    }
    if (due.length) this.onChanged();
    return due;
  }

  triggerEvent(eventName, now = this.nowFn()) {
    const fired = [];
    for (const r of this.getRoutines() || []) {
      if (!r || !r.enabled || r.trigger !== eventName) continue;
      if (r.snoozedUntil && now < r.snoozedUntil) continue;
      if (r.requireApproval) {
        r.pendingApproval = true;
        fired.push({ routine: r, action: 'awaiting_approval' });
      } else {
        r.lastRunAt = now;
        fired.push({ routine: r, action: 'run' });
        try { this.onDue(r); } catch {}
      }
    }
    if (fired.length) this.onChanged();
    return fired;
  }

  approve(routineId, now = this.nowFn()) {
    const r = (this.getRoutines() || []).find(x => x.id === routineId);
    if (!r) throw Error('Rutin bulunamadı.');
    r.pendingApproval = false;
    r.lastRunAt = now;
    if (r.trigger === 'interval') r.nextRunAt = now + (Number(r.intervalMin) || 60) * 60 * 1000;
    try { this.onDue(r); } catch {}
    this.onChanged();
    return r;
  }
}

module.exports = {
  TRIGGERS,
  createRoutine,
  snoozeRoutine,
  RoutineManager
};

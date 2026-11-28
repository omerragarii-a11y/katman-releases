'use strict';
// Görev kartı çalışma süresi: task.timing = { startedAt, runningSince, workedMs, endedAt }.
// workedMs yalnız biten çalışma dilimlerini toplar; aktif dilim runningSince'ten hesaplanır.

const num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

function readTiming(task) {
  const t = task && typeof task.timing === 'object' && task.timing ? task.timing : {};
  return { startedAt: num(t.startedAt), runningSince: num(t.runningSince), workedMs: num(t.workedMs), endedAt: num(t.endedAt) };
}

// Yeni çalışma dilimi başlatır. resume=true ise önceki süre korunur, aksi halde sıfırdan başlar.
// Zaten çalışan bir dilim varsa dokunmaz (çift başlatma süreyi bozmasın).
function beginTaskTiming(task, now = Date.now(), { resume = false } = {}) {
  if (!task) return null;
  const cur = readTiming(task);
  if (cur.runningSince) return task.timing;
  const keep = resume && cur.startedAt;
  task.timing = {
    startedAt: keep ? cur.startedAt : now,
    runningSince: now,
    workedMs: keep ? cur.workedMs : 0,
    endedAt: 0
  };
  return task.timing;
}

// Aktif dilimi kapatır ve süresini workedMs'e ekler.
function endTaskTiming(task, now = Date.now()) {
  if (!task) return null;
  const cur = readTiming(task);
  if (!cur.runningSince) return task.timing || null;
  task.timing = {
    startedAt: cur.startedAt || cur.runningSince,
    runningSince: 0,
    workedMs: cur.workedMs + Math.max(0, now - cur.runningSince),
    endedAt: now
  };
  return task.timing;
}

// Uygulama çökünce/kapanınca açık kalan dilimin gerçek bitişi bilinmez: dilim sayılmaz, biten süre korunur.
function abandonTaskTiming(task) {
  if (!task) return null;
  const cur = readTiming(task);
  if (!cur.runningSince) return task.timing || null;
  task.timing = { startedAt: cur.startedAt || cur.runningSince, runningSince: 0, workedMs: cur.workedMs, endedAt: cur.endedAt };
  return task.timing;
}

// Açılışta: yalnız dış uygulamada (Antigravity, Warp...) süren kartların sayacı devam eder,
// çünkü o iş Katman kapalıyken de sürer. Diğer açık dilimler kapatılır.
function settleTaskTimingsOnLoad(tasks) {
  for (const task of Array.isArray(tasks) ? tasks : []) {
    const externalLive = task?.status === 'Yapılıyor' && task.externalRun && !task.externalRun.completedAt;
    if (!externalLive) abandonTaskTiming(task);
  }
}

// Durum değişikliğine göre zamanlayıcıyı ayarlar (MCP / elle durum güncellemeleri için).
function syncTaskTimingToStatus(task, status, now = Date.now()) {
  if (!task) return null;
  if (status === 'Yapılıyor') return beginTaskTiming(task, now, { resume: true });
  if (status === 'Yapılacak') { delete task.timing; return null; }
  return endTaskTiming(task, now);
}

module.exports = { readTiming, beginTaskTiming, endTaskTiming, abandonTaskTiming, settleTaskTimingsOnLoad, syncTaskTimingToStatus };

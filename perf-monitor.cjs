// Performans izleyici: ana süreç donmaları, renderer uzun görevleri ve motor tur süreleri.
// Veriler yalnızca bellekte tutulur; dışarı gönderilmez.
const MAX_STALLS = 60, MAX_TURNS = 200, RECENT_STALLS = 20, MAX_REPORTED = 20, MAX_STALL_MS = 600000;

function push(list, item, max) { list.push(item); if (list.length > max) list.splice(0, list.length - max) }
function median(values) {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

function createPerfMonitor({ intervalMs = 250, thresholdMs = 250, now = () => performance.now(), clock = () => Date.now() } = {}) {
  const stalls = [], turns = [];
  let timer = null, last = 0;

  function sample() {
    const t = now(), lag = t - last - intervalMs;
    last = t;
    if (lag >= thresholdMs) push(stalls, { source: 'main', ms: Math.round(lag), at: clock() }, MAX_STALLS);
  }
  function start() {
    if (timer) return;
    last = now();
    timer = setInterval(sample, intervalMs);
    timer.unref?.();
  }
  function stop() { clearInterval(timer); timer = null }

  function rendererStalls(list) {
    for (const x of (Array.isArray(list) ? list : []).slice(0, MAX_REPORTED)) {
      const ms = Number(x?.ms);
      if (!Number.isFinite(ms) || ms <= 0) continue;
      push(stalls, { source: 'renderer', ms: Math.min(Math.round(ms), MAX_STALL_MS), at: Number(x.at) || clock(), page: String(x.page || '').slice(0, 40) }, MAX_STALLS);
    }
  }

  // Bir motor turunu izler: başlangıçtan ilk olaya, ilk metin parçasına ve bitişe kadar geçen süre.
  function trackTurn({ engine = '', model = '', pooled = false, kind = '' } = {}) {
    const t0 = now();
    const rec = { engine: String(engine || '?'), model: String(model || ''), pooled: !!pooled, kind: String(kind || ''), startedAt: clock(), firstEventMs: null, firstTokenMs: null, totalMs: null, ok: null };
    return {
      activity(detail) {
        if (rec.totalMs != null) return;
        const elapsed = Math.round(now() - t0);
        if (rec.firstEventMs == null) rec.firstEventMs = elapsed;
        if (detail?.delta && rec.firstTokenMs == null) rec.firstTokenMs = elapsed;
      },
      end(ok) {
        if (rec.totalMs != null) return;
        rec.totalMs = Math.round(now() - t0);
        rec.ok = !!ok;
        push(turns, rec, MAX_TURNS);
      },
    };
  }

  function summary() {
    const byEngine = {};
    for (const t of turns) (byEngine[t.engine] ||= []).push(t);
    const engines = Object.fromEntries(Object.entries(byEngine).map(([id, list]) => {
      const warm = list.filter(t => t.pooled), cold = list.filter(t => !t.pooled);
      return [id, {
        turns: list.length,
        failed: list.filter(t => t.ok === false).length,
        firstEventMs: median(list.map(t => t.firstEventMs)),
        firstTokenMs: median(list.map(t => t.firstTokenMs)),
        totalMs: median(list.map(t => t.totalMs)),
        warmFirstEventMs: median(warm.map(t => t.firstEventMs)),
        coldFirstEventMs: median(cold.map(t => t.firstEventMs)),
      }];
    }));
    return {
      engines,
      stalls: stalls.slice(-RECENT_STALLS),
      mainStalls: stalls.filter(s => s.source === 'main').length,
      rendererStalls: stalls.filter(s => s.source === 'renderer').length,
      worstStallMs: stalls.reduce((m, s) => Math.max(m, s.ms), 0),
    };
  }

  return { start, stop, sample, rendererStalls, trackTurn, summary };
}

module.exports = { createPerfMonitor, median };

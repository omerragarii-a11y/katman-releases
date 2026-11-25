// Tamamlanan görev / tur sonrası "Görev öncesi -> görev sonrası" kullanım hakları raporu.
import { esc, icon, mark, registry, stamp } from './shared.js';

const MODE_LABEL = Object.freeze({
  normal: 'Normal CLI',
  agent: 'Bireysel ajan',
  team: 'Ekip görevi'
});

function shortResetLeft(resetsAt, now = Date.now()) {
  if (!Number.isFinite(resetsAt)) return '';
  const left = resetsAt * 1000 - now;
  if (left <= 0) return 'şimdi';
  const mins = Math.ceil(left / 60000);
  if (mins < 60) return mins + 'dk';
  const hrs = Math.floor(mins / 60), rem = mins % 60;
  if (hrs < 24) return rem ? `${hrs}s ${rem}dk` : `${hrs}s`;
  const days = Math.floor(hrs / 24), rHrs = hrs % 24;
  return rHrs ? `${days}g ${rHrs}s` : `${days}g`;
}

function windowTone(w) {
  if (!w) return 'flat';
  if (w.reset) return 'reset';
  const d = Number(w.delta);
  if (!Number.isFinite(d) || d <= 0) return 'flat';
  if (d >= 20) return 'high';
  if (d >= 8) return 'med';
  return 'low';
}

function engineWorstTone(eng) {
  const rank = { flat: 0, low: 1, reset: 2, med: 3, high: 4 };
  let best = 'flat';
  for (const w of eng?.windows || []) {
    const t = windowTone(w);
    if ((rank[t] || 0) > (rank[best] || 0)) best = t;
  }
  return best;
}

function deltaText(w, { compact = false } = {}) {
  if (!w) return '';
  if (w.reset) return compact ? '↻ yenilendi' : 'Pencere yenilendi';
  if (w.delta === null || w.delta === undefined || !Number.isFinite(w.delta)) return `%${w.after}`;
  return w.delta > 0 ? `+%${w.delta}` : '+%0';
}

function renderSummaryContent(engines) {
  if (engines.length === 1) {
    const eng = engines[0];
    const engName = eng.shortName || registry[eng.engine]?.name || eng.name || eng.engine;
    const chips = (eng.windows || []).slice(0, 3).map(w => {
      const tone = windowTone(w);
      const flow = w.before !== null && w.before !== undefined ? `%${w.before}→%${w.after}` : `%${w.after}`;
      return `<span class="tqr-sum-chip is-${tone}">`
        + `<span class="tqr-sum-lbl">${esc(w.shortLabel || w.label)}</span>`
        + `<span class="tqr-sum-nums mono">${esc(flow)}</span>`
        + `<em class="tqr-sum-delta mono">${esc(deltaText(w, { compact: true }))}</em>`
      + `</span>`;
    }).join('');
    return `<span class="tqr-sum-eng">${mark(eng.engine)}<b>${esc(engName)}</b></span>`
      + `<span class="tqr-sum-wins">${chips}</span>`
      + `<span class="tqr-sum-chev">${icon('chevron-down')}</span>`;
  }

  const chips = engines.map(eng => {
    const engName = eng.shortName || registry[eng.engine]?.name || eng.name || eng.engine;
    const tone = engineWorstTone(eng);
    const parts = (eng.windows || []).slice(0, 2).map(w => {
      const lbl = w.shortLabel || w.label;
      const val = w.reset ? '↻' : (Number.isFinite(w.delta) ? `+%${w.delta}` : `%${w.after}`);
      return `${lbl} ${val}`;
    }).join(' · ');
    return `<span class="tqr-sum-chip is-eng is-${tone}">`
      + `${mark(eng.engine)}`
      + `<b>${esc(engName)}</b>`
      + `<em class="tqr-sum-delta mono">${esc(parts)}</em>`
    + `</span>`;
  }).join('');
  return `<span class="tqr-sum-head">${icon('gauge')}<b>Kota</b></span>`
    + `<span class="tqr-sum-wins">${chips}</span>`
    + `<span class="tqr-sum-chev">${icon('chevron-down')}</span>`;
}

function renderWindowCard(eng, w, now) {
  const tone = windowTone(w);
  const before = w.before !== null && w.before !== undefined ? Math.min(100, Math.max(0, Math.round(w.before))) : null;
  const after = Math.min(100, Math.max(0, Math.round(w.after ?? 0)));
  const resetLeft = w.resetsAt ? shortResetLeft(w.resetsAt, now) : '';
  const resetTip = w.resetsAt ? 'Sıfırlama: ' + stamp(w.resetsAt * 1000) : '';
  let barInner = '';
  if (w.reset) {
    barInner = `<i class="tqr-bar-reset" style="width:${after}%"></i>`;
  } else if (before !== null && after > before) {
    const addW = Math.min(100 - before, after - before);
    barInner = `<i class="tqr-bar-base" style="width:${before}%"></i><i class="tqr-bar-delta is-${tone}" style="left:${before}%;width:${addW}%"></i>`;
  } else {
    barInner = `<i class="tqr-bar-base" style="width:${after}%"></i>`;
  }
  return `<div class="tqr-win is-${tone}">`
    + `<div class="tqr-win-top">`
      + `<span class="tqr-win-lbl">${esc(w.label)}</span>`
      + `<span class="tqr-win-badge is-${tone}">${w.reset ? icon('refresh-cw') : ''}<span class="mono">${esc(deltaText(w))}</span></span>`
    + `</div>`
    + `<div class="tqr-win-nums">`
      + `<span class="tqr-val-flow mono">`
        + (before !== null ? `<span class="tqr-before">%${before}</span><span class="tqr-arrow" aria-hidden="true">→</span>` : '')
        + `<strong class="tqr-after">%${after}</strong>`
      + `</span>`
      + (resetLeft ? `<span class="tqr-reset-time mono" title="${esc(resetTip)}">Sıfırlama: ${esc(resetLeft)}</span>` : '')
    + `</div>`
    + `<div class="tqr-bar" role="progressbar" aria-label="${esc((eng.name || eng.engine) + ' ' + w.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${after}">${barInner}</div>`
  + `</div>`;
}

export function renderTurnQuotaPill(report, { id = '', open = false, now = Date.now() } = {}) {
  const engines = Array.isArray(report?.engines) ? report.engines.filter(e => Array.isArray(e?.windows) && e.windows.length) : [];
  if (!engines.length) return '';
  const modeLabel = MODE_LABEL[report.mode] || 'Görev raporu';
  const engineScope = engines.length > 1 ? `${engines.length} motor` : (engines[0].name || registry[engines[0].engine]?.name || engines[0].engine);
  const bodyEngines = engines.map(eng => {
    const name = eng.name || registry[eng.engine]?.name || eng.engine;
    const winsHtml = eng.windows.map(w => renderWindowCard(eng, w, now)).join('');
    return `<section class="tqr-engine" data-quota-engine="${esc(eng.engine)}">`
      + `<header class="tqr-eng-head">${mark(eng.engine)}<strong>${esc(name)}</strong></header>`
      + `<div class="tqr-win-grid${eng.windows.length === 1 ? ' is-single' : ''}">${winsHtml}</div>`
    + `</section>`;
  }).join('');

  return `<details class="turn-quota-pill${engines.length > 1 ? ' is-multi' : ''}" data-turn-quota="${esc(id || 'quota')}"${open ? ' open' : ''}>`
    + `<summary title="Görev öncesi → görev sonrası kullanım hakları raporunu aç/kapat">${renderSummaryContent(engines)}</summary>`
    + `<div class="tqr-card">`
      + `<div class="tqr-card-head">`
        + `<span class="tqr-card-title">${icon('gauge')}<span>Görev öncesi → görev sonrası</span></span>`
        + `<span class="tqr-card-sub">${esc(modeLabel)} · ${esc(engineScope)}</span>`
      + `</div>`
      + `<div class="tqr-engines">${bodyEngines}</div>`
    + `</div>`
  + `</details>`;
}

// Oturum boyunca tamamlanan tüm görevlerin / turların kota tüketimlerini (5 saatlik, Haftalık vb.) motor bazında toplar.
export function aggregateSessionQuota(reports = []) {
  const valid = (Array.isArray(reports) ? reports : []).filter(r => Array.isArray(r?.engines) && r.engines.length);
  const byEng = new Map();
  for (const rep of valid) {
    for (const eng of rep.engines) {
      if (!eng?.engine || !Array.isArray(eng.windows) || !eng.windows.length) continue;
      let rec = byEng.get(eng.engine);
      if (!rec) {
        rec = {
          engine: eng.engine,
          name: eng.name || registry[eng.engine]?.name || eng.engine,
          shortName: eng.shortName || registry[eng.engine]?.name || eng.engine,
          windows: new Map()
        };
        byEng.set(eng.engine, rec);
      }
      for (const w of eng.windows) {
        const key = String(w.key || w.id || w.label || '').trim();
        if (!key) continue;
        let wRec = rec.windows.get(key);
        if (!wRec) {
          wRec = {
            key,
            label: w.label || key,
            shortLabel: w.shortLabel || w.label || key,
            totalDelta: 0,
            latestAfter: null,
            resetsAt: null,
            resetCount: 0
          };
          rec.windows.set(key, wRec);
        }
        if (w.reset) {
          wRec.resetCount++;
          if (Number.isFinite(w.after) && w.after > 0) wRec.totalDelta += Math.round(w.after);
        } else if (Number.isFinite(w.delta) && w.delta > 0) {
          wRec.totalDelta += Math.round(w.delta);
        }
        if (Number.isFinite(w.after)) wRec.latestAfter = Math.min(100, Math.max(0, Math.round(w.after)));
        if (Number.isFinite(w.resetsAt)) wRec.resetsAt = w.resetsAt;
      }
    }
  }
  return {
    turnsWithQuota: valid.length,
    engines: [...byEng.values()].map(e => ({
      engine: e.engine,
      name: e.name,
      shortName: e.shortName,
      windows: [...e.windows.values()]
    }))
  };
}

export function renderSessionQuotaCard(reports = [], { title = 'Oturum kota tüketimi', now = Date.now() } = {}) {
  const agg = aggregateSessionQuota(reports);
  if (!agg.engines.length) return '';
  const multi = agg.engines.length > 1;
  const engHtml = agg.engines.map(eng => {
    const rows = eng.windows.map(w => {
      const tone = w.totalDelta >= 20 ? 'high' : w.totalDelta >= 8 ? 'med' : w.totalDelta > 0 ? 'low' : 'flat';
      const pctBar = Math.min(100, Math.max(0, w.latestAfter ?? w.totalDelta));
      const resetLeft = w.resetsAt ? shortResetLeft(w.resetsAt, now) : '';
      return `<div class="sqc-win is-${tone}">`
        + `<div class="sqc-win-top">`
          + `<span class="sqc-win-lbl">${esc(w.label)}</span>`
          + `<span class="sqc-win-vals mono">`
            + `<strong class="sqc-delta is-${tone}">+%${w.totalDelta}</strong>`
            + (w.latestAfter !== null ? `<small class="sqc-now">(%${w.latestAfter})</small>` : '')
          + `</span>`
        + `</div>`
        + `<div class="sqc-bar"><i style="width:${pctBar}%"></i></div>`
        + (resetLeft ? `<div class="sqc-win-sub mono">Sıfırlama: ${esc(resetLeft)}</div>` : '')
      + `</div>`;
    }).join('');
    return `<div class="sqc-eng" data-sqc-engine="${esc(eng.engine)}">`
      + (multi ? `<div class="sqc-eng-head">${mark(eng.engine)}<strong>${esc(eng.name)}</strong></div>` : '')
      + `<div class="sqc-wins">${rows}</div>`
    + `</div>`;
  }).join('');

  return `<div class="session-quota-card">`
    + `<div class="sqc-head">`
      + `<span class="sqc-title">${icon('gauge')}<span>${esc(title)}</span></span>`
      + `<span class="sqc-meta mono">${agg.turnsWithQuota} tur</span>`
    + `</div>`
    + `<div class="sqc-body">${engHtml}</div>`
  + `</div>`;
}

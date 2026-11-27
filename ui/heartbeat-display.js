// Kalp atışı görünümü: durumu insan tarafından okunabilir dizeye ve HTML işaretlemesine çevir.

const HEARTBEAT_COLORS = {
  calisiyor: '#8b5cf6',      // violet
  sessiz: '#f59e0b',          // amber
  'izin-bekliyor': '#06b6d4', // cyan
  'takildi-supheli': '#ef4444' // red
};

const HEARTBEAT_ICONS = {
  calisiyor: '◀',
  sessiz: '⚠',
  'izin-bekliyor': '⏸',
  'takildi-supheli': '✕'
};

export function formatHeartbeatTime(ms) {
  if (ms < 1000) return '< 1 sn';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec} sn`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${min} dk`;
}

// Kalp atışı durumunu rozet metni olarak döner (kısa, insan tarafından okunabilir).
// Örnek: "Sessiz 2 dk", "İzin bekliyor", "Çalışıyor"
export function formatHeartbeatCompact(heartbeat) {
  if (!heartbeat) return '';

  const { silentMs, state } = heartbeat;

  if (state === 'izin-bekliyor') return 'İzin bekliyor';
  if (state === 'takildi-supheli') return `Takılmış ${formatHeartbeatTime(silentMs)}`;
  if (state === 'sessiz') return `Sessiz ${formatHeartbeatTime(silentMs)}`;
  return 'Çalışıyor';
}

// Kalp atışı durumunu detaylı metni olarak döner.
// Örnek: "Çalışıyor 1:20 · Sessiz 2 dk"
export function formatHeartbeatFull(heartbeat) {
  if (!heartbeat) return '';

  const { elapsedMs, silentMs, state } = heartbeat;
  const elapsed = formatHeartbeatTime(elapsedMs);

  if (state === 'izin-bekliyor') return `${elapsed} · İzin bekliyor`;
  if (state === 'takildi-supheli') return `${elapsed} · Takılmış ${formatHeartbeatTime(silentMs)}`;
  if (state === 'sessiz') return `${elapsed} · Sessiz ${formatHeartbeatTime(silentMs)}`;
  return `Çalışıyor ${elapsed}`;
}

// Birden çok kalp atışı için özet: "2 çalışıyor, 1 sessiz"
export function summarizeHeartbeats(heartbeats) {
  if (!Array.isArray(heartbeats) || !heartbeats.length) return '';

  const counts = { calisiyor: 0, sessiz: 0, 'izin-bekliyor': 0, 'takildi-supheli': 0 };
  for (const hb of heartbeats) {
    if (hb && hb.state) counts[hb.state]++;
  }

  const parts = [];
  if (counts.calisiyor > 0) parts.push(`${counts.calisiyor} çalışıyor`);
  if (counts['izin-bekliyor'] > 0) parts.push(`${counts['izin-bekliyor']} izin bekliyor`);
  if (counts.sessiz > 0) parts.push(`${counts.sessiz} sessiz`);
  if (counts['takildi-supheli'] > 0) parts.push(`${counts['takildi-supheli']} takılmış`);

  return parts.join(', ') || '';
}

// HTML rozet olarak döner.
// Örnek: <span class="hb-badge hb-state-sessiz" title="Sessiz 2 dk">⚠ Sessiz 2 dk</span>
export function heartbeatBadgeHtml(heartbeat, { title = '' } = {}) {
  if (!heartbeat || !heartbeat.state) return '';

  const state = heartbeat.state;
  const text = formatHeartbeatCompact(heartbeat);
  const icon = HEARTBEAT_ICONS[state] || '·';
  const color = HEARTBEAT_COLORS[state] || '#6b7280';
  const displayTitle = title || formatHeartbeatFull(heartbeat);

  const escapedText = String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const escapedTitle = String(displayTitle)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  return `<span class="hb-badge hb-state-${state}" title="${escapedTitle}" style="color: ${color}"><span class="hb-icon">${icon}</span> ${escapedText}</span>`;
}

// Status şeridi olarak döner (Normal Chat canlı durum satırı için).
// Süre zaten yanındaki <time class="summary-live-elapsed"> içinde gösterildiğinden
// tekrar eden saniye sayacı yazılmaz; sade durum kapsülü üretilir.
export function heartbeatStatusLineHtml(heartbeat) {
  if (!heartbeat || !heartbeat.state) return '';

  const state = heartbeat.state;
  const text = formatHeartbeatCompact(heartbeat);
  const fullTitle = formatHeartbeatFull(heartbeat);

  const escapeHtml = s => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  return `<span class="hb-status-line hb-state-${escapeHtml(state)}" title="${escapeHtml(fullTitle)}"><i class="hb-dot" aria-hidden="true"></i><span>${escapeHtml(text)}</span></span>`;
}

// Kalp atışı sınıflandırıcı: tur içi durumunu gerçek zamanlı olarak türetir.
// Yalnız hesaplama: hiçbir durum güncellenmez, salt izleme için kullanılır.

const DEFAULT_WARN_IDLE_MS = 2 * 60 * 1000;
const DEFAULT_TOOL_IDLE_MS = 6 * 60 * 1000;
const DEFAULT_THINK_IDLE_MS = 8 * 60 * 1000;
const DEFAULT_APPROVAL_STALL_MS = 20 * 1000;

// İç durum türleri: 'calisiyor', 'sessiz', 'izin-bekliyor', 'takildi-supheli'
function classifyHeartbeat(turnState, now = Date.now()) {
  if (!turnState || typeof turnState !== 'object') {
    return {
      startedAt: now,
      lastEventAt: now,
      elapsedMs: 0,
      silentMs: 0,
      state: 'calisiyor'
    };
  }

  const startedAt = Number(turnState.startedAt) || now;
  const lastEventAt = Number(turnState.lastEventAt) || startedAt;
  const elapsedMs = Math.max(0, now - startedAt);
  const silentMs = Math.max(0, now - lastEventAt);

  // İzin bekleme durumu kontrolü
  if (turnState.awaitingApproval) {
    return { startedAt, lastEventAt, elapsedMs, silentMs, state: 'izin-bekliyor' };
  }

  // Eşikleri al (agent config'ten veya varsayılan)
  const cfg = turnState.timeouts || {};
  const warnIdleMs = Number(cfg.warnIdleMs) || Math.min(DEFAULT_WARN_IDLE_MS, Math.floor(DEFAULT_TOOL_IDLE_MS / 2));
  const toolIdleMs = Number(cfg.toolIdleMs) || DEFAULT_TOOL_IDLE_MS;
  const thinkIdleMs = Number(cfg.thinkIdleMs) || DEFAULT_THINK_IDLE_MS;
  const inTool = turnState.inTool || false;
  const limitMs = inTool ? toolIdleMs : thinkIdleMs;

  // Şüpheli takılı: hard limit yaklaşıyor
  const hardMs = Math.max(DEFAULT_TOOL_IDLE_MS, limitMs * 2);
  if (silentMs > hardMs * 0.75) {
    return { startedAt, lastEventAt, elapsedMs, silentMs, state: 'takildi-supheli' };
  }

  // Sessiz: uyarı eşiğini geçti
  if (silentMs > warnIdleMs) {
    return { startedAt, lastEventAt, elapsedMs, silentMs, state: 'sessiz' };
  }

  return { startedAt, lastEventAt, elapsedMs, silentMs, state: 'calisiyor' };
}

// Kalp atışı durumunu insan tarafından okunabilir dizeye çevir.
// Örnek: "Çalışıyor 1:20 · Sessiz 2 dk"
function formatHeartbeat(heartbeat, { compact = false } = {}) {
  if (!heartbeat) return '';

  const { elapsedMs, silentMs, state } = heartbeat;
  const formatTime = (ms) => {
    if (ms < 1000) return '< 1 sn';
    const totalSec = Math.floor(ms / 1000);
    if (totalSec < 60) return `${totalSec} sn`;
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return sec > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${min} dk`;
  };

  if (compact) {
    // Kısa rozet için: "Sessiz 2 dk" veya "İzin bekliyor"
    if (state === 'izin-bekliyor') return 'İzin bekliyor';
    if (state === 'takildi-supheli') return `Takılmış ${formatTime(silentMs)}`;
    if (state === 'sessiz') return `Sessiz ${formatTime(silentMs)}`;
    return 'Çalışıyor';
  }

  // Uzun format: "Çalışıyor 1:20 · Sessiz 2 dk"
  const elapsed = formatTime(elapsedMs);
  if (state === 'izin-bekliyor') {
    return `${elapsed} · İzin bekliyor`;
  }
  if (state === 'takildi-supheli') {
    return `${elapsed} · Takılmış ${formatTime(silentMs)}`;
  }
  if (state === 'sessiz') {
    return `${elapsed} · Sessiz ${formatTime(silentMs)}`;
  }
  return `Çalışıyor ${elapsed}`;
}

// Birden çok ajan/görev için özet: "2 çalışıyor, 1 sessiz, 1 takılmış"
function summarizeHeartbeats(heartbeats) {
  if (!Array.isArray(heartbeats) || !heartbeats.length) {
    return '';
  }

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

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// Codex rollout JSONL dosyasından son aktivite zamanını ve oturum durumunu okur (salt okunur).
function readCodexRolloutHeartbeat(sessionId, homeDir = null) {
  if (!sessionId || typeof sessionId !== 'string') return null;
  const home = homeDir || os.homedir();
  const base = path.join(home, '.codex', 'sessions');
  if (!fs.existsSync(base)) return null;
  const walk = (dir, depth = 0) => {
    if (depth > 5) return null;
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          const hit = walk(full, depth + 1);
          if (hit) return hit;
        } else if (e.isFile() && e.name.endsWith('.jsonl') && e.name.includes(sessionId)) {
          const st = fs.statSync(full, { throwIfNoEntry: false });
          if (st && !st.isSymbolicLink()) return { file: full, lastEventAt: st.mtimeMs, size: st.size };
        }
      }
    } catch {}
    return null;
  };
  return walk(base, 0);
}

module.exports = {
  classifyHeartbeat,
  formatHeartbeat,
  summarizeHeartbeats,
  readCodexRolloutHeartbeat,
  DEFAULT_WARN_IDLE_MS,
  DEFAULT_TOOL_IDLE_MS,
  DEFAULT_THINK_IDLE_MS,
  DEFAULT_APPROVAL_STALL_MS
};

'use strict';
// Hata sınıflandırması: motor çökmesi, kota, zaman aşımı, izin, boş çıktı, iptal, veya diğer.
// Sahte başarı tespiti: dosya değişikliği yok ama iş başarılı dedi -> şüpheli, bir kez revision gönder.

const {quotaHit}=require('./quota.cjs');

// Transient error pattern: network, timeout, process crash, overload
const TRANSIENT_RE=/Zaman aşımı:|Motor yanıt üretmedi|rate.?limit|\b429\b|\b5\d\d\b|overloaded|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|fetch failed/i;

// Process crash/spawn errors
const CRASH_RE=/spawn|ENOENT|ESRCH|EBADF|EPIPE|fork|execFile|EACCES|EAGAIN|EMFILE|ENFILE|ENOMEM/i;

function classifyFailure(error, output = '', meta = {}) {
  const msg = String(error?.message || error || '');
  const out = String(output || '');

  // Explicit classifications
  if (error?.code === 'ERR_CANCELLED' || error?.name === 'AbortError') {
    return { class: 'cancelled', label: 'İptal edildi' };
  }

  // Quota hit
  if (quotaHit(msg) || quotaHit(out)) {
    return { class: 'quota', label: 'Kota limitine ulaşıldı' };
  }

  // Permission denied
  if (/permission|EPERM|EACCES|\b403\b|Forbidden|unauthorized|access denied|izin reddedildi/i.test(msg)) {
    return { class: 'permission', label: 'İzin reddedildi' };
  }

  // Timeout
  if (/Zaman aşımı|timeout|ETIMEDOUT|timed out|took too long|süre sınırını aştı/i.test(msg)) {
    return { class: 'timeout', label: 'Zaman aşımı' };
  }

  // Motor hiç yanıt üretmedi
  if (/Motor yanıt üretmedi|boş yanıt|empty response|no output/i.test(msg)) {
    return { class: 'empty', label: 'Boş çıktı' };
  }

  // Process crash / spawn error
  if (CRASH_RE.test(msg) || /exited with code|spawn failed|ENOENT|Cannot find/i.test(out)) {
    return { class: 'crash', label: 'İşlem çöktü' };
  }

  // Empty output (but not necessarily an error) - only if error object exists but is empty
  if (!msg.trim() && error && !out.trim()) {
    return { class: 'empty', label: 'Boş çıktı' };
  }

  // Transient (network, overload, etc.)
  if (TRANSIENT_RE.test(msg)) {
    return { class: 'crash', label: 'Geçici hata (ağ/aşırı yük)' };
  }

  // Everything else
  return { class: 'other', label: 'Diğer hata' };
}

// Fake success detection: job reports success but no file changes in gitSnapshot
function isSuspiciousSuccess(jobOutput, beforeSnapshot, afterSnapshot) {
  if (!beforeSnapshot || !afterSnapshot) return false;
  if (!(beforeSnapshot instanceof Map) || !(afterSnapshot instanceof Map)) return false;

  // Check if any files changed
  const before = new Set(beforeSnapshot.keys());
  const after = new Set(afterSnapshot.keys());

  // No changes if same keys and same mtimes
  let changed = false;
  if (before.size !== after.size) changed = true;
  else {
    for (const key of after) {
      if (!before.has(key) || beforeSnapshot.get(key) !== afterSnapshot.get(key)) {
        changed = true;
        break;
      }
    }
  }

  // If job claims success but nothing changed, that's suspicious
  // Especially for write-access jobs that should create/modify files
  return !changed && jobOutput && /success|completed|done|✓|✅/i.test(String(jobOutput).slice(-500));
}

// Yazma yetkili iş dosya değiştirmesi gerektiğini söylüyor ama hiç dosya değişmediyse bir kez yeniden teslim istenir.
const EDIT_VERBS=/\b(edit|implement|add|fix|write|create|update|refactor|change|modify|ekle|düzelt|yaz|oluştur|güncelle|değiştir|uygula|taşı|kaldır|sil)/i;
const NO_CHANGE_OK=/(değişiklik gerekmedi|değişiklik gerekmiyor|zaten (var|mevcut|yapılmış)|no changes? (were )?needed|already (exists|implemented|done)|nothing to change)/i;
const NO_CHANGE_NOTE='Supervisor check: your job asked for file changes but no file in the project changed. If the change is truly not needed, say so explicitly with the reason; otherwise make the change now.';
function needsNoChangeRetry({access='',jobText='',output='',changedFiles=0}={}){
  if(changedFiles>0||!['write','full'].includes(access))return false;
  if(!EDIT_VERBS.test(String(jobText)))return false;
  return !NO_CHANGE_OK.test(String(output));
}

module.exports = {
  needsNoChangeRetry,
  NO_CHANGE_NOTE,
  classifyFailure,
  isSuspiciousSuccess,
  TRANSIENT_RE,
  CRASH_RE
};

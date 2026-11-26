'use strict';
// Tur Bazli Diff Inceleme, Dosya Yorumlari, Degisiklik Istegi, Kanit Kapisi, DoD ve Coklu Repo Diff (E12).
// Normal Sohbet, Bireysel Ajan ve Ekip Modu icin ortak cekirdek.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const DEFAULT_DOD = [
  { id: 'dod-diff', text: 'Değişen dosyalar gözden geçirildi', done: false, required: true },
  { id: 'dod-tests', text: 'Test / doğrulama kanıtı kontrol edildi', done: false, required: true },
  { id: 'dod-secrets', text: 'Gizli bilgi veya geçici dosya kalmadığı doğrulandı', done: false, required: false }
];

function ensureReviewStore(state) {
  state.diffReviews ||= {};
  return state.diffReviews;
}

function getOrCreateReview(state, key, { files = [], title = '', verification = null, round = 1 } = {}) {
  const store = ensureReviewStore(state);
  const k = String(key || '').slice(0, 120);
  if (!k) throw Error('İnceleme anahtarı gerekli.');
  if (!store[k]) {
    store[k] = {
      key: k,
      title: String(title || '').slice(0, 200),
      round: Number(round) || 1,
      status: 'open', // open | changes_requested | approved | merged
      files: Array.isArray(files) ? [...files] : [],
      comments: [],
      dod: DEFAULT_DOD.map(x => ({ ...x })),
      verification: verification || null,
      updatedAt: Date.now()
    };
  } else {
    if (Array.isArray(files) && files.length) store[k].files = [...files];
    if (verification) store[k].verification = verification;
    store[k].updatedAt = Date.now();
  }
  return store[k];
}

function addFileComment(review, { file = '', line = null, text = '', author = 'Kullanıcı' } = {}) {
  const cleanFile = String(file || '').replace(/\\/g, '/').trim().slice(0, 300);
  const cleanText = String(text || '').trim().slice(0, 4000);
  if (!cleanFile || !cleanText) throw Error('Dosya adı ve yorum metni gerekli.');
  const comment = {
    id: randomUUID(),
    round: review.round || 1,
    file: cleanFile,
    line: Number.isInteger(Number(line)) && Number(line) > 0 ? Number(line) : null,
    author: String(author || 'Kullanıcı').slice(0, 60),
    text: cleanText,
    resolved: false,
    time: Date.now()
  };
  review.comments.push(comment);
  review.updatedAt = Date.now();
  return comment;
}

function toggleDodItem(review, dodId, done) {
  const item = (review.dod || []).find(x => x.id === dodId);
  if (!item) throw Error('DoD maddesi bulunamadı.');
  item.done = Boolean(done);
  review.updatedAt = Date.now();
  return item;
}

// Kanit kapisi: kod degisikligi varsa test/QA kaniti ve zorunlu DoD maddelerini denetler.
function checkEvidenceGate(review, { editedCount = 0, verification = null, override = false } = {}) {
  const issues = [];
  const ver = verification || review?.verification || null;
  const hasEdits = editedCount > 0 || (review?.files?.length || 0) > 0;
  if (hasEdits) {
    if (!ver || ver.status !== 'passed') {
      issues.push('Kod değişikliği için geçmiş bir test/doğrulama kanıtı bulunamadı.');
    }
  }
  const missingDod = (review?.dod || []).filter(x => x.required && !x.done);
  if (missingDod.length) {
    issues.push('Tamamlanmamış zorunlu DoD maddeleri var: ' + missingDod.map(x => x.text).join(', '));
  }
  const unresolvedComments = (review?.comments || []).filter(c => !c.resolved);
  if (unresolvedComments.length) {
    issues.push(`Çözülmemiş ${unresolvedComments.length} inceleme yorumu bulunuyor.`);
  }
  return {
    passed: issues.length === 0 || Boolean(override),
    strictPassed: issues.length === 0,
    overridden: Boolean(override && issues.length > 0),
    issues
  };
}

// Acik dosya yorumlarindan yeni revizyon turu icin net geri bildirim metni uretir.
function buildChangeRequestPrompt(review, summaryNote = '') {
  const open = (review.comments || []).filter(c => !c.resolved);
  const note = String(summaryNote || '').trim();
  if (!open.length && !note) throw Error('Değişiklik isteği için en az bir dosya yorumu veya özet notu yazın.');
  review.round = (review.round || 1) + 1;
  review.status = 'changes_requested';
  review.updatedAt = Date.now();
  const lines = [
    `İnceleme turu #${review.round - 1} için değişiklik isteği:`,
    note ? `Genel not: ${note}` : '',
    ...open.map(c => `- \`${c.file}${c.line ? ':' + c.line : ''}\`: ${c.text}`),
    'Yukarıdaki tüm inceleme maddelerini düzeltip ilgili testleri çalıştırarak sonucu özetle.'
  ].filter(Boolean);
  return lines.join('\n');
}

// Coklu repo diff tarayici: proje koku ve 1. seviye alt klasorlerdeki git depolarini tarar.
function scanMultiRepoDiffs(rootDir) {
  if (!rootDir || !fs.existsSync(rootDir)) return [];
  const candidates = [rootDir];
  try {
    for (const ent of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist') continue;
      const sub = path.join(rootDir, ent.name);
      if (fs.existsSync(path.join(sub, '.git'))) candidates.push(sub);
    }
  } catch {}
  const repos = [];
  for (const dir of candidates) {
    if (!fs.existsSync(path.join(dir, '.git'))) continue;
    try {
      const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      const raw = execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] });
      const files = raw.split(/\r?\n/).filter(Boolean).map(l => ({
        status: l.slice(0, 2).trim() || 'M',
        file: l.slice(3).trim().replace(/\\/g, '/')
      }));
      repos.push({
        name: dir === rootDir ? path.basename(rootDir) : path.relative(rootDir, dir).replace(/\\/g, '/'),
        path: dir,
        branch,
        changedCount: files.length,
        files: files.slice(0, 100)
      });
    } catch {}
  }
  return repos;
}

module.exports = {
  DEFAULT_DOD,
  ensureReviewStore,
  getOrCreateReview,
  addFileComment,
  toggleDodItem,
  checkEvidenceGate,
  buildChangeRequestPrompt,
  scanMultiRepoDiffs
};

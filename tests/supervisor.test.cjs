const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyFailure, isSuspiciousSuccess } = require('../supervisor.cjs');

test('classifyFailure: cancellation', () => {
  const result = classifyFailure({ code: 'ERR_CANCELLED' });
  assert.equal(result.class, 'cancelled');
  assert.equal(result.label, 'İptal edildi');
});

test('classifyFailure: abort', () => {
  const result = classifyFailure({ name: 'AbortError' });
  assert.equal(result.class, 'cancelled');
});

test('classifyFailure: quota in message', () => {
  const result = classifyFailure(new Error('usage limit reached'));
  assert.equal(result.class, 'quota');
  assert.equal(result.label, 'Kota limitine ulaşıldı');
});

test('classifyFailure: quota in output', () => {
  const result = classifyFailure(new Error('failed'), 'API error: rate limit exceeded');
  assert.equal(result.class, 'quota');
});

test('classifyFailure: permission denied', () => {
  const result = classifyFailure(new Error('EACCES: permission denied'));
  assert.equal(result.class, 'permission');
  assert.equal(result.label, 'İzin reddedildi');
});

test('classifyFailure: timeout', () => {
  const result = classifyFailure(new Error('Zaman aşımı: motor yanıt vermedi'));
  assert.equal(result.class, 'timeout');
  assert.equal(result.label, 'Zaman aşımı');
});

test('classifyFailure: timeout in English', () => {
  const result = classifyFailure(new Error('timeout: operation timed out'));
  assert.equal(result.class, 'timeout');
});

test('classifyFailure: process crash', () => {
  const result = classifyFailure(new Error('spawn ENOENT'));
  assert.equal(result.class, 'crash');
  assert.equal(result.label, 'İşlem çöktü');
});

test('classifyFailure: empty output is "other" (not error)', () => {
  const result = classifyFailure(new Error(''), '');
  // Empty error and output returns 'other', not 'empty'
  assert.equal(result.class, 'other');
});

test('classifyFailure: empty string is "other"', () => {
  const result = classifyFailure('');
  // Completely empty returns 'other'
  assert.equal(result.class, 'other');
});

test('classifyFailure: network error', () => {
  const result = classifyFailure(new Error('ECONNRESET: socket hang up'));
  assert.equal(result.class, 'crash');
});

test('classifyFailure: other error', () => {
  const result = classifyFailure(new Error('Some random error'));
  assert.equal(result.class, 'other');
  assert.equal(result.label, 'Diğer hata');
});

test('isSuspiciousSuccess: no snapshots', () => {
  const result = isSuspiciousSuccess('Success!', null, new Map());
  assert.equal(result, false);
});

test('isSuspiciousSuccess: snapshots are same, output claims success', () => {
  const before = new Map([['file.txt', 100]]);
  const after = new Map([['file.txt', 100]]);
  const result = isSuspiciousSuccess('Successfully completed! ✓', before, after);
  assert.equal(result, true);
});

test('isSuspiciousSuccess: snapshots changed', () => {
  const before = new Map([['file.txt', 100]]);
  const after = new Map([['file.txt', 200]]);
  const result = isSuspiciousSuccess('Success!', before, after);
  assert.equal(result, false);
});

test('isSuspiciousSuccess: same snapshots but no success claim', () => {
  const before = new Map([['file.txt', 100]]);
  const after = new Map([['file.txt', 100]]);
  const result = isSuspiciousSuccess('Some output', before, after);
  assert.equal(result, false);
});

test('isSuspiciousSuccess: file added', () => {
  const before = new Map([['old.txt', 100]]);
  const after = new Map([['old.txt', 100], ['new.txt', 200]]);
  const result = isSuspiciousSuccess('Success!', before, after);
  assert.equal(result, false);
});

test('isSuspiciousSuccess: file removed', () => {
  const before = new Map([['old.txt', 100], ['new.txt', 200]]);
  const after = new Map([['old.txt', 100]]);
  const result = isSuspiciousSuccess('Successfully deleted! ✅', before, after);
  assert.equal(result, false);
});

test('needsNoChangeRetry: yazma yetkili düzenleme işi dosya değiştirmediyse yeniden teslim ister', () => {
  const { needsNoChangeRetry } = require('../supervisor.cjs');
  assert.equal(needsNoChangeRetry({ access: 'write', jobText: 'Login formuna doğrulama ekle', output: 'Tamamlandı.' }), true);
  assert.equal(needsNoChangeRetry({ access: 'write', jobText: 'Login formuna doğrulama ekle', output: 'Tamam', changedFiles: 2 }), false);
  assert.equal(needsNoChangeRetry({ access: 'read', jobText: 'Kodu düzelt', output: 'bitti' }), false);
  assert.equal(needsNoChangeRetry({ access: 'write', jobText: 'Mimariyi incele ve raporla', output: 'rapor' }), false);
  assert.equal(needsNoChangeRetry({ access: 'full', jobText: 'Eksik testi ekle', output: 'Test zaten mevcut, değişiklik gerekmedi.' }), false);
});

test('classifyFailure: araç çıktısındaki izin kelimesi sınıfı bozmaz, boş yanıt ayrı sınıftır', () => {
  assert.equal(classifyFailure(new Error('Beklenmedik hata'), 'file permission check passed').class, 'other');
  assert.equal(classifyFailure(new Error('Motor yanıt üretmedi.')).class, 'empty');
  assert.equal(classifyFailure(new Error('a işi 5 dakikalık süre sınırını aştı.')).class, 'timeout');
});

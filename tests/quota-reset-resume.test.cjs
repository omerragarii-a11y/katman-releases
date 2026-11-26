const test = require('node:test');
const assert = require('node:assert/strict');
const { restoreQuotaWait } = require('../quota.cjs');

const NOW = 1_800_000_000_000, MIN = 60_000, DAY = 24 * 60 * MIN;

test('sıfırlanma saati bilinen bekleme yeniden başlatmada geri gelir', () => {
  const w = { known: true, resetAt: NOW + 30 * MIN, until: NOW + 31 * MIN, engine: 'claude', tries: 1, checking: true };
  const r = restoreQuotaWait(w, NOW);
  assert.equal(r.until, NOW + 31 * MIN);
  assert.equal(r.checking, false);
  assert.equal(r.restored, true);
  assert.equal(r.engine, 'claude');
});

test('kapalıyken süresi geçen bekleme kısa gecikmeyle hemen denenir', () => {
  const r = restoreQuotaWait({ known: true, resetAt: NOW - 2 * MIN, until: NOW - MIN }, NOW);
  assert.equal(r.until, NOW + 5000);
});

test('bilinmeyen, çok eski veya çok uzak beklemeler geri gelmez', () => {
  assert.equal(restoreQuotaWait({ known: false, resetAt: NOW + MIN, until: NOW + MIN }, NOW), null);
  assert.equal(restoreQuotaWait({ known: true, resetAt: NOW - 2 * DAY, until: NOW - 2 * DAY }, NOW), null);
  assert.equal(restoreQuotaWait({ known: true, resetAt: NOW + 8 * DAY, until: NOW + 8 * DAY }, NOW), null);
  assert.equal(restoreQuotaWait({ known: true, resetAt: 'x', until: NOW }, NOW), null);
  assert.equal(restoreQuotaWait(null, NOW), null);
});

test('normal sohbet kota beklemesi diske yazılıp açılışta zamanlayıcıyla geri kurulur', () => {
  const { NormalChatManager, normalizeNormalChats } = require('../normal-chat.cjs');
  const now = Date.now();
  const saved = [{ id: 'c1', engine: 'claude', messages: [{ id: 'r1', role: 'assistant', text: '' }], quotaWait: { known: true, resetAt: now + MIN, until: now + 2 * MIN, engine: 'claude', replyId: 'r1', checking: true }, quotaTries: 2 }];
  const chats = normalizeNormalChats(saved);
  assert.equal(chats[0].quotaWait.restored, true);
  assert.equal(chats[0].quotaTries, 2);
  const state = { normalChats: chats, agents: [], teams: [], tasks: [] };
  const mgr = new NormalChatManager(() => state, () => {}, async () => ({}), {});
  assert.equal(mgr.rearmQuota(), 1);
  assert.equal(mgr.quotaTimers.has('c1'), true);
  mgr.abortAll({ keepQuota: true });
  assert.ok(state.normalChats[0].quotaWait, 'çıkışta bekleme korunur');
  mgr.abortAll();
  assert.equal(state.normalChats[0].quotaWait, undefined);
});

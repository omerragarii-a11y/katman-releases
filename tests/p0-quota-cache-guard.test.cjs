'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { quotaHit, resetAt, nextWait } = require('../quota.cjs');
const { WARM_IDLE_TTL_MS } = require('../session-pool.cjs');
const { invocation, SUBAGENTS_OFF, cliInfo } = require('../engine.cjs');
const { AutoCompactManager, CONTEXT_COMPACT_TOKENS, exceedsContextThreshold } = require('../auto-compact.cjs');
const memory = require('../memory.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');

test('P0: 5-hour limit ve out of usage credits mesajları kota olarak yakalanır ve reset saati çözülür', () => {
  const msg = "You've hit your 5-hour limit · resets 12:50am (Europe/Istanbul) · out of usage credits";
  assert.equal(quotaHit(msg), true);
  const now = new Date(2026, 10, 26, 22, 1, 0).getTime();
  const r = resetAt(msg, now);
  assert.ok(r && r > now, 'resetAt gelecekte olmalı');
  const d = new Date(r);
  assert.equal(d.getHours(), 0);
  assert.equal(d.getMinutes(), 50);
  const wait = nextWait(msg, 0, now);
  assert.ok(wait && wait.known);
});

test('P0: sıcak oturum boşta kalma süresi 1 saatlik Claude önbellek penceresine hizalı (>= 45 dk)', () => {
  assert.ok(WARM_IDLE_TTL_MS >= 45 * 60 * 1000, `WARM_IDLE_TTL_MS=${WARM_IDLE_TTL_MS}`);
});

test('P0: SUBAGENTS_OFF belirteci normal sohbette Agent/Task araçlarını kapatır', () => {
  const on = invocation({ engine: 'claude', access: 'write', normalChat: true, disabled: [] }, 'hi', process.cwd()).flags;
  const off = invocation({ engine: 'claude', access: 'write', normalChat: true, disabled: [SUBAGENTS_OFF] }, 'hi', process.cwd()).flags;
  assert.ok(!on.includes('Agent'));
  const idx = off.indexOf('--disallowedTools');
  assert.ok(idx >= 0);
  assert.ok(off.slice(idx).includes('Agent'));
  assert.ok(off.slice(idx).includes('Task'));
});

test('P0: Claude hata result olayında sahte Token kullanımı adımı üretmez', () => {
  const events = cliInfo({ engine: 'claude' }, { type: 'result', is_error: true, result: "You've hit your 5-hour limit", usage: { input_tokens: 0, output_tokens: 0 } }, {});
  assert.equal(events.length, 0);
});

test('P0: memory.record MEMORY.md dosyasını yeniden yazmaz ve excludeIds tekrar enjeksiyonu engeller', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-p0-mem-'));
  memory.action(root, 'init', {});
  memory.action(root, 'add', { title: 'Kota kuralı', body: 'Claude 200K üstünde uzun bağlam fiyatına geçer' });
  const mdPath = path.join(root, 'Katman Office', 'hafiza', 'MEMORY.md');
  const mtimeBefore = fs.statSync(mdPath).mtimeMs;
  const first = memory.inject(root, 'Claude kota');
  assert.equal(first.ids.length, 1);
  // Küçük bekleme olmadan bile dosya yeniden oluşturulursa içerik aynı kalmalı ve mtime değişmemeli
  memory.record(root, first.ids);
  assert.equal(fs.statSync(mdPath).mtimeMs, mtimeBefore);
  const second = memory.inject(root, 'Claude kota', { excludeIds: first.ids });
  assert.equal(second.ids.length, 0);
  assert.equal(second.text, '');
});

test('P0: normal sohbet devam eden oturumda aynı hafıza notlarını ikinci turda tekrar enjekte etmez', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-p0-nc-'));
  memory.action(root, 'init', {});
  memory.action(root, 'add', { title: 'Mimari notu', body: 'Katman ortak CLI çalıştırıcısını kullanır' });
  const state = { project: root, normalChats: [], agents: [], teams: [], tasks: [] };
  const prompts = [];
  const mgr = new NormalChatManager(() => state, () => {}, async (_spec, prompt) => {
    prompts.push(prompt);
    return { text: 'tamam', sessionId: 'sess-12345678901234567890' };
  }, {});
  const chat = mgr.create({ engine: 'claude' });
  const r1 = mgr.send({ id: chat.id, text: 'Mimari notu hakkında ne biliyorsun?' });
  await r1.done;
  const r2 = mgr.send({ id: chat.id, text: 'Mimari notu için ikinci soru' });
  await r2.done;
  assert.match(prompts[0], /Shared project reference notes/);
  assert.ok(!prompts[1].includes('Shared project reference notes'), 'ikinci turda aynı not tekrar enjekte edilmemeli');
});

test('P0: bağlam eşiği aşılınca (155K+) 55 dakika beklenmeden otomatik sıkıştırma tetiklenir', async () => {
  assert.equal(exceedsContextThreshold('claude', { contextTokens: 160_000, contextWindow: 200_000 }), true);
  assert.equal(exceedsContextThreshold('claude', { contextTokens: 90_000, contextWindow: 200_000 }), false);
  assert.equal(exceedsContextThreshold('gemini', { contextTokens: 190_000, contextWindow: 200_000 }), false);

  const now = 1_800_000_000_000;
  let compacted = 0;
  const chat = {
    id: 'c-hi',
    engine: 'claude',
    model: 'claude-opus-5-5',
    nativeSessionId: 'sess-high-context-123456',
    messages: [
      { id: 'u1', role: 'user', text: 'büyük görev', time: now - 5000 },
      { id: 'a1', role: 'assistant', text: 'bitti', running: false, time: now - 1000, context: { reported: true, contextTokens: CONTEXT_COMPACT_TOKENS + 5000, contextWindow: 200_000, updatedAt: now - 1000 } }
    ]
  };
  const mgr = new AutoCompactManager({
    getOffice: () => ({ s: { project: '', normalChats: [chat], messages: [], tasks: [], teams: [], agents: [], feed: [], nativeSessions: {} } }),
    getNormalChat: () => ({ isRunning: () => false, workdir: () => '' }),
    compactFn: async () => { compacted++; return { ok: true, confirmed: true, sessionId: chat.nativeSessionId }; },
    writeDevamFn: () => ({ ok: false }),
    nowFn: () => now
  });
  await mgr.tick(now);
  assert.equal(compacted, 1);
  assert.equal(chat.compaction?.source, 'context-threshold');
  assert.equal(chat.compaction?.state, 'done');
});

test('P0: hatalı normal sohbet yanıtında yeşil Geçti doğrulama rozeti gösterilmez', async () => {
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  try {
    const { normalChatView } = await import('../ui/normal-chat-view.js');
    const s = {
      project: 'C:/p',
      projects: [{ folder: 'C:/p', name: 'P' }],
      engines: { claude: { installed: true, auth: 'Bağlı', models: [] } },
      agents: [],
      teams: [],
      normalChatRunning: [],
      normalChats: []
    };
    const chat = {
      id: 'c1',
      title: 'Test',
      engine: 'claude',
      model: 'claude-opus-5-5',
      effort: 'high',
      cliMode: 'full',
      messages: [
        { id: 'u1', role: 'user', text: 'yap', time: Date.now() - 2000 },
        { id: 'a1', role: 'assistant', text: '', error: "You've hit your 5-hour limit", running: false, time: Date.now(), verification: { status: 'passed', source: 'command', command: 'npm test' }, edited: ['a.js'] }
      ]
    };
    const html = normalChatView(s, chat, '', {}, '');
    assert.ok(!html.includes('verify-badge'), 'hatalı kartta Geçti rozeti çıkmamalı');
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLS;
  }
});

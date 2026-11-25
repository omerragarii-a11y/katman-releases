const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { AutoCompactManager, EXPIRY_MS } = require('../auto-compact.cjs');
const { COMPACTION_SUPPORT, compactSession } = require('../engine.cjs');

test('COMPACTION_SUPPORT her CLI için programatik sıkıştırma desteğini açıkça bildirir', async () => {
  assert.equal(COMPACTION_SUPPORT.claude.supported, true);
  assert.equal(COMPACTION_SUPPORT.codex.supported, true);
  assert.equal(COMPACTION_SUPPORT.gemini.supported, false);
  assert.equal(COMPACTION_SUPPORT.opencode.supported, false);

  const gRes = await compactSession('gemini', { sessionId: 's1' });
  assert.equal(gRes.ok, false);
  assert.equal(gRes.unsupported, true);
  assert.match(gRes.reason, /desteklemiyor/i);

  const oRes = await compactSession('opencode', { sessionId: 's2' });
  assert.equal(oRes.ok, false);
  assert.equal(oRes.unsupported, true);
  assert.match(oRes.reason, /desteklemiyor/i);
});

test('Normal Sohbet: 60 dk dolunca aynı oturumda otomatik sıkıştırır, tekrar tetiklemez ve onaysız başarı göstermez', async () => {
  const now = 1_800_000_000_000;
  const chat = {
    id: 'nc-1',
    engine: 'claude',
    model: 'claude-opus-5-5',
    nativeSessionId: 'cli-sess-1',
    messages: [
      { id: 'u1', role: 'user', text: 'Merhaba', time: now - 65 * 60_000 },
      { id: 'a1', role: 'assistant', text: 'Yanıt', time: now - 61 * 60_000 }
    ]
  };
  const office = { s: { project: 'C:\\proj', normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
  const calls = [];
  const mgr = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => ({ isRunning: () => false, workdir: () => 'C:\\proj' }),
    compactFn: async (eng, opts) => {
      calls.push({ eng, opts });
      return { ok: true, confirmed: true, sessionId: opts.sessionId };
    }
  });

  await mgr.tick(now);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].eng, 'claude');
  assert.equal(calls[0].opts.sessionId, 'cli-sess-1');
  assert.equal(chat.id, 'nc-1');
  assert.equal(chat.nativeSessionId, 'cli-sess-1');
  assert.equal(chat.compaction.state, 'done');
  assert.equal(chat.compaction.source, 'cache-expiry');
  assert.equal(chat.messages.length, 3);
  assert.equal(chat.messages[2].role, 'system');
  assert.match(chat.messages[2].text, /sıkıştırıldı/);

  // İkinci tick aynı tur için tekrar tetiklemez
  await mgr.tick(now + 10_000);
  assert.equal(calls.length, 1);

  // CLI doğrulaması yoksa başarı mesajı göstermez
  const chat2 = {
    id: 'nc-2',
    engine: 'claude',
    nativeSessionId: 'cli-sess-2',
    messages: [{ id: 'a2', role: 'assistant', text: 'Yanıt', time: now - 65 * 60_000 }]
  };
  office.s.normalChats.push(chat2);
  const mgr2 = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => ({ isRunning: () => false, workdir: () => 'C:\\proj' }),
    compactFn: async () => ({ ok: false, confirmed: false, reason: 'Onay dönmedi' })
  });
  await mgr2.tick(now);
  assert.equal(chat2.messages.filter(m => m.role === 'system').length, 0);
});

test('Ekip Modu: her üye ayrı takip edilir; liderin süresi dolunca yalnızca lider sıkıştırılır, meşgulse tur bitimine ertelenir', async () => {
  const now = 1_800_000_000_000;
  const leadKey = JSON.stringify(['team-1', 'S1', 'lead-1', 'claude']);
  const devKey = JSON.stringify(['team-1', 'S1', 'dev-1', 'codex']);
  const office = {
    s: {
      project: 'C:\\proj',
      normalChats: [],
      roles: [{ id: 'lead', name: 'Takım Lideri' }, { id: 'dev', name: 'Geliştirici' }],
      agents: [
        { id: 'lead-1', name: 'Kerem', role: 'lead', engine: 'claude', model: 'claude-opus-5-5' },
        { id: 'dev-1', name: 'Mert', role: 'dev', engine: 'codex', model: 'gpt-6.2' }
      ],
      teams: [{ id: 'team-1', name: 'Stüdyo', lead: 'lead-1', members: ['lead-1', 'dev-1'] }],
      sessions: [{ id: 'S1', target: 'team-1', name: 'Ana oturum' }],
      tasks: [{ id: 'tk-1', target: 'team-1', session: 'S1', title: 'Özellik' }],
      messages: [
        { id: 'm1', target: 'team-1', session: 'S1', who: 'lead-1', text: 'Plan hazır', time: now - 62 * 60_000 },
        { id: 'm2', target: 'team-1', session: 'S1', who: 'dev-1', text: 'Kodluyorum', time: now - 5 * 60_000 }
      ],
      feed: [
        { type: 'turn-end', agent: 'lead-1', task: 'tk-1', time: now - 62 * 60_000 },
        { type: 'turn-end', agent: 'dev-1', task: 'tk-1', time: now - 5 * 60_000 }
      ],
      nativeSessions: { [leadKey]: 'lead-cli-id', [devKey]: 'dev-cli-id' },
      compactionState: {}
    },
    busy: new Map([['lead-1', { stage: 'İnceliyor' }]]),
    event() {}
  };

  const calls = [];
  const mgr = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => null,
    compactFn: async (eng, opts) => {
      calls.push({ eng, sid: opts.sessionId });
      return { ok: true, confirmed: true, sessionId: opts.sessionId };
    }
  });

  // Lider şu an meşgul → sıkıştırma ertelenir, dev ise henüz 5 dk olduğu için dokunulmaz
  await mgr.tick(now);
  assert.equal(calls.length, 0);

  // Liderin turu bitince ertelenen sıkıştırma otomatik çalışır; yalnızca lider sıkıştırılır
  office.busy.delete('lead-1');
  await mgr.tick(now + 1000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sid, 'lead-cli-id');

  const sysMsg = office.s.messages.find(m => m.who === 'system');
  assert.ok(sysMsg);
  assert.equal(sysMsg.text, 'Takım liderinin bağlamı sıkıştırıldı.');
  assert.equal(office.s.nativeSessions[leadKey], 'lead-cli-id');
  assert.equal(office.s.nativeSessions[devKey], 'dev-cli-id');
});

test('Desteklemeyen CLI (Antigravity / OpenCode) durumu açıkça gösterir ve mevcut oturumu korur', async () => {
  const now = 1_800_000_000_000;
  const chat = {
    id: 'nc-agy',
    engine: 'gemini',
    nativeSessionId: 'agy-conv-99',
    messages: [{ id: 'a1', role: 'assistant', text: 'Merhaba', time: now - 65 * 60_000 }]
  };
  const office = { s: { project: 'C:\\proj', normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
  const mgr = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => ({ isRunning: () => false, workdir: () => 'C:\\proj' })
  });

  await mgr.tick(now);
  assert.equal(chat.compaction.state, 'unsupported');
  assert.equal(chat.nativeSessionId, 'agy-conv-99');
  const sys = chat.messages.find(m => m.role === 'system');
  assert.equal(sys.kind, 'compaction-unsupported');
  assert.match(sys.text, /desteklemiyor/i);

  // UI sistem mesajını okunaklı biçimde render eder
  globalThis.localStorage ||= { getItem: () => null, setItem: () => {} };
  const { normalChatView } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'normal-chat-view.js')).href);
  const html = normalChatView({ project: 'C:\\proj', engines: { gemini: { installed: true, models: [] } }, normalChatRunning: [], agents: [], teams: [] }, chat, '', {}, '');
  assert.match(html, /class="chat-sys-notice is-warn"/);
  assert.match(html, /desteklemiyor/i);
});

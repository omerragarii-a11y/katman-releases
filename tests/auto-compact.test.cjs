const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { AutoCompactManager, EXPIRY_MS, EARLY_LEAD_MS } = require('../auto-compact.cjs');
const { COMPACTION_SUPPORT, compactSession } = require('../engine.cjs');
const { DEVAM_RESUME_LINE } = require('../compaction-checkpoint.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');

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

test('Erken tetikleme (5 dk kala): önce devam.md yazar sonra sıkıştırır, aynı döngüde ikinci kez çalışmaz', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-early-'));
  try {
    assert.equal(EARLY_LEAD_MS, 5 * 60_000);
    let clock = 1_800_000_000_000;
    const baseAt = clock;
    const chat = {
      id: 'nc-early',
      title: 'Erken test',
      engine: 'claude',
      model: 'claude-opus-4-6',
      nativeSessionId: 'sess-early',
      messages: [
        { id: 'u1', role: 'user', text: 'Otomatik devam.md ekle', time: baseAt - 60_000 },
        {
          id: 'a1',
          role: 'assistant',
          text: 'Adım 1 tamamlandı',
          time: baseAt,
          edited: ['auto-compact.cjs'],
          todos: { items: [{ text: 'Erken tetikleme', status: 'completed' }, { text: 'Testler', status: 'pending' }] }
        }
      ]
    };
    const office = { s: { project: dir, normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
    const order = [];
    const mgr = new AutoCompactManager({
      getOffice: () => office,
      getNormalChat: () => ({ isRunning: () => false, workdir: () => dir }),
      nowFn: () => clock,
      compactFn: async (eng, opts) => {
        // Sıkıştırma çağrıldığında devam.md zaten yazılmış olmalı
        order.push({ step: 'compact', devamExists: fs.existsSync(path.join(dir, 'devam.md')), eng, sid: opts.sessionId });
        return { ok: true, confirmed: true, sessionId: opts.sessionId };
      }
    });

    // 54 dk: henüz tetiklenmez
    clock = baseAt + 54 * 60_000;
    await mgr.tick();
    assert.equal(order.length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'devam.md')), false);

    // 55 dk (5 dk kala): önce devam.md yazar, sonra sıkıştırır
    clock = baseAt + 55 * 60_000;
    await mgr.tick();
    assert.equal(order.length, 1);
    assert.equal(order[0].devamExists, true);
    assert.equal(chat.compaction.state, 'done');
    assert.equal(chat.compaction.source, 'cache-early');
    assert.equal(chat.compaction.devamWritten, true);
    assert.equal(chat.compaction.resumeHintPending, true);

    const devamText = fs.readFileSync(path.join(dir, 'devam.md'), 'utf8');
    assert.match(devamText, /Otomatik devam\.md ekle/);
    assert.match(devamText, /auto-compact\.cjs/);

    // 61 dk (süre dolduğunda): aynı aktivite döngüsü için tekrar tetiklenmez
    clock = baseAt + 61 * 60_000;
    await mgr.tick();
    assert.equal(order.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Normal sohbette çalışan tur asla kesilmez; tur bitince bekleyen sıkıştırma çalışır', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-busy-'));
  try {
    let clock = 1_800_000_000_000;
    const baseAt = clock;
    let running = true;
    let aborted = false;
    const chat = {
      id: 'nc-busy',
      engine: 'claude',
      nativeSessionId: 'sess-busy',
      messages: [
        { id: 'u1', role: 'user', text: 'Uzun görev', time: baseAt - 60_000 },
        { id: 'a1', role: 'assistant', text: 'İlk yanıt', time: baseAt },
        { id: 'a2', role: 'assistant', text: 'çalışıyor', time: baseAt + 55 * 60_000, running: true }
      ]
    };
    const office = { s: { project: dir, normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
    const calls = [];
    const mgr = new AutoCompactManager({
      getOffice: () => office,
      getNormalChat: () => ({ isRunning: () => running, abort: () => { aborted = true; }, workdir: () => dir }),
      nowFn: () => clock,
      compactFn: async (eng, opts) => { calls.push(opts.sessionId); return { ok: true, confirmed: true, sessionId: opts.sessionId }; }
    });

    clock = baseAt + 56 * 60_000;
    await mgr.tick();
    assert.equal(aborted, false);
    assert.equal(calls.length, 0);
    assert.equal(mgr.pendingAfterTurn.has('normal:nc-busy'), true);

    // Tur iptal/hata nedeniyle yeni zaman damgası bırakmadan bittiğinde ertelenen sıkıştırma devreye girer
    running = false;
    chat.messages.pop();
    clock = baseAt + 57 * 60_000;
    await mgr.tick();
    assert.equal(calls.length, 1);
    assert.equal(chat.compaction.state, 'done');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Desteksiz motorda (gemini) sıkıştırma yapılamasa da devam.md yazılır ve sistem mesajı bildirir', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-unsup-'));
  try {
    const now = 1_800_000_000_000;
    const chat = {
      id: 'nc-gem',
      title: 'Gemini sohbeti',
      engine: 'gemini',
      nativeSessionId: 'gem-1',
      messages: [
        { id: 'u1', role: 'user', text: 'Raporu hazırla', time: now - 58 * 60_000 },
        { id: 'a1', role: 'assistant', text: 'İlk taslak hazır', time: now - 56 * 60_000 }
      ]
    };
    const office = { s: { project: dir, normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
    const mgr = new AutoCompactManager({
      getOffice: () => office,
      getNormalChat: () => ({ isRunning: () => false, workdir: () => dir }),
      nowFn: () => now
    });

    await mgr.tick();
    assert.equal(chat.compaction.state, 'unsupported');
    assert.equal(chat.compaction.devamWritten, true);
    assert.equal(chat.compaction.resumeHintPending, true);
    assert.equal(fs.existsSync(path.join(dir, 'devam.md')), true);
    const sys = chat.messages.find(m => m.role === 'system');
    assert.match(sys.text, /desteklemiyor/i);
    assert.match(sys.text, /devam\.md/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('devam.md yazma hatası sıkıştırmayı engellemez ama compaction.lastError alanına düşer', async () => {
  const now = 1_800_000_000_000;
  const chat = {
    id: 'nc-err',
    engine: 'claude',
    nativeSessionId: 'cli-err',
    messages: [{ id: 'a1', role: 'assistant', text: 'Tamam', time: now - 56 * 60_000 }]
  };
  const office = { s: { project: 'Z:\\olmayan-klasor-katman', normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
  let compacted = false;
  const mgr = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => ({ isRunning: () => false, workdir: () => 'Z:\\olmayan-klasor-katman' }),
    nowFn: () => now,
    compactFn: async (eng, opts) => { compacted = true; return { ok: true, confirmed: true, sessionId: opts.sessionId }; }
  });

  await mgr.tick();
  assert.equal(compacted, true);
  assert.equal(chat.compaction.state, 'done');
  assert.equal(chat.compaction.devamWritten, false);
  assert.match(chat.compaction.lastError, /bulunamadı/i);
});

test('Sıkıştırma sonrası devam.md okuma ipucu sonraki ilk turda tam bir kez eklenir', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-hint-'));
  try {
    const state = {
      project: dir,
      normalChats: [{
        id: 'nc-hint',
        title: 'Devam testi',
        engine: 'claude',
        model: '',
        cliMode: 'write',
        nativeSessionId: 'sess-1',
        compaction: {
          state: 'done',
          count: 1,
          time: Date.now() - 1000,
          lastDoneAt: Date.now() - 1000,
          source: 'cache-early',
          devamWritten: true,
          devamPath: path.join(dir, 'devam.md'),
          resumeHintPending: true
        },
        messages: [
          { id: 'u1', role: 'user', text: 'Önceki istek', time: Date.now() - 60 * 60_000 },
          { id: 'a1', role: 'assistant', text: 'Önceki yanıt', time: Date.now() - 56 * 60_000 }
        ],
        queue: []
      }],
      normalChatRunning: [],
      tasks: [],
      messages: [],
      agents: [],
      teams: []
    };
    const seenPrompts = [];
    let turnDoneResolve = null;
    const waitTurn = () => new Promise(r => { turnDoneResolve = r; });
    const ncMgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
      seenPrompts.push(prompt);
      return { text: 'Devam edildi', sessionId: 'sess-1' };
    }, {
      onTurnEnd: () => { turnDoneResolve?.(); }
    });

    const p1 = waitTurn();
    ncMgr.send({ id: 'nc-hint', text: 'Kaldığın yerden sürdür' });
    await p1;
    const p2 = waitTurn();
    ncMgr.send({ id: 'nc-hint', text: 'İkinci mesaj' });
    await p2;

    assert.equal(seenPrompts.length, 2);
    assert.ok(seenPrompts[0].includes(DEVAM_RESUME_LINE), 'İlk turda devam.md ipucu bulunmalı');
    assert.equal(seenPrompts[1].includes(DEVAM_RESUME_LINE), false, 'İkinci turda devam.md ipucu tekrar eklenmemeli');
    assert.equal(state.normalChats[0].compaction.resumeHintPending, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { SessionPool, buildWarmClaudeFlags } = require('../session-pool.cjs');
const { AutoCompactManager } = require('../auto-compact.cjs');

function makeFakeProc(onLine) {
  const proc = new EventEmitter();
  proc.pid = Math.floor(10000 + Math.random() * 50000);
  proc.exitCode = null;
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.kill = () => {
    if (proc.exitCode === null) {
      proc.exitCode = 0;
      proc.emit('close', 0);
    }
  };
  let buf = '';
  proc.stdin.on('data', chunk => {
    buf += String(chunk);
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try { onLine(JSON.parse(line), obj => proc.stdout.write(JSON.stringify(obj) + '\n'), proc); } catch {}
    }
  });
  return proc;
}

test('Codex steering targets the active turn and waits for acknowledgment', async () => {
  let confirm;
  const pending = new Promise(resolve => { confirm = resolve; });
  const activity = [];
  const entry = {
    engine: 'codex',
    threadId: 'thread-1',
    turn: { turnId: 'turn-1', onActivity: event => activity.push(event) },
    rpc(method, params) {
      assert.equal(method, 'turn/steer');
      assert.equal(params.threadId, 'thread-1');
      assert.equal(params.expectedTurnId, 'turn-1');
      assert.deepEqual(params.input, [{ type: 'text', text: 'Focus on the tests' }]);
      return pending;
    }
  };
  const request = SessionPool.prototype.steer.call({ warm: new Map([['normal:1', entry]]) }, 'normal:1', 'Focus on the tests');
  assert.equal(activity.length, 0);
  confirm();
  assert.equal((await request).live, true);
  assert.equal(activity.length, 1);
  entry.rpc = async () => { throw Error('No active turn'); };
  assert.equal((await SessionPool.prototype.steer.call({ warm: new Map([['normal:1', entry]]) }, 'normal:1', 'Retry')).live, false);
});

test('buildWarmClaudeFlags --input-format stream-json ve --include-partial-messages ekler', () => {
  const { flags } = buildWarmClaudeFlags({ engine: 'claude', model: 'opus', access: 'write', disabled: [] }, process.cwd());
  assert.ok(flags.includes('--input-format'));
  assert.equal(flags[flags.indexOf('--input-format') + 1], 'stream-json');
  assert.ok(flags.includes('--output-format'));
  assert.ok(flags.includes('--include-partial-messages'));
});

test('SessionPool: hazırlık yapay kullanıcı mesajı atmaz, sıcak süreç 2 turda yeniden kullanılır, delta ve araç süreleri ölçülür', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-pool-'));
  try {
    let spawnCount = 0;
    const seenMessages = [];
    const pool = new SessionPool({
      resolveToolFn: () => ({ file: 'claude', args: [] }),
      configFn: () => ({ mcp: [], skills: [], plugins: [] }),
      spawnFn: () => {
        spawnCount++;
        return makeFakeProc((msg, emit) => {
          seenMessages.push(msg);
          if (msg.type === 'control_request' && msg.request?.subtype === 'initialize') {
            emit({ type: 'control_response', response: { request_id: msg.request_id, response: { model: 'claude-opus-5-5', mcp_servers: ['codegraph'] } } });
            return;
          }
          if (msg.type === 'user') {
            const text = String(msg.message?.content || '');
            emit({ type: 'system', subtype: 'init', session_id: 'claude-sess-warm-1', model: 'claude-opus-5-5', tools: ['Read', 'mcp__codegraph__explore'], mcp_servers: ['codegraph'], skills: [], plugins: [] });
            emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 'tu-1', name: 'Read', input: { file_path: 'a.js' } }] } });
            setTimeout(() => {
              emit({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu-1', is_error: false, content: 'ok' }] } });
              emit({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Yanıt: ' } } });
              emit({ type: 'stream_event', event: { delta: { type: 'text_delta', text: text } } });
              emit({ type: 'result', session_id: 'claude-sess-warm-1', result: 'Yanıt: ' + text, usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 20 } });
            }, 15);
          }
        });
      }
    });

    const spec = { engine: 'claude', model: 'opus', access: 'write', normalChat: true, disabled: [] };
    pool.prepare('normal:c1', spec, dir);
    await new Promise(r => setTimeout(r, 30));

    // Hazırlık sırasında modele hiçbir kullanıcı mesajı gitmemiş olmalı
    assert.equal(spawnCount, 1);
    assert.equal(seenMessages.filter(m => m.type === 'user').length, 0);
    assert.equal(pool.stateOf('normal:c1').state, 'ready');
    assert.equal(pool.stateOf('normal:c1').resolvedModel, 'claude-opus-5-5');

    // 1. tur sıcak süreçten gider
    const deltas1 = [], tools1 = [];
    const r1 = await pool.execute('normal:c1', spec, 'İlk soru', dir, new AbortController().signal, d => {
      if (d?.delta) deltas1.push(d.delta);
      if (d?.toolDone) tools1.push(d.toolDone);
    });
    assert.equal(spawnCount, 1);
    assert.equal(r1.text, 'Yanıt: İlk soru');
    assert.equal(r1.sessionId, 'claude-sess-warm-1');
    assert.equal(r1.timings.warmHit, true);
    assert.equal(r1.timings.startupMs, 0);
    assert.equal(r1.timings.toolCount, 1);
    assert.equal(deltas1.join(''), 'Yanıt: İlk soru');
    assert.equal(tools1.length, 1);
    assert.ok(tools1[0].durationMs >= 0);

    // 2. tur aynı açık süreci yeniden kullanır (spawnCount hala 1)
    const r2 = await pool.execute('normal:c1', { ...spec, resumeId: 'claude-sess-warm-1' }, 'İkinci soru', dir, new AbortController().signal, () => {});
    assert.equal(spawnCount, 1);
    assert.equal(r2.text, 'Yanıt: İkinci soru');
    assert.equal(r2.timings.warmHit, true);

    // Model değişince eski süreç kapatılır ve yenisi açılır
    const r3 = await pool.execute('normal:c1', { ...spec, model: 'sonnet' }, 'Üçüncü soru', dir, new AbortController().signal, () => {});
    assert.equal(spawnCount, 2);
    assert.equal(r3.text, 'Yanıt: Üçüncü soru');

    pool.clear();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SessionPool: desteklenmeyen motor yerel ön hazırlık yapar; kopmada soğuk yola düşer; kapasite LRU ile korunur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-pool2-'));
  try {
    let fallbackCalls = 0;
    const pool = new SessionPool({
      maxWarm: 2,
      resolveToolFn: () => ({ file: 'bin', args: [] }),
      configFn: () => ({ mcp: [], skills: [], plugins: [] }),
      fallbackExecute: async (agent, prompt) => { fallbackCalls++; return { text: 'soğuk:' + prompt }; },
      spawnFn: () => makeFakeProc((msg, emit) => {
        if (msg.type === 'control_request') emit({ type: 'control_response', response: { request_id: msg.request_id, response: {} } });
      })
    });

    // Gemini/Antigravity yerel hazırlık (kalıcı süreç açmaz; Claude ve Codex artık sıcak havuzu destekler)
    const st = pool.prepare('normal:gemini-1', { engine: 'gemini', model: 'gemini-4-neon-high' }, dir);
    assert.equal(st.state, 'local-ready');
    assert.equal(st.persistent, false);
    const resGemini = await pool.execute('normal:gemini-1', { engine: 'gemini' }, 'selam', dir, new AbortController().signal);
    assert.equal(resGemini.text, 'soğuk:selam');
    assert.equal(fallbackCalls, 1);

    // Max warm = 2 LRU koruması
    pool.prepare('normal:w1', { engine: 'claude', model: 'opus' }, dir);
    pool.prepare('normal:w2', { engine: 'claude', model: 'opus' }, dir);
    await new Promise(r => setTimeout(r, 20));
    pool.prepare('normal:w3', { engine: 'claude', model: 'opus' }, dir);
    assert.equal(pool.warm.size, 2);
    assert.equal(pool.warm.has('normal:w1'), false);

    // Sıkıştırma öncesi releaseForCompaction boşta sıcak süreci kapatır
    pool.releaseForCompaction('normal:w2');
    assert.equal(pool.warm.has('normal:w2'), false);
    pool.clear();

    // Sıcak süreç başlatılırken hemen kapanırsa güvenli şekilde soğuk yola düşer
    let fb2 = 0;
    const brokenPool = new SessionPool({
      resolveToolFn: () => ({ file: 'claude', args: [] }),
      configFn: () => ({ mcp: [], skills: [], plugins: [] }),
      fallbackExecute: async (a, p) => { fb2++; return { text: 'kurtarıldı:' + p }; },
      spawnFn: () => {
        const proc = makeFakeProc(() => {});
        setTimeout(() => proc.emit('close', 1), 10);
        return proc;
      }
    });
    const resFb = await brokenPool.execute('normal:broken', { engine: 'claude', model: 'opus' }, 'deneme', dir, new AbortController().signal);
    assert.equal(resFb.text, 'kurtarıldı:deneme');
    assert.equal(fb2, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AutoCompactManager sıkıştırmadan önce beforeCompact ile sıcak süreci serbest bırakır', async () => {
  const released = [];
  const now = 1_800_000_000_000;
  const chat = {
    id: 'nc-rel',
    engine: 'claude',
    nativeSessionId: 'sid-rel',
    messages: [{ id: 'a1', role: 'assistant', text: 'bitti', time: now - 56 * 60_000 }]
  };
  const office = { s: { project: '', normalChats: [chat], messages: [], tasks: [], agents: [], teams: [], feed: [] }, busy: new Map() };
  const mgr = new AutoCompactManager({
    getOffice: () => office,
    getNormalChat: () => ({ isRunning: () => false, workdir: () => '' }),
    beforeCompact: (key, sid) => released.push({ key, sid }),
    compactFn: async (e, o) => ({ ok: true, confirmed: true, sessionId: o.sessionId }),
    nowFn: () => now
  });
  await mgr.tick();
  assert.deepEqual(released, [{ key: 'normal:nc-rel', sid: 'sid-rel' }]);
});

test('Office: paralel iki ekip üyesi canlı delta akıtırken birbirinin liveStreams kaydını ezmez ve aşama metrikleri ayrılır', async () => {
  const { Office, fresh } = require('../office.cjs');
  const { TMP_PROJECT } = require('./tmp-project.cjs');
  const s = fresh(TMP_PROJECT);
  const team = s.teams[0];
  const a1 = s.agents.find(a => a.id === team.members[0]);
  const a2 = s.agents.find(a => a.id === team.members[1]);
  const task = { id: 'tk-par', target: team.id, session: '', title: 'Paralel akış', description: 'Test', status: 'Yapılıyor' };
  s.tasks.push(task);

  let releaseA1, releaseA2;
  const p1Ready = new Promise(r => { releaseA1 = r; });
  const p2Ready = new Promise(r => { releaseA2 = r; });
  let seenBothStreams = false;

  const office = new Office(s, () => {}, async (agent, prompt, cwd, signal, onActivity) => {
    if (agent.id === a1.id) {
      onActivity({ delta: 'Birinci üye yazıyor' });
      await p1Ready;
      return { text: 'A1 bitti', timings: { warmHit: true, startupMs: 0, firstVisibleMs: 50, toolTimeMs: 0, toolCount: 0, totalMs: 200 } };
    }
    onActivity({ delta: 'İkinci üye yazıyor' });
    if (task.liveStreams?.[a1.id]?.text === 'Birinci üye yazıyor' && task.liveStreams?.[a2.id]?.text === 'İkinci üye yazıyor') {
      seenBothStreams = true;
    }
    releaseA1();
    await p2Ready;
    return { text: 'A2 bitti', timings: { warmHit: false, startupMs: 100, firstVisibleMs: 150, toolTimeMs: 0, toolCount: 0, totalMs: 300 } };
  });

  const sig = new AbortController().signal;
  const run1 = office.turn(a1, task, 'iş 1', 'Plan hazırlıyor', sig, team.id, { job: '@plan' });
  const run2 = office.turn(a2, task, 'iş 2', 'Kodluyor', sig, team.id, { job: 'j1', member: true });
  await run1;
  // A1 bittikten sonra yalnız A1 temizlenmiş, A2 akışı hâlâ korunmuş olmalı
  assert.equal(task.liveStreams?.[a1.id], undefined);
  assert.equal(task.liveStreams?.[a2.id]?.text, 'İkinci üye yazıyor');
  releaseA2();
  await run2;

  assert.equal(seenBothStreams, true);
  assert.equal(task.liveStreams, undefined);
  assert.ok(task.metrics.some(m => m.agent === a1.id && m.stage === 'plan' && m.timings?.totalMs === 200));
  assert.ok(task.metrics.some(m => m.agent === a2.id && m.stage === 'job' && m.timings?.totalMs === 300));
});

test('Süre dolarken yeni mesaj ve kuyruk gelirse sıkıştırma çalışan turu ve kuyruğu kesmez; yeni yanıt sonrası gereksiz tetiklenmez', async () => {
  const { NormalChatManager } = require('../normal-chat.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-q-comp-'));
  try {
    let clock = 1_800_000_000_000;
    const oldAt = clock - 56 * 60_000;
    const state = {
      project: dir,
      normalChats: [{
        id: 'nc-q',
        title: 'Kuyruk testi',
        engine: 'claude',
        model: '',
        cliMode: 'write',
        nativeSessionId: 'sid-q',
        messages: [
          { id: 'u0', role: 'user', text: 'Eski soru', time: oldAt - 10_000 },
          { id: 'a0', role: 'assistant', text: 'Eski yanıt', time: oldAt }
        ],
        queue: []
      }],
      normalChatRunning: [],
      tasks: [],
      messages: [],
      agents: [],
      teams: []
    };

    let releaseFirst;
    let runIdx = 0;
    const completed = [];
    const ncMgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
      const idx = ++runIdx;
      if (idx === 1) await new Promise(r => { releaseFirst = r; });
      completed.push(idx);
      return { text: 'Yanıt ' + idx, sessionId: 'sid-q' };
    });

    const compactCalls = [];
    const compMgr = new AutoCompactManager({
      getOffice: () => ({ s: state, busy: new Map() }),
      getNormalChat: () => ncMgr,
      compactFn: async (e, o) => { compactCalls.push(o.sessionId); return { ok: true, confirmed: true, sessionId: o.sessionId }; },
      nowFn: () => clock
    });

    // 56. dakikada kullanıcı 2 mesaj arka arkaya gönderir (2. kuyruğa girer)
    const firstTurn = ncMgr.send({ id: 'nc-q', text: 'Yeni iş 1' });
    const secondQueued = ncMgr.send({ id: 'nc-q', text: 'Yeni iş 2' });
    assert.equal(secondQueued.queued, true);

    // Süre dolmuş görünse bile çalışan tur kesilmez ve sıkıştırma başlamaz
    await compMgr.tick();
    assert.equal(compactCalls.length, 0);
    assert.equal(compMgr.pendingAfterTurn.has('normal:nc-q'), true);

    // 1. ve kuyruktaki 2. iş tamamlanır -> son yanıt zamanı taze olduğu için eski döngüden gereksiz sıkıştırma olmaz
    releaseFirst();
    await firstTurn.done;
    await new Promise(r => setTimeout(r, 40));
    assert.deepEqual(completed, [1, 2]);
    // Yeni mesajların timestamp'i gerçek Date.now() ile atandığı için clock'u son mesajdan 1 dk sonraya al
    const latestTime = state.normalChats[0].messages.at(-1).time;
    clock = latestTime + 60_000;
    await compMgr.tick();
    assert.equal(compactCalls.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Sıkıştırma çalışırken gönderilen mesaj kuyruğa alınır ve sıkıştırma bitince otomatik devam.md ipucuyla gönderilir', async () => {
  const { NormalChatManager } = require('../normal-chat.cjs');
  const { DEVAM_RESUME_LINE } = require('../compaction-checkpoint.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-comp-race-'));
  try {
    const now = 1_800_000_000_000;
    const state = {
      project: dir,
      normalChats: [{
        id: 'nc-race',
        title: 'Yarış testi',
        engine: 'claude',
        model: '',
        cliMode: 'write',
        nativeSessionId: 'sid-race',
        messages: [
          { id: 'u0', role: 'user', text: 'Önceki iş', time: now - 58 * 60_000 },
          { id: 'a0', role: 'assistant', text: 'Önceki yanıt', time: now - 56 * 60_000 }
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
    let turnDone;
    const turnFinished = new Promise(r => { turnDone = r; });
    const ncMgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
      seenPrompts.push(prompt);
      return { text: 'Sıkıştırma sonrası devam edildi', sessionId: 'sid-race' };
    }, { onTurnEnd: () => turnDone?.() });

    let finishCompact;
    const compMgr = new AutoCompactManager({
      getOffice: () => ({ s: state, busy: new Map() }),
      getNormalChat: () => ncMgr,
      compactFn: async (e, o) => {
        await new Promise(r => { finishCompact = r; });
        return { ok: true, confirmed: true, sessionId: o.sessionId };
      },
      nowFn: () => now
    });

    // 1) Otomatik sıkıştırma başlar (state = 'running')
    const tickPromise = compMgr.tick();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(state.normalChats[0].compaction.state, 'running');

    // 2) Tam sıkıştırma sürerken kullanıcı mesaj gönderir -> çakışmaz, kuyruğa alınır
    const sent = ncMgr.send({ id: 'nc-race', text: 'Sıkıştırma bitince şunu yap' });
    assert.equal(sent.queued, true);
    assert.equal(sent.waitInfo.reason, 'compaction');
    assert.equal(seenPrompts.length, 0);

    // 3) Sıkıştırma tamamlanır -> kuyruktaki mesaj otomatik başlar ve devam.md ipucunu alır
    finishCompact();
    await tickPromise;
    await turnFinished;
    assert.equal(seenPrompts.length, 1);
    assert.ok(seenPrompts[0].includes(DEVAM_RESUME_LINE));
    assert.ok(seenPrompts[0].includes('Sıkıştırma bitince şunu yap'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SessionPool sıcak Claude oturumunda rate_limit_event kotasını observedQuota içine kaydeder', async () => {
  const { observedQuota } = require('../engine.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-pool-quota-'));
  try {
    const futureReset = Math.floor(Date.now() / 1000) + 3600;
    const pool = new SessionPool({
      resolveToolFn: () => ({ file: 'claude', args: [] }),
      configFn: () => ({ mcp: [], skills: [], plugins: [] }),
      spawnFn: () => makeFakeProc((msg, emit) => {
        if (msg.type === 'control_request') {
          emit({ type: 'control_response', response: { request_id: msg.request_id, response: { model: 'claude-opus-5-5' } } });
          return;
        }
        if (msg.type === 'user') {
          emit({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.42, resetsAt: futureReset } } } });
          emit({ type: 'result', session_id: 's-q1', result: 'ok' });
        }
      })
    });
    await pool.execute('normal:q1', { engine: 'claude', model: 'opus' }, 'selam', dir, new AbortController().signal, () => {});
    const q = observedQuota('claude');
    assert.equal(q.primary?.usedPercent, 42);
    pool.clear();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

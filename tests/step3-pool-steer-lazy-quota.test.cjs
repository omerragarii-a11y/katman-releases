'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { SessionPool } = require('../session-pool.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { LazyMcpProxy, readCachedSchema, writeCachedSchema, wrapMcpServersWithLazyProxy } = require('../mcp-lazy-proxy.cjs');
const ap = require('../account-profiles.cjs');
const { invocation } = require('../engine.cjs');
const { Office } = require('../office.cjs');

function makeFakeProc(onLine) {
  const proc = new EventEmitter();
  proc.pid = 42424;
  proc.exitCode = null;
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.kill = () => { proc.exitCode = 0; proc.emit('close', 0); };
  let buf = '';
  proc.stdin.on('data', chunk => {
    buf += String(chunk);
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) if (l.trim()) onLine(JSON.parse(l), obj => proc.stdout.write(JSON.stringify(obj) + '\n'));
  });
  return proc;
}

test('Step 6 (N1+B1): Codex app-server sıcak oturum havuzu hazırlanır, akışla yanıt verir ve ikinci turda aynı süreci kullanır', async () => {
  let spawns = 0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-codex-pool-'));
  const pool = new SessionPool({
    resolveToolFn: () => ({ file: 'codex', args: [] }),
    configFn: () => ({}),
    spawnFn: () => {
      spawns++;
      return makeFakeProc((req, send) => {
        if (req.method === 'initialize') return send({ jsonrpc: '2.0', id: req.id, result: { userAgent: 'codex-fake' } });
        if (req.method === 'thread/start') return send({ jsonrpc: '2.0', id: req.id, result: { thread: { id: 'thr-12345678901234567890' } } });
        if (req.method === 'turn/start') {
          send({ jsonrpc: '2.0', id: req.id, result: { turn: { id: 'turn-1' } } });
          setImmediate(() => {
            send({ jsonrpc: '2.0', method: 'item/agentMessage/delta', params: { delta: 'Merhaba ' } });
            send({ jsonrpc: '2.0', method: 'item/agentMessage/delta', params: { delta: 'Codex!' } });
            send({ jsonrpc: '2.0', method: 'turn/completed', params: { turn: { status: 'completed', usage: { input_tokens: 100, output_tokens: 20, cached_input_tokens: 50 } } } });
          });
        }
      });
    }
  });
  const agent = { engine: 'codex', model: 'gpt-5.6-codex', access: 'write' };
  pool.prepare('normal:cx1', agent, dir, { persistent: true });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pool.stateOf('normal:cx1')?.state, 'ready');
  const deltas = [];
  const r1 = await pool.execute('normal:cx1', agent, 'selam', dir, new AbortController().signal, d => { if (d?.delta) deltas.push(d.delta); });
  assert.equal(r1.text, 'Merhaba Codex!');
  assert.equal(r1.sessionId, 'thr-12345678901234567890');
  assert.deepEqual(deltas, ['Merhaba ', 'Codex!']);
  const r2 = await pool.execute('normal:cx1', { ...agent, resumeId: r1.sessionId }, 'ikinci tur', dir, new AbortController().signal, () => {});
  assert.equal(r2.text, 'Merhaba Codex!');
  assert.equal(spawns, 1, 'iki turda tek sıcak app-server süreci kullanılmalı');
  pool.clear();
});

test('Step 7 (N4): tur ortası yönlendirme (steer) çalışan sıcak Claude oturumuna kesmeden mesaj iletir', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-steer-'));
  const received = [];
  let releaseTurn;
  const pool = new SessionPool({
    resolveToolFn: () => ({ file: 'claude', args: [] }),
    configFn: () => ({}),
    spawnFn: () => makeFakeProc((req, send) => {
      received.push(req);
      if (req.type === 'control_request' && req.request?.subtype === 'initialize') {
        send({ type: 'control_response', response: { request_id: req.request_id, response: { model: 'claude-opus-5-5' } } });
      } else if (req.type === 'user' && !releaseTurn) {
        releaseTurn = () => send({ type: 'result', result: 'yönlendirmeye uyuldu', usage: { input_tokens: 10, output_tokens: 5 } });
      }
    })
  });
  const state = { project: dir, normalChats: [], agents: [], teams: [], tasks: [] };
  const nc = new NormalChatManager(() => state, () => {}, (spec, prompt, wd, sig, onAct) => pool.execute(spec.sessionKey, spec, prompt, wd, sig, onAct), {});
  nc.sessionPool = pool;
  const chat = nc.create({ engine: 'claude' });
  pool.prepare('normal:' + chat.id, { engine: 'claude', access: 'write', normalChat: true }, dir);
  await new Promise(r => setTimeout(r, 20));
  const turn = nc.send({ id: chat.id, text: 'uzun görev başlat' });
  await new Promise(r => setTimeout(r, 20));
  const steerRes = await nc.steer({ id: chat.id, text: 'sadece X dosyasını değiştir' });
  assert.equal(steerRes.steered, true);
  assert.equal(steerRes.live, true);
  assert.ok(received.some(m => m.type === 'user' && String(m.message?.content || '').includes('sadece X dosyasını değiştir')));
  releaseTurn();
  await turn.done;
  pool.clear();
});

test('Step 8 (N2): LazyMcpProxy önbellekten 0 spawn ile tools/list döner, ilk tools/call çağrısında başlar ve sırları argv yerine env ile geçirir', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-lazymcp-'));
  writeCachedSchema(cacheDir, 'fake-mcp', ['--mode', 'fast'], [{ name: 'ping', description: 'test tool' }]);
  assert.equal(readCachedSchema(cacheDir, 'fake-mcp', ['--mode', 'fast']).tools.length, 1);
  assert.equal(readCachedSchema(cacheDir, 'fake-mcp', ['--mode', 'fast'], { now: Date.now() + 7 * 60 * 60 * 1000 }), null, 'eski şema yeniden çekilmeli');
  const fakeBin = path.join(cacheDir, 'fake-mcp.exe');
  fs.writeFileSync(fakeBin, '');
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(fakeBin, future, future);
  assert.equal(readCachedSchema(cacheDir, 'fake-mcp', ['--mode', 'fast'], { binaryPath: fakeBin }), null, 'güncellenen binary şemayı geçersiz kılmalı');

  let spawns = 0;
  let seenEnvSecret = '';
  const proxy = new LazyMcpProxy({
    name: 'demo',
    command: 'fake-mcp',
    args: ['--mode', 'fast'],
    env: { SECRET_API_KEY: 'super-secret-value' },
    cacheDir,
    idleShutdownMs: 600,
    spawnFn: (_cmd, _args, opts) => {
      spawns++;
      seenEnvSecret = opts.env.SECRET_API_KEY;
      return makeFakeProc((req, send) => {
        if (req.method === 'initialize') return send({ jsonrpc: '2.0', id: req.id, result: { serverInfo: { name: 'demo' } } });
        if (req.method === 'tools/call') return send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'pong' }] } });
      });
    }
  });

  const listed = await proxy.handleRequest({ method: 'tools/list' });
  assert.equal(listed.tools[0].name, 'ping');
  assert.equal(spawns, 0, 'tools/list önbellekten 0 spawn ile dönmeli');

  const called = await proxy.handleRequest({ method: 'tools/call', params: { name: 'ping', arguments: {} } });
  assert.equal(spawns, 1, 'ilk tools/call çocuğu başlatmalı');
  assert.equal(seenEnvSecret, 'super-secret-value');
  assert.equal(called.content[0].text, 'pong');

  const wrapped = wrapMcpServersWithLazyProxy({ demo: { command: 'fake-mcp', args: ['--a'], env: { TOKEN: 's3cr3t' } } }, { cacheDir });
  assert.ok(!wrapped.demo.args.join(' ').includes('s3cr3t'), 'sır asla argv içinde olmamalı');
  assert.equal(wrapped.demo.env.TOKEN, 's3cr3t');
  proxy.shutdown('test-done');
});

test('LazyMcpProxy sayfalı tools/list (nextCursor) yanıtının tüm sayfalarını toplayıp önbelleğe yazar', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-lazymcp-page-'));
  const pages = { '': { tools: [{ name: 'a' }, { name: 'b' }], nextCursor: '2' }, '2': { tools: [{ name: 'c' }], nextCursor: '3' }, '3': { tools: [{ name: 'd' }] } };
  const proxy = new LazyMcpProxy({
    name: 'paged',
    command: 'paged-mcp',
    cacheDir,
    idleShutdownMs: 600,
    spawnFn: () => makeFakeProc((req, send) => {
      if (req.method === 'initialize') return send({ jsonrpc: '2.0', id: req.id, result: { serverInfo: { name: 'paged' } } });
      if (req.method === 'tools/list') return send({ jsonrpc: '2.0', id: req.id, result: pages[String(req.params?.cursor ?? '')] });
    })
  });
  const listed = await proxy.handleRequest({ method: 'tools/list' });
  assert.deepEqual(listed.tools.map(t => t.name), ['a', 'b', 'c', 'd']);
  assert.equal(readCachedSchema(cacheDir, 'paged-mcp', []).tools.length, 4);
  proxy.shutdown('test-done');
});

test('Step 11 (N6+E10): çoklu hesap profilleri onay şartını zorunlu kılar ve CLAUDE_CONFIG_DIR / CODEX_HOME üretir', () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-prof-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-prof-b-'));
  const profiles = [
    { id: 'p1', name: 'Hesap 1', engine: 'claude', configDir: dirA, priority: 1 },
    { id: 'p2', name: 'Hesap 2', engine: 'codex', configDir: dirB, priority: 2 }
  ];
  assert.equal(ap.pickNextProfile({ enabled: true, termsAccepted: false, profiles }, 'claude'), null, 'şartlar onaylanmadan profil seçilmemeli');
  const p1 = ap.pickNextProfile({ enabled: true, termsAccepted: true, profiles }, 'claude');
  assert.equal(p1.id, 'p1');
  assert.deepEqual(ap.envForProfile('claude', p1, { termsAccepted: true }), { CLAUDE_CONFIG_DIR: path.resolve(dirA) });
  const inv = invocation({ engine: 'claude', access: 'write', accountProfile: p1, accountTermsAccepted: true }, 'hi', process.cwd());
  assert.equal(inv.extraEnv.CLAUDE_CONFIG_DIR, path.resolve(dirA));
});

test('Step 11 (E10): ekipte tek iş kota limitine takılırsa yalnız o iş park edilir, bağımsız işler tamamlanır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-e10-park-'));
  const s = {
    project: root,
    agents: [
      { id: 'lead', name: 'Lider', role: 'r-lead', engine: 'claude', enabled: true, access: 'write', handoffs: ['a1', 'a2'] },
      { id: 'a1', name: 'ClaudeDev', role: 'r-dev', engine: 'claude', enabled: true, access: 'write', handoffs: ['lead'] },
      { id: 'a2', name: 'CodexDev', role: 'r-dev', engine: 'codex', enabled: true, access: 'write', handoffs: ['lead'] }
    ],
    roles: [
      { id: 'r-lead', name: 'Lider', functionName: 'Liderlik', kind: 'lead', prompt: 'Lider' },
      { id: 'r-dev', name: 'Geliştirici', functionName: 'Kodlama', kind: 'dev', prompt: 'Dev' }
    ],
    teams: [{ id: 't1', name: 'Ekip', lead: 'lead', members: ['lead', 'a1', 'a2'], limits: { maxSteps: 10, recoveries: 0 } }],
    tasks: [], messages: [], feed: [], reports: [], decisions: [], sessions: [], nativeSessions: {}, usage: {}, live: {}
  };
  let a2Ran = false;
  const office = new Office(s, () => {}, async agent => {
    if (agent.id === 'lead') return { text: JSON.stringify({ plan: 'Paralel', jobs: [{ id: 'j1', agent: 'a1', task: 'iş 1', after: [] }, { id: 'j2', agent: 'a2', task: 'iş 2', after: [] }] }) };
    if (agent.id === 'a1') throw new Error("You've hit your 5-hour limit · resets 12:50am");
    a2Ran = true;
    return { text: 'CodexDev işini bitirdi.' };
  });
  const task = { id: 'task-e10', title: 'Test', description: 'İki paralel iş', target: 't1', session: '', status: 'Yapılacak', created: Date.now(), error: '' };
  s.tasks.push(task);
  await office.start(task, 't1');
  assert.equal(a2Ran, true, 'kota takılmayan bağımsız iş tamamlanmalı');
  assert.ok(task.parkedQuotaJobs?.j1, 'kota takılan iş parkedQuotaJobs kaydına düşmeli');
  assert.equal(task.jobFailures?.j1?.class, 'quota');
});

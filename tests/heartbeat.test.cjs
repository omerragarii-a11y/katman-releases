const test = require('node:test');
const assert = require('node:assert');
const { classifyHeartbeat, formatHeartbeat, summarizeHeartbeats, DEFAULT_WARN_IDLE_MS, DEFAULT_TOOL_IDLE_MS } = require('../heartbeat.cjs');

test('classifyHeartbeat - null/undefined input', async (t) => {
  const hb = classifyHeartbeat(null);
  assert.strictEqual(hb.state, 'calisiyor');
  assert.ok(hb.startedAt > 0);
  assert.strictEqual(hb.elapsedMs, 0);
  assert.strictEqual(hb.silentMs, 0);
});

test('classifyHeartbeat - fresh turn (working)', (t) => {
  const now = Date.now();
  const hb = classifyHeartbeat(
    { startedAt: now, lastEventAt: now },
    now
  );
  assert.strictEqual(hb.state, 'calisiyor');
  assert.strictEqual(hb.elapsedMs, 0);
  assert.strictEqual(hb.silentMs, 0);
});

test('classifyHeartbeat - silent (passed warn threshold)', (t) => {
  const now = Date.now();
  const startedAt = now - 180000; // 3 min ago
  const lastEventAt = now - DEFAULT_WARN_IDLE_MS - 10000; // 2:10 min ago
  const hb = classifyHeartbeat(
    { startedAt, lastEventAt },
    now
  );
  assert.strictEqual(hb.state, 'sessiz');
  assert.ok(hb.silentMs > DEFAULT_WARN_IDLE_MS);
});

test('classifyHeartbeat - awaiting approval', (t) => {
  const now = Date.now();
  const hb = classifyHeartbeat(
    { startedAt: now - 60000, lastEventAt: now, awaitingApproval: true },
    now
  );
  assert.strictEqual(hb.state, 'izin-bekliyor');
});

test('classifyHeartbeat - suspected stuck (hard limit approaching)', (t) => {
  const now = Date.now();
  const toolIdleMs = DEFAULT_TOOL_IDLE_MS;
  const hardMs = Math.max(DEFAULT_TOOL_IDLE_MS, toolIdleMs * 2);
  const startedAt = now - 600000; // 10 min ago
  const lastEventAt = now - hardMs * 0.8; // past 80% of hard limit

  const hb = classifyHeartbeat(
    { startedAt, lastEventAt, inTool: true },
    now
  );
  assert.strictEqual(hb.state, 'takildi-supheli');
});

test('formatHeartbeat - compact format working', (t) => {
  const hb = {
    startedAt: Date.now() - 60000,
    lastEventAt: Date.now(),
    elapsedMs: 60000,
    silentMs: 0,
    state: 'calisiyor'
  };
  const text = formatHeartbeat(hb, { compact: true });
  assert.strictEqual(text, 'Çalışıyor');
});

test('formatHeartbeat - compact format silent', (t) => {
  const hb = {
    startedAt: Date.now() - 180000,
    lastEventAt: Date.now() - 120000,
    elapsedMs: 180000,
    silentMs: 120000,
    state: 'sessiz'
  };
  const text = formatHeartbeat(hb, { compact: true });
  assert.match(text, /Sessiz \d+ dk/);
});

test('formatHeartbeat - compact format awaiting approval', (t) => {
  const hb = {
    startedAt: Date.now() - 60000,
    lastEventAt: Date.now(),
    elapsedMs: 60000,
    silentMs: 0,
    state: 'izin-bekliyor'
  };
  const text = formatHeartbeat(hb, { compact: true });
  assert.strictEqual(text, 'İzin bekliyor');
});

test('formatHeartbeat - full format with elapsed time', (t) => {
  const hb = {
    startedAt: Date.now() - 80000,
    lastEventAt: Date.now(),
    elapsedMs: 80000,
    silentMs: 0,
    state: 'calisiyor'
  };
  const text = formatHeartbeat(hb, { compact: false });
  assert.match(text, /Çalışıyor 1:\d+/);
});

test('formatHeartbeat - full format with silent time', (t) => {
  const hb = {
    startedAt: Date.now() - 300000,
    lastEventAt: Date.now() - 120000,
    elapsedMs: 300000,
    silentMs: 120000,
    state: 'sessiz'
  };
  const text = formatHeartbeat(hb, { compact: false });
  assert.match(text, /· Sessiz 2 dk/);
});

test('formatHeartbeat - time formatting seconds', (t) => {
  const hb = {
    startedAt: Date.now() - 45000,
    lastEventAt: Date.now(),
    elapsedMs: 45000,
    silentMs: 0,
    state: 'calisiyor'
  };
  const text = formatHeartbeat(hb, { compact: false });
  assert.match(text, /45 sn/);
});

test('formatHeartbeat - time formatting minutes:seconds', (t) => {
  const hb = {
    startedAt: Date.now() - 125000, // 2:05
    lastEventAt: Date.now(),
    elapsedMs: 125000,
    silentMs: 0,
    state: 'calisiyor'
  };
  const text = formatHeartbeat(hb, { compact: false });
  assert.match(text, /2:0[0-9]/);
});

test('summarizeHeartbeats - empty array', (t) => {
  const text = summarizeHeartbeats([]);
  assert.strictEqual(text, '');
});

test('summarizeHeartbeats - mixed states', (t) => {
  const heartbeats = [
    { state: 'calisiyor' },
    { state: 'calisiyor' },
    { state: 'sessiz' },
    { state: 'izin-bekliyor' },
    { state: 'takildi-supheli' }
  ];
  const text = summarizeHeartbeats(heartbeats);
  assert.match(text, /2 çalışıyor/);
  assert.match(text, /1 sessiz/);
  assert.match(text, /1 izin bekliyor/);
  assert.match(text, /1 takılmış/);
});

test('summarizeHeartbeats - single state', (t) => {
  const heartbeats = [
    { state: 'calisiyor' },
    { state: 'calisiyor' },
    { state: 'calisiyor' }
  ];
  const text = summarizeHeartbeats(heartbeats);
  assert.strictEqual(text, '3 çalışıyor');
});

test('classifyHeartbeat - preserves elapsed time accuracy', (t) => {
  const start = Date.now() - 123456;
  const last = Date.now() - 10000;
  const now = Date.now();

  const hb = classifyHeartbeat(
    { startedAt: start, lastEventAt: last },
    now
  );

  assert.ok(Math.abs(hb.elapsedMs - 123456) < 100);
  assert.ok(Math.abs(hb.silentMs - 10000) < 100);
});

test('classifyHeartbeat - transitions from working to silent', (t) => {
  const startedAt = Date.now() - 180000;

  // Initially working
  const hb1 = classifyHeartbeat(
    { startedAt, lastEventAt: Date.now() },
    Date.now()
  );
  assert.strictEqual(hb1.state, 'calisiyor');

  // After warn threshold passes
  const now2 = Date.now();
  const hb2 = classifyHeartbeat(
    { startedAt, lastEventAt: now2 - DEFAULT_WARN_IDLE_MS - 5000 },
    now2
  );
  assert.strictEqual(hb2.state, 'sessiz');
});

test('formatHeartbeat - null input', (t) => {
  const text = formatHeartbeat(null);
  assert.strictEqual(text, '');
});

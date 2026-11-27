const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { BoardAutopilot, normalizeTaskAutopilot, sortLaneTasks } = require('../board-autopilot.cjs');

test('BoardAutopilot executes Yapılacak cards in board priority order and chains previous session', async () => {
  let nowMs = 1_700_000_000_000;
  const dispatched = [];
  const running = new Set();
  const s = {
    tasks: [
      { id: 't-low', title: 'Alt öncelik', description: 'Alt', status: 'Yapılacak', boardOrder: 20, autopilot: { trigger: 'sequential', kind: 'normal', engine: 'claude', sessionPolicy: 'previous' } },
      { id: 't-pin', title: 'Sabit en üst', description: 'En üst', status: 'Yapılacak', pinned: true, boardOrder: 99, autopilot: { trigger: 'sequential', kind: 'normal', engine: 'claude', effort: 'high', sessionPolicy: 'new' } },
      { id: 't-manual', title: 'Hariç tutulan', description: 'Elle', status: 'Yapılacak', autopilot: { trigger: 'manual' } }
    ],
    normalChats: [],
    sessions: [],
    agents: [],
    teams: []
  };

  const ap = new BoardAutopilot({
    getState: () => s,
    now: () => nowMs,
    isTaskRunning: t => running.has(t.id),
    dispatchTask: async (task, payload) => {
      dispatched.push({ id: task.id, payload });
      running.add(task.id);
      task.status = 'Yapılıyor';
      let sid = payload.sessionId;
      if (sid === '__new__') {
        sid = 'nc-' + dispatched.length;
        s.normalChats.push({ id: sid, title: task.title, engine: payload.engine || 'claude' });
      }
      task.normalChatId = sid;
      return { kind: 'normal', target: '__normal__', sessionId: sid, taskId: task.id };
    }
  });

  try {
    ap.start();
    await new Promise(r => setTimeout(r, 10));
    // En üstteki sabit kart başlamış olmalı
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].id, 't-pin');
    assert.equal(dispatched[0].payload.sessionId, '__new__');
    assert.equal(dispatched[0].payload.effort, 'high');

    // İlk kart Bitti olunca sıradaki t-low kartı, ilk kartın açtığı oturum (nc-1) ile başlamalı
    running.delete('t-pin');
    s.tasks.find(t => t.id === 't-pin').status = 'Bitti';
    ap.onTaskSettled('t-pin');
    await new Promise(r => setTimeout(r, 10));

    assert.equal(dispatched.length, 2);
    assert.equal(dispatched[1].id, 't-low');
    assert.equal(dispatched[1].payload.sessionId, 'nc-1');

    // İkinci kart da Bitti olunca manuel kart çalışmadan otonom tamamlanmalı
    running.delete('t-low');
    s.tasks.find(t => t.id === 't-low').status = 'Bitti';
    ap.onTaskSettled('t-low');
    await new Promise(r => setTimeout(r, 10));

    assert.equal(dispatched.length, 2);
    const st = ap.status();
    assert.equal(st.active, false);
    assert.equal(st.done, 2);
  } finally {
    ap.dispose();
  }
});

test('BoardAutopilot triggers scheduled cards at computer clock time and prioritizes due scheduled cards', async () => {
  let nowMs = 1_700_000_000_000;
  const dispatched = [];
  const running = new Set();
  const s = {
    tasks: [
      { id: 't-future', title: 'Saat 15:00 işi', description: 'Zamanlı', status: 'Yapılacak', autopilot: { trigger: 'scheduled', scheduledAt: nowMs + 60_000, kind: 'normal', engine: 'codex', sessionPolicy: 'new' } }
    ],
    normalChats: [],
    sessions: [],
    agents: [],
    teams: []
  };

  const ap = new BoardAutopilot({
    getState: () => s,
    now: () => nowMs,
    isTaskRunning: t => running.has(t.id),
    dispatchTask: async (task, payload) => {
      dispatched.push({ id: task.id, payload });
      running.add(task.id);
      task.status = 'Yapılıyor';
      return { kind: 'normal', target: '__normal__', sessionId: 'nc-sched', taskId: task.id };
    }
  });

  try {
    ap.start();
    await new Promise(r => setTimeout(r, 10));
    // Vakti gelmediği için başlamamalı ama otonom aktif kalmalı
    assert.equal(dispatched.length, 0);
    assert.equal(ap.status().active, true);
    assert.equal(ap.status().scheduled, 1);

    // Bilgisayar saatini 61 sn ileri al
    nowMs += 61_000;
    await ap.tick();
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].id, 't-future');
    assert.equal(dispatched[0].payload.engine, 'codex');
  } finally {
    ap.dispose();
  }
});

test('BoardAutopilot respects onError pause vs skip and supports applyDefaultsToTodo', async () => {
  const dispatched = [];
  const running = new Set();
  const s = {
    tasks: [
      { id: 'a', title: 'Kart A', description: 'A', status: 'Yapılacak', boardOrder: 1 },
      { id: 'b', title: 'Kart B', description: 'B', status: 'Yapılacak', boardOrder: 2 }
    ],
    normalChats: [],
    sessions: [],
    agents: [],
    teams: []
  };

  const ap = new BoardAutopilot({
    getState: () => s,
    isTaskRunning: t => running.has(t.id),
    dispatchTask: async (task, payload) => {
      dispatched.push(task.id);
      running.add(task.id);
      task.status = 'Yapılıyor';
      return { kind: payload.kind, target: '__normal__', sessionId: 's-' + task.id, taskId: task.id };
    }
  });

  try {
    const bulk = ap.applyDefaultsToTodo({ trigger: 'sequential', kind: 'normal', engine: 'claude', effort: 'medium' });
    assert.equal(bulk.updated, 2);
    assert.equal(s.tasks[0].autopilot.engine, 'claude');

    ap.start({ onError: 'pause' });
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(dispatched, ['a']);

    // Kart A hata ile Beklemede olursa onError:'pause' duraklatmalı
    running.delete('a');
    s.tasks[0].status = 'Beklemede';
    s.tasks[0].error = 'Derleme hatası';
    ap.onTaskSettled('a');
    await new Promise(r => setTimeout(r, 10));
    assert.equal(ap.status().paused, true);
    assert.equal(ap.status().lastError, 'Derleme hatası');
    assert.deepEqual(dispatched, ['a']);

    // Devam ettirilince Kart B başlamalı
    ap.resume();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(ap.status().paused, false);
    assert.deepEqual(dispatched, ['a', 'b']);
  } finally {
    ap.dispose();
  }
});

test('board-autopilot UI helpers render scheduled/sequential pills and lane summary', async () => {
  const mod = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'board-autopilot.js')).href);
  const s = {
    boardAutopilot: { active: true, paused: false, onError: 'skip', runTaskIds: ['t1', 't2', 't3'] },
    tasks: [
      { id: 't1', title: 'Biten', status: 'Bitti' },
      { id: 't2', title: 'Sıralı iş', status: 'Yapılacak', autopilot: { trigger: 'sequential', kind: 'normal' } },
      { id: 't3', title: 'Saatli iş', status: 'Yapılacak', autopilot: { trigger: 'scheduled', scheduledAt: Date.now() + 3600_000, kind: 'team' } }
    ]
  };
  const sum = mod.autopilotLaneSummary(s);
  assert.equal(sum.active, true);
  assert.equal(sum.done, 1);
  assert.equal(sum.waiting, 1);
  assert.equal(sum.scheduled, 1);
  assert.equal(sum.total, 3);

  assert.match(mod.taskAutopilotPillHtml(s.tasks[1], s), /Sıralı/);
  assert.match(mod.taskAutopilotPillHtml(s.tasks[2], s), /is-ap-sched/);
  assert.equal(mod.taskAutopilotPillHtml(s.tasks[0], s), '');
});

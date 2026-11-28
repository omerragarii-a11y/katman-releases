const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const {
  buildQuotaReport,
  mergeQuotaWindows,
  detectWindowReset,
  createQuotaTracker
} = require('../quota.cjs');

async function loadEsm(rel) {
  return import(pathToFileURL(path.resolve(__dirname, '..', rel)).href);
}

test('buildQuotaReport normal artış, sıfır değişim ve pencere yenilenmesini doğru hesaplar', () => {
  const startedAt = 1764000000000;
  const endedAt = startedAt + 480000;
  const report = buildQuotaReport({
    startedAt,
    endedAt,
    mode: 'team',
    usedEntries: [
      { engine: 'claude', model: 'claude-opus-5-5' },
      { engine: 'codex', model: 'gpt-6.2-codex' }
    ],
    beforeByEngine: {
      claude: {
        primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: 1764000200, observedAt: startedAt },
        secondary: { usedPercent: 68, windowDurationMins: 10080, resetsAt: 1764500000, observedAt: startedAt }
      },
      codex: {
        primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: 1764000100, observedAt: startedAt },
        secondary: { usedPercent: 99, windowDurationMins: 10080, resetsAt: 1764500000, observedAt: startedAt }
      },
      gemini: {
        primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1764010000, observedAt: startedAt }
      }
    },
    afterByEngine: {
      claude: {
        primary: { usedPercent: 9, windowDurationMins: 300, resetsAt: 1764018200, observedAt: endedAt },
        secondary: { usedPercent: 93, windowDurationMins: 10080, resetsAt: 1764500000, observedAt: endedAt }
      },
      codex: {
        primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: 1764018100, observedAt: endedAt },
        secondary: { usedPercent: 99, windowDurationMins: 10080, resetsAt: 1764500000, observedAt: endedAt }
      },
      gemini: {
        primary: { usedPercent: 55, windowDurationMins: 300, resetsAt: 1764010000, observedAt: endedAt }
      }
    }
  });

  assert.ok(report);
  assert.equal(report.mode, 'team');
  // Yalnız görevde kullanılan motorlar (claude + codex) rapora girer; kullanılmayan gemini girmez.
  assert.deepEqual(report.engines.map(e => e.engine), ['claude', 'codex']);

  const claude5 = report.engines[0].windows[0];
  const claude7 = report.engines[0].windows[1];
  assert.equal(claude5.before, 10);
  assert.equal(claude5.after, 9);
  assert.equal(claude5.reset, true);
  assert.equal(claude7.before, 68);
  assert.equal(claude7.after, 93);
  assert.equal(claude7.delta, 25);
  assert.equal(claude7.reset, false);

  const codex5 = report.engines[1].windows[0];
  const codex7 = report.engines[1].windows[1];
  assert.equal(codex5.reset, true);
  assert.equal(codex7.before, 99);
  assert.equal(codex7.after, 99);
  assert.equal(codex7.delta, 0);
  assert.equal(codex7.reset, false);
});

test('mergeQuotaWindows daha güncel observedAt penceresini korur ve Gemini model grubunu seçer', () => {
  const merged = mergeQuotaWindows(
    { primary: { usedPercent: 20, windowDurationMins: 300, observedAt: 1000 } },
    { primary: { usedPercent: 28, windowDurationMins: 300, observedAt: 2000 }, secondary: { usedPercent: 50, windowDurationMins: 10080, observedAt: 1500 } }
  );
  assert.equal(merged.primary.usedPercent, 28);
  assert.equal(merged.secondary.usedPercent, 50);

  const keptNewer = mergeQuotaWindows(
    { primary: { usedPercent: 35, windowDurationMins: 300, observedAt: 5000 } },
    { primary: { usedPercent: 28, windowDurationMins: 300, observedAt: 2000 } }
  );
  assert.equal(keptNewer.primary.usedPercent, 35);

  assert.equal(detectWindowReset({ usedPercent: 30 }, { usedPercent: 12 }, Date.now()), true);
  assert.equal(detectWindowReset({ usedPercent: 30 }, { usedPercent: 35 }, Date.now()), false);

  const gemRep = buildQuotaReport({
    mode: 'normal',
    usedEntries: [{ engine: 'gemini', model: 'claude-sonnet-4-6' }],
    beforeByEngine: {
      gemini: {
        groups: [
          { id: 'gemini', name: 'Gemini Modelleri', shortName: 'Gemini', primary: { usedPercent: 10, windowDurationMins: 300 } },
          { id: 'claude-gpt', name: 'Claude & GPT', shortName: 'Claude/GPT', primary: { usedPercent: 20, windowDurationMins: 300 }, secondary: { usedPercent: 40, windowDurationMins: 10080 } }
        ]
      }
    },
    afterByEngine: {
      gemini: {
        groups: [
          { id: 'gemini', name: 'Gemini Modelleri', shortName: 'Gemini', primary: { usedPercent: 10, windowDurationMins: 300 } },
          { id: 'claude-gpt', name: 'Claude & GPT', shortName: 'Claude/GPT', primary: { usedPercent: 26, windowDurationMins: 300 }, secondary: { usedPercent: 42, windowDurationMins: 10080 } }
        ]
      }
    }
  });
  assert.equal(gemRep.engines.length, 1);
  assert.equal(gemRep.engines[0].windows.length, 2);
  assert.equal(gemRep.engines[0].windows[0].delta, 6);
  assert.equal(gemRep.engines[0].windows[1].delta, 2);
});

test('createQuotaTracker görev başı ve sonu kota farkını yakalar ve yavaş yenilemede onUpdate tetikler', async () => {
  const store = {
    claude: {
      primary: { usedPercent: 12, windowDurationMins: 300, observedAt: 1000 },
      secondary: { usedPercent: 40, windowDurationMins: 10080, observedAt: 1000 }
    }
  };
  const tracker = createQuotaTracker({
    getQuota: eng => store[eng] || null,
    refreshQuota: async eng => {
      await new Promise(r => setTimeout(r, 40));
      if (eng === 'claude') {
        store.claude = {
          primary: { usedPercent: 18, windowDurationMins: 300, observedAt: 2000 },
          secondary: { usedPercent: 43, windowDurationMins: 10080, observedAt: 2000 }
        };
      }
      return store[eng] || null;
    },
    fastWaitMs: 10
  });

  const turn = { id: 'reply-1' };
  tracker.begin(turn, ['claude']);

  let updatedRep = null;
  const initial = await tracker.finish(turn, [{ engine: 'claude', model: 'claude-opus-5-5' }], {
    mode: 'normal',
    onUpdate: rep => { updatedRep = rep; }
  });
  assert.ok(initial);
  assert.equal(initial.engines[0].windows[0].before, 12);

  await new Promise(r => setTimeout(r, 80));
  assert.ok(updatedRep);
  assert.equal(updatedRep.engines[0].windows[0].after, 18);
  assert.equal(updatedRep.engines[0].windows[0].delta, 6);
  assert.equal(turn.quotaReport.engines[0].windows[1].delta, 3);
});

test('renderTurnQuotaPill ve sohbet görünümleri (Normal CLI, Bireysel Ajan, Ekip) kota raporunu .reply-footer çekmecesinde modern şekilde üretir', async () => {
  if (!globalThis.localStorage) {
    const store = new Map();
    globalThis.localStorage = {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    };
  }
  const { renderTurnQuotaPill } = await loadEsm('ui/quota-report.js');
  const { normalChatView } = await loadEsm('ui/normal-chat-view.js');
  const { chatView } = await loadEsm('ui/chat-view.js');

  const singleReport = {
    startedAt: 1764000000000,
    endedAt: 1764000480000,
    mode: 'normal',
    engines: [{
      engine: 'claude',
      name: 'Claude Code',
      shortName: 'Claude',
      windows: [
        { key: 'primary', label: '5 saat', shortLabel: '5s', before: 10, after: 9, delta: -1, reset: true, resetsAt: Math.floor(Date.now() / 1000) + 7200 },
        { key: 'secondary', label: 'Haftalık', shortLabel: '7g', before: 68, after: 93, delta: 25, reset: false, resetsAt: Math.floor(Date.now() / 1000) + 200000 }
      ]
    }]
  };

  const singleHtml = renderTurnQuotaPill(singleReport, { id: 'test-1' });
  assert.match(singleHtml, /class="turn-quota-pill"/);
  assert.match(singleHtml, /Görev öncesi → görev sonrası/);
  assert.match(singleHtml, /%10→%9/);
  assert.match(singleHtml, /yenilendi/);
  assert.match(singleHtml, /%68→%93/);
  assert.match(singleHtml, /\+%25/);

  // Normal CLI görünümü
  const normalState = {
    project: 'C:\\proj',
    projects: [{ id: 'p1', name: 'Demo', folder: 'C:\\proj' }],
    engines: { claude: { installed: true, name: 'Claude Code', models: [] } },
    agents: [],
    teams: [],
    roles: [],
    tasks: [],
    messages: [],
    feed: [],
    reports: [],
    decisions: [],
    sessions: [],
    normalChats: [{
      id: 'nc1',
      title: 'Test CLI',
      engine: 'claude',
      model: 'claude-opus-5-5',
      cliMode: 'write',
      messages: [
        { id: 'u1', role: 'user', text: 'Görev yap', time: 1764000000000 },
        {
          id: 'a1',
          role: 'assistant',
          text: 'Görev tamamlandı.',
          time: 1764000480000,
          running: false,
          engine: 'claude',
          model: 'claude-opus-5-5',
          durationMs: 480000,
          todos: { items: [{ text: 'Adım 1', status: 'completed' }] },
          quotaReport: singleReport
        }
      ],
      queue: []
    }]
  };
  const normalHtml = normalChatView(normalState, normalState.normalChats[0], '', {}, '');
  assert.match(normalHtml, /class="reply-footer"/);
  // Süre/adım pili kalıcı satırda, kota pili kapalı çekmecede durur
  assert.ok(normalHtml.indexOf('data-task-steps="nts-a1"') < normalHtml.indexOf('reply-footer-drawer'));
  assert.ok(normalHtml.indexOf('data-turn-quota="ntq-a1"') > normalHtml.indexOf('reply-footer-drawer'));
  assert.match(normalHtml, /data-task-steps="nts-a1"/);
  assert.match(normalHtml, /data-turn-quota="ntq-a1"/);

  // Ekip modu (2 motor)
  const teamReport = {
    startedAt: 1764000000000,
    endedAt: 1764000600000,
    mode: 'team',
    engines: [
      singleReport.engines[0],
      {
        engine: 'codex',
        name: 'Codex',
        shortName: 'Codex',
        windows: [
          { key: 'primary', label: '5 saat', shortLabel: '5s', before: 0, after: 0, delta: 0, reset: true, resetsAt: null },
          { key: 'secondary', label: 'Haftalık', shortLabel: '7g', before: 99, after: 99, delta: 0, reset: false, resetsAt: null }
        ]
      }
    ]
  };
  const teamState = {
    project: 'C:\\proj',
    projects: [{ id: 'p1', name: 'Demo', folder: 'C:\\proj' }],
    engines: {
      claude: { installed: true, name: 'Claude Code', models: [] },
      codex: { installed: true, name: 'Codex', models: [] }
    },
    roles: [{ id: 'lead', name: 'Lider', kind: 'lead' }, { id: 'dev', name: 'Geliştirici', kind: 'worker' }],
    agents: [
      { id: 'ag1', name: 'Ada', engine: 'claude', model: 'claude-opus-5-5', role: 'lead', enabled: true, color: '#a8e070' },
      { id: 'ag2', name: 'Bora', engine: 'codex', model: 'gpt-6.2-codex', role: 'dev', enabled: true, color: '#7bc8f6' },
      { id: 'ag3', name: 'Cem', engine: 'claude', model: 'claude-opus-5-5', role: 'dev', enabled: true, color: '#e0c070' }
    ],
    teams: [{ id: 'tm1', name: 'Çekirdek Ekip', lead: 'ag1', members: ['ag1', 'ag2'] }],
    busy: {},
    tasks: [
      {
        id: 'tk1',
        target: 'tm1',
        session: '',
        title: 'Ekip görevi',
        description: 'Ekip görevi',
        status: 'Bitti',
        created: 1764000000000,
        todos: { items: [{ text: 'Planla', status: 'completed' }, { text: 'Uygula', status: 'completed' }] },
        quotaReport: teamReport
      },
      {
        id: 'tk2',
        target: 'ag3',
        session: '',
        title: 'Bireysel görev',
        description: 'Bireysel görev',
        status: 'Bitti',
        created: 1764000000000,
        quotaReport: { ...singleReport, mode: 'agent' }
      }
    ],
    running: [],
    messages: [
      { id: 'm1', target: 'tm1', who: 'user', text: 'Ekip görevi', task: 'tk1', time: 1764000000000 },
      { id: 'm2', target: 'tm1', who: 'ag1', text: 'Ekip görevi bitti.', task: 'tk1', time: 1764000600000 },
      { id: 'm3', target: 'ag3', who: 'user', text: 'Bireysel görev', task: 'tk2', time: 1764000000000 },
      { id: 'm4', target: 'ag3', who: 'ag3', text: 'Bireysel görev bitti.', task: 'tk2', time: 1764000480000 }
    ],
    feed: [{ task: 'tk1', type: 'turn-end', durationMs: 480000 }],
    reports: [],
    decisions: [],
    sessions: [],
    normalChats: []
  };
  const teamHtml = chatView(teamState, 'tm1', '', teamState.messages.filter(m => m.target === 'tm1'), '', {}, '');
  assert.match(teamHtml, /class="reply-footer"/);
  assert.match(teamHtml, /data-task-steps="ts-tk1"/);
  assert.match(teamHtml, /data-turn-quota="tq-tk1"/);
  assert.match(teamHtml, /turn-quota-pill is-multi/);
  assert.match(teamHtml, /Ekip görevi · 2 motor/);
  assert.match(teamHtml, /data-quota-engine="claude"/);
  assert.match(teamHtml, /data-quota-engine="codex"/);

  const soloHtml = chatView(teamState, 'ag3', '', teamState.messages.filter(m => m.target === 'ag3'), '', {}, '');
  assert.match(soloHtml, /class="reply-footer"/);
  assert.match(soloHtml, /data-turn-quota="tq-tk2"/);
  assert.match(soloHtml, /Bireysel ajan · Claude Code/);
});

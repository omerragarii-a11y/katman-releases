const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function loadChatOpsWithFakeElectron() {
  const origLoad = Module._load;
  const target = require.resolve('../actions/chat-ops.cjs');
  delete require.cache[target];
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { dialog: {}, shell: {}, clipboard: {}, nativeImage: {} };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    return require('../actions/chat-ops.cjs');
  } finally {
    Module._load = origLoad;
  }
}

function makeChatHarness() {
  const s = {
    project: 'C:/proj',
    agents: [],
    teams: [],
    tasks: [],
    messages: [],
    sessions: [],
    nativeSessions: {},
    normalChats: [{ id: 'nc-1', title: 'Tasarım 1', engine: 'claude', messages: [] }],
    sessionGroups: [],
    sessionGroupMap: {}
  };
  let saveCalls = 0;
  let changedCalls = 0;
  const K = {
    str: (v, max = 200) => String(v ?? '').trim().slice(0, max),
    required: (v, max = 200) => {
      const t = String(v ?? '').trim().slice(0, max);
      if (!t) throw Error('Zorunlu alan boş.');
      return t;
    },
    save: () => { saveCalls++; },
    changed: () => { changedCalls++; },
    snapshot: () => ({
      ...s,
      sessionGroups: s.sessionGroups.map(g => ({ ...g })),
      sessionGroupMap: { ...s.sessionGroupMap }
    }),
    normalChat: {
      delete: id => { s.normalChats = s.normalChats.filter(c => c.id !== id); }
    },
    office: { runs: new Map() },
    clearQuota: () => {},
    sessionPool: { invalidate: () => {} }
  };
  const { create } = loadChatOpsWithFakeElectron();
  return { s, ops: create(K), counts: () => ({ saveCalls, changedCalls }) };
}

test('sessionGroupCreate / Rename / Toggle / Assign / Delete uçtan uca çalışır', async () => {
  const { s, ops, counts } = makeChatHarness();
  const k1 = JSON.stringify(['__normal__', 'nc-1']);
  const k2 = JSON.stringify(['team-1', 's-1']);

  const snap1 = await ops.sessionGroupCreate({ name: 'Tasarım', keys: [k1] }, s, 'sessionGroupCreate');
  assert.equal(snap1.sessionGroups.length, 1);
  const gid = snap1.sessionGroups[0].id;
  assert.equal(snap1.sessionGroups[0].name, 'Tasarım');
  assert.equal(snap1.sessionGroupMap[k1], gid);
  assert.equal(counts().saveCalls, 1);
  assert.equal(counts().changedCalls, 1);

  const snap2 = await ops.sessionGroupRename({ id: gid, name: 'UI Tasarım' }, s, 'sessionGroupRename');
  assert.equal(snap2.sessionGroups[0].name, 'UI Tasarım');

  const snap3 = await ops.sessionGroupToggle({ id: gid }, s, 'sessionGroupToggle');
  assert.equal(snap3.sessionGroups[0].collapsed, true);

  // Kapalı gruba oturum taşıyınca otomatik açılır
  const snap4 = await ops.sessionGroupAssign({ keys: [k2], groupId: gid }, s, 'sessionGroupAssign');
  assert.equal(snap4.sessionGroupMap[k2], gid);
  assert.equal(snap4.sessionGroups[0].collapsed, false);

  // Gruptan çıkarma (groupId: '')
  const snap5 = await ops.sessionGroupAssign({ keys: [k1], groupId: '' }, s, 'sessionGroupAssign');
  assert.equal(snap5.sessionGroupMap[k1], undefined);
  assert.equal(snap5.sessionGroupMap[k2], gid);

  // Grup silinince harita temizlenir, oturumlar korunur
  const snap6 = await ops.sessionGroupDelete({ id: gid }, s, 'sessionGroupDelete');
  assert.equal(snap6.sessionGroups.length, 0);
  assert.equal(snap6.sessionGroupMap[k2], undefined);
  assert.equal(s.normalChats.length, 1);
});

test('normalChatDelete silinen oturumu sessionGroupMap içinden temizler', async () => {
  const { s, ops } = makeChatHarness();
  const k1 = JSON.stringify(['__normal__', 'nc-1']);
  const snap1 = await ops.sessionGroupCreate({ name: 'Tasarım', keys: [k1] }, s, 'sessionGroupCreate');
  assert.ok(snap1.sessionGroupMap[k1]);

  const snap2 = await ops.normalChatDelete({ id: 'nc-1' }, s, 'normalChatDelete');
  assert.equal(snap2.sessionGroupMap[k1], undefined);
});

test('groupVisibleRows ve sessionDirectory grupları, sürükle-bırak özniteliklerini ve aramayı doğru üretir', async () => {
  const { groupVisibleRows, sessionKey, NORMAL_TARGET } = await import(
    pathToFileURL(path.resolve(__dirname, '../ui/session-list.js')).href
  );
  const { sessionDirectory } = await import(
    pathToFileURL(path.resolve(__dirname, '../ui/session-directory.js')).href
  );

  const k1 = sessionKey(NORMAL_TARGET, 'nc-1');
  const k2 = sessionKey(NORMAL_TARGET, 'nc-2');
  const rows = [
    { key: k1, target: NORMAL_TARGET, id: 'nc-1', name: 'Buton tasarımı', targetName: 'Claude Code', engine: 'claude', pinned: false, status: 'done', updated: 200 },
    { key: k2, target: NORMAL_TARGET, id: 'nc-2', name: 'API hızlandırma', targetName: 'Claude Code', engine: 'claude', pinned: false, status: 'idle', updated: 100 }
  ];
  const groups = [
    { id: 'g1', name: 'Tasarım', collapsed: true },
    { id: 'g2', name: 'Boş Grup', collapsed: false }
  ];
  const groupMap = { [k1]: 'g1' };

  const normal = groupVisibleRows(rows, groups, groupMap, { searching: false });
  assert.equal(normal.grouped.length, 2);
  assert.deepEqual(normal.grouped[0].rows.map(r => r.id), ['nc-1']);
  assert.deepEqual(normal.ungrouped.map(r => r.id), ['nc-2']);

  const searched = groupVisibleRows([rows[0]], groups, groupMap, { searching: true });
  assert.equal(searched.grouped.length, 1);
  assert.equal(searched.grouped[0].group.id, 'g1');

  const s = { agents: [], teams: [], engines: {}, sessionGroups: groups, sessionGroupMap: groupMap };
  const html = sessionDirectory(s, { mode: 'normal', rows, current: k2, seen: {}, ui: { query: '', filter: 'all', editing: '', confirming: '', selectMode: false, selected: new Set() } });
  assert.match(html, /data-group-id="g1"/);
  assert.match(html, /data-group-drop=""/);
  assert.match(html, /draggable="true"/);
  assert.match(html, /data-action="sessionGroupCreate"/);
  assert.match(html, /data-action="sessionGroupMove"/);
  // Kapalı grup (g1) normal görünümde gövdesini gizler
  assert.doesNotMatch(html, /Buton tasarımı/);
  // Arama yapıldığında eşleşen kapalı grup otomatik açılır
  const htmlSearch = sessionDirectory(s, { mode: 'normal', rows, current: k2, seen: {}, ui: { query: 'Buton', filter: 'all', editing: '', confirming: '', selectMode: false, selected: new Set() } });
  assert.match(htmlSearch, /Buton tasarımı/);
});

test('resolveTaskChatTarget: aktif oturumda ilk görev mesajı çapasını bulur, silinen oturumu reddeder', async () => {
  const { resolveTaskChatTarget, NORMAL_TARGET } = await import(
    pathToFileURL(path.resolve(__dirname, '../ui/session-list.js')).href
  );

  const s = {
    agents: [{ id: 'a1', name: 'Geliştirici' }],
    teams: [{ id: 'tm1', name: 'Ekip', members: ['a1'] }],
    sessions: [{ id: 's1', target: 'tm1', name: 'Tasarım' }],
    tasks: [
      { id: 't-nc', normalChatId: 'nc-1', title: 'Önbellek', description: 'Önbelleği düzelt' },
      { id: 't-nc-gone', normalChatId: 'nc-deleted', title: 'Eski iş', description: 'Eski' },
      { id: 't-tm', target: 'tm1', session: 's1', title: 'Ekip işi', description: 'Ekip metni' },
      { id: 't-tm-gone', target: 'tm1', session: 's-deleted', title: 'Silinen ekip oturumu' },
      { id: 't-none', title: 'Atanmamış' }
    ],
    normalChats: [
      {
        id: 'nc-1',
        title: 'medium',
        messages: [
          { id: 'm0', role: 'user', text: 'Başka mesaj' },
          { id: 'm1', role: 'user', text: 'Önbelleği düzelt', kanbanTaskId: 't-nc' },
          { id: 'm2', role: 'assistant', text: 'Tamamlandı' }
        ]
      }
    ],
    messages: [
      { id: 'um1', who: 'user', target: 'tm1', session: 's1', task: 't-tm', text: 'Ekip metni' },
      { id: 'am1', who: 'a1', target: 'tm1', session: 's1', task: 't-tm', text: 'Bitti' }
    ]
  };

  const ncRes = resolveTaskChatTarget(s, s.tasks[0]);
  assert.equal(ncRes.exists, true);
  assert.equal(ncRes.target, NORMAL_TARGET);
  assert.equal(ncRes.sessionId, 'nc-1');
  assert.equal(ncRes.anchorId, 'turn-m1');

  const ncGone = resolveTaskChatTarget(s, s.tasks[1]);
  assert.equal(ncGone.exists, false);
  assert.equal(ncGone.deleted, true);
  assert.match(ncGone.reason, /Oturum silinmiştir/i);

  const tmRes = resolveTaskChatTarget(s, s.tasks[2]);
  assert.equal(tmRes.exists, true);
  assert.equal(tmRes.target, 'tm1');
  assert.equal(tmRes.sessionId, 's1');
  assert.equal(tmRes.anchorId, 'turn-um1');

  const tmGone = resolveTaskChatTarget(s, s.tasks[3]);
  assert.equal(tmGone.exists, false);
  assert.equal(tmGone.deleted, true);
  assert.match(tmGone.reason, /Oturum silinmiştir/i);

  const unassigned = resolveTaskChatTarget(s, s.tasks[4]);
  assert.equal(unassigned.exists, false);
  assert.equal(unassigned.deleted, false);
});

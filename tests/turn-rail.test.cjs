const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const loadRail = () => import(pathToFileURL(path.resolve(__dirname, '../ui/turn-rail.js')).href);
const loadNormal = () => import(pathToFileURL(path.resolve(__dirname, '../ui/normal-chat-view.js')).href);
const loadChat = () => import(pathToFileURL(path.resolve(__dirname, '../ui/chat-view.js')).href);

test('normalChatTurns ve agentChatTurns kullanıcı görevleri ile yanıt özetlerini eşler', async () => {
  const { normalChatTurns, agentChatTurns, turnRailHtml } = await loadRail();
  const now = Date.now();
  const nTurns = normalChatTurns([
    { id: 'u1', role: 'user', text: 'Birinci görevi uygula', time: now - 120000 },
    { id: 'a1', role: 'assistant', text: 'Birinci görev başarıyla tamamlandı.', time: now - 100000 },
    { id: 'u2', role: 'user', text: 'İkinci görevi düzelt', time: now - 40000 },
    { id: 'a2', role: 'assistant', text: 'İkinci görev de güncellendi.', time: now - 10000 }
  ]);
  assert.equal(nTurns.length, 2);
  assert.equal(nTurns[0].id, 'turn-u1');
  assert.match(nTurns[0].prompt, /Birinci görevi/);
  assert.match(nTurns[0].reply, /Birinci görev başarıyla/);

  const html = turnRailHtml(nTurns);
  assert.match(html, /id="turnRail"/);
  assert.match(html, /data-turn-jump="turn-u1"/);
  assert.match(html, /data-turn-jump="turn-u2"/);
  assert.match(html, /data-turn-total="2"/);
  assert.equal(turnRailHtml([nTurns[0]]), '', 'Tek turda nokta şeridi gizli olmalı');

  const aTurns = agentChatTurns([
    { id: 'm1', who: 'user', task: 't1', text: 'İlk görev', time: now - 60000 },
    { id: 'm2', who: 'ag1', task: 't1', text: 'İlk yanıt', time: now - 50000 },
    { id: 'm3', who: 'user', task: 't2', text: 'Sonraki görev', time: now - 20000 },
    { id: 'm4', who: 'ag1', task: 't2', text: 'Sonraki yanıt', time: now - 10000 }
  ], []);
  assert.equal(aTurns.length, 2);
  assert.equal(aTurns[1].id, 'turn-m3');
});

test('Normal CLI, Bireysel ve Ekip görünümlerinde nokta şeridi ve hedef çapalar üretilir', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { normalChatView } = await loadNormal();
  const { chatView } = await loadChat();
  const now = Date.now();
  const state = {
    project: 'C:\\proj',
    projects: [{ id: 'p1', name: 'Proj', folder: 'C:\\proj' }],
    engines: { gemini: { installed: true, models: [] }, claude: { installed: true, models: [] } },
    roles: [{ id: 'dev', name: 'Geliştirici' }],
    agents: [{ id: 'a1', name: 'Ömer', role: 'dev', engine: 'claude', enabled: true }],
    teams: [],
    sessions: [],
    tasks: [],
    reports: [],
    decisions: [],
    feed: [],
    busy: {},
    running: [],
    normalChatRunning: [],
    messages: [
      { id: 'cm1', target: 'a1', who: 'user', text: 'Birinci', time: now - 60000 },
      { id: 'cm2', target: 'a1', who: 'a1', text: 'Yanıt 1', time: now - 50000 },
      { id: 'cm3', target: 'a1', who: 'user', text: 'İkinci', time: now - 20000 },
      { id: 'cm4', target: 'a1', who: 'a1', text: 'Yanıt 2', time: now - 10000 }
    ],
    normalChats: [{
      id: 'nc1', title: 'Test', engine: 'gemini', model: '', effort: 'high', queue: [],
      messages: [
        { id: 'nm1', role: 'user', text: 'Görev A', time: now - 60000 },
        { id: 'nm2', role: 'assistant', text: 'Bitti A', time: now - 50000 },
        { id: 'nm3', role: 'user', text: 'Görev B', time: now - 20000 },
        { id: 'nm4', role: 'assistant', text: 'Bitti B', time: now - 10000 }
      ]
    }]
  };

  const cHtml = chatView(state, 'a1', '', state.messages, '', {}, '');
  assert.match(cHtml, /id="turnRail"/);
  assert.match(cHtml, /data-turn-anchor="turn-cm1"/);
  assert.match(cHtml, /data-turn-anchor="turn-cm3"/);

  const nHtml = normalChatView(state, state.normalChats[0], '', {}, '');
  assert.match(nHtml, /id="turnRail"/);
  assert.match(nHtml, /data-turn-anchor="turn-nm1"/);
  assert.match(nHtml, /data-turn-anchor="turn-nm3"/);

  // Yapay zeka raporlarına da gidilebilmeli: rapor işareti ile rapor kartı çapası eşleşir.
  assert.match(cHtml, /data-turn-kind="report" data-turn-jump="reply-cm2"/);
  assert.match(cHtml, /data-turn-anchor="reply-cm4"/);
  assert.match(nHtml, /data-turn-kind="report" data-turn-jump="reply-nm4"/);
  assert.match(nHtml, /data-turn-anchor="reply-nm2"/);
});

test('Yanıtı süren veya olmayan turda rapor işareti yerine boşluk konur', async () => {
  const { normalChatTurns, turnRailHtml } = await loadRail();
  const turns = normalChatTurns([
    { id: 'a', role: 'user', text: 'Bir' },
    { id: 'b', role: 'assistant', text: 'Tamam' },
    { id: 'c', role: 'user', text: 'İki' },
    { id: 'd', role: 'assistant', text: '', running: true }
  ]);
  assert.equal(turns[0].replyId, 'reply-b');
  assert.equal(turns[1].replyId, '');
  const html = turnRailHtml(turns);
  assert.equal((html.match(/is-report/g) || []).length, 1);
  assert.match(html, /turn-rail-spacer/);
});

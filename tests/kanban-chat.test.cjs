const test = require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { NormalChatManager } = require('../normal-chat.cjs');

async function loadKanbanDest() {
  return import(pathToFileURL(path.join(__dirname, '..', 'ui', 'kanban-dest.js')).href);
}

test('NormalChatManager: send preserves kanbanTaskId on reply and triggers onTurnStart / onTurnEnd', async () => {
  const state = { project: TMP_PROJECT, normalChats: [] };
  let startTaskId = '';
  let endTaskId = '';
  let endError = 'unset';
  const mgr = new NormalChatManager(
    () => state,
    () => {},
    async () => ({ text: 'Görev başarıyla tamamlandı.', usage: { input_tokens: 10, output_tokens: 20 } }),
    {
      onTurnStart: reply => { startTaskId = reply.kanbanTaskId || ''; },
      onTurnEnd: reply => { endTaskId = reply.kanbanTaskId || ''; endError = reply.error || ''; }
    }
  );
  const chat = mgr.create({ engine: 'claude', title: 'Ana sohbet' });
  const res = mgr.send({ id: chat.id, text: 'Kanban kartından gelen iş', kanbanTaskId: 'task-42' });
  await res.done;

  assert.equal(startTaskId, 'task-42');
  assert.equal(endTaskId, 'task-42');
  assert.equal(endError, '');
  assert.equal(chat.messages[0].kanbanTaskId, 'task-42');
  assert.equal(chat.messages[1].kanbanTaskId, 'task-42');
});

test('NormalChatManager: queued Kanban task keeps kanbanTaskId when drained', async () => {
  const state = { project: TMP_PROJECT, normalChats: [] };
  let releaseFirst;
  const startedIds = [];
  const endedIds = [];
  let call = 0;
  const mgr = new NormalChatManager(
    () => state,
    () => {},
    async () => {
      call += 1;
      if (call === 1) await new Promise(r => { releaseFirst = r; });
      return { text: 'ok ' + call };
    },
    {
      onTurnStart: reply => { startedIds.push(reply.kanbanTaskId || ''); },
      onTurnEnd: reply => { endedIds.push(reply.kanbanTaskId || ''); }
    }
  );
  const chat = mgr.create({ engine: 'claude', title: 'Yoğun sohbet' });
  const first = mgr.send({ id: chat.id, text: 'İlk iş' });
  const second = mgr.send({ id: chat.id, text: 'Sıradaki Kanban işi', kanbanTaskId: 'task-queued-7' });
  assert.equal(second.queued, true);
  assert.equal(chat.queue[0].kanbanTaskId, 'task-queued-7');

  releaseFirst();
  await first.done;
  await new Promise(r => setTimeout(r, 30));

  assert.deepEqual(startedIds, ['', 'task-queued-7']);
  assert.deepEqual(endedIds, ['', 'task-queued-7']);
});

test('kanban-dest: lists open Normal CLI, Team, and Individual sessions and builds send payloads', async () => {
  const { openChatDestinations, resolveTaskDestination, describeDestination, buildSendPayload, NORMAL_TARGET } = await loadKanbanDest();
  const s = {
    normalChats: [
      { id: 'nc-1', title: 'Yeni sohbet', engine: 'claude', model: 'claude-opus-4-6', updatedAt: 300, messages: [] }
    ],
    normalChatRunning: [],
    teams: [{ id: 'team-1', name: 'Core Ekip', members: ['ag-1'] }],
    agents: [
      { id: 'ag-1', name: 'Kerem', engine: 'claude', enabled: true },
      { id: 'ag-2', name: 'Ece', engine: 'codex', enabled: true }
    ],
    sessions: [
      { id: 'sess-t1', target: 'team-1', name: 'Sprint 4', pinned: false },
      { id: 'sess-a2', target: 'ag-2', name: 'UI İnceleme', pinned: false }
    ],
    tasks: [],
    messages: [],
    decisions: [],
    running: []
  };

  const list = openChatDestinations(s);
  assert.equal(list.length, 3);
  assert.equal(list[0].kind, 'normal');
  assert.equal(list[0].target, NORMAL_TARGET);
  assert.equal(list[0].sessionId, 'nc-1');

  const resolvedNormal = resolveTaskDestination(s, { normalChatId: 'nc-1' }, list);
  assert.equal(resolvedNormal.kind, 'normal');
  assert.equal(resolvedNormal.sessionId, 'nc-1');

  const resolvedNone = resolveTaskDestination(s, { target: '', normalChatId: '' }, list);
  assert.equal(resolvedNone, null);
  assert.equal(describeDestination(null).label, 'Gönderilecek yer seç');

  const newNormalPayload = buildSendPayload(
    { kind: 'normal', engine: 'codex', model: 'gpt-5-codex', isNew: true },
    { id: 't-1', title: 'Kart', description: 'Detay', plan: true }
  );
  assert.deepEqual(newNormalPayload, {
    id: 't-1',
    title: 'Kart',
    description: 'Detay',
    files: [],
    folders: [],
    markdownPath: '',
    plan: true,
    kind: 'normal',
    sessionId: '__new__',
    engine: 'codex',
    model: 'gpt-5-codex'
  });

  const newTeamPayload = buildSendPayload(
    { kind: 'team', target: 'team-1', isNew: true },
    { id: 't-2', title: 'Ekip işi', description: 'Yap' }
  );
  assert.equal(newTeamPayload.kind, 'team');
  assert.equal(newTeamPayload.targetId, 'team-1');
  assert.equal(newTeamPayload.sessionId, '__new__');
});

test('Konsey planı onaylı sürümden seçili oturuma aynı kartla gönderilir', async () => {
  const { create } = require('../actions/task-ops.cjs');
  const task = { id: 'task-1', title: 'Bir görev', description: 'Özgün görev', status: 'Yapılacak' };
  const session = { id: 'chat-1', title: 'Hedef sohbet' };
  const s = { tasks: [task], normalChats: [session], councils: [], boardAutopilot: { active: true } };
  const sent = [];
  const ops = create({
    office: { s, runs: new Map(), event() {} },
    council: {
      create(input) {
        const c = { ...input, id: 'council-' + s.councils.length, phase: 'draft' };
        s.councils.push(c);
        return c;
      },
      find: id => s.councils.find(c => c.id === id),
      setTopic() {},
      isMainRunning: () => false,
      start(id) {
        const c = this.find(id);
        Object.assign(c, { phase: 'done', finalVersion: 1, finalPlan: 'Testleri ekle.', consensus: true });
        return { promise: Promise.resolve() };
      }
    },
    normalChat: { list: () => s.normalChats, isRunning: () => false, send: p => sent.push(p) },
    preferences: {}, attachDir: () => '', root: () => '', str: (v, n) => String(v ?? '').slice(0, n),
    required: v => v, save() {}, changed() {},
    upsert: (items, item) => { items[items.findIndex(t => t.id === item.id)] = item; }
  });
  const destination = { kind: 'normal', sessionId: session.id };
  const config = { id: task.id, engines: ['claude', 'codex'], destination };
  const draft = await ops.kanbanSendToCouncil(config, s);
  await assert.rejects(ops.kanbanApplyCouncilPlan({ id: draft.councilId, destination }, s), /hazır değil/);
  const held = await ops.kanbanSendToCouncil({ ...config, start: true, destination: { ...destination, deliver: 'paste' } }, s);
  assert.equal(task.status, 'Beklemede');
  assert.equal(sent.length, 0);
  const prepared = await ops.kanbanApplyCouncilPlan({ id: held.councilId, destination: { ...destination, deliver: 'paste' } }, s);
  assert.equal(prepared.draft.councilId, held.councilId);
  assert.equal(sent.length, 0);
  const out = await ops.kanbanApplyCouncilPlan({ id: held.councilId, destination }, s);
  assert.equal(out.taskId, task.id);
  assert.equal(sent[0].kanbanTaskId, task.id);
  assert.equal(sent[0].id, session.id);
  assert.match(sent[0].text, /Testleri ekle/);
  assert.equal(s.tasks.length, 1);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isSafeToKillPid } = require('../engine.cjs');
const { readCodexRolloutHeartbeat } = require('../heartbeat.cjs');
const memory = require('../memory.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office } = require('../office.cjs');

test('Step 15 (E9): isSafeToKillPid kendi sürecini, üst süreci ve sistem PID değerlerini korur', () => {
  assert.equal(isSafeToKillPid(0), false);
  assert.equal(isSafeToKillPid(4), false);
  assert.equal(isSafeToKillPid(process.pid), false);
  assert.equal(isSafeToKillPid(process.ppid), false);
  assert.equal(isSafeToKillPid(999999, { selfPid: 1000, parentPid: 500 }), true);
});

test('Step 9 (E5): readCodexRolloutHeartbeat oturum kimliğine ait rollout dosyasını okur', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-codex-hb-'));
  const sessDir = path.join(tmpHome, '.codex', 'sessions', '2026', '11', '26');
  fs.mkdirSync(sessDir, { recursive: true });
  const sid = 'thread-abc-1234567890123';
  const file = path.join(sessDir, `rollout-2026-11-26-${sid}.jsonl`);
  fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { session_id: sid } }) + '\n');
  const hb = readCodexRolloutHeartbeat(sid, tmpHome);
  assert.ok(hb);
  assert.equal(hb.file, file);
  assert.ok(hb.lastEventAt > 0);
});

test('Step 28 (B8): ajana özel hafıza notu yalnızca ilgili ajana gider ve bayat dosya yolları tespit edilir', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-b8-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'exists.js'), '// ok');
  memory.action(root, 'init', {});
  memory.action(root, 'add', { title: 'QA kuralı', body: 'Test için `src/exists.js` ve `src/deleted.js` dosyalarına bak.', agentId: 'qa-1' });
  const forOther = memory.inject(root, 'test dosyası', { agentId: 'dev-1' });
  assert.equal(forOther.ids.length, 0);
  const forQa = memory.inject(root, 'test dosyası', { agentId: 'qa-1' });
  assert.equal(forQa.ids.length, 1);
  const stale = memory.detectStalePaths(root);
  assert.equal(stale.length, 1);
  assert.deepEqual(stale[0].stalePaths, ['src/deleted.js']);
});

test('Step 9+10: normal sohbet çalışırken heartbeat ve hata sınıflandırmasını doldurur', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-hb-nc-'));
  const state = { project: root, normalChats: [], agents: [], teams: [], tasks: [] };
  const mgr = new NormalChatManager(() => state, () => {}, async (_spec, _prompt, _cwd, _sig, onAct) => {
    onAct('Read · index.js');
    throw new Error('Zaman aşımı: motor yanıt vermedi');
  }, {});
  const chat = mgr.create({ engine: 'claude' });
  const r = mgr.send({ id: chat.id, text: 'kontrol et' });
  await r.done;
  const reply = chat.messages.find(m => m.role === 'assistant');
  assert.ok(reply.lastEventAt > 0);
  assert.equal(reply.heartbeat?.state, 'calisiyor');
  assert.equal(reply.failure?.class, 'timeout');
});

test('Step 14 (E7): plan onayında "solo" seçilince lider işi ekibe dağıtmadan tek başına yürütür', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-solo-plan-'));
  const s = {
    project: root,
    agents: [
      { id: 'lead', name: 'Lider', role: 'r-lead', engine: 'claude', enabled: true, access: 'write', handoffs: ['dev'] },
      { id: 'dev', name: 'Dev', role: 'r-dev', engine: 'claude', enabled: true, access: 'write', handoffs: ['lead'] }
    ],
    roles: [
      { id: 'r-lead', name: 'Lider', functionName: 'Liderlik', kind: 'lead', prompt: 'Lider' },
      { id: 'r-dev', name: 'Geliştirici', functionName: 'Kodlama', kind: 'dev', prompt: 'Dev' }
    ],
    teams: [{ id: 't1', name: 'Ekip', lead: 'lead', members: ['lead', 'dev'], limits: { maxSteps: 10 } }],
    tasks: [], messages: [], feed: [], reports: [], decisions: [], sessions: [], nativeSessions: {}, usage: {}, live: {}
  };
  let calls = 0;
  const office = new Office(s, () => {}, async (agent, _prompt, _cwd, _sig, _onAct) => {
    calls++;
    if (calls === 1) return { text: JSON.stringify({ plan: 'Plan', jobs: [{ id: 'j1', agent: 'dev', task: 'yap', after: [] }] }) };
    return { text: 'Lider tek başına bitirdi.' };
  });
  const task = { id: 'task-1', title: 'Test', description: 'Test işi', target: 't1', session: '', plan: true, status: 'Yapılacak', created: Date.now(), error: '' };
  s.tasks.push(task);
  const runP = office.start(task, 't1');
  await new Promise(r => setTimeout(r, 30));
  const pending = s.decisions.find(d => d.kind === 'plan' && d.status === 'Onay bekliyor');
  assert.ok(pending, 'plan onayı açılmalı');
  office.planReview(pending.id, 'solo', undefined, 'Hızlıca kendin yap');
  await runP;
  assert.equal(task.status, 'Bitti');
  assert.equal(calls, 2, 'dev hiç çağrılmadan lider doğrudan bitirmeli');
  assert.equal(pending.status, 'Lider tek başına yürüttü');
});

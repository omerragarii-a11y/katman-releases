const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const memory = require('../memory.cjs');
const memoryOps = require('../actions/memory-ops.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');

test('formatProjectInstructions formats active rules and skips disabled ones', () => {
  const out = memory.formatProjectInstructions([
    { id: '1', title: 'Test kuralı', text: 'Testleri çalıştırmadan bitirme', enabled: true },
    { id: '2', title: 'Kapalı', text: 'Bunu ekleme', enabled: false },
    { id: '3', title: '', text: 'Yalnızca Türkçe yanıt ver', enabled: true }
  ]);
  assert.match(out, /Project instructions from the user/);
  assert.match(out, /\*\*Test kuralı\*\*: Testleri çalıştırmadan bitirme/);
  assert.match(out, /- Yalnızca Türkçe yanıt ver/);
  assert.doesNotMatch(out, /Bunu ekleme/);
  assert.equal(memory.formatProjectInstructions([]), '');
});

test('projectInstruction op: list sessions, promote to global, toggle, edit, delete without duplicates', async () => {
  let saved = 0, changed = 0;
  const K = {
    str: (v, max) => String(v || '').slice(0, max),
    required: (v, max) => { const s = String(v || '').trim().slice(0, max); if (!s) throw Error('Boş'); return s; },
    save: () => { saved++; },
    changed: () => { changed++; },
    root: () => os.tmpdir()
  };
  const ops = memoryOps.create(K);
  const s = {
    normalChats: [{ id: 'nc1', title: 'Refactor', instruction: 'Kısa yaz ve diff göster', updatedAt: 200 }],
    sessions: [{ id: 's1', target: 'a1', name: 'Analiz', instruction: 'Hata kodlarını listele' }],
    agents: [{ id: 'a1', name: 'Mimar' }],
    teams: [],
    projectInstructions: []
  };

  // List detects both session instructions
  const l1 = await ops.projectInstruction({ op: 'list' }, s);
  assert.equal(l1.items.length, 0);
  assert.equal(l1.sessionInstructions.length, 2);
  assert.equal(l1.sessionInstructions[0].alreadyGlobal, false);

  // Promote session instruction to project-wide global
  const p1 = await ops.projectInstruction({ op: 'promote', title: 'Refactor', text: 'Kısa yaz ve diff göster', fromSession: 'Refactor' }, s);
  assert.equal(p1.promoted, true);
  assert.equal(p1.items.length, 1);
  assert.equal(p1.sessionInstructions.find(x => x.id === 'nc1').alreadyGlobal, true);

  // Promoting same text again deduplicates
  const pDup = await ops.projectInstruction({ op: 'promote', text: 'Kısa yaz ve diff göster' }, s);
  assert.equal(pDup.duplicate, true);
  assert.equal(pDup.items.length, 1);

  // Toggle off & edit & delete
  const id = p1.item.id;
  const t1 = await ops.projectInstruction({ op: 'toggle', id, enabled: false }, s);
  assert.equal(t1.item.enabled, false);
  const e1 = await ops.projectInstruction({ op: 'edit', id, title: 'Özet stili', text: 'Her zaman kısa yaz' }, s);
  assert.equal(e1.item.title, 'Özet stili');
  assert.equal(e1.item.text, 'Her zaman kısa yaz');
  const d1 = await ops.projectInstruction({ op: 'delete', id }, s);
  assert.equal(d1.items.length, 0);
  assert.ok(saved >= 4 && changed >= 4);
});

test('projectInstructions are automatically injected into Normal CLI and Agent prompts', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-proj-inst-'));
  try {
    // 1. Normal CLI
    const state = {
      project: root,
      normalChats: [],
      projectInstructions: [
        { id: 'pi1', title: 'Genel Kural', text: 'Her değişiklikten sonra birim testi çalıştır', enabled: true },
        { id: 'pi2', title: 'Pasif', text: 'Pasif kural görünmemeli', enabled: false }
      ]
    };
    const ncPrompts = [];
    const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
      ncPrompts.push(prompt);
      return { text: 'Tamam.' };
    }, { getEngineData: () => ({ claude: { installed: true, models: [{ id: 'sonnet', name: 'Sonnet', efforts: [] }] } }) });
    const chat = mgr.create({ engine: 'claude' }, { engine: 'claude' });
    const turn = mgr.send({ id: chat.id, text: 'Selam' });
    await turn.done;
    assert.match(ncPrompts[0], /Project instructions from the user/);
    assert.match(ncPrompts[0], /Her değişiklikten sonra birim testi çalıştır/);
    assert.doesNotMatch(ncPrompts[0], /Pasif kural görünmemeli/);

    // 2. Individual Agent (Office)
    const s = fresh(root);
    s.projectInstructions = [{ id: 'pi-ag', title: 'Dil', text: 'Kod yorumları kısa Türkçe olsun', enabled: true }];
    const solo = s.agents.find(a => !s.teams.some(t => t.members.includes(a.id))) || s.agents[0];
    const agPrompts = [];
    const office = new Office(s, () => {}, async (agent, prompt) => {
      agPrompts.push(prompt);
      return { text: 'Tamamlandı.' };
    });
    const task = { id: 'tk-pi', title: 'Kontrol', description: 'Kodu kontrol et', files: [], session: '' };
    s.tasks.push(task);
    await office.start(task, solo.id);
    assert.match(agPrompts[0], /Project instructions from the user/);
    assert.match(agPrompts[0], /Kod yorumları kısa Türkçe olsun/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

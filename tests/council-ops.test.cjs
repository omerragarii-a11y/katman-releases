'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveExportablePlan, planCouncilBoardExport, planCouncilMemoryExport } = require('../actions/chat-ops.cjs');

test('resolveExportablePlan: lider v1 taslağı (onaysız draftPlan) aktarılamaz', () => {
  const draftOnly = {
    id: 'c1',
    title: 'Lider taslak',
    draftPlan: '# Plan v1 taslak',
    draftVersion: 1,
    finalPlan: '',
    finalVersion: 0
  };
  assert.throws(() => resolveExportablePlan(draftOnly), /taslak.*aktarılamaz/i);
  assert.throws(() => resolveExportablePlan({ id: 'c2', finalPlan: '', draftPlan: '' }), /onay aşamasından geçmiş/i);

  const approved = {
    id: 'c3',
    finalPlan: '# Onaylı Plan v2',
    finalVersion: 2,
    voteSummary: { outcome: 'full', summaryText: 'Tam uzlaşma · 2/2 onay' }
  };
  const exp = resolveExportablePlan(approved);
  assert.equal(exp.version, 2);
  assert.equal(exp.text, '# Onaylı Plan v2');
});

test('planCouncilBoardExport: yeni kart açar, aynı sürümde noop döner, yeni sürümde güncelleme seçeneği sunar', () => {
  const c = {
    id: 'c1',
    title: 'Plan',
    finalPlan: '# Plan v1',
    finalVersion: 1,
    boardTaskId: '',
    boardPlanVersion: 0,
    voteSummary: { outcome: 'partial', summaryText: 'Eksik onay · 1/2 onay · 1 motor hata verdi' }
  };
  // Partial sonuçta panoya aktarım serbest olmalı
  const first = planCouncilBoardExport(c, []);
  assert.equal(first.action, 'create');
  assert.equal(first.version, 1);

  // Kart oluşturulduktan sonra aynı sürümde noop
  c.boardTaskId = 'task-1';
  c.boardPlanVersion = 1;
  const tasks = [{ id: 'task-1', description: '# Plan v1' }];
  const same = planCouncilBoardExport(c, tasks);
  assert.equal(same.action, 'noop');

  // Yeni sürüm (v2) gelince kartı kendiliğinden ezmez, güncelleme seçeneği döner
  c.finalPlan = '# Plan v2 (güncel)';
  c.finalVersion = 2;
  const stale = planCouncilBoardExport(c, tasks);
  assert.equal(stale.action, 'stale');
  assert.equal(stale.stale, true);
  assert.equal(stale.boardPlanVersion, 1);
  assert.equal(stale.finalVersion, 2);

  // Kullanıcı onaylayınca update döner
  const upd = planCouncilBoardExport(c, tasks, { updateExisting: true });
  assert.equal(upd.action, 'update');
  assert.equal(upd.version, 2);
  assert.equal(upd.text, '# Plan v2 (güncel)');
});

test('planCouncilMemoryExport: partial veya itirazlı sonuçta hafızaya kayıt için onay ister, full sonuçta doğrudan kaydeder', () => {
  const partialCouncil = {
    id: 'c1',
    finalPlan: '# Plan v1',
    finalVersion: 1,
    voteSummary: { outcome: 'partial', summaryText: 'Eksik onay · 1/2 onay · 1 karar belirtmedi' }
  };
  const ask = planCouncilMemoryExport(partialCouncil);
  assert.equal(ask.action, 'confirm');
  assert.equal(ask.needsConfirm, true);
  assert.match(ask.message, /Eksik onay/);

  const confirmed = planCouncilMemoryExport(partialCouncil, { confirmPartial: true });
  assert.equal(confirmed.action, 'save');
  assert.equal(confirmed.version, 1);

  const fullCouncil = {
    id: 'c2',
    finalPlan: '# Plan v2',
    finalVersion: 2,
    voteSummary: { outcome: 'full', summaryText: 'Tam uzlaşma · 2/2 onay' }
  };
  const direct = planCouncilMemoryExport(fullCouncil);
  assert.equal(direct.action, 'save');
  assert.equal(direct.version, 2);
});

test('Council attachment edits replace or remove the selected saved file', async () => {
  const path = require('node:path');
  const { create } = require('../actions/chat-ops.cjs');
  const folder = path.resolve('attachments');
  const original = { path: path.join(folder, 'first.png'), name: 'first.png' };
  const replacement = { path: path.join(folder, 'annotated.png'), name: 'annotated.png', size: 4 };
  const council = { id: 'council-1', files: [original] };
  let running = true;
  const ops = create({
    council: { find: () => council, isMainRunning: () => running },
    required: value => value, str: (value, length) => String(value).slice(0, length),
    attachDir: () => folder, save() {}, changed() {}, snapshot: () => council
  });
  await assert.rejects(ops.councilEditAttachment({ id: council.id, path: original.path }));
  running = false;
  await ops.councilEditAttachment({ id: council.id, path: original.path, replacement });
  assert.deepEqual(council.files, [replacement]);
  await ops.councilEditAttachment({ id: council.id, path: replacement.path });
  assert.deepEqual(council.files, []);
});

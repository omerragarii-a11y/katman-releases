'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const chatOpsMod = require('../actions/chat-ops.cjs');
const { CuaPermissionGate } = require('../skill-ops.cjs');
const { RoutineManager } = require('../routines.cjs');
const memory = require('../memory.cjs');

test('Araçlar sayfası 5 gelişmiş yönetim sekmesini (Hesaplar, Rutinler, Beceri Senkronu, Ekip Optimizasyon, CUA Kapısı) üretir', async () => {
  const toolsUrl = pathToFileURL(path.resolve(__dirname, '../ui/tools.js')).href;
  const advUrl = pathToFileURL(path.resolve(__dirname, '../ui/advanced-settings-tabs.js')).href;
  const { toolTabs } = await import(toolsUrl);
  const { renderAdvancedTab, advancedHeadButton } = await import(advUrl);

  const tabsHtml = toolTabs();
  for (const key of ['accounts', 'routines', 'skills', 'teamopt', 'cua']) {
    assert.ok(tabsHtml.includes(`data-tools-tab="${key}"`), `sekme bulunmalı: ${key}`);
    assert.ok(advancedHeadButton(key).includes('data-adv='), `başlık düğmesi bulunmalı: ${key}`);
  }

  const fakeState = {
    project: 'C:/proje',
    accountProfiles: {
      enabled: true,
      termsAccepted: true,
      termsNotice: 'Şartlar bildirimi',
      profiles: [{ id: 'p1', name: 'İş Claude', engine: 'claude', configDir: 'C:\\claude-work', enabled: true, priority: 1 }]
    },
    routines: [{ id: 'r1', title: 'Sabah kontrol', prompt: 'Testleri koş', mode: 'individual', target: 'a1', trigger: 'interval', intervalMin: 60, requireApproval: true, enabled: true, pendingApproval: true }],
    agents: [{ id: 'a1', name: 'Efe', engine: 'claude', role: 'dev' }],
    teams: [{ id: 't1', name: 'Çekirdek Ekip', members: ['a1'], lead: 'a1', limits: { maxParallel: 3 } }],
    teamUndoSnapshots: { t1: { proposalTitle: 'Paralellik ayarı', at: Date.now() } },
    cuaState: {
      approvedDomains: { global: ['localhost'] },
      auditLog: [{ decision: 'blocked_sensitive', domain: 'banka.test', url: 'https://banka.test/odeme', time: Date.now() }]
    }
  };

  const accHtml = renderAdvancedTab('accounts', fakeState, {});
  assert.match(accHtml, /İş Claude/);
  assert.match(accHtml, /CLAUDE_CONFIG_DIR/);

  const rtHtml = renderAdvancedTab('routines', fakeState, {});
  assert.match(rtHtml, /Sabah kontrol/);
  assert.match(rtHtml, /Onayla ve çalıştır/);

  const skHtml = renderAdvancedTab('skills', fakeState, {});
  assert.match(skHtml, /Beceri Senkron Editörü/);
  assert.match(skHtml, /Sürümle ve senkronla/);

  const toHtml = renderAdvancedTab('teamopt', fakeState, {});
  assert.match(toHtml, /Çekirdek Ekip/);
  assert.match(toHtml, /Son değişikliği geri al/);

  const cuaHtml = renderAdvancedTab('cua', fakeState, {});
  assert.match(cuaHtml, /localhost/);
  assert.match(cuaHtml, /Hassas engel/);
});

test('5 yönetim sekmesinin yeni IPC işlem kapıları (accountProfilesSave, routineToggle/Delete, skillVersions/Rollback, teamOptimizationApply/Undo, cuaRevokeSession) uçtan uca çalışır', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-adv-ops-'));
  try {
    memory.action(dir, 'init', {});
    const cuaGate = new CuaPermissionGate();
    const s = {
      project: dir,
      routines: [],
      agents: [{ id: 'lead', name: 'Lider', engine: 'claude', role: 'r-lead' }],
      roles: [{ id: 'r-lead', name: 'Lider', kind: 'lead' }],
      teams: [{ id: 't1', name: 'Ekip', lead: 'lead', members: ['lead'], limits: { maxParallel: 4, recoveries: 1 } }],
      tasks: [
        { id: 'tk1', target: 't1', status: 'Beklemede', error: 'Hata 1', metrics: [] },
        { id: 'tk2', target: 't1', status: 'Beklemede', error: 'Hata 2', metrics: [] }
      ]
    };
    const preferences = {};
    const routineManager = new RoutineManager({ getRoutines: () => s.routines });
    const K = {
      root: () => dir,
      preferences,
      cuaGate,
      routineManager,
      required: (v, max = 200) => { const t = String(v || '').trim().slice(0, max); if (!t) throw Error('Zorunlu alan'); return t; },
      str: (v, max = 200) => String(v || '').trim().slice(0, max),
      save: () => {},
      savePreferences: () => {},
      changed: () => {},
      snapshot: () => ({ ...s, preferences })
    };
    const ops = chatOpsMod.create(K);

    // 1. N6: Şartlar onaylanmadan etkinleştirme reddedilir; onaylanınca profil kaydedilir
    await assert.rejects(() => ops.accountProfilesSave({ enabled: true, termsAccepted: false, profiles: [] }, s));
    const profDir = path.join(dir, 'claude-prof');
    fs.mkdirSync(profDir);
    await ops.accountProfilesSave({
      enabled: true,
      termsAccepted: true,
      profiles: [{ id: 'p1', name: 'Profil 1', engine: 'claude', configDir: profDir, priority: 1 }]
    }, s);
    assert.equal(preferences.accountProfiles.enabled, true);
    assert.equal(preferences.accountProfiles.profiles.length, 1);

    // 2. B6: Rutin ekle -> duraklat -> sil
    const rt = await ops.routineSave({ title: 'Kontrol', prompt: 'Testleri koş', mode: 'normal' }, s);
    assert.equal(s.routines.length, 1);
    await ops.routineToggle({ id: rt.id }, s);
    assert.equal(s.routines[0].enabled, false);
    await ops.routineDelete({ id: rt.id }, s);
    assert.equal(s.routines.length, 0);

    // 3. B10: Beceri senkronla -> sürümleri listele -> geri al
    const v1 = await ops.skillSync({ name: 'test-kurali', content: '# V1 kuralı', engines: ['claude'] }, s);
    await new Promise(r => setTimeout(r, 15));
    await ops.skillSync({ name: 'test-kurali', content: '# V2 kuralı', engines: ['claude'] }, s);
    const listed = await ops.skillVersions({ name: 'test-kurali' }, s);
    assert.equal(listed.versions.length, 2);
    const rolled = await ops.skillRollback({ name: 'test-kurali', versionId: v1.version.versionId, engines: ['claude'] }, s);
    assert.equal(rolled.restored.content, '# V1 kuralı');

    // 4. E11: Otonomi değiştir + öneri uygula + geri al
    await ops.teamAutonomySet({ teamId: 't1', autonomyMode: 'onayli' }, s);
    assert.equal(s.teams[0].autonomyMode, 'onayli');
    await ops.teamOptimizationApply({ teamId: 't1', proposalId: 'prop-serial-guard' }, s);
    assert.equal(s.teams[0].limits.maxParallel, 2);
    assert.ok(s.teamUndoSnapshots.t1);
    await ops.teamOptimizationUndo({ teamId: 't1' }, s);
    assert.equal(s.teams[0].limits.maxParallel, 4);
    assert.equal(s.teamUndoSnapshots.t1, undefined);

    // 5. B11: CUA alan adı onayla -> test et -> izni kaldır
    await ops.cuaApproveDomain({ sessionKey: 'global', domain: 'localhost' }, s);
    const allowed = await ops.cuaEvaluate({ sessionKey: 'global', url: 'http://localhost:3000/app' }, s);
    assert.equal(allowed.allowed, true);
    await ops.cuaRevokeSession({ sessionKey: 'global' }, s);
    const blockedAgain = await ops.cuaEvaluate({ sessionKey: 'global', url: 'http://localhost:3000/app' }, s);
    assert.equal(blockedAgain.allowed, false);
    assert.equal(blockedAgain.needsApproval, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

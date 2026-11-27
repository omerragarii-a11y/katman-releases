const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { openStore } = require('../office-store.cjs');
const taskOps = require('../actions/task-ops.cjs');

test('transferTaskToProjectStore writes card to target project store and preserves existing tasks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-proj-xfer-'));
  const targetFolder = path.join(tmpDir, 'katman-repo');
  fs.mkdirSync(targetFolder, { recursive: true });
  try {
    // Önce hedef projede 1 mevcut kart oluştur
    const first = taskOps.transferTaskToProjectStore({
      storeDir: tmpDir,
      targetFolder,
      taskData: { title: 'İlk görev', description: 'Mevcut kart', status: 'Yapılacak' }
    });
    assert.equal(first.status, 'Yapılacak');

    // İkinci kartı farklı sütuna ve kaynak proje bilgisiyle gönder
    const second = taskOps.transferTaskToProjectStore({
      storeDir: tmpDir,
      targetFolder,
      taskData: {
        title: 'Katman arayüz hatası',
        description: 'Başka projede çalışırken bulunan hata',
        status: 'Yapılıyor',
        fromProject: 'Müşteri Uygulaması'
      }
    });
    assert.equal(second.status, 'Yapılıyor');
    assert.equal(second.fromProject, 'Müşteri Uygulaması');

    const store = openStore(tmpDir, targetFolder);
    try {
      const loaded = store.load();
      assert.equal(loaded.tasks.length, 2);
      assert.equal(loaded.tasks[0].title, 'İlk görev');
      assert.equal(loaded.tasks[1].title, 'Katman arayüz hatası');
      assert.equal(loaded.tasks[1].status, 'Yapılıyor');
      assert.equal(loaded.tasks[1].fromProject, 'Müşteri Uygulaması');
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sendTaskToProject op copies or moves card to another registered project and rejects same project', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-proj-op-'));
  const srcFolder = path.join(tmpDir, 'proj-a');
  const dstFolder = path.join(tmpDir, 'proj-b');
  const attachDir = path.join(tmpDir, 'attachments');
  fs.mkdirSync(srcFolder, { recursive: true });
  fs.mkdirSync(dstFolder, { recursive: true });
  fs.mkdirSync(attachDir, { recursive: true });

  const state = {
    project: srcFolder,
    tasks: [{ id: 'src-card-1', title: 'Kaynak kart', description: 'Detay', status: 'Yapılacak' }],
    normalChats: [],
    roomMessages: []
  };
  let saved = 0, changed = 0;
  const K = {
    base: tmpDir,
    root: () => srcFolder,
    attachDir: () => attachDir,
    statuses: ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'],
    preferences: {
      projects: [
        { id: 'p-a', name: 'Proje A', folder: srcFolder },
        { id: 'p-b', name: 'Katman Ofis', folder: dstFolder }
      ]
    },
    office: { runs: new Map() },
    normalChat: { runs: new Map() },
    str: (v, n = 20000) => typeof v === 'string' ? v.trim().slice(0, n) : '',
    clearQuota: () => {},
    save: () => { saved++; },
    changed: () => { changed++; },
    snapshot: () => state
  };

  try {
    const ops = taskOps.create(K);

    // Aynı projeye gönderim reddedilmeli
    await assert.rejects(
      () => ops.sendTaskToProject({ projectId: 'p-a', description: 'Test' }, state, 'sendTaskToProject'),
      /zaten bu projede/
    );

    // Kopyalama (varsayılan Yapılacak sütunu)
    const copyRes = await ops.sendTaskToProject({
      id: 'src-card-1',
      projectId: 'p-b',
      description: 'Katman’da bulunan bug\nDetaylı not',
      removeFromCurrent: false
    }, state, 'sendTaskToProject');
    assert.equal(copyRes.ok, true);
    assert.equal(copyRes.status, 'Yapılacak');
    assert.equal(copyRes.moved, false);
    assert.equal(state.tasks.length, 1, 'kopyalamada kaynak kart kalmalı');

    // Taşıma (Bitti sütununa)
    const moveRes = await ops.sendTaskToProject({
      id: 'src-card-1',
      projectId: 'p-b',
      description: 'Taşınan kart',
      status: 'Bitti',
      removeFromCurrent: true
    }, state, 'sendTaskToProject');
    assert.equal(moveRes.ok, true);
    assert.equal(moveRes.status, 'Bitti');
    assert.equal(moveRes.moved, true);
    assert.equal(state.tasks.length, 0, 'taşımada kaynak kart silinmeli');
    assert.equal(saved, 1);
    assert.equal(changed, 1);

    const dstStore = openStore(tmpDir, dstFolder);
    try {
      const dstState = dstStore.load();
      assert.equal(dstState.tasks.length, 2);
      assert.equal(dstState.tasks[0].status, 'Yapılacak');
      assert.equal(dstState.tasks[1].status, 'Bitti');
    } finally {
      dstStore.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sendTasksToProject bulk transfers selected cards while preserving order and optionally moves them', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-bulk-xfer-'));
  const srcFolder = path.join(tmpDir, 'proj-a');
  const dstFolder = path.join(tmpDir, 'proj-b');
  fs.mkdirSync(srcFolder, { recursive: true });
  fs.mkdirSync(dstFolder, { recursive: true });
  try {
    const state = {
      project: srcFolder,
      tasks: [
        { id: 'c1', title: 'Kart 1', description: 'Birinci', status: 'Bitti', files: [] },
        { id: 'c2', title: 'Kart 2', description: 'İkinci', status: 'Yapılacak', files: [] },
        { id: 'c3', title: 'Kart 3', description: 'Üçüncü', status: 'Beklemede', files: [] }
      ],
      normalChats: [],
      roomMessages: []
    };
    const ops = taskOps.create({
      base: tmpDir,
      root: () => srcFolder,
      attachDir: () => path.join(tmpDir, 'att'),
      preferences: { projects: [{ id: 'pa', name: 'Proje A', folder: srcFolder }, { id: 'pb', name: 'Proje B', folder: dstFolder }] },
      statuses: ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'],
      office: { runs: new Map() },
      normalChat: { runs: new Map() },
      str: (v, max) => String(v || '').slice(0, max),
      clearQuota: () => {},
      save: () => {},
      changed: () => {},
      snapshot: () => state
    });

    const res = await ops.sendTasksToProject({
      ids: ['c1', 'c2'],
      projectId: 'pb',
      status: 'Yapılacak',
      removeFromCurrent: true
    }, state);
    assert.equal(res.ok, true);
    assert.equal(res.count, 2);
    assert.equal(res.movedCount, 2);
    assert.deepEqual(state.tasks.map(t => t.id), ['c3']);

    const dstStore = openStore(tmpDir, dstFolder);
    try {
      const dst = dstStore.load();
      assert.equal(dst.tasks.length, 2);
      assert.deepEqual(dst.tasks.map(t => t.title), ['Kart 1', 'Kart 2']);
      assert.ok(dst.tasks.every(t => t.status === 'Yapılacak' && t.fromProject === 'Proje A'));
    } finally {
      dstStore.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

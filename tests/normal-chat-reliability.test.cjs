const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { NormalChatManager, normalizeNormalChats, compactHistory } = require('../normal-chat.cjs');
const { WorkspaceGuard } = require('../workspace-guard.cjs');
const memory = require('../memory.cjs');

test('Görev 1: Plan turu durdurma/kota/yeniden açılış sonrası salt okunur sürer, eksik ek bildirilir', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-g1-'));
  try {
    const f1 = path.join(root, 'mevcut.txt');
    const f2 = path.join(root, 'silinecek.txt');
    fs.writeFileSync(f1, 'a');
    fs.writeFileSync(f2, 'b');

    const specs = [];
    const prompts = [];
    let attempt = 0;
    const state = { project: root, normalChats: [] };
    const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt, cwd, signal, onAct, files) => {
      attempt++;
      specs.push({ ...spec, filesCount: files.length, cwd });
      prompts.push(prompt);
      if (attempt === 1) throw Error('rate limit exceeded, try again');
      return { text: 'Plan tamamlandı', sessionId: 'sess-plan-1' };
    }, { quotaPollMs: 600000 });

    const chat = mgr.create({ engine: 'claude', cliMode: 'write' });
    const t1 = mgr.send({
      id: chat.id,
      text: 'Sadece plan çıkar',
      plan: true,
      files: [{ path: f1, name: 'mevcut.txt', size: 1 }, { path: f2, name: 'silinecek.txt', size: 1 }],
      folders: ['src']
    });
    await t1.done;

    // Eklerden biri silinsin ve yeniden açılış (normalizeNormalChats) simüle edilsin
    fs.unlinkSync(f2);
    mgr.cancelQuota(chat.id);
    const t2 = mgr.resume(chat.id);
    await t2.done;

    assert.equal(specs[0].access, 'read');
    assert.equal(specs[0].write, false);
    assert.equal(specs[1].access, 'read', 'Plan turu devamda da salt okunur kalmalı');
    assert.equal(specs[1].write, false);
    assert.equal(specs[1].filesCount, 1, 'Yalnız diskte kalan ek geçirilmeli');
    assert.deepEqual(chat.messages.at(-1).missingFiles, ['silinecek.txt']);
    assert.match(prompts[1], /Sadece plan çıkar/);
    assert.match(prompts[1], /silinecek\.txt/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Görev 1: Daha önce dosya yazmış turda bağlam dolarsa sessizce yeniden başlatılmaz, onay istenir', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-g1-side-'));
  try {
    let calls = 0;
    const state = { project: root, normalChats: [] };
    const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt, cwd, sig, onAct) => {
      calls++;
      onAct('Edit · ' + path.join(cwd, 'app.js') + ' (+2 -0)');
      throw Error('prompt is too long: context length exceeded');
    });
    const chat = mgr.create({ engine: 'claude', cliMode: 'write' });
    chat.nativeSessionId = 'old-sess';
    const t = mgr.send({ id: chat.id, text: 'app.js düzenle' });
    await t.done;

    assert.equal(calls, 1, 'Dosya yazmış tur otomatik olarak ikinci kez başlamamalı');
    assert.equal(t.reply.needsResumeConfirm, true);
    assert.equal(chat.nativeSessionId, '');
    assert.equal(chat.compaction, undefined, 'Yeni oturuma geçiş sıkıştırma tamamlandı sayılmamalı');
    assert.equal(chat.lastRecovery?.deferred, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Görev 2: onTurnEnd hata verse bile yanıt korunur, sohbet ve çalışma dizini kilidi serbest kalır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-g2-'));
  try {
    const guard = new WorkspaceGuard();
    const state = { project: root, normalChats: [] };
    const mgr = new NormalChatManager(() => state, () => {}, async () => ({ text: 'Başarılı yanıt' }), {
      workspaceGuard: guard,
      onTurnEnd: async () => { throw Error('Kapanış kancası çöktü') }
    });
    const chat = mgr.create({ engine: 'claude', cliMode: 'write' });
    const t1 = mgr.send({ id: chat.id, text: 'İlk soru' });
    await t1.done;

    assert.equal(t1.reply.text, 'Başarılı yanıt');
    assert.equal(t1.reply.error, '');
    assert.equal(mgr.isRunning(chat.id), false);
    assert.equal(guard.snapshot().runs.length, 0, 'Workspace kilidi serbest kalmalı');

    // Yeni mesaj kabul edebilmeli
    const t2 = mgr.send({ id: chat.id, text: 'İkinci soru' });
    assert.equal(t2.queued, false);
    await t2.done;
    assert.equal(t2.reply.text, 'Başarılı yanıt');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Görev 3: Kuyruk yeniden açılışta korunur, yazma turu yarım kaldıysa bekler ve geçersiz çatal hata verir', () => {
  const saved = [{
    id: 'nc-persist',
    title: 'Test',
    engine: 'claude',
    cliMode: 'write',
    messages: [
      { id: 'u1', role: 'user', text: 'Yaz', time: 1 },
      { id: 'a1', role: 'assistant', text: '', time: 2, running: true, origin: { plan: false, cliMode: 'write' } }
    ],
    queue: [
      { id: 'q1', text: 'Birinci', files: [{ path: '/a', name: 'a.txt', size: 1 }], folders: ['src'], plan: true, kanbanTaskId: 'k1', time: 10 },
      { id: 'q2', text: 'İkinci', files: [], folders: [], plan: false, time: 20 },
      { id: 'q3', text: 'Üçüncü', files: [], folders: [], plan: false, time: 30 }
    ]
  }];
  const restored = normalizeNormalChats(saved);
  assert.equal(restored[0].queue.length, 3);
  assert.deepEqual(restored[0].queue.map(q => q.text), ['Birinci', 'İkinci', 'Üçüncü']);
  assert.equal(restored[0].queue[0].plan, true);
  assert.equal(restored[0].queue[0].kanbanTaskId, 'k1');
  assert.equal(restored[0].messages[1].interrupted, true);
  assert.equal(restored[0].queuePausedForInterrupted, 'a1');

  const state = { project: os.tmpdir(), normalChats: restored };
  const mgr = new NormalChatManager(() => state, () => {}, async () => ({ text: 'ok' }));
  // Yazma turu yarım kaldığı için kuyruk otomatik akmamalı
  assert.equal(mgr.drainQueue(restored[0]), false);
  // Geçersiz mesaj kimliğiyle çatal hata vermeli
  assert.throws(() => mgr.fork('nc-persist', 'yok-boyle-mesaj'), /Çatallanacak mesaj bulunamadı/);
  // Geçerli çatal kaynak kuyruğu etkilememeli
  const copy = mgr.fork('nc-persist', 'u1');
  assert.equal(copy.messages.length, 1);
  assert.equal(copy.queue.length, 0);
  assert.equal(restored[0].queue.length, 3);
});

test('Görev 6: Tur sırasında proje değişirse gecikmiş sonuç yeni projeye hafıza yazmaz', async () => {
  const projA = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-g6-a-'));
  const projB = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-g6-b-'));
  try {
    memory.action(projA, 'init', {}); memory.action(projA, 'auto', { value: true });
    memory.action(projB, 'init', {}); memory.action(projB, 'auto', { value: true });
    const state = { project: projA, normalChats: [] };
    const mgr = new NormalChatManager(() => state, () => {}, async () => {
      // Tur sürerken kullanıcı projeyi B'ye geçiriyor
      state.project = projB;
      return { text: 'Karar: Proje A kararı — B projesine sızmamalı #izolasyon' };
    });
    const chat = mgr.create({ engine: 'claude' });
    const t = mgr.send({ id: chat.id, text: 'Karar üret' });
    await t.done;

    assert.equal(memory.read(projB).notes.length, 0, 'Yeni projeye (B) kesinlikle not yazılmamalı');
  } finally {
    fs.rmSync(projA, { recursive: true, force: true });
    fs.rmSync(projB, { recursive: true, force: true });
  }
});

test('Görev 7: Aynı CLI oturumunda geçmiş yinelenmez; yeni oturumda kısıt, dosya ve son istek korunur', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-g7-'));
  try {
    const state = { project: root, normalChats: [] };
    const seenPrompts = [];
    const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
      seenPrompts.push({ resumeId: spec.resumeId, prompt });
      return {
        text: 'Tamamlandı',
        sessionId: 'cli-sess-7',
        usage: { input_tokens: 120, output_tokens: 45, cache_read_input_tokens: 80 }
      };
    });
    const chat = mgr.create({ engine: 'claude' });
    const t1 = mgr.send({ id: chat.id, text: 'İlk görev' });
    await t1.done;
    assert.equal(t1.reply.usageBreakdown.input, 120);
    assert.equal(t1.reply.usageBreakdown.output, 45);
    assert.equal(t1.reply.usageBreakdown.cacheRead, 80);

    const t2 = mgr.send({ id: chat.id, text: 'İkinci görev' });
    await t2.done;
    assert.equal(seenPrompts[1].resumeId, 'cli-sess-7');
    assert.equal(t2.reply.promptMetrics.usedResumeSession, true);
    assert.equal(t2.reply.promptMetrics.historyChars, 0, 'Aynı CLI oturumunda geçmiş yeniden gönderilmemeli');

    // Uzun oturumdan compactHistory: son istek, kısıtlar, açık todo ve dosyalar korunur
    const longMsgs = [
      { role: 'user', text: 'Eski mesaj ' + 'x'.repeat(2000) },
      { role: 'assistant', text: 'Karar: Asla dist klasörüne elle yazma\n' + 'y'.repeat(3000), edited: ['main.cjs', 'normal-chat.cjs'], todos: { items: [{ text: 'Kalan doğrulama', status: 'pending' }] } },
      { role: 'user', text: 'Son kesin kullanıcı isteği: sadece hata düzelt' },
      { role: 'assistant', text: '' }
    ];
    const compacted = compactHistory(longMsgs, 3);
    assert.match(compacted, /Asla dist klasörüne elle yazma/);
    assert.match(compacted, /Kalan doğrulama/);
    assert.match(compacted, /main\.cjs, normal-chat\.cjs/);
    assert.match(compacted, /Son kesin kullanıcı isteği/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

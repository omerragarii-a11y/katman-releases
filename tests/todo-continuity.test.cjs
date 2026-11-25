const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { NormalChatManager, normalizeNormalChats } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');
const { applyClaudeTaskTools, bindClaudeTaskResults, decode } = require('../engine.cjs');
const { reconcileTodos, buildContinuityContext, extractNumberedLists, detectTargetItemNumber, IDLE_CONTINUITY_MS } = require('../continuity.cjs');
const memory = require('../memory.cjs');

function tmpProject() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'katman-todo-cont-'));
}

test('Görev 1a: Claude TaskCreate/tool_result offset ID eşlemesi ve canlı 4/4 adım ilerlemesi', async () => {
  const taskState = { items: new Map(), seq: 0, pendingCreates: new Map() };
  // Devam oturumunda Claude gerçek görev ID'lerini 5..8 olarak döndürüyor.
  applyClaudeTaskTools([
    { type: 'tool_use', id: 'tu-1', name: 'TaskCreate', input: { subject: 'Bağlamı yükle (devam.md, hafıza)' } },
    { type: 'tool_use', id: 'tu-2', name: 'TaskCreate', input: { subject: 'Ekip modu kodunu incele (office.cjs, profiles.cjs, ui)' } },
    { type: 'tool_use', id: 'tu-3', name: 'TaskCreate', input: { subject: 'Testleri çalıştır' } },
    { type: 'tool_use', id: 'tu-4', name: 'TaskCreate', input: { subject: 'Puanla ve geliştirme listesini çıkar' } }
  ], taskState);

  bindClaudeTaskResults([
    { type: 'tool_result', tool_use_id: 'tu-1', content: 'Task #5 created successfully' },
    { type: 'tool_result', tool_use_id: 'tu-2', content: 'Task #6 created successfully' },
    { type: 'tool_result', tool_use_id: 'tu-3', content: 'Task #7 created successfully' },
    { type: 'tool_result', tool_use_id: 'tu-4', content: 'Task #8 created successfully' }
  ], taskState);

  const { todos: afterSecondDone } = applyClaudeTaskTools([
    { type: 'tool_use', id: 'tu-5', name: 'TaskUpdate', input: { taskId: '5', status: 'completed' } },
    { type: 'tool_use', id: 'tu-6', name: 'TaskUpdate', input: { taskId: '6', status: 'completed' } },
    { type: 'tool_use', id: 'tu-7', name: 'TaskUpdate', input: { taskId: '7', status: 'in_progress' } }
  ], taskState);

  assert.equal(afterSecondDone.filter(x => x.status === 'completed').length, 2);
  assert.equal(afterSecondDone[0].status, 'completed');
  assert.equal(afterSecondDone[1].status, 'completed');
  assert.equal(afterSecondDone[2].status, 'in_progress');
  assert.equal(afterSecondDone[3].status, 'pending');

  // decode içindeki toplu claudeTodos sadece TodoWrite/update_steps yakalamalı; TaskUpdate ile çakışmamalı
  assert.equal(decode('claude', { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'TaskUpdate', input: { taskId: '5', status: 'completed' } }] } }).todos, undefined);

  const { todos: finalList } = applyClaudeTaskTools([
    { type: 'tool_use', id: 'tu-8', name: 'TaskUpdate', input: { taskId: '7', status: 'completed' } },
    { type: 'tool_use', id: 'tu-9', name: 'TaskUpdate', input: { taskId: '8', status: 'completed' } }
  ], taskState);
  assert.equal(finalList.filter(x => x.status === 'completed').length, 4);
});

test('Görev 1b: Sağlayıcı son TaskUpdate göndermese bile kanıta dayalı mutabakat 4/4 doğrular; kanıt yoksa doğrulanamadı gösterir', async () => {
  const dir = tmpProject();
  const state = { project: dir, normalChats: [] };
  const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt, workdir, signal, onActivity) => {
    onActivity({
      todos: [
        { text: 'Bağlamı yükle (devam.md, hafıza)', status: 'in_progress' },
        { text: 'Ekip modu kodunu incele (office.cjs, profiles.cjs, ui)', status: 'pending' },
        { text: 'Testleri çalıştır', status: 'pending' },
        { text: 'Puanla ve geliştirme listesini çıkar', status: 'pending' }
      ]
    });
    onActivity('Read · devam.md');
    onActivity('Read · office.cjs');
    onActivity('Read · profiles.cjs');
    onActivity({ test: { passed: true, command: 'npm test' } });
    return { text: 'İnceleme tamamlandı. Puan: 8.5/10.\n1. Öneri bir\n2. Öneri iki', sessionId: 'cli-1' };
  });

  const chat = mgr.create({ engine: 'claude' });
  const { reply, done } = mgr.send({ id: chat.id, text: 'Ekip modunu incele ve puanla' });
  await done;

  assert.equal(reply.todos.items.length, 4);
  assert.equal(reply.todos.items.filter(x => x.status === 'completed').length, 4);
  assert.equal(reply.todos.unverifiedCount, 0);

  // Kanıtsız / belirsiz adımlar asla sahte "completed" yapılmamalı, "unverified" olmalı.
  const rec = reconcileTodos({
    items: [
      { text: 'Bilinmeyen sunucuya kurulum yap (deploy.sh)', status: 'pending' },
      { text: 'Raporu sun', status: 'pending' },
      { text: 'Atlanan kontrol', status: 'failed' }
    ]
  }, { steps: [], reportText: 'Kısa çalışma raporu hazırlandı ve teslim edildi.', completed: true });

  assert.equal(rec.items[0].status, 'unverified');
  assert.equal(rec.items[1].status, 'completed');
  assert.equal(rec.items[2].status, 'failed'); // Hata durumu korunur
  assert.equal(rec.unverifiedCount, 1);
});

test('Görev 1c: 2 adım bitince durdurulan tur 2/4 kalır, yeniden açılışta korunur, devamda aynı listeyi sürdürür ve eski tur olayları yeni turu bozmaz', async () => {
  const dir = tmpProject();
  const state = { project: dir, normalChats: [] };
  let capturedActivity1 = null;
  let turnNo = 0;

  const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt, workdir, signal, onActivity) => {
    turnNo++;
    if (turnNo === 1) {
      capturedActivity1 = onActivity;
      onActivity({
        todos: [
          { text: 'Adım 1', status: 'completed' },
          { text: 'Adım 2', status: 'completed' },
          { text: 'Adım 3', status: 'in_progress' },
          { text: 'Adım 4', status: 'pending' }
        ]
      });
      return await new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
      });
    }
    if (turnNo === 2) {
      // Kaldığı yerden devam: yalnız kalan 2 adımı gönderse bile ilk 2 tamamlanan korunmalı
      onActivity({
        todos: [
          { text: 'Adım 3', status: 'completed' },
          { text: 'Adım 4', status: 'completed' }
        ]
      });
      return { text: 'Kalan adımlar tamamlandı.', sessionId: 'cli-resumed' };
    }
    // 3. tur (yeni tur) sırasında 1. turun gecikmiş olayı gelirse yeni turu bozmamalı
    onActivity({
      todos: [
        { text: 'Yeni tur adım 1', status: 'completed' },
        { text: 'Yeni tur adım 2', status: 'completed' }
      ]
    });
    capturedActivity1({ todos: [{ text: 'Eski bozuk adım', status: 'pending' }] });
    return { text: 'Yeni tur bitti.', sessionId: 'cli-resumed' };
  });

  const chat = mgr.create({ engine: 'claude' });
  const t1 = mgr.send({ id: chat.id, text: 'Dört adımlı görev' });
  await new Promise(r => setTimeout(r, 15));
  mgr.stop(chat.id);
  await t1.done;

  assert.equal(t1.reply.todos.items.filter(x => x.status === 'completed').length, 2);
  assert.equal(t1.reply.todos.items[2].status, 'interrupted');
  assert.equal(t1.reply.todos.items[3].status, 'pending');

  // Yeniden açılış (normalizeNormalChats) sonrası 2/4 korunur
  const reloaded = normalizeNormalChats(structuredClone(state.normalChats));
  assert.equal(reloaded[0].messages.at(-1).todos.items.filter(x => x.status === 'completed').length, 2);
  assert.equal(reloaded[0].messages.at(-1).todos.items[2].status, 'interrupted');

  // Kaldığı yerden devam: aynı reply.todos 4/4 olur
  const resumed = mgr.resume(chat.id);
  await resumed.done;
  assert.equal(t1.reply.todos.items.length, 4);
  assert.equal(t1.reply.todos.items.filter(x => x.status === 'completed').length, 4);

  // Yeni turda 1. turun gecikmiş olayı görmezden gelinir
  const t3 = mgr.send({ id: chat.id, text: 'Yeni bağımsız görev' });
  await t3.done;
  assert.equal(t3.reply.todos.items.length, 2);
  assert.equal(t3.reply.todos.items[0].text, 'Yeni tur adım 1');
});

test('Görev 2a + Birleşik Senaryo: 8 maddelik liste -> 1-4 tamamlanıp 4/4 rapor -> sıkıştırma/yeniden açılış/1 saat bekleme -> "5. maddeden devam et"', async () => {
  const dir = tmpProject();
  const state = { project: dir, normalChats: [] };
  const seenPrompts = [];
  const listText = [
    '### Geliştirme Listesi',
    '1. Birinci madde: auth düzenlemesi',
    '2. İkinci madde: önbellek iyileştirmesi',
    '3. Üçüncü madde: hata yakalama',
    '4. Dördüncü madde: test ekleme',
    '5. Beşinci madde: lider incelemesine tam diff seçeneği ekle',
    '6. Altıncı madde: görev kartında hızlı silme kısayolu',
    '7. Yedinci madde: oturum arama filtresi hızlandır',
    '8. Sekizinci madde: belge güncellemesi'
  ].join('\n');

  let step = 0;
  const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt, workdir, signal, onActivity) => {
    step++;
    seenPrompts.push({ step, resumeId: spec.resumeId || '', prompt });
    if (step === 1) {
      return { text: listText, sessionId: 'cli-sess-A' };
    }
    if (step === 2) {
      onActivity({
        todos: [
          { text: 'Madde 1 auth düzenlemesi', status: 'in_progress' },
          { text: 'Madde 2 önbellek', status: 'pending' },
          { text: 'Madde 3 hata yakalama', status: 'pending' },
          { text: 'Madde 4 test ekleme', status: 'pending' }
        ]
      });
      onActivity({ test: { passed: true, command: 'npm test' } });
      return {
        text: 'İlk 4 madde tamamlandı.\n- [x] Madde 1 auth düzenlemesi\n- [x] Madde 2 önbellek\n- [x] Madde 3 hata yakalama\n- [x] Madde 4 test ekleme',
        sessionId: 'cli-sess-A'
      };
    }
    // 3. tur: 5. maddeden devam
    onActivity({
      todos: [
        { text: '5. madde tam diff seçeneği', status: 'completed' },
        { text: '6. madde hızlı silme', status: 'completed' }
      ]
    });
    return { text: '5 ve 6. maddeler uygulandı.', sessionId: 'cli-sess-A' };
  });

  const chat = mgr.create({ engine: 'claude' });
  await mgr.send({ id: chat.id, text: '8 maddelik geliştirme listesini çıkar' }).done;
  const t2 = mgr.send({ id: chat.id, text: 'İlk 4 maddeyi yap' });
  await t2.done;

  // 1-4 raporunda sayaç 4/4 olmalı
  assert.equal(t2.reply.todos.items.filter(x => x.status === 'completed').length, 4);

  // Otomatik sıkıştırma + 1 saat bekleme + uygulama yeniden açılışı simülasyonu
  chat.compaction = { state: 'done', time: Date.now(), lastDoneAt: Date.now(), count: 1, source: 'cli' };
  t2.reply.time = Date.now() - (65 * 60 * 1000);
  state.normalChats = normalizeNormalChats(structuredClone(state.normalChats));
  const reopenedChat = state.normalChats[0];
  assert.equal(reopenedChat.compaction?.count, 1);

  const t3 = mgr.send({ id: reopenedChat.id, text: '5. maddeden devam et' });
  await t3.done;

  // Aynı CLI oturumu (resumeId dolu) olsa bile 5-8 maddeleri ve 1-4 tamamlandı bilgisi prompta taşınır!
  const p3 = seenPrompts[2];
  assert.equal(p3.resumeId, 'cli-sess-A');
  assert.match(p3.prompt, /5\.\s+\[BURADAN DEVAM ET\].*lider incelemesine tam diff/i);
  assert.match(p3.prompt, /8\.\s+\[AÇIK\].*belge güncellemesi/i);
  assert.match(p3.prompt, /1\.\s+\[TAMAMLANDI - tekrar yapma\]/i);
  assert.match(p3.prompt, /4\.\s+\[TAMAMLANDI - tekrar yapma\]/i);
  assert.ok(t3.reply.promptMetrics.continuityChars > 100);
  // 3. turun To-Do listesi 5. maddeden başlar, 2. turun 4/4 kaydı korunur
  assert.equal(t3.reply.todos.items[0].text, '5. madde tam diff seçeneği');
  assert.equal(reopenedChat.messages.find(m => m.id === t2.reply.id).todos.items.filter(x => x.status === 'completed').length, 4);

  // Yeni CLI oturumunda (nativeSessionId sıfırlanmış) da aynı şekilde çalışır
  reopenedChat.nativeSessionId = '';
  const t4 = mgr.send({ id: reopenedChat.id, text: '7. maddeden devam et' });
  await t4.done;
  assert.match(seenPrompts[3].prompt, /7\.\s+\[BURADAN DEVAM ET\].*oturum arama filtresi/i);
});

test('Görev 2b: "Az önce yazdığın raporda ne demiştin?" proje hafızası kapalıyken bile son raporu taşır; rapor yoksa açıkça bildirir', async () => {
  const dir = tmpProject();
  // Yeni geçici projede proje hafızası varsayılan olarak kapalıdır
  assert.equal(memory.read(dir).active, false);

  const state = { project: dir, normalChats: [] };
  const prompts = [];
  const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
    prompts.push(prompt);
    if (prompts.length === 1) return { text: 'Henüz rapor yok.' };
    if (prompts.length === 2) return { text: 'Detaylı rapor: Revizyon sayacı kalıcı değil ve avatar eşleşmesi ada göre yapılıyor.', sessionId: 's-rep' };
    return { text: 'Rapor özeti yanıtlandı.', sessionId: 's-rep' };
  });

  // Rapor yokken sorulunca:
  const emptyChat = mgr.create({ engine: 'claude' });
  await mgr.send({ id: emptyChat.id, text: 'Az önce yazdığın raporda ne demiştin?' }).done;
  assert.match(prompts[0], /NO previous assistant report/i);

  // Rapor varken ve hafıza KAPALIYKEN:
  const chat = mgr.create({ engine: 'claude' });
  await mgr.send({ id: chat.id, text: 'Rapor yaz' }).done;
  await mgr.send({ id: chat.id, text: 'Az önce yazdığın raporda ne demiştin?' }).done;
  assert.match(prompts[2], /Revizyon sayacı kalıcı değil/);
  assert.equal(memory.read(dir).active, false); // Hafıza ayarı değişmedi
});

test('Görev 2c: Başka sohbet/proje sızıntısı olmaz ve iki açık liste çakışırsa kısa netleştirme talimatı verir', async () => {
  const dir = tmpProject();
  const state = { project: dir, normalChats: [] };
  const prompts = [];
  const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
    prompts.push(prompt);
    return { text: 'Tamam.', sessionId: 's-iso' };
  });

  const chatA = mgr.create({ engine: 'claude', title: 'Sohbet A' });
  chatA.messages.push(
    { id: 'u1', role: 'user', text: 'Liste A', time: Date.now() - 10000 },
    { id: 'a1', role: 'assistant', text: '### Gizli Proje A\n1. A1\n2. A2\n3. A3\n4. A4\n5. A5-GIZLI-SIR', time: Date.now() - 9000 }
  );
  const chatB = mgr.create({ engine: 'claude', title: 'Sohbet B' });
  await mgr.send({ id: chatB.id, text: '5. maddeden devam et' }).done;
  assert.doesNotMatch(prompts[0], /A5-GIZLI-SIR/);
  assert.match(prompts[0], /No numbered list containing item #5/i);

  // Aynı sohbette iki farklı konuda açık liste varsa:
  const ctx = buildContinuityContext({
    userText: '5. maddeden devam et',
    messages: [
      { role: 'assistant', text: '### Arayüz Planı\n1. Renk\n2. Font\n3. Kart\n4. Kenar\n5. Arayüz 5. madde', time: 1 },
      { role: 'assistant', text: '### Veritabanı Planı\n1. Şema\n2. İndeks\n3. Yedek\n4. Göç\n5. Veritabanı 5. madde', time: 2 }
    ]
  });
  assert.match(ctx, /Multiple distinct task lists/i);
  assert.match(ctx, /Arayüz Planı/);
  assert.match(ctx, /Veritabanı Planı/);
  assert.equal(detectTargetItemNumber('beşinci maddeden devam et'), 5);
  assert.equal(extractNumberedLists([{ role: 'assistant', text: '**1.** Bir\n**2.** İki\n**3.** Üç' }]).length, 1);
  assert.equal(IDLE_CONTINUITY_MS, 45 * 60 * 1000);
});

test('Bireysel Ajan regresyon: To-Do mutabakatı ve devamlı CLI oturumunda 5. madde sürekliliği çalışır', async () => {
  const dir = tmpProject();
  const s = fresh(dir);
  const solo = s.agents.find(a => a.enabled && !s.teams.some(t => t.members.includes(a.id))) || s.agents[0];
  solo.enabled = true;
  const prompts = [];
  let call = 0;

  const office = new Office(s, () => {}, async (agent, prompt, workdir, signal, onActivity) => {
    call++;
    prompts.push({ call, resumeId: agent.resumeId || '', prompt });
    if (call === 1) {
      onActivity({
        todos: [
          { text: 'Kodu incele (office.cjs)', status: 'in_progress' },
          { text: 'Testleri çalıştır', status: 'pending' }
        ]
      });
      onActivity('Read · office.cjs');
      onActivity({ test: { passed: true, command: 'npm test' } });
      return {
        text: '### Bireysel Liste\n1. İlk\n2. İki\n3. Üç\n4. Dört\n5. Beşinci bireysel görev\n\nİlk 4 madde tamamlandı.',
        sessionId: 'solo-sess-1'
      };
    }
    return { text: 'Beşinci bireysel görev tamamlandı.', sessionId: 'solo-sess-1' };
  });

  const t1 = { id: 't1', title: 'İncele', description: 'Kodu incele', status: 'Beklemede', target: solo.id, session: 's1', created: Date.now() - 5000 };
  s.tasks.push(t1);
  await office.start(t1, solo.id);

  assert.equal(t1.status, 'Bitti');
  assert.equal(t1.todos.items.filter(x => x.status === 'completed').length, 2);

  const t2 = { id: 't2', title: '5. maddeden devam et', description: '5. maddeden devam et', status: 'Beklemede', target: solo.id, session: 's1', created: Date.now() };
  s.tasks.push(t2);
  await office.start(t2, solo.id);

  assert.equal(prompts[1].resumeId, 'solo-sess-1');
  assert.match(prompts[1].prompt, /5\.\s+\[BURADAN DEVAM ET\].*Beşinci bireysel görev/i);
  assert.match(prompts[1].prompt, /1\.\s+\[TAMAMLANDI - tekrar yapma\]/i);
});

test('Arayüz To-Do sayacı: 4/4 tamamlandı, 2/4 yarım kaldı ve doğrulanamadı durumlarını doğru gösterir', async () => {
  const { renderTaskStepsPill } = await import('../ui/todos.js');

  const doneHtml = renderTaskStepsPill({
    id: 'p1',
    durationMs: 900000,
    items: [
      { text: 'Bağlamı yükle', status: 'completed' },
      { text: 'Ekip kodunu incele', status: 'completed' },
      { text: 'Testleri çalıştır', status: 'completed' },
      { text: 'Puanla ve listeyi çıkar', status: 'completed' }
    ]
  });
  assert.match(doneHtml, /15 dk çalıştı/);
  assert.match(doneHtml, /4\/4 adım/);
  assert.match(doneHtml, /is-all-done/);
  assert.doesNotMatch(doneHtml, /doğrulanamadı/);

  const stoppedHtml = renderTaskStepsPill({
    id: 'p2',
    durationMs: 120000,
    items: [
      { text: 'Adım 1', status: 'completed' },
      { text: 'Adım 2', status: 'completed' },
      { text: 'Adım 3', status: 'interrupted' },
      { text: 'Adım 4', status: 'pending' }
    ]
  });
  assert.match(stoppedHtml, /2\/4 adım/);
  assert.match(stoppedHtml, /yarım kaldı/);
  assert.match(stoppedHtml, /todo-interrupted/);

  const unverifiedHtml = renderTaskStepsPill({
    id: 'p3',
    durationMs: 60000,
    items: [
      { text: 'Adım 1', status: 'completed' },
      { text: 'Belirsiz adım', status: 'unverified' }
    ]
  });
  assert.match(unverifiedHtml, /1\/2 adım/);
  assert.match(unverifiedHtml, /doğrulanamadı/);
  assert.match(unverifiedHtml, /todo-unverified/);
});


test('eski sürümden kalan bitmiş tur listesi yüklemede uzlaştırılır, uzlaşmış liste korunur', () => {
  const stale = { time: 1, items: [{ text: 'Testleri çalıştır', status: 'in_progress' }, { text: 'Raporu yaz', status: 'pending' }] };
  const done = { id: 'm1', role: 'assistant', running: false, error: '', text: 'Bitti.', steps: [], verification: { status: 'passed', source: 'command', command: 'npm test' }, todos: stale };
  const failed = { id: 'm2', role: 'assistant', running: false, error: 'kota', steps: [], todos: stale };
  const settledMsg = { id: 'm3', role: 'assistant', running: false, error: '', todos: { ...stale, unverifiedCount: 0 } };
  const [chat] = normalizeNormalChats([{ id: 'c1', messages: [done, failed, settledMsg] }]);
  const [a, b, c] = chat.messages;
  assert.ok(!a.todos.items.some(t => t.status === 'pending' || t.status === 'in_progress'));
  assert.equal(a.todos.items[0].status, 'completed');
  assert.equal(b.todos.items[0].status, 'interrupted');
  assert.equal(c.todos, settledMsg.todos);
});

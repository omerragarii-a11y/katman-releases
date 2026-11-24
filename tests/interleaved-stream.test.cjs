const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { NormalChatManager } = require('../normal-chat.cjs');

async function loadInterleaved() {
  return import(pathToFileURL(path.join(__dirname, '..', 'ui', 'interleaved-stream.js')).href);
}
async function loadNormalView() {
  return import(pathToFileURL(path.join(__dirname, '..', 'ui', 'normal-chat-view.js')).href);
}
async function loadStepCards() {
  return import(pathToFileURL(path.join(__dirname, '..', 'ui', 'step-cards.js')).href);
}

test('buildInterleavedSegments: adım grupları ile ara konuşmaları sırayla böler ve final metni çift göstermez', async () => {
  const { buildInterleavedSegments, summarizeStepGroup } = await loadInterleaved();
  const events = [
    { id: 'e1', task: 't1', type: 'tool', kind: 'okuyor', detail: 'Read · a.js', time: 100 },
    { id: 'e2', task: 't1', type: 'tool', kind: 'okuyor', detail: 'Read · b.js', time: 110 },
    { id: 's1', task: 't1', type: 'say', detail: 'Dosyaları inceledim, şimdi kodlamaya geçiyorum.', time: 120, agent: 'a1' },
    { id: 'e3', task: 't1', type: 'tool', kind: 'yazıyor', detail: 'Edit · a.js', time: 130 },
    { id: 'e4', task: 't1', type: 'tool', kind: 'komut', detail: 'Bash · npm test', time: 140 },
    { id: 's2', task: 't1', type: 'say', detail: 'Kodlama bitti, 22 test geçti. Şimdi çevirilere geçiyorum.', time: 150, agent: 'a1' },
    { id: 'e5', task: 't1', type: 'tool', kind: 'yazıyor', detail: 'Edit · i18n.js', time: 160 },
    { id: 's3', task: 't1', type: 'say', detail: 'Tüm işler tamamlandı.', time: 170, agent: 'a1' }
  ];

  const { hasNarration, segments } = buildInterleavedSegments(events, 't1', { finalText: 'Tüm işler tamamlandı.' });
  assert.equal(hasNarration, true);
  assert.equal(segments.length, 5);
  assert.equal(segments[0].kind, 'steps');
  assert.equal(segments[1].kind, 'say');
  assert.match(segments[1].text, /kodlamaya geçiyorum/);
  assert.equal(segments[2].kind, 'steps');
  assert.equal(segments[3].kind, 'say');
  assert.match(segments[3].text, /22 test geçti/);
  assert.equal(segments[4].kind, 'steps');

  const sum = summarizeStepGroup(segments[0].steps);
  assert.match(sum.summary, /2 dosya okundu/);
  assert.equal(sum.count, 2);
});

test('NormalChatManager: onActivity({ say }) adımı kronolojik sırayla reply.steps içine kaydedilir', async () => {
  const state = { project: process.cwd(), normalChats: [] };
  const mgr = new NormalChatManager(
    () => state,
    () => {},
    async (_spec, _prompt, _dir, _sig, onActivity) => {
      onActivity('Read · src/app.js');
      onActivity({ say: 'Kök nedeni buldum, şimdi düzeltmeyi uyguluyorum.' });
      onActivity('Edit · src/app.js');
      onActivity({ say: 'Düzeltme tamamlandı ve testler geçti.' });
      return { text: 'Düzeltme tamamlandı ve testler geçti.' };
    }
  );
  const chat = mgr.create({ engine: 'claude', title: 'Canlı test' });
  const res = mgr.send({ id: chat.id, text: 'Hatayı bul ve düzelt' });
  await res.done;

  const reply = chat.messages.at(-1);
  const saySteps = reply.steps.filter(st => st.type === 'say');
  assert.equal(saySteps.length, 2);
  assert.equal(saySteps[0].detail, 'Kök nedeni buldum, şimdi düzeltmeyi uyguluyorum.');
});

test('normalSummaryLiveHtml ve summaryLiveHtml: ara konuşma varken canlı akışta adım grubu + konuşmayı birlikte gösterir', async () => {
  const [{ normalSummaryLiveHtml }, { summaryLiveHtml }] = await Promise.all([loadNormalView(), loadStepCards()]);
  const nChat = {
    id: 'nc1',
    engine: 'claude',
    messages: [{
      id: 'm1',
      role: 'assistant',
      running: true,
      time: Date.now() - 5000,
      liveStatus: { kind: 'komut', text: 'Bash · npm test', since: Date.now() - 2000 },
      steps: [
        { id: '1', type: 'tool', kind: 'okuyor', detail: 'Read · index.js', time: Date.now() - 4000 },
        { id: '2', type: 'say', title: 'Ara güncelleme', detail: 'Kodlamayı bitirdim, teste geçiyorum.', time: Date.now() - 3000 },
        { id: '3', type: 'tool', kind: 'komut', detail: 'Bash · npm test', time: Date.now() - 1000 }
      ]
    }]
  };
  const nHtml = normalSummaryLiveHtml({ project: process.cwd() }, nChat);
  assert.match(nHtml, /il-say-block/);
  assert.match(nHtml, /Kodlamayı bitirdim, teste geçiyorum\./);
  assert.match(nHtml, /il-step-group/);
  assert.match(nHtml, /summary-live-row/);

  const agentState = {
    project: process.cwd(),
    running: ['t1'],
    busy: { a1: { stage: 'Uyguluyor', task: 't1', since: Date.now() - 3000 } },
    live: { a1: { kind: 'komut', text: 'Bash · npm test', time: Date.now() - 1000, task: 't1' } },
    teams: [],
    roles: [{ id: 'dev', name: 'Geliştirici', kind: 'work' }],
    agents: [{ id: 'a1', name: 'Kerem', role: 'dev', engine: 'claude', color: '#86efac', enabled: true }],
    tasks: [{ id: 't1', target: 'a1', session: '', title: 'Hata düzelt', status: 'Yapılıyor', created: Date.now() - 5000 }],
    feed: [
      { id: 'f1', task: 't1', agent: 'a1', type: 'tool', kind: 'yazıyor', detail: 'Edit · app.js', time: Date.now() - 4000 },
      { id: 'f2', task: 't1', agent: 'a1', type: 'say', title: 'Ara güncelleme', detail: 'Düzenleme bitti, şimdi testleri çalıştırıyorum.', time: Date.now() - 2500 }
    ]
  };
  const aHtml = summaryLiveHtml(agentState, 'a1', '');
  assert.match(aHtml, /il-say-block/);
  assert.match(aHtml, /Düzenleme bitti, şimdi testleri çalıştırıyorum\./);
  assert.match(aHtml, /Kerem/);
  assert.match(aHtml, /summary-live-row/);
});

test('collectSteps: Token (ara) gürültüsünü süzer, Edit (+add -del) ve Read#L aralığını korur', async () => {
  const [{ collectSteps, parseTool }, { summarizeStepGroup, renderRichStepRows }] = await Promise.all([loadStepCards(), loadInterleaved()]);
  const parsedEdit = parseTool('Edit · ui/forms.js (+49 -12)');
  assert.equal(parsedEdit.basePath, 'ui/forms.js');
  assert.deepEqual(parsedEdit.inlineDiff, { add: 49, del: 12 });

  const parsedRead = parseTool('Read · engine.cjs#L538-620');
  assert.equal(parsedRead.basePath, 'engine.cjs');
  assert.equal(parsedRead.lineRange, '#L538-620');

  const feed = [
    { id: '1', task: 't1', type: 'cli', title: 'Token (ara)', detail: 'Token kullanımı: 2 girdi', time: 1000, merge: true },
    { id: '2', task: 't1', type: 'tool', kind: 'okuyor', detail: 'Read · engine.cjs#L538-620', time: 2000 },
    { id: '3', task: 't1', type: 'cli', title: 'Token (ara)', detail: 'Token kullanımı: 5 girdi', time: 5000, merge: true },
    { id: '4', task: 't1', type: 'tool', kind: 'yazıyor', detail: 'Edit · ui/forms.js (+49 -12)', time: 14000 },
    { id: '5', task: 't1', type: 'cli', title: 'Token kullanımı', detail: 'Token kullanımı: 10k girdi · $0.12', time: 20000 }
  ];
  const steps = collectSteps(feed, 't1');
  assert.equal(steps.length, 3);
  assert.equal(steps.some(st => st.title === 'Token (ara)'), false);
  assert.equal(steps.some(st => st.title === 'Token kullanımı'), true);

  const grp = summarizeStepGroup(steps);
  assert.equal(grp.add, 49);
  assert.equal(grp.del, 12);
  assert.match(grp.durationLabel, /18 sn/);

  const html = renderRichStepRows(steps, process.cwd());
  assert.match(html, /step-ext-badge is-js/);
  assert.match(html, /#L538-620/);
  assert.match(html, /\+49/);
  assert.match(html, /−12/);
});

test('engine: edit_file/replace_file_content yazıyor sayılır; TaskCreate/TaskUpdate ve markdown checklist yakalanır', () => {
  const { activityKind, extractMarkdownTodos, applyClaudeTaskTools } = require('../engine.cjs');
  assert.equal(activityKind('edit_file · ui/forms.js (+10 -2)'), 'yazıyor');
  assert.equal(activityKind('replace_file_content · engine.cjs (+5 -1)'), 'yazıyor');
  assert.equal(activityKind('view_file · engine.cjs#L1-50'), 'okuyor');

  const taskState = { seq: 0, items: new Map() };
  const c1 = applyClaudeTaskTools([
    { type: 'tool_use', name: 'TaskCreate', input: { subject: 'Kod tabanını incele' } },
    { type: 'tool_use', name: 'TaskCreate', input: { subject: 'Değişiklikleri uygula' } }
  ], taskState);
  assert.equal(c1.todos.length, 2);
  assert.equal(c1.todos[0].status, 'pending');

  const c2 = applyClaudeTaskTools([
    { type: 'tool_use', name: 'TaskUpdate', input: { taskId: '1', status: 'in_progress', activeForm: 'Kod tabanı inceleniyor' } }
  ], taskState);
  assert.equal(c2.todos[0].status, 'in_progress');
  assert.equal(c2.focus, 'Kod tabanı inceleniyor');

  const md = extractMarkdownTodos('- [x] Dosyaları incele\n- [~] Kodlamayı uygula\n- [ ] Testleri çalıştır');
  assert.deepEqual(md, [
    { text: 'Dosyaları incele', status: 'completed' },
    { text: 'Kodlamayı uygula', status: 'in_progress' },
    { text: 'Testleri çalıştır', status: 'pending' }
  ]);
});

test('NormalChatManager.sendNow: çalışan işlemi durdurup yeni mesajı anında başlatır', async () => {
  const state = { project: process.cwd(), normalChats: [] };
  const prompts = [];
  let releaseFirst;
  let call = 0;
  const mgr = new NormalChatManager(
    () => state,
    () => {},
    async (_spec, prompt, _dir, signal) => {
      call += 1;
      prompts.push(prompt);
      if (call === 1) {
        await new Promise((resolve, reject) => {
          releaseFirst = resolve;
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      }
      return { text: 'İkinci yanıt bitti' };
    }
  );
  const chat = mgr.create({ engine: 'claude', title: 'Hızlı gönder testi' });
  const first = mgr.send({ id: chat.id, text: 'İlk uzun iş' });
  const nowRes = mgr.sendNow({ id: chat.id, text: 'Acil yeni mesaj' });
  assert.equal(nowRes.preempted, true);
  await first.done;
  await new Promise(r => setTimeout(r, 40));

  assert.equal(call, 2);
  assert.match(prompts[1], /Acil yeni mesaj/);
  assert.equal(chat.messages.at(-1).text, 'İkinci yanıt bitti');
});

test('NormalChatManager bgWait + bgAction(stop) + bgTaskCardHtml + sendButton(busy)', async () => {
  const [{ bgTaskCardHtml }, { sendButton }] = await Promise.all([
    loadInterleaved(),
    import(pathToFileURL(path.join(__dirname, '..', 'ui', 'queue.js')).href)
  ]);

  // sendButton busy iken Sıraya ekle yanında küçük Şimdi gönder ikon butonu üretir
  const busyBtn = sendButton(true, 'a1');
  assert.match(busyBtn, /send-btn-group/);
  assert.match(busyBtn, /chatSendNowBtn/);
  assert.match(busyBtn, /Sıraya ekle/);
  assert.doesNotMatch(sendButton(false, 'a1'), /chatSendNowBtn/);

  // bgTaskCardHtml arka plan kartını süre, komut çıktısı ve Durdur / Kontrol et butonlarıyla üretir
  const card = bgTaskCardHtml({
    bgWait: { label: 'assembleRelease', command: './gradlew assembleRelease', output: 'BUILD RUNNING...', since: Date.now() - 25000, tries: 1 },
    chatId: 'nc-99',
    running: false
  });
  assert.match(card, /bg-task-card is-waiting/);
  assert.match(card, /assembleRelease/);
  assert.match(card, /normalChatBgStop/);
  assert.match(card, /normalChatBgCheck/);
  assert.match(card, /BUILD RUNNING/);

  // Model arka planda bıraktığında bgWait açılır, stop denince iptal mesajıyla devam eder
  const state = { project: process.cwd(), normalChats: [] };
  const seenPrompts = [];
  let n = 0;
  const mgr = new NormalChatManager(
    () => state,
    () => {},
    async (_spec, prompt) => {
      n += 1;
      seenPrompts.push(prompt);
      if (n === 1) return { text: 'Şu an assembleRelease arka planda çalışıyor, sonucu henüz yok. Bitince sonucu yazacağım.' };
      return { text: 'İptal edildiği kaydedildi, mevcut durum özetlendi.' };
    }
  );
  const chat = mgr.create({ engine: 'claude', title: 'BG testi' });
  const r1 = mgr.send({ id: chat.id, text: 'Release derle' });
  await r1.done;
  assert.ok(chat.bgWait, 'bgWait otomatik kurulmalı');
  mgr.bgAction(chat.id, 'stop');
  await new Promise(r => setTimeout(r, 40));
  assert.equal(chat.bgWait, undefined);
  assert.equal(n, 2);
  assert.match(seenPrompts[1], /iptal etti/i);
  mgr.abortAll();
});

test('isRunnableCodeBlock & formatRichReport: terminal komut bloklarında Kopyala yanında Çalıştır butonu üretir', async () => {
  const { isRunnableCodeBlock, formatRichReport } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'chat-view.js')).href);

  assert.equal(isRunnableCodeBlock('kod', 'cd mobile-expo-2027\nnpm run release -- --version 1.0.0'), true);
  assert.equal(isRunnableCodeBlock('kod', 'cd android\n./gradlew --stop'), true);
  assert.equal(isRunnableCodeBlock('bash', 'echo merhaba'), true);
  assert.equal(isRunnableCodeBlock('js', 'const x = 1;'), false);
  assert.equal(isRunnableCodeBlock('json', '{"a":1}'), false);

  const html = formatRichReport('```\ncd android\n./gradlew --stop\n```');
  assert.match(html, /data-run-code/);
  assert.match(html, /Çalıştır/);
  assert.match(html, /data-copy-code/);

  const jsHtml = formatRichReport('```js\nconst a = 42;\n```');
  assert.doesNotMatch(jsHtml, /data-run-code/);
  assert.match(jsHtml, /data-copy-code/);
});

test('deriveAutoTodos ve bgTasksDockHtml: native todo olmasa da otomatik checklist ve Arka Plan İşlemleri dock üretir', async () => {
  const [{ deriveAutoTodos }, { bgTasksDockHtml }] = await Promise.all([
    import(pathToFileURL(path.join(__dirname, '..', 'ui', 'todos.js')).href),
    loadInterleaved()
  ]);

  const liveTodos = deriveAutoTodos([
    { kind: 'okuma', target: 'engine.cjs' },
    { kind: 'düzenleme', target: 'ui/forms.js', basePath: 'ui/forms.js' }
  ], { running: true });
  assert.equal(liveTodos.length, 3);
  assert.equal(liveTodos[0].status, 'completed');
  assert.equal(liveTodos[1].status, 'in_progress');
  assert.match(liveTodos[1].text, /forms\.js/);
  assert.equal(liveTodos[2].status, 'pending');

  const doneTodos = deriveAutoTodos([
    { kind: 'okuma', target: 'engine.cjs' },
    { kind: 'düzenleme', target: 'ui/forms.js' },
    { kind: 'test', target: 'npm test' }
  ], { running: false });
  assert.ok(doneTodos.every(t => t.status === 'completed'));

  const dock = bgTasksDockHtml([
    { id: 'bg1', kind: 'code', runId: 'r1', label: 'npm run package', command: 'npm run package', output: 'building...', since: Date.now() - 8000, waiting: false }
  ], { open: true });
  assert.match(dock, /Arka Plan İşlemleri/);
  assert.match(dock, /1 görev çalışıyor/);
  assert.match(dock, /npm run package/);
  assert.match(dock, /data-bg-stop-code="r1"/);
});

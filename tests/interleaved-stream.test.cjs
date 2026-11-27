const test = require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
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
  const state = { project: TMP_PROJECT, normalChats: [] };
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
  const nHtml = normalSummaryLiveHtml({ project: TMP_PROJECT }, nChat);
  assert.match(nHtml, /il-say-block/);
  assert.match(nHtml, /Kodlamayı bitirdim, teste geçiyorum\./);
  assert.match(nHtml, /il-step-group/);
  assert.match(nHtml, /summary-live-row/);

  const agentState = {
    project: TMP_PROJECT,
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
  const state = { project: TMP_PROJECT, normalChats: [] };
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
  const state = { project: TMP_PROJECT, normalChats: [] };
  const seenPrompts = [];
  let n = 0;
  const mgr = new NormalChatManager(
    () => state,
    () => {},
    async (_spec, prompt, _wd, _sig, onAct) => {
      n += 1;
      seenPrompts.push(prompt);
      if (n === 1) {
        onAct?.({ bgTask: { id: 'bg-rel', status: 'background', label: 'assembleRelease', command: './gradlew assembleRelease', isBackground: true } });
        return { text: 'Şu an assembleRelease arka planda çalışıyor, sonucu henüz yok. Bitince sonucu yazacağım.' };
      }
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

test('formatRichReport ve extractSummary: GFM tabloları, görev listeleri, başlıklar, alıntılar ve satır içi biçimlendirme modern HTML üretir', async () => {
  const { formatRichReport, extractSummary } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'chat-view.js')).href);

  const md = [
    '- [x] Hafıza ve bağlam oku',
    '- [~] Ekip modu kodunu incele (`office.cjs`)',
    '- [ ] Puanla ve öner',
    '',
    '## Ekip modu: 10 üzerinden 6.5',
    '',
    'Temel sağlam ama dayanıklılık eksik. [Belge](https://example.com) ve ~~eski~~ *vurgu* ile `validatePlan` kontrolü.',
    '',
    '| Alan | Puan | Durum |',
    '|---|---:|---|',
    '| Planlama | 8.5 | `validatePlan` kontrol ediyor |',
    '| Paralel yürütme | 6 | `Promise.all` kullanılıyor |',
    '',
    '> Önemli not: testler geçti.',
    '---'
  ].join('\n');

  const html = formatRichReport(md);
  assert.match(html, /class="rpt-checklist"/);
  assert.match(html, /class="rpt-task is-done"/);
  assert.match(html, /class="rpt-task is-active"/);
  assert.match(html, /class="rpt-task is-pending"/);
  assert.doesNotMatch(html, /\[x\]/);
  assert.match(html, /<div class="rpt-table-wrap"><table class="rpt-table">/);
  assert.match(html, /<th style="text-align:right">Puan<\/th>/);
  assert.match(html, /<td style="text-align:right">8\.5<\/td>/);
  assert.match(html, /<code class="msg-inline-code">validatePlan<\/code>/);
  assert.doesNotMatch(html, /\|---\|/);
  assert.match(html, /<h4 class="rpt-h rpt-h2">Ekip modu: 10 üzerinden 6\.5<\/h4>/);
  assert.match(html, /<blockquote class="rpt-quote">/);
  assert.match(html, /<hr class="rpt-hr">/);
  assert.match(html, /<a class="rpt-link" href="https:\/\/example\.com"/);
  assert.match(html, /<del class="rpt-del">eski<\/del>/);
  assert.match(html, /<em>vurgu<\/em>/);

  const sum = extractSummary(md);
  assert.equal(sum.collapsible, true);
  assert.match(sum.headline, /Ekip modu: 10 üzerinden 6\.5/);
  assert.doesNotMatch(sum.headline, /\[x\]/);
});

test('Durum paneli: Normal CLI ve Ajan oturumlarında görevlerin toplam çalışma süresini birikimli ve canlı gösterir', async () => {
  const { normalInspectorHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'normal-chat-view.js')).href);
  const { roster } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'composer.js')).href);

  const now = Date.now();
  const chat = {
    id: 'nc-dur',
    engine: 'claude',
    model: 'claude-opus-5-5',
    effort: 'medium',
    cliMode: 'full',
    messages: [
      { id: 'u1', role: 'user', text: 'Görev 1', time: now - 1500000 },
      { id: 'a1', role: 'assistant', text: 'Bitti 1', durationMs: 10 * 60 * 1000, tokens: 1200, cost: 0.1, time: now - 900000 },
      { id: 'u2', role: 'user', text: 'Görev 2', time: now - 800000 },
      { id: 'a2', role: 'assistant', text: 'Bitti 2', durationMs: 12 * 60 * 1000, tokens: 1800, cost: 0.2, time: now - 80000 }
    ]
  };
  const s = { project: 'C:\\proj', engines: { claude: { installed: true, auth: 'Bağlı', models: [] } }, normalChatRunning: [] };
  const htmlDone = normalInspectorHtml(s, chat);
  assert.match(htmlDone, /Toplam çalışma süresi/);
  assert.match(htmlDone, /22 dk 00 sn/);
  assert.match(htmlDone, /2 görev/);

  // Canlı 3. görev akarken data-total önceki 22 dakikayı taşır
  chat.messages.push({ id: 'a3', role: 'assistant', running: true, text: '', time: now - 5000, liveStatus: { since: now - 5000 } });
  s.normalChatRunning = ['nc-dur'];
  const htmlLive = normalInspectorHtml(s, chat);
  assert.match(htmlLive, /data-total="1320000"/);
  assert.match(htmlLive, /süre akıyor/);

  // Bireysel/Ekip oturumunda toplam çalışma süresi kartı
  const agentState = {
    agents: [{ id: 'ag1', name: 'Ömer', role: 'dev', engine: 'claude' }],
    roles: [{ id: 'dev', name: 'Geliştirici' }],
    teams: [],
    tasks: [{ id: 't1', target: 'ag1', status: 'Bitti' }, { id: 't2', target: 'ag1', status: 'Bitti' }],
    feed: [
      { type: 'turn-end', agent: 'ag1', task: 't1', durationMs: 10 * 60 * 1000, time: now - 500000 },
      { type: 'turn-end', agent: 'ag1', task: 't2', durationMs: 12 * 60 * 1000, time: now - 10000 }
    ],
    busy: {}
  };
  const rHtml = roster(agentState, 'ag1', new Set(), 'ozet');
  assert.match(rHtml, /Toplam çalışma/);
  assert.match(rHtml, /22 dk 00 sn/);
  assert.match(rHtml, /2 görev/);
});

test('Oturum kota tüketimi: Normal CLI ve Ekip/Bireysel Durum panelinde 5 saatlik ve Haftalık toplamları gösterir', async () => {
  const { aggregateSessionQuota, renderSessionQuotaCard } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'quota-report.js')).href);
  const { normalInspectorHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'normal-chat-view.js')).href);
  const { roster } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'composer.js')).href);

  const rep1 = {
    mode: 'normal',
    engines: [{
      engine: 'claude',
      name: 'Claude Code',
      windows: [
        { id: '5h', label: '5 saatlik', before: 10, after: 16, delta: 6, reset: false },
        { id: '7d', label: 'Haftalık', before: 20, after: 22, delta: 2, reset: false }
      ]
    }]
  };
  const rep2 = {
    mode: 'normal',
    engines: [{
      engine: 'claude',
      name: 'Claude Code',
      windows: [
        { id: '5h', label: '5 saatlik', before: 16, after: 25, delta: 9, reset: false },
        { id: '7d', label: 'Haftalık', before: 22, after: 26, delta: 4, reset: false }
      ]
    }]
  };

  const agg = aggregateSessionQuota([rep1, rep2]);
  assert.equal(agg.turnsWithQuota, 2);
  assert.equal(agg.engines[0].windows[0].totalDelta, 15);
  assert.equal(agg.engines[0].windows[0].latestAfter, 25);
  assert.equal(agg.engines[0].windows[1].totalDelta, 6);
  assert.equal(agg.engines[0].windows[1].latestAfter, 26);

  const card = renderSessionQuotaCard([rep1, rep2]);
  assert.match(card, /Oturum kota tüketimi/);
  assert.match(card, /5 saatlik/);
  assert.match(card, /\+%15/);
  assert.match(card, /Haftalık/);
  assert.match(card, /\+%6/);

  const now = Date.now();
  const ncHtml = normalInspectorHtml(
    { project: 'C:\\proj', engines: { claude: { installed: true, auth: 'Bağlı', models: [] } }, normalChatRunning: [] },
    { id: 'nc-q', engine: 'claude', model: 'claude-opus-5-5', cliMode: 'full', messages: [
      { id: 'a1', role: 'assistant', text: '1', durationMs: 60000, quotaReport: rep1, time: now - 10000 },
      { id: 'a2', role: 'assistant', text: '2', durationMs: 60000, quotaReport: rep2, time: now - 1000 }
    ] }
  );
  assert.match(ncHtml, /Oturum kota tüketimi/);
  assert.match(ncHtml, /\+%15/);
  assert.match(ncHtml, /\+%6/);

  const teamHtml = roster({
    agents: [{ id: 'a1', name: 'Ömer', role: 'dev', engine: 'claude' }],
    roles: [{ id: 'dev', name: 'Geliştirici' }],
    teams: [{ id: 't1', name: 'Ekip', members: ['a1'], lead: 'a1' }],
    tasks: [{ id: 'tk1', target: 't1', status: 'Bitti', quotaReport: rep1 }, { id: 'tk2', target: 't1', status: 'Bitti', quotaReport: rep2 }],
    feed: [],
    busy: {}
  }, 't1', new Set(), 'ozet');
  assert.match(teamHtml, /Oturum kota tüketimi/);
  assert.match(teamHtml, /\+%15/);
  assert.match(teamHtml, /ni-panel/);
  assert.match(teamHtml, /ni-stat-grid/);
});

test('liveTimelineHtml: ekip modunda ajan değişiminde ayrı il-step-group ve ara rapor üretir, basılmış üye raporunun eski adımlarını tekrar etmez', async () => {
  const { liveTimelineHtml } = await loadStepCards();
  const now = Date.now();
  const s = {
    project: TMP_PROJECT,
    running: ['t1'],
    busy: { qa: { stage: 'Test ediyor', task: 't1', since: now - 2000 } },
    live: {},
    roles: [{ id: 'lead', name: 'Takım lideri' }, { id: 'dev', name: 'Geliştirici' }, { id: 'qa', name: 'Kalite uzmanı' }],
    agents: [
      { id: 'lead', name: 'Ada', role: 'lead', engine: 'claude', color: '#86efac' },
      { id: 'dev', name: 'Mert', role: 'dev', engine: 'gemini', color: '#93c5fd' },
      { id: 'qa', name: 'Lina', role: 'qa', engine: 'codex', color: '#fde047' }
    ],
    teams: [{ id: 'team1', name: 'Stüdyo', lead: 'lead', members: ['lead', 'dev', 'qa'] }],
    tasks: [{ id: 't1', target: 'team1', session: '', title: 'Toplu silme', status: 'Yapılıyor', created: now - 20000 }],
    messages: [
      { id: 'm-dev', target: 'team1', session: '', task: 't1', who: 'dev', text: 'Üye raporu: 2 dosya güncellendi.', time: now - 10000 }
    ],
    feed: [
      // Eski üye raporundan önceki adımlar (canlı kutuda tekrarlanmamalı)
      { id: 'old1', task: 't1', agent: 'dev', type: 'tool', kind: 'yazıyor', detail: 'Edit · eski-dosya.js (+10 -2)', time: now - 15000 },
      // Yeni faz: Kalite uzmanı çalışıyor + ara güncelleme veriyor
      { id: 'n1', task: 't1', agent: 'qa', type: 'tool', kind: 'okuyor', detail: 'Read · ui/app.js', time: now - 8000 },
      { id: 'n2', task: 't1', agent: 'qa', type: 'say', detail: 'Toplu silme akışını inceledim, şimdi testleri çalıştırıyorum.', time: now - 5000 },
      { id: 'n3', task: 't1', agent: 'qa', type: 'tool', kind: 'test', detail: 'Bash · npm test', time: now - 2000 }
    ]
  };
  const html = liveTimelineHtml(s, 'team1', '');
  assert.match(html, /class="il-stream"/);
  assert.match(html, /il-step-group/);
  assert.match(html, /il-step-group[^"]*is-live/);
  assert.match(html, /il-say-block/);
  assert.match(html, /şimdi testleri çalıştırıyorum/);
  assert.match(html, /Kalite uzmanı/);
  assert.doesNotMatch(html, /eski-dosya\.js/, 'Zaten üye raporuna basılmış eski adımlar canlı akışta yinelenmemeli');
});

test('composerLiveStripHtml ve sessionRows: ekip ve bireysel çalışırken aktif ajanı ve durumunu gösterir', async () => {
  const { composerLiveStripHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'chat-view.js')).href);
  const { sessionRows } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'session-list.js')).href);

  const s = {
    teams: [{ id: 't1', name: 'Çekirdek', lead: 'a1', members: ['a1', 'a2'], memberRoles: { a1: 'lead', a2: 'dev' } }],
    roles: [{ id: 'lead', name: 'Takım Lideri' }, { id: 'dev', name: 'Geliştirici' }],
    agents: [
      { id: 'a1', name: 'Ada', engine: 'claude', role: 'lead', enabled: true },
      { id: 'a2', name: 'Mert', engine: 'codex', role: 'dev', enabled: true },
      { id: 'solo1', name: 'Ege', engine: 'gemini', role: 'dev', enabled: true }
    ],
    sessions: [],
    tasks: [
      { id: 'tk1', target: 't1', session: '', status: 'Yapılıyor', created: Date.now() },
      { id: 'tk2', target: 'solo1', session: '', status: 'Yapılıyor', created: Date.now() }
    ],
    messages: [],
    decisions: [],
    running: ['tk1', 'tk2'],
    busy: {
      a2: { task: 'tk1', stage: 'Görevi yürütüyor', since: Date.now() - 5000 },
      solo1: { task: 'tk2', stage: 'Görevi yürütüyor', since: Date.now() - 3000 }
    },
    live: {
      a2: { kind: 'yazıyor', text: 'Edit · ui/app.js (+10 -2)' },
      solo1: { kind: 'okuyor', text: 'Read · office.cjs' }
    }
  };

  const teamStrip = composerLiveStripHtml(s, 't1', '');
  assert.match(teamStrip, /Şu an çalışıyor/);
  assert.match(teamStrip, /Geliştirici/);
  assert.match(teamStrip, /Kod düzenliyor/);
  assert.match(teamStrip, /app\.js/);

  const soloStrip = composerLiveStripHtml(s, 'solo1', '');
  assert.match(soloStrip, /Ege/);
  assert.match(soloStrip, /Dosya okuyor/);
  assert.match(soloStrip, /office\.cjs/);

  const teamRows = sessionRows(s, 'team');
  assert.equal(teamRows[0].status, 'running');
  assert.equal(teamRows[0].liveText, 'Geliştirici · Kod düzenliyor');

  const soloRows = sessionRows(s, 'individual');
  assert.equal(soloRows[0].liveText, 'Ege · Dosya okuyor');
});

test('buildInterleavedSegments + groupStepsByPhase: ara not olmadan tek ana kapsül ve iç içe evre ağacı ile canlı sayaç üretir', async () => {
  const { buildInterleavedSegments, groupStepsByPhase, renderInterleavedTimelineHtml } = await loadInterleaved();
  const ev = (i, kind, file) => ({ id: 'x' + i, task: 't9', type: 'tool', kind, detail: (kind === 'yazıyor' ? 'Edit · ' : kind === 'test' ? 'Bash · node --test ' : 'Read · ') + file, time: 1000 + i * 2000 });
  const events = [];
  for (let i = 0; i < 10; i++) events.push(ev(i, 'okuyor', `r${i}.js`));
  for (let i = 10; i < 14; i++) events.push(ev(i, 'yazıyor', `w${i}.js`));
  for (let i = 14; i < 16; i++) events.push(ev(i, 'test', `t${i}.test.cjs`));

  // Araya say girmediği için dışarıda TEK ana segment oluşur
  const res = buildInterleavedSegments(events, 't9');
  assert.equal(res.hasNarration, false);
  assert.equal(res.segments.length, 1);
  assert.equal(res.segments[0].steps.length, 16);

  // İçeride kronolojik 3 evre ağacı: İnceleme (10), Düzenleme (4), Doğrulama (2)
  const phases = groupStepsByPhase(res.segments[0].steps);
  assert.deepEqual(phases.map(p => [p.phase, p.steps.length]), [
    ['inceleme', 10],
    ['düzenleme', 4],
    ['doğrulama', 2]
  ]);

  // Canlı render: tek dış kapsül + iç içe evre ağacı + akıcı <time data-since> sayaçları
  const liveHtml = renderInterleavedTimelineHtml(res.segments, { liveLastGroup: true });
  assert.equal((liveHtml.match(/class="il-step-group/g) || []).length, 1);
  assert.match(liveHtml, /class="il-phase-tree"/);
  assert.equal((liveHtml.match(/class="il-phase-group/g) || []).length, 3);
  assert.match(liveHtml, /il-step-dur is-live-dur"><time data-since="1000"/);
  assert.match(liveHtml, /il-phase-dur is-live-dur"><time data-since="/);
  assert.match(liveHtml, /trace-step-dur is-live-dur mono"><time data-since="/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const assistant = require('../assistant.cjs');
const loadMascots = () => import(pathToFileURL(path.resolve(__dirname, '../ui/assistant-mascots.js')).href);
const loadView = () => import(pathToFileURL(path.resolve(__dirname, '../ui/assistant-view.js')).href);

test('assistant.cjs sesli onay/red, oturum geçmişi, API maskeleme ve 19 aksiyon ayrıştırması doğru çalışır', () => {
  assert.equal(assistant.detectVoiceConfirmation('Başla'), true);
  assert.equal(assistant.detectVoiceConfirmation('tamam başla lütfen'), true);
  assert.equal(assistant.detectVoiceConfirmation('Görev panosuna kart aç'), false);
  assert.equal(assistant.detectVoiceRejection('İptal et'), true);
  assert.equal(assistant.detectVoiceRejection('Vazgeçtim'), true);
  assert.equal(assistant.maskKey('AIzaSyABCDEF123456'), 'AIza••••3456');
  assert.equal(assistant.API_PROVIDERS.gemini.defaultModel, 'gemini-3-flash-preview');
  const filteredGemini = assistant.filterGeminiModels([
    { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-flash-preview', displayName: 'Gemini 3 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] }
  ]);
  assert.equal(filteredGemini.length, 3);
  assert.equal(filteredGemini[0].id, 'gemini-3-flash-preview');

  // Sürekli konuşma oturumu (Ses Kaydı #1 -> kapat -> Ses Kaydı #2)
  const st = {};
  const a = assistant.ensureAssistantState(st);
  const s1 = assistant.appendSessionTurn(a, 'user', 'Merhaba nasılsın', { via: 'voice' });
  assistant.appendSessionTurn(a, 'assistant', 'İyiyim, seni dinliyorum!', { via: 'text' });
  assert.equal(s1.title, 'Ses Kaydı #1');
  assert.equal(s1.turns.length, 2);
  assistant.closeActiveSession(a);
  const s2 = assistant.appendSessionTurn(a, 'user', 'Panoya yeni kart ekle', { via: 'voice' });
  assert.equal(s2.title, 'Ses Kaydı #2');
  assert.equal(a.sessions.length, 2);

  const snap = assistant.buildAppContextSnapshot({
    project: 'C:\\proj\\katman',
    projects: [{ folder: 'C:\\proj\\katman', name: 'Katman' }],
    roles: [{ id: 'dev', name: 'Geliştirici' }, { id: 'qa', name: 'QA' }],
    agents: [{ id: 'a1', name: 'Selin', role: 'qa', engine: 'claude' }],
    teams: [],
    tasks: [{ id: 't1', title: 'Ödeme ekranı API hatası', status: 'Yapılacak' }],
    normalChats: [],
    engines: { claude: { installed: true }, gemini: { installed: true } }
  });

  // Doğal selamlama sohbet olarak dönmeli
  const greet = assistant.localHeuristicAnalyze('Merhaba nasılsın', snap);
  assert.equal(greet.intent, 'chat');
  assert.equal(greet.items.length, 0);
  assert.match(greet.reply, /Katman/);

  // Çoklu görev + çakışma uyarısı + taşıma/terminal desteği
  const plan = assistant.localHeuristicAnalyze(
    'Ya bugün çok yorgunum, hava da soğudu. Neyse görev panosuna ödeme ekranı API hatası kartı aç. Sonrasında bir tane QA ajanı oluştur, adı Selin olsun ve Claude kullansın. Bir de kartı Bitti sütununa taşı.',
    snap
  );
  assert.equal(plan.intent, 'plan');
  assert.ok(plan.items.some(i => i.action.type === 'board_task'));
  assert.ok(plan.items.some(i => i.action.type === 'create_agent' && i.action.params.name === 'Selin'));
  assert.ok(plan.items.some(i => i.action.type === 'move_task' && i.action.params.status === 'Bitti'));
  assert.ok(plan.warnings.some(w => /Selin/.test(w)));
  assert.ok(plan.warnings.some(w => /Ödeme ekranı API hatası/i.test(w)));

  const conf = assistant.localHeuristicAnalyze('Başla', snap, { pendingPlan: plan });
  assert.equal(conf.intent, 'confirm');
  const rej = assistant.localHeuristicAnalyze('Hayır iptal et', snap, { pendingPlan: plan });
  assert.equal(rej.intent, 'reject');

  // Yeni yapılacaklar listesi sorgusu, tamamlama/silme aksiyonları ve TTS metin bölme
  const snapWithTodos = assistant.buildAppContextSnapshot({
    project: 'C:\\proj\\katman',
    projects: [{ folder: 'C:\\proj\\katman', name: 'Katman' }],
    roles: [],
    agents: [],
    teams: [],
    tasks: [],
    normalChats: [],
    assistant: {
      tasks: [{ id: 'td1', title: 'Filtre kahve al', category: 'Kişisel', priority: 'medium', completed: false }]
    }
  });
  assert.equal(snapWithTodos.assistantTasks.length, 1);
  const todoAsk = assistant.localHeuristicAnalyze('Yapılacaklar listemde neler var?', snapWithTodos);
  assert.equal(todoAsk.intent, 'chat');
  assert.match(todoAsk.reply, /Filtre kahve al/);

  const todoDone = assistant.localHeuristicAnalyze('Filtre kahve işini tamamladım', snapWithTodos);
  assert.ok(todoDone.items.some(i => i.action.type === 'complete_todo'));

  // Otomatik güvenli uygulama filtresi (pano kartı silme canlı sohbette doğrudan çalışır; ajan silme/git onay ister)
  assert.equal(assistant.isSafeForAutoExec({ warnings: [], items: [{ action: { type: 'checklist_only' } }, { action: { type: 'board_task' } }, { action: { type: 'delete_task' } }] }), true);
  assert.equal(assistant.isSafeForAutoExec({ warnings: ['Çakışma var'], items: [{ action: { type: 'board_task' } }] }), false);
  assert.equal(assistant.isSafeForAutoExec({ warnings: [], items: [{ action: { type: 'delete_agent' } }] }), false);

  // Motor-model otomatik eşleştirme (boş engine + Codex modeli artık yanlış motora gitmez!)
  const engData = { codex: { installed: true, models: [{ id: 'gpt-6.2-sol' }] }, gemini: { installed: true, models: [{ id: 'gemini-4-neon-high' }] } };
  assert.deepEqual(assistant.resolveEngineAndModel('', 'gpt-6.2-sol', engData), { engine: 'codex', model: 'gpt-6.2-sol' });
  assert.deepEqual(assistant.resolveEngineAndModel('gemini', 'gpt-6.2-sol', engData), { engine: 'gemini', model: '' });
  const compact = assistant.buildCompactContext(snapWithTodos);
  assert.match(compact, /Aktif Proje: Katman/);
  assert.match(compact, /Filtre kahve al/);

  // Türkçe TTS temizleme, cümle parçalama, 8 ses karakteri ve akışlı JSON reply ayıklama
  assert.equal(assistant.TTS_VOICES.length, 8);
  assert.equal(assistant.GEMINI_VOICES.length, 8);
  assert.ok(assistant.TTS_RATES.includes('+10%'));
  assert.equal(assistant.cleanTextForTts('**Merhaba** `kod` https://example.com test!'), 'Merhaba kod test!');
  const partial = assistant.extractPartialJsonStringField('{"reply":"Merhaba kanka, hemen hallediyorum!', 'reply');
  assert.equal(partial.found, true);
  assert.equal(partial.complete, false);
  assert.equal(partial.value, 'Merhaba kanka, hemen hallediyorum!');
  const full = assistant.extractPartialJsonStringField('{"reply":"Tamamdır!","intent":"chat"}', 'reply');
  assert.equal(full.complete, true);
  assert.equal(full.value, 'Tamamdır!');
  const chunks = assistant.splitTtsChunks('Birinci cümle burada bitiyor. İkinci cümle de oldukça uzun bir açıklama içeriyor ve güzelce okunmalı. Üçüncü cümle ise son kısımda yer alıyor.', 80);
  assert.ok(chunks.length >= 2);
});

test('assistant-mascots 8 çerçevesiz 3B maskot + 6 animasyon ve assistant-view tam stüdyo + canlı sesli iletişim HTML üretir', async () => {
  const { MASCOTS, MASCOT_ANIMATIONS, renderMascotAvatar } = await loadMascots();
  const { assistantPageHtml, assistantWidgetHtml, assistantLiveOverlayHtml } = await loadView();

  assert.equal(MASCOTS.length, 8);
  assert.equal(MASCOT_ANIMATIONS.length, 6);
  for (const m of MASCOTS) {
    for (const anim of MASCOT_ANIMATIONS) {
      const svg = renderMascotAvatar(m.id, { size: 64, mood: anim.id });
      assert.match(svg, /<svg/);
      assert.match(svg, new RegExp(`is-mood-${anim.id}`));
    }
  }

  const state = {
    project: 'C:\\proj\\katman',
    projects: [{ folder: 'C:\\proj\\katman', name: 'Katman' }],
    assistantApiHints: { gemini: 'AIza••••9xQ1' },
    engines: { gemini: { installed: true, models: [{ id: 'gemini-4-neon-high', name: 'Gemini 4 Neon' }] }, claude: { installed: true, models: [] } },
    assistant: {
      mascot: 'piko',
      floatingVisible: true,
      watchActions: true,
      ttsEnabled: true,
      ttsEngine: 'edge',
      ttsVoice: 'tr-TR-EmelNeural',
      whisperModel: 'base',
      authMode: 'api',
      apiProvider: 'gemini',
      apiModel: 'gemini-2.5-flash',
      status: 'idle',
      activeSessionId: 'vs_1',
      lastReply: 'Dediklerini çıkardım (1 madde). Başlamamı istiyorsan «Başla» demen yeterli.',
      pendingPlan: {
        id: 'p1',
        summary: '1 pano kartı planlandı.',
        warnings: ['Benzer bir kart zaten mevcut.'],
        items: [{ id: 'i1', title: 'Login hatasını düzelt', category: 'Görev Panosu', priority: 'high', status: 'pending', action: { type: 'board_task', params: { title: 'Login hatasını düzelt' } } }]
      },
      tasks: [{ id: 'tk1', title: 'Testleri doğrula', category: 'Yazılım', priority: 'medium', completed: false, createdAt: Date.now(), action: { type: 'checklist_only', params: {} } }],
      sessions: [{
        id: 'vs_1', number: 1, title: 'Ses Kaydı #1', startedAt: Date.now(), updatedAt: Date.now(), closed: false,
        turns: [
          { id: 't1', role: 'user', text: 'Merhaba nasılsın', time: Date.now(), via: 'voice' },
          { id: 't2', role: 'assistant', text: 'İyiyim, seni dinliyorum!', time: Date.now(), via: 'text' }
        ]
      }]
    }
  };

  const pageHtml = assistantPageHtml(state, { dockState: 'idle', voiceCaps: { whisper: true, fasterWhisper: true, edgeTts: true } });
  assert.match(pageHtml, /Yaptıklarını İzle/);
  assert.match(pageHtml, /Sesli Yanıt/);
  assert.match(pageHtml, /API Anahtarı/);
  assert.match(pageHtml, /AIza••••9xQ1/);
  assert.match(pageHtml, /Ses Kaydı #1/);
  assert.match(pageHtml, /Merhaba nasılsın/);
  assert.match(pageHtml, /Faster-Whisper ✓ · Edge-TTS ✓/);
  assert.match(pageHtml, /data-asst="previewVoice"/);
  assert.match(pageHtml, /en-US-AvaMultilingualNeural/);
  assert.match(pageHtml, /data-asst-cfg="ttsRate"/);
  assert.match(pageHtml, /Canlı · Yerel Faster-Whisper/);
  assert.match(pageHtml, /data-asst-cfg="whisperModel"/);
  assert.match(pageHtml, /data-asst="saveVoiceSettings"/);
  assert.match(pageHtml, /name="dictationGeminiKey"/);
  const emaHtml = assistantPageHtml({ ...state, assistant: { ...state.assistant, ttsEngine: 'ema', emaVoice: 'ema:natural' } });
  assert.match(emaHtml, /data-asst-cfg="emaVoice"/);
  assert.match(emaHtml, /EMA Kadın · Doğal Türkçe/);
  assert.match(emaHtml, /data-asst="installEma"/);
  const antaliaHtml = assistantPageHtml({ ...state, assistant: { ...state.assistant, voiceEngine: 'gemini', ttsEngine: 'antalia', antaliaVoice: 'antalia:natural' } }, { voiceCaps: { ema: true, antalia: true } });
  assert.match(antaliaHtml, /Gemini 3 Flash · Direkt Ses ✓ · Antalia-2 Mini ✓/);
  assert.match(antaliaHtml, /data-asst-cfg="antaliaVoice"/);
  assert.match(antaliaHtml, /Antalia Erkek · Doğal Türkçe/);
  assert.doesNotMatch(antaliaHtml, /data-asst="installEma"/);
  const pureGeminiEmaHtml = assistantPageHtml({ ...state, assistant: { ...state.assistant, voiceEngine: 'gemini', ttsEngine: 'ema', emaVoice: 'ema:fast' } }, { voiceCaps: { ema: true, antalia: true } });
  assert.match(pureGeminiEmaHtml, /Gemini 3 Flash · Direkt Ses ✓ · EMA Lightning ✓/);
  assert.match(pureGeminiEmaHtml, /data-asst-cfg="emaVoice"/);
  assert.doesNotMatch(pureGeminiEmaHtml, /data-asst="installEma"/);
  const pureGeminiHtml = assistantPageHtml({ ...state, assistant: { ...state.assistant, voiceEngine: 'gemini', ttsEngine: 'gemini', geminiVoice: 'Kore', apiModel: 'gemini-3-flash-preview' } });
  assert.match(pureGeminiHtml, /Gemini 3 Flash · Direkt Ses ✓ · Gemini TTS/);
  assert.match(pureGeminiHtml, /data-asst-cfg="geminiVoice"/);
  assert.match(pureGeminiHtml, /data-asst-cfg="ttsEngine"/);
  assert.match(pureGeminiHtml, /data-asst-cfg="voiceEngine"/);
  assert.match(pageHtml, /data-asst="previewMood"/);

  const widgetHtml = assistantWidgetHtml(state, { open: true, dockState: 'recording', recordingSeconds: 12 });
  assert.match(widgetHtml, /data-asst-popover="drawer"/);
  assert.match(widgetHtml, /data-asst-wave="mini"/);
  assert.match(widgetHtml, /00:12/);

  const hiddenHtml = assistantWidgetHtml({ ...state, assistant: { ...state.assistant, floatingVisible: false } }, {});
  assert.equal(hiddenHtml, '');

  // Birleşik Canlı Sesli İletişim: varsayılan olarak yerinde (mini çekmece / sayfa dock), Genişlet ile isteğe bağlı tam ekran!
  assert.match(pageHtml, /Sesli İletişimi Başlat/);
  assert.match(pageHtml, /Anında Uygula/);
  const liveDockPage = assistantPageHtml(state, { liveActive: true, liveExpanded: false, livePhase: 'listening', liveHasSpoken: true, liveUserDraft: 'Merhaba kanka nasılsın' });
  assert.match(liveDockPage, /is-live-dock/);
  assert.match(liveDockPage, /data-asst="expandLiveVoice"/);
  assert.match(liveDockPage, /Merhaba kanka nasılsın/);
  const inlineLiveDrawer = assistantWidgetHtml(state, { open: true, liveActive: true, liveExpanded: false, livePhase: 'listening' });
  assert.match(inlineLiveDrawer, /asst-md-live-strip/);
  assert.match(inlineLiveDrawer, /data-asst="expandLiveVoice"/);
  assert.doesNotMatch(inlineLiveDrawer, /data-asst-live-overlay/);
  const liveHtml = assistantLiveOverlayHtml(state, { liveActive: true, liveExpanded: true, livePhase: 'listening', liveHasSpoken: true, liveUserDraft: 'Karşıma bir şey açılacak' });
  assert.match(liveHtml, /Canlı Sesli İletişim/);
  assert.match(liveHtml, /data-asst-orb/);
  assert.match(liveHtml, /data-asst="collapseLiveVoice"/);
  assert.match(liveHtml, /Karşıma bir şey açılacak/);
  assert.match(liveHtml, /data-asst="stopLiveVoice"/);
  const widgetLiveHtml = assistantWidgetHtml({ ...state, assistant: { ...state.assistant, floatingVisible: false } }, { liveActive: true, liveExpanded: true, livePhase: 'speaking' });
  assert.match(widgetLiveHtml, /data-asst-live-overlay/);
});

test('tek seferlik dikte sesi Gemini 3 Flash’a yollar, Gemini TTS yerel Python olmadan çalışır ve canlı yerel selam model çağırmaz', async t => {
  let requestCount = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requestCount++;
    if (/tts:generateContent$/.test(url)) {
      assert.equal(init.headers['x-goog-api-key'], 'test-key');
      const pcm = Buffer.alloc(160, 0).toString('base64');
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000; channels=1', data: pcm } }] } }] });
    }
    assert.match(url, /\/gemini-3-flash-preview:generateContent$/);
    assert.equal(init.headers['x-goog-api-key'], 'test-key');
    assert.doesNotMatch(url, /test-key/);
    const body = JSON.parse(init.body);
    assert.deepEqual(body.contents[0].parts[1].inlineData, { mimeType: 'audio/wav', data: 'AAAAAAAA' });
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              transcript: 'Merhaba', reply: 'Selam!', intent: 'chat', items: []
            })
          }]
        }
      }]
    });
  });
  const audioInline = { base64: 'AAAAAAAA', mimeType: 'audio/wav' };
  const plan = await assistant.analyzeRequest({ audioInline, authMode: 'subscription', engine: 'codex', appSnap: {}, apiKeys: { gemini: 'test-key' } });
  assert.equal(plan.aiSource, 'api:gemini:audio');
  assert.equal(plan.transcript, 'Merhaba');
  const ttsRes = await assistant.synthesizeSpeech({ text: 'Merhaba kanka', engine: 'gemini', geminiVoice: 'Kore', geminiApiKey: 'test-key' });
  assert.equal(ttsRes.provider, 'gemini');
  assert.equal(ttsRes.mimeType, 'audio/wav');
  assert.equal(Buffer.from(ttsRes.base64, 'base64').subarray(0, 4).toString('ascii'), 'RIFF');
  await assert.rejects(assistant.analyzeRequest({ audioInline, appSnap: {} }), /Gemini API anahtarı/);
  const live = await assistant.analyzeRequest({ text: 'Merhaba!', appSnap: {}, liveMode: true });
  assert.equal(live.aiSource, 'local');
  assert.equal(requestCount, 2);
});

test('Gemini 3 Flash HTTP 503 yoğunluk hatası verdiğinde otomatik yedek Gemini Flash modeline geçer', async t => {
  const triedUrls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    triedUrls.push(String(url));
    if (triedUrls.length === 1) {
      return new Response(JSON.stringify({ error: { code: 503, message: 'high demand' } }), { status: 503 });
    }
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              transcript: 'Deneme', reply: 'Sorunsuz yanıtladım!', intent: 'chat', items: []
            })
          }]
        }
      }]
    });
  });
  const plan = await assistant.analyzeRequest({
    audioInline: { base64: 'AAAAAAAA', mimeType: 'audio/wav' },
    authMode: 'api',
    apiProvider: 'gemini',
    apiModel: 'gemini-3-flash-preview',
    appSnap: {},
    apiKeys: { gemini: 'test-key' }
  });
  assert.equal(triedUrls.length, 2);
  assert.match(triedUrls[0], /gemini-3-flash-preview/);
  assert.match(triedUrls[1], /gemini-3\.1-flash-lite-preview/);
  assert.equal(plan.reply, 'Sorunsuz yanıtladım!');
});

test('canlı abonelik turu seslendirilecek ilk cümleyi model tamamlanmadan aktarır', async () => {
  const events = [];
  const result = await assistant.analyzeRequest({
    text: 'Bana bir kısa hikâye anlat',
    engine: 'codex',
    engineData: { codex: { installed: true } },
    liveMode: true,
    appSnap: {},
    onStream: event => events.push(event),
    runLiveModel: async (engine, _model, _prompt, push) => {
      assert.equal(engine, 'codex');
      const beginning = '{"reply":"Bir zamanlar küçük bir köy varmış. ';
      push(beginning);
      assert.equal(events[0].sentence, 'Bir zamanlar küçük bir köy varmış.');
      const end = 'Herkes orada dostmuş.","intent":"chat","items":[]}';
      push(end);
      return beginning + end;
    },
  });
  assert.equal(result.aiSource, 'live:codex');
  assert.match(result.reply, /Herkes orada dostmuş/);
});

test('Codex canlı oturumu iki tur için aynı süreç ve thread kullanır', async t => {
  const childProcess = require('node:child_process');
  const { EventEmitter } = require('node:events');
  const { PassThrough, Writable } = require('node:stream');
  const engines = require('../engine.cjs');
  const events = [];
  t.mock.method(engines, 'resolveTool', () => ({ file: 'codex.exe', args: [] }));
  t.mock.method(childProcess, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null });
    const write = msg => child.stdout.write(JSON.stringify(msg) + '\n');
    child.stdin = new Writable({
      write(chunk, _encoding, done) {
        const msg = JSON.parse(chunk.toString());
        events.push(msg);
        queueMicrotask(() => {
          if (msg.method === 'initialize') write({ id: msg.id, result: {} });
          if (msg.method === 'thread/start') write({ id: msg.id, result: { thread: { id: 'thread-1' } } });
          if (msg.method === 'turn/start') {
            const turn = { id: 'turn-' + msg.id, status: 'completed' };
            write({ id: msg.id, result: { turn } });
            write({ method: 'item/agentMessage/delta', params: { turnId: turn.id, delta: 'Yanıt' } });
            write({ method: 'turn/completed', params: { turn } });
          }
        });
        done();
      }
    });
    return child;
  });
  const modPath = require.resolve('../assistant-session.cjs');
  delete require.cache[modPath];
  const { openAssistantSession, closeAssistantSession } = require(modPath);
  t.after(() => { closeAssistantSession(); delete require.cache[modPath]; });
  const session = openAssistantSession('codex', '', 'test');
  const signal = new AbortController().signal;
  assert.equal(await session.run('İlk', null, signal), 'Yanıt');
  assert.equal(openAssistantSession('codex', '', 'test'), session);
  assert.equal(await session.run('İkinci', null, signal), 'Yanıt');
  assert.equal(events.filter(msg => msg.method === 'thread/start').length, 1);
  assert.deepEqual(events.filter(msg => msg.method === 'turn/start').map(msg => msg.params.threadId), ['thread-1', 'thread-1']);
});

test('Codex ve Claude ön hazırlık (assistantLiveStart) ile ilk/ikinci istek aynı oturumu kullanır, model değişince yeni oturum açılır', async t => {
  const childProcess = require('node:child_process');
  const engineMod = require('../engine.cjs');
  const { EventEmitter } = require('node:events');
  const { PassThrough, Writable } = require('node:stream');

  t.mock.method(engineMod, 'resolveTool', eng => ({ file: eng, args: [] }));
  let spawnCount = 0;
  const spawnedArgs = [];
  const codexEvents = [];
  const claudePrompts = [];

  t.mock.method(childProcess, 'spawn', (file, args) => {
    spawnCount++;
    spawnedArgs.push({ file, args: [...args] });
    const child = new EventEmitter();
    child.pid = 5000 + spawnCount;
    child.exitCode = null;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => { child.exitCode = 0; child.emit('exit', 0); };
    const write = obj => child.stdout.write(JSON.stringify(obj) + '\n');
    const isCodex = file === 'codex';
    child.stdin = new Writable({
      write(chunk, _enc, done) {
        const msg = JSON.parse(chunk.toString());
        if (isCodex) {
          codexEvents.push(msg);
          queueMicrotask(() => {
            if (msg.method === 'initialize') write({ id: msg.id, result: {} });
            if (msg.method === 'thread/start') write({ id: msg.id, result: { thread: { id: 'codex-t-' + spawnCount } } });
            if (msg.method === 'turn/start') {
              const turn = { id: 'turn-' + msg.id, status: 'completed' };
              const reply = JSON.stringify({ reply: 'Codex tamam', intent: 'chat', items: [] });
              write({ id: msg.id, result: { turn } });
              write({ method: 'item/agentMessage/delta', params: { turnId: turn.id, delta: reply } });
              write({ method: 'turn/completed', params: { turn } });
            }
          });
        } else {
          claudePrompts.push(msg);
          queueMicrotask(() => {
            const reply = JSON.stringify({ reply: 'Claude tamam', intent: 'chat', items: [] });
            write({ type: 'system', subtype: 'init' });
            write({ type: 'stream_event', event: { delta: { type: 'text_delta', text: reply } } });
            write({ type: 'result', is_error: false, result: reply });
          });
        }
        done();
      }
    });
    return child;
  });

  const modPath = require.resolve('../assistant-session.cjs');
  delete require.cache[modPath];
  const { openAssistantSession, closeAssistantSession } = require(modPath);
  t.after(() => { closeAssistantSession(); delete require.cache[modPath]; });

  const sysPrompt = assistant.buildLiveSystemPrompt();
  const snap1 = assistant.buildAppContextSnapshot({ currentPage: 'office', project: 'C:\\proj', agents: [], teams: [], tasks: [] });
  const snap2 = assistant.buildAppContextSnapshot({ currentPage: 'tasks', project: 'C:\\proj', agents: [], teams: [], tasks: [{ id: '1', title: 'Yeni iş', status: 'Yapılacak' }] });
  const engineData = {
    codex: { installed: true, models: [{ id: 'gpt-5.4' }, { id: 'gpt-6.2' }] },
    claude: { installed: true, models: [{ id: 'claude-sonnet-4-6' }, { id: 'claude-opus-5-5' }] }
  };
  const signal = new AbortController().signal;
  const runLiveModel = (eng, mod, prompt, onDelta, liveOpts = {}) =>
    openAssistantSession(eng, mod, 'C:\\proj', { systemPrompt: liveOpts?.systemPrompt || assistant.buildLiveSystemPrompt() })
      .run(prompt, onDelta, signal, { outputSchema: liveOpts?.outputSchema || null });

  // 1) CODEX: Ön hazırlık -> İlk istek (aynı oturum!) -> İkinci istek (aynı oturum, güncel ekran!) -> Model değişimi (yeni oturum!)
  const preCodex = openAssistantSession('codex', 'gpt-5.4', 'C:\\proj', { systemPrompt: sysPrompt });
  await preCodex.ready;
  assert.equal(spawnCount, 1);

  const rC1 = await assistant.analyzeRequest({
    text: 'Ofiste neler oluyor?', appSnap: snap1, liveMode: true, autoExecute: true,
    authMode: 'subscription', engine: 'codex', model: 'gpt-5.4', engineData, runLiveModel, signal
  });
  assert.equal(rC1.reply, 'Codex tamam');
  assert.equal(spawnCount, 1, 'Codex ilk istekte ikinci oturum açmamalı');

  const rC2 = await assistant.analyzeRequest({
    text: 'Görev panosunda kaç iş var?', appSnap: snap2, liveMode: true, autoExecute: false,
    authMode: 'subscription', engine: 'codex', model: 'gpt-5.4', engineData, runLiveModel, signal
  });
  assert.equal(rC2.reply, 'Codex tamam');
  assert.equal(spawnCount, 1, 'Codex ikinci istekte ve mod değişiminde oturumu yeniden açmamalı');
  assert.match(codexEvents.filter(e => e.method === 'turn/start')[1].params.input[0].text, /Yeni iş/);

  await assistant.analyzeRequest({
    text: 'Yeni modelle sor', appSnap: snap2, liveMode: true, autoExecute: true,
    authMode: 'subscription', engine: 'codex', model: 'gpt-6.2', engineData, runLiveModel, signal
  });
  assert.equal(spawnCount, 2, 'Codex model değişince yeni oturum açmalı');

  // 2) CLAUDE: Ön hazırlık -> İlk istek (aynı oturum!) -> İkinci istek (aynı oturum!) -> Model değişimi (yeni oturum!)
  const preClaude = openAssistantSession('claude', 'claude-sonnet-4-6', 'C:\\proj', { systemPrompt: sysPrompt });
  await preClaude.ready;
  assert.equal(spawnCount, 3);

  const rCl1 = await assistant.analyzeRequest({
    text: 'Ekranda ne var?', appSnap: snap1, liveMode: true, autoExecute: true,
    authMode: 'subscription', engine: 'claude', model: 'claude-sonnet-4-6', engineData, runLiveModel, signal
  });
  assert.equal(rCl1.reply, 'Claude tamam');
  assert.equal(spawnCount, 3, 'Claude ilk istekte ikinci oturum açmamalı');

  const rCl2 = await assistant.analyzeRequest({
    text: 'Şimdi görev panosuna bak', appSnap: snap2, liveMode: true, autoExecute: true,
    authMode: 'subscription', engine: 'claude', model: 'claude-sonnet-4-6', engineData, runLiveModel, signal
  });
  assert.equal(rCl2.reply, 'Claude tamam');
  assert.equal(spawnCount, 3, 'Claude ikinci istekte oturumu yeniden açmamalı');
  assert.match(claudePrompts[1].message.content, /Yeni iş/);

  await assistant.analyzeRequest({
    text: 'Opus ile yanıtla', appSnap: snap2, liveMode: true, autoExecute: true,
    authMode: 'subscription', engine: 'claude', model: 'claude-opus-5-5', engineData, runLiveModel, signal
  });
  assert.equal(spawnCount, 4, 'Claude model değişince yeni oturum açmalı');
  assert.ok(spawnedArgs[3].args.includes('claude-opus-5-5'));
});

test('15 sayfalık tam Katman farkındalığı, canlı motor kota özeti, watchSpeed ve Gemini TTS 400/429 koruması çalışır', async t => {
  // Yeni aksiyon tipleri ve 3 kademeli izleme hızı
  assert.deepEqual(assistant.WATCH_SPEEDS, ['very_slow', 'medium', 'fast']);
  for (const actType of ['todos_to_board', 'create_normal_chat', 'replay_splash', 'office_control', 'open_file', 'open_memory', 'open_notebook', 'refresh_quotas', 'click_ui', 'approve_decision', 'answer_decision', 'run_operation']) {
    assert.ok(assistant.ACTION_TYPES.has(actType), `Eksik aksiyon tipi: ${actType}`);
    assert.ok(assistant.ACTION_LABELS[actType], `Eksik aksiyon etiketi: ${actType}`);
  }
  const freshState = assistant.ensureAssistantState({});
  assert.equal(freshState.watchSpeed, 'medium');

  // Canlı motor kotaları, raporlar, kararlar, notlar, hafıza ve işlemler snapshot + kompakt bağlama eksiksiz yansır
  const fullSnap = assistant.buildAppContextSnapshot({
    appVersion: '1.5.2',
    currentPage: 'motors',
    project: 'C:\\proj\\katman',
    projects: [{ folder: 'C:\\proj\\katman', name: 'Katman', operations: [{ id: 'op1', name: 'Dev Server', command: 'npm run dev' }] }],
    floors: ['Stüdyo', 'Ar-Ge'],
    roles: [{ id: 'dev', name: 'Geliştirici' }],
    agents: [{ id: 'a1', name: 'Deniz', role: 'dev', engine: 'codex', model: 'gpt-5.4', effort: 'medium', enabled: true }],
    usage: { a1: { tokens: 12400, turns: 4 } },
    teams: [{ id: 'tm1', name: 'Çekirdek', lead: 'a1', members: ['a1'] }],
    tasks: [{ id: 't1', title: 'Ödeme akışı', status: 'Yapılacak' }],
    todoPlanner: { tasks: [{ id: 'td1', title: 'Header düzelt', priority: 'high', category: 'Yazılım', completed: false }] },
    reports: [{ id: 'r1', title: 'Build Raporu', summary: 'Tüm testler geçti' }],
    decisions: [{ id: 'd1', title: 'Plan onayı', status: 'Onay bekliyor', kind: 'plan' }],
    notebook: [{ id: 'n1', title: 'Mimari Not' }],
    memoryInfo: { active: true, count: 5, titles: ['API kararları'] },
    engines: {
      codex: {
        installed: true,
        auth: 'Giriş yapıldı',
        models: [{ id: 'gpt-5.4' }],
        observedQuota: {
          primary: { usedPercent: 32, windowDurationMins: 300 },
          secondary: { usedPercent: 18, windowDurationMins: 10080 }
        }
      },
      claude: {
        installed: true,
        auth: 'Giriş yapıldı',
        models: [{ id: 'claude-sonnet-4-6' }],
        observedQuota: {
          primary: { usedPercent: 64, windowDurationMins: 300 }
        }
      }
    },
    topFiles: ['main.cjs', 'assistant.cjs', 'package.json']
  });
  assert.equal(fullSnap.currentPage, 'motors');
  assert.equal(fullSnap.enginesInfo.codex.primaryUsedPct, 32);
  assert.equal(fullSnap.enginesInfo.codex.secondaryUsedPct, 18);
  assert.equal(fullSnap.enginesInfo.claude.primaryUsedPct, 64);
  assert.equal(fullSnap.assistantTasks.length, 1);
  assert.equal(fullSnap.operations.length, 1);
  const compactCtx = assistant.buildCompactContext(fullSnap);
  assert.match(compactCtx, /Açık Sayfa: motors/);
  assert.match(compactCtx, /codex\(Giriş yapıldı \| 5saat:%32 kul, hafta:%18 kul/);
  assert.match(compactCtx, /claude\(Giriş yapıldı \| 5saat:%64 kul/);
  assert.match(compactCtx, /Header düzelt/);
  assert.match(compactCtx, /Dev Server/);
  assert.match(compactCtx, /Proje Hafızası: Aktif \(5 not/);

  // UI'da El Hızı (watchSpeed) seçicisi görünür
  const { assistantPageHtml, assistantLiveOverlayHtml } = await loadView();
  const uiState = { project: 'C:\\proj\\katman', projects: [], engines: {}, assistant: { watchActions: true, watchSpeed: 'very_slow', sessions: [], tasks: [] } };
  const pg = assistantPageHtml(uiState, {});
  assert.match(pg, /data-asst-cfg="watchSpeed"/);
  assert.match(pg, /value="very_slow" selected/);
  const ov = assistantLiveOverlayHtml(uiState, { liveActive: true, liveExpanded: true });
  assert.match(ov, /data-asst-cfg="watchSpeed"/);

  // Gemini TTS HTTP 400 "Model tried to generate text" geldiğinde verbatim yeniden denemeyle kurtarır
  let ttsCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    ttsCalls++;
    if (ttsCalls === 1) {
      const body = JSON.parse(init.body);
      assert.match(body.contents[0].parts[0].text, /kelimesi kelimesine/i);
      return new Response(JSON.stringify({ error: { code: 400, message: 'Model tried to generate text, but it should only be used for TTS' } }), { status: 400 });
    }
    const pcm = Buffer.alloc(160, 0).toString('base64');
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000; channels=1', data: pcm } }] } }] });
  });
  const recovered = await assistant.synthesizeSpeech({ text: 'Sence bugün ne yapalım?', engine: 'gemini', geminiVoice: 'Zephyr', geminiApiKey: 'test-key' });
  assert.equal(recovered.provider, 'gemini');
  assert.equal(ttsCalls, 2);
});

test('canlı arayüz okuması, 12+ işlem görünürlüğü, çıktı özetleme ve tekrarsız geçmiş zaman kapanış çalışır', async () => {
  // 15+ işlem kırpılmadan durum ve komut bilgisiyle bağlama aktarılır
  const ops = Array.from({ length: 18 }, (_, i) => ({
    id: `op${i + 1}`,
    name: `İşlem ${i + 1}`,
    command: `npm run task-${i + 1}`
  }));
  const snap = assistant.buildAppContextSnapshot({
    currentPage: 'operations',
    project: 'C:\\proj\\katman',
    projects: [{ folder: 'C:\\proj\\katman', name: 'Katman', operations: ops }],
    terminals: [{ id: 'op-op2', label: 'İşlem · İşlem 2', closed: true, exitCode: 0, outputTail: 'pass 7 fail 0' }],
    operationOutputs: { op2: 'pass 7 fail 0' },
    liveUi: {
      page: 'operations',
      crumb: 'İşlemler',
      modalOpen: false,
      activeTabs: ['Tümü 18'],
      statusPills: ['18 işlem', 'Hazır'],
      details: {
        kind: 'operations',
        count: 2,
        items: [
          { id: 'op1', name: 'İşlem 1', command: 'npm run task-1', state: 'Hazır', buttons: ['Çalıştır'] },
          { id: 'op2', name: 'İşlem 2', command: 'npm run task-2', state: 'Tamamlandı', buttons: ['Çalıştır', 'Terminal'], logTail: 'pass 7 fail 0' }
        ]
      },
      controls: [{ label: 'Çalıştır', action: 'opStart', card: 'İşlem 1' }]
    }
  });
  assert.equal(snap.operations.length, 18);
  assert.equal(snap.operations[1].state, 'Tamamlandı');
  const ctx = assistant.buildCompactContext(snap);
  assert.match(ctx, /İşlemler\(18\):/);
  assert.match(ctx, /İşlem 18 `npm run task-18`/);
  assert.match(ctx, /CANLI EKRAN ARAYÜZÜ:/);
  assert.match(ctx, /Ekrandaki İşlem Kartları\(2\):/);
  assert.match(ctx, /İşlem 1>Çalıştır\[opStart\]/);

  // İşlem çalıştır + bitince oku ayrıştırması ve güvenli otomatik yürütme
  const opPlan = assistant.localHeuristicAnalyze('İşlemler sayfasında İşlem 2 işlemini çalıştır, bitince sonucunu oku', snap);
  assert.ok(opPlan.items.some(i => i.action.type === 'run_operation' && i.action.params.nameQuery === 'İşlem 2' && i.action.params.waitForResult === true));
  assert.equal(assistant.isSafeForAutoExec(opPlan), true);
  assert.equal(assistant.isSafeForAutoExec({ warnings: [], items: [{ action: { type: 'run_terminal', params: { command: 'npm test' } } }] }), true);
  assert.equal(assistant.isSafeForAutoExec({ warnings: [], items: [{ action: { type: 'run_terminal', params: { command: 'rm -rf /tmp/x' } } }] }), false);
  assert.equal(assistant.isDangerousTerminalCommand('git reset --hard HEAD'), true);

  // Komut/işlem çıktı özetleme
  const okSum = assistant.summarizeCommandOutput('Testler', { completed: true, exitCode: 0, output: 'ℹ tests 7\nℹ pass 7\nℹ fail 0' });
  assert.match(okSum, /başarıyla tamamlandı/);
  assert.match(okSum, /7 geçti, 0 başarısız/);

  const errSum = assistant.summarizeCommandOutput('Derleme', { completed: true, exitCode: 1, output: 'TypeError: x is not defined' });
  assert.match(errSum, /hata kodu 1/);
  assert.match(errSum, /TypeError/);

  const srvSum = assistant.summarizeCommandOutput('Dev Server', { completed: false, stillRunning: true, exitCode: null, output: 'ready in 200ms\nLocal: http://localhost:3000/' });
  assert.match(srvSum, /çalışmaya devam ediyor/);
  assert.match(srvSum, /localhost:3000/);

  // buildCompletionReply asla şimdiki zamanlı "yapıyorum" cümlesini tekrarlamaz, geçmiş zamanla bitişi söyler
  const doneReply = assistant.buildCompletionReply(
    [{ title: 'Yeni kart', status: 'done', resultMessage: 'Görev panosundaki "Yapılacak" sütununa "Ödeme hatası" kartını oluşturdum ve kaydettim.', action: { type: 'board_task' } }],
    'Tamam, görev panosuna yeni kartı hemen oluşturuyorum.'
  );
  assert.doesNotMatch(doneReply, /oluşturuyorum/i);
  assert.match(doneReply, /oluşturdum ve kaydettim/);

  // Yalnızca sayfa geçişinde sorunun cevabını korur
  const navAnswer = assistant.buildCompletionReply(
    [{ title: 'Araçlar', status: 'done', resultMessage: 'Araçlar sayfasını açtım.', action: { type: 'navigate' } }],
    'Araçlar sayfasında Codex yüzde 32, Claude yüzde 64 kullanılmış.'
  );
  assert.match(navAnswer, /yüzde 32/);

  // Yeni çıktı okuma aksiyonları kayıtlı olmalı
  assert.ok(assistant.ACTION_TYPES.has('read_operation_output'));
  assert.ok(assistant.ACTION_TYPES.has('read_terminal_output'));
});

test('3 kademeli Yaptıklarını İzle modu (Kapalı/Normal/Detaylı), tüm sayfa form/proje/sohbet aksiyonları ve açılır izleme menüsü çalışır', async () => {
  const { assistantPageHtml, assistantLiveOverlayHtml } = await loadView();
  assert.deepEqual(assistant.WATCH_MODES, ['off', 'normal', 'detailed']);

  // Eski watchActions boolean -> watchMode geçişi ve senkronizasyon
  const s1 = { assistant: { watchActions: false } };
  assistant.ensureAssistantState(s1);
  assert.equal(s1.assistant.watchMode, 'off');
  assert.equal(s1.assistant.watchActions, false);

  const s2 = { assistant: { watchMode: 'detailed' } };
  assistant.ensureAssistantState(s2);
  assert.equal(s2.assistant.watchMode, 'detailed');
  assert.equal(s2.assistant.watchActions, true);

  // Açılır 3 modlu izleme menüsü HTML (sayfa üst bar + canlı sahne)
  const baseState = {
    project: 'C:\\proj\\katman',
    projects: [{ id: 'p1', name: 'Katman', folder: 'C:\\proj\\katman' }, { id: 'p2', name: 'Test', folder: 'C:\\proj\\test' }],
    engines: { gemini: { installed: true, models: [] } },
    assistant: { ...assistant.defaultAssistantState(), watchMode: 'detailed' }
  };
  const closedMenuHtml = assistantPageHtml(baseState, { watchMenuOpen: '' });
  assert.match(closedMenuHtml, /Yaptıklarını İzle: Detaylı/);
  assert.match(closedMenuHtml, /data-asst="toggleWatchMenu"/);
  assert.doesNotMatch(closedMenuHtml, /asst-watch-pop/);

  const openMenuHtml = assistantPageHtml(baseState, { watchMenuOpen: 'page' });
  assert.match(openMenuHtml, /asst-watch-pop/);
  assert.match(openMenuHtml, /data-asst="setWatchMode" data-val="off"/);
  assert.match(openMenuHtml, /data-asst="setWatchMode" data-val="normal"/);
  assert.match(openMenuHtml, /data-asst="setWatchMode" data-val="detailed"/);

  const liveMenuHtml = assistantLiveOverlayHtml(baseState, { liveActive: true, liveExpanded: true, watchMenuOpen: 'live' });
  assert.match(liveMenuHtml, /Yaptıklarını İzle: Detaylı/);
  assert.match(liveMenuHtml, /asst-watch-pop/);

  // Yeni aksiyonlar ve yerel ayrıştırıcı testleri
  for (const t of ['remove_project', 'add_project', 'rename_session', 'fill_ui', 'close_modal']) {
    assert.ok(assistant.ACTION_TYPES.has(t), `${t} kayıtlı olmalı`);
  }
  const snap = assistant.buildAppContextSnapshot({
    ...baseState,
    agents: [],
    teams: [],
    roles: [],
    tasks: [],
    normalChats: [{ id: 'nc1', title: 'Yeni sohbet', engine: 'claude' }],
    liveUi: {
      page: 'agents',
      crumb: 'Takımlar · Ajanlar · Roller',
      modalOpen: true,
      modal: {
        title: 'Ajan oluştur',
        submitLabel: 'Oluştur',
        tabs: [{ label: 'Profil & Rol', action: 'profile', active: true }],
        inputs: [{ name: 'name', type: 'text', label: 'Ajan adı', value: 'Atlas' }],
        controls: [{ label: 'Oluştur', action: '' }]
      },
      details: { kind: 'projects', count: 2, items: [{ id: 'p2', name: 'Test', current: false, buttons: ['Aç', 'Düzenle', 'Kaldır'] }] },
      controls: []
    }
  });
  const ctx = assistant.buildCompactContext(snap);
  assert.match(ctx, /Modal Alanları: Ajan adı\(name=name, type=text, değer=Atlas\)/);
  assert.match(ctx, /Modal Sekmeleri: Profil & Rol\[profile\]\*/);
  assert.match(ctx, /Çalışma Alanı Projeleri\(2\):/);

  const rmPlan = assistant.localHeuristicAnalyze('Çalışma alanındaki test projesini kaldır', snap);
  assert.ok(rmPlan.items.some(i => i.action.type === 'remove_project' && /test/i.test(i.action.params.projectName)));
  assert.equal(assistant.isSafeForAutoExec(rmPlan), true);

  const addProjPlan = assistant.localHeuristicAnalyze('Proje ekle penceresini aç ve adını DemoApp yaz', snap);
  assert.ok(addProjPlan.items.some(i => i.action.type === 'add_project' && i.action.params.name === 'DemoApp' && i.action.params.openOnly === true));

  const agentModalPlan = assistant.localHeuristicAnalyze('Ajan oluştur penceresini aç ve adına Atlas ver', snap);
  assert.ok(agentModalPlan.items.some(i => i.action.type === 'fill_ui' && i.action.params.page === 'agents' && i.action.params.submit === false && i.action.params.fields?.[0]?.value === 'Atlas'));

  const chatRenamePlan = assistant.localHeuristicAnalyze('Sohbetler alanına gir, yeni butonuna bas ve oluşan yeni sohbetin adını Ben Katman Asistanıyım yaz', snap);
  assert.ok(chatRenamePlan.items.some(i => i.action.type === 'create_normal_chat' && i.action.params.title === 'Ben Katman Asistanıyım'));
});

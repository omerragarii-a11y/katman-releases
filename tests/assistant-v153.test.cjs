const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assistant = require('../assistant.cjs');

async function loadEsm(rel) {
  return import(pathToFileURL(path.resolve(__dirname, '..', rel)).href);
}

test('v1.5.3 sesli uyku / kendini kapatma komutları doğru algılanır ve görev komutlarıyla karışmaz', () => {
  for (const phrase of [
    'Tamam doktor teşekkür ederim, görüşürüz',
    'Tamamdır, uyuyabilirsin',
    'Uyu',
    'Kendini kapatabilirsin',
    'Durdurabilirsin kendini',
    'Şimdilik bu kadar, görüşürüz',
    'Sesli iletişimi kapat',
    'Hoşça kal'
  ]) {
    assert.equal(assistant.detectVoiceSleep(phrase), true, `Uyku algılanmalı: ${phrase}`);
  }
  for (const phrase of [
    'Teşekkür ederim, şimdi görev panosuna yeni kart ekle',
    'Tamam şimdi ajan oluştur',
    'YouTube aç',
    'Merhaba nasılsın'
  ]) {
    assert.equal(assistant.detectVoiceSleep(phrase), false, `Uyku algılanmamalı: ${phrase}`);
  }

  const snap = assistant.buildAppContextSnapshot({ project: 'C:\\proj', tasks: [], agents: [], teams: [], roles: [], assistant: assistant.defaultAssistantState() });
  const plan = assistant.localHeuristicAnalyze('Tamamdır, uyuyabilirsin', snap);
  assert.equal(plan.intent, 'sleep');
  assert.equal(plan.shouldSleep, true);
  assert.equal(plan.items.length, 0);
});

test('v1.5.3 seçili maskot yalnızca Hey ve Uyan ifadeleriyle uyanır', () => {
  const defWake = assistant.defaultWakeConfig();
  assert.equal(defWake.enabled, false);
  assert.equal(assistant.normalizeWakeConfig({ engine: 'hybrid', enabled: true }).engine, 'stt');
  for (const mascot of ['Luma', 'Zuzu', 'Piko', 'Momo', 'Kibo', 'Mira', 'Nova', 'Taktik']) {
    const options = { mascot: mascot.toLowerCase() };
    const phrases = [`Hey ${mascot}`, `Uyan ${mascot}`];
    assert.deepEqual(assistant.buildMascotWakePhrases(options.mascot).phrases, phrases);
    for (const phrase of phrases) {
      assert.deepEqual(assistant.matchesWakePhrase(`${phrase}!`, options), { matched: true, phrase });
    }
    for (const rejected of [mascot, `Merhaba ${mascot}`, `Hey ${mascot}lar`, 'Hey Asistan', 'Hey Jarvis', 'Hey Doktor']) {
      assert.equal(assistant.matchesWakePhrase(rejected, { ...options, customPhrase: 'Hey Doktor' }).matched, false);
    }
  }
  assert.equal(assistant.matchesWakePhrase('hey loma').phrase, 'Hey Luma');
  assert.equal(assistant.matchesWakePhrase('Uyan Luma', { mascot: 'mira' }).matched, false);
});

test('seçili maskotun kısa uyku komutu modeli ve eylemleri atlar', async () => {
  const appSnap = { mascotId: 'luma' };
  const runLiveModel = () => { throw Error('Uyku komutu modeli çağırmamalı'); };
  for (const text of ['Luma, uyu.', 'Luma kapan!', 'Loma, uyu']) {
    const plan = await assistant.analyzeRequest({ text, liveMode: true, appSnap, runLiveModel });
    assert.equal(plan.directSleep, true);
    assert.equal(plan.aiSource, 'local');
    assert.deepEqual(plan.items, []);
  }
  const wrongMaskot = await assistant.analyzeRequest({ text: 'Mira kapan', liveMode: true, appSnap, runLiveModel });
  assert.equal(wrongMaskot.intent, 'chat');
  assert.equal(assistant.getMascotSleepTarget('Luma uyu ve kart ekle'), '');

  const parsed = { intent: 'plan', transcript: 'Luma, kapan', items: [{ title: 'Kart aç', action: { type: 'board_task' } }] };
  const fromAudio = assistant.normalizeAiPlan(parsed, '', appSnap, { liveMode: true });
  assert.equal(fromAudio.directSleep, true);
  assert.deepEqual(fromAudio.items, []);
});

test('v1.5.3 program dışı çalışma izin kapısı, özel URL listesi ve kapalı özellik uyarıları doğru çalışır', () => {
  const ecOff = assistant.defaultExternalControl();
  assert.equal(ecOff.enabled, false);
  assert.equal(ecOff.capabilities.lockScreen, false);

  // Program dışı kapalıyken akıllı uyarı dönmeli
  const deniedAll = assistant.checkExternalPermission(ecOff, 'ext_open_website', { siteQuery: 'youtube' });
  assert.equal(deniedAll.allowed, false);
  assert.equal(deniedAll.code, 'external_disabled');
  assert.match(deniedAll.reason, /Program Dışı Çalışabilsin/i);

  // Program dışı açık ama ekran kilitleme kapalı
  const ecOn = assistant.normalizeExternalControl({
    ...ecOff,
    enabled: true,
    allowedSites: [
      ...ecOff.allowedSites,
      { id: 'site_trt', name: 'TRT', url: 'https://www.trtizle.com', enabled: true },
      { id: 'site_off', name: 'Netflix', url: 'https://netflix.com', enabled: false }
    ]
  });
  const lockDenied = assistant.checkExternalPermission(ecOn, 'ext_lock_screen', {});
  assert.equal(lockDenied.allowed, false);
  assert.equal(lockDenied.code, 'capability_disabled');
  assert.match(lockDenied.reason, /Ekranı Kilitleme.*kapalı/i);

  // İzinli ve açık site
  const trtOk = assistant.checkExternalPermission(ecOn, 'ext_open_website', { siteQuery: 'TRT' });
  assert.equal(trtOk.allowed, true);
  assert.equal(trtOk.resolvedUrl, 'https://www.trtizle.com/');

  // Listede kapalı site
  const netflixOff = assistant.checkExternalPermission(ecOn, 'ext_open_website', { siteQuery: 'Netflix' });
  assert.equal(netflixOff.allowed, false);
  assert.equal(netflixOff.code, 'site_disabled');

  // Listede olmayan site (allowAnyWebsite=false -> reddet, true -> kabul et)
  const unlistedNo = assistant.checkExternalPermission(ecOn, 'ext_open_website', { siteQuery: 'example.org' });
  assert.equal(unlistedNo.allowed, false);
  assert.equal(unlistedNo.code, 'site_not_listed');

  const ecFree = assistant.normalizeExternalControl({ ...ecOn, allowAnyWebsite: true });
  const unlistedYes = assistant.checkExternalPermission(ecFree, 'ext_open_website', { siteQuery: 'example.org' });
  assert.equal(unlistedYes.allowed, true);
  assert.equal(unlistedYes.resolvedUrl, 'https://example.org/');

  // Heuristik analiz kapalıysa direkt kullanıcıya uyarı yanıtı verir
  const snapOff = assistant.buildAppContextSnapshot({ project: 'C:\\proj', tasks: [], agents: [], teams: [], roles: [], assistant: { ...assistant.defaultAssistantState(), externalControl: ecOff } });
  const ytBlocked = assistant.localHeuristicAnalyze('YouTube aç', snapOff);
  assert.equal(ytBlocked.intent, 'chat');
  assert.equal(ytBlocked.items.length, 0);
  assert.match(ytBlocked.reply, /Program dışı çalışma özelliği şu an kapalı/i);

  // Heuristik analiz açıkken aksiyon üretir
  const snapOn = assistant.buildAppContextSnapshot({ project: 'C:\\proj', tasks: [], agents: [], teams: [], roles: [], assistant: { ...assistant.defaultAssistantState(), externalControl: ecOn } });
  const ytAllowed = assistant.localHeuristicAnalyze('TRT aç', snapOn);
  assert.equal(ytAllowed.intent, 'plan');
  assert.equal(ytAllowed.items[0].action.type, 'ext_open_website');
  assert.equal(ytAllowed.items[0].action.params.siteQuery, 'TRT');
});

test('v1.5.3 Akıllı Asistan arayüzü iki uyandırma ifadesini, mikrofon seçiciyi ve yetkileri gösterir', async () => {
  const { assistantPageHtml } = await loadEsm('ui/assistant-view.js');
  const st = assistant.defaultAssistantState();
  st.mascot = 'mira';
  st.wakeWord.enabled = true;
  st.externalControl.enabled = true;
  const html = assistantPageHtml({
    project: 'C:\\proj',
    appVersion: '1.5.3',
    engines: {},
    agents: [],
    teams: [],
    tasks: [],
    assistant: st
  }, { voiceCaps: { whisper: true, sounddevice: true }, wakeListening: true, pyMics: [{ index: 0, name: 'Fifine Mic', isDefault: true }] });

  assert.match(html, /Uyandırma: Hey Mira/);
  assert.match(html, /SESLE UYANDIRMA/);
  const chips = [...html.matchAll(/class="asst-wake-chip">«([^»]+)»/g)].map(match => match[1]);
  assert.deepEqual(chips, ['Hey Mira', 'Uyan Mira']);
  assert.match(html, /Fifine Mic/);
  assert.match(html, /PROGRAM DIŞI ÇALIŞABİLME/);
  assert.match(html, /data-asst-ext-site-form/);
  assert.match(html, /data-asst-ext-app-form/);
  assert.match(html, /Ekranı Kilitleme/);

  // Sürüm tutarlılığı: installer ve arayüz etiketi package.json ile aynı olmalı
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  const ver = pkg.version.replace(/\./g, '\\.');
  const iss = fs.readFileSync(path.resolve(__dirname, '..', 'installer.iss'), 'utf8');
  assert.match(iss, new RegExp('#define MyAppVersion "' + ver + '"'));
  const idx = fs.readFileSync(path.resolve(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert.match(idx, new RegExp('v' + ver + '\\b'));

  // 3B Sanal El hız önayarları ve CSS görünürlüğü
  const handMod = await loadEsm('ui/assistant-hand.js');
  assert.ok(handMod.WATCH_SPEED_PRESETS.medium.pageSettleMs >= 300);
  assert.ok(handMod.WATCH_SPEED_PRESETS.medium.modalSettleMs >= 200);
  assert.equal(handMod.normalizePageKey('Görev Paneli'), 'tasks');
  assert.equal(handMod.normalizePageKey('board'), 'tasks');
  assert.equal(handMod.normalizePageKey('Çalışma Alanı'), 'projects');
  assert.equal(handMod.normalizePageKey('Kaynak Kontrolü'), 'git');
  const handCss = fs.readFileSync(path.resolve(__dirname, '..', 'ui', 'assistant.css'), 'utf8');
  assert.match(handCss, /\.ah-pointer\s*\{[^}]*width:\s*68px/);
  assert.match(handCss, /\.ah-tip-dot\s*\{/);
  assert.match(handCss, /\.asst-ghost-hand:not\(:popover-open\)/);
});

test('v1.5.3 hızlı sayfa gezinme, fonetik Kibo/Luma uyandırma, tek seferlik oturum talimatı ve aktif sayfa odaklı bağlam çalışır', async t => {
  // 1) Sayfa alias normalizasyonu ve hızlı tek-adım gezinme (çoklu adım/soruyu yakalamaz)
  assert.equal(assistant.normalizePageKey('görev panosu'), 'tasks');
  assert.equal(assistant.normalizePageKey('Görev paneli sayfasını'), 'tasks');
  assert.equal(assistant.normalizePageKey('kanban'), 'tasks');
  const navPlan = await assistant.analyzeRequest({
    text: 'Görev panelini aç',
    liveMode: true,
    appSnap: { currentPage: 'assistant' },
    runLiveModel: () => { throw Error('Tekil sayfa açma modeli beklememeli'); }
  });
  assert.equal(navPlan.intent, 'plan');
  assert.equal(navPlan.aiSource, 'local:nav');
  assert.equal(navPlan.items[0].action.type, 'navigate');
  assert.equal(navPlan.items[0].action.params.page, 'tasks');
  assert.equal(assistant.tryFastLocalNavigation('Görev panosunu aç ve login kartı ekle'), null);
  assert.equal(assistant.tryFastLocalNavigation('Görev panosunda kaç kart var?'), null);

  // normalizeAiPlan Türkçe veya İngilizce sayfa adlarını kanonik slug'a çevirir
  const normNav = assistant.normalizeAiPlan({
    intent: 'plan',
    reply: 'Açıyorum.',
    items: [{ title: 'Görev Panosu', action: { type: 'navigate', params: { page: 'Görev Paneli' } } }]
  }, 'Görev panelini aç', {});
  assert.equal(normNav.items[0].action.params.page, 'tasks');

  // 2) Whisper fonetik uyandırma eşleşmeleri (Kibo/Luma birleşik, heceli, benzer sesli — yanlış ifadeler hâlâ reddedilir)
  assert.deepEqual(assistant.matchesWakePhrase('Ey kibo!', { mascot: 'kibo' }), { matched: true, phrase: 'Hey Kibo' });
  assert.deepEqual(assistant.matchesWakePhrase('Hey keyboard', { mascot: 'kibo' }), { matched: true, phrase: 'Hey Kibo' });
  assert.deepEqual(assistant.matchesWakePhrase('Uyan ki bo', { mascot: 'kibo' }), { matched: true, phrase: 'Uyan Kibo' });
  assert.deepEqual(assistant.matchesWakePhrase('heykibo', { mascot: 'kibo' }), { matched: true, phrase: 'Hey Kibo' });
  assert.equal(assistant.matchesWakePhrase('Merhaba Kibo', { mascot: 'kibo' }).matched, false);
  assert.equal(assistant.matchesWakePhrase('Kibo', { mascot: 'kibo' }).matched, false);

  // 3) Aktif sayfa odaklı bağlam kırpma (ilgisiz sayfalarda gereksiz yükü azaltır, aktif sayfada tam tutar)
  const bigOps = Array.from({ length: 16 }, (_, i) => ({ id: `o${i}`, name: `Op${i}`, command: `npm run op${i}` }));
  const snapOnTasks = assistant.buildAppContextSnapshot({
    currentPage: 'tasks',
    project: 'C:\\proj\\katman',
    projects: [{ folder: 'C:\\proj\\katman', name: 'Katman', operations: bigOps }],
    topFiles: ['a.js', 'b.js', 'c.js']
  });
  const ctxOnTasks = assistant.buildCompactContext(snapOnTasks);
  assert.doesNotMatch(ctxOnTasks, /Proje Dosyaları:/);
  assert.match(ctxOnTasks, /\(\+10\)/);

  // 4) Kalıcı Codex oturumu systemPrompt'u thread/start'ta tek kez yollar, outputSchema destekler ve reddedilirse otomatik düşer
  const childProcess = require('node:child_process');
  const { EventEmitter } = require('node:events');
  const { PassThrough, Writable } = require('node:stream');
  const engines = require('../engine.cjs');
  const rpcCalls = [];
  let turnAttempts = 0;
  t.mock.method(engines, 'resolveTool', () => ({ file: 'codex.exe', args: [] }));
  t.mock.method(childProcess, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null });
    const write = msg => child.stdout.write(JSON.stringify(msg) + '\n');
    child.stdin = new Writable({
      write(chunk, _encoding, done) {
        const msg = JSON.parse(chunk.toString());
        rpcCalls.push(msg);
        queueMicrotask(() => {
          if (msg.method === 'initialize') write({ id: msg.id, result: {} });
          if (msg.method === 'thread/start') write({ id: msg.id, result: { thread: { id: 'th-sys' } } });
          if (msg.method === 'turn/start') {
            turnAttempts++;
            if (turnAttempts === 1 && msg.params.outputSchema) {
              write({ id: msg.id, error: { message: 'Invalid outputSchema: additionalProperties must be false' } });
              return;
            }
            const turn = { id: 't-' + msg.id, status: 'completed' };
            write({ id: msg.id, result: { turn } });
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
  const sess = openAssistantSession('codex', 'gpt-6-luna', 'proj', { systemPrompt: 'KATMAN_SYS_TEST' });
  const sig = new AbortController().signal;
  await sess.run('Merhaba', null, sig, { outputSchema: assistant.KATMAN_PLAN_OUTPUT_SCHEMA });
  await sess.run('İkinci tur', null, sig, { outputSchema: assistant.KATMAN_PLAN_OUTPUT_SCHEMA });
  const thStart = rpcCalls.find(m => m.method === 'thread/start');
  assert.equal(thStart.params.developerInstructions, 'KATMAN_SYS_TEST');
  const turnStarts = rpcCalls.filter(m => m.method === 'turn/start');
  assert.equal(turnStarts.length, 3); // 1. şemalı reddedildi -> şemasız retry -> 2. tur direkt şemasız
  assert.ok(turnStarts[0].params.outputSchema);
  assert.equal(turnStarts[1].params.outputSchema, undefined);
  assert.equal(turnStarts[2].params.outputSchema, undefined);
  assert.equal(turnStarts[1].params.effort, 'low');
});

test('v1.5.3 araya girme (barge-in) çalışırken/düşünürken önceki isteği unutmaz ve yeni istekle birleştirir', async () => {
  let seenPrompt = '';
  const merged = await assistant.analyzeRequest({
    text: 'Açtıktan sonra yeni kart oluştur',
    liveMode: true,
    autoExecute: true,
    engine: 'codex',
    engineData: { codex: { installed: true } },
    appSnap: { currentPage: 'office', projectName: 'Katman' },
    interruptedContext: {
      phase: 'executing',
      prevUserText: 'Görevler sayfasını aç',
      completedSteps: [],
      remainingSteps: [{ title: 'Görev Panosu sayfasını aç', type: 'navigate', params: { page: 'tasks' } }]
    },
    runLiveModel: async (_eng, _mod, prompt) => {
      seenPrompt = prompt;
      return JSON.stringify({
        reply: 'Tamam, görev panosunu açıp ardından yeni kart oluşturuyorum.',
        transcript: 'Açtıktan sonra yeni kart oluştur',
        intent: 'plan',
        summary: 'Birleşik plan',
        filteredOutCount: 0,
        warnings: [],
        items: [
          { title: 'Görev Panosu sayfasını aç', action: { type: 'navigate', params: { page: 'tasks' } } },
          { title: 'Yeni kart oluştur', action: { type: 'board_task', params: { title: 'Yeni görev' } } }
        ]
      });
    }
  });
  assert.match(seenPrompt, /ARAYA GİRİLEN ÖNCEKİ İSTEK/);
  assert.match(seenPrompt, /Görevler sayfasını aç/);
  assert.match(seenPrompt, /Görev Panosu sayfasını aç/);
  assert.match(seenPrompt, /Kullanıcı araya girerek şunu söyledi/);
  assert.equal(merged.intent, 'plan');
  assert.equal(merged.items.length, 2);
  assert.equal(merged.items[0].action.type, 'navigate');
  assert.equal(merged.items[0].action.params.page, 'tasks');
  assert.equal(merged.items[1].action.type, 'board_task');

  // Renderer araya girme tüm aktif fazlarda (speaking/thinking/executing) etkin olmalı
  const viewSrc = fs.readFileSync(path.resolve(__dirname, '..', 'ui', 'assistant-view.js'), 'utf8');
  assert.match(viewSrc, /\['speaking', 'thinking', 'executing'\]\.includes\(ui\.livePhase\)/);
  assert.match(viewSrc, /interruptedContext:\s*ctxToSend/);
});

test('v1.5.3 düşünme/işlem süre sayacı saat-dakika-saniye biçiminde çalışır ve hem detay hem küçük balonda görünür', async () => {
  const { formatTurnDuration, assistantPageHtml, assistantLiveOverlayHtml, assistantWidgetHtml } = await loadEsm('ui/assistant-view.js');
  assert.equal(formatTurnDuration(420), '0.4 sn');
  assert.equal(formatTurnDuration(2400), '2.4 sn');
  assert.equal(formatTurnDuration(65000), '1 dk 05 sn');
  assert.equal(formatTurnDuration(3729000), '1 sa 02 dk 09 sn');

  // appendSessionTurn durationMs bilgisini saklar
  const st = {};
  const a = assistant.ensureAssistantState(st);
  const sess = assistant.appendSessionTurn(a, 'assistant', 'Görev panosunu açtım.', { durationMs: 68400 });
  assert.equal(sess.turns[0].durationMs, 68400);

  const mockState = {
    project: 'C:\\proj',
    engines: {},
    agents: [],
    teams: [],
    tasks: [],
    assistant: {
      ...a,
      mascot: 'kibo',
      floatingVisible: true,
      lastReply: 'Görev panosunu açtım.'
    }
  };
  const pageHtml = assistantPageHtml(mockState, { turnTimerRunning: true, turnTimerStartedAt: Date.now() - 2500 });
  assert.match(pageHtml, /1 dk 08 sn/);
  assert.match(pageHtml, /data-asst-elapsed/);

  const liveHtml = assistantLiveOverlayHtml(mockState, { liveActive: true, liveExpanded: true, livePhase: 'thinking', turnTimerRunning: true, turnTimerStartedAt: Date.now() - 3200 });
  assert.match(liveHtml, /1 dk 08 sn/);
  assert.match(liveHtml, /data-asst-elapsed/);

  const bubbleHtml = assistantWidgetHtml(mockState, { liveActive: true, liveExpanded: false, livePhase: 'listening', bubbleOpen: true });
  assert.match(bubbleHtml, /asst-elapsed-pill/);
  assert.match(bubbleHtml, /1 dk 08 sn/);

  const drawerHtml = assistantWidgetHtml(mockState, { open: true, liveActive: true, liveExpanded: false, livePhase: 'thinking', turnTimerRunning: true, turnTimerStartedAt: Date.now() - 1500 });
  assert.match(drawerHtml, /asst-md-turn-head/);
  assert.match(drawerHtml, /1 dk 08 sn/);
});

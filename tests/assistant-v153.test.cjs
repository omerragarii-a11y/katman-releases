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

  // Sürüm 1.5.3 tutarlılığı
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.5.3');
  const iss = fs.readFileSync(path.resolve(__dirname, '..', 'installer.iss'), 'utf8');
  assert.match(iss, /#define MyAppVersion "1\.5\.3"/);
  const idx = fs.readFileSync(path.resolve(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert.match(idx, /v1\.5\.3/);
});

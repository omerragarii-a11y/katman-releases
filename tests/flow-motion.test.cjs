const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
}

async function loadModules() {
  const toUrl = (rel) => pathToFileURL(path.join(__dirname, '..', 'ui', rel)).href;
  const fm = await import(toUrl('flow-motion.js'));
  const sc = await import(toUrl('step-cards.js'));
  const nv = await import(toUrl('normal-chat-view.js'));
  return { fm, sc, nv };
}

test('FLOW_MOTION_STYLES provides 7 distinct styles with ticker as default', async () => {
  const { fm } = await loadModules();
  assert.equal(fm.FLOW_MOTION_STYLES.length, 7);
  const ids = fm.FLOW_MOTION_STYLES.map(s => s.id);
  assert.equal(new Set(ids).size, 7);
  assert.equal(fm.normalizeFlowPrefs({ stepMotion: 'soft-lift' }).stepMotion, 'soft-lift');
  assert.equal(fm.DEFAULT_FLOW_PREFS.stepMotion, 'ticker');
  assert.equal(fm.DEFAULT_FLOW_PREFS.teamMotion, 'same');
  assert.equal(fm.DEFAULT_FLOW_PREFS.coalesceMs, 180);
});

test('saveFlowPrefs, normalizeFlowPrefs, effectiveMotionFor, and resetFlowPrefs work reliably', async () => {
  const { fm } = await loadModules();
  fm.resetFlowPrefs();
  assert.equal(fm.loadFlowPrefs().stepMotion, 'ticker');
  assert.equal(fm.effectiveMotionFor(fm.loadFlowPrefs(), 'solo'), 'ticker');
  assert.equal(fm.effectiveMotionFor(fm.loadFlowPrefs(), 'team'), 'ticker');

  const updated = fm.saveFlowPrefs({
    stepMotion: 'reveal',
    teamMotion: 'cascade',
    motionSpeed: 'fast',
    coalesceMs: 320,
    stepDensity: 'compact',
    neonOrbit: 'subtle',
    teamLayout: 'leader-focus',
    teamRoleAccent: 'minimal'
  });
  assert.equal(updated.stepMotion, 'reveal');
  assert.equal(updated.teamMotion, 'cascade');
  assert.equal(fm.effectiveMotionFor(updated, 'solo'), 'reveal');
  assert.equal(fm.effectiveMotionFor(updated, 'team'), 'cascade');

  // Invalid values safely fall back to defaults
  const sanitized = fm.normalizeFlowPrefs({ stepMotion: 'bogus', coalesceMs: 9999 });
  assert.equal(sanitized.stepMotion, 'ticker');
  assert.equal(sanitized.coalesceMs, 180);

  fm.resetFlowPrefs();
  assert.equal(fm.loadFlowPrefs().stepMotion, 'ticker');
});

test('renderAppearanceSettingsHtml includes live preview, all 6 styles, and team-specific controls', async () => {
  const { fm } = await loadModules();
  const html = fm.renderAppearanceSettingsHtml({ prefs: fm.DEFAULT_FLOW_PREFS, currentActivityView: 'ozet' });
  assert.match(html, /id="flowPreviewBox"/);
  assert.match(html, /data-flow-preview-mode="solo"/);
  assert.match(html, /data-flow-preview-mode="team"/);
  for (const st of fm.FLOW_MOTION_STYLES) {
    assert.match(html, new RegExp(`data-flow-val="${st.id}"`));
  }
  assert.match(html, /data-flow-pref="motionSpeed"/);
  assert.match(html, /data-flow-pref="coalesceMs"/);
  assert.match(html, /data-flow-activity-view="ozet"/);
  assert.match(html, /data-flow-pref="stepDensity"/);
  assert.match(html, /data-flow-pref="neonOrbit"/);
  assert.match(html, /data-flow-select="teamMotion"/);
  assert.match(html, /data-flow-pref="teamLayout"/);
  assert.match(html, /data-flow-pref="teamRoleAccent"/);
});

test('summaryLiveHtml marks team scope, lead priority, and normalSummaryLiveHtml marks solo scope', async () => {
  const { sc, nv } = await loadModules();
  const now = Date.now();
  const state = {
    project: 'C:/repo',
    agents: [
      { id: 'dev', name: 'Selin', role: 'Geliştirici', engine: 'codex', enabled: true },
      { id: 'lead', name: 'Ömer', role: 'Takım Lideri', engine: 'claude', enabled: true }
    ],
    teams: [{ id: 't1', name: 'Çekirdek', lead: 'lead', members: ['dev', 'lead'] }],
    tasks: [{ id: 'tk1', target: 't1', session: '', title: 'Görev', status: 'Yapılıyor', created: now }],
    running: ['tk1'],
    busy: {
      dev: { since: now, activity: 'Kod yazıyor' },
      lead: { since: now, activity: 'Planı koordine ediyor' }
    },
    live: {},
    feed: []
  };

  const teamHtml = sc.summaryLiveHtml(state, 't1', '');
  assert.match(teamHtml, /data-flow-scope="team"/);
  assert.match(teamHtml, /summary-live-row is-team-lead/);
  // Leader row should be sorted before dev row
  assert.ok(teamHtml.indexOf('data-agent="lead"') < teamHtml.indexOf('data-agent="dev"'));

  const normalHtml = nv.normalSummaryLiveHtml(state, {
    id: 'nc1',
    engine: 'claude',
    messages: [{ id: 'm1', role: 'assistant', running: true, time: now, steps: [], liveStatus: { text: 'Terminal günlükleri okunuyor', since: now } }]
  });
  assert.match(normalHtml, /data-flow-scope="solo"/);
});

test('diffHoverDelayMs defaults to 1200ms, normalizes valid presets, and renders in settings + diff preview close button', async () => {
  const fm = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'flow-motion.js')).href);
  const fl = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'file-link.js')).href);

  assert.equal(fm.DEFAULT_FLOW_PREFS.diffHoverDelayMs, 1200);
  assert.equal(fm.normalizeFlowPrefs({ diffHoverDelayMs: 0 }).diffHoverDelayMs, 0);
  assert.equal(fm.normalizeFlowPrefs({ diffHoverDelayMs: 1800 }).diffHoverDelayMs, 1800);
  assert.equal(fm.normalizeFlowPrefs({ diffHoverDelayMs: 2500 }).diffHoverDelayMs, 2500);
  assert.equal(fm.normalizeFlowPrefs({ diffHoverDelayMs: 999 }).diffHoverDelayMs, 1200);

  assert.equal(fl.resolveDiffHoverDelayMs({ diffHoverDelayMs: 0 }), 0);
  assert.equal(fl.resolveDiffHoverDelayMs({ diffHoverDelayMs: 1800 }), 1800);
  assert.equal(fl.resolveDiffHoverDelayMs({}), 1200);

  const settingsHtml = fm.renderAppearanceSettingsHtml({ prefs: fm.DEFAULT_FLOW_PREFS, currentActivityView: 'ozet' });
  assert.match(settingsHtml, /Kod farkı önizleme gecikmesi/);
  assert.match(settingsHtml, /data-flow-pref="diffHoverDelayMs"/);

  const previewHtml = fl.renderDiffPreviewHtml({ diffText: '@@ -1,1 +1,2 @@\n+const x = 1;' }, 'src/app.js');
  assert.match(previewHtml, /data-hdp-close/);
  assert.match(previewHtml, /Okuyucuda aç/);
});

test('heartbeatStatusLineHtml renders clean pill without duplicate elapsed timer for calisiyor state', async () => {
  const hb = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'heartbeat-display.js')).href);

  const runningHtml = hb.heartbeatStatusLineHtml({ state: 'calisiyor', elapsedMs: 4200, silentMs: 500 });
  assert.match(runningHtml, /class="hb-status-line hb-state-calisiyor"/);
  assert.match(runningHtml, /<span>Çalışıyor<\/span>/);
  assert.doesNotMatch(runningHtml, /<span>Çalışıyor 4 sn<\/span>/);
  assert.match(runningHtml, /title="Çalışıyor 4 sn"/);

  const silentHtml = hb.heartbeatStatusLineHtml({ state: 'sessiz', elapsedMs: 130000, silentMs: 120000 });
  assert.match(silentHtml, /hb-state-sessiz/);
  assert.match(silentHtml, /Sessiz 2 dk/);
});

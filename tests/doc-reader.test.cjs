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
  const reader = await import(toUrl('doc-reader.js'));
  const editor = await import(toUrl('code-editor.js'));
  const chatView = await import(toUrl('chat-view.js'));
  const normalView = await import(toUrl('normal-chat-view.js'));
  const cards = await import(toUrl('interaction-cards.js'));
  return { reader, editor, chatView, normalView, cards };
}

test('renderEditorialMarkdown extracts nested headings, tables with expand button and code blocks', async () => {
  const { reader } = await loadModules();
  const md = [
    '# Katman Rapor Değerlendirmesi',
    '',
    '## 1. Özet',
    '- İlk bulgu `npm test` geçti',
    '  - Alt madde',
    '',
    '## 2. Karşılaştırma',
    '| Madde | Durum |',
    '| --- | ---: |',
    '| Okuyucu | Hazır |',
    '',
    '### 2.1 Ekip Modu',
    '```js',
    'export function hello() { return 1; }',
    '```'
  ].join('\n');

  const { html, headings } = reader.renderEditorialMarkdown(md);
  assert.equal(headings.length, 4);
  assert.deepEqual(headings.map(h => h.level), [1, 2, 2, 3]);
  assert.match(html, /class="doc-h doc-h1"/);
  assert.match(html, /data-doc-table-expand="0"/);
  assert.match(html, /class="doc-code-copy"/);
  const toc = reader.docTocHtml(headings);
  assert.match(toc, /data-doc-toc/);
  assert.match(toc, /2\.1 Ekip Modu/);
});

test('renderEditorialMarkdown detects bold report sections when hash headings are absent', async () => {
  const { reader } = await loadModules();
  const reply = [
    'Kalan hata düzeltildi.',
    '',
    '**Ne oluyordu:** Junction bağlantısı okunamıyordu.',
    '',
    '**Düzeltmeler:**',
    '- `worktree.cjs` güncellendi'
  ].join('\n');

  const { html, headings } = reader.renderEditorialMarkdown(reply, { detectBoldSections: true });
  assert.equal(headings.length, 2);
  assert.equal(headings[0].text, 'Ne oluyordu');
  assert.equal(headings[1].text, 'Düzeltmeler');
  assert.match(html, /data-doc-heading="doc-sec-ne-oluyordu"/);
});

test('buildPlanMarkdown creates structured headings and table for team plan decisions', async () => {
  const { reader } = await loadModules();
  const state = {
    agents: [
      { id: 'lead', name: 'Ömer', role: 'Takım Lideri' },
      { id: 'dev', name: 'Selin', role: 'Geliştirici' },
      { id: 'qa', name: 'Deniz', role: 'Kalite Uzmanı' }
    ],
    teams: [{ id: 't1', name: 'Çekirdek', lead: 'lead', members: ['lead', 'dev', 'qa'] }]
  };
  const decision = {
    id: 'dec-1',
    kind: 'plan',
    agent: 'lead',
    title: 'Okuyucu ve TOC geliştirme planı',
    status: 'Onay bekliyor',
    jobs: [
      { id: 'j1', agent: 'dev', after: [], task: 'doc-reader.js modülünü yaz.' },
      { id: 'j2', agent: 'qa', after: ['j1'], task: 'Tüm testleri çalıştır.' }
    ]
  };
  const md = reader.buildPlanMarkdown(decision, state);
  const { headings } = reader.renderEditorialMarkdown(md);
  assert.ok(headings.length >= 4);
  assert.match(md, /\| 1 \| Geliştirici · Selin \| Bağımsız \|/);
  assert.match(md, /\| 2 \| Kalite Uzmanı · Deniz \| Adım #1 \|/);
});

test('extractCodeOutline finds JS functions and classes for source TOC', async () => {
  const { reader } = await loadModules();
  const src = 'class Engine {}\nexport async function runTask() {}\nconst helper = () => 1;';
  const items = reader.extractCodeOutline(src, 'js');
  assert.deepEqual(items.map(x => x.text), ['Engine', 'runTask', 'helper']);
  assert.deepEqual(items.map(x => x.line), [1, 2, 3]);
});

test('renderFileHeader shows Okuma/Kaynak segment for markdown files', async () => {
  const { editor } = await loadModules();
  const mdHead = editor.renderFileHeader('docs/plan.md', { readerMode: true, canReader: true });
  assert.match(mdHead, /data-vsc-act="reader"/);
  assert.match(mdHead, /data-vsc-act="source"/);
  assert.match(mdHead, /data-vsc-act="popout"/);
  const jsHead = editor.renderFileHeader('ui/app.js', { readerMode: false, canReader: false });
  assert.doesNotMatch(jsHead, /data-vsc-act="reader"/);
  assert.match(jsHead, /data-vsc-act="popout"/);
});

test('chat views and richResultStrip expose reader triggers for reports, plans, and generated markdown files', async () => {
  const { chatView, normalView, cards } = await loadModules();
  const strip = cards.richResultStripHtml('Rapor oluşturuldu', ['docs/analiz.md', 'src/index.js']);
  assert.match(strip, /data-action="openDocFile"/);
  assert.match(strip, /Belgeyi aç: analiz\.md/);

  const s = {
    project: 'C:/repo',
    projects: [{ folder: 'C:/repo', name: 'Demo' }],
    agents: [
      { id: 'lead', name: 'Ömer', role: 'Takım Lideri', engine: 'claude', model: 'sonnet', enabled: true, disabled: [] },
      { id: 'dev', name: 'Selin', role: 'Geliştirici', engine: 'codex', model: 'gpt-5', enabled: true, disabled: [] }
    ],
    teams: [{ id: 'team1', name: 'Ekip', lead: 'lead', members: ['lead', 'dev'] }],
    sessions: [{ id: 's1', target: 'team1', name: 'Planlama' }],
    messages: [{ id: 'm1', who: 'lead', target: 'team1', session: 's1', task: 't1', text: 'Rapor içeriği', time: Date.now() }],
    tasks: [{ id: 't1', target: 'team1', session: 's1', title: 'Plan görevi', status: 'Yapılıyor' }],
    feed: [],
    reports: [],
    decisions: [{
      id: 'p1', kind: 'plan', task: 't1', target: 'team1', session: 's1', agent: 'lead',
      title: 'Yeni özellik planı', status: 'Onay bekliyor',
      jobs: [{ id: 'j1', agent: 'dev', after: [], task: 'Uygula' }]
    }],
    running: [],
    busy: {},
    engines: { claude: { ok: true }, codex: { ok: true } },
    sessionWarmth: {},
    normalChats: []
  };

  const teamHtml = chatView.chatView(s, 'team1', '', s.messages, 's1', {}, '');
  assert.match(teamHtml, /data-action="openAgentReplyReader"/);
  assert.match(teamHtml, /data-action="openPlanReader"/);

  const normalHtml = normalView.normalChatView(s, {
    id: 'nc1',
    title: 'CLI Sohbet',
    engine: 'claude',
    model: 'sonnet',
    messages: [{ id: 'nm1', role: 'assistant', text: 'Detaylı rapor metni', edited: ['docs/plan.md'], time: Date.now() }]
  }, '', {}, '');
  assert.match(normalHtml, /data-action="openNormalReplyReader"/);
  assert.match(normalHtml, /data-action="openDocFile"/);
  assert.match(normalHtml, /data-cd-read="docs\/plan\.md"/);
});

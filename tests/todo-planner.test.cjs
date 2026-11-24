const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const todoMod = require('../todo-planner.cjs');
const loadTodoView = () => import(pathToFileURL(path.resolve(__dirname, '../ui/todo-view.js')).href);
const loadAsstView = () => import(pathToFileURL(path.resolve(__dirname, '../ui/assistant-view.js')).href);

test('todo-planner.cjs yerel ayıklama, eski yapılacakları taşıma ve çoklu/tekil gönderim biçimlendirmesi doğru çalışır', () => {
  const doc = {
    assistant: {
      tasks: [
        { id: 'old1', title: 'Süt ve kahve al', category: 'Alışveriş', priority: 'medium', action: { type: 'checklist_only', params: {} } },
        { id: 'old2', title: 'Panoya kart açıldı', category: 'Görev Panosu', priority: 'high', action: { type: 'board_task', params: {} } }
      ]
    }
  };
  const tp = todoMod.ensureTodoState(doc);
  assert.equal(tp.tasks.length, 1);
  assert.equal(tp.tasks[0].title, 'Süt ve kahve al');

  const extracted = todoMod.localHeuristicExtractTodos(
    'Ya bugün çok yorgunum, hava da soğuk. Yarın ödeme API hatasını düzeltmem gerekiyor. Akşam marketten zeytinyağı alacağım.'
  );
  assert.ok(extracted.tasks.length >= 2);
  assert.ok(extracted.filteredOutCount >= 1);

  const { added, session } = todoMod.applyDistilledTodos(tp, extracted);
  assert.equal(added.length, extracted.tasks.length);
  assert.equal(tp.sessions[0].id, session.id);

  const singleFmt = todoMod.formatTodosForSend([added[0]]);
  assert.ok(singleFmt.title.length > 0);
  assert.match(singleFmt.description, new RegExp(added[0].title.slice(0, 12)));

  const multiFmt = todoMod.formatTodosForSend(added.slice(0, 2));
  assert.match(multiFmt.title, /2 görev/);
  assert.match(multiFmt.description, /^1\./m);
  assert.match(multiFmt.description, /^2\./m);
});

test('todo-planner.cjs Gemini 3 Flash ile sesli dikteyi ayıklar ve 503 hatasında otomatik yedek modele geçer', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    urls.push(String(url));
    assert.equal(init.headers['x-goog-api-key'], 'test-key');
    if (urls.length === 1) {
      return new Response(JSON.stringify({ error: { code: 503, message: 'high demand' } }), { status: 503 });
    }
    const body = JSON.parse(init.body);
    assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'audio/wav');
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              transcript: 'Yarın login ekranını test edeceğim ve kahve alacağım.',
              summary: '2 net görev çıkarıldı.',
              filteredOutCount: 0,
              tasks: [
                { title: 'Login ekranını test et', category: 'Yazılım', priority: 'high', timeframe: 'Yarın', detail: '' },
                { title: 'Kahve al', category: 'Alışveriş', priority: 'low', timeframe: '', detail: '' }
              ]
            })
          }]
        }
      }]
    });
  });

  const res = await todoMod.distillTodosWithGemini({
    audioInline: { base64: 'AAAA', mimeType: 'audio/wav' },
    apiKey: 'test-key',
    model: 'gemini-3-flash-preview'
  });
  assert.equal(urls.length, 2);
  assert.match(urls[0], /gemini-3-flash-preview/);
  assert.match(urls[1], /gemini-3\.1-flash-lite-preview/);
  assert.equal(res.tasks.length, 2);
  assert.equal(res.tasks[0].title, 'Login ekranını test et');
});

test('todo-view bağımsız To-Do List sayfasını, toplu seçimi ve Gönder butonunu üretir; assistant-view To-Do listesini içermez', async () => {
  const { todoPageHtml } = await loadTodoView();
  const { assistantPageHtml } = await loadAsstView();

  const state = {
    assistantApiHints: { gemini: 'AQ.A••••kPew' },
    todoPlanner: {
      activeSessionId: 'td1',
      sessions: [{ id: 'td1', timestamp: Date.now(), transcript: 'Yarın API hatasını düzelt.', summary: '1 görev ayıklandı.', filteredOutCount: 2, taskCount: 1 }],
      tasks: [
        { id: 't1', title: 'Ödeme API hatasını düzelt', category: 'Yazılım', priority: 'high', timeframe: 'Yarın', detail: 'Testleri çalıştır', completed: false, sentCount: 0, createdAt: Date.now() },
        { id: 't2', title: 'Filtre kahve al', category: 'Alışveriş', priority: 'low', timeframe: 'Akşam', detail: '', completed: false, sentCount: 1, lastSentTo: 'Görev Panosu', createdAt: Date.now() - 1000 }
      ]
    },
    assistant: { mascot: 'luma', voiceEngine: 'gemini', ttsEngine: 'gemini', authMode: 'api', apiProvider: 'gemini', sessions: [] }
  };

  const todoHtml = todoPageHtml(state, { selected: new Set(['t1', 't2']) });
  assert.match(todoHtml, /TO-DO LIST/);
  assert.match(todoHtml, /Günlük Plan/);
  assert.match(todoHtml, /data-todo="openSend"/);
  assert.match(todoHtml, /Seçilileri Gönder \(2\)/);
  assert.match(todoHtml, /Panoya Gönder \(2\)/);
  assert.match(todoHtml, /2 gereksiz elendi/);
  assert.match(todoHtml, /data-todo-wave/);
  assert.match(todoHtml, /Görev Panosu/);

  const asstHtml = assistantPageHtml(state, {});
  assert.match(asstHtml, /AKILLI ASİSTAN/);
  assert.match(asstHtml, /data-page="todo"/);
  assert.doesNotMatch(asstHtml, /Günlük Plan &amp; Akıllı Aksiyonlar/);
});

const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const mem = require('../memory.cjs');

test('BM25 ranking: basic functionality', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-bm25-'));
  mem.action(root, 'init', {});
  mem.action(root, 'add', { title: 'Redis cache', body: 'caching strategy' });
  mem.action(root, 'add', { title: 'API endpoints', body: 'redis is used here' });

  const result = mem.inject(root, 'redis');
  assert.ok(result.ids.length > 0);
});

test('BM25 ranking: secret masking in inject', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-secret-'));
  mem.action(root, 'init', {});
  mem.action(root, 'add', { title: 'Config', body: 'password=mysecretpassword123456' });

  const result = mem.inject(root, 'config');
  assert.match(result.text, /gizlendi/);
});

test('BM25: empty query returns empty', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-empty-'));
  mem.action(root, 'init', {});
  mem.action(root, 'add', { title: 'Test', body: 'content' });

  const result = mem.inject(root, '');
  assert.deepEqual(result, { text: '', ids: [], tokens: 0 });
});

test('BM25: budget enforcement', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-budget-'));
  mem.action(root, 'init', {});
  for (let i = 0; i < 20; i++) {
    mem.action(root, 'add', { title: 'Note ' + i, body: 'x'.repeat(300) });
  }

  mem.action(root, 'budget', { value: 600 });
  const result = mem.inject(root, 'x');
  assert.ok(result.tokens <= 600);
});


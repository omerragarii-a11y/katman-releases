const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadImageCopy() {
  return import(pathToFileURL(path.resolve(__dirname, '../ui/image-copy.js')).href);
}

function fakeNode({ tag = 'DIV', classes = [], attrs = {}, dataset = {}, parent = null, children = [], extra = {} } = {}) {
  const clsSet = new Set(classes);
  const node = {
    tagName: tag,
    dataset,
    parent,
    children,
    isConnected: true,
    classList: {
      contains: c => clsSet.has(c),
      add: c => clsSet.add(c),
      remove: c => clsSet.delete(c)
    },
    getAttribute: k => attrs[k] ?? null,
    matches: sel => {
      if (sel === 'canvas.annotator-canvas') return tag === 'CANVAS' && clsSet.has('annotator-canvas');
      if (sel === '[data-copy-image-path]') return Boolean(dataset.copyImagePath);
      if (sel === '.ctx-chip.is-image') return clsSet.has('ctx-chip') && clsSet.has('is-image');
      if (sel === '.ctx-imagebutton') return clsSet.has('ctx-imagebutton');
      if (sel === '.taskcard-cover') return clsSet.has('taskcard-cover');
      if (sel === 'img') return tag === 'IMG';
      return false;
    },
    closest: sel => {
      let cur = node;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parent;
      }
      return null;
    },
    querySelector: sel => {
      for (const ch of children) {
        if (sel === 'img[data-image]' && ch.tagName === 'IMG' && ch.dataset?.image) return ch;
        if (sel === 'img[data-thumb]' && ch.tagName === 'IMG' && ch.dataset?.thumb) return ch;
      }
      return null;
    },
    ...extra
  };
  return node;
}

test('resolveImageTarget ek çipi, sohbet resmi, kanban kapağı, çizim tuvali ve düz <img> öğelerini tanır', async () => {
  const { resolveImageTarget, copyImageTarget } = await loadImageCopy();

  // 1) Görev / sohbet ek çipi -> tam çözünürlüklü dosya yolu
  const chip = fakeNode({ classes: ['ctx-chip', 'is-image'], dataset: { copyImagePath: 'C:\\ek\\tam.png', copyImageName: 'tam.png' } });
  const chipImg = fakeNode({ tag: 'IMG', parent: chip, attrs: { src: 'data:image/png;base64,thumb' } });
  const t1 = resolveImageTarget(chipImg);
  assert.equal(t1.kind, 'path');
  assert.equal(t1.path, 'C:\\ek\\tam.png');
  assert.equal(t1.canOpenAnnotator, true);

  // 2) Sohbette gönderilmiş resim düğmesi
  const sentImg = fakeNode({ tag: 'IMG', dataset: { image: 'C:\\ek\\sohbet.png' }, attrs: { alt: 'sohbet.png' } });
  const sentBtn = fakeNode({ classes: ['ctx-imagebutton'], children: [sentImg] });
  sentImg.parent = sentBtn;
  const t2 = resolveImageTarget(sentBtn);
  assert.equal(t2.kind, 'path');
  assert.equal(t2.path, 'C:\\ek\\sohbet.png');

  // 3) Çizim tuvali (çizim varsa çizimli PNG, yoksa orijinal yol)
  const ann = fakeNode({
    tag: 'CANVAS',
    classes: ['annotator-canvas'],
    dataset: { copyImagePath: 'C:\\ek\\orijinal.png', copyImageName: 'orijinal.png' },
    extra: { _katmanExportPng: () => 'data:image/png;base64,AAAA' }
  });
  const t3 = resolveImageTarget(ann);
  assert.equal(t3.kind, 'annotator');

  const calls = [];
  const toasts = [];
  const ok1 = await copyImageTarget(t1, { api: async (op, p) => { calls.push([op, p]); return { ok: true }; }, toast: m => toasts.push(m) });
  assert.equal(ok1, true);
  assert.deepEqual(calls[0], ['copyImageToClipboard', { path: 'C:\\ek\\tam.png' }]);

  const ok3 = await copyImageTarget(t3, { api: async (op, p) => { calls.push([op, p]); return { ok: true }; }, toast: m => toasts.push(m) });
  assert.equal(ok3, true);
  assert.deepEqual(calls[1], ['copyImageToClipboard', { dataUrl: 'data:image/png;base64,AAAA' }]);
  assert.equal(toasts.length, 2);
});

test('hasActiveTextSelection seçili metin varken Ctrl+C akışını engellemez', async () => {
  const { hasActiveTextSelection } = await loadImageCopy();

  assert.equal(hasActiveTextSelection({ activeElement: { tagName: 'TEXTAREA', selectionStart: 2, selectionEnd: 8 } }, {}), true);
  assert.equal(hasActiveTextSelection({ activeElement: { tagName: 'TEXTAREA', selectionStart: 4, selectionEnd: 4 } }, { getSelection: () => ({ isCollapsed: true, toString: () => '' }) }), false);
  assert.equal(hasActiveTextSelection({ activeElement: null }, { getSelection: () => ({ isCollapsed: false, toString: () => 'seçili yazı' }) }), true);
});

test('sohbet mesajında resimler balonun üstünde görünür ve dosya adı rozeti tekrarlanmaz', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { messageImages, messageContext } = await import(pathToFileURL(path.resolve(__dirname, '../ui/composer.js')).href);
  const { normalChatView } = await import(pathToFileURL(path.resolve(__dirname, '../ui/normal-chat-view.js')).href);

  const msg = {
    id: 'm1',
    role: 'user',
    text: 'Bu iki ekran görüntüsünü düzeltelim',
    time: Date.now(),
    files: [
      { path: 'C:\\ek\\1_clipboard_a.png', name: 'clipboard_a.png' },
      { path: 'C:\\ek\\2_clipboard_b.png', name: 'clipboard_b.png' },
      { path: 'C:\\ek\\3_rapor.md', name: 'rapor.md' }
    ],
    folders: ['ui']
  };

  const topHtml = messageImages(msg);
  assert.match(topHtml, /ctx-sent-top/);
  assert.match(topHtml, /data-action="previewSentImage"/);
  assert.match(topHtml, /data-image="C:\\ek\\1_clipboard_a\.png"/);
  assert.match(topHtml, /data-image="C:\\ek\\2_clipboard_b\.png"/);
  assert.doesNotMatch(topHtml, /rapor\.md/);

  const ctxHtml = messageContext(msg);
  assert.doesNotMatch(ctxHtml, /clipboard_a\.png/);
  assert.doesNotMatch(ctxHtml, /clipboard_b\.png/);
  assert.match(ctxHtml, /rapor\.md/);
  assert.match(ctxHtml, /ui/);

  const state = {
    project: 'C:\\proj',
    agents: [],
    teams: [],
    engines: { antigravity: { installed: true, models: [] } },
    normalChatRunning: [],
    normalChats: [{ id: 'nc1', title: 'Test', engine: 'antigravity', model: '', effort: 'high', messages: [msg], queue: [] }]
  };
  const viewHtml = normalChatView(state, state.normalChats[0], '', {}, '');
  const imgIdx = viewHtml.indexOf('ctx-sent-top');
  const bubbleIdx = viewHtml.indexOf('<div class="message-text">');
  assert.ok(imgIdx > 0 && bubbleIdx > 0 && imgIdx < bubbleIdx, 'resimler kullanıcı balonunun üstünde olmalı');
  assert.doesNotMatch(viewHtml, /<span class="badge">[^<]*clipboard_a\.png/);
});

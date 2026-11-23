const test = require('node:test');
const assert = require('node:assert/strict');

test('terminal-tree: özyinelemeli bölme, arama, oran güncelleme ve kapatma', async () => {
  const {
    collectPanes,
    findPane,
    findPaneBySession,
    splitNode,
    removeNode,
    updateSplitRatio,
    replacePane
  } = await import('../ui/terminal-tree.js');

  const p1 = { type: 'pane', id: 'p1', sessionId: 'shell', title: 'PowerShell' };
  const p2 = { type: 'pane', id: 'p2', sessionId: 's2', title: 'Claude Code' };
  const p3 = { type: 'pane', id: 'p3', sessionId: 's3', title: 'Codex' };

  assert.equal(collectPanes(p1).length, 1);
  assert.equal(findPane(p1, 'p1')?.sessionId, 'shell');

  // Sağa böl
  let root = splitNode(p1, 'p1', 'row', p2);
  assert.equal(root.type, 'split');
  assert.equal(root.direction, 'row');
  assert.equal(root.ratio, 50);
  assert.deepEqual(collectPanes(root).map(p => p.id), ['p1', 'p2']);

  // İkinci bölmeyi aşağı böl (iç içe alt ağaç)
  root = splitNode(root, 'p2', 'col', p3);
  assert.deepEqual(collectPanes(root).map(p => p.id), ['p1', 'p2', 'p3']);
  assert.equal(findPaneBySession(root, 's3')?.id, 'p3');

  // Oran sınırlandırma (18..82)
  const splitId = root.id;
  root = updateSplitRatio(root, splitId, 95);
  assert.equal(root.ratio, 82);
  root = updateSplitRatio(root, splitId, 5);
  assert.equal(root.ratio, 18);

  // Bölme güncelleme
  root = replacePane(root, 'p3', { title: 'Codex · high' });
  assert.equal(findPane(root, 'p3')?.title, 'Codex · high');

  // İç bölme kapatınca kardeş yukarı taşınır
  root = removeNode(root, 'p2');
  assert.deepEqual(collectPanes(root).map(p => p.id), ['p1', 'p3']);
  assert.equal(root.second.type, 'pane');
  assert.equal(root.second.id, 'p3');

  // Kalan ikinciyi kapatınca kök tek yaprağa döner
  root = removeNode(root, 'p3');
  assert.equal(root.type, 'pane');
  assert.equal(root.id, 'p1');

  // Son yaprağı kapatınca null döner
  assert.equal(removeNode(root, 'p1'), null);
});

// Özyinelemeli terminal bölme ağacı (Split Tree) saf veri işlemleri.
// Her düğüm ya { type: 'pane', id, sessionId, ... } ya da
// { type: 'split', id, direction: 'row'|'col', ratio: 18..82, first, second } biçimindedir.

let splitSeq = 1;

export function createSplitId() {
  return `split-${splitSeq++}`;
}

export function collectPanes(node, list = []) {
  if (!node) return list;
  if (node.type === 'pane') {
    list.push(node);
    return list;
  }
  if (node.type === 'split') {
    collectPanes(node.first, list);
    collectPanes(node.second, list);
  }
  return list;
}

export function findPane(node, paneId) {
  if (!node || !paneId) return null;
  if (node.type === 'pane') return node.id === paneId ? node : null;
  if (node.type === 'split') {
    return findPane(node.first, paneId) || findPane(node.second, paneId);
  }
  return null;
}

export function findPaneBySession(node, sessionId) {
  if (!node || !sessionId) return null;
  if (node.type === 'pane') return node.sessionId === sessionId ? node : null;
  if (node.type === 'split') {
    return findPaneBySession(node.first, sessionId) || findPaneBySession(node.second, sessionId);
  }
  return null;
}

export function splitNode(root, targetPaneId, direction, newPane) {
  if (!root || !targetPaneId || !newPane) return root;
  const dir = direction === 'col' ? 'col' : 'row';
  function walk(node) {
    if (!node) return node;
    if (node.type === 'pane') {
      if (node.id === targetPaneId) {
        return {
          id: createSplitId(),
          type: 'split',
          direction: dir,
          ratio: 50,
          first: node,
          second: newPane
        };
      }
      return node;
    }
    return {
      ...node,
      first: walk(node.first),
      second: walk(node.second)
    };
  }
  return walk(root);
}

export function removeNode(root, targetPaneId) {
  if (!root || !targetPaneId) return root;
  if (root.type === 'pane') {
    return root.id === targetPaneId ? null : root;
  }
  function walk(node) {
    if (!node || node.type === 'pane') return node;
    if (node.first?.type === 'pane' && node.first.id === targetPaneId) {
      return node.second;
    }
    if (node.second?.type === 'pane' && node.second.id === targetPaneId) {
      return node.first;
    }
    const nextFirst = walk(node.first);
    const nextSecond = walk(node.second);
    if (!nextFirst) return nextSecond;
    if (!nextSecond) return nextFirst;
    return { ...node, first: nextFirst, second: nextSecond };
  }
  return walk(root);
}

export function updateSplitRatio(root, splitId, ratio) {
  const clamped = Math.min(82, Math.max(18, Number(ratio) || 50));
  function walk(node) {
    if (!node || node.type === 'pane') return node;
    if (node.id === splitId) {
      return { ...node, ratio: clamped };
    }
    return { ...node, first: walk(node.first), second: walk(node.second) };
  }
  return walk(root);
}

export function replacePane(root, targetPaneId, patch) {
  function walk(node) {
    if (!node) return node;
    if (node.type === 'pane') {
      return node.id === targetPaneId ? { ...node, ...patch } : node;
    }
    return { ...node, first: walk(node.first), second: walk(node.second) };
  }
  return walk(root);
}

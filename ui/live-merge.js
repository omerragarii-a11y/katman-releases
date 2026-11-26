// Canlı yama birleştirici: ana süreç akış sırasında tam durum yerine yalnızca çalışan
// sohbet / görev / konsey parçalarını gönderir. Bu fonksiyon yamayı son tam duruma uygular
// ve yeni bir durum nesnesi döndürür (girdi nesneleri değiştirilmez).
const FEED_LIMIT = 1600;

function replaceById(list, items) {
  if (!Array.isArray(items) || !items.length) return list;
  const next = new Map(items.map(x => [x.id, x]));
  const out = (list || []).map(x => next.has(x.id) ? next.get(x.id) : x);
  for (const x of items) if (!(list || []).some(y => y.id === x.id)) out.push(x);
  return out;
}

function mergeMessages(messages, tail) {
  if (!Array.isArray(tail) || !tail.length) return messages || [];
  const out = [...(messages || [])];
  for (const m of tail) {
    const i = out.findIndex(x => x.id === m.id);
    if (i >= 0) out[i] = m; else out.push(m);
  }
  return out;
}

function mergeFeed(feed, tail) {
  if (!Array.isArray(tail) || !tail.length) return feed || [];
  const seen = new Set((feed || []).map(f => f.id));
  const added = tail.filter(f => !seen.has(f.id));
  return added.length ? [...(feed || []), ...added].slice(-FEED_LIMIT) : feed;
}

export function mergeLive(state, patch) {
  if (!state || !patch || state.project !== patch.project) return null;
  const chats = new Map((patch.normalChats || []).map(c => [c.id, c]));
  return {
    ...state,
    live: patch.live ?? state.live,
    busy: patch.busy ?? state.busy,
    running: patch.running ?? state.running,
    tasks: replaceById(state.tasks, patch.tasks),
    feed: mergeFeed(state.feed, patch.feed),
    normalChats: (state.normalChats || []).map(c => {
      const u = chats.get(c.id);
      return u ? { ...c, ...u, messages: mergeMessages(c.messages, u.messages) } : c;
    }),
    normalChatRunning: patch.normalChatRunning ?? state.normalChatRunning,
    councils: replaceById(state.councils, patch.councils),
    councilRunning: patch.councilRunning ?? state.councilRunning,
    sessionWarmth: patch.sessionWarmth ?? state.sessionWarmth,
    perf: patch.perf ?? state.perf,
  };
}

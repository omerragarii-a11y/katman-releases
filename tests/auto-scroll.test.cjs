const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('createAutoScrollState: içerik büyüyünce takibi bırakmaz, kullanıcı yukarı kaydırınca bırakır ve en alta inince yeniden kilitler', async () => {
  const { createAutoScrollState, distanceFromBottom } = await import(
    pathToFileURL(path.resolve(__dirname, '../ui/auto-scroll.js')).href
  );

  assert.equal(distanceFromBottom({ scrollHeight: 1200, scrollTop: 700, clientHeight: 500 }), 0);
  assert.equal(distanceFromBottom({ scrollHeight: 1400, scrollTop: 700, clientHeight: 500 }), 200);

  const st = createAutoScrollState({ initialFollowing: true, releaseThreshold: 84, lockThreshold: 52 });
  assert.equal(st.isFollowing(), true);

  // İçerik aniden 200px büyüdü (kullanıcı kaydırmadı -> userInitiated: false): takip bozulmaz!
  st.onScroll({ scrollHeight: 1400, scrollTop: 700, clientHeight: 500 }, { userInitiated: false });
  assert.equal(st.isFollowing(), true);
  assert.equal(st.shouldShowButton({ scrollHeight: 1400, scrollTop: 700, clientHeight: 500 }), false);

  // Kullanıcı yukarı kaydırdı -> takip durur, "En alta in" düğmesi görünür
  st.onScroll({ scrollHeight: 1400, scrollTop: 400, clientHeight: 500 }, { userInitiated: true });
  assert.equal(st.isFollowing(), false);
  assert.equal(st.shouldShowButton({ scrollHeight: 1400, scrollTop: 400, clientHeight: 500 }), true);

  // Kullanıcı tekrar en alta yaklaştı -> takip otomatik yeniden başlar, düğme gizlenir
  st.onScroll({ scrollHeight: 1400, scrollTop: 860, clientHeight: 500 }, { userInitiated: true });
  assert.equal(st.isFollowing(), true);
  assert.equal(st.shouldShowButton({ scrollHeight: 1400, scrollTop: 860, clientHeight: 500 }), false);

  // Manuel unpin / pinBottom (ör. Göreve git ile eski mesaja atlama)
  st.unpin();
  assert.equal(st.isFollowing(), false);
  st.pinBottom();
  assert.equal(st.isFollowing(), true);
});

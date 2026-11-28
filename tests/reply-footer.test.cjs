const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../ui/reply-footer.js');

function fakeFooter() {
  const classes = new Set(['reply-footer']);
  const attrs = {};
  const footer = {
    classList: {
      contains: c => classes.has(c),
      toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); }
    }
  };
  const button = {
    dataset: { footer: 'n-m1' },
    closest: sel => (sel === '.reply-footer' ? footer : null),
    setAttribute: (k, v) => { attrs[k] = v; }
  };
  return { footer, button, attrs, classes };
}

test('replyFooterHtml içerik yoksa boş döner', async () => {
  const { replyFooterHtml } = await load();
  assert.equal(replyFooterHtml({ key: 'x' }), '');
});

test('replyFooterHtml adım pilini kalıcı satıra, kota ve araçları çekmeceye koyar', async () => {
  const { replyFooterHtml } = await load();
  const html = replyFooterHtml({ key: 'n-1', stepsHtml: '<b id="steps"></b>', pinnedHtml: '<i id="pin"></i>', quotaHtml: '<b id="quota"></b>', toolsHtml: '<b id="tools"></b>' });
  const drawerAt = html.indexOf('reply-footer-drawer');
  assert.ok(drawerAt > 0);
  assert.ok(html.indexOf('id="steps"') < drawerAt);
  assert.ok(html.indexOf('id="pin"') < drawerAt);
  assert.ok(html.indexOf('id="quota"') > drawerAt);
  assert.ok(html.indexOf('id="tools"') > drawerAt);
  assert.match(html, /data-action="replyFooterToggle"/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /reply-footer is-open/);
});

test('replyFooterHtml çekmece içeriği yoksa aç/kapa düğmesi göstermez', async () => {
  const { replyFooterHtml } = await load();
  const html = replyFooterHtml({ key: 'n-2', stepsHtml: '<b></b>' });
  assert.doesNotMatch(html, /replyFooterToggle/);
  assert.doesNotMatch(html, /reply-footer-drawer/);
});

test('replyFooterHtml anahtarı kaçışlar', async () => {
  const { replyFooterHtml } = await load();
  const html = replyFooterHtml({ key: 'a"><x', toolsHtml: '<b></b>' });
  assert.doesNotMatch(html, /a"><x/);
});

test('toggleReplyFooter açık durumu sonraki render için hatırlar', async () => {
  const { replyFooterHtml, toggleReplyFooter } = await load();
  const { button, attrs, classes } = fakeFooter();
  toggleReplyFooter(button);
  assert.ok(classes.has('is-open'));
  assert.equal(attrs['aria-expanded'], 'true');
  assert.match(replyFooterHtml({ key: 'n-m1', toolsHtml: '<b></b>' }), /reply-footer is-open/);
  assert.match(replyFooterHtml({ key: 'n-m1', toolsHtml: '<b></b>' }), /aria-expanded="true"/);
  toggleReplyFooter(button);
  assert.ok(!classes.has('is-open'));
  assert.equal(attrs['aria-expanded'], 'false');
  assert.doesNotMatch(replyFooterHtml({ key: 'n-m1', toolsHtml: '<b></b>' }), /is-open/);
});

test('replyMemoryBadge bekleyen öneriyi acil, diğer durumları sıradan işaretler', async () => {
  const { replyMemoryBadge } = await load();
  const pending = replyMemoryBadge({ status: 'pending', pending: 3 }, false);
  assert.equal(pending.urgent, true);
  assert.match(pending.html, /data-action="memoryInbox"/);
  assert.match(pending.html, /\(3\)/);
  assert.equal(replyMemoryBadge(undefined, true).urgent, true);
  const saved = replyMemoryBadge({ status: 'saved', added: 2 }, false);
  assert.equal(saved.urgent, false);
  assert.match(saved.html, /\(\+2\)/);
  assert.match(replyMemoryBadge({ status: 'existing' }, false).html, /Hafızada güncel/);
  assert.deepEqual(replyMemoryBadge(undefined, false), { urgent: false, html: '' });
});

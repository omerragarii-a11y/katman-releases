const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../ui/code-editor.js');

test('detectLanguage ve smartTemplateFor uzantıya göre akıllı format üretir', async () => {
  const m = await load();
  assert.equal(m.detectLanguage('index.html').label, 'HTML5');
  assert.equal(m.detectLanguage('ui/app.js').label, 'JavaScript');
  assert.equal(m.detectLanguage('styles/main.css').label, 'CSS');
  assert.equal(m.detectLanguage('server.py').label, 'Python');

  const html = m.smartTemplateFor('anasayfa.html');
  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /<title>anasayfa<\/title>/);

  const tsx = m.smartTemplateFor('components/HeroCard.tsx');
  assert.match(tsx, /export default function HeroCard/);
});

test('highlightCode HTML, JS ve JSON kodunu güvenli biçimde sözdizimi tokenlarına ayırır', async () => {
  const m = await load();
  const jsOut = m.highlightCode('const x = "merhaba"; // yorum\nfoo(42)', 'js');
  assert.match(jsOut, /tok-kw">const/);
  assert.match(jsOut, /tok-str">&quot;merhaba&quot;/);
  assert.match(jsOut, /tok-cm">\/\/ yorum/);
  assert.match(jsOut, /tok-fn">foo/);
  assert.match(jsOut, /tok-num">42/);

  const htmlOut = m.highlightCode('<div class="box">Selam</div>', 'html');
  assert.match(htmlOut, /tok-tag">div/);
  assert.match(htmlOut, /tok-attr">class/);
  assert.match(htmlOut, /tok-str">&quot;box&quot;/);
});

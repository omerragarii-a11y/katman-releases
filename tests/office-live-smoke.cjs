const { _electron } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const seededProfile = require('./seeded-profile.cjs');

// 8 eş zamanlı canlı oturumu (Ekip + Bireysel + 6 Normal CLI) test etmek için yavaş sahte Codex.
function makeSlowCodex(dir) {
  const pkg = path.join(dir, 'node_modules', '@openai', 'codex');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(dir, 'codex.cmd'), '@echo off\r\n');
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', bin: { codex: 'fake.js' } }));
  fs.writeFileSync(path.join(pkg, 'fake.js'), `
if(process.argv.includes('--version')){console.log('codex-cli 0.171.0-test');process.exit(0)}
if(process.argv.includes('app-server'))process.exit(1);
let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',d=>input+=d);
process.stdin.on('end',()=>{
  const emit=o=>process.stdout.write(JSON.stringify(o)+'\\n');
  emit({type:'thread.started',thread_id:'thr-office-live'});
  emit({type:'turn.started'});
  emit({type:'item.started',item:{type:'reasoning'}});
  setTimeout(()=>emit({type:'item.completed',item:{type:'file_change',changes:[{path:'ui/office-live.js'}]}}),900);
  setTimeout(()=>{
    emit({type:'item.completed',item:{type:'agent_message',text:'Oturum tamamlandı.'}});
    emit({type:'turn.completed',usage:{input_tokens:25,output_tokens:15}});
  },25000);
});
`);
  return dir;
}

(async () => {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-office-live-'));
  makeSlowCodex(binDir);
  const now = Date.now();
  const profile = seededProfile('katman-office-live-prof-', s => {
    s.agents = s.agents.map(a => ({ ...a, engine: 'codex', enabled: true }));
    // Başlangıçta 0 çalışan oturum, ancak Çalışma akışı altında görünecek geçmiş kayıtlar olsun.
    const solo = s.agents.find(a => !(s.teams || []).some(t => t.members.includes(a.id))) || s.agents[0];
    s.feed = [
      { id: 'f-old-1', time: now - 120000, type: 'done', title: 'Önceki kontrol tamamlandı', agent: solo.id, task: '' }
    ];
    return s;
  });

  const env = { ...process.env, KATMAN_PROFILE: profile, PATH: binDir + path.delimiter + (process.env.PATH || '') };
  delete env.ELECTRON_RUN_AS_NODE;
  const base = path.resolve(__dirname, '..');
  const app = await _electron.launch({ executablePath: require('electron'), args: [base], env, timeout: 60000 });
  try {
    const w = await app.firstWindow();
    await w.setViewportSize({ width: 1440, height: 900 });
    w.setDefaultTimeout(25000);
    const errors = [];
    w.on('pageerror', e => errors.push(e.message));
    fs.mkdirSync('.smoke', { recursive: true });

    // 1) Boş durum kontrolü: Ofis sayfasında "Canlı oturumlar" üstte, "Çalışma akışı" altta
    await w.waitForSelector('#officeLiveSessions .ls-empty', { state: 'visible', timeout: 15000 });
    const emptyText = await w.locator('#officeLiveSessions').textContent();
    assert.match(emptyText, /Şu an çalışan oturum yok/, 'Boş durum mesajı görünmeli');

    const orderOk = await w.evaluate(() => {
      const live = document.querySelector('#officeLiveSessions')?.getBoundingClientRect();
      const feed = document.querySelector('#officeFeed')?.getBoundingClientRect();
      return Boolean(live && feed && live.top < feed.top);
    });
    assert.ok(orderOk, 'Canlı oturumlar Çalışma akışının üstünde olmalı');
    await w.locator('.office-live-section').scrollIntoViewIfNeeded();
    await w.screenshot({ path: '.smoke/office-live-empty.png' });

    // 2) 8 eş zamanlı oturum başlat: 1 Ekip + 1 Bireysel + 6 Normal CLI
    await w.evaluate(async () => {
      const state = await window.katman.do('state');
      const team = state.teams[0];
      const solo = state.agents.find(a => !(state.teams || []).some(t => t.members.includes(a.id))) || state.agents[0];
      if (team) {
        await window.katman.do('task', { target: team.id, session: '', description: 'Ekip canlı kontrol görevi', run: true });
      }
      if (solo) {
        await window.katman.do('task', { target: solo.id, session: '', description: 'Bireysel canlı kontrol görevi', run: true });
      }
      const cliTitles = [
        'API Optimizasyonu',
        'Veritabanı Göçü',
        'Önbellek İnceleme',
        'Test Kapsamı',
        'Log Analizi',
        'Tasarım Düzenleme'
      ];
      for (const title of cliTitles) {
        const res = await window.katman.do('normalChatNew', { engine: 'codex' });
        const id = typeof res === 'string' ? res : (res?.chat?.id || res?.id);
        await window.katman.do('normalChatConfigure', { id, title });
        await window.katman.do('normalChatSend', { id, text: `${title} canlı çalıştırma` });
      }
    });

    // 8 kartın render olmasını bekle
    await w.waitForFunction(() => document.querySelectorAll('#officeLiveSessions .ls-card').length >= 7, null, { timeout: 15000 });
    await w.waitForTimeout(1300); // dosya değişimi ve 1 saniyelik sayaç tikini görmek için

    const cardCount = await w.locator('#officeLiveSessions .ls-card').count();
    assert.ok(cardCount >= 7, `En az 7 canlı kart görünmeli, bulunan: ${cardCount}`);

    const countPill = await w.locator('#officeLiveCount').textContent();
    assert.match(countPill, new RegExp(`${cardCount} çalışıyor`), 'Canlı oturum sayacı eşleşmeli');

    // Aralık başlangıcı 1–6 / N olmalı, sol ok pasif, sağ ok aktif
    const range0 = await w.locator('#officeLiveSessions [data-ls-range]').textContent();
    assert.equal(range0.trim(), `1–6 / ${cardCount}`, 'Başlangıçta 1–6 görünmeli');
    assert.equal(await w.locator('#officeLiveSessions [data-live-nav="prev"]').isDisabled(), true, 'Başta sol ok pasif olmalı');
    assert.equal(await w.locator('#officeLiveSessions [data-live-nav="next"]').isDisabled(), false, 'Başta sağ ok aktif olmalı');

    await w.locator('.office-live-section').scrollIntoViewIfNeeded();
    await w.screenshot({ path: '.smoke/office-live-active.png' });

    // Sağ oka 1 kez bas -> 2–7 / N (7. oturum tek adım kayarak gelir)
    await w.click('#officeLiveSessions [data-live-nav="next"]');
    await w.waitForTimeout(380);
    const range1 = await w.locator('#officeLiveSessions [data-ls-range]').textContent();
    assert.equal(range1.trim(), `2–7 / ${cardCount}`, 'Sağ oka basınca 2–7 görünmeli');
    assert.equal(await w.locator('#officeLiveSessions [data-live-nav="prev"]').isDisabled(), false, 'Kaydıktan sonra sol ok aktif olmalı');

    // Sol oka 1 kez bas -> tekrar 1–6 / N
    await w.click('#officeLiveSessions [data-live-nav="prev"]');
    await w.waitForTimeout(380);
    const rangeBack = await w.locator('#officeLiveSessions [data-ls-range]').textContent();
    assert.equal(rangeBack.trim(), `1–6 / ${cardCount}`, 'Sol oka basınca 1–6 aralığına dönmeli');

    // Kartlardan birine tıklayınca ilgili canlı sohbet oturumuna geçmeli
    await w.locator('#officeLiveSessions .ls-card[data-mode="normal"]').first().click();
    await w.waitForSelector('#chatInput', { state: 'visible', timeout: 10000 });
    const crumb = await w.locator('#crumb').textContent();
    assert.equal(crumb.trim(), 'Sohbetler', 'Karta tıklayınca Sohbetler sayfasına geçmeli');

    assert.deepEqual(errors, [], 'Sayfa hatası olmamalı: ' + errors.join('; '));
    console.log('OK office-live-smoke passed with', cardCount, 'live sessions');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(binDir, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
})();

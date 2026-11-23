const { _electron } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const base = path.resolve(__dirname, '..');
const profile = require('./seeded-profile.cjs')('katman-studio-');
const art = path.join(base, '.smoke');
fs.mkdirSync(art, { recursive: true });
const env = { ...process.env, KATMAN_PROFILE: profile };
delete env.ELECTRON_RUN_AS_NODE;

(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: [base], env, timeout: 60000 });
  const w = await app.firstWindow();
  const errs = [];
  w.on('pageerror', e => errs.push(e.message));
  try {
    await w.waitForSelector('#diorama', { timeout: 45000 });
    await w.click('[data-action="setup"]');
    await w.waitForSelector('.roster .person', { timeout: 15000 });
    await w.click('[data-page="agents"]');
    await w.click('[data-action="agent"]');
    await w.waitForSelector('#astStudio', { timeout: 10000 });
    await w.waitForTimeout(400);
    await w.screenshot({ path: path.join(art, 'studio-profile.png') });

    // Tab 2: Görünüm + Kadın/Erkek ayrımı + Rastgele + canlı 3B açılar ve proplar
    await w.click('[data-ast-tab="appearance"]');
    await w.waitForSelector('[data-opt-pills="faceShape"] .ast-opt-pill');
    const femBottoms = await w.locator('[data-opt-pills="bottoms"]').innerText();
    assert.ok(femBottoms.includes('Pilili etek'), 'Kadın seçiliyken Pilili etek görünmeli');
    await w.click('#astRotL');
    await w.click('[data-ast-pose="phone"]');
    await w.waitForTimeout(550);
    await w.screenshot({ path: path.join(art, 'studio-female-turned.png') });

    // Erkek seçimine geç ve sadece erkek ürünlerinin geldiğini, Rastgele'nin cinsiyeti bozmadığını doğrula
    await w.click('[data-ast-gender="male"]');
    await w.waitForTimeout(250);
    const maleBottoms = await w.locator('[data-opt-pills="bottoms"]').innerText();
    const maleFaces = await w.locator('[data-opt-pills="faceShape"]').innerText();
    assert.ok(!maleBottoms.includes('Pilili etek'), 'Erkek seçiliyken etek görünmemeli');
    assert.ok(maleFaces.includes('Kirli sakallı'), 'Erkek seçiliyken erkek yüz şekilleri görünmeli');
    const beforePills = await w.evaluate(() => [...document.querySelectorAll('.ast-opt-pill.is-active')].map(e => e.textContent).join('|'));
    await w.click('#astRandomAll');
    await w.waitForTimeout(250);
    const afterPills = await w.evaluate(() => [...document.querySelectorAll('.ast-opt-pill.is-active')].map(e => e.textContent).join('|'));
    assert.notEqual(beforePills, afterPills, 'Rastgele butonu bireysel özellikleri değiştirmeli');
    const badgeAfterRand = await w.locator('#astStageBadge').innerText();
    assert.ok(badgeAfterRand.includes('Erkek'), 'Erkek seçiliyken Rastgele cinsiyeti değiştirmemeli');
    await w.click('[data-ast-pose="drinkCoffee"]');
    await w.waitForTimeout(550);
    await w.screenshot({ path: path.join(art, 'studio-male-coffee.png') });

    // Tab 3 & 4
    await w.click('[data-ast-tab="engine"]');
    await w.waitForSelector('.ast-engine-card');
    await w.click('[data-ast-tab="skills"]');
    await w.waitForSelector('#capFields');

    // Ad gir ve ajanı oluştur
    await w.click('[data-ast-tab="profile"]');
    await w.fill('#astNameInput', 'Kerem Stüdyo');
    await w.click('dialog button[type="submit"]');
    await w.waitForSelector('text=Kerem Stüdyo', { timeout: 10000 });

    // 3B Ofis'e geç ve masadaki ajana yakınlaşarak canlı ofis animasyonunu görüntüle
    await w.click('[data-page="office"]');
    await w.waitForSelector('.roster .person', { timeout: 10000 });
    await w.click('.roster .person >> nth=0');
    await w.waitForTimeout(1200);
    await w.screenshot({ path: path.join(art, 'studio-office-closeup.png') });

    assert.equal(errs.length, 0, 'Sayfa hatası oluştu: ' + errs.join('; '));
    console.log('AGENT STUDIO SMOKE PASS');
  } finally {
    await app.close().catch(() => {});
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

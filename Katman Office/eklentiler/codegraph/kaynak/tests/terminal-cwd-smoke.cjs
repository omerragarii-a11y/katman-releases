const { _electron } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = path.resolve(__dirname, '..');
const profile = require('./seeded-profile.cjs')('katman-termcwd-');
const art = path.join(base, '.smoke');
fs.mkdirSync(art, { recursive: true });

const outsideRoot = path.join(profile, 'DisKlasor');
const childRepo = path.join(outsideRoot, 'HedefProje');
fs.mkdirSync(childRepo, { recursive: true });
fs.writeFileSync(path.join(childRepo, 'dis-dosya.txt'), 'disaridaki dosya\n');

const env = { ...process.env, KATMAN_PROFILE: profile };
delete env.ELECTRON_RUN_AS_NODE;

(async () => {
  const app = await _electron.launch({
    executablePath: process.env.KATMAN_EXE || require('electron'),
    args: process.env.KATMAN_EXE ? [] : [base],
    env,
    timeout: 60000
  });
  const errors = [];
  const w = await app.firstWindow();
  w.on('pageerror', e => errors.push(e.message));
  try {
    await w.waitForSelector('#diorama', { timeout: 45000 });
    await w.click('[data-page="terminal"]');
    await w.waitForSelector('#twFootCwd');
    await w.waitForSelector('.xterm');
    await w.waitForTimeout(800);

    // 1. Alt barda çalışma dizini butonuna basınca ağaç açılmalı
    await w.click('#twFootCwd');
    await w.waitForSelector('#twCwdPop:not([hidden])');
    await w.waitForSelector('#twCwdList .tw-cwd-item');
    await w.screenshot({ path: path.join(art, 'terminal-cwd-pop.png') });

    // 2. Üst dizine çık, dışarıdaki DisKlasor -> HedefProje'ye gir ve seç
    await w.click('#twCwdList .tw-cwd-item:has-text(".. (Parent Directory)") .tw-cwd-item-main');
    await w.waitForSelector('#twCwdList .tw-cwd-item:has-text("DisKlasor")');
    await w.click('#twCwdList .tw-cwd-item:has-text("DisKlasor") .tw-cwd-item-main');
    await w.waitForSelector('#twCwdList .tw-cwd-item:has-text("HedefProje")');

    // Arama filtresi testi
    await w.fill('#twCwdSearch', 'Hedef');
    await w.waitForFunction(() => document.querySelectorAll('#twCwdList .tw-cwd-item').length === 1);

    // Klasöre girip "Burayı Seç" ile onayla
    await w.click('#twCwdList .tw-cwd-item:has-text("HedefProje") .tw-cwd-item-main');
    await w.waitForSelector('#twCwdCurrent:has-text("HedefProje")');
    await w.click('#twCwdUseBtn');
    await w.waitForSelector('#twCwdPop', { state: 'hidden' });

    // 3. Alt bar ve Dosyalar paneli yeni dizini göstermeli
    await w.waitForFunction(() => document.querySelector('#twFootCwdText')?.textContent.includes('HedefProje'));
    await w.click('[data-tw-stab="files"]');
    await w.waitForSelector('#twFileList:has-text("dis-dosya.txt")');

    // 4. Canlı PowerShell oturumu yeni dizine geçmiş olmalı
    await w.waitForFunction(() => (document.querySelector('#terminal')?.innerText || '').includes('HedefProje'), {}, { timeout: 15000 });
    await w.evaluate(() => window.katman.do('termwrite', { id: 'shell', data: "Set-Content -Path cwd-kanit.txt -Value 'DISARIDA_OK'\r" }));
    for (let i = 0; i < 60 && !fs.existsSync(path.join(childRepo, 'cwd-kanit.txt')); i++) {
      await w.waitForTimeout(100);
    }
    assert.equal(fs.readFileSync(path.join(childRepo, 'cwd-kanit.txt'), 'utf8').trim(), 'DISARIDA_OK');

    // 5. Yeni açılan bölme de seçilen dizinde başlamalı
    await w.click('#twSplitRight');
    await w.waitForFunction(() => document.querySelectorAll('.tw-pane-card').length === 2);
    const secondId = await w.evaluate(async () => {
      const s = await window.katman.do('state');
      const other = s.terminals.find(t => t.id !== 'shell' && !t.closed);
      return other?.id || '';
    });
    assert.ok(secondId);
    await w.evaluate(id => window.katman.do('termwrite', { id, data: "Set-Content -Path split-kanit.txt -Value 'SPLIT_OK'\r" }), secondId);
    for (let i = 0; i < 60 && !fs.existsSync(path.join(childRepo, 'split-kanit.txt')); i++) {
      await w.waitForTimeout(100);
    }
    assert.equal(fs.readFileSync(path.join(childRepo, 'split-kanit.txt'), 'utf8').trim(), 'SPLIT_OK');

    // 6. Proje klasörüne tek tıkla geri dönülebilmeli
    await w.click('#twFootCwd');
    await w.waitForSelector('#twCwdReset:not([hidden])');
    await w.click('#twCwdReset');
    await w.waitForFunction(() => document.querySelector('#twFootCwdText')?.textContent.includes('Stüdyo'));

    // 7. Üst başlatıcıda motor -> model -> efor dinamik çalışmalı ve shell seçilince gizlenmeli
    await w.selectOption('#twLaunchSelect', 'gemini');
    await w.waitForSelector('#twModelSelect:not([hidden])');
    const geminiModels = await w.locator('#twModelSelect option').allTextContents();
    assert.ok(geminiModels.some(t => /Gemini 4/i.test(t)), 'Antigravity modelleri listelenmedi');
    await w.selectOption('#twLaunchSelect', 'codex');
    const codexModels = await w.locator('#twModelSelect option').allTextContents();
    assert.ok(codexModels.some(t => /GPT-6/i.test(t)), 'Codex modelleri listelenmedi');
    await w.selectOption('#twLaunchSelect', 'claude');
    await w.selectOption('#twModelSelect', 'claude-haiku-5-5');
    await w.waitForSelector('#twEffortSelect', { state: 'hidden' });
    await w.selectOption('#twModelSelect', 'claude-opus-5-5');
    await w.waitForSelector('#twEffortSelect:not([hidden])');
    await w.selectOption('#twLaunchSelect', 'powershell');
    await w.waitForSelector('#twModelSelect', { state: 'hidden' });
    await w.waitForSelector('#twEffortSelect', { state: 'hidden' });
    await w.selectOption('#twLaunchSelect', 'claude');
    await w.screenshot({ path: path.join(art, 'terminal-header.png') });

    // 8. Gerçek xterm.js içinde Shift+Enter göndermeden alt satıra geçmeli
    await w.click('.tw-pane-card[data-session="shell"] .xterm');
    await w.keyboard.type('$x = "SATIR1');
    await w.keyboard.press('Shift+Enter');
    await w.waitForTimeout(150);
    await w.keyboard.type('SATIR2"; Set-Content -Path shift-enter.txt -Value $x');
    await w.keyboard.press('Enter');
    const studioDir = path.join(profile, 'Stüdyo');
    for (let i = 0; i < 60 && !fs.existsSync(path.join(studioDir, 'shift-enter.txt')); i++) {
      await w.waitForTimeout(100);
    }
    assert.ok(fs.existsSync(path.join(studioDir, 'shift-enter.txt')), 'Shift+Enter çok satırlı girdi oluşturamadı');
    const shiftOut = fs.readFileSync(path.join(studioDir, 'shift-enter.txt'), 'utf8').replace(/\r\n/g, '\n').trim();
    assert.equal(shiftOut, 'SATIR1\nSATIR2');

    // 9. Ajantik terminal açıldığında Terminal Bireysel Ajanı etiketi, neon çalışma kenarı ve 3B Ofis görünümü çalışmalı
    await w.selectOption('#twLaunchSelect', 'codex');
    await w.click('#twQuickAiSplit');
    await w.waitForSelector('.tw-pane-card[data-engine="codex"] .tw-pane-role-tag:has-text("Terminal Bireysel Ajanı")');
    const aiSid = await w.locator('.tw-pane-card[data-engine="codex"]').getAttribute('data-session');
    assert.ok(aiSid);
    await w.evaluate(id => window.katman.do('termwrite', { id, data: '\r' }), aiSid);
    await w.waitForTimeout(350);
    const termState = await w.evaluate(id => window.katman.do('state').then(s => s.terminals.find(t => t.id === id)), aiSid);
    assert.equal(termState?.closed, false, 'Ajan terminali kapanmış: ' + JSON.stringify(termState));

    // 3B Ofis görünümünde Bireysel Oda'da Terminal Bireysel Ajanı görünmeli ve oradan terminale dönülebilmeli
    await w.evaluate(() => window.katman.do('setup'));
    await w.click('[data-page="office"]');
    await w.waitForSelector('.scene-name[data-terminal="yes"]', { timeout: 10000 });
    await w.click('.scene-name[data-terminal="yes"]');
    await w.waitForSelector('#officeRail [data-action="watchTerminal"]');
    await w.click('#officeRail [data-action="watchTerminal"]');
    await w.waitForSelector('#terminalPage:not([hidden])');
    await w.evaluate(id => window.katman.do('termClose', { id }), aiSid);

    assert.deepEqual(errors, []);
    console.log('PASS terminal-cwd-smoke');
  } catch (err) {
    const dbg = await w.evaluate(async () => {
      const st = await window.katman.do('state');
      const labels = [...document.querySelectorAll('.scene-name')].map(el => ({
        text: el.textContent,
        term: el.dataset.terminal,
        show: el.dataset.show,
        style: el.getAttribute('style'),
        rect: el.getBoundingClientRect()
      }));
      return { terminals: st.terminals, labels, mainHidden: document.querySelector('#main')?.hidden, dioramaRect: document.querySelector('#diorama')?.getBoundingClientRect() };
    }).catch(e => String(e));
    console.error('OFFICE DEBUG:', JSON.stringify(dbg, null, 2));
    throw err;
  } finally {
    await app.close().catch(() => { });
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});

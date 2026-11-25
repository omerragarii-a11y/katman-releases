const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { _electron } = require('playwright-core');
const seededProfile = require('./seeded-profile.cjs');

async function run() {
  const root = path.resolve(__dirname, '..');
  const profile = seededProfile('katman-board-');
  const env = { ...process.env, KATMAN_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const art = path.join(root, '.smoke');
  fs.mkdirSync(art, { recursive: true });
  const app = await _electron.launch({
    executablePath: process.env.KATMAN_EXE || require('electron'),
    args: process.env.KATMAN_EXE ? [] : [root], env, timeout: 25000,
  });
  try {
    const page = await app.firstWindow({ timeout: 15000 });
    page.setDefaultTimeout(12000);
    await page.locator('[data-action="setup"]').click();
    await page.locator('.roster .person').first().waitFor();
    await page.evaluate(async () => {
      for (const title of ['QA Alpha', 'QA Beta', 'QA Gamma', 'QA Cross-lane']) {
        await window.katman.do('task', { title, description: title });
      }
      const state = await window.katman.do('state');
      const crossLane = state.tasks.find(task => task.title === 'QA Cross-lane');
      await window.katman.do('move', { id: crossLane.id, status: 'Kontrol' });
    });
    await page.locator('[data-page="tasks"]').click();
    const card = title => page.locator('.taskcard').filter({ hasText: title });
    const selection = page.locator('.taskcard.is-selected');
    const expectCount = count => page.waitForFunction(
      n => document.querySelectorAll('.taskcard.is-selected').length === n, count);
    const screenshot = name => page.screenshot({ path: path.join(art, 'board-bulk-' + name + '.png') });

    await page.locator('[data-action="boardSelectMode"]').click();
    await card('QA Alpha').click();
    await card('QA Beta').click();
    await expectCount(2);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.keyboard.press('Delete');
    const confirmation = page.locator('dialog[open]').filter({ hasText: '2 kart silinsin mi?' });
    await confirmation.waitFor();
    await screenshot('confirmation');
    await confirmation.locator('button[type="submit"]').click();
    await card('QA Alpha').waitFor({ state: 'detached' });
    await card('QA Beta').waitFor({ state: 'detached' });
    await card('QA Gamma').waitFor();
    await screenshot('deleted');
    console.log('OK board, two selections, confirmation and deletion');

    await card('QA Gamma').click({ modifiers: ['Control'] });
    await expectCount(1);
    assert.equal(await selection.getAttribute('aria-selected'), 'true');
    await screenshot('ctrl-click');
    await page.keyboard.press('Escape');
    await expectCount(0);
    await page.keyboard.press('Control+a');
    await expectCount(2);
    assert.equal(await page.locator('[data-lane="Kontrol"] .taskcard.is-selected').count(), 1);
    await screenshot('ctrl-a');
    await page.keyboard.press('Escape');
    await expectCount(0);
    assert.equal(await page.locator('.board-bar.is-select-mode').count(), 0);
    await screenshot('escape');
    console.log('OK Ctrl+click, Ctrl+A and Esc');

    await page.evaluate(() => window.katman.do('task', { title: 'QA Delta', description: 'QA Delta' }));
    await card('QA Delta').click({ modifiers: ['Control'] });
    const search = page.locator('#boardSearch');
    await search.fill('QA Gamma');
    await search.press('Control+a');
    assert.equal(await search.evaluate(el => el.selectionEnd - el.selectionStart), 'QA Gamma'.length);
    await page.locator('[data-action="boardSelectAll"]').click();
    await expectCount(1);
    await page.keyboard.press('Delete');
    const body = await page.locator('dialog[open] .bodytext').innerText();
    await screenshot('filtered-confirmation');
    assert.match(body, /^1 kart silinsin mi\?/);
  } finally {
    await app.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

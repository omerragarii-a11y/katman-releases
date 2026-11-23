const { _electron } = require('playwright-core'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const seededProfile = require('./seeded-profile.cjs');

// Yavaş ve çok adımlı sahte Codex: canlı Özet & Detaylı durumlarını yakalamak için adım adım olay yayar.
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
  emit({type:'thread.started',thread_id:'thr-live-1'});
  emit({type:'turn.started'});
  emit({type:'item.started',item:{type:'reasoning'}});
  setTimeout(()=>{
    emit({type:'item.completed',item:{type:'file_change',changes:[{path:'ui/app.js'}]}});
  },1600);
  setTimeout(()=>{
    emit({type:'item.completed',item:{type:'agent_message',text:'Görev başarıyla tamamlandı. Özet raporu hazır.'}});
    emit({type:'turn.completed',usage:{input_tokens:40,output_tokens:20}});
  },5800);
});
`);
  return dir;
}

(async () => {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-live-cli-'));
  makeSlowCodex(binDir);
  const now = Date.now();
  const profile = seededProfile('katman-summary-records-', s => {
    s.agents = s.agents.map(a => ({ ...a, engine: 'codex', enabled: true }));
    const solo = s.agents.find(a => !(s.teams || []).some(t => t.members.includes(a.id))) || s.agents[0];
    s.reports = [
      { id: 'rep-1', time: now - 40000, task: 't-r1', target: solo.id, title: 'Giriş modülü iyileştirme raporu', text: 'Giriş akışı doğrulandı ve testler geçti.', files: [] },
      { id: 'rep-2', time: now - 30000, task: 't-r2', target: solo.id, title: 'Arayüz stil düzenleme raporu', text: 'Özet mod canlı durum göstergesi eklendi.', files: [] },
      { id: 'rep-3', time: now - 20000, task: 't-r3', target: solo.id, title: 'Performans ölçüm raporu', text: 'Açılış süresi %18 kısaltıldı.', files: [] },
      { id: 'rep-4', time: now - 10000, task: 't-r4', target: solo.id, title: 'Güvenlik tarama raporu', text: 'Kritik bulgu saptanmadı.', files: [] }
    ];
    s.decisions = [
      { id: 'dec-1', time: now - 40000, agent: solo.id, task: 't-d1', title: 'Önbellek stratejisi kararı', detail: 'Redis yerine yerel bellek önbelleği kullanıldı.', status: 'Kaydedildi' },
      { id: 'dec-2', time: now - 30000, agent: solo.id, task: 't-d2', title: 'API sürümleme tercihi', detail: 'v1 yol öneki korundu.', status: 'Yanıtlandı', answer: 'Evet, v1 korunsun.' },
      { id: 'dec-3', time: now - 20000, agent: solo.id, task: 't-d3', title: 'Eski oturum sorusu', detail: 'Oturum kapanınca kalan soru.', status: 'Oturum kapandı' },
      { id: 'dec-4', time: now - 10000, agent: solo.id, task: 't-d4', title: 'Tema paleti seçimi', detail: 'Koyu zeytin paleti onaylandı.', status: 'Kaydedildi' }
    ];
    s.feed = [
      { id: 'feed-1', time: now - 50000, type: 'done', title: 'Giriş modülü tamamlandı', agent: solo.id, task: 't-r1' },
      { id: 'feed-2', time: now - 40000, type: 'error', title: 'Örnek uyarı kaydı', agent: solo.id, task: 't-r2' },
      { id: 'feed-3', time: now - 30000, type: 'tool', title: 'Dosya okundu', agent: solo.id, task: 't-r3' },
      { id: 'feed-4', time: now - 20000, type: 'done', title: 'Performans testi geçti', agent: solo.id, task: 't-r4' }
    ];
    s.notebook = [
      { id: 'note-1', kind: 'text', title: 'Mimari not', body: 'İlk not içeriği', scene: '' },
      { id: 'note-2', kind: 'text', title: 'Yayın kontrolü', body: 'İkinci not içeriği', scene: '' },
      { id: 'note-3', kind: 'text', title: 'Ekip notu', body: 'Üçüncü not içeriği', scene: '' }
    ];
    return s;
  });

  const env = { ...process.env, KATMAN_PROFILE: profile, PATH: binDir + path.delimiter + (process.env.PATH || '') };
  delete env.ELECTRON_RUN_AS_NODE;
  const base = path.resolve(__dirname, '..');
  const app = await _electron.launch({ executablePath: require('electron'), args: [base], env, timeout: 60000 });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(30000);
    const errors = [];
    w.on('pageerror', e => errors.push(e.message));
    fs.mkdirSync('.smoke', { recursive: true });

    // 1) Bireysel Sohbet -> Özet Modda canlı durum göstergesi + Detaylı Mod geçişi
    await w.click('[data-page="chat"]');
    await w.waitForSelector('#chatInput');
    await w.click('[data-activity-view="ozet"]').catch(() => { });
    await w.fill('#chatInput', 'Canlı özet durum testi');
    await w.click('.conversation-send');

    // Özet modda #chatSummaryLive görünür, #chatSteps gizli olmalı
    await w.waitForSelector('#chatSummaryLive .summary-live-row', { state: 'visible', timeout: 10000 });
    assert.equal(await w.locator('#chatSteps').isVisible(), false, 'Özet modda #chatSteps gizli olmalı');
    assert.ok(await w.locator('#chatSummaryLive .summary-live-avatar').isVisible(), 'Ajan avatarı görünmeli');
    assert.ok(await w.locator('#chatSummaryLive .st-anim').isVisible(), 'Animasyon göstergesi görünmeli');
    const initialSumText = await w.locator('#chatSummaryLive').textContent();
    assert.match(initialSumText, /sn/, 'Canlı geçen süre (sn) görünmeli');

    // Dosya yazma olayını bekle (app.js + Kod düzenliyor)
    await w.waitForSelector('#chatSummaryLive .summary-live-file', { state: 'visible', timeout: 8000 });
    const fileSumText = await w.locator('#chatSummaryLive').textContent();
    assert.match(fileSumText, /app\.js/, 'Özet modda düzenlenen kısa dosya adı görünmeli');
    assert.match(fileSumText, /Kod düzenliyor/, 'Görev 3 durum metni görünmeli');
    await w.screenshot({ path: '.smoke/ozet-canli-bireysel.png' });

    // Detaylı moda geçerken #chatSteps görünür, #chatSummaryLive gizli olmalı
    await w.click('[data-activity-view="detayli"]');
    await w.waitForSelector('#chatSteps .step-cards.is-running', { state: 'visible', timeout: 5000 });
    assert.equal(await w.locator('#chatSummaryLive').isVisible(), false, 'Detaylı modda #chatSummaryLive gizli olmalı');
    await w.screenshot({ path: '.smoke/detayli-canli-bireysel.png' });

    // Özet moda dön ve bitişte canlı göstergenin temizlenmesini + canlı el sallayan rapor avatarını doğrula
    await w.click('[data-activity-view="ozet"]');
    await w.waitForFunction(() => !document.querySelector('#chatSummaryLive .summary-live-row'), null, { timeout: 12000 });
    await w.waitForSelector('.report-card', { state: 'visible', timeout: 8000 });
    await w.waitForSelector('.living-avatar.is-wave', { state: 'visible', timeout: 5000 });
    await w.screenshot({ path: '.smoke/rapor-canli-neon-avatar.png' });

    // 2) Normal CLI Sohbet -> Özet Modda canlı durum göstergesi
    await w.click('.session-new > summary');
    await w.click('.session-new [data-action="newNormalChat"]');
    await w.waitForSelector('#normalComposer #chatInput');
    await w.fill('#chatInput', 'Normal CLI canlı özet testi');
    await w.click('#normalComposer .conversation-send');
    await w.waitForSelector('#normalSummaryLive .summary-live-row', { state: 'visible', timeout: 10000 });
    assert.equal(await w.locator('#normalSteps').isVisible(), false, 'Normal CLI Özet modda #normalSteps gizli olmalı');
    const normalText = await w.locator('#normalSummaryLive').textContent();
    assert.match(normalText, /Codex/);
    assert.match(normalText, /sn/);
    await w.screenshot({ path: '.smoke/ozet-canli-normal.png' });
    await w.waitForFunction(() => !document.querySelector('#normalSummaryLive .summary-live-row'), null, { timeout: 12000 });

    // 3) Raporlar sayfası: tek tek silme, çoklu seçimle silme ve tümünü silme
    await w.click('[data-page="reports"]');
    await w.waitForSelector('article.record');
    const initialRepCount = await w.locator('article.record').count();
    assert.ok(initialRepCount >= 4, 'Başlangıçta en az 4 rapor olmalı: ' + initialRepCount);
    await w.locator('article.record .record-checkbox').nth(0).check();
    await w.locator('article.record .record-checkbox').nth(1).check();
    await w.waitForSelector('[data-action="deleteSelectedRecords"]');
    await w.screenshot({ path: '.smoke/raporlar-silme.png' });

    // Seçilileri sil (2)
    await w.click('[data-action="deleteSelectedRecords"]');
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(expected => document.querySelectorAll('article.record').length === expected, initialRepCount - 2, { timeout: 6000 });

    // Tek tek sil (1)
    await w.locator('article.record .record-del-btn').first().click();
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(expected => document.querySelectorAll('article.record').length === expected, initialRepCount - 3, { timeout: 6000 });

    // Tümünü sil
    await w.click('[data-action="deleteAllRecords"]');
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(() => document.querySelectorAll('article.record').length === 0, null, { timeout: 6000 });

    // 4) Kararlar sayfası: tek tek silme + tümünü seçip topluca silme
    await w.click('[data-page="decisions"]');
    await w.waitForSelector('article.record');
    assert.equal(await w.locator('article.record').count(), 4, '4 karar görünmeli');
    await w.screenshot({ path: '.smoke/kararlar-silme.png' });

    // Tek tek sil
    await w.locator('article.record .record-del-btn').first().click();
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(() => document.querySelectorAll('article.record').length === 3, null, { timeout: 6000 });

    // Tümünü seç -> Seçilileri sil (3)
    await w.check('#recordsSelectAll');
    await w.waitForSelector('[data-action="deleteSelectedRecords"]');
    await w.click('[data-action="deleteSelectedRecords"]');
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(() => document.querySelectorAll('article.record').length === 0, null, { timeout: 6000 });

    // 5) Yetenekler, Eklentiler ve MCP -> Canlı Yeniden Tara (diskte yeni skill oluşturup yeniden tara!)
    await w.click('[data-page="agents"]');
    await w.click('[data-action="peopleTab"]');
    await w.click('[data-action="agent"]');
    await w.waitForSelector('#astStudio');
    await w.click('[data-ast-tab="skills"]');
    await w.waitForSelector('#capRescanBtn', { state: 'visible' });
    const projDir = path.join(profile, 'Stüdyo');
    for (const sub of ['.codex', '.claude', '.gemini', '.agents']) {
      const newSkillDir = path.join(projDir, sub, 'skills', 'canli-yeni-yetenek');
      fs.mkdirSync(newSkillDir, { recursive: true });
      fs.writeFileSync(path.join(newSkillDir, 'SKILL.md'), '---\nname: canli-yeni-yetenek\ndescription: Yeniden tarama testi\n---\n');
    }
    await w.click('#capRescanBtn');
    await w.waitForFunction(() => document.querySelector('#capFields')?.textContent?.includes('canli-yeni-yetenek'), null, { timeout: 10000 });
    await w.screenshot({ path: '.smoke/yetenekler-yeniden-tara.png' });
    await w.click('#modal [data-action="close"]');

    // 6) Kanban Görev Kartı: Düzenle/Önizleme, Kopyala, Markdown kaydet (boşluk dolduran Görev 1.md), dosya yolu, Warp/Claude/Codex çekmeceleri
    await w.click('[data-page="tasks"]');
    await w.waitForSelector('.board-new-btn');
    await w.click('.board-new-btn');
    await w.waitForSelector('#taskCopyBtn');
    await w.fill('#modal textarea[name="description"]', '# Örnek Kanban Görevi\n- Kopyala ve Markdown kaydet testi\n- Warp, Claude Desktop ve Codex aktarımı');

    // Önizleme geçişi
    await w.click('[data-task-mode="preview"]');
    await w.waitForSelector('#taskMdPreview', { state: 'visible' });
    assert.match(await w.locator('#taskMdPreview').textContent(), /Örnek Kanban Görevi/);
    await w.click('[data-task-mode="edit"]');

    // Kopyala
    await w.click('#taskCopyBtn');
    await w.waitForFunction(() => document.querySelector('#taskCopyBtn')?.textContent?.includes('Kopyalandı'), null, { timeout: 4000 });

    // Markdown kaydet -> Katman Office/Kanban Markdown Dosyaları/Görev 1.md
    await w.click('#taskSaveMdBtn');
    await w.waitForSelector('#taskMdPathBar', { state: 'visible', timeout: 6000 });
    const mdPathShown = await w.locator('#taskMdPathText').textContent();
    assert.equal(mdPathShown, 'Katman Office/Kanban Markdown Dosyaları/Görev 1.md');
    const diskMd1 = path.join(projDir, 'Katman Office', 'Kanban Markdown Dosyaları', 'Görev 1.md');
    assert.ok(fs.existsSync(diskMd1), 'Görev 1.md diske kaydedilmiş olmalı');

    // Warp çekmecesi açılır
    await w.click('#taskSendWarpBtn');
    await w.waitForSelector('#taskTransferDrawer', { state: 'visible', timeout: 6000 });
    await w.waitForSelector('#warpGoBtn', { state: 'visible', timeout: 10000 });
    await w.screenshot({ path: '.smoke/kanban-kart-warp-markdown.png' });

    // Claude Desktop & Codex çekmeceleri açılır
    await w.click('#taskSendClaudeBtn');
    await w.waitForSelector('#deskGoBtn', { state: 'visible', timeout: 10000 });
    await w.click('#taskSendCodexBtn');
    await w.waitForSelector('#deskGoBtn', { state: 'visible', timeout: 10000 });
    await w.click('#taskTransferDrawer [data-close-drawer]');

    // Kartı panoya kaydet -> kart üzerinde Görev 1.md rozeti görünmeli
    await w.click('#modal button[value="save"]');
    await w.waitForSelector('.taskcard-pill.is-md', { state: 'visible', timeout: 6000 });
    assert.match(await w.locator('.taskcard-pill.is-md').first().textContent(), /Görev 1\.md/);

    // Görev 1.md diskten silinince yeni kart Görev 1.md almalı (boşluk doldurma!)
    fs.unlinkSync(diskMd1);
    await w.click('.board-new-btn');
    await w.waitForSelector('#taskSaveMdBtn');
    await w.fill('#modal textarea[name="description"]', 'Silinen 1 yerine yeni görev');
    await w.click('#taskSaveMdBtn');
    await w.waitForSelector('#taskMdPathBar', { state: 'visible', timeout: 6000 });
    assert.equal(await w.locator('#taskMdPathText').textContent(), 'Katman Office/Kanban Markdown Dosyaları/Görev 1.md');
    await w.click('#modal [data-action="close"]');

    // 7) Dosyalar: VS Code tarzı kod editörü, boş klasörde akıllı .html dosya oluşturma ve düzenleme/kaydetme
    await w.click('[data-page="files"]');
    await w.waitForSelector('#vscNewFolderBtn');
    // Boş klasör oluştur
    await w.click('#vscNewFolderBtn');
    await w.waitForSelector('dialog[open] input[name="name"]');
    await w.fill('dialog[open] input[name="name"]', 'web-demo');
    await w.click('dialog[open] button[type="submit"]');
    await w.waitForFunction(() => document.querySelector('#vscTargetBar')?.textContent?.includes('web-demo'), null, { timeout: 6000 });

    // Boş klasörün içine akıllı şablonla index.html oluştur
    await w.click('#vscNewFileBtn');
    await w.waitForSelector('#newFileName');
    await w.fill('#newFileName', 'index.html');
    await w.waitForFunction(() => document.querySelector('#newFileSmartHint')?.textContent?.includes('HTML5'), null, { timeout: 4000 });
    await w.click('dialog[open] button[type="submit"]');
    await w.waitForSelector('#vscTextarea', { state: 'visible', timeout: 6000 });
    const initHtml = await w.inputValue('#vscTextarea');
    assert.match(initHtml, /<!DOCTYPE html>/i, 'Akıllı HTML5 şablonu otomatik oluşturulmalı');
    await w.fill('#vscTextarea', initHtml.replace('<h1>index</h1>', '<h1>Katman VS Code Editörü</h1>'));
    await w.click('[data-vsc-act="save"]');
    await w.waitForTimeout(300);
    const savedHtml = fs.readFileSync(path.join(projDir, 'web-demo', 'index.html'), 'utf8');
    assert.match(savedHtml, /Katman VS Code Editörü/, 'Düzenlenen dosya diske kaydedilmiş olmalı');
    await w.screenshot({ path: '.smoke/dosyalar-vscode-editor.png' });

    // Okuma moduna dön (Düzenle butonu sağ üstte görünmeli + sözdizimi renklendirmeli)
    await w.click('[data-vsc-act="cancel"]');
    await w.waitForSelector('[data-vsc-act="edit"]', { state: 'visible', timeout: 4000 });
    await w.waitForSelector('.vsc-code-view .tok-tag', { state: 'visible', timeout: 4000 });

    // Boş alana sol tıkla -> hedef "Proje kökü" olmalı; sağ tıkla -> VS Code bağlam menüsü açılmalı
    await w.click('#fileStructure .vsc-tree-void', { position: { x: 40, y: 70 } });
    await w.waitForFunction(() => document.querySelector('#vscTargetBar')?.textContent?.includes('Proje kökü'), null, { timeout: 4000 });
    await w.click('#fileStructure .vsc-tree-void', { button: 'right', position: { x: 60, y: 80 } });
    await w.waitForSelector('#vscCtxMenu [data-vsc-ctx="newFile"]', { state: 'visible', timeout: 4000 });
    await w.screenshot({ path: '.smoke/dosyalar-bos-alan-menu.png' });
    await w.click('#vscCtxMenu [data-vsc-ctx="newFile"]');
    await w.waitForSelector('#newFileName', { state: 'visible', timeout: 4000 });
    assert.match(await w.locator('dialog[open] small.mono').first().textContent(), /Proje kökü/, 'Boş alandan yeni dosya modalı proje kökünü hedeflemeli');
    await w.fill('#newFileName', 'kok-dosya.js');
    await w.click('dialog[open] button[type="submit"]');
    await w.waitForFunction(() => document.querySelector('#fileHead')?.textContent?.includes('kok-dosya.js'), null, { timeout: 6000 });
    assert.ok(fs.existsSync(path.join(projDir, 'kok-dosya.js')), 'Boş alandan oluşturulan dosya proje köküne kaydedilmeli');

    // Proje kod istatistikleri (kompakt üst hap + ağaç alt şeridi + dil dağılımı penceresi)
    await w.waitForFunction(() => /klasör/.test(document.querySelector('#vscStatsPill')?.textContent || '') && /satır/.test(document.querySelector('#vscStatsPill')?.textContent || ''), null, { timeout: 6000 });
    await w.click('#vscStatsPill');
    await w.waitForSelector('.vsc-kpi-grid .vsc-kpi', { state: 'visible', timeout: 6000 });
    await w.screenshot({ path: '.smoke/dosyalar-proje-istatistikleri.png' });
    await w.click('#modal [data-action="close"]');

    // 8) Bildirimler, Çalışma Akışı & Proje Not Defteri: tek tek ve topluca silme
    await w.click('[data-action="notifications"]');
    await w.waitForSelector('#notifDeleteAll', { state: 'visible', timeout: 6000 });
    const notifStart = await w.locator('[data-notif-del]').count();
    assert.ok(notifStart >= 3, 'Başlangıçta en az 3 proje bildirimi olmalı: ' + notifStart);
    await w.screenshot({ path: '.smoke/bildirimler-silme.png' });
    await w.locator('[data-notif-del]').first().click();
    await w.waitForFunction(exp => document.querySelectorAll('[data-notif-del]').length === exp, notifStart - 1, { timeout: 6000 });
    await w.click('#notifDeleteAll');
    await w.waitForFunction(() => document.querySelectorAll('[data-notif-del]').length === 0, null, { timeout: 6000 });
    await w.click('#modal [data-action="close"]');

    // Çalışma akışı: tek tek ve tümünü sil
    await w.click('[data-action="inbox"]');
    await w.waitForSelector('#inboxDeleteAll', { state: 'visible', timeout: 6000 });
    const inboxStart = await w.locator('[data-inbox-del]').count();
    assert.ok(inboxStart >= 1, 'Çalışma akışında kayıt olmalı');
    await w.screenshot({ path: '.smoke/calisma-akisi-silme.png' });
    await w.locator('[data-inbox-del]').first().click();
    await w.waitForFunction(exp => document.querySelectorAll('[data-inbox-del]').length === exp, inboxStart - 1, { timeout: 6000 });
    if (inboxStart - 1 > 0) {
      await w.click('#inboxDeleteAll');
      await w.waitForFunction(() => document.querySelectorAll('[data-inbox-del]').length === 0, null, { timeout: 6000 });
    }
    await w.click('#modal [data-action="close"]');

    // Proje Not Defteri (Çalışma kağıdı): tek tek ve tümünü sil
    await w.click('[data-action="notebook"]');
    await w.waitForSelector('[data-delete-all-notes]', { state: 'visible', timeout: 6000 });
    assert.equal(await w.locator('[data-delete-note]').count(), 3, 'Başlangıçta 3 not olmalı');
    await w.screenshot({ path: '.smoke/not-defteri-silme.png' });
    await w.locator('[data-delete-note]').first().click();
    await w.waitForFunction(() => document.querySelectorAll('[data-delete-note]').length === 2, null, { timeout: 6000 });
    await w.click('[data-delete-all-notes]');
    await w.waitForFunction(() => document.querySelectorAll('[data-delete-note]').length === 0, null, { timeout: 6000 });
    await w.click('#modal [data-action="close"]');

    // 9) Kaynak Kontrolü -> Geçmiş: gerçek Git commit'lerinde tek tek ve topluca silme
    const { execFileSync } = require('node:child_process');
    const gitExec = args => execFileSync('git', args, { cwd: projDir, stdio: 'pipe' });
    gitExec(['init']);
    gitExec(['config', 'user.name', 'Katman Test']);
    gitExec(['config', 'user.email', 'test@katman.local']);
    fs.writeFileSync(path.join(projDir, 'a.txt'), 'bir\n');
    gitExec(['add', 'a.txt']); gitExec(['commit', '-m', 'İlk commit']);
    fs.writeFileSync(path.join(projDir, 'b.txt'), 'iki\n');
    gitExec(['add', 'b.txt']); gitExec(['commit', '-m', 'İkinci commit']);
    fs.writeFileSync(path.join(projDir, 'c.txt'), 'üç\n');
    gitExec(['add', 'c.txt']); gitExec(['commit', '-m', 'Üçüncü commit']);

    await w.click('[data-page="git"]');
    await w.waitForSelector('[data-action="gitTab"][data-id="history"]', { state: 'visible', timeout: 8000 });
    await w.click('[data-action="gitTab"][data-id="history"]');
    await w.waitForSelector('.git-hist-row', { state: 'visible', timeout: 6000 });
    assert.equal(await w.locator('.git-hist-row').count(), 3, '3 commit görünmeli');
    await w.screenshot({ path: '.smoke/git-gecmis-silme.png' });

    // Tek tek sil (en güncel commit)
    await w.locator('[data-git-del]').first().click();
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(() => document.querySelectorAll('.git-hist-row').length === 2, null, { timeout: 8000 });

    // Çoklu seçimle kalan 2 commit'i sil (dosyalar korunmalı!)
    await w.check('#gitHistSelectAll');
    await w.waitForSelector('#gitHistDeleteSel', { state: 'visible', timeout: 4000 });
    await w.click('#gitHistDeleteSel');
    await w.waitForSelector('dialog[open] button.danger[type="submit"]');
    await w.click('dialog[open] button.danger[type="submit"]');
    await w.waitForFunction(() => document.querySelectorAll('.git-hist-row').length === 0, null, { timeout: 8000 });
    assert.ok(fs.existsSync(path.join(projDir, 'a.txt')), 'Dosya değişiklikleri korunmuş olmalı');

    // 9b) Sadece o sohbet oturumunda değişen dosyalar paneli (ilgisiz repo dosyaları GÖSTERİLMEZ, geri al / kabul et butonu YOK)
    fs.writeFileSync(path.join(projDir, 'ilgisiz-dosya.js'), 'export const unrelated = 1;\n');
    await w.click('[data-page="chat"]');
    await w.waitForSelector('#chatLog', { state: 'visible', timeout: 6000 });
    assert.equal(await w.locator('#chatChangesDock [data-cd-reject-all]').count(), 0, 'Tümünü geri al butonu olmamalı');
    assert.equal(await w.locator('#chatChangesDock [data-cd-accept-all]').count(), 0, 'Tümünü kabul et butonu olmamalı');
    assert.ok(await w.evaluate(() => Boolean(document.querySelector('.conversation-thread #chatChangesDock'))), 'Değişen dosyalar paneli adımların altında sohbet akışı içinde olmalı');
    const dockText = await w.locator('#chatChangesDock').textContent();
    assert.ok(!dockText.includes('ilgisiz-dosya.js'), 'Oturum dışı ilgisiz repo dosyaları sohbet panelinde görünmemeli');

    // 10) Terminal çoklu sekme: iki katmanlı üst bar ve + ile sıkışmadan birden fazla terminal sekmesi açma
    await w.click('[data-page="terminal"]');
    await w.waitForSelector('#twNewWs', { state: 'visible', timeout: 10000 });
    await w.click('#twNewWs');
    await w.waitForFunction(() => document.querySelectorAll('#twTabsRail .tw-ws-tab').length === 2, null, { timeout: 8000 });
    await w.click('#twNewWs');
    await w.waitForFunction(() => document.querySelectorAll('#twTabsRail .tw-ws-tab').length === 3, null, { timeout: 8000 });
    await w.click('#twNewWs');
    await w.waitForFunction(() => document.querySelectorAll('#twTabsRail .tw-ws-tab').length === 4, null, { timeout: 8000 });
    const tabMetrics = await w.evaluate(() => {
      const tabs = [...document.querySelectorAll('#twTabsRail .tw-ws-tab')];
      return tabs.map(t => ({ text: t.querySelector('.tw-ws-tab-name')?.textContent || '', w: Math.round(t.getBoundingClientRect().width) }));
    });
    assert.equal(tabMetrics.length, 4, '4 terminal sekmesi görünmeli');
    assert.ok(tabMetrics.every(t => t.w >= 80), 'Terminal sekmeleri sıkışmamalı: ' + JSON.stringify(tabMetrics));
    await w.screenshot({ path: '.smoke/terminal-coklu-sekmeler.png' });

    // 10b) Tüm terminalleri kapatabilme -> "Açık terminal yok" boş durumu + tek tıkla yeniden açma
    for (let i = 4; i >= 1; i--) {
      await w.locator('#twTabsRail .tw-ws-tab-close').first().click();
      await w.waitForFunction(exp => document.querySelectorAll('#twTabsRail .tw-ws-tab').length === exp, i - 1, { timeout: 6000 });
    }
    await w.waitForSelector('#twEmptyState', { state: 'visible', timeout: 6000 });
    await w.screenshot({ path: '.smoke/terminal-bos-durum.png' });
    await w.click('[data-tw-empty-launch="powershell"]');
    await w.waitForFunction(() => document.querySelectorAll('#twTabsRail .tw-ws-tab').length === 1, null, { timeout: 8000 });

    // 10b2) Terminalde fareyle tıklayıp kelime sağına konumlanma ve seçip Backspace ile silme
    await w.waitForSelector('#terminal .tw-xterm-host .xterm-screen', { state: 'visible', timeout: 8000 });
    await w.waitForTimeout(1200);
    await w.locator('#terminal .tw-xterm-host .xterm-screen').first().click();
    await w.keyboard.type('denemekelime', { delay: 18 });
    await w.waitForTimeout(350);
    // Önce 4 kez sola git (kelime içine), sonra aynı satırda kelimenin sağına fareyle tıkla ve 'SON' yaz
    for (let i = 0; i < 4; i++) await w.keyboard.press('ArrowLeft');
    await w.waitForTimeout(150);
    const clickPt = await w.evaluate(() => {
      const host = document.querySelector('#terminal .tw-xterm-host');
      const scr = host?.querySelector('.xterm-screen');
      const rect = scr?.getBoundingClientRect();
      if (!rect) return null;
      const rows = document.querySelectorAll('#terminal .tw-xterm-host .xterm-rows > div');
      let targetIdx = 0;
      rows.forEach((r, idx) => { if ((r.textContent || '').includes('denemekelime')) targetIdx = idx; });
      const rowRect = rows[targetIdx]?.getBoundingClientRect();
      const y = rowRect ? (rowRect.top + rowRect.height / 2) : (rect.top + 12);
      return { x: rect.left + Math.min(rect.width - 20, 420), y };
    });
    if (clickPt) {
      await w.mouse.click(clickPt.x, clickPt.y);
      await w.waitForTimeout(250);
      await w.keyboard.type('SON', { delay: 18 });
      await w.waitForTimeout(350);
    }
    const lineAfterClick = await w.evaluate(() => {
      const rows = [...document.querySelectorAll('#terminal .tw-xterm-host .xterm-rows > div')];
      return rows.map(r => r.textContent || '').find(t => t.includes('denemekelime')) || '';
    });
    assert.ok(lineAfterClick.includes('denemekelimeSON'), 'Kelimenin sağına fareyle tıklayınca imleç sona gelmeli: ' + JSON.stringify(lineAfterClick));

    // Şimdi 'denemekelimeSON' üzerine fareyle sürükleyip seç ve Backspace ile komple sil
    const dragPts = await w.evaluate(() => {
      const scr = document.querySelector('#terminal .tw-xterm-host .xterm-screen');
      const rows = [...document.querySelectorAll('#terminal .tw-xterm-host .xterm-rows > div')];
      const idx = rows.findIndex(r => (r.textContent || '').includes('denemekelimeSON'));
      if (!scr || idx < 0) return null;
      const rect = scr.getBoundingClientRect();
      const txt = rows[idx].textContent || '';
      const startCol = txt.indexOf('denemekelimeSON');
      const cellW = rect.width / Math.max(1, txt.length || 80);
      const rowRect = rows[idx].getBoundingClientRect();
      const y = rowRect.top + rowRect.height / 2;
      return {
        x1: rect.left + startCol * cellW + 2,
        x2: rect.left + (startCol + 22) * cellW,
        y
      };
    });
    if (dragPts) {
      await w.mouse.move(dragPts.x1, dragPts.y);
      await w.mouse.down();
      await w.mouse.move(dragPts.x2, dragPts.y, { steps: 6 });
      await w.mouse.up();
      await w.waitForTimeout(200);
      await w.keyboard.press('Backspace');
      await w.waitForTimeout(450);
    }
    const lineAfterDel = await w.evaluate(() => {
      const rows = [...document.querySelectorAll('#terminal .tw-xterm-host .xterm-rows > div')];
      return rows.map(r => r.textContent || '').join('\n');
    });
    assert.ok(!lineAfterDel.includes('denemekelime'), 'Fareyle seçilip Backspace basılan kelime tamamen silinmeli: ' + JSON.stringify(lineAfterDel.slice(-200)));

    // 10c) Kanban kartından "Katman Terminal'e gönder" çekmecesi açık terminali algılayıp göndermeli
    await w.click('[data-page="board"]');
    await w.waitForSelector('.task-card', { state: 'visible', timeout: 6000 });
    await w.locator('.task-card').first().click();
    await w.waitForSelector('#taskSendKatmanTermBtn', { state: 'visible', timeout: 6000 });
    await w.click('#taskSendKatmanTermBtn');
    await w.waitForSelector('input[name="ktTermTarget"]', { state: 'visible', timeout: 6000 });
    await w.screenshot({ path: '.smoke/kanban-katman-terminal-gonder.png' });
    await w.click('#ktTermGoBtn');
    await w.waitForSelector('#terminal .tw-pane-card', { state: 'visible', timeout: 8000 });

    // 11) Ajanlar + Takımlar 3B Karakter Vitrini + Modern Takım Ayarları Stüdyosu
    await w.click('[data-page="agents"]');
    await w.waitForSelector('.agent-showcase-card canvas.voxel-figure-stage', { state: 'visible', timeout: 6000 });
    await w.screenshot({ path: '.smoke/ajanlar-3d-vitrin.png' });
    await w.click('[data-action="teamsTab"]');
    await w.waitForSelector('.mgmt-leader-box.is-3d canvas.voxel-figure-stage', { state: 'visible', timeout: 6000 });
    await w.screenshot({ path: '.smoke/takimlar-3d-lider.png' });
    await w.waitForSelector('[data-action="teamOverview"]', { state: 'visible', timeout: 6000 });
    await w.locator('[data-action="teamOverview"]').first().click();
    await w.waitForSelector('.team-inspector-studio .team-flow .team-map-person .tis-map-figure canvas', { state: 'visible', timeout: 6000 });
    await w.screenshot({ path: '.smoke/takim-ayarlari-modern.png' });
    await w.click('[data-tis-view="add-member"]');
    await w.waitForSelector('.tis-existing-card', { state: 'visible', timeout: 6000 });
    assert.equal(await w.locator('#tisExistingRole').count(), 0, 'Mevcut ajan eklerken çakışan ikinci rol seçicisi olmamalı');
    await w.screenshot({ path: '.smoke/takim-mevcut-ajan-ekle.png' });
    await w.click('#modal [data-action="close"]');

    // 11b) Modern Rol Stüdyosu (canlı önizleme, şablon galerisi, davranış kartları ve hızlı talimat blokları)
    await w.click('[data-action="rolesTab"]');
    await w.waitForSelector('.page-bar-right [data-action="role"]', { state: 'visible', timeout: 6000 });
    await w.locator('.page-bar-right [data-action="role"]').click();
    await w.waitForSelector('#roleStudio .rst-kind-card', { state: 'visible', timeout: 6000 });
    await w.locator('#roleStudio [data-rst-tpl]').nth(1).click();
    await w.locator('#roleStudio [data-rst-chip]').first().click();
    await w.screenshot({ path: '.smoke/rol-studyo-modern.png' });
    await w.click('#modal [data-action="close"]');

    // 11c) Kod Araçları (9 araç, Denetle penceresi ve global kurulumda kurulu motor kilidi)
    await w.click('[data-page="motors"]');
    await w.waitForSelector('[data-tools-tab="code"]', { state: 'visible', timeout: 6000 });
    await w.click('[data-tools-tab="code"]');
    await w.waitForSelector('.tool-card', { state: 'visible', timeout: 10000 });
    assert.equal(await w.locator('.tool-card').count(), 9, '9 kod aracı görünmeli (Token Optimizer + drona23 dahil)');
    await w.screenshot({ path: '.smoke/kod-araclari-9.png' });
    await w.locator('.tool-card [data-tools="verify"]').first().click();
    await w.waitForSelector('#toolVerifyOut .tool-verify-sec', { state: 'visible', timeout: 10000 });
    await w.screenshot({ path: '.smoke/kod-araci-denetle.png' });
    await w.click('#modal [data-action="close"]');

    // 12) 3B Ofis görünümü + FPS Kamera (Otopark doğuş, otomatik kapı, frustum culling ve 3B çıkış)
    await w.click('[data-page="office"]');
    await w.waitForSelector('canvas', { state: 'visible', timeout: 10000 });
    await w.waitForTimeout(800);
    await w.screenshot({ path: '.smoke/ofis-3d-canli.png' });

    await w.click('[data-action="fps"]');
    await w.waitForSelector('.fps-hud:not([hidden])', { state: 'visible', timeout: 6000 });
    assert.match(await w.locator('[data-fps-zone]').textContent(), /Otopark/, 'FPS karakteri Otoparkta başlamalı');
    await w.waitForTimeout(350);
    await w.screenshot({ path: '.smoke/ofis-fps-otopark.png' });

    // W + Shift ile otomatik sürgülü cam kapıya yürüyüp ofis girişine ilerle
    await w.keyboard.down('ShiftLeft');
    await w.keyboard.down('KeyW');
    await w.waitForTimeout(1600);
    await w.keyboard.up('KeyW');
    await w.keyboard.up('ShiftLeft');
    await w.waitForTimeout(350);
    const zoneAfterWalk = await w.locator('[data-fps-zone]').textContent();
    assert.ok(zoneAfterWalk !== 'Otopark', 'Otomatik kapıdan geçip içeri yürüyebilmeli (konum: ' + zoneAfterWalk + ')');
    const cullText = await w.locator('[data-fps-cull]').textContent();
    assert.match(cullText, /Optimizasyon · \d+\/\d+ alan/, 'Unity tarzı frustum culling göstergesi aktif olmalı');
    await w.screenshot({ path: '.smoke/ofis-fps-iceri.png' });

    // "3B Görünüme Çık" ile izometrik görünüme dön
    await w.click('[data-fps-act="exit"]');
    await w.waitForSelector('.fps-hud', { state: 'hidden', timeout: 6000 });
    await w.waitForSelector('.segment button[data-action="iso"].selected', { state: 'visible', timeout: 4000 });

    assert.deepEqual(errors, []);
    console.log('PASS: Tüm 12 akış (FPS dahil) eksiksiz geçti.');
  } finally {
    await app.close();
    try { fs.rmSync(binDir, { recursive: true, force: true }) } catch { }
  }
})().catch(e => { console.error(e); process.exitCode = 1 });

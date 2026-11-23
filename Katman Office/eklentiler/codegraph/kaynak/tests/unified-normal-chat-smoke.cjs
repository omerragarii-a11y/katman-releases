const {_electron}=require('playwright-core'),fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const seededProfile=require('./seeded-profile.cjs');

function makeFakeCodex(dir){
  const pkg=path.join(dir,'node_modules','@openai','codex');
  fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  fs.writeFileSync(path.join(pkg,'fake.js'),`
if(process.argv.includes('--version')){console.log('codex-cli 0.171.0-test');process.exit(0)}
if(process.argv.includes('app-server'))process.exit(1);
let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',d=>input+=d);
process.stdin.on('end',()=>{
  const emit=o=>process.stdout.write(JSON.stringify(o)+'\\n');
  emit({type:'thread.started',thread_id:'thr-smoke-1'});
  emit({type:'item.completed',item:{type:'command_execution',command:'npm test',aggregated_output:'ok',exit_code:0}});
  let text='Normal CLI yanıtı tamamlandı.';
  if(input.includes('TEAM ESCALATION INSTRUCTIONS')){
    text=JSON.stringify({plan:'Değerlendirme tamamlandı',reply:'Takım lideri tek ajan raporunu ve test sonuçlarını inceledi, çalışma eksiksiz onaylandı.',jobs:[],question:''});
  }else if(input.includes('SINGLE-AGENT INDEPENDENT MODE')){
    text='## Sonuç ve Yapılanlar\\n- İstenen modül bağımsız olarak tamamlandı.\\n## Kontroller ve Testler\\n- npm test: 1/1 geçti\\n## Hatalar / Eksikler\\n- Yok';
  }
  emit({type:'item.completed',item:{type:'agent_message',text}});
  emit({type:'turn.completed',usage:{input_tokens:45,output_tokens:25}});
});
`);
  return dir;
}

(async()=>{
  const binDir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-cli-'));
  makeFakeCodex(binDir);
  const profile=seededProfile('katman-unified-',s=>{
    s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));
    return s;
  });
  const env={...process.env,KATMAN_PROFILE:profile,PATH:binDir+path.delimiter+(process.env.PATH||'')};
  delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env,timeout:30000});
  try{
    const w=await app.firstWindow();
    w.setDefaultTimeout(30000);
    const errors=[];
    w.on('pageerror',e=>errors.push(e.message));

    // 1. Birleşik yönetim alanı (Takımlar, Ajanlar, Roller)
    await w.waitForSelector('[data-page="agents"]');
    assert.equal(await w.locator('[data-page="teams"]').count(),0,'Ayrı Takımlar menüsü kaldırılmış olmalı');
    await w.click('[data-page="agents"]');
    await w.waitForSelector('[data-action="teamsTab"]');
    await w.waitForSelector('[data-action="peopleTab"]');
    await w.waitForSelector('[data-action="rolesTab"]');

    // Takımlar sekmesi: rol üstte, ajan adı altta
    await w.click('[data-action="teamsTab"]');
    await w.waitForSelector('.team-member-chip .member-role-top');

    // Roller sekmesi: kelime sayacı rozeti
    await w.click('[data-action="rolesTab"]');
    await w.waitForSelector('.role-preview');

    // Ajan oluşturma: birleşik Rol, otomatik isim, 300-400 kelime rol tanımı, modern aranabilir model seçici, çalışma izni KARTI YOK
    await w.click('[data-action="peopleTab"]');
    await w.click('[data-action="agent"]');
    await w.waitForSelector('dialog[open] textarea[name="roleDefinition"]');
    const initName=await w.inputValue('dialog [name="name"]');
    assert.ok(initName.trim().length>=2,'Otomatik ajan adı önerilmeli');
    await w.click('#suggestNameBtn');
    const nextName=await w.inputValue('dialog [name="name"]');
    assert.notEqual(nextName,initName,'Öner düğmesi yeni isim üretmeli');
    await w.selectOption('dialog select[name="role"]','qa');
    const roleOptions=await w.locator('dialog select[name="role"] option').allTextContents();
    assert.ok(!roleOptions.some(t=>t.includes('Takım lideri')),'Bağımsız ajan oluştururken Takım lideri (Lead) seçilememeli');
    assert.ok(roleOptions.some(t=>t.includes('Geliştirici (Developer)')),'Rollerde İngilizce kısaltma yer almalı');
    const wcText=await w.textContent('#roleWordCount');
    const wcMatch=wcText.match(/(\d+)\s*kelime/);
    const wcNum=wcMatch?parseInt(wcMatch[1],10):0;
    assert.ok(wcNum>=300&&wcNum<=400,'Rol tanımı 300-400 kelime olmalı: '+wcText);
    await w.click('dialog [data-section="handoff"]');
    assert.ok((await w.textContent('dialog .agent-handoff-card')).includes('Henüz bir takımda değil'),'Bağımsız ajanda Henüz bir takımda değil yazmalı');
    await w.click('dialog [data-section="engine"]');
    assert.equal(await w.locator('dialog .access-cards').count(),0,'Ajan ayarlarında çalışma izinleri kartı olmamalı');
    assert.ok((await w.locator('dialog .access-note').first().textContent()).includes('Profil İzinleri'));
    assert.ok((await w.textContent('dialog .agent-access-card')).includes('Tam yetki'),'Bağımsız ajan tam yetkili olmalı');
    // Modern özel model seçici: Claude 5.5 modellerini ve Codex modellerini temizce seçer
    await w.click('dialog input[name="engine"][value="claude"]');
    await w.click('#agentModelPicker [data-picker-toggle]');
    await w.waitForSelector('#agentModelPicker [data-pick-model="claude-opus-5-5"]');
    await w.click('#agentModelPicker [data-pick-model="claude-opus-5-5"]');
    assert.equal(await w.inputValue('#agentModelPicker input[name="model"]'),'claude-opus-5-5');
    await w.click('dialog input[name="engine"][value="codex"]');
    await w.click('#agentModelPicker [data-picker-toggle]');
    await w.click('#agentModelPicker [data-pick-model="gpt-6.2-sol"]');
    assert.equal(await w.inputValue('#agentModelPicker input[name="model"]'),'gpt-6.2-sol');
    await w.click('dialog [data-section="profile"]');
    await w.fill('dialog [name="name"]','Ömer');
    await w.fill('dialog [name="description"]','Bağımsız kalite profili');
    await w.click('dialog button[type="submit"]');
    await w.waitForSelector('dialog',{state:'hidden'});
    await w.waitForSelector('text=Ömer — Kalite uzmanı');
    // Takım ayarları: Studio Inspector (AJANLAR listesi, üye seçimi, YETKİ, DEVREDEBİLECEĞİ AJANLAR, BU OTURUM)
    await w.click('[data-action="teamsTab"]');
    await w.click('[data-action="team"][data-id]');
    await w.waitForSelector('.team-inspector-studio');
    await w.click('.tis-nav-agent >> nth=0');
    await w.waitForSelector('.tis-member-inspector');
    await w.waitForSelector('[data-tis-perm="read"]');
    await w.waitForSelector('[data-tis-handoff]');
    await w.click('dialog [data-action="close"]');
    await w.waitForSelector('dialog',{state:'hidden'});
    console.log('PASS 1: Birleşik yönetim alanı, Studio Inspector takım/ajan ayarları, modern model seçici ve bağımsız ajan kuralları');

    // 1b. Ofis görünümü: 2 Takım + 2 Bireysel çapraz oda ve Ömer'in Bireysel Oda 1'de yer alması
    await w.click('[data-page="office"]');
    await w.waitForSelector('.scene-team[data-kind="solo"]:has-text("Bireysel Oda 1")');
    await w.screenshot({path:'.smoke/ofis-capraz-bireysel.png'});
    console.log('PASS 1b: 3B ofiste çapraz 2 Takım + 2 Bireysel oda ve bireysel ajan yerleşimi');

    // 2. Takım sohbetinde tek ajan modu + Takıma yönlendirme + sıkışıksız sol panel
    await w.click('[data-page="chat"]');
    assert.equal(await w.locator('#chatDirectory .session-modes').count(),0,'Sol üstteki sıkışık sekme çubuğu kaldırılmış olmalı');
    await w.waitForSelector('.team-target-pick');
    await w.click('.team-target-pick summary');
    await w.click('.team-target-pick [data-action="pickTeamMember"]:has-text("Mert")');
    await w.waitForSelector('input[name="soloConsult"]');
    assert.equal(await w.isChecked('input[name="soloConsult"]'),false,'Takıma danışma varsayılan kapalı olmalı');
    await w.fill('#chatInput','Bağımsız tek ajan görevi çalıştır');
    await w.click('#composer button[type="submit"]');
    await w.waitForSelector('.solo-handoff-bar');
    assert.ok(await w.locator('[data-action="continueSoloAgent"]').isVisible());
    assert.ok(await w.locator('[data-action="openEscalateModal"]').isVisible());

    // Görevi takıma yönlendir -> Lider inceleyip onaylar
    await w.click('[data-action="openEscalateModal"]');
    await w.waitForSelector('dialog[open] .escalate-summary-card');
    await w.fill('dialog textarea[name="note"]','Sonucu gözden geçir');
    await w.click('dialog button[type="submit"]');
    await w.waitForSelector('dialog',{state:'hidden'});
    await w.waitForSelector('.report-card:has-text("eksiksiz onaylandı")');
    // Özet modunda Adımlar (#chatSteps) gizli, Detaylı modda görünür olmalı
    assert.equal(await w.locator('#chatSteps').isVisible(),false,'Özet modunda Adımlar gizli olmalı');
    await w.click('[data-activity-view="detayli"]');
    assert.equal(await w.locator('#chatSteps').isVisible(),true,'Detaylı modda Adımlar görünür olmalı');
    await w.click('[data-activity-view="ozet"]');
    console.log('PASS 2: Takım içi tek ajan çalışması, lidere eksiksiz devir ve Özet/Detaylı Adımlar görünürlüğü');

    // 3. Yeni (+) menüsü -> Normal Sohbet (ajansız bağımsız CLI)
    await w.click('.session-new summary');
    await w.waitForSelector('[data-action="newNormalChat"]');
    await w.waitForSelector('[data-new-sub="individual"]');
    await w.waitForSelector('[data-new-sub="team"]');
    await w.click('[data-action="newNormalChat"]');
    await w.waitForSelector('.normal-cli-badge');
    assert.equal(await w.locator('.composer-permissions').count(),0,'Normal sohbette ajan Profil İzinleri bulunmamalı');

    // Alttan sağlayıcı (Codex), model ve efor seç
    await w.selectOption('[data-normal-setting="engine"]','codex');
    await w.waitForFunction(()=>document.querySelector('[data-normal-setting="engine"]')?.value==='codex');
    await w.click('#normalModelPicker summary');
    await w.click('[data-normal-model="gpt-6.2-sol"]');
    await w.selectOption('[data-normal-setting="effort"]','high');
    await w.fill('#chatInput','Merhaba bağımsız CLI');
    await w.click('#normalComposer button[type="submit"]');
    await w.waitForSelector('.is-normal-msg:has-text("Normal CLI yanıtı tamamlandı")');
    await w.screenshot({path:'.smoke/normal-cli-sohbet.png'});
    console.log('PASS 3: Normal CLI Sohbeti, sağlayıcı/model/efor seçimi ve canlı adım akışı');

    assert.deepEqual(errors,[],'Konsol/sayfa hatası olmamalı: '+errors.join('; '));
    console.log('ALL UNIFIED & NORMAL CHAT SMOKE CHECKS PASSED');
  }catch(e){console.error('SMOKE FAIL:',e);process.exitCode=1}finally{
    await Promise.race([app.close(),new Promise(r=>setTimeout(r,5000))]);
    try{fs.rmSync(binDir,{recursive:true,force:true})}catch{}
    try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
    process.exit(process.exitCode||0);
  }
})().catch(e=>{console.error(e);process.exit(1)});

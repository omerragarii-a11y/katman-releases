const {_electron}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{const profile=require('./seeded-profile.cjs')('katman-chat-'),app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 await w.click('[data-page=chat]');await w.waitForSelector('.chat-welcome .chat-avatar-stack .avatar');
 await w.click('.chat-starter');assert.match(await w.inputValue('#chatInput'),/plan çıkar/);await w.fill('#chatInput','');
 await w.screenshot({path:'.smoke/sohbet-takim.png'});
 await w.click('#chatInput');await w.keyboard.type('@');await w.waitForSelector('#mentionPop:not([hidden]) .mention-option.active');
 const firstName=await w.locator('#mentionPop .mention-option.active').getAttribute('data-name');
 await w.keyboard.type(firstName.slice(0,2));assert.ok(await w.locator('#mentionPop .mention-option:not([hidden])').count()>=1,'süzülmüş üye yok');
 await w.screenshot({path:'.smoke/sohbet-etiket.png'});await w.keyboard.press('Enter');
 assert.equal(await w.inputValue('#chatInput'),'@'+firstName+' ','etiket yerleşmedi');assert.ok(await w.locator('#mentionPop').isHidden(),'liste kapanmadı');
 await w.keyboard.type('@zzzz');assert.ok(await w.locator('#mentionPop').isHidden(),'eşleşmeyen sorguda liste açık');await w.keyboard.press('Escape');await w.fill('#chatInput','');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(960,740));
 await w.click('[data-action=chatPanel]');assert.ok(await w.locator('#chatInspector').isVisible());
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1530,940));
 await w.click('[data-action=chatSettings]');await w.selectOption('#chatMember',{index:1});await w.selectOption('dialog [name=engine]','codex');await w.fill('dialog [name=model]','test-model');await w.selectOption('dialog [name=webMode]','off');await w.click('dialog button[type=submit]');await w.waitForSelector('dialog',{state:'hidden'});
 const st=await w.evaluate(()=>window.katman.do('state'));const agent=st.agents.find(a=>a.model==='test-model');assert.equal(agent.webMode,'off');
 await w.click('[data-action=chatSettings]');await w.click('dialog button[data-action=team]');await w.waitForFunction(()=>document.querySelector('dialog[open]')?.textContent.includes('Takımı düzenle'));await w.keyboard.press('Escape');await w.waitForSelector('dialog',{state:'hidden'});
 await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');await w.click('[data-action=newSession][data-target="'+agent.id+'"]');await w.waitForSelector('.chat-agent-pick');await w.screenshot({path:'.smoke/sohbet-ajan.png'});await w.fill('#chatInput','Taslak');
 assert.equal(await w.locator('[data-action=chatSettings]').count(),0,'bireysel sohbette motor/model düğmesi kalmamalı');
 await w.waitForSelector('.chat-agent-pick summary:has-text("test-model")');
 await w.click('.chat-agent-pick summary');await w.click('.chat-agent-settings');await w.waitForSelector('dialog[open]');await w.waitForSelector('dialog[open] [name=model]',{state:'attached'});assert.equal(await w.inputValue('dialog [name=model]'),'test-model');await w.click('dialog [data-action=close]');assert.equal(await w.inputValue('#chatInput'),'Taslak');
 const other=st.agents.find(a=>a.enabled&&a.id!==agent.id);if(other){await w.click('.chat-agent-pick summary');const sessionBefore=await w.locator('.session-row.active').first().textContent();await w.click('.chat-agent-pick [data-action=pickResponder][data-id="'+other.id+'"]');await w.waitForSelector('.chat-agent-pick summary:has-text("'+other.name+'")');assert.equal(await w.locator('.session-row.active').first().textContent(),sessionBefore,'oturum değişmemeli');assert.equal(await w.inputValue('#chatInput'),'Taslak');await w.click('.chat-agent-pick summary');await w.click('.chat-agent-pick [data-action=pickResponder][data-id="'+agent.id+'"]');await w.waitForSelector('.chat-agent-pick summary:has-text("'+agent.name+'")')}
 await w.click('[data-action=chatRecords]');await w.waitForSelector('dialog [data-records-tab=revisions][aria-selected=true]');await w.click('dialog [data-records-tab=decisions]');await w.waitForSelector('dialog #records-decisions:not([hidden])');assert.equal(await w.locator('dialog #records-revisions').isHidden(),true);await w.keyboard.press('ArrowRight');await w.waitForSelector('dialog #records-todos:not([hidden])');await w.click('dialog [data-action=close]');await w.click('[data-page=git]');await w.waitForSelector('h2:text("Bu klasörde Git deposu yok")');await w.click('[data-action=initGit]');await w.waitForSelector('#commitForm');assert.deepEqual(errors,[]);console.log('PASS takım ve bireysel profil, model, web tercihi, taslak, karar/rapor paneli ve yerel Git başlatma.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});


const {_electron}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{const profile=require('./seeded-profile.cjs')('katman-chat-'),app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 await w.click('[data-page=chat]');await w.waitForSelector('.chat-face .avatar');
 await w.click('.chat-starter');assert.match(await w.inputValue('#chatInput'),/plan çıkar/);await w.fill('#chatInput','');
 await w.screenshot({path:'.smoke/sohbet-takim.png'});
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(960,740));
 await w.click('[data-action=chatPanel]');assert.ok(await w.locator('#chatInspector').isVisible());
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1530,940));
 await w.click('[data-action=chatSettings]');await w.selectOption('#chatMember',{index:1});await w.selectOption('dialog [name=engine]','codex');await w.fill('dialog [name=model]','test-model');await w.selectOption('dialog [name=webMode]','off');await w.click('dialog button[type=submit]');await w.waitForSelector('dialog',{state:'hidden'});
 const st=await w.evaluate(()=>window.katman.do('state'));const agent=st.agents.find(a=>a.model==='test-model');assert.equal(agent.webMode,'off');
 await w.click('[data-action=channel][data-id="'+agent.id+'"]');await w.screenshot({path:'.smoke/sohbet-ajan.png'});await w.fill('#chatInput','Taslak');await w.click('[data-action=chatSettings]');assert.equal(await w.inputValue('[name=model]'),'test-model');await w.click('dialog [data-action=close]');assert.equal(await w.inputValue('#chatInput'),'Taslak');
 await w.click('[data-action=chatRecords]');await w.waitForSelector('dialog h3:text("Kararlar")');await w.click('dialog [data-action=close]');await w.click('[data-page=git]');await w.waitForSelector('h2:text("Bu klasörde Git deposu yok")');await w.click('[data-action=initGit]');await w.waitForSelector('#commitForm');assert.deepEqual(errors,[]);console.log('PASS takım ve bireysel profil, model, web tercihi, taslak, karar/rapor paneli ve yerel Git başlatma.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});


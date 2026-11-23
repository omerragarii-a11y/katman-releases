const {_electron}=require('playwright-core'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{const a=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-office-')},timeout:18000});try{
const w=await a.firstWindow();w.setDefaultTimeout(30000);const click=q=>w.locator(q).first().click({force:true});const errors=[];w.on('pageerror',e=>errors.push(e.message));
await w.waitForSelector('.scene-team');await click('[data-action=notifications]');await w.waitForSelector('dialog h2:has-text("Bildirimler")');await w.waitForSelector('dialog h3:has-text("Motor güncellemeleri")');await click('dialog [data-action=close]');console.log('PASS notifications');
await w.evaluate(()=>window.katman.do('setup'));await w.waitForSelector('#officeRail [data-action=inspect]');await click('.scene-team[aria-pressed=true]');await w.waitForSelector('.scene-park',{state:'hidden'});await click('#officeRail [data-action=inspect]');await w.waitForSelector('#officeRail [data-action=resetOffice]');await w.screenshot({path:'.smoke/ajan-kamera.png'});await click('#officeRail [data-action=resetOffice]');await w.waitForSelector('.scene-park');console.log('PASS focus modes');
await w.evaluate(async()=>{const s=await window.katman.do('state');const p=s.projects.find(v=>v.folder===s.project);await window.katman.do('saveProject',{...p,operations:[{id:'smoke',name:'Test işlemi',command:"Write-Output 'KATMAN_TEST_OUTPUT'; Start-Sleep -Seconds 30"}]});});
await click('[data-page=operations]');await click('[data-action=opStart]');await w.waitForSelector('pre.operation-log:has-text("KATMAN_TEST_OUTPUT")');assert.equal(await w.locator('#crumb').innerText(),'İşlemler');
await a.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());assert.equal(await a.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),false);
assert.equal(await w.evaluate(async()=>{const s=await window.katman.do('state');return s.terminals.some(t=>t.id==='op-smoke'&&!t.closed)}),true);
await a.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].show());console.log('PASS operation output and close-to-tray');
await click('[data-page=git]');await click('[data-action=initGit]');await w.waitForSelector('#commitForm');
const project=await w.evaluate(async()=> (await window.katman.do('state')).project);
const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:project,windowsHide:true});
git('config','user.name','Katman Smoke');git('config','user.email','katman-smoke@example.invalid');
fs.writeFileSync(path.join(project,'test.txt'),'ilk satır');
await click('[data-action=gitRefresh]');await click('[data-action=stageAll]');
await w.waitForFunction(()=>!document.querySelector('#commitForm button').disabled);
await w.fill('#commitForm textarea','Katman smoke commit');await click('#commitForm button');
await w.waitForFunction(()=>document.querySelector('#commitForm button').disabled);await click('[data-action=gitTab][data-id=history]');await w.waitForSelector('#gitBox :text("Katman smoke commit")');await click('[data-action=gitTab][data-id=stash]');await w.waitForSelector('#gitBox :text("Bu bölümde kayıt yok.")');assert.deepEqual(errors,[]);console.log('PASS Git history and stash tabs');
}catch(error){console.error(error);process.exitCode=1}finally{await Promise.race([a.close(),new Promise(r=>setTimeout(r,5000))]);process.exit(process.exitCode||0)}})().catch(e=>{console.error(e);process.exit(1)})

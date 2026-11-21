const {_electron}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-memory-')}});
 try{
 const w=await app.firstWindow();w.setDefaultTimeout(30000); // tam seri yükünde 10 sn yetmiyor
 const click=q=>w.locator(q).first().click(),mem=k=>click('[data-mem='+k+']'),sessions=()=>click('[data-action=sessions]');
 await w.waitForSelector('[data-page=chat]');await click('[data-action=memory]');await mem('init');await mem('add');
 await w.fill('[name=title]','Test notu');await w.fill('[name=body]','Ortak proje kararı');await click('dialog .primary');
 await mem('graph');await w.waitForSelector('.note-graph');await click('[data-graph-note]');assert.equal(await w.locator('#modal [name=title]').inputValue(),'Test notu');assert.match(await w.locator('[data-mem=back]').innerText(),/Graf/);await mem('back');await w.waitForSelector('.note-graph');
 await w.screenshot({path:'.smoke/proje-hafizasi.png'});await mem('active');await w.fill('#memQuery','yok-boyle-not');await w.waitForSelector('[data-note]',{state:'hidden'});await w.fill('#memQuery','Test');
 await mem('open');await mem('archiveNote');await w.waitForSelector('[data-note]',{state:'detached'});
 await mem('archive');await mem('restore');await w.waitForSelector('[data-note]',{state:'detached'});await mem('active');await w.waitForSelector('[data-note]');
 const file=path.join((await w.evaluate(()=>window.katman.do('state'))).project,'Katman Office','hafiza','index.json'),idx=JSON.parse(fs.readFileSync(file,'utf8'));
 idx.notes.push(...['Öneri A','Öneri B'].map((title,i)=>({id:'p'+i,title,body:title+' metni',type:'Karar',status:'pending',time:Date.now(),tags:[],confidence:50,author:{engine:'claude',role:'backend-dev'}})));fs.writeFileSync(file,JSON.stringify(idx));
 await mem('pending');await w.waitForSelector('[data-pick]');await click('#pickAll');assert.match(await w.locator('[data-mem=bulkAccept]').innerText(),/Kabul et \(2\)/);await mem('bulkAccept');
 await w.waitForSelector('[data-pick]',{state:'detached'});assert.equal((await w.evaluate(()=>window.katman.do('memory'))).notes.filter(n=>n.status==='active').length,3);
 await mem('gardener');await w.waitForSelector('.garden-stats');await w.waitForSelector('[data-garden=analyze]');await w.screenshot({path:'.smoke/bahcivan.png'});await click('[data-garden=back]');await w.waitForSelector('.garden-stats',{state:'detached'});await w.waitForSelector('[data-mem=gardener]');
 await mem('injectPanel');await w.waitForSelector('#injectPanel:not([hidden])');await mem('injectPanel');await mem('tools');await w.waitForSelector('[data-tool=rtk]');assert.equal(await w.locator('dialog[open]').count(),0);
 await click('[data-page=chat]');await sessions();await click('[data-new]');await w.fill('dialog [name=name]','Pilot');await click('dialog .primary');
 await w.waitForSelector('[data-action=sessions]:has-text("Pilot")');await sessions();await click('.session-row:has-text("Pilot") [data-op=rename]');await w.fill('dialog [name=name]','Sprint');await click('dialog .primary');
 await w.waitForSelector('[data-action=sessions]:has-text("Sprint")');await sessions();await click('.session-row:has-text("Sprint") [data-op=pin]');await w.waitForSelector('.session-row:has-text("Sprint") [data-op=pin][aria-pressed=true]');
 await click('[data-switch=""]');await sessions();await click('.session-row:has-text("Sprint") [data-op=delete]');await click('dialog .danger');await w.waitForSelector('dialog',{state:'hidden'});
 assert.equal((await w.evaluate(()=>window.katman.do('state'))).sessions.length,0);console.log('PASS packaged memory, graph, archive, tools and sessions');
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

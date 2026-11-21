const {_electron}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-memory-')}});
 try{
 const w=await app.firstWindow();w.setDefaultTimeout(10000);
 const click=q=>w.locator(q).first().click(),mem=k=>click('[data-mem='+k+']'),sessions=()=>click('[data-action=sessions]');
 await w.waitForSelector('[data-page=chat]');await click('[data-action=memory]');await mem('init');await mem('add');
 await w.fill('[name=title]','Test notu');await w.fill('[name=body]','Ortak proje kararı');await click('dialog .primary');
 await mem('graph');await click('[data-graph-note]');assert.match(await w.locator('#graph-detail').innerText(),/Test notu/);
 await w.screenshot({path:'.smoke/proje-hafizasi.png'});await mem('active');await mem('archiveNote');await w.waitForSelector('[data-note]',{state:'hidden'});
 await mem('archive');await mem('accept');await mem('tools');await w.waitForSelector('[data-tool=rtk]');await click('dialog [data-action=close]');
 await click('[data-page=chat]');await sessions();await click('[data-new]');await w.fill('dialog [name=name]','Pilot');await click('dialog .primary');
 await w.waitForSelector('[data-action=sessions]:has-text("Pilot")');await sessions();await click('.session-row:has-text("Pilot") [data-op=rename]');await w.fill('dialog [name=name]','Sprint');await click('dialog .primary');
 await w.waitForSelector('[data-action=sessions]:has-text("Sprint")');await sessions();await click('.session-row:has-text("Sprint") [data-op=pin]');await w.waitForSelector('.session-row:has-text("Sprint") [data-op=pin][aria-pressed=true]');
 await click('[data-switch=""]');await sessions();await click('.session-row:has-text("Sprint") [data-op=delete]');await click('dialog .danger');await w.waitForSelector('dialog',{state:'hidden'});
 assert.equal((await w.evaluate(()=>window.katman.do('state'))).sessions.length,0);console.log('PASS packaged memory, graph, archive, tools and sessions');
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

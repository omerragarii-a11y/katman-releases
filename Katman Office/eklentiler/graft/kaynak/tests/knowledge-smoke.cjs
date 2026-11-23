const {_electron}=require('playwright-core'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-brain-')},timeout:25000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.waitForSelector('[data-page=chat]');
  const project=(await page.evaluate(()=>window.katman.do('state'))).project;
  fs.writeFileSync(path.join(project,'sample.js'),'export function add(a,b){return a+b}\nexport const output=add(1,2)\n');
  await page.evaluate(async()=>{const api=window.katman.do;await api('memoryAction',{op:'init'});await api('memoryAction',{op:'add',title:'Test kararı',body:'Onaylanan proje bilgisi',type:'Karar'})});
  await page.locator('aside [data-action=memory]').click();await page.locator('[data-mem=graph]').click();
  await page.locator('[data-graph-note]').first().click();assert.match(await page.locator('#modal [name=body]').inputValue(),/Onaylanan proje bilgisi/);await page.locator('[data-mem=back]').click();
  assert.ok(fs.existsSync(path.join(project,'Katman Office','hafiza','MEMORY.md')));
  await page.locator('[data-mem=tools]').click();
  await page.waitForSelector('[data-tools-tab=code][aria-current=page]');
  for(const id of ['graft','graphify']){
   const card=()=>page.locator('[data-tool='+id+']');
   await card().locator('[data-tools=install]').click();
   await card().locator('[data-tools=index]').click({timeout:35000});
   await card().locator('[data-tools=graph]').click({timeout:35000});
   await page.waitForSelector('.graph-node');
   await page.locator('#modal [data-view=report]').click();
   assert.ok((await page.locator('.plugin-graph-report').textContent()).length>30);
   await page.locator('dialog [data-action=close]').click();
  }
  await page.locator('[data-tools-tab=engines]').click();
  const card=page.locator('.engine-card').filter({hasText:'Claude Code'});
  assert.match(await card.textContent(),/5 saat.*Haftalık/s);
  assert.deepEqual(errors,[]);console.log('PASS memory storage and graph, real Graft/Graphify, in-app Claude quota labels');
 }catch(error){console.error(error);process.exitCode=1}
 finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,5000))]);process.exit(process.exitCode||0)}
})().catch(error=>{console.error(error);process.exit(1)});

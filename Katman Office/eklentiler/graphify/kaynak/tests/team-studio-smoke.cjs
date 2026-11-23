const {_electron}=require('playwright-core'),fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'katman-team-studio-'));
 const folders=['Proje A','Proje B'].map(name=>{const folder=path.join(profile,name);fs.mkdirSync(folder);return folder});
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile},timeout:25000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.waitForSelector('[data-page=agents]');
  const state=()=>page.evaluate(()=>window.katman.do('state'));
  assert.equal((await state()).agents.length,0);assert.equal((await state()).teams.length,0);assert.equal((await state()).roles.length,0);
  const project=async(folder,name)=>page.evaluate(async({folder,name})=>{
    const s=await window.katman.do('saveProject',{folder,name});return s.projects.find(x=>x.folder===folder).id;
  },{folder,name});
  const a=await project(folders[0],'Proje A'),b=await project(folders[1],'Proje B');
  async function open(id){const selected=await page.evaluate(id=>window.katman.do('openProject',{id}),id);const name=selected.projects.find(p=>p.id===id).name;await page.waitForFunction(name=>document.querySelector('#workspaceName')?.textContent===name,name)}
  await open(a);await page.locator('[data-page=agents]').click();await page.locator('[data-action=teamsTab]').click();await page.locator('[data-action=roomAdd]').first().evaluate(button=>button.click());
  await page.locator('[name=name]').fill('Proje A ekibi');await page.locator('[data-recipe=balanced]').click();
  assert.equal(await page.locator('[data-member]').count(),4);await page.screenshot({path:'.smoke/takim-kurulum.png'});
  await page.locator('#modal button[type=submit]').click();await page.waitForSelector('dialog',{state:'hidden'});
  const local=await state();assert.equal(local.agents.length,4);assert.equal(local.teams[0].scope,'project');
  await open(b);const empty=await state();assert.equal(empty.agents.length,0);assert.equal(empty.roles.length,0);assert.equal(empty.teams.length,0);
  await page.locator('[data-action=roomAdd]').first().evaluate(button=>button.click());await page.locator('[name=name]').fill('Global ekip');
  await page.selectOption('#modal [name=scope]','global');await page.locator('[data-recipe=custom]').click();
  await page.locator('#modal button[type=submit]').click();await page.waitForSelector('dialog',{state:'hidden'});
  await open(a);const merged=await state();assert.equal(merged.agents.length,5);assert.equal(merged.teams.length,2);
  const global=merged.teams.find(t=>t.scope==='global');assert.equal(global.name,'Global ekip');
  await page.locator('[data-action=teamOverview][data-id="'+global.id+'"]').click();
  await page.waitForSelector('.team-flow .team-map-person');await page.locator('dialog [data-action=close]').click();
  await page.evaluate(async id=>{
    const s=await window.katman.do('state'),team=s.teams.find(x=>x.id===id);
    await window.katman.do('team',{...team,name:'Paylaşılan ekip',limits:{steps:5,turns:4,parallel:false,reviews:0}});
  },global.id);
  await open(b);const final=await state();assert.equal(final.teams[0].name,'Paylaşılan ekip');
  assert.equal(final.agents.length,1);assert.equal(final.teams[0].limits.parallel,false);assert.equal(final.teams[0].limits.turns,4);
  assert.deepEqual(errors,[]);console.log('PASS clean initial state, project isolation, team setup, global profile sharing and edits');
 }catch(error){console.error(error);process.exitCode=1}
 finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,5000))]);process.exit(process.exitCode||0)}
})().catch(error=>{console.error(error);process.exit(1)});

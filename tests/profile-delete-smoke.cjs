const {_electron}=require('playwright-core'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const seededProfile=require('./seeded-profile.cjs');
(async()=>{
 const profile=seededProfile('katman-delete-'),projectB=path.join(profile,'Diğer proje');fs.mkdirSync(projectB);
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile},timeout:25000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(30000);page.on('pageerror',error=>console.error(error.message));
  const state=()=>page.evaluate(()=>window.katman.do('state'));
  const click=async q=>{await page.waitForSelector(q);await page.evaluate(query=>document.querySelector(query).click(),q)};
  await page.waitForSelector('[data-page=agents]');
  const original=await state(),team=original.teams[0],lead=original.agents.find(a=>a.id===team.lead),replacement=original.agents.find(a=>a.id!==lead.id);
  await click('[data-page=agents]');await click('[data-action=agent][data-id="'+lead.id+'"]');
  await page.waitForSelector('dialog[open]');
  await click('[data-action=confirmDeleteAgent]');
  await page.waitForSelector('dialog h2:has-text("Ajanı sil")');
  await page.selectOption('dialog select',replacement.id);
  await click('dialog button[type=submit]');
  await page.waitForSelector('dialog',{state:'hidden'});
  let updated=await state();assert.ok(!updated.agents.some(a=>a.id===lead.id));assert.equal(updated.teams[0].lead,replacement.id);
  assert.ok(!updated.teams[0].members.includes(lead.id));console.log('PASS agent deletion with explicit replacement leader');
  await click('[data-page=agents]');await click('[data-action=teamsTab]');await click('[data-action=team][data-id="'+team.id+'"]');
  await click('[data-action=confirmDeleteTeam]');await page.waitForSelector('dialog h2:has-text("Takımı sil")');
  await click('dialog button[type=submit]');await page.waitForSelector('dialog',{state:'hidden'});
  updated=await state();assert.equal(updated.teams.length,0);assert.equal(updated.agents.length,3);
  await page.evaluate(async({folder,agent})=>{
    const api=window.katman.do;
    await api('saveProject',{name:'Diğer proje',folder});
    await api('agent',{...agent,scope:'global'});
    await api('deleteAgent',{id:agent.id});
    const s=await api('state');await api('openProject',{id:s.projects.find(p=>p.folder===folder).id});
  },{folder:projectB,agent:updated.agents[0]});
  updated=await state();assert.equal(updated.agents.length,0);assert.equal(updated.teams.length,0);
  console.log('PASS team removal keeps members, global agent unavailable on another project');
 }catch(error){console.error(error);process.exitCode=1}
 finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,5000))]);process.exit(process.exitCode||0)}
})().catch(error=>{console.error(error);process.exit(1)});

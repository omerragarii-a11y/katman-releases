const {_electron}=require('playwright-core'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{const a=await _electron.launch({timeout:20000,executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-rooms-')}});try{
const w=await a.firstWindow();w.setDefaultTimeout(30000);const click=q=>w.locator(q).first().click({force:true});const errs=[];w.on('pageerror',e=>errs.push(e.message));
await w.waitForSelector('.scene-team');assert.equal(await w.locator('.scene-team').count(),4);
await w.waitForSelector('.scene-park:has-text("Ortak koridor")');
assert.equal(await w.locator('.scene-team[data-kind=team]').count(),2);
assert.equal(await w.locator('.scene-team[data-kind=solo]').count(),2);
assert.equal(await w.locator('.scene-team[data-vacant=true]').count(),3);
await w.locator('.scene-team[data-kind=team][data-vacant=true]').first().click();
await w.waitForSelector('dialog h2:has-text("Takım kurulum alanı")');
await click('dialog [data-action=close]');
await w.locator('.scene-team[data-kind=solo][data-vacant=true]').first().click();
await w.waitForSelector('dialog h2:has-text("Ajan oluştur")');
await click('dialog [data-action=close]');
await click('[data-action=top]');
await w.screenshot({path:'.smoke/ofis-dort-oda-ustten.png'});
await click('[data-action=iso]');
await w.screenshot({path:'.smoke/ofis-dort-oda-izometrik.png'});
const st=await w.evaluate(()=>window.katman.do('state'));
const add=name=>w.evaluate(([agent,name])=>window.katman.do('team',{name,lead:agent,members:[agent],floor:1}),[st.agents[1].id,name]);
await add('Deneme 2');await assert.rejects(()=>add('Üçüncü'));
await w.locator('.scene-team').filter({hasText:'Deneme 2'}).click({force:true});await w.waitForSelector('.scene-team[aria-pressed=true]:has-text("Deneme 2")',{state:'attached'});await click('[data-action=top]');
await w.locator('.scene-team').first().waitFor({state:'visible'});const leftRoom=await w.locator('.scene-team').first().boundingBox();
await w.mouse.click(leftRoom.x+leftRoom.width/2,leftRoom.y+leftRoom.height+28);
await w.waitForSelector('.scene-team[aria-pressed=true]:has-text("Stüdyo ekibi")',{state:'attached'});
await w.locator('.scene-team').filter({hasText:'Deneme 2'}).dispatchEvent('click');console.log('PASS 4 rooms, cap and selection');
const next=fs.mkdtempSync(path.join(os.tmpdir(),'katman-team-project-'));
const workspace=await w.evaluate(async folder=>{
  const state=await window.katman.do('saveProject',{name:'Takım projesi',folder});
  const project=state.projects.find(x=>x.name==='Takım projesi');
  const team=state.teams.find(t=>t.name==='Deneme 2');
  await window.katman.do('team',{...team,workspace:project.id});
  return {id:team.id,folder:project.folder};
},next);
await w.evaluate(()=>window.katman.do('setup'));
await w.waitForSelector('#officeRail .rail-bottom:has-text("Takım projesi")');
await w.locator('#officeRail [data-action=openChat]').click();
await w.waitForSelector('.chat-header:has-text("Deneme 2")');
const switched=await w.evaluate(()=>window.katman.do('state'));
assert.equal(switched.project,workspace.folder);
assert.ok(switched.teams.some(t=>t.id===workspace.id));
console.log('PASS team project routing');
await click('[data-page=terminal]');await w.waitForSelector('.terminal-pane');
for(let i=2;i<=4;i++){await w.locator('.terminal-pane:visible').first().click({button:'right',force:true});await click('[data-action=termSplit][data-id=columns]');await w.waitForFunction(n=>document.querySelectorAll('.terminal-pane:not([hidden])').length===n,i)}
await w.waitForSelector('#terminal[data-split=quad]');await w.locator('.term-divider.x').focus();await w.keyboard.press('ArrowRight');assert.equal(await w.locator('#terminal').evaluate(n=>n.style.getPropertyValue('--term-x')),'53%');
await w.locator('.terminal-pane:visible').first().click({button:'right',force:true});await w.waitForSelector('dialog:has-text("Dört bölme açık.")');await click('dialog [data-action=termClose]');await w.waitForFunction(()=>document.querySelectorAll('.terminal-pane:not([hidden])').length===3);assert.deepEqual(errs,[]);console.log('PASS four terminal panes, divider and close');
}catch(e){console.error(e);process.exitCode=1}finally{await Promise.race([a.close(),new Promise(r=>setTimeout(r,4000))]);process.exit(process.exitCode||0)}})().catch(e=>{console.error(e);process.exit(1)})

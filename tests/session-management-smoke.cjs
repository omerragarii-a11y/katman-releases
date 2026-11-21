const {_electron}=require('playwright-core'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{fresh}=require('../office.cjs');

(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'katman-session-manage-'));
 const project=path.join(profile,'Fixture');fs.mkdirSync(project);
 fs.writeFileSync(path.join(profile,'preferences.json'),JSON.stringify({folder:project}));
 const state=fresh(project),team=state.teams[0],agent=state.agents[0];
 const task={id:'chat-task',target:team.id,title:'Kanban’da kalsın',status:'Bitti'};
 state.tasks=[task];
 state.messages=[{id:'team-message',target:team.id,task:task.id,who:'user',text:'Takım mesajı',time:Date.now()},
  {id:'agent-message',target:agent.id,who:'user',text:'Ajan mesajı',time:Date.now()}];
 state.nativeSessions={[JSON.stringify([team.id,'',agent.id])]:'team-native',[JSON.stringify([agent.id,'',agent.id])]:'agent-native'};
 fs.writeFileSync(path.join(profile,'office-'+createHash('sha256').update(project).digest('hex').slice(0,24)+'.json'),JSON.stringify(state));
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile},timeout:25000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(30000);
  const click=q=>page.locator(q).first().click({force:true});
  await click('[data-page=chat]');await page.waitForSelector('.message-text:has-text("Takım mesajı")');
  await click('[data-action=sessions]');await click('[data-op=rename][data-key=""]');
  await page.fill('#modal [name=name]','Takım planı');await click('#modal button.primary');
  await page.waitForSelector('[data-action=sessions]:has-text("Takım planı")');
  await click('[data-action=sessions]');await click('[data-op=pin][data-key=""]');
  await page.waitForSelector('[data-op=pin][data-key=""][aria-pressed=true]');
  await click('[data-new]');await page.fill('#modal [name=name]','Yeni konu');await click('#modal button.primary');
  await page.waitForSelector('[data-action=sessions]:has-text("Yeni konu")');
  await click('[data-action=sessions]');assert.match(await page.locator('#modal .session-row').first().textContent(),/Takım planı/);
  await click('[data-op=delete][data-key=""]');await click('#modal button.danger');
  await page.waitForSelector('#modal',{state:'hidden'});
  assert.match(await page.locator('[data-action=sessions]').textContent(),/Yeni konu/);
  const after=await page.evaluate(()=>window.katman.do('state'));
  assert.deepEqual(after.messages.map(m=>m.id),['agent-message']);
  assert.equal(after.tasks[0].title,'Kanban’da kalsın');
  assert.notEqual(after.tasks[0].session,'');
  assert.deepEqual(Object.values(after.nativeSessions),['agent-native']);
  await click('[data-action=sessions]');await click('[data-switch=""]');await page.waitForSelector('[data-action=sessions]:has-text("Genel sohbet")');
  assert.equal(await page.locator('.message-text').count(),0);
  await click('[data-action=channel][data-id="'+agent.id+'"]');await page.waitForSelector('.message-text:has-text("Ajan mesajı")');
  console.log('PASS general rename/pin/delete, named session preservation, agent isolation');
 }catch(error){console.error(error);process.exitCode=1}
 finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,5000))]);process.exit(process.exitCode||0)}
})().catch(error=>{console.error(error);process.exit(1)});

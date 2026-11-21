const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const dir=require('./seeded-profile.cjs')('katman-composer-'),env={...process.env,KATMAN_PROFILE:dir};delete env.ELECTRON_RUN_AS_NODE;
 const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..')],env});
 try{
  const w=await app.firstWindow();await w.waitForSelector('#diorama');await w.click('[data-page="tasks"]');await w.click('[data-action="task"]');
  await w.fill('[name="description"]','Başlıksız test kartı');const f=path.join(dir,'dropped.txt');fs.writeFileSync(f,'deneme');
  await w.evaluate(()=>{const file=document.createElement('input');file.type='file';file.id='testDrop';document.querySelector('dialog').append(file)});
  await w.setInputFiles('#testDrop',f);
  await w.evaluate(()=>{const dt=new DataTransfer();dt.items.add(document.querySelector('#testDrop').files[0]);document.querySelector('#form').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))});
  await w.waitForSelector('[data-preview]');await w.click('.ctx-plan input');await w.click('.ctx-tools summary');await w.click('[data-setgoal]');await w.fill('[data-goal] input','Kaydedilmiş');
  await w.click('button[value="save"]');await w.waitForSelector('.taskcard');const t=await w.evaluate(async()=>(await window.katman.do('state')).tasks[0]);
  assert.equal(t.title,'Başlıksız test kartı');assert.equal(t.files[0].name,'dropped.txt');assert.equal(t.plan,true);assert.equal(t.goal,'Kaydedilmiş');
  await w.click('.taskcard');await w.click('#deleteCard');await w.click('dialog button[type="submit"]');await w.waitForSelector('.taskcard',{state:'detached'});await w.click('[data-page="chat"]');await w.waitForSelector('#ctxRoster');await w.click('#chatContext details summary');await w.click('#chatContext [data-setgoal]');await w.fill('#chatContext [data-goal] input','Teslim');
  const tree=await w.evaluate(async()=>{const {trace,roster}=await import('./composer.js');const state={tasks:[{id:'t',target:'team',title:'T'}],teams:[{id:'team',members:['lead','qa']}],agents:[{id:'lead',name:'Ada'},{id:'qa',name:'Lina'}],running:['t'],busy:{qa:{stage:'Test',since:Date.now()-3000}},feed:[{id:'1',type:'turn-start',span:'a',task:'t',agent:'lead',parents:[],title:'Plan',time:Date.now()-4200},{id:'2',type:'turn-end',span:'a',task:'t',agent:'lead',durationMs:1200},{id:'3',type:'turn-start',span:'b',task:'t',agent:'qa',parents:['a'],from:['lead'],title:'QA',time:Date.now()-3000}]};return [trace(state,'team'),roster(state,'team')]});assert.match(tree[0],/Ada → Lina/);assert.match(tree[0],/margin-left:12px/);assert.match(tree[1],/Boşta/);assert.match(tree[1],/activity-progress/);
  await w.click('[data-activity-view="detayli"]');await w.waitForSelector('[data-activity-view="detayli"][aria-pressed="true"]');assert.equal(await w.evaluate(()=>localStorage.getItem('katman.activityView')),'detayli');
  await w.click('[data-activity-view="ozet"]');await w.waitForSelector('[data-activity-view="ozet"][aria-pressed="true"]');
  const diff=await w.evaluate(async()=>{const {liveDiff}=await import('./chat-view.js');return liveDiff({liveDiff:{files:[{name:'a.js',add:3,del:1}],count:1,add:3,del:1,time:Date.now()}},true)});assert.match(diff,/class="diff-add">\+3/);assert.match(diff,/class="diff-del">−1/);
  const color=await w.evaluate(()=>{const s=document.createElement('span');s.className='diff-add';document.body.append(s);const c=getComputedStyle(s).color;s.remove();return c});assert.equal(color,'rgb(47, 158, 91)');
  const settings=await w.evaluate(async()=>{const {chatSettings}=await import('./chat-settings.js');const s=await window.katman.do('state');const target=s.teams[0]?.id||s.agents[0]?.id;chatSettings(s,target);return !!document.querySelector('dialog[open] select[name="activityView"]')});assert.ok(settings,'ayarlarda görünüm seçimi yok');
  await w.selectOption('dialog[open] select[name="activityView"]','detayli');await w.click('dialog[open] button[type="submit"]');await w.waitForFunction(()=>localStorage.getItem('katman.activityView')==='detayli');
  console.log('PASS native drop, optional title, persisted plan/goal, confirmed delete, chat tools');
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

const {_electron}=require('playwright-core'),path=require('node:path'),assert=require('node:assert/strict');
// Plan onay kartı: bekleyen planlar uygulama yeniden açılınca kapandığı için kart,
// paketlenmiş arayüzün kendi modülüyle sahte durumdan çizilip gerçek sohbet akışına eklenir.
(async()=>{const profile=require('./seeded-profile.cjs')('katman-plan-'),app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 await w.click('[data-page=chat]');await w.waitForSelector('.chat-welcome');
 const info=await w.evaluate(async()=>{
  const {chatView}=await import('./chat-view.js');const s=structuredClone(await window.katman.do('state'));
  const team=s.teams[0],[lead,dev]=team.members.map(id=>s.agents.find(a=>a.id===id));
  const task={id:'t-plan',target:team.id,title:'Giriş ekranı',description:'Giriş ekranı',status:'Planlanıyor',session:'',created:Date.now()};
  const jobs=[{id:'j1',agent:dev.id,task:'Formu oluştur',after:[]},{id:'j2',agent:lead.id,task:'Formu gözden geçir',after:['j1']}];
  s.tasks=[...s.tasks,task];s.decisions=[...s.decisions,{id:'d-plan',kind:'plan',task:task.id,agent:lead.id,title:'Giriş ekranı planı',time:Date.now(),status:'Onay bekliyor',jobs}];
  const tpl=document.createElement('template');tpl.innerHTML=chatView(s,team.id,'',[]);
  const card=tpl.content.querySelector('.plan-card'),thread=document.querySelector('.conversation-thread');
  if(!card||!thread)return null;card.id='planSmoke';thread.append(card);card.scrollIntoView();
  const box=card.getBoundingClientRect();return {width:box.width,threadWidth:thread.getBoundingClientRect().width,steps:[...card.querySelectorAll('.plan-step')].map(li=>li.innerText.replace(/\s+/g,' ').trim()),actions:[...card.querySelectorAll('footer [data-action]')].map(b=>b.dataset.action),ids:[...card.querySelectorAll('footer [data-id]')].map(b=>b.dataset.id),lead:lead.name,dev:dev.name,height:box.height};
 });
 assert.ok(info,'plan kartı çizilmedi');
 assert.equal(info.steps.length,2);
 assert.match(info.steps[0],new RegExp(info.dev));
 assert.match(info.steps[1],/#1 sonrası/);
 assert.doesNotMatch(info.steps[1],/j1/);
 assert.deepEqual(info.actions,['planReject','plan','planApprove']);
 assert.deepEqual(info.ids,['d-plan','d-plan','d-plan']);
 assert.ok(info.height>60,'kart görünür değil: yükseklik '+info.height);
 assert.ok(info.width>info.threadWidth*0.6,'kart çok dar: '+info.width+'/'+info.threadWidth);
 await w.locator('#planSmoke').screenshot({path:'.smoke/plan-karti.png'});
 assert.deepEqual(errors,[]);console.log('PASS plan approval card renders steps, dependencies and actions');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exit(1)});

const {_electron}=require('playwright-core'),path=require('node:path'),assert=require('node:assert/strict');
let seeded;
const profile=require('./seeded-profile.cjs')('katman-step-cards-',s=>{
  const team=s.teams[0],[a,b]=team.members,t=Date.now()-60000,task='task-steps';
  seeded={team:team.id};
  s.tasks=[{id:task,title:'Giriş hatasını düzelt',description:'Giriş hatasını düzelt',target:team.id,status:'Bitti',session:'',files:[],folders:[],created:t}];
  s.messages=[{id:'m1',time:t,target:team.id,who:'user',text:'Giriş hatasını düzelt',task,session:''}];
  const e=(n,type,agent,fields)=>({id:'e'+n,time:t+n*1000,type,agent,task,title:fields.title||'Araç kullanımı',detail:fields.detail||'',...fields});
  s.feed=[e(1,'turn-start',a,{title:'Planlama'}),e(2,'tool',a,{kind:'okuyor',detail:'Grep · login'}),e(3,'tool',a,{kind:'okuyor',detail:'Read · src/<giris>.js'}),
    e(4,'handoff',a,{title:'Devredildi → Uygulayıcı',detail:'Düzeltmeyi yap'}),e(5,'tool',b,{kind:'yazıyor',detail:'Edit · src/giris.js'}),
    e(6,'tool',b,{kind:'test',detail:'Bash · npm test'}),e(7,'done',a,{title:'Görev tamamlandı',detail:'Giriş düzeldi'})];
  return s;
});
(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 await w.click('[data-page=chat]');await w.click('[data-activity-view=detayli]');await w.waitForSelector('#chatSteps details.step-cards');
 assert.match(await w.locator('#chatSteps summary').first().textContent(),/7 adım/);
 assert.equal(await w.locator('#chatSteps details.step-cards').evaluate(d=>d.open),false,'biten görevin kartı katlı başlamalı');
 await w.click('#chatSteps details.step-cards>summary');
 const openRows=w.locator('#chatSteps details.step-cards>ol>.step-card');
 assert.equal(await openRows.count(),3,'son 3 adım açık olmalı');
 assert.deepEqual(await openRows.evaluateAll(els=>els.map(e=>[...e.classList].find(c=>c.startsWith('step-')&&c!=='step-card'))),['step-düzenleme','step-test','step-bitti']);
 assert.match(await w.locator('.step-older>summary').textContent(),/4 önceki adım/);
 assert.ok(await w.locator('#chatSteps').innerHTML().then(h=>h.includes('&lt;giris&gt;')),'hedef metni kaçışlanmalı');
 assert.ok(await openRows.first().locator(':scope>.ico').isVisible(),'adım simgesi görünmeli');
 const link=openRows.first().locator('.file-link');
 assert.equal(await link.count(),1,'düzenleme adımı dosya bağlantısı göstermeli');
 assert.equal(await link.getAttribute('data-action'),'gitFile');
 await w.click('.step-older>summary');
 // Açık/kapalı durumu yeniden çizimde korunmalı.
 await w.click('[data-activity-view=detayli]');await w.waitForSelector('[data-activity-view=detayli].active');
 assert.equal(await w.locator('#chatSteps details.step-cards').evaluate(d=>d.open),true,'kart yeniden çizimde kapanmamalı');
 assert.equal(await w.locator('.step-older').evaluate(d=>d.open),true,'önceki adımlar yeniden çizimde kapanmamalı');
 await w.waitForFunction(()=>(document.querySelector('#chatSteps .step-cards')?.getBoundingClientRect().height||0)>120,null,{timeout:5000}).catch(()=>{});
 const box=await w.locator('#chatSteps .step-cards').boundingBox();assert.ok(box&&box.height>120,'kart sıkışmamalı: '+box?.height);
 await w.screenshot({path:'.smoke/adim-kartlari.png'});
 assert.deepEqual(errors,[]);console.log('PASS sohbet içi adım kartları: tür simgeleri, son 3 açık, önceki adımlar, kaçış, durum koruma.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});

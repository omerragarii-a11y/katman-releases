const {_electron}=require('playwright-core'),path=require('node:path'),assert=require('node:assert/strict');
const profile=require('./seeded-profile.cjs')('katman-todos-',s=>{
  const team=s.teams[0],[a]=team.members,t=Date.now()-60000,task='task-todos';
  s.tasks=[{id:task,title:'Giriş hatasını düzelt',description:'Giriş hatasını düzelt',target:team.id,status:'Bitti',session:'',files:[],folders:[],created:t,
    todos:{agent:a,time:t+5000,items:[{text:'Hatayı bul',status:'completed'},{text:'<Düzeltmeyi> yaz',status:'completed'},{text:'Testleri çalıştır',status:'in_progress'},{text:'Belgeyi güncelle',status:'cancelled'}]}}];
  s.messages=[{id:'m1',time:t,target:team.id,who:'user',text:'Giriş hatasını düzelt',task,session:''}];
  s.feed=[{id:'e1',time:t+1000,type:'tool',agent:a,task,title:'Araç kullanımı',kind:'okuyor',detail:'Read · src/giris.js'}];
  return s;
});
(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 await w.click('[data-page=chat]');await w.click('[data-activity-view=detayli]');await w.waitForSelector('#chatSteps details.todo-panel');
 const panel=w.locator('#chatSteps details.todo-panel');
 assert.match(await panel.locator('summary').textContent(),/Yapılacaklar.*2\/3/,'iptal edilen madde sayılmaz');
 assert.equal(await panel.evaluate(d=>d.open),false,'biten görevin listesi katlı başlamalı');
 await w.click('#chatSteps details.todo-panel>summary');
 const rows=panel.locator('.todo-item');
 assert.equal(await rows.count(),4);
 assert.deepEqual(await rows.evaluateAll(els=>els.map(e=>[...e.classList].find(c=>c!=='todo-item'))),['todo-completed','todo-completed','todo-in_progress','todo-cancelled']);
 assert.ok(await panel.innerHTML().then(h=>h.includes('&lt;Düzeltmeyi&gt;')),'metin kaçışlanmalı');
 assert.ok(await rows.first().locator('.ico').isVisible(),'durum simgesi görünmeli');
 assert.equal(await panel.locator('.todo-bar>i').evaluate(i=>i.style.width),'67%');
 // Yeniden çizimde açık kalmalı.
 await w.click('[data-activity-view=detayli]');await w.waitForSelector('[data-activity-view=detayli].active');
 assert.equal(await w.locator('#chatSteps details.todo-panel').evaluate(d=>d.open),true,'liste yeniden çizimde kapanmamalı');
 const box=await w.locator('#chatSteps .todo-panel').boundingBox();assert.ok(box&&box.height>100,'panel sıkışmamalı: '+box?.height);
 await w.screenshot({path:'.smoke/yapilacaklar.png'});
 assert.deepEqual(errors,[]);console.log('PASS canlı yapılacaklar: ilerleme, durumlar, kaçış, katlama, durum koruma.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});

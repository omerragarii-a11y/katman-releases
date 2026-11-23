const {_electron}=require('playwright-core'),path=require('node:path'),assert=require('node:assert/strict');
let seeded;
const profile=require('./seeded-profile.cjs')('katman-member-filter-',s=>{
  const team=s.teams[0],[a,b]=team.members,t=Date.now()-60000;
  seeded={team:team.id,a,b};
  s.messages=[
    {id:'m1',time:t,target:team.id,who:'user',text:'Ekibe soru',session:''},
    {id:'m2',time:t+1000,target:team.id,who:a,text:'Birinci üye yanıtı',session:''},
    {id:'m3',time:t+2000,target:team.id,who:b,text:'İkinci üye yanıtı',session:''},
    {id:'m4',time:t+3000,target:team.id,who:b,text:'İkinci üye ek not',session:''}
  ];
  return s;
});
const visible=w=>w.$$eval('#chatLog .conversation-message',els=>els.filter(e=>!e.hidden).map(e=>e.dataset.who));
(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 await w.click('[data-page=chat]');await w.waitForSelector('.member-filter');
 const st=await w.evaluate(()=>window.katman.do('state'));const members=st.teams.find(t=>t.id===seeded.team).members;
 assert.equal(await w.locator('.member-filter-chip').count(),members.length+1,'Tümü + her üye için bir çip olmalı');
 assert.equal(await w.locator('.member-filter-chip.active').getAttribute('data-member-filter'),'');
 assert.deepEqual(await visible(w),['user',seeded.a,seeded.b,seeded.b]);
 await w.click('.member-filter-chip[data-member-filter="'+seeded.b+'"]');
 assert.deepEqual(await visible(w),['user',seeded.b,seeded.b],'yalnız kullanıcı ve seçili üye kalmalı');
 assert.equal(await w.locator('.member-filter-chip[data-member-filter="'+seeded.b+'"]').getAttribute('aria-pressed'),'true');
 await w.screenshot({path:'.smoke/uye-filtresi.png'});
 // Yeniden çizimde (aktivite görünümü değişimi) seçim korunmalı.
 await w.click('[data-activity-view=detayli]');await w.waitForSelector('[data-activity-view=detayli].active');
 assert.deepEqual(await visible(w),['user',seeded.b,seeded.b],'yeniden çizimde filtre kayboldu');
 await w.click('.member-filter-chip[data-member-filter=""]');
 assert.equal((await visible(w)).length,4,'Tümü tüm mesajları göstermeli');
 // Bireysel sohbette filtre çubuğu olmamalı.
 await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');await w.click('[data-action=newSession][data-target="'+seeded.a+'"]');await w.waitForSelector('.chat-agent-pick');
 assert.equal(await w.locator('.member-filter').count(),0,'bireysel sohbette filtre çubuğu olmamalı');
 assert.deepEqual(errors,[]);console.log('PASS üyeye göre akış filtresi: çipler, süzme, yeniden çizimde koruma, Tümü, bireyselde gizli.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});

const {_electron}=require('playwright-core'),path=require('node:path'),assert=require('node:assert/strict');
const profile=require('./seeded-profile.cjs')('katman-verify-',s=>{
  const team=s.teams[0],[a,b]=team.members,t=Date.now()-60000;
  const task=(id,title,status,verification)=>({id,title,description:title,target:team.id,status,session:'',files:[],folders:[],created:t,...(verification?{verification}:{})});
  s.tasks=[
    task('v-pass','Girişi düzelt','Bitti',{status:'passed',source:'command',command:'npm test',agent:b,time:t+5000,runs:2}),
    task('v-fail','Ödemeyi düzelt','Yapılıyor',{status:'failed',source:'qa',command:'2 test kırık',agent:b,time:t+6000,runs:1}),
    {...task('v-none','Metni güncelle','Bitti'),edited:['src/metin.js']}
  ];
  s.messages=[{id:'m1',time:t,target:team.id,who:'user',text:'Girişi düzelt',task:'v-pass',session:''}];
  s.feed=[{id:'e1',time:t+1000,type:'turn-start',agent:a,task:'v-pass',title:'Planlama',detail:''},
    {id:'e2',time:t+2000,type:'test-fail',agent:b,task:'v-pass',title:'Testler kaldı',detail:'npm test'},
    {id:'e3',time:t+3000,type:'test-pass',agent:b,task:'v-pass',title:'Testler geçti',detail:'npm test'},
    {id:'e4',time:t+4000,type:'done',agent:a,task:'v-pass',title:'Görev tamamlandı',detail:'Tamam'}];
  s.reports=[{id:'r1',time:t+5000,task:'v-pass',target:team.id,title:'Girişi düzelt',text:'Giriş düzeldi'},
    {id:'r2',time:t+5000,task:'v-none',target:team.id,title:'Metni güncelle',text:'Metin güncellendi'}];
  return s;
});
(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 // Sohbet: adım kartı başlığında rozet, akışta kaldı → geçti adımları.
 await w.click('[data-page=chat]');await w.click('[data-activity-view=detayli]');await w.waitForSelector('#chatSteps details.step-cards');
 const head=w.locator('#chatSteps summary .verify-badge').first();
 assert.match(await head.getAttribute('class'),/verify-passed/);
 assert.match(await head.getAttribute('title'),/npm test · 2 çalıştırma/);
 await w.click('#chatSteps details.step-cards>summary');
 const kinds=await w.locator('#chatSteps .step-card').evaluateAll(els=>els.map(e=>[...e.classList].find(c=>c.startsWith('step-')&&c!=='step-card')));
 assert.ok(kinds.includes('step-kaldı')&&kinds.includes('step-geçti'),'test adımları akışta görünmeli: '+kinds);
 // Görev panosu: her kartta doğru rozet.
 await w.click('[data-page=tasks]');await w.waitForSelector('.taskcard');
 const badge=id=>w.locator('.taskcard[data-id="'+id+'"] .verify-badge').getAttribute('class');
 assert.match(await badge('v-pass'),/verify-passed/);
 assert.match(await badge('v-fail'),/verify-failed/);
 assert.match(await badge('v-none'),/verify-none/);
 // Raporlar: tam etiketli rozet.
 await w.click('[data-page=reports]');await w.waitForSelector('.record');
 const labels=await w.locator('.record .verify-badge').allTextContents();
 assert.ok(labels.some(t=>/Test: Geçti/.test(t))&&labels.some(t=>/Test: Çalıştırılmadı/.test(t)),'rapor rozetleri: '+labels);
 await w.screenshot({path:'.smoke/dogrulama-rozetleri.png'});
 assert.deepEqual(errors,[]);console.log('PASS doğrulama rozetleri: sohbet, görev panosu ve raporlarda geçti/kaldı/çalıştırılmadı.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});

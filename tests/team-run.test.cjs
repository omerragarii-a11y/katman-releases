const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {Office,fresh,waveSize,restoreCheckpoint,qaVerdict,jobFileSummary}=require('../office.cjs');
const {approvePlans}=require('./plan-helper.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const card=()=>({id:'card',title:'Takım teslimi',description:'',files:[],status:'Yapılacak'});
const reply=text=>({text,usage:{input_tokens:2,output_tokens:1}});
const isPlan=p=>p.includes('Create a small executable plan');
const isReview=p=>p.includes('Review these handoffs');

test('Bir işin hatası paralel işi düşürmez, devam yalnız kalan işi çalıştırır',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,,analyst]=s.agents,team=s.teams[0],t=card();
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'b',agent:analyst.id,task:'work B',after:[]}];
  const calls={plan:0,dev:0,analyst:0};
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p)){calls.plan++;return reply(JSON.stringify({plan:'İki iş',jobs}))}
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(a.id===dev.id){if(++calls.dev===1)throw Error('motor çöktü');return reply('SONUC A')}
    if(a.id===analyst.id){calls.analyst++;return reply('SONUC B')}
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Beklemede');
  assert.match(t.error,/a \(motor çöktü\)/);
  assert.equal(t.teamRun.outputs.b,'SONUC B');
  assert.equal(t.teamRun.outputs.a,undefined);
  await office.start(t,team.id,{resume:true});
  assert.equal(t.status,'Bitti');
  assert.deepEqual(calls,{plan:1,dev:2,analyst:1});
  assert.equal(t.teamRun,undefined);
  assert.ok(lead);
});

test('Devam etmeden yeniden başlatma kayıtlı planı siler',async()=>{
  const s=fresh(TMP_PROJECT),[,dev]=s.agents,team=s.teams[0],t=card();
  t.teamRun={plan:'eski',jobs:[{id:'a',agent:dev.id,task:'eski iş',after:[]}],outputs:{a:'ESKI'}};
  let planned=0;
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p)){planned++;return reply(JSON.stringify({plan:'yeni',jobs:[{id:'n',agent:dev.id,task:'yeni iş',after:[]}]}))}
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Bitti'}));
    return reply('YENI');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(planned,1);
  assert.equal(t.status,'Bitti');
});

test('İş başına süre sınırı yalnız o işi düşürür',async()=>{
  const s=fresh(TMP_PROJECT),[,dev,,analyst]=s.agents,team={...s.teams[0],limits:{jobMinutes:0.0005}},t=card();
  s.teams[0]=team;
  const jobs=[{id:'slow',agent:dev.id,task:'yavaş',after:[]},{id:'fast',agent:analyst.id,task:'hızlı',after:[]}];
  const office=new Office(s,()=>{},async(a,p,dir,signal)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'süre',jobs}));
    if(a.id===dev.id)return new Promise((_,rej)=>signal.addEventListener('abort',()=>rej(Error('Çalışma durduruldu.')),{once:true}));
    return reply('HIZLI');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Beklemede');
  assert.match(t.error,/slow işi .*süre sınırını aştı/);
  assert.equal(t.teamRun.outputs.fast,'HIZLI');
});

test('En fazla eş zamanlı iş sınırına uyulur',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,,analyst]=s.agents,team={...s.teams[0],limits:{maxParallel:1}},t=card();
  s.teams[0]=team;
  const jobs=[{id:'a',agent:dev.id,task:'A',after:[]},{id:'b',agent:analyst.id,task:'B',after:[]}];
  let live=0,peak=0;
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'p',jobs}));
    if(a.id===lead.id)return reply(JSON.stringify({approved:true,report:'ok'}));
    live++;peak=Math.max(peak,live);await delay(10);live--;return reply('ok');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.equal(peak,1);
});

test('waveSize kota dolarken sıralı çalışır',()=>{
  const agents=[{engine:'claude'},{engine:'codex'}];
  const quiet=()=>({});
  const tight=id=>id==='codex'?{primary:{usedPercent:93}}:{};
  assert.equal(waveSize({},agents,quiet),3);
  assert.equal(waveSize({maxParallel:5},agents,quiet),5);
  assert.equal(waveSize({parallel:false,maxParallel:5},agents,quiet),1);
  assert.equal(waveSize({maxParallel:5},agents,tight),1);
});

test('restoreCheckpoint kadroya uymayan planı reddeder',()=>{
  const lead={id:'L',role:'lead'},dev={id:'D',role:'dev'};
  const byId=new Map([[lead.id,lead],[dev.id,dev]]);
  const jobs=[{id:'a',agent:'D',task:'iş',after:[]}];
  assert.equal(restoreCheckpoint(null,byId),null);
  assert.equal(restoreCheckpoint({jobs:[{id:'a',agent:'X',task:'iş',after:[]}]},byId),null);
  const ok=restoreCheckpoint({plan:'p',jobs,outputs:{a:'çıktı',zz:'yabancı'}},byId);
  assert.deepEqual(ok.outputs,[['a','çıktı']]);
});

test('qaVerdict geçti beyanını kalan test komutuyla çürütür',()=>{
  const out=JSON.stringify({passed:true,report:'hepsi yeşil'});
  const failed={source:'command',status:'failed',command:'npm test',agent:'qa',time:200};
  assert.equal(qaVerdict(out,failed,100,'qa').passed,false);
  assert.equal(qaVerdict(out,failed,100,'qa').overridden,true);
  assert.equal(qaVerdict(out,failed,300,'qa').passed,true);
  assert.equal(qaVerdict(out,failed,100,'dev').passed,true);
  assert.equal(qaVerdict(out,{...failed,status:'passed'},100,'qa').ran,true);
});

test('Aynı dosyaya yazan ikinci iş durdurulur ve diğeri bitince notla yeniden koşar',async()=>{
  const s=fresh(TMP_PROJECT),[,dev,,analyst]=s.agents,team=s.teams[0],t=card();
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'b',agent:analyst.id,task:'work B',after:[]}];
  const prompts=[];let release;const hold=new Promise(r=>{release=r});
  const office=new Office(s,()=>{},async(a,p,dir,signal)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'çakışma',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(a.id===dev.id){await hold;return reply('SONUC A')}
    if(a.id===analyst.id){prompts.push(p);if(prompts.length>1)return reply('SONUC B');
      return new Promise((_,rej)=>{signal.addEventListener('abort',()=>rej(Error('Çalışma durduruldu.')),{once:true});setTimeout(()=>{assert.ok(office.stopConflicting(t.id,analyst.id,'src/x.js',dev.id));setTimeout(release,5)},5)})}
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.equal(prompts.length,2);
  assert.match(prompts[1],/stopped because job a was editing src\/x\.js/);
});

test('Uygulama kapanınca yarıda kalan işe devamda uyarı notu düşülür',async()=>{
  const s=fresh(TMP_PROJECT),[,dev]=s.agents,team=s.teams[0],t=card();
  t.status='Beklemede';t.teamRun={plan:'yarım',jobs:[{id:'a',agent:dev.id,task:'iş A',after:[]}],outputs:{},active:['a']};
  let prompt='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(a.id===dev.id){prompt=p;return reply('SONUC A')}
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id,{resume:true});
  assert.equal(t.status,'Bitti');
  assert.match(prompt,/This job was interrupted earlier/);
});

test('Geçici motor hatası bir kez otomatik yeniden denenir, kalıcı hata denenmez',async()=>{
  const {isTransient}=require('../team-exec.cjs');
  assert.ok(isTransient(Error('Zaman aşımı: Codex 5 dk yanıt vermedi.')));
  assert.ok(isTransient(Error('429 rate limit exceeded')));
  assert.ok(!isTransient(Error('motor çöktü')));
  assert.ok(!isTransient(Object.assign(Error('Zaman aşımı: x'),{conflict:{file:'a'}})));
  const s=fresh(TMP_PROJECT),[,dev]=s.agents,team=s.teams[0],t=card();
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]}];
  let n=0,second='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Tek iş',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(a.id===dev.id){if(++n===1)throw Error('Zaman aşımı: motor 5 dk yanıt vermedi.');second=p;return reply('SONUC A')}
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.equal(n,2);
  assert.match(second,/This job was interrupted earlier/);
  assert.ok(office.s.feed.some(e=>e.type==='retry'));
});

const isRecover=p=>p.includes('failed permanently');
// Kurtarma testleri: dev'in "a" işi kalıcı olarak düşer, analist "b" işi ona bağlıdır.
function recoveryOffice(recover,{limits}={}){
  const s=fresh(TMP_PROJECT),[,dev,,analyst]=s.agents,team=s.teams[0],t=card();
  if(limits)team.limits={...team.limits,...limits};
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'b',agent:analyst.id,task:'work B',after:['a']}];
  const seen={recover:0,dev:0,analyst:[]};
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'İki iş',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(isRecover(p)){seen.recover++;return reply(JSON.stringify({recover:recover({dev,analyst,prompt:p}),question:''}))}
    if(a.id===dev.id){seen.dev++;throw Error('derleme hatası')}
    if(a.id===analyst.id){seen.analyst.push(p);return reply('SONUC '+seen.analyst.length)}
    return reply('');
  });
  approvePlans(office);
  return {s,team,t,office,seen,dev,analyst};
}

test('Lider kalıcı hatada işi daraltılmış görevle başka üyeye devreder',async()=>{
  let recoverPrompt='';
  const {t,team,office,seen,analyst}=recoveryOffice(({analyst,prompt})=>{recoverPrompt=prompt;return [{job:'a',action:'reassign',agent:analyst.id,task:'daraltılmış A',note:'küçük parça yap'}]});
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.deepEqual([seen.recover,seen.dev,seen.analyst.length],[1,1,2]);
  assert.match(recoverPrompt,/derleme hatası/);
  assert.match(seen.analyst[0],/daraltılmış A/);
  assert.match(seen.analyst[0],/derleme hatası[\s\S]*küçük parça yap/);
  assert.ok(office.s.feed.some(e=>e.type==='retry'&&e.agent===analyst.id));
});

test('Lider düşen işi atlarsa bağlı iş liderin notuyla devam eder',async()=>{
  const {t,team,office,seen}=recoveryOffice(()=>[{job:'a',action:'skip',agent:'',task:'',note:'gerek yok'}]);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.deepEqual([seen.recover,seen.dev,seen.analyst.length],[1,1,1]);
  assert.match(seen.analyst[0],/SKIPPED by the team leader[\s\S]*gerek yok/);
});

test('Kurtarma tur sınırına uyar, geçersiz kararlar ve kapalı ayar işi düşürür',async()=>{
  const retry=recoveryOffice(()=>[{job:'a',action:'retry',agent:'',task:'',note:''}]);
  await retry.office.start(retry.t,retry.team.id);
  assert.equal(retry.t.status,'Beklemede');
  assert.deepEqual([retry.seen.recover,retry.seen.dev,retry.seen.analyst.length],[1,2,0]);
  const bogus=recoveryOffice(()=>[{job:'yok',action:'retry',agent:'',task:'',note:''},{job:'a',action:'reassign',agent:'dışarıdan',task:'',note:''},{job:'a',action:'stop',agent:'',task:'',note:''}]);
  await bogus.office.start(bogus.t,bogus.team.id);
  assert.equal(bogus.t.status,'Beklemede');
  assert.deepEqual([bogus.seen.recover,bogus.seen.dev],[1,1]);
  const off=recoveryOffice(()=>{throw Error('çağrılmamalı')},{limits:{recoveries:0}});
  await off.office.start(off.t,off.team.id);
  assert.equal(off.t.status,'Beklemede');
  assert.match(off.t.error,/a \(derleme hatası\)/);
  assert.equal(off.seen.recover,0);
});

test('Lider revizyonunda revize edilen işe bağlı QA yeniden test eder',async()=>{
  const s=fresh(TMP_PROJECT),[,dev,qa]=s.agents,team=s.teams[0],t=card();
  team.limits={...team.limits,autoTest:false};
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'q',agent:qa.id,task:'test A',after:['a']}];
  const seen={review:0,dev:[],qa:[]};
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Kod ve test',jobs}));
    if(isReview(p))return reply(JSON.stringify(++seen.review===1?{approved:false,report:'eksik',decisions:[],lessons:[],revise:[{job:'a',feedback:'hata mesajını düzelt'}],question:''}:{approved:true,report:'Tamam'}));
    if(a.id===dev.id){seen.dev.push(p);return reply('SONUC A'+seen.dev.length)}
    if(a.id===qa.id){seen.qa.push(p);return reply(JSON.stringify({passed:true,report:'geçti '+seen.qa.length,question:''}))}
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.deepEqual([seen.review,seen.dev.length,seen.qa.length],[2,2,2]);
  assert.match(seen.dev[1],/Leader review feedback: hata mesajını düzelt[\s\S]*SONUC A1/);
  assert.match(seen.qa[1],/sent a back for revision/);
  assert.match(seen.qa[1],/SONUC A2/);
  assert.ok(office.s.feed.some(e=>e.title==='Revizyon sonrası QA yeniden çalışacak'));
  assert.deepEqual(t.todos.items.slice(0,2).map(x=>[x.status,x.revision]),[['completed',1],['completed',undefined]]);
});

test('Lider birden çok işi revize edince işler paralel koşar',async()=>{
  const s=fresh(TMP_PROJECT),[,dev,,analyst]=s.agents,team=s.teams[0],t=card();
  team.limits={...team.limits,autoTest:false};
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'b',agent:analyst.id,task:'work B',after:[]}];
  let review=0,live=0,peak=0;
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'İki iş',jobs}));
    if(isReview(p))return reply(JSON.stringify(++review===1?{approved:false,report:'',decisions:[],lessons:[],revise:[{job:'a',feedback:'x'},{job:'b',feedback:'y'}],question:''}:{approved:true,report:'Tamam'}));
    if(review>0){live++;peak=Math.max(peak,live);await delay(30);live--}
    return reply('SONUC');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.equal(peak,2);
});

test('Hızlı işe bağlı iş, yavaş paralel işin bitmesini beklemeden başlar',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,,analyst]=s.agents,team=s.teams[0],t=card();
  team.limits={...team.limits,autoTest:false};
  const jobs=[{id:'slow',agent:dev.id,task:'yavaş iş',after:[]},{id:'fast',agent:analyst.id,task:'hızlı iş',after:[]},{id:'next',agent:lead.id,task:'sonraki iş',after:['fast']}];
  const at={};
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Üç iş',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(p.includes('yavaş iş')){await delay(400);at.slowEnd=Date.now();return reply('YAVAŞ')}
    if(p.includes('sonraki iş')){at.nextStart=Date.now();return reply('SONRAKI')}
    return reply('HIZLI');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.ok(at.nextStart<at.slowEnd,'bağlı iş yavaş işi beklememeli');
});

test('QA onayı alınamazsa takım durmaz, lider kurtarma turunda karar verir',async()=>{
  const s=fresh(TMP_PROJECT),[,dev,qa]=s.agents,team=s.teams[0],t=card();
  team.limits={...team.limits,autoTest:false,reviews:0};
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'q',agent:qa.id,task:'test A',after:['a']}];
  let recoverPrompt='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Kod ve test',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(isRecover(p)){recoverPrompt=p;return reply(JSON.stringify({recover:[{job:'q',action:'skip',agent:'',task:'',note:'elle test edilecek'}],question:''}))}
    if(a.id===qa.id)return reply(JSON.stringify({passed:false,report:'buton çalışmıyor',question:''}));
    return reply('SONUC A');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.match(recoverPrompt,/QA onayı alınamadı[\s\S]*buton çalışmıyor/);
  assert.ok(office.s.feed.some(e=>e.type==='error'&&e.title==='QA onayı alınamadı'));
});

test('QA hatası ham JSON değil okunur rapor gösterir; QA ortam kısıtını hata saymaz',async()=>{
  const s=fresh(TMP_PROJECT),[,dev,qa]=s.agents,team=s.teams[0],t=card();
  team.limits={...team.limits,autoTest:false,reviews:0};
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'q',agent:qa.id,task:'test A',after:['a']}];
  let recoverPrompt='',qaPrompt='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Kod ve test',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(isRecover(p)){recoverPrompt=p;return reply(JSON.stringify({recover:[{job:'q',action:'skip',agent:'',task:'',note:''}],question:''}))}
    if(a.id===qa.id){qaPrompt=p;return reply(JSON.stringify({passed:false,report:'GEÇTİ — birim\nKALDI — buton',question:''}))}
    return reply('SONUC A');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.match(qaPrompt,/not failures[\s\S]*unverified/);
  assert.match(recoverPrompt,/QA onayı alınamadı\. GEÇTİ — birim/);
  assert.doesNotMatch(recoverPrompt,/QA onayı alınamadı\. \{/);
});

test('Devam: revizyon sayacı, inceleme turu ve lider geri bildirimi korunur',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev]=s.agents,team={...s.teams[0],limits:{reviews:2,autoTest:false}},t=card();
  s.teams[0]=team;
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]}];
  let reviews=0,devCalls=0,crash=true;const devPrompts=[];
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'p',jobs}));
    if(isReview(p)){reviews++;return reply(JSON.stringify({approved:false,report:'eksik '+reviews,decisions:[],lessons:[],revise:[{job:'a',feedback:'hata mesajını düzelt'}]}))}
    if(a.id===dev.id){
      devPrompts.push(p);
      // İlk revizyon koşusunda uygulama "kapanır".
      if(++devCalls===2&&crash){crash=false;office.runs.get(t.id).ctl.abort();throw Error('kapandı')}
      return reply('SONUC A'+devCalls);
    }
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id);
  assert.equal(reviews,1);
  assert.deepEqual(t.teamRun.revisions,{a:1});
  assert.equal(t.teamRun.reviewRound,1);
  assert.match(t.teamRun.redo.a.note,/hata mesajını düzelt/);
  t.status='Beklemede';t.error='Görev durduruldu';
  await office.start(t,team.id,{resume:true});
  assert.match(devPrompts[2],/hata mesajını düzelt/);
  // Sınır 2 tur: devamdan önce 1 tur harcandı, devamda yalnız 1 tur daha açılır.
  assert.equal(reviews,3);
  assert.equal(devCalls,4);
  assert.equal(t.status,'Beklemede');
  assert.equal(t.todos.items[0].revision,2);
});

test('jobFileSummary dosyaları satır sayılarıyla özetler',()=>{
  assert.deepEqual(jobFileSummary(null),[]);
  assert.deepEqual(jobFileSummary({'src/a.js':{add:12,del:3},'b.md':{add:0,del:0}}),['src/a.js (+12/-3)','b.md']);
});

test('restoreCheckpoint iş dosyalarını kadroya göre temizler',()=>{
  const dev={id:'D',role:'dev'},byId=new Map([['D',dev]]);
  const jobs=[{id:'a',agent:'D',task:'iş',after:[]}];
  const ok=restoreCheckpoint({plan:'p',jobs,outputs:{},files:{a:{'x.js':{add:2,del:-1},'':{add:1}},zz:{'y.js':{add:1,del:0}}}},byId);
  assert.deepEqual(ok.files,{a:{'x.js':{add:2,del:0}}});
});

test('Lider incelemesi işin yazdığı dosyaları görür',async()=>{
  const s=fresh(TMP_PROJECT),[,dev]=s.agents,team=s.teams[0],t=card();
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]}];
  s.tasks.push(t);let reviewPrompt='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Tek iş',jobs}));
    if(isReview(p)){reviewPrompt=p;return reply(JSON.stringify({approved:true,report:'Tamam'}))}
    if(a.id===dev.id){office.activity(dev.id,t.id,'Edit · src/katman-ornek.js');return reply('SONUC A')}
    return reply('');
  });
  approvePlans(office);
  await office.start(t,team.id);
  clearTimeout(office.liveTimer);
  assert.equal(t.status,'Bitti');
  assert.match(reviewPrompt,/src\/katman-ornek\.js/);
});

const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const tempRepo=()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-git-'));
  try{execFileSync('git',['init','-q'],{cwd:dir,windowsHide:true})}catch{return null}
  fs.writeFileSync(path.join(dir,'eski.txt'),'1');
  return dir;
};
test('gitSnapshot yeni ve değişen dosyaları ayırır',async t=>{
  const {gitSnapshot,snapshotDiff}=require('../team-exec.cjs');
  const dir=tempRepo();if(!dir)return t.skip('git yok');
  try{
    const before=await gitSnapshot(dir);
    assert.ok(before.has('eski.txt'));
    fs.mkdirSync(path.join(dir,'src'));fs.writeFileSync(path.join(dir,'src','yeni.js'),'x');
    const later=Date.now()/1000+5;fs.utimesSync(path.join(dir,'eski.txt'),later,later);
    assert.deepEqual(snapshotDiff(before,await gitSnapshot(dir)).sort(),['eski.txt','src/yeni.js']);
    assert.deepEqual(snapshotDiff(null,before),[]);
    assert.equal(await gitSnapshot(path.join(dir,'yok')),null);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Kabukla yazılan dosya git farkıyla iş kaydına ve lider incelemesine girer',async t=>{
  const dir=tempRepo();if(!dir)return t.skip('git yok');
  try{
    const s=fresh(dir),[,dev]=s.agents,team=s.teams[0],c=card();
    const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]}];
    s.tasks.push(c);let reviewPrompt='';
    const office=new Office(s,()=>{},async(a,p)=>{
      if(isPlan(p))return reply(JSON.stringify({plan:'Tek iş',jobs}));
      if(isReview(p)){reviewPrompt=p;return reply(JSON.stringify({approved:true,report:'Tamam'}))}
      if(a.id===dev.id){fs.writeFileSync(path.join(dir,'kabuk-cikti.md'),'yazıldı');return reply('SONUC A')}
      return reply('');
    });
    office.trackGit=true;approvePlans(office);
    await office.start(c,team.id);
    clearTimeout(office.liveTimer);
    assert.equal(c.status,'Bitti');
    assert.match(reviewPrompt,/kabuk-cikti\.md/);
    assert.doesNotMatch(reviewPrompt,/eski\.txt/);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

// Kullanıcının tek iş kontrolü (Durdur / Yeniden başlat / Atla): ilk çağrıda iş askıda kalır, kullanıcı müdahale eder.
function jobControlOffice(action){
  const s=fresh(TMP_PROJECT),[,dev,,analyst]=s.agents,team=s.teams[0],t=card();
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'b',agent:analyst.id,task:'work B',after:['a']}];
  const calls={dev:0,analyst:0};
  const office=new Office(s,()=>{},async(a,p,dir,signal)=>{
    if(isPlan(p))return reply(JSON.stringify({plan:'Sıralı iki iş',jobs}));
    if(isReview(p))return reply(JSON.stringify({approved:true,report:'Tamam'}));
    if(a.id===dev.id){
      if(++calls.dev===1)return new Promise((_,rej)=>{signal.addEventListener('abort',()=>rej(Error('Çalışma durduruldu.')),{once:true});setTimeout(()=>office.jobControl(t.id,'a',action),10)});
      return reply('SONUC A');
    }
    if(a.id===analyst.id){calls.analyst++;return reply('SONUC B')}
    return reply('');
  });
  approvePlans(office);
  return {office,t,team,calls};
}

test('Kullanıcı çalışan işi yeniden başlatır; iş baştan koşar ve ekip tamamlanır',async()=>{
  const {office,t,team,calls}=jobControlOffice('retry');
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.equal(t.teamRun?.outputs?.a??'SONUC A','SONUC A');
  assert.deepEqual(calls,{dev:2,analyst:1});
  assert.ok(office.s.feed.some(e=>/yeniden başlattı/.test(e.text||e.title||JSON.stringify(e))));
});

test('Kullanıcı çalışan işi atlar; iş yeniden koşmaz, bağlı iş devam eder',async()=>{
  const {office,t,team,calls}=jobControlOffice('skip');
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.deepEqual(calls,{dev:1,analyst:1});
});

test('Kullanıcı çalışan işi durdurur; iş hatalı sayılır ve görev beklemeye düşer',async()=>{
  const {office,t,team,calls}=jobControlOffice('stop');
  await office.start(t,team.id);
  assert.notEqual(t.status,'Bitti');
  assert.equal(calls.analyst,0);
  assert.match(String(t.error||''),/a/);
});

test('jobControl geçersiz istekleri açık Türkçe hata ile reddeder',()=>{
  const s=fresh(TMP_PROJECT),office=new Office(s,()=>{},async()=>reply(''));
  assert.throws(()=>office.jobControl('yok','a','stop'),/çalışan bir ekip yok/);
});

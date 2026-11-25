const test=require('node:test');
const assert=require('node:assert/strict');
const {Office,fresh,waveSize,restoreCheckpoint,qaVerdict}=require('../office.cjs');
const {approvePlans}=require('./plan-helper.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const card=()=>({id:'card',title:'Takım teslimi',description:'',files:[],status:'Yapılacak'});
const reply=text=>({text,usage:{input_tokens:2,output_tokens:1}});
const isPlan=p=>p.includes('Create a small executable plan');
const isReview=p=>p.includes('Review these handoffs');

test('Bir işin hatası paralel işi düşürmez, devam yalnız kalan işi çalıştırır',async()=>{
  const s=fresh(process.cwd()),[lead,dev,,analyst]=s.agents,team=s.teams[0],t=card();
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
  const s=fresh(process.cwd()),[,dev]=s.agents,team=s.teams[0],t=card();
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
  const s=fresh(process.cwd()),[,dev,,analyst]=s.agents,team={...s.teams[0],limits:{jobMinutes:0.0005}},t=card();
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
  const s=fresh(process.cwd()),[lead,dev,,analyst]=s.agents,team={...s.teams[0],limits:{maxParallel:1}},t=card();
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
  const s=fresh(process.cwd()),[,dev,,analyst]=s.agents,team=s.teams[0],t=card();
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
  const s=fresh(process.cwd()),[,dev]=s.agents,team=s.teams[0],t=card();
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
  const s=fresh(process.cwd()),[,dev]=s.agents,team=s.teams[0],t=card();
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

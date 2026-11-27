const test=require('node:test');
const assert=require('node:assert/strict');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const {workflowHints,BACKGROUND_RULE,CHECKLIST_RULE,NARRATE_RULE}=require('../workflow-hints.cjs');
const {Office,fresh}=require('../office.cjs');
const {NormalChatManager}=require('../normal-chat.cjs');

const occurrences=(text,needle)=>String(text||'').split(needle).length-1;
const RULES=[BACKGROUND_RULE,CHECKLIST_RULE,NARRATE_RULE];

test('workflowHints Claude için kuralları yalnız system hint, diğer motorlar için yalnız prompt olarak verir',()=>{
  const claude=workflowHints({engine:'claude',extra:['hafıza notu','']});
  assert.deepEqual(claude.prompt,[]);
  for(const r of RULES)assert.equal(occurrences(claude.system,r),1);
  assert.match(claude.system,/hafıza notu/);

  const codex=workflowHints({engine:'codex',extra:['hafıza notu']});
  assert.equal(codex.system,'');
  assert.deepEqual(codex.prompt,[...RULES,'hafıza notu']);

  assert.deepEqual(workflowHints({engine:'gemini',progress:false}).prompt,[BACKGROUND_RULE]);
  // Claude system hint stays stable (cache-friendly) even when progress rules are not wanted.
  assert.equal(workflowHints({engine:'claude',progress:false}).system,claude.system.replace(' hafıza notu',''));
  assert.deepEqual(workflowHints({engine:'claude',schema:true}),{system:'',prompt:[]});
  assert.deepEqual(workflowHints({engine:'codex',schema:true}),{system:'',prompt:[]});
});

const officeTurn=async engine=>{
  const s=fresh(TMP_PROJECT),solo=s.agents[3],calls=[];
  solo.engine=engine;
  s.teams[0].members=s.teams[0].members.filter(x=>x!==solo.id);
  const office=new Office(s,()=>{},async(a,p)=>{calls.push({hint:a.systemHint||'',prompt:p});return {text:'Tamamlandı'}});
  await office.start({id:'hint-'+engine,title:'Görev',description:'Çok adımlı bir inceleme yap',files:[]},solo.id);
  assert.equal(calls.length,1);
  return calls[0];
};

test('Bireysel ajan turunda her iş akışı kuralı tam bir kez gider',async()=>{
  const claude=await officeTurn('claude');
  for(const r of RULES){
    assert.equal(occurrences(claude.hint,r),1,'Claude system hint');
    assert.equal(occurrences(claude.prompt,r),0,'Claude promptunda tekrar yok');
  }
  assert.doesNotMatch(claude.prompt,/todo\/checklist tool/,'kimlik metni yapılacaklar talimatını yinelemez');

  const codex=await officeTurn('codex');
  assert.equal(codex.hint,'');
  for(const r of RULES)assert.equal(occurrences(codex.prompt,r),1,'Codex promptunda bir kez');
});

test('Devam eden bireysel oturumda kimlik, profil ve araç rehberi yalnız değiştiğinde yeniden gider',async()=>{
  const s=fresh(TMP_PROJECT),solo={...s.agents[3],engine:'codex'},calls=[];
  s.teams[0].members=s.teams[0].members.filter(x=>x!==solo.id);
  let overflow=false;
  const office=new Office(s,()=>{},async(a,p)=>{
    calls.push({resume:a.resumeId,fresh:a.freshPrompt,prompt:p});
    if(overflow){overflow=false;throw Error('prompt is too long')}
    return {text:'Tamam',sessionId:'sess-'+calls.length};
  });
  const t={id:'light',title:'İş',description:'Kuyruğu incele',files:[],target:solo.id,status:'Çalışıyor'};s.tasks.push(t);
  const signal=new AbortController().signal,IDENTITY=/working independently one-on-one/,TOOLS=/Project tools:/;
  await office.turn(solo,t,'ilk','Görevi yürütüyor',signal,solo.id);
  assert.equal(calls[0].resume,undefined);
  assert.match(calls[0].prompt,IDENTITY);assert.match(calls[0].prompt,TOOLS);

  await office.turn(solo,t,'ikinci','Görevi yürütüyor',signal,solo.id);
  assert.equal(calls[1].resume,'sess-1');
  assert.doesNotMatch(calls[1].prompt,IDENTITY);assert.doesNotMatch(calls[1].prompt,TOOLS);
  assert.match(calls[1].prompt,/User task:/);
  assert.equal(occurrences(calls[1].prompt,CHECKLIST_RULE),0,'devam turunda aynı davranış kuralları prompt geçmişine tekrar yazılmaz');
  assert.match(calls[1].fresh,IDENTITY,'oturumsuz motor kurtarması tam promptu alır');
  assert.equal(occurrences(calls[1].fresh,CHECKLIST_RULE),1,'oturumsuz kurtarma tam kuralları yeniden alır');

  await office.turn({...solo,description:'Yeni profil metni'},t,'üçüncü','Görevi yürütüyor',signal,solo.id);
  assert.equal(calls[2].resume,'sess-2');
  assert.match(calls[2].prompt,/Agent profile: Yeni profil metni/);assert.match(calls[2].prompt,IDENTITY);

  overflow=true;
  await office.turn({...solo,description:'Yeni profil metni'},t,'dördüncü','Görevi yürütüyor',signal,solo.id);
  assert.equal(calls[3].resume,'sess-3');assert.equal(calls[4].resume,undefined);
  assert.match(calls[4].prompt,IDENTITY,'bağlam kurtarmasında taze oturum kimliği yeniden alır');assert.match(calls[4].prompt,TOOLS);
});

const normalTurn=async(engine,text)=>{
  const state={project:TMP_PROJECT,normalChats:[]},calls=[];
  const mgr=new NormalChatManager(()=>state,()=>{},async(spec,prompt)=>{calls.push({hint:spec.systemHint||'',prompt});return {text:'Tamam',sessionId:'s-'+engine}});
  const chat=mgr.create({engine});
  await mgr.send({id:chat.id,text}).done;
  assert.equal(calls.length,1);
  return calls[0];
};

test('Normal sohbette iş akışı kuralları prompt ile system hint arasında yinelenmez',async()=>{
  const long='Bu projede kuyruk mantığını inceleyip iyileştir lütfen';
  const claude=await normalTurn('claude',long);
  for(const r of RULES){
    assert.equal(occurrences(claude.hint,r),1);
    assert.equal(occurrences(claude.prompt,r),0);
  }
  const codex=await normalTurn('codex',long);
  assert.equal(codex.hint,'');
  for(const r of RULES)assert.equal(occurrences(codex.prompt,r),1);

  const short=await normalTurn('codex','merhaba');
  assert.equal(occurrences(short.prompt,BACKGROUND_RULE),1);
  assert.equal(occurrences(short.prompt,CHECKLIST_RULE),0,'kısa mesajda yapılacaklar talimatı yok');
});

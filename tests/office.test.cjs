const test=require('node:test');
const assert=require('node:assert/strict');
const {Office,fresh,validatePlan}=require('../office.cjs');
const task=()=>({id:'card',title:'Test teslimi',description:'',files:[],status:'Yapılacak'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const {approvePlans}=require('./plan-helper.cjs');

test('Yazma etkinliği canlı diff tetikler, okuma tetiklemez',()=>{
  const office=new Office(fresh(process.cwd()),()=>{});
  let writes=0;office.onWrite=()=>writes++;
  const agent=office.s.agents[0].id;
  office.activity(agent,'card','Read src/a.js');
  assert.equal(writes,0);
  office.activity(agent,'card','Edit src/a.js');
  assert.equal(writes,1);
  clearTimeout(office.liveTimer);
});
test('Bağımsız işler paralel yürür, QA geri gönderir ve lider gerçek çıktılarla kapatır',async()=>{
  const s=fresh(process.cwd()),[lead,dev,qa,analyst]=s.agents,team=s.teams[0],t=task();
  const jobs=[{id:'a',agent:dev.id,task:'work A',after:[]},{id:'b',agent:analyst.id,task:'work B',after:[]},{id:'q',agent:qa.id,task:'test',after:['a','b']}];
  let parallel=0,peak=0,qaCalls=0;const turns=[];
  const office=new Office(s,()=>{},async(a,p)=>{
    turns.push([a.id,p]);let text='';
    if(p.includes('Create a small executable plan'))text=JSON.stringify({plan:'Onaylı plan',jobs});
    else if(a.id===qa.id){assert.match(p,/SONUC A/);assert.match(p,/SONUC B/);text=JSON.stringify({passed:++qaCalls>1,report:'yeniden kontrol'})}
    else if(a.id===lead.id){assert.match(p,/yeniden kontrol/);text=JSON.stringify({approved:true,report:'Teslim edildi',decisions:['Karar']})}
    else{parallel++;peak=Math.max(peak,parallel);await delay(15);parallel--;text=a.id===dev.id?'SONUC A':'SONUC B'}
    return {text,usage:{input_tokens:2,output_tokens:1}};
  });
  approvePlans(office);
  await office.start(t,team.id);assert.equal(peak,2);assert.equal(qaCalls,2);assert.equal(t.status,'Bitti');assert.equal(s.reports[0].text,'Teslim edildi');assert.ok(turns.some(([,p])=>p.includes('QA feedback:')));assert.equal(office.runs.size,0);
});
test('Takım dışı katılımcı ve döngü reddedilir',()=>{
  assert.throws(()=>validatePlan([{id:'a',agent:'x',task:'t',after:[]}],new Set(['y'])));
  assert.throws(()=>validatePlan([{id:'a',agent:'x',task:'t',after:['a']}],new Set(['x'])));
});
test('Ajan sorusunu yanıtlayınca çalışma devam eder ve aynı ajan çift atanamaz',async()=>{
  const s=fresh(process.cwd()),t=task(),a=s.agents[0];let count=0;
  const office=new Office(s,()=>{},async(agent,p)=>{if(count++)assert.match(p,/mavi/);return {text:count===1?'{"question":"Hangi renk?"}':'Tamam'}});
  const pending=office.start(t,a.id);await delay(1);assert.throws(()=>office.start({...task(),id:'other'},a.id));office.answer(s.decisions[0].id,'mavi');await pending;assert.equal(t.status,'Bitti');assert.equal(s.decisions[0].status,'Yanıtlandı');
});
test('Başarısız motor rapor oluşturmaz ve durdurulan soru kapanır',async()=>{
  const s=fresh(process.cwd()),t=task(),a=s.agents[0];
  const office=new Office(s,()=>{},async()=>{throw Error('Oturum gerekli')});await office.start(t,a.id);assert.equal(t.status,'Beklemede');assert.match(t.error,/Oturum/);assert.equal(s.reports.length,0);
  office.runner=async()=>({text:'{"question":"Onay?"}'});const pending=office.start(t,a.id);await delay(1);office.runs.get(t.id).ctl.abort();await pending;assert.equal(s.decisions[0].status,'İptal edildi');assert.equal(office.busy.size,0);
});

test('Otomatik devir kapalıyken yalnız lider çalışır ve görev izni uygulanır',async()=>{
  const s=fresh(process.cwd()),team=s.teams[0],turns=[];
  const office=new Office(s,()=>{},async agent=>{turns.push([agent.id,agent.access]);return {text:'Tamamlandı'}});
  const first={...task(),id:'without-handoff',autoHandoff:false,approval:'write'};
  await office.start(first,team.id);
  assert.equal(first.status,'Bitti');
  assert.deepEqual(turns,[[team.lead,'write']]);
  const plan={...task(),id:'without-handoff-plan',autoHandoff:false,approval:'full',plan:true};
  await office.start(plan,team.id);
  assert.deepEqual(turns.at(-1),[team.lead,'read']);
});

test('Lider teslim dersleri rapora Ders satırı olarak eklenir, plan turu hafıza notlarına uyar',async()=>{
  const s=fresh(process.cwd()),[lead,dev]=s.agents,team=s.teams[0],t={...task(),id:'ders-'+Math.random()};let planPrompt='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(p.includes('Create a small executable plan')){planPrompt=p;return {text:JSON.stringify({plan:'P',jobs:[{id:'a',agent:dev.id,task:'iş',after:[]}]})}}
    if(a.id===lead.id){assert.match(p,/"lessons"/);return {text:JSON.stringify({approved:true,report:'Rapor',lessons:['Önce testi yaz','']})}}
    return {text:'yapıldı'};
  });
  approvePlans(office);await office.start(t,team.id);
  assert.match(s.reports.findLast(r=>r.task===t.id).text,/Rapor\n\nDers: Önce testi yaz$/);
  assert.ok(planPrompt.length>0);
});

const autoApproveRun=async leadReply=>{
  const s=fresh(process.cwd()),[lead,dev]=s.agents,team=s.teams[0],t={...task(),id:'auto-'+Math.random(),autoApprove:true};let asked=0,devPrompt='';
  const office=new Office(s,()=>{},async(a,p)=>{
    if(p.includes('A team member asks a question')){assert.equal(a.id,lead.id);assert.equal(a.write,false);return {text:leadReply}}
    if(p.includes('Create a small executable plan'))return {text:JSON.stringify({plan:'P',jobs:[{id:'a',agent:dev.id,task:'iş',after:[]}]})};
    if(a.id===lead.id)return {text:JSON.stringify({approved:true,report:'Rapor'})};
    if(!asked++)return {text:'{"question":"Hangi port?"}'};
    devPrompt=p;return {text:'yapıldı'};
  });
  approvePlans(office);const run=office.start(t,team.id);return {s,t,office,run,devPrompt:()=>devPrompt};
};
test('Oto onay: kritik olmayan soruyu lider yanıtlar',async()=>{
  const r=await autoApproveRun(JSON.stringify({answer:'3000 kullan',critical:false}));await r.run;
  assert.equal(r.t.status,'Bitti');assert.match(r.devPrompt(),/Lider yanıtı: 3000 kullan/);
  const d=r.s.decisions.find(d=>d.title==='Hangi port?');assert.equal(d.by,'lead');assert.equal(d.status,'Yanıtlandı');
});
for(const [name,reply] of [['kritik soru',JSON.stringify({answer:'sil',critical:true})],['bozuk JSON','tamam galiba']])
  test('Oto onay: '+name+' kullanıcıya düşer',async()=>{
    const r=await autoApproveRun(reply);let d;
    for(let i=0;i<200&&!d;i++){d=r.s.decisions.find(d=>d.title==='Hangi port?'&&d.status==='Yanıt bekleniyor');if(!d)await delay(2)}
    assert.ok(d);assert.equal(d.by,undefined);r.office.answer(d.id,'8080');await r.run;
    assert.equal(r.t.status,'Bitti');assert.match(r.devPrompt(),/Kullanıcı yanıtı: 8080/);
  });
test('Oto onay kapalıyken soru lidere gitmez',async()=>{
  const s=fresh(process.cwd()),team=s.teams[0];let leadAsked=false;
  const office=new Office(s,()=>{},async(a,p)=>{if(p.includes('A team member asks'))leadAsked=true;return {text:'{"question":"X?"}'}});
  const t={...task(),id:'no-auto',autoHandoff:false};const run=office.start(t,team.id);await delay(5);
  assert.equal(leadAsked,false);assert.equal(s.decisions.at(-1).status,'Yanıt bekleniyor');office.runs.get(t.id).ctl.abort();await run;
});

const pendingPlan=async s=>{
  for(let i=0;i<200;i++){const d=s.decisions.findLast(d=>d.kind==='plan'&&d.status==='Onay bekliyor');if(d)return d;await delay(2)}
  throw Error('Onay bekleyen plan oluşmadı');
};
const planOffice=(s,prompts,turns=[])=>{
  const [lead,dev]=s.agents;
  return new Office(s,()=>{},async(a,p)=>{
    if(p.includes('Create a small executable plan')){prompts.push(p);return {text:JSON.stringify({plan:'Plan '+prompts.length,jobs:[{id:'a',agent:dev.id,task:'iş '+prompts.length,after:[]}]})}}
    if(a.id===lead.id)return {text:JSON.stringify({approved:true,report:'Teslim raporu'})};
    turns.push([a.id,p]);return {text:'yapıldı'};
  });
};

test('Plan onaylanmadan hiçbir iş başlamaz, onaylanınca plan aynen yürür',async()=>{
  const s=fresh(process.cwd()),t={...task(),id:'gate-approve'},prompts=[],turns=[];
  const office=planOffice(s,prompts,turns);
  const pending=office.start(t,s.teams[0].id);
  const d=await pendingPlan(s);
  assert.equal(d.title,'Plan 1');assert.equal(d.jobs[0].task,'iş 1');assert.equal(turns.length,0);assert.ok(s.feed.some(e=>e.type==='plan'));
  office.planReview(d.id,'approve');
  await pending;assert.equal(t.status,'Bitti');assert.equal(d.status,'Onaylandı');assert.match(turns[0][1],/iş 1/);
  assert.throws(()=>office.planReview(d.id,'approve'),/bulunamadı/);
});

test('Reddedilen plan notla lidere döner, düzenleme doğrulanır',async()=>{
  const s=fresh(process.cwd()),analyst=s.agents[3],t={...task(),id:'gate-edit'},prompts=[],turns=[];
  const office=planOffice(s,prompts,turns);
  const pending=office.start(t,s.teams[0].id);
  let d=await pendingPlan(s);
  assert.throws(()=>office.planReview(d.id,'sil'),/Geçersiz/);
  office.planReview(d.id,'reject',undefined,'Analist de katılsın');assert.equal(d.status,'Reddedildi');assert.equal(d.note,'Analist de katılsın');
  d=await pendingPlan(s);
  assert.match(prompts[1],/Analist de katılsın/);assert.match(prompts[1],/iş 1/);assert.equal(d.title,'Plan 2');
  assert.throws(()=>office.planReview(d.id,'edit',[{id:'x',agent:'yabanci',task:'t',after:[]}]),/takım dışı/);
  assert.throws(()=>office.planReview(d.id,'edit',[{id:'x',agent:analyst.id,task:'t',after:['x']}]),/döngü/);
  assert.equal(d.status,'Onay bekliyor');
  office.planReview(d.id,'edit',[{id:'x',agent:analyst.id,task:'analiz et',after:[]}]);
  await pending;assert.equal(t.status,'Bitti');assert.equal(d.status,'Düzenlendi');assert.match(d.detail,/analiz et/);
  assert.deepEqual(turns.map(([a])=>a),[analyst.id]);assert.match(turns[0][1],/analiz et/);
});

test('Plan onayı beklerken durdurulan görev iptal edilir',async()=>{
  const s=fresh(process.cwd()),t={...task(),id:'gate-stop'},prompts=[];
  const office=planOffice(s,prompts);
  const pending=office.start(t,s.teams[0].id);
  const d=await pendingPlan(s);
  office.runs.get(t.id).ctl.abort();
  await pending;assert.equal(d.status,'İptal edildi');assert.equal(t.status,'Beklemede');assert.equal(office.reviews.size,0);assert.equal(office.runs.size,0);
});

test('Plan en fazla 3 revizyondan sonra reddedilirse görev durur',async()=>{
  const s=fresh(process.cwd()),t={...task(),id:'gate-limit'},prompts=[];
  const office=planOffice(s,prompts);
  const pending=office.start(t,s.teams[0].id);
  for(let i=0;i<4;i++)office.planReview((await pendingPlan(s)).id,'reject',undefined,'olmadı');
  await pending;assert.equal(prompts.length,4);assert.equal(t.status,'Beklemede');assert.match(t.error,/3 revizyonda/);
});

test('Oturum defteri bütçeyi aşınca eski bitmiş görevleri özetler ve kırpar',()=>{
  const {ledger}=require('../office.cjs');
  const s={tasks:[],reports:[],decisions:[]};
  for(let i=0;i<30;i++){s.tasks.push({id:'t'+i,target:'T',session:'',title:'Görev '+i,status:'Bitti',created:i});s.reports.push({task:'t'+i,text:'x'.repeat(500)+'\nKarar: k'+i})}
  const out=ledger(s,'T',{id:'now',session:''},3000);
  assert.ok(out.length<=3100);assert.match(out,/Oturum defteri/);assert.match(out,/Görev 29/);assert.match(out,/Karar: k29/);
  assert.equal(ledger(s,'X',{id:'now',session:''}),'');
});

test('Canlı aktivite ajan durumunu tutar, state push 250 ms ile sınırlanır ve tur bitince temizlenir',async()=>{
  const s=fresh(process.cwd()),a=s.agents[0];let calls=0,seen;
  const office=new Office(s,()=>calls++,async(agent,p,proj,signal,act)=>{
    const before=calls;
    act('Read · a.js');act('Edit · a.js');act('Bash · npm test');
    seen={...office.s.live[agent.id]};assert.equal(calls,before,'araç olayları anında push etmemeli');
    await delay(300);assert(calls>before,'250 ms sonra tek push');
    return {text:'Tamam'};
  });
  const t={...task(),id:'t',title:'Canlı',description:'',status:'Yapılıyor'};s.tasks.push(t);
  await office.turn(a,t,'girdi','Görev yürütüyor',new AbortController().signal,a.id);
  assert.equal(seen.kind,'test');assert.equal(seen.text,'Bash · npm test');assert.equal(seen.task,'t');
  assert.deepEqual(office.s.feed.filter(e=>e.type==='tool').map(e=>e.kind),['okuyor','yazıyor','test']);
  assert.equal(office.s.live[a.id],undefined);
});

test('Bağlam taşarsa yerel oturum düşürülür ve tur bir kez yeniden denenir',async()=>{
  const s=fresh(process.cwd());const a=s.agents[1];let calls=0;const seen=[],prompts=[];
  const o=new Office(s,()=>{},async(agent,prompt)=>{calls++;seen.push(agent.resumeId);prompts.push(prompt);if(calls===1)return {text:'İlk',sessionId:'old'};if(calls===2)throw Error('prompt is too long');return {text:'Tamam',sessionId:'new'}});
  const t={id:'t1',title:'İş',description:'d',files:[],target:a.id,status:'Çalışıyor'};s.tasks.push(t);
  const signal=new AbortController().signal;
  assert.equal(await o.turn(a,t,'ilk girdi','Görevi yürütüyor',signal,a.id),'İlk');
  const out=await o.turn(a,t,'yeni girdi','Görevi yürütüyor',signal,a.id);
  assert.equal(out,'Tamam');assert.equal(calls,3);assert.deepEqual(seen,[undefined,'old',undefined]);
  assert.match(prompts[2],/yeni girdi/);assert.equal(Object.values(s.nativeSessions).includes('new'),true);
  await assert.rejects(()=>new Office(fresh(process.cwd()),()=>{},async()=>{throw Error('prompt is too long')}).turn(a,t,'x','Görevi yürütüyor',signal,a.id));
});

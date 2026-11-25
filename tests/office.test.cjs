const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {Office,fresh,validatePlan,parseHandoff}=require('../office.cjs');
const task=()=>({id:'card',title:'Test teslimi',description:'',files:[],status:'Yapılacak'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const {approvePlans}=require('./plan-helper.cjs');

test('Yazma etkinliği canlı diff tetikler, okuma tetiklemez',()=>{
  const office=new Office(fresh(TMP_PROJECT),()=>{});
  let writes=0;office.onWrite=()=>writes++;
  const agent=office.s.agents[0].id;
  office.activity(agent,'card','Read src/a.js');
  assert.equal(writes,0);
  office.activity(agent,'card','Edit src/a.js');
  assert.equal(writes,1);
  clearTimeout(office.liveTimer);
});
test('Bağımsız işler paralel yürür, QA geri gönderir ve lider gerçek çıktılarla kapatır',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,qa,analyst]=s.agents,team=s.teams[0],t=task();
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
  const s=fresh(TMP_PROJECT),t=task(),a=s.agents[0];let count=0;
  const office=new Office(s,()=>{},async(agent,p)=>{if(count++)assert.match(p,/mavi/);return {text:count===1?'{"question":"Hangi renk?"}':'Tamam'}});
  const pending=office.start(t,a.id);await delay(1);assert.throws(()=>office.start({...task(),id:'other'},a.id));office.answer(s.decisions[0].id,'mavi');await pending;assert.equal(t.status,'Bitti');assert.equal(s.decisions[0].status,'Yanıtlandı');
});
test('Başarısız motor rapor oluşturmaz ve durdurulan soru kapanır',async()=>{
  const s=fresh(TMP_PROJECT),t=task(),a=s.agents[0];
  const office=new Office(s,()=>{},async()=>{throw Error('Oturum gerekli')});await office.start(t,a.id);assert.equal(t.status,'Beklemede');assert.match(t.error,/Oturum/);assert.equal(s.reports.length,0);
  office.runner=async()=>({text:'{"question":"Onay?"}'});const pending=office.start(t,a.id);await delay(1);office.runs.get(t.id).ctl.abort();await pending;assert.equal(s.decisions[0].status,'İptal edildi');assert.equal(office.busy.size,0);
});

test('@Üye etiketi yalnız o üyeyi bağımsız çalıştırır, lider planlamaz',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0],member=team.members.find(m=>m!==team.lead),turns=[];
  const office=new Office(s,()=>{},async(a,p)=>{turns.push([a.id,p]);return {text:'Üye yanıtı'}});
  const t={...task(),id:'mention',mention:member};
  await office.start(t,team.id);
  assert.equal(t.status,'Bitti');
  assert.deepEqual(turns.map(x=>x[0]),[member]);
  assert.match(turns[0][1],/addressed you .*directly/);
  assert.match(turns[0][1],/SINGLE-AGENT INDEPENDENT MODE/);
  assert.equal(s.reports.at(-1).text,'Üye yanıtı');
});
test('Etiketlenen üye varsayılan olarak devretmez; soloConsult açıkken izinli kişiye devreder',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0],[a,b]=team.members.filter(m=>m!==team.lead).map(id=>s.agents.find(x=>x.id===id)),turns=[];
  const office=new Office(s,()=>{},async(agent,p)=>{turns.push([agent.id,p]);return {text:agent.id===a.id?'Bitti.\nDevir: @'+b.name+' - testleri koş':'Testler geçti'}});
  const soloDefault={...task(),id:'mention-solo-default',mention:a.id};
  await office.start(soloDefault,team.id);
  assert.deepEqual(turns.map(x=>x[0]),[a.id]);
  turns.length=0;
  const t={...task(),id:'mention-handoff',mention:a.id,soloConsult:true};
  await office.start(t,team.id);
  assert.deepEqual(turns.map(x=>x[0]),[a.id,b.id]);
  assert.match(turns[1][1],/testleri koş/);
  assert.equal(s.reports.at(-1).text,'Testler geçti');
  assert.ok(s.feed.some(e=>e.type==='handoff'&&e.agent===a.id));
  a.handoffs=[];turns.length=0;
  const blocked={...task(),id:'mention-blocked',mention:a.id,soloConsult:true};
  await office.start(blocked,team.id);
  assert.deepEqual(turns.map(x=>x[0]),[a.id]);
  assert.equal(blocked.status,'Bitti');
});
test('Devir döngüsü sınırla kesilir, takım dışı etiket reddedilir',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0],[a,b]=team.members.filter(m=>m!==team.lead).map(id=>s.agents.find(x=>x.id===id));let n=0;
  const office=new Office(s,()=>{},async agent=>{n++;return {text:'Devir: @'+(agent.id===a.id?b.name:a.name)}});
  await office.start({...task(),id:'loop',mention:a.id,soloConsult:true},team.id);
  assert.equal(n,4);
  assert.throws(()=>office.start({...task(),id:'outsider',mention:'yok'},team.id),/takımda değil/);
});
test('parseHandoff ad, kimlik ve notu çözer; bilinmeyen adı yok sayar',()=>{
  const members=[{id:'x1',name:'Ali Veli'},{id:'x2',name:'İnce'}];
  assert.deepEqual(parseHandoff('iş\nDevir: @Ali Veli - kontrol et',members),{agent:members[0],note:'kontrol et'});
  assert.equal(parseHandoff('Devir: @ince',members).agent.id,'x2');
  assert.equal(parseHandoff('Devir: x1',members).agent.id,'x1');
  assert.equal(parseHandoff('Devir: @Kimse',members),null);
  assert.equal(parseHandoff('devir yok',members),null);
});
test('Otomatik devir kapalıyken yalnız lider çalışır ve görev izni uygulanır',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0],turns=[];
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
  const s=fresh(TMP_PROJECT),[lead,dev]=s.agents,team=s.teams[0],t={...task(),id:'ders-'+Math.random()};let planPrompt='';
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
  const s=fresh(TMP_PROJECT),[lead,dev]=s.agents,team=s.teams[0],t={...task(),id:'auto-'+Math.random(),autoApprove:true};let asked=0,devPrompt='';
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
const delegateRun=async(forcedReply,questionMinutes=0)=>{
  const s=fresh(TMP_PROJECT),[lead,dev]=s.agents,team=s.teams[0],t={...task(),id:'deleg-'+Math.random()};let asked=0,devPrompt='';
  team.limits={...(team.limits||{}),questionMinutes};
  const office=new Office(s,()=>{},async(a,p)=>{
    if(p.includes('user explicitly delegated')){assert.equal(a.id,lead.id);return {text:forcedReply}}
    if(p.includes('Create a small executable plan'))return {text:JSON.stringify({plan:'P',jobs:[{id:'a',agent:dev.id,task:'iş',after:[]}]})};
    if(a.id===lead.id)return {text:JSON.stringify({approved:true,report:'Rapor'})};
    if(!asked++)return {text:'{"question":"Hangi veritabanı?\\n1) Postgres\\n2) SQLite"}'};
    devPrompt=p;return {text:'yapıldı'};
  });
  approvePlans(office);const run=office.start(t,team.id);let d;
  for(let i=0;i<200&&!d;i++){d=s.decisions.find(x=>x.status==='Yanıt bekleniyor'&&/veritabanı/.test(x.title));if(!d)await delay(2)}
  return {s,t,office,run,d,devPrompt:()=>devPrompt};
};
test('Soru: seçenekler ve bağlam çıkarılır, kullanıcı lidere devredebilir',async()=>{
  const r=await delegateRun(JSON.stringify({answer:'SQLite kullan',critical:true}));
  assert.deepEqual(r.d.options,['Postgres','SQLite']);assert.equal(r.d.canDelegate,true);assert.match(r.d.context,/İş a/);
  await r.office.delegateQuestion(r.d.id);await r.run;
  assert.equal(r.d.status,'Yanıtlandı');assert.equal(r.d.by,'lead');assert.equal(r.t.status,'Bitti');assert.match(r.devPrompt(),/SQLite kullan/);
});
test('Soru: lider karar veremezse soru kullanıcıda kalır',async()=>{
  const r=await delegateRun('anlamadım');
  await assert.rejects(r.office.delegateQuestion(r.d.id),/yanıtı sen ver/);
  assert.equal(r.d.status,'Yanıt bekleniyor');r.office.answer(r.d.id,'Postgres');await r.run;
  assert.equal(r.t.status,'Bitti');assert.match(r.devPrompt(),/Postgres/);
});
test('Soru: süre dolunca yanıtsız soru otomatik lidere gider',async()=>{
  const r=await delegateRun(JSON.stringify({answer:'SQLite kullan',critical:true}),0.001);
  assert.ok(r.d.autoDelegateAt>r.d.time);
  await r.run;
  assert.equal(r.d.status,'Yanıtlandı');assert.equal(r.d.by,'lead');assert.equal(r.t.status,'Bitti');assert.match(r.devPrompt(),/SQLite kullan/);
  assert.ok(r.s.feed.some(e=>/Süre doldu/.test(e.text||e.title||'')));
});
test('Soru: süre kapalıyken (0) otomatik devir olmaz',async()=>{
  const r=await delegateRun('x',0);
  assert.equal(r.d.autoDelegateAt,undefined);await delay(30);assert.equal(r.d.status,'Yanıt bekleniyor');
  r.office.answer(r.d.id,'Postgres');await r.run;assert.equal(r.t.status,'Bitti');
});
test('Oto onay kapalıyken soru lidere gitmez',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0];let leadAsked=false;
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

test('Plan modu kapalıyken lider planı onay beklemeden dağıtır',async()=>{
  const s=fresh(TMP_PROJECT),t={...task(),id:'gate-off'},prompts=[],turns=[];
  await planOffice(s,prompts,turns).start(t,s.teams[0].id);
  assert.equal(t.status,'Bitti');assert.equal(s.decisions.filter(d=>d.kind==='plan').length,0);
  assert.equal(turns.length,1);assert.doesNotMatch(prompts[0],/PLAN MODE/);
});

test('Plan modu açıkken lider salt okunur ayrıntılı plan yapar, onaydan sonra üye yazma izniyle uygular',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev]=s.agents,t={...task(),id:'gate-write',plan:true,approval:'write'},access=[];
  const office=new Office(s,()=>{},async(a,p)=>{
    access.push([a.id,a.access,a.write,/PLAN MODE/.test(p)]);
    if(p.includes('Create a small executable plan'))return {text:JSON.stringify({plan:'P',jobs:[{id:'a',agent:dev.id,task:'uygula',after:[]}]})};
    if(a.id===lead.id)return {text:JSON.stringify({approved:true,report:'ok'})};
    return {text:'yapıldı'};
  });
  const pending=office.start(t,s.teams[0].id);
  const d=await pendingPlan(s);
  assert.deepEqual(access,[[lead.id,'read',false,true]]);
  office.planReview(d.id,'approve');await pending;
  assert.equal(t.status,'Bitti');
  assert.deepEqual(access.find(x=>x[0]===dev.id),[dev.id,'write',true,false]);
  assert.deepEqual(access.at(-1),[lead.id,'write',true,false]);
});

test('Plan onaylanmadan hiçbir iş başlamaz, onaylanınca plan aynen yürür',async()=>{
  const s=fresh(TMP_PROJECT),t={...task(),id:'gate-approve',plan:true},prompts=[],turns=[];
  const office=planOffice(s,prompts,turns);
  const pending=office.start(t,s.teams[0].id);
  const d=await pendingPlan(s);
  assert.equal(d.title,'Plan 1');assert.equal(d.jobs[0].task,'iş 1');assert.equal(turns.length,0);assert.ok(s.feed.some(e=>e.type==='plan'));
  office.planReview(d.id,'approve');
  await pending;assert.equal(t.status,'Bitti');assert.equal(d.status,'Onaylandı');assert.match(turns[0][1],/iş 1/);
  assert.throws(()=>office.planReview(d.id,'approve'),/bulunamadı/);
});

test('Reddedilen plan notla lidere döner, düzenleme doğrulanır',async()=>{
  const s=fresh(TMP_PROJECT),analyst=s.agents[3],t={...task(),id:'gate-edit',plan:true},prompts=[],turns=[];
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
  const s=fresh(TMP_PROJECT),t={...task(),id:'gate-stop',plan:true},prompts=[];
  const office=planOffice(s,prompts);
  const pending=office.start(t,s.teams[0].id);
  const d=await pendingPlan(s);
  office.runs.get(t.id).ctl.abort();
  await pending;assert.equal(d.status,'İptal edildi');assert.equal(t.status,'Beklemede');assert.equal(office.reviews.size,0);assert.equal(office.runs.size,0);
});

test('Plan en fazla 3 revizyondan sonra reddedilirse görev durur',async()=>{
  const s=fresh(TMP_PROJECT),t={...task(),id:'gate-limit',plan:true},prompts=[];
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
  const s=fresh(TMP_PROJECT),a=s.agents[0];let calls=0,seen;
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

test('Bireysel tur takım rolü olmadan düz CLI ajanı gibi istem alır; ekip turu rolü korur',async()=>{
  const s=fresh(TMP_PROJECT);const lead=s.agents.find(a=>a.role==='lead');const prompts=[];
  const o=new Office(s,()=>{},async(agent,prompt)=>{prompts.push(prompt);return {text:'Selam'}});
  const signal=new AbortController().signal;
  const solo={id:'s1',title:'selam',description:'selam',files:[],target:lead.id,status:'Çalışıyor'};s.tasks.push(solo);
  await o.turn(lead,solo,'selam','Görevi yürütüyor',signal,lead.id);
  assert.match(prompts[0],/one-on-one with the user/);
  assert.doesNotMatch(prompts[0],/Role: |Team routing|ekip üyelerine/);
  const team=s.teams[0];const tt={id:'s2',title:'iş',description:'iş',files:[],target:team.id,status:'Çalışıyor'};s.tasks.push(tt);
  await o.turn(lead,tt,'iş','Görevi yürütüyor',signal,team.id);
  assert.match(prompts[1],/Role: Takım lideri/);assert.match(prompts[1],/Team routing/);
});

test('Bağlam taşarsa yerel oturum düşürülür ve tur bir kez yeniden denenir',async()=>{
  const s=fresh(TMP_PROJECT);const a=s.agents[1];let calls=0;const seen=[],prompts=[];
  const o=new Office(s,()=>{},async(agent,prompt)=>{calls++;seen.push(agent.resumeId);prompts.push(prompt);if(calls===1)return {text:'İlk',sessionId:'old'};if(calls===2)throw Error('prompt is too long');return {text:'Tamam',sessionId:'new'}});
  const t={id:'t1',title:'İş',description:'d',files:[],target:a.id,status:'Çalışıyor'};s.tasks.push(t);
  const signal=new AbortController().signal;
  assert.equal(await o.turn(a,t,'ilk girdi','Görevi yürütüyor',signal,a.id),'İlk');
  const out=await o.turn(a,t,'yeni girdi','Görevi yürütüyor',signal,a.id);
  assert.equal(out,'Tamam');assert.equal(calls,3);assert.deepEqual(seen,[undefined,'old',undefined]);
  assert.match(prompts[2],/yeni girdi/);assert.equal(Object.values(s.nativeSessions).includes('new'),true);
  await assert.rejects(()=>new Office(fresh(TMP_PROJECT),()=>{},async()=>{throw Error('prompt is too long')}).turn(a,t,'x','Görevi yürütüyor',signal,a.id));
});
test('Bireysel sohbette yanıtlayıcı ajan değişir, oturum ve geçmiş sahibinde kalır',async()=>{
  const s=fresh(TMP_PROJECT),[owner,guest]=s.agents;
  const calls=[];const office=new Office(s,()=>{},async(a,p)=>{calls.push([a.id,p]);return {text:a.id===owner.id?'ILK YANIT':'KONUK YANIT'}});
  await office.start({...task(),id:'t1',title:'ilk soru',session:'S1'},owner.id);
  await office.start({...task(),id:'t2',title:'ikinci soru',session:'S1',responder:guest.id},owner.id);
  assert.equal(calls[1][0],guest.id);assert.match(calls[1][1],/ILK YANIT/);
  const msgs=s.messages.filter(m=>m.target===owner.id);assert.ok(msgs.some(m=>m.who===guest.id&&m.text.includes('KONUK YANIT')));
  assert.ok(s.tasks.every(t=>t.target===owner.id));
  guest.enabled=false;assert.throws(()=>office.start({...task(),id:'t3',title:'x',session:'S1',responder:guest.id},owner.id),/kapalı/);
});
test('Etkin yetki tek kaynaktan: bağımsız ajan tam yetki, takım üyesi kendi ayarıyla çalışır',async()=>{
  const {runAccess}=require('../profiles.cjs');
  const s=fresh(TMP_PROJECT),team=s.teams[0],[,,member,solo]=s.agents,turns=[];
  team.members=team.members.filter(x=>x!==solo.id);
  solo.access='read';solo.write=false;member.access='read';member.write=false;
  assert.equal(runAccess(s,solo),'full');
  assert.equal(runAccess(s,member),'read');
  assert.equal(solo.access,'read','kayıtlı takım ayarı ezilmez (global ajan başka projede takımda olabilir)');
  const office=new Office(s,()=>{},async agent=>{turns.push([agent.id,agent.access,agent.write]);return {text:'Tamamlandı'}});
  await office.start({...task(),id:'solo-access'},solo.id);
  await office.start({...task(),id:'member-access'},member.id);
  assert.deepEqual(turns,[[solo.id,'full',true],[member.id,'read',false]]);
});

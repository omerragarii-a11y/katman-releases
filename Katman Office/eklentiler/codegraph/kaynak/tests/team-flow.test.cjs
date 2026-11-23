const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Office,fresh}=require('../office.cjs');
const {approvePlans}=require('./plan-helper.cjs');

const setup=prefix=>{
  const s=fresh(fs.mkdtempSync(path.join(os.tmpdir(),prefix)));
  const team=s.teams[0],dev=s.agents.find(a=>a.id!==team.lead&&team.members.includes(a.id));
  return {s,team,dev};
};

test('Lider basit sohbeti planlamadan doğrudan yanıtlar, üye çağrılmaz', async()=>{
  const {s,team}=setup('katman-direct-');const calls=[];
  const office=approvePlans(new Office(s,()=>{},async(agent,prompt)=>{calls.push({agent:agent.id,schema:agent.schema});return {text:JSON.stringify({plan:'Selam',reply:'Aleyküm selam, buradayız.',jobs:[],question:''})}}));
  const task={id:'d1',title:'sa',description:'sa naber',files:[],session:'S'};
  await office.start(task,team.id);
  assert.equal(calls.length,1);
  assert.equal(calls[0].agent,team.lead);
  assert.deepEqual(calls[0].schema.required,['plan','reply','jobs','question']);
  assert.ok(s.messages.some(m=>/Aleyküm selam/.test(m.text)));
  assert.equal(s.decisions.some(d=>d.kind==='plan'),false);
});

test('Lider onaylamazsa revize listesi işi geri bildirimle yeniden çalıştırır', async()=>{
  const {s,team,dev}=setup('katman-revise-');const devPrompts=[];let reviews=0;
  const office=approvePlans(new Office(s,()=>{},async(agent,prompt)=>{
    if(agent.id===dev.id){devPrompts.push(prompt);return {text:'Uygulandı #'+devPrompts.length}}
    if(/Review these handoffs/.test(prompt)){
      reviews++;
      assert.deepEqual(agent.schema.properties.revise.items.required,['job','feedback']);
      return {text:JSON.stringify(reviews===1?{approved:false,report:'Test eksik',decisions:[],lessons:[],revise:[{job:'impl',feedback:'Test ekle'},{job:'yok',feedback:'x'}],question:''}:{approved:true,report:'Tamam',decisions:[],lessons:[],revise:[],question:''})};
    }
    return {text:JSON.stringify({plan:'Plan',reply:'',jobs:[{id:'impl',agent:dev.id,task:'Uygula',after:[]}],question:''})};
  }));
  const task={id:'r1',title:'Görev',description:'Görev',files:[],session:'S'};
  await office.start(task,team.id);
  assert.equal(reviews,2);
  assert.equal(devPrompts.length,2);
  assert.match(devPrompts[1],/Leader review feedback: Test ekle/);
  assert.match(devPrompts[1],/Uygulandı #1/);
  assert.ok(s.feed.some(e=>e.title==='Lider revize istedi'));
});

test('Revize hakkı bitince onaysız teslim hata verir', async()=>{
  const {s,team,dev}=setup('katman-revise-limit-');team.limits={...(team.limits||{}),reviews:1};let devTurns=0;
  const office=approvePlans(new Office(s,()=>{},async(agent,prompt)=>{
    if(agent.id===dev.id){devTurns++;return {text:'Uygulandı'}}
    if(/Review these handoffs/.test(prompt))return {text:JSON.stringify({approved:false,report:'Hâlâ eksik',decisions:[],lessons:[],revise:[{job:'impl',feedback:'Düzelt'}],question:''})};
    return {text:JSON.stringify({plan:'Plan',reply:'',jobs:[{id:'impl',agent:dev.id,task:'Uygula',after:[]}],question:''})};
  }));
  const task={id:'r2',title:'Görev',description:'Görev',files:[],session:'S'};
  await office.start(task,team.id);
  assert.equal(devTurns,2);
  assert.match(String(task.error||''),/Hâlâ eksik/);
});

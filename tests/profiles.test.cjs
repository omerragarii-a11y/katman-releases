const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {Office,fresh,validatePlan}=require('../office.cjs');
const {agentProfile,hydrate,roleTemplates,agentTemplates}=require('../profiles.cjs');
const {invocation}=require('../engine.cjs');
const {approvePlans}=require('./plan-helper.cjs');
const task=()=>({id:'t',title:'Görev',description:'İncele',files:[]});

test('Eski ofis şablonları ve mevcut özel roller korunarak güncellenir',()=>{
  const agent={id:'a',name:'A',write:true},s={agents:[agent],teams:[{id:'t'}],roles:[{id:'dev',name:'Kendi geliştiricim',kind:'work',instructions:'mevcut'}]};
  hydrate(s);hydrate(s);assert.equal(s.roles.length,12);assert.equal(roleTemplates.length,12);assert.equal(agentTemplates.length,12);assert.equal(agent.access,'write');assert.equal(s.roles[0].name,'Kendi geliştiricim');assert.equal(agent.handoffs,null);
  const p=agentProfile(s,{id:'a',look:83,gender:'female',color:'#5948de',access:'full',description:'Seçilen profil',handoffs:[]},{id:'a'});
  assert.equal(p.look,83);assert.equal(p.gender,'female');assert.equal(p.color,'#5948de');assert.equal(p.access,'full');assert.deepEqual(p.handoffs,[]);
  assert.throws(()=>agentProfile(s,{handoffs:['foreign']},{id:'new'}),/alıcı/);assert.throws(()=>agentProfile(s,{access:'wrong'},{id:'new'}),/yetki/);
});

test('Her motor üç farklı gerçek çalışma modunu geçer',()=>{
  for(const [id,flag,values] of [
    ['codex','--sandbox',['read-only','workspace-write','danger-full-access']],
    ['claude','--permission-mode',['plan','acceptEdits','bypassPermissions']],
    ['gemini','--mode',['plan','accept-edits',undefined]],
    ['opencode','--agent',['plan','build','build']]
  ]){
    ['read','write','full'].forEach((access,i)=>{
      const {flags,extraEnv}=invocation({engine:id,access},'',process.cwd());
      if(values[i]===undefined)assert(!flags.includes(flag)&&flags.includes('--dangerously-skip-permissions'));
      else assert.equal(flags[flags.indexOf(flag)+1],values[i]);
      if(id==='opencode'){
        const p=JSON.parse(extraEnv.OPENCODE_CONFIG_CONTENT).permission;assert.equal(p.task,'deny');
        if(access==='read')assert.equal(p.edit,'deny');if(access==='write')assert.equal(p.external_directory,'deny');if(access==='full')assert.equal(p['*'],'allow');
      }
    });
  }
});

test('Atama, bağımlılık ve lidere teslim izinleri plan yürütülmeden denetlenir',()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,qa]=s.agents,map=new Map(s.agents.map(a=>[a.id,a]));
  const jobs=[{id:'work',task:'kod',agent:dev.id,after:[]},{id:'qa',task:'test',agent:qa.id,after:['work']}];
  lead.handoffs=[];assert.throws(()=>validatePlan(jobs,map,lead),/Ada → Mert/);
  lead.handoffs=[dev.id,qa.id];dev.handoffs=[lead.id];assert.throws(()=>validatePlan(jobs,map,lead),/Mert → Lina/);
  dev.handoffs.push(qa.id);qa.handoffs=[];assert.throws(()=>validatePlan(jobs,map,lead),/Lina → Ada/);
  qa.handoffs=[lead.id];assert.deepEqual(validatePlan(jobs,map,lead),jobs);
});

test('QA geri dönüş izni olmayan bir geliştiriciye çalıştırma gönderemez',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0],[lead,dev,qa]=s.agents,t=task();qa.handoffs=[lead.id];let developerTurns=0;
  const jobs=[{id:'w',task:'geliştir',agent:dev.id,after:[]},{id:'q',task:'kontrol',agent:qa.id,after:['w']}];
  const o=new Office(s,()=>{},async(a)=>({text:a.id===lead.id?JSON.stringify({jobs}):a.id===qa.id?'{"passed":false,"report":"hata"}':String(++developerTurns)}));
  approvePlans(o);await o.start(t,team.id);assert.equal(t.status,'Beklemede');assert.match(t.error,/Lina → Mert/);assert.equal(developerTurns,1);assert.equal(s.reports.length,0);
});

test('Takım rolü QA kapısını yönetir, lider ve süreli devir kenarları gözlemlenir',async()=>{
  const s=fresh(TMP_PROJECT),team=s.teams[0],[lead,dev]=s.agents,t=task();team.roleOverrides={[dev.id]:'qa'};team.description='Deneme takımı';
  let seenLeader=false,seenQa=false;const o=new Office(s,()=>{},async(a,p)=>{
    assert.match(p,/Deneme takımı/);
    const live=o.busy.get(a.id);
    if(a.id===lead.id){seenLeader=live.leader;return {text:p.includes('Create a small executable plan')?JSON.stringify({jobs:[{id:'verify',task:'incele',agent:dev.id,after:[]}]}):'{"approved":true,"report":"ok"}'}}
    seenQa=true;assert.equal(a.role,'qa');assert.equal(live.role,'Kalite uzmanı');assert.match(p,/QA|passed/);return {text:'{"passed":true,"report":"kontrol edildi"}'};
  });
  approvePlans(o);await o.start(t,team.id);assert.equal(t.status,'Bitti');assert(seenLeader&&seenQa);assert.equal(s.agents[1].role,'dev');
  const ends=s.feed.filter(e=>e.type==='turn-end');assert.deepEqual(ends.map(e=>e.job),['@plan','verify','@review']);
  assert(ends.every(e=>e.durationMs>=0&&e.outcome==='ok'));assert.deepEqual(ends[1].parents,[ends[0].span]);assert.deepEqual(ends[2].parents,[ends[1].span]);assert.deepEqual(ends[1].from,[lead.id]);
});

test('Plan görevi tam yetkili ajanı bu çalışmada salt okunur yapar',async()=>{
  const s=fresh(TMP_PROJECT),a=s.agents[0],t={...task(),plan:true,goal:'Çıkış ölçütü',folders:['src','docs']};a.access='full';a.description='Ürün uzmanı';
  const o=new Office(s,()=>{},async(actual,p)=>{assert.equal(actual.access,'read');assert.equal(actual.write,false);assert.match(p,/PLAN MODE/);assert.match(p,/Çıkış ölçütü/);assert.match(p,/src, docs/);assert.match(p,/Ürün uzmanı/);return {text:'Plan önerisi'}});
  await o.start(t,a.id);assert.equal(t.status,'Bitti');assert.equal(a.access,'full');
});

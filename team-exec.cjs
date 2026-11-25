'use strict';
// Takım işlerinin yürütülmesi: dalga planlama, çakışma, QA kapısı, proje testi ve iş yeniden denemeleri.
const {randomUUID:id}=require('node:crypto');
const {observedQuota}=require('./engine.cjs');
const {requireEdge}=require('./profiles.cjs');
const prompts=require('./team-prompts.cjs');
function unpack(text){
  let data;try{data=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{}
  return data && typeof data==='object' && !Array.isArray(data)?data:null;
}
const fileMentions=text=>new Set((String(text||'').match(/[\w./-]*[\w-]\.[a-z][a-z0-9]{0,5}\b/gi)||[]).map(p=>p.replace(/^\.\//,'').toLowerCase()).filter(p=>!/^(e\.g|i\.e|vs)\b/.test(p)));
// Split a wave of ready jobs: jobs whose mentioned files overlap an earlier job wait for the next wave.
function splitConflicts(ready,canWrite=()=>true){
  const run=[],wait=[],claimed=new Map();
  for(const j of ready){
    if(!canWrite(j)){run.push(j);continue}
    const files=[...fileMentions(j.task)],hit=files.find(f=>claimed.has(f));
    if(hit){wait.push({job:j,file:hit,with:claimed.get(hit)});continue}
    files.forEach(f=>claimed.set(f,j.id));run.push(j);
  }
  return {run,wait};
}
const QUOTA_SERIAL_PCT=90,DEFAULT_MAX_PARALLEL=3,CHECKPOINT_OUTPUT_CHARS=6000;
// Bir dalgada aynı anda kaç iş koşar: sıralı modda 1, kotası dolmak üzere olan motor varsa 1, yoksa takım sınırı.
function waveSize(limits={},agents=[],quotaOf=observedQuota){
  if(limits.parallel===false)return 1;
  const tight=agents.some(a=>Object.values(quotaOf(a.engine)||{}).some(w=>Number(w?.usedPercent)>=QUOTA_SERIAL_PCT));
  return tight?1:Math.max(1,Number(limits.maxParallel)||DEFAULT_MAX_PARALLEL);
}
const TEST_TIMEOUT_MS=10*60000,TEST_OUTPUT_CHARS=4000,CONFLICT_RETRIES=2;
// Motor kaynaklı geçici hatalar (askıda kalma, kota/aşırı yük, ağ, boş yanıt) bir kez daha denenir; süre sınırı ve adım sınırı denenmez.
const TRANSIENT_RETRIES=1,TRANSIENT=/Zaman aşımı:|Motor yanıt üretmedi|rate.?limit|\b429\b|\b5\d\d\b|overloaded|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|fetch failed/i;
const isTransient=e=>!e?.conflict&&TRANSIENT.test(String(e?.message||e||''));
// Proje testini Katman'ın kendisi çalıştırır; ajanın beyanına güvenmez. {passed,output,timedOut}
function runProjectTest(command,cwd,signal,timeoutMs=TEST_TIMEOUT_MS){
  const {spawn}=require('node:child_process'),{killTree}=require('./engine.cjs');
  return new Promise(resolve=>{
    let output='',done=false,timedOut=false;
    const p=spawn(command,{cwd,shell:true,windowsHide:true,env:{...process.env,CI:'1',FORCE_COLOR:'0'}});
    const keep=d=>{output=(output+d).slice(-TEST_OUTPUT_CHARS)};
    p.stdout?.on('data',keep);p.stderr?.on('data',keep);
    const stop=()=>{if(!done)killTree(p)};
    const timer=setTimeout(()=>{timedOut=true;stop()},timeoutMs);
    signal?.addEventListener('abort',stop,{once:true});
    const finish=(code,err)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',stop);resolve({passed:code===0&&!timedOut,output:(err?err.message+'\n':'')+output,timedOut})};
    p.on('error',e=>finish(-1,e));p.on('close',code=>finish(code));
  });
}
// QA beyanını ajanın bu iş sırasında gerçekten çalıştırdığı test komutunun sonucuyla karşılaştırır.
function qaVerdict(out,verification,since,agentId){
  const qa=unpack(out)||{};
  const cmd=verification?.source==='command'&&verification.time>=since&&(!agentId||verification.agent===agentId)?verification:null;
  if(qa.passed===true&&cmd?.status==='failed')return {passed:false,report:'QA "geçti" dedi ama çalıştırılan test komutu kaldı: '+cmd.command+'\n'+String(qa.report||''),overridden:true,ran:true};
  return {passed:qa.passed,report:String(qa.report||''),overridden:false,ran:!!cmd};
}
function installTeamExec(Office,{QA_SCHEMA}){
Object.assign(Office.prototype,{
  async projectTest(run){
    const limits=run.team.limits||{};
    if(limits.autoTest===false)return null;
    const cwd=this.workdir(run.task),command=String(limits.testCommand||'').trim()||require('./projects.cjs').testCommand(cwd);
    if(!command)return null;
    this.event('tool','Katman testleri çalıştırıyor',run.lead.id,run.task.id,command);
    const r=await this.testRunner(command,cwd,run.signal);
    run.signal.throwIfAborted();
    const report=(r.timedOut?'Süre aşıldı. ':'')+String(r.output||'').slice(-1500);
    this.verify(run.lead.id,run.task,{passed:r.passed,source:'katman',command});
    return {passed:r.passed,command,report};
  },
  // QA işi olmayan planlarda, yazan işler bittikten sonra test sonucu lider incelemesine kanıt olarak gider.
  async finalTest(run){
    const writes=run.jobs.some(j=>{const a=run.byId.get(j.agent);return a&&a.access!=='read'&&this.roleKind(a)!=='qa'});
    if(!writes||run.jobs.some(j=>this.roleKind(run.byId.get(j.agent))==='qa'))return;
    const t=await this.projectTest(run);
    if(t)run.notes.push('Katman ran the project tests itself ('+t.command+') after all jobs: '+(t.passed?'PASSED.':'FAILED. Do not approve; send the responsible jobs back in "revise".\n'+t.report));
  },
  record(run,key,out){
    run.outputs.set(key,out);run.done.add(key);
    if(run.task.teamRun)run.task.teamRun.outputs={...run.task.teamRun.outputs,[key]:String(out).slice(0,CHECKPOINT_OUTPUT_CHARS)};
    run.syncTodos();this.changed();
  },
  async performJob(run,j,feedback='',rework=[]){
    const {task,team,signal,target,members}=run;
    if(++run.steps>run.maxSteps)throw Error('Takımın görev adımı sınırı doldu.');
    const a=members.find(x=>x.id===j.agent),qa=this.roleKind(a)==='qa';
    if(qa){task.status='Kontrol';this.changed()}
    run.done.delete(j.id);run.active.add(j.id);run.syncTodos();this.markActive(run);
    const upstream=JSON.stringify(j.after.map(k=>this.handoff(run,k)));
    const instruction=qa?'\nReturn only JSON {"passed":true|false,"report":"test results and evidence"}.':'';
    if(run.interrupted?.delete(j.id))feedback=prompts.INTERRUPTED+(feedback?'\n'+feedback:'');
    const minutes=team.limits?.jobMinutes,timer=minutes?AbortSignal.timeout(minutes*60000):null,stop=new AbortController();
    const jobSignal=AbortSignal.any([signal,stop.signal,...(timer?[timer]:[])]);
    (run.jobCtl||=new Map()).set(j.agent,{job:j.id,stop});
    try{
      return await this.turn(a,task,j.task+'\nHanded over work:\n'+upstream+'\n'+feedback+instruction,qa?'Teslimatı test ediyor':'Görevi yürütüyor',jobSignal,target,{...run.link(j.id,[...new Set(['@plan',...j.after,...rework])]),exec:true,...(qa?{schema:QA_SCHEMA}:{})});
    }catch(e){
      if(signal.aborted)throw e;
      if(stop.signal.aborted)throw Object.assign(Error(j.id+' işi dosya çakışması nedeniyle durduruldu.'),{conflict:stop.signal.reason});
      if(timer?.aborted)throw Error(j.id+' işi '+minutes+' dakikalık süre sınırını aştı.');
      throw e;
    }finally{run.active.delete(j.id);run.jobCtl.delete(j.agent);this.markActive(run)}
  },
  // Çalışan işler kayda yazılır; uygulama kapanırsa devamda bu işlere "yarıda kaldı" notu düşülür.
  markActive(run){
    if(run.task.teamRun)run.task.teamRun={...run.task.teamRun,active:[...run.active]};
  },
  // Aynı dosyaya ikinci yazan iş durdurulur; diğer iş bitince notla yeniden koşar.
  stopConflicting(taskId,agent,file,prev){
    const run=this.teamRuns.get(taskId),mine=run?.jobCtl?.get(agent),theirs=run?.jobCtl?.get(prev);
    if(!mine||!theirs||mine.stop.signal.aborted)return false;
    mine.stop.abort({file,with:theirs.job});
    return true;
  },
  qaCheck(run,a,out,since){
    const v=qaVerdict(out,run.task.verification,since,a.id);
    if(v.overridden)this.event('test-fail','QA beyanı test sonucuyla çelişiyor',a.id,run.task.id,v.report.slice(0,300));
    else if(v.passed===true&&!v.ran)run.notes.push('QA job by '+a.name+' reported a pass without running a recognised test command; weigh its evidence accordingly.');
    return v;
  },
  // QA kaldıysa üretici işler geri bildirimle yeniden çalışır, sonra yeniden test edilir.
  async qaGate(run,j,first,since){
    const {task,team,jobs,members,byId}=run;
    const a=members.find(x=>x.id===j.agent);
    let out=first,verdict=this.qaCheck(run,a,out,since);
    for(let retry=0;verdict.passed===false&&retry<(team.limits?.reviews??2);retry++){
      const candidates=j.after.map(k=>jobs.find(x=>x.id===k)).filter(x=>x&&x.agent!==j.agent);
      if(!candidates.length)break;
      for(const prev of candidates)requireEdge(a,byId.get(prev.agent));
      this.event('handoff','Düzeltme için geri gönderildi',a.id,task.id,verdict.report);
      for(const prev of candidates)this.record(run,prev.id,await this.performJob(run,prev,'QA feedback: '+(verdict.overridden?verdict.report:out),[j.id]));
      const again=Date.now();
      out=await this.performJob(run,j,'Retest the updated delivery.');
      verdict=this.qaCheck(run,a,out,again);
    }
    if(typeof verdict.passed==='boolean')this.verify(a.id,task,{passed:verdict.passed,source:'qa',command:verdict.report.slice(0,300)});
    if(verdict.passed!==true)throw Error('QA onayı alınamadı. '+String(verdict.overridden?verdict.report:out).slice(0,550));
    return out;
  },
  // Hazır işler dalgalar halinde koşar; biri hata verirse diğerleri ve ona bağlı olmayan dallar sürer.
  async executeJobs(run){
    const {task,team,jobs,members,signal}=run;
    const failed=new Map();
    const canWrite=j=>{const a=members.find(x=>x.id===j.agent);return !!a&&a.access!=='read'&&this.roleKind(a)!=='qa'};
    for(;;){
      const used=new Set();
      const ready=jobs.filter(j=>!run.outputs.has(j.id)&&!failed.has(j.id)&&j.after.every(k=>run.outputs.has(k))&&!used.has(j.agent)&&used.add(j.agent));
      if(!ready.length)break;
      const split=splitConflicts(ready,canWrite);
      for(const x of split.wait)this.event('conflict','Dosya çakışması önlendi',team.lead,task.id,x.job.id+' işi '+x.with+' bitene kadar bekliyor ('+x.file+')');
      const size=waveSize(team.limits,split.run.map(j=>run.byId.get(j.agent)).filter(Boolean));
      if(size===1&&team.limits?.parallel!==false&&split.run.length>1&&!run.quotaNoted){run.quotaNoted=true;this.event('quota','Kota sınırına yakın: işler sırayla çalışıyor',team.lead,task.id,'Kullanım %'+QUOTA_SERIAL_PCT+' üzerinde')}
      const wave=split.run.slice(0,size),since=Date.now();
      const redo=run.redo||=new Map();
      const settled=await Promise.allSettled(wave.map(j=>this.performJob(run,j,redo.get(j.id)?.note||'')));
      signal.throwIfAborted();
      for(const [i,j] of wave.entries()){
        const r=settled[i];
        const c=r.status==='rejected'&&r.reason?.conflict,tries=redo.get(j.id)?.tries||0;
        if(c&&tries<CONFLICT_RETRIES){redo.set(j.id,{tries:tries+1,note:prompts.conflictRedo(c.file,c.with)});this.event('conflict','Çakışan iş durduruldu, yeniden koşacak',j.agent,task.id,j.id+' / '+c.with+' ('+c.file+')');continue}
        const t=redo.get(j.id)?.transient||0;
        if(r.status==='rejected'&&t<TRANSIENT_RETRIES&&isTransient(r.reason)){redo.set(j.id,{tries,transient:t+1,note:prompts.INTERRUPTED});this.event('retry','Geçici hata, iş yeniden deneniyor',j.agent,task.id,(j.id+': '+(r.reason?.message||r.reason)).slice(0,300));continue}
        if(r.status==='rejected'){const msg=r.reason?.message||String(r.reason);failed.set(j.id,msg);this.event('error','İş başarısız oldu',j.agent,task.id,(j.id+': '+msg).slice(0,300));continue}
        const isQa=this.roleKind(run.byId.get(j.agent))==='qa';
        this.record(run,j.id,isQa?await this.qaGate(run,j,r.value,since):r.value);
      }
    }
    if(run.outputs.size<jobs.length){
      const blocked=jobs.filter(j=>!run.outputs.has(j.id)&&!failed.has(j.id)).map(j=>j.id);
      throw Error('Tamamlanamayan işler: '+[...failed].map(([k,m])=>k+' ('+m.slice(0,160)+')').join('; ')+(blocked.length?'. Bekleyen: '+blocked.join(', '):'')+'. Biten '+run.outputs.size+' iş korundu; "Kaldığı yerden devam" yalnız kalanları çalıştırır.');
    }
  }
});
}
module.exports={installTeamExec,unpack,isTransient,fileMentions,splitConflicts,waveSize,runProjectTest,qaVerdict,QUOTA_SERIAL_PCT,DEFAULT_MAX_PARALLEL,CHECKPOINT_OUTPUT_CHARS};

const {randomUUID:id}=require('node:crypto');
const {execute,activityKind}=require('./engine.cjs');
const LIVE_THROTTLE_MS=250;
const {palette,roleTemplates:roles,hydrate,accessOf,memberRole,maySend,requireEdge}=require('./profiles.cjs');
function fresh(project,{empty=false}={}){
  const agents=empty?[]:['Ada','Mert','Lina','Ege'].map((name,i)=>({id:id(),name,role:roles[i].id,engine:'codex',floor:1,color:palette[i],look:i,enabled:true,write:i===1,model:'',effort:'',fast:'',disabled:[]}));
  return hydrate({project,setup:false,seedRoles:!empty,floors:['Stüdyo'],agents,roles:empty?[]:structuredClone(roles),tasks:[],reports:[],decisions:[],feed:[],usage:{},notes:[],teams:empty?[]:[{id:'studio',name:'Stüdyo ekibi',members:agents.map(a=>a.id),lead:agents[0].id}],messages:[]});
}
const CONTEXT_OVERFLOW=/context[ _-]?(length|window)|too long|prompt is too long|maximum context|token limit/i;
const LEDGER_BUDGET=6000,LEDGER_OUTPUT=600;
const ledgerKey=(target,task)=>target+'|'+(task.session||'');
function buildLedger(s,target,task,budget=LEDGER_BUDGET){
  const summary=s.ledgerSummaries?.[ledgerKey(target,task)],head=summary?'Önceki özet (lider): '+summary.text:'';
  const past=s.tasks.filter(t=>t.target===target&&t.id!==task.id&&(t.session||'')===(task.session||'')&&(!summary||(t.created||0)>summary.upTo)).sort((a,b)=>(a.created||0)-(b.created||0));
  const entries=past.map(t=>{
    const report=s.reports.findLast(r=>r.task===t.id)?.text||'',lessons=report.split('\n').filter(l=>/^\s*(Karar|Ders):/.test(l)).map(l=>'  '+l.trim());
    const qa=s.decisions.filter(d=>d.task===t.id&&d.kind!=='plan'&&d.answer).map(d=>'  Soru: '+d.title.slice(0,200)+' → '+(d.by==='lead'?'Lider: ':'')+d.answer.slice(0,200));
    const plan=s.decisions.findLast(d=>d.task===t.id&&d.kind==='plan'&&d.status==='Onaylandı');
    const head='- ['+t.status+'] '+t.title+(t.goal?' (hedef: '+t.goal.slice(0,200)+')':'');
    const full=[head,plan?'  Plan: '+String(plan.title).slice(0,300):'',report?'  Çıktı: '+report.slice(0,LEDGER_OUTPUT).replace(/\s+/g,' '):'',...qa,...lessons].filter(Boolean).join('\n');
    return {full,short:[head,...lessons].join('\n'),done:t.status==='Bitti',created:t.created||0};
  });
  const size=()=>head.length+entries.reduce((n,e)=>n+e.full.length+1,0);
  for(const e of entries){if(size()<=budget)break;if(e.done)e.full=e.short}
  const dropped=[];while(entries.length&&size()>budget)dropped.push(entries.shift());
  const text=entries.length||dropped.length||head?['Oturum defteri:',head,dropped.length?'(daha eski '+dropped.length+' görev kırpıldı)':'',...entries.map(e=>e.full)].filter(Boolean).join('\n'):'';
  return {text,dropped,key:ledgerKey(target,task)};
}
const ledger=(...args)=>buildLedger(...args).text;
function unpack(text){
  let data;try{data=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{}
  return data && typeof data==='object' && !Array.isArray(data)?data:null;
}
function validatePlan(jobs,members,leader){
  if(!Array.isArray(jobs)||jobs.length<1||jobs.length>30)throw Error('Lider geçerli bir görev planı üretmedi.');
  const keys=new Set();
  for(const j of jobs){
    if(!j||typeof j.id!=='string'||!j.id.trim()||j.id.startsWith('@')||keys.has(j.id)||!members.has(j.agent)||typeof j.task!=='string'||!j.task.trim()||!Array.isArray(j.after))throw Error('Planda geçersiz görev veya takım dışı üye var.');
    keys.add(j.id);
  }
  const done=new Set();while(done.size<jobs.length){
    const available=jobs.filter(j=>!done.has(j.id)&&j.after.every(k=>done.has(k)));
    if(!available.length)throw Error('Lider planında döngü veya eksik bağımlılık var.');
    available.forEach(j=>done.add(j.id));
  }
  if(leader){
    const byJob=new Map(jobs.map(j=>[j.id,members.get(j.agent)]));
    for(const j of jobs){
      const member=members.get(j.agent);
      requireEdge(leader,member);
      for(const key of j.after)requireEdge(byJob.get(key),member);
      requireEdge(member,leader);
    }
  }
  return jobs;
}
const MAX_PLAN_REVISIONS=3;
const PLAN_ACTIONS={approve:'Onaylandı',edit:'Düzenlendi',reject:'Reddedildi'};
const planDetail=(jobs,byId)=>jobs.map(j=>(byId.get(j.agent)?.name||j.agent)+' · '+j.task).join('\n');
class Office {
  constructor(state,changed,runner=execute){this.s=hydrate(state);this.s.sessions||=[];this.s.nativeSessions||={};this.s.live={};this.changed=changed;this.runner=runner;this.runs=new Map();this.busy=new Map();this.questions=new Map();this.reviews=new Map()}
  event(type,title,agent,task,detail='',fields={},quiet=false){
    this.s.feed.push({id:id(),time:Date.now(),type,title,agent,task,detail,...fields});this.s.feed=this.s.feed.slice(-800);if(quiet)this.liveChanged();else this.changed();
  }
  liveChanged(){
    if(this.liveTimer)return;
    this.liveTimer=setTimeout(()=>{this.liveTimer=null;this.changed()},LIVE_THROTTLE_MS);this.liveTimer.unref?.();
  }
  activity(agent,task,text){
    const b=this.busy.get(agent);if(b)b.activity=text;
    this.s.live={...this.s.live,[agent]:{kind:activityKind(text),text,task,time:Date.now()}};
    this.event('tool','Araç kullanımı',agent,task,text,{kind:this.s.live[agent].kind},true);
    if(this.s.live[agent].kind==='yazıyor')this.onWrite?.();
  }
  message(target,who,text,task){
    this.s.messages.push({id:id(),time:Date.now(),target,who,text,task,session:this.runs.get(task)?.session??this.s.tasks.find(t=>t.id===task)?.session??''});this.s.messages=this.s.messages.slice(-1200);this.changed();
  }
  answer(key,text){
    const q=this.questions.get(key);if(!q||!text.trim())throw Error('Açık soru veya yanıt bulunamadı.');
    q.decision.answer=text.trim();q.decision.status='Yanıtlandı';q.resolve(text.trim());this.changed();
  }
  async leadAnswer(team,task,agent,question,signal){
    const lead=this.s.agents.find(a=>a.id===team.lead);if(!lead||lead.id===agent.id)return null;
    return this.askLead(lead,team,task,agent,question,signal);
  }
  async compactLedger(lead,target,task,signal){
    const built=buildLedger(this.s,target,task);if(!built.dropped.length)return built.text;
    const prev=this.s.ledgerSummaries?.[built.key]?.text||'';
    const prompt=['You are '+lead.name+'. Summarize these earlier team tasks into a compact Turkish note (max 1200 characters) keeping goals, decisions, lessons and unfinished work. Respond solely with JSON {"summary":"..."}.',
      prev?'Existing summary:\n'+prev:'',built.dropped.map(e=>e.full).join('\n')].filter(Boolean).join('\n\n');
    let data;try{const result=await this.runner({...lead,access:'read',write:false,resumeId:undefined},prompt,this.s.project,signal,()=>{},[]);data=unpack(result.text)}catch{signal.throwIfAborted();return built.text}
    if(typeof data?.summary!=='string'||!data.summary.trim())return built.text;
    this.s.ledgerSummaries||={};this.s.ledgerSummaries[built.key]={upTo:Math.max(...built.dropped.map(e=>e.created)),text:data.summary.trim().slice(0,1500),time:Date.now()};
    this.event('ledger','Oturum defteri özetlendi',lead.id,task.id,built.dropped.length+' eski görev');this.changed();
    return ledger(this.s,target,task);
  }
  async askLead(lead,team,task,agent,question,signal){
    const prompt=['You are '+lead.name+', leader of team '+team.name+'. A team member asks a question during the task. Answer it yourself only if it is NOT critical.',
      'Critical means: irreversible operation, data deletion, security, money, out-of-scope change, or a topic that needs the user\'s explicit preference. If critical or unsure, set critical true.',
      'Respond solely with JSON {"answer":"...","critical":true|false}. Answer in Turkish.',
      'Task: '+task.title+'\n'+(task.description||''),'Member: '+agent.name+'\nQuestion: '+question].join('\n\n');
    let data;try{const result=await this.runner({...lead,access:'read',write:false,resumeId:undefined},prompt,this.s.project,signal,()=>{},[]);data=unpack(result.text)}catch(e){signal.throwIfAborted();return null}
    if(!data||data.critical!==false||typeof data.answer!=='string'||!data.answer.trim())return null;
    const answer=data.answer.trim().slice(0,4000);
    this.s.decisions.push({id:id(),task:task.id,agent:agent.id,title:question,time:Date.now(),status:'Yanıtlandı',answer,by:'lead'});
    this.event('question','Lider yanıtladı',lead.id,task.id,question);return answer;
  }
  async question(task,agent,question,signal){
    const d={id:id(),task:task.id,agent:agent.id,title:String(question),time:Date.now(),status:'Yanıt bekleniyor'};
    this.s.decisions.push(d);this.event('question','Karar bekliyor',agent.id,task.id,d.title);
    try{return await new Promise((res,rej)=>{
      const abort=()=>{d.status='İptal edildi';rej(Error('Çalışma durduruldu.'))};
      this.questions.set(d.id,{decision:d,resolve:value=>{signal.removeEventListener('abort',abort);res(value)}});signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
    })}finally{this.questions.delete(d.id)}
  }
  planReview(key,action,jobs,note=''){
    const r=this.reviews.get(key);if(!r)throw Error('Onay bekleyen plan bulunamadı.');
    if(!PLAN_ACTIONS[action])throw Error('Geçersiz plan kararı.');
    const next=action==='edit'?validatePlan(jobs,r.byId,r.lead):r.decision.jobs;
    if(next.length>r.maxSteps)throw Error('Plan takımın görev adımı sınırını aşıyor.');
    const d=r.decision;d.status=PLAN_ACTIONS[action];if(note)d.note=note;
    if(action==='edit'){d.jobs=structuredClone(next);d.detail=planDetail(next,r.byId)}
    r.resolve({action,jobs:next,note});this.changed();
  }
  async reviewPlan(task,lead,plan,jobs,byId,maxSteps,signal){
    const d={id:id(),kind:'plan',task:task.id,agent:lead.id,title:plan?.plan||'Çalışma planı',time:Date.now(),status:'Onay bekliyor',jobs:structuredClone(jobs),detail:planDetail(jobs,byId)};
    this.s.decisions.push(d);
    try{return await new Promise((res,rej)=>{
      const abort=()=>{d.status='İptal edildi';rej(Error('Çalışma durduruldu.'))};
      this.reviews.set(d.id,{decision:d,byId,lead,maxSteps,resolve:value=>{signal.removeEventListener('abort',abort);res(value)}});
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted)abort();else this.event('plan','Plan onay bekliyor',lead.id,task.id,d.title);
    })}finally{this.reviews.delete(d.id)}
  }
  async turn(agent,task,input,stage,signal,target,link={}){
    signal.throwIfAborted();
    const role=this.s.roles.find(r=>r.id===agent.role);
    const team=this.s.teams.find(t=>t.id===target),start=Date.now(),span=id();
    const fields={span,job:link.job||'solo',parents:(link.parents||[]).map(p=>p.span),from:[...new Set((link.parents||[]).map(p=>p.agent))],stage};
    this.busy.set(agent.id,{stage,task:task.id,since:start,team:!!team,leader:team?.lead===agent.id,role:role.name,span});
    this.event('turn-start',stage,agent.id,task.id,'',fields);
    if(task.plan||task.approval)agent={...agent,access:task.plan?'read':task.approval,write:!task.plan&&task.approval!=='read'};
    const nativeKey=JSON.stringify([target,task.session||'',agent.id,agent.engine,agent.model,agent.access,agent.disabled,agent.webMode,role.id,agent.handoffs,this.s.memoryMcp||[],team?.members,team?.paused]);
    agent={...agent,memoryMcp:this.s.memoryMcp||[],resumeId:this.s.nativeSessions[nativeKey]};
    let prompt=[require('./memory.cjs').context(this.s.project,task.title+' '+task.description),'You are '+agent.name+'. Role: '+role.name+'. Function: '+role.functionName+'. '+role.instructions,
      !team&&require('./memory.cjs').read(this.s.project).active?'Only if there is a durable project decision or repeatable lesson worth retaining, end your answer with a short separate line starting Karar: or Ders:. Skip routine progress, credentials and personal data.':'',
      agent.description?'Agent profile: '+agent.description:'',
      team?.description?'Team purpose: '+team.description:'',
      task.plan?'PLAN MODE. Inspect in read-only mode. Deliver a plan with steps and verification criteria; do not implement or edit files.':'',
      task.goal?'Delivery goal: '+task.goal:'',
      task.folders?.length?'Project folders selected by the user: '+task.folders.join(', '):'',
      'Work only on the user task, inside the selected project. Never create or launch other agents. Team routing is handled by Katman. Respond in Turkish unless the task specifies another language. If a user decision is essential, respond solely with {"question":"..."}.',
      'Project tools: '+require('./memory-tools.cjs').guide(this.s.project).join(' | '),
      'User task: '+(task.description?.startsWith(task.title)?task.description:task.title+'\n'+task.description),
      task.files?.length?'Attachments (absolute local paths): '+task.files.map(f=>f.path).join('\n'):'',
      (agent.resumeId&&!team?'':input)].filter(Boolean).join('\n\n');
    let outcome='error',recovered=false;
    try{
      for(;;){
        const budget=this.runs.get(task.id)?.budget;
        if(budget?.maxTurns&&budget.turns>=budget.maxTurns)throw Error('Takımın oturum tur sınırı doldu.');
        if(budget?.maxCost&&budget.cost>=budget.maxCost)throw Error('Bildirilen oturum maliyeti sınırı doldu.');
        if(budget)budget.turns++;
        let result;
        try{result=await this.runner(agent,prompt,this.s.project,signal,detail=>this.activity(agent.id,task.id,detail),task.files||[])}
        catch(e){
          if(recovered||!agent.resumeId||signal.aborted||!CONTEXT_OVERFLOW.test(String(e?.message||e)))throw e;
          recovered=true;delete this.s.nativeSessions[nativeKey];agent={...agent,resumeId:undefined};const book=ledger(this.s,target,task);prompt=[prompt,input&&!prompt.includes(input)?input:'',book&&!prompt.includes(book)?book:''].filter(Boolean).join('\n\n');
          this.event('turn-recover','Bağlam doldu · oturum yenilendi',agent.id,task.id,'');if(budget)budget.turns--;continue;
        }
        if(budget&&Number.isFinite(result.cost))budget.cost+=result.cost;
        if(result.sessionId){this.s.nativeSessions[nativeKey]=result.sessionId;agent.resumeId=result.sessionId}
        task.metrics||=[];const u=result.usage||{};task.metrics.push({agent:agent.id,engine:agent.engine,tokens:Number(u.total_tokens??u.total??u.totalTokens??((u.input_tokens??u.input??0)+(u.output_tokens??u.output??0)))||0,known:!!result.usage,cost:result.cost??null});
        if(result.usage){const u=result.usage;const prev=this.s.usage[agent.id]||{tokens:0,turns:0};prev.tokens+=Number(u.total_tokens||u.total||u.totalTokens||((u.input_tokens||u.input||0)+(u.output_tokens||u.output||0)))||0;prev.turns++;this.s.usage[agent.id]=prev}
        const data=unpack(result.text);
        if(data?.question){const lead=team&&task.autoApprove?await this.leadAnswer(team,task,agent,String(data.question),signal):null;const answer=lead??await this.question(task,agent,data.question,signal);prompt+='\nSoru: '+data.question+'\n'+(lead?'Lider yanıtı: ':'Kullanıcı yanıtı: ')+answer;continue}
        this.message(target,agent.id,result.text,task.id);outcome='ok';return result.text;
      }
    }finally{
      this.busy.delete(agent.id);if(this.s.live?.[agent.id]){const {[agent.id]:_,...rest}=this.s.live;this.s.live=rest}if(link.record)link.record({span,agent:agent.id});
      this.event('turn-end',stage,agent.id,task.id,'',{...fields,outcome:signal.aborted?'cancelled':outcome,durationMs:Date.now()-start});
    }
  }
  async team(task,team,signal,target){
    const members=this.s.agents.filter(a=>team.members.includes(a.id)&&a.enabled&&!team.paused?.includes(a.id)).map(a=>({...a,role:memberRole(team,a)}));
    const lead=members.find(a=>a.id===team.lead);if(!lead)throw Error('Etkin bir takım lideri seç.');
    const byId=new Map(members.map(a=>[a.id,a]));
    const spans=new Map();
    const link=(job,parents=[])=>({job,parents:parents.map(k=>spans.get(k)).filter(Boolean),record:v=>spans.set(job,v)});
    const roster=members.map(a=>({id:a.id,name:a.name,role:this.s.roles.find(r=>r.id===a.role)?.name,description:a.description,access:task.plan?'read':task.approval||accessOf(a),canHandOffTo:members.filter(dest=>maySend(a,dest)).map(dest=>dest.id)}));
    const history=await this.compactLedger(lead,target,task,signal);
    const planPrompt='Create a small executable plan for this exact roster: '+JSON.stringify(roster)+'. Use only these agent ids. Use parallel jobs for independent work; assign QA after implementation if relevant. Use disjoint files for parallel edits. For a trivial conversational task use the fewest jobs possible. Reply ONLY JSON {"plan":"short summary","jobs":[{"id":"a","agent":"member id","task":"specific task","after":[]}]}.\n'+(require('./memory.cjs').read(this.s.project).active?'Respect the shared project reference notes above: Karar notes are prior project decisions, Ders notes are lessons; plan around them unless the user task explicitly overrides them.\n':'')+history;
    const routing=' Maximum planned jobs: '+(team.limits?.steps||30)+'. Every assignment requires leader-to-worker and worker-to-leader permission. Every dependency must permit producer-to-consumer handoff. QA can return a failed job only to a permitted recipient. Respect canHandOffTo.';
    const maxSteps=team.limits?.steps||30;
    const draft=async(extra,stage,parents)=>{
      let plan=unpack(await this.turn(lead,task,planPrompt+routing+extra,stage,signal,target,link('@plan',parents)));
      let jobs;try{jobs=validatePlan(plan?.jobs,byId,lead)}catch(e){plan=unpack(await this.turn(lead,task,planPrompt+routing+extra+'\nPrevious plan invalid: '+e.message,'Planı düzeltiyor',signal,target,link('@plan',['@plan'])));jobs=validatePlan(plan?.jobs,byId,lead)}
      if(jobs.length>maxSteps)throw Error('Plan takımın görev adımı sınırını aşıyor.');
      return {plan,jobs};
    };
    let {plan,jobs}=await draft('','Plan hazırlıyor',[]);
    for(let revision=0;;revision++){
      const review=await this.reviewPlan(task,lead,plan,jobs,byId,maxSteps,signal);
      if(review.action!=='reject'){jobs=review.jobs;break}
      if(revision>=MAX_PLAN_REVISIONS)throw Error('Plan '+MAX_PLAN_REVISIONS+' revizyonda onaylanmadı.');
      ({plan,jobs}=await draft('\nThe user rejected your previous plan '+JSON.stringify(jobs)+'. User feedback: '+(review.note||'(none)')+'\nRevise the plan accordingly.','Planı revize ediyor',['@plan']));
    }
    let steps=0;
    const outputs=new Map();
    const handoff=key=>{
      const job=jobs.find(j=>j.id===key),sender=members.find(a=>a.id===job.agent);
      return {job:key,from:{id:sender.id,name:sender.name,role:this.s.roles.find(r=>r.id===sender.role).name},assignment:job.task,result:outputs.get(key)};
    };
    const perform=async(j,feedback='',rework=[])=>{
      if(++steps>maxSteps)throw Error('Takımın görev adımı sınırı doldu.');
      const a=members.find(x=>x.id===j.agent),qa=this.s.roles.find(r=>r.id===a.role).kind==='qa';
      if(qa){task.status='Kontrol';this.changed()}
      const upstream=JSON.stringify(j.after.map(handoff));
      const instruction=qa?'\nReturn only JSON {"passed":true|false,"report":"test results and evidence"}.':'';
      return await this.turn(a,task,j.task+'\nHanded over work:\n'+upstream+'\n'+feedback+instruction,qa?'Teslimatı test ediyor':'Görevi yürütüyor',signal,target,link(j.id,[...new Set(['@plan',...j.after,...rework])]));
    };
    while(outputs.size<jobs.length){
      const used=new Set();
      const ready=jobs.filter(j=>!outputs.has(j.id)&&j.after.every(k=>outputs.has(k))&&!used.has(j.agent)&&used.add(j.agent));
      const completed=await Promise.all((team.limits?.parallel===false?ready.slice(0,1):ready).map(async j=>[j,await perform(j)]));
      for(const [j,result] of completed){
        let out=result;
        const a=members.find(x=>x.id===j.agent);
        if(this.s.roles.find(r=>r.id===a.role).kind==='qa'){
          for(let retry=0;unpack(out)?.passed===false&&retry<(team.limits?.reviews??2);retry++){
            const candidates=j.after.map(k=>jobs.find(x=>x.id===k)).filter(x=>x&&x.agent!==j.agent);
            if(!candidates.length)break;
            for(const prev of candidates)requireEdge(a,byId.get(prev.agent));
            this.event('handoff','Düzeltme için geri gönderildi',a.id,task.id,unpack(out).report);
            for(const prev of candidates)outputs.set(prev.id,await perform(prev,'QA feedback: '+out,[j.id]));
            out=await perform(j,'Retest the updated delivery.');
          }
          if(unpack(out)?.passed!==true)throw Error('QA onayı alınamadı. '+out.slice(0,550));
        }
        outputs.set(j.id,out);
      }
    }
    task.status='Kontrol';this.changed();
    const summary=await this.turn(lead,task,'Review these handoffs recorded by the office and deliver an evidence-based final report. Return JSON {"approved":true|false,"report":"final report","decisions":["important decision"],"lessons":["repeatable lesson"]}. Keep decisions and lessons durable and few; skip routine progress, credentials and personal data.\n'+JSON.stringify([...outputs.keys()].map(handoff)),'Teslimi inceliyor',signal,target,link('@review',[...outputs.keys()]));
    const verdict=unpack(summary);
    if(verdict?.approved!==true){this.s.decisions.push({id:id(),agent:lead.id,task:task.id,title:'Teslim için düzeltme gerekiyor',detail:verdict?.report||summary,time:Date.now(),status:'İncelenmeli'});throw Error(verdict?.report||'Lider teslimi onaylamadı.')}
    for(const title of (Array.isArray(verdict.decisions)?verdict.decisions:[]))this.s.decisions.push({id:id(),agent:lead.id,task:task.id,title:String(title),time:Date.now(),status:'Kaydedildi'});
    const lessons=(Array.isArray(verdict.lessons)?verdict.lessons:[]).map(l=>String(l).trim()).filter(Boolean).slice(0,5);
    return (verdict.report||summary)+(lessons.length?'\n\n'+lessons.map(l=>'Ders: '+l).join('\n'):'');
  }
  history(target,task,receiver){return this.s.messages.filter(m=>m.target===target&&m.task!==task.id&&(m.session??this.s.tasks.find(t=>t.id===m.task)?.session??'')===(task.session||'')&&(!receiver||m.who==='user'||this.s.agents.some(a=>a.id===m.who&&maySend(a,receiver)))).slice(-12).map(m=>(this.s.agents.find(a=>a.id===m.who)?.name||'Kullanıcı')+': '+m.text.slice(-1800)).join('\n')}
  start(task,target){
    if(this.runs.has(task.id))throw Error('Kart zaten çalışıyor.');
    const team=this.s.teams.find(t=>t.id===target),agent=this.s.agents.find(a=>a.id===target);
    const route=team&&task.autoHandoff!==false;
    const ids=team?(route?team.members:[team.lead]).filter(k=>!team.paused?.includes(k)&&this.s.agents.some(a=>a.id===k&&a.enabled)):agent?.enabled?[agent.id]:[];
    if(!ids.length||team&&!ids.includes(team.lead))throw Error('Etkin ajan ve takım lideri seçimini kontrol et.');
    if([...this.runs.values()].some(r=>ids.some(k=>r.ids.includes(k))))throw Error('Seçilen ajan başka bir görevde çalışıyor.');
    const ctl=new AbortController();
    const limits=team?.limits,history=limits?this.s.tasks.filter(t=>t.target===target&&(t.session||'')===(task.session||'')).flatMap(t=>t.metrics||[]):[];
    const budget=limits?{maxTurns:limits.turns,maxCost:limits.cost,turns:history.length,cost:history.reduce((sum,m)=>sum+(m.cost||0),0)}:null;
    this.runs.set(task.id,{ctl,ids,session:task.session||'',budget});task.target=target;task.status='Yapılıyor';task.error='';this.message(target,'user',task.description?.startsWith(task.title)?task.description:task.title+(task.description?'\n'+task.description:''),task.id);
    const finish=async()=>{
      try{
        const receiver=team?this.s.agents.find(a=>a.id===team.lead):agent;
        const report=route?await this.team(task,team,ctl.signal,target):await this.turn(receiver,task,this.history(target,task),'Görevi yürütüyor',ctl.signal,target);
        ctl.signal.throwIfAborted();
        this.s.reports.push({id:id(),time:Date.now(),task:task.id,target,title:task.title,text:report});task.status='Bitti';
        this.event('done','Görev tamamlandı',team?.lead||agent?.id,task.id,report.slice(0,240));
      }catch(e){const cancelled=ctl.signal.aborted;ctl.abort();task.status='Beklemede';task.error=e.message;this.event('error',cancelled?'Görev durduruldu':'Görev beklemede',null,task.id,e.message)}
      finally{while(ids.some(k=>this.busy.has(k)))await new Promise(r=>setTimeout(r,50));this.runs.delete(task.id);this.changed()}
    };return finish();
  }
}
module.exports={Office,fresh,validatePlan,palette,unpack,ledger};


const {randomUUID:id}=require('node:crypto');
const fs=require('node:fs');
const {engines,execute,activityKind,FALLBACK_MODELS,canRecoverContext,computeSmartLeanDisabled,supportsTeamMcp}=require('./engine.cjs');
const {editedPath,editedPaths,extractInlineDiff}=require('./office.cjs');
const {quotaHit,planQuotaWait,restoreQuotaWait,QUOTA_POLL_MS}=require('./quota.cjs');
const memory=require('./memory.cjs');
const {classifyHeartbeat}=require('./heartbeat.cjs');
const {classifyFailure}=require('./supervisor.cjs');
const {workflowHints}=require('./workflow-hints.cjs');
const {reconcileTodos,settleStaleTodos,mergeResumedTodos,buildContinuityContext}=require('./continuity.cjs');
const {resumeSection,devamResumeLine}=require('./compaction-checkpoint.cjs');
const PROGRESS_HINT_MIN_CHARS=20;

const LIVE_THROTTLE_MS=250;
const MAX_QUEUED=20;
const MAX_MESSAGES=400;
const MAX_STEPS_PER_TURN=120;
const MAX_EDITED_FILES=40;
const TITLE_MAX=52;
const PENDING_BG_RE=/(arka planda çalışıyor|bitince sonucu|sonucu henüz yok|still running in (the )?background|running in (the )?background.*(wait|report|yazacağım)|waiting for .* to finish)/i;
const BG_CHECK_MS=15000;
const MAX_BG_AUTO_FOLLOWS=1;
const BG_AUTO_FOLLOW_MAX_CONTEXT=100_000;
const CLI_MODES=['read','write','full'];

function autoTitle(text){
  const line=String(text||'').replace(/\s+/g,' ').trim()||'Yeni sohbet';
  return line.length>TITLE_MAX?line.slice(0,TITLE_MAX-1).trimEnd()+'…':line;
}

function normalizeDisabled(list){
  if(!Array.isArray(list))return [];
  const out=[];
  for(const item of list){
    if(typeof item!=='string')continue;
    const v=item.trim().slice(0,300);
    if(v&&!out.includes(v))out.push(v);
  }
  return out;
}

function normalizeQueueItem(q){
  if(!q||typeof q!=='object')return null;
  const text=String(q.text||'').trim().slice(0,40000);
  const files=Array.isArray(q.files)?q.files.filter(f=>f&&typeof f.path==='string').map(f=>({path:f.path,name:String(f.name||''),size:Number(f.size)||0})):[];
  const folders=Array.isArray(q.folders)?q.folders.filter(x=>typeof x==='string').slice(0,40):[];
  if(!text&&!files.length)return null;
  return {
    id:typeof q.id==='string'&&q.id?q.id.slice(0,80):id(),
    text:text||'Eklere bak.',
    files,
    folders,
    plan:!!q.plan,
    ...(q.kanbanTaskId?{kanbanTaskId:String(q.kanbanTaskId).slice(0,80)}:{}),
    time:Number(q.time)||Date.now()
  };
}

function normalizeNormalChats(list){
  if(!Array.isArray(list))return [];
  return list.filter(c=>c&&typeof c.id==='string').map(c=>{
    const cliMode=CLI_MODES.includes(c.cliMode)?c.cliMode:'write';
    let interruptedWriteId='';
    const messages=Array.isArray(c.messages)?c.messages.slice(-MAX_MESSAGES).map(m=>{
      if(m?.running){
        const wasWrite=m.origin?(!m.origin.plan&&(m.origin.cliMode||'write')!=='read'):cliMode!=='read';
        if(wasWrite)interruptedWriteId=m.id||'';
        const nextTodos=m.todos?.items?.length?reconcileTodos(m.todos,{steps:m.steps,verification:m.verification,reportText:m.text||'',completed:false,stopped:true}):m.todos;
        return {...m,running:false,interrupted:true,error:m.error||'Yarım kaldı: uygulama kapandı.',...(nextTodos?{todos:nextTodos}:{})};
      }
      if(m?.role==='assistant'&&m.todos?.items?.length){
        const settled=settleStaleTodos(m.todos,{steps:m.steps,verification:m.verification,reportText:m.text||'',failed:Boolean(m.error||m.interrupted),error:m.error||''});
        if(settled!==m.todos)return {...m,todos:settled};
      }
      return m;
    }):[];
    const queue=Array.isArray(c.queue)?c.queue.map(normalizeQueueItem).filter(Boolean).slice(0,MAX_QUEUED):[];
    const compaction=c.compaction&&typeof c.compaction==='object'
      ?{...c.compaction,state:c.compaction.state==='running'?'failed':c.compaction.state}
      :undefined;
    return {
      id:c.id.slice(0,80),
      title:String(c.title||'Yeni sohbet').trim().slice(0,80)||'Yeni sohbet',
      autoTitle:c.autoTitle===true,
      pinned:c.pinned===true,
      engine:engines[c.engine]?c.engine:'claude',
      model:String(c.model||'').slice(0,200),
      effort:String(c.effort||'').slice(0,40),
      fast:String(c.fast||'').slice(0,40),
      webMode:['default','on','off'].includes(c.webMode)?c.webMode:'default',
      cliMode,
      nativeSessionId:String(c.nativeSessionId||'').slice(0,160),
      ...(restoreQuotaWait(c.quotaWait)?{quotaWait:restoreQuotaWait(c.quotaWait),quotaTries:Number(c.quotaTries)||1}:{}),
      instruction:String(c.instruction||'').slice(0,4000),
      disabled:normalizeDisabled(c.disabled),
      worktree:c.worktree&&typeof c.worktree.path==='string'?c.worktree:null,
      messages,
      queue,
      ...(compaction?{compaction}:{}),
      ...(c.lastRecovery&&typeof c.lastRecovery==='object'?{lastRecovery:c.lastRecovery}:{}),
      ...(c.lastContext&&typeof c.lastContext==='object'?{lastContext:c.lastContext}:{}),
      ...(interruptedWriteId?{queuePausedForInterrupted:interruptedWriteId}:(c.queuePausedForInterrupted?{queuePausedForInterrupted:String(c.queuePausedForInterrupted).slice(0,80)}:{})),
      createdAt:Number(c.createdAt)||Date.now(),
      updatedAt:Number(c.updatedAt)||Date.now()
    };
  });
}

const CONSTRAINT_LINE_RE=/^(?:[-*•]\s*)?(?:\*\*|__)?(?:karar|uyarı|kısıt|ders|yapılacak|decision|warning|todo|must|never|asla|sakın)\b/i;

function compactHistory(messages,upToIndex,{budget=16000}={}){
  const slice=(messages||[]).slice(0,upToIndex).filter(m=>m&&m.role!=='system');
  if(!slice.length)return '';
  const editedFiles=new Set();
  const openTodos=[];
  const constraints=[];
  for(const m of slice){
    for(const f of m.edited||[])editedFiles.add(f);
    for(const it of m.todos?.items||[])if(it?.text&&it.status!=='completed')openTodos.push(String(it.text).slice(0,160));
    for(const line of String(m.text||'').split(/\r?\n/)){
      const t=line.trim();
      if(t&&CONSTRAINT_LINE_RE.test(t)&&constraints.length<8)constraints.push(t.slice(0,240));
    }
  }
  const metaBlocks=[];
  if(constraints.length)metaBlocks.push('Key constraints/decisions:\n- '+constraints.join('\n- '));
  if(openTodos.length)metaBlocks.push('Open items:\n- '+openTodos.slice(-6).join('\n- '));
  if(editedFiles.size)metaBlocks.push('Touched files: '+[...editedFiles].slice(-20).join(', '));
  const metaText=metaBlocks.join('\n');

  const parts=[];
  let size=metaText.length;
  let keptLatestUser=false;
  for(let i=slice.length-1;i>=0;i--){
    const m=slice[i];
    const raw=String(m.text||'').trim();
    if(!raw)continue;
    const isLatestUser=!keptLatestUser&&m.role==='user';
    if(isLatestUser)keptLatestUser=true;
    const hasList=/(?:^|\n)\s*(?:\*\*)?1[.)](?:\*\*)?\s+/m.test(raw);
    const limit=isLatestUser?4000:(hasList?3600:(m.role==='user'?1600:1400));
    const body=raw.length>limit?raw.slice(0,limit)+'…':raw;
    const entry=`${m.role==='user'?'User':'Assistant'}: ${body}`;
    if(parts.length&&size+entry.length>budget)break;
    parts.unshift(entry);
    size+=entry.length+2;
  }
  if(!parts.length&&!metaText)return '';
  return [
    'Previous conversation for context only (do not repeat completed actions):',
    metaText,
    parts.join('\n\n')
  ].filter(Boolean).join('\n\n');
}

function modelsForProvider(engineData,provider){
  const live=engineData?.[provider]?.models;
  if(Array.isArray(live)&&live.length)return live;
  return FALLBACK_MODELS[provider]||[];
}

class NormalChatManager{
  constructor(getState,changed,runner=execute,{getEngineData=()=>({}),onDefaults=()=>{},onWrite=()=>{},onTurnStart=()=>{},onTurnProgress=()=>{},onTurnEnd=()=>{},onQuotaWait=()=>{},workspaceGuard=null,onDrainAll=null,quotaPollMs=QUOTA_POLL_MS}={}){
    this.getState=getState;
    this.changed=changed;
    this.runner=runner;
    this.getEngineData=getEngineData;
    this.onDefaults=onDefaults;
    this.onWrite=onWrite;
    this.onTurnStart=onTurnStart;
    this.onTurnProgress=onTurnProgress;
    this.onTurnEnd=onTurnEnd;
    this.onQuotaWait=onQuotaWait;
    this.workspaceGuard=workspaceGuard;
    this.onDrainAll=onDrainAll;
    this.quotaPollMs=quotaPollMs;
    this.runs=new Map();
    this.quotaTimers=new Map();
    this.bgTimers=new Map();
    this.preemptNext=new Map();
    this.liveTimer=null;
  }

  clearBgWait(chat){
    if(!chat)return;
    clearTimeout(this.bgTimers.get(chat.id));
    this.bgTimers.delete(chat.id);
    delete chat.bgWait;
  }

  scheduleBgCheck(chat,info){
    if(!chat)return;
    clearTimeout(this.bgTimers.get(chat.id));
    const tries=(chat.bgAutoTries||0)+1;
    if(tries>MAX_BG_AUTO_FOLLOWS){this.clearBgWait(chat);return}
    chat.bgAutoTries=tries;
    const now=Date.now();
    chat.bgWait={
      label:String(info?.label||'Arka plan işlemi').slice(0,120),
      command:String(info?.command||'').slice(0,260),
      output:String(info?.output||'').slice(-1600),
      since:Number(info?.startedAt)||now,
      nextCheckAt:now+BG_CHECK_MS,
      tries
    };
    const timer=setTimeout(()=>{
      this.bgTimers.delete(chat.id);
      if(!this.list().includes(chat)||!chat.bgWait||this.runs.has(chat.id))return;
      const bw=chat.bgWait;
      delete chat.bgWait;
      this.changed();
      const followPrompt=`Arka plandaki işlemin (${bw.label}${bw.command?' · '+bw.command:''}) güncel durumunu ve çıktısını kontrol et. Tamamlandıysa sonucu ve kalan adımları tamamlayıp raporla; hâlâ sürüyorsa senkron olarak bitmesini bekle ve kesin sonucu bu turda bildir.`;
      void this.runTurn(chat,{text:followPrompt,files:[],folders:[],plan:false,bgFollow:true});
    },BG_CHECK_MS);
    timer.unref?.();
    this.bgTimers.set(chat.id,timer);
    this.changed();
  }

  bgAction(chatId,mode){
    const chat=this.find(chatId);
    const activeBg=chat.bgWait||chat.activeBg;
    if(mode==='check'){
      const bw=chat.bgWait||activeBg;
      this.clearBgWait(chat);
      if(this.runs.has(chat.id))return chat;
      const followPrompt=`Arka plandaki işlemin (${bw?.label||'işlem'}) durumunu şimdi kontrol et; tamamlandıysa sonucu yazıp devam et, hâlâ sürüyorsa bitmesini bekleyip kesin sonucu raporla.`;
      this.runTurn(chat,{text:followPrompt,files:[],folders:[],plan:false,bgFollow:true});
      return chat;
    }
    if(mode==='stop'){
      const label=activeBg?.label||'arka plan işlemi';
      this.clearBgWait(chat);
      delete chat.bgAutoTries;
      if(chat.activeBg)chat.activeBg={...chat.activeBg,status:'stopped',endedAt:Date.now()};
      const cancelPrompt=`Kullanıcı arka plandaki işlemi (${label}) iptal etti. İptal edildiğini bilerek mevcut durumla devam et ve kısa özet ver.`;
      if(this.runs.has(chat.id)){
        this.preemptNext.set(chat.id,{text:cancelPrompt,files:[],folders:[],plan:false,bgFollow:true});
        this.runs.get(chat.id)?.ctl.abort();
        this.changed();
        return chat;
      }
      this.runTurn(chat,{text:cancelPrompt,files:[],folders:[],plan:false,bgFollow:true});
      return chat;
    }
    return chat;
  }

  clearQuota(chat,{keepTries=false}={}){
    if(!chat)return;
    clearTimeout(this.quotaTimers.get(chat.id));
    this.quotaTimers.delete(chat.id);
    delete chat.quotaWait;
    if(!keepTries)delete chat.quotaTries;
  }

  cancelQuota(chatId){
    const chat=this.find(chatId);
    if(!chat.quotaWait&&!this.quotaTimers.has(chat.id))return chat;
    this.clearQuota(chat);
    const last=chat.messages.at(-1);
    if(last?.role==='assistant'){
      last.steps=[...(last.steps||[]),{id:id(),time:Date.now(),type:'cli',title:'Otomatik limit kontrolü iptal edildi',detail:''}];
    }
    this.changed();
    return chat;
  }

  scheduleQuota(chat,reply,errorText){
    const msg=String(errorText||'');
    // getEngineData pencereleri gözlenen kotayla zaten birleştirir (main.cjs); plan ekip tarafıyla ortaktır.
    const wait=planQuotaWait(msg,{tries:chat.quotaTries||0,engine:chat.engine,stored:this.getEngineData?.()?.[chat.engine]?.quota,pollMs:this.quotaPollMs});
    if(!wait){this.clearQuota(chat);return false}
    clearTimeout(this.quotaTimers.get(chat.id));
    chat.quotaTries=wait.tries;
    chat.quotaWait={...wait.state,replyId:reply.id,error:msg.slice(0,320)};
    const step={id:id(),time:Date.now(),type:'quota',title:wait.title,detail:msg.slice(0,300)};
    const prev=reply.steps?.at(-1);
    if(prev?.type==='quota'){prev.time=step.time;prev.title=step.title;prev.detail=step.detail}
    else{reply.steps=[...(reply.steps||[]),step];if(reply.steps.length>MAX_STEPS_PER_TURN)reply.steps=reply.steps.slice(-MAX_STEPS_PER_TURN)}
    this.armQuotaTimer(chat,reply);
    this.onQuotaWait?.(chat,reply,chat.quotaWait,wait.title);
    return true;
  }

  armQuotaTimer(chat,reply){
    clearTimeout(this.quotaTimers.get(chat.id));
    const delay=Math.max(100,Number(chat.quotaWait?.until)-Date.now()||100);
    const timer=setTimeout(()=>{
      this.quotaTimers.delete(chat.id);
      if(!this.list().includes(chat)||!chat.quotaWait||this.runs.has(chat.id))return;
      chat.quotaWait={...chat.quotaWait,checking:true};
      this.changed();
      try{this.resume(chat.id,{fromQuota:true})}
      catch(err){this.clearQuota(chat);if(reply)reply.error=String(err?.message||err);this.changed()}
    },delay);
    timer.unref?.();
    this.quotaTimers.set(chat.id,timer);
  }

  // Uygulama açılışında diskten geri gelen kota beklemelerinin zamanlayıcılarını kurar.
  rearmQuota(){
    let n=0;
    for(const chat of this.list()){
      if(!chat.quotaWait||this.quotaTimers.has(chat.id))continue;
      const reply=chat.messages.find(m=>m.id===chat.quotaWait.replyId)||chat.messages.at(-1);
      this.armQuotaTimer(chat,reply);n++;
    }
    return n;
  }

  list(){
    const s=this.getState();
    s.normalChats=Array.isArray(s.normalChats)?s.normalChats:[];
    return s.normalChats;
  }

  find(chatId){
    const chat=this.list().find(c=>c.id===chatId);
    if(!chat)throw Error('Normal sohbet bulunamadı.');
    return chat;
  }

  liveChanged(){
    if(this.liveTimer)return;
    this.liveTimer=setTimeout(()=>{this.liveTimer=null;(this.onLive||this.changed)()},LIVE_THROTTLE_MS);
    this.liveTimer.unref?.();
  }

  isRunning(chatId){return this.runs.has(chatId)}
  isBusy(){return this.runs.size>0}

  workdir(chat){
    const dir=chat.worktree?.path;
    return dir&&fs.existsSync(dir)?dir:this.getState().project;
  }

  isWriteTurn(chat,plan=false){
    return !plan&&(chat.cliMode||'write')!=='read';
  }

  workdirBlocker(chat,plan=false){
    if(!this.workspaceGuard)return null;
    return this.workspaceGuard.blockerFor({
      workdir:this.workdir(chat),
      write:this.isWriteTurn(chat,plan),
      sessionKey:'normal:'+chat.id
    });
  }

  pickDefaultEngine(preferred){
    const data=this.getEngineData();
    if(preferred&&engines[preferred]&&(data[preferred]?.installed||!Object.values(data).some(e=>e?.installed)))return preferred;
    const firstInstalled=Object.keys(engines).find(k=>data[k]?.installed);
    return firstInstalled||preferred||'claude';
  }

  create(input={},defaults={}){
    const engine=this.pickDefaultEngine(input.engine||defaults.engine||'claude');
    if(!engines[engine])throw Error('Geçerli bir sağlayıcı seç.');
    const models=modelsForProvider(this.getEngineData(),engine);
    let model=input.model!==undefined?String(input.model||'').trim().slice(0,200):(defaults.engine===engine?String(defaults.model||''):'');
    if(!model&&models.length&&engine!=='opencode')model=models[0].id;
    let effort=input.effort!==undefined?String(input.effort||'').trim().slice(0,40):(defaults.engine===engine?String(defaults.effort||''):'');
    const selectedModel=models.find(m=>m.id===model);
    if(effort&&selectedModel?.efforts?.length&&!selectedModel.efforts.includes(effort))effort='';
    const cliMode=CLI_MODES.includes(input.cliMode)?input.cliMode:(CLI_MODES.includes(defaults.cliMode)?defaults.cliMode:'write');
    const webMode=['default','on','off'].includes(input.webMode)?input.webMode:(defaults.webMode||'default');
    const fast=String(input.fast??(defaults.engine===engine?defaults.fast:'')??'').slice(0,40);
    const title=String(input.title||'').trim().slice(0,80);
    const hasSavedEngineDefaults=Boolean(defaults?.disabledByEngine&&Array.isArray(defaults.disabledByEngine[engine]));
    const defaultDisabled=hasSavedEngineDefaults
      ?defaults.disabledByEngine[engine]
      :computeSmartLeanDisabled(engine,this.getEngineData?.()?.[engine]);
    const disabled=input.disabled!==undefined?normalizeDisabled(input.disabled):normalizeDisabled(defaultDisabled);
    const now=Date.now();
    const entry={
      id:id(),
      title:title||'Yeni sohbet',
      autoTitle:!title,
      pinned:false,
      engine,
      model,
      effort,
      fast,
      webMode,
      cliMode,
      nativeSessionId:'',
      instruction:String(input.instruction||'').trim().slice(0,4000),
      disabled,
      worktree:null,
      messages:[],
      queue:[],
      createdAt:now,
      updatedAt:now
    };
    this.list().push(entry);
    this.onDefaults({engine,model,effort,fast,webMode,cliMode});
    this.changed();
    return entry;
  }

  configure(input={}){
    const chat=this.find(input.id);
    const running=this.runs.has(chat.id);
    const metaOnly=input.engine===undefined&&input.model===undefined&&input.effort===undefined&&input.fast===undefined&&input.webMode===undefined&&input.cliMode===undefined;
    if(running&&!metaOnly)throw Error('Yanıt sürerken sağlayıcı veya model ayarları değiştirilemez.');
    let resetSession=false;
    if(input.engine!==undefined){
      if(!engines[input.engine])throw Error('Geçersiz sağlayıcı.');
      if(input.engine!==chat.engine){
        chat.engine=input.engine;
        resetSession=true;
        const models=modelsForProvider(this.getEngineData(),chat.engine);
        if(input.model===undefined)chat.model=chat.engine!=='opencode'&&models[0]?models[0].id:'';
        if(input.effort===undefined)chat.effort='';
        if(input.fast===undefined)chat.fast='';
        if(input.disabled===undefined)chat.disabled=normalizeDisabled(input.defaultDisabled);
      }
    }
    if(input.model!==undefined){
      chat.model=String(input.model||'').trim().slice(0,200);
      const models=modelsForProvider(this.getEngineData(),chat.engine);
      const found=models.find(m=>m.id===chat.model);
      if(input.effort===undefined&&chat.effort&&found?.efforts?.length&&!found.efforts.includes(chat.effort))chat.effort='';
      if(input.fast===undefined&&chat.fast&&found&&!(found.tiers||[]).includes(chat.fast))chat.fast='';
    }
    if(input.effort!==undefined)chat.effort=String(input.effort||'').trim().slice(0,40);
    if(input.fast!==undefined)chat.fast=String(input.fast||'').trim().slice(0,40);
    if(input.webMode!==undefined&&['default','on','off'].includes(input.webMode))chat.webMode=input.webMode;
    if(input.cliMode!==undefined){
      if(!CLI_MODES.includes(input.cliMode))throw Error('Geçersiz çalışma modu.');
      chat.cliMode=input.cliMode;
    }
    if(input.title!==undefined){
      const title=String(input.title||'').trim().slice(0,80);
      if(!title)throw Error('Oturum adı boş olamaz.');
      chat.title=title;chat.autoTitle=false;
    }
    if(typeof input.pinned==='boolean')chat.pinned=input.pinned;
    if(input.instruction!==undefined)chat.instruction=String(input.instruction||'').trim().slice(0,4000);
    if(input.disabled!==undefined)chat.disabled=normalizeDisabled(input.disabled);
    if(resetSession){chat.nativeSessionId='';chat.lastHintsEngine='';this.clearQuota(chat)}
    if(input.model!==undefined&&chat.quotaWait)this.clearQuota(chat);
    chat.updatedAt=Date.now();
    if(!metaOnly)this.onDefaults({engine:chat.engine,model:chat.model,effort:chat.effort,fast:chat.fast,webMode:chat.webMode,cliMode:chat.cliMode});
    this.changed();
    return chat;
  }

  unqueue(chatId,queueId){
    const chat=this.find(chatId);
    const before=(chat.queue||[]).length;
    chat.queue=(chat.queue||[]).filter(q=>q.id!==queueId);
    if(chat.queue.length===before)throw Error('Sırada bekleyen mesaj bulunamadı.');
    this.changed();
    return chat;
  }

  moveQueue(chatId,queueId,dir){
    const chat=this.find(chatId);
    const q=chat.queue||[];
    const idx=q.findIndex(item=>item.id===queueId);
    if(idx<0)throw Error('Sırada bekleyen mesaj bulunamadı.');
    const nextIdx=dir==='up'?idx-1:idx+1;
    if(nextIdx<0||nextIdx>=q.length)return chat;
    [q[idx],q[nextIdx]]=[q[nextIdx],q[idx]];
    this.changed();
    return chat;
  }

  sendQueuedNow(chatId,queueId){
    const chat=this.find(chatId);
    delete chat.queuePausedForInterrupted;
    const q=chat.queue||[];
    const idx=q.findIndex(item=>item.id===queueId);
    if(idx<0)throw Error('Sırada bekleyen mesaj bulunamadı.');
    const [item]=q.splice(idx,1);
    this.clearQuota(chat);
    if(this.runs.has(chat.id)){
      this.preemptNext.set(chat.id,{text:item.text,files:item.files||[],folders:item.folders||[],plan:!!item.plan,kanbanTaskId:item.kanbanTaskId||''});
      this.runs.get(chat.id)?.ctl.abort();
      this.changed();
      return {queued:false,preempted:true,chat};
    }
    const blocker=this.workdirBlocker(chat,!!item.plan);
    if(blocker){
      item.waitInfo=blocker;
      q.unshift(item);
      this.changed();
      return {queued:true,waiting:true,waitInfo:blocker,chat};
    }
    delete item.waitInfo;
    this.changed();
    return this.runTurn(chat,{text:item.text,files:item.files||[],folders:item.folders||[],plan:!!item.plan,kanbanTaskId:item.kanbanTaskId||''});
  }

  stop(chatId){
    this.preemptNext.delete(chatId);
    const chat=this.list().find(c=>c.id===chatId);
    if(chat){this.clearQuota(chat);this.clearBgWait(chat);delete chat.bgAutoTries;delete chat.activeBg}
    const run=this.runs.get(chatId);
    if(run)run.ctl.abort();
  }

  // keepQuota: çıkışta bekleyen kota devamı diske yazılsın diye alanlar korunur (zamanlayıcılar yine durur).
  abortAll({keepQuota=false}={}){
    this.preemptNext.clear();
    for(const t of this.quotaTimers.values())clearTimeout(t);
    this.quotaTimers.clear();
    for(const t of this.bgTimers.values())clearTimeout(t);
    this.bgTimers.clear();
    for(const c of this.list()){if(!keepQuota){delete c.quotaWait;delete c.quotaTries}delete c.bgWait;delete c.bgAutoTries;delete c.activeBg}
    for(const run of this.runs.values())run.ctl.abort();
  }

  delete(chatId,{force=false}={}){
    const chat=this.find(chatId);
    this.clearQuota(chat);
    if(this.runs.has(chat.id)){
      if(!force)throw Error('Yanıt sürerken sohbet silinemez. Önce durdur.');
      this.stop(chat.id);
    }
    const s=this.getState();
    s.normalChats=this.list().filter(c=>c.id!==chat.id);
    this.changed();
  }

  fork(chatId,messageId){
    const src=this.find(chatId);
    const idx=messageId?src.messages.findIndex(m=>m.id===messageId):src.messages.length-1;
    if(messageId&&idx<0)throw Error('Çatallanacak mesaj bulunamadı.');
    const cut=idx>=0?src.messages.slice(0,idx+1):src.messages.slice();
    const now=Date.now();
    const copy={
      id:id(),
      title:('Çatal: '+src.title).slice(0,80),
      autoTitle:false,
      pinned:false,
      engine:src.engine,
      model:src.model,
      effort:src.effort,
      fast:src.fast,
      webMode:src.webMode,
      cliMode:src.cliMode,
      nativeSessionId:'',
      instruction:src.instruction||'',
      disabled:normalizeDisabled(src.disabled),
      worktree:null,
      messages:structuredClone(cut).map(m=>({...m,running:false})),
      queue:[],
      createdAt:now,
      updatedAt:now
    };
    this.list().push(copy);
    this.changed();
    return copy;
  }

  worktree(chatId,mode,wtModule,rootDir){
    const chat=this.find(chatId);
    if(this.runs.has(chat.id))throw Error('Yanıt sürerken çalışma ağacı değiştirilemez.');
    if(mode==='worktree'){
      if(chat.worktree)throw Error('Oturum zaten yalıtılmış.');
      chat.worktree=wtModule.create(rootDir,'cli-'+chat.id);
      chat.nativeSessionId='';
    }else if(mode==='merge'||mode==='discard'){
      if(!chat.worktree)throw Error('Oturumun çalışma ağacı yok.');
      if(mode==='merge')wtModule.merge(rootDir,chat.worktree,chat.title);
      else wtModule.remove(rootDir,chat.worktree);
      chat.worktree=null;
      chat.nativeSessionId='';
    }else throw Error('Geçersiz çalışma ağacı işlemi.');
    chat.updatedAt=Date.now();
    this.changed();
    return chat;
  }

  resume(chatId,{fromQuota=false,confirmWrite=false}={}){
    const chat=this.find(chatId);
    if(this.runs.has(chat.id))throw Error('Sohbet zaten çalışıyor.');
    const last=chat.messages.at(-1);
    if(!last||last.role!=='assistant'||!last.error)throw Error('Devam ettirilecek yarım kalan yanıt yok.');
    const prevUser=chat.messages.length>=2&&chat.messages[chat.messages.length-2]?.role==='user'?chat.messages[chat.messages.length-2]:null;
    const origin=last.origin||(prevUser?{
      userMessageId:prevUser.id,
      text:String(prevUser.text||''),
      files:Array.isArray(prevUser.files)?prevUser.files:[],
      folders:Array.isArray(prevUser.folders)?prevUser.folders:[],
      plan:!!prevUser.plan,
      cliMode:prevUser.plan?'read':(chat.cliMode||'write'),
      workdir:this.workdir(chat),
      projectRoot:this.getState().project||this.workdir(chat),
      kanbanTaskId:prevUser.kanbanTaskId||last.kanbanTaskId||''
    }:null);
    if(!origin&&!confirmWrite&&(chat.cliMode||'write')!=='read'){
      const err=Error('Özgün turun yetkisi güvenle belirlenemedi; yazma yetkisiyle devam etmek için açık onay gerekiyor.');
      err.code='CONFIRM_WRITE_RESUME';
      throw err;
    }
    const resumePlan=origin?!!origin.plan:false;
    const resumeCliMode=origin?.cliMode||(resumePlan?'read':(chat.cliMode||'write'));
    const resumeWorkdir=origin?.workdir&&fs.existsSync(origin.workdir)?origin.workdir:this.workdir(chat);
    const resumeWrite=!resumePlan&&resumeCliMode!=='read';
    const blocker=this.workspaceGuard?this.workspaceGuard.blockerFor({workdir:resumeWorkdir,write:resumeWrite,sessionKey:'normal:'+chat.id}):null;
    if(blocker)throw Error(`Ortak klasörde başka bir oturum yazıyor (${blocker.holderSession}). O işlem bitince devam edebilir veya oturumu yalıtabilirsin.`);
    const allFiles=Array.isArray(origin?.files)?origin.files:[];
    const existingFiles=allFiles.filter(f=>f?.path&&fs.existsSync(f.path));
    const missingFiles=allFiles.filter(f=>f?.path&&!fs.existsSync(f.path));
    if(missingFiles.length){
      last.missingFiles=missingFiles.map(f=>f.name||f.path);
      last.steps=[...(last.steps||[]),{id:id(),time:Date.now(),type:'cli',title:'Eksik ek uyarısı',detail:'Bulunamayan ekler: '+last.missingFiles.join(', ')}];
    }else{
      delete last.missingFiles;
    }
    delete chat.queuePausedForInterrupted;
    delete last.needsResumeConfirm;
    const wasQuota=fromQuota||!!chat.quotaWait||quotaHit(last.error);
    clearTimeout(this.quotaTimers.get(chat.id));
    this.quotaTimers.delete(chat.id);
    if(wasQuota){
      chat.quotaWait={...(chat.quotaWait||{}),engine:chat.engine,checking:true,tries:chat.quotaTries||1,replyId:last.id,error:String(last.error||'').slice(0,320)};
    }else{
      this.clearQuota(chat);
    }
    const origText=String(origin?.text||'').trim();
    const prompt=chat.nativeSessionId
      ?'Your previous response was interrupted ('+String(last.error).slice(0,240)+'). Continue from where you left off in this same session without repeating finished steps.'
      :[
        'Continue the interrupted user request in a fresh CLI session. Inspect the workspace before making edits and do not repeat completed steps.',
        origText?'Original user request:\n'+origText:'',
        missingFiles.length?'Note: these original attachments are no longer on disk: '+missingFiles.map(f=>f.name||f.path).join(', '):''
      ].filter(Boolean).join('\n\n');
    return this.runTurn(chat,{
      text:prompt,
      files:existingFiles,
      folders:Array.isArray(origin?.folders)?origin.folders:[],
      plan:resumePlan,
      cliModeOverride:resumeCliMode,
      workdirOverride:resumeWorkdir,
      projectRootOverride:origin?.projectRoot||'',
      kanbanTaskId:origin?.kanbanTaskId||last.kanbanTaskId||'',
      resuming:true,
      targetReply:last,
      fromQuota:wasQuota
    });
  }

  send(input={}){
    const chat=this.find(input.id);
    const text=String(input.text||'').trim().slice(0,40000);
    const files=Array.isArray(input.files)?input.files:[];
    const folders=Array.isArray(input.folders)?input.folders:[];
    const plan=!!input.plan;
    const kanbanTaskId=String(input.kanbanTaskId||'').trim().slice(0,80);
    if(!text&&!files.length)throw Error('Mesaj yaz veya dosya ekle.');
    this.clearQuota(chat);
    this.clearBgWait(chat);
    delete chat.bgAutoTries;
    const blocker=this.workdirBlocker(chat,plan);
    const compacting=chat.compaction?.state==='running'&&['cache-early','cache-expiry','context-threshold'].includes(chat.compaction?.source);
    const waitInfo=blocker||(compacting?{reason:'compaction',text:'Otomatik bağlam sıkıştırması bitince mesajın hemen gönderilecek.'}:null);
    if(this.runs.has(chat.id)||waitInfo){
      chat.queue||=[];
      if(chat.queue.length>=MAX_QUEUED)throw Error('Sırada en fazla '+MAX_QUEUED+' mesaj bekleyebilir.');
      chat.queue.push({id:id(),text:text||'Eklere bak.',files,folders,plan,...(kanbanTaskId?{kanbanTaskId}:{}),...(waitInfo?{waitInfo}:{}),time:Date.now()});
      this.changed();
      return {queued:true,waiting:Boolean(waitInfo),waitInfo,chat};
    }
    return this.runTurn(chat,{text:text||'Eklere bak.',files,folders,plan,kanbanTaskId});
  }

  async steer(input={}){
    const chat=this.find(input.id);
    const text=String(input.text||'').trim().slice(0,4000);
    if(!text)throw Error('Yönlendirme metni boş olamaz.');
    const sendAsMessage=()=>{
      const {queued}=this.send({id:chat.id,text});
      return {steered:false,live:false,queued};
    };
    const runRec=this.runs.get(chat.id);
    if(!runRec)return sendAsMessage();
    const res=await this.sessionPool?.steer?.('normal:'+chat.id,text);
    const liveReply=runRec?chat.messages.find(m=>m.id===runRec.replyId):null;
    if(res?.ok&&res?.live){
      if(liveReply){
        liveReply.steps=[...(liveReply.steps||[]),{id:id(),time:Date.now(),type:'cli',title:'Tur ortası yönlendirme',detail:text.slice(0,400)}];
      }
      this.liveChanged();
      return {steered:true,live:true,chat};
    }
    if(!this.runs.has(chat.id))return sendAsMessage();
    chat.queue||=[];
    if(chat.queue.length>=MAX_QUEUED)throw Error('Sırada en fazla '+MAX_QUEUED+' mesaj bekleyebilir.');
    chat.queue.unshift({id:id(),text:'[Öncelikli yönlendirme] '+text,files:[],folders:[],plan:false,steer:true,time:Date.now()});
    this.changed();
    return {steered:true,live:false,queued:true,chat};
  }

  sendNow(input={}){
    const chat=this.find(input.id);
    const text=String(input.text||'').trim().slice(0,40000);
    const files=Array.isArray(input.files)?input.files:[];
    const folders=Array.isArray(input.folders)?input.folders:[];
    const plan=!!input.plan;
    const kanbanTaskId=String(input.kanbanTaskId||'').trim().slice(0,80);
    if(!text&&!files.length)throw Error('Mesaj yaz veya dosya ekle.');
    this.clearQuota(chat);
    this.clearBgWait(chat);
    delete chat.bgAutoTries;
    if(this.runs.has(chat.id)){
      this.preemptNext.set(chat.id,{text:text||'Eklere bak.',files,folders,plan,kanbanTaskId});
      this.runs.get(chat.id)?.ctl.abort();
      this.changed();
      return {queued:false,preempted:true,chat};
    }
    const blocker=this.workdirBlocker(chat,plan);
    if(blocker){
      chat.queue||=[];
      if(chat.queue.length>=MAX_QUEUED)throw Error('Sırada en fazla '+MAX_QUEUED+' mesaj bekleyebilir.');
      chat.queue.unshift({id:id(),text:text||'Eklere bak.',files,folders,plan,...(kanbanTaskId?{kanbanTaskId}:{}),waitInfo:blocker,time:Date.now()});
      this.changed();
      return {queued:true,waiting:true,waitInfo:blocker,chat};
    }
    return this.runTurn(chat,{text:text||'Eklere bak.',files,folders,plan,kanbanTaskId});
  }

  drainQueue(chat){
    if(this.runs.has(chat.id)||!chat.queue?.length)return false;
    if(chat.queuePausedForInterrupted)return false;
    if(chat.compaction?.state==='running'&&['cache-early','cache-expiry','context-threshold'].includes(chat.compaction?.source))return false;
    const peek=chat.queue[0];
    if(!peek)return false;
    const blocker=this.workdirBlocker(chat,!!peek.plan);
    if(blocker){
      peek.waitInfo=blocker;
      this.changed();
      return false;
    }
    const next=chat.queue.shift();
    if(!next)return false;
    delete next.waitInfo;
    void this.runTurn(chat,{text:next.text,files:next.files||[],folders:next.folders||[],plan:!!next.plan,kanbanTaskId:next.kanbanTaskId||''});
    return true;
  }

  drainAllQueues(){
    let started=false;
    for(const c of this.list()){
      if(!this.runs.has(c.id)&&c.queue?.length){
        if(this.drainQueue(c))started=true;
      }
    }
    return started;
  }

  runTurn(chat,{text,files=[],folders=[],plan=false,cliModeOverride='',workdirOverride='',projectRootOverride='',resuming=false,targetReply=null,fromQuota=false,kanbanTaskId=''}){
    const workdir=workdirOverride&&fs.existsSync(workdirOverride)?workdirOverride:this.workdir(chat);
    const effectiveCliMode=CLI_MODES.includes(cliModeOverride)?cliModeOverride:(chat.cliMode||'write');
    const startProject=projectRootOverride||this.getState().project||workdir;
    const leaseId=resuming&&targetReply?targetReply.id:id();
    const canWrite=!plan&&effectiveCliMode!=='read';
    if(this.workspaceGuard){
      const lease=this.workspaceGuard.acquire({
        runId:leaseId,
        mode:'normal',
        sessionKey:'normal:'+chat.id,
        sessionName:chat.title||'Normal sohbet',
        target:'__normal__',
        sessionId:chat.id,
        title:autoTitle(text),
        workdir,
        write:canWrite
      });
      if(!lease.ok)throw Error(`Ortak klasörde başka bir oturum yazıyor (${lease.blocker.holderSession}).`);
    }
    delete chat.queuePausedForInterrupted;
    const now=Date.now();
    let reply;
    if(resuming&&targetReply){
      reply=targetReply;
      reply.error='';
      reply.interrupted=false;
      reply.running=true;
      reply.liveStatus={kind:'düşünüyor',text:fromQuota?'Limit kontrol ediliyor…':'Kaldığı yerden devam ediyor…',since:now};
      reply.steps=[...(reply.steps||[]),{id:id(),time:now,type:'resume',title:fromQuota?'Limit kontrol ediliyor · aynı oturum deneniyor':(chat.nativeSessionId?'Kaldığı yerden devam ediyor · aynı oturum':'Kaldığı yerden devam ediyor · yeni oturum'),detail:''}];
    }else{
      const userMsg={id:id(),role:'user',text,time:now,files,folders,plan,...(kanbanTaskId?{kanbanTaskId}:{})};
      reply={
        id:leaseId,
        role:'assistant',
        text:'',
        time:now,
        running:true,
        engine:chat.engine,
        model:chat.model,
        effort:chat.effort,
        ...(kanbanTaskId?{kanbanTaskId}:{}),
        origin:{
          userMessageId:userMsg.id,
          text,
          files:files.map(f=>({path:f.path,name:f.name||'',size:Number(f.size)||0})),
          folders:[...folders],
          plan:!!plan,
          cliMode:effectiveCliMode,
          workdir,
          projectRoot:startProject,
          kanbanTaskId:kanbanTaskId||''
        },
        steps:[],
        todos:null,
        verification:null,
        edited:[],
        usage:null,
        usageBreakdown:null,
        promptMetrics:null,
        tokens:0,
        cost:null,
        durationMs:0,
        timings:null,
        liveStream:'',
        error:'',
        liveStatus:{kind:'düşünüyor',text:'Yanıt hazırlanıyor',since:now}
      };
      if(chat.autoTitle&&!chat.messages.length){chat.title=autoTitle(text);chat.autoTitle=false}
      chat.messages.push(userMsg,reply);
      if(chat.messages.length>MAX_MESSAGES)chat.messages=chat.messages.slice(-MAX_MESSAGES);
    }
    chat.updatedAt=now;
    const ctl=new AbortController();
    this.runs.set(chat.id,{ctl,replyId:reply.id,startedAt:now,projectRoot:startProject});
    try{this.onTurnStart?.(reply,workdir)}catch(err){console.error('Normal sohbet başlangıç kancası:',err?.message||err)}
    try{this.onWrite?.()}catch{}
    this.changed();

    const projectRoot=startProject;
    const memState=projectRoot?memory.read(projectRoot):{active:false};
    const replyIdx=chat.messages.indexOf(reply);
    const priorCut=replyIdx>0?Math.max(0,replyIdx-(resuming?1:1)):Math.max(0,chat.messages.length-2);
    const priorMessages=chat.messages.slice(0,priorCut);
    const lastPrevAssistant=[...priorMessages].reverse().find(m=>m&&m.role==='assistant'&&!m.running);
    const lastAssistantTime=Number(lastPrevAssistant?.time)||0;
    const compactedSinceLast=Boolean(chat.compaction?.lastDoneAt&&chat.compaction.lastDoneAt>=lastAssistantTime);
    // Aynı sıkıştırılmamış native oturumda daha önce enjekte edilen hafıza notlarını her turda tekrarlama (bağlam şişmesini ve önbellek maliyetini azaltır).
    if(!chat.nativeSessionId||compactedSinceLast)chat.injectedMemoryIds=[];
    const alreadyInjected=chat.nativeSessionId&&!compactedSinceLast&&Array.isArray(chat.injectedMemoryIds)?chat.injectedMemoryIds:[];
    const injected=!resuming&&memState.active?memory.inject(projectRoot,text,{excludeIds:alreadyInjected}):{text:'',ids:[],tokens:0};
    if(injected.ids.length){
      chat.injectedMemoryIds=[...new Set([...(Array.isArray(chat.injectedMemoryIds)?chat.injectedMemoryIds:[]),...injected.ids])].slice(-80);
      try{memory.record(projectRoot,injected.ids)}catch{}
    }
    const memGuide=memState.active?memory.guidance(projectRoot):'';
    const memPrompt=memState.active?memory.prompt:'';
    // Checklist/narration rules only matter for a fresh, non-trivial request (prompt path only).
    const wantsProgress=!resuming&&String(text||'').trim().length>PROGRESS_HINT_MIN_CHARS;
    const devamHint=devamResumeLine(chat.compaction);
    if(devamHint&&chat.compaction){chat.compaction.resumeHintPending=false;chat.compaction.resumeHintConsumedAt=now}
    const useCheckpoint=Boolean(chat.compaction?.checkpoint&&(compactedSinceLast||devamHint));
    const idleMs=lastAssistantTime?Math.max(0,now-lastAssistantTime):0;
    const buildPrompt=(useHistory,hintLines)=> {
      const history=useHistory?compactHistory(chat.messages,priorCut):'';
      const continuity=[
        buildContinuityContext({
          userText:resuming?(reply.origin?.text||text):text,
          messages:priorMessages,
          compacted:compactedSinceLast||Boolean(devamHint),
          recovered:Boolean(chat.lastRecovery),
          idleMs,
          hasNativeSession:!useHistory
        }),
        devamHint,
        useCheckpoint?resumeSection(chat.compaction.checkpoint):''
      ].filter(Boolean).join('\n\n');
      const peerNote=this.workspaceGuard?.peerContextFor?.({workdir,sessionKey:'normal:'+chat.id,runId:reply.id})||'';
      const memPart=injected.text||'';
      const projInst=memory.formatProjectInstructions(this.getState().projectInstructions);
      const hintPart=hintLines.filter(Boolean).join('\n\n');
      const full=[
        memPart,
        projInst,
        chat.instruction?'Session instruction from the user (always apply): '+chat.instruction:'',
        ...hintLines,
        plan?'PLAN MODE. Inspect in read-only mode. Deliver a clear step-by-step plan without editing files.':'',
        folders.length?'Project folders selected by the user: '+folders.join(', '):'',
        peerNote,
        history,
        continuity,
        files.length?'Attachments (absolute local paths): '+files.map(f=>f.path).join('\n'):'',
        text
      ].filter(Boolean).join('\n\n');
      reply.promptMetrics={
        totalChars:full.length,
        estimatedTokens:Math.ceil(full.length/4),
        historyChars:history.length,
        continuityChars:continuity.length,
        memoryChars:memPart.length,
        hintsChars:hintPart.length,
        userChars:String(text||'').length,
        usedResumeSession:!useHistory
      };
      return full;
    };

    const isStale=()=>{
      const cur=this.runs.get(chat.id);
      if(ctl.signal.aborted||!cur||cur.ctl!==ctl)return true;
      const liveProj=this.getState().project;
      return Boolean(liveProj&&startProject&&liveProj!==startProject);
    };

    const pushStep=(step)=>{
      if(isStale())return;
      if(step.type==='cli'&&step.merge){
        const last=reply.steps.at(-1);
        if(last?.type==='cli'&&last.title===step.title){last.detail=step.detail;last.time=step.time;this.liveChanged();return}
      }
      reply.steps.push(step);
      if(reply.steps.length>MAX_STEPS_PER_TURN)reply.steps=reply.steps.slice(-MAX_STEPS_PER_TURN);
      this.liveChanged();
    };

    const onActivity=(detail)=>{
      if(isStale())return;
      const t=Date.now();
      reply.lastEventAt=t;
      if(typeof detail==='string')reply.inTool=true;
      else if(detail?.toolDone||detail?.delta||detail?.say)reply.inTool=false;
      reply.heartbeat=classifyHeartbeat({startedAt:now,lastEventAt:t,inTool:Boolean(reply.inTool)},t);
      if(detail?.bgTask){
        const bt=detail.bgTask;
        reply.bgTasks||=[];
        const prev=reply.bgTasks.find(x=>x.id===bt.id);
        if(prev){
          prev.status=bt.status||prev.status;
          if(bt.label)prev.label=bt.label;
          if(bt.command)prev.command=bt.command;
          if(bt.output)prev.output=bt.output;
          if(bt.isBackground)prev.isBackground=true;
          if(['done','failed','stopped'].includes(bt.status))prev.endedAt=t;
        }else{
          reply.bgTasks.push({id:bt.id,label:bt.label||'Komut',command:bt.command||'',status:bt.status||'running',startedAt:bt.time||t,endedAt:null,output:bt.output||'',isBackground:!!bt.isBackground});
          if(reply.bgTasks.length>12)reply.bgTasks=reply.bgTasks.slice(-12);
        }
        const curBg=reply.bgTasks.findLast(x=>x.status==='running'||x.status==='background')||reply.bgTasks.at(-1)||null;
        chat.activeBg=curBg?{...curBg}:null;
        this.liveChanged();
        return;
      }
      if(detail?.delta){
        reply.liveStream=(String(reply.liveStream||'')+String(detail.delta)).slice(-16000);
        if(!reply.liveStatus||reply.liveStatus.kind==='düşünüyor'){
          reply.liveStatus={kind:'düşünüyor',text:'Yanıt yazıyor',since:reply.liveStatus?.since||now};
        }
        this.liveChanged();
        return;
      }
      if(detail?.toolDone){
        const td=detail.toolDone;
        for(let i=reply.steps.length-1;i>=0;i--){
          const st=reply.steps[i];
          if(st.type==='tool'&&st.durationMs==null){
            st.durationMs=Number(td.durationMs)||0;
            st.toolOk=td.ok!==false;
            if(td.repeated)st.repeated=true;
            break;
          }
        }
        this.liveChanged();
        return;
      }
      if(detail?.say){
        reply.liveStream='';
        const txt=String(detail.say).trim().slice(0,2400);
        if(txt){
          const last=reply.steps.at(-1);
          if(!(last?.type==='say'&&last.detail===txt)){
            pushStep({id:id(),time:t,type:'say',title:'Ara güncelleme',detail:txt});
          }
        }
        return;
      }
      if(detail?.info){
        pushStep({id:id(),time:t,type:'cli',title:String(detail.info.title||'CLI').slice(0,80),detail:String(detail.info.text||'').slice(0,600),merge:!!detail.info.merge});
        return;
      }
      if(detail?.session){
        chat.nativeSessionId=String(detail.session).slice(0,160);
        this.liveChanged();
        return;
      }
      if(detail?.todos){
        const incoming=detail.todos.slice(0,30).map(x=>({text:String(x.text||'').slice(0,240),status:String(x.status||'pending')}));
        const items=resuming&&reply.todos?.items?.length?mergeResumedTodos(reply.todos.items,incoming):incoming;
        reply.todos={time:t,items,source:'native'};
        this.liveChanged();
        return;
      }
      if(detail?.focus){
        reply.liveFocus={text:String(detail.focus).trim().slice(0,140),time:t};
        this.liveChanged();
        return;
      }
      if(detail?.context){
        reply.context={...(reply.context||{}),...detail.context};
        chat.lastContext={...(chat.lastContext||{}),...detail.context};
        this.liveChanged();
        return;
      }
      if(detail?.compaction){
        const st=detail.compaction.state==='running'?'running':'done';
        const prev=chat.compaction||{count:0,lastDoneAt:0};
        const ts=Number(detail.compaction.time)||t;
        chat.compaction={
          state:st,
          time:ts,
          lastDoneAt:st==='done'?ts:(prev.lastDoneAt||0),
          count:(prev.count||0)+(st==='done'?1:0),
          source:String(detail.compaction.source||'cli')
        };
        this.liveChanged();
        return;
      }
      if(detail?.test){
        const runs=(reply.verification?.runs||0)+1;
        reply.verification={status:detail.test.passed?'passed':'failed',source:'command',command:String(detail.test.command||'').slice(0,300),time:t,runs};
        pushStep({id:id(),time:t,type:detail.test.passed?'test-pass':'test-fail',title:detail.test.passed?'Testler geçti':'Testler kaldı',detail:String(detail.test.command||'').slice(0,300)});
        return;
      }
      if(typeof detail==='string'){
        const kind=activityKind(detail);
        reply.liveStatus={kind,text:detail,since:reply.liveStatus?.since||now};
        pushStep({id:id(),time:t,type:'tool',title:'Araç kullanımı',detail,kind});
        if(kind==='yazıyor'){
          const rels=editedPaths(detail,workdir);
          const inline=extractInlineDiff(detail);
          for(const rel of rels){
            if(!reply.edited.includes(rel))reply.edited=[...reply.edited,rel].slice(-MAX_EDITED_FILES);
            const nf=this.workspaceGuard?.noteFile(reply.id,rel);
            if(nf?.conflict)pushStep({id:id(),time:t,type:'cli',title:'Aynı dosyaya eş zamanlı yazım',detail:rel+' · '+nf.conflict.sessionName});
            if(inline){
              reply.editedStats||={};
              const prevSt=reply.editedStats[rel]||{add:0,del:0};
              reply.editedStats[rel]={add:prevSt.add+inline.add,del:prevSt.del+inline.del};
            }
          }
          if(rels.length)this.onTurnProgress?.(reply);
          this.onWrite?.();
        }
      }
    };

    const runPromise=(async()=>{
      let recovered=false;
      try{
        for(;;){
          // Recomputed per attempt: a quota fallback may switch chat.engine between iterations.
          const hintsResumed=Boolean(chat.nativeSessionId&&!compactedSinceLast&&!recovered&&!devamHint&&chat.lastHintsEngine===chat.engine);
          // Only MCP-capable engines actually receive the katman_team server; never advertise tools they cannot call.
          const browserOn=Boolean(this.mcpBridge?.port&&supportsTeamMcp(chat.engine)&&this.getState()?.browser?.settings?.agentEnabled!==false);
          const katmanMcp=browserOn?this.mcpBridge.issueBrowserTicket({sessionKey:'normal:'+chat.id,access:plan?'read':effectiveCliMode,project:startProject}):null;
          const browserHint=katmanMcp?'Katman embedded browser is available via katman_team MCP (browser_open, browser_snapshot, browser_click, browser_type, browser_scroll, browser_screenshot). Use browser_snapshot (token-budgeted) before clicking/typing and browser_screenshot to share visual proof in chat.':'';
          const hints=workflowHints({engine:chat.engine,progress:wantsProgress,resumed:hintsResumed,extra:[memGuide,memPrompt,browserHint]});
          const spec={
            engine:chat.engine,
            model:chat.model,
            effort:chat.effort,
            fast:chat.fast,
            webMode:chat.webMode,
            access:plan?'read':effectiveCliMode,
            write:!plan&&effectiveCliMode!=='read',
            resumeId:chat.nativeSessionId||undefined,
            sessionKey:'normal:'+chat.id,
            normalChat:true,
            ...(katmanMcp?{katmanMcp}:{}),
            systemHint:hints.system,
            disabled:normalizeDisabled(chat.disabled)
          };
          const prompt=buildPrompt(!spec.resumeId,hints.prompt);
          let result;
          try{
            result=await this.runner(spec,prompt,workdir,ctl.signal,onActivity,files);
          }catch(e){
            if(!canRecoverContext(e,{resumeId:spec.resumeId,recovered,signal:ctl.signal}))throw e;
            const hadSideEffects=Boolean((reply.edited||[]).length||(reply.steps||[]).some(st=>st.type==='tool'&&(st.kind==='yazıyor'||st.kind==='komut')));
            const ts=Date.now();
            chat.nativeSessionId='';
            chat.lastRecovery={time:ts,count:(chat.lastRecovery?.count||0)+1,reason:'context-overflow',deferred:hadSideEffects};
            if(hadSideEffects){
              reply.needsResumeConfirm=true;
              pushStep({id:id(),time:ts,type:'turn-recover',title:'Bağlam doldu · önceki yazma/komut nedeniyle onay bekleniyor',detail:''});
              throw Error('Bağlam doldu ve bu tur daha önce dosya veya komut işlemi yaptı. Tamamlanan adımların tekrarlanmaması için "Kaldığı yerden devam" ile onayla.');
            }
            recovered=true;
            pushStep({id:id(),time:ts,type:'turn-recover',title:'Bağlam doldu · yeni oturuma geçildi',detail:''});
            continue;
          }
          ctl.signal.throwIfAborted();
          const projectSwitched=Boolean(this.getState().project&&startProject&&this.getState().project!==startProject);
          if(projectSwitched){
            reply.running=false;
            reply.liveStatus=null;
            reply.liveFocus=null;
            reply.durationMs=Date.now()-now;
            reply.error='Proje değiştiği için eski turun çıktısı yeni projeye uygulanmadı.';
            if(reply.todos?.items?.length){
              reply.todos=reconcileTodos(reply.todos,{steps:reply.steps,verification:reply.verification,reportText:reply.text||'',completed:false,stopped:true});
            }
            break;
          }
          if(result.sessionId)chat.nativeSessionId=String(result.sessionId).slice(0,160);
          chat.lastHintsEngine=chat.engine;
          reply.text=result.text||'';
          const u=result.usage||null;
          reply.usage=u;
          if(u){
            const inp=Number(u.input_tokens??u.input??u.prompt_tokens??0)||0;
            const out=Number(u.output_tokens??u.output??u.completion_tokens??0)||0;
            const cRead=Number(u.cache_read_input_tokens??u.cache_read??u.cached_input_tokens??0)||0;
            const cWrite=Number(u.cache_creation_input_tokens??u.cache_write??0)||0;
            const tot=Number(u.total_tokens??u.total??u.totalTokens??(inp+out))||0;
            reply.usageBreakdown={input:inp,output:out,cacheRead:cRead,cacheWrite:cWrite,total:tot};
            reply.tokens=tot;
          }else{
            reply.usageBreakdown=null;
            reply.tokens=0;
          }
          if(result.context){reply.context={...(reply.context||{}),...result.context};chat.lastContext={...(chat.lastContext||{}),...result.context}}
          if(chat.compaction?.state==='running'){
            const ts=Date.now();
            chat.compaction={...chat.compaction,state:'done',time:ts,lastDoneAt:ts,count:(chat.compaction.count||0)+1};
          }
          reply.cost=result.cost??null;
          reply.durationMs=Date.now()-now;
          reply.timings=result.timings||null;
          reply.liveStream='';
          reply.running=false;
          reply.liveStatus=null;
          reply.liveFocus=null;
          reply.error='';
          if(reply.todos?.items?.length){
            reply.todos=reconcileTodos(reply.todos,{steps:reply.steps,verification:reply.verification,reportText:reply.text,completed:true});
          }
          this.clearQuota(chat);
          // Read live memory settings at completion, strictly bound to the turn's starting project (never a newly switched project).
          if(startProject&&reply.text){
            try{
              const memRes=memory.suggest(startProject,{id:reply.id,title:chat.title||'Normal sohbet'},reply.text,[],{author:{engine:chat.engine,agent:'Normal sohbet'},confidence:50,edited:reply.edited||[]});
              reply.memoryPending=Boolean(memRes?.pending>0);
              reply.memoryResult={
                status:!memRes?.active?'closed':memRes.pending>0?'pending':memRes.added>0?'saved':memRes.existing>0?'existing':'none',
                auto:Boolean(memRes?.auto),
                added:memRes?.added||0,
                pending:memRes?.pending||0,
                existing:memRes?.existing||0
              };
            }catch(memErr){
              console.error('Normal sohbet hafıza kaydı:',memErr?.message||memErr);
              reply.memoryResult={status:'error',auto:false,added:0,pending:0,existing:0,error:String(memErr?.message||memErr).slice(0,200)};
            }
          }
          pushStep({id:id(),time:Date.now(),type:'done',title:'Tamamlandı',detail:''});
          chat.updatedAt=Date.now();
          break;
        }
      }catch(e){
        const cancelled=ctl.signal.aborted;
        if(chat.compaction?.state==='running'){
          chat.compaction={...chat.compaction,state:'failed',time:Date.now(),lastError:String(e?.message||e).slice(0,240)};
        }
        reply.running=false;
        reply.liveStatus=null;
        reply.liveFocus=null;
        reply.liveStream='';
        reply.durationMs=Date.now()-now;
        reply.error=cancelled?'Çalışma durduruldu.':String(e?.message||e);
        reply.failure=cancelled?{class:'cancelled',label:'Durduruldu'}:classifyFailure(e);
        if(reply.todos?.items?.length){
          reply.todos=reconcileTodos(reply.todos,{steps:reply.steps,verification:reply.verification,reportText:reply.text||'',completed:false,stopped:cancelled,error:reply.error});
        }
        const scheduled=!cancelled&&!reply.needsResumeConfirm&&this.scheduleQuota(chat,reply,reply.error);
        if(!scheduled){
          this.clearQuota(chat);
          pushStep({id:id(),time:Date.now(),type:'error',title:cancelled?'Durduruldu':'Hata',detail:reply.error.slice(0,400)});
        }
        chat.updatedAt=Date.now();
      }finally{
        try{await this.onTurnEnd?.(reply,chat)}catch(endErr){console.error('Normal sohbet kapanış hatası:',endErr?.message||endErr)}
        if(this.runs.get(chat.id)?.ctl===ctl)this.runs.delete(chat.id);
        this.workspaceGuard?.release(reply.id);
        try{this.onWrite?.(true)}catch{}
        try{this.changed()}catch{}
        const preempt=this.preemptNext.get(chat.id);
        if(preempt){
          this.preemptNext.delete(chat.id);
          try{void this.runTurn(chat,preempt)}catch(pErr){console.error('Normal sohbet öncelikli gönderim hatası:',pErr?.message||pErr)}
        }else if(!ctl.signal.aborted&&!chat.quotaWait){
          // Gerçek aktif arka plan aracı (openBg) ile yanıt metnindeki "arka planda çalışıyor" ifadesi (PENDING_BG_RE) ayrı tutulur:
          // sırf metin eşleşmesiyle veya >100K büyük bağlamda otomatik ek tur başlatılıp bağlam baştan okutulmaz.
          const openBg=(reply.bgTasks||[]).findLast(x=>x.status==='background'||(x.isBackground&&x.status==='running'));
          const curCtxTokens=Number(reply.context?.contextTokens||chat.lastContext?.contextTokens)||0;
          if(!reply.error&&openBg&&!(chat.queue?.length)){
            if(curCtxTokens>=BG_AUTO_FOLLOW_MAX_CONTEXT){
              chat.bgHint={label:openBg.label||'Arka plan işlemi',command:openBg.command||'',manualOnly:true,reason:'high-context',since:now};
            }else{
              delete chat.bgHint;
              this.scheduleBgCheck(chat,openBg);
            }
          }else{
            if(!reply.error&&PENDING_BG_RE.test(String(reply.text||''))){
              chat.bgHint={label:chat.activeBg?.label||'Arka plan ifadesi',command:chat.activeBg?.command||'',manualOnly:true,reason:'text-mention',since:now};
            }else if(!reply.error){
              delete chat.bgHint;
            }
            if(!reply.error){delete chat.bgAutoTries;delete chat.activeBg}
            if(this.onDrainAll)this.onDrainAll();
            else this.drainQueue(chat);
          }
        }else{
          this.onDrainAll?.();
        }
      }
    })();

    return {queued:false,chat,reply,done:runPromise};
  }
}

module.exports={NormalChatManager,normalizeNormalChats,autoTitle,compactHistory,CLI_MODES};

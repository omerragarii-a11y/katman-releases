const {randomUUID:id}=require('node:crypto');
const fs=require('node:fs');
const {engines,execute,activityKind,FALLBACK_MODELS}=require('./engine.cjs');
const {editedPath,editedPaths,extractInlineDiff}=require('./office.cjs');
const {quotaHit,nextWait,QUOTA_POLL_MS}=require('./quota.cjs');
const memory=require('./memory.cjs');

const LIVE_THROTTLE_MS=250;
const MAX_QUEUED=20;
const MAX_MESSAGES=400;
const MAX_STEPS_PER_TURN=120;
const MAX_EDITED_FILES=40;
const TITLE_MAX=52;
const CONTEXT_OVERFLOW=/context[ _-]?(length|window)|too long|prompt is too long|maximum context|token limit/i;
const PENDING_BG_RE=/(arka planda çalışıyor|bitince sonucu|sonucu henüz yok|still running in (the )?background|running in (the )?background.*(wait|report|yazacağım)|waiting for .* to finish)/i;
const BG_CHECK_MS=15000;
const MAX_BG_AUTO_FOLLOWS=2;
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

function normalizeNormalChats(list){
  if(!Array.isArray(list))return [];
  return list.filter(c=>c&&typeof c.id==='string').map(c=>({
    id:c.id.slice(0,80),
    title:String(c.title||'Yeni sohbet').trim().slice(0,80)||'Yeni sohbet',
    autoTitle:c.autoTitle===true,
    pinned:c.pinned===true,
    engine:engines[c.engine]?c.engine:'claude',
    model:String(c.model||'').slice(0,200),
    effort:String(c.effort||'').slice(0,40),
    fast:String(c.fast||'').slice(0,40),
    webMode:['default','on','off'].includes(c.webMode)?c.webMode:'default',
    cliMode:CLI_MODES.includes(c.cliMode)?c.cliMode:'write',
    nativeSessionId:String(c.nativeSessionId||'').slice(0,160),
    instruction:String(c.instruction||'').slice(0,4000),
    disabled:normalizeDisabled(c.disabled),
    worktree:c.worktree&&typeof c.worktree.path==='string'?c.worktree:null,
    messages:Array.isArray(c.messages)?c.messages.slice(-MAX_MESSAGES).map(m=>{
      if(m?.running)return {...m,running:false,error:m.error||'Yarım kaldı: uygulama kapandı.'};
      return m;
    }):[],
    queue:[],
    createdAt:Number(c.createdAt)||Date.now(),
    updatedAt:Number(c.updatedAt)||Date.now()
  }));
}

function compactHistory(messages,upToIndex){
  const slice=(messages||[]).slice(0,upToIndex);
  const parts=[];
  let size=0;
  for(let i=slice.length-1;i>=0;i--){
    const m=slice[i];
    if(!m||m.role==='system'||!String(m.text||'').trim())continue;
    const prefix=m.role==='user'?'User':'Assistant';
    const body=String(m.text).trim().slice(0,3200);
    const entry=`${prefix}: ${body}`;
    if(size+entry.length>24000)break;
    parts.unshift(entry);
    size+=entry.length+2;
  }
  return parts.length?`Previous conversation for context only (do not repeat completed actions):\n${parts.join('\n\n')}`:'';
}

function modelsForProvider(engineData,provider){
  const live=engineData?.[provider]?.models;
  if(Array.isArray(live)&&live.length)return live;
  return FALLBACK_MODELS[provider]||[];
}

class NormalChatManager{
  constructor(getState,changed,runner=execute,{getEngineData=()=>({}),onDefaults=()=>{},onWrite=()=>{},onTurnStart=()=>{},onTurnProgress=()=>{},onTurnEnd=()=>{},onQuotaWait=()=>{},quotaPollMs=QUOTA_POLL_MS}={}){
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
    if(!quotaHit(msg)){this.clearQuota(chat);return false}
    const windows=this.getEngineData?.()?.[chat.engine]?.quota;
    const wait=nextWait(msg,chat.quotaTries||0,Date.now(),windows,{pollMs:this.quotaPollMs});
    if(!wait){this.clearQuota(chat);return false}
    clearTimeout(this.quotaTimers.get(chat.id));
    chat.quotaTries=wait.tries;
    chat.quotaWait={
      until:wait.until,
      pollMs:wait.pollMs,
      resetAt:wait.resetAt||null,
      engine:chat.engine,
      known:wait.known,
      tries:wait.tries,
      checking:false,
      replyId:reply.id,
      error:msg.slice(0,320)
    };
    const step={id:id(),time:Date.now(),type:'quota',title:'Limit doldu · 1 dakika sonra kontrol edilecek (Kontrol #'+wait.tries+')',detail:msg.slice(0,300)};
    const prev=reply.steps?.at(-1);
    if(prev?.type==='quota'){prev.time=step.time;prev.title=step.title;prev.detail=step.detail}
    else{reply.steps=[...(reply.steps||[]),step];if(reply.steps.length>MAX_STEPS_PER_TURN)reply.steps=reply.steps.slice(-MAX_STEPS_PER_TURN)}
    const delay=Math.max(100,wait.until-Date.now());
    const timer=setTimeout(()=>{
      this.quotaTimers.delete(chat.id);
      if(!this.list().includes(chat)||!chat.quotaWait||this.runs.has(chat.id))return;
      chat.quotaWait={...chat.quotaWait,checking:true};
      this.changed();
      try{this.resume(chat.id,{fromQuota:true})}
      catch(err){this.clearQuota(chat);reply.error=String(err?.message||err);this.changed()}
    },delay);
    timer.unref?.();
    this.quotaTimers.set(chat.id,timer);
    this.onQuotaWait?.(chat,reply,chat.quotaWait);
    return true;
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
    this.liveTimer=setTimeout(()=>{this.liveTimer=null;this.changed()},LIVE_THROTTLE_MS);
    this.liveTimer.unref?.();
  }

  isRunning(chatId){return this.runs.has(chatId)}
  isBusy(){return this.runs.size>0}

  workdir(chat){
    const dir=chat.worktree?.path;
    return dir&&fs.existsSync(dir)?dir:this.getState().project;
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
    const defaultDisabled=defaults?.disabledByEngine&&Array.isArray(defaults.disabledByEngine[engine])?defaults.disabledByEngine[engine]:[];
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
    if(resetSession){chat.nativeSessionId='';this.clearQuota(chat)}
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

  abortAll(){
    this.preemptNext.clear();
    for(const t of this.quotaTimers.values())clearTimeout(t);
    this.quotaTimers.clear();
    for(const t of this.bgTimers.values())clearTimeout(t);
    this.bgTimers.clear();
    for(const c of this.list()){delete c.quotaWait;delete c.quotaTries;delete c.bgWait;delete c.bgAutoTries;delete c.activeBg}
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

  resume(chatId,{fromQuota=false}={}){
    const chat=this.find(chatId);
    if(this.runs.has(chat.id))throw Error('Sohbet zaten çalışıyor.');
    const last=chat.messages.at(-1);
    if(!last||last.role!=='assistant'||!last.error)throw Error('Devam ettirilecek yarım kalan yanıt yok.');
    const wasQuota=fromQuota||!!chat.quotaWait||quotaHit(last.error);
    clearTimeout(this.quotaTimers.get(chat.id));
    this.quotaTimers.delete(chat.id);
    if(wasQuota){
      chat.quotaWait={...(chat.quotaWait||{}),engine:chat.engine,checking:true,tries:chat.quotaTries||1,replyId:last.id,error:String(last.error||'').slice(0,320)};
    }else{
      this.clearQuota(chat);
    }
    const prompt=chat.nativeSessionId
      ?'Your previous response was interrupted ('+String(last.error).slice(0,240)+'). Continue from where you left off in this same session without repeating finished steps.'
      :'Continue the last user request from where the interrupted attempt stopped. Inspect the workspace before making edits and complete the task.';
    return this.runTurn(chat,{text:prompt,files:[],folders:[],plan:false,resuming:true,targetReply:last,fromQuota:wasQuota});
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
    if(this.runs.has(chat.id)){
      chat.queue||=[];
      if(chat.queue.length>=MAX_QUEUED)throw Error('Sırada en fazla '+MAX_QUEUED+' mesaj bekleyebilir.');
      chat.queue.push({id:id(),text:text||'Eklere bak.',files,folders,plan,...(kanbanTaskId?{kanbanTaskId}:{}),time:Date.now()});
      this.changed();
      return {queued:true,chat};
    }
    return this.runTurn(chat,{text:text||'Eklere bak.',files,folders,plan,kanbanTaskId});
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
    return this.runTurn(chat,{text:text||'Eklere bak.',files,folders,plan,kanbanTaskId});
  }

  drainQueue(chat){
    if(this.runs.has(chat.id)||!chat.queue?.length)return;
    const next=chat.queue.shift();
    if(!next)return;
    void this.runTurn(chat,{text:next.text,files:next.files||[],folders:next.folders||[],plan:!!next.plan,kanbanTaskId:next.kanbanTaskId||''});
  }

  runTurn(chat,{text,files=[],folders=[],plan=false,resuming=false,targetReply=null,fromQuota=false,kanbanTaskId=''}){
    const now=Date.now();
    let reply;
    if(resuming&&targetReply){
      reply=targetReply;
      reply.error='';
      reply.running=true;
      reply.liveStatus={kind:'düşünüyor',text:fromQuota?'Limit kontrol ediliyor…':'Kaldığı yerden devam ediyor…',since:now};
      reply.steps=[...(reply.steps||[]),{id:id(),time:now,type:'resume',title:fromQuota?'Limit kontrol ediliyor · aynı oturum deneniyor':(chat.nativeSessionId?'Kaldığı yerden devam ediyor · aynı oturum':'Kaldığı yerden devam ediyor · yeni oturum'),detail:''}];
    }else{
      const userMsg={id:id(),role:'user',text,time:now,files,folders,plan,...(kanbanTaskId?{kanbanTaskId}:{})};
      reply={
        id:id(),
        role:'assistant',
        text:'',
        time:now,
        running:true,
        engine:chat.engine,
        model:chat.model,
        effort:chat.effort,
        ...(kanbanTaskId?{kanbanTaskId}:{}),
        steps:[],
        todos:null,
        verification:null,
        edited:[],
        usage:null,
        tokens:0,
        cost:null,
        durationMs:0,
        error:'',
        liveStatus:{kind:'düşünüyor',text:'Yanıt hazırlanıyor',since:now}
      };
      if(chat.autoTitle&&!chat.messages.length){chat.title=autoTitle(text);chat.autoTitle=false}
      chat.messages.push(userMsg,reply);
      if(chat.messages.length>MAX_MESSAGES)chat.messages=chat.messages.slice(-MAX_MESSAGES);
    }
    chat.updatedAt=now;
    const ctl=new AbortController();
    this.runs.set(chat.id,{ctl,replyId:reply.id,startedAt:now});
    this.onTurnStart?.(reply,this.workdir(chat));
    this.onWrite?.();
    this.changed();

    const workdir=this.workdir(chat);
    const projectRoot=this.getState().project||workdir;
    const memState=projectRoot?memory.read(projectRoot):{active:false};
    const injected=!resuming&&memState.active?memory.inject(projectRoot,text):{text:'',ids:[],tokens:0};
    if(injected.ids.length){try{memory.record(projectRoot,injected.ids)}catch{}}
    const memGuide=memState.active?memory.guidance(projectRoot):'';
    const buildPrompt=(useHistory)=> {
      const history=useHistory?compactHistory(chat.messages,Math.max(0,chat.messages.length-2)):'';
      const todoHint=!resuming&&String(text||'').trim().length>20?'For any multi-step coding, debugging, or analysis task, ALWAYS start by creating a concise 3-6 step Turkish checklist using your native todo tool (TodoWrite, TaskCreate/TaskUpdate, update_steps, todo_list, todowrite) and update each step (in_progress -> completed) as you work. If no native todo tool exists, include a compact markdown checklist (- [ ] / - [~] / - [x]) in your progress updates. Skip only for trivial one-line questions.':'';
      const narrateHint=!resuming&&String(text||'').trim().length>20?'During multi-step work, briefly write 1-2 short Turkish sentences between tool calls whenever you finish a phase or switch focus (e.g. what you found, what you finished, what you are doing next) so the user can follow progress live.':'';
      const syncBgHint='You are running in non-interactive headless mode: NEVER end your turn while a build, test, or command is still running in the background (the chat cannot wake up on its own after you finish your turn). Always wait synchronously or poll until commands finish, and report the actual final result in the same turn.';
      return [
        injected.text,
        chat.instruction?'Session instruction from the user (always apply): '+chat.instruction:'',
        syncBgHint,
        todoHint,
        narrateHint,
        plan?'PLAN MODE. Inspect in read-only mode. Deliver a clear step-by-step plan without editing files.':'',
        folders.length?'Project folders selected by the user: '+folders.join(', '):'',
        history,
        files.length?'Attachments (absolute local paths): '+files.map(f=>f.path).join('\n'):'',
        text
      ].filter(Boolean).join('\n\n');
    };

    const pushStep=(step)=>{
      if(step.type==='cli'&&step.merge){
        const last=reply.steps.at(-1);
        if(last?.type==='cli'&&last.title===step.title){last.detail=step.detail;last.time=step.time;this.liveChanged();return}
      }
      reply.steps.push(step);
      if(reply.steps.length>MAX_STEPS_PER_TURN)reply.steps=reply.steps.slice(-MAX_STEPS_PER_TURN);
      this.liveChanged();
    };

    const onActivity=(detail)=>{
      const t=Date.now();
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
      if(detail?.say){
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
        reply.todos={time:t,items:detail.todos.slice(0,30).map(x=>({text:String(x.text||'').slice(0,240),status:String(x.status||'pending')}))};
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
          const workflowHint=!resuming&&String(text||'').trim().length>15
            ?'KATMAN WORKFLOW RULES: (1) For any multi-step coding, debugging, or analysis task, ALWAYS create a concise 3-6 step Turkish checklist right away using your native todo tool (TodoWrite or TaskCreate/TaskUpdate) and update each step (in_progress -> completed) as you go. (2) Between major tool phases, write 1-2 short Turkish sentences updating the user on what you found/finished and what is next. (3) Headless mode: NEVER end your turn leaving a build/test/command running in the background; wait synchronously until it finishes and report the actual result.'
            :'';
          const sysHint=[workflowHint,memGuide].filter(Boolean).join(' ');
          const spec={
            engine:chat.engine,
            model:chat.model,
            effort:chat.effort,
            fast:chat.fast,
            webMode:chat.webMode,
            access:plan?'read':(chat.cliMode||'write'),
            write:!plan&&(chat.cliMode||'write')!=='read',
            resumeId:chat.nativeSessionId||undefined,
            normalChat:true,
            systemHint:sysHint,
            disabled:normalizeDisabled(chat.disabled)
          };
          const prompt=buildPrompt(!spec.resumeId);
          let result;
          try{
            result=await this.runner(spec,prompt,workdir,ctl.signal,onActivity,files);
          }catch(e){
            if(recovered||!spec.resumeId||ctl.signal.aborted||!CONTEXT_OVERFLOW.test(String(e?.message||e)))throw e;
            recovered=true;
            chat.nativeSessionId='';
            const prevComp=chat.compaction||{count:0};
            const ts=Date.now();
            chat.compaction={state:'done',time:ts,lastDoneAt:ts,count:(prevComp.count||0)+1,source:'recover'};
            pushStep({id:id(),time:ts,type:'turn-recover',title:'Bağlam doldu · oturum yenilendi',detail:''});
            continue;
          }
          ctl.signal.throwIfAborted();
          if(result.sessionId)chat.nativeSessionId=String(result.sessionId).slice(0,160);
          reply.text=result.text||'';
          const u=result.usage||{};
          reply.usage=result.usage||null;
          if(result.context){reply.context={...(reply.context||{}),...result.context};chat.lastContext={...(chat.lastContext||{}),...result.context}}
          if(chat.compaction?.state==='running'){
            const ts=Date.now();
            chat.compaction={...chat.compaction,state:'done',time:ts,lastDoneAt:ts,count:(chat.compaction.count||0)+1};
          }
          reply.tokens=Number(u.total_tokens??u.total??u.totalTokens??((u.input_tokens??u.input??0)+(u.output_tokens??u.output??0)))||0;
          reply.cost=result.cost??null;
          reply.durationMs=Date.now()-now;
          reply.running=false;
          reply.liveStatus=null;
          reply.liveFocus=null;
          reply.error='';
          this.clearQuota(chat);
          pushStep({id:id(),time:Date.now(),type:'done',title:'Tamamlandı',detail:''});
          chat.updatedAt=Date.now();
          break;
        }
      }catch(e){
        const cancelled=ctl.signal.aborted;
        if(chat.compaction?.state==='running'){
          chat.compaction={...chat.compaction,state:chat.compaction.count>0?'done':'idle',time:Date.now()};
        }
        reply.running=false;
        reply.liveStatus=null;
        reply.liveFocus=null;
        reply.durationMs=Date.now()-now;
        reply.error=cancelled?'Çalışma durduruldu.':String(e?.message||e);
        const scheduled=!cancelled&&this.scheduleQuota(chat,reply,reply.error);
        if(!scheduled){
          this.clearQuota(chat);
          pushStep({id:id(),time:Date.now(),type:'error',title:cancelled?'Durduruldu':'Hata',detail:reply.error.slice(0,400)});
        }
        chat.updatedAt=Date.now();
      }finally{
        await this.onTurnEnd?.(reply,chat);
        this.runs.delete(chat.id);
        this.onWrite?.(true);
        this.changed();
        const preempt=this.preemptNext.get(chat.id);
        if(preempt){
          this.preemptNext.delete(chat.id);
          void this.runTurn(chat,preempt);
        }else if(!ctl.signal.aborted&&!chat.quotaWait){
          const openBg=(reply.bgTasks||[]).findLast(x=>x.status==='background'||(x.isBackground&&x.status==='running'));
          if(!reply.error&&(openBg||PENDING_BG_RE.test(String(reply.text||'')))&&!(chat.queue?.length)){
            this.scheduleBgCheck(chat,openBg||{label:chat.activeBg?.label||'Arka plan işlemi',command:chat.activeBg?.command||'',output:chat.activeBg?.output||'',startedAt:chat.activeBg?.startedAt||now});
          }else{
            if(!reply.error){delete chat.bgAutoTries;delete chat.activeBg}
            this.drainQueue(chat);
          }
        }
      }
    })();

    return {queued:false,chat,reply,done:runPromise};
  }
}

module.exports={NormalChatManager,normalizeNormalChats,autoTitle,compactHistory,CLI_MODES};

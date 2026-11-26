// Kota beklemesi: CLI hata metninden kota/limit dolumunu tanır, her motor için 1 dakikada bir otomatik kontrol planlar.
const MAX_QUOTA_RETRIES=720;            // 12 saate kadar dakikada bir otomatik kontrol
const QUOTA_POLL_MS=60*1000;            // varsayılan kontrol aralığı: 1 dakika
const QUOTA_MARGIN_MS=60*1000;          // uzun beklemeler için referans pay
const QUOTA_FALLBACK_MS=QUOTA_POLL_MS;  // saat bulunamazsa kontrol aralığı: 1 dakika
const QUOTA_MAX_WAIT_MS=6*60*60*1000;   // en uzun tek bekleme sınırı
const MIN=60*1000,HOUR=60*MIN,DAY=24*HOUR;

const QUOTA_RE=/usage limit|rate[ _-]?limit|quota|resource[ _]exhausted|too many requests|\b429\b|\b529\b|overloaded[_ ]error|limit (?:reached|exceeded)|hit your [^\n]{0,40}limit|reached your [^\n]{0,40}limit|out of (?:usage )?credits|insufficient[_ ]quota|credit balance is too low|capacity exhausted|tokens per minute|requests per minute/i;
const quotaHit=message=>QUOTA_RE.test(String(message||''));

const UNITS={s:1000,sec:1000,second:1000,m:MIN,min:MIN,minute:MIN,h:HOUR,hr:HOUR,hour:HOUR,d:DAY,day:DAY,sn:1000,saniye:1000,dk:MIN,dakika:MIN,sa:HOUR,saat:HOUR,'gün':DAY};
const unitMs=word=>UNITS[word.toLowerCase().replace(/s$/,'')]??UNITS[word.toLowerCase()];

// "in 2 hours 15 minutes", "Resets in 59m43s", "retry in 23.4s", "retry after 60 seconds"
function relative(text,now){
  const m=text.match(/(?:in|after|within)\s+((?:\d+(?:\.\d+)?\s*[a-zğü]+[\s,and]*)+)/i);
  if(!m)return null;
  let total=0;
  for(const [,n,u] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*([a-zğü]+)/gi)){const ms=unitMs(u);if(ms)total+=Number(n)*ms}
  return total>0?now+total:null;
}

// "at 3:45 PM", "resets 5pm", "reset at 17:30" — bugün geçmişse yarın
function clock(text,now){
  const m=text.match(/(?:at|resets?(?:\s+at)?|after)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if(!m||(!m[2]&&!m[3]))return null;
  let h=Number(m[1]);const min=Number(m[2]||0),ap=m[3]?.toLowerCase();
  if(ap==='pm'&&h<12)h+=12;if(ap==='am'&&h===12)h=0;
  if(h>23||min>59)return null;
  const d=new Date(now);d.setHours(h,min,0,0);
  return d.getTime()<=now?d.getTime()+DAY:d.getTime();
}

// "usage limit reached|1736985600" (Claude) veya JSON'daki resets_at
function epoch(text,now){
  const m=text.match(/(?:\||resets?_?at["':\s]+)(\d{10,13})\b/i);
  if(!m)return null;
  const t=m[1].length===13?Number(m[1]):Number(m[1])*1000;
  return t>now&&t-now<7*DAY?t:null;
}

// CLI'nın bildirdiği dolu pencereler: hepsi sıfırlanınca çalışabilir.
function fromWindows(windows,now){
  const ends=Object.values(windows||{}).filter(w=>w&&w.usedPercent>=99&&Number.isFinite(w.resetsAt)).map(w=>w.resetsAt*1000).filter(t=>t>now);
  return ends.length?Math.max(...ends):null;
}

function resetAt(message,now=Date.now(),windows){
  const text=String(message||'');
  return epoch(text,now)??clock(text,now)??relative(text,now)??fromWindows(windows,now);
}

// Sonraki kontrol: {until, pollMs, resetAt, tries, known} ya da kota hatası değilse null.
// Sağlayıcı 1 dakikadan kısa açık bir süre bildirdiyse o kısa süreyi bekler; aksi halde her 1 dakikada bir kontrol eder.
const MIN_MARGIN_MS=2000;

function nextWait(message,tries=0,now=Date.now(),windows,opts={}){
  if(!quotaHit(message)||tries>=MAX_QUOTA_RETRIES)return null;
  const pollMs=Math.max(100,Number(opts?.pollMs)||QUOTA_POLL_MS);
  const reset=resetAt(message,now,windows);
  const left=reset?Math.max(0,reset-now):null;
  let wait=pollMs;
  if(left!==null&&left<pollMs){
    const margin=Math.min(pollMs,Math.max(MIN_MARGIN_MS,Math.round(left/10)));
    wait=Math.min(pollMs,left+margin);
  }
  const minFloor=Math.min(pollMs,MIN_MARGIN_MS);
  return {
    until:now+Math.min(Math.max(wait,minFloor),QUOTA_MAX_WAIT_MS),
    pollMs,
    resetAt:reset||null,
    tries:tries+1,
    known:!!reset
  };
}

const ENGINE_QUOTA_META={
  claude:{name:'Claude Code',shortName:'Claude'},
  codex:{name:'Codex',shortName:'Codex'},
  gemini:{name:'Antigravity',shortName:'Antigravity'},
  opencode:{name:'OpenCode',shortName:'OpenCode'}
};
const TRACKED_QUOTA_ENGINES=['claude','codex','gemini'];

function cloneWin(w){
  if(!w||!Number.isFinite(w.usedPercent))return null;
  const out={usedPercent:Math.min(100,Math.max(0,Number(w.usedPercent)))};
  if(Number.isFinite(w.windowDurationMins))out.windowDurationMins=Number(w.windowDurationMins);
  if(Number.isFinite(w.resetsAt))out.resetsAt=Number(w.resetsAt);
  if(Number.isFinite(w.observedAt))out.observedAt=Number(w.observedAt);
  return out;
}

function cloneQuotaSnapshot(q){
  if(!q||typeof q!=='object')return null;
  const out={};
  const p=cloneWin(q.primary),s=cloneWin(q.secondary);
  if(p)out.primary=p;
  if(s)out.secondary=s;
  if(Array.isArray(q.groups)&&q.groups.length){
    const groups=[];
    for(const g of q.groups){
      if(!g||typeof g!=='object')continue;
      const gp=cloneWin(g.primary),gs=cloneWin(g.secondary);
      if(!gp&&!gs)continue;
      groups.push({
        id:String(g.id||'grup'),
        name:String(g.name||g.shortName||g.id||'Grup'),
        shortName:String(g.shortName||g.name||g.id||'Grup'),
        ...(gp?{primary:gp}:{}),
        ...(gs?{secondary:gs}:{})
      });
    }
    if(groups.length)out.groups=groups;
  }
  return Object.keys(out).length?out:null;
}

function newerWin(a,b){
  const ca=cloneWin(a),cb=cloneWin(b);
  if(!ca)return cb;
  if(!cb)return ca;
  const ta=ca.observedAt||0,tb=cb.observedAt||0;
  return tb>=ta?cb:ca;
}

function mergeQuotaWindows(base,obs){
  const b=cloneQuotaSnapshot(base)||{},o=cloneQuotaSnapshot(obs)||{};
  const out={};
  const p=newerWin(b.primary,o.primary),s=newerWin(b.secondary,o.secondary);
  if(p)out.primary=p;
  if(s)out.secondary=s;
  if(b.groups?.length)out.groups=b.groups;
  else if(o.groups?.length)out.groups=o.groups;
  return Object.keys(out).length?out:null;
}

function detectWindowReset(beforeWin,afterWin,endedAt){
  if(!beforeWin||!afterWin)return false;
  if(Number.isFinite(beforeWin.resetsAt)&&Number.isFinite(afterWin.resetsAt)&&afterWin.resetsAt>beforeWin.resetsAt+120)return true;
  if(Number.isFinite(beforeWin.resetsAt)&&beforeWin.resetsAt*1000<=endedAt)return true;
  if(afterWin.usedPercent<beforeWin.usedPercent-0.5)return true;
  return false;
}

function makeWindowEntry(key,label,shortLabel,beforeWin,afterWin,endedAt){
  if(!beforeWin&&!afterWin)return null;
  const before=beforeWin?Math.round(beforeWin.usedPercent):null;
  const after=afterWin?Math.round(afterWin.usedPercent):before;
  if(after===null)return null;
  const reset=Boolean(beforeWin&&afterWin&&detectWindowReset(beforeWin,afterWin,endedAt));
  const delta=before!==null?(reset?after-before:Math.max(0,after-before)):null;
  const resetsAt=Number.isFinite(afterWin?.resetsAt)?afterWin.resetsAt:(Number.isFinite(beforeWin?.resetsAt)?beforeWin.resetsAt:null);
  return {key,label,shortLabel,before,after,delta,reset,resetsAt};
}

function modelGroupId(model){
  const m=String(model||'').toLowerCase();
  if(!m)return '';
  if(/claude|gpt|openai|o[134]/i.test(m))return 'claude-gpt';
  if(/argon/i.test(m))return 'argon';
  if(/gemini/i.test(m))return 'gemini';
  return '';
}

function buildEngineWindows(engine,beforeQ,afterQ,models,endedAt){
  if(engine==='gemini'&&(afterQ?.groups?.length||beforeQ?.groups?.length)){
    const bMap=new Map((beforeQ?.groups||[]).map(g=>[g.id,g]));
    const aMap=new Map((afterQ?.groups||[]).map(g=>[g.id,g]));
    const allIds=[...new Set([...aMap.keys(),...bMap.keys()])];
    const targetIds=new Set(models.map(modelGroupId).filter(Boolean));
    const chosen=[];
    for(const gid of allIds){
      const bg=bMap.get(gid),ag=aMap.get(gid);
      const changed=['primary','secondary'].some(k=>{
        const bw=bg?.[k],aw=ag?.[k];
        if(!bw||!aw)return false;
        return Math.round(aw.usedPercent)!==Math.round(bw.usedPercent)||detectWindowReset(bw,aw,endedAt);
      });
      if(targetIds.has(gid)||changed)chosen.push(gid);
    }
    if(!chosen.length){
      const fallback=allIds.includes('gemini')?'gemini':allIds[0];
      if(fallback)chosen.push(fallback);
    }
    const multi=chosen.length>1;
    const wins=[];
    for(const gid of chosen){
      const bg=bMap.get(gid),ag=aMap.get(gid);
      const prefix=multi?(ag?.shortName||bg?.shortName||gid)+' · ':'';
      const w5=makeWindowEntry(gid+':primary',prefix+'5 saat',prefix+'5s',bg?.primary,ag?.primary,endedAt);
      const w7=makeWindowEntry(gid+':secondary',prefix+'Haftalık',prefix+'7g',bg?.secondary,ag?.secondary,endedAt);
      if(w5)wins.push(w5);
      if(w7)wins.push(w7);
    }
    if(wins.length)return wins;
  }
  const wins=[];
  const w5=makeWindowEntry('primary','5 saat','5s',beforeQ?.primary,afterQ?.primary,endedAt);
  const w7=makeWindowEntry('secondary','Haftalık','7g',beforeQ?.secondary,afterQ?.secondary,endedAt);
  if(w5)wins.push(w5);
  if(w7)wins.push(w7);
  return wins;
}

function buildQuotaReport({beforeByEngine={},afterByEngine={},usedEntries=[],startedAt=Date.now(),endedAt=Date.now(),mode='normal'}={}){
  const byEngine=new Map();
  for(const raw of usedEntries||[]){
    const eng=typeof raw==='string'?raw:raw?.engine;
    if(!eng)continue;
    if(!byEngine.has(eng))byEngine.set(eng,new Set());
    const model=typeof raw==='object'?raw?.model:'';
    if(model)byEngine.get(eng).add(String(model));
  }
  const enginesOut=[];
  for(const [eng,modelSet] of byEngine.entries()){
    const beforeQ=cloneQuotaSnapshot(beforeByEngine[eng]);
    const afterQ=cloneQuotaSnapshot(afterByEngine[eng]);
    const windows=buildEngineWindows(eng,beforeQ,afterQ,[...modelSet],endedAt);
    if(!windows.length)continue;
    const meta=ENGINE_QUOTA_META[eng]||{name:eng,shortName:eng};
    enginesOut.push({engine:eng,name:meta.name,shortName:meta.shortName,windows});
  }
  if(!enginesOut.length)return null;
  return {startedAt,endedAt,mode,engines:enginesOut};
}

function createQuotaTracker({getQuota,refreshQuota,now=()=>Date.now(),fastWaitMs=900}={}){
  const active=new WeakMap();
  return {
    begin(turnObj,candidateEngines=[]){
      if(!turnObj||typeof turnObj!=='object')return;
      const list=[...new Set((candidateEngines&&candidateEngines.length?candidateEngines:TRACKED_QUOTA_ENGINES).filter(Boolean))];
      const entry={startedAt:now(),before:{},done:false};
      for(const eng of list){
        const cur=cloneQuotaSnapshot(getQuota?.(eng));
        if(cur)entry.before[eng]=cur;
        else if(typeof refreshQuota==='function'&&TRACKED_QUOTA_ENGINES.includes(eng)){
          void Promise.resolve(refreshQuota(eng,{force:false})).then(q=>{
            if(!entry.done&&!entry.before[eng]){
              const snap=cloneQuotaSnapshot(q||getQuota?.(eng));
              if(snap)entry.before[eng]=snap;
            }
          }).catch(()=>{});
        }
      }
      active.set(turnObj,entry);
    },
    async finish(turnObj,usedEntries=[],{mode='normal',onUpdate}={}){
      if(!turnObj||typeof turnObj!=='object')return null;
      const entry=active.get(turnObj);
      active.delete(turnObj);
      if(entry)entry.done=true;
      const startedAt=entry?.startedAt||now();
      const endedAt=now();
      const beforeByEngine=entry?.before||{};
      const usedEngines=[...new Set((usedEntries||[]).map(x=>typeof x==='string'?x:x?.engine).filter(Boolean))];
      if(!usedEngines.length)return null;

      const buildNow=()=>{
        const afterByEngine={};
        for(const eng of usedEngines){
          const snap=cloneQuotaSnapshot(getQuota?.(eng));
          if(snap)afterByEngine[eng]=snap;
        }
        const rep=buildQuotaReport({beforeByEngine,afterByEngine,usedEntries,startedAt,endedAt,mode});
        if(rep)turnObj.quotaReport=rep;
        return rep;
      };

      const fetchList=typeof refreshQuota==='function'
        ?usedEngines.filter(eng=>TRACKED_QUOTA_ENGINES.includes(eng))
        :[];
      if(!fetchList.length)return buildNow();

      let settled=false;
      const refreshAll=Promise.all(fetchList.map(eng=>
        Promise.resolve(refreshQuota(eng,{force:true,minAgeMs:2500})).catch(()=>null)
      )).then(()=>{settled=true});

      if(fastWaitMs>0){
        let timer;
        await Promise.race([
          refreshAll,
          new Promise(res=>{timer=setTimeout(res,fastWaitMs);timer.unref?.()})
        ]);
        clearTimeout(timer);
      }

      const initial=buildNow();
      if(!settled){
        void refreshAll.then(()=>{
          const updated=buildNow();
          if(updated)onUpdate?.(updated);
        }).catch(()=>{});
      }
      return initial;
    }
  };
}

// Ekip görevi (main.cjs) ve normal sohbet (normal-chat.cjs) limit beklemesini buradan planlar:
// pencere birleştirme (yeni gözlem kazanır), bekleme süresi, durum kaydı ve kullanıcı metni tek yerde kalır.
const SHORT_WAIT_LABEL_MS=50*1000;
function planQuotaWait(message,{tries=0,engine='',stored,observed,pollMs,now=Date.now()}={}){
  const wait=nextWait(message,tries,now,mergeQuotaWindows(stored,observed)||undefined,{pollMs});
  if(!wait)return null;
  const when=wait.until-now>=SHORT_WAIT_LABEL_MS?'1 dakika sonra':'kısa süre sonra';
  return {
    tries:wait.tries,
    state:{until:wait.until,pollMs:wait.pollMs,resetAt:wait.resetAt,engine,known:wait.known,tries:wait.tries,checking:false},
    title:'Limit doldu · '+when+' kontrol edilecek (Kontrol #'+wait.tries+')'
  };
}


// Uygulama kapanıp açıldığında bekleyen kota devamını geri kurar.
// Yalnız sıfırlanma saati bilinen ve makul aralıktaki beklemeler geri gelir; süresi geçtiyse kısa gecikmeyle hemen denenir.
const RESTORE_DELAY_MS=5000,RESTORE_MAX_AHEAD_MS=7*DAY,RESTORE_MAX_STALE_MS=DAY;
function restoreQuotaWait(wait,now=Date.now()){
  if(!wait||typeof wait!=="object"||!wait.known)return null;
  const reset=Number(wait.resetAt),until=Number(wait.until);
  if(!Number.isFinite(reset)||!Number.isFinite(until))return null;
  if(reset-now>RESTORE_MAX_AHEAD_MS||now-reset>RESTORE_MAX_STALE_MS)return null;
  return {...wait,until:Math.max(until,now+RESTORE_DELAY_MS),checking:false,restored:true};
}

module.exports={
  quotaHit,resetAt,nextWait,planQuotaWait,restoreQuotaWait,
  MAX_QUOTA_RETRIES,QUOTA_POLL_MS,QUOTA_MARGIN_MS,QUOTA_FALLBACK_MS,QUOTA_MAX_WAIT_MS,
  cloneQuotaSnapshot,mergeQuotaWindows,detectWindowReset,buildQuotaReport,createQuotaTracker,TRACKED_QUOTA_ENGINES
};

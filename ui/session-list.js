// Sohbet oturum listesi: saf hesaplamalar (DOM yok) — testlerde de kullanılır.
export const CHAT_MODES=Object.freeze(['normal','individual','team']);
export const SESSION_FILTERS=Object.freeze(['all','active','done']);
export const GENERAL_NAME='Genel sohbet';
export const NORMAL_TARGET='__normal__';
const ACTIVE=new Set(['running','question','approval']);
const ATTENTION=new Set(['question','approval','done','error']);

const ENGINE_LABELS={codex:'Codex',claude:'Claude Code',gemini:'Antigravity',opencode:'OpenCode'};

export const sessionKey=(target,id)=>JSON.stringify([target,id||'']);
export const modeOf=(s,target)=>target===NORMAL_TARGET?'normal':(s?.teams||[]).some(t=>t.id===target)?'team':'individual';

const sessionOf=(s,m)=>m.session??s.tasks.find(t=>t.id===m.task)?.session??'';
const inAnyTeam=(s,agentId)=>(s?.teams||[]).some(t=>Array.isArray(t.members)&&t.members.includes(agentId));

function statusOf(s,tasks){
  const ids=new Set(tasks.map(t=>t.id));
  if(tasks.some(t=>s.running.includes(t.id)))return 'running';
  const open=s.decisions.filter(d=>ids.has(d.task));
  if(open.some(d=>d.status==='Yanıt bekleniyor'))return 'question';
  if(open.some(d=>d.status==='Onay bekliyor'))return 'approval';
  const last=tasks.at(-1);
  if(!last)return 'idle';
  if(last.error)return 'error';
  return last.status==='Bitti'?'done':'idle';
}

const LIVE_KIND_SHORT={
  'yazıyor':'Kod düzenliyor',
  'düzenleme':'Kod düzenliyor',
  'okuyor':'Dosya okuyor',
  'okuma':'Dosya okuyor',
  'arama':'Arıyor',
  'komut':'Komut çalıştırıyor',
  'test':'Test çalıştırıyor',
  'düşünüyor':'Düşünüyor',
  'düşünme':'Düşünüyor',
  'plan':'Plan hazırlıyor',
  'web':'Web arıyor'
};

function liveSummaryFor(s,target,tasks){
  const taskIds=new Set(tasks.map(t=>t.id));
  const active=Object.entries(s.busy||{}).filter(([,b])=>b&&taskIds.has(b.task));
  if(!active.length)return '';
  const team=(s.teams||[]).find(t=>t.id===target);
  const labelOf=agentId=>{
    const a=(s.agents||[]).find(x=>x.id===agentId);
    if(!a)return 'Ajan';
    if(team){
      const roleId=team.memberRoles?.[a.id]||a.role;
      const role=(s.roles||[]).find(r=>r.id===roleId);
      return role?.name||a.name;
    }
    return a.name;
  };
  if(active.length===1){
    const [agentId,b]=active[0];
    const live=s.live?.[agentId];
    const act=String(live?.focus||'').trim()||LIVE_KIND_SHORT[live?.kind]||String(b.stage||'Çalışıyor').trim();
    return `${labelOf(agentId)} · ${act.slice(0,36)}`;
  }
  const names=active.slice(0,2).map(([id])=>labelOf(id)).join(', ');
  const extra=active.length>2?` +${active.length-2}`:'';
  return `${names}${extra} · çalışıyor`;
}

function rowFor(s,target,entry,targetName,extra={}){
  const id=entry?.id||'';
  const tasks=s.tasks.filter(t=>t.target===target&&(t.session||'')===id);
  const messages=s.messages.filter(m=>m.target===target&&sessionOf(s,m)===id);
  const updated=Math.max(0,...messages.map(m=>m.time||0),...tasks.map(t=>t.created||0));
  const status=statusOf(s,tasks);
  const liveText=status==='running'?liveSummaryFor(s,target,tasks):'';
  return {key:sessionKey(target,id),target,id,name:entry?.name||GENERAL_NAME,targetName,pinned:!!entry?.pinned,
    status,liveText,updated,count:messages.length,stored:!!entry,...extra};
}

function normalRows(s){
  const running=new Set(s?.normalChatRunning||[]);
  return (s?.normalChats||[]).map(c=>{
    const last=(c.messages||[]).at(-1);
    const status=running.has(c.id)||last?.running?'running':last?.error?'error':last?.role==='assistant'?'done':'idle';
    const liveText=status==='running'
      ?(String(last?.liveFocus?.text||'').trim()||LIVE_KIND_SHORT[last?.liveStatus?.kind]||'Çalışıyor').slice(0,40)
      :'';
    const provider=ENGINE_LABELS[c.engine]||c.engine||'CLI';
    const targetName=provider+(c.model?' · '+c.model:'');
    return {
      key:sessionKey(NORMAL_TARGET,c.id),
      mode:'normal',
      target:NORMAL_TARGET,
      id:c.id,
      name:c.title||'Yeni sohbet',
      targetName,
      engine:c.engine,
      model:c.model||'',
      effort:c.effort||'',
      pinned:!!c.pinned,
      status,
      liveText,
      updated:Number(c.updatedAt)||Number(c.createdAt)||0,
      count:(c.messages||[]).length,
      stored:true
    };
  });
}

// Moddaki tüm oturumlar. 'all' seçilirse Normal CLI + Bireysel + Ekip tek birleşik listede döner.
export function sessionRows(s,mode='all',{current=null}={}){
  if(mode==='all'){
    const seen=new Set();
    const merged=[];
    for(const part of [normalRows(s),sessionRows(s,'team',{current}),sessionRows(s,'individual',{current})]){
      for(const r of part){if(!seen.has(r.key)){seen.add(r.key);merged.push(r)}}
    }
    return merged;
  }
  if(mode==='normal')return normalRows(s);
  const targets=(mode==='team'?s.teams:s.agents).map(t=>[t.id,t.name]);
  const rows=[];
  const sessions=s.sessions||[];
  for(const [target,name] of targets){
    const isTeamAgent=mode==='individual'&&inAnyTeam(s,target);
    const general=rowFor(s,target,null,name,{mode});
    const stored=sessions.find(v=>v.target===target&&v.id==='');
    const base=stored?rowFor(s,target,stored,name,{mode}):general;
    const hasActivity=stored||base.count||base.updated||current===base.key;
    // Takım üyesi tek kimlik taşır: bireysel listede yeni boş kopya olarak görünmez; yalnız geçmiş kaydı varsa korunur.
    if(hasActivity&&(!isTeamAgent||base.count>0||current===base.key))rows.push(base);
    for(const entry of sessions.filter(v=>v.target===target&&v.id)){
      const r=rowFor(s,target,entry,name,{mode});
      if(!isTeamAgent||r.count>0||current===r.key)rows.push(r);
    }
  }
  return rows;
}

const matches=(row,query)=>!query||(row.name+' '+row.targetName).toLocaleLowerCase('tr-TR').includes(query.toLocaleLowerCase('tr-TR').trim());
const passes=(row,filter)=>filter==='active'?ACTIVE.has(row.status):filter==='done'?row.status==='done'||row.status==='error':true;

export function visibleRows(rows,{query='',filter='all'}={}){
  return rows.filter(r=>matches(r,query)&&passes(r,filter))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updated-a.updated||a.name.localeCompare(b.name,'tr'));
}

export function groupVisibleRows(shown,groups=[],groupMap={},options={}){
  const list=Array.isArray(groups)?groups:[];
  const map=groupMap&&typeof groupMap==='object'?groupMap:{};
  const validGroupIds=new Set(list.map(g=>g.id));
  const buckets=new Map(list.map(g=>[g.id,[]]));
  const ungrouped=[];
  for(const row of shown){
    const gid=map[row.key];
    if(gid&&validGroupIds.has(gid))buckets.get(gid).push(row);
    else ungrouped.push(row);
  }
  const searching=Boolean(options?.searching);
  const grouped=list
    .map(group=>({group,rows:buckets.get(group.id)||[]}))
    .filter(item=>!searching||item.rows.length>0);
  return {grouped,ungrouped};
}

// Okunmamış rozeti: dikkat isteyen durum + görülmemiş güncelleme, açık oturum hariç.
export function unreadOf(row,seen,current){
  if(row.key===current||!ATTENTION.has(row.status))return '';
  return row.updated>(seen[row.key]||0)?row.status:'';
}

// Görev kartından ilgili sohbet oturumuna ve kullanıcının ilk görev mesajına güvenli yönlendirme.
export function resolveTaskChatTarget(s,task){
  if(!s||!task)return {exists:false,deleted:false,reason:''};
  const norm=v=>String(v||'').replace(/\s+/g,' ').trim();
  if(task.normalChatId){
    const nc=(s.normalChats||[]).find(c=>c.id===task.normalChatId);
    if(!nc)return {exists:false,deleted:true,reason:'Oturum silinmiştir.'};
    const msgs=Array.isArray(nc.messages)?nc.messages:[];
    let idx=msgs.findIndex(m=>m&&m.role==='user'&&m.kanbanTaskId===task.id);
    if(idx<0){
      const desc=norm(task.description);
      const title=norm(task.title);
      idx=msgs.findIndex(m=>m&&m.role==='user'&&(norm(m.text)===desc||(title&&norm(m.text)===title)));
    }
    const anchorId=idx>=0?'turn-'+String(msgs[idx].id||idx):'';
    return {exists:true,deleted:false,target:NORMAL_TARGET,sessionId:nc.id,anchorId};
  }
  if(task.target){
    const hasTarget=(s.agents||[]).some(a=>a.id===task.target)||(s.teams||[]).some(t=>t.id===task.target);
    if(!hasTarget)return {exists:false,deleted:true,reason:'Oturum silinmiştir.'};
    const sid=task.session||'';
    if(sid&&!(s.sessions||[]).some(v=>v.id===sid&&v.target===task.target)){
      return {exists:false,deleted:true,reason:'Oturum silinmiştir.'};
    }
    const scoped=(s.messages||[]).filter(m=>m.target===task.target&&sessionOf(s,m)===sid);
    const idx=scoped.findIndex(m=>m&&m.who==='user'&&m.task===task.id);
    const anchorId=idx>=0?'turn-'+String(scoped[idx].id||scoped[idx].task||idx):'';
    return {exists:true,deleted:false,target:task.target,sessionId:sid,anchorId};
  }
  return {exists:false,deleted:false,reason:''};
}

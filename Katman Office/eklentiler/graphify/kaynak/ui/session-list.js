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

function rowFor(s,target,entry,targetName,extra={}){
  const id=entry?.id||'';
  const tasks=s.tasks.filter(t=>t.target===target&&(t.session||'')===id);
  const messages=s.messages.filter(m=>m.target===target&&sessionOf(s,m)===id);
  const updated=Math.max(0,...messages.map(m=>m.time||0),...tasks.map(t=>t.created||0));
  return {key:sessionKey(target,id),target,id,name:entry?.name||GENERAL_NAME,targetName,pinned:!!entry?.pinned,
    status:statusOf(s,tasks),updated,count:messages.length,stored:!!entry,...extra};
}

function normalRows(s){
  const running=new Set(s?.normalChatRunning||[]);
  return (s?.normalChats||[]).map(c=>{
    const last=(c.messages||[]).at(-1);
    const status=running.has(c.id)||last?.running?'running':last?.error?'error':last?.role==='assistant'?'done':'idle';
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

// Okunmamış rozeti: dikkat isteyen durum + görülmemiş güncelleme, açık oturum hariç.
export function unreadOf(row,seen,current){
  if(row.key===current||!ATTENTION.has(row.status))return '';
  return row.updated>(seen[row.key]||0)?row.status:'';
}

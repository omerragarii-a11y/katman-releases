// Bağlam ve Ortam Denetçisi: Normal CLI, Bireysel Ajan ve Ekip sohbetleri için bağlam dağılımı, MCP bağlayıcıları ve arka plan işleri.
import {esc,icon,avatar,mark,registry,memberDisplay,teamOf} from './shared.js';

const CHARS_PER_TOKEN=3.8;
const BUFFER_RATIO=0.033;

export function contextWindowFor(engine='',model=''){
  const m=String(model||'').toLowerCase();
  const e=String(engine||'').toLowerCase();
  if(/\[1m\]|1m\b/.test(m))return 1_000_000;
  if(e==='antigravity'||e==='gemini'||/gemini/.test(m))return 1_000_000;
  if(e==='claude'||/claude/.test(m)){
    if(/4[-.]6|4\.6|sonnet-4-6|opus-4-6/.test(m))return 1_000_000;
    return 200_000;
  }
  if(e==='codex'||/codex|gpt-5|o3|o4/.test(m)){
    if(/gpt-5\.[34]|5\.4/.test(m))return 400_000;
    return 272_000;
  }
  return 200_000;
}

export function fmtTokens(n){
  const v=Math.max(0,Math.round(Number(n)||0));
  if(v>=1_000_000){
    const m=v/1_000_000;
    return (m%1===0?m.toFixed(0):m.toFixed(1))+'M';
  }
  if(v>=1000){
    const k=v/1000;
    return (k>=100?k.toFixed(0):k.toFixed(1))+'K';
  }
  return String(v);
}

export function fmtPct(ratio){
  const p=Math.max(0,Math.min(100,(Number(ratio)||0)*100));
  if(p===0)return '0%';
  if(p<0.1)return '<0.1%';
  return (p>=10?p.toFixed(1):p.toFixed(1))+'%';
}

function estimateTextTokens(text){
  const len=String(text||'').length;
  return len?Math.ceil(len/CHARS_PER_TOKEN):0;
}

function extractUsageTokens(usage){
  if(!usage||typeof usage!=='object')return 0;
  const input=Number(usage.input_tokens??usage.input??usage.prompt_tokens??usage.promptTokens??0)||0;
  const cacheRead=Number(usage.cache_read_input_tokens??usage.cached_input_tokens??usage.cache?.read??0)||0;
  const cacheWrite=Number(usage.cache_creation_input_tokens??usage.cache?.write??0)||0;
  const output=Number(usage.output_tokens??usage.output??usage.completion_tokens??usage.completionTokens??0)||0;
  const sum=input+cacheRead+cacheWrite+output;
  if(sum>0)return sum;
  return Number(usage.total_tokens??usage.total??usage.totalTokens??0)||0;
}

function cleanMcpLabel(name){
  const s=String(name||'').replace(/^katman_/,'').replace(/[-_]+/g,' ').trim();
  return s?s.charAt(0).toUpperCase()+s.slice(1):'MCP';
}

function resolveCapabilities(s,engine,disabledList=[]){
  const info=s?.engines?.[engine]||{};
  const disabled=new Set(disabledList||[]);
  const rawMcp=[...(info.mcp||[])];
  for(const extra of (s?.memoryMcp||[])){
    if(extra?.name&&!rawMcp.includes(extra.name))rawMcp.push(extra.name);
  }
  const mcp=rawMcp.map(name=>({name,label:cleanMcpLabel(name),active:!disabled.has('mcp:'+name)&&!disabled.has(name)}));
  const skills=(info.skills||[]).map(sk=>{
    const name=typeof sk==='string'?sk:sk?.name||'';
    return {name,file:sk?.file||'',active:!disabled.has('skill:'+name)&&!disabled.has(name)};
  }).filter(x=>x.name);
  const plugins=(info.plugins||[]).map(name=>({name,active:!disabled.has('plugin:'+name)&&!disabled.has(name)}));
  return {info,mcp,skills,plugins};
}

export function computeContextSnapshot(s,opts={}){
  const {mode='normal',chat=null,target='',session='',selectedMember=''}=opts;
  const project=s?.project||'';
  const projectName=s?.projects?.find(p=>p.folder===project)?.name||project.split(/[\\/]/).filter(Boolean).at(-1)||'Proje';

  let engine='claude',model='',effort='',accessLabel='Kodlama',worktree=null,nativeId='';
  let disabledList=[],instructionText='',rolePromptText='',messagesText='',attachedFiles=[],attachedFolders=[];
  let reportedContextTokens=0,lastUpdatedAt=0,completedTurns=0,activeRuns=[];
  let team=null,members=[],focusAgent=null,customAgentsCount=0;

  if(mode==='normal'&&chat){
    engine=chat.engine||'claude';
    model=chat.model||'';
    effort=chat.effort||'';
    accessLabel={read:'Salt okunur',write:'Kodlama',full:'Tam erişim'}[chat.cliMode||'write']||'Kodlama';
    worktree=chat.worktree||null;
    nativeId=chat.nativeSessionId||'';
    instructionText=chat.instruction||'';
    const msgs=chat.messages||[];
    messagesText=msgs.map(m=>String(m.text||'')).join('\n');
    attachedFiles=msgs.flatMap(m=>m.files||[]);
    attachedFolders=[...new Set(msgs.flatMap(m=>m.folders||[]))];
    const doneReplies=msgs.filter(m=>m.role==='assistant'&&!m.running);
    completedTurns=doneReplies.length;
    const lastWithUsage=[...msgs].reverse().find(m=>m.role==='assistant'&&(extractUsageTokens(m.usage)>0||m.tokens>0));
    reportedContextTokens=lastWithUsage?(extractUsageTokens(lastWithUsage.usage)||Number(lastWithUsage.tokens)||0):0;
    lastUpdatedAt=msgs.at(-1)?.time||chat.updatedAt||0;
    if((s.normalChatRunning||[]).includes(chat.id)){
      const live=msgs.findLast(m=>m.role==='assistant'&&m.running);
      activeRuns.push({
        label:live?.liveFocus?.text||live?.liveStatus?.text||'CLI yanıtı hazırlanıyor',
        since:live?.liveStatus?.since||live?.time||Date.now()
      });
    }
  }else{
    team=s?.teams?.find(t=>t.id===target)||null;
    const person=s?.agents?.find(a=>a.id===target)||null;
    members=team?team.members.map(id=>s.agents.find(a=>a.id===id)).filter(Boolean):(person?[person]:[]);
    focusAgent=team
      ?(selectedMember?members.find(m=>m.id===selectedMember):null)||members.find(m=>m.id===team.lead)||members[0]||null
      :person;
    engine=focusAgent?.engine||'claude';
    model=focusAgent?.model||'';
    effort=focusAgent?.effort||'';
    disabledList=focusAgent?.disabled||[];
    const curSess=s?.sessions?.find(v=>v.id===session&&v.target===target);
    worktree=curSess?.worktree||null;
    instructionText=curSess?.instruction||'';
    const roleObj=focusAgent?s?.roles?.find(r=>r.id===focusAgent.role):null;
    rolePromptText=[roleObj?.prompt||'',focusAgent?.instructions||''].filter(Boolean).join('\n');
    accessLabel=focusAgent?.access==='full'?'Tam erişim':focusAgent?.access==='read'?'Salt okunur':'Kodlama';
    const nativeEntries=Object.entries(s?.nativeSessions||{}).filter(([k])=>{
      try{const [owner,sess]=JSON.parse(k);return (owner===target||owner===focusAgent?.id)&&sess===(session||'')}catch{return false}
    });
    nativeId=nativeEntries[0]?.[1]||'';

    const scopedMsgs=(s?.messages||[]).filter(m=>m.target===target&&((m.session??'')===(session||'')));
    const scopedTasks=(s?.tasks||[]).filter(t=>t.target===target&&!t.queued&&(t.session||'')===(session||''));
    messagesText=scopedMsgs.map(m=>String(m.text||'')).join('\n');
    attachedFiles=scopedTasks.flatMap(t=>t.files||[]);
    attachedFolders=[...new Set(scopedTasks.flatMap(t=>t.folders||[]))];
    const metrics=scopedTasks.flatMap(t=>t.metrics||[]);
    const filteredMetrics=team&&selectedMember?metrics.filter(m=>m.agent===selectedMember):metrics;
    completedTurns=filteredMetrics.length||scopedTasks.filter(t=>t.status==='Bitti').length;
    if(team&&!selectedMember){
      reportedContextTokens=filteredMetrics.reduce((sum,m)=>sum+(Number(m.tokens)||0),0);
    }else{
      const lastM=filteredMetrics.at(-1);
      reportedContextTokens=lastM?Number(lastM.tokens)||0:0;
    }
    lastUpdatedAt=scopedMsgs.at(-1)?.time||scopedTasks.at(-1)?.created||0;
    customAgentsCount=(s?.agents||[]).filter(a=>a.enabled).length;
    for(const m of members){
      const b=s?.busy?.[m.id];
      if(b)activeRuns.push({label:(team?m.name+': ':'')+(b.activity||b.stage||'Çalışıyor'),since:b.since||Date.now()});
    }
  }

  for(const term of (s?.terminals||[])){
    if(!term.closed&&term.working)activeRuns.push({label:'Terminal · '+(term.label||term.engine||'Kabuk'),since:term.workSince||term.startedAt||Date.now()});
  }

  const caps=resolveCapabilities(s,engine,disabledList);
  const activeMcp=caps.mcp.filter(m=>m.active);
  const activeSkills=caps.skills.filter(sk=>sk.active);
  const activePlugins=caps.plugins.filter(p=>p.active);
  const windowSize=contextWindowFor(engine,model);

  // Kategori bazlı bağlam kırılımı (gerçek telemetri + yapılandırma ağırlıkları)
  const memoryNotes=(s?.notes||[]).filter(n=>n?.text||n?.body);
  const memoryTokens=memoryNotes.reduce((sum,n)=>sum+estimateTextTokens(n.text||n.body||''),0)+(s?.autoIndexes?.length?s.autoIndexes.length*900:0)+1400;
  const sysPromptTokens=Math.max(1200,estimateTextTokens(instructionText)+estimateTextTokens(rolePromptText)+1200);
  const sysToolsTokens=engine==='antigravity'?6400:engine==='claude'?8200:5400;
  const mcpTokens=activeMcp.length*1850;
  const skillsTokens=Math.min(18000,activeSkills.length*220);
  const agentsTokens=customAgentsCount?Math.min(9000,customAgentsCount*420):0;
  const filesTokens=attachedFiles.length*650+attachedFolders.length*320;
  const estMessagesTokens=estimateTextTokens(messagesText);

  const overhead=mcpTokens+memoryTokens+sysPromptTokens+sysToolsTokens+skillsTokens+agentsTokens+filesTokens;
  // Gerçek CLI kullanımı bildirildiyse toplam kullanılan bağlamı ona yasla; mesaj payını gerçek değerden çıkar.
  const totalUsed=reportedContextTokens>0
    ?Math.min(windowSize,Math.max(reportedContextTokens,estMessagesTokens+Math.min(overhead,reportedContextTokens)))
    :Math.min(windowSize,estMessagesTokens+overhead);
  const messagesTokens=reportedContextTokens>0
    ?Math.max(estMessagesTokens,Math.max(0,totalUsed-overhead))
    :estMessagesTokens;

  const segments=[
    {id:'messages',label:'Mesajlar',tokens:messagesTokens,color:'#3b82f6'},
    {id:'mcp',label:'MCP araçları',tokens:mcpTokens,color:'#f97316',count:activeMcp.length},
    {id:'memory',label:'Hafıza dosyaları',tokens:memoryTokens,color:'#10b981',count:memoryNotes.length+(s?.autoIndexes?.length||0)},
    {id:'sysprompt',label:'Sistem talimatı',tokens:sysPromptTokens,color:'#eab308'},
    {id:'systools',label:'Sistem araçları',tokens:sysToolsTokens,color:'#94a3b8'},
    ...(agentsTokens?[{id:'agents',label:'Özel ajanlar',tokens:agentsTokens,color:'#38bdf8',count:customAgentsCount}]:[]),
    ...(skillsTokens?[{id:'skills',label:'Beceriler (Skills)',tokens:skillsTokens,color:'#a78bfa',count:activeSkills.length}]:[]),
    ...(filesTokens?[{id:'files',label:'Ekli bağlam',tokens:filesTokens,color:'#ec4899',count:attachedFiles.length+attachedFolders.length}]:[])
  ];

  const sumSegments=segments.reduce((n,seg)=>n+seg.tokens,0);
  const usedTokens=Math.min(windowSize,Math.max(totalUsed,sumSegments));
  const bufferTokens=Math.round(windowSize*BUFFER_RATIO);
  const freeTokens=Math.max(0,windowSize-usedTokens-bufferTokens);
  const usedRatio=windowSize>0?Math.min(1,usedTokens/windowSize):0;

  return {
    mode,
    project,
    projectName,
    engine,
    engineName:registry[engine]?.name||engine,
    model,
    effort,
    accessLabel,
    worktree,
    nativeId,
    team,
    members,
    focusAgent,
    selectedMember,
    windowSize,
    usedTokens,
    bufferTokens,
    freeTokens,
    usedRatio,
    usedPct:Math.round(usedRatio*100),
    reported:reportedContextTokens>0,
    segments,
    mcp:caps.mcp,
    activeMcp,
    skills:activeSkills,
    plugins:activePlugins,
    attachedFiles,
    attachedFolders,
    memoryNotes,
    activeRuns,
    completedTurns,
    lastUpdatedAt,
    quota:caps.info?.quota||null
  };
}

export function inspectorTabBar(activeTab='status',usedPct=0){
  const isCtx=activeTab==='context';
  return `<div class="insp-tabs" role="tablist" aria-label="Sağ panel sekmeleri">
    <button type="button" role="tab" class="insp-tab${!isCtx?' is-active':''}" data-action="inspectorTab" data-tab="status" aria-selected="${!isCtx}">${icon('activity')}<span>Durum</span></button>
    <button type="button" role="tab" class="insp-tab${isCtx?' is-active':''}" data-action="inspectorTab" data-tab="context" aria-selected="${isCtx}">${icon('layers')}<span>Bağlam</span><em class="insp-tab-pct">${usedPct}%</em></button>
  </div>`;
}

export function contextInspectorHtml(s,opts={}){
  const ctx=computeContextSnapshot(s,opts);
  const memberStrip=ctx.team&&ctx.members.length>1?`<div class="ctx-member-strip" role="group" aria-label="Üye bağlam seçimi">
    <button type="button" class="ctx-member-pill${!ctx.selectedMember?' is-active':''}" data-action="inspectorMember" data-member="">${icon('users')}<span>Ekip</span></button>
    ${ctx.members.map(m=>{
      const md=memberDisplay(s,m,ctx.team);
      const sub=computeContextSnapshot(s,{...opts,selectedMember:m.id});
      return `<button type="button" class="ctx-member-pill${ctx.selectedMember===m.id?' is-active':''}" data-action="inspectorMember" data-member="${esc(m.id)}" title="${esc(md.roleTop+' · '+md.nameBottom+' ('+registry[m.engine]?.name+')')}">${avatar(m)}<span>${esc(m.name)}</span><em>${sub.usedPct}%</em></button>`;
    }).join('')}
  </div>`:'';

  const barSegments=ctx.segments.filter(seg=>seg.tokens>0).map(seg=>{
    const pct=Math.max(0.6,(seg.tokens/ctx.windowSize)*100);
    return `<span class="ctx-bar-seg" style="width:${pct.toFixed(2)}%;background:${seg.color}" title="${esc(seg.label+': '+fmtTokens(seg.tokens)+' ('+fmtPct(seg.tokens/ctx.windowSize)+')')}"></span>`;
  }).join('');

  const rowsHtml=ctx.segments.map(seg=>`<div class="ctx-row">
    <span class="ctx-row-name"><i class="ctx-swatch" style="background:${seg.color}"></i><span>${esc(seg.label)}</span></span>
    <span class="ctx-row-val mono">${fmtTokens(seg.tokens)}</span>
    <span class="ctx-row-pct mono">${fmtPct(seg.tokens/ctx.windowSize)}</span>
  </div>`).join('');

  const detailRow=(label,count,items)=>{
    if(!count)return '';
    return `<details class="ctx-detail-row"><summary><span class="ctx-detail-lbl">${icon('chevron-right')}<span>${esc(label)}</span></span><span class="ctx-detail-cnt mono">${count}</span></summary><div class="ctx-detail-body">${items.map(it=>`<span class="ctx-detail-chip">${esc(it)}</span>`).join('')}</div></details>`;
  };

  const drilldowns=[
    detailRow('MCP araçları',ctx.activeMcp.length,ctx.activeMcp.map(m=>m.label)),
    detailRow('Beceriler (Skills)',ctx.skills.length,ctx.skills.slice(0,40).map(sk=>sk.name)),
    detailRow('Eklentiler',ctx.plugins.length,ctx.plugins.map(p=>p.name)),
    detailRow('Ekli dosyalar',ctx.attachedFiles.length+ctx.attachedFolders.length,[...ctx.attachedFiles.map(f=>f.name||f.path),...ctx.attachedFolders])
  ].filter(Boolean).join('');

  const visibleMcp=ctx.mcp.slice(0,5);
  const extraMcp=ctx.mcp.slice(5);
  const renderMcpRow=m=>`<div class="ctx-conn-row${m.active?'':' is-off'}">
    <span class="ctx-conn-ico">${icon('plug')}</span>
    <span class="ctx-conn-name" title="${esc(m.name)}">${esc(m.label)}</span>
    <span class="ctx-conn-state ${m.active?'is-on':'is-off'}">${m.active?'Bağlı':'Kapalı'}</span>
  </div>`;

  const connectorsHtml=ctx.mcp.length
    ?visibleMcp.map(renderMcpRow).join('')+(extraMcp.length?`<details class="ctx-more-conn"><summary>Daha fazla göster (${extraMcp.length})</summary>${extraMcp.map(renderMcpRow).join('')}</details>`:'')
    :`<div class="ctx-empty-note">Bu motor için yapılandırılmış MCP bağlayıcısı yok.</div>`;

  const updatedLabel=ctx.lastUpdatedAt
    ?new Date(ctx.lastUpdatedAt).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})
    :'Henüz tur yok';

  const bgHtml=`${ctx.activeRuns.map(r=>`<div class="ctx-bg-row is-live">${icon('terminal')}<span class="ctx-bg-lbl" title="${esc(r.label)}">${esc(r.label)}</span><time class="mono" data-since="${r.since}" data-compact-time="1">0 sn</time></div>`).join('')}
    <div class="ctx-bg-row is-done">${icon('circle-check')}<span>${ctx.completedTurns} tamamlanan tur</span></div>`;

  return `<div class="ctx-panel">
    ${memberStrip}
    <section class="ctx-section">
      <header class="ctx-sec-head"><h3>Ortam</h3></header>
      <div class="ctx-env-list">
        <div class="ctx-env-row">${icon('laptop')}<span>Bu bilgisayar</span><em>Yerel</em></div>
        <div class="ctx-env-row" title="${esc(ctx.project)}">${icon('folder-open')}<span>${esc(ctx.projectName)}</span>${ctx.worktree?`<em class="is-wt">⑂ ${esc(ctx.worktree.branch||'yalıtılmış')}</em>`:''}</div>
        <div class="ctx-env-row">${mark(ctx.engine)}<span>${esc(ctx.engineName)}${ctx.model?' · '+esc(ctx.model):''}</span></div>
        <div class="ctx-env-row">${icon('shield-check')}<span>${esc(ctx.accessLabel)}</span>${ctx.nativeId?`<em class="mono">${esc(ctx.nativeId.slice(0,10))}…</em>`:'<em>Yeni oturum</em>'}</div>
      </div>
    </section>

    <section class="ctx-section">
      <header class="ctx-sec-head">
        <h3>Bağlam</h3>
        <span class="ctx-source-tag" title="${ctx.reported?'Son CLI yanıtından gelen gerçek kullanım verisi':'Mesaj ve yüklü araçlardan hesaplanan tahmini bağlam'}">${ctx.reported?'Gerçek':'Tahmini'}</span>
      </header>
      <div class="ctx-usage-head">
        <strong>%${ctx.usedPct} kullanıldı</strong>
        <span class="mono">${fmtTokens(ctx.usedTokens)} / ${fmtTokens(ctx.windowSize)}</span>
      </div>
      <div class="ctx-meter" role="progressbar" aria-valuenow="${ctx.usedPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Bağlam doluluk oranı">
        ${barSegments}
      </div>
      <div class="ctx-rows">
        ${rowsHtml}
      </div>
      <div class="ctx-rows is-reserve">
        <div class="ctx-row is-muted">
          <span class="ctx-row-name"><i class="ctx-swatch is-buffer"></i><span>Otomatik sıkıştırma tamponu</span></span>
          <span class="ctx-row-val mono">${fmtTokens(ctx.bufferTokens)}</span>
          <span class="ctx-row-pct mono">${fmtPct(ctx.bufferTokens/ctx.windowSize)}</span>
        </div>
        <div class="ctx-row is-muted">
          <span class="ctx-row-name"><i class="ctx-swatch is-free"></i><span>Boş alan</span></span>
          <span class="ctx-row-val mono">${fmtTokens(ctx.freeTokens)}</span>
          <span class="ctx-row-pct mono">${fmtPct(ctx.freeTokens/ctx.windowSize)}</span>
        </div>
      </div>
      ${drilldowns?`<div class="ctx-drilldowns">${drilldowns}</div>`:''}
      <div class="ctx-foot-note">Son güncelleme: ${esc(updatedLabel)} · Tur bittiğinde yenilenir.</div>
    </section>

    <section class="ctx-section">
      <header class="ctx-sec-head"><h3>Bağlayıcılar (MCP)</h3><span class="ctx-sec-cnt mono">${ctx.activeMcp.length}/${ctx.mcp.length}</span></header>
      <div class="ctx-conn-list">${connectorsHtml}</div>
    </section>

    <section class="ctx-section">
      <header class="ctx-sec-head"><h3>Arka plan işleri</h3></header>
      <div class="ctx-bg-list">${bgHtml}</div>
    </section>
  </div>`;
}

// Normal CLI, Bireysel Ajan ve Ekip sohbetleri için oturum / ajan bazlı MCP, Beceri (Skill) ve Eklenti (Plugin) kontrol penceresi.
import {$,esc,icon,mark,avatar,registry,memberDisplay} from './shared.js';
import {modal} from './forms.js';

export function engineToolSupport(engine){
  if(engine==='claude')return {
    mcp:'individual',
    skills:'individual',
    skillsAll:true,
    plugins:'individual',
    pluginsAll:false,
    noDotMcpPlugins:false,
    note:''
  };
  if(engine==='codex')return {
    mcp:'individual',
    skills:'individual',
    skillsAll:false,
    plugins:'individual',
    pluginsAll:false,
    noDotMcpPlugins:true,
    note:'Codex, adında nokta (.) geçen MCP ve eklentileri oturum bazında kapatmayı desteklemez.'
  };
  if(engine==='opencode')return {
    mcp:'individual',
    skills:'individual',
    skillsAll:false,
    plugins:'group',
    pluginsAll:true,
    noDotMcpPlugins:false,
    note:'OpenCode eklentileri yalnızca toplu olarak açılıp kapatılabilir.'
  };
  if(engine==='gemini')return {
    mcp:'none',
    skills:'group',
    skillsAll:true,
    plugins:'none',
    pluginsAll:false,
    noDotMcpPlugins:false,
    note:'Antigravity CLI şu an yalnızca tüm becerileri toplu kapatmayı (--disable-slash-commands) destekler; tek tek MCP veya eklenti kapatma desteklenmez.'
  };
  return {mcp:'individual',skills:'individual',skillsAll:false,plugins:'individual',pluginsAll:false,noDotMcpPlugins:false,note:''};
}

export function collectEngineCapabilities(s,engine){
  const info=s?.engines?.[engine]||{};
  const mcp=[...new Set((info.mcp||[]).filter(x=>typeof x==='string'&&x.trim()))];
  const skills=(info.skills||[]).map(sk=>{
    if(typeof sk==='string')return {name:sk,file:''};
    return {name:String(sk?.name||''),file:String(sk?.file||'')};
  }).filter(x=>x.name);
  const plugins=[...new Set((info.plugins||[]).filter(x=>typeof x==='string'&&x.trim()))];
  return {mcp,skills,plugins};
}

export function isItemDisabled(disabledSet,kind,name){
  if(kind==='skills'&&(disabledSet.has('skills:*')||disabledSet.has('skill:*')))return true;
  if(kind==='plugins'&&(disabledSet.has('plugins:*')||disabledSet.has('plugin:*')))return true;
  if(disabledSet.has(kind+':'+name))return true;
  if(kind==='skills'&&disabledSet.has('skill:'+name))return true;
  if(kind==='plugins'&&disabledSet.has('plugin:'+name))return true;
  return false;
}

export function countDisabledTools(s,engine,disabled=[]){
  const list=Array.isArray(disabled)?disabled:[];
  if(!list.length)return 0;
  const set=new Set(list);
  const sup=engineToolSupport(engine);
  const caps=collectEngineCapabilities(s,engine);
  let total=0;
  if(sup.mcp==='individual'){
    for(const n of caps.mcp)if(isItemDisabled(set,'mcp',n))total++;
  }
  if(sup.skills==='individual'||sup.skills==='group'){
    if(set.has('skills:*')||set.has('skill:*'))total+=caps.skills.length||1;
    else if(sup.skills==='individual'){
      for(const sk of caps.skills)if(isItemDisabled(set,'skills',sk.name))total++;
    }
  }
  if(sup.plugins==='individual'){
    for(const p of caps.plugins)if(isItemDisabled(set,'plugins',p))total++;
  }else if(sup.plugins==='group'){
    if(set.has('plugins:*')||set.has('plugin:*'))total+=caps.plugins.length||1;
  }
  return total;
}

// Kod grafiği/bağlam tasarruf MCP'leri (codegraph, graft, codebase-memory, context-mode, token-savior) yalın profilde korunur.
const HEAVY_SPECIAL_MCPS=new Set(['rea','testsprite','node_repl','unitymcp','stitch','blender','blockbench']);

// Bağlam kapsamı ve alt ajan kota koruması: üç modda da aynı belirteçler.
export const CONTEXT_USER_OFF='context:user';
export const SUBAGENTS_OFF='subagents:off';
export const LAZY_MCP_ON='mcp:lazy';
function contextScopeHtml(engine,disabledSet){
  const supported=engine==='claude',on=supported&&disabledSet.has(CONTEXT_USER_OFF);
  const subOff=supported&&disabledSet.has(SUBAGENTS_OFF);
  const lazyOn=supported&&disabledSet.has(LAZY_MCP_ON);
  const note=supported
    ?'Kullanıcı düzeyindeki CLAUDE.md, eklenti ve izin ayarları yüklenmez. Uyarı: Kod araçlarını kullanıcı düzeyine (~/.claude) kurduysan bunu kapalı bırak; açıkken yalnızca tasarruf hook\'ları ve bütçe sınırları korunur.'
    :'Bu motor kullanıcı düzeyi talimatları her zaman yükler; rol tanımlı ajanlarda "proje bağlamı, kimlik değil" çerçevesi uygulanır.';
  return `<label class="ctm-group-toggle${on?' is-off':''}${supported?'':' is-locked'}">
    <input type="checkbox" data-ctm-wildcard="${CONTEXT_USER_OFF}" ${on?'checked':''} ${supported?'':'disabled'}>
    <span><b>Yalnız proje bağlamı</b><small>${esc(note)}</small></span>
  </label>${supported?`<label class="ctm-group-toggle${subOff?' is-off':''}">
    <input type="checkbox" data-ctm-wildcard="${SUBAGENTS_OFF}" ${subOff?'checked':''}>
    <span><b>Alt ajanları kapat (kota koruma)</b><small>Claude normal sohbette Agent/Task ile paralel alt ajan başlatamaz; ani kota ve bağlam patlamasını önler.</small></span>
  </label><label class="ctm-group-toggle${lazyOn?' is-on':''}">
    <input type="checkbox" data-ctm-wildcard="${LAZY_MCP_ON}" ${lazyOn?'checked':''}>
    <span><b>Lazy MCP Proxy (0 ms şema önbelleği)</b><small>MCP sunucularını oturum başında değil yalnızca ilk araç çağrısında başlatır; 3 dk boşta kalınca kapatır.</small></span>
  </label>`:''}`;
}
// Yalın kodlama profili: en fazla 1 kod grafiği MCP'si bırakır, ağır/alakasız MCP'leri kapatır.
export function computeLeanDisabled(engine,caps={mcp:[],skills:[],plugins:[]}){
  const sup=engineToolSupport(engine);
  const out=new Set();
  if(sup.mcp==='individual'){
    for(const name of caps.mcp||[]){
      if(sup.noDotMcpPlugins&&name.includes('.'))continue;
      if(HEAVY_SPECIAL_MCPS.has(name.toLowerCase()))out.add('mcp:'+name);
    }
  }
  return [...out];
}

function cleanLabel(name){
  const str=String(name||'').replace(/^katman_/,'').replace(/[-_]+/g,' ').trim();
  return str?str.charAt(0).toUpperCase()+str.slice(1):String(name||'');
}

export function buildToolsModalHtml({s,mode='normal',engine='claude',disabled=[],running=false,members=[],selectedMemberId='',team=null,tab='mcp',query='',saveAsDefault=false}){
  const sup=engineToolSupport(engine);
  const caps=collectEngineCapabilities(s,engine);
  const disabledSet=new Set(disabled||[]);
  const engName=registry[engine]?.name||engine;
  const q=String(query||'').trim().toLocaleLowerCase('tr-TR');

  const mcpActive=sup.mcp==='none'?caps.mcp.length:caps.mcp.filter(n=>!isItemDisabled(disabledSet,'mcp',n)).length;
  const skillsAllOff=disabledSet.has('skills:*')||disabledSet.has('skill:*');
  const skillsActive=skillsAllOff?0:(sup.skills==='individual'?caps.skills.filter(sk=>!isItemDisabled(disabledSet,'skills',sk.name)).length:caps.skills.length);
  const pluginsAllOff=disabledSet.has('plugins:*')||disabledSet.has('plugin:*');
  const pluginsActive=sup.plugins==='none'?caps.plugins.length:(pluginsAllOff?0:(sup.plugins==='individual'?caps.plugins.filter(p=>!isItemDisabled(disabledSet,'plugins',p)).length:caps.plugins.length));

  const memberStrip=(mode==='team'||mode==='council')&&members.length>1?`<div class="ctm-members" role="tablist" aria-label="${mode==='council'?'Konsey motoru seç':'Takım üyesi seç'}">
    ${members.map(m=>{
      const cnt=countDisabledTools(s,m.engine,m._draftDisabled??m.disabled);
      if(mode==='council'){
        return `<button type="button" class="ctm-member-btn${m.id===selectedMemberId?' is-active':''}" data-ctm-member="${esc(m.id)}" title="${esc(m.name+' · '+(registry[m.engine]?.name||m.engine))}">
          ${mark(m.engine)}
          <span class="ctm-member-copy"><b>${esc(m.name)}</b><small>${esc(registry[m.engine]?.name||m.engine)}</small></span>
          ${cnt?`<em class="ctm-member-cnt">${cnt} kapalı</em>`:''}
        </button>`;
      }
      const md=memberDisplay(s,m,team);
      return `<button type="button" class="ctm-member-btn${m.id===selectedMemberId?' is-active':''}" data-ctm-member="${esc(m.id)}" title="${esc(md.roleTop+' · '+md.nameBottom)}">
        ${avatar(m)}
        <span class="ctm-member-copy"><b>${esc(m.name)}</b><small>${esc(registry[m.engine]?.name||m.engine)}</small></span>
        ${cnt?`<em class="ctm-member-cnt">${cnt} kapalı</em>`:''}
      </button>`;
    }).join('')}
  </div>`:'';

  const tabs=[
    ['mcp','MCP sunucuları',`${mcpActive}/${caps.mcp.length}`,'plug'],
    ['skills','Beceriler (Skills)',`${skillsActive}/${caps.skills.length}`,'sparkles'],
    ['plugins','Eklentiler',`${pluginsActive}/${caps.plugins.length}`,'blocks']
  ];

  let bodyHtml='';
  if(tab==='mcp'){
    if(sup.mcp==='none'){
      bodyHtml=`<div class="ctm-notice is-warn">${icon('info')}<span>${esc(sup.note)}</span></div>`
        +(caps.mcp.length?`<div class="ctm-list is-readonly">${caps.mcp.map(n=>`<div class="ctm-row is-locked"><span class="ctm-row-main"><b>${esc(cleanLabel(n))}</b><small class="mono">${esc(n)}</small></span><span class="ctm-lock-tag">CLI sabit</span></div>`).join('')}</div>`:`<div class="ctm-empty">Bu motor için yapılandırılmış MCP sunucusu bulunamadı.</div>`);
    }else if(!caps.mcp.length){
      bodyHtml=`<div class="ctm-empty">Bu motor için yapılandırılmış MCP sunucusu bulunamadı.</div>`;
    }else{
      const filtered=caps.mcp.filter(n=>!q||n.toLocaleLowerCase('tr-TR').includes(q)||cleanLabel(n).toLocaleLowerCase('tr-TR').includes(q));
      bodyHtml=`<div class="ctm-bulk">
        <span class="ctm-bulk-info">${mcpActive} / ${caps.mcp.length} MCP aktif</span>
        <div class="ctm-bulk-acts">
          <button type="button" class="mini" data-ctm-bulk="mcp:on">Tümünü aç</button>
          <button type="button" class="mini" data-ctm-bulk="mcp:off">Tümünü kapat</button>
        </div>
      </div>
      <div class="ctm-list">${filtered.length?filtered.map(n=>{
        const blocked=sup.noDotMcpPlugins&&n.includes('.');
        const on=!isItemDisabled(disabledSet,'mcp',n);
        return `<label class="ctm-row${!on?' is-off':''}${blocked?' is-locked':''}">
          <input type="checkbox" data-ctm-key="mcp:${esc(n)}" ${on?'checked':''} ${blocked?'disabled':''}>
          <span class="ctm-row-main"><b>${esc(cleanLabel(n))}</b><small class="mono">${esc(n)}</small></span>
          ${blocked?'<span class="ctm-lock-tag" title="Codex noktalı adları kapatamaz">Noktalı ad</span>':`<span class="ctm-state ${on?'is-on':'is-off'}">${on?'Aktif':'Kapalı'}</span>`}
        </label>`;
      }).join(''):'<div class="ctm-empty">Aramayla eşleşen MCP yok.</div>'}</div>`;
    }
  }else if(tab==='skills'){
    const groupBar=sup.skillsAll?`<label class="ctm-group-toggle${skillsAllOff?' is-off':''}">
      <input type="checkbox" data-ctm-wildcard="skills:*" ${skillsAllOff?'checked':''}>
      <span><b>Tüm becerileri devre dışı bırak</b><small>CLI bayrağı: <code>--disable-slash-commands</code> (bağlamdan beceri yükünü tamamen kaldırır)</small></span>
    </label>`:'';
    if(sup.skills==='group'){
      bodyHtml=groupBar+`<div class="ctm-notice">${icon('info')}<span>${esc(sup.note)}</span></div>`
        +(caps.skills.length?`<div class="ctm-list is-readonly">${caps.skills.slice(0,80).filter(sk=>!q||sk.name.toLocaleLowerCase('tr-TR').includes(q)).map(sk=>`<div class="ctm-row is-locked${skillsAllOff?' is-off':''}"><span class="ctm-row-main"><b>${esc(sk.name)}</b></span><span class="ctm-state ${skillsAllOff?'is-off':'is-on'}">${skillsAllOff?'Kapalı':'Aktif'}</span></div>`).join('')}</div>`:'');
    }else if(!caps.skills.length){
      bodyHtml=groupBar+`<div class="ctm-empty">Bu motor için taranmış beceri bulunamadı.</div>`;
    }else{
      const filtered=caps.skills.filter(sk=>!q||sk.name.toLocaleLowerCase('tr-TR').includes(q));
      const shown=filtered.slice(0,250);
      bodyHtml=groupBar+`<div class="ctm-bulk">
        <span class="ctm-bulk-info">${skillsActive} / ${caps.skills.length} beceri aktif${filtered.length>shown.length?` (ilk ${shown.length} gösteriliyor, aramayla daralt)`:''}</span>
        <div class="ctm-bulk-acts">
          <button type="button" class="mini" data-ctm-bulk="skills:on">Tümünü aç</button>
          <button type="button" class="mini" data-ctm-bulk="skills:off">Tümünü kapat</button>
        </div>
      </div>
      <div class="ctm-list">${shown.length?shown.map(sk=>{
        const on=!skillsAllOff&&!isItemDisabled(disabledSet,'skills',sk.name);
        return `<label class="ctm-row${!on?' is-off':''}${skillsAllOff?' is-locked':''}">
          <input type="checkbox" data-ctm-key="skills:${esc(sk.name)}" ${on?'checked':''} ${skillsAllOff?'disabled':''}>
          <span class="ctm-row-main"><b>${esc(sk.name)}</b></span>
          <span class="ctm-state ${on?'is-on':'is-off'}">${on?'Aktif':'Kapalı'}</span>
        </label>`;
      }).join(''):'<div class="ctm-empty">Aramayla eşleşen beceri yok.</div>'}</div>`;
    }
  }else if(tab==='plugins'){
    if(sup.plugins==='none'){
      bodyHtml=`<div class="ctm-notice is-warn">${icon('info')}<span>${esc(sup.note)}</span></div>`
        +(caps.plugins.length?`<div class="ctm-list is-readonly">${caps.plugins.map(p=>`<div class="ctm-row is-locked"><span class="ctm-row-main"><b>${esc(p)}</b></span><span class="ctm-lock-tag">CLI sabit</span></div>`).join('')}</div>`:`<div class="ctm-empty">Bu motor için yapılandırılmış eklenti bulunamadı.</div>`);
    }else if(sup.plugins==='group'){
      bodyHtml=`<label class="ctm-group-toggle${pluginsAllOff?' is-off':''}">
        <input type="checkbox" data-ctm-wildcard="plugins:*" ${pluginsAllOff?'checked':''}>
        <span><b>Tüm eklentileri devre dışı bırak</b><small>${esc(sup.note)}</small></span>
      </label>`
      +(caps.plugins.length?`<div class="ctm-list is-readonly">${caps.plugins.map(p=>`<div class="ctm-row is-locked${pluginsAllOff?' is-off':''}"><span class="ctm-row-main"><b>${esc(p)}</b></span><span class="ctm-state ${pluginsAllOff?'is-off':'is-on'}">${pluginsAllOff?'Kapalı':'Aktif'}</span></div>`).join('')}</div>`:`<div class="ctm-empty">Bu motor için yapılandırılmış eklenti bulunamadı.</div>`);
    }else if(!caps.plugins.length){
      bodyHtml=`<div class="ctm-empty">Bu motor için yapılandırılmış eklenti bulunamadı.</div>`;
    }else{
      const filtered=caps.plugins.filter(p=>!q||p.toLocaleLowerCase('tr-TR').includes(q));
      bodyHtml=`<div class="ctm-bulk">
        <span class="ctm-bulk-info">${pluginsActive} / ${caps.plugins.length} eklenti aktif</span>
        <div class="ctm-bulk-acts">
          <button type="button" class="mini" data-ctm-bulk="plugins:on">Tümünü aç</button>
          <button type="button" class="mini" data-ctm-bulk="plugins:off">Tümünü kapat</button>
        </div>
      </div>
      <div class="ctm-list">${filtered.length?filtered.map(p=>{
        const blocked=sup.noDotMcpPlugins&&p.includes('.');
        const on=!isItemDisabled(disabledSet,'plugins',p);
        return `<label class="ctm-row${!on?' is-off':''}${blocked?' is-locked':''}">
          <input type="checkbox" data-ctm-key="plugins:${esc(p)}" ${on?'checked':''} ${blocked?'disabled':''}>
          <span class="ctm-row-main"><b>${esc(p)}</b></span>
          ${blocked?'<span class="ctm-lock-tag" title="Codex noktalı adları kapatamaz">Noktalı ad</span>':`<span class="ctm-state ${on?'is-on':'is-off'}">${on?'Aktif':'Kapalı'}</span>`}
        </label>`;
      }).join(''):'<div class="ctm-empty">Aramayla eşleşen eklenti yok.</div>'}</div>`;
    }
  }

  const runningBanner=running?`<div class="ctm-notice is-live">${icon('clock')}<span>Şu an bir yanıt çalışıyor; değişiklikler bir sonraki turda devreye girer.</span></div>`:'';
  const defaultBox=mode==='normal'?`<label class="ctm-default-opt">
    <input type="checkbox" name="saveAsDefault" ${saveAsDefault?'checked':''}>
    <span>Yeni <strong>${esc(engName)}</strong> Normal CLI sohbetleri için de varsayılan yap</span>
  </label>`:mode==='council'?`<label class="ctm-default-opt">
    <input type="checkbox" name="saveAsDefault" ${saveAsDefault?'checked':''}>
    <span>Bu araç filtresini <strong>bu konseydeki tüm motorlara ortak</strong> uygula</span>
  </label>`:'';

  return `<div class="ctm-shell">
    ${memberStrip}
    <div class="ctm-head-bar">
      <div class="ctm-eng-pill">${mark(engine)}<div><strong>${esc(engName)}</strong><small>${mode==='normal'?'Bu Normal CLI oturumuna özel araç filtresi':mode==='council'?'Zihin Konseyi motor araç filtresi (MCP, Beceri, Eklenti, Kota Koruma)':mode==='team'?'Seçili ekip üyesinin araç filtresi':'Bu ajanın profil araç filtresi'}</small></div></div>
      <div class="ctm-preset-bar">
        ${sup.mcp==='individual'?`<button type="button" class="mini" data-ctm-preset="lean" title="Çakışan kod grafiği ve ağır/alakasız MCP sunucularını kapatıp modeli hızlandırır">${icon('zap')}<span>Yalın Kodlama</span></button>`:''}
        <button type="button" class="mini" data-ctm-preset="all" title="Tüm araçları yeniden aç">Tümünü aç</button>
        <button type="button" class="mini ctm-rescan" data-ctm-rescan="1" title="Diskteki MCP, beceri ve eklentileri yeniden tara">${icon('refresh-cw')}<span>Yeniden tara</span></button>
      </div>
    </div>
    ${runningBanner}
    ${contextScopeHtml(engine,disabledSet)}
    <div class="ctm-tabs" role="tablist">
      ${tabs.map(([k,lbl,cnt,ico])=>`<button type="button" role="tab" class="ctm-tab${tab===k?' is-active':''}" data-ctm-tab="${k}" aria-selected="${tab===k}">${icon(ico)}<span>${esc(lbl)}</span><em class="mono">${esc(cnt)}</em></button>`).join('')}
    </div>
    <div class="ctm-search-wrap">${icon('search')}<input type="search" id="ctmSearch" value="${esc(query)}" placeholder="MCP, beceri veya eklenti ara…" aria-label="Araç ara"></div>
    <div class="ctm-body" id="ctmBody">${bodyHtml}</div>
    ${defaultBox}
  </div>`;
}

export function openChatToolsModal({s,mode='normal',chat=null,council=null,target='',initialMemberId='',api,apply,toast,errorMsg}){
  let state=s;
  const team=mode==='team'?state.teams.find(t=>t.id===target):null;
  const members=mode==='council'
    ?(Array.isArray(council?.participants)?council.participants:[])
    :mode==='team'
      ?(team?team.members.map(id=>state.agents.find(a=>a.id===id)).filter(Boolean):[])
      :mode==='individual'?[state.agents.find(a=>a.id===target)].filter(Boolean):[];
  if(mode!=='normal'&&!members.length)return;
  if(mode==='normal'&&!chat)return;

  let activeTab='mcp';
  let query='';
  let saveAsDefault=false;
  let selectedMemberId=(mode==='team'||mode==='council')
    ?((initialMemberId&&members.some(m=>m.id===initialMemberId))?initialMemberId:(team?.lead||members[0]?.id||''))
    :(members[0]?.id||'');

  // Taslak kapalı listeler (takım/konsey modunda üye değiştirirken düzenlemeler kaybolmaz)
  const drafts=new Map();
  if(mode==='normal'){
    drafts.set('__normal__',new Set(chat.disabled||[]));
  }else{
    for(const m of members)drafts.set(m.id,new Set(Array.isArray(m.disabled)?m.disabled:(mode==='council'?['subagents:off']:[])));
  }

  const currentKey=()=>mode==='normal'?'__normal__':selectedMemberId;
  const currentEngine=()=>mode==='normal'?chat.engine:(members.find(m=>m.id===selectedMemberId)?.engine||'claude');
  const currentRunning=()=>mode==='normal'?(state.normalChatRunning||[]).includes(chat.id):mode==='council'?(state.councilRunning||[]).includes(council?.id):Boolean(state.busy?.[selectedMemberId]);
  const title=mode==='normal'?'CLI Araçları · MCP, Beceri, Eklenti':mode==='council'?'Zihin Konseyi Araçları · MCP, Beceri, Eklenti':mode==='team'?'Ekip Araçları · MCP, Beceri, Eklenti':'Ajan Araçları · MCP, Beceri, Eklenti';

  const renderInner=()=>{
    const host=$('#ctmRoot');
    if(!host)return;
    const memberViews=members.map(m=>({...m,_draftDisabled:[...(drafts.get(m.id)||[])]}));
    host.innerHTML=buildToolsModalHtml({
      s:state,
      mode,
      engine:currentEngine(),
      disabled:[...(drafts.get(currentKey())||[])],
      running:currentRunning(),
      members:memberViews,
      selectedMemberId,
      team,
      tab:activeTab,
      query,
      saveAsDefault
    });
    const searchEl=host.querySelector('#ctmSearch');
    if(searchEl){
      searchEl.oninput=()=>{
        query=searchEl.value;
        const pos=searchEl.selectionStart;
        renderInner();
        const next=$('#ctmSearch');
        if(next){next.focus();try{next.setSelectionRange(pos,pos)}catch{}}
      };
    }
    host.onclick=async e=>{
      const tabBtn=e.target.closest('[data-ctm-tab]');
      if(tabBtn){activeTab=tabBtn.dataset.ctmTab;query='';return renderInner()}
      const memBtn=e.target.closest('[data-ctm-member]');
      if(memBtn){selectedMemberId=memBtn.dataset.ctmMember;query='';return renderInner()}
      const presetBtn=e.target.closest('[data-ctm-preset]');
      if(presetBtn){
        const preset=presetBtn.dataset.ctmPreset;
        const set=drafts.get(currentKey());
        const eng=currentEngine();
        const caps=collectEngineCapabilities(state,eng);
        set.clear();
        if(preset==='lean'){
          for(const k of computeLeanDisabled(eng,caps))set.add(k);
          if(eng==='claude'){set.add(SUBAGENTS_OFF);set.add(LAZY_MCP_ON)}
        }
        return renderInner();
      }
      const rescanBtn=e.target.closest('[data-ctm-rescan]');
      if(rescanBtn){
        rescanBtn.disabled=true;
        try{
          state=await api('rescanCapabilities',{});
          apply(state);
          toast?.('MCP, beceri ve eklentiler yeniden tarandı.');
        }catch(err){toast?.(errorMsg?errorMsg(err):String(err))}
        return renderInner();
      }
      const bulkBtn=e.target.closest('[data-ctm-bulk]');
      if(bulkBtn){
        const [kind,dir]=bulkBtn.dataset.ctmBulk.split(':');
        const set=drafts.get(currentKey());
        const eng=currentEngine();
        const sup=engineToolSupport(eng);
        const caps=collectEngineCapabilities(state,eng);
        if(kind==='skills'){set.delete('skills:*');set.delete('skill:*')}
        if(kind==='plugins'){set.delete('plugins:*');set.delete('plugin:*')}
        const names=kind==='skills'?caps.skills.map(x=>x.name):caps[kind]||[];
        for(const n of names){
          if(sup.noDotMcpPlugins&&kind!=='skills'&&n.includes('.'))continue;
          const k=kind+':'+n;
          if(dir==='on'){set.delete(k);if(kind==='skills')set.delete('skill:'+n);if(kind==='plugins')set.delete('plugin:'+n)}
          else set.add(k);
        }
        return renderInner();
      }
    };
    host.onchange=e=>{
      const inp=e.target;
      if(inp.name==='saveAsDefault'){saveAsDefault=inp.checked;return}
      const set=drafts.get(currentKey());
      if(inp.dataset.ctmWildcard){
        const wk=inp.dataset.ctmWildcard;
        if(inp.checked)set.add(wk);else{set.delete(wk);if(wk==='skills:*')set.delete('skill:*');if(wk==='plugins:*')set.delete('plugin:*')}
        return renderInner();
      }
      if(inp.dataset.ctmKey){
        const k=inp.dataset.ctmKey;
        const [kind,name]=k.split(':');
        if(inp.checked){set.delete(k);if(kind==='skills')set.delete('skill:'+name);if(kind==='plugins')set.delete('plugin:'+name)}
        else set.add(k);
        return renderInner();
      }
    };
  };

  modal(
    title,
    '<div id="ctmRoot"></div>',
    '<button type="submit" class="primary">'+icon('check')+'Kaydet</button>',
    async()=>{
      if(mode==='normal'){
        const nextDisabled=[...(drafts.get('__normal__')||[])];
        const nextState=await api('normalChatConfigure',{id:chat.id,disabled:nextDisabled,saveAsDefault});
        apply(nextState);
        toast?.(saveAsDefault?'CLI araç ayarları bu oturuma ve varsayılana kaydedildi.':'CLI araç ayarları bu oturum için kaydedildi.');
      }else if(mode==='council'){
        let nextState=state;
        if(saveAsDefault){
          const sharedList=[...(drafts.get(selectedMemberId)||[])];
          nextState=await api('councilUpdateTools',{id:council.id,disabled:sharedList,applyAll:true});
          apply?.(nextState);
          toast?.('Araç ayarları konseydeki tüm motorlara ortak uygulandı.');
        }else{
          let savedAny=false;
          for(const m of members){
            const nextList=[...(drafts.get(m.id)||[])];
            const prevList=Array.isArray(m.disabled)?m.disabled:['subagents:off'];
            const changed=nextList.length!==prevList.length||nextList.some(x=>!prevList.includes(x));
            if(changed){
              nextState=await api('councilUpdateTools',{id:council.id,participantId:m.id,disabled:nextList,applyAll:false});
              savedAny=true;
            }
          }
          if(savedAny){
            apply?.(nextState);
            toast?.('Zihin Konseyi araç ayarları kaydedildi.');
          }
        }
      }else{
        let nextState=state;
        let savedAny=false;
        for(const m of members){
          const nextList=[...(drafts.get(m.id)||[])];
          const prevList=m.disabled||[];
          const changed=nextList.length!==prevList.length||nextList.some(x=>!prevList.includes(x));
          if(changed){
            nextState=await api('agent',{...m,disabled:nextList});
            savedAny=true;
          }
        }
        if(savedAny){
          apply(nextState);
          toast?.('Araç ayarları kaydedildi.');
        }
      }
    },
    {glyph:'wrench',kind:'tools'}
  );
  renderInner();
}

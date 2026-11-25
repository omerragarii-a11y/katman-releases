import {$,esc,btn,option,label,icon,mark,registry,avatar,idAttr,suggestName,memberDisplay,teamOf,teamsOf,modelsForEngine,effortLabel,wordCount,roleLabel,roleEnOf,renderModelPicker,bindModelPicker} from './shared.js';
import {modal,forms,PERM_MODES,permModeOf,agentUsageMetrics} from './forms.js';
import {hydrateFigureStages} from './appearance.js';
const api=(op,p)=>window.katman.do(op,p);

const recipes=[
 {id:'small',title:'Çekirdek',description:'Lider, geliştirici ve kalite uzmanı',roles:['lead','dev','qa']},
 {id:'balanced',title:'Dengeli',description:'Gereksinimden uygulamaya ve teste',roles:['lead','analyst','dev','qa']},
 {id:'extended',title:'Geniş',description:'Mimari kararlar ve ayrı inceleme',roles:['lead','architect','dev','qa','reviewer']},
 {id:'custom',title:'Özel ekip',description:'Liderle başla, rol listesinden üyeleri ekle',roles:['lead']}
];

export function setupTeam(state,floor,apply,team){
 const templates=state.profileTemplates?.agents||[];
 const roles=[...state.roles,...(state.profileTemplates?.roles||[]).filter(r=>!state.roles.some(saved=>saved.id===r.id))];
 const engines=Object.entries(registry);
 const defaultEngine=engines.find(([id])=>state.engines[id]?.installed)?.[0]||'codex';
 let preset=recipes[0],draft=[],review='';
 const existingNames=()=>[...(state.agents||[]).map(a=>a.name),...draft.filter(d=>!d.agentId).map(d=>d.name)];

 function newMember(role,index=draft.length){
   const template=templates.find(t=>t.role===role);
   const name=suggestName(role,existingNames(),index);
   return {role,agentId:'',name,engine:defaultEngine,model:'',effort:'',access:template?.access||'write'};
 }

 function choose(recipe){
   preset=recipe;
   draft=[];
   recipe.roles.forEach((role,i)=>draft.push(newMember(role,i)));
   draw();
 }

  modal(team?'Takımı yeniden kur':'Takım kurulum stüdyosu',
   '<div class="tis-setup-shell"><div class="tis-ambient" aria-hidden="true"></div><div class="team-studio"><aside><div class="tis-setup-aside-head"><h3>Kadro düzeni</h3><small>Hazır şablon seç veya üyeleri özelleştir</small></div><div class="team-recipes"></div>'+
   (state.agents.length&&!team?'<button type="button" class="tis-rebuild-btn" data-existing>'+icon('users')+'<span>Mevcut ajanlarla kur</span></button>':'')+
   '</aside><section class="fields tis-setup-main"><div class="ast-panel-card"><div class="two-fields">'+label('Takım adı','<input name="name" required maxlength="60" value="'+esc(team?.name||'')+'" placeholder="Örn. Ürün Çekirdek Ekibi">')+
   label('Kapsam','<select name="scope">'+option('project','Bu proje',team?.scope||'project')+option('global','Global · Tüm projeler',team?.scope)+'</select>')+'</div></div>'+
   '<div class="team-draft"></div><div class="tis-setup-addbar"><select aria-label="Eklenecek rol" data-extra-role>'+roles.filter(r=>r.kind!=='lead').map(r=>option(r.id,r.name)).join('')+'</select><button type="button" class="mini" data-add-role>'+icon('plus')+'Üye ekle</button><button type="button" class="mini subtle" data-analyze style="margin-left:auto">'+icon('terminal')+'Proje komutlarını incele</button></div><small class="team-analysis" role="status"></small></section></div></div>',
   '<button type="button" data-action="close">Vazgeç</button><button class="primary" type="submit">'+icon('check')+(team?'Yeni kadroyu uygula':'Takımı oluştur')+'</button>',
   async data=>apply(await api('setupTeam',{id:team?.id,floor,name:data.get('name'),scope:data.get('scope'),roster:draft})),
   {kind:'team-studio',glyph:'users-round'});

  const form=document.querySelector('#form');

  function draw(){
   form.querySelector('.team-recipes').innerHTML=recipes.map(r=>'<button type="button" data-recipe="'+r.id+'" aria-pressed="'+(r===preset)+'"><b>'+r.title+'</b><small>'+r.description+'</small></button>').join('');
   const pickedIds=new Set(draft.map(m=>m.agentId).filter(Boolean));
   form.querySelector('.team-draft').innerHTML=draft.map((m,index)=>{
    const role=roles.find(r=>r.id===m.role);
    const chosenAgent=m.agentId?state.agents.find(a=>a.id===m.agentId):null;
    const chosenDisp=chosenAgent?memberDisplay(state,chosenAgent):null;
    const isLeadSlot=index===0;
    const displayRoleTop=chosenAgent
      ?(isLeadSlot?'Takım lideri (Lead)':(chosenDisp.roleWithEn||chosenDisp.roleTitle))
      :(role?.name||'Rol');
    const selectableAgents=(state.agents||[]).filter(a=>a.id===m.agentId||!pickedIds.has(a.id));
    const agentOptions=option('','Yeni ajan oluştur',m.agentId)+selectableAgents.map(a=>{
      const ownerTeam=teamOf(state,a.id);
      const d=memberDisplay(state,a);
      const tag=ownerTeam?' · '+ownerTeam.name:' · Bağımsız';
      return option(a.id,d.independentLabel+tag,m.agentId);
    }).join('');
    const models=modelsForEngine(state,m.engine);
    const activeModel=models.find(x=>x.id===m.model);
    const efforts=activeModel?.efforts?.length?activeModel.efforts:(!m.model?[...new Set(models.flatMap(x=>x.efforts||[]))]:[]);
    return '<article class="team-draft-member'+(isLeadSlot?' is-lead':'')+'" data-member="'+index+'"><div class="row">'+(chosenAgent?avatar(chosenAgent):avatar({look:index}))+'<div class="member-stack"><small class="member-role-top">'+(isLeadSlot?icon('crown')+' ':'')+esc(displayRoleTop)+'</small><b>'+esc(chosenAgent?chosenAgent.name:(m.name||'Yeni ajan'))+'</b></div>'+
     (chosenAgent?'<span class="tis-role-chip">'+(isLeadSlot&&chosenAgent.role!=='lead'?'Lider olarak atanır':'Kendi rolü korunur')+'</span>':'')+
     (index?'<button type="button" class="icon-btn" data-remove aria-label="Üyeyi çıkar">'+icon('x')+'</button>':'')+'</div>'+
     (state.agents.length?'<div style="margin-top:10px">'+label(isLeadSlot?'Takım lideri (mevcut veya yeni)':'Ajan kaynağı (mevcut ajan kendi rolünü korur)','<select data-part="agentId">'+agentOptions+'</select>')+'</div>':'')+
     (chosenAgent?'<div class="tis-existing-preserved">'+icon('shield-check')+'<span><b>'+esc(chosenAgent.name)+'</b> mevcut <b>'+esc(chosenDisp.roleTitle)+'</b> rolü ve motoru ('+esc(registry[chosenAgent.engine]?.name||chosenAgent.engine)+(chosenAgent.model?' · '+esc(chosenAgent.model):'')+') ile takıma dahil edilir.</span></div>'
      :'<div class="team-member-fields">'+
       label('Ajan adı','<input data-part="name" required maxlength="48" value="'+esc(m.name)+'">')+
       label('Motor','<select data-part="engine">'+engines.map(([key,value])=>option(key,value.name,m.engine)).join('')+'</select>')+
       label('Model','<select data-part="model">'+option('','Motor varsayılanı',m.model)+models.map(x=>option(x.id,x.name||x.id,m.model)).join('')+'</select>')+
       label('Efor','<select data-part="effort">'+option('','Otomatik',m.effort)+efforts.map(e=>option(e,effortLabel(e),m.effort)).join('')+'</select>')+
      '</div>')+
     '</article>';
   }).join('');
   form.querySelector('[data-add-role]').disabled=draft.length>=10;
   form.querySelector('.team-analysis').textContent=review;
  }

 form.onclick=async e=>{
  const button=e.target.closest('button');if(!button)return;
  if(button.dataset.recipe)return choose(recipes.find(r=>r.id===button.dataset.recipe));
  if(button.hasAttribute('data-remove')){draft.splice(Number(button.closest('[data-member]').dataset.member),1);return draw()}
  if(button.hasAttribute('data-existing'))return forms('team',state,null,floor);
  if(button.hasAttribute('data-add-role')&&draft.length<10){draft.push(newMember(form.querySelector('[data-extra-role]').value));return draw()}
  if(button.hasAttribute('data-analyze')){
   button.disabled=true;
   try{const operations=await api('detectOps',{folder:state.project});review=operations.length?'Bulunan komutlar: '+operations.slice(0,4).map(op=>op.command).join(' · '):'Bu klasörde derleme veya test komutu algılanmadı.';form.querySelector('.team-analysis').textContent=review}
   catch(error){form.querySelector('.form-error').textContent=error.message}
   finally{button.disabled=false}
  }
 };
 form.onchange=e=>{
  const key=e.target.dataset.part;if(!key)return;
  const idx=Number(e.target.closest('[data-member]').dataset.member);
  draft[idx][key]=e.target.value;
  if(key==='agentId'||key==='engine'||key==='model'){if(key==='engine'){draft[idx].model='';draft[idx].effort=''}draw();}
 };
 form.oninput=e=>{
  const key=e.target.dataset.part;
  if(key&&key!=='agentId'&&key!=='engine')draft[Number(e.target.closest('[data-member]').dataset.member)][key]=e.target.value;
 };
 choose(preset);
}

export function teamOverview(state,team,apply,initialView='overview'){
  let s=state;
  let curTeam=s.teams.find(t=>t.id===team.id)||team;
  let activeView=initialView; // 'overview' | 'routing' | 'member:<id>' | 'add-member'

  const allRoles=()=>[...s.roles,...(s.profileTemplates?.roles||[]).filter(r=>!s.roles.some(saved=>saved.id===r.id))];

  const shellHtml=`<div class="team-inspector-studio">
    <div class="tis-ambient" aria-hidden="true"></div>
    <header class="tis-topbar">
      <div class="tis-team-switcher">
        <span class="tis-avatar-stack" id="tisTopAvatars"></span>
        <select id="teamStudioSelect" aria-label="Takım seç"></select>
        <span class="ast-lime-pill" id="tisScopePill"></span>
      </div>
      <div class="tis-top-pills" id="tisTopPills"></div>
    </header>
    <div class="tis-grid">
      <aside class="tis-sidebar" id="tisSidebar"></aside>
      <section class="tis-main" id="tisMain"></section>
    </div>
  </div>`;

  const renderFoot=()=>
    btn('confirmDeleteTeam','Takımı sil','trash-2','danger delete-profile',idAttr(curTeam.id))+
    `<span class="tis-foot-status"><i class="dot ok"></i>Değişiklikler anında kaydedilir</span>`+
    btn('openChat','Takım sohbeti','messages-square','subtle',idAttr(curTeam.id))+
    `<button type="button" class="primary tis-done-btn" data-action="close">${icon('check')}Tamam</button>`;

  modal(curTeam.name+' · Takım ayarları',shellHtml,renderFoot(),null,{kind:'team-studio',glyph:'users-round'});

  const syncState=nextState=>{
    if(nextState){
      s=nextState;
      apply?.(nextState);
      curTeam=s.teams.find(t=>t.id===curTeam.id)||s.teams[0]||curTeam;
    }
  };

  function draw(){
    const modalEl=$('#modal');
    if(!modalEl||!modalEl.open)return;
    curTeam=s.teams.find(t=>t.id===curTeam.id)||curTeam;
    const members=curTeam.members.map(id=>s.agents.find(a=>a.id===id)).filter(Boolean);
    const lead=members.find(a=>a.id===curTeam.lead)||members[0];
    const roles=allRoles();

    if($('#dialogTitle'))$('#dialogTitle').textContent=curTeam.name+' · Takım ayarları';
    const footEl=modalEl.querySelector('.dialog-foot');
    if(footEl)footEl.innerHTML=renderFoot();

    // Topbar
    const topAvatars=$('#tisTopAvatars');
    if(topAvatars)topAvatars.innerHTML=members.slice(0,4).map(avatar).join('');
    const teamSel=$('#teamStudioSelect');
    if(teamSel){
      teamSel.innerHTML=s.teams.map(t=>option(t.id,t.name,curTeam.id)).join('');
      teamSel.onchange=e=>{
        const nextTeam=s.teams.find(t=>t.id===e.target.value);
        if(nextTeam){curTeam=nextTeam;activeView='overview';draw()}
      };
    }
    const scopePill=$('#tisScopePill');
    if(scopePill)scopePill.textContent=curTeam.scope==='global'?'Global':'Bu proje';
    const topPills=$('#tisTopPills');
    const lim=curTeam.limits||{};
    if(topPills){
      topPills.innerHTML=`<span class="tis-meta-pill">${icon('users')}${members.length} / 10 üye</span><span class="tis-meta-pill">${icon('layers')}${lim.parallel===false?'Sıralı':'Paralel'}</span><span class="tis-meta-pill">${icon('git-commit-horizontal')}${lim.steps||12} adım</span>`;
    }

    // Sidebar
    const sidebar=$('#tisSidebar');
    if(sidebar){
      const memberNav=members.map(a=>{
        const md=memberDisplay(s,a,curTeam);
        const isTeamLead=curTeam.lead===a.id;
        const isPaused=Boolean(curTeam.paused?.includes(a.id)||!a.enabled);
        const busy=s.busy?.[a.id];
        const statusLabel=busy?(busy.stage||'çalışıyor'):(isPaused?'duraklatıldı':'boşta');
        const isSel=activeView==='member:'+a.id;
        return `<button type="button" class="tis-nav-agent${isSel?' is-active':''}${isTeamLead?' is-lead':''}" data-tis-view="member:${esc(a.id)}">
          <span class="tis-nav-avatar-wrap">${avatar(a)}<i class="dot ${busy?'warm':isPaused?'off':'ok'}"></i></span>
          <span class="tis-nav-agent-copy">
            <strong><span class="clip">${esc(a.name)}</span>${isTeamLead?`<span class="tis-crown-tag" title="Takım lideri">${icon('crown')}</span>`:''}</strong>
            <span class="tis-nav-agent-sub"><span class="tis-nav-role-pill">${esc(md.roleTop)}</span><small>${esc(registry[a.engine]?.name||a.engine)}</small></span>
            <small class="tis-nav-status-line">${esc(statusLabel)}</small>
          </span>
        </button>`;
      }).join('');

      sidebar.innerHTML=`
        <div class="tis-nav-group">
          <button type="button" class="tis-nav-item${activeView==='overview'?' is-active':''}" data-tis-view="overview"><span class="tis-nav-ico">${icon('network')}</span><span>Genel bakış</span></button>
          <button type="button" class="tis-nav-item${activeView==='routing'?' is-active':''}" data-tis-view="routing"><span class="tis-nav-ico">${icon('sliders-horizontal')}</span><span>Yönlendirme ve bütçe</span></button>
        </div>
        <div class="tis-nav-head"><span>AJANLAR</span><em>${members.length} / 10</em></div>
        <div class="tis-nav-agents">${memberNav}</div>
        <div class="tis-nav-actions">
          <button type="button" class="tis-add-agent-btn${activeView==='add-member'?' is-active':''}" data-tis-view="add-member">${icon('user-plus')}<span>Ajan ekle</span></button>
          <button type="button" class="tis-rebuild-btn" data-action="teamRebuild" ${idAttr(curTeam.id)}>${icon('rotate-ccw')}<span>Takımı yeniden kur</span></button>
        </div>
      `;
      sidebar.querySelectorAll('[data-tis-view]').forEach(b=>b.onclick=()=>{activeView=b.dataset.tisView;draw()});
    }

    const main=$('#tisMain');
    if(!main)return;

    if(activeView.startsWith('member:')){
      const agentId=activeView.slice(7);
      const a=members.find(x=>x.id===agentId)||lead;
      if(!a){activeView='overview';return draw()}
      renderMemberInspector(main,a,members,roles);
      return;
    }

    if(activeView==='routing'){
      renderRoutingInspector(main);
      return;
    }

    if(activeView==='add-member'){
      renderAddMemberInspector(main,members,roles);
      return;
    }

    renderOverviewInspector(main,members,lead,roles);
  }

  function renderOverviewInspector(main,members,lead,roles){
    const memberCard=(a,isLeadCard=false)=>{
      const disp=memberDisplay(s,a,curTeam);
      const isPaused=Boolean(curTeam.paused?.includes(a.id)||!a.enabled);
      const busy=s.busy?.[a.id];
      const accent=isLeadCard?'#fde047':(registry[a.engine]?.color||'#d2f87c');
      const fw=isLeadCard?68:60,fh=isLeadCard?80:72;
      return `<button type="button" class="team-map-person${isLeadCard?' is-lead':''}${isPaused?' is-paused':''}" data-tis-member="${esc(a.id)}" data-figure-hover ${idAttr(a.id)}>
        <span class="tis-map-avatar">${avatar(a)}<i class="dot ${busy?'warm':isPaused?'off':'ok'}"></i></span>
        <span class="member-stack grow">
          <span class="tis-map-role-row"><span class="tis-role-chip${isLeadCard?' is-lead':''}">${isLeadCard?icon('crown'):''}${esc(disp.roleTop)}</span></span>
          <b>${esc(a.name)}</b>
          <small class="member-engine-sub">${esc(registry[a.engine]?.name||a.engine)}${a.model?' · '+esc(a.model):''}</small>
        </span>
        <span class="tis-map-figure${isLeadCard?' is-lead':''}" style="--ag-accent:${esc(accent)}">
          <canvas class="voxel-figure-stage" data-figure-agent="${esc(a.id)}" data-figure-accent="${esc(accent)}" data-fig-w="${fw}" data-fig-h="${fh}" width="${fw}" height="${fh}"></canvas>
        </span>
      </button>`;
    };
    const limits=curTeam.limits||{};
    const workers=members.filter(a=>a.id!==curTeam.lead);
    main.innerHTML=`<div class="tis-pane fields">
      <div class="tis-pane-head">
        <div>
          <h3>Genel bakış ve takım akışı</h3>
          <small>Takım kimliğini düzenle veya bir ajana tıklayarak yetki, devir ve talimatlarını özelleştir.</small>
        </div>
        ${lead?`<button type="button" class="mini primary" data-tis-member="${esc(lead.id)}">${icon('crown')}Lideri düzenle (${esc(lead.name)})</button>`:''}
      </div>
      <div class="team-flow">
        ${lead?`<div class="team-flow-lead-wrap">${memberCard(lead,true)}</div>`:''}
        ${workers.length?`<div class="team-flow-branches">${workers.map(a=>memberCard(a,false)).join('')}</div>`:`<div class="team-flow-empty"><span>Takımda henüz başka üye yok.</span><button type="button" class="mini" id="tisFlowAddBtn">${icon('user-plus')}Ajan ekle</button></div>`}
      </div>
      <div class="ast-panel-card fields">
        <div class="tis-card-head"><span class="ast-card-label">${icon('settings-2')}Takım Kimliği</span><small>${esc((limits.parallel===false?'Sıralı':'Paralel')+' · '+(limits.steps||12)+' adım · '+(limits.turns||'Sınırsız')+' tur · '+(limits.reviews??2)+' QA')}</small></div>
        <div class="two-fields">
          ${label('Takım adı',`<input id="tisTeamName" value="${esc(curTeam.name)}" maxlength="60">`)}
          ${label('Kapsam',`<select id="tisTeamScope">${option('project','Bu proje',curTeam.scope||'project')}${option('global','Global · Tüm projeler',curTeam.scope)}</select>`)}
        </div>
        <div class="two-fields">
          ${label('Ofis katı',`<select id="tisTeamFloor">${s.floors.map((name,i)=>option(i+1,(i+1)+'. kat · '+name,curTeam.floor||lead?.floor||1)).join('')}</select>`)}
          ${label('Takım lideri (Lead)',`<select id="tisTeamLead">${members.map(a=>option(a.id,a.name+' · '+memberDisplay(s,a,curTeam).roleTop,curTeam.lead)).join('')}</select>`)}
        </div>
        ${label('Takım açıklaması',`<textarea id="tisTeamDesc" rows="2" maxlength="4000" placeholder="Ekibin çalışma amacı">${esc(curTeam.description||'')}</textarea>`)}
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="primary mini" id="tisSaveOverviewBtn">${icon('check')}Takım bilgilerini kaydet</button>
        </div>
      </div>
    </div>`;

    main.querySelectorAll('[data-tis-member]').forEach(b=>b.onclick=()=>{activeView='member:'+b.dataset.tisMember;draw()});
    hydrateFigureStages(main,members);
    if($('#tisFlowAddBtn'))$('#tisFlowAddBtn').onclick=()=>{activeView='add-member';draw()};
    const saveTeamMeta=async()=>{
      const nextLead=$('#tisTeamLead').value;
      const nextMembers=[...new Set([nextLead,...curTeam.members])];
      const nextOverrides={...(curTeam.roleOverrides||{})};
      if(curTeam.lead&&curTeam.lead!==nextLead&&nextOverrides[curTeam.lead]==='lead')delete nextOverrides[curTeam.lead];
      const leadAgent=s.agents.find(x=>x.id===nextLead);
      if(nextLead&&leadAgent&&leadAgent.role!=='lead')nextOverrides[nextLead]='lead';
      else if(nextLead)delete nextOverrides[nextLead];
      const nextState=await api('team',{
        id:curTeam.id,
        name:$('#tisTeamName').value.trim()||curTeam.name,
        description:$('#tisTeamDesc').value,
        floor:Number($('#tisTeamFloor').value)||curTeam.floor||1,
        workspace:curTeam.workspace||'',
        scope:$('#tisTeamScope').value,
        limits:curTeam.limits,
        lead:nextLead,
        members:nextMembers,
        roleOverrides:nextOverrides
      });
      syncState(nextState);
      draw();
    };
    $('#tisSaveOverviewBtn').onclick=saveTeamMeta;
    $('#tisTeamLead').onchange=saveTeamMeta;
    $('#tisTeamScope').onchange=saveTeamMeta;
    $('#tisTeamFloor').onchange=saveTeamMeta;
  }

  function renderRoutingInspector(main){
    const limits=curTeam.limits||{};
    main.innerHTML=`<div class="tis-pane fields">
      <div class="tis-pane-head">
        <div>
          <h3>Yönlendirme ve bütçe</h3>
          <small>Takım görevlerinde adım, model turu, QA düzeltme döngüsü ve paralel çalışma sınırları.</small>
        </div>
      </div>
      <div class="form-card fields">
        <div class="two-fields">
          ${label('En fazla görev adımı',`<input id="tisSteps" type="number" min="1" max="30" value="${esc(limits.steps??12)}">`)}
          ${label('En fazla model turu',`<input id="tisTurns" type="number" min="1" max="300" value="${esc(limits.turns??'')}" placeholder="Sınırsız">`)}
        </div>
        <div class="two-fields">
          ${label('QA düzeltme denemesi',`<input id="tisReviews" type="number" min="0" max="10" value="${esc(limits.reviews??2)}">`)}
          ${label('Bildirilen maliyet sınırı ($)',`<input id="tisCost" type="number" min="0.01" max="1000" step="0.01" value="${esc(limits.cost??'')}" placeholder="Sınırsız">`)}
        </div>
        <div class="two-fields">
          ${label('En fazla eş zamanlı iş',`<input id="tisMaxParallel" type="number" min="1" max="8" value="${esc(limits.maxParallel??3)}">`)}
          ${label('İş başına süre sınırı (dk)',`<input id="tisJobMinutes" type="number" min="1" max="240" value="${esc(limits.jobMinutes??'')}" placeholder="Sınırsız">`)}
        </div>
        <div class="two-fields">
          ${label('Yanıtsız soru lidere (dk, 0 = kapalı)',`<input id="tisQuestionMinutes" type="number" min="0" max="240" value="${esc(limits.questionMinutes??10)}">`)}
        </div>
        <label class="checkrow"><input id="tisParallel" type="checkbox" ${limits.parallel!==false?'checked':''}>Bağımsız işleri paralel çalıştır</label>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="primary mini" id="tisSaveLimitsBtn">${icon('check')}Bütçe ayarlarını kaydet</button>
        </div>
      </div>
    </div>`;
    $('#tisSaveLimitsBtn').onclick=async()=>{
      const nextState=await api('team',{
        ...curTeam,
        limits:{
          ...limits,
          questionMinutes:$('#tisQuestionMinutes').value,
          steps:$('#tisSteps').value,
          turns:$('#tisTurns').value,
          reviews:$('#tisReviews').value,
          cost:$('#tisCost').value,
          maxParallel:$('#tisMaxParallel').value,
          jobMinutes:$('#tisJobMinutes').value,
          parallel:$('#tisParallel').checked
        }
      });
      syncState(nextState);
      draw();
    };
  }

  let addMemberMode='existing';
  function renderAddMemberInspector(main,members,roles){
    const nonMemberAgents=s.agents.filter(a=>!curTeam.members.includes(a.id));
    if(!nonMemberAgents.length)addMemberMode='new';
    const workerRoles=roles.filter(r=>r.id!=='lead'&&r.kind!=='lead');
    const defaultEngine=Object.keys(s.engines).find(k=>s.engines[k]?.installed)||'codex';
    const suggested=suggestName('dev',s.agents.map(a=>a.name),0);
    const full=members.length>=10;
    const existingCards=nonMemberAgents.map(a=>{
      const md=memberDisplay(s,a);
      const otherTeams=teamsOf(s,a.id).filter(t=>t.id!==curTeam.id);
      const teamTag=otherTeams.length?otherTeams.map(t=>t.name).join(', '):'Bağımsız ajan';
      return `<div class="tis-existing-card" data-search="${esc((a.name+' '+md.roleTitle+' '+(registry[a.engine]?.name||a.engine)).toLocaleLowerCase('tr'))}">
        ${avatar(a)}
        <div class="tis-existing-copy">
          <strong>${esc(a.name)}</strong>
          <div class="tis-existing-badges">
            <span class="tis-role-chip">${esc(md.roleTitle)}</span>
            <span class="tis-eng-chip">${esc(registry[a.engine]?.name||a.engine)}${a.model?' · '+esc(a.model):''}</span>
          </div>
          <small>${esc(teamTag)} · kendi tanımlı rolüyle katılır</small>
        </div>
        <button type="button" class="mini primary tis-attach-btn" data-attach-agent="${esc(a.id)}" ${full?'disabled':''}>${icon('plus')}Takıma ekle</button>
      </div>`;
    }).join('');

    main.innerHTML=`<div class="tis-pane fields">
      <div class="tis-pane-head">
        <div>
          <h3>Takıma ajan ekle</h3>
          <small>Mevcut bir ajanı tanımlı rolünü bozmadan takıma bağla ya da yeni bir takım ajanı oluştur (${members.length} / 10).</small>
        </div>
        <div class="tis-mode-tabs" role="tablist">
          <button type="button" role="tab" class="tis-mode-tab${addMemberMode==='existing'?' is-active':''}" data-add-mode="existing" ${nonMemberAgents.length?'':'disabled'}>${icon('users')}Mevcut ajanlar <em>${nonMemberAgents.length}</em></button>
          <button type="button" role="tab" class="tis-mode-tab${addMemberMode==='new'?' is-active':''}" data-add-mode="new">${icon('user-plus')}Yeni ajan oluştur</button>
        </div>
      </div>
      ${addMemberMode==='existing'&&nonMemberAgents.length?`<div class="ast-panel-card fields">
        <div class="tis-card-head">
          <span class="ast-card-label">${icon('shield-check')}Mevcut ajanı kendi rolüyle takıma bağla</span>
          ${nonMemberAgents.length>4?`<div class="ast-cap-search" style="max-width:250px;min-width:170px">${icon('search')}<input id="tisExistingSearch" type="search" placeholder="Ajan veya rol ara…"></div>`:''}
        </div>
        <div class="tis-existing-grid" id="tisExistingGrid">${existingCards}</div>
      </div>`:`<div class="ast-panel-card fields">
        <div class="tis-card-head"><span class="ast-card-label">${icon('sparkles')}Yeni takım ajanı oluştur</span></div>
        <div class="two-fields">
          ${label('Rol',`<select id="tisNewRole">${workerRoles.map(r=>option(r.id,roleLabel(r),'dev')).join('')}</select>`)}
          ${label('Ajan adı',`<input id="tisNewName" value="${esc(suggested)}" maxlength="48">`)}
        </div>
        <div class="two-fields">
          ${label('Motor',`<select id="tisNewEngine">${Object.entries(registry).map(([k,v])=>option(k,v.name,defaultEngine)).join('')}</select>`)}
          ${label('Yetki',`<select id="tisNewPerm">${PERM_MODES.map(m=>option(m.key,m.label,'write')).join('')}</select>`)}
        </div>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="primary mini" id="tisCreateMemberBtn" ${full?'disabled':''}>${icon('user-plus')}Oluştur ve takıma ekle</button>
        </div>
      </div>`}
    </div>`;

    main.querySelectorAll('[data-add-mode]').forEach(b=>b.onclick=()=>{addMemberMode=b.dataset.addMode;renderAddMemberInspector(main,members,roles)});
    const searchEl=$('#tisExistingSearch');
    if(searchEl){
      searchEl.oninput=()=>{
        const q=searchEl.value.trim().toLocaleLowerCase('tr');
        main.querySelectorAll('.tis-existing-card').forEach(c=>{c.hidden=Boolean(q)&&!(c.dataset.search||'').includes(q)});
      };
    }
    main.querySelectorAll('[data-attach-agent]').forEach(b=>b.onclick=async()=>{
      const aid=b.dataset.attachAgent;
      if(!aid)return;
      b.disabled=true;
      try{
        // Mevcut ajanın kendi profil rolü korunur; çakışan roleOverrides eklenmez!
        const nextOverrides={...(curTeam.roleOverrides||{})};
        delete nextOverrides[aid];
        const nextState=await api('team',{
          ...curTeam,
          members:[...new Set([...curTeam.members,aid])],
          roleOverrides:nextOverrides
        });
        syncState(nextState);
        activeView='member:'+aid;
        draw();
      }finally{if(b.isConnected)b.disabled=false}
    });
    if($('#tisNewRole'))$('#tisNewRole').onchange=e=>{
      $('#tisNewName').value=suggestName(e.target.value,s.agents.map(a=>a.name),0);
    };
    if($('#tisCreateMemberBtn'))$('#tisCreateMemberBtn').onclick=async()=>{
      const roleId=$('#tisNewRole').value;
      const roleObj=roles.find(r=>r.id===roleId);
      const permKey=$('#tisNewPerm').value;
      const permEntry=PERM_MODES.find(m=>m.key===permKey)||PERM_MODES[2];
      const name=$('#tisNewName').value.trim()||suggestName(roleId,s.agents.map(a=>a.name),0);
      await api('agent',{
        name,
        role:roleId,
        template:roleId,
        roleDefinition:roleObj?.instructions||'',
        floor:curTeam.floor||1,
        scope:curTeam.scope||'project',
        engine:$('#tisNewEngine').value,
        enabled:true,
        access:permEntry.access,
        permissionMode:permEntry.key
      });
      const st=await api('state');
      const created=st.agents.findLast(a=>a.name===name&&!curTeam.members.includes(a.id));
      if(created){
        const nextState=await api('team',{
          ...curTeam,
          members:[...curTeam.members,created.id]
        });
        syncState(nextState);
        activeView='member:'+created.id;
        draw();
      }
    };
  }

  function renderMemberInspector(main,a,members,roles){
    const md=memberDisplay(s,a,curTeam);
    const isLead=curTeam.lead===a.id;
    const effRoleId=isLead?'lead':(curTeam.roleOverrides?.[a.id]||a.role||'dev');
    const roleObj=roles.find(r=>r.id===effRoleId)||roles.find(r=>r.id===a.role);
    const isPaused=Boolean(curTeam.paused?.includes(a.id)||!a.enabled);
    const busy=s.busy?.[a.id];
    const statusLabel=busy?(busy.stage||'çalışıyor'):(isPaused?'duraklatıldı':'boşta');
    const instructionsText=a.roleDefinition||roleObj?.instructions||'';
    const curPermMode=permModeOf(a,true);
    const curCopies=isLead?1:Math.max(1,Math.min(4,Number(a.parallelCopies)||1));
    const curTools=Array.isArray(a.briefTools)&&a.briefTools.length?[...a.briefTools]:['route','summarize','ask-user'];
    const teammates=members.filter(m=>m.id!==a.id);
    const allow=a.handoffs;
    const models=modelsForEngine(s,a.engine);
    const activeModel=models.find(m=>m.id===a.model);
    const efforts=activeModel?.efforts?.length?activeModel.efforts:(!a.model?[...new Set(models.flatMap(x=>x.efforts||[]))]:[]);
    const engineInfo=s.engines?.[a.engine]||{};
    const skillItems=[...(engineInfo.skills||[]).map(x=>({key:'skills:'+(typeof x==='string'?x:x.name),name:typeof x==='string'?x:x.name,kind:'Skill'})),...(engineInfo.mcp||[]).map(x=>({key:'mcp:'+(typeof x==='string'?x:x.name),name:typeof x==='string'?x:x.name,kind:'MCP'}))];
    const disabledSet=new Set(a.disabled||[]);
    const activeSkillCount=skillItems.filter(x=>!disabledSet.has(x.key)).length;
    const metrics=agentUsageMetrics(s,a.id);

    const teammateSummary=teammates.filter(t=>allow==null||allow.includes(t.id)).map(t=>memberDisplay(s,t,curTeam).roleEn).join(', ');

    main.innerHTML=`<div class="tis-member-inspector">
      <header class="tis-member-head">
        <div class="tis-member-identity">
          <div class="tis-member-avatar-wrap">${avatar(a)}<i class="dot ${busy?'warm':isPaused?'off':'ok'}"></i></div>
          <div class="tis-member-title">
            <div class="tis-member-role-row">
              <h2>${esc(md.roleEn||md.roleTop)}</h2>
              <span class="tis-member-name-pill">${esc(a.name)}</span>
              <select id="tisMemberRoleSelect" class="tis-role-inline-select" aria-label="Üye rolü" ${isLead?'disabled':''}>
                ${roles.filter(r=>isLead||r.kind!=='lead').map(r=>option(r.id,roleLabel(r),effRoleId)).join('')}
              </select>
            </div>
            <div class="tis-member-sub">
              <span>${esc(roleObj?.functionName||md.roleTitle)}</span>
              <span>·</span>
              <span class="tis-status-dot"><i class="dot ${busy?'warm':isPaused?'off':'ok'}"></i>${esc(statusLabel)}</span>
            </div>
          </div>
        </div>
        <div class="tis-member-head-actions">
          <button type="button" class="mini subtle" data-action="agent" ${idAttr(a.id)} title="Tam profil ve 3B görünüm ayarları">${icon('contact')}3B & Profil</button>
          ${!isLead?`<button type="button" class="mini subtle" id="tisMakeLeadBtn" title="Bu ajanı takım lideri yap">${icon('crown')}Lider yap</button>`:''}
          <button type="button" class="tis-pause-btn${isPaused?' is-paused':''}" id="tisPauseAgentBtn" ${isLead?'disabled title="Takım lideri duraklatılamaz"':''}>${isPaused?'Ajanı etkinleştir':'Ajanı duraklat'}</button>
          ${!isLead?`<button type="button" class="mini subtle-danger" id="tisRemoveMemberBtn" title="Bu ajanı takımdan çıkar (profili silinmez)">${icon('user-minus')}Takımdan çıkar</button>`:''}
        </div>
      </header>

      <section class="tis-block">
        <div class="studio-field-head">
          <div><span class="studio-label">TALİMATLAR</span><small>Her turda sistem istemi olarak gönderilir</small></div>
          <span class="studio-char-count" id="tisCharCount">${instructionsText.length} karakter · ${wordCount(instructionsText)} kelime</span>
        </div>
        <textarea id="tisInstructions" class="tis-instructions-area" rows="7" maxlength="16000" placeholder="Ajanın sistem talimatları ve çalışma kuralları…">${esc(instructionsText)}</textarea>
      </section>

      <div class="tis-two-col">
        <section class="tis-block">
          <div class="studio-field-head"><span class="studio-label">ENGINE</span></div>
          <div class="tis-engine-capsule">
            <label class="tis-engine-provider" title="Yapay zekâ motoru">
              ${mark(a.engine)}
              <select id="tisEngineSelect" aria-label="Motor">
                ${Object.entries(registry).map(([k,v])=>option(k,v.name,a.engine)).join('')}
              </select>
            </label>
            <div id="tisModelPickerHost" class="tis-model-host"></div>
            ${efforts.length?`<select id="tisEffortSelect" class="tis-effort-select" aria-label="Efor düzeyi">${option('','Auto',a.effort)}${efforts.map(e=>option(e,effortLabel(e),a.effort)).join('')}</select>`:''}
          </div>
          <small class="studio-sub-note">${esc(registry[a.engine]?.name||a.engine)} aşağıdaki izni uygular.</small>
        </section>

        <section class="tis-block">
          <div class="studio-field-head"><span class="studio-label">YETKİ</span></div>
          <div class="studio-perm-bar" role="radiogroup" aria-label="Çalışma yetkisi">
            ${PERM_MODES.map(m=>`<button type="button" class="studio-perm-btn${curPermMode===m.key?' is-active':''}" data-tis-perm="${esc(m.key)}" aria-pressed="${curPermMode===m.key}">${esc(m.label)}</button>`).join('')}
          </div>
          <small class="studio-sub-note" id="tisPermDesc">${esc(PERM_MODES.find(m=>m.key===curPermMode)?.desc||'')}</small>
        </section>
      </div>

      <div class="tis-two-col">
        <section class="tis-block">
          <div class="studio-field-head"><span class="studio-label">PARALEL KOPYA</span></div>
          <div class="studio-copy-row">
            <div class="studio-copy-stepper">
              <button type="button" data-tis-copy="-1" ${isLead?'disabled':''} aria-label="Kopya azalt">−</button>
              <strong id="tisCopyVal">×${curCopies}</strong>
              <button type="button" data-tis-copy="1" ${isLead?'disabled':''} aria-label="Kopya artır">+</button>
            </div>
            <small class="studio-sub-note">${isLead?'Lead her zaman tek kopya çalışır.':'Aynı anda çalışabilecek paralel kopya sayısı.'}</small>
          </div>
        </section>

        <section class="tis-block">
          <div class="studio-field-head"><span class="studio-label">ARAÇLAR</span><small>brief'te bildirilir · zorunlu tutulmaz</small></div>
          <div class="studio-tools-chips" id="tisBriefTools"></div>
        </section>
      </div>

      <section class="tis-block">
        <div class="studio-field-head">
          <div>
            <span class="studio-label">DEVREDEBİLECEĞİ AJANLAR</span>
            <small id="tisHandoffSub">${teammateSummary?esc(teammateSummary)+' ajanından iş alır':'Henüz izinli devir hedefi seçilmedi'}</small>
          </div>
        </div>
        <div class="studio-teammate-grid">
          ${teammates.map(t=>{
            const tDisp=memberDisplay(s,t,curTeam);
            const tRole=roles.find(r=>r.id===(curTeam.roleOverrides?.[t.id]||t.role));
            const permitted=allow==null||allow.includes(t.id);
            return `<button type="button" class="studio-teammate-card${permitted?' is-permitted':' is-blocked'}" data-tis-handoff="${esc(t.id)}" aria-pressed="${permitted}">
              ${avatar(t)}
              <span class="studio-teammate-copy">
                <strong>${esc(tDisp.roleEn||tDisp.roleTop)}</strong>
                <small>${esc(t.name)} · ${esc(tRole?.functionName||tDisp.roleTitle)}</small>
              </span>
              <em class="studio-permit-tag">${permitted?'izinli':'kapalı'}</em>
            </button>`;
          }).join('')||'<div class="recipient-empty">Bu takımda başka ajan yok. Sol alttan "+ Yeni ajan" ile üye ekleyebilirsin.</div>'}
        </div>
      </section>

      <section class="tis-block">
        <div class="studio-field-head">
          <div><span class="studio-label">SKILL'LER</span><small>Sonraki turda brief'e yüklenir</small></div>
          <span class="studio-char-count">${activeSkillCount} / ${skillItems.length}</span>
        </div>
        <details class="tis-skill-drawer">
          <summary class="studio-tool-add">+ skill ekle</summary>
          <div class="tis-skill-list">
            ${skillItems.length?skillItems.map(item=>{
              const on=!disabledSet.has(item.key);
              return `<label class="checkrow cap-row"><input type="checkbox" data-tis-skill="${esc(item.key)}" ${on?'checked':''}><span class="cap-name">${esc(item.name)}</span><small class="cap-src local">${esc(item.kind)}</small></label>`;
            }).join(''):'<small class="cap-empty">Bu motor için kayıtlı yerel skill veya MCP bulunamadı.</small>'}
          </div>
        </details>
      </section>

      <section class="tis-block">
        <div class="studio-field-head"><span class="studio-label">BU OTURUM</span></div>
        <div class="studio-stat-grid">
          <div class="studio-stat-cell"><small>mesaj</small><strong>${metrics.msgCount}</strong></div>
          <div class="studio-stat-cell"><small>devir</small><strong>${metrics.handoffCount}</strong></div>
          <div class="studio-stat-cell"><small>token</small><strong>${esc(metrics.tokStr)}</strong></div>
          <div class="studio-stat-cell"><small>maliyet</small><strong>${esc(metrics.costStr)}</strong></div>
        </div>
      </section>
    </div>`;

    // Bind Model Picker
    const pickerHost=$('#tisModelPickerHost');
    if(pickerHost){
      pickerHost.innerHTML=renderModelPicker({id:'tisModelPicker',name:'tisModel',value:a.model||'',models,engine:a.engine});
      bindModelPicker($('#tisModelPicker'),models,async val=>{
        await saveAgentPatch({model:val});
      });
    }

    async function saveAgentPatch(patch){
      const nextAgent={
        ...a,
        floor:a.floor||curTeam.floor||1,
        roleDefinition:$('#tisInstructions')?.value??a.roleDefinition,
        ...patch
      };
      const nextState=await api('agent',nextAgent);
      syncState(nextState);
      draw();
    }

    // Instructions live counter + blur save
    const instEl=$('#tisInstructions');
    let instTimer=null;
    instEl.oninput=()=>{
      const v=instEl.value||'';
      if($('#tisCharCount'))$('#tisCharCount').textContent=`${v.length} karakter · ${wordCount(v)} kelime`;
      clearTimeout(instTimer);
      instTimer=setTimeout(async()=>{
        const nextState=await api('agent',{...a,floor:a.floor||curTeam.floor||1,roleDefinition:instEl.value});
        syncState(nextState);
      },450);
    };

    // Role change (profil rolünü doğrudan günceller, çakışan override bırakmaz)
    $('#tisMemberRoleSelect').onchange=async e=>{
      const newRole=e.target.value;
      const rObj=roles.find(r=>r.id===newRole);
      await api('agent',{...a,floor:a.floor||curTeam.floor||1,role:newRole,template:newRole,roleDefinition:rObj?.instructions||a.roleDefinition});
      const nextOverrides={...(curTeam.roleOverrides||{})};
      delete nextOverrides[a.id];
      const nextState=await api('team',{...curTeam,roleOverrides:nextOverrides});
      syncState(nextState);
      draw();
    };

    // Make Lead (eski lider kendi profil rolüne döner)
    if($('#tisMakeLeadBtn')){
      $('#tisMakeLeadBtn').onclick=async()=>{
        const nextOverrides={...(curTeam.roleOverrides||{})};
        if(curTeam.lead&&curTeam.lead!==a.id&&nextOverrides[curTeam.lead]==='lead')delete nextOverrides[curTeam.lead];
        if(a.role!=='lead')nextOverrides[a.id]='lead'; else delete nextOverrides[a.id];
        const nextState=await api('team',{...curTeam,lead:a.id,roleOverrides:nextOverrides});
        syncState(nextState);
        draw();
      };
    }

    // Remove member from team (ajan profili korunur)
    if($('#tisRemoveMemberBtn')){
      $('#tisRemoveMemberBtn').onclick=async()=>{
        if(isLead)return;
        const nextOverrides={...(curTeam.roleOverrides||{})};
        delete nextOverrides[a.id];
        const nextState=await api('team',{
          ...curTeam,
          members:curTeam.members.filter(x=>x!==a.id),
          roleOverrides:nextOverrides
        });
        syncState(nextState);
        activeView='overview';
        draw();
      };
    }

    // Pause / resume in team
    $('#tisPauseAgentBtn').onclick=async()=>{
      if(isLead)return;
      if(!a.enabled)await api('toggle',{id:a.id});
      const nextState=await api('teamPause',{id:curTeam.id,agent:a.id});
      syncState(nextState);
      draw();
    };

    // Engine & Effort
    $('#tisEngineSelect').onchange=async e=>{
      await saveAgentPatch({engine:e.target.value,model:'',effort:''});
    };
    if($('#tisEffortSelect')){
      $('#tisEffortSelect').onchange=async e=>{
        await saveAgentPatch({effort:e.target.value});
      };
    }

    // Permission bar
    main.querySelectorAll('[data-tis-perm]').forEach(b=>b.onclick=async()=>{
      const entry=PERM_MODES.find(m=>m.key===b.dataset.tisPerm)||PERM_MODES[2];
      await saveAgentPatch({access:entry.access,permissionMode:entry.key});
    });

    // Parallel copies
    main.querySelectorAll('[data-tis-copy]').forEach(b=>b.onclick=async()=>{
      if(isLead)return;
      const nextCopies=Math.max(1,Math.min(4,curCopies+Number(b.dataset.tisCopy)));
      await saveAgentPatch({parallelCopies:nextCopies});
    });

    // Brief tools
    const renderTools=()=>{
      const box=$('#tisBriefTools');if(!box)return;
      const preset=['route','summarize','ask-user','verify','delegate'];
      const addable=preset.filter(t=>!curTools.includes(t));
      box.innerHTML=curTools.map(t=>`<span class="studio-tool-chip">${esc(t)}<button type="button" data-rm-tool="${esc(t)}" aria-label="${esc(t)} kaldır">×</button></span>`).join('')+
        (addable.length?`<button type="button" class="studio-tool-add" data-add-tool="${esc(addable[0])}">+ ekle</button>`:'');
      box.querySelectorAll('[data-rm-tool]').forEach(btnEl=>btnEl.onclick=async()=>{
        const nextTools=curTools.filter(x=>x!==btnEl.dataset.rmTool);
        await saveAgentPatch({briefTools:nextTools});
      });
      const addBtn=box.querySelector('[data-add-tool]');
      if(addBtn)addBtn.onclick=async()=>{
        const nextTools=[...curTools,addBtn.dataset.addTool];
        await saveAgentPatch({briefTools:nextTools});
      };
    };
    renderTools();

    // Handoff cards
    main.querySelectorAll('[data-tis-handoff]').forEach(card=>card.onclick=async()=>{
      const targetId=card.dataset.tisHandoff;
      const currentAllowed=allow==null?teammates.map(t=>t.id):[...allow];
      const nextAllowed=currentAllowed.includes(targetId)
        ?currentAllowed.filter(id=>id!==targetId)
        :[...currentAllowed,targetId];
      const normalized=nextAllowed.length===teammates.length?null:nextAllowed;
      await saveAgentPatch({handoffs:normalized});
    });

    // Skills toggles
    main.querySelectorAll('[data-tis-skill]').forEach(cb=>cb.onchange=async()=>{
      const capKey=cb.dataset.tisSkill;
      const nextDisabled=cb.checked
        ?(a.disabled||[]).filter(k=>k!==capKey)
        :[...new Set([...(a.disabled||[]),capKey])];
      await saveAgentPatch({disabled:nextDisabled});
    });
  }

  draw();
}

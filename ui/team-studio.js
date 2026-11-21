import {esc,btn,option,label,icon,registry,avatar,idAttr} from './shared.js';
import {modal,forms} from './forms.js';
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
 function newMember(role){const template=templates.find(t=>t.role===role);return {role,name:roles.find(r=>r.id===role)?.name||'',engine:defaultEngine,model:'',effort:'',access:template?.access||'read'}}
 function choose(recipe){preset=recipe;draft=recipe.roles.map(newMember);draw();}
 modal(team?'Takımı yeniden kur':'Takım kurulum alanı',
  '<div class="team-studio"><aside><h3>Kadro düzeni</h3><div class="team-recipes"></div>'+
  (state.agents.length&&!team?'<button type="button" data-existing>Mevcut ajanlarla kur</button>':'')+
  '</aside><section class="fields"><div class="two-fields">'+label('Takım adı','<input name="name" required maxlength="60" value="'+esc(team?.name||'')+'" placeholder="Takımın adı">')+
  label('Kapsam','<select name="scope">'+option('project','Bu proje',team?.scope||'project')+option('global','Global · Tüm projeler',team?.scope)+'</select>')+'</div>'+
  '<div class="team-draft"></div><div class="row"><select aria-label="Eklenecek rol" data-extra-role>'+roles.filter(r=>r.kind!=='lead').map(r=>option(r.id,r.name)).join('')+'</select><button type="button" data-add-role>Üye ekle</button></div><div class="row"><button type="button" data-analyze>Proje komutlarını incele</button><small class="team-analysis" role="status"></small></div></section></div>',
  '<button type="button" data-action="close">Vazgeç</button><button class="primary" type="submit">'+(team?'Yeni kadroyu uygula':'Takımı oluştur')+'</button>',
  async data=>apply(await api('setupTeam',{id:team?.id,floor,name:data.get('name'),scope:data.get('scope'),roster:draft})),
  {kind:'team-studio',glyph:'users-round'});
 const form=document.querySelector('#form');
 function draw(){
  form.querySelector('.team-recipes').innerHTML=recipes.map(r=>'<button type="button" data-recipe="'+r.id+'" aria-pressed="'+(r===preset)+'"><b>'+r.title+'</b><small>'+r.description+'</small></button>').join('');
  form.querySelector('.team-draft').innerHTML=draft.map((m,index)=>{
   const role=roles.find(r=>r.id===m.role);
   return '<article class="team-draft-member" data-member="'+index+'"><div class="row">'+avatar({look:index})+'<div><b>'+esc(role?.name)+'</b><small>'+esc(role?.functionName)+'</small></div>'+
    (index?'<button type="button" class="icon-btn" data-remove aria-label="Üyeyi çıkar">'+icon('x')+'</button>':'')+'</div><div class="team-member-fields">'+
    label('Ajan adı','<input data-part="name" required maxlength="48" value="'+esc(m.name)+'">')+
    label('Motor','<select data-part="engine">'+engines.map(([key,value])=>option(key,value.name,m.engine)).join('')+'</select>')+
    label('Model','<input data-part="model" placeholder="Motor varsayılanı" value="'+esc(m.model)+'">')+
    label('Efor','<input data-part="effort" placeholder="Otomatik" value="'+esc(m.effort)+'">')+
    '</div></article>';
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
 form.oninput=e=>{const key=e.target.dataset.part;if(key)draft[Number(e.target.closest('[data-member]').dataset.member)][key]=e.target.value};
 choose(preset);
}

export function teamOverview(state,team,apply){
 const members=team.members.map(id=>state.agents.find(a=>a.id===id)).filter(Boolean);
 const memberCard=a=>'<button type="button" class="team-map-person" data-action="agent" '+idAttr(a.id)+'>'+avatar(a)+'<span><b>'+esc(a.name)+'</b><small>'+esc(state.roles.find(r=>r.id===(team.roleOverrides?.[a.id]||a.role))?.name||'Ajan')+' · '+esc(registry[a.engine]?.name||a.engine)+'</small></span></button>';
 const lead=members.find(a=>a.id===team.lead);
 const limits=team.limits||{};
 modal(team.name,'<div class="team-studio"><aside><h3>Takım seç</h3><select id="teamStudioSelect" aria-label="Takım seç">'+state.teams.map(t=>option(t.id,t.name,team.id)).join('')+'</select><small>'+(team.scope==='global'?'Global takım':'Proje takımı')+'</small><div class="fields">'+members.map(memberCard).join('')+'</div></aside><section class="fields"><div class="row"><h3>Takım akışı</h3>'+btn('team','Takım ayarları','settings-2','mini',idAttr(team.id))+'</div><div class="team-flow">'+(lead?memberCard(lead):'')+'<div class="team-flow-branches">'+members.filter(a=>a.id!==team.lead).map(memberCard).join('')+'</div></div><div class="form-card fields"><h3>Yönlendirme ve bütçe</h3><small>'+esc((limits.parallel===false?'Sıralı':'Paralel')+' çalışma · '+(limits.steps||30)+' adım · '+(limits.turns||'Sınırsız')+' tur · '+(limits.reviews??2)+' QA düzeltmesi')+'</small></div></section></div>',
  btn('teamRebuild','Kadroyu yeniden kur','rotate-ccw','mini',idAttr(team.id))+btn('openChat','Takım sohbeti','messages-square','primary',idAttr(team.id)),null,{kind:'team-studio',glyph:'network'});
 document.querySelector('#teamStudioSelect').onchange=e=>teamOverview(state,state.teams.find(t=>t.id===e.target.value),apply);
}

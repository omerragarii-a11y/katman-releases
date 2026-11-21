import {setupTeam,teamOverview} from './team-studio.js';
import {notebook} from './notebook.js';
import {bindContext,contextFor,chatContext,roster,trace,hydrateMessageImages,setActivityView} from './composer.js';
import {memoryWindow,saveReply} from './memory.js';
import {scope,manage,usage} from './sessions.js';
import {chatView,liveDiff} from './chat-view.js';
import {$,esc,icon,btn,idAttr,heading,empty,option,stamp,mark,registry,statuses,avatar,describe} from './shared.js';
import {forms,modal,targets} from './forms.js';
import {createScene} from './scene.js';
import {chatSettings} from './chat-settings.js';
import {projectPage,projectAction,refreshOperationLogs} from './projects.js';
const api=(op,p)=>window.katman.do(op,p);
const menus=[
  ['STÜDYO',[['office','Ofis','layers'],['agents','Ajanlar ve roller','contact'],['teams','Takımlar','users'],['chat','Sohbetler','messages-square']]],
  ['ÇALIŞMA',[['tasks','Görev panosu','columns-3'],['reports','Raporlar','notebook-text'],['decisions','Kararlar','git-pull-request-arrow']]],
  ['PROJE',[['files','Dosyalar','folder-tree'],['git','Kaynak kontrolü','git-branch'],['terminal','Terminal','terminal'],['operations','İşlemler','play']]]
];
const names=Object.fromEntries(menus.flatMap(m=>m[1].map(([k,n])=>[k,n])));names.motors='Motorlar';
names.projects='Projeleri yönet';
let s,page='office',floor=1,mode='iso',scene,sceneKey='',agentTab='people',chatId='',term,timer,termId='shell',frame=0,treeRel='',filePreview='',repoInfo,gitPreview='',fileReq=0,gitReq=0,project='',lastChat='',feedSeen=Number(localStorage.getItem('seen')||0);
let gitTab='changes';
let outdoorVisible=localStorage.getItem('campus-outside')!=='off',campusWeather=localStorage.getItem('campus-weather')==='rain'?'rain':'clear';
let termSplit='', panes=[],selectedTeam='',focusedAgent='';
const terminalViews=new Map(),termBuffers=new Map();
const draft=new Map();const thumbCache=new Map();const pendingThumbs=new Set();
const getAgent=k=>s.agents.find(a=>a.id===k);
const targetName=k=>getAgent(k)?.name||s.teams.find(t=>t.id===k)?.name||'Atanmamış';
const roleName=k=>s.roles.find(r=>r.id===k)?.name||'Uzman';
const toast=m=>{clearTimeout(timer);$('#toast').textContent=m;timer=setTimeout(()=>$('#toast').textContent='',4400)};
const errorMsg=e=>String(e?.message||e).replace(/^Error invoking remote method 'office': Error: /,'');
function go(p){
  if(!names[p])return;
  if(page==='chat'&&$('#chatInput'))draft.set(chatKey(),$('#chatInput').value);
  if(page!==p){focusedAgent='';scene?.dispose();scene=null;sceneKey='';}
  page=p;render(true);
}
function apply(state){
  if(!state?.agents)return;
  if(project && state.project!==project){endTermUI();floor=1;focusedAgent='';scene?.view(mode);chatId='';treeRel='';gitTab='changes';repoInfo=null;filePreview='';gitPreview='';draft.clear();sceneKey='';if(page==='files')setTimeout(()=>loadTree(''));if(page==='git')setTimeout(loadRepo)}
  project=state.project;s=state;floor=Math.min(floor,s.floors.length)||1;
  if(![...s.teams,...s.agents].some(entry=>entry.id===chatId))chatId=s.teams[0]?.id||s.agents[0]?.id||'';
  if(focusedAgent&&!s.agents.some(a=>a.id===focusedAgent)){focusedAgent='';scene?.view(mode)}
  cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>render(false));
}
function nav(){
  $('#navigation').innerHTML=menus.map(([group,items])=>`<div class="navgroup">${group}</div>${items.map(([k,n,i])=>`<button data-page="${k}" class="${k===page?'active':''}">${icon(i)}${n}</button>`).join('')}`).join('');
  $('.nav-bottom [data-page]').classList.toggle('active',page==='motors');$('#workspaceName').textContent=s.projects?.find(p=>p.folder===s.project)?.name||s.project.split(/[\\/]/).pop();$('#crumb').textContent=names[page];
  $('#bellCount').classList.toggle('on',s.feed.some(f=>f.time>Number(localStorage.getItem('notices:'+s.project)||0)&&['done','question','error'].includes(f.type))||engineUpdates().some(([k,e])=>localStorage.getItem('update:'+k)!==e.availableUpdate));$('#motorDot').className='dot '+(Object.values(s.engines).some(e=>e.installed)?'':'off');
}
function render(force){
  if(!s)return;nav();$('#main').hidden=page==='terminal';$('#terminalPage').hidden=page!=='terminal';
  if(page==='terminal'){drawTermTabs();if(force)initTerminal();return}
  if(page==='office')return office();
  if(page==='agents')return agents();
  if(page==='teams')return teams();
  if(page==='projects'||page==='operations')return projectPage(s,page==='operations');
  if(page==='motors')return motors();
  if(page==='tasks')return board();
  if(page==='reports'||page==='decisions')return records();
  if(page==='chat')return chat(force);
  if(page==='files'&&(force||!$('#fileStructure')))return files();
  if(page==='git'&&(force||!$('#gitBox')))return gitPage();
}
function floorTeams(){return s.teams.filter(t=>(t.floor||getAgent(t.lead)?.floor||1)===floor)}
function floorPeople(){const team=floorTeams().find(t=>t.id===selectedTeam);return team?team.members.map(getAgent).filter(Boolean):s.agents.filter(a=>a.floor===floor).slice(0,10)}
const activeCount=()=>Object.keys(s.busy).length;
const feedIcons={plan:'list-checks',done:'circle-check',question:'message-circle-question',tool:'square-terminal',handoff:'route',error:'circle-alert'};
function feedRows(items){
  return items.length?items.map(e=>`<div class="feedrow"><div class="event-icon">${icon(feedIcons[e.type]||'activity')}</div><div class="clip"><b>${esc(e.title)}</b><small class="timeline-title">${esc([getAgent(e.agent)?.name,s.tasks.find(t=>t.id===e.task)?.title].filter(Boolean).join(' · '))}</small>${e.detail?'<details><summary><small>Ayrıntı</small></summary><div class="bodytext">'+esc(e.detail)+'</div></details>':''}</div><time>${stamp(e.time)}</time></div>`).join(''):empty('Henüz bir çalışma başlamadı','İlk görevi bir ajana veya takıma gönder. Devirleri ve araç kullanımını burada izleyebilirsin.','activity');
}
function setupSide(){
  return `<div class="setup"><div class="eyebrow">İLK KURULUM</div><h2>Motorlarını bağla</h2><p>Yerel CLI oturumların bu ofiste kullanılabilir. Motor seçerek hesabını bağlayabilirsin.</p>${Object.entries(registry).map(([k,r])=>{const e=s.engines[k];return `<div class="engine-row">${mark(k)}<div class="engine-name"><b>${r.name}</b><small>${e?.installed?esc(e.auth||'Kurulu'):e?'Kurulu değil':'Taranıyor…'}</small></div>${e?btn('engineCmd',e.installed?'Bağlan':'Kur','', 'mini',`data-engine="${k}" data-kind="${e.installed?'login':'install'}"`):''}</div>`}).join('')}${btn('setup','Ofise geç','arrow-right','primary')}</div>`;
}
function office(){
  const teams=floorTeams(),team=teams.find(t=>t.id===selectedTeam)||teams[0];
  selectedTeam=team?.id||'';
  const people=floorPeople(),busy=people.filter(a=>s.busy[a.id]).length;
  if(!$('#diorama')){
    $('#main').innerHTML=heading('OFİS YÖNETİMİ','Ofis görünümü',btn('floor','Kat ekle','layers-2','subtle')+btn('task','Görev ver','plus','primary'))+`<div class="office-grid"><section class="panel scene-panel"><div class="panel-head"><div class="meta"><span class="floor-num">${icon('building-2')}</span><div><select id="floorSelect" hidden aria-label="Kat seç"></select><button id="floorButton" data-action="floorMenu" class="floor-pick" aria-label="Kat seç ve yönet"></button><small id="floorCaption" class="stat"></small></div></div><div class="segment"><details class="campus-settings"><summary aria-label="Çevre ayarları">${icon('trees')} Çevre</summary><div><label><input id="campusOutside" type="checkbox"> Dış alanları göster</label><label>Hava <select id="campusWeather"><option value="clear">Açık</option><option value="rain">Yağmurlu</option></select></label></div></details>${btn('iso','3B İzometrik')+btn('top','Üstten')}</div></div><div class="scene-wrap"><div id="diorama" class="scene-host"></div><div class="scene-room-label" id="sceneRoomLabel"></div><span class="scene-tag"><i class="dot"></i> OFİS CANLI</span><div class="scene-tools">${btn('resetOffice','','maximize-2','','aria-label="Haritaya dön" title="Haritaya dön"')}${btn('zoomOut','','minus','','aria-label="Uzaklaştır" title="Uzaklaştır"')+btn('zoomIn','','plus','','aria-label="Yakınlaştır" title="Yakınlaştır"')+btn('rotate','','rotate-cw','','aria-label="Döndür" title="Döndür"')}</div></div><div class="panel-foot"><span class="row">${icon('mouse-pointer-2')}Odayı seç · Ajana ulaşmak için masasına tıkla</span><span id="officeCounter" class="mono"></span></div></section><aside id="officeRail" class="panel right-rail"></aside></div><div class="section-start"><div class="section-title"><h2>Çalışma akışı</h2>${btn('inbox','Tüm hareketler','arrow-up-right','linkbtn')}</div><div class="panel" id="officeFeed"></div></div>`;
    scene=createScene($('#diorama'),id=>inspectAgent(id),id=>{if(!id)return setupTeam(s,floor,apply);focusedAgent='';selectedTeam=id;office();scene.focusRoom(id)});scene.view(mode);scene.exterior(outdoorVisible,campusWeather);sceneKey='';
    const outside=$('#campusOutside'),weather=$('#campusWeather');outside.checked=outdoorVisible;weather.value=campusWeather;weather.disabled=!outdoorVisible;
    const applyEnvironment=()=>{outdoorVisible=outside.checked;campusWeather=weather.value;weather.disabled=!outdoorVisible;localStorage.setItem('campus-outside',outdoorVisible?'on':'off');localStorage.setItem('campus-weather',campusWeather);scene.exterior(outdoorVisible,campusWeather)};
    outside.onchange=weather.onchange=applyEnvironment;
    $('#floorSelect').onchange=e=>{floor=Number(e.target.value);render()};
  }
  const floorOpts=s.floors.map((f,i)=>option(i+1,floor===i+1?f:(i+1)+'. kat · '+f,floor)).join('');if($('#floorSelect').innerHTML!==floorOpts)$('#floorSelect').innerHTML=floorOpts;
  $('#sceneRoomLabel').textContent=s.floors[floor-1];
  $('#floorButton').innerHTML=esc(s.floors[floor-1])+' '+icon('chevron-down');$('#floorCaption').textContent='KAT '+String(floor).padStart(2,'0')+'  /  '+people.length+' MASA';$('#officeCounter').textContent=busy+' çalışıyor · '+people.filter(a=>a.enabled&&!s.busy[a.id]).length+' hazır';
  document.querySelectorAll('.segment > button').forEach(b=>b.classList.toggle('selected',b.dataset.action===mode));
  const rooms=teams.slice(0,4).map(t=>({id:t.id,name:t.name,lead:t.lead,agents:t.members.map(getAgent).filter(Boolean)}));
  const key=JSON.stringify([rooms,s.busy,selectedTeam,floor]);if(key!==sceneKey){scene.update(rooms,s.busy,selectedTeam);sceneKey=key}
  $('#officeRail').innerHTML=!s.setup?setupSide():`<div class="rail-top"><div class="row"><h2>Takım odası</h2><span class="count">${String(people.length).padStart(2,'0')}</span></div>${btn('agent','','user-plus','icon-btn','aria-label="Ajan oluştur" title="Ajan oluştur"')}</div>${teams.length?'<label class="room-select">Takım<select id="roomTeamSelect">'+teams.map(t=>option(t.id,t.name,selectedTeam)).join('')+'</select></label>':''}<div class="roster">${people.map(a=>`<button class="person" data-action="inspect" ${idAttr(a.id)}>${avatar(a)}<span class="text"><b>${esc(a.name)}</b><small>${esc(s.busy[a.id]?.stage||roleName(a.role))} · ${registry[a.engine].name}</small></span><i class="dot ${s.busy[a.id]?'warm':a.enabled?'':'off'}" title="${s.busy[a.id]?'Çalışıyor':a.enabled?'Hazır':'Kapalı'}"></i></button>`).join('')||empty('Bu kat boş','İlk masayı kurmak için ajan oluştur.','armchair')}</div><div class="rail-bottom"><small>${esc(s.projects.find(p=>p.id===team?.workspace)?.name||'Takım sohbeti')}</small><div style="margin:5px 0 10px"><b>${esc(team?.name||'Takım oluştur')}</b></div>${btn('openChat','Sohbeti aç','messages-square','subtle',idAttr(team?.id||''))}</div>`;
  if(focusedAgent){const a=getAgent(focusedAgent);if(a)$('#officeRail').innerHTML='<div class="content-pad fields"><h2>'+esc(a.name)+'</h2>'+agentDetails(a)+'<div class="row">'+agentActions(a.id)+'</div>'+btn('resetOffice','Ofise dön','maximize-2','mini')+'</div>'}
  if($('#roomTeamSelect'))$('#roomTeamSelect').onchange=e=>{selectedTeam=e.target.value;office();scene.focusRoom(selectedTeam)};
  $('#officeFeed').innerHTML=feedRows(s.feed.slice(-3).reverse());
}
function modelInfo(a){return '<span class="badge">'+esc(a.model||'Motor varsayılanı')+'</span><span class="badge">Efor · '+esc(a.effort||'Otomatik')+'</span>'}
function agentActions(id){return btn('agent','Ayarlar','settings-2','',idAttr(id))+btn('openChat','Ajana yaz','message-circle','primary',idAttr(id))}
function agentDetails(a){
  const u=s.usage[a.id],b=s.busy[a.id],last=s.feed.filter(e=>e.agent===a.id).slice(-4).reverse();
  return `<div class="fields"><div class="cardtop row">${avatar(a)}<div><h3>${esc(roleName(a.role))}</h3><small>${esc(s.floors[a.floor-1])} · ${registry[a.engine].name}</small></div></div><div class="chips"><span class="badge tint">${esc(b?.stage||(a.enabled?'Hazır':'Göreve kapalı'))}</span>${modelInfo(a)}</div><div class="info-text">${esc(a.description||'')}<span> · ${esc({read:'Salt okunur',write:'Dosya düzenleme',full:'Tam erişim'}[a.access]||(a.write?'Dosya düzenleme':'Salt okunur'))}</span></div><div><small>Motorun bildirdiği kullanım</small><div>${(u?.tokens||0).toLocaleString('tr-TR')} token · ${u?.turns||0} tur</div></div>${last.length?'<div><h3>Son hareketler</h3>'+feedRows(last)+'</div>':''}</div>`;
}
function inspectAgent(id){
  const a=getAgent(id);if(!a)return;
  if(page==='office'&&scene?.focusAgent(id,selectedTeam)){focusedAgent=id;return office()}
  modal(a.name,agentDetails(a),agentActions(id));
}
function agents(){
  const roles=agentTab==='roles';
  if(!(roles?s.roles:s.agents).length){
    $('#main').innerHTML=heading('STÜDYO','Ajanlar ve roller',btn(roles?'role':'agent',roles?'Rol oluştur':'Ajan oluştur','plus','primary'))+
      '<div class="tabs">'+btn('peopleTab','Ajanlar · '+s.agents.length,'contact',roles?'':'selected')+btn('rolesTab','Roller · '+s.roles.length,'badge-check',roles?'selected':'')+'</div>'+
      '<div class="panel content-pad">'+empty(roles?'Bu projenin rol listesi boş':'Bu projede henüz ajan yok',roles?'Bir şablon seçerek veya kendi talimatlarını yazarak rol ekle.':'Bir profil oluşturabilir veya takım kurulumundan başlayabilirsin.',roles?'badge-check':'contact')+(!roles?btn('roomAdd','Takım kur','users','primary'):'')+'</div>';return;
  }
  $('#main').innerHTML=heading('STÜDYO','Ajanlar ve roller',btn(roles?'role':'agent',roles?'Rol oluştur':'Ajan oluştur','plus','primary'))+`<div class="tabs">${btn('peopleTab','Ajanlar · '+s.agents.length,'contact',roles?'':'selected')+btn('rolesTab','Roller · '+s.roles.length,'badge-check',roles?'selected':'')}</div><div class="grid-cards">${roles?s.roles.map(r=>`<article class="card panel"><div class="cardtop"><div class="square">${icon(r.kind==='lead'?'crown':r.kind==='qa'?'list-checks':'briefcase-business')}</div><h2>${esc(r.name)}</h2></div><p class="info-text">${esc(r.instructions)}</p><div class="cardfoot"><small>${s.agents.filter(a=>a.role===r.id).length} ajan</small>${btn('role','Düzenle','pencil','mini',idAttr(r.id))}</div></article>`).join(''):s.agents.map(a=>`<article class="card panel"><div class="cardtop">${avatar(a)}<div class="grow"><h2>${esc(a.name)}</h2><small>${esc(roleName(a.role))}</small></div>${btn('agent','','settings-2','icon-btn',idAttr(a.id)+' aria-label="Ajanı düzenle"')}</div><div class="chips"><span class="badge">${registry[a.engine].name}</span><span class="badge">${a.floor}. kat</span><span class="badge ${a.scope==='global'?'tint':''}">${a.scope==='global'?'Global':'Bu proje'}</span>${modelInfo(a)}</div><div class="cardfoot">${btn('toggle',a.enabled?'Göreve açık':'Kapalı',a.enabled?'toggle-right':'toggle-left','mini',idAttr(a.id))}${btn('openChat','Sohbet','message-circle','mini',idAttr(a.id))}</div></article>`).join('')}</div>`;
}
function teams(){
  if(!s.teams.length){$('#main').innerHTML=heading('STÜDYO','Takımlar',btn('roomAdd','Takım kur','plus','primary'))+'<div class="panel content-pad">'+empty('Bu projede henüz takım yok','İlk kadronu oluşturmak için takım kurulumunu aç.','users')+'</div>';return}

  $('#main').innerHTML=heading('STÜDYO','Takımlar',btn('team','Takım oluştur','plus','primary'))+'<div class="grid-cards">'+s.teams.map(t=>`<article class="panel card"><div class="cardtop"><div class="square">${icon('users')}</div><h2 class="grow">${esc(t.name)}</h2><span class="badge ${t.scope==='global'?'tint':''}">${t.scope==='global'?'Global':'Bu proje'}</span>${btn('team','','settings-2','icon-btn',idAttr(t.id)+' aria-label="Takımı düzenle"')}</div><p class="info-text">${esc(t.description)}</p><small>Takım lideri</small><div style="margin:5px 0 14px"><b>${esc(getAgent(t.lead)?.name)}</b></div><div class="chips" style="flex-wrap:wrap">${t.members.map(getAgent).filter(Boolean).map(a=>`<button class="badge" data-action="teamPause" data-id="${t.id}" data-agent="${a.id}" ${a.id===t.lead?'disabled':''} title="Takım görevlerine katılım"><i class="dot ${a.enabled&&!t.paused?.includes(a.id)?'':'off'}"></i>${esc(a.name)} · ${esc(a.id===t.lead?'Lider':roleName(t.roleOverrides?.[a.id]||a.role))}</button>`).join('')}</div><div class="cardfoot">${btn('teamOverview','Genel bakış','network','mini',idAttr(t.id))}${btn('assignedTask','Görev ver','send','mini',idAttr(t.id))}${btn('openChat','Takım sohbeti','messages-square','mini',idAttr(t.id))}</div></article>`).join('')+'</div>';
}
function command(k,kind,title,cls='mini'){return btn('engineCmd',title,kind==='login'?'key-round':'download',cls,`data-engine="${k}" data-kind="${kind}"`)}
function motors(){
  const tokens={};
  for(const task of s.tasks)for(const metric of task.metrics||[])if(metric.engine&&metric.known)tokens[metric.engine]=(tokens[metric.engine]||0)+metric.tokens;
  $('#main').innerHTML=heading('BAĞLANTILAR','Motorlar',btn('scan',s.scanning?'Taranıyor…':'Yeniden tara','refresh-cw','',s.scanning?'disabled':''))+`<div class="grid-cards">${Object.entries(registry).map(([k,r])=>{const e=s.engines[k],q=e?.quota||{};return `<article class="panel card engine-card"><div class="engineHeader">${mark(k)}<div><h2>${r.name}</h2><small>${r.vendor}</small></div></div><div class="row"><span class="badge ${e?.installed?'tint':''}">${e?.installed?'Kurulu':e?'Kurulu değil':'Taranıyor'}</span>${e?.auth?'<span class="badge">'+esc(e.auth)+(e.accountKind?' · '+esc(e.accountKind):'')+'</span>':''}</div><div class="tagline">SÜRÜM</div><small class="mono">${esc(e?.version||'—')}</small><div class="tagline">MODELLER VE YETENEKLER</div><small>${e?.models?.length||0} model · ${e?.skills?.length||0} yetenek · ${e?.mcp?.length||0} MCP</small><div class="tagline">KULLANIM LİMİTİ</div>${(k==='claude'?[q.primary||{windowDurationMins:300},q.secondary||{windowDurationMins:10080}]:[q.primary,q.secondary].filter(Boolean)).map(v=>`<small>${v.windowDurationMins===10080?'Haftalık':v.windowDurationMins?Math.round(v.windowDurationMins/60)+' saat':'Dönem'} · ${Number.isFinite(v.usedPercent)?'%'+Math.round(v.usedPercent)+' kullanıldı':'Veri bekleniyor'}</small>${Number.isFinite(v.usedPercent)?'<div class="progress"><i style="width:'+Math.min(100,Math.max(0,v.usedPercent))+'%"></i></div>':''}${v.resetsAt?'<small>Sıfırlama '+stamp(v.resetsAt*1000)+'</small>':''}`).join('')||'<small>Bu motor için sağlayıcı kota yüzdesi gelmedi.</small>'}<small>Bu projede kaydedilen kullanım · ${tokens[k]===undefined?'—':tokens[k].toLocaleString('tr-TR')+' token'}</small><div class="cardfoot"><div class="row">${e?.installed?command(k,'login',e.auth==='Bağlı'?'Hesap değiştir':'Bağlan')+command(k,'update','Güncelle'):command(k,'install','Kur','primary mini')}</div>${btn('docs','','book-open','icon-btn',idAttr(k)+' aria-label="Resmî belgeler"')}</div></article>`}).join('')}</div>`;
}
function board(){
  const cols=['#a6b0a1','#dfad7e','#b5a2d4','#b5d692','#df9280'];
  $('#main').innerHTML=heading('ÇALIŞMA','Görev panosu',btn('task','Yeni kart','plus','primary'))+'<div class="lanegrid">'+statuses.map((status,i)=>{const items=s.tasks.filter(t=>t.status===status).slice().reverse();return `<section class="lane" data-lane="${status}"><h3><i class="dot" style="background:${cols[i]}"></i>${status}<span class="count">${items.length}</span></h3>${items.map(t=>{const photo=t.files?.find(f=>/\.(png|webp|jpe?g|gif)$/i.test(f.name));return `<button class="taskcard" data-action="task" ${idAttr(t.id)} draggable="${!s.running.includes(t.id)}">${photo?'<img class="preview-img" style="max-height:110px;margin-bottom:7px" data-thumb="'+esc(photo.path)+'" alt="'+esc(photo.name)+'" hidden>':''}<b>${esc(t.title)}</b>${t.description?'<small>'+esc(t.description.slice(0,100))+'</small>':''}<span class="chips"><span class="badge">${esc(targetName(t.target))}</span>${t.files?.length?'<small>'+icon('paperclip')+' '+t.files.length+'</small>':''}</span>${t.error?'<small class="work-error">'+esc(t.error.slice(0,70))+'</small>':''}</button>`}).join('')}</section>`}).join('')+'</div>';
  for(const el of document.querySelectorAll('[data-thumb]')){const f=el.dataset.thumb;if(thumbCache.has(f)){if(thumbCache.get(f)){el.src=thumbCache.get(f);el.hidden=false}}else if(!pendingThumbs.has(f)){pendingThumbs.add(f);api('previewAttachment',{path:f}).then(v=>{thumbCache.set(f,v.image||'');if(thumbCache.size>20)thumbCache.delete(thumbCache.keys().next().value);if(el.isConnected&&v.image){el.src=v.image;el.hidden=false}}).catch(()=>{}).finally(()=>pendingThumbs.delete(f))}}
}
function records(){
  const isReport=page==='reports',items=(isReport?s.reports:s.decisions).slice().reverse();
  $('#main').innerHTML=heading('ÇALIŞMA',names[page])+(!items.length?'<div class="panel">'+empty(isReport?'Henüz rapor yok':'Henüz karar yok',isReport?'Tamamlanan görevlerin teslim raporları burada görünür.':'Liderin planları ve ajanların senden beklediği yanıtlar burada görünür.',isReport?'notebook-text':'git-pull-request-arrow')+'</div>':'<div class="simple-list">'+items.map(r=>`<article class="panel record"><div class="section-title"><div><small>${stamp(r.time)} · ${esc(targetName(r.target||r.agent))}</small><h3 style="margin-top:5px">${esc(r.title)}</h3></div>${isReport?btn('report','Raporu aç','arrow-up-right','mini',idAttr(r.id)):r.status==='Yanıt bekleniyor'?btn('answer','Yanıtla','reply','primary mini',idAttr(r.id)):'<span class="badge">'+esc(r.status)+'</span>'}</div><div class="bodytext">${esc(isReport?r.text.slice(0,280):r.answer||r.detail||'')}</div></article>`).join('')+'</div>');
}
let stopImageObserver;
const selectedSessions=new Map();
const sessionId=()=>selectedSessions.get(JSON.stringify([s.project,chatId]))||'';
const chatKey=()=>JSON.stringify([s.project,chatId,sessionId()]);
function chat(force){
  const session=sessionId(),key=chatKey(),view=scope(s,chatId,session),ctx=chatContext(s.project,key);
  const expanded=new Set([...document.querySelectorAll('#ctxRoster [data-activity][open]')].map(el=>el.dataset.activity));
  const msgs=view.messages;
  const team=s.teams.find(t=>t.id===chatId),individual=getAgent(chatId);const k=JSON.stringify([chatId,session,s.sessions,view.feed.at(-1)?.id,view.reports.some(r=>r.memoryPending),msgs.length,s.running,s.busy,s.decisions.map(d=>d.status),s.reports.length,s.agents.map(a=>[a.name,a.model,a.engine,a.effort,a.enabled,a.look,a.color,a.gender,a.details]),s.teams]);
  if(!force&&lastChat===k&&$('#chatInput')){const opened=$('#ctxTrace details')?.open;$('#ctxTrace').innerHTML=trace(view,chatId);if(opened===false&&$('#ctxTrace details'))$('#ctxTrace details').open=false;$('#ctxRoster').innerHTML=roster(view,chatId,expanded);if($('#ctxDiff'))$('#ctxDiff').innerHTML=liveDiff(view,Object.keys(view.busy||{}).length);return;}
  const old=$('#chatInput');if(old&&old.dataset.key===key)draft.set(key,old.value);
  const oldLog=$('#chatLog'),wasBottom=!oldLog||oldLog.scrollHeight-oldLog.scrollTop-oldLog.clientHeight<45,oldY=oldLog?.scrollTop||0,focused=old&&document.activeElement===old;
  lastChat=k;
  $('#main').innerHTML=heading('STÜDYO','Sohbetler')+chatView(view,chatId,draft.get(key),msgs,session,ctx);$('#chatInput').dataset.key=key;
  $('#ctxRoster').innerHTML=roster(view,chatId,expanded);
  $('#chatInspector')?.addEventListener('click',e=>{const b=e.target.closest('[data-activity-view]');if(!b)return;setActivityView(b.dataset.activityView);chat(true)});
  stopImageObserver?.();stopImageObserver=hydrateMessageImages($('#chatLog'));
  bindContext($('#chatContext'),ctx,e=>toast(errorMsg(e)),$('#composer'));
  $('#chatLog').scrollTop=wasBottom?$('#chatLog').scrollHeight:oldY;if(focused)$('#chatInput').focus();
  $('#composer').onchange=e=>{
    const input=e.target;
    if(input.name==='approval'){ctx.approval=input.value;const details=input.closest('details');details.querySelector('summary').lastChild.textContent=' '+input.nextElementSibling.querySelector('strong').textContent;details.open=false}
    if(input.name==='autoHandoff'){ctx.autoHandoff=input.checked;$('#chatInput').placeholder=input.checked?'Ekibe yaz · Lider yönlendirir':'Takım liderine yaz'}
    if(input.name==='autoApprove')ctx.autoApprove=input.checked;
  };
  $('#composer').onsubmit=async e=>{e.preventDefault();const text=$('#chatInput').value.trim();if(!text)return;const target=chatId;try{await api('task',{description:text,target,session,...ctx,run:true});Object.assign(ctx,contextFor());draft.delete(key);if(chatKey()===key&&$('#chatInput')){$('#chatInput').value='';chat(true)}}catch(err){toast(errorMsg(err))}};
  const picker=$('.chat-recipient'),search=$('#recipientSearch');
  search.oninput=()=>{for(const b of picker.querySelectorAll('[data-recipient]'))b.hidden=!b.dataset.recipient.toLocaleLowerCase('tr').includes(search.value.toLocaleLowerCase('tr'))};
  picker.addEventListener('toggle',()=>{if(picker.open)search.focus()});
  picker.onkeydown=e=>{
    if(e.key==='Escape'){picker.open=false;$('#chatInput').focus();return}
    const visible=[...picker.querySelectorAll('[data-recipient]:not([hidden])')];
    const index=visible.indexOf(document.activeElement);
    if(e.key==='Enter'&&e.target===search&&visible.length){e.preventDefault();visible[0].click()}
    if(['ArrowUp','ArrowDown'].includes(e.key)&&visible.length){e.preventDefault();visible[Math.max(0,Math.min(visible.length-1,index+(e.key==='ArrowDown'?1:-1)))].focus()}
  };
  $('#chatInput').addEventListener('keydown',e=>{if(e.key==='@'&&!e.target.value.trim()){e.preventDefault();picker.open=true}});
  $('#chatInput').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('#composer').requestSubmit()}};
}
function files(){
  $('#main').innerHTML=heading('PROJE','Dosyalar',btn('notebook','Not defteri','notebook-pen')+btn('project','Klasör aç','folder-open'))+`<div class="split"><section class="panel"><div class="panel-head"><h3>Proje ağacı</h3>${btn('parent','','arrow-up','icon-btn','aria-label="Üst klasör"')}</div><div class="file-list" id="fileStructure"></div></section><section class="panel"><div class="panel-head"><b id="fileName">Önizleme</b></div><div class="content-pad file-preview" id="fileContent"></div></section></div>`;
  $('#fileContent').innerHTML=filePreview||empty('Dosya seç','Metin dosyalarını ve görselleri buradan inceleyebilirsin.','file');void loadTree(treeRel);
}
async function loadTree(rel){
  const host=$('#fileStructure');if(!host)return;treeRel='';const root=document.createElement('div');host.replaceChildren(root);
  async function expand(parent,folder){const list=await api('tree',{rel:folder});if(!parent.isConnected)return;
    for(const x of list){if(!x.dir){parent.insertAdjacentHTML('beforeend',btn('file',esc(x.name),'file-code-2','listbtn','data-rel="'+esc(x.rel)+'"'));continue}
      const node=document.createElement('details');node.className='treebranch';node.dataset.rel=x.rel;node.innerHTML='<summary>'+icon('folder')+' '+esc(x.name)+'</summary><div></div>';parent.append(node);node.ontoggle=()=>{const sub=node.lastElementChild;if(node.open&&!node.dataset.loaded){node.dataset.loaded='1';expand(sub,x.rel).catch(e=>{delete node.dataset.loaded;toast(errorMsg(e))})}};
    }
  }try{await expand(root,'')}catch(e){toast(errorMsg(e))}
}
document.addEventListener('contextmenu',async e=>{
  const entry=e.target.closest('#fileStructure [data-rel]');
  if(!entry)return;
  e.preventDefault();
  const rel=entry.dataset.rel,project=s.project;
  try{
    const mode=await api('fileMenu',{rel});
    if(!mode)return;
    const name=rel.split(/[\\/]/).at(-1);
    const rename=mode==='rename';
    const body=rename?'<label class="field">Yeni ad<input name="name" required maxlength="255" value="'+esc(name)+'"></label>':'<p>'+esc(name)+' Geri Dönüşüm Kutusu’na taşınacak.</p>';
    modal(rename?'Yeniden adlandır':'Geri Dönüşüm Kutusu’na taşı',body,'<button class="'+(rename?'primary':'danger')+'">'+(rename?'Kaydet':'Taşı')+'</button>',async f=>{
      await api('fileEdit',{project,rel,mode,name:f.get('name')});filePreview='';files();
    });
  }catch(error){toast(errorMsg(error))}
});
async function file(rel){
  const n=++fileReq,p=await api('file',{rel});if(page!=='files'||n!==fileReq)return;$('#fileName').textContent=rel;filePreview=p.image?`<img class="preview-img" alt="Dosya önizlemesi" src="${p.image}">`:`<pre class="code">${esc(p.text)}</pre>`;$('#fileContent').innerHTML=filePreview;
}
async function loadRepo(){const n=++gitReq;try{const r=await api('git');if(n!==gitReq)return;repoInfo=r;if(page==='git')gitPage(false)}catch(e){toast(errorMsg(e))}}
function gitPage(reload=true){
  $('#main').innerHTML=heading('PROJE','Kaynak kontrolü',command('github','login','GitHub hesabı')+btn('gitRefresh','Yenile','refresh-cw'))+'<div id="gitBox"></div>';
  if(reload){void loadRepo();return}
  if(!repoInfo)return;
  if(repoInfo.noRepo){$('#gitBox').innerHTML='<div class="panel card"><div class="engineHeader"><span class="channel-team">'+icon('git-branch')+'</span><div><h2>Bu klasörde Git deposu yok</h2><small>'+esc(s.project)+'</small></div></div><div class="row">'+btn('initGit','Yerel depo başlat','git-branch','primary')+btn('project','Projeleri yönet','folder-open')+'</div></div>';return}
  if(repoInfo.error){$('#gitBox').innerHTML='<div class="panel card"><h2>Git deposu açılamadı</h2><p class="work-error">'+esc(repoInfo.error)+'</p>'+btn('gitRefresh','Tekrar dene','refresh-cw')+'</div>';return}
  const rows=(title,list,staged)=>`<div class="navgroup">${title} · ${list.length}</div>${list.map(f=>`<div class="row" style="padding:2px 7px"><button class="listbtn" data-action="diff" data-name="${esc(f.name)}" data-staged="${staged}" data-code="${esc(f.code)}"><span class="badge mono">${esc(f.code.trim())}</span><span class="clip">${esc(f.name)}</span></button>${btn(staged?'unstage':'stage','',staged?'minus':'plus','icon-btn',`data-name="${esc(f.name)}" aria-label="${staged?'Hazırlıktan çıkar':'Commit için hazırla'}"`)}</div>`).join('')}`;
  const staged=repoInfo.files.filter(f=>![' ','?','!'].includes(f.code[0])),changes=repoInfo.files.filter(f=>f.code[1]!==' ');
  const tabs='<div class="tabs git-tabs">'+[['changes','Değişiklikler · '+repoInfo.files.length,'git-compare'],['history','Geçmiş','history'],['stash','Zula','archive']].map(([id,title,glyph])=>btn('gitTab',title,glyph,gitTab===id?'selected':'',idAttr(id))).join('')+'</div>';
  if(gitTab!=='changes'){
    const lines=(repoInfo[gitTab]||'').split('\n').filter(Boolean);
    $('#gitBox').innerHTML=tabs+'<section class="panel content-pad"><h3>'+esc(repoInfo.branch||'HEAD')+'</h3>'+(lines.map(line=>{const [id,...details]=line.split('\t');return '<div class="feedrow"><span class="badge mono">'+esc(id)+'</span><div>'+esc(details.join(' · '))+'</div></div>'}).join('')||'<p>Bu bölümde kayıt yok.</p>')+'</section>';return;
  }
  $('#gitBox').innerHTML=tabs+`<div class="split"><section class="panel"><div class="panel-head"><h3 class="row">${icon('git-branch')}${esc(repoInfo.branch||'HEAD')}</h3>${changes.length?btn('stageAll','Tümünü hazırla','list-checks','mini'):''}</div><div class="file-list">${rows('HAZIRLANAN',staged,true)}${rows('DEĞİŞİKLİKLER',changes,false)}</div><form id="commitForm" class="fields content-pad"><label class="field">Commit mesajı<textarea required name="message" rows="2" placeholder="Değişikliği özetle"></textarea></label><button class="primary" ${staged.length?'':'disabled'}>${icon('git-commit-horizontal')}Commit oluştur</button></form></section><section class="panel"><div class="panel-head"><h3>Değişiklikler</h3><div class="row">${command('github','push','Push')+command('github','publish','Özel depo yayımla')}</div></div><div class="content-pad file-preview" id="gitDiff">${gitPreview||empty('Dosya farkı','Değişen satırları incelemek için listeden dosya seç.','git-compare')}</div></section></div>`;
  $('#commitForm').onsubmit=async e=>{e.preventDefault();try{repoInfo=await api('commit',{message:new FormData(e.target).get('message')});gitPreview='';gitPage(false);toast('Commit oluşturuldu.')}catch(x){toast(errorMsg(x))}};
}
function endTermUI(){for(const view of terminalViews.values())view.terminal.dispose();terminalViews.clear();termBuffers.clear();term=null;termId='shell';panes=[];termSplit='';$('#terminal').querySelectorAll('.terminal-pane').forEach(node=>node.remove())}
function drawTermTabs(){let tabs=$('#termTabs');if(!tabs){tabs=document.createElement('div');tabs.id='termTabs';tabs.className='tabs';$('.termframe').before(tabs)}
  const sessions=s.terminals||[];
  tabs.innerHTML='<div class="term-sessions">'+sessions.map(t=>'<div class="term-tab">'+btn('termTab',esc(t.label)+(t.closed?' · Kapalı':''),'terminal',t.id===termId?'selected':'',idAttr(t.id))+btn('termClose','','x','icon-btn',idAttr(t.id)+' aria-label="Terminali kapat"')+'</div>').join('')+'</div><div class="term-tools">'+btn('termNew','Yeni','plus','mini')+btn('termProfiles','Profiller','settings-2','mini')+'</div>';}
function fitTerminal(){
  if(page!=='terminal')return;
  for(const [id,{host,terminal}] of terminalViews){
    if(host.hidden)continue;
    const dim=terminal._core?._renderService?.dimensions?.css?.cell;
    if(!dim?.width||!dim?.height)continue;
    const cols=Math.max(16,Math.floor((host.clientWidth-14)/dim.width)),rows=Math.max(4,Math.floor((host.clientHeight-8)/dim.height));
    if(terminal.cols!==cols||terminal.rows!==rows){terminal.resize(cols,rows);void api('termsize',{id,cols,rows}).catch(e=>toast(errorMsg(e)))}
  }
}
async function initTerminal(){
  try{
    const id=termId;
    if(id&&!panes.includes(id))panes=[id,...panes.slice(1)];
    const grid=$('#terminal');grid.dataset.split=panes.length>2?'quad':panes.length===2?termSplit:'';
    for(const [key,v] of terminalViews){v.host.hidden=!panes.includes(key);v.host.style.order=panes.indexOf(key)}
    if(!id){term=null;return}
    if(!terminalViews.has(id)){const host=document.createElement('div');host.className='terminal-pane';host.dataset.session=id;host.style.order=panes.indexOf(id);host.addEventListener('focusin',()=>{term=terminalViews.get(id)?.terminal});$('#terminal').append(host);
      const terminal=new window.Terminal({fontFamily:'Cascadia Code, Consolas, monospace',fontSize:13,scrollback:4000,cursorBlink:true,theme:{background:'#121713',foreground:'#e1e7da',cursor:'#cfe69a',selectionBackground:'#485444'}});
      terminal.open(host);terminal.onData(data=>void api('termwrite',{id,data}).catch(e=>toast(errorMsg(e))));if(termBuffers.has(id)){terminal.write(termBuffers.get(id));termBuffers.delete(id)}terminalViews.set(id,{host,terminal});
    }
    term=terminalViews.get(id).terminal;$('#termPath').textContent=s.project;await api('terminal',{id});requestAnimationFrame(fitTerminal);term.focus();
  }catch(e){toast(errorMsg(e))}
}
window.katman.onTerminal(({id,data})=>{if(page==='operations'&&id.startsWith('op-'))refreshOperationLogs();const v=terminalViews.get(id);if(v)v.terminal.write(data);else termBuffers.set(id,((termBuffers.get(id)||'')+data).slice(-120000))});
window.addEventListener('resize',()=>requestAnimationFrame(fitTerminal));
const terminalGrid=$('#terminal');
terminalGrid.addEventListener('contextmenu',e=>{
  if(!e.target.closest('.terminal-pane'))return;
  e.preventDefault();
  const controls=panes.length<4?btn('termSplit','Yan yana böl','columns-2','mini','data-id="columns"')+btn('termSplit','Alt alta böl','rows-2','mini','data-id="rows"'):'<p>Dört bölme açık.</p>';
  modal('Terminal bölmesi','<div class="row">'+controls+btn('termClose','Bölmeyi kapat','x','mini',idAttr(e.target.closest('.terminal-pane').dataset.session))+'</div>');
},{capture:true});
for(const axis of ['x','y']){
  const handle=document.createElement('button');handle.type='button';handle.className='term-divider '+axis;handle.setAttribute('aria-label',axis==='x'?'Bölme genişliğini değiştir':'Bölme yüksekliğini değiştir');
  terminalGrid.append(handle);
  function resize(percent){terminalGrid.style.setProperty('--term-'+axis,Math.min(78,Math.max(22,percent))+'%');requestAnimationFrame(fitTerminal)}
  handle.onpointerdown=e=>handle.setPointerCapture(e.pointerId);
  handle.onpointermove=e=>{if(!handle.hasPointerCapture(e.pointerId))return;const r=terminalGrid.getBoundingClientRect();resize(axis==='x'?100*(e.clientX-r.left)/r.width:100*(e.clientY-r.top)/r.height)};
  handle.onkeydown=e=>{const delta={ArrowLeft:-3,ArrowUp:-3,ArrowRight:3,ArrowDown:3}[e.key];if(delta){e.preventDefault();resize((parseFloat(terminalGrid.style.getPropertyValue('--term-'+axis))||50)+delta)}};
}
function engineUpdates(){return Object.entries(s.engines).filter(([,engine])=>engine.installed&&engine.availableUpdate)}
function notifications(){
  const updates=engineUpdates();
  for(const [key,engine] of updates)localStorage.setItem('update:'+key,engine.availableUpdate);
  localStorage.setItem('notices:'+s.project,Date.now());nav();
  const cards=updates.map(([key,engine])=>'<div class="feedrow">'+mark(key)+'<div><b>'+esc(registry[key].name)+' güncellemesi</b><small>'+esc(engine.version)+' → '+esc(engine.availableUpdate)+'</small></div>'+command(key,'update','Güncelle')+'</div>').join('');
  const activity=s.feed.filter(e=>['done','question','error'].includes(e.type)).slice(-35).reverse().map(e=>{
    const task=s.tasks.find(t=>t.id===e.task);
    const decision=e.type==='question'&&s.decisions.find(d=>d.task===e.task&&d.status==='Yanıt bekleniyor');
    const report=e.type==='done'&&s.reports.find(r=>r.task===e.task);
    const open=decision?btn('answer','Yanıtla','reply','mini',idAttr(decision.id)):report?btn('report','Raporu aç','notebook-text','mini',idAttr(report.id)):task?btn('task','Görevi aç','list-todo','mini',idAttr(task.id)):'';
    return '<div class="notice-entry">'+feedRows([e])+open+'</div>';
  }).join('');
  modal('Bildirimler','<div class="fields"><h3>Motor güncellemeleri</h3>'+(cards||'<small>Yeni sürüm bildirimi yok.</small>')+'<h3>Proje bildirimleri</h3>'+(activity||'<small>Bu projede henüz bildirim yok.</small>')+'</div>',btn('close','Kapat'),null,{glyph:'bell'});
}
function displayInbox(){
  feedSeen=Date.now();localStorage.setItem('seen',feedSeen);nav();
  modal('Çalışma akışı',feedRows(s.feed.slice(-100).reverse()));
}
function confirmPublish(k,kind){
  const publish=kind==='publish';modal(publish?'Özel GitHub deposu yayımla':'Uzak depoya gönder',`<div class="bodytext">${publish?'Seçili proje için GitHub hesabında özel depo oluşturulacak ve commit’ler gönderilecek.':'Seçili dalın commit’leri yapılandırılmış uzak depoya gönderilecek.'}</div><p class="info-text" style="margin-top:10px">${esc(s.project)}</p>`,btn('close','Vazgeç')+btn('launchCommand',publish?'Depo yayımla':'Push','upload','primary',`data-engine="${k}" data-kind="${kind}"`));
}
async function dispatch(action,d){
  const id=d.id;
  if(action==='roomTeam'){selectedTeam=id;return office()}
  if(action==='roomAdd'||action==='team'&&!id)return setupTeam(s,floor,apply);
  if(action==='confirmDeleteAgent'||action==='confirmDeleteTeam'){
    const isAgent=action==='confirmDeleteAgent';
    const entry=(isAgent?s.agents:s.teams).find(item=>item.id===id);if(!entry)return;
    const teams=isAgent?s.teams.filter(t=>t.members.includes(id)):[];
    const assignments=teams.filter(t=>t.lead===id).map(t=>{
      if(t.members.length===1)return '<label class="checkrow"><input type="checkbox" name="emptyTeam" value="'+esc(t.id)+'" required> '+esc(t.name)+' tek üyeli. Takımı da sil.</label>';
      const candidates=s.agents.filter(a=>a.id!==id&&a.enabled&&t.members.includes(a.id));
      return '<label class="field">'+esc(t.name)+' için yeni lider<select name="lead:'+esc(t.id)+'" required>'+option('','Lider seç')+candidates.map(a=>option(a.id,a.name)).join('')+'</select></label>';
    }).join('');
    const scope=entry.scope==='global'?' Tüm projeler etkilenir.':'';
    const message=isAgent?'Ajan profili silinecek ve takım üyelikleri kaldırılacak.':'Takım silinecek. Ajan profilleri kullanılabilir kalacak.';
    const affected=teams.length?'<small>Etkilenen takımlar · '+esc(teams.map(t=>t.name).join(', '))+'</small>':'';
    modal(isAgent?'Ajanı sil':'Takımı sil',
      '<div class="fields"><h3>'+esc(entry.name)+'</h3><p>'+message+scope+'</p>'+affected+assignments+'<small>Mevcut görev kartları ve raporlar saklanır.</small></div>',
      btn(isAgent?'agent':'team','Vazgeç','','mini',idAttr(id))+'<button type="submit" class="danger">'+(isAgent?'Ajanı sil':'Takımı sil')+'</button>',
      async data=>{
        const leaders=Object.fromEntries([...data].filter(([key])=>key.startsWith('lead:')).map(([key,value])=>[key.slice(5),value]));
        apply(await api(isAgent?'deleteAgent':'deleteTeam',{id,leaders,removeTeams:data.getAll('emptyTeam')}));
      },{glyph:'trash-2'});
    return;
  }
  if(action==='teamOverview'){const team=s.teams.find(t=>t.id===id);if(team)return teamOverview(s,team,apply)}
  if(action==='teamRebuild'){const team=s.teams.find(t=>t.id===id);if(team)return setupTeam(s,team.floor||floor,apply,team)}
  if(action==='floorMenu'){modal('Ofis katları','<div class="fields">'+s.floors.map((n,i)=>'<div class="floor-row"><span class="floor-num">'+String(i+1).padStart(2,'0')+'</span><div class="grow"><b>'+esc(n)+'</b><small>'+s.agents.filter(a=>a.floor===i+1).length+' / 40 ajan</small></div>'+btn('chooseFloor','Aç','','mini','data-id="'+(i+1)+'"') +btn('renameFloor','','pencil','icon-btn','aria-label="Kat adını düzenle" '+idAttr(i+1))+(s.floors.length>1?btn('removeFloor','','trash-2','icon-btn danger','aria-label="Katı sil" data-id="'+(i+1)+'"'):'')+'</div>').join('')+'</div>',btn('floor','Kat ekle','plus'));return}
  if(action==='renameFloor')return modal('Kat adını düzenle','<label class="field">Kat adı<input name="name" maxlength="40" required autofocus value="'+esc(s.floors[Number(id)-1])+'"></label>','<button class="primary">Kaydet</button>',async f=>apply(await api('renameFloor',{floor:Number(id),name:f.get('name')})));
  if(action==='chooseFloor'){focusedAgent='';scene?.view(mode);floor=Number(id);$('#modal').close();return office()}
  if(action==='removeFloor'){const n=Number(id),people=s.agents.filter(a=>a.floor===n);modal('Kat silinsin mi?',esc(s.floors[n-1])+' ofisten kaldırılacak.'+(people.length?'<label class="field">Bu kattaki ajanları taşı<select name="to" required>'+s.floors.flatMap((v,i)=>i+1!==n&&s.agents.filter(a=>a.floor===i+1).length+people.length<=40?[option(i+1,v)]:[]).join('')+'</select></label>':''),'<button class="danger" type="submit">Katı sil</button>',async f=>{apply(await api('removeFloor',{floor:n,to:Number(f.get('to'))}))});return}
  if(action==='close')return $('#modal').close();
  if(['agent','role','team','floor','task','report','answer','plan'].includes(action))return forms(action,s,id,floor,{after:()=>{floor=s.floors.length+1}});
  if(action==='assignedTask'){if(s.teams.find(t=>t.id===id)?.workspace)apply(await api('openTeamProject',{id}));return forms('task',s,null,floor,{target:id})}
  if(action==='inspect')return inspectAgent(id);
  if(action==='notifications')return notifications();
  if(action==='inbox')return displayInbox();
  if(action==='scan'){await api('scan');toast('Yerel motorlar ve model listeleri taranıyor.');return}
  if(action==='termProfiles')return modal('Terminal profilleri','<div class="fields">'+[['powershell','PowerShell','Windows kabuğu'],['cmd','Komut İstemi','Windows toplu komutları ve araçları'],['node','Node.js','Etkileşimli JavaScript · Node.js gerekli']].map(([key,name,detail])=>'<div class="form-card row"><div class="grow"><b>'+name+'</b><p>'+detail+'</p></div>'+btn('termNew','Yeni oturum','plus','mini',idAttr(key))+'</div>').join('')+'</div>');
  if(action==='termNew'||action==='termSplit'){
    const previous=termId;
    if(action==='termSplit'&&panes.length>=4)return toast('En fazla dört bölme açabilirsin.');
    if(action==='termSplit'&&previous&&!s.terminals.some(t=>t.id===previous))await api('terminal',{id:previous});
    termId=await api('termNew',{profile:action==='termNew'&&id?id:'powershell'});
    if(action==='termSplit'&&previous){if(panes.length===1)termSplit=id;panes.push(termId)}
    if($('#modal').open)$('#modal').close();
    drawTermTabs();return initTerminal()
  }
  if(action==='termClose'){
    if($('#modal').open)$('#modal').close();
    await api('termClose',{id});const fresh=await api('state');const view=terminalViews.get(id);view?.terminal.dispose();view?.host.remove();terminalViews.delete(id);termBuffers.delete(id);
    panes=panes.filter(key=>key!==id);
    if(termId===id)termId=panes[0]||fresh.terminals[0]?.id||null;
    apply(fresh);return initTerminal()
  }
  if(action==='termTab'){if(!panes.includes(id))panes=[id,...panes.slice(1)];termId=id;drawTermTabs();return initTerminal()}
  if(action==='setup'){apply(await api('setup'));return}
  if(action==='project')return go('projects');
  if(['projectOpen','projectRemove','projectEdit','opStart','opStop','opRestart','opTerm'].includes(action))return projectAction(action,id,s,sid=>{termId=sid;go('terminal')},apply);
  if(action==='teamPause'){apply(await api('teamPause',{id,agent:d.agent}));return}
  if(action==='toggle'){apply(await api('toggle',{id}));return}
  if(action==='stop'){await api('stop',{id});$('#modal').close();return}
  if(action==='docs'){await api('docs',{id});return}
  if(action==='peopleTab'||action==='rolesTab'){agentTab=action==='peopleTab'?'people':'roles';return agents()}
  if(action==='resetOffice'){focusedAgent='';scene?.view(mode);return office()}
  if(action==='iso'||action==='top'){focusedAgent='';mode=action;scene?.view(mode);return office()}
  if(action==='zoomIn'||action==='zoomOut'){scene?.zoom(action==='zoomIn'?1:-1);return}
  if(action==='rotate')return scene?.rotate();
  if(action==='memoryInbox')return memoryWindow(s,'pending');
  if(action==='notebook')return notebook(s);
  if(action==='memory')return memoryWindow(s);
  if(action==='replyCopy'||action==='replyMemory'){const m=s.messages.find(v=>v.id===id);if(!m)return;if(action==='replyMemory')return saveReply(s,id);await navigator.clipboard.writeText(m.text);return toast('Yanıt kopyalandı.')}
  if(action==='sessions'&&!chatId)return toast('Önce bir ajan veya takım oluştur.');
  if(action==='sessions')return manage(s,chatId,sessionId(),async(next,deleted)=>{
    const input=$('#chatInput');
    if(deleted===sessionId()&&input)input.value='';
    draft.set(chatKey(),input?.value||'');
    if(deleted!==null){const key=JSON.stringify([s.project,chatId,deleted]);draft.delete(key);Object.assign(chatContext(s.project,key),contextFor());}
    selectedSessions.set(JSON.stringify([s.project,chatId]),next);s=await api('state');chat(true);return s
  });
  if(action==='sessionUsage')return usage(scope(s,chatId,sessionId()));
  if(action==='chatSettings')return chatSettings(s,chatId);
  if(action==='chatPanel'){
    const open=$('#chatInspector').classList.toggle('inspector-open');
    $('[data-action="chatPanel"]').setAttribute('aria-expanded',String(open));
    return;
  }
  if(action==='chatPrompt'){
    const input=$('#chatInput');
    if(!input)return;
    input.focus();
    input.setRangeText(d.prompt,input.selectionStart,input.selectionEnd,'end');
    return;
  }
  if(action==='chatRecords'){const owned=new Set(scope(s,chatId,sessionId()).tasks.map(t=>t.id));const ds=s.decisions.filter(d=>owned.has(d.task)).reverse(),rs=s.reports.filter(r=>owned.has(r.task)).reverse();modal('Konuşmanın karar ve raporları','<div class="fields"><h3>Kararlar</h3>'+(ds.map(d=>'<article class="record"><small>'+esc(d.status)+'</small><div class="bodytext">'+esc(d.title)+'</div>'+esc(d.answer||d.detail||'')+(d.status==='Yanıt bekleniyor'?btn('answer','Yanıtla','reply','mini',idAttr(d.id)):'')+'</article>').join('')||'<small>Bu konuşmada henüz karar yok.</small>')+'<h3>Teslim raporları</h3>'+(rs.map(r=>btn('report',esc(r.title),'file-text','listbtn',idAttr(r.id))).join('')||'<small>Henüz teslim raporu yok.</small>')+'</div>');return}
  if(action==='channel'||action==='openChat'){if($('#chatInput'))draft.set(chatKey(),$('#chatInput').value);if(s.teams.find(t=>t.id===id)?.workspace)apply(await api('openTeamProject',{id}));chatId=id||s.teams[0]?.id;$('#modal').close();return go('chat')}
  if(action==='file')return file(d.rel);
  if(action==='dir')return loadTree(d.rel);
  if(action==='parent')return loadTree(treeRel.split(/[\\/]/).slice(0,-1).join('/'));
  if(action==='gitTab'){gitTab=id;return gitPage(false)}
  if(action==='gitRefresh')return loadRepo();
  if(action==='initGit'||action==='stage'||action==='unstage'||action==='stageAll'||action==='gitPull'){repoInfo=await api(action,{name:d.name});gitPreview='';return gitPage(false)}
  if(action==='diff'){
    const output=d.code==='??'?(await api('file',{rel:d.name})).text||'Görsel dosya.':await api('diff',{name:d.name,staged:d.staged==='true'});
    gitPreview=`<pre class="code">${output.split('\n').map(line=>`<span style="color:${line.startsWith('+')?'#addf99':line.startsWith('-')?'#eba794':'inherit'}">${esc(line)}</span>`).join('\n')}</pre>`;$('#gitDiff').innerHTML=gitPreview;return;
  }
  if(action==='engineCmd'&&['publish','push'].includes(d.kind))return confirmPublish(d.engine,d.kind);
  if(action==='engineCmd'||action==='launchCommand'){
    $('#modal').close();const sid=await api('engineCmd',{engine:d.engine,kind:d.kind});termId=sid;go('terminal');return;
  }
  if(action==='copySelection'){if(term?.hasSelection())await navigator.clipboard.writeText(term.getSelection());else toast('Önce terminalde metin seç.')}
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action],[data-page]');if(!b||b.disabled)return;
  try{if(b.dataset.page)return go(b.dataset.page);await dispatch(b.dataset.action,b.dataset)}catch(err){toast(errorMsg(err))}
});
document.addEventListener('dragstart',e=>{const c=e.target.closest('.taskcard');if(c?.draggable)e.dataTransfer.setData('text/plain',c.dataset.id)});
document.addEventListener('dragover',e=>{const lane=e.target.closest('[data-lane]');if(lane){e.preventDefault();lane.classList.add('dragover')}});
document.addEventListener('dragleave',e=>e.target.closest('[data-lane]')?.classList.remove('dragover'));
document.addEventListener('drop',async e=>{const lane=e.target.closest('[data-lane]');if(lane){e.preventDefault();lane.classList.remove('dragover');try{apply(await api('move',{id:e.dataTransfer.getData('text/plain'),status:lane.dataset.lane}))}catch(x){toast(errorMsg(x))}}});
for(const node of document.querySelectorAll('[data-ico]'))node.style.setProperty('--icon',`url('../node_modules/lucide/icons/${node.dataset.ico}.svg')`);
window.katman.onState(apply);apply(await api('state'));



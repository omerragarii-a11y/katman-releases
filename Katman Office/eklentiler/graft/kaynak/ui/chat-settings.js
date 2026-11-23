import {esc,avatar,livingAvatar,registry,icon,label,option,btn,memberDisplay,modelsForEngine,effortLabel,renderModelPicker,bindModelPicker} from './shared.js';
import {modal} from './forms.js';
import {activityView,setActivityView} from './composer.js';
const api=(op,p)=>window.katman.do(op,p);
export function identity(s,a,team){
 const busy=s.busy[a.id],state=busy?.stage||(!a.enabled?'Göreve kapalı':team?.paused?.includes(a.id)?'Takımda bekliyor':'Boşta');
 const md=memberDisplay(s,a,team);
 const titleHtml=team
  ?'<small class="member-role-top">'+esc(md.roleTop)+'</small><strong>'+esc(md.nameBottom)+'</strong>'
  :'<strong>'+esc(md.independentLabel)+'</strong>';
 return '<span class="chat-face'+(busy?' is-working':'')+'">'+livingAvatar(a,busy?'work':'wave')+'<i class="dot '+(busy?'warm':a.enabled?'':'off')+'"></i></span><span class="chat-identity">'+titleHtml+'<small>'+esc(registry[a.engine].name+' · '+(a.model||'Varsayılan model'))+'</small><small class="presence">'+esc(state)+'</small></span>';
}
export function chatSettings(s,target){
 const team=s.teams.find(t=>t.id===target),members=team?s.agents.filter(a=>team.members.includes(a.id)):[s.agents.find(a=>a.id===target)].filter(Boolean);
 if(!members.length)return;
 function show(a){const original=a.engine;
 modal('Konuşma ayarları','<div class="fields">'+(team?label('Takım üyesi','<select id="chatMember">'+members.map(m=>{const md=memberDisplay(s,m,team);return option(m.id,md.roleTop+' · '+md.nameBottom,a.id)}).join('')+'</select>'):'')+(team?'<div class="team-model-list">'+members.map(m=>{const md=memberDisplay(s,m,team);return '<button type="button" class="listbtn" data-motor-agent="'+esc(m.id)+'">'+avatar(m)+'<span class="member-stack"><small class="member-role-top">'+esc(md.roleTop)+'</small><b>'+esc(md.nameBottom)+'</b><small>'+esc(registry[m.engine].name+' · '+(m.model||'Varsayılan')+(m.effort?' · '+m.effort:''))+'</small></span></button>'}).join('')+'</div><button type="button" class="mini" data-action="team" data-id="'+esc(team.id)+'">Takım ayarlarını aç (lider, üyeler, roller)</button>':'')+'<div class="row">'+identity(s,a,team)+'</div>'+label('Yapay zekâ motoru','<select name="engine">'+Object.entries(registry).map(([k,r])=>option(k,r.name+(s.engines[k]?.installed?'':' · kurulum gerekli'),a.engine)).join('')+'</select>')+label('Canlı aktivite görünümü','<select name="activityView">'+[['ozet','Özet'],['detayli','Detaylı (tam akış + canlı diff)']].map(([v,n])=>option(v,n,activityView())).join('')+'</select>')+'<div class="fields" id="chatMotor"></div><small>Çalışma izinleri Sohbetler &gt; Profil İzinleri menüsünden yönetilir. Bu seçimler ajanın sonraki görevlerinde kullanılır.</small></div>','<button type="submit" class="primary">Ayarları kaydet</button>',async f=>{
 setActivityView(f.get('activityView'));const engine=f.get('engine'),disabled=engine===original?[...a.disabled]:[];for(const input of document.querySelectorAll('[data-int]')){const key=input.dataset.int;const idx=disabled.indexOf(key);if(input.checked&&idx>=0)disabled.splice(idx,1);if(!input.checked&&idx<0)disabled.push(key)}
 await api('agent',{...a,engine,model:f.get('model'),effort:f.get('effort')||'',fast:f.get('fast')||'',webMode:f.get('webMode')||'default',disabled});
 });
 const form=document.querySelector('#form');for(const b of form.querySelectorAll('[data-motor-agent]'))b.onclick=()=>show(members.find(m=>m.id===b.dataset.motorAgent));const member=form.querySelector('#chatMember');if(member)member.onchange=()=>show(members.find(m=>m.id===member.value));
 function fields(){const k=form.elements.engine.value,e=s.engines[k]||{},same=k===original,models=modelsForEngine(s,k);
 const browser=/browser|playwright|puppeteer|computer.use|computer.control|desktop|chrom(e|ium)|unified.computer|bilgisayar/i;
 const controls=[];for(const kind of ['mcp','plugins','skills'])for(const item of e[kind]||[]){const name=typeof item==='string'?item:item.name;if(browser.test(name)&&e.controls?.[kind]==='individual'&&!(k==='codex'&&name.includes('.')&&kind!=='skills'))controls.push([kind,name])}
 form.querySelector('#chatMotor').innerHTML=renderModelPicker({id:'quickModelPicker',name:'model',value:same?a.model:'',models,engine:k})+'<div id="quickTuning" class="two-fields"></div>'+label('Yerleşik web araştırması','<select name="webMode">'+[['default','Sağlayıcı varsayılanı'],['on',k==='codex'?'Canlı web araması':'Web araçlarına izin ver'],['off','Yerleşik web araçlarını kapat']].map(([v,n])=>option(v,n,same?a.webMode||'default':'default')).join('')+'</select>')+'<details class="caps" open><summary>Tarayıcı ve bilgisayar araçları</summary><div class="cap-list">'+(controls.map(([kind,n])=>'<label class="checkrow"><input type="checkbox" data-int="'+esc(kind+':'+n)+'" '+(!same||!a.disabled.includes(kind+':'+n)?'checked':'')+'>'+esc(n)+' <small>'+kind+'</small></label>').join('')||'<small>Bu motorda ayrı açılıp kapatılabilen bir tarayıcı veya masaüstü entegrasyonu bulunamadı.</small>')+'</div></details>';
 function tune(){const val=form.elements.model.value,m=models.find(x=>x.id===val),effList=m?.efforts||(!val?[...new Set(models.flatMap(x=>x.efforts||[]))]:[]);form.querySelector('#quickTuning').innerHTML=(effList.length?label('Efor','<select name="effort">'+option('','Otomatik')+effList.map(x=>option(x,effortLabel(x),same?a.effort:'')).join('')+'</select>'):'')+(m?.tiers?.length?label('Hız modu','<select name="fast">'+option('','Standart')+m.tiers.map(x=>option(x,x==='priority'||x==='fast'?'Fast · öncelikli':x,same?a.fast:'')).join('')+'</select>'):'')}
 bindModelPicker(form.querySelector('#quickModelPicker'),models,tune);
 tune();
 }fields();form.elements.engine.onchange=fields;
 }show(members.find(m=>m.id===team?.lead)||members[0]);
}

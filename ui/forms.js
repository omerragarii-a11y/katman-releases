import {contextFor,bindContext} from './composer.js';
import {$,esc,icon,btn,option,label,avatar,registry,colors,statuses,stamp,describe} from './shared.js';
import {appearanceEditor} from './appearance.js';
const api=(op,p)=>window.katman.do(op,p);
const input=(name,value='',extra='')=>`<input name="${name}" value="${esc(value)}" ${extra}>`;
const area=(name,value='',extra='')=>`<textarea name="${name}" ${extra}>${esc(value)}</textarea>`;
const select=(name,options)=>`<select name="${name}">${options}</select>`;
const chk=(name,text,value)=>`<label class="checkrow"><input type="checkbox" name="${name}" ${value?'checked':''}>${text}</label>`;
const formError=e=>{$('#modal .form-error').textContent=String(e.message||e).replace(/^Error invoking remote method 'office': Error: /,'')};
export function modal(title,body,foot='',submit=null,{kind='',glyph='panel-top'}={}){
  const d=$('#modal');
  d.dataset.kind=kind;
  $('#modalBody').innerHTML=`<form id="form"><header class="dialog-head"><div class="dialog-heading"><span class="dialog-glyph">${icon(glyph)}</span><h2 id="dialogTitle">${esc(title)}</h2></div>${btn('close','', 'x','icon-btn','aria-label="Kapat"')}</header><div class="dialog-body">${body}</div><div class="form-error" role="alert"></div>${foot?'<footer class="dialog-foot">'+foot+'</footer>':''}</form>`;
  if(!d.open)d.showModal();d.scrollTop=0;
  $('#form').onsubmit=async e=>{e.preventDefault();if(!submit)return;const b=e.submitter;b&&(b.disabled=true);try{await submit(new FormData(e.currentTarget),e.submitter?.value);d.close()}catch(error){formError(error)}finally{if(b)b.disabled=false}};
}
function planForm(s,id){
  const d=s.decisions.find(x=>x.id===id&&x.kind==='plan'&&x.status==='Onay bekliyor');
  if(!d)return modal('Plan','<div class="bodytext">Bu plan artık onay beklemiyor.</div>',btn('close','Kapat'));
  const task=s.tasks.find(t=>t.id===d.task),team=s.teams.find(t=>t.id===task?.target),members=s.agents.filter(a=>team?team.members.includes(a.id):a.id===d.agent);
  const row=(j,i)=>`<fieldset class="form-card fields plan-job"><legend>${esc(j.id)}</legend><input type="hidden" name="id${i}" value="${esc(j.id)}">
   <div class="two-fields">${label('Ajan',select('agent'+i,members.map(a=>option(a.id,a.name,j.agent)).join('')))}${label('Önce bitmesi gerekenler',input('after'+i,(j.after||[]).join(', '),'maxlength="400" placeholder="iş kimlikleri, virgülle"'))}</div>
   ${label('Görev',area('task'+i,j.task,'rows="3" maxlength="4000" required'))}</fieldset>`;
  const body=`<div class="bodytext">${esc(d.title)}</div><small>${esc(members.find(a=>a.id===d.agent)?.name||'Lider')} hazırladı · ${stamp(d.time)}</small>${d.jobs.map(row).join('')}${label('Not (reddedersen lidere iletilir)',area('note','','rows="2" maxlength="4000"'))}`;
  const foot=`<button type="submit" value="reject" formnovalidate>${icon('x')}Reddet</button><button type="submit" value="edit">${icon('pencil')}Düzenlemeyle onayla</button><button class="primary" type="submit" value="approve">${icon('check')}Onayla</button>`;
  const jobsOf=f=>d.jobs.map((_,i)=>({id:f.get('id'+i),agent:f.get('agent'+i),task:String(f.get('task'+i)||'').trim(),after:String(f.get('after'+i)||'').split(',').map(x=>x.trim()).filter(Boolean)}));
  return modal('Plan onayı',body,foot,(f,action)=>api('planReview',{decision:d.id,task:d.task,action:action||'approve',jobs:action==='edit'?jobsOf(f):undefined,note:action==='reject'?String(f.get('note')||''):undefined}),{glyph:'list-checks'});
}
const saveButton=(text='Kaydet')=>`<button class="primary" type="submit">${icon('check')}${text}</button>`;
export const targets=(s,id)=>'<option value="">Atama seç</option><optgroup label="Takımlar">'+s.teams.map(t=>option(t.id,t.name,id)).join('')+'</optgroup><optgroup label="Ajanlar">'+s.agents.filter(a=>a.enabled||a.id===id).map(a=>option(a.id,a.name,id)).join('')+'</optgroup>';
function agentForm(s,id,floor){
  const a=s.agents.find(x=>x.id===id)||{name:'',floor,engine:Object.keys(s.engines).find(k=>s.engines[k].installed)||'codex',look:0,role:'dev',enabled:true,access:'read',disabled:[]};
  const templates=s.profileTemplates?.agents||[],availableRoles=[...s.roles,...(s.profileTemplates?.roles||[]).filter(r=>!s.roles.some(x=>x.id===r.id))],others=s.agents.filter(x=>x.id!==a.id),allow=a.handoffs;
  const controls=`<nav class="form-jump" aria-label="Ajan ayarları bölümleri"><button type="button" data-section="profile">${icon('contact')}Profil ve görünüm</button><button type="button" data-section="engine">${icon('cpu')}Motor ve erişim</button><button type="button" data-section="handoff">${icon('route')}Devir ve yetenekler</button></nav>
  <div class="agent-config"><section class="form-card fields" data-form-section="profile"><h3>Profil</h3>${label('Ajan şablonu',select('template',option('','Özel profil',a.template)+templates.map(x=>option(x.id,x.name,a.template)).join('')))}
   ${label('Kapsam',select('scope',option('project','Bu proje',a.scope||'project')+option('global','Global · Tüm projeler',a.scope)))}
  ${label('Ajan adı',input('name',a.name,'required maxlength="48" autofocus'))}
  ${label('Ajan açıklaması',area('description',a.description,'rows="2" maxlength="4000" placeholder="Uzmanlığı, yaklaşımı ve sorumluluğu"'))}
  <div class="two-fields">${label('Rol',select('role',availableRoles.map(r=>option(r.id,r.name,a.role)).join('')))}${label('Kat',select('floor',s.floors.map((f,i)=>option(i+1,(i+1)+'. kat · '+f,a.floor)).join('')))}</div>
  </section><section class="form-card fields appearance-card" data-form-section="profile"><h3>Karakter görünümü</h3><div id="agentAppearance"></div></section>
  <section class="form-card fields" data-form-section="engine"><h3>Motor ve erişim</h3>
  ${label('Motor',select('engine',Object.entries(registry).map(([k,e])=>option(k,e.name+(s.engines[k]?.installed?'':' · kurulum gerekli'),a.engine)).join('')))}<div id="modelFields" class="fields"></div>
  ${label('Çalışma yetkisi',select('access',[['read','Sadece okuma · inceleme ve plan'],['write','Proje yazma · düzenleme ve doğrulama'],['full','Tam erişim · genişletilmiş CLI izinleri']].map(([k,n])=>option(k,n,a.access||(a.write?'write':'read'))).join('')))}
  <small class="info-text" id="accessHelp"></small>
  ${chk('enabled','Görev alabilir',a.enabled)}</section>
  <section class="form-card fields" data-form-section="handoff"><h3>Devir ve yetenekler</h3>
  <details class="caps"><summary>${icon('git-pull-request-arrow')}Görev devri</summary><div class="fields">
  ${label('Devredebileceği ajanlar',select('handoffMode',option('team','Etkin takım üyeleri',allow==null?'team':'selected')+option('selected','Yalnız seçtiklerim',allow==null?'team':'selected')))}
  <div id="recipients">${others.map(v=>`<label class="checkrow"><input type="checkbox" name="recipient" value="${esc(v.id)}" ${allow?.includes(v.id)?'checked':''}>${avatar(v)} <b>${esc(v.name)}</b><small>${esc(s.roles.find(r=>r.id===v.role)?.name)}</small></label>`).join('')||'<small>Ofiste başka ajan yok.</small>'}</div>
  <small class="info-text">Lidere teslim ve QA düzeltmeleri de bu izinleri kullanır. Takım dışına devir yapılamaz.</small></div></details>
  <div id="capFields" class="fields"></div></section></div>`;
  modal(a.id?a.name+' · Ajan ayarları':'Ajan oluştur',controls,(a.id?btn('confirmDeleteAgent','Ajanı sil','trash-2','danger delete-profile','data-id="'+esc(a.id)+'"'):'')+saveButton(),async f=>{
    const switches=[...document.querySelectorAll('#capFields input[data-cap]')],displayed=new Set(switches.map(e=>e.dataset.cap));
    const disabled=[...(f.get('engine')===a.engine?a.disabled.filter(k=>!displayed.has(k)):[]),...switches.filter(e=>!e.checked).map(e=>e.dataset.cap)];
    await api('agent',{id:a.id,...getAppearance(),name:f.get('name'),description:f.get('description'),template:f.get('template'),scope:f.get('scope'),role:f.get('role'),floor:Number(f.get('floor')),engine:f.get('engine'),model:f.get('model'),effort:f.get('effort'),fast:f.get('fast'),enabled:f.has('enabled'),access:f.get('access'),handoffs:f.get('handoffMode')==='team'?null:f.getAll('recipient'),disabled});
  },{kind:'agent',glyph:'contact'});
  const form=$('#form'),getAppearance=appearanceEditor($('#agentAppearance'),a);
  const sections=[...form.querySelectorAll('[data-form-section]')],tabs=[...form.querySelectorAll('[data-section]')];
  function showSection(name){
    for(const section of sections)section.hidden=section.dataset.formSection!==name;
    for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.section===name));
  }
  for(const tab of tabs)tab.onclick=()=>showSection(tab.dataset.section);
  form.addEventListener('invalid',e=>{const section=e.target.closest('[data-form-section]');if(section?.hidden)showSection(section.dataset.formSection)},true);
  showSection('profile');
  const accessHelp=()=>{$('#accessHelp').textContent={read:'Motorun inceleme ve planlama modunu kullanır.',write:'Motorun proje düzenleme modunu kullanır. Komut izinleri motora göre değişir.',full:'Motorun geniş izinlerini açar. Terminal komutları proje dışındaki dosyalara da erişebilir.'}[form.elements.access.value]};
  const showRecipients=()=>{$('#recipients').hidden=form.elements.handoffMode.value==='team'};
  form.elements.template.onchange=()=>{const t=templates.find(t=>t.id===form.elements.template.value);if(t){form.elements.description.value=t.description;form.elements.role.value=t.role;form.elements.access.value=t.access;accessHelp()}};
  form.elements.access.onchange=accessHelp;form.elements.handoffMode.onchange=showRecipients;accessHelp();showRecipients();
  function drawEngine(){
    const k=form.elements.engine.value,e=s.engines[k]||{},same=k===a.engine,models=e.models||[],model=same?a.model:'';
    $('#modelFields').innerHTML=label('Model',input('model',model,'list="models" placeholder="Motor varsayılanı" autocomplete="off"')+'<datalist id="models">'+models.map(m=>option(m.id,m.id)).join('')+'</datalist>')+'<div id="tuning" class="two-fields"></div>';
    function tuning(){const m=models.find(x=>x.id===form.elements.model.value);let efforts=m?.efforts||[];if(!m&&!form.elements.model.value)efforts=[...new Set(models.flatMap(x=>x.efforts||[]))];const tier=m?.tiers||[];
      $('#tuning').innerHTML=(efforts.length?label('Düşünme düzeyi',select('effort',option('','Otomatik')+efforts.map(l=>option(l,l,same?a.effort:'')).join(''))):'')+(tier.length?label('Hız modu',select('fast',option('','Standart')+tier.map(t=>{const v=typeof t==='string'?t:t.id;return option(v,v==='priority'?'Fast · öncelikli':v,same?a.fast:'')}).join(''))):'');
    }tuning();form.elements.model.oninput=tuning;
    const names={skills:'Yetenekler',plugins:'Eklentiler',mcp:'MCP sunucuları'},icons={skills:'sparkles',plugins:'puzzle',mcp:'cable'};
    $('#capFields').innerHTML=label('Yetenek ve bağlantı ara','<input type="search" id="capSearch" placeholder="Yetenek, eklenti veya sunucu adı…">')+Object.entries(names).map(([key,name])=>{
      const items=e[key]||[],mode=e.controls?.[key]||'read';
      const check=(cap,n,file='')=>{
        const normal=v=>String(v||'').replaceAll('\\','/').toLowerCase();
        const source=file?(normal(file).startsWith(normal(s.project)+'/')?'Proje':normal(file).includes('/plugins/')?'Eklenti':'Yerel'):'';
        return `<label class="checkrow" title="${esc(file||n)}"><input type="checkbox" data-cap="${esc(cap)}" ${same&&a.disabled.includes(cap)?'':'checked'}><span>${esc(n)}</span>${source?'<small>'+source+'</small>':''}</label>`;
      };
      return `<details class="caps"><summary>${icon(icons[key])}${name} · ${items.length}${mode==='read'?' · envanter':''}</summary><div class="cap-list">${mode==='group'?check(key+':*','Grubun tamamını kullan'):''}${items.map(item=>{const n=typeof item==='string'?item:item.name;return mode==='individual'?check(key+':'+n,n,item.file):'<div class="info-text">'+esc(n)+'</div>'}).join('')||'<small>Kayıt bulunamadı.</small>'}</div></details>`;
    }).join('');
    $('#capSearch').oninput=ev=>{const q=ev.target.value.trim().toLocaleLowerCase('tr');for(const group of document.querySelectorAll('#capFields details')){let visible=0;for(const row of group.querySelector('.cap-list').children){row.hidden=!!q&&!row.textContent.toLocaleLowerCase('tr').includes(q);if(!row.hidden)visible++}group.hidden=!!q&&!visible;group.open=!!q&&visible>0}};
  }drawEngine();form.elements.engine.onchange=drawEngine;
}
export function forms(action,s,id,floor,extra={}){
  if(action==='agent')return agentForm(s,id,floor);
  if(action==='floor')return modal('Kat ekle',label('Kat adı',input('name','','required autofocus maxlength="40"')),saveButton('Kat ekle'),async f=>{await api('floor',{name:f.get('name')});extra.after?.()});
  if(action==='role'){
    const r=s.roles.find(x=>x.id===id)||{};
    const templates=s.profileTemplates?.roles||[];
    modal(r.id?'Rolü düzenle':'Rol oluştur',`<div class="fields">${label('Rol şablonu',select('template',option('','Özel rol')+templates.map(v=>option(v.id,v.name,r.template)).join('')))}
      ${label('Rol adı',input('name',r.name,'required maxlength="60" autofocus'))}
      ${label('İşlev adı',input('functionName',r.functionName,'maxlength="80" placeholder="Örn. Erişilebilirlik denetimi"'))}
      ${label('İşlev davranışı',select('kind',[['work','Uygulayıcı · iş üretir ve devreder'],['lead','Lider · takım lideri seçildiğinde planlar ve onaylar'],['qa','Kalite kapısı · doğrular veya düzeltmeye gönderir']].map(([k,n])=>option(k,n,r.kind)).join('')))}
      ${label('Ajanın görev talimatı',area('instructions',r.instructions,'required rows="5"'))}</div>`,saveButton(),f=>api('role',{id:r.id,...Object.fromEntries(f)}));
    const fields=$('#form').elements;fields.template.onchange=()=>{const tpl=templates.find(v=>v.id===fields.template.value);if(tpl)for(const k of ['name','functionName','kind','instructions'])fields[k].value=tpl[k]};return;
  }
  if(action==='team'){
    const t=s.teams.find(x=>x.id===id)||{members:[],lead:''};
    modal(t.id?'Takımı düzenle':'Takım oluştur',`<div class="fields">${label('Takım adı',input('name',t.name,'required autofocus'))}${label('Takım açıklaması',area('description',t.description,'rows="2" maxlength="4000" placeholder="Ekibin çalışma amacı"'))}
      ${label('Kapsam',select('scope',option('project','Bu proje',t.scope||'project')+option('global','Global · Üyeler ve ayarlar tüm projelerde',t.scope)))}
      ${label('Ofis katı',select('teamFloor',s.floors.map((name,i)=>option(i+1,name,t.floor||s.agents.find(a=>a.id===t.lead)?.floor||floor||1)).join('')))}
      ${label('Takım projesi',select('teamProject',option('','Aktif proje',t.workspace)+(s.projects||[]).map(p=>option(p.id,p.name,t.workspace)).join('')))}
      ${label('Takım lideri',select('lead',s.agents.map(a=>option(a.id,a.name,t.lead)).join('')))}<details class="caps"><summary>Yönlendirme ve bütçe</summary><div class="fields"><div class="two-fields">${label('En fazla görev adımı',input('steps',t.limits?.steps??12,'type="number" min="1" max="30"'))}${label('En fazla model turu',input('turns',t.limits?.turns??'','type="number" min="1" max="300" placeholder="Sınırsız"'))}</div><div class="two-fields">${label('QA düzeltme denemesi',input('reviews',t.limits?.reviews??2,'type="number" min="0" max="10"'))}${label('Bildirilen maliyet sınırı ($)',input('cost',t.limits?.cost??'','type="number" min="0.01" max="1000" step="0.01" placeholder="Sınırsız"'))}</div>${chk('parallel','Bağımsız işleri paralel çalıştır',t.limits?.parallel!==false)}<small>Maliyet sınırı sağlayıcı yanıtındaki tutar geldikten sonra uygulanır.</small></div></details><div class="field">Üyeler ve takım içindeki rolleri</div>
      ${s.agents.map(a=>`<div class="two-fields"><label class="checkrow"><input type="checkbox" name="member" value="${esc(a.id)}" ${t.members.includes(a.id)?'checked':''}>${avatar(a)}<b>${esc(a.name)}</b><small class="leader-mark" hidden>Lider</small></label><select aria-label="${esc(a.name)} için takım rolü" name="role:${esc(a.id)}">${option('','Profil rolü · '+(s.roles.find(r=>r.id===a.role)?.name||''),t.roleOverrides?.[a.id])}${s.roles.map(r=>option(r.id,r.name,t.roleOverrides?.[a.id])).join('')}</select></div>`).join('')}</div>`,(t.id?btn('confirmDeleteTeam','Takımı sil','trash-2','danger delete-profile','data-id="'+esc(t.id)+'"'):'')+saveButton(),f=>{
        const lead=f.get('lead'),members=[...new Set([...f.getAll('member'),lead])];
        return api('team',{id:t.id,name:f.get('name'),description:f.get('description'),floor:Number(f.get('teamFloor')),workspace:f.get('teamProject'),scope:f.get('scope'),limits:{steps:f.get('steps'),turns:f.get('turns'),reviews:f.get('reviews'),cost:f.get('cost'),parallel:f.has('parallel')},lead,members,roleOverrides:Object.fromEntries(members.map(k=>[k,f.get('role:'+k)]).filter(([,v])=>v))});
      });
    const form=$('#form'),members=[...form.querySelectorAll('input[name="member"]')];
    const sync=()=>{for(const check of members){const lead=check.value===form.elements.lead.value;if(lead)check.checked=true;check.disabled=lead;check.parentNode.querySelector('.leader-mark').hidden=!lead;form.elements.namedItem('role:'+check.value).disabled=!check.checked}};
    form.elements.lead.onchange=sync;for(const check of members)check.onchange=sync;sync();return;
  }
  if(action==='task'){
    const t=s.tasks.find(x=>x.id===id)||{target:extra.target||s.teams[0]?.id,status:'Yapılacak',title:extra.title,description:extra.description,files:extra.files},ctx=contextFor(t),active=s.running.includes(t.id);
    const history=s.feed.filter(e=>t.id&&e.task===t.id).slice(-20);
    const content=`<div class="task-layout">
      <section class="form-card fields task-draft"><h3>${icon('notebook-pen')} Görev metni</h3>
      ${label('Ne yapılacak?',area('description',t.description,'rows="6" autofocus placeholder="Beklenen sonucu ve gerekli ayrıntıları yaz…"'))}
      ${label('Kısa başlık <small>İsteğe bağlı</small>',input('title',t.title,'maxlength="240" placeholder="Görev metninden oluşturulur"'))}
      <div id="taskContext" class="ctx-context"></div></section>
      <aside class="form-card fields task-routing"><h3>${icon('route')} Atama</h3><div id="taskRecipient" class="task-recipient"></div>
      ${label('Atanan',select('target',targets(s,t.target)))}
      ${label('Aşama',select('status',statuses.map(n=>option(n,n,t.status)).join('')))}</aside></div>
      <div class="task-history">
      ${(t.error?'<div class="work-error">'+esc(t.error)+'</div>':'')+(history.length?'<details><summary>Görev geçmişi · '+history.length+'</summary>'+history.map(e=>'<div class="content-pad"><small>'+stamp(e.time)+'</small> <b>'+esc(e.title)+'</b><div class="bodytext">'+esc(e.detail)+'</div></div>').join('')+'</details>':'')}</div>`;
    const foot=active?btn('stop','Çalışmayı durdur','square','danger','data-id="'+t.id+'"'):(t.id?'<button type="button" id="deleteCard" class="danger">'+icon('trash-2')+'Kartı sil</button>':'')+'<button type="submit" value="save">'+icon('save')+'Kaydet</button><button type="submit" class="primary" value="run">'+icon('send')+'Gönder</button>';
    modal(t.id?'Görev kartı':'Yeni görev',content,extra.saveOnly?'<button class="primary">Panoya kaydet</button>':foot,async(f,method)=>api('task',{id:t.id,...Object.fromEntries(f),...ctx,run:!extra.saveOnly&&method==='run'}),{kind:'task',glyph:'list-todo'});
    const target=$('#form').elements.target;
    const showRecipient=()=>{
      const agent=s.agents.find(v=>v.id===target.value),team=s.teams.find(v=>v.id===target.value);
      const badge=agent?avatar(agent):'<span class="channel-team">'+icon(team?'users':'user-round')+'</span>';
      const detail=agent?s.roles.find(v=>v.id===agent.role)?.name:team?team.members.length+' üye':'Göndermeden önce bir hedef seç';
      $('#taskRecipient').innerHTML=badge+'<div><strong>'+esc(agent?.name||team?.name||'Atama yok')+'</strong><small>'+esc(detail)+'</small></div>';
    };
    target.onchange=showRecipient;
    showRecipient();
    bindContext($('#taskContext'),ctx,formError,$('#form'));
    if($('#deleteCard'))$('#deleteCard').onclick=()=>modal('Kart silinsin mi?','<div class="bodytext">“'+esc(t.title)+'” panodan kaldırılacak. Sohbet ve rapor kayıtları korunur.</div>',btn('close','Vazgeç')+'<button type="submit" class="danger">Kartı sil</button>',()=>api('deleteTask',{id:t.id}));
    return;
  }
  if(action==='answer'){const d=s.decisions.find(x=>x.id===id);return modal('Ajanın sorusu',`<div class="fields"><div class="bodytext">${esc(d.title)}</div>${label('Yanıtın',area('text','','required autofocus'))}</div>`,saveButton('Yanıtla ve devam et'),f=>api('answer',{id,text:f.get('text')}))}
  if(action==='plan')return planForm(s,id);
  if(action==='report'){const r=s.reports.find(x=>x.id===id);return modal(r.title,`<div class="fields"><small>${stamp(r.time)}</small><div class="bodytext">${esc(describe(r.text))}</div>${r.diff?'<details><summary>Teslim anında Git farkı · '+r.diff.count+' dosya · +'+r.diff.add+' / −'+r.diff.del+'</summary><small>Projedeki mevcut fark. İkili ve büyük dosyalarda satır sayısı sınırlıdır.</small>'+r.diff.files.map(f=>'<div class="code">'+esc(f.name)+' · +'+f.add+' / −'+f.del+'</div>').join('')+'</details>':''}</div>`)}
}


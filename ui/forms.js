import {contextFor,bindContext} from './composer.js';
import {$,esc,icon,btn,option,label,avatar,mark,registry,colors,statuses,stamp,describe,suggestName,wordCount,teamsOf,teamOf,memberDisplay,modelsForEngine,effortLabel,renderModelPicker,bindModelPicker,roleLabel,roleEnOf} from './shared.js';
import {appearanceColors,appearanceColorNames,genderAppearanceOptions,appearanceOf,resolvedAppearance,randomizeAppearance,createLivePreview} from './appearance.js';
import {fileLink,reportFiles} from './file-link.js';
import {verifyBadge} from './verify.js';
import {formatRichReport} from './chat-view.js';
import {openChatDestinations,resolveTaskDestination,describeDestination,buildSendPayload,normalizeDeliver} from './kanban-dest.js';
const DELIVER_KEY='katman-task-deliver';
const api=(op,p)=>window.katman.do(op,p);
const input=(name,value='',extra='')=>`<input name="${name}" value="${esc(value)}" ${extra}>`;
const area=(name,value='',extra='')=>`<textarea name="${name}" ${extra}>${esc(value)}</textarea>`;
const select=(name,options)=>`<select name="${name}">${options}</select>`;
const chk=(name,text,value)=>`<label class="checkrow"><input type="checkbox" name="${name}" ${value?'checked':''}>${text}</label>`;
const formError=e=>{$('#modal .form-error').textContent=String(e.message||e).replace(/^Error invoking remote method 'office': Error: /,'')};

export const PERM_MODES=[
  {key:'read',access:'read',label:'Salt okunur',desc:'Okur, önerir; dosyaya dokunmaz.'},
  {key:'ask',access:'read',label:'Sor',desc:'Okur ve planlar; değişiklik öncesi onay ister.'},
  {key:'write',access:'write',label:'Düzenleme',desc:'Dosya düzenler, komut ve test çalıştırır.'},
  {key:'full',access:'full',label:'Tam',desc:'Tam yetkiyle okur, düzenler ve tüm komutları onay beklemeden çalıştırır.'}
];

export function permModeOf(a,inTeam=true){
  if(!inTeam)return 'full';
  if(a?.permissionMode&&PERM_MODES.some(m=>m.key===a.permissionMode))return a.permissionMode;
  if(a?.access==='read')return 'read';
  if(a?.access==='full')return 'full';
  return 'write';
}

export function agentUsageMetrics(s,agentId){
  const msgCount=(s.messages||[]).filter(m=>m.who===agentId).length;
  const handoffCount=(s.feed||[]).filter(e=>e.type==='handoff'&&e.agent===agentId).length;
  const u=s.usage?.[agentId]||{};
  const tok=Number(u.tokens)||0;
  const tokStr=tok>=1000?(tok/1000).toFixed(1).replace(/\.0$/,'')+'k':String(tok);
  let costNum=0,hasCost=false;
  for(const t of s.tasks||[]){
    for(const m of t.metrics||[]){
      if(m.agent===agentId&&typeof m.cost==='number'){costNum+=m.cost;hasCost=true}
    }
  }
  const costStr=hasCost?'$'+costNum.toFixed(2):(tok>0?'$'+(tok*0.000015).toFixed(2):'$0.00');
  return {msgCount,handoffCount,tokStr,costStr};
}
export function modal(title,body,foot='',submit=null,{kind='',glyph='panel-top'}={}){
  const d=$('#modal');
  d.dataset.kind=kind;
  $('#modalBody').innerHTML=`<form id="form"><header class="dialog-head"><div class="dialog-heading"><span class="dialog-glyph">${icon(glyph)}</span><h2 id="dialogTitle">${esc(title)}</h2></div>${btn('close','', 'x','icon-btn','aria-label="Kapat"')}</header><div class="dialog-body">${body}</div><div class="form-error" role="alert"></div>${foot?'<footer class="dialog-foot">'+foot+'</footer>':''}</form>`;
  if(!d.open)d.showModal();d.scrollTop=0;
  $('#form').onsubmit=async e=>{e.preventDefault();if(!submit)return;const form=e.currentTarget,b=e.submitter;b&&(b.disabled=true);try{await submit(new FormData(form),b?.value);if(form.isConnected)d.close()}catch(error){if(form.isConnected)formError(error)}finally{if(b)b.disabled=false}};
}
function planRejectForm(s,id){
  const d=s.decisions.find(x=>x.id===id&&x.kind==='plan'&&x.status==='Onay bekliyor');
  if(!d)return modal('Plan','<div class="bodytext">Bu plan artık onay beklemiyor.</div>',btn('close','Kapat'));
  const body=`<div class="bodytext">${esc(d.title)}</div>${label('Lidere not (neyi değiştirsin?)',area('note','','rows="3" maxlength="4000" autofocus placeholder="Boş bırakırsan lider planı yeniden düşünür"'))}`;
  return modal('Planı reddet',body,`<button class="danger" type="submit">${icon('x')}Reddet ve yeniden planlat</button>`,f=>api('planReview',{decision:d.id,task:d.task,action:'reject',note:String(f.get('note')||'')}),{glyph:'list-x'});
}
function leaderNoteForm(s,id){
  const task=s.tasks.find(t=>t.id===id);
  if(!task?.teamRun||!(s.running||[]).includes(id))return modal('Lidere not','<div class="bodytext">Bu görevde çalışan bir ekip yok.</div>',btn('close','Kapat'));
  const sent=(task.teamRun.userNotes||[]).map(n=>`<li>${esc(n)}</li>`).join('');
  const body=`<div class="bodytext">Ekip durmadan devam eder. Not, sıradaki işlerin talimatına ve liderin son incelemesine eklenir; şu an çalışan iş notu görmez.</div>${sent?`<div class="bodytext"><b>Gönderilen notlar</b><ul>${sent}</ul></div>`:''}${label('Not',area('text','','rows="3" maxlength="1000" required autofocus placeholder="Örn: API yanıtlarında Türkçe hata mesajı kullanın"'))}`;
  return modal('Lidere not',body,`<button type="submit">${icon('send')}Notu ilet</button>`,f=>api('leaderNote',{task:id,text:String(f.get('text')||'')}),{glyph:'message-square-plus'});
}
function planForm(s,id){
  const d=s.decisions.find(x=>x.id===id&&x.kind==='plan'&&x.status==='Onay bekliyor');
  if(!d)return modal('Plan','<div class="bodytext">Bu plan artık onay beklemiyor.</div>',btn('close','Kapat'));
  const task=s.tasks.find(t=>t.id===d.task),team=s.teams.find(t=>t.id===task?.target),members=s.agents.filter(a=>team?team.members.includes(a.id):a.id===d.agent);
  const row=(j,i)=>`<fieldset class="form-card fields plan-job"><legend>${esc(j.id)}</legend><input type="hidden" name="id${i}" value="${esc(j.id)}">
   <div class="two-fields">${label('Ajan',select('agent'+i,members.map(a=>{const md=memberDisplay(s,a,team);return option(a.id,md.roleTop+' · '+md.nameBottom,j.agent)}).join('')))}${label('Önce bitmesi gerekenler',input('after'+i,(j.after||[]).join(', '),'maxlength="400" placeholder="iş kimlikleri, virgülle"'))}</div>
   ${label('Görev',area('task'+i,j.task,'rows="3" maxlength="4000" required'))}</fieldset>`;
  const body=`<div class="bodytext">${esc(d.title)}</div><small>${esc(members.find(a=>a.id===d.agent)?.name||'Lider')} hazırladı · ${stamp(d.time)}</small>${d.jobs.map(row).join('')}${label('Not (reddedersen lidere iletilir)',area('note','','rows="2" maxlength="4000"'))}`;
  const foot=`<button type="submit" value="reject" formnovalidate>${icon('x')}Reddet</button><button type="submit" value="edit">${icon('pencil')}Düzenlemeyle onayla</button><button class="primary" type="submit" value="approve">${icon('check')}Onayla</button>`;
  const jobsOf=f=>d.jobs.map((_,i)=>({id:f.get('id'+i),agent:f.get('agent'+i),task:String(f.get('task'+i)||'').trim(),after:String(f.get('after'+i)||'').split(',').map(x=>x.trim()).filter(Boolean)}));
  return modal('Plan onayı',body,foot,(f,action)=>api('planReview',{decision:d.id,task:d.task,action:action||'approve',jobs:action==='edit'?jobsOf(f):undefined,note:action==='reject'?String(f.get('note')||''):undefined}),{glyph:'list-checks'});
}
// Ajan sorusu: bağlam, hazır seçenekler (tek tık yanıt) ve takımda "Lider karar versin".
function answerForm(s,id){
  const d=s.decisions.find(x=>x.id===id&&x.status==='Yanıt bekleniyor');
  if(!d)return modal('Ajanın sorusu','<div class="bodytext">Bu soru artık yanıt beklemiyor.</div>',btn('close','Kapat'));
  const opts=Array.isArray(d.options)?d.options:[];
  const asker=s.agents.find(a=>a.id===d.agent)?.name||'Ajan';
  const choices=opts.length?`<div class="answer-options" role="group" aria-label="Hazır yanıtlar">${opts.map((o,i)=>`<button type="submit" class="answer-option" value="opt:${i}" formnovalidate>${esc(o)}</button>`).join('')}</div>`:'';
  const left=d.autoDelegateAt?Math.max(1,Math.ceil((d.autoDelegateAt-Date.now())/60000)):0;
  const autoNote=left?`<small>Yanıt gelmezse yaklaşık ${left} dk sonra lider karar verecek.</small>`:'';
  const body=`<div class="fields"><small>${esc(asker)} soruyor · ${stamp(d.time)}${d.context?' · '+esc(d.context):''}</small><div class="bodytext">${esc(d.title)}</div>${autoNote}${choices}${label('Ya da kendi yanıtın',area('text','','rows="3" maxlength="10000" autofocus'))}</div>`;
  const foot=(d.canDelegate?`<button type="submit" value="delegate" formnovalidate>${icon('crown')}Lider karar versin</button>`:'')+saveButton('Yanıtla ve devam et');
  return modal('Ajanın sorusu',body,foot,(f,value)=>{
    if(value==='delegate')return api('delegateQuestion',{id});
    const text=value?.startsWith('opt:')?opts[Number(value.slice(4))]:String(f.get('text')||'').trim();
    if(!text)throw Error('Bir seçenek seç ya da yanıtını yaz.');
    return api('answer',{id,text});
  },{glyph:'message-circle-question'});
}
const saveButton=(text='Kaydet')=>`<button class="primary" type="submit">${icon('check')}${text}</button>`;
export const targets=(s,id)=>'<option value="">Atama seç</option><optgroup label="Takımlar">'+s.teams.map(t=>option(t.id,t.name,id)).join('')+'</optgroup><optgroup label="Bağımsız ajanlar">'+s.agents.filter(a=>(!teamOf(s,a.id)||a.id===id)&&(a.enabled||a.id===id)).map(a=>option(a.id,memberDisplay(s,a).independentLabel,id)).join('')+'</optgroup>';

const ROLE_ICON_MAP={
  lead:'crown',dev:'code',qa:'bug',analyst:'sliders-horizontal',architect:'compass',
  frontend:'palette',backend:'database',designer:'sparkles',researcher:'search-check',
  reviewer:'shield-check',ops:'server',writer:'book-open'
};
const ENGINE_ACCENT_MAP={claude:'#fb923c',codex:'#34d399',gemini:'#38bdf8',opencode:'#a78bfa'};
const ENGINE_DESC_MAP={
  claude:'Uzun bağlamda yüksek doğruluklu ajan ve mimari motoru',
  codex:'Terminal odaklı otonom kod yürütme ve test motoru',
  gemini:'Çok modlu bağlam, tarayıcı doğrulama ve paralel ajan motoru',
  opencode:'Çoklu sağlayıcı destekli açık kaynak yerel ajan motoru'
};
const PROMPT_CHIPS=[
  {label:'+ Temiz kod standardı',text:'\n- Değişiklikleri küçük, atomik ve okunabilir parçalar halinde uygula.'},
  {label:'+ Türkçe teknik yanıt',text:'\n- Tüm açıklamaları ve karar özetlerini akıcı Türkçe ile sun.'},
  {label:'+ Otomatik test doğrulama',text:'\n- Kritik mantık eklediğinde ilgili birim test senaryolarını da hazırla.'}
];

function agentForm(s,id,floor){
  const existing=s.agents.find(x=>x.id===id);
  const memberTeams=existing?.id?teamsOf(s,existing.id):[];
  const inTeam=memberTeams.length>0;
  const allRoles=[...s.roles,...(s.profileTemplates?.roles||[]).filter(r=>!s.roles.some(x=>x.id===r.id))];
  const availableRoles=inTeam?allRoles:allRoles.filter(r=>r.id!=='lead'&&r.kind!=='lead');
  const rawRoleId=existing?.role||'dev';
  const defaultRoleId=availableRoles.some(r=>r.id===rawRoleId)?rawRoleId:(availableRoles.some(r=>r.id==='dev')?'dev':availableRoles[0]?.id||'dev');
  const defaultRole=availableRoles.find(r=>r.id===defaultRoleId)||allRoles.find(r=>r.id===defaultRoleId);
  const existingNames=(s.agents||[]).map(x=>x.name);
  const initialName=existing?existing.name:suggestName(defaultRoleId,existingNames,0);
  const defaultEng=Object.keys(s.engines).find(k=>s.engines[k].installed)||'codex';
  const a=existing?{...existing,role:defaultRoleId}:{
    name:initialName,floor,engine:defaultEng,look:0,gender:'female',color:appearanceColors[0],details:{},
    role:defaultRoleId,enabled:true,description:'',roleDefinition:defaultRole?.instructions||'',
    disabled:[],access:inTeam?'write':'full',permissionMode:inTeam?'write':'full',
    parallelCopies:1,briefTools:['route','summarize','ask-user'],scope:'project',webMode:'default'
  };
  const initialRoleDef=existing?(existing.roleDefinition||defaultRole?.instructions||''):(defaultRole?.instructions||'');
  const teammateIds=new Set(memberTeams.flatMap(t=>t.members).filter(k=>k!==a.id));
  const handoffCandidates=inTeam?s.agents.filter(x=>teammateIds.has(x.id)):[];
  const allow=a.handoffs;
  const isLeadInTeam=inTeam&&(memberTeams.some(t=>t.lead===a.id)||defaultRole?.kind==='lead'||a.role==='lead');
  let curPermMode=permModeOf(a,inTeam);
  let curCopies=isLeadInTeam?1:Math.max(1,Math.min(4,Number(a.parallelCopies)||1));
  let curTools=Array.isArray(a.briefTools)&&a.briefTools.length?[...a.briefTools]:['route','summarize','ask-user'];
  let appState=appearanceOf(a);
  let activeTab='profile';
  let promptExpanded=false;
  let capFilter='all';
  let capQuery='';
  const disabledCaps=new Set(a.disabled||[]);
  let lastEngine=a.engine;
  const metrics=agentUsageMetrics(s,a.id||'');

  const roleCardsHtml=availableRoles.map(r=>{
    const ico=ROLE_ICON_MAP[r.id]||'briefcase-business';
    const shortEn=roleEnOf(r)||r.id.toUpperCase();
    const active=a.role===r.id;
    return `<button type="button" class="ast-role-card${active?' is-active':''}" data-role-card="${esc(r.id)}" aria-pressed="${active}">
      <span class="ast-role-ico">${icon(ico)}</span>
      <span class="ast-role-copy">
        <span class="ast-role-row"><strong>${esc(r.name)}</strong><em>${esc(shortEn)}</em></span>
        <small>${esc(r.functionName||r.name)}</small>
      </span>
    </button>`;
  }).join('');

  const engineCardsHtml=Object.entries(registry).map(([k,e])=>{
    const info=s.engines[k],installed=!!info?.installed,auth=info?.auth||'';
    const statusText=installed?(auth||'Kurulu'):info?'Kurulum gerekli':'Taranıyor';
    const mCount=modelsForEngine(s,k).length;
    const acc=ENGINE_ACCENT_MAP[k]||e.color||'#d2f87c';
    const ico=k==='codex'?'terminal':k==='claude'?'sparkles':k==='gemini'?'zap':'layers';
    return `<label class="ast-engine-card" style="--eng-c:${acc}" data-eng-card="${esc(k)}">
      <input type="radio" name="engine" value="${esc(k)}" ${a.engine===k?'checked':''}>
      <div class="ast-eng-top">
        <div class="ast-eng-id">
          <span class="ast-eng-ico">${icon(ico)}</span>
          <div><strong>${esc(e.name)}</strong><small>${esc(e.vendor)} · ${mCount} model</small></div>
        </div>
        <span class="ast-eng-pill${installed?' ok':''}"><i></i>${esc(statusText)}</span>
      </div>
      <p class="ast-eng-desc">${esc(ENGINE_DESC_MAP[k]||'')}</p>
    </label>`;
  }).join('');

  const permExtrasHtml=inTeam?`
    <div class="ast-perm-block">
      <div class="ast-sec-row"><span class="ast-mini-label">Takım Çalışma Yetkisi</span><small id="permEngineNote">${esc(registry[a.engine]?.name||a.engine)} aşağıdaki izni uygular.</small></div>
      <div class="studio-perm-bar" role="radiogroup" aria-label="Çalışma yetkisi">
        ${PERM_MODES.map(m=>`<button type="button" class="studio-perm-btn${curPermMode===m.key?' is-active':''}" data-perm-mode="${esc(m.key)}" aria-pressed="${curPermMode===m.key}">${esc(m.label)}</button>`).join('')}
      </div>
      <small class="studio-perm-desc" id="permModeDesc">${esc(PERM_MODES.find(m=>m.key===curPermMode)?.desc||'')}</small>
    </div>
    <div class="ast-two-grid">
      <div class="ast-sub-card">
        <span class="ast-mini-label">Paralel Kopya</span>
        <div class="studio-copy-row">
          <div class="studio-copy-stepper">
            <button type="button" data-copy-step="-1" ${isLeadInTeam?'disabled':''} aria-label="Azalt">−</button>
            <strong id="parallelCopyVal">×${curCopies}</strong>
            <button type="button" data-copy-step="1" ${isLeadInTeam?'disabled':''} aria-label="Artır">+</button>
          </div>
          <small>${isLeadInTeam?'Lead her zaman tek kopya çalışır.':'Aynı anda çalışabilen kopya.'}</small>
        </div>
      </div>
      <div class="ast-sub-card">
        <span class="ast-mini-label">Brief Araçları</span>
        <div class="studio-tools-chips" id="briefToolsBox"></div>
      </div>
    </div>`:'';

  const teamHandoffHtml=inTeam?`
    <div class="ast-handoff-box">
      <div class="ast-sec-row">
        <div><h4>Devredebileceği Ajanlar</h4><small id="handoffSummaryHint">${handoffCandidates.length?esc(handoffCandidates.map(v=>roleEnOf(s.roles.find(r=>r.id===(memberTeams[0]?.roleOverrides?.[v.id]||v.role))||v.role)).join(', '))+' ile görev devri':'Takımda başka üye yok'}</small></div>
      </div>
      <div class="handoff-modes" role="radiogroup" aria-label="Devredebileceği ajanlar">
        <label class="handoff-mode-card"><input type="radio" name="handoffMode" value="team" ${allow==null?'checked':''}><span class="mode-ico">${icon('users')}</span><span><strong>Etkin takım üyeleri</strong><small>Tüm aktif üyelere devir açık.</small></span></label>
        <label class="handoff-mode-card"><input type="radio" name="handoffMode" value="selected" ${allow!=null?'checked':''}><span class="mode-ico">${icon('user-check')}</span><span><strong>Özel izin seçimi</strong><small>Kartlardan izinli / kapalı seç.</small></span></label>
      </div>
      <div id="recipients" class="studio-teammate-grid">
        ${handoffCandidates.map(v=>{
          const md=memberDisplay(s,v,memberTeams[0]);
          const roleObj=s.roles.find(r=>r.id===(memberTeams[0]?.roleOverrides?.[v.id]||v.role));
          const permitted=allow==null||allow.includes(v.id);
          return `<label class="studio-teammate-card${permitted?' is-permitted':' is-blocked'}" data-teammate-card="${esc(v.id)}">
            <input type="checkbox" name="recipient" value="${esc(v.id)}" ${permitted?'checked':''} hidden>
            ${avatar(v)}
            <span class="studio-teammate-copy"><strong>${esc(md.roleEn||md.roleTop)} · ${esc(md.nameBottom)}</strong><small>${esc(roleObj?.functionName||md.roleTitle)}</small></span>
            <em class="studio-permit-tag">${permitted?'izinli':'kapalı'}</em>
          </label>`;
        }).join('')||'<div class="recipient-empty">Bu takımda başka üye yok.</div>'}
      </div>
    </div>`:'';

  const body=`<div class="ast-studio" id="astStudio" style="--studio-accent:${ENGINE_ACCENT_MAP[a.engine]||'#d2f87c'}">
    <div class="ast-ambient" aria-hidden="true"></div>
    <nav class="ast-tabs" role="tablist" aria-label="Ajan oluşturma adımları">
      <button type="button" class="ast-tab is-active" role="tab" data-ast-tab="profile" aria-selected="true">
        <span class="ast-tab-ico">${icon('user')}</span>
        <span class="ast-tab-copy"><span class="ast-tab-head"><em>01</em><strong>Profil & Rol</strong></span><small data-ast-meta="profile"></small></span>
      </button>
      <button type="button" class="ast-tab" role="tab" data-ast-tab="appearance" aria-selected="false">
        <span class="ast-tab-ico">${icon('sparkles')}</span>
        <span class="ast-tab-copy"><span class="ast-tab-head"><em>02</em><strong>Görünüm</strong></span><small data-ast-meta="appearance"></small></span>
      </button>
      <button type="button" class="ast-tab" role="tab" data-ast-tab="engine" aria-selected="false">
        <span class="ast-tab-ico">${icon('cpu')}</span>
        <span class="ast-tab-copy"><span class="ast-tab-head"><em>03</em><strong>Motor & Yetki</strong></span><small data-ast-meta="engine"></small></span>
      </button>
      <button type="button" class="ast-tab" role="tab" data-ast-tab="skills" aria-selected="false">
        <span class="ast-tab-ico">${icon('sliders-horizontal')}</span>
        <span class="ast-tab-copy"><span class="ast-tab-head"><em>04</em><strong>Devir & Yetenekler</strong></span><small data-ast-meta="skills"></small></span>
      </button>
    </nav>

    <div class="ast-body">
      <aside class="ast-stage">
        <div class="ast-stage-top">
          <span class="ast-stage-pill" id="astStageBadge"></span>
          <span class="ast-stage-hint">↔ Sürükle</span>
        </div>

        <div class="ast-canvas-wrap">
          <div class="ast-canvas-grid" aria-hidden="true"></div>
          <div class="ast-canvas-glow" aria-hidden="true"></div>
          <canvas id="astPreviewCanvas" aria-label="Canlı 3B ajan karakteri"></canvas>
        </div>

        <div class="ast-stage-controls">
          <div class="ast-orbit-pill">
            <button type="button" id="astRotL" title="Sola döndür">${icon('rotate-ccw')}</button>
            <button type="button" id="astRotReset" class="ast-orbit-txt" title="Ön açı">Ön</button>
            <button type="button" id="astRotR" title="Sağa döndür">${icon('rotate-cw')}</button>
            <span class="ast-orbit-sep"></span>
            <button type="button" id="astStageRandom" class="ast-orbit-rand" title="Tüm özellikleri rastgele karıştır">${icon('shuffle')}<span>Karıştır</span></button>
          </div>
          <div class="ast-pose-bar" role="group" aria-label="Canlı animasyon önizleme">
            <button type="button" class="is-active" data-ast-pose="preview">Canlı</button>
            <button type="button" data-ast-pose="hair">Saç</button>
            <button type="button" data-ast-pose="walking">Yürü</button>
            <button type="button" data-ast-pose="typing">Kod</button>
            <button type="button" data-ast-pose="drinkCoffee">Kahve</button>
            <button type="button" data-ast-pose="phone">Telefon</button>
            <button type="button" data-ast-pose="drinkWater">Su</button>
            <button type="button" data-ast-pose="stretch">Esne</button>
          </div>
        </div>

        <div class="ast-summary">
          <div class="ast-summary-head">
            <div class="ast-summary-id">
              <div class="ast-summary-name-row">
                <strong id="astSumName">${esc(a.name)}</strong>
                <span class="ast-role-tag" id="astSumRole"></span>
              </div>
              <small id="astSumFloor"></small>
            </div>
            <button type="button" class="ast-edit-style-btn" id="astJumpAppearance">Stili Düzenle</button>
          </div>

          <div class="ast-quick-colors">
            <span>Hızlı renk</span>
            <div class="ast-quick-dots" id="astQuickDots"></div>
          </div>

          <div class="ast-summary-chips">
            <button type="button" class="ast-sum-chip" data-ast-jump="engine">
              <i class="ast-chip-dot" id="astChipEngDot"></i>
              <span><small>Motor</small><strong id="astChipEngName"></strong></span>
            </button>
            <button type="button" class="ast-sum-chip" data-ast-jump="skills">
              ${icon('shield')}
              <span><small>${inTeam?'Takım İzni':'Tam Yetki'}</small><strong id="astChipTools"></strong></span>
            </button>
          </div>
        </div>
      </aside>

      <main class="ast-main" id="astMain">
        <section class="ast-pane" data-ast-pane="profile">
          <div class="ast-sec">
            <div class="ast-sec-head"><h3>Temel Kimlik</h3><p>Ajanın adı, çalışma kapsamı ve 3B ofisteki konumu.</p></div>
            <div class="ast-id-grid">
              <div class="ast-field ast-id-name">
                <label for="astNameInput">Ajan adı</label>
                <div class="ast-input-pill">
                  <input id="astNameInput" name="name" value="${esc(a.name)}" required maxlength="48" autofocus placeholder="Örn: Selin">
                  <button type="button" id="suggestNameBtn" class="ast-inline-btn" title="Otomatik yeni isim öner">${icon('sparkles')}<span>Öner</span></button>
                </div>
              </div>
              <div class="ast-field ast-id-scope">
                <label>Kapsam</label>
                <input type="hidden" name="scope" value="${esc(a.scope||'project')}">
                <div class="ast-seg" role="group" aria-label="Kapsam">
                  <button type="button" data-ast-scope="project" class="${(a.scope||'project')==='project'?'is-active':''}">Bu proje</button>
                  <button type="button" data-ast-scope="global" class="${a.scope==='global'?'is-active':''}">Tüm alanlar</button>
                </div>
              </div>
              <div class="ast-field ast-id-floor">
                <label for="astFloorSelect">Ofis katı</label>
                <select id="astFloorSelect" name="floor" class="ast-select">${s.floors.map((f,i)=>option(i+1,(i+1)+'. kat · '+f,a.floor)).join('')}</select>
              </div>
            </div>
          </div>

          <div class="ast-sec">
            <div class="ast-sec-head ast-sec-row">
              <div><h3>Uzmanlık Rolü</h3><p>Tek tıkla rol seçin; yetki profili ve başlangıç sistem talimatı otomatik uyarlanır.</p></div>
              <span class="ast-authority-pill" id="roleHint"></span>
            </div>
            <input type="hidden" name="role" value="${esc(a.role)}">
            <div class="ast-role-grid">${roleCardsHtml}</div>
          </div>

          <div class="ast-sec">
            <div class="ast-field">
              <label for="astDescInput">Profil notu <small>· İsteğe bağlı</small></label>
              <input id="astDescInput" name="description" value="${esc(a.description||'')}" maxlength="4000" class="ast-text-input" placeholder="Bu ajanın kişisel yaklaşımı, odaklandığı modül veya ekip içi notları…">
            </div>

            <div class="ast-prompt-block">
              <div class="ast-sec-row">
                <div class="ast-prompt-title">
                  <span class="ast-mini-label">Sistem Talimatları</span>
                  <span class="ast-count-pill" id="roleWordCount">${initialRoleDef.length} karakter · ${wordCount(initialRoleDef)} kelime</span>
                </div>
                <div class="ast-prompt-actions">
                  <button type="button" id="resetRoleDefBtn" class="ast-soft-btn">${icon('refresh-cw')}<span>Varsayılanı yükle</span></button>
                  <button type="button" id="expandPromptBtn" class="ast-soft-btn ast-icon-only" title="Genişlet / Daralt">${icon('maximize-2')}</button>
                </div>
              </div>
              <div class="ast-prompt-box">
                <textarea name="roleDefinition" id="astRoleDef" rows="5" maxlength="16000" placeholder="Her turda sistem istemi olarak gönderilecek yönergeleri yazın…">${esc(initialRoleDef)}</textarea>
                <div class="ast-prompt-chips">
                  <span>Hızlı ekle:</span>
                  ${PROMPT_CHIPS.map((c,i)=>`<button type="button" data-prompt-chip="${i}">${esc(c.label)}</button>`).join('')}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="ast-pane" data-ast-pane="appearance" hidden>
          <div class="ast-sec-row ast-app-head">
            <div><h3>Karakter Stüdyosu</h3><p>Her parçayı tek tek özelleştirin; Rastgele butonu tüm özellikleri bağımsız olarak harmanlar.</p></div>
            <div class="ast-app-actions">
              <div class="ast-seg" role="group" aria-label="Cinsiyet">
                <button type="button" data-ast-gender="female">Kadın</button>
                <button type="button" data-ast-gender="male">Erkek</button>
              </div>
              <button type="button" id="astRandomAll" class="ast-soft-btn ast-rand-accent">${icon('shuffle')}<span>Rastgele</span></button>
            </div>
          </div>

          <div class="ast-panel-card">
            <div class="ast-sec-row"><span class="ast-card-label">${icon('shirt')}Üst kıyafet rengi</span><span class="ast-accent-val" id="astColorName"></span></div>
            <div class="ast-outfit-swatches" id="astOutfitSwatches"></div>
          </div>

          <div class="ast-two-grid">
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('scissors')}Saç stili</span>
              <div class="ast-pill-group" data-opt-pills="hairStyle"></div>
            </div>
            <div class="ast-panel-card ast-tone-stack">
              <div class="ast-tone-group">
                <div class="ast-sec-row"><span class="ast-card-label">Saç rengi</span><small id="astValHairColor"></small></div>
                <div class="ast-dot-group" data-opt-dots="hairColor"></div>
              </div>
              <div class="ast-tone-split">
                <div class="ast-tone-group">
                  <span class="ast-mini-sub">${icon('sun-medium')}Ten rengi</span>
                  <div class="ast-dot-group sm" data-opt-dots="skinColor"></div>
                </div>
                <div class="ast-tone-group">
                  <span class="ast-mini-sub">${icon('eye')}Göz rengi</span>
                  <div class="ast-dot-group sm" data-opt-dots="eyeColor"></div>
                </div>
              </div>
            </div>
          </div>

          <div class="ast-two-grid">
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('scan-face')}Yüz şekli</span>
              <div class="ast-pill-group" data-opt-pills="faceShape"></div>
            </div>
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('smile')}Yüz ifadesi</span>
              <div class="ast-pill-group" data-opt-pills="expression"></div>
            </div>
          </div>

          <div class="ast-two-grid">
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('crown')}Baş aksesuarı</span>
              <div class="ast-pill-group" data-opt-pills="headwear"></div>
            </div>
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('shirt')}Üst giyim kesimi</span>
              <div class="ast-pill-group" data-opt-pills="top"></div>
            </div>
          </div>

          <div class="ast-two-grid">
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('columns-2')}Alt kıyafet</span>
              <div class="ast-pill-group" data-opt-pills="bottoms"></div>
            </div>
            <div class="ast-panel-card">
              <span class="ast-card-label">${icon('footprints')}Ayakkabı</span>
              <div class="ast-pill-group" data-opt-pills="shoes"></div>
            </div>
          </div>
        </section>

        <section class="ast-pane" data-ast-pane="engine" hidden>
          <div class="ast-sec">
            <div class="ast-sec-head ast-sec-row">
              <div><h3>${icon('cpu')}Yapay Zekâ Motoru</h3><p>Çalıştırılacak yerel CLI sağlayıcısı, model profili ve web araçları.</p></div>
              <span class="ast-count-pill" id="astModelCountPill"></span>
            </div>
            <div class="ast-eng-grid" role="radiogroup" aria-label="Motor">${engineCardsHtml}</div>
          </div>

          <div id="modelFields" class="ast-sec"></div>

          <div class="ast-panel-card ast-perm-card">
            <div class="ast-perm-top">
              <div class="ast-perm-id">
                <span class="ast-perm-ico">${icon(inTeam?'lock':'shield-check')}</span>
                <div>
                  <div class="ast-perm-title-row">
                    <h4>Görev alabilir</h4>
                    <span class="ast-lime-pill">${inTeam?'Takım Politikası · Kontrollü':'Tam Yetki · Bağımsız'}</span>
                  </div>
                  <p id="astPermSummary">${inTeam?'Takım görevlerine katılır ve devir kurallarına uygun olarak çalışır.':'Bağımsız ajan olarak okuma, dosya düzenleme ve komut yürütme dahil tam yetkiyle çalışır.'}</p>
                </div>
              </div>
              <label class="ast-switch" aria-label="Görev alabilir">
                <input type="checkbox" name="enabled" ${a.enabled?'checked':''}>
                <span><i></i></span>
              </label>
            </div>
            ${permExtrasHtml}
            <div class="ast-perm-pills" id="astPermPills"></div>
          </div>
        </section>

        <section class="ast-pane" data-ast-pane="skills" hidden>
          <div class="ast-panel-card ast-handoff-hero">
            <div class="ast-handoff-copy">
              <span class="ast-perm-ico">${icon(inTeam?'users':'user')}</span>
              <div>
                <h4>${inTeam?'Takım Görev Devri Aktif · '+esc(memberTeams.map(t=>t.name).join(', ')):'Bağımsız Çalışma Modu'}</h4>
                <p>${inTeam?'Aynı takımdaki izinli üyelerle görev devri yapabilir ve brief paylaşabilir.':'Herhangi bir takıma bağlı olmadığı için sohbet alanında doğrudan seninle çalışır ve tüm işleri tek başına tamamlar.'}</p>
              </div>
            </div>
            <div class="ast-telemetry">
              <div><small>mesaj</small><strong>${metrics.msgCount}</strong></div>
              <div><small>devir</small><strong>${inTeam?metrics.handoffCount:'0'}</strong></div>
              <div><small>token</small><strong>${esc(metrics.tokStr)}</strong></div>
              <div><small>maliyet</small><strong>${esc(metrics.costStr)}</strong></div>
            </div>
          </div>

          ${teamHandoffHtml}

          <div class="ast-sec">
            <div class="ast-sec-head ast-sec-row">
              <div><h3>${icon('puzzle')}Yetenekler, Eklentiler ve MCP</h3><p>Aktif araçlar sonraki turda ajanın brief bağlamına otomatik yüklenir.</p></div>
              <div class="ast-cap-head-actions">
                <button type="button" id="capRescanBtn" class="ast-rescan-btn" title="Yerel yetenek, eklenti ve MCP listesini yeniden tara">${icon('refresh-cw')}<span>Yeniden tara</span></button>
                <span class="ast-lime-pill mono" id="capCount">0/0 açık</span>
              </div>
            </div>
            <div id="capFields" class="ast-caps-wrap"></div>
          </div>
        </section>
      </main>
    </div>
  </div>`;

  const foot=`<div class="ast-foot-left">
      ${a.id?btn('confirmDeleteAgent','Sil','trash-2','danger delete-profile','data-id="'+esc(a.id)+'"'):''}
      <span class="ast-foot-summary" id="agentSummaryFoot"></span>
    </div>
    <div class="ast-foot-right">
      <div class="ast-step-nav">
        <button type="button" id="astPrevTab" class="ast-step-btn" title="Önceki sekme">${icon('chevron-left')}</button>
        <button type="button" id="astNextTab" class="ast-step-btn" title="Sonraki sekme">${icon('chevron-right')}</button>
      </div>
      ${btn('close','Vazgeç','','subtle')}
      ${saveButton(a.id?'Değişiklikleri kaydet':'Ajanı oluştur')}
    </div>`;

  modal(a.id?a.name+' · Ajan ayarları':'Ajan Oluştur',body,foot,async f=>{
    const eng=f.get('engine');
    const finalDisabled=[...disabledCaps];
    const roleVal=f.get('role');
    const handoffMode=inTeam?f.get('handoffMode'):'team';
    const pickedRecipients=f.getAll('recipient');
    const permEntry=PERM_MODES.find(m=>m.key===curPermMode)||PERM_MODES[2];
    await api('agent',{
      id:a.id,
      look:appState.look,
      gender:appState.gender,
      color:appState.color,
      details:{...appState.details},
      name:f.get('name'),
      description:f.get('description'),
      roleDefinition:f.get('roleDefinition'),
      template:roleVal,
      scope:f.get('scope')||'project',
      role:roleVal,
      floor:Number(f.get('floor')),
      engine:eng,
      model:f.get('model'),
      effort:f.get('effort'),
      fast:f.get('fast'),
      webMode:f.get('webMode')||'default',
      access:inTeam?permEntry.access:'full',
      permissionMode:inTeam?permEntry.key:'full',
      parallelCopies:curCopies,
      briefTools:curTools,
      enabled:f.has('enabled'),
      handoffs:inTeam?(handoffMode==='team'&&pickedRecipients.length===handoffCandidates.length?null:pickedRecipients):null,
      disabled:finalDisabled
    });
  },{kind:'agent',glyph:'wand-sparkles'});

  const dialog=$('#modal'),form=$('#form'),studio=$('#astStudio');
  const TAB_ORDER=['profile','appearance','engine','skills'];
  let suggestSeed=1,nameManuallyEdited=Boolean(existing);

  // Canlı 3B karakter sahnesi (tüm sekmelerde sabit ve canlı!)
  const livePreview=createLivePreview($('#astPreviewCanvas'),()=>({
    state:appState,
    accent:ENGINE_ACCENT_MAP[form.elements.engine?.value||a.engine]||'#d2f87c'
  }));
  dialog.addEventListener('close',()=>livePreview.dispose(),{once:true});

  function updateWordCount(){
    const badge=$('#roleWordCount');
    const val=form.elements.roleDefinition.value||'';
    if(badge)badge.textContent=`${val.length} karakter · ${wordCount(val)} kelime`;
  }

  function renderBriefTools(){
    const box=$('#briefToolsBox');if(!box)return;
    const presetTools=['route','summarize','ask-user','verify','delegate'];
    const addable=presetTools.filter(t=>!curTools.includes(t));
    box.innerHTML=curTools.map(t=>`<span class="studio-tool-chip">${esc(t)}<button type="button" data-remove-tool="${esc(t)}" aria-label="${esc(t)} kaldır">×</button></span>`).join('')+
      (addable.length?`<button type="button" class="studio-tool-add" data-add-tool="${esc(addable[0])}">+ ekle</button>`:'');
    box.querySelectorAll('[data-remove-tool]').forEach(b=>b.onclick=()=>{curTools=curTools.filter(x=>x!==b.dataset.removeTool);renderBriefTools()});
    const addBtn=box.querySelector('[data-add-tool]');
    if(addBtn)addBtn.onclick=()=>{if(!curTools.includes(addBtn.dataset.addTool))curTools.push(addBtn.dataset.addTool);renderBriefTools()};
  }
  renderBriefTools();

  function renderPermPills(){
    const box=$('#astPermPills');if(!box)return;
    const webOff=(form.elements.webMode?.value||'default')==='off';
    const canRun=form.elements.enabled?.checked;
    const items=[
      {label:'Dosya okuma',ok:true},
      {label:'Kod düzenleme',ok:!inTeam||(canRun&&curPermMode!=='read')},
      {label:'Terminal komutları',ok:!inTeam||curPermMode==='write'||curPermMode==='full'},
      {label:'Web araştırması',ok:!webOff}
    ];
    box.innerHTML=items.map(it=>`<span class="ast-perm-pill${it.ok?'':' is-off'}"><i></i>${esc(it.label)}</span>`).join('')+
      `<span class="ast-perm-info">${icon('info')}Sohbetler &gt; Profil İzinleri'nden özelleştirilebilir</span>`;
  }

  function renderAppearanceControls(){
    const catalog=genderAppearanceOptions(appState.gender);
    const res=resolvedAppearance(appState).resolved;
    const cIdx=appearanceColors.indexOf(appState.color);
    const cName=cIdx>=0?appearanceColorNames[cIdx]:appState.color;
    const genderTxt=appState.gender==='female'?'Kadın':'Erkek';

    const badge=$('#astStageBadge');
    if(badge)badge.innerHTML=`<span>${genderTxt}</span><em>·</em><b>${esc(cName)}</b>`;
    const colorNameEl=$('#astColorName');
    if(colorNameEl)colorNameEl.textContent=cName;
    const hcVal=$('#astValHairColor');
    if(hcVal)hcVal.textContent=catalog.hairColor.names[res.hairColor]||'';

    for(const b of form.querySelectorAll('[data-ast-gender]'))b.classList.toggle('is-active',b.dataset.astGender===appState.gender);

    const quickDots=$('#astQuickDots');
    if(quickDots){
      quickDots.innerHTML=appearanceColors.slice(0,6).map((hex,i)=>`<button type="button" class="ast-qdot${appState.color===hex?' is-active':''}" data-ast-color="${hex}" style="background:${hex}" title="${esc(appearanceColorNames[i])}" aria-label="${esc(appearanceColorNames[i])}"></button>`).join('');
    }
    const outfitBox=$('#astOutfitSwatches');
    if(outfitBox){
      outfitBox.innerHTML=appearanceColors.map((hex,i)=>`<button type="button" class="ast-swatch${appState.color===hex?' is-active':''}" data-ast-color="${hex}" style="background:${hex}" title="${esc(appearanceColorNames[i])}" aria-label="${esc(appearanceColorNames[i])}">${appState.color===hex?'<i></i>':''}</button>`).join('');
    }

    for(const host of form.querySelectorAll('[data-opt-pills]')){
      const key=host.dataset.optPills,entry=catalog[key];
      if(!entry)continue;
      const activeIdx=res[key];
      host.innerHTML=entry.names.map((name,i)=>{
        const dot=entry.colors?.[i]?`<i class="ast-pill-dot" style="background:${entry.colors[i]}"></i>`:'';
        return `<button type="button" class="ast-opt-pill${activeIdx===i?' is-active':''}" data-opt-key="${key}" data-opt-val="${i}">${dot}<span>${esc(name)}</span></button>`;
      }).join('');
    }
    for(const host of form.querySelectorAll('[data-opt-dots]')){
      const key=host.dataset.optDots,entry=catalog[key];
      if(!entry?.colors)continue;
      const activeIdx=res[key];
      host.innerHTML=entry.colors.map((hex,i)=>`<button type="button" class="ast-color-dot${activeIdx===i?' is-active':''}" data-opt-key="${key}" data-opt-val="${i}" style="background:${hex}" title="${esc(entry.names[i])}" aria-label="${esc(entry.names[i])}"></button>`).join('');
    }
    syncMeta();
  }

  function syncMeta(){
    const roleObj=availableRoles.find(r=>r.id===form.elements.role.value);
    const floorIdx=Math.max(0,(Number(form.elements.floor.value)||1)-1);
    const floorName=(floorIdx+1)+'. kat · '+(s.floors[floorIdx]||'Ofis');
    const engKey=form.elements.engine.value,engName=registry[engKey]?.name||engKey;
    const engAcc=ENGINE_ACCENT_MAP[engKey]||'#d2f87c';
    studio.style.setProperty('--studio-accent',engAcc);

    const effVal=form.elements.effort?.value||'';
    const effName=effVal?effortLabel(effVal):'Otomatik';
    const cIdx=appearanceColors.indexOf(appState.color);
    const cName=cIdx>=0?appearanceColorNames[cIdx]:'Özel';
    const genderTxt=appState.gender==='female'?'Kadın':'Erkek';
    const capTotals=getCapStats();
    const agentNm=form.elements.name.value.trim()||'İsimsiz Ajan';

    const set=(k,txt)=>{const el=form.querySelector('[data-ast-meta="'+k+'"]');if(el)el.textContent=txt};
    set('profile',(roleObj?roleObj.name:'Uzman')+' · '+(floorIdx+1)+'. kat');
    set('appearance',genderTxt+' · '+cName);
    set('engine',engName+' · '+effName);
    set('skills',(inTeam?'Takımda':'Bağımsız')+' · '+capTotals.enabled+' araç');

    if($('#astSumName'))$('#astSumName').textContent=agentNm;
    if($('#astSumRole'))$('#astSumRole').textContent=roleObj?(roleEnOf(roleObj)||roleObj.name):'';
    if($('#astSumFloor'))$('#astSumFloor').textContent=floorName;
    if($('#astChipEngDot'))$('#astChipEngDot').style.background=engAcc;
    if($('#astChipEngName'))$('#astChipEngName').textContent=engName;
    if($('#astChipTools'))$('#astChipTools').textContent=capTotals.enabled+' aktif araç';
    if($('#permEngineNote'))$('#permEngineNote').textContent=engName+' aşağıdaki izni uygular.';
    if($('#astJumpAppearance'))$('#astJumpAppearance').hidden=activeTab==='appearance';

    const footHint=$('#agentSummaryFoot');
    if(footHint)footHint.innerHTML=`<i class="ast-foot-dot" style="background:${engAcc}"></i><strong>${esc(agentNm)}</strong><span>·</span><em>${esc(roleObj?roleLabel(roleObj):'')}</em><span>·</span><em>${esc(engName)}</em>`;
  }

  function showTab(tabId){
    activeTab=tabId;
    for(const p of form.querySelectorAll('[data-ast-pane]')){
      const hide=p.dataset.astPane!==tabId;
      p.hidden=hide;
    }
    for(const t of form.querySelectorAll('[data-ast-tab]')){
      const on=t.dataset.astTab===tabId;
      t.classList.toggle('is-active',on);
      t.setAttribute('aria-selected',String(on));
    }
    const idx=TAB_ORDER.indexOf(tabId);
    if($('#astPrevTab'))$('#astPrevTab').disabled=idx<=0;
    if($('#astNextTab'))$('#astNextTab').disabled=idx>=TAB_ORDER.length-1;
    $('#astMain').scrollTop=0;
    syncMeta();
  }

  function getEngineCapItems(k){
    const e=s.engines[k]||{};
    const out=[];
    const defs=[
      {key:'skills',type:'skill',label:'Yetenekler'},
      {key:'plugins',type:'plugin',label:'Eklentiler'},
      {key:'mcp',type:'mcp',label:'MCP'}
    ];
    for(const d of defs){
      const items=e[d.key]||[],mode=e.controls?.[d.key]||'read';
      if(mode==='group'&&items.length){
        out.push({cap:d.key+':*',name:d.label+' (Tüm grup)',desc:`${items.length} kayıtlı öğe`,type:d.type,scope:d.label,toggleable:true});
      }
      for(const item of items){
        const n=typeof item==='string'?item:item.name;
        const file=typeof item==='string'?'':(item.file||item.path||'');
        const normal=v=>String(v||'').replaceAll('\\','/').toLowerCase();
        const source=d.type==='mcp'?'MCP':d.type==='plugin'?'Eklenti':(file?(normal(file).startsWith(normal(s.project)+'/')?'Proje':normal(file).includes('/plugins/')?'Eklenti':'Yerel'):'Yerel');
        out.push({cap:d.key+':'+n,name:n,desc:file||d.label,type:d.type,scope:source,toggleable:mode==='individual'});
      }
    }
    return out;
  }

  function getCapStats(){
    const items=getEngineCapItems(form.elements.engine?.value||a.engine);
    const total=items.length;
    const enabled=items.filter(it=>!it.toggleable||!disabledCaps.has(it.cap)).length;
    return {
      total,enabled,
      skill:items.filter(i=>i.type==='skill').length,
      plugin:items.filter(i=>i.type==='plugin').length,
      mcp:items.filter(i=>i.type==='mcp').length
    };
  }

  function renderCaps(){
    const k=form.elements.engine.value;
    const allItems=getEngineCapItems(k);
    const stats=getCapStats();
    const q=capQuery.trim().toLocaleLowerCase('tr');
    const filtered=allItems.filter(it=>{
      if(capFilter!=='all'&&it.type!==capFilter)return false;
      if(!q)return true;
      return it.name.toLocaleLowerCase('tr').includes(q)||it.desc.toLocaleLowerCase('tr').includes(q);
    });
    const toggleableFiltered=filtered.filter(it=>it.toggleable);
    const badge=$('#capCount');
    if(badge)badge.textContent=stats.total?`${stats.enabled}/${stats.total} açık`:'Kayıt yok';

    const tabs=[
      {id:'all',label:'Tümü',count:stats.total},
      {id:'skill',label:'Yetenekler',count:stats.skill},
      {id:'plugin',label:'Eklentiler',count:stats.plugin},
      {id:'mcp',label:'MCP',count:stats.mcp}
    ];
    const listHtml=filtered.length
      ?`<div class="ast-cap-grid">${filtered.map(it=>{
          const checked=!disabledCaps.has(it.cap);
          const tagCls=it.type==='mcp'?'is-mcp':it.type==='plugin'?'is-plug':'is-local';
          if(!it.toggleable){
            return `<div class="ast-cap-card is-readonly" title="${esc(it.desc)}"><span class="ast-cap-chk is-on">${icon('check')}</span><div class="ast-cap-copy"><strong>${esc(it.name)}</strong><small>${esc(it.desc)}</small></div><span class="ast-cap-tag ${tagCls}">${esc(it.scope)}</span></div>`;
          }
          return `<label class="ast-cap-card${checked?' is-on':''}" title="${esc(it.desc)}"><input type="checkbox" data-cap="${esc(it.cap)}" ${checked?'checked':''} hidden><span class="ast-cap-chk">${icon('check')}</span><div class="ast-cap-copy"><strong>${esc(it.name)}</strong><small>${esc(it.desc)}</small></div><span class="ast-cap-tag ${tagCls}">${esc(it.scope)}</span></label>`;
        }).join('')}</div>`
      :`<div class="ast-cap-empty">${icon('server')}<strong>${capFilter==='mcp'?'Bağlı MCP sunucusu bulunamadı':'Eşleşen araç bulunamadı'}</strong><small>${capFilter==='mcp'?'Bu motor için kayıtlı MCP sunucusu yok.':'Farklı bir anahtar kelime deneyin veya filtreyi değiştirin.'}</small></div>`;

    $('#capFields').innerHTML=`<div class="ast-cap-toolbar">
      <div class="ast-cap-search">${icon('search')}<input type="search" id="capSearch" value="${esc(capQuery)}" placeholder="Yetenek, eklenti veya MCP sunucusu ara…"></div>
      <div class="ast-cap-filters">${tabs.map(t=>`<button type="button" class="ast-cap-ftab${capFilter===t.id?' is-active':''}" data-cap-filter="${t.id}"><span>${t.label}</span><em>${t.count}</em></button>`).join('')}</div>
    </div>
    ${toggleableFiltered.length?`<div class="ast-cap-bulk"><span>${filtered.length} öğe listeleniyor</span><div><button type="button" data-cap-bulk="on">Tümünü aç</button><button type="button" data-cap-bulk="off">Tümünü kapat</button></div></div>`:''}
    ${listHtml}`;

    const sInput=$('#capSearch');
    if(sInput){
      sInput.oninput=ev=>{capQuery=ev.target.value;const pos=sInput.selectionStart;renderCaps();const next=$('#capSearch');if(next){next.focus();next.setSelectionRange(pos,pos)}};
    }
    for(const fb of form.querySelectorAll('[data-cap-filter]'))fb.onclick=()=>{capFilter=fb.dataset.capFilter;renderCaps()};
    for(const bb of form.querySelectorAll('[data-cap-bulk]'))bb.onclick=()=>{
      const turnOn=bb.dataset.capBulk==='on';
      for(const it of toggleableFiltered){if(turnOn)disabledCaps.delete(it.cap);else disabledCaps.add(it.cap)}
      renderCaps();syncMeta();
    };
    for(const cb of form.querySelectorAll('#capFields input[data-cap]'))cb.onchange=()=>{
      if(cb.checked)disabledCaps.delete(cb.dataset.cap);else disabledCaps.add(cb.dataset.cap);
      cb.closest('.ast-cap-card')?.classList.toggle('is-on',cb.checked);
      const st=getCapStats();
      if($('#capCount'))$('#capCount').textContent=`${st.enabled}/${st.total} açık`;
      syncMeta();
    };
    syncMeta();
  }

  function drawEngine(){
    const k=form.elements.engine.value,same=k===a.engine,models=modelsForEngine(s,k),model=same?a.model:'';
    if(k!==lastEngine){disabledCaps.clear();if(same)for(const d of a.disabled||[])disabledCaps.add(d);lastEngine=k}
    const webVal=same?a.webMode||'default':'default';
    if($('#astModelCountPill'))$('#astModelCountPill').textContent=`${models.length} güncel model`;

    const webOptions=[
      ['default','Sağlayıcı varsayılanı','Motorun önerdiği erişim politikası'],
      ['on',k==='codex'?'Canlı web araması':'Web araçlarına izin ver','Güncel dokümantasyon ve arama açık'],
      ['off','Web araçlarını kapat','Yalnızca yerel proje bağlamı']
    ];
    $('#modelFields').innerHTML=`<div class="ast-two-grid ast-model-row">
      <div class="ast-field">
        ${renderModelPicker({id:'agentModelPicker',name:'model',value:model,models,engine:k})}
      </div>
      <div class="ast-field" id="tuning"></div>
    </div>
    <div class="ast-field ast-web-sec">
      <label class="ast-card-label">${icon('globe')}Yerleşik web araştırması</label>
      <div class="ast-web-grid" role="radiogroup" aria-label="Yerleşik web araştırması">
        ${webOptions.map(([v,title,desc])=>`<label class="ast-web-card"><input type="radio" name="webMode" value="${v}" ${webVal===v?'checked':''}><div class="ast-web-head"><strong>${esc(title)}</strong>${icon('check')}</div><small>${esc(desc)}</small></label>`).join('')}
      </div>
    </div>`;

    let curEffort=same?(a.effort||''):'';
    function tuning(){
      const val=form.elements.model.value;
      const m=models.find(x=>x.id===val);
      let efforts=m?.efforts||[];
      if(!m&&!val)efforts=[...new Set(models.flatMap(x=>x.efforts||[]))];
      const tier=m?.tiers||[];
      if(curEffort&&!efforts.includes(curEffort))curEffort='';
      const levels=[{id:'',label:'Oto',bars:3},...efforts.map((e,idx)=>({id:e,label:effortLabel(e).replace(/\s*\(.*\)/,''),bars:Math.min(5,Math.max(1,Math.round(((idx+1)/Math.max(1,efforts.length))*5)))}))];
      const barsHtml=efforts.length?`<div class="ast-effort-head"><label>Düşünme düzeyi</label><small>${curEffort?effortLabel(curEffort):'Görev zorluğuna göre dinamik'}</small></div>
        <input type="hidden" name="effort" value="${esc(curEffort)}">
        <div class="ast-effort-strip" style="--cols:${levels.length}">
          ${levels.map(lv=>`<button type="button" class="ast-effort-btn${curEffort===lv.id?' is-active':''}" data-ast-effort="${esc(lv.id)}">
            <span class="ast-bars">${[1,2,3,4,5].map(b=>`<i class="${b<=lv.bars?'on':''}" style="height:${b*2+3}px"></i>`).join('')}</span>
            <b>${esc(lv.label)}</b>
          </button>`).join('')}
        </div>`:'';
      const tierHtml=tier.length?`<div class="ast-tier-row"><label>Hız modu</label><select name="fast" class="ast-select">${option('','Standart')+tier.map(t=>{const v=typeof t==='string'?t:t.id;return option(v,v==='priority'||v==='fast'?'Fast · öncelikli':v,same?a.fast:'')}).join('')}</select></div>`:'';
      $('#tuning').innerHTML=barsHtml+tierHtml;
      for(const eb of $('#tuning').querySelectorAll('[data-ast-effort]')){
        eb.onclick=()=>{curEffort=eb.dataset.astEffort;tuning()};
      }
      syncMeta();
    }
    bindModelPicker($('#agentModelPicker'),models,tuning);
    tuning();
    for(const w of form.querySelectorAll('input[name="webMode"]'))w.onchange=renderPermPills;
    renderPermPills();
    renderCaps();
  }

  // ---- OLAY BAĞLANTILARI ----
  for(const t of form.querySelectorAll('[data-ast-tab]'))t.onclick=()=>showTab(t.dataset.astTab);
  for(const j of form.querySelectorAll('[data-ast-jump]'))j.onclick=()=>showTab(j.dataset.astJump);
  $('#astJumpAppearance').onclick=()=>showTab('appearance');
  $('#astPrevTab').onclick=()=>{const i=TAB_ORDER.indexOf(activeTab);if(i>0)showTab(TAB_ORDER[i-1])};
  $('#astNextTab').onclick=()=>{const i=TAB_ORDER.indexOf(activeTab);if(i<TAB_ORDER.length-1)showTab(TAB_ORDER[i+1])};

  // Sahne dönüş & animasyon modları & gerçek tam rastgeleleştirme
  $('#astRotL').onclick=()=>livePreview.rotateBy(-0.55);
  $('#astRotR').onclick=()=>livePreview.rotateBy(0.55);
  $('#astRotReset').onclick=()=>livePreview.resetAngle();
  const doRandomize=()=>{
    appState=randomizeAppearance(appState,{keepGender:true});
    renderAppearanceControls();
  };
  $('#astStageRandom').onclick=doRandomize;
  $('#astRandomAll').onclick=doRandomize;
  for(const pb of form.querySelectorAll('[data-ast-pose]'))pb.onclick=()=>{
    for(const x of form.querySelectorAll('[data-ast-pose]'))x.classList.toggle('is-active',x===pb);
    livePreview.setMode(pb.dataset.astPose);
  };

  // Kapsam segmented toggle
  for(const sb of form.querySelectorAll('[data-ast-scope]'))sb.onclick=()=>{
    form.elements.scope.value=sb.dataset.astScope;
    for(const x of form.querySelectorAll('[data-ast-scope]'))x.classList.toggle('is-active',x===sb);
  };

  // Görünüm kontrolleri delegasyonu
  form.addEventListener('click',e=>{
    const colorBtn=e.target.closest('[data-ast-color]');
    if(colorBtn){appState={...appState,color:colorBtn.dataset.astColor};renderAppearanceControls();return}
    const gBtn=e.target.closest('[data-ast-gender]');
    if(gBtn){appState={...appState,gender:gBtn.dataset.astGender};renderAppearanceControls();return}
    const optBtn=e.target.closest('[data-opt-key]');
    if(optBtn){
      const key=optBtn.dataset.optKey,val=Number(optBtn.dataset.optVal);
      appState={...appState,details:{...appState.details,[key]:val}};
      renderAppearanceControls();
    }
  });

  // Rol seçimi & talimatlar
  const applyRole=(roleId,fillDef=false)=>{
    form.elements.role.value=roleId;
    for(const c of form.querySelectorAll('[data-role-card]')){
      const on=c.dataset.roleCard===roleId;
      c.classList.toggle('is-active',on);
      c.setAttribute('aria-pressed',String(on));
    }
    const r=availableRoles.find(x=>x.id===roleId);
    const kindLabel={lead:'Lider · Planlar ve onaylar',qa:'Doğrulayıcı · Kalite kapısı',work:'Uygulayıcı · İş üretir'}[r?.kind]||'Uzman';
    if($('#roleHint'))$('#roleHint').innerHTML=`${icon('shield')}<span>${esc(kindLabel)}</span>`;
    if(fillDef&&r?.instructions){form.elements.roleDefinition.value=r.instructions;updateWordCount()}
    if(fillDef&&!nameManuallyEdited){form.elements.name.value=suggestName(roleId,existingNames,0)}
    syncMeta();
  };
  for(const c of form.querySelectorAll('[data-role-card]'))c.onclick=()=>applyRole(c.dataset.roleCard,true);

  $('#suggestNameBtn').onclick=()=>{
    form.elements.name.value=suggestName(form.elements.role.value,[...existingNames,form.elements.name.value],suggestSeed++);
    nameManuallyEdited=true;
    syncMeta();
  };
  $('#resetRoleDefBtn').onclick=()=>{
    const r=availableRoles.find(x=>x.id===form.elements.role.value);
    if(r?.instructions){form.elements.roleDefinition.value=r.instructions;updateWordCount()}
  };
  $('#expandPromptBtn').onclick=()=>{
    promptExpanded=!promptExpanded;
    $('#astRoleDef').rows=promptExpanded?12:5;
    $('#expandPromptBtn').innerHTML=icon(promptExpanded?'minimize-2':'maximize-2');
  };
  for(const ch of form.querySelectorAll('[data-prompt-chip]'))ch.onclick=()=>{
    const chip=PROMPT_CHIPS[Number(ch.dataset.promptChip)];
    if(chip){form.elements.roleDefinition.value+=chip.text;updateWordCount()}
  };

  form.elements.name.oninput=()=>{nameManuallyEdited=true;syncMeta()};
  form.elements.roleDefinition.oninput=updateWordCount;
  form.elements.floor.onchange=syncMeta;
  form.elements.enabled.onchange=renderPermPills;
  for(const r of form.querySelectorAll('input[name="engine"]'))r.onchange=drawEngine;

  // Yetenekler, Eklentiler ve MCP canlı yeniden tarama düğmesi
  let rescanningCaps=false;
  const capRescanBtn=$('#capRescanBtn');
  if(capRescanBtn){
    capRescanBtn.onclick=async()=>{
      if(rescanningCaps)return;
      rescanningCaps=true;
      const curEng=form.elements.engine?.value||a.engine;
      const labelEl=capRescanBtn.querySelector('span');
      capRescanBtn.disabled=true;
      capRescanBtn.classList.add('is-spinning');
      if(labelEl)labelEl.textContent='Taranıyor…';
      try{
        const fresh=await api('rescanCapabilities',{engine:curEng});
        if(fresh?.engines)s.engines={...s.engines,...fresh.engines};
        renderCaps();
        const st=getCapStats();
        if(labelEl)labelEl.textContent='Tarandı ✓';
        capRescanBtn.classList.add('is-done');
        const pill=$('#capCount');
        if(pill){pill.classList.remove('is-flash');void pill.offsetWidth;pill.classList.add('is-flash')}
        if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('katman-toast',{detail:`Yeniden tarandı: ${st.skill} yetenek, ${st.plugin} eklenti, ${st.mcp} MCP`}));
        setTimeout(()=>{
          if(capRescanBtn.isConnected){
            capRescanBtn.classList.remove('is-done');
            if(labelEl)labelEl.textContent='Yeniden tara';
          }
        },1800);
      }catch(err){
        if(labelEl)labelEl.textContent='Hata oluştu';
        setTimeout(()=>{if(capRescanBtn.isConnected&&labelEl)labelEl.textContent='Yeniden tara'},1800);
      }finally{
        rescanningCaps=false;
        if(capRescanBtn.isConnected){
          capRescanBtn.disabled=false;
          capRescanBtn.classList.remove('is-spinning');
        }
      }
    };
  }

  form.querySelectorAll('[data-perm-mode]').forEach(b=>b.onclick=()=>{
    curPermMode=b.dataset.permMode;
    form.querySelectorAll('[data-perm-mode]').forEach(x=>{const on=x.dataset.permMode===curPermMode;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',String(on))});
    const entry=PERM_MODES.find(m=>m.key===curPermMode);
    if($('#permModeDesc')&&entry)$('#permModeDesc').textContent=entry.desc;
    renderPermPills();
  });
  form.querySelectorAll('[data-copy-step]').forEach(b=>b.onclick=()=>{
    if(isLeadInTeam)return;
    curCopies=Math.max(1,Math.min(4,curCopies+Number(b.dataset.copyStep)));
    if($('#parallelCopyVal'))$('#parallelCopyVal').textContent='×'+curCopies;
  });

  const syncTeammateCards=()=>{
    form.querySelectorAll('[data-teammate-card]').forEach(card=>{
      const cb=card.querySelector('input[name="recipient"]');
      const on=Boolean(cb?.checked);
      card.classList.toggle('is-permitted',on);card.classList.toggle('is-blocked',!on);
      const tag=card.querySelector('.studio-permit-tag');if(tag)tag.textContent=on?'izinli':'kapalı';
    });
    syncMeta();
  };
  for(const r of form.querySelectorAll('input[name="handoffMode"]'))r.onchange=()=>{
    if(form.elements.handoffMode?.value==='team')form.querySelectorAll('input[name="recipient"]').forEach(c=>{c.checked=true});
    syncTeammateCards();
  };
  for(const c of form.querySelectorAll('input[name="recipient"]'))c.onchange=()=>{
    const selRadio=form.querySelector('input[name="handoffMode"][value="selected"]');
    if(!c.checked&&selRadio)selRadio.checked=true;
    syncTeammateCards();
  };

  form.addEventListener('invalid',e=>{
    const pane=e.target.closest('[data-ast-pane]');
    if(pane?.hidden)showTab(pane.dataset.astPane);
  },true);

  applyRole(a.role,false);
  updateWordCount();
  renderAppearanceControls();
  drawEngine();
  syncTeammateCards();
  showTab('profile');
}

export function escalateForm(s,{teamId,session='',taskId,approval='',autoApprove=false},onDone){
  const team=s.teams.find(t=>t.id===teamId);
  const task=s.tasks.find(t=>t.id===taskId&&t.target===teamId);
  if(!team||!task)return;
  const agentId=task.soloAgent||task.mention;
  const agent=s.agents.find(a=>a.id===agentId);
  const disp=agent?memberDisplay(s,agent,team):{roleTop:'Üye',nameBottom:agentId||'Ajan'};
  const report=s.reports.findLast(r=>r.task===task.id);
  const lead=s.agents.find(a=>a.id===team.lead);
  const leadDisp=lead?memberDisplay(s,lead,team):{roleTop:'Takım Lideri',nameBottom:'Lider'};
  const files=task.edited||[];
  const body=`<div class="fields escalate-modal-body">
    <div class="escalate-summary-card">
      <div class="escalate-route">
        <span class="escalate-actor">${agent?avatar(agent):''}<span class="member-stack"><small class="member-role-top">${esc(disp.roleTop)}</small><b>${esc(disp.nameBottom)}</b></span></span>
        <span class="escalate-arrow">${icon('arrow-right')}</span>
        <span class="escalate-actor">${lead?avatar(lead):icon('users')}<span class="member-stack"><small class="member-role-top">${esc(leadDisp.roleTop)}</small><b>${esc(leadDisp.nameBottom)} · ${esc(team.name)}</b></span></span>
      </div>
      <div class="escalate-meta-row">
        ${verifyBadge(task)||'<span class="badge">Test bilgisi yok</span>'}
        <span class="badge">${files.length} değişen dosya</span>
      </div>
      ${files.length?`<div class="escalate-files">${files.slice(0,8).map(f=>`<code>${esc(f)}</code>`).join('')}</div>`:''}
      ${report?.text?`<details class="escalate-preview"><summary>Aktarılacak rapor özeti</summary><div class="bodytext">${esc(report.text.slice(0,1200))}</div></details>`:''}
    </div>
    ${label('Takım liderine not <small>İsteğe bağlı</small>',area('note','','rows="3" maxlength="4000" autofocus placeholder="Örn. Yapılan işi incele, QA kontrolünden geçir veya eksikleri tamamlat…"'))}
    ${chk('plan','Plan onayıyla başlat (lider önce değerlendirme ve iş dağıtım planını onayına sunar)',false)}
    ${chk('preferSameAgent','Değerlendirme sonrası düzeltme/devam gerekiyorsa öncelikle aynı ajana ('+esc(disp.nameBottom)+') geri verilmesini öner',false)}
    <small>Ajanın bu oturumdaki tüm işlemleri, dosya değişiklikleri, test sonuçları ve raporları takım liderine eksiksiz aktarılır.</small>
  </div>`;
  modal('Görevi takıma yönlendir',body,btn('close','Vazgeç','','subtle')+`<button type="submit" class="primary">${icon('forward')}Lidere ve ekibe aktar</button>`,async f=>{
    await api('escalateToTeam',{teamId,session,taskId,note:String(f.get('note')||''),plan:f.has('plan'),preferSameAgent:f.has('preferSameAgent'),approval,autoApprove});
    onDone?.();
  },{glyph:'forward'});
}

export function forms(action,s,id,floor,extra={}){
  if(action==='agent')return agentForm(s,id,floor);
  if(action==='floor')return modal('Kat ekle',label('Kat adı',input('name','','required autofocus maxlength="40"')),saveButton('Kat ekle'),async f=>{await api('floor',{name:f.get('name')});extra.after?.()});
  if(action==='role'){
    const r=s.roles.find(x=>x.id===id)||{};
    const templates=s.profileTemplates?.roles||[];
    const initKind=r.kind||'work';
    const initTpl=r.template||'';
    const usedCount=r.id?s.agents.filter(a=>a.role===r.id).length:0;
    const KIND_CARDS=[
      {id:'work',ico:'zap',title:'Uygulayıcı',tag:'Worker',desc:'İş üretir, kod veya içerik geliştirir ve tamamlanan çıktıyı devreder.'},
      {id:'lead',ico:'crown',title:'Lider',tag:'Lead',desc:'Takım lideri seçildiğinde işi planlar, görev dağıtır ve teslimi onaylar.'},
      {id:'qa',ico:'shield-check',title:'Kalite Kapısı',tag:'QA',desc:'Üretilen işi doğrular, testleri denetler veya düzeltme notuyla geri gönderir.'}
    ];
    const ROLE_CHIPS=[
      {label:'+ Görev sınırları',text:'\n\n## Çalışma Sınırları\n- Yalnızca verilen kapsam dahilinde değişiklik yap; ilgisiz dosyaları ve çalışan davranışları bozma.\n- Varsayım yapmadan önce mevcut kodu ve proje belgelerini oku.'},
      {label:'+ Doğrulama ve test',text:'\n\n## Doğrulama Disiplini\n- Her değişiklikten sonra ilgili birim/entegrasyon testlerini çalıştır ve sonucu kanıtla doğrula.\n- Test geçmeden "tamamlandı" raporu verme.'},
      {label:'+ Temiz ve modüler kod',text:'\n\n## Kod Kalitesi\n- Gereksiz soyutlama ve şişkinlikten kaçın; okunabilir, modüler ve bakımı kolay çözümler üret.\n- Hata durumlarını sessizce yutma, açık ve anlaşılır mesajlar döndür.'},
      {label:'+ Risk ve belirsizlik',text:'\n\n## Risk ve Şeffaflık\n- Eksik bilgi, çakışma veya mimari risk gördüğünde açıkça belirt ve somut alternatif sun.'},
      {label:'+ Kısa ve kanıtlı rapor',text:'\n\n## Teslim Raporu\n- Değiştirilen dosyaları, yapılan temel kararları ve doğrulama çıktısını madde madde, gereksiz dolgu olmadan özetle.'},
      {label:'+ Ekip devir notu',text:'\n\n## Ekip Devir Protokolü\n- İşi sonraki üyeye devrederken hangi dosyaların değiştiğini, açık kalan noktaları ve test komutunu netçe yaz.'}
    ];
    const tplCardsHtml=`<button type="button" class="rst-tpl-card${!initTpl?' is-active':''}" data-rst-tpl="">
        <span class="rst-tpl-ico">${icon('sparkles')}</span>
        <span class="rst-tpl-copy"><strong>Özel rol</strong><small>Sıfırdan özgün rol tasarla</small></span>
      </button>`+templates.map(v=>{
        const ico=ROLE_ICON_MAP[v.id]||(v.kind==='lead'?'crown':v.kind==='qa'?'shield-check':'briefcase-business');
        const active=initTpl===v.id;
        return `<button type="button" class="rst-tpl-card${active?' is-active':''}" data-rst-tpl="${esc(v.id)}">
          <span class="rst-tpl-ico">${icon(ico)}</span>
          <span class="rst-tpl-copy"><strong>${esc(v.name)}</strong><small>${esc(v.functionName||roleLabel(v))}</small></span>
        </button>`;
      }).join('');
    const kindCardsHtml=KIND_CARDS.map(k=>`<label class="rst-kind-card${initKind===k.id?' is-active':''}" data-rst-kind="${k.id}">
        <input type="radio" name="kind" value="${k.id}" ${initKind===k.id?'checked':''}>
        <span class="rst-kind-top"><span class="rst-kind-ico">${icon(k.ico)}</span><strong>${esc(k.title)}</strong><em>${esc(k.tag)}</em></span>
        <small>${esc(k.desc)}</small>
      </label>`).join('');

    const body=`<div class="rst-studio" id="roleStudio">
      <input type="hidden" name="template" id="rstTplInput" value="${esc(initTpl)}">
      <aside class="rst-sidebar">
        <div class="rst-preview-card" id="rstPreviewCard" data-kind="${esc(initKind)}">
          <div class="rst-prev-top">
            <span class="rst-prev-emblem" id="rstPrevIcon">${icon(initKind==='lead'?'crown':initKind==='qa'?'shield-check':'zap')}</span>
            <div class="rst-prev-copy">
              <strong id="rstPrevName">${esc(r.name||'Yeni Rol')}</strong>
              <small id="rstPrevFn">${esc(r.functionName||'İşlev alanı belirtilmedi')}</small>
            </div>
          </div>
          <div class="rst-prev-badges">
            <span class="rst-kind-badge" id="rstPrevKind">${initKind==='lead'?'Lider · Lead':initKind==='qa'?'Kalite Kapısı · QA':'Uygulayıcı · Worker'}</span>
            <span class="rst-meta-badge mono" id="rstPrevUsed">${usedCount} ajan kullanıyor</span>
          </div>
          <div class="rst-depth-box">
            <div class="rst-depth-head"><span>Talimat derinliği</span><strong id="rstDepthState" class="mono">0 kelime</strong></div>
            <div class="rst-depth-track"><i id="rstDepthBar" style="width:0%"></i></div>
            <small id="rstDepthHint">İdeal hedef: 250–400 kelime arası net görev tanımı</small>
          </div>
        </div>

        <div class="rst-tpl-section">
          <div class="rst-sec-label"><span>${icon('layers')}Hazır şablonlar</span><small>${templates.length} şablon</small></div>
          <div class="rst-tpl-list">${tplCardsHtml}</div>
        </div>
      </aside>

      <div class="rst-main">
        <div class="rst-panel-card">
          <div class="rst-sec-label"><span>${icon('id-card')}Rol kimliği</span><small>Takımlarda ve ajan kartlarında görünür</small></div>
          <div class="rst-two-grid">
            <label class="field"><span>Rol adı</span>${input('name',r.name,'required maxlength="60" autofocus placeholder="Örn. Güvenlik Uzmanı"')}</label>
            <label class="field"><span>İşlev adı</span>${input('functionName',r.functionName,'maxlength="80" placeholder="Örn. Güvenlik ve Erişilebilirlik Denetimi"')}</label>
          </div>
        </div>

        <div class="rst-panel-card">
          <div class="rst-sec-label"><span>${icon('git-branch')}İşlev davranışı</span><small>Ekip içi planlama, üretim ve kalite akışını belirler</small></div>
          <div class="rst-kind-grid" role="radiogroup" aria-label="İşlev davranışı">${kindCardsHtml}</div>
        </div>

        <div class="rst-panel-card rst-prompt-card">
          <div class="rst-prompt-head">
            <div>
              <span class="rst-sec-title">${icon('scroll-text')}Rol tanımı / görev talimatı</span>
              <small>Ajanın karar alma biçimi, sınırları ve teslim standardı</small>
            </div>
            <div class="rst-prompt-tools">
              <span class="role-word-count" id="roleModalWordCount">${wordCount(r.instructions||'')} kelime</span>
              <button type="button" id="rstExpandBtn" class="ast-mini-btn" title="Editörü büyüt / küçült">${icon('maximize-2')}</button>
              <button type="button" id="rstResetBtn" class="ast-mini-btn" title="Seçili şablon metnini geri yükle">${icon('rotate-ccw')}</button>
            </div>
          </div>
          <div class="rst-chip-row" aria-label="Hızlı talimat blokları">
            ${ROLE_CHIPS.map((c,i)=>`<button type="button" class="rst-chip" data-rst-chip="${i}">${esc(c.label)}</button>`).join('')}
          </div>
          ${area('instructions',r.instructions,'id="rstInstructions" required rows="10" maxlength="16000" placeholder="Bu rolün sorumluluklarını, çalışma ilkelerini, kullanacağı araç önceliklerini ve teslim biçimini yaz…"')}
        </div>
      </div>
    </div>`;

    modal(r.id?'Rolü düzenle':'Rol oluştur',body,btn('close','Vazgeç','','mini')+saveButton(r.id?'Değişiklikleri kaydet':'Rolü oluştur'),f=>api('role',{id:r.id,...Object.fromEntries(f)}),{glyph:'badge-check',kind:'role-studio'});

    const form=$('#form'),fields=form.elements;
    let expanded=false;
    const syncPreview=()=>{
      const words=wordCount(fields.instructions.value);
      const kind=fields.kind.value||'work';
      const nameVal=fields.name.value.trim()||'Yeni Rol';
      const fnVal=fields.functionName.value.trim()||'İşlev alanı belirtilmedi';
      if($('#roleModalWordCount'))$('#roleModalWordCount').textContent=words+' kelime';
      if($('#rstPrevName'))$('#rstPrevName').textContent=nameVal;
      if($('#rstPrevFn'))$('#rstPrevFn').textContent=fnVal;
      if($('#rstPrevKind'))$('#rstPrevKind').textContent=kind==='lead'?'Lider · Lead':kind==='qa'?'Kalite Kapısı · QA':'Uygulayıcı · Worker';
      if($('#rstPrevIcon'))$('#rstPrevIcon').innerHTML=icon(kind==='lead'?'crown':kind==='qa'?'shield-check':'zap');
      if($('#rstPreviewCard'))$('#rstPreviewCard').dataset.kind=kind;
      const pct=Math.min(100,Math.round((words/400)*100));
      const bar=$('#rstDepthBar'),st=$('#rstDepthState'),hint=$('#rstDepthHint');
      if(bar){
        bar.style.width=pct+'%';
        bar.dataset.level=words===0?'empty':words<120?'low':words<=460?'good':'high';
      }
      if(st)st.textContent=words+' kelime';
      if(hint){
        hint.textContent=words===0?'Başlamak için soldan bir şablon seç veya talimat yaz'
          :words<120?'Kısa tanım · Hızlı bloklarla detay ekleyebilirsin'
          :words<=460?'İdeal derinlik · Ajan net sınırlarla yüksek verimle çalışır'
          :'Uzun talimat · Gereksiz tekrarları sadeleştirebilirsin';
      }
      form.querySelectorAll('.rst-kind-card').forEach(c=>c.classList.toggle('is-active',c.dataset.rstKind===kind));
    };

    fields.instructions.oninput=syncPreview;
    fields.name.oninput=syncPreview;
    fields.functionName.oninput=syncPreview;
    form.querySelectorAll('input[name="kind"]').forEach(rad=>rad.onchange=syncPreview);

    form.querySelectorAll('[data-rst-tpl]').forEach(tb=>tb.onclick=()=>{
      const tplId=tb.dataset.rstTpl||'';
      fields.template.value=tplId;
      form.querySelectorAll('[data-rst-tpl]').forEach(x=>x.classList.toggle('is-active',x===tb));
      if(!tplId){
        if(!r.id){fields.name.value='';fields.functionName.value='';fields.instructions.value=''}
        syncPreview();
        fields.name.focus();
        return;
      }
      const tpl=templates.find(v=>v.id===tplId);
      if(tpl){
        fields.name.value=tpl.name||'';
        fields.functionName.value=tpl.functionName||'';
        const rad=form.querySelector(`input[name="kind"][value="${tpl.kind||'work'}"]`);
        if(rad)rad.checked=true;
        fields.instructions.value=tpl.instructions||'';
        syncPreview();
      }
    });

    form.querySelectorAll('[data-rst-chip]').forEach(ch=>ch.onclick=()=>{
      const item=ROLE_CHIPS[Number(ch.dataset.rstChip)];
      if(!item)return;
      const cur=fields.instructions.value.trimEnd();
      fields.instructions.value=(cur?cur+item.text:item.text.trimStart());
      syncPreview();
      fields.instructions.focus();
      fields.instructions.scrollTop=fields.instructions.scrollHeight;
    });

    const expBtn=$('#rstExpandBtn');
    if(expBtn)expBtn.onclick=()=>{
      expanded=!expanded;
      if($('#rstInstructions'))$('#rstInstructions').rows=expanded?16:10;
      expBtn.innerHTML=icon(expanded?'minimize-2':'maximize-2');
    };
    const rstBtn=$('#rstResetBtn');
    if(rstBtn)rstBtn.onclick=()=>{
      const tpl=templates.find(v=>v.id===fields.template.value);
      if(tpl){fields.instructions.value=tpl.instructions||'';syncPreview()}
      else if(r.instructions){fields.instructions.value=r.instructions;syncPreview()}
    };
    syncPreview();
    return;
  }
  if(action==='team'){
    const t=s.teams.find(x=>x.id===id)||{members:[],lead:''};
    modal(t.id?'Takımı düzenle':'Mevcut ajanlarla takım kur',`<div class="fields">${label('Takım adı',input('name',t.name,'required autofocus placeholder="Takımın adı"'))}${label('Takım açıklaması',area('description',t.description,'rows="2" maxlength="4000" placeholder="Ekibin çalışma amacı"'))}
      <div class="two-fields">${label('Kapsam',select('scope',option('project','Bu proje',t.scope||'project')+option('global','Global · Tüm projeler',t.scope)))}${label('Ofis katı',select('teamFloor',s.floors.map((name,i)=>option(i+1,name,t.floor||s.agents.find(a=>a.id===t.lead)?.floor||floor||1)).join('')))}</div>
      <div class="two-fields">${label('Takım projesi',select('teamProject',option('','Aktif proje',t.workspace)+(s.projects||[]).map(p=>option(p.id,p.name,t.workspace)).join('')))}${label('Takım lideri',select('lead',s.agents.map(a=>option(a.id,memberDisplay(s,a).independentLabel,t.lead)).join('')))}</div>
      <details class="caps"><summary>Yönlendirme ve bütçe</summary><div class="fields"><div class="two-fields">${label('En fazla görev adımı',input('steps',t.limits?.steps??12,'type="number" min="1" max="30"'))}${label('En fazla model turu',input('turns',t.limits?.turns??'','type="number" min="1" max="300" placeholder="Sınırsız"'))}</div><div class="two-fields">${label('QA düzeltme denemesi',input('reviews',t.limits?.reviews??2,'type="number" min="0" max="10"'))}${label('Bildirilen maliyet sınırı ($)',input('cost',t.limits?.cost??'','type="number" min="0.01" max="1000" step="0.01" placeholder="Sınırsız"'))}</div><div class="two-fields">${label('En fazla eş zamanlı iş',input('maxParallel',t.limits?.maxParallel??3,'type="number" min="1" max="8"'))}${label('İş başına süre sınırı (dk)',input('jobMinutes',t.limits?.jobMinutes??'','type="number" min="1" max="240" placeholder="Sınırsız"'))}</div><div class="two-fields">${label('Yanıtsız soru lidere (dk, 0 = kapalı)',input('questionMinutes',t.limits?.questionMinutes??10,'type="number" min="0" max="240"'))}</div>${chk('parallel','Bağımsız işleri paralel çalıştır',t.limits?.parallel!==false)}${chk('hybridCollab','Ekip içi canlı danışma ve oda notları (Hibrit mod)',t.limits?.hybridCollab===true)}<small>Maliyet sınırı sağlayıcı yanıtındaki tutar geldikten sonra uygulanır.</small></div></details>
      <div class="field">Takım üyeleri <small>Her mevcut ajan kendi tanımlı rolüyle katılır</small></div>
      <div class="tis-existing-grid">${s.agents.map(a=>{const otherTeams=teamsOf(s,a.id).filter(x=>x.id!==t.id);const md=memberDisplay(s,a);return `<label class="tis-existing-pick"><input type="checkbox" name="member" value="${esc(a.id)}" ${t.members.includes(a.id)?'checked':''}>${avatar(a)}<span class="tis-existing-copy"><strong>${esc(a.name)}</strong><span class="tis-existing-badges"><span class="tis-role-chip">${esc(md.roleTitle)}</span><span class="tis-eng-chip">${esc(registry[a.engine]?.name||a.engine)}</span></span><small>${esc(otherTeams.length?otherTeams.map(x=>x.name).join(', '):'Bağımsız ajan')}</small></span><span class="tis-lead-chip leader-mark" hidden>${icon('crown')}Lider</span></label>`}).join('')}</div></div>`,(t.id?btn('confirmDeleteTeam','Takımı sil','trash-2','danger delete-profile','data-id="'+esc(t.id)+'"'):'')+saveButton(),f=>{
        const lead=f.get('lead'),members=[...new Set([...f.getAll('member'),lead])];
        const leadAgent=s.agents.find(a=>a.id===lead);
        const roleOverrides=leadAgent&&leadAgent.role!=='lead'?{[lead]:'lead'}:{};
        return api('team',{id:t.id,name:f.get('name'),description:f.get('description'),floor:Number(f.get('teamFloor')),workspace:f.get('teamProject'),scope:f.get('scope'),limits:{...(t.limits||{}),steps:f.get('steps'),turns:f.get('turns'),reviews:f.get('reviews'),cost:f.get('cost'),maxParallel:f.get('maxParallel'),jobMinutes:f.get('jobMinutes'),questionMinutes:f.get('questionMinutes'),parallel:f.has('parallel'),hybridCollab:f.has('hybridCollab')},lead,members,roleOverrides});
      },{kind:'team-studio',glyph:'users-round'});
    const form=$('#form'),members=[...form.querySelectorAll('input[name="member"]')];
    const sync=()=>{for(const check of members){const lead=check.value===form.elements.lead.value;if(lead)check.checked=true;check.disabled=lead;const card=check.closest('.tis-existing-pick');card?.classList.toggle('is-checked',check.checked);card?.classList.toggle('is-lead',lead);const markEl=card?.querySelector('.leader-mark');if(markEl)markEl.hidden=!lead}};
    form.elements.lead.onchange=sync;for(const check of members)check.onchange=sync;sync();return;
  }
  if(action==='task'){
    const stageColor={Yapılacak:'#9cb09e',Yapılıyor:'#ecac7e',Kontrol:'#b9a4de',Bitti:'#a8d98b',Beklemede:'#e69482'};
    const customLaneList=Array.isArray(s.customLanes)?s.customLanes:[];
    for(const cl of customLaneList)if(cl?.name)stageColor[cl.name]=cl.color||'#7dd3fc';
    const allStageNames=[...statuses,...customLaneList.map(l=>l?.name).filter(Boolean)];
    const initStatus=extra.status&&allStageNames.includes(extra.status)?extra.status:'Yapılacak';
    const t=s.tasks.find(x=>x.id===id)||{target:extra.target||'',normalChatId:'',session:'',status:initStatus,title:extra.title,description:extra.description,files:extra.files},ctx=contextFor(t),active=s.running.includes(t.id)||Boolean(t.normalChatId&&(s.normalChatRunning||[]).includes(t.normalChatId)&&(s.normalChats||[]).find(c=>c.id===t.normalChatId)?.messages?.some(m=>m.running&&m.kanbanTaskId===t.id));
    const history=s.feed.filter(e=>t.id&&e.task===t.id).slice(-20);
    const lastTime=history.at(-1)?.time||t.created||0;
    let savedMdRel=t.markdownPath||'';
    let savedMdExists=false;
    let liveState=s;
    let openDests=openChatDestinations(liveState);
    let selectedDest=resolveTaskDestination(liveState,t,openDests);
    let routingTab=openDests.length?'open':'new';
    let routingNewKind='normal';
    const engineIds=Object.keys(registry);
    const defaultEngine=()=>{
      const pref=liveState.normalChatDefaults?.engine;
      if(pref&&registry[pref]&&liveState.engines?.[pref]?.installed)return pref;
      return engineIds.find(k=>liveState.engines?.[k]?.installed)||pref||'claude';
    };
    let pickedNewEngine=defaultEngine();
    let pickedNewModel='';
    let pickedNewEffort='';
    let deliverMode=normalizeDeliver(localStorage.getItem(DELIVER_KEY));
    const setDeliverMode=v=>{deliverMode=normalizeDeliver(v);try{localStorage.setItem(DELIVER_KEY,deliverMode)}catch{}};
    const isPaste=()=>deliverMode==='paste';
    const deliverToggleHtml=()=>`<div class="task-deliver" role="radiogroup" aria-label="Gönderim biçimi">
        <button type="button" class="task-deliver-opt${isPaste()?'':' is-active'}" data-deliver="send" role="radio" aria-checked="${!isPaste()}" title="Görev hemen çalıştırılır, kart Yapılıyor aşamasına geçer">${icon('send')}<span>Hemen gönder</span></button>
        <button type="button" class="task-deliver-opt${isPaste()?' is-active':''}" data-deliver="paste" role="radio" aria-checked="${isPaste()}" title="Metin ve ekler sohbet kutusuna yapıştırılır, göndermeyi sen yaparsın">${icon('clipboard-paste')}<span>Sohbete yapıştır</span></button>
      </div>`;
    const bindDeliverToggle=(root,rerender)=>{for(const b of root.querySelectorAll('[data-deliver]'))b.onclick=()=>{setDeliverMode(b.dataset.deliver);rerender()}};
    const effortsOf=(eng,modelId)=>modelsForEngine(liveState,eng).find(m=>m.id===modelId)?.efforts||[];
    let pickedNewAgent=liveState.agents.find(a=>a.enabled)?.id||'';
    let pickedNewTeam=liveState.teams[0]?.id||'';
    const stagePills=allStageNames.map(st=>`<button type="button" class="stage-pill" data-stage-pick="${esc(st)}" style="--st-c:${stageColor[st]||'#a8d98b'}" aria-pressed="${(t.status||initStatus)===st}"><i class="dot"></i>${esc(st)}</button>`).join('');
    const content=`<div class="task-canvas-wrap">
      <div class="task-canvas-head">
        <div class="task-canvas-head-left">
          <div class="task-canvas-eyebrow">
            ${icon('notebook-pen')}
            <span>Görev metni</span>
          </div>
          <div class="task-mode-switch" role="tablist" aria-label="Metin görünümü">
            <button type="button" role="tab" class="task-mode-btn is-active" data-task-mode="edit" aria-selected="true">Düzenle</button>
            <button type="button" role="tab" class="task-mode-btn" data-task-mode="preview" aria-selected="false">Önizleme</button>
          </div>
        </div>
        <div class="task-routing-anchor">
          <button type="button" id="taskRoutingToggle" class="task-routing-pill" aria-expanded="false" aria-controls="taskRoutingPop">
            <span class="task-routing-dot" id="taskRoutingDot"></span>
            <span id="taskRoutingLabel">Gönderilecek yer seç · Yapılacak</span>
            ${icon('chevron-down')}
          </button>
          <div id="taskRoutingPop" class="task-routing-pop" hidden>
            <div class="section-head"><h3>${icon('send')} Gönderilecek yer</h3><p class="section-lead">Açık bir oturum seç veya yeni sohbet aç. Aşama otomatik ilerler.</p></div>
            <input type="hidden" name="target" value="${esc(t.target||'')}">
            <input type="hidden" name="normalChatId" value="${esc(t.normalChatId||'')}">
            <input type="hidden" name="session" value="${esc(t.session||'')}">
            <input type="hidden" name="status" value="${esc(t.status||initStatus)}">
            <div id="taskRecipient" class="task-recipient"></div>
            <div id="taskRoutingBody" class="task-routing-body"></div>
            <div class="task-auto-stage">
              <div class="task-auto-stage-row">
                <span>${icon('git-commit-horizontal')}Otomatik aşama</span>
                <b id="taskStageBadge"><i class="dot"></i><span>${esc(t.status||initStatus)}</span></b>
              </div>
              <small>Gönderildiğinde kart otomatik <b>Yapılacak → Yapılıyor → Bitti</b> olarak ilerler.</small>
              <details class="task-stage-override">
                <summary>Pano sütununu elle değiştir</summary>
                <div class="stage-pills" role="group" aria-label="Hızlı aşama seçimi">${stagePills}</div>
              </details>
            </div>
            <div class="task-meta-box" id="taskMetaBox">
              <div class="task-meta-row"><span>${icon('paperclip')}Ekler</span><b id="taskMetaFiles">0 dosya</b></div>
              <div class="task-meta-row"><span>${icon('list-checks')}Plan modu</span><b id="taskMetaPlan">${ctx.plan?'Açık':'Kapalı'}</b></div>
              ${lastTime?`<div class="task-meta-row"><span>${icon('clock')}Son hareket</span><b>${esc(stamp(lastTime))}</b></div>`:''}
            </div>
          </div>
        </div>
      </div>
      <div class="task-draft task-canvas">
        <textarea name="description" class="task-editor-area" rows="10" autofocus placeholder="Görev metnini buraya yaz… (Ctrl+V ile görsel veya dosya yapıştırabilirsin)">${esc(t.description||'')}</textarea>
        <div id="taskMdPreview" class="task-md-preview" hidden></div>
        <div id="taskContext" class="ctx-context"></div>
      </div>
      <div id="taskMdPathBar" class="task-md-pathbar" hidden>
        <div class="task-md-path-left">
          ${icon('file-text')}
          <code id="taskMdPathText" title=""></code>
        </div>
        <div class="task-md-path-actions">
          <button type="button" id="taskMdDeleteBtn" class="task-md-mini is-danger" title="Kaydedilen Markdown dosyasını diskten sil">${icon('trash-2')}<span>Sil</span></button>
          <button type="button" id="taskMdRevealBtn" class="task-md-mini" title="Gezgin'de göster">${icon('folder-open')}<span>Klasörde aç</span></button>
          <button type="button" id="taskMdCopyPathBtn" class="task-md-mini" title="Dosya yolunu kopyala">${icon('copy')}<span>Yolu kopyala</span></button>
        </div>
      </div>
      <div class="task-transfer-strip" role="toolbar" aria-label="Görev paylaşım ve dışa aktarma">
        <button type="button" id="taskCopyBtn" class="task-xfer-btn">${icon('copy')}<span>Kopyala</span></button>
        <button type="button" id="taskSaveMdBtn" class="task-xfer-btn">${icon('file-down')}<span>Markdown kaydet</span></button>
        <button type="button" id="taskSendAntigravityBtn" class="task-xfer-btn is-antigravity">${icon('orbit')}<span>Antigravity’ye gönder</span></button>
        <button type="button" id="taskSendWarpBtn" class="task-xfer-btn">${icon('terminal')}<span>Warp’a gönder</span></button>
        <button type="button" id="taskSendKatmanTermBtn" class="task-xfer-btn">${icon('square-terminal')}<span>Katman Terminal’e gönder</span></button>
        <button type="button" id="taskSendClaudeBtn" class="task-xfer-btn">${icon('sparkles')}<span>Claude Desktop’a gönder</span></button>
        <button type="button" id="taskSendCodexBtn" class="task-xfer-btn">${icon('cpu')}<span>Codex’e gönder</span></button>
        ${s.teams.length?`<button type="button" id="taskSendTeamBtn" class="task-xfer-btn">${icon('users')}<span>Agent takımına gönder</span></button>`:''}
        ${s.agents.some(a=>a.enabled)?`<button type="button" id="taskSendAgentBtn" class="task-xfer-btn">${icon('bot')}<span>Ajana gönder</span></button>`:''}
        <button type="button" id="taskSendCouncilBtn" class="task-xfer-btn is-chat-send" aria-controls="taskTransferDrawer">${icon('brain')}<span>Zihin Konseyi’ne gönder</span></button>
        <button type="button" id="taskSendChatBtn" class="task-xfer-btn is-chat-send">${icon('message-square')}<span>Sohbete gönder</span></button>
        <button type="button" id="taskSendProjectBtn" class="task-xfer-btn is-project-send">${icon('folder-output')}<span>Başka projeye gönder</span></button>
      </div>
      <div id="taskTransferDrawer" class="task-xfer-drawer" hidden></div>
      <template id="taskCouncilTransfer">
        <div class="task-xfer-head"><strong>${icon('brain')} Zihin Konseyi’ne gönder</strong><button type="button" class="mini" data-close-drawer aria-label="Kapat">${icon('x')}</button></div>
        ${t.id ? '' : '<p class="task-xfer-note">Konsey’e göndermek için önce kartı kaydet.</p>'}
        <div class="task-council-route" ${t.id ? '' : 'hidden'}>
<fieldset><legend>Yeni Konsey oturumunun motorları</legend>
${['claude','codex','gemini','opencode'].filter(engine => s.engines?.[engine]?.installed).map((engine, i) => `<label class="check-row"><input type="checkbox" name="councilEngine" value="${engine}" ${i < 2 ? 'checked' : ''}><span>${esc(registry[engine]?.name || engine)}</span></label>`).join('') || '<p>Konsey için desteklenen iki motor kur.</p>'}
</fieldset>
<div class="row">
<button type="button" class="mini" data-task-council="draft">Taslağa ekle</button>
<button type="button" class="mini primary" data-task-council="start">Konseyi başlat</button>
<button type="button" class="mini" data-task-council="open" ${(s.councils || []).some(c => c.sourceTaskId === t.id) ? '' : 'hidden'}>Son Konseyi aç</button>
</div>
        </div>
      </template>
    </div>
      <div class="task-history">
      ${(t.error?'<div class="taskcard-error" style="margin-bottom:10px">'+icon('triangle-alert')+'<span>'+esc(t.error)+'</span></div>':'')+(history.length?'<details class="task-history-card"><summary>'+icon('clock')+'<span>Görev geçmişi</span><span class="task-history-count">'+history.length+'</span><i class="ico hist-chevron" aria-hidden="true" style="--icon:url(\'../node_modules/lucide/icons/chevron-down.svg\')"></i></summary><div class="task-history-list">'+history.slice().reverse().map(e=>'<div class="task-history-item"><div class="task-history-top"><b>'+esc(e.title)+'</b><small>'+stamp(e.time)+'</small></div>'+(e.detail?'<div class="bodytext">'+esc(e.detail)+'</div>':'')+'</div>').join('')+'</div></details>':'')}</div>`;
    const foot=active?btn('stop','Çalışmayı durdur','square','danger','data-id="'+t.id+'"'):(t.id?'<button type="button" id="deleteCard" class="danger subtle-danger">'+icon('trash-2')+'Kartı sil</button>':'<span class="task-foot-hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> kaydet · <kbd>Ctrl</kbd>+<kbd>V</kbd> görsel/dosya</span>')+'<button type="submit" value="save">'+icon('save')+'Kaydet</button><button type="button" id="taskSubmitRunBtn" class="primary">'+icon('send')+'Gönder</button>';
    modal(t.id?'Görev kartı':'Yeni görev',content,extra.saveOnly?'<button class="primary">Panoya kaydet</button>':foot,async(f)=>api('task',{id:t.id,...Object.fromEntries(f),...ctx,markdownPath:savedMdExists?savedMdRel:'',run:false}),{kind:'task',glyph:'list-todo'});
    const form=$('#form'),target=form.elements.target,normalChatInp=form.elements.normalChatId,sessionInp=form.elements.session,statusSel=form.elements.status;
    const routingToggle=$('#taskRoutingToggle'),routingPop=$('#taskRoutingPop'),routingLabel=$('#taskRoutingLabel'),routingDot=$('#taskRoutingDot'),routingBody=$('#taskRoutingBody');
    const notify=msg=>{if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('katman-toast',{detail:msg}))};
    if(t.id){
      const st=active?'Çalışıyor':t.status,col=active?'#ecac7e':(stageColor[t.status]||'#a8d98b');
      $('.dialog-heading')?.insertAdjacentHTML('beforeend','<span class="task-head-status'+(active?' is-live':'')+'" style="--st-c:'+col+'"><i class="dot"></i>'+esc(st)+'</span>');
    }
    const statusBadgeText=st=>st==='running'?'Çalışıyor':st==='done'?'Tamamlandı':st==='error'?'Hata':st==='question'?'Soru':st==='approval'?'Onay':'Hazır';
    const destGlyphHtml=dest=>{
      if(!dest)return '<span class="channel-team">'+icon('compass')+'</span>';
      if(dest.kind==='normal')return `<span class="channel-team is-normal-cli">${mark(dest.engine||'claude')}</span>`;
      if(dest.kind==='team')return '<span class="channel-team">'+icon('users')+'</span>';
      const ag=liveState.agents.find(a=>a.id===dest.target);
      return ag?avatar(ag):'<span class="channel-team">'+icon('bot')+'</span>';
    };
    const syncHiddenFields=()=>{
      if(!selectedDest){target.value='';normalChatInp.value='';sessionInp.value='';return}
      if(selectedDest.kind==='normal'){
        target.value='';
        normalChatInp.value=selectedDest.isNew?'':(selectedDest.sessionId||'');
        sessionInp.value='';
      }else{
        target.value=selectedDest.target||'';
        normalChatInp.value='';
        sessionInp.value=selectedDest.isNew?'':(selectedDest.sessionId||'');
      }
    };
    const syncRoutingSummary=()=>{
      const info=describeDestination(selectedDest,registry);
      const st=statusSel.value||'Yapılacak';
      if(routingLabel)routingLabel.textContent=`${info.shortLabel} · ${st}`;
      if(routingDot)routingDot.style.background=stageColor[st]||'#a8d98b';
      const badge=$('#taskStageBadge');
      if(badge){
        const dot=badge.querySelector('.dot');
        const sp=badge.querySelector('span');
        if(dot)dot.style.background=stageColor[st]||'#a8d98b';
        if(sp)sp.textContent=st;
      }
    };
    const showRecipient=()=>{
      syncHiddenFields();
      const info=describeDestination(selectedDest,registry);
      $('#taskRecipient').innerHTML=destGlyphHtml(selectedDest)+'<div class="task-recipient-info"><strong>'+esc(info.label)+'</strong><small>'+esc(info.sub)+'</small></div>'+(info.kindLabel?'<span class="task-dest-pill">'+esc(info.kindLabel)+'</span>':'');
      syncRoutingSummary();
    };
    const syncStagePills=()=>{
      form.querySelectorAll('[data-stage-pick]').forEach(p=>p.setAttribute('aria-pressed',String(p.dataset.stagePick===statusSel.value)));
      syncRoutingSummary();
    };
    const buildNewDest=(kind)=>{
      if(kind==='normal'){
        const eng=registry[pickedNewEngine]?pickedNewEngine:defaultEngine();
        const models=modelsForEngine(liveState,eng);
        const mod=pickedNewModel&&models.some(m=>m.id===pickedNewModel)?pickedNewModel:(models[0]?.id||'');
        const eff=pickedNewEffort&&effortsOf(eng,mod).includes(pickedNewEffort)?pickedNewEffort:'';
        return {kind:'normal',mode:'normal',target:'__normal__',sessionId:'__new__',engine:eng,model:mod,effort:eff,title:registry[eng]?.name||eng,isNew:true,kindLabel:'Yeni Normal CLI'};
      }
      if(kind==='team'){
        const team=liveState.teams.find(x=>x.id===pickedNewTeam)||liveState.teams[0];
        if(!team)return null;
        return {kind:'team',mode:'team',target:team.id,sessionId:'__new__',title:team.name,sub:`${team.members.length} ekip üyesi`,isNew:true,kindLabel:'Yeni Ekip'};
      }
      const ag=liveState.agents.find(a=>a.enabled&&a.id===pickedNewAgent)||liveState.agents.find(a=>a.enabled);
      if(!ag)return null;
      return {kind:'agent',mode:'individual',target:ag.id,sessionId:'__new__',title:ag.name,sub:memberDisplay(liveState,ag).roleTitle,engine:ag.engine,isNew:true,kindLabel:'Yeni Ajan'};
    };
    const renderNewControlsHtml=(prefix,kind)=>{
      const enabledAgents=liveState.agents.filter(a=>a.enabled);
      const teams=liveState.teams||[];
      const modeBtns=`<div class="task-dest-modes" role="tablist" aria-label="Yeni oturum türü">
        <button type="button" class="task-dest-mode${kind==='normal'?' is-active':''}" data-${prefix}-new-kind="normal">${icon('terminal')}<span>Normal sohbet</span></button>
        <button type="button" class="task-dest-mode${kind==='agent'?' is-active':''}" data-${prefix}-new-kind="agent" ${enabledAgents.length?'':'disabled'}>${icon('bot')}<span>Bireysel ajan</span></button>
        <button type="button" class="task-dest-mode${kind==='team'?' is-active':''}" data-${prefix}-new-kind="team" ${teams.length?'':'disabled'}>${icon('users')}<span>Ekip</span></button>
      </div>`;
      if(kind==='normal'){
        const eng=registry[pickedNewEngine]?pickedNewEngine:defaultEngine();
        pickedNewEngine=eng;
        const models=modelsForEngine(liveState,eng);
        if(!pickedNewModel||!models.some(m=>m.id===pickedNewModel))pickedNewModel=models[0]?.id||'';
        const engChips=engineIds.map(k=>{
          const inst=liveState.engines?.[k]?.installed;
          return `<button type="button" class="task-eng-chip${eng===k?' is-active':''}" data-${prefix}-eng="${esc(k)}">${mark(k)}<span><b>${esc(registry[k].name)}</b><small>${inst?'Kurulu':'CLI'}</small></span></button>`;
        }).join('');
        const modelField=models.length
          ? `<label class="task-dest-field"><span>Model</span><select data-${prefix}-model>${models.map(m=>`<option value="${esc(m.id)}" ${m.id===pickedNewModel?'selected':''}>${esc(m.label||m.id)}</option>`).join('')}</select></label>`
          : '';
        const efforts=effortsOf(eng,pickedNewModel);
        if(pickedNewEffort&&!efforts.includes(pickedNewEffort))pickedNewEffort='';
        const effortField=efforts.length
          ? `<label class="task-dest-field"><span>Düşünme düzeyi</span><select data-${prefix}-effort><option value="" ${pickedNewEffort?'':'selected'}>Otomatik</option>${efforts.map(e=>`<option value="${esc(e)}" ${e===pickedNewEffort?'selected':''}>${esc(effortLabel(e))}</option>`).join('')}</select></label>`
          : '';
        return `${modeBtns}<div class="task-eng-grid">${engChips}</div>${modelField}${effortField}`;
      }
      if(kind==='team'){
        if(!teams.length)return `${modeBtns}<p class="task-xfer-note">Henüz oluşturulmuş bir ekip yok.</p>`;
        if(!teams.some(x=>x.id===pickedNewTeam))pickedNewTeam=teams[0].id;
        return `${modeBtns}<div class="task-pick-list">${teams.map(tm=>`<button type="button" class="task-pick-row${pickedNewTeam===tm.id?' is-active':''}" data-${prefix}-team="${esc(tm.id)}"><span class="channel-team">${icon('users')}</span><span class="task-pick-copy"><b>${esc(tm.name)}</b><small>${tm.members.length} ekip üyesi · yeni oturum</small></span></button>`).join('')}</div>`;
      }
      if(!enabledAgents.length)return `${modeBtns}<p class="task-xfer-note">Etkin bireysel ajan bulunamadı.</p>`;
      if(!enabledAgents.some(a=>a.id===pickedNewAgent))pickedNewAgent=enabledAgents[0].id;
      return `${modeBtns}<div class="task-pick-list">${enabledAgents.map(ag=>`<button type="button" class="task-pick-row${pickedNewAgent===ag.id?' is-active':''}" data-${prefix}-agent="${esc(ag.id)}">${avatar(ag)}<span class="task-pick-copy"><b>${esc(ag.name)}</b><small>${esc(memberDisplay(liveState,ag).roleTitle)} · ${esc(registry[ag.engine]?.name||ag.engine)}</small></span></button>`).join('')}</div>`;
    };
    const openRowHtml=(d,isSelected,compact=false)=>`<div class="task-dest-row${isSelected?' is-active':''}" data-dest-key="${esc(d.key)}">
      <button type="button" class="task-dest-row-main" data-pick-open="${esc(d.key)}">
        ${destGlyphHtml(d)}
        <span class="task-dest-row-copy">
          <span class="task-dest-row-top"><b>${esc(d.title)}</b><span class="task-dest-kind is-${d.kind}">${esc(d.kindLabel)}</span></span>
          <small>${esc(d.sub||d.kindLabel)} · <span class="task-dest-st is-${d.status}">${esc(statusBadgeText(d.status))}</span></small>
        </span>
      </button>
      <button type="button" class="task-dest-send-mini${isPaste()?' is-paste':''}" data-send-open="${esc(d.key)}" title="${isPaste()?'Bu oturumun sohbet kutusuna yapıştır':'Bu oturuma hemen gönder'}">${icon(isPaste()?'clipboard-paste':'send')}${compact?'':`<span>${isPaste()?'Yapıştır':'Gönder'}</span>`}</button>
    </div>`;
    const renderRoutingPopBody=()=>{
      if(!routingBody)return;
      const tabs=`<div class="task-dest-tabs" role="tablist">
        <button type="button" class="task-dest-tab${routingTab==='open'?' is-active':''}" data-rt-tab="open">${icon('messages-square')}<span>Açık oturumlar</span><em>${openDests.length}</em></button>
        <button type="button" class="task-dest-tab${routingTab==='new'?' is-active':''}" data-rt-tab="new">${icon('plus')}<span>Yeni</span></button>
      </div>${deliverToggleHtml()}`;
      if(routingTab==='open'){
        const listHtml=openDests.length
          ? `<div class="task-dest-list">${openDests.map(d=>openRowHtml(d,Boolean(selectedDest&&!selectedDest.isNew&&selectedDest.key===d.key),true)).join('')}</div>`
          : `<div class="task-dest-empty">${icon('inbox')}<span>Açık oturum yok.</span><button type="button" class="mini primary" data-rt-tab="new">${icon('plus')}Yeni sohbet aç</button></div>`;
        routingBody.innerHTML=tabs+listHtml;
      }else{
        routingBody.innerHTML=tabs+`<div class="task-dest-new-box">
          ${renderNewControlsHtml('rt',routingNewKind)}
          <div class="task-dest-new-acts">
            <button type="button" class="mini" id="rtSelectNewBtn">${icon('check')}Hedef seç</button>
            <button type="button" class="mini primary" id="rtSendNewBtn">${icon(isPaste()?'clipboard-paste':'send')}${isPaste()?'Yeni aç ve yapıştır':'Yeni aç ve gönder'}</button>
          </div>
        </div>`;
      }
      for(const b of routingBody.querySelectorAll('[data-rt-tab]'))b.onclick=()=>{routingTab=b.dataset.rtTab;renderRoutingPopBody()};
      for(const b of routingBody.querySelectorAll('[data-pick-open]'))b.onclick=()=>{
        const found=openDests.find(d=>d.key===b.dataset.pickOpen);
        if(found){selectedDest=found;showRecipient();renderRoutingPopBody()}
      };
      for(const b of routingBody.querySelectorAll('[data-send-open]'))b.onclick=()=>{
        const found=openDests.find(d=>d.key===b.dataset.sendOpen);
        if(found)void sendTaskToDestination(found,b);
      };
      for(const b of routingBody.querySelectorAll('[data-rt-new-kind]'))b.onclick=()=>{routingNewKind=b.dataset.rtNewKind;renderRoutingPopBody()};
      for(const b of routingBody.querySelectorAll('[data-rt-eng]'))b.onclick=()=>{pickedNewEngine=b.dataset.rtEng;pickedNewModel='';renderRoutingPopBody()};
      bindDeliverToggle(routingBody,renderRoutingPopBody);
      const modSel=routingBody.querySelector('[data-rt-model]');
      if(modSel)modSel.onchange=()=>{pickedNewModel=modSel.value;renderRoutingPopBody()};
      const effSel=routingBody.querySelector('[data-rt-effort]');
      if(effSel)effSel.onchange=()=>{pickedNewEffort=effSel.value};
      for(const b of routingBody.querySelectorAll('[data-rt-agent]'))b.onclick=()=>{pickedNewAgent=b.dataset.rtAgent;renderRoutingPopBody()};
      for(const b of routingBody.querySelectorAll('[data-rt-team]'))b.onclick=()=>{pickedNewTeam=b.dataset.rtTeam;renderRoutingPopBody()};
      const selNewBtn=routingBody.querySelector('#rtSelectNewBtn');
      if(selNewBtn)selNewBtn.onclick=()=>{
        const d=buildNewDest(routingNewKind);
        if(!d){notify('Geçerli bir hedef seç.');return}
        selectedDest=d;showRecipient();setRoutingOpen(false);
      };
      const sendNewBtn=routingBody.querySelector('#rtSendNewBtn');
      if(sendNewBtn)sendNewBtn.onclick=()=>{
        const d=buildNewDest(routingNewKind);
        if(!d){notify('Geçerli bir hedef seç.');return}
        void sendTaskToDestination(d,sendNewBtn);
      };
    };
    const refreshOpenDests=async()=>{
      try{
        const fresh=await api('state');
        if(fresh&&form.isConnected){
          liveState=fresh;
          openDests=openChatDestinations(liveState);
          if(selectedDest&&!selectedDest.isNew){
            const match=openDests.find(d=>d.key===selectedDest.key);
            if(match)selectedDest=match;
          }
        }
      }catch{}
    };
    const setRoutingOpen=open=>{
      if(!routingPop||!routingToggle)return;
      routingPop.hidden=!open;
      routingToggle.setAttribute('aria-expanded',String(open));
      if(open){
        routingTab=openDests.length?'open':'new';
        renderRoutingPopBody();
        void refreshOpenDests().then(()=>{if(form.isConnected&&!routingPop.hidden)renderRoutingPopBody()});
      }
    };
    routingToggle?.addEventListener('click',e=>{e.stopPropagation();setRoutingOpen(routingPop.hidden)});
    routingPop?.addEventListener('click',e=>e.stopPropagation());
    form.addEventListener('click',e=>{if(routingPop&&!routingPop.hidden&&!e.target.closest('.task-routing-anchor'))setRoutingOpen(false)});
    const syncMeta=()=>{
      const fCount=ctx.files.length,dCount=ctx.folders.length;
      const parts=[];if(fCount)parts.push(fCount+' dosya');if(dCount)parts.push(dCount+' klasör');
      if($('#taskMetaFiles'))$('#taskMetaFiles').textContent=parts.join(' · ')||'Ek yok';
      if($('#taskMetaPlan'))$('#taskMetaPlan').textContent=ctx.plan?'Açık':'Kapalı';
    };
    const descEl=form.elements.description,previewEl=$('#taskMdPreview');
    const growDesc=()=>{
      if(!descEl)return;
      descEl.style.height='auto';
      descEl.style.height=Math.min(460,Math.max(240,descEl.scrollHeight))+'px';
    };
    descEl?.addEventListener('input',growDesc);
    requestAnimationFrame(growDesc);

    const handleCouncilTransfer = async button => {
      const openCouncil = id => {
        closeDrawer();
        $('#modal')?.close();
        window.dispatchEvent(new CustomEvent('katman-open-council', { detail: { id } }));
      };
      if (button.dataset.taskCouncil === 'open') {
        const c = (liveState.councils || []).findLast(item => item.sourceTaskId === t.id);
        if (c) openCouncil(c.id);
        return;
      }
      const engines = Array.from(drawer.querySelectorAll('[name=councilEngine]:checked'), input => input.value);
      if (engines.length < 2) return notify('Konsey için en az iki motor seç.');
      const buttons = drawer.querySelectorAll('[data-task-council]');
      buttons.forEach(item => { item.disabled = true; });
      try {
        const result = await api('kanbanSendToCouncil', {
          id: t.id, description: descEl.value.trim(), files: ctx.files, folders: ctx.folders,
          engines, start: button.dataset.taskCouncil === 'start'
        });
        openCouncil(result.councilId);
      } catch (err) { formError(err); }
      finally { buttons.forEach(item => { item.disabled = false; }); }
    };

    async function sendTaskToDestination(dest,triggerBtn=null){
      if(!dest)return false;
      const description=descEl.value.trim();
      if(!description&&!ctx.files.length){notify('Göndermek için önce görev metni yaz veya dosya ekle.');descEl.focus();return false}
      const payload=buildSendPayload(dest,{
        id:t.id||'',
        title:description?description.split('\n')[0].trim().slice(0,120):(ctx.files[0]?.name||'Görev'),
        description,
        files:ctx.files,
        folders:ctx.folders,
        markdownPath:savedMdExists?savedMdRel:'',
        plan:!!ctx.plan,
        deliver:deliverMode
      });
      if(!payload)return false;
      if(triggerBtn)triggerBtn.disabled=true;
      try{
        const res=await api('kanbanSendToChat',payload);
        if(res?.paste){
          // Yalnız yapıştır: görev çalıştırılmaz, metin ve ekler hedef sohbetin kutusuna konur.
          setRoutingOpen(false);
          closeDrawer();
          $('#modal')?.close();
          window.dispatchEvent(new CustomEvent('katman-open-chat',{detail:{target:res.target,sessionId:res.sessionId,paste:{text:description,files:[...ctx.files],folders:[...ctx.folders]}}}));
          notify(dest.isNew?'Yeni oturum açıldı · görev sohbet kutusuna yapıştırıldı.':'Görev sohbet kutusuna yapıştırıldı · göndermek sende.');
          return true;
        }
        notify(res?.queued
          ?'Görev sıraya alındı · otomatik ilerleyecek.'
          :dest.isNew
            ?'Yeni oturum açıldı ve görev gönderildi.'
            :'Görev sohbete gönderildi · kart Yapılıyor aşamasına alındı.');
        setRoutingOpen(false);
        closeDrawer();
        $('#modal')?.close();
        window.dispatchEvent(new CustomEvent('katman-open-chat',{detail:{target:res.target,sessionId:res.sessionId}}));
        return true;
      }catch(err){
        formError(err);
        return false;
      }finally{
        if(triggerBtn&&triggerBtn.isConnected)triggerBtn.disabled=false;
      }
    }

    // Düzenle / Önizleme geçişi
    for(const mb of form.querySelectorAll('[data-task-mode]'))mb.onclick=()=>{
      const isPrev=mb.dataset.taskMode==='preview';
      for(const x of form.querySelectorAll('[data-task-mode]')){const on=x===mb;x.classList.toggle('is-active',on);x.setAttribute('aria-selected',String(on))}
      descEl.hidden=isPrev;
      previewEl.hidden=!isPrev;
      if(isPrev){
        const raw=descEl.value.trim();
        previewEl.innerHTML=raw?formatRichReport(raw):'<p class="task-md-empty">Önizlenecek görev metni henüz yazılmadı.</p>';
      }else{growDesc();descEl.focus()}
    };

    // Kayıtlı Markdown dosya yolu görünürlüğü & disk doğrulaması
    const mdBar=$('#taskMdPathBar'),mdPathTxt=$('#taskMdPathText'),saveMdBtn=$('#taskSaveMdBtn');
    const renderMdStatus=(exists,relPath,fullPath='')=>{
      savedMdExists=Boolean(exists&&relPath);
      savedMdRel=savedMdExists?relPath:'';
      if(mdBar)mdBar.hidden=!savedMdExists;
      if(mdPathTxt){
        mdPathTxt.textContent=savedMdRel;
        mdPathTxt.title=fullPath||savedMdRel;
      }
      if(saveMdBtn){
        saveMdBtn.classList.toggle('is-saved',savedMdExists);
        saveMdBtn.innerHTML=savedMdExists?`${icon('check')}<span>Markdown kaydedildi</span>`:`${icon('file-down')}<span>Markdown kaydet</span>`;
      }
    };
    if(savedMdRel){
      api('taskMarkdownStatus',{path:savedMdRel}).then(st=>{if(form.isConnected)renderMdStatus(st?.exists,st?.relPath,st?.fullPath)}).catch(()=>{});
    }
    if($('#taskMdDeleteBtn'))$('#taskMdDeleteBtn').onclick=async()=>{
      if(!savedMdRel)return;
      const delBtn=$('#taskMdDeleteBtn');
      delBtn.disabled=true;
      try{
        const res=await api('deleteTaskMarkdown',{id:t.id||'',path:savedMdRel});
        renderMdStatus(false,'');
        notify(res?.deleted?`Markdown silindi: ${res.fileName}`:'Markdown kaydı temizlendi.');
      }catch(err){formError(err)}
      finally{if(delBtn.isConnected)delBtn.disabled=false}
    };
    if($('#taskMdRevealBtn'))$('#taskMdRevealBtn').onclick=async()=>{
      if(!savedMdRel)return;
      try{await api('revealProjectFile',{path:savedMdRel})}catch(err){formError(err);renderMdStatus(false,'')}
    };
    if($('#taskMdCopyPathBtn'))$('#taskMdCopyPathBtn').onclick=async()=>{
      const p=mdPathTxt?.title||savedMdRel;if(!p)return;
      await navigator.clipboard.writeText(p);notify('Dosya yolu panoya kopyalandı.');
    };

    // Kopyala
    const copyBtn=$('#taskCopyBtn');
    if(copyBtn)copyBtn.onclick=async()=>{
      const text=descEl.value.trim();
      if(!text){notify('Kopyalanacak görev metni boş.');return}
      await navigator.clipboard.writeText(text);
      const prev=copyBtn.innerHTML;
      copyBtn.classList.add('is-saved');
      copyBtn.innerHTML=`${icon('check')}<span>Kopyalandı</span>`;
      notify('Görev metni panoya kopyalandı.');
      setTimeout(()=>{if(copyBtn.isConnected){copyBtn.classList.remove('is-saved');copyBtn.innerHTML=prev}},1500);
    };

    // Markdown kaydet (Katman Office/Kanban Markdown Dosyaları/Görev N.md — boşluk dolduran)
    if(saveMdBtn)saveMdBtn.onclick=async()=>{
      const description=descEl.value.trim();
      if(!description){notify('Kaydetmek için önce görev metnini yaz.');descEl.focus();return}
      saveMdBtn.disabled=true;
      try{
        const res=await api('saveTaskMarkdown',{id:t.id||'',title:description.split('\n')[0].slice(0,120),description,files:ctx.files,folders:ctx.folders,existingPath:savedMdExists?savedMdRel:''});
        renderMdStatus(true,res.relPath,res.path);
        notify(res.updated?`Markdown güncellendi: ${res.fileName}`:`Markdown kaydedildi: ${res.fileName}`);
      }catch(err){formError(err)}
      finally{if(saveMdBtn.isConnected)saveMdBtn.disabled=false}
    };

    // Dış ve iç aktarım çekmecesi (Antigravity, Warp, Katman Terminal, Claude Desktop, Codex, Takım, Ajan)
    const drawer=$('#taskTransferDrawer');
    let activeDrawer='';
    const closeDrawer=()=>{activeDrawer='';if(drawer){drawer.hidden=true;drawer.innerHTML=''}};
    $('#taskSendCouncilBtn').onclick = () => {
      if (activeDrawer === 'council') return closeDrawer();
      activeDrawer = 'council';
      drawer.replaceChildren($('#taskCouncilTransfer').content.cloneNode(true));
      drawer.hidden = false;
      drawer.querySelector('[data-close-drawer]').onclick = closeDrawer;
      for (const button of drawer.querySelectorAll('[data-task-council]')) button.onclick = () => void handleCouncilTransfer(button);
      drawer.querySelector(t.id ? '[name=councilEngine]' : '[data-close-drawer]')?.focus();
    };
    const imageCountInCtx=()=>ctx.files.filter(f=>/\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif)$/i.test(f.path||f.name||'')).length;
    const attachHintHtml=()=>{
      const imgs=imageCountInCtx();
      const others=ctx.files.length-imgs;
      if(!imgs&&!others)return '';
      const bits=[];
      if(imgs)bits.push(`${imgs} görsel doğrudan gerçek resim olarak yapıştırılacak (dosya yolu yazılmaz)`);
      if(others)bits.push(`${others} diğer dosya yoluyla eklenecek`);
      return `<p class="task-xfer-note" style="color:#d2f47a">${icon('image')}${esc(bits.join(' · '))}</p>`;
    };

    const mcpTargetKeyFor = (drawerKind) => drawerKind === 'antigravity' ? 'antigravity' : drawerKind === 'claude' ? 'claudeDesktop' : drawerKind === 'codex' ? 'codex' : 'claudeCode';
    let cachedMcpInfo = null;
    const fetchMcpInfo = async (force = false) => {
      if (cachedMcpInfo && !force) return cachedMcpInfo;
      try { cachedMcpInfo = await api('kanbanMcpStatus', {}); } catch { cachedMcpInfo = { bridgeRunning: false, targets: [] }; }
      return cachedMcpInfo;
    };
    const renderMcpRowHtml = (prefix, targetKey, mcpInfo) => {
      const rec = (mcpInfo?.targets || []).find(x => x.key === targetKey);
      const installed = Boolean(rec?.installed);
      const pill = installed
        ? `<span class="task-mcp-pill is-on" title="Katman Kanban MCP bağlı · yalnızca 1 hafif araç (~45 token)">${icon('check')}MCP bağlı</span>`
        : `<button type="button" class="mini task-mcp-setup-btn" data-mcp-install="${esc(targetKey)}" title="Tek araçlı (~45 token) ultra hafif Katman Kanban MCP sunucusunu ${esc(rec?.label || 'hedefe')} bağla">${icon('plug')}MCP bağla</button>`;
      return `<div class="task-xfer-mcp-row">
        <label class="checkrow"><input type="checkbox" id="${prefix}McpChk" ${installed ? 'checked' : ''}><span>Bitince MCP ile</span></label>
        <select class="task-mcp-status-sel" id="${prefix}CompleteSel" aria-label="Bitiş sütunu"><option value="Bitti">Bitti</option><option value="Kontrol">Kontrol</option></select>
        <span class="task-mcp-suffix">olarak işaretle</span>
        ${pill}
      </div>`;
    };
    const bindMcpInstallBtn = (root, onInstalled) => {
      const btnEl = root.querySelector('[data-mcp-install]');
      if (!btnEl) return;
      btnEl.onclick = async () => {
        const targetKey = btnEl.dataset.mcpInstall;
        btnEl.disabled = true;
        try {
          const res = await api('installKanbanMcp', { target: targetKey });
          cachedMcpInfo = { ...(cachedMcpInfo || {}), targets: res.targets || cachedMcpInfo?.targets || [] };
          notify(res?.message || 'Katman Kanban MCP bağlandı.');
          onInstalled?.();
        } catch (err) { formError(err); btnEl.disabled = false; }
      };
    };

    async function openAntigravityDrawer(){
      if(activeDrawer==='antigravity'){closeDrawer();return}
      activeDrawer='antigravity';drawer.hidden=false;
      drawer.innerHTML='<div class="task-xfer-head"><strong>Antigravity’ye gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>'+icon('x')+'</button></div><p class="task-xfer-note">Açık Antigravity pencereleri taranıyor…</p>';
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      let info={installed:false,running:false,targets:[],message:''};
      const [agyRes, mcpInfo] = await Promise.all([
        api('antigravityTargets',{}).catch(err=>({installed:false,running:false,targets:[],message:String(err.message||err)})),
        fetchMcpInfo()
      ]);
      info = agyRes;
      if(activeDrawer!=='antigravity'||!drawer.isConnected)return;
      const list=info.targets||[];
      const defTarget=list.find(x=>x.matchesProject)||list[0];
      const canSend=list.length>0||Boolean(info.installed);
      drawer.innerHTML=`<div class="task-xfer-head">
          <div><strong>${icon('orbit')}Antigravity’ye gönder</strong><small>${esc(info.message||'Açık sohbetteki chat alanına görselleri doğrudan resim olarak yapıştırır.')}</small></div>
          <div class="task-xfer-head-btns">
            <button type="button" class="mini" id="agyRefreshBtn">${icon('refresh-cw')}Yenile</button>
            <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
          </div>
        </div>
        ${attachHintHtml()}
        ${list.length
          ? `<div class="task-xfer-targets">${list.map(w=>`<label class="task-xfer-opt"><input type="radio" name="agyTarget" value="${esc(w.id)}" ${defTarget?.id===w.id?'checked':''}><span><b>${esc(w.title)}</b><small class="mono">${esc(w.windowLabel)}${w.matchesProject?' · Bu proje':''}${w.iconic?' · Simge durumunda':''} · Açık sohbetteki chat</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">${info.installed?'Açık Antigravity penceresi bulunamadı. Gönder dediğinde Antigravity otomatik başlatılır ya da pencereyi açıp <b>Yenile</b>ye bas.':'Antigravity kurulu görünmüyor.'}</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="agyNewChatChk"><span>Yeni sohbet başlat (Ctrl+Shift+L)</span></label>
          <label class="checkrow"><input type="checkbox" id="agySubmitChk"><span>Enter ile otomatik gönder <small class="task-xfer-sub-hint">(Yapılıyor'a alır)</small></span></label>
          <button type="button" class="primary mini" id="agyGoBtn" ${!canSend?'disabled':''}>${icon('send')}Antigravity’ye gönder</button>
        </div>
        ${renderMcpRowHtml('agy', 'antigravity', mcpInfo)}`;
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      drawer.querySelector('#agyRefreshBtn').onclick=()=>{activeDrawer='';void openAntigravityDrawer()};
      bindMcpInstallBtn(drawer, ()=>{activeDrawer='';void openAntigravityDrawer()});
      drawer.querySelector('#agyGoBtn').onclick=async()=>{
        const text=descEl.value.trim();if(!text&&!ctx.files.length){notify('Gönderilecek metin veya ek boş.');return}
        const picked=drawer.querySelector('input[name="agyTarget"]:checked')?.value||'';
        const newChat=Boolean(drawer.querySelector('#agyNewChatChk')?.checked);
        const submit=Boolean(drawer.querySelector('#agySubmitChk')?.checked);
        const mcpNotify=Boolean(drawer.querySelector('#agyMcpChk')?.checked);
        const completeStatus=drawer.querySelector('#agyCompleteSel')?.value||'Bitti';
        const goBtn=drawer.querySelector('#agyGoBtn');goBtn.disabled=true;
        try{
          const res=await api('sendToAntigravity',{taskId:t.id||'',targetId:picked,title:text.split('\n')[0].slice(0,120),text,files:ctx.files,folders:ctx.folders,markdownPath:savedMdExists?(mdPathTxt?.title||savedMdRel):'',newChat,submit,mcpNotify,completeStatus});
          if(res?.taskId)t.id=res.taskId;
          notify(res?.message||'Antigravity’ye gönderildi.');
          closeDrawer();
          if(res?.submitted)$('#modal')?.close();
        }catch(err){formError(err)}finally{if(goBtn.isConnected)goBtn.disabled=false}
      };
    }

    async function openWarpDrawer(){
      if(activeDrawer==='warp'){closeDrawer();return}
      activeDrawer='warp';drawer.hidden=false;
      drawer.innerHTML='<div class="task-xfer-head"><strong>Warp’a gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>'+icon('x')+'</button></div><p class="task-xfer-note">Açık Warp pencereleri ve sekmeleri taranıyor…</p>';
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      const [warpRes, mcpInfo] = await Promise.all([
        api('warpTargets',{}).catch(err=>({running:false,targets:[],message:String(err.message||err)})),
        fetchMcpInfo()
      ]);
      const info=warpRes;
      if(activeDrawer!=='warp'||!drawer.isConnected)return;
      const list=info.targets||[];
      const defTarget=list.find(x=>x.matchesProject&&x.active)||list.find(x=>x.matchesProject)||list.find(x=>x.active)||list[0];
      drawer.innerHTML=`<div class="task-xfer-head">
          <div><strong>${icon('terminal')}Warp’a gönder</strong><small>${esc(info.message||'')}</small></div>
          <div class="task-xfer-head-btns">
            <button type="button" class="mini" id="warpRefreshBtn">${icon('refresh-cw')}Yenile</button>
            <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
          </div>
        </div>
        ${attachHintHtml()}
        ${list.length
          ? `<div class="task-xfer-targets">${list.map(w=>`<label class="task-xfer-opt"><input type="radio" name="warpTarget" value="${esc(w.id)}" ${defTarget?.id===w.id?'checked':''}><span><b>${esc(w.windowLabel)} · Sekme ${w.tabIndex}: ${esc(w.title)}</b><small class="mono">${esc(w.cwd||'Açık pencere')}${w.matchesProject?' · Bu proje':''}${w.active?' · Aktif':''}${w.iconic?' · Simge durumunda':''}</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">Yeni Warp penceresi açılmaz — açık bir Warp penceresi açıp yukarıdaki <b>Yenile</b> butonuna bas, ardından göndermek istediğin pencere/sekmeyi seç.</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="warpSubmitChk"><span>Yapıştırdıktan sonra Enter ile başlat <small class="task-xfer-sub-hint">(Yapılıyor'a alır)</small></span></label>
          <button type="button" class="primary mini" id="warpGoBtn" ${!list.length?'disabled':''}>${icon('send')}Warp’a gönder</button>
        </div>
        ${renderMcpRowHtml('warp', 'claudeCode', mcpInfo)}`;
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      drawer.querySelector('#warpRefreshBtn').onclick=()=>{activeDrawer='';void openWarpDrawer()};
      bindMcpInstallBtn(drawer, ()=>{activeDrawer='';void openWarpDrawer()});
      drawer.querySelector('#warpGoBtn').onclick=async()=>{
        const text=descEl.value.trim();if(!text&&!ctx.files.length){notify('Gönderilecek metin veya ek boş.');return}
        const picked=drawer.querySelector('input[name="warpTarget"]:checked')?.value||'';
        if(!picked){notify('Önce açık bir Warp penceresi ve sekmesi seç.');return}
        const submit=Boolean(drawer.querySelector('#warpSubmitChk')?.checked);
        const mcpNotify=Boolean(drawer.querySelector('#warpMcpChk')?.checked);
        const completeStatus=drawer.querySelector('#warpCompleteSel')?.value||'Bitti';
        const goBtn=drawer.querySelector('#warpGoBtn');goBtn.disabled=true;
        try{
          const res=await api('sendToWarp',{taskId:t.id||'',targetId:picked,title:text.split('\n')[0].slice(0,120),text,files:ctx.files,folders:ctx.folders,markdownPath:savedMdExists?(mdPathTxt?.title||savedMdRel):'',submit,mcpNotify,completeStatus});
          if(res?.taskId)t.id=res.taskId;
          notify(res?.message||'Warp’a gönderildi.');
          closeDrawer();
          if(res?.submitted)$('#modal')?.close();
        }catch(err){formError(err)}finally{if(goBtn.isConnected)goBtn.disabled=false}
      };
    }

    async function openDesktopDrawer(appKey){
      if(activeDrawer===appKey){closeDrawer();return}
      activeDrawer=appKey;drawer.hidden=false;
      const appName=appKey==='claude'?'Claude Desktop':'Codex';
      drawer.innerHTML=`<div class="task-xfer-head"><strong>${esc(appName)}’a gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button></div><p class="task-xfer-note">Uygulama durumu kontrol ediliyor…</p>`;
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      const [deskAll, mcpInfo] = await Promise.all([
        api('desktopAppsStatus',{}).catch(()=>({})),
        fetchMcpInfo()
      ]);
      const status = deskAll[appKey] || {};
      if(activeDrawer!==appKey||!drawer.isConnected)return;
      const stateText=status.running?'Açık ve hazır':status.installed||status.protocol?'Kurulu (otomatik açılacak)':'Kurulu değil (pano fallback)';
      const hasImages=imageCountInCtx()>0;
      const mcpTargetKey=mcpTargetKeyFor(appKey);
      drawer.innerHTML=`<div class="task-xfer-head">
          <div><strong>${icon(appKey==='claude'?'sparkles':'cpu')}${esc(appName)}’a gönder</strong><small>${esc(stateText)} · Görseller doğrudan gerçek resim olarak yapıştırılır</small></div>
          <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
        </div>
        ${attachHintHtml()}
        <div class="task-xfer-targets">
          <label class="task-xfer-opt"><input type="radio" name="deskMode" value="paste" checked><span><b>Otomatik odakla ve yapıştır (Önerilen)</b><small>Görselleri doğrudan resim olarak (dosya yolu yazmadan) ve metni ${esc(appName)} penceresine yapıştırır</small></span></label>
          <label class="task-xfer-opt"><input type="radio" name="deskMode" value="deeplink" ${hasImages?'disabled':''}><span><b>Derin bağlantı (${appKey}://)</b><small>${hasImages?'Görsel ekli görevlerde doğrudan resim yapıştırma kullanılır':'Yeni sohbet bağlantısı ile açar, tam metni ayrıca panoya kopyalar'}</small></span></label>
          ${appKey==='codex'?`<label class="task-xfer-opt"><input type="radio" name="deskMode" value="katman-cli"><span><b>Katman Normal Codex CLI Sohbeti</b><small>Uygulama içinden doğrudan Codex CLI oturumu başlatıp gönderir</small></span></label>`:''}
        </div>
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="deskNewChatChk"><span>Açık pencerede yeni sohbet (Ctrl+N)</span></label>
          <label class="checkrow"><input type="checkbox" id="deskSubmitChk"><span>Enter ile otomatik gönder <small class="task-xfer-sub-hint">(Yapılıyor'a alır)</small></span></label>
          <button type="button" class="primary mini" id="deskGoBtn">${icon('send')}${esc(appName)}’a gönder</button>
        </div>
        ${renderMcpRowHtml('desk', mcpTargetKey, mcpInfo)}`;
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      bindMcpInstallBtn(drawer, ()=>{activeDrawer='';void openDesktopDrawer(appKey)});
      drawer.querySelector('#deskGoBtn').onclick=async()=>{
        const text=descEl.value.trim();if(!text&&!ctx.files.length){notify('Gönderilecek metin veya ek boş.');return}
        const mode=drawer.querySelector('input[name="deskMode"]:checked')?.value||'paste';
        const newChat=Boolean(drawer.querySelector('#deskNewChatChk')?.checked);
        const submit=Boolean(drawer.querySelector('#deskSubmitChk')?.checked);
        const mcpNotify=Boolean(drawer.querySelector('#deskMcpChk')?.checked);
        const completeStatus=drawer.querySelector('#deskCompleteSel')?.value||'Bitti';
        const goBtn=drawer.querySelector('#deskGoBtn');goBtn.disabled=true;
        try{
          if(mode==='katman-cli'){
            await sendTaskToDestination({kind:'normal',mode:'normal',target:'__normal__',sessionId:'__new__',engine:'codex',model:'',title:'Codex',isNew:true},goBtn);
            return;
          }
          const res=await api('sendToDesktopApp',{taskId:t.id||'',app:appKey,mode,title:text.split('\n')[0].slice(0,120),text,files:ctx.files,folders:ctx.folders,markdownPath:savedMdExists?(mdPathTxt?.title||savedMdRel):'',newChat,submit,mcpNotify,completeStatus});
          if(res?.taskId)t.id=res.taskId;
          notify(res?.message||`${appName}’a gönderildi.`);
          closeDrawer();
          if(res?.submitted)$('#modal')?.close();
        }catch(err){formError(err)}finally{if(goBtn.isConnected)goBtn.disabled=false}
      };
    }

    let chatDrawerTab='open';
    let chatDrawerNewKind='normal';
    async function openSendToChatDrawer(initialMode='auto',presetNewKind=''){
      const drawerKey=presetNewKind?('chat-new-'+presetNewKind):'chat';
      if(activeDrawer===drawerKey&&initialMode!=='force'){closeDrawer();return}
      setRoutingOpen(false);
      activeDrawer=drawerKey;drawer.hidden=false;
      await refreshOpenDests();
      if(activeDrawer!==drawerKey||!drawer.isConnected)return;
      if(presetNewKind){
        chatDrawerTab='new';
        chatDrawerNewKind=presetNewKind;
      }else if(initialMode==='new'){
        chatDrawerTab='new';
      }else if(initialMode==='open'){
        chatDrawerTab='open';
      }else{
        chatDrawerTab=openDests.length?'open':'new';
      }
      const renderChatDrawer=()=>{
        if(!drawer.isConnected||activeDrawer!==drawerKey)return;
        const enabledAgents=liveState.agents.filter(a=>a.enabled);
        const teams=liveState.teams||[];
        const isNew=chatDrawerTab==='new';
        const headBtn=isNew
          ?(openDests.length?`<button type="button" class="mini" id="chatDrBackOpen">${icon('arrow-left')}Açık oturumlar (${openDests.length})</button>`:'')
          :`<button type="button" class="mini primary" id="chatDrOpenNew">${icon('plus')}Yeni</button>`;
        const bodyHtml=isNew
          ? `${!openDests.length?'<p class="task-xfer-note">Açık oturum bulunamadı. Aşağıdan yeni oturum açıp görevi doğrudan gönderebilirsin.</p>':''}
            ${renderNewControlsHtml('dr',chatDrawerNewKind)}
            <div class="task-xfer-controls">
              <span class="task-xfer-note">Kart otomatik <b>Yapılacak → Yapılıyor → Bitti</b> olarak ilerler.</span>
              <button type="button" class="primary mini" id="chatDrCreateSendBtn">${icon(isPaste()?'clipboard-paste':'send')}${isPaste()?'Yeni oturum aç ve yapıştır':'Yeni oturum aç ve gönder'}</button>
            </div>`
          : `<div class="task-dest-list is-drawer">${openDests.map(d=>openRowHtml(d,Boolean(selectedDest&&!selectedDest.isNew&&selectedDest.key===d.key),false)).join('')}</div>
            <div class="task-xfer-controls">
              <div class="task-dr-quick-new">
                <span class="task-xfer-note">Yeni aç:</span>
                <button type="button" class="mini" data-dr-quick-new="normal">${icon('plus')}Normal sohbet</button>
                ${enabledAgents.length?`<button type="button" class="mini" data-dr-quick-new="agent">${icon('plus')}Bireysel ajan</button>`:''}
                ${teams.length?`<button type="button" class="mini" data-dr-quick-new="team">${icon('plus')}Ekip</button>`:''}
              </div>
              <span class="task-xfer-note">Aşama otomatik ilerler</span>
            </div>`;
        drawer.innerHTML=`<div class="task-xfer-head">
            <div><strong>${icon('message-square')}${isNew?'Yeni oturum aç ve gönder':'Sohbete gönder · Açık oturumlar'}</strong><small>${isNew?'Normal CLI sohbeti, bireysel ajan veya ekip için yeni oturum başlatır.':'Açık bir oturuma tıkla ya da Yeni butonundan yeni sohbet başlat.'}</small></div>
            <div class="task-xfer-head-btns">
              ${headBtn}
              <button type="button" class="mini" id="chatDrRefresh" title="Oturumları yenile">${icon('refresh-cw')}</button>
              <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
            </div>
          </div>
          ${deliverToggleHtml()}
          ${bodyHtml}`;
        drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
        const backBtn=drawer.querySelector('#chatDrBackOpen');
        if(backBtn)backBtn.onclick=()=>{chatDrawerTab='open';renderChatDrawer()};
        const openNewBtn=drawer.querySelector('#chatDrOpenNew');
        if(openNewBtn)openNewBtn.onclick=()=>{chatDrawerTab='new';renderChatDrawer()};
        const refBtn=drawer.querySelector('#chatDrRefresh');
        if(refBtn)refBtn.onclick=async()=>{await refreshOpenDests();renderChatDrawer()};
        for(const b of drawer.querySelectorAll('[data-pick-open]'))b.onclick=()=>{
          const found=openDests.find(d=>d.key===b.dataset.pickOpen);
          if(found){selectedDest=found;showRecipient();void sendTaskToDestination(found,b)}
        };
        for(const b of drawer.querySelectorAll('[data-send-open]'))b.onclick=()=>{
          const found=openDests.find(d=>d.key===b.dataset.sendOpen);
          if(found){selectedDest=found;showRecipient();void sendTaskToDestination(found,b)}
        };
        for(const b of drawer.querySelectorAll('[data-dr-quick-new]'))b.onclick=()=>{
          chatDrawerNewKind=b.dataset.drQuickNew;
          chatDrawerTab='new';
          renderChatDrawer();
        };
        for(const b of drawer.querySelectorAll('[data-dr-new-kind]'))b.onclick=()=>{chatDrawerNewKind=b.dataset.drNewKind;renderChatDrawer()};
        for(const b of drawer.querySelectorAll('[data-dr-eng]'))b.onclick=()=>{pickedNewEngine=b.dataset.drEng;pickedNewModel='';renderChatDrawer()};
        bindDeliverToggle(drawer,renderChatDrawer);
        const modSel=drawer.querySelector('[data-dr-model]');
        if(modSel)modSel.onchange=()=>{pickedNewModel=modSel.value;renderChatDrawer()};
        const effSel=drawer.querySelector('[data-dr-effort]');
        if(effSel)effSel.onchange=()=>{pickedNewEffort=effSel.value};
        for(const b of drawer.querySelectorAll('[data-dr-agent]'))b.onclick=()=>{pickedNewAgent=b.dataset.drAgent;renderChatDrawer()};
        for(const b of drawer.querySelectorAll('[data-dr-team]'))b.onclick=()=>{pickedNewTeam=b.dataset.drTeam;renderChatDrawer()};
        const createBtn=drawer.querySelector('#chatDrCreateSendBtn');
        if(createBtn)createBtn.onclick=()=>{
          const d=buildNewDest(chatDrawerNewKind);
          if(!d){notify('Önce geçerli bir hedef seç.');return}
          selectedDest=d;showRecipient();
          void sendTaskToDestination(d,createBtn);
        };
      };
      renderChatDrawer();
      requestAnimationFrame(()=>drawer.scrollIntoView({behavior:'smooth',block:'nearest'}));
    }

    async function openKatmanTerminalDrawer(){
      if(activeDrawer==='katman-term'){closeDrawer();return}
      activeDrawer='katman-term';drawer.hidden=false;
      drawer.innerHTML='<div class="task-xfer-head"><strong>Katman Terminal’e gönder</strong><button type="button" class="icon-btn mini" data-close-drawer>'+icon('x')+'</button></div><p class="task-xfer-note">Açık Katman terminalleri taranıyor…</p>';
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      let terms=[];
      try{
        const fresh=await api('state');
        terms=(fresh?.terminals||[]).filter(x=>!x.closed);
      }catch{}
      if(activeDrawer!=='katman-term'||!drawer.isConnected)return;
      const defTerm=terms.find(x=>x.engine)||terms[0];
      drawer.innerHTML=`<div class="task-xfer-head">
          <div><strong>${icon('square-terminal')}Katman Terminal’e gönder</strong><small>${terms.length?`${terms.length} açık terminal hazır · Görseller doğrudan gerçek resim olarak yapıştırılır, dosya yolu yazılmaz`:'Açık Katman terminali yok'}</small></div>
          <div class="task-xfer-head-btns">
            <button type="button" class="mini" id="ktTermRefreshBtn">${icon('refresh-cw')}Yenile</button>
            <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
          </div>
        </div>
        ${attachHintHtml()}
        ${terms.length
          ? `<div class="task-xfer-targets">${terms.map(tm=>`<label class="task-xfer-opt"><input type="radio" name="ktTermTarget" value="${esc(tm.id)}" ${defTerm?.id===tm.id?'checked':''}><span><b>${esc(tm.label||tm.engine||'PowerShell')}${tm.model?' · '+esc(tm.model):''}</b><small class="mono">${esc(tm.cwd||s.project)}${tm.engine?' · AI CLI':' · Kabuk'}${tm.working?' · Çalışıyor':' · Hazır'}</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">Şu anda açık Katman terminali yok. Önce <b>Terminal</b> sayfasından bir terminal veya ajan CLI oturumu açıp <b>Yenile</b>ye bas.</p>`}
        <div class="task-xfer-controls">
          <label class="checkrow"><input type="checkbox" id="ktTermSubmitChk"><span>Yapıştırdıktan sonra Enter ile başlat <small class="task-xfer-sub-hint">(Yapılıyor'a alır, bitince otomatik tamamlar)</small></span></label>
          <div class="task-xfer-term-done">
            <span>Bitince:</span>
            <select class="task-mcp-status-sel" id="ktTermCompleteSel" aria-label="Bitiş sütunu"><option value="Bitti">Bitti</option><option value="Kontrol">Kontrol</option></select>
          </div>
          <button type="button" class="primary mini" id="ktTermGoBtn" ${!terms.length?'disabled':''}>${icon('send')}Katman Terminal’e gönder</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      drawer.querySelector('#ktTermRefreshBtn').onclick=()=>{activeDrawer='';void openKatmanTerminalDrawer()};
      drawer.querySelector('#ktTermGoBtn').onclick=async()=>{
        const text=descEl.value.trim();if(!text&&!ctx.files.length){notify('Gönderilecek metin veya ek boş.');return}
        const picked=drawer.querySelector('input[name="ktTermTarget"]:checked')?.value||'';
        if(!picked){notify('Önce açık bir Katman terminali seç.');return}
        const submit=Boolean(drawer.querySelector('#ktTermSubmitChk')?.checked);
        const completeStatus=drawer.querySelector('#ktTermCompleteSel')?.value||'Bitti';
        const goBtn=drawer.querySelector('#ktTermGoBtn');goBtn.disabled=true;
        try{
          const res=await api('sendToKatmanTerminal',{taskId:t.id||'',terminalId:picked,title:text.split('\n')[0].slice(0,120),text,files:ctx.files,folders:ctx.folders,markdownPath:savedMdExists?(mdPathTxt?.title||savedMdRel):'',pasteImages:true,submit,completeStatus});
          if(res?.taskId)t.id=res.taskId;
          notify(res?.message||'Katman Terminal’e gönderildi.');
          closeDrawer();
          $('#modal')?.close();
          window.dispatchEvent(new CustomEvent('katman-open-terminal',{detail:{id:picked}}));
        }catch(err){formError(err)}finally{if(goBtn.isConnected)goBtn.disabled=false}
      };
    }

    function openProjectTransferDrawer(){
      if(activeDrawer==='project-xfer'){closeDrawer();return}
      activeDrawer='project-xfer';drawer.hidden=false;
      const curFolder=String(s.project||'').replace(/[\\/]+$/,'').toLowerCase();
      const others=(s.projects||[]).filter(p=>p?.folder&&String(p.folder).replace(/[\\/]+$/,'').toLowerCase()!==curFolder);
      const canMove=Boolean(t.id&&!active);
      const statusOpts=['Yapılacak','Yapılıyor','Kontrol','Bitti','Beklemede'].map(st=>`<option value="${esc(st)}"${st==='Yapılacak'?' selected':''}>${esc(st)}</option>`).join('');
      drawer.innerHTML=`<div class="task-xfer-head">
          <div><strong>${icon('folder-output')}Başka projenin görev panosuna gönder</strong><small>${others.length?`${others.length} kayıtlı proje bulundu · Seçilen projenin görev panosuna kart olarak eklenir`:'Kayıtlı başka proje bulunamadı'}</small></div>
          <button type="button" class="icon-btn mini" data-close-drawer>${icon('x')}</button>
        </div>
        ${others.length
          ? `<div class="task-xfer-targets">${others.map((p,idx)=>`<label class="task-xfer-opt"><input type="radio" name="projXferTarget" value="${esc(p.id||p.folder)}" data-folder="${esc(p.folder)}" ${idx===0?'checked':''}><span><b>${esc(p.name||p.folder.split(/[\\/]/).at(-1))}</b><small class="mono">${esc(p.folder)}</small></span></label>`).join('')}</div>`
          : `<p class="task-xfer-note">Henüz kayıtlı başka bir proje yok. Sol üstteki <b>Çalışma alanı</b> menüsünden başka proje klasörü eklediğinde doğrudan onun görev panosuna kart gönderebilirsin.</p>`}
        <div class="task-xfer-controls">
          <div class="task-xfer-term-done">
            <span>Hedef sütun:</span>
            <select class="task-mcp-status-sel" id="projXferStatusSel" aria-label="Hedef sütun">${statusOpts}</select>
          </div>
          ${canMove?'<label class="checkrow"><input type="checkbox" id="projXferMoveChk"><span>Bu projeden taşı (buradan sil)</span></label>':''}
          <button type="button" class="primary mini" id="projXferGoBtn" ${!others.length?'disabled':''}>${icon('send')}Görev panosuna gönder</button>
        </div>`;
      drawer.querySelector('[data-close-drawer]').onclick=closeDrawer;
      const goBtn=drawer.querySelector('#projXferGoBtn');
      if(goBtn)goBtn.onclick=async()=>{
        const text=descEl.value.trim();if(!text&&!ctx.files.length){notify('Gönderilecek metin veya ek boş.');return}
        const picked=drawer.querySelector('input[name="projXferTarget"]:checked');
        if(!picked){notify('Önce bir hedef proje seç.');return}
        const targetStatus=drawer.querySelector('#projXferStatusSel')?.value||'Yapılacak';
        const removeFromCurrent=Boolean(drawer.querySelector('#projXferMoveChk')?.checked);
        goBtn.disabled=true;
        try{
          const res=await api('sendTaskToProject',{
            id:t.id||'',
            projectId:picked.value,
            folder:picked.dataset.folder||'',
            title:text.split('\n')[0].slice(0,120),
            description:text,
            files:ctx.files,
            plan:Boolean(ctx.plan),
            status:targetStatus,
            removeFromCurrent
          });
          notify(res?.message||'Kart hedef projenin görev panosuna gönderildi.');
          closeDrawer();
          if(res?.moved)$('#modal')?.close();
        }catch(err){formError(err)}finally{if(goBtn.isConnected)goBtn.disabled=false}
      };
    }

    if($('#taskSendAntigravityBtn'))$('#taskSendAntigravityBtn').onclick=()=>void openAntigravityDrawer();
    if($('#taskSendWarpBtn'))$('#taskSendWarpBtn').onclick=()=>void openWarpDrawer();
    if($('#taskSendKatmanTermBtn'))$('#taskSendKatmanTermBtn').onclick=()=>void openKatmanTerminalDrawer();
    if($('#taskSendClaudeBtn'))$('#taskSendClaudeBtn').onclick=()=>void openDesktopDrawer('claude');
    if($('#taskSendCodexBtn'))$('#taskSendCodexBtn').onclick=()=>void openDesktopDrawer('codex');
    if($('#taskSendTeamBtn'))$('#taskSendTeamBtn').onclick=()=>void openSendToChatDrawer('new','team');
    if($('#taskSendAgentBtn'))$('#taskSendAgentBtn').onclick=()=>void openSendToChatDrawer('new','agent');
    if($('#taskSendChatBtn'))$('#taskSendChatBtn').onclick=()=>void openSendToChatDrawer('auto');
    if($('#taskSendProjectBtn'))$('#taskSendProjectBtn').onclick=()=>openProjectTransferDrawer();
    const runFooterBtn=$('#taskSubmitRunBtn');
    if(runFooterBtn)runFooterBtn.onclick=()=>{
      if(selectedDest){void sendTaskToDestination(selectedDest,runFooterBtn);return}
      void openSendToChatDrawer('force');
    };

    form.querySelectorAll('[data-stage-pick]').forEach(p=>p.onclick=()=>{statusSel.value=p.dataset.stagePick;syncStagePills()});
    showRecipient();
    syncStagePills();
    bindContext($('#taskContext'),ctx,formError,form,{pasteTarget:form,onChange:syncMeta});
    syncMeta();
    form.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&activeDrawer){e.preventDefault();e.stopPropagation();closeDrawer();return}
      if(e.key==='Escape'&&routingPop&&!routingPop.hidden){e.preventDefault();e.stopPropagation();setRoutingOpen(false);return}
      if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!active){e.preventDefault();form.querySelector('button[value="save"]')?.click()}
    });
    if($('#deleteCard'))$('#deleteCard').onclick=()=>modal('Kart silinsin mi?','<div class="bodytext">“'+esc(t.title||t.description?.split('\n')[0]||'Görev')+'” panodan kaldırılacak. Sohbet ve rapor kayıtları korunur.</div>',btn('close','Vazgeç')+'<button type="submit" class="danger">Kartı sil</button>',()=>api('deleteTask',{id:t.id}));
    return;
  }
  if(action==='answer')return answerForm(s,id);
  if(action==='plan')return planForm(s,id);
  if(action==='planReject')return planRejectForm(s,id);
  if(action==='leaderNote')return leaderNoteForm(s,id);
  if(action==='report'){const r=s.reports.find(x=>x.id===id);if(!r)return;return modal(r.title,`<div class="fields"><small>${stamp(r.time)}</small><div class="bodytext">${esc(describe(r.text))}</div>${reportFiles(r)}${r.diff?'<details><summary>Teslim anında Git farkı · '+r.diff.count+' dosya · +'+r.diff.add+' / −'+r.diff.del+'</summary><small>Projedeki mevcut fark. İkili ve büyük dosyalarda satır sayısı sınırlıdır.</small>'+r.diff.files.map(f=>'<div class="code">'+fileLink(f.name)+' · +'+f.add+' / −'+f.del+'</div>').join('')+'</details>':''}</div>`,btn('deleteRecord','Raporu sil','trash-2','mini danger',`data-kind="reports" ${idAttr(r.id)}`)+btn('close','Kapat','','mini'))}
}

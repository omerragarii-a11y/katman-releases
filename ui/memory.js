import {esc,btn,icon,label,option,stamp} from './shared.js';
import {graph,noteGraph,bindGraph} from './note-graph.js';
import {gardenerWindow} from './gardener.js';
import {modal} from './forms.js';
const api=(op,p)=>window.katman.do(op,p);
const types=['Bilgi','Karar','Ders','Uyarı','Yapılacak','Referans','Desen','Bağlam'];
const budgets=[600,1200,2500];
const tabs={active:'Notlar',pending:'Gelen kutusu',instructions:'Talimatlar',graph:'Graf',archive:'Arşiv'};
const scopes={all:'Tümü',proje:'Proje',global:'Global',oturum:'Oturum'};
const action=(key,title,glyph='',extra='')=>'<button type="button" class="mini" data-mem="'+key+'" '+extra+'>'+(glyph?icon(glyph):'')+esc(title)+'</button>';
const lower=v=>String(v||'').toLocaleLowerCase('tr');
const summary=n=>n.body.replace(/\s+/g,' ').slice(0,160);
const tagList=v=>String(v||'').split(/[,\s]+/).map(t=>t.trim()).filter(Boolean);
/** Short relative time in Turkish ("şimdi", "10 dk", "3 sa", "2 g"), falling back to a date. */
function ago(t){const s=(Date.now()-t)/1000;if(s<60)return 'şimdi';if(s<3600)return Math.floor(s/60)+' dk';if(s<86400)return Math.floor(s/3600)+' sa';if(s<86400*30)return Math.floor(s/86400)+' g';return stamp(t)}
const isToday=t=>new Date(t).toDateString()===new Date().toDateString();
const scopeOf=n=>n.src==='global'?'global':n.scope||'proje';
// Project ops go through memoryAction, global ones through memoryGlobal.
const run=(src,op,p={})=>api(src==='global'?'memoryGlobal':'memoryAction',{op,...p});

function header(m,counts,s){
 const DUE_NOTES=25,DUE_MS=14*864e5;
 const activeTokens=(m.notes||[]).filter(n=>n.status==='active').reduce((sum,n)=>sum+Math.ceil(((n.title||'').length+(n.body||'').length+16)/4),0);
 function gardenDue(m,active){const g=m.garden||{};return active-(g.notesAtLastRun||0)>=DUE_NOTES||(g.lastRun>0&&Date.now()-g.lastRun>=DUE_MS)||activeTokens>20000}
 const gRunning=Boolean(s?.gardenRunning),gReady=Boolean(s?.gardenReady);
 const gLabel=gRunning?'Bahçıvan · Çalışıyor…':gReady?'Bahçıvan · Plan hazır':'Bahçıvan';
 const st=m.stats||{},measured=st.turns?'Son '+st.turns+' turda '+st.notesInjected+' not, yaklaşık '+st.tokensInjected+' token eklendi'+(st.lastTurn?' · son: '+stamp(st.lastTurn):'')+'.':'Henüz ölçüm yok. Hafıza sohbetlerde kullanıldıkça burada görünür.';
 const panel='<div class="mem-pop" id="injectPanel" hidden><label class="mem-switch"><span><b>Hafıza enjeksiyonu</b><small>İlgili notlar her sohbet turuna eklenir</small></span><input type="checkbox" data-mem="injectToggle" '+(m.inject?'checked':'')+'></label>'
  +'<label class="mem-switch"><span><b>Bütçe</b><small>Bir turda eklenecek en fazla token</small></span><select data-mem="budget" aria-label="Enjeksiyon bütçesi">'+budgets.map(b=>option(b,b+' token',m.budget)).join('')+'</select></label>'
  +'<label class="mem-switch"><span><b>Önerileri otomatik kabul et</b><small>Kapalıyken öneriler Gelen kutusunda bekler</small></span><input type="checkbox" data-mem="auto" '+(m.auto?'checked':'')+'></label>'
  +'<p class="mem-measure">'+esc(measured)+'</p></div>';
 const exportPop='<div class="mem-pop" id="exportPanel" hidden>'+action('exportMd','Markdown olarak kaydet','file-text')+action('exportJson','JSON olarak kaydet','braces')+'<small class="mem-flash"></small></div>';
 return '<div class="mem-head"><span class="mem-total">'+counts.total+'</span>'
  +'<button type="button" class="mem-chip" data-mem="injectPanel" aria-expanded="false"><i class="mem-dot'+(m.inject?' on':'')+'"></i>'+(m.inject?'Aktif':'Kapalı')+'</button>'
  +'<button type="button" class="icon-btn" data-mem="export" aria-label="Dışa aktar" title="Dışa aktar">'+icon('download')+'</button>'
  +action('tools','Araçlar','wrench')
  +'<button type="button" class="mem-garden'+(gRunning?' is-running':gReady?' is-ready':gardenDue(m,counts.total)?' due':'')+'" data-mem="gardener" title="Hafıza bahçıvanı">'+icon(gRunning?'refresh-cw':'sprout')+gLabel+'</button>'
  +'<button type="button" class="icon-btn mem-add" data-mem="add" aria-label="Not ekle" title="Not ekle">'+icon('plus')+'</button>'+panel+exportPop+'</div>';
}

function row(n,tab){
 const pick=tab==='pending'?'<input type="checkbox" data-pick="'+esc(n.id)+'" aria-label="Seç">':'';
 const who=n.author?[n.author.agent||n.author.engine,n.author.role].filter(Boolean).join(' · '):n.source;
 const meta=tab==='pending'?'<small class="mem-meta">'+esc(who||'Kullanıcı')+' · '+stamp(n.time)+(n.secrets?.length?'<b class="mem-secret" title="Kabul etmeden önce metni kontrol et">olası sır: '+esc(n.secrets.join(', '))+'</b>':'')+(n.confidence!=null?'<span>güven %'+n.confidence+'</span>':'')+'</small>':'';
 const end=tab==='archive'?action('restore','Geri al','rotate-ccw'):'<time>'+ago(n.updated||n.time)+'</time>';
 return '<article class="mem-row" data-note="'+esc(n.id)+'" data-src="'+n.src+'" data-scope="'+scopeOf(n)+'" data-type="'+esc(n.type)+'" data-today="'+(isToday(n.updated||n.time)?1:0)+'">'+pick
  +'<i class="mem-type" data-t="'+esc(n.type)+'" title="'+esc(n.type)+'"></i><button type="button" class="mem-open" data-mem="open"><b>'+(n.src==='global'?'<em>Global</em> ':'')+esc(n.title)+'</b><small>'+esc(summary(n))+'</small>'+meta+'</button>'+end+'</article>';
}

function notesView(list,pending,opts){
 const chips=Object.entries(scopes).map(([k,v])=>'<button type="button" class="mem-scope" data-scope-pick="'+k+'" '+(k===(opts.scope||'all')?'aria-pressed="true"':'aria-pressed="false"')+'>'+v+'</button>').join('')
  +'<button type="button" class="mem-scope" data-scope-pick="today" aria-pressed="'+(opts.today?'true':'false')+'">Bugün</button>';
 const band=pending?'<div class="mem-band">'+icon('inbox')+'<b>'+pending+' öneri</b> onay bekliyor'+action('pending','İncele →')+'</div>':'';
 return '<div class="mem-filter"><label class="mem-search">'+icon('search')+'<input type="search" id="memQuery" placeholder="Notlarda ara…" aria-label="Not ara" value="'+esc(opts.query||'')+'"><kbd>Ctrl+K</kbd></label>'
  +'<select id="memType" aria-label="Not türü">'+option('','Tür: Tümü',opts.type||'')+types.map(t=>option(t,t,opts.type)).join('')+'</select><div class="mem-scopes">'+chips+'</div></div>'+band
  +'<h4 class="mem-heading" id="memCount"></h4><div class="mem-list">'+(list.map(n=>row(n,'active')).join('')||'<p class="info-text">Henüz not yok. Sağ üstteki + ile ekleyebilirsin.</p>')+'</div>';
}

function inboxView(list){
 return '<div class="mem-bulk"><label><input type="checkbox" id="pickAll"> Tümünü seç</label><small>Kabul edilene kadar enjekte edilmez</small><span>'
  +action('bulkReject','Reddet (0)','','disabled')+'<button type="button" class="mini primary" data-mem="bulkAccept" disabled>'+icon('check')+'Kabul et (0)</button>'+'</span></div>'
  +'<div class="mem-list">'+(list.map(n=>row(n,'pending')).join('')||'<p class="info-text">Onay bekleyen öneri yok.</p>')+'</div>';
}

function archiveView(list){
 return '<p class="info-text">Arşivdeki notlar enjekte edilmez. İstediğin an geri alabilirsin.</p><div class="mem-list">'
  +(list.map(n=>row(n,'archive')).join('')||'<p class="mem-empty">Arşivlenmiş not yok. Bahçıvan bayat notları buraya taşır, istediğin an geri alabilirsin.</p>')+'</div>';
}

function instructionsView(projItems,sessItems){
 const kindLabel={normal:'Normal CLI',team:'Ekip',agent:'Bireysel'};
 const projHtml=projItems.length
  ? projItems.map(it=>`<article class="mem-inst-card${it.enabled===false?' is-off':''}" data-pinst="${esc(it.id)}">
      <div class="mem-inst-head">
        <label class="mem-inst-toggle" title="${it.enabled===false?'Pasif — etkinleştirmek için tıkla':'Aktif — tüm oturumlara otomatik eklenir'}">
          <input type="checkbox" data-pinst-toggle="${esc(it.id)}" ${it.enabled!==false?'checked':''}>
          <strong>${esc(it.title||'Proje talimatı')}</strong>
        </label>
        <div class="mem-inst-acts">
          ${it.fromSession?`<span class="mem-inst-badge" title="Oturumdan aktarıldı">${icon('corner-up-right')}${esc(it.fromSession)}</span>`:''}
          <button type="button" class="mini" data-pinst-edit="${esc(it.id)}" title="Düzenle">${icon('pencil')}</button>
          <button type="button" class="mini danger" data-pinst-del="${esc(it.id)}" title="Sil">${icon('trash-2')}</button>
        </div>
      </div>
      <p class="mem-inst-body">${esc(it.text)}</p>
    </article>`).join('')
  : '<p class="info-text">Henüz proje geneli talimat yok. Sağ üstteki <b>+ Yeni proje talimatı</b> ile ekle veya aşağıdaki oturum talimatlarından birini proje geneline geçir.</p>';

 const sessHtml=sessItems.length
  ? sessItems.map((it,idx)=>`<article class="mem-inst-card is-session" data-sinst-idx="${idx}">
      <div class="mem-inst-head">
        <div class="mem-inst-title">
          <span class="mem-inst-kind is-${esc(it.kind)}">${esc(kindLabel[it.kind]||'Oturum')}</span>
          <strong>${esc(it.name)}</strong>
        </div>
        <div class="mem-inst-acts">
          ${it.alreadyGlobal
            ? `<span class="mem-inst-badge is-done">${icon('check')}Proje genelinde</span>`
            : `<button type="button" class="mini primary mem-inst-promote" data-sinst-promote="${idx}" title="Bu oturum talimatını projenin tüm oturumlarına kalıcı olarak uygula">${icon('globe')}<span>Proje geneline geçir</span></button>`}
        </div>
      </div>
      <p class="mem-inst-body">${esc(it.text)}</p>
    </article>`).join('')
  : '<p class="info-text">Bu projede henüz oturum bazlı talimat eklenmiş sohbet yok.</p>';

 return `<div class="mem-inst-wrap">
  <section class="mem-inst-section">
    <div class="mem-inst-sec-head">
      <div>
        <h4>${icon('globe')}Proje geneli talimatlar <small>(${projItems.filter(x=>x.enabled!==false).length}/${projItems.length} aktif)</small></h4>
        <p>CLAUDE.md gibi çalışır: bu projedeki her Normal CLI, Bireysel Ajan ve Ekip oturumuna otomatik uygulanır.</p>
      </div>
      <button type="button" class="mini primary" data-pinst-add>${icon('plus')}<span>Yeni proje talimatı</span></button>
    </div>
    <div class="mem-inst-list">${projHtml}</div>
  </section>
  <section class="mem-inst-section">
    <div class="mem-inst-sec-head">
      <div>
        <h4>${icon('scroll-text')}Oturum bazlı talimat geçmişi <small>(${sessItems.length})</small></h4>
        <p>Tek bir sohbet için verdiğin talimatları buradan tek tıkla proje geneline geçirebilirsin.</p>
      </div>
    </div>
    <div class="mem-inst-list">${sessHtml}</div>
  </section>
 </div>`;
}

function addOrEditProjectInstruction(existing,back){
 const isEdit=Boolean(existing);
 modal(isEdit?'Proje talimatını düzenle':'Yeni proje talimatı',
  '<div class="fields">'
   +label('Başlık (isteğe bağlı)','<input name="title" maxlength="120" value="'+esc(existing?.title||'')+'" placeholder="ör. Kod stili ve test kuralı">')
   +label('Talimat metni','<textarea name="text" rows="6" maxlength="4000" required placeholder="Bu projedeki tüm oturumlarda uyulacak kalıcı kuralları yaz…">'+esc(existing?.text||'')+'</textarea>')
   +'<small>Etkin olduğu sürece bu projedeki her yeni ve mevcut oturuma otomatik uygulanır.</small></div>',
  '<button class="primary" type="submit">'+icon('check')+(isEdit?'Kaydet':'Proje talimatı ekle')+'</button>',
  async f=>{
   await api('projectInstruction',{op:isEdit?'edit':'add',...(isEdit?{id:existing.id}:{}),title:String(f.get('title')||''),text:String(f.get('text')||'')});
   setTimeout(back,0);
  },{kind:'memory',glyph:'scroll-text'});
}

export async function memoryWindow(s,tab='active',opts={}){
 const m=await api('memory');
 const instData=await api('projectInstruction',{op:'list'}).catch(()=>({items:[],sessionInstructions:[]}));
 const projItems=Array.isArray(instData?.items)?instData.items:[];
 const sessItems=Array.isArray(instData?.sessionInstructions)?instData.sessionInstructions:[];
 if(!m.active&&tab!=='instructions'){
  modal('Hafıza','<div class="memory-window"><div class="mem-start">'+icon('brain')+'<h3>Bu projenin ortak hafızası</h3><p>Onayladığın notlar tek ajan ve takım görevlerine bağlam sağlar.</p><small>'+esc(s.project)+'/Katman Office/hafiza</small><p>'+action('init','Hafızayı başlat','plus')+' '+action('instructions','Proje talimatları ('+projItems.length+')','scroll-text')+'</p></div></div>','',null,{kind:'memory',glyph:'brain'});
  const form=document.querySelector('#form');
  form.querySelector('[data-mem=init]').onclick=async()=>{try{await api('memoryAction',{op:'init'});await memoryWindow(s,tab,opts)}catch(err){form.querySelector('.form-error').textContent=err.message}};
  form.querySelector('[data-mem=instructions]').onclick=()=>void memoryWindow(s,'instructions',opts);
  return;
 }
 if(tab==='tools')return openToolsPage();
 const g=m.active?await api('memoryGlobal').catch(()=>null):null;
 const all=m.active?[...m.notes.map(n=>({...n,src:'proje'})),...(g?.active?g.notes.map(n=>({...n,src:'global'})):[])]:[];
 const by=st=>all.filter(n=>n.status===st).sort((a,b)=>(b.updated||b.time)-(a.updated||a.time));
 const active=by('active'),pending=by('pending'),archive=by('archive');
 const counts={total:active.length,pending:pending.length,archive:archive.length,instructions:projItems.filter(x=>x.enabled!==false).length};
 const tabBar='<nav class="mem-tabs" role="tablist">'+Object.entries(tabs).map(([k,v])=>'<button type="button" class="mem-tab" data-mem="'+k+'" '+(k===tab?'aria-current="page"':'')+'>'+v+(k==='active'?' <span>'+counts.total+'</span>':k==='pending'?' <span class="'+(counts.pending?'hot':'')+'">'+counts.pending+'</span>':k==='instructions'?' <span>'+counts.instructions+'</span>':k==='archive'?' <span>'+counts.archive+'</span>':'')+'</button>').join('')+'</nav>';
 const view=tab==='pending'?inboxView(pending):tab==='instructions'?instructionsView(projItems,sessItems):tab==='archive'?archiveView(archive):tab==='graph'?noteGraph(active):notesView(active,counts.pending,opts);
 modal('Hafıza','<div class="memory-window">'+tabBar+view+'</div>','',null,{kind:'memory',glyph:'brain'});
 const form=document.querySelector('#form');
 if(m.active)form.querySelector('.dialog-head [data-action=close]').insertAdjacentHTML('beforebegin',header(m,counts,s));
 bindGraph(form,id=>id.startsWith('moc:')?reopen('active',{query:id.slice(4)}):noteDrawer(s,all.find(n=>n.id===id),'graph',()=>reopen('graph',{})));
 const find=el=>all.find(n=>n.id===el.dataset.note&&n.src===el.dataset.src);
 const fail=err=>{form.querySelector('.form-error').textContent=err.message};
 const reopen=(t=tab,o=opts)=>memoryWindow(s,t,o);
 // Talimatlar sekmesi olayları
 form.addEventListener('change',async e=>{
  const tog=e.target.closest?.('[data-pinst-toggle]');
  if(!tog)return;
  try{await api('projectInstruction',{op:'toggle',id:tog.dataset.pinstToggle,enabled:tog.checked});await reopen('instructions',{})}catch(err){fail(err)}
 });
 form.addEventListener('click',async e=>{
  if(e.target.closest?.('[data-pinst-add]'))return addOrEditProjectInstruction(null,()=>reopen('instructions',{}));
  const editBtn=e.target.closest?.('[data-pinst-edit]');
  if(editBtn){const it=projItems.find(x=>x.id===editBtn.dataset.pinstEdit);if(it)return addOrEditProjectInstruction(it,()=>reopen('instructions',{}));return}
  const delBtn=e.target.closest?.('[data-pinst-del]');
  if(delBtn){try{delBtn.disabled=true;await api('projectInstruction',{op:'delete',id:delBtn.dataset.pinstDel});await reopen('instructions',{})}catch(err){fail(err)}return}
  const promBtn=e.target.closest?.('[data-sinst-promote]');
  if(promBtn){const it=sessItems[Number(promBtn.dataset.sinstPromote)];if(!it)return;try{promBtn.disabled=true;await api('projectInstruction',{op:'promote',title:it.name,text:it.text,fromSession:it.name});await reopen('instructions',{})}catch(err){fail(err)}return}
 });
 // Notes tab: client-side filtering keeps typing responsive.
 const state={query:opts.query||'',type:opts.type||'',scope:opts.scope||'all',today:!!opts.today};
 const filter=()=>{let shown=0;form.querySelectorAll('.mem-list [data-note]').forEach(el=>{const n=find(el);const ok=(!state.type||n.type===state.type)&&(state.scope==='all'||el.dataset.scope===state.scope)&&(!state.today||el.dataset.today==='1')&&lower(n.title+' '+n.body+' '+n.tags.join(' ')).includes(lower(state.query));el.hidden=!ok;shown+=ok});const h=form.querySelector('#memCount');if(h)h.textContent=(state.scope==='all'?'Tümü':scopes[state.scope])+' · '+shown};
 form.querySelector('#memQuery')?.addEventListener('input',e=>{state.query=e.target.value;filter()});
 form.querySelector('#memType')?.addEventListener('change',e=>{state.type=e.target.value;filter()});
 form.addEventListener('keydown',e=>{if(e.ctrlKey&&lower(e.key)==='k'){e.preventDefault();form.querySelector('#memQuery')?.focus()}});
 filter();
 // Inbox: selection drives the bulk buttons.
 const picks=()=>[...form.querySelectorAll('[data-pick]:checked')].map(x=>x.dataset.pick);
 const sync=()=>{const n=picks().length,acc=form.querySelector('[data-mem=bulkAccept]'),rej=form.querySelector('[data-mem=bulkReject]');if(!acc)return;acc.disabled=rej.disabled=!n;acc.lastChild.textContent='Kabul et ('+n+')';rej.textContent='Reddet ('+n+')'};
 form.querySelector('#pickAll')?.addEventListener('change',e=>{form.querySelectorAll('[data-pick]').forEach(x=>{x.checked=e.target.checked});sync()});
 form.addEventListener('change',e=>{if(e.target.matches('[data-pick]'))sync()});
 form.addEventListener('change',async e=>{const k=e.target.dataset?.mem;if(!['injectToggle','auto','budget'].includes(k))return;try{if(k==='budget')await run('proje','budget',{value:Number(e.target.value)});else await run('proje',k==='auto'?'auto':'inject',{value:e.target.checked});await reopen()}catch(err){fail(err)}});
 const toggle=(id,b)=>{const p=form.querySelector('#'+id),open=p.hidden;form.querySelectorAll('.mem-pop').forEach(x=>{x.hidden=true});p.hidden=!open;b.setAttribute('aria-expanded',String(open))};
 form.addEventListener('click',async e=>{
  const chip=e.target.closest('[data-scope-pick]');
  if(chip){const k=chip.dataset.scopePick;if(k==='today')state.today=!state.today;else state.scope=k;form.querySelectorAll('[data-scope-pick]').forEach(c=>c.setAttribute('aria-pressed',String(c.dataset.scopePick==='today'?state.today:c.dataset.scopePick===state.scope)));return filter()}
  const b=e.target.closest('[data-mem]');if(!b||b.matches('input,select'))return;const k=b.dataset.mem;
  if(k==='injectPanel')return toggle('injectPanel',b);
  if(k==='export')return toggle('exportPanel',b);
  const rowEl=b.closest('[data-note]'),n=rowEl&&find(rowEl);
  try{
   if(k in tabs)return await reopen(k,{});
   if(k==='tools')return openToolsPage();
   if(k==='gardener')return await gardenerWindow(s,()=>reopen(tab,state));
   if(k==='add')return addNote(s,()=>reopen('active',state));
   if(k==='open')return noteDrawer(s,n,tab,()=>reopen(tab,state));
   b.disabled=true;
   if(k==='exportMd'||k==='exportJson'){const r=await api('memoryExport',{format:k==='exportJson'?'json':'md'});form.querySelector('.mem-flash').textContent=r?'Kaydedildi.':'';return}
   if(k==='restore')await run(n.src,'restore',{id:n.id});
   else if(k==='bulkAccept'||k==='bulkReject'){const ids=picks(),value=k==='bulkAccept'?'active':'rejected';const bySrc=src=>ids.filter(i=>all.some(x=>x.id===i&&x.src===src));for(const src of ['proje','global'])if(bySrc(src).length)await run(src,'bulk',{ids:bySrc(src),value})}
   else return;
   await reopen(tab,state);
  }catch(err){fail(err)}finally{b.disabled=false}
 });
}

/** Edit drawer for one note; project notes can also be copied to the global memory. */
function noteDrawer(s,n,from,back){
 const isGlobal=n.src==='global',a=n.author;
 const meta=[a?[a.agent,a.engine,a.role].filter(Boolean).join(' · '):n.source,'eklendi '+stamp(n.time),n.updated&&n.updated!==n.time?'güncellendi '+stamp(n.updated):'',n.confidence!=null?'güven %'+n.confidence:'',n.uses?n.uses+' kez enjekte edildi':''].filter(Boolean).join(' · ');
 const body='<div class="mem-crumb">'+action('back',from==='graph'?'Graf':'Notlar','chevron-left')+'<span>/ '+(isGlobal?'Global not':'Not')+'</span></div><small class="mem-meta">'+esc(meta)+'</small><div class="fields">'
  +label('Başlık','<input name="title" maxlength="120" value="'+esc(n.title)+'">')
  +'<div class="mem-row2">'+label('Tür','<select name="type">'+types.map(t=>option(t,t,n.type)).join('')+'</select>')
  +(isGlobal?'':label('Kapsam','<select name="scope">'+option('proje','Proje',n.scope)+option('oturum','Oturum',n.scope)+'</select>'))
  +label('Etiketler','<input name="tags" placeholder="virgülle ayır" value="'+esc(n.tags.join(', '))+'">')+'</div>'
  +label('Not','<textarea name="body" rows="9" required>'+esc(n.body)+'</textarea>')+'<small>Başka notu bağlamak için [[Başlık]] yaz.</small></div>';
 const foot=(n.status==='archive'?action('restoreNote','Geri al','rotate-ccw'):n.status==='pending'?action('acceptNote','Kabul et','check')+action('rejectNote','Reddet','x'):action('archiveNote','Arşivle','archive'))
  +(isGlobal?'':action('share','Global hafızaya kopyala','globe'))+'<button class="primary">Kaydet</button>';
 modal('Hafıza',body,foot,async f=>{await run(n.src,'edit',{id:n.id,title:f.get('title'),body:f.get('body'),type:f.get('type'),tags:tagList(f.get('tags')),...(isGlobal?{}:{scope:f.get('scope')})});setTimeout(back,0)},{kind:'memory',glyph:'brain'});
 const form=document.querySelector('#form');
 form.addEventListener('click',async e=>{const b=e.target.closest('[data-mem]');if(!b)return;const k=b.dataset.mem;
  try{
   if(k==='back')return await back();
   b.disabled=true;
   if(k==='share'){await api('memoryShare',{id:n.id});b.textContent='Kopyalandı';return}
   const value={restoreNote:'active',acceptNote:'active',rejectNote:'rejected',archiveNote:'archive'}[k];
   if(value){await run(n.src,'status',{id:n.id,value});await back()}
  }catch(err){form.querySelector('.form-error').textContent=err.message}finally{b.disabled=false}});
}

function addNote(s,back){
 modal('Hafızaya not ekle','<div class="fields">'+label('Başlık','<input name="title" maxlength="120">')
  +'<div class="mem-row2">'+label('Tür','<select name="type">'+types.map(t=>option(t,t,'Bilgi')).join('')+'</select>')+label('Kapsam','<select name="scope"><option value="proje">Proje</option><option value="oturum">Oturum</option><option value="global">Global</option></select>')
  +label('Etiketler','<input name="tags" placeholder="virgülle ayır">')+'</div>'+label('Not','<textarea name="body" required rows="6"></textarea>')+'</div>',
  '<button class="primary">Nota kaydet</button>',async f=>{const scope=f.get('scope'),p={title:f.get('title'),body:f.get('body'),type:f.get('type'),tags:tagList(f.get('tags'))};
   if(scope==='global'){const g=await api('memoryGlobal');if(!g.active)await run('global','init');await run('global','add',p)}else await run('proje','add',{...p,scope});setTimeout(back,0)},{kind:'memory',glyph:'brain'});
}

// Araçlar artık ayrı sayfa (ui/tools.js); Hafıza düğmesi oraya geçer.
function openToolsPage(){
 document.querySelector('dialog [data-action=close]')?.click();
 document.querySelector('.nav-bottom [data-page=motors]')?.click();
 setTimeout(()=>document.querySelector('[data-tools-tab=code]')?.click(),0);
}

function openManualSaveModal({ title, text, source, taskId }, toast){
 modal('Yanıtı hafızaya kaydet','<div class="fields">'+label('Başlık','<input name="title" required value="'+esc(title||'Not')+'">')
  +'<div class="mem-row2">'+label('Tür','<select name="type">'+types.map(t=>option(t,t,'Bilgi')).join('')+'</select>')+label('Kapsam','<select name="scope"><option value="proje">Proje</option><option value="oturum">Oturum</option></select>')+label('Etiketler','<input name="tags" placeholder="virgülle ayır">')+'</div>'
  +label('Not','<textarea name="body" rows="7" required>'+esc(text||'')+'</textarea>')+'</div>','<button class="primary">Hafızaya kaydet</button>',
  async f=>{await api('memoryAction',{op:'add',title:f.get('title'),body:f.get('body'),type:f.get('type'),scope:f.get('scope'),tags:tagList(f.get('tags')),source,task:taskId});toast?.('Not proje hafızasına kaydedildi.')});
}

export async function saveReportToMemory(s,payload,toast){
 const res=await api('memorySaveReport',payload);
 if(!res.active){
  toast?.('Proje hafızası kapalı. Önce proje hafızasını başlat.');
  await memoryWindow(s);
  return res;
 }
 if(res.extracted>0){
  if(res.pending>0||res.pendingAdded>0){
   toast?.(res.pendingAdded>0?res.pendingAdded+' öneri onay kutusuna eklendi.':'Bu rapordaki öneriler onay bekliyor.');
   await memoryWindow(s,'pending');
   return res;
  }
  toast?.(res.activeAdded>0?res.activeAdded+' not proje hafızasına eklendi.':'Bu rapordaki notlar zaten proje hafızasında.');
  return res;
 }
 if(res.alreadySaved){
  toast?.('Bu yanıt zaten proje hafızasında.');
  return res;
 }
 openManualSaveModal(res,toast);
 return res;
}

export async function saveReply(s,id,toast){return saveReportToMemory(s,{mode:'chat',messageId:id},toast)}

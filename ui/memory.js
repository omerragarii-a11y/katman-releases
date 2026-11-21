import {esc,btn,icon,label,option,stamp} from './shared.js';
import {graph,bindGraph} from './note-graph.js';
import {modal} from './forms.js';
const api=(op,p)=>window.katman.do(op,p);
const types=['Bilgi','Karar','Ders','Uyarı','Yapılacak','Referans','Desen','Bağlam'];
const tabs={active:'Notlar',pending:'Gelen kutusu',graph:'Hafıza grafiği',archive:'Arşiv',today:'Bugün',tools:'Eklentiler'};
export async function memoryWindow(s,tab='active',query=''){
 const m=await api('memory');
 const mutate=(op,p={})=>api('memoryAction',{op,...p});
 const action=(key,title,glyph='',extra='')=>'<button type="button" class="mini" data-mem="'+key+'" '+extra+'>'+ (glyph?icon(glyph):'')+esc(title)+'</button>';
 const addNote=()=>modal('Hafıza notu','<div class="fields">'+label('Şablon','<select name="type">'+types.map(v=>option(v,v)).join('')+'</select>')+label('Başlık','<input name="title" required maxlength="120">')+label('Not','<textarea name="body" required rows="6"></textarea>')+'</div>','<button class="primary">Nota kaydet</button>',async f=>{await mutate('add',Object.fromEntries(f));setTimeout(()=>memoryWindow(s),0)});
 const showCodeGraph=async id=>{
   const data=await api('memoryGraph',{id});
   const name=id==='graft'?'Graft':'Graphify';
   const render=view=>{
     const content=view==='report'?'<pre class="plugin-graph-report">'+esc(data.report||'Rapor dosyası oluşturulmadı.')+'</pre>':graph([],data);
     modal(name+' · Kod indeksi','<nav class="mem-tabs">'+action('codeGraph','Grafik','network')+action('codeReport','Rapor','file-text')+'</nav>'+content,action('backToTools','Eklentilere dön','arrow-left'),null,{kind:'memory',glyph:'network'});
     const form=document.querySelector('#form');bindGraph(form);
     form.querySelector('[data-mem=codeGraph]').onclick=()=>render('graph');
     form.querySelector('[data-mem=codeReport]').onclick=()=>render('report');
     form.querySelector('[data-mem=backToTools]').onclick=()=>memoryWindow(s,'tools');
   };
   render('graph');
 };
 const list=m.notes.filter(n=>n.status===tab).reverse();
 const buttons=n=>tab==='pending'?action('accept','Kabul et','check')+action('reject','Reddet','x'):tab==='archive'?action('accept','Geri al','rotate-ccw'):action('archiveNote','Arşivle','archive');
 const cards=list.map(n=>'<article class="mem-card" data-note="'+esc(n.id)+'"><small>'+esc(n.type)+' · '+esc(n.source)+' · '+stamp(n.time)+'</small><details><summary>'+esc(n.title)+'</summary><div class="bodytext">'+esc(n.body)+'</div></details><div>'+buttons(n)+'</div></article>').join('');
 let body='';
 if(!m.active)body='<div class="mem-start">'+icon('brain')+'<h3>Bu projenin ortak hafızası</h3><p>Onayladığın notlar tek ajan ve takım görevlerine bağlam sağlar.</p><small>'+esc(s.project)+'/Katman Office</small><p>'+action('init','Proje hafızasını başlat','plus')+'</p></div>';
 else{body='<nav class="mem-tabs">'+Object.entries(tabs).map(([v,n])=>action(v,n+(v==='pending'?' · '+m.notes.filter(n=>n.status==='pending').length:''),'',v===tab?'aria-current="page"':'')).join('')+'</nav>';
 if(['active','pending','archive'].includes(tab))body+='<div class="mem-filter"><input type="search" id="memQuery" placeholder="Başlık veya metin ara" aria-label="Not ara" value="'+esc(query)+'"><select id="memType" aria-label="Not türü">'+option('','Tüm türler')+types.map(t=>option(t,t)).join('')+'</select></div><div class="mem-list">'+(cards||'<p class="info-text">Bu bölümde kayıt yok.</p>')+'</div>';
 if(tab==='today'){const today=new Date().toDateString(),pending=s.decisions.filter(d=>d.status==='Yanıt bekleniyor');body+='<h3>Yanıt bekleyen kararlar</h3>'+(pending.map(d=>btn('answer',esc(d.title),'reply','listbtn','data-id="'+esc(d.id)+'"')).join('')||'<p>Bekleyen soru yok.</p>')+'<h3>Bugünkü teslimler</h3>'+(s.reports.filter(r=>new Date(r.time).toDateString()===today).map(r=>btn('report',esc(r.title),'file-text','listbtn','data-id="'+esc(r.id)+'"')).join('')||'<p>Bugün teslim yok.</p>')}
 if(tab==='graph')body+=graph(m.notes.filter(n=>n.status==='active'));
 if(tab==='active')body+='<div class="mem-card"><small class="plugin-location">Katman Office/hafiza/index.json · MEMORY.md</small>'+action('showFolder','Hafıza klasörünü aç','folder-open')+'</div>';
 if(tab==='tools'){const plugins=await api('memoryPlugins');body+='<div class="mem-card"><b>MCP bağlantıları</b><small>Codex, Claude Code ve OpenCode için proje sunucuları</small>'+action('mcpAdd','HTTPS sunucusu ekle','plus')+(s.memoryMcp||[]).map(x=>'<p>'+esc(x.name)+' '+action('mcpRemove','Kaldır','','data-server="'+esc(x.name)+'"')+'</p>').join('')+'</div>';body+='<div class="mem-list">'+plugins.map(t=>'<article class="mem-card" data-tool="'+esc(t.id)+'"><b>'+esc(t.id)+'</b><small>'+ (t.linked?'Projeye bağlı':t.available?'Bilgisayarda bulundu':'Kurulum gerekli')+(t.last?' · '+stamp(t.last):'')+'</small><small class="plugin-location">'+esc(t.dir)+'</small>'+(t.artifact?'<small class="plugin-location">'+esc(t.artifact)+'</small>':'')+'<div>'+(t.linked?t.id==='rtk'?'<small>RTK komutuyla çağrıldığında terminal çıktısını kısaltır.</small>':action('index',t.busy?'Çalışıyor':'Şimdi indeksle','refresh-cw')+' '+action('toggleIndex',t.auto?'Otomatik açık':'Otomatik kapalı'):action('install',t.available?'Projeye bağla':'Kur'))+(t.linked?' '+action('showFolder','Klasörü aç','folder-open')+' '+action('unlink','Devre dışı bırak','unlink'):'')+(t.linked&&t.hasGraph?' '+action('showGraph','Kod grafiği ve rapor','network'):'')+'</div>'+(t.error?'<div class="work-error">'+esc(t.error)+'</div>':'')+'</article>').join('')+'</div>'}
 }
 modal('Proje hafızası','<div class="memory-window">'+body+'</div>',m.active?action('auto',m.auto?'Otomatik hafıza açık':'Öneriler onay bekler','settings-2')+action('add','Not ekle','plus'):'',null,{kind:'memory',glyph:'brain'});
 const form=document.querySelector('#form');bindGraph(form);
 const filter=()=>{const q=form.querySelector('#memQuery')?.value.toLocaleLowerCase('tr'),t=form.querySelector('#memType')?.value;form.querySelectorAll('[data-note]').forEach(el=>{const n=list.find(n=>n.id===el.dataset.note);el.hidden=!((!t||n.type===t)&&(n.title+n.body).toLocaleLowerCase('tr').includes(q||''))})};
 form.querySelector('#memQuery')?.addEventListener('input',filter);form.querySelector('#memType')?.addEventListener('change',filter);filter();
 form.addEventListener('click',async e=>{const b=e.target.closest('[data-mem]');if(!b)return;const k=b.dataset.mem;b.disabled=true;try{if(k in tabs)return await memoryWindow(s,k);if(k==='showFolder')return await api('memoryFolder',{id:b.closest('[data-tool]')?.dataset.tool});if(k==='showGraph')return await showCodeGraph(b.closest('[data-tool]').dataset.tool);if(k==='mcpAdd')return modal('Proje MCP bağlantısı','<div class="fields">'+label('Sunucu adı','<input name="name" required pattern="[A-Za-z][A-Za-z0-9_-]*">')+label('HTTPS MCP adresi','<input type="url" name="url" required>')+'</div>','<button class="primary">Bağla</button>',async f=>{await api('memoryMcp',Object.fromEntries(f));setTimeout(async()=>memoryWindow(await api('state'),'tools'),0)});if(k==='mcpRemove'){await api('memoryMcp',{remove:true,name:b.dataset.server});return memoryWindow(await api('state'),'tools')}if(k==='add')return addNote();if(k==='init')await mutate('init');else if(k==='auto')await mutate('auto',{value:!m.auto});else if(['index','toggleIndex','install','unlink'].includes(k)){const id=b.closest('[data-tool]').dataset.tool;b.textContent='İşleniyor…';await api('memoryTool',{id,mode:k==='toggleIndex'?'auto':k,value:!m.plugins[id]?.auto&&b.dataset.enabled!=='yes'&&!(s.autoIndexes||[]).includes(id)});s=await api('state')}else await mutate('status',{id:b.closest('[data-note]').dataset.note,value:{accept:'active',reject:'rejected',archiveNote:'archive'}[k]});await memoryWindow(s,tab)}catch(err){form.querySelector('.form-error').textContent=err.message}finally{b.disabled=false}});
}
export async function saveReply(s,id){const msg=s.messages.find(m=>m.id===id);if(!msg)return;
 modal('Yanıtı hafızaya kaydet','<div class="fields">'+label('Başlık','<input name="title" required value="'+esc(s.tasks.find(t=>t.id===msg.task)?.title||'Not')+'">')+label('Not','<textarea name="body" rows="7" required>'+esc(msg.text)+'</textarea>')+'<small>İlk kayıtta proje hafızası başlatılır.</small></div>','<button class="primary">Hafızaya kaydet</button>',async f=>{await api('memoryAction',{op:'init'});await api('memoryAction',{op:'add',...Object.fromEntries(f),source:s.agents.find(a=>a.id===msg.who)?.name,task:msg.task})})}


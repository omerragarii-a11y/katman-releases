// Araçlar page: Motorlar (rendered by app.js), Kod araçları and MCP sunucuları tabs.
import {esc,icon,btn,label,stamp,registry} from './shared.js';
import {modal} from './forms.js';
import {graph,bindGraph} from './note-graph.js';

const TABS={engines:'Motorlar',code:'Kod araçları',mcp:'MCP sunucuları'};
const NAMES={rtk:'RTK',graft:'Graft',codegraph:'CodeGraph','codebase-memory-mcp':'Codebase Memory MCP',graphify:'Graphify'};
const ABOUT={rtk:'Terminal çıktısını kısaltır, token tasarrufu sağlar.',graft:'Kod bağlantı grafiği ve INDEX raporu üretir.',codegraph:'Sembol ve çağrı yolu indeksi; MCP sunucusu olarak çalışır.','codebase-memory-mcp':'Depo yapısı ve ilişkiler için MCP sunucusu.',graphify:'Kodu bilgi grafiğine dönüştürür, rapor üretir.'};
const POLL_MS=1500;
let tab='engines',plugins=null,loading=false,pollTimer=0,ctx={};

export const toolsTab=()=>tab;
const act=(op,text,ico,extra='',cls='mini')=>btn('',text,ico,cls,'data-tools="'+op+'" '+extra).replace(' data-action=""','');
const chip=(text,kind='')=>'<span class="badge tool-chip '+kind+'">'+esc(text)+'</span>';

export function initTools(c){ctx=c;document.addEventListener('click',onClick)}
export function toolTabs(){
 return '<nav class="page-seg tools-tabs" role="tablist">'+Object.entries(TABS).map(([k,v])=>'<button type="button" data-tools-tab="'+k+'" '+(k===tab?'aria-current="page"':'')+'>'+v+'</button>').join('')+'</nav>';
}
export function toolsHeadButton(){
 return tab==='code'?act('detect','Sürümleri yenile','refresh-cw','','')+'':tab==='mcp'?act('mcpRescan','Yeniden tara','refresh-cw','','')+' '+act('mcpAdd','HTTPS sunucusu ekle','plus','','primary'):'';
}
export function toolsBody(s){
 if(tab==='mcp')return mcpView(s);
 if(!plugins){void load();return '<p class="info-text tools-loading">Araçlar algılanıyor…</p>'}
 return '<div class="grid-cards tools-grid">'+plugins.map(toolCard).join('')+'</div>';
}

function statusChips(t){
 const out=[t.available?chip('Kurulu · '+(t.source==='global'?'global':'proje'),'tint'):chip('Eksik','warn')];
 if(t.available)out.push(t.linked?chip('Bağlı','tint'):chip('Bağlı değil'));
 if(t.version)out.push(chip('v'+t.version));
 if(t.latest)out.push(t.update?chip('Güncelleme var · v'+t.latest,'hot'):chip('Güncel','tint'));
 if(t.last)out.push(chip('Son indeks · '+stamp(t.last)));
 if(t.error)out.push(chip('Hata','warn'));
 return '<div class="row tool-chips">'+out.join('')+'</div>';
}
function toolActions(t){
 const id='data-id="'+esc(t.id)+'"',b=[];
 if(t.busy)return '<div class="tool-progress"><span class="spin">'+icon('refresh-cw')+'</span><small>'+esc(t.busy==='index'?'İndeksleniyor':'Kuruluyor')+(t.stage?' · '+esc(t.stage):'')+'</small>'+act('cancel','İptal','x',id)+'</div>';
 if(!t.available)b.push(act('install','Projeye kur','download',id,'mini primary'));
 else if(!t.linked)b.push(act('install','Projeye bağla','plus',id,'mini primary'));
 else{
  if(t.id!=='rtk')b.push(act('index',t.last?'Yeniden indeksle':'İndeksle','refresh-cw',id),act('auto',t.auto?'Otomatik açık':'Otomatik kapalı','',id+' aria-pressed="'+!!t.auto+'"'));
  if(t.hasGraph)b.push(act('graph','Grafik ve rapor','network',id));
  b.push(act('folder','Klasörü aç','folder-open',id),act('unlink','Devre dışı bırak','unlink',id));
 }
 if(t.available)b.push(act('check','Güncellemeyi denetle','download',id));
 if(t.update&&t.source==='proje')b.push(act('update','Güncelle','download',id,'mini primary'));
 return '<div class="row tool-actions">'+b.join(' ')+'</div>';
}
const copyLine=(text,title='Kopyala')=>'<div class="tool-cmd"><code>'+esc(text)+'</code>'+act('copy',title,'copy','data-copy="'+esc(text)+'"')+'</div>';
function toolCard(t){
 return '<article class="panel card tool-card" data-tool="'+esc(t.id)+'"><div class="cardtop"><div class="square">'+icon(t.id==='rtk'?'cpu':'network')+'</div><div class="grow"><h2>'+esc(NAMES[t.id]||t.id)+'</h2><small>'+esc(ABOUT[t.id]||'')+'</small></div></div>'
  +statusChips(t)
  +(t.path?'<small class="plugin-location mono" title="'+esc(t.path)+'">'+esc(t.path)+'</small>':'')
  +(t.update&&t.source==='global'?'<div class="tagline">GÜNCELLEME KOMUTU</div><small>Katman global kurulumu değiştirmez. Komutu kendi terminalinde çalıştır.</small>'+copyLine(t.updateCommand):'')
  +(t.mcp?.length?'<details class="tool-mcp"><summary>MCP olarak bağla</summary><small>Katman CLI ayar dosyalarına yazmaz. Komutu kopyalayıp çalıştır.</small>'+t.mcp.map(m=>'<div class="tagline">'+esc(m.cli)+'</div>'+copyLine(m.command)).join('')+'</details>':'')
  +toolActions(t)
  +(t.error?'<div class="work-error">'+esc(t.error)+'</div>':'')+'</article>';
}
function mcpView(s){
 const own=s.memoryMcp||[];
 const katman='<article class="panel card"><div class="cardtop"><div class="square">'+icon('plus')+'</div><h2 class="grow">Katman proje sunucuları</h2></div><small>Görev çalışırken Codex, Claude Code ve OpenCode\'a eklenir.</small>'
  +(own.length?own.map(x=>'<div class="row tool-mcp-row"><b>'+esc(x.name)+'</b><small class="mono grow">'+esc(x.url||'')+'</small>'+act('mcpRemove','Kaldır','x','data-name="'+esc(x.name)+'"')+'</div>').join(''):'<p class="info-text">Henüz sunucu yok.</p>')+'</article>';
 const engines=Object.entries(registry).map(([k,r])=>{const list=s.engines?.[k]?.mcp||[];
  return '<article class="panel card"><div class="cardtop"><h2 class="grow">'+esc(r.name)+'</h2>'+chip(list.length+' MCP')+'</div><small>'+esc(r.name)+' ayarlarında kayıtlı (salt okuma).</small><div class="row tool-chips">'+(list.length?list.map(n=>chip(n)).join(''):'<small>Kayıtlı sunucu yok.</small>')+'</div></article>'}).join('');
 return '<div class="grid-cards">'+katman+engines+'</div>';
}

async function load(detect=false){
 if(loading)return;loading=true;
 try{if(detect||!plugins)await ctx.api('memoryToolsDetect',{force:detect});plugins=await ctx.api('memoryPlugins')}
 catch(e){ctx.toast?.(ctx.errorMsg?ctx.errorMsg(e):e.message)}
 finally{loading=false;schedulePoll();ctx.rerender?.()}
}
// While a job runs, poll so the stage text and final state show up.
function schedulePoll(){
 clearTimeout(pollTimer);
 if(plugins?.some(t=>t.busy)&&tab==='code')pollTimer=setTimeout(()=>load(),POLL_MS);
}

async function showGraph(id){
 const data=await ctx.api('memoryGraph',{id}),name=NAMES[id]||id;
 const render=view=>{
  const content=view==='report'?'<pre class="plugin-graph-report">'+esc(data.report||'Rapor dosyası oluşturulmadı.')+'</pre>':graph([],data);
  modal(name+' · Kod indeksi','<nav class="mem-tabs"><button type="button" class="mem-tab" data-view="graph" '+(view==='graph'?'aria-current="page"':'')+'>Grafik</button><button type="button" class="mem-tab" data-view="report" '+(view==='report'?'aria-current="page"':'')+'>Rapor</button></nav>'+content,'',null,{kind:'memory',glyph:'network'});
  const form=document.querySelector('#form');bindGraph(form);
  form.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>render(b.dataset.view));
 };
 render('graph');
}
function addMcp(){
 modal('Proje MCP bağlantısı','<div class="fields">'+label('Sunucu adı','<input name="name" required pattern="[A-Za-z][A-Za-z0-9_-]*">')+label('HTTPS MCP adresi','<input type="url" name="url" required>')+'</div>','<button class="primary">Bağla</button>',async f=>{await ctx.api('memoryMcp',Object.fromEntries(f));ctx.toast?.('MCP sunucusu eklendi.')});
}

async function onClick(e){
 const t=e.target.closest('[data-tools-tab]');
 if(t){tab=t.dataset.toolsTab;if(tab==='code')schedulePoll();return ctx.rerender?.()}
 const b=e.target.closest('[data-tools]');if(!b)return;
 const op=b.dataset.tools,id=b.dataset.id;
 try{
  if(op==='copy'){await navigator.clipboard.writeText(b.dataset.copy);return ctx.toast?.('Komut kopyalandı.')}
  if(op==='detect'){plugins=null;ctx.rerender?.();return await load(true)}
  if(op==='mcpRescan'){b.disabled=true;await ctx.api('rescanCapabilities',{});ctx.toast?.('Yetenekler, eklentiler ve MCP sunucuları yeniden tarandı.');return ctx.rerender?.()}
  if(op==='mcpAdd')return addMcp();
  if(op==='mcpRemove')return await ctx.api('memoryMcp',{remove:true,name:b.dataset.name});
  if(op==='graph')return await showGraph(id);
  if(op==='folder')return await ctx.api('memoryFolder',{id});
  b.disabled=true;
  if(op==='auto'){const cur=plugins?.find(x=>x.id===id);await ctx.api('memoryTool',{id,mode:'auto',value:!cur?.auto});return await load()}
  if(op==='check'){const r=await ctx.api('memoryTool',{id,mode:'check'});ctx.toast?.(r.update?'Güncelleme var: v'+r.latest:'Güncel: v'+(r.version||r.latest));return await load()}
  if(['install','update','index'].includes(op)){
   const job=ctx.api('memoryTool',{id,mode:op});
   setTimeout(()=>load(),200); // pick up the busy state right away
   await job;ctx.toast?.(op==='index'?'İndeks tamamlandı.':'Araç hazır.');return await load();
  }
  if(op==='cancel'||op==='unlink'){await ctx.api('memoryTool',{id,mode:op});return await load()}
 }catch(err){ctx.toast?.(ctx.errorMsg?ctx.errorMsg(err):err.message);await load()}
 finally{b.disabled=false}
}

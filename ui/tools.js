// Araçlar page: Motorlar (rendered by app.js), Kod araçları and MCP sunucuları tabs.
import {esc,icon,btn,label,stamp,registry} from './shared.js';
import {modal} from './forms.js';
import {graph,bindGraph} from './note-graph.js';
import {advancedHeadButton,renderAdvancedTab,handleAdvancedClick,handleAdvancedChange,resetAdvancedState} from './advanced-settings-tabs.js';
import {activityView,setActivityView} from './composer.js';
import {renderAppearanceSettingsHtml,mountAppearancePreview,loadFlowPrefs,saveFlowPrefs,resetFlowPrefs,FLOW_MOTION_STYLES} from './flow-motion.js';
import {applyThemePreview,previewTheme,renderThemeSettings,resetThemePreview} from './theme-settings.js';

const TABS={engines:'Motorlar',settings:'Ayarlar',theme:'Tema',code:'Kod araçları',mcp:'MCP sunucuları',accounts:'Hesaplar',routines:'Rutinler',skills:'Beceri senkronu',teamopt:'Ekip optimizasyon',cua:'CUA kapısı'};
const ADV_TABS=new Set(['accounts','routines','skills','teamopt','cua']);
const ZOOM_PRESETS=[80,90,100,110,120,130,140,150];
const clampZoom=v=>{const n=Number(v ?? 100);return Number.isFinite(n)?Math.max(80,Math.min(150,Math.round(n))):100};
const NAMES={
 rtk:'RTK',
 graft:'Graft',
 codegraph:'CodeGraph',
 'codebase-memory-mcp':'Codebase Memory MCP',
 graphify:'Graphify',
 caveman:'Caveman (JuliusBrussee)',
 'token-optimizer':'Token Optimizer',
 'claude-token-efficient':'Claude Token Efficient (drona23)'
};
const ABOUT={
 rtk:'Terminal çıktısını kısaltır, token tasarrufu sağlar.',
 graft:'Kod bağlantı grafiği ve INDEX raporu üretir.',
 codegraph:'Sembol ve çağrı yolu indeksi; MCP sunucusu olarak çalışır.',
 'codebase-memory-mcp':'Depo yapısı ve ilişkiler için MCP sunucusu.',
 graphify:'Kodu bilgi grafiğine dönüştürür, rapor üretir.',
 caveman:'Ultra sıkıştırılmış yanıtlarla %65–75 token tasarrufu sağlar (Claude, Codex, Antigravity, OpenCode).',
 'token-optimizer':'Model yönlendirme, okuma akışı ve bağlam/token optimizasyon kuralları (tüm motorlarda çalışır).',
 'claude-token-efficient':'drona23/claude-token-efficient reposundan doğrudan gelen sıfır dolgu / yüksek verimli CLAUDE.md kural seti.'
};
const TOOL_ICONS={
 rtk:'cpu',
 caveman:'zap',
 'token-optimizer':'sliders-horizontal',
 'claude-token-efficient':'gauge'
};
const ENGINE_SHORT={claude:'Claude',codex:'Codex',gemini:'Antigravity',opencode:'OpenCode'};
const POLL_MS=900;
let tab='engines',plugins=null,projectScan=null,lastProject='',loading=false,pollTimer=0,ctx={},lastState=null,previewCtrl=null;

export function afterToolsRender(){
 previewCtrl?.dispose?.();
 previewCtrl=null;
 {
  const box=typeof document!=='undefined'?document.querySelector('#flowPreviewBox'):null;
  if(box)previewCtrl=mountAppearancePreview(box);
 }
}
const pendingJobs=new Map();

export const toolsTab=()=>tab;
const act=(op,text,ico,extra='',cls='mini')=>btn('',text,ico,cls,'data-tools="'+op+'" '+extra).replace(' data-action=""','');
const chip=(text,kind='')=>'<span class="badge tool-chip '+kind+'">'+esc(text)+'</span>';

export function initTools(c){ctx=c;document.addEventListener('click',onClick);document.addEventListener('change',onChange)}
export function toolTabs(){
 return '<nav class="page-seg tools-tabs" role="tablist">'+Object.entries(TABS).map(([k,v])=>'<button type="button" data-tools-tab="'+k+'" '+(k===tab?'aria-current="page"':'')+'>'+v+'</button>').join('')+'</nav>';
}
export function toolsHeadButton(){
 if(ADV_TABS.has(tab))return advancedHeadButton(tab);
 if(tab==='settings'){
  const cur=clampZoom(lastState?.uiZoom);
  return act('zoomReset','Varsayılana dön (%100)','rotate-ccw',cur===100?'disabled':'','mini');
 }
 if(tab==='code'){
  const updCount=(plugins||[]).filter(t=>t.update&&t.available).length;
  return act('bulkUpdate',updCount?`Toplu güncelle (${updCount})`:'Toplu güncelle','download','',updCount?'mini primary':'mini')
   +' '+act('bulkIndex','Toplu indeksle','layers','','mini')
   +' '+act('unifyScan','Tara ve birleştir','git-merge','',projectScan?.totalActions?'mini primary':'mini')
   +' '+act('verifyAll','Tümünü denetle','shield-check','','mini')
   +' '+act('detect','Sürümleri yenile','refresh-cw','','mini');
 }
 return tab==='mcp'
  ? act('mcpRescan','Yeniden tara','refresh-cw','','')+' '+act('mcpAdd','HTTPS sunucusu ekle','plus','','primary')
  : '';
}
function scanBannerHtml(){
 if(!projectScan||!projectScan.totalActions)return '';
 const parts=[];
 if(projectScan.externalMemories?.some(m=>!m.alreadyMerged)){
  const cnt=projectScan.externalMemories.filter(m=>!m.alreadyMerged).length;
  parts.push(`${cnt} harici hafıza havuzu`);
 }
 if(projectScan.existingIndexes?.some(x=>!x.linked)){
  const list=projectScan.existingIndexes.filter(x=>!x.linked).map(x=>x.rel).join(', ');
  parts.push(`mevcut indeks (${list})`);
 }
 if(projectScan.linkableGlobal?.length){
  parts.push(`${projectScan.linkableGlobal.length} global kurulu araç`);
 }
 if(projectScan.duplicateTools?.length){
  parts.push(`${projectScan.duplicateTools.length} çift kurulum`);
 }
 if(!parts.length)return '';
 return `<section class="panel tool-unify-banner" role="region" aria-label="Proje tarama önerisi">
  <div class="tool-unify-ico">${icon('git-merge')}</div>
  <div class="tool-unify-copy">
   <strong>Bu projede önceden kurulmuş araç veya hafıza tespit edildi</strong>
   <small>Üst üste ikinci kurulum yapmak yerine tek kaynağa birleştirebilirsin: <b>${esc(parts.join(' · '))}</b></small>
  </div>
  <div class="tool-unify-acts">${act('unifyScan','İncele ve tekilleştir','sparkles','','mini primary')}</div>
 </section>`;
}
export function settingsView(s,{inWizard=false}={}){
 lastState=s||lastState;
 const font=typeof localStorage==='undefined'?'system':(localStorage.getItem('katman.interfaceFont')||'system');
 const zoom=clampZoom(s?.uiZoom);
 const presets=ZOOM_PRESETS.map(v=>`<button type="button" class="settings-zoom-chip${zoom===v?' active':''}" data-tools="zoomPreset" data-zoom="${v}" aria-pressed="${zoom===v}">%${v}</button>`).join('');
 return `<div class="settings-page-wrap">
  ${s?.setup && !inWizard ? `<section class="panel settings-zoom-card"><header class="settings-zoom-head"><div class="settings-zoom-title"><span class="settings-zoom-ico">${icon('settings')}</span><div><h2>Kurulum sihirbazı</h2><p>Motorlarını, kaynak kontrolünü ve görünümünü adım adım yeniden ayarla.</p></div></div><button type="button" class="mini" data-action="setupReopen">${icon('arrow-right')}Kurulum sihirbazını aç</button></header></section>` : ''}
  <section class="panel settings-zoom-card" aria-label="Ekran yakınlaştırma ayarları">
   <header class="settings-zoom-head">
    <div class="settings-zoom-title">
     <span class="settings-zoom-ico">${icon('sliders-horizontal')}</span>
     <div>
      <h2>Ekran Yakınlaştırması</h2>
      <p>Yazıları ve panelleri ekranına göre %80 ile %150 arasında ölçekle.</p>
     </div>
    </div>
    <div class="settings-zoom-readout">
     <span class="settings-zoom-value mono" id="settingsZoomValue">%${zoom}</span>
     <small>${zoom===100?'Varsayılan':zoom<100?'Kompakt':`+%${zoom-100} yakın`}</small>
    </div>
   </header>
   <div class="settings-zoom-controls">
    <button type="button" class="mini settings-zoom-step" data-tools="zoomStep" data-delta="-10" ${zoom<=80?'disabled':''} title="Uzaklaştır (−%10, en düşük %80)">${icon('minus')}<span>%10</span></button>
    <div class="settings-zoom-slider-wrap">
     <input type="range" id="settingsZoomRange" class="settings-zoom-slider" data-tools-zoom-range min="80" max="150" step="5" value="${zoom}" aria-label="Ekran yakınlaştırma yüzdesi">
     <div class="settings-zoom-ticks">${ZOOM_PRESETS.map(value=>`<span>%${value}</span>`).join('')}</div>
    </div>
    <button type="button" class="mini settings-zoom-step" data-tools="zoomStep" data-delta="10" ${zoom>=150?'disabled':''} title="Yakınlaştır (+%10, en fazla %150)">${icon('plus')}<span>%10</span></button>
   </div>
   <div class="settings-zoom-presets" role="group" aria-label="Hızlı yakınlaştırma seçenekleri">
    <span class="settings-zoom-presets-lbl">Hızlı seçim</span>
    <div class="settings-zoom-preset-list">${presets}</div>
   </div>
   <div class="settings-zoom-foot">
    <small>${icon('info')}Ekran ölçeği pencere yeniden açıldığında korunur. <code>Ctrl +</code> / <code>Ctrl −</code> / <code>Ctrl 0</code></small>
   </div>
  </section>
  <section class="panel settings-zoom-card"><label class="field">Arayüz yazı tipi<select data-interface-font>${[['system','Sistem'],['segoe','Segoe UI'],['syne','Syne']].map(([value,title])=>`<option value="${value}" ${font===value?'selected':''}>${title}</option>`).join('')}</select></label><p class="interface-font-preview">Katman · Ajan takımın hazır</p></section>
  ${renderAppearanceSettingsHtml({prefs:loadFlowPrefs(),currentActivityView:activityView()})}
 </div>`;
}

export function toolsBody(s){
 lastState=s||lastState;
 if(s?.project&&s.project!==lastProject){lastProject=s.project;plugins=null;projectScan=null;resetAdvancedState()}
 if(tab==='settings')return settingsView(s);
 if(tab==='theme')return renderThemeSettings();
 if(ADV_TABS.has(tab))return renderAdvancedTab(tab,s,ctx);
 if(tab==='mcp')return mcpView(s);
 if(!plugins){void load();return '<p class="info-text tools-loading">Araçlar algılanıyor…</p>'}
 return scanBannerHtml()+'<div class="grid-cards tools-grid">'+plugins.map(toolCard).join('')+'</div>';
}

function engineChips(t){
 const map=t.engines||{};
 return '<div class="row tool-engine-chips" title="Motor bazlı global kurulum durumu">'+Object.entries(ENGINE_SHORT).map(([k,lbl])=>{
  const on=Boolean(map[k]);
  return `<span class="tool-eng-pill${on?' is-on':''}">${on?'✓ ':''}${esc(lbl)}</span>`;
 }).join('')+'</div>';
}
function statusChips(t){
 const out=[t.available?chip(t.duplicateInstall?'Çift kurulum · global + proje':'Kurulu · '+(t.source==='global'?'global':'proje'),t.duplicateInstall?'hot':'tint'):chip('Eksik','warn')];
 if(t.available)out.push(t.linked?chip('Projede aktif','tint'):chip('Projeye bağlı değil'));
 if(t.existingIndex)out.push(chip('Mevcut indeks · '+t.existingIndex,'tint'));
 if(t.version)out.push(chip(t.version.startsWith('v')||!/^\d/.test(t.version)?t.version:'v'+t.version));
 if(t.latest)out.push(t.update?chip('Güncelleme var · v'+t.latest,'hot'):chip('Güncel','tint'));
 if(t.last)out.push(chip('Son indeks · '+stamp(t.last)));
 if(t.summary?.nodes)out.push(chip(t.summary.nodes.toLocaleString('tr-TR')+' düğüm · '+(t.summary.edges||0).toLocaleString('tr-TR')+' bağ','tint'));
 if(t.error)out.push(chip('Hata','warn'));
 return '<div class="row tool-chips">'+out.join('')+'</div>'+engineChips(t);
}
function effectiveBusy(t){
 if(t.busy)return {kind:t.busy,stage:t.stage};
 return pendingJobs.get(t.id)||null;
}
function toolActions(t){
 const id='data-id="'+esc(t.id)+'"',b=[];
 const live=effectiveBusy(t);
 if(live){
  const labelText=live.kind==='index'?'İndeksleniyor':live.kind==='upgrade'?'Güncelleniyor':'Kuruluyor';
  return '<div class="tool-progress is-live"><span class="spin">'+icon('refresh-cw')+'</span><div class="tool-progress-copy"><strong>'+esc(labelText)+'</strong><small>'+esc(live.stage||'İşlem başlatılıyor…')+'</small></div>'+act('cancel','İptal','x',id)+'</div>';
 }
 if(!t.available){
  b.push(act('installMenu','Kur…','download',id,'mini primary'));
 }else if(!t.linked){
  b.push(act('install','Projeye bağla','plus',id,'mini primary'));
  b.push(act('installMenu','Global / Proje kur','download',id));
 }else{
  if(t.indexable!==false)b.push(act('index',t.last?'Yeniden indeksle':'İndeksle','refresh-cw',id),act('auto',t.auto?'Otomatik açık':'Otomatik kapalı','',id+' aria-pressed="'+!!t.auto+'"'));
  if(t.hasGraph)b.push(act('graph','Grafik ve rapor','network',id));
  b.push(act('installMenu','Global / Proje kur','download',id));
  b.push(act('folder','Klasörü aç','folder-open',id),act('unlink','Devre dışı bırak','unlink',id));
 }
 b.push(act('verify','Denetle','shield-check',id));
 if(t.available&&t.update)b.push(act('upgrade','Güncelle'+(t.latest?' · v'+t.latest:''),'download',id,'mini primary'));
 else if(t.available)b.push(act('check','Güncellemeyi denetle','download',id));
 return '<div class="row tool-actions">'+b.join(' ')+'</div>';
}
const copyLine=(text,title='Kopyala')=>'<div class="tool-cmd"><code>'+esc(text)+'</code>'+act('copy',title,'copy','data-copy="'+esc(text)+'"')+'</div>';
function toolCard(t){
 const live=effectiveBusy(t);
 const cornerBadge=t.available&&t.update
  ? `<span class="tool-ver-pill is-update" title="Yeni sürüm mevcut: v${esc(t.latest)}">Yeni sürüm · v${esc(t.latest)}</span>`
  : (t.available&&t.checkedAt
   ? '<span class="tool-ver-pill is-ok" title="Sürüm güncel">✓ Güncel</span>'
   : '');
 return '<article class="panel card tool-card'+(live?' is-installing':'')+(t.update?' has-update':'')+'" data-tool="'+esc(t.id)+'"><div class="cardtop"><div class="square">'+icon(TOOL_ICONS[t.id]||'network')+'</div><div class="grow"><h2>'+esc(NAMES[t.id]||t.id)+'</h2><small>'+esc(ABOUT[t.id]||'')+'</small></div>'+cornerBadge+'</div>'
  +statusChips(t)
  +(t.path?'<small class="plugin-location mono" title="'+esc(t.path)+'">'+esc(t.path)+'</small>':'')
  +(t.update&&t.source==='global'&&t.updateCommand?'<details class="tool-mcp"><summary>Elle güncelleme komutu</summary>'+copyLine(t.updateCommand)+'</details>':'')
  +(t.mcp?.length?'<details class="tool-mcp"><summary>MCP / CLI bağlama komutları</summary><small>İstersen elle terminalde de çalıştırabilirsin.</small>'+t.mcp.map(m=>'<div class="tagline">'+esc(m.cli)+'</div>'+copyLine(m.command)).join('')+'</details>':'')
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
 try{
  if(detect||!plugins)await ctx.api('memoryToolsDetect',{force:detect});
  const [listRes,scanRes]=await Promise.all([ctx.api('memoryPlugins'),ctx.api('memoryToolsScan').catch(()=>null)]);
  plugins=listRes;
  if(scanRes)projectScan=scanRes;
 }
 catch(e){ctx.toast?.(ctx.errorMsg?ctx.errorMsg(e):e.message)}
 finally{loading=false;schedulePoll();ctx.rerender?.()}
}
function schedulePoll(){
 clearTimeout(pollTimer);
 if((plugins?.some(t=>t.busy)||pendingJobs.size)&&tab==='code')pollTimer=setTimeout(()=>load(),POLL_MS);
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

function renderVerifyResult(res){
 const badge=(st)=>st==='ok'?'<span class="badge tool-chip tint">✓ Çalışıyor</span>':st==='warn'?'<span class="badge tool-chip hot">⚠ Kısmi</span>':'<span class="badge tool-chip warn">✗ Kurulu değil</span>';
 let html='<div class="fields tool-verify-body">';
 if(res.project){
  html+=`<section class="tool-verify-sec">
    <div class="tool-verify-head"><strong>${icon('folder-open')}Proje bazlı denetim</strong>${badge(res.project.status)}</div>
    <div class="tool-verify-checks">${res.project.checks.map(c=>`<div class="tool-verify-row${c.ok?' is-ok':' is-fail'}">
      <span class="tv-ico">${c.ok?'✓':'✗'}</span>
      <div class="tv-copy"><b>${esc(c.label)}</b><small>${esc(c.detail||'')}</small>${c.path?`<code class="mono">${esc(c.path)}</code>`:''}</div>
    </div>`).join('')}</div>
  </section>`;
 }
 if(res.global){
  html+=`<section class="tool-verify-sec">
    <div class="tool-verify-head"><strong>${icon('globe')}Global denetim</strong>${badge(res.global.status)}</div>
    <div class="tool-verify-checks">${res.global.checks.map(c=>`<div class="tool-verify-row${c.ok?' is-ok':' is-fail'}">
      <span class="tv-ico">${c.ok?'✓':'✗'}</span>
      <div class="tv-copy"><b>${esc(c.label)}</b><small>${esc(c.detail||'')}</small>${c.path?`<code class="mono">${esc(c.path)}</code>`:''}</div>
    </div>`).join('')}</div>
    <div class="tagline">MOTOR BAZLI GLOBAL DURUM (${res.global.engOnCount}/4)</div>
    <div class="tool-verify-engines">${res.global.engines.map(e=>`<div class="tool-verify-eng${e.ok?' is-ok':''}">
      <span class="tv-ico">${e.ok?'✓':'—'}</span>
      <div class="tv-copy"><b>${esc(e.name)}</b><small>${esc(e.detail)}</small>${e.ok&&e.path?`<code class="mono">${esc(e.path)}</code>`:''}</div>
    </div>`).join('')}</div>
  </section>`;
 }
 html+='</div>';
 return html;
}

async function openVerifyModal(toolId){
 const name=NAMES[toolId]||toolId;
 let activeScope='both';
 modal(name+' · Bağlantı ve çalışma denetimi',
  `<div class="fields">
    <div class="tool-verify-tabs" role="group" aria-label="Denetim kapsamı">
      <button type="button" class="mini primary" data-verify-scope="both">${icon('shield-check')}İkisini de denetle</button>
      <button type="button" class="mini" data-verify-scope="project">${icon('folder-open')}Proje bazlı denetle</button>
      <button type="button" class="mini" data-verify-scope="global">${icon('globe')}Global denetle</button>
    </div>
    <div id="toolVerifyOut"><div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>Denetleniyor…</strong><small>Dosyalar, motor bağlantıları ve canlı sürüm yanıtı test ediliyor</small></div></div></div>
  </div>`,
  btn('close','Kapat','','mini'),
  null,{glyph:'shield-check',kind:'tool-verify'});

 const runCheck=async scope=>{
  activeScope=scope;
  const form=document.querySelector('#form'),out=document.querySelector('#toolVerifyOut');
  form?.querySelectorAll('[data-verify-scope]').forEach(b=>b.classList.toggle('primary',b.dataset.verifyScope===scope));
  if(out)out.innerHTML=`<div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>Denetleniyor…</strong><small>${scope==='project'?'Proje bazlı kontrol çalışıyor…':scope==='global'?'Global kurulum ve 4 motor kontrol ediliyor…':'Proje ve global kurulumlar test ediliyor…'}</small></div></div>`;
  try{
   const res=await ctx.api('memoryToolVerify',{id:toolId,scope});
   if(out&&out.isConnected)out.innerHTML=renderVerifyResult(res);
  }catch(err){
   if(out&&out.isConnected)out.innerHTML=`<div class="work-error">${esc(ctx.errorMsg?ctx.errorMsg(err):err.message)}</div>`;
  }
 };
 document.querySelector('#form')?.querySelectorAll('[data-verify-scope]').forEach(b=>b.onclick=()=>void runCheck(b.dataset.verifyScope));
 void runCheck(activeScope);
}

async function openVerifyAllModal(){
 modal('Tüm kod araçları · Genel denetim',
  `<div class="fields">
    <div class="tool-verify-tabs">
      <button type="button" class="mini primary" data-va-scope="both">Proje + Global</button>
      <button type="button" class="mini" data-va-scope="project">Sadece Proje</button>
      <button type="button" class="mini" data-va-scope="global">Sadece Global</button>
    </div>
    <div id="toolVerifyAllOut"><div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>8 araç denetleniyor…</strong><small>Proje içi ve global kurulumlar canlı test ediliyor</small></div></div></div>
  </div>`,
  btn('close','Kapat','','mini'),
  null,{glyph:'shield-check',kind:'tool-verify'});

 const runAll=async scope=>{
  const form=document.querySelector('#form'),out=document.querySelector('#toolVerifyAllOut');
  form?.querySelectorAll('[data-va-scope]').forEach(b=>b.classList.toggle('primary',b.dataset.vaScope===scope));
  if(out)out.innerHTML=`<div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>8 araç denetleniyor…</strong><small>Lütfen bekle…</small></div></div>`;
  try{
   const data=await ctx.api('memoryToolVerify',{all:true,scope});
   const rows=(data.results||[]).map(r=>{
    const pSt=r.project?r.project.status:null;
    const gSt=r.global?r.global.status:null;
    const pill=(lbl,st)=>st==='ok'?`<span class="badge tool-chip tint">✓ ${lbl}</span>`:st==='warn'?`<span class="badge tool-chip hot">⚠ ${lbl}</span>`:`<span class="badge tool-chip warn">✗ ${lbl}</span>`;
    const engs=r.global?.engines?`<small class="mono">${r.global.engines.filter(e=>e.ok).map(e=>ENGINE_SHORT[e.engine]).join(', ')||'Motor bağlı değil'}</small>`:'';
    return `<div class="tool-va-row"><div class="grow"><b>${esc(NAMES[r.id]||r.id)}</b>${engs}</div><div class="row">${pSt?pill('Proje',pSt):''}${gSt?pill('Global',gSt):''}</div></div>`;
   }).join('');
   if(out&&out.isConnected)out.innerHTML=`<div class="tool-va-list">${rows}</div>`;
  }catch(err){
   if(out&&out.isConnected)out.innerHTML=`<div class="work-error">${esc(ctx.errorMsg?ctx.errorMsg(err):err.message)}</div>`;
  }
 };
 document.querySelector('#form')?.querySelectorAll('[data-va-scope]').forEach(b=>b.onclick=()=>void runAll(b.dataset.vaScope));
 void runAll('both');
}

async function openBulkIndexModal(){
 if(!plugins)await load();
 const indexables=(plugins||[]).filter(t=>t.indexable!==false);
 const rows=indexables.map(t=>{
  const can=Boolean(t.available);
  const sub=!can?'Kurulu değil · önce aracı kur':(t.summary?.nodes?`${t.summary.nodes.toLocaleString('tr-TR')} düğüm · ${(t.summary.edges||0).toLocaleString('tr-TR')} bağ${t.last?' · Son: '+stamp(t.last):''}`:(t.last?'Son indeks: '+stamp(t.last):'Henüz indekslenmedi'));
  return `<label class="tool-install-eng${!can?' is-done':''}">
   <input type="checkbox" name="ids" value="${esc(t.id)}" ${can?'checked':'disabled'}>
   <span class="grow"><b>${esc(NAMES[t.id]||t.id)}</b><small>${esc(sub)}</small></span>
   <span class="tool-eng-pill${t.last?' is-on':''}">${!can?'Eksik':t.last?'Güncelle':'İndeksle'}</span>
  </label>`;
 }).join('');
 const anyReady=indexables.some(t=>t.available);
 modal('Toplu indeksleme',`<div class="fields">
   <p class="info-text">Desteklenen kod grafiği ve sembol araçlarını seçerek tek seferde indeksleyebilirsin. İndeksler doğrudan proje kökünde güncellenir (bağlı olmayan kurulu araçlar otomatik bağlanır).</p>
   <div class="ctm-bulk">
    <span class="ctm-bulk-info">${indexables.filter(t=>t.available).length} / ${indexables.length} araç indekslemeye hazır</span>
    <div class="ctm-bulk-acts">
     <button type="button" class="mini" data-bulk-pick="all">Tümünü seç</button>
     <button type="button" class="mini" data-bulk-pick="none">Temizle</button>
    </div>
   </div>
   <div class="tool-unify-list">${rows}</div>
  </div>`,
  btn('close','Vazgeç','','mini')+(anyReady?'<button type="submit" class="primary">'+icon('layers')+'<span>Seçilenleri indeksle</span></button>':''),
  anyReady?async f=>{
   const ids=f.getAll('ids').map(String);
   if(!ids.length)throw Error('İndekslenecek en az bir araç seç.');
   for(const tid of ids)pendingJobs.set(tid,{kind:'index',stage:'Toplu indeksleme sırada…'});
   ctx.rerender?.();schedulePoll();
   try{
    const res=await ctx.api('memoryToolsBulkIndex',{ids});
    plugins=res.tools||plugins;
    const okCount=(res.results||[]).filter(r=>r.ok).length;
    const failCount=(res.results||[]).filter(r=>!r.ok).length;
    ctx.toast?.(failCount?`${okCount} araç indekslendi, ${failCount} araçta hata oluştu.`:`${okCount} araç başarıyla indekslendi.`);
   }finally{
    for(const tid of ids)pendingJobs.delete(tid);
    await load();
   }
  }:null,{glyph:'layers',kind:'tools'});

 const form=document.querySelector('#form');
 form?.querySelectorAll('[data-bulk-pick]').forEach(b=>{
  b.onclick=()=>{const on=b.dataset.bulkPick==='all';form.querySelectorAll('input[name="ids"]:not(:disabled)').forEach(i=>i.checked=on)};
 });
}

async function openBulkUpdateModal(){
 modal('Toplu güncelleme · Sürüm taraması',`<div class="fields">
   <div id="toolBulkUpdOut"><div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>Güncellemeler taranıyor…</strong><small>Tüm kurulu kod araçlarının son sürümleri kontrol ediliyor</small></div></div></div>
   <div id="toolBulkUpdLive" hidden></div>
  </div>`,
  btn('close','Kapat','','mini')+'<button type="submit" id="toolBulkUpdBtn" class="primary" hidden>'+icon('download')+'<span>Seçilenleri güncelle</span></button>',
  async f=>{
   const ids=f.getAll('ids').map(String);
   if(!ids.length)throw Error('Güncellenecek en az bir araç seç.');
   for(const tid of ids)pendingJobs.set(tid,{kind:'upgrade',stage:'Toplu güncelleme sırada…'});
   const liveHost=document.querySelector('#toolBulkUpdLive'),subBtn=document.querySelector('#toolBulkUpdBtn'),form=document.querySelector('#form');
   if(subBtn)subBtn.innerHTML=`<span class="spin">${icon('refresh-cw')}</span><span>Güncelleniyor…</span>`;
   form?.querySelectorAll('input[name="ids"],[data-bulk-upd-pick]').forEach(el=>el.disabled=true);
   const renderLiveModal=listData=>{
    if(!liveHost||!liveHost.isConnected)return;
    liveHost.hidden=false;
    const byId=new Map((listData||plugins||[]).map(t=>[t.id,t]));
    const active=ids.map(id=>byId.get(id)).find(t=>t?.busy==='upgrade'||t?.busy==='install');
    const stageTxt=active?`${NAMES[active.id]||active.id}: ${active.stage||'Güncelleniyor…'}`:`${ids.map(id=>NAMES[id]||id).join(', ')} güncelleniyor…`;
    liveHost.innerHTML=`<div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>Seçilen araçlar güncelleniyor… (${ids.length} araç)</strong><small>${esc(stageTxt)}</small></div></div>`;
    for(const tid of ids){
     const pill=form?.querySelector(`[data-upd-pill="${tid}"]`);
     const t=byId.get(tid);
     if(pill&&t){
      if(t.busy){pill.className='tool-ver-pill is-update';pill.textContent=t.stage?.includes('sırada')?'Sırada…':'Güncelleniyor…'}
      else if(!t.update){pill.className='tool-ver-pill is-ok';pill.textContent='✓ Güncellendi'}
     }
    }
   };
   renderLiveModal(plugins);
   const modalPoll=setInterval(async()=>{
    try{
     const listRes=await ctx.api('memoryPlugins');
     plugins=listRes;
     renderLiveModal(listRes);
     ctx.rerender?.();
    }catch{}
   },700);
   ctx.rerender?.();schedulePoll();
   try{
    const res=await ctx.api('memoryToolsBulkUpgrade',{ids});
    plugins=res.tools||plugins;
    const okCount=(res.results||[]).filter(r=>r.ok).length;
    const failCount=(res.results||[]).filter(r=>!r.ok).length;
    ctx.toast?.(failCount?`${okCount} araç güncellendi, ${failCount} araçta hata oluştu.`:`${okCount} araç başarıyla güncellendi.`);
   }finally{
    clearInterval(modalPoll);
    for(const tid of ids)pendingJobs.delete(tid);
    await load(true);
   }
  },{glyph:'download',kind:'tools'});

 try{
  const checked=await ctx.api('memoryToolsCheckAll');
  plugins=checked.tools||plugins;
  ctx.rerender?.();
  const out=document.querySelector('#toolBulkUpdOut'),subBtn=document.querySelector('#toolBulkUpdBtn');
  if(!out||!out.isConnected)return;
  const available=(plugins||[]).filter(t=>t.available);
  const updatable=available.filter(t=>t.update);
  const current=available.filter(t=>!t.update);
  const row=(t,isUpd)=>`<label class="tool-install-eng${isUpd?'':' is-done'}">
   <input type="checkbox" name="ids" value="${esc(t.id)}" ${isUpd?'checked':''}>
   <span class="grow"><b>${esc(NAMES[t.id]||t.id)}</b><small class="mono">${esc(t.version||'kurulu')}${isUpd&&t.latest?' → v'+esc(t.latest):t.latest?' · son: v'+esc(t.latest):''} · ${t.source==='global'?'global':'proje'}</small></span>
   <span class="${isUpd?'tool-ver-pill is-update':'tool-ver-pill is-ok'}" data-upd-pill="${esc(t.id)}">${isUpd?'Yeni sürüm':'✓ Güncel'}</span>
  </label>`;
  out.innerHTML=`
   <div class="ctm-bulk">
    <span class="ctm-bulk-info">${updatable.length?`<b>${updatable.length} araç</b> için yeni sürüm bulundu`:'Tüm kurulu araçlar güncel görünüyor'} (${available.length} araç tarandı)</span>
    <div class="ctm-bulk-acts">
     <button type="button" class="mini" data-bulk-upd-pick="updates">Yalnız yeni sürümler</button>
     <button type="button" class="mini" data-bulk-upd-pick="all">Tümü</button>
     <button type="button" class="mini" data-bulk-upd-pick="none">Temizle</button>
    </div>
   </div>
   ${updatable.length?`<div class="tagline">GÜNCELLEME MEVCUT (${updatable.length})</div><div class="tool-unify-list">${updatable.map(t=>row(t,true)).join('')}</div>`:''}
   ${current.length?`<div class="tagline">GÜNCEL ARAÇLAR (${current.length})</div><div class="tool-unify-list">${current.map(t=>row(t,false)).join('')}</div>`:''}`;
  if(subBtn)subBtn.hidden=!available.length;
  const form=document.querySelector('#form');
  const syncBtn=()=>{if(subBtn)subBtn.disabled=![...(form?.querySelectorAll('input[name="ids"]:checked')||[])].length};
  form?.querySelectorAll('[data-bulk-upd-pick]').forEach(b=>{
   b.onclick=()=>{
    const mode=b.dataset.bulkUpdPick;
    const updIds=new Set(updatable.map(x=>x.id));
    form.querySelectorAll('input[name="ids"]').forEach(i=>{i.checked=mode==='all'?true:mode==='updates'?updIds.has(i.value):false});
    syncBtn();
   };
  });
  form?.querySelectorAll('input[name="ids"]').forEach(i=>i.onchange=syncBtn);
  syncBtn();
 }catch(err){
  const out=document.querySelector('#toolBulkUpdOut');
  if(out&&out.isConnected)out.innerHTML=`<div class="work-error">${esc(ctx.errorMsg?ctx.errorMsg(err):err.message)}</div>`;
 }
}

async function openUnifyModal(){
 let scan=projectScan;
 try{scan=await ctx.api('memoryToolsScan');projectScan=scan}catch(err){return ctx.toast?.(ctx.errorMsg?ctx.errorMsg(err):err.message)}

 const mems=scan.externalMemories||[];
 const idxs=scan.existingIndexes||[];
 const linkable=scan.linkableGlobal||[];
 const dupes=scan.duplicateTools||[];

 const memSection=mems.length?`<section class="tool-unify-sec">
   <div class="tagline">HARİCİ PROJE HAFIZALARI · TEK HAVUZA AKTARIM</div>
   <div class="tool-unify-list">${mems.map(m=>`<label class="tool-install-eng${m.alreadyMerged?' is-done':''}">
     <input type="checkbox" name="mergeMemories" value="${esc(m.id)}" ${m.alreadyMerged?'':'checked'}>
     <span class="grow"><b>${esc(m.label)}</b><small class="mono">${esc(m.rel)} · ${m.totalNotes} not${m.alreadyMerged?' (tamamı Katman hafızasında var)':` (+${m.newNotes} yeni not aktarılacak)`}</small></span>
     <span class="tool-eng-pill${m.alreadyMerged?' is-on':''}">${m.alreadyMerged?'✓ Birleşik':'Aktar'}</span>
   </label>`).join('')}</div>
   <label class="checkrow tool-reinstall-opt"><input type="checkbox" name="archiveExternal" value="1"><span>Aktarım sonrası eski harici hafıza klasörünü <code>Katman Office/arsiv-hafiza</code> içine taşı (projede tek hafıza kalsın)</span></label>
 </section>`:'';

 const idxSection=idxs.length?`<section class="tool-unify-sec">
   <div class="tagline">MEVCUT PROJE İNDEKSLERİ · İKİNCİ KOPYA OLUŞTURMADAN DEVRAL</div>
   <div class="tool-unify-list">${idxs.map(x=>`<label class="tool-install-eng${x.linked?' is-done':''}">
     <input type="checkbox" name="linkTools" value="${esc(x.id)}" ${x.linked?'disabled':'checked'}>
     <span class="grow"><b>${esc(NAMES[x.id]||x.id)}</b><small class="mono">${esc(x.rel)} klasörü bulundu · doğrudan Katman\'a bağlanır, kopya üretilmez</small></span>
     <span class="tool-eng-pill${x.linked?' is-on':''}">${x.linked?'✓ Bağlı':'Devral'}</span>
   </label>`).join('')}</div>
 </section>`:'';

 const dupeSection=dupes.length?`<section class="tool-unify-sec">
   <div class="tagline">ÇİFT KURULUMLAR (GLOBAL + PROJE) · TEK KAYNAĞA DÜŞÜR</div>
   <div class="tool-unify-list">${dupes.map(d=>`<label class="tool-install-eng">
     <input type="checkbox" name="dedupeTools" value="${esc(d.id)}" checked>
     <span class="grow"><b>${esc(NAMES[d.id]||d.id)}</b><small class="mono">Proje kopyası (${esc(d.localDir)}) temizlenir · tek global kurulum kullanılır</small></span>
     <span class="badge tool-chip hot">Tekilleştir</span>
   </label>`).join('')}</div>
 </section>`:'';

 const idxIds=new Set(idxs.map(x=>x.id));
 const pureGlobal=linkable.filter(t=>!idxIds.has(t.id));
 const globalSection=pureGlobal.length?`<section class="tool-unify-sec">
   <div class="tagline">GLOBAL KURULU ARAÇLAR · YENİDEN KURMADAN PROJEYE BAĞLA</div>
   <div class="tool-unify-list">${pureGlobal.map(t=>`<label class="tool-install-eng">
     <input type="checkbox" name="linkTools" value="${esc(t.id)}" checked>
     <span class="grow"><b>${esc(NAMES[t.id]||t.id)}</b><small class="mono">${esc(t.path||'')}</small></span>
     <span class="tool-eng-pill is-on">Global hazır</span>
   </label>`).join('')}</div>
 </section>`:'';

 const emptyBody=!memSection&&!idxSection&&!dupeSection&&!globalSection
  ?`<div class="tool-all-installed-note">Bu projede birleştirilecek ek kurulum, çift kopya veya aktarılmamış harici hafıza bulunmadı. Tüm bağlı araçlar zaten tek kaynaktan temiz çalışıyor.</div>`
  :`<p class="info-text">Proje taramasında aşağıdakiler bulundu. Onayladığın öğeler üst üste ikinci kurulum yapılmadan tek kaynak altında Katman'a bağlanır:</p>${memSection}${idxSection}${dupeSection}${globalSection}`;

 const hasActionable=Boolean(mems.some(m=>!m.alreadyMerged)||idxs.some(x=>!x.linked)||dupes.length||pureGlobal.length);
 modal('Projeyi tara ve tekilleştir',`<div class="fields">${emptyBody}</div>`,
  btn('close','Kapat','','mini')+(hasActionable?'<button type="submit" class="primary">'+icon('git-merge')+'<span>Seçilenleri birleştir ve tekilleştir</span></button>':''),
  hasActionable?async f=>{
   const linkTools=[...new Set(f.getAll('linkTools').map(String))];
   const dedupeTools=[...new Set(f.getAll('dedupeTools').map(String))];
   const mergeMemories=[...new Set(f.getAll('mergeMemories').map(String))];
   const archiveExternal=f.has('archiveExternal');
   if(!linkTools.length&&!dedupeTools.length&&!mergeMemories.length)throw Error('En az bir öğe seç.');
   const res=await ctx.api('memoryToolsUnify',{linkTools,dedupeTools,mergeMemories,archiveExternal});
   plugins=res.tools||plugins;
   projectScan=res.scan||null;
   const msgParts=[];
   if(res.summary?.linked?.length)msgParts.push(`${res.summary.linked.length} araç tek kaynaktan bağlandı`);
   if(res.summary?.deduped?.length)msgParts.push(`${res.summary.deduped.length} çift kurulum temizlendi`);
   if(res.summary?.notesImported)msgParts.push(`${res.summary.notesImported} not Katman hafızasına aktarıldı`);
   else if(res.summary?.mergedMemories?.length)msgParts.push('harici hafıza senkronlandı');
   ctx.toast?.(msgParts.length?msgParts.join(' · ')+'.':'Birleştirme tamamlandı.');
   ctx.rerender?.();
  }:null,{glyph:'git-merge',kind:'tools'});
}

function openInstallModal(tool){
 const name=NAMES[tool.id]||tool.id;
 const engMap=tool.engines||{};
 const missingCount=Object.keys(ENGINE_SHORT).filter(k=>!engMap[k]).length;
 const hasGlobal=Boolean(tool.globalInstalled);
 const engineRows=Object.entries(ENGINE_SHORT).map(([k,lbl])=>{
  const cliInstalled=lastState?.engines?.[k]?.installed;
  const already=Boolean(engMap[k]);
  // Zaten kurulu olan motorlar varsayılan olarak İŞARETSİZ ve KİLİTLİ gelir; tekrar kurdurmaz!
  const checked=!already&&cliInstalled!==false;
  return `<label class="tool-install-eng${already?' is-done':''}" data-eng-row="${esc(k)}" data-already="${already?'1':'0'}">
   <input type="checkbox" name="engines" value="${esc(k)}" ${checked?'checked':''} ${already?'disabled':''}>
   <span class="grow"><b>${esc(registry[k]?.name||lbl)}</b><small>${already?'Bu motorda zaten global kurulu (tekrar kurulmaz)':cliInstalled===false?'Motor CLI kurulu görünmüyor (yine de ayar yazılabilir)':'Global kuruluma hazır'}</small></span>
   <span class="tool-eng-pill${already?' is-on':''}">${already?'✓ Kurulu':'Eksik'}</span>
  </label>`;
 }).join('');

 const profilePicker=tool.id==='claude-token-efficient'
  ? `<label class="field"><span>drona23 Profil seçimi</span><select name="profile">
      <option value="default">Genel (CLAUDE.md · önerilen)</option>
      <option value="coding">Yazılım geliştirme (profiles/CLAUDE.coding.md)</option>
      <option value="agents">Çoklu ajan akışları (profiles/CLAUDE.agents.md)</option>
      <option value="analysis">Veri analizi ve araştırma (profiles/CLAUDE.analysis.md)</option>
    </select></label>`
  : '';

 const existingGlobalNote=hasGlobal
  ? `<div class="tool-all-installed-note">Bu araç bilgisayarında zaten global kurulu (<code>${esc(tool.globalPath||tool.path||'')}</code>). Üst üste ikinci kurulum yerine mevcut kurulumu projeye bağlaman önerilir.</div>`
  : '';

 modal(name+' · Kurulum seçenekleri',`<div class="fields">
   <p class="info-text">${esc(ABOUT[tool.id]||'')}</p>
   ${existingGlobalNote}
   ${profilePicker}
   <div class="tool-install-scopes">
    ${hasGlobal?`<label class="tool-scope-opt">
     <input type="radio" name="scope" value="auto" checked>
     <span><strong>Mevcut global kurulumu projeye bağla (Önerilen · Çift kurulum yapmaz)</strong><small>İkinci bir kopya indirmez; mevcut global aracı${tool.existingIndex?` ve projedeki ${esc(tool.existingIndex)} indeksini`:''} tek kaynak olarak projeye bağlar.</small></span>
    </label>`:''}
    <label class="tool-scope-opt">
     <input type="radio" name="scope" value="project" ${hasGlobal?'':'checked'}>
     <span><strong>Projeye ${hasGlobal?'ayrı kopya ':''}kur ${tool.localInstalled?'<em class="tool-inline-ok">✓ Projede kurulu</em>':''}</strong><small>Bu projenin <code>Katman Office/eklentiler/${esc(tool.id)}</code> klasörüne ayrı yerel kopya kurar.${hasGlobal?' (Zaten global kurulu olduğu için genelde gerekmez.)':''}</small></span>
    </label>
    <label class="tool-scope-opt">
     <input type="radio" name="scope" value="global">
     <span><strong>Global kur (Yalnız eksik seçili motorlara ekle)</strong><small>Aşağıda seçeceğin motorların global klasör ve yapılandırma dosyalarına bağlar.</small></span>
    </label>
   </div>
   <div id="toolGlobalEnginesBox" class="fields" hidden>
    <div class="tagline">HEDEF MOTORLARI SEÇ</div>
    ${missingCount===0?'<div class="tool-all-installed-note">Bu araç 4 motorun tamamında zaten global olarak kurulu. Yeniden yazmak istersen alttaki onarım seçeneğini aç.</div>':''}
    <div class="tool-install-eng-list">${engineRows}</div>
    ${missingCount<4?'<label class="checkrow tool-reinstall-opt"><input type="checkbox" id="toolAllowReinstall" name="reinstall" value="1"><span>Zaten kurulu olan motorları yeniden yazmaya izin ver (onar)</span></label>':''}
   </div>
   <div id="toolInstallLiveNote" class="tool-progress is-live" hidden><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>Kurulum başlatılıyor…</strong><small>Lütfen bekle, dosyalar ve motor bağlantıları hazırlanıyor…</small></div></div>
  </div>`,
  btn('close','Vazgeç','','mini')+'<button type="submit" id="toolInstallSubmit" class="primary">'+icon('download')+'<span>Kurulumu başlat</span></button>',
  async f=>{
   const scope=String(f.get('scope')||'project');
   const engines=f.getAll('engines').map(String);
   const reinstall=f.has('reinstall');
   const profile=String(f.get('profile')||'default');
   if(scope==='global'&&!engines.length)throw Error('Global kurulum için en az bir eksik motor seç.');
   const subBtn=document.querySelector('#toolInstallSubmit'),liveNote=document.querySelector('#toolInstallLiveNote');
   if(subBtn){subBtn.disabled=true;subBtn.innerHTML='<span class="spin">'+icon('refresh-cw')+'</span><span>Kurulum başlatılıyor…</span>'}
   if(liveNote)liveNote.hidden=false;

   // Kartta anında dönen kurulum göstergesini aç
   pendingJobs.set(tool.id,{kind:'install',stage:scope==='global'?'Global kurulum başlatılıyor ('+engines.map(e=>ENGINE_SHORT[e]||e).join(', ')+')…':'Proje kurulumu başlatılıyor…'});
   ctx.rerender?.();
   schedulePoll();

   try{
    const job=ctx.api('memoryTool',{id:tool.id,mode:'install',scope,engines,reinstall,profile});
    setTimeout(()=>load(),250);
    await job;
    ctx.toast?.(scope==='global'?`${name} seçili motorlara global kuruldu.`:scope==='auto'?`${name} mevcut global kurulumuyla projeye bağlandı.`:`${name} projeye kuruldu ve tüm motorlar için aktif edildi.`);
   }finally{
    pendingJobs.delete(tool.id);
    await load(true);
   }
  },{glyph:'download'});

 const form=document.querySelector('#form'),box=document.querySelector('#toolGlobalEnginesBox'),subBtn=document.querySelector('#toolInstallSubmit'),reChk=document.querySelector('#toolAllowReinstall');
 const sync=()=>{
  const isGlob=form?.elements?.scope?.value==='global';
  if(box)box.hidden=!isGlob;
  const allowRe=Boolean(reChk?.checked);
  form?.querySelectorAll('[data-eng-row][data-already="1"]').forEach(row=>{
   const inp=row.querySelector('input[type="checkbox"]');
   if(!inp)return;
   inp.disabled=!allowRe;
   if(!allowRe)inp.checked=false;
  });
  if(subBtn){
   const checkedCount=[...(form?.querySelectorAll('input[name="engines"]:checked')||[])].length;
   subBtn.disabled=isGlob&&checkedCount===0;
  }
 };
 form?.querySelectorAll('input[name="scope"]').forEach(r=>r.onchange=sync);
 form?.querySelectorAll('input[name="engines"]').forEach(c=>c.onchange=sync);
 if(reChk)reChk.onchange=sync;
 sync();
}

async function applyZoom(next){
 const z=clampZoom(next);
 const state=await ctx.api('uiZoom',{zoom:z});
 if(state)ctx.apply?.(state);
 lastState=state||lastState;
 ctx.rerender?.();
}

async function onChange(e){
 const font=e.target?.closest?.('select[data-interface-font]');
 if(font && ['system','segoe','syne'].includes(font.value)){
  localStorage.setItem('katman.interfaceFont',font.value);
  document.documentElement.dataset.interfaceFont=font.value;
  return;
 }
 const flowSel=e.target?.closest?.('[data-flow-select]');
 if(flowSel){
  const key=flowSel.dataset.flowSelect;
  saveFlowPrefs({[key]:flowSel.value});
  if(key==='teamMotion')previewCtrl?.setMode('team');
  else previewCtrl?.stepNow();
  return;
 }
 const themeRadio=e.target?.closest?.('.theme-settings input[name="katman-theme-preview"]');
 if(themeRadio)return previewTheme(themeRadio.value,themeRadio.closest('.theme-settings'));
 const zoomInp=e.target?.closest?.('[data-tools-zoom-range]');
 if(zoomInp){
  try{await applyZoom(zoomInp.value)}catch(err){ctx.toast?.(ctx.errorMsg?ctx.errorMsg(err):err.message)}
  return;
 }
 const el=e.target?.closest?.('[data-adv-check],[data-adv-select]');
 if(!el)return;
 await handleAdvancedChange(el,lastState,ctx);
}

async function onClick(e){
 const flowReset=e.target.closest('[data-flow-reset]');
 if(flowReset){
  resetFlowPrefs();
  setActivityView('ozet');
  ctx.toast?.('Görünüm ve animasyon ayarları varsayılana döndürüldü.');
  return ctx.rerender?.();
 }
 const pvMode=e.target.closest('[data-flow-preview-mode]');
 if(pvMode){
  previewCtrl?.setMode?.(pvMode.dataset.flowPreviewMode);
  return;
 }
 const pvStep=e.target.closest('[data-flow-preview-step]');
 if(pvStep){
  previewCtrl?.stepNow?.();
  return;
 }
 const flowActView=e.target.closest('[data-flow-activity-view]');
 if(flowActView){
  const nextView=flowActView.dataset.flowActivityView==='detayli'?'detayli':'ozet';
  setActivityView(nextView);
  previewCtrl?.setActivityView(nextView);
  const wrap=flowActView.closest('.flow-seg');
  wrap?.querySelectorAll('[data-flow-activity-view]').forEach(btnEl=>{
   const on=btnEl.dataset.flowActivityView===nextView;
   btnEl.classList.toggle('is-active',on);
   btnEl.setAttribute('aria-pressed',String(on));
  });
  ctx.toast?.(nextView==='detayli'?'Varsayılan adım görünümü: Detaylı akış':'Varsayılan adım görünümü: Özet akış');
  return;
 }
 const flowPrefBtn=e.target.closest('[data-flow-pref]');
 if(flowPrefBtn){
  const key=flowPrefBtn.dataset.flowPref;
  const rawVal=flowPrefBtn.dataset.flowVal;
  const val=(key==='coalesceMs'||key==='diffHoverDelayMs')?Number(rawVal):rawVal;
  const nextPrefs=saveFlowPrefs({[key]:val});
  const card=document.querySelector('#flowAppearanceCard');
  if(card){
   card.querySelectorAll(`[data-flow-pref="${key}"]`).forEach(btnEl=>{
    const on=String(btnEl.dataset.flowVal)===String(val);
    btnEl.classList.toggle('is-active',on);
    btnEl.setAttribute('aria-pressed',String(on));
   });
   if(key==='stepMotion'){
    const teamOpt=card.querySelector('[data-flow-select="teamMotion"] option[value="same"]');
    if(teamOpt){
     const name=FLOW_MOTION_STYLES.find(x=>x.id===nextPrefs.stepMotion)?.name||'Dikey Makara';
     teamOpt.textContent=`Ortak animasyonu kullan (${name})`;
    }
   }
  }
  if(key==='stepMotion'){
   if(nextPrefs.teamMotion!=='same' && card?.querySelector('#flowPreviewBox')?.dataset.previewMode==='team')previewCtrl?.setMode('solo');
   else previewCtrl?.stepNow();
  }
  else if(key==='teamLayout'||key==='teamRoleAccent')previewCtrl?.setMode('team');
  else previewCtrl?.stepNow();
  return;
 }
 const t=e.target.closest('[data-tools-tab]');
 if(t){if(tab!==t.dataset.toolsTab)resetThemePreview();tab=t.dataset.toolsTab;if(tab==='code')void load();return ctx.rerender?.()}
 const advBtn=e.target.closest('[data-adv]');
 if(advBtn){await handleAdvancedClick(advBtn,lastState,ctx);return}
 const b=e.target.closest('[data-tools]');if(!b)return;
 const op=b.dataset.tools,id=b.dataset.id;
 if(op==='applyTheme'){
  try{
   const saved=await applyThemePreview(b);
   ctx.toast?.(saved?'Tema uygulandı.':'Tema uygulandı ancak seçim kaydedilemedi.');
  }catch(err){
   ctx.toast?.(ctx.errorMsg?ctx.errorMsg(err):err.message);
  }
  return;
 }
 try{
  if(op==='zoomReset'){await applyZoom(100);ctx.toast?.('Yakınlaştırma %100 varsayılanına döndürüldü.');return}
  if(op==='zoomPreset'){await applyZoom(b.dataset.zoom);return}
  if(op==='zoomStep'){await applyZoom(clampZoom(lastState?.uiZoom)+Number(b.dataset.delta||0));return}
  if(op==='copy'){await navigator.clipboard.writeText(b.dataset.copy);return ctx.toast?.('Komut kopyalandı.')}
  if(op==='detect'){
   b.disabled=true;
   ctx.toast?.('Sürümler ve güncellemeler taranıyor…');
   try{
    const res=await ctx.api('memoryToolsCheckAll');
    plugins=res.tools||plugins;
    projectScan=await ctx.api('memoryToolsScan').catch(()=>projectScan);
    const updCnt=(plugins||[]).filter(x=>x.update&&x.available).length;
    ctx.toast?.(updCnt?`Sürümler yenilendi · ${updCnt} araçta yeni sürüm var.`:'Sürümler yenilendi · tüm kurulu araçlar güncel.');
   }finally{b.disabled=false;ctx.rerender?.()}
   return;
  }
  if(op==='bulkIndex')return openBulkIndexModal();
  if(op==='bulkUpdate')return openBulkUpdateModal();
  if(op==='unifyScan')return openUnifyModal();
  if(op==='verifyAll')return openVerifyAllModal();
  if(op==='verify')return openVerifyModal(id);
  if(op==='mcpRescan'){b.disabled=true;await ctx.api('rescanCapabilities',{});ctx.toast?.('Yetenekler, eklentiler ve MCP sunucuları yeniden tarandı.');return ctx.rerender?.()}
  if(op==='mcpAdd')return addMcp();
  if(op==='mcpRemove')return await ctx.api('memoryMcp',{remove:true,name:b.dataset.name});
  if(op==='graph')return await showGraph(id);
  if(op==='folder')return await ctx.api('memoryFolder',{id});
  if(op==='installMenu'){
   const item=plugins?.find(x=>x.id===id);
   if(item)return openInstallModal(item);
   return;
  }
  b.disabled=true;
  if(op==='auto'){const cur=plugins?.find(x=>x.id===id);await ctx.api('memoryTool',{id,mode:'auto',value:!cur?.auto});return await load()}
  if(op==='check'){const r=await ctx.api('memoryTool',{id,mode:'check'});ctx.toast?.(r.update?'Yeni sürüm mevcut: v'+r.latest:'Güncel: v'+(r.version||r.latest));return await load()}
  if(['install','update','upgrade','index'].includes(op)){
   pendingJobs.set(id,{kind:op==='index'?'index':op==='upgrade'?'upgrade':'install',stage:op==='index'?'İndeksleme başlatılıyor…':op==='upgrade'?'Yeni sürüme güncelleniyor…':'Kurulum başlatılıyor…'});
   ctx.rerender?.();
   schedulePoll();
   try{
    const job=ctx.api('memoryTool',{id,mode:op});
    setTimeout(()=>load(),250);
    await job;
    ctx.toast?.(op==='index'?'İndeks tamamlandı.':op==='upgrade'?'Araç güncellendi.':'Araç hazır.');
   }finally{
    pendingJobs.delete(id);
    await load(op==='upgrade'||op==='update');
   }
   return;
  }
  if(op==='cancel'||op==='unlink'){pendingJobs.delete(id);await ctx.api('memoryTool',{id,mode:op});return await load()}
 }catch(err){ctx.toast?.(ctx.errorMsg?ctx.errorMsg(err):err.message);await load()}
 finally{b.disabled=false}
}

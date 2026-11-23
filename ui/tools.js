// Araçlar page: Motorlar (rendered by app.js), Kod araçları and MCP sunucuları tabs.
import {esc,icon,btn,label,stamp,registry} from './shared.js';
import {modal} from './forms.js';
import {graph,bindGraph} from './note-graph.js';

const TABS={engines:'Motorlar',code:'Kod araçları',mcp:'MCP sunucuları'};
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
let tab='engines',plugins=null,loading=false,pollTimer=0,ctx={},lastState=null;
const pendingJobs=new Map();

export const toolsTab=()=>tab;
const act=(op,text,ico,extra='',cls='mini')=>btn('',text,ico,cls,'data-tools="'+op+'" '+extra).replace(' data-action=""','');
const chip=(text,kind='')=>'<span class="badge tool-chip '+kind+'">'+esc(text)+'</span>';

export function initTools(c){ctx=c;document.addEventListener('click',onClick)}
export function toolTabs(){
 return '<nav class="page-seg tools-tabs" role="tablist">'+Object.entries(TABS).map(([k,v])=>'<button type="button" data-tools-tab="'+k+'" '+(k===tab?'aria-current="page"':'')+'>'+v+'</button>').join('')+'</nav>';
}
export function toolsHeadButton(){
 return tab==='code'
  ? act('verifyAll','Tümünü denetle','shield-check','','')+' '+act('detect','Sürümleri yenile','refresh-cw','','')
  : tab==='mcp'
   ? act('mcpRescan','Yeniden tara','refresh-cw','','')+' '+act('mcpAdd','HTTPS sunucusu ekle','plus','','primary')
   : '';
}
export function toolsBody(s){
 lastState=s||lastState;
 if(tab==='mcp')return mcpView(s);
 if(!plugins){void load();return '<p class="info-text tools-loading">Araçlar algılanıyor…</p>'}
 return '<div class="grid-cards tools-grid">'+plugins.map(toolCard).join('')+'</div>';
}

function engineChips(t){
 const map=t.engines||{};
 return '<div class="row tool-engine-chips" title="Motor bazlı global kurulum durumu">'+Object.entries(ENGINE_SHORT).map(([k,lbl])=>{
  const on=Boolean(map[k]);
  return `<span class="tool-eng-pill${on?' is-on':''}">${on?'✓ ':''}${esc(lbl)}</span>`;
 }).join('')+'</div>';
}
function statusChips(t){
 const out=[t.available?chip('Kurulu · '+(t.localInstalled&&t.globalInstalled?'global + proje':t.source==='global'?'global':'proje'),'tint'):chip('Eksik','warn')];
 if(t.available)out.push(t.linked?chip('Projede aktif','tint'):chip('Projeye bağlı değil'));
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
  const labelText=live.kind==='index'?'İndeksleniyor':'Kuruluyor';
  return '<div class="tool-progress is-live"><span class="spin">'+icon('refresh-cw')+'</span><div class="tool-progress-copy"><strong>'+esc(labelText)+'</strong><small>'+esc(live.stage||'Kurulum başlatılıyor…')+'</small></div>'+act('cancel','İptal','x',id)+'</div>';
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
 if(t.available)b.push(act('check','Güncellemeyi denetle','download',id));
 if(t.update&&t.source==='proje')b.push(act('update','Güncelle','download',id,'mini primary'));
 return '<div class="row tool-actions">'+b.join(' ')+'</div>';
}
const copyLine=(text,title='Kopyala')=>'<div class="tool-cmd"><code>'+esc(text)+'</code>'+act('copy',title,'copy','data-copy="'+esc(text)+'"')+'</div>';
function toolCard(t){
 const live=effectiveBusy(t);
 return '<article class="panel card tool-card'+(live?' is-installing':'')+'" data-tool="'+esc(t.id)+'"><div class="cardtop"><div class="square">'+icon(TOOL_ICONS[t.id]||'network')+'</div><div class="grow"><h2>'+esc(NAMES[t.id]||t.id)+'</h2><small>'+esc(ABOUT[t.id]||'')+'</small></div></div>'
  +statusChips(t)
  +(t.path?'<small class="plugin-location mono" title="'+esc(t.path)+'">'+esc(t.path)+'</small>':'')
  +(t.update&&t.source==='global'?'<div class="tagline">GÜNCELLEME KOMUTU</div><small>Katman global kurulumu değiştirmez. Komutu kendi terminalinde çalıştır.</small>'+copyLine(t.updateCommand):'')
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
 try{if(detect||!plugins)await ctx.api('memoryToolsDetect',{force:detect});plugins=await ctx.api('memoryPlugins')}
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
    <div id="toolVerifyAllOut"><div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>9 araç denetleniyor…</strong><small>Proje içi ve global kurulumlar canlı test ediliyor</small></div></div></div>
  </div>`,
  btn('close','Kapat','','mini'),
  null,{glyph:'shield-check',kind:'tool-verify'});

 const runAll=async scope=>{
  const form=document.querySelector('#form'),out=document.querySelector('#toolVerifyAllOut');
  form?.querySelectorAll('[data-va-scope]').forEach(b=>b.classList.toggle('primary',b.dataset.vaScope===scope));
  if(out)out.innerHTML=`<div class="tool-progress is-live"><span class="spin">${icon('refresh-cw')}</span><div class="tool-progress-copy"><strong>9 araç denetleniyor…</strong><small>Lütfen bekle…</small></div></div>`;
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

function openInstallModal(tool){
 const name=NAMES[tool.id]||tool.id;
 const engMap=tool.engines||{};
 const missingCount=Object.keys(ENGINE_SHORT).filter(k=>!engMap[k]).length;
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

 modal(name+' · Kurulum seçenekleri',`<div class="fields">
   <p class="info-text">${esc(ABOUT[tool.id]||'')}</p>
   ${profilePicker}
   <div class="tool-install-scopes">
    <label class="tool-scope-opt">
     <input type="radio" name="scope" value="project" checked>
     <span><strong>Projeye kur (Önerilen · Tüm modeller kullanır) ${tool.localInstalled?'<em class="tool-inline-ok">✓ Projede kurulu</em>':''}</strong><small>Doğrudan bu projenin <code>Katman Office/eklentiler/${esc(tool.id)}</code> klasörüne kurar ve 4 motorun tamamında aktif eder.</small></span>
    </label>
    <label class="tool-scope-opt">
     <input type="radio" name="scope" value="global">
     <span><strong>Global kur (Yalnız eksik seçili motorlara kurar)</strong><small>Aşağıda seçeceğin motorların global klasör ve yapılandırma dosyalarına kurulum yapar.</small></span>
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
    ctx.toast?.(scope==='global'?`${name} seçili motorlara global kuruldu.`:`${name} projeye kuruldu ve tüm motorlar için aktif edildi.`);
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

async function onClick(e){
 const t=e.target.closest('[data-tools-tab]');
 if(t){tab=t.dataset.toolsTab;if(tab==='code')schedulePoll();return ctx.rerender?.()}
 const b=e.target.closest('[data-tools]');if(!b)return;
 const op=b.dataset.tools,id=b.dataset.id;
 try{
  if(op==='copy'){await navigator.clipboard.writeText(b.dataset.copy);return ctx.toast?.('Komut kopyalandı.')}
  if(op==='detect'){plugins=null;ctx.rerender?.();return await load(true)}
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
  if(op==='check'){const r=await ctx.api('memoryTool',{id,mode:'check'});ctx.toast?.(r.update?'Güncelleme var: v'+r.latest:'Güncel: v'+(r.version||r.latest));return await load()}
  if(['install','update','index'].includes(op)){
   pendingJobs.set(id,{kind:op==='index'?'index':'install',stage:op==='index'?'İndeksleme başlatılıyor…':'Kurulum başlatılıyor…'});
   ctx.rerender?.();
   schedulePoll();
   try{
    const job=ctx.api('memoryTool',{id,mode:op});
    setTimeout(()=>load(),250);
    await job;
    ctx.toast?.(op==='index'?'İndeks tamamlandı.':'Araç hazır.');
   }finally{
    pendingJobs.delete(id);
    await load();
   }
   return;
  }
  if(op==='cancel'||op==='unlink'){pendingJobs.delete(id);await ctx.api('memoryTool',{id,mode:op});return await load()}
 }catch(err){ctx.toast?.(ctx.errorMsg?ctx.errorMsg(err):err.message);await load()}
 finally{b.disabled=false}
}

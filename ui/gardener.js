import {esc,icon,label,option,stamp} from './shared.js';
import {modal} from './forms.js';
const api=(op,p)=>window.katman.do(op,p);
const steps=['Ayar','Önizleme','Sonuç'];
const opLabels={merge:'Birleştir',compact:'Sıkıştır',archive:'Arşivle',tag:'Etiketle',redact:'Sırrı gizle'};
const choice={engine:'',model:'',effort:'',targetTokens:20000};
let pollTimer=0;

const fmtTok=n=>{const v=Number(n)||0;return v>=1000?(v/1000).toFixed(1).replace(/\.0$/,'')+'K':String(v)};
const fmtClock=t=>new Date(t).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const fmtElapsed=ms=>{const s=Math.max(0,Math.floor((ms||0)/1000));return s<60?s+' sn':Math.floor(s/60)+' dk '+String(s%60).padStart(2,'0')+' sn'};

function stopPoll(){clearTimeout(pollTimer);pollTimer=0}
function stepBar(at){return '<ol class="garden-steps">'+steps.map((t,i)=>'<li'+(i===at?' aria-current="step"':'')+'><b>'+(i+1)+'</b>'+t+'</li>').join('')+'</ol>'}
function shell(at,body){return '<div class="memory-window garden"><div class="mem-crumb"><button type="button" class="mini" data-garden="back">'+icon('chevron-left')+'Notlar</button><span>/ Hafıza bahçıvanı</span>'+stepBar(at)+'</div>'+body+'</div>'}
function open(at,body,foot){
 stopPoll();
 modal('Hafıza',shell(at,body),foot,null,{kind:'memory',glyph:'brain'});
 return document.querySelector('#form');
}
const btn=(key,text,cls='mini',extra='')=>'<button type="button" class="'+cls+'" data-garden="'+key+'" '+extra+'>'+esc(text)+'</button>';

function engineFields(s){
 const list=Object.entries(s.engines||{}).filter(([,e])=>e.installed);
 if(!choice.engine||!list.some(([k])=>k===choice.engine))choice.engine=list[0]?.[0]||'';
 const e=s.engines?.[choice.engine]||{},models=e.models||[],m=models.find(x=>x.id===choice.model);
 if(choice.model&&!m)choice.model='';
 const efforts=m?.efforts||[...new Set(models.flatMap(x=>x.efforts||[]))];
 if(!efforts.includes(choice.effort))choice.effort='';
 return '<div class="garden-row3">'
  +label('Motor','<select name="engine" data-garden-pick>'+(list.length?list.map(([k,x])=>option(k,x.name||k,choice.engine)).join(''):option('','Kurulu motor yok'))+'</select>')
  +label('Model','<select name="model" data-garden-pick>'+option('','Varsayılan',choice.model)+models.map(x=>option(x.id,x.name||x.id,choice.model)).join('')+'</select>')
  +label('Effort','<select name="effort" data-garden-pick>'+option('','Varsayılan',choice.effort)+efforts.map(x=>option(x,x,choice.effort)).join('')+'</select>')+'</div>'
  +'<div class="garden-row-mode">'+label('Sıkıştırma düzeyi','<select name="targetTokens" data-garden-pick>'
    +option('20000','Dengeli (Önerilen · hedef ≤ 20K token)',String(choice.targetTokens))
    +option('12000','Sıkı sıkıştırma (hedef ≤ 12K token · en hafif bağlam)',String(choice.targetTokens))
    +option('30000','Hafif bakım (yalnız tekrar ve bayat notlar · ≤ 30K)',String(choice.targetTokens))
  +'</select>')+'</div>';
}

function statBox(n,text,warn){return '<div class="garden-stat'+(warn&&n?' warn':'')+'"><b>'+n+'</b><small>'+esc(text)+'</small></div>'}

function tokenMeterHtml(st){
 const cur=Number(st.activeTokens)||0,target=Number(st.targetTokens)||20000;
 const ratio=Math.min(100,Math.round((cur/Math.max(target,1))*100));
 const heavy=cur>target;
 return `<div class="garden-token-bar${heavy?' is-heavy':''}">
  <div class="garden-token-head">
   <span><strong>Aktif hafıza yükü:</strong> <b class="mono">${fmtTok(cur)} token</b> (${st.active} aktif not)</span>
   <small>${heavy?'Yüksek · sıkıştırma önerilir (hedef ≤ '+fmtTok(target)+')':'Sağlıklı aralık (hedef ≤ '+fmtTok(target)+')'}</small>
  </div>
  <div class="garden-token-track"><i style="width:${Math.min(100,Math.max(4,Math.round((cur/Math.max(target*2.5,cur,1))*100)))}%"></i></div>
 </div>`;
}

function liveProgressHtml(job){
 const elapsed=job.startedAt?fmtElapsed(Date.now()-job.startedAt):'0 sn';
 const rows=(job.steps||[]).slice(-10).reverse().map(st=>`<li class="garden-log-row"><time class="mono">${fmtClock(st.time)}</time><b>${esc(st.title||'Adım')}</b><span>${esc(st.detail||'')}</span></li>`).join('');
 return `<section class="garden-live-box" id="gardenLiveBox">
  <div class="garden-live-head">
   <span class="spin">${icon('refresh-cw')}</span>
   <div class="garden-live-copy">
    <strong>${job.kind==='summary'?'Proje özeti hazırlanıyor…':'Notlar analiz ediliyor…'}</strong>
    <small>${esc(job.activity||'Motor yanıtı bekleniyor…')} · <span class="mono">${elapsed}</span></small>
   </div>
   ${btn('cancel','Durdur','mini danger')}
  </div>
  <p class="garden-bg-hint">${icon('info')}Pencereyi çarpıdan kapatsan veya başka sekmeye geçsen de Bahçıvan arka planda çalışmaya devam eder; bitince plan hazır bekler.</p>
  ${rows?`<ul class="garden-live-log">${rows}</ul>`:''}
 </section>`;
}

/** Step 1: local stats, engine choice, summary, undo, live background job resume. */
export async function gardenerWindow(s,back,{ignoreReady=false}={}){
 const st=await api('gardenStats'),g=st.garden,job=st.job||{};
 if(!ignoreReady&&!job.running&&job.hasResult&&job.result){
  return preview(s,back,job.result);
 }
 const last=g.lastRun?'son bakım · '+stamp(g.lastRun):'son bakım · Henüz çalışmadı';
 const supers=st.superseded.length?'<ul class="garden-list">'+st.superseded.map(x=>'<li>'+esc(x.old.title)+' <span>→</span> '+esc(x.fresh.title)+' <small>%'+Math.round(x.score*100)+'</small></li>').join('')+'</ul>':'<p class="mem-empty">Benzer not çifti bulunmadı.</p>';
 const secrets=st.secrets.length?'<details class="garden-detail"><summary>Sır içerebilecek notlar ('+st.secrets.length+')</summary><ul class="garden-list">'+st.secrets.map(x=>'<li>'+esc(x.title)+' <small>'+esc(x.kinds.join(', '))+(x.status==='pending'?' · Gelen kutusunda':'')+'</small></li>').join('')+'</ul></details>':'';
 const stale=st.stale.length?'<details class="garden-detail"><summary>Bayat referanslar ('+st.stale.length+')</summary><ul class="garden-list">'+st.stale.map(x=>'<li>'+esc(x.title)+' <small>'+esc(x.paths.join(', '))+'</small></li>').join('')+'</ul></details>':'';
 const readyBanner=!job.running&&job.hasResult&&job.result
  ?`<div class="garden-ready-bar"><span>${icon('sparkles')}Önceki analiz planı hazır (${job.result.total} işlem)</span><div>${btn('openReady','Planı aç','mini primary')} ${btn('dismiss','Temizle','mini')}</div></div>`
  :'';
 const errBanner=!job.running&&job.error?`<div class="work-error">${esc(job.error)}</div>`:'';
 const body='<p class="garden-lead">Tekrarları birleştirir, uzun notları sıkıştırır, bayat notları arşive taşır. Önce plan hazırlanır, sen onaylamadan hiçbir şey değişmez.</p>'
  +tokenMeterHtml(st)
  +'<div class="garden-stats">'+statBox(st.untagged,'etiketsiz')+statBox(st.stale.length,'bayat referans',true)+statBox(st.secrets.length,'süzülen sır',true)+statBox(st.duplicates.length,'olası tekrar')+'</div>'
  +secrets+stale+readyBanner+errBanner+engineFields(s)
  +'<p class="garden-meta">'+esc(last)+(st.due?' · <b class="garden-due">bakım zamanı geldi</b>':'')+(st.backups?' · '+btn('undo','Son bakımı geri al'):'')+'</p>'
  +'<section class="garden-box"><h4>Özet</h4>'+btn('summary','Proje özetini yenile','mini',job.running?'disabled':'')+'<small>Özet notu önce Gelen kutusuna düşer.</small>'
  +'<details class="garden-detail"><summary>Olası yerini alan notlar (yalnız inceleme)</summary>'+supers+'</details></section>'
  +'<div id="gardenLiveHost">'+(job.running?liveProgressHtml(job):'')+'</div>';
 const foot='<small class="garden-cost">'+icon('triangle-alert')+'Analiz seçili motoru bir kez çalıştırır. Pencereyi kapatsan da arka planda sürer.</small>'+btn('back','Notlara dön','ghost')+btn('analyze','Analiz Et','primary',(st.active<2||!choice.engine||job.running)?'disabled':'');
 const form=open(0,body,foot),fail=err=>{const el=form?.querySelector('.form-error');if(el)el.textContent=err.message||String(err)};

 const setControlsDisabled=locked=>{
  form.querySelectorAll('[data-garden=analyze],[data-garden=summary],[data-garden-pick]').forEach(x=>{x.disabled=!!locked});
 };
 const watchJob=()=>{
  stopPoll();
  const tick=async()=>{
   if(!form.isConnected){stopPoll();return}
   try{
    const cur=await api('gardenStatus');
    const host=form.querySelector('#gardenLiveHost');
    if(!host||!form.isConnected){stopPoll();return}
    if(cur.running){
     setControlsDisabled(true);
     host.innerHTML=liveProgressHtml(cur);
     pollTimer=setTimeout(tick,850);
     return;
    }
    setControlsDisabled(false);
    host.innerHTML='';
    if(cur.hasResult&&cur.result){
     return preview(s,back,cur.result);
    }
    if(cur.kind==='summary'&&!cur.error){
     const sb=form.querySelector('[data-garden=summary]');
     if(sb)sb.textContent='Özet Gelen kutusunda';
     return;
    }
    if(cur.error)fail({message:cur.error});
   }catch(err){fail(err)}
  };
  pollTimer=setTimeout(tick,700);
 };
 if(job.running)watchJob();

 form.addEventListener('change',e=>{
  if(!e.target.matches('[data-garden-pick]'))return;
  choice[e.target.name]=e.target.name==='targetTokens'?Number(e.target.value)||20000:e.target.value;
  if(e.target.name==='engine'||e.target.name==='model')gardenerWindow(s,back,{ignoreReady:true});
 });
 form.addEventListener('click',async e=>{
  const b=e.target.closest('[data-garden]');if(!b)return;const k=b.dataset.garden;
  try{
   if(k==='back'){stopPoll();return back()}
   if(k==='cancel'){await api('gardenCancel');return}
   if(k==='dismiss'){await api('gardenDismiss');return gardenerWindow(s,back,{ignoreReady:true})}
   if(k==='openReady'&&job.result){return preview(s,back,job.result)}
   if(k==='undo'){b.disabled=true;await api('gardenUndo');return gardenerWindow(s,back,{ignoreReady:true})}
   if(k==='summary'){
    setControlsDisabled(true);
    const cur=await api('gardenSummary',choice);
    const host=form.querySelector('#gardenLiveHost');
    if(host)host.innerHTML=liveProgressHtml(cur);
    watchJob();
    return;
   }
   if(k==='analyze'){
    setControlsDisabled(true);
    const cur=await api('gardenAnalyze',choice);
    const host=form.querySelector('#gardenLiveHost');
    if(host)host.innerHTML=liveProgressHtml(cur);
    watchJob();
    return;
   }
  }catch(err){setControlsDisabled(false);fail(err)}
 });
}

/** Step 2: every operation can be kept or dropped before applying. */
async function preview(s,back,result){
 const m=await api('memory'),byId=new Map(m.notes.map(n=>[n.id,n])),title=id=>esc(byId.get(id)?.title||id);
 const rows=[];
 for(const [kind,list] of Object.entries(result.plan||{}))(list||[]).forEach((op,i)=>{
  const notes=kind==='merge'
   ?op.ids.map(title).join(' + ')+' <span>→</span> <b>'+esc(op.title)+'</b>'
   :kind==='compact'
    ?title(op.id)+(op.title&&op.title!==byId.get(op.id)?.title?' <span>→</span> <b>'+esc(op.title)+'</b>':'')
    :title(op.id);
  const rewrite=kind==='merge'||kind==='compact';
  const extra=kind==='archive'?op.reason:kind==='tag'?op.tags.map(t=>'#'+t).join(' '):rewrite&&op.body.length<=220?op.body:'';
  // Long rewritten bodies stay fully reviewable before approval instead of being cut at 220 chars.
  const fullBody=rewrite&&op.body.length>220?'<details class="garden-body"><summary>'+esc(op.body.slice(0,220))+'… <b>tamamını gör</b></summary><pre>'+esc(op.body)+'</pre></details>':'';
  rows.push('<label class="garden-op"><input type="checkbox" checked data-op="'+kind+':'+i+'"><span class="garden-kind '+kind+'">'+opLabels[kind]+'</span><span class="garden-op-text">'+notes+(extra?'<small>'+esc(extra)+'</small>':'')+fullBody+'</span></label>');
 });
 const total=rows.length;
 const est=result.tokenEstimate;
 const estPct=est&&est.beforeTokens>0?Math.round((est.savedTokens/est.beforeTokens)*100):0;
 const estBanner=est&&est.savedTokens>0
  ?`<div class="garden-est-bar">${icon('sparkles')}<span>Tahmini hafıza küçülmesi: <b class="mono">${fmtTok(est.beforeTokens)} → ${fmtTok(est.afterTokens)} token</b> (<b>-%${estPct}</b> · ${fmtTok(est.savedTokens)} tasarruf)</span></div>`
  :'';
 const body=(total?'<p class="garden-lead">'+total+' işlem önerildi'+(result.dropped?', '+result.dropped+' geçersiz işlem elendi':'')+'. İstemediklerinin işaretini kaldır.</p>'+estBanner
   +'<div class="ctm-bulk"><span class="ctm-bulk-info">'+total+' önerilen işlem</span><div class="ctm-bulk-acts"><button type="button" class="mini" data-garden-pickall="1">Tümünü seç</button><button type="button" class="mini" data-garden-pickall="0">Temizle</button></div></div>'
   +'<div class="garden-ops">'+rows.join('')+'</div>'
  :'<p class="mem-empty">Bahçıvan değiştirilecek bir şey bulmadı'+(result.dropped?' ('+result.dropped+' geçersiz işlem elendi)':'')+'.</p>')
  +'<p class="garden-meta">Uygulamadan önce yedek alınır. Birleşen ve arşivlenen notlar silinmez, Arşiv sekmesine gider.</p>';
 const foot=btn('restart','Geri','ghost')+btn('apply','Uygula ('+total+')','primary',total?'':'disabled');
 const form=open(1,body,foot),fail=err=>{form.querySelector('.form-error').textContent=err.message};
 const picked=()=>[...form.querySelectorAll('[data-op]:checked')].map(x=>x.dataset.op);
 const syncApply=()=>{const n=picked().length,a=form.querySelector('[data-garden=apply]');if(a){a.textContent='Uygula ('+n+')';a.disabled=!n}};
 form.addEventListener('change',syncApply);
 form.addEventListener('click',async e=>{
  const pa=e.target.closest('[data-garden-pickall]');
  if(pa){const on=pa.dataset.gardenPickall==='1';form.querySelectorAll('[data-op]').forEach(x=>x.checked=on);return syncApply()}
  const b=e.target.closest('[data-garden]');if(!b)return;const k=b.dataset.garden;
  try{
   if(k==='back')return back();
   if(k==='restart')return gardenerWindow(s,back,{ignoreReady:true});
   if(k==='apply'){
    const keep=new Set(picked()),plan=Object.fromEntries(Object.entries(result.plan).map(([kind,list])=>[kind,(list||[]).filter((_,i)=>keep.has(kind+':'+i))]));
    b.disabled=true;return done(s,back,await api('gardenApply',{plan}));
   }
  }catch(err){b.disabled=false;fail(err)}
 });
}

/** Step 3: outcome with one-click undo and exact token reduction. */
function done(s,back,r){
 const savedPct=r.beforeTokens>0?Math.round((r.savedTokens/r.beforeTokens)*100):0;
 const tokInfo=r.beforeTokens?`<p class="garden-done-tok">Aktif hafıza: <b class="mono">${fmtTok(r.beforeTokens)} → ${fmtTok(r.afterTokens)} token</b>${r.savedTokens>0?` (<b>-%${savedPct}</b> küçüldü)`:''}</p>`:'';
 const body='<div class="mem-start">'+icon('sprout')+'<h3>'+r.applied+' işlem uygulandı</h3>'+tokInfo+(r.dropped?'<p>'+r.dropped+' işlem artık geçerli olmadığı için atlandı.</p>':'')+'<small>Yedek: hafiza/yedek/'+esc(r.backup)+' · Bağlam paneli otomatik güncellendi.</small></div>';
 const form=open(2,body,btn('undo','Geri al','ghost')+btn('back','Notlara dön','primary'));
 form.addEventListener('click',async e=>{
  const b=e.target.closest('[data-garden]');if(!b)return;
  try{if(b.dataset.garden==='undo'){b.disabled=true;await api('gardenUndo')}return back()}catch(err){form.querySelector('.form-error').textContent=err.message}
 });
}

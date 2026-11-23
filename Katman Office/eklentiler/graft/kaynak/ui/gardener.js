import {esc,icon,label,option,stamp} from './shared.js';
import {modal} from './forms.js';
const api=(op,p)=>window.katman.do(op,p);
const steps=['Ayar','Önizleme','Sonuç'];
const opLabels={merge:'Birleştir',archive:'Arşivle',tag:'Etiketle',redact:'Sırrı gizle'};
const choice={engine:'',model:'',effort:''};

function stepBar(at){return '<ol class="garden-steps">'+steps.map((t,i)=>'<li'+(i===at?' aria-current="step"':'')+'><b>'+(i+1)+'</b>'+t+'</li>').join('')+'</ol>'}
function shell(at,body){return '<div class="memory-window garden"><div class="mem-crumb"><button type="button" class="mini" data-garden="back">'+icon('chevron-left')+'Notlar</button><span>/ Hafıza bahçıvanı</span>'+stepBar(at)+'</div>'+body+'</div>'}
function open(at,body,foot){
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
  +label('Effort','<select name="effort" data-garden-pick>'+option('','Varsayılan',choice.effort)+efforts.map(x=>option(x,x,choice.effort)).join('')+'</select>')+'</div>';
}

function statBox(n,text,warn){return '<div class="garden-stat'+(warn&&n?' warn':'')+'"><b>'+n+'</b><small>'+esc(text)+'</small></div>'}

/** Step 1: local stats, engine choice, summary, undo. */
export async function gardenerWindow(s,back){
 const st=await api('gardenStats'),g=st.garden;
 const last=g.lastRun?'son bakım · '+stamp(g.lastRun):'son bakım · Henüz çalışmadı';
 const supers=st.superseded.length?'<ul class="garden-list">'+st.superseded.map(x=>'<li>'+esc(x.old.title)+' <span>→</span> '+esc(x.fresh.title)+' <small>%'+Math.round(x.score*100)+'</small></li>').join('')+'</ul>':'<p class="mem-empty">Benzer not çifti bulunmadı.</p>';
 const secrets=st.secrets.length?'<details class="garden-detail"><summary>Sır içerebilecek notlar ('+st.secrets.length+')</summary><ul class="garden-list">'+st.secrets.map(x=>'<li>'+esc(x.title)+' <small>'+esc(x.kinds.join(', '))+(x.status==='pending'?' · Gelen kutusunda':'')+'</small></li>').join('')+'</ul></details>':'';
 const stale=st.stale.length?'<details class="garden-detail"><summary>Bayat referanslar ('+st.stale.length+')</summary><ul class="garden-list">'+st.stale.map(x=>'<li>'+esc(x.title)+' <small>'+esc(x.paths.join(', '))+'</small></li>').join('')+'</ul></details>':'';
 const body='<p class="garden-lead">Tekrarları birleştirir, bayat notları arşive taşır. Önce plan hazırlanır, sen onaylamadan hiçbir şey değişmez.</p>'
  +'<div class="garden-stats">'+statBox(st.untagged,'etiketsiz')+statBox(st.stale.length,'bayat referans',true)+statBox(st.secrets.length,'süzülen sır',true)+statBox(st.duplicates.length,'olası tekrar')+'</div>'
  +secrets+stale+engineFields(s)
  +'<p class="garden-meta">'+esc(last)+(st.due?' · <b class="garden-due">bakım zamanı geldi</b>':'')+(st.backups?' · '+btn('undo','Son bakımı geri al'):'')+'</p>'
  +'<section class="garden-box"><h4>Özet</h4>'+btn('summary','Proje özetini yenile')+'<small>Özet notu önce Gelen kutusuna düşer.</small>'
  +'<details class="garden-detail"><summary>Olası yerini alan notlar (yalnız inceleme)</summary>'+supers+'</details></section>'
  +'<p class="garden-busy" hidden>'+icon('loader')+'<span></span> '+btn('cancel','Durdur')+'</p>';
 const foot='<small class="garden-cost">'+icon('triangle-alert')+'Analiz seçili motoru bir kez çalıştırır. Sağlayıcı kullanımı ücretlendirilebilir.</small>'+btn('back','Vazgeç','ghost')+btn('analyze','Analiz Et','primary',st.active<2||!choice.engine?'disabled':'');
 const form=open(0,body,foot),fail=err=>{form.querySelector('.form-error').textContent=err.message};
 const busy=text=>{const p=form.querySelector('.garden-busy');p.hidden=!text;p.querySelector('span').textContent=text||'';form.querySelectorAll('[data-garden=analyze],[data-garden=summary],[data-garden-pick]').forEach(x=>{x.disabled=!!text})};
 form.addEventListener('change',e=>{if(!e.target.matches('[data-garden-pick]'))return;choice[e.target.name]=e.target.value;if(e.target.name!=='effort')gardenerWindow(s,back)});
 form.addEventListener('click',async e=>{
  const b=e.target.closest('[data-garden]');if(!b)return;const k=b.dataset.garden;
  try{
   if(k==='back')return back();
   if(k==='cancel')return api('gardenCancel');
   if(k==='undo'){b.disabled=true;await api('gardenUndo');return gardenerWindow(s,back)}
   if(k==='summary'){busy('Özet hazırlanıyor…');await api('gardenSummary',choice);busy('');b.textContent='Özet Gelen kutusunda';return}
   if(k==='analyze'){busy('Notlar analiz ediliyor…');const r=await api('gardenAnalyze',choice);busy('');return preview(s,back,r)}
  }catch(err){busy('');fail(err)}
 });
}

/** Step 2: every operation can be kept or dropped before applying. */
async function preview(s,back,result){
 const m=await api('memory'),byId=new Map(m.notes.map(n=>[n.id,n])),title=id=>esc(byId.get(id)?.title||id);
 const rows=[];
 for(const [kind,list] of Object.entries(result.plan))list.forEach((op,i)=>{
  const notes=kind==='merge'?op.ids.map(title).join(' + ')+' <span>→</span> <b>'+esc(op.title)+'</b>':title(op.id);
  const extra=kind==='archive'?op.reason:kind==='tag'?op.tags.map(t=>'#'+t).join(' '):kind==='merge'?op.body.slice(0,220):'';
  rows.push('<label class="garden-op"><input type="checkbox" checked data-op="'+kind+':'+i+'"><span class="garden-kind '+kind+'">'+opLabels[kind]+'</span><span class="garden-op-text">'+notes+(extra?'<small>'+esc(extra)+'</small>':'')+'</span></label>');
 });
 const total=rows.length;
 const body=(total?'<p class="garden-lead">'+total+' işlem önerildi'+(result.dropped?', '+result.dropped+' geçersiz işlem elendi':'')+'. İstemediklerinin işaretini kaldır.</p><div class="garden-ops">'+rows.join('')+'</div>'
  :'<p class="mem-empty">Bahçıvan değiştirilecek bir şey bulmadı'+(result.dropped?' ('+result.dropped+' geçersiz işlem elendi)':'')+'.</p>')
  +'<p class="garden-meta">Uygulamadan önce yedek alınır. Birleşen ve arşivlenen notlar silinmez, Arşiv sekmesine gider.</p>';
 const foot=btn('restart','Geri','ghost')+btn('apply','Uygula ('+total+')','primary',total?'':'disabled');
 const form=open(1,body,foot),fail=err=>{form.querySelector('.form-error').textContent=err.message};
 const picked=()=>[...form.querySelectorAll('[data-op]:checked')].map(x=>x.dataset.op);
 form.addEventListener('change',()=>{const n=picked().length,a=form.querySelector('[data-garden=apply]');a.textContent='Uygula ('+n+')';a.disabled=!n});
 form.addEventListener('click',async e=>{
  const b=e.target.closest('[data-garden]');if(!b)return;const k=b.dataset.garden;
  try{
   if(k==='back')return back();
   if(k==='restart')return gardenerWindow(s,back);
   if(k==='apply'){
    const keep=new Set(picked()),plan=Object.fromEntries(Object.entries(result.plan).map(([kind,list])=>[kind,list.filter((_,i)=>keep.has(kind+':'+i))]));
    b.disabled=true;return done(s,back,await api('gardenApply',{plan}));
   }
  }catch(err){b.disabled=false;fail(err)}
 });
}

/** Step 3: outcome with one-click undo. */
function done(s,back,r){
 const body='<div class="mem-start">'+icon('sprout')+'<h3>'+r.applied+' işlem uygulandı</h3>'+(r.dropped?'<p>'+r.dropped+' işlem artık geçerli olmadığı için atlandı.</p>':'')+'<small>Yedek: hafiza/yedek/'+esc(r.backup)+'</small></div>';
 const form=open(2,body,btn('undo','Geri al','ghost')+btn('back','Notlara dön','primary'));
 form.addEventListener('click',async e=>{
  const b=e.target.closest('[data-garden]');if(!b)return;
  try{if(b.dataset.garden==='undo'){b.disabled=true;await api('gardenUndo')}return back()}catch(err){form.querySelector('.form-error').textContent=err.message}
 });
}

// Kart/rapordaki dosya adı → Git sayfasında o dosyanın farkı.
import {esc,icon} from './shared.js';
import {loadFlowPrefs} from './flow-motion.js';

export const DIFF_HOVER_DEFAULT_MS=1200;
export const DIFF_HOVER_MOVE_THRESHOLD=6;

export function resolveDiffHoverDelayMs(prefs){
  const raw=prefs&&typeof prefs==='object'&&'diffHoverDelayMs' in prefs?Number(prefs.diffHoverDelayMs):DIFF_HOVER_DEFAULT_MS;
  if(!Number.isFinite(raw)||raw<0)return DIFF_HOVER_DEFAULT_MS;
  return raw;
}

const slash=p=>String(p||'').replace(/\\/g,'/');

// Mutlak yolu proje köküne göre göreli yapar; proje dışıysa null.
export function projectRel(path,root){
  let p=slash(path).trim().replace(/^["'`]|["'`]$/g,'');
  const r=slash(root).replace(/\/+$/,'');
  if(!p)return null;
  if(/^([a-z]:)?\//i.test(p)){
    if(!r||!p.toLowerCase().startsWith(r.toLowerCase()+'/'))return null;
    p=p.slice(r.length+1);
  }
  p=p.replace(/^\.\//,'');
  return p&&!p.split('/').includes('..')?p:null;
}

export function fileLink(rel,label=rel){
  return '<button type="button" class="file-link" data-action="gitFile" data-name="'+esc(rel)+'" data-diff-hover="'+esc(rel)+'" aria-label="Git sayfasında farkı aç">'+
    icon('git-compare')+'<code>'+esc(label)+'</code></button>';
}

const MAX_PREVIEW_LINES=120;
const GIT_META_RE=/^(diff --git |index [0-9a-f]+\.\.[0-9a-f]+|old mode |new mode |new file mode |deleted file mode |similarity index |rename from |rename to |--- |\+\+\+ )/;

export function renderDiffPreviewHtml(res,rel){
  const norm=slash(rel||res?.name||'');
  const base=norm.split('/').at(-1)||norm;
  const dir=norm.includes('/')?norm.slice(0,norm.lastIndexOf('/')):'';
  const rawLines=String(res?.diffText||'').replace(/\r\n/g,'\n').split('\n');
  const codeLines=rawLines.filter(l=>!GIT_META_RE.test(l));
  while(codeLines.length&&!codeLines[codeLines.length-1].trim())codeLines.pop();

  let add=0,del=0;
  for(const l of codeLines){
    if(l.startsWith('+'))add++;
    else if(l.startsWith('-'))del++;
  }
  const hasRealDiff=codeLines.some(l=>l.startsWith('+')||l.startsWith('-')||l.startsWith('@@'));
  const shown=codeLines.slice(0,MAX_PREVIEW_LINES);
  const more=Math.max(0,codeLines.length-shown.length);

  const statHtml=res?.isNew
    ?'<span class="hdp-pill is-new">Yeni dosya</span>'+(add?'<span class="hdp-stat"><i class="is-add">+'+add+'</i></span>':'')
    :(add||del
      ?'<span class="hdp-stat">'+(add?'<i class="is-add">+'+add+'</i>':'')+(del?'<i class="is-del">-'+del+'</i>':'')+'</span>'
      :'');

  const bodyHtml=hasRealDiff
    ?'<pre class="hdp-code">'+shown.map(line=>{
      const cls=line.startsWith('@@')?'is-hunk':line.startsWith('+')?'is-add':line.startsWith('-')?'is-del':'is-ctx';
      return '<span class="hdp-line '+cls+'">'+esc(line||' ')+'</span>';
    }).join('')+'</pre>'
    :'<div class="hdp-empty">'+esc(String(res?.diffText||'Bu dosya için bekleyen fark bulunamadı.'))+'</div>';

  const footHtml=more
    ?'<div class="hdp-foot"><span>+'+more+' satır daha · tamamı için tıkla</span></div>'
    :'';

  return '<div class="hdp-head">'
    +'<div class="hdp-title">'+icon('file-diff')+'<strong>'+esc(base)+'</strong>'+(dir?'<small class="mono">'+esc(dir)+'</small>':'')+'</div>'
    +'<div class="hdp-acts">'+statHtml
    +'<button type="button" class="hdp-open-btn" data-action="openDocFile" data-rel="'+esc(norm)+'">'+icon('book-open')+'<span>Okuyucuda aç</span></button>'
    +'<button type="button" class="hdp-open-btn" data-action="gitFile" data-name="'+esc(norm)+'">'+icon('git-compare')+'<span>Git’te aç</span></button>'
    +'<button type="button" class="hdp-close-btn" data-hdp-close aria-label="Önizlemeyi kapat" title="Kapat (Esc)">×</button>'
    +'</div></div>'
    +'<div class="hdp-body">'+bodyHtml+'</div>'+footHtml;
}

export function initGlobalDiffHover({api}){
  if(typeof document==='undefined'||document.body?.dataset?.diffHoverBound)return;
  document.body.dataset.diffHoverBound='1';
  const pop=document.createElement('div');
  pop.id='diffHoverPop';
  pop.className='diff-hover-pop';
  pop.setAttribute('role','tooltip');
  pop.hidden=true;
  document.body.appendChild(pop);

  const cache=new Map();
  const CACHE_TTL=4000;
  let openTimer=null,closeTimer=null,activeEl=null,activeRel='',pendingEl=null,pendingRel='',pendingWaitMs=DIFF_HOVER_DEFAULT_MS,reqSeq=0;
  let lastPt={x:0,y:0};
  let suppressedTitleEl=null;

  const suppressTitle=el=>{
    if(suppressedTitleEl&&suppressedTitleEl!==el)restoreTitle();
    if(!el)return;
    const t=el.getAttribute('title');
    if(t){
      el.dataset.hdpSavedTitle=t;
      el.removeAttribute('title');
      suppressedTitleEl=el;
    }
  };
  const restoreTitle=()=>{
    if(!suppressedTitleEl)return;
    if(suppressedTitleEl.dataset.hdpSavedTitle){
      suppressedTitleEl.setAttribute('title',suppressedTitleEl.dataset.hdpSavedTitle);
      delete suppressedTitleEl.dataset.hdpSavedTitle;
    }
    suppressedTitleEl=null;
  };

  const clearPending=()=>{
    clearTimeout(openTimer);
    openTimer=null;
    if(pendingEl){
      pendingEl.classList.remove('is-diff-hover-pending');
      pendingEl.style.removeProperty('--diff-hover-delay');
      pendingEl=null;
    }
    pendingRel='';
  };
  const clearTimers=()=>{clearPending();clearTimeout(closeTimer);closeTimer=null};
  const hide=()=>{
    clearTimers();
    restoreTitle();
    pop.hidden=true;
    pop.classList.remove('is-visible');
    activeEl=null;
    activeRel='';
  };
  const scheduleHide=()=>{clearTimeout(closeTimer);closeTimer=setTimeout(hide,240)};

  const startPending=(trigger,rel,waitMs,pt)=>{
    clearPending();
    pendingEl=trigger;
    pendingRel=rel;
    pendingWaitMs=waitMs;
    if(pt)lastPt={x:pt.x,y:pt.y};
    suppressTitle(trigger);
    trigger.style.setProperty('--diff-hover-delay',waitMs+'ms');
    // Reflow ile bekleme çizgisi animasyonunu temiz başlat
    void trigger.offsetWidth;
    trigger.classList.add('is-diff-hover-pending');
    openTimer=setTimeout(()=>{
      const el=pendingEl,r=pendingRel;
      clearPending();
      if(el&&el.isConnected&&r)void show(el,r);
    },waitMs);
  };

  const position=anchor=>{
    if(!anchor?.isConnected)return;
    const r=anchor.getBoundingClientRect();
    const vw=window.innerWidth,vh=window.innerHeight,pad=12;
    const pw=Math.min(560,vw-pad*2);
    pop.style.width=pw+'px';
    const ph=Math.min(pop.offsetHeight||280,Math.min(400,vh-pad*2));
    let left=r.left;
    if(left+pw>vw-pad)left=vw-pad-pw;
    if(left<pad)left=pad;
    const spaceBelow=vh-r.bottom-pad;
    const spaceAbove=r.top-pad;
    let top=spaceBelow>=ph||spaceBelow>=spaceAbove?r.bottom+8:r.top-ph-8;
    if(top<pad)top=pad;
    if(top+ph>vh-pad)top=Math.max(pad,vh-pad-ph);
    pop.style.left=Math.round(left)+'px';
    pop.style.top=Math.round(top)+'px';
  };

  const show=async(anchor,rel)=>{
    activeEl=anchor;
    activeRel=rel;
    suppressTitle(anchor);
    const mySeq=++reqSeq;
    const norm=slash(rel);
    const cached=cache.get(norm);
    pop.hidden=false;
    if(cached&&Date.now()-cached.at<CACHE_TTL){
      pop.innerHTML=renderDiffPreviewHtml(cached.res,norm);
      position(anchor);
      pop.classList.add('is-visible');
      return;
    }
    const base=norm.split('/').at(-1)||norm;
    pop.innerHTML='<div class="hdp-head"><div class="hdp-title">'+icon('file-diff')+'<strong>'+esc(base)+'</strong></div></div><div class="hdp-loading">Fark yükleniyor…</div>';
    position(anchor);
    pop.classList.add('is-visible');
    try{
      const res=await api('chatChangesReview',{file:norm});
      cache.set(norm,{at:Date.now(),res});
      if(mySeq!==reqSeq||pop.hidden||activeRel!==rel)return;
      pop.innerHTML=renderDiffPreviewHtml(res,norm);
      position(anchor);
    }catch{
      if(mySeq!==reqSeq||pop.hidden)return;
      pop.innerHTML='<div class="hdp-empty">Fark önizlemesi alınamadı.</div>';
      position(anchor);
    }
  };

  document.addEventListener('mouseover',e=>{
    if(pop.contains(e.target)){clearTimeout(closeTimer);return}
    const trigger=e.target.closest?.('[data-diff-hover], [data-cd-open]');
    if(!trigger)return;
    const rel=trigger.dataset.diffHover||trigger.dataset.cdOpen||'';
    if(!rel)return;
    const delayMs=resolveDiffHoverDelayMs(loadFlowPrefs());
    if(delayMs===0)return;
    clearTimeout(closeTimer);
    if(activeEl===trigger&&!pop.hidden)return;
    if(pendingEl===trigger)return;
    // Önizleme zaten açıkken başka dosya satırına geçiliyorsa biraz daha seri geçiş yap
    const waitMs=(!pop.hidden&&activeEl&&activeEl!==trigger)?Math.min(delayMs,480):delayMs;
    startPending(trigger,rel,waitMs,{x:e.clientX||0,y:e.clientY||0});
  });

  document.addEventListener('mousemove',e=>{
    if(!pendingEl)return;
    const dx=Math.abs((e.clientX||0)-lastPt.x);
    const dy=Math.abs((e.clientY||0)-lastPt.y);
    // İmleç dosya satırı üzerinde hâlâ hızlıca hareket ediyorsa bekleme sayacını sıfırla (hover-intent)
    if(dx>DIFF_HOVER_MOVE_THRESHOLD||dy>DIFF_HOVER_MOVE_THRESHOLD){
      startPending(pendingEl,pendingRel,pendingWaitMs,{x:e.clientX||0,y:e.clientY||0});
    }
  },{passive:true});

  document.addEventListener('mouseout',e=>{
    const fromTrigger=e.target.closest?.('[data-diff-hover], [data-cd-open]');
    const fromPop=pop.contains(e.target);
    if(!fromTrigger&&!fromPop)return;
    const to=e.relatedTarget;
    if(to&&(pop.contains(to)||(activeEl&&activeEl.contains(to))||(pendingEl&&pendingEl.contains(to))))return;
    if(fromTrigger&&fromTrigger===pendingEl){
      clearPending();
      if(pop.hidden)restoreTitle();
    }
    if(!pop.hidden)scheduleHide();
  });

  document.addEventListener('click',e=>{
    if(e.target.closest?.('[data-hdp-close], [data-diff-hover], [data-cd-open], .hdp-open-btn'))hide();
    else if(!pop.hidden&&!pop.contains(e.target))hide();
  },true);

  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pop.hidden)hide()});
  window.addEventListener('scroll',e=>{if(!pop.hidden&&!pop.contains(e.target))hide()},true);
}

const REPORT_FILES_SHOWN=8;
// Rapor kartında görevin düzenlediği dosyalar (en çok 8 bağlantı + kalan sayısı).
export function reportFiles(r){
  const files=r?.files||[];
  if(!files.length)return '';
  const rest=files.length-REPORT_FILES_SHOWN;
  return '<div class="file-links" aria-label="Düzenlenen dosyalar">'+files.slice(0,REPORT_FILES_SHOWN).map(f=>fileLink(f)).join('')+
    (rest>0?'<small>+'+rest+' dosya</small>':'')+'</div>';
}

// Git durum listesinde aynı dosyayı bulur (yol ayıracı ve büyük/küçük harf farkı tolere edilir).
export function findRepoFile(files,rel){
  const want=slash(rel).toLowerCase();
  return (files||[]).find(f=>slash(f.name).toLowerCase()===want)
    ||(files||[]).find(f=>{const n=slash(f.name).toLowerCase();return n.endsWith('/'+want)||want.endsWith('/'+n)})||null;
}

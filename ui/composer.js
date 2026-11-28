import {avatar,esc,icon,mark,registry,stamp,memberDisplay,effortLabel} from './shared.js';
import {fileLink} from './file-link.js';
import {renderSessionQuotaCard} from './quota-report.js';
import {renderSessionCodeStatsCard} from './session-code-stats.js';
const api=(op,p)=>window.katman.do(op,p);
export function contextFor(t={}){
  return {files:[...(t.files||[])],folders:[...(t.folders||[])],plan:!!t.plan,goal:t.goal||''};
}
const contexts=new Map();
export function chatContext(project,id){const k=JSON.stringify([project,id]);if(!contexts.has(k))contexts.set(k,contextFor());return contexts.get(k)}

const readAsDataUrl=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(Error('Görsel okunamadı.'));r.readAsDataURL(file)});

export async function pasteIntoContext(e,ctx,onUpdate,fail=()=>{}){
  const dt=e?.clipboardData;
  const items=[...(dt?.items||[])];
  const files=[...(dt?.files||[])];
  const plainText=dt?.getData('text/plain')||'';
  const hasImageItem=items.some(it=>it.type?.startsWith('image/'));
  const hasFiles=files.length>0||[...(dt?.types||[])].includes('Files');
  if(plainText&&!hasFiles&&!hasImageItem)return false;
  if(hasFiles||hasImageItem){
    e.preventDefault();
    try{
      const added=[];
      if(files.length){
        const localPaths=[],blobs=[];
        for(const f of files){
          if(/^image\/(png|jpeg|webp|gif)$/i.test(f.type)&&!f.path)blobs.push(f);
          else localPaths.push(f);
        }
        if(localPaths.length){
          try{added.push(...await window.katman.dropFiles(localPaths))}
          catch{added.push(...await api('pasteClipboard'))}
        }
        for(const b of blobs){
          const dataUrl=await readAsDataUrl(b);
          added.push(...await api('pasteClipboard',{dataUrl,name:b.name||'ekran-goruntusu.png'}));
        }
      }else{
        added.push(...await api('pasteClipboard'));
      }
      if(added.length){
        ctx.files.push(...added);
        onUpdate?.(added);
        return true;
      }
    }catch(err){fail(err)}
    return true;
  }
  if(!plainText){
    try{
      const added=await api('pasteClipboard');
      if(added?.length){
        e.preventDefault();
        ctx.files.push(...added);
        onUpdate?.(added);
        return true;
      }
    }catch(err){fail(err)}
  }
  return false;
}

const ANNOTATE_COLORS=['#ef4444','#bef264','#facc15','#38bdf8','#ffffff','#111511'];
const ANNOTATE_WIDTHS=[3,6,12,18];

function drawStroke(ctx2d,stroke,scaleX=1,scaleY=1){
  if(!stroke?.points?.length)return;
  const s=Math.max(scaleX,scaleY);
  ctx2d.save();
  ctx2d.strokeStyle=stroke.color;
  ctx2d.fillStyle=stroke.color;
  ctx2d.lineWidth=stroke.width*s;
  ctx2d.lineCap='round';
  ctx2d.lineJoin='round';
  if(stroke.tool==='pen'){
    ctx2d.beginPath();
    const [p0,...rest]=stroke.points;
    ctx2d.moveTo(p0.x*scaleX,p0.y*scaleY);
    if(!rest.length){ctx2d.lineTo(p0.x*scaleX+0.1,p0.y*scaleY+0.1)}
    else for(const pt of rest)ctx2d.lineTo(pt.x*scaleX,pt.y*scaleY);
    ctx2d.stroke();
  }else if(stroke.tool==='rect'&&stroke.points.length>=2){
    const a=stroke.points[0],b=stroke.points[stroke.points.length-1];
    ctx2d.strokeRect(a.x*scaleX,a.y*scaleY,(b.x-a.x)*scaleX,(b.y-a.y)*scaleY);
  }else if(stroke.tool==='arrow'&&stroke.points.length>=2){
    const a=stroke.points[0],b=stroke.points[stroke.points.length-1];
    const ax=a.x*scaleX,ay=a.y*scaleY,bx=b.x*scaleX,by=b.y*scaleY;
    const ang=Math.atan2(by-ay,bx-ax),head=Math.max(12*s,stroke.width*3.2*s);
    ctx2d.beginPath();ctx2d.moveTo(ax,ay);ctx2d.lineTo(bx,by);ctx2d.stroke();
    ctx2d.beginPath();
    ctx2d.moveTo(bx,by);
    ctx2d.lineTo(bx-head*Math.cos(ang-Math.PI/7),by-head*Math.sin(ang-Math.PI/7));
    ctx2d.lineTo(bx-head*Math.cos(ang+Math.PI/7),by-head*Math.sin(ang+Math.PI/7));
    ctx2d.closePath();ctx2d.fill();
  }
  ctx2d.restore();
}

export function openImageAnnotator(item,dataUri,onSaved,fail){
  const panel=document.createElement('dialog');
  panel.className='ctx-preview is-annotator';
  panel.innerHTML=`
    <header class="dialog-head annotator-head">
      <div class="annotator-title">${icon('image')}<span>${esc(item.name)}</span></div>
      <div class="annotator-tools" role="toolbar" aria-label="Çizim araçları">
        <div class="annotator-group" role="group" aria-label="Araç">
          <button type="button" data-ann-tool="pen" aria-pressed="true" title="Kalem">${icon('pencil')}<span>Kalem</span></button>
          <button type="button" data-ann-tool="arrow" aria-pressed="false" title="Ok">${icon('arrow-up-right')}<span>Ok</span></button>
          <button type="button" data-ann-tool="rect" aria-pressed="false" title="Kutu">${icon('square')}<span>Kutu</span></button>
        </div>
        <div class="annotator-sep"></div>
        <div class="annotator-group annotator-colors" role="group" aria-label="Kalem rengi">
          ${ANNOTATE_COLORS.map((c,idx)=>`<button type="button" class="ann-swatch" data-ann-color="${c}" style="--sw:${c}" aria-pressed="${idx===0}" title="Renk"></button>`).join('')}
        </div>
        <div class="annotator-sep"></div>
        <div class="annotator-group annotator-widths" role="group" aria-label="Kalem kalınlığı">
          ${ANNOTATE_WIDTHS.map((w,idx)=>`<button type="button" class="ann-width" data-ann-width="${w}" aria-pressed="${idx===1}" title="${w}px"><i style="--dot:${Math.max(4,Math.min(14,w))}px"></i></button>`).join('')}
        </div>
        <div class="annotator-sep"></div>
        <div class="annotator-group">
          <button type="button" data-ann-undo disabled title="Geri Al (Ctrl+Z)">${icon('undo-2')}<span>Geri Al</span></button>
          <button type="button" data-ann-clear disabled title="Tüm Çizimleri Temizle">${icon('trash-2')}<span>Temizle</span></button>
        </div>
      </div>
      <div class="annotator-actions">
        <button type="button" data-ann-copy title="Resmi panoya kopyala (Ctrl+C)">${icon('copy')}<span>Kopyala</span></button>
        <button type="button" class="primary" data-ann-save disabled>${icon('check')}<span>Kaydet ve Uygula</span></button>
        <button type="button" class="ann-close" aria-label="Kapat">×</button>
      </div>
    </header>
    <div class="dialog-body annotator-stage">
      <div class="annotator-canvas-wrap">
        <canvas class="annotator-canvas"></canvas>
      </div>
      <small class="annotator-hint">Resim üzerine çizim yap · Ctrl+Z ile son çizimi geri al · Kaydet ve Uygula ile eki güncelle</small>
    </div>`;
  document.body.append(panel);

  const canvas=panel.querySelector('.annotator-canvas');
  canvas.dataset.copyImagePath=item.path||'';
  canvas.dataset.copyImageName=item.name||'gorsel.png';
  const ctx2d=canvas.getContext('2d');
  const undoBtn=panel.querySelector('[data-ann-undo]');
  const clearBtn=panel.querySelector('[data-ann-clear]');
  const copyBtn=panel.querySelector('[data-ann-copy]');
  const saveBtn=panel.querySelector('[data-ann-save]');
  let tool='pen',color=ANNOTATE_COLORS[0],width=ANNOTATE_WIDTHS[1];
  const strokes=[];
  let activeStroke=null;
  const img=new Image();

  const syncButtons=()=>{
    const has=strokes.length>0;
    undoBtn.disabled=!has;clearBtn.disabled=!has;saveBtn.disabled=!has;
  };
  const redraw=()=>{
    if(!img.naturalWidth)return;
    ctx2d.clearRect(0,0,canvas.width,canvas.height);
    ctx2d.drawImage(img,0,0,canvas.width,canvas.height);
    for(const st of strokes)drawStroke(ctx2d,st,1,1);
    if(activeStroke)drawStroke(ctx2d,activeStroke,1,1);
    syncButtons();
  };
  img.onload=()=>{
    const maxW=Math.min(980,window.innerWidth-96);
    const maxH=Math.min(620,window.innerHeight-210);
    const ratio=Math.min(1,maxW/img.naturalWidth,maxH/img.naturalHeight);
    canvas.width=Math.max(120,Math.round(img.naturalWidth*ratio));
    canvas.height=Math.max(120,Math.round(img.naturalHeight*ratio));
    redraw();
  };
  img.src=dataUri;

  const canvasPt=ev=>{
    const r=canvas.getBoundingClientRect();
    return {x:(ev.clientX-r.left)*(canvas.width/r.width),y:(ev.clientY-r.top)*(canvas.height/r.height)};
  };
  canvas.onpointerdown=ev=>{
    if(ev.button!==0||!img.naturalWidth)return;
    canvas.setPointerCapture(ev.pointerId);
    activeStroke={tool,color,width,points:[canvasPt(ev)]};
    redraw();
  };
  canvas.onpointermove=ev=>{
    if(!activeStroke)return;
    const pt=canvasPt(ev);
    if(tool==='pen')activeStroke.points.push(pt);
    else activeStroke.points=[activeStroke.points[0],pt];
    redraw();
  };
  const finishStroke=()=>{
    if(!activeStroke)return;
    strokes.push(activeStroke);activeStroke=null;redraw();
  };
  canvas.onpointerup=finishStroke;
  canvas.onpointercancel=finishStroke;

  panel.querySelectorAll('[data-ann-tool]').forEach(b=>b.onclick=()=>{
    tool=b.dataset.annTool;
    panel.querySelectorAll('[data-ann-tool]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  });
  panel.querySelectorAll('[data-ann-color]').forEach(b=>b.onclick=()=>{
    color=b.dataset.annColor;
    panel.querySelectorAll('[data-ann-color]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  });
  panel.querySelectorAll('[data-ann-width]').forEach(b=>b.onclick=()=>{
    width=Number(b.dataset.annWidth);
    panel.querySelectorAll('[data-ann-width]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  });
  undoBtn.onclick=()=>{if(strokes.length){strokes.pop();redraw()}};
  clearBtn.onclick=()=>{strokes.length=0;activeStroke=null;redraw()};
  const exportFullPng=()=>{
    if(!img.naturalWidth)return '';
    const off=document.createElement('canvas');
    off.width=img.naturalWidth;off.height=img.naturalHeight;
    const octx=off.getContext('2d');
    octx.drawImage(img,0,0);
    const sx=img.naturalWidth/canvas.width,sy=img.naturalHeight/canvas.height;
    for(const st of strokes)drawStroke(octx,st,sx,sy);
    return off.toDataURL('image/png');
  };
  canvas._katmanExportPng=()=>strokes.length?exportFullPng():'';
  if(copyBtn)copyBtn.onclick=async()=>{
    copyBtn.disabled=true;
    try{
      const payload=strokes.length?{dataUrl:exportFullPng()}:(item.path?{path:item.path}:{dataUrl:exportFullPng()});
      const res=await api('copyImageToClipboard',payload);
      if(res?.ok&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('katman-toast',{detail:'Resim panoya kopyalandı.'}));
    }catch(err){fail?.(err)}finally{if(copyBtn.isConnected)copyBtn.disabled=false}
  };
  saveBtn.onclick=async()=>{
    if(!strokes.length||!img.naturalWidth)return;
    saveBtn.disabled=true;
    try{
      const png=exportFullPng();
      const saved=await api('saveAnnotatedImage',{path:item.path,png});
      thumbs.delete(item.path);
      item.path=saved.path;item.name=saved.name;item.size=saved.size;
      await onSaved?.(saved);
      panel.close();
    }catch(err){fail?.(err);saveBtn.disabled=false}
  };
  const onKey=ev=>{
    if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='z'&&strokes.length){
      ev.preventDefault();strokes.pop();redraw();
    }
  };
  panel.addEventListener('keydown',onKey);
  panel.querySelector('.ann-close').onclick=()=>panel.close();
  panel.onclose=()=>panel.remove();
  panel.showModal();
}

export function bindContext(host,ctx,fail,dropHost=host,opts={}){
  const draw=()=>{
    const open=host.querySelector('details')?.open,goalShown=ctx.goal||host.querySelector('[data-goal]')?.hidden===false;
    host.innerHTML='<div class="ctx-chips"></div><div class="ctx-tools"><details '+(open?'open':'')+'><summary aria-label="Mesaja ekle">'+icon('plus')+' Ekle</summary><div class="ctx-menu"><button type="button" data-action="attach">'+icon('paperclip')+'Dosya veya görsel</button><button type="button" data-folder>'+icon('folder')+'Proje klasörü</button><button type="button" data-setgoal>'+icon('target')+'Hedef</button></div></details><label class="ctx-plan" title="Açık: önce salt okunur, ayrıntılı plan çıkarılır; ekipte plan onayından sonra üyeler yazma izniyle uygular. Kapalı: lider planı kurup onay beklemeden dağıtır."><input type="checkbox" '+(ctx.plan?'checked':'')+'>Plan modu</label><small>'+icon('clipboard-paste')+'Ctrl+V veya sürükle bırak</small></div><label class="field" data-goal '+(goalShown?'':'hidden')+'>Teslim hedefi<input maxlength="2000" placeholder="Başarı ölçütünü yaz" value="'+esc(ctx.goal)+'"></label>';
    host.querySelector('[data-goal] input').oninput=e=>ctx.goal=e.target.value;
    host.querySelector('.ctx-plan input').onchange=e=>ctx.plan=e.target.checked;
    const chips=host.querySelector('.ctx-chips');
    for(const [kind,items] of [['files',ctx.files],['folders',ctx.folders]])items.forEach((item,i)=>{
      const chip=document.createElement('div');
      const name=kind==='files'?item.name:item;
      const isImg=kind==='files'&&/\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif)$/i.test(name);
      const ext=kind==='files'&&name.includes('.')?name.split('.').pop().slice(0,5):'';
      chip.className='ctx-chip '+(isImg?'is-image':kind==='files'?'is-file':'is-folder');
      if(isImg&&item.path){chip.dataset.copyImagePath=item.path;chip.dataset.copyImageName=name}
      chip.innerHTML='<button type="button" data-preview="'+i+'" title="'+esc(isImg?name+' · Görüntüle ve çiz':name)+'">'+icon(isImg?'image':kind==='files'?'file-text':'folder')+'<span>'+esc(name)+'</span>'+(ext&&!isImg?'<em class="ctx-ext">'+esc(ext)+'</em>':'')+'</button><button type="button" aria-label="Eki kaldır">'+icon('x')+'</button>';chips.append(chip);
      chip.lastElementChild.onclick=()=>{items.splice(i,1);draw()};
      if(kind==='files'){
        const preview=()=>api('previewAttachment',{path:item.path});
        if(isImg)thumbnail(item.path).then(src=>{if(!src||!chip.isConnected)return;const img=document.createElement('img');img.src=src;img.alt='';chip.firstElementChild.prepend(img)}).catch(e=>fail(e));
        chip.firstElementChild.onclick=async()=>{
          try{
            const p=await preview();
            if(p.image){openImageAnnotator(item,p.image,()=>draw(),fail);return}
            const panel=document.createElement('dialog');panel.className='ctx-preview';panel.innerHTML='<header class="dialog-head"><h3>'+esc(name)+'</h3><button type="button" aria-label="Kapat">×</button></header><div class="dialog-body"><pre class="code">'+esc(p.text)+'</pre></div>';document.body.append(panel);panel.querySelector('button').onclick=()=>panel.close();panel.onclose=()=>panel.remove();panel.showModal();
          }catch(e){fail(e)}
        };
      }else chip.firstElementChild.disabled=true;
    });
    host.querySelector('[data-action="attach"]').onclick=async()=>{try{host.querySelector('details').open=false;ctx.files.push(...await api('attachments'));draw()}catch(e){fail(e)}};
    host.querySelector('[data-folder]').onclick=async()=>{try{host.querySelector('details').open=false;const rel=await api('contextFolder');if(rel&&!ctx.folders.includes(rel))ctx.folders.push(rel);draw()}catch(e){fail(e)}};
    host.querySelector('[data-setgoal]').onclick=()=>{host.querySelector('details').open=false;host.querySelector('[data-goal]').hidden=false;host.querySelector('[data-goal] input').focus()};
    opts.onChange?.();
  };
  draw();dropHost.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dropHost.classList.add('ctx-drag')}};
  dropHost.ondragleave=e=>{if(!dropHost.contains(e.relatedTarget))dropHost.classList.remove('ctx-drag')};
  dropHost.ondrop=async e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();e.stopPropagation();dropHost.classList.remove('ctx-drag');try{ctx.files.push(...await window.katman.dropFiles([...e.dataTransfer.files]));draw()}catch(err){fail(err)}};
  if(opts.pasteTarget){
    opts.pasteTarget.addEventListener('paste',e=>void pasteIntoContext(e,ctx,()=>draw(),fail));
  }
}
const duration=ms=>{const sec=Math.max(0,Math.floor((ms||0)/1000));const mins=Math.floor(sec/60);const remSec=String(sec%60).padStart(2,'0');if(mins<60)return mins+' dk '+remSec+' sn';const hrs=Math.floor(mins/60);return hrs+' sa '+String(mins%60).padStart(2,'0')+' dk '+remSec+' sn'};
const stampClock=t=>new Date(t).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});

function classifyStep(e){
  const type=String(e?.type||'');
  const title=String(e?.title||'');
  const detail=String(e?.detail||'');
  if(type==='done')return {ico:'circle-check',tone:'done',label:title||'Tamamlandı'};
  if(type==='error'||type==='test-fail'||/başarısız|hata/i.test(title))return {ico:'triangle-alert',tone:'err',label:title||'Hata'};
  if(type==='test-pass')return {ico:'circle-check',tone:'done',label:title||'Testler geçti'};
  if(type==='say')return {ico:'message-square',tone:'say',label:'Ara güncelleme'};
  if(type==='handoff'||type==='plan')return {ico:'git-branch',tone:'info',label:title||'Yönlendirme'};
  if(type==='turn-recover'||/sıkıştır/i.test(title))return {ico:'layers',tone:'info',label:title||'Bağlam'};
  if(type==='tool'){
    const kind=String(e?.kind||'');
    if(kind==='yazıyor')return {ico:'file-pen',tone:'edit',label:'Düzenleme'};
    if(kind==='okuyor')return {ico:'file-text',tone:'read',label:'Okuma'};
    if(kind==='komut')return {ico:'terminal',tone:'cmd',label:'Komut'};
    return {ico:'wrench',tone:'tool',label:title||'Araç'};
  }
  return {ico:'circle-dot',tone:'meta',label:title||(detail?'Adım':'Etkinlik')};
}

function renderStepTimeline(events,mode='ozet'){
  if(!events.length)return '<small class="ni-empty-note">Henüz işlem kaydı yok.</small>';
  const lim=mode==='detayli'?320:140;
  return '<ol class="ni-timeline">'+events.map(e=>{
    const meta=classifyStep(e);
    const rawDetail=String(e.detail||'').replace(/\s+/g,' ').trim();
    const showDetail=rawDetail&&rawDetail.toLowerCase()!==meta.label.toLowerCase();
    return '<li class="ni-step is-'+meta.tone+'">'
      +'<span class="ni-step-ico">'+icon(meta.ico)+'</span>'
      +'<div class="ni-step-body">'
        +'<div class="ni-step-top"><strong class="ni-step-lbl">'+esc(meta.label)+'</strong><time class="ni-step-time mono">'+stampClock(e.time)+'</time></div>'
        +(showDetail?'<p class="ni-step-desc'+(meta.tone==='meta'?' mono':'')+'" title="'+esc(rawDetail.slice(0,320))+'">'+esc(rawDetail.slice(0,lim))+'</p>':'')
      +'</div></li>';
  }).join('')+'</ol>';
}

export function trace(s,target){
  const task=s.tasks.filter(t=>t.target===target&&s.feed.some(e=>e.task===t.id&&e.type==='turn-start')).at(-1);
  if(!task)return '';
  const events=s.feed.filter(e=>e.task===task.id),starts=events.filter(e=>e.type==='turn-start'),ends=new Map(events.filter(e=>e.type==='turn-end').map(e=>[e.span,e]));
  const team=(s.teams||[]).find(t=>t.id===target);
  if(!team&&starts.length<=1)return '';
  const names=id=>{const a=s.agents.find(x=>x.id===id);if(!a)return 'Ajan';return team?memberDisplay(s,a,team).roleTop:a.name};
  const agentEngine=id=>s.agents.find(x=>x.id===id)?.engine||'';
  const rows=starts.map((e,idx)=>{
    const end=ends.get(e.span),live=!end&&s.running.includes(task.id);
    const tone=live?'is-live':(end?.outcome==='ok'?'is-done':(end?'is-cut':'is-cut'));
    const durHtml=end?esc(duration(end.durationMs)):live?'<time data-since="'+e.time+'">'+duration(Date.now()-e.time)+'</time>':'Kesildi';
    const fromText=e.from?.length?e.from.map(names).join(', ')+' → '+names(e.agent):'';
    const eng=agentEngine(e.agent);
    return '<li class="ni-flow-step ctx-branch '+tone+'">'
      +'<span class="ni-flow-rail" aria-hidden="true"><i class="ni-flow-dot"></i></span>'
      +'<div class="ni-flow-card-body">'
        +'<div class="ni-flow-top">'
          +'<span class="ni-flow-who">'+(eng?'<span class="ni-flow-mark">'+mark(eng)+'</span>':'')+'<b>'+esc(names(e.agent))+'</b></span>'
          +'<span class="ni-flow-dur mono">'+durHtml+'</span>'
        +'</div>'
        +'<div class="ni-flow-stage">'+esc(e.title||'Görev turu')+'</div>'
        +(fromText?'<div class="ni-flow-from" title="'+esc(fromText)+'">'+icon('corner-down-right')+'<span>'+esc(fromText)+'</span></div>':'')
      +'</div></li>';
  }).join('');
  return '<section class="ni-section"><details class="ni-flow-panel ctx-trace" open>'
    +'<summary title="'+esc(task.title)+'">'
      +'<span class="ni-flow-head-left">'+icon('git-branch')+'<span class="ni-flow-head-title">Çalışma akışı</span><span class="ni-sec-cnt mono">'+starts.length+'</span></span>'
      +'<span class="ni-flow-chev">'+icon('chevron-down')+'</span>'
      +'<span class="ni-flow-task-sub">'+esc(task.title)+'</span>'
    +'</summary>'
    +'<ol class="ni-flow-list">'+rows+'</ol>'
  +'</details></section>';
}
const VIEW_KEY='katman.activityView',SUMMARY_ROWS=5,DETAIL_ROWS=80;
export const activityView=()=>localStorage.getItem(VIEW_KEY)==='detayli'?'detayli':'ozet';
export const setActivityView=v=>localStorage.setItem(VIEW_KEY,v==='detayli'?'detayli':'ozet');
export function viewToggle(){
  const v=activityView(),b=(id,label)=>'<button type="button" class="'+(v===id?'active':'')+'" data-activity-view="'+id+'" aria-pressed="'+(v===id)+'">'+label+'</button>';
  return '<div class="activity-view-toggle" role="group" aria-label="Aktivite görünümü">'+b('ozet','Özet')+b('detayli','Detaylı')+'</div>';
}
function progress(s,id){
  const tasks=s.tasks.filter(t=>t.target===id);
  if(!tasks.length)return '';
  const n=st=>tasks.filter(t=>st.includes(t.status)).length;
  return '<div class="activity-progress"><small>Bitti '+n(['Bitti'])+' · Çalışıyor '+n(['Yapılıyor','Kontrol'])+' · Bekliyor '+n(['Yapılacak','Beklemede'])+'</small></div>';
}
function sessionWorkBanner(s,id){
  const tasks=(s.tasks||[]).filter(t=>t.target===id);
  const completedMs=(s.feed||[]).filter(e=>e.type==='turn-end').reduce((sum,e)=>sum+Math.max(0,Number(e.durationMs)||0),0);
  const team=(s.teams||[]).find(t=>t.id===id);
  const memberIds=team?.members||[id];
  const activeSinces=memberIds.map(k=>Number(s.busy?.[k]?.since)||0).filter(Boolean);
  const liveStart=activeSinces.length?Math.min(...activeSinces):0;
  const totalMs=completedMs+(liveStart?Math.max(0,Date.now()-liveStart):0);
  if(!tasks.length&&!completedMs&&!liveStart)return '';
  const timeHtml=liveStart
    ?'<time data-since="'+liveStart+'" data-total="'+completedMs+'" data-compact-time="1">'+esc(compactDuration(totalMs))+'</time>'
    :(completedMs>0?esc(compactDuration(completedMs)):'—');
  return '<div class="session-worktime-card'+(liveStart?' is-live':'')+'"><span class="swt-lbl">'+icon('clock')+'<span>Toplam çalışma</span></span><strong class="swt-val mono">'+timeHtml+'</strong><small class="swt-sub">'+tasks.length+' görev'+(liveStart?' · akıyor':'')+'</small></div>';
}
export function roster(s,id,expanded=new Set(),mode=activityView()){
  const team=(s.teams||[]).find(t=>t.id===id),rows=mode==='detayli'?DETAIL_ROWS:SUMMARY_ROWS;
  const person=!team?(s.agents||[]).find(a=>a.id===id):null;
  const memberIds=team?.members||[id];
  const members=memberIds.map(k=>(s.agents||[]).find(a=>a.id===k)).filter(Boolean);
  const activeCount=members.filter(a=>s.busy?.[a.id]).length;
  const tasks=(s.tasks||[]).filter(t=>t.target===id);
  const metrics=tasks.flatMap(t=>t.metrics||[]);
  const totalTokens=metrics.reduce((sum,m)=>sum+(Number(m.tokens)||0),0);
  const totalCost=metrics.reduce((sum,m)=>sum+(typeof m.cost==='number'?m.cost:0),0);
  const hasCost=metrics.some(m=>typeof m.cost==='number');
  const completedMs=(s.feed||[]).filter(e=>e.type==='turn-end').reduce((sum,e)=>sum+Math.max(0,Number(e.durationMs)||0),0);
  const activeSinces=memberIds.map(k=>Number(s.busy?.[k]?.since)||0).filter(Boolean);
  const liveStart=activeSinces.length?Math.min(...activeSinces):0;
  const totalMs=completedMs+(liveStart?Math.max(0,Date.now()-liveStart):0);
  const workTimeHtml=liveStart
    ?'<time data-since="'+liveStart+'" data-total="'+completedMs+'" data-compact-time="1">'+esc(compactDuration(totalMs))+'</time>'
    :(completedMs>0?esc(compactDuration(completedMs)):'—');
  const doneCount=tasks.filter(t=>t.status==='Bitti').length;
  const runCount=tasks.filter(t=>['Yapılıyor','Kontrol'].includes(t.status)).length;
  const waitCount=tasks.filter(t=>['Yapılacak','Beklemede'].includes(t.status)).length;
  const edited=[...new Set(tasks.flatMap(t=>t.edited||[]))];
  const quotaHtml=renderSessionQuotaCard(tasks.filter(t=>t.quotaReport).map(t=>t.quotaReport));
  const codeStatsHtml=renderSessionCodeStatsCard(tasks.map(t=>({id:t.id,title:t.title||t.description,sessionChanges:t.sessionChanges,edited:t.edited,editedStats:t.editedStats})));

  const heroTitle=team?team.name:(person?memberDisplay(s,person).independentLabel:'Oturum');
  const personProvider=person?(registry[person.engine]||{name:person.engine,vendor:'CLI Motoru'}):null;
  const heroSub=team?(members.length+' üye · '+(activeCount?activeCount+' aktif':'Hazır')):(person?(personProvider.name+(personProvider.vendor?' · '+personProvider.vendor:'')):'');
  const heroIcon=team?'<span class="ni-team-emblem">'+icon('users-round')+'</span>':(person?avatar(person):'');
  const statusPill='<span class="ni-status-pill '+(activeCount?'is-live':'is-ok')+'">'+(activeCount?'<i class="ni-live-dot"></i>'+activeCount+' çalışıyor':'Hazır')+'</span>';
  const personAccess=person?.access||'full';
  const accessMeta=personAccess==='read'?['is-read','Salt okunur']:personAccess==='write'?['is-write','Kodlama']:['is-full','Tam erişim'];
  const primaryTile=team
    ?'<div class="ni-stat-tile is-wide"><span class="ni-stat-lbl">Ekip Durumu</span><strong class="ni-stat-val">'+esc(doneCount+' bitti · '+runCount+' sürüyor'+(waitCount?' · '+waitCount+' bekliyor':''))+'</strong><small class="ni-stat-sub">'+esc([...new Set(members.map(m=>registry[m.engine]?.name||m.engine))].join(' · '))+'</small></div>'
    :'<div class="ni-stat-tile is-wide"><span class="ni-stat-lbl">Model ve Efor</span><strong class="ni-stat-val" title="'+esc(person?.model||'Varsayılan')+'">'+esc(person?.model||'Varsayılan model')+'</strong><small class="ni-stat-sub">'+esc(effortLabel(person?.effort||''))+'</small></div>';
  const secondTile=team
    ?'<div class="ni-stat-tile"><span class="ni-stat-lbl">Görevler</span><strong class="ni-stat-val mono">'+tasks.length+'</strong><small class="ni-stat-sub">'+esc(doneCount+' tamamlandı')+'</small></div>'
    :'<div class="ni-stat-tile"><span class="ni-stat-lbl">İzin Modu</span><strong class="ni-stat-val"><span class="ni-mode-tag '+accessMeta[0]+'">'+esc(accessMeta[1])+'</span></strong></div>';
  const tokenTile='<div class="ni-stat-tile"><span class="ni-stat-lbl">Kullanım</span><strong class="ni-stat-val mono">'+esc(totalTokens?totalTokens.toLocaleString('tr-TR'):(doneCount?'Bilinmiyor':'—'))+'</strong><small class="ni-stat-sub mono">'+(hasCost?'$'+totalCost.toFixed(totalCost>=10?2:4):'token')+'</small></div>';
  const workTile='<div class="ni-stat-tile is-wide ni-worktime-tile'+(liveStart?' is-live':'')+'"><span class="ni-stat-lbl">'+icon('clock')+'<span>Toplam çalışma süresi</span></span><strong class="ni-stat-val mono">'+workTimeHtml+'</strong><small class="ni-stat-sub">'+esc(tasks.length?tasks.length+' görev · '+(liveStart?'süre akıyor':'oturum başından beri'):'Henüz görev çalışmadı')+'</small></div>';

  const lastNativeTask=[...tasks].reverse().find(t=>t.native?.key&&s.nativeSessions?.[t.native.key]);
  const nativeSessionId=lastNativeTask?s.nativeSessions[lastNativeTask.native.key]:'';
  const sessionRow=!team
    ?'<div class="ni-session-row"><span class="ni-session-lbl">'+icon('hash')+'<span>Oturum</span></span><code class="ni-session-id mono" title="'+esc(nativeSessionId||'Yeni turda oluşur')+'">'+esc(nativeSessionId?nativeSessionId.slice(0,14)+'…':'Yeni turda oluşur')+'</code></div>'
    :'';

  let activitySec='';
  if(team){
    const memberCards=members.map(agent=>{
      const key=agent.id;
      const md=memberDisplay(s,agent,team);
      const isLead=team.lead===key;
      const busy=s.busy?.[key],events=(s.feed||[]).filter(e=>e.agent===key);
      const total=events.filter(e=>e.type==='turn-end').reduce((sum,e)=>sum+(e.durationMs||0),0);
      const recent=events.filter(e=>!busy||e.task===busy.task).slice(-rows).reverse(),kind=busy&&s.live?.[key]?.kind;
      const time=busy?'<time data-since="'+busy.since+'" data-total="'+total+'">'+duration(total+Date.now()-busy.since)+'</time>':(total?duration(total):'—');
      const livePreview=busy?String(busy.activity||busy.stage||'').slice(0,80):'';
      const showLeadTag=isLead&&!/lider/i.test(md.roleTop);
      return '<details class="agent-activity is-modern ni-member-card'+(busy?' is-busy':'')+'" data-activity="'+esc(key)+'" '+(expanded.has(key)?'open':'')+'>'
        +'<summary class="ni-member-head">'
          +'<span class="ni-member-mark'+(busy?' is-live':'')+'">'+mark(agent.engine)+'<i class="dot '+(busy?'warm':'off')+'"></i></span>'
          +'<span class="ni-member-copy">'
            +'<span class="ni-member-title"><b>'+esc(md.roleTop)+'</b>'+(showLeadTag?'<em class="ni-lead-tag">Lider</em>':'')+(kind?'<span class="activity-kind">'+esc(kind)+'</span>':'')+'</span>'
            +'<span class="ni-member-sub" title="'+esc(md.nameBottom)+'">'+esc(md.nameBottom)+'</span>'
          +'</span>'
          +'<span class="ni-member-meta"><span class="ni-member-dur mono">'+time+'</span><span class="ni-member-chev">'+icon('chevron-down')+'</span></span>'
          +(livePreview?'<span class="agent-live-sub">'+esc(livePreview)+'</span>':'')
        +'</summary>'
        +'<div class="agent-activity-log ni-member-body">'
          +(busy?'<div class="ni-member-now"><i class="dot warm"></i><span>'+esc(busy.activity||busy.stage)+'</span></div>':'')
          +renderStepTimeline(recent.slice(0,mode==='detayli'?16:6),mode)
        +'</div></details>';
    }).join('');
    activitySec='<section class="ni-section"><header class="ni-sec-head"><h3>Ekip üyeleri</h3><span class="ni-sec-cnt mono">'+members.length+'</span></header><div class="ni-member-list">'+memberCards+'</div></section>';
  }else if(person){
    const key=person.id;
    const busy=s.busy?.[key];
    const events=(s.feed||[]).filter(e=>e.agent===key&&e.type!=='turn-start'&&e.type!=='turn-end');
    const recent=events.filter(e=>!busy||e.task===busy.task).slice(-(mode==='detayli'?16:8)).reverse();
    if(recent.length||busy){
      activitySec='<section class="ni-section"><header class="ni-sec-head"><h3>Son adımlar</h3><span class="ni-sec-cnt mono">'+recent.length+'</span></header>'
        +(busy?'<div class="ni-member-now"><i class="dot warm"></i><span>'+esc(busy.activity||busy.stage)+'</span></div>':'')
        +renderStepTimeline(recent,mode)
        +'</section>';
    }
  }

  const filesSec=edited.length
    ?'<section class="ni-section"><header class="ni-sec-head"><h3>Değişen dosyalar</h3><span class="ni-sec-cnt mono">'+edited.length+'</span></header><div class="normal-insp-files">'+edited.slice(0,12).map(f=>fileLink(f)).join('')+'</div></section>'
    :'';

  return '<div class="ni-panel">'
    +'<section class="ni-section ni-hero-sec"><div class="ni-hero-head"><div class="ni-hero-id">'+heroIcon+'<div class="ni-hero-copy"><strong>'+esc(heroTitle)+'</strong><small>'+esc(heroSub)+'</small></div></div>'+statusPill+'</div><div class="ni-stat-grid">'+primaryTile+secondTile+tokenTile+workTile+'</div>'+quotaHtml+codeStatsHtml+sessionRow+'</section>'
    +(team?activitySec+filesSec:filesSec+activitySec)
    +'</div>';
}
const compactDuration=ms=>{const sec=Math.max(0,Math.floor((ms||0)/1000));if(sec<60)return sec+' sn';const mins=Math.floor(sec/60);const remSec=String(sec%60).padStart(2,'0');if(mins<60)return mins+' dk '+remSec+' sn';const hrs=Math.floor(mins/60);return hrs+' sa '+String(mins%60).padStart(2,'0')+' dk '+remSec+' sn'};
if(typeof document!=='undefined'&&typeof document.querySelectorAll==='function'){const t=setInterval(()=>document.querySelectorAll('time[data-since]').forEach(el=>{const ms=Date.now()-Number(el.dataset.since)+Number(el.dataset.total||0);el.textContent=el.dataset.compactTime?compactDuration(ms):duration(ms)}),1000);t.unref?.()}
const IMAGE_FILE_RE=/\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif)$/i;
const thumbs=new Map();
export function thumbnail(path){
  if(!thumbs.has(path)){if(thumbs.size>=64)thumbs.delete(thumbs.keys().next().value);thumbs.set(path,api('attachmentThumb',{path}).catch(()=>''))}
  return thumbs.get(path);
}
export function hydrateMessageImages(root){
  if(!root)return ()=>{};
  const imgs=[...root.querySelectorAll('[data-image]')];
  if(!imgs.length)return ()=>{};
  const load=img=>{
    if(!img||!img.dataset.image||img.dataset.hydrated)return;
    img.dataset.hydrated='1';
    thumbnail(img.dataset.image).then(src=>{
      if(!img.isConnected)return;
      if(src){img.src=src;img.hidden=false;img.parentElement?.classList.add('is-loaded')}
      else img.parentElement?.classList.add('is-missing');
    });
  };
  if(typeof IntersectionObserver!=='function'){imgs.forEach(load);return ()=>{}}
  const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;const img=entry.target.querySelector('[data-image]');observer.unobserve(entry.target);load(img)}},{root,rootMargin:'220px 0px'});
  for(const img of imgs)observer.observe(img.parentElement||img);
  return ()=>observer.disconnect();
}
export function messageImages(task){
  if(!task)return '';
  const imgs=(task.files||[]).filter(f=>f?.path&&IMAGE_FILE_RE.test(f.name||f.path));
  if(!imgs.length)return '';
  return '<div class="ctx-sent ctx-sent-top">'+imgs.map(f=>'<button class="ctx-imagebutton" type="button" data-action="previewSentImage" data-path="'+esc(f.path)+'" data-name="'+esc(f.name||'Görsel')+'" data-copy-image-path="'+esc(f.path)+'" data-copy-image-name="'+esc(f.name||'Görsel')+'" title="'+esc((f.name||'Görsel')+' · Büyütmek için tıkla, kopyalamak için sağ tıkla')+'"><img class="ctx-sent-image" hidden data-image="'+esc(f.path)+'" alt="'+esc(f.name||'Görsel')+'"><span class="ctx-sent-fallback" aria-hidden="true">'+icon('image')+'</span></button>').join('')+'</div>';
}
export function messageContext(task,opts={}){
  if(!task)return '';
  const includeImages=opts.includeImages===true;
  const nonImageFiles=(task.files||[]).filter(f=>includeImages||!IMAGE_FILE_RE.test(f.name||f.path||''));
  const entries=[...nonImageFiles.map(f=>['paperclip',f.name]),...(task.folders||[]).map(f=>['folder',f]),...(task.plan?[['list-checks','Plan modu']]:[]),...(task.goal?[['target',task.goal]]:[])];
  const images=includeImages?messageImages(task):'';
  const chips=entries.length?'<div class="chips">'+entries.map(([key,value])=>'<span class="badge">'+icon(key)+esc(value)+'</span>').join('')+'</div>':'';
  return images+chips;
}


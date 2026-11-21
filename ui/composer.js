import {esc,icon,stamp} from './shared.js';
const api=(op,p)=>window.katman.do(op,p);
export function contextFor(t={}){
  return {files:[...(t.files||[])],folders:[...(t.folders||[])],plan:!!t.plan,goal:t.goal||''};
}
const contexts=new Map();
export function chatContext(project,id){const k=JSON.stringify([project,id]);if(!contexts.has(k))contexts.set(k,contextFor());return contexts.get(k)}
export function bindContext(host,ctx,fail,dropHost=host){
  const draw=()=>{
    const open=host.querySelector('details')?.open,goalShown=ctx.goal||host.querySelector('[data-goal]')?.hidden===false;
    host.innerHTML='<div class="ctx-chips"></div><div class="ctx-tools"><details '+(open?'open':'')+'><summary aria-label="Mesaja ekle">'+icon('plus')+' Ekle</summary><div class="ctx-menu"><button type="button" data-action="attach">'+icon('paperclip')+'Dosya veya görsel</button><button type="button" data-folder>'+icon('folder')+'Proje klasörü</button><button type="button" data-setgoal>'+icon('target')+'Hedef</button></div></details><label class="ctx-plan"><input type="checkbox" '+(ctx.plan?'checked':'')+'>Plan modu</label><small>Dosyaları buraya bırak</small></div><label class="field" data-goal '+(goalShown?'':'hidden')+'>Teslim hedefi<input maxlength="2000" placeholder="Başarı ölçütünü yaz" value="'+esc(ctx.goal)+'"></label>';
    host.querySelector('[data-goal] input').oninput=e=>ctx.goal=e.target.value;
    host.querySelector('.ctx-plan input').onchange=e=>ctx.plan=e.target.checked;
    const chips=host.querySelector('.ctx-chips');
    for(const [kind,items] of [['files',ctx.files],['folders',ctx.folders]])items.forEach((item,i)=>{
      const chip=document.createElement('div');chip.className='ctx-chip';const name=kind==='files'?item.name:item;
      chip.innerHTML='<button type="button" data-preview="'+i+'" title="'+esc(name)+'">'+icon(kind==='files'?'file':'folder')+'<span>'+esc(name)+'</span></button><button type="button" aria-label="Eki kaldır">'+icon('x')+'</button>';chips.append(chip);
      chip.lastElementChild.onclick=()=>{items.splice(i,1);draw()};
      if(kind==='files'){
        const preview=()=>api('previewAttachment',{path:item.path});
        if(/\.(png|jpe?g|webp|gif)$/i.test(name))thumbnail(item.path).then(src=>{if(!src||!chip.isConnected)return;const img=document.createElement('img');img.src=src;img.alt='';chip.firstElementChild.prepend(img)}).catch(e=>fail(e));
        chip.firstElementChild.onclick=async()=>{try{const p=await preview();const panel=document.createElement('dialog');panel.className='ctx-preview';panel.innerHTML='<header class="dialog-head"><h3>'+esc(name)+'</h3><button type="button" aria-label="Kapat">×</button></header><div class="dialog-body">'+(p.image?'<img class="preview-img" src="'+p.image+'" alt="'+esc(name)+'">':'<pre class="code">'+esc(p.text)+'</pre>')+'</div>';document.body.append(panel);panel.querySelector('button').onclick=()=>panel.close();panel.onclose=()=>panel.remove();panel.showModal()}catch(e){fail(e)}};
      }else chip.firstElementChild.disabled=true;
    });
    host.querySelector('[data-action="attach"]').onclick=async()=>{try{host.querySelector('details').open=false;ctx.files.push(...await api('attachments'));draw()}catch(e){fail(e)}};
    host.querySelector('[data-folder]').onclick=async()=>{try{host.querySelector('details').open=false;const rel=await api('contextFolder');if(rel&&!ctx.folders.includes(rel))ctx.folders.push(rel);draw()}catch(e){fail(e)}};
    host.querySelector('[data-setgoal]').onclick=()=>{host.querySelector('details').open=false;host.querySelector('[data-goal]').hidden=false;host.querySelector('[data-goal] input').focus()};
  };
  draw();dropHost.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dropHost.classList.add('ctx-drag')}};
  dropHost.ondragleave=e=>{if(!dropHost.contains(e.relatedTarget))dropHost.classList.remove('ctx-drag')};
  dropHost.ondrop=async e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();e.stopPropagation();dropHost.classList.remove('ctx-drag');try{ctx.files.push(...await window.katman.dropFiles([...e.dataTransfer.files]));draw()}catch(err){fail(err)}};
}
const duration=ms=>{const sec=Math.max(0,Math.floor(ms/1000));return Math.floor(sec/60)+' dk '+String(sec%60).padStart(2,'0')+' sn'};
export function trace(s,target){
  const task=s.tasks.filter(t=>t.target===target&&s.feed.some(e=>e.task===t.id&&e.type==='turn-start')).at(-1);
  if(!task)return '';
  const events=s.feed.filter(e=>e.task===task.id),starts=events.filter(e=>e.type==='turn-start'),ends=new Map(events.filter(e=>e.type==='turn-end').map(e=>[e.span,e]));
  const names=id=>s.agents.find(a=>a.id===id)?.name||'Ajan',depth=new Map();
  return '<details class="ctx-trace" open><summary>'+icon('git-branch')+'Çalışma ağacı · '+esc(task.title)+'</summary>'+starts.map(e=>{
    const level=Math.min(6,Math.max(-1,...(e.parents||[]).map(p=>depth.get(p)??-1))+1);depth.set(e.span,level);
    const end=ends.get(e.span),live=!end&&s.running.includes(task.id);
    return '<div class="ctx-branch" style="margin-left:'+level*12+'px"><b>'+esc(names(e.agent))+'</b><small>'+esc(e.title)+' · '+(end?duration(end.durationMs):live?'<time data-since="'+e.time+'">'+duration(Date.now()-e.time)+'</time>':'Kesildi')+'</small>'+(e.from?.length?'<small>'+esc(e.from.map(names).join(', '))+' → '+esc(names(e.agent))+'</small>':'')+'</div>';
  }).join('')+'</details>';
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
export function roster(s,id,expanded=new Set(),mode=activityView()){
  const team=s.teams.find(t=>t.id===id),rows=mode==='detayli'?DETAIL_ROWS:SUMMARY_ROWS;
  return (mode==='ozet'?progress(s,id):'')+(team?.members||[id]).map(key=>{
    const agent=s.agents.find(a=>a.id===key);
    if(!agent)return '';
    const busy=s.busy[key],events=s.feed.filter(e=>e.agent===key);
    const total=events.filter(e=>e.type==='turn-end').reduce((sum,e)=>sum+(e.durationMs||0),0);
    const recent=events.filter(e=>!busy||e.task===busy.task).slice(-rows).reverse(),kind=busy&&s.live?.[key]?.kind;
    const time=busy?'<time data-since="'+busy.since+'" data-total="'+total+'">'+duration(total+Date.now()-busy.since)+'</time>':duration(total);
    return '<details class="agent-activity" data-activity="'+esc(key)+'" '+(!team||expanded.has(key)?'open':'')+'><summary><i class="dot '+(busy?'warm':'off')+'"></i><b>'+esc(agent.name)+'</b>'+(kind?'<span class="activity-kind">'+esc(kind)+'</span>':'')+'<small>'+time+'</small></summary><div class="agent-activity-log">'+
      (busy?'<strong>'+esc(busy.activity||busy.stage)+'</strong>':'<strong>Boşta</strong>')+
      (recent.map(e=>'<div><small>'+new Date(e.time).toLocaleTimeString('tr')+' · '+esc(e.title)+'</small>'+(e.detail&&mode==='detayli'?'<p>'+esc(e.detail)+'</p>':e.detail?'<p>'+esc(String(e.detail).slice(0,140))+'</p>':'')+'</div>').join('')||'<small>Henüz işlem kaydı yok.</small>')+'</div></details>';
  }).join('');
}
setInterval(()=>document.querySelectorAll('time[data-since]').forEach(el=>el.textContent=duration(Date.now()-Number(el.dataset.since)+Number(el.dataset.total||0))),1000);
const thumbs=new Map();
function thumbnail(path){
  if(!thumbs.has(path)){if(thumbs.size>=64)thumbs.delete(thumbs.keys().next().value);thumbs.set(path,api('attachmentThumb',{path}).catch(()=>''))}
  return thumbs.get(path);
}
export function hydrateMessageImages(root){
  const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;const img=entry.target.firstElementChild;observer.unobserve(entry.target);thumbnail(img.dataset.image).then(src=>{if(src&&img.isConnected){img.src=src;img.hidden=false}})}},{root});
  for(const img of root.querySelectorAll('[data-image]'))observer.observe(img.parentElement);
  return ()=>observer.disconnect();
}
export function messageContext(task){
  if(!task)return '';
  const entries=[...(task.files||[]).map(f=>['paperclip',f.name]),...(task.folders||[]).map(f=>['folder',f]),...(task.plan?[['list-checks','Plan modu']]:[]),...(task.goal?[['target',task.goal]]:[])];
  const images=(task.files||[]).filter(f=>/\.(png|jpe?g|webp|gif)$/i.test(f.name)).map(f=>'<button class="ctx-imagebutton" type="button" data-action="task" data-id="'+esc(task.id)+'" title="'+esc(f.name)+'"><img class="ctx-sent-image" hidden data-image="'+esc(f.path)+'" alt="'+esc(f.name)+'"></button>').join('');
  return entries.length?'<div class="ctx-sent">'+images+'</div><div class="chips">'+entries.map(([key,value])=>'<span class="badge">'+icon(key)+esc(value)+'</span>').join('')+'</div>':'';
}


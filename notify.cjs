// Masaüstü bildirimleri: durumdaki yeni olayları bulur. Saf mantık; Electron'a dokunmaz.
const BODY_MAX=160,SEEN_MAX=2000;

const clip=(text,max=BODY_MAX)=>{const t=String(text||'').replace(/\s+/g,' ').trim();return t.length>max?t.slice(0,max-1)+'…':t};

function ownerName(s,target){
  return s.agents.find(a=>a.id===target)?.name||s.teams.find(t=>t.id===target)?.name||'Katman';
}

// Her olay için kararlı bir anahtar: aynı olay ikinci kez bildirilmez.
function events(s){
  const out=[];
  for(const t of s.tasks||[]){
    if(!t.target)continue;
    const who=ownerName(s,t.target);
    if(t.status==='Bitti')out.push({key:'done:'+t.id,target:t.target,title:who+' · Görev bitti',body:clip(t.title)});
    else if(t.quotaWait)out.push({key:'quota:'+t.id+':'+t.quotaWait.until,target:t.target,title:who+' · Kota beklemesi',body:clip('Kota dolunca otomatik devam edecek: '+t.title)});
    else if(t.status==='Beklemede'&&t.error&&!t.queued)out.push({key:'error:'+t.id+':'+clip(t.error,60),target:t.target,title:who+' · Görev durdu',body:clip(t.error)});
  }
  for(const d of s.decisions||[]){
    const task=(s.tasks||[]).find(t=>t.id===d.task),target=task?.target||d.agent;
    if(d.kind==='plan'&&d.status==='Onay bekliyor')out.push({key:'plan:'+d.id,target,title:ownerName(s,d.agent)+' · Plan onayı bekliyor',body:clip(d.title)});
    else if(d.status==='Yanıt bekleniyor')out.push({key:'ask:'+d.id,target,title:ownerName(s,d.agent)+' · Soru soruyor',body:clip(d.title)});
  }
  return out;
}

// seen: önceki anahtarlar (Set, yerinde güncellenir). seed=true ise yalnız tohumlar, bildirim döndürmez.
function fresh(s,seen,{seed=false}={}){
  const list=events(s).filter(e=>!seen.has(e.key));
  for(const e of list)seen.add(e.key);
  if(seen.size>SEEN_MAX)for(const k of [...seen].slice(0,seen.size-SEEN_MAX))seen.delete(k);
  return seed?[]:list;
}

// Pencere arka planda mı? (yok, gizli, simge durumunda veya odaksız)
const background=win=>!win||win.isDestroyed?.()||!win.isVisible()||win.isMinimized()||!win.isFocused();

module.exports={events,fresh,background,clip};

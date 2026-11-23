// Yarıda kalan görev: hata kutusu + "Kaldığı yerden devam" düğmesi; kota beklemesinde geri sayım.
import {btn,esc,idAttr} from './shared.js';

// A task can resume when it stopped mid-run ('Beklemede'), not when it was never started.
export const canResume=task=>!!task&&task.status==='Beklemede'&&!task.queued;

const two=n=>String(n).padStart(2,'0');
// Kalan süre: "1 sa 05 dk", "4 dk 09 sn", "12 sn"
export function remaining(ms){
  const s=Math.max(0,Math.ceil(ms/1000)),h=Math.floor(s/3600),m=Math.floor(s%3600/60),sec=s%60;
  if(h)return h+' sa '+two(m)+' dk';
  if(m)return m+' dk '+two(sec)+' sn';
  return sec+' sn';
}

function quotaBox(task,now){
  const w=task.quotaWait,at=new Date(w.until).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});
  const why=w.known?'Kota '+at+' sularında sıfırlanıyor.':'Sıfırlanma saati bildirilmedi; '+at+' sularında denenecek.';
  return '<div class="work-error quota-wait" role="status" aria-live="polite">'
    +'<span class="work-error-text"><b>Kota doldu.</b> '+esc(why)+' Deneme '+esc(String(task.quotaTries||1))+'/3, aynı oturum sürdürülür.</span>'
    +'<span class="quota-count" data-until="'+esc(String(w.until))+'">'+esc(remaining(w.until-now))+'</span>'
    +btn('resume','Şimdi dene','rotate-cw','work-resume',idAttr(task.id))
    +btn('quotaCancel','Beklemeyi iptal et','x','work-resume ghost',idAttr(task.id))+'</div>';
}

export function issueBox(task,issue,now=Date.now()){
  if(task?.quotaWait&&task.status==='Beklemede')return quotaBox(task,now);
  const text='<span class="work-error-text">'+esc(issue)+'</span>';
  if(!canResume(task))return '<div class="work-error" role="status">'+text+'</div>';
  const same=!!task.native;
  const hint=same?'Aynı CLI oturumu sürdürülür; görev yeniden gönderilmez.':'Önceki oturum yok; ajan mevcut değişikliklere bakıp devam eder.';
  return '<div class="work-error resumable" role="status">'+text
    +btn('resume','Kaldığı yerden devam','rotate-cw','work-resume',idAttr(task.id)+' title="'+esc(hint)+'"')+'</div>';
}

// Geri sayımları saniyede bir günceller; tam yeniden çizim gerekmez.
let ticker=null;
export function tickQuota(root=document){
  const nodes=[...root.querySelectorAll('.quota-count[data-until]')];
  for(const n of nodes)n.textContent=remaining(Number(n.dataset.until)-Date.now());
  if(nodes.length&&!ticker)ticker=setInterval(()=>{if(!tickQuota(root)){clearInterval(ticker);ticker=null}},1000);
  return nodes.length;
}

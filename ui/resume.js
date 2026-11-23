// Yarıda kalan görev: hata kutusu + "Kaldığı yerden devam" düğmesi; limit dolumunda 1 dakikada bir otomatik kontrol geri sayımı.
import {btn,esc,icon,idAttr,registry} from './shared.js';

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

function engineLabel(id){
  return registry[id]?.name||(id||'Motor');
}

export function renderQuotaBanner({wait,tries=1,error='',resumeAction='resume',cancelAction='quotaCancel',stopAction='stop',targetId='',now=Date.now()}){
  if(!wait)return '';
  const eng=engineLabel(wait.engine);
  const count=Math.max(1,Number(wait.tries||tries||1));
  if(wait.checking){
    return '<div class="work-error quota-wait is-checking" role="status" aria-live="polite">'
      +'<div class="quota-wait-main">'
        +'<div class="quota-wait-head">'
          +'<span class="quota-pulse" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
          +'<span class="quota-status-pill is-checking">Limit kontrol ediliyor…</span>'
          +'<span class="quota-engine-pill">'+esc(eng)+'</span>'
          +'<span class="quota-try-pill">Kontrol #'+esc(String(count))+'</span>'
        +'</div>'
        +'<p class="quota-wait-sub">'+esc(eng)+' limiti şu an sınanıyor. Limit yenilendiyse oturum kaldığı yerden otomatik devam edecek; yenilenmediyse 1 dakika geri sayımı yeniden başlayacak.</p>'
      +'</div>'
      +'<div class="quota-wait-actions">'
        +(stopAction&&targetId?btn(stopAction,'Durdur','square','work-resume ghost',idAttr(targetId)):'')
      +'</div>'
    +'</div>';
  }
  const leftMs=Math.max(0,(Number(wait.until)||now)-now);
  const shortWait=(Number(wait.pollMs)||60000)<50000||leftMs<50000&&wait.known&&wait.resetAt&&wait.resetAt<=wait.until;
  const intervalCopy=shortWait?'Kısa süre sonra limit kontrol edilecektir.':'Bir dakika sonra limit kontrol edilecektir.';
  const resetHint=wait.known&&wait.resetAt
    ?'Sağlayıcı tahmini sıfırlanma: '+new Date(wait.resetAt).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})+' · Her dakika otomatik kontrol edilir.'
    :'Sıfırlanma saati bildirilmedi; her dakika otomatik kontrol edilir.';
  const cleanErr=String(error||wait.error||'').trim().slice(0,220);
  return '<div class="work-error quota-wait" role="status" aria-live="polite">'
    +'<div class="quota-wait-main">'
      +'<div class="quota-wait-head">'
        +'<span class="quota-dot" aria-hidden="true"></span>'
        +'<span class="quota-status-pill">Limit kontrol ediliyor</span>'
        +'<span class="quota-engine-pill">'+esc(eng)+'</span>'
        +'<span class="quota-try-pill">Kontrol #'+esc(String(count))+'</span>'
      +'</div>'
      +'<div class="work-error-text"><b>Kota doldu.</b> '+esc(intervalCopy)+' <span class="quota-hint">'+esc(resetHint)+'</span></div>'
      +(cleanErr?'<div class="quota-raw-err" title="'+esc(cleanErr)+'">'+icon('triangle-alert')+'<span>'+esc(cleanErr)+'</span></div>':'')
    +'</div>'
    +'<div class="quota-wait-actions">'
      +'<span class="quota-count" data-until="'+esc(String(wait.until))+'">'+esc(leftMs>0?remaining(leftMs):'Kontrol ediliyor…')+'</span>'
      +btn(resumeAction,'Şimdi dene','rotate-cw','work-resume',idAttr(targetId))
      +btn(cancelAction,'Beklemeyi iptal et','x','work-resume ghost',idAttr(targetId))
    +'</div>'
  +'</div>';
}

function quotaBox(task,now){
  return renderQuotaBanner({
    wait:task.quotaWait,
    tries:task.quotaTries||1,
    error:task.error,
    resumeAction:'resume',
    cancelAction:'quotaCancel',
    stopAction:'stop',
    targetId:task.id,
    now
  });
}

export function normalQuotaBox(chat,now=Date.now()){
  if(!chat?.quotaWait)return '';
  return renderQuotaBanner({
    wait:chat.quotaWait,
    tries:chat.quotaTries||1,
    error:chat.quotaWait.error||chat.messages?.at(-1)?.error||'',
    resumeAction:'normalChatResume',
    cancelAction:'normalChatQuotaCancel',
    stopAction:'normalChatStop',
    targetId:chat.id,
    now
  });
}

export function issueBox(task,issue,now=Date.now()){
  if(task?.quotaWait&&(task.status==='Beklemede'||task.quotaWait.checking))return quotaBox(task,now);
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
  const scope=root?.isConnected===false?document:root;
  const nodes=[...scope.querySelectorAll('.quota-count[data-until]')];
  for(const n of nodes){
    const left=Number(n.dataset.until)-Date.now();
    n.textContent=left<=0?'Kontrol ediliyor…':remaining(left);
    n.classList.toggle('is-zero',left<=0);
  }
  if(nodes.length&&!ticker)ticker=setInterval(()=>{if(!tickQuota(document)){clearInterval(ticker);ticker=null}},1000);
  return nodes.length;
}

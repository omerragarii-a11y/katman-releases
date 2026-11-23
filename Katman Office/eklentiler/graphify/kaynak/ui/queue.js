// Mesaj kuyruğu: ajan meşgulken gönderilen mesajlar sırayla bekler, iş bitince otomatik başlar.
import {esc,icon,btn,idAttr} from './shared.js';

const PREVIEW_CHARS=280;

export function queuedFor(s,target,session=''){
  return (s.tasks||[]).filter(t=>t.queued&&t.target===target&&(t.session||'')===(session||'')).sort((a,b)=>a.queued-b.queued);
}

// Hedefin ajanı çalışıyorsa düğme mesajı sıraya alır.
export function busyRun(s,target){
  return (s.tasks||[]).find(t=>(s.running||[]).includes(t.id)&&t.target===target)||null;
}

export function sendButton(busy,target){
  const label=busy?'Sıraya ekle':'Gönder';
  const title=busy?'Ajan meşgul: mesaj sıraya alınır, iş bitince otomatik gönderilir':'Gönder';
  return `<button type="submit" class="primary conversation-send" ${target?'':'disabled'} title="${title}">${icon(busy?'list-ordered':'send')}<span>${label}</span></button>`;
}

export function queueList(s,target,session=''){
  const items=queuedFor(s,target,session);
  if(!items.length)return '';
  const text=t=>{const d=t.description||t.title||'';return d.length>PREVIEW_CHARS?d.slice(0,PREVIEW_CHARS)+'…':d};
  const row=(t,i)=>`<li class="queue-item">${icon('clock')}<span class="queue-pos">${i+1}</span><span class="queue-text">${esc(text(t))}</span>${btn('unqueue','','x','icon-btn mini',idAttr(t.id)+' title="Sıradan çıkar" aria-label="Sıradan çıkar"')}</li>`;
  return `<section class="queue-list" aria-label="Sıradaki mesajlar"><header>${icon('list-ordered')}<b>Sırada ${items.length} mesaj</b><small>Ajan boşalınca sırayla gönderilir</small></header><ol>${items.map(row).join('')}</ol></section>`;
}

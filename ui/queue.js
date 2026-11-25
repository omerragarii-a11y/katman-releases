// Mesaj kuyruğu: çalışma sürerken gönderilen mesajlar giriş kutusunun üstünde açılır/kapanır şeritte bekler, iş bitince otomatik başlar.
import {esc,icon,btn,idAttr} from './shared.js';

const PREVIEW_CHARS=280;
const IMAGE_RE=/\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif)$/i;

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
  const nowBtn=busy?`<button type="button" id="chatSendNowBtn" class="send-now-icon-btn" ${target?'':'disabled'} title="Mevcut işlemi durdur ve bu mesajı hemen gönder" aria-label="Mevcut işlemi durdur ve hemen gönder">${icon('zap')}</button>`:'';
  return `<span class="send-btn-group">${nowBtn}<button type="submit" class="primary conversation-send" ${target?'':'disabled'} title="${title}">${icon(busy?'list-ordered':'send')}<span>${label}</span></button></span>`;
}

function renderThumbs(files=[],folders=[]){
  const imgs=(files||[]).filter(f=>f?.path&&IMAGE_RE.test(f.name||f.path));
  const others=(files||[]).filter(f=>!IMAGE_RE.test(f?.name||f?.path||'')).length+(folders||[]).length;
  if(!imgs.length&&!others)return '';
  const shown=imgs.slice(0,3).map(f=>`<span class="queue-thumb" title="${esc(f.name||'Görsel')}"><img class="queue-thumb-img" hidden data-image="${esc(f.path)}" alt="${esc(f.name||'Görsel')}"><span class="queue-thumb-fallback" aria-hidden="true">${icon('image')}</span></span>`).join('');
  const extra=imgs.length>3?`<span class="queue-thumb-more">+${imgs.length-3}</span>`:'';
  const fileBadge=others?`<span class="queue-file-pill" title="${others} ek dosya/klasör">${icon('paperclip')}${others}</span>`:'';
  return `<span class="queue-media">${shown}${extra}${fileBadge}</span>`;
}

const MODE_LABELS={normal:'Normal sohbet',individual:'Bireysel ajan',team:'Ekip'};

function waitBadgeHtml(w){
  if(!w||w.reason!=='workdir-busy')return '';
  const who=[MODE_LABELS[w.holderMode]||'',w.holderSession||''].filter(Boolean).join(' · ');
  const files=Array.isArray(w.files)&&w.files.length?' · Dosya: '+w.files.slice(0,3).join(', '):'';
  return `<small class="queue-wait-reason" data-wait-reason="workdir-busy">${icon('lock')}Ortak klasör yazma kilidi bekleniyor · Aktif: ${esc(who||'Başka oturum')}${esc(files)}</small>`;
}

function renderDock({items,open=true,subtitle='Çalışma bitince sırayla gönderilir',actions}){
  if(!items.length)return '';
  const isOpen=open!==false;
  const activeWait=items.find(it=>it.waitInfo?.reason==='workdir-busy')?.waitInfo||null;
  const effectiveSub=activeWait
    ?`Ortak klasörde ${[MODE_LABELS[activeWait.holderMode],activeWait.holderSession].filter(Boolean).join(' · ')} yazıyor${activeWait.files?.length?' ('+activeWait.files.slice(0,2).join(', ')+')':''} · bitince otomatik başlar`
    :subtitle;
  const rows=items.map((item,i)=>{
    const raw=String(item.text||'').replace(/\s+/g,' ').trim();
    const preview=raw.length>PREVIEW_CHARS?raw.slice(0,PREVIEW_CHARS)+'…':raw;
    const isFirst=i===0,isLast=i===items.length-1;
    return `<li class="queue-item${item.waitInfo?.reason==='workdir-busy'?' is-workdir-wait':''}" data-queue-item="${esc(item.id)}">
      ${renderThumbs(item.files,item.folders)}
      <span class="queue-text" title="${esc(preview)}">${esc(preview||'Ekli dosya')}${waitBadgeHtml(item.waitInfo)}</span>
      <span class="queue-actions">
        ${btn(actions.move,'','chevron-up','queue-act-btn',actions.attr(item)+' data-dir="up" title="Yukarı taşı" aria-label="Yukarı taşı"'+(isFirst?' disabled':''))}
        ${btn(actions.move,'','chevron-down','queue-act-btn',actions.attr(item)+' data-dir="down" title="Aşağı taşı" aria-label="Aşağı taşı"'+(isLast?' disabled':''))}
        ${btn(actions.sendNow,'','arrow-right','queue-act-btn is-send',actions.attr(item)+' title="Şimdi gönder" aria-label="Şimdi gönder"')}
        ${btn(actions.edit,'','pencil','queue-act-btn',actions.attr(item)+' title="Düzenle" aria-label="Düzenle"')}
        ${btn(actions.remove,'','trash-2','queue-act-btn is-del',actions.attr(item)+' title="Sıradan çıkar" aria-label="Sıradan çıkar"')}
      </span>
    </li>`;
  }).join('');
  return `<section class="queue-list queue-dock${isOpen?' is-open':' is-collapsed'}${activeWait?' is-workdir-wait':''}" aria-label="Sıradaki mesajlar">
    <button type="button" class="queue-dock-head" data-action="queueToggle" aria-expanded="${isOpen?'true':'false'}">
      <span class="queue-dock-title">
        <b>Sıradaki Mesajlar</b>
        <span class="queue-dock-count">${items.length}</span>
        <small>${esc(effectiveSub)}</small>
      </span>
      <span class="queue-dock-chevron" aria-hidden="true">${icon(isOpen?'chevron-down':'chevron-up')}</span>
    </button>
    ${isOpen?`<ol class="queue-dock-list">${rows}</ol>`:''}
  </section>`;
}

export function queueList(s,target,session='',opts={}){
  const items=queuedFor(s,target,session).map(t=>({
    id:t.id,
    text:t.description||t.title||'',
    files:t.files||[],
    folders:t.folders||[],
    waitInfo:t.waitInfo||null
  }));
  return renderDock({
    items,
    open:opts.open!==false,
    subtitle:'Ajan boşalınca sırayla gönderilir',
    actions:{
      move:'queueMove',
      sendNow:'queueSendNow',
      edit:'queueEdit',
      remove:'unqueue',
      attr:item=>idAttr(item.id)
    }
  });
}

export function normalQueueList(chat,opts={}){
  const items=(chat?.queue||[]).map(q=>({
    id:q.id,
    text:q.text||'',
    files:q.files||[],
    folders:q.folders||[],
    waitInfo:q.waitInfo||null
  }));
  return renderDock({
    items,
    open:opts.open!==false,
    subtitle:'Yanıt bitince sırayla gönderilir',
    actions:{
      move:'normalChatQueueMove',
      sendNow:'normalChatQueueSendNow',
      edit:'normalChatQueueEdit',
      remove:'normalChatUnqueue',
      attr:item=>'data-id="'+esc(chat.id)+'" data-queue="'+esc(item.id)+'"'
    }
  });
}

// Sohbet görev/tur minimapi: sohbetin sol kenarında nokta şeridi, üzerine gelince görev+yanıt önizleme kartı, tıklayınca o göreve kaydırma.
import {esc} from './shared.js';

function cleanSnippet(text,max=180){
  const s=String(text||'').replace(/```[\s\S]*?```/g,' [kod] ').replace(/\s+/g,' ').trim();
  return s.length>max?s.slice(0,max-1).trimEnd()+'…':s;
}

function clockTime(ts){
  if(!ts)return '';
  try{return new Date(ts).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})}
  catch{return ''}
}

// Normal CLI mesajlarından (user + onu izleyen assistant yanıtı) tur listesi çıkarır.
export function normalChatTurns(messages=[]){
  const turns=[];
  for(let i=0;i<messages.length;i++){
    const m=messages[i];
    if(!m||m.role!=='user')continue;
    let reply=null,replyIdx=-1;
    for(let j=i+1;j<messages.length;j++){
      if(messages[j]?.role==='user')break;
      if(messages[j]?.role==='assistant'){reply=messages[j];replyIdx=j}
    }
    turns.push({
      id:'turn-'+String(m.id||i),
      replyId:reply&&!reply.running?'reply-'+String(reply.id||replyIdx):'',
      prompt:cleanSnippet(m.text||'Ekli dosya',130),
      reply:reply?.running?'Yanıt hazırlanıyor…':cleanSnippet(reply?.text||reply?.error||'',190),
      time:m.time||reply?.time||0
    });
  }
  return turns;
}

// Ekip / Bireysel sohbet mesajlarından (user + onu izleyen son ajan yanıtı) tur listesi çıkarır.
export function agentChatTurns(messages=[],tasks=[]){
  const taskMap=new Map((tasks||[]).map(t=>[t.id,t]));
  const turns=[];
  for(let i=0;i<messages.length;i++){
    const m=messages[i];
    if(!m||m.who!=='user')continue;
    let reply=null,replyIdx=-1;
    for(let j=i+1;j<messages.length;j++){
      if(messages[j]?.who==='user')break;
      if(messages[j]?.who&&messages[j].who!=='user'){reply=messages[j];replyIdx=j}
    }
    const taskObj=m.task?taskMap.get(m.task):null;
    const rawPrompt=taskObj&&m.text===taskObj.title+'\n'+taskObj.description&&taskObj.description.startsWith(taskObj.title)
      ?taskObj.description
      :m.text;
    turns.push({
      id:'turn-'+String(m.id||m.task||i),
      replyId:reply?'reply-'+String(reply.id||reply.time||replyIdx):'',
      prompt:cleanSnippet(rawPrompt||taskObj?.title||'Görev',130),
      reply:cleanSnippet(reply?.text||taskObj?.error||(taskObj?.status==='Yapılıyor'?'Çalışıyor…':''),190),
      time:m.time||taskObj?.created||0
    });
  }
  return turns;
}

export function turnRailHtml(turns=[]){
  if(!Array.isArray(turns)||turns.length<2)return '';
  const total=turns.length;
  const lastIdx=total-1;
  const rows=turns.map((t,idx)=>{
    const common=`data-turn-index="${idx+1}" data-turn-total="${total}" data-turn-time="${esc(clockTime(t.time))}"`;
    const taskDot=`<button type="button" class="turn-rail-dot${idx===lastIdx&&!t.replyId?' is-active':''}" data-turn-kind="task" data-turn-jump="${esc(t.id)}" ${common} data-turn-prompt="${esc(t.prompt)}" data-turn-reply="${esc(t.reply||'Yanıt bekleniyor…')}" aria-label="Görev ${idx+1} / ${total}: ${esc(t.prompt.slice(0,60))}"></button>`;
    const reportDot=t.replyId
      ?`<button type="button" class="turn-rail-dot is-report${idx===lastIdx?' is-active':''}" data-turn-kind="report" data-turn-jump="${esc(t.replyId)}" ${common} data-turn-prompt="${esc(t.reply||'Rapor')}" data-turn-reply="${esc('Görev: '+t.prompt)}" aria-label="Rapor ${idx+1} / ${total}: ${esc((t.reply||'').slice(0,60))}"></button>`
      :'<span class="turn-rail-spacer" aria-hidden="true"></span>';
    return `<div class="turn-rail-row">${reportDot}${taskDot}</div>`;
  }).join('');
  return `<nav class="turn-rail" id="turnRail" aria-label="Görev ve rapor geçmişi gezinme">${rows}<div class="turn-rail-popover" id="turnRailPop" role="tooltip" hidden><span class="turn-rail-pop-kind"></span><strong class="turn-rail-pop-title"></strong><p class="turn-rail-pop-reply"></p><footer class="turn-rail-pop-foot"><span class="turn-rail-pop-idx"></span><time class="turn-rail-pop-time"></time></footer></div></nav>`;
}

export function bindTurnRail(logEl,railEl){
  if(!logEl||!railEl)return ()=>{};
  const pop=railEl.querySelector('#turnRailPop');
  const dots=[...railEl.querySelectorAll('.turn-rail-dot')];
  if(!dots.length)return ()=>{};

  let hideTimer=null;
  const showPop=dot=>{
    if(!pop||!dot)return;
    clearTimeout(hideTimer);
    const isReport=dot.dataset.turnKind==='report';
    pop.classList.toggle('is-report',isReport);
    pop.querySelector('.turn-rail-pop-kind').textContent=isReport?'Yapay zekâ raporu':'Görev';
    pop.querySelector('.turn-rail-pop-title').textContent=dot.dataset.turnPrompt||'';
    pop.querySelector('.turn-rail-pop-reply').textContent=dot.dataset.turnReply||'';
    pop.querySelector('.turn-rail-pop-idx').textContent=`${dot.dataset.turnIndex} / ${dot.dataset.turnTotal}`;
    pop.querySelector('.turn-rail-pop-time').textContent=dot.dataset.turnTime||'';
    pop.hidden=false;
    const railRect=railEl.getBoundingClientRect();
    const dotRect=dot.getBoundingClientRect();
    const popH=pop.offsetHeight||120;
    const rawTop=(dotRect.top-railRect.top)+(dotRect.height/2)-(popH/2);
    const minTop=Math.min(0,-railRect.top+60);
    const maxTop=Math.max(0,(railEl.parentElement?.clientHeight||400)-railRect.top-popH-12);
    pop.style.top=Math.round(Math.max(minTop,Math.min(rawTop,maxTop)))+'px';
  };
  const hidePop=()=>{
    clearTimeout(hideTimer);
    hideTimer=setTimeout(()=>{if(pop)pop.hidden=true},90);
  };

  const setActive=activeId=>{
    for(const d of dots)d.classList.toggle('is-active',d.dataset.turnJump===activeId);
  };

  const syncFromScroll=()=>{
    const anchors=[...logEl.querySelectorAll('[data-turn-anchor]')];
    if(!anchors.length)return;
    const logRect=logEl.getBoundingClientRect();
    const nearBottom=logEl.scrollHeight-logEl.scrollTop-logEl.clientHeight<48;
    if(nearBottom){setActive(anchors.at(-1).dataset.turnAnchor);return}
    let current=anchors[0].dataset.turnAnchor;
    for(const a of anchors){
      const top=a.getBoundingClientRect().top-logRect.top;
      if(top<=logRect.height*0.35)current=a.dataset.turnAnchor;
      else break;
    }
    setActive(current);
  };

  const onEnter=e=>{
    const dot=e.target.closest('.turn-rail-dot');
    if(dot)showPop(dot);
  };
  const onLeave=e=>{
    if(e.relatedTarget&&railEl.contains(e.relatedTarget))return;
    hidePop();
  };
  const onFocus=e=>{
    const dot=e.target.closest('.turn-rail-dot');
    if(dot)showPop(dot);
  };
  const onClick=e=>{
    const dot=e.target.closest('.turn-rail-dot');
    if(!dot)return;
    const targetId=dot.dataset.turnJump;
    const anchor=logEl.querySelector(`[data-turn-anchor="${CSS.escape(targetId)}"]`);
    if(!anchor)return;
    setActive(targetId);
    anchor.scrollIntoView({behavior:'smooth',block:'start'});
    anchor.classList.remove('is-turn-flash');
    void anchor.offsetWidth;
    anchor.classList.add('is-turn-flash');
    setTimeout(()=>anchor.classList.remove('is-turn-flash'),1100);
  };

  railEl.addEventListener('pointerover',onEnter);
  railEl.addEventListener('pointerout',onLeave);
  railEl.addEventListener('focusin',onFocus);
  railEl.addEventListener('focusout',hidePop);
  railEl.addEventListener('click',onClick);
  logEl.addEventListener('scroll',syncFromScroll,{passive:true});
  syncFromScroll();

  return ()=>{
    clearTimeout(hideTimer);
    railEl.removeEventListener('pointerover',onEnter);
    railEl.removeEventListener('pointerout',onLeave);
    railEl.removeEventListener('focusin',onFocus);
    railEl.removeEventListener('focusout',hidePop);
    railEl.removeEventListener('click',onClick);
    logEl.removeEventListener('scroll',syncFromScroll);
  };
}

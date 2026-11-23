// Revizyonlar: görev akışındaki turlardan türetilen tur geçmişi. Hem bireysel hem ekip sohbetinde aynı veriyi kullanır.
import {esc,icon,btn,idAttr} from './shared.js';
import {TODO_META,todoProgress} from './todos.js';

const REWORK_TITLE='Düzeltme için geri gönderildi';
const PLAN_REVISION_STAGE='Planı revize ediliyor';
const OUTCOME_META=Object.freeze({ok:['circle-check','Tamam'],error:['circle-x','Hata'],cancelled:['square','Durduruldu']});

function duration(ms){
  if(!Number.isFinite(ms)||ms<0)return '';
  const sec=Math.round(ms/1000);
  return sec<60?sec+' sn':Math.floor(sec/60)+' dk '+String(sec%60).padStart(2,'0')+' sn';
}

// Bir görevin olaylarını revizyon turlarına böler. Saf fonksiyon; test edilebilir.
export function taskRevisions(feed,taskId){
  const rounds=[];let pending=null;
  const open=(reason,kind)=>{const round={n:rounds.length+1,reason,kind,turns:[]};rounds.push(round);return round};
  for(const e of feed.filter(f=>f.task===taskId)){
    if(e.type==='handoff'&&e.title===REWORK_TITLE){pending={reason:e.detail||'',kind:'rework',agent:e.agent};continue}
    if(e.type!=='turn-end')continue;
    const planRevision=e.stage===PLAN_REVISION_STAGE||e.title===PLAN_REVISION_STAGE;
    let round=rounds.at(-1);
    if(!round)round=open('','first');
    else if(pending){round=open(pending.reason,pending.kind);pending=null}
    else if(planRevision&&round.kind!=='plan')round=open('','plan');
    round.turns.push({agent:e.agent,stage:e.title,outcome:e.outcome||'ok',durationMs:e.durationMs,time:e.time});
  }
  return rounds;
}

export function conversationRevisions(view){
  return (view.tasks||[]).map(task=>({task,rounds:taskRevisions(view.feed||[],task.id)})).filter(r=>r.rounds.length).reverse();
}

function agentName(view,id){return view.agents?.find(a=>a.id===id)?.name||'Ajan'}

function roundHtml(view,round,last){
  const label={first:'İlk tur',rework:'Düzeltme',plan:'Plan revizyonu'}[round.kind];
  const turns=round.turns.map(t=>{
    const [ico,text]=OUTCOME_META[t.outcome]||OUTCOME_META.ok;
    return '<li class="rev-turn rev-'+esc(t.outcome)+'">'+icon(ico)+'<b>'+esc(agentName(view,t.agent))+'</b><span>'+esc(t.stage||'')+'</span><small title="'+esc(text)+'">'+esc(duration(t.durationMs))+'</small></li>';
  }).join('');
  return '<li class="rev-round'+(last?' is-last':'')+'"><header><span class="rev-badge">R'+round.n+'</span><b>'+label+'</b><small>'+round.turns.length+' tur</small></header>'+
    (round.reason?'<p class="rev-reason">'+esc(round.reason.slice(0,400))+'</p>':'')+'<ol class="rev-turns">'+turns+'</ol></li>';
}

export function revisionsHtml(view){
  const list=conversationRevisions(view);
  if(!list.length)return '<small class="records-empty">Bu konuşmada henüz tamamlanan tur yok.</small>';
  return list.map(({task,rounds},i)=>
    '<details class="rev-task"'+(i===0?' open':'')+'><summary><span>'+esc(task.title||'Görev')+'</span><small>'+esc(task.status||'')+'</small><span class="rev-count">'+rounds.length+' revizyon</span></summary>'+
    '<ol class="rev-rounds">'+rounds.map((r,j)=>roundHtml(view,r,j===rounds.length-1)).join('')+'</ol></details>'
  ).join('');
}

// Konuşmadaki tüm görevlerin yapılacak listeleri (yalnız en güncel değil).
export function todoHistoryHtml(view){
  const tasks=(view.tasks||[]).filter(t=>t.todos?.items?.length).reverse();
  if(!tasks.length)return '<small class="records-empty">Ajanlar bu konuşmada yapılacak listesi tutmadı.</small>';
  return tasks.map((task,i)=>{
    const {done,total}=todoProgress(task.todos.items);
    const rows=task.todos.items.map(t=>{const [ico,label]=TODO_META[t.status]||TODO_META.pending;return '<li class="todo-item todo-'+esc(t.status)+'" title="'+label+'">'+icon(ico)+'<span>'+esc(t.text)+'</span></li>'}).join('');
    return '<details class="rev-task"'+(i===0?' open':'')+'><summary><span>'+esc(task.title||'Görev')+'</span><small>'+esc(agentName(view,task.todos.agent))+'</small><span class="rev-count">'+done+'/'+total+'</span></summary><ol class="todo-list">'+rows+'</ol></details>';
  }).join('');
}

export const RECORD_TABS=Object.freeze(['revisions','reports','decisions','todos']);
const TAB_META=Object.freeze({revisions:['git-compare','Revizyonlar'],reports:['file-text','Raporlar'],decisions:['message-circle-question','Kararlar'],todos:['list-checks','Yapılacaklar']});

function decisionHtml(d){
  return '<article class="record"><small>'+esc(d.status)+'</small><div class="bodytext">'+esc(d.title)+'</div>'+esc(d.answer||d.detail||'')+(d.status==='Yanıt bekleniyor'?btn('answer','Yanıtla','reply','mini',idAttr(d.id)):'')+'</article>';
}

// Konuşma kayıtları penceresi: dört sekme, aynı içerik hem bireysel hem ekip sohbetinde.
export function recordsBody(view,decisions,reports,tab='revisions'){
  const active=RECORD_TABS.includes(tab)?tab:'revisions';
  const revCount=conversationRevisions(view).reduce((n,r)=>n+r.rounds.length,0);
  const counts={revisions:revCount,reports:reports.length,decisions:decisions.length,todos:(view.tasks||[]).filter(t=>t.todos?.items?.length).length};
  const panels={
    revisions:revisionsHtml(view),
    reports:reports.map(r=>btn('report',esc(r.title),'file-text','listbtn',idAttr(r.id))).join('')||'<small class="records-empty">Henüz teslim raporu yok.</small>',
    decisions:decisions.map(decisionHtml).join('')||'<small class="records-empty">Bu konuşmada henüz karar yok.</small>',
    todos:todoHistoryHtml(view)
  };
  const tabs=RECORD_TABS.map(key=>{const [ico,label]=TAB_META[key],on=key===active;
    return '<button type="button" role="tab" class="records-tab'+(on?' active':'')+'" id="records-tab-'+key+'" data-records-tab="'+key+'" aria-selected="'+on+'" aria-controls="records-'+key+'" tabindex="'+(on?0:-1)+'">'+icon(ico)+'<span>'+label+'</span><small>'+counts[key]+'</small></button>'}).join('');
  const body=RECORD_TABS.map(key=>'<section class="records-panel" role="tabpanel" id="records-'+key+'" aria-labelledby="records-tab-'+key+'"'+(key===active?'':' hidden')+'>'+panels[key]+'</section>').join('');
  return '<div class="records"><div class="records-tabs" role="tablist" aria-label="Konuşma kayıtları">'+tabs+'</div>'+body+'</div>';
}

// Sekme geçişi: tıklama ve ok tuşları (WAI-ARIA tabs). Seçilen sekmeyi onChange ile bildirir.
export function bindRecordTabs(root,onChange=()=>{}){
  const tabs=[...root.querySelectorAll('[data-records-tab]')];
  const select=tab=>{
    for(const t of tabs){const on=t===tab;t.classList.toggle('active',on);t.setAttribute('aria-selected',String(on));t.tabIndex=on?0:-1;root.querySelector('#'+t.getAttribute('aria-controls')).hidden=!on}
    tab.focus();onChange(tab.dataset.recordsTab);
  };
  root.querySelector('.records-tabs')?.addEventListener('click',e=>{const t=e.target.closest('[data-records-tab]');if(t)select(t)});
  root.querySelector('.records-tabs')?.addEventListener('keydown',e=>{
    const i=tabs.indexOf(document.activeElement);if(i<0)return;
    const next={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:tabs.length-1}[e.key];
    if(next===undefined)return;e.preventDefault();select(tabs[(next+tabs.length)%tabs.length]);
  });
}

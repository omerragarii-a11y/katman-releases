import {esc,icon,btn,label,option,stamp} from './shared.js';
import {modal} from './forms.js';
const api=(op,p)=>window.katman.do(op,p);
export function scope(s,target,session){
 const tasks=s.tasks.filter(t=>t.target===target&&(t.session||'')===session),ids=new Set(tasks.map(t=>t.id));
 return {...s,tasks,messages:s.messages.filter(m=>m.target===target&&(m.session??s.tasks.find(t=>t.id===m.task)?.session??'')===session),reports:s.reports.filter(r=>ids.has(r.task)),feed:s.feed.filter(f=>ids.has(f.task)),decisions:s.decisions.filter(d=>ids.has(d.task)),busy:Object.fromEntries(Object.entries(s.busy).filter(([,b])=>ids.has(b.task)))}
}
export function manage(s,target,current,select){
 const options=s.sessions.filter(v=>v.target===target);
 if(!options.some(v=>v.id===''))options.unshift({id:'',name:'Genel sohbet',pinned:false});
 options.sort((a,b)=>Number(b.pinned)-Number(a.pinned));
 const apply=async(mode,id,name)=>{
  const result=await api('session',{mode,id,name,target});
  const next=mode==='new'?result:mode==='delete'&&id===current?'':current;
  const state=await select(next,mode==='delete'?id:null);
  if(mode==='pin')manage(state,target,current,select);
 };
 const edit=v=>modal(v?'Oturumu yeniden adlandır':'Oturum oluştur',label('Oturum adı','<input name="name" required maxlength="80" autofocus value="'+esc(v?.name||'')+'">'),'<button class="primary">Kaydet</button>',f=>apply(v?'rename':'new',v?.id,f.get('name')));
 const rows=options.map(v=>{
  const controls=[['rename','Adlandır','pencil'],['pin',v.pinned?'Sabitlemeyi kaldır':'Sabitle','pin'],['delete','Sil','trash-2']];
  const buttons=controls.map(([mode,name,glyph])=>'<button class="icon-btn" type="button" aria-label="'+name+'" title="'+name+'" data-op="'+mode+'" data-key="'+esc(v.id)+'"'+(mode==='pin'?' aria-pressed="'+!!v.pinned+'"':'')+'>'+icon(glyph)+'</button>').join('');
  return '<div class="session-row mem-card"><button type="button" class="listbtn" data-switch="'+esc(v.id)+'">'+icon(v.pinned?'pin':'messages-square')+'<span>'+esc(v.name)+'</span>'+(current===v.id?'<small class="badge tint">Açık</small>':'')+'</button><div class="session-actions">'+buttons+'</div></div>';
 }).join('');
 modal('Sohbet oturumları','<div class="fields">'+rows+'</div>','<button type="button" class="primary" data-new>Yeni oturum</button>',null,{glyph:'messages-square'});
 const form=document.querySelector('#form');
 form.querySelector('[data-new]').onclick=()=>edit();
 for(const b of form.querySelectorAll('[data-switch]'))b.onclick=()=>{document.querySelector('#modal').close();void select(b.dataset.switch,null)};
 for(const b of form.querySelectorAll('[data-op]'))b.onclick=async()=>{
  const v=options.find(x=>x.id===b.dataset.key);
  if(b.dataset.op==='rename')return edit(v);
  if(b.dataset.op==='delete')return modal('Oturum silinsin mi?','<p>'+esc(v.name)+' sohbet geçmişi kaldırılacak.</p>'+(v.id===''?'<p>Yerine boş bir Genel sohbet açılacak.</p>':''),'<button class="danger">Sil</button>',()=>apply('delete',v.id));
  b.disabled=true;
  try{await apply('pin',v.id)}catch(error){form.querySelector('.form-error').textContent=error.message}finally{b.disabled=false}
 };
}
const SESSION_WARN_TOKENS=200000;
export function totals(s){const rows=s.tasks.flatMap(t=>t.metrics||[]),known=rows.filter(v=>v.known),priced=rows.filter(v=>typeof v.cost==='number'),raw=known.reduce((n,v)=>n+v.tokens,0);return {raw,tokens:known.length?raw.toLocaleString('tr-TR'):'—',price:priced.length?'$'+priced.reduce((n,v)=>n+v.cost,0).toFixed(4)+(priced.length<rows.length?' (kısmi)':''):'Bildirilmiyor',rows}}
export const overBudget=s=>totals(s).raw>=SESSION_WARN_TOKENS;
const BUDGET_WARN_RATIO=0.8;
// Takım oturumu bütçesi: motorun kullandığı aynı kaynak (team.limits + bu oturumdaki görev metrikleri). Sınır yoksa null.
export function teamBudget(s,team,session=''){
  const lim=team?.limits;if(!lim||(!lim.turns&&!lim.cost))return null;
  const rows=s.tasks.filter(t=>t.target===team.id&&(t.session||'')===(session||'')).flatMap(t=>t.metrics||[]);
  const turns=rows.length,priced=rows.filter(m=>typeof m.cost==='number'),cost=priced.reduce((n,m)=>n+m.cost,0);
  const ratio=Math.max(lim.turns?turns/lim.turns:0,lim.cost?cost/lim.cost:0);
  // Bazı CLI'lar maliyet bildirmez; o turlar bütçeye sayılamaz, kullanıcı bunu etikette görür.
  const costKnown=priced.length===turns?'all':priced.length?'partial':'none';
  return {turns,maxTurns:lim.turns||null,cost,maxCost:lim.cost||null,costKnown,ratio,warn:ratio>=BUDGET_WARN_RATIO,full:ratio>=1};
}
export function teamBudgetLabel(b){
  if(!b)return '';
  const money=!b.maxCost?'':b.costKnown==='none'?'Maliyet bilinmiyor · sınır $'+b.maxCost:'$'+b.cost.toFixed(2)+'/$'+b.maxCost+(b.costKnown==='partial'?' (kısmi)':'');
  return [b.maxTurns?'Tur '+b.turns+'/'+b.maxTurns:'',money].filter(Boolean).join(' · ');
}
export function usage(view){const {tokens,price,rows,raw}=totals(view);const warn=raw>=SESSION_WARN_TOKENS?'<p class="form-error">Oturum '+SESSION_WARN_TOKENS.toLocaleString('tr-TR')+' token eşiğini aştı. Takım turlarında oturum defteri kullanılıyor; gerekirse yeni oturum açın.</p>':'';const start=view.messages[0]?.time;const elapsed=view.feed.filter(f=>f.type==='turn-end').reduce((n,v)=>n+(v.durationMs||0),0);
 const ids=new Set(view.tasks.flatMap(t=>view.teams.find(g=>g.id===t.target)?.members||[t.target]));const sources=[...new Set(view.agents.filter(a=>ids.has(a.id)).map(a=>a.engine))];const quota=sources.map(k=>{const e=view.engines[k],q=e?.quota;return '<div class="mem-card"><strong>'+esc(e?.name||k)+'</strong><small>'+([q?.primary,q?.secondary].filter(Boolean).map(v=>Math.round(v.windowDurationMins/60)+' saat · %'+Math.round(v.usedPercent)+' kullanıldı').join(' / ')||'Hesap kotası bildirilmedi.')+'</small></div>'}).join('');
 modal('Oturum kullanımı','<div class="fields"><h3>'+tokens+' token · '+price+'</h3><small>'+(start?'Başlangıç '+stamp(start)+' · ':'')+'Ajan çalışma süresi '+Math.round(elapsed/1000)+' sn</small>'+warn+quota+[...new Set(rows.map(r=>r.agent))].map(k=>{const a=view.agents.find(x=>x.id===k),u=totals({tasks:[{metrics:rows.filter(r=>r.agent===k)}]});return '<div class="mem-card"><strong>'+esc(a?.name)+'</strong><small>'+u.tokens+' token · '+u.price+'</small></div>'}).join('')+'</div>')}


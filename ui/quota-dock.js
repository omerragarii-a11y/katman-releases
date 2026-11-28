// Sohbet sol paneli altındaki kompakt canlı kullanım limiti (5 saat / haftalık) kutusu.
import {esc,icon,mark,registry,stamp} from './shared.js';

export const QUOTA_DOCK_ENGINES_KEY='katman.quotaDockEngines';
export const QUOTA_DOCK_COLLAPSED_KEY='katman.quotaDockCollapsed';
const ALL_ENGINES=['claude','codex','gemini','opencode'];
const SHORT_NAME={claude:'Claude',codex:'Codex',gemini:'Antigravity',opencode:'OpenCode'};
const DEFAULT_ENGINES=['claude','codex'];

export function quotaDockEngines(scope='chat'){
  const key=scope==='office'?'katman.officeQuotaEngines':QUOTA_DOCK_ENGINES_KEY;
  try{
    const raw=globalThis.localStorage?.getItem(key);
    if(raw){
      const arr=JSON.parse(raw);
      if(Array.isArray(arr))return arr.filter(k=>ALL_ENGINES.includes(k));
    }
  }catch{}
  return [...(scope==='office'?ALL_ENGINES:DEFAULT_ENGINES)];
}

export function setQuotaDockEngines(list,scope='chat'){
  const clean=[...new Set((list||[]).filter(k=>ALL_ENGINES.includes(k)))];
  try{globalThis.localStorage?.setItem(scope==='office'?'katman.officeQuotaEngines':QUOTA_DOCK_ENGINES_KEY,JSON.stringify(clean))}catch{}
  return clean;
}

export function toggleQuotaDockEngine(engineId,scope='chat'){
  if(!ALL_ENGINES.includes(engineId))return quotaDockEngines(scope);
  const cur=quotaDockEngines(scope);
  const next=cur.includes(engineId)?cur.filter(k=>k!==engineId):[...cur,engineId];
  return setQuotaDockEngines(next,scope);
}

export function quotaDockCollapsed(){
  try{return globalThis.localStorage?.getItem(QUOTA_DOCK_COLLAPSED_KEY)==='1'}catch{return false}
}

export function toggleQuotaDockCollapsed(){
  const next=!quotaDockCollapsed();
  try{globalThis.localStorage?.setItem(QUOTA_DOCK_COLLAPSED_KEY,next?'1':'0')}catch{}
  return next;
}

function pctTone(pct){
  if(pct>=90)return 'is-crit';
  if(pct>=70)return 'is-warn';
  return 'is-ok';
}

function shortReset(resetsAt){
  if(!Number.isFinite(resetsAt))return '';
  const left=resetsAt*1000-Date.now();
  if(left<=0)return 'şimdi';
  const mins=Math.ceil(left/60000);
  if(mins<60)return mins+'dk';
  const hrs=Math.floor(mins/60),rem=mins%60;
  if(hrs<24)return rem?`${hrs}s ${rem}dk`:`${hrs}s`;
  const days=Math.floor(hrs/24),rHrs=hrs%24;
  return rHrs?`${days}g ${rHrs}s`:`${days}g`;
}

function miniBar(label,win,fullLabel){
  const has=win&&Number.isFinite(win.usedPercent);
  const pct=has?Math.min(100,Math.max(0,Math.round(win.usedPercent))):null;
  const reset=has&&win.resetsAt?shortReset(win.resetsAt):'';
  const tip=has
    ?`${fullLabel}: %${pct} kullanıldı${win.resetsAt?' · Sıfırlama: '+stamp(win.resetsAt*1000):''}`
    :`${fullLabel}: veri bekleniyor`;
  return `<div class="dq-meter${has?' '+pctTone(pct):' is-empty'}" title="${esc(tip)}">
    <div class="dq-meter-top">
      <span class="dq-meter-lbl">${esc(label)}</span>
      <span class="dq-meter-val mono">${has?'%'+pct:'—'}</span>
      ${reset?`<span class="dq-meter-rst mono">${esc(reset)}</span>`:''}
    </div>
    <div class="dq-bar"><i style="width:${has?pct:0}%"></i></div>
  </div>`;
}

function engineRowHtml(s,engineId){
  const e=s?.engines?.[engineId];
  const q=e?.quota||{};
  const name=SHORT_NAME[engineId]||registry[engineId]?.name||engineId;
  const groups=Array.isArray(q.groups)&&q.groups.length?q.groups:null;
  const hasWindows=engineId==='claude'||engineId==='codex'||engineId==='gemini'||Number.isFinite(q.primary?.usedPercent)||Number.isFinite(q.secondary?.usedPercent)||Boolean(groups);

  if(hasWindows){
    const body=groups&&groups.length>1
      ?`<div class="dq-subgroups">${groups.map(g=>{
        const bars=[];
        if(g.primary)bars.push(miniBar('5s',g.primary,`${g.name} · 5 saatlik limit`));
        if(g.secondary)bars.push(miniBar('7g',g.secondary,`${g.name} · Haftalık limit`));
        return `<div class="dq-subgroup" data-dq-group="${esc(g.id)}">
          <div class="dq-subhead">${esc(g.shortName||g.name)}</div>
          <div class="dq-meters${bars.length===1?' is-single':''}">${bars.join('')}</div>
        </div>`;
      }).join('')}</div>`
      :`<div class="dq-meters">
        ${miniBar('5s',q.primary,'5 saatlik limit')}
        ${miniBar('7g',q.secondary,'Haftalık limit')}
      </div>`;
    return `<div class="dq-row" data-dq-engine="${esc(engineId)}">
      <div class="dq-row-head">
        <span class="dq-eng">${mark(engineId)}<b>${esc(name)}</b></span>
        ${e?.installed===false?'<span class="dq-tag is-off">Kurulu değil</span>':''}
      </div>
      ${body}
    </div>`;
  }

  const stateText=e?.installed===false?'Kurulu değil':(e?.auth==='Bağlı'?'Bağlı · % yok':'Hazır');
  return `<div class="dq-row is-compact" data-dq-engine="${esc(engineId)}">
    <div class="dq-row-head">
      <span class="dq-eng">${mark(engineId)}<b>${esc(name)}</b></span>
      <span class="dq-tag${e?.installed===false?' is-off':''}">${esc(stateText)}</span>
    </div>
  </div>`;
}

// Ofis görünümü başlığındaki yatay şerit: kurulu motorlar + en dolu 5s/7g penceresi.
function worstGroup(groups,key){
  return groups.reduce((a,g)=>(g[key]?.usedPercent??-1)>(a?.[key]?.usedPercent??-1)?g:a,null);
}

function stripCardHtml(s,engineId){
  const e=s?.engines?.[engineId];
  const q=e?.quota||{};
  const name=SHORT_NAME[engineId]||registry[engineId]?.name||engineId;
  const groups=Array.isArray(q.groups)&&q.groups.length?q.groups:[];
  const g5=q.primary?null:worstGroup(groups,'primary'),g7=q.secondary?null:worstGroup(groups,'secondary');
  const p5=q.primary||g5?.primary,p7=q.secondary||g7?.secondary;
  const hasWindows=Number.isFinite(p5?.usedPercent)||Number.isFinite(p7?.usedPercent)||['claude','codex','gemini'].includes(engineId);
  const head=`<span class="dq-eng">${mark(engineId)}<b>${esc(name)}</b></span>`;
  if(!hasWindows){
    return `<div class="oq-card is-compact" data-dq-engine="${esc(engineId)}">${head}<span class="dq-tag">${esc(e?.auth==='Bağlı'?'Bağlı':'Hazır')}</span></div>`;
  }
  return `<div class="oq-card" data-dq-engine="${esc(engineId)}">${head}<div class="dq-meters">
    ${miniBar('5s',p5,(g5?g5.name+' · ':'')+'5 saatlik limit')}
    ${miniBar('7g',p7,(g7?g7.name+' · ':'')+'Haftalık limit')}
  </div></div>`;
}

export function quotaStripHtml(s,{refreshing=false}={}){
  const list=quotaDockEngines('office').filter(k=>s?.engines?.[k]&&s.engines[k].installed!==false);
  if(!list.length)return '';
  return `<div class="oq-cards">${list.length?list.map(k=>stripCardHtml(s,k)).join(''):'<span class="dq-empty">Bağlı motor yok</span>'}</div>
    <button type="button" class="dq-icon-btn oq-refresh${refreshing?' is-spin':''}" data-action="quotaDockRefresh" title="Limitleri şimdi güncelle" aria-label="Limitleri şimdi güncelle">${icon('refresh-cw')}</button>`;
}

export function quotaDockHtml(s,{settingsOpen=false,refreshing=false}={}){
  const selected=quotaDockEngines();
  const collapsed=quotaDockCollapsed();

  const pickerHtml=settingsOpen?`<div class="dq-picker" role="dialog" aria-label="Limit panelinde gösterilecek motorlar">
    <div class="dq-picker-head"><span>Gösterilecek motorlar</span><button type="button" class="dq-icon-btn" data-action="quotaDockConfig" aria-label="Kapat">${icon('x')}</button></div>
    <div class="dq-picker-list">${ALL_ENGINES.map(k=>{
      const on=selected.includes(k);
      const r=registry[k]||{name:k};
      return `<button type="button" class="dq-pick-item${on?' is-on':''}" data-action="quotaDockPick" data-engine="${esc(k)}" aria-pressed="${on}">
        <span class="dq-pick-check">${icon(on?'check':'plus')}</span>
        ${mark(k)}
        <span>${esc(r.name)}</span>
      </button>`;
    }).join('')}</div>
  </div>`:'';

  const bodyHtml=collapsed?'':`<div class="dq-body">
    ${selected.length
      ?selected.map(k=>engineRowHtml(s,k)).join('')
      :`<div class="dq-empty">Motor seçilmedi · ⚙ ile seç</div>`}
  </div>`;

  return `<section class="dir-quota-dock${collapsed?' is-collapsed':''}" aria-label="Kullanım limitleri">
    ${pickerHtml}
    <header class="dq-head">
      <button type="button" class="dq-head-title" data-action="quotaDockToggle" aria-expanded="${!collapsed}">
        ${icon('gauge')}
        <span>Limitler</span>
        <i class="dq-live-dot" aria-hidden="true"></i>
      </button>
      <div class="dq-head-acts">
        <button type="button" class="dq-icon-btn${refreshing?' is-spin':''}" data-action="quotaDockRefresh" title="Limitleri şimdi güncelle" aria-label="Limitleri şimdi güncelle">${icon('refresh-cw')}</button>
        <button type="button" class="dq-icon-btn${settingsOpen?' is-active':''}" data-action="quotaDockConfig" title="Gösterilecek motorları seç" aria-label="Gösterilecek motorları seç">${icon('sliders-horizontal')}</button>
        <button type="button" class="dq-icon-btn" data-action="quotaDockToggle" title="${collapsed?'Limitleri aç':'Limitleri daralt'}" aria-label="${collapsed?'Limitleri aç':'Limitleri daralt'}">${icon(collapsed?'chevron-up':'chevron-down')}</button>
      </div>
    </header>
    ${bodyHtml}
  </section>`;
}

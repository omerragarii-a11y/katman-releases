export const $=s=>document.querySelector(s);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const icon=k=>`<i class="ico" aria-hidden="true" style="--icon:url('../node_modules/lucide/icons/${k}.svg')"></i>`;
export const btn=(action,text,k='',cls='',data='')=>`<button type="button" data-action="${action}" class="${cls}" ${data}>${k?icon(k):''}${text}</button>`;
export const idAttr=id=>`data-id="${esc(id)}"`;
export const teamsOf=(s,id)=>(s?.teams||[]).filter(t=>Array.isArray(t.members)&&t.members.includes(id));
export const teamOf=(s,id)=>teamsOf(s,id)[0];
export const heading=(tag,title,controls='')=>`<header class="page-head"><div><div class="eyebrow">${tag}</div><h1>${title}</h1></div><div class="controls">${controls}</div></header>`;
export const empty=(title,detail='',k='inbox')=>`<div class="feedempty"><div class="square">${icon(k)}</div><div><strong>${esc(title)}</strong><small>${esc(detail)}</small></div></div>`;
export const option=(v,name,val)=>`<option value="${esc(v)}" ${v===val?'selected':''}>${esc(name)}</option>`;
export const label=(title,control)=>`<label class="field"><span>${title}</span>${control}</label>`;
export const stamp=t=>new Date(t).toLocaleString('tr-TR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
export const engineIcons={codex:'terminal',claude:'asterisk',gemini:'sparkles',opencode:'box'};
export const registry={codex:{name:'Codex',vendor:'OpenAI',color:'#99ccaa'},claude:{name:'Claude Code',vendor:'Anthropic',color:'#efa680'},gemini:{name:'Antigravity',vendor:'Google',color:'#99b8fa'},opencode:{name:'OpenCode',vendor:'Anomaly',color:'#c7b5e9'}};
export const mark=k=>`<span class="engine-mark" style="--c:${registry[k]?.color||'#acc893'}">${icon(engineIcons[k]||'box')}</span>`;
export const statuses=['Yapılacak','Yapılıyor','Kontrol','Bitti','Beklemede'];
export {appearanceColors as colors,avatar,livingAvatar} from './appearance.js';

export const NAME_POOL=[
  'Ömer','Selin','Deniz','Kerem','Ada','Mert','Lina','Ege',
  'Arda','Zeynep','Kaan','Elif','Emre','Defne','Burak','Yasemin',
  'Can','Ece','Tolga','Naz','Barış','İrem','Alp','Derya',
  'Umut','Sude','Onur','Melis','Cem','Beren','Bora','Ceyda'
];
const ROLE_OFFSET={lead:0,dev:1,qa:2,analyst:3,architect:4,frontend:5,backend:6,designer:7,researcher:8,reviewer:9,ops:10,writer:11};
export const ROLE_EN={
  lead:'Lead',
  dev:'Developer',
  qa:'QA',
  analyst:'Analyst',
  architect:'Architect',
  frontend:'Frontend',
  backend:'Backend',
  designer:'Designer',
  researcher:'Researcher',
  reviewer:'Reviewer',
  ops:'DevOps',
  writer:'Writer'
};
export function roleEnOf(roleOrId){
  const id=typeof roleOrId==='string'?roleOrId:roleOrId?.id||roleOrId?.template||'';
  if(typeof roleOrId==='object'&&roleOrId?.en)return roleOrId.en;
  return ROLE_EN[id]||(roleOrId?.kind==='lead'?'Lead':roleOrId?.kind==='qa'?'QA':'');
}
export function roleLabel(role){
  if(!role)return 'Uzman';
  const name=String(role.name||'Uzman').trim();
  const en=roleEnOf(role);
  if(!en||name.toLowerCase().includes('('+en.toLowerCase()+')'))return name;
  return `${name} (${en})`;
}

export function suggestName(roleId='',existingNames=[],seed=0){
  const used=new Set((existingNames||[]).map(n=>String(n||'').trim().toLocaleLowerCase('tr')));
  const base=((ROLE_OFFSET[roleId]??0)+Math.max(0,Number(seed)||0))%NAME_POOL.length;
  for(let i=0;i<NAME_POOL.length;i++){
    const candidate=NAME_POOL[(base+i)%NAME_POOL.length];
    if(!used.has(candidate.toLocaleLowerCase('tr')))return candidate;
  }
  const fallback=NAME_POOL[base];
  for(let n=2;n<999;n++){
    const numbered=`${fallback} ${n}`;
    if(!used.has(numbered.toLocaleLowerCase('tr')))return numbered;
  }
  return fallback;
}

export function wordCount(text){
  const t=String(text||'').trim();
  return t?t.split(/\s+/).length:0;
}

const normTr=v=>String(v||'').trim().toLocaleLowerCase('tr');

// Takım üyeleri: rol üstte, ajan adı altta (aynı rol adı asla iki kez yazılmaz).
// Bağımsız ajan: "Ömer — Geliştirici".
export function memberDisplay(s,agent,team=null){
  const roles=[...(s?.roles||[]),...((s?.profileTemplates?.roles||[]).filter(r=>!(s?.roles||[]).some(x=>x.id===r.id)))];
  const roleId=team?(team.roleOverrides?.[agent?.id]||agent?.role):agent?.role;
  const roleObj=roles.find(r=>r.id===roleId);
  const roleTitle=roleObj?.name||'Uzman';
  const roleEn=roleEnOf(roleObj||{id:roleId});
  const roleWithEn=roleLabel(roleObj||{id:roleId,name:roleTitle});
  const isLead=Boolean(team&&agent&&agent.id===team.lead);
  const roleTop=isLead?(normTr(roleTitle)==='takım lideri'?'Takım Lideri':roleTitle+' · Lider'):roleTitle;
  const rawName=String(agent?.name||'').trim();
  const duplicateRole=!rawName||normTr(rawName)===normTr(roleTitle)||normTr(rawName)===normTr(roleTop);
  const autoLabel=(registry[agent?.engine]?.name||'Sistem')+' · Otomatik atama';
  const nameBottom=duplicateRole?autoLabel:rawName;
  const independentLabel=duplicateRole?`${roleTitle} · Otomatik atama`:`${rawName} — ${roleTitle}`;
  return {roleId,roleTitle,roleEn,roleWithEn,roleTop,nameBottom,isAuto:duplicateRole,isLead,independentLabel};
}

export function modelsForEngine(s,engineId){
  const live=s?.engines?.[engineId]?.models;
  if(Array.isArray(live)&&live.length)return live;
  return s?.fallbackModels?.[engineId]||[];
}

export const EFFORT_LABELS={
  low:'Düşük (low)',
  medium:'Orta (medium)',
  high:'Yüksek (high)',
  xhigh:'Çok yüksek (xhigh)',
  max:'Maksimum (max)',
  ultra:'Ultra (ultra)'
};
export const effortLabel=e=>EFFORT_LABELS[e]||e||'Varsayılan';

// Modern, aranabilir özel model seçici (yerel tarayıcı datalist'i yerine).
export function renderModelPicker({id='modelPicker',name='model',value='',models=[],engine='',placeholder='Motor varsayılanı'}={}){
  const active=models.find(m=>m.id===value);
  const title=active?(active.name||active.id):(value||placeholder);
  const sub=active?(active.id!==active.name?active.id:(active.desc||'Seçili model')):(value?'Özel model kimliği':'Sağlayıcının önerdiği varsayılan model');
  const provName=registry[engine]?.name||engine||'Motor';
  const rows=[
    `<button type="button" class="model-opt${!value?' is-active':''}" data-pick-model="" data-search="varsayılan default otomatik">
      <span class="model-opt-main"><strong>Motor varsayılanı</strong><small>Sağlayıcı güncellendikçe önerilen son modeli kullanır</small></span>
      <span class="model-opt-right">${!value?icon('check'):''}</span>
    </button>`,
    ...models.map(m=>{
      const on=value===m.id;
      const eff=m.efforts?.length?`<span class="model-opt-pill">${m.efforts.length} efor</span>`:'';
      const fast=m.tiers?.length?`<span class="model-opt-pill is-fast">Fast</span>`:'';
      const searchText=[m.name||'',m.id,m.desc||'',m.provider||''].join(' ');
      return `<button type="button" class="model-opt${on?' is-active':''}" data-pick-model="${esc(m.id)}" data-search="${esc(searchText)}">
        <span class="model-opt-main">
          <strong>${esc(m.name||m.id)}</strong>
          <small class="mono">${esc(m.id)}${m.desc?' · '+esc(m.desc):''}</small>
        </span>
        <span class="model-opt-right">${fast}${eff}${on?icon('check'):''}</span>
      </button>`;
    })
  ].join('');
  return `<div class="field model-picker-field">
    <span>Model <small>${models.length} güncel model · ${esc(provName)}</small></span>
    <div class="model-picker" id="${esc(id)}" data-model-picker>
      <input type="hidden" name="${esc(name)}" value="${esc(value)}">
      <button type="button" class="model-select-trigger" data-picker-toggle aria-expanded="false">
        <span class="model-trigger-copy">
          <strong data-picker-title>${esc(title)}</strong>
          <small data-picker-sub class="${active||value?'mono':''}">${esc(sub)}</small>
        </span>
        <span class="model-trigger-badges" data-picker-badges>${active?.efforts?.length?`<span class="model-opt-pill">${active.efforts.length} efor</span>`:''}${active?.tiers?.length?`<span class="model-opt-pill is-fast">Fast</span>`:''}</span>
        ${icon('chevron-down')}
      </button>
      <div class="model-select-panel" data-picker-panel hidden>
        <div class="model-select-search">${icon('search')}<input type="search" data-picker-search placeholder="Model ara veya özel kimlik yaz…" autocomplete="off" aria-label="Model ara"></div>
        <div class="model-select-list" data-picker-list role="listbox">${rows}</div>
        <button type="button" class="model-custom-btn" data-picker-custom hidden></button>
      </div>
    </div>
  </div>`;
}

export function bindModelPicker(root,models=[],onChange){
  if(!root)return;
  const hidden=root.querySelector('input[type="hidden"]');
  const trigger=root.querySelector('[data-picker-toggle]');
  const panel=root.querySelector('[data-picker-panel]');
  const search=root.querySelector('[data-picker-search]');
  const list=root.querySelector('[data-picker-list]');
  const customBtn=root.querySelector('[data-picker-custom]');
  const titleEl=root.querySelector('[data-picker-title]');
  const subEl=root.querySelector('[data-picker-sub]');
  const badgesEl=root.querySelector('[data-picker-badges]');
  if(!hidden||!trigger||!panel)return;

  const setOpen=open=>{
    panel.hidden=!open;
    root.classList.toggle('is-open',open);
    trigger.setAttribute('aria-expanded',String(open));
    if(open&&search){search.value='';filter('');search.focus()}
  };
  const select=val=>{
    hidden.value=val;
    const m=models.find(x=>x.id===val);
    titleEl.textContent=m?(m.name||m.id):(val||'Motor varsayılanı');
    subEl.textContent=m?(m.id!==m.name?m.id:(m.desc||'Seçili model')):(val?'Özel model kimliği':'Sağlayıcının önerdiği varsayılan model');
    subEl.classList.toggle('mono',Boolean(m||val));
    if(badgesEl)badgesEl.innerHTML=(m?.efforts?.length?`<span class="model-opt-pill">${m.efforts.length} efor</span>`:'')+(m?.tiers?.length?`<span class="model-opt-pill is-fast">Fast</span>`:'');
    for(const opt of list.querySelectorAll('[data-pick-model]')){
      const on=opt.dataset.pickModel===val;
      opt.classList.toggle('is-active',on);
      const right=opt.querySelector('.model-opt-right');
      const existingCheck=right?.querySelector('.ico');
      if(on&&!existingCheck&&right)right.insertAdjacentHTML('beforeend',icon('check'));
      if(!on&&existingCheck)existingCheck.remove();
    }
    setOpen(false);
    hidden.dispatchEvent(new Event('input',{bubbles:true}));
    hidden.dispatchEvent(new Event('change',{bubbles:true}));
    onChange?.(val);
  };
  const filter=raw=>{
    const q=String(raw||'').trim().toLocaleLowerCase('tr');
    let exact=false;
    for(const opt of list.querySelectorAll('[data-pick-model]')){
      const hay=(opt.dataset.search||opt.dataset.pickModel||'').toLocaleLowerCase('tr');
      opt.hidden=!!q&&!hay.includes(q);
      if(q&&opt.dataset.pickModel.toLocaleLowerCase('tr')===q)exact=true;
    }
    if(customBtn){
      const trimmed=String(raw||'').trim();
      customBtn.hidden=!trimmed||exact;
      if(!customBtn.hidden){customBtn.dataset.customVal=trimmed;customBtn.innerHTML=icon('plus')+'<span>Özel model kimliği kullan: <code>'+esc(trimmed)+'</code></span>'}
    }
  };
  trigger.onclick=()=>setOpen(panel.hidden);
  search?.addEventListener('input',e=>filter(e.target.value));
  search?.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.focus();return}
    if(e.key==='Enter'){
      e.preventDefault();
      const first=list.querySelector('[data-pick-model]:not([hidden])');
      if(first)select(first.dataset.pickModel);
      else if(customBtn&&!customBtn.hidden)select(customBtn.dataset.customVal);
    }
  });
  list?.addEventListener('click',e=>{const b=e.target.closest('[data-pick-model]');if(b)select(b.dataset.pickModel)});
  customBtn?.addEventListener('click',()=>{if(customBtn.dataset.customVal)select(customBtn.dataset.customVal)});
  const onDocClick=e=>{if(!root.isConnected){document.removeEventListener('click',onDocClick);return}if(!panel.hidden&&!root.contains(e.target))setOpen(false)};
  document.addEventListener('click',onDocClick);
}

export function describe(text){
  try{const d=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g,''));if(typeof d.reply==='string'&&d.reply.trim()&&!(d.jobs&&d.jobs.length))return d.reply.trim();if(d.plan)return d.plan+'\n'+(d.jobs||[]).map((j,i)=>(i+1)+'. '+j.task).join('\n');if(typeof d.report==='string')return d.report}catch{}return text;
}

const TERM_LOOKS={claude:11,codex:19,gemini:27,opencode:35};
const TERM_COLORS={claude:'#fb923c',codex:'#34d399',gemini:'#38bdf8',opencode:'#c4b5fd'};
export function terminalAgentsOf(s){
  return (s?.terminals||[]).filter(t=>t?.engine&&!t.closed).map(t=>({
    id:'term-agent:'+t.id,
    isTerminalAgent:true,
    terminalId:t.id,
    name:`${registry[t.engine]?.name||t.engine} · Terminal`,
    roleTag:'Terminal Bireysel Ajanı',
    role:'terminal',
    engine:t.engine,
    model:t.model||'',
    effort:t.effort||'',
    cwd:t.cwd||s?.project||'',
    floor:1,
    enabled:true,
    working:Boolean(t.working),
    workSince:t.workSince||0,
    activity:t.activity||'',
    startedAt:t.startedAt||0,
    look:TERM_LOOKS[t.engine]??11,
    color:TERM_COLORS[t.engine]||'#bef264',
    details:{headwear:2,top:1},
    description:`Canlı ajantik terminal oturumu · ${t.cwd||s?.project||''}`
  }));
}
export function terminalBusyOf(s){
  const out={};
  for(const t of s?.terminals||[]){
    if(t?.engine&&!t.closed&&t.working){
      out['term-agent:'+t.id]={
        stage:t.activity||'Terminalde çalışıyor',
        activity:t.activity||'Terminalde çalışıyor',
        since:t.workSince||t.startedAt||Date.now(),
        team:false
      };
    }
  }
  return out;
}

export const $=s=>document.querySelector(s);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const icon=k=>`<i class="ico" aria-hidden="true" style="--icon:url('../node_modules/lucide/icons/${k}.svg')"></i>`;
export const btn=(action,text,k='',cls='',data='')=>`<button type="button" data-action="${action}" class="${cls}" ${data}>${k?icon(k):''}${text}</button>`;
export const idAttr=id=>`data-id="${esc(id)}"`;
export const heading=(tag,title,controls='')=>`<header class="page-head"><div><div class="eyebrow">${tag}</div><h1>${title}</h1></div><div class="controls">${controls}</div></header>`;
export const empty=(title,detail='',k='inbox')=>`<div class="feedempty"><div class="square">${icon(k)}</div><div><strong>${esc(title)}</strong><small>${esc(detail)}</small></div></div>`;
export const option=(v,name,val)=>`<option value="${esc(v)}" ${v===val?'selected':''}>${esc(name)}</option>`;
export const label=(title,control)=>`<label class="field"><span>${title}</span>${control}</label>`;
export const stamp=t=>new Date(t).toLocaleString('tr-TR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
export const engineIcons={codex:'terminal',claude:'asterisk',gemini:'sparkles',opencode:'box'};
export const registry={codex:{name:'Codex',vendor:'OpenAI',color:'#99ccaa'},claude:{name:'Claude Code',vendor:'Anthropic',color:'#efa680'},gemini:{name:'Gemini CLI',vendor:'Google',color:'#99b8fa'},opencode:{name:'OpenCode',vendor:'Anomaly',color:'#c7b5e9'}};
export const mark=k=>`<span class="engine-mark" style="--c:${registry[k]?.color||'#acc893'}">${icon(engineIcons[k]||'box')}</span>`;
export const statuses=['Yapılacak','Yapılıyor','Kontrol','Bitti','Beklemede'];
export {appearanceColors as colors,avatar} from './appearance.js';
export function describe(text){
  try{const d=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g,''));if(d.plan)return d.plan+'\n'+(d.jobs||[]).map((j,i)=>(i+1)+'. '+j.task).join('\n');if(typeof d.report==='string')return d.report}catch{}return text;
}


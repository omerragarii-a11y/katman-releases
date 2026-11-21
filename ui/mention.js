// Team chat @mentions: pure helpers shared by the composer and its tests.
const lower=v=>String(v||'').toLocaleLowerCase('tr');

// Active "@query" right before the caret, or null when the caret is not inside a mention.
export function mentionQuery(text,caret){
  const before=String(text||'').slice(0,caret);
  const m=/(^|\s)@([^\s@]*)$/.exec(before);
  return m?{start:before.length-m[2].length-1,query:m[2]}:null;
}

export function filterMembers(members,query){
  const q=lower(query);
  return members.filter(a=>!q||lower(a.name).split(/\s+/).some(w=>w.startsWith(q))||lower(a.name).startsWith(q));
}

// Replace the active "@query" with "@Name " and return the new text and caret.
export function insertMention(text,caret,name){
  const hit=mentionQuery(text,caret);if(!hit)return {text,caret};
  const head=text.slice(0,hit.start)+'@'+name+' ';
  return {text:head+text.slice(caret).replace(/^\s+/,''),caret:head.length};
}

// Composer autocomplete: typing "@" lists team members; arrows/Enter/Tab pick, Escape closes.
export function bindMentions(input,pop){
  if(!input||!pop)return;
  const options=[...pop.querySelectorAll('[data-mention]')];
  let active=0;
  const shown=()=>options.filter(o=>!o.hidden);
  const mark=()=>shown().forEach((o,i)=>{o.classList.toggle('active',i===active);o.setAttribute('aria-selected',String(i===active))});
  const close=()=>{pop.hidden=true;input.removeAttribute('aria-activedescendant')};
  const refresh=()=>{
    const hit=mentionQuery(input.value,input.selectionStart);
    if(!hit)return close();
    const ids=new Set(filterMembers(options.map(o=>({id:o.dataset.mention,name:o.dataset.name})),hit.query).map(a=>a.id));
    options.forEach(o=>{o.hidden=!ids.has(o.dataset.mention)});
    if(!ids.size)return close();
    active=Math.min(active,ids.size-1);pop.hidden=false;mark();
  };
  const pick=o=>{const next=insertMention(input.value,input.selectionStart,o.dataset.name);input.value=next.text;input.setSelectionRange(next.caret,next.caret);close();input.focus();input.dispatchEvent(new Event('input',{bubbles:true}))};
  input.addEventListener('input',refresh);
  input.addEventListener('click',refresh);
  input.addEventListener('blur',()=>setTimeout(close,120));
  input.addEventListener('keydown',e=>{
    if(pop.hidden)return;
    const list=shown();if(!list.length)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();active=(active+(e.key==='ArrowDown'?1:-1)+list.length)%list.length;mark()}
    else if((e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey)||e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation();pick(list[active])}
    else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}
  });
  pop.addEventListener('mousedown',e=>{const o=e.target.closest('[data-mention]');if(!o)return;e.preventDefault();pick(o)});
}

// A message routed to one member must start with "@Name"; the longest name wins.
export function mentionTarget(text,members){
  const t=lower(String(text||'').trimStart());if(!t.startsWith('@'))return '';
  const hit=[...members].sort((a,b)=>b.name.length-a.name.length).find(a=>{const n='@'+lower(a.name);return t.startsWith(n)&&(t.length===n.length||/[\s,:;.!?]/.test(t[n.length]))});
  return hit?.id||'';
}

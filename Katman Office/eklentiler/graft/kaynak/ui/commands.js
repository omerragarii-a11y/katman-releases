// Composer "/" commands: pure parsing plus a small autocomplete popup.
import {esc,icon} from './shared.js';

export const COMMANDS=Object.freeze([
  {name:'plan',icon:'list-checks',args:'<mesaj>',hint:'Mesajı plan modunda gönder (önce salt okunur plan)'},
  {name:'yeni',icon:'plus',args:'[ad]',hint:'Yeni oturum başlat'},
  {name:'rapor',icon:'file-text',args:'',hint:'Revizyon, rapor ve kararları aç'},
  {name:'durdur',icon:'square',args:'',hint:'Bu oturumda çalışan görevi durdur'},
  {name:'yardim',icon:'circle-help',args:'',hint:'Komutları listele'}
]);
const lower=v=>String(v||'').toLocaleLowerCase('tr');
const fold=v=>lower(v).replace(/ı/g,'i');

// "/plan metin" -> {name:'plan',arg:'metin'}; unknown commands -> {name:'',raw}; plain text -> null.
export function parseCommand(text){
  const m=/^\/(\S+)(?:\s+([\s\S]*))?$/.exec(String(text||'').trim());
  if(!m||/[\/.]/.test(m[1]))return null; // "/src/app.js ..." is a path, not a command
  const cmd=COMMANDS.find(c=>c.name===fold(m[1]));
  return cmd?{name:cmd.name,arg:(m[2]||'').trim()}:{name:'',raw:m[1]};
}

// Autocomplete query: only while the whole input is "/word" (no space yet).
export function commandQuery(text){
  const m=/^\/(\S*)$/.exec(String(text||''));
  return m?m[1]:null;
}
export function filterCommands(query){
  const q=fold(query);
  return COMMANDS.filter(c=>c.name.startsWith(q));
}

export function commandPopHtml(){
  return '<div class="mention-pop command-pop" id="commandPop" role="listbox" aria-label="Komutlar" hidden><div class="pop-head"><span>/ Hızlı Komutlar</span><em>↑↓ Gezin · Enter Seç</em></div>'+COMMANDS.map(c=>
    '<button type="button" role="option" class="mention-option" data-command="'+c.name+'">'+icon(c.icon)+'<span><b>/'+c.name+(c.args?' <i>'+esc(c.args)+'</i>':'')+'</b><small>'+esc(c.hint)+'</small></span></button>').join('')+'</div>';
}
export const helpText=()=>COMMANDS.map(c=>'/'+c.name+(c.args?' '+c.args:'')+' — '+c.hint).join('\n');

// Typing "/" at the start lists commands; arrows/Tab/Enter complete, Escape closes.
export function bindCommands(input,pop){
  if(!input||!pop)return;
  const options=[...pop.querySelectorAll('[data-command]')];
  let active=0;
  const shown=()=>options.filter(o=>!o.hidden);
  const mark=()=>shown().forEach((o,i)=>{o.classList.toggle('active',i===active);o.setAttribute('aria-selected',String(i===active))});
  const close=()=>{pop.hidden=true};
  const refresh=()=>{
    const q=commandQuery(input.value);
    if(q===null)return close();
    const names=new Set(filterCommands(q).map(c=>c.name));
    options.forEach(o=>{o.hidden=!names.has(o.dataset.command)});
    if(!names.size)return close();
    active=Math.min(active,names.size-1);pop.hidden=false;mark();
  };
  const pick=o=>{const cmd=COMMANDS.find(c=>c.name===o.dataset.command);input.value='/'+cmd.name+' ';input.setSelectionRange(input.value.length,input.value.length);close();input.focus();
    // Commands without arguments run immediately.
    if(!cmd.args)input.form?.requestSubmit()};
  input.addEventListener('input',refresh);
  input.addEventListener('blur',()=>setTimeout(close,120));
  input.addEventListener('keydown',e=>{
    if(pop.hidden)return;
    const list=shown();if(!list.length)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();active=(active+(e.key==='ArrowDown'?1:-1)+list.length)%list.length;mark()}
    else if((e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey)||e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation();pick(list[active])}
    else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}
  });
  pop.addEventListener('mousedown',e=>{const o=e.target.closest('[data-command]');if(!o)return;e.preventDefault();pick(o)});
}

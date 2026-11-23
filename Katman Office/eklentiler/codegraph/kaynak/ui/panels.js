// Daraltılabilir panellerin durumu: ana menü, oturum listesi, ajan/ekip durumu.
export const PANEL_KEY='katman.panels';
export const PANELS={nav:'nav-closed',dir:'dir-closed',insp:'insp-closed'};
const DEFAULTS=Object.freeze({nav:true,dir:true,insp:true});

export function readPanels(raw){
  try{
    const data=JSON.parse(raw||'{}');
    return Object.freeze(Object.fromEntries(Object.keys(DEFAULTS).map(k=>[k,typeof data?.[k]==='boolean'?data[k]:DEFAULTS[k]])));
  }catch{return DEFAULTS}
}

export const togglePanel=(state,name)=>name in DEFAULTS?Object.freeze({...state,[name]:!state[name]}):state;

let state=readPanels(globalThis.localStorage?.getItem(PANEL_KEY));

export const panelOpen=name=>state[name];

export function applyPanels(root=document){
  for(const [name,cls] of Object.entries(PANELS))root.body.classList.toggle(cls,!state[name]);
  for(const button of root.querySelectorAll('[data-panel]'))button.setAttribute('aria-expanded',String(state[button.dataset.panel]));
}

export function flipPanel(name){
  state=togglePanel(state,name);
  try{localStorage.setItem(PANEL_KEY,JSON.stringify(state))}catch{}
  applyPanels();
  return state[name];
}

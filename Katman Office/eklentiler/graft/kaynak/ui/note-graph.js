import {esc,icon} from './shared.js';
import {noteTypes,buildNoteGraph,layoutNoteGraph} from './note-links.js';
const palette=['#69adbc','#b3a0df','#9acd9c','#e49984','#e5bf74','#b5b7ad','#80bcad','#d5a4b6'];
export const typeColors={Bilgi:'#69adbc',Karar:'#b3a0df',Desen:'#80bcad',Bağlam:'#d5a4b6',Ders:'#9acd9c',Uyarı:'#e49984',Yapılacak:'#e5bf74',Referans:'#b5b7ad'};
const MOC_COLOR='#c9ccc2';
const controls=()=>'<div class="graph-controls">'+[[1.25,'Yakınlaştır','plus'],[.8,'Uzaklaştır','minus'],[0,'Görünümü sıfırla','rotate-ccw']].map(([v,name,glyph])=>'<button type="button" data-scale="'+v+'" aria-label="'+name+'">'+icon(glyph)+'</button>').join('')+'</div>';

/** Memory note graph: type colours, tag/link/task edges, "Map of content" hubs. */
export function noteGraph(notes){
 if(!notes.length)return '<p class="mem-empty">Onaylanan notlar burada bağlantılarıyla görünür.</p>';
 const model=buildNoteGraph(notes),nodes=layoutNoteGraph(model),ids=new Map(nodes.map((n,i)=>[n.id,i]));
 const lines=model.edges.map(([a,b])=>'<line data-edge="'+ids.get(a)+','+ids.get(b)+'"/>').join('');
 const node=n=>{const r=n.moc?7+Math.min(7,n.count*.6):4+Math.min(4,n.degree*.5);
  return '<g class="graph-node'+(n.moc?' graph-moc':'')+'" role="button" tabindex="0" aria-label="'+esc(n.title)+'" data-graph-note="'+esc(n.id)+'" data-coords="'+n.pos.join(',')+'" data-label="'+esc(n.title)+'" data-detail="'+esc(String(n.detail).slice(0,1600))+'"><title>'+esc(n.title)+'</title><circle r="'+r.toFixed(1)+'" fill="'+(n.moc?MOC_COLOR:typeColors[n.type])+'"/>'+(n.moc?'<text y="'+(r+12).toFixed(1)+'">'+esc(n.title.slice(0,40))+'</text>':'')+'</g>'};
 const legend=noteTypes.map(t=>'<span><i style="background:'+typeColors[t]+'"></i>'+t+'</span>').join('');
 const hint=model.untagged?' · '+model.untagged+' etiketsiz not dağınık duruyor':'';
 return '<section class="knowledge-graph note-graph"><div class="knowledge-top"><div class="knowledge-legend">'+legend+'</div>'+controls()+'</div>'
  +'<div class="graph-scroll"><svg role="group" aria-label="Not bağlantı grafiği" viewBox="-365 -255 730 510"><ellipse rx="276" ry="142"/><g class="graph-edges">'+lines+'</g>'+nodes.map(node).join('')+'</svg></div>'
  +'<div class="knowledge-foot"><span>'+notes.length+' not · '+model.edges.length+' bağlantı'+esc(hint)+'</span><small>Sürükle: döndür · Shift + sürükle: kaydır · Tekerlek: yakınlaştır</small></div><div id="graph-detail" class="bodytext" aria-live="polite"></div></section>';
}
export function graph(notes,code=null){
 const rows=code?code.nodes:notes.map(n=>({id:n.id,title:n.title,group:n.type,path:n.body+'\n'+n.source}));
 if(!rows.length)return '<p>Onaylanan notlar veya indekslenen kod burada görünür.</p>';
 const shown=rows.slice(0,360),groups=[...new Set(shown.map(n=>n.group))];
 const nodes=shown.map((n,i)=>{
  const group=groups.indexOf(n.group),angle=group*Math.PI*2/Math.max(groups.length,3);
  const variation=i*2.399963,spread=Math.min(145,18+Math.sqrt(i+1)*10);
  const radial=groups.length===1?0:Math.min(138,58+groups.length*3);
  const x=Math.cos(angle)*radial+Math.cos(variation)*spread;
  const y=Math.sin(angle)*radial*.76+Math.sin(variation)*spread;
  return {...n,i,x,y,z:Math.sin(i*1.56)*68,color:palette[group%palette.length]};
 });
 const ids=new Map(nodes.map(n=>[n.id,n.i]));
 const links=code?code.edges:shown.flatMap((n,i)=>{
  const previous=shown.slice(0,i).reverse().find(other=>other.group===n.group)||shown[i-1];
  return previous?[[n.id,previous.id]]:[];
 });
 const path=links.filter(([a,b])=>ids.has(a)&&ids.has(b)).map(([a,b])=>'<line data-edge="'+ids.get(a)+','+ids.get(b)+'"/>').join('');
 const legend=groups.slice(0,12).map((g,i)=>'<span><i style="background:'+palette[i%palette.length]+'"></i>'+esc(g)+'</span>').join('');
 return '<section class="knowledge-graph"><div class="knowledge-top"><div class="knowledge-legend">'+legend+'</div><div class="graph-controls">'+
 [[1.25,'Yakınlaştır','plus'],[.8,'Uzaklaştır','minus'],[0,'Görünümü sıfırla','rotate-ccw']].map(([v,name,glyph])=>'<button type="button" data-scale="'+v+'" aria-label="'+name+'">'+icon(glyph)+'</button>').join('')+'</div></div>'+
 '<div class="graph-scroll"><svg role="group" aria-label="Etkileşimli bağlantı grafiği" viewBox="-365 -255 730 510">'+
 '<ellipse rx="276" ry="142"/><ellipse rx="148" ry="214"/><g class="graph-edges">'+path+'</g>'+nodes.map(n=>'<g class="graph-node" role="button" tabindex="0" aria-label="'+esc(n.title)+'" data-graph-note="'+esc(n.id)+'" data-coords="'+n.x+','+n.y+','+n.z+'" data-label="'+esc(n.title)+'" data-detail="'+esc(n.path.slice(0,1600))+'"><title>'+esc(n.title)+'</title><circle r="'+(code?3.6:5.6)+'" fill="'+n.color+'"/></g>').join('')+'</svg></div>'+
 '<div class="knowledge-foot"><span>'+esc(code?code.totalNodes+' düğüm · '+code.totalEdges+' bağlantı'+(shown.length<code.totalNodes?' · '+shown.length+' gösteriliyor':''):shown.length+' not')+'</span><small>Sürükle: döndür · Shift + sürükle: kaydır · Tekerlek: yakınlaştır</small></div><div id="graph-detail" class="bodytext" aria-live="polite"></div></section>';
}
export function bindGraph(form,onOpen=null){
 const svg=form.querySelector('.graph-scroll svg');if(!svg)return;
 const nodes=[...svg.querySelectorAll('[data-coords]')],edges=[...svg.querySelectorAll('[data-edge]')];
 const positions=nodes.map(n=>n.dataset.coords.split(',').map(Number));
 let scale=1,angle=0,dx=0,dy=0,drag;
 function draw(){
  const c=Math.cos(angle),s=Math.sin(angle);
  const points=positions.map(([x,y,z])=>[(x*c+z*s)*scale+dx,(y+(.27*(z*c-x*s)))*scale+dy]);
  for(const [i,node] of nodes.entries())node.setAttribute('transform','translate('+points[i].join(' ')+')');
  for(const line of edges){const [a,b]=line.dataset.edge.split(',').map(Number);for(const [key,v] of Object.entries({x1:points[a][0],y1:points[a][1],x2:points[b][0],y2:points[b][1]}))line.setAttribute(key,v)}
 }
 function zoom(factor){scale=Math.min(6,Math.max(.35,scale*factor));draw()}
 for(const b of form.querySelectorAll('[data-scale]'))b.onclick=()=>{const factor=Number(b.dataset.scale);if(factor)zoom(factor);else{scale=1;angle=dx=dy=0;draw()}};
 svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?1.12:.89)},{passive:false});
 svg.onpointerdown=e=>{if(e.button===0)drag={x:e.clientX,y:e.clientY,id:e.pointerId,moved:false}};
 svg.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const x=e.clientX-drag.x,y=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(x,y)<4)return;
  drag.moved=true;drag.x=e.clientX;drag.y=e.clientY;
  if(e.shiftKey){dx+=x;dy+=y}else angle+=x*.011+y*.004;
  draw();
 };
 svg.onpointerleave=svg.onpointercancel=()=>{drag=null};
 svg.onclick=e=>{
  const g=e.target.closest('[data-graph-note]');
  if(g&&!drag?.moved)select(g);
  drag=null;
 };
 function select(g){form.querySelector('#graph-detail').textContent=g.dataset.label+'\n'+g.dataset.detail;onOpen?.(g.dataset.graphNote)}
 for(const g of nodes)g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(g)}};
 draw();
}

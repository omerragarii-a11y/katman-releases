// Pure note-graph model: no DOM, so tests can import it directly.
export const noteTypes=['Bilgi','Karar','Desen','Bağlam','Ders','Uyarı','Yapılacak','Referans'];
export const MOC_MIN=3;
const MAX_NODES=360,ITERATIONS=140;

/**
 * Builds graph nodes and edges from active notes.
 * Edges: [[links]], shared task, shared tag. A tag on MOC_MIN+ notes becomes a
 * "Map of content" hub linked to every note; smaller tag groups link note to note.
 */
export function buildNoteGraph(notes){
 const shown=notes.slice(0,MAX_NODES),ids=new Set(shown.map(n=>n.id)),edges=new Map();
 const link=(a,b)=>{if(a!==b){const key=a<b?a+'|'+b:b+'|'+a;if(!edges.has(key))edges.set(key,[a,b])}};
 for(const n of shown)for(const to of n.links||[])if(ids.has(to))link(n.id,to);
 const chain=list=>list.forEach((n,i)=>{if(i)link(list[i-1].id,n.id)});
 const byTask=new Map();for(const n of shown)if(n.task)byTask.set(n.task,[...(byTask.get(n.task)||[]),n]);
 byTask.forEach(chain);
 const byTag=new Map();for(const n of shown)for(const t of n.tags||[])byTag.set(t,[...(byTag.get(t)||[]),n]);
 const mocs=[];
 for(const [tag,list] of byTag){
  if(list.length<MOC_MIN){chain(list);continue}
  const id='moc:'+tag;mocs.push({id,title:'Map of content: '+tag,tag,moc:true,count:list.length,detail:list.length+' not: '+list.map(n=>n.title).join(', ')});
  list.forEach(n=>link(id,n.id));
 }
 const nodes=[...shown.map(n=>({id:n.id,title:n.title,type:noteTypes.includes(n.type)?n.type:'Bilgi',detail:n.body,tags:n.tags||[]})),...mocs];
 const degree=new Map();for(const [a,b] of edges.values()){degree.set(a,(degree.get(a)||0)+1);degree.set(b,(degree.get(b)||0)+1)}
 return {nodes:nodes.map(n=>({...n,degree:degree.get(n.id)||0})),edges:[...edges.values()],untagged:shown.filter(n=>!(n.tags||[]).length).length};
}

/** Deterministic force layout. Isolated nodes sit on an outer ring. */
export function layoutNoteGraph({nodes,edges}){
 const index=new Map(nodes.map((n,i)=>[n.id,i])),pairs=edges.map(([a,b])=>[index.get(a),index.get(b)]);
 const linked=nodes.filter(n=>n.degree),loose=nodes.filter(n=>!n.degree);
 const pos=new Map();
 linked.forEach((n,i)=>{const a=i*2.399963,r=12*Math.sqrt(i+1);pos.set(n.id,[Math.cos(a)*r,Math.sin(a)*r,Math.sin(i*1.56)*40])});
 const pts=linked.map(n=>pos.get(n.id)),at=new Map(linked.map((n,i)=>[index.get(n.id),i]));
 for(let step=0;step<ITERATIONS;step++){
  const cool=1-step/ITERATIONS,move=pts.map(()=>[0,0,0]);
  for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
   const d=[0,1,2].map(k=>pts[i][k]-pts[j][k]),len=Math.max(4,Math.hypot(...d)),f=900/(len*len);
   for(const k of [0,1,2]){move[i][k]+=d[k]/len*f;move[j][k]-=d[k]/len*f}
  }
  for(const [a,b] of pairs){const i=at.get(a),j=at.get(b);if(i==null||j==null)continue;
   const d=[0,1,2].map(k=>pts[j][k]-pts[i][k]),len=Math.max(1,Math.hypot(...d)),f=(len-34)*.06;
   for(const k of [0,1,2]){move[i][k]+=d[k]/len*f;move[j][k]-=d[k]/len*f}}
  pts.forEach((p,i)=>{for(const k of [0,1,2]){p[k]+=Math.max(-8,Math.min(8,move[i][k]))*cool;p[k]-=p[k]*.01}});
 }
 // Fit the linked cluster into the inner area, keep the ring for loose notes.
 const span=Math.max(1,...pts.map(p=>Math.hypot(p[0],p[1])));
 const fit=Math.min(1.6,170/span);
 linked.forEach((n,i)=>pos.set(n.id,pts[i].map(v=>v*fit)));
 loose.forEach((n,i)=>{const a=i*2.399963+.5,r=215+(i%3)*14;pos.set(n.id,[Math.cos(a)*r,Math.sin(a)*r*.72,Math.cos(i*1.3)*50])});
 return nodes.map(n=>({...n,pos:pos.get(n.id)}));
}

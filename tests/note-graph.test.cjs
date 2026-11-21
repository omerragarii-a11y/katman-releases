const test=require('node:test'),assert=require('node:assert/strict');
const load=()=>import('../ui/note-links.js');
const note=(id,extra={})=>({id,title:'Not '+id,body:'metin',type:'Bilgi',tags:[],links:[],task:'',...extra});

test('Not grafı: 3+ notlu etiket Map of content düğümü olur, küçük grup zincirlenir',async()=>{
 const {buildNoteGraph}=await load();
 const g=buildNoteGraph([note('a',{tags:['mobil']}),note('b',{tags:['mobil']}),note('c',{tags:['mobil','chat']}),note('d',{tags:['chat']})]);
 const moc=g.nodes.find(n=>n.id==='moc:mobil');
 assert.equal(moc.title,'Map of content: mobil');assert.equal(moc.count,3);
 assert.ok(!g.nodes.some(n=>n.id==='moc:chat'));
 const has=(x,y)=>g.edges.some(([a,b])=>(a===x&&b===y)||(a===y&&b===x));
 for(const id of ['a','b','c'])assert.ok(has('moc:mobil',id));
 assert.ok(has('c','d'));assert.equal(g.untagged,0);
});

test('Not grafı: bağlantı ve aynı görev kenar üretir, tekrar kenar ve kendine kenar yok',async()=>{
 const {buildNoteGraph}=await load();
 const g=buildNoteGraph([note('a',{links:['b','a','zzz']}),note('b',{links:['a'],task:'t1'}),note('c',{task:'t1'}),note('e')]);
 assert.deepEqual(g.edges.map(e=>e.slice().sort().join('-')).sort(),['a-b','b-c']);
 assert.equal(g.untagged,4);
 assert.equal(g.nodes.find(n=>n.id==='e').degree,0);
});

test('Not grafı: yerleşim belirlenimli, bağsız notlar dış halkada',async()=>{
 const {buildNoteGraph,layoutNoteGraph}=await load();
 const notes=[note('a',{tags:['x']}),note('b',{tags:['x']}),note('c',{tags:['x']}),note('lone')];
 const one=layoutNoteGraph(buildNoteGraph(notes)),two=layoutNoteGraph(buildNoteGraph(notes));
 assert.deepEqual(one.map(n=>n.pos),two.map(n=>n.pos));
 const r=n=>Math.hypot(n.pos[0],n.pos[1]/.72);
 assert.ok(r(one.find(n=>n.id==='lone'))>=200);
 for(const n of one)assert.ok(n.pos.every(Number.isFinite));
 assert.ok(Math.max(...one.filter(n=>n.id!=='lone').map(n=>Math.hypot(n.pos[0],n.pos[1])))<=172);
});

test('Not grafı: bilinmeyen tür Bilgi sayılır, 360 not sınırı',async()=>{
 const {buildNoteGraph}=await load();
 const g=buildNoteGraph(Array.from({length:400},(_,i)=>note('n'+i,{type:i?'Bilgi':'Garip'})));
 assert.equal(g.nodes.length,360);assert.equal(g.nodes[0].type,'Bilgi');
});

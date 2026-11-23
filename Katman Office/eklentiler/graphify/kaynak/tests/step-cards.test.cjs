const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../ui/step-cards.js');

const ev=(id,type,fields={})=>({id,time:1000+Number(id.replace(/\D/g,'')||0),type,title:fields.title||type,agent:fields.agent||'a',task:fields.task||'t1',detail:fields.detail||'',...fields});
const state=(feed,extra={})=>({agents:[{id:'a',name:'Ada'},{id:'b',name:'Mert'}],tasks:[{id:'t1',target:'a',title:'Hata düzelt',session:''}],running:[],feed,liveDiff:null,...extra});

test('Araç satırları okuma, arama, düzenleme, komut ve test türlerine ayrılır',async()=>{
  const {stepKind}=await load();
  assert.equal(stepKind(ev('1','tool',{kind:'okuyor',detail:'Read · a.js'})),'okuma');
  assert.equal(stepKind(ev('2','tool',{kind:'okuyor',detail:'Grep · foo'})),'arama');
  assert.equal(stepKind(ev('3','tool',{kind:'yazıyor',detail:'Edit · a.js'})),'düzenleme');
  assert.equal(stepKind(ev('4','tool',{kind:'komut',detail:'Bash · git status'})),'komut');
  assert.equal(stepKind(ev('5','tool',{kind:'test',detail:'Bash · npm test'})),'test');
  assert.equal(stepKind(ev('6','handoff')),'devir');
  assert.equal(stepKind(ev('7','error')),'hata');
});

test('Ardışık aynı hedefli araç olayları tek adımda toplanır, başka görevin olayları alınmaz',async()=>{
  const {collectSteps}=await load();
  const feed=[ev('1','turn-start'),ev('2','tool',{kind:'okuyor',detail:'Read · a.js'}),ev('3','tool',{kind:'okuyor',detail:'Read · a.js'}),
    ev('4','tool',{kind:'okuyor',detail:'Read · b.js'}),ev('5','tool',{task:'t2',kind:'okuyor',detail:'Read · c.js'}),ev('6','ledger')];
  const steps=collectSteps(feed,'t1');
  assert.deepEqual(steps.map(s=>[s.kind,s.target,s.count]),[['başla','',1],['okuma','a.js',2],['okuma','b.js',1]]);
});

test('Son 3 adım açık, eskileri katlanmış listede durur',async()=>{
  const {stepCards}=await load();
  const feed=[ev('1','turn-start'),...['a','b','c','d','e'].map((f,i)=>ev(String(i+2),'tool',{kind:'okuyor',detail:'Read · '+f+'.js'}))];
  const html=stepCards(state(feed,{running:['t1']}),'a');
  assert.match(html,/class="step-older"><summary>3 önceki adım/);
  const open=html.split('</details>').at(-1);
  assert.equal((open.match(/class="step-card/g)||[]).length,3);
  assert.match(open,/e\.js/);assert.doesNotMatch(open,/b\.js/);
  assert.match(html,/is-live/);assert.match(html,/sürüyor/);
});

test('Düzenleme adımı canlı farktaki +/- satır sayısını gösterir',async()=>{
  const {stepCards,diffFor}=await load();
  const liveDiff={files:[{name:'src/a.js',add:4,del:1}],count:1,add:4,del:1};
  assert.equal(diffFor('C:\\proje\\src\\a.js',liveDiff).add,4);
  assert.equal(diffFor('b.js',liveDiff),null);
  const html=stepCards(state([ev('1','tool',{kind:'yazıyor',detail:'Edit · src/a.js'})],{liveDiff,running:['t1']}),'a');
  assert.match(html,/diff-add">\+4/);assert.match(html,/diff-del">−1/);
});

test('Biten görev katlanmış kartta, devir canlıyken animasyonlu noktalar çıkar; metin kaçışlanır',async()=>{
  const {stepCards}=await load();
  const done=stepCards(state([ev('1','tool',{kind:'okuyor',detail:'Read · <x>.js'})]),'a');
  assert.match(done,/^<details class="step-cards">/);assert.match(done,/&lt;x&gt;/);assert.doesNotMatch(done,/<x>/);
  const live=stepCards(state([ev('1','handoff',{title:'Devredildi → Mert'})],{running:['t1']}),'a');
  assert.match(live,/handoff-dots/);
  assert.equal(stepCards(state([]),'a'),'');
});

test('Adımlar seçili oturumun görevinden alınır',async()=>{
  const {stepCards}=await load();
  const s=state([ev('1','tool',{kind:'okuyor',detail:'Read · eski.js'}),ev('2','tool',{task:'t2',kind:'okuyor',detail:'Read · yeni.js'})],
    {tasks:[{id:'t1',target:'a',title:'Eski',session:''},{id:'t2',target:'a',title:'Yeni',session:'s2'}]});
  assert.match(stepCards(s,'a','s2'),/yeni\.js/);
  assert.match(stepCards(s,'a',''),/eski\.js/);
});

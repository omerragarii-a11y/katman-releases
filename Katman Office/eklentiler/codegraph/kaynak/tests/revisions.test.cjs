const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../ui/revisions.js');

const end=(task,agent,title,extra={})=>({type:'turn-end',task,agent,title,stage:title,outcome:'ok',durationMs:65000,time:1,...extra});
const rework=(task,agent,detail)=>({type:'handoff',task,agent,title:'Düzeltme için geri gönderildi',detail});

test('ilk turlar tek revizyonda toplanır',async()=>{
  const {taskRevisions}=await load();
  const rounds=taskRevisions([{type:'turn-start',task:'t'},end('t','a','Planlıyor'),end('t','b','Kodluyor'),end('x','a','Başka görev')],'t');
  assert.equal(rounds.length,1);
  assert.equal(rounds[0].kind,'first');
  assert.deepEqual(rounds[0].turns.map(t=>t.agent),['a','b']);
});

test('düzeltme devri yeni revizyon açar ve nedeni taşır',async()=>{
  const {taskRevisions}=await load();
  const rounds=taskRevisions([end('t','a','Kodluyor'),end('t','q','Kontrol'),rework('t','q','Test kırık'),end('t','a','Düzeltiyor'),end('t','q','Kontrol')],'t');
  assert.equal(rounds.length,2);
  assert.equal(rounds[1].kind,'rework');
  assert.equal(rounds[1].reason,'Test kırık');
  assert.equal(rounds[1].n,2);
  assert.equal(rounds[1].turns.length,2);
});

test('plan revizyonu ayrı revizyon sayılır, ardışık revize turları birleşir',async()=>{
  const {taskRevisions}=await load();
  const rounds=taskRevisions([end('t','l','Planlıyor'),end('t','l','Planı revize ediliyor'),end('t','l','Planı revize ediliyor')],'t');
  assert.deepEqual(rounds.map(r=>r.kind),['first','plan']);
  assert.equal(rounds[1].turns.length,2);
});

test('tur olmayan görev revizyon üretmez',async()=>{
  const {conversationRevisions}=await load();
  const view={tasks:[{id:'a'},{id:'b'}],feed:[end('b','x','Kodluyor')]};
  assert.deepEqual(conversationRevisions(view).map(r=>r.task.id),['b']);
});

test('kayıt penceresi dört sekme ve sayaçlarla çizilir, yalnız seçili panel görünür',async()=>{
  const {recordsBody}=await load();
  const view={agents:[{id:'a',name:'Ada'}],tasks:[{id:'t',title:'Giriş',status:'Bitti',todos:{agent:'a',items:[{text:'Test',status:'completed'},{text:'Yaz',status:'pending'}]}}],
    feed:[end('t','a','Kodluyor'),rework('t','a','Eksik'),end('t','a','Düzeltiyor',{outcome:'error'})]};
  const html=recordsBody(view,[{id:'d',status:'Yanıt bekleniyor',title:'Soru'}],[{id:'r',title:'Rapor'}],'todos');
  for(const key of ['revisions','reports','decisions','todos'])assert.match(html,new RegExp('data-records-tab="'+key+'"'));
  assert.match(html,/id="records-todos"[^>]*>/);
  assert.doesNotMatch(html,/id="records-todos"[^>]*hidden/);
  assert.match(html,/id="records-revisions"[^>]*hidden/);
  assert.match(html,/Revizyonlar<\/span><small>2</);
  assert.match(html,/1\/2/);
  assert.match(html,/rev-error/);
  assert.match(html,/data-action="answer"/);
});

test('bilinmeyen sekme revizyonlara düşer, içerik kaçışlanır',async()=>{
  const {recordsBody}=await load();
  const view={agents:[],tasks:[{id:'t',title:'<img src=x onerror=1>'}],feed:[end('t','z','<b>x</b>')]};
  const html=recordsBody(view,[],[],'yok');
  assert.match(html,/data-records-tab="revisions" aria-selected="true"/);
  assert.doesNotMatch(html,/<img src=x/);
  assert.doesNotMatch(html,/<b>x<\/b>/);
  assert.match(html,/Henüz teslim raporu yok/);
});

test('süre okunur biçimde gösterilir',async()=>{
  const {revisionsHtml}=await load();
  const html=revisionsHtml({agents:[],tasks:[{id:'t',title:'G'}],feed:[end('t','a','Kod',{durationMs:65000}),end('t','a','Kod',{durationMs:9000})]});
  assert.match(html,/1 dk 05 sn/);
  assert.match(html,/9 sn/);
});

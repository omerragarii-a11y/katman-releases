const test=require('node:test');
const assert=require('node:assert/strict');
const {Office,fresh}=require('../office.cjs');

const load=()=>import('../ui/queue.js');
const state=tasks=>({tasks});

test('queuedFor yalnız hedef ve oturumdaki sıradaki mesajları eski önce döndürür',async()=>{
  const {queuedFor}=await load();
  const s=state([
    {id:'b',target:'a1',session:'s1',queued:20,description:'ikinci'},
    {id:'a',target:'a1',session:'s1',queued:10,description:'birinci'},
    {id:'c',target:'a1',session:'s2',queued:5,description:'başka oturum'},
    {id:'d',target:'a2',session:'s1',queued:1,description:'başka ajan'},
    {id:'e',target:'a1',session:'s1',description:'sırada değil'}
  ]);
  assert.deepEqual(queuedFor(s,'a1','s1').map(t=>t.id),['a','b']);
  assert.deepEqual(queuedFor(s,'a1','').map(t=>t.id),[]);
});

test('queueList boş kuyrukta hiçbir şey çizmez',async()=>{
  const {queueList}=await load();
  assert.equal(queueList(state([]),'a1',''),'');
});

test('queueList sırayı, kaçışlı metni ve çıkarma düğmesini çizer',async()=>{
  const {queueList}=await load();
  const html=queueList(state([
    {id:'x1',target:'a1',queued:2,description:'<b>sonra</b>'},
    {id:'x0',target:'a1',queued:1,description:'önce'}
  ]),'a1','');
  assert.match(html,/Sırada 2 mesaj/);
  assert.ok(html.indexOf('önce')<html.indexOf('sonra'));
  assert.match(html,/&lt;b&gt;sonra/);
  assert.doesNotMatch(html,/<b>sonra/);
  assert.match(html,/data-action="unqueue"[^>]*data-id="x0"/);
});

test('queueList uzun mesajı kısaltır',async()=>{
  const {queueList}=await load();
  const html=queueList(state([{id:'l',target:'a1',queued:1,description:'x'.repeat(1000)}]),'a1','');
  assert.match(html,/x{280}…/);
  assert.doesNotMatch(html,/x{281}/);
});

test('busyRun yalnız hedefin çalışan görevini bulur',async()=>{
  const {busyRun}=await load();
  const s={running:['r1'],tasks:[{id:'r1',target:'a1'},{id:'r2',target:'a2'}]};
  assert.equal(busyRun(s,'a1')?.id,'r1');
  assert.equal(busyRun(s,'a2'),null);
  assert.equal(busyRun({tasks:[]},'a1'),null);
});

test('sendButton meşgulken sıraya ekler, hedefsiz kapalıdır',async()=>{
  const {sendButton}=await load();
  const idle=sendButton(false,'a1'),busy=sendButton(true,'a1'),none=sendButton(false,'');
  assert.match(idle,/<span>Gönder<\/span>/);assert.doesNotMatch(idle,/disabled/);
  assert.match(busy,/<span>Sıraya ekle<\/span>/);assert.doesNotMatch(busy,/disabled/);assert.match(busy,/list-ordered/);
  assert.match(none,/disabled/);
});

test('isBusy ajan başka işteyken doğru, boşken yanlış döner',()=>{
  const s=fresh(process.cwd());
  s.agents=[{id:'a1',name:'Ada',engine:'claude',enabled:true,role:''},{id:'a2',name:'Mert',engine:'codex',enabled:true,role:''}];
  const office=new Office(s,()=>{},async()=>({text:'ok'}));
  const task={id:'t',target:'a1',session:''};
  assert.equal(office.isBusy(task,'a1'),false);
  office.runs.set('other',{ids:['a1'],ctl:new AbortController()});
  assert.equal(office.isBusy(task,'a1'),true);
  assert.equal(office.isBusy({id:'u',target:'a2'},'a2'),false);
  assert.throws(()=>office.start(task,'a1'),/başka bir görevde/);
});

test('participants geçersiz seçimde hata verir, durumu değiştirmez',()=>{
  const s=fresh(process.cwd());
  s.agents=[{id:'a1',name:'Ada',engine:'claude',enabled:false,role:''}];
  const office=new Office(s,()=>{},async()=>({text:'ok'}));
  const task={id:'t',target:'a1'};
  assert.throws(()=>office.participants(task,'a1'),/Etkin ajan/);
  assert.equal(office.runs.size,0);
  assert.equal(task.status,undefined);
});

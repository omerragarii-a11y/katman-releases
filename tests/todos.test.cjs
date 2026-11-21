const test=require('node:test');
const assert=require('node:assert/strict');
const {decode}=require('../engine.cjs');
const {Office,fresh}=require('../office.cjs');
const load=()=>import('../ui/todos.js');

test('Claude TodoWrite listesi ayrıştırılır',()=>{
  const d=decode('claude',{type:'assistant',message:{content:[{type:'tool_use',name:'TodoWrite',input:{todos:[
    {content:'Testi yaz',status:'completed',activeForm:'Test yazılıyor'},{content:'Kodu düzelt',status:'in_progress'},{content:'Belge',status:'pending'}]}}]}});
  assert.deepEqual(d.todos,[{text:'Testi yaz',status:'completed'},{text:'Kodu düzelt',status:'in_progress'},{text:'Belge',status:'pending'}]);
  assert.equal(decode('claude',{type:'assistant',message:{content:[{type:'tool_use',name:'Read',input:{file_path:'a.js'}}]}}).todos,undefined);
});

test('Codex todo_list ve OpenCode todowrite ayrıştırılır',()=>{
  const codex=decode('codex',{type:'item.updated',item:{type:'todo_list',items:[{text:'Bir',completed:true},{text:'İki',completed:false}]}});
  assert.deepEqual(codex.todos,[{text:'Bir',status:'completed'},{text:'İki',status:'pending'}]);
  const open=decode('opencode',{type:'tool_use',part:{tool:'todowrite',state:{input:{todos:[{content:'X',status:'garip'},{content:'  '}]}}}});
  assert.deepEqual(open.todos,[{text:'X',status:'pending'}],'bilinmeyen durum beklemeye düşer, boş madde atılır');
});

test('Liste 30 maddeyle ve 240 karakterle sınırlanır',()=>{
  const todos=Array.from({length:40},(_,i)=>({content:'m'.repeat(300)+i,status:'pending'}));
  const d=decode('claude',{type:'assistant',message:{content:[{type:'tool_use',name:'TodoWrite',input:{todos}}]}});
  assert.equal(d.todos.length,30);
  assert.equal(d.todos[0].text.length,240);
});

test('Ajan çalışırken gelen liste göreve yazılır ve her güncellemede yenilenir',async()=>{
  const lists=[[{text:'Bir',status:'in_progress'}],[{text:'Bir',status:'completed'},{text:'İki',status:'in_progress'}]];
  const office=new Office(fresh(process.cwd()),()=>{},async(agent,prompt,project,signal,onActivity)=>{for(const todos of lists)onActivity({todos});onActivity('Read · a.js');return {text:'Tamam'}});
  const agent=office.s.agents[0].id;
  const saved={id:'t1',title:'İş',description:'İş',files:[],status:'Yapılacak'};
  office.s.tasks.push(saved);
  await office.start(saved,agent);
  assert.deepEqual(saved.todos.items,lists[1],'son liste eskisinin yerini alır');
  assert.equal(saved.todos.agent,agent);
  const tools=office.s.feed.filter(e=>e.type==='tool').map(e=>String(e.detail));
  assert.deepEqual(tools,['Read · a.js'],'liste olayı araç satırı sanılmaz');
});

test('Panel ilerlemeyi gösterir; çalışırken açık, bitince katlıdır',async()=>{
  globalThis.document??={};
  const {todoPanel,todoProgress,todoTask}=await load();
  const items=[{text:'Bir',status:'completed'},{text:'İki <b>',status:'in_progress'},{text:'Üç',status:'cancelled'}];
  const s={agents:[{id:'a',name:'Ada'}],tasks:[{id:'t1',target:'a',session:'',todos:{agent:'a',time:1,items}}],running:['t1']};
  assert.deepEqual(todoProgress(items),{done:1,total:2},'iptal edilen sayılmaz');
  const html=todoPanel(s,'a','');
  assert.match(html,/class="todo-panel is-running"/);
  assert.match(html,/1\/2/);
  assert.match(html,/İki &lt;b&gt;/,'metin kaçışlanır');
  assert.match(html,/todo-in_progress/);
  assert.match(todoPanel({...s,running:[]},'a',''),/^<details class="todo-panel">/);
  assert.equal(todoPanel(s,'a','baska-oturum'),'','başka oturumun listesi görünmez');
  assert.equal(todoTask({tasks:[],running:[]},'a',''),null);
});

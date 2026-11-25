const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {Office,fresh}=require('../office.cjs');
const {NormalChatManager}=require('../normal-chat.cjs');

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

test('queueList açılır/kapanır şeridi, kaçışlı metni, sıralama, düzenle, şimdi gönder ve çıkarma düğmelerini çizer',async()=>{
  const {queueList}=await load();
  const tasks=[
    {id:'x1',target:'a1',queued:2,description:'<b>sonra</b>',files:[{path:'C:\\ek\\a.png',name:'a.png'}]},
    {id:'x0',target:'a1',queued:1,description:'önce'}
  ];
  const html=queueList(state(tasks),'a1','',{open:true});
  assert.match(html,/Sıradaki Mesajlar/);
  assert.match(html,/<span class="queue-dock-count">2<\/span>/);
  assert.ok(html.indexOf('önce')<html.indexOf('sonra'));
  assert.match(html,/&lt;b&gt;sonra/);
  assert.doesNotMatch(html,/<b>sonra/);
  assert.match(html,/data-action="queueToggle"/);
  assert.match(html,/data-action="queueMove"[^>]*data-id="x0"[^>]*data-dir="down"/);
  assert.match(html,/data-action="queueSendNow"[^>]*data-id="x0"/);
  assert.match(html,/data-action="queueEdit"[^>]*data-id="x0"/);
  assert.match(html,/data-action="unqueue"[^>]*data-id="x0"/);
  assert.match(html,/data-image="C:\\ek\\a\.png"/);

  const collapsed=queueList(state(tasks),'a1','',{open:false});
  assert.match(collapsed,/is-collapsed/);
  assert.doesNotMatch(collapsed,/queue-dock-list/);
});

test('normalQueueList normal CLI kuyruğu için tüm düğmeleri çizer',async()=>{
  const {normalQueueList}=await load();
  const html=normalQueueList({id:'nc1',queue:[{id:'q1',text:'ilk görev'},{id:'q2',text:'ikinci görev'}]},{open:true});
  assert.match(html,/data-action="normalChatQueueMove"[^>]*data-queue="q1"/);
  assert.match(html,/data-action="normalChatQueueSendNow"[^>]*data-queue="q1"/);
  assert.match(html,/data-action="normalChatQueueEdit"[^>]*data-queue="q1"/);
  assert.match(html,/data-action="normalChatUnqueue"[^>]*data-queue="q1"/);
});

test('NormalChatManager kuyruktaki görevleri sırayla otomatik başlatır, sırayı değiştirir ve şimdi gönder ile öne alır',async()=>{
  const s={project: TMP_PROJECT, normalChats:[]};
  const executed=[];
  let releaseFirst;
  const runner=async(spec,prompt,workdir,signal)=>{
    executed.push(prompt);
    if(executed.length===1){
      await new Promise((resolve,reject)=>{
        releaseFirst=resolve;
        signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
      });
    }
    return {text:'ok:'+executed.length,sessionId:'s1',usage:{input_tokens:1,output_tokens:1}};
  };
  const mgr=new NormalChatManager(()=>s,()=>{},runner);
  const chat=mgr.create({engine:'gemini',title:'Kuyruk testi'});
  mgr.send({id:chat.id,text:'birinci'});
  mgr.send({id:chat.id,text:'ikinci'});
  mgr.send({id:chat.id,text:'üçüncü'});
  assert.equal(chat.queue.length,2);
  // Sıra değiştir: üçüncü yukarı alınsın
  mgr.moveQueue(chat.id,chat.queue[1].id,'up');
  assert.equal(chat.queue[0].text,'üçüncü');
  assert.equal(chat.queue[1].text,'ikinci');
  // İlk iş bitince sıradakiler otomatik sırayla çalışmalı
  releaseFirst();
  const deadline=Date.now()+3000;
  while((mgr.isRunning(chat.id)||chat.queue.length>0)&&Date.now()<deadline){
    await new Promise(r=>setTimeout(r,20));
  }
  assert.equal(chat.queue.length,0,'kuyruktaki tüm mesajlar otomatik bitmeli');
  assert.equal(executed.length,3,'üç mesaj da çalıştırılmalı');
  assert.match(executed[1],/üçüncü/);
  assert.match(executed[2],/ikinci/);
});

test('NormalChatManager sendQueuedNow çalışan turu kesip seçili mesajı hemen başlatır',async()=>{
  const s={project: TMP_PROJECT, normalChats:[]};
  const executed=[];
  const runner=async(spec,prompt,workdir,signal)=>{
    executed.push(prompt);
    if(executed.length===1){
      await new Promise((resolve,reject)=>{
        signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
      });
    }
    return {text:'bitti',sessionId:'s2',usage:{input_tokens:1,output_tokens:1}};
  };
  const mgr=new NormalChatManager(()=>s,()=>{},runner);
  const chat=mgr.create({engine:'codex',title:'Öne alma testi'});
  mgr.send({id:chat.id,text:'yavaş iş'});
  mgr.send({id:chat.id,text:'acil iş'});
  mgr.sendQueuedNow(chat.id,chat.queue[0].id);
  const deadline=Date.now()+3000;
  while((mgr.isRunning(chat.id)||chat.queue.length>0)&&Date.now()<deadline){
    await new Promise(r=>setTimeout(r,20));
  }
  assert.equal(executed.length,2);
  assert.match(executed[1],/acil iş/);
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
  const s=fresh(TMP_PROJECT);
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
  const s=fresh(TMP_PROJECT);
  s.agents=[{id:'a1',name:'Ada',engine:'claude',enabled:false,role:''}];
  const office=new Office(s,()=>{},async()=>({text:'ok'}));
  const task={id:'t',target:'a1'};
  assert.throws(()=>office.participants(task,'a1'),/Etkin ajan/);
  assert.equal(office.runs.size,0);
  assert.equal(task.status,undefined);
});

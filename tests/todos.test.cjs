const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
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
  let midRunItems=null;
  const office=new Office(fresh(TMP_PROJECT),()=>{},async(agent,prompt,project,signal,onActivity)=>{for(const todos of lists)onActivity({todos});midRunItems=structuredClone(saved.todos.items);onActivity('Read · a.js');return {text:'Tamam'}});
  const agent=office.s.agents[0].id;
  const saved={id:'t1',title:'İş',description:'İş',files:[],status:'Yapılacak'};
  office.s.tasks.push(saved);
  await office.start(saved,agent);
  assert.deepEqual(midRunItems,lists[1],'çalışırken son liste eskisinin yerini alır');
  assert.deepEqual(saved.todos.items,[{text:'Bir',status:'completed'},{text:'İki',status:'unverified'}],'tur kapanınca doğrulanamayan in_progress dönmeye devam etmez');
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

test('Antigravity (gemini), Codex plan, Claude activeForm ve OpenCode canlı to-do + odak olaylarını yakalar',()=>{
  // Antigravity update_steps + update_focus + thinking
  const agySteps=decode('gemini',{event:'step_update',step_update:{step_type:'tool',state:'ACTIVE',tool_name:'update_steps',tool_info:{parameters:{steps:[
    {title:'Kodu incele',status:'done'},
    {title:'Arayüzü güncelle',status:'in_progress'},
    {title:'Testleri çalıştır',status:'pending'}
  ]}}}});
  assert.deepEqual(agySteps.todos,[
    {text:'Kodu incele',status:'completed'},
    {text:'Arayüzü güncelle',status:'in_progress'},
    {text:'Testleri çalıştır',status:'pending'}
  ]);
  assert.equal(agySteps.activity,'','update_steps ham araç satırı olarak spam yapmamalı');

  const agyFocus=decode('gemini',{event:'step_update',step_update:{step_type:'tool',state:'ACTIVE',tool_name:'update_focus',tool_info:{parameters:{focus:'Win32 STA PNG+DIB pano motorunu hazırlıyorum'}}}});
  assert.equal(agyFocus.focus,'Win32 STA PNG+DIB pano motorunu hazırlıyorum');

  const agyThink=decode('gemini',{event:'step_update',step_update:{step_type:'thinking',state:'ACTIVE'}});
  assert.equal(agyThink.activity,'Yanıt hazırlanıyor');

  // Codex turn/plan/updated
  const codexPlan=decode('codex',{type:'turn/plan/updated',explanation:'Plan güncelleniyor',plan:[
    {step:'API kontrolü',status:'completed'},
    {step:'UI bileşeni',status:'inProgress'}
  ]});
  assert.deepEqual(codexPlan.todos,[{text:'API kontrolü',status:'completed'},{text:'UI bileşeni',status:'in_progress'}]);
  assert.equal(codexPlan.focus,'Plan güncelleniyor');

  // Claude TodoWrite activeForm -> focus
  const claudeF=decode('claude',{type:'assistant',message:{content:[{type:'tool_use',name:'TodoWrite',input:{todos:[
    {content:'Test yaz',status:'in_progress',activeForm:'Birim testleri yazılıyor'}
  ]}}]}});
  assert.equal(claudeF.focus,'Birim testleri yazılıyor');
});

test('Ekip modunda liderin planı canlı yapılacaklar listesini otomatik oluşturur ve adımları günceller',async()=>{
  const s=fresh(TMP_PROJECT);
  const team=s.teams[0];
  const leadId=team.lead;
  const workerId=team.members.find(id=>id!==leadId);
  const snapshots=[];
  const office=new Office(s,()=>{},async(agent,prompt,project,signal,onActivity)=>{
    if(agent.id===leadId&&prompt.includes('Create a small executable plan')){
      return {text:JSON.stringify({plan:'İki adımlı teslimat',reply:'',jobs:[{id:'j1',agent:workerId,task:'Arayüz kodunu düzenle ve doğrula',after:[]}],question:''})};
    }
    if(agent.id===workerId){
      snapshots.push(JSON.parse(JSON.stringify(office.s.tasks[0].todos.items)));
      // Alt ajanın kendi yerel listesi liderin ana listesini ezmemeli
      onActivity({todos:[{text:'Alt ajan yerel adımı',status:'in_progress'}]});
      return {text:'Arayüz güncellendi.'};
    }
    snapshots.push(JSON.parse(JSON.stringify(office.s.tasks[0].todos.items)));
    return {text:JSON.stringify({approved:true,report:'Onaylandı',decisions:[],lessons:[],revise:[],question:''})};
  });
  const saved={id:'team-t1',title:'Ekip görevi',description:'Özelliği uygula',files:[],status:'Yapılacak',target:team.id};
  office.s.tasks.push(saved);
  await office.start(saved,team.id);

  assert.equal(snapshots[0][0].status,'in_progress','Üye çalışırken ilgili adım in_progress olmalı');
  assert.equal(snapshots[0][1].status,'pending','Henüz gelmeyen lider inceleme adımı pending olmalı');
  assert.equal(snapshots[1][0].status,'completed','Üye bitince ilk adım completed olmalı');
  assert.equal(snapshots[1][1].status,'in_progress','Lider incelerken son adım in_progress olmalı');
  assert.equal(saved.todos.owner,'leader');
  assert.deepEqual(saved.todos.items.map(x=>x.status),['completed','completed']);
});

test('Özet modda (summaryLiveHtml ve normalSummaryLiveHtml) canlı odak satırı temiz görünür, to-do listesi sabit todoDock içinde yer alır',async()=>{
  const {summaryLiveHtml,collectSteps}=await import('../ui/step-cards.js');
  const {normalSummaryLiveHtml}=await import('../ui/normal-chat-view.js');
  const {todoDockHtml,resolveNormalTodoDock,resolveAgentTodoDock}=await load();
  const s={
    roles:[{id:'dev',name:'Geliştirici'}],
    agents:[{id:'a1',name:'Ömer',role:'dev',engine:'gemini',enabled:true}],
    teams:[],
    tasks:[{
      id:'tk1',target:'a1',session:'',created:Date.now()-5000,
      todos:{agent:'a1',time:Date.now(),items:[
        {text:'Kodu incele',status:'completed'},
        {text:'Yeni bileşeni ekle',status:'in_progress'},
        {text:'Testlerle doğrula',status:'pending'}
      ]}
    }],
    running:['tk1'],
    busy:{a1:{task:'tk1',since:Date.now()-5000,stage:'Çalışıyor'}},
    live:{a1:{task:'tk1',kind:'yazıyor',text:'Edit · ui/todos.js',focus:'Checklist kartını tasarlıyorum',time:Date.now()}},
    feed:[]
  };
  const sumHtml=summaryLiveHtml(s,'a1','');
  assert.doesNotMatch(sumHtml,/todo-panel/,'Canlı akış içinde satır içi to-do kartı olmamalı');
  assert.match(sumHtml,/Checklist kartını tasarlıyorum/,'Canlı odak metni görünmeli');
  assert.match(sumHtml,/data-activity-view="detayli"/,'Detaylı görünüm geçiş oku olmalı');

  const agentDockState=resolveAgentTodoDock(s,'a1','',collectSteps);
  const agentDockOpen=todoDockHtml(agentDockState,{open:true});
  assert.match(agentDockOpen,/todo-dock is-open is-running/);
  assert.match(agentDockOpen,/1\/3 adım/);
  assert.match(agentDockOpen,/todo-ico-work/,'Çalışan adımda 4 noktalı animasyon olmalı');
  assert.match(agentDockOpen,/data-todo-dock-toggle/);
  const agentDockClosed=todoDockHtml(agentDockState,{open:false});
  assert.doesNotMatch(agentDockClosed,/todo-dock-card/);
  assert.match(agentDockClosed,/Yeni bileşeni ekle/,'Kapalıyken çalışan adım kısa özette görünmeli');

  const ncObj={
    id:'nc1',engine:'gemini',title:'CLI Test',
    messages:[{
      id:'m1',role:'assistant',running:true,engine:'gemini',time:Date.now()-3000,
      liveStatus:{kind:'düşünüyor',text:'Düşünüyor',since:Date.now()-3000},
      liveFocus:{text:'Normal CLI adımlarını yürütüyorum',time:Date.now()},
      todos:{time:Date.now(),items:[{text:'Analiz et',status:'in_progress'},{text:'Doğrula',status:'pending'}]},
      steps:[]
    }]
  };
  const nHtml=normalSummaryLiveHtml(s,ncObj);
  assert.doesNotMatch(nHtml,/todo-panel/,'Normal CLI özet akışında satır içi to-do olmamalı');
  assert.match(nHtml,/Normal CLI adımlarını yürütüyorum/);

  const normDock=todoDockHtml(resolveNormalTodoDock(ncObj,collectSteps),{open:true});
  assert.match(normDock,/todo-dock is-open is-running/);
  assert.match(normDock,/0\/2 adım/);
  assert.match(normDock,/todo-ico-work/);
});

test('To-do listesi mesaj akışı yerine sabit chat-fixed-docks alanında (bgTasksDock ile birlikte) konumlanır; görev bazlı değişen dosyalar korunur',async()=>{
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const {renderTaskStepsPill}=await load();
  const {normalChatView}=await import('../ui/normal-chat-view.js');
  const {chatView}=await import('../ui/chat-view.js');

  const pill=renderTaskStepsPill({
    id:'ts-1',
    durationMs:240000,
    items:[
      {text:'Analiz et',status:'completed'},
      {text:'Uygula',status:'completed'},
      {text:'Test et',status:'pending'}
    ]
  });
  assert.match(pill,/4 dk çalıştı/);
  assert.match(pill,/2\/3 adım/);
  assert.match(pill,/Analiz et/);

  const now=Date.now();
  const state={
    project:'C:\\proj',
    projects:[{id:'p1',name:'Proj',folder:'C:\\proj'}],
    engines:{gemini:{installed:true,models:[]},claude:{installed:true,models:[]}},
    roles:[{id:'dev',name:'Geliştirici'}],
    agents:[{id:'a1',name:'Ömer',role:'dev',engine:'claude',enabled:true}],
    teams:[],
    sessions:[],
    reports:[],
    decisions:[],
    feed:[
      {type:'turn-end',task:'tk1',durationMs:120000,time:now-60000},
      {type:'turn-end',task:'tk2',durationMs:180000,time:now-10000}
    ],
    busy:{},
    running:[],
    normalChatRunning:[],
    tasks:[
      {id:'tk1',target:'a1',session:'',title:'Görev 1',description:'Görev 1',status:'Bitti',created:now-180000,
        todos:{agent:'a1',time:now-60000,items:[{text:'G1 Adım 1',status:'completed'}]},
        sessionChanges:[{name:'a.js',status:'modified',add:10,del:2}]},
      {id:'tk2',target:'a1',session:'',title:'Görev 2',description:'Görev 2',status:'Bitti',created:now-120000,
        todos:{agent:'a1',time:now-10000,items:[{text:'G2 Adım 1',status:'completed'},{text:'G2 Adım 2',status:'completed'}]},
        sessionChanges:[{name:'b.js',status:'added',add:40,del:0},{name:'c.js',status:'modified',add:5,del:1}]}
    ],
    messages:[
      {id:'u1',target:'a1',who:'user',task:'tk1',text:'Görev 1',time:now-180000},
      {id:'m1',target:'a1',who:'a1',task:'tk1',text:'Görev 1 bitti',time:now-60000},
      {id:'u2',target:'a1',who:'user',task:'tk2',text:'Görev 2',time:now-120000},
      {id:'m2',target:'a1',who:'a1',task:'tk2',text:'Görev 2 bitti',time:now-10000}
    ],
    normalChats:[{
      id:'nc1',title:'Test',engine:'gemini',model:'',effort:'high',queue:[],
      messages:[
        {id:'nu1',role:'user',text:'İlk iş',time:now-200000},
        {id:'nr1',role:'assistant',text:'İlk bitti',durationMs:120000,time:now-100000,
          todos:{time:now-100000,items:[{text:'İlk adım',status:'completed'}]},
          sessionChanges:[{name:'x.js',status:'modified',add:12,del:3}]},
        {id:'nu2',role:'user',text:'İkinci iş',time:now-50000},
        {id:'nr2',role:'assistant',text:'İkinci bitti',durationMs:240000,time:now-5000,
          todos:{time:now-5000,items:[{text:'İkinci A',status:'completed'},{text:'İkinci B',status:'pending'}]},
          sessionChanges:[{name:'y.js',status:'modified',add:80,del:4},{name:'z.js',status:'added',add:20,del:0}]}
      ]
    }]
  };

  const cHtml=chatView(state,'a1','',state.messages,'',{bgDockHtml:'<div class="bg-dock">BG</div>'},'');
  const cLog=cHtml.slice(cHtml.indexOf('id="chatLog"'),cHtml.indexOf('class="chat-fixed-docks"'));
  const cFixed=cHtml.slice(cHtml.indexOf('class="chat-fixed-docks"'),cHtml.indexOf('id="composer"'));
  assert.match(cLog,/data-task-steps="ts-tk1"/);
  assert.match(cLog,/data-task-steps="ts-tk2"/);
  assert.match(cLog,/data-cd-id="cd-tk1"/);
  assert.match(cLog,/data-cd-id="cd-tk2"/);
  assert.match(cLog,/1 dosya değişti/);
  assert.match(cLog,/2 dosya değişti/);
  assert.ok(cLog.indexOf('Görev 1 bitti')<cLog.indexOf('cd-tk1'),'Değişen dosyalar yanıtın altında olmalı');
  assert.ok(cLog.indexOf('cd-tk1')<cLog.indexOf('ts-tk1'),'Tamamlanan görev to-do özeti dosya değişikliğinin altında olmalı');
  assert.ok(cLog.indexOf('ts-tk1')<cLog.indexOf('Görev 2 bitti'),'İlk görevin to-do özeti ikinci görevden önce kapanmalı');
  assert.ok(cLog.indexOf('cd-tk2')<cLog.indexOf('ts-tk2'),'İkinci görevin to-do özeti kendi dosya değişikliğinin altında olmalı');
  assert.match(cFixed,/id="todoDock" class="todo-dock-host"><\/div>/,'Biten görevde sabit todoDock boş olmalı');
  assert.match(cFixed,/id="bgTasksDock"/);
  assert.ok(cFixed.indexOf('id="todoDock"')<cFixed.indexOf('id="bgTasksDock"'));

  const ncHtml=normalChatView(state,state.normalChats[0],'',{bgDockHtml:'<div class="bg-dock">BG</div>'},'');
  const ncLog=ncHtml.slice(ncHtml.indexOf('id="chatLog"'),ncHtml.indexOf('class="chat-fixed-docks"'));
  const ncFixed=ncHtml.slice(ncHtml.indexOf('class="chat-fixed-docks"'),ncHtml.indexOf('id="normalComposer"'));
  assert.match(ncLog,/data-task-steps="nts-nr1"/);
  assert.match(ncLog,/data-task-steps="nts-nr2"/);
  assert.match(ncLog,/data-cd-id="ncd-nr1"/);
  assert.match(ncLog,/data-cd-id="ncd-nr2"/);
  assert.match(ncLog,/1\/1 adım/);
  assert.match(ncLog,/1\/2 adım/);
  assert.ok(ncLog.indexOf('İlk bitti')<ncLog.indexOf('ncd-nr1'));
  assert.ok(ncLog.indexOf('ncd-nr1')<ncLog.indexOf('nts-nr1'),'Tamamlanan Normal CLI to-do özeti değişen dosyaların altında olmalı');
  assert.ok(ncLog.indexOf('nts-nr1')<ncLog.indexOf('İkinci bitti'));
  assert.ok(ncLog.indexOf('ncd-nr2')<ncLog.indexOf('nts-nr2'));
  assert.match(ncFixed,/id="todoDock" class="todo-dock-host"><\/div>/,'Biten Normal CLI oturumunda sabit todoDock boş olmalı');

  // Çalışırken sabit todoDock dolu görünmeli (ikinci görev çalıştığında ayrı canlı liste)
  const liveState={
    ...state,
    running:['tk3'],
    tasks:[...state.tasks,{id:'tk3',target:'a1',session:'',title:'Görev 3',status:'Çalışıyor',created:now,
      todos:{agent:'a1',time:now,items:[{text:'Canlı adım 1',status:'completed'},{text:'Canlı adım 2',status:'in_progress'}]}}],
    normalChatRunning:['nc1'],
    normalChats:[{...state.normalChats[0],messages:[...state.normalChats[0].messages,
      {id:'nr3',role:'assistant',running:true,engine:'gemini',time:now,
        todos:{time:now,items:[{text:'CLI canlı 1',status:'in_progress'},{text:'CLI canlı 2',status:'pending'}]},steps:[]}]}]
  };
  const cLiveHtml=chatView(liveState,'a1','',liveState.messages,'',{bgDockHtml:'<div class="bg-dock">BG</div>'},'');
  const cLiveFixed=cLiveHtml.slice(cLiveHtml.indexOf('class="chat-fixed-docks"'),cLiveHtml.indexOf('id="composer"'));
  assert.match(cLiveFixed,/Canlı adım 2/);
  assert.match(cLiveFixed,/1\/2 adım/);
  assert.match(cLiveFixed,/class="bg-dock"/);

  const ncLiveHtml=normalChatView(liveState,liveState.normalChats[0],'',{bgDockHtml:'<div class="bg-dock">BG</div>'},'');
  const ncLiveFixed=ncLiveHtml.slice(ncLiveHtml.indexOf('class="chat-fixed-docks"'),ncLiveHtml.indexOf('id="normalComposer"'));
  assert.match(ncLiveFixed,/CLI canlı 1/);
  assert.match(ncLiveFixed,/0\/2 adım/);
  assert.match(ncLiveFixed,/class="bg-dock"/);
});

test('Ekip listesi hata veren işi, ona bağlı işleri ve revizyon sayısını gösterir',async()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,,analyst]=s.agents,office=new Office(s,()=>{},async()=>({text:''}));
  const task={id:'t1',title:'x'};
  const jobs=[{id:'a',agent:dev.id,task:'Kodu yaz',after:[]},{id:'b',agent:analyst.id,task:'Test et',after:['a']},{id:'c',agent:analyst.id,task:'Raporla',after:['b']},{id:'d',agent:dev.id,task:'Belge',after:[]}];
  office.syncTeamTodos(lead.id,task,jobs,{doneIds:new Set(['d']),failed:new Map([['a','çöktü']]),revisions:new Map([['d',2]])},s.agents);
  assert.deepEqual(task.todos.items.slice(0,4).map(x=>x.status),['failed','blocked','blocked','completed']);
  assert.equal(task.todos.items[3].revision,2);
  assert.equal(task.todos.items[0].revision,undefined);
  const {todoRowHtml,todoProgress}=await load();
  assert.match(todoRowHtml(task.todos.items[3]),/todo-rev[\s\S]*Revizyon 2/);
  assert.match(todoRowHtml(task.todos.items[0]),/todo-failed[\s\S]*title="Hata"/);
  assert.match(todoRowHtml(task.todos.items[1]),/todo-blocked/);
  assert.deepEqual(todoProgress(task.todos.items),{done:1,total:5});
});

test('Ekip listesi maddeleri sorumlu ajanın id değerini taşır; aynı adlı ajanlar karışmaz',()=>{
  const s=fresh(TMP_PROJECT),[lead,dev,,analyst]=s.agents,office=new Office(s,()=>{},async()=>({text:''}));
  analyst.name=dev.name;
  const task={id:'t1',title:'x'};
  const jobs=[{id:'a',agent:dev.id,task:'Kodu yaz',after:[]},{id:'b',agent:analyst.id,task:'Test et',after:[]}];
  office.syncTeamTodos(lead.id,task,jobs,{activeIds:new Set(['b'])},s.agents);
  assert.deepEqual(task.todos.items.map(x=>x.assigneeId),[dev.id,analyst.id,lead.id]);
  assert.equal(task.todos.items[1].assignee,dev.name);
});

test('Ekip çalışırken iş satırları Durdur / Yeniden başlat / Atla düğmelerini gösterir',async()=>{
  const {todoDockHtml}=await load();
  const items=[{text:'Kodu yaz',status:'in_progress',job:'j1'},{text:'Test et',status:'pending',job:'j2'},{text:'Plan',status:'completed',job:'j0'},{text:'Serbest',status:'pending'}];
  const live=todoDockHtml({items,running:true,noteTask:'t1'});
  assert.equal((live.match(/data-action="jobControl"/g)||[]).length,4);
  assert.match(live,/data-job="j1" data-op="stop"/);
  assert.match(live,/data-job="j1" data-op="retry"/);
  assert.match(live,/data-job="j2" data-op="skip"/);
  assert.doesNotMatch(live,/data-job="j2" data-op="stop"/);
  assert.doesNotMatch(live,/data-job="j0"/);
  assert.doesNotMatch(todoDockHtml({items,running:false,noteTask:'t1'}),/jobControl/);
  assert.doesNotMatch(todoDockHtml({items,running:true,noteTask:''}),/jobControl/);
});

const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {roleTemplates,wordCount,suggestAgentName,teamsOf,isTeamMember,effectiveRoleDefinition,agentProfile,hydrate}=require('../profiles.cjs');
const {Office,fresh,buildSoloHandoffPackage}=require('../office.cjs');
const {NormalChatManager,normalizeNormalChats}=require('../normal-chat.cjs');
const {FALLBACK_MODELS,invocation,agyModels}=require('../engine.cjs');

test('Tüm 12 yerleşik rol tanımı 300-400 kelime aralığındadır ve özelleştirme korunur',()=>{
  assert.equal(roleTemplates.length,12);
  for(const r of roleTemplates){
    const wc=wordCount(r.instructions);
    assert.ok(wc>=300&&wc<=400,`${r.id} rol tanımı ${wc} kelime (300-400 arası olmalı)`);
  }
  const s={roles:[{id:'dev',name:'Geliştirici',instructions:'Kullanıcının özel rol tanımı'}],agents:[],teams:[]};
  hydrate(s);
  assert.equal(s.roles.find(r=>r.id==='dev').instructions,'Kullanıcının özel rol tanımı');
  const legacy={roles:[{id:'dev',name:'Geliştirici',instructions:'Mevcut kod akışını incele. Değişikliği uygula, davranışı doğrula ve değişen dosyaları devret.'}],agents:[],teams:[]};
  hydrate(legacy);
  assert.ok(wordCount(legacy.roles.find(r=>r.id==='dev').instructions)>=300);
});

test('suggestAgentName benzersiz isim önerir ve agentProfile mevcut access bilgisini korur',()=>{
  const n1=suggestAgentName('lead',[],0);
  const n2=suggestAgentName('lead',[n1],0);
  assert.notEqual(n1,n2);
  const s=fresh(TMP_PROJECT);
  const existing={id:'a1',name:'Ömer',role:'dev',access:'full',write:true,floor:1,engine:'codex',look:0,color:'#dc845c',disabled:[]};
  s.agents.push(existing);
  const updated=agentProfile(s,{id:'a1',name:'Ömer',role:'dev',description:'Özel not',roleDefinition:'Kendi rol metnim'},existing);
  assert.equal(updated.access,'full');
  assert.equal(updated.roleDefinition,'Kendi rol metnim');
  assert.equal(updated.description,'Özel not');
});

test('Takım üyeliği ve bağımsız ajan ayrımı gerçek üyeliği izler',async()=>{
  const s=fresh(TMP_PROJECT);
  const solo=agentProfile(s,{role:'dev',description:'Bağımsız not',roleDefinition:'Sadece bağımsız geliştirici olarak çalış.'},{id:'solo-omer',name:'Ömer',role:'dev',engine:'codex',floor:1,enabled:true,disabled:[]});
  s.agents.push(solo);
  assert.equal(isTeamMember(s,solo.id),false);
  assert.equal(teamsOf(s,solo.id).length,0);
  assert.equal(isTeamMember(s,s.teams[0].lead),true);
  assert.equal(effectiveRoleDefinition(s,solo),'Sadece bağımsız geliştirici olarak çalış.');

  const prompts=[];
  const office=new Office(s,()=>{},async(a,p)=>{prompts.push(p);return {text:'Bağımsız yanıt'}});
  const t={id:'solo-t1',title:'Test',description:'Test işi',target:solo.id,status:'Yapılacak',files:[],folders:[],created:Date.now()};
  s.tasks.push(t);
  await office.start(t,solo.id);
  assert.match(prompts[0],/Sadece bağımsız geliştirici olarak çalış/);
  assert.match(prompts[0],/no team connection in this session/i);
});

test('Takım içi tek ajan çalışması varsayılan bağımsızdır ve lidere tam devir paketi aktarılır',async()=>{
  const s=fresh(TMP_PROJECT);
  const team=s.teams[0];
  const dev=s.agents.find(a=>a.id!==team.lead&&a.role==='dev');
  const qa=s.agents.find(a=>a.id!==team.lead&&a.role==='qa');
  const calls=[];
  const office=new Office(s,()=>{},async(agent,prompt)=>{
    calls.push({id:agent.id,prompt});
    if(agent.id===dev.id&&calls.length===1){
      return {text:'## Sonuç ve Yapılanlar\n- Form güncellendi\n## Kontroller ve Testler\n- npm test: 10/10 geçti\n## Hatalar / Eksikler\n- Yok\nDevir: @'+qa.name+' - kontrol et'};
    }
    if(agent.id===team.lead){
      if(prompt.includes('TEAM ESCALATION INSTRUCTIONS'))return {text:JSON.stringify({plan:'QA doğrulaması',reply:'',jobs:[{id:'qa1',agent:qa.id,task:'Değişikliği doğrula',after:[]}],question:''})};
      return {text:JSON.stringify({approved:true,report:'Lider inceledi ve ekip onayıyla tamamladı.',decisions:[],lessons:[],revise:[],question:''})};
    }
    return {text:JSON.stringify({passed:true,report:'QA tüm kontrolleri doğruladı.'})};
  });

  const soloTask={id:'solo-in-team',title:'Form düzelt',description:'@'+dev.name+' formu düzelt',target:team.id,session:'S1',mention:dev.id,status:'Yapılacak',files:[],folders:[],created:Date.now()};
  s.tasks.push(soloTask);
  await office.start(soloTask,team.id);
  assert.equal(calls.length,1,'Varsayılan solo modda devir yapılmaz');
  assert.equal(calls[0].id,dev.id);
  assert.equal(soloTask.soloAgent,dev.id);
  soloTask.edited=['ui/forms.js'];
  soloTask.verification={status:'passed',command:'npm test',detail:'10 passed'};

  const pkg=buildSoloHandoffPackage(s,team.id,'S1',soloTask.id);
  assert.equal(pkg.agentId,dev.id);
  assert.deepEqual(pkg.files,['ui/forms.js']);
  assert.equal(pkg.verification.status,'passed');
  assert.match(pkg.promptText,/Form güncellendi/);

  const escalated={id:'esc-1',title:'Takıma aktarıldı',description:'Lider değerlendirsin',target:team.id,session:'S1',escalatedFrom:pkg,status:'Yapılacak',files:[],folders:[],created:Date.now()};
  s.tasks.push(escalated);
  await office.start(escalated,team.id);
  assert.equal(escalated.status,'Bitti');
  const leadPlanCall=calls.find(c=>c.id===team.lead);
  assert.ok(leadPlanCall,'Takım lideri çağrılmalı');
  assert.match(leadPlanCall.prompt,/TEAM ESCALATION INSTRUCTIONS/);
  assert.match(leadPlanCall.prompt,/ui\/forms\.js/);
  assert.match(leadPlanCall.prompt,/Form güncellendi/);
  assert.ok(calls.some(c=>c.id===qa.id),'Lider işi ekip üyesine dağıtabilmeli');
});

test('NormalChatManager ajan/takım olmadan bağımsız CLI oturumu yürütür, model/efor değiştirir, kuyruk ve çatal destekler',async()=>{
  const s=fresh(TMP_PROJECT);
  s.normalChats=[];
  const seen=[];
  const mgr=new NormalChatManager(()=>s,()=>{},async(agent,prompt,proj,signal,onActivity)=>{
    seen.push({engine:agent.engine,model:agent.model,effort:agent.effort,access:agent.access,normalChat:agent.normalChat,prompt,resumeId:agent.resumeId});
    onActivity({session:'cli-sess-'+agent.engine});
    onActivity('Read · package.json');
    onActivity({todos:[{text:'İncele',status:'completed'}]});
    onActivity({test:{passed:true,command:'npm test'}});
    return {text:'Doğrudan CLI yanıtı #'+seen.length,sessionId:'cli-sess-'+agent.engine,tokens:120,cost:0.004};
  });

  const chat=mgr.create({engine:'claude',model:'claude-opus-5-5',effort:'high'});
  assert.equal(chat.engine,'claude');
  assert.equal(chat.model,'claude-opus-5-5');
  assert.equal(chat.effort,'high');

  await mgr.send({id:chat.id,text:'Merhaba CLI'});
  // send launches background turn; wait briefly for promise completion
  while(mgr.isRunning(chat.id))await new Promise(r=>setTimeout(r,10));
  assert.equal(seen.length,1);
  assert.equal(seen[0].normalChat,true);
  assert.doesNotMatch(seen[0].prompt,/Role definition|Team membership|Takım Lideri/);
  assert.equal(chat.nativeSessionId,'cli-sess-claude');
  assert.equal(chat.messages.at(-1).text,'Doğrudan CLI yanıtı #1');
  assert.equal(chat.messages.at(-1).todos.items.length,1);

  mgr.configure({id:chat.id,engine:'codex',model:'gpt-6.2-sol',effort:'xhigh',cliMode:'read'});
  assert.equal(chat.nativeSessionId,'');
  assert.equal(chat.engine,'codex');
  assert.equal(chat.model,'gpt-6.2-sol');
  assert.equal(chat.effort,'xhigh');
  assert.equal(chat.cliMode,'read');

  await mgr.send({id:chat.id,text:'İkinci soru'});
  while(mgr.isRunning(chat.id))await new Promise(r=>setTimeout(r,10));
  assert.equal(seen[1].engine,'codex');
  assert.equal(seen[1].access,'read');
  assert.match(seen[1].prompt,/Merhaba CLI/);

  const forked=mgr.fork(chat.id,chat.messages[0].id);
  assert.notEqual(forked.id,chat.id);
  assert.equal(forked.messages.length,1);

  mgr.delete(forked.id);
  assert.equal(s.normalChats.length,1);
  assert.equal(normalizeNormalChats(s.normalChats).length,1);
});

test('2026 güncel model listeleri (Claude 5.5, Codex GPT-6.2, Antigravity Gemini 4, OpenCode) ve CLI bayrakları tutarlıdır',()=>{
  for(const k of ['codex','claude','gemini','opencode']){
    assert.ok(FALLBACK_MODELS[k].length>=5,`${k} fallback model listesi dolu olmalı`);
  }
  assert.ok(FALLBACK_MODELS.claude.some(m=>m.id==='claude-opus-5-5'&&/5\.5/.test(m.name)));
  assert.ok(FALLBACK_MODELS.claude.some(m=>m.id==='claude-fable-5-2'&&/5\.2/.test(m.name)));
  assert.ok(FALLBACK_MODELS.claude.some(m=>m.id==='claude-sonnet-5-5'&&/5\.5/.test(m.name)));
  assert.ok(FALLBACK_MODELS.claude.some(m=>m.id==='claude-haiku-5-5'&&/5\.5/.test(m.name)));

  const claudeDefault=invocation({engine:'claude',model:'default',effort:'high',normalChat:true},'selam',process.cwd());
  assert(!claudeDefault.flags.includes('--model'),'Claude default modelde --model bayrağı geçilmemeli');
  assert.equal(claudeDefault.extraEnv.CLAUDE_CODE_EFFORT_LEVEL,'high');
  assert(!claudeDefault.flags.includes('--disallowedTools'),'Normal CLI modunda ajan yasakları eklenmemeli');

  const agy=agyModels('gemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-carbon-xhigh\tGemini 4 Carbon (XHigh)');
  assert.equal(agy.length,2);
  assert.ok(agy[0].efforts.includes('high'));
});

test('UI yardımcıları (memberDisplay, sessionRows, çapraz ofis odaları) kurallara tam uyar',async()=>{
  const {memberDisplay}=await import('../ui/shared.js');
  const {sessionRows,sessionKey,CHAT_MODES,NORMAL_TARGET}=await import('../ui/session-list.js');
  const {officeRooms,architecture,DESKS_SOLO}=await import('../ui/scene.js');
  assert.deepEqual(CHAT_MODES,['normal','individual','team']);

  const s=fresh(TMP_PROJECT);
  const team=s.teams[0];
  const lead=s.agents.find(a=>a.id===team.lead);
  const solo=agentProfile(s,{role:'dev'},{id:'solo-1',name:'Ömer',role:'dev',engine:'codex',floor:1,enabled:true,disabled:[]});
  s.agents.push(solo);

  // Takım üyesi: rol üstte, ajan adı altta
  const mdTeam=memberDisplay(s,lead,team);
  assert.equal(mdTeam.roleTop,'Takım Lideri');
  assert.equal(mdTeam.nameBottom,lead.name);

  // Eski tekrarlı isim hatasını önler
  const dupAgent={...lead,id:'dup-1',name:'Takım lideri'};
  const mdDup=memberDisplay(s,dupAgent,team);
  assert.notEqual(mdDup.roleTop.toLocaleLowerCase('tr'),mdDup.nameBottom.toLocaleLowerCase('tr'));

  // Bağımsız ajan: "Ömer — Geliştirici"
  const mdSolo=memberDisplay(s,solo,null);
  assert.equal(mdSolo.independentLabel,'Ömer — Geliştirici');

  // Tek kimlik + birleşik 'all' listesi
  s.normalChats=[{id:'nc1',title:'CLI Deneme',engine:'claude',model:'claude-opus-5-5',messages:[],createdAt:1,updatedAt:2}];
  const indRows=sessionRows(s,'individual',{current:sessionKey(solo.id,'')});
  assert.ok(indRows.some(r=>r.target===solo.id));
  assert.ok(!indRows.some(r=>r.target===lead.id));
  const allRows=sessionRows(s,'all',{current:sessionKey(solo.id,'')});
  assert.ok(allRows.some(r=>r.target===NORMAL_TARGET&&r.id==='nc1'));
  assert.ok(allRows.some(r=>r.target===solo.id));

  // 3B Ofis: çapraz 2 Takım + 2 Bireysel oda, bireysel odada 10 açık masa ve cam bölme yok
  const soloTpl=architecture({solo:true});
  assert.equal(soloTpl.glass.length,0,'Bireysel odada cam lider ofisi olmamalı');
  assert.equal(DESKS_SOLO.length,10,'Bireysel odada tam 10 masa olmalı');
  const diagRooms=officeRooms(architecture({solo:false}),soloTpl);
  assert.deepEqual(diagRooms.map(r=>r.kind),['team','solo','solo','team']);

  // Rol etiketleri: Türkçe + İngilizce kısaltma (Takım lideri (Lead), Geliştirici (Developer), Kalite uzmanı (QA))
  const {roleLabel,roleEnOf}=await import('../ui/shared.js');
  assert.equal(roleLabel(s.roles.find(r=>r.id==='lead')),'Takım lideri (Lead)');
  assert.equal(roleLabel(s.roles.find(r=>r.id==='dev')),'Geliştirici (Developer)');
  assert.equal(roleLabel(s.roles.find(r=>r.id==='qa')),'Kalite uzmanı (QA)');
  assert.equal(roleEnOf('architect'),'Architect');

  // Bağımsız (bireysel) ajan varsayılan olarak tam yetki ('full') alır ve handoffs null olur
  const soloProfile=agentProfile(s,{role:'dev'},{id:'solo-full',name:'Bora',engine:'codex',role:'dev',floor:1,enabled:true,disabled:[]});
  assert.equal(soloProfile.access,'full','Bağımsız ajan tam yetkili (full) olmalı');
  assert.equal(soloProfile.permissionMode,'full');
  assert.equal(soloProfile.handoffs,null);
});

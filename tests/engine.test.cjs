const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {config,invocation,decode,activityKind,call,openModels,inspect,execute}=require('../engine.cjs');
test('activityKind çözülmüş araç satırlarını sınıflar',()=>{
  const cases={'':'düşünüyor','Yanıt hazırlanıyor':'düşünüyor','Read · a.js':'okuyor','Grep · foo':'okuyor','read_file · x':'okuyor','Glob':'okuyor',
    'Edit · a.js':'yazıyor','Write · b.md':'yazıyor','apply_patch':'yazıyor','Bash · git status':'komut','command_execution':'komut',
    'Bash · npm test':'test','shell · node --test tests/a.cjs':'test','Bash · npx jest':'test','Bash · pytest -q':'test','Garip':'diğer'};
  for(const [text,kind] of Object.entries(cases))assert.equal(activityKind(text),kind,text);
  assert.equal(activityKind(decode('codex',{type:'item.completed',item:{type:'command_execution',command:'npm run test'}}).activity),'test');
  assert.equal(activityKind(decode('codex',{type:'item.completed',item:{type:'file_change',changes:[{path:'a.js'}]}}).activity),'yazıyor');
});
const {parse}=require('smol-toml');

test('Sohbetteki web tercihi sağlayıcının yerleşik araç ayarına ulaşır',()=>{
  const args=(engine,webMode)=>invocation({engine,webMode,access:'read',disabled:[]},'deneme',process.cwd());
  assert.ok(args('codex','on').flags.includes('web_search="live"'));
  assert.ok(args('codex','off').flags.includes('web_search="disabled"'));
  assert.ok(args('claude','off').flags.includes('WebFetch'));
  const agyFlags=args('gemini','off').flags;
  assert.deepEqual(JSON.parse(agyFlags[agyFlags.indexOf('--settings')+1]).permissions.deny,['web_search(*)','read_url(*)']);
  assert.equal(JSON.parse(args('opencode','on').extraEnv.OPENCODE_CONFIG_CONTENT).permission.webfetch,'allow');
});

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-engine-test-'));
  t.after(()=>{try{fs.rmSync(root,{force:true,recursive:true,maxRetries:6,retryDelay:80})}catch{}});
  function write(rel,data){const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data)}
  return {root,write};
}

test('Codex keeps existing skill denials and disables only selected integrations',t=>{
  const {root,write}=fixture(t);
  const previous=process.env.CODEX_HOME;process.env.CODEX_HOME=path.join(root,'profile');
  t.after(()=>{if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous});
  write('profile/config.toml','[[skills.config]]\nname="prior"\nenabled=false\n[plugins."studio@example"]\nenabled=true\n[mcp_servers.db]\ncommand="unused"\nenv={FAKE="private test value"}\n');
  write('.agents/skills/ui-designer/SKILL.md','Design');
  const inv=config('codex',root);
  assert(inv.plugins.includes('studio@example'));
  assert(inv.mcp.includes('db'));assert(!JSON.stringify(inv).includes('private test value'));
  const {flags}=invocation({engine:'codex',model:'sample',effort:'high',fast:'priority',disabled:['skills:ui-designer','plugins:studio@example','mcp:db']},'request',root);
  assert(flags.includes('mcp_servers.db.enabled=false'));
  assert(flags.includes('plugins.studio@example.enabled=false'));
  assert(flags.includes('service_tier="priority"'));
  assert(flags.includes('features.multi_agent_v2=false'));
  const rules=parse(flags.find(x=>x.startsWith('skills.config='))).skills.config;
  assert(rules.some(x=>x.name==='prior'&&x.enabled===false));
  assert(rules.some(x=>x.path===path.join(root,'.agents/skills/ui-designer/SKILL.md')&&x.enabled===false));
});

test('Codex gardener/schema invocation avoids ENAMETOOLONG when hundreds of skills are installed',t=>{
  const {root,write}=fixture(t);
  const previous=process.env.CODEX_HOME;process.env.CODEX_HOME=path.join(root,'profile');
  t.after(()=>{if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous});
  write('profile/config.toml','');
  for(let i=0;i<160;i++){
    write(`.agents/skills/very-long-skill-package-name-for-windows-limit-test-${i}/SKILL.md`,'skill');
  }
  const {flags}=invocation({engine:'codex',model:'gpt-6.2-sol',effort:'low',noMcp:true,schema:{type:'object'}},'analyze notes',root);
  const totalCmdLen=flags.join(' ').length;
  assert.ok(totalCmdLen<6000,`Codex komut satırı Windows sınırının altında kalmalı (şu an: ${totalCmdLen})`);
  assert.ok(flags.includes('features.skip_host_skill_discovery=true'));
  assert.ok(!flags.some(f=>f.startsWith('skills.config=')));
});

test('Claude passes isolated native settings and denies additional workers',t=>{
  const {root,write}=fixture(t);write('.claude/skills/studio-test/SKILL.md','skill');
  write('.claude/settings.json','{"enabledPlugins":{"art@studio":true}}');write('.mcp.json','{"mcpServers":{"testlocal":{"command":"example"}}}');
  const {flags}=invocation({engine:'claude',fast:'fast',disabled:['skills:studio-test','plugins:art@studio','mcp:testlocal']},'hi',root);
  const s=JSON.parse(flags[flags.indexOf('--settings')+1]);
  assert.equal(s.skillOverrides['studio-test'],'off');assert.equal(s.enabledPlugins['art@studio'],false);
  assert.equal(s.fastMode,true);assert.equal(s.ultracode,false);assert.equal(s.disableAllHooks,undefined,'tasarruf hookları ajan turunda kapatılmamalı');
  assert(flags.includes('mcp__testlocal__*'));assert(flags.includes('Agent'));assert(flags.includes('Task'));
});

test('Antigravity görevi stdin NDJSON user mesajı olarak alır ve oturumu sürdürür',()=>{
  const task='çok satırlı\ngörev "tırnak"';
  const {flags,prompt}=invocation({engine:'gemini',model:'gemini-3.8-flash-low',resumeId:'abc-123',access:'write',disabled:['skills:*']},task,process.cwd());
  assert.deepEqual(JSON.parse(prompt),{event:'user',message:{role:'user',content:task}});
  assert.ok(prompt.endsWith('\n'));
  assert.deepEqual(flags.slice(0,6),['-p','','--input-format','stream-json','--output-format','stream-json']);
  for(const [flag,value] of [['--model','gemini-3.8-flash-low'],['--conversation','abc-123'],['--mode','accept-edits']])assert.equal(flags[flags.indexOf(flag)+1],value);
  assert(flags.includes('--disable-slash-commands'));
  assert.equal(invocation({engine:'gemini',access:'read'},'x',process.cwd()).flags.at(-1),'plan');
  assert(invocation({engine:'gemini',access:'full'},'x',process.cwd()).flags.includes('--dangerously-skip-permissions'));
});

test('Antigravity olayları yanıt, etkinlik ve hata olarak çözülür',()=>{
  const step=u=>({event:'step_update',step_update:{conversation_id:'c1',...u}});
  assert.equal(decode('gemini',step({step_type:'tool',state:'ACTIVE',tool_name:'run_command',tool_info:{parameters:{CommandLine:'echo selam'}}})).activity,'run_command · echo selam');
  assert.equal(decode('gemini',step({step_type:'tool',state:'DONE',tool_name:'read_file'})).activity,'');
  const ok=decode('gemini',{event:'result',result:{status:'SUCCESS',response:'bitti\n',usage:{total_tokens:9}}});
  assert.equal(ok.response,'bitti\n');assert.equal(ok.usage.total_tokens,9);assert.equal(ok.error,null);
  assert.match(decode('gemini',{event:'result',result:{status:'ERROR',error:'stream input bozuk'}}).error,/stream input bozuk/);
  assert.match(decode('gemini',{event:'result',result:{status:'SUCCESS',response:'',denied_actions:[{action:'command'}]}}).error,/izin verilmeyen.*command/);
});

test('OpenCode reads JSONC safely, extracts variants and sets process-scoped permissions',t=>{
  const {root,write}=fixture(t);write('.opencode/skills/sample-skill/SKILL.md','skill');
  write('opencode.jsonc','{ // comment\n "mcp":{"hello":{"url":"https://test.invalid/a//b","enabled":true},}, "plugin": ["@studio/tool", ["pkg", {"sample":"omitted"}],], }');
  const inv=config('opencode',root);assert(inv.mcp.includes('hello'));assert(inv.plugins.includes('@studio/tool'));assert(!JSON.stringify(inv).includes('test.invalid'));
  const {flags,extraEnv}=invocation({engine:'opencode',model:'openai/gpt-5',effort:'high',access:'full',disabled:['skills:sample-skill','mcp:hello','plugins:*']},'hi',root);
  assert(flags.includes('openai/gpt-5#high'));assert(flags.includes('--auto'));assert(!flags.includes('--pure'));
  const content=JSON.parse(extraEnv.OPENCODE_CONFIG_CONTENT);assert.equal(content.permission.task,'deny');
  assert.deepEqual(content.plugin,[]);
  assert.equal(content.mcp.hello.enabled,false);assert.equal(content.permission.skill['sample-skill'],'deny');
  assert.deepEqual(openModels('provider/large\n{\n"name":"Large", "variants":{"high":{},"off":{"disabled":true}}\n}\nprovider/mini\n{\n"name":"Mini"\n}'),[{id:'provider/large',name:'Large',efforts:['high']},{id:'provider/mini',name:'Mini',efforts:[]}]);
});

test('CLI output keeps binary Git status and model event types separate',async()=>{
  const raw=await call('node',['-e','process.stdout.write(" M filename\\0")'],{encoding:'buffer'});
  assert(Buffer.isBuffer(raw));assert.equal(raw.toString(),' M filename\0');
  assert.equal(decode('codex',{type:'item.completed',item:{type:'agent_message',text:'final'}}).response,'final');
  assert(!decode('codex',{type:'item.completed',item:{type:'reasoning',text:'internal'}}).response);
  assert.equal(decode('claude',{type:'assistant',message:{content:'text'}}).activity,'');
  assert.equal(decode('opencode',{type:'tool_use',part:{tool:'read',state:{title:'source'}}}).activity,'read · source');
});

test('missing engines still expose official install and update actions',async t=>{
  const {root}=fixture(t),old=process.env.PATH,local=process.env.LOCALAPPDATA;
  process.env.PATH=root;process.env.LOCALAPPDATA=root;t.after(()=>{process.env.PATH=old;process.env.LOCALAPPDATA=local});
  const result=await inspect('gemini',root);
  assert.equal(result.installed,false);assert.match(result.installCommand,/antigravity\.google/);assert.equal(result.updateCommand,'agy update');assert.equal(result.controls.skills,'individual');
});

test('native attachment arguments preserve literal filenames and use supported media',t=>{
  const {root}=fixture(t);
  const image=path.join(root,'task $(echo sample); 1.png'),doc=path.join(root,'brief test.txt');
  const files=[{path:image},{path:doc}],codex=invocation({engine:'codex'},'task',root,files).flags;
  assert.equal(codex[codex.indexOf('-i')+1],image);assert(!codex.includes(doc));assert.equal(codex.at(-1),'-');
  const open=invocation({engine:'opencode'},'task',root,files).flags;
  assert.deepEqual(open.flatMap((v,i)=>v==='--file'?[open[i+1]]:[]),[image,doc]);
});

test('execute final yanıt sonrası kapanmayan alt süreci temizler ve takılan araç çağrısını zaman aşımıyla keser',async t=>{
  const {root,write}=fixture(t);
  const oldPath=process.env.PATH;
  process.env.PATH=root+path.delimiter+(oldPath||'');
  t.after(()=>{process.env.PATH=oldPath});

  // 1) Final yanıt geldi ama süreç kapanmıyor (askıda alt süreç / açık stdout borusu)
  write('codex.cmd','@echo off\r\n');
  write('node_modules/@openai/codex/package.json',JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  write('node_modules/@openai/codex/fake.js',`
    process.stdin.resume();
    process.stdin.on('end',()=>{
      console.log(JSON.stringify({type:'thread.started',thread_id:'thr-hang-1'}));
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Final cevap hazır'}}));
      console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:5,output_tokens:5}}));
      setInterval(()=>{},60000);
    });
  `);
  const notes=[];
  const res=await execute(
    {engine:'codex',access:'full',_timeouts:{resultGraceMs:220,toolIdleMs:5000,thinkIdleMs:5000}},
    'test',root,new AbortController().signal,d=>notes.push(d)
  );
  assert.equal(res.text,'Final cevap hazır');
  assert.equal(res.sessionId,'thr-hang-1');

  // 2) Araç çağrısı başladı ve tamamen sessiz kaldı -> watchdog zaman aşımıyla keser
  write('node_modules/@openai/codex/fake.js',`
    process.stdin.resume();
    process.stdin.on('end',()=>{
      console.log(JSON.stringify({type:'thread.started',thread_id:'thr-stall-2'}));
      console.log(JSON.stringify({type:'item.started',item:{type:'command_execution',command:'node verify-ops-ui.cjs'}}));
      setInterval(()=>{},60000);
    });
  `);
  await assert.rejects(
    ()=>execute(
      {engine:'codex',access:'full',_timeouts:{toolIdleMs:320,warnIdleMs:120,thinkIdleMs:5000}},
      'test',root,new AbortController().signal,()=>{}
    ),
    /Zaman aşımı.*verify-ops-ui\.cjs/
  );
});

test('Bağlam taşması tek yerde tanınır ve yalnız devam oturumunda bir kez kurtarılır',()=>{
  const {canRecoverContext}=require('../engine.cjs');
  const live=new AbortController().signal,stopped=AbortSignal.abort();
  for(const m of ['prompt is too long','context_length_exceeded','maximum context length','Token limit hit'])assert.equal(canRecoverContext(Error(m),{resumeId:'s1',signal:live}),true,m);
  assert.equal(canRecoverContext('context window full',{resumeId:'s1'}),true,'düz metin hata da tanınır');
  assert.equal(canRecoverContext(Error('usage limit reached'),{resumeId:'s1',signal:live}),false);
  assert.equal(canRecoverContext(Error('prompt is too long'),{resumeId:'',signal:live}),false,'taze oturumda kurtarılacak şey yok');
  assert.equal(canRecoverContext(Error('prompt is too long'),{resumeId:'s1',recovered:true,signal:live}),false,'ikinci kez denenmez');
  assert.equal(canRecoverContext(Error('prompt is too long'),{resumeId:'s1',signal:stopped}),false,'iptal edilen tur kurtarılmaz');
});

test('Kayıp yerel oturum (thread not found) taze oturumla bir kez kurtarılır',()=>{
  const {canRecoverContext}=require('../engine.cjs');
  const live=new AbortController().signal;
  for(const m of ['thread not found: 019a','no rollout found for thread id x','No conversation found with session ID: s1'])assert.equal(canRecoverContext(Error(m),{resumeId:'s1',signal:live}),true,m);
  const stale=Object.assign(Error('Codex oturumu bulunamadı (thread/resume): x'),{staleSession:true});
  assert.equal(canRecoverContext(stale,{resumeId:'s1',signal:live}),true,'bayraklı hata tanınır');
  assert.equal(canRecoverContext(stale,{resumeId:'s1',recovered:true,signal:live}),false,'ikinci kez denenmez');
  assert.equal(canRecoverContext(stale,{resumeId:'',signal:live}),false,'taze oturumda döngü yok');
  assert.equal(canRecoverContext(Error('file not found'),{resumeId:'s1',signal:live}),false,'alakasız not found kurtarma tetiklemez');
});

test('Claude kapalı MCP sunucularını --strict-mcp-config ile gerçekten dışlar ve şemasız turda --include-partial-messages açar',t=>{
  const {root,write}=fixture(t);
  write('.mcp.json',JSON.stringify({mcpServers:{keepme:{command:'node',args:['a.js']},dropme:{command:'node',args:['b.js']}}}));
  const {flags}=invocation({engine:'claude',disabled:['mcp:dropme']},'hi',root);
  assert.ok(flags.includes('--strict-mcp-config'));
  assert.ok(flags.includes('--include-partial-messages'));
  const mcpCfg=JSON.parse(flags[flags.indexOf('--mcp-config')+1]);
  assert.ok(mcpCfg.mcpServers.keepme);
  assert.equal(mcpCfg.mcpServers.dropme,undefined);

  const allOff=invocation({engine:'claude',disabled:['mcp:*']},'hi',root).flags;
  assert.ok(allOff.includes('--strict-mcp-config'));
  assert.deepEqual(JSON.parse(allOff[allOff.indexOf('--mcp-config')+1]).mcpServers,{});

  const withSchema=invocation({engine:'claude',schema:{type:'object'}},'hi',root).flags;
  assert.equal(withSchema.includes('--include-partial-messages'),false);
});

test('createTurnTracker başlatma, ilk yanıt, araç süresi ve tekrar çağrılarını doğru ölçer',()=>{
  const {createTurnTracker}=require('../engine.cjs');
  const tr=createTurnTracker('claude',{warmHit:false,spawnedAt:1000});
  tr.onEvent({type:'system',subtype:'init'},1800);
  tr.onEvent({type:'assistant',message:{content:[{type:'tool_use',id:'t1',name:'Read',input:{file_path:'a.js'}}]}},2000);
  const done1=tr.onEvent({type:'user',message:{content:[{type:'tool_result',tool_use_id:'t1',is_error:false}]}},2500);
  assert.equal(done1.toolDone.length,1);
  assert.equal(done1.toolDone[0].durationMs,500);
  assert.equal(done1.toolDone[0].repeated,false);
  tr.onEvent({type:'assistant',message:{content:[{type:'tool_use',id:'t2',name:'Read',input:{file_path:'a.js'}}]}},2600);
  const done2=tr.onEvent({type:'user',message:{content:[{type:'tool_result',tool_use_id:'t2',is_error:false}]}},2900);
  assert.equal(done2.toolDone[0].repeated,true);
  const evDelta=tr.onEvent({type:'stream_event',event:{delta:{type:'text_delta',text:'Merhaba'}}},3100);
  assert.equal(evDelta.delta,'Merhaba');
  tr.onEvent({type:'result',result:'Merhaba'},3500);
  const sum=tr.summary(3600);
  assert.equal(sum.startupMs,800);
  assert.equal(sum.firstVisibleMs,2100);
  assert.equal(sum.toolCount,2);
  assert.equal(sum.toolTimeMs,800);
  assert.equal(sum.repeatedTools,1);
  assert.equal(sum.totalMs,2500);
  assert.equal(sum.teardownMs,100);
});

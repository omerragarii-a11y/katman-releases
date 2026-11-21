const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn, execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {createInterface} = require('node:readline');
const runFile = promisify(execFile);
const {accessOf}=require('./profiles.cjs');
const home = os.homedir();
const engines = {
  codex: { name:'Codex', vendor:'OpenAI', color:'#99ccaa', pkg:'@openai/codex', login:'codex login', update:'codex update', docs:'https://developers.openai.com/codex/cli/' },
  claude: { name:'Claude Code', vendor:'Anthropic', color:'#e99b77', pkg:'@anthropic-ai/claude-code', login:'claude auth login', update:'claude update', docs:'https://code.claude.com/docs/en/cli-reference' },
  gemini: { name:'Gemini CLI', vendor:'Google', color:'#94b5ff', pkg:'@google/gemini-cli', login:'gemini', docs:'https://geminicli.com/docs/cli/headless/' },
  opencode: { name:'OpenCode', vendor:'Anomaly', color:'#c6b4fa', pkg:'opencode-ai', login:'opencode auth login', update:'opencode upgrade', docs:'https://opencode.ai/docs/cli/' }
};
const neutral = os.tmpdir();
let liveInventory;
const individual={skills:'individual',plugins:'individual',mcp:'individual'};
const readSmall=(f)=>{try{const s=fs.statSync(f);return s.isFile()&&s.size<=4*1024*1024?fs.readFileSync(f,'utf8'):''}catch{return ''}};
const json = (f, fallback={}) => {
  try {
    let text=readSmall(f).replace(/^\uFEFF/,'');
    if(f.endsWith('.jsonc')){
      const tokens=/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
      text=text.replace(tokens,s=>s.startsWith('"')?s:' ').replace(/"(?:\\.|[^"\\])*"|,\s*(?=[}\]])/g,s=>s.startsWith('"')?s:'');
    }
    return JSON.parse(text);
  }catch{return fallback}
};
const names = (dir, directories=false) => {try{return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>!directories||e.isDirectory()||e.isSymbolicLink()).map(e=>e.name)}catch{return []}};
const validName = v=>typeof v==='string' && /^[\w@./:+ -]{1,180}$/u.test(v) && !v.includes('://') && !v.includes('..') && !['constructor','prototype','__proto__'].includes(v);
function codexSettings(project){
  const settings={mcp_servers:{},plugins:{},skillRules:[]};
  for(const f of [path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'config.toml'),path.join(project,'.codex/config.toml')]){
    try{
      const c=require('smol-toml').parse(readSmall(f));Object.assign(settings.mcp_servers,c.mcp_servers);Object.assign(settings.plugins,c.plugins);
      if(Array.isArray(c.skills?.config))settings.skillRules.push(...c.skills.config.filter(x=>typeof x?.enabled==='boolean'&&(typeof x.name==='string'||typeof x.path==='string')));
    }catch{}
  }
  return settings;
}
function resolveTool(id) {
  const dirs = (process.env.PATH || '').split(path.delimiter).map(d=>d.replace(/^"|"$/g,'')).filter(d=>path.isAbsolute(d));
  for(const dir of dirs){
    const exe = path.join(dir,id+(process.platform==='win32'?'.exe':''));
    if(fs.existsSync(exe)){
      if(process.platform==='win32'&&/[\\/]scoop[\\/]shims$/i.test(dir)){
        const target=/^path\s*=\s*"([^"]+\.exe)"\s*$/im.exec(readSmall(path.join(dir,id+'.shim')))?.[1];
        if(target&&path.isAbsolute(target)&&fs.existsSync(target))return {file:target,args:[],manager:'scoop'};
      }
      return {file:exe,args:[]};
    }
    const pkg=engines[id]?.pkg;
    if(pkg && fs.existsSync(path.join(dir,id+'.cmd'))){
      const base=path.join(dir,'node_modules',pkg);
      const bin=json(path.join(base,'package.json')).bin;
      const entry=typeof bin==='string'?bin:bin?.[id];
      const node=resolveTool('node');
      if(node && entry && fs.existsSync(path.join(base,entry))) return {file:node.file,args:[path.join(base,entry)]};
    }
  }
  return null;
}
async function call(id,args,options={}){
  const tool=resolveTool(id);
  if(!tool)throw Error(id+' bulunamadı.');
  const {stdout}=await runFile(tool.file,[...tool.args,...args],{windowsHide:true,timeout:20000,maxBuffer:4*1024*1024,...options});
  return Buffer.isBuffer(stdout)?stdout:stdout.trim();
}
function config(id,project) {
  const codexDir=process.env.CODEX_HOME || path.join(home,'.codex');
  const base=id==='codex'?codexDir:id==='opencode'?(process.env.OPENCODE_CONFIG_DIR||path.join(process.env.XDG_CONFIG_HOME||path.join(home,'.config'),'opencode')):id==='claude'?(process.env.CLAUDE_CONFIG_DIR||path.join(home,'.claude')):path.join(home,'.gemini');
  let mcp={}, plugins={}, disabledSkills=new Set(), additionalModels=[];
  const skillDirs=[path.join(base,'skills'),path.join(project,'.'+id,'skills')];
  if(id==='codex') {
    const c=codexSettings(project);mcp=c.mcp_servers;plugins=c.plugins;
    for(const r of c.skillRules){const k=r.path||r.name;if(r.enabled)disabledSkills.delete(k);else disabledSkills.add(k)}
    skillDirs.push(path.join(base,'skills','.system'));
  } else if(id==='claude'){
    const user=json(path.join(home,'.claude.json'));
    mcp={...user.mcpServers,...user.projects?.[project]?.mcpServers,...json(path.join(project,'.mcp.json')).mcpServers};
    for(const f of [path.join(base,'settings.json'),path.join(project,'.claude/settings.json'),path.join(project,'.claude/settings.local.json')]){
      const c=json(f);Object.assign(plugins,c.enabledPlugins);for(const [k,v] of Object.entries(c.skillOverrides||{})){if(v==='off')disabledSkills.add(k);else disabledSkills.delete(k)}
    }
    const installations=json(path.join(base,'plugins/installed_plugins.json')).plugins;
    for(const [plugin,entries] of Object.entries(installations||{})){
      if(plugins[plugin]!==true||!Array.isArray(entries))continue;
      const e=entries.findLast(v=>v?.installPath&&(!v.projectPath||v.projectPath===project));
      if(e?.installPath)skillDirs.push([path.join(e.installPath,'skills'),plugin.split('@')[0]+':']);
    }
  }else{
    const files=id==='gemini'?[path.join(base,'settings.json'),path.join(project,'.gemini/settings.json')]:
      [base,project,path.join(project,'.opencode')].flatMap(dir=>['opencode.json','opencode.jsonc'].map(n=>path.join(dir,n)));
    for(const f of files){
      const c=json(f);Object.assign(mcp,c.mcpServers||c.mcp);
      for(const p of (Array.isArray(c.plugin)?c.plugin:[])){const n=Array.isArray(p)?p[0]:p;if(validName(n))plugins[n]=true}
      for(const n of (Array.isArray(c.skills?.disabled)?c.skills.disabled:[]))disabledSkills.add(n);
      if(id==='gemini')additionalModels.push(...Object.keys(c.modelConfigs?.aliases||{}),c.model?.name);
    }
    if(id==='gemini')for(const dir of names(path.join(base,'extensions'),true)){
      const dirpath=path.join(base,'extensions',dir),manifest=json(path.join(dirpath,'gemini-extension.json'));
      if(validName(manifest.name)){plugins[manifest.name]=true;skillDirs.push(path.join(dirpath,'skills'));Object.assign(mcp,manifest.mcpServers)}
    }
    if(id==='opencode'){
      for(const dir of [path.join(base,'plugins'),path.join(project,'.opencode/plugins')])for(const n of names(dir))if(/\.[cm]?[jt]s$/.test(n))plugins[n]=true;
      skillDirs.push(path.join(home,'.claude/skills'),path.join(project,'.claude/skills'));
    }
  }
  if(['codex','opencode','gemini'].includes(id))skillDirs.push(path.join(home,'.agents/skills'),path.join(project,'.agents/skills'));
  const skills=new Map();
  for(const item of skillDirs){
    const [dir,prefix='']=Array.isArray(item)?item:[item];for(const s of names(dir,true)){
      const f=path.join(dir,s,'SKILL.md'),n=prefix+s;if(validName(n)&&!disabledSkills.has(n)&&!disabledSkills.has(f)&&fs.existsSync(f))skills.set(n,f);
    }
  }
  return {skills:[...skills].map(([name,file])=>({name,file})),plugins:Object.keys(plugins).filter(k=>validName(k)&&plugins[k]!==false&&plugins[k]?.enabled!==false),mcp:Object.keys(mcp).filter(k=>validName(k)&&mcp[k]?.enabled!==false),additionalModels:[...new Set(additionalModels.filter(validName))]};
}
// Metadata-only handshakes never submit a user message or start a model turn.
function handshake(id,args,first,receive,timeout=18000){
  const t=resolveTool(id),info={};
  return new Promise(resolve=>{
    const p=spawn(t.file,[...t.args,...args],{stdio:['pipe','pipe','ignore'],cwd:neutral,windowsHide:true});
    const finish=()=>{clearTimeout(timer);p.stdin.end();if(!p.killed)p.kill();resolve(info)};
    const timer=setTimeout(finish,timeout);
    p.once('error',finish);p.once('exit',finish);p.stdin.on('error',()=>{});
    const send=o=>{if(!p.stdin.destroyed&&!p.stdin.writableEnded)p.stdin.write(JSON.stringify(o)+'\n')};
    createInterface({input:p.stdout}).on('line',line=>{
      let msg;try{msg=JSON.parse(line)}catch{return}
      try{if(receive(msg,info,send))finish()}catch{finish()}
    });send(first);
  });
}
const rpc=(id,method,params)=>({jsonrpc:'2.0',id,method,params});
function tiers(m){
  const native=m.serviceTiers||m.service_tiers||[],legacy=m.additionalSpeedTiers||m.additional_speed_tiers||[];
  return [...new Set((native.length?native:legacy).map(v=>typeof v==='string'?(v==='fast'?'priority':v):v?.id).filter(v=>typeof v==='string'&&v!=='default'))];
}
function quotaWindows(q){
  if(!q)return;
  const result={};
  for(const k of ['primary','secondary']){
    const w=q[k];if(w&&Number.isFinite(w.usedPercent))result[k]={usedPercent:w.usedPercent,windowDurationMins:w.windowDurationMins,resetsAt:w.resetsAt};
  }
  if(Object.keys(result).length)return result;
}
const observedQuotas=new Map();
function parseClaudeLimits(event){
 if(event?.type!=='rate_limit_event')return {};
 const info=event.rate_limit_info||{},windows=info.unifiedWindows||{};
 const result={};
 for(const [source,key,time] of [['five_hour','primary',300],['seven_day','secondary',10080]]){
  const window=windows[source]||(info.rateLimitType===source?info:null);
  const fraction=window?.utilization;
  if(!Number.isFinite(fraction)||fraction<0||fraction>1)continue;
  result[key]={usedPercent:fraction*100,windowDurationMins:time,resetsAt:Number.isFinite(window.resetsAt)?window.resetsAt:undefined,observedAt:Date.now()};
 }
 return result;
}
function observedQuota(id){
 const data=observedQuotas.get(id)||{},now=Date.now()/1000;
 return Object.fromEntries(Object.entries(data).filter(([,w])=>!w.resetsAt||w.resetsAt>now));
}
async function codexInfo(project){
  const seen=new Set();
  return handshake('codex',['app-server'],rpc(1,'initialize',{clientInfo:{name:'katman',title:'Katman',version:'1.0.0'},capabilities:{experimentalApi:true}}),(m,info,send)=>{
    if(m.id===1&&m.result){
      send({jsonrpc:'2.0',method:'initialized'});
      send(rpc(2,'account/rateLimits/read',{}));send(rpc(3,'model/list',{limit:100}));send(rpc(4,'account/read',{}));
      send(rpc(5,'skills/list',{cwds:[project]}));send(rpc(6,'plugin/list',{cwds:[project]}));
    }
    if(![2,3,4,5,6].includes(m.id))return;
    seen.add(m.id);
    if(m.id===2)info.quota=quotaWindows(m.result?.rateLimits);
    if(m.id===3)info.models=m.result?.data?.filter(x=>!x.hidden).map(x=>({id:x.model||x.id,efforts:(x.supportedReasoningEfforts||[]).map(y=>y.reasoningEffort),tiers:tiers(x)}));
    if(m.id===4)info.auth=m.result?.account?'Bağlı':m.result?'Oturum gerekli':'Bilinmiyor';
    if(m.id===5&&m.result?.data){
      const skills=new Map();
      for(const s of m.result.data.flatMap(x=>x.skills||[]))if(s.enabled!==false&&validName(s.name)&&typeof s.path==='string')skills.set(s.name,{name:s.name,file:s.path});
      info.skills=[...skills.values()];
    }
    if(m.id===6&&m.result?.marketplaces)info.plugins=[...new Set(m.result.marketplaces.flatMap(x=>x.plugins||[]).filter(p=>p.installed&&p.enabled&&validName(p.id)).map(p=>p.id))];
    return seen.size===5;
  });
}
async function claudeInfo(){
  const args=['-p','--verbose','--input-format','stream-json','--output-format','stream-json','--no-session-persistence','--strict-mcp-config','--disable-slash-commands','--setting-sources','user','--settings','{"disableAllHooks":true}'];
  return handshake('claude',args,{type:'control_request',request_id:'catalog',request:{subtype:'initialize'}},(m,info)=>{
    if(m.type!=='control_response'||m.response?.request_id!=='catalog')return;
    const r=m.response.response;
    info.models=(r?.models||[]).map(x=>({id:x.value,name:x.displayName,efforts:x.supportedEffortLevels||[],tiers:x.supportsFastMode&&!r.fast_mode_disabled_reason?['fast']:[]}));
    if(r?.account?.subscriptionType||r?.account?.email)info.auth='Bağlı';
    return true;
  },25000);
}
async function geminiInfo(){
  return handshake('gemini',['--acp'],rpc(1,'initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'katman',version:'1.0'}}),(m,info,send)=>{
    if(m.id===1 && m.result)send(rpc(2,'session/new',{cwd:neutral,mcpServers:[]}));
    if(m.id!==2)return;
    const r=m.result;
    if(r){info.auth='Bağlı';info.models=(r.models?.availableModels||[]).map(x=>({id:x.modelId,name:x.name}));}
    else if(m.error){info.auth=m.error.code===-32000?'Oturum doğrulanamadı':'Bilinmiyor';info.notice=String(m.error.message||'').split('\n')[0].slice(0,200)}
    return true;
  },20000);
}
function openModels(raw){
  const models=[];
  const chunks=raw.split(/(?:^|\r?\n)([\w.-]+\/[^\s]+)\r?\n(?=\{)/g);
  for(let i=1;i<chunks.length;i+=2){
    try{const data=JSON.parse(chunks[i+1]);models.push({id:chunks[i],name:data.name,efforts:Object.entries(data.variants||{}).filter(([,v])=>v?.disabled!==true).map(([k])=>k)})}catch{}
  }
  return models;
}
async function inspect(id,project,{refreshModels=false}={}){
  const e=engines[id],installCommand='npm install -g '+e.pkg+'@latest';
  const result={id,...e,installed:false,models:[],installCommand,updateCommand:e.update||installCommand,controls:{...individual},...config(id,project)};
  const bin=resolveTool(id);if(!bin)return result;
  if(id==='opencode'){
    result.controls.plugins='group';
    if(bin.manager==='scoop')result.updateCommand='scoop update opencode';
  }
  if(bin.args?.length)result.updateCommand=installCommand;
  try{result.version=(await call(id,['--version'],{cwd:neutral,timeout:45000})).split(/\r?\n/).pop();result.installed=true}catch(error){result.error=error.message.split('\n')[0];return result}
  if(id==='codex'){
    const catalog=json(path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'models_cache.json')).models||[];
    const cached=catalog.filter(x=>x.visibility!=='hide').map(x=>({id:x.slug,efforts:(x.supported_reasoning_levels||[]).map(y=>y.effort),tiers:tiers(x)}));
    const info=await codexInfo(project);Object.assign(result,info);result.models=info.models?.length?info.models:cached;
    liveInventory={project,skills:result.skills,plugins:result.plugins};
    for(const m of result.models){const c=cached.find(x=>x.id===m.id);if(c && !m.tiers?.length)m.tiers=c.tiers}
  }
  if(id==='claude'){
    Object.assign(result,await claudeInfo());
    if(!result.models?.length)result.models=['sonnet','opus','haiku'].map(id=>({id}));
    try {
      const a=JSON.parse(await call(id,['auth','status','--json'],{cwd:neutral}));
      result.auth=a.loggedIn?'Bağlı':'Oturum gerekli';
      if(a.loggedIn)result.accountKind=String(a.subscriptionType||a.authMethod||'').slice(0,60);
    } catch { result.auth||='Doğrulanamadı' }
  }
  if(id==='gemini'){
    Object.assign(result,await geminiInfo());
    const models=new Map((result.models||[]).map(m=>[m.id,m]));
    for(const key of ['auto','pro','flash','flash-lite',...result.additionalModels])if(!models.has(key))models.set(key,{id:key});
    result.models=[...models.values()];
  }
  if(id==='opencode'){
    try{result.models=openModels(await call(id,['--pure','models','--verbose',...(refreshModels?['--refresh']:[])],{cwd:neutral,timeout:35000,maxBuffer:20*1024*1024}))}catch{}
    if(!result.models.length)try{result.models=(await call(id,['models'],{cwd:neutral})).split(/\r?\n/).filter(s=>/^[\w.-]+\/\S+$/.test(s)).map(id=>({id}))}catch{}
  }
  return result;
}
function invocation(agent,prompt,project,files=[]){
  const {engine:id,model,effort,fast,disabled=[]}=agent;
  const access=accessOf(agent);
  const flags=[], extraEnv={}; const inventory=disabled.length?config(id,project):{skills:[],mcp:[],plugins:[]};
  const encoded=v=>JSON.stringify(v);
  let policy='';
  if(id==='codex'){
    if(disabled.length&&liveInventory?.project===project)Object.assign(inventory,{skills:liveInventory.skills,plugins:liveInventory.plugins});
    flags.push('exec','--json','--skip-git-repo-check','--sandbox',{read:'read-only',write:'workspace-write',full:'danger-full-access'}[access],'-c','features.multi_agent=false','-c','features.multi_agent_v2=false');
    if(['on','off'].includes(agent.webMode))flags.push('-c','web_search='+encoded(agent.webMode==='on'?'live':'disabled'));
    for(const m of agent.memoryMcp||[])flags.push('-c','mcp_servers.katman_'+m.name+'.url='+encoded(m.url));
    if(effort)flags.push('-c','model_reasoning_effort='+encoded(effort));
    if(fast)flags.push('-c','service_tier='+encoded(fast));
    const offSkills=inventory.skills.filter(s=>disabled.includes('skills:'+s.name));
    if(offSkills.length){
      const rules=[...codexSettings(project).skillRules,...offSkills.map(s=>({path:s.file,enabled:false}))];
      flags.push('-c','skills.config=['+rules.map(s=>'{'+(s.path?'path='+encoded(s.path):'name='+encoded(s.name))+',enabled='+s.enabled+'}').join(',')+']');
    }
    for(const kind of ['plugins','mcp'])for(const name of inventory[kind])if(disabled.includes(kind+':'+name)){
      // Codex splits -c paths on literal dots; quotes would become part of the key.
      if(name.includes('.'))throw Error('Codex bu öğenin noktalı adını oturum bazında kapatamıyor: '+name);
      flags.push('-c',(kind==='mcp'?'mcp_servers':'plugins')+'.'+name+'.enabled=false');
    }
    if(model)flags.push('-m',model);
    for(const f of files)if(typeof f?.path==='string'&&path.isAbsolute(f.path)&&/\.(?:png|jpe?g|webp|gif)$/i.test(f.path))flags.push('-i',f.path);
    if(agent.resumeId)flags.push('resume',agent.resumeId);flags.push('-');
  }else if(id==='claude'){
    flags.push('-p','--verbose','--output-format','stream-json','--permission-mode',{read:'plan',write:'acceptEdits',full:'bypassPermissions'}[access]);
    if(model)flags.push('--model',model);if(effort)flags.push('--effort',effort);
    if(agent.resumeId)flags.push('--resume',agent.resumeId);
    if(agent.memoryMcp?.length)flags.push('--mcp-config',JSON.stringify({mcpServers:Object.fromEntries(agent.memoryMcp.map(m=>['katman_'+m.name,{type:'http',url:m.url}]))}));
    const settings={ultracode:false},deny=['Agent','Task','TeamCreate','Workflow'];
    if(agent.webMode==='on')flags.push('--allowedTools','WebSearch','WebFetch');if(agent.webMode==='off')deny.push('WebSearch','WebFetch');
    for(const n of inventory.mcp)if(disabled.includes('mcp:'+n))deny.push('mcp__'+n+'__*');
    const offSkills=inventory.skills.filter(s=>disabled.includes('skills:'+s.name)).map(s=>s.name);
    if(offSkills.length){
      settings.skillOverrides=Object.fromEntries(offSkills.map(n=>[n,'off']));
      for(const n of offSkills)deny.push('Skill('+n+')','Skill('+n+' *)');
    }
    if(disabled.includes('skills:*'))flags.push('--disable-slash-commands');
    const offPlugins=inventory.plugins.filter(n=>disabled.includes('plugins:'+n));
    if(offPlugins.length)settings.enabledPlugins=Object.fromEntries(offPlugins.map(n=>[n,false]));
    if(fast==='fast')settings.fastMode=true;
    flags.push('--settings',JSON.stringify(settings),'--disallowedTools',...deny);
  }else if(id==='gemini'){
    flags.push('-p','Read the task from stdin.','--output-format','stream-json','--approval-mode',{read:'plan',write:'auto_edit',full:'yolo'}[access]);
    if(model)flags.push('-m',model);
    if(agent.resumeId)flags.push('--resume',agent.resumeId);
    policy='[[rule]]\ntoolName = "invoke_agent"\ndecision = "deny"\npriority = 999\n';
    if(['on','off'].includes(agent.webMode))for(const tool of ['google_web_search','web_fetch'])policy+='\n[[rule]]\ntoolName = '+encoded(tool)+'\ndecision = '+encoded(agent.webMode==='on'?'allow':'deny')+'\npriority = 999\n';
    for(const s of inventory.skills.filter(s=>disabled.includes('skills:'+s.name))){
      const pattern='"name"\\s*:\\s*"'+s.name.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')+'"';
      policy+='\n[[rule]]\ntoolName = "activate_skill"\nargsPattern = '+encoded(pattern)+'\ndecision = "deny"\npriority = 999\n';
    }
    for(const [kind,flag] of [['plugins','--extensions'],['mcp','--allowed-mcp-server-names']]){
      if(disabled.some(x=>x.startsWith(kind+':')))flags.push(flag,...(inventory[kind].filter(n=>!disabled.includes(kind+':'+n)).length?inventory[kind].filter(n=>!disabled.includes(kind+':'+n)):['__katman_none__']));
    }
  }else if(id==='opencode'){
    flags.push('run','--format','json','--agent',access==='read'?'plan':'build');if(model)flags.push('-m',model);if(effort)flags.push('--variant',effort);
    for(const f of files)if(typeof f?.path==='string'&&path.isAbsolute(f.path))flags.push('--file',f.path);
    if(agent.resumeId)flags.push('--session',agent.resumeId);
    if(disabled.includes('plugins:*'))flags.push('--pure');
    const permission=access==='full'?{'*':'allow',task:'deny'}:access==='read'?{edit:'deny',bash:'deny',external_directory:'deny',task:'deny'}:{external_directory:'deny',task:'deny'},mcp={};
    if(['on','off'].includes(agent.webMode))permission.webfetch=permission.websearch=agent.webMode==='on'?'allow':'deny';
    for(const n of inventory.mcp)if(disabled.includes('mcp:'+n)){permission[n+'_*']='deny';mcp[n]={enabled:false}}
    const offSkills=inventory.skills.filter(s=>disabled.includes('skills:'+s.name)).map(s=>s.name);
    if(offSkills.length)permission.skill=Object.fromEntries(offSkills.map(n=>[n,'deny']));
    for(const m of agent.memoryMcp||[])mcp['katman_'+m.name]={type:'remote',url:m.url,enabled:true};
    extraEnv.OPENCODE_CONFIG_CONTENT=JSON.stringify({permission,mcp});
  }else throw Error('Motor tanınmadı.');
  return {flags,prompt,extraEnv,policy};
}
const TEST_COMMAND=/\b(jest|vitest|mocha|pytest|playwright|node\s+--test|(npm|pnpm|yarn|bun)\s+(run\s+)?test|go\s+test|cargo\s+test|dotnet\s+test)\b/i;
const READ_TOOL=/^(read|read_file|grep|glob|ls|list|view|find|search|websearch|web_search|webfetch|fetch|mcp)\b/i;
const WRITE_TOOL=/^(edit|multiedit|write|write_file|apply_patch|patch|replace|notebookedit|create)\b/i;
const COMMAND_TOOL=/^(bash|shell|command_execution|run_shell_command|command|exec|powershell|terminal)\b/i;
function activityKind(text){
  const line=String(text||'').split('\n')[0].trim(),tool=line.split(' · ')[0].trim();
  if(!line||/^yanıt hazırlanıyor/i.test(line))return 'düşünüyor';
  if(WRITE_TOOL.test(tool))return 'yazıyor';
  if(COMMAND_TOOL.test(tool))return TEST_COMMAND.test(line)?'test':'komut';
  if(READ_TOOL.test(tool))return 'okuyor';
  return 'diğer';
}
function decode(id,e){
  if(id==='codex'){
    const item=e.item||{}, response=item.type==='agent_message'&&e.type==='item.completed'?item.text:'';
    const label={command_execution:'Bash',file_change:'Edit',web_search:'WebSearch',mcp_tool_call:'MCP'}[item.type];
    const arg={command_execution:item.command,file_change:(item.changes||[]).map(x=>x.path).join(', '),web_search:item.query,mcp_tool_call:item.tool}[item.type];
    return {response,usage:e.usage,activity:label&&arg?label+' · '+arg:undefined,error:e.type==='turn.failed'?e.error?.message:null};
  }
  if(id==='claude')return {response:e.type==='result'?e.result:'',usage:e.usage,activity:Array.isArray(e.message?.content)?e.message.content.filter(x=>x.type==='tool_use').map(x=>[x.name,x.input?.file_path||x.input?.command||x.input?.query].filter(Boolean).join(' · ')).join('\n'):'',error:e.is_error?e.result||e.subtype:null};
  if(id==='gemini')return {response:e.type==='message'&&e.role==='assistant'?e.content:'',usage:e.stats,activity:e.type==='tool_use'?[e.tool_name,e.parameters?.file_path||e.parameters?.command].filter(Boolean).join(' · '):'',error:e.type==='error'||e.type==='result'&&e.status==='error'?e.error?.message||e.message||'Gemini görevi tamamlayamadı.':null};
  return {response:e.type==='text'?e.part?.text:'',usage:e.type==='step_finish'?e.part?.tokens:null,activity:e.type==='tool_use'?[e.part?.tool,e.part?.state?.title].filter(Boolean).join(' · '):'',error:e.type==='error'?e.error?.data?.message||e.error?.name:null};
}
function execute(agent,prompt,project,signal,onActivity,files=[]){
  const t=resolveTool(agent.engine);if(!t)throw Error(engines[agent.engine].name+' kurulu değil.');
  const {flags,extraEnv,policy}=invocation(agent,prompt,project,files);
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    let policyDir;
    if(policy){policyDir=fs.mkdtempSync(path.join(neutral,'katman-policy-'));const file=path.join(policyDir,'session.toml');fs.writeFileSync(file,policy,{mode:0o600});flags.push('--policy',file)}
    const p=spawn(t.file,[...t.args,...flags],{cwd:project,stdio:'pipe',windowsHide:true,env:{...process.env,...extraEnv}});
    let output='',err='',failure='',usage,sessionId,cost;
    const kill=()=>{if(process.platform==='win32' && p.pid)spawn('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'}).on('error',()=>p.kill());else p.kill()};
    signal.addEventListener('abort',kill,{once:true});
    createInterface({input:p.stdout}).on('line',line=>{
      let e;try{e=JSON.parse(line)}catch{return}
      if(agent.engine==='claude'&&e.type==='rate_limit_event'){
        const quota=parseClaudeLimits(e);
        if(Object.keys(quota).length)observedQuotas.set('claude',{...observedQuota('claude'),...quota});
      }
      const sid=e.thread_id||e.session_id||e.sessionID||e.part?.sessionID;if(typeof sid==='string'&&/^[\w-]{5,150}$/.test(sid))sessionId=sid;
      if(typeof e.total_cost_usd==='number')cost=e.total_cost_usd;if(agent.engine==='opencode'&&e.type==='step_finish'&&typeof e.part?.cost==='number')cost=(cost||0)+e.part.cost;
      if(e.type==='turn.started'||e.type==='init'||e.item?.type==='reasoning'&&e.type==='item.started')onActivity('Yanıt hazırlanıyor');
      const d=decode(agent.engine,e);
      if(d.response)output=((agent.engine==='codex'||agent.engine==='claude'?'':output)+d.response).slice(-240000);
      if((agent.engine==='opencode'&&e.type==='step_start')||(agent.engine==='gemini'&&e.type==='tool_use'))output='';
      if(d.usage){if(agent.engine==='opencode'){const t=d.usage;usage={total:(usage?.total||0)+(t.total??((t.input||0)+(t.output||0)+(t.reasoning||0)+(t.cache?.read||0)+(t.cache?.write||0)))}}else usage=d.usage}if(d.activity)onActivity(String(d.activity).slice(0,1600));
      if(d.error)failure=String(d.error);
    });
    p.stderr.on('data',b=>{err=(err+b).slice(-4000)});
    p.stdin.on('error',()=>{});p.stdin.end(prompt);
    p.on('error',reject);p.on('close',code=>{
      signal.removeEventListener('abort',kill);
      if(policyDir){try{fs.unlinkSync(path.join(policyDir,'session.toml'));fs.rmdirSync(policyDir)}catch{}}
      if(signal.aborted)return reject(Error('Çalışma durduruldu.'));
      if(code || failure || !output.trim())return reject(Error((failure||err.trim()||'Motor yanıt üretmedi.').slice(-1400)));
      resolve({text:output.trim(),usage,sessionId,cost});
    });
  });
}
module.exports={engines,inspect,call,resolveTool,execute,decode,activityKind,invocation,config,openModels,parseClaudeLimits,observedQuota};


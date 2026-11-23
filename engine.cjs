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
  // Kimlik 'gemini' kalır (kayıtlı ajanlar bozulmasın); çalışan ikili Google Antigravity CLI'dır (agy).
  gemini: { name:'Antigravity', vendor:'Google', color:'#94b5ff', bin:'agy', install:'start https://antigravity.google/download', login:'agy', update:'agy update', docs:'https://antigravity.google/' },
  opencode: { name:'OpenCode', vendor:'Anomaly', color:'#c6b4fa', pkg:'opencode-ai', login:'opencode auth login', update:'opencode upgrade', docs:'https://opencode.ai/docs/cli/' }
};
const AGY_EFFORTS=['low','medium','high','xhigh','max'];
const OPENCODE_DEFAULT_EFFORTS=['low','medium','high','xhigh'];
const CLAUDE_EFFORTS=['low','medium','high','xhigh','max'];
function formatModelLabel(id){
  const raw=String(id||'').trim();
  if(!raw)return 'Motor varsayılanı';
  const clean=raw.includes('/')?raw.split('/').slice(1).join('/'):raw;
  if(/^gpt-/i.test(clean))return clean.replace(/^gpt-/i,'GPT-').replace(/-([a-z])/g,(_,c)=>' '+c.toUpperCase());
  if(/^claude-/i.test(clean))return clean.replace(/^claude-/i,'Claude ').replace(/-(\d+)-(\d+)/g,' $1.$2').replace(/-([a-z])/g,(_,c)=>' '+c.toUpperCase());
  if(/^gemini-/i.test(clean))return clean.replace(/^gemini-/i,'Gemini ').replace(/-([a-z])/g,(_,c)=>' '+c.toUpperCase());
  return clean.replace(/[-_]+/g,' ').replace(/\b([a-z])/g,(_,c)=>c.toUpperCase());
}
// 2026 güncel doğrulanmış model katalogları; canlı CLI taraması döndüğünde yeni modeller otomatik öne eklenir.
const FALLBACK_MODELS={
  codex:[
    {id:'gpt-6.2-sol',name:'GPT-6.2 Sol',desc:'En güncel dengeli ajan kodlama ve akıl yürütme',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-6.2-astra',name:'GPT-6.2 Astra',desc:'En yüksek derin akıl yürütme ve mimari güç',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-6.1-sol',name:'GPT-6.1 Sol',desc:'Codex varsayılan yüksek verimli kodlama modeli',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-6.1-terra',name:'GPT-6.1 Terra',desc:'Günlük geliştirme ve hızlı döngüler için dengeli',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-6-astra',name:'GPT-6 Astra',desc:'Ağır akıl yürütme ve çok adımlı iş akışları',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-6-sol',name:'GPT-6 Sol',desc:'Güçlü kodlama ve kararlı ajan yürütmesi',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-6-luna',name:'GPT-6 Luna',desc:'Hızlı, hafif ve düşük maliyetli yürütme',efforts:['low','medium','high','xhigh','max'],tiers:['priority']},
    {id:'gpt-5.6-sol',name:'GPT-5.6 Sol',desc:'Önceki nesil dengeli kodlama modeli',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-5.6-terra',name:'GPT-5.6 Terra',desc:'Önceki nesil orta seviye model',efforts:['low','medium','high','xhigh','max','ultra'],tiers:['priority']},
    {id:'gpt-5.6-luna',name:'GPT-5.6 Luna',desc:'Önceki nesil hızlı hafif model',efforts:['low','medium','high','xhigh','max'],tiers:['priority']}
  ],
  claude:[
    {id:'default',name:'Otomatik (En güncel önerilen)',desc:'Claude Code hesabının önerdiği varsayılan sürüm',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'claude-opus-5-5',name:'Claude Opus 5.5',desc:'Uzun soluklu ajan kodlama ve karmaşık analiz · 1M bağlam',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'claude-fable-5-2',name:'Claude Fable 5.2',desc:'En üst seviye derin akıl yürütme ve uzun ufuklu görevler',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'claude-sonnet-5-5',name:'Claude Sonnet 5.5',desc:'Hız ve zekâ dengesi · günlük geliştirme · 1M bağlam',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'claude-haiku-5-5',name:'Claude Haiku 5.5',desc:'Yüksek hız ve düşük gecikmeli hafif görevler',efforts:[],tiers:[]},
    {id:'opus',name:'Opus (Otomatik son sürüm)',desc:'Takma ad · her güncellemede en yeni Opus sürümüne gider',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'fable',name:'Fable (Otomatik son sürüm)',desc:'Takma ad · her güncellemede en yeni Fable sürümüne gider',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'sonnet',name:'Sonnet (Otomatik son sürüm)',desc:'Takma ad · her güncellemede en yeni Sonnet sürümüne gider',efforts:CLAUDE_EFFORTS,tiers:[]},
    {id:'haiku',name:'Haiku (Otomatik son sürüm)',desc:'Takma ad · her güncellemede en yeni Haiku sürümüne gider',efforts:[],tiers:[]}
  ],
  gemini:[
    {id:'gemini-4-neon-xhigh',name:'Gemini 4 Neon (XHigh)',desc:'En güçlü günlük kodlama ve çok adımlı akıl yürütme',efforts:AGY_EFFORTS},
    {id:'gemini-4-neon-high',name:'Gemini 4 Neon (High)',desc:'Varsayılan dengeli Gemini 4 Neon',efforts:AGY_EFFORTS},
    {id:'gemini-4-neon-medium',name:'Gemini 4 Neon (Medium)',desc:'Hızlı ve verimli Gemini 4 Neon',efforts:AGY_EFFORTS},
    {id:'gemini-4-neon-low',name:'Gemini 4 Neon (Low)',desc:'En hızlı yanıt veren Gemini 4 Neon',efforts:AGY_EFFORTS},
    {id:'gemini-4-carbon-xhigh',name:'Gemini 4 Carbon (XHigh)',desc:'Büyük depo refactor ve uzun ufuklu mühendislik',efforts:AGY_EFFORTS},
    {id:'gemini-4-carbon-high',name:'Gemini 4 Carbon (High)',desc:'Derin proje düzeyinde mimari ve kodlama',efforts:AGY_EFFORTS},
    {id:'gemini-4-argon-high',name:'Gemini 4 Argon (High)',desc:'Ağır kurumsal analiz, mimari ve güvenlik',efforts:AGY_EFFORTS},
    {id:'gemini-4-argon-medium',name:'Gemini 4 Argon (Medium)',desc:'Dengeli Gemini 4 Argon',efforts:AGY_EFFORTS},
    {id:'gemini-4-argon-low',name:'Gemini 4 Argon (Low)',desc:'Hızlı Gemini 4 Argon',efforts:AGY_EFFORTS},
    {id:'gemini-4-hydrogen-xhigh',name:'Gemini 4 Hydrogen (XHigh)',desc:'Yüksek hızlı yürütücü · yüksek düşünme',efforts:AGY_EFFORTS},
    {id:'gemini-4-hydrogen-high',name:'Gemini 4 Hydrogen (High)',desc:'Hızlı geliştirme ve kısa geri bildirim döngüsü',efforts:AGY_EFFORTS},
    {id:'gemini-4-hydrogen-medium',name:'Gemini 4 Hydrogen (Medium)',desc:'Seri görev yürütme',efforts:AGY_EFFORTS},
    {id:'gemini-4-hydrogen-low',name:'Gemini 4 Hydrogen (Low)',desc:'Ultra hızlı hafif görevler',efforts:AGY_EFFORTS},
    {id:'gemini-3.8-flash-high',name:'Gemini 3.8 Flash (High)',desc:'Düşük gecikmeli hızlı model',efforts:AGY_EFFORTS},
    {id:'gemini-3.8-flash-medium',name:'Gemini 3.8 Flash (Medium)',desc:'Hızlı etkileşim ve özetleme',efforts:AGY_EFFORTS},
    {id:'gemini-3.8-flash-low',name:'Gemini 3.8 Flash (Low)',desc:'En hızlı Flash seviyesi',efforts:AGY_EFFORTS},
    {id:'claude-opus-5-5-high',name:'Claude Opus 5.5 (High)',desc:'Antigravity üzerinden Claude Opus 5.5',efforts:AGY_EFFORTS},
    {id:'claude-opus-5-5-medium',name:'Claude Opus 5.5 (Medium)',desc:'Antigravity üzerinden Claude Opus 5.5 dengeli',efforts:AGY_EFFORTS},
    {id:'claude-opus-5-5-low',name:'Claude Opus 5.5 (Low)',desc:'Antigravity üzerinden Claude Opus 5.5 hızlı',efforts:AGY_EFFORTS},
    {id:'claude-sonnet-5-5-high',name:'Claude Sonnet 5.5 (High)',desc:'Antigravity üzerinden Claude Sonnet 5.5',efforts:AGY_EFFORTS},
    {id:'claude-sonnet-5-5-medium',name:'Claude Sonnet 5.5 (Medium)',desc:'Antigravity üzerinden Claude Sonnet 5.5 dengeli',efforts:AGY_EFFORTS},
    {id:'claude-sonnet-5-5-low',name:'Claude Sonnet 5.5 (Low)',desc:'Antigravity üzerinden Claude Sonnet 5.5 hızlı',efforts:AGY_EFFORTS},
    {id:'gemini-pro-orchestrator-neon',name:'Orchestrator (Neon)',desc:'Dinamik planlama ve hızlı yürütme yönlendiricisi',efforts:AGY_EFFORTS},
    {id:'gemini-pro-orchestrator-g1-pro',name:'Orchestrator (Argon)',desc:'Argon tabanlı dinamik orkestrasyon',efforts:AGY_EFFORTS},
    {id:'gpt-oss-120b-medium',name:'GPT-OSS 120B (Medium)',desc:'Açık ağırlıklı 120B model',efforts:AGY_EFFORTS}
  ],
  opencode:[
    {id:'evren/auto',name:'Evren Auto',provider:'evren',desc:'Otomatik en uygun model yönlendirmesi',efforts:OPENCODE_DEFAULT_EFFORTS},
    {id:'evren/deepseek-v4.1-flash',name:'DeepSeek V4.1 Flash',provider:'evren',desc:'Hızlı kodlama ve akıl yürütme',efforts:OPENCODE_DEFAULT_EFFORTS},
    {id:'evren/gemma-4-31b',name:'Gemma 4 31B',provider:'evren',desc:'Açık ağırlıklı Gemma 4 31B',efforts:OPENCODE_DEFAULT_EFFORTS},
    {id:'evren/glm-5.3',name:'GLM 5.3',provider:'evren',desc:'Çok yönlü kodlama ve analiz',efforts:OPENCODE_DEFAULT_EFFORTS},
    {id:'evren/qwen3.8-flash-next',name:'Qwen 3.8 Flash Next',provider:'evren',desc:'Yüksek hızlı Qwen 3.8 kodlama modeli',efforts:OPENCODE_DEFAULT_EFFORTS}
  ]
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
  const name = engines[id]?.bin || id;
  const dirs = (process.env.PATH || '').split(path.delimiter).map(d=>d.replace(/^"|"$/g,'')).filter(d=>path.isAbsolute(d));
  // Antigravity kurulumu PATH'e yazılmadan önce açılan uygulamalar için varsayılan konum.
  if(name==='agy'&&process.env.LOCALAPPDATA)dirs.push(path.join(process.env.LOCALAPPDATA,'agy','bin'));
  for(const dir of dirs){
    const exe = path.join(dir,name+(process.platform==='win32'?'.exe':''));
    if(fs.existsSync(exe)){
      if(process.platform==='win32'&&/[\\/]scoop[\\/]shims$/i.test(dir)){
        const target=/^path\s*=\s*"([^"]+\.exe)"\s*$/im.exec(readSmall(path.join(dir,name+'.shim')))?.[1];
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
    const files=id==='gemini'?[path.join(base,'settings.json'),path.join(base,'antigravity','mcp_config.json'),path.join(project,'.gemini/settings.json')]:
      [base,project,path.join(project,'.opencode')].flatMap(dir=>['opencode.json','opencode.jsonc'].map(n=>path.join(dir,n)));
    for(const f of files){
      const c=json(f);Object.assign(mcp,c.mcpServers||c.mcp);
      for(const p of (Array.isArray(c.plugin)?c.plugin:[])){const n=Array.isArray(p)?p[0]:p;if(validName(n))plugins[n]=true}
      for(const n of (Array.isArray(c.skills?.disabled)?c.skills.disabled:[]))disabledSkills.add(n);
      if(id==='gemini')additionalModels.push(...Object.keys(c.modelConfigs?.aliases||{}),c.model?.name);
    }
    if(id==='gemini'){
      skillDirs.push(path.join(base,'config','skills'),path.join(base,'antigravity','skills'));
      for(const dir of names(path.join(base,'extensions'),true)){
        const dirpath=path.join(base,'extensions',dir),manifest=json(path.join(dirpath,'gemini-extension.json'));
        if(validName(manifest.name)){plugins[manifest.name]=true;skillDirs.push(path.join(dirpath,'skills'));Object.assign(mcp,manifest.mcpServers)}
      }
      for(const dir of names(path.join(base,'config','plugins'),true)){
        const dirpath=path.join(base,'config','plugins',dir);
        if(validName(dir)){plugins[dir]=true;skillDirs.push([path.join(dirpath,'skills'),dir+':']);const mc=json(path.join(dirpath,'mcp.json'));Object.assign(mcp,mc.mcpServers||mc.mcp)}
      }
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
const liveHandshakes=new Set();
// Called on app quit so inventory probes never outlive the window.
function stopHandshakes(){for(const p of liveHandshakes)if(p.exitCode===null)killTree(p);liveHandshakes.clear()}
// Kills a CLI process together with its children (Windows .cmd shims spawn the real node process as a child).
function killTree(p){
  if(process.platform==='win32'&&p.pid)spawn('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'}).on('error',()=>p.kill());
  else p.kill();
}
// Metadata-only handshakes never submit a user message or start a model turn.
function handshake(id,args,first,receive,timeout=18000){
  const t=resolveTool(id),info={};
  return new Promise(resolve=>{
    const p=spawn(t.file,[...t.args,...args],{stdio:['pipe','pipe','ignore'],cwd:neutral,windowsHide:true});
    // On Windows the CLI is often a .cmd shim: p.kill() would only end cmd.exe and orphan the real node child.
    let done=false;liveHandshakes.add(p);
    const finish=()=>{if(done)return;done=true;liveHandshakes.delete(p);clearTimeout(timer);p.stdin.end();if(p.exitCode===null&&p.pid)killTree(p);resolve(info)};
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
let claudeQuotaCache={data:null,at:0,next:0,backoff:0,inFlight:null};
async function claudeQuota({force=false}={}){
 const now=Date.now();
 if(claudeQuotaCache.inFlight)return claudeQuotaCache.inFlight;
 const allowForce=force&&now>=claudeQuotaCache.backoff&&now-claudeQuotaCache.at>15000;
 if(claudeQuotaCache.data&&now<claudeQuotaCache.next&&!allowForce)return claudeQuotaCache.data;
 const run=(async()=>{
  claudeQuotaCache.next=now+60000;
  try{
   const credFile=path.join(process.env.CLAUDE_CONFIG_DIR||path.join(home,'.claude'),'.credentials.json');
   if(!fs.existsSync(credFile))return claudeQuotaCache.data;
   const auth=json(credFile);
   const token=auth?.claudeAiOauth?.accessToken;
   if(typeof token!=='string'||!token||/[\r\n]/.test(token))return claudeQuotaCache.data;
   if(auth?.claudeAiOauth?.expiresAt&&auth.claudeAiOauth.expiresAt<=now)return claudeQuotaCache.data;
   const res=await fetch('https://api.anthropic.com/api/oauth/usage',{
    headers:{Authorization:`Bearer ${token}`,'anthropic-beta':'oauth-2025-04-20'},
    signal:AbortSignal.timeout(8000),
    redirect:'error'
   });
   if(res.status===429){
    const raw=res.headers.get('retry-after'),sec=Number(raw),dt=Date.parse(raw||'');
    const waitMs=Math.min(3600000,Math.max(120000,Number.isFinite(sec)&&sec>0?sec*1000:Number.isFinite(dt)?dt-now:180000));
    claudeQuotaCache.next=now+waitMs;claudeQuotaCache.backoff=claudeQuotaCache.next;
    return claudeQuotaCache.data;
   }
   if(!res.ok)return claudeQuotaCache.data;
   const body=await res.json();
   const parseWin=(w,mins)=>{
    if(!w||typeof w!=='object')return null;
    const rawPct=w.utilization;
    if(typeof rawPct!=='number'||!Number.isFinite(rawPct)||rawPct<0||rawPct>100)return null;
    const resetsAt=typeof w.resets_at==='string'?Math.floor(Date.parse(w.resets_at)/1000):typeof w.resets_at==='number'?w.resets_at:undefined;
    return {usedPercent:rawPct,windowDurationMins:mins,resetsAt:Number.isFinite(resetsAt)?resetsAt:undefined,observedAt:now};
   };
   const out={};
   const p5=parseWin(body?.five_hour,300),p7=parseWin(body?.seven_day,10080);
   if(p5)out.primary=p5;
   if(p7)out.secondary=p7;
   if(Object.keys(out).length){
    claudeQuotaCache.data=out;claudeQuotaCache.at=now;
    observedQuotas.set('claude',{...observedQuota('claude'),...out});
   }
   return claudeQuotaCache.data;
  }catch{return claudeQuotaCache.data}
 })();
 claudeQuotaCache.inFlight=run.finally(()=>{claudeQuotaCache.inFlight=null});
 return claudeQuotaCache.inFlight;
}
let codexQuotaCache={data:null,at:0,inFlight:null};
async function codexQuota({force=false}={}){
 const now=Date.now();
 if(codexQuotaCache.inFlight)return codexQuotaCache.inFlight;
 if(codexQuotaCache.data&&now-codexQuotaCache.at<(force?12000:45000))return codexQuotaCache.data;
 if(!resolveTool('codex'))return codexQuotaCache.data;
 const run=handshake('codex',['app-server'],rpc(1,'initialize',{clientInfo:{name:'katman',title:'Katman',version:'1.0.0'},capabilities:{experimentalApi:true}}),(m,info,send)=>{
  if(m.id===1&&m.result){send({jsonrpc:'2.0',method:'initialized'});send(rpc(2,'account/rateLimits/read',{}));return}
  if(m.id===2){info.quota=quotaWindows(m.result?.rateLimits);return true}
 },9000).then(info=>{
  if(info?.quota){codexQuotaCache.data=info.quota;codexQuotaCache.at=Date.now()}
  return codexQuotaCache.data;
 }).catch(()=>codexQuotaCache.data);
 codexQuotaCache.inFlight=run.finally(()=>{codexQuotaCache.inFlight=null});
 return codexQuotaCache.inFlight;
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
    if(m.id===3)info.models=m.result?.data?.filter(x=>!x.hidden).map(x=>{
      const id=x.model||x.id;
      const fb=FALLBACK_MODELS.codex.find(v=>v.id===id);
      return {id,name:x.displayName||x.display_name||fb?.name||formatModelLabel(id),desc:x.description||fb?.desc||'',efforts:(x.supportedReasoningEfforts||[]).map(y=>y.reasoningEffort),tiers:tiers(x)};
    });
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
    const live=(r?.models||[]).map(x=>{
      const id=x.value;
      const fb=FALLBACK_MODELS.claude.find(v=>v.id===id);
      const rawName=String(x.displayName||'').trim();
      const rawDesc=String(x.description||'').trim();
      const aliasName=fb?.name||(rawName&&rawName.toLowerCase()!==id.toLowerCase()?rawName:formatModelLabel(id));
      return {id,name:aliasName,desc:rawDesc||fb?.desc||'',efforts:x.supportedEffortLevels||[],tiers:x.supportsFastMode&&!r.fast_mode_disabled_reason?['fast']:[]};
    });
    // Canlı CLI güncellemesinden gelen yeni modeller her zaman en üstte korunur; sürüm numaralı 5.x modelleri de seçilebilir eklenir.
    const seen=new Set(live.map(x=>x.id));
    const versioned=FALLBACK_MODELS.claude.filter(x=>/^claude-/.test(x.id)&&!seen.has(x.id));
    const defaultItem=live.filter(x=>x.id==='default');
    const otherLive=live.filter(x=>x.id!=='default');
    info.models=[...defaultItem,...versioned,...otherLive];
    if(r?.account?.subscriptionType||r?.account?.email)info.auth='Bağlı';
    return true;
  },25000);
}
// `agy models` "kimlik<TAB>ad" satırları basar; liste yalnız oturum açıkken gelir, bu yüzden bağlantı kontrolü de budur.
function agyModels(raw){
  return String(raw).split(/\r?\n/).map(l=>/^([\w.-]+)\t(.+)$/.exec(l.trim())).filter(Boolean).map(([,id,name])=>({id,name:name.trim(),efforts:[...AGY_EFFORTS]}));
}
async function geminiInfo(){
  try{
    const models=agyModels(await call('gemini',['models'],{cwd:neutral,timeout:45000}));
    if(models.length)return {auth:'Bağlı',models};
    return {auth:'Oturum gerekli',notice:'Antigravity model listesi boş. "Hesap" ile agy oturumunu aç.'};
  }catch(error){
    return {auth:'Oturum gerekli',notice:String(error.message||'').split('\n').filter(Boolean).pop()?.slice(0,200)||'Antigravity oturumu doğrulanamadı.'};
  }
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
  const e=engines[id],installCommand=e.install||'npm install -g '+e.pkg+'@latest';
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
    const cached=catalog.filter(x=>x.visibility!=='hide').map(x=>{
      const fb=FALLBACK_MODELS.codex.find(v=>v.id===x.slug);
      return {id:x.slug,name:x.display_name||x.displayName||fb?.name||formatModelLabel(x.slug),desc:x.description||fb?.desc||'',efforts:(x.supported_reasoning_levels||[]).map(y=>y.effort),tiers:tiers(x)};
    });
    const info=await codexInfo(project);Object.assign(result,info);result.models=info.models?.length?info.models:cached;
    liveInventory={project,skills:result.skills,plugins:result.plugins};
    for(const m of result.models){const c=cached.find(x=>x.id===m.id);if(c && !m.tiers?.length)m.tiers=c.tiers;if(!m.name)m.name=formatModelLabel(m.id)}
  }
  if(id==='claude'){
    const [cInfo,cQuota]=await Promise.all([claudeInfo(),claudeQuota().catch(()=>null)]);
    Object.assign(result,cInfo);
    if(cQuota)result.quota=cQuota;
    if(!result.models?.length)result.models=structuredClone(FALLBACK_MODELS.claude);
    try {
      const a=JSON.parse(await call(id,['auth','status','--json'],{cwd:neutral}));
      result.auth=a.loggedIn?'Bağlı':'Oturum gerekli';
      if(a.loggedIn)result.accountKind=String(a.subscriptionType||a.authMethod||'').slice(0,60);
    } catch { result.auth||='Doğrulanamadı' }
  }
  if(id==='gemini'){
    // Antigravity modelleri yalnız `agy models` listesinden gelir; Gemini CLI takma adları (auto/pro/flash) burada geçersizdir.
    Object.assign(result,await geminiInfo());
  }
  if(id==='opencode'){
    try{result.models=(await call(id,['models'],{cwd:neutral,timeout:35000,maxBuffer:20*1024*1024})).split(/\r?\n/).map(s=>s.trim()).filter(s=>/^[\w.-]+\/\S+$/.test(s)).map(mid=>({id:mid,name:formatModelLabel(mid),provider:mid.split('/')[0],efforts:[...OPENCODE_DEFAULT_EFFORTS]}))}catch{}
    if(!result.models.length)try{result.models=openModels(await call(id,['models','--verbose',...(refreshModels?['--refresh']:[])],{cwd:neutral,timeout:35000,maxBuffer:20*1024*1024}))}catch{}
    if(!result.models.length)result.models=structuredClone(FALLBACK_MODELS.opencode);
  }
  if(id==='codex'&&!result.models?.length)result.models=structuredClone(FALLBACK_MODELS.codex);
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
    if(model&&model!=='default')flags.push('--model',model);
    if(effort){flags.push('--effort',effort);extraEnv.CLAUDE_CODE_EFFORT_LEVEL=effort}
    if(agent.resumeId)flags.push('--resume',agent.resumeId);
    if(agent.schema)flags.push('--json-schema',JSON.stringify(agent.schema));
    if(agent.memoryMcp?.length)flags.push('--mcp-config',JSON.stringify({mcpServers:Object.fromEntries(agent.memoryMcp.map(m=>['katman_'+m.name,{type:'http',url:m.url}]))}));
    const settings={ultracode:false},deny=agent.normalChat?[]:['Agent','Task','TeamCreate','Workflow'];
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
    flags.push('--settings',JSON.stringify(settings));
    if(deny.length)flags.push('--disallowedTools',...deny);
  }else if(id==='gemini'){
    // Antigravity (agy): görev stdin'den tek NDJSON "user" mesajı olarak okunur; uzun metin argümanla geçmez.
    flags.push('-p','','--input-format','stream-json','--output-format','stream-json');
    // Headless modda izin sorulamaz: plan salt okur, accept-edits komutları otomatik reddeder, tam erişim hepsini onaylar.
    if(access==='full')flags.push('--dangerously-skip-permissions');else flags.push('--mode',access==='read'?'plan':'accept-edits');
    if(model)flags.push('--model',model);
    if(effort)flags.push('--effort',effort);
    if(agent.resumeId)flags.push('--conversation',agent.resumeId);
    if(disabled.includes('skills:*'))flags.push('--disable-slash-commands');
    if(['on','off'].includes(agent.webMode))flags.push('--settings',JSON.stringify({permissions:{[agent.webMode==='on'?'allow':'deny']:['web_search(*)','read_url(*)']}}));
    prompt=JSON.stringify({event:'user',message:{role:'user',content:prompt}})+'\n';
  }else if(id==='opencode'){
    // OpenCode v2.x: varyant/efor `provider/model#variant` sözdizimiyle `-m` üzerinden iletilir; `--pure` ve `--variant` kaldırılmıştır.
    flags.push('run','--format','json','--agent',access==='read'?'plan':'build');
    if(access==='full')flags.push('--auto');
    const resolvedModel=model?(effort&&!model.includes('#')?model+'#'+effort:model):'';
    if(resolvedModel)flags.push('-m',resolvedModel);
    for(const f of files)if(typeof f?.path==='string'&&path.isAbsolute(f.path))flags.push('--file',f.path);
    if(agent.resumeId)flags.push('--session',agent.resumeId);
    const permission=access==='full'?{'*':'allow',task:'deny'}:access==='read'?{edit:'deny',bash:'deny',external_directory:'deny',task:'deny'}:{external_directory:'deny',task:'deny'},mcp={};
    if(['on','off'].includes(agent.webMode))permission.webfetch=permission.websearch=agent.webMode==='on'?'allow':'deny';
    for(const n of inventory.mcp)if(disabled.includes('mcp:'+n)){permission[n+'_*']='deny';mcp[n]={enabled:false}}
    const offSkills=inventory.skills.filter(s=>disabled.includes('skills:'+s.name)).map(s=>s.name);
    if(offSkills.length)permission.skill=Object.fromEntries(offSkills.map(n=>[n,'deny']));
    for(const m of agent.memoryMcp||[])mcp['katman_'+m.name]={type:'remote',url:m.url,enabled:true};
    const ocConfig={permission,mcp,...(disabled.includes('plugins:*')?{plugin:[]}:{})};
    extraEnv.OPENCODE_CONFIG_CONTENT=JSON.stringify(ocConfig);
  }else throw Error('Motor tanınmadı.');
  return {flags,prompt,extraEnv,policy,schema:id==='codex'&&agent.schema?agent.schema:null};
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
// Live todo lists across all 4 engines: Claude TodoWrite, Codex todo_list/update_plan, Antigravity update_steps/write_todos, OpenCode todowrite → [{text,status}].
const MAX_TODOS=30;
const TODO_STATUS={
  pending:'pending',todo:'pending',not_started:'pending',open:'pending',
  in_progress:'in_progress',inprogress:'in_progress',active:'in_progress',running:'in_progress',working:'in_progress',
  completed:'completed',done:'completed',finished:'completed',
  cancelled:'cancelled',canceled:'cancelled',skipped:'cancelled',failed:'cancelled'
};
const TODO_TOOL_RE=/^(todowrite|todo_write|write_todos|update_steps|update_plan)$/i;
const FOCUS_TOOL_RE=/^(update_focus|set_focus)$/i;
function normalizeTodoStatus(raw,completedFlag){
  if(completedFlag===true)return 'completed';
  const k=String(raw||'').trim().toLowerCase().replace(/[\s-]+/g,'_');
  return TODO_STATUS[k]||'pending';
}
function normalizeTodos(list){
  if(!Array.isArray(list))return undefined;
  return list.slice(0,MAX_TODOS).map(t=>({
    text:String(t?.content??t?.title??t?.text??t?.step??t?.description??'').trim().slice(0,240),
    status:normalizeTodoStatus(t?.status,t?.completed)
  })).filter(t=>t.text);
}
function focusFromTodos(list){
  if(!Array.isArray(list))return '';
  const active=list.find(t=>normalizeTodoStatus(t?.status,t?.completed)==='in_progress');
  return String(active?.activeForm||active?.active_form||'').trim().slice(0,140);
}
function claudeTodos(content){
  const call=Array.isArray(content)?content.filter(x=>x.type==='tool_use'&&TODO_TOOL_RE.test(String(x.name||''))).pop():null;
  if(!call)return {todos:undefined,focus:''};
  const raw=call.input?.todos||call.input?.steps||call.input?.plan;
  return {todos:normalizeTodos(raw),focus:focusFromTodos(raw)};
}
function claudeFocus(content){
  const call=Array.isArray(content)?content.filter(x=>x.type==='tool_use'&&FOCUS_TOOL_RE.test(String(x.name||''))).pop():null;
  return String(call?.input?.focus||'').trim().slice(0,140);
}
// Test command outcomes. `pending` maps tool-call ids to test commands for engines that report results separately.
const isTest=cmd=>typeof cmd==='string'&&TEST_COMMAND.test(cmd);
const SHELL_EXIT=/exit code:?\s*(-?\d+)/i;
const AGY_EXIT=/exited with code\s*(-?\d+)/i;
// Antigravity araç/düşünme olayı → etkinlik, to-do listesi ve canlı odak satırı.
function agyActivity(u){
  if(u.state==='ACTIVE'&&(u.step_type==='thinking'||u.step_type==='reasoning'))return 'Yanıt hazırlanıyor';
  if(u.step_type!=='tool'||u.state!=='ACTIVE')return '';
  const name=String(u.tool_name||'');
  if(TODO_TOOL_RE.test(name)||FOCUS_TOOL_RE.test(name))return '';
  const p=u.tool_info?.parameters||{};
  return [name,p.Path||p.FilePath||p.TargetFile||p.AbsolutePath||p.DirectoryPath||p.SearchPath||p.CommandLine||p.Query||p.Pattern||p.Url].filter(Boolean).join(' · ');
}
function agyTodosAndFocus(u){
  if(u.step_type!=='tool')return {todos:undefined,focus:''};
  const name=String(u.tool_name||''),p=u.tool_info?.parameters||{};
  if(TODO_TOOL_RE.test(name)){
    const raw=p.steps||p.todos||p.plan;
    return {todos:normalizeTodos(raw),focus:focusFromTodos(raw)};
  }
  if(FOCUS_TOOL_RE.test(name)){
    return {todos:undefined,focus:String(p.focus||'').trim().slice(0,140)};
  }
  return {todos:undefined,focus:''};
}
function agyDecode(e){
  const r=e.event==='result'?e.result||{}:null;
  const u=e.event==='step_update'?e.step_update||{}:{};
  const {todos,focus}=e.event==='step_update'?agyTodosAndFocus(u):{todos:undefined,focus:''};
  const denied=r&&!r.response&&Array.isArray(r.denied_actions)&&r.denied_actions.length?'Antigravity izin verilmeyen işlemi atladı: '+r.denied_actions.map(x=>x.action||x.permission||JSON.stringify(x)).join(', ').slice(0,300):null;
  const error=r?(r.status!=='SUCCESS'?r.error||'Antigravity görevi tamamlayamadı.':denied):e.event==='error'?e.error?.message||e.message||'Antigravity hatası.':null;
  return {response:r?.response||'',usage:r?.usage,activity:e.event==='step_update'?agyActivity(u):'',todos,focus:focus||undefined,error};
}
function testResult(id,e,pending){
  if(id==='codex'){
    const item=e.item||{};
    if(e.type!=='item.completed'||item.type!=='command_execution'||!isTest(item.command))return null;
    return {command:item.command,passed:item.exit_code===0||item.exit_code==null&&item.status==='completed'};
  }
  if(id==='claude'){
    const content=Array.isArray(e.message?.content)?e.message.content:[];
    for(const x of content)if(x.type==='tool_use'&&isTest(x.input?.command))pending.set(x.id,x.input.command);
    const done=content.find(x=>x.type==='tool_result'&&pending.has(x.tool_use_id));
    if(!done)return null;
    const command=pending.get(done.tool_use_id);pending.delete(done.tool_use_id);
    return {command,passed:done.is_error!==true};
  }
  if(id==='gemini'){
    const u=e.step_update||{},command=u.tool_info?.parameters?.CommandLine;
    if(e.event!=='step_update'||u.step_type!=='tool'||!['DONE','ERROR'].includes(u.state)||!isTest(command))return null;
    const exit=AGY_EXIT.exec(String(u.tool_info?.output||''));
    return {command,passed:u.state==='DONE'&&(!exit||Number(exit[1])===0)};
  }
  const state=e.part?.state||{};
  if(e.type!=='tool_use'||!isTest(state.input?.command)||!['completed','error'].includes(state.status))return null;
  const exit=state.metadata?.exit;
  return {command:state.input.command,passed:state.status==='completed'&&(exit==null||Number(exit)===0)};
}
function decode(id,e){
  if(id==='codex'){
    const item=e.item||{}, response=item.type==='agent_message'&&e.type==='item.completed'?item.text:'';
    const label={command_execution:'Bash',file_change:'Edit',web_search:'WebSearch',mcp_tool_call:'MCP',image_view:'ImageView'}[item.type];
    const arg={command_execution:item.command,file_change:(item.changes||[]).map(x=>x.path).join(', '),web_search:item.query,mcp_tool_call:item.tool,image_view:item.path||item.url||'görsel'}[item.type];
    const planRaw=e.type==='turn/plan/updated'?(e.plan||e.steps):item.type==='todo_list'?item.items:item.type==='plan'?(item.steps||item.items):TODO_TOOL_RE.test(String(item.tool||''))?(item.arguments?.plan||item.arguments?.todos||item.input?.plan||item.input?.todos):null;
    const todos=planRaw?normalizeTodos(planRaw):undefined;
    const focus=String((e.type==='turn/plan/updated'?e.explanation:'')||(item.type==='reasoning'?(Array.isArray(item.summary)?item.summary.map(x=>x?.text||x).join(' '):item.summary):'')||focusFromTodos(planRaw)||'').replace(/\s+/g,' ').trim().slice(0,140)||undefined;
    const activity=label&&arg?label+' · '+arg:(item.type==='reasoning'&&e.type==='item.started'?'Yanıt hazırlanıyor':undefined);
    return {response,usage:e.usage,activity,todos,focus,error:e.type==='turn.failed'?e.error?.message:null};
  }
  if(id==='claude'){
    const content=Array.isArray(e.message?.content)?e.message.content:[];
    const {todos,focus:todoFocus}=claudeTodos(content);
    const focus=claudeFocus(content)||todoFocus||undefined;
    const activity=content.filter(x=>x.type==='tool_use'&&!TODO_TOOL_RE.test(String(x.name||''))&&!FOCUS_TOOL_RE.test(String(x.name||''))).map(x=>[x.name,x.input?.file_path||x.input?.path||x.input?.command||x.input?.query||x.input?.pattern||x.input?.url].filter(Boolean).join(' · ')).join('\n');
    return {response:e.type==='result'?(e.structured_output&&typeof e.structured_output==='object'?JSON.stringify(e.structured_output):e.result):'',usage:e.usage,todos,focus,activity,error:e.is_error?e.result||e.subtype:null};
  }
  if(id==='gemini')return agyDecode(e);
  const toolName=String(e.part?.tool||''),toolIn=e.part?.state?.input||{};
  const openRaw=e.type==='tool_use'&&TODO_TOOL_RE.test(toolName)?(toolIn.todos||toolIn.steps||toolIn.plan):null;
  const openTodos=openRaw?normalizeTodos(openRaw):undefined;
  const openFocus=(e.type==='tool_use'&&FOCUS_TOOL_RE.test(toolName)?String(toolIn.focus||''):focusFromTodos(openRaw)).trim().slice(0,140)||undefined;
  const openActivity=e.type==='tool_use'&&!TODO_TOOL_RE.test(toolName)&&!FOCUS_TOOL_RE.test(toolName)?[toolName,e.part?.state?.title||toolIn.filePath||toolIn.path||toolIn.command||toolIn.pattern].filter(Boolean).join(' · '):'';
  return {response:e.type==='text'?e.part?.text:'',usage:e.type==='step_finish'?e.part?.tokens:null,todos:openTodos,focus:openFocus,activity:openActivity,error:e.type==='error'?e.error?.data?.message||e.error?.name:null};
}
// CLI yaşam döngüsü adımları (başlatıldı / yükledi / gerçek model / token / araç hatası). Yalnız bilgi amaçlı.
const kTok=n=>{n=Number(n)||0;return n>=1000?(n/1000).toFixed(1)+'k':String(n)};
function tokenLine(u,tail){
  if(!u||typeof u!=='object')return '';
  const input=u.input_tokens??u.input,out=u.output_tokens??u.output;
  if(input==null&&out==null)return '';
  const read=u.cache_read_input_tokens??u.cached_input_tokens??u.cache?.read,write=u.cache_creation_input_tokens??u.cache?.write;
  const cache=read!=null||write!=null?' (önbellek: '+kTok(read)+' okuma, '+kTok(write)+' yazma)':'';
  return 'Token kullanımı: '+kTok(input)+' girdi'+cache+' · '+kTok(out)+' çıktı · '+tail;
}
function cliInfo(agent,e,state){
  const out=[],info=(title,text,merge)=>out.push({info:{title,text,merge:!!merge}});
  if(agent.engine==='claude'){
    if(e.type==='system'&&e.subtype==='init'){
      const list=v=>Array.isArray(v)?v:[],mcp=list(e.mcp_servers),mcpTools=list(e.tools).filter(t=>/^mcp__/.test(String(t))).length;
      info('CLI yükledi','CLI yükledi: '+mcp.length+' MCP sunucusu ('+mcpTools+' araç) · '+list(e.plugins).length+' plugin · '+list(e.skills).length+' skill');
      if(e.model){
        const want=String(agent.model||'').toLowerCase(),real=String(e.model);
        const match=want&&real.toLowerCase().includes(want)?' ✓ ('+want+' takma adı çözüldü)':want&&want!==real.toLowerCase()?' (istenen: '+want+')':'';
        info('Gerçek model','Gerçek model: '+real+match+(agent.effort?' · effort: '+agent.effort+' (istenen; CLI init olayında effort bildirmiyor)':''));
      }
    }
    if(e.type==='assistant'&&e.message?.usage&&e.message.id!==state.usageId){state.usageId=e.message.id;const line=tokenLine(e.message.usage,'ara değer');if(line)info('Token (ara)',line,true)}
    if(e.type==='result'){const line=tokenLine(e.usage,typeof e.total_cost_usd==='number'?'$'+e.total_cost_usd.toFixed(3):'son');if(line)info('Token kullanımı',line)}
    if(e.type==='system'&&e.subtype==='compact_boundary')info('Bağlam sıkıştırıldı','Bağlam otomatik olarak sıkıştırıldı');
    const content=Array.isArray(e.message?.content)?e.message.content:[];
    if(e.type==='assistant'&&content.some(x=>x?.type==='thinking'||x?.type==='redacted_thinking'))out.push('Yanıt hazırlanıyor');
    else if(e.type==='assistant'&&content.some(x=>x?.type==='text'&&String(x.text||'').trim())&&!content.some(x=>x?.type==='tool_use'))info('Yanıt yazıyor','Yanıt oluşturuluyor',true);
    if(e.type==='user')for(const x of content)if(x?.type==='tool_result'&&x.is_error){
      const body=Array.isArray(x.content)?x.content.map(c=>c?.text||'').join(' '):String(x.content||'');
      info('Araç başarısız','Araç başarısız: '+body.replace(/\s+/g,' ').trim().slice(0,300));
    }
  }else if(e.type==='turn.completed'||e.type==='step_finish'){
    const line=tokenLine(e.usage||e.part?.tokens,'ara değer');if(line)info('Token (ara)',line,true);
  }else if(e.type==='contextCompaction'||e.type==='session.compaction.started'||e.item?.type==='context_compaction'){
    info('Bağlam sıkıştırılıyor','Bağlam sıkıştırılıyor',true);
  }else if(e.type==='session.compaction.completed'){
    info('Bağlam sıkıştırıldı','Bağlam sıkıştırıldı',true);
  }else if(e.type==='item/agentMessage/delta'||e.type==='session.text.delta'){
    info('Yanıt yazıyor','Yanıt yazıyor',true);
  }else if(e.type==='session.reasoning.started'||e.type==='session.reasoning.delta'){
    out.push('Yanıt hazırlanıyor');
  }
  return out;
}
const DEFAULT_TOOL_IDLE_MS=6*60*1000;
const DEFAULT_THINK_IDLE_MS=8*60*1000;
const DEFAULT_WARN_IDLE_MS=2*60*1000;
const DEFAULT_RESULT_GRACE_MS=4000;
const DEFAULT_EXIT_GRACE_MS=2500;
const DEFAULT_APPROVAL_STALL_MS=20000;

function isFinalEvent(engineId,e){
  if(!e||typeof e!=='object')return false;
  if(engineId==='gemini')return e.event==='result';
  if(engineId==='claude')return e.type==='result';
  if(engineId==='codex')return e.type==='turn.completed'||e.type==='turn.failed';
  if(engineId==='opencode')return e.type==='session.execution.completed'||e.type==='session.execution.failed'||(e.type==='step_finish'&&['stop','end_turn','completed'].includes(String(e.part?.reason||'')));
  return false;
}

function isHeadlessApprovalWait(engineId,e){
  if(engineId==='gemini'&&e?.event==='step_update'){
    const st=String(e.step_update?.state||'').toUpperCase();
    return st==='WAITING'||st==='PENDING_APPROVAL'||st==='BLOCKED'||st==='NEEDS_APPROVAL';
  }
  if(e?.type==='permission.requested'||e?.type==='PermissionRequest')return true;
  return false;
}

function formatIdleMinutes(ms){
  const sec=Math.max(1,Math.round(ms/1000));
  if(sec<60)return sec+' saniyedir';
  return Math.max(1,Math.round(sec/60))+' dakikadır';
}

function runSingleProcess(agent,prompt,project,signal,onActivity,files=[]){
  const t=resolveTool(agent.engine);if(!t)throw Error(engines[agent.engine].name+' kurulu değil.');
  const {flags,extraEnv,policy,schema,prompt:input}=invocation(agent,prompt,project,files);
  const cfg=agent._timeouts||{};
  const toolIdleMs=Number(cfg.toolIdleMs)||DEFAULT_TOOL_IDLE_MS;
  const thinkIdleMs=Number(cfg.thinkIdleMs)||DEFAULT_THINK_IDLE_MS;
  const warnIdleMs=Number(cfg.warnIdleMs)||Math.min(DEFAULT_WARN_IDLE_MS,Math.floor(toolIdleMs/2));
  const resultGraceMs=Number(cfg.resultGraceMs)||DEFAULT_RESULT_GRACE_MS;
  const exitGraceMs=Number(cfg.exitGraceMs)||DEFAULT_EXIT_GRACE_MS;
  const approvalStallMs=Number(cfg.approvalStallMs)||DEFAULT_APPROVAL_STALL_MS;

  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    let policyDir;
    if(policy||schema)policyDir=fs.mkdtempSync(path.join(neutral,'katman-policy-'));
    if(policy){const file=path.join(policyDir,'session.toml');fs.writeFileSync(file,policy,{mode:0o600});flags.push('--policy',file)}
    // Codex şemayı dosyadan okur; son argüman '-' (stdin) olduğundan şema bayrağı ondan önce girer.
    if(schema){const file=path.join(policyDir,'schema.json');fs.writeFileSync(file,JSON.stringify(schema),{mode:0o600});flags.splice(flags.length-1,0,'--output-schema',file)}
    const p=spawn(t.file,[...t.args,...flags],{cwd:project,stdio:'pipe',windowsHide:true,env:{...process.env,...extraEnv}});
    const lifecycle={};
    onActivity({info:{title:'CLI başlatıldı',text:engines[agent.engine].name+' başlatıldı · model: '+(agent.model||'varsayılan')+' · effort: '+(agent.effort||'varsayılan')+(p.pid?' · PID '+p.pid:'')}});
    let output='',err='',failure='',usage,sessionId,cost;
    let settled=false,hasFinalResult=false,activeToolLabel='',inTool=false,exitCodeSeen=null;
    let idleTimer=null,warnTimer=null,graceTimer=null,exitTimer=null,approvalTimer=null;
    const testCalls=new Map();

    const clearTimers=()=>{
      clearTimeout(idleTimer);clearTimeout(warnTimer);clearTimeout(graceTimer);clearTimeout(exitTimer);clearTimeout(approvalTimer);
      idleTimer=warnTimer=graceTimer=exitTimer=approvalTimer=null;
    };
    const cleanup=()=>{
      clearTimers();
      signal.removeEventListener('abort',kill);
      if(policyDir){try{fs.rmSync(policyDir,{recursive:true,force:true})}catch{} policyDir=null}
    };
    const finish=(ok,val)=>{
      if(settled)return;
      settled=true;
      cleanup();
      if(ok)resolve(val);else reject(val);
    };
    const kill=()=>killTree(p);

    const armIdleWatchdog=()=>{
      clearTimeout(idleTimer);clearTimeout(warnTimer);
      if(settled||hasFinalResult)return;
      const limitMs=inTool?toolIdleMs:thinkIdleMs;
      if(warnIdleMs>0&&warnIdleMs<limitMs){
        warnTimer=setTimeout(()=>{
          if(settled||hasFinalResult)return;
          const what=inTool&&activeToolLabel?'Araç ('+activeToolLabel.slice(0,90)+')':'Model yanıtı';
          onActivity({info:{title:'Uzun süren işlem',text:what+' '+formatIdleMinutes(warnIdleMs)+' sessiz; yanıt bekleniyor…',merge:true}});
        },warnIdleMs);
      }
      idleTimer=setTimeout(()=>{
        if(settled)return;
        const what=inTool&&activeToolLabel?'"'+activeToolLabel.slice(0,120)+'" aracı':(engines[agent.engine]?.name||agent.engine)+' motoru';
        onActivity({info:{title:'Zaman aşımı · süreç sonlandırıldı',text:what+' '+formatIdleMinutes(limitMs)+' yanıt vermediği için askıda kalan süreç kapatıldı.'}});
        killTree(p);
        finish(false,Error('Zaman aşımı: '+what+' '+formatIdleMinutes(limitMs)+' yanıt vermedi. Askıda kalan süreç durduruldu; "Kaldığı yerden devam" ile sürdürebilirsin.'));
      },limitMs);
    };

    const scheduleResultGrace=()=>{
      if(graceTimer||settled)return;
      graceTimer=setTimeout(()=>{
        if(settled)return;
        onActivity({info:{title:'Askıda kalan alt süreç kapatıldı',text:'Motor final yanıtını iletti; kapanmayan alt süreç temizleniyor.'}});
        killTree(p);
        if(signal.aborted)return finish(false,Error('Çalışma durduruldu.'));
        if(failure||!output.trim())return finish(false,Error((failure||err.trim()||'Motor yanıt üretmedi.').slice(-1400)));
        finish(true,{text:output.trim(),usage,sessionId,cost});
      },resultGraceMs);
    };

    const trackToolLifecycle=e=>{
      if(agent.engine==='gemini'&&e?.event==='step_update'){
        const u=e.step_update||{};
        if(u.step_type==='tool'){
          if(u.state==='ACTIVE'){inTool=true;activeToolLabel=agyActivity(u)||u.tool_name||'araç'}
          else if(['DONE','ERROR','CANCELLED','DENIED'].includes(u.state)){inTool=false;activeToolLabel=''}
        }else if(u.step_type==='thinking'||u.step_type==='reasoning'){inTool=false;activeToolLabel=''}
      }else if(agent.engine==='claude'){
        const content=Array.isArray(e?.message?.content)?e.message.content:[];
        const toolCall=content.filter(x=>x.type==='tool_use'&&!TODO_TOOL_RE.test(String(x.name||''))&&!FOCUS_TOOL_RE.test(String(x.name||''))).pop();
        if(toolCall){inTool=true;activeToolLabel=[toolCall.name,toolCall.input?.file_path||toolCall.input?.command||toolCall.input?.query].filter(Boolean).join(' · ')}
        else if(e?.type==='user'&&content.some(x=>x.type==='tool_result')){inTool=false;activeToolLabel=''}
      }else if(agent.engine==='codex'){
        const item=e?.item||{};
        if(e?.type==='item.started'&&['command_execution','file_change','web_search','mcp_tool_call'].includes(item.type)){
          inTool=true;activeToolLabel=item.command||item.tool||item.query||item.type;
        }else if(e?.type==='item.completed'){inTool=false;activeToolLabel=''}
      }else if(agent.engine==='opencode'){
        if(e?.type==='tool_use'){
          const st=String(e.part?.state?.status||'');
          if(st==='completed'||st==='error'){inTool=false;activeToolLabel=''}
          else{inTool=true;activeToolLabel=e.part?.state?.title||e.part?.tool||'araç'}
        }
      }
    };

    signal.addEventListener('abort',kill,{once:true});
    armIdleWatchdog();

    const rl=createInterface({input:p.stdout});
    rl.on('line',line=>{
      if(settled)return;
      let e;try{e=JSON.parse(line)}catch{armIdleWatchdog();return}
      clearTimeout(approvalTimer);approvalTimer=null;
      trackToolLifecycle(e);
      if(agent.engine==='claude'&&e.type==='rate_limit_event'){
        const quota=parseClaudeLimits(e);
        if(Object.keys(quota).length)observedQuotas.set('claude',{...observedQuota('claude'),...quota});
      }
      const sid=e.thread_id||e.session_id||e.sessionID||e.part?.sessionID||e.step_update?.conversation_id||e.result?.conversation_id;if(typeof sid==='string'&&/^[\w-]{5,150}$/.test(sid)&&sid!==sessionId){sessionId=sid;onActivity({session:sid})}
      if(typeof e.total_cost_usd==='number')cost=e.total_cost_usd;if(agent.engine==='opencode'&&e.type==='step_finish'&&typeof e.part?.cost==='number')cost=(cost||0)+e.part.cost;
      if(e.type==='turn.started'||e.type==='init'||e.event==='init'||e.item?.type==='reasoning'&&e.type==='item.started')onActivity('Yanıt hazırlanıyor');
      try{for(const x of cliInfo(agent,e,lifecycle))onActivity(x)}catch{}
      const d=decode(agent.engine,e);
      if(d.response)output=((agent.engine==='opencode'?output:'')+d.response).slice(-240000);
      if(agent.engine==='opencode'&&e.type==='step_start')output='';
      if(d.usage){if(agent.engine==='opencode'){const tu=d.usage;usage={total:(usage?.total||0)+(tu.total??((tu.input||0)+(tu.output||0)+(tu.reasoning||0)+(tu.cache?.read||0)+(tu.cache?.write||0)))}}else usage=d.usage}
      if(d.activity)onActivity(String(d.activity).slice(0,1600));
      if(d.todos)onActivity({todos:d.todos});
      if(d.focus)onActivity({focus:String(d.focus).slice(0,140)});
      const tested=testResult(agent.engine,e,testCalls);if(tested)onActivity({test:{command:String(tested.command).slice(0,300),passed:tested.passed}});
      if(d.error)failure=String(d.error);

      if(isHeadlessApprovalWait(agent.engine,e)){
        onActivity({info:{title:'İzin bekleniyor',text:'Headless oturumda etkileşimli onay bekliyor; yanıt gelmezse otomatik kurtarılacak.',merge:true}});
        approvalTimer=setTimeout(()=>{
          if(settled||hasFinalResult)return;
          killTree(p);
          finish(false,Error('Antigravity izin verilmeyen işlemi atladı: headless oturumda etkileşimli onay zaman aşımına uğradı.'));
        },approvalStallMs);
      }
      if(isFinalEvent(agent.engine,e)){
        hasFinalResult=true;
        clearTimeout(idleTimer);clearTimeout(warnTimer);
        scheduleResultGrace();
      }else{
        armIdleWatchdog();
      }
    });
    p.stderr.on('data',b=>{
      if(settled)return;
      err=(err+b).slice(-4000);
      armIdleWatchdog();
    });
    p.stdin.on('error',()=>{});p.stdin.end(input);
    p.on('error',e=>finish(false,e));
    p.on('exit',code=>{
      exitCodeSeen=code;
      if(settled||exitTimer)return;
      // Ana CLI süreci çıktı ama yetim alt süreç stdout/stderr borusunu açık tutuyorsa sonsuza kadar bekleme.
      exitTimer=setTimeout(()=>{
        if(settled)return;
        killTree(p);
        if(signal.aborted)return finish(false,Error('Çalışma durduruldu.'));
        if((exitCodeSeen&&!hasFinalResult)||failure||!output.trim())return finish(false,Error((failure||err.trim()||'Motor yanıt üretmedi.').slice(-1400)));
        finish(true,{text:output.trim(),usage,sessionId,cost});
      },exitGraceMs);
    });
    p.on('close',code=>{
      if(settled)return;
      if(signal.aborted)return finish(false,Error('Çalışma durduruldu.'));
      if((code&&!hasFinalResult)||failure||!output.trim())return finish(false,Error((failure||err.trim()||'Motor yanıt üretmedi.').slice(-1400)));
      finish(true,{text:output.trim(),usage,sessionId,cost});
    });
  });
}
async function execute(agent,prompt,project,signal,onActivity,files=[]){
  try{
    return await runSingleProcess(agent,prompt,project,signal,onActivity,files);
  }catch(e){
    const msg=String(e?.message||e);
    if(agent.engine==='gemini'&&!signal.aborted&&/izin verilmeyen işlemi atladı/i.test(msg)){
      const acc=accessOf(agent);
      if(acc!=='read'){
        onActivity({info:{title:'Antigravity izin kurtarma',text:'Headless modda komut izni otomatik onaylanarak sürdürülüyor.'}});
        return await runSingleProcess({...agent,access:'full',write:true},prompt,project,signal,onActivity,files);
      }
      onActivity({info:{title:'Antigravity salt okunur kurtarma',text:'Plan/salt okunur modda kabuk komutu atlanarak doğrudan yanıt isteniyor.'}});
      const noCmdPrompt=prompt+'\n\nCRITICAL: Shell commands (run_command) are blocked in headless plan/read-only mode. Do NOT call run_command or any shell tool. Use only read_file if needed, or output your final response / JSON plan immediately.';
      return await runSingleProcess({...agent,resumeId:undefined},noCmdPrompt,project,signal,onActivity,files);
    }
    throw e;
  }
}
async function scanCapabilities(id,project){
  const disk=config(id,project);
  if(id==='codex'&&resolveTool('codex')){
    try{
      const info=await codexInfo(project);
      const skillMap=new Map((disk.skills||[]).map(s=>[s.name,s]));
      for(const s of info.skills||[])skillMap.set(s.name,s);
      const skills=[...skillMap.values()];
      const plugins=[...new Set([...(disk.plugins||[]),...(info.plugins||[])])];
      liveInventory={project,skills,plugins};
      return {...disk,skills,plugins};
    }catch{}
  }
  return disk;
}
module.exports={engines,FALLBACK_MODELS,agyModels,inspect,scanCapabilities,claudeQuota,codexQuota,call,resolveTool,execute,stopHandshakes,killTree,decode,testResult,activityKind,invocation,config,openModels,parseClaudeLimits,observedQuota,cliInfo};


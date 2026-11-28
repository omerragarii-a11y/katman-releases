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
const toolCache = new Map();
const configCache = new Map();
const TOOL_CACHE_TTL_MS = 30 * 1000;
const CONFIG_CACHE_TTL_MS = 15 * 1000;
function clearConfigCache(){ toolCache.clear(); configCache.clear(); }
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
  const cacheKey = id + '\0' + (process.env.PATH || '') + '\0' + (process.env.LOCALAPPDATA || '');
  const cached = toolCache.get(cacheKey);
  if (cached && Date.now() - cached.at < TOOL_CACHE_TTL_MS) return cached.val;
  const save = val => { toolCache.set(cacheKey, { at: Date.now(), val }); return val };
  const name = engines[id]?.bin || id;
  const dirs = (process.env.PATH || '').split(path.delimiter).map(d=>d.replace(/^"|"$/g,'')).filter(d=>path.isAbsolute(d));
  // Antigravity kurulumu PATH'e yazılmadan önce açılan uygulamalar için varsayılan konum.
  if(name==='agy'&&process.env.LOCALAPPDATA)dirs.push(path.join(process.env.LOCALAPPDATA,'agy','bin'));
  for(const dir of dirs){
    const exe = path.join(dir,name+(process.platform==='win32'?'.exe':''));
    if(fs.existsSync(exe)){
      if(process.platform==='win32'&&/[\\/]scoop[\\/]shims$/i.test(dir)){
        const target=/^path\s*=\s*"([^"]+\.exe)"\s*$/im.exec(readSmall(path.join(dir,name+'.shim')))?.[1];
        if(target&&path.isAbsolute(target)&&fs.existsSync(target))return save({file:target,args:[],manager:'scoop'});
      }
      return save({file:exe,args:[]});
    }
    const pkg=engines[id]?.pkg;
    if(pkg && fs.existsSync(path.join(dir,id+'.cmd'))){
      const base=path.join(dir,'node_modules',pkg);
      const bin=json(path.join(base,'package.json')).bin;
      const entry=typeof bin==='string'?bin:bin?.[id];
      const node=resolveTool('node');
      if(node && entry && fs.existsSync(path.join(base,entry))) return save({file:node.file,args:[path.join(base,entry)]});
    }
  }
  return save(null);
}
async function call(id,args,options={}){
  const tool=resolveTool(id);
  if(!tool)throw Error(id+' bulunamadı.');
  const {stdout}=await runFile(tool.file,[...tool.args,...args],{windowsHide:true,timeout:20000,maxBuffer:4*1024*1024,...options});
  return Buffer.isBuffer(stdout)?stdout:stdout.trim();
}
function claudeMcpServers(project){
  const user=json(path.join(home,'.claude.json'));
  const raw={...(user.mcpServers||{}),...(user.projects?.[project]?.mcpServers||{}),...(json(path.join(project,'.mcp.json')).mcpServers||{})};
  const out={};
  for(const [k,v] of Object.entries(raw)){
    if(validName(k)&&v&&typeof v==='object'&&v.enabled!==false)out[k]=v;
  }
  return out;
}
function config(id,project,{force=false}={}) {
  const cKey=[id,project,process.env.CODEX_HOME||'',process.env.CLAUDE_CONFIG_DIR||'',process.env.OPENCODE_CONFIG_DIR||''].join('\0');
  if(!force){
    const hit=configCache.get(cKey);
    if(hit&&Date.now()-hit.at<CONFIG_CACHE_TTL_MS)return hit.val;
  }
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
  let skillsHeaderBytes=0;
  for(const item of skillDirs){
    const [dir,prefix='']=Array.isArray(item)?item:[item];for(const s of names(dir,true)){
      const f=path.join(dir,s,'SKILL.md'),n=prefix+s;
      if(validName(n)&&!disabledSkills.has(n)&&!disabledSkills.has(f)&&fs.existsSync(f)){
        skills.set(n,f);
        try{
          const head=fs.readFileSync(f,'utf8').slice(0,1200);
          const fm=head.match(/^---[\s\S]*?---/);
          skillsHeaderBytes+=fm?fm[0].length:Math.min(head.length,240);
        }catch{}
      }
    }
  }
  const memCandidates=[
    ['CLAUDE.md',path.join(project,'CLAUDE.md')],
    ['AGENTS.md',path.join(project,'AGENTS.md')],
    ['GEMINI.md',path.join(project,'GEMINI.md')],
    ['Proje Hafızası',path.join(project,'Katman Office','hafiza','MEMORY.md')],
    ['~/.claude/CLAUDE.md',path.join(home,'.claude','CLAUDE.md')],
    ['~/.gemini/GEMINI.md',path.join(home,'.gemini','GEMINI.md')],
    ['~/.codex/AGENTS.md',path.join(home,'.codex','AGENTS.md')]
  ];
  const memoryFiles=[];
  const seenMem=new Set();
  for(const [label,fp] of memCandidates){
    const norm=path.resolve(fp);
    if(seenMem.has(norm))continue;
    try{
      if(fs.existsSync(norm)&&fs.statSync(norm).isFile()){
        const bytes=fs.statSync(norm).size;
        seenMem.add(norm);
        memoryFiles.push({name:label,bytes,tokens:Math.ceil(bytes/3.8),scope:label.startsWith('~/')?'user':'project'});
      }
    }catch{}
  }
  const result = {
    skills:[...skills].map(([name,file])=>({name,file})),
    plugins:Object.keys(plugins).filter(k=>validName(k)&&plugins[k]!==false&&plugins[k]?.enabled!==false),
    mcp:Object.keys(mcp).filter(k=>validName(k)&&mcp[k]?.enabled!==false),
    additionalModels:[...new Set(additionalModels.filter(validName))],
    footprint:{memoryFiles,skillsHeaderTokens:Math.ceil(skillsHeaderBytes/3.8)}
  };
  configCache.set(cKey,{at:Date.now(),val:result});
  return result;
}
const liveHandshakes=new Set();
// Called on app quit so inventory probes never outlive the window.
function stopHandshakes(){for(const p of liveHandshakes)if(p.exitCode===null)killTree(p);liveHandshakes.clear()}
// Yanlış süreç öldürme koruması (killGuard): Katman'ın kendisi, üst Electron süreci ve sistem PID'leri asla öldürülmez.
function isSafeToKillPid(pid, { selfPid = process.pid, parentPid = process.ppid } = {}) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 4) return false;
  if (n === selfPid || (parentPid && n === parentPid)) return false;
  return true;
}
// Kills a CLI process together with its children (Windows .cmd shims spawn the real node process as a child).
function killTree(p){
  if(!p)return;
  if(p.pid&&!isSafeToKillPid(p.pid))return;
  if(process.platform==='win32'&&p.pid)spawn('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'}).on('error',()=>{try{p.kill()}catch{}});
  else try{p.kill()}catch{}
}
const STRIP_CHILD_ENV_KEYS=[
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_NO_ATTACH_CONSOLE',
  'NODE_CHANNEL_FD',
  'NODE_CHANNEL_SERIALIZATION_MODE',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_CODE_SESSION_ID'
];
// Alt CLI süreçlerinin Electron/üst oturumdan sızan değişkenlerle (ör. CLAUDECODE, ELECTRON_RUN_AS_NODE)
// çakışıp çıkış kodu 255 vermesini ve etkileşimli pager/kodlama takılmalarını önler.
function buildChildCliEnv(extraEnv={}){
  const env={...process.env};
  for(const k of STRIP_CHILD_ENV_KEYS)delete env[k];
  if(!env.GIT_TERMINAL_PROMPT)env.GIT_TERMINAL_PROMPT='0';
  if(!env.GIT_PAGER)env.GIT_PAGER='cat';
  if(!env.PAGER)env.PAGER='cat';
  if(!env.PYTHONIOENCODING)env.PYTHONIOENCODING='utf-8';
  if(!env.PYTHONUTF8)env.PYTHONUTF8='1';
  return {...env,...extraEnv};
}
// Metadata-only handshakes never submit a user message or start a model turn.
function handshake(id,args,first,receive,timeout=18000){
  const t=resolveTool(id),info={};
  return new Promise(resolve=>{
    const p=spawn(t.file,[...t.args,...args],{stdio:['pipe','pipe','ignore'],cwd:neutral,windowsHide:true,env:buildChildCliEnv()});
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
// Ekip turu (office.cjs) ve normal sohbet (normal-chat.cjs) bağlam taşmasını aynı kuralla kurtarır:
// yalnız devam eden yerel oturumda, iptal edilmemiş turda ve tur başına bir kez.
const CONTEXT_OVERFLOW=/context[ _-]?(length|window)|too long|prompt is too long|maximum context|token limit/i;
// Yerel oturum kaybolduysa (Codex "thread not found"/"no rollout found", Claude "No conversation found") aynı kurtarma yolu: oturumu sıfırla, tam istemle bir kez yeniden dene.
const STALE_SESSION=/thread not found|no rollout found|no conversation found|oturumu bulunamad/i;
function canRecoverContext(error,{resumeId,recovered=false,signal}={}){
 if(recovered||!resumeId||signal?.aborted)return false;
 if(error?.staleSession)return true;
 const msg=String(error?.message||error||'');
 return CONTEXT_OVERFLOW.test(msg)||STALE_SESSION.test(msg);
}
function observedQuota(id){
 const data=observedQuotas.get(id)||{},now=Date.now()/1000;
 return Object.fromEntries(Object.entries(data).filter(([,w])=>!w.resetsAt||w.resetsAt>now));
}
function recordObservedQuota(id,quota){
 if(!id||!quota||typeof quota!=='object'||!Object.keys(quota).length)return;
 observedQuotas.set(id,{...observedQuota(id),...quota});
}
let claudeQuotaCache={data:null,at:0,next:0,backoff:0,inFlight:null};
async function claudeQuota({force=false,minAgeMs=15000}={}){
 const now=Date.now();
 if(claudeQuotaCache.inFlight)return claudeQuotaCache.inFlight;
 const allowForce=force&&now>=claudeQuotaCache.backoff&&now-claudeQuotaCache.at>minAgeMs;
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
async function codexQuota({force=false,minAgeMs=12000}={}){
 const now=Date.now();
 if(codexQuotaCache.inFlight)return codexQuotaCache.inFlight;
 if(codexQuotaCache.data&&now-codexQuotaCache.at<(force?minAgeMs:45000))return codexQuotaCache.data;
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
function agyGroupLabel(name){
 const n=String(name||'').trim();
 if(/claude|gpt/i.test(n))return {id:'claude-gpt',name:'Claude & GPT',shortName:'Claude/GPT'};
 if(/argon/i.test(n))return {id:'argon',name:'Gemini 4 Argon',shortName:'Argon'};
 if(/gemini/i.test(n))return {id:'gemini',name:'Gemini Modelleri',shortName:'Gemini'};
 const slug=n.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'grup';
 return {id:slug,name:n||'Model grubu',shortName:n.slice(0,14)||'Grup'};
}
function parseAgyUsage(raw,now=Date.now()){
 const text=String(raw||'').trim();
 if(!text)return null;
 const s=text.indexOf('{'),e=text.lastIndexOf('}');
 if(s<0||e<=s)return null;
 let doc;try{doc=JSON.parse(text.slice(s,e+1))}catch{return null}
 const rawGroups=doc?.command?.data?.groups;
 const groups=[];
 if(Array.isArray(rawGroups)){
  for(const g of rawGroups){
   const meta=agyGroupLabel(g?.name);
   const entry={id:meta.id,name:meta.name,shortName:meta.shortName,rawName:String(g?.name||''),description:String(g?.description||'')};
   for(const b of Array.isArray(g?.buckets)?g.buckets:[]){
    const rem=b?.remaining_fraction;
    if(typeof rem!=='number'||!Number.isFinite(rem))continue;
    const clamped=Math.min(1,Math.max(0,rem));
    const usedPercent=Math.round((1-clamped)*1000)/10;
    const remainingPercent=Math.round(clamped*1000)/10;
    const wStr=String(b?.window||b?.id||b?.name||'').toLowerCase();
    const is5h=/5h|five.?hour|5.?hour/.test(wStr);
    const isWeekly=/week|7d|seven.?day/.test(wStr);
    if(!is5h&&!isWeekly)continue;
    const rt=typeof b?.reset_time==='string'?Math.floor(Date.parse(b.reset_time)/1000):typeof b?.reset_time==='number'?b.reset_time:undefined;
    const win={usedPercent,remainingPercent,windowDurationMins:is5h?300:10080,resetsAt:Number.isFinite(rt)?rt:undefined,observedAt:now};
    if(is5h)entry.primary=win;
    else entry.secondary=win;
   }
   if(entry.primary||entry.secondary)groups.push(entry);
  }
 }
 if(!groups.length)return null;
 const main=groups.find(g=>g.id==='gemini')||groups.find(g=>g.primary&&g.secondary)||groups[0];
 const out={groups};
 if(main.primary)out.primary=main.primary;
 if(main.secondary)out.secondary=main.secondary;
 return out;
}
let geminiQuotaCache={data:null,at:0,inFlight:null};
async function geminiQuota({force=false,minAgeMs=12000}={}){
 const now=Date.now();
 if(geminiQuotaCache.inFlight)return geminiQuotaCache.inFlight;
 if(geminiQuotaCache.data&&now-geminiQuotaCache.at<(force?minAgeMs:60000))return geminiQuotaCache.data;
 if(!resolveTool('gemini'))return geminiQuotaCache.data;
 const run=call('gemini',['-p','/usage','--output-format','json','--print-timeout','15s'],{cwd:neutral,timeout:20000}).then(raw=>{
  const parsed=parseAgyUsage(raw);
  if(parsed){
   geminiQuotaCache.data=parsed;geminiQuotaCache.at=Date.now();
   const flat={};
   if(parsed.primary)flat.primary=parsed.primary;
   if(parsed.secondary)flat.secondary=parsed.secondary;
   if(Object.keys(flat).length)observedQuotas.set('gemini',{...observedQuota('gemini'),...flat});
  }
  return geminiQuotaCache.data;
 }).catch(()=>geminiQuotaCache.data);
 geminiQuotaCache.inFlight=run.finally(()=>{geminiQuotaCache.inFlight=null});
 return geminiQuotaCache.inFlight;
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
    // Antigravity modelleri yalnız `agy models` listesinden gelir; kota `agy -p /usage --output-format json` ile alınır.
    const [gInfo,gQuota]=await Promise.all([geminiInfo(),geminiQuota().catch(()=>null)]);
    Object.assign(result,gInfo);
    if(gQuota)result.quota=gQuota;
  }
  if(id==='opencode'){
    try{result.models=(await call(id,['models'],{cwd:neutral,timeout:35000,maxBuffer:20*1024*1024})).split(/\r?\n/).map(s=>s.trim()).filter(s=>/^[\w.-]+\/\S+$/.test(s)).map(mid=>({id:mid,name:formatModelLabel(mid),provider:mid.split('/')[0],efforts:[...OPENCODE_DEFAULT_EFFORTS]}))}catch{}
    if(!result.models.length)try{result.models=openModels(await call(id,['models','--verbose',...(refreshModels?['--refresh']:[])],{cwd:neutral,timeout:35000,maxBuffer:20*1024*1024}))}catch{}
    if(!result.models.length)result.models=structuredClone(FALLBACK_MODELS.opencode);
  }
  if(id==='codex'&&!result.models?.length)result.models=structuredClone(FALLBACK_MODELS.codex);
  return result;
}
// Araç listesindeki özel belirteçler: kullanıcı düzeyi bağlamı dışla / alt ajan (subagent) üretimini kapat.
const CONTEXT_USER_OFF='context:user';
const SUBAGENTS_OFF='subagents:off';
const LAZY_MCP_ON='mcp:lazy';
const TOOL_SEARCH_ON='mcp:tool-search';
// Kod grafiği ve bağlam tasarruf MCP'leri yalın profilde de açık kalır (hook'lar bunlara yönlendirir; Lazy MCP ile açılış maliyeti yok).
const SMART_HEAVY_MCPS=new Set(['rea','testsprite','node_repl','unitymcp','stitch','blender','blockbench']);
const CODE_TOOL_HOOK_RE=/\b(rtk|graft|codegraph|codebase-memory|cbm|graphify|context-mode|token-optimizer|token-savior|caveman)\b/i;
const EXTERNAL_NOISE_HOOK_RE=/\b(evren-agent-hook|herdr-agent-state)\b/i;
function collectHookCommands(hooks){
  const cmds=new Set();
  if(!hooks||typeof hooks!=='object'||Array.isArray(hooks))return cmds;
  for(const groups of Object.values(hooks)){
    if(!Array.isArray(groups))continue;
    for(const g of groups){
      for(const h of Array.isArray(g?.hooks)?g.hooks:[]){
        const cmd=String(h?.command||'').trim();
        if(cmd)cmds.add(cmd);
      }
    }
  }
  return cmds;
}
function projectClaudeHookCommands(project){
  if(!project)return new Set();
  const cmds=new Set();
  for(const rel of ['.claude/settings.json','.claude/settings.local.json']){
    const c=json(path.join(project,rel));
    for(const cmd of collectHookCommands(c?.hooks))cmds.add(cmd);
  }
  return cmds;
}
// Tasarruf/kod aracı hook'larını korur, Katman dışı takip/bildirim gürültüsünü ve proje ayarlarında zaten bulunan komutları tekilleştirir.
function filterCodeToolHooks(hooks,{excludeCommands=new Set(),onlyCodeTools=false}={}){
  if(!hooks||typeof hooks!=='object'||Array.isArray(hooks))return null;
  const seen=new Set(excludeCommands);
  const out={};
  for(const [eventName,groups] of Object.entries(hooks)){
    if(!Array.isArray(groups))continue;
    const keptGroups=[];
    for(const g of groups){
      if(!g||typeof g!=='object')continue;
      const list=Array.isArray(g.hooks)?g.hooks:[];
      const keptHooks=[];
      for(const h of list){
        if(!h||typeof h!=='object')continue;
        const cmd=String(h.command||'').trim();
        if(!cmd)continue;
        if(EXTERNAL_NOISE_HOOK_RE.test(cmd))continue;
        if(onlyCodeTools&&!CODE_TOOL_HOOK_RE.test(cmd))continue;
        const dedupeKey=eventName+'\0'+(g.matcher||'')+'\0'+cmd;
        if(seen.has(cmd)||seen.has(dedupeKey))continue;
        seen.add(dedupeKey);
        keptHooks.push(h);
      }
      if(keptHooks.length)keptGroups.push({...g,hooks:keptHooks});
    }
    if(keptGroups.length)out[eventName]=keptGroups;
  }
  return Object.keys(out).length?out:null;
}
const SAFE_USER_EFFICIENCY_ENV_KEYS=[
  'ENABLE_TOOL_SEARCH',
  'MAX_THINKING_TOKENS',
  'CLAUDE_CODE_CACHE_ENABLED',
  'CLAUDE_CODE_CONTEXT_WINDOW_RATIO',
  'CLAUDE_COMPACT_AGGRESSIVE',
  'CONTEXT_MODE_DEFAULT',
  'TOKEN_OPTIMIZER_AUTO_COMPACT_THRESHOLD'
];
const SAFE_USER_EFFICIENCY_SETTING_KEYS=[
  'skillListingMaxDescChars',
  'skillListingBudgetFraction',
  'includeGitInstructions'
];
let userSettingsCache={file:'',mtime:-1,raw:null};
function readUserClaudeSettingsRaw(){
  const file=path.join(process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude'),'settings.json');
  try{
    const mtime=fs.statSync(file).mtimeMs;
    if(userSettingsCache.file!==file||userSettingsCache.mtime!==mtime){
      const parsed=JSON.parse(fs.readFileSync(file,'utf8'));
      userSettingsCache={file,mtime,raw:parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null};
    }
    return userSettingsCache.raw;
  }catch{return null}
}
function userClaudeEfficiencySettings(){
  const raw=readUserClaudeSettingsRaw();
  if(!raw)return {settings:{},env:{}};
  const settings={}, env={};
  for(const k of SAFE_USER_EFFICIENCY_SETTING_KEYS){
    if(raw[k]!==undefined)settings[k]=raw[k];
  }
  if(raw.env&&typeof raw.env==='object'&&!Array.isArray(raw.env)){
    for(const k of SAFE_USER_EFFICIENCY_ENV_KEYS){
      if(raw.env[k]!==undefined&&raw.env[k]!==null&&String(raw.env[k]).trim()!=='')env[k]=String(raw.env[k]);
    }
  }
  return {settings,env};
}
function userClaudeHooks(project=''){
  const raw=readUserClaudeSettingsRaw();
  const hooks=raw?.hooks;
  if(!hooks||typeof hooks!=='object'||Array.isArray(hooks)||!Object.keys(hooks).length)return null;
  return filterCodeToolHooks(hooks,{excludeCommands:projectClaudeHookCommands(project),onlyCodeTools:false});
}
// Yeni oturumlar için motor bazlı akıllı yalın varsayılan: yalnız ağır/uzmanlık MCP'lerini kapatır, tasarruf araçlarını korur;
// Claude'da MCP'leri Lazy Proxy ile ilk çağrıda başlatır ve ani kota patlamasını önlemek için alt ajan üretimini kapatır.
function computeSmartLeanDisabled(engine,inventory={}){
  const mcps=Array.isArray(inventory?.mcp)?inventory.mcp.filter(x=>typeof x==='string'&&x.trim()):[];
  const out=new Set();
  if(mcps.length&&engine!=='gemini'){
    for(const name of mcps){
      if(engine==='codex'&&name.includes('.'))continue;
      if(SMART_HEAVY_MCPS.has(name.toLowerCase()))out.add('mcp:'+name);
    }
  }
  if(engine==='claude'&&mcps.length>0)out.add(LAZY_MCP_ON);
  if(engine==='claude'&&(mcps.length>0||inventory?.installed===true))out.add(SUBAGENTS_OFF);
  return [...out];
}
const TEAM_MCP_ENGINES=new Set(['claude','codex','opencode']);
function supportsTeamMcp(engineId){return TEAM_MCP_ENGINES.has(String(engineId||''))}
function cleanupStaleMcpFiles(dir){
  const targetDir=dir||neutral;
  try{
    if(!fs.existsSync(targetDir))return 0;
    let removed=0;
    for(const name of fs.readdirSync(targetDir)){
      if(!/^katman-mcp-[a-f0-9-]+\.json$/i.test(name))continue;
      try{fs.unlinkSync(path.join(targetDir,name));removed++}catch{}
    }
    return removed;
  }catch{return 0}
}
function writeEphemeralMcpConfig(mcpConfig,dir){
  const targetDir=dir||neutral;
  fs.mkdirSync(targetDir,{recursive:true});
  const file=path.join(targetDir,'katman-mcp-'+require('node:crypto').randomUUID()+'.json');
  fs.writeFileSync(file,JSON.stringify(mcpConfig),{mode:0o600});
  return file;
}
function invocation(agent,prompt,project,files=[]){
  const {engine:id,model,effort,fast,disabled=[]}=agent;
  const access=accessOf(agent);
  // keepCodeTools=true olan yapılandırılmış çağrılar (ör. ekip QA, derin planlama, kod inceleme) JSON şemasını zorlarken 8 kod aracını korur.
  const noMcp=Boolean(agent.noMcp);
  const schemaOrNoMcp=noMcp||(Boolean(agent.schema)&&!agent.keepCodeTools);
  // Yerel Katman ekip MCP köprüsü yalnız noMcp:false ve desteklenen motorlarda açılır.
  const teamMcp=(!noMcp&&supportsTeamMcp(id)&&agent.katmanMcp?.url&&agent.katmanMcp?.token)?agent.katmanMcp:null;
  const flags=[], extraEnv={};
  let mcpConfigFileData=null, mcpStrict=false;
  if(agent.accountProfile&&agent.accountTermsAccepted){
    try{Object.assign(extraEnv,require('./account-profiles.cjs').envForProfile(id,agent.accountProfile,{termsAccepted:true}))}catch{}
  }
  const inventory=(disabled.length||schemaOrNoMcp)?config(id,project):{skills:[],mcp:[],plugins:[]};
  const encoded=v=>JSON.stringify(v);
  let policy='';
  if(id==='codex'){
    if((disabled.length||schemaOrNoMcp)&&liveInventory?.project===project)Object.assign(inventory,{skills:liveInventory.skills,plugins:liveInventory.plugins});
    flags.push('exec','--json','--skip-git-repo-check','--sandbox',{read:'read-only',write:'workspace-write',full:'danger-full-access'}[access],'-c','features.multi_agent=false','-c','features.multi_agent_v2=false');
    if(['on','off'].includes(agent.webMode))flags.push('-c','web_search='+encoded(agent.webMode==='on'?'live':'disabled'));
    for(const m of agent.memoryMcp||[])flags.push('-c','mcp_servers.katman_'+m.name+'.url='+encoded(m.url));
    if(teamMcp){
      flags.push('-c','mcp_servers.katman_team.url='+encoded(teamMcp.url),'-c','mcp_servers.katman_team.bearer_token_env_var="KATMAN_MCP_TOKEN"','-c','mcp_servers.katman_team.tool_timeout_sec=120');
      extraEnv.KATMAN_MCP_TOKEN=teamMcp.token;
    }
    if(effort)flags.push('-c','model_reasoning_effort='+encoded(effort));
    if(fast)flags.push('-c','service_tier='+encoded(fast));
    const skillsAllOff=schemaOrNoMcp||disabled.includes('skills:*')||disabled.includes('skill:*');
    const offSkills=skillsAllOff?inventory.skills:inventory.skills.filter(s=>disabled.includes('skills:'+s.name));
    if(offSkills.length){
      const CODEX_SKILLS_ARG_LIMIT=4000;
      const rules=[...codexSettings(project).skillRules,...offSkills.map(s=>({path:s.file,enabled:false}))];
      const skillExpr='skills.config=['+rules.map(s=>'{'+(s.path?'path='+encoded(s.path):'name='+encoded(s.name))+',enabled='+s.enabled+'}').join(',')+']';
      if(skillExpr.length<=CODEX_SKILLS_ARG_LIMIT){
        flags.push('-c',skillExpr);
      }else if(skillsAllOff){
        // Çok sayıda kurulu beceride Windows CreateProcess komut satırı sınırını (ENAMETOOLONG) aşmamak için kısa özellik bayrakları kullanılır.
        flags.push('-c','features.skip_host_skill_discovery=true','-c','features.omit_skill_descriptions=true');
      }else{
        const kept=[];
        let len=15;
        for(const r of rules){
          const item='{'+(r.path?'path='+encoded(r.path):'name='+encoded(r.name))+',enabled='+r.enabled+'}';
          if(len+item.length+1>CODEX_SKILLS_ARG_LIMIT)break;
          kept.push(item);
          len+=item.length+1;
        }
        if(kept.length)flags.push('-c','skills.config=['+kept.join(',')+']');
      }
    }
    const mcpAllOff=schemaOrNoMcp||disabled.includes('mcp:*');
    const pluginsAllOff=schemaOrNoMcp||disabled.includes('plugins:*')||disabled.includes('plugin:*');
    if(pluginsAllOff&&inventory.plugins.length>6){
      flags.push('-c','features.plugins=false');
    }
    for(const kind of ['plugins','mcp']){
      if(kind==='plugins'&&pluginsAllOff&&inventory.plugins.length>6)continue;
      for(const name of inventory[kind])if(disabled.includes(kind+':'+name)||(kind==='mcp'&&mcpAllOff)){
        // Codex splits -c paths on literal dots; quotes would become part of the key.
        if(name.includes('.')){if(mcpAllOff&&kind==='mcp')continue;throw Error('Codex bu öğenin noktalı adını oturum bazında kapatamıyor: '+name)}
        flags.push('-c',(kind==='mcp'?'mcp_servers':'plugins')+'.'+name+'.enabled=false');
      }
    }
    if(model)flags.push('-m',model);
    for(const f of files)if(typeof f?.path==='string'&&path.isAbsolute(f.path)&&/\.(?:png|jpe?g|webp|gif)$/i.test(f.path))flags.push('-i',f.path);
    if(agent.resumeId)flags.push('resume',agent.resumeId);flags.push('-');
  }else if(id==='claude'){
    flags.push('-p','--verbose','--output-format','stream-json','--permission-mode',{read:'plan',write:'acceptEdits',full:'bypassPermissions'}[access]);
    if(!agent.schema)flags.push('--include-partial-messages');
    if(model&&model!=='default')flags.push('--model',model);
    if(effort){flags.push('--effort',effort);extraEnv.CLAUDE_CODE_EFFORT_LEVEL=effort}
    if(!process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC)extraEnv.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1';
    if(agent.toolSearch===true||disabled.includes(TOOL_SEARCH_ON))extraEnv.ENABLE_TOOL_SEARCH='true';
    else if(agent.toolSearch===false)extraEnv.ENABLE_TOOL_SEARCH='false';
    if(agent.resumeId)flags.push('--resume',agent.resumeId);
    if(agent.schema)flags.push('--json-schema',JSON.stringify(agent.schema));
    const mcpAllOff=schemaOrNoMcp||disabled.includes('mcp:*');
    const lazyMcpEnabled=!mcpAllOff&&(Boolean(agent.lazyMcp)||disabled.includes(LAZY_MCP_ON));
    const hasDisabledMcp=mcpAllOff||lazyMcpEnabled||disabled.some(d=>typeof d==='string'&&d.startsWith('mcp:')&&d!==LAZY_MCP_ON);
    if(hasDisabledMcp){
      // Gerçek MCP izolasyonu: kapalı MCP sunucuları --strict-mcp-config ile hiç başlatılmaz (0 ms açılış, 0 token şema yükü).
      const keepMcp={};
      if(!mcpAllOff){
        for(const [k,v] of Object.entries(claudeMcpServers(project))){
          if(!disabled.includes('mcp:'+k))keepMcp[k]=v;
        }
      }
      for(const m of agent.memoryMcp||[])keepMcp['katman_'+m.name]={type:'http',url:m.url};
      const finalMcp=lazyMcpEnabled?require('./mcp-lazy-proxy.cjs').wrapMcpServersWithLazyProxy(keepMcp,{cacheDir:agent.lazyMcpCacheDir||''}):keepMcp;
      if(teamMcp){
        finalMcp.katman_team={type:'http',url:teamMcp.url,headers:{Authorization:'Bearer '+teamMcp.token}};
        mcpConfigFileData={mcpServers:finalMcp};
        mcpStrict=true;
        if(!process.env.MCP_TOOL_TIMEOUT&&!extraEnv.MCP_TOOL_TIMEOUT)extraEnv.MCP_TOOL_TIMEOUT='120000';
      }else{
        flags.push('--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers:finalMcp}));
      }
    }else if(teamMcp){
      const cfgServers={};
      for(const m of agent.memoryMcp||[])cfgServers['katman_'+m.name]={type:'http',url:m.url};
      cfgServers.katman_team={type:'http',url:teamMcp.url,headers:{Authorization:'Bearer '+teamMcp.token}};
      mcpConfigFileData={mcpServers:cfgServers};
      if(!process.env.MCP_TOOL_TIMEOUT&&!extraEnv.MCP_TOOL_TIMEOUT)extraEnv.MCP_TOOL_TIMEOUT='120000';
    }else if(agent.memoryMcp?.length){
      flags.push('--mcp-config',JSON.stringify({mcpServers:Object.fromEntries(agent.memoryMcp.map(m=>['katman_'+m.name,{type:'http',url:m.url}]))}));
    }
    // Tasarruf hook'ları (rtk, graft, codegraph-sync, context-mode…) normal ajan turlarında açık kalır;
    // yalnız araçsız iç çağrılarda (noMcp) veya açıkça agent.disableHooks istendiğinde (örn. Zihin Konseyi ayarı) kapanır.
    const hooksDisabled=noMcp||Boolean(agent.disableHooks);
    const settings=hooksDisabled?{ultracode:false,disableAllHooks:true}:{ultracode:false},deny=(!schemaOrNoMcp&&!agent.schema&&agent.normalChat&&!disabled.includes(SUBAGENTS_OFF))?[]:['Agent','Task','TeamCreate','Workflow'];
    if(agent.webMode==='on')flags.push('--allowedTools','WebSearch','WebFetch');if(agent.webMode==='off')deny.push('WebSearch','WebFetch');
    for(const n of inventory.mcp)if(mcpAllOff||disabled.includes('mcp:'+n))deny.push('mcp__'+n+'__*');
    const offSkills=inventory.skills.filter(s=>disabled.includes('skills:'+s.name)).map(s=>s.name);
    if(offSkills.length){
      settings.skillOverrides=Object.fromEntries(offSkills.map(n=>[n,'off']));
      for(const n of offSkills)deny.push('Skill('+n+')','Skill('+n+' *)');
    }
    if(schemaOrNoMcp||disabled.includes('skills:*')||disabled.includes('skill:*'))flags.push('--disable-slash-commands');
    // Yalnız proje bağlamı: kullanıcı düzeyi CLAUDE.md, eklenti ve izin ayarları yüklenmez;
    // kullanıcı tasarruf hook'ları ile token/bütçe sınırları (ENABLE_TOOL_SEARCH, MAX_THINKING_TOKENS, skill bütçesi) korunur.
    if(schemaOrNoMcp||disabled.includes(CONTEXT_USER_OFF)){
      flags.push('--setting-sources','project,local');
      if(!hooksDisabled){
        const hooks=userClaudeHooks(project);
        if(hooks)settings.hooks=hooks;
      }
      if(!noMcp){
        const eff=userClaudeEfficiencySettings();
        Object.assign(settings,eff.settings);
        for(const [k,v] of Object.entries(eff.env)){
          if(!(k in extraEnv))extraEnv[k]=v;
        }
      }
    }
    const offPlugins=inventory.plugins.filter(n=>disabled.includes('plugins:'+n));
    if(offPlugins.length)settings.enabledPlugins=Object.fromEntries(offPlugins.map(n=>[n,false]));
    if(fast==='fast')settings.fastMode=true;
    flags.push('--settings',JSON.stringify(settings));
    if(agent.systemHint&&!agent.schema)flags.push('--append-system-prompt',String(agent.systemHint).slice(0,2000));
    if(deny.length)flags.push('--disallowedTools',...deny);
  }else if(id==='gemini'){
    // Antigravity (agy): görev stdin'den tek NDJSON "user" mesajı olarak okunur; uzun metin argümanla geçmez.
    flags.push('-p','','--input-format','stream-json','--output-format','stream-json');
    // Headless modda izin sorulamaz: plan salt okur, accept-edits komutları otomatik reddeder, tam erişim hepsini onaylar.
    if(access==='full')flags.push('--dangerously-skip-permissions');else flags.push('--mode',access==='read'?'plan':'accept-edits');
    if(model)flags.push('--model',model);
    if(effort)flags.push('--effort',effort);
    if(agent.resumeId)flags.push('--conversation',agent.resumeId);
    if(schemaOrNoMcp||disabled.includes('skills:*')||disabled.includes('skill:*'))flags.push('--disable-slash-commands');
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
    const mcpAllOff=schemaOrNoMcp||disabled.includes('mcp:*');
    for(const n of inventory.mcp)if(mcpAllOff||disabled.includes('mcp:'+n)){permission[n+'_*']='deny';mcp[n]={enabled:false}}
    const skillsAllOff=schemaOrNoMcp||disabled.includes('skills:*')||disabled.includes('skill:*');
    const offSkills=(skillsAllOff?inventory.skills:inventory.skills.filter(s=>disabled.includes('skills:'+s.name))).map(s=>s.name);
    if(offSkills.length)permission.skill=Object.fromEntries(offSkills.map(n=>[n,'deny']));
    for(const m of agent.memoryMcp||[])mcp['katman_'+m.name]={type:'remote',url:m.url,enabled:true};
    if(teamMcp)mcp.katman_team={type:'remote',url:teamMcp.url,headers:{Authorization:'Bearer '+teamMcp.token},enabled:true,timeout:120000};
    const pluginsAllOff=schemaOrNoMcp||disabled.includes('plugins:*')||disabled.includes('plugin:*');
    const ocConfig={permission,mcp,...(pluginsAllOff?{plugin:[]}:{})};
    extraEnv.OPENCODE_CONFIG_CONTENT=JSON.stringify(ocConfig);
  }else throw Error('Motor tanınmadı.');
  return {flags,prompt,extraEnv,policy,schema:id==='codex'&&agent.schema?agent.schema:null,mcpConfigFileData,mcpStrict,mcpTmpDir:teamMcp?.tmpDir||''};
}
const TEST_COMMAND=/\b(jest|vitest|mocha|pytest|playwright|node\s+--test|(npm|pnpm|yarn|bun)\s+(run\s+)?test|go\s+test|cargo\s+test|dotnet\s+test)\b/i;
const READ_TOOL=/^(read|read_file|view_file|view_file_outline|view_code_item|grep|grep_search|glob|ls|list|list_dir|view|find|find_by_name|search|websearch|web_search|webfetch|fetch|mcp)\b/i;
const WRITE_TOOL=/^(edit|edit_file|multiedit|write|write_file|write_to_file|replace_file_content|multi_replace_file_content|apply_patch|patch|replace|notebookedit|create)\b/i;
const COMMAND_TOOL=/^(bash|shell|command_execution|run_shell_command|run_command|command|exec|powershell|terminal)\b/i;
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
  failed:'failed',error:'failed',
  blocked:'blocked',
  cancelled:'cancelled',canceled:'cancelled',skipped:'cancelled'
};
const BULK_TODO_TOOL_RE=/^(todowrite|todo_write|write_todos|update_steps|update_plan)$/i;
const TODO_TOOL_RE=/^(todowrite|todo_write|write_todos|update_steps|update_plan|taskcreate|taskupdate|task_create|task_update)$/i;
const TASK_ITEM_TOOL_RE=/^(taskcreate|taskupdate|task_create|task_update)$/i;
const FOCUS_TOOL_RE=/^(update_focus|set_focus)$/i;
function extractMarkdownTodos(text){
  const lines=String(text||'').split(/\r?\n/);
  const items=[];
  for(const raw of lines){
    const m=/^\s*(?:[-*+]|\d+\.)\s+\[([ xX~/-])\]\s+(.+?)\s*$/.exec(raw);
    if(!m)continue;
    const mark=m[1].toLowerCase();
    const status=mark==='x'?'completed':(mark==='~'||mark==='-'||mark==='/')?'in_progress':'pending';
    const txt=m[2].replace(/\*\*/g,'').trim().slice(0,240);
    if(txt)items.push({text:txt,status});
    if(items.length>=MAX_TODOS)break;
  }
  return items.length>=2?items:undefined;
}
function bindClaudeTaskResults(content,taskState){
  if(!Array.isArray(content)||!taskState?.pendingCreates?.size)return;
  for(const x of content){
    if(x?.type!=='tool_result')continue;
    const callId=String(x.tool_use_id||'');
    const localId=taskState.pendingCreates.get(callId);
    if(!localId)continue;
    taskState.pendingCreates.delete(callId);
    const out=Array.isArray(x.content)?x.content.map(c=>c?.text||'').join('\n'):String(x.content||'');
    const m=/(?:task\s*#?|"taskId"\s*:\s*"?|"id"\s*:\s*"?|id\s*[:=]\s*#?)(\d+|[a-z0-9_-]{1,40})/i.exec(out);
    const realId=m?String(m[1]).trim():'';
    if(realId&&realId!==localId&&taskState.items.has(localId)&&!taskState.items.has(realId)){
      const item=taskState.items.get(localId);
      const entries=[...taskState.items.entries()].map(([k,v])=>k===localId?[realId,{...v,id:realId}]:[k,v]);
      taskState.items=new Map(entries);
    }
  }
}
function applyClaudeTaskTools(content,taskState){
  if(!Array.isArray(content)||!taskState)return {todos:undefined,focus:''};
  taskState.pendingCreates||=new Map();
  let touched=false,focus='';
  for(const x of content){
    if(x?.type!=='tool_use')continue;
    const n=String(x.name||'').toLowerCase();
    if(!TASK_ITEM_TOOL_RE.test(n))continue;
    const inp=x.input||{};
    if(n==='taskcreate'||n==='task_create'){
      const id=String(inp.taskId||inp.id||++taskState.seq);
      const text=String(inp.subject||inp.title||inp.description||'').trim().slice(0,240);
      if(text){
        taskState.items.set(id,{id,text,status:normalizeTodoStatus(inp.status),activeForm:String(inp.activeForm||'').trim()});
        if(x.id)taskState.pendingCreates.set(String(x.id),id);
        touched=true;
      }
    }else if(n==='taskupdate'||n==='task_update'){
      const id=String(inp.taskId||inp.id||'');
      const subj=String(inp.subject||inp.title||'').trim().toLocaleLowerCase('tr');
      let cur=id?taskState.items.get(id):null;
      if(!cur&&subj)cur=[...taskState.items.values()].find(it=>it.text.toLocaleLowerCase('tr')===subj);
      if(!cur&&/^\d+$/.test(id)){
        const num=Number(id);
        const list=[...taskState.items.values()];
        // Resumed Claude sessions can emit offset numeric IDs (e.g. 5..8 for 4 tasks created in this turn).
        if(!taskState.idOffset&&num>list.length&&list.length>0)taskState.idOffset=num-1;
        const idx=num-1-(taskState.idOffset||0);
        if(idx>=0&&idx<list.length)cur=list[idx];
      }
      if(!cur)cur=[...taskState.items.values()].find(it=>it.status==='in_progress'||it.status==='pending');
      if(cur){
        if(String(inp.status||'').toLowerCase()==='deleted'){
          taskState.items.delete(cur.id);
        }else{
          if(inp.status)cur.status=normalizeTodoStatus(inp.status);
          if(inp.subject||inp.title)cur.text=String(inp.subject||inp.title).trim().slice(0,240);
          if(inp.activeForm)cur.activeForm=String(inp.activeForm).trim();
          if(cur.status==='in_progress'&&cur.activeForm)focus=cur.activeForm.slice(0,140);
        }
        touched=true;
      }
    }
  }
  if(!touched)return {todos:undefined,focus:''};
  const list=[...taskState.items.values()].slice(0,MAX_TODOS).map(({text,status})=>({text,status}));
  if(!focus)focus=focusFromTodos([...taskState.items.values()]);
  return {todos:list.length?list:undefined,focus};
}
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
  const call=Array.isArray(content)?content.filter(x=>x.type==='tool_use'&&BULK_TODO_TOOL_RE.test(String(x.name||''))).pop():null;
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
function lineCount(str){
  const s=String(str||'');
  if(!s)return 0;
  return s.split(/\r?\n/).length;
}
function editDiffTag(input){
  if(!input||typeof input!=='object')return '';
  if(Array.isArray(input.edits)&&input.edits.length){
    let add=0,del=0;
    for(const ed of input.edits){
      const o=ed?.old_string??ed?.oldString??ed?.target??ed?.Target??'';
      const n=ed?.new_string??ed?.newString??ed?.replacement??ed?.Replacement??'';
      if(o||n){del+=lineCount(o);add+=lineCount(n)}
    }
    if(add||del)return ` (+${add} -${del})`;
  }
  const oldStr=input.old_string??input.oldString??input.Target??input.target_content??input.TargetContent;
  const newStr=input.new_string??input.newString??input.Replacement??input.replacement_content??input.ReplacementContent;
  if(oldStr!==undefined||newStr!==undefined){
    const del=lineCount(oldStr),add=lineCount(newStr);
    if(add||del)return ` (+${add} -${del})`;
  }
  const content=input.content??input.Content??input.CodeContent;
  if(typeof content==='string'&&content.length){
    return ` (+${lineCount(content)})`;
  }
  return '';
}
function readRangeTag(input){
  if(!input||typeof input!=='object')return '';
  const start=Number(input.StartLine??input.start_line??input.offset);
  const end=Number(input.EndLine??input.end_line);
  const limit=Number(input.limit);
  if(Number.isFinite(start)&&start>0){
    if(Number.isFinite(end)&&end>=start)return `#L${start}-${end}`;
    if(Number.isFinite(limit)&&limit>0)return `#L${start}-${start+limit-1}`;
    return `#L${start}`;
  }
  return '';
}
function formatToolActivity(name,input){
  const n=String(name||'').trim();
  const p=input&&typeof input==='object'?input:{};
  const filePath=p.file_path||p.filePath||p.TargetFile||p.AbsolutePath||p.Path||p.path||p.file||'';
  if(/^(edit|multiedit|write|write_file|edit_file|replace_file_content|multi_replace_file_content|apply_patch|patch|replace|notebookedit|create)/i.test(n)){
    const diff=editDiffTag(p);
    const tgt=filePath||p.description||'';
    return [n,(tgt?String(tgt)+diff:diff.trim())].filter(Boolean).join(' · ');
  }
  if(/^(read|read_file|view_file|view)/i.test(n)){
    const rng=readRangeTag(p);
    const tgt=filePath||p.description||'';
    return [n,tgt?String(tgt)+rng:''].filter(Boolean).join(' · ');
  }
  const primary=filePath||p.command||p.CommandLine||p.code||p.query||p.Query||p.pattern||p.Pattern||p.url||p.Url||p.symbol||p.DirectoryPath||p.SearchPath||p.description||p.toolSummary||'';
  const clean=String(primary||'').replace(/\s+/g,' ').trim().slice(0,220);
  return [n,clean].filter(Boolean).join(' · ');
}
// Antigravity araç/düşünme olayı → etkinlik, to-do listesi ve canlı odak satırı.
function agyActivity(u){
  if(u.state==='ACTIVE'&&(u.step_type==='thinking'||u.step_type==='reasoning'))return 'Yanıt hazırlanıyor';
  if(u.step_type!=='tool'||u.state!=='ACTIVE')return '';
  const name=String(u.tool_name||'');
  if(TODO_TOOL_RE.test(name)||FOCUS_TOOL_RE.test(name))return '';
  const p=u.tool_info?.parameters||{};
  return formatToolActivity(name,p);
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
function cleanSayText(raw){
  const t=String(raw||'').trim();
  if(!t||t.length<4)return '';
  if((t.startsWith('{')&&t.endsWith('}'))||(t.startsWith('[')&&t.endsWith(']')))return '';
  return t.slice(0,2400);
}
function agyDecode(e){
  const r=e.event==='result'?e.result||{}:null;
  const u=e.event==='step_update'?e.step_update||{}:{};
  const {todos,focus}=e.event==='step_update'?agyTodosAndFocus(u):{todos:undefined,focus:''};
  const stepType=String(u.step_type||'').toLowerCase();
  let say='';
  if(e.event==='step_update'&&['message','text','assistant','say','narration','response'].includes(stepType)){
    say=cleanSayText(u.text||u.message||u.content||u.step_info?.text||'');
  }else if(e.event==='message'||e.event==='assistant'){
    const rawMsg=typeof e.message==='string'?e.message:(e.message?.content||e.text||e.content||'');
    say=cleanSayText(Array.isArray(rawMsg)?rawMsg.map(x=>x?.text||'').join('\n'):rawMsg);
  }
  const denied=r&&!r.response&&Array.isArray(r.denied_actions)&&r.denied_actions.length?'Antigravity izin verilmeyen işlemi atladı: '+r.denied_actions.map(x=>x.action||x.permission||JSON.stringify(x)).join(', ').slice(0,300):null;
  const error=r?(r.status!=='SUCCESS'?r.error||'Antigravity görevi tamamlayamadı.':denied):e.event==='error'?e.error?.message||e.message||'Antigravity hatası.':null;
  return {response:r?.response||'',say,usage:r?.usage,activity:e.event==='step_update'?agyActivity(u):'',todos,focus:focus||undefined,error};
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
    const say=response?cleanSayText(response):'';
    return {response,say,usage:e.usage,activity,todos,focus,error:e.type==='turn.failed'?e.error?.message:null};
  }
  if(id==='claude'){
    const content=Array.isArray(e.message?.content)?e.message.content:[];
    const {todos,focus:todoFocus}=claudeTodos(content);
    const focus=claudeFocus(content)||todoFocus||undefined;
    const activity=content.filter(x=>x.type==='tool_use'&&!TODO_TOOL_RE.test(String(x.name||''))&&!FOCUS_TOOL_RE.test(String(x.name||''))).map(x=>formatToolActivity(x.name,x.input)).join('\n');
    const say=e.type==='assistant'?cleanSayText(content.filter(x=>x?.type==='text'&&String(x.text||'').trim()).map(x=>String(x.text).trim()).join('\n\n')):'';
    return {response:e.type==='result'?(e.structured_output&&typeof e.structured_output==='object'?JSON.stringify(e.structured_output):e.result):'',say,usage:e.usage,todos,focus,activity,error:e.is_error?e.result||e.subtype:null};
  }
  if(id==='gemini')return agyDecode(e);
  const toolName=String(e.part?.tool||''),toolIn=e.part?.state?.input||{};
  const openRaw=e.type==='tool_use'&&TODO_TOOL_RE.test(toolName)?(toolIn.todos||toolIn.steps||toolIn.plan):null;
  const openTodos=openRaw?normalizeTodos(openRaw):undefined;
  const openFocus=(e.type==='tool_use'&&FOCUS_TOOL_RE.test(toolName)?String(toolIn.focus||''):focusFromTodos(openRaw)).trim().slice(0,140)||undefined;
  const openActivity=e.type==='tool_use'&&!TODO_TOOL_RE.test(toolName)&&!FOCUS_TOOL_RE.test(toolName)?formatToolActivity(toolName,{...toolIn,...(e.part?.state?.title&&!toolIn.filePath&&!toolIn.path&&!toolIn.command?{description:e.part.state.title}:{})}):'';
  const openSay=e.type==='text'?cleanSayText(e.part?.text):'';
  return {response:e.type==='text'?e.part?.text:'',say:openSay,usage:e.type==='step_finish'?e.part?.tokens:null,todos:openTodos,focus:openFocus,activity:openActivity,error:e.type==='error'?e.error?.data?.message||e.error?.name:null};
}
// CLI yaşam döngüsü adımları (başlatıldı / yükledi / gerçek model / token / araç hatası). Yalnız bilgi amaçlı.
const kTok=n=>{n=Number(n)||0;return n>=1000?(n/1000).toFixed(1)+'k':String(n)};
function tokenLine(u,tail){
  if(!u||typeof u!=='object')return '';
  const input=u.input_tokens??u.input,out=u.output_tokens??u.output;
  if(input==null&&out==null)return '';
  const read=u.cache_read_input_tokens??u.cache_read_tokens??u.cached_input_tokens??u.cache?.read,write=u.cache_creation_input_tokens??u.cache_write_tokens??u.cache?.write;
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
    if(e.type==='result'&&!e.is_error){const line=tokenLine(e.usage,typeof e.total_cost_usd==='number'?'$'+e.total_cost_usd.toFixed(3):'son');if(line)info('Token kullanımı',line)}
    if(e.type==='system'&&e.subtype==='status'&&/compact/i.test(String(e.status||e.message||''))){
      info('Bağlam sıkıştırılıyor','Bağlam otomatik olarak sıkıştırılıyor',true);
      out.push({compaction:{state:'running',time:Date.now(),source:'cli'}});
    }
    if(e.type==='system'&&e.subtype==='compact_boundary'){
      info('Bağlam sıkıştırıldı','Bağlam otomatik olarak sıkıştırıldı');
      out.push({compaction:{state:'done',time:Date.now(),source:'cli'}});
    }
    const content=Array.isArray(e.message?.content)?e.message.content:[];
    if(e.type==='assistant'&&content.some(x=>x?.type==='thinking'||x?.type==='redacted_thinking'))out.push('Yanıt hazırlanıyor');
    else if(e.type==='assistant'&&content.some(x=>x?.type==='text'&&String(x.text||'').trim())&&!content.some(x=>x?.type==='tool_use'))info('Yanıt yazıyor','Yanıt oluşturuluyor',true);
    if(e.type==='user')for(const x of content)if(x?.type==='tool_result'&&x.is_error){
      const body=(Array.isArray(x.content)?x.content.map(c=>c?.text||'').join(' '):String(x.content||'')).replace(/<\/?tool_use_error>/gi,'');
      info('Araç başarısız','Araç başarısız: '+body.replace(/\s+/g,' ').trim().slice(0,300));
    }
  }else if(agent.engine==='codex'&&e.type==='item.completed'){
    const item=e.item||{};
    if(item.type==='command_execution'&&item.exit_code!=null&&item.exit_code!==0&&!isTest(item.command)){
      const detail=String(item.aggregated_output||item.output||item.command||'').replace(/\s+/g,' ').trim().slice(0,260);
      info('Araç başarısız','Araç başarısız: Çıkış kodu '+item.exit_code+(detail?' · '+detail:''));
    }else if(item.type==='mcp_tool_call'&&item.error){
      const errTxt=String(item.error?.message||item.error||'').replace(/\s+/g,' ').trim().slice(0,260);
      info('Araç başarısız','Araç başarısız: '+errTxt);
    }
  }else if(agent.engine==='gemini'&&e.event==='step_update'){
    const u=e.step_update||{};
    if(u.step_type==='tool'&&(u.state==='ERROR'||u.state==='DENIED')&&!isTest(u.tool_info?.parameters?.CommandLine)){
      const detail=String(u.tool_info?.error||u.tool_info?.output||u.tool_name||'').replace(/\s+/g,' ').trim().slice(0,260);
      info('Araç başarısız','Araç başarısız: '+(detail||(u.state==='DENIED'?'İzin reddedildi':'Araç çalıştırılamadı')));
    }
  }else if(agent.engine==='opencode'&&e.type==='tool_use'&&e.part?.state?.status==='error'&&!isTest(e.part?.state?.input?.command)){
    const detail=String(e.part?.state?.error||e.part?.state?.output||e.part?.tool||'').replace(/\s+/g,' ').trim().slice(0,260);
    info('Araç başarısız','Araç başarısız: '+(detail||'Araç çalıştırılamadı'));
  }else if(e.type==='turn.completed'||e.type==='step_finish'){
    const line=tokenLine(e.usage||e.part?.tokens,'ara değer');if(line)info('Token (ara)',line,true);
  }else if(e.type==='contextCompaction'||e.type==='session.compaction.started'||(e.type!=='item.completed'&&e.item?.type==='context_compaction')){
    info('Bağlam sıkıştırılıyor','Bağlam sıkıştırılıyor',true);
    out.push({compaction:{state:'running',time:Date.now(),source:'cli'}});
  }else if(e.type==='session.compaction.completed'||(e.type==='item.completed'&&e.item?.type==='context_compaction')){
    info('Bağlam sıkıştırıldı','Bağlam sıkıştırıldı',true);
    out.push({compaction:{state:'done',time:Date.now(),source:'cli'}});
  }else if(e.type==='item/agentMessage/delta'||e.type==='session.text.delta'){
    info('Yanıt yazıyor','Yanıt yazıyor',true);
  }else if(e.type==='session.reasoning.started'||e.type==='session.reasoning.delta'){
    out.push('Yanıt hazırlanıyor');
  }
  return out;
}
const DEFAULT_TOOL_IDLE_MS=6*60*1000;
const DEFAULT_TOOL_HARD_MS=15*60*1000;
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

// CLI usage nesnesinden motor-doğru bağlam ve önbellek (cache) telemetrisi çıkarır.
function normalizeContextTelemetry(engine,u,prev={}){
  if(!u||typeof u!=='object')return null;
  const num=v=>Number.isFinite(Number(v))?Math.max(0,Math.round(Number(v))):0;
  let input=0,output=0,cacheRead=0,cacheWrite=0,reasoning=0,contextTokens=0;
  if(engine==='claude'){
    input=num(u.input_tokens??u.input);
    output=num(u.output_tokens??u.output);
    cacheRead=num(u.cache_read_input_tokens??u.cacheReadInputTokens??u.cache?.read);
    cacheWrite=num(u.cache_creation_input_tokens??u.cacheCreationInputTokens??u.cache?.write);
    // Anthropic API: input_tokens + cache_read + cache_creation = toplam girdi bağlamı
    contextTokens=input+cacheRead+cacheWrite+output;
  }else if(engine==='codex'){
    const totalIn=num(u.input_tokens??u.input??u.prompt_tokens);
    output=num(u.output_tokens??u.output??u.completion_tokens);
    cacheRead=Math.min(totalIn,num(u.cached_input_tokens??u.cache_read_input_tokens??u.prompt_tokens_details?.cached_tokens));
    input=Math.max(0,totalIn-cacheRead);
    // OpenAI/Codex API: cached_input_tokens, input_tokens'ın alt kümesidir (çift sayılmaz)
    contextTokens=totalIn+output;
  }else if(engine==='opencode'){
    input=num(u.input??u.input_tokens);
    output=num(u.output??u.output_tokens);
    reasoning=num(u.reasoning);
    cacheRead=num(u.cache?.read??u.cache_read_input_tokens);
    cacheWrite=num(u.cache?.write??u.cache_creation_input_tokens);
    const rawTotal=num(u.total??u.total_tokens);
    contextTokens=rawTotal>0?rawTotal:(input+cacheRead+cacheWrite+output+reasoning);
  }else{
    // Antigravity / Gemini: agy CLI cache_read_tokens + thinking_tokens döner; diğerleri cached_input_tokens / cachedContentTokenCount
    const totalIn=num(u.input_tokens??u.input??u.prompt_tokens??u.promptTokenCount);
    output=num(u.output_tokens??u.output??u.completion_tokens??u.candidatesTokenCount);
    reasoning=num(u.thinking_tokens??u.reasoning_tokens??u.reasoning);
    cacheRead=num(u.cache_read_input_tokens??u.cache_read_tokens??u.cached_input_tokens??u.cachedContentTokenCount??u.cache?.read);
    cacheWrite=num(u.cache_creation_input_tokens??u.cache_write_tokens??u.cache?.write);
    const rawTotal=num(u.total_tokens??u.total??u.totalTokenCount);
    if(cacheRead>0&&totalIn>=cacheRead&&rawTotal>0&&rawTotal<=totalIn+output+reasoning+50){
      input=Math.max(0,totalIn-cacheRead);
      contextTokens=rawTotal;
    }else{
      input=totalIn;
      contextTokens=rawTotal>0?rawTotal:(input+cacheRead+cacheWrite+output+reasoning);
    }
  }
  const totalInput=input+cacheRead+cacheWrite;
  const cacheHitPct=totalInput>0?Math.round((cacheRead/totalInput)*100):0;
  return {
    ...prev,
    engine,
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite,
    totalInput,
    cacheHitPct,
    contextTokens,
    reported:contextTokens>0||totalInput>0,
    updatedAt:Date.now()
  };
}

// Tur içi süre dökümü (başlatma, init, ilk görünür metin, araç süreleri ve tekrarları, kapanış).
function createTurnTracker(engineId,{warmHit=false,spawnedAt=Date.now()}={}){
  const active=new Map();
  const tools=[];
  const seenLabels=new Map();
  let initAt=warmHit?spawnedAt:0;
  let firstEventAt=0;
  let firstVisibleAt=0;
  let completedAt=0;
  let closedAt=0;
  let lastEventAt=0;
  let mcpInitCount=0;
  let mcpFailedCount=0;

  const startTool=(id,name,label,ts)=>{
    const k=String(id||('t-'+ts+'-'+active.size));
    if(!active.has(k))active.set(k,{id:k,name:String(name||'araç'),label:String(label||name||'araç').slice(0,220),startedAt:ts});
  };
  const endTool=(id,ok,ts)=>{
    const k=String(id||'');
    const item=active.get(k);
    if(!item)return null;
    active.delete(k);
    const durationMs=Math.max(0,ts-item.startedAt);
    const normKey=item.label.toLowerCase();
    const prevCount=seenLabels.get(normKey)||0;
    seenLabels.set(normKey,prevCount+1);
    const rec={id:item.id,name:item.name,label:item.label,startedAt:item.startedAt,endedAt:ts,durationMs,ok:ok!==false,repeated:prevCount>0};
    tools.push(rec);
    return rec;
  };

  function onEvent(e,ts=Date.now()){
    if(!e||typeof e!=='object')return {delta:'',toolDone:[]};
    lastEventAt=ts;
    let delta='';
    const toolDone=[];

    if(!initAt){
      if((engineId==='claude'&&e.type==='system'&&e.subtype==='init')
        ||(engineId==='codex'&&(e.type==='thread.started'||e.type==='turn.started'))
        ||(engineId==='gemini'&&(e.event==='init'||e.event==='step_update'))
        ||(engineId==='opencode'&&(e.type==='step_start'||e.type==='init'))){
        initAt=ts;
      }
    }

    if(engineId==='claude'){
      if(e.type==='system'&&e.subtype==='init'&&Array.isArray(e.mcp_servers)){
        mcpInitCount=e.mcp_servers.length;
        mcpFailedCount=e.mcp_servers.filter(s=>s&&typeof s==='object'&&s.status&&s.status!=='connected'&&s.status!=='ok').length;
      }
      if(e.type==='stream_event'){
        const d=e.event?.delta;
        if(d?.type==='text_delta'&&typeof d.text==='string'&&d.text){
          delta=d.text;
          if(!firstEventAt)firstEventAt=ts;
          if(!firstVisibleAt)firstVisibleAt=ts;
        }else if(d?.type==='thinking_delta'){
          if(!firstEventAt)firstEventAt=ts;
        }
      }
      const content=Array.isArray(e.message?.content)?e.message.content:[];
      if(e.type==='assistant'){
        for(const x of content){
          if(x?.type==='tool_use'&&!TODO_TOOL_RE.test(String(x.name||''))&&!FOCUS_TOOL_RE.test(String(x.name||''))){
            if(!firstEventAt)firstEventAt=ts;
            startTool(x.id,x.name,formatToolActivity(x.name,x.input),ts);
          }else if(x?.type==='text'&&String(x.text||'').trim()){
            if(!firstEventAt)firstEventAt=ts;
            if(!firstVisibleAt)firstVisibleAt=ts;
          }else if(x?.type==='thinking'){
            if(!firstEventAt)firstEventAt=ts;
          }
        }
      }else if(e.type==='user'){
        for(const x of content){
          if(x?.type==='tool_result'&&x.tool_use_id){
            const rec=endTool(x.tool_use_id,x.is_error!==true,ts);
            if(rec)toolDone.push(rec);
          }
        }
      }
    }else if(engineId==='codex'){
      if(e.type==='item/agentMessage/delta'&&typeof e.delta==='string'&&e.delta){
        delta=e.delta;
        if(!firstEventAt)firstEventAt=ts;
        if(!firstVisibleAt)firstVisibleAt=ts;
      }
      const item=e.item||{};
      if(e.type==='item.started'&&['command_execution','file_change','web_search','mcp_tool_call'].includes(item.type)){
        if(!firstEventAt)firstEventAt=ts;
        const lbl=[item.type,item.command||item.tool||item.query||''].filter(Boolean).join(' · ');
        startTool(item.id||item.type,item.tool||item.type,lbl,ts);
      }else if(e.type==='item.completed'){
        if(item.type==='agent_message'&&item.text){if(!firstEventAt)firstEventAt=ts;if(!firstVisibleAt)firstVisibleAt=ts}
        const ok=item.type==='command_execution'?(item.exit_code===0||item.exit_code==null):!item.error;
        const rec=endTool(item.id||item.type,ok,ts);
        if(rec)toolDone.push(rec);
      }
    }else if(engineId==='gemini'){
      if(e.event==='step_update'){
        const u=e.step_update||{};
        if(u.step_type==='tool'&&!TODO_TOOL_RE.test(String(u.tool_name||''))&&!FOCUS_TOOL_RE.test(String(u.tool_name||''))){
          const tid=u.step_id||u.id||u.tool_name;
          if(u.state==='ACTIVE'){if(!firstEventAt)firstEventAt=ts;startTool(tid,u.tool_name,agyActivity(u)||u.tool_name,ts)}
          else if(['DONE','ERROR','CANCELLED','DENIED'].includes(u.state)){
            const rec=endTool(tid,u.state==='DONE',ts);
            if(rec)toolDone.push(rec);
          }
        }else if(['message','text','assistant','response'].includes(String(u.step_type||'').toLowerCase())){
          if(!firstEventAt)firstEventAt=ts;
          if(!firstVisibleAt)firstVisibleAt=ts;
        }
      }
    }else if(engineId==='opencode'){
      if(e.type==='session.text.delta'&&typeof e.delta==='string'&&e.delta){
        delta=e.delta;
        if(!firstEventAt)firstEventAt=ts;
        if(!firstVisibleAt)firstVisibleAt=ts;
      }else if(e.type==='text'&&e.part?.text){
        if(!firstEventAt)firstEventAt=ts;
        if(!firstVisibleAt)firstVisibleAt=ts;
      }else if(e.type==='tool_use'){
        const st=String(e.part?.state?.status||'');
        const tid=e.part?.id||e.part?.tool;
        if(st==='completed'||st==='error'){
          const rec=endTool(tid,st==='completed',ts);
          if(rec)toolDone.push(rec);
        }else{
          if(!firstEventAt)firstEventAt=ts;
          startTool(tid,e.part?.tool,e.part?.state?.title||e.part?.tool,ts);
        }
      }
    }

    if(isFinalEvent(engineId,e)&&!completedAt){
      completedAt=ts;
      if(!firstVisibleAt)firstVisibleAt=ts;
      if(!firstEventAt)firstEventAt=ts;
    }
    return {delta,toolDone};
  }

  function summary(closeTs=Date.now()){
    closedAt=closeTs;
    const end=completedAt||closeTs;
    const toolTimeMs=tools.reduce((sum,x)=>sum+x.durationMs,0);
    const repeatedTools=tools.filter(x=>x.repeated).length;
    const slowest=tools.reduce((best,x)=>(!best||x.durationMs>best.durationMs?x:best),null);
    return {
      warmHit:Boolean(warmHit),
      spawnedAt,
      initAt:initAt||spawnedAt,
      firstEventAt:firstEventAt||end,
      firstVisibleAt:firstVisibleAt||end,
      completedAt:end,
      closedAt,
      startupMs:warmHit?0:Math.max(0,(initAt||firstEventAt||end)-spawnedAt),
      firstEventMs:Math.max(0,(firstEventAt||end)-spawnedAt),
      firstVisibleMs:Math.max(0,(firstVisibleAt||end)-spawnedAt),
      totalMs:Math.max(0,end-spawnedAt),
      teardownMs:completedAt?Math.max(0,closedAt-completedAt):0,
      toolCount:tools.length,
      toolTimeMs,
      repeatedTools,
      mcpInitCount,
      mcpFailedCount,
      slowestTool:slowest?{label:slowest.label,durationMs:slowest.durationMs}:null
    };
  }

  const getHeartbeatState=()=>({startedAt:spawnedAt,lastEventAt,inTool:active.size>0});

  return {onEvent,summary,activeTools:active,tools,getHeartbeatState};
}

function runSingleProcess(agent,prompt,project,signal,onActivity,files=[]){
  const t=resolveTool(agent.engine);if(!t)throw Error(engines[agent.engine].name+' kurulu değil.');
  const {flags,extraEnv,policy,schema,prompt:input,mcpConfigFileData,mcpStrict,mcpTmpDir}=invocation(agent,prompt,project,files);
  const cfg=agent._timeouts||{};
  const toolIdleMs=Number(cfg.toolIdleMs)||DEFAULT_TOOL_IDLE_MS;
  const toolHardMs=Number(cfg.toolHardMs)||Math.max(DEFAULT_TOOL_HARD_MS,toolIdleMs*2);
  const thinkIdleMs=Number(cfg.thinkIdleMs)||DEFAULT_THINK_IDLE_MS;
  const warnIdleMs=Number(cfg.warnIdleMs)||Math.min(DEFAULT_WARN_IDLE_MS,Math.floor(toolIdleMs/2));
  const resultGraceMs=Number(cfg.resultGraceMs)||DEFAULT_RESULT_GRACE_MS;
  const exitGraceMs=Number(cfg.exitGraceMs)||DEFAULT_EXIT_GRACE_MS;
  const approvalStallMs=Number(cfg.approvalStallMs)||DEFAULT_APPROVAL_STALL_MS;

  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    let policyDir, mcpFile;
    if(policy||schema)policyDir=fs.mkdtempSync(path.join(neutral,'katman-policy-'));
    if(policy){const file=path.join(policyDir,'session.toml');fs.writeFileSync(file,policy,{mode:0o600});flags.push('--policy',file)}
    if(mcpConfigFileData){
      mcpFile=writeEphemeralMcpConfig(mcpConfigFileData,mcpTmpDir||neutral);
      if(mcpStrict)flags.push('--strict-mcp-config');
      flags.push('--mcp-config',mcpFile);
    }
    // Codex şemayı dosyadan okur; son argüman '-' (stdin) olduğundan şema bayrağı ondan önce girer.
    if(schema){const file=path.join(policyDir,'schema.json');fs.writeFileSync(file,JSON.stringify(schema),{mode:0o600});flags.splice(flags.length-1,0,'--output-schema',file)}
    let stdin = input;
    if (agent.councilAttachments && agent.engine === 'claude') {
      const mediaTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
      const content = [{ type: 'text', text: input }];
      let bytes = 0;
      for (const file of files) {
        const mediaType = mediaTypes[path.extname(file.path).toLowerCase()];
        if (!mediaType) continue;
        try {
          const size = fs.statSync(file.path).size;
          if (size > 5 * 1024 * 1024 || bytes + size > 15 * 1024 * 1024) continue;
          const data = fs.readFileSync(file.path).toString('base64');
          content.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data } });
          bytes += size;
        } catch {}
      }
      if (content.length > 1) {
        flags.push('--input-format', 'stream-json');
        stdin = JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';
      }
    }
    const tracker=createTurnTracker(agent.engine,{warmHit:false});
    const p=spawn(t.file,[...t.args,...flags],{cwd:project,stdio:'pipe',windowsHide:true,env:buildChildCliEnv(extraEnv)});
    const lifecycle={};
    onActivity({info:{title:'CLI başlatıldı',text:engines[agent.engine].name+' başlatıldı · model: '+(agent.model||'varsayılan')+' · effort: '+(agent.effort||'varsayılan')+(p.pid?' · PID '+p.pid:'')}});
    let output='',err='',failure='',usage,sessionId,cost,contextState={engine:agent.engine,reported:false},lastSay='',hasNativeTodos=false;
    const claudeTaskState={seq:0,items:new Map()};
    const bgToolMap=new Map();
    let settled=false,hasFinalResult=false,activeToolLabel='',inTool=false,exitCodeSeen=null;
    let idleTimer=null,warnTimer=null,graceTimer=null,exitTimer=null,approvalTimer=null,toolHardTimer=null;
    const testCalls=new Map();

    const clearTimers=()=>{
      clearTimeout(idleTimer);clearTimeout(warnTimer);clearTimeout(graceTimer);clearTimeout(exitTimer);clearTimeout(approvalTimer);clearTimeout(toolHardTimer);
      idleTimer=warnTimer=graceTimer=exitTimer=approvalTimer=toolHardTimer=null;
    };
    const cleanup=()=>{
      clearTimers();
      signal.removeEventListener('abort',kill);
      if(policyDir){try{fs.rmSync(policyDir,{recursive:true,force:true})}catch{} policyDir=null}
      if(mcpFile){try{fs.unlinkSync(mcpFile)}catch{} mcpFile=null}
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
        finish(true,{text:output.trim(),usage,context:contextState.reported||contextState.resolvedModel?contextState:null,sessionId,cost,timings:tracker.summary()});
      },resultGraceMs);
    };

    const syncToolHardTimer=()=>{
      if(inTool&&!toolHardTimer&&!settled&&!hasFinalResult){
        toolHardTimer=setTimeout(()=>{
          if(settled||!inTool)return;
          const what=activeToolLabel?'"'+activeToolLabel.slice(0,120)+'" aracı':(engines[agent.engine]?.name||agent.engine)+' aracı';
          onActivity({info:{title:'Araç üst süre sınırı · süreç sonlandırıldı',text:what+' '+formatIdleMinutes(toolHardMs)+' tamamlanmadığı için kapatıldı.'}});
          killTree(p);
          finish(false,Error('Zaman aşımı: '+what+' '+formatIdleMinutes(toolHardMs)+' tamamlanmadı. Askıda kalan süreç durduruldu; "Kaldığı yerden devam" ile sürdürebilirsin.'));
        },toolHardMs);
      }else if(!inTool&&toolHardTimer){
        clearTimeout(toolHardTimer);toolHardTimer=null;
      }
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
      const tracked=tracker.onEvent(e);
      if(tracked.delta&&!agent.schema)onActivity({delta:tracked.delta});
      for(const td of tracked.toolDone)onActivity({toolDone:td});
      trackToolLifecycle(e);
      syncToolHardTimer();
      if(agent.engine==='claude'&&e.type==='rate_limit_event'){
        const quota=parseClaudeLimits(e);
        if(Object.keys(quota).length)observedQuotas.set('claude',{...observedQuota('claude'),...quota});
      }
      const sid=e.thread_id||e.session_id||e.sessionID||e.part?.sessionID||e.step_update?.conversation_id||e.result?.conversation_id;if(typeof sid==='string'&&/^[\w-]{5,150}$/.test(sid)&&sid!==sessionId){sessionId=sid;onActivity({session:sid})}
      if(typeof e.total_cost_usd==='number')cost=e.total_cost_usd;if(agent.engine==='opencode'&&e.type==='step_finish'&&typeof e.part?.cost==='number')cost=(cost||0)+e.part.cost;
      if(e.type==='turn.started'||e.type==='init'||e.event==='init'||e.item?.type==='reasoning'&&e.type==='item.started')onActivity('Yanıt hazırlanıyor');
      try{for(const x of cliInfo(agent,e,lifecycle))onActivity(x)}catch{}
      // Gerçek CLI bağlam ve önbellek (cache) telemetrisi yakalama (tüm 4 motor)
      if(agent.engine==='claude'){
        if(e.type==='system'&&e.subtype==='init'){
          const allTools=Array.isArray(e.tools)?e.tools:[];
          const mcpTools=allTools.filter(t=>/^mcp__/.test(String(t))).length;
          const sysTools=Math.max(0,allTools.length-mcpTools);
          const mcpServers=Array.isArray(e.mcp_servers)?e.mcp_servers.map(s=>typeof s==='string'?{name:s,status:'connected'}:{name:s?.name||'',status:s?.status||'connected'}).filter(s=>s.name):[];
          contextState={
            ...contextState,
            resolvedModel:e.model?String(e.model):contextState.resolvedModel,
            runtimeTools:allTools.length,
            runtimeMcpTools:mcpTools,
            runtimeSysTools:sysTools,
            runtimeMcpServers:mcpServers,
            runtimeSkills:Array.isArray(e.skills)?e.skills.length:contextState.runtimeSkills,
            runtimePlugins:Array.isArray(e.plugins)?e.plugins.length:contextState.runtimePlugins,
            updatedAt:Date.now()
          };
          onActivity({context:{...contextState}});
        }
        if(e.type==='assistant'&&e.message?.usage){
          const nextCtx=normalizeContextTelemetry('claude',e.message.usage,contextState);
          if(nextCtx){contextState=nextCtx;onActivity({context:{...contextState}})}
        }
        if(e.type==='result'){
          if(e.modelUsage&&typeof e.modelUsage==='object'){
            const entries=Object.entries(e.modelUsage);
            const first=entries[0];
            if(first){
              const [mName,mVal]=first;
              if(mName&&!contextState.resolvedModel)contextState.resolvedModel=mName;
              if(Number(mVal?.contextWindow)>0)contextState.contextWindow=Number(mVal.contextWindow);
              if(!contextState.reported){
                const nextCtx=normalizeContextTelemetry('claude',mVal,contextState);
                if(nextCtx)contextState=nextCtx;
              }
            }
          }else if(!contextState.reported&&e.usage){
            const nextCtx=normalizeContextTelemetry('claude',e.usage,contextState);
            if(nextCtx)contextState=nextCtx;
          }
          if(contextState.reported||contextState.contextWindow)onActivity({context:{...contextState}});
        }
      }else if(agent.engine==='codex'&&e.usage){
        const nextCtx=normalizeContextTelemetry('codex',e.usage,contextState);
        if(nextCtx){contextState=nextCtx;onActivity({context:{...contextState}})}
      }else if(agent.engine==='opencode'&&e.type==='step_finish'&&e.part?.tokens){
        const nextCtx=normalizeContextTelemetry('opencode',e.part.tokens,contextState);
        if(nextCtx){contextState=nextCtx;onActivity({context:{...contextState}})}
      }else if(agent.engine==='gemini'){
        const gUsage=e.result?.usage||e.step_update?.usage||e.usage;
        if(e.result?.model&&!contextState.resolvedModel)contextState.resolvedModel=String(e.result.model);
        if(Number(e.result?.context_window||e.result?.contextWindow)>0)contextState.contextWindow=Number(e.result.context_window||e.result.contextWindow);
        if(gUsage){
          const nextCtx=normalizeContextTelemetry('gemini',gUsage,contextState);
          if(nextCtx){contextState=nextCtx;onActivity({context:{...contextState}})}
        }
      }
      const d=decode(agent.engine,e);
      if(d.response)output=((agent.engine==='opencode'?output:'')+d.response).slice(-240000);
      if(agent.engine==='opencode'&&e.type==='step_start')output='';
      if(d.usage){
        if(agent.engine==='opencode'){
          const tu=d.usage;
          usage={
            input:(usage?.input||0)+(Number(tu.input)||0),
            output:(usage?.output||0)+(Number(tu.output)||0),
            reasoning:(usage?.reasoning||0)+(Number(tu.reasoning)||0),
            cache:{read:(usage?.cache?.read||0)+(Number(tu.cache?.read)||0),write:(usage?.cache?.write||0)+(Number(tu.cache?.write)||0)},
            total:(usage?.total||0)+(tu.total??((tu.input||0)+(tu.output||0)+(tu.reasoning||0)+(tu.cache?.read||0)+(tu.cache?.write||0)))
          };
        }else usage=d.usage;
      }
      if(d.say&&d.say!==lastSay&&!agent.schema){
        lastSay=d.say;
        onActivity({say:d.say});
        if(!hasNativeTodos){
          const mdTodos=extractMarkdownTodos(d.say);
          if(mdTodos)onActivity({todos:mdTodos});
        }
      }
      if(agent.engine==='claude'&&Array.isArray(e?.message?.content)){
        if(e.type==='user')bindClaudeTaskResults(e.message.content,claudeTaskState);
        const tk=applyClaudeTaskTools(e.message.content,claudeTaskState);
        if(tk.todos){hasNativeTodos=true;onActivity({todos:tk.todos})}
        if(tk.focus)onActivity({focus:tk.focus});
      }
      if(d.activity)onActivity(String(d.activity).slice(0,1600));
      if(d.todos){hasNativeTodos=true;onActivity({todos:d.todos})}
      if(d.focus)onActivity({focus:String(d.focus).slice(0,140)});
      const trackBgEvents=()=>{
        const nowTs=Date.now();
        if(agent.engine==='claude'){
          if(e.type==='system'&&['task_started','task_progress','task_notification'].includes(String(e.subtype||''))){
            const bid=String(e.task_id||e.id||'bg-sys');
            const st=e.subtype==='task_started'?'running':e.subtype==='task_progress'?'running':(e.status==='failed'||e.is_error?'failed':'done');
            onActivity({bgTask:{id:bid,status:st,label:String(e.description||e.title||e.command||'Arka plan işlemi').slice(0,120),command:String(e.command||e.description||'').slice(0,260),output:String(e.summary||e.output||e.message||'').slice(-1600),time:nowTs,isBackground:true}});
          }
          const content=Array.isArray(e.message?.content)?e.message.content:[];
          if(e.type==='assistant'){
            for(const x of content){
              if(x?.type!=='tool_use')continue;
              const nm=String(x.name||'');
              const isCmd=COMMAND_TOOL.test(nm)||/ctx_execute|execute|run_command|shell/i.test(nm);
              if(!isCmd&&!x.input?.run_in_background)continue;
              const cmd=String(x.input?.command||x.input?.code||x.input?.CommandLine||x.input?.description||'').replace(/\s+/g,' ').trim();
              const lbl=String(x.input?.description||x.input?.toolSummary||cmd||nm).slice(0,120);
              const bid=String(x.id||('bg-'+nowTs));
              const isBg=Boolean(x.input?.run_in_background);
              bgToolMap.set(bid,{label:lbl,command:cmd.slice(0,260),isBackground:isBg});
              onActivity({bgTask:{id:bid,status:'running',label:lbl,command:cmd.slice(0,260),time:nowTs,isBackground:isBg}});
            }
          }else if(e.type==='user'){
            for(const x of content){
              if(x?.type!=='tool_result'||!bgToolMap.has(String(x.tool_use_id||'')))continue;
              const bid=String(x.tool_use_id);
              const meta=bgToolMap.get(bid);
              bgToolMap.delete(bid);
              const outTxt=Array.isArray(x.content)?x.content.map(c=>c?.text||'').join('\n'):String(x.content||'');
              const stillBg=meta.isBackground||/running in (the )?background|background (task|command|process)|started in background/i.test(outTxt);
              onActivity({bgTask:{id:bid,status:x.is_error?'failed':(stillBg?'background':'done'),label:meta.label,command:meta.command,output:outTxt.trim().slice(-1600),time:nowTs,isBackground:stillBg}});
            }
          }
        }else if(agent.engine==='codex'){
          const item=e.item||{};
          if(item.type==='command_execution'){
            const bid=String(item.id||'codex-cmd');
            const cmd=String(item.command||'').replace(/\s+/g,' ').trim();
            if(e.type==='item.started'){
              onActivity({bgTask:{id:bid,status:'running',label:cmd.slice(0,120)||'Komut',command:cmd.slice(0,260),time:nowTs,isBackground:false}});
            }else if(e.type==='item.completed'){
              const ok=item.exit_code===0||(item.exit_code==null&&item.status==='completed');
              onActivity({bgTask:{id:bid,status:ok?'done':'failed',label:cmd.slice(0,120)||'Komut',command:cmd.slice(0,260),output:String(item.aggregated_output||item.output||'').slice(-1600),time:nowTs,isBackground:false}});
            }
          }
        }else if(agent.engine==='gemini'&&e.event==='step_update'){
          const u=e.step_update||{};
          if(u.step_type==='tool'&&COMMAND_TOOL.test(String(u.tool_name||''))){
            const bid=String(u.step_id||u.id||'agy-cmd');
            const cmd=String(u.tool_info?.parameters?.CommandLine||'').replace(/\s+/g,' ').trim();
            const st=u.state==='ACTIVE'?'running':u.state==='DONE'?'done':'failed';
            onActivity({bgTask:{id:bid,status:st,label:cmd.slice(0,120)||u.tool_name,command:cmd.slice(0,260),output:String(u.tool_info?.output||'').slice(-1600),time:nowTs,isBackground:false}});
          }
        }else if(agent.engine==='opencode'&&e.type==='tool_use'&&COMMAND_TOOL.test(String(e.part?.tool||''))){
          const bid=String(e.part?.id||'oc-cmd');
          const cmd=String(e.part?.state?.input?.command||'').replace(/\s+/g,' ').trim();
          const stRaw=String(e.part?.state?.status||'');
          const st=stRaw==='completed'?'done':stRaw==='error'?'failed':'running';
          onActivity({bgTask:{id:bid,status:st,label:cmd.slice(0,120)||'Bash',command:cmd.slice(0,260),output:String(e.part?.state?.output||'').slice(-1600),time:nowTs,isBackground:false}});
        }
      };
      try{trackBgEvents()}catch{}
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
      // Hata çıktısı gürültüsü askıdaki bir aracın zaman aşımı sayacını sıfırlamasın.
      if(!inTool)armIdleWatchdog();
    });
    p.stdin.on('error',()=>{});p.stdin.end(stdin);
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
        finish(true,{text:output.trim(),usage,context:contextState.reported||contextState.resolvedModel?contextState:null,sessionId,cost,timings:tracker.summary()});
      },exitGraceMs);
    });
    p.on('close',code=>{
      if(settled)return;
      if(signal.aborted)return finish(false,Error('Çalışma durduruldu.'));
      if((code&&!hasFinalResult)||failure||!output.trim())return finish(false,Error((failure||err.trim()||'Motor yanıt üretmedi.').slice(-1400)));
      finish(true,{text:output.trim(),usage,context:contextState.reported||contextState.resolvedModel?contextState:null,sessionId,cost,timings:tracker.summary()});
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
      // This retry drops the native session, so it needs the complete (non-resume) prompt when the caller provided one.
      const noCmdPrompt=(agent.freshPrompt||prompt)+'\n\nCRITICAL: Shell commands (run_command) are blocked in headless plan/read-only mode. Do NOT call run_command or any shell tool. Use only read_file if needed, or output your final response / JSON plan immediately.';
      return await runSingleProcess({...agent,resumeId:undefined,freshPrompt:undefined},noCmdPrompt,project,signal,onActivity,files);
    }
    throw e;
  }
}
async function scanCapabilities(id,project){
  const disk=config(id,project,{force:true});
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
const COMPACTION_SUPPORT={
  claude:{supported:true,method:'cli-slash-compact'},
  codex:{supported:true,method:'app-server-thread-compact'},
  gemini:{supported:false,reason:'Antigravity CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.'},
  opencode:{supported:false,reason:'OpenCode CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.'}
};

async function compactSession(engineId,{sessionId='',cwd=neutral,model='',signal,timeoutMs=120000}={}){
  const cap=COMPACTION_SUPPORT[engineId];
  if(!cap)return {ok:false,unsupported:true,confirmed:false,reason:'Bilinmeyen CLI motoru.'};
  if(!cap.supported)return {ok:false,unsupported:true,confirmed:false,reason:cap.reason};
  const sid=String(sessionId||'').trim();
  if(!sid)return {ok:false,unsupported:false,confirmed:false,reason:'Sıkıştırılacak aktif CLI oturum kimliği yok.'};
  const t=resolveTool(engineId);
  if(!t)return {ok:false,unsupported:false,confirmed:false,reason:(engines[engineId]?.name||engineId)+' kurulu değil.'};

  if(engineId==='claude'){
    // Sıkıştırma sırasında MCP sunucularını ve kullanıcı hook'larını başlatma (sıfır gereksiz açılış ve token yükü).
    const flags=[
      '-p','/compact','--resume',sid,'--verbose','--output-format','stream-json',
      '--strict-mcp-config','--mcp-config',JSON.stringify({mcpServers:{}}),
      '--settings',JSON.stringify({ultracode:false,disableAllHooks:true})
    ];
    if(model&&model!=='default')flags.push('--model',model);
    const compactEnv=process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC?{}:{CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'};
    return await new Promise(resolve=>{
      const p=spawn(t.file,[...t.args,...flags],{cwd,windowsHide:true,env:buildChildCliEnv(compactEnv)});
      let buf='',errOut='',confirmed=false,returnedSid=sid,failure='',settled=false,usage=null,cost=null;
      const done=res=>{if(settled)return;settled=true;clearTimeout(timer);if(p.exitCode===null)killTree(p);resolve(res)};
      const timer=setTimeout(()=>done({ok:false,unsupported:false,confirmed:false,sessionId:returnedSid,reason:'Sıkıştırma zaman aşımına uğradı.'}),timeoutMs);
      if(signal)signal.addEventListener('abort',()=>done({ok:false,unsupported:false,confirmed:false,sessionId:returnedSid,reason:'İptal edildi.'}),{once:true});
      const parseLine=line=>{
        if(!line.trim())return;
        try{
          const e=JSON.parse(line);
          if(e.session_id)returnedSid=String(e.session_id);
          if(e.type==='system'&&e.subtype==='compact_boundary')confirmed=true;
          if(e.type==='result'){
            if(e.usage&&typeof e.usage==='object')usage=e.usage;
            if(typeof e.total_cost_usd==='number')cost=e.total_cost_usd;
            if(e.is_error)failure=String(e.result||e.subtype||'Claude sıkıştırma hatası');
          }
        }catch{}
      };
      p.stdout.on('data',d=>{buf+=d;const lines=buf.split(/\r?\n/);buf=lines.pop();lines.forEach(parseLine)});
      p.stderr.on('data',d=>{errOut+=d});
      p.on('error',e=>done({ok:false,unsupported:false,confirmed:false,sessionId:returnedSid,reason:e.message}));
      p.on('close',code=>{
        if(buf)parseLine(buf);
        const ok=confirmed&&!failure&&code===0;
        done({ok,unsupported:false,confirmed,sessionId:returnedSid,usage,cost,reason:ok?'':(failure||errOut.trim().slice(0,240)||'CLI sıkıştırma onayı dönmedi.')});
      });
      p.stdin.end();
    });
  }

  if(engineId==='codex'){
    return await new Promise(resolve=>{
      const p=spawn(t.file,[...t.args,'-c','mcp_servers={}','app-server'],{cwd,windowsHide:true,env:buildChildCliEnv()});
      let buf='',confirmed=false,failure='',compactStarted=false,settled=false;
      const done=res=>{if(settled)return;settled=true;clearTimeout(timer);if(p.exitCode===null)killTree(p);resolve(res)};
      const timer=setTimeout(()=>done({ok:false,unsupported:false,confirmed:false,sessionId:sid,reason:'Codex sıkıştırma zaman aşımına uğradı.'}),timeoutMs);
      if(signal)signal.addEventListener('abort',()=>done({ok:false,unsupported:false,confirmed:false,sessionId:sid,reason:'İptal edildi.'}),{once:true});
      const send=obj=>{try{p.stdin.write(JSON.stringify(obj)+'\n')}catch{}};
      const parseLine=line=>{
        if(!line.trim())return;
        try{
          const m=JSON.parse(line);
          if(m.id===1&&m.result){
            send({jsonrpc:'2.0',method:'initialized'});
            send({jsonrpc:'2.0',id:2,method:'thread/resume',params:{threadId:sid}});
            return;
          }
          if(m.id===2){
            send({jsonrpc:'2.0',id:3,method:'thread/compact/start',params:{threadId:sid}});
            return;
          }
          if(m.id===3){
            if(m.error){failure=String(m.error.message||'Codex sıkıştırma hatası');done({ok:false,unsupported:false,confirmed:false,sessionId:sid,reason:failure});return}
            compactStarted=true;
            return;
          }
          if(compactStarted){
            const method=String(m.method||'');
            const itemType=String(m.params?.item?.type||'');
            if((method==='item/completed'&&(itemType==='contextCompaction'||itemType==='context_compaction'))||method==='thread/compacted'){
              confirmed=true;
              done({ok:true,unsupported:false,confirmed:true,sessionId:sid,reason:''});
              return;
            }
            if(method==='turn/completed'){
              if(m.params?.turn?.status==='failed'){
                failure=String(m.params?.turn?.error?.message||'Codex sıkıştırma başarısız.');
                done({ok:false,unsupported:false,confirmed:false,sessionId:sid,reason:failure});
              }else{
                confirmed=true;
                done({ok:true,unsupported:false,confirmed:true,sessionId:sid,reason:''});
              }
            }
          }
        }catch{}
      };
      p.stdout.on('data',d=>{buf+=d;const lines=buf.split(/\r?\n/);buf=lines.pop();lines.forEach(parseLine)});
      p.on('error',e=>done({ok:false,unsupported:false,confirmed:false,sessionId:sid,reason:e.message}));
      p.on('close',()=>{
        if(buf)parseLine(buf);
        done({ok:confirmed&&!failure,unsupported:false,confirmed,sessionId:sid,reason:confirmed&&!failure?'':(failure||'Codex sıkıştırma onayı dönmedi.')});
      });
      send({jsonrpc:'2.0',id:1,method:'initialize',params:{clientInfo:{name:'katman',title:'Katman',version:'1.0.0'},capabilities:{experimentalApi:true}}});
    });
  }
  return {ok:false,unsupported:true,confirmed:false,reason:'Desteklenmeyen motor.'};
}

module.exports={CONTEXT_USER_OFF,SUBAGENTS_OFF,LAZY_MCP_ON,TOOL_SEARCH_ON,supportsTeamMcp,cleanupStaleMcpFiles,writeEphemeralMcpConfig,filterCodeToolHooks,userClaudeHooks,computeSmartLeanDisabled,canRecoverContext,engines,FALLBACK_MODELS,agyModels,inspect,scanCapabilities,claudeQuota,codexQuota,geminiQuota,parseAgyUsage,call,resolveTool,clearConfigCache,claudeMcpServers,createTurnTracker,execute,stopHandshakes,killTree,isSafeToKillPid,buildChildCliEnv,decode,testResult,activityKind,invocation,config,openModels,parseClaudeLimits,observedQuota,recordObservedQuota,cliInfo,normalizeContextTelemetry,extractMarkdownTodos,applyClaudeTaskTools,bindClaudeTaskResults,COMPACTION_SUPPORT,compactSession};


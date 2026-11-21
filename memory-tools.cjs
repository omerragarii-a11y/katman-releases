const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile),mem=require('./memory.cjs');
const tools=['rtk','graft','codegraph','codebase-memory-mcp','graphify'];
const pkg={graft:'@nanonets/graft',codegraph:'@colbymchenry/codegraph'};
const repos={rtk:'rtk-ai/rtk','codebase-memory-mcp':'octacity-org/codebase-memory-mcp'};
const mcpServe={codegraph:['serve','--mcp'],graft:['mcp'],'codebase-memory-mcp':[]};
const INDEX_TIMEOUT=15*60*1000,INSTALL_TIMEOUT=10*60*1000,QUICK_TIMEOUT=60*1000;
const EXTS=process.platform==='win32'?['.exe','.cmd','.bat','.ps1']:[''];
const running=new Map();
let stateDir='';

// Tool state lives outside the memory index so tools work before "Hafızayı başlat".
function configure(o={}){stateDir=o.dir||''}
function stateFile(root){
 const dir=typeof stateDir==='function'?stateDir():stateDir;
 return dir?path.join(dir,'tools-'+crypto.createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0,24)+'.json'):'';
}
function readState(root){
 const f=stateFile(root);
 if(f&&fs.existsSync(f))try{return JSON.parse(fs.readFileSync(f,'utf8'))||{}}catch{}
 return {...(mem.read(root).plugins||{})}; // legacy location
}
function changeState(root,fn){
 const st=readState(root);fn(st);const f=stateFile(root);
 if(!f){mem.change(root,m=>{m.plugins=st});return st}
 fs.mkdirSync(path.dirname(f),{recursive:true});const tmp=f+'.'+crypto.randomUUID();
 fs.writeFileSync(tmp,JSON.stringify(st),{flag:'wx'});fs.renameSync(tmp,f);return st;
}
function patch(root,k,values){changeState(root,st=>{st[k]={...st[k],...values}})}

function knownDirs(env=process.env){
 const home=env.USERPROFILE||env.HOME||os.homedir(),app=env.APPDATA||path.join(home,'AppData','Roaming'),local=env.LOCALAPPDATA||path.join(home,'AppData','Local');
 const python=[path.join(app,'Python'),path.join(local,'Programs','Python')].flatMap(base=>{
  try{return fs.readdirSync(base).filter(d=>/^Python\d+/i.test(d)).map(d=>path.join(base,d,'Scripts'))}catch{return []}
 });
 return [path.join(home,'cbm'),path.join(home,'.npm-global'),path.join(home,'.npm-global','bin'),path.join(app,'npm'),path.join(home,'scoop','shims'),...python,path.join(home,'.local','bin')];
}
// PATH order wins; inside one folder .exe beats .cmd/.bat/.ps1. Relative PATH entries resolve against cwd.
function find(name,env=process.env){
 const raw=env.PATH??env.Path??'';
 const dirs=[...raw.split(path.delimiter).map(d=>d.trim().replace(/^"|"$/g,'')).filter(Boolean).map(d=>path.resolve(d)),...knownDirs(env)];
 for(const dir of [...new Set(dirs)])for(const ext of EXTS){
  const f=path.join(dir,name+ext);
  try{if(fs.statSync(f).isFile())return f}catch{}
 }
 return '';
}
function safe(base,...parts){let d=base;for(const p of parts){d=path.join(d,p);if(fs.existsSync(d)&&fs.lstatSync(d).isSymbolicLink())throw Error('Bağlantılı indeks yolu kullanılamaz.')}return d}
function folder(root,k){if(!tools.includes(k))throw Error('Bilinmeyen araç');return safe(mem.dir(root),'eklentiler',k)}
function localBinary(root,k){const base=folder(root,k);return pkg[k]?safe(base,'node_modules','.bin',k+'.cmd'):k==='graphify'?safe(base,'python','Scripts','graphify.exe'):safe(base,'bin',k+'.exe')}
function locate(root,k,env=process.env){
 const local=localBinary(root,k);if(fs.existsSync(local))return {source:'proje',path:local};
 const global=find(k,env);return global?{source:'global',path:global}:{source:null,path:''};
}
function binary(root,k){return locate(root,k).path}
function artifacts(root,key){
 const base=folder(root,key),mirror=safe(base,'kaynak');
 if(key==='graft')return {graph:safe(mirror,'graft','.graph','wiring.json'),report:safe(mirror,'graft','INDEX.md')};
 if(key==='graphify')return {graph:safe(mirror,'graphify-out','graph.json'),report:safe(mirror,'graphify-out','GRAPH_REPORT.md')};
 return {};
}

function parseVersion(text){const m=String(text||'').match(/\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.]+)?/);return m?m[0]:''}
function newer(a,b){
 const p=v=>String(v).split('-')[0].split('.').map(x=>parseInt(x,10)||0),x=p(a),y=p(b);
 for(let i=0;i<Math.max(x.length,y.length);i++)if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0);
 return false;
}
function updateCommand(k,loc){
 if(pkg[k])return 'npm install -g '+pkg[k]+'@latest';
 if(k==='graphify')return 'pip install -U graphifyy';
 if(k==='rtk'&&/scoop/i.test(loc.path||''))return 'scoop update rtk';
 return 'https://github.com/'+repos[k]+'/releases/latest';
}
function mcpCommands(k,loc){
 if(!mcpServe[k]||!loc.path)return [];
 const exe=loc.source==='proje'?'"'+loc.path+'"':k,cmd=[exe,...mcpServe[k]].join(' ');
 return [{cli:'Claude Code',command:'claude mcp add '+k+' -- '+cmd},{cli:'Codex',command:'codex mcp add '+k+' -- '+cmd},{cli:'Antigravity',command:'agy mcp add '+k+' '+cmd}];
}

function guide(root){
 return list(root).filter(t=>t.linked&&t.available).map(t=>{
  const artifact=artifacts(root,t.id);
  if(t.hasGraph)return t.id+': start with '+path.relative(root,artifact.report)+'; graph JSON: '+t.artifact;
  if(t.id==='rtk')return 'RTK: for supported read-only terminal commands, prefix the command with the detected executable '+JSON.stringify(t.path);
  return t.id+': '+t.dir+(t.last?' (indexed)':' (awaiting first index)');
 });
}
function list(root){
 const st=readState(root);
 return tools.map(id=>{
  const files=artifacts(root,id),dir=folder(root,id),loc=locate(root,id),s=st[id]||{},job=running.get(root+'|'+id);
  const version=s.path===loc.path?s.version||'':'';
  return {id,available:!!loc.path,source:loc.source,path:loc.path,version,latest:s.latest||'',checkedAt:s.checkedAt||0,
   update:!!(version&&s.latest&&newer(s.latest,version)),updateCommand:loc.source==='global'?updateCommand(id,loc):'',mcp:mcpCommands(id,loc),
   linked:!!s.linked,last:s.last||0,error:s.error||'',dir:path.relative(root,dir),
   artifact:files.graph&&path.relative(root,files.graph),hasGraph:!!(files.graph&&fs.existsSync(files.graph)),
   busy:job?.kind||'',stage:job?.stage||''};
 });
}
function state(root){return readState(root)}
function graphData(root,key){
 const {graph,report}=artifacts(root,key);
 if(!readState(root)[key]?.linked||!graph||!fs.existsSync(graph))throw Error('Önce kod grafiğini indeksle.');
 if(fs.statSync(graph).size>64e6)throw Error('Grafiğin boyutu yerel görüntüleme sınırını aşıyor.');
 const data=JSON.parse(fs.readFileSync(graph,'utf8')),rawNodes=data.nodes||[],rawLinks=data.edges||data.links||[];
 const nodes=rawNodes.filter(n=>n.id!=null).map(n=>({id:String(n.id),title:String(n.label||n.name||n.id),group:String(n.community??n.kind??n.type??'Kod'),path:String(n.source_file||n.path||'')}));
 const edges=rawLinks.filter(e=>e.source!=null&&e.target!=null).map(e=>[String(e.source),String(e.target)]);
 const degree=new Map();for(const [a,b] of edges){degree.set(a,(degree.get(a)||0)+1);degree.set(b,(degree.get(b)||0)+1)}
 const subset=nodes.sort((a,b)=>(degree.get(b.id)||0)-(degree.get(a.id)||0)).slice(0,360),ids=new Set(subset.map(n=>n.id));
 return {nodes:subset,edges:edges.filter(([a,b])=>ids.has(a)&&ids.has(b)).slice(0,1800),totalNodes:nodes.length,totalEdges:edges.length,
  report:report&&fs.existsSync(report)&&fs.statSync(report).size<10e6?fs.readFileSync(report,'utf8').slice(0,38000):''};
}

// Runs a tool; .cmd/.bat/.ps1 go through PowerShell. Abort kills the whole process tree.
function invoke(file,args,cwd,env={},{timeout=INDEX_TIMEOUT,signal}={}){
 let cmd=file,argv=args;
 if(/\.(cmd|bat|ps1)$/i.test(file)){
  const q=v=>"'"+String(v).replaceAll("'","''")+"'";
  cmd='powershell.exe';argv=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command','& '+[file,...args].map(q).join(' ')+'; exit $LASTEXITCODE'];
 }
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(Error('İşlem iptal edildi.'));
  const stop=()=>{if(process.platform==='win32'&&child.pid)execFile('taskkill',['/pid',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});else child.kill()};
  const child=execFile(cmd,argv,{cwd,env:{...process.env,...env},timeout,maxBuffer:8e6,windowsHide:true},(err,stdout,stderr)=>{
   signal?.removeEventListener('abort',stop);
   if(signal?.aborted)return reject(Error('İşlem iptal edildi.'));
   if(err){if(err.killed&&err.signal)err.message='Zaman aşımı: işlem '+Math.round(timeout/60000)+' dk içinde bitmedi.';err.stdout=stdout;err.stderr=stderr;return reject(err)}
   resolve({stdout,stderr});
  });
  signal?.addEventListener('abort',stop,{once:true});
 });
}
// One job per tool at a time: a second click returns the running promise instead of starting again.
function exclusive(root,k,kind,work){
 const key=root+'|'+k,current=running.get(key);
 if(current){if(current.kind===kind)return current.promise;throw Error('Araç meşgul: '+(current.kind==='index'?'indeksleniyor':'kuruluyor')+'.')}
 const job={kind,stage:'',ctrl:new AbortController()};
 job.promise=(async()=>work(job))().finally(()=>running.delete(key));
 running.set(key,job);return job.promise;
}
function cancel(root,k){const job=running.get(root+'|'+k);if(!job)return false;job.ctrl.abort();return true}

async function version(root,k){
 const loc=locate(root,k);if(!loc.path)return '';
 if(k==='graphify'){
  const py=loc.source==='proje'?safe(folder(root,k),'python','Scripts','python.exe'):find('python');if(!py)return '';
  const {stdout}=await invoke(py,['-m','pip','show','graphifyy'],root,{},{timeout:QUICK_TIMEOUT});
  return parseVersion((stdout.match(/^Version:\s*(.+)$/m)||[])[1]);
 }
 const {stdout,stderr}=await invoke(loc.path,['--version'],root,{},{timeout:QUICK_TIMEOUT});
 return parseVersion(stdout||stderr);
}
// Versions are cached per executable path; force re-reads them.
async function detect(root,only,force=false){
 for(const k of only?[only]:tools){
  const loc=locate(root,k),s=readState(root)[k]||{};
  if(!loc.path||(!force&&s.path===loc.path&&s.version))continue;
  let v='';try{v=await version(root,k)}catch{}
  patch(root,k,{path:loc.path,source:loc.source,version:v});
 }
 return list(root);
}
async function latest(k){
 if(pkg[k]){const {stdout}=await invoke(find('npm')||'npm.cmd',['view',pkg[k],'version'],os.tmpdir(),{},{timeout:QUICK_TIMEOUT});return parseVersion(stdout)}
 if(k==='graphify'){
  const py=find('python');if(!py)throw Error('Sürüm kontrolü için Python gerekli.');
  const {stdout}=await invoke(py,['-m','pip','index','versions','graphifyy'],os.tmpdir(),{},{timeout:QUICK_TIMEOUT});
  return parseVersion((stdout.match(/graphifyy\s*\(([^)]+)\)/)||[])[1]||stdout);
 }
 const r=await fetch('https://api.github.com/repos/'+repos[k]+'/releases/latest',{signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('Sürüm kataloğu alınamadı: '+r.status);
 return parseVersion((await r.json()).tag_name);
}
async function checkUpdate(root,k){
 if(!tools.includes(k))throw Error('Bilinmeyen araç');
 await detect(root,k,true);const value=await latest(k);
 if(!value)throw Error('Son sürüm okunamadı.');
 patch(root,k,{latest:value,checkedAt:Date.now()});return list(root).find(t=>t.id===k);
}

async function installFromGithub(dest,k,signal){
 const name=k==='rtk'?'rtk-x86_64-pc-windows-msvc.zip':'codebase-memory-mcp-windows-amd64.zip';
 const release=await fetch('https://api.github.com/repos/'+repos[k]+'/releases/latest',{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});if(!release.ok)throw Error('Sürüm kataloğu alınamadı: '+release.status);
 const asset=(await release.json()).assets.find(a=>a.name===name);if(!asset?.digest?.startsWith('sha256:'))throw Error('Doğrulanabilir Windows paketi bulunamadı.');
 const download=await fetch(asset.browser_download_url,{signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});if(!download.ok)throw Error('Paket indirilemedi.');const bytes=Buffer.from(await download.arrayBuffer());
 if('sha256:'+crypto.createHash('sha256').update(bytes).digest('hex')!==asset.digest)throw Error('Paket özeti eşleşmedi.');
 const archive=path.join(dest,crypto.randomUUID()+'.zip'),binDir=safe(dest,'bin');fs.mkdirSync(binDir,{recursive:true});fs.writeFileSync(archive,bytes,{flag:'wx'});
 const out=safe(binDir,k+'.exe'),tmp=out+'.'+crypto.randomUUID();try{await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',
 'Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::OpenRead($env:KATMAN_ZIP);try{$entry=$zip.Entries|Where-Object Name -eq $env:KATMAN_BIN|Select-Object -First 1;if(!$entry){throw "Eksik program"};[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$env:KATMAN_OUT)}finally{$zip.Dispose()}'],{windowsHide:true,env:{...process.env,KATMAN_ZIP:archive,KATMAN_BIN:k+'.exe',KATMAN_OUT:tmp}});fs.renameSync(tmp,out)}finally{fs.rmSync(archive,{force:true});fs.rmSync(tmp,{force:true})}
}
async function installLocal(dest,k,job){
 const opt={timeout:INSTALL_TIMEOUT,signal:job.ctrl.signal};
 if(pkg[k]){job.stage='npm paketi kuruluyor';return invoke(find('npm')||'npm.cmd',['install','--prefix',dest,'--no-audit','--no-fund',pkg[k]+'@latest'],dest,{},opt)}
 if(k==='graphify'){
  const python=find('python');if(!python)throw Error('Graphify kurulumu için Python gerekli.');
  job.stage='Python ortamı hazırlanıyor';await invoke(python,['-m','venv',safe(dest,'python')],dest,{},opt);
  job.stage='graphifyy kuruluyor';return invoke(safe(dest,'python','Scripts','python.exe'),['-m','pip','install','-U','graphifyy'],dest,{},opt);
 }
 job.stage='GitHub sürümü indiriliyor';return installFromGithub(dest,k,job.ctrl.signal);
}
// A global install is only linked: Katman never copies, installs over or updates global tools.
function install(root,k,{force=false}={}){
 if(!tools.includes(k))throw Error('Bilinmeyen araç');
 return exclusive(root,k,'install',async job=>{
  const loc=locate(root,k);
  if(force&&loc.source==='global')throw Error('Global kurulum Katman tarafından güncellenmez. Gösterilen komutu kullan.');
  if(!loc.path||force){const dest=folder(root,k);fs.mkdirSync(dest,{recursive:true});await installLocal(dest,k,job)}
  patch(root,k,{linked:true,error:''});
  job.stage='sürüm okunuyor';await detect(root,k,true);return list(root);
 }).catch(e=>{patch(root,k,{error:String(e.message).slice(-600)});throw e});
}
function update(root,k){return install(root,k,{force:true})}

const SKIP=['Katman Office','node_modules','dist','build','target','vendor','graft','graphify-out','__pycache__','venv'];
const SOURCE=/\.(js|jsx|ts|tsx|cjs|mjs|py|go|rs|java|kt|swift|cs|cpp|c|h|rb|php|vue)$/i;
async function mirrorSources(root,mirror,manifest,job){
 const previous=fs.existsSync(manifest)?JSON.parse(fs.readFileSync(manifest)):[],current=[];
 async function sync(dir,parts){for(const e of await fs.promises.readdir(dir,{withFileTypes:true})){
  if(job.ctrl.signal.aborted)throw Error('İşlem iptal edildi.');
  if(e.isSymbolicLink()||e.name.startsWith('.')||SKIP.includes(e.name))continue;
  const src=path.join(dir,e.name),keys=[...parts,e.name];
  if(e.isDirectory()){await sync(src,keys);continue}
  if(!e.isFile()||!SOURCE.test(e.name))continue;
  const stat=await fs.promises.stat(src);if(stat.size>1500000)continue;if(current.length>=25000)throw Error('25.000 kaynak dosyası sınırı aşıldı.');
  const to=safe(mirror,...keys);current.push(keys.join('/'));fs.mkdirSync(path.dirname(to),{recursive:true});await fs.promises.copyFile(src,to);
  job.stage='kaynak kopyalanıyor ('+current.length+' dosya)';
 }}
 await sync(root,[]);
 for(const rel of previous)if(typeof rel==='string'&&!rel.split('/').some(v=>!v||v==='..'||/[\\:]/.test(v))&&!current.includes(rel)){const f=safe(mirror,...rel.split('/'));if(fs.existsSync(f))fs.unlinkSync(f)}
 fs.writeFileSync(manifest,JSON.stringify(current));if(!current.length)throw Error('İndekslenecek kaynak bulunamadı.');
 return current.length;
}
function index(root,k){
 if(k==='rtk')throw Error('RTK komut çıktısını sıkıştırır ve indeks oluşturmaz.');
 if(!tools.includes(k))throw Error('Bilinmeyen araç');
 return exclusive(root,k,'index',async job=>{
  const dest=folder(root,k),bin=binary(root,k);if(!bin||!readState(root)[k]?.linked)throw Error('Önce aracı bağla.');
  fs.mkdirSync(dest,{recursive:true});const env={CBM_CACHE_DIR:safe(dest,'db'),CBM_ALLOWED_ROOT:root,GRAFT_TELEMETRY:'0'},opt={timeout:INDEX_TIMEOUT,signal:job.ctrl.signal};
  if(k==='codebase-memory-mcp'){
   job.stage='depo indeksleniyor';
   const output=await invoke(bin,['cli','index_repository',JSON.stringify({repo_path:root})],dest,env,opt);
   const result=JSON.parse(output.stdout);if(result.error||result.isError)throw Error(String(result.error?.message||result.error||'İndeks komutu başarısız.'));
  }else{
   const mirror=safe(dest,'kaynak');fs.mkdirSync(mirror,{recursive:true});
   const count=await mirrorSources(root,mirror,safe(dest,'files.json'),job);
   job.stage=count+' dosya indeksleniyor';const fresh=!fs.existsSync(path.join(mirror,'.codegraph'));
   await invoke(bin,k==='graft'?['build','.','--no-gitignore','--no-ignore']:k==='codegraph'?(fresh?['init','-y','.']:['sync','.']):['update','.'],mirror,env,opt);
  }
  const output=artifacts(root,k).graph;if(output&&!fs.existsSync(output))throw Error('Araç tamamlandı ancak graf dosyası bulunamadı.');
  patch(root,k,{last:Date.now(),error:''});return list(root);
 }).catch(e=>{patch(root,k,{error:String(e.message).slice(-600)});throw e});
}
function unlink(root,k){changeState(root,st=>{if(st[k])st[k]={...st[k],linked:false}})}
module.exports={list,install,update,index,cancel,detect,checkUpdate,unlink,state,configure,pkg,tools,graphData,folder,binary,locate,find,guide,parseVersion,newer,updateCommand,mcpCommands,exclusive,invoke};

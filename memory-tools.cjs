const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile),mem=require('./memory.cjs');
const tools=['rtk','graft','codegraph','codebase-memory-mcp','graphify'];
const pkg={graft:'@nanonets/graft',codegraph:'@colbymchenry/codegraph'};
const running=new Map();
function find(name){for(const dir of (process.env.PATH||'').split(';'))if(path.isAbsolute(dir))for(const ext of ['.exe','.cmd']){const f=path.join(dir,name+ext);if(fs.existsSync(f))return f}return ''}
function safe(base,...parts){let d=base;for(const p of parts){d=path.join(d,p);if(fs.existsSync(d)&&fs.lstatSync(d).isSymbolicLink())throw Error('Bağlantılı indeks yolu kullanılamaz.')}return d}
function folder(root,k){if(!tools.includes(k))throw Error('Bilinmeyen araç');return safe(mem.dir(root),'eklentiler',k)}
function binary(root,k){const base=folder(root,k),local=pkg[k]?safe(base,'node_modules','.bin',k+'.cmd'):k==='graphify'?safe(base,'python','Scripts','graphify.exe'):safe(base,'bin',k+'.exe');return fs.existsSync(local)?local:find(k)}
function artifacts(root,key){
 const base=folder(root,key),mirror=safe(base,'kaynak');
 if(key==='graft')return {graph:safe(mirror,'graft','.graph','wiring.json'),report:safe(mirror,'graft','INDEX.md')};
 if(key==='graphify')return {graph:safe(mirror,'graphify-out','graph.json'),report:safe(mirror,'graphify-out','GRAPH_REPORT.md')};
 return {};
}
function guide(root){
 return list(root).filter(t=>t.linked&&t.available).map(t=>{
  const artifact=artifacts(root,t.id);
  if(t.hasGraph)return t.id+': start with '+path.relative(root,artifact.report)+'; graph JSON: '+t.artifact;
  if(t.id==='rtk')return 'RTK: for supported read-only terminal commands, prefix the command with the detected executable '+JSON.stringify(binary(root,t.id));
  return t.id+': '+t.dir+(t.last?' (indexed)':' (awaiting first index)');
 });
}
function list(root){
 const {plugins}=mem.read(root);
 return tools.map(id=>{
  const files=artifacts(root,id),dir=folder(root,id);
  return {id,available:!!binary(root,id),linked:false,...plugins[id],dir:path.relative(root,dir),
    artifact:files.graph&&path.relative(root,files.graph),hasGraph:!!(files.graph&&fs.existsSync(files.graph)),busy:running.has(root+id)};
 });
}
function graphData(root,key){
 const {graph,report}=artifacts(root,key);
 if(!mem.read(root).plugins[key]?.linked||!graph||!fs.existsSync(graph))throw Error('Önce kod grafiğini indeksle.');
 if(fs.statSync(graph).size>64e6)throw Error('Grafiğin boyutu yerel görüntüleme sınırını aşıyor.');
 const data=JSON.parse(fs.readFileSync(graph,'utf8')),rawNodes=data.nodes||[],rawLinks=data.edges||data.links||[];
 const nodes=rawNodes.filter(n=>n.id!=null).map(n=>({id:String(n.id),title:String(n.label||n.name||n.id),group:String(n.community??n.kind??n.type??'Kod'),path:String(n.source_file||n.path||'')}));
 const edges=rawLinks.filter(e=>e.source!=null&&e.target!=null).map(e=>[String(e.source),String(e.target)]);
 const degree=new Map();for(const [a,b] of edges){degree.set(a,(degree.get(a)||0)+1);degree.set(b,(degree.get(b)||0)+1)}
 const subset=nodes.sort((a,b)=>(degree.get(b.id)||0)-(degree.get(a.id)||0)).slice(0,360),ids=new Set(subset.map(n=>n.id));
 return {nodes:subset,edges:edges.filter(([a,b])=>ids.has(a)&&ids.has(b)).slice(0,1800),totalNodes:nodes.length,totalEdges:edges.length,
  report:report&&fs.existsSync(report)&&fs.statSync(report).size<10e6?fs.readFileSync(report,'utf8').slice(0,38000):''};
}
async function invoke(file,args,cwd,env={}){
 const options={cwd,env:{...process.env,...env},timeout:180000,maxBuffer:8e6,windowsHide:true};
 if(file.endsWith('.cmd')){const q=v=>"'"+v.replaceAll("'","''")+"'";return run('powershell.exe',['-NoProfile','-NonInteractive','-Command','& '+[file,...args].map(q).join(' ')+'; exit $LASTEXITCODE'],options)}
 return run(file,args,options);
}
async function install(root,k){
 const dest=folder(root,k);fs.mkdirSync(dest,{recursive:true});
 if(!binary(root,k)){if(pkg[k])await invoke(find('npm')||'npm.cmd',['install','--prefix',dest,'--no-audit','--no-fund',pkg[k]],dest);
 else if(k==='graphify'){const python=find('python');if(!python)throw Error('Graphify kurulumu için Python gerekli.');await invoke(python,['-m','venv',safe(dest,'python')],dest);await invoke(safe(dest,'python','Scripts','python.exe'),['-m','pip','install','graphifyy'],dest)}
 else{
 const repo=k==='rtk'?'rtk-ai/rtk':'octacity-org/codebase-memory-mcp';
 const name=k==='rtk'?'rtk-x86_64-pc-windows-msvc.zip':'codebase-memory-mcp-windows-amd64.zip';
 const release=await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{signal:AbortSignal.timeout(20000)});if(!release.ok)throw Error('Sürüm kataloğu alınamadı: '+release.status);
 const asset=(await release.json()).assets.find(a=>a.name===name);if(!asset?.digest?.startsWith('sha256:'))throw Error('Doğrulanabilir Windows paketi bulunamadı.');
 const download=await fetch(asset.browser_download_url,{signal:AbortSignal.timeout(120000)});if(!download.ok)throw Error('Paket indirilemedi.');const bytes=Buffer.from(await download.arrayBuffer());
 if('sha256:'+crypto.createHash('sha256').update(bytes).digest('hex')!==asset.digest)throw Error('Paket özeti eşleşmedi.');
 const archive=path.join(dest,crypto.randomUUID()+'.zip'),binDir=safe(dest,'bin');fs.mkdirSync(binDir,{recursive:true});fs.writeFileSync(archive,bytes,{flag:'wx'});
 const out=safe(binDir,k+'.exe'),tmp=out+'.'+crypto.randomUUID();try{await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',
 'Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::OpenRead($env:KATMAN_ZIP);try{$entry=$zip.Entries|Where-Object Name -eq $env:KATMAN_BIN|Select-Object -First 1;if(!$entry){throw "Eksik program"};[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$env:KATMAN_OUT)}finally{$zip.Dispose()}'],{windowsHide:true,env:{...process.env,KATMAN_ZIP:archive,KATMAN_BIN:k+'.exe',KATMAN_OUT:tmp}});fs.renameSync(tmp,out)}finally{fs.rmSync(archive,{force:true});fs.rmSync(tmp,{force:true})}
 }}
 mem.change(root,m=>{m.plugins[k]={...m.plugins[k],linked:true}});return list(root)
}
async function index(root,k){
 if(k==='rtk')throw Error('RTK komut çıktısını sıkıştırır ve indeks oluşturmaz.');
 if(running.has(root+k))return running.get(root+k);
 const job=(async()=>{const dest=folder(root,k),bin=binary(root,k);if(!bin||!mem.read(root).plugins[k]?.linked)throw Error('Önce aracı bağla.');
 fs.mkdirSync(dest,{recursive:true});const opts={CBM_CACHE_DIR:safe(dest,'db'),CBM_ALLOWED_ROOT:root,GRAFT_TELEMETRY:'0'};
 if(k==='codebase-memory-mcp'){
   const output=await invoke(bin,['cli','index_repository',JSON.stringify({repo_path:root})],dest,opts);
   const result=JSON.parse(output.stdout);if(result.error||result.isError)throw Error(String(result.error?.message||result.error||'İndeks komutu başarısız.'));
 }
 else{
 const mirror=safe(dest,'kaynak'),manifest=safe(dest,'files.json');fs.mkdirSync(mirror,{recursive:true});
 const previous=fs.existsSync(manifest)?JSON.parse(fs.readFileSync(manifest)):[],current=[];
 async function sync(dir,parts){for(const e of await fs.promises.readdir(dir,{withFileTypes:true})){if(e.isSymbolicLink()||e.name.startsWith('.')||['Katman Office','node_modules','dist','build','target','vendor','graft','graphify-out','__pycache__','venv'].includes(e.name))continue;
 const src=path.join(dir,e.name),keys=[...parts,e.name];
 if(e.isDirectory()){await sync(src,keys);continue}
 if(!e.isFile()||!/\.(js|jsx|ts|tsx|cjs|mjs|py|go|rs|java|kt|swift|cs|cpp|c|h|rb|php|vue)$/i.test(e.name))continue;
 const stat=await fs.promises.stat(src);if(stat.size>1500000)continue;if(current.length>=25000)throw Error('25.000 kaynak dosyası sınırı aşıldı.');
 const to=safe(mirror,...keys);current.push(keys.join('/'));fs.mkdirSync(path.dirname(to),{recursive:true});await fs.promises.copyFile(src,to);
 }}
 await sync(root,[]);for(const rel of previous)if(typeof rel==='string'&&!rel.split('/').some(v=>!v||v==='..'||/[\\:]/.test(v))&&!current.includes(rel)){const f=safe(mirror,...rel.split('/'));if(fs.existsSync(f))fs.unlinkSync(f)}
 fs.writeFileSync(manifest,JSON.stringify(current));if(!current.length)throw Error('İndekslenecek kaynak bulunamadı.');
 await invoke(bin,k==='graft'?['build','.','--no-gitignore','--no-ignore']:k==='codegraph'?[fs.existsSync(path.join(mirror,'.codegraph'))?'sync':'init',...(fs.existsSync(path.join(mirror,'.codegraph'))?[]:['-y']),'.']:['update','.'],mirror,opts);
 }
 const output=artifacts(root,k).graph;if(output&&!fs.existsSync(output))throw Error('Araç tamamlandı ancak graf dosyası bulunamadı.');
 mem.change(root,m=>{m.plugins[k]={...m.plugins[k],last:Date.now(),error:''}});
 })().catch(e=>{mem.change(root,m=>{m.plugins[k]={...m.plugins[k],error:String(e.message).slice(-600)}});throw e}).finally(()=>running.delete(root+k));running.set(root+k,job);return job;
}
module.exports={list,install,index,pkg,tools,graphData,folder,binary,guide};


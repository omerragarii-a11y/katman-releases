const {app,BrowserWindow,ipcMain,dialog,Notification,shell,Menu,clipboard,Tray}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {Office,fresh,palette}=require('./office.cjs');
const {engines,inspect,call,resolveTool,observedQuota}=require('./engine.cjs');
if(process.env.KATMAN_PROFILE)app.setPath('userData',path.resolve(process.env.KATMAN_PROFILE));
let win,tray,quitting=false,updateTimer,office,engineData={},scan,saveTimer,sendTimer,documentFile,preferences,lastScan=0;
const terminals=new Map();
function showWindow(){if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus()}
if(!app.requestSingleInstanceLock()){app.exit(0);return}
app.on('second-instance',()=>{showWindow()});
const memory=require('./memory.cjs'),memoryTools=require('./memory-tools.cjs');
const root=()=>office.s.project;
const snapshot=()=>({...office.s,projects:preferences.projects,busy:Object.fromEntries(office.busy),running:[...office.runs.keys()],engines:Object.fromEntries(Object.entries(engineData).map(([id,e])=>[id,{...e,quota:{...e.quota,...observedQuota(id)}}])),scanning:!!scan,terminals:[...terminals.values()].map(({id,label,closed,startedAt,exitCode})=>({id,label,closed,startedAt,exitCode}))});
const emit=(channel,data)=>{if(win&&!win.isDestroyed())win.webContents.send(channel,data)};
function savePreferences(){
  const file=path.join(app.getPath('userData'),'preferences.json'),tmp=file+'.'+randomUUID();
  try{fs.writeFileSync(tmp,JSON.stringify(preferences),{flag:'wx'});fs.renameSync(tmp,file)}
  finally{fs.rmSync(tmp,{force:true})}
}
function shared(){return preferences.sharedProfiles||={agents:[],teams:[],roles:[]}}
function projectDocument(folder){
 const key=require('node:crypto').createHash('sha256').update(folder).digest('hex').slice(0,24);
 return path.join(app.getPath('userData'),'office-'+key+'.json');
}
function removeAgentReferences(state,ids){
  for(const a of state.agents)if(a.handoffs)a.handoffs=a.handoffs.filter(id=>!ids.has(id));
  for(const t of state.teams){
    t.members=t.members.filter(id=>!ids.has(id));t.paused=t.paused?.filter(id=>!ids.has(id))||[];
    for(const id of ids)if(t.roleOverrides)delete t.roleOverrides[id];
  }
}
function removeTeam(state,id){
  if(office.runs.size&&state.tasks.some(t=>t.target===id&&office.runs.has(t.id)))throw Error('Takım çalışıyor. Silmeden önce görevi durdur.');
  state.teams=state.teams.filter(t=>t.id!==id);
  shared().teams=shared().teams.filter(t=>t.id!==id);
}
function otherProjectLeadership(id){
  const found=[];
  for(const project of preferences.projects){
    if(project.folder===root())continue;
    const file=projectDocument(project.folder);
    if(!fs.existsSync(file))continue;
    const saved=JSON.parse(fs.readFileSync(file,'utf8'));
    for(const team of saved.teams||[])if(team.scope!=='global'&&team.lead===id)found.push(project.name+' / '+team.name);
  }
  return found;
}
function shareRole(s,id){
  const role=s.roles.find(r=>r.id===id);if(role)upsert(shared().roles,role);
}
function save(){
  clearTimeout(saveTimer);saveTimer=null;if(!office)return;
  const {agents,teams,roles,...rest}=office.s,library=shared();
  const local={...rest,agents:agents.filter(a=>a.scope!=='global'),teams:teams.filter(t=>t.scope!=='global'),roles:roles.filter(r=>!library.roles.some(g=>g.id===r.id))};
  const tmp=documentFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(local));fs.renameSync(tmp,documentFile);
}
function mergeShared(state){
  const library=shared();
  const removed=new Set(library.removedAgents||[]);
  state.agents=state.agents.filter(a=>!removed.has(a.id));
  removeAgentReferences(state,removed);
  for(const role of library.roles)upsert(state.roles,structuredClone(role));
  for(const agent of library.agents)upsert(state.agents,{...structuredClone(agent),floor:Math.min(agent.floor||1,state.floors.length)});
  for(const team of library.teams)upsert(state.teams,{...structuredClone(team),floor:Math.min(team.floor||1,state.floors.length)});
}
function shareAgent(s,agent){
  if(agent.scope==='global'){shareRole(s,agent.role);upsert(shared().agents,structuredClone(agent))}
  else shared().agents=shared().agents.filter(a=>a.id!==agent.id);
}
function shareTeam(s,team){
  if(team.scope==='global'){
    for(const agent of s.agents.filter(a=>team.members.includes(a.id))){agent.scope='global';shareAgent(s,agent)}
    for(const role of Object.values(team.roleOverrides))shareRole(s,role);
    upsert(shared().teams,structuredClone(team));
  }else shared().teams=shared().teams.filter(t=>t.id!==team.id);
}
function teamLimits(value={}){
  const integer=(n,min,max,fallback)=>Number.isInteger(Number(n))&&Number(n)>=min&&Number(n)<=max?Number(n):fallback;
  return {steps:integer(value.steps,1,30,12),turns:integer(value.turns,1,300,null),
    reviews:integer(value.reviews,0,10,2),parallel:value.parallel!==false,cost:Number(value.cost)>0&&Number(value.cost)<=1000?Number(value.cost):null};
}
function changed(){if(!saveTimer)saveTimer=setTimeout(save,350);if(!sendTimer)sendTimer=setTimeout(()=>{sendTimer=null;emit('state',snapshot())},100)}
function setProject(folder){
  const base=app.getPath('userData');
  const f=projectDocument(folder);let s;
  if(fs.existsSync(f)){s=JSON.parse(fs.readFileSync(f,'utf8'));for(const task of s.tasks)if(['Yapılıyor','Kontrol'].includes(task.status)&&task.active){task.status='Beklemede';task.active=false;task.error='Önceki oturum kapandı.'}for(const d of s.decisions)if(['Yanıt bekleniyor','Onay bekliyor'].includes(d.status))d.status='Oturum kapandı'}else{
    s=fresh(folder,{empty:true});s.setup=!!preferences.setup;
  }
  if(office)save();mergeShared(s);documentFile=f;office=new Office(s,changed);watchLiveDiff(office);preferences.folder=folder;
  preferences.projects||=[{id:randomUUID(),name:path.basename(folder),description:'',folder,operations:[]}];
  savePreferences();changed();
}
async function refresh(refreshModels=false){
  if(scan)return scan;
  const project=root();lastScan=Date.now();const pending=Promise.all(Object.keys(engines).map(async k=>{
    try{const data=await inspect(k,project,{refreshModels});if(project===root()){data.availableUpdate=engineData[k]?.version===data.version?engineData[k]?.availableUpdate:undefined;engineData[k]=data;void checkEngineUpdate(k,data)}}
    catch(e){if(project===root())engineData[k]={id:k,...engines[k],installed:false,error:e.message,models:[],skills:[],mcp:[],plugins:[]}}
    changed();
  }));scan=pending;changed();try{await pending}finally{if(scan===pending)scan=null;changed()}
}
async function checkEngineUpdate(key,data){
  const installed=/\b(\d+\.\d+\.\d+)(?:-[\w.]+)?/.exec(data.version||'')?.[1];
  if(!data.installed||!installed||!engines[key].pkg)return;
  try{
    const endpoint=new URL('/'+encodeURIComponent(engines[key].pkg)+'/latest',['https:','','registry.npmjs.org'].join('/'));
    const response=await fetch(endpoint,{signal:AbortSignal.timeout(8000)});
    if(!response.ok)return;
    const {version:latest}=await response.json();
    if(typeof latest!=='string'||!/^\d+\.\d+\.\d+$/.test(latest)||engineData[key]!==data)return;
    const current=installed.split('.').map(Number),remote=latest.split('.').map(Number);
    const difference=remote.findIndex((part,i)=>part!==current[i]);
    data.availableUpdate=difference!==-1&&remote[difference]>current[difference]?latest:undefined;
    changed();
  }catch{}
}
function endTerminal(){for(const t of terminals.values())if(!t.closed)try{t.p.kill()}catch{}terminals.clear()}
function makeTerminal(id='shell',label='PowerShell',command=''){
  const existing=terminals.get(id);if(existing&&!existing.closed)return existing;
  const pty=require('node-pty'),cmd=resolveTool('pwsh')?.file||'powershell.exe';
  const args=['-NoLogo','-NoProfile'];if(command)args.push('-Command',command);
  const p=pty.spawn(cmd,args,{cwd:root(),cols:100,rows:28,name:'xterm-256color',env:{...process.env,TERM:'xterm-256color'}});
  let complete;const finished=new Promise(resolve=>complete=resolve);const t={id,label,p,closed:false,finished,startedAt:Date.now(),output:''};p.onExit(complete);terminals.set(id,t);changed();
  const write=data=>{if(terminals.get(id)===t){if(id.startsWith('op-'))t.output=(t.output+data).slice(-64000);emit('terminal',{id,data})}};
  p.onData(write);p.onExit(async({exitCode})=>{if(terminals.get(id)!==t)return;t.closed=true;t.exitCode=exitCode;write('\r\n[Oturum kapandı · '+exitCode+']\r\n');changed();if(command&&!id.startsWith('op-')){if(scan)await scan;void refresh(true)}});
  return t;
}
const str=(v,n=20000)=>typeof v==='string'?v.trim().slice(0,n):'';
function required(v,n){const r=str(v,n);if(!r)throw Error('Gerekli alanı doldur.');return r}
function free(){if(office.runs.size)throw Error('Önce çalışan görevleri tamamla veya durdur.')}
function editable(id){if(id&&[...office.runs.values()].some(r=>r.ids.includes(id)))throw Error('Bu ajan çalışırken ayarları değiştirilemez.')}
function inside(rel){
  const dir=fs.realpathSync(root()),p=fs.realpathSync(path.resolve(dir,str(rel,4096)));
  const r=path.relative(dir,p);if(r==='..'||r.startsWith('..'+path.sep)||path.isAbsolute(r))throw Error('Proje dışı yol.');
  return p;
}
const git=(args,extra)=>call('git',args,{cwd:root(),...extra});
async function repo(){
  try{
    const [branch,raw,history,stash,upstream]=await Promise.all([git(['branch','--show-current']),git(['status','--porcelain=v1','-z','--untracked-files=all'],{encoding:'buffer'}),git(['log','-30','--format=%h%x09%ad%x09%s','--date=short']).catch(()=>''),git(['stash','list','--format=%gd%x09%s']).catch(()=>''),git(['rev-parse','--abbrev-ref','--symbolic-full-name','@{upstream}']).catch(()=>'')]);
    return {branch,files:parseStatus(raw),history,stash,upstream};
  }catch(e){return {noRepo:/not a git repository/i.test(String(e.stderr||e.message)),error:String(e.stderr||e.message).trim().slice(-1200),files:[]}}
}
function parseStatus(raw){const rows=String(raw).split('\0'),files=[];for(let i=0;i<rows.length;i++){const x=rows[i];if(!x)continue;files.push({code:x.slice(0,2),name:x.slice(3)});if(/[RC]/.test(x.slice(0,2)))i++}return files}
const LIVE_DIFF_DEBOUNCE_MS=1500;
function watchLiveDiff(target){
  let timer=null;
  target.onWrite=()=>{
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      const diff=await deliveryDiff(target.s.project).catch(()=>null);
      if(office!==target)return;
      target.s.liveDiff=diff?{time:Date.now(),...diff}:null;changed();
    },LIVE_DIFF_DEBOUNCE_MS);
  };
}
async function deliveryDiff(folder){
  const run=args=>call('git',args,{cwd:folder,encoding:'buffer',timeout:8000});
  const files=[];
  const tracked=await run(['diff','--no-ext-diff','--no-renames','--numstat','-z','HEAD','--']).catch(()=>null);
  const untracked=await run(['ls-files','--others','--exclude-standard','-z']).catch(()=>null);
  if(!untracked)return null;
  for(const row of (tracked||'').toString().split('\0')){
    const match=/^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);if(match)files.push({name:match[3],add:Number(match[1])||0,del:Number(match[2])||0,binary:match[1]==='-'});
  }
  const newFiles=untracked.toString().split('\0').filter(Boolean);
  for(const name of newFiles.slice(0,200)){
    const p=path.join(folder,name);let count=null;
    try{const stat=await fs.promises.lstat(p);if(stat.isFile()&&stat.size<512000){const b=await fs.promises.readFile(p);if(!b.includes(0))count=b.length?b.toString('utf8').split('\n').length-(b[b.length-1]===10?1:0):0}}catch{}
    files.push({name,add:count||0,del:0,binary:count===null});
  }
  return {count:files.length+Math.max(0,newFiles.length-200),add:files.reduce((n,f)=>n+f.add,0),del:files.reduce((n,f)=>n+f.del,0),files:files.slice(0,200),limited:newFiles.length>200||files.some(f=>f.binary)||!tracked};
}
const attachDir=()=>path.join(app.getPath('userData'),'attachments');
async function attachments(){
  const res=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections']});if(res.canceled)return [];
  return copyAttachments(res.filePaths);
}
async function copyAttachments(paths){
  if(!Array.isArray(paths)||!paths.length||paths.length>100)throw Error('Bir seferde 1–100 dosya seç.');
  const dir=attachDir();await fs.promises.mkdir(dir,{recursive:true});const copied=[];
  try{for(const file of paths){
    if(typeof file!=='string'||!path.isAbsolute(file))throw Error('Geçersiz dosya.');
    const stat=await fs.promises.stat(file);if(!stat.isFile())throw Error('Klasörleri + menüsünden ekle.');
    const name=path.basename(file),dst=path.join(dir,randomUUID()+'-'+name);copied.push({name,path:dst,size:stat.size});await fs.promises.copyFile(file,dst);
  }return copied}catch(error){await Promise.all(copied.map(f=>fs.promises.unlink(f.path).catch(()=>{})));throw error}
}
function preview(file){
  const stat=fs.statSync(file),ext=path.extname(file).toLowerCase();
  if(!stat.isFile())throw Error('Dosya seç.');
  const images={'.jpg':'jpeg','.jpeg':'jpeg','.png':'png','.webp':'webp','.gif':'gif'};
  if(images[ext]&&stat.size<=12*1024*1024)return {image:'data:image/'+images[ext]+';base64,'+fs.readFileSync(file).toString('base64')};
  if(stat.size>1024*1024)return {text:'Önizleme sınırı 1 MB. Dosya boyutu '+Math.ceil(stat.size/1024)+' KB.'};
  const b=fs.readFileSync(file);return {text:b.includes(0)?'İkili dosya · '+b.length+' bayt':b.toString('utf8')};
}
function runTask(task,target){
  if(!target)throw Error('Ajan veya takım seç.');
  const assigned=office.s.teams.find(t=>t.id===target);
  if(assigned?.workspace&&preferences.projects.find(x=>x.id===assigned.workspace)?.folder!==root())throw Error('Görevi başlatmak için önce takımın proje sohbetini aç.');
  const old=office;
  const result=office.start(task,target);task.active=true;changed();
  result.then(async()=>{task.active=false;changed();if(task.status!=='Bitti')return;
    const report=old.s.reports.findLast(r=>r.task===task.id);
    if(old===office&&Notification.isSupported())new Notification({title:'Katman · '+(old.s.agents.find(a=>a.id===target)?.name||old.s.teams.find(t=>t.id===target)?.name),body:task.title,silent:true}).show();
    if(report){memory.suggest(old.s.project,task,report.text,old.s.decisions);report.memoryPending=memory.read(old.s.project).notes.some(n=>n.task===task.id&&n.status==='pending');changed();for(const k of old.s.autoIndexes||[])void memoryTools.index(old.s.project,k).catch(()=>{});const diff=await deliveryDiff(old.s.project);if(diff&&office===old){report.diff=diff;changed()}}
  }).catch(err=>console.error('Teslim kaydı:',err.message));
}
const statuses=['Yapılacak','Yapılıyor','Kontrol','Bitti','Beklemede'];
async function action(op,p={}){
  const s=office.s;
  switch(op){
    case 'memoryMcp':{if(!memory.read(root()).active)throw Error('Hafızayı başlat.');s.memoryMcp||=[];const name=required(p.name,48);if(!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name))throw Error('Sunucu adı harf ile başlamalı.');if(p.remove)s.memoryMcp=s.memoryMcp.filter(x=>x.name!==name);else{const u=new URL(required(p.url,2048));if(u.protocol!=='https:'||u.username||u.password||u.search)throw Error('Kimlik bilgisi içermeyen bir HTTPS MCP adresi gir.');s.memoryMcp=s.memoryMcp.filter(x=>x.name!==name).concat({name,url:u.href})}memory.change(root,m=>{m.mcp=s.memoryMcp});changed();return}
    case 'memory':return memory.open(root());
    case 'memoryAction':{const m=memory.action(root(),p.op,p);for(const r of s.reports)r.memoryPending=m.notes.some(n=>n.task===r.task&&n.status==='pending');changed();return m}
    case 'memoryFolder':{
      const dir=p.id?memoryTools.folder(root(),p.id):memory.location(root());
      if(!fs.existsSync(dir))throw Error('Bu klasör henüz oluşmadı.');
      const error=await shell.openPath(dir);if(error)throw Error(error);return}
    case 'memoryGraph':return memoryTools.graphData(root(),p.id);
    case 'memoryPlugins':return memoryTools.list(root()).map(t=>({...t,auto:(s.autoIndexes||[]).includes(t.id)}));
    case 'memoryTool':{if(!memory.read(root()).active)throw Error('Önce hafızayı başlat.');const dir=root(),k=p.id;if(!memoryTools.tools.includes(k))throw Error('Geçersiz araç.');
      if(p.mode==='auto'){if(k==='rtk'||!memory.read(dir).plugins[k]?.linked)throw Error('İndeks aracı bağla.');s.autoIndexes=(s.autoIndexes||[]).filter(v=>v!==k);if(p.value)s.autoIndexes.push(k);changed();return}
      if(p.mode==='unlink'){s.autoIndexes=(s.autoIndexes||[]).filter(v=>v!==k);memory.change(dir,m=>{if(m.plugins[k])m.plugins[k].linked=false});changed();return}
      if(p.mode==='index')return memoryTools.index(dir,k);
      if(p.mode==='install')return memoryTools.install(dir,k);
      throw Error('Geçersiz eklenti işlemi.')
    }
    case 'session':{
      const target=required(p.target,90);
      if(!s.agents.some(a=>a.id===target)&&!s.teams.some(t=>t.id===target))throw Error('Sohbet hedefi bulunamadı.');
      if(p.mode==='new'){
        const entry={id:randomUUID(),target,name:required(p.name,80),pinned:false};
        s.sessions.push(entry);changed();return entry.id;
      }
      const id=typeof p.id==='string'?p.id:null;
      const stored=s.sessions.find(entry=>entry.id===id&&entry.target===target);
      const entry=stored||(id===''?{id:'',target,name:'Genel sohbet',pinned:false}:null);
      if(!entry)throw Error('Oturum bulunamadı.');
      if(p.mode==='rename'||p.mode==='pin'){
        if(p.mode==='rename')entry.name=required(p.name,80);
        else entry.pinned=!entry.pinned;
        if(!stored)s.sessions.push(entry);
      }else if(p.mode==='delete'){
        const owned=s.tasks.filter(task=>task.target===target&&(task.session||'')===id);
        if(owned.some(task=>office.runs.has(task.id)))throw Error('Oturumda görev çalışıyor.');
        const savedSessions=new Map(s.tasks.map(task=>[task.id,task.session||'']));
        s.messages=s.messages.filter(message=>message.target!==target||(message.session??savedSessions.get(message.task)??'')!==id);
        if(id===''){
          // Preserve board cards without carrying them into the fresh general chat.
          const detached=randomUUID();
          for(const task of owned)task.session=detached;
        }
        s.sessions=s.sessions.filter(session=>session!==stored);
        for(const key of Object.keys(s.nativeSessions)){
          const [owner,session]=JSON.parse(key);
          if(owner===target&&session===id)delete s.nativeSessions[key];
        }
      }else throw Error('Geçersiz oturum işlemi.');
      changed();return;
    }
    case 'projects':return preferences.projects;
    case 'pickFolder':{const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']});return r.canceled?null:fs.realpathSync(r.filePaths[0])}
    case 'detectOps':return require('./projects.cjs').detect(fs.realpathSync(required(p.folder,4096)));
    case 'saveProject':{
      const folder=fs.realpathSync(required(p.folder,4096));if(!fs.statSync(folder).isDirectory())throw Error('Klasör seç.');
      const entry=preferences.projects.find(x=>x.id===p.id);if(entry&&entry.folder!==folder&&entry.folder===root())throw Error('Açık projenin klasörünü değiştirmek için önce başka projeye geç.');
      if(preferences.projects.some(x=>x.id!==p.id&&x.folder.toLowerCase()===folder.toLowerCase()))throw Error('Bu klasör zaten ekli.');
      const ops=(p.operations||[]).map(v=>({id:v.id||randomUUID(),name:required(v.name,120),command:required(v.command,8192)}));
      if(entry?.folder===root()&&entry.operations.some(v=>{const t=terminals.get('op-'+v.id);return t&&!t.closed&&!ops.some(x=>x.id===v.id&&x.command===v.command)}))throw Error('Çalışan işlemi düzenlemeden veya kaldırmadan önce durdur.');
      upsert(preferences.projects,{id:entry?.id||randomUUID(),name:required(p.name,80),description:str(p.description,1200),folder,operations:ops});break}
    case 'openProject':case 'removeProject':{
      const item=preferences.projects.find(x=>x.id===p.id);if(!item)throw Error('Proje bulunamadı.');
      if(op==='openProject'||item.folder===root()){const next=op==='openProject'?item:preferences.projects.find(x=>x.id!==item.id&&fs.existsSync(x.folder))||{folder:path.join(app.getPath('userData'),'Stüdyo')};
        if(next.folder!==root()){free();if([...terminals.values()].some(t=>!t.closed&&t.id!=='shell'))throw Error('Proje değiştirmeden önce etkin terminal işlemini bitir.');const dir=fs.realpathSync(next.folder);endTerminal();setProject(dir);if(scan)await scan;void refresh()}}
      if(op==='removeProject')preferences.projects=preferences.projects.filter(x=>x.id!==item.id);break}
    case 'openTeamProject':{
      const team=s.teams.find(t=>t.id===p.id);
      if(!team?.workspace)return snapshot();
      const project=preferences.projects.find(x=>x.id===team.workspace);
      if(!project)throw Error('Takıma atanmış proje kaldırılmış. Takım ayarlarından yeni proje seç.');
      if(project.folder===root())return snapshot();
      free();
      if([...terminals.values()].some(t=>!t.closed&&t.id!=='shell'))throw Error('Proje değiştirmeden önce etkin terminal işlemini bitir.');
      const folder=fs.realpathSync(project.folder);
      const agents=s.agents.filter(a=>team.members.includes(a.id));
      const roleIds=new Set([...agents.map(a=>a.role),...Object.values(team.roleOverrides||{})]);
      const roles=s.roles.filter(r=>roleIds.has(r.id));
      endTerminal();setProject(folder);
      const destination=office.s;
      for(const role of roles)if(!destination.roles.some(r=>r.id===role.id))destination.roles.push(role);
      const teamFloor=destination.teams.find(t=>t.id===team.id)?.floor||Math.min(team.floor||1,destination.floors.length);
      let availableFloor=teamFloor;
      const occupied=n=>destination.teams.filter(t=>t.id!==team.id&&(t.floor||destination.agents.find(a=>a.id===t.lead)?.floor||1)===n).length;
      if(occupied(availableFloor)>=4){
        availableFloor=destination.floors.findIndex((_,i)=>occupied(i+1)<4)+1;
        if(!availableFloor){destination.floors.push('Takım katı');availableFloor=destination.floors.length}
      }
      for(const agent of agents)if(!destination.agents.some(a=>a.id===agent.id))destination.agents.push({...agent,floor:availableFloor});
      upsert(destination.teams,{...team,floor:availableFloor});changed();void refresh();return snapshot()}
    case 'operationOutput':return require('node:util').stripVTControlCharacters(terminals.get('op-'+p.id)?.output||'');
    case 'operation':{const item=preferences.projects.find(x=>x.folder===root())?.operations.find(x=>x.id===p.id);if(!item)throw Error('İşlem bulunamadı.');
      const id='op-'+item.id,t=terminals.get(id);if(t&&!t.closed&&['stop','restart'].includes(p.mode)){t.p.kill();await t.finished}if(p.mode!=='stop')makeTerminal(id,item.name,item.command);return id}
    case 'removeFloor':{free();const n=Number(p.floor),to=Number(p.to);if(!Number.isInteger(n)||!s.floors[n-1]||s.floors.length===1)throw Error('En az bir kat gerekli.');
      const people=s.agents.filter(a=>a.floor===n);if(people.length&&(!Number.isInteger(to)||!s.floors[to-1]||to===n||s.agents.filter(a=>a.floor===to).length+people.length>40))throw Error('Ajanlar için yeterli masası olan başka bir kat seç.');
      if(s.teams.some(t=>(t.floor||s.agents.find(a=>a.id===t.lead)?.floor)===n))throw Error('Önce bu kattaki takımları başka kata taşı.');
      for(const t of s.teams)if(t.floor>n)t.floor--;for(const a of people)a.floor=to;for(const a of s.agents)if(a.floor>n)a.floor--;s.floors.splice(n-1,1);break}
    case 'state':return snapshot();
    case 'scan':void refresh(true);return;
    case 'setup':s.setup=true;preferences.setup=true;fs.writeFileSync(path.join(app.getPath('userData'),'preferences.json'),JSON.stringify(preferences));break;
    case 'project':{free();const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']});if(!r.canceled){endTerminal();setProject(fs.realpathSync(r.filePaths[0]));if(preferences.setup)office.s.setup=true;if(scan)await scan;void refresh()}break}
    case 'renameFloor':{const i=Number(p.floor)-1;if(!Number.isInteger(i)||!s.floors[i])throw Error('Kat bulunamadı.');s.floors[i]=required(p.name,40);break}
    case 'floor':s.floors.push(required(p.name,40));break;
    case 'role':{
      for(const a of s.agents.filter(a=>a.role===p.id||s.teams.some(t=>t.roleOverrides?.[a.id]===p.id)))editable(a.id);
      const role={id:p.id||randomUUID(),name:required(p.name,60),functionName:str(p.functionName,80)||required(p.name,60),instructions:required(p.instructions,9000),kind:['lead','work','qa'].includes(p.kind)?p.kind:'work',template:str(p.template,80)};
      upsert(s.roles,role);if(shared().roles.some(r=>r.id===role.id)){shareRole(s,role.id);savePreferences()}break}
    case 'agent':{
      editable(p.id);const floor=Number(p.floor);if(!Number.isInteger(floor)||!s.floors[floor-1])throw Error('Kat seç.');
      if(s.agents.filter(a=>a.floor===floor&&a.id!==p.id).length>=40)throw Error('Bir katta en fazla 40 ajan çalışabilir.');
      if(!engines[p.engine])throw Error('Motor seç.');
      const scope=p.scope===undefined?s.agents.find(a=>a.id===p.id)?.scope||'project':p.scope==='global'?'global':'project';
      if(scope!=='global'&&shared().teams.some(t=>t.members.includes(p.id)))throw Error('Bu ajan global bir takımda. Önce takımdan çıkar.');
      const template=require('./profiles.cjs').roleTemplates.find(r=>r.id===p.role);
      if(!s.roles.some(r=>r.id===p.role)&&!template)throw Error('Rol seç.');
      const a=require('./profiles.cjs').agentProfile(s,p,{id:p.id||randomUUID(),name:required(p.name,48),engine:p.engine,role:p.role,floor,model:str(p.model,200),effort:str(p.effort,40),fast:str(p.fast,40),enabled:!!p.enabled,disabled:Array.isArray(p.disabled)?p.disabled.map(x=>str(x,300)):[]});
      if(template&&!s.roles.some(r=>r.id===p.role))s.roles.push({...template});
      a.scope=scope;upsert(s.agents,a);shareAgent(s,a);savePreferences();save();break}
    case 'deleteTeam':{
      if(!s.teams.some(t=>t.id===p.id))throw Error('Takım bulunamadı.');
      removeTeam(s,p.id);savePreferences();save();break
    }
    case 'deleteAgent':{
      const agent=s.agents.find(a=>a.id===p.id);
      if(!agent)throw Error('Ajan bulunamadı.');
      editable(agent.id);
      if(agent.scope==='global'){
        const projects=otherProjectLeadership(agent.id);
        if(projects.length)throw Error('Önce şu takımlarda lideri değiştir: '+projects.join(', '));
      }
      const teams=s.teams.filter(t=>t.members.includes(agent.id));
      const assignments=teams.filter(t=>t.lead===agent.id).map(team=>{
        const member=p.leaders?.[team.id];
        if(team.members.length===1&&p.removeTeams?.includes(team.id))return {team,remove:true};
        if(member===agent.id||!team.members.includes(member)||!s.agents.find(a=>a.id===member)?.enabled)
          throw Error(team.name+' için etkin bir yeni lider seç.');
        return {team,member};
      });
      if(teams.some(team=>s.tasks.some(t=>t.target===team.id&&office.runs.has(t.id))))throw Error('Bu ajanın üye olduğu takımlardan biri çalışıyor.');
      for(const {team,member,remove} of assignments){
        if(remove)removeTeam(s,team.id);
        else{
          team.lead=member;
          team.paused=(team.paused||[]).filter(id=>id!==member);
        }
      }
      const ids=new Set([agent.id]);
      s.agents=s.agents.filter(a=>a.id!==agent.id);
      removeAgentReferences(s,ids);
      if(agent.scope==='global'){
        const library=shared();library.agents=library.agents.filter(a=>a.id!==agent.id);
        library.removedAgents=[...new Set([...(library.removedAgents||[]),agent.id])];
        removeAgentReferences(library,ids);
      }
      for(const team of teams)if(s.teams.includes(team)&&team.scope==='global')shareTeam(s,team);
      for(const current of s.agents)if(current.scope==='global')shareAgent(s,current);
      savePreferences();save();break
    }
    case 'toggle':{editable(p.id);const a=s.agents.find(a=>a.id===p.id);if(a){a.enabled=!a.enabled;shareAgent(s,a);savePreferences()}break}
    case 'setupTeam':{
      const floor=Number(p.floor),scope=p.scope==='global'?'global':'project';
      const old=p.id?s.teams.find(t=>t.id===p.id):null;
      if(p.id&&!old)throw Error('Takım bulunamadı.');
      if(old&&s.tasks.some(t=>t.target===old.id&&office.runs.has(t.id)))throw Error('Takım şu anda çalışıyor.');
      if(!s.floors[floor-1]||!Number.isInteger(floor))throw Error('Kat seç.');
      if(s.teams.filter(t=>t!==old&&(t.floor||s.agents.find(a=>a.id===t.lead)?.floor||1)===floor).length>=4)throw Error('Bu katta dört takım odası dolu.');
      if(!Array.isArray(p.roster)||p.roster.length<1||p.roster.length>10)throw Error('1–10 ajan seç.');
      if(s.agents.filter(a=>a.floor===floor).length+p.roster.length>40)throw Error('Katta yeterli masa yok.');
      const {roleTemplates,agentProfile}=require('./profiles.cjs');
      const roles=new Map(),roster=p.roster.map((entry,i)=>{
        const role=s.roles.find(r=>r.id===entry.role)||roleTemplates.find(r=>r.id===entry.role);
        if(!role||!engines[entry.engine])throw Error('Her ajan için rol ve motor seç.');
        if(i===0&&role.kind!=='lead')throw Error('İlk üye lider olmalı.');
        roles.set(role.id,role);
        return {...agentProfile(s,{look:i,description:role.functionName,access:role.kind==='work'?entry.access==='write'?'write':'read':'read'},
          {id:randomUUID(),name:required(entry.name,48),engine:entry.engine,role:role.id,floor,model:str(entry.model,200),effort:str(entry.effort,40),enabled:true,disabled:[]}),scope};
      });
      const team={id:old?.id||randomUUID(),name:required(p.name,60),description:old?.description||'',lead:roster[0].id,
        members:roster.map(a=>a.id),scope,floor,workspace:scope==='global'?'':old?.workspace||'',paused:[],roleOverrides:{},limits:teamLimits(old?.limits)};
      for(const role of roles.values())if(!s.roles.some(r=>r.id===role.id))s.roles.push({...role});
      s.agents.push(...roster);upsert(s.teams,team);if(scope!=='global')for(const agent of roster)shareAgent(s,agent);
      shareTeam(s,team);savePreferences();save();changed();return snapshot()
    }
    case 'teamPause':{const t=s.teams.find(t=>t.id===p.id);if(!t?.members.includes(p.agent)||t.lead===p.agent)throw Error('Takım üyesi seç.');if(s.tasks.some(k=>k.target===t.id&&office.runs.has(k.id)))throw Error('Takım şu anda çalışıyor.');const muted=new Set(t.paused||[]);if(muted.has(p.agent))muted.delete(p.agent);else muted.add(p.agent);t.paused=[...muted];shareTeam(s,t);savePreferences();break}
    case 'team':{
      if(s.tasks.some(t=>t.target===p.id&&office.runs.has(t.id)))throw Error('Takım şu anda çalışıyor.');
      const members=[...new Set((p.members||[]).filter(k=>s.agents.some(a=>a.id===k)))];if(!members.includes(p.lead))throw Error('Lider takım üyelerinden biri olmalı.');
      const old=s.teams.find(t=>t.id===p.id),paused=(old?.paused||[]).filter(id=>members.includes(id)&&id!==p.lead);
      if(members.length>10)throw Error('Bir takımda en fazla 10 ajan olabilir.');
      const teamFloor=Number(p.floor||old?.floor||s.agents.find(a=>a.id===p.lead)?.floor||1);
      if(!Number.isInteger(teamFloor)||!s.floors[teamFloor-1])throw Error('Takım katı bulunamadı.');
      const homeFloor=t=>t.floor||s.agents.find(a=>a.id===t.lead)?.floor||1;
      if(s.teams.filter(t=>t.id!==p.id&&homeFloor(t)===teamFloor).length>=4)throw Error('Bu katta dört takım odası dolu.');
      const scope=p.scope===undefined?old?.scope||'project':p.scope==='global'?'global':'project';
      const workspace=scope==='global'?'':p.workspace||'';
      if(workspace&&!preferences.projects.some(project=>project.id===workspace))throw Error('Proje bulunamadı.');
      const roleOverrides=Object.fromEntries(Object.entries(p.roleOverrides??old?.roleOverrides??{}).filter(([k,v])=>members.includes(k)&&s.roles.some(r=>r.id===v)));
      const team={id:p.id||randomUUID(),name:required(p.name,60),description:str(p.description??old?.description,4000),lead:p.lead,members,paused,roleOverrides,floor:teamFloor,workspace,scope,limits:teamLimits(p.limits??old?.limits)};
      upsert(s.teams,team);shareTeam(s,team);savePreferences();save();break}
    case 'attachments':return attachments();
    case 'attachmentThumb':{const f=path.resolve(p.path);if(path.dirname(f)!==attachDir()||!/[.](png|webp|jpe?g|gif)$/i.test(f)||fs.statSync(f).size>12*1024*1024)return '';const image=require('electron').nativeImage.createFromPath(f);if(image.isEmpty())return '';return image.resize({width:160}).toDataURL()}
    case 'dropAttachments':return copyAttachments(p.paths);
    case 'contextFolder':{const r=await dialog.showOpenDialog(win,{defaultPath:root(),properties:['openDirectory']});if(r.canceled)return null;return path.relative(root(),inside(r.filePaths[0]))||'.'}
    case 'deleteTask':{const t=s.tasks.find(t=>t.id===p.id);if(!t||office.runs.has(t.id))throw Error('Çalışan veya bulunamayan kart silinemez.');s.tasks=s.tasks.filter(k=>k.id!==p.id);break}
    case 'previewAttachment':{const f=path.resolve(p.path);if(path.dirname(f)!==attachDir())throw Error('Ek bulunamadı.');return preview(f)}
    case 'task':{
      const old=s.tasks.find(v=>v.id===p.id);if(old && office.runs.has(old.id))throw Error('Çalışan kart düzenlenemez.');
      const files=(p.files||[]).filter(f=>typeof f.path==='string'&&path.dirname(path.resolve(f.path))===attachDir()&&fs.existsSync(f.path)).map(f=>({path:f.path,name:path.basename(f.path).slice(37),size:fs.statSync(f.path).size}));
      const description=str(p.description,40000),title=str(p.title,240)||required(description,100).split('\n')[0];
      const folders=[...new Set((Array.isArray(p.folders)?p.folders:[]).map(v=>{const dir=inside(v);if(!fs.statSync(dir).isDirectory())throw Error('Klasör bulunamadı.');return path.relative(root(),dir)||'.'}))];
      const session=p.session||old?.session||'';if(session&&!(old?.session===session&&old.target===p.target)&&!s.sessions.some(v=>v.id===session&&v.target===p.target))throw Error('Oturum hedefi geçersiz.');
      const task={id:old?.id||randomUUID(),session,title,description,files,folders,approval:['read','write','full'].includes(p.approval)?p.approval:old?.approval,autoHandoff:typeof p.autoHandoff==='boolean'?p.autoHandoff:old?.autoHandoff,autoApprove:typeof p.autoApprove==='boolean'?p.autoApprove:old?.autoApprove,plan:!!p.plan,goal:str(p.goal,2000),status:statuses.includes(p.status)?p.status:'Yapılacak',target:str(p.target,80),created:old?.created||Date.now(),error:old?.error||''};if(p.run)runTask(task,task.target);upsert(s.tasks,task);changed();return task.id}
    case 'move':{const t=s.tasks.find(t=>t.id===p.id);if(!t||office.runs.has(t.id)||!statuses.includes(p.status))throw Error('Kart taşınamadı.');t.status=p.status;break}
    case 'run':{const t=s.tasks.find(t=>t.id===p.id);if(!t)throw Error('Kart bulunamadı.');runTask(t,p.target||t.target);break}
    case 'stop':office.runs.get(p.id)?.ctl.abort();break;
    case 'answer':office.answer(p.id,required(p.text,10000));break;
    case 'planReview':{
      const d=s.decisions.find(d=>d.id===p.decision&&d.kind==='plan');if(!d||d.task!==p.task)throw Error('Onay bekleyen plan bulunamadı.');
      const jobs=p.action==='edit'?(Array.isArray(p.jobs)?p.jobs.slice(0,30):[]).map(j=>({id:required(j?.id,40),agent:required(j?.agent,80),task:required(j?.task,4000),after:(Array.isArray(j?.after)?j.after:[]).slice(0,30).map(k=>required(k,40))})):undefined;
      office.planReview(d.id,p.action,jobs,str(p.note,4000));break;
    }
    case 'notebook':return s.notebook||[];
    case 'saveNote':{
      if(p.project!==root())throw Error('Proje değişti.');
      const notes=s.notebook||=([]);
      const old=notes.find(n=>n.id===p.id);
      if(p.id&&!old)throw Error('Not bulunamadı.');
      if(!old&&notes.length>=400)throw Error('Not defteri dolu.');
      const scene=typeof p.scene==='string'?p.scene:'';
      if(scene.length>4000000)throw Error('Çizim çok büyük.');
      const note={id:old?.id||randomUUID(),kind:p.kind==='sketch'?'sketch':'text',title:str(p.title,120)||'Başlıksız',body:str(p.body,20000),scene};
      upsert(notes,note);save();return note}
    case 'noteImage':{
      if(p.project!==root())throw Error('Proje değişti.');
      if(typeof p.png!=='string'||p.png.length>8000000||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.png))throw Error('Geçersiz çizim eki.');
      const dir=attachDir(),file=path.join(dir,randomUUID()+'-cizim.png');
      fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,Buffer.from(p.png.slice(22),'base64'),{flag:'wx'});return {path:file,name:'cizim.png'}}
    case 'fileMenu':{
      const file=inside(p.rel);if(file===fs.realpathSync(root())||path.basename(file)==='.git')return '';
      return new Promise(resolve=>{
        const menu=Menu.buildFromTemplate([
          {label:'Yeniden adlandır',click:()=>resolve('rename')},
          {label:'Geri Dönüşüm Kutusu’na taşı',click:()=>resolve('trash')},
          {type:'separator'},
          {label:'Gezgin’de göster',click:()=>{shell.showItemInFolder(file);resolve('')}},
          {label:'Yolu kopyala',click:()=>{clipboard.writeText(file);resolve('')}}
        ]);
        menu.popup({window:win,callback:()=>resolve('')});
      })}
    case 'fileEdit':{
      if(p.project!==root())throw Error('Proje değişti.');
      const file=inside(p.rel);
      if(file===fs.realpathSync(root())||path.relative(root(),file).split(path.sep).includes('.git')||path.relative(root(),file).split(path.sep)[0]==='Katman Office')throw Error('Bu yol düzenlenemez.');
      if(p.mode==='trash'){await shell.trashItem(file);return}
      const name=required(p.name,255);
      if(/[<>:"/\\|?*]/.test(name)||/[. ]$/.test(name))throw Error('Geçersiz dosya adı.');
      const dest=path.join(path.dirname(file),name);
      if(dest===file)return;
      if(fs.existsSync(dest))throw Error('Bu ad zaten kullanılıyor.');
      fs.renameSync(file,dest);return}
    case 'tree':return fs.readdirSync(inside(p.rel||''),{withFileTypes:true}).filter(e=>!['node_modules','.git'].includes(e.name)&&!e.isSymbolicLink()).sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory())||a.name.localeCompare(b.name)).map(e=>({name:e.name,dir:e.isDirectory(),rel:path.join(p.rel||'',e.name)}));
    case 'file':return preview(inside(p.rel));
    case 'git':return repo();
    case 'initGit':await git(['init']);return repo();
    case 'diff':{const selected=required(p.name,4096);const args=['--literal-pathspecs','diff','--no-ext-diff','--no-color',...(p.staged?['--cached']:[]),'--',selected];return await git(args)||'Görüntülenecek fark yok.'}
    case 'stageAll':await git(['add','-A','--','.']);return repo();
    case 'gitPull':await git(['pull','--ff-only'],{timeout:90000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});return repo();
    case 'stage':await git(['--literal-pathspecs','add','--',required(p.name,4096)]);return repo();
    case 'unstage':{const f=required(p.name,4096);let head=true;try{await git(['rev-parse','--verify','HEAD'])}catch{head=false}await git(head?['--literal-pathspecs','restore','--staged','--',f]:['--literal-pathspecs','rm','--cached','--',f]);return repo()}
    case 'commit':await git(['commit','-m',required(p.message,4000)],{timeout:90000});return repo();
    case 'termNew':{
      const profiles={powershell:['PowerShell',''],cmd:['Komut İstemi','cmd.exe'],node:['Node.js','node']};
      if(!Object.hasOwn(profiles,p.profile))throw Error('Terminal profili bulunamadı.');
      const id=randomUUID(),[label,command]=profiles[p.profile];makeTerminal(id,label,command);return id}
    case 'termClose':{
      const t=terminals.get(p.id);if(!t)return;
      if(!t.closed)t.p.kill();
      terminals.delete(p.id);changed();return}
    case 'terminal':if(!p.id||p.id==='shell')makeTerminal();return;
    case 'termwrite':{const t=terminals.get(p.id||'shell')||(!p.id||p.id==='shell'?makeTerminal():null);if(t&&!t.closed)t.p.write(String(p.data));return}
    case 'termsize':{const t=terminals.get(p.id||'shell');if(t&&!t.closed)t.p.resize(Math.max(12,Math.min(500,Math.floor(p.cols))),Math.max(4,Math.min(200,Math.floor(p.rows))));return}
    case 'engineCmd':{
      let cmd;
      if(p.engine==='github')cmd=p.kind==='push'?'git push':p.kind==='publish'?'gh repo create --source=. --private --push':'gh auth login';
      else{const e=engines[p.engine],info=engineData[p.engine];if(!e)throw Error('Motor bulunamadı.');cmd=p.kind==='install'?(info?.installCommand||'npm install -g '+e.pkg+'@latest'):p.kind==='update'?(info?.updateCommand||e.update||'npm install -g '+e.pkg+'@latest'):p.kind==='login'?e.login:null}
      if(!cmd)throw Error('İşlem bulunamadı.');
      const id=p.engine+'-'+p.kind;makeTerminal(id,(engines[p.engine]?.name||'GitHub')+' · '+({install:'Kurulum',update:'Güncelleme',login:'Hesap',push:'Push',publish:'Yayın'}[p.kind]),cmd);return id}
    case 'docs':if(engines[p.id])await shell.openExternal(engines[p.id].docs);return;
    default:throw Error('Bilinmeyen işlem');
  }
  if(['saveProject','removeProject','openProject'].includes(op))fs.writeFileSync(path.join(app.getPath('userData'),'preferences.json'),JSON.stringify(preferences));changed();return snapshot();
}
function upsert(list,item){const i=list.findIndex(x=>x.id===item.id);if(i<0)list.push(item);else list[i]=item}
app.whenReady().then(()=>{
  const base=app.getPath('userData');fs.mkdirSync(base,{recursive:true});preferences={};
  const pref=path.join(base,'preferences.json');if(fs.existsSync(pref))preferences=JSON.parse(fs.readFileSync(pref,'utf8'));
  const scratch=path.join(base,'Stüdyo');fs.mkdirSync(scratch,{recursive:true});setProject(preferences.folder&&fs.existsSync(preferences.folder)?preferences.folder:scratch);
  app.setAppUserModelId('Katman.AgentStudio');
  win=new BrowserWindow({title:'Katman — Ajan Ofisi',icon:path.join(__dirname,'assets','katman.png'),width:1530,height:940,minWidth:920,minHeight:640,backgroundColor:'#161917',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
  ipcMain.handle('office',async(e,op,p)=>{if(e.senderFrame!==win.webContents.mainFrame)throw Error('Geçersiz pencere.');return action(op,p)});
  win.loadFile(path.join(__dirname,'ui/index.html'));
  win.on('focus',()=>{if(Date.now()-lastScan>15*60*1000)void refresh(true)});
  win.on('close',e=>{if(!quitting){e.preventDefault();win.hide()}});
  tray=new Tray(path.join(__dirname,'assets','katman.ico'));
  tray.setToolTip('Katman — Ajan Ofisi');
  tray.setContextMenu(Menu.buildFromTemplate([{label:'Katman’ı aç',click:showWindow},{type:'separator'},{label:'Katman’dan çık',click:()=>app.quit()}]));
  tray.on('click',showWindow);tray.on('double-click',showWindow);
  void refresh();
  updateTimer=setInterval(()=>void refresh(),60*60*1000);
});
app.on('before-quit',e=>{
  if(!quitting&&office?.runs.size&&dialog.showMessageBoxSync(win,{type:'question',buttons:['Çıkışı iptal et','Görevleri durdur ve çık'],defaultId:0,cancelId:0,message:'Katman’dan çıkmak çalışan ajan görevlerini durdurur.'})===0){e.preventDefault();return}
  quitting=true;clearInterval(updateTimer);tray?.destroy();for(const r of office?.runs.values()||[])r.ctl.abort();endTerminal();save()});
app.on('window-all-closed',()=>app.quit());


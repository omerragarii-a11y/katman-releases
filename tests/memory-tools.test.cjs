const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tools=require('../memory-tools.cjs');

const tmp=prefix=>fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const touch=(f,text='')=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);return f};
const isWin=process.platform==='win32';
const exe=n=>isWin?n+'.exe':n;
function setup(){const root=tmp('katman-tools-'),state=tmp('katman-tools-state-');tools.configure({dir:state});return {root,state}}
const bareEnv=(PATH,home)=>({PATH,USERPROFILE:home,HOME:home,APPDATA:path.join(home,'r'),LOCALAPPDATA:path.join(home,'l')});

test('find PATH sırasına uyar, klasör içinde .exe önce gelir',()=>{
 const a=tmp('kt-a-'),b=tmp('kt-b-'),home=tmp('kt-home-');
 touch(path.join(b,exe('graft')));
 if(isWin){touch(path.join(a,'graft.cmd'));touch(path.join(a,'graft.ps1'))}else touch(path.join(a,'graft'));
 const found=tools.find('graft',bareEnv([a,b].join(path.delimiter),home));
 assert.equal(path.dirname(found),a,'ilk PATH klasörü kazanır');
 if(isWin){touch(path.join(a,'graft.exe'));assert.equal(tools.find('graft',bareEnv(a,home)),path.join(a,'graft.exe'))}
});

test('find tırnaklı ve göreli PATH girdilerini çözer',()=>{
 const a=tmp('kt-rel-'),home=tmp('kt-home-');touch(path.join(a,exe('rtk')));
 assert.equal(tools.find('rtk',bareEnv('"'+a+'"',home)),path.join(a,exe('rtk')));
 const cwd=process.cwd();
 try{process.chdir(path.dirname(a));assert.equal(tools.find('rtk',bareEnv(path.basename(a),home)),path.join(a,exe('rtk')))}
 finally{process.chdir(cwd)}
});

test('find bilinen yollara bakar (~/cbm, ~/.local/bin)',()=>{
 const home=tmp('kt-home-');
 touch(path.join(home,'cbm',exe('codebase-memory-mcp')));touch(path.join(home,'.local','bin',exe('graphify')));
 const env=bareEnv('',home);
 assert.equal(tools.find('codebase-memory-mcp',env),path.join(home,'cbm',exe('codebase-memory-mcp')));
 assert.equal(tools.find('graphify',env),path.join(home,'.local','bin',exe('graphify')));
 assert.equal(tools.find('yok-boyle-arac',env),'');
});

test('proje kopyası globalden önce gelir',()=>{
 const {root}=setup(),home=tmp('kt-home-'),g=tmp('kt-g-');touch(path.join(g,exe('rtk')));
 const env=bareEnv(g,home);
 assert.deepEqual(tools.locate(root,'rtk',env),{source:'global',path:path.join(g,exe('rtk'))});
 const local=touch(path.join(tools.folder(root,'rtk'),'bin','rtk.exe'));
 assert.deepEqual(tools.locate(root,'rtk',env),{source:'proje',path:local});
});

test('parseVersion ve newer sürümleri doğru karşılaştırır',()=>{
 assert.equal(tools.parseVersion('codegraph 1.6.2\n'),'1.6.2');
 assert.equal(tools.parseVersion('rtk v0.38.0'),'0.38.0');
 assert.equal(tools.parseVersion('graphifyy (0.7.10)'),'0.7.10');
 assert.equal(tools.parseVersion('sürüm yok'),'');
 assert.equal(tools.newer('1.10.0','1.9.9'),true);
 assert.equal(tools.newer('1.6.2','1.6.2'),false);
 assert.equal(tools.newer('0.18.0','0.18.1'),false);
 assert.equal(tools.newer('2.0','1.99.99'),true);
});

test('list durum alanlarını verir, hafıza başlatılmadan çalışır',()=>{
 const {root}=setup(),items=tools.list(root);
 assert.deepEqual(items.map(t=>t.id),tools.tools);
 for(const t of items){
  assert.equal(typeof t.available,'boolean');assert.equal(t.linked,false);assert.equal(t.busy,'');
  assert.ok(['global','proje',null].includes(t.source));
 }
 assert.equal(fs.existsSync(path.join(root,'Katman Office','hafiza','index.json')),false,'hafıza dosyası oluşturulmaz');
});

test('global araç bağlanınca kopyalama ya da kurulum yapılmaz',async()=>{
 const {root}=setup(),g=tmp('kt-g-');
 // A fake global rtk that prints its version.
 const file=isWin?touch(path.join(g,'rtk.cmd'),'@echo rtk 0.38.0'):touch(path.join(g,'rtk'),'#!/bin/sh\necho rtk 0.38.0');
 if(!isWin)fs.chmodSync(file,0o755);
 const old=process.env.PATH;process.env.PATH=g+path.delimiter+old;
 try{
  const items=await tools.install(root,'rtk');const rtk=items.find(t=>t.id==='rtk');
  assert.equal(rtk.linked,true);assert.equal(rtk.source,'global');assert.equal(rtk.version,'0.38.0');
  assert.equal(fs.existsSync(path.join(tools.folder(root,'rtk'),'bin')),false,'proje içine indirme yok');
  assert.match(rtk.updateCommand,/scoop update rtk|github\.com/);
  await assert.rejects(tools.update(root,'rtk'),/Global kurulum/);
  tools.unlink(root,'rtk');assert.equal(tools.list(root).find(t=>t.id==='rtk').linked,false);
 }finally{process.env.PATH=old}
});

test('kurulum kilidi: aynı iş tek kez çalışır, farklı iş reddedilir',async()=>{
 let calls=0,release;const gate=new Promise(r=>release=r);
 const a=tools.exclusive('/p','graft','install',async()=>{calls++;await gate;return 'ok'});
 const b=tools.exclusive('/p','graft','install',async()=>{calls++;return 'ikinci'});
 assert.equal(a,b,'ikinci tık aynı işi döndürür');
 assert.throws(()=>tools.exclusive('/p','graft','index',async()=>{}),/meşgul/);
 release();assert.equal(await a,'ok');assert.equal(calls,1);
 assert.equal(await tools.exclusive('/p','graft','index',async()=>'sonra'),'sonra','iş bitince kilit açılır');
});

test('iptal çalışan süreci durdurur',async()=>{
 const ctrl=new AbortController();
 const p=tools.invoke(process.execPath,['-e','setTimeout(()=>{},30000)'],os.tmpdir(),{},{signal:ctrl.signal});
 setTimeout(()=>ctrl.abort(),200);
 await assert.rejects(p,/iptal/);
});

test('zaman aşımı Türkçe hata verir',async()=>{
 await assert.rejects(tools.invoke(process.execPath,['-e','setTimeout(()=>{},30000)'],os.tmpdir(),{},{timeout:300}),/Zaman aşımı/);
});

test('MCP bağlama komutları kopyalanabilir, yazılmaz',()=>{
 const cmds=tools.mcpCommands('codegraph',{source:'global',path:'C:/x/codegraph.cmd'});
 assert.equal(cmds[0].command,'claude mcp add codegraph -- codegraph serve --mcp');
 assert.ok(cmds.some(c=>c.cli==='Codex'));
 assert.deepEqual(tools.mcpCommands('rtk',{source:'global',path:'x'}),[]);
 assert.deepEqual(tools.mcpCommands('codegraph',{source:null,path:''}),[]);
});

test('araç durumu eski hafıza konumundan okunur',()=>{
 const root=tmp('katman-tools-legacy-');tools.configure({dir:tmp('kt-st-')});
 const dir=path.join(root,'Katman Office','hafiza');fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({active:true,notes:[],plugins:{graft:{linked:true,last:123}}}));
 const graft=tools.list(root).find(t=>t.id==='graft');
 assert.equal(graft.linked,true);assert.equal(graft.last,123);
});

test('codebase-memory-mcp global kurulumda CBM_CACHE_DIR çakışması üretmez ve özet döner',async()=>{
 const {root}=setup(),g=tmp('kt-cbm-');
 const script=isWin
  ?touch(path.join(g,'codebase-memory-mcp.cmd'),`@echo off\r\nif "%1"=="--version" (echo codebase-memory-mcp 0.10.6 & exit /b 0)\r\nif defined CBM_CACHE_DIR (echo CBM could not start because the active account daemon uses a different cache directory 1>&2 & exit /b 1)\r\necho level=info msg=mem.init\r\necho {"project":"demo","nodes":420,"edges":1337,"status":"indexed"}\r\n`)
  :touch(path.join(g,'codebase-memory-mcp'),'#!/bin/sh\nif [ "$1" = "--version" ]; then echo "0.10.6"; exit 0; fi\nif [ -n "$CBM_CACHE_DIR" ]; then echo "different cache directory" >&2; exit 1; fi\necho \'{"project":"demo","nodes":420,"edges":1337,"status":"indexed"}\'\n');
 if(!isWin)fs.chmodSync(script,0o755);
 const oldPath=process.env.PATH,oldCache=process.env.CBM_CACHE_DIR;
 process.env.PATH=g+path.delimiter+oldPath;
 delete process.env.CBM_CACHE_DIR;
 try{
  await tools.install(root,'codebase-memory-mcp');
  const items=await tools.index(root,'codebase-memory-mcp');
  const cbm=items.find(t=>t.id==='codebase-memory-mcp');
  assert.equal(cbm.error,'');
  assert.ok(cbm.last>0);
  assert.equal(cbm.summary?.nodes,420);
  assert.equal(cbm.summary?.edges,1337);
 }finally{
  process.env.PATH=oldPath;
  if(oldCache!==undefined)process.env.CBM_CACHE_DIR=oldCache;
 }
});

test('8 kod aracı (Token Optimizer + drona23 dahil, claude-mem hariç) motor bazlı global algılama ve denetim yapar',async()=>{
 const home=tmp('kt-eng-home-');
 const proj=tmp('kt-verify-proj-');
 touch(path.join(home,'.claude','skills','caveman','SKILL.md'),'# caveman');
 touch(path.join(home,'.gemini','config','skills','caveman','SKILL.md'),'# caveman');
 touch(path.join(home,'.claude','CLAUDE.md'),'# Model Routing & Token Optimization\n');
 touch(path.join(home,'.codex','AGENTS.md'),'<!-- katman:drona23-token-efficient:start -->\nBe concise.\n<!-- katman:drona23-token-efficient:end -->\n');
 touch(path.join(home,'.gemini','antigravity','mcp_config.json'),JSON.stringify({mcpServers:{codegraph:{command:'codegraph'}}}));
 const env=bareEnv('',home);
 assert.equal(tools.tools.length,8,'Toplam 8 kod aracı tanımlı olmalı');
 assert.equal(tools.tools.includes('claude-mem'),false,'claude-mem araç listesinde bulunmamalı');
 assert.deepEqual(tools.detectEngineInstalls('caveman',env),{claude:true,codex:false,gemini:true,opencode:false});
 assert.deepEqual(tools.detectEngineInstalls('token-optimizer',env),{claude:true,codex:false,gemini:false,opencode:false});
 assert.deepEqual(tools.detectEngineInstalls('claude-token-efficient',env),{claude:false,codex:true,gemini:false,opencode:false});
 assert.deepEqual(tools.detectEngineInstalls('codegraph',env),{claude:false,codex:false,gemini:true,opencode:false});
 const v=await tools.verify(proj,'token-optimizer','both');
 assert.equal(v.id,'token-optimizer');
 assert.ok(v.project&&Array.isArray(v.project.checks));
 assert.ok(v.global&&Array.isArray(v.global.engines)&&v.global.engines.length===4);
});

test('scanProject ve unifyProject mevcut graphify indeksini, çift kurulumu ve harici proje hafızasını tekilleştirir',async()=>{
 const mem=require('../memory.cjs');
 const {root}=setup(),g=tmp('kt-unify-g-');
 const gBin=isWin?touch(path.join(g,'graphify.cmd'),'@echo graphify 0.7.10'):touch(path.join(g,'graphify'),'#!/bin/sh\necho 0.7.10');
 const rBin=isWin?touch(path.join(g,'rtk.cmd'),'@echo rtk 0.38.0'):touch(path.join(g,'rtk'),'#!/bin/sh\necho 0.38.0');
 if(!isWin){fs.chmodSync(gBin,0o755);fs.chmodSync(rBin,0o755)}
 // Proje kökünde önceden oluşturulmuş graphify-out grafiği
 touch(path.join(root,'graphify-out','graph.json'),JSON.stringify({nodes:[{id:'a',label:'App'},{id:'b',label:'Db'}],edges:[{source:'a',target:'b'}]}));
 touch(path.join(root,'graphify-out','GRAPH_REPORT.md'),'# Graphify Raporu');
 // Proje içinde rtk için çift (yerel + global) kopya
 touch(path.join(tools.folder(root,'rtk'),'bin','rtk.exe'),'fake');
 // Harici proje hafızası (Kavrix Second Brain)
 touch(path.join(root,'Kavrix-Code','kavrix-second-brain','entries','001-mimari.md'),'---\n"title": "Mimari Karar"\n"type": "karar"\n---\nVeritabanı bağlantısı tek havuzdan yönetilir.');

 const oldPath=process.env.PATH;
 process.env.PATH=g+path.delimiter+oldPath;
 try{
  const scan1=tools.scanProject(root);
  assert.ok(scan1.existingIndexes.some(x=>x.id==='graphify'&&x.rel==='graphify-out'));
  assert.ok(scan1.duplicateTools.some(x=>x.id==='rtk'));
  assert.ok(scan1.externalMemories.some(m=>m.id==='kavrix-brain'&&m.newNotes===1));

  const res=await tools.unifyProject(root,{
   linkTools:['graphify'],
   dedupeTools:['rtk'],
   mergeMemories:['kavrix-brain'],
   archiveExternal:false
  });

  // Graphify mevcut graphify-out klasörünü ikinci kopya üretmeden devraldı
  const gf=res.tools.find(t=>t.id==='graphify');
  assert.equal(gf.linked,true);
  assert.equal(gf.hasGraph,true);
  assert.equal(gf.summary?.nodes,2);
  assert.equal(gf.summary?.edges,1);
  assert.equal(fs.existsSync(path.join(tools.folder(root,'graphify'),'kaynak')),false);

  // RTK yerel kopyası temizlendi, tek global kurulumla bağlı kaldı
  const rtk=res.tools.find(t=>t.id==='rtk');
  assert.equal(rtk.linked,true);
  assert.equal(rtk.duplicateInstall,false);
  assert.equal(rtk.source,'global');

  // Harici hafıza notu Katman Office/hafiza havuzuna tekil olarak aktarıldı
  const mRead=mem.read(root);
  assert.equal(mRead.active,true);
  assert.equal(res.summary.notesImported,1);
  assert.ok(mRead.notes.some(n=>n.title==='Mimari Karar'&&n.type==='Karar'));

  // İkinci taramada aynı hafıza zaten birleşik görünür
  const scan2=tools.scanProject(root);
  assert.equal(scan2.externalMemories.find(m=>m.id==='kavrix-brain')?.alreadyMerged,true);
 }finally{
  process.env.PATH=oldPath;
 }
});

test('CodeGraph ve Graft sıfırdan indekslendiğinde kaynak kopyası yerine doğrudan proje kökünde çalışır ve istatistik okur',async()=>{
 const st=tools.parseCodegraphStatus('Index Statistics:\n  Files: 401\n  Nodes: 6.545\n  Edges: 32.963\n');
 assert.deepEqual(st,{nodes:6545,edges:32963,files:401,status:'indexed'});

 const {root}=setup(),g=tmp('kt-root-idx-');
 const cgScript=isWin
  ?touch(path.join(g,'codegraph.cmd'),`@echo off\r\nif "%1"=="--version" (echo codegraph 1.6.2 & exit /b 0)\r\nif "%1"=="status" (echo Files: 12 & echo Nodes: 1.250 & echo Edges: 4.300 & exit /b 0)\r\nif "%1"=="init" (mkdir .codegraph 2>nul & echo db>.codegraph\\codegraph.db & echo init-ok & exit /b 0)\r\nif "%1"=="sync" (echo sync-ok & exit /b 0)\r\n`)
  :touch(path.join(g,'codegraph'),'#!/bin/sh\nif [ "$1" = "--version" ]; then echo "1.6.2"; exit 0; fi\nif [ "$1" = "status" ]; then printf "Files: 12\\nNodes: 1.250\\nEdges: 4.300\\n"; exit 0; fi\nif [ "$1" = "init" ]; then mkdir -p .codegraph && echo db > .codegraph/codegraph.db; exit 0; fi\nexit 0\n');
 const grScript=isWin
  ?touch(path.join(g,'graft.cmd'),`@echo off\r\nif "%1"=="--version" (echo graft 0.18.0 & exit /b 0)\r\nmkdir graft\\.graph 2>nul\r\necho {"nodes":[{"id":"1"}],"edges":[]}>graft\\.graph\\wiring.json\r\necho # Index>graft\\INDEX.md\r\n`)
  :touch(path.join(g,'graft'),'#!/bin/sh\nif [ "$1" = "--version" ]; then echo "0.18.0"; exit 0; fi\nmkdir -p graft/.graph && printf \'{"nodes":[{"id":"1"}],"edges":[]}\' > graft/.graph/wiring.json && echo "# Index" > graft/INDEX.md\n');
 if(!isWin){fs.chmodSync(cgScript,0o755);fs.chmodSync(grScript,0o755)}

 const oldPath=process.env.PATH;
 process.env.PATH=g+path.delimiter+oldPath;
 try{
  await tools.install(root,'codegraph');
  const afterCg=await tools.index(root,'codegraph');
  const cg=afterCg.find(t=>t.id==='codegraph');
  assert.equal(fs.existsSync(path.join(root,'.codegraph','codegraph.db')),true,'proje kökünde .codegraph/codegraph.db oluşmalı');
  assert.equal(fs.existsSync(path.join(tools.folder(root,'codegraph'),'kaynak')),false,'gereksiz kaynak kopyası oluşmamalı');
  assert.equal(cg.existingIndex,'.codegraph');
  assert.equal(cg.summary?.nodes,1250);
  assert.equal(cg.summary?.edges,4300);

  await tools.install(root,'graft');
  const afterGr=await tools.index(root,'graft');
  const gr=afterGr.find(t=>t.id==='graft');
  assert.equal(fs.existsSync(path.join(root,'graft','.graph','wiring.json')),true,'proje kökünde graft/.graph/wiring.json oluşmalı');
  assert.equal(fs.existsSync(path.join(tools.folder(root,'graft'),'kaynak')),false,'graft için gereksiz kaynak kopyası oluşmamalı');
  assert.equal(gr.summary?.nodes,1);
 }finally{
  process.env.PATH=oldPath;
 }
});

test('bulkIndex seçili araçları otomatik bağlayıp proje kökünde toplu indeksler',async()=>{
 const {root}=setup(),g=tmp('kt-bulk-idx-');
 const cgScript=isWin
  ?touch(path.join(g,'codegraph.cmd'),`@echo off\r\nif "%1"=="--version" (echo codegraph 1.6.2 & exit /b 0)\r\nif "%1"=="status" (echo Files: 5 & echo Nodes: 100 & echo Edges: 220 & exit /b 0)\r\nif "%1"=="init" (mkdir .codegraph 2>nul & echo db>.codegraph\\codegraph.db & exit /b 0)\r\n`)
  :touch(path.join(g,'codegraph'),'#!/bin/sh\nif [ "$1" = "--version" ]; then echo "1.6.2"; exit 0; fi\nif [ "$1" = "status" ]; then printf "Files: 5\\nNodes: 100\\nEdges: 220\\n"; exit 0; fi\nmkdir -p .codegraph && echo db > .codegraph/codegraph.db\n');
 const grScript=isWin
  ?touch(path.join(g,'graft.cmd'),`@echo off\r\nif "%1"=="--version" (echo graft 0.18.0 & exit /b 0)\r\nmkdir graft\\.graph 2>nul\r\necho {"nodes":[{"id":"1"},{"id":"2"}],"edges":[{"source":"1","target":"2"}]}>graft\\.graph\\wiring.json\r\necho # Index>graft\\INDEX.md\r\n`)
  :touch(path.join(g,'graft'),'#!/bin/sh\nif [ "$1" = "--version" ]; then echo "0.18.0"; exit 0; fi\nmkdir -p graft/.graph && printf \'{"nodes":[{"id":"1"},{"id":"2"}],"edges":[{"source":"1","target":"2"}]}\' > graft/.graph/wiring.json && echo "# Index" > graft/INDEX.md\n');
 if(!isWin){fs.chmodSync(cgScript,0o755);fs.chmodSync(grScript,0o755)}

 const oldPath=process.env.PATH;
 process.env.PATH=g+path.delimiter+oldPath;
 try{
  const res=await tools.bulkIndex(root,['codegraph','graft','rtk']);
  assert.equal(res.results.length,2,'indekslenebilir olmayan rtk atlanmalı');
  assert.ok(res.results.every(r=>r.ok));
  assert.equal(res.tools.find(t=>t.id==='codegraph').summary?.nodes,100);
  assert.equal(res.tools.find(t=>t.id==='graft').summary?.nodes,2);
 }finally{
  process.env.PATH=oldPath;
 }
});

test('pip PATH listesi junction/symlink klasörleri atlar (WinError 448)',()=>{
  const base=tmp('katman-pip-'),real=path.join(base,'real'),link=path.join(base,'link'),missing=path.join(base,'yok');
  fs.mkdirSync(real);
  fs.symlinkSync(real,link,isWin?'junction':'dir');
  const out=tools.pipPath([real,link,'',missing].join(path.delimiter)).split(path.delimiter);
  assert.deepEqual(out,[real,missing]);
});

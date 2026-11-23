const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');

// Sahte Codex: çalışma klasörüne dosya yazar, cwd'yi kaydeder.
function fakeCodex(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-codex-'));
  const pkg=path.join(dir,'node_modules','@openai','codex');fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  const log=path.join(dir,'calls.jsonl');
  fs.writeFileSync(path.join(pkg,'fake.js'),`
const fs=require('fs'),path=require('path');
if(process.argv.includes('app-server'))process.exit(1); // arka plan kota sorgusu kayda karışmasın
if(process.argv.includes('--version')){console.log('codex-cli 0.0.0-test');process.exit(0)}
let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{
  const a=process.argv,i=a.indexOf('-C'),cwd=i>=0?a[i+1]:process.cwd();
  fs.writeFileSync(path.join(cwd,'yalitilmis.txt'),'ajan yazdı\\n');
  fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({cwd})+'\\n');
  const line=o=>console.log(JSON.stringify(o));
  line({type:'thread.started',thread_id:'fake-thread-wt'});
  line({type:'item.completed',item:{type:'agent_message',text:'Dosyayı yazdım.'}});
  line({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}});
});`);
  return {dir,calls:()=>fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(JSON.parse)};
}

let agentId;
const profile=require('./seeded-profile.cjs')('katman-wt-',s=>{s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));agentId=s.agents[0].id;return s});
const project=path.join(profile,'Stüdyo');
const git=(...a)=>execFileSync('git',['-c','user.name=T','-c','user.email=t@t','-c','commit.gpgsign=false',...a],{cwd:project,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
fs.writeFileSync(path.join(project,'README.md'),'proje\n');git('init','-q','-b','main');git('add','-A');git('commit','-qm','ilk');
const fake=fakeCodex();
const state=w=>w.evaluate(()=>window.katman.do('state'));
async function until(w,fn,msg){for(let i=0;;i++){if(fn(await state(w)))return;if(i>=150)throw Error(msg);await new Promise(r=>setTimeout(r,200))}}

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile,PATH:fake.dir+path.delimiter+process.env.PATH}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));fs.mkdirSync('.smoke',{recursive:true});
  await w.click('[data-page=chat]');
  await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');
  await w.click('[data-action=newSession][data-target="'+agentId+'"]');await w.waitForSelector('.chat-agent-pick');
  // Yalıt
  await w.click('[data-action=sessionWorktree]');
  await w.click('#modal button[type=submit].primary');
  await w.waitForSelector('[data-action=sessionWorktree]:has-text("Yalıtılmış")',{timeout:15000});
  const wt=(await state(w)).sessions.find(v=>v.worktree)?.worktree;
  assert.ok(wt?.path&&fs.existsSync(wt.path),'çalışma ağacı oluşmalı');
  assert.equal(git('status','--porcelain'),'','ana klasör temiz kalmalı');
  // Görev çalışma ağacında koşar
  await w.fill('#chatInput','DOSYA_YAZ');await w.click('.conversation-send');
  await until(w,s=>s.tasks.some(t=>t.description.startsWith('DOSYA_YAZ')&&t.status==='Bitti'),'görev bitmedi');
  assert.equal(path.resolve(fake.calls().at(-1).cwd),path.resolve(wt.path),'ajan çalışma ağacında koşmalı');
  assert.ok(fs.existsSync(path.join(wt.path,'yalitilmis.txt')));
  assert.equal(fs.existsSync(path.join(project,'yalitilmis.txt')),false,'ana klasöre yazılmamalı');
  await w.screenshot({path:'.smoke/yalitilmis.png'});
  // Birleştir
  await w.click('[data-action=sessionWorktree]');
  await w.waitForSelector('#modal [data-wt=discard]');
  await w.click('#modal button[type=submit].primary');
  await w.waitForSelector('[data-action=sessionWorktree]:has-text("Yalıt")>>nth=0',{timeout:15000});
  await until(w,s=>!s.sessions.some(v=>v.worktree),'çalışma ağacı kaydı silinmedi');
  assert.ok(fs.existsSync(path.join(project,'yalitilmis.txt')),'birleştirince dosya ana dala gelmeli');
  assert.equal(fs.existsSync(wt.path),false,'çalışma ağacı temizlenmeli');
  assert.match(git('log','--oneline','-3'),/Birleştir/);
  assert.deepEqual(errors,[]);
  console.log('PASS yalıtılmış çalışma: oturum ayrı git dalında koşar, ana klasör temiz kalır, Birleştir değişikliği ana dala alır ve ağacı temizler.');
}catch(e){
  const w=await app.firstWindow();const st=await state(w).catch(()=>null);
  console.error('DURUM',JSON.stringify(st?.tasks?.map(t=>({d:t.description,s:t.status,e:t.error}))),JSON.stringify(st?.sessions));
  await w.screenshot({path:'.smoke/worktree-hata.png'}).catch(()=>{});
  throw e;
}finally{await app.close();fs.rmSync(fake.dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

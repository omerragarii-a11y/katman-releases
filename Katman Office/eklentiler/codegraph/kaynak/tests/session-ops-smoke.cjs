const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');

// Sahte Codex: argümanları ve istemi kaydeder, hemen başarıyla biter.
function fakeCodex(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-codex-'));
  const pkg=path.join(dir,'node_modules','@openai','codex');fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  const log=path.join(dir,'calls.jsonl');
  fs.writeFileSync(path.join(pkg,'fake.js'),`
const fs=require('fs');
if(process.argv.includes('app-server'))process.exit(1); // arka plan kota sorgusu kayda karışmasın
if(process.argv.includes('--version')){console.log('codex-cli 0.0.0-test');process.exit(0)}
let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{
  const log=${JSON.stringify(log)};const n=fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\\n').filter(Boolean).length:0;
  fs.appendFileSync(log,JSON.stringify({argv:process.argv.slice(2),input})+'\\n');
  const line=o=>console.log(JSON.stringify(o));
  line({type:'thread.started',thread_id:'fake-thread-1'});
  
  line({type:'item.completed',item:{type:'agent_message',text:'Kaldığım yerden bitirdim.'}});
  line({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}});
});`);
  return {dir,calls:()=>fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(JSON.parse)};
}

let agentId;
const profile=require('./seeded-profile.cjs')('katman-sessops-',s=>{
  s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));agentId=s.agents[0].id;
  // Çökme kurtarma: önceki oturumda çalışırken kalmış kart.
  s.tasks.push({id:'cut1',title:'YARIM_İŞ',description:'YARIM_İŞ',status:'Yapılıyor',active:true,target:agentId,session:'',created:Date.now()-5000});
  return s;
});
const fake=fakeCodex();
const state=w=>w.evaluate(()=>window.katman.do('state'));
async function until(w,fn,msg){for(let i=0;;i++){if(fn(await state(w)))return;if(i>=150)throw Error(msg);await new Promise(r=>setTimeout(r,200))}}

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile,PATH:fake.dir+path.delimiter+process.env.PATH}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
  // 1) Kurtarma çubuğu
  await w.waitForSelector('#recoverBar',{timeout:15000});
  assert.match(await w.locator('#recoverBar').textContent(),/1 görev/);
  await w.screenshot({path:'.smoke/kurtarma.png'});
  await w.click('#recoverBar [data-action=recoverAll]');
  await w.waitForSelector('#recoverBar',{state:'detached'});
  await until(w,s=>s.tasks.find(t=>t.id==='cut1')?.status==='Bitti','kurtarılan görev bitmedi');

  // 2) Oturum talimatı
  await w.click('[data-page=chat]');
  await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');
  await w.click('[data-action=newSession][data-target="'+agentId+'"]');await w.waitForSelector('.chat-agent-pick');
  await w.click('[data-action=sessionInstruction]');
  await w.fill('#modal textarea[name=text]','TALİMAT_X her zaman uygula');
  await w.click('#modal button[type=submit].primary');
  await w.waitForSelector('[data-action=sessionInstruction]:has-text("Talimat ✓")');
  await w.fill('#chatInput','İLK_GÖREV yap');await w.click('.conversation-send');
  await until(w,s=>s.tasks.some(t=>t.description.startsWith('İLK_GÖREV')&&t.status==='Bitti'),'ilk görev bitmedi');
  assert.match(fake.calls().at(-1).input,/TALİMAT_X her zaman uygula/,'talimat isteme eklenmeli');

  // 3) Buradan çatalla
  await w.fill('#chatInput','İKİNCİ_GÖREV yap');await w.click('.conversation-send');
  await until(w,s=>s.tasks.some(t=>t.description.startsWith('İKİNCİ_GÖREV')&&t.status==='Bitti'),'ikinci görev bitmedi');
  await w.locator('[data-action=sessionFork]').first().click();
  await w.waitForSelector('[data-action=sessions]:has-text("Çatal:")',{timeout:10000});
  await w.screenshot({path:'.smoke/catal.png'});
  await w.fill('#chatInput','ÇATAL_GÖREV yap');await w.click('.conversation-send');
  await until(w,s=>s.tasks.some(t=>t.description.startsWith('ÇATAL_GÖREV')&&t.status==='Bitti'),'çatal görevi bitmedi');
  const forkInput=fake.calls().at(-1).input;
  assert.match(forkInput,/İLK_GÖREV/,'çatal ilk görevi bilmeli');
  assert.doesNotMatch(forkInput,/İKİNCİ_GÖREV/,'çatal noktasından sonrası devralınmamalı');
  assert.match(forkInput,/TALİMAT_X/,'talimat çatala taşınmalı');

  // 4) Özetle ve devam
  await w.click('[data-action=sessionCompact]');
  await w.waitForSelector('[data-action=sessions]:has-text("Devam: Çatal:")',{timeout:10000});
  const st=await state(w);
  const cont=st.sessions.find(v=>v.name.startsWith('Devam:'));
  assert.ok(cont?.fork?.session,'devam oturumu kaynağa bağlı olmalı');
  assert.deepEqual(errors,[]);
  console.log('PASS oturum işlemleri: kurtarma çubuğu, oturum talimatı isteme eklenir, çatal geçmişi doğru keser, özetle-devam yeni oturum açar.');
}catch(e){
  const w=await app.firstWindow();const st=await state(w).catch(()=>null);
  console.error('DURUM',JSON.stringify(st?.tasks?.map(t=>({d:t.description,s:t.status,e:t.error,ss:t.session}))),JSON.stringify(st?.sessions));
  await w.screenshot({path:'.smoke/sessops-hata.png'}).catch(()=>{});
  throw e;
}finally{await app.close();fs.rmSync(fake.dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

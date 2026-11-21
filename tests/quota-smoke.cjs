const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');

// Sahte Codex: 1. çağrı "kota doldu, 3 sn sonra dene" der; sonrakiler başarıyla biter.
function fakeCodex(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-codex-'));
  const pkg=path.join(dir,'node_modules','@openai','codex');fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  const log=path.join(dir,'calls.jsonl');
  fs.writeFileSync(path.join(pkg,'fake.js'),`
const fs=require('fs');
if(process.argv.includes('--version')){console.log('codex-cli 0.0.0-test');process.exit(0)}
let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{
  const log=${JSON.stringify(log)};const n=fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\\n').filter(Boolean).length:0;
  fs.appendFileSync(log,JSON.stringify({argv:process.argv.slice(2),input,at:Date.now()})+'\\n');
  const line=o=>console.log(JSON.stringify(o));
  line({type:'thread.started',thread_id:'fake-thread-q'});
  if(n===0){line({type:'turn.failed',error:{message:"You've hit your usage limit. Try again in 3 seconds."}});process.exit(1)}
  line({type:'item.completed',item:{type:'agent_message',text:'Kota açıldı, bitirdim.'}});
  line({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}});
});`);
  return {dir,calls:()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(JSON.parse):[]};
}

let agentId;
const profile=require('./seeded-profile.cjs')('katman-quota-',s=>{
  s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));agentId=s.agents[0].id;return s;
});
const fake=fakeCodex();
const state=w=>w.evaluate(()=>window.katman.do('state'));

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile,PATH:fake.dir+path.delimiter+process.env.PATH}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
  await w.click('[data-page=chat]');
  await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');
  await w.click('[data-action=newSession][data-target="'+agentId+'"]');await w.waitForSelector('.chat-agent-pick');
  await w.fill('#chatInput','KOTA_GÖREVİ dosyayı düzenle');await w.click('.conversation-send');

  // Kota hatası: sarı bekleme kutusu, geri sayım, iptal ve şimdi dene düğmeleri.
  const box=w.locator('.work-error.quota-wait');
  await box.waitFor({timeout:30000});
  assert.match(await box.textContent(),/Kota doldu/);
  assert.ok(await box.locator('[data-action=quotaCancel]').isVisible(),'iptal düğmesi görünmeli');
  assert.ok(await box.locator('[data-action=resume]').isVisible(),'şimdi dene düğmesi görünmeli');
  const st1=await state(w);const t1=st1.tasks.find(t=>t.description.startsWith('KOTA_GÖREVİ'));
  assert.equal(t1.status,'Beklemede');assert.ok(t1.quotaWait?.until>Date.now()-1000,'bekleme zamanı kaydedilmeli');
  await w.screenshot({path:'.smoke/kota-bekleme.png'});

  // Zamanlayıcı kendiliğinden aynı CLI oturumunu sürdürmeli.
  for(let i=0;;i++){
    const done=(await state(w)).tasks.some(t=>t.description.startsWith('KOTA_GÖREVİ')&&t.status==='Bitti');
    if(done)break;if(i>=300)throw Error('kota sonrası görev 60 sn içinde bitmedi');await new Promise(r=>setTimeout(r,200));
  }
  const calls=fake.calls().filter(c=>c.argv[0]==='exec'); // app-server: arka plan kota/model sorgusu, sayılmaz
  assert.equal(calls.length,2,'iki CLI çağrısı olmalı');
  assert.ok(calls[1].at-calls[0].at>=2500,'sıfırlanmadan önce yeniden denenmemeli');
  assert.ok(calls[1].argv.join(' ').includes('resume fake-thread-q'),'aynı oturum sürdürülmeli');
  assert.ok(!calls[1].input.includes('KOTA_GÖREVİ'),'görev metni yeniden gönderilmemeli');
  const t2=(await state(w)).tasks.find(t=>t.description.startsWith('KOTA_GÖREVİ'));
  assert.ok(!t2.quotaWait,'bekleme temizlenmeli');
  await w.waitForSelector('.work-error.quota-wait',{state:'detached',timeout:10000});
  assert.deepEqual(errors,[]);
  console.log('PASS kota beklemesi: geri sayım kutusu, süre dolunca aynı CLI oturumu otomatik sürdürülür, görev yeniden gönderilmez.');
}catch(e){
  const w=await app.firstWindow();const st=await state(w).catch(()=>null);
  console.error('DURUM',JSON.stringify(st?.tasks?.map(t=>({d:t.description,s:t.status,e:t.error,q:t.quotaWait}))),JSON.stringify(fake.calls().map(c=>c.argv)));
  throw e;
}finally{await app.close();fs.rmSync(fake.dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

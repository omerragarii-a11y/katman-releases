const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');

// Sahte Codex: 1. çağrı oturum açar sonra çöker; sonrakiler argümanları ve istemi kaydedip başarıyla biter.
function fakeCodex(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-codex-'));
  const pkg=path.join(dir,'node_modules','@openai','codex');fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  const log=path.join(dir,'calls.jsonl');
  fs.writeFileSync(path.join(pkg,'fake.js'),`
const fs=require('fs');
if(process.argv.includes('--version')){console.log('codex-cli 0.0.0-test');process.exit(0)}
if(process.argv.includes('app-server'))process.exit(1); // arka plan kota sorgusu: sayılmaz
let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{
  const log=${JSON.stringify(log)};const n=fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\\n').filter(Boolean).length:0;
  fs.appendFileSync(log,JSON.stringify({argv:process.argv.slice(2),input})+'\\n');
  const line=o=>console.log(JSON.stringify(o));
  line({type:'thread.started',thread_id:'fake-thread-1'});
  if(n===0){setTimeout(()=>{console.error('bağlantı koptu');process.exit(3)},300);return}
  line({type:'item.completed',item:{type:'agent_message',text:'Kaldığım yerden bitirdim.'}});
  line({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}});
});`);
  return {dir,calls:()=>fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(JSON.parse)};
}

let agentId;
const profile=require('./seeded-profile.cjs')('katman-resume-',s=>{
  s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));agentId=s.agents[0].id;return s;
});
const fake=fakeCodex();

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile,PATH:fake.dir+path.delimiter+process.env.PATH}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
  await w.click('[data-page=chat]');
  await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');
  await w.click('[data-action=newSession][data-target="'+agentId+'"]');await w.waitForSelector('.chat-agent-pick');
  await w.fill('#chatInput','ÖZGÜN_GÖREV dosyayı düzenle');await w.click('.conversation-send');

  // Çöken çalıştırma: hata kutusu + devam düğmesi görünmeli.
  const resume=w.locator('.work-error.resumable [data-action=resume]');
  await resume.waitFor({timeout:30000});
  assert.match(await resume.getAttribute('title'),/Aynı CLI oturumu/);
  await w.screenshot({path:'.smoke/devam-dugmesi.png'});

  await resume.click();
  await w.waitForSelector('.work-error',{state:'detached',timeout:30000});
  // waitForFunction bir Promise'i doğru sayar; durumu Node tarafında yokla.
  for(let i=0;;i++){
    const done=await w.evaluate(()=>window.katman.do('state').then(s=>s.tasks.some(t=>t.description.startsWith('ÖZGÜN_GÖREV')&&t.status==='Bitti')));
    if(done)break;if(i>=150)throw Error('görev 30 sn içinde bitmedi');await new Promise(r=>setTimeout(r,200));
  }
  const calls=fake.calls();
  assert.equal(calls.length,2,'iki CLI çağrısı olmalı: '+JSON.stringify(calls.map(c=>[c.argv.join(' '),c.input.slice(0,80)])));
  const second=calls[1];
  assert.ok(second.argv.join(' ').includes('resume fake-thread-1'),'aynı oturum sürdürülmeli: '+second.argv.join(' '));
  assert.ok(!second.input.includes('ÖZGÜN_GÖREV'),'görev metni yeniden gönderilmemeli');
  const st=await w.evaluate(()=>window.katman.do('state'));
  const mine=st.tasks.filter(t=>t.target===agentId);
  assert.equal(mine.length,1,'yeni kart açılmamalı');
  assert.equal(mine[0].status,'Bitti');
  assert.deepEqual(errors,[]);
  console.log('PASS kaldığı yerden devam: hata kutusunda düğme, aynı CLI oturumu, görev yeniden gönderilmez, kart tamamlanır.');
}catch(e){
  const w=await app.firstWindow();const st=await w.evaluate(()=>window.katman.do('state')).catch(()=>null);
  console.error('DURUM',JSON.stringify(st?.tasks?.map(t=>({d:t.description,s:t.status,e:t.error,n:t.native}))),JSON.stringify(fake.calls?.().map(c=>c.argv)),JSON.stringify((st?.feed||[]).slice(-12).map(f=>[f.type,f.title,String(f.detail||'').slice(0,80)])));
  throw e;
}finally{await app.close();fs.rmSync(fake.dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

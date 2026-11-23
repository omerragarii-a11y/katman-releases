const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');

// Sahte, yavaş Codex CLI (queue-smoke ile aynı yöntem): /durdur çalışan görevi yakalayabilsin.
function fakeCodex(delayMs){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-codex-'));
  const pkg=path.join(dir,'node_modules','@openai','codex');fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  fs.writeFileSync(path.join(pkg,'fake.js'),`
if(process.argv.includes('app-server'))process.exit(1); // arka plan kota sorgusu kayda karışmasın
if(process.argv.includes('--version')){console.log('codex-cli 0.0.0-test');process.exit(0)}
let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>setTimeout(()=>{
  const line=o=>console.log(JSON.stringify(o));
  line({type:'thread.started',thread_id:'fake-thread-1'});
  line({type:'item.completed',item:{type:'agent_message',text:'Tamam.'}});
  line({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}});
},${delayMs}));`);
  return dir;
}

let agentId;
const profile=require('./seeded-profile.cjs')('katman-commands-',s=>{
  s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));agentId=s.agents[0].id;return s;
});
const fakeDir=fakeCodex(20000);
const state=w=>w.evaluate(()=>window.katman.do('state'));

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile,PATH:fakeDir+path.delimiter+process.env.PATH}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
  await w.click('[data-page=chat]');
  await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');
  await w.click('[data-action=newSession][data-target="'+agentId+'"]');await w.waitForSelector('.chat-agent-pick');

  // "/" komut listesini açar, süzer; Escape kapatır.
  await w.click('#chatInput');await w.keyboard.type('/');
  await w.waitForSelector('#commandPop:not([hidden])');
  assert.equal(await w.locator('#commandPop [data-command]:visible').count(),5);
  await w.keyboard.type('du');
  assert.deepEqual(await w.locator('#commandPop [data-command]:visible').evaluateAll(e=>e.map(o=>o.dataset.command)),['durdur']);
  await w.screenshot({path:'.smoke/komutlar.png'});
  await w.keyboard.press('Escape');await w.waitForSelector('#commandPop',{state:'hidden'});

  // /yeni <ad> adlı yeni oturum açar; görev oluşturmaz.
  const before=(await state(w)).sessions.length;
  await w.fill('#chatInput','/yeni Komut denemesi');await w.click('.conversation-send');
  await w.waitForFunction(()=>window.katman.do('state').then(s=>s.sessions.some(x=>x.name==='Komut denemesi')));
  let st=await state(w);
  assert.equal(st.sessions.length,before+1);assert.equal(st.tasks.length,0,'/yeni görev açmamalı');

  // /plan <mesaj> görevi plan modunda gönderir (metin komutsuz iletilir).
  await w.fill('#chatInput','/plan Giriş ekranını incele');await w.click('.conversation-send');
  await w.waitForFunction(()=>window.katman.do('state').then(s=>s.tasks.length===1));
  st=await state(w);
  assert.equal(st.tasks[0].description,'Giriş ekranını incele');assert.equal(st.tasks[0].plan,true,'plan bayrağı açık olmalı');

  // /durdur çalışan görevi durdurur.
  await w.waitForSelector('.chat-header [data-action=stop]');
  await w.fill('#chatInput','/durdur');await w.click('.conversation-send');
  await w.waitForFunction(()=>window.katman.do('state').then(s=>s.tasks[0].status!=='Yapılıyor'),null,{timeout:15000});
  st=await state(w);assert.notEqual(st.tasks[0].status,'Bitti','durdurulan görev bitmiş sayılmamalı');
  // Durdurulan çalışma kaydı da temizlenmeli; yoksa çıkışta "görevler çalışıyor" sorusu açılır.
  await w.waitForFunction(()=>window.katman.do('state').then(s=>!s.running.length),null,{timeout:15000});

  // Yol ile başlayan mesaj komut sayılmaz; bilinmeyen komut uyarı verir ve gönderilmez.
  await w.fill('#chatInput','/bilinmez');await w.click('.conversation-send');
  await w.waitForSelector('#toast:has-text("Bilinmeyen komut")');
  assert.equal(await w.inputValue('#chatInput'),'/bilinmez','bilinmeyen komut metni silinmemeli');
  await w.fill('#chatInput','/yardim');await w.click('.conversation-send');
  await w.waitForSelector('#toast:has-text("/durdur")');
  assert.equal((await state(w)).tasks.length,1);
  assert.deepEqual(errors,[]);
  console.log('PASS / komutları: liste+süzme, /yeni adlı oturum, /plan bayrağı, /durdur, bilinmeyen komut uyarısı.');
}catch(e){
  const w=await app.firstWindow();const st=await state(w).catch(()=>null);
  console.error('DURUM',JSON.stringify(st?.tasks?.map(t=>({d:t.description,s:t.status,p:t.plan,e:t.error}))),JSON.stringify(st?.sessions));
  throw e;
}finally{
  const t0=Date.now();
  const probe=await Promise.race([app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>w.isVisible())),new Promise(r=>setTimeout(()=>r('ANA SÜREÇ YANITSIZ'),8000))]);
  console.log('PROBE',JSON.stringify(probe),Date.now()-t0,'ms');
  const fin=await (await app.firstWindow()).evaluate(()=>window.katman.do('state')).catch(e=>({err:e.message}));
  console.log('SON DURUM',JSON.stringify({running:fin.running,busy:fin.busy,tasks:fin.tasks?.map(t=>[t.description?.slice(0,30),t.status,t.queued,t.error?.slice(0,60)])}));
  const closed=await Promise.race([app.close().then(()=>true),new Promise(r=>setTimeout(()=>r(false),20000))]);
  if(!closed){
    console.error('KAPANMADI',require('node:child_process').execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object { $_.Name -in \'Katman.exe\',\'node.exe\',\'cmd.exe\' -and $_.CreationDate -gt (Get-Date).AddMinutes(-3) } | ForEach-Object { $_.ProcessId.ToString()+\' p\'+$_.ParentProcessId+\' \'+$_.Name+\' \'+(($_.CommandLine+\'\') -replace \'^(.{0,140}).*$\',\'$1\') }) -join \' ;; \'"').toString().trim());
    app.process().kill();
  }
  // Uygulama kapandıktan sonra sahte CLI'dan (görev ya da envanter el sıkışması) yetim süreç kalmamalı.
  await new Promise(r=>setTimeout(r,1500));
  const orphans=require('node:child_process').execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq \'node.exe\' -and $_.CommandLine -like \'*'+path.basename(fakeDir)+'*\' } | ForEach-Object { $_.ProcessId.ToString()+\' p\'+$_.ParentProcessId+\' \'+$_.CreationDate.ToString(\'HH:mm:ss\')+\' \'+$_.CommandLine }) -join \' ;; \'"').toString().trim();
  fs.rmSync(fakeDir,{recursive:true,force:true});
  if(orphans){console.error('YETIM SÜREÇ',orphans);process.exitCode=1}else console.log('PASS kapanışta yetim CLI süreci yok.');
}})().catch(e=>{console.error(e);process.exitCode=1});

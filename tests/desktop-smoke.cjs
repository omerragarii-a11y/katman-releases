const { _electron }=require('playwright-core');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const assert=require('node:assert/strict');
const base=path.resolve(__dirname,'..'),profile=require('./seeded-profile.cjs')('katman-desktop-'),art=path.join(base,'.smoke');
fs.mkdirSync(art,{recursive:true});
const env={...process.env,KATMAN_PROFILE:profile,GIT_AUTHOR_NAME:'Katman Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Katman Test',GIT_COMMITTER_EMAIL:'test@example.invalid'};delete env.ELECTRON_RUN_AS_NODE;
async function launch(){
  const app=await _electron.launch({executablePath:process.env.KATMAN_EXE||require('electron'),args:process.env.KATMAN_EXE?[]:[base],env,timeout:60000});
  const w=await app.firstWindow();w.on('pageerror',e=>console.error('PAGE ERROR',e.message));
  w.on('console',m=>{if(m.type()==='error')console.error('BROWSER',m.text().slice(0,400))});
  await w.waitForSelector('#diorama',{timeout:45000});return {app,w};
}
(async()=>{
  let {app,w}=await launch();const steps=[];const step=n=>{steps.push(n);console.log('OK '+n)};
  try{
    const state=()=>w.evaluate(()=>window.katman.do('state'));
    if(!process.argv.includes('--live-only')){
    await w.waitForSelector('[data-action="setup"]');await w.click('[data-action="setup"]');await w.waitForSelector('.roster .person');await w.waitForTimeout(1200);await w.screenshot({path:path.join(art,'ofis.png')});step('kurulum, gerçek Electron penceresi ve ofis');
    await w.click('[data-action="top"]');await w.click('[data-action="zoomIn"]');await w.click('[data-action="iso"]');await w.click('.person');const openChat='dialog[open] [data-action="openChat"], #officeRail [data-action="openChat"]';await w.waitForSelector(openChat);await w.click(openChat);await w.waitForSelector('#chatInput');step('kamera, ajan ayrıntısı ve sohbet');
    await w.click('[data-page="agents"]');await w.click('[data-action="agent"]');await w.fill('[name="name"]','Test Uzmanı');await w.click('dialog button[type="submit"]');await w.waitForSelector('text=Test Uzmanı');step('ajan oluşturma');
    await w.click('[data-page="office"]');await w.click('[data-action="floor"]');await w.fill('[name="name"]','Araştırma');await w.click('dialog button[type="submit"]');await w.waitForFunction(()=>document.querySelector('#floorSelect')?.options.length===2);step('kat oluşturma');
    await w.click('[data-page="tasks"]');await w.click('[data-action="task"]');await w.fill('[name="description"]','Deneme görevi\nDosya ve görsel denemesi');
    const attachment=path.join(profile,'test.png');fs.writeFileSync(attachment,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=','base64'));
    await app.evaluate(({dialog},p)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[p]})},attachment);
    await w.click('#taskContext .ctx-tools summary');await w.click('[data-action="attach"]');await w.waitForSelector('[data-preview]');await w.click('button[value="save"]');await w.waitForSelector('.taskcard');await w.click('.taskcard');await w.click('#taskRoutingToggle');await w.selectOption('[name="status"]','Kontrol');await w.click('button[value="save"]');await w.waitForSelector('[data-lane="Kontrol"] .taskcard');step('ekli kartın kaydı ve aşama geçişi');
    const project=(await state()).project;fs.writeFileSync(path.join(project,'sample.txt'),'Katman proje testi\n');
    await w.click('[data-page="files"]');await w.click('[data-action="file"][data-rel="sample.txt"]');assert.match(await w.locator('#fileContent').innerText(),/Katman proje testi/);step('proje ağacı ve dosya önizlemesi');
    await w.click('[data-page="git"]');await w.click('[data-action="initGit"]');await w.click('[data-action="stage"][data-name="sample.txt"]');await w.waitForSelector('#commitForm button:enabled');await w.fill('[name="message"]','Smoke commit');await w.click('#commitForm button');await w.waitForFunction(()=>document.querySelector('#commitForm button')?.disabled===true);step('hazırlama ve yerel Git commit');
    await w.click('[data-page="terminal"]');await w.waitForSelector('.xterm');await w.evaluate(()=>window.katman.do('termwrite',{data:"Write-Output ('KATMAN_'+'TERMINAL_OK')\r"}));await w.waitForFunction(()=>document.querySelector('#terminal')?.innerText.includes('KATMAN_TERMINAL_OK'),{},{timeout:18000}).catch(async()=>{await w.waitForTimeout(1000);const result=await w.evaluate(async()=>await window.katman.do('termwrite',{data:"Set-Content -Path terminal-ok.txt -Value passed\r"}));for(let i=0;i<50&&!fs.existsSync(path.join(project,'terminal-ok.txt'));i++)await w.waitForTimeout(100);assert.equal(fs.readFileSync(path.join(project,'terminal-ok.txt'),'utf8').trim(),'passed')});step('gerçek PowerShell terminal oturumu');
    await w.click('[data-page="motors"]');await w.waitForFunction(async()=>!(await window.katman.do('state')).scanning,{},{timeout:120000});const engines=(await state()).engines;
    console.log('MOTORS',Object.entries(engines).map(([k,e])=>[k,e.installed,e.models.length,e.auth||'—',!!e.quota]));
    }
    if(process.env.KATMAN_LIVE==='1'){
      const st=await state(),lead=st.agents[0],worker=st.agents[1];
      for(const a of [lead,worker])await w.evaluate(a=>window.katman.do('agent',a),{...a,engine:'codex',effort:'low',access:'read',write:false});
      await w.evaluate(p=>window.katman.do('team',p),{id:'smoke-team',name:'Canlı test ekibi',members:[lead.id,worker.id],lead:lead.id});
      const id=await w.evaluate(p=>window.katman.do('task',p),{title:'Kısa devir testi',description:'Lider tek bir işi yalnızca Mert adlı uzmana ver. Mert kısa bir teslim kodu seçsin ve bildirsin. Lider raporunda Mert’in ürettiği teslim kodunu aynen yazsın. Dosya işlemi, araç çağrısı veya başka ajan gerekmez.',target:'smoke-team',run:true});
      let last='',seen=new Set();const deadline=Date.now()+240000;let item;
      do{await w.waitForTimeout(1500);const v=await state();item=v.tasks.find(t=>t.id===id);const feed=v.feed.filter(x=>x.task===id);for(const f of feed)if(!seen.has(f.id)){seen.add(f.id);console.log('LIVE',f.title,v.agents.find(a=>a.id===f.agent)?.name||'',f.type==='error'?f.detail.slice(-500):'')}if(!v.running.includes(id))break}while(Date.now()<deadline);
      const v=await state();if(v.running.includes(id))await w.evaluate(id=>window.katman.do('stop',{id}),id);
      const messages=v.messages.filter(m=>m.task===id);const report=v.reports.find(r=>r.task===id);fs.writeFileSync(path.join(art,'handoff.json'),JSON.stringify({status:item.status,error:item.error,messages:messages.map(m=>({who:v.agents.find(a=>a.id===m.who)?.name||'Sen',text:m.text})),report:report?.text},null,2));
      assert.equal(item.status,'Bitti',item.error);const reply=messages.find(m=>m.who===worker.id)?.text;assert.ok(reply);assert.ok(report?.text);console.log('WORKER',reply.slice(0,150),'REPORT',report.text.slice(0,550));step('canlı Codex lider → uzman → lider teslimi');
    }
    await app.close();({app,w}=await launch());const restored=await state();
    if(process.argv.includes('--live-only'))assert.ok(restored.reports.some(r=>r.title==='Kısa devir testi'));
    else {assert.ok(restored.tasks.some(t=>t.title==='Deneme görevi'&&t.status==='Kontrol'&&t.files.length===1));assert.ok(restored.floors.includes('Araştırma'))}
    step('yeniden açılışta ofis ve çalışma kayıtları korundu');
  }finally{await app.close().catch(()=>{})}
  console.log('PASS',steps.length);
})().catch(e=>{console.error(e);process.exitCode=1});


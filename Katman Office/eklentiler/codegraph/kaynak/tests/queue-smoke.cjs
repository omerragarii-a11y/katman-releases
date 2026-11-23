const {_electron}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');

// Sahte Codex CLI: `release` dosyası oluşana kadar cevap vermez (zamanlamadan bağımsız): PATH'in başına konur; engine.cjs `<id>.cmd` + node_modules/<pkg> bin yolunu izler.
function fakeCodex(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-fake-codex-'));
  const pkg=path.join(dir,'node_modules','@openai','codex');fs.mkdirSync(pkg,{recursive:true});
  fs.writeFileSync(path.join(dir,'codex.cmd'),'@echo off\r\n');
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'fake.js'}}));
  fs.writeFileSync(path.join(pkg,'fake.js'),`
if(process.argv.includes('--version')){console.log('codex-cli 0.0.0-test');process.exit(0)}
if(process.argv.includes('app-server'))process.exit(1);
const gate=require('path').join(__dirname,'release');
let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{const t=setInterval(()=>{if(!require('fs').existsSync(gate))return;clearInterval(t);
  const line=o=>console.log(JSON.stringify(o));
  line({type:'thread.started',thread_id:'fake-thread-1'});
  line({type:'item.completed',item:{type:'agent_message',text:'Tamam, işlendi.'}});
  line({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}});
},100)});`);
  return dir;
}

let agentId;
const profile=require('./seeded-profile.cjs')('katman-queue-',s=>{
  s.agents=s.agents.map(a=>({...a,engine:'codex',enabled:true}));agentId=s.agents[0].id;return s;
});
const fakeDir=fakeCodex();
const release=()=>fs.writeFileSync(path.join(fakeDir,'node_modules','@openai','codex','release'),'');
const send=async(w,text)=>{await w.fill('#chatInput',text);await w.click('.conversation-send')};
const queued=w=>w.$$eval('.queue-item .queue-text',els=>els.map(e=>e.textContent));

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile,PATH:fakeDir+path.delimiter+process.env.PATH}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
  await w.click('[data-page=chat]');
  await w.click('[data-action=chatMode][data-mode=individual]');await w.click('.session-new summary');
  await w.click('[data-action=newSession][data-target="'+agentId+'"]');await w.waitForSelector('.chat-agent-pick');
  assert.match(await w.locator('.conversation-send').textContent(),/Gönder/);

  await send(w,'Birinci iş');
  await w.waitForSelector('.conversation-send:has-text("Sıraya ekle")');
  assert.equal(await w.locator('.conversation-send').isDisabled(),false,'meşgulken gönder düğmesi açık kalmalı');

  await send(w,'İkinci iş');await send(w,'Üçüncü iş');
  await w.waitForFunction(()=>document.querySelectorAll('.queue-item').length===2);
  assert.deepEqual(await queued(w),['İkinci iş','Üçüncü iş'],'sıra eski önce olmalı');
  assert.match(await w.locator('.queue-list header').textContent(),/Sırada 2 mesaj/);
  await w.screenshot({path:'.smoke/mesaj-kuyrugu.png'});

  await w.click('.queue-item:has-text("Üçüncü iş") [data-action=unqueue]');
  await w.waitForFunction(()=>document.querySelectorAll('.queue-item').length===1);
  assert.deepEqual(await queued(w),['İkinci iş']);

  release();
  // Birinci iş bitince ikinci kendiliğinden başlamalı, sonra kuyruk boşalmalı.
  await w.waitForSelector('.queue-list',{state:'detached',timeout:30000});
  await w.waitForSelector('.conversation-send:has-text("Gönder")',{timeout:30000});
  const st=await w.evaluate(()=>window.katman.do('state'));
  const mine=st.tasks.filter(t=>t.target===agentId);
  assert.deepEqual(mine.map(t=>t.description).sort(),['Birinci iş','İkinci iş'],'çıkarılan mesaj hiç çalışmamalı');
  assert.ok(mine.every(t=>t.status==='Bitti'&&!t.queued),'iki iş de bitmeli: '+JSON.stringify(mine.map(t=>[t.status,t.error])));
  const users=st.messages.filter(m=>m.target===agentId&&m.who==='user').map(m=>m.text);
  assert.deepEqual(users,['Birinci iş','İkinci iş'],'mesajlar sırayla iletilmeli');
  assert.deepEqual(errors,[]);
  console.log('PASS mesaj kuyruğu: meşgulken sıraya alma, sıra düzeni, sıradan çıkarma, otomatik sırayla gönderim.');
}catch(e){
  const w=await app.firstWindow();const st=await w.evaluate(()=>window.katman.do('state')).catch(()=>null);
  console.error('DURUM',JSON.stringify(st?.tasks?.map(t=>({d:t.description,s:t.status,q:t.queued,e:t.error,ses:t.session}))),JSON.stringify(st?.messages?.map(m=>[m.who==='user'?'U':'A',m.text.slice(0,12),m.time%100000])),await w.locator('.toast,[role=alert]').allTextContents().catch(()=>[]));
  throw e;
}finally{await app.close();fs.rmSync(fakeDir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

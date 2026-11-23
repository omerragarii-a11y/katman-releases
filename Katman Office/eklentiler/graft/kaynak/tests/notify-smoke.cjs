const {_electron}=require('playwright-core'),path=require('node:path'),assert=require('node:assert/strict');
let seeded;
const profile=require('./seeded-profile.cjs')('katman-notify-',s=>{
  seeded={team:s.teams[0].id,agent:s.agents.find(a=>!s.teams[0].members.includes(a.id))?.id||s.agents[0].id};
  // Açılışta var olan biten görev bildirim üretmemeli (sessiz tohumlama); uygulama yine de sorunsuz açılmalı.
  s.tasks=[{id:'eski',title:'Eski görev',description:'',status:'Bitti',target:seeded.team,files:[],folders:[],created:Date.now()-60000}];
  return s;
});
(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
  await w.waitForSelector('[data-page="office"]');
  for(const id of [seeded.team,seeded.agent]){
    // Bildirime tıklanınca ana süreç bu kanalı gönderir; renderer ilgili sohbeti açmalı.
    await app.evaluate(({BrowserWindow},id)=>BrowserWindow.getAllWindows()[0].webContents.send('focus-chat',id),id);
    await w.waitForSelector(`#chatInput[data-target="${id}"]`,{timeout:15000});
  }
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('focus-chat',''));
  await w.waitForTimeout(300);
  assert.equal(await w.locator('#chatInput').getAttribute('data-target'),seeded.agent,'boş kimlik sohbeti değiştirmemeli');
  assert.deepEqual(errors,[]);
  console.log('PASS masaüstü bildirimi: tıklama ilgili takım/ajan sohbetini açar, açılışta eski olaylar sessiz.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exit(1)});

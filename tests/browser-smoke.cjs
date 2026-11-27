// Tarayıcı paneli smoke testi: yerleşik WebContentsView panel yuvasına oturuyor mu (%100 ve %125 arayüz zoom).
const { _electron }=require('playwright-core');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'..'),profile=require('./seeded-profile.cjs')('katman-browser-'),art=path.join(base,'.smoke');
fs.mkdirSync(art,{recursive:true});
const env={...process.env,KATMAN_PROFILE:profile};delete env.ELECTRON_RUN_AS_NODE;
const TOLERANCE_PX=3;

const viewBounds=app=>app.evaluate(({BrowserWindow})=>{
  const w=BrowserWindow.getAllWindows()[0];const kids=w.contentView.children||[];
  const v=kids.find(c=>c.webContents&&c.webContents.id!==w.webContents.id);
  return v?{...v.getBounds(),url:v.webContents.getURL()}:null;
});
const slotBounds=w=>w.evaluate(()=>{
  const s=document.querySelector('#kbNativeSlot');if(!s)return null;const r=s.getBoundingClientRect();
  return {x:r.left,y:r.top,width:r.width,height:r.height};
});

async function expectAligned(app,w,zoom,label){
  await w.waitForTimeout(700);
  const slot=await slotBounds(w),view=await viewBounds(app);
  assert.ok(slot,'panel yuvası bulunamadı ('+label+')');assert.ok(view,'yerleşik görünüm bulunamadı ('+label+')');
  const f=zoom/100;
  for(const k of ['x','y','width','height'])
    assert.ok(Math.abs(slot[k]*f-view[k])<=TOLERANCE_PX,`${label}: ${k} yuva=${(slot[k]*f).toFixed(1)} görünüm=${view[k]}`);
  console.log('OK',label,JSON.stringify({slot,view}));
}

(async()=>{
  const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8'});r.end('<title>Katman Tarayıcı Testi</title><h1>KATMAN_BROWSER_OK</h1>')});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/';
  const app=await _electron.launch({executablePath:process.env.KATMAN_EXE||require('electron'),args:process.env.KATMAN_EXE?[]:[base],env,timeout:60000});
  try{
    const w=await app.firstWindow();w.on('pageerror',e=>console.error('PAGE ERROR',e.message));
    await w.waitForSelector('#diorama',{timeout:45000});
    // Tarayıcı paneli sohbet sayfasına yerleşir: kurulum -> ajan -> sohbet.
    await w.click('[data-action="setup"]');await w.waitForSelector('.roster .person');await w.click('.person');
    const openChat='dialog[open] [data-action="openChat"], #officeRail [data-action="openChat"]';
    await w.waitForSelector(openChat);await w.click(openChat);await w.waitForSelector('.conversation-grid');
    await w.evaluate(()=>window.katman.do('uiZoom',{zoom:100}));
    await w.evaluate(()=>window.katman.do('browser',{op:'open'}));
    await w.evaluate(u=>window.katman.do('browser',{op:'navigate',url:u}),url);
    await w.waitForSelector('#kbNativeSlot',{timeout:20000});
    for(let i=0;i<50;i++){const v=await viewBounds(app);if(v&&v.url.startsWith(url)&&v.width>0)break;await w.waitForTimeout(200)}
    await expectAligned(app,w,100,'zoom %100');
    await w.evaluate(()=>window.katman.do('uiZoom',{zoom:125}));
    await expectAligned(app,w,125,'zoom %125');
    await w.screenshot({path:path.join(art,'browser.png')});
    console.log('BROWSER SMOKE PASS');
  }catch(e){console.error('BROWSER SMOKE FAIL',e.message);process.exitCode=1}
  finally{await app.close().catch(()=>{});server.close()}
})();

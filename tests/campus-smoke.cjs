const {_electron}=require('playwright-core'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-campus-')},timeout:25000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(18000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.waitForSelector('.scene-exterior:has-text("Basketbol")');
  await page.locator('aside.nav [data-action=notebook]').click();
  await page.waitForSelector('dialog h2:has-text("Proje not defteri")');
  await page.locator('dialog [data-action=close]').click();assert.equal(await page.locator('.scene-exterior:visible').count(),3);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('[data-action=top]').click();
  await page.waitForSelector('.scene-park:has-text("Ortak koridor")');
  const moving=page.locator('.scene-name[data-walking=true]').first();
  await moving.waitFor({state:'attached'});
  const at=await moving.evaluate(el=>el.style.transform);
  await page.waitForFunction(previous=>[...document.querySelectorAll('.scene-name[data-walking=true]')].some(el=>el.style.transform!==previous),at);
  await page.screenshot({path:'.smoke/kampus-koridor.png'});
  await page.locator('[data-action=iso]').click();
  console.log('PASS reduced-motion walking and shared corridor');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.campus-settings summary').click();
  await page.selectOption('#campusWeather','rain');await page.waitForSelector('.scene-rain',{state:'visible'});
  await page.uncheck('#campusOutside');await page.waitForSelector('.scene-exterior',{state:'hidden'});await page.waitForSelector('.scene-rain',{state:'hidden'});
  await page.check('#campusOutside');await page.selectOption('#campusWeather','clear');await page.locator('.campus-settings summary').click();
  console.log('PASS exterior, weather and office filters');
  await page.evaluate(async()=>{
    const api=window.katman.do,state=await api('state'),team=state.teams[0];
    for(const name of ['Deniz','Aras'])await api('agent',{name,floor:1,role:state.agents[1].role,engine:state.agents[1].engine,enabled:true});
    const next=await api('state');await api('team',{...team,members:next.agents.map(a=>a.id)});
  });
  await page.waitForFunction(()=>document.querySelectorAll('.scene-agent-status').length===6);
  await page.waitForSelector('.scene-name[data-activity=basket],.scene-name[data-activity=football]',{state:'attached',timeout:90000});
  const watcher=page.locator('.scene-name[data-activity=basket],.scene-name[data-activity=football]').first();
  assert.match(await watcher.locator('small').textContent(),/izliyor/);
  console.log('PASS agent watches the game, notebook entry opens');
  assert.deepEqual(errors,[]);
 }catch(error){console.error(error);process.exitCode=1}
 finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,5000))]);process.exit(process.exitCode||0)}
})().catch(error=>{console.error(error);process.exit(1)});

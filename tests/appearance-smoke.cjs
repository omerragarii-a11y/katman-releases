const {_electron}=require('playwright-core'),fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
(async()=>{
 const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:require('./seeded-profile.cjs')('katman-character-')},timeout:25000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(18000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.locator('[data-page=agents]').click();
  const portrait=page.locator('.grid-cards .avatar').first();
  const originalPortrait=await portrait.getAttribute('src');
  await page.locator('[data-action=agent][data-id]').first().click();
  const settings=page.locator('[data-character-part]');
  assert.equal(await settings.count(),8);
  const preview=()=>page.locator('#agentAppearance canvas').evaluate(e=>e.toDataURL());
  const before=await preview();
  const chosen={hairStyle:9,hairColor:8,eyeColor:5,skinColor:8,headwear:3,top:8,bottoms:6,shoes:2};
  for(const [key,value] of Object.entries(chosen)){
   const field=page.locator('[data-character-part='+key+']');
   assert.ok((await field.locator('option').count())>=11);
   await field.selectOption(String(value));
  }
  assert.notEqual(await preview(),before);
  await page.screenshot({path:'.smoke/karakter-atolyesi.png'});
  await page.locator('dialog button[type=submit]').click();
  await page.waitForSelector('dialog',{state:'hidden'});
  const saved=await page.evaluate(async()=> (await window.katman.do('state')).agents[0]);
  assert.deepEqual(saved.details,chosen);
  await page.waitForFunction(original=>document.querySelector('.grid-cards .avatar')?.getAttribute('src')!==original,originalPortrait);
  await page.locator('[data-action=agent][data-id]').first().click();
  for(const [key,value] of Object.entries(chosen))assert.equal(await page.locator('[data-character-part='+key+']').inputValue(),String(value));
  await page.locator('[data-random]').click();
  assert.notEqual(await preview(),before);
  assert.deepEqual(errors,[]);console.log('PASS customization options, preview, save, reopen and randomize');
 }catch(error){console.error(error);process.exitCode=1}
 finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,5000))]);process.exit(process.exitCode||0)}
})().catch(error=>{console.error(error);process.exit(1)});

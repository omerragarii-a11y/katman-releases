const {_electron}=require('playwright-core'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const profile=require('./seeded-profile.cjs')('katman-filelink-',s=>{
  const team=s.teams[0],[a]=team.members,t=Date.now()-60000;
  s.tasks=[{id:'fl',title:'Girişi düzelt',description:'Girişi düzelt',target:team.id,status:'Bitti',session:'',files:[],folders:[],created:t}];
  s.feed=[{id:'e1',time:t+1000,type:'tool',agent:a,task:'fl',title:'düzenleme',detail:'src/giris.js',tool:'Edit',kind:'düzenleme',target:'src/giris.js'}];
  s.reports=[{id:'r1',time:t+5000,task:'fl',target:team.id,title:'Girişi düzelt',text:'Giriş düzeldi',files:['src/giris.js','yok.js']}];
  return s;
});
// Gerçek bir Git deposu: commit edilmiş dosyada bekleyen değişiklik.
const project=path.join(profile,'Stüdyo'),git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',...args],{cwd:project,stdio:'pipe'});
fs.mkdirSync(path.join(project,'src'));
fs.writeFileSync(path.join(project,'src','giris.js'),'const eski=1;\n');
git('init','-q');git('add','.');git('commit','-qm','ilk');
fs.writeFileSync(path.join(project,'src','giris.js'),'const yeni=2;\n');

(async()=>{const app=await _electron.launch({executablePath:path.resolve('dist/Katman/Katman.exe'),env:{...process.env,KATMAN_PROFILE:profile}});
try{const w=await app.firstWindow();const errors=[];w.on('pageerror',e=>errors.push(e.message));
 // Rapor kartı: düzenlenen dosyalar bağlantı olarak listelenir.
 await w.click('[data-page=reports]');await w.waitForSelector('.record .file-links');
 assert.equal(await w.locator('.record .file-link').count(),2,'raporda iki dosya bağlantısı olmalı');
 // Bağlantı → Git sayfası, doğru dosya seçili, fark görünür.
 await w.click('.record .file-link[data-name="src/giris.js"]');
 await w.waitForSelector('#gitDiff pre.code');
 const diff=await w.locator('#gitDiff').textContent();
 assert.match(diff,/-const eski=1;/);assert.match(diff,/\+const yeni=2;/);
 assert.equal(await w.locator('#gitBox [data-action="diff"].active').getAttribute('data-name'),'src/giris.js');
 await w.screenshot({path:'.smoke/dosya-baglantisi.png'});
 // Değişikliği olmayan dosya: açıklayıcı bildirim, hata yok.
 await w.click('[data-page=reports]');await w.waitForSelector('.record .file-link');
 await w.click('.record .file-link[data-name="yok.js"]');
 await w.waitForFunction(()=>/bekleyen değişiklik yok/.test(document.body.innerText));
 assert.deepEqual(errors,[]);console.log('PASS dosya bağlantısı: rapordan Git farkına geçiş, seçili dosya, değişmemiş dosya bildirimi.');
}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});

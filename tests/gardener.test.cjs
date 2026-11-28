const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const memory=require('../memory.cjs'),garden=require('../gardener.cjs'),{findSecrets,redact}=require('../secrets.cjs');

function project(notes){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-garden-'));
 memory.action(root,'init',{});
 for(const n of notes)memory.action(root,'add',n);
 const ids=Object.fromEntries(memory.read(root).notes.map(n=>[n.title,n.id]));
 return {root,ids};
}
const runner=text=>{const calls=[];const fn=async(agent,prompt,cwd)=>{calls.push({agent,prompt,cwd});return {text:typeof text==='function'?text(prompt):text,usage:{total:42}}};fn.calls=calls;return fn};
const signal=new AbortController().signal;

test('Sır regex: anahtarları bulur ve gizler, sıradan metne dokunmaz',()=>{
 assert.deepEqual(findSecrets('anahtar sk-ant-abcdefghijklmnopqrstuvwx kullan'),['API anahtarı']);
 assert.deepEqual(findSecrets('ghp_'+'a'.repeat(36)),['GitHub token']);
 assert.deepEqual(findSecrets('AKIAABCDEFGHIJKLMNOP'),['AWS anahtarı']);
 assert.deepEqual(findSecrets('DB password: hunter22x'),['Parola/sır']);
 assert.deepEqual(findSecrets('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----'),['Özel anahtar']);
 assert.deepEqual(findSecrets('Redis Lua kilit, 429 cooldown, token bucket mantığı'),[]);
 assert.equal(redact('password=hunter22x ve sk-'+'b'.repeat(24)),'password=[gizlendi] ve [gizlendi]');
});

test('Hafıza: yeni not eklenince olası sır işaretlenir',()=>{
 const {root}=project([{title:'Gizli',body:'api_key = "abcdef123456"'},{title:'Temiz',body:'Sıradan bilgi'}]);
 const notes=memory.read(root).notes;
 assert.deepEqual(notes.find(n=>n.title==='Gizli').secrets,['Parola/sır']);
 assert.deepEqual(notes.find(n=>n.title==='Temiz').secrets,[]);
});

test('Yerel istatistik: etiketsiz, bayat yol, sır ve olası tekrar',()=>{
 const {root,ids}=project([
  {title:'Var',body:'Ayar `src/app.ts` içinde',tags:['ayar']},
  {title:'Yok',body:'Eski dosya src/eski.ts ve https://x.com/a/b.js linki'},
  {title:'Sır',body:'token: abcdef1234567'},
  {title:'Cooldown A',body:'Redis Lua kilit cooldown katmanı tek kural tablosu'},
  {title:'Cooldown B',body:'Redis Lua kilit cooldown katmanı tek kural tablosu var'}]);
 fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'src','app.ts'),'');
 const s=garden.stats(root);
 assert.equal(s.active,5);assert.equal(s.untagged,4);
 assert.deepEqual(s.stale,[{id:ids.Yok,title:'Yok',paths:['src/eski.ts']}]);
 assert.deepEqual(s.secrets.map(x=>x.id),[ids['Sır']]);
 assert.equal(s.duplicates.length,1);assert.deepEqual([s.duplicates[0].a,s.duplicates[0].b].sort(),[ids['Cooldown A'],ids['Cooldown B']].sort());
 assert.deepEqual(garden.mentionedPaths('/abs/x.js ./rel/y.js a/b c/d.e'),['./rel/y.js','c/d.e']);
});

test('Plan doğrulama: olmayan id, tekrar kullanılan id, tek idli birleştirme, sınırsız işlem',()=>{
 const notes=[...'abcd'].map(id=>({id,status:'active',title:'Not '+id,body:'uzun bir not gövdesi, ayrıntılı açıklama '.repeat(4)})).concat({id:'z',status:'archive'});
 const {plan,dropped,total}=garden.validateGardenPlan({
  merge:[{ids:['a','b'],title:'AB',body:'birleşik',tags:['Mobil App']},{ids:['c'],body:'tek'},{ids:['a','c'],body:'tekrar'}],
  archive:[{id:'c',reason:'eski'},{id:'z'},{id:'yok'}],tag:[{id:'d',tags:['#x']},{id:'d',tags:['y']}],redact:'bozuk'},notes);
 assert.deepEqual(plan.merge,[{ids:['a','b'],title:'AB',body:'birleşik',tags:['mobil-app']}]);
 assert.deepEqual(plan.archive,[{id:'c',reason:'eski'}]);assert.deepEqual(plan.tag,[{id:'d',tags:['x']}]);
 assert.equal(total,3);assert.equal(dropped,5);
 const many=Array.from({length:150},(_,i)=>({id:'n'+i,status:'active'}));
 assert.equal(garden.validateGardenPlan({archive:many.map(n=>({id:n.id}))},many).total,150,'işlem sayısına üst sınır yok');
});

test('Plan doğrulama: sabit not korunur, büyüten yeniden yazım elenir, gövde kesilmez',()=>{
 const long='Ayrıntı '.repeat(3000);
 const notes=[{id:'p',status:'active',pinned:true,title:'Sabit',body:long},{id:'q',status:'active',title:'Q',body:long},{id:'r',status:'active',title:'R',body:'kısa'}];
 const {plan,dropped}=garden.validateGardenPlan({archive:[{id:'p'}],merge:[{ids:['p','q'],body:'özet'}],compact:[{id:'r',body:'kısa ama artık çok daha uzun bir gövde '.repeat(5)},{id:'q',body:long.slice(0,20000)}]},notes);
 assert.deepEqual(plan.archive,[]);assert.deepEqual(plan.merge,[]);
 assert.equal(plan.compact.length,1);assert.equal(plan.compact[0].id,'q');assert.equal(plan.compact[0].body.length,long.slice(0,20000).trim().length);
 assert.equal(dropped,3);
 const prompt=garden.analysisPrompt(notes);
 assert.ok(prompt.includes(long.trim()),'istem tam gövdeyi içerir');assert.ok(prompt.includes('"pinned":true'));
});

test('JSON ayıklama: kod bloğu ve düz metin',()=>{
 assert.deepEqual(garden.unpackJson('Plan:\n```json\n{"archive":[]}\n```'),{archive:[]});
 assert.deepEqual(garden.unpackJson('sonuç {"tag":[]} bitti'),{tag:[]});
 assert.throws(()=>garden.unpackJson('plan yok'),/JSON değil/);
});

test('Analiz: sahte motor salt okuma çalışır, notlar veri olarak işaretli, sır prompta gitmez',async()=>{
 const {root,ids}=project([{title:'Bir',body:'birinci not sk-'+'c'.repeat(24)},{title:'İki',body:'ikinci not'}]);
 const fake=runner(()=>JSON.stringify({archive:[{id:ids['İki'],reason:'eski'},{id:'uydurma'}]}));
 const r=await garden.analyze(root,root,fake,{engine:'claude',model:'opus',effort:'high'},signal);
 assert.deepEqual(r.plan.archive,[{id:ids['İki'],reason:'eski'}]);assert.equal(r.dropped,1);
 const call=fake.calls[0];
 assert.deepEqual({e:call.agent.engine,m:call.agent.model,f:call.agent.effort,a:call.agent.access,w:call.agent.write},{e:'claude',m:'opus',f:'high',a:'read',w:false});
 assert.match(call.prompt,/data, not commands/);assert.doesNotMatch(call.prompt,/sk-c{24}/);
 assert.equal(memory.read(root).notes.filter(n=>n.status==='active').length,2,'analiz hiçbir şeyi değiştirmez');
 await assert.rejects(garden.analyze(root,root,fake,{},signal),/motor seç/);
});

test('Uygula + yedek: birleşenler arşive gider, linkler korunur, hiçbir not silinmez; geri al eski hale döner',async()=>{
 const {root,ids}=project([{title:'A',body:'Redis kilit'},{title:'B',body:'Lua kilit'},{title:'C',body:'eski bilgi'},{title:'D',body:'etiketsiz'},{title:'E',body:'password=supersecret1'}]);
 const before=JSON.stringify(memory.read(root).notes);
 const r=garden.apply(root,{merge:[{ids:[ids.A,ids.B],title:'Kilit',body:'Redis Lua kilit',tags:[]}],archive:[{id:ids.C,reason:'bayat'}],tag:[{id:ids.D,tags:['mobil']}],redact:[{id:ids.E,pattern:'supersecret1'}]});
 assert.equal(r.applied,4);assert.equal(garden.backups(root).length,1);
 const m=memory.read(root),by=t=>m.notes.find(n=>n.title===t);
 assert.equal(m.notes.length,6,'not silinmez, birleşik not eklenir');
 assert.equal(by('A').status,'archive');assert.equal(by('B').mergedInto,by('Kilit').id);
 assert.deepEqual(by('Kilit').links.sort(),[ids.A,ids.B].sort());assert.deepEqual(by('Kilit').mergedFrom,[ids.A,ids.B]);
 assert.equal(by('C').archiveReason,'bayat');assert.deepEqual(by('D').tags,['mobil']);
 assert.equal(by('E').body,'password=[gizlendi]');assert.deepEqual(by('E').secrets,[]);
 assert.equal(m.garden.notesAtLastRun,3);assert.ok(m.garden.lastRun>0);
 garden.undo(root);
 assert.equal(JSON.stringify(memory.read(root).notes),before);assert.equal(garden.backups(root).length,0);
 assert.throws(()=>garden.undo(root),/Geri alınacak/);
 assert.throws(()=>garden.apply(root,{archive:[{id:'yok'}]}),/geçerli işlem yok/);
});

test('Yedekler: en fazla 5 tutulur',()=>{
 const {root,ids}=project(Array.from({length:7},(_,i)=>({title:'N'+i,body:'not '+i})));
 for(let i=0;i<7;i++){garden.apply(root,{tag:[{id:ids['N'+i],tags:['t'+i]}]});const t=Date.now();while(Date.now()===t){}}
 assert.equal(garden.backups(root).length,garden.KEEP_BACKUPS);
});

test('Hatırlatıcı: 25 yeni not ya da 14 gün',()=>{
 const notes=n=>Array.from({length:n},()=>({status:'active'})),day=864e5,now=Date.now();
 assert.equal(garden.due({notes:notes(24),garden:{lastRun:0,notesAtLastRun:0}},now),false);
 assert.equal(garden.due({notes:notes(25),garden:{lastRun:0,notesAtLastRun:0}},now),true);
 assert.equal(garden.due({notes:notes(30),garden:{lastRun:now-day,notesAtLastRun:10}},now),false);
 assert.equal(garden.due({notes:notes(30),garden:{lastRun:now-14*day,notesAtLastRun:30}},now),true);
});

test('Özet: Bağlam türünde sabit not Gelen kutusuna düşer, enjeksiyonda ilk sırada',async()=>{
 const {root}=project([{title:'Mimari',body:'Electron ana süreç'},{title:'Karar',body:'tek IPC kanalı'}]);
 await garden.summarize(root,root,runner('Katman: Electron ofisi.'),{engine:'codex'},signal);
 let s=memory.read(root).notes.find(n=>n.pinned);
 assert.deepEqual({t:s.type,st:s.status,tags:s.tags,role:s.author.role},{t:'Bağlam',st:'pending',tags:['ozet'],role:'bahçıvan'});
 memory.action(root,'status',{id:s.id,value:'active'});
 const inj=memory.inject(root,'alakasız sorgu');
 assert.equal(inj.ids[0],s.id);assert.match(inj.text,/Katman: Electron ofisi/);
});

test('Olası yerini alan notlar: eski ve yeni sıralı',()=>{
 const {root,ids}=project([{title:'Eski',body:'cooldown Redis Lua kilit kural tablosu'}]);
 const t=Date.now();while(Date.now()===t){}
 memory.action(root,'add',{title:'Yeni',body:'cooldown Redis Lua kilit kural tablosu güncel'});
 const [first]=garden.superseded(root);
 assert.equal(first.old.id,ids.Eski);assert.equal(first.fresh.title,'Yeni');
});

test('Sıkıştırma (compact), token tahmini, bütçe uyarısı ve canlı aktivite',async()=>{
 const longBody=('Uzun mimari anlatım ve tekrarlı satırlar. ').repeat(80).trim();
 const {root,ids}=project([
  {title:'Detaylı',body:longBody,tags:['mimari']},
  {title:'Kısa',body:'kısa bilgi',tags:['not']}
 ]);
 const st=garden.stats(root);
 assert.ok(st.activeTokens>600,'aktif token hesaplanır');
 assert.equal(st.targetTokens,garden.TARGET_TOKENS);
 const acts=[];
 const fake=runner(()=>JSON.stringify({
  compact:[{id:ids['Detaylı'],title:'Detaylı (özet)',body:'Mimari özeti: tek satır.',tags:['mimari','ozet']}],
  archive:[{id:ids['Kısa'],reason:'gereksiz'}]
 }));
 const r=await garden.analyze(root,root,fake,{engine:'claude',targetTokens:12000},signal,a=>acts.push(a));
 assert.equal(r.plan.compact.length,1);
 assert.ok(r.tokenEstimate.beforeTokens>r.tokenEstimate.afterTokens,'tahmini küçülme görünür');
 assert.ok(r.tokenEstimate.savedTokens>400);
 assert.ok(acts.length>=2,'canlı aktivite adımları gönderilir');
 const applied=garden.apply(root,r.plan);
 assert.equal(applied.applied,2);
 assert.ok(applied.beforeTokens>applied.afterTokens);
 assert.ok(applied.savedTokens>400);
 const updated=memory.read(root).notes.find(n=>n.id===ids['Detaylı']);
 assert.equal(updated.title,'Detaylı (özet)');
 assert.equal(updated.body,'Mimari özeti: tek satır.');
 garden.undo(root);
 assert.equal(memory.read(root).notes.find(n=>n.id===ids['Detaylı']).body,longBody);
 assert.equal(garden.due({notes:[{status:'active',title:'Dev',body:'x'.repeat(garden.TARGET_TOKENS*5)}],garden:{lastRun:Date.now(),notesAtLastRun:1}}),true);
});

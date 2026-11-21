const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const mem=require('../memory.cjs'),{Office,fresh}=require('../office.cjs');
test('Proje hafızası açık onay, arşiv ve tekrar önleme kurallarına uyar',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-not-'));assert.equal(mem.context(root,'login'),'');assert.equal(fs.existsSync(mem.dir(root)),false);
 mem.action(root,'init',{});const task={id:'a',title:'Kimlik'};mem.suggest(root,task,'Karar: login doğrulaması gerekli',[]);let n=mem.read(root).notes[0];assert.equal(n.status,'pending');assert.equal(mem.context(root,'login'),'');
 mem.action(root,'status',{id:n.id,value:'active'});assert.match(mem.context(root,'login'),/doğrulaması/);mem.suggest(root,task,n.body,[]);assert.equal(mem.read(root).notes.length,1);mem.action(root,'status',{id:n.id,value:'archive'});assert.equal(mem.context(root,'login'),'');
 mem.action(root,'auto',{value:true});mem.suggest(root,task,'Ders: Kalıcı karar',[]);assert.match(mem.context(root,''),/Kalıcı karar/);
});
test('Takım raporundaki Karar ve Ders birlikte öneri olur, tekrar etmez',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-not-'));mem.action(root,'init',{});const task={id:'t',title:'Takım işi'};
 mem.suggest(root,task,'Özet\nKarar: API sürümü v2\nDers: Testleri paralel çalıştırma',[{task:'t',status:'Kaydedildi',title:'API sürümü v2'}]);
 const notes=mem.read(root).notes;assert.equal(notes.length,2);assert.deepEqual(notes.map(n=>n.type).sort(),['Ders','Karar']);assert.ok(notes.every(n=>n.status==='pending'));
});
test('Oturumlar yalıtılır, motor oturumu korunur ve kullanıcı metni tek kez kaydedilir',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-oturum-')),s=fresh(root),a=s.agents[0],calls=[];
 const office=new Office(s,()=>{},async(agent,prompt)=>{calls.push({resume:agent.resumeId,prompt});return {text:'Tamam',sessionId:'s-'+calls.length,usage:{input_tokens:2,output_tokens:3},cost:.001}});
 for(const [i,session] of ['A','A','B'].entries()){const t={id:'t'+i,title:'Gizli '+i,description:'Gizli '+i,session,files:[]};s.tasks.push(t);await office.start(t,a.id);assert.equal(t.metrics[0].tokens,5)}
 assert.equal(calls[1].resume,'s-1');assert.equal(calls[2].resume,undefined);assert.doesNotMatch(calls[2].prompt,/Gizli 0/);assert.equal(s.messages[0].text,'Gizli 0');
});

test('Project memory migrates the old JSON and writes an approved-note summary',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-memory-migration-'));
 fs.mkdirSync(mem.dir(root));
 const old=path.join(mem.dir(root),'hafiza.json');
 fs.writeFileSync(old,JSON.stringify({active:true,auto:false,plugins:{},notes:[{id:'old',status:'active',type:'Karar',title:'Eski kayıt',body:'Onaylanan ayrıntı'}]}));
 assert.equal(mem.open(root).notes[0].id,'old');
 assert.equal(JSON.parse(fs.readFileSync(path.join(mem.location(root),'index.json'),'utf8')).notes.length,1);
 assert.match(fs.readFileSync(path.join(mem.location(root),'MEMORY.md'),'utf8'),/Onaylanan ayrıntı/);
 assert.ok(fs.existsSync(old));
});
test('Takımın oturum tur sınırı sonraki model çağrısını durdurur',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-team-limits-'));
 const s=fresh(root),team=s.teams[0],dev=s.agents[1];
 team.limits={steps:3,turns:1,parallel:false,reviews:0};
 let calls=0;
 const office=new Office(s,()=>{},async()=>{
  calls++;return {text:JSON.stringify({plan:'Kısa plan',jobs:[{id:'implement',agent:dev.id,task:'Değişikliği hazırla',after:[]}]})};
 });
 const task={id:'budget',title:'Görev',description:'Görev',files:[]};
 require('./plan-helper.cjs').approvePlans(office);
 await office.start(task,team.id);
 assert.equal(calls,1);assert.equal(task.status,'Beklemede');assert.match(task.error,/tur sınırı/);
});

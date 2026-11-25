const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const mem=require('../memory.cjs'),{Office,fresh}=require('../office.cjs');
test('Proje hafızası açık onay, arşiv ve tekrar önleme kurallarına uyar',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-not-'));assert.equal(mem.context(root,'login'),'');assert.equal(fs.existsSync(mem.dir(root)),false);
 mem.action(root,'init',{});const task={id:'a',title:'Kimlik'};mem.suggest(root,task,'Karar: login doğrulaması gerekli',[]);let n=mem.read(root).notes[0];assert.equal(n.status,'pending');assert.equal(mem.context(root,'login'),'');
 mem.action(root,'status',{id:n.id,value:'active'});assert.match(mem.context(root,'login'),/doğrulaması/);mem.suggest(root,task,n.body,[]);assert.equal(mem.read(root).notes.length,1);mem.action(root,'status',{id:n.id,value:'archive'});assert.equal(mem.context(root,'login'),'');
 mem.action(root,'auto',{value:true});mem.suggest(root,task,'Ders: Kalıcı karar',[]);assert.match(mem.context(root,'kalıcı'),/Kalıcı karar/);assert.equal(mem.context(root,''),'');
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
test('Hafıza şeması eski notları tamamlar, bozuk index çökertmez',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-schema-'));mem.action(root,'init',{});
 const file=path.join(mem.location(root),'index.json'),raw=JSON.parse(fs.readFileSync(file,'utf8'));
 raw.notes=[{id:'x',status:'active',type:'Bilgi',title:'Eski',body:'Eski gövde',time:5}];fs.writeFileSync(file,JSON.stringify(raw));
 const n=mem.read(root).notes[0];assert.deepEqual([n.tags,n.scope,n.links,n.uses,n.updated],[[],'proje',[],0,5]);
 const m=mem.read(root);assert.equal(m.inject,true);assert.equal(m.budget,1200);assert.equal(m.stats.turns,0);
 fs.writeFileSync(file,'{bozuk');const broken=mem.read(root);assert.equal(broken.corrupt,true);assert.equal(broken.notes.length,0);
 assert.ok(fs.readdirSync(mem.location(root)).some(f=>/\.bozuk-\d+\.bak$/.test(f)));
 mem.action(root,'add',{body:'Yeni not'});assert.equal(mem.read(root).corrupt,undefined);
});
test('Öneri satırı etiketsiz kaydedilir, tür, başlık ve etiket çözülür',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-parse-'));mem.action(root,'init',{});
 mem.suggest(root,{id:'p',title:'İş'},'- Uyarı: Redis kilidi — 30 sn sonra düşer #redis #Cooldown\nDECISION: v2 API\nnormal satır',[],{author:{engine:'claude',agent:'Ali',role:'backend'},confidence:70});
 const [a,b]=mem.read(root).notes;
 assert.equal(a.type,'Uyarı');assert.equal(a.title,'Redis kilidi');assert.equal(a.body,'Redis kilidi — 30 sn sonra düşer');assert.deepEqual(a.tags,['redis','cooldown']);
 assert.equal(a.author.agent,'Ali');assert.equal(a.confidence,70);assert.equal(b.type,'Karar');assert.equal(b.body,'v2 API');
});
test('Düzenle, geri al, toplu durum, enjeksiyon, bütçe ve [[bağlantı]] çalışır',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-ops-'));mem.action(root,'init',{});
 mem.action(root,'add',{title:'Cooldown',body:'Merkezi kural tablosu',tags:['#Backend!','backend']});
 mem.action(root,'add',{title:'Login',body:'Bkz. [[cooldown]] ve [[yok]]'});
 let [a,b]=mem.read(root).notes;assert.deepEqual(a.tags,['backend']);assert.deepEqual(b.links,[a.id]);
 mem.action(root,'edit',{id:a.id,title:'Kural',type:'Karar',tags:['api'],scope:'oturum'});a=mem.read(root).notes[0];
 assert.deepEqual([a.title,a.type,a.tags,a.scope,a.body],['Kural','Karar',['api'],'oturum','Merkezi kural tablosu']);
 assert.throws(()=>mem.action(root,'edit',{id:a.id,body:'  '}),/Not metni/);
 mem.action(root,'status',{id:a.id,value:'archive'});assert.ok(mem.read(root).notes[0].archivedAt);
 mem.action(root,'restore',{id:a.id});a=mem.read(root).notes[0];assert.equal(a.status,'active');assert.equal(a.archivedAt,null);
 mem.action(root,'bulk',{ids:[a.id,b.id],value:'rejected'});assert.ok(mem.read(root).notes.every(n=>n.status==='rejected'));
 assert.throws(()=>mem.action(root,'bulk',{ids:['yok'],value:'active'}),/Geçersiz not/);
 mem.action(root,'inject',{value:false});mem.action(root,'budget',{value:2500});const m=mem.read(root);assert.equal(m.inject,false);assert.equal(m.budget,2500);
 assert.throws(()=>mem.action(root,'budget',{value:7}),/bütçe/);
 assert.equal(mem.globalRoot('/u'),path.join('/u','global-hafiza'));
});
test('Enjeksiyon bütçeye uyar, skorsuz notu almaz, kapatılabilir ve ölçülür',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-inject-'));mem.action(root,'init',{});
 for(let i=0;i<10;i++)mem.action(root,'add',{title:'Redis not '+i,body:'redis kilidi '+i+' '+'x'.repeat(500)});
 mem.action(root,'add',{title:'Alakasız',body:'tamamen başka konu'});mem.action(root,'add',{title:'Redis Lua',type:'Uyarı',body:'redis lua betiği atomik olmalı'});
 mem.action(root,'budget',{value:600});let r=mem.inject(root,'redis');
 assert.ok(r.tokens<=600&&r.ids.length>0);assert.doesNotMatch(r.text,/Alakasız/);assert.match(r.text.split('\n')[1],/^Uyarı/);
 mem.record(root,r.ids);const m=mem.read(root);assert.equal(m.stats.turns,1);assert.equal(m.stats.notesInjected,r.ids.length);assert.ok(m.stats.tokensInjected>0);assert.equal(m.notes.find(n=>n.id===r.ids[0]).uses,1);
 mem.action(root,'inject',{value:false});assert.deepEqual(mem.inject(root,'redis'),{text:'',ids:[],tokens:0});
});
test('Global notlar projeye düşük öncelikle eklenir',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-proj-')),g=mem.globalRoot(fs.mkdtempSync(path.join(os.tmpdir(),'katman-ud-')));
 mem.action(root,'init',{});mem.action(root,'add',{title:'Proje stili',body:'stil: proje sekmeleri'});
 mem.action(g,'init',{});mem.action(g,'add',{title:'Genel stil',body:'stil: iki boşluk girinti'});
 mem.setGlobal(g);try{const t=mem.inject(root,'stil').text.split('\n');assert.match(t[1],/^Bilgi · Proje stili/);assert.match(t[2],/^Global · Bilgi · Genel stil/)}finally{mem.setGlobal('')}
 assert.doesNotMatch(mem.inject(root,'stil').text,/Global/);
});
test('Oturum notu tek kayıt olarak güncellenir; CLI referansı bir kez eklenir',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-sess-'));mem.action(root,'init',{});
 mem.sessionNote(root,'S1','İş','Plan: a');mem.sessionNote(root,'S1','İş','Plan: b');
 const s=mem.read(root).notes.filter(n=>n.scope==='oturum');assert.equal(s.length,1);assert.equal(s[0].body,'Plan: b');assert.equal(s[0].status,'pending');assert.deepEqual(s[0].tags,['oturum']);
 fs.writeFileSync(path.join(root,'CLAUDE.md'),'# Proje');assert.equal(mem.cliStatus(root).claude,false);
 mem.linkCli(root,'claude');const st=mem.linkCli(root,'claude');assert.equal(st.claude,true);
 const txt=fs.readFileSync(path.join(root,'CLAUDE.md'),'utf8');assert.ok(txt.startsWith('# Proje\n'));assert.equal(txt.split('MEMORY.md').length,2);
 mem.linkCli(root,'codex');assert.ok(fs.existsSync(path.join(root,'AGENTS.md')));assert.equal(mem.cliStatus(root).opencode,true);
 assert.throws(()=>mem.linkCli(root,'x'),/Geçersiz motor/);
});
test('Takım üyesinin Karar satırı yazarıyla gelen kutusuna düşer, oturum notu oluşur',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-team-mem-'));mem.action(root,'init',{});
 const s=fresh(root),team=s.teams[0],dev=s.agents.find(a=>a.id!==team.lead&&team.members.includes(a.id));const prompts=[];
 const office=new Office(s,()=>{},async(agent,prompt)=>{prompts.push([agent.id,prompt]);if(agent.id===team.lead)return {text:prompts.filter(p=>p[0]===team.lead).length===1?JSON.stringify({plan:'Kısa plan',jobs:[{id:'impl',agent:dev.id,task:'Uygula',after:[]}]}):JSON.stringify({approved:true,report:'Bitti',decisions:[],lessons:[]})};return {text:'Tamam\nUyarı: Cache TTL — 60 sn #cache'}});
 require('./plan-helper.cjs').approvePlans(office);
 await office.start({id:'tm',title:'Görev',description:'Görev',files:[],session:'X'},team.id);
 const notes=mem.read(root).notes,w=notes.find(n=>n.type==='Uyarı');
 assert.equal(w.author.agent,dev.name);assert.equal(w.confidence,50);assert.equal(w.status,'pending');
 assert.ok(notes.some(n=>n.scope==='oturum'&&/Kısa plan/.test(n.body)));
 assert.match(prompts.find(p=>p[0]===dev.id)[1],/Allowed labels/);assert.doesNotMatch(prompts[0][1],/Allowed labels/);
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
test('linkCli ve syncAllCli eski kavrix-second-brain bloğunu temizler ve Katman hafızasını yazar',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-cli-clean-'));
 fs.writeFileSync(path.join(root,'CLAUDE.md'),'# Proje\n\n<!-- kavrix-second-brain:start -->\n## Kavrix Second Brain\n- Konum: `Kavrix-Code/kavrix-second-brain/`\n<!-- kavrix-second-brain:end -->\n');
 const st=mem.syncAllCli(root);
 assert.deepEqual([st.claude,st.codex,st.gemini,st.opencode],[true,true,true,true]);
 for(const f of ['CLAUDE.md','AGENTS.md','GEMINI.md']){
  const content=fs.readFileSync(path.join(root,f),'utf8');
  assert.doesNotMatch(content,/kavrix-second-brain:start/);
  assert.match(content,/Katman Office\/hafiza\/MEMORY\.md/);
 }
});
test('Normal CLI sohbeti aktif Katman proje hafızasını ve yönlendirmesini enjekte eder',async()=>{
 const {NormalChatManager}=require('../normal-chat.cjs');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-nc-mem-'));
 mem.action(root,'init',{});
 mem.action(root,'add',{title:'Ekip modu mimarisi',type:'Karar',body:'Ekip modu akışı office.cjs içinde yönetilir.'});
 const state={project:root,normalChats:[]};
 const calls=[];
 const mgr=new NormalChatManager(()=>state,()=>{},async(spec,prompt)=>{calls.push({spec,prompt});return {text:'Tamam',sessionId:'nc-1'}});
 const chat=mgr.create({engine:'claude'});
 const turn=mgr.send({id:chat.id,text:'Ekip modu mimarisi nasıl çalışıyor?'});
 await turn.done;
 assert.equal(calls.length,1);
 assert.match(calls[0].prompt,/office\.cjs içinde yönetilir/);
 assert.match(calls[0].spec.systemHint,/Katman Office\/hafiza\/MEMORY\.md/);
 assert.equal(mem.read(root).stats.turns,1);
});

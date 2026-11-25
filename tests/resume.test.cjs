const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {Office,fresh}=require('../office.cjs');

const load=()=>import('../ui/resume.js');

test('canResume yalnız yarıda kalan ve sırada olmayan görevde doğrudur',async()=>{
  const {canResume}=await load();
  assert.equal(canResume({status:'Beklemede'}),true);
  assert.equal(canResume({status:'Beklemede',queued:5}),false);
  assert.equal(canResume({status:'Bitti'}),false);
  assert.equal(canResume({status:'Yapılacak'}),false);
  assert.equal(canResume(null),false);
});

test('issueBox devam edilemeyen görevde yalnız kaçışlı hatayı gösterir',async()=>{
  const {issueBox}=await load();
  const html=issueBox({id:'t1',status:'Bitti'},'<b>hata</b>');
  assert.match(html,/&lt;b&gt;hata/);
  assert.doesNotMatch(html,/<b>hata/);
  assert.doesNotMatch(html,/data-action="resume"/);
});

test('issueBox yarıda kalan görevde devam düğmesi ve oturum ipucu çizer',async()=>{
  const {issueBox}=await load();
  const same=issueBox({id:'t1',status:'Beklemede',native:{agent:'a1',key:'k'}},'Görev durduruldu');
  assert.match(same,/data-action="resume"[^>]*data-id="t1"/);
  assert.match(same,/Kaldığı yerden devam/);
  assert.match(same,/Aynı CLI oturumu/);
  const fresh=issueBox({id:'t2',status:'Beklemede'},'Görev durduruldu');
  assert.match(fresh,/Önceki oturum yok/);
});

test('start resume:true aynı yerel oturumu sürdürür ve görevi yeniden göndermez',async()=>{
  const s=fresh(TMP_PROJECT);
  const a1=s.agents[0].id;
  const prompts=[];
  const office=new Office(s,()=>{},async(agent,prompt)=>{prompts.push({prompt,resumeId:agent.resumeId});return {text:'Tamam',sessionId:'sess-1'}});
  const task={id:'t',title:'İş',description:'ÖZGÜN_GÖREV',target:a1,status:'Yapılacak',files:[],folders:[]};
  s.tasks.push(task);
  await office.start(task,a1);
  for(let i=0;i<100&&office.runs.size;i++)await new Promise(r=>setTimeout(r,10));
  assert.ok(task.native,'yerel oturum kaydedilmeli');
  task.status='Beklemede';task.error='Görev durduruldu';
  assert.equal(office.resumable(task),true);
  await office.start(task,a1,{resume:true});
  for(let i=0;i<100&&office.runs.size;i++)await new Promise(r=>setTimeout(r,10));
  const last=prompts.at(-1);
  assert.equal(last.resumeId,'sess-1');
  assert.doesNotMatch(last.prompt,/ÖZGÜN_GÖREV/);
  assert.equal(task.resuming,undefined);
});

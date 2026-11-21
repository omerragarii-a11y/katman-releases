const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../ui/resume.js');

test('remaining kalan süreyi Türkçe biçimler',async()=>{
  const {remaining}=await load();
  assert.equal(remaining(12000),'12 sn');
  assert.equal(remaining(4*60000+9000),'4 dk 09 sn');
  assert.equal(remaining(3600000+5*60000),'1 sa 05 dk');
  assert.equal(remaining(-500),'0 sn');
});

test('issueBox kota beklemesinde geri sayım ve iki düğme gösterir',async()=>{
  const {issueBox}=await load();
  const now=Date.now(),task={id:'t1',status:'Beklemede',error:'usage limit',quotaTries:2,quotaWait:{until:now+5*60000,engine:'codex',known:true}};
  const html=issueBox(task,task.error,now);
  assert.match(html,/quota-wait/);
  assert.match(html,/data-until="\d+"/);
  assert.match(html,/5 dk 00 sn/);
  assert.match(html,/Deneme 2\/3/);
  assert.match(html,/data-action="resume"/);
  assert.match(html,/data-action="quotaCancel"/);
  assert.match(html,/sularında sıfırlanıyor/);
});

test('issueBox saat bilinmiyorsa bunu söyler',async()=>{
  const {issueBox}=await load();
  const task={id:'t1',status:'Beklemede',error:'429',quotaWait:{until:Date.now()+60000,engine:'codex',known:false}};
  assert.match(issueBox(task,task.error),/Sıfırlanma saati bildirilmedi/);
});

test('issueBox kota beklemesi yoksa normal devam kutusunu gösterir',async()=>{
  const {issueBox}=await load();
  const html=issueBox({id:'t1',status:'Beklemede',native:{key:'k'}},'Hata');
  assert.doesNotMatch(html,/quota-wait/);
  assert.match(html,/Kaldığı yerden devam/);
});

test('issueBox metni kaçışlar',async()=>{
  const {issueBox}=await load();
  const html=issueBox({id:'t1',status:'Bitti'},'<img src=x>');
  assert.doesNotMatch(html,/<img/);
});

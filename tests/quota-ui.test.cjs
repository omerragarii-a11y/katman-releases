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

test('issueBox kota beklemesinde 1 dakikalık geri sayım ve iki düğme gösterir',async()=>{
  const {issueBox}=await load();
  const now=Date.now(),task={id:'t1',status:'Beklemede',error:'usage limit',quotaTries:2,quotaWait:{until:now+60000,pollMs:60000,resetAt:now+59*60000,engine:'codex',known:true,tries:2}};
  const html=issueBox(task,task.error,now);
  assert.match(html,/quota-wait/);
  assert.match(html,/data-until="\d+"/);
  assert.match(html,/1 dk 00 sn/);
  assert.match(html,/Limit kontrol ediliyor/);
  assert.match(html,/Bir dakika sonra limit kontrol edilecektir/);
  assert.match(html,/Kontrol #2/);
  assert.match(html,/data-action="resume"/);
  assert.match(html,/data-action="quotaCancel"/);
  assert.match(html,/Sağlayıcı tahmini sıfırlanma/);
});

test('normalQuotaBox normal CLI sohbetinde geri sayım ve aktif kontrol durumunu gösterir',async()=>{
  const {normalQuotaBox}=await load();
  const now=Date.now();
  const waitHtml=normalQuotaBox({id:'nc1',engine:'gemini',quotaTries:1,quotaWait:{until:now+60000,pollMs:60000,resetAt:now+59*60000,engine:'gemini',known:true,tries:1,checking:false,error:'Individual quota reached.'}},now);
  assert.match(waitHtml,/quota-wait/);
  assert.match(waitHtml,/Antigravity/);
  assert.match(waitHtml,/Bir dakika sonra limit kontrol edilecektir/);
  assert.match(waitHtml,/data-action="normalChatResume"/);
  assert.match(waitHtml,/data-action="normalChatQuotaCancel"/);

  const checkingHtml=normalQuotaBox({id:'nc1',engine:'gemini',quotaTries:2,quotaWait:{until:now,pollMs:60000,engine:'gemini',tries:2,checking:true}},now);
  assert.match(checkingHtml,/is-checking/);
  assert.match(checkingHtml,/Limit kontrol ediliyor…/);
  assert.match(checkingHtml,/data-action="normalChatStop"/);
});

test('issueBox saat bilinmiyorsa bunu söyler',async()=>{
  const {issueBox}=await load();
  const task={id:'t1',status:'Beklemede',error:'429',quotaWait:{until:Date.now()+60000,pollMs:60000,engine:'codex',known:false}};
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

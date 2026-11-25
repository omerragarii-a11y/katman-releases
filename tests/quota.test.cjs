const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {quotaHit,resetAt,nextWait,MAX_QUOTA_RETRIES,QUOTA_POLL_MS,QUOTA_MARGIN_MS,QUOTA_FALLBACK_MS,QUOTA_MAX_WAIT_MS}=require('../quota.cjs');
const {NormalChatManager}=require('../normal-chat.cjs');

const NOW=new Date(2026,0,15,14,0,0).getTime();
const MIN=60000,HOUR=60*MIN;

test('quotaHit tüm motorların kota hatalarını tanır, sıradan hataları tanımaz',()=>{
  for(const m of [
    'Claude AI usage limit reached|1736985600',
    'You\'ve hit your usage limit. Try again in 2 hours.',
    'Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 59m43s.',
    '429 Too Many Requests',
    '529 overloaded_error',
    'RESOURCE_EXHAUSTED: quota exceeded',
    'rate_limit_error',
    'insufficient_quota',
    'model capacity exhausted'
  ])assert.ok(quotaHit(m),m);
  for(const m of ['','ENOENT: codex bulunamadı','Görev durduruldu','Çalışma durduruldu.','SyntaxError in a.js',null])assert.ok(!quotaHit(m),String(m));
});

test('resetAt göreli süreyi okur (Resets in 59m43s dahil)',()=>{
  assert.equal(resetAt('Try again in 2 hours 15 minutes',NOW),NOW+2*HOUR+15*MIN);
  assert.equal(resetAt('Individual quota reached. Resets in 59m43s.',NOW),NOW+59*MIN+43000);
  assert.equal(resetAt('retry after 90 seconds',NOW),NOW+90000);
  assert.equal(resetAt('please retry in 23.5s',NOW),NOW+23500);
});

test('resetAt saat biçimini okur, geçmişse yarına atar',()=>{
  const at=new Date(resetAt('Your limit resets at 5pm',NOW));
  assert.equal(at.getHours(),17);assert.equal(at.getDate(),15);
  const tomorrow=new Date(resetAt('limit resets 9:30 am',NOW));
  assert.equal(tomorrow.getHours(),9);assert.equal(tomorrow.getMinutes(),30);assert.equal(tomorrow.getDate(),16);
  assert.equal(new Date(resetAt('reset at 17:45',NOW)).getMinutes(),45);
});

test('resetAt Claude epoch damgasını ve resets_at alanını okur',()=>{
  const sec=Math.floor((NOW+3*HOUR)/1000);
  assert.equal(resetAt('Claude AI usage limit reached|'+sec,NOW),sec*1000);
  assert.equal(resetAt('{"resets_at":'+sec+'}',NOW),sec*1000);
  assert.equal(resetAt('usage limit reached|1000000000',NOW),null,'geçmiş damga yok sayılır');
});

test('resetAt metinde saat yoksa dolu kota pencerelerine bakar',()=>{
  const windows={primary:{usedPercent:100,resetsAt:(NOW+40*MIN)/1000},secondary:{usedPercent:30,resetsAt:(NOW+5*HOUR)/1000}};
  assert.equal(resetAt('rate limit',NOW,windows),NOW+40*MIN);
  assert.equal(resetAt('rate limit',NOW,{}),null);
});

test('nextWait 1 dakikadan uzun sıfırlanmalarda 1 dakikada bir kontrol planlar ve tahmini sıfırlanmayı korur',()=>{
  const w=nextWait('Individual quota reached. Resets in 59m43s.',0,NOW);
  assert.equal(w.until,NOW+QUOTA_POLL_MS);
  assert.equal(w.pollMs,QUOTA_POLL_MS);
  assert.equal(w.resetAt,NOW+59*MIN+43000);
  assert.equal(w.tries,1);
  assert.equal(w.known,true);
});

test('nextWait 1 dakikadan kısa açık beklemelerde kısa süreyi bekler',()=>{
  const w=nextWait('Try again in 3 seconds. usage limit',0,NOW);
  assert.equal(w.until,NOW+3000+2000);
  assert.equal(w.known,true);
  const w2=nextWait('Try again in 5 minutes. usage limit',0,NOW);
  assert.equal(w2.until,NOW+QUOTA_POLL_MS);
});

test('nextWait saat bilinmiyorsa da her denemede 1 dakikada bir kontrol planlar',()=>{
  assert.equal(nextWait('429 Too Many Requests',0,NOW).until,NOW+QUOTA_POLL_MS);
  assert.equal(nextWait('429 Too Many Requests',1,NOW).until,NOW+QUOTA_POLL_MS);
  assert.equal(nextWait('429 Too Many Requests',5,NOW).until,NOW+QUOTA_POLL_MS);
  assert.equal(nextWait('429 Too Many Requests',1,NOW).known,false);
  assert.equal(QUOTA_FALLBACK_MS,QUOTA_POLL_MS);
});

test('nextWait deneme sınırı dolunca ya da sıradan hatada durur',()=>{
  assert.equal(nextWait('usage limit, try again in 20 hours',0,NOW).until,NOW+QUOTA_POLL_MS);
  assert.equal(nextWait('rate limit',MAX_QUOTA_RETRIES,NOW),null);
  assert.equal(nextWait('dosya bulunamadı',0,NOW),null);
});

test('NormalChatManager limit dolduğunda otomatik kontrol döngüsü başlatır, yenilenmezse tekrar sayar, açılınca tamamlar',async()=>{
  const state={project: TMP_PROJECT, normalChats:[]};
  let calls=0;
  const seenStates=[];
  const runner=async(spec)=>{
    calls++;
    if(calls===1)throw Error('Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 59m43s.');
    if(calls===2)throw Error('Individual quota reached. Resets in 58m43s.');
    return {text:'Limit açıldı ve görev tamamlandı.',sessionId:'antig-sess-1',usage:{input_tokens:5,output_tokens:5}};
  };
  const mgr=new NormalChatManager(()=>state,()=>{
    const c=state.normalChats[0];
    if(c?.quotaWait)seenStates.push({tries:c.quotaWait.tries,checking:!!c.quotaWait.checking});
  },runner,{quotaPollMs:120});
  const chat=mgr.create({engine:'gemini',title:'Kota testi'});
  const {done}=mgr.send({id:chat.id,text:'Bunu yap'});
  await done;
  assert.ok(chat.quotaWait,'ilk kota hatasında otomatik kontrol başlamalı');
  assert.equal(chat.quotaWait.tries,1);
  assert.equal(chat.quotaWait.checking,false);
  assert.equal(chat.quotaWait.engine,'gemini');

  // Otomatik 2. deneme (yine kota) ve 3. deneme (başarı) için bekle
  const deadline=Date.now()+4000;
  while((chat.quotaWait||mgr.isRunning(chat.id))&&Date.now()<deadline){
    await new Promise(r=>setTimeout(r,40));
  }
  mgr.abortAll();
  assert.equal(calls,3,'limit açılana kadar otomatik tekrar denemeli');
  assert.equal(chat.quotaWait,undefined,'limit açılınca bekleme temizlenmeli');
  assert.equal(chat.messages.at(-1).text,'Limit açıldı ve görev tamamlandı.');
  assert.ok(seenStates.some(x=>x.tries===2),'ikinci kontrol döngüsü kaydedilmeli');
  assert.ok(seenStates.some(x=>x.checking===true),'kontrol sırasında checking durumu gösterilmeli');
});

test('NormalChatManager cancelQuota otomatik limit kontrolünü durdurur',async()=>{
  const state={project: TMP_PROJECT, normalChats:[]};
  const runner=async()=>{throw Error('429 Too Many Requests')};
  const mgr=new NormalChatManager(()=>state,()=>{},runner,{quotaPollMs:5000});
  const chat=mgr.create({engine:'claude',title:'İptal testi'});
  const {done}=mgr.send({id:chat.id,text:'Dene'});
  await done;
  assert.ok(chat.quotaWait);
  mgr.cancelQuota(chat.id);
  assert.equal(chat.quotaWait,undefined);
  assert.equal(mgr.quotaTimers.size,0);
});

test('Ekip ve normal sohbet ortak limit planını kullanır: yeni gözlem eski pencereyi ezmez',()=>{
  const {planQuotaWait}=require('../quota.cjs');
  const now=Date.UTC(2026,0,1,12),sec=Math.floor(now/1000);
  const fresh={primary:{usedPercent:100,resetsAt:sec+30,observedAt:sec}};
  const stale={primary:{usedPercent:100,resetsAt:sec+3*3600,observedAt:sec-600}};
  const plan=planQuotaWait('usage limit reached',{engine:'claude',stored:fresh,observed:stale,now});
  assert.equal(plan.state.resetAt,(sec+30)*1000,'daha yeni gözlem kazanır');
  assert.equal(plan.state.engine,'claude');assert.equal(plan.state.known,true);assert.equal(plan.state.checking,false);
  assert.equal(plan.tries,1);assert.equal(plan.state.tries,1);
  assert.match(plan.title,/kısa süre sonra kontrol edilecek \(Kontrol #1\)/);
  const later=planQuotaWait('usage limit reached',{tries:4,engine:'codex',now});
  assert.match(later.title,/1 dakika sonra kontrol edilecek \(Kontrol #5\)/);assert.equal(later.state.known,false);
  assert.equal(planQuotaWait('ağ hatası',{engine:'codex',now}),null);
  assert.equal(planQuotaWait('usage limit',{tries:MAX_QUOTA_RETRIES,now}),null);
});

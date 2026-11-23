const test=require('node:test');
const assert=require('node:assert/strict');
const {quotaHit,resetAt,nextWait,MAX_QUOTA_RETRIES,QUOTA_MARGIN_MS,QUOTA_FALLBACK_MS,QUOTA_MAX_WAIT_MS}=require('../quota.cjs');

const NOW=new Date(2026,0,15,14,0,0).getTime();
const MIN=60000,HOUR=60*MIN;

test('quotaHit kota hatalarını tanır, sıradan hataları tanımaz',()=>{
  for(const m of ['Claude AI usage limit reached|1736985600','You\'ve hit your usage limit. Try again in 2 hours.','429 Too Many Requests','RESOURCE_EXHAUSTED: quota exceeded','rate_limit_error','insufficient_quota'])assert.ok(quotaHit(m),m);
  for(const m of ['','ENOENT: codex bulunamadı','Görev durduruldu','SyntaxError in a.js',null])assert.ok(!quotaHit(m),String(m));
});

test('resetAt göreli süreyi okur',()=>{
  assert.equal(resetAt('Try again in 2 hours 15 minutes',NOW),NOW+2*HOUR+15*MIN);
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

test('nextWait sıfırlanmadan bir dakika sonra dener',()=>{
  const w=nextWait('Try again in 30 minutes. usage limit',0,NOW);
  assert.deepEqual(w,{until:NOW+30*MIN+QUOTA_MARGIN_MS,tries:1,known:true});
});

test('nextWait kısa beklemelerde küçük pay bırakır',()=>{
  assert.equal(nextWait('Try again in 3 seconds. usage limit',0,NOW).until,NOW+3000+2000);
  assert.equal(nextWait('Try again in 5 minutes. usage limit',0,NOW).until,NOW+5*MIN+30000);
});

test('nextWait saat bilinmezse artan bekleme uygular',()=>{
  assert.equal(nextWait('429 Too Many Requests',0,NOW).until,NOW+QUOTA_FALLBACK_MS);
  assert.equal(nextWait('429 Too Many Requests',1,NOW).until,NOW+2*QUOTA_FALLBACK_MS);
  assert.equal(nextWait('429 Too Many Requests',1,NOW).known,false);
});

test('nextWait üst sınırı aşmaz, deneme hakkı bitince durur',()=>{
  assert.equal(nextWait('usage limit, try again in 20 hours',0,NOW).until,NOW+QUOTA_MAX_WAIT_MS);
  assert.equal(nextWait('rate limit',MAX_QUOTA_RETRIES,NOW),null);
  assert.equal(nextWait('dosya bulunamadı',0,NOW),null);
});

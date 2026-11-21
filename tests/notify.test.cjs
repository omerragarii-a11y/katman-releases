const test=require('node:test');
const assert=require('node:assert/strict');
const {events,fresh,background,clip}=require('../notify.cjs');

const base=()=>({agents:[{id:'a1',name:'Ada'}],teams:[{id:'t1',name:'Ekip'}],tasks:[],decisions:[]});

test('ilk açılışta mevcut olaylar sessizce tohumlanır, yalnız yeniler bildirilir',()=>{
  const s=base(),seen=new Set();
  s.tasks.push({id:'k1',title:'Eski iş',status:'Bitti',target:'a1'});
  assert.deepEqual(fresh(s,seen,{seed:true}),[]);
  assert.deepEqual(fresh(s,seen),[]);
  s.tasks.push({id:'k2',title:'Yeni iş',status:'Bitti',target:'t1'});
  const out=fresh(s,seen);
  assert.equal(out.length,1);
  assert.equal(out[0].title,'Ekip · Görev bitti');
  assert.equal(out[0].target,'t1');
  assert.deepEqual(fresh(s,seen),[],'aynı olay ikinci kez bildirilmez');
});

test('soru, plan onayı, hata ve kota olayları ayrı başlıklarla gelir',()=>{
  const s=base(),seen=new Set();fresh(s,seen,{seed:true});
  s.tasks.push({id:'k1',title:'Giriş',status:'Yapılıyor',target:'a1'});
  s.tasks.push({id:'k2',title:'Ödeme',status:'Beklemede',target:'a1',error:'CLI çöktü'});
  s.tasks.push({id:'k3',title:'Rapor',status:'Beklemede',target:'a1',error:'limit',quotaWait:{until:5}});
  s.tasks.push({id:'k4',title:'Sırada',status:'Beklemede',target:'a1',error:'x',queued:true});
  s.decisions.push({id:'d1',task:'k1',agent:'a1',title:'Hangi veritabanı?',status:'Yanıt bekleniyor'});
  s.decisions.push({id:'d2',kind:'plan',task:'k1',agent:'a1',title:'3 adımlı plan',status:'Onay bekliyor'});
  s.decisions.push({id:'d3',task:'k1',agent:'a1',title:'Eski',status:'Yanıtlandı'});
  const titles=fresh(s,seen).map(e=>e.title);
  assert.deepEqual(titles,['Ada · Görev durdu','Ada · Kota beklemesi','Ada · Soru soruyor','Ada · Plan onayı bekliyor']);
});

test('aynı görevin yeni kota beklemesi tekrar bildirilir',()=>{
  const s=base(),seen=new Set();fresh(s,seen,{seed:true});
  const t={id:'k1',title:'İş',status:'Beklemede',target:'a1',error:'limit',quotaWait:{until:1}};s.tasks.push(t);
  assert.equal(fresh(s,seen).length,1);
  t.quotaWait={until:2};
  assert.equal(fresh(s,seen).length,1);
});

test('sahipsiz görev bildirilmez, soru hedefi görevin sahibidir',()=>{
  const s=base();
  s.tasks.push({id:'k1',title:'x',status:'Bitti'},{id:'k2',title:'y',status:'Yapılıyor',target:'t1'});
  s.decisions.push({id:'d1',task:'k2',agent:'a1',title:'?',status:'Yanıt bekleniyor'});
  const ev=events(s);
  assert.equal(ev.length,1);
  assert.equal(ev[0].target,'t1');
});

test('uzun metin kırpılır, boşluklar sadeleşir',()=>{
  assert.equal(clip('a\n\n b'),'a b');
  const long=clip('x'.repeat(500));
  assert.equal(long.length,160);
  assert.ok(long.endsWith('…'));
});

test('arka plan algısı: odaksız, gizli, simge durumunda veya pencere yok',()=>{
  const w=(o={})=>({isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,isFocused:()=>true,...o});
  assert.equal(background(w()),false);
  assert.equal(background(w({isFocused:()=>false})),true);
  assert.equal(background(w({isVisible:()=>false})),true);
  assert.equal(background(w({isMinimized:()=>true})),true);
  assert.equal(background(null),true);
});

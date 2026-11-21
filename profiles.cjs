const palette=['#dc845c','#7cadd8','#a89acf','#8db299','#e2bb64','#d18eb2','#74bdbc','#b39878'];
const specifications=[
  ['lead','Takım lideri','Koordinasyon','lead','Talebi netleştir. Uygun ekip üyelerine birbirinden bağımsız, doğrulanabilir görevler ver. Riskleri, geçişleri ve teslim kanıtını gözden geçir.','read'],
  ['dev','Geliştirici','Uygulama','work','Mevcut kod akışını incele. Değişikliği uygula, davranışı doğrula ve değişen dosyaları devret.','write'],
  ['qa','Kalite uzmanı','Kalite kapısı','qa','Kabul ölçütlerini doğrula. Beklenen ve gözlenen davranışı karşılaştır. Hata varsa yeniden üretim adımlarını geliştiriciye ilet.','read'],
  ['analyst','İş analisti','Gereksinim analizi','work','Belirsizlikleri, bağımlılıkları ve iş kurallarını çıkar. Görevi ölçülebilir kabul ölçütlerine dönüştür.','read'],
  ['architect','Yazılım mimarı','Mimari tasarım','work','Sistem sınırlarını ve mevcut sözleşmeleri incele. Alternatifleri, karar gerekçesini ve uygulanabilir geçiş yolunu açıkla.','read'],
  ['frontend','Arayüz geliştirici','Arayüz geliştirme','work','Etkileşimleri ve durumları erişilebilir bileşenlerle uygula. Farklı ekran boyutlarını ve klavye kullanımını doğrula.','write'],
  ['backend','Backend geliştirici','Servis geliştirme','work','Servis, veri ve API sözleşmelerini incele. Hata durumlarını ve geriye uyumluluğu doğrulayarak işlevi teslim et.','write'],
  ['designer','Ürün tasarımcısı','Deneyim tasarımı','work','Kullanıcı yolculuğunu ve bilgi mimarisini tasarla. Ekranların boş, hata ve yükleme durumlarını belirt.','read'],
  ['researcher','Araştırmacı','Araştırma','work','Güvenilir birincil kaynakları karşılaştır. Çelişkileri ve belirsizlikleri ayırarak kaynaklı bir araştırma özeti sun.','read'],
  ['reviewer','Kod incelemeci','İnceleme kapısı','qa','Değişiklikleri davranış, bakım kolaylığı ve regresyon riski açısından incele. Bulguları dosya, kanıt ve öneriyle aktar.','read'],
  ['ops','DevOps uzmanı','Teslimat mühendisliği','work','Derleme ve çalışma ortamını incele. Yapılandırmayı doğrula, geri dönüş adımlarını yaz. Açıkça istenmedikçe dağıtım yapma.','write'],
  ['writer','Teknik yazar','Dokümantasyon','work','Geliştiricilerin doğruladığı davranışı hedef kitleye uygun, uygulanabilir ve örnekli bir belgeye dönüştür.','write']
];
const roleTemplates=specifications.map(([id,name,functionName,kind,instructions])=>({id,name,functionName,kind,instructions}));
const agentTemplates=specifications.map(([role,name,,kind,instructions,access],i)=>({id:role,name,role,description:instructions,access,look:i,color:palette[i%palette.length]}));
function accessOf(a){return ['read','write','full'].includes(a.access)?a.access:(a.write?'write':'read')}
function hydrate(s){
  s.profileTemplates={roles:roleTemplates,agents:agentTemplates};
  if(s.seedRoles!==false)for(const r of roleTemplates)if(!s.roles.some(v=>v.id===r.id))s.roles.push({...r});
  for(const r of s.roles)r.functionName??=roleTemplates.find(t=>t.id===r.id)?.functionName||r.name;
  for(const a of s.agents){
    a.access=accessOf(a);a.write=a.access!=='read';a.description??='';a.handoffs??=null;
    a.gender??='neutral';a.template??='';a.disabled??=[];
  }
  for(const t of s.teams){t.roleOverrides??={};t.description??=''}
  return s;
}
function agentProfile(s,p,base){
  const existing=s.agents.find(a=>a.id===p.id)||{};
  const look=Number(p.look??existing.look??0);
  if(!Number.isSafeInteger(look)||look<0||look>1000000)throw Error('Geçerli bir karakter seç.');
  const choice=p.access??(typeof p.write==='boolean'?(p.write?'write':'read'):accessOf(existing));
  if(!['read','write','full'].includes(choice))throw Error('Geçerli yetki düzeyi seç.');
  const handoffs=p.handoffs===undefined?existing.handoffs??null:p.handoffs;
  if(handoffs!==null&&(!Array.isArray(handoffs)||handoffs.some(k=>!s.agents.some(a=>a.id===k))))throw Error('Devir alıcılarından biri ofiste bulunamadı.');
  const color=p.color||existing.color||palette[look%palette.length];
  if(!/^#[\da-f]{6}$/i.test(color))throw Error('Geçerli bir renk seç.');
  const parts=p.details??existing.details??{};
  const limits={hairStyle:10,hairColor:10,eyeColor:10,skinColor:10,headwear:11,top:10,bottoms:10,shoes:10};
  const details=Object.fromEntries(Object.entries(limits).filter(([key,max])=>Number.isInteger(parts[key])&&parts[key]>=0&&parts[key]<max).map(([key])=>[key,parts[key]]));
  return {...base,details,webMode:['on','off','default'].includes(p.webMode)?p.webMode:(existing.webMode||'default'),look,color,gender:String(p.gender||existing.gender||'neutral').slice(0,30),template:String(p.template??existing.template??'').slice(0,80),description:String(p.description??existing.description??'').trim().slice(0,4000),access:choice,write:choice!=='read',handoffs:handoffs===null?null:[...new Set(handoffs)].filter(k=>k!==base.id)};
}
function memberRole(team,agent){return team.roleOverrides?.[agent.id]||agent.role}
const maySend=(from,to)=>from.id===to.id||from.handoffs==null||from.handoffs.includes(to.id);
function requireEdge(from,to){if(!maySend(from,to))throw Error(from.name+' → '+to.name+' için görev devri kapalı.')}
module.exports={palette,roleTemplates,agentTemplates,accessOf,hydrate,agentProfile,memberRole,maySend,requireEdge};

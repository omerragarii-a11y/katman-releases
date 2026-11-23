const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const load=()=>Promise.all([import('../ui/live-status.js'),import('../ui/status-labels.js')]);
const text=(m,step,opts)=>m.statusFor(step,opts).text;

test('Görev 3 listesi 285 etiket ve 17 grup içerir', async()=>{
  const [,labels]=await load();
  assert.equal(labels.STATUS_LABELS.length,285);
  assert.equal(Object.keys(labels.STATUS_GROUPS).length,17);
  assert.ok(labels.STATUS_LABELS.every(([emoji,txt,g])=>emoji&&txt&&labels.STATUS_GROUPS[g]));
});

test('live-status.js içindeki her etiket metni listede vardır', async()=>{
  const [,labels]=await load();
  const src=fs.readFileSync(path.join(__dirname,'../ui/live-status.js'),'utf8');
  const used=[...src.matchAll(/(?:'|")([A-ZÇĞİÖŞÜ][^'"\n]*?(?:yor|ndı|ldı|di|ldi|ışı|ası|tası|lı|sız|ımı|atı|ma))(?:'|")/g)].map(x=>x[1]);
  assert.ok(used.length>40,'beklenenden az etiket bulundu: '+used.length);
  const missing=used.filter(t=>!labels.statusLabel(t));
  assert.deepEqual(missing,[]);
});

test('araç adımları özel etiketlere eşlenir', async()=>{
  const [m]=await load();
  assert.equal(text(m,{kind:'okuma',tool:'Read',target:'package.json'}),'Paket bilgilerini inceliyor');
  assert.equal(text(m,{kind:'okuma',tool:'Read',target:'CLAUDE.md'}),'Proje talimatlarını yüklüyor');
  assert.equal(text(m,{kind:'okuma',tool:'Read',target:'src/app.js'}),'Dosya okuyor');
  assert.equal(text(m,{kind:'arama',tool:'WebSearch',target:'electron'}),'Web araması yapıyor');
  assert.equal(text(m,{kind:'arama',tool:'Grep',target:'TODO'}),'Dosya içeriğinde arama yapıyor');
  assert.equal(text(m,{kind:'düzenleme',tool:'Write',target:'a.js'}),'Dosya oluşturuyor');
  assert.equal(text(m,{kind:'düzenleme',tool:'Edit',target:'ui/style.css'}),'Arayüz kodunu düzenliyor');
  assert.equal(text(m,{kind:'düzenleme',tool:'Edit',target:'src/a.js'}),'Kod düzenliyor');
});

test('komutlar içeriğe göre etiketlenir, canlı olan "çalışıyor" gösterir', async()=>{
  const [m]=await load();
  assert.equal(text(m,{kind:'komut',target:'git push origin main'}),'Değişiklikler gönderiliyor');
  assert.equal(text(m,{kind:'komut',target:'git checkout -b yeni'}),'Yeni dal oluşturuluyor');
  assert.equal(text(m,{kind:'komut',target:'npm install'}),'Bağımlılıklar yükleniyor');
  assert.equal(text(m,{kind:'komut',target:'npm run build'}),'Proje derleniyor');
  assert.equal(text(m,{kind:'komut',target:'echo hi'},{live:true}),'Komut çalışıyor');
  assert.equal(text(m,{kind:'komut',target:'echo hi'}),'Komut çalıştırılıyor');
});

test('olay türleri ve hatalar eşlenir', async()=>{
  const [m]=await load();
  assert.equal(text(m,{kind:'devir',type:'handoff'}),'Görev başka ajana aktarılıyor');
  assert.equal(text(m,{kind:'hata',type:'turn-recover'}),'İşlem yeniden deneniyor');
  assert.equal(text(m,{kind:'hata',type:'error',rest:'429 rate limit'}),'API hız sınırına ulaşıldı');
  assert.equal(text(m,{kind:'hata',type:'error',rest:'bilinmeyen'}),'Sistem hatası');
  assert.equal(text(m,{kind:'cli',type:'cli',title:'Token (ara)'}),'Token kullanımı hesaplanıyor');
  assert.equal(text(m,{kind:'geçti'}),'Test başarılı');
  assert.equal(text(m,{kind:'yok'}),'Tamamlandı');
});

test('statusHtml emoji ve kaçışlı metin üretir', async()=>{
  const [m]=await load();
  const html=m.statusHtml({kind:'düşünme'});
  assert.match(html,/data-status="1"/);
  assert.match(html,/🧠/);
  assert.match(html,/Düşünüyor/);
  const liveHtml=m.statusHtml({kind:'düşünme'},{live:true});
  assert.match(liveHtml,/st-anim-ring/);
});

test('tüm 285 durum etiketi geçerli animasyon ve renk tonuna eşlenir', async()=>{
  const [m,labels]=await load();
  const validAnims=new Set(['ring','pulse','scan','write','plan','gear','check','signal','orbit','warn','done']);
  const validTones=new Set(['acid','mint','ice','amber','violet','coral']);
  for(const [,txt,group] of labels.STATUS_LABELS){
    const st=m.statusFor({text:txt},{live:true});
    assert.equal(st.text,txt);
    assert.equal(st.group,group);
    assert.ok(validAnims.has(st.anim),'geçersiz animasyon: '+txt+' -> '+st.anim);
    assert.ok(validTones.has(st.tone),'geçersiz ton: '+txt+' -> '+st.tone);
  }
});

test('resmi CLI olayları (Claude, Codex, Gemini, OpenCode) doğru Görev 3 etiketlerine eşlenir', async()=>{
  const [m,labels]=await load();
  for(const [ev,lbl] of Object.entries(m.EVENT_STATUS)){
    assert.ok(labels.statusLabel(lbl),'resmi olay etiketi listede yok: '+ev+' -> '+lbl);
    assert.equal(m.statusFor({event:ev},{live:true}).text,lbl);
  }
  assert.equal(text(m,{event:'PreCompact'},{live:true}),'Bağlam sıkıştırılıyor');
  assert.equal(text(m,{event:'SubagentStart'},{live:true}),'Alt ajan başlatılıyor');
  assert.equal(text(m,{event:'item/agentMessage/delta'},{live:true}),'Yanıt yazıyor');
  assert.equal(text(m,{event:'contextCompaction'},{live:true}),'Bağlam sıkıştırılıyor');
  assert.equal(text(m,{event:'session.reasoning.delta'},{live:true}),'Derin düşünüyor');
  assert.equal(text(m,{event:'permission.requested'},{live:true}),'İzin istiyor');
});

test('shortFileHint yalnızca okuma/düzenleme dosya adlarını kısa biçimde çıkarır', async()=>{
  const [m]=await load();
  assert.equal(m.shortFileHint({kind:'düzenleme',target:'ui/chat-view.js'}),'chat-view.js');
  assert.equal(m.shortFileHint({kind:'okuma',target:'C:\\proje\\src\\app.js'}),'app.js');
  assert.equal(m.shortFileHint({kind:'komut',target:'npm test'}),'');
  assert.equal(m.shortFileHint({kind:'düşünme',target:'src/app.js'}),'');
  assert.equal(m.shortFileHint({kind:'okuma',target:'https://example.com/a.js'}),'');
});

test('summaryLiveHtml ve normalSummaryLiveHtml yalnızca çalışırken sade canlı özet üretir', async()=>{
  const [{summaryLiveHtml},{normalSummaryLiveHtml}]=await Promise.all([
    import('../ui/step-cards.js'),
    import('../ui/normal-chat-view.js')
  ]);
  const baseState={
    agents:[{id:'a1',name:'Kerem',role:'dev',engine:'codex',enabled:true,color:'#99ccaa',look:'dev'}],
    roles:[{id:'dev',name:'Geliştirici'}],
    teams:[],
    tasks:[{id:'t1',target:'a1',title:'Test',session:'',created:Date.now()-4000}],
    running:['t1'],
    busy:{a1:{since:Date.now()-4000,task:'t1',activity:'Edit · ui/app.js'}},
    live:{a1:{kind:'yazıyor',text:'Edit · ui/app.js',time:Date.now()}},
    feed:[{id:'e1',time:Date.now()-1000,type:'tool',kind:'yazıyor',agent:'a1',task:'t1',detail:'Edit · ui/app.js'}]
  };
  const liveOut=summaryLiveHtml(baseState,'a1','');
  assert.match(liveOut,/Kerem/);
  assert.match(liveOut,/Geliştirici/);
  assert.match(liveOut,/Kod düzenliyor/);
  assert.match(liveOut,/app\.js/);
  assert.match(liveOut,/st-anim-write/);
  assert.match(liveOut,/data-since="/);

  // Bitince temizce boş dönmeli
  const idleOut=summaryLiveHtml({...baseState,running:[],busy:{}},'a1','');
  assert.equal(idleOut,'');

  // Normal CLI özet canlı göstergesi
  const nChat={id:'nc1',engine:'codex',messages:[{id:'m1',role:'assistant',running:true,engine:'codex',time:Date.now()-3000,liveStatus:{text:'Yanıt hazırlanıyor',since:Date.now()-3000},steps:[]}]};
  const nLive=normalSummaryLiveHtml({},nChat);
  assert.match(nLive,/Codex/);
  assert.match(nLive,/Düşünüyor/);
  assert.match(nLive,/st-anim-ring/);
  assert.match(nLive,/data-since="/);
  assert.equal(normalSummaryLiveHtml({},{id:'nc1',engine:'codex',messages:[{id:'m1',role:'assistant',running:false,text:'Bitti'}]}),'');
});

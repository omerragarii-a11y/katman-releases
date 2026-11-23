const test=require('node:test');
const assert=require('node:assert/strict');
const {ledger,sessionScope,sessionInstruction}=require('../office.cjs');

const base=()=>({tasks:[
  {id:'a1',target:'T',session:'A',title:'Eski iş',status:'Bitti',created:1},
  {id:'a2',target:'T',session:'A',title:'Çataldan sonra',status:'Bitti',created:5},
  {id:'b1',target:'T',session:'B',title:'Çatalda iş',status:'Bitti',created:6},
],reports:[],decisions:[],sessions:[{id:'A',target:'T',name:'A'},{id:'B',target:'T',name:'B',fork:{session:'A',upTo:2},instruction:'  Türkçe yanıt ver '}]});

test('Çatal oturum, kaynak geçmişini yalnızca çatal noktasına kadar devralır',()=>{
  const s=base();
  assert.deepEqual(sessionScope(s,'T','B'),[{session:'B',upTo:Infinity},{session:'A',upTo:2}]);
  const out=ledger(s,'T',{id:'now',session:'B'});
  assert.match(out,/Eski iş/);assert.match(out,/Çatalda iş/);assert.doesNotMatch(out,/Çataldan sonra/);
});

test('Döngüsel çatal bağı sonsuz döngüye girmez',()=>{
  const s=base();s.sessions[0].fork={session:'B',upTo:9};
  assert.equal(sessionScope(s,'T','B').length,2);
});

test('Oturum talimatı kırpılır, başka hedefte görünmez',()=>{
  const s=base();
  assert.equal(sessionInstruction(s,'T','B'),'Türkçe yanıt ver');
  assert.equal(sessionInstruction(s,'X','B'),'');
  assert.equal(sessionInstruction(s,'T','A'),'');
});

const {fileMentions,splitConflicts}=require('../office.cjs');
test('Dosya adları işlerden çıkarılır, sürüm numaraları sayılmaz',()=>{
  assert.deepEqual([...fileMentions('ui/App.js ve ./main.cjs düzenle, sürüm 1.2.3')],['ui/app.js','main.cjs']);
  assert.equal(fileMentions('sadece metin').size,0);
});
test('Aynı dosyaya yazacak işler aynı dalgada çalışmaz; okuyucular etkilenmez',()=>{
  const jobs=[{id:'j1',agent:'a',task:'main.cjs içine ekle'},{id:'j2',agent:'b',task:'main.cjs hatayı düzelt'},{id:'j3',agent:'c',task:'ui/app.js'},{id:'j4',agent:'q',task:'main.cjs test et'}];
  const {run,wait}=splitConflicts(jobs,j=>j.agent!=='q');
  assert.deepEqual(run.map(j=>j.id),['j1','j3','j4']);
  assert.deepEqual(wait.map(w=>[w.job.id,w.file,w.with]),[['j2','main.cjs','j1']]);
});

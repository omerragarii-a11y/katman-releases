const test=require('node:test');
const assert=require('node:assert/strict');
const members=[{id:'a',name:'Ali'},{id:'b',name:'Ali Veli'},{id:'c',name:'İrem'}];

test('mentionQuery yalnız imleçten önceki etkin @ sorgusunu bulur',async()=>{
  const {mentionQuery}=await import('../ui/mention.js');
  assert.deepEqual(mentionQuery('@al',3),{start:0,query:'al'});
  assert.deepEqual(mentionQuery('selam @ir',9),{start:6,query:'ir'});
  assert.equal(mentionQuery('mail@site',9),null);
  assert.equal(mentionQuery('@ali bitti',10),null);
});

test('filterMembers ad parçasına göre Türkçe büyük/küçük harfle süzer',async()=>{
  const {filterMembers}=await import('../ui/mention.js');
  assert.deepEqual(filterMembers(members,'ve').map(a=>a.id),['b']);
  assert.deepEqual(filterMembers(members,'iR').map(a=>a.id),['c']);
  assert.equal(filterMembers(members,'').length,3);
});

test('insertMention sorguyu "@Ad " ile değiştirir ve imleci taşır',async()=>{
  const {insertMention}=await import('../ui/mention.js');
  assert.deepEqual(insertMention('@al testleri',3,'Ali Veli'),{text:'@Ali Veli testleri',caret:10});
});

test('mentionTarget baştaki en uzun adı seçer, ortadaki etiketi yok sayar',async()=>{
  const {mentionTarget}=await import('../ui/mention.js');
  assert.equal(mentionTarget('@Ali Veli şuna bak',members),'b');
  assert.equal(mentionTarget('@ali, bak',members),'a');
  assert.equal(mentionTarget('@irem',members),'c');
  assert.equal(mentionTarget('@Alican selam',members),'');
  assert.equal(mentionTarget('selam @Ali',members),'');
});

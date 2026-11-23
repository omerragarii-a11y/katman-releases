const test=require('node:test');
const assert=require('node:assert/strict');
const members=[{id:'a',name:'Ali'},{id:'b',name:'<Bora>'}];

test('memberVisible: filtre yoksa her şey, varsa kullanıcı + seçili üye görünür',async()=>{
  const {memberVisible}=await import('../ui/member-filter.js');
  assert.equal(memberVisible('b',''),true);
  assert.equal(memberVisible('user','a'),true);
  assert.equal(memberVisible('a','a'),true);
  assert.equal(memberVisible('b','a'),false);
  assert.equal(memberVisible('','a'),false);
});

test('normalizeMember: ekipten çıkan üye filtresi Tümü olur',async()=>{
  const {normalizeMember}=await import('../ui/member-filter.js');
  assert.equal(normalizeMember('a',members),'a');
  assert.equal(normalizeMember('x',members),'');
  assert.equal(normalizeMember(undefined,members),'');
});

test('filterBar: tek üyede çizilmez, adları kaçışlar, aktif çipi işaretler',async()=>{
  const {filterBar}=await import('../ui/member-filter.js');
  assert.equal(filterBar([members[0]],''),'');
  const html=filterBar(members,'b');
  assert.match(html,/Tümü/);
  assert.match(html,/&lt;Bora&gt;/);
  assert.doesNotMatch(html,/<Bora>/);
  assert.match(html,/class="member-filter-chip active" data-member-filter="b" aria-pressed="true"/);
  assert.match(html,/data-member-filter="" aria-pressed="false"/);
  assert.match(filterBar(members,'gone'),/class="member-filter-chip active" data-member-filter="" aria-pressed="true"/);
});

test('applyMemberFilter: başka üyenin mesajlarını gizler, sayıyı döndürür',async()=>{
  const {applyMemberFilter}=await import('../ui/member-filter.js');
  const els=['user','a','b','b'].map(who=>({dataset:{who},hidden:false}));
  const root={querySelectorAll:()=>els};
  assert.equal(applyMemberFilter(root,'a'),2);
  assert.deepEqual(els.map(e=>e.hidden),[false,false,true,true]);
  assert.equal(applyMemberFilter(root,''),0);
  assert.ok(els.every(e=>!e.hidden));
  assert.equal(applyMemberFilter(null,'a'),0);
});

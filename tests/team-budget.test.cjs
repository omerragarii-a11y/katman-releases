const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../ui/sessions.js');
const team={id:'tm',limits:{turns:40,cost:5}};
const view=metrics=>({tasks:[{target:'tm',session:'',metrics}]});

test('Bütçe etiketi maliyeti bildirilen turları dolar olarak gösterir',async()=>{
  const {teamBudget,teamBudgetLabel}=await load();
  const b=teamBudget(view([{cost:1.2},{cost:0.3}]),team);
  assert.equal(b.costKnown,'all');
  assert.equal(teamBudgetLabel(b),'Tur 2/40 · $1.50/$5');
});

test('Motor maliyet bildirmezse etiket "Maliyet bilinmiyor" der, $0 göstermez',async()=>{
  const {teamBudget,teamBudgetLabel}=await load();
  const b=teamBudget(view([{tokens:10},{tokens:20}]),team);
  assert.equal(b.costKnown,'none');
  assert.equal(teamBudgetLabel(b),'Tur 2/40 · Maliyet bilinmiyor · sınır $5');
});

test('Maliyetin bir kısmı biliniyorsa etiket kısmi olduğunu belirtir',async()=>{
  const {teamBudget,teamBudgetLabel}=await load();
  const b=teamBudget(view([{cost:2},{tokens:5}]),team);
  assert.equal(b.costKnown,'partial');
  assert.equal(teamBudgetLabel(b),'Tur 2/40 · $2.00/$5 (kısmi)');
  assert.equal(teamBudgetLabel(teamBudget(view([]),team)),'Tur 0/40 · $0.00/$5');
});

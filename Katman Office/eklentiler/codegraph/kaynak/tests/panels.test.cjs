const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

const load=()=>import(pathToFileURL(path.join(__dirname,'..','ui','panels.js')).href);

test('readPanels varsayılan olarak tüm panelleri açık döndürür',async()=>{
  const {readPanels}=await load();
  assert.deepEqual({...readPanels(null)},{nav:true,dir:true,insp:true});
  assert.deepEqual({...readPanels('bozuk json')},{nav:true,dir:true,insp:true});
});

test('readPanels yalnız bilinen boolean alanları kabul eder',async()=>{
  const {readPanels}=await load();
  const state=readPanels(JSON.stringify({nav:false,dir:'x',insp:false,extra:true}));
  assert.deepEqual({...state},{nav:false,dir:true,insp:false});
});

test('togglePanel yeni nesne döndürür ve bilinmeyen paneli yok sayar',async()=>{
  const {readPanels,togglePanel}=await load();
  const state=readPanels(null);
  const next=togglePanel(state,'dir');
  assert.equal(next.dir,false);
  assert.equal(state.dir,true);
  assert.equal(togglePanel(state,'yok'),state);
});

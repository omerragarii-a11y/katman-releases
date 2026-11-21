const {test}=require('node:test');
const assert=require('node:assert/strict');
const {agentProfile}=require('../profiles.cjs');

test('Each character category offers ten distinct mesh variations',async()=>{
 const {appearanceOptions,avatarParts}=await import('../ui/appearance.js');
 const agent={look:0,gender:'male',color:'#7cadd8'};
 for(const [key,{names}] of Object.entries(appearanceOptions)){
  const meshes=names.slice(0,10).map((_,i)=>JSON.stringify(avatarParts({...agent,details:{[key]:i}})));
  assert.equal(new Set(meshes).size,10,key);
 }
 const customized={...agent,details:{bottoms:6,shoes:5,top:9,headwear:9}};
 assert.notDeepEqual(avatarParts(customized).footL,avatarParts(customized,true).footL);
});

test('Appearance edits preserve old profiles and ignore invalid selectors',()=>{
 const existing={id:'a',look:12,color:'#7cadd8',details:{hairStyle:9,headwear:10}};
 const state={agents:[existing]};
 assert.deepEqual(agentProfile(state,{id:'a'},{id:'a'}).details,existing.details);
 assert.deepEqual(agentProfile(state,{id:'a',details:{hairStyle:11,eyeColor:8,shoes:'4',unknown:1}},{id:'a'}).details,{eyeColor:8});
 assert.deepEqual(agentProfile(state,{id:'a',details:{}},{id:'a'}).details,{});
});

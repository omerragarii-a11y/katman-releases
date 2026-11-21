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
 assert.deepEqual(agentProfile(state,{id:'a',details:{faceShape:4,expression:7}},{id:'a'}).details,{faceShape:4,expression:7});
});

test('Character animations, gender separation and full-attribute randomizer work cleanly',async()=>{
 const {characterPose,randomizeAppearance,genderAppearanceOptions,avatarParts,DESK_ROUTINES}=await import('../ui/appearance.js');
 const fem=genderAppearanceOptions('female'),mal=genderAppearanceOptions('male');
 assert.ok(fem.bottoms.names.includes('Pilili etek')&&!mal.bottoms.names.includes('Pilili etek'));
 assert.ok(fem.headwear.names.includes('Büyük fiyonk')&&!mal.headwear.names.includes('Büyük fiyonk'));
 assert.ok(mal.faceShape.names.includes('Kirli sakallı')&&!fem.faceShape.names.includes('Kirli sakallı'));
 for(const gender of ['female','male']){
  const cat=genderAppearanceOptions(gender);
  for(const [key,{names}] of Object.entries(cat)){
   const meshes=names.slice(0,10).map((_,i)=>JSON.stringify(avatarParts({look:0,gender,color:'#7cadd8',details:{[key]:i}})));
   assert.equal(new Set(meshes).size,10,gender+'.'+key);
  }
 }
 const walkA=characterPose(0.2,{mode:'walking',seed:1});
 const walkB=characterPose(0.7,{mode:'walking',seed:1});
 assert.notEqual(walkA.legLRx,walkB.legLRx);
 assert.notEqual(walkA.armLRx,walkB.armLRx);
 const hairPose=characterPose(1.5,{mode:'preview',forceGesture:'hair',seed:0});
 assert.ok(hairPose.hairFix>0.5&&hairPose.armRRx<-1.2,'Saç düzeltme hareketinde sağ kol kalkmalı');
 assert.equal(characterPose(1.5,{mode:'seated',deskAction:'drinkCoffee'}).activeProp,'coffee');
 assert.equal(characterPose(1.5,{mode:'seated',deskAction:'drinkWater'}).activeProp,'water');
 assert.equal(characterPose(1.5,{mode:'seated',deskAction:'phone'}).activeProp,'phone');
 assert.ok(DESK_ROUTINES.length>=14);
 for(const gender of ['female','male']){
  const samples=Array.from({length:12},()=>randomizeAppearance({gender},{keepGender:true}));
  assert.ok(samples.every(s=>s.gender===gender));
  for(const key of Object.keys(genderAppearanceOptions(gender))){
   assert.ok(samples.every(s=>Number.isInteger(s.details[key])),key+' her rastgele üretimde atanmalı');
   assert.ok(new Set(samples.map(s=>s.details[key])).size>1,key+' sabit kalmamalı');
  }
 }
});

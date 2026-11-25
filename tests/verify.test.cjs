const test=require('node:test');
const {TMP_PROJECT}=require('./tmp-project.cjs');
const assert=require('node:assert/strict');
const {testResult}=require('../engine.cjs');
const {Office,fresh}=require('../office.cjs');

test('Codex test komutunun çıkış kodunu okur, test olmayan komutu yok sayar',()=>{
  const done=(command,exit_code)=>({type:'item.completed',item:{type:'command_execution',command,exit_code,status:'completed'}});
  assert.deepEqual(testResult('codex',done('npm test',0),new Map()),{command:'npm test',passed:true});
  assert.deepEqual(testResult('codex',done('pytest -q',1),new Map()),{command:'pytest -q',passed:false});
  assert.equal(testResult('codex',done('ls -la',0),new Map()),null);
  assert.equal(testResult('codex',{type:'item.started',item:{type:'command_execution',command:'npm test'}},new Map()),null);
});

test('Claude tool_use ile tool_result kimlikle eşlenir',()=>{
  const pending=new Map();
  assert.equal(testResult('claude',{type:'assistant',message:{content:[{type:'tool_use',id:'t1',name:'Bash',input:{command:'node --test tests/a.test.cjs'}}]}},pending),null);
  assert.equal(testResult('claude',{type:'user',message:{content:[{type:'tool_result',tool_use_id:'other',is_error:true}]}},pending),null);
  assert.deepEqual(testResult('claude',{type:'user',message:{content:[{type:'tool_result',tool_use_id:'t1',is_error:true}]}},pending),{command:'node --test tests/a.test.cjs',passed:false});
  assert.equal(pending.size,0);
});

test('Antigravity run_command sonucu durum ve çıkış koduyla değerlendirilir',()=>{
  const ev=(state,CommandLine,output)=>({event:'step_update',step_update:{step_type:'tool',state,tool_name:'run_command',tool_info:{parameters:{CommandLine},output}}});
  assert.equal(testResult('gemini',ev('ACTIVE','go test ./...'),new Map()),null);
  assert.deepEqual(testResult('gemini',ev('DONE','go test ./...','Command exited with code 2.'),new Map()),{command:'go test ./...',passed:false});
  assert.deepEqual(testResult('gemini',ev('DONE','cargo test','Command exited with code 0.'),new Map()),{command:'cargo test',passed:true});
  assert.deepEqual(testResult('gemini',ev('ERROR','npm test'),new Map()),{command:'npm test',passed:false});
  assert.equal(testResult('gemini',ev('DONE','ls','Command exited with code 0.'),new Map()),null);
});

test('OpenCode tamamlanan bash çağrısının çıkışını okur',()=>{
  const ev=(status,exit)=>({type:'tool_use',part:{tool:'bash',state:{status,input:{command:'npm run test'},metadata:{exit}}}});
  assert.deepEqual(testResult('opencode',ev('completed',0),new Map()),{command:'npm run test',passed:true});
  assert.deepEqual(testResult('opencode',ev('completed',1),new Map()),{command:'npm run test',passed:false});
  assert.equal(testResult('opencode',ev('running'),new Map()),null);
});

test('verify son sonucu görevde tutar ve akışa adım ekler',()=>{
  const office=new Office(fresh(TMP_PROJECT),()=>{},async()=>({text:''}));
  const task={id:'k1',status:'Yapılıyor'};office.s.tasks.push(task);
  office.verify('a1',task,{passed:false,command:'npm test'});
  assert.equal(task.verification.status,'failed');
  office.verify('a1',task,{passed:true,command:'npm test'});
  assert.equal(task.verification.status,'passed');
  assert.equal(task.verification.runs,2);
  assert.deepEqual(office.s.feed.filter(e=>e.task==='k1').map(e=>e.type),['test-fail','test-pass']);
  office.verify('a1',task,{passed:'evet'});
  assert.equal(task.verification.runs,2);
});

test('rozet: geçti / kaldı / çalıştırılmadı / devam eden görevde yok',async()=>{
  const {verifyBadge,verifyStatus}=await import('../ui/verify.js');
  assert.equal(verifyStatus({status:'Yapılıyor'}),null);
  assert.equal(verifyBadge({status:'Yapılıyor'}),'');
  // Dosya değiştirmeyen yanıt (selam, soru) uyarı almaz; dosya değiştirip test koşmayan alır.
  assert.equal(verifyStatus({status:'Bitti'}),null);
  assert.equal(verifyBadge({status:'Bitti',edited:[]}),'');
  assert.equal(verifyStatus({status:'Bitti',edited:['a.js']}),'none');
  assert.match(verifyBadge({status:'Bitti',edited:['a.js']}),/verify-none[\s\S]*Çalıştırılmadı/);
  assert.match(verifyBadge({status:'Bitti',verification:{status:'passed',command:'npm test',runs:1}}),/verify-passed[\s\S]*Geçti/);
  const failed=verifyBadge({status:'Yapılıyor',verification:{status:'failed',source:'qa',command:'<x>',runs:3}},{compact:true});
  assert.match(failed,/QA kararı: &lt;x&gt; · 3 çalıştırma/);
  assert.doesNotMatch(failed,/Test: /);
});

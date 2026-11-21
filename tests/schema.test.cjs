const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('os');
const {invocation,decode}=require('../engine.cjs');

const schema={type:'object',properties:{passed:{type:'boolean'}},required:['passed'],additionalProperties:false};
const base={model:'',effort:'',access:'read',disabled:[]};

test('Claude şemalı turda --json-schema bayrağı geçer', ()=>{
  const {flags,schema:file}=invocation({...base,engine:'claude',schema},'merhaba',os.tmpdir());
  const i=flags.indexOf('--json-schema');
  assert.ok(i>=0);
  assert.deepEqual(JSON.parse(flags[i+1]),schema);
  assert.equal(file,null);
});

test('Şemasız turda şema bayrağı yok', ()=>{
  const {flags,schema:file}=invocation({...base,engine:'claude'},'merhaba',os.tmpdir());
  assert.equal(flags.includes('--json-schema'),false);
  assert.equal(file,null);
});

test('Codex şemayı dosyaya yazılmak üzere döndürür, son argüman stdin kalır', ()=>{
  const {flags,schema:out}=invocation({...base,engine:'codex',schema},'merhaba',os.tmpdir());
  assert.deepEqual(out,schema);
  assert.equal(flags.at(-1),'-');
});

test('Claude structured_output yanıt metni olur', ()=>{
  const d=decode('claude',{type:'result',result:'',structured_output:{passed:true}});
  assert.deepEqual(JSON.parse(d.response),{passed:true});
});

test('structured_output yoksa düz sonuç metni kullanılır', ()=>{
  assert.equal(decode('claude',{type:'result',result:'tamam'}).response,'tamam');
});

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createGitTools}=require('../git-tools.cjs');
const str=(v,n=20000)=>typeof v==='string'?v.trim().slice(0,n):'';
const required=(v,n)=>{const r=str(v,n);if(!r)throw Error('Gerekli alanı doldur.');return r};
const make=call=>createGitTools({call,root:()=>os.tmpdir(),str,required});

test('git: yazan komutlar günlüğe düşer, sessiz komutlar düşmez',async()=>{
  const t=make(async()=> 'tamam');
  await t.git(['status']);await t.git(['commit','-m','iki kelime']);
  assert.equal(t.gitOutputLog.length,1);
  assert.equal(t.gitOutputLog[0].cmd,'git commit -m "iki kelime"');
  assert.equal(t.gitOutputLog[0].isErr,false);
});

test('git: hata stderr son satırlarıyla sarılır ve günlüğe hata olarak yazılır',async()=>{
  const t=make(async()=>{const e=Error('ham');e.stderr='a\nb\nfatal: yok';throw e});
  await assert.rejects(t.git(['push']),/fatal: yok/);
  assert.equal(t.gitOutputLog[0].isErr,true);
});

test('insideDir depo dışına çıkan yolu reddeder',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gt-'));
  const t=make(async()=>'');
  assert.equal(t.insideDir(dir,'a/b.txt'),path.join(fs.realpathSync(dir),'a','b.txt'));
  assert.throws(()=>t.insideDir(dir,'../dis.txt'),/Depo dışı yol/);
});

test('setGitIdentity geçersiz e-postayı reddeder, geçerliyi yazar',async()=>{
  const calls=[];const t=make(async(cmd,args)=>{calls.push(args);return ''});
  await assert.rejects(t.setGitIdentity('.',{name:'Ali',email:'bozuk'}),/e-posta/);
  assert.deepEqual(await t.setGitIdentity('.',{name:'Ali',email:'a@b.co',global:false}),{name:'Ali',email:'a@b.co'});
  assert.deepEqual(calls,[['config','user.name','Ali'],['config','user.email','a@b.co']]);
});

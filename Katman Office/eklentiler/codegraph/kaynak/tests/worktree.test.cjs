const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const wt=require('../worktree.cjs');

const git=(cwd,...a)=>execFileSync('git',['-c','user.name=T','-c','user.email=t@t','-c','commit.gpgsign=false',...a],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function repo(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-wt-'));
  git(dir,'init','-q','-b','main');fs.writeFileSync(path.join(dir,'a.txt'),'bir\n');
  git(dir,'add','-A');git(dir,'commit','-qm','ilk');
  return dir;
}

test('git deposu olmayan klasörde açık hata verir',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'katman-nogit-'));
  assert.throws(()=>wt.create(dir,'s1'),/git deposu değil|commit yok/);
});

test('çalışma ağacı ana klasörü kirletmez, birleştirince değişiklik ana dala gelir',()=>{
  const dir=repo(),w=wt.create(dir,'abc-123');
  assert.equal(w.branch,'katman/abc123');assert.equal(w.base,'main');
  assert.ok(fs.existsSync(path.join(w.path,'a.txt')));
  fs.writeFileSync(path.join(w.path,'b.txt'),'yeni\n');
  assert.equal(wt.dirty(dir),false,'ana checkout temiz kalmalı');
  const r=wt.merge(dir,w,'test');
  assert.equal(r.merged,1);
  assert.equal(fs.readFileSync(path.join(dir,'b.txt'),'utf8').split(String.fromCharCode(13)).join(''),'yeni\n');
  assert.equal(fs.existsSync(w.path),false);
  assert.doesNotMatch(git(dir,'branch'),/katman\//);
});

test('çakışan birleştirme geri alınır ve ana dal bozulmaz',()=>{
  const dir=repo(),w=wt.create(dir,'s2');
  fs.writeFileSync(path.join(w.path,'a.txt'),'dal\n');
  fs.writeFileSync(path.join(dir,'a.txt'),'ana\n');git(dir,'commit','-qam','ana değişti');
  assert.throws(()=>wt.merge(dir,w,'x'),/çakıştı.*a\.txt/);
  assert.equal(fs.readFileSync(path.join(dir,'a.txt'),'utf8').split(String.fromCharCode(13)).join(''),'ana\n');
  assert.equal(wt.dirty(dir),false);
  assert.ok(fs.existsSync(w.path),'çakışmada çalışma ağacı korunur');
  wt.remove(dir,w);assert.equal(fs.existsSync(w.path),false);
});

test('kirli ana klasörde birleştirme reddedilir',()=>{
  const dir=repo(),w=wt.create(dir,'s3');
  fs.writeFileSync(path.join(dir,'a.txt'),'kirli\n');
  assert.throws(()=>wt.merge(dir,w),/kaydedilmemiş/);
  wt.remove(dir,w);
});

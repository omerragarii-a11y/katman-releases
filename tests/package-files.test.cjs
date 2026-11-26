const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const packaged=()=>{
  const src=fs.readFileSync(path.join(root,'package.cjs'),'utf8');
  const list=src.match(/for\s*\(\s*const f of\s*\[([^\]]+)\]\s*\)\s*copy\(/);
  assert.ok(list,'package.cjs dosya listesi bulunamadı');
  return new Set([...list[1].matchAll(/'([^']+)'/g)].map(m=>m[1]));
};

test('ana süreçteki her yerel require paket listesinde',()=>{
  const files=packaged(),seen=new Set(),queue=['main.cjs','preload.cjs'];
  // A file is packaged when it, or one of its parent folders (e.g. 'actions'), is in the list.
  const listed=f=>f.split('/').some((_,i,parts)=>files.has(parts.slice(0,i+1).join('/')));
  while(queue.length){
    const f=queue.shift();if(seen.has(f))continue;seen.add(f);
    assert.ok(listed(f),f+' package.cjs listesinde yok; paketli uygulama açılışta çöker');
    const src=fs.readFileSync(path.join(root,f),'utf8');
    for(const m of src.matchAll(/require\('(\.\.?\/[^']+\.cjs)'\)/g))queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(f),m[1])));
  }
  assert.ok(seen.has('actions/chat-ops.cjs'));
  assert.ok(seen.has('quota.cjs'));
});

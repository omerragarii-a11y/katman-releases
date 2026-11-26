const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {listSessions,isValidSessionId,listClaudeSessions,listCodexSessions,encodeProjectPath}=require('../cli-sessions.cjs');

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'katman-cli-sessions-test-'));
  t.after(()=>{try{fs.rmSync(root,{force:true,recursive:true,maxRetries:6,retryDelay:80})}catch{}});
  function write(rel,data){const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data)}
  return {root,write};
}

test('encodeProjectPath converts paths to encoded format',()=>{
  assert.ok(encodeProjectPath('C:\\Users\\Test').includes('users'));
  assert.ok(encodeProjectPath('C:\\Users\\Test').includes('test'));
  assert.ok(encodeProjectPath('C:\\Users\\Avsta\\Documents\\ChatGPT\\ai ofis 3d  pixxel').includes('chatgpt'));
  assert.ok(encodeProjectPath('C:\\Users\\Avsta\\Documents\\ChatGPT\\ai ofis 3d  pixxel').includes('pixxel'));
});

test('isValidSessionId validates session ID format',()=>{
  assert.equal(isValidSessionId('01ab0abb-db71-42fd-8d3d-30037c88c2b3'),true);
  assert.equal(isValidSessionId('short'),false);
  assert.equal(isValidSessionId('01ab0abb-db71-42fd-8d3d-30037c88c2b3-extra-long-invalid-string-padding-padding-padding-padding-padding-padding-padding-padding-padding-padding-padding-padding-extra-invalid'),false);
  assert.equal(isValidSessionId('invalid!@#$'),false);
  assert.equal(isValidSessionId(''),false);
  assert.equal(isValidSessionId(null),false);
  assert.equal(isValidSessionId(123),false);
});

test('listClaudeSessions reads Claude session files for matching project',t=>{
  const {root,write}=fixture(t);
  const fakeHome=fs.mkdtempSync(path.join(os.tmpdir(),'claude-home-test-'));
  t.after(()=>{
    try{fs.rmSync(fakeHome,{force:true,recursive:true})}catch{}
  });

  const projectPath=path.join(root,'my-project');
  fs.mkdirSync(projectPath,{recursive:true});

  const encoded=encodeProjectPath(projectPath);
  const sessionDir=path.join(fakeHome,'.claude','projects',encoded);
  fs.mkdirSync(sessionDir,{recursive:true});

  const sessionId='01ab0abb-db71-42fd-8d3d-30037c88c2b3';
  const sessionFile=path.join(sessionDir,sessionId+'.jsonl');
  fs.writeFileSync(sessionFile,
    '{"type":"session-owner","sessionId":"'+sessionId+'"}\n'+
    '{"type":"user","message":{"role":"user","content":"Hello, please help me understand this code."}}\n'+
    '{"type":"assistant","message":{"role":"assistant","content":"I can help!"}}\n'
  );

  const sessions=listClaudeSessions(projectPath,fakeHome);
  assert.equal(sessions.length,1);
  assert.equal(sessions[0].id,sessionId);
  assert.equal(sessions[0].engine,'claude');
  assert.ok(sessions[0].title.includes('Hello'));
  assert.equal(sessions[0].messageCount,3);
});

test('listClaudeSessions ignores symlinks and invalid files',t=>{
  const {root,write}=fixture(t);
  const fakeHome=fs.mkdtempSync(path.join(os.tmpdir(),'claude-home-test-'));
  t.after(()=>{
    try{fs.rmSync(fakeHome,{force:true,recursive:true})}catch{}
  });

  const projectPath=path.join(root,'my-project');
  fs.mkdirSync(projectPath,{recursive:true});

  const encoded=encodeProjectPath(projectPath);
  const sessionDir=path.join(fakeHome,'.claude','projects',encoded);
  fs.mkdirSync(sessionDir,{recursive:true});

  const sessionId='01ab0abb-db71-42fd-8d3d-30037c88c2b3';
  const sessionFile=path.join(sessionDir,sessionId+'.jsonl');
  fs.writeFileSync(sessionFile,'{"type":"session-owner","sessionId":"'+sessionId+'"}\n');

  fs.writeFileSync(path.join(sessionDir,'invalid.txt'),'not a session');
  fs.writeFileSync(path.join(sessionDir,'not-uuid.jsonl'),'{"type":"session-owner"}');

  const sessions=listClaudeSessions(projectPath,fakeHome);
  assert.equal(sessions.length,1);
  assert.equal(sessions[0].id,sessionId);
});

test('listCodexSessions finds sessions with matching cwd',t=>{
  const {root,write}=fixture(t);
  const fakeHome=fs.mkdtempSync(path.join(os.tmpdir(),'codex-home-test-'));
  t.after(()=>{
    try{fs.rmSync(fakeHome,{force:true,recursive:true})}catch{}
  });

  const projectPath=path.resolve(path.join(root,'my-project'));
  fs.mkdirSync(projectPath,{recursive:true});

  const sessionId='01a1f64c-310f-7590-8203-b89b731b4631';
  const sessionDate=path.join(fakeHome,'.codex','sessions','2026','11','20');
  fs.mkdirSync(sessionDate,{recursive:true});

  const sessionFile=path.join(sessionDate,'rollout-2026-11-20T03-12-31-'+sessionId+'.jsonl');
  const metaLine=JSON.stringify({
    timestamp:'2026-11-20T00:12:34.475Z',
    ordinal:0,
    type:'session_meta',
    payload:{
      account_scoped:true,
      session_id:sessionId,
      cwd:projectPath
    }
  });
  const userLine=JSON.stringify({
    type:'user',
    message:{role:'user',content:'Check this code.'}
  });
  fs.writeFileSync(sessionFile,metaLine+'\n'+userLine+'\n');

  const sessions=listCodexSessions(projectPath,fakeHome);
  assert.equal(sessions.length,1);
  assert.equal(sessions[0].id,sessionId);
  assert.equal(sessions[0].engine,'codex');
  assert.ok(sessions[0].title.includes('Check'));
});

test('listCodexSessions ignores sessions with non-matching cwd',t=>{
  const {root,write}=fixture(t);
  const fakeHome=fs.mkdtempSync(path.join(os.tmpdir(),'codex-home-test-'));
  t.after(()=>{
    try{fs.rmSync(fakeHome,{force:true,recursive:true})}catch{}
  });

  const projectPath=path.resolve(path.join(root,'my-project'));
  const otherPath=path.resolve(path.join(root,'other-project'));
  fs.mkdirSync(projectPath,{recursive:true});
  fs.mkdirSync(otherPath,{recursive:true});

  const sessionId='01a1f64c-310f-7590-8203-b89b731b4631';
  const sessionDate=path.join(fakeHome,'.codex','sessions','2026','11','20');
  fs.mkdirSync(sessionDate,{recursive:true});

  const sessionFile=path.join(sessionDate,'rollout-2026-11-20T03-12-31-'+sessionId+'.jsonl');
  const metaLine=JSON.stringify({
    type:'session_meta',
    payload:{session_id:sessionId,cwd:otherPath}
  });
  fs.writeFileSync(sessionFile,metaLine+'\n');

  const sessions=listCodexSessions(projectPath,fakeHome);
  assert.equal(sessions.length,0);
});

test('listSessions returns combined Claude and Codex sessions',t=>{
  const {root,write}=fixture(t);
  const fakeHome=fs.mkdtempSync(path.join(os.tmpdir(),'combined-home-test-'));
  t.after(()=>{
    try{fs.rmSync(fakeHome,{force:true,recursive:true})}catch{}
  });

  const projectPath=path.resolve(path.join(root,'project'));
  fs.mkdirSync(projectPath,{recursive:true});

  const claudeId='01ab0abb-db71-42fd-8d3d-30037c88c2b3';
  const encoded=encodeProjectPath(projectPath);
  const claudeDir=path.join(fakeHome,'.claude','projects',encoded);
  fs.mkdirSync(claudeDir,{recursive:true});
  fs.writeFileSync(path.join(claudeDir,claudeId+'.jsonl'),
    '{"type":"session-owner","sessionId":"'+claudeId+'"}\n'+
    '{"type":"user","message":{"role":"user","content":"Claude session"}}\n'
  );

  const codexId='01a1f64c-310f-7590-8203-b89b731b4631';
  const codexDate=path.join(fakeHome,'.codex','sessions','2026','11','20');
  fs.mkdirSync(codexDate,{recursive:true});
  fs.writeFileSync(path.join(codexDate,'rollout-'+codexId+'.jsonl'),
    JSON.stringify({type:'session_meta',payload:{session_id:codexId,cwd:projectPath}})+'\n'+
    JSON.stringify({type:'user',message:{role:'user',content:'Codex session'}})+'\n'
  );

  const result=listSessions(projectPath,fakeHome);
  assert.equal(result.claude.length,1);
  assert.equal(result.claude[0].engine,'claude');
  assert.equal(result.codex.length,1);
  assert.equal(result.codex[0].engine,'codex');
});

test('listSessions handles empty project path',()=>{
  const result=listSessions('');
  assert.deepEqual(result,{claude:[],codex:[]});

  const result2=listSessions(null);
  assert.deepEqual(result2,{claude:[],codex:[]});
});

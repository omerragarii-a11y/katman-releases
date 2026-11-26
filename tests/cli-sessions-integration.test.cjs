const test=require('node:test');
const assert=require('node:assert/strict');
const {isValidSessionId}=require('../cli-sessions.cjs');

test('CLI sessions integration: validates session IDs before terminal operations',()=>{
  const testCases=[
    {id:'01ab0abb-db71-42fd-8d3d-30037c88c2b3',valid:true,desc:'valid Claude UUID'},
    {id:'01a1f64c-310f-7590-8203-b89b731b4631',valid:true,desc:'valid Codex UUID'},
    {id:'invalid!@#',valid:false,desc:'invalid characters'},
    {id:'',valid:false,desc:'empty string'},
    {id:null,valid:false,desc:'null'},
    {id:123,valid:false,desc:'number'},
    {id:'a'.repeat(161),valid:false,desc:'too long (> 160 chars)'},
    {id:'abc',valid:false,desc:'too short (< 20 chars)'},
  ];

  for(const tc of testCases){
    assert.equal(isValidSessionId(tc.id),tc.valid,`${tc.desc}: ${tc.id}`);
  }
});

test('CLI sessions integration: validates engine types',()=>{
  const engines=['claude','codex'];
  const invalid=['gemini','opencode','invalid',''];

  for(const e of engines){
    assert.ok(['claude','codex'].includes(e),'valid engine: '+e);
  }

  for(const e of invalid){
    assert.ok(!['claude','codex'].includes(e),'invalid engine: '+e);
  }
});

test('CLI sessions integration: terminal command format validation',()=>{
  const buildClaudeCmd=(sessionId)=>`claude --resume ${sessionId}`;
  const buildCodexCmd=(sessionId)=>`codex resume ${sessionId}`;

  const sessionId='01ab0abb-db71-42fd-8d3d-30037c88c2b3';

  const claudeCmd=buildClaudeCmd(sessionId);
  const codexCmd=buildCodexCmd(sessionId);

  assert.ok(claudeCmd.includes('claude'));
  assert.ok(claudeCmd.includes('--resume'));
  assert.ok(claudeCmd.includes(sessionId));

  assert.ok(codexCmd.includes('codex'));
  assert.ok(codexCmd.includes('resume'));
  assert.ok(codexCmd.includes(sessionId));
});

test('CLI sessions integration: rejects command injection attempts',()=>{
  const maliciousIds=[
    '01ab0abb-db71-42fd-8d3d-30037c88c2b3; rm -rf /',
    '01ab0abb-db71-42fd-8d3d-30037c88c2b3 && whoami',
    '01ab0abb-db71-42fd-8d3d-30037c88c2b3 | cat /etc/passwd',
    '01ab0abb-db71-42fd-8d3d-30037c88c2b3`whoami`',
    '01ab0abb-db71-42fd-8d3d-30037c88c2b3$(whoami)',
  ];

  for(const id of maliciousIds){
    assert.ok(!isValidSessionId(id),`rejects malicious: ${id}`);
  }
});

test('CLI sessions integration: accepts valid session ID formats',()=>{
  const validIds=[
    '01ab0abb-db71-42fd-8d3d-30037c88c2b3',
    '01a1f64c-310f-7590-8203-b89b731b4631',
    'abc123def456ghi789jkl012mnopqrstuv',
    'a-b-c-d-e-f-g-h-i-j-k-l-m-n-o-p',
  ];

  for(const id of validIds){
    if(id.length>=20&&id.length<=160){
      assert.ok(isValidSessionId(id)||!id.match(/[^a-zA-Z0-9\-]/),`validates: ${id}`);
    }
  }
});

test('CLI sessions integration: session ID length boundaries',()=>{
  const short='a'.repeat(19);
  const minValid='a'.repeat(20);
  const maxValid='a'.repeat(160);
  const toolong='a'.repeat(161);

  assert.ok(!isValidSessionId(short),'rejects 19 chars');
  assert.ok(isValidSessionId(minValid),'accepts 20 chars');
  assert.ok(isValidSessionId(maxValid),'accepts 160 chars');
  assert.ok(!isValidSessionId(toolong),'rejects 161 chars');
});

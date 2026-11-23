const test=require('node:test'),assert=require('node:assert/strict');
const {parseClaudeLimits}=require('../engine.cjs');

test('Claude per-window usage preserves zero and does not infer missing usage',()=>{
 const now=Math.floor(Date.now()/1000);
 const data=parseClaudeLimits({type:'rate_limit_event',rate_limit_info:{rateLimitType:'five_hour',unifiedWindows:{
  five_hour:{utilization:0,resetsAt:now+18000},
  seven_day:{utilization:.41,resetsAt:now+604800}
 }}});
 assert.equal(data.primary.usedPercent,0);
 assert.equal(data.secondary.usedPercent,41);
 assert.equal(data.secondary.windowDurationMins,10080);
 assert.equal(data.primary.resetsAt,now+18000);
 assert.deepEqual(parseClaudeLimits({type:'rate_limit_event',rate_limit_info:{rateLimitType:'five_hour',resetsAt:now}}),{});
});

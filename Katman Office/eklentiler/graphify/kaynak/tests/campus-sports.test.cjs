const {test}=require('node:test');
const assert=require('node:assert/strict');

test('Football and basketball preserve their rosters and loop the ball across the court',async()=>{
 const {sportSquads,playFrame}=await import('../ui/campus-sports.js');
 const [football,basket]=sportSquads();
 assert.equal(football.formation.length,11);
 assert.equal(basket.formation.length,6);
 for(const squad of [football,basket]){
  let peak=0;
  const samples=new Set();
  for(let t=0;t<40;t+=.125){
   const {players,ball}=playFrame(squad,t);
   assert.ok(players.every(player=>Math.abs(player.x-squad.x)<8.5&&Math.abs(player.z)<12.5));
   assert.ok(Number.isFinite(ball.y)&&Math.abs(ball.x-squad.x)<8.5&&Math.abs(ball.z)<12.5);
   peak=Math.max(peak,ball.y);
   samples.add(ball.z.toFixed(1));
  }
  assert.ok(samples.size>50);
  assert.ok(squad.kind==='basket'?peak>2.15:peak<.25);
 }
});

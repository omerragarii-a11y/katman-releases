const test=require('node:test'),assert=require('node:assert/strict');

test('Desk routes clear furniture and glass in every rotated room',async()=>{
 const {officeRooms,architecture}=await import('../ui/scene.js');
 const {walkingMap}=await import('../ui/walking-map.js');
 const rooms=officeRooms(architecture()),nav=walkingMap(rooms,[]);
 const desks=[[-9.5,-5.7],...[-2.25,1.55,5.35].flatMap(z=>[-4.25,.1,4.45].map(x=>[x,z]))];
 for(const room of rooms){
  const world=(x,z)=>[room.x+room.flip*x,room.z+room.flip*z];
  for(const [i,[x,z]] of desks.entries()){
   const home=world(x,z+1.18),seat=room.index*10+i+1;
   for(const target of [[room.x/3,0],world(-3.1,-4.5),world(-10.6,5.5),world(9.02,-1.56),world(9.15,-6.85),[27,2.25]]){
    const path=nav.route(home,target,seat);
    assert.ok(path.length,'unreachable from room '+room.index+', seat '+i+' to '+target);
    assert.ok(nav.clear(home,path[0],seat));
    for(let j=1;j<path.length;j++)assert.ok(nav.clear(path[j-1],path[j]));
   }
  }
 }
});

test('A rotated hallway obstacle blocks the shortcut and never allows movement through it',async()=>{
 const {walkingMap}=await import('../ui/walking-map.js');
 const nav=walkingMap([],[{x:0,y:.2,z:0,w:3,h:1.5,d:1,ry:Math.PI/4}]);
 assert.equal(nav.clear([-4,0],[4,0]),false);
 const path=nav.route([-4,0],[4,0]);assert.ok(path.length>2);
 for(let i=1;i<path.length;i++)assert.ok(nav.clear(path[i-1],path[i]));
});

test('Diagonal 2 team + 2 solo rooms allow clear walking from all 40 desks',async()=>{
 const {officeRooms,architecture}=await import('../ui/scene.js');
 const {walkingMap}=await import('../ui/walking-map.js');
 const rooms=officeRooms(architecture({solo:false}),architecture({solo:true})),nav=walkingMap(rooms,[]);
 for(const room of rooms){
  const world=(x,z)=>[room.x+room.flip*x,room.z+room.flip*z];
  const restGoal=room.kind==='solo'?world(-9.7,-5.6):world(-10.6,5.5);
  for(const [i,[x,z]] of room.desks.entries()){
   const home=world(x,z+1.18),seat=room.index*10+i+1;
   for(const target of [[room.x/3,0],world(-3.1,-4.5),restGoal,world(9.02,-1.56),world(9.15,-6.85),[27,2.25]]){
    const path=nav.route(home,target,seat);
    assert.ok(path.length,'unreachable from '+room.kind+' room '+room.index+', desk '+i+' to '+target);
    assert.ok(nav.clear(home,path[0],seat));
    for(let j=1;j<path.length;j++)assert.ok(nav.clear(path[j-1],path[j]));
   }
  }
 }
});

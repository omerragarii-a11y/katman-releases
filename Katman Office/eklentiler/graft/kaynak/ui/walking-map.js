const STEP=.34,CLEARANCE=.43;
const SIZE_X=181,SIZE_Z=201,MIN_X=-30.6,MIN_Z=-34;
const xOf=i=>MIN_X+(i%SIZE_X)*STEP,zOf=i=>MIN_Z+Math.floor(i/SIZE_X)*STEP;

export function walkingMap(rooms,hallway){
  const count=SIZE_X*SIZE_Z,blocked=new Uint8Array(count);
  const obstacles=[...rooms.flatMap(room=>[...room.parts,...room.glass]),...hallway].filter(p=>{
    const floor=Math.abs(p.z)<11?-.43:0;
    return !p.walkable&&p.y+p.h/2>floor+.28&&p.y-p.h/2<floor+1.66;
  }).map(p=>{
    const c=Math.cos(p.ry||0),s=Math.sin(p.ry||0),w=p.w/2+CLEARANCE,d=p.d/2+CLEARANCE;
    return {x:p.x,z:p.z,w,d,c,s,seat:p.seat,boundX:Math.abs(w*c)+Math.abs(d*s),boundZ:Math.abs(w*s)+Math.abs(d*c)};
  });
  function floorAt(x,z){
    if(Math.abs(z)<=10.65&&Math.abs(x)<=28.1)return true;
    return rooms.some(r=>
      Math.abs(x-r.x)<=12.95&&Math.abs(z-r.z)<=9.5||
      Math.abs(x-r.x)<1.93&&(z-r.z)*r.flip>=8.8&&(z-r.z)*r.flip<=12
    );
  }
  function overlaps(b,x,z){
    const dx=x-b.x,dz=z-b.z;
    return Math.abs(dx*b.c-dz*b.s)<b.w&&Math.abs(dx*b.s+dz*b.c)<b.d;
  }
  for(let i=0;i<count;i++)if(!floorAt(xOf(i),zOf(i)))blocked[i]=1;
  for(const b of obstacles){
    const x0=Math.max(0,Math.ceil((b.x-b.boundX-MIN_X)/STEP)),x1=Math.min(SIZE_X-1,Math.floor((b.x+b.boundX-MIN_X)/STEP));
    const z0=Math.max(0,Math.ceil((b.z-b.boundZ-MIN_Z)/STEP)),z1=Math.min(SIZE_Z-1,Math.floor((b.z+b.boundZ-MIN_Z)/STEP));
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){const i=z*SIZE_X+x;if(overlaps(b,xOf(i),zOf(i)))blocked[i]=1}
  }
  function clear(a,b,seat){
    const left=Math.min(a[0],b[0]),right=Math.max(a[0],b[0]),front=Math.min(a[1],b[1]),back=Math.max(a[1],b[1]);
    const nearby=obstacles.filter(o=>(!seat||o.seat!==seat)&&o.x+o.boundX>=left&&o.x-o.boundX<=right&&o.z+o.boundZ>=front&&o.z-o.boundZ<=back);
    const n=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.10));
    for(let i=0;i<=n;i++){
      const x=a[0]+(b[0]-a[0])*i/n,z=a[1]+(b[1]-a[1])*i/n;
      if(!floorAt(x,z)||nearby.some(o=>overlaps(o,x,z)))return false;
    }
    return true;
  }
  function nearby(point,radius){
    const x0=Math.round((point[0]-MIN_X)/STEP),z0=Math.round((point[1]-MIN_Z)/STEP),range=Math.ceil(radius/STEP),near=[];
    for(let z=Math.max(0,z0-range);z<=Math.min(SIZE_Z-1,z0+range);z++)for(let x=Math.max(0,x0-range);x<=Math.min(SIZE_X-1,x0+range);x++){
      const i=z*SIZE_X+x,d=Math.hypot(xOf(i)-point[0],zOf(i)-point[1]);
      if(!blocked[i]&&d<=radius)near.push({i,d});
    }
    return near.sort((a,b)=>a.d-b.d);
  }
  function route(start,target,seat=null,radius=1.55){
    const roots=nearby(start,1.65).filter(({i})=>clear(start,[xOf(i),zOf(i)],seat));
    const goals=nearby(target,radius);
    if(!roots.length||!goals.length)return [];
    const parent=new Int32Array(count).fill(-2),queue=new Int32Array(count);
    let read=0,write=0;
    for(const {i} of roots){parent[i]=-1;queue[write++]=i}
    const preferred=goals[0].i;
    while(read<write){
      const i=queue[read++];if(i===preferred)break;
      const col=i%SIZE_X;
      for(const next of [col>0?i-1:-1,col<SIZE_X-1?i+1:-1,i-SIZE_X,i+SIZE_X]){
        if(next<0||next>=count||blocked[next]||parent[next]!==-2)continue;
        parent[next]=i;queue[write++]=next;
      }
    }
    let end=goals.find(({i})=>parent[i]!==-2)?.i;
    if(end===undefined)return [];
    const path=[];while(end!==-1){path.push([xOf(end),zOf(end)]);end=parent[end]}
    path.reverse();
    if(clear(path.at(-1),target))path.push(target);
    const smooth=[path[0]];
    for(let from=0;from<path.length-1;){
      let to=Math.min(path.length-1,from+24);
      while(to>from+1&&!clear(path[from],path[to]))to--;
      if(!clear(path[from],path[to]))return [];
      smooth.push(path[to]);from=to;
    }
    return smooth;
  }
  return {route,clear};
}

import {avatarParts} from './appearance.js';

const football=[[-.3,-10],[-5,-6],[4.5,-7],[-1,-4],[-6.6,-1],[4,0],[-5,4],[.6,5],[6,5],[-2,8],[.3,10.7]];
const basket=[[-5.1,-3.4],[-1.6,-6],[4.2,-4.5],[-4.6,4.4],[.6,6.3],[5,3.4]];
const soccerPasses=[0,1,3,5,8,9,10,6,4,2,0];
const hoopPasses=[0,2,1,'north',4,3,5,4,'south',0];
const mix=(a,b,t)=>a+(b-a)*t;

export function sportSquads(){
  return [
    {kind:'football',x:41,formation:football,plays:soccerPasses,seconds:2.05,ball:'#f0e9d0'},
    {kind:'basket',x:-41,formation:basket,plays:hoopPasses,seconds:2.15,ball:'#e79b56'}
  ];
}

function athlete(squad,index,time){
  const [x,z]=squad.formation[index],phase=index*2.34;
  return {
    x:squad.x+x+Math.sin(time*.65+phase)*.84,
    z:z+Math.cos(time*.58+phase)*.63,
    y:-.33
  };
}

export function playFrame(squad,time){
  const {plays,seconds,kind}=squad;
  const step=Math.floor(time/seconds),phase=time/seconds-step;
  const from=plays[step%(plays.length-1)],to=plays[step%(plays.length-1)+1];
  const hoop=typeof to==='string',rebound=typeof from==='string';
  const point=value=>{
    if(typeof value==='number')return athlete(squad,value,time);
    return {x:squad.x,z:value==='north'?-10.46:10.46,y:2.03};
  };
  const a=point(from),b=point(to);
  const moving=Math.max(0,Math.min(1,(phase-.25)/.75));
  const basketGame=kind==='basket';
  const lift=hoop?1.55:rebound?.7:basketGame?.62:.09;
  const startY=rebound?a.y:basketGame?.82:.0,endY=hoop?b.y:basketGame?.82:0;
  const ball={x:mix(a.x,b.x,moving),z:mix(a.z,b.z,moving),
    y:mix(startY,endY,moving)+4*moving*(1-moving)*lift};
  if(basketGame&&phase<.25&&!rebound)ball.y=.24+.58*Math.abs(Math.cos(time*11));
  const players=squad.formation.map((_,index)=>{
    const pos=athlete(squad,index,time);
    const dx=ball.x-pos.x,dz=ball.z-pos.z;
    const stride=Math.sin(time*5+index*1.27);
    const shooting=basketGame&&index===from&&hoop&&phase<.53;
    const receiving=basketGame&&index===to&&phase>.77;
    return {...pos,ry:Math.atan2(dx,dz),stride,reach:shooting?.54:receiving?.25:0};
  });
  return {players,ball};
}

export function npcParts(index,group){
  const color=group==='hall'?'#b89b72':(index%2===0?'#648cb7':'#b86156');
  return Object.entries(avatarParts({look:((group==='basket'?15:2)+index*7)%64,gender:index%3?'male':'female',color}))
    .flatMap(([limb,boxes])=>boxes.map(part=>({...part,limb})));
}

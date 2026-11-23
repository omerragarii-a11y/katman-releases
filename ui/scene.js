import {walkingMap} from './walking-map.js';
import {sportSquads,playFrame,npcParts} from './campus-sports.js';
import {campusExteriorZones,parkingVehicles} from './campus-exterior.js';
import * as THREE from '../node_modules/three/build/three.module.js';
import {avatarParts,appearanceOf,characterPose,buildCharacterRig,applyRigPose,DESK_ROUTINES} from './appearance.js';

const INK='#344238',STEEL='#738880',CREAM='#f1e4c8',PINE='#44745b',CLAY='#ce7655',OAK='#be8a5f',DARK_OAK='#795941',BRASS='#cfad68';
const DESKS=[[-9.5,-5.7],...[-2.25,1.55,5.35].flatMap(z=>[-4.25,.1,4.45].map(x=>[x,z]))];
// Bireysel ajan odası: lider ofisi/cam bölme olmadan ortak çalışma alanında 10 eşit masa (4 + 4 + 2).
export const DESKS_SOLO=[
  ...[-8.60,-4.25,.10,4.45].map(x=>[x,-2.25]),
  ...[-8.60,-4.25,.10,4.45].map(x=>[x,1.55]),
  [-4.25,5.35],[.10,5.35]
];
const TAU=Math.PI*2;
const makePart=(x,y,z,w,h,d,color,ry=0,rz=0,rx=0)=>({x,y,z,w,h,d,color,ry,rz,rx});
const choice=(items,n)=>items[Math.abs(n)%items.length];

export function architecture({solo=false}={}){
  const parts=[],glass=[],signs=[],displays=[];
  const box=(...args)=>{const p=makePart(...args);parts.push(p);return p};
  const pane=(...args)=>glass.push(makePart(...args));
  const sign=(x,y,z,w,h,text,bg,fg,rot=0)=>signs.push({x,y,z,w,h,text,bg,fg,rot});
  const rug=(x,z,w,d,base,edge)=>{
    box(x,.04,z,w,.055,d,base);
    for(const [sx,sz,sw,sd] of [[0,-d/2+.16,w-.24,.075],[0,d/2-.16,w-.24,.075],[-w/2+.16,0,.075,d-.24],[w/2-.16,0,.075,d-.24]])box(x+sx,.075,z+sz,sw,.025,sd,edge);
  };
  function plant(x,z,s=1,v=0,y=0){
    const pot=choice(['#c98665','#e5d7b6','#627e68','#a5624d'],v);
    box(x,y+.3*s,z,.62*s,.60*s,.62*s,pot);box(x,y+.6*s,z,.72*s,.15*s,.72*s,pot);
    box(x,y+.68*s,z,.58*s,.03*s,.58*s,'#5b4c3d');
    for(let i=0;i<6;i++){
      const a=i*2.4+v,dx=Math.cos(a),dz=Math.sin(a),height=(.58+((i*17+v)%5)*.17)*s;
      box(x+dx*.1*s,y+.68*s+height*.35,z+dz*.1*s,.07*s,height*.7,.07*s,'#587648');
      box(x+dx*.22*s,y+.69*s+height*.7,z+dz*.22*s,.28*s,height*.55,.34*s,choice(['#608c53','#799c5e','#3e7953','#a4b875','#47734e'],i+v),a,.22*Math.cos(a),-.27*Math.sin(a));
    }
  }
  function olive(x,z,s=1){
    box(x,.26*s,z,.91*s,.50*s,.91*s,'#b47c5b');box(x,.55*s,z,1.05*s,.18*s,1.05*s,'#cf9870');
    box(x,.65*s,z,.86*s,.04*s,.86*s,DARK_OAK);box(x,1.41*s,z,.17*s,1.65*s,.16*s,'#816649');
    for(let i=0;i<9;i++){
      const angle=i*2.4,dy=i*.13*s,spread=(.28+(.5-Math.abs(i-4)*.09)) * s;
      const dx=Math.cos(angle)*spread,dz=Math.sin(angle)*spread;
      box(x+dx*.48,1.65*s+dy,z+dz*.48,.12*s,.66*s,.13*s,DARK_OAK,angle,dx*.68);
      box(x+dx,1.95*s+dy,z+dz,.78*s,.56*s,.67*s,choice(['#63874f','#7f9d5c','#789752','#9aae65','#52784a'],i),angle);
      box(x+dx-.09*s,2.22*s+dy,z+dz,.55*s,.19*s,.46*s,choice(['#91a95f','#87a463','#a2b370'],i),angle);
    }
  }
  function table(x,z,w,d,top=OAK,height=1.10){
    for(const dx of [-1,1])for(const dz of [-1,1])box(x+dx*(w/2-.20),height/2,z+dz*(d/2-.16),.14,height,.14,DARK_OAK);
    box(x,height,z,w,.17,d,top);
  }
  function chair(x,z,c,scale=1){
    const b=(dx,y,dz,w,h,d,col)=>box(x+dx*scale,y*scale,z+dz*scale,w*scale,h*scale,d*scale,col);
    b(0,.45,0,.16,.70,.16,STEEL);b(0,.13,0,.84,.11,.14,INK);b(0,.13,0,.14,.11,.83,INK);
    b(0,.66,0,.88,.20,.82,c);b(0,.99,.34,.88,.70,.14,c);
    b(-.47,.78,0,.10,.14,.56,INK);b(.47,.78,0,.10,.14,.56,INK);
  }
  function bookcase(x,z,w,n=4){
    box(x,1.18,z+.03,w,2.36,.13,DARK_OAK);
    for(const dx of [-1,1])box(x+dx*(w/2-.07),1.2,z+.25,.14,2.4,.66,DARK_OAK);
    for(let i=0;i<4;i++)box(x,.13+i*.74,z+.24,w,.11,.65,OAK);
    const cols=['#a35b48','#758d7c','#e9ce9f','#4a6b78','#bfa45c','#758456'];
    for(let row=0;row<3;row++)for(let j=0;j<n;j++){
      const bx=x-w/2+.33+j*(w-.62)/n;
      const h=.32+((j*7+row*3)%4)*.08;
      box(bx,.205+row*.74+h/2,z+.34,.16+(j%2)*.05,h,.42,cols[(j+row*2)%cols.length],0,j===n-1?-.13:0);
    }
  }
  function desk(x,z,i){
    const isBoss=!solo&&i===0;
    const c=isBoss?'#9d694a':choice(['#c79465','#d2a574','#bc895f'],i);
    const width=isBoss?3.7:2.90,depth=1.36;
    box(x,.035,z+.25,width+.18,.035,1.70,'#a07c5b');
    for(const dx of [-1,1])box(x+dx*(width/2-.22),.56,z,.15,1.1,depth-.24,INK);
    box(x,1.12,z,width,.19,depth,c);box(x,1.02,z+depth/2-.03,width,.08,.09,DARK_OAK);
    box(x+.12,1.24,z-.23,.76,.07,.40,STEEL);box(x+.12,1.48,z-.32,.12,.46,.12,INK);
    const monitor=isBoss?1.50:1.28;
    box(x+.12,1.76,z-.32,monitor,.84,.15,'#354641');const pixels=parts.length;
    box(x+.12,1.77,z-.231,monitor-.11,.70,.025,choice(['#99c3bc','#8caebc','#abcbb8'],i));
    box(x+.12,1.78,z-.213,monitor-.23,.52,.019,'#779d9c');
    for(let l=0;l<3;l++)box(x-.13+l*.035,1.92-l*.105,z-.193,.39-l*.06,.04,.016,l===1?'#e6c47d':'#c5dbcb');
    displays[i]=[pixels,pixels+1,pixels+2,pixels+3,pixels+4].map((index,j)=>({index,lit:parts[index].color,unlit:j?'#647770':'#70847b'}));
    box(x+.13,1.25,z+.30,.88,.07,.31,INK);
    for(let k=0;k<3;k++)box(x+.13,1.294,z+.21+k*.085,.71,.014,.028,STEEL);
    box(x+.81,1.25,z+.29,.16,.08,.26,INK);
    box(x-.91,1.34,z+.13,.22,.24,.22,choice(['#c47559','#e9dcb8','#71957e'],i));box(x-.91,1.47,z+.13,.15,.015,.15,DARK_OAK);
    // Masa üstü su şişesi (gövde + etiket + kapak)
    box(x-.64,1.34,z+.18,.11,.24,.11,'#7dd3fc');box(x-.64,1.33,z+.18,.116,.07,.116,'#e0f2fe');box(x-.64,1.48,z+.18,.065,.05,.065,'#0284c7');
    if(i%3===0)plant(x+width/2-.31,z-.24,.35,i,1.23);
    else{box(x+width/2-.31,1.25,z-.19,.39,.08,.5,i%2?PINE:'#b47c58');box(x+width/2-.31,1.30,z-.19,.32,.025,.45,CREAM)}
    if(i===2||i===7){
      box(x-.92,.48,z-.40,.51,.83,.79,'#485d55');box(x-.92,.57,z+.01,.32,.045,.02,BRASS);
      for(let j=0;j<3;j++)box(x-.92,.39+j*.065,z+.012,.28,.022,.02,'#71867a');
    }
    if(i===3||i===6){
      box(x-.82,1.33,z-.32,.53,.12,.34,DARK_OAK);box(x-.82,1.59,z-.31,.52,.55,.08,INK,-.22);
      box(x-.80,1.61,z-.252,.41,.42,.025,'#c4b48b',-.22);
    }
    const seatStart=parts.length;
    chair(x,z+1.12,choice(['#a46b52','#668d76','#748c89','#9683a0'],i));
    for(let j=seatStart;j<parts.length;j++)parts[j].seat=i+1;
  }
  // Floating cutaway plinth and staggered parquet boards.
  box(0,-.71,0,27.75,.30,20.30,'#28382f');box(0,-.49,0,27.55,.24,20.15,'#586852');
  box(0,-.29,0,27.30,.26,19.96,'#b18b62');box(0,-.12,0,27,.19,19.75,'#a6825f');
  const planks=['#d7b589','#dcb98f','#d3ac80','#e1be93','#d8b187','#ceaa81','#e5c297'];
  for(let row=0;row<26;row++){
    const depth=19.68/26, z=-9.84+(row+.5)*depth;
    for(let from=-13.5-(row%3)*1.35,c=0;from<13.5;from+=4.25,c++){
      const lo=Math.max(-13.47,from),hi=Math.min(13.47,from+4.25);if(hi<=lo)continue;
      box((lo+hi)/2,-.005,z,hi-lo-.028,.035,depth-.028,choice(planks,row*19+c*13));
    }
  }
  for(let i=-12;i<=12;i+=3){box(i,-.41,9.998,1.79,.06,.045,'#c3aa7d');box(13.69,-.45,i*.70,.04,.055,1.06,'#c3aa7d')}
  // Sawtooth mullions surround the high clerestory windows.
  box(0,1.84,-9.82,27,3.67,.26,'#dad8be');box(-13.39,1.51,-.10,.27,3.02,19.43,'#d4cbb1');
  box(0,3.68,-9.82,27.15,.15,.40,'#688579');box(-13.39,3.04,-.1,.40,.14,19.60,'#688579');
  box(0,.24,-9.61,26.88,.44,.20,'#799582');box(-13.17,.23,-.1,.16,.42,19.56,'#799582');
  function windowWall(x,w){
    box(x,2.09,-9.61,w,2.39,.15,'#547b72');box(x,2.09,-9.50,w-.18,2.19,.06,'#abd4c6');
    box(x,2.55,-9.456,w-.22,.91,.025,'#c5e2cd');box(x,1.29,-9.45,w-.22,.42,.02,'#91b8a7');
    const count=Math.max(2,Math.round(w/1.12));for(let i=0;i<=count;i++)box(x-w/2+i*w/count,2.1,-9.40,.085,2.33,.12,'#648a7b');
    box(x,2.25,-9.39,w,.085,.12,'#668a79');box(x,.89,-9.38,w+.16,.13,.44,OAK);
  }
  windowWall(-8.96,7.65);windowWall(2.90,5.24);windowWall(10.46,4.90);
  for(const [z,d] of [[-6.3,5.45],[-.8,4.05],[5.35,5.50]]){
    box(-13.17,1.8,z,.15,1.90,d,'#64887b');box(-13.07,1.82,z,.045,1.70,d-.15,'#a4c8b9');
    box(-13.03,2.18,z,.035,.74,d-.17,'#c3dbbf');
    for(let k=0;k<=4;k++)box(-12.98,1.80,z-d/2+k*d/4,.09,1.90,.08,'#64887b');
    box(-12.99,1.86,z,.10,.07,d,'#64887b');box(-13.0,.81,z,.41,.14,d+.1,OAK);
  }
  for(const x of [-13.22,-4.72,6.09,13.26]){box(x,1.87,-9.50,.28,3.74,.47,'#909a80');box(x,3.57,-9.40,.52,.22,.63,'#718775')}
  if(!solo){
    // Lead's glass-walled studio, brass door hardware, shelves and framed print.
    rug(-9.49,-5.53,6.95,5.16,'#708e76','#c6c59c');
    function divider(x,z,len,alongX){
      const b=(a,y,w,h,d,col)=>alongX?box(x+a,y,z,w,h,d,col):box(x,y,z+a,d,h,w,col);
      const panels=Math.ceil(len/1.7);
      for(let i=0;i<=panels;i++)b(-len/2+len*i/panels,1.13,.09,2.27,.12,'#567467');
      b(0,2.28,len+.11,.105,.13,'#597769');b(0,.26,len,.45,.17,'#90a18c');b(0,1.15,len,.05,.12,'#8aa596');
      if(alongX)pane(x,1.45,z,len,.0+1.66,.035,'#9dbfaf');else pane(x,1.45,z,.035,1.66,len,'#9dbfaf');
    }
    divider(-10.94,-2.56,4.63,true);divider(-6.34,-6.5,5.91,false);desk(...DESKS[0],0);
    bookcase(-11.45,-9.13,2.35,7);olive(-7.29,-8.34,.93);
    box(-10.01,1.09,-7.83,2.50,.64,.43,PINE);box(-10.01,1.44,-7.82,2.61,.10,.51,OAK);
  }else{
    // Bireysel ajan odası: cam bölmesiz açık dinlenme köşesi (lider ofisi yok).
    rug(-9.7,-7.0,5.6,4.0,'#769285','#cad6b6');
    bookcase(-11.2,-9.13,3.0,8);
    box(-9.7,.42,-7.6,2.8,.56,1.15,'#965d48');box(-9.7,.76,-7.6,2.9,.34,1.15,'#c97d60');
    box(-9.7,1.10,-8.10,2.9,.84,.24,'#b86a51');
    olive(-7.15,-8.55,.88);
  }
  // Coffee bar with espresso machine, cups, tile backsplash and a chalk menu.
  rug(-1.75,-7.73,7.72,3.36,'#bd8467','#e2b896');
  for(let row=0;row<4;row++)for(let i=0;i<10;i++)box(-5.32+i*.65,1.43+row*.37,-9.46,.625,.344,.04,choice(['#dee0c8','#e7dfc6','#d3d4bd'],row*5+i));
  for(const x of [-4.76,-3.12,-1.48,.16]){
    box(x,.65,-8.96,1.58,1.26,1.04,'#608372');box(x,.69,-8.40,1.41,1.02,.065,'#779986');box(x,1.05,-8.34,.43,.065,.08,BRASS);
  }
  box(-2.30,1.32,-8.95,6.85,.17,1.20,'#e4dbbd');
  box(-3.97,1.73,-8.80,1.10,.73,.61,INK);box(-3.97,1.98,-8.46,.94,.16,.08,STEEL);
  for(let i=0;i<2;i++){box(-4.23+i*.50,1.75,-8.43,.08,.17,.15,BRASS);box(-4.23+i*.50,1.55,-8.42,.21,.18,.22,CREAM)}
  for(let i=0;i<3;i++)box(-1.77+i*.34,1.55,-8.90,.24,.26,.24,i===0?CLAY:CREAM);
  box(-.37,1.45,-8.90,.89,.055,.57,STEEL);box(-.35,1.48,-8.9,.69,.02,.36,INK);box(-.32,1.65,-9.14,.08,.34,.08,STEEL);
  box(-2.79,2.65,-9.32,2.75,1.23,.16,DARK_OAK);box(-2.79,2.65,-9.20,2.56,1.06,.06,INK);
  sign(-2.79,2.67,-9.15,2.31,.83,'K A H V E','#344238','#f6e4b7');
  box(-.59,2.84,-9.33,.89,.89,.15,DARK_OAK);box(-.59,2.84,-9.23,.75,.75,.07,CREAM);
  box(-.57,2.97,-9.16,.055,.26,.04,INK,0,-.20);box(-.49,2.82,-9.15,.20,.055,.04,INK);
  box(-2.37,1.04,-6.55,5.8,.23,1.05,OAK);for(const x of [-4.64,-.11])box(x,.52,-6.55,.27,.98,.75,INK);
  for(const x of [-4.12,-2.42,-.72]){box(x,.39,-5.69,.12,.68,.12,INK);box(x,.09,-5.69,.64,.08,.63,INK);box(x,.77,-5.69,.70,.15,.62,CLAY)}
  for(const x of [-4.47,-1.23]){box(x,3.20,-8.01,.055,.89,.055,INK);box(x,2.73,-8.01,.58,.15,.54,BRASS);box(x,2.62,-8.01,.70,.12,.62,'#eac487')}
  plant(.65,-8.91,.40,3,1.42);
  // Shared lunch table, booth benches, tableware and herbs.
  rug(4.28,-6.72,5.19,4.94,'#b89e69','#e2cea1');
  table(4.22,-6.88,2.79,2.08,'#cf9b68');
  for(const z of [-8.50,-5.28]){
    box(4.24,.42,z,2.85,.67,.70,'#936d4d');box(4.24,.79,z,2.93,.23,.79,'#72957b');box(4.24,1.07,z+(z<-6?-.31:.31),2.93,.67,.16,'#72957b');
  }
  plant(4.22,-6.88,.40,2,1.20);for(const dx of [-.8,.8])box(4.22+dx,1.22,-6.72,.44,.05,.43,CREAM);
  // Washroom cubicles with square porcelain, tank, basin and mirror.
  for(let i=0;i<7;i++)for(let j=0;j<5;j++)box(7.66+i*.87,.035,-9.20+j*.85,.84,.05,.82,(i+j)%2?'#bec4ac':'#d2cfb8');
  for(const x of [7.24,10.40]){box(x,.98,-7.71,.16,1.91,3.92,'#9da995');box(x,1.98,-7.71,.22,.10,3.99,'#798e7c')}
  for(const x of [8.82,11.87]){
    box(x,.61,-8.86,.92,1.10,.46,CREAM);box(x,.47,-8.28,.89,.65,1.05,'#e7e4d0');
    box(x,.83,-8.18,.91,.10,.86,'#faf4dc');box(x,.89,-8.13,.58,.02,.50,'#9ba99c');
    box(x+.66,.95,-6.0,.90,.24,.58,CREAM);box(x+.66,1.10,-5.99,.50,.04,.30,STEEL);
  }
  box(11.88,1.16,-5.71,2.82,2.23,.15,'#a8b09b');box(11.88,2.28,-5.71,2.90,.09,.21,'#748b7a');
  box(11.89,1.40,-5.60,.81,.66,.06,'#617f71');sign(11.89,1.41,-5.56,.65,.48,'WC','#617f71','#f4eed4');
  if(!solo){
    // The studio's nine workstations and floor markings.
    for(let i=1;i<DESKS.length;i++)desk(...DESKS[i],i);
    for(const x of [-6.68,6.77])for(let z=-3.20;z<7.9;z+=1.15)box(x,.035,z,.065,.028,.49,'#b39269');
    plant(-6.71,8.54,1.06,0);plant(6.75,-3.60,.82,5);
    // Library lounge with low vintage sofa, woven diamond rug and record player.
    rug(-9.97,3.53,6.36,8.93,'#879783','#cdd1af');
    for(let k=0;k<5;k++)for(let j=0;j<3;j++)box(-11.97+j*1.87,.09,.85+k*1.29,.34,.025,.34,'#b3b99a',Math.PI/4);
    bookcase(-10.57,-1.42,4.52,12);
    for(const z of [1.0,4.19]){
      box(-12.12,.42,z,1.43,.58,3.05,'#965d48');box(-12.14,.78,z,1.52,.38,3.05,'#c97d60');
      box(-12.77,1.15,z,.28,.91,3.14,'#b86a51');
      for(const dz of [-1.45,1.45])box(-12.05,.96,z+dz,1.40,.43,.25,'#bd7559');
      for(const dz of [-.80,.35])box(-12.49,1.27,z+dz,.24,.52,.58,dz<0?'#e4bc87':'#8fa78c',0,0,.12);
    }
    table(-9.93,2.72,1.52,3.04,'#cfaa7c',.58);box(-9.92,.73,2.04,.76,.08,.59,PINE,-.13);
    box(-10.03,.82,2.01,.52,.06,.44,CREAM,-.17);plant(-9.93,3.53,.47,1,.69);
    box(-9.61,.56,6.69,2.46,.93,1.13,'#b3875c');box(-9.61,1.06,6.69,2.61,.13,1.22,'#926b4d');
    box(-9.79,1.2,6.66,1.26,.14,.87,INK);box(-9.86,1.29,6.67,.62,.04,.58,STEEL);box(-9.86,1.32,6.67,.19,.02,.18,CLAY);
    for(const x of [-10.65,-8.52])box(x,1.39,6.65,.38,.56,.44,'#6f5745');
    olive(-12.02,7.08,1.02);plant(-7.36,.22,.74,1);
  }else{
    // Bireysel ortak çalışma zemini: lider bölmesi olmadan 10 eşit masa.
    rug(-2.05,1.55,16.4,10.8,'#7c9484','#c9d4b2');
    for(let i=0;i<DESKS_SOLO.length;i++)desk(...DESKS_SOLO[i],i);
    for(const x of [-10.85,6.77])for(let z=-3.20;z<7.9;z+=1.15)box(x,.035,z,.065,.028,.49,'#b39269');
    olive(-12.02,7.08,1.02);plant(6.75,-3.60,.82,5);plant(-11.8,1.55,.82,1);
  }
  // Training room: rubber tiles, treadmill, free weights, bench and storage.
  rug(10.48,.42,5.72,9.34,'#708879','#9ca891');
  for(let i=0;i<5;i++)for(let j=0;j<7;j++)box(8.14+i*1.14,.09,-3.51+j*1.27,1.11,.025,1.24,choice(['#758c7b','#7c907e','#728777'],i*3+j));
  for(const x of [9.02,11.41]){
    box(x,.27,-2.11,1.47,.33,2.69,'#4a5b50').walkable=true;box(x,.46,-2.07,1.13,.11,2.40,'#788a7e').walkable=true;
    for(const dx of [-.62,.62])box(x+dx,1.11,-3.06,.12,1.61,.14,STEEL,0,0,-.10);
    box(x,1.92,-3.1,1.48,.19,.24,INK);box(x,1.95,-3.04,.72,.20,.33,'#bac4a9');
    for(let j=0;j<7;j++)box(x,.528,-2.92+j*.274,.91,.012,.045,'#687d6f').walkable=true;
  }
  for(const x of [8.91,11.89])box(x,.48,2.96,.17,.92,.73,INK);
  box(10.42,1.00,2.96,3.46,.17,.66,STEEL);
  for(let k=0;k<4;k++){
    const x=9.02+k*.91;box(x,1.17,2.98,.64,.11,.11,STEEL);
    box(x-.25,1.22,2.98,.18,.34,.35,INK);box(x+.25,1.22,2.98,.18,.34,.35,INK);
  }
  table(10.52,.88,2.88,.72,'#45594e',.65);
  // The shared park reuses this garden geometry.
  function gardenBed(x,z,w,d){
    box(x,-.62,z,w+.19,.34,d+.19,'#435d4a');box(x,-.37,z,w,.24,d,'#af8260');box(x,-.14,z,w,.22,d,'#82915c');
    const nx=Math.ceil(w/1.25),nz=Math.ceil(d/1.25);
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)box(x-w/2+(i+.5)*w/nx,-.022,z-d/2+(j+.5)*d/nz,w/nx+.012,.05,d/nz+.012,choice(['#95aa71','#9bad75','#92a570','#a1b47e'],i*7+j*3));
  }
  const gardenStart=parts.length;
  gardenBed(16.02,7.72,5.04,4.34);gardenBed(13.28,12.13,10.52,4.48);
  for(let i=0;i<10;i++){
    const x=9.01+i*.89;box(x,.049,11.70+Math.sin(i*.38)*.37,.73,.08,.83,choice(['#c4b69e','#cfbda4','#bdae99'],i),i%2?.07:-.05);
  }
  for(let i=0;i<4;i++)box(16.31,.051,7.05+i*1.14,.83,.08,.93,choice(['#cfbda4','#c4b69e'],i),i%2?.10:-.10);
  olive(17.42,13.37,1.16);olive(17.64,6.31,.85);
  for(const [cx,cz] of [[8.86,13.68],[12.87,13.78],[14.63,6.01]]){
    box(cx,.18,cz,1.47,.34,.68,'#a26c4d');box(cx,.37,cz,1.52,.08,.75,OAK);
    for(let i=0;i<5;i++){const x=cx-.57+i*.27;box(x,.55,cz,.09,.31,.09,PINE);box(x,.72+(i%2)*.05,cz,.23,.16,.21,choice(['#d78b68','#e2bd65','#d296a2'],i))}
  }
  for(const x of [11.12,13.93])box(x,.34,13.32,.20,.66,.75,INK);
  for(let i=0;i<4;i++)box(12.53,.69,13.03+i*.19,3.37,.14,.16,OAK);
  box(12.53,1.03,13.66,3.38,.50,.13,OAK);plant(15.55,13.57,.73,2);
  function seatedGuest(x,z,turn,look,gender,seatOffset=.12){
    const model=Object.values(avatarParts({look,gender},true)).flat();
    for(const p of model){
      const dx=p.x*Math.cos(turn)+p.z*Math.sin(turn),dz=p.z*Math.cos(turn)-p.x*Math.sin(turn);
      box(x+dx,p.y+seatOffset,z+dz,p.w,p.h,p.d,p.color,p.ry+turn,p.rz,p.rx);
    }
  }
  seatedGuest(11.68,13.30,Math.PI+.16,30,'female');seatedGuest(13.51,13.31,Math.PI-.29,44,'male');
  seatedGuest(-12.02,3.65,Math.PI/2-.10,21,'female',.26);
  const garden=parts.splice(gardenStart);
  // Entry stairs, a patterned welcome runner and planted lobby corners.
  rug(.07,8.60,5.85,1.83,'#6d8b78','#b9c8a0');
  for(let i=0;i<3;i++)box(.07,-.10-i*.17,10.03+i*.31,4.69+i*.11,.20,.56,'#c7a47c');
  plant(-12.57,8.98,.76,5);plant(12.74,-4.50,.70,2);
  return {parts,glass,signs,displays,garden};
}

const geo=new THREE.BoxGeometry(1,1,1);
const dummy=new THREE.Object3D();
function instances(parts,material){
  const group=new THREE.InstancedMesh(geo,material,parts.length);
  for(const [i,p] of parts.entries()){
    dummy.position.set(p.x,p.y,p.z);dummy.scale.set(p.w,p.h,p.d);dummy.rotation.set(p.rx,p.ry,p.rz);
    dummy.updateMatrix();group.setMatrixAt(i,dummy.matrix);group.setColorAt(i,new THREE.Color(p.color));
  }
  group.castShadow=!material.transparent;group.receiveShadow=true;return group;
}
function signMesh(s){
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=128;
  const ctx=canvas.getContext('2d');ctx.fillStyle=s.bg;ctx.fillRect(0,0,384,128);ctx.fillStyle=s.fg;ctx.font='bold '+(s.text.length<3?82:48)+'px monospace';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(s.text,192,65,356);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(s.w,s.h),new THREE.MeshBasicMaterial({map}));
  mesh.position.set(s.x,s.y,s.z);mesh.rotation.y=s.rot;return mesh;
}
const corners=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const faces=[[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2]];
const faceLight=[.80,.91,.77,.84,1.03];
function tint(color,factor){
  const c=Number.parseInt(color.slice(1),16),channel=n=>Math.min(255,Math.round(n*factor));
  return (255<<24)|(channel(c&255)<<16)|(channel((c>>8)&255)<<8)|channel(c>>16);
}

export function officeRooms(teamTemplate,soloTemplate=null){
  // Çapraz yerleşim: 0 (sol üst) ve 3 (sağ alt) Takım odası; 1 (sağ üst) ve 2 (sol alt) Bireysel ajan odası.
  const positions=[
    [-15.3,-22,0,'team'],
    [15.3,-22,0,soloTemplate?'solo':'team'],
    [-15.3,22,Math.PI,soloTemplate?'solo':'team'],
    [15.3,22,Math.PI,'team']
  ];
  return positions.map(([x,z,ry,kind],index)=>{
    const flip=ry?-1:1;
    const tpl=kind==='solo'&&soloTemplate?soloTemplate:teamTemplate;
    const desks=kind==='solo'&&soloTemplate?DESKS_SOLO:DESKS;
    const transform=part=>({...part,x:x+flip*part.x,z:z+flip*part.z,ry:(part.ry??0)+ry,seat:part.seat?index*10+part.seat:undefined});
    return {index,kind,desks,template:tpl,x,z,ry,flip,parts:tpl.parts.map(transform),glass:tpl.glass.map(transform),
      signs:tpl.signs.map(sign=>({...transform(sign),rot:sign.rot+ry}))};
  });
}
export function createScene(host,onSelect,onRoom,onModeChange){
  const teamTemplate=architecture({solo:false}),soloTemplate=architecture({solo:true});
  const rooms=officeRooms(teamTemplate,soloTemplate);
  const hallway=[],hallwayGlass=[],entranceParts=[],entranceGlass=[];
  const extZones=campusExteriorZones(makePart);
  const outdoors=[...extZones.basketball,...extZones.football,...extZones.parking];
  let outside=true,weather='clear',carParts=[],carObstacles=[],cars,parkingKey;
  const box=(...args)=>hallway.push(makePart(...args));
  const hGlass=(...args)=>hallwayGlass.push(makePart(...args));
  const eBox=(...args)=>entranceParts.push(makePart(...args));
  const eGlass=(...args)=>entranceGlass.push(makePart(...args));
  box(0,-.81,0,58,.35,22,'#48554c');
  for(let i=0;i<20;i++)for(let j=0;j<8;j++){
    box(-27.55+i*2.9,-.535,-9.6+j*2.74,2.87,.19,2.70,choice(['#bcb3a0','#c5bba7','#c1b7a3'],i*3+j*2));
  }
  box(0,-.425,0,57,.045,4.25,'#d1c2a6');
  for(const z of [-2.2,2.2])box(0,-.395,z,57,.025,.09,'#8c7861');
  for(const x of [-15.3,15.3]){
    box(x,-.45,0,5.45,.11,23.5,'#cfbda4');
    for(const z of [-10.75,10.75]){
      const dir=Math.sign(z);
      for(const side of [-1,1]){
        box(x+side*2.45,.54,z,.22,2.0,.30,'#795941');
        box(x+side*2.45,1.47,z,.36,.19,.52,'#be8a5f');
      }
      box(x,1.6,z,5.37,.20,.48,'#be8a5f');
      box(x,-.39,z+dir*.76,5.20,.12,1.30,'#c7a47c');
    }
  }
  // Keep the circulation paths clear around the two waiting bays.
  for(const side of [-1,1]){
    const z=side*7.2;
    box(0,-.40,z,8.4,.07,3.4,'#839484');
    box(0,-.032,z,4.1,.18,.97,'#ad835e');
    box(0,.24,z+side*.42,4.13,.42,.13,'#88715a');
    for(const x of [-1.5,1.5])box(x,-.22,z,.22,.34,.68,'#526359');
    for(const x of [-7.2,7.2]){
      box(x,-.19,z,1.95,.43,.94,'#687a6b');
      for(const p of teamTemplate.garden.filter(p=>p.x>16&&p.z>12&&p.y>.17))hallway.push({...p,x:x+p.x-17.42,y:p.y-.42,z:z+p.z-13.37});
    }
    for(const x of [-25,25]){
      box(x,.56,z,.13,2.0,.13,'#647369');
      box(x,1.6,z,.56,.23,.56,'#e7cfa0');
      box(x,-.35,z,.48,.16,.48,'#687467');
    }
  }
  // Printer, supply shelves and water station sit off the walking lanes.
  box(-22,-.025,6.65,4.0,.75,1.4,'#8c7760');
  box(-22,.39,6.65,4.12,.13,1.48,'#d5be9c');
  box(-22.6,.66,6.55,1.52,.47,.97,'#d3d6c7');box(-22.6,.89,6.56,1.39,.08,.82,'#7e9287');
  box(-22.6,.62,6.04,.81,.055,.16,'#51645b');box(-22.6,.56,5.94,.62,.036,.29,'#f7eccf');
  for(let i=0;i<4;i++)box(-20.85,.50+i*.038,6.52,.71,.032,.51,'#f1e7cf');
  for(const x of [20.4,23.4]){
    box(x,.41,-7.1,.16,1.57,.76,'#65776b');
    for(const y of [.04,.51,1.13])box(x,.0+y,-7.1,1.85,.10,.83,'#ae8c69');
    for(let i=0;i<3;i++)box(x-.55+i*.5,.73,-7.05,.33,.33,.54,i===1?'#a16c57':'#778c75');
  }
  box(22,.19,6.9,.91,1.14,.92,'#c5cfc0');box(22,.89,6.9,.52,.38,.58,'#79a3aa');
  box(22,.36,6.42,.48,.27,.04,'#4f665d');

  // Koridor açık kenar korkulukları + cam bariyerler (boşluklardan dışarı çıkışı görsel ve fiziksel olarak kapatır)
  // 1) Kuzey orta boşluğu (sol üst ve sağ üst odalar arası)
  box(0,-.20,-10.88,3.8,.48,.22,'#5d7366');
  for(const gx of [-1.75,0,1.75])box(gx,.88,-10.88,.14,2.16,.18,'#4f6559');
  box(0,1.94,-10.88,3.8,.12,.22,'#be8a5f');
  hGlass(0,.98,-10.88,3.5,1.82,.05,'#9dbfaf');
  // 2) Batı (Basketbol tarafı) ve Doğu (Futbol tarafı) boşlukları + saha kenarı izleme korkuluğu
  for(const side of [-1,1]){
    const ex=side*28.88;
    for(const [z0,z1] of [[-10.85,-2.05],[2.05,10.85]]){
      const len=z1-z0,cz=(z0+z1)/2;
      box(ex,-.20,cz,.22,.46,len,'#5d7366');
      box(ex,1.58,cz,.16,.12,len,'#be8a5f');
      for(let k=0;k<=3;k++)box(ex,.72,z0+len*k/3,.13,1.74,.13,'#4f6559');
      hGlass(ex,.78,cz,.05,1.48,len-.18,'#9dbfaf');
    }
    // Saha kenarı izleme güvertesi alçak korkuluğu (sahaya girmeden kenardan maç izleme!)
    const vx=side*30.78;
    box(vx,-.24,0,.18,.34,3.85,'#5d7366');
    box(vx,.66,0,.14,.10,3.85,'#be8a5f');
    for(const vz of [-1.85,-.62,.62,1.85])box(vx,.22,vz,.11,.94,.11,'#4f6559');
    hGlass(vx,.28,0,.04,.64,3.62,'#a4c9b8');
  }

  // Otopark -> Ortak Koridor ana giriş yürüyüş yolu + Otomatik sürgülü cam kapı!
  eBox(0,-.81,22.4,4.2,.34,23.6,'#48554c');
  for(let j=0;j<9;j++)eBox(0,-.535,11.6+j*2.66,3.72,.19,2.60,choice(['#bcb3a0','#c5bba7','#c1b7a3'],j));
  eBox(0,-.42,22.4,2.45,.04,22.2,'#d1c2a6');
  for(const sx of [-1.78,1.78]){
    eBox(sx,-.24,21.2,.20,.42,20.8,'#5d7366');
    eBox(sx,1.62,21.2,.14,.12,20.8,'#be8a5f');
    for(let k=0;k<=6;k++)eBox(sx,.74,11.4+k*3.26,.13,1.82,.13,'#4f6559');
    eGlass(sx,.80,21.2,.05,1.52,20.4,'#9dbfaf');
  }
  // Otomatik kapı kasası & sensör başlığı (z = 31.8, Otopark ile alt iki ofis arasındaki giriş!)
  const DOOR_Z=31.8;
  eBox(0,-.41,DOOR_Z+.95,3.2,.04,1.35,'#52695b'); // hoş geldiniz paspası
  for(const sx of [-1.74,1.74])eBox(sx,1.15,DOOR_Z,.26,3.18,.34,'#384940');
  eBox(0,2.76,DOOR_Z,3.76,.32,.40,'#384940');
  eBox(0,2.56,DOOR_Z+.18,1.25,.12,.14,'#222d27'); // sensör kutusu
  const entranceSign=signMesh({x:0,y:2.77,z:DOOR_Z+.22,w:2.55,h:.26,text:'KATMAN OFİS',bg:'#26382d',fg:'#d7f587',rot:0});
  const entranceSignInner=signMesh({x:0,y:2.77,z:DOOR_Z-.22,w:2.55,h:.26,text:'ÇIKIŞ · OTOPARK',bg:'#26382d',fg:'#e5eccc',rot:Math.PI});

  const navigation=walkingMap(rooms,hallway);
  const layer=document.createElement('div');layer.className='kat-scene';host.append(layer);
  let canvas=document.createElement('canvas');let renderer;
  try{renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:false})}catch{canvas=document.createElement('canvas')}
  canvas.tabIndex=0;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Üç boyutlu ajan ofisi. Ok tuşlarıyla döndür, artı ve eksiyle yakınlaştır. Ajan seçmek için Tab tuşunu kullan.');
  layer.append(canvas);

  const world={parts:[...rooms.flatMap(room=>room.parts),...hallway,...entranceParts],glass:[...rooms.flatMap(room=>room.glass),...hallwayGlass,...entranceGlass],signs:rooms.flatMap(room=>room.signs)};
  const scene=new THREE.Scene();
  const orthoCamera=new THREE.OrthographicCamera(-40,40,35,-35,.1,300);
  const fpsCamera=new THREE.PerspectiveCamera(68,1,.12,165);
  let camera=orthoCamera;
  const mat=new THREE.MeshStandardMaterial({roughness:.93,metalness:.025});
  const glaze=new THREE.MeshStandardMaterial({transparent:true,opacity:.22,depthWrite:false,roughness:.55});
  const doorGlassMat=new THREE.MeshStandardMaterial({color:'#a9d6c6',transparent:true,opacity:.36,depthWrite:false,roughness:.25,metalness:.1});
  const doorFrameMat=new THREE.MeshStandardMaterial({color:'#43574c',roughness:.7,metalness:.25});
  const doorHandleMat=new THREE.MeshStandardMaterial({color:'#d8bc78',roughness:.4,metalness:.65});
  const doorSensorMat=new THREE.MeshBasicMaterial({color:'#f59e0b'});

  // Unity tarzı mekânsal bölümleme (chunks) — FPS modunda kameranın arkasındaki alanlar otomatik gizlenir!
  const chunks=[];
  const addChunk=(name,box3,{exterior=false}={})=>{
    const group=new THREE.Group();
    scene.add(group);
    const chunk={name,group,box:box3,exterior};
    chunks.push(chunk);
    return chunk;
  };
  const hallwayChunk=addChunk('Ortak Koridor',new THREE.Box3(new THREE.Vector3(-31.5,-1.2,-11.5),new THREE.Vector3(31.5,4.6,11.5)));
  const hallwayMesh=instances(hallway,mat);
  const hallwayGlassMesh=instances(hallwayGlass,glaze);
  hallwayChunk.group.add(hallwayMesh,hallwayGlassMesh);

  const entranceChunk=addChunk('Ana Giriş',new THREE.Box3(new THREE.Vector3(-2.6,-1.2,10.5),new THREE.Vector3(2.6,4.6,34.5)));
  const entranceMesh=instances(entranceParts,mat);
  const entranceGlassMesh=instances(entranceGlass,glaze);
  const doorSensorLed=new THREE.Mesh(geo,doorSensorMat);
  doorSensorLed.scale.set(.36,.045,.04);doorSensorLed.position.set(0,2.54,DOOR_Z+.26);
  const makeDoorLeaf=side=>{
    const g=new THREE.Group();
    const glass=new THREE.Mesh(geo,doorGlassMat);glass.scale.set(1.56,2.86,.05);glass.position.set(0,1.05,0);
    const topBar=new THREE.Mesh(geo,doorFrameMat);topBar.scale.set(1.64,.10,.10);topBar.position.set(0,2.50,0);
    const botBar=new THREE.Mesh(geo,doorFrameMat);botBar.scale.set(1.64,.16,.10);botBar.position.set(0,-.34,0);
    const midBar=new THREE.Mesh(geo,doorFrameMat);midBar.scale.set(1.64,.06,.08);midBar.position.set(0,.82,0);
    const edgeA=new THREE.Mesh(geo,doorFrameMat);edgeA.scale.set(.08,2.92,.10);edgeA.position.set(-.78,1.08,0);
    const edgeB=new THREE.Mesh(geo,doorFrameMat);edgeB.scale.set(.08,2.92,.10);edgeB.position.set(.78,1.08,0);
    const handle=new THREE.Mesh(geo,doorHandleMat);handle.scale.set(.05,.52,.14);handle.position.set(side<0?.62:-.62,1.02,0);
    g.add(glass,topBar,botBar,midBar,edgeA,edgeB,handle);
    g.position.set(side*.82,0,DOOR_Z);
    return g;
  };
  const doorLeft=makeDoorLeaf(-1),doorRight=makeDoorLeaf(1);
  entranceChunk.group.add(entranceMesh,entranceGlassMesh,entranceSign,entranceSignInner,doorSensorLed,doorLeft,doorRight);

  const basketChunk=addChunk('Basketbol',new THREE.Box3(new THREE.Vector3(-52,-1.2,-15.5),new THREE.Vector3(-27.5,5.2,15.5)),{exterior:true});
  const footballChunk=addChunk('Futbol',new THREE.Box3(new THREE.Vector3(27.5,-1.2,-15.5),new THREE.Vector3(52,5.2,15.5)),{exterior:true});
  const parkingChunk=addChunk('Otopark',new THREE.Box3(new THREE.Vector3(-31,-1.2,32),new THREE.Vector3(31,4.2,52)),{exterior:true});
  const basketMesh=instances(extZones.basketball,mat);
  const footballMesh=instances(extZones.football,mat);
  const parkingMesh=instances(extZones.parking,mat);
  basketChunk.group.add(basketMesh);
  footballChunk.group.add(footballMesh);
  parkingChunk.group.add(parkingMesh);

  function makeNpc(index,group,parentGroup=scene){
    const parts=npcParts(index,group),mesh=instances(parts,mat);
    mesh.castShadow=false;mesh.frustumCulled=false;parentGroup.add(mesh);
    return {parts,mesh};
  }
  const games=sportSquads().map(squad=>{
    const sportChunk=squad.kind==='basket'?basketChunk:footballChunk;
    const players=squad.formation.map((_,i)=>makeNpc(i,squad.kind,sportChunk.group));
    const ballPart=makePart(0,0,0,.39,.39,.39,squad.ball,Math.PI/6);
    const ball=instances([ballPart],mat);ball.castShadow=false;ball.frustumCulled=false;sportChunk.group.add(ball);
    return {squad,chunk:sportChunk,players,ball,ballPart};
  });
  const hallwayNpcs=[makeNpc(0,'hall',hallwayChunk.group),makeNpc(1,'hall',hallwayChunk.group)];
  const signs=[];
  // Canlı ekran kod çizgileri için küçük ayrı InstancedMesh (10.000 kutuluk fixed tamponunu GPU'ya yeniden yüklemez!)
  const displayRecs=[];
  for(const room of rooms){
    const tpl=room.template;
    for(let dIdx=0;dIdx<tpl.displays.length;dIdx++){
      const lines=tpl.displays[dIdx];
      if(!lines||lines.length<5)continue;
      for(let l=2;l<5;l++){
        const rec=lines[l],part=room.parts[rec.index];
        if(part)displayRecs.push({room,desk:dIdx,line:l,part,lit:rec.lit,unlit:rec.unlit});
      }
    }
  }
  const displayMat=new THREE.MeshBasicMaterial();
  const displayMesh=new THREE.InstancedMesh(geo,displayMat,Math.max(1,displayRecs.length));
  displayMesh.castShadow=false;displayMesh.receiveShadow=false;displayMesh.frustumCulled=false;
  const tmpCol=new THREE.Color();
  displayRecs.forEach((d,i)=>{
    dummy.position.set(d.part.x,d.part.y,d.part.z+(d.room.flip*0.006));
    dummy.scale.set(0.001,0.001,0.001);
    dummy.rotation.set(d.part.rx,d.part.ry,d.part.rz);
    dummy.updateMatrix();
    displayMesh.setMatrixAt(i,dummy.matrix);
    displayMesh.setColorAt(i,tmpCol.set(d.unlit));
  });
  displayMesh.instanceMatrix.needsUpdate=true;
  if(displayMesh.instanceColor)displayMesh.instanceColor.needsUpdate=true;
  scene.add(displayMesh);
  const outdoorLabels=[[-41,0,'Basketbol'],[41,0,'Futbol'],[0,43,'Otopark']].map(([x,z,name])=>{
    const label=document.createElement('span');label.className='scene-park scene-exterior';label.textContent=name;layer.append(label);
    return {x,z,label};
  });
  let partOffset=0;
  for(const room of rooms){
    room.bounds=new THREE.Box3(new THREE.Vector3(room.x-13.7,-.85,room.z-10.7),new THREE.Vector3(room.x+13.7,2.55,room.z+10.7));
    room.chunk=addChunk(`Oda ${room.index+1}`,new THREE.Box3(new THREE.Vector3(room.x-14.3,-1.2,room.z-11.2),new THREE.Vector3(room.x+14.3,4.6,room.z+11.2)));
    room.mesh=instances(room.parts,mat);
    room.glassMesh=room.glass.length?instances(room.glass,glaze):null;
    room.chunk.group.add(room.mesh);
    if(room.glassMesh)room.chunk.group.add(room.glassMesh);
    for(const sg of room.signs){const sm=signMesh(sg);signs.push(sm);room.chunk.group.add(sm)}
    room.root=new THREE.Group();room.root.position.set(room.x,0,room.z);room.root.rotation.y=room.ry;room.chunk.group.add(room.root);
    const label=document.createElement('button');label.type='button';label.className='scene-team';label.dataset.kind=room.kind;
    label.addEventListener('click',()=>onRoom(room.id,room.kind));layer.append(label);room.label=label;
    room.offset=partOffset;partOffset+=room.parts.length;
  }
  const hallLabel=document.createElement('span');hallLabel.className='scene-park';hallLabel.textContent='Ortak koridor';layer.append(hallLabel);

  // FPS HUD (Oyunlaştırılmış Gezinme Arayüzü)
  const fpsHud=document.createElement('div');
  fpsHud.className='fps-hud';
  fpsHud.hidden=true;
  fpsHud.innerHTML=`<div class="fps-hud-top">
    <div class="fps-hud-left">
      <span class="fps-pill" id="fpsZonePill"><i class="fps-dot"></i><span data-fps-zone>Otopark</span></span>
      <span class="fps-pill is-cull" title="Unity tarzı görüş alanı kırpması: arkadaki harita alanları gizlenir"><span data-fps-cull>Optimizasyon · 9/9 alan</span></span>
    </div>
    <div class="fps-hud-right">
      <button type="button" class="fps-btn" data-fps-act="respawn" title="Otopark girişine dön">Başlangıca dön</button>
      <button type="button" class="fps-btn is-primary" data-fps-act="exit" title="3B İzometrik görünüme dön (ESC)">3B Görünüme Çık</button>
    </div>
  </div>
  <div class="fps-crosshair" data-fps-crosshair></div>
  <div class="fps-door-hint" data-fps-door hidden>Otomatik kapı açılıyor…</div>
  <div class="fps-hud-bottom">
    <div class="fps-controls-bar">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / Ok: Yürü</span>
      <span><kbd>Shift</kbd>: Koş</span>
      <span>Fare sürükle / tıkla: Bak</span>
      <span><kbd>E</kbd>: Ajan</span>
      <span><kbd>ESC</kbd>: Çık</span>
    </div>
  </div>`;
  layer.append(fpsHud);
  const fpsZoneEl=fpsHud.querySelector('[data-fps-zone]');
  const fpsCullEl=fpsHud.querySelector('[data-fps-cull]');
  const fpsCrosshairEl=fpsHud.querySelector('[data-fps-crosshair]');
  const fpsDoorHintEl=fpsHud.querySelector('[data-fps-door]');
  const sky=new THREE.HemisphereLight('#ffefdc','#98a98d',2.28);
  const sun=new THREE.DirectionalLight('#fff1d5',2.45);sun.position.set(-38,64,35);sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-59,right:59,top:56,bottom:-56,near:.1,far:154});
  sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0002;sun.shadow.normalBias=.026;sun.shadow.radius=2;
  const rain=document.createElement('div');rain.className='scene-rain';rain.hidden=true;layer.append(rain);
  const fill=new THREE.DirectionalLight('#cadde2',.75);fill.position.set(18,18,-22);scene.add(sky,sun,fill);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(155,150),new THREE.ShadowMaterial({opacity:.21}));
  ground.rotation.x=-Math.PI/2;ground.position.y=-.89;ground.receiveShadow=true;scene.add(ground);
  if(renderer){
    renderer.setClearColor(0x000000,0);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
    renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
  }
  const ctx=renderer?null:canvas.getContext('2d');
  let frame,colors,depth,floorColors,floorDepth,backgroundDirty=true;
  const v=new THREE.Vector3(),rv=new THREE.Vector3(),q=new THREE.Quaternion(),p0=new THREE.Vector3();
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  let width=1,height=1,ratio=1,yaw=.29,elevation=.85,mode='iso',prevOverviewMode='iso',magnification=1,actors=[],hover='',lastFrame=0,handle=0,visible=true,dirty=true,disposed=false,drag;
  const aim=new THREE.Vector3(0,.63,0);
  let focus=null,pan=0;

  // FPS Gezinme Durumu + Unity Tarzı Frustum Culling + Çarpışma Fiziği
  const FPS_SPAWN={x:0,z:41.2,yaw:0,pitch:-.02};
  const FPS_RADIUS=.38;
  const fps={
    x:FPS_SPAWN.x,z:FPS_SPAWN.z,floorY:-.44,eyeY:1.18,
    yaw:FPS_SPAWN.yaw,pitch:FPS_SPAWN.pitch,
    bob:0,doorOpen:0,keys:new Set(),locked:false,
    visibleChunks:chunks.length,totalChunks:chunks.length,zone:'Otopark',aimAgentId:''
  };
  const fpsFrustum=new THREE.Frustum();
  const fpsProjScreen=new THREE.Matrix4();
  const fpsNearVec=new THREE.Vector3();
  const fpsFog=new THREE.FogExp2('#1c2a22',.0085);

  function buildObstacles(partList){
    return partList.filter(p=>{
      const fl=Math.abs(p.z)<11||Math.abs(p.x)<2.2||p.z>33?-.44:0;
      return !p.walkable && p.y+p.h/2>fl+.36 && p.y-p.h/2<fl+1.42;
    }).map(p=>{
      const c=Math.cos(p.ry||0),s=Math.sin(p.ry||0),w=p.w/2+FPS_RADIUS,d=p.d/2+FPS_RADIUS;
      return {x:p.x,z:p.z,w,d,c,s,bx:Math.abs(w*c)+Math.abs(d*s),bz:Math.abs(w*s)+Math.abs(d*c)};
    });
  }
  const staticFpsObstacles=buildObstacles([
    ...rooms.flatMap(r=>[...r.parts,...r.glass]),
    ...hallway,...hallwayGlass,...entranceParts,...entranceGlass
  ]);
  function walkableFloorFps(x,z){
    // 1) Otopark içi (dış sınırlarda görünmez duvarlar)
    if(z>=33.8&&z<=49.6&&Math.abs(x)<=27.8)return true;
    // 2) Otopark -> Ortak Koridor giriş koridoru (otomatik kapıdan geçer)
    if(z>=10.3&&z<=34.2&&Math.abs(x)<=1.36)return true;
    // 3) Ortak Koridor (boşluk kenarlarında korkuluk + görünmez duvarlar)
    if(Math.abs(z)<=10.35&&Math.abs(x)<=28.35)return true;
    // 4) Basketbol & Futbol saha kenarı izleme güvertesi (sahanın içine girmeden kenardan izleme!)
    if(Math.abs(z)<=1.55&&Math.abs(x)>=28.0&&Math.abs(x)<=30.25)return true;
    // 5) Dört ofis odasının tamamı + giriş kapıları
    for(const r of rooms){
      if(Math.abs(x-r.x)<=12.65&&Math.abs(z-r.z)<=9.25)return true;
      if(Math.abs(x-r.x)<=2.05&&(z-r.z)*r.flip>=8.5&&(z-r.z)*r.flip<=12.5)return true;
    }
    return false;
  }
  function floorHeightAt(x,z){
    for(const r of rooms){
      if(Math.abs(x-r.x)<=13.1&&Math.abs(z-r.z)<=9.8)return 0;
      if(Math.abs(x-r.x)<=2.3){
        const rel=(z-r.z)*r.flip;
        if(rel>=9.8&&rel<=11.5)return -.44*((rel-9.8)/1.7);
      }
    }
    return -.44;
  }
  function canStandFps(x,z){
    if(!walkableFloorFps(x,z))return false;
    // Otomatik kapı tamamen kapalıyken içinden geçme, açılınca geç
    if(Math.abs(z-DOOR_Z)<.42&&Math.abs(x)<1.6&&fps.doorOpen<.35)return false;
    for(const o of staticFpsObstacles){
      if(Math.abs(x-o.x)>o.bx||Math.abs(z-o.z)>o.bz)continue;
      const dx=x-o.x,dz=z-o.z;
      if(Math.abs(dx*o.c-dz*o.s)<o.w&&Math.abs(dx*o.s+dz*o.c)<o.d)return false;
    }
    if(z>33){
      for(const o of carObstacles){
        if(Math.abs(x-o.x)>o.bx||Math.abs(z-o.z)>o.bz)continue;
        const dx=x-o.x,dz=z-o.z;
        if(Math.abs(dx*o.c-dz*o.s)<o.w&&Math.abs(dx*o.s+dz*o.c)<o.d)return false;
      }
    }
    return true;
  }
  function zoneNameAt(x,z){
    if(z>33.2)return 'Otopark';
    if(Math.abs(z-DOOR_Z)<=2.4&&Math.abs(x)<=2.2)return 'Ana Giriş Kapısı';
    if(z>10.7&&Math.abs(x)<=2.2)return 'Giriş Koridoru';
    if(x<-28.0&&Math.abs(z)<=2.2)return 'Basketbol Sahası Kenarı';
    if(x>28.0&&Math.abs(z)<=2.2)return 'Futbol Sahası Kenarı';
    for(const r of rooms){
      if(Math.abs(x-r.x)<=13.2&&Math.abs(z-r.z)<=10.2)return r.label.textContent||`Ofis ${r.index+1}`;
    }
    return 'Ortak Koridor';
  }
  function resetFpsSpawn(){
    fps.x=FPS_SPAWN.x;fps.z=FPS_SPAWN.z;fps.floorY=-.44;fps.eyeY=1.18;
    fps.yaw=FPS_SPAWN.yaw;fps.pitch=FPS_SPAWN.pitch;fps.bob=0;
  }
  function updateDoor(dt){
    const distToDoor=mode==='fps'?Math.hypot(fps.x,fps.z-DOOR_Z):99;
    const wantOpen=distToDoor<5.6?1:0;
    const step=Math.min(1,dt*4.5);
    fps.doorOpen+=(wantOpen-fps.doorOpen)*step;
    if(Math.abs(wantOpen-fps.doorOpen)<.004)fps.doorOpen=wantOpen;
    doorLeft.position.x=-.82-fps.doorOpen*1.26;
    doorRight.position.x=.82+fps.doorOpen*1.26;
    doorSensorMat.color.set(fps.doorOpen>.2?'#4ade80':'#f59e0b');
    if(mode==='fps'){
      const near=distToDoor<5.6;
      fpsDoorHintEl.hidden=!near;
      if(near)fpsDoorHintEl.textContent=fps.doorOpen>.75?'Otomatik kapı açık · İçeri girebilirsin':'Otomatik kapı açılıyor…';
    }else{
      fpsDoorHintEl.hidden=true;
    }
  }
  function applyFrustumCulling(){
    if(mode!=='fps'){
      let vis=0;
      for(const ch of chunks){
        ch.group.visible=ch.exterior?outside:true;
        if(ch.group.visible)vis++;
      }
      fps.visibleChunks=vis;
      return;
    }
    fpsProjScreen.multiplyMatrices(fpsCamera.projectionMatrix,fpsCamera.matrixWorldInverse);
    fpsFrustum.setFromProjectionMatrix(fpsProjScreen);
    fpsNearVec.set(fps.x,fps.eyeY,fps.z);
    let vis=0;
    for(const ch of chunks){
      if(ch.exterior&&!outside){ch.group.visible=false;continue}
      const inView=fpsFrustum.intersectsBox(ch.box)||ch.box.distanceToPoint(fpsNearVec)<4.2;
      ch.group.visible=inView;
      if(inView)vis++;
    }
    fps.visibleChunks=vis;
    const cullTxt=`Optimizasyon · ${vis}/${chunks.length} alan`;
    if(fpsCullEl.textContent!==cullTxt)fpsCullEl.textContent=cullTxt;
  }
  function stepFps(dt){
    const turnSpeed=2.05;
    if(fps.keys.has('KeyQ'))fps.yaw+=turnSpeed*dt;
    if(fps.keys.has('KeyE')&&!fps.aimAgentId)fps.yaw-=turnSpeed*dt;
    let fwd=0,strafe=0;
    if(fps.keys.has('KeyW')||fps.keys.has('ArrowUp'))fwd+=1;
    if(fps.keys.has('KeyS')||fps.keys.has('ArrowDown'))fwd-=1;
    if(fps.keys.has('KeyD')||fps.keys.has('ArrowRight'))strafe+=1;
    if(fps.keys.has('KeyA')||fps.keys.has('ArrowLeft'))strafe-=1;
    const moving=fwd!==0||strafe!==0;
    if(moving){
      const mag=Math.hypot(fwd,strafe)||1;
      fwd/=mag;strafe/=mag;
      const speed=(fps.keys.has('ShiftLeft')||fps.keys.has('ShiftRight'))?8.8:5.2;
      const sin=Math.sin(fps.yaw),cos=Math.cos(fps.yaw);
      const vx=(-sin*fwd+cos*strafe)*speed*dt;
      const vz=(-cos*fwd-sin*strafe)*speed*dt;
      const nx=fps.x+vx,nz=fps.z+vz;
      if(canStandFps(nx,nz)){fps.x=nx;fps.z=nz}
      else{
        if(canStandFps(nx,fps.z))fps.x=nx;
        if(canStandFps(fps.x,nz))fps.z=nz;
      }
      fps.bob+=dt*(speed>6?11.5:8.2);
    }
    const targetFloor=floorHeightAt(fps.x,fps.z);
    fps.floorY+=(targetFloor-fps.floorY)*Math.min(1,dt*10);
    const bobOffset=moving?Math.sin(fps.bob)*.042:0;
    fps.eyeY=fps.floorY+1.62+bobOffset;
    fpsCamera.position.set(fps.x,fps.eyeY,fps.z);
    fpsCamera.rotation.set(fps.pitch,fps.yaw,0,'YXZ');
    fpsCamera.updateMatrixWorld(true);
    const nextZone=zoneNameAt(fps.x,fps.z);
    if(nextZone!==fps.zone){fps.zone=nextZone;fpsZoneEl.textContent=nextZone}
    // Crosshair ile bakılan ajanı algıla
    const aimHit=hit(width*.5,height*.5);
    const aimedId=aimHit?.id||'';
    if(aimedId!==fps.aimAgentId){
      fps.aimAgentId=aimedId;
      fpsCrosshairEl.classList.toggle('is-target',Boolean(aimedId));
    }
  }
  fpsHud.addEventListener('click',e=>{
    const b=e.target.closest('[data-fps-act]');
    if(!b)return;
    e.stopPropagation();
    const act=b.dataset.fpsAct;
    if(act==='respawn'){resetFpsSpawn();wake()}
    if(act==='exit'){view(prevOverviewMode||'iso');onModeChange?.(mode)}
  });
  function screen(x,y,z){
    v.set(x,y,z).project(camera);return {x:(v.x+1)*width*.5,y:(1-v.y)*height*.5,depth:v.z};
  }
  function cameraFit(){
    fpsCamera.aspect=width/height;fpsCamera.updateProjectionMatrix();
    if(mode==='fps'){
      camera=fpsCamera;
      scene.fog=fpsFog;
      dirty=true;backgroundDirty=true;wake();
      return;
    }
    camera=orthoCamera;
    scene.fog=null;
    const el=focus?.agent? .42:mode==='top'?Math.PI/2-.00001:elevation;
    aim.set(focus?.x||0,focus?.y??.63,focus?.z||0);
    const distance=focus?.agent?9:100;orthoCamera.near=focus?.agent?6.9:.1;
    orthoCamera.up.set(0,1,0);orthoCamera.position.set(aim.x+Math.sin(yaw)*Math.cos(el)*distance,aim.y+Math.sin(el)*distance,aim.z+Math.cos(yaw)*Math.cos(el)*distance);
    orthoCamera.lookAt(aim);orthoCamera.updateMatrixWorld(true);
    let loX=Infinity,hiX=-Infinity,loY=Infinity,hiY=-Infinity;
    for(const [x,y,z] of (outside?[-52,52]:[-30,30]).flatMap(x=>[-.9,3.9].flatMap(y=>(outside?[-33,51]:[-32.5,32.5]).map(z=>[x,y,z])))){
      rv.set(x,y,z).applyMatrix4(orthoCamera.matrixWorldInverse);loX=Math.min(loX,rv.x);hiX=Math.max(hiX,rv.x);loY=Math.min(loY,rv.y);hiY=Math.max(hiY,rv.y);
    }
    const aspect=width/height;
    const base=focus?.agent?Math.max(2.35,3.1/aspect):focus?Math.max(12.4,17.5/aspect):Math.max((hiY-loY)/2,(hiX-loX)/2/aspect)*1.075;
    const half=base/magnification,cx=focus?0:(loX+hiX)/2,cy=(focus?0:(loY+hiY)/2)+pan;
    orthoCamera.left=cx-half*aspect;orthoCamera.right=cx+half*aspect;orthoCamera.top=cy+half;orthoCamera.bottom=cy-half;orthoCamera.updateProjectionMatrix();
    dirty=true;backgroundDirty=true;wake();
  }
  function resize(){
    width=Math.max(1,layer.clientWidth);height=Math.max(1,layer.clientHeight);ratio=renderer?Math.min(devicePixelRatio||1,1.6):1;
    if(renderer){renderer.setPixelRatio(ratio);renderer.setSize(width,height,false)}
    else{
      canvas.width=width;canvas.height=height;frame=ctx.createImageData(width,height);colors=new Uint32Array(frame.data.buffer);
      depth=new Float32Array(colors.length);floorDepth=new Float32Array(colors.length);floorColors=new Uint32Array(colors.length);
    }
    cameraFit();
  }
  function triangle(a,b,c,value){
    const abx=b.x-a.x,aby=b.y-a.y,acx=c.x-a.x,acy=c.y-a.y,area=abx*acy-aby*acx;
    if(area>-.001)return;
    const minX=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))),maxX=Math.min(width-1,Math.ceil(Math.max(a.x,b.x,c.x)));
    const minY=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y))),maxY=Math.min(height-1,Math.ceil(Math.max(a.y,b.y,c.y)));
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
      const px=x+.5-a.x,py=y+.5-a.y,u=(px*acy-py*acx)/area,v=(abx*py-aby*px)/area;
      if(u<0||v<0||u+v>1)continue;
      const z=a.depth+u*(b.depth-a.depth)+v*(c.depth-a.depth),i=y*width+x;
      if(z<depth[i]){colors[i]=value;depth[i]=z}
    }
  }
  function drawBoxes(parts,pose){
    // A depth buffer keeps walls, parquet and moving characters correctly occluded without WebGL.
    for(const b of parts){
      q.setFromEuler(new THREE.Euler(b.rx,b.ry,b.rz));
      const verts=corners.map(([dx,dy,dz])=>{
        p0.set(dx*b.w/2,dy*b.h/2,dz*b.d/2).applyQuaternion(q);p0.x+=b.x;p0.y+=b.y;p0.z+=b.z;
        if(pose){const xx=p0.x,zz=p0.z;p0.x=pose.x+xx*Math.cos(pose.ry)+zz*Math.sin(pose.ry);p0.z=pose.z+zz*Math.cos(pose.ry)-xx*Math.sin(pose.ry);p0.y+=pose.y||0}
        return screen(p0.x,p0.y,p0.z);
      });
      const partsColor=b.color;
      faces.forEach((face,i)=>{
        const [a,b,c,d]=face.map(k=>verts[k]),color=tint(partsColor,faceLight[i]);
        triangle(a,b,c,color);triangle(a,c,d,color);
      });
    }
  }
  function labelPosition(a){
    const wx=a.room.x+a.room.flip*a.group.position.x,wy=2.48+a.group.position.y,wz=a.room.z+a.room.flip*a.group.position.z;
    const button=a.label;
    if(mode==='fps'){
      if(!a.room.chunk?.group.visible||a.private){
        if(button.dataset.show!=='no')button.dataset.show='no';
        return;
      }
      const dx=wx-fps.x,dz=wz-fps.z,dist=Math.hypot(dx,dz);
      const fwdX=-Math.sin(fps.yaw),fwdZ=-Math.cos(fps.yaw);
      const inFront=(dx*fwdX+dz*fwdZ)>0.35;
      const pt=screen(wx,wy,wz);
      const show=inFront&&pt.depth>=-1&&pt.depth<=1&&dist<18&&(dist<11||fps.aimAgentId===a.id||!!a.state);
      const tx=Math.round(pt.x),ty=Math.round(pt.y);
      if(show&&(a._lx!==tx||a._ly!==ty)){a._lx=tx;a._ly=ty;button.style.transform='translate('+tx+'px,'+ty+'px) translate(-50%,-100%)'}
      const status=agentStatus(a);
      if(a.status.textContent!==status){a.status.textContent=status;button.title=a.name+' · '+status}
      const showStr=show?'yes':'no',busyStr=a.state?'yes':'no';
      if(button.dataset.show!==showStr)button.dataset.show=showStr;
      if(button.dataset.busy!==busyStr)button.dataset.busy=busyStr;
      return;
    }
    const pt=screen(wx,wy,wz);
    const tx=Math.round(pt.x),ty=Math.round(pt.y);
    if(a._lx!==tx||a._ly!==ty){a._lx=tx;a._ly=ty;button.style.transform='translate('+tx+'px,'+ty+'px) translate(-50%,-100%)'}
    const nearby=focus?.agent===a||focus&&!focus.agent||magnification>=1.35;
    const show=hover===a.id||button.matches(':focus-visible')||(!focus?.agent&&(!!a.state||a.isTerminalAgent))||nearby&&!a.private;
    const status=agentStatus(a);
    const actKind=a.path[0]?.activity?.kind||'';
    if(button.dataset.activity!==actKind)button.dataset.activity=actKind;
    if(a.status.textContent!==status){a.status.textContent=status;button.title=a.name+' · '+status}
    const showStr=show?'yes':'no',busyStr=a.state?'yes':'no';
    if(button.dataset.show!==showStr)button.dataset.show=showStr;
    if(button.dataset.busy!==busyStr)button.dataset.busy=busyStr;
  }
  function removeActor(a){
    a.room.root.remove(a.group);a.prop.material.dispose();a.group.traverse(o=>{if(o.isInstancedMesh)o.dispose()});a.label.remove();
  }
  function makeActor(agent,index,room){
    const [x,z]=(room.desks||DESKS)[index];
    const rig=buildCharacterRig(agent,mat);
    const {group,pieces,parts,props}=rig;
    group.position.set(x,0,z+1.18);group.rotation.y=Math.PI;room.root.add(group);
    const label=document.createElement('button');label.type='button';label.className='scene-name';label.style.setProperty('--agent-color',agent.color||CLAY);
    if(agent.isTerminalAgent){label.dataset.terminal='yes';label.dataset.engine=agent.engine||'';}
    const status=document.createElement('small');status.className='scene-agent-status';status.textContent=agent.isTerminalAgent?'Hazır':'Boşta';
    const name=document.createElement('span');name.textContent=agent.name;
    if(agent.isTerminalAgent){
      const tag=document.createElement('em');tag.className='scene-term-tag';tag.textContent=agent.roleTag||'Terminal Bireysel Ajanı';
      label.append(document.createElement('i'),tag,name,status);
    }else{
      label.append(document.createElement('i'),name,status);
    }
    label.setAttribute('aria-label',agent.name+' · ajana odaklan');
    const prop=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:'#e39852'}));group.add(prop);prop.visible=false;

    label.addEventListener('click',()=>onSelect(agent.id));label.addEventListener('mouseenter',()=>{hover=agent.id;wake()});label.addEventListener('mouseleave',()=>{hover='';wake()});layer.append(label);
    const now=performance.now();
    const startRoutine=(index*3+room.index*5)%DESK_ROUTINES.length;
    return {
      id:agent.id,isTerminalAgent:Boolean(agent.isTerminalAgent),index,room,group,rig,pieces,parts,props,label,status,prop,
      nextIdle:now+4500+(index*2100+room.offset)%8500,idleRound:0,
      coffeeSips:2+(index%2),routineIdx:startRoutine,deskAction:DESK_ROUTINES[startRoutine],
      nextRoutine:now+2600+(index*1300)%3600,wasActive:false,celebrateUntil:0,
      signature:JSON.stringify([agent.name,appearanceOf(agent),agent.enabled,index,Boolean(agent.isTerminalAgent)]),
      enabled:agent.enabled,home:[x,z+1.18],path:[],state:null,key:null
    };
  }
  const DESK_STATUS_LABEL={
    typing:'Klavyede yazıyor',fastCode:'Kod yazıyor',mouse:'Fare kullanıyor',
    drinkCoffee:'Kahve içiyor',drinkWater:'Su içiyor',phone:'Telefona bakıyor',
    hairFix:'Saçını düzeltiyor',stretch:'Esniyor',thinkChin:'Düşünüyor',
    readNotes:'Not inceliyor',lookAround:'Etrafa bakıyor',headNod:'Ritimde',
    leanBack:'Ekranı inceliyor',neckRoll:'Dinleniyor',celebrate:'Tamamladı!'
  };
  function agentStatus(a){
    if(a.state){
      const activity=String(a.state.activity||'');
      if(/read|okuyor|view|glob|grep/i.test(activity))return 'Dosya okuyor';
      if(/edit|patch|replace|düzenli/i.test(activity))return 'Düzenliyor';
      if(/write|writing|yazıyor/i.test(activity))return 'Yazıyor';
      if(/search|web|araştır/i.test(activity))return 'Araştırıyor';
      if(/command|bash|terminal/i.test(activity))return 'Komut çalıştırıyor';
      return a.state.stage||'Çalışıyor';
    }
    if(!a.enabled)return 'Kapalı';
    if(a.activity)return a.path[0]?.activity?a.activity.label:(a.activity.kind==='coffee'?'Kahve almaya gidiyor':'Molada · Yürüyor');
    return DESK_STATUS_LABEL[a.deskAction]||'Boşta';
  }
  const activities=[
    {kind:'hall',label:'Koridorda dolaşıyor'},
    {kind:'coffee',label:'Kahve molası',goal:[-3.1,-4.5],yaw:Math.PI},
    {kind:'rest',label:'Dinleniyor',goal:[-10.6,5.5],yaw:Math.PI/2},
    {kind:'gym',label:'Koşu bandında',goal:[9.02,-1.56],yaw:Math.PI},
    {kind:'wc',label:'Özel alan',goal:[9.15,-6.85],yaw:Math.PI},
    {kind:'basket',label:'Basketbol izliyor',court:-1,yaw:-Math.PI/2},
    {kind:'football',label:'Futbol izliyor',court:1,yaw:Math.PI/2}
  ];
  function walkingRoute(a,target,radius){
    const {room}=a,world=([x,z])=>[room.x+room.flip*x,room.z+room.flip*z];
    return navigation.route(world(a.home),target,room.index*10+a.index+1,radius)
      .map(([x,z])=>[(x-room.x)*room.flip,(z-room.z)*room.flip]);
  }
  function startBreak(a,preferredKind=''){
    const options=outside?activities:activities.slice(0,5),room=a.room;
    const picked=preferredKind?options.find(o=>o.kind===preferredKind):null;
    const activity={...(picked||options[(a.index+a.idleRound++)%options.length])};
    const goal=activity.kind==='rest'&&room.kind==='solo'?[-9.7,-5.6]:activity.goal;
    const target=activity.court?[activity.court*27,1.6+(a.index%4)*.65]:activity.kind==='hall'?[room.x/3,0]:
      [room.x+room.flip*goal[0],room.z+room.flip*goal[1]];
    if(activity.court)activity.yaw+=room.ry;
    const points=walkingRoute(a,target,activity.kind==='gym'?.62:1.55);
    if(!points.length){a.nextIdle=performance.now()+1500;return}
    a.activity=activity;a.visited=[a.home];a.wait=0;
    a.path=[...points,{wait:activity.kind==='hall'?2200:4600,activity},...points.slice(0,-1).reverse(),a.home];
  }
  function returnToDesk(a){
    if(!a.activity)return false;
    if(a.path.some(point=>point.wait))a.path=[...a.visited].reverse();
    a.wait=0;a.activity=null;a.private=false;a.nextIdle=performance.now()+23000;
    return true;
  }
  function route(a){
    if(a.room.kind==='solo'||a.index===0||!a.room.lead)return [];
    const room=a.room,points=walkingRoute(a,[room.x+room.flip*-8.0,room.z+room.flip*-4.6]);
    return points.length?[...points,{wait:800},...points.slice(0,-1).reverse(),a.home]:[];
  }
  function update(slots,busy,selected){
    const next=rooms.flatMap((room,index)=>{
      const slot=slots[index];
      const isSolo=room.kind==='solo';
      const occupied=isSolo?Boolean(slot?.agents?.length):Boolean(slot);
      room.id=occupied?slot.id:'';
      room.lead=isSolo?null:slot?.lead;
      room.label.textContent=occupied?slot.name:(slot?.vacantLabel||(isSolo?'Bireysel ajan oluştur':'Takım ekle'));
      room.label.dataset.vacant=String(!occupied);
      room.label.dataset.kind=room.kind;
      room.label.setAttribute('aria-pressed',String(occupied&&room.id===selected));
      const ordered=(slot?.agents||[]).slice(0,10);
      const leader=!isSolo?ordered.findIndex(a=>a.id===room.lead):-1;
      if(leader>0)ordered.unshift(...ordered.splice(leader,1));
      const roster=ordered.map((data,i)=>{
        const deskIdx=!isSolo&&leader<0&&ordered.length<10?i+1:i;
        const sig=JSON.stringify([data.name,appearanceOf(data),data.enabled,deskIdx,Boolean(data.isTerminalAgent)]);
        return actors.find(a=>a.room===room&&a.id===data.id&&a.signature===sig)||makeActor(data,deskIdx,room);
      });
      const displayKey=JSON.stringify([occupied,roster.map(a=>[a.index,a.enabled])]);
      if(room.displayKey!==displayKey){
        room.displayKey=displayKey;
        const tpl=room.template;
        const pixels=new Map();
        for(const [i,screenPixels] of tpl.displays.entries())for(const px of screenPixels)pixels.set(px.index,roster.some(a=>a.index===i&&a.enabled)?px.lit:px.unlit);
        for(const [i,part] of room.parts.entries()){
          const base=pixels.get(i)||tpl.parts[i].color;
          const color=occupied?base:'#'+(tint(base,.46)&0xffffff).toString(16).padStart(6,'0').match(/../g).reverse().join('');
          room.mesh.setColorAt(i,new THREE.Color(color));part.color=color;
        }
        if(room.mesh.instanceColor)room.mesh.instanceColor.needsUpdate=true;backgroundDirty=true;
      }
      return roster;
    });
    for(const a of actors)if(!next.includes(a))removeActor(a);
    actors=next;
    const ids=actors.map(a=>a.id),key=JSON.stringify(ids);
    if(parkingKey!==key){
      parkingKey=key;
      if(cars){parkingChunk.group.remove(cars);cars.dispose()}
      carParts=parkingVehicles(makePart,ids);
      carObstacles=carParts.filter(p=>p.h>=.38&&p.w>=1.2).map(p=>({x:p.x,z:p.z,w:p.w/2+FPS_RADIUS,d:p.d/2+FPS_RADIUS,c:1,s:0,bx:p.w/2+FPS_RADIUS,bz:p.d/2+FPS_RADIUS}));
      cars=instances(carParts,mat);
      parkingChunk.group.add(cars);
      backgroundDirty=true;
      if(renderer)renderer.shadowMap.needsUpdate=true;
    }
    for(const a of actors){
      const state=busy[a.id],key=state?state.task+'|'+state.stage+'|'+state.since:null;
      if(key!==a.key){
        const returning=state&&returnToDesk(a);
        if(state && !returning && state.team!==false && !a.path.length){
          a.path=route(a);a.visited=[a.home];a.wait=0;
        }else if(!state && a.path.some(point=>point.wait)){
          a.path=[...a.visited].reverse();a.wait=0;
        }
        a.key=key;
      }
      a.state=state;a.label.title=state?String(state.stage):a.enabled?'Hazır':'Devre dışı';
      labelPosition(a);
    }
    dirty=true;wake();
  }
  function animate(a,t,dt){
    const group=a.group,[hx,hz]=a.home;
    if(!a.path.length&&a.activity){
      if(a.activity.kind==='coffee'){a.coffeeSips=3;a.deskAction='drinkCoffee';a.nextRoutine=t+4200}
      a.activity=null;a.nextIdle=t+8500+a.index*1200;
    }
    if(!a.path.length&&!a.activity&&!a.state&&a.enabled&&focus?.agent!==a&&t>a.nextIdle){
      const outings=actors.filter(b=>b.activity);
      if(outings.length<5&&outings.filter(b=>b.room===a.room).length<3)startBreak(a);
      else a.nextIdle=t+950;
    }
    let walking=false;
    const doing=a.path[0]?.activity;
    if(a.path.length){
      const point=a.path[0];
      if(point.wait){
        if(!a.wait)a.wait=t+point.wait;
        if(t>=a.wait){a.path.shift();a.wait=0}else if(doing?.yaw!==undefined)group.rotation.y=doing.yaw;
      }else{
        const dx=point[0]-group.position.x,dz=point[1]-group.position.z,dist=Math.hypot(dx,dz);
        const step=dt*6.2;if(dist<=step+.015){group.position.x=point[0];group.position.z=point[1];a.path.shift();if(a.path.some(p=>p.wait))a.visited.push(point)}
        else{group.position.x+=dx/dist*step;group.position.z+=dz/dist*step}walking=dist>.08;group.rotation.y=walking?Math.atan2(dx,dz):group.rotation.y;
      }
    }
    const atDesk=!a.path.length&&Math.hypot(group.position.x-hx,group.position.z-hz)<.16;
    const seated=atDesk;
    if(atDesk)group.rotation.y=Math.PI+Math.sin(a.index*.8)*.09;
    const active=!!a.state,motion=a.enabled;
    const kind=doing?.kind,running=kind==='gym';
    const outsideRoom=group.position.z>10.7;
    const [tx,tz]=[group.position.x,group.position.z];
    const aboveBelt=tz>=-3.4&&tz<=-.76&&[9.02,11.41].some(x=>Math.abs(x-tx)<.72);

    // Görev bitişinde kısa neşeli kutlama + masa başı zengin yaşam döngüsü (kahve bitince kahve barına yürür!)
    if(active)a.wasActive=true;
    else if(a.wasActive){a.wasActive=false;a.celebrateUntil=t+2800}

    if(seated&&motion){
      if(t<a.celebrateUntil){
        a.deskAction='celebrate';
      }else if(t>=a.nextRoutine){
        if(a.deskAction==='drinkCoffee'&&!active){
          a.coffeeSips=Math.max(0,(a.coffeeSips??2)-1);
          if(a.coffeeSips===0&&focus?.agent!==a&&actors.filter(b=>b.activity).length<5){
            startBreak(a,'coffee');
          }
        }
        a.routineIdx=(a.routineIdx+1)%DESK_ROUTINES.length;
        a.deskAction=active
          ?(['fastCode','fastCode','mouse','thinkChin','readNotes','drinkCoffee'][a.routineIdx%6])
          :DESK_ROUTINES[a.routineIdx];
        a.nextRoutine=t+(active?2800:3600)+((a.index*977+a.routineIdx*613)%2600);
      }
    }

    const poseMode=running?'running':walking?'walking':kind==='coffee'?'coffee':seated?(active?'working':'seated'):'idle';
    const pose=motion
      ?characterPose(t/1000,{seed:a.index*1.9+a.room.index*5.3,mode:poseMode,deskAction:seated?a.deskAction:''})
      :characterPose(0,{seed:a.index,mode:seated?'seated':'idle'});
    // Kahve barından masasına taze fincanla dönerken elinde kahve kupası taşır
    if(walking&&a.activity?.kind==='coffee'&&!a.path.some(p=>p.wait)){
      pose.activeProp='coffee';
      pose.armRRx=-0.95;pose.armRRz=0.10;
    }

    group.position.y=(seated?.15:outsideRoom?-.42:aboveBelt?.53:0)+(walking||running?pose.rootY:0);
    a.private=kind==='wc';group.visible=!a.private;
    a.prop.visible=false;
    applyRigPose(a.rig,pose,seated,dt);
    a.lastPose=pose;
    const walkStr=String(walking);
    if(a.label.dataset.walking!==walkStr)a.label.dataset.walking=walkStr;
    labelPosition(a);
  }
  let lastDisplayTick=0;
  const screenPalette=['#bef264','#e6c47d','#86efac','#7dd3fc','#c5dbcb','#f9a8d4'];
  function animateDisplays(t){
    if(t-lastDisplayTick<160)return;
    lastDisplayTick=t;
    const step=Math.floor(t/160);
    const byRoomDesk=new Map();
    for(const a of actors)if(a.enabled)byRoomDesk.set(a.room.index+':'+a.index,a);
    let touched=false;
    for(let i=0;i<displayRecs.length;i++){
      const d=displayRecs[i];
      const a=byRoomDesk.get(d.room.index+':'+d.desk);
      if(!a){
        if(d._lit){
          d._lit=false;
          dummy.position.set(d.part.x,d.part.y,d.part.z);dummy.scale.set(0.001,0.001,0.001);dummy.rotation.set(0,0,0);dummy.updateMatrix();
          displayMesh.setMatrixAt(i,dummy.matrix);
          touched=true;
        }
        continue;
      }
      d._lit=true;
      const atDesk=!a.path.length&&Math.hypot(a.group.position.x-a.home[0],a.group.position.z-a.home[1])<.16;
      const speed=a.state?1:2;
      const phase=(step/speed)+a.index*3+d.line*2;
      const wScale=atDesk?(0.48+0.52*Math.abs(Math.sin(phase*0.72+d.line))):0.22;
      dummy.position.set(d.part.x,d.part.y,d.part.z+(d.room.flip*0.012));
      dummy.scale.set(d.part.w*wScale,d.part.h,d.part.d);
      dummy.rotation.set(d.part.rx,d.part.ry,d.part.rz);
      dummy.updateMatrix();
      displayMesh.setMatrixAt(i,dummy.matrix);
      const col=atDesk?(a.state?screenPalette[(Math.floor(phase)+d.line)%screenPalette.length]:d.lit):d.unlit;
      displayMesh.setColorAt(i,tmpCol.set(col));
      touched=true;
    }
    if(touched){
      displayMesh.instanceMatrix.needsUpdate=true;
      if(displayMesh.instanceColor)displayMesh.instanceColor.needsUpdate=true;
    }
  }
  function poseNpc(npc,pose){
    npc.pose=pose;
    const stride=pose.stride*.13;
    npc.posed=npc.parts.map(p=>{
      const direction=p.limb==='right'||p.limb==='footL'?1:p.limb==='left'||p.limb==='footR'?-1:0;
      const arm=p.limb==='left'||p.limb==='right';
      return {...p,y:p.y+(arm?pose.reach:0),z:p.z+direction*stride};
    });
    if(!renderer)return;
    npc.mesh.position.set(pose.x,pose.y,pose.z);npc.mesh.rotation.y=pose.ry;
    for(const [index,p] of npc.posed.entries()){
      dummy.position.set(p.x,p.y,p.z);dummy.scale.set(p.w,p.h,p.d);dummy.rotation.set(p.rx,p.ry,p.rz);
      dummy.updateMatrix();npc.mesh.setMatrixAt(index,dummy.matrix);
    }
    npc.mesh.instanceMatrix.needsUpdate=true;
  }
  function draw(t){
    handle=0;if(disposed||!visible)return;
    const dt=lastFrame?Math.min(.06,Math.max(0,(t-lastFrame)/1000)):.016;lastFrame=t;
    if(mode==='fps')stepFps(dt);
    updateDoor(dt);
    applyFrustumCulling();
    for(const a of actors)animate(a,t,dt);
    animateDisplays(t);
    if(mode==='fps'){
      for(const room of rooms)room.label.hidden=true;
      for(const {label} of outdoorLabels)label.hidden=true;
      hallLabel.hidden=true;
    }else if(dirty){
      for(const room of rooms){
        room.label.hidden=!!focus;
        const pt=screen(room.x,4.4,room.z);room.label.style.transform='translate('+Math.round(pt.x)+'px,'+Math.round(pt.y)+'px) translate(-50%,-100%)';
      }
      for(const {x,z,label} of outdoorLabels){const p=screen(x,.65,z);label.hidden=!outside||!!focus;label.style.transform='translate('+Math.round(p.x)+'px,'+Math.round(p.y)+'px) translate(-50%,-100%)'}
      hallLabel.hidden=!!focus;
      const center=screen(0,.55,0);hallLabel.style.transform='translate('+Math.round(center.x)+'px,'+Math.round(center.y)+'px) translate(-50%,0)';
    }
    const seconds=t/1000;
    for(const game of games){
      const showGame=outside&&game.chunk.group.visible;
      game.ball.visible=showGame;
      for(const player of game.players)player.mesh.visible=showGame;
      if(!showGame)continue;
      const frame=playFrame(game.squad,seconds);
      game.ball.position.set(frame.ball.x,frame.ball.y,frame.ball.z);
      game.players.forEach((npc,i)=>poseNpc(npc,frame.players[i]));
    }
    if(hallwayChunk.group.visible){
      for(const [i,npc] of hallwayNpcs.entries()){
        const phase=seconds*.21+i*Math.PI;
        poseNpc(npc,{x:Math.sin(phase)*8,z:i?-3.4:3.4,y:-.39,ry:Math.cos(phase)>0?Math.PI/2:-Math.PI/2,stride:Math.sin(seconds*6+i),reach:0});
      }
    }
    if(renderer)renderer.render(scene,camera);
    else{
      if(backgroundDirty){
        colors.fill(0);depth.fill(Infinity);drawBoxes(world.parts);if(outside){drawBoxes(outdoors);drawBoxes(carParts)}floorColors.set(colors);floorDepth.set(depth);backgroundDirty=false;
      }
      colors.set(floorColors);depth.set(floorDepth);
      for(const npc of hallwayNpcs)drawBoxes(npc.posed,npc.pose);
      if(outside)for(const game of games){
        for(const npc of game.players)drawBoxes(npc.posed,npc.pose);
        drawBoxes([game.ballPart],{...game.ball.position,ry:0});
      }
      for(const a of actors){
        if(a.private)continue;
        drawBoxes(Object.entries(a.parts).filter(([key])=>a.pieces[key].visible).flatMap(([,parts])=>parts),{x:a.room.x+a.room.flip*a.group.position.x,z:a.room.z+a.room.flip*a.group.position.z,y:a.group.position.y,ry:a.group.rotation.y+a.room.ry});
      }
      ctx.putImageData(frame,0,0);
    }
    dirty=false;wake();
  }
  function wake(){if(!disposed&&visible&&!handle)handle=requestAnimationFrame(draw)}
  function hit(x,y){
    const p=new THREE.Vector2((x/width)*2-1,-(y/height)*2+1);
    const ray=new THREE.Raycaster();ray.setFromCamera(p,camera);
    let hit='',nearest=Infinity;
    for(const a of actors){
      if(a.private)continue;
      if(mode==='fps'&&!a.room.chunk?.group.visible)continue;
      const [dx,dz]=(a.room.desks||DESKS)[a.index],pos=a.group.position,{x,z,flip}=a.room;
      for(const [cx,cy,cz,w,h,d] of [[dx,.88,dz,a.room.kind!=='solo'&&a.index===0?3.8:3.0,1.9,1.48],[pos.x,1.02,pos.z,.9,2.10,.85],[dx,.61,dz+1.12,1.03,1.25,1.02]]){
        const box=new THREE.Box3(new THREE.Vector3(x+flip*cx-w/2,cy-h/2,z+flip*cz-d/2),new THREE.Vector3(x+flip*cx+w/2,cy+h/2,z+flip*cz+d/2));
        if(ray.ray.intersectBox(box,rv)){const dist=rv.distanceTo(ray.ray.origin);if(dist<nearest){nearest=dist;hit={id:a.id,room:a.room}}}
      }
    }
    if(hit)return hit;
    if(mode==='fps')return '';
    for(const room of rooms)if(ray.ray.intersectBox(room.bounds,rv)){const dist=rv.distanceTo(ray.ray.origin);if(dist<nearest){nearest=dist;hit={room}}}
    return hit;
  }
  function local(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
  function pointermove(e){
    if(mode==='fps'){
      if(fps.locked){
        fps.yaw-=e.movementX*.0024;
        fps.pitch=Math.max(-1.05,Math.min(1.05,fps.pitch-e.movementY*.0022));
        wake();
        return;
      }
      const [x,y]=local(e);
      if(drag&&drag.id===e.pointerId){
        const dx=x-drag.x,dy=y-drag.y;
        if(Math.hypot(dx,dy)>3||drag.moved){
          drag.moved=true;
          fps.yaw=drag.fpsYaw-dx*.0048;
          fps.pitch=Math.max(-1.05,Math.min(1.05,drag.fpsPitch-dy*.0042));
          wake();
        }
      }
      return;
    }
    const [x,y]=local(e);if(drag&&drag.id===e.pointerId){
      const dx=x-drag.x,dy=y-drag.y;if(Math.hypot(dx,dy)>3||drag.moved){drag.moved=true;yaw=drag.yaw+dx*.009;pan=Math.max(-38,Math.min(38,drag.pan+dy*(orthoCamera.top-orthoCamera.bottom)/height));cameraFit()}return;
    }
    const target=hit(x,y);canvas.style.cursor=target?'pointer':'grab';const id=target?.id||'';if(id!==hover){hover=id;wake()}
  }
  function pointerdown(e){
    if(e.button!==0)return;
    const [x,y]=local(e);
    if(mode==='fps'){
      canvas.focus();
      drag={x,y,id:e.pointerId,fpsYaw:fps.yaw,fpsPitch:fps.pitch,moved:false};
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    drag={x,y,id:e.pointerId,yaw,pan,moved:false};canvas.setPointerCapture(e.pointerId);
  }
  function pointerup(e){
    if(drag?.id!==e.pointerId)return;
    if(mode==='fps'){
      if(!drag.moved&&e.type!=='pointercancel'){
        const target=hit(...local(e));
        if(target?.id){
          if(document.pointerLockElement===canvas)document.exitPointerLock?.();
          onSelect(target.id);
        }else if(document.pointerLockElement!==canvas){
          try{canvas.requestPointerLock?.()}catch{}
        }
      }
      drag=null;
      return;
    }
    if(!drag.moved&&e.type!=='pointercancel'){const target=hit(...local(e));if(target){if(target.id&&target.room.label.getAttribute('aria-pressed')==='true')onSelect(target.id);else onRoom(target.room.id,target.room.kind)}}
    drag=null;
  }
  function onPointerLockChange(){
    fps.locked=document.pointerLockElement===canvas;
  }
  function onWindowKeyDown(e){
    if(mode!=='fps'||!visible||disposed)return;
    const tag=document.activeElement?.tagName;
    if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return;
    if(e.key==='Escape'){
      if(document.pointerLockElement===canvas){document.exitPointerLock?.();return}
      e.preventDefault();
      view(prevOverviewMode||'iso');
      onModeChange?.(mode);
      return;
    }
    if(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight'].includes(e.code)){
      e.preventDefault();
      if(e.code==='KeyE'&&fps.aimAgentId){
        if(document.pointerLockElement===canvas)document.exitPointerLock?.();
        onSelect(fps.aimAgentId);
        return;
      }
      fps.keys.add(e.code);
      wake();
    }
  }
  function onWindowKeyUp(e){
    fps.keys.delete(e.code);
  }
  function onWindowBlur(){fps.keys.clear()}
  function zoom(delta){if(mode==='fps')return;magnification=Math.min(2.0,Math.max(.72,magnification+Math.sign(delta)*.14));cameraFit()}
  function rotate(){if(mode==='fps'){fps.yaw+=Math.PI/4;wake();return}yaw+=Math.PI/2;cameraFit()}
  function view(v){
    const next=v==='fps'?'fps':v==='top'?'top':'iso';
    if(mode==='fps'&&next!=='fps'&&document.pointerLockElement===canvas){try{document.exitPointerLock?.()}catch{}}
    if(next!=='fps')prevOverviewMode=next;
    const enteringFps=next==='fps'&&mode!=='fps';
    mode=next;
    fps.keys.clear();
    layer.classList.toggle('is-fps',mode==='fps');
    fpsHud.hidden=mode!=='fps';
    if(enteringFps){
      outside=true;
      resetFpsSpawn();
      fpsZoneEl.textContent=zoneNameAt(fps.x,fps.z);
      canvas.focus();
    }else if(mode!=='fps'){
      yaw=mode==='top'?0:.29;focus=null;pan=0;magnification=1;
    }
    applyFrustumCulling();
    cameraFit();
  }
  function focusRoom(id){
    if(mode==='fps'){view(prevOverviewMode||'iso');onModeChange?.(mode)}
    const room=rooms.find(r=>r.id===id);if(!room)return;
    focus={x:room.x,y:.65,z:room.z};pan=0;magnification=1;cameraFit();
  }
  function focusAgent(id,team){
    if(mode==='fps'){view(prevOverviewMode||'iso');onModeChange?.(mode)}
    const actor=actors.find(a=>a.id===id&&a.room.id===team)||actors.find(a=>a.id===id);if(!actor)return false;
    const [x,z]=(actor.room.desks||DESKS)[actor.index],room=actor.room;
    focus={agent:actor,x:room.x+room.flip*x,y:1.04,z:room.z+room.flip*(z+.56)};
    returnToDesk(actor);
    yaw=Math.PI+room.ry+.62;pan=0;magnification=1;cameraFit();return true;
  }
  function exterior(show,preset){
    outside=show;weather=preset;
    basketChunk.group.visible=outside;footballChunk.group.visible=outside;parkingChunk.group.visible=outside;
    rain.hidden=!outside||weather!=='rain';
    sun.intensity=outside&&weather==='rain'?1.4:2.45;
    sky.intensity=outside&&weather==='rain'?1.75:2.28;
    if(!outside)for(const a of actors)if(a.activity?.court)returnToDesk(a);
    if(renderer)renderer.shadowMap.needsUpdate=true;
    applyFrustumCulling();
    cameraFit();
  }
  function getFpsState(){
    return {active:mode==='fps',x:Number(fps.x.toFixed(2)),z:Number(fps.z.toFixed(2)),yaw:Number(fps.yaw.toFixed(2)),zone:fps.zone,doorOpen:Number(fps.doorOpen.toFixed(2)),visibleChunks:fps.visibleChunks,totalChunks:chunks.length};
  }
  canvas.addEventListener('pointerdown',pointerdown);canvas.addEventListener('pointermove',pointermove);canvas.addEventListener('pointerup',pointerup);canvas.addEventListener('pointercancel',pointerup);
  canvas.addEventListener('pointerleave',()=>{if(!drag){hover='';wake()}});
  canvas.addEventListener('wheel',e=>{if(mode==='fps')return;e.preventDefault();if(e.deltaY!==0)zoom(-e.deltaY)},{passive:false});
  canvas.addEventListener('keydown',e=>{
    if(mode==='fps')return;
    if(['ArrowLeft','ArrowRight','+','=','-'].includes(e.key)){e.preventDefault();if(e.key.startsWith('Arrow')){yaw+=(e.key==='ArrowLeft'?-1:1)*Math.PI/8;cameraFit()}else zoom(e.key==='-'?-1:1)}
  });
  document.addEventListener('pointerlockchange',onPointerLockChange);
  window.addEventListener('keydown',onWindowKeyDown);
  window.addEventListener('keyup',onWindowKeyUp);
  window.addEventListener('blur',onWindowBlur);
  const sizeObserver=new ResizeObserver(resize);sizeObserver.observe(layer);
  const viewObserver=new IntersectionObserver(([e])=>{visible=e.isIntersecting;if(visible){dirty=true;wake()}});viewObserver.observe(layer);resize();
  function dispose(){
    disposed=true;cancelAnimationFrame(handle);sizeObserver.disconnect();viewObserver.disconnect();
    document.removeEventListener('pointerlockchange',onPointerLockChange);
    window.removeEventListener('keydown',onWindowKeyDown);
    window.removeEventListener('keyup',onWindowKeyUp);
    window.removeEventListener('blur',onWindowBlur);
    if(document.pointerLockElement===canvas){try{document.exitPointerLock?.()}catch{}}
    for(const a of actors)removeActor(a);
    for(const room of rooms){room.mesh.dispose();room.glassMesh?.dispose()}
    hallwayMesh.dispose();hallwayGlassMesh.dispose();
    entranceMesh.dispose();entranceGlassMesh.dispose();
    basketMesh.dispose();footballMesh.dispose();parkingMesh.dispose();
    displayMesh.dispose();displayMat.dispose();
    cars?.dispose();
    for(const npc of hallwayNpcs)npc.mesh.dispose();
    for(const game of games){game.ball.dispose();for(const player of game.players)player.mesh.dispose()}
    for(const m of [...signs,entranceSign,entranceSignInner]){m.geometry.dispose();m.material.map.dispose();m.material.dispose()}
    ground.geometry.dispose();ground.material.dispose();mat.dispose();glaze.dispose();
    doorGlassMat.dispose();doorFrameMat.dispose();doorHandleMat.dispose();doorSensorMat.dispose();
    sun.shadow.dispose();renderer?.dispose();renderer?.forceContextLoss();layer.remove();
  }
  return {update,view,zoom,rotate,dispose,focusRoom,focusAgent,exterior,getFpsState};
}

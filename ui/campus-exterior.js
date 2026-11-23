export function campusExteriorZones(part){
  const basketball=[],football=[],parking=[];
  const white='#e7e6ce',grass='#60845f';
  const makeScope=arr=>{
    const box=(...args)=>arr.push(part(...args));
    function lines(x,z,w,d,color=white){
      for(const s of [-1,1]){
        box(x+s*w/2,-.34,z,.16,.025,d,color);
        box(x,-.34,z+s*d/2,w,.025,.16,color);
      }
    }
    function ring(x,y,z,r,color,n=20,start=0,sweep=Math.PI*2){
      for(let i=0;i<n;i++){
        const a=start+(i+.5)*sweep/n;
        box(x+Math.sin(a)*r,y,z+Math.cos(a)*r,sweep*r/n+.035,.032,.13,color,a);
      }
    }
    return {box,lines,ring};
  };

  for(const [x,color,target] of [[-41,'#a9694d',basketball],[41,grass,football]]){
    const {box,lines,ring}=makeScope(target);
    box(x,-.78,0,21,.42,29,'#476351');box(x,-.53,0,19,.28,27,color);
    box(Math.sign(x)*29.5,-.45,0,4,.09,3.8,'#cfbda4');
    lines(x,0,17,25);box(x,-.34,0,17,.025,.16,white);ring(x,-.33,0,3.0,white);
    for(const side of [-1,1]){
      const z=side*11.3;
      if(x<0){
        box(x,1.06,z,.18,2.8,.18,'#445b52');box(x,2.46,z-side*.35,2.65,1.17,.15,white);
        ring(x,2.03,z-side*.84,.37,'#efba67',12);
        lines(x,z-side*2.3,5.5,4.8,'#e9d7b6');
        ring(x,-.33,z-side*.75,5.4,white,18,side>0?Math.PI/2:-Math.PI/2,Math.PI);
      }else{
        for(const offset of [-2.15,2.15])box(x+offset,.58,z,.13,1.82,.13,white);
        box(x,1.46,z,4.43,.12,.12,white);
        lines(x,z-side*1.5,7.4,3.1);
        for(let i=-3;i<=3;i++)box(x+i*.65,.43,z+side*.87,.038,1.55,.04,'#c4cfb1');
        for(let i=0;i<5;i++)box(x,.04+i*.31,z+side*.87,4.35,.032,.038,'#c4cfb1');
      }
    }
    for(const side of [-1,1]){
      const edge=x+side*9.4;
      for(const z of [-13,-8,-3,3,8,13])box(edge,.28,z,.13,1.38,.13,'#718879');
      for(const z of [-8.1,8.1])box(edge,.68,z,.065,.10,10.1,'#718879');
    }
  }
  const {box:pbox}=makeScope(parking);
  pbox(0,-.71,42,58,.36,17.7,'#4c6057');pbox(0,-.51,42,57.5,.12,17.1,'#647168');
  pbox(0,-.44,42,56,.035,4.0,'#758378');
  for(const z of [38,46])for(let i=0;i<23;i++)pbox(-28.28+i*2.56,-.425,z,.07,.025,3.75,'#c6c7ab');
  // Ana giriş önü yaya geçidi (otoparktan otomatik kapıya engelsiz yürüyüş yolu)
  for(let s=0;s<5;s++)pbox(-1.2+s*.6,-.42,37.8,.28,.028,3.6,'#e5e4cf');
  for(const x of [-29,29])pbox(x,-.53,35,2.9,.09,12,'#83917a');
  return {basketball,football,parking};
}

export function campusExterior(part){
  const z=campusExteriorZones(part);
  return [...z.basketball,...z.football,...z.parking];
}

export function parkingVehicles(part,agents){
  const cars=[],colors=['#d88e63','#8cb5a1','#d7c686','#85aaca','#ae849c','#ddd6bc','#a3aa79'];
  const openSlots=[...Array(44).keys()].filter(s=>s!==10&&s!==11&&s!==0&&s!==1&&s!==42&&s!==43);
  const parked=[...new Set(agents)].slice(0,openSlots.length);
  for(const [i,id] of [...parked,'ziyaretçi-1','ziyaretçi-2','ziyaretçi-3','ziyaretçi-4'].entries()){
    const visitor=i>=parked.length;
    const slot=visitor?[0,1,42,43][i-parked.length]:openSlots[i];
    const col=slot%22,row=Math.floor(slot/22),x=-27+col*2.56,z=row?46:38;
    const seed=[...id].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,0),type=visitor?i-parked.length:seed%4;
    const [w,h,d]=[[1.36,.82,2.16],[1.66,.84,2.92],[1.86,1.07,2.75],[1.83,1.10,3.34]][type];
    const cab=type===3?-.77:0,color=colors[seed%colors.length],box=(...args)=>cars.push(part(...args));
    box(x,-.03,z,w,.44,d,color);
    box(x,h-.43,z+cab,w*.76,h*.48,d*(type===3?.31:.57),'#99afb0');
    box(x,h-.20,z+cab,w*.79,.11,d*(type===3?.34:.56),color);
    if(type===3)box(x,.30,z+.66,w*.94,.61,d*.43,'#a9ac93');
    for(const side of [-1,1])for(const end of [-1,1]){
      box(x+side*w*.46,-.24,z+end*d*.33,.24,.35,.42,'#2e382f');
      box(x+side*w*.31,.045,z+end*d*.48,.30,.145,.07,end<0?'#f2dc9e':'#c46150');
    }
  }
  return cars;
}

export const appearanceColors=['#dc845c','#7cadd8','#a89acf','#8db299','#e2bb64','#d18eb2','#74bdbc','#b39878','#929dad','#b56867'];
export const LOOK_COUNT=64;
const skinTones=['#d69a70','#b37a56','#e6b795','#aa7459','#e5b092','#925f46','#d2a080','#bc8666'];
const hairTones=['#594034','#3d342d','#864c39','#343d37','#ba814d','#795947','#69433a','#56463c'];
const clothNames=['Klasik','Kapüşonlu','Yelekli','Kolej','Tulum','Çizgili','Hırkalı','Atölye'];
const styleNames=['Kiremit','Gökyüzü','Leylak','Adaçayı','Hardal','Gül','Turkuaz','Kum','Arduvaz','Mercan'];
export const appearanceOptions={
  hairStyle:{label:'Saç stili',names:['Yana taralı','Kabarık','Uzun düz','Kısa tıraş','Kıvırcık','Kaküllü','Asimetrik','Topuz','At kuyruğu','Örgülü']},
  hairColor:{label:'Saç rengi',names:['Kestane','Gece','Bakır','Koyu kül','Bal','Kumral','Vişne','Mocha','Gümüş','Platin'],colors:[...hairTones,'#acafb4','#e1ce9d']},
  eyeColor:{label:'Göz rengi',names:['Koyu kahve','Ela','Bal','Zeytin','Yeşil','Turkuaz','Mavi','Gri','Menekşe','Kehribar'],colors:['#412c28','#76603d','#9b683a','#58623b','#4b7854','#47868b','#557ead','#89929d','#816c9c','#ba7c40']},
  skinColor:{label:'Ten rengi',names:['Sıcak buğday','Altın bronz','Açık şeftali','Sıcak kahve','Pembe bej','Koyu bronz','Nötr bej','Karamel','Porselen','Derin kahve'],colors:[...skinTones,'#f2c9aa','#674435']},
  headwear:{label:'Baş aksesuarı',names:['Kep','Bere','Kulaklık','Gözlük','Bandana','Balıkçı şapkası','Baret','Fiyonk','Güneş gözlüğü','Taç','Aksesuar yok']},
  top:{label:'Üst kıyafet',names:[...clothNames,'Blazer','Spor tişört']},
  bottoms:{label:'Alt kıyafet',names:['Kot','Kanvas','Kumaş','Kargo','Eşofman','Chino','Kısa şort','İş pantolonu','Kadife','Bilekte kot']},
  shoes:{label:'Ayakkabı',names:['Klasik','Beyaz spor','Süet bot','Renkli spor','Loafer','Yürüyüş botu','Kanvas','İş botu','Koşu ayakkabısı','Deri ayakkabı']}
};
const ink='#344239',cream='#f2e3c8';
const part=(x,y,z,w,h,d,color,ry=0,rz=0,rx=0)=>({x,y,z,w,h,d,color,ry,rz,rx});
export function appearanceOf(agent={}){
  const index=Number(agent.look),look=Number.isInteger(index)&&index>=0&&index<LOOK_COUNT?index:0;
  const gender=['female','male'].includes(agent.gender)?agent.gender:look%2===0?'female':'male';
  const color=/^#[a-f\d]{6}$/i.test(agent.color||'')?agent.color:appearanceColors[look%8];
  const details=Object.fromEntries(Object.keys(appearanceOptions).filter(key=>Number.isInteger(agent.details?.[key])&&agent.details[key]>=0&&agent.details[key]<appearanceOptions[key].names.length).map(key=>[key,agent.details[key]]));
  return {look,gender,color,details};
}
export function avatarParts(agent,seated=false){
  const {look,gender,color,details}=appearanceOf(agent),tone=look%8,preset=Math.floor(look/8),style=details.top??preset;
  const feminine=gender==='female',hair=appearanceOptions.hairColor.colors[details.hairColor??(tone+preset*3)%8],skin=appearanceOptions.skinColor.colors[details.skinColor??(tone+Math.floor(preset/2))%8];
  const cut=details.hairStyle??(tone+preset*3)%8,accessory=(tone+preset*2)%8,customHair=details.hairStyle!==undefined,hat=details.headwear;
  const eyes=appearanceOptions.eyeColor.colors[details.eyeColor]||ink;
  const p=[],b=(...args)=>p.push(part(...args));
  const accent=['#e4c4a0','#d0dbc3','#efd2ac','#aec5be','#ddba6c','#dfc1b3','#c2aece','#e2d5af'][tone];
  const pants=['#475953','#4c6271','#686175','#4b6459','#73624f','#5c5363','#4b6464','#675e54','#695059','#536a7b'][details.bottoms??preset];
  b(0,.98,0,feminine?.59:.65,.65,.43,color);b(0,1.33,.01,.25,.18,.25,skin);
  b(0,1.61,.01,.53,.55,.48,skin);b(0,customHair&&cut===3?1.884:1.86,-.02,.57,customHair&&cut===3?.086:.19,.53,hair);
  b(-.235,1.72,-.05,.10,.25,.43,hair);b(.235,1.75,-.07,.10,.19,.39,hair);b(0,1.67,-.22,.52,.38,.11,hair);
  for(const s of [-1,1]){b(s*.286,1.60,-.015,.088,.13,.14,skin);b(s*.127,1.68,.258,.086,.067,.035,eyes);b(s*.122,1.746,.256,.102,.035,.028,hair)}
  b(.01,1.568,.269,.10,.09,.07,skin);b(.01,1.468,.262,.13,.031,.021,'#a46d59');
  if(cut===0){b(-.13,1.82,.24,.32,.15,.105,hair);b(.13,1.95,-.09,.30,.18,.28,hair)}
  if(cut===1){b(-.13,1.95,.10,.34,.17,.33,hair);b(.14,1.99,-.06,.25,.23,.33,hair)}
  if(cut===2){b(-.25,1.65,-.13,.16,.47,.38,hair);b(.24,1.60,-.18,.16,.48,.24,hair);b(-.09,1.83,.22,.36,.12,.12,hair)}
  if(cut===3&&!customHair&&hat===undefined){b(0,1.96,-.015,.62,.20,.57,color);b(0,1.87,.26,.58,.077,.22,color);b(.03,1.97,.272,.17,.09,.035,accent)}
  if(cut===4){for(const [x,y,z] of [[-.23,1.92,-.02],[.22,1.92,-.01],[-.11,2.01,.12],[.10,2.05,-.13],[-.12,2.02,-.18]])b(x,y,z,.26,.22,.26,hair)}
  if(cut===5){b(0,1.93,0,.55,.16,.54,hair);b(-.12,1.84,.24,.32,.16,.085,hair);b(.15,1.88,.23,.23,.10,.07,hair)}
  if(cut===6){b(-.19,1.94,-.07,.32,.18,.39,hair);b(-.22,1.82,.20,.19,.23,.15,hair);b(.12,1.90,.16,.28,.10,.17,hair)}
  if(cut===7&&!customHair&&hat===undefined){b(0,1.97,-.03,.60,.19,.55,accent);b(0,1.90,.003,.65,.14,.59,color);b(.05,2.09,-.07,.27,.10,.26,accent)}
  if(cut===3&&customHair)b(0,1.92,-.04,.53,.062,.47,hair);
  if(cut===7&&customHair){b(0,1.96,-.06,.53,.13,.47,hair);b(0,2.10,-.18,.28,.24,.29,hair)}
  if(cut===8){b(.09,1.70,-.35,.28,.34,.23,hair);b(.12,1.43,-.38,.21,.27,.21,hair);b(.08,1.81,-.35,.30,.07,.24,accent)}
  if(cut===9){for(const side of [-1,1])for(let i=0;i<4;i++)b(side*(.235+i*.023),1.76-i*.14,-.105,.13,.17,.17,hair,0,side*.15);for(const side of [-1,1])b(side*.32,1.28,-.10,.14,.055,.18,accent)}
  if(feminine&&!customHair){
    if(cut%3===0){b(0,1.61,-.32,.29,.33,.28,hair);b(.02,1.37,-.34,.23,.25,.24,hair);b(0,1.75,-.32,.30,.08,.29,accent)}
    else if(cut%3===1)b(0,1.96,-.31,.39,.33,.33,hair);
    else{b(-.249,1.52,-.07,.16,.53,.30,hair);b(.249,1.52,-.10,.16,.54,.26,hair)}
    if(accessory===3||accessory===6)for(const s of [-1,1])b(s*.29,1.52,.045,.061,.10,.055,'#dbb365');
  }else if(!feminine&&hat===undefined&&(accessory===4||accessory===7)){b(0,1.39,.162,.42,.11,.22,hair);b(-.18,1.46,.22,.08,.12,.11,hair);b(.18,1.46,.22,.08,.12,.11,hair)}
  if(hat===3||hat===8||hat===undefined&&(accessory===1||accessory===5)){
    b(0,1.70,.286,.39,.032,.028,ink);
    for(const side of [-1,1]){
      const x=side*.132;
      b(x,1.723,.299,.196,.021,.029,ink);b(x,1.608,.299,.196,.02,.029,ink);
      for(const edge of [-1,1])b(x+edge*.087,1.665,.299,.021,.110,.028,ink);
      if(hat===8)b(x,1.666,.299,.155,.093,.021,'#49595e');
    }
  }
  if(hat===2||hat===undefined&&(accessory===2||accessory===6)){b(0,2.006,-.034,.56,.052,.105,ink);for(const s of [-1,1])b(s*.315,1.68,-.04,.115,.23,.22,ink);b(.267,1.55,.10,.055,.052,.30,ink)}
  if(hat===0){b(0,1.99,-.023,.62,.20,.57,color);b(0,1.93,.31,.58,.07,.26,color);b(0,2.01,.263,.14,.09,.035,accent)}
  if(hat===1){b(0,2.01,-.02,.58,.24,.54,accent);b(0,1.95,.01,.63,.10,.57,color);b(0,2.157,-.01,.14,.10,.14,color)}
  if(hat===4){b(0,1.841,.265,.54,.075,.04,color);b(.265,1.84,0,.06,.09,.48,color);b(.25,1.74,-.25,.15,.09,.07,color,0,.35)}
  if(hat===5){b(0,2.02,-.018,.59,.21,.55,'#baa280');b(0,1.94,-.01,.76,.07,.69,'#cfba93');b(0,1.989,-.018,.61,.05,.57,color)}
  if(hat===6){b(0,2.01,-.04,.60,.19,.53,'#d4a653');b(0,2.12,-.04,.43,.08,.41,'#e5bf70');b(0,1.94,.01,.68,.07,.63,'#e9bc6d')}
  if(hat===7){for(const side of [-1,1])b(.14+side*.10,2,.196,.17,.115,.055,'#bd6a82',0,side*.32);b(.14,2,.216,.065,.086,.05,accent)}
  if(hat===9){b(0,1.98,.195,.52,.07,.18,'#d8ad62');for(const [x,h] of [[-.20,.11],[0,.16],[.20,.11]])b(x,2.05,.215,.085,h,.08,'#e5c379');b(0,2.072,.27,.048,.05,.025,'#be7773')}
  if(style===0){b(0,1.27,.224,.18,.09,.036,cream);b(-.15,1.15,.23,.13,.12,.025,accent)}
  if(style===1){b(0,1.22,-.20,.51,.22,.19,color);for(const s of [-1,1])b(s*.085,1.16,.225,.025,.22,.03,cream);b(0,.83,.224,.34,.145,.035,accent)}
  if(style===2||style===6){b(0,.98,.226,.26,.62,.034,cream);for(const s of [-1,1])b(s*.094,1.245,.25,.105,.12,.035,accent,0,s*.35);for(let i=0;i<3;i++)b(.019,1.10-i*.115,.25,.038,.038,.02,ink)}
  if(style===3){b(0,.985,.23,.046,.60,.028,cream);b(-.15,1.15,.23,.14,.15,.027,accent);b(0,.70,.228,.60,.065,.02,accent)}
  if(style===4){for(const s of [-1,1])b(s*.16,1.19,.23,.09,.25,.03,pants);b(0,.88,.235,.49,.43,.034,pants);b(0,.92,.262,.25,.16,.025,color)}
  if(style===5)for(let i=0;i<4;i++)b(0,.75+i*.12,.225,.57,.06,.03,cream);
  if(style===7){b(.112,.98,.23,.036,.58,.022,accent);b(-.14,1.13,.23,.19,.13,.031,accent);b(.19,.85,.23,.11,.10,.022,pants)}
  if(style===8){b(0,1.060,.23,.26,.46,.034,cream);for(const side of [-1,1])b(side*.14,1.18,.262,.12,.25,.035,color,0,side*.30);b(0,1.22,.278,.056,.18,.04,accent);b(.04,.87,.259,.038,.039,.03,ink)}
  if(style===9){b(0,1.23,.23,.56,.085,.029,accent);b(.16,1.07,.23,.11,.091,.03,cream)}
  const limbs=s=>[
    part(s*.365,1.104,.016,.19,.32,.24,style===3?cream:color),
    part(s*.365,.968,.085,.18,.22,.22,[1,5,6,7,8].includes(style)?color:skin),
    part(s*.365,.90,.22,.175,.15,.20,skin)
  ];
  const bottom=details.bottoms,shoe=details.shoes;
  const shoeColors=[ink,'#e5e1d2','#795641','#9c656c','#634a42','#62735b','#727d91','#4e4036','#91b0a4','#493a37'];
  const legs=s=>{
    const footwear=shoeColors[shoe??0],tx=s*.165,y=seated?.14:.09,z=seated?.41:.09;
    const lower=bottom===6?skin:pants;
    if(bottom===undefined&&shoe===undefined)return seated?[part(tx,.615,.16,.23,.22,.48,pants),part(tx,.37,.34,.22,.39,.24,pants),part(tx,y,z,.25,.16,.38,ink)]:[part(tx,.55,.015,.23,.43,.28,pants),part(tx,.28,.02,.22,.30,.26,pants),part(tx,y,z,.25,.16,.38,ink)];
    const pieces=seated?[part(tx,.615,.16,.23,.22,.48,pants),part(tx,.37,.34,.22,.39,.24,lower)]:[part(tx,.55,.015,.23,.43,.28,pants),part(tx,.28,.02,.22,.30,.26,lower)];
    const boot=[2,5,7].includes(shoe),sport=[1,3,6,8].includes(shoe),length=shoe===4?.33:.39;
    pieces.push(part(tx,y,z,.25,.16,length,footwear));
    if(shoe!==undefined)pieces.push(part(tx,y-.062,z,.262,.047,length+.018,sport?'#e4dfc8':ink));
    if(boot)pieces.push(part(tx,y+.12,z-.045,.235,.24,.23,footwear));
    if(sport)for(const offset of [.022,.071])pieces.push(part(tx,y+.083,z+offset,.13,.022,.026,shoe===1?'#929d96':cream));
    if(bottom===3||bottom===7)pieces.push(part(tx+s*.111,seated?.57:.50,seated?.21:.071,.043,.15,.16,pants));
    if(bottom===4||bottom===9)pieces.push(part(tx,seated?.30:.21,seated?.348:.021,.231,.043,.263,accent));
    return pieces;
  };
  return {body:p,left:limbs(-1),right:limbs(1),footL:legs(-1),footR:legs(1)};
}

// Use the office mesh itself for thumbnails and the rotatable orthographic preview.
const corners=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const faces=[[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2],[0,1,5,4]];
function renderCharacter(canvas,parts,angle,headOnly=false){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const scale=h/(headOnly?1.22:2.44),cy=headOnly?1.54:1.05,c=Math.cos(angle),s=Math.sin(angle),pitch=.11,cp=Math.cos(pitch),sp=Math.sin(pitch);
  ctx.clearRect(0,0,w,h);
  const frame=ctx.createImageData(w,h),rgba=new Uint32Array(frame.data.buffer),depth=new Float32Array(w*h);depth.fill(-Infinity);
  function tri(a,b,c,color){
    const x1=b[0]-a[0],y1=b[1]-a[1],x2=c[0]-a[0],y2=c[1]-a[1],area=x1*y2-y1*x2;
    if(area>-.001)return;
    const minX=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),maxX=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const minY=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),maxY=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
      const px=x+.5-a[0],py=y+.5-a[1],u=(px*y2-py*x2)/area,v=(x1*py-y1*px)/area;
      if(u<0||v<0||u+v>1)continue;
      const z=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]),i=y*w+x;if(z>=depth[i]){depth[i]=z;rgba[i]=color}
    }
  }
  for(const p of parts){
    if(headOnly&&p.y+p.h/2<.90)continue;
    const verts=corners.map(([dx,dy,dz])=>{
      let x=dx*p.w/2,y=dy*p.h/2,z=dz*p.d/2;
      if(p.rz){const cx=x*Math.cos(p.rz)-y*Math.sin(p.rz);y=x*Math.sin(p.rz)+y*Math.cos(p.rz);x=cx}
      x+=p.x;y+=p.y-cy;z+=p.z;const vx=x*c-z*s,vz=x*s+z*c;
      return [w/2+vx*scale,h/2-(y*cp-vz*sp)*scale,y*sp+vz*cp];
    });
    const base=parseInt(p.color.slice(1),16);
    faces.forEach((face,i)=>{
      const intensity=[.81,.98,.80,.88,1.10,.70][i],ch=n=>Math.min(255,Math.round(n*intensity));
      const color=(255<<24)|(ch(base&255)<<16)|(ch((base>>>8)&255)<<8)|ch(base>>>16);
      const [a,b,c,d]=face.map(k=>verts[k]);tri(a,b,c,color);tri(a,c,d,color);
    });
  }
  ctx.putImageData(frame,0,0);
}
const portraits=new Map();
export function avatar(agent={}){
  const data=appearanceOf(agent),key=JSON.stringify(data);
  if(!portraits.has(key)){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=52;renderCharacter(canvas,Object.values(avatarParts(data)).flat(),.28,true);
    if(portraits.size>=480)portraits.delete(portraits.keys().next().value);
    portraits.set(key,canvas.toDataURL());
  }
  return '<img class="avatar voxel-portrait" src="'+portraits.get(key)+'" alt="">';
}
export function appearanceEditor(container,agent={}){
  const state=appearanceOf(agent);let page=Math.floor(state.look/8),angle=.36;
  container.classList.add('appearance-editor');
  container.innerHTML='<div class="appearance-stage"><canvas width="164" height="206" aria-label="Döndürülebilir üç boyutlu karakter önizlemesi" role="img"></canvas><div class="appearance-orbit"><button type="button" aria-label="Karakteri sola döndür" data-orbit="-1">↶</button><button type="button" aria-label="Karakteri sağa döndür" data-orbit="1">↷</button></div></div><div class="appearance-options"><div class="appearance-toolbar"><div class="appearance-switch" role="group" aria-label="Karakter"><button type="button" data-gender="female">Kadın</button><button type="button" data-gender="male">Erkek</button></div><button type="button" data-random>Rastgele</button></div><div class="character-fields"></div><details class="character-presets"><summary>Hazır görünümler</summary><div class="appearance-presets" role="group" aria-label="Karakter görünümleri"></div><div class="appearance-pages"><button type="button" aria-label="Önceki görünümler" data-appearance-page="-1">‹</button><span></span><button type="button" aria-label="Sonraki görünümler" data-appearance-page="1">›</button></div></details><div class="character-color-title">Üst kıyafet rengi</div><div class="appearance-swatches" role="group" aria-label="Kıyafet rengi"></div></div>';
  const canvas=container.querySelector('canvas'),grid=container.querySelector('.appearance-presets'),swatches=container.querySelector('.appearance-swatches');
  const fields=container.querySelector('.character-fields');
  for(const [key,entry] of Object.entries(appearanceOptions)){
    const label=document.createElement('label');label.className='field';
    const input=document.createElement('select');input.dataset.characterPart=key;
    input.add(new Option('Hazır görünüm',''));
    entry.names.forEach((name,i)=>input.add(new Option(name,String(i))));
    label.append(entry.label,input);fields.append(label);
    input.addEventListener('change',()=>{
      if(input.value==='')delete state.details[key];else state.details[key]=Number(input.value);
      update();
    });
  }
  let geometry;
  function paint(){renderCharacter(canvas,geometry,angle)}
  function update(){
    geometry=Object.values(avatarParts(state)).flat();paint();
    for(const input of fields.querySelectorAll('select'))input.value=state.details[input.dataset.characterPart]??'';
    for(const b of container.querySelectorAll('[data-gender]'))b.setAttribute('aria-pressed',String(b.dataset.gender===state.gender));
    grid.innerHTML='';
    for(let j=0;j<8;j++){
      const look=page*8+j,b=document.createElement('button');b.type='button';b.dataset.look=look;
      b.setAttribute('aria-pressed',String(look===state.look));b.title=b.ariaLabel=clothNames[page]+' · '+styleNames[j];
      b.innerHTML=avatar({look,gender:state.gender,color:look===state.look?state.color:appearanceColors[j]});grid.append(b);
    }
    container.querySelector('.appearance-pages span').textContent=clothNames[page]+' · '+(page+1)+' / 8';
    swatches.innerHTML='';
    appearanceColors.forEach((color,i)=>{const b=document.createElement('button');b.type='button';b.title=b.ariaLabel=styleNames[i]+' kıyafet';b.setAttribute('aria-pressed',String(color===state.color));b.dataset.color=color;b.style.setProperty('--swatch',color);swatches.append(b)});
  }
  container.addEventListener('click',e=>{
    const btn=e.target.closest('button');if(!btn||!container.contains(btn))return;
    if(btn.dataset.orbit){angle+=Number(btn.dataset.orbit)*Math.PI/6;paint();return}
    if(btn.dataset.gender)state.gender=btn.dataset.gender;
    if(btn.dataset.look!==undefined){state.look=Number(btn.dataset.look);state.color=appearanceColors[state.look%8];state.details={}}
    if(btn.dataset.appearancePage)page=(page+Number(btn.dataset.appearancePage)+8)%8;
    if(btn.dataset.color)state.color=btn.dataset.color;
    if(btn.hasAttribute('data-random')){
      const n=crypto.getRandomValues(new Uint32Array(1))[0];state.look=(state.look+1+(n%63))%64;
      state.gender=(n>>>8)%2?'male':'female';state.color=appearanceColors[(n>>>9)%appearanceColors.length];page=Math.floor(state.look/8);
      state.details=Object.fromEntries(Object.entries(appearanceOptions).map(([key,entry])=>[key,crypto.getRandomValues(new Uint32Array(1))[0]%entry.names.length]));
    }
    update();
  });
  let drag;
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,angle};canvas.setPointerCapture(e.pointerId)});
  canvas.addEventListener('pointermove',e=>{if(drag){angle=drag.angle+(e.clientX-drag.x)*.025;paint()}});
  canvas.addEventListener('pointerup',()=>{drag=null});canvas.addEventListener('pointercancel',()=>{drag=null});
  update();return ()=>({...state,details:{...state.details}});
}

import * as THREE from '../node_modules/three/build/three.module.js';

export const appearanceColors=[
  '#e27d5f','#7cadd8','#a89acf','#8db299','#e2bb64','#d18eb2',
  '#74bdbc','#b39878','#929dad','#b56867','#343d39','#a8d86b'
];
export const appearanceColorNames=[
  'Kiremit','Buz Mavi','Lavanta','Adaçayı','Kehribar','Gül Pembe',
  'Turkuaz','Kum','Arduvaz','Mercan','Gece','Fıstık'
];
export const LOOK_COUNT=64;

const skinTones=['#f2c9b0','#e6b795','#d9a484','#cf9a75','#be835f','#aa7459','#966246','#7d4f38','#f6d7c3','#643f2d'];
const hairTones=['#594034','#232328','#a84a2d','#343d37','#d4a65a','#795947','#6a3c61','#4a372f','#b8c0cc','#37487a'];
const eyeTones=['#2c221e','#76603d','#9b683a','#3b8c66','#4b7854','#47868b','#3c78b5','#7d8a96','#7b5eb5','#ba7c40'];

const FEMALE_CATALOG={
  hairStyle:{label:'Saç stili',names:['Uzun dalgalı','Küt bob','Yüksek at kuyruğu','Şık topuz','İkili örgü','Kaküllü uzun düz','Yarım toplu','Kıvırcık hacimli','Pixie kısa','Yan dalga']},
  hairColor:{label:'Saç rengi',names:['Kestane','Gece siyahı','Bakır kızıl','Koyu kül','Bal sarısı','Kumral','Mürdüm','Mocha','Gümüş platin','Gece mavisi'],colors:hairTones},
  eyeColor:{label:'Göz rengi',names:['Koyu kahve','Ela','Bal','Zümrüt','Yeşil','Turkuaz','Okyanus','Gümüş gri','Menekşe','Kehribar'],colors:eyeTones},
  skinColor:{label:'Ten rengi',names:['Açık şeftali','Sıcak bej','Buğday','Altın buğday','Bronz','Sıcak kahve','Karamel','Derin bronz','Porselen','Espresso'],colors:skinTones},
  faceShape:{label:'Yüz şekli',names:['Oval','Kalp','Elmas','Yumuşak yuvarlak','İnce uzun','Zarif çene','Porselen oval','Yüksek elmacık','Minik çene','Klasik zarif']},
  expression:{label:'Yüz ifadesi',names:['Sıcak tebessüm','Neşeli gülüş','Odaklı','Sakin','Kendinden emin','Meraklı','Hafif gülüş','Gülümseyen','Ciddi','Enerjik']},
  headwear:{label:'Baş aksesuarı',names:['İnci taç','Saç bandı','Büyük fiyonk','Kedi gözü gözlük','Stüdyo kulaklık','Örgü bere','Güneş gözlüğü','Fransız beresi','VR Vizör','Küpe & toka','Aksesuar yok']},
  top:{label:'Üst giyim',names:['Triko kazak','Crop kapüşonlu','Blazer ceket','V yaka hırka','Fırfırlı bluz','Şişme yelek','Çizgili üst','Tulum elbise','Oversize sweat','Polo tişört']},
  bottoms:{label:'Alt giyim',names:['Pilili etek','Yüksek bel jean','Kalem etek','Geniş paça kumaş','Kargo pantolon','Midi etek','Siyah tayt','Chino pantolon','Kadife pantolon','Bilekte denim'],colors:['#3b4252','#425d7d','#2d343a','#525c63','#4b5748','#6a4d5c','#22272a','#807058','#694655','#537294']},
  shoes:{label:'Ayakkabı',names:['Topuklu bot','Beyaz sneaker','Zarif babet','Pastel spor','Tokalı loafer','Süet çizme','Platform kanvas','Kısa topuklu','Koşu ayakkabısı','Deri oxford'],colors:['#4a3731','#e4eae5','#c99b8e','#d68ea8','#5b4336','#7d5841','#748399','#2f2a2d','#9fd066','#332c2b']}
};

const MALE_CATALOG={
  hairStyle:{label:'Saç stili',names:['Yana taralı','Modern fade','Dağınık kısa','Kısa tıraş','Kıvırcık kısa','Geriye taralı','Perçemli modern','Orta dalgalı','Erkek topuzu','Kısa afro']},
  hairColor:{label:'Saç rengi',names:['Kestane','Gece siyahı','Bakır','Koyu kül','Sarı','Kumral','Koyu kahve','Mocha','Kır gümüş','Gece mavisi'],colors:hairTones},
  eyeColor:{label:'Göz rengi',names:['Koyu kahve','Ela','Bal','Zümrüt','Yeşil','Turkuaz','Okyanus','Çelik gri','Koyu mavi','Kehribar'],colors:eyeTones},
  skinColor:{label:'Ten rengi',names:['Açık ten','Sıcak bej','Buğday','Altın buğday','Bronz','Sıcak kahve','Karamel','Derin bronz','Porselen','Espresso'],colors:skinTones},
  faceShape:{label:'Yüz şekli',names:['Keskin çene','Kare atletik','Oval klasik','Kirli sakallı','Bakımlı sakallı','Keçi sakallı','Geniş çene','Uzun keskin','Elmas','Bıyıklı klasik']},
  expression:{label:'Yüz ifadesi',names:['Kendinden emin','Sıcak tebessüm','Odaklı','Sakin','Cool','Neşeli','Ciddi','Meraklı','Kararlı','Enerjik']},
  headwear:{label:'Baş aksesuarı',names:['Beyzbol şapkası','Ters şapka','Stüdyo kulaklık','Köşeli gözlük','Örgü bere','Pilot güneş gözlüğü','VR Vizör','Balıkçı şapkası','Spor bandana','Saha bareti','Aksesuar yok']},
  top:{label:'Üst giyim',names:['Bisiklet yaka kazak','Kapüşonlu hoodie','Teknik yelek','Kolej ceketi','Gömlek & kravat','Bomber ceket','Oduncu gömlek','Blazer takım','Polo yaka','Spor tişört']},
  bottoms:{label:'Alt giyim',names:['Klasik jean','Kargo pantolon','Takım pantolon','Chino pantolon','Jogger eşofman','Siyah slim jean','Kanvas pantolon','Bermuda şort','İş pantolonu','Kadife pantolon'],colors:['#3d5775','#485445','#2c3238','#7d6e56','#4a515c','#212529','#6b6254','#56665d','#5b5046','#5d464f']},
  shoes:{label:'Ayakkabı',names:['Deri bot','Beyaz sneaker','Süet çöl botu','Basketbol spor','Klasik loafer','Trekking bot','Siyah kanvas','İş botu','Koşu ayakkabısı','Klasik oxford'],colors:['#3b332e','#dfe6e0','#825e45','#b55d64','#543d32','#51644b','#2c3035','#473a30','#92c962','#262222']}
};

export const appearanceOptions=FEMALE_CATALOG;
export function genderAppearanceOptions(gender='female'){
  return gender==='male'?MALE_CATALOG:FEMALE_CATALOG;
}

const INK='#222b26',CREAM='#f2e5cd',WHITE='#f7faf6';
const part=(x,y,z,w,h,d,color,ry=0,rz=0,rx=0)=>({x,y,z,w,h,d,color,ry,rz,rx});

export function shadeHex(hex,delta){
  const clean=String(hex||'#888888').replace('#','');
  const num=parseInt(clean.length===6?clean:'888888',16);
  const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
  const r=clamp(((num>>16)&255)*(1+delta));
  const g=clamp(((num>>8)&255)*(1+delta));
  const b=clamp((num&255)*(1+delta));
  return '#'+((1<<24)|(r<<16)|(g<<8)|b).toString(16).slice(1);
}

export function appearanceOf(agent={}){
  const index=Number(agent.look),look=Number.isInteger(index)&&index>=0&&index<LOOK_COUNT?index:0;
  const gender=['female','male'].includes(agent.gender)?agent.gender:look%2===0?'female':'male';
  const color=/^#[a-f\d]{6}$/i.test(agent.color||'')?agent.color:appearanceColors[look%10];
  const catalog=genderAppearanceOptions(gender);
  const details=Object.fromEntries(
    Object.keys(catalog)
      .filter(key=>Number.isInteger(agent.details?.[key])&&agent.details[key]>=0&&agent.details[key]<catalog[key].names.length)
      .map(key=>[key,agent.details[key]])
  );
  return {look,gender,color,details};
}

export function resolvedAppearance(agent={}){
  const base=appearanceOf(agent);
  const {look,gender,details}=base;
  const tone=look%8,preset=Math.floor(look/8);
  const hairStyle=details.hairStyle??(tone+preset*3)%10;
  const hairColor=details.hairColor??(tone+preset*3)%10;
  const eyeColor=details.eyeColor??(tone+preset)%10;
  const skinColor=details.skinColor??(tone+Math.floor(preset/2))%10;
  const faceShape=details.faceShape??(tone%10);
  const expression=details.expression??((tone+preset)%10);
  const headwear=details.headwear!==undefined?details.headwear:((tone+preset*2)%8===1?3:(tone+preset*2)%8===2?4:10);
  const top=details.top??(preset%10);
  const bottoms=details.bottoms??(preset%10);
  const shoes=details.shoes??((tone+preset)%10);
  return {
    ...base,
    resolved:{hairStyle,hairColor,eyeColor,skinColor,faceShape,expression,headwear,top,bottoms,shoes}
  };
}

function randInt(max){
  if(typeof globalThis.crypto?.getRandomValues==='function'){
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0]%max;
  }
  return Math.floor(Math.random()*max);
}

// Seçili cinsiyete %100 sadık tam-bağımsız özellik rastgeleleştiricisi
export function randomizeAppearance(current={},options={}){
  const keepGender=options.keepGender!==false;
  const nextGender=keepGender&&['female','male'].includes(current.gender)
    ?current.gender
    :(randInt(2)?'male':'female');
  const catalog=genderAppearanceOptions(nextGender);
  const palettePool=nextGender==='female'
    ?['#e27d5f','#a89acf','#d18eb2','#74bdbc','#e2bb64','#8db299','#7cadd8','#b56867','#a8d86b','#b39878']
    :['#343d39','#7cadd8','#8db299','#929dad','#b39878','#e27d5f','#74bdbc','#e2bb64','#b56867','#a89acf'];
  const nextColor=palettePool[randInt(palettePool.length)];
  const nextDetails={};
  for(const [key,entry] of Object.entries(catalog)){
    if(key==='headwear'){
      nextDetails[key]=randInt(100)<35?10:randInt(10);
    }else{
      nextDetails[key]=randInt(entry.names.length);
    }
  }
  const baseLook=randInt(LOOK_COUNT);
  const nextLook=(baseLook&~1)|(nextGender==='male'?1:0);
  return {look:nextLook,gender:nextGender,color:nextColor,details:nextDetails};
}

export const PIVOTS={
  body:[0,0.72,0],
  head:[0,1.38,0],
  eyes:[0,1.38,0],
  eyelids:[0,1.38,0],
  brows:[0,1.38,0],
  mouth:[0,1.38,0],
  left:[-0.365,1.24,0],
  right:[0.365,1.24,0],
  footL:[-0.165,0.72,0],
  footR:[0.165,0.72,0]
};

// ============================================================================
// CİNSİYETE ÖZEL YONTULMUŞ 3B VOKSEL KARAKTER MODELLERİ
// ============================================================================
export function avatarParts(agent,seated=false){
  const {look,gender,color,details}=appearanceOf(agent);
  const feminine=gender==='female';
  const catalog=genderAppearanceOptions(gender);
  const tone=look%8,preset=Math.floor(look/8);

  const style=details.top??preset;
  const hairIdx=details.hairColor??(tone+preset*3)%10;
  const skinIdx=details.skinColor??(tone+Math.floor(preset/2))%10;
  const eyeIdx=details.eyeColor??(tone%10);
  const cut=details.hairStyle??(tone+preset*3)%10;
  const faceShape=details.faceShape??(tone%10);
  const expr=details.expression??((tone+preset)%10);
  const hat=details.headwear;
  const fallbackAcc=(tone+preset*2)%8;
  const bottom=details.bottoms??(preset%10);
  const shoe=details.shoes??((tone+preset)%10);

  const hair=catalog.hairColor.colors[hairIdx]||hairTones[0];
  const hairDark=shadeHex(hair,-0.17);
  const hairLight=shadeHex(hair,0.13);
  const skin=catalog.skinColor.colors[skinIdx]||skinTones[2];
  const skinShadow=shadeHex(skin,-0.12);
  const skinBlush=feminine?'#e5928c':shadeHex(skin,-0.13);
  const eyeHex=catalog.eyeColor.colors[eyeIdx]||'#2c221e';
  const accent=['#e6c8a2','#d3e0c5','#f0d5b0','#b3cac3','#e3be6e','#e2c3b5','#c6b3d4','#d2f87c'][tone];
  const pants=catalog.bottoms.colors[bottom]||'#4c565e';
  const pantsDark=shadeHex(pants,-0.18);
  const topDark=shadeHex(color,-0.15);
  const topLight=shadeHex(color,0.14);

  const body=[],head=[],eyes=[],eyelids=[],brows=[],mouth=[];
  const add=(arr,...args)=>arr.push(part(...args));

  // ---- GÖVDE & ÜST GİYİM (KADIN / ERKEK AYRI SİLÜET VE 10'AR FARKLI MODEL) ----
  const torsoW=feminine?0.55:0.67;
  const torsoD=feminine?0.39:0.45;
  const fz=torsoD/2+0.012;

  if(feminine){
    // Feminen bel incelmesi + omuz konturu
    add(body,0,1.03,0,torsoW,0.54,torsoD,color);
    add(body,0,0.77,0,torsoW*0.92,0.14,torsoD*0.96,style===1?skin:color);
    add(body,0,1.26,0,torsoW+0.03,0.10,torsoD-0.02,color);
    add(body,0,0.71,0,torsoW*0.96,0.08,torsoD+0.01,pantsDark);
    add(body,0,0.71,torsoD/2+0.012,0.08,0.055,0.024,'#e3c278');
  }else{
    // Maskülen geniş omuz ve dik gövde
    add(body,0,0.99,0,torsoW,0.62,torsoD,color);
    add(body,0,1.25,0,torsoW+0.06,0.13,torsoD-0.01,color);
    add(body,0,0.72,0,torsoW*0.98,0.095,torsoD+0.02,'#262b28');
    add(body,0,0.72,torsoD/2+0.014,0.12,0.065,0.026,'#c7b07a');
  }
  add(body,0,1.35,0.01,feminine?0.20:0.24,0.17,feminine?0.20:0.23,skin);
  add(body,0,1.30,0.01,feminine?0.23:0.27,0.05,feminine?0.23:0.26,skinShadow);

  if(feminine){
    if(style===0){
      // 0: Triko kazak (yumuşak yaka + ribana)
      add(body,0,1.30,0.01,0.32,0.085,0.28,CREAM);
      add(body,0,0.78,0,torsoW+0.015,0.07,torsoD+0.015,topDark);
      add(body,-0.13,1.14,fz,0.11,0.08,0.022,accent);
    }else if(style===1){
      // 1: Crop kapüşonlu
      add(body,0,1.26,-torsoD/2-0.08,0.44,0.22,0.18,topDark);
      for(const s of [-1,1])add(body,s*0.075,1.14,fz+0.008,0.024,0.20,0.024,CREAM);
      add(body,0,0.89,fz+0.006,0.34,0.13,0.032,topDark);
    }else if(style===2){
      // 2: Kadın Blazer ceket
      add(body,0,1.03,fz,0.20,0.50,0.026,'#f4f2ec');
      for(const s of [-1,1])add(body,s*0.13,1.14,fz+0.018,0.10,0.28,0.03,topDark,0,s*0.24);
      add(body,0.04,0.92,fz+0.022,0.04,0.04,0.024,'#e3c278');
      add(body,0.04,0.82,fz+0.022,0.04,0.04,0.024,'#e3c278');
    }else if(style===3){
      // 3: V yaka hırka
      add(body,0,1.02,fz,0.22,0.54,0.025,CREAM);
      for(const s of [-1,1])add(body,s*0.11,1.21,fz+0.014,0.09,0.18,0.028,topDark,0,s*0.30);
      for(let i=0;i<3;i++)add(body,0,1.08-i*0.11,fz+0.02,0.032,0.032,0.02,'#e6d4b3');
    }else if(style===4){
      // 4: Fırfırlı bluz
      add(body,0,1.25,fz+0.008,0.38,0.09,0.036,topLight);
      add(body,0,1.16,fz+0.012,0.22,0.07,0.032,CREAM);
      add(body,0,1.04,fz+0.008,0.06,0.32,0.025,topLight);
    }else if(style===5){
      // 5: Şişme yelek (kapitone şeritler)
      add(body,0,1.02,0,torsoW+0.04,0.54,torsoD+0.04,'#2b3630');
      for(let i=0;i<3;i++)add(body,0,0.84+i*0.16,fz+0.02,torsoW+0.01,0.04,0.02,'#3c4a42');
      add(body,0.14,1.15,fz+0.024,0.12,0.045,0.022,accent);
    }else if(style===6){
      // 6: Çizgili üst
      for(let i=0;i<4;i++)add(body,0,0.80+i*0.115,0,torsoW+0.014,0.048,torsoD+0.014,CREAM);
      add(body,0,1.26,0.01,0.28,0.055,0.24,topDark);
    }else if(style===7){
      // 7: Tulum elbise
      for(const s of [-1,1])add(body,s*0.14,1.18,fz,0.075,0.26,0.03,pants);
      add(body,0,0.92,fz+0.006,0.44,0.38,0.032,pants);
      add(body,0,0.96,fz+0.026,0.20,0.13,0.024,topLight);
    }else if(style===8){
      // 8: Oversize sweat
      add(body,0,0.99,0,torsoW+0.06,0.60,torsoD+0.05,color);
      add(body,0,1.10,fz+0.03,0.26,0.09,0.022,CREAM);
      add(body,0,0.74,0,torsoW+0.07,0.065,torsoD+0.06,topDark);
    }else{
      // 9: Polo tişört
      add(body,0,1.28,0.01,0.30,0.065,0.26,CREAM);
      add(body,0,1.18,fz,0.07,0.16,0.024,CREAM);
      add(body,0.14,1.08,fz+0.005,0.09,0.08,0.024,accent);
    }
  }else{
    if(style===0){
      // 0: Bisiklet yaka kazak
      add(body,0,1.29,0.01,0.34,0.07,0.29,topDark);
      add(body,0,0.78,0,torsoW+0.015,0.075,torsoD+0.015,topDark);
      add(body,-0.16,1.14,fz,0.13,0.08,0.024,accent);
    }else if(style===1){
      // 1: Kapüşonlu hoodie
      add(body,0,1.25,-torsoD/2-0.08,0.50,0.24,0.20,topDark);
      for(const s of [-1,1])add(body,s*0.085,1.14,fz+0.008,0.028,0.24,0.026,CREAM);
      add(body,0,0.85,fz+0.006,0.38,0.16,0.038,topDark);
    }else if(style===2){
      // 2: Teknik yelek
      add(body,0,1.01,0,torsoW+0.04,0.56,torsoD+0.03,'#202a25');
      for(const s of [-1,1])add(body,s*0.16,0.89,fz+0.02,0.18,0.15,0.032,'#303e37');
      add(body,0.16,1.15,fz+0.02,0.16,0.05,0.025,accent);
    }else if(style===3){
      // 3: Kolej ceketi (varsity)
      add(body,0,1.00,fz,0.06,0.58,0.028,CREAM);
      add(body,-0.17,1.14,fz+0.006,0.14,0.14,0.028,accent);
      add(body,0,0.76,0,torsoW+0.02,0.07,torsoD+0.02,CREAM);
    }else if(style===4){
      // 4: Gömlek & Kravat
      add(body,0,1.01,0,torsoW+0.01,0.60,torsoD+0.01,'#edf2ee');
      for(const s of [-1,1])add(body,s*0.10,1.26,fz+0.012,0.12,0.08,0.026,'#dfe7e1',0,s*0.28);
      add(body,0,1.07,fz+0.022,0.07,0.34,0.028,color);
      add(body,0,1.24,fz+0.026,0.09,0.07,0.03,topDark);
    }else if(style===5){
      // 5: Bomber ceket
      add(body,0,1.00,0,torsoW+0.03,0.58,torsoD+0.03,topDark);
      add(body,0,1.01,fz+0.02,0.04,0.54,0.024,'#c7d0c9');
      add(body,0,1.28,0,0.38,0.07,0.34,'#222a26');
      add(body,0,0.76,0,torsoW+0.04,0.07,torsoD+0.04,'#222a26');
    }else if(style===6){
      // 6: Oduncu gömlek (açık ön + iç tişört + yatay şeritler)
      add(body,0,1.00,fz,0.22,0.58,0.025,'#e9ede6');
      for(let i=0;i<3;i++)add(body,0,0.84+i*0.14,0,torsoW+0.016,0.045,torsoD+0.016,topDark);
      for(const s of [-1,1])add(body,s*0.18,1.12,fz+0.012,0.14,0.12,0.026,topDark);
    }else if(style===7){
      // 7: Blazer takım
      add(body,0,1.04,fz,0.22,0.50,0.028,'#eef2ec');
      for(const s of [-1,1])add(body,s*0.15,1.15,fz+0.02,0.12,0.28,0.034,topDark,0,s*0.24);
      add(body,-0.19,1.16,fz+0.025,0.09,0.04,0.02,accent);
      add(body,0.05,0.88,fz+0.02,0.04,0.04,0.024,INK);
    }else if(style===8){
      // 8: Polo yaka
      add(body,0,1.28,0.01,0.36,0.075,0.30,topDark);
      add(body,0,1.18,fz,0.08,0.18,0.026,CREAM);
      add(body,0.17,1.10,fz+0.005,0.10,0.08,0.024,accent);
    }else{
      // 9: Spor tişört
      add(body,0,1.22,fz,torsoW-0.02,0.08,0.026,accent);
      add(body,0.17,1.06,fz+0.005,0.12,0.09,0.026,CREAM);
    }
  }

  // ---- KAFA & YÜZ ŞEKLİ (CİNSİYETE ÖZEL 10'AR MODEL) ----
  const femaleShapes=[
    {w:0.53,h:0.55,d:0.49,jawW:0.41,jawH:0.13,cheekW:0.54,chinW:0.22},
    {w:0.56,h:0.54,d:0.49,jawW:0.36,jawH:0.13,cheekW:0.56,chinW:0.18},
    {w:0.52,h:0.55,d:0.49,jawW:0.38,jawH:0.13,cheekW:0.58,chinW:0.21},
    {w:0.57,h:0.53,d:0.51,jawW:0.48,jawH:0.14,cheekW:0.59,chinW:0.30},
    {w:0.49,h:0.58,d:0.47,jawW:0.39,jawH:0.14,cheekW:0.50,chinW:0.24},
    {w:0.53,h:0.56,d:0.49,jawW:0.37,jawH:0.15,cheekW:0.54,chinW:0.19},
    {w:0.54,h:0.55,d:0.50,jawW:0.43,jawH:0.13,cheekW:0.55,chinW:0.25},
    {w:0.55,h:0.54,d:0.50,jawW:0.40,jawH:0.13,cheekW:0.60,chinW:0.23},
    {w:0.55,h:0.53,d:0.49,jawW:0.35,jawH:0.12,cheekW:0.55,chinW:0.17},
    {w:0.54,h:0.55,d:0.50,jawW:0.44,jawH:0.14,cheekW:0.55,chinW:0.26}
  ];
  const maleShapes=[
    {w:0.56,h:0.57,d:0.51,jawW:0.50,jawH:0.17,cheekW:0.57,chinW:0.36,beard:0},
    {w:0.59,h:0.56,d:0.52,jawW:0.57,jawH:0.17,cheekW:0.59,chinW:0.46,beard:0},
    {w:0.56,h:0.56,d:0.50,jawW:0.48,jawH:0.15,cheekW:0.56,chinW:0.32,beard:0},
    {w:0.56,h:0.57,d:0.51,jawW:0.51,jawH:0.16,cheekW:0.57,chinW:0.36,beard:1}, // kirli sakal
    {w:0.57,h:0.57,d:0.51,jawW:0.52,jawH:0.17,cheekW:0.57,chinW:0.38,beard:2}, // bakımlı dolu sakal
    {w:0.55,h:0.57,d:0.50,jawW:0.47,jawH:0.16,cheekW:0.56,chinW:0.30,beard:3}, // keçi sakal
    {w:0.58,h:0.55,d:0.52,jawW:0.56,jawH:0.18,cheekW:0.60,chinW:0.44,beard:0},
    {w:0.52,h:0.60,d:0.49,jawW:0.46,jawH:0.16,cheekW:0.53,chinW:0.30,beard:0},
    {w:0.55,h:0.57,d:0.51,jawW:0.44,jawH:0.15,cheekW:0.60,chinW:0.28,beard:0},
    {w:0.57,h:0.56,d:0.51,jawW:0.50,jawH:0.16,cheekW:0.57,chinW:0.35,beard:4}  // bıyık
  ];
  const sh=(feminine?femaleShapes:maleShapes)[faceShape]||(feminine?femaleShapes[0]:maleShapes[0]);
  const headY=1.67;
  const faceZ=sh.d/2+0.008;

  // Kafa + yanak + çene + alt çene
  add(head,0,headY+0.04,0,sh.w,sh.h*0.76,sh.d,skin);
  add(head,0,headY-0.06,0.008,sh.cheekW,0.18,sh.d*0.95,skin);
  add(head,0,headY-0.21,0.012,sh.jawW,sh.jawH,sh.d*0.88,skin);
  add(head,0,headY-0.275,0.025,sh.chinW,0.062,sh.d*0.72,skinShadow);

  // Erkek sakal / bıyık modelleri
  if(!feminine&&sh.beard){
    const bc=shadeHex(hair,-0.08);
    if(sh.beard===1){
      // Kirli sakal (ince gölgeli hat)
      add(head,0,headY-0.23,faceZ-0.002,sh.jawW+0.01,0.11,0.045,shadeHex(skin,-0.26));
      add(head,0,headY-0.125,faceZ+0.004,0.22,0.028,0.02,shadeHex(skin,-0.24));
    }else if(sh.beard===2){
      // Bakımlı dolu sakal + bıyık
      add(head,0,headY-0.235,0.02,sh.jawW+0.03,0.16,sh.d*0.90,bc);
      add(head,0,headY-0.118,faceZ+0.012,0.23,0.045,0.032,bc);
    }else if(sh.beard===3){
      // Keçi sakal
      add(head,0,headY-0.245,faceZ+0.008,0.20,0.12,0.045,bc);
      add(head,0,headY-0.120,faceZ+0.012,0.21,0.042,0.03,bc);
    }else if(sh.beard===4){
      // Şık bıyık
      add(head,0,headY-0.118,faceZ+0.016,0.25,0.048,0.036,bc);
    }
  }

  // Kulaklar
  for(const s of [-1,1]){
    add(head,s*(sh.w/2+0.036),headY-0.02,-0.02,0.078,0.138,0.115,skin);
    add(head,s*(sh.w/2+0.050),headY-0.02,0.005,0.028,0.072,0.048,skinShadow);
  }
  // Şekilli burun
  add(head,0,headY-0.03,faceZ+0.016,feminine?0.062:0.078,0.10,0.048,skin);
  add(head,0,headY-0.076,faceZ+0.022,feminine?0.076:0.094,0.046,0.045,skinShadow);
  // Yanak allığı
  for(const s of [-1,1]){
    add(head,s*(sh.w*0.33),headY-0.09,faceZ+0.004,0.092,0.044,0.018,skinBlush);
  }

  // ---- GÖZLER (GÖZ AKI + İRİS + GÖZ BEBEĞİ + PARILTI + GÖZ KAPAĞI) ----
  // Not: faceZ önünde net z-katmanları ile hiçbir dönüş açısında kaybolmaz!
  const eyeY=headY+0.045;
  const eyeSpacing=sh.w*0.235;
  for(const s of [-1,1]){
    const ex=s*eyeSpacing;
    add(head,ex,eyeY,faceZ+0.010,0.146,feminine?0.110:0.098,0.024,WHITE);
    // Üst kirpik hattı (kadında biraz daha belirgin ve kıvrık)
    add(head,ex,eyeY+(feminine?0.055:0.049),faceZ+0.018,0.156,feminine?0.026:0.020,0.024,INK);
    if(feminine)add(head,ex+s*0.078,eyeY+0.052,faceZ+0.018,0.028,0.020,0.020,INK,0,s*0.35);
    // Hareketli iris + göz bebeği + parıltı
    add(eyes,ex,eyeY-0.003,faceZ+0.023,0.090,feminine?0.092:0.084,0.020,eyeHex);
    add(eyes,ex,eyeY-0.005,faceZ+0.031,0.046,0.050,0.016,'#111613');
    add(eyes,ex-0.022,eyeY+0.024,faceZ+0.037,0.026,0.026,0.012,'#ffffff');
    // Göz kapağı (eyelids grubu - kırpma için üstten iner)
    add(eyelids,ex,eyeY+0.046,faceZ+0.035,0.156,0.024,0.026,skinShadow);
  }

  // ---- KAŞLAR & İFADELER ----
  const browBaseY=eyeY+0.105;
  const browColor=shadeHex(hair,-0.12);
  const exprSpecs=[
    {bL:0.06,bR:-0.06,bY:0,mW:0.15,mH:0.032,smile:1,open:0},
    {bL:0.12,bR:-0.12,bY:0.016,mW:0.19,mH:0.054,smile:2,open:1},
    {bL:-0.14,bR:0.14,bY:-0.014,mW:0.11,mH:0.024,smile:0,open:0},
    {bL:0.02,bR:-0.02,bY:0.005,mW:0.12,mH:0.024,smile:1,open:0},
    {bL:-0.06,bR:0.14,bY:0.006,mW:0.16,mH:0.030,smile:3,open:0},
    {bL:0.16,bR:-0.04,bY:0.018,mW:0.095,mH:0.044,smile:0,open:1},
    {bL:0.0,bR:0.0,bY:-0.006,mW:0.14,mH:0.025,smile:3,open:0},
    {bL:0.08,bR:-0.08,bY:0.008,mW:0.17,mH:0.038,smile:1,open:0},
    {bL:-0.18,bR:0.18,bY:-0.018,mW:0.13,mH:0.026,smile:-1,open:0},
    {bL:0.14,bR:-0.14,bY:0.020,mW:0.20,mH:0.060,smile:2,open:1}
  ];
  const exSpec=exprSpecs[expr]||exprSpecs[0];
  const browH=feminine?0.026:0.036;
  add(brows,-eyeSpacing,browBaseY+exSpec.bY,faceZ+0.024,0.146,browH,0.026,browColor,0,exSpec.bL);
  add(brows,eyeSpacing,browBaseY+exSpec.bY,faceZ+0.024,0.146,browH,0.026,browColor,0,exSpec.bR);

  const lipColor=feminine?'#c86d6d':shadeHex(skin,-0.25);
  const mouthY=headY-0.158;
  if(exSpec.open){
    add(mouth,0,mouthY,faceZ+0.018,exSpec.mW,exSpec.mH,0.022,'#7c3938');
    add(mouth,0,mouthY+exSpec.mH*0.26,faceZ+0.024,exSpec.mW*0.76,exSpec.mH*0.36,0.016,WHITE);
  }else{
    add(mouth,0,mouthY,faceZ+0.018,exSpec.mW,exSpec.mH,0.022,lipColor);
  }
  if(exSpec.smile===1||exSpec.smile===2){
    for(const s of [-1,1])add(mouth,s*(exSpec.mW/2+0.012),mouthY+0.014,faceZ+0.018,0.036,0.026,0.02,lipColor,0,s*0.35);
  }else if(exSpec.smile===3){
    add(mouth,exSpec.mW/2+0.015,mouthY+0.018,faceZ+0.018,0.042,0.026,0.02,lipColor,0,0.42);
  }else if(exSpec.smile===-1){
    for(const s of [-1,1])add(mouth,s*(exSpec.mW/2+0.01),mouthY-0.012,faceZ+0.018,0.034,0.024,0.02,lipColor,0,-s*0.30);
  }

  // ---- SAÇ STİLLERİ (10 KADIN SAÇI + 10 ERKEK SAÇI — TAMAMEN AYRI 3B MODELLER) ----
  const effHat=hat!==undefined?hat:(fallbackAcc===1?3:fallbackAcc===2?(feminine?4:2):10);
  const fullHat=feminine?(effHat===5||effHat===7):(effHat===0||effHat===1||effHat===4||effHat===7||effHat===9);
  const hTopY=headY+sh.h*0.44;
  if(!fullHat)add(head,0,hTopY+0.04,-0.02,sh.w+0.07,0.14,sh.d+0.07,hair);
  else add(head,0,hTopY-0.01,-0.02,sh.w+0.04,0.08,sh.d+0.04,hair);
  add(head,0,headY+0.03,-sh.d/2-0.025,sh.w+0.05,0.40,0.12,hairDark);
  add(head,-sh.w/2-0.02,headY+0.12,-0.06,0.085,0.22,sh.d*0.80,hair);
  add(head,sh.w/2+0.02,headY+0.12,-0.06,0.085,0.22,sh.d*0.80,hair);

  if(feminine){
    if(cut===0){
      // 0: Uzun dalgalı
      add(head,-0.06,hTopY-0.01,faceZ+0.02,0.44,0.11,0.085,hairLight,0,-0.08);
      for(const s of [-1,1]){
        add(head,s*(sh.w/2+0.055),headY-0.12,-0.06,0.13,0.62,0.34,hair);
        add(head,s*(sh.w/2+0.075),headY-0.36,-0.08,0.14,0.26,0.30,hairLight,0,s*0.10);
      }
      add(head,0,headY-0.25,-sh.d/2-0.055,sh.w+0.14,0.60,0.16,hairDark);
    }else if(cut===1){
      // 1: Küt bob + kakül
      add(head,0,hTopY-0.02,faceZ+0.022,sh.w+0.04,0.13,0.08,hairLight);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.055),headY-0.03,-0.02,0.125,0.46,0.44,hair);
      add(head,0,headY-0.13,-sh.d/2-0.045,sh.w+0.10,0.34,0.14,hairDark);
    }else if(cut===2){
      // 2: Yüksek at kuyruğu
      add(head,0,hTopY-0.01,faceZ+0.018,0.48,0.095,0.075,hair);
      add(head,0,hTopY+0.06,-sh.d/2-0.08,0.20,0.10,0.12,accent);
      add(head,0,headY+0.04,-sh.d/2-0.16,0.25,0.36,0.20,hair);
      add(head,0.01,headY-0.24,-sh.d/2-0.20,0.20,0.30,0.16,hairDark);
    }else if(cut===3){
      // 3: Şık yüksek topuz + yan perçemler
      if(!fullHat){
        add(head,0,hTopY+0.19,-0.08,0.28,0.22,0.27,hairLight);
        add(head,0,hTopY+0.10,-0.08,0.31,0.06,0.30,accent);
      }
      for(const s of [-1,1])add(head,s*(sh.w/2+0.02),headY+0.02,faceZ-0.02,0.06,0.26,0.06,hair);
    }else if(cut===4){
      // 4: İkili örgü
      add(head,0,hTopY-0.01,faceZ+0.018,0.48,0.10,0.075,hair);
      for(const s of [-1,1]){
        for(let i=0;i<4;i++)add(head,s*(sh.w/2+0.03+i*0.02),headY+0.04-i*0.135,-0.06,0.12,0.15,0.15,i%2?hairLight:hair,0,s*0.14);
        add(head,s*(sh.w/2+0.10),headY-0.43,-0.06,0.135,0.055,0.16,accent);
      }
    }else if(cut===5){
      // 5: Kaküllü uzun düz
      add(head,0,hTopY-0.02,faceZ+0.022,sh.w+0.03,0.14,0.08,hair);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.05),headY-0.18,-0.08,0.12,0.74,0.32,hair);
      add(head,0,headY-0.28,-sh.d/2-0.05,sh.w+0.11,0.68,0.14,hairDark);
    }else if(cut===6){
      // 6: Yarım toplu
      if(!fullHat){
        add(head,0,hTopY+0.13,-0.12,0.24,0.15,0.22,hairLight);
        add(head,0,hTopY+0.08,-0.12,0.26,0.05,0.24,accent);
      }
      for(const s of [-1,1])add(head,s*(sh.w/2+0.05),headY-0.14,-0.09,0.12,0.58,0.30,hair);
      add(head,0,headY-0.22,-sh.d/2-0.05,sh.w+0.12,0.54,0.15,hairDark);
    }else if(cut===7){
      // 7: Kıvırcık hacimli
      const curls=fullHat
        ?[[-0.29,headY-0.05,-0.06],[0.29,headY-0.05,-0.06],[-0.27,headY-0.24,-0.08],[0.27,headY-0.24,-0.08]]
        :[[-0.25,hTopY+0.08,0.04],[0.25,hTopY+0.08,0.02],[-0.12,hTopY+0.15,0.12],[0.12,hTopY+0.16,-0.08],[0,hTopY+0.17,0.02],[-0.29,headY-0.05,-0.06],[0.29,headY-0.05,-0.06],[-0.27,headY-0.24,-0.08],[0.27,headY-0.24,-0.08]];
      for(const [cx,cy,cz] of curls)add(head,cx,cy,cz,0.24,0.22,0.24,cx>0?hair:hairDark);
    }else if(cut===8){
      // 8: Pixie kısa
      if(!fullHat)add(head,-0.10,hTopY+0.06,0.06,0.38,0.13,0.40,hairLight,0,0.08);
      add(head,-0.14,hTopY-0.03,faceZ+0.018,0.34,0.11,0.08,hair,0,-0.16);
      add(head,0.16,hTopY-0.06,faceZ+0.012,0.16,0.12,0.07,hairDark,0,0.2);
    }else{
      // 9: Yan dalga (tek omuza toplanmış)
      add(head,-0.08,hTopY-0.01,faceZ+0.02,0.44,0.11,0.08,hairLight,0,-0.1);
      add(head,-sh.w/2-0.07,headY-0.18,0.04,0.18,0.68,0.34,hair,0,0.08);
      add(head,sh.w/2+0.04,headY+0.02,-0.08,0.10,0.34,0.28,hairDark);
      add(head,0,headY-0.18,-sh.d/2-0.05,sh.w+0.08,0.46,0.14,hairDark);
    }
  }else{
    if(cut===0){
      // 0: Yana taralı klasik
      if(!fullHat)add(head,-0.08,hTopY+0.07,0.06,0.40,0.13,0.42,hairLight,0,0.07);
      add(head,-0.12,hTopY-0.02,faceZ+0.018,0.34,0.10,0.08,hair,0,-0.12);
    }else if(cut===1){
      // 1: Modern fade (üst hacimli, yanlar kısa)
      if(!fullHat)add(head,0,hTopY+0.11,0.04,0.44,0.16,0.44,hairLight);
      add(head,0,hTopY-0.01,faceZ+0.018,0.40,0.09,0.08,hair);
    }else if(cut===2){
      // 2: Dağınık kısa (spiky/textured)
      if(!fullHat){
        add(head,-0.14,hTopY+0.14,0.10,0.18,0.14,0.18,hairLight,0.2,0.18);
        add(head,0.04,hTopY+0.17,0.04,0.22,0.17,0.20,hair,-0.12,-0.12);
        add(head,0.18,hTopY+0.12,-0.06,0.16,0.12,0.18,hairDark,0.15,-0.18);
      }
      add(head,-0.03,hTopY-0.01,faceZ+0.016,0.38,0.08,0.075,hair);
    }else if(cut===3){
      // 3: Kısa tıraş (buzz)
      if(!fullHat)add(head,0,hTopY+0.05,-0.02,sh.w+0.04,0.08,sh.d+0.04,hairDark);
    }else if(cut===4){
      // 4: Kıvırcık kısa (üstte bukleler)
      if(!fullHat){
        for(const [cx,cy,cz] of [[-0.18,hTopY+0.12,0.08],[0.18,hTopY+0.12,0.06],[0,hTopY+0.16,0.10],[-0.10,hTopY+0.15,-0.08],[0.12,hTopY+0.14,-0.08]]){
          add(head,cx,cy,cz,0.21,0.17,0.21,cx>=0?hair:hairLight);
        }
      }
    }else if(cut===5){
      // 5: Geriye taralı (pompadour)
      if(!fullHat){
        add(head,0,hTopY+0.13,0.10,0.44,0.17,0.38,hairLight,0,0,-0.14);
        add(head,0,hTopY+0.08,-0.10,0.46,0.14,0.30,hair);
      }
    }else if(cut===6){
      // 6: Perçemli modern
      if(!fullHat)add(head,-0.12,hTopY+0.08,0.02,0.42,0.14,0.44,hairLight);
      add(head,-0.14,hTopY-0.04,faceZ+0.02,0.38,0.14,0.09,hair,0,-0.10);
      add(head,0.14,hTopY-0.02,faceZ+0.016,0.22,0.09,0.07,hairDark);
    }else if(cut===7){
      // 7: Orta dalgalı
      if(!fullHat)add(head,0,hTopY+0.08,0.02,sh.w+0.09,0.15,sh.d+0.08,hairLight);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.048),headY+0.04,-0.04,0.11,0.30,0.36,hair);
    }else if(cut===8){
      // 8: Erkek topuzu (man bun)
      if(!fullHat)add(head,0,hTopY+0.06,-0.04,sh.w+0.02,0.11,sh.d+0.02,hair);
      add(head,0,hTopY+0.04,-sh.d/2-0.11,0.21,0.18,0.20,hairDark);
      add(head,0,hTopY+0.04,-sh.d/2-0.06,0.23,0.05,0.14,INK);
    }else{
      // 9: Kısa afro (geometrik hacim)
      if(!fullHat){
        add(head,0,hTopY+0.15,-0.01,sh.w+0.10,0.24,sh.d+0.08,hairDark);
        add(head,0,hTopY+0.22,0.02,sh.w+0.04,0.08,sh.d+0.02,hair);
      }
    }
  }

  // ---- BAŞ AKSESUARLARI (CİNSİYETE ÖZEL 10'AR MODEL + 10 = YOK) ----
  if(feminine){
    if(effHat===0){
      // 0: İnci taç
      add(head,0,hTopY+0.11,0.13,0.44,0.06,0.14,'#e3be6e');
      for(const [cx,ch] of [[-0.16,0.11],[0,0.16],[0.16,0.11]])add(head,cx,hTopY+0.17,0.15,0.075,ch,0.07,'#f0d48a');
      add(head,0,hTopY+0.19,0.20,0.046,0.046,0.028,WHITE);
    }else if(effHat===1){
      // 1: Saç bandı
      add(head,0,hTopY+0.13,0.05,sh.w+0.12,0.06,0.10,color);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.05),headY+0.14,0.04,0.045,0.26,0.08,color);
    }else if(effHat===2){
      // 2: Büyük fiyonk
      for(const s of [-1,1])add(head,0.14+s*0.10,hTopY+0.14,0.15,0.17,0.11,0.055,'#d96c8c',0,s*0.32);
      add(head,0.14,hTopY+0.14,0.17,0.065,0.085,0.05,accent);
    }else if(effHat===3||effHat===6){
      // 3: Kedi gözü gözlük / 6: Büyük güneş gözlüğü
      const frame=effHat===6?'#221f24':'#573b46';
      const lens=effHat===6?'#2a2c38':'#c5f0f7';
      add(head,0,eyeY+0.024,faceZ+0.048,sh.w*0.24,0.024,0.024,frame);
      for(const s of [-1,1]){
        const gx=s*eyeSpacing;
        add(head,gx+s*0.015,eyeY+0.070,faceZ+0.052,0.20,0.024,0.026,frame,0,s*0.12);
        add(head,gx,eyeY-0.052,faceZ+0.052,0.18,0.022,0.026,frame);
        for(const e of [-1,1])add(head,gx+e*0.085,eyeY+0.008,faceZ+0.052,0.022,0.115,0.026,frame);
        add(head,gx,eyeY+0.008,faceZ+0.048,0.155,0.095,0.016,lens);
        add(head,s*(sh.w/2+0.025),eyeY+0.025,0.03,0.022,0.024,sh.d*0.86,frame);
      }
    }else if(effHat===4){
      // 4: Stüdyo kulaklık
      add(head,0,hTopY+0.17,-0.02,sh.w+0.14,0.055,0.10,'#27302c');
      for(const s of [-1,1]){
        add(head,s*(sh.w/2+0.082),headY+0.02,-0.02,0.105,0.23,0.21,'#1e2622');
        add(head,s*(sh.w/2+0.120),headY+0.02,-0.02,0.042,0.13,0.12,accent);
      }
    }else if(effHat===5){
      // 5: Örgü bere + ponpon
      add(head,0,hTopY+0.13,-0.01,sh.w+0.09,0.23,sh.d+0.08,color);
      add(head,0,hTopY+0.05,0,sh.w+0.13,0.095,sh.d+0.12,topDark);
      add(head,0,hTopY+0.27,-0.01,0.15,0.12,0.15,CREAM);
    }else if(effHat===7){
      // 7: Fransız beresi (yana eğik zarif beret)
      add(head,0.06,hTopY+0.14,-0.02,sh.w+0.16,0.14,sh.d+0.12,color,0,-0.18);
      add(head,0.08,hTopY+0.23,-0.02,0.05,0.06,0.05,topDark,0,-0.18);
    }else if(effHat===8){
      // 8: İnce modern VR vizör
      add(head,0,eyeY+0.01,faceZ+0.062,sh.w+0.05,0.145,0.09,'#18211d');
      add(head,0,eyeY+0.01,faceZ+0.095,sh.w-0.02,0.085,0.036,accent);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.035),eyeY+0.02,0,0.045,0.07,sh.d+0.04,'#18211d');
    }else if(effHat===9){
      // 9: Sallantılı altın küpe & yan toka
      for(const s of [-1,1]){
        add(head,s*(sh.w/2+0.045),headY-0.11,0.02,0.045,0.095,0.045,'#e5c16c');
        add(head,s*(sh.w/2+0.045),headY-0.16,0.02,0.055,0.045,0.055,accent);
      }
      add(head,-0.19,hTopY-0.01,faceZ+0.025,0.13,0.038,0.025,'#e5c16c',0,0.18);
    }
  }else{
    if(effHat===0||effHat===1){
      // 0: Beyzbol şapkası / 1: Ters şapka
      const back=effHat===1?-1:1;
      add(head,0,hTopY+0.11,-0.02,sh.w+0.10,0.20,sh.d+0.09,color);
      add(head,0,hTopY+0.04,back*(faceZ+0.11),sh.w+0.04,0.06,0.26,topDark);
      add(head,0,hTopY+0.12,back*(faceZ+0.045),0.14,0.085,0.03,accent);
    }else if(effHat===2){
      // 2: Stüdyo kulaklık + mikrofon
      add(head,0,hTopY+0.17,-0.02,sh.w+0.14,0.058,0.11,'#202824');
      for(const s of [-1,1]){
        add(head,s*(sh.w/2+0.088),headY+0.02,-0.02,0.11,0.24,0.22,'#19201d');
        add(head,s*(sh.w/2+0.128),headY+0.02,-0.02,0.045,0.14,0.13,accent);
      }
      add(head,sh.w/2+0.02,headY-0.12,0.12,0.042,0.042,0.24,'#202824');
    }else if(effHat===3||effHat===5){
      // 3: Köşeli gözlük / 5: Pilot güneş gözlüğü
      const frame=effHat===5?'#c4a664':'#1c2420';
      const lens=effHat===5?'#233338':'#b6edf7';
      add(head,0,eyeY+0.028,faceZ+0.048,sh.w*0.26,0.026,0.025,frame);
      if(effHat===5)add(head,0,eyeY+0.062,faceZ+0.048,sh.w*0.44,0.020,0.022,frame);
      for(const s of [-1,1]){
        const gx=s*eyeSpacing;
        add(head,gx,eyeY+0.068,faceZ+0.052,0.195,0.022,0.028,frame);
        add(head,gx,eyeY-0.052,faceZ+0.052,0.195,0.022,0.028,frame);
        for(const e of [-1,1])add(head,gx+e*0.088,eyeY+0.008,faceZ+0.052,0.022,0.115,0.028,frame);
        add(head,gx,eyeY+0.008,faceZ+0.048,0.158,0.095,0.016,lens);
        add(head,s*(sh.w/2+0.025),eyeY+0.025,0.03,0.022,0.026,sh.d*0.86,frame);
      }
    }else if(effHat===4){
      // 4: Örgü erkek beresi (ponponsuz sade)
      add(head,0,hTopY+0.13,-0.01,sh.w+0.09,0.24,sh.d+0.08,color);
      add(head,0,hTopY+0.05,0,sh.w+0.13,0.10,sh.d+0.12,topDark);
    }else if(effHat===6){
      // 6: VR Vizör
      add(head,0,eyeY+0.01,faceZ+0.064,sh.w+0.07,0.16,0.10,'#17211c');
      add(head,0,eyeY+0.01,faceZ+0.098,sh.w-0.01,0.095,0.04,accent);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.04),eyeY+0.02,0,0.05,0.08,sh.d+0.05,'#17211c');
    }else if(effHat===7){
      // 7: Balıkçı şapkası
      add(head,0,hTopY+0.13,-0.01,sh.w+0.08,0.20,sh.d+0.07,'#baa280');
      add(head,0,hTopY+0.04,0,sh.w+0.26,0.065,sh.d+0.24,'#d2bf99');
      add(head,0,hTopY+0.09,-0.01,sh.w+0.10,0.048,sh.d+0.09,color);
    }else if(effHat===8){
      // 8: Spor bandana
      add(head,0,hTopY-0.01,faceZ+0.028,sh.w+0.08,0.08,0.05,color);
      for(const s of [-1,1])add(head,s*(sh.w/2+0.04),hTopY-0.01,0,0.055,0.085,sh.d+0.04,color);
      add(head,0.22,hTopY-0.08,-sh.d/2-0.04,0.14,0.12,0.06,accent,0,0.32);
    }else if(effHat===9){
      // 9: Saha bareti
      add(head,0,hTopY+0.13,-0.03,sh.w+0.11,0.19,sh.d+0.08,'#d4a653');
      add(head,0,hTopY+0.24,-0.03,0.40,0.08,0.40,'#e5bf70');
      add(head,0,hTopY+0.05,0.03,sh.w+0.18,0.065,sh.d+0.16,'#e9bc6d');
    }
  }

  // ---- KOLLAR ----
  const shortSleeve=style===9||(!feminine&&style===8)||(feminine&&style===4);
  const sleeveColor=!feminine&&style===3?CREAM:!feminine&&style===4?'#edf2ee':(style===2&&!feminine)||(style===5&&feminine)?'#242f29':color;
  const forearmColor=shortSleeve?skin:sleeveColor;
  const armX=torsoW/2+0.095;
  const makeArm=s=>[
    part(s*armX,1.15,0.0,feminine?0.17:0.195,0.28,feminine?0.20:0.23,sleeveColor),
    part(s*armX,0.96,0.03,feminine?0.15:0.175,0.22,feminine?0.18:0.21,forearmColor),
    part(s*armX,0.82,0.06,feminine?0.135:0.155,0.14,feminine?0.15:0.17,skin),
    part(s*(armX-0.02),0.84,0.12,0.05,0.058,0.058,skinShadow)
  ];

  // ---- BACAKLAR, ETEK/PANTOLON & AYAKKABILAR ----
  const isSkirt=feminine&&(bottom===0||bottom===2||bottom===5);
  const isShorts=!feminine&&bottom===7;
  if(isSkirt){
    // Etek üst gövdede bel altına sabitlenir (yürürken bacaklar içinden temiz hareket eder)
    const skH=bottom===5?0.42:bottom===2?0.34:0.28;
    const skW=bottom===0?torsoW+0.10:torsoW+0.04;
    add(body,0,0.68-skH/2,0,skW,skH,torsoD+0.08,pants);
    if(bottom===0){
      for(let i=-2;i<=2;i++)add(body,i*0.11,0.68-skH/2,torsoD/2+0.048,0.03,skH,0.022,pantsDark);
    }
  }

  const shoeHex=catalog.shoes.colors[shoe]||INK;
  const makeLeg=s=>{
    const tx=s*(feminine?0.15:0.17);
    const y=seated?0.14:0.095;
    const z=seated?0.41:0.065;
    const upper=isSkirt?skin:pants;
    const lower=(isSkirt||isShorts)?skin:pants;
    const legW=feminine?0.20:0.23;
    const pieces=seated
      ?[part(tx,0.615,0.16,legW,0.215,0.47,upper),part(tx,0.37,0.34,legW-0.01,0.38,0.225,lower)]
      :[part(tx,0.53,0.0,legW,0.42,0.255,upper),part(tx,0.26,0.005,legW-0.01,0.30,0.235,lower)];

    const boot=feminine?[0,5].includes(shoe):[0,2,5,7].includes(shoe);
    const sport=[1,3,6,8].includes(shoe);
    const heel=feminine&&(shoe===0||shoe===7);
    const len=shoe===4||shoe===2&&feminine?0.33:0.39;
    pieces.push(part(tx,y,z,legW+0.025,heel?0.13:0.155,len,shoeHex));
    pieces.push(part(tx,y-0.058,z,legW+0.038,0.044,len+0.018,sport?'#ece8d8':'#1d2320'));
    if(heel)pieces.push(part(tx,y-0.075,z-0.12,0.08,0.08,0.08,'#1b1e1c'));
    if(boot)pieces.push(part(tx,y+0.12,z-0.045,legW+0.012,shoe===5&&feminine?0.29:0.21,0.22,shadeHex(shoeHex,-0.08)));
    if(sport)for(const off of [0.02,0.072])pieces.push(part(tx,y+0.08,z+off,0.12,0.022,0.025,shoe===1?'#7f8c84':WHITE));
    if((!feminine&&(bottom===1||bottom===8))||(feminine&&bottom===4)){
      pieces.push(part(tx+s*0.105,seated?0.57:0.49,seated?0.21:0.065,0.044,0.15,0.16,pantsDark));
    }
    if((!feminine&&bottom===4)||(feminine&&bottom===9)){
      pieces.push(part(tx,seated?0.30:0.20,seated?0.348:0.015,legW+0.005,0.042,0.25,accent));
    }
    return pieces;
  };

  return {
    body,head,eyes,eyelids,brows,mouth,
    left:makeArm(-1),right:makeArm(1),
    footL:makeLeg(-1),footR:makeLeg(1)
  };
}

// ============================================================================
// 16+ ZENGİN CANLI KARAKTER ANİMASYON MOTORU
// (Nefes, göz kırpma, göz bakışı, klavye yazma, mouse, kahve içme, su içme,
//  telefona bakma, saç düzeltme, esneme, düşünme, not alma, etrafa bakınma,
//  yaslanma, kutlama, yürüyüş, koşu)
// ============================================================================
function smoothstep(a,b,x){
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}

export const DESK_ROUTINES=[
  'typing','mouse','drinkCoffee','typing','phone','hairFix','mouse',
  'drinkWater','stretch','thinkChin','typing','readNotes','lookAround',
  'headNod','leanBack','neckRoll'
];

export function characterPose(tSec,{seed=0,mode='idle',deskAction='',forceGesture=''}={}){
  const t=Number(tSec)||0;
  const ph=t+seed*3.17;

  // 1. Canlı nefes alma
  const breath=Math.sin(ph*2.15);
  let rootY=0;
  let bodyY=breath*0.024;
  let bodyRy=Math.sin(ph*0.72)*0.032;
  let bodyRx=0;

  // 2. Doğal göz kırpma (çift kırpmalı)
  const blinkCycle=(t+seed*1.73)%3.9;
  let blink=0;
  if(blinkCycle>3.58&&blinkCycle<3.74){
    blink=Math.sin(((blinkCycle-3.58)/0.16)*Math.PI);
  }else if(seed%3===0&&blinkCycle>3.77&&blinkCycle<3.89){
    blink=Math.sin(((blinkCycle-3.77)/0.12)*Math.PI)*0.9;
  }

  // 3. Canlı sakkadik göz hareketi
  const gazeStep=Math.floor((t+seed*2.1)/1.65);
  const gazeHash=Math.sin(gazeStep*12.9898+seed*78.233)*43758.5453;
  const gFrac=gazeHash-Math.floor(gazeHash);
  let eyeX=(gFrac-0.5)*0.044;
  let eyeY=(Math.sin(gazeStep*4.7+seed)*0.5)*0.018;

  // 4. Varsayılan baş/kol/bacak
  let headRx=Math.sin(ph*1.15)*0.042;
  let headRy=Math.sin(ph*0.64)*0.14;
  let headRz=Math.sin(ph*0.50)*0.048;
  let browsY=breath*0.005;
  let mouthTalk=0;

  let armLRx=-0.05+Math.sin(ph*1.5)*0.055;
  let armLRz=0.06+breath*0.016;
  let armRRx=-0.05-Math.sin(ph*1.5)*0.055;
  let armRRz=-0.06-breath*0.016;
  let legLRx=0,legRRx=0;
  let activeProp=''; // '', 'coffee', 'water', 'phone'
  let hairFix=0;

  const act=forceGesture||deskAction||'';

  if(mode==='walking'||mode==='running'){
    const speed=mode==='running'?11.2:8.4;
    const stride=Math.sin(t*speed+seed);
    const amp=mode==='running'?0.92:0.78;
    rootY=Math.abs(stride)*(mode==='running'?0.16:0.125);
    bodyRy=stride*0.18;
    bodyRx=mode==='running'?0.16:0.09;
    legLRx=stride*amp;
    legRRx=-stride*amp;
    armLRx=-stride*amp*0.95;
    armRRx=stride*amp*0.95;
    armLRz=0.14;
    armRRz=-0.14;
    headRy=Math.sin(t*1.9+seed)*0.11;
    headRx=-bodyRx*0.42;
    eyeX=Math.sin(t*1.2+seed)*0.03;
  }else if(mode==='coffee'){
    // Kahve barında fincan doldurma ve yudumlama
    activeProp='coffee';
    const sip=smoothstep(0.25,0.65,(Math.sin(ph*1.5)+1)/2);
    armRRx=-1.15-sip*0.55;
    armRRz=0.14+sip*0.12;
    armLRx=-0.35;
    headRx=-0.06-sip*0.14;
    headRy=Math.sin(ph*0.8)*0.12;
  }else if(mode==='seated'||mode==='working'||act){
    // Masa başı / önizleme zengin aksiyonları
    const working=mode==='working';
    const effectiveAct=act||(working?(Math.floor((t+seed*2)%16)<10?'fastCode':(Math.floor((t+seed*2)%16)<13?'mouse':'thinkChin')):'typing');

    if(effectiveAct==='typing'||effectiveAct==='fastCode'){
      const rate=effectiveAct==='fastCode'?15.5:9.8;
      const amp=effectiveAct==='fastCode'?0.22:0.15;
      bodyRx=effectiveAct==='fastCode'?0.13+Math.sin(ph*2.0)*0.03:0.07+Math.sin(ph*1.4)*0.025;
      armLRx=-1.02+Math.sin(t*rate+seed)*amp;
      armRRx=-1.02+Math.sin(t*rate+seed+2.3)*amp;
      armLRz=0.18+Math.sin(t*rate*0.5)*0.06;
      armRRz=-0.18-Math.cos(t*rate*0.5)*0.06;
      headRx=0.10+Math.sin(ph*2.1)*0.05;
      headRy=Math.sin(ph*(effectiveAct==='fastCode'?1.7:1.0))*0.18;
      eyeX=Math.sin(t*3.2+seed)*0.04;
      browsY=effectiveAct==='fastCode'?-0.010:0.002;
      mouthTalk=effectiveAct==='fastCode'?Math.max(0,Math.sin(t*6.5+seed))*0.35:0;
    }else if(effectiveAct==='mouse'){
      // Sol el klavyede, sağ el fareyi kaydırıp tıklıyor
      bodyRx=0.06;
      armLRx=-0.95+Math.sin(t*4.2+seed)*0.07;
      armLRz=0.16;
      armRRx=-0.98+Math.sin(t*2.6+seed)*0.09;
      armRRz=-0.26+Math.sin(t*2.1+seed)*0.16;
      headRy=-0.06+Math.sin(t*1.8+seed)*0.15;
      headRx=0.08;
      eyeX=Math.sin(t*2.2+seed)*0.042;
    }else if(effectiveAct==='drinkCoffee'){
      // Masadaki kahveden yudumlama
      activeProp='coffee';
      const cyc=(t%3.6)/3.6;
      const lift=smoothstep(0.08,0.34,cyc)*(1-smoothstep(0.68,0.92,cyc));
      bodyRx=0.04-lift*0.09;
      armLRx=-0.78;armLRz=0.14;
      armRRx=-0.88*(1-lift)+(-1.95)*lift;
      armRRz=-0.14*(1-lift)+(0.26)*lift;
      headRx=0.06*(1-lift)+(-0.22)*lift;
      headRy=-0.08*lift;
      browsY=0.008*lift;
    }else if(effectiveAct==='drinkWater'){
      // Su şişesinden su içme
      activeProp='water';
      const cyc=(t%3.8)/3.8;
      const lift=smoothstep(0.08,0.32,cyc)*(1-smoothstep(0.68,0.92,cyc));
      bodyRx=0.02-lift*0.12;
      armLRx=-0.72;armLRz=0.12;
      armRRx=-0.82*(1-lift)+(-2.10)*lift;
      armRRz=-0.12*(1-lift)+(0.28)*lift;
      headRx=-0.30*lift;
      browsY=0.010*lift;
    }else if(effectiveAct==='phone'){
      // Masa başında telefona bakma & kaydırma
      activeProp='phone';
      bodyRx=-0.08;
      armRRx=-1.42+Math.sin(t*2.2)*0.04;
      armRRz=0.22;
      armLRx=-1.32+Math.sin(t*5.5)*0.08;
      armLRz=-0.20;
      headRx=0.28+Math.sin(t*1.5)*0.04;
      headRy=Math.sin(t*0.9)*0.08;
      eyeY=-0.018;
      browsY=0.008+Math.sin(t*2.4)*0.004;
      mouthTalk=Math.max(0,Math.sin(t*3.2))*0.22;
    }else if(effectiveAct==='hair'||effectiveAct==='hairFix'){
      const p=(t%3.2)/3.2;
      hairFix=smoothstep(0.05,0.26,p)*(1-smoothstep(0.74,0.95,p));
      const stroke=Math.sin(t*6.8)*0.11*hairFix;
      armLRx=mode==='seated'?-0.78:armLRx;
      armRRx=armRRx*(1-hairFix)+(-2.45+stroke)*hairFix;
      armRRz=armRRz*(1-hairFix)+(0.26-stroke*0.45)*hairFix;
      headRz=headRz*(1-hairFix)+(-0.14-stroke*0.25)*hairFix;
      headRy=headRy*(1-hairFix)+(-0.16)*hairFix;
      browsY+=0.011*hairFix;
    }else if(effectiveAct==='stretch'){
      // İki kolu havaya kaldırıp esneme
      const cyc=(t%3.4)/3.4;
      const up=smoothstep(0.08,0.34,cyc)*(1-smoothstep(0.68,0.92,cyc));
      bodyRx=-0.16*up;
      armLRx=-0.7*(1-up)+(-2.75)*up;
      armRRx=-0.7*(1-up)+(-2.75)*up;
      armLRz=0.14+0.32*up;
      armRRz=-0.14-0.32*up;
      headRx=-0.20*up;
      browsY=0.012*up;
    }else if(effectiveAct==='thinkChin'){
      // Düşünme: sağ el çenede, kafa hafif eğik
      bodyRx=0.06;
      armLRx=-0.80;armLRz=0.16;
      armRRx=-1.82+Math.sin(t*1.8)*0.04;
      armRRz=0.30;
      headRz=0.14;
      headRx=0.04+Math.sin(t*1.2)*0.04;
      headRy=0.15;
      eyeY=0.018;
      browsY=-0.010;
    }else if(effectiveAct==='readNotes'){
      // Masa kenarındaki not defterine bakıp yazma
      bodyRx=0.12;bodyRy=-0.14;
      armLRx=-0.88;armLRz=0.12;
      armRRx=-0.96+Math.sin(t*8.5)*0.11;
      armRRz=-0.18+Math.cos(t*4.5)*0.08;
      headRy=-0.32;headRx=0.22;
      eyeX=-0.032;eyeY=-0.014;
    }else if(effectiveAct==='lookAround'){
      // Ofise ve ekip arkadaşlarına göz gezdirme
      bodyRx=-0.04;
      bodyRy=Math.sin(t*1.1)*0.16;
      armLRx=-0.70;armRRx=-0.70;
      headRy=Math.sin(t*1.3)*0.48;
      headRx=-0.03;
      eyeX=Math.sin(t*1.3)*0.042;
    }else if(effectiveAct==='headNod'){
      // Müzik / ritmik baş sallama
      armLRx=-0.92+Math.sin(t*5.5)*0.08;
      armRRx=-0.92+Math.sin(t*5.5+1.6)*0.08;
      headRx=Math.sin(t*5.5)*0.16;
      headRz=Math.sin(t*2.75)*0.10;
      bodyY+=Math.abs(Math.sin(t*5.5))*0.018;
    }else if(effectiveAct==='leanBack'){
      // Sandalyeye yaslanıp ekranı değerlendirme
      bodyRx=-0.18;
      armLRx=-0.55;armLRz=0.22;
      armRRx=-0.55;armRRz=-0.22;
      headRx=0.10;headRy=Math.sin(t*0.9)*0.18;
    }else if(effectiveAct==='neckRoll'){
      // Boyun rahatlatma esnemesi
      armLRx=-0.65;armRRx=-0.65;
      headRz=Math.sin(t*2.1)*0.28;
      headRx=Math.cos(t*2.1)*0.10;
    }else if(effectiveAct==='celebrate'){
      // Kısa başarı kutlaması
      const pump=Math.abs(Math.sin(t*7.5));
      armLRx=-2.25-pump*0.42;armLRz=0.28;
      armRRx=-2.25-pump*0.42;armRRz=-0.28;
      headRx=-0.12;browsY=0.014;mouthTalk=0.5;
    }
  }

  // Canlı önizleme modunda (preview) ara sıra saç düzeltme & selamlama
  if(mode==='preview'&&!forceGesture){
    const gestCycle=(t+seed*4.3)%10.2;
    if(gestCycle>6.2&&gestCycle<9.4){
      const p=(gestCycle-6.2)/3.2;
      hairFix=smoothstep(0.0,0.24,p)*(1-smoothstep(0.72,1.0,p));
      const stroke=Math.sin(t*6.8)*0.11*hairFix;
      armRRx=armRRx*(1-hairFix)+(-2.45+stroke)*hairFix;
      armRRz=armRRz*(1-hairFix)+(0.26-stroke*0.45)*hairFix;
      headRz=headRz*(1-hairFix)+(-0.13-stroke*0.25)*hairFix;
      headRy=headRy*(1-hairFix)+(-0.14)*hairFix;
      browsY+=0.010*hairFix;
    }else if(gestCycle>2.0&&gestCycle<4.0){
      const p=(gestCycle-2.0)/2.0;
      const w=smoothstep(0,0.3,p)*(1-smoothstep(0.7,1,p));
      headRy+=0.15*w;
      armLRx+=-0.30*w;
      browsY+=0.008*w;
    }
  }

  return {
    rootY,bodyY,bodyRx,bodyRy,
    headRx,headRy,headRz,
    eyeX,eyeY,blink,browsY,mouthTalk,
    armLRx,armLRz,armRRx,armRRz,
    legLRx,legRRx,hairFix,activeProp
  };
}

// ============================================================================
// PAYLAŞILAN THREE.JS ARTİKÜLASYONLU KARAKTER RİGİ + ETKİLEŞİMLİ PROPLAR
// (Hem 3B Ofis hem de Ajan Oluşturma Stüdyosu birebir aynı 3B modeli kullanır!)
// ============================================================================
const unitBoxGeo=new THREE.BoxGeometry(1,1,1);
const rigDummy=new THREE.Object3D();

function makeInstanced(boxes,material){
  const mesh=new THREE.InstancedMesh(unitBoxGeo,material,Math.max(1,boxes.length));
  mesh.frustumCulled=false;
  if(!boxes.length){mesh.visible=false;return mesh}
  for(const [i,p] of boxes.entries()){
    rigDummy.position.set(p.x,p.y,p.z);
    rigDummy.scale.set(p.w,p.h,p.d);
    rigDummy.rotation.set(p.rx||0,p.ry||0,p.rz||0);
    rigDummy.updateMatrix();
    mesh.setMatrixAt(i,rigDummy.matrix);
    mesh.setColorAt(i,new THREE.Color(p.color));
  }
  mesh.instanceMatrix.needsUpdate=true;
  if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  mesh.castShadow=false;mesh.receiveShadow=true;
  return mesh;
}

function makePivoted(boxes,material,pivot,parentPivot=[0,0,0]){
  const [px,py,pz]=pivot,[ppx,ppy,ppz]=parentPivot;
  const g=new THREE.Group();
  g.position.set(px-ppx,py-ppy,pz-ppz);
  if(boxes&&boxes.length){
    const local=boxes.map(b=>({...b,x:b.x-px,y:b.y-py,z:b.z-pz}));
    g.add(makeInstanced(local,material));
  }
  return g;
}

function makeHandProps(material){
  // 1. Kahve kupası (el altında durur, kaldırılınca ağza gelir)
  const coffee=makeInstanced([
    part(0,0,0,0.13,0.15,0.13,'#e9ddbe'),
    part(0,0.068,0,0.10,0.02,0.10,'#4f3424'),
    part(0.075,0,0,0.04,0.08,0.03,'#d9caa6')
  ],material);
  coffee.position.set(-0.02,-0.44,0.12);
  coffee.visible=false;

  // 2. Su şişesi (şeffaf-mavi gövde + kapak)
  const water=makeInstanced([
    part(0,0,0,0.11,0.24,0.11,'#7dd3fc'),
    part(0,-0.02,0,0.115,0.07,0.115,'#e0f2fe'),
    part(0,0.145,0,0.065,0.05,0.065,'#0284c7')
  ],material);
  water.position.set(-0.02,-0.44,0.12);
  water.visible=false;

  // 3. Akıllı telefon (koyu kasa + parlak ekran)
  const phone=makeInstanced([
    part(0,0,0,0.12,0.20,0.026,'#18201d'),
    part(0,0,-0.015,0.10,0.17,0.01,'#86efac')
  ],material);
  phone.position.set(-0.08,-0.45,0.12);
  phone.rotation.set(-0.45,0.2,0);
  phone.visible=false;

  return {coffee,water,phone};
}

export function buildCharacterRig(agent,material){
  const group=new THREE.Group();
  const parts=avatarParts(agent,false);
  const seatedModel=avatarParts(agent,true);
  parts.seatL=seatedModel.footL;
  parts.seatR=seatedModel.footR;

  const bodyPivot=makePivoted(parts.body,material,PIVOTS.body);
  const headPivot=makePivoted(parts.head,material,PIVOTS.head,PIVOTS.body);
  const eyesGroup=makePivoted(parts.eyes,material,PIVOTS.eyes,PIVOTS.head);
  const eyelidsGroup=makePivoted(parts.eyelids,material,[0,1.76,0],PIVOTS.head);
  const browsGroup=makePivoted(parts.brows,material,PIVOTS.brows,PIVOTS.head);
  const mouthGroup=makePivoted(parts.mouth,material,[0,1.512,0],PIVOTS.head);
  headPivot.add(eyesGroup,eyelidsGroup,browsGroup,mouthGroup);

  const leftPivot=makePivoted(parts.left,material,PIVOTS.left,PIVOTS.body);
  const rightPivot=makePivoted(parts.right,material,PIVOTS.right,PIVOTS.body);
  const props=makeHandProps(material);
  rightPivot.add(props.coffee,props.water,props.phone);

  bodyPivot.add(headPivot,leftPivot,rightPivot);
  const footLPivot=makePivoted(parts.footL,material,PIVOTS.footL);
  const footRPivot=makePivoted(parts.footR,material,PIVOTS.footR);
  const seatLMesh=makeInstanced(parts.seatL,material);
  const seatRMesh=makeInstanced(parts.seatR,material);
  seatLMesh.visible=false;seatRMesh.visible=false;

  group.add(bodyPivot,footLPivot,footRPivot,seatLMesh,seatRMesh);

  const pieces={
    body:bodyPivot,head:headPivot,eyes:eyesGroup,eyelids:eyelidsGroup,
    brows:browsGroup,mouth:mouthGroup,left:leftPivot,right:rightPivot,
    footL:footLPivot,footR:footRPivot,seatL:seatLMesh,seatR:seatRMesh
  };
  return {group,pieces,parts,props};
}

const lerpVal=(a,b,k)=>a+(b-a)*k;
export function applyRigPose(rig,pose,seated=false,dt=0){
  const p=rig.pieces;
  const smooth=dt>0?Math.min(1,dt*14):1;
  const cur=rig.smooth||(rig.smooth={...pose});
  if(smooth<1){
    for(const key of ['bodyY','bodyRx','bodyRy','headRx','headRy','headRz','eyeX','eyeY','browsY','mouthTalk','armLRx','armLRz','armRRx','armRRz','legLRx','legRRx']){
      cur[key]=lerpVal(cur[key]??pose[key],pose[key],smooth);
    }
    cur.blink=pose.blink;
    cur.activeProp=pose.activeProp;
  }else{
    Object.assign(cur,pose);
  }
  p.body.position.y=PIVOTS.body[1]+cur.bodyY;
  p.body.rotation.set(cur.bodyRx,cur.bodyRy,0);
  p.head.rotation.set(cur.headRx,cur.headRy,cur.headRz);
  p.eyes.position.set(cur.eyeX,cur.eyeY,0);
  p.eyelids.scale.set(1,1+cur.blink*3.6,1);
  p.brows.position.set(0,cur.browsY,0);
  p.mouth.scale.set(1,1+cur.mouthTalk*0.42,1);
  p.left.rotation.set(cur.armLRx,0,cur.armLRz);
  p.right.rotation.set(cur.armRRx,0,cur.armRRz);
  p.footL.visible=!seated;p.footR.visible=!seated;
  p.footL.rotation.set(cur.legLRx,0,0);
  p.footR.rotation.set(cur.legRRx,0,0);
  p.seatL.visible=seated;p.seatR.visible=seated;
  if(rig.props){
    rig.props.coffee.visible=cur.activeProp==='coffee';
    rig.props.water.visible=cur.activeProp==='water';
    rig.props.phone.visible=cur.activeProp==='phone';
  }
}

// ============================================================================
// Z-BUFFER'LI PORTRE VE YEDEK 2B RASTERİZER (GÖZ KAYBOLMASI İMKANSIZ!)
// ============================================================================
const CORNERS=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const FACES=[
  {idx:[0,3,2,1],light:0.80},
  {idx:[4,5,6,7],light:1.00},
  {idx:[0,4,7,3],light:0.84},
  {idx:[1,2,6,5],light:0.92},
  {idx:[3,7,6,2],light:1.10},
  {idx:[0,1,5,4],light:0.70}
];

function rotPoint(x,y,z,rx,ry,rz){
  let nx=x,ny=y,nz=z;
  if(rz){const c=Math.cos(rz),s=Math.sin(rz);const tx=nx*c-ny*s;ny=nx*s+ny*c;nx=tx}
  if(rx){const c=Math.cos(rx),s=Math.sin(rx);const ty=ny*c-nz*s;nz=ny*s+nz*c;ny=ty}
  if(ry){const c=Math.cos(ry),s=Math.sin(ry);const tx=nx*c+nz*s;nz=-nx*s+nz*c;nx=tx}
  return [nx,ny,nz];
}

export function renderCharacterCanvas(canvas,partsObj,angle,{headOnly=false}={}){
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const w=canvas.width,h=canvas.height;
  const scale=h/(headOnly?1.16:2.45),cy=headOnly?1.64:1.06;
  const c=Math.cos(angle),s=Math.sin(angle),pitch=0.12,cp=Math.cos(pitch),sp=Math.sin(pitch);
  ctx.clearRect(0,0,w,h);
  const frame=ctx.createImageData(w,h),rgba=new Uint32Array(frame.data.buffer),depth=new Float32Array(w*h);
  depth.fill(-Infinity);

  function tri(a,b,d,col){
    const x1=b[0]-a[0],y1=b[1]-a[1],x2=d[0]-a[0],y2=d[1]-a[1],area=x1*y2-y1*x2;
    if(area>-0.001)return;
    const minX=Math.max(0,Math.floor(Math.min(a[0],b[0],d[0]))),maxX=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],d[0])));
    const minY=Math.max(0,Math.floor(Math.min(a[1],b[1],d[1]))),maxY=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],d[1])));
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
      const px=x+0.5-a[0],py=y+0.5-a[1],u=(px*y2-py*x2)/area,v=(x1*py-y1*px)/area;
      if(u<0||v<0||u+v>1)continue;
      const z=a[2]+u*(b[2]-a[2])+v*(d[2]-a[2]),i=y*w+x;
      if(z>=depth[i]){depth[i]=z;rgba[i]=col}
    }
  }

  const flat=Array.isArray(partsObj)?partsObj:Object.values(partsObj).flat();
  for(const p of flat){
    if(headOnly&&p.y+p.h/2<1.12)continue;
    const verts=CORNERS.map(([dx,dy,dz])=>{
      let x=dx*p.w/2,y=dy*p.h/2,z=dz*p.d/2;
      if(p.rx||p.ry||p.rz)[x,y,z]=rotPoint(x,y,z,p.rx||0,p.ry||0,p.rz||0);
      x+=p.x;y+=p.y-cy;z+=p.z;
      const vx=x*c-z*s,vz=x*s+z*c;
      return [w/2+vx*scale,h/2-(y*cp-vz*sp)*scale,y*sp+vz*cp];
    });
    const base=parseInt(p.color.slice(1),16);
    for(const f of FACES){
      const ch=n=>Math.min(255,Math.round(n*f.light));
      const col=(255<<24)|(ch(base&255)<<16)|(ch((base>>>8)&255)<<8)|ch(base>>>16);
      const [a,b,d,e]=f.idx.map(k=>verts[k]);
      tri(a,b,d,col);tri(a,d,e,col);
    }
  }
  ctx.putImageData(frame,0,0);
}

// Paylaşımlı tek offscreen Three.js WebGL portre stüdyosu:
// Tüm profil fotoğrafları ve canlı sohbet avatarları 192x192 donanım MSAA + 24-bit Z-buffer ile
// bir kez önbelleğe üretilir; sonrasında sıfır JS/GPU döngüsüyle net ve akıcı oynatılır.
let portraitStage=null;
function ensurePortraitStage(){
  if(portraitStage!==null)return portraitStage;
  try{
    const size=192;
    const off=document.createElement('canvas');
    off.width=off.height=size;
    const renderer=new THREE.WebGLRenderer({canvas:off,alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
    renderer.setPixelRatio(1);
    renderer.setSize(size,size,false);
    renderer.setClearColor(0x000000,0);
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.12;

    const scene=new THREE.Scene();
    const camera=new THREE.PerspectiveCamera(25,1,0.1,20);
    scene.add(new THREE.HemisphereLight('#fff8ee','#7f9685',2.25));
    const key=new THREE.DirectionalLight('#fff3dc',2.15);key.position.set(2.3,4.2,3.8);scene.add(key);
    const rim=new THREE.DirectionalLight('#c9f2a5',0.85);rim.position.set(-2.8,2.4,-2.2);scene.add(rim);

    const mat=new THREE.MeshStandardMaterial({roughness:0.84,metalness:0.04});

    // Çalışma (work) modu için mini 3B dizüstü bilgisayar (2 alternatif kod satırı karesi)
    const laptopGroup=new THREE.Group();
    const laptopBase=makeInstanced([
      part(0,0.92,0.44,0.74,0.06,0.36,'#1f2a23'),
      part(0,0.955,0.42,0.58,0.025,0.22,'#36483b'),
      part(0,1.16,0.60,0.74,0.44,0.05,'#19221d',-0.18),
      part(0,1.16,0.57,0.64,0.34,0.025,'#102118',-0.18)
    ],mat);
    const codeA=makeInstanced([
      part(-0.10,1.23,0.555,0.28,0.04,0.02,'#d2f87c',-0.18),
      part(0.04,1.16,0.555,0.36,0.04,0.02,'#7fd6a4',-0.18),
      part(-0.06,1.09,0.555,0.22,0.04,0.02,'#d2f87c',-0.18)
    ],mat);
    const codeB=makeInstanced([
      part(-0.08,1.23,0.555,0.32,0.04,0.02,'#7fd6a4',-0.18),
      part(0.02,1.16,0.555,0.34,0.04,0.02,'#99b8fa',-0.18),
      part(-0.04,1.09,0.555,0.26,0.04,0.02,'#d2f87c',-0.18)
    ],mat);
    laptopGroup.add(laptopBase,codeA,codeB);
    laptopGroup.visible=false;
    scene.add(laptopGroup);

    portraitStage={off,renderer,scene,camera,mat,laptopGroup,codeA,codeB,rig:null,rigSig:''};
  }catch{
    portraitStage=false;
  }
  return portraitStage;
}

const BASE_PORTRAIT_POSE={
  bodyY:0,bodyRx:0,bodyRy:0,headRx:0,headRy:0,headRz:0,
  eyeX:0,eyeY:0,browsY:0,mouthTalk:0,blink:0,
  armLRx:0,armLRz:0.08,armRRx:0,armRRz:-0.08,legLRx:0,legRRx:0,activeProp:''
};

function renderWebGLPortrait(data,opts={}){
  const st=ensurePortraitStage();
  if(!st)return '';
  const sig=JSON.stringify(data);
  if(st.rigSig!==sig){
    if(st.rig){st.scene.remove(st.rig.group);st.rig.group.traverse(o=>{if(o.isInstancedMesh)o.dispose()})}
    st.rig=buildCharacterRig(data,st.mat);
    st.scene.add(st.rig.group);
    st.rigSig=sig;
  }
  const {
    angle=-0.22,camY=1.54,camZ=3.20,lookY=1.46,
    headRx=0,headRy=0,headRz=0,armLRx=0,armLRz=0.08,armRRx=0,armRRz=-0.08,
    blink=false,laptop=false,codeFrame=0
  }=opts;
  st.rig.group.rotation.set(0,angle,0);
  st.rig.group.position.set(0,0,0);
  applyRigPose(st.rig,{
    ...BASE_PORTRAIT_POSE,
    headRx,headRy,headRz,armLRx,armLRz,armRRx,armRRz,
    blink:blink?1:0
  },false,0);
  st.laptopGroup.visible=Boolean(laptop);
  if(laptop){
    st.laptopGroup.rotation.set(0,angle,0);
    st.codeA.visible=codeFrame%2===0;
    st.codeB.visible=codeFrame%2!==0;
  }
  st.camera.position.set(0,camY,camZ);
  st.camera.lookAt(0,lookY,0);
  st.renderer.render(st.scene,st.camera);
  return st.off.toDataURL('image/png');
}

const portraits=new Map();
export function avatar(agent={}){
  if(typeof document==='undefined'||typeof document.createElement!=='function')return '<span class="avatar voxel-portrait"></span>';
  const data=appearanceOf(agent),key=JSON.stringify(data);
  if(!portraits.has(key)){
    let url=renderWebGLPortrait(data,{angle:-0.24,camY:1.58,camZ:2.95,lookY:1.50,armLRz:0.06,armRRz:-0.06});
    if(!url){
      const hi=document.createElement('canvas');hi.width=hi.height=128;
      renderCharacterCanvas(hi,avatarParts(data),0.26,{headOnly:true});
      const out=document.createElement('canvas');out.width=out.height=64;
      const octx=out.getContext('2d');
      if(octx){octx.imageSmoothingEnabled=true;octx.imageSmoothingQuality='high';octx.drawImage(hi,0,0,64,64)}
      url=out.toDataURL();
    }
    if(portraits.size>=480)portraits.delete(portraits.keys().next().value);
    portraits.set(key,url);
  }
  return '<img class="avatar voxel-portrait" src="'+portraits.get(key)+'" alt="">';
}

function xformBox(box,pivot,rx=0,ry=0,rz=0,dx=0,dy=0,dz=0){
  const [px,py,pz]=pivot;
  const [nx,ny,nz]=rotPoint(box.x-px,box.y-py,box.z-pz,rx,ry,rz);
  return {
    ...box,
    x:px+nx+dx,y:py+ny+dy,z:pz+nz+dz,
    rx:(box.rx||0)+rx,ry:(box.ry||0)+ry,rz:(box.rz||0)+rz
  };
}

function buildPosedPortraitBoxes(data,{headRx=0,headRy=0,headRz=0,armLRx=0,armLRz=0,armRRx=0,armRRz=0,blink=false,laptop=false,codeFrame=0}={}){
  const raw=avatarParts(data,false);
  const hp=PIVOTS.head,lp=PIVOTS.left,rp=PIVOTS.right;
  const out=[];
  for(const b of raw.body||[])out.push(b);
  const headList=[...(raw.head||[]),...(raw.eyes||[]),...(raw.brows||[]),...(raw.mouth||[])];
  for(const b of headList)out.push(xformBox(b,hp,headRx,headRy,headRz));
  for(const b of raw.eyelids||[]){
    const lid=blink?{...b,h:b.h*4.2,y:b.y-0.045}:b;
    out.push(xformBox(lid,hp,headRx,headRy,headRz));
  }
  for(const b of raw.left||[])out.push(xformBox(b,lp,armLRx,0,armLRz));
  for(const b of raw.right||[])out.push(xformBox(b,rp,armRRx,0,armRRz));
  if(laptop){
    out.push(part(0,0.92,0.42,0.72,0.06,0.36,'#1f2a23'));
    out.push(part(0,0.955,0.40,0.58,0.025,0.22,'#36483b'));
    out.push(part(0,1.16,0.58,0.72,0.44,0.05,'#19221d',-0.18));
    out.push(part(0,1.16,0.55,0.62,0.34,0.025,'#112219',-0.18));
    const c1=codeFrame%2===0?'#d2f87c':'#7fd6a4';
    const c2=codeFrame%2===0?'#7fd6a4':'#99b8fa';
    out.push(part(-0.10,1.23,0.535,0.28,0.04,0.02,c1,-0.18));
    out.push(part(0.04,1.16,0.535,0.36,0.04,0.02,c2,-0.18));
    out.push(part(-0.06,1.09,0.535,0.22,0.04,0.02,'#d2f87c',-0.18));
  }
  return out;
}

let scratchPortrait=null;
function renderPortraitFrame(boxes,angle,scaleMul=1.34,cy=1.48){
  if(!scratchPortrait){
    const hi=document.createElement('canvas');hi.width=hi.height=144;
    const hctx=hi.getContext('2d');
    if(!hctx)return '';
    const out=document.createElement('canvas');out.width=out.height=96;
    const octx=out.getContext('2d');
    const frame=hctx.createImageData(144,144);
    scratchPortrait={hi,hctx,out,octx,frame,rgba:new Uint32Array(frame.data.buffer),depth:new Float32Array(144*144)};
  }
  const {hi,hctx,out,octx,frame,rgba,depth}=scratchPortrait;
  const w=144,h=144;
  const scale=h/scaleMul;
  const c=Math.cos(angle),s=Math.sin(angle),pitch=0.14,cp=Math.cos(pitch),sp=Math.sin(pitch);
  rgba.fill(0);
  depth.fill(-Infinity);
  function tri(a,b,d,col){
    const x1=b[0]-a[0],y1=b[1]-a[1],x2=d[0]-a[0],y2=d[1]-a[1],area=x1*y2-y1*x2;
    if(area>-0.001)return;
    const minX=Math.max(0,Math.floor(Math.min(a[0],b[0],d[0]))),maxX=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],d[0])));
    const minY=Math.max(0,Math.floor(Math.min(a[1],b[1],d[1]))),maxY=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],d[1])));
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
      const px=x+0.5-a[0],py=y+0.5-a[1],u=(px*y2-py*x2)/area,v=(x1*py-y1*px)/area;
      if(u<0||v<0||u+v>1)continue;
      const z=a[2]+u*(b[2]-a[2])+v*(d[2]-a[2]),i=y*w+x;
      if(z>=depth[i]){depth[i]=z;rgba[i]=col}
    }
  }
  for(const p of boxes){
    if(p.y+p.h/2<0.68)continue;
    const verts=CORNERS.map(([dx,dy,dz])=>{
      let x=dx*p.w/2,y=dy*p.h/2,z=dz*p.d/2;
      if(p.rx||p.ry||p.rz)[x,y,z]=rotPoint(x,y,z,p.rx||0,p.ry||0,p.rz||0);
      x+=p.x;y+=p.y-cy;z+=p.z;
      const vx=x*c-z*s,vz=x*s+z*c;
      return [w/2+vx*scale,h/2-(y*cp-vz*sp)*scale,y*sp+vz*cp];
    });
    const base=parseInt(p.color.slice(1),16);
    for(const f of FACES){
      const ch=n=>Math.min(255,Math.round(n*f.light));
      const col=(255<<24)|(ch(base&255)<<16)|(ch((base>>>8)&255)<<8)|ch(base>>>16);
      const [a,b,d,e]=f.idx.map(k=>verts[k]);
      tri(a,b,d,col);tri(a,d,e,col);
    }
  }
  hctx.putImageData(frame,0,0);
  if(octx){
    octx.clearRect(0,0,96,96);
    octx.imageSmoothingEnabled=true;
    octx.imageSmoothingQuality='high';
    octx.drawImage(hi,0,0,96,96);
    return out.toDataURL();
  }
  return hi.toDataURL();
}

const livingPortraits=new Map();
// Canlı sohbet avatarı: 'work' (bilgisayar başında kod yazma + göz kırpma), 'wave' (raporda göz kırpma + periyodik el sallama).
export function livingAvatar(agent={},mode='wave'){
  if(typeof document==='undefined'||typeof document.createElement!=='function')return '<span class="living-avatar is-'+mode+'" aria-hidden="true"></span>';
  const data=appearanceOf(agent),key=mode+':'+JSON.stringify(data);
  if(!livingPortraits.has(key)){
    let frames;
    if(mode==='work'){
      const poseSpecs=[
        {headRx:0.12,headRy:-0.05,armLRx:-1.08,armLRz:0.12,armRRx:-0.82,armRRz:-0.12,laptop:true,codeFrame:0},
        {headRx:0.14,headRy:0.05,armLRx:-0.82,armLRz:0.12,armRRx:-1.08,armRRz:-0.12,laptop:true,codeFrame:1},
        {headRx:0.13,armLRx:-0.96,armLRz:0.12,armRRx:-0.96,armRRz:-0.12,blink:true,laptop:true,codeFrame:0}
      ];
      frames=poseSpecs.map(ps=>
        renderWebGLPortrait(data,{...ps,angle:-0.24,camY:1.48,camZ:3.45,lookY:1.34})
        ||renderPortraitFrame(buildPosedPortraitBoxes(data,ps),0.24,1.52,1.38)
      );
    }else{
      const poseSpecs=[
        {headRz:0.02,armLRz:0.08,armRRz:-0.08,angle:-0.22,camY:1.54,camZ:3.18,lookY:1.44,fbAngle:0.22,fbScale:1.46,fbCy:1.46},
        {headRz:0.02,armLRz:0.08,armRRz:-0.08,blink:true,angle:-0.22,camY:1.54,camZ:3.18,lookY:1.44,fbAngle:0.22,fbScale:1.46,fbCy:1.46},
        {headRz:-0.06,armLRz:0.12,armRRx:-0.32,armRRz:2.38,angle:-0.16,camY:1.54,camZ:3.30,lookY:1.45,fbAngle:0.16,fbScale:1.52,fbCy:1.48},
        {headRz:-0.09,armLRz:0.12,armRRx:-0.32,armRRz:2.74,angle:-0.16,camY:1.54,camZ:3.30,lookY:1.45,fbAngle:0.16,fbScale:1.52,fbCy:1.48}
      ];
      frames=poseSpecs.map(ps=>
        renderWebGLPortrait(data,ps)
        ||renderPortraitFrame(buildPosedPortraitBoxes(data,ps),ps.fbAngle,ps.fbScale,ps.fbCy)
      );
    }
    if(livingPortraits.size>=240)livingPortraits.delete(livingPortraits.keys().next().value);
    livingPortraits.set(key,frames);
  }
  const f=livingPortraits.get(key);
  if(mode==='work'){
    return `<span class="avatar living-avatar is-work" aria-hidden="true"><img class="la-f la-w1" src="${f[0]}" alt=""><img class="la-f la-w2" src="${f[1]}" alt=""><img class="la-f la-wb" src="${f[2]}" alt=""></span>`;
  }
  return `<span class="avatar living-avatar is-wave" aria-hidden="true"><img class="la-f la-i" src="${f[0]}" alt=""><img class="la-f la-b" src="${f[1]}" alt=""><img class="la-f la-v1" src="${f[2]}" alt=""><img class="la-f la-v2" src="${f[3]}" alt=""></span>`;
}

// ============================================================================
// GERÇEK THREE.JS WEBGL CANLI STÜDYO ÖNİZLEME (DONANIM Z-BUFFER, SIFIR GÖZ KAYBI)
// ============================================================================
export function createLivePreview(canvas,getConfig){
  let targetAngle=-0.34,curAngle=-0.34,dragging=false,lastX=0,raf=0,disposed=false;
  let cachedSig='',previewMode='preview',forceGesture='',gestureUntil=0;
  const startMs=performance.now();

  let renderer=null,scene=null,camera=null,rig=null,ringMesh=null,shadowMesh=null,mat=null;
  try{
    renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
    renderer.setClearColor(0x000000,0);
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.08;

    scene=new THREE.Scene();
    camera=new THREE.PerspectiveCamera(28,1,0.1,30);
    camera.position.set(0,1.45,5.35);
    camera.lookAt(0,1.02,0);

    const hemi=new THREE.HemisphereLight('#fff5e6','#8ca393',2.15);
    const key=new THREE.DirectionalLight('#fff2db',2.35);key.position.set(3.2,5.5,4.2);
    const rim=new THREE.DirectionalLight('#b5e2d8',0.85);rim.position.set(-3.5,3.0,-3.5);
    scene.add(hemi,key,rim);

    mat=new THREE.MeshStandardMaterial({roughness:0.86,metalness:0.04});

    // Zemin gölgesi ve holografik halka
    const shGeo=new THREE.CircleGeometry(0.72,32);
    const shMat=new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:0.38,depthWrite:false});
    shadowMesh=new THREE.Mesh(shGeo,shMat);shadowMesh.rotation.x=-Math.PI/2;shadowMesh.position.y=0.005;
    const ringGeo=new THREE.RingGeometry(0.64,0.68,48);
    const ringMat=new THREE.MeshBasicMaterial({color:0xd2f87c,transparent:true,opacity:0.35,side:THREE.DoubleSide,depthWrite:false});
    ringMesh=new THREE.Mesh(ringGeo,ringMat);ringMesh.rotation.x=-Math.PI/2;ringMesh.position.y=0.01;
    scene.add(shadowMesh,ringMesh);
  }catch{
    renderer=null;
  }

  function resize(){
    const rect=canvas.parentElement?.getBoundingClientRect();
    const w=Math.max(220,Math.floor(rect?.width||270));
    const h=Math.max(245,Math.floor(rect?.height||275));
    if(renderer){
      const dpr=Math.min(window.devicePixelRatio||1,2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w,h,false);
      canvas.style.width=w+'px';canvas.style.height=h+'px';
      camera.aspect=w/h;camera.updateProjectionMatrix();
    }else if(canvas.width!==w||canvas.height!==h){
      canvas.width=w;canvas.height=h;
    }
  }

  function rebuildRig(state){
    if(rig){
      scene.remove(rig.group);
      rig.group.traverse(o=>{if(o.isInstancedMesh)o.dispose()});
    }
    rig=buildCharacterRig(state,mat);
    scene.add(rig.group);
  }

  function frame(now){
    if(disposed)return;
    resize();
    const cfg=getConfig();
    const sig=JSON.stringify(cfg.state);
    curAngle+=(targetAngle-curAngle)*0.14;
    const tSec=(now-startMs)/1000;
    const gest=forceGesture&&now<gestureUntil?forceGesture:'';
    if(forceGesture&&now>=gestureUntil)forceGesture='';

    const seatedModes=new Set(['seated','typing','mouse','drinkCoffee','drinkWater','phone','stretch','thinkChin']);
    const isSeated=seatedModes.has(previewMode);
    const poseMode=previewMode==='walking'?'walking':isSeated?'seated':'preview';
    const deskAct=isSeated&&previewMode!=='seated'?previewMode:'';
    const pose=characterPose(tSec,{seed:cfg.state.look||0,mode:poseMode,deskAction:deskAct,forceGesture:gest});

    if(renderer){
      if(sig!==cachedSig){cachedSig=sig;rebuildRig(cfg.state)}
      if(rig){
        rig.group.rotation.y=curAngle;
        rig.group.position.y=(isSeated?0.05:0)+(previewMode==='walking'?pose.rootY:0);
        applyRigPose(rig,pose,isSeated);
      }
      if(ringMesh){
        ringMesh.material.color.set(cfg.accent||'#d2f87c');
        ringMesh.material.opacity=0.28+Math.sin(tSec*2.4)*0.09;
      }
      renderer.render(scene,camera);
    }else{
      renderCharacterCanvas(canvas,avatarParts(cfg.state,isSeated),curAngle);
    }
    raf=requestAnimationFrame(frame);
  }

  const onDown=e=>{if(e.button!==0)return;dragging=true;lastX=e.clientX;canvas.setPointerCapture(e.pointerId)};
  const onMove=e=>{if(!dragging)return;const dx=e.clientX-lastX;lastX=e.clientX;targetAngle+=dx*0.015};
  const onUp=()=>{dragging=false};
  canvas.addEventListener('pointerdown',onDown);
  canvas.addEventListener('pointermove',onMove);
  canvas.addEventListener('pointerup',onUp);
  canvas.addEventListener('pointercancel',onUp);
  resize();
  raf=requestAnimationFrame(frame);

  return {
    rotateBy(delta){targetAngle+=delta},
    resetAngle(){targetAngle=-0.34},
    setMode(m){
      if(m==='hair'){previewMode='preview';forceGesture='hair';gestureUntil=performance.now()+3400;return}
      forceGesture='';previewMode=m||'preview';
    },
    dispose(){
      disposed=true;cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown',onDown);
      canvas.removeEventListener('pointermove',onMove);
      canvas.removeEventListener('pointerup',onUp);
      canvas.removeEventListener('pointercancel',onUp);
      if(rig){rig.group.traverse(o=>{if(o.isInstancedMesh)o.dispose()})}
      shadowMesh?.geometry.dispose();shadowMesh?.material.dispose();
      ringMesh?.geometry.dispose();ringMesh?.material.dispose();
      mat?.dispose();renderer?.dispose();
    }
  };
}

export function appearanceEditor(container,agent={}){
  const state=appearanceOf(agent);
  const canvas=document.createElement('canvas');
  container.innerHTML='';container.append(canvas);
  const preview=createLivePreview(canvas,()=>({state,accent:'#d2f87c'}));
  return ()=>{preview.dispose();return {...state,details:{...state.details}}};
}

// Tek paylaşımlı offscreen Three.js WebGLRenderer ile tüm Ajan/Takım kartlarında
// sınırsız sayıda 3B tam boy karakter vitrini (WebGL bağlam sınırı olmadan, hover'da canlı dönüş!)
let sharedStage=null;
const figureSnapCache=new Map();
function ensureSharedStage(){
  if(sharedStage!==null)return sharedStage;
  try{
    const off=document.createElement('canvas');
    off.width=200;off.height=230;
    const renderer=new THREE.WebGLRenderer({canvas:off,alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
    renderer.setPixelRatio(1);
    renderer.setSize(200,230,false);
    renderer.setClearColor(0x000000,0);
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.14;
    const scene=new THREE.Scene();
    const camera=new THREE.PerspectiveCamera(31,200/230,0.1,40);
    camera.position.set(0,1.24,4.25);
    camera.lookAt(0,0.96,0);
    scene.add(new THREE.HemisphereLight('#fff5e6','#6f8472',2.25));
    const key=new THREE.DirectionalLight('#fff2da',2.05);key.position.set(2.4,4.2,3.4);scene.add(key);
    const rim=new THREE.DirectionalLight('#d2f87c',0.95);rim.position.set(-2.6,2.2,-2.4);scene.add(rim);
    const mat=new THREE.MeshStandardMaterial({roughness:0.86,metalness:0.05});
    const sh=new THREE.Mesh(new THREE.CircleGeometry(0.68,28),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:0.36,depthWrite:false}));
    sh.rotation.x=-Math.PI/2;sh.position.y=0.005;
    const ring=new THREE.Mesh(new THREE.RingGeometry(0.58,0.63,40),new THREE.MeshBasicMaterial({color:0xd2f87c,transparent:true,opacity:0.42,side:THREE.DoubleSide,depthWrite:false}));
    ring.rotation.x=-Math.PI/2;ring.position.y=0.012;
    scene.add(sh,ring);
    sharedStage={off,renderer,scene,camera,mat,ring,rig:null,rigSig:''};
  }catch{
    sharedStage=false;
  }
  return sharedStage;
}

function renderSharedFigure(agent,angle=-0.34,tSec=0.4,accent='#d2f87c'){
  const st=ensureSharedStage();
  const state=appearanceOf(agent||{});
  if(!st)return null;
  const sig=JSON.stringify(state);
  if(st.rigSig!==sig){
    if(st.rig){st.scene.remove(st.rig.group);st.rig.group.traverse(o=>{if(o.isInstancedMesh)o.dispose()})}
    st.rig=buildCharacterRig(state,st.mat);
    st.scene.add(st.rig.group);
    st.rigSig=sig;
  }
  st.ring.material.color.set(accent||'#d2f87c');
  const pose=characterPose(tSec,{seed:state.look||0,mode:'preview',deskAction:''});
  st.rig.group.rotation.y=angle;
  st.rig.group.position.y=0;
  applyRigPose(st.rig,pose,false,0.03);
  st.renderer.render(st.scene,st.camera);
  return st.off;
}

function drawFigureToCanvas(canvas,agent,angle=-0.34,tSec=0.4,accent='#d2f87c',useCache=true){
  const w=Number(canvas.dataset.figW)||canvas.clientWidth||120;
  const h=Number(canvas.dataset.figH)||canvas.clientHeight||138;
  const dpr=Math.min(window.devicePixelRatio||1,2);
  const pw=Math.max(60,Math.round(w*dpr)),ph=Math.max(70,Math.round(h*dpr));
  if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph}
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const state=appearanceOf(agent||{});
  const cacheKey=useCache?JSON.stringify([state,accent,angle.toFixed(2)]):'';
  if(cacheKey&&figureSnapCache.has(cacheKey)){
    ctx.clearRect(0,0,pw,ph);
    ctx.drawImage(figureSnapCache.get(cacheKey),0,0,pw,ph);
    return;
  }
  const off=renderSharedFigure(agent,angle,tSec,accent);
  if(off){
    ctx.clearRect(0,0,pw,ph);
    ctx.drawImage(off,0,0,pw,ph);
    if(cacheKey){
      const snap=document.createElement('canvas');
      snap.width=off.width;snap.height=off.height;
      snap.getContext('2d').drawImage(off,0,0);
      if(figureSnapCache.size>80)figureSnapCache.delete(figureSnapCache.keys().next().value);
      figureSnapCache.set(cacheKey,snap);
    }
  }else{
    renderCharacterCanvas(canvas,avatarParts(state,false),angle);
  }
}

export function hydrateFigureStages(rootEl,agentsList=[]){
  if(!rootEl)return;
  const byId=new Map((agentsList||[]).map(a=>[a.id,a]));
  const canvases=[...rootEl.querySelectorAll('canvas[data-figure-agent]')];
  for(const cv of canvases){
    const agent=byId.get(cv.dataset.figureAgent);
    if(!agent)continue;
    const accent=cv.dataset.figureAccent||'#d2f87c';
    const baseAngle=cv.dataset.figureAngle!=null?Number(cv.dataset.figureAngle):-0.34;
    drawFigureToCanvas(cv,agent,baseAngle,0.5,accent,true);
    const hoverHost=cv.closest('[data-figure-hover]')||cv.parentElement;
    if(!hoverHost||hoverHost._figBound)continue;
    hoverHost._figBound=true;
    let raf=0,hovering=false,startT=0;
    const tick=now=>{
      if(!hovering||!cv.isConnected){raf=0;return}
      const sec=(now-startT)/1000;
      const spinAngle=baseAngle+Math.sin(sec*1.55)*0.58;
      drawFigureToCanvas(cv,agent,spinAngle,0.5+sec,accent,false);
      raf=requestAnimationFrame(tick);
    };
    hoverHost.addEventListener('pointerenter',()=>{
      if(hovering)return;
      hovering=true;startT=performance.now();
      if(!raf)raf=requestAnimationFrame(tick);
    });
    hoverHost.addEventListener('pointerleave',()=>{
      hovering=false;
      if(raf){cancelAnimationFrame(raf);raf=0}
      if(cv.isConnected)drawFigureToCanvas(cv,agent,baseAngle,0.5,accent,true);
    });
  }
}

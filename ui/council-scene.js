// Zihin Konseyi 3B Toplantı Odası (Three.js r187 - saf çekirdek modül).
// Designer Vinyl / Pixar-SciFi 3B robot karakterler (katmanlı terzi kıyafetler, iki boğumlu 5 parmaklı
// seramik eller, gömülü yuvarlatılmış Gorilla Glass OLED yüzler, baş üstü 3B marka logo heykelleri),
// gece ufuklu cam rotunda, veri monolitleri, zen bitkiler, karbon-cam konsey masası, açık laptoplar,
// ışıklı akrilik isim plakaları, kupa aksesuarları, sarmal plazma düşünce yayları ve konsensüs finali.
import * as THREE from '../node_modules/three/build/three.module.js';
import {activeTheme, activeThemeId, DEFAULT_THEME, onThemeChange} from './themes.js';

const ENGINE_VISUALS = {
  claude: {
    key: 'claude',
    label: 'Claude',
    role: 'Baş Sistem Mimarı ve Derin Analist',
    color: '#e07a5f',
    hex: 0xe07a5f,
    faceColor: '#fbbf77',
    faceSub: '#ffedd5',
    headColor: 0xf4efe8,
    earOuter: 0xede5da,
    glowHex: 0xf59e0b,
    bodyColor: 0xe6d9c6,
    accentCloth: 0xc96b38,
    accentClothDark: 0x93421a,
    secondaryCloth: 0xd9c8b0,
    sleeveColor: 0xe6d9c6,
    cuffColor: 0xcfbba0,
    pantsColor: 0x26211e,
    handColor: 0xf4efe8,
    metalColor: 0xd8b48e
  },
  codex: {
    key: 'codex',
    label: 'Codex',
    role: 'Algoritma ve Ölçeklenebilirlik Uzmanı',
    color: '#10b981',
    hex: 0x10b981,
    faceColor: '#38e8ff',
    faceSub: '#bae6fd',
    headColor: 0xf1f5f9,
    earOuter: 0xe2e8f0,
    glowHex: 0x38e8ff,
    bodyColor: 0x255c7d,
    accentCloth: 0x193f58,
    accentClothDark: 0x0e2333,
    secondaryCloth: 0x1f4e6b,
    sleeveColor: 0x296588,
    cuffColor: 0x173a50,
    pantsColor: 0x151e26,
    handColor: 0xf1f5f9,
    metalColor: 0xb9d8e8
  },
  gemini: {
    key: 'antigravity',
    label: 'Antigravity',
    role: 'Stratejist ve Yenilikçi Sentez Lideri',
    color: '#38bdf8',
    hex: 0x38bdf8,
    faceColor: '#c084fc',
    faceSub: '#f0abfc',
    headColor: 0xf5f4fc,
    earOuter: 0xe7e3f7,
    glowHex: 0xa855f7,
    bodyColor: 0xedeef7,
    accentCloth: 0x6b32d6,
    accentClothDark: 0x15172a,
    secondaryCloth: 0xdadced,
    sleeveColor: 0xe6e7f4,
    cuffColor: 0x5426b8,
    pantsColor: 0x161826,
    handColor: 0xf5f4fc,
    metalColor: 0xd8c8ff
  },
  opencode: {
    key: 'opencode',
    label: 'OpenCode',
    role: 'Pratik Uygulama ve Güvenlik Denetçisi',
    color: '#c4f135',
    hex: 0xc4f135,
    faceColor: '#a3e635',
    faceSub: '#ecfccb',
    headColor: 0xedf2ef,
    earOuter: 0x212925,
    glowHex: 0xa3e635,
    bodyColor: 0x1b221f,
    accentCloth: 0x27322d,
    accentClothDark: 0x0f1412,
    secondaryCloth: 0x222b27,
    sleeveColor: 0x1d2522,
    cuffColor: 0x131916,
    pantsColor: 0x121614,
    handColor: 0xe8efe9,
    metalColor: 0x93a89d
  }
};

function visualFor(engine) {
  return ENGINE_VISUALS[engine] || ENGINE_VISUALS.claude;
}

/* --- 3B Geometri ve Prosedürel PBR Doku Yardımcıları (Three.js r187) --- */
function drawRoundRect2D(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function createRoundedRectShape(width, height, radius) {
  const s = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width / 2, height / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + width - r, y);
  s.quadraticCurveTo(x + width, y, x + width, y + r);
  s.lineTo(x + width, y + height - r);
  s.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  s.lineTo(x + r, y + height);
  s.quadraticCurveTo(x, y + height, x, y + height - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function createRoundedPlaneGeo(w, h, r) {
  const shape = createRoundedRectShape(w, h, r);
  const geo = new THREE.ShapeGeometry(shape, 18);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + h / 2) / h);
  }
  uv.needsUpdate = true;
  return geo;
}

function createSmoothCapsuleGeo(radius, cylinderHeight, radialSegs = 24, capSegs = 10) {
  const pts = [];
  const halfH = cylinderHeight / 2;
  for (let i = 0; i <= capSegs; i++) {
    const a = -Math.PI / 2 + (i / capSegs) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(0.001, Math.cos(a) * radius), -halfH + Math.sin(a) * radius));
  }
  for (let i = 0; i <= capSegs; i++) {
    const a = (i / capSegs) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(0.001, Math.cos(a) * radius), halfH + Math.sin(a) * radius));
  }
  return new THREE.LatheGeometry(pts, radialSegs);
}

function createSoftGlowTexture(innerHex = '#c4f135', midHex = '#22c55e') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
  g.addColorStop(0.0, '#ffffff');
  g.addColorStop(0.18, innerHex);
  g.addColorStop(0.48, midHex + '66');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCarbonBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#404040';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = alt ? '#8c8c8c' : '#262626';
      ctx.fillRect(x, y, 7, 3);
      ctx.fillStyle = alt ? '#2e2e2e' : '#7a7a7a';
      ctx.fillRect(x, y + 4, 7, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

function createBrushedMetalBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = 105 + Math.floor(Math.random() * 46);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function createFabricBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      const weave = ((x + y) / 4) % 2 === 0;
      ctx.fillStyle = weave ? '#989898' : '#606060';
      ctx.fillRect(x, y, 3, 2);
      ctx.fillStyle = weave ? '#646464' : '#8e8e8e';
      ctx.fillRect(x, y + 2, 3, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function createStudioEnvironmentMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);

  const envCanvas = document.createElement('canvas');
  envCanvas.width = 512;
  envCanvas.height = 256;
  const ctx = envCanvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0.0, '#2a333c');
  bg.addColorStop(0.32, '#1a2028');
  bg.addColorStop(0.55, '#111619');
  bg.addColorStop(0.78, '#0c1211');
  bg.addColorStop(1.0, '#060908');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  const drawSoftLight = (cx, cy, rx, ry, color, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, rx);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawSoftLight(256, 26, 185, 24, '#fffdf7', 1.0);
  drawSoftLight(86, 100, 92, 28, '#93c5fd', 0.62);
  drawSoftLight(426, 100, 92, 28, '#fdba74', 0.58);
  drawSoftLight(256, 122, 130, 20, '#e2e8f0', 0.36);
  drawSoftLight(256, 182, 180, 16, '#84cc16', 0.16);

  ctx.fillStyle = 'rgba(255, 252, 245, 0.22)';
  ctx.fillRect(28, 120, 175, 4);
  ctx.fillRect(309, 120, 175, 4);

  const envTex = new THREE.CanvasTexture(envCanvas);
  envTex.colorSpace = THREE.SRGBColorSpace;

  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(20, 32, 16);
  const domeMat = new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const rt = pmrem.fromScene(envScene, 0.03);
  domeGeo.dispose();
  domeMat.dispose();
  envTex.dispose();
  pmrem.dispose();
  return { texture: rt.texture, renderTarget: rt };
}

function createSkylineVistaTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0.0, '#030807');
  sky.addColorStop(0.45, '#071410');
  sky.addColorStop(0.75, '#0d221b');
  sky.addColorStop(0.92, '#133024');
  sky.addColorStop(1.0, '#060c0a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);

  const aurora = ctx.createRadialGradient(512, 290, 20, 512, 290, 420);
  aurora.addColorStop(0, 'rgba(196, 241, 53, 0.12)');
  aurora.addColorStop(0.5, 'rgba(16, 185, 129, 0.08)');
  aurora.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aurora;
  ctx.fillRect(0, 0, 1024, 512);

  for (let i = 0; i < 160; i++) {
    const sx = (i * 197) % 1024;
    const sy = (i * 73) % 250;
    const sr = i % 4 === 0 ? 1.5 : 0.9;
    ctx.fillStyle = i % 7 === 0 ? 'rgba(196, 241, 53, 0.55)' : 'rgba(220, 255, 240, 0.42)';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  let x = 0;
  let seed = 11;
  while (x < 1024) {
    seed = (seed * 48271) % 2147483647;
    const bw = 20 + (seed % 42);
    const bh = 70 + (seed % 145);
    const by = 435 - bh;

    ctx.fillStyle = '#07110e';
    ctx.fillRect(x, by, bw - 3, bh + 80);

    if (seed % 3 === 0) {
      ctx.fillStyle = seed % 2 === 0 ? 'rgba(196, 241, 53, 0.45)' : 'rgba(56, 189, 248, 0.42)';
      ctx.fillRect(x + 2, by, bw - 7, 2);
    }

    for (let wy = by + 10; wy < 425; wy += 12) {
      for (let wx = x + 4; wx < x + bw - 8; wx += 7) {
        if ((wx * 13 + wy * 7 + seed) % 11 > 7) {
          ctx.fillStyle = (wx + wy) % 5 === 0 ? 'rgba(196, 241, 53, 0.32)' : 'rgba(167, 243, 208, 0.22)';
          ctx.fillRect(wx, wy, 3, 4);
        }
      }
    }
    x += bw;
  }

  const mist = ctx.createLinearGradient(0, 355, 0, 470);
  mist.addColorStop(0, 'rgba(8, 22, 17, 0)');
  mist.addColorStop(0.6, 'rgba(13, 35, 27, 0.72)');
  mist.addColorStop(1, 'rgba(5, 10, 8, 1)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 355, 1024, 157);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512, cy = 512;

  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, 512);
  bg.addColorStop(0, '#162720');
  bg.addColorStop(0.5, '#0c1612');
  bg.addColorStop(1, '#050908');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  const radii = [110, 185, 255, 325, 395, 468];
  radii.forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = idx % 2 === 0 ? 'rgba(196, 241, 53, 0.13)' : 'rgba(52, 211, 153, 0.08)';
    ctx.lineWidth = idx === 2 ? 2.8 : 1.4;
    ctx.stroke();
  });

  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 110, cy + Math.sin(a) * 110);
    ctx.lineTo(cx + Math.cos(a) * 510, cy + Math.sin(a) * 510);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.045)' : 'rgba(196, 241, 53, 0.04)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(196, 241, 53, 0.25)';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 325, cy + Math.sin(a) * 325, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTableTopTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  const cx = 512, cy = 512;

  const grad = ctx.createRadialGradient(cx, cy, 80, cx, cy, 512);
  grad.addColorStop(0, '#071b14');
  grad.addColorStop(0.35, '#0b1613');
  grad.addColorStop(0.82, '#111c18');
  grad.addColorStop(1, '#1d2b25');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  for (let r = 178; r < 504; r += 12) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const major = i % 8 === 0;
    const mid = i % 4 === 0;
    const rIn = major ? 214 : mid ? 228 : 238;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    ctx.lineTo(Math.cos(a) * 254, Math.sin(a) * 254);
    ctx.strokeStyle = major ? 'rgba(196, 241, 53, 0.55)' : mid ? 'rgba(56, 189, 248, 0.30)' : 'rgba(196, 241, 53, 0.14)';
    ctx.lineWidth = major ? 2.6 : 1.2;
    ctx.stroke();
  }
  for (let s = 0; s < 8; s++) {
    const a = (s / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 270, Math.sin(a) * 270);
    ctx.lineTo(Math.cos(a) * 476, Math.sin(a) * 476);
    ctx.strokeStyle = 'rgba(196, 241, 53, 0.09)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();

  [310, 392, 466].forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = idx === 0 ? 'rgba(56, 189, 248, 0.20)' : idx === 1 ? 'rgba(16, 185, 129, 0.14)' : 'rgba(196, 241, 53, 0.34)';
    ctx.lineWidth = idx === 2 ? 2.6 : 1.6;
    ctx.setLineDash(idx === 0 ? [22, 12] : idx === 1 ? [8, 18] : []);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createDynamicWallScreen() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.scale(0.5, 0.5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture, logicalW: 1024, logicalH: 256 };
}

function createHoloRingTexture(colorHexStr) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  const cx = 256, cy = 256;

  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = colorHexStr;

  ctx.lineWidth = 5;
  ctx.setLineDash([28, 16, 8, 16]);
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.arc(cx, cy, 186, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const len = i % 4 === 0 ? 18 : 8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 186, cy + Math.sin(a) * 186);
    ctx.lineTo(cx + Math.cos(a) * (186 + len), cy + Math.sin(a) * (186 + len));
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildExecutiveChair(accentHex) {
  const chair = new THREE.Group();

  const leatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x1c2126,
    roughness: 0.46,
    metalness: 0.08,
    clearcoat: 0.25,
    clearcoatRoughness: 0.42
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0x252b31,
    roughness: 0.58,
    metalness: 0.06
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xbec9cf,
    roughness: 0.18,
    metalness: 0.92
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x161a1e,
    roughness: 0.35,
    metalness: 0.72
  });
  const accentGlowMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.72
  });

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.10, 20), chromeMat);
  hub.position.y = 0.13;
  chair.add(hub);

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.56), chromeMat);
    leg.position.set(Math.cos(a) * 0.28, 0.10, Math.sin(a) * 0.28);
    leg.rotation.y = -a + Math.PI / 2;
    leg.rotation.x = 0.08;
    chair.add(leg);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.042, 14), darkMetalMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.cos(a) * 0.54, 0.048, Math.sin(a) * 0.54);
    chair.add(wheel);
  }

  const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.66, 18), darkMetalMat);
  piston.position.y = 0.46;
  chair.add(piston);

  const pistonCollar = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.012, 8, 22), accentGlowMat);
  pistonCollar.rotation.x = Math.PI / 2;
  pistonCollar.position.y = 0.54;
  chair.add(pistonCollar);

  const seatShape = createRoundedRectShape(0.96, 0.88, 0.22);
  const seatGeo = new THREE.ExtrudeGeometry(seatShape, {
    depth: 0.12, bevelEnabled: true, bevelThickness: 0.036, bevelSize: 0.032, bevelSegments: 4
  });
  seatGeo.rotateX(Math.PI / 2);
  const seat = new THREE.Mesh(seatGeo, leatherMat);
  seat.position.set(0, 0.84, 0.04);
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);

  const backGroup = new THREE.Group();
  backGroup.position.set(0, 1.54, -0.44);
  backGroup.rotation.x = -0.10;

  const backShape = createRoundedRectShape(0.96, 1.18, 0.26);
  const backGeo = new THREE.ExtrudeGeometry(backShape, {
    depth: 0.09, bevelEnabled: true, bevelThickness: 0.042, bevelSize: 0.036, bevelSegments: 5
  });
  backGeo.translate(0, 0, -0.045);
  const backRest = new THREE.Mesh(backGeo, leatherMat);
  backRest.castShadow = true;
  backGroup.add(backRest);

  const innerPadShape = createRoundedRectShape(0.76, 0.94, 0.18);
  const innerPadGeo = new THREE.ExtrudeGeometry(innerPadShape, {
    depth: 0.04, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.02, bevelSegments: 3
  });
  const innerPad = new THREE.Mesh(innerPadGeo, cushionMat);
  innerPad.position.set(0, -0.02, 0.048);
  backGroup.add(innerPad);

  const spine = new THREE.Mesh(createSmoothCapsuleGeo(0.055, 0.96, 14, 6), chromeMat);
  spine.position.set(0, -0.12, -0.10);
  backGroup.add(spine);

  const backStrip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.62, 0.024), accentGlowMat);
  backStrip.position.set(0, 0.02, -0.155);
  backGroup.add(backStrip);

  chair.add(backGroup);

  [-1, 1].forEach(s => {
    const armSupport = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.44, 14), chromeMat);
    armSupport.position.set(s * 0.56, 1.02, -0.02);
    chair.add(armSupport);

    const armPad = new THREE.Mesh(createSmoothCapsuleGeo(0.056, 0.44, 14, 6), leatherMat);
    armPad.rotation.x = Math.PI / 2;
    armPad.scale.set(1.2, 1.0, 0.65);
    armPad.position.set(s * 0.56, 1.24, 0.04);
    armPad.castShadow = true;
    chair.add(armPad);
  });

  return chair;
}

function buildPersonalDeskProps(name, engine, colorStr, accentHex, idx, textures) {
  const group = new THREE.Group();
  const sideSign = idx % 2 === 0 ? 1 : -1;

  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0x3b444b,
    roughness: 0.28,
    metalness: 0.82,
    bumpMap: textures.metalBump,
    bumpScale: 0.004
  });
  const darkChassisMat = new THREE.MeshStandardMaterial({
    color: 0x161a1e,
    roughness: 0.35,
    metalness: 0.55
  });

  // 1. Şık açık metalik laptop
  const laptopGroup = new THREE.Group();
  laptopGroup.position.set(sideSign * 0.46, 1.44, 1.05);
  laptopGroup.rotation.y = -sideSign * 0.24;

  const lpBaseShape = createRoundedRectShape(0.68, 0.46, 0.04);
  const lpBaseGeo = new THREE.ExtrudeGeometry(lpBaseShape, {
    depth: 0.022, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2
  });
  lpBaseGeo.rotateX(Math.PI / 2);
  const lpBase = new THREE.Mesh(lpBaseGeo, aluminumMat);
  lpBase.position.y = 0.024;
  lpBase.castShadow = true;
  laptopGroup.add(lpBase);

  const kbMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.22 });
  const lpKeyboard = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.24), darkChassisMat);
  lpKeyboard.rotation.x = -Math.PI / 2;
  lpKeyboard.position.set(0, 0.032, 0.02);
  laptopGroup.add(lpKeyboard);

  const lpKeyGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.20), kbMat);
  lpKeyGlow.rotation.x = -Math.PI / 2;
  lpKeyGlow.position.set(0, 0.034, 0.02);
  laptopGroup.add(lpKeyGlow);

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.026, 0.22);
  lidPivot.rotation.x = -1.92;

  const lpLidShape = createRoundedRectShape(0.68, 0.44, 0.04);
  const lpLidGeo = new THREE.ExtrudeGeometry(lpLidShape, {
    depth: 0.016, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2
  });
  const lpLid = new THREE.Mesh(lpLidGeo, aluminumMat);
  lpLid.position.set(0, 0.22, -0.008);
  lpLid.castShadow = true;
  lidPivot.add(lpLid);

  const lidDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.032, 20),
    new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.85 })
  );
  lidDot.position.set(0, 0.22, 0.015);
  lidPivot.add(lidDot);

  const scrCanvas = document.createElement('canvas');
  scrCanvas.width = 256;
  scrCanvas.height = 160;
  const sctx = scrCanvas.getContext('2d');
  sctx.fillStyle = '#091117';
  sctx.fillRect(0, 0, 256, 160);
  sctx.fillStyle = colorStr;
  sctx.globalAlpha = 0.85;
  sctx.fillRect(14, 16, 110, 10);
  sctx.globalAlpha = 0.45;
  for (let ln = 0; ln < 6; ln++) {
    sctx.fillRect(14, 38 + ln * 16, 80 + ((ln * 47) % 130), 7);
  }
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  scrTex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: scrTex, transparent: true, opacity: 0.92 });
  const lpScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.61, 0.38), screenMat);
  lpScreen.position.set(0, 0.22, -0.014);
  lpScreen.rotation.y = Math.PI;
  lidPivot.add(lpScreen);

  laptopGroup.add(lidPivot);
  group.add(laptopGroup);

  // 2. Işıklı akrilik masa isim plakası
  const plaqueCanvas = document.createElement('canvas');
  plaqueCanvas.width = 512;
  plaqueCanvas.height = 148;
  const pctx = plaqueCanvas.getContext('2d');

  pctx.fillStyle = '#0e1318';
  drawRoundRect2D(pctx, 8, 8, 496, 132, 26);
  pctx.fill();

  pctx.save();
  pctx.shadowColor = colorStr;
  pctx.shadowBlur = 16;
  pctx.strokeStyle = colorStr;
  pctx.lineWidth = 5;
  drawRoundRect2D(pctx, 10, 10, 492, 128, 24);
  pctx.stroke();
  pctx.restore();

  pctx.save();
  pctx.translate(78, 74);
  pctx.strokeStyle = colorStr;
  pctx.fillStyle = colorStr;
  pctx.shadowColor = colorStr;
  pctx.shadowBlur = 14;
  pctx.lineWidth = 6;
  pctx.lineCap = 'round';
  pctx.lineJoin = 'round';

  if (engine === 'claude') {
    for (let r = 0; r < 10; r++) {
      const a = (r / 10) * Math.PI * 2;
      pctx.beginPath();
      pctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9);
      pctx.lineTo(Math.cos(a) * 28, Math.sin(a) * 28);
      pctx.stroke();
    }
    pctx.beginPath();
    pctx.arc(0, 0, 7, 0, Math.PI * 2);
    pctx.fill();
  } else if (engine === 'codex') {
    pctx.font = 'bold 42px "Cascadia Code", "JetBrains Mono", monospace';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'middle';
    pctx.fillText('</>', 0, 2);
  } else if (engine === 'gemini') {
    pctx.beginPath();
    pctx.arc(0, 0, 15, 0, Math.PI * 2);
    pctx.stroke();
    pctx.beginPath();
    pctx.ellipse(0, 0, 32, 11, -0.42, 0, Math.PI * 2);
    pctx.stroke();
  } else {
    pctx.beginPath();
    pctx.moveTo(0, -26); pctx.lineTo(24, -12); pctx.lineTo(24, 14);
    pctx.lineTo(0, 27); pctx.lineTo(-24, 14); pctx.lineTo(-24, -12);
    pctx.closePath();
    pctx.stroke();
    pctx.beginPath();
    pctx.moveTo(-24, -12); pctx.lineTo(0, 1); pctx.lineTo(24, -12);
    pctx.moveTo(0, 1); pctx.lineTo(0, 27);
    pctx.stroke();
  }
  pctx.restore();

  const shortName = String(name || '').replace(/\s+Code$/i, '').slice(0, 15);
  pctx.font = '700 44px Inter, "Segoe UI", sans-serif';
  pctx.fillStyle = '#f8fafc';
  pctx.textAlign = 'left';
  pctx.textBaseline = 'middle';
  pctx.fillText(shortName, 134, 76);

  const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
  plaqueTex.colorSpace = THREE.SRGBColorSpace;

  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(-sideSign * 0.20, 1.56, 1.48);
  plaqueGroup.rotation.x = -0.14;

  const plaqueBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 0.25, 0.036),
    new THREE.MeshPhysicalMaterial({ color: 0x0f1519, roughness: 0.18, metalness: 0.65, clearcoat: 0.9 })
  );
  plaqueBody.castShadow = true;
  plaqueGroup.add(plaqueBody);

  const sideWingMat = new THREE.MeshBasicMaterial({ map: plaqueTex, transparent: true, opacity: 0.96 });
  const plaqueFront = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.235), sideWingMat);
  plaqueFront.position.z = 0.020;
  plaqueGroup.add(plaqueFront);

  const plaqueBack = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.235), sideWingMat);
  plaqueBack.position.z = -0.020;
  plaqueBack.rotation.y = Math.PI;
  plaqueGroup.add(plaqueBack);

  const plaqueGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.12),
    new THREE.MeshBasicMaterial({
      color: accentHex, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false
    })
  );
  plaqueGlow.rotation.x = -Math.PI / 2;
  plaqueGlow.position.set(0, -0.115, 0.02);
  plaqueGroup.add(plaqueGlow);
  group.add(plaqueGroup);

  // 3. Masaüstü seramik kupa
  const mugX = -sideSign * 0.72;
  const mugZ = 0.98;
  const mugMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b2024, roughness: 0.35, metalness: 0.15, clearcoat: 0.45
  });
  const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.145, 22), mugMat);
  mugBody.position.set(mugX, 1.515, mugZ);
  mugBody.castShadow = true;
  group.add(mugBody);

  const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.011, 10, 20, Math.PI), mugMat);
  mugHandle.position.set(mugX - sideSign * 0.064, 1.515, mugZ);
  mugHandle.rotation.z = sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;
  group.add(mugHandle);

  const coffeeTop = new THREE.Mesh(
    new THREE.CircleGeometry(0.056, 18),
    new THREE.MeshStandardMaterial({ color: 0x2c1810, roughness: 0.15, metalness: 0.1 })
  );
  coffeeTop.rotation.x = -Math.PI / 2;
  coffeeTop.position.set(mugX, 1.582, mugZ);
  group.add(coffeeTop);

  return { group, screenMat, sideWingMat, kbMat, screen: lpScreen };
}

function createAgentFaceDisplay(colorStr) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 340;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture, baseColor: colorStr, blinkPhase: Math.random() * 6 };
}

function updateAgentFaceCanvas(agent, t, lookX, speakingId) {
  const f = agent.face;
  const ctx = f.ctx;
  const w = f.canvas.width;
  const h = f.canvas.height;
  const vis = visualFor(agent.engine);

  const isSpeaking = speakingId === agent.id;
  const someoneElseSpeaking = Boolean(speakingId && !isSpeaking);
  const state = agent.state;

  let activeColor = vis.faceColor;
  let subHighlight = vis.faceSub;
  if (state === 'objecting') {
    activeColor = '#fb7185';
    subHighlight = '#ffe4e6';
  } else if (state === 'failed') {
    activeColor = '#ef4444';
    subHighlight = '#fecaca';
  } else if (state === 'approved' && agent.engine === 'claude') {
    activeColor = '#fcd34d';
  }

  ctx.fillStyle = '#040609';
  ctx.fillRect(0, 0, w, h);

  const auraIntensity = isSpeaking ? '3c' : state === 'approved' ? '36' : state === 'objecting' ? '38' : '22';
  const bgGrad = ctx.createRadialGradient(w / 2, h * 0.48, 12, w / 2, h * 0.48, 248);
  bgGrad.addColorStop(0, activeColor + auraIntensity);
  bgGrad.addColorStop(0.58, activeColor + '0f');
  bgGrad.addColorStop(1, 'rgba(4,6,9,0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  for (let sy = 0; sy < h; sy += 6) ctx.fillRect(0, sy, w, 2);

  const blinkCycle = (t + f.blinkPhase) % 3.9;
  let eyeOpen = 1.0;
  if (state !== 'objecting' && state !== 'approved' && state !== 'failed') {
    if (blinkCycle > 3.72 && blinkCycle <= 3.81) {
      eyeOpen = Math.max(0.08, 1 - (blinkCycle - 3.72) / 0.09);
    } else if (blinkCycle > 3.81 && blinkCycle <= 3.90) {
      eyeOpen = Math.max(0.08, (blinkCycle - 3.81) / 0.09);
    }
  }

  let gazeX = Math.max(-36, Math.min(36, lookX * 44));
  let gazeY = 0;
  if (state === 'thinking') {
    gazeX += Math.sin(t * 1.15 + f.blinkPhase) * 18;
    gazeY = -14 + Math.cos(t * 0.9) * 5;
  } else if (isSpeaking) {
    gazeY = Math.sin(t * 6.2) * 3.5;
  }

  const leftX = w * 0.335 + gazeX;
  const rightX = w * 0.665 + gazeX;
  const eyeY = h * 0.46 + gazeY;
  const mouthX = w * 0.5 + gazeX * 0.42;
  const mouthY = h * 0.765;

  const drawCheekBlush = (alpha = 0.24, color = activeColor) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 22;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.ellipse(leftX - 42, eyeY + 46, 26, 11, -0.08, 0, Math.PI * 2);
    ctx.ellipse(rightX + 42, eyeY + 46, 26, 11, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawEyebrows = mode => {
    ctx.save();
    ctx.strokeStyle = activeColor;
    ctx.shadowColor = activeColor;
    ctx.shadowBlur = 18;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';

    if (mode === 'objecting') {
      ctx.beginPath();
      ctx.moveTo(leftX - 44, eyeY - 76);
      ctx.quadraticCurveTo(leftX - 2, eyeY - 62, leftX + 34, eyeY - 46);
      ctx.moveTo(rightX + 44, eyeY - 76);
      ctx.quadraticCurveTo(rightX + 2, eyeY - 62, rightX - 34, eyeY - 46);
      ctx.stroke();
    } else if (mode === 'thinking') {
      ctx.beginPath();
      ctx.moveTo(leftX - 36, eyeY - 64);
      ctx.quadraticCurveTo(leftX, eyeY - 78, leftX + 34, eyeY - 66);
      ctx.moveTo(rightX - 34, eyeY - 58);
      ctx.quadraticCurveTo(rightX, eyeY - 64, rightX + 36, eyeY - 54);
      ctx.stroke();
    } else if (mode === 'speaking') {
      const lift = Math.abs(Math.sin(t * 5.2)) * 7;
      ctx.beginPath();
      ctx.moveTo(leftX - 34, eyeY - 68 - lift);
      ctx.quadraticCurveTo(leftX, eyeY - 82 - lift, leftX + 32, eyeY - 68 - lift);
      ctx.moveTo(rightX - 32, eyeY - 68 - lift);
      ctx.quadraticCurveTo(rightX, eyeY - 82 - lift, rightX + 34, eyeY - 68 - lift);
      ctx.stroke();
    } else if (mode === 'listening') {
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(leftX - 30, eyeY - 68);
      ctx.quadraticCurveTo(leftX, eyeY - 78, leftX + 28, eyeY - 68);
      ctx.moveTo(rightX - 28, eyeY - 68);
      ctx.quadraticCurveTo(rightX, eyeY - 78, rightX + 30, eyeY - 68);
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawExpressiveEye = (ex, ey, isLeft, opts = {}) => {
    const ew = opts.w || (agent.engine === 'opencode' ? 58 : 60);
    const eh = Math.max(10, (opts.h || 84) * eyeOpen);
    const rad = opts.r || (agent.engine === 'opencode' ? 18 : 29);

    ctx.save();
    ctx.translate(ex, ey);
    if (opts.tilt) ctx.rotate(isLeft ? opts.tilt : -opts.tilt);

    ctx.shadowColor = activeColor;
    ctx.shadowBlur = 30;
    ctx.fillStyle = activeColor;
    drawRoundRect2D(ctx, -ew / 2, -eh / 2, ew, eh, Math.min(rad, eh / 2));
    ctx.fill();

    if (eyeOpen > 0.35) {
      ctx.shadowBlur = 0;
      const innerGrad = ctx.createLinearGradient(0, -eh / 2, 0, eh / 2);
      innerGrad.addColorStop(0, subHighlight);
      innerGrad.addColorStop(0.55, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = innerGrad;
      drawRoundRect2D(ctx, -ew / 2 + 4, -eh / 2 + 4, ew - 8, eh - 8, Math.max(6, Math.min(rad - 4, (eh - 8) / 2)));
      ctx.fill();

      ctx.globalAlpha = 0.94;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(-ew * 0.17, -eh * 0.21, 10.5, 8.5, -0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.arc(ew * 0.17, eh * 0.17, 4.4, 0, Math.PI * 2);
      ctx.fill();

      if (agent.engine === 'gemini') {
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        const sx = ew * 0.14, sy = -eh * 0.18, sr = 6.5;
        ctx.moveTo(sx, sy - sr);
        ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
        ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (opts.smileCut && eyeOpen > 0.45) {
      ctx.fillStyle = '#040609';
      ctx.beginPath();
      ctx.arc(0, eh * 0.62, ew * 0.66, Math.PI * 1.15, Math.PI * 1.85);
      ctx.fill();
    }
    ctx.restore();
  };

  const drawCornerSignatureHUD = () => {
    ctx.save();
    ctx.globalAlpha = isSpeaking || state === 'thinking' ? 0.58 : 0.24;
    ctx.fillStyle = activeColor;
    ctx.strokeStyle = activeColor;
    ctx.font = '700 20px "Cascadia Code", "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    if (agent.engine === 'codex') {
      ctx.fillText('</>', w - 26, 20);
    } else if (agent.engine === 'opencode') {
      ctx.fillText('>_', w - 26, 20);
    } else if (agent.engine === 'gemini') {
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(w - 40, 32, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(w - 40, 32, 16, 5.5, -0.4, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.lineWidth = 2.4;
      for (let r = 0; r < 8; r++) {
        const a = (r / 8) * Math.PI * 2 + t * 0.8;
        ctx.beginPath();
        ctx.moveTo(w - 38 + Math.cos(a) * 4, 32 + Math.sin(a) * 4);
        ctx.lineTo(w - 38 + Math.cos(a) * 11, 32 + Math.sin(a) * 11);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  ctx.save();
  ctx.shadowColor = activeColor;
  ctx.shadowBlur = 28;
  ctx.fillStyle = activeColor;
  ctx.strokeStyle = activeColor;

  if (state === 'failed') {
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    [leftX, rightX].forEach(ex => {
      ctx.beginPath();
      ctx.moveTo(ex - 26, eyeY - 26); ctx.lineTo(ex + 26, eyeY + 26);
      ctx.moveTo(ex + 26, eyeY - 26); ctx.lineTo(ex - 26, eyeY + 26);
      ctx.stroke();
    });
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(mouthX - 28, mouthY);
    ctx.lineTo(mouthX + 28, mouthY);
    ctx.stroke();
  } else if (state === 'approved') {
    drawCheekBlush(0.36);
    ctx.lineWidth = 17;
    ctx.lineCap = 'round';
    [leftX, rightX].forEach(ex => {
      ctx.beginPath();
      ctx.arc(ex, eyeY + 14, 38, Math.PI * 1.14, Math.PI * 1.86);
      ctx.stroke();
    });

    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(mouthX, mouthY - 14, 38, Math.PI * 0.16, Math.PI * 0.84);
    ctx.stroke();

    const tw = 0.7 + 0.3 * Math.sin(t * 7);
    [[w * 0.16, h * 0.28], [w * 0.84, h * 0.30]].forEach(([sx, sy]) => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(tw, tw);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.quadraticCurveTo(0, 0, 11, 0);
      ctx.quadraticCurveTo(0, 0, 0, 11); ctx.quadraticCurveTo(0, 0, -11, 0);
      ctx.quadraticCurveTo(0, 0, 0, -11);
      ctx.fill();
      ctx.restore();
    });
  } else if (state === 'objecting') {
    drawExpressiveEye(leftX, eyeY + 2, true, { w: 62, h: 66, r: 18, tilt: 0.22 });
    drawExpressiveEye(rightX, eyeY + 2, false, { w: 62, h: 66, r: 18, tilt: 0.22 });
    drawEyebrows('objecting');

    const exPulse = 0.75 + 0.25 * Math.sin(t * 12);
    ctx.save();
    ctx.globalAlpha = exPulse;
    ctx.font = '800 36px Inter, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', w - 42, 74);
    ctx.restore();
  } else if (state === 'thinking') {
    drawExpressiveEye(leftX, eyeY - 2, true, { w: 60, h: 68, r: 24 });
    drawExpressiveEye(rightX, eyeY - 2, false, { w: 60, h: 74, r: 24 });
    drawEyebrows('thinking');

    ctx.lineWidth = 8.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mouthX - 24, mouthY + 2);
    ctx.quadraticCurveTo(mouthX - 6, mouthY - 8, mouthX + 12, mouthY + 1);
    ctx.quadraticCurveTo(mouthX + 22, mouthY + 5, mouthX + 30, mouthY - 2);
    ctx.stroke();

    for (let d = 0; d < 3; d++) {
      const p = 0.28 + 0.72 * Math.max(0, Math.sin(t * 5.8 - d * 0.85));
      ctx.globalAlpha = p;
      ctx.beginPath();
      ctx.arc(38 + d * 18, 32 - d * 2, 4.5 + p * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (isSpeaking) {
    drawCheekBlush(0.28);
    drawExpressiveEye(leftX, eyeY - 6, true, { w: 62, h: 86, smileCut: true });
    drawExpressiveEye(rightX, eyeY - 6, false, { w: 62, h: 86, smileCut: true });
    drawEyebrows('speaking');
  } else {
    if (agent.engine === 'claude' && !someoneElseSpeaking) {
      drawCheekBlush(0.26);
      ctx.lineWidth = 16;
      ctx.lineCap = 'round';
      [leftX, rightX].forEach(ex => {
        ctx.beginPath();
        ctx.arc(ex, eyeY + 12, 36, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      });
    } else {
      drawCheekBlush(0.16);
      drawExpressiveEye(leftX, eyeY - 6, true, { w: 58, h: 82, smileCut: someoneElseSpeaking });
      drawExpressiveEye(rightX, eyeY - 6, false, { w: 58, h: 82, smileCut: someoneElseSpeaking });
      if (someoneElseSpeaking) drawEyebrows('listening');
    }

    ctx.lineWidth = 9.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(mouthX, mouthY - 16, 26, Math.PI * 0.22, Math.PI * 0.78);
    ctx.stroke();
  }

  if (isSpeaking || state === 'objecting') {
    const bars = 9;
    const barW = 10;
    const gap = 8;
    const totalW = bars * barW + (bars - 1) * gap;
    const startX = mouthX - totalW / 2;
    const speed = state === 'objecting' ? 18 : 13.5;

    for (let b = 0; b < bars; b++) {
      const distCenter = 1 - Math.abs(b - (bars - 1) / 2) / ((bars - 1) / 2);
      const wave = 0.24 + 0.76 * Math.abs(Math.sin(t * speed + b * 0.85) * Math.cos(t * 4.3 - b * 0.4));
      const amp = wave * (14 + distCenter * 38);
      drawRoundRect2D(ctx, startX + b * (barW + gap), mouthY - amp / 2, barW, amp, 5);
      ctx.fill();
    }
  }

  ctx.restore();
  drawCornerSignatureHUD();

  ctx.save();
  const glassGrad = ctx.createLinearGradient(0, 0, w * 0.65, h * 0.55);
  glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  glassGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.03)');
  glassGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.72, 0);
  ctx.quadraticCurveTo(w * 0.32, h * 0.28, 0, h * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  f.texture.needsUpdate = true;
}

function createEngine3DLogoModel(engine, hexColor) {
  const g = new THREE.Group();
  const brightMat = new THREE.MeshPhysicalMaterial({
    color: hexColor,
    emissive: hexColor,
    emissiveIntensity: 0.78,
    roughness: 0.12,
    metalness: 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xecf5f1,
    roughness: 0.12,
    metalness: 0.95
  });

  if (engine === 'claude') {
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.075, 24), brightMat);
    hub.rotation.x = Math.PI / 2;
    g.add(hub);

    const rayShape = new THREE.Shape();
    rayShape.moveTo(-0.024, 0);
    rayShape.lineTo(-0.011, 0.25);
    rayShape.quadraticCurveTo(0, 0.28, 0.011, 0.25);
    rayShape.lineTo(0.024, 0);
    rayShape.closePath();

    const rayGeo = new THREE.ExtrudeGeometry(rayShape, {
      depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 3
    });
    rayGeo.translate(0, 0, -0.02);

    for (let i = 0; i < 12; i++) {
      const ray = new THREE.Mesh(rayGeo, brightMat);
      ray.rotation.z = (i / 12) * Math.PI * 2;
      ray.scale.set(1, i % 2 === 0 ? 1.0 : 0.72, 1);
      g.add(ray);
    }

    const gimbal1 = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.014, 12, 56), chromeMat);
    gimbal1.rotation.x = 0.25;
    g.add(gimbal1);

    const gimbal2 = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.009, 10, 56), brightMat);
    gimbal2.rotation.y = 0.55;
    g.add(gimbal2);
  } else if (engine === 'codex') {
    const loopShape = createRoundedRectShape(0.145, 0.29, 0.072);
    const hole = createRoundedRectShape(0.084, 0.22, 0.042);
    loopShape.holes.push(hole);
    const loopGeo = new THREE.ExtrudeGeometry(loopShape, {
      depth: 0.036, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.007, bevelSegments: 3
    });
    loopGeo.translate(0, 0, -0.018);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const petal = new THREE.Mesh(loopGeo, brightMat);
      petal.position.set(Math.cos(a) * 0.115, Math.sin(a) * 0.115, i % 2 === 0 ? 0.01 : -0.01);
      petal.rotation.z = a + Math.PI / 6;
      g.add(petal);
    }

    const coreHex = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.065, 6), chromeMat);
    coreHex.rotation.x = Math.PI / 2;
    g.add(coreHex);

    const outerHexRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.01, 8, 6), chromeMat);
    g.add(outerHexRing);
  } else if (engine === 'gemini') {
    const star = new THREE.Shape();
    const rOut = 0.29, rIn = 0.056;
    star.moveTo(0, rOut);
    star.quadraticCurveTo(rIn, rIn, rOut, 0);
    star.quadraticCurveTo(rIn, -rIn, 0, -rOut);
    star.quadraticCurveTo(-rIn, -rIn, -rOut, 0);
    star.quadraticCurveTo(-rIn, rIn, 0, rOut);

    const starGeo = new THREE.ExtrudeGeometry(star, {
      depth: 0.048, bevelEnabled: true, bevelThickness: 0.024, bevelSize: 0.016, bevelSegments: 4
    });
    starGeo.translate(0, 0, -0.024);
    g.add(new THREE.Mesh(starGeo, brightMat));

    const orbit1 = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.016, 12, 56), chromeMat);
    orbit1.rotation.set(Math.PI / 2.6, Math.PI / 5, 0);
    g.add(orbit1);

    const orbit2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.012, 10, 48),
      new THREE.MeshBasicMaterial({ color: 0xbae6fd })
    );
    orbit2.rotation.set(-Math.PI / 2.8, -Math.PI / 4, 0);
    g.add(orbit2);

    [-1, 1].forEach(s => {
      const moon = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 12), brightMat);
      moon.position.set(s * 0.31, s * 0.14, 0.08);
      g.add(moon);
    });
  } else {
    const extrudeCfg = { depth: 0.044, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.007, bevelSegments: 3 };
    const leftBr = new THREE.Shape();
    leftBr.moveTo(-0.08, 0.14);
    leftBr.lineTo(-0.25, 0);
    leftBr.lineTo(-0.08, -0.14);
    leftBr.lineTo(-0.035, -0.095);
    leftBr.lineTo(-0.16, 0);
    leftBr.lineTo(-0.035, 0.095);
    leftBr.closePath();

    const leftGeo = new THREE.ExtrudeGeometry(leftBr, extrudeCfg);
    const leftMesh = new THREE.Mesh(leftGeo, brightMat);
    leftMesh.position.z = -0.022;
    g.add(leftMesh);

    const rightMesh = new THREE.Mesh(leftGeo, brightMat);
    rightMesh.rotation.y = Math.PI;
    rightMesh.position.z = 0.022;
    g.add(rightMesh);

    const slash = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.33, 0.056), chromeMat);
    slash.rotation.z = -0.34;
    g.add(slash);

    const cyberPrism = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 0),
      new THREE.MeshBasicMaterial({ color: hexColor, wireframe: true, transparent: true, opacity: 0.34 })
    );
    cyberPrism.scale.set(1.25, 0.88, 0.72);
    g.add(cyberPrism);
  }
  return g;
}

function buildBespokeAgentFigure(engine, textures) {
  const figureGroup = new THREE.Group();
  const st = visualFor(engine);
  const accentHex = st.glowHex;

  const headCeramicMat = new THREE.MeshPhysicalMaterial({
    color: st.headColor, roughness: 0.28, metalness: 0.04, clearcoat: 0.42, clearcoatRoughness: 0.28
  });
  const earShellMat = new THREE.MeshPhysicalMaterial({
    color: st.earOuter, roughness: 0.30, metalness: 0.08, clearcoat: 0.38, clearcoatRoughness: 0.30
  });
  const handCeramicMat = new THREE.MeshPhysicalMaterial({
    color: st.handColor, roughness: 0.24, metalness: 0.06, clearcoat: 0.48, clearcoatRoughness: 0.22
  });
  const fabricMainMat = new THREE.MeshStandardMaterial({
    color: st.bodyColor, roughness: 0.84, metalness: 0.03, bumpMap: textures.fabricBump, bumpScale: 0.013
  });
  const fabricAccentMat = new THREE.MeshStandardMaterial({
    color: st.accentCloth, roughness: 0.78, metalness: 0.04, bumpMap: textures.fabricBump, bumpScale: 0.015
  });
  const fabricSecondaryMat = new THREE.MeshStandardMaterial({
    color: st.secondaryCloth, roughness: 0.82, metalness: 0.04, bumpMap: textures.fabricBump, bumpScale: 0.012
  });
  const fabricDarkMat = new THREE.MeshStandardMaterial({
    color: st.accentClothDark, roughness: 0.78, metalness: 0.08
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: st.pantsColor, roughness: 0.86, metalness: 0.05, bumpMap: textures.fabricBump, bumpScale: 0.010
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: st.sleeveColor, roughness: 0.82, metalness: 0.04, bumpMap: textures.fabricBump, bumpScale: 0.012
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: st.cuffColor, roughness: 0.76, metalness: 0.06, bumpMap: textures.fabricBump, bumpScale: 0.014
  });
  const neckJointMat = new THREE.MeshStandardMaterial({
    color: 0x171c21, roughness: 0.34, metalness: 0.72
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: st.metalColor, roughness: 0.20, metalness: 0.88
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: accentHex, emissive: accentHex, emissiveIntensity: 1.4, roughness: 0.16, metalness: 0.15
  });

  const floatingParts = [];

  // 0. Oturan alt gövde, kemer ve diz geçişi
  const lowerGroup = new THREE.Group();
  const hipBase = new THREE.Mesh(createSmoothCapsuleGeo(0.30, 0.24, 24, 8), pantsMat);
  hipBase.rotation.z = Math.PI / 2;
  hipBase.position.set(0, 0.05, -0.02);
  lowerGroup.add(hipBase);

  const waistBelt = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.036, 12, 32), fabricDarkMat);
  waistBelt.rotation.x = Math.PI / 2;
  waistBelt.scale.set(1.08, 0.86, 1.0);
  waistBelt.position.set(0, 0.14, 0.0);
  lowerGroup.add(waistBelt);

  [-1, 1].forEach(s => {
    const thigh = new THREE.Mesh(createSmoothCapsuleGeo(0.132, 0.36, 20, 8), pantsMat);
    thigh.rotation.x = Math.PI / 2.10;
    thigh.position.set(s * 0.21, 0.02, 0.25);
    thigh.castShadow = true;
    lowerGroup.add(thigh);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 14), fabricDarkMat);
    kneePad.scale.set(1.0, 0.88, 0.92);
    kneePad.position.set(s * 0.21, -0.01, 0.45);
    lowerGroup.add(kneePad);
  });
  figureGroup.add(lowerGroup);

  // 1. Terzi işçiliği katmanlı gövde
  const torsoGroup = new THREE.Group();
  const torsoPts = [
    new THREE.Vector2(0.34, 0.06),
    new THREE.Vector2(0.37, 0.18),
    new THREE.Vector2(0.385, 0.38),
    new THREE.Vector2(0.425, 0.66),
    new THREE.Vector2(0.435, 0.86),
    new THREE.Vector2(0.38, 0.98),
    new THREE.Vector2(0.26, 1.05),
    new THREE.Vector2(0.15, 1.09)
  ];
  const torsoCore = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 40), fabricMainMat);
  torsoCore.scale.set(1.09, 1.0, 0.83);
  torsoCore.castShadow = true;
  torsoCore.receiveShadow = true;
  torsoGroup.add(torsoCore);

  const torsoHem = new THREE.Mesh(new THREE.TorusGeometry(0.368, 0.040, 14, 36), cuffMat);
  torsoHem.rotation.x = Math.PI / 2;
  torsoHem.scale.set(1.08, 0.84, 1.0);
  torsoHem.position.set(0, 0.16, 0);
  torsoGroup.add(torsoHem);

  const buildCurvedDrawstring = (side, mat, tipMat) => {
    const g = new THREE.Group();
    const pts = [
      new THREE.Vector3(side * 0.095, 0.96, 0.32),
      new THREE.Vector3(side * 0.105, 0.85, 0.372),
      new THREE.Vector3(side * 0.098, 0.73, 0.378),
      new THREE.Vector3(side * 0.108, 0.63, 0.365)
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const cordMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.0115, 8, false), mat);
    cordMesh.castShadow = true;
    g.add(cordMesh);

    const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.005, 8, 16), chromeMat);
    eyelet.position.set(side * 0.095, 0.955, 0.322);
    g.add(eyelet);

    const aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.012, 0.044, 12), tipMat);
    aglet.position.set(side * 0.109, 0.612, 0.362);
    aglet.rotation.z = side * 0.08;
    g.add(aglet);
    return g;
  };

  if (engine === 'claude') {
    const knitNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.22, 0.16, 28), fabricSecondaryMat);
    knitNeck.position.set(0, 1.07, 0.01);
    torsoGroup.add(knitNeck);

    [0.30, 0.48, 0.66].forEach(ry => {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.395, 0.012, 8, 36), fabricSecondaryMat);
      rib.rotation.x = Math.PI / 2;
      rib.scale.set(1.08, 0.84, 1.0);
      rib.position.y = ry;
      torsoGroup.add(rib);
    });

    const scarfUpper = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.092, 18, 40), fabricAccentMat);
    scarfUpper.rotation.x = Math.PI / 2 + 0.15;
    scarfUpper.scale.set(1.16, 1.00, 1.02);
    scarfUpper.position.set(0, 1.03, 0.02);
    scarfUpper.castShadow = true;
    torsoGroup.add(scarfUpper);

    const scarfMid = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.084, 18, 40), fabricAccentMat);
    scarfMid.rotation.x = Math.PI / 2 + 0.30;
    scarfMid.scale.set(1.15, 0.94, 1.0);
    scarfMid.position.set(0, 0.91, 0.06);
    scarfMid.castShadow = true;
    torsoGroup.add(scarfMid);

    const scarfCross = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.062, 14, 36, Math.PI * 1.15), fabricDarkMat);
    scarfCross.rotation.set(Math.PI / 2 + 0.42, 0.25, -0.35);
    scarfCross.position.set(0.02, 0.87, 0.08);
    torsoGroup.add(scarfCross);

    const drapeShape = createRoundedRectShape(0.22, 0.40, 0.075);
    const scarfDrape = new THREE.Mesh(
      new THREE.ExtrudeGeometry(drapeShape, { depth: 0.044, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.018, bevelSegments: 4 }),
      fabricAccentMat
    );
    scarfDrape.position.set(-0.15, 0.65, 0.315);
    scarfDrape.rotation.set(-0.12, -0.18, 0.15);
    scarfDrape.castShadow = true;
    torsoGroup.add(scarfDrape);

    const drapeHem = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.028, 0.058), fabricDarkMat);
    drapeHem.position.set(-0.18, 0.46, 0.345);
    drapeHem.rotation.set(-0.12, -0.18, 0.15);
    torsoGroup.add(drapeHem);

    const badgeBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.060, 0.022, 20), chromeMat);
    badgeBezel.rotation.x = Math.PI / 2;
    badgeBezel.position.set(0.20, 0.69, 0.345);
    torsoGroup.add(badgeBezel);

    const badgeCore = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.026, 20), glowMat);
    badgeCore.rotation.x = Math.PI / 2;
    badgeCore.position.set(0.20, 0.69, 0.349);
    torsoGroup.add(badgeCore);
  } else if (engine === 'codex') {
    const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.435, 0.25, 36), fabricAccentMat);
    yoke.scale.set(1.10, 1.0, 0.84);
    yoke.position.set(0, 0.94, 0.0);
    torsoGroup.add(yoke);

    const hoodCollar = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.088, 16, 36), fabricAccentMat);
    hoodCollar.rotation.x = Math.PI / 2 - 0.10;
    hoodCollar.scale.set(1.14, 1.02, 1.0);
    hoodCollar.position.set(0, 1.02, -0.02);
    hoodCollar.castShadow = true;
    torsoGroup.add(hoodCollar);

    const hoodBack = new THREE.Mesh(createSmoothCapsuleGeo(0.22, 0.26, 22, 8), fabricAccentMat);
    hoodBack.rotation.z = Math.PI / 2;
    hoodBack.scale.set(0.84, 1.06, 0.80);
    hoodBack.position.set(0, 1.02, -0.22);
    torsoGroup.add(hoodBack);

    const pocketShape = createRoundedRectShape(0.46, 0.24, 0.065);
    const pocket = new THREE.Mesh(
      new THREE.ExtrudeGeometry(pocketShape, { depth: 0.042, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.015, bevelSegments: 4 }),
      fabricSecondaryMat
    );
    pocket.position.set(0, 0.34, 0.315);
    pocket.castShadow = true;
    torsoGroup.add(pocket);

    [-1, 1].forEach(s => {
      const pTrim = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.18, 0.045), fabricDarkMat);
      pTrim.position.set(s * 0.215, 0.34, 0.345);
      pTrim.rotation.z = s * 0.18;
      torsoGroup.add(pTrim);
    });

    const zipTrack = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.78, 0.026), fabricDarkMat);
    zipTrack.position.set(0, 0.58, 0.356);
    torsoGroup.add(zipTrack);

    const zipTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.76, 0.029), chromeMat);
    zipTeeth.position.set(0, 0.58, 0.358);
    torsoGroup.add(zipTeeth);

    const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.056, 0.018), chromeMat);
    zipPull.position.set(0, 0.88, 0.376);
    zipPull.rotation.x = 0.2;
    torsoGroup.add(zipPull);

    [-1, 1].forEach(s => torsoGroup.add(buildCurvedDrawstring(s, handCeramicMat, glowMat)));

    const badgePlate = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.072, 0.022), fabricDarkMat);
    badgePlate.position.set(0.195, 0.75, 0.348);
    torsoGroup.add(badgePlate);

    for (let b = 0; b < 3; b++) {
      const pip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.024, 0.026), glowMat);
      pip.position.set(0.155 + b * 0.040, 0.75, 0.352);
      torsoGroup.add(pip);
    }
  } else if (engine === 'gemini') {
    const underSuit = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.86, 28), fabricDarkMat);
    underSuit.position.set(0, 0.58, 0.18);
    torsoGroup.add(underSuit);

    const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), glowMat);
    coreGem.position.set(0, 0.76, 0.365);
    torsoGroup.add(coreGem);

    [-1, 1].forEach(s => {
      const vLine = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.18, 0.016), glowMat);
      vLine.position.set(s * 0.055, 0.85, 0.355);
      vLine.rotation.z = -s * 0.45;
      torsoGroup.add(vLine);

      const panelShape = createRoundedRectShape(0.22, 0.72, 0.055);
      const panel = new THREE.Mesh(
        new THREE.ExtrudeGeometry(panelShape, { depth: 0.048, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 4 }),
        fabricAccentMat
      );
      panel.position.set(s * 0.20, 0.56, 0.295);
      panel.rotation.y = s * 0.24;
      panel.castShadow = true;
      torsoGroup.add(panel);

      const piping = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.68, 0.026), glowMat);
      piping.position.set(s * 0.095, 0.56, 0.362);
      torsoGroup.add(piping);

      const epShape = createRoundedRectShape(0.18, 0.10, 0.04);
      const ep = new THREE.Mesh(
        new THREE.ExtrudeGeometry(epShape, { depth: 0.032, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 3 }),
        fabricMainMat
      );
      ep.rotation.set(Math.PI / 2, 0, -s * 0.24);
      ep.position.set(s * 0.35, 0.99, 0.02);
      torsoGroup.add(ep);

      const shNeon = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.017, 10, 24, Math.PI), glowMat);
      shNeon.position.set(s * 0.38, 0.91, 0.02);
      shNeon.rotation.y = Math.PI / 2;
      torsoGroup.add(shNeon);

      const finGeo = new THREE.OctahedronGeometry(0.068, 0);
      finGeo.scale(0.45, 1.85, 0.75);
      const fin = new THREE.Mesh(finGeo, chromeMat);
      fin.position.set(s * 0.54, 1.08, -0.18);
      fin.rotation.z = -s * 0.35;
      torsoGroup.add(fin);
      floatingParts.push({ mesh: fin, type: 'bob', baseY: 1.08, phase: s > 0 ? 0 : Math.PI });
    });

    const collarMat = fabricAccentMat.clone();
    collarMat.side = THREE.DoubleSide;
    const cyberCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.285, 0.315, 0.22, 32, 1, true, Math.PI * 0.20, Math.PI * 1.60),
      collarMat
    );
    cyberCollar.position.set(0, 1.04, -0.02);
    torsoGroup.add(cyberCollar);

    const collarRim = new THREE.Mesh(new THREE.TorusGeometry(0.286, 0.014, 10, 32, Math.PI * 1.56), glowMat);
    collarRim.rotation.x = Math.PI / 2;
    collarRim.rotation.z = -Math.PI * 0.28;
    collarRim.position.set(0, 1.145, -0.02);
    torsoGroup.add(collarRim);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.075, 0.04), chromeMat);
    buckle.position.set(0, 0.17, 0.355);
    torsoGroup.add(buckle);
    const buckleGlow = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.025, 0.045), glowMat);
    buckleGlow.position.set(0, 0.17, 0.358);
    torsoGroup.add(buckleGlow);
  } else {
    const shPad = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.438, 0.22, 36), fabricAccentMat);
    shPad.scale.set(1.09, 1.0, 0.84);
    shPad.position.set(0, 0.94, 0);
    torsoGroup.add(shPad);

    const darkHood = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.094, 16, 36), fabricAccentMat);
    darkHood.rotation.x = Math.PI / 2 - 0.12;
    darkHood.scale.set(1.15, 1.03, 1.0);
    darkHood.position.set(0, 1.02, -0.02);
    darkHood.castShadow = true;
    torsoGroup.add(darkHood);

    const hoodBack = new THREE.Mesh(createSmoothCapsuleGeo(0.22, 0.26, 20, 8), fabricAccentMat);
    hoodBack.rotation.z = Math.PI / 2;
    hoodBack.scale.set(0.84, 1.06, 0.80);
    hoodBack.position.set(0, 1.02, -0.22);
    torsoGroup.add(hoodBack);

    const limeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.017, 10, 36), glowMat);
    limeTrim.rotation.x = Math.PI / 2 + 0.16;
    limeTrim.position.set(0, 0.99, 0.04);
    torsoGroup.add(limeTrim);

    const cargoPocket = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(0.44, 0.22, 0.05), { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 3 }),
      fabricSecondaryMat
    );
    cargoPocket.position.set(0, 0.34, 0.315);
    torsoGroup.add(cargoPocket);

    const pocketZip = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.016, 0.02), glowMat);
    pocketZip.position.set(0, 0.43, 0.362);
    torsoGroup.add(pocketZip);

    [-1, 1].forEach(s => torsoGroup.add(buildCurvedDrawstring(s, fabricDarkMat, glowMat)));

    const badgeBase = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.026), fabricDarkMat);
    badgeBase.position.set(0.195, 0.72, 0.348);
    torsoGroup.add(badgeBase);

    const cubePin = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.068, 0.032), glowMat);
    cubePin.rotation.z = Math.PI / 4;
    cubePin.position.set(0.195, 0.72, 0.356);
    torsoGroup.add(cubePin);

    const tacStrip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.16, 0.020), fabricAccentMat);
    tacStrip.position.set(-0.20, 0.72, 0.348);
    torsoGroup.add(tacStrip);
  }

  const neckCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.132, 0.25, 24), neckJointMat);
  neckCyl.position.y = 1.15;
  torsoGroup.add(neckCyl);

  [-1, 1].forEach(s => {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.20, 10), chromeMat);
    strut.position.set(s * 0.095, 1.14, 0.035);
    strut.rotation.z = s * 0.12;
    torsoGroup.add(strut);
  });

  for (let nr = 0; nr < 2; nr++) {
    const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.014, 10, 28), chromeMat);
    neckRing.rotation.x = Math.PI / 2;
    neckRing.position.y = 1.11 + nr * 0.085;
    torsoGroup.add(neckRing);
  }

  figureGroup.add(torsoGroup);

  // 2. Kıvrımlı kumaş kollar, ribanalı manşetler ve iki boğumlu 5 parmaklı anatomik eller
  const upperSleeveGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.094, -0.175),
    new THREE.Vector2(0.106, -0.11),
    new THREE.Vector2(0.120, 0.02),
    new THREE.Vector2(0.128, 0.13),
    new THREE.Vector2(0.092, 0.175)
  ], 24);

  const foreSleeveGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.078, -0.155),
    new THREE.Vector2(0.088, -0.09),
    new THREE.Vector2(0.100, 0.03),
    new THREE.Vector2(0.104, 0.12),
    new THREE.Vector2(0.084, 0.155)
  ], 24);

  const makeArm = side => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(side * 0.465, 0.90, 0.02);

    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.152, 24, 20), sleeveMat);
    shoulderCap.scale.set(0.96, 1.06, 0.96);
    shoulderCap.castShadow = true;
    shoulderPivot.add(shoulderCap);

    const shoulderSeam = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.012, 10, 24), cuffMat);
    shoulderSeam.rotation.y = Math.PI / 2;
    shoulderSeam.position.set(-side * 0.03, 0.01, 0);
    shoulderPivot.add(shoulderSeam);

    const upperArm = new THREE.Mesh(upperSleeveGeo, sleeveMat);
    upperArm.position.set(side * 0.042, -0.195, 0.045);
    upperArm.rotation.z = side * 0.15;
    upperArm.rotation.x = -0.24;
    upperArm.castShadow = true;
    shoulderPivot.add(upperArm);

    if (engine === 'gemini' || engine === 'codex') {
      const armBand = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.014, 10, 24), engine === 'gemini' ? glowMat : fabricAccentMat);
      armBand.rotation.x = Math.PI / 2 - 0.24;
      armBand.rotation.y = side * 0.15;
      armBand.position.set(side * 0.042, -0.17, 0.042);
      shoulderPivot.add(armBand);
    }

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(side * 0.080, -0.37, 0.115);

    const elbowSleeve = new THREE.Mesh(new THREE.SphereGeometry(0.102, 20, 18), sleeveMat);
    elbowSleeve.castShadow = true;
    elbowPivot.add(elbowSleeve);

    const elbowCrease = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.012, 8, 22), cuffMat);
    elbowCrease.rotation.x = Math.PI / 4;
    elbowCrease.position.set(-side * 0.01, 0.005, 0.035);
    elbowPivot.add(elbowCrease);

    const foreArm = new THREE.Mesh(foreSleeveGeo, sleeveMat);
    foreArm.position.set(-side * 0.032, -0.018, 0.195);
    foreArm.rotation.x = Math.PI / 2.18;
    foreArm.castShadow = true;
    elbowPivot.add(foreArm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.092, 0.095, 22), cuffMat);
    cuff.rotation.x = Math.PI / 2.18;
    cuff.position.set(-side * 0.046, -0.038, 0.342);
    cuff.castShadow = true;
    elbowPivot.add(cuff);

    const cuffRib = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.011, 10, 24), fabricDarkMat);
    cuffRib.position.set(-side * 0.044, -0.035, 0.315);
    elbowPivot.add(cuffRib);

    const wristTrim = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.011, 10, 24), glowMat);
    wristTrim.position.set(-side * 0.049, -0.044, 0.382);
    elbowPivot.add(wristTrim);

    const wristPivot = new THREE.Group();
    wristPivot.position.set(-side * 0.052, -0.048, 0.425);

    wristPivot.add(new THREE.Mesh(new THREE.SphereGeometry(0.054, 16, 14), neckJointMat));

    const palmShape = createRoundedRectShape(0.132, 0.118, 0.038);
    const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
      depth: 0.032, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.014, bevelSegments: 4
    });
    palmGeo.rotateX(Math.PI / 2);
    const palm = new THREE.Mesh(palmGeo, handCeramicMat);
    palm.position.set(0, 0.016, 0.072);
    palm.castShadow = true;
    wristPivot.add(palm);

    const backSeam = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.008, 0.018), chromeMat);
    backSeam.position.set(0, 0.031, 0.068);
    wristPivot.add(backSeam);

    const palmPad = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.008, 16), neckJointMat);
    palmPad.position.set(0, -0.028, 0.075);
    wristPivot.add(palmPad);

    const fingerSpecs = [
      { x: -0.052, p1: 0.046, p2: 0.034, splay: -0.10, zOff: -0.006 },
      { x: -0.018, p1: 0.054, p2: 0.038, splay: -0.03, zOff: 0.004 },
      { x: 0.018, p1: 0.052, p2: 0.036, splay: 0.03, zOff: 0.002 },
      { x: 0.050, p1: 0.042, p2: 0.030, splay: 0.10, zOff: -0.008 }
    ];
    fingerSpecs.forEach(fs => {
      const fRoot = new THREE.Group();
      fRoot.position.set(fs.x, 0.002, 0.132 + fs.zOff);
      fRoot.rotation.y = fs.splay;

      fRoot.add(new THREE.Mesh(new THREE.SphereGeometry(0.0155, 10, 10), neckJointMat));

      const seg1 = new THREE.Mesh(createSmoothCapsuleGeo(0.0145, fs.p1, 12, 6), handCeramicMat);
      seg1.rotation.x = Math.PI / 2 + 0.14;
      seg1.position.set(0, -0.004, fs.p1 * 0.56);
      fRoot.add(seg1);

      const midJoint = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), neckJointMat);
      midJoint.position.set(0, -0.011, fs.p1 * 1.12);
      fRoot.add(midJoint);

      const seg2 = new THREE.Mesh(createSmoothCapsuleGeo(0.0128, fs.p2, 12, 6), handCeramicMat);
      seg2.rotation.x = Math.PI / 2 + 0.36;
      seg2.position.set(0, -0.022, fs.p1 * 1.12 + fs.p2 * 0.58);
      fRoot.add(seg2);

      wristPivot.add(fRoot);
    });

    const thumbRoot = new THREE.Group();
    thumbRoot.position.set(-side * 0.068, -0.004, 0.052);
    thumbRoot.rotation.set(0.18, side * 0.58, -side * 0.22);

    thumbRoot.add(new THREE.Mesh(new THREE.SphereGeometry(0.020, 12, 10), handCeramicMat));

    const tSeg1 = new THREE.Mesh(createSmoothCapsuleGeo(0.017, 0.042, 12, 6), handCeramicMat);
    tSeg1.rotation.x = Math.PI / 2;
    tSeg1.position.set(0, 0, 0.026);
    thumbRoot.add(tSeg1);

    const tJoint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), neckJointMat);
    tJoint.position.set(0, 0, 0.052);
    thumbRoot.add(tJoint);

    const tSeg2 = new THREE.Mesh(createSmoothCapsuleGeo(0.0145, 0.032, 12, 6), handCeramicMat);
    tSeg2.rotation.x = Math.PI / 2 + 0.26;
    tSeg2.position.set(0, -0.006, 0.074);
    thumbRoot.add(tSeg2);

    wristPivot.add(thumbRoot);

    elbowPivot.add(wristPivot);
    shoulderPivot.add(elbowPivot);
    return { shoulderPivot, elbowPivot, wristPivot };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torsoGroup.add(leftArm.shoulderPivot, rightArm.shoulderPivot);

  // 3. Mat inci-beyazı seramik yuvarlatılmış kafa + gömülü Gorilla Glass OLED vizör
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0.03);

  const headShape = createRoundedRectShape(0.72, 0.52, 0.21);
  const headGeo = new THREE.ExtrudeGeometry(headShape, {
    depth: 0.30, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.12, bevelSegments: 10
  });
  headGeo.translate(0, 0, -0.15);
  const headShell = new THREE.Mesh(headGeo, headCeramicMat);
  headShell.castShadow = true;
  headGroup.add(headShell);

  const bezelShape = createRoundedRectShape(0.68, 0.46, 0.15);
  const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
    depth: 0.036, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.014, bevelSegments: 5
  });
  const frontBezel = new THREE.Mesh(
    bezelGeo,
    new THREE.MeshPhysicalMaterial({ color: 0x0b0e12, roughness: 0.22, metalness: 0.35, clearcoat: 0.85 })
  );
  frontBezel.position.set(0, 0, 0.278);
  headGroup.add(frontBezel);

  const face = createAgentFaceDisplay(st.color);
  const faceMat = new THREE.MeshBasicMaterial({ map: face.texture });
  const screenMesh = new THREE.Mesh(createRoundedPlaneGeo(0.655, 0.435, 0.135), faceMat);
  screenMesh.position.set(0, 0, 0.332);
  headGroup.add(screenMesh);

  const glassCover = new THREE.Mesh(
    createRoundedPlaneGeo(0.662, 0.442, 0.138),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.04, metalness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.04,
      transparent: true, opacity: 0.11, depthWrite: false
    })
  );
  glassCover.position.set(0, 0, 0.338);
  headGroup.add(glassCover);

  [-1, 1].forEach(s => {
    const earGroup = new THREE.Group();
    earGroup.position.set(s * 0.485, 0, 0);

    const earBase = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.075, 28), neckJointMat);
    earBase.rotation.z = Math.PI / 2;
    earGroup.add(earBase);

    const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.162, 0.075, 28), earShellMat);
    earCup.rotation.z = Math.PI / 2;
    earCup.position.x = s * 0.042;
    earCup.castShadow = true;
    earGroup.add(earCup);

    const earCap = new THREE.Mesh(new THREE.SphereGeometry(0.142, 22, 16), earShellMat);
    earCap.scale.set(0.32, 1.0, 1.0);
    earCap.position.x = s * 0.075;
    earGroup.add(earCap);

    const earLed = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.017, 12, 32), glowMat);
    earLed.rotation.y = Math.PI / 2;
    earLed.position.x = s * 0.095;
    earGroup.add(earLed);

    headGroup.add(earGroup);
  });

  const backPlate = new THREE.Mesh(
    createRoundedPlaneGeo(0.42, 0.24, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x20272c, roughness: 0.4, metalness: 0.5 })
  );
  backPlate.rotation.y = Math.PI;
  backPlate.position.set(0, 0, -0.312);
  headGroup.add(backPlate);

  const backLed = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.022, 0.016), glowMat);
  backLed.position.set(0, 0, -0.318);
  headGroup.add(backLed);

  // 4. Baş üstü zarif 3B marka logosu
  const logoGroup = createEngine3DLogoModel(engine, accentHex);
  logoGroup.scale.setScalar(0.76);
  logoGroup.position.set(0, 0.80, 0);
  headGroup.add(logoGroup);

  figureGroup.add(headGroup);
  return { figureGroup, torsoGroup, headGroup, logoGroup, leftArm, rightArm, face, floatingParts };
}

function disposeObject3D(obj) {
  if (!obj) return;
  obj.traverse(child => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap', 'alphaMap']) {
          if (m[k] && typeof m[k].dispose === 'function' && !m[k].userData?.shared) m[k].dispose();
        }
        m.dispose();
      }
    }
  });
}

export function createCouncilScene(container, { onSelectParticipant, onProjectAnchors } = {}) {
  if (!container) return null;

  const width = container.clientWidth || 840;
  const height = container.clientHeight || 360;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060c0a);
  scene.fog = new THREE.FogExp2(0x060c0a, 0.019);
  const updateBackdrop = () => {
    const background = activeThemeId() === DEFAULT_THEME ? 0x060c0a : activeTheme().nav;
    scene.background.set(background);
    scene.fog.color.set(background);
  };
  updateBackdrop();
  const stopThemeListener = onThemeChange(updateBackdrop);

  const camera = new THREE.PerspectiveCamera(39, width / height, 0.1, 100);
  camera.position.set(0, 5.2, 9.8);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.insertBefore(renderer.domElement, container.firstChild);

  const timer = new THREE.Timer();
  timer.connect(document);

  // Paylaşılan efekt geometrileri: çalışma anında GPU buffer/geometri tahsisini ve GC takılmalarını sıfırlar.
  const sharedGeos = {
    moteOcta: new THREE.OctahedronGeometry(0.052, 0),
    crystalOcta: new THREE.OctahedronGeometry(0.082, 0),
    sparkOcta: new THREE.OctahedronGeometry(0.032, 0),
    impactRing: new THREE.TorusGeometry(0.20, 0.016, 8, 28)
  };
  let shadowFrameTick = 0;

  const textures = {
    carbonBump: createCarbonBumpTexture(),
    metalBump: createBrushedMetalBumpTexture(),
    fabricBump: createFabricBumpTexture(),
    limeGlow: createSoftGlowTexture('#c4f135', '#22c55e'),
    cyanGlow: createSoftGlowTexture('#7dd3fc', '#0284c7')
  };
  for (const t of Object.values(textures)) t.userData = { shared: true };

  const envObj = createStudioEnvironmentMap(renderer);
  scene.environment = envObj.texture;
  scene.environmentIntensity = 1.0;

  // Dengeli sinematik stüdyo aydınlatması (r187 fiziksel birimlere göre kalibre)
  scene.add(new THREE.HemisphereLight(0xf6f8fb, 0x161d1b, 0.96));

  const keyLight = new THREE.DirectionalLight(0xfff9f0, 1.72);
  keyLight.position.set(5.2, 13.5, 10.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 34;
  keyLight.shadow.camera.left = -10;
  keyLight.shadow.camera.right = 10;
  keyLight.shadow.camera.top = 10;
  keyLight.shadow.camera.bottom = -10;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.bias = -0.0002;
  scene.add(keyLight);

  const fillLeft = new THREE.DirectionalLight(0x93c5fd, 0.62);
  fillLeft.position.set(-9.5, 6.2, 6.2);
  scene.add(fillLeft);

  const fillRight = new THREE.DirectionalLight(0xfdba74, 0.48);
  fillRight.position.set(9.2, 5.4, 4.8);
  scene.add(fillRight);

  const backRim = new THREE.PointLight(0xc4f135, 34, 26, 1.5);
  backRim.position.set(0, 7.0, -9.2);
  scene.add(backRim);

  const underTableGlowLight = new THREE.PointLight(0x22c55e, 16, 10, 1.5);
  underTableGlowLight.position.set(0, 0.65, 0);
  scene.add(underTableGlowLight);

  // ==================== TOPLANTI ODASI MİMARİSİ ====================
  const holoScanRings = [];
  const monolithLeds = [];

  // 1. Gece şehir ufku ve yıldızlı gökyüzü silindiri
  const vistaTex = createSkylineVistaTexture();
  const vistaCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(21, 21, 18, 48, 1, true),
    new THREE.MeshBasicMaterial({ map: vistaTex, side: THREE.BackSide, fog: false })
  );
  vistaCyl.position.y = 5.5;
  scene.add(vistaCyl);

  // 2. Obsidyen radyal salon zemini ve iki kademeli podyum
  const floorTex = createFloorTexture();
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(18, 72),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42, metalness: 0.35 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const podiumBaseMat = new THREE.MeshStandardMaterial({
    color: 0x111a17, roughness: 0.36, metalness: 0.52, bumpMap: textures.metalBump, bumpScale: 0.004
  });
  const podium1 = new THREE.Mesh(new THREE.CylinderGeometry(6.65, 6.95, 0.08, 64), podiumBaseMat);
  podium1.position.y = 0.04;
  podium1.receiveShadow = true;
  scene.add(podium1);

  const podium2 = new THREE.Mesh(new THREE.CylinderGeometry(6.18, 6.38, 0.07, 64), podiumBaseMat);
  podium2.position.y = 0.115;
  podium2.receiveShadow = true;
  scene.add(podium2);

  const podiumNeon = new THREE.Mesh(
    new THREE.TorusGeometry(6.28, 0.022, 10, 84),
    new THREE.MeshBasicMaterial({ color: 0xc4f135, transparent: true, opacity: 0.48 })
  );
  podiumNeon.rotation.x = Math.PI / 2;
  podiumNeon.position.y = 0.095;
  scene.add(podiumNeon);

  // 3. Kavisli cam rotunda duvarları ve 12 sütun
  const glassWall = new THREE.Mesh(
    new THREE.CylinderGeometry(12.6, 12.6, 8.6, 60, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: 0x0d1b17, roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.24, side: THREE.DoubleSide
    })
  );
  glassWall.position.y = 4.3;
  scene.add(glassWall);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x151e1b, roughness: 0.38, metalness: 0.62, bumpMap: textures.metalBump, bumpScale: 0.005
  });
  const warmCoveMat = new THREE.MeshBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.62 });

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 8.8, 0.54), pillarMat);
    pillar.position.set(Math.cos(a) * 12.25, 4.4, Math.sin(a) * 12.25);
    pillar.lookAt(0, 4.4, 0);
    scene.add(pillar);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 7.2, 0.04), warmCoveMat);
    strip.position.set(Math.cos(a) * 11.96, 4.1, Math.sin(a) * 11.96);
    strip.lookAt(0, 4.1, 0);
    scene.add(strip);
  }

  // 4. Canlı güncellenen panoramik konsey duvar ekranı
  const wallScreen = createDynamicWallScreen();
  const wallScreenMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(10.8, 10.8, 2.75, 48, 1, true, Math.PI * 0.72, Math.PI * 0.56),
    new THREE.MeshBasicMaterial({ map: wallScreen.texture, transparent: true, opacity: 0.92, side: THREE.BackSide })
  );
  wallScreenMesh.position.y = 4.25;
  scene.add(wallScreenMesh);

  [2.86, 5.64].forEach(ry => {
    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(10.78, 0.035, 10, 64, Math.PI * 0.58),
      new THREE.MeshStandardMaterial({ color: 0x2a3933, roughness: 0.25, metalness: 0.85 })
    );
    rail.rotation.x = Math.PI / 2;
    rail.rotation.z = Math.PI * 0.21;
    rail.position.y = ry;
    scene.add(rail);
  });

  // 5. 4 Veri monoliti ve 4 Zen saksı bitkisi
  [-Math.PI * 0.86, -Math.PI * 0.64, -Math.PI * 0.36, -Math.PI * 0.14].forEach((a, idx) => {
    const mGroup = new THREE.Group();
    mGroup.position.set(Math.cos(a) * 9.8, 0, Math.sin(a) * 9.8);
    mGroup.lookAt(0, 0, 0);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 3.6, 0.34), pillarMat);
    body.position.y = 1.8;
    body.castShadow = true;
    mGroup.add(body);

    for (let r = 0; r < 6; r++) {
      const lMat = new THREE.MeshBasicMaterial({
        color: (idx + r) % 2 === 0 ? 0xc4f135 : 0x38bdf8, transparent: true, opacity: 0.6
      });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.065, 0.04), lMat);
      led.position.set(0, 0.85 + r * 0.42, 0.175);
      mGroup.add(led);
      monolithLeds.push({ mat: lMat, phase: idx * 1.1 + r * 0.65 });
    }
    scene.add(mGroup);
  });

  const potMat = new THREE.MeshStandardMaterial({ color: 0x1b2320, roughness: 0.45, metalness: 0.35 });
  const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x1e5638, roughness: 0.62, metalness: 0.05 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x2b744b, roughness: 0.58, metalness: 0.05 });

  [-Math.PI * 0.94, -Math.PI * 0.06, Math.PI * 0.14, Math.PI * 0.86].forEach((a, idx) => {
    const pGroup = new THREE.Group();
    pGroup.position.set(Math.cos(a) * 8.6, 0, Math.sin(a) * 8.6);

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.36, 0.78, 22), potMat);
    pot.position.y = 0.39;
    pot.castShadow = true;
    pGroup.add(pot);

    const potRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.018, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.45 })
    );
    potRim.rotation.x = Math.PI / 2;
    potRim.position.y = 0.78;
    pGroup.add(potRim);

    for (let l = 0; l < 9; l++) {
      const la = (l / 9) * Math.PI * 2 + idx;
      const leafH = 0.75 + (l % 3) * 0.28;
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.16, leafH, 6), l % 2 === 0 ? leafMat1 : leafMat2);
      leaf.position.set(Math.cos(la) * 0.18, 0.92 + (l % 3) * 0.12, Math.sin(la) * 0.18);
      leaf.rotation.z = -Math.cos(la) * 0.42;
      leaf.rotation.x = Math.sin(la) * 0.42;
      pGroup.add(leaf);
    }
    scene.add(pGroup);
  });

  // 6. Karbon-cam konsey masası (Üst yüzey Y = 1.58, Yarıçap = 3.68)
  const tableGroup = new THREE.Group();
  const pedestalMat = new THREE.MeshStandardMaterial({
    color: 0x121917, roughness: 0.32, metalness: 0.68, bumpMap: textures.metalBump, bumpScale: 0.004
  });
  const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 0.18, 48), pedestalMat);
  pedBase.position.y = 0.24;
  pedBase.receiveShadow = true;
  tableGroup.add(pedBase);

  const pedCol = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.28, 1.15, 36), pedestalMat);
  pedCol.position.y = 0.88;
  pedCol.castShadow = true;
  tableGroup.add(pedCol);

  for (let f = 0; f < 8; f++) {
    const fa = (f / 8) * Math.PI * 2;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.05, 0.42), pedestalMat);
    fin.position.set(Math.cos(fa) * 1.16, 0.88, Math.sin(fa) * 1.16);
    fin.rotation.y = -fa;
    tableGroup.add(fin);
  }

  const underRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.52, 0.028, 10, 56),
    new THREE.MeshBasicMaterial({ color: 0xc4f135, transparent: true, opacity: 0.55 })
  );
  underRing.rotation.x = Math.PI / 2;
  underRing.position.y = 0.34;
  tableGroup.add(underRing);

  const tableUnder = new THREE.Mesh(new THREE.CylinderGeometry(3.58, 3.36, 0.14, 72), pedestalMat);
  tableUnder.position.y = 1.45;
  tableUnder.castShadow = true;
  tableUnder.receiveShadow = true;
  tableGroup.add(tableUnder);

  const tableTopTex = createTableTopTexture();
  const tableTop = new THREE.Mesh(
    new THREE.CylinderGeometry(3.68, 3.68, 0.06, 72),
    new THREE.MeshPhysicalMaterial({
      map: tableTopTex, roughness: 0.16, metalness: 0.38, clearcoat: 0.95, clearcoatRoughness: 0.08,
      bumpMap: textures.carbonBump, bumpScale: 0.0022
    })
  );
  tableTop.position.y = 1.55;
  tableTop.receiveShadow = true;
  tableGroup.add(tableTop);

  const rimMetal = new THREE.Mesh(
    new THREE.TorusGeometry(3.69, 0.042, 14, 84),
    new THREE.MeshStandardMaterial({ color: 0x3b4844, roughness: 0.22, metalness: 0.88 })
  );
  rimMetal.rotation.x = Math.PI / 2;
  rimMetal.position.y = 1.555;
  tableGroup.add(rimMetal);

  const rimGlow = new THREE.Mesh(
    new THREE.TorusGeometry(3.71, 0.015, 10, 84),
    new THREE.MeshBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.65 })
  );
  rimGlow.rotation.x = Math.PI / 2;
  rimGlow.position.y = 1.525;
  tableGroup.add(rimGlow);

  const wellRim = new THREE.Mesh(
    new THREE.TorusGeometry(1.06, 0.048, 12, 56),
    new THREE.MeshStandardMaterial({ color: 0x4b5c55, roughness: 0.2, metalness: 0.9 })
  );
  wellRim.rotation.x = Math.PI / 2;
  wellRim.position.y = 1.585;
  tableGroup.add(wellRim);

  const wellFloor = new THREE.Mesh(
    new THREE.CircleGeometry(1.02, 48),
    new THREE.MeshBasicMaterial({ map: textures.limeGlow, color: 0x7dd3fc, transparent: true, opacity: 0.42 })
  );
  wellFloor.rotation.x = -Math.PI / 2;
  wellFloor.position.y = 1.586;
  tableGroup.add(wellFloor);

  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x1d2925, roughness: 0.28, metalness: 0.82 });
  for (let b = 0; b < 12; b++) {
    const ba = (b / 12) * Math.PI * 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.022, 0.14), bladeMat);
    blade.position.set(Math.cos(ba) * 0.84, 1.592, Math.sin(ba) * 0.84);
    blade.rotation.y = -ba + 0.48;
    tableGroup.add(blade);
  }

  for (let p = 0; p < 6; p++) {
    const pa = (p / 6) * Math.PI * 2;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.052, 0.09, 12), bladeMat);
    nozzle.position.set(Math.cos(pa) * 1.02, 1.61, Math.sin(pa) * 1.02);
    nozzle.rotation.z = Math.cos(pa) * 0.32;
    nozzle.rotation.x = -Math.sin(pa) * 0.32;
    tableGroup.add(nozzle);
  }
  scene.add(tableGroup);

  for (let s = 0; s < 3; s++) {
    const scanRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.012, 8, 48),
      new THREE.MeshBasicMaterial({
        color: s % 2 === 0 ? 0xc4f135 : 0x38bdf8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending
      })
    );
    scanRing.rotation.x = Math.PI / 2;
    scanRing.position.y = 1.65;
    scene.add(scanRing);
    holoScanRings.push({ mesh: scanRing, phase: s / 3 });
  }

  // 7. Merkezi holografik sentez çekirdeği
  const coreGroup = new THREE.Group();
  coreGroup.position.set(0, 2.46, 0);

  const coreIco = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.38, 1),
    new THREE.MeshBasicMaterial({ color: 0xc4f135, wireframe: true, transparent: true, opacity: 0.58 })
  );
  coreGroup.add(coreIco);

  const innerCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.21, 0),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, emissive: 0xc4f135, emissiveIntensity: 0.95, roughness: 0.1, metalness: 0.25, clearcoat: 1.0
    })
  );
  coreGroup.add(innerCore);

  const hudTex1 = createHoloRingTexture('#c4f135');
  const hudTex2 = createHoloRingTexture('#38bdf8');

  const hudDisc1 = new THREE.Mesh(
    new THREE.PlaneGeometry(1.65, 1.65),
    new THREE.MeshBasicMaterial({ map: hudTex1, transparent: true, opacity: 0.45, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  hudDisc1.rotation.x = -Math.PI / 2;
  hudDisc1.position.y = -0.36;
  coreGroup.add(hudDisc1);

  const hudDisc2 = new THREE.Mesh(
    new THREE.PlaneGeometry(1.22, 1.22),
    new THREE.MeshBasicMaterial({ map: hudTex2, transparent: true, opacity: 0.38, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  hudDisc2.rotation.x = -Math.PI / 2;
  hudDisc2.position.y = 0.34;
  coreGroup.add(hudDisc2);

  const orbitRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.012, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0xc4f135, transparent: true, opacity: 0.72 })
  );
  coreGroup.add(orbitRing1);

  const orbitRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(0.66, 0.009, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.52 })
  );
  orbitRing2.rotation.x = Math.PI / 3;
  coreGroup.add(orbitRing2);

  const nodeOrbit = new THREE.Group();
  for (let n = 0; n < 4; n++) {
    const na = (n / 4) * Math.PI * 2;
    const node = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 10),
      new THREE.MeshBasicMaterial({ color: n % 2 === 0 ? 0xc4f135 : 0x7dd3fc })
    );
    node.position.set(Math.cos(na) * 0.62, Math.sin(na * 2) * 0.14, Math.sin(na) * 0.62);
    nodeOrbit.add(node);
  }
  coreGroup.add(nodeOrbit);

  const coreLight = new THREE.PointLight(0xc4f135, 22, 11, 1.5);
  coreGroup.add(coreLight);

  const coreFlare = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.limeGlow, color: 0xc4f135, transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false
    })
  );
  coreFlare.scale.set(1.55, 1.55, 1);
  coreGroup.add(coreFlare);

  const coreTargetColor = new THREE.Color(0xc4f135);
  scene.add(coreGroup);

  // 8. Kinetik tavan halo avizesi ve hacimsel ışık konisi
  const ceilingRingGroup = new THREE.Group();
  ceilingRingGroup.position.y = 6.95;

  const haloOuter = new THREE.Mesh(
    new THREE.TorusGeometry(4.45, 0.085, 14, 72),
    new THREE.MeshStandardMaterial({ color: 0x1a2420, roughness: 0.25, metalness: 0.85 })
  );
  haloOuter.rotation.x = Math.PI / 2;
  ceilingRingGroup.add(haloOuter);

  const haloGlow = new THREE.Mesh(
    new THREE.TorusGeometry(4.42, 0.032, 10, 72),
    new THREE.MeshBasicMaterial({ color: 0xfff8eb, transparent: true, opacity: 0.82 })
  );
  haloGlow.rotation.x = Math.PI / 2;
  haloGlow.position.y = -0.06;
  ceilingRingGroup.add(haloGlow);

  const haloInner = new THREE.Mesh(
    new THREE.TorusGeometry(2.35, 0.035, 10, 56),
    new THREE.MeshBasicMaterial({ color: 0xc4f135, transparent: true, opacity: 0.42 })
  );
  haloInner.rotation.x = Math.PI / 2;
  haloInner.position.y = -0.14;
  ceilingRingGroup.add(haloInner);

  for (let r = 0; r < 6; r++) {
    const ra = (r / 6) * Math.PI * 2;
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 2.1),
      new THREE.MeshStandardMaterial({ color: 0x2a3631, roughness: 0.3, metalness: 0.8 })
    );
    spoke.position.set(Math.cos(ra) * 3.4, 0, Math.sin(ra) * 3.4);
    spoke.rotation.y = -ra + Math.PI / 2;
    ceilingRingGroup.add(spoke);
  }
  scene.add(ceilingRingGroup);

  const lightCone = new THREE.Mesh(
    new THREE.CylinderGeometry(1.8, 4.2, 5.4, 36, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xc4f135, transparent: true, opacity: 0.026, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
    })
  );
  lightCone.position.y = 4.25;
  scene.add(lightCone);

  // 9. Çift katmanlı atmosferik parçacıklar
  const makeParticleField = (count, radiusMin, radiusMax, yMin, yMax, colorHex, size, opacity) => {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radiusMin + Math.random() * (radiusMax - radiusMin);
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = yMin + Math.random() * (yMax - yMin);
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(geo, new THREE.PointsMaterial({
      color: colorHex, size, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false
    }));
  };

  const ambientParticles = makeParticleField(120, 3.2, 11.2, 0.8, 6.8, 0xa7f3d0, 0.055, 0.42);
  scene.add(ambientParticles);

  const risingEmbers = makeParticleField(65, 0.4, 5.2, 1.5, 5.6, 0xc4f135, 0.065, 0.48);
  scene.add(risingEmbers);

  // ==================== SAHNE DURUMU ====================
  const state = {
    agents: {},
    rosterSig: '',
    deskTracks: [],
    trackPulses: [],
    activeStreams: [],
    impactEffects: [],
    particles: [],
    corePulseEnergy: 0,
    lastAmbientThoughtEmit: 0,
    cameraMode: 'director',
    speakingId: null,
    runningIds: [],
    focusedId: null,
    hoveredId: null,
    phase: 'draft',
    voteLabel: '',
    voteRatio: '',
    voteOutcome: '',
    lastAnchorEmit: 0,
    phaseLabel: 'Konsey hazır',
    title: 'Zihin Konseyi',
    consensusPct: 0,
    participantCount: 0,
    manualOrbit: false,
    isDragging: false,
    dragStart: { x: 0, y: 0 },
    spherical: { theta: 0, phi: 1.05, radius: 11.2 },
    camTarget: new THREE.Vector3(0, 2.02, -1.65),
    camGoalPos: new THREE.Vector3(0.35, 3.45, 7.55),
    camGoalTarget: new THREE.Vector3(0, 2.02, -1.65),
    lastFaceUpdate: 0,
    lastWallUpdate: 0,
    lastMsgId: '',
    lastCouncilId: '',
    lastPhase: '',
    consensusFinaleDoneFor: '',
    revealUntil: 0,
    disposed: false
  };

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();

  function updateDynamicWallScreen(t) {
    const { ctx, texture, logicalW: w, logicalH: h } = wallScreen;
    const consensus = state.consensusPct || 0;
    const spAgent = state.speakingId ? state.agents[state.speakingId] : null;
    const spVis = spAgent ? visualFor(spAgent.engine) : null;
    const accent = spVis ? spVis.color : '#c4f135';

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(6, 14, 11, 0.78)';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(196, 241, 53, 0.065)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.65;
    ctx.fillRect(28, 14, w - 56, 2.5);
    ctx.fillRect(28, h - 16, w - 56, 2.5);
    ctx.globalAlpha = 1;

    ctx.font = '600 17px "Cascadia Code", "JetBrains Mono", monospace';
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.fillText(`KATMAN ZİHİN KONSEYİ  //  ${String(state.phaseLabel || 'HAZIR').toUpperCase()}`, w / 2, 46);

    const ampBoost = spAgent ? 1.55 : (state.phase === 'planning' || state.phase === 'debate' ? 1.15 : 0.55);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let x = 56; x <= 710; x += 6) {
      const env = Math.sin(((x - 56) / 654) * Math.PI);
      const y = 148 + Math.sin(x * 0.036 + t * 4.2) * 32 * env * ampBoost + Math.cos(x * 0.09 - t * 2.8) * 12 * env * ampBoost;
      if (x === 56) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 56; x <= 710; x += 6) {
      const env = Math.sin(((x - 56) / 654) * Math.PI);
      const y = 152 + Math.cos(x * 0.028 - t * 3.1) * 26 * env * ampBoost;
      if (x === 56) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '600 14px "Cascadia Code", "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(232, 239, 233, 0.78)';
    const runningNames = (state.runningIds || []).map(id => state.agents[id]?.name).filter(Boolean);
    const activeText = runningNames.length >= 2
      ? `EŞZAMANLI ÇALIŞMA: ${runningNames.join(' · ').toUpperCase()}`
      : spAgent
        ? `AKTİF SÖZ HAKKI: ${spAgent.name.toUpperCase()} (${spVis.role})`
        : `MASADAKİ BEYİN SAYISI: ${state.participantCount} MOTOR ÇEVRİMİÇİ`;
    ctx.fillText(activeText.slice(0, 68), 56, 218);

    const gx = 865, gy = 144, gr = 54;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.stroke();

    const ringColor = state.voteOutcome === 'full' ? '#22c55e'
      : state.voteOutcome === 'objection' ? '#fb7185'
      : state.voteOutcome === 'partial' ? '#fbbf24'
      : '#c4f135';
    const arcPct = state.voteOutcome === 'full' ? 100 : Math.max(8, consensus);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(gx, gy, gr, -Math.PI / 2, -Math.PI / 2 + (arcPct / 100) * Math.PI * 2);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = 'bold 22px Inter, "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(state.voteRatio || (state.round ? `T${state.round}` : 'HAZIR')).slice(0, 8), gx, gy + 5);
    ctx.font = '600 10px "Cascadia Code", "JetBrains Mono", monospace';
    ctx.fillStyle = '#899c92';
    ctx.fillText(String(state.voteLabel || state.phaseLabel || 'DURUM').toUpperCase().slice(0, 14), gx, gy + 24);

    texture.needsUpdate = true;
  }

  updateDynamicWallScreen(0);

  function getAgentThoughtOrigin(participantId) {
    const a = state.agents[participantId];
    if (!a) return new THREE.Vector3(0, 3.0, 0);
    if (a.logoGroup) {
      a.rootGroup.updateMatrixWorld(true);
      const wp = new THREE.Vector3();
      a.logoGroup.getWorldPosition(wp);
      return wp;
    }
    return a.seatPos.clone().add(new THREE.Vector3(0, 3.12, 0));
  }

  function spawnCoreImpactEffect(pos, hexColor, intensity = 1.0, isCenterCore = true) {
    if (state.disposed || state.impactEffects.length >= 6) return;
    const group = new THREE.Group();
    group.position.copy(pos);
    const materials = [];

    const rings = [];
    const ringMat = new THREE.MeshBasicMaterial({
      color: isCenterCore ? hexColor : 0xffffff, transparent: true, opacity: 0.82 * intensity,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    materials.push(ringMat);
    const ringMesh = new THREE.Mesh(sharedGeos.impactRing, ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    group.add(ringMesh);
    rings.push({ mesh: ringMesh, mat: ringMat, maxScale: (isCenterCore ? 4.0 : 2.1) * intensity });

    const flashMat = new THREE.SpriteMaterial({
      map: textures.limeGlow, color: hexColor, transparent: true, opacity: 0.85 * intensity,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    materials.push(flashMat);
    const flashSprite = new THREE.Sprite(flashMat);
    flashSprite.scale.set(0.72 * intensity, 0.72 * intensity, 1);
    group.add(flashSprite);

    const sparkCount = isCenterCore ? 5 : 3;
    const sparkMat = new THREE.MeshBasicMaterial({
      color: hexColor, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    materials.push(sparkMat);
    const sparks = [];
    for (let i = 0; i < sparkCount; i++) {
      const sMesh = new THREE.Mesh(sharedGeos.sparkOcta, sparkMat);
      const theta = (i / sparkCount) * Math.PI * 2 + Math.random() * 0.4;
      const elev = (Math.random() - 0.35) * 1.1;
      const speed = (0.024 + Math.random() * 0.02) * intensity;
      group.add(sMesh);
      sparks.push({
        mesh: sMesh, mat: sparkMat,
        vel: new THREE.Vector3(Math.cos(theta) * speed, elev * speed, Math.sin(theta) * speed),
        swirl: (i % 2 === 0 ? 1 : -1) * 0.07
      });
    }

    if (isCenterCore) {
      state.corePulseEnergy = Math.min(1.5, state.corePulseEnergy + 0.5 * intensity);
    }

    scene.add(group);
    state.impactEffects.push({
      group, rings, flashSprite, flashMat, sparks, geometries: [], materials,
      progress: 0, speed: 0.032, baseFlashScale: 0.9 * intensity
    });
  }

  function spawnAmbientThoughtMote(fromId, hexColor) {
    if (state.disposed || !state.agents[fromId] || state.particles.length >= 12) return;
    const start = getAgentThoughtOrigin(fromId);
    const end = new THREE.Vector3(0, 2.46, 0);

    const sideJitter = new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.55 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8);
    const ctrl1 = start.clone().lerp(end, 0.32).add(new THREE.Vector3(sideJitter.x * 0.6, sideJitter.y, sideJitter.z * 0.6));
    const ctrl2 = start.clone().lerp(end, 0.72).add(new THREE.Vector3(-sideJitter.x * 0.4, sideJitter.y * 0.45, -sideJitter.z * 0.4));
    const curve = new THREE.CubicBezierCurve3(start, ctrl1, ctrl2, end);

    const group = new THREE.Group();
    const materials = [];

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending });
    materials.push(coreMat);
    const coreMesh = new THREE.Mesh(sharedGeos.moteOcta, coreMat);
    group.add(coreMesh);

    const haloMat = new THREE.SpriteMaterial({
      map: textures.limeGlow, color: hexColor, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false
    });
    materials.push(haloMat);
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(0.36, 0.36, 1);
    group.add(halo);

    const tailSprites = [];
    for (let t = 0; t < 2; t++) {
      const tm = new THREE.SpriteMaterial({
        map: textures.limeGlow, color: hexColor, transparent: true, opacity: 0.48 - t * 0.18, blending: THREE.AdditiveBlending, depthWrite: false
      });
      materials.push(tm);
      const ts = new THREE.Sprite(tm);
      const sc = 0.25 - t * 0.07;
      ts.scale.set(sc, sc, 1);
      scene.add(ts);
      tailSprites.push({ sprite: ts, lag: (t + 1) * 0.048 });
    }

    group.position.copy(start);
    scene.add(group);

    state.particles.push({
      group, coreMesh, tailSprites, geometries: [], materials, curve, endPos: end, hexColor,
      progress: 0, speed: 0.017 + Math.random() * 0.006, swirlRadius: 0.13, swirlFreq: 9 + Math.random() * 3,
      swirlPhase: Math.random() * Math.PI * 2, impactScale: 0.45, isCenterTarget: true
    });
  }

  function spawnEnergyPulse(fromId, toId, hexColor) {
    if (state.disposed || !state.agents[fromId] || state.activeStreams.length >= 6) return;
    const start = getAgentThoughtOrigin(fromId);
    const isCenterTarget = !(toId && state.agents[toId]);
    const end = isCenterTarget ? new THREE.Vector3(0, 2.46, 0) : getAgentThoughtOrigin(toId);

    if (isCenterTarget) coreTargetColor.setHex(hexColor);
    spawnCoreImpactEffect(start, hexColor, 0.6, false);

    const dir = end.clone().sub(start);
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const arcLift = isCenterTarget ? 1.15 : 1.45;
    const ctrl1 = start.clone().lerp(end, 0.28).add(new THREE.Vector3(0, arcLift, 0)).addScaledVector(perp, 0.35);
    const ctrl2 = start.clone().lerp(end, 0.72).add(new THREE.Vector3(0, arcLift * 0.55, 0)).addScaledVector(perp, -0.22);
    const mainCurve = new THREE.CubicBezierCurve3(start, ctrl1, ctrl2, end);

    const streamGroup = new THREE.Group();
    const geometries = [];
    const materials = [];

    const innerGeo = new THREE.TubeGeometry(mainCurve, 22, 0.016, 6, false);
    const innerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });
    geometries.push(innerGeo); materials.push(innerMat);
    streamGroup.add(new THREE.Mesh(innerGeo, innerMat));

    const outerGeo = new THREE.TubeGeometry(mainCurve, 22, 0.044, 6, false);
    const outerMat = new THREE.MeshBasicMaterial({ color: hexColor, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false });
    geometries.push(outerGeo); materials.push(outerMat);
    streamGroup.add(new THREE.Mesh(outerGeo, outerMat));

    scene.add(streamGroup);
    state.activeStreams.push({
      group: streamGroup, innerMat, outerMat, helixMat: null, geometries, materials,
      born: performance.now(), duration: 1700
    });

    for (let k = 0; k < 2; k++) {
      const pGroup = new THREE.Group();
      const pMats = [];

      const crystalMat = new THREE.MeshBasicMaterial({ color: k === 0 ? 0xffffff : hexColor, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending });
      pMats.push(crystalMat);
      const coreMesh = new THREE.Mesh(sharedGeos.crystalOcta, crystalMat);
      pGroup.add(coreMesh);

      const gMat = new THREE.SpriteMaterial({
        map: textures.limeGlow, color: hexColor, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false
      });
      pMats.push(gMat);
      const gSprite = new THREE.Sprite(gMat);
      const gScale = 0.52 - k * 0.08;
      gSprite.scale.set(gScale, gScale, 1);
      pGroup.add(gSprite);

      const tailSprites = [];
      for (let tr = 0; tr < 2; tr++) {
        const tm = new THREE.SpriteMaterial({
          map: textures.limeGlow, color: hexColor, transparent: true, opacity: 0.55 - tr * 0.2, blending: THREE.AdditiveBlending, depthWrite: false
        });
        pMats.push(tm);
        const ts = new THREE.Sprite(tm);
        const sc = (0.34 - k * 0.04) * (1 - tr * 0.24);
        ts.scale.set(sc, sc, 1);
        ts.visible = false;
        scene.add(ts);
        tailSprites.push({ sprite: ts, lag: (tr + 1) * 0.045 });
      }

      pGroup.position.copy(start);
      pGroup.visible = false;
      scene.add(pGroup);

      state.particles.push({
        group: pGroup, coreMesh, tailSprites, geometries: [], materials: pMats,
        curve: mainCurve, endPos: end, hexColor, progress: -k * 0.16, speed: 0.025,
        swirlRadius: k % 2 === 0 ? 0.08 : 0.14, swirlFreq: 11, swirlPhase: k * 1.6,
        impactScale: k === 0 ? 1.1 : 0.6, isCenterTarget
      });
    }
  }

  function triggerConsensusMergeFinale() {
    if (state.disposed) return;
    const ids = Object.keys(state.agents);
    ids.forEach((id, i) => {
      const ag = state.agents[id];
      if (!ag) return;
      setTimeout(() => { if (!state.disposed) spawnEnergyPulse(id, null, ag.baseColor); }, i * 110);
      setTimeout(() => { if (!state.disposed) spawnEnergyPulse(id, null, 0xc4f135); }, 420 + i * 90);
    });
    setTimeout(() => {
      if (!state.disposed) spawnCoreImpactEffect(new THREE.Vector3(0, 2.46, 0), 0xc4f135, 1.65, true);
    }, 950);
  }

  function clearDynamicEffects() {
    state.activeStreams.forEach(st => {
      scene.remove(st.group);
      st.geometries.forEach(g => g.dispose());
      st.materials.forEach(m => m.dispose());
    });
    state.activeStreams = [];
    state.impactEffects.forEach(ef => {
      scene.remove(ef.group);
      ef.geometries.forEach(g => g.dispose());
      ef.materials.forEach(m => m.dispose());
    });
    state.impactEffects = [];
    state.particles.forEach(p => {
      scene.remove(p.group);
      if (p.tailSprites) p.tailSprites.forEach(ts => scene.remove(ts.sprite));
      if (p.geometries) p.geometries.forEach(g => g.dispose());
      if (p.materials) p.materials.forEach(m => m.dispose());
    });
    state.particles = [];
  }

  function clearAgents() {
    for (const a of Object.values(state.agents)) {
      scene.remove(a.rootGroup);
      if (a.spotLight) scene.remove(a.spotLight);
      if (a.spotTarget) scene.remove(a.spotTarget);
      disposeObject3D(a.rootGroup);
    }
    for (const tr of state.deskTracks) { scene.remove(tr); disposeObject3D(tr); }
    state.deskTracks = [];
    for (const tp of state.trackPulses) { scene.remove(tp.mesh); disposeObject3D(tp.mesh); }
    state.trackPulses = [];
    clearDynamicEffects();
    state.agents = {};
  }

  function rebuildAgents(participants) {
    clearAgents();
    const list = Array.isArray(participants) ? participants : [];
    const count = list.length;
    if (!count) return;

    const seatRadius = 4.38;
    const angleLayouts = {
      1: [-Math.PI * 0.50],
      2: [-Math.PI * 0.70, -Math.PI * 0.30],
      3: [-Math.PI * 0.78, -Math.PI * 0.50, -Math.PI * 0.22],
      4: [-Math.PI * 0.84, -Math.PI * 0.61, -Math.PI * 0.39, -Math.PI * 0.16]
    };
    const angles = angleLayouts[count] || angleLayouts[4];

    list.forEach((p, idx) => {
      const vis = visualFor(p.engine);
      const angle = angles[idx % angles.length];
      const x = Math.cos(angle) * seatRadius;
      const z = Math.sin(angle) * seatRadius;

      const rootGroup = new THREE.Group();
      rootGroup.position.set(x, 0.15, z);
      rootGroup.lookAt(0, 0.15, 0);

      rootGroup.add(buildExecutiveChair(vis.hex));

      const fig = buildBespokeAgentFigure(p.engine, textures);
      fig.figureGroup.position.set(0, 0.88, 0.04);
      rootGroup.add(fig.figureGroup);

      const props = buildPersonalDeskProps(p.name || vis.label, p.engine, vis.color, vis.hex, idx, textures);
      rootGroup.add(props.group);

      const trackMat = new THREE.MeshBasicMaterial({ color: vis.hex, transparent: true, opacity: 0.30 });
      const trackMesh = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.008, 1.94), trackMat);
      trackMesh.position.set(Math.cos(angle) * 2.15, 1.586, Math.sin(angle) * 2.15);
      trackMesh.lookAt(0, 1.586, 0);
      scene.add(trackMesh);
      state.deskTracks.push(trackMesh);

      const pulseMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.018, 0.24),
        new THREE.MeshBasicMaterial({ color: vis.hex, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
      );
      pulseMesh.position.set(Math.cos(angle) * 3.05, 1.592, Math.sin(angle) * 3.05);
      pulseMesh.lookAt(0, 1.592, 0);
      scene.add(pulseMesh);
      state.trackPulses.push({ agentId: p.id, mesh: pulseMesh, angle, progress: Math.random() });

      const statusRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.80, 0.028, 12, 48),
        new THREE.MeshBasicMaterial({ color: vis.hex, transparent: true, opacity: 0.36 })
      );
      statusRing.rotation.x = Math.PI / 2;
      statusRing.position.set(0, 0.02, -0.05);
      rootGroup.add(statusRing);

      const seatGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.05, 2.05),
        new THREE.MeshBasicMaterial({
          map: textures.limeGlow, color: vis.hex, transparent: true, opacity: 0.16,
          blending: THREE.AdditiveBlending, depthWrite: false
        })
      );
      seatGlow.rotation.x = -Math.PI / 2;
      seatGlow.position.set(0, 0.014, -0.05);
      rootGroup.add(seatGlow);

      const hitBox = new THREE.Mesh(
        new THREE.CylinderGeometry(0.86, 0.86, 3.05, 12),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitBox.position.set(0, 1.55, 0);
      hitBox.userData = { participantId: p.id };
      rootGroup.add(hitBox);

      scene.add(rootGroup);

      const agentObj = {
        id: p.id,
        engine: p.engine,
        name: p.name || vis.label,
        rootGroup,
        figureGroup: fig.figureGroup,
        torsoGroup: fig.torsoGroup,
        headGroup: fig.headGroup,
        logoGroup: fig.logoGroup,
        leftArm: fig.leftArm,
        rightArm: fig.rightArm,
        floatingParts: fig.floatingParts,
        face: fig.face,
        statusRing,
        seatGlowMat: seatGlow.material,
        holoScreenMat: props.screenMat,
        holoSideWingMat: props.sideWingMat,
        holoKbMat: props.kbMat,
        trackMat,
        hitBox,
        spotLight: null,
        spotTarget: null,
        seatPos: new THREE.Vector3(x, 0.15, z),
        seatAngle: angle,
        baseColor: vis.glowHex,
        state: 'idle',
        lastFaceAt: 0
      };
      updateAgentFaceCanvas(agentObj, 0, 0, null);
      state.agents[p.id] = agentObj;
    });

    renderer.shadowMap.needsUpdate = true;
    applyCameraGoal(true);
  }

  function focusCameraOn(participantId, closePortrait = false) {
    const a = state.agents[participantId];
    if (!a) return;
    state.manualOrbit = false;
    const dirToCenter = new THREE.Vector3(0, 0, 0).sub(a.seatPos).normalize();
    const dist = closePortrait ? 3.25 : 4.75;
    const heightY = closePortrait ? 2.74 : 3.22;
    const sideOffset = new THREE.Vector3(-dirToCenter.z, 0, dirToCenter.x).multiplyScalar(closePortrait ? 0.14 : 0.65);

    state.camGoalPos.copy(a.seatPos).add(dirToCenter.multiplyScalar(dist)).add(sideOffset);
    state.camGoalPos.y = heightY;
    state.camGoalTarget.copy(a.seatPos);
    state.camGoalTarget.y = closePortrait ? 2.34 : 2.20;
  }

  function applyCameraGoal(instant = false) {
    if (state.focusedId && state.agents[state.focusedId]) {
      focusCameraOn(state.focusedId, true);
    } else if (state.cameraMode === 'front') {
      state.camGoalPos.set(0, 3.35, 7.65);
      state.camGoalTarget.set(0, 2.02, -1.65);
    } else if (state.cameraMode === 'iso') {
      state.camGoalPos.set(7.4, 6.6, 7.4);
      state.camGoalTarget.set(0, 1.68, -0.75);
    } else if (state.cameraMode === 'top') {
      state.camGoalPos.set(0, 12.2, 2.4);
      state.camGoalTarget.set(0, 1.25, -1.1);
    } else if ((state.runningIds || []).length >= 2) {
      // Paralel çalışmada tüm robotları ve yanlarındaki canlı balonları birlikte gösterecek geniş açı
      state.camGoalPos.set(0, 3.85, 8.35);
      state.camGoalTarget.set(0, 2.08, -1.65);
    } else if (state.speakingId && state.agents[state.speakingId]) {
      focusCameraOn(state.speakingId, false);
    } else {
      state.camGoalPos.set(0.35, 3.45, 7.55);
      state.camGoalTarget.set(0, 2.02, -1.65);
    }

    if (instant) {
      camera.position.copy(state.camGoalPos);
      state.camTarget.copy(state.camGoalTarget);
      camera.lookAt(state.camTarget);
    }
  }

  function setCameraMode(mode, instant = false) {
    state.cameraMode = ['director', 'front', 'iso', 'top'].includes(mode) ? mode : 'director';
    state.manualOrbit = false;
    applyCameraGoal(instant);
  }

  function playReveal() {
    state.revealUntil = performance.now() + 1450;
    state.manualOrbit = false;
    camera.position.set(0, 8.2, 13.4);
    applyCameraGoal(false);
    Object.keys(state.agents).forEach((id, idx) => {
      setTimeout(() => {
        if (!state.disposed && state.agents[id]) {
          spawnEnergyPulse(id, null, state.agents[id].baseColor);
        }
      }, idx * 200);
    });
  }

  function syncState(payload = {}) {
    const {
      councilId = '',
      participants = [],
      speakingId = null,
      runningIds = [],
      focusedId = null,
      phase = 'draft',
      phaseLabel = 'Konsey hazır',
      title = 'Zihin Konseyi',
      round = 0,
      consensusPct = 0,
      consensus = false,
      voteLabel = '',
      voteRatio = '',
      voteOutcome = '',
      latestMessage = null,
      prevSpeakerId = null
    } = payload;

    const switchedCouncil = Boolean(councilId && councilId !== state.lastCouncilId);
    const prevPhase = switchedCouncil ? '' : state.lastPhase;
    const prevRunKey = (state.runningIds || []).join(',');
    state.lastCouncilId = councilId || '';
    state.lastPhase = phase;
    state.phase = phase;
    state.phaseLabel = phaseLabel;
    state.title = title;
    state.round = round;
    state.consensusPct = consensusPct;
    state.voteLabel = voteLabel;
    state.voteRatio = voteRatio;
    state.voteOutcome = voteOutcome;
    state.runningIds = Array.isArray(runningIds) ? runningIds : [];
    state.participantCount = participants.length;

    const sig = participants.map(p => `${p.id}:${p.engine}:${p.name}`).join('|');
    if (sig !== state.rosterSig) {
      state.rosterSig = sig;
      rebuildAgents(participants);
    }

    const prevSpeak = state.speakingId;
    const prevFocus = state.focusedId;
    state.speakingId = speakingId || null;
    state.focusedId = focusedId || null;

    for (const p of participants) {
      const a = state.agents[p.id];
      if (!a) continue;
      let visualState = 'idle';
      if (p.status === 'failed') visualState = 'failed';
      else if (p.status === 'running') visualState = 'thinking';
      else if (p.id === state.speakingId) {
        if (latestMessage?.verdict === 'object') visualState = 'objecting';
        else if (latestMessage?.verdict === 'agree') visualState = 'approved';
        else visualState = 'speaking';
      } else if (phase === 'done' && consensusPct >= 100) visualState = 'approved';
      else if (p.lastVerdict === 'object') visualState = 'objecting';
      else if (p.lastVerdict === 'agree') visualState = 'approved';
      a.state = visualState;
    }

    if (switchedCouncil) {
      state.lastMsgId = latestMessage?.id || '';
    } else if (latestMessage && latestMessage.id && latestMessage.id !== state.lastMsgId) {
      state.lastMsgId = latestMessage.id;
      if (latestMessage.by && state.agents[latestMessage.by]) {
        const col = latestMessage.verdict === 'object' ? 0xfb7185 : latestMessage.verdict === 'agree' ? 0xc4f135 : state.agents[latestMessage.by].baseColor;
        const targetId = latestMessage.kind === 'review' && prevSpeakerId && prevSpeakerId !== latestMessage.by && state.agents[prevSpeakerId] ? prevSpeakerId : null;
        spawnEnergyPulse(latestMessage.by, targetId, col);
        if (targetId) {
          const fromId = latestMessage.by;
          setTimeout(() => { if (!state.disposed && state.agents[fromId]) spawnEnergyPulse(fromId, null, col); }, 250);
        }
      }
    }

    if (phase === 'done' && consensus && councilId && prevPhase && prevPhase !== 'done' && state.consensusFinaleDoneFor !== councilId) {
      state.consensusFinaleDoneFor = councilId;
      triggerConsensusMergeFinale();
    }

    if (prevFocus !== state.focusedId || (state.cameraMode === 'director' && (prevSpeak !== state.speakingId || prevRunKey !== state.runningIds.join(',')) && !state.manualOrbit)) {
      applyCameraGoal(false);
    }
  }

  // ==================== POINTER & RAYCAST ====================
  let moved = false;
  const domEl = renderer.domElement;

  const updateManualCamera = () => {
    const { radius, theta, phi } = state.spherical;
    state.camGoalPos.set(
      state.camTarget.x + radius * Math.sin(phi) * Math.sin(theta),
      state.camTarget.y + radius * Math.cos(phi),
      state.camTarget.z + radius * Math.sin(phi) * Math.cos(theta)
    );
  };

  const hitTest = (clientX, clientY) => {
    const rect = domEl.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const boxes = Object.values(state.agents).map(a => a.hitBox);
    const hits = raycaster.intersectObjects(boxes, false);
    return hits.length ? hits[0].object.userData.participantId : null;
  };

  const onMouseDown = e => {
    state.isDragging = true;
    moved = false;
    state.dragStart = { x: e.clientX, y: e.clientY };
    const offset = camera.position.clone().sub(state.camTarget);
    state.spherical.radius = offset.length();
    state.spherical.theta = Math.atan2(offset.x, offset.z);
    state.spherical.phi = Math.acos(Math.max(-1, Math.min(1, offset.y / Math.max(0.01, state.spherical.radius))));
  };

  const onMouseMove = e => {
    if (state.disposed) return;
    if (!state.isDragging) {
      if (e.target !== domEl) {
        if (state.hoveredId) { state.hoveredId = null; domEl.style.cursor = 'grab'; }
        return;
      }
      const hov = hitTest(e.clientX, e.clientY);
      state.hoveredId = hov;
      domEl.style.cursor = hov ? 'pointer' : 'grab';
      return;
    }
    const dx = e.clientX - state.dragStart.x;
    const dy = e.clientY - state.dragStart.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      moved = true;
      state.manualOrbit = true;
    }
    state.dragStart = { x: e.clientX, y: e.clientY };
    state.spherical.theta -= dx * 0.007;
    state.spherical.phi = Math.max(0.25, Math.min(1.42, state.spherical.phi - dy * 0.006));
    updateManualCamera();
  };

  const onMouseUp = e => {
    if (state.isDragging && !moved) {
      const clicked = hitTest(e.clientX, e.clientY);
      if (clicked && typeof onSelectParticipant === 'function') onSelectParticipant(clicked);
    }
    state.isDragging = false;
  };

  const onWheel = e => {
    e.preventDefault();
    state.manualOrbit = true;
    const offset = camera.position.clone().sub(state.camTarget);
    const curLen = Math.max(0.01, offset.length());
    state.spherical.radius = Math.max(3.4, Math.min(16.5, curLen + e.deltaY * 0.008));
    state.spherical.theta = Math.atan2(offset.x, offset.z);
    state.spherical.phi = Math.acos(Math.max(-1, Math.min(1, offset.y / curLen)));
    updateManualCamera();
  };

  domEl.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  domEl.addEventListener('wheel', onWheel, { passive: false });

  const resize = () => {
    if (state.disposed) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w < 10 || h < 10) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  window.addEventListener('resize', resize);

  // ==================== ANİMASYON DÖNGÜSÜ (60fps optimize, sıfır GC tahsisi) ====================
  const upRef = new THREE.Vector3(0, 1, 0);
  const _tmpPt = new THREE.Vector3();
  const _tmpTan = new THREE.Vector3();
  const _tmpBi = new THREE.Vector3();
  const _tmpNorm = new THREE.Vector3();
  const _tmpTail = new THREE.Vector3();
  const _tmpProj = new THREE.Vector3();

  function emitScreenAnchors() {
    if (typeof onProjectAnchors !== 'function') return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w < 40 || h < 40) return;
    const agents = Object.values(state.agents);
    if (!agents.length) return;
    const anchors = [];
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      _tmpProj.set(a.seatPos.x, a.seatPos.y + 2.58, a.seatPos.z);
      _tmpProj.project(camera);
      const visible = _tmpProj.z >= -1 && _tmpProj.z <= 1;
      const sx = (_tmpProj.x * 0.5 + 0.5) * w;
      const sy = (-_tmpProj.y * 0.5 + 0.5) * h;
      const side = sx < w * 0.5 ? 'left' : 'right';
      anchors.push({ id: a.id, x: sx, y: sy, width: w, height: h, visible, side });
    }
    onProjectAnchors(anchors);
  }

  renderer.setAnimationLoop(() => {
    if (state.disposed || document.hidden) return;
    timer.update();
    const dt = Math.min(0.05, Math.max(0.001, timer.getDelta()));
    const step60 = dt * 60;
    const t = timer.getElapsed();
    const nowMs = performance.now();

    if (nowMs - state.lastWallUpdate > 260) {
      state.lastWallUpdate = nowMs;
      updateDynamicWallScreen(t);
    }

    // 1. Kamera sinematik geçişi (kare hızından bağımsız yumuşak sönümleme)
    const camRate = nowMs < state.revealUntil ? 2.6 : 3.5;
    const lerpAmt = 1 - Math.exp(-camRate * dt);
    camera.position.lerp(state.camGoalPos, lerpAmt);
    state.camTarget.lerp(state.camGoalTarget, Math.min(1, lerpAmt * 1.15));
    camera.lookAt(state.camTarget);

    // 2. Merkezi sentez çekirdeği & yükselen tarama halkaları
    state.corePulseEnergy = Math.max(0, state.corePulseEnergy * Math.pow(0.94, step60));
    const energyBoost = (state.speakingId ? 2.2 : 1.0) + state.corePulseEnergy * 2.0;
    coreIco.rotation.y += 0.008 * energyBoost * step60;
    coreIco.rotation.x += 0.004 * energyBoost * step60;
    innerCore.rotation.y -= 0.022 * energyBoost * step60;
    innerCore.rotation.z += 0.01 * energyBoost * step60;
    coreIco.scale.setScalar(1.0 + state.corePulseEnergy * 0.22);
    innerCore.scale.setScalar(1.0 + state.corePulseEnergy * 0.34);
    hudDisc1.rotation.z -= 0.009 * energyBoost * step60;
    hudDisc2.rotation.z += 0.012 * energyBoost * step60;
    orbitRing1.rotation.z += 0.012 * energyBoost * step60;
    orbitRing1.rotation.x = Math.sin(t * 0.7) * 0.45;
    orbitRing2.rotation.y -= 0.014 * energyBoost * step60;
    nodeOrbit.rotation.y += 0.018 * energyBoost * step60;
    coreGroup.position.y = 2.46 + Math.sin(t * 1.9) * 0.075;

    if (!state.speakingId && state.corePulseEnergy < 0.05) {
      coreTargetColor.setHex(0xc4f135);
    }
    const colorLerp = 1 - Math.exp(-4.2 * dt);
    coreLight.color.lerp(coreTargetColor, colorLerp);
    coreLight.intensity = 22 + state.corePulseEnergy * 30;
    coreFlare.material.color.lerp(coreTargetColor, colorLerp);
    const fScale = (state.speakingId ? 1.95 : 1.55) + Math.sin(t * 4.5) * 0.14 + state.corePulseEnergy * 0.9;
    coreFlare.scale.set(fScale, fScale, 1);
    coreFlare.material.opacity = Math.min(0.95, 0.52 + state.corePulseEnergy * 0.35);

    holoScanRings.forEach(sr => {
      const p = (t * 0.28 + sr.phase) % 1;
      sr.mesh.position.y = 1.59 + p * 1.52;
      const sc = 0.85 + p * 0.55;
      sr.mesh.scale.set(sc, sc, 1);
      sr.mesh.material.opacity = Math.sin(p * Math.PI) * 0.42;
    });

    ceilingRingGroup.rotation.y = t * 0.05;
    monolithLeds.forEach(l => {
      l.mat.opacity = 0.25 + 0.65 * Math.abs(Math.sin(t * 1.8 + l.phase));
    });

    // Plazma düşünce yayları
    for (let i = state.activeStreams.length - 1; i >= 0; i--) {
      const st = state.activeStreams[i];
      const age = (nowMs - st.born) / st.duration;
      if (age >= 1) {
        scene.remove(st.group);
        st.geometries.forEach(g => g.dispose());
        st.materials.forEach(m => m.dispose());
        state.activeStreams.splice(i, 1);
      } else {
        const env = age < 0.14 ? (age / 0.14) : Math.pow(1 - (age - 0.14) / 0.86, 1.35);
        const shimmer = 0.86 + 0.14 * Math.sin(t * 18 + i * 2);
        st.innerMat.opacity = 0.82 * env * shimmer;
        st.outerMat.opacity = 0.40 * env * shimmer;
        if (st.helixMat) st.helixMat.opacity = 0.65 * env;
      }
    }

    // Düşünen veya konuşan motorlardan merkeze akan akıcı fikir kıvılcımları
    if (nowMs - state.lastAmbientThoughtEmit > 680) {
      state.lastAmbientThoughtEmit = nowMs;
      Object.values(state.agents).forEach(ag => {
        const isSpk = state.speakingId === ag.id;
        const isThk = ag.state === 'thinking';
        if (isSpk || (isThk && Math.random() < 0.5)) {
          const moteColor = ag.state === 'objecting' ? 0xf43f5e : ag.baseColor;
          spawnAmbientThoughtMote(ag.id, moteColor);
        }
      });
    }

    // Masa içi fiber-optik veri yollarında çekirdeğe akan ışık darbeleri
    state.trackPulses.forEach(tp => {
      const ag = state.agents[tp.agentId];
      const isActive = state.speakingId === tp.agentId || ag?.state === 'thinking';
      tp.progress = (tp.progress + (isActive ? 0.022 : 0.005) * step60) % 1;
      const r = 3.08 - tp.progress * 1.90;
      tp.mesh.position.set(Math.cos(tp.angle) * r, 1.592, Math.sin(tp.angle) * r);
      tp.mesh.material.opacity = isActive ? (0.45 + Math.sin(tp.progress * Math.PI) * 0.55) : 0.14;
    });

    // 3. Karakterlerin nefes, gövde, baş, kol-bilek ve OLED yüz animasyonları
    let anyActiveAgent = false;
    const armK = 1 - Math.exp(-6.0 * dt);
    const slowK = 1 - Math.exp(-4.2 * dt);
    Object.values(state.agents).forEach((a, idx) => {
      const isSpeaking = state.speakingId === a.id;
      const isThinking = a.state === 'thinking';
      const isObjecting = a.state === 'objecting';
      const isApproved = a.state === 'approved';
      const isHovered = state.hoveredId === a.id || state.focusedId === a.id;
      if (isSpeaking || isThinking) anyActiveAgent = true;

      a.logoGroup.rotation.y = t * (isSpeaking ? 2.4 : isThinking ? 1.7 : 0.75) + idx;
      a.logoGroup.position.y = 0.80 + Math.sin(t * (isSpeaking ? 4.5 : 2.1) + idx) * 0.048;

      if (a.floatingParts?.length) {
        a.floatingParts.forEach(fp => {
          if (fp.type === 'bob') fp.mesh.position.y = fp.baseY + Math.sin(t * 2.6 + fp.phase) * 0.045;
        });
      }

      const floatAmp = a.engine === 'gemini' ? 0.085 : 0.020;
      const speakLift = isSpeaking ? 0.042 : 0;
      a.figureGroup.position.y = 0.88 + Math.sin(t * 2.1 + idx * 1.4) * floatAmp + speakLift;

      const targetLean = isSpeaking ? 0.11 : isThinking ? 0.075 : 0;
      a.torsoGroup.rotation.x += (targetLean - a.torsoGroup.rotation.x) * slowK;

      const breath = 1.0 + Math.sin(t * 2.3 + idx * 1.3) * 0.012;
      a.torsoGroup.scale.set(1.0 + (breath - 1.0) * 0.6, breath, 1.0);
      const targetTorsoYaw = isSpeaking ? Math.sin(t * 1.9 + idx) * 0.065 : isObjecting ? -0.06 : 0;
      a.torsoGroup.rotation.y += (targetTorsoYaw - a.torsoGroup.rotation.y) * slowK;

      let targetYaw = Math.sin(t * 0.7 + idx) * 0.07;
      if (state.speakingId && !isSpeaking && state.agents[state.speakingId]) {
        const sp = state.agents[state.speakingId];
        const diffAngle = sp.seatAngle - a.seatAngle;
        targetYaw = Math.max(-0.48, Math.min(0.48, -diffAngle * 0.52));
      }
      a.headGroup.rotation.y += (targetYaw - a.headGroup.rotation.y) * slowK;

      const targetPitch = isSpeaking
        ? Math.sin(t * 6.5) * 0.065
        : isThinking
          ? 0.16 + Math.sin(t * 2.5) * 0.03
          : isApproved
            ? Math.sin(t * 4) * 0.06
            : 0;
      a.headGroup.rotation.x += (targetPitch - a.headGroup.rotation.x) * armK;
      a.headGroup.rotation.z = isObjecting ? Math.sin(t * 5) * 0.06 : isThinking ? -0.06 : Math.sin(t * 1.1 + idx) * 0.025;

      const rW = a.rightArm.wristPivot;
      const lW = a.leftArm.wristPivot;
      if (isObjecting) {
        a.rightArm.shoulderPivot.rotation.x += (-0.64 + Math.sin(t * 7.5) * 0.11 - a.rightArm.shoulderPivot.rotation.x) * armK;
        a.rightArm.shoulderPivot.rotation.z += (-0.12 - a.rightArm.shoulderPivot.rotation.z) * armK;
        a.rightArm.elbowPivot.rotation.x += (-0.48 - a.rightArm.elbowPivot.rotation.x) * armK;
        a.rightArm.elbowPivot.rotation.y += (0.08 - a.rightArm.elbowPivot.rotation.y) * armK;
        a.leftArm.shoulderPivot.rotation.x += (-0.22 + Math.cos(t * 5) * 0.05 - a.leftArm.shoulderPivot.rotation.x) * armK;
        a.leftArm.shoulderPivot.rotation.z += (0.06 - a.leftArm.shoulderPivot.rotation.z) * armK;
        a.leftArm.elbowPivot.rotation.x += (-0.16 - a.leftArm.elbowPivot.rotation.x) * armK;
        if (rW) { rW.rotation.z += (-0.42 - rW.rotation.z) * armK; rW.rotation.x += (-0.25 + Math.sin(t * 7.5) * 0.08 - rW.rotation.x) * armK; }
        if (lW) lW.rotation.z += (0.12 - lW.rotation.z) * armK;
      } else if (isSpeaking) {
        a.rightArm.shoulderPivot.rotation.x += (-0.40 + Math.sin(t * 3.6) * 0.13 - a.rightArm.shoulderPivot.rotation.x) * armK;
        a.rightArm.shoulderPivot.rotation.z += (-0.20 + Math.cos(t * 2.4) * 0.05 - a.rightArm.shoulderPivot.rotation.z) * armK;
        a.rightArm.elbowPivot.rotation.x += (-0.34 + Math.sin(t * 4.4) * 0.11 - a.rightArm.elbowPivot.rotation.x) * armK;
        a.rightArm.elbowPivot.rotation.y += (0.20 - a.rightArm.elbowPivot.rotation.y) * armK;
        a.leftArm.shoulderPivot.rotation.x += (-0.26 + Math.cos(t * 3.2) * 0.11 - a.leftArm.shoulderPivot.rotation.x) * armK;
        a.leftArm.shoulderPivot.rotation.z += (0.14 - a.leftArm.shoulderPivot.rotation.z) * armK;
        a.leftArm.elbowPivot.rotation.x += (-0.22 + Math.cos(t * 3.9) * 0.09 - a.leftArm.elbowPivot.rotation.x) * armK;
        if (rW) { rW.rotation.z += (0.62 + Math.sin(t * 3.6) * 0.12 - rW.rotation.z) * armK; rW.rotation.x += (0.10 - rW.rotation.x) * armK; }
        if (lW) { lW.rotation.z += (-0.38 - lW.rotation.z) * armK; lW.rotation.x += (0.06 - lW.rotation.x) * armK; }
      } else if (isThinking) {
        a.rightArm.shoulderPivot.rotation.x += (-0.66 - a.rightArm.shoulderPivot.rotation.x) * armK;
        a.rightArm.shoulderPivot.rotation.z += (0.24 - a.rightArm.shoulderPivot.rotation.z) * armK;
        a.rightArm.elbowPivot.rotation.x += (-0.54 - a.rightArm.elbowPivot.rotation.x) * armK;
        a.rightArm.elbowPivot.rotation.y += (-0.54 - a.rightArm.elbowPivot.rotation.y) * armK;
        a.leftArm.shoulderPivot.rotation.x += (-0.18 + Math.sin(t * 6.5 + idx) * 0.035 - a.leftArm.shoulderPivot.rotation.x) * armK;
        a.leftArm.shoulderPivot.rotation.z += (0.04 - a.leftArm.shoulderPivot.rotation.z) * armK;
        a.leftArm.elbowPivot.rotation.x += (-0.14 - a.leftArm.elbowPivot.rotation.x) * armK;
        if (rW) { rW.rotation.z += (0.28 - rW.rotation.z) * armK; rW.rotation.x += (-0.18 - rW.rotation.x) * armK; }
        if (lW) { lW.rotation.z += (0 - lW.rotation.z) * armK; lW.rotation.x += (Math.sin(t * 9 + idx) * 0.08 - lW.rotation.x) * armK; }
      } else if (isApproved) {
        a.rightArm.shoulderPivot.rotation.x += (-0.28 + Math.sin(t * 2.6 + idx) * 0.05 - a.rightArm.shoulderPivot.rotation.x) * slowK;
        a.rightArm.shoulderPivot.rotation.z += (-0.14 - a.rightArm.shoulderPivot.rotation.z) * slowK;
        a.rightArm.elbowPivot.rotation.x += (-0.24 - a.rightArm.elbowPivot.rotation.x) * slowK;
        a.rightArm.elbowPivot.rotation.y += (0.12 - a.rightArm.elbowPivot.rotation.y) * slowK;
        a.leftArm.shoulderPivot.rotation.x += (-0.28 + Math.sin(t * 2.6 + idx) * 0.05 - a.leftArm.shoulderPivot.rotation.x) * slowK;
        a.leftArm.shoulderPivot.rotation.z += (0.14 - a.leftArm.shoulderPivot.rotation.z) * slowK;
        a.leftArm.elbowPivot.rotation.x += (-0.24 - a.leftArm.elbowPivot.rotation.x) * slowK;
        if (rW) { rW.rotation.z += (0.48 - rW.rotation.z) * slowK; rW.rotation.x += (0 - rW.rotation.x) * slowK; }
        if (lW) { lW.rotation.z += (-0.48 - lW.rotation.z) * slowK; lW.rotation.x += (0 - lW.rotation.x) * slowK; }
      } else {
        const sway = Math.sin(t * 1.8 + idx) * 0.025;
        a.rightArm.shoulderPivot.rotation.x += (-0.09 + sway - a.rightArm.shoulderPivot.rotation.x) * slowK;
        a.rightArm.shoulderPivot.rotation.z += (-0.03 - a.rightArm.shoulderPivot.rotation.z) * slowK;
        a.rightArm.elbowPivot.rotation.x += (-0.13 - a.rightArm.elbowPivot.rotation.x) * slowK;
        a.rightArm.elbowPivot.rotation.y += (0 - a.rightArm.elbowPivot.rotation.y) * slowK;
        a.leftArm.shoulderPivot.rotation.x += (-0.09 - sway - a.leftArm.shoulderPivot.rotation.x) * slowK;
        a.leftArm.shoulderPivot.rotation.z += (0.03 - a.leftArm.shoulderPivot.rotation.z) * slowK;
        a.leftArm.elbowPivot.rotation.x += (-0.13 - a.leftArm.elbowPivot.rotation.x) * slowK;
        if (rW) { rW.rotation.z += (0 - rW.rotation.z) * slowK; rW.rotation.x += (0 - rW.rotation.x) * slowK; }
        if (lW) { lW.rotation.z += (0 - lW.rotation.z) * slowK; lW.rotation.x += (0 - lW.rotation.x) * slowK; }
      }

      const faceInterval = (isSpeaking || isThinking) ? 140 : 420;
      if (nowMs - (a.lastFaceAt || 0) > faceInterval) {
        a.lastFaceAt = nowMs;
        updateAgentFaceCanvas(a, t, targetYaw, state.speakingId);
      }

      a.statusRing.material.opacity = isSpeaking ? (0.82 + Math.sin(t * 8) * 0.18) : isHovered ? 0.78 : isThinking ? 0.62 : 0.28;
      const ringScale = isSpeaking ? 1.14 + Math.sin(t * 6) * 0.05 : isHovered ? 1.08 : 1.0;
      a.statusRing.scale.set(ringScale, ringScale, 1);

      if (a.seatGlowMat) a.seatGlowMat.opacity = isSpeaking ? 0.42 : isHovered ? 0.30 : isThinking ? 0.24 : 0.13;
      a.holoScreenMat.opacity = (isSpeaking || isThinking) ? 1.0 : 0.78;
      if (a.holoSideWingMat) a.holoSideWingMat.opacity = isSpeaking ? 1.0 : 0.88;
      a.holoKbMat.opacity = isThinking ? (0.38 + Math.sin(t * 8) * 0.15) : isSpeaking ? 0.28 : 0.14;
      a.trackMat.opacity = isSpeaking ? (0.88 + Math.sin(t * 10) * 0.12) : isThinking ? (0.50 + Math.sin(t * 5) * 0.15) : 0.24;
    });

    // 4. Kuyruklu sarmal düşünce paketleri (sıfır geçici Vector3 tahsisi)
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.progress += p.speed * step60;
      if (p.progress >= 1) {
        spawnCoreImpactEffect(p.endPos, p.hexColor, p.impactScale || 0.75, p.isCenterTarget !== false);
        if (p.isCenterTarget) coreTargetColor.setHex(p.hexColor);
        scene.remove(p.group);
        if (p.tailSprites) p.tailSprites.forEach(ts => scene.remove(ts.sprite));
        if (p.materials) p.materials.forEach(m => m.dispose());
        state.particles.splice(i, 1);
      } else if (p.progress > 0) {
        p.group.visible = true;
        p.curve.getPoint(p.progress, _tmpPt);
        p.curve.getTangent(p.progress, _tmpTan).normalize();
        _tmpBi.crossVectors(_tmpTan, upRef).normalize();
        _tmpNorm.crossVectors(_tmpBi, _tmpTan).normalize();
        const swirlEnv = Math.sin(p.progress * Math.PI);
        const ang = p.progress * p.swirlFreq + p.swirlPhase;
        _tmpPt.addScaledVector(_tmpBi, Math.cos(ang) * p.swirlRadius * swirlEnv);
        _tmpPt.addScaledVector(_tmpNorm, Math.sin(ang) * p.swirlRadius * swirlEnv);

        p.group.position.copy(_tmpPt);
        if (p.coreMesh) {
          p.coreMesh.rotation.y += 0.18 * step60;
          p.coreMesh.rotation.x += 0.12 * step60;
        }
        p.group.scale.setScalar(0.72 + swirlEnv * 0.52);

        if (p.tailSprites) {
          for (let j = 0; j < p.tailSprites.length; j++) {
            const ts = p.tailSprites[j];
            const tp = p.progress - ts.lag;
            if (tp > 0 && tp < 1) {
              ts.sprite.visible = true;
              p.curve.getPoint(tp, _tmpTail);
              const tEnv = Math.sin(tp * Math.PI);
              const tang = tp * p.swirlFreq + p.swirlPhase;
              _tmpTail.addScaledVector(_tmpBi, Math.cos(tang) * p.swirlRadius * tEnv);
              _tmpTail.addScaledVector(_tmpNorm, Math.sin(tang) * p.swirlRadius * tEnv);
              ts.sprite.position.copy(_tmpTail);
            } else {
              ts.sprite.visible = false;
            }
          }
        }
      } else {
        p.group.visible = false;
      }
    }

    // 5. Çekirdek birleşme şok halkaları ve kıvılcım patlamaları
    for (let i = state.impactEffects.length - 1; i >= 0; i--) {
      const ef = state.impactEffects[i];
      ef.progress += ef.speed * step60;
      if (ef.progress >= 1) {
        scene.remove(ef.group);
        ef.materials.forEach(m => m.dispose());
        state.impactEffects.splice(i, 1);
      } else {
        const easeOut = 1 - Math.pow(1 - ef.progress, 3);
        const fade = Math.pow(1 - ef.progress, 1.6);

        ef.rings.forEach(r => {
          const sc = 0.4 + easeOut * r.maxScale;
          r.mesh.scale.set(sc, sc, sc);
          r.mesh.rotation.z += 0.04 * step60;
          r.mat.opacity = 0.80 * fade;
        });

        const fSc = ef.baseFlashScale * (0.65 + easeOut * 1.4);
        ef.flashSprite.scale.set(fSc, fSc, 1);
        ef.flashMat.opacity = 0.85 * fade;

        if (ef.sparks.length) ef.sparks[0].mat.opacity = fade;
        const drag = Math.pow(0.96, step60);
        ef.sparks.forEach(sp => {
          sp.mesh.position.addScaledVector(sp.vel, step60);
          sp.vel.multiplyScalar(drag);
          sp.mesh.scale.setScalar(Math.max(0.01, fade));
        });
      }
    }

    ambientParticles.rotation.y = t * 0.025;
    risingEmbers.rotation.y = -t * 0.035;
    risingEmbers.position.y = Math.sin(t * 0.6) * 0.22;

    if (anyActiveAgent && (++shadowFrameTick % 8 === 0)) {
      renderer.shadowMap.needsUpdate = true;
    }

    renderer.render(scene, camera);

    if (typeof onProjectAnchors === 'function' && nowMs - state.lastAnchorEmit > 45) {
      state.lastAnchorEmit = nowMs;
      emitScreenAnchors();
    }
  });

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    stopThemeListener();
    renderer.setAnimationLoop(null);
    timer.disconnect();
    ro.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    domEl.removeEventListener('mousedown', onMouseDown);
    domEl.removeEventListener('wheel', onWheel);
    clearAgents();
    disposeObject3D(scene);
    for (const geo of Object.values(sharedGeos)) geo.dispose();
    for (const tex of Object.values(textures)) tex.dispose();
    envObj.renderTarget.dispose();
    renderer.dispose();
    domEl.remove();
  }

  return {
    syncState,
    setCameraMode,
    playReveal,
    resize,
    spawnEnergyPulse,
    triggerConsensusMergeFinale,
    getCameraMode: () => state.cameraMode,
    dispose
  };
}

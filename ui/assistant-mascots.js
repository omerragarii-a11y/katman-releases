// Katman Akıllı Asistan için 8 özgün, insan-dışı, çerçevesiz 3B/likit maskot + 6 canlı animasyon stili.
import { esc } from './shared.js';

export const MASCOT_ANIMATIONS = [
  { id: 'idle', label: 'Nefes', hint: 'Doğal yüzme ve göz kırpma' },
  { id: 'listening', label: 'Dinleme', hint: 'Dikkat kesilme ve ses halkası' },
  { id: 'thinking', label: 'Düşünme', hint: 'Analiz salınımı ve parıltı' },
  { id: 'talking', label: 'Konuşma', hint: 'Canlı ağız hareketi ve ritim' },
  { id: 'working', label: 'Çalışma', hint: 'Odaklı enerji ve görev modu' },
  { id: 'happy', label: 'Sevinç', hint: 'Kutlama zıplaması ve gülümseme' }
];

export const MASCOTS = [
  { id: 'luma', name: 'Luma', title: 'Sıvı Zümrüt Damlası', tagline: 'Yarı saydam 3B akışkan zümrüt ruhu', accent: '#d2f47a', accent2: '#34d399' },
  { id: 'zuzu', name: 'Zuzu', title: 'Pofuduk Bulut', tagline: 'Hacimli 3B bulut ruhu ve şimşek filizi', accent: '#bae6fd', accent2: '#d2f47a' },
  { id: 'piko', name: 'Piko', title: 'Jöle Ahtapot', tagline: 'Biyolüminesans cam-jöle dokunaçlı ruh', accent: '#38bdf8', accent2: '#a78bfa' },
  { id: 'momo', name: 'Momo', title: 'Kristal Mochi', tagline: 'Sedefli 3B yumuşak mochi ve ışıklı yaprak', accent: '#6ee7b7', accent2: '#fde68a' },
  { id: 'kibo', name: 'Kibo', title: 'İnci Pod Bot', tagline: 'Parlak 3B seramik gövdeli OLED vizörlü bot', accent: '#93c5fd', accent2: '#d2f47a' },
  { id: 'mira', name: 'Mira', title: 'Altın Baykuş', tagline: 'Katmanlı 3B tüylü kehribar gözlü baykuş', accent: '#fbbf24', accent2: '#fb923c' },
  { id: 'nova', name: 'Nova', title: 'Yıldız Tilkisi', tagline: 'Yontulmuş 3B kristal-peluş kozmik tilki', accent: '#fb923c', accent2: '#d2f47a' },
  { id: 'taktik', name: 'Taktik', title: 'Prizma Kedi', tagline: 'Obsidyen-lavanta holografik gece kedisi', accent: '#c084fc', accent2: '#34d399' }
];

export function mascotById(id) {
  return MASCOTS.find(m => m.id === id) || MASCOTS[0];
}

// Gerçek göz kırpma (eyelid blink) + 6 ruh haline özel yüz ifadesi
function faceSvg(mood, cx1, cx2, eyeY, mouthY, { eyeColor = '#0c1610', highlight = '#ffffff', cheek = 'rgba(251,113,133,0.42)', mouthColor = '' } = {}) {
  const mCol = mouthColor || eyeColor;
  let eyes = '';
  if (mood === 'happy') {
    eyes = `<path d="M${cx1 - 4.5} ${eyeY + 1} Q${cx1} ${eyeY - 5} ${cx1 + 4.5} ${eyeY + 1}" stroke="${eyeColor}" stroke-width="2.6" stroke-linecap="round" fill="none"/>
      <path d="M${cx2 - 4.5} ${eyeY + 1} Q${cx2} ${eyeY - 5} ${cx2 + 4.5} ${eyeY + 1}" stroke="${eyeColor}" stroke-width="2.6" stroke-linecap="round" fill="none"/>`;
  } else if (mood === 'thinking') {
    eyes = `<g class="ms-blink-grp">
        <ellipse cx="${cx1}" cy="${eyeY}" rx="3.4" ry="3.8" fill="${eyeColor}"/>
        <circle cx="${cx1 + 1.2}" cy="${eyeY - 1.4}" r="1.3" fill="${highlight}"/>
        <path d="M${cx2 - 4} ${eyeY} Q${cx2} ${eyeY - 2.6} ${cx2 + 4} ${eyeY}" stroke="${eyeColor}" stroke-width="2.4" stroke-linecap="round" fill="none"/>
      </g>`;
  } else if (mood === 'working') {
    eyes = `<g class="ms-blink-grp">
        <ellipse cx="${cx1}" cy="${eyeY + 0.5}" rx="3.6" ry="3.3" fill="${eyeColor}"/>
        <ellipse cx="${cx2}" cy="${eyeY + 0.5}" rx="3.6" ry="3.3" fill="${eyeColor}"/>
        <circle cx="${cx1 + 1.2}" cy="${eyeY - 0.8}" r="1.2" fill="${highlight}"/>
        <circle cx="${cx2 + 1.2}" cy="${eyeY - 0.8}" r="1.2" fill="${highlight}"/>
        <path d="M${cx1 - 4.5} ${eyeY - 4.2} L${cx1 + 3.5} ${eyeY - 2.6}" stroke="${eyeColor}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M${cx2 + 4.5} ${eyeY - 4.2} L${cx2 - 3.5} ${eyeY - 2.6}" stroke="${eyeColor}" stroke-width="1.6" stroke-linecap="round"/>
      </g>`;
  } else {
    const ry = mood === 'listening' ? 4.8 : 4.2;
    eyes = `<g class="ms-blink-grp">
        <ellipse cx="${cx1}" cy="${eyeY}" rx="3.6" ry="${ry}" fill="${eyeColor}"/>
        <ellipse cx="${cx2}" cy="${eyeY}" rx="3.6" ry="${ry}" fill="${eyeColor}"/>
        <circle cx="${cx1 - 1.1}" cy="${eyeY - 1.5}" r="1.5" fill="${highlight}"/>
        <circle cx="${cx2 - 1.1}" cy="${eyeY - 1.5}" r="1.5" fill="${highlight}"/>
        <circle cx="${cx1 + 1.3}" cy="${eyeY + 1.4}" r="0.7" fill="${highlight}" opacity="0.75"/>
        <circle cx="${cx2 + 1.3}" cy="${eyeY + 1.4}" r="0.7" fill="${highlight}" opacity="0.75"/>
      </g>`;
  }

  let mouth = '';
  if (mood === 'talking') {
    mouth = `<ellipse cx="${(cx1 + cx2) / 2}" cy="${mouthY + 1}" rx="4.2" ry="3.4" fill="${mCol}" class="ms-mouth-talk"/>`;
  } else if (mood === 'listening') {
    mouth = `<circle cx="${(cx1 + cx2) / 2}" cy="${mouthY + 0.8}" r="2.2" fill="${mCol}" opacity="0.88"/>`;
  } else if (mood === 'happy') {
    mouth = `<path d="M${(cx1 + cx2) / 2 - 5} ${mouthY - 0.5} Q${(cx1 + cx2) / 2} ${mouthY + 6} ${(cx1 + cx2) / 2 + 5} ${mouthY - 0.5} Z" fill="${mCol}" opacity="0.9"/>`;
  } else if (mood === 'thinking') {
    mouth = `<path d="M${(cx1 + cx2) / 2 - 3.5} ${mouthY + 1} Q${(cx1 + cx2) / 2} ${mouthY - 0.5} ${(cx1 + cx2) / 2 + 3.5} ${mouthY + 1.5}" stroke="${mCol}" stroke-width="2" stroke-linecap="round" fill="none"/>`;
  } else {
    mouth = `<path d="M${(cx1 + cx2) / 2 - 4} ${mouthY} Q${(cx1 + cx2) / 2} ${mouthY + 3.8} ${(cx1 + cx2) / 2 + 4} ${mouthY}" stroke="${mCol}" stroke-width="2.1" stroke-linecap="round" fill="none"/>`;
  }

  const cheeks = cheek
    ? `<ellipse cx="${cx1 - 5.5}" cy="${eyeY + 5.2}" rx="3.4" ry="2" fill="${cheek}"/><ellipse cx="${cx2 + 5.5}" cy="${eyeY + 5.2}" rx="3.4" ry="2" fill="${cheek}"/>`
    : '';
  return `${cheeks}${eyes}${mouth}`;
}

function moodFX(mood, accent) {
  if (mood === 'listening') {
    return `<circle cx="48" cy="48" r="38" fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.5" class="ms-sonar"/>
      <circle cx="48" cy="48" r="44" fill="none" stroke="${accent}" stroke-width="1.1" opacity="0.28" class="ms-sonar-2"/>`;
  }
  if (mood === 'thinking') {
    return `<circle cx="76" cy="18" r="3.4" fill="${accent}" class="ms-sparkle"/>
      <circle cx="84" cy="11" r="2.2" fill="#fff" opacity="0.85" class="ms-sparkle-2"/>
      <circle cx="70" cy="24" r="2" fill="${accent}" opacity="0.7"/>`;
  }
  if (mood === 'happy') {
    return `<path d="M16 20 L18 14 L20 20 L26 22 L20 24 L18 30 L16 24 L10 22 Z" fill="${accent}" class="ms-sparkle"/>
      <path d="M77 16 L78.5 12 L80 16 L84 17.5 L80 19 L78.5 23 L77 19 L73 17.5 Z" fill="#fef08a" class="ms-sparkle-2"/>`;
  }
  if (mood === 'working') {
    return `<circle cx="48" cy="48" r="37" fill="none" stroke="${accent}" stroke-width="1.8" stroke-dasharray="10 8" opacity="0.55" class="ms-spin-ring"/>`;
  }
  return '';
}

function mascotSvg(id, mood = 'idle', uid = 'm') {
  const g1 = `${uid}-g1`, g2 = `${uid}-g2`, gl = `${uid}-gl`, sh = `${uid}-sh`;
  const m = mascotById(id);
  const shadow = `<ellipse cx="48" cy="86" rx="22" ry="5.5" fill="rgba(0,0,0,0.44)" class="ms-shadow"/>`;
  const fx = moodFX(mood, m.accent);

  switch (id) {
    case 'zuzu':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="36%" cy="24%" r="72%"><stop offset="0%" stop-color="#ffffff"/><stop offset="46%" stop-color="#dbeafe"/><stop offset="82%" stop-color="#93c5fd"/><stop offset="100%" stop-color="#475569"/></radialGradient>
          <linearGradient id="${g2}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="100%" stop-color="#d2f47a"/></linearGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <path d="M51 9 L42 25 L49 25 L45 36 L59 20 L51 20 Z" fill="url(#${g2})" stroke="#ffffff" stroke-width="1" class="ms-pulse"/>
          <circle cx="31" cy="54" r="19" fill="url(#${g1})"/>
          <circle cx="65" cy="54" r="18" fill="url(#${g1})"/>
          <circle cx="48" cy="42" r="22" fill="url(#${g1})"/>
          <rect x="23" y="48" width="50" height="24" rx="12" fill="url(#${g1})"/>
          <ellipse cx="40" cy="30" rx="11" ry="5" fill="rgba(255,255,255,0.68)" transform="rotate(-14 40 30)"/>
          <path d="M25 63 Q48 73 71 63" stroke="rgba(186,230,253,0.45)" stroke-width="2.5" stroke-linecap="round" fill="none"/>
          ${faceSvg(mood, 38, 58, 52, 60, { eyeColor: '#0f172a', cheek: 'rgba(251,113,133,0.36)' })}
        </g>
      </svg>`;

    case 'piko':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="34%" cy="26%" r="74%"><stop offset="0%" stop-color="#e0f2fe"/><stop offset="32%" stop-color="#38bdf8"/><stop offset="72%" stop-color="#4f46e5"/><stop offset="100%" stop-color="#312e81"/></radialGradient>
          <linearGradient id="${g2}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#818cf8"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <path d="M26 60 C20 71 17 78 24 80 C29 81 31 73 34 64" fill="url(#${g2})" class="ms-tentacle-l"/>
          <path d="M40 63 C38 74 39 82 45 82 C50 82 51 74 51 64" fill="url(#${g2})"/>
          <path d="M56 63 C59 74 62 81 67 80 C73 78 69 70 64 60" fill="url(#${g2})" class="ms-tentacle-r"/>
          <path d="M18 46 C18 22 31 14 48 14 C65 14 78 22 78 46 C78 61 67 67 48 67 C29 67 18 61 18 46 Z" fill="url(#${g1})" stroke="rgba(186,230,253,0.55)" stroke-width="1.6"/>
          <ellipse cx="36" cy="25" rx="12" ry="5.5" fill="rgba(255,255,255,0.42)" transform="rotate(-18 36 25)"/>
          <circle cx="66" cy="30" r="3" fill="rgba(255,255,255,0.4)"/>
          <circle cx="71" cy="37" r="1.8" fill="rgba(255,255,255,0.35)"/>
          ${faceSvg(mood, 38, 58, 46, 55, { eyeColor: '#f8fafc', highlight: '#38bdf8', cheek: 'rgba(244,114,182,0.48)', mouthColor: '#e0f2fe' })}
        </g>
      </svg>`;

    case 'momo':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="35%" cy="26%" r="74%"><stop offset="0%" stop-color="#fefce8"/><stop offset="42%" stop-color="#a7f3d0"/><stop offset="82%" stop-color="#34d399"/><stop offset="100%" stop-color="#065f46"/></radialGradient>
          <linearGradient id="${g2}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#d2f47a"/><stop offset="100%" stop-color="#10b981"/></linearGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <path d="M48 24 C47 14 55 9 63 12 C60 20 53 23 48 24 Z" fill="url(#${g2})" stroke="#ecfccb" stroke-width="1"/>
          <path d="M48 24 C45 16 37 13 33 17 C37 22 43 24 48 24 Z" fill="url(#${g2})" opacity="0.88"/>
          <path d="M16 54 C16 32 30 22 48 22 C66 22 80 32 80 54 C80 70 68 78 48 78 C28 78 16 70 16 54 Z" fill="url(#${g1})" stroke="rgba(236,252,203,0.6)" stroke-width="1.6"/>
          <ellipse cx="36" cy="34" rx="12" ry="5.5" fill="rgba(255,255,255,0.52)" transform="rotate(-18 36 34)"/>
          ${faceSvg(mood, 38, 58, 52, 61, { eyeColor: '#064e3b', cheek: 'rgba(251,146,60,0.42)' })}
        </g>
      </svg>`;

    case 'kibo':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="32%" cy="22%" r="76%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="45%" stop-color="#cbd5e1"/><stop offset="85%" stop-color="#475569"/><stop offset="100%" stop-color="#1e293b"/></radialGradient>
          <linearGradient id="${g2}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#93c5fd"/><stop offset="100%" stop-color="#d2f47a"/></linearGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <line x1="48" y1="11" x2="48" y2="22" stroke="#cbd5e1" stroke-width="3" stroke-linecap="round"/>
          <circle cx="48" cy="10" r="5" fill="url(#${g2})" class="ms-pulse"/>
          <rect x="11" y="42" width="7" height="18" rx="3.5" fill="url(#${g2})"/>
          <rect x="78" y="42" width="7" height="18" rx="3.5" fill="url(#${g2})"/>
          <rect x="18" y="22" width="60" height="54" rx="22" fill="url(#${g1})" stroke="rgba(255,255,255,0.55)" stroke-width="1.6"/>
          <ellipse cx="37" cy="30" rx="12" ry="4.5" fill="rgba(255,255,255,0.65)" transform="rotate(-10 37 30)"/>
          <rect x="25" y="34" width="46" height="30" rx="13" fill="#090f14" stroke="rgba(210,244,122,0.45)" stroke-width="1.4"/>
          ${faceSvg(mood, 38, 58, 48, 56, { eyeColor: '#d2f47a', highlight: '#ffffff', cheek: 'rgba(147,197,253,0.34)', mouthColor: '#93c5fd' })}
        </g>
      </svg>`;

    case 'mira':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="35%" cy="25%" r="76%"><stop offset="0%" stop-color="#92400e"/><stop offset="50%" stop-color="#451a03"/><stop offset="100%" stop-color="#1c120b"/></radialGradient>
          <radialGradient id="${g2}" cx="40%" cy="35%" r="65%"><stop offset="0%" stop-color="#fef3c7"/><stop offset="65%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b45309"/></radialGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <path d="M22 27 L31 12 L42 23 Z" fill="url(#${g1})" stroke="#fbbf24" stroke-width="1.4"/>
          <path d="M74 27 L65 12 L54 23 Z" fill="url(#${g1})" stroke="#fbbf24" stroke-width="1.4"/>
          <path d="M18 48 C18 26 32 18 48 18 C64 18 78 26 78 48 C78 68 65 79 48 79 C31 79 18 68 18 48 Z" fill="url(#${g1})" stroke="rgba(251,191,36,0.52)" stroke-width="1.8"/>
          <ellipse cx="48" cy="65" rx="18" ry="12" fill="rgba(254,243,199,0.16)"/>
          <circle cx="36" cy="46" r="12" fill="#110d0a" stroke="#fbbf24" stroke-width="2"/>
          <circle cx="60" cy="46" r="12" fill="#110d0a" stroke="#fbbf24" stroke-width="2"/>
          ${faceSvg(mood, 36, 60, 46, 62, { eyeColor: '#fde68a', highlight: '#ffffff', cheek: '', mouthColor: '#fbbf24' })}
          <polygon points="48,50 43,58 53,58" fill="url(#${g2})"/>
        </g>
      </svg>`;

    case 'nova':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="36%" cy="28%" r="74%"><stop offset="0%" stop-color="#fdba74"/><stop offset="50%" stop-color="#ea580c"/><stop offset="100%" stop-color="#7c2d12"/></radialGradient>
          <linearGradient id="${g2}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fffbeb"/><stop offset="100%" stop-color="#fde68a"/></linearGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <path d="M18 16 Q32 20 40 31 L22 44 Z" fill="url(#${g1})" stroke="#fed7aa" stroke-width="1.4"/>
          <path d="M78 16 Q64 20 56 31 L74 44 Z" fill="url(#${g1})" stroke="#fed7aa" stroke-width="1.4"/>
          <path d="M23 22 L34 30 L25 38 Z" fill="#d2f47a" opacity="0.88"/>
          <path d="M73 22 L62 30 L71 38 Z" fill="#d2f47a" opacity="0.88"/>
          <path d="M18 49 C18 30 32 23 48 23 C64 23 78 30 78 49 C78 66 64 78 48 78 C32 78 18 66 18 49 Z" fill="url(#${g1})" stroke="rgba(254,215,170,0.52)" stroke-width="1.6"/>
          <path d="M24 62 Q48 48 72 62 Q61 78 48 78 Q35 78 24 62 Z" fill="url(#${g2})"/>
          <polygon points="48,29 44,35 48,39 52,35" fill="#d2f47a" class="ms-pulse"/>
          ${faceSvg(mood, 37, 59, 49, 64, { eyeColor: '#1c1917', cheek: 'rgba(251,113,133,0.4)' })}
          <ellipse cx="48" cy="58" rx="3.4" ry="2.4" fill="#1c1917"/>
        </g>
      </svg>`;

    case 'taktik':
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="34%" cy="24%" r="76%"><stop offset="0%" stop-color="#581c87"/><stop offset="52%" stop-color="#2e1065"/><stop offset="100%" stop-color="#0f0720"/></radialGradient>
          <linearGradient id="${g2}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c084fc"/><stop offset="100%" stop-color="#34d399"/></linearGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <polygon points="20,17 38,29 21,44" fill="url(#${g1})" stroke="url(#${g2})" stroke-width="1.8"/>
          <polygon points="76,17 58,29 75,44" fill="url(#${g1})" stroke="url(#${g2})" stroke-width="1.8"/>
          <polygon points="25,24 34,30 26,38" fill="#34d399" opacity="0.72"/>
          <polygon points="71,24 62,30 70,38" fill="#34d399" opacity="0.72"/>
          <rect x="18" y="26" width="60" height="52" rx="24" fill="url(#${g1})" stroke="url(#${g2})" stroke-width="1.8"/>
          <ellipse cx="36" cy="35" rx="11" ry="4.5" fill="rgba(255,255,255,0.22)" transform="rotate(-16 36 35)"/>
          ${faceSvg(mood, 37, 59, 51, 61, { eyeColor: '#6ee7b7', highlight: '#ffffff', cheek: 'rgba(192,132,252,0.4)', mouthColor: '#c084fc' })}
          <line x1="9" y1="53" x2="22" y2="55" stroke="rgba(192,132,252,0.7)" stroke-width="1.6" stroke-linecap="round"/>
          <line x1="9" y1="60" x2="22" y2="60" stroke="rgba(52,211,153,0.7)" stroke-width="1.6" stroke-linecap="round"/>
          <line x1="87" y1="53" x2="74" y2="55" stroke="rgba(192,132,252,0.7)" stroke-width="1.6" stroke-linecap="round"/>
          <line x1="87" y1="60" x2="74" y2="60" stroke="rgba(52,211,153,0.7)" stroke-width="1.6" stroke-linecap="round"/>
        </g>
      </svg>`;

    case 'luma':
    default:
      return `<svg viewBox="0 0 96 96" class="ms-svg" aria-hidden="true">
        <defs>
          <radialGradient id="${g1}" cx="34%" cy="24%" r="74%"><stop offset="0%" stop-color="#f7fee7"/><stop offset="32%" stop-color="#bef264"/><stop offset="68%" stop-color="#22c55e"/><stop offset="100%" stop-color="#064e3b"/></radialGradient>
          <linearGradient id="${gl}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="rgba(255,255,255,0.78)"/><stop offset="100%" stop-color="rgba(255,255,255,0)"/></linearGradient>
          <radialGradient id="${sh}" cx="50%" cy="75%" r="50%"><stop offset="0%" stop-color="rgba(210,244,122,0.55)"/><stop offset="100%" stop-color="rgba(210,244,122,0)"/></radialGradient>
        </defs>
        ${shadow}${fx}
        <g class="ms-body">
          <path d="M48 13 C57 25 77 35 77 54 C77 71 64 79 48 79 C32 79 19 71 19 54 C19 35 39 25 48 13 Z" fill="url(#${g1})" stroke="rgba(236,252,203,0.65)" stroke-width="1.7"/>
          <ellipse cx="48" cy="68" rx="22" ry="10" fill="url(#${sh})"/>
          <ellipse cx="37" cy="36" rx="11" ry="5.5" fill="url(#${gl})" transform="rotate(-28 37 36)"/>
          <circle cx="66" cy="36" r="3" fill="rgba(255,255,255,0.55)"/>
          <circle cx="25" cy="24" r="3.4" fill="#d2f47a" class="ms-pulse"/>
          <circle cx="72" cy="22" r="2.2" fill="#6ee7b7" opacity="0.85" class="ms-pulse"/>
          ${faceSvg(mood, 38, 58, 53, 62, { eyeColor: '#052e16', cheek: 'rgba(251,113,133,0.42)' })}
        </g>
      </svg>`;
  }
}

export function renderMascotAvatar(id = 'luma', { size = 62, mood = 'idle', uid = '' } = {}) {
  const m = mascotById(id);
  const safeUid = (uid || ('ms-' + m.id + '-' + size)).replace(/[^a-zA-Z0-9_-]/g, '');
  return `<span class="asst-mascot is-mood-${esc(mood)}" data-mascot="${esc(m.id)}" style="--ms-size:${size}px;--ms-c1:${m.accent};--ms-c2:${m.accent2}">${mascotSvg(m.id, mood, safeUid)}</span>`;
}

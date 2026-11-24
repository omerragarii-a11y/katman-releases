// Katman Akıllı Asistan v1.5.3:
// - Sesli uyku / kendini kapatma algılama (detectVoiceSleep)
// - Seçili maskot adına özel uyandırma ifadeleri
// - Program dışı çalışma (externalControl) yetki kapısı, izinli URL listesi ve özel uygulama yönetimi
const { randomUUID } = require('node:crypto');

const MASCOT_WAKE_PROFILES = Object.freeze({
  luma: { id: 'luma', name: 'Luma', aliases: ['luma', 'lüma', 'lumaa', 'looma', 'loma', 'luna', 'duma'] },
  zuzu: { id: 'zuzu', name: 'Zuzu', aliases: ['zuzu', 'züzu', 'züzü', 'suzu', 'zuzo', 'susu'] },
  piko: { id: 'piko', name: 'Piko', aliases: ['piko', 'pico', 'piku', 'biko', 'peko', 'pigo', 'pikoo'] },
  momo: { id: 'momo', name: 'Momo', aliases: ['momo', 'momu', 'mumu', 'mamo', 'momoo'] },
  kibo: { id: 'kibo', name: 'Kibo', aliases: ['kibo', 'kipo', 'kibu', 'gibo', 'kebo', 'kibe', 'kipa', 'kivo', 'çibo', 'cibo', 'kigo', 'keyboard', 'kiboo'] },
  mira: { id: 'mira', name: 'Mira', aliases: ['mira', 'mıra', 'meera', 'mera', 'miro', 'miraa'] },
  nova: { id: 'nova', name: 'Nova', aliases: ['nova', 'nava', 'nuva', 'nofa', 'nowa', 'novaa'] },
  taktik: { id: 'taktik', name: 'Taktik', aliases: ['taktik', 'tactik', 'taktık', 'takti'] }
});

const WAKE_PREFIXES = ['Hey', 'Uyan'];
const WAKE_PREFIX_ALIASES = Object.freeze({
  Hey: ['hey', 'heyy', 'heyyy', 'ey', 'eyy', 'he'],
  Uyan: ['uyan', 'uyann', 'uyannn']
});

function normTr(s) {
  return String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/\u0307/g, '')
    .replace(/[.,!?;:"'`()[\]{}“”’‘\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mascotWakeProfile(mascotId = 'luma') {
  return MASCOT_WAKE_PROFILES[String(mascotId || 'luma').toLowerCase()] || MASCOT_WAKE_PROFILES.luma;
}

function buildMascotWakePhrases(mascotId = 'luma') {
  const prof = mascotWakeProfile(mascotId);
  const name = prof.name;
  return {
    mascotId: prof.id,
    mascotName: name,
    aliases: [...prof.aliases],
    phrases: WAKE_PREFIXES.map(prefix => `${prefix} ${name}`)
  };
}

function matchWakePrefix(word) {
  for (const prefix of WAKE_PREFIXES) {
    if ((WAKE_PREFIX_ALIASES[prefix] || [normTr(prefix)]).includes(word)) return prefix;
  }
  return '';
}

function matchesWakePhrase(transcript = '', { mascot = 'luma' } = {}) {
  const prof = mascotWakeProfile(mascot);
  const words = normTr(transcript).split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // Birleşik yazım: "heykibo" / "uyankibo"
    for (const prefix of WAKE_PREFIXES) {
      for (const pAl of (WAKE_PREFIX_ALIASES[prefix] || [])) {
        if (w.startsWith(pAl) && prof.aliases.includes(w.slice(pAl.length))) {
          return { matched: true, phrase: `${prefix} ${prof.name}` };
        }
      }
    }
    if (i < words.length - 1) {
      const prefix = matchWakePrefix(w);
      if (prefix) {
        if (prof.aliases.includes(words[i + 1])) {
          return { matched: true, phrase: `${prefix} ${prof.name}` };
        }
        // Hece bölünmesi: "hey ki bo"
        if (i + 2 < words.length && prof.aliases.includes(words[i + 1] + words[i + 2])) {
          return { matched: true, phrase: `${prefix} ${prof.name}` };
        }
      }
    }
  }
  return { matched: false, phrase: '' };
}

function getMascotSleepTarget(text) {
  const [name, command, ...rest] = normTr(text).split(' ');
  if (rest.length || !['uyu', 'kapan'].includes(command)) return '';
  return Object.values(MASCOT_WAKE_PROFILES).find(profile => profile.aliases.includes(name))?.id || '';
}

function defaultWakeConfig() {
  return {
    enabled: false,
    engine: 'stt',
    micDeviceId: '',
    micIndex: null,
    micLabel: ''
  };
}

function normalizeWakeConfig(raw = {}) {
  const def = defaultWakeConfig();
  const src = raw && typeof raw === 'object' ? raw : {};
  const micIdx = (src.micIndex === null || src.micIndex === undefined || src.micIndex === '')
    ? null
    : (Number.isInteger(Number(src.micIndex)) && Number(src.micIndex) >= 0 ? Number(src.micIndex) : null);
  return {
    enabled: Boolean(src.enabled),
    engine: def.engine,
    micDeviceId: typeof src.micDeviceId === 'string' ? src.micDeviceId.trim().slice(0, 200) : '',
    micIndex: micIdx,
    micLabel: typeof src.micLabel === 'string' ? src.micLabel.trim().slice(0, 140) : ''
  };
}

// Sesli uyku / kendini kapatma tespiti ("tamam teşekkür ederim görüşürüz", "tamamdır uyuyabilirsin", "kendini kapat", "durdurabilirsin kendini")
const SLEEP_INTENT_RE = /\b(?:uyuyabilirsin|uyu\s*artık|uyu|uykuya\s+(?:geç|yat|dön)|kendini\s+(?:kapat|durdur|sustur)|kapatabilirsin|durdurabilirsin(?:\s+kendini)?|sesli\s+iletişimi\s+(?:kapat|bitir|durdur)|canlı\s+iletişimi\s+(?:kapat|bitir|durdur)|canlıyı\s+(?:kapat|bitir|durdur)|sesi\s+kapat|dinlenebilirsin|şimdilik\s+bu\s+kadar|görüşürüz|hoşça\s*kal|iyi\s+geceler|kapan(?:\s+artık)?)\b/iu;
const SLEEP_BLOCK_TASK_RE = /\b(?:kart|pano|ajan|takım|terminal|işlem|not\s+ekle|hafıza|proje\s+(?:ekle|kaldır|değiştir)|klasör\s+oluştur|belge\s+yaz|youtube\s+aç|site(?:yi|sini)?\s+aç|arama\s+yap|ekranı\s+kilitle|çalıştır|taşı|sil|oluştur)\b/iu;

function detectVoiceSleep(text = '') {
  const norm = normTr(text);
  if (!norm || norm.length > 140) return false;
  if (SLEEP_BLOCK_TASK_RE.test(norm)) return false;
  if (SLEEP_INTENT_RE.test(norm)) return true;
  if (/^(?:tamam|tamamdır|teşekkür(?:ler|\s+ederim)?|sağ\s*ol|eyvallah|yeterli)(?:\s+(?:doktor|asistan|kanka|luma|zuzu|piko|momo|kibo|mira|nova|taktik|teşekkür(?:ler|\s+ederim)?|sağ\s*ol|yeter|yeterli|tamam|tamamdır)){1,4}\s+(?:görüşürüz|kapat|uyu|dinlen|yeterli)$/iu.test(norm)) {
    return true;
  }
  return false;
}

// ==================== PROGRAM DIŞI ÇALIŞABİLME (EXTERNAL CONTROL) ====================

const EXTERNAL_CAPABILITIES = Object.freeze([
  { id: 'openWebsites', label: 'Web Siteleri Açma', desc: 'İzinli listedeki (veya serbest) web sitelerini varsayılan tarayıcıda açar.', defaultOn: true },
  { id: 'webSearch', label: 'Web’de Arama', desc: 'Google üzerinde sesli sorguyla arama sayfası açar.', defaultOn: true },
  { id: 'youtubeSearch', label: 'YouTube Arama & Müzik', desc: 'YouTube’da video veya müzik araması açar.', defaultOn: true },
  { id: 'openApps', label: 'Bilgisayar Uygulamaları', desc: 'Not Defteri, Hesap Makinesi, Paint, Dosya Gezgini, Ayarlar ve eklediğin programları açar.', defaultOn: true },
  { id: 'desktopFolder', label: 'Masaüstünde Klasör', desc: 'Masaüstünde yeni klasör oluşturup dosya gezgininde açar.', defaultOn: true },
  { id: 'createDocument', label: 'Belge / Word Yazma', desc: 'Verdiğin konuda metin/Word belgesi üretip masaüstüne kaydeder ve açar.', defaultOn: true },
  { id: 'lockScreen', label: 'Ekranı Kilitleme', desc: 'Bilgisayar oturumunu kilitler (güvenlik için varsayılan kapalıdır).', defaultOn: false }
]);

const EXTERNAL_CAP_MAP = Object.freeze(Object.fromEntries(EXTERNAL_CAPABILITIES.map(c => [c.id, c])));

const ACTION_TO_EXT_CAP = Object.freeze({
  ext_open_website: 'openWebsites',
  ext_web_search: 'webSearch',
  ext_youtube: 'youtubeSearch',
  ext_open_app: 'openApps',
  ext_desktop_folder: 'desktopFolder',
  ext_create_doc: 'createDocument',
  ext_lock_screen: 'lockScreen'
});

const DEFAULT_ALLOWED_SITES = Object.freeze([
  { id: 'site_youtube', name: 'YouTube', url: 'https://www.youtube.com', enabled: true },
  { id: 'site_google', name: 'Google', url: 'https://www.google.com', enabled: true },
  { id: 'site_github', name: 'GitHub', url: 'https://github.com', enabled: true },
  { id: 'site_gmail', name: 'Gmail', url: 'https://mail.google.com', enabled: true },
  { id: 'site_whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com', enabled: true },
  { id: 'site_spotify', name: 'Spotify', url: 'https://open.spotify.com', enabled: true },
  { id: 'site_chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com', enabled: true },
  { id: 'site_x', name: 'X', url: 'https://x.com', enabled: true },
  { id: 'site_instagram', name: 'Instagram', url: 'https://www.instagram.com', enabled: true },
  { id: 'site_maps', name: 'Google Haritalar', url: 'https://maps.google.com', enabled: true }
]);

const BUILTIN_APPS = Object.freeze({
  'not defteri': { name: 'Not Defteri', target: 'notepad.exe', kind: 'exe' },
  notepad: { name: 'Not Defteri', target: 'notepad.exe', kind: 'exe' },
  defter: { name: 'Not Defteri', target: 'notepad.exe', kind: 'exe' },
  'hesap makinesi': { name: 'Hesap Makinesi', target: 'calc.exe', kind: 'exe' },
  'hesap makinasi': { name: 'Hesap Makinesi', target: 'calc.exe', kind: 'exe' },
  hesap: { name: 'Hesap Makinesi', target: 'calc.exe', kind: 'exe' },
  calc: { name: 'Hesap Makinesi', target: 'calc.exe', kind: 'exe' },
  paint: { name: 'Paint', target: 'mspaint.exe', kind: 'exe' },
  boya: { name: 'Paint', target: 'mspaint.exe', kind: 'exe' },
  mspaint: { name: 'Paint', target: 'mspaint.exe', kind: 'exe' },
  ayarlar: { name: 'Windows Ayarları', target: 'ms-settings:', kind: 'uri' },
  'windows ayarları': { name: 'Windows Ayarları', target: 'ms-settings:', kind: 'uri' },
  'dosya gezgini': { name: 'Dosya Gezgini', target: 'explorer.exe', kind: 'exe' },
  gezgin: { name: 'Dosya Gezgini', target: 'explorer.exe', kind: 'exe' },
  explorer: { name: 'Dosya Gezgini', target: 'explorer.exe', kind: 'exe' },
  komut: { name: 'Komut İstemi', target: 'cmd.exe', kind: 'exe' },
  cmd: { name: 'Komut İstemi', target: 'cmd.exe', kind: 'exe' },
  powershell: { name: 'PowerShell', target: 'powershell.exe', kind: 'exe' },
  tarayıcı: { name: 'Tarayıcı', target: 'https://www.google.com', kind: 'url' },
  tarayici: { name: 'Tarayıcı', target: 'https://www.google.com', kind: 'url' },
  browser: { name: 'Tarayıcı', target: 'https://www.google.com', kind: 'url' },
  internet: { name: 'Tarayıcı', target: 'https://www.google.com', kind: 'url' }
});

function sanitizeSafeUrl(rawUrl = '') {
  let u = String(rawUrl || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(u)) u = 'https://' + u;
    else return '';
  }
  try {
    const parsed = new URL(u);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function defaultExternalControl() {
  const caps = {};
  for (const c of EXTERNAL_CAPABILITIES) caps[c.id] = c.defaultOn;
  return {
    enabled: false,
    allowAnyWebsite: false,
    capabilities: caps,
    allowedSites: DEFAULT_ALLOWED_SITES.map(s => ({ ...s })),
    customApps: []
  };
}

function normalizeExternalControl(raw) {
  const def = defaultExternalControl();
  if (!raw || typeof raw !== 'object') return def;
  const caps = { ...def.capabilities };
  if (raw.capabilities && typeof raw.capabilities === 'object') {
    for (const c of EXTERNAL_CAPABILITIES) {
      if (typeof raw.capabilities[c.id] === 'boolean') caps[c.id] = raw.capabilities[c.id];
    }
  }
  const sites = Array.isArray(raw.allowedSites)
    ? raw.allowedSites.map(item => {
      const name = String(item?.name || '').trim().slice(0, 60);
      const url = sanitizeSafeUrl(item?.url || '');
      if (!name || !url) return null;
      return {
        id: String(item?.id || ('site_' + randomUUID().slice(0, 8))),
        name,
        url,
        enabled: item?.enabled !== false
      };
    }).filter(Boolean).slice(0, 60)
    : def.allowedSites;

  const customApps = Array.isArray(raw.customApps)
    ? raw.customApps.map(item => {
      const name = String(item?.name || '').trim().slice(0, 60);
      const target = String(item?.target || '').trim().slice(0, 260);
      if (!name || !target || /[;&|`$<>]/.test(target)) return null;
      return {
        id: String(item?.id || ('app_' + randomUUID().slice(0, 8))),
        name,
        target,
        enabled: item?.enabled !== false
      };
    }).filter(Boolean).slice(0, 40)
    : [];

  return {
    enabled: Boolean(raw.enabled),
    allowAnyWebsite: Boolean(raw.allowAnyWebsite),
    capabilities: caps,
    allowedSites: sites,
    customApps
  };
}

function matchAllowedSite(allowedSites = [], query = '', urlHint = '') {
  const nq = normTr(query);
  const nu = normTr(urlHint).replace(/^https?:\/\/(?:www\.)?/, '');
  const list = Array.isArray(allowedSites) ? allowedSites : [];
  const hostOf = u => {
    try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
  };
  for (const s of list) {
    const sn = normTr(s.name);
    const sh = hostOf(s.url);
    const sbase = sh.split('.')[0] || '';
    if (nq && (sn === nq || sh === nq || sbase === nq)) return s;
    if (nu && sh && (nu.startsWith(sh) || sh === nu.split('/')[0])) return s;
  }
  for (const s of list) {
    const sn = normTr(s.name);
    const sh = hostOf(s.url);
    const sbase = sh.split('.')[0] || '';
    if (nq && nq.length >= 3 && ((sn.length >= 3 && (sn.includes(nq) || nq.includes(sn))) || (sbase.length >= 3 && (nq.includes(sbase) || sbase.includes(nq))))) {
      return s;
    }
  }
  return null;
}

function resolveExternalApp(externalControl, appQuery = '') {
  const nq = normTr(appQuery);
  if (!nq) return null;
  for (const ca of (externalControl?.customApps || [])) {
    if (ca.enabled === false) continue;
    const cn = normTr(ca.name);
    if (cn && (cn === nq || cn.includes(nq) || nq.includes(cn))) {
      const isUrl = /^https?:\/\//i.test(ca.target);
      const isUri = /^[a-z][a-z0-9+.-]*:$/i.test(ca.target);
      return { name: ca.name, target: ca.target, kind: isUrl ? 'url' : isUri ? 'uri' : 'custom', custom: true };
    }
  }
  if (BUILTIN_APPS[nq]) return BUILTIN_APPS[nq];
  for (const [k, v] of Object.entries(BUILTIN_APPS)) {
    if (nq.includes(k) || k.includes(nq)) return v;
  }
  return null;
}

function checkExternalPermission(externalControl, actionType, params = {}) {
  const ec = normalizeExternalControl(externalControl);
  if (actionType === 'ext_clock') return { allowed: true };
  const capKey = ACTION_TO_EXT_CAP[actionType];
  if (!capKey) return { allowed: true };

  if (!ec.enabled) {
    return {
      allowed: false,
      code: 'external_disabled',
      reason: 'Program dışı çalışma özelliği şu an kapalı. Bunu yapabilmem için Akıllı Asistan ayarlarından «Program Dışı Çalışabilsin» seçeneğini açman gerekiyor.'
    };
  }
  if (!ec.capabilities[capKey]) {
    const capLabel = EXTERNAL_CAP_MAP[capKey]?.label || capKey;
    return {
      allowed: false,
      code: 'capability_disabled',
      capKey,
      reason: `«${capLabel}» özelliği şu an kapalı. Kullanabilmem için Akıllı Asistan ayarlarındaki Program Dışı Yetenekler bölümünden bu özelliği açman gerekiyor.`
    };
  }

  if (actionType === 'ext_open_website') {
    const query = String(params?.siteQuery || params?.name || '').trim();
    const urlHint = String(params?.url || '').trim();
    const hit = matchAllowedSite(ec.allowedSites, query, urlHint);
    if (hit) {
      if (!hit.enabled) {
        return {
          allowed: false,
          code: 'site_disabled',
          reason: `«${hit.name}» sitesi izin listende kapalı görünüyor. Açmamı istiyorsan Akıllı Asistan ayarlarından bu siteyi aktif etmen gerekiyor.`
        };
      }
      return { allowed: true, resolvedUrl: hit.url, resolvedName: hit.name };
    }
    if (ec.allowAnyWebsite) {
      const safe = sanitizeSafeUrl(urlHint)
        || sanitizeSafeUrl(query)
        || (/^[a-z0-9-]{2,40}$/i.test(query) ? sanitizeSafeUrl(`https://www.${query.toLowerCase()}.com`) : '');
      if (safe) return { allowed: true, resolvedUrl: safe, resolvedName: query || safe };
      return { allowed: false, code: 'invalid_url', reason: `"${query || urlHint}" için geçerli bir web adresi belirleyemedim.` };
    }
    const label = query || urlHint || 'İstenen';
    return {
      allowed: false,
      code: 'site_not_listed',
      reason: `«${label}» sitesi izinli web siteleri listende yok. Akıllı Asistan -> Program Dışı Yetenekler bölümünden URL olarak ekleyebilir veya «Listede olmayan sitelere izin ver» seçeneğini açabilirsin.`
    };
  }

  return { allowed: true };
}

function buildExternalContextLine(externalControl) {
  const ec = normalizeExternalControl(externalControl);
  if (!ec.enabled) {
    return 'Program Dışı Çalışma: KAPALI (web sitesi açma, web/YouTube arama, PC uygulaması açma, masaüstü klasör, belge yazma, ekran kilitleme kapalı — istenirse kullanıcıya bu ayarı açması gerektiğini söyle)';
  }
  const onCaps = EXTERNAL_CAPABILITIES.filter(c => ec.capabilities[c.id]).map(c => c.label);
  const offCaps = EXTERNAL_CAPABILITIES.filter(c => !ec.capabilities[c.id]).map(c => c.label);
  const onSites = ec.allowedSites.filter(s => s.enabled).map(s => s.name).slice(0, 15);
  const offSites = ec.allowedSites.filter(s => !s.enabled).map(s => s.name).slice(0, 8);
  const parts = ['Program Dışı Çalışma: AÇIK'];
  if (onCaps.length) parts.push(`Açık Yetenekler: ${onCaps.join(', ')}`);
  if (offCaps.length) parts.push(`Kapalı Yetenekler: ${offCaps.join(', ')}`);
  if (ec.capabilities.openWebsites) {
    parts.push(`İzinli Siteler: ${onSites.length ? onSites.join(', ') : 'yok'}${offSites.length ? ` (Kapalı: ${offSites.join(', ')})` : ''}`);
    parts.push(`Liste Dışı Site: ${ec.allowAnyWebsite ? 'Açık' : 'Kapalı'}`);
  }
  if (ec.customApps.length) {
    parts.push(`Özel Uygulamalar: ${ec.customApps.filter(a => a.enabled).map(a => a.name).join(', ')}`);
  }
  return parts.join(' | ');
}

function escapeRtf(str) {
  let out = '';
  for (const ch of String(str || '')) {
    const code = ch.charCodeAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\n') out += '\\par\n';
    else if (code > 127) out += `\\u${code}?`;
    else out += ch;
  }
  return out;
}

function buildRtfDocument(title = 'Belge', paragraphs = []) {
  const body = (Array.isArray(paragraphs) ? paragraphs : [String(paragraphs || '')])
    .map(p => String(p || '').trim())
    .filter(Boolean)
    .map(p => `\\pard\\sa180\\sl276\\slmult1\\fs22 ${escapeRtf(p)}\\par`)
    .join('\n');
  return `{\\rtf1\\ansi\\ansicpg1254\\deff0{\\fonttbl{\\f0 Segoe UI;}}\n\\pard\\sa240\\b\\fs32 ${escapeRtf(title)}\\b0\\par\n${body}\n}`;
}

module.exports = {
  MASCOT_WAKE_PROFILES,
  WAKE_PREFIXES,
  mascotWakeProfile,
  buildMascotWakePhrases,
  matchesWakePhrase,
  defaultWakeConfig,
  normalizeWakeConfig,
  detectVoiceSleep,
  getMascotSleepTarget,
  EXTERNAL_CAPABILITIES,
  EXTERNAL_CAP_MAP,
  ACTION_TO_EXT_CAP,
  DEFAULT_ALLOWED_SITES,
  BUILTIN_APPS,
  sanitizeSafeUrl,
  defaultExternalControl,
  normalizeExternalControl,
  matchAllowedSite,
  resolveExternalApp,
  checkExternalPermission,
  buildExternalContextLine,
  buildRtfDocument
};

export const DEFAULT_THEME = 'olive';
const STORAGE_KEY = 'katman.ui.theme';

function palette(name, mode, description, bg, nav, panel, card, line, ink, muted, accent) {
  return {name, mode, description, bg, nav, panel, card, line, ink, muted, accent};
}

export const THEMES = {
  olive: palette('Katman Zeytin', 'dark', 'Zeytin-siyah yüzeyler, lime vurgu', '#171a18', '#141715', '#202421', '#292e29', '#353b35', '#f1f2e9', '#a2aaa0', '#d3ed94'),
  graphite: palette('Grafit Siyah', 'dark', 'Grafit yüzeyler, lime vurgu', '#111214', '#0b0c0e', '#1a1c20', '#23262b', '#363a42', '#f3f4f6', '#a8adb7', '#d6ea9a'),
  midnight: palette('Gece Laciverti', 'dark', 'Mavi-siyah yüzeyler, buz mavisi vurgu', '#101520', '#0a0e17', '#171e2d', '#212b3d', '#34415a', '#edf2fc', '#a7b5cf', '#a9c5ff'),
  sage: palette('Adaçayı', 'light', 'Açık yeşil yüzeyler, zeytin vurgusu', '#f2f5eb', '#e7eddd', '#fafcf5', '#eaf0e0', '#cdd8bf', '#222a1f', '#4f5e48', '#456321'),
  sky: palette('Gökyüzü', 'light', 'Açık mavi yüzeyler, derin mavi vurgu', '#edf4fc', '#e1ecf9', '#f8fbff', '#e8f1fc', '#c6d7eb', '#1a2b41', '#4b617a', '#245a96'),
  sandstone: palette('Kum Taşı', 'light', 'Sıcak bej yüzeyler, kiremit vurgu', '#f6f0e6', '#ede3d3', '#fffbf4', '#f2e9db', '#dbccb8', '#30251e', '#68584b', '#834d33')
};

const base = THEMES[DEFAULT_THEME];
const rgb = hex => hex.slice(1).match(/.{2}/g).map(channel => parseInt(channel, 16));
const mix = (a, b, amount) => a.map((channel, i) => channel + (b[i] - channel) * amount);
const clamp = n => Math.max(0, Math.min(1, n));
const tone = ([r,g,b]) => .2126 * r + .7152 * g + .0722 * b;
const scale = (value, stops) => {
  for (let i = 1; i < stops.length; i++) {
    const [at, color] = stops[i];
    const [from, previous] = stops[i - 1];
    if (value <= at) return mix(previous, color, clamp((value - from) / (at - from)));
  }
  return stops.at(-1)[1];
};

// The legacy pages use both tokens and literal colors. Translate their shared
// olive tones into semantic surfaces, text and accents, retaining status hues.
function colorTranslator(theme) {
  const colors = Object.fromEntries(Object.keys(base).filter(key => base[key].startsWith('#')).map(key => [key, rgb(theme[key])]));
  const light = theme.mode === 'light';
  const white = [255,255,255];
  const {bg, nav, panel, card, line, ink, muted, accent} = colors;
  const exact = new Map(Object.keys(colors).map(key => [rgb(base[key]).join(), colors[key]]));
  const surfaces = light
    ? [[0,mix(bg,white,.36)],[22,bg],[35,panel],[46,card],[65,mix(card,line,.48)],[90,line]]
    : [[0,mix(nav,[0,0,0],.38)],[22,nav],[27,bg],[35,panel],[46,card],[61,line],[90,mix(line,muted,.3)]];
  const text = [[75,muted],[115,muted],[165,muted],[230,ink],[255,ink]];
  const cache = new Map();

  return (source, alpha, role) => {
    const key = [source, alpha, role].join('|');
    if (cache.has(key)) return cache.get(key);
    const [r,g,b] = source;
    const value = tone(source);
    const chroma = Math.max(...source) - Math.min(...source);
    const olive = g >= r - 8 && g >= b && r >= b - 16;
    const neutral = chroma < 23 || olive;
    let result;
    if (role === 'shadow') {
      if (value > 100) result = neutral ? accent : source;
      else result = light ? ink : mix(nav,[0,0,0],.68);
    } else if (role === 'backdrop') {
      result = light ? ink : nav;
    } else if (alpha === 1 && exact.has(source.join()) && !(light && role === 'text' && value < 75)) {
      result = exact.get(source.join());
    } else if (!neutral) {
      if (!light) result = value < 83 ? mix(card, source, .37) : source;
      else if (role === 'text' || role === 'line' || value > 117) {
        result = mix(source.map(channel => channel * Math.min(1, 90 / Math.max(value, 1))), ink, .14);
      } else {
        result = mix(scale(value, surfaces), source, .14);
      }
    } else if (olive && chroma > 24 && value > 138) {
      result = role === 'text' && !light ? mix(accent,ink,.13) : accent;
    } else if (role === 'text') {
      result = value < 75 ? (light ? white : mix(nav,[0,0,0],.48)) : scale(value,text);
    } else if (role === 'line' && alpha === 1 && value < 105) {
      result = light ? mix(line,muted,clamp((value - 45) / 135)) : mix(card,line,clamp(value / 54));
    } else if (value < 107) {
      result = scale(value,surfaces);
    } else {
      result = light ? mix(line,accent,clamp((value - 130) / 105)) : mix(line,muted,clamp((value - 88) / 150));
    }
    if (light && role === 'text' && alpha >= .12) alpha = Math.max(.84,alpha);
    const channels = result.map(Math.round).join(', ');
    const output = alpha === 1 ? `rgb(${channels})` : `rgba(${channels}, ${alpha})`;
    cache.set(key,output);
    return output;
  };
}

const colorTokens = /url\([^)]*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[0-9a-f]{3,8}\b|rgba?\([^()]+\)|(?<![\w-])(?:white|black)(?![\w-])/gi;
function translateValue(value, role, translate) {
  return value.replace(colorTokens, token => {
    if (token[0] === '#') {
      let hex = token.slice(1);
      if (hex.length === 3 || hex.length === 4) hex = [...hex].map(c=>c+c).join('');
      if (hex.length !== 6 && hex.length !== 8) return token;
      return translate(rgb('#'+hex.slice(0,6)), hex.length === 8 ? +(parseInt(hex.slice(6),16)/255).toFixed(4) : 1, role);
    }
    if (token.toLowerCase() === 'white') return translate([255,255,255],1,role);
    if (token.toLowerCase() === 'black') return translate([0,0,0],1,role);
    if (!/^rgba?\(/i.test(token)) return token;
    const args = token.slice(token.indexOf('(')+1,-1).trim().split(/[,/\s]+/);
    if (args.length < 3 || !args.every(part=>/^\d*\.?\d+%?$/.test(part))) return token;
    const number = (part, max) => part.endsWith('%') ? parseFloat(part) * max / 100 : Number(part);
    return translate(args.slice(0,3).map(part=>number(part,255)),args[3] ? number(args[3],1) : 1,role);
  });
}

function roleFor(property, selector) {
  if (/shadow$/.test(property) || property === 'filter') return 'shadow';
  if (/::backdrop/.test(selector)) return 'backdrop';
  if (/^--(?:bg|nav|panel|.*-(?:bg|well|surface|card)(?:-|$))/.test(property)) return 'surface';
  if (/^(?:color|fill|stroke|stop-color|-webkit-text-fill-color)$|^--(?:.*-)?(?:ink|muted|faint|dim|fg|text)(?:-|$)/.test(property)) return 'text';
  if (/border|outline|^--(?:.*-)?line(?:-|$)/.test(property)) return 'line';
  return 'surface';
}

function styleProperties(style) {
  // CSSOM exposes shorthand parts as empty when the authored value uses var().
  // Read the serialized declaration names to retain the whole shorthand.
  return new Set(Array.from(style.cssText.matchAll(/(?:^|;)\s*([-\w]+)\s*:/g), match => match[1]));
}

const colorProperty = /color|background|border|outline|shadow|^--|^fill$|^stroke$|^filter$/;
const sourceDirectory = new URL('.',import.meta.url).href;
const originals = [];
const inlineOriginals = new WeakMap();
let currentId = DEFAULT_THEME;
let translate;
let captured = false;

function captureRules(rules) {
  for (const rule of rules) {
    if (rule.style) {
      for (const property of styleProperties(rule.style)) {
        if (!colorProperty.test(property)) continue;
        const value = rule.style.getPropertyValue(property);
        if (!value.match(colorTokens)) continue;
        originals.push({style:rule.style, property, value, priority:rule.style.getPropertyPriority(property), role:roleFor(property,rule.selectorText || '')});
      }
    }
    if (rule.cssRules) captureRules(rule.cssRules);
  }
}

async function captureStyles() {
  if (captured) return;
  const inaccessible = [];
  const readable = [];
  for (const sheet of document.styleSheets) {
    if (sheet.href && (!sheet.href.startsWith(sourceDirectory) || sheet.href.includes('/sketch/') || sheet.href.endsWith('/theme-settings.css'))) continue;
    try { readable.push(sheet.cssRules); }
    catch (error) {
      if (error.name !== 'SecurityError' || !sheet.href) throw error;
      inaccessible.push(sheet);
    }
  }
  // Chromium treats linked file: stylesheets as opaque. Electron provides
  // the bundled app styles through its existing renderer bridge in that case.
  if (inaccessible.length) {
    const sources = await window.katman.do('themeStyles');
    const sheets = inaccessible.map(sheet => [sheet, sources[decodeURIComponent(sheet.href.split('/').at(-1))]]);
    if (sheets.some(([,css])=>typeof css !== 'string')) throw Error('Arayüz renkleri yüklenemedi.');
    for (const [original,css] of sheets) {
      const style = document.createElement('style');
      style.textContent = css;
      original.ownerNode.after(style);
      original.disabled = true;
      readable.push(style.sheet.cssRules);
    }
  }
  readable.forEach(captureRules);
  captured = true;
}

function updateInline(node) {
  if ((!translate && !inlineOriginals.has(node)) || !node.style || node.closest('.theme-sample, .excalidraw, .xterm')) return;
  const saved = inlineOriginals.get(node) || new Map();
  for (const property of styleProperties(node.style)) {
    // Custom inline colors are agent, project and chart data.
    if (property.startsWith('--') || !colorProperty.test(property)) continue;
    const value = node.style.getPropertyValue(property);
    const previous = saved.get(property);
    if (translate && previous?.theme === currentId && previous.rendered === value) continue;
    const source = previous?.rendered === value ? previous.source : value;
    if (!source.match(colorTokens)) { saved.delete(property); continue; }
    const next = translate ? translateValue(source,roleFor(property,''),translate) : source;
    if (next !== value) node.style.setProperty(property,next,node.style.getPropertyPriority(property));
    if (translate) saved.set(property,{source,rendered:node.style.getPropertyValue(property),theme:currentId});
  }
  if (translate && saved.size) inlineOriginals.set(node,saved);
  if (!translate) inlineOriginals.delete(node);
}

function updateInlineTree(node) {
  if (node.nodeType !== 1) return;
  if (node.hasAttribute('style')) updateInline(node);
  node.querySelectorAll('[style]').forEach(updateInline);
}

export const activeTheme = () => THEMES[currentId];
export const activeThemeId = () => currentId;
export const onThemeChange = listener => {
  document.addEventListener('katman-theme-change',listener);
  return () => document.removeEventListener('katman-theme-change',listener);
};

export async function setTheme(id, {persist = true} = {}) {
  if (!Object.hasOwn(THEMES,id)) return false;
  if (id !== currentId) {
    await captureStyles();
    const theme = THEMES[id];
    translate = id === DEFAULT_THEME ? null : colorTranslator(theme);
    for (const {style, property, value, priority, role} of originals) {
      const next = translate ? translateValue(value,role,translate) : value;
      if (style.getPropertyValue(property) !== next) style.setProperty(property,next,priority);
    }
    currentId = id;
    const root = document.documentElement;
    root.dataset.theme = id;
    root.dataset.themeMode = theme.mode;
    root.style.colorScheme = theme.mode;
    root.style.setProperty('--theme-on-accent',theme.mode === 'light' ? '#ffffff' : theme.nav);
    updateInlineTree(document.body);
    document.dispatchEvent(new CustomEvent('katman-theme-change'));
  }
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY,id); }
    catch { return false; }
  }
  return true;
}

export async function initTheme() {
  let saved;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
  if (Object.hasOwn(THEMES,saved)) {
    try { await setTheme(saved,{persist:false}); }
    catch (error) { console.error('Kaydedilen tema yüklenemedi.',error); }
  }
  new MutationObserver(records => {
    if (!captured) return;
    for (const record of records) {
      if (record.type === 'attributes') updateInline(record.target);
      else record.addedNodes.forEach(updateInlineTree);
    }
  }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['style']});
}

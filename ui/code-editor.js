// VS Code tarzı dosya gezgini simgeleri, akıllı uzantı şablonları, sözdizimi renklendirme ve canlı kod editörü.
import { esc, icon } from './shared.js';

const LANGS = {
  html: { id: 'html', label: 'HTML5', badge: 'HTML', color: '#f08c62' },
  htm:  { id: 'html', label: 'HTML5', badge: 'HTML', color: '#f08c62' },
  css:  { id: 'css',  label: 'CSS', badge: 'CSS', color: '#7cc4fa' },
  scss: { id: 'css',  label: 'SCSS', badge: 'SCSS', color: '#e694bd' },
  less: { id: 'css',  label: 'LESS', badge: 'LESS', color: '#8ab4f8' },
  js:   { id: 'js',   label: 'JavaScript', badge: 'JS', color: '#f3d673' },
  mjs:  { id: 'js',   label: 'JavaScript (ESM)', badge: 'MJS', color: '#f3d673' },
  cjs:  { id: 'js',   label: 'JavaScript (CJS)', badge: 'CJS', color: '#f3d673' },
  jsx:  { id: 'js',   label: 'React JSX', badge: 'JSX', color: '#7dd3fc' },
  ts:   { id: 'js',   label: 'TypeScript', badge: 'TS', color: '#60a5fa' },
  tsx:  { id: 'js',   label: 'React TSX', badge: 'TSX', color: '#60a5fa' },
  json: { id: 'json', label: 'JSON', badge: 'JSON', color: '#d2f47a' },
  jsonc:{ id: 'json', label: 'JSONC', badge: 'JSON', color: '#d2f47a' },
  md:   { id: 'md',   label: 'Markdown', badge: 'MD', color: '#a7f3d0' },
  mdx:  { id: 'md',   label: 'MDX', badge: 'MDX', color: '#a7f3d0' },
  py:   { id: 'py',   label: 'Python', badge: 'PY', color: '#74c0fc' },
  sh:   { id: 'sh',   label: 'Shell', badge: 'SH', color: '#8ce99a' },
  bash: { id: 'sh',   label: 'Bash', badge: 'SH', color: '#8ce99a' },
  ps1:  { id: 'sh',   label: 'PowerShell', badge: 'PS1', color: '#74c0fc' },
  yml:  { id: 'yaml', label: 'YAML', badge: 'YML', color: '#f2a7c6' },
  yaml: { id: 'yaml', label: 'YAML', badge: 'YAML', color: '#f2a7c6' },
  toml: { id: 'yaml', label: 'TOML', badge: 'TOML', color: '#d8b4fe' },
  sql:  { id: 'sql',  label: 'SQL', badge: 'SQL', color: '#facc15' },
  svg:  { id: 'html', label: 'SVG', badge: 'SVG', color: '#fbbf24' },
  xml:  { id: 'html', label: 'XML', badge: 'XML', color: '#fb923c' },
  cs:   { id: 'js',   label: 'C#', badge: 'C#', color: '#a78bfa' },
  rs:   { id: 'js',   label: 'Rust', badge: 'RS', color: '#fb923c' },
  go:   { id: 'js',   label: 'Go', badge: 'GO', color: '#67e8f9' },
  txt:  { id: 'plain',label: 'Düz Metin', badge: 'TXT', color: '#9cb09e' }
};

export function detectLanguage(filePath = '') {
  const base = String(filePath || '').split(/[\\/]/).pop() || '';
  const lower = base.toLowerCase();
  if (lower === 'dockerfile') return { id: 'sh', label: 'Dockerfile', badge: 'DKR', color: '#60a5fa' };
  if (lower.startsWith('.env')) return { id: 'yaml', label: 'Ortam Değişkeni', badge: 'ENV', color: '#facc15' };
  const ext = lower.includes('.') ? lower.split('.').pop() : '';
  return LANGS[ext] || { id: 'plain', label: ext ? ext.toUpperCase() : 'Metin', badge: (ext || 'TXT').slice(0, 4).toUpperCase(), color: '#9cb09e' };
}

export function fileBadgeHtml(name) {
  const lang = detectLanguage(name);
  return `<span class="vsc-ext-badge" style="--ext-c:${lang.color}">${esc(lang.badge)}</span>`;
}

// Dosya adına göre akıllı başlangıç şablonu (örn. index.html -> HTML5 iskeleti, App.tsx -> React bileşeni).
export function smartTemplateFor(fileName = '') {
  const base = String(fileName || '').split(/[\\/]/).pop() || '';
  const stem = base.replace(/\.[^.]+$/, '') || 'belge';
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  const pascal = stem.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('') || 'Component';
  const templates = {
    html: `<!DOCTYPE html>\n<html lang="tr">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>${stem}</title>\n</head>\n<body>\n  <main>\n    <h1>${stem}</h1>\n  </main>\n</body>\n</html>\n`,
    htm:  `<!DOCTYPE html>\n<html lang="tr">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>${stem}</title>\n</head>\n<body>\n  <h1>${stem}</h1>\n</body>\n</html>\n`,
    css:  `/* ${base} */\n:root {\n  --bg: #0f1410;\n  --fg: #eaf2e6;\n}\n\nbody {\n  margin: 0;\n  background: var(--bg);\n  color: var(--fg);\n}\n`,
    scss: `// ${base}\n$accent: #d2f47a;\n`,
    js:   `// ${base}\n\nexport function main() {\n  \n}\n`,
    mjs:  `// ${base}\n\nexport function main() {\n  \n}\n`,
    cjs:  `// ${base}\n'use strict';\n\nmodule.exports = {};\n`,
    ts:   `// ${base}\n\nexport function main(): void {\n  \n}\n`,
    jsx:  `export default function ${pascal}() {\n  return (\n    <section>\n      <h1>${pascal}</h1>\n    </section>\n  );\n}\n`,
    tsx:  `export default function ${pascal}() {\n  return (\n    <section>\n      <h1>${pascal}</h1>\n    </section>\n  );\n}\n`,
    json: `{\n  "name": "${stem}"\n}\n`,
    md:   `# ${stem}\n\n`,
    py:   `# ${base}\n\ndef main() -> None:\n    pass\n\n\nif __name__ == "__main__":\n    main()\n`,
    ps1:  `# ${base}\n$ErrorActionPreference = 'Stop'\n`,
    sh:   `#!/usr/bin/env bash\nset -euo pipefail\n\n`,
    sql:  `-- ${base}\nSELECT 1;\n`,
    svg:  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">\n  <rect width="64" height="64" rx="12" fill="#18221b"/>\n</svg>\n`,
    yml:  `# ${base}\nname: ${stem}\n`,
    yaml: `# ${base}\nname: ${stem}\n`
  };
  return templates[ext] ?? '';
}

const JS_KW = new Set(['import','export','from','default','const','let','var','function','return','if','else','for','while','do','switch','case','break','continue','class','extends','new','this','super','try','catch','finally','throw','async','await','yield','typeof','instanceof','in','of','void','delete','interface','type','enum','implements','public','private','protected','readonly','as','satisfies','fn','pub','mut','impl','struct','match','package','func','defer','go','chan','using','namespace','static']);
const PY_KW = new Set(['def','class','return','if','elif','else','for','while','break','continue','import','from','as','try','except','finally','raise','with','yield','lambda','pass','and','or','not','in','is','async','await','global','nonlocal']);
const SH_KW = new Set(['if','then','else','elif','fi','for','do','done','while','case','esac','function','local','export','return','exit','set','foreach','param','try','catch','finally']);
const SQL_KW = new Set(['select','from','where','join','left','right','inner','outer','on','group','by','order','asc','desc','limit','insert','into','values','update','set','delete','create','table','drop','alter','index','and','or','not','null','as','distinct','having','union','case','when','then','else','end']);
const LIT_KW = new Set(['true','false','null','undefined','NaN','Infinity','None','True','False','$true','$false','$null']);

function highlightHtml(code) {
  let out = '', i = 0, n = code.length;
  while (i < n) {
    if (code.startsWith('<!--', i)) {
      const end = code.indexOf('-->', i + 4);
      const slice = end < 0 ? code.slice(i) : code.slice(i, end + 3);
      out += `<span class="tok-cm">${esc(slice)}</span>`;
      i += slice.length;
      continue;
    }
    if (code[i] === '<') {
      const m = /^<(\/?)([A-Za-z!][\w:-]*)([\s\S]*?)(\/?)>/.exec(code.slice(i));
      if (m) {
        const [, slash, tag, attrs, closeSlash] = m;
        const attrHtml = attrs.replace(/([\w:-]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/g, (_, k, eq, v) =>
          `<span class="tok-attr">${esc(k)}</span>${esc(eq)}<span class="tok-str">${esc(v)}</span>`
        );
        out += `<span class="tok-punc">&lt;${esc(slash)}</span><span class="tok-tag">${esc(tag)}</span>${attrHtml}<span class="tok-punc">${esc(closeSlash)}&gt;</span>`;
        i += m[0].length;
        continue;
      }
    }
    const next = code.indexOf('<', i + 1);
    const plain = next < 0 ? code.slice(i) : code.slice(i, next);
    out += esc(plain);
    i += plain.length;
  }
  return out;
}

function highlightJson(code) {
  return code.replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (m, str, colon, lit) => {
    if (str) return colon ? `<span class="tok-attr">${esc(str)}</span>${esc(colon)}` : `<span class="tok-str">${esc(str)}</span>`;
    if (lit) return `<span class="tok-lit">${esc(lit)}</span>`;
    return `<span class="tok-num">${esc(m)}</span>`;
  });
}

function highlightCss(code) {
  let out = '', i = 0, n = code.length;
  const re = /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[0-9a-fA-F]{3,8}\b)|(\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s|deg|fr)?\b)|(@[\w-]+)|([a-zA-Z-]+(?=\s*:))/g;
  let m;
  while ((m = re.exec(code))) {
    if (m.index > i) out += esc(code.slice(i, m.index));
    const [full, cm, str, hex, num, at, prop] = m;
    if (cm) out += `<span class="tok-cm">${esc(cm)}</span>`;
    else if (str) out += `<span class="tok-str">${esc(str)}</span>`;
    else if (hex) out += `<span class="tok-num">${esc(hex)}</span>`;
    else if (num) out += `<span class="tok-num">${esc(num)}</span>`;
    else if (at) out += `<span class="tok-kw">${esc(at)}</span>`;
    else if (prop) out += `<span class="tok-attr">${esc(prop)}</span>`;
    else out += esc(full);
    i = m.index + full.length;
  }
  if (i < n) out += esc(code.slice(i));
  return out;
}

function highlightMarkdown(code) {
  return code.split('\n').map(line => {
    if (/^\s*#{1,6}\s/.test(line)) return `<span class="tok-fn">${esc(line)}</span>`;
    if (/^\s*```/.test(line)) return `<span class="tok-kw">${esc(line)}</span>`;
    if (/^\s*>\s/.test(line)) return `<span class="tok-cm">${esc(line)}</span>`;
    return esc(line)
      .replace(/(`[^`]+`)/g, '<span class="tok-str">$1</span>')
      .replace(/(\*\*[^*]+\*\*)/g, '<span class="tok-attr">$1</span>');
  }).join('\n');
}

function highlightGeneric(code, langId) {
  const kwSet = langId === 'py' ? PY_KW : langId === 'sh' ? SH_KW : langId === 'sql' ? SQL_KW : JS_KW;
  const cmPattern = langId === 'py' || langId === 'sh' || langId === 'yaml'
    ? '(#[^\\n]*)'
    : langId === 'sql'
      ? '(--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)'
      : '(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)';
  const re = new RegExp(`${cmPattern}|(\`(?:\\\\.|[^\`\\\\])*\`|"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|\\b(\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b|\\b([A-Za-z_$][\\w$]*)\\b(\\s*\\()?`, 'g');
  let out = '', i = 0, m;
  while ((m = re.exec(code))) {
    if (m.index > i) out += esc(code.slice(i, m.index));
    const [full, cm, str, num, ident, paren] = m;
    if (cm) out += `<span class="tok-cm">${esc(cm)}</span>`;
    else if (str) out += `<span class="tok-str">${esc(str)}</span>`;
    else if (num) out += `<span class="tok-num">${esc(num)}</span>`;
    else if (ident) {
      const check = langId === 'sql' ? ident.toLowerCase() : ident;
      if (kwSet.has(check)) out += `<span class="tok-kw">${esc(ident)}</span>${esc(paren || '')}`;
      else if (LIT_KW.has(ident)) out += `<span class="tok-lit">${esc(ident)}</span>${esc(paren || '')}`;
      else if (paren) out += `<span class="tok-fn">${esc(ident)}</span>${esc(paren)}`;
      else out += esc(full);
    } else out += esc(full);
    i = m.index + full.length;
  }
  if (i < code.length) out += esc(code.slice(i));
  return out;
}

export function highlightCode(text, langId = 'plain') {
  const src = String(text ?? '');
  if (!src) return '';
  if (src.length > 220000 || langId === 'plain') return esc(src);
  if (langId === 'html') return highlightHtml(src);
  if (langId === 'json') return highlightJson(src);
  if (langId === 'css') return highlightCss(src);
  if (langId === 'md') return highlightMarkdown(src);
  return highlightGeneric(src, langId);
}

export function lineNumbersHtml(text) {
  const count = Math.max(1, String(text ?? '').split('\n').length);
  let out = '';
  for (let i = 1; i <= count; i++) out += `<span>${i}</span>`;
  return out;
}

export function cursorLineCol(text, pos) {
  const before = String(text ?? '').slice(0, Math.max(0, pos || 0));
  const lines = before.split('\n');
  return { line: lines.length, col: lines[lines.length - 1].length + 1 };
}

export function renderFileHeader(rel, { editing = false, dirty = false, isImage = false, wrap = false, readerMode = false, canReader = false } = {}) {
  if (!rel) return '<b id="fileName" class="mono">Önizleme</b>';
  const parts = String(rel).replace(/\\/g, '/').split('/');
  const crumb = parts.map((p, i) => `<span class="${i === parts.length - 1 ? 'vsc-crumb-file' : 'vsc-crumb-dir'}">${esc(p)}</span>`).join('<span class="vsc-crumb-sep">/</span>');
  const dirtyDot = dirty ? '<span class="vsc-dirty-dot" title="Kaydedilmemiş değişiklik">● Kaydedilmedi</span>' : '';
  const readerSeg = canReader && !editing && !isImage
    ? `<span class="vsc-mode-seg" role="group" aria-label="Görünüm modu"><button type="button" class="mini${readerMode ? ' active' : ''}" data-vsc-act="reader" title="Editoryal okuma modu ve İçindekiler">${icon('book-open')}Okuma</button><button type="button" class="mini${!readerMode ? ' active' : ''}" data-vsc-act="source" title="Ham kaynak kodu">${icon('file-code-2')}Kaynak</button></span>`
    : '';
  const rightBtns = isImage
    ? `<button type="button" class="mini" data-vsc-act="popout" title="Geniş önizlemede aç">${icon('maximize-2')}Büyüt</button>`
      + `<button type="button" class="mini" data-vsc-act="copyPath">${icon('copy')}Yolu kopyala</button>`
    : editing
      ? `<button type="button" class="mini${wrap ? ' active' : ''}" data-vsc-act="wrap" title="Sözcük kaydır">${icon('wrap-text')}</button>`
        + `<button type="button" class="mini" data-vsc-act="cancel">${icon('x')}İptal</button>`
        + `<button type="button" class="mini primary" data-vsc-act="save">${icon('save')}Kaydet</button>`
      : readerSeg
        + (!readerMode ? `<button type="button" class="mini${wrap ? ' active' : ''}" data-vsc-act="wrap" title="Sözcük kaydır">${icon('wrap-text')}</button>` : '')
        + `<button type="button" class="mini" data-vsc-act="popout" title="Tam ekran okuyucuda aç">${icon('maximize-2')}</button>`
        + `<button type="button" class="mini" data-vsc-act="copy">${icon('copy')}Kopyala</button>`
        + `<button type="button" class="mini primary" data-vsc-act="edit">${icon('pencil')}Düzenle</button>`;
  return `<div class="vsc-head-left" id="fileName">${fileBadgeHtml(rel)}<span class="vsc-crumbs" title="${esc(rel)}">${crumb}</span>${dirtyDot}</div><div class="vsc-head-actions">${rightBtns}</div>`;
}

export function renderCodeView({ rel, text = '', image = '', editing = false, wrap = false, cursor = { line: 1, col: 1 } }) {
  if (image) {
    return `<div class="vsc-image-wrap"><img class="preview-img" alt="Dosya önizlemesi" src="${image}"></div>`;
  }
  const lang = detectLanguage(rel);
  const lineCount = Math.max(1, String(text).split('\n').length);
  const highlighted = highlightCode(text, lang.id);
  const wrapCls = wrap ? ' is-wrap' : '';
  const body = editing
    ? `<div class="vsc-editor-grid${wrapCls}">
        <div class="vsc-gutter" id="vscGutter" aria-hidden="true">${lineNumbersHtml(text)}</div>
        <div class="vsc-editor-stage" id="vscStage">
          <pre class="vsc-highlight-layer" id="vscHighlight" aria-hidden="true"><code>${highlighted}\n</code></pre>
          <textarea id="vscTextarea" class="vsc-textarea" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" wrap="${wrap ? 'soft' : 'off'}" aria-label="Kod editörü">${esc(text)}</textarea>
        </div>
      </div>`
    : `<div class="vsc-viewer-grid${wrapCls}">
        <div class="vsc-gutter" aria-hidden="true">${lineNumbersHtml(text)}</div>
        <pre class="vsc-code-view"><code>${highlighted}</code></pre>
      </div>`;
  const statusBar = `<div class="vsc-statusbar">
      <div class="vsc-sb-left">
        <span class="vsc-sb-mode ${editing ? 'is-edit' : ''}">${editing ? 'Düzenleniyor · Ctrl+S kaydet' : 'Salt okunur'}</span>
        <span id="vscCursorPos">Satır ${cursor.line}, Sütun ${cursor.col}</span>
        <span>${lineCount} satır</span>
      </div>
      <div class="vsc-sb-right">
        <span>2 Boşluk</span>
        <span>UTF-8</span>
        <span class="vsc-sb-lang" style="--ext-c:${lang.color}">${esc(lang.label)}</span>
      </div>
    </div>`;
  return `<div class="vsc-shell">${body}${statusBar}</div>`;
}

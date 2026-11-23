const fs = require('node:fs');
const path = require('node:path');

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.svelte-kit',
  '.cache', '.turbo', '.parcel-cache', 'out', 'coverage', 'target', 'vendor',
  '__pycache__', '.venv', 'venv', '.smoke', '.codegraph', 'graphify-out',
  'graft', '.katman', '.idea', '.vs'
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.bmp', '.tiff', '.avif',
  '.mp4', '.webm', '.mov', '.avi', '.mp3', '.wav', '.ogg', '.flac',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.zip', '.gz', '.tar', '.7z', '.rar', '.br',
  '.exe', '.dll', '.node', '.so', '.dylib', '.bin', '.pdb', '.asar', '.pak',
  '.pdf', '.sqlite', '.sqlite3', '.db', '.lnk', '.icns', '.wasm', '.pyc'
]);

const LANG_BY_EXT = {
  '.js': ['js', 'JavaScript', '#f5d565', 'c'],
  '.cjs': ['js', 'JavaScript', '#f5d565', 'c'],
  '.mjs': ['js', 'JavaScript', '#f5d565', 'c'],
  '.jsx': ['js', 'JavaScript', '#f5d565', 'c'],
  '.ts': ['ts', 'TypeScript', '#60a5fa', 'c'],
  '.tsx': ['ts', 'TypeScript', '#60a5fa', 'c'],
  '.mts': ['ts', 'TypeScript', '#60a5fa', 'c'],
  '.cts': ['ts', 'TypeScript', '#60a5fa', 'c'],
  '.css': ['css', 'CSS', '#a78bfa', 'c'],
  '.scss': ['css', 'CSS / SCSS', '#a78bfa', 'c'],
  '.sass': ['css', 'CSS / SCSS', '#a78bfa', 'c'],
  '.less': ['css', 'CSS / Less', '#a78bfa', 'c'],
  '.html': ['html', 'HTML', '#fb923c', 'html'],
  '.htm': ['html', 'HTML', '#fb923c', 'html'],
  '.vue': ['html', 'Vue', '#4ade80', 'html'],
  '.svelte': ['html', 'Svelte', '#fb923c', 'html'],
  '.json': ['json', 'JSON', '#94d2bd', 'none'],
  '.jsonc': ['json', 'JSON', '#94d2bd', 'c'],
  '.yaml': ['config', 'YAML / Config', '#7dd3fc', 'hash'],
  '.yml': ['config', 'YAML / Config', '#7dd3fc', 'hash'],
  '.toml': ['config', 'TOML / Config', '#7dd3fc', 'hash'],
  '.ini': ['config', 'Config', '#7dd3fc', 'hash'],
  '.env': ['config', 'Config', '#7dd3fc', 'hash'],
  '.md': ['md', 'Markdown', '#cbd5e1', 'none'],
  '.mdx': ['md', 'Markdown', '#cbd5e1', 'none'],
  '.txt': ['txt', 'Metin', '#94a3b8', 'none'],
  '.py': ['py', 'Python', '#4ade80', 'hash'],
  '.pyi': ['py', 'Python', '#4ade80', 'hash'],
  '.rs': ['rs', 'Rust', '#f97316', 'c'],
  '.go': ['go', 'Go', '#38bdf8', 'c'],
  '.c': ['cpp', 'C / C++', '#818cf8', 'c'],
  '.h': ['cpp', 'C / C++', '#818cf8', 'c'],
  '.cpp': ['cpp', 'C / C++', '#818cf8', 'c'],
  '.hpp': ['cpp', 'C / C++', '#818cf8', 'c'],
  '.cc': ['cpp', 'C / C++', '#818cf8', 'c'],
  '.cs': ['cs', 'C#', '#c084fc', 'c'],
  '.java': ['java', 'Java', '#f472b6', 'c'],
  '.kt': ['kt', 'Kotlin', '#c084fc', 'c'],
  '.kts': ['kt', 'Kotlin', '#c084fc', 'c'],
  '.sql': ['sql', 'SQL', '#2dd4bf', 'sql'],
  '.sh': ['sh', 'Kabuk', '#a3e635', 'hash'],
  '.bash': ['sh', 'Kabuk', '#a3e635', 'hash'],
  '.zsh': ['sh', 'Kabuk', '#a3e635', 'hash'],
  '.ps1': ['sh', 'PowerShell', '#a3e635', 'hash'],
  '.bat': ['sh', 'Batch', '#a3e635', 'none'],
  '.cmd': ['sh', 'Batch', '#a3e635', 'none'],
  '.xml': ['xml', 'XML / SVG', '#fbbf24', 'html'],
  '.svg': ['xml', 'XML / SVG', '#fbbf24', 'html'],
  '.php': ['php', 'PHP', '#818cf8', 'c'],
  '.rb': ['rb', 'Ruby', '#fb7185', 'hash'],
  '.swift': ['swift', 'Swift', '#fb923c', 'c'],
  '.dart': ['dart', 'Dart', '#38bdf8', 'c'],
  '.iss': ['config', 'Installer', '#7dd3fc', 'none']
};

function classifyFile(name) {
  const ext = path.extname(name).toLowerCase();
  if (BINARY_EXTS.has(ext)) return { binary: true, id: 'asset', label: 'Medya / İkili', color: '#64748b', style: 'none' };
  const entry = LANG_BY_EXT[ext];
  if (entry) return { binary: false, id: entry[0], label: entry[1], color: entry[2], style: entry[3] };
  const low = name.toLowerCase();
  if (low === 'dockerfile' || low === 'makefile' || low.startsWith('.git') || low === '.ignore' || low === '.npmrc') {
    return { binary: false, id: 'config', label: 'Config', color: '#7dd3fc', style: 'hash' };
  }
  return { binary: false, id: 'other', label: 'Diğer', color: '#94a3b8', style: 'none' };
}

function countTextLines(buf, style = 'none') {
  if (!buf.length) return { lines: 0, codeLines: 0, blankLines: 0, commentLines: 0, binary: false };
  // İlk 4 KB'ta null byte varsa ikili dosya say
  const probeLen = Math.min(buf.length, 4096);
  for (let i = 0; i < probeLen; i++) {
    if (buf[i] === 0) return { lines: 0, codeLines: 0, blankLines: 0, commentLines: 0, binary: true };
  }
  const text = buf.toString('utf8');
  const rawLines = text.split(/\r?\n/);
  // Sondaki tek boş yeni satırı fazladan sayma
  if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') rawLines.pop();
  let blankLines = 0, commentLines = 0, inBlock = false;
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) { blankLines++; continue }
    if (style === 'c') {
      if (inBlock) {
        commentLines++;
        if (trimmed.includes('*/')) inBlock = false;
        continue;
      }
      if (trimmed.startsWith('//')) { commentLines++; continue }
      if (trimmed.startsWith('/*')) {
        commentLines++;
        if (!trimmed.includes('*/')) inBlock = true;
        continue;
      }
    } else if (style === 'hash') {
      if (trimmed.startsWith('#')) { commentLines++; continue }
    } else if (style === 'sql') {
      if (trimmed.startsWith('--')) { commentLines++; continue }
    } else if (style === 'html') {
      if (inBlock) {
        commentLines++;
        if (trimmed.includes('-->')) inBlock = false;
        continue;
      }
      if (trimmed.startsWith('<!--')) {
        commentLines++;
        if (!trimmed.includes('-->')) inBlock = true;
        continue;
      }
    }
  }
  const lines = rawLines.length;
  const codeLines = Math.max(0, lines - blankLines - commentLines);
  return { lines, codeLines, blankLines, commentLines, binary: false };
}

function computeProjectStats(rootDir, { subDir = '', maxFiles = 25000, maxFileBytes = 2 * 1024 * 1024 } = {}) {
  const started = Date.now();
  const realRoot = fs.realpathSync(rootDir);
  const normSub = String(subDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const baseDir = normSub ? path.resolve(realRoot, normSub) : realRoot;
  const relCheck = path.relative(realRoot, baseDir);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) throw Error('Proje dışındaki klasör taranamaz.');
  if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) throw Error('Hedef klasör bulunamadı.');

  let folders = 0, files = 0, codeFiles = 0, assetFiles = 0;
  let lines = 0, codeLines = 0, blankLines = 0, commentLines = 0, bytes = 0;
  let truncated = false;
  const skippedDirs = new Set();
  const langMap = new Map();
  const largest = [];

  const stack = [baseDir];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) { skippedDirs.add(entry.name); continue }
        folders++;
        stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (files >= maxFiles) { truncated = true; break }
      files++;
      let size = 0;
      try { size = fs.statSync(full).size } catch { continue }
      bytes += size;

      const info = classifyFile(entry.name);
      if (info.binary || size > maxFileBytes) {
        assetFiles++;
        continue;
      }
      let buf;
      try { buf = fs.readFileSync(full) } catch { assetFiles++; continue }
      const counted = countTextLines(buf, info.style);
      if (counted.binary) {
        assetFiles++;
        continue;
      }
      codeFiles++;
      lines += counted.lines;
      codeLines += counted.codeLines;
      blankLines += counted.blankLines;
      commentLines += counted.commentLines;

      let bucket = langMap.get(info.id);
      if (!bucket) {
        bucket = { id: info.id, label: info.label, color: info.color, files: 0, lines: 0, codeLines: 0, bytes: 0 };
        langMap.set(info.id, bucket);
      }
      bucket.files++;
      bucket.lines += counted.lines;
      bucket.codeLines += counted.codeLines;
      bucket.bytes += size;

      const rel = path.relative(realRoot, full).replace(/\\/g, '/');
      largest.push({ rel, name: entry.name, lang: info.label, color: info.color, lines: counted.lines, codeLines: counted.codeLines, bytes: size });
    }
    if (truncated) break;
  }

  const totalLangLines = [...langMap.values()].reduce((acc, x) => acc + x.lines, 0) || 1;
  const languages = [...langMap.values()]
    .sort((a, b) => b.lines - a.lines || b.files - a.files)
    .map(l => ({ ...l, pct: Number(((l.lines / totalLangLines) * 100).toFixed(1)) }));

  const largestFiles = largest
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 6);

  return {
    rel: normSub,
    folders,
    files,
    codeFiles,
    assetFiles,
    lines,
    codeLines,
    blankLines,
    commentLines,
    bytes,
    skippedDirs: [...skippedDirs].sort(),
    languages,
    largestFiles,
    truncated,
    durationMs: Date.now() - started
  };
}

module.exports = {
  SKIP_DIRS,
  classifyFile,
  countTextLines,
  computeProjectStats
};

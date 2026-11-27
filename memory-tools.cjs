const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), { execFile } = require('node:child_process'), { promisify } = require('node:util');
const run = promisify(execFile), mem = require('./memory.cjs');

const tools = ['rtk', 'graft', 'codegraph', 'codebase-memory-mcp', 'graphify', 'caveman', 'token-optimizer', 'claude-token-efficient'];
const ENGINE_IDS = ['claude', 'codex', 'gemini', 'opencode'];
const ENGINE_NAMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity', opencode: 'OpenCode' };
const NON_INDEX_TOOLS = new Set(['rtk', 'caveman', 'token-optimizer', 'claude-token-efficient']);
const pkg = { graft: '@nanonets/graft', codegraph: '@colbymchenry/codegraph' };
const repos = {
  rtk: 'rtk-ai/rtk',
  'codebase-memory-mcp': 'octacity-org/codebase-memory-mcp',
  caveman: 'JuliusBrussee/caveman',
  'claude-token-efficient': 'drona23/claude-token-efficient'
};
const mcpServe = { codegraph: ['serve', '--mcp'], graft: ['mcp'], 'codebase-memory-mcp': [] };
const DRONA_PROFILES = {
  default: { label: 'Genel (CLAUDE.md)', file: 'CLAUDE.md' },
  coding: { label: 'Kodlama (profiles/CLAUDE.coding.md)', file: 'profiles/CLAUDE.coding.md' },
  agents: { label: 'Ajanlar (profiles/CLAUDE.agents.md)', file: 'profiles/CLAUDE.agents.md' },
  analysis: { label: 'Analiz (profiles/CLAUDE.analysis.md)', file: 'profiles/CLAUDE.analysis.md' }
};
const TOKEN_OPTIMIZER_RULES = `# Model Routing & Token Optimization

## Quick Model Map
- Okuma/arama için hafif ve hızlı araçları kullan; geniş dosya okumalarını minimize et.
- Mimari sorularda önce Graphify raporuna, sembol/çağrı yolu sorgularında tek bir kod grafiği aracına (CodeGraph, Codebase Memory veya Graft) başvur; aynı soruyu birden fazla indeks aracına tekrar sorma.
- Hedef sembolü bulduktan sonra yalnız ilgili satır aralığını oku; aynı dosyayı değişmeden tekrar okuma ve bağımsız çağrıları paralel çalıştır.
- Gereksiz selamlama, dolgu ve tekrar özetlerden kaçın; yanıtları teknik doğrulukla kısa tut.`;

const RTK_RULE_BLOCK = `# RTK (Token-Saving CLI Proxy)
- Desteklenen salt okunur terminal komutlarında (git status/diff/log, test çıktıları, ls/find vb.) kuruluysa \`rtk\` ön ekini kullanarak terminal çıktı token tüketimini düşür.`;

const GRAPHIFY_RULE_BLOCK = `# Graphify (Knowledge Graph)
- Depoda \`graphify-out/GRAPH_REPORT.md\` veya \`Katman Office/eklentiler/graphify/\` varsa mimari sorularda önce bu bilgi grafiği raporundan yararlan.`;

const INDEX_TIMEOUT = 15 * 60 * 1000, INSTALL_TIMEOUT = 10 * 60 * 1000, QUICK_TIMEOUT = 60 * 1000;
const EXTS = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1'] : [''];
const running = new Map();
const queued = new Map();
let stateDir = '';

// Tool state lives outside the memory index so tools work before "Hafızayı başlat".
function configure(o = {}) { stateDir = o.dir || '' }
function stateFile(root) {
  const dir = typeof stateDir === 'function' ? stateDir() : stateDir;
  return dir ? path.join(dir, 'tools-' + crypto.createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 24) + '.json') : '';
}
function readState(root) {
  const f = stateFile(root);
  if (f && fs.existsSync(f)) try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {} } catch { }
  return { ...(mem.read(root).plugins || {}) }; // legacy location
}
function changeState(root, fn) {
  const st = readState(root); fn(st); const f = stateFile(root);
  if (!f) { mem.change(root, m => { m.plugins = st }); return st }
  fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.' + crypto.randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(st), { flag: 'wx' }); fs.renameSync(tmp, f); return st;
}
function patch(root, k, values) { changeState(root, st => { st[k] = { ...st[k], ...values } }) }

function homeDir(env = process.env) { return env.USERPROFILE || env.HOME || os.homedir() }
function knownDirs(env = process.env) {
  const home = homeDir(env), app = env.APPDATA || path.join(home, 'AppData', 'Roaming'), local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const python = [path.join(app, 'Python'), path.join(local, 'Programs', 'Python')].flatMap(base => {
    try { return fs.readdirSync(base).filter(d => /^Python\d+/i.test(d)).map(d => path.join(base, d, 'Scripts')) } catch { return [] }
  });
  return [path.join(home, 'cbm'), path.join(home, '.npm-global'), path.join(home, '.npm-global', 'bin'), path.join(app, 'npm'), path.join(home, 'scoop', 'shims'), ...python, path.join(home, '.local', 'bin')];
}
// PATH order wins; inside one folder .exe beats .cmd/.bat/.ps1. Relative PATH entries resolve against cwd.
// Skips 0-byte Windows Store App Execution Alias stubs in Microsoft\WindowsApps.
function find(name, env = process.env) {
  const raw = env.PATH ?? env.Path ?? '';
  const dirs = [...raw.split(path.delimiter).map(d => d.trim().replace(/^"|"$/g, '')).filter(Boolean).map(d => path.resolve(d)), ...knownDirs(env)];
  for (const dir of [...new Set(dirs)]) for (const ext of EXTS) {
    const f = path.join(dir, name + ext);
    try {
      const st = fs.statSync(f);
      if (!st.isFile()) continue;
      if (/WindowsApps/i.test(f) && st.size === 0) continue;
      return f;
    } catch { }
  }
  return '';
}
function ensureDirSafe(dir) {
  if (!dir) return;
  try {
    if (fs.existsSync(dir)) return;
    try {
      const lst = fs.lstatSync(dir);
      if (lst.isSymbolicLink()) {
        try { fs.unlinkSync(dir) } catch { fs.rmSync(dir, { recursive: true, force: true }) }
      }
    } catch { }
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    if (!fs.existsSync(dir)) throw err;
  }
}
function replaceExeSafely(srcBin, destBin) {
  if (!fs.existsSync(srcBin)) return;
  ensureDirSafe(path.dirname(destBin));
  const oldBin = destBin + '.old';
  try { fs.rmSync(oldBin, { force: true }) } catch { }
  if (fs.existsSync(destBin)) {
    try {
      fs.renameSync(destBin, oldBin);
    } catch {
      try { fs.renameSync(destBin, destBin + '.old.' + Date.now()) } catch { }
    }
  }
  try {
    fs.renameSync(srcBin, destBin);
  } catch {
    fs.copyFileSync(srcBin, destBin);
    try { fs.rmSync(srcBin, { force: true }) } catch { }
  }
  try { fs.rmSync(oldBin, { force: true }) } catch { }
}
function safe(base, ...parts) { let d = base; for (const p of parts) { d = path.join(d, p); if (fs.existsSync(d) && fs.lstatSync(d).isSymbolicLink()) throw Error('Bağlantılı indeks yolu kullanılamaz.') } return d }
function folder(root, k) { if (!tools.includes(k)) throw Error('Bilinmeyen araç'); return safe(mem.dir(root), 'eklentiler', k) }

function textContains(file, re) {
  try { if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false; return re.test(fs.readFileSync(file, 'utf8')) } catch { return false }
}
function dirHasMatch(dir, re, depth = 2) {
  try {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return '';
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (re.test(e.name)) return full;
      if (depth > 0 && e.isDirectory()) { const sub = dirHasMatch(full, re, depth - 1); if (sub) return sub }
    }
  } catch { }
  return '';
}
function engineSkillPath(engine, name, env = process.env) {
  const h = homeDir(env);
  if (engine === 'claude') return path.join(h, '.claude', 'skills', name, 'SKILL.md');
  if (engine === 'codex') return path.join(h, '.codex', 'skills', name, 'SKILL.md');
  if (engine === 'gemini') return path.join(h, '.gemini', 'config', 'skills', name, 'SKILL.md');
  if (engine === 'opencode') return path.join(h, '.config', 'opencode', 'skills', name, 'SKILL.md');
  return '';
}
function engineRulesPath(engine, env = process.env) {
  const h = homeDir(env);
  if (engine === 'claude') return path.join(h, '.claude', 'CLAUDE.md');
  if (engine === 'codex') return path.join(h, '.codex', 'AGENTS.md');
  if (engine === 'gemini') return path.join(h, '.gemini', 'GEMINI.md');
  if (engine === 'opencode') return path.join(h, '.config', 'opencode', 'AGENTS.md');
  return '';
}
function engineMcpConfigPaths(engine, env = process.env) {
  const h = homeDir(env);
  if (engine === 'claude') return [path.join(h, '.claude.json'), path.join(h, '.claude', 'settings.json')];
  if (engine === 'codex') return [path.join(h, '.codex', 'config.toml')];
  if (engine === 'gemini') return [path.join(h, '.gemini', 'antigravity', 'mcp_config.json'), path.join(h, '.gemini', 'settings.json')];
  if (engine === 'opencode') return [path.join(h, '.config', 'opencode', 'opencode.json'), path.join(h, '.config', 'opencode', 'opencode.jsonc')];
  return [];
}
function engineMcpHas(engine, name, env = process.env) {
  const h = homeDir(env), re = new RegExp('["\'\\s\\[\\.]' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
  for (const p of engineMcpConfigPaths(engine, env)) if (textContains(p, re)) return p;
  if (engine === 'claude') {
    const hit = dirHasMatch(path.join(h, '.claude', 'plugins'), new RegExp('^' + name + '$', 'i'), 3);
    if (hit) return hit;
  }
  return '';
}
function detectEngineDetail(k, eng, env = process.env) {
  const h = homeDir(env);
  if (k === 'caveman') {
    const sp = engineSkillPath(eng, 'caveman', env);
    if (fs.existsSync(sp)) return { ok: true, path: sp, detail: 'Skill dosyası bulundu' };
    if (eng === 'claude') {
      const plug = dirHasMatch(path.join(h, '.claude', 'plugins'), /^caveman$/i, 3);
      if (plug) return { ok: true, path: plug, detail: 'Claude eklentisi bulundu' };
    }
    if (eng === 'codex') {
      const ag = path.join(h, '.agents', 'skills', 'caveman', 'SKILL.md');
      if (fs.existsSync(ag)) return { ok: true, path: ag, detail: '.agents becerisi bulundu' };
    }
    if (eng === 'gemini') {
      const ext = path.join(h, '.gemini', 'extensions', 'caveman');
      if (fs.existsSync(ext)) return { ok: true, path: ext, detail: 'Gemini uzantısı bulundu' };
    }
    return { ok: false, path: sp, detail: 'Kurulu değil' };
  }
  if (k === 'token-optimizer') {
    const re = /Model Routing & Token Optimization|katman:token-optimizer|TOKEN_OPTIMIZER_/i;
    const rp = engineRulesPath(eng, env);
    if (textContains(rp, re)) return { ok: true, path: rp, detail: 'Token Optimizer kuralları aktif' };
    if (eng === 'claude') {
      const stp = path.join(h, '.claude', 'settings.json');
      if (textContains(stp, /TOKEN_OPTIMIZER_/i)) return { ok: true, path: stp, detail: 'settings.json ortam değişkenleri aktif' };
    }
    return { ok: false, path: rp, detail: 'Kurulu değil' };
  }
  if (k === 'claude-token-efficient') {
    const re = /katman:drona23-token-efficient|drona23\/claude-token-efficient|katman:claude-token-efficient/i;
    const rp = engineRulesPath(eng, env);
    if (textContains(rp, re)) return { ok: true, path: rp, detail: 'drona23/claude-token-efficient kuralları aktif' };
    return { ok: false, path: rp, detail: 'Kurulu değil' };
  }
  if (k === 'rtk') {
    const rp = engineRulesPath(eng, env);
    if (eng === 'claude') {
      const stp = path.join(h, '.claude', 'settings.json');
      if (textContains(stp, /\brtk\b|rtk-rewrite/i)) return { ok: true, path: stp, detail: 'Claude PreToolUse RTK kancası aktif' };
    }
    if (eng === 'opencode') {
      const pl = path.join(h, '.config', 'opencode', 'plugins', 'rtk.ts');
      if (fs.existsSync(pl)) return { ok: true, path: pl, detail: 'OpenCode RTK eklentisi aktif' };
    }
    if (textContains(rp, /katman:rtk|RTK \(Token-Saving/i)) return { ok: true, path: rp, detail: 'RTK kuralı aktif' };
    return { ok: false, path: rp, detail: 'Bu motora henüz bağlanmadı' };
  }
  if (k === 'graphify') {
    const sp = engineSkillPath(eng, 'graphify', env);
    if (fs.existsSync(sp)) return { ok: true, path: sp, detail: 'Graphify becerisi aktif' };
    const rp = engineRulesPath(eng, env);
    if (textContains(rp, /katman:graphify|graphify-out/i)) return { ok: true, path: rp, detail: 'Graphify kuralı aktif' };
    return { ok: false, path: rp, detail: 'Bu motora henüz bağlanmadı' };
  }
  if (mcpServe[k]) {
    const mcpPath = engineMcpHas(eng, k, env);
    if (mcpPath) return { ok: true, path: mcpPath, detail: 'MCP yapılandırması aktif' };
    return { ok: false, path: engineMcpConfigPaths(eng, env)[0] || '', detail: 'MCP kayıtlı değil' };
  }
  return { ok: false, path: '', detail: 'Kurulu değil' };
}
function detectEngineInstalls(k, env = process.env) {
  const out = { claude: false, codex: false, gemini: false, opencode: false };
  for (const eng of ENGINE_IDS) out[eng] = detectEngineDetail(k, eng, env).ok;
  return out;
}
function localBinary(root, k) {
  const base = folder(root, k);
  if (k === 'caveman') return safe(base, 'SKILL.md');
  if (k === 'token-optimizer') return safe(base, 'RULES.md');
  if (k === 'claude-token-efficient') return safe(base, 'CLAUDE.md');
  return pkg[k] ? safe(base, 'node_modules', '.bin', k + '.cmd') : k === 'graphify' ? safe(base, 'python', 'Scripts', 'graphify.exe') : safe(base, 'bin', k + '.exe');
}
function locateGlobal(k, env = process.env) {
  const h = homeDir(env);
  if (k === 'caveman') {
    const cli = find('caveman', env); if (cli) return { source: 'global', path: cli };
    for (const eng of ENGINE_IDS) { const d = detectEngineDetail(k, eng, env); if (d.ok) return { source: 'global', path: d.path } }
    return { source: null, path: '' };
  }
  if (k === 'token-optimizer') {
    for (const eng of ENGINE_IDS) { const d = detectEngineDetail(k, eng, env); if (d.ok) return { source: 'global', path: d.path } }
    return { source: null, path: '' };
  }
  if (k === 'claude-token-efficient') {
    const cached = path.join(h, '.katman', 'tools', 'claude-token-efficient', 'CLAUDE.md');
    for (const eng of ENGINE_IDS) { const d = detectEngineDetail(k, eng, env); if (d.ok) return { source: 'global', path: d.path } }
    if (fs.existsSync(cached)) return { source: 'global', path: cached };
    return { source: null, path: '' };
  }
  const global = find(k, env); return global ? { source: 'global', path: global } : { source: null, path: '' };
}
function locate(root, k, env = process.env) {
  const local = localBinary(root, k); if (fs.existsSync(local)) return { source: 'proje', path: local };
  return locateGlobal(k, env);
}
function binary(root, k) { return locate(root, k).path }
function existingProjectIndex(root, key) {
  if (key === 'graphify') {
    const g = safe(root, 'graphify-out', 'graph.json');
    const r = safe(root, 'graphify-out', 'GRAPH_REPORT.md');
    if (fs.existsSync(g) || fs.existsSync(r)) return { dir: safe(root, 'graphify-out'), rel: 'graphify-out', graph: g, report: r };
  }
  if (key === 'graft') {
    const g = safe(root, 'graft', '.graph', 'wiring.json');
    const r = safe(root, 'graft', 'INDEX.md');
    if (fs.existsSync(g) || fs.existsSync(r)) return { dir: safe(root, 'graft'), rel: 'graft', graph: g, report: r };
  }
  if (key === 'codegraph') {
    const d = safe(root, '.codegraph');
    const db = safe(d, 'codegraph.db');
    if (fs.existsSync(db) || (fs.existsSync(d) && fs.statSync(d).isDirectory() && fs.readdirSync(d).some(x => /\.db$/i.test(x)))) {
      return { dir: d, rel: '.codegraph', db, graph: '', report: '' };
    }
  }
  return null;
}
function parseLocaleInt(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}
function parseCodegraphStatus(raw) {
  const text = String(raw || '');
  const nodesM = /^\s*Nodes\s*:\s*([0-9.,\s]+)/mi.exec(text);
  const edgesM = /^\s*Edges\s*:\s*([0-9.,\s]+)/mi.exec(text);
  const filesM = /^\s*Files\s*:\s*([0-9.,\s]+)/mi.exec(text);
  const nodes = nodesM ? parseLocaleInt(nodesM[1]) : 0;
  const edges = edgesM ? parseLocaleInt(edgesM[1]) : 0;
  const files = filesM ? parseLocaleInt(filesM[1]) : 0;
  return nodes || edges || files ? { nodes, edges, files, status: 'indexed' } : null;
}
async function readCodegraphSummary(bin, root, opt = { timeout: QUICK_TIMEOUT }) {
  if (!bin) return null;
  try {
    const { stdout } = await invoke(bin, ['status', '.'], root, {}, opt);
    return parseCodegraphStatus(stdout);
  } catch { return null }
}
function summarizeGraphFile(graphPath) {
  try {
    if (!graphPath || !fs.existsSync(graphPath) || fs.statSync(graphPath).size > 64e6) return null;
    const data = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
    const nodes = Array.isArray(data.nodes) ? data.nodes.length : 0;
    const edges = Array.isArray(data.edges) ? data.edges.length : (Array.isArray(data.links) ? data.links.length : 0);
    return nodes || edges ? { nodes, edges, status: 'indexed' } : null;
  } catch { return null }
}
function artifacts(root, key) {
  const existing = existingProjectIndex(root, key);
  if (existing && ((existing.graph && fs.existsSync(existing.graph)) || (existing.report && fs.existsSync(existing.report)))) {
    return { graph: existing.graph, report: existing.report, adopted: true, rel: existing.rel };
  }
  const base = folder(root, key), mirror = safe(base, 'kaynak');
  if (key === 'graft') {
    const legG = safe(mirror, 'graft', '.graph', 'wiring.json'), legR = safe(mirror, 'graft', 'INDEX.md');
    if (fs.existsSync(legG) || fs.existsSync(legR)) return { graph: legG, report: legR };
    return { graph: safe(root, 'graft', '.graph', 'wiring.json'), report: safe(root, 'graft', 'INDEX.md') };
  }
  if (key === 'graphify') {
    const legG = safe(mirror, 'graphify-out', 'graph.json'), legR = safe(mirror, 'graphify-out', 'GRAPH_REPORT.md');
    if (fs.existsSync(legG) || fs.existsSync(legR)) return { graph: legG, report: legR };
    return { graph: safe(root, 'graphify-out', 'graph.json'), report: safe(root, 'graphify-out', 'GRAPH_REPORT.md') };
  }
  return {};
}

function parseVersion(text) { const m = String(text || '').match(/\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.]+)?/); return m ? m[0] : '' }
function newer(a, b) {
  const p = v => String(v).split('-')[0].split('.').map(x => parseInt(x, 10) || 0), x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++)if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
function updateCommand(k, loc) {
  if (k === 'caveman') return 'npx @caveman-ai/cli@latest';
  if (k === 'token-optimizer') return 'Katman Kod araçları -> Global / Proje kur';
  if (k === 'claude-token-efficient') return 'git clone https://github.com/drona23/claude-token-efficient.git';
  if (pkg[k]) return 'npm install -g ' + pkg[k] + '@latest';
  if (k === 'graphify') return 'pip install -U graphifyy';
  if (k === 'rtk' && /scoop/i.test(loc.path || '')) return 'scoop update rtk';
  return 'https://github.com/' + repos[k] + '/releases/latest';
}
function mcpCommands(k, loc) {
  if (k === 'claude-token-efficient') {
    return [
      { cli: 'Git Clone', command: 'git clone https://github.com/drona23/claude-token-efficient.git' },
      { cli: 'Proje CLAUDE.md', command: 'curl -o CLAUDE.md https://raw.githubusercontent.com/drona23/claude-token-efficient/main/CLAUDE.md' }
    ];
  }
  if (!mcpServe[k] || !loc.path) return [];
  const exe = loc.source === 'proje' ? '"' + loc.path + '"' : k, cmd = [exe, ...mcpServe[k]].join(' ');
  return [{ cli: 'Claude Code', command: 'claude mcp add ' + k + ' -- ' + cmd }, { cli: 'Codex', command: 'codex mcp add ' + k + ' -- ' + cmd }, { cli: 'Antigravity', command: 'agy mcp add ' + k + ' ' + cmd }];
}

function guide(root) {
  const active = list(root).filter(t => t.linked && t.available);
  const lines = active.map(t => {
    const artifact = artifacts(root, t.id);
    if (t.hasGraph) return t.id + ': start with ' + path.relative(root, artifact.report) + '; graph JSON: ' + t.artifact;
    if (t.id === 'rtk') return 'RTK: for supported read-only terminal commands, prefix the command with the detected executable ' + JSON.stringify(t.path);
    if (t.id === 'caveman') return 'Caveman mode active (JuliusBrussee/caveman): respond concisely without filler or pleasantries while keeping all code, paths, commands and errors byte-for-byte exact. Full skill: ' + t.path;
    if (t.id === 'token-optimizer') return 'Token Optimizer active: prefer memory/code-graph search before broad reads, batch independent calls, avoid re-reading unchanged files, and keep responses concise and direct. Rules: ' + t.path;
    if (t.id === 'claude-token-efficient') return 'Claude Token Efficient active (drona23/claude-token-efficient): eliminate filler, sycophancy, and verbose prose; output concise, verified engineering results. Rules file: ' + t.path;
    return t.id + ': ' + t.dir + (t.last ? ' (indexed)' : ' (awaiting first index)');
  });
  const indexCount = active.filter(t => ['codegraph', 'graft', 'codebase-memory-mcp', 'graphify'].includes(t.id)).length;
  if (indexCount >= 2) {
    lines.push('Index discipline: pick ONE matching index tool per question (Graphify for architecture, one of CodeGraph/Codebase Memory/Graft for symbol or call lookup) and do not repeat the same query across multiple index tools.');
  }
  return lines;
}
function list(root) {
  const st = readState(root);
  return tools.map(id => {
    const files = artifacts(root, id), dir = folder(root, id), loc = locate(root, id), glob = locateGlobal(id), s = st[id] || {}, job = running.get(root + '|' + id) || queued.get(root + '|' + id);
    const version = s.path === loc.path ? s.version || '' : '';
    const localInstalled = fs.existsSync(localBinary(root, id));
    const globalInstalled = Boolean(glob.path);
    const existingIdx = existingProjectIndex(root, id);
    return {
      id, available: !!loc.path, source: loc.source, path: loc.path, localInstalled, globalInstalled, globalPath: glob.path,
      duplicateInstall: localInstalled && globalInstalled,
      existingIndex: existingIdx ? existingIdx.rel : '',
      version, latest: s.latest || '', checkedAt: s.checkedAt || 0,
      update: !!(version && s.latest && newer(s.latest, version)), updateCommand: loc.source === 'global' ? updateCommand(id, loc) : '', mcp: mcpCommands(id, loc),
      linked: !!s.linked, last: s.last || 0, error: s.error || '', summary: s.summary || null, dir: path.relative(root, dir),
      engines: detectEngineInstalls(id), indexable: !NON_INDEX_TOOLS.has(id),
      artifact: files.graph && path.relative(root, files.graph), hasGraph: !!(files.graph && fs.existsSync(files.graph)),
      busy: job?.kind || '', stage: job?.stage || ''
    };
  });
}
function state(root) { return readState(root) }
function graphData(root, key) {
  const { graph, report } = artifacts(root, key);
  if (!readState(root)[key]?.linked || !graph || !fs.existsSync(graph)) throw Error('Önce kod grafiğini indeksle.');
  if (fs.statSync(graph).size > 64e6) throw Error('Grafiğin boyutu yerel görüntüleme sınırını aşıyor.');
  const data = JSON.parse(fs.readFileSync(graph, 'utf8')), rawNodes = data.nodes || [], rawLinks = data.edges || data.links || [];
  const nodes = rawNodes.filter(n => n.id != null).map(n => ({ id: String(n.id), title: String(n.label || n.name || n.id), group: String(n.community ?? n.kind ?? n.type ?? 'Kod'), path: String(n.source_file || n.path || '') }));
  const edges = rawLinks.filter(e => e.source != null && e.target != null).map(e => [String(e.source), String(e.target)]);
  const degree = new Map(); for (const [a, b] of edges) { degree.set(a, (degree.get(a) || 0) + 1); degree.set(b, (degree.get(b) || 0) + 1) }
  const subset = nodes.sort((a, b) => (degree.get(b.id) || 0) - (degree.get(a.id) || 0)).slice(0, 360), ids = new Set(subset.map(n => n.id));
  return {
    nodes: subset, edges: edges.filter(([a, b]) => ids.has(a) && ids.has(b)).slice(0, 1800), totalNodes: nodes.length, totalEdges: edges.length,
    report: report && fs.existsSync(report) && fs.statSync(report).size < 10e6 ? fs.readFileSync(report, 'utf8').slice(0, 38000) : ''
  };
}

// Runs a tool; .cmd/.bat/.ps1 go through PowerShell. Abort kills the whole process tree.
function invoke(file, args, cwd, env = {}, { timeout = INDEX_TIMEOUT, signal } = {}) {
  let cmd = file, argv = args;
  if (/\.(cmd|bat|ps1)$/i.test(file)) {
    const q = v => "'" + String(v).replaceAll("'", "''") + "'";
    cmd = 'powershell.exe'; argv = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '& ' + [file, ...args].map(q).join(' ') + '; exit $LASTEXITCODE'];
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error('İşlem iptal edildi.'));
    const stop = () => {
      const killDirect = () => { try { if (child.exitCode === null && !child.killed) child.kill(); } catch { } };
      if (process.platform === 'win32' && child.pid) {
        const fallback = setTimeout(killDirect, 400);
        fallback.unref?.();
        execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, err => {
          clearTimeout(fallback);
          if (err) killDirect();
        });
      } else {
        killDirect();
      }
    };
    const child = execFile(cmd, argv, { cwd, env: { ...process.env, ...env }, timeout, maxBuffer: 8e6, windowsHide: true }, (err, stdout, stderr) => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return reject(Error('İşlem iptal edildi.'));
      if (err) { if (err.killed && err.signal) err.message = 'Zaman aşımı: işlem ' + Math.round(timeout / 60000) + ' dk içinde bitmedi.'; err.stdout = stdout; err.stderr = stderr; return reject(err) }
      resolve({ stdout, stderr });
    });
    signal?.addEventListener('abort', stop, { once: true });
  });
}
// pip resolves every PATH entry after installing scripts. Under Electron, Windows refuses to traverse
// junction/symlink entries (e.g. OpenAI\Codex\bin) with WinError 448, so pip runs with those removed
// and with the PATH scan disabled.
function pipPath(raw = process.env.PATH || '') {
  return raw.split(path.delimiter).filter(p => {
    if (!p) return false;
    try { return !fs.lstatSync(p).isSymbolicLink() } catch { return true }
  }).join(path.delimiter);
}
function pipInstall(py, pkgName, cwd, opt) {
  const pathKey = Object.keys(process.env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
  return invoke(py, ['-m', 'pip', 'install', '-U', '--no-warn-script-location', '--disable-pip-version-check', pkgName], cwd,
    { [pathKey]: pipPath(), PIP_DISABLE_PIP_VERSION_CHECK: '1' }, opt);
}
// One job per tool at a time: a second click returns the running promise instead of starting again.
function exclusive(root, k, kind, work) {
  const key = root + '|' + k, current = running.get(key);
  if (current) { if (current.kind === kind) return current.promise; throw Error('Araç meşgul: ' + (current.kind === 'index' ? 'indeksleniyor' : current.kind === 'upgrade' ? 'güncelleniyor' : 'kuruluyor') + '.') }
  const job = { kind, stage: kind === 'upgrade' ? 'Güncelleme başlatılıyor…' : kind === 'index' ? 'İndeksleme başlatılıyor…' : 'Kurulum başlatılıyor…', ctrl: new AbortController() };
  job.promise = (async () => work(job))().finally(() => running.delete(key));
  running.set(key, job); return job.promise;
}
function cancel(root, k) { const job = running.get(root + '|' + k); if (!job) return false; job.ctrl.abort(); return true }

function readCavemanVersionFromDisk(root, loc) {
  const candidates = [];
  if (loc?.path) candidates.push(loc.path);
  for (const eng of ENGINE_IDS) candidates.push(engineSkillPath(eng, 'caveman'));
  for (const f of candidates) {
    try {
      if (!f || !fs.existsSync(f)) continue;
      const st = fs.statSync(f);
      const target = st.isDirectory() ? path.join(f, 'SKILL.md') : f;
      if (!fs.existsSync(target)) continue;
      const txt = fs.readFileSync(target, 'utf8');
      const m = /katman-version:\s*(\d+\.\d+(?:\.\d+)?)/i.exec(txt) || /^\s*version:\s*["']?(\d+\.\d+(?:\.\d+)?)/mi.exec(txt);
      if (m) return m[1];
    } catch { }
  }
  const saved = readState(root)?.caveman?.installedVersion;
  if (saved && /^\d+\.\d+/.test(saved)) return saved;
  return '';
}

async function version(root, k, overrideLoc = null) {
  const loc = overrideLoc || locate(root, k); if (!loc.path) return '';
  if (k === 'caveman') {
    const vDisk = readCavemanVersionFromDisk(root, loc);
    if (vDisk) return vDisk;
    if (/SKILL\.md$/i.test(loc.path) || (fs.existsSync(loc.path) && fs.statSync(loc.path).isDirectory())) return 'skill';
    try { const { stdout, stderr } = await invoke(loc.path, ['--version'], root, {}, { timeout: QUICK_TIMEOUT }); return parseVersion(stdout || stderr) || 'skill' } catch { return 'skill' }
  }
  if (k === 'token-optimizer') return '1.0';
  if (k === 'claude-token-efficient') return 'drona23';
  if (k === 'graphify') {
    const py = loc.source === 'proje' ? safe(folder(root, k), 'python', 'Scripts', 'python.exe') : find('python'); if (!py) return '';
    const { stdout } = await invoke(py, ['-m', 'pip', 'show', 'graphifyy'], root, {}, { timeout: QUICK_TIMEOUT });
    return parseVersion((stdout.match(/^Version:\s*(.+)$/m) || [])[1]);
  }
  const { stdout, stderr } = await invoke(loc.path, ['--version'], root, {}, { timeout: QUICK_TIMEOUT });
  return parseVersion(stdout || stderr);
}
// Versions are cached per executable path; force re-reads them.
async function detect(root, only, force = false) {
  for (const k of only ? [only] : tools) {
    const loc = locate(root, k), s = readState(root)[k] || {};
    if (!loc.path || (!force && s.path === loc.path && s.version)) continue;
    let v = ''; try { v = await version(root, k, loc) } catch { }
    patch(root, k, { path: loc.path, source: loc.source, version: v });
  }
  return list(root);
}
async function latest(k) {
  if (k === 'token-optimizer') return '1.0';
  if (k === 'claude-token-efficient') {
    const r = await fetch('https://api.github.com/repos/drona23/claude-token-efficient/commits/main', { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return 'drona23';
    const j = await r.json(); return String(j.sha || '').slice(0, 7) || 'drona23';
  }
  if (pkg[k]) { const { stdout } = await invoke(find('npm') || 'npm.cmd', ['view', pkg[k], 'version'], os.tmpdir(), {}, { timeout: QUICK_TIMEOUT }); return parseVersion(stdout) }
  if (k === 'graphify') {
    const py = find('python'); if (!py) throw Error('Sürüm kontrolü için Python gerekli.');
    const { stdout } = await invoke(py, ['-m', 'pip', 'index', 'versions', 'graphifyy'], os.tmpdir(), {}, { timeout: QUICK_TIMEOUT });
    return parseVersion((stdout.match(/graphifyy\s*\(([^)]+)\)/) || [])[1] || stdout);
  }
  const r = await fetch('https://api.github.com/repos/' + repos[k] + '/releases/latest', { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Error('Sürüm kataloğu alınamadı: ' + r.status);
  return parseVersion((await r.json()).tag_name);
}
async function checkUpdate(root, k) {
  if (!tools.includes(k)) throw Error('Bilinmeyen araç');
  await detect(root, k, true); const value = await latest(k);
  if (!value) throw Error('Son sürüm okunamadı.');
  patch(root, k, { latest: value, checkedAt: Date.now() }); return list(root).find(t => t.id === k);
}
async function checkUpdatesAll(root, only = null) {
  const targets = (Array.isArray(only) && only.length ? only : tools).filter(id => tools.includes(id));
  await detect(root, null, true);
  const settled = await Promise.all(targets.map(async id => {
    const loc = locate(root, id);
    if (!loc.path) return { id, skipped: true };
    try {
      const val = await latest(id);
      if (val) patch(root, id, { latest: val, checkedAt: Date.now() });
      return { id, ok: true, latest: val || '' };
    } catch (err) {
      return { id, ok: false, error: String(err?.message || err).slice(0, 180) };
    }
  }));
  return { checkedAt: Date.now(), results: settled, tools: list(root) };
}

async function installFromGithub(dest, k, signal) {
  const name = k === 'rtk' ? 'rtk-x86_64-pc-windows-msvc.zip' : 'codebase-memory-mcp-windows-amd64.zip';
  const release = await fetch('https://api.github.com/repos/' + repos[k] + '/releases/latest', { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) }); if (!release.ok) throw Error('Sürüm kataloğu alınamadı: ' + release.status);
  const asset = (await release.json()).assets.find(a => a.name === name); if (!asset?.digest?.startsWith('sha256:')) throw Error('Doğrulanabilir Windows paketi bulunamadı.');
  const download = await fetch(asset.browser_download_url, { signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]) }); if (!download.ok) throw Error('Paket indirilemedi.'); const bytes = Buffer.from(await download.arrayBuffer());
  if ('sha256:' + crypto.createHash('sha256').update(bytes).digest('hex') !== asset.digest) throw Error('Paket özeti eşleşmedi.');
  const archive = path.join(dest, crypto.randomUUID() + '.zip'), binDir = safe(dest, 'bin'); fs.mkdirSync(binDir, { recursive: true }); fs.writeFileSync(archive, bytes, { flag: 'wx' });
  const out = safe(binDir, k + '.exe'), tmp = out + '.' + crypto.randomUUID(); try {
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::OpenRead($env:KATMAN_ZIP);try{$entry=$zip.Entries|Where-Object Name -eq $env:KATMAN_BIN|Select-Object -First 1;if(!$entry){throw "Eksik program"};[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$env:KATMAN_OUT)}finally{$zip.Dispose()}'], { windowsHide: true, env: { ...process.env, KATMAN_ZIP: archive, KATMAN_BIN: k + '.exe', KATMAN_OUT: tmp } }); replaceExeSafely(tmp, out)
  } finally { fs.rmSync(archive, { force: true }); fs.rmSync(tmp, { force: true }) }
}
async function fetchFirstText(urls, signal) {
  let lastErr = null;
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) });
      if (r.ok) return await r.text();
      lastErr = Error('İndirme hatası (' + r.status + '): ' + u);
    } catch (e) { lastErr = e }
  }
  throw lastErr || Error('İçerik indirilemedi.');
}
function upsertFencedBlock(file, marker, body) {
  const start = `<!-- katman:${marker}:start -->`, end = `<!-- katman:${marker}:end -->`;
  const block = `${start}\n${body.trim()}\n${end}\n`;
  ensureDirSafe(path.dirname(file));
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const re = new RegExp(`${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n?`, 'g');
  const next = re.test(prev) ? prev.replace(re, block) : (prev.trimEnd() ? (prev.trimEnd() + '\n\n' + block) : block);
  fs.writeFileSync(file, next, 'utf8');
}
function stampSkillVersion(text, ver) {
  const clean = String(text || '').replace(/\r?\n?<!--\s*katman-version:[^>]*-->\s*$/i, '').trimEnd();
  return ver ? `${clean}\n<!-- katman-version: ${ver} -->\n` : `${clean}\n`;
}
async function resolveCavemanSkill(signal, { preferRemote = false } = {}) {
  if (!preferRemote) {
    for (const eng of ENGINE_IDS) {
      const f = engineSkillPath(eng, 'caveman');
      if (fs.existsSync(f)) try { return fs.readFileSync(f, 'utf8') } catch { }
    }
  }
  return fetchFirstText([
    'https://raw.githubusercontent.com/JuliusBrussee/caveman/main/skills/caveman/SKILL.md',
    'https://raw.githubusercontent.com/JuliusBrussee/caveman/main/SKILL.md'
  ], signal);
}
async function downloadDrona23Repo(destDir, profile = 'default', job) {
  const prof = DRONA_PROFILES[profile] || DRONA_PROFILES.default;
  fs.mkdirSync(destDir, { recursive: true });
  const gitExe = find('git');
  const repoSub = path.join(destDir, 'repo');
  let cloned = false;
  if (gitExe) {
    job.stage = 'drona23/claude-token-efficient git deposu klonlanıyor…';
    try {
      if (fs.existsSync(path.join(repoSub, '.git'))) {
        await invoke(gitExe, ['-C', repoSub, 'pull', '--ff-only'], destDir, {}, { timeout: 60000, signal: job.ctrl.signal });
      } else {
        fs.rmSync(repoSub, { recursive: true, force: true });
        await invoke(gitExe, ['clone', '--depth', '1', 'https://github.com/drona23/claude-token-efficient.git', repoSub], destDir, {}, { timeout: 90000, signal: job.ctrl.signal });
      }
      cloned = fs.existsSync(path.join(repoSub, 'CLAUDE.md'));
    } catch { cloned = false }
  }
  let rules = '';
  if (cloned) {
    const srcFile = path.join(repoSub, prof.file);
    rules = fs.existsSync(srcFile) ? fs.readFileSync(srcFile, 'utf8') : fs.readFileSync(path.join(repoSub, 'CLAUDE.md'), 'utf8');
  } else {
    job.stage = 'drona23/claude-token-efficient GitHub üzerinden indiriliyor…';
    rules = await fetchFirstText([
      'https://raw.githubusercontent.com/drona23/claude-token-efficient/main/' + prof.file,
      'https://raw.githubusercontent.com/drona23/claude-token-efficient/main/CLAUDE.md'
    ], job.ctrl.signal);
  }
  fs.writeFileSync(path.join(destDir, 'CLAUDE.md'), rules, 'utf8');
  return rules;
}
async function registerMcpForEngine(eng, name, cmdArgs, env, opt) {
  const h = homeDir(env);
  if (eng === 'claude') {
    const cli = find('claude', env);
    if (cli) { try { await invoke(cli, ['mcp', 'add', '--scope', 'user', name, '--', ...cmdArgs], h, {}, opt); return } catch { } }
    const cfg = path.join(h, '.claude.json');
    const data = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8') || '{}') : {};
    data.mcpServers = data.mcpServers || {};
    data.mcpServers[name] = { command: cmdArgs[0], args: cmdArgs.slice(1) };
    fs.writeFileSync(cfg, JSON.stringify(data, null, 2), 'utf8');
    return;
  }
  if (eng === 'codex') {
    const cli = find('codex', env);
    if (cli) { try { await invoke(cli, ['mcp', 'add', name, '--', ...cmdArgs], h, {}, opt); return } catch { } }
    const cfg = path.join(h, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(cfg), { recursive: true });
    const prev = fs.existsSync(cfg) ? fs.readFileSync(cfg, 'utf8') : '';
    if (!new RegExp(`\\[mcp_servers\\.${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`).test(prev)) {
      const toml = `\n[mcp_servers.${name}]\ncommand = ${JSON.stringify(cmdArgs[0])}\nargs = ${JSON.stringify(cmdArgs.slice(1))}\n`;
      fs.writeFileSync(cfg, prev.trimEnd() + '\n' + toml, 'utf8');
    }
    return;
  }
  if (eng === 'gemini') {
    const cfg = path.join(h, '.gemini', 'antigravity', 'mcp_config.json');
    fs.mkdirSync(path.dirname(cfg), { recursive: true });
    const data = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8') || '{}') : {};
    data.mcpServers = data.mcpServers || {};
    data.mcpServers[name] = { command: cmdArgs[0], args: cmdArgs.slice(1) };
    fs.writeFileSync(cfg, JSON.stringify(data, null, 2), 'utf8');
    return;
  }
  if (eng === 'opencode') {
    const cfg = path.join(h, '.config', 'opencode', 'opencode.json');
    fs.mkdirSync(path.dirname(cfg), { recursive: true });
    const data = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8') || '{}') : {};
    data.mcp = data.mcp || {};
    data.mcp[name] = { type: 'local', command: cmdArgs, enabled: true };
    fs.writeFileSync(cfg, JSON.stringify(data, null, 2), 'utf8');
  }
}
function upsertProjectMcp(root, name, cmdArgs) {
  const cfg = path.join(root, '.mcp.json');
  let data = {};
  if (fs.existsSync(cfg)) try { data = JSON.parse(fs.readFileSync(cfg, 'utf8') || '{}') || {} } catch { data = {} }
  data.mcpServers = data.mcpServers || {};
  data.mcpServers[name] = { command: cmdArgs[0], args: cmdArgs.slice(1) };
  fs.writeFileSync(cfg, JSON.stringify(data, null, 2), 'utf8');
}
async function installLocal(root, dest, k, job, opts = {}) {
  const opt = { timeout: INSTALL_TIMEOUT, signal: job.ctrl.signal };
  if (k === 'caveman') {
    job.stage = 'Caveman becerisi indiriliyor…';
    const lat = await latest('caveman').catch(() => '');
    const skill = stampSkillVersion(await resolveCavemanSkill(job.ctrl.signal), lat);
    fs.writeFileSync(safe(dest, 'SKILL.md'), skill, 'utf8');
    for (const rel of ['.claude/skills/caveman/SKILL.md', '.codex/skills/caveman/SKILL.md', '.gemini/skills/caveman/SKILL.md', '.opencode/skills/caveman/SKILL.md']) {
      const dst = path.join(root, rel);
      ensureDirSafe(path.dirname(dst));
      fs.writeFileSync(dst, skill, 'utf8');
    }
    if (lat) patch(root, 'caveman', { installedVersion: lat, version: lat });
    return;
  }
  if (k === 'token-optimizer') {
    job.stage = 'Token Optimizer kuralları projeye yazılıyor…';
    fs.writeFileSync(safe(dest, 'RULES.md'), TOKEN_OPTIMIZER_RULES, 'utf8');
    upsertFencedBlock(path.join(root, 'CLAUDE.md'), 'token-optimizer', TOKEN_OPTIMIZER_RULES);
    upsertFencedBlock(path.join(root, 'AGENTS.md'), 'token-optimizer', TOKEN_OPTIMIZER_RULES);
    return;
  }
  if (k === 'claude-token-efficient') {
    const rules = await downloadDrona23Repo(dest, opts.profile || 'default', job);
    job.stage = 'drona23 kuralları proje dosyalarına bağlanıyor…';
    upsertFencedBlock(path.join(root, 'CLAUDE.md'), 'drona23-token-efficient', rules);
    upsertFencedBlock(path.join(root, 'AGENTS.md'), 'drona23-token-efficient', rules);
    return;
  }
  if (pkg[k]) {
    job.stage = k + ' npm paketi projeye kuruluyor…';
    await invoke(find('npm') || 'npm.cmd', ['install', '--prefix', dest, '--no-audit', '--no-fund', pkg[k] + '@latest'], dest, {}, opt);
    if (mcpServe[k]) {
      const localBin = [localBinary(root, k), ...mcpServe[k]];
      upsertProjectMcp(root, k, localBin);
    }
    return;
  }
  if (k === 'graphify') {
    const python = find('python'); if (!python) throw Error('Graphify kurulumu için Python gerekli.');
    job.stage = 'Python ortamı hazırlanıyor…'; await invoke(python, ['-m', 'venv', safe(dest, 'python')], dest, {}, opt);
    job.stage = 'graphifyy projeye kuruluyor…'; await pipInstall(safe(dest, 'python', 'Scripts', 'python.exe'), 'graphifyy', dest, opt);
    return;
  }
  job.stage = k + ' GitHub sürümü indiriliyor…';
  await installFromGithub(dest, k, job.ctrl.signal);
  if (mcpServe[k]) upsertProjectMcp(root, k, [localBinary(root, k), ...mcpServe[k]]);
}
async function installGlobal(root, k, selectedEngines, job, opts = {}) {
  const opt = { timeout: INSTALL_TIMEOUT, signal: job.ctrl.signal };
  const currentMap = detectEngineInstalls(k);
  const requested = (Array.isArray(selectedEngines) && selectedEngines.length ? selectedEngines : []).filter(e => ENGINE_IDS.includes(e));
  const targets = opts.reinstall ? requested : requested.filter(e => !currentMap[e]);
  if (!requested.length) throw Error('Global kurulum için en az bir motor seç.');
  if (!targets.length) throw Error('Seçtiğin motorlarda bu araç zaten global olarak kurulu.');
  const h = homeDir();

  if (k === 'caveman') {
    job.stage = 'Caveman becerisi seçili motorlara kuruluyor…';
    const lat = await latest('caveman').catch(() => '');
    const skill = stampSkillVersion(await resolveCavemanSkill(job.ctrl.signal), lat);
    for (const eng of targets) {
      const targetFile = engineSkillPath(eng, 'caveman');
      ensureDirSafe(path.dirname(targetFile));
      fs.writeFileSync(targetFile, skill, 'utf8');
    }
    if (lat) patch(root, 'caveman', { installedVersion: lat, version: lat });
    return;
  }
  if (k === 'token-optimizer') {
    job.stage = 'Token Optimizer kuralları seçili motorlara yazılıyor…';
    for (const eng of targets) {
      upsertFencedBlock(engineRulesPath(eng), 'token-optimizer', TOKEN_OPTIMIZER_RULES);
    }
    return;
  }
  if (k === 'claude-token-efficient') {
    const globalCache = path.join(h, '.katman', 'tools', 'claude-token-efficient');
    const rules = await downloadDrona23Repo(globalCache, opts.profile || 'default', job);
    job.stage = 'drona23 kuralları seçili motorlara yazılıyor…';
    for (const eng of targets) {
      upsertFencedBlock(engineRulesPath(eng), 'drona23-token-efficient', rules);
    }
    return;
  }
  // CLI tabanlı araçlar: önce global ikiliyi kur, MCP destekliyorsa seçili motorlara bağla
  let bin = find(k);
  if (!bin) {
    if (pkg[k]) { job.stage = k + ' global npm ile kuruluyor'; await invoke(find('npm') || 'npm.cmd', ['install', '-g', pkg[k] + '@latest'], os.tmpdir(), {}, opt) }
    else if (k === 'graphify') {
      const py = find('python'); if (!py) throw Error('Graphify global kurulumu için Python gerekli.');
      job.stage = 'graphifyy pip ile kuruluyor'; await pipInstall(py, 'graphifyy', os.tmpdir(), opt);
    } else {
      const globalDir = k === 'codebase-memory-mcp' ? path.join(h, 'cbm') : path.join(h, '.local');
      fs.mkdirSync(globalDir, { recursive: true });
      job.stage = k + ' GitHub sürümü indiriliyor';
      await installFromGithub(globalDir, k, job.ctrl.signal);
      if (k === 'codebase-memory-mcp') {
        const srcBin = path.join(globalDir, 'bin', 'codebase-memory-mcp.exe');
        const flatBin = path.join(globalDir, 'codebase-memory-mcp.exe');
        if (fs.existsSync(srcBin)) replaceExeSafely(srcBin, flatBin);
      }
    }
    bin = find(k);
  }
  if (k === 'rtk') {
    job.stage = 'RTK seçili motorlara bağlanıyor…';
    for (const eng of targets) {
      if (eng === 'claude' && bin) {
        await invoke(bin, ['init', '-g', '--auto-patch'], h, {}, { timeout: 30000, signal: job.ctrl.signal }).catch(() => { });
        if (!detectEngineInstalls('rtk').claude) upsertFencedBlock(engineRulesPath('claude'), 'rtk', RTK_RULE_BLOCK);
      } else {
        upsertFencedBlock(engineRulesPath(eng), 'rtk', RTK_RULE_BLOCK);
      }
    }
    return;
  }
  if (k === 'graphify') {
    job.stage = 'Graphify seçili motorlara bağlanıyor…';
    for (const eng of targets) {
      upsertFencedBlock(engineRulesPath(eng), 'graphify', GRAPHIFY_RULE_BLOCK);
    }
    return;
  }
  if (mcpServe[k] && bin) {
    job.stage = 'Seçili motorlara MCP olarak bağlanıyor…';
    for (const eng of targets) {
      await registerMcpForEngine(eng, k, [bin, ...mcpServe[k]], process.env, opt);
    }
  }
}
// A global install is only linked on 'auto'; explicit 'project' installs locally; explicit 'global' installs to chosen engines.
function install(root, k, { force = false, scope = 'auto', engines = [], reinstall = false, profile = 'default' } = {}) {
  if (!tools.includes(k)) throw Error('Bilinmeyen araç');
  return exclusive(root, k, 'install', async job => {
    const loc = locate(root, k);
    if (force && loc.source === 'global' && scope === 'auto') throw Error('Global kurulum Katman tarafından güncellenmez. Gösterilen komutu kullan.');
    if (scope === 'global') {
      await installGlobal(root, k, engines, job, { reinstall, profile });
    } else if (scope === 'project' || !loc.path || force) {
      const dest = folder(root, k); fs.mkdirSync(dest, { recursive: true }); await installLocal(root, dest, k, job, { profile });
    }
    const adopted = existingProjectIndex(root, k);
    let adoptedSummary = adopted?.graph ? summarizeGraphFile(adopted.graph) : null;
    if (adopted && k === 'codegraph') {
      const cgBin = locate(root, 'codegraph').path;
      adoptedSummary = await readCodegraphSummary(cgBin, root, { timeout: QUICK_TIMEOUT, signal: job.ctrl.signal });
    }
    patch(root, k, {
      linked: true,
      error: '',
      ...(adopted ? { adoptedIndex: adopted.rel, last: readState(root)[k]?.last || Date.now() } : {}),
      ...(adoptedSummary ? { summary: adoptedSummary } : {})
    });
    job.stage = 'Sürüm ve durum doğrulanıyor…'; await detect(root, k, true); return list(root);
  }).catch(e => { patch(root, k, { error: String(e.stderr || e.message).slice(-600) }); throw e });
}
function update(root, k) { return install(root, k, { force: true }) }

async function upgradeGlobalBinary(root, k, loc, job) {
  const opt = { timeout: INSTALL_TIMEOUT, signal: job.ctrl.signal };
  const h = homeDir();
  if (k === 'caveman') {
    job.stage = 'Caveman becerisi güncelleniyor…';
    const lat = await latest('caveman').catch(() => '');
    const rawSkill = await resolveCavemanSkill(job.ctrl.signal, { preferRemote: true });
    const skill = stampSkillVersion(rawSkill, lat);
    const engMap = detectEngineInstalls('caveman');
    for (const eng of ENGINE_IDS) {
      if (!engMap[eng]) continue;
      const f = engineSkillPath(eng, 'caveman');
      ensureDirSafe(path.dirname(f));
      fs.writeFileSync(f, skill, 'utf8');
    }
    if (loc?.path) {
      try {
        const target = fs.existsSync(loc.path) && fs.statSync(loc.path).isDirectory() ? path.join(loc.path, 'SKILL.md') : loc.path;
        if (/SKILL\.md$/i.test(target)) {
          ensureDirSafe(path.dirname(target));
          fs.writeFileSync(target, skill, 'utf8');
        }
      } catch { }
    }
    if (lat) patch(root, 'caveman', { installedVersion: lat, version: lat, latest: lat });
    return;
  }
  if (k === 'token-optimizer') {
    job.stage = 'Token Optimizer kuralları yenileniyor…';
    const engMap = detectEngineInstalls('token-optimizer');
    for (const eng of ENGINE_IDS) if (engMap[eng]) upsertFencedBlock(engineRulesPath(eng), 'token-optimizer', TOKEN_OPTIMIZER_RULES);
    return;
  }
  if (k === 'claude-token-efficient') {
    const globalCache = path.join(h, '.katman', 'tools', 'claude-token-efficient');
    const rules = await downloadDrona23Repo(globalCache, 'default', job);
    const engMap = detectEngineInstalls('claude-token-efficient');
    for (const eng of ENGINE_IDS) if (engMap[eng]) upsertFencedBlock(engineRulesPath(eng), 'drona23-token-efficient', rules);
    return;
  }
  if (pkg[k]) {
    job.stage = k + ' global npm paketi güncelleniyor…';
    await invoke(find('npm') || 'npm.cmd', ['install', '-g', pkg[k] + '@latest'], os.tmpdir(), {}, opt);
    return;
  }
  if (k === 'graphify') {
    const py = find('python'); if (!py) throw Error('Graphify güncellemesi için Python gerekli.');
    job.stage = 'graphifyy pip ile güncelleniyor…';
    await pipInstall(py, 'graphifyy', os.tmpdir(), opt);
    return;
  }
  if (k === 'rtk') {
    const scoop = find('scoop');
    if (scoop && /scoop/i.test(loc.path || '')) {
      job.stage = 'RTK scoop ile güncelleniyor…';
      await invoke(scoop, ['update', 'rtk'], os.tmpdir(), {}, opt);
      return;
    }
    const targetDir = path.join(h, '.local');
    fs.mkdirSync(targetDir, { recursive: true });
    job.stage = 'RTK GitHub son sürümü indiriliyor…';
    await installFromGithub(targetDir, 'rtk', job.ctrl.signal);
    return;
  }
  if (k === 'codebase-memory-mcp') {
    const globalDir = path.join(h, 'cbm');
    fs.mkdirSync(globalDir, { recursive: true });
    job.stage = 'Codebase Memory MCP GitHub son sürümü indiriliyor…';
    await installFromGithub(globalDir, 'codebase-memory-mcp', job.ctrl.signal);
    const srcBin = path.join(globalDir, 'bin', 'codebase-memory-mcp.exe');
    const flatBin = path.join(globalDir, 'codebase-memory-mcp.exe');
    if (fs.existsSync(srcBin)) replaceExeSafely(srcBin, flatBin);
    return;
  }
  throw Error('Bu araç için otomatik global güncelleme tanımlı değil.');
}

function upgradeTool(root, k) {
  if (!tools.includes(k)) throw Error('Bilinmeyen araç');
  return exclusive(root, k, 'upgrade', async job => {
    const loc = locate(root, k);
    if (!loc.path) throw Error('Önce aracı kur.');
    if (loc.source === 'proje') {
      const dest = folder(root, k); fs.mkdirSync(dest, { recursive: true });
      await installLocal(root, dest, k, job);
    } else {
      await upgradeGlobalBinary(root, k, loc, job);
    }
    patch(root, k, { error: '' });
    job.stage = 'Yeni sürüm doğrulanıyor…';
    await detect(root, k, true);
    try {
      const lat = await latest(k);
      if (lat) {
        const extra = k === 'caveman' ? { version: lat, installedVersion: lat } : {};
        patch(root, k, { latest: lat, checkedAt: Date.now(), ...extra });
      }
    } catch { }
    return list(root);
  }).catch(e => { patch(root, k, { error: String(e.stderr || e.message).slice(-600) }); throw e });
}

async function bulkUpgrade(root, ids = []) {
  const targets = (Array.isArray(ids) ? ids : []).filter(id => tools.includes(id));
  for (const id of targets) queued.set(root + '|' + id, { kind: 'upgrade', stage: 'Toplu güncelleme sırada…' });
  const results = [];
  try {
    for (const id of targets) {
      queued.delete(root + '|' + id);
      try {
        await upgradeTool(root, id);
        results.push({ id, ok: true });
      } catch (err) {
        results.push({ id, ok: false, error: String(err?.stderr || err?.message || err).slice(0, 220) });
      }
    }
  } finally {
    for (const id of targets) queued.delete(root + '|' + id);
  }
  return { results, tools: list(root) };
}

async function bulkIndex(root, ids = []) {
  const targets = (Array.isArray(ids) ? ids : []).filter(id => tools.includes(id) && !NON_INDEX_TOOLS.has(id));
  for (const id of targets) queued.set(root + '|' + id, { kind: 'index', stage: 'Toplu indeksleme sırada…' });
  const results = [];
  try {
    for (const id of targets) {
      queued.delete(root + '|' + id);
      try {
        const loc = locate(root, id);
        if (!loc.path) throw Error('Araç kurulu değil.');
        if (!readState(root)[id]?.linked) patch(root, id, { linked: true, source: loc.source, path: loc.path, error: '' });
        await index(root, id);
        results.push({ id, ok: true });
      } catch (err) {
        results.push({ id, ok: false, error: String(err?.stderr || err?.message || err).slice(0, 220) });
      }
    }
  } finally {
    for (const id of targets) queued.delete(root + '|' + id);
  }
  return { results, tools: list(root) };
}

// Global veya Proje bazlı canlı sağlık / çalışma denetimi (9 aracın tamamı için!)
async function verify(root, k, scope = 'both') {
  if (!tools.includes(k)) throw Error('Bilinmeyen araç');
  const res = { id: k, scope, checkedAt: Date.now(), project: null, global: null };
  const st = readState(root)[k] || {};

  if (scope === 'project' || scope === 'both') {
    const localPath = localBinary(root, k);
    const localExists = fs.existsSync(localPath);
    const glob = locateGlobal(k);
    const linked = Boolean(st.linked);
    const checks = [];
    checks.push({ label: 'Projeye bağlı', ok: linked, detail: linked ? 'Aktif (Katman görevlerinde kullanılır)' : 'Bağlı değil ("Projeye bağla" veya "Kur" kullan)' });
    checks.push({ label: 'Proje içi kurulum dosyası', ok: localExists, path: localPath, detail: localExists ? 'Mevcut' : 'Proje klasöründe yerel kopya yok' + (glob.path ? ' (global kurulum kullanılıyor)' : '') });

    let runOk = false, runDetail = '';
    const activeLoc = localExists ? { source: 'proje', path: localPath } : glob;
    if (activeLoc.path) {
      if (['caveman', 'token-optimizer', 'claude-token-efficient'].includes(k)) {
        try {
          const txt = fs.readFileSync(activeLoc.path, 'utf8');
          runOk = txt.trim().length > 20;
          runDetail = runOk ? `Kural/beceri dosyası okunabilir (${txt.length} karakter)` : 'Dosya boş';
        } catch (e) { runDetail = 'Okunamadı: ' + e.message }
      } else {
        try {
          const v = await version(root, k, activeLoc);
          runOk = Boolean(v);
          runDetail = v ? `Canlı çalıştırma başarılı (sürüm: ${v})` : 'Çıktı alındı';
        } catch (e) { runDetail = 'Çalıştırma hatası: ' + String(e.stderr || e.message).slice(0, 180) }
      }
    } else {
      runDetail = 'Çalıştırılabilir kurulum bulunamadı';
    }
    checks.push({ label: 'Canlı çalışma testi', ok: runOk, path: activeLoc.path, detail: runDetail });

    if (!NON_INDEX_TOOLS.has(k)) {
      const existing = existingProjectIndex(root, k);
      const hasIndex = Boolean(existing || st.last || (artifacts(root, k).graph && fs.existsSync(artifacts(root, k).graph)) || st.summary?.nodes);
      const idxDetail = hasIndex
        ? (st.summary?.nodes
          ? `${st.summary.nodes.toLocaleString('tr-TR')} düğüm · ${(st.summary.edges || 0).toLocaleString('tr-TR')} bağ${existing ? ' (' + existing.rel + ')' : ''}`
          : existing ? `${existing.rel} proje kökünde hazır` : 'İndeks hazır')
        : 'Henüz indekslenmedi (İndeksle ile oluştur)';
      checks.push({ label: 'Proje kod indeksi', ok: hasIndex, path: existing?.dir || '', detail: idxDetail });
    }
    const ok = linked && runOk;
    res.project = { ok, status: ok ? 'ok' : (runOk || localExists ? 'warn' : 'fail'), localExists, linked, checks };
  }

  if (scope === 'global' || scope === 'both') {
    const glob = locateGlobal(k);
    const checks = [];
    let ver = '', cliOk = false;
    checks.push({ label: 'Global konum', ok: Boolean(glob.path), path: glob.path, detail: glob.path || 'Global kurulum bulunamadı' });
    if (glob.path) {
      if (['caveman', 'token-optimizer', 'claude-token-efficient'].includes(k)) {
        cliOk = fs.existsSync(glob.path);
        ver = k === 'claude-token-efficient' ? 'drona23' : k === 'token-optimizer' ? '1.0' : 'skill';
        checks.push({ label: 'Global dosya / veri erişimi', ok: cliOk, path: glob.path, detail: cliOk ? 'Erişilebilir ve geçerli' : 'Erişilemedi' });
      } else {
        try {
          ver = await version(root, k, glob);
          cliOk = Boolean(ver);
          checks.push({ label: 'Global CLI yanıt testi', ok: cliOk, path: glob.path, detail: cliOk ? `Çalışıyor (v${ver})` : 'Sürüm okunamadı' });
        } catch (e) {
          checks.push({ label: 'Global CLI yanıt testi', ok: false, path: glob.path, detail: 'Hata: ' + String(e.stderr || e.message).slice(0, 180) });
        }
      }
    }
    const engines = ENGINE_IDS.map(eng => {
      const d = detectEngineDetail(k, eng);
      return { engine: eng, name: ENGINE_NAMES[eng], ok: d.ok, path: d.path, detail: d.detail };
    });
    const engOnCount = engines.filter(e => e.ok).length;
    const ok = Boolean(glob.path) && cliOk && engOnCount > 0;
    res.global = { ok, status: ok ? 'ok' : (glob.path || engOnCount > 0 ? 'warn' : 'fail'), path: glob.path, version: ver, engines, engOnCount, checks };
  }
  return res;
}
async function verifyAll(root, scope = 'both') {
  const results = await Promise.all(tools.map(id => verify(root, id, scope).catch(err => ({ id, scope, error: err.message }))));
  return { scope, checkedAt: Date.now(), results };
}

const SKIP = ['Katman Office', 'node_modules', 'dist', 'build', 'target', 'vendor', 'graft', 'graphify-out', '__pycache__', 'venv'];
const SOURCE = /\.(js|jsx|ts|tsx|cjs|mjs|py|go|rs|java|kt|swift|cs|cpp|c|h|rb|php|vue)$/i;
async function mirrorSources(root, mirror, manifest, job) {
  const previous = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest)) : [], current = [];
  async function sync(dir, parts) {
    for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (job.ctrl.signal.aborted) throw Error('İşlem iptal edildi.');
      if (e.isSymbolicLink() || e.name.startsWith('.') || SKIP.includes(e.name)) continue;
      const src = path.join(dir, e.name), keys = [...parts, e.name];
      if (e.isDirectory()) { await sync(src, keys); continue }
      if (!e.isFile() || !SOURCE.test(e.name)) continue;
      const stat = await fs.promises.stat(src); if (stat.size > 1500000) continue; if (current.length >= 25000) throw Error('25.000 kaynak dosyası sınırı aşıldı.');
      const to = safe(mirror, ...keys); current.push(keys.join('/')); fs.mkdirSync(path.dirname(to), { recursive: true }); await fs.promises.copyFile(src, to);
      job.stage = 'kaynak kopyalanıyor (' + current.length + ' dosya)';
    }
  }
  await sync(root, []);
  for (const rel of previous) if (typeof rel === 'string' && !rel.split('/').some(v => !v || v === '..' || /[\\:]/.test(v)) && !current.includes(rel)) { const f = safe(mirror, ...rel.split('/')); if (fs.existsSync(f)) fs.unlinkSync(f) }
  fs.writeFileSync(manifest, JSON.stringify(current)); if (!current.length) throw Error('İndekslenecek kaynak bulunamadı.');
  return current.length;
}
function parseJsonOutput(raw) {
  const text = String(raw || '').trim();
  if (!text) return {};
  try { return JSON.parse(text) } catch { }
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).reverse();
  for (const line of lines) {
    if (line.startsWith('{') && line.endsWith('}')) {
      try { return JSON.parse(line) } catch { }
    }
  }
  const i = text.indexOf('{'), j = text.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(text.slice(i, j + 1)) } catch { } }
  throw Error('Araç çıktısı JSON olarak okunamadı: ' + text.slice(0, 220));
}
async function runCbmIndex(bin, root, dest, loc, opt) {
  const norm = p => path.resolve(String(p || '')).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const findInListProjects = async extraEnv => {
    try {
      const out = await invoke(bin, ['cli', 'list_projects'], dest, extraEnv, { timeout: QUICK_TIMEOUT, signal: opt.signal });
      const data = parseJsonOutput(out.stdout);
      const target = norm(root);
      const hit = (data.projects || []).find(pr => norm(pr.root_path) === target);
      if (hit) return { stdout: JSON.stringify({ project: hit.name, nodes: hit.nodes || 0, edges: hit.edges || 0, status: 'indexed' }), stderr: '' };
    } catch { }
    return null;
  };
  const runOnce = async (args, extraEnv) => {
    try { return await invoke(bin, args, dest, extraEnv, opt) }
    catch (err) {
      const msg = String(err?.stderr || err?.message || '');
      if (args.includes('--repo-path') && /unknown flag|unexpected|invalid|repo_path is required/i.test(msg)) {
        return invoke(bin, ['cli', 'index_repository', JSON.stringify({ repo_path: root })], dest, extraEnv, opt);
      }
      if (/another index operation for this project is active/i.test(msg)) {
        await new Promise(r => setTimeout(r, 1500));
        try { return await invoke(bin, args, dest, extraEnv, opt) }
        catch (err2) {
          const existing = await findInListProjects(extraEnv);
          if (existing) return existing;
          throw err2;
        }
      }
      throw err;
    }
  };
  const args = ['cli', 'index_repository', '--repo-path', root];
  const sharedEnv = { CBM_ALLOWED_ROOT: root, GRAFT_TELEMETRY: '0' };
  // Global kurulumda aktif CBM hesap daemon'ının tekil cache diziniyle çakışmamak için CBM_CACHE_DIR ezilmez.
  if (loc.source === 'global') return runOnce(args, sharedEnv);
  try {
    return await runOnce(args, { ...sharedEnv, CBM_CACHE_DIR: safe(dest, 'db') });
  } catch (err) {
    const msg = String(err?.stderr || err?.message || '');
    if (/different cache directory|CBM_CACHE_DIR|account daemon/i.test(msg)) {
      return runOnce(args, sharedEnv);
    }
    throw err;
  }
}
function index(root, k) {
  if (NON_INDEX_TOOLS.has(k)) throw Error('Bu araç indeks oluşturmaz; doğrudan proje bağlamı / beceri / MCP olarak çalışır.');
  if (!tools.includes(k)) throw Error('Bilinmeyen araç');
  return exclusive(root, k, 'index', async job => {
    const dest = folder(root, k), loc = locate(root, k), bin = loc.path; if (!bin || !readState(root)[k]?.linked) throw Error('Önce aracı bağla.');
    fs.mkdirSync(dest, { recursive: true }); const env = { CBM_ALLOWED_ROOT: root, GRAFT_TELEMETRY: '0' }, opt = { timeout: INDEX_TIMEOUT, signal: job.ctrl.signal };
    let summary = null;
    if (k === 'codebase-memory-mcp') {
      job.stage = 'depo indeksleniyor';
      const output = await runCbmIndex(bin, root, dest, loc, opt);
      const result = parseJsonOutput(output.stdout);
      if (result.error || result.isError) throw Error(String(result.error?.message || result.error || 'İndeks komutu başarısız.'));
      summary = {
        project: String(result.project || ''),
        nodes: Number(result.nodes) || 0,
        edges: Number(result.edges) || 0,
        status: String(result.status || 'indexed')
      };
      try { fs.writeFileSync(safe(dest, 'index-summary.json'), JSON.stringify({ ...summary, repoPath: root, indexedAt: new Date().toISOString() }, null, 2), 'utf8') } catch { }
    } else if (k === 'codegraph') {
      // CodeGraph MCP sunucusu doğrudan <proje kökü>/.codegraph/ veritabanına bakar; mirror yerine proje kökünde çalıştırılır.
      const existing = existingProjectIndex(root, 'codegraph');
      const args = existing ? ['sync', '.'] : ['init', '-y', '.'];
      job.stage = existing ? '.codegraph indeksi senkronlanıyor' : '.codegraph indeksi proje kökünde oluşturuluyor';
      try {
        await invoke(bin, args, root, env, opt);
      } catch (err) {
        const msg = String(err?.stderr || err?.message || '');
        if (/lock|locked|stale/i.test(msg)) {
          await invoke(bin, ['unlock', '.'], root, env, { timeout: QUICK_TIMEOUT, signal: opt.signal }).catch(() => { });
          await invoke(bin, args, root, env, opt);
        } else {
          throw err;
        }
      }
      if (!existingProjectIndex(root, 'codegraph')) throw Error('CodeGraph tamamlandı ancak proje kökünde .codegraph veritabanı bulunamadı.');
      summary = await readCodegraphSummary(bin, root, { timeout: QUICK_TIMEOUT, signal: opt.signal });
    } else if (k === 'graft' || k === 'graphify') {
      // Graft MCP ve Graphify CLI/becerisi doğrudan proje kökündeki graft/ ve graphify-out/ klasörlerini kullanır.
      job.stage = k === 'graft' ? 'graft/ proje kökünde indeksleniyor' : 'graphify-out/ proje kökünde indeksleniyor';
      const args = k === 'graft' ? ['build', '.', '--no-gitignore', '--no-ignore'] : ['update', '.'];
      await invoke(bin, args, root, env, opt);
      const art = artifacts(root, k);
      summary = art.graph ? summarizeGraphFile(art.graph) : null;
    } else {
      const mirror = safe(dest, 'kaynak'); fs.mkdirSync(mirror, { recursive: true });
      const count = await mirrorSources(root, mirror, safe(dest, 'files.json'), job);
      job.stage = count + ' dosya indeksleniyor';
      await invoke(bin, ['update', '.'], mirror, env, opt);
    }
    const output = artifacts(root, k).graph; if (output && !fs.existsSync(output)) throw Error('Araç tamamlandı ancak graf dosyası bulunamadı.');
    const rootIdx = existingProjectIndex(root, k);
    patch(root, k, { last: Date.now(), error: '', ...(rootIdx ? { adoptedIndex: rootIdx.rel } : {}), ...(summary ? { summary } : {}) }); return list(root);
  }).catch(e => { patch(root, k, { error: String(e.stderr || e.message).slice(-600) }); throw e });
}
function unlink(root, k) { changeState(root, st => { if (st[k]) st[k] = { ...st[k], linked: false } }) }

// Proje içindeki harici hafıza havuzlarını (Kavrix Second Brain, MEMORY.md, .claude/memory vb.) tara
function parseMarkdownSections(raw, sourceLabel) {
  const text = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  const entries = [];
  // YAML/JSON frontmatter + gövde (Kavrix entries/*.md biçimi)
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (fm) {
    const metaRaw = fm[1], body = fm[2].trim();
    const titleM = /["']?title["']?\s*[:=]\s*["']?([^\r\n"']+)/i.exec(metaRaw);
    const typeM = /["']?(?:type|kind|category)["']?\s*[:=]\s*["']?([^\r\n"',]+)/i.exec(metaRaw);
    const mapType = v => {
      const l = String(v || '').toLowerCase();
      if (/karar|decision/.test(l)) return 'Karar';
      if (/ders|lesson/.test(l)) return 'Ders';
      if (/uyar|warn|risk/.test(l)) return 'Uyarı';
      if (/yap|todo|task/.test(l)) return 'Yapılacak';
      if (/desen|pattern/.test(l)) return 'Desen';
      if (/bağlam|context/.test(l)) return 'Bağlam';
      if (/ref/.test(l)) return 'Referans';
      return 'Bilgi';
    };
    if (body) entries.push({ title: (titleM?.[1] || sourceLabel).trim().slice(0, 120), body: body.slice(0, 12000), type: mapType(typeM?.[1]), source: sourceLabel });
    return entries;
  }
  const chunks = text.split(/(?=^##\s+)/m).map(s => s.trim()).filter(Boolean);
  if (chunks.length > 1) {
    for (const ch of chunks) {
      const lines = ch.split(/\r?\n/);
      const head = lines[0].replace(/^#+\s*/, '').trim();
      const body = lines.slice(1).join('\n').trim();
      if (body.length < 8) continue;
      entries.push({ title: (head || sourceLabel).slice(0, 120), body: body.slice(0, 12000), type: 'Bilgi', source: sourceLabel });
    }
  } else if (text.length >= 12) {
    const firstLine = text.split(/\r?\n/)[0].replace(/^#+\s*/, '').trim();
    entries.push({ title: (firstLine || sourceLabel).slice(0, 120), body: text.slice(0, 12000), type: 'Bilgi', source: sourceLabel });
  }
  return entries;
}

function readExternalMemorySource(root, src) {
  const entries = [];
  if (src.kind === 'kavrix-brain') {
    const entriesDir = path.join(src.absPath, 'entries');
    if (fs.existsSync(entriesDir) && fs.statSync(entriesDir).isDirectory()) {
      for (const f of fs.readdirSync(entriesDir).filter(x => x.endsWith('.md')).slice(0, 200)) {
        try {
          const parsed = parseMarkdownSections(fs.readFileSync(path.join(entriesDir, f), 'utf8'), 'Kavrix Second Brain · ' + f.replace(/\.md$/, ''));
          entries.push(...parsed);
        } catch { }
      }
    }
    if (!entries.length) {
      const mf = path.join(src.absPath, 'MEMORY.md');
      if (fs.existsSync(mf)) try { entries.push(...parseMarkdownSections(fs.readFileSync(mf, 'utf8'), 'Kavrix Second Brain')) } catch { }
    }
  } else if (src.kind === 'dir') {
    if (fs.existsSync(src.absPath) && fs.statSync(src.absPath).isDirectory()) {
      for (const f of fs.readdirSync(src.absPath).filter(x => x.endsWith('.md')).slice(0, 150)) {
        try { entries.push(...parseMarkdownSections(fs.readFileSync(path.join(src.absPath, f), 'utf8'), src.label + ' · ' + f.replace(/\.md$/, ''))) } catch { }
      }
    }
  } else if (src.kind === 'file') {
    if (fs.existsSync(src.absPath) && fs.statSync(src.absPath).isFile()) {
      try { entries.push(...parseMarkdownSections(fs.readFileSync(src.absPath, 'utf8'), src.label)) } catch { }
    }
  }
  return entries;
}

function scanExternalMemories(root) {
  const candidates = [
    { id: 'kavrix-brain', rel: path.join('Kavrix-Code', 'kavrix-second-brain'), label: 'Kavrix Second Brain', kind: 'kavrix-brain' },
    { id: 'claude-memory', rel: path.join('.claude', 'memory'), label: 'Claude proje hafızası (.claude/memory)', kind: 'dir' },
    { id: 'root-memory-dir', rel: 'memory', label: 'Proje hafıza klasörü (memory/)', kind: 'dir' },
    { id: 'root-memory-md', rel: 'MEMORY.md', label: 'Kök MEMORY.md', kind: 'file' },
    { id: 'docs-memory-md', rel: path.join('docs', 'MEMORY.md'), label: 'docs/MEMORY.md', kind: 'file' }
  ];
  const currentMem = mem.read(root);
  const existingBodies = new Set((currentMem.notes || []).map(n => String(n.body || '').trim().toLocaleLowerCase('tr')));
  const found = [];
  for (const c of candidates) {
    const absPath = path.join(root, c.rel);
    if (!fs.existsSync(absPath)) continue;
    try {
      const st = fs.lstatSync(absPath);
      if (st.isSymbolicLink()) continue;
      if (c.kind === 'file' && !st.isFile()) continue;
      if (c.kind !== 'file' && !st.isDirectory()) continue;
    } catch { continue }
    const entries = readExternalMemorySource(root, { ...c, absPath });
    if (!entries.length) continue;
    const newEntries = entries.filter(e => !existingBodies.has(String(e.body || '').trim().toLocaleLowerCase('tr')));
    found.push({
      id: c.id,
      rel: c.rel.replace(/\\/g, '/'),
      label: c.label,
      kind: c.kind,
      totalNotes: entries.length,
      newNotes: newEntries.length,
      alreadyMerged: newEntries.length === 0
    });
  }
  return found;
}

function removeDuplicateProjectMcp(root, toolId) {
  const cfg = path.join(root, '.mcp.json');
  if (!fs.existsSync(cfg)) return;
  try {
    const data = JSON.parse(fs.readFileSync(cfg, 'utf8') || '{}');
    if (data?.mcpServers && Object.prototype.hasOwnProperty.call(data.mcpServers, toolId)) {
      delete data.mcpServers[toolId];
      if (!Object.keys(data.mcpServers).length && Object.keys(data).length === 1) fs.rmSync(cfg, { force: true });
      else fs.writeFileSync(cfg, JSON.stringify(data, null, 2), 'utf8');
    }
  } catch { }
}

function scanProject(root) {
  const items = list(root);
  const linkableGlobal = items.filter(t => t.globalInstalled && !t.linked).map(t => ({
    id: t.id, path: t.globalPath || t.path, version: t.version || '', engines: t.engines, existingIndex: t.existingIndex || ''
  }));
  const duplicateTools = items.filter(t => t.duplicateInstall).map(t => ({
    id: t.id, localDir: t.dir, globalPath: t.globalPath
  }));
  const existingIndexes = items.filter(t => t.existingIndex).map(t => ({
    id: t.id, rel: t.existingIndex, linked: t.linked, hasSummary: Boolean(t.summary?.nodes)
  }));
  const externalMemories = scanExternalMemories(root);
  const totalActions = linkableGlobal.length + duplicateTools.length + existingIndexes.filter(x => !x.linked).length + externalMemories.filter(m => !m.alreadyMerged).length;
  return {
    root,
    linkableGlobal,
    duplicateTools,
    existingIndexes,
    externalMemories,
    hasFindings: totalActions > 0 || externalMemories.length > 0 || existingIndexes.length > 0,
    totalActions
  };
}

async function unifyProject(root, opts = {}) {
  const linkTools = Array.isArray(opts.linkTools) ? opts.linkTools.filter(id => tools.includes(id)) : [];
  const dedupeTools = Array.isArray(opts.dedupeTools) ? opts.dedupeTools.filter(id => tools.includes(id)) : [];
  const mergeMemories = Array.isArray(opts.mergeMemories) ? opts.mergeMemories.map(String) : [];
  const archiveExternal = Boolean(opts.archiveExternal);

  const summary = { linked: [], adoptedIndexes: [], deduped: [], mergedMemories: [], notesImported: 0 };

  // 1. Çift kurulu (global + proje içi kopya) araçları tek global kurulumda birleştir
  for (const k of dedupeTools) {
    const glob = locateGlobal(k);
    if (!glob.path) continue;
    const localDir = folder(root, k);
    if (fs.existsSync(localDir)) {
      try { fs.rmSync(localDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 60 }) } catch { }
    }
    if (mcpServe[k]) removeDuplicateProjectMcp(root, k);
    if (k === 'caveman') {
      for (const rel of ['.claude/skills/caveman', '.codex/skills/caveman', '.gemini/skills/caveman', '.opencode/skills/caveman']) {
        const d = path.join(root, rel);
        if (fs.existsSync(d)) try { fs.rmSync(d, { recursive: true, force: true }) } catch { }
      }
    }
    patch(root, k, { linked: true, source: 'global', path: glob.path, error: '' });
    summary.deduped.push(k);
  }

  // 2. Zaten global kurulu olan veya mevcut proje indeksine sahip araçları kopya oluşturmadan bağla
  for (const k of linkTools) {
    const loc = locate(root, k);
    if (!loc.path) continue;
    const existing = existingProjectIndex(root, k);
    let idxSummary = existing?.graph ? summarizeGraphFile(existing.graph) : null;
    if (existing && k === 'codegraph') {
      idxSummary = await readCodegraphSummary(loc.path, root, { timeout: QUICK_TIMEOUT });
    }
    patch(root, k, {
      linked: true,
      source: loc.source,
      path: loc.path,
      error: '',
      ...(existing ? { adoptedIndex: existing.rel, last: readState(root)[k]?.last || Date.now() } : {}),
      ...(idxSummary ? { summary: idxSummary } : {})
    });
    summary.linked.push(k);
    if (existing) summary.adoptedIndexes.push(k + ' (' + existing.rel + ')');
  }

  // 3. Harici proje hafızalarını Katman'ın tek hafıza havuzuna (Katman Office/hafiza) aktar
  if (mergeMemories.length) {
    const detected = scanExternalMemories(root);
    const chosen = detected.filter(m => mergeMemories.includes(m.id));
    if (chosen.length) {
      if (!mem.read(root).active) mem.action(root, 'init', {});
      for (const src of chosen) {
        const absPath = path.join(root, src.rel);
        const entries = readExternalMemorySource(root, { ...src, absPath });
        const before = mem.read(root).notes.length;
        for (const entry of entries) {
          try {
            mem.action(root, 'add', { title: entry.title, body: entry.body, type: entry.type, tags: ['aktarilan', src.id], source: entry.source });
          } catch { }
        }
        const added = Math.max(0, mem.read(root).notes.length - before);
        summary.notesImported += added;
        summary.mergedMemories.push({ id: src.id, label: src.label, added });
        if (archiveExternal && fs.existsSync(absPath)) {
          const backupRoot = safe(mem.dir(root), 'arsiv-hafiza');
          fs.mkdirSync(backupRoot, { recursive: true });
          const destBak = path.join(backupRoot, src.id + '-' + Date.now());
          try { fs.renameSync(absPath, destBak) } catch { }
        }
      }
      try { mem.syncAllCli(root) } catch { }
    }
  }

  await detect(root, null, false);
  return { summary, tools: list(root), scan: scanProject(root) };
}

module.exports = { list, install, update, upgradeTool, bulkUpgrade, bulkIndex, index, verify, verifyAll, cancel, detect, checkUpdate, checkUpdatesAll, unlink, state, configure, pkg, tools, ENGINE_IDS, DRONA_PROFILES, NON_INDEX_TOOLS, detectEngineInstalls, detectEngineDetail, graphData, folder, binary, locate, locateGlobal, find, guide, parseVersion, newer, updateCommand, mcpCommands, exclusive, invoke, pipPath, pipInstall, scanProject, unifyProject, existingProjectIndex, parseCodegraphStatus };

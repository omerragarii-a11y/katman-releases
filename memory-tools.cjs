const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), { execFile } = require('node:child_process'), { promisify } = require('node:util');
const run = promisify(execFile), mem = require('./memory.cjs');

const tools = ['rtk', 'graft', 'codegraph', 'codebase-memory-mcp', 'graphify', 'caveman', 'token-optimizer', 'claude-mem', 'claude-token-efficient'];
const ENGINE_IDS = ['claude', 'codex', 'gemini', 'opencode'];
const ENGINE_NAMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity', opencode: 'OpenCode' };
const NON_INDEX_TOOLS = new Set(['rtk', 'caveman', 'token-optimizer', 'claude-mem', 'claude-token-efficient']);
const pkg = { graft: '@nanonets/graft', codegraph: '@colbymchenry/codegraph', 'claude-mem': 'claude-mem' };
const repos = {
  rtk: 'rtk-ai/rtk',
  'codebase-memory-mcp': 'octacity-org/codebase-memory-mcp',
  caveman: 'JuliusBrussee/caveman',
  'claude-token-efficient': 'drona23/claude-token-efficient',
  'claude-mem': 'thedotmack/claude-mem'
};
const mcpServe = { codegraph: ['serve', '--mcp'], graft: ['mcp'], 'codebase-memory-mcp': [], 'claude-mem': [] };
const DRONA_PROFILES = {
  default: { label: 'Genel (CLAUDE.md)', file: 'CLAUDE.md' },
  coding: { label: 'Kodlama (profiles/CLAUDE.coding.md)', file: 'profiles/CLAUDE.coding.md' },
  agents: { label: 'Ajanlar (profiles/CLAUDE.agents.md)', file: 'profiles/CLAUDE.agents.md' },
  analysis: { label: 'Analiz (profiles/CLAUDE.analysis.md)', file: 'profiles/CLAUDE.analysis.md' }
};
const TOKEN_OPTIMIZER_RULES = `# Model Routing & Token Optimization

## Quick Model Map
- Okuma/arama için hafif ve hızlı araçları kullan; geniş dosya okumalarını minimize et.
- Önce hafıza, kod grafiği (CodeGraph / Codebase Memory / Graft) ile hedef sembolleri bul, sonra yalnız ilgili satır aralığını oku.
- Aynı dosyayı değişmeden tekrar okuma; bağımsız araç çağrılarını paralel çalıştır.
- Gereksiz selamlama, dolgu ve tekrar özetlerden kaçın; yanıtları teknik doğrulukla kısa tut.`;

const RTK_RULE_BLOCK = `# RTK (Token-Saving CLI Proxy)
- Desteklenen salt okunur terminal komutlarında (git status/diff/log, test çıktıları, ls/find vb.) kuruluysa \`rtk\` ön ekini kullanarak terminal çıktı token tüketimini düşür.`;

const GRAPHIFY_RULE_BLOCK = `# Graphify (Knowledge Graph)
- Depoda \`graphify-out/GRAPH_REPORT.md\` veya \`Katman Office/eklentiler/graphify/\` varsa mimari sorularda önce bu bilgi grafiği raporundan yararlan.`;

const INDEX_TIMEOUT = 15 * 60 * 1000, INSTALL_TIMEOUT = 10 * 60 * 1000, QUICK_TIMEOUT = 60 * 1000;
const EXTS = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1'] : [''];
const running = new Map();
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
function find(name, env = process.env) {
  const raw = env.PATH ?? env.Path ?? '';
  const dirs = [...raw.split(path.delimiter).map(d => d.trim().replace(/^"|"$/g, '')).filter(Boolean).map(d => path.resolve(d)), ...knownDirs(env)];
  for (const dir of [...new Set(dirs)]) for (const ext of EXTS) {
    const f = path.join(dir, name + ext);
    try { if (fs.statSync(f).isFile()) return f } catch { }
  }
  return '';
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
  if (k === 'claude-mem') {
    const mcpPath = engineMcpHas(eng, 'claude-mem', env);
    if (mcpPath) return { ok: true, path: mcpPath, detail: 'MCP yapılandırması aktif' };
    if (eng === 'claude') {
      const plug = dirHasMatch(path.join(h, '.claude', 'plugins'), /claude-mem/i, 3);
      if (plug) return { ok: true, path: plug, detail: 'Claude-Mem eklentisi aktif' };
    }
    return { ok: false, path: engineMcpConfigPaths(eng, env)[0] || '', detail: 'MCP / eklenti kayıtlı değil' };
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
  if (k === 'claude-mem') return safe(base, 'node_modules', 'claude-mem', 'package.json');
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
  if (k === 'claude-mem') {
    const db = path.join(h, '.claude-mem', 'claude-mem.db');
    if (fs.existsSync(db)) return { source: 'global', path: db };
    for (const eng of ENGINE_IDS) { const d = detectEngineDetail(k, eng, env); if (d.ok) return { source: 'global', path: d.path } }
    return { source: null, path: '' };
  }
  const global = find(k, env); return global ? { source: 'global', path: global } : { source: null, path: '' };
}
function locate(root, k, env = process.env) {
  const local = localBinary(root, k); if (fs.existsSync(local)) return { source: 'proje', path: local };
  return locateGlobal(k, env);
}
function binary(root, k) { return locate(root, k).path }
function artifacts(root, key) {
  const base = folder(root, key), mirror = safe(base, 'kaynak');
  if (key === 'graft') return { graph: safe(mirror, 'graft', '.graph', 'wiring.json'), report: safe(mirror, 'graft', 'INDEX.md') };
  if (key === 'graphify') return { graph: safe(mirror, 'graphify-out', 'graph.json'), report: safe(mirror, 'graphify-out', 'GRAPH_REPORT.md') };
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
  if (k === 'claude-mem') return 'npx claude-mem install';
  if (pkg[k]) return 'npm install -g ' + pkg[k] + '@latest';
  if (k === 'graphify') return 'pip install -U graphifyy';
  if (k === 'rtk' && /scoop/i.test(loc.path || '')) return 'scoop update rtk';
  return 'https://github.com/' + repos[k] + '/releases/latest';
}
function mcpCommands(k, loc) {
  if (k === 'claude-mem') {
    return [
      { cli: 'Claude Code', command: 'claude plugin marketplace add thedotmack/claude-mem && claude plugin install claude-mem' },
      { cli: 'Codex / Tümü', command: 'npx claude-mem install' },
      { cli: 'OpenCode', command: 'npx claude-mem install --ide opencode' }
    ];
  }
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
  return list(root).filter(t => t.linked && t.available).map(t => {
    const artifact = artifacts(root, t.id);
    if (t.hasGraph) return t.id + ': start with ' + path.relative(root, artifact.report) + '; graph JSON: ' + t.artifact;
    if (t.id === 'rtk') return 'RTK: for supported read-only terminal commands, prefix the command with the detected executable ' + JSON.stringify(t.path);
    if (t.id === 'caveman') return 'Caveman mode active (JuliusBrussee/caveman): respond concisely without filler or pleasantries while keeping all code, paths, commands and errors byte-for-byte exact. Full skill: ' + t.path;
    if (t.id === 'token-optimizer') return 'Token Optimizer active: prefer memory/code-graph search before broad reads, batch independent calls, avoid re-reading unchanged files, and keep responses concise and direct. Rules: ' + t.path;
    if (t.id === 'claude-token-efficient') return 'Claude Token Efficient active (drona23/claude-token-efficient): eliminate filler, sycophancy, and verbose prose; output concise, verified engineering results. Rules file: ' + t.path;
    if (t.id === 'claude-mem') return 'claude-mem persistent memory active (thedotmack/claude-mem): leverage claude-mem MCP tools (search/timeline/get_observations) for cross-session project context when available.';
    return t.id + ': ' + t.dir + (t.last ? ' (indexed)' : ' (awaiting first index)');
  });
}
function list(root) {
  const st = readState(root);
  return tools.map(id => {
    const files = artifacts(root, id), dir = folder(root, id), loc = locate(root, id), glob = locateGlobal(id), s = st[id] || {}, job = running.get(root + '|' + id);
    const version = s.path === loc.path ? s.version || '' : '';
    const localInstalled = fs.existsSync(localBinary(root, id));
    const globalInstalled = Boolean(glob.path);
    return {
      id, available: !!loc.path, source: loc.source, path: loc.path, localInstalled, globalInstalled, globalPath: glob.path,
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
    const stop = () => { if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => { }); else child.kill() };
    const child = execFile(cmd, argv, { cwd, env: { ...process.env, ...env }, timeout, maxBuffer: 8e6, windowsHide: true }, (err, stdout, stderr) => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return reject(Error('İşlem iptal edildi.'));
      if (err) { if (err.killed && err.signal) err.message = 'Zaman aşımı: işlem ' + Math.round(timeout / 60000) + ' dk içinde bitmedi.'; err.stdout = stdout; err.stderr = stderr; return reject(err) }
      resolve({ stdout, stderr });
    });
    signal?.addEventListener('abort', stop, { once: true });
  });
}
// One job per tool at a time: a second click returns the running promise instead of starting again.
function exclusive(root, k, kind, work) {
  const key = root + '|' + k, current = running.get(key);
  if (current) { if (current.kind === kind) return current.promise; throw Error('Araç meşgul: ' + (current.kind === 'index' ? 'indeksleniyor' : 'kuruluyor') + '.') }
  const job = { kind, stage: 'Kurulum başlatılıyor…', ctrl: new AbortController() };
  job.promise = (async () => work(job))().finally(() => running.delete(key));
  running.set(key, job); return job.promise;
}
function cancel(root, k) { const job = running.get(root + '|' + k); if (!job) return false; job.ctrl.abort(); return true }

async function version(root, k, overrideLoc = null) {
  const loc = overrideLoc || locate(root, k); if (!loc.path) return '';
  if (k === 'caveman') {
    if (/SKILL\.md$/i.test(loc.path)) return 'skill';
    try { const { stdout, stderr } = await invoke(loc.path, ['--version'], root, {}, { timeout: QUICK_TIMEOUT }); return parseVersion(stdout || stderr) || 'skill' } catch { return 'skill' }
  }
  if (k === 'token-optimizer') return '1.0';
  if (k === 'claude-token-efficient') return 'drona23';
  if (k === 'claude-mem') {
    if (loc.path.endsWith('package.json')) try { return JSON.parse(fs.readFileSync(loc.path, 'utf8')).version || '' } catch { return '' }
    const pkgNear = path.join(path.dirname(loc.path), 'package.json');
    if (fs.existsSync(pkgNear)) try { return JSON.parse(fs.readFileSync(pkgNear, 'utf8')).version || '' } catch { }
    return 'kurulu';
  }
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

async function installFromGithub(dest, k, signal) {
  const name = k === 'rtk' ? 'rtk-x86_64-pc-windows-msvc.zip' : 'codebase-memory-mcp-windows-amd64.zip';
  const release = await fetch('https://api.github.com/repos/' + repos[k] + '/releases/latest', { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) }); if (!release.ok) throw Error('Sürüm kataloğu alınamadı: ' + release.status);
  const asset = (await release.json()).assets.find(a => a.name === name); if (!asset?.digest?.startsWith('sha256:')) throw Error('Doğrulanabilir Windows paketi bulunamadı.');
  const download = await fetch(asset.browser_download_url, { signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]) }); if (!download.ok) throw Error('Paket indirilemedi.'); const bytes = Buffer.from(await download.arrayBuffer());
  if ('sha256:' + crypto.createHash('sha256').update(bytes).digest('hex') !== asset.digest) throw Error('Paket özeti eşleşmedi.');
  const archive = path.join(dest, crypto.randomUUID() + '.zip'), binDir = safe(dest, 'bin'); fs.mkdirSync(binDir, { recursive: true }); fs.writeFileSync(archive, bytes, { flag: 'wx' });
  const out = safe(binDir, k + '.exe'), tmp = out + '.' + crypto.randomUUID(); try {
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::OpenRead($env:KATMAN_ZIP);try{$entry=$zip.Entries|Where-Object Name -eq $env:KATMAN_BIN|Select-Object -First 1;if(!$entry){throw "Eksik program"};[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$env:KATMAN_OUT)}finally{$zip.Dispose()}'], { windowsHide: true, env: { ...process.env, KATMAN_ZIP: archive, KATMAN_BIN: k + '.exe', KATMAN_OUT: tmp } }); fs.renameSync(tmp, out)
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
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const re = new RegExp(`${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n?`, 'g');
  const next = re.test(prev) ? prev.replace(re, block) : (prev.trimEnd() ? (prev.trimEnd() + '\n\n' + block) : block);
  fs.writeFileSync(file, next, 'utf8');
}
async function resolveCavemanSkill(signal) {
  for (const eng of ENGINE_IDS) {
    const f = engineSkillPath(eng, 'caveman');
    if (fs.existsSync(f)) try { return fs.readFileSync(f, 'utf8') } catch { }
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
    const skill = await resolveCavemanSkill(job.ctrl.signal);
    fs.writeFileSync(safe(dest, 'SKILL.md'), skill, 'utf8');
    for (const rel of ['.claude/skills/caveman/SKILL.md', '.codex/skills/caveman/SKILL.md', '.gemini/skills/caveman/SKILL.md', '.opencode/skills/caveman/SKILL.md']) {
      const dst = path.join(root, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, skill, 'utf8');
    }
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
      const localBin = k === 'claude-mem' ? [find('npx') || 'npx.cmd', '-y', 'claude-mem', 'mcp'] : [localBinary(root, k), ...mcpServe[k]];
      upsertProjectMcp(root, k, localBin);
    }
    return;
  }
  if (k === 'graphify') {
    const python = find('python'); if (!python) throw Error('Graphify kurulumu için Python gerekli.');
    job.stage = 'Python ortamı hazırlanıyor…'; await invoke(python, ['-m', 'venv', safe(dest, 'python')], dest, {}, opt);
    job.stage = 'graphifyy projeye kuruluyor…'; await invoke(safe(dest, 'python', 'Scripts', 'python.exe'), ['-m', 'pip', 'install', '-U', 'graphifyy'], dest, {}, opt);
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
    const skill = await resolveCavemanSkill(job.ctrl.signal);
    for (const eng of targets) {
      const targetFile = engineSkillPath(eng, 'caveman');
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, skill, 'utf8');
    }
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
  if (k === 'claude-mem') {
    job.stage = 'claude-mem seçili motorlara global kuruluyor…';
    const npx = find('npx') || 'npx.cmd';
    if (targets.includes('claude')) {
      const claudeCli = find('claude');
      if (claudeCli) {
        await invoke(claudeCli, ['plugin', 'marketplace', 'add', 'thedotmack/claude-mem'], h, {}, opt).catch(() => { });
        await invoke(claudeCli, ['plugin', 'install', 'claude-mem'], h, {}, opt).catch(() => { });
      }
    }
    // CLI tabanlı araçlar: önce global ikiliyi kur, MCP destekliyorsa seçili motorlara bağla
    let bin = find(k);
    if (!bin) {
      if (pkg[k]) { job.stage = k + ' global npm ile kuruluyor'; await invoke(find('npm') || 'npm.cmd', ['install', '-g', pkg[k] + '@latest'], h, {}, opt) }
      else if (k === 'graphify') {
        const py = find('python'); if (!py) throw Error('Graphify global kurulumu için Python gerekli.');
        job.stage = 'graphifyy pip ile kuruluyor'; await invoke(py, ['-m', 'pip', 'install', '-U', 'graphifyy'], h, {}, opt);
      } else {
        const globalDir = k === 'codebase-memory-mcp' ? path.join(h, 'cbm') : path.join(h, '.local');
        fs.mkdirSync(globalDir, { recursive: true });
        job.stage = k + ' GitHub sürümü indiriliyor';
        await installFromGithub(globalDir, k, job.ctrl.signal);
        if (k === 'codebase-memory-mcp') {
          const srcBin = path.join(globalDir, 'bin', 'codebase-memory-mcp.exe');
          const flatBin = path.join(globalDir, 'codebase-memory-mcp.exe');
          if (fs.existsSync(srcBin) && !fs.existsSync(flatBin)) fs.renameSync(srcBin, flatBin);
        }
      }
      bin = find(k);
    }
    return;
  }
  for (const eng of targets) {
    if (eng === 'opencode') {
      await invoke(npx, ['-y', 'claude-mem', 'install', '--ide', 'opencode'], h, {}, opt).catch(() => registerMcpForEngine('opencode', 'claude-mem', [npx, '-y', 'claude-mem', 'mcp'], process.env, opt));
    } else if (eng === 'codex' || eng === 'gemini') {
      await registerMcpForEngine(eng, 'claude-mem', [npx, '-y', 'claude-mem', 'mcp'], process.env, opt);
    } else if (eng === 'claude' && !detectEngineInstalls('claude-mem').claude) {
      await invoke(npx, ['-y', 'claude-mem', 'install'], h, {}, opt).catch(() => registerMcpForEngine('claude', 'claude-mem', [npx, '-y', 'claude-mem', 'mcp'], process.env, opt));
    }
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
    patch(root, k, { linked: true, error: '' });
    job.stage = 'Sürüm ve durum doğrulanıyor…'; await detect(root, k, true); return list(root);
  }).catch(e => { patch(root, k, { error: String(e.stderr || e.message).slice(-600) }); throw e });
}
function update(root, k) { return install(root, k, { force: true }) }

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
      } else if (k === 'claude-mem') {
        runOk = fs.existsSync(activeLoc.path);
        runDetail = runOk ? 'claude-mem paketi/veritabanı erişilebilir' : 'Dosya bulunamadı';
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
      const hasIndex = Boolean(st.last || (artifacts(root, k).graph && fs.existsSync(artifacts(root, k).graph)) || st.summary?.nodes);
      checks.push({ label: 'Proje kod indeksi', ok: hasIndex, detail: hasIndex ? (st.summary?.nodes ? `${st.summary.nodes.toLocaleString('tr-TR')} düğüm · ${(st.summary.edges || 0).toLocaleString('tr-TR')} bağ` : 'İndeks hazır') : 'Henüz indekslenmedi (İndeksle ile oluştur)' });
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
      if (['caveman', 'token-optimizer', 'claude-token-efficient', 'claude-mem'].includes(k)) {
        cliOk = fs.existsSync(glob.path);
        ver = k === 'claude-token-efficient' ? 'drona23' : k === 'token-optimizer' ? '1.0' : k === 'caveman' ? 'skill' : 'kurulu';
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
    } else {
      const mirror = safe(dest, 'kaynak'); fs.mkdirSync(mirror, { recursive: true });
      const count = await mirrorSources(root, mirror, safe(dest, 'files.json'), job);
      job.stage = count + ' dosya indeksleniyor'; const fresh = !fs.existsSync(path.join(mirror, '.codegraph'));
      await invoke(bin, k === 'graft' ? ['build', '.', '--no-gitignore', '--no-ignore'] : k === 'codegraph' ? (fresh ? ['init', '-y', '.'] : ['sync', '.']) : ['update', '.'], mirror, env, opt);
    }
    const output = artifacts(root, k).graph; if (output && !fs.existsSync(output)) throw Error('Araç tamamlandı ancak graf dosyası bulunamadı.');
    patch(root, k, { last: Date.now(), error: '', ...(summary ? { summary } : {}) }); return list(root);
  }).catch(e => { patch(root, k, { error: String(e.stderr || e.message).slice(-600) }); throw e });
}
function unlink(root, k) { changeState(root, st => { if (st[k]) st[k] = { ...st[k], linked: false } }) }
module.exports = { list, install, update, index, verify, verifyAll, cancel, detect, checkUpdate, unlink, state, configure, pkg, tools, ENGINE_IDS, DRONA_PROFILES, NON_INDEX_TOOLS, detectEngineInstalls, detectEngineDetail, graphData, folder, binary, locate, locateGlobal, find, guide, parseVersion, newer, updateCommand, mcpCommands, exclusive, invoke };

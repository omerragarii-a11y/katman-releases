'use strict';
// Lazy MCP Proxy (N2):
// - tools/list yanitlarini (command, args) hash'i bazinda disk onbelleginden aninda doner (0 ms, cocuk surec baslatmaz).
// - Gercek MCP sunucusunu ilk tools/call cagrisinda veya onbellek bosken baslatir.
// - 10 dk bosta kalan alt MCP surecini otomatik kapatir; sirlar asla argv'ye yazilmaz, yalniz env uzerinden aktarilir.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createInterface } = require('node:readline');

const DEFAULT_IDLE_SHUTDOWN_MS = Math.max(30 * 1000, Number(process.env.KATMAN_LAZY_MCP_IDLE_MS) || 3 * 60 * 1000);
const DEFAULT_CALL_TIMEOUT_MS = 90 * 1000;
// v2: tools/list sayfalaması (nextCursor) toplanıyor; v1 kayıtlar yalnız ilk sayfayı içeriyordu.
const SCHEMA_CACHE_VERSION = 2;
const MAX_TOOL_LIST_PAGES = 50;
// Sunucu güncellenince yeni araçlar görünmeyebilir: şema bu süreden eskiyse veya binary daha yeniyse yeniden çekilir.
const SCHEMA_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

function serverCacheKey(command, args = []) {
  const payload = JSON.stringify({
    v: SCHEMA_CACHE_VERSION,
    command: String(command || ''),
    args: Array.isArray(args) ? args.map(String) : []
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

function defaultCacheDir(baseDir = '') {
  return baseDir || path.join(os.tmpdir(), 'katman-mcp-schema-cache');
}

function binaryMtimeMs(file) {
  if (!file || !path.isAbsolute(file)) return 0;
  try { return fs.statSync(file).mtimeMs || 0; } catch { return 0; }
}

function readCachedSchema(cacheDir, command, args = [], { maxAgeMs = SCHEMA_CACHE_MAX_AGE_MS, binaryPath = '', now = Date.now() } = {}) {
  const file = path.join(defaultCacheDir(cacheDir), serverCacheKey(command, args) + '.json');
  try {
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || data.v !== SCHEMA_CACHE_VERSION || !Array.isArray(data.tools)) return null;
    const updatedAt = Number(data.updatedAt) || 0;
    if (maxAgeMs > 0 && now - updatedAt > maxAgeMs) return null;
    if (binaryMtimeMs(binaryPath) > updatedAt) return null;
    return data;
  } catch {}
  return null;
}

function writeCachedSchema(cacheDir, command, args = [], tools = [], serverInfo = null) {
  const dir = defaultCacheDir(cacheDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, serverCacheKey(command, args) + '.json');
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  // Sirlari asla diske yazma: yalniz command, args ve arac semalari kaydedilir.
  const record = {
    v: SCHEMA_CACHE_VERSION,
    command: String(command || ''),
    args: Array.isArray(args) ? args.map(String) : [],
    tools: Array.isArray(tools) ? tools : [],
    ...(serverInfo ? { serverInfo } : {}),
    updatedAt: Date.now()
  };
  try {
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
  return record;
}

// Windows'ta child_process.spawn shell'siz çalışırken PATHEXT çözmez: `codegraph`, `npx` gibi .cmd kabukları ENOENT verir.
// Doğrudan çalışabilen .exe/.com bulunamazsa komut cmd.exe üzerinden başlatılır (Claude CLI'nin kendi davranışıyla aynı).
function findOnPath(name, env, exts) {
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      try { if (fs.statSync(file).isFile()) return file; } catch {}
    }
  }
  return '';
}

function resolveSpawnTarget(command, args = [], env = process.env, platform = process.platform) {
  const cmd = String(command || '');
  const list = Array.isArray(args) ? args.map(String) : [];
  if (platform !== 'win32' || !cmd) return { command: cmd, args: list };
  const ext = path.extname(cmd).toLowerCase();
  if (ext === '.exe' || ext === '.com') return { command: cmd, args: list };
  const viaCmd = { command: env.ComSpec || 'cmd.exe', args: ['/d', '/c', cmd, ...list] };
  if (ext === '.cmd' || ext === '.bat') return viaCmd;
  if (/[\\/]/.test(cmd)) {
    for (const e of ['.exe', '.com']) { try { if (fs.statSync(cmd + e).isFile()) return { command: cmd + e, args: list }; } catch {} }
    return viaCmd;
  }
  const direct = findOnPath(cmd, env, ['.exe', '.com']);
  return direct ? { command: direct, args: list } : viaCmd;
}

// app.asar içindeki script'i dış süreç olarak çalıştırmak için asarUnpack kopyası varsa onu tercih et.
function unpackedScript(file) {
  const s = String(file || '');
  if (!/app\.asar[\\/]/.test(s)) return s;
  const alt = s.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  try { if (fs.existsSync(alt)) return alt; } catch {}
  return s;
}

class LazyMcpProxy {
  constructor({
    name = 'mcp',
    command = '',
    args = [],
    env = {},
    cwd = process.cwd(),
    cacheDir = '',
    idleShutdownMs = DEFAULT_IDLE_SHUTDOWN_MS,
    callTimeoutMs = DEFAULT_CALL_TIMEOUT_MS,
    spawnFn = spawn
  } = {}) {
    this.name = String(name || 'mcp');
    this.command = String(command || '');
    this.args = Array.isArray(args) ? args.map(String) : [];
    this.env = env && typeof env === 'object' ? { ...env } : {};
    this.cwd = cwd || process.cwd();
    this.cacheDir = defaultCacheDir(cacheDir);
    this.idleShutdownMs = Math.max(500, Number(idleShutdownMs) || DEFAULT_IDLE_SHUTDOWN_MS);
    this.callTimeoutMs = Math.max(1000, Number(callTimeoutMs) || DEFAULT_CALL_TIMEOUT_MS);
    this.spawnFn = spawnFn;

    this.child = null;
    this.rl = null;
    this.initialized = false;
    this.initPromise = null;
    this.nextId = 1;
    this.pending = new Map();
    this.idleTimer = null;
    this.lastActivityAt = 0;
    this.spawnCount = 0;
    this.schemaRefreshed = false;
    const target = resolveSpawnTarget(this.command, this.args, { ...process.env, ...this.env });
    this.cached = readCachedSchema(this.cacheDir, this.command, this.args, { binaryPath: target.command });
  }

  // Gerçek sunucu zaten açıkken şemayı bir kez sessizce tazele; yeni araçlar sonraki oturumda görünür.
  refreshSchemaInBackground() {
    if (this.schemaRefreshed || !this.isRunning()) return;
    this.schemaRefreshed = true;
    this.fetchAllTools().then(tools => {
      this.cached = writeCachedSchema(this.cacheDir, this.command, this.args, tools, this.serverInfo);
    }).catch(() => {});
  }

  async fetchAllTools() {
    const tools = [];
    const seen = new Set();
    let cursor;
    for (let page = 0; page < MAX_TOOL_LIST_PAGES; page++) {
      const res = await this.rpc('tools/list', cursor === undefined ? {} : { cursor });
      if (Array.isArray(res?.tools)) tools.push(...res.tools);
      const next = res?.nextCursor;
      if (next === undefined || next === null || next === '' || seen.has(String(next))) break;
      seen.add(String(next));
      cursor = next;
    }
    return tools;
  }

  isRunning() {
    return Boolean(this.child && this.child.exitCode === null && !this.child.killed);
  }

  touchIdle() {
    this.lastActivityAt = Date.now();
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    if (!this.isRunning()) return;
    this.idleTimer = setTimeout(() => {
      if (this.pending.size === 0) this.shutdown('idle-timeout');
      else this.touchIdle();
    }, this.idleShutdownMs);
    this.idleTimer.unref?.();
  }

  async ensureStarted() {
    if (this.isRunning() && this.initialized) {
      this.touchIdle();
      return;
    }
    if (this.initPromise) return this.initPromise;
    if (!this.command) throw new Error('Lazy MCP Proxy: command tanimli degil.');

    this.initPromise = (async () => {
      this.spawnCount++;
      const target = resolveSpawnTarget(this.command, this.args, { ...process.env, ...this.env });
      const child = this.spawnFn(target.command, target.args, {
        cwd: this.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        // Sirlar yalniz env uzerinden aktarilir (argv'de asla gecmez).
        env: { ...process.env, ...this.env }
      });
      this.child = child;
      this.initialized = false;

      const rl = createInterface({ input: child.stdout });
      this.rl = rl;
      rl.on('line', line => {
        if (!line.trim()) return;
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.id != null && this.pending.has(msg.id)) {
          const slot = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(slot.timer);
          if (msg.error) slot.reject(new Error(String(msg.error.message || JSON.stringify(msg.error))));
          else slot.resolve(msg.result);
        }
      });

      const onClose = reason => {
        if (this.child === child) {
          this.child = null;
          this.initialized = false;
          this.initPromise = null;
        }
        if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
        for (const [reqId, slot] of [...this.pending.entries()]) {
          this.pending.delete(reqId);
          clearTimeout(slot.timer);
          slot.reject(new Error(reason));
        }
      };

      child.once('error', err => onClose('MCP surec hatasi: ' + (err?.message || err)));
      child.once('close', code => onClose('MCP sureci kapandi (kod ' + (code ?? 0) + ')'));

      const initRes = await this.rpc('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'katman-lazy-mcp-proxy', version: '1.0.0' }
      });
      this.notify('notifications/initialized', {});
      this.initialized = true;
      this.serverInfo = initRes?.serverInfo || null;
      this.touchIdle();
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  notify(method, params = {}) {
    if (!this.child?.stdin?.writable) return;
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  rpc(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!this.child?.stdin?.writable) return reject(new Error('MCP stdin kapali.'));
      const reqId = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error('MCP istek zaman asimi: ' + method));
      }, this.callTimeoutMs);
      timer.unref?.();
      this.pending.set(reqId, { resolve, reject, timer });
      try {
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: reqId, method, params }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(reqId);
        reject(err);
      }
    });
  }

  async handleRequest(req) {
    const method = String(req?.method || '');
    if (method === 'initialize') {
      return {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: this.cached?.serverInfo || { name: 'katman-lazy-' + this.name, version: '1.0.0' }
      };
    }
    if (method === 'ping') return {};
    if (method === 'tools/list') {
      if (this.cached && Array.isArray(this.cached.tools)) {
        return { tools: this.cached.tools };
      }
      await this.ensureStarted();
      const tools = await this.fetchAllTools();
      this.cached = writeCachedSchema(this.cacheDir, this.command, this.args, tools, this.serverInfo);
      this.schemaRefreshed = true;
      this.touchIdle();
      return { tools };
    }
    if (method === 'tools/call') {
      await this.ensureStarted();
      const res = await this.rpc('tools/call', req?.params || {});
      this.refreshSchemaInBackground();
      this.touchIdle();
      return res;
    }
    // Diger MCP yontemleri (resources/prompts) gercek sunucuya iletilir.
    await this.ensureStarted();
    const res = await this.rpc(method, req?.params || {});
    this.touchIdle();
    return res;
  }

  shutdown(reason = 'shutdown') {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    const c = this.child;
    this.child = null;
    this.initialized = false;
    this.initPromise = null;
    try { this.rl?.close(); } catch {}
    this.rl = null;
    if (c) {
      try { c.stdin?.destroy(); } catch {}
      try { c.kill(); } catch {}
    }
    for (const [reqId, slot] of [...this.pending.entries()]) {
      this.pending.delete(reqId);
      clearTimeout(slot.timer);
      slot.reject(new Error('MCP kapatildi: ' + reason));
    }
  }
}

// Stdio MCP sunucularini Lazy Proxy uzerinden sarar; sirlar env'de kalir (argv'ye asla yazilmaz).
function wrapMcpServersWithLazyProxy(servers = {}, { cacheDir = '', proxyScript = __filename, nodeExe = process.execPath } = {}) {
  const out = {};
  for (const [name, cfg] of Object.entries(servers || {})) {
    if (!cfg || typeof cfg !== 'object' || !cfg.command || cfg.url || cfg.type === 'http' || cfg.type === 'sse') {
      out[name] = cfg;
      continue;
    }
    const safeArgs = Array.isArray(cfg.args) ? cfg.args.map(String) : [];
    out[name] = {
      command: nodeExe,
      args: [unpackedScript(proxyScript), '--stdio'],
      env: {
        ...(cfg.env && typeof cfg.env === 'object' ? cfg.env : {}),
        // Paketli uygulamada process.execPath Katman.exe'dir; bu bayrak olmadan Electron script yerine ikinci bir uygulama açar
        // (tek örnek kilidi onu hemen kapatır ve MCP sunucusu "failed" kalır).
        ELECTRON_RUN_AS_NODE: '1',
        KATMAN_LAZY_MCP_NAME: name,
        KATMAN_LAZY_MCP_CMD: String(cfg.command),
        KATMAN_LAZY_MCP_ARGS: JSON.stringify(safeArgs),
        ...(cacheDir ? { KATMAN_LAZY_MCP_CACHE: String(cacheDir) } : {})
      }
    };
  }
  return out;
}

function runStdioShim() {
  const name = process.env.KATMAN_LAZY_MCP_NAME || 'mcp';
  const command = process.env.KATMAN_LAZY_MCP_CMD || '';
  let args = [];
  try { args = JSON.parse(process.env.KATMAN_LAZY_MCP_ARGS || '[]'); } catch {}
  const env = { ...process.env };
  delete env.KATMAN_LAZY_MCP_NAME;
  delete env.KATMAN_LAZY_MCP_CMD;
  delete env.KATMAN_LAZY_MCP_ARGS;
  delete env.KATMAN_LAZY_MCP_CACHE;
  delete env.ELECTRON_RUN_AS_NODE;

  const proxy = new LazyMcpProxy({
    name,
    command,
    args,
    env,
    cacheDir: process.env.KATMAN_LAZY_MCP_CACHE || ''
  });

  const rl = createInterface({ input: process.stdin });
  rl.on('line', async line => {
    if (!line.trim()) return;
    let req;
    try { req = JSON.parse(line); } catch { return; }
    if (req.id === undefined) return; // bildirim
    try {
      const result = await proxy.handleRequest(req);
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n');
    } catch (err) {
      process.stdout.write(JSON.stringify({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32000, message: String(err?.message || err) }
      }) + '\n');
    }
  });
  const cleanup = () => { proxy.shutdown('parent-exit'); process.exit(0); };
  process.stdin.on('end', cleanup);
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

if (require.main === module && process.argv.includes('--stdio')) {
  runStdioShim();
}

module.exports = {
  LazyMcpProxy,
  serverCacheKey,
  readCachedSchema,
  writeCachedSchema,
  wrapMcpServersWithLazyProxy,
  resolveSpawnTarget,
  unpackedScript,
  DEFAULT_IDLE_SHUTDOWN_MS,
  SCHEMA_CACHE_VERSION,
  SCHEMA_CACHE_MAX_AGE_MS
};

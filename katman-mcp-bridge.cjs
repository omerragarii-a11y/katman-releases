'use strict';
// Katman Yerel MCP Koprusu (A4) + Etkilesim Araclari (N5, B5+E8, E6, E13, B9) + Hibrit Ekip Isbirligi:
// - Yalniz 127.0.0.1 uzerinde dinler (dis ag erisimi yok).
// - Oturum/kosu basina kriptografik Bearer bileti + timingSafeEqual dogrulama + TTL.
// - Erisim seviyesine (read / write / full), rol turune ve izinli arac listesine gore filtreleme.
// - Araclar: team_status, room_post, ask_agent, permission_request, ask_decision,
//            team_delegate, team_withdraw, kanban_list, kanban_claim, kanban_update.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { redact } = require('./secrets.cjs');
const dc = require('./decision-cards.cjs');
const { beginTaskTiming, syncTaskTimingToStatus } = require('./task-timing.cjs');

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26']);
const DEFAULT_TICKET_TTL_MS = 2 * 60 * 60 * 1000; // 2 saat
const HYBRID_MEMBER_TOOLS = Object.freeze(['team_status', 'room_post', 'ask_agent']);
const BROWSER_TOOLS = Object.freeze(['browser_open', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_scroll', 'browser_screenshot']);

const HYBRID_LIMITS = Object.freeze({
  maxConsultsPerJob: 2,
  maxConsultsPerRun: 6,
  maxConcurrentConsults: 2,
  maxRoomPostsPerJob: 4,
  maxRoomPostsPerRun: 12,
  maxQuestionChars: 1200,
  maxReplyChars: 2000,
  maxRoomPostChars: 600,
  maxStatusChars: 4000,
  maxFileListItems: 20,
  maxRoomMessagesPerTask: 40,
  maxRoomMessagesGlobal: 600
});

const TOOL_CATALOG = {
  team_status: {
    name: 'team_status',
    description: 'Read current team run status: active/completed jobs, planned/reserved/observed files (informational; workspaceGuard enforces conflicts), and recent room notes for this run.',
    minAccess: 'read',
    teamOnly: true,
    inputSchema: { type: 'object', properties: {} }
  },
  ask_decision: {
    name: 'ask_decision',
    description: 'Create a structured Katman decision card (K-xxxx) with mandatory recommendation and rationale.',
    minAccess: 'read',
    inputSchema: {
      type: 'object',
      required: ['title', 'type', 'recommendation', 'rationale'],
      properties: {
        title: { type: 'string' },
        type: { type: 'string', enum: dc.DECISION_TYPES },
        options: { type: 'array', items: { type: 'string' } },
        recommendation: { type: 'string' },
        rationale: { type: 'string' },
        irreversible: { type: 'boolean' },
        deadlineMs: { type: 'number' },
        expiryPolicy: { type: 'string', enum: dc.EXPIRY_POLICIES }
      }
    }
  },
  permission_request: {
    name: 'permission_request',
    description: 'Request interactive user approval for a sensitive tool, guardrail, or MCP trust prompt (P-xxxx).',
    minAccess: 'write',
    inputSchema: {
      type: 'object',
      required: ['toolName', 'summary'],
      properties: {
        kind: { type: 'string', enum: ['tool', 'guardrail', 'mcp_trust', 'elicitation'] },
        toolName: { type: 'string' },
        serverName: { type: 'string' },
        summary: { type: 'string' },
        detail: { type: 'string' },
        riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
        reversible: { type: 'boolean' }
      }
    }
  },
  kanban_list: {
    name: 'kanban_list',
    description: 'List Kanban tasks in the current Katman project.',
    minAccess: 'read',
    inputSchema: { type: 'object', properties: { status: { type: 'string' } } }
  },
  kanban_claim: {
    name: 'kanban_claim',
    description: 'Claim a Kanban task card for the current agent/member.',
    minAccess: 'write',
    inputSchema: { type: 'object', required: ['taskId'], properties: { taskId: { type: 'string' } } }
  },
  kanban_update: {
    name: 'kanban_update',
    description: 'Update a Kanban task status or DoD checklist item.',
    minAccess: 'write',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string', enum: ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'] },
        dodText: { type: 'string' },
        dodDone: { type: 'boolean' },
        note: { type: 'string' }
      }
    }
  },
  team_delegate: {
    name: 'team_delegate',
    description: 'Dynamically delegate a new job to a team member mid-run (team leader only).',
    minAccess: 'write',
    leadOnly: true,
    inputSchema: {
      type: 'object',
      required: ['agentId', 'task'],
      properties: {
        jobId: { type: 'string' },
        agentId: { type: 'string' },
        task: { type: 'string' },
        after: { type: 'array', items: { type: 'string' } }
      }
    }
  },
  team_withdraw: {
    name: 'team_withdraw',
    description: 'Withdraw an unstarted team job mid-run (team leader only).',
    minAccess: 'write',
    leadOnly: true,
    inputSchema: {
      type: 'object',
      required: ['jobId'],
      properties: { jobId: { type: 'string' }, reason: { type: 'string' } }
    }
  },
  room_post: {
    name: 'room_post',
    description: 'Post a scoped team room finding/warning (data-only) with severity (info|warning|critical) and optional @mention.',
    minAccess: 'read',
    teamOnly: true,
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string' },
        severity: { type: 'string', enum: ['info', 'warning', 'critical'] },
        mentionAgentId: { type: 'string' }
      }
    }
  },
  ask_agent: {
    name: 'ask_agent',
    description: 'Consult the team leader or a teammate on a scoped technical question (read-only, max 2 per job).',
    minAccess: 'read',
    inputSchema: {
      type: 'object',
      required: ['targetAgentId', 'question'],
      properties: { targetAgentId: { type: 'string' }, question: { type: 'string' } }
    }
  },
  browser_open: {
    name: 'browser_open',
    description: 'Open or navigate Katman embedded browser (shared persistent login session) to a URL or search query.',
    minAccess: 'read',
    browserOnly: true,
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        url: { type: 'string', description: 'URL (e.g. https://..., localhost:3000) or search text' },
        newTab: { type: 'boolean', description: 'Open in a new tab instead of active tab' }
      }
    }
  },
  browser_snapshot: {
    name: 'browser_snapshot',
    description: 'Read token-budgeted interactive elements (@e1, @e2...) and trimmed visible text from the active Katman browser tab.',
    minAccess: 'read',
    browserOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        maxTokens: { type: 'number', description: 'Optional lower token cap (respects user maxSnapshotTokens)' }
      }
    }
  },
  browser_click: {
    name: 'browser_click',
    description: 'Click an element in the active Katman browser tab by @eN ref from browser_snapshot or CSS selector.',
    minAccess: 'read',
    browserOnly: true,
    inputSchema: {
      type: 'object',
      required: ['target'],
      properties: { target: { type: 'string', description: 'Element ref (e.g. @e3) or CSS selector' } }
    }
  },
  browser_type: {
    name: 'browser_type',
    description: 'Type text into an input/textarea in the active Katman browser tab by @eN ref or CSS selector.',
    minAccess: 'read',
    browserOnly: true,
    inputSchema: {
      type: 'object',
      required: ['target', 'text'],
      properties: {
        target: { type: 'string', description: 'Element ref (e.g. @e2) or CSS selector' },
        text: { type: 'string' },
        submit: { type: 'boolean', description: 'Press Enter / submit form after typing' }
      }
    }
  },
  browser_scroll: {
    name: 'browser_scroll',
    description: 'Scroll the active Katman browser tab (up, down, top, bottom).',
    minAccess: 'read',
    browserOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] },
        amount: { type: 'number', description: 'Pixels to scroll (default 600)' }
      }
    }
  },
  browser_screenshot: {
    name: 'browser_screenshot',
    description: 'Capture a compressed screenshot of the active Katman browser tab and attach it to the chat turn.',
    minAccess: 'read',
    browserOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string', description: 'Optional short caption for the screenshot' }
      }
    }
  }
};

const ACCESS_RANK = { read: 1, write: 2, full: 3 };

function allowedToolsFor(ctx = {}) {
  const rank = ACCESS_RANK[ctx.access] || 1;
  const allowSet = Array.isArray(ctx.allowedTools) && ctx.allowedTools.length ? new Set(ctx.allowedTools) : null;
  const out = [];
  for (const def of Object.values(TOOL_CATALOG)) {
    if (allowSet && !allowSet.has(def.name)) continue;
    if (def.browserOnly && !ctx.browserEnabled && !(allowSet && allowSet.has(def.name))) continue;
    if ((ACCESS_RANK[def.minAccess] || 1) > rank) continue;
    if (def.leadOnly && !ctx.isLead) continue;
    if (def.teamOnly && !ctx.teamId) continue;
    out.push({ name: def.name, description: def.description, inputSchema: def.inputSchema });
  }
  return out;
}

function safeTokenEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (!ba.length || ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

// Ozel not / gizli bilgi sizintisi temizleyici (B9)
function sanitizeConsultationText(text, maxChars = 4000) {
  return redact(String(text || ''))
    .replace(/\[PRIVATE[\s\S]*?\[\/PRIVATE\]/gi, '[özel not gizlendi]')
    .trim()
    .slice(0, maxChars);
}

function createEmptyCollabUsage() {
  return {
    consultsByJob: {},
    totalConsults: 0,
    roomPostsByJob: {},
    totalRoomPosts: 0,
    waveChecks: 0,
    consultSeq: 0
  };
}

function ensureCollabUsage(target) {
  if (!target || typeof target !== 'object') return createEmptyCollabUsage();
  target.consultsByJob ||= {};
  target.roomPostsByJob ||= {};
  target.totalConsults = Number(target.totalConsults) || 0;
  target.totalRoomPosts = Number(target.totalRoomPosts) || 0;
  target.waveChecks = Number(target.waveChecks) || 0;
  target.consultSeq = Number(target.consultSeq) || 0;
  return target;
}

function pruneRoomMessages(list, activeTaskIds = new Set()) {
  if (!Array.isArray(list)) return [];
  const perTask = new Map();
  const kept = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (!m) continue;
    const tid = m.taskId || '';
    const cnt = perTask.get(tid) || 0;
    if (cnt >= HYBRID_LIMITS.maxRoomMessagesPerTask) continue;
    perTask.set(tid, cnt + 1);
    kept.push(m);
  }
  kept.reverse();
  if (kept.length <= HYBRID_LIMITS.maxRoomMessagesGlobal) return kept;
  // Aktif calisan gorevlerin notlarini her zaman koru; fazlaligi eski bitmis gorevlerden kes.
  const active = [];
  const inactive = [];
  for (const m of kept) {
    if (activeTaskIds.has(m.taskId)) active.push(m);
    else inactive.push(m);
  }
  const budgetForInactive = Math.max(0, HYBRID_LIMITS.maxRoomMessagesGlobal - active.length);
  const trimmedInactive = budgetForInactive > 0 ? inactive.slice(-budgetForInactive) : [];
  return [...trimmedInactive, ...active].sort((a, b) => (a.time || 0) - (b.time || 0));
}

class KatmanMcpBridge {
  constructor({
    getState = () => ({ tasks: [], agents: [], teams: [], decisionCards: [], permissionCards: [], roomMessages: [] }),
    getRunContext = null,
    onChanged = () => {},
    onSave = () => {},
    onDelegate = null,
    onWithdraw = null,
    onConsultAgent = null,
    onRoomPost = null,
    onConsultEvent = null,
    onKanbanExternalDone = null,
    getBrowser = null,
    onBrowserScreenshot = null,
    runtimeFile = ''
  } = {}) {
    this.getState = getState;
    this.getRunContext = getRunContext;
    this.onChanged = onChanged;
    this.onSave = onSave;
    this.onDelegate = onDelegate;
    this.onWithdraw = onWithdraw;
    this.onConsultAgent = onConsultAgent;
    this.onRoomPost = onRoomPost;
    this.onConsultEvent = onConsultEvent;
    this.onKanbanExternalDone = onKanbanExternalDone;
    this.getBrowser = getBrowser;
    this.onBrowserScreenshot = onBrowserScreenshot;
    this.runtimeFile = String(runtimeFile || '');
    this.externalSecret = randomBytes(24).toString('hex');

    this.tickets = new Map();
    this.sessionAllowlist = new Map(); // sessionKey -> Set(toolName)
    this.activeConsultsByRun = new Map(); // runId -> count
    this.server = null;
    this.port = 0;
  }

  get url() {
    return this.port ? `http://127.0.0.1:${this.port}/mcp` : '';
  }

  issueTicket({
    sessionKey = '',
    mode = 'normal',
    access = 'write',
    project = '',
    agentId = '',
    teamId = '',
    taskId = '',
    runId = '',
    jobId = '',
    isLead = false,
    browserEnabled = false,
    allowedTools = null,
    ttlMs = DEFAULT_TICKET_TTL_MS
  } = {}) {
    this.sweepExpired();
    const token = randomBytes(24).toString('hex');
    const now = Date.now();
    const ttl = Math.max(1000, Number(ttlMs) || DEFAULT_TICKET_TTL_MS);
    const ctx = {
      token,
      sessionKey: String(sessionKey || '').slice(0, 120),
      mode: String(mode || 'normal'),
      access: ACCESS_RANK[access] ? access : 'read',
      browserEnabled: Boolean(browserEnabled),
      project: String(project || '').slice(0, 500),
      agentId: String(agentId || '').slice(0, 80),
      teamId: String(teamId || '').slice(0, 80),
      taskId: String(taskId || '').slice(0, 80),
      runId: String(runId || '').slice(0, 80),
      jobId: String(jobId || '').slice(0, 80),
      isLead: Boolean(isLead),
      allowedTools: Array.isArray(allowedTools) ? [...allowedTools] : null,
      issuedAt: now,
      ttlMs: ttl,
      expiresAt: now + ttl
    };
    this.tickets.set(token, ctx);
    return ctx;
  }

  // İş başlangıcı/bitişi bileti kayan TTL ile tazeler: uzun ekip koşusunda bilet ortada düşmez.
  // Süresi dolmuş bilet diriltilmez; koşu bitince revokeRun yine hepsini siler.
  setActiveJob(token, jobId, now = Date.now()) {
    const ctx = this.tickets.get(token);
    if (!ctx) return;
    if (ctx.expiresAt && ctx.expiresAt <= now) {
      this.tickets.delete(token);
      return;
    }
    ctx.jobId = String(jobId || '').slice(0, 80);
    if (ctx.ttlMs) ctx.expiresAt = now + ctx.ttlMs;
  }

  revokeTicket(token) {
    this.tickets.delete(token);
  }

  revokeRun(runId) {
    if (!runId) return;
    for (const [tok, ctx] of this.tickets.entries()) {
      if (ctx.runId === runId) this.tickets.delete(tok);
    }
    this.activeConsultsByRun.delete(runId);
  }

  sweepExpired(now = Date.now()) {
    for (const [tok, ctx] of this.tickets.entries()) {
      if (ctx.expiresAt && ctx.expiresAt <= now) this.tickets.delete(tok);
    }
  }

  authenticate(authHeader) {
    const m = /^Bearer\s+([a-f0-9]{16,128})$/i.exec(String(authHeader || '').trim());
    if (!m) return null;
    const raw = m[1];
    const now = Date.now();
    for (const [tok, ctx] of this.tickets.entries()) {
      if (safeTokenEqual(tok, raw)) {
        if (ctx.expiresAt && ctx.expiresAt <= now) {
          this.tickets.delete(tok);
          return null;
        }
        // Tarayıcı biletleri kullanıldıkça canlı kalır: tek bir uzun turda da jeton ortada düşmez.
        if (ctx.mode === 'browser' && ctx.ttlMs) ctx.expiresAt = now + ctx.ttlMs;
        return ctx;
      }
    }
    return null;
  }

  authenticateExternalSecret(authHeader) {
    const m = /^Bearer\s+([a-f0-9]{16,128})$/i.exec(String(authHeader || '').trim());
    if (!m) return false;
    return safeTokenEqual(this.externalSecret, m[1]);
  }

  writeRuntimeInfo() {
    if (!this.runtimeFile || !this.port) return;
    try {
      fs.mkdirSync(path.dirname(this.runtimeFile), { recursive: true });
      const payload = JSON.stringify({
        host: '127.0.0.1',
        port: this.port,
        secret: this.externalSecret,
        pid: process.pid,
        updatedAt: Date.now()
      });
      fs.writeFileSync(this.runtimeFile, payload, { encoding: 'utf8', mode: 0o600 });
    } catch { }
  }

  clearRuntimeInfo() {
    if (!this.runtimeFile) return;
    try {
      if (fs.existsSync(this.runtimeFile)) {
        const cur = JSON.parse(fs.readFileSync(this.runtimeFile, 'utf8'));
        if (!cur?.pid || cur.pid === process.pid) fs.unlinkSync(this.runtimeFile);
      }
    } catch { }
  }

  completeExternalTask({ taskId = '', status = 'Bitti', note = '', source = 'mcp' } = {}) {
    const s = this.getState();
    const rawId = String(taskId || '').trim();
    if (!rawId) throw Error('taskId gerekli.');
    const allowedStatuses = ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'];
    const nextStatus = allowedStatuses.includes(status) ? status : 'Bitti';
    const tasks = Array.isArray(s?.tasks) ? s.tasks : [];
    const task = tasks.find(x => x.id === rawId)
      || (rawId.length >= 6 ? tasks.find(x => String(x.id || '').startsWith(rawId)) : null);
    if (!task) throw Error('Kanban kartı bulunamadı: ' + rawId);
    const prevStatus = task.status;
    syncTaskTimingToStatus(task, nextStatus);
    task.status = nextStatus;
    if (task.externalRun && typeof task.externalRun === 'object') {
      task.externalRun.completedAt = Date.now();
      task.externalRun.completedBy = String(source || 'mcp').slice(0, 40);
    }
    const cleanNote = sanitizeConsultationText(note || '', 500);
    if (cleanNote) {
      task.notes ||= [];
      task.notes.push({ by: String(source || 'mcp'), text: cleanNote, time: Date.now() });
    }
    this.onSave();
    this.onChanged();
    try { this.onKanbanExternalDone?.({ task, prevStatus, status: nextStatus, source }); } catch { }
    return {
      ok: true,
      taskId: task.id,
      title: task.title || '',
      prevStatus,
      status: task.status
    };
  }

  async start() {
    if (this.server) return { host: '127.0.0.1', port: this.port, url: this.url };
    this.server = http.createServer(async (req, res) => {
      if (req.url === '/kanban-done') {
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        if (!this.authenticateExternalSecret(req.headers.authorization)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Yetkisiz yerel köprü anahtarı.' }));
          return;
        }
        let body = '';
        req.on('data', chunk => {
          body += chunk;
          if (body.length > 64 * 1024) req.destroy();
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(body || '{}');
            const out = this.completeExternalTask({
              taskId: payload.taskId,
              status: payload.status || 'Bitti',
              note: payload.note || '',
              source: payload.source || 'mcp'
            });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(out));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }));
          }
        });
        return;
      }
      if (req.url !== '/mcp') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }
      if (req.method === 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST, DELETE' });
        res.end(JSON.stringify({ error: 'Method not allowed; use POST or DELETE.' }));
        return;
      }
      if (req.method === 'DELETE') {
        const ctx = this.authenticate(req.headers.authorization);
        if (!ctx) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Yetkisiz oturum bileti.' } }));
          return;
        }
        // Istemci oturumu kapatti: gecici oturum izin onbellegini temizle (bilet kosu sonunda iptal edilir).
        if (ctx.sessionKey) this.sessionAllowlist.delete(ctx.sessionKey);
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST, DELETE' });
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }
      const ctx = this.authenticate(req.headers.authorization);
      if (!ctx) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Yetkisiz oturum bileti.' } }));
        return;
      }
      let body = '';
      req.on('data', chunk => {
        body += chunk;
        if (body.length > 2 * 1024 * 1024) req.destroy();
      });
      req.on('end', async () => {
        let msg;
        try { msg = JSON.parse(body || '{}'); } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Gecersiz JSON.' } }));
          return;
        }
        const method = String(msg?.method || '');
        if (method.startsWith('notifications/')) {
          res.writeHead(202);
          res.end();
          return;
        }
        try {
          const result = await this.handleRpc(ctx, msg);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id ?? null, result }));
        } catch (err) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32000, message: String(err?.message || err) } }));
        }
      });
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        this.writeRuntimeInfo();
        resolve();
      });
    });
    return { host: '127.0.0.1', port: this.port, url: this.url };
  }

  async stop() {
    this.tickets.clear();
    this.activeConsultsByRun.clear();
    this.clearRuntimeInfo();
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.port = 0;
    await new Promise(r => srv.close(() => r()));
  }

  async handleRpc(ctx, msg) {
    const method = String(msg?.method || '');
    if (method === 'initialize') {
      const reqVer = String(msg?.params?.protocolVersion || '');
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(reqVer) ? reqVer : '2024-11-05';
      return {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'katman-local-mcp-bridge', version: '1.1.0' }
      };
    }
    if (method === 'ping') return {};
    if (method === 'tools/list') {
      return { tools: allowedToolsFor(ctx) };
    }
    if (method === 'tools/call') {
      const name = String(msg?.params?.name || '');
      const args = msg?.params?.arguments || {};
      const allowed = allowedToolsFor(ctx);
      if (!allowed.some(t => t.name === name)) {
        throw Error(`Erişim reddedildi: "${name}" aracı bu oturum yetkisinde (${ctx.access}) kapalı.`);
      }
      try {
        const data = await this.callTool(ctx, name, args);
        if (data && Array.isArray(data.__mcpContent)) {
          return { content: data.__mcpContent, structuredContent: data.meta || {} };
        }
        return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
      } catch (toolErr) {
        // MCP standardi: arac/kota/kapsam hatalari modelin okuyabilmesi icin isError:true olarak doner.
        const message = String(toolErr?.message || toolErr);
        return { content: [{ type: 'text', text: message }], isError: true };
      }
    }
    throw Error('Desteklenmeyen MCP yöntemi: ' + method);
  }

  resolveActiveRun(ctx, s) {
    if (!ctx.runId) return null;
    if (ctx.project && s?.project && ctx.project !== s.project) {
      throw Error('Proje değiştiği için bu ekip koşusu bileti artık geçersiz.');
    }
    if (typeof this.getRunContext === 'function') {
      const info = this.getRunContext(ctx);
      if (!info || info.runId !== ctx.runId) {
        throw Error('Bu ekip koşusu artık aktif değil (tamamlanmış, iptal edilmiş veya yeniden başlatılmış).');
      }
      return info;
    }
    return null;
  }

  async callTool(ctx, name, args) {
    const s = this.getState();

    if (name === 'team_status') {
      const runInfo = this.resolveActiveRun(ctx, s);
      const team = (s.teams || []).find(t => t.id === ctx.teamId) || null;
      const agentsById = new Map((s.agents || []).map(a => [a.id, a]));
      const roster = (team?.members || []).map(id => {
        const a = agentsById.get(id);
        if (!a) return null;
        return {
          id: a.id,
          name: a.name,
          isLead: team.lead === a.id,
          busy: Boolean(runInfo?.busyAgents?.has?.(a.id))
        };
      }).filter(Boolean);

      const roomNotes = (s.roomMessages || [])
        .filter(m => m && m.taskId === ctx.taskId && (!ctx.runId || m.runId === ctx.runId) && (!ctx.project || !m.project || m.project === ctx.project))
        .slice(-10)
        .map(m => ({
          id: m.id,
          from: agentsById.get(m.fromAgent)?.name || m.fromAgent,
          fromAgentId: m.fromAgent,
          jobId: m.jobId || '',
          severity: m.severity || 'info',
          text: sanitizeConsultationText(m.text, 240),
          time: m.time || 0
        }));

      const capFiles = arr => [...new Set((Array.isArray(arr) ? arr : []).filter(Boolean).map(String))].slice(0, HYBRID_LIMITS.maxFileListItems);
      const payload = {
        ok: true,
        runId: ctx.runId || '',
        taskId: ctx.taskId || '',
        note: 'Dosya listeleri bilgi amaçlıdır; dosya çakışma kararında yetkili merci workspaceGuard denetimidir.',
        roster,
        jobs: (runInfo?.jobs || []).slice(0, 30),
        files: {
          plannedFiles: capFiles(runInfo?.plannedFiles),
          reservedFiles: capFiles(runInfo?.reservedFiles),
          observedChangedFiles: capFiles(runInfo?.observedChangedFiles)
        },
        roomNotes
      };
      // 4000 karakter ust siniri: asarsa once oda notlarini, sonra dosya listelerini kirp.
      let serialized = JSON.stringify(payload);
      if (serialized.length > HYBRID_LIMITS.maxStatusChars) {
        payload.roomNotes = payload.roomNotes.slice(-4);
        payload.files.plannedFiles = payload.files.plannedFiles.slice(0, 10);
        payload.files.reservedFiles = payload.files.reservedFiles.slice(0, 10);
        payload.files.observedChangedFiles = payload.files.observedChangedFiles.slice(0, 10);
        serialized = JSON.stringify(payload);
        if (serialized.length > HYBRID_LIMITS.maxStatusChars) {
          payload.roomNotes = payload.roomNotes.slice(-2);
          payload.jobs = payload.jobs.slice(0, 15);
        }
      }
      return payload;
    }

    if (name === 'ask_decision') {
      s.decisionCards ||= [];
      const card = dc.createDecisionCard({
        ...args,
        taskId: ctx.taskId,
        agentId: ctx.agentId,
        teamId: ctx.teamId
      }, s.decisionCards);
      s.decisionCards.push(card);
      this.onSave();
      this.onChanged();
      return { ok: true, card };
    }

    if (name === 'permission_request') {
      const allowSet = this.sessionAllowlist.get(ctx.sessionKey);
      if (allowSet?.has(String(args.toolName || ''))) {
        return { ok: true, approved: true, cached: true, decision: 'approved_session' };
      }
      s.permissionCards ||= [];
      const card = dc.createPermissionCard({
        ...args,
        sessionKey: ctx.sessionKey,
        agentId: ctx.agentId
      }, s.permissionCards);
      s.permissionCards.push(card);
      this.onSave();
      this.onChanged();
      return { ok: true, pending: true, card };
    }

    if (name === 'kanban_list') {
      const status = String(args.status || '').trim();
      const tasks = (s.tasks || [])
        .filter(t => !status || t.status === status)
        .slice(0, 60)
        .map(t => ({ id: t.id, title: t.title, status: t.status, target: t.target, ownerAgent: t.ownerAgent || '', dod: t.dod || [] }));
      return { ok: true, tasks };
    }

    if (name === 'kanban_claim') {
      const t = (s.tasks || []).find(x => x.id === String(args.taskId || ''));
      if (!t) throw Error('Kanban kartı bulunamadı.');
      if (t.ownerAgent && t.ownerAgent !== ctx.agentId) {
        throw Error('Bu kart zaten başka bir üye tarafından sahiplenilmiş.');
      }
      t.ownerAgent = ctx.agentId || 'agent';
      if (t.status === 'Yapılacak') { beginTaskTiming(t); t.status = 'Yapılıyor'; }
      this.onSave();
      this.onChanged();
      return { ok: true, taskId: t.id, ownerAgent: t.ownerAgent, status: t.status };
    }

    if (name === 'kanban_update') {
      const t = (s.tasks || []).find(x => x.id === String(args.taskId || ''));
      if (!t) throw Error('Kanban kartı bulunamadı.');
      if (args.status && ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'].includes(args.status)) {
        if (args.status !== t.status) syncTaskTimingToStatus(t, args.status);
        t.status = args.status;
      }
      if (args.dodText) {
        t.dod ||= [];
        const existing = t.dod.find(x => x.text === String(args.dodText));
        if (existing) existing.done = Boolean(args.dodDone);
        else t.dod.push({ text: String(args.dodText).slice(0, 200), done: Boolean(args.dodDone) });
      }
      if (args.note) {
        t.notes ||= [];
        t.notes.push({ by: ctx.agentId || 'agent', text: String(args.note).slice(0, 600), time: Date.now() });
      }
      this.onSave();
      this.onChanged();
      return { ok: true, taskId: t.id, status: t.status, dod: t.dod || [] };
    }

    if (name === 'team_delegate') {
      if (!this.onDelegate) throw Error('Dinamik delegasyon işleyicisi bağlı değil.');
      return await this.onDelegate(ctx, {
        jobId: String(args.jobId || '').slice(0, 40),
        agentId: String(args.agentId || '').slice(0, 80),
        task: String(args.task || '').slice(0, 4000),
        after: Array.isArray(args.after) ? args.after.map(String).slice(0, 20) : []
      });
    }

    if (name === 'team_withdraw') {
      if (!this.onWithdraw) throw Error('Dinamik geri çekme işleyicisi bağlı değil.');
      return await this.onWithdraw(ctx, {
        jobId: String(args.jobId || '').slice(0, 40),
        reason: String(args.reason || '').slice(0, 400),
        onDependents: String(args.onDependents || 'reject').slice(0, 20)
      });
    }

    if (name === 'room_post') {
      const runInfo = this.resolveActiveRun(ctx, s);
      const cleanText = sanitizeConsultationText(args.text, HYBRID_LIMITS.maxRoomPostChars);
      if (!cleanText) throw Error('Oda notu boş olamaz.');
      const severity = ['info', 'warning', 'critical'].includes(args.severity) ? args.severity : 'info';
      const usage = runInfo?.collabUsage ? ensureCollabUsage(runInfo.collabUsage) : null;
      const jobKey = ctx.jobId || ctx.agentId || 'default';
      if (usage) {
        const jobCount = Number(usage.roomPostsByJob[jobKey]) || 0;
        if (jobCount >= HYBRID_LIMITS.maxRoomPostsPerJob) {
          throw Error(`Bu iş için oda notu kotası doldu (en fazla ${HYBRID_LIMITS.maxRoomPostsPerJob}).`);
        }
        if (usage.totalRoomPosts >= HYBRID_LIMITS.maxRoomPostsPerRun) {
          throw Error(`Bu ekip koşusu için toplam oda notu kotası doldu (en fazla ${HYBRID_LIMITS.maxRoomPostsPerRun}).`);
        }
        usage.roomPostsByJob[jobKey] = jobCount + 1;
        usage.totalRoomPosts += 1;
        runInfo?.onUsageChanged?.();
      }
      s.roomMessages ||= [];
      const entry = {
        id: 'rm-' + randomBytes(6).toString('hex'),
        project: ctx.project || s.project || '',
        teamId: ctx.teamId,
        taskId: ctx.taskId,
        runId: ctx.runId || '',
        jobId: ctx.jobId || '',
        fromAgent: ctx.agentId,
        severity,
        mentionAgentId: String(args.mentionAgentId || '').slice(0, 80),
        text: cleanText,
        time: Date.now()
      };
      s.roomMessages.push(entry);
      s.roomMessages = pruneRoomMessages(s.roomMessages, runInfo?.activeTaskIds || new Set(ctx.taskId ? [ctx.taskId] : []));
      try { this.onRoomPost?.(ctx, entry, runInfo); } catch { }
      this.onSave();
      this.onChanged();
      return { ok: true, message: entry };
    }

    if (name === 'ask_agent') {
      const runInfo = this.resolveActiveRun(ctx, s);
      const targetId = String(args.targetAgentId || '').slice(0, 80);
      if (targetId === ctx.agentId) throw Error('Ajan kendisine danışamaz.');
      const target = (s.agents || []).find(a => a.id === targetId && a.enabled);
      if (!target) throw Error('Danışılacak hedef ajan bulunamadı veya kapalı.');
      if (ctx.teamId) {
        const team = (s.teams || []).find(t => t.id === ctx.teamId);
        if (!team || !team.members.includes(targetId) || (team.paused || []).includes(targetId)) {
          throw Error('Yalnızca aynı takımdaki etkin bir üyeye veya lidere danışabilirsin.');
        }
      }
      const cleanQuestion = sanitizeConsultationText(args.question, HYBRID_LIMITS.maxQuestionChars);
      if (!cleanQuestion) throw Error('Danışma sorusu boş olamaz.');

      // Hedef ajan mesgulse kotadan dusmeden hizli reddet.
      if (runInfo?.isTargetBusy?.(targetId)) {
        throw Error(`${target.name} şu an başka bir iş yürütüyor; lidere danışabilir veya room_post ile not bırakabilirsin.`);
      }

      const usage = runInfo?.collabUsage ? ensureCollabUsage(runInfo.collabUsage) : null;
      const jobKey = ctx.jobId || ctx.agentId || 'default';
      const runKey = ctx.runId || ctx.taskId || 'global';
      const inFlight = this.activeConsultsByRun.get(runKey) || 0;
      if (ctx.runId && inFlight >= HYBRID_LIMITS.maxConcurrentConsults) {
        throw Error(`Aynı anda en fazla ${HYBRID_LIMITS.maxConcurrentConsults} danışma çalışabilir; biraz sonra tekrar dene.`);
      }
      if (usage) {
        const jobCount = Number(usage.consultsByJob[jobKey]) || 0;
        if (jobCount >= HYBRID_LIMITS.maxConsultsPerJob) {
          throw Error(`Bu iş için danışma kotası doldu (en fazla ${HYBRID_LIMITS.maxConsultsPerJob}).`);
        }
        if (usage.totalConsults >= HYBRID_LIMITS.maxConsultsPerRun) {
          throw Error(`Bu ekip koşusu için toplam danışma kotası doldu (en fazla ${HYBRID_LIMITS.maxConsultsPerRun}).`);
        }
        usage.consultsByJob[jobKey] = jobCount + 1;
        usage.totalConsults += 1;
        usage.consultSeq += 1;
        runInfo?.onUsageChanged?.();
      }

      const consultId = `consult-${String(ctx.runId || ctx.taskId || 'run').slice(0, 8)}-${usage ? usage.consultSeq : randomBytes(3).toString('hex')}`;
      this.activeConsultsByRun.set(runKey, inFlight + 1);
      try {
        if (this.onConsultAgent) {
          const reply = await this.onConsultAgent({ ...ctx, consultId }, target, cleanQuestion, runInfo);
          const text = typeof reply === 'string' ? reply : String(reply?.text || '');
          return {
            ok: true,
            consultId,
            from: target.id,
            name: target.name,
            reply: sanitizeConsultationText(text, HYBRID_LIMITS.maxReplyChars)
          };
        }
        return { ok: true, consultId, from: target.id, name: target.name, queued: true, question: cleanQuestion };
      } finally {
        const cur = (this.activeConsultsByRun.get(runKey) || 1) - 1;
        if (cur <= 0) this.activeConsultsByRun.delete(runKey);
        else this.activeConsultsByRun.set(runKey, cur);
      }
    }

    if (BROWSER_TOOLS.includes(name)) {
      const browser = typeof this.getBrowser === 'function' ? this.getBrowser() : null;
      if (!browser) throw Error('Katman gömülü tarayıcı şu an hazır değil.');
      const bState = s?.browser || browser.getState?.()?.browser;
      if (bState?.settings?.agentEnabled === false) {
        throw Error('Kullanıcı tarayıcı ayarlarında ajan erişimini kapattı.');
      }
      if (name === 'browser_open') {
        const res = await browser.navigate(String(args.url || ''), {
          newTab: Boolean(args.newTab),
          waitForLoad: true,
          fromAgent: true
        });
        return { ok: true, ...res };
      }
      if (name === 'browser_snapshot') {
        const snap = await browser.getDomSnapshot({ maxTokens: args.maxTokens });
        return { ok: true, ...snap };
      }
      if (name === 'browser_click') {
        return await browser.clickElement(String(args.target || ''));
      }
      if (name === 'browser_type') {
        return await browser.typeElement(String(args.target || ''), String(args.text || ''), { submit: Boolean(args.submit) });
      }
      if (name === 'browser_scroll') {
        return await browser.scrollPage(String(args.direction || 'down'), Number(args.amount) || 600);
      }
      if (name === 'browser_screenshot') {
        const shot = await browser.captureScreenshot({ saveToAttach: true, format: 'jpeg', quality: 80 });
        if (typeof this.onBrowserScreenshot === 'function') {
          try { this.onBrowserScreenshot(ctx, shot, String(args.note || '').slice(0, 200)); } catch { }
        }
        const meta = {
          ok: true,
          url: shot.url,
          title: shot.title,
          width: shot.width,
          height: shot.height,
          path: shot.file?.path || '',
          name: shot.file?.name || shot.fileName
        };
        return {
          meta,
          __mcpContent: [
            { type: 'text', text: JSON.stringify(meta) },
            { type: 'image', data: shot.base64, mimeType: shot.mimeType }
          ]
        };
      }
    }

    throw Error('Bilinmeyen araç: ' + name);
  }

  // Normal sohbet, bireysel ajan ve hibritsiz ekip turları için tarayıcı bileti.
  // Dönüş engine.invocation'ın beklediği katmanMcp biçimindedir ({url, token, ...}); url yoksa motor sunucuyu hiç bağlamaz.
  // Aynı oturum (sessionKey + yetki + proje + araç seti) için bilet yeniden kullanılır ve süresi kaydırılır:
  // sıcak (havuzlanmış) CLI süreci açılışta aldığı jetonu tutar, her turda yeni jeton üretmek onu bayat bırakırdı.
  issueBrowserTicket({ sessionKey = '', access = 'write', project = '', taskId = '', extraTools = [], tmpDir = '' } = {}) {
    if (!this.port || !this.url) return null;
    const allowedTools = [...new Set([...BROWSER_TOOLS, ...(Array.isArray(extraTools) ? extraTools : [])])].sort();
    const wantAccess = ACCESS_RANK[access] ? access : 'read';
    const key = String(sessionKey || '').slice(0, 120);
    const proj = String(project || '').slice(0, 500);
    const now = Date.now();
    this.sweepExpired(now);
    let ctx = null;
    if (key) {
      for (const c of this.tickets.values()) {
        if (c.mode === 'browser' && c.sessionKey === key && c.access === wantAccess && c.project === proj &&
          JSON.stringify(c.allowedTools || []) === JSON.stringify(allowedTools)) { ctx = c; break; }
      }
    }
    if (ctx) {
      ctx.taskId = String(taskId || '').slice(0, 80);
      ctx.expiresAt = now + ctx.ttlMs;
    } else {
      ctx = this.issueTicket({ sessionKey: key, mode: 'browser', access: wantAccess, project: proj, taskId, browserEnabled: true, allowedTools });
    }
    return { url: this.url, token: ctx.token, tmpDir: String(tmpDir || ''), sessionKey: ctx.sessionKey, access: ctx.access, browser: true };
  }

  revokeSession(sessionKey) {
    const key = String(sessionKey || '');
    if (!key) return;
    for (const [tok, ctx] of this.tickets.entries()) {
      if (ctx.mode === 'browser' && ctx.sessionKey === key) this.tickets.delete(tok);
    }
  }

  recordSessionApproval(sessionKey, toolName) {
    if (!sessionKey || !toolName) return;
    if (!this.sessionAllowlist.has(sessionKey)) this.sessionAllowlist.set(sessionKey, new Set());
    this.sessionAllowlist.get(sessionKey).add(String(toolName));
  }
}

module.exports = {
  KatmanMcpBridge,
  TOOL_CATALOG,
  HYBRID_MEMBER_TOOLS,
  BROWSER_TOOLS,
  HYBRID_LIMITS,
  DEFAULT_TICKET_TTL_MS,
  allowedToolsFor,
  sanitizeConsultationText,
  createEmptyCollabUsage,
  ensureCollabUsage,
  pruneRoomMessages
};

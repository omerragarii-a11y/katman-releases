'use strict';
// Katman Yerel MCP Koprusu (A4) + Etkilesim Araclari (N5, B5+E8, E6, E13, B9):
// - Yalniz 127.0.0.1 uzerinde dinler (dis ag erisimi yok).
// - Oturum basina kriptografik Bearer bileti + timingSafeEqual dogrulama.
// - Erisim seviyesine (read / write / full) ve rol turune (lead / member / solo) gore arac filtreleme.
// - Araclar: permission_request, ask_decision, team_delegate, team_withdraw, room_post, kanban_list, kanban_claim, kanban_update, ask_agent.

const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { redact } = require('./secrets.cjs');
const dc = require('./decision-cards.cjs');

const TOOL_CATALOG = {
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
    description: 'Post a scoped team room message with optional @mention targeting.',
    minAccess: 'read',
    teamOnly: true,
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' }, mentionAgentId: { type: 'string' } }
    }
  },
  ask_agent: {
    name: 'ask_agent',
    description: 'Consult another enabled agent on a scoped question without leaking private notes or secrets.',
    minAccess: 'read',
    inputSchema: {
      type: 'object',
      required: ['targetAgentId', 'question'],
      properties: { targetAgentId: { type: 'string' }, question: { type: 'string' } }
    }
  }
};

const ACCESS_RANK = { read: 1, write: 2, full: 3 };

function allowedToolsFor(ctx = {}) {
  const rank = ACCESS_RANK[ctx.access] || 1;
  const out = [];
  for (const def of Object.values(TOOL_CATALOG)) {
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
function sanitizeConsultationText(text) {
  return redact(String(text || ''))
    .replace(/\[PRIVATE[\s\S]*?\[\/PRIVATE\]/gi, '[özel not gizlendi]')
    .slice(0, 4000);
}

class KatmanMcpBridge {
  constructor({
    getState = () => ({ tasks: [], agents: [], teams: [], decisionCards: [], permissionCards: [], roomMessages: [] }),
    onChanged = () => {},
    onSave = () => {},
    onDelegate = null,
    onWithdraw = null,
    onConsultAgent = null
  } = {}) {
    this.getState = getState;
    this.onChanged = onChanged;
    this.onSave = onSave;
    this.onDelegate = onDelegate;
    this.onWithdraw = onWithdraw;
    this.onConsultAgent = onConsultAgent;

    this.tickets = new Map();
    this.sessionAllowlist = new Map(); // sessionKey -> Set(toolName)
    this.server = null;
    this.port = 0;
  }

  issueTicket({ sessionKey = '', mode = 'normal', access = 'write', agentId = '', teamId = '', taskId = '', isLead = false } = {}) {
    const token = randomBytes(24).toString('hex');
    const ctx = {
      token,
      sessionKey: String(sessionKey || '').slice(0, 120),
      mode: String(mode || 'normal'),
      access: ACCESS_RANK[access] ? access : 'read',
      agentId: String(agentId || '').slice(0, 80),
      teamId: String(teamId || '').slice(0, 80),
      taskId: String(taskId || '').slice(0, 80),
      isLead: Boolean(isLead),
      issuedAt: Date.now()
    };
    this.tickets.set(token, ctx);
    return ctx;
  }

  revokeTicket(token) {
    this.tickets.delete(token);
  }

  authenticate(authHeader) {
    const m = /^Bearer\s+([a-f0-9]{16,128})$/i.exec(String(authHeader || '').trim());
    if (!m) return null;
    const raw = m[1];
    for (const [tok, ctx] of this.tickets.entries()) {
      if (safeTokenEqual(tok, raw)) return ctx;
    }
    return null;
  }

  async start() {
    if (this.server) return { host: '127.0.0.1', port: this.port, url: `http://127.0.0.1:${this.port}/mcp` };
    this.server = http.createServer(async (req, res) => {
      if (req.method !== 'POST' || req.url !== '/mcp') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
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
        resolve();
      });
    });
    return { host: '127.0.0.1', port: this.port, url: `http://127.0.0.1:${this.port}/mcp` };
  }

  async stop() {
    this.tickets.clear();
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.port = 0;
    await new Promise(r => srv.close(() => r()));
  }

  async handleRpc(ctx, msg) {
    const method = String(msg?.method || '');
    if (method === 'initialize') {
      return {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'katman-local-mcp-bridge', version: '1.0.0' }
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
      const data = await this.callTool(ctx, name, args);
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    }
    throw Error('Desteklenmeyen MCP yöntemi: ' + method);
  }

  async callTool(ctx, name, args) {
    const s = this.getState();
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
      if (t.status === 'Yapılacak') t.status = 'Yapılıyor';
      this.onSave();
      this.onChanged();
      return { ok: true, taskId: t.id, ownerAgent: t.ownerAgent, status: t.status };
    }

    if (name === 'kanban_update') {
      const t = (s.tasks || []).find(x => x.id === String(args.taskId || ''));
      if (!t) throw Error('Kanban kartı bulunamadı.');
      if (args.status && ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede'].includes(args.status)) {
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
        reason: String(args.reason || '').slice(0, 400)
      });
    }

    if (name === 'room_post') {
      s.roomMessages ||= [];
      const entry = {
        id: randomBytes(8).toString('hex'),
        teamId: ctx.teamId,
        taskId: ctx.taskId,
        fromAgent: ctx.agentId,
        mentionAgentId: String(args.mentionAgentId || '').slice(0, 80),
        text: String(args.text || '').trim().slice(0, 2000),
        time: Date.now()
      };
      s.roomMessages.push(entry);
      if (s.roomMessages.length > 400) s.roomMessages = s.roomMessages.slice(-400);
      this.onSave();
      this.onChanged();
      return { ok: true, message: entry };
    }

    if (name === 'ask_agent') {
      const targetId = String(args.targetAgentId || '').slice(0, 80);
      if (targetId === ctx.agentId) throw Error('Ajan kendisine danışamaz.');
      const target = (s.agents || []).find(a => a.id === targetId && a.enabled);
      if (!target) throw Error('Danışılacak hedef ajan bulunamadı veya kapalı.');
      const cleanQuestion = sanitizeConsultationText(args.question);
      if (!cleanQuestion) throw Error('Danışma sorusu boş olamaz.');
      if (this.onConsultAgent) {
        const reply = await this.onConsultAgent(ctx, target, cleanQuestion);
        return { ok: true, from: target.id, name: target.name, reply: sanitizeConsultationText(reply) };
      }
      return { ok: true, from: target.id, name: target.name, queued: true, question: cleanQuestion };
    }

    throw Error('Bilinmeyen araç: ' + name);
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
  allowedToolsFor,
  sanitizeConsultationText
};

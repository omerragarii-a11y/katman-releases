#!/usr/bin/env node
'use strict';
// Katman Kanban Ultra-Hafif Yerel Stdio MCP Sunucusu.
// Dış uygulamalardan (Antigravity, Claude Desktop, Claude Code, Codex, Warp) yalnızca tek bir minimal araç sunar:
//   katman_task_done(taskId, status?, note?)
// Sıfır harici bağımlılık, minimum bağlam yükü (~45 token şema), yalnız 127.0.0.1 yerel köprüyle konuşur.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const PROTOCOL_VERSION = '2024-11-05';
const DEFAULT_RUNTIME_FILE = path.join(os.homedir(), '.katman', 'bridge-runtime.json');

const TOOL_DEF = Object.freeze({
  name: 'katman_task_done',
  description: 'Mark a Katman Kanban card as Bitti (or Kontrol) after finishing the assigned task.',
  inputSchema: {
    type: 'object',
    required: ['taskId'],
    properties: {
      taskId: { type: 'string', description: 'Katman Kanban task ID from the prompt tag' },
      status: { type: 'string', enum: ['Bitti', 'Kontrol', 'Yapılıyor', 'Beklemede'], description: 'Target column (default: Bitti)' },
      note: { type: 'string', description: 'Optional one-line completion summary' }
    }
  }
});

function runtimeFilePath() {
  return process.env.KATMAN_BRIDGE_FILE || DEFAULT_RUNTIME_FILE;
}

function readRuntimeInfo(file = runtimeFilePath()) {
  try {
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Number.isInteger(Number(data.port)) || !data.secret) return null;
    return { host: '127.0.0.1', port: Number(data.port), secret: String(data.secret) };
  } catch {
    return null;
  }
}

function postKanbanDone(args = {}, runtimeFile = runtimeFilePath()) {
  const info = readRuntimeInfo(runtimeFile);
  if (!info) {
    return Promise.reject(new Error('Katman uygulaması şu an açık görünmüyor (yerel köprü bulunamadı).'));
  }
  const payload = JSON.stringify({
    taskId: String(args.taskId || '').trim(),
    status: String(args.status || 'Bitti').trim() || 'Bitti',
    note: String(args.note || '').trim().slice(0, 500),
    source: 'mcp'
  });
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: info.port,
      path: '/kanban-done',
      method: 'POST',
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'Authorization': 'Bearer ' + info.secret
      }
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (res.statusCode >= 200 && res.statusCode < 300 && parsed.ok) resolve(parsed);
          else reject(new Error(parsed.error || ('Katman köprü hatası: HTTP ' + res.statusCode)));
        } catch {
          reject(new Error('Geçersiz köprü yanıtı: HTTP ' + res.statusCode));
        }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('Katman köprüsü zaman aşımına uğradı.')); });
    req.on('error', (err) => reject(new Error('Katman yerel köprüsüne bağlanılamadı: ' + err.message)));
    req.write(payload);
    req.end();
  });
}

async function handleRpcMessage(msg, { runtimeFile = runtimeFilePath() } = {}) {
  const method = String(msg?.method || '');
  if (method.startsWith('notifications/')) return null;

  if (method === 'initialize') {
    const reqVer = String(msg?.params?.protocolVersion || '');
    return {
      jsonrpc: '2.0',
      id: msg.id ?? null,
      result: {
        protocolVersion: reqVer === '2025-03-26' ? '2025-03-26' : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'katman-kanban', version: '1.0.0' }
      }
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id: msg.id ?? null, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id: msg.id ?? null, result: { tools: [TOOL_DEF] } };
  }

  if (method === 'tools/call') {
    const name = String(msg?.params?.name || '');
    const args = msg?.params?.arguments || {};
    if (name !== TOOL_DEF.name) {
      return {
        jsonrpc: '2.0',
        id: msg.id ?? null,
        error: { code: -32601, message: 'Bilinmeyen araç: ' + name }
      };
    }
    try {
      const data = await postKanbanDone(args, runtimeFile);
      return {
        jsonrpc: '2.0',
        id: msg.id ?? null,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data) }],
          structuredContent: data
        }
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: msg.id ?? null,
        result: {
          isError: true,
          content: [{ type: 'text', text: String(err?.message || err) }]
        }
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id: msg.id ?? null,
    error: { code: -32601, message: 'Desteklenmeyen yöntem: ' + method }
  };
}

function startStdioServer() {
  let buf = '';
  const send = (obj) => {
    if (!obj) return;
    process.stdout.write(JSON.stringify(obj) + '\n');
  };

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      void handleRpcMessage(msg).then(send).catch(err => {
        if (msg && msg.id !== undefined) {
          send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: String(err?.message || err) } });
        }
      });
    }
  });
}

if (require.main === module) {
  startStdioServer();
}

module.exports = {
  TOOL_DEF,
  DEFAULT_RUNTIME_FILE,
  readRuntimeInfo,
  postKanbanDone,
  handleRpcMessage
};

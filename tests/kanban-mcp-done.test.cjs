const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { KatmanMcpBridge } = require('../katman-mcp-bridge.cjs');
const kanbanMcp = require('../katman-kanban-mcp.cjs');
const taskOps = require('../actions/task-ops.cjs');

test('KatmanMcpBridge /kanban-done + katman-kanban-mcp stdio single-tool flow works end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-kanban-mcp-'));
  const runtimeFile = path.join(tmpDir, 'bridge-runtime.json');
  const state = {
    tasks: [
      {
        id: 'task-abc12345-full',
        title: 'Antigravity görevi',
        status: 'Yapılıyor',
        externalRun: { app: 'antigravity', label: 'Antigravity', startedAt: Date.now(), completedAt: 0, viaMcp: true }
      }
    ]
  };
  let saved = 0, changed = 0, notified = null;
  const bridge = new KatmanMcpBridge({
    getState: () => state,
    onSave: () => { saved++; },
    onChanged: () => { changed++; },
    onKanbanExternalDone: (ev) => { notified = ev; },
    runtimeFile
  });

  try {
    const { port } = await bridge.start();
    assert.ok(port > 0);
    assert.ok(fs.existsSync(runtimeFile));

    // 1. MCP sunucusu yalnızca tek 1 hafif araç sunmalı
    const listRes = await kanbanMcp.handleRpcMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { runtimeFile });
    assert.equal(listRes.result.tools.length, 1);
    assert.equal(listRes.result.tools[0].name, 'katman_task_done');

    // 2. Yetkisiz anahtar 401 dönmeli
    const unauthStatus = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port, path: '/kanban-done', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer deadbeefdeadbeefdeadbeefdeadbeef' }
      }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject);
      req.end(JSON.stringify({ taskId: 'task-abc12345-full', status: 'Bitti' }));
    });
    assert.equal(unauthStatus, 401);

    // 3. MCP katman_task_done çağrısı kartı Bitti'ye geçirmeli (kısa prefix ID de çalışmalı)
    const callRes = await kanbanMcp.handleRpcMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'katman_task_done',
        arguments: { taskId: 'task-abc123', status: 'Bitti', note: 'Tüm adımlar tamamlandı' }
      }
    }, { runtimeFile });

    assert.equal(callRes.result.isError, undefined);
    assert.equal(callRes.result.structuredContent.ok, true);
    assert.equal(callRes.result.structuredContent.status, 'Bitti');
    assert.equal(state.tasks[0].status, 'Bitti');
    assert.ok(state.tasks[0].externalRun.completedAt > 0);
    assert.equal(state.tasks[0].notes.at(-1).text, 'Tüm adımlar tamamlandı');
    assert.equal(saved, 1);
    assert.equal(changed, 1);
    assert.equal(notified?.status, 'Bitti');
  } finally {
    await bridge.stop();
    assert.equal(fs.existsSync(runtimeFile), false, 'runtimeFile bridge kapanınca silinmeli');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('appendKanbanMcpTag appends single compact line and avoids duplication', () => {
  const once = taskOps.appendKanbanMcpTag('Örnek görev metni', 'task-9988', 'Bitti');
  assert.match(once, /\[Katman Kanban · Görev #task-9988: İş tamamlanınca katman_task_done\(taskId="task-9988", status="Bitti"\) çağır\.\]/);
  const twice = taskOps.appendKanbanMcpTag(once, 'task-9988', 'Bitti');
  assert.equal(twice, once);
  const kontrol = taskOps.appendKanbanMcpTag('Test', 'task-77', 'Kontrol');
  assert.match(kontrol, /status="Kontrol"/);
});

test('Antigravity target uses ~/.gemini/config/mcp_config.json and mirrors into existing legacy configs', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-mcp-home-'));
  try {
    const gem = path.join(home, '.gemini');
    fs.mkdirSync(path.join(gem, 'config'), { recursive: true });
    fs.mkdirSync(path.join(gem, 'antigravity'), { recursive: true });
    const primary = path.join(gem, 'config', 'mcp_config.json');
    const legacy = path.join(gem, 'antigravity', 'mcp_config.json');
    fs.writeFileSync(primary, JSON.stringify({ mcpServers: { rea: { command: 'node' } } }));
    fs.writeFileSync(legacy, JSON.stringify({ mcpServers: { 'katman-kanban': { command: 'node', args: ['x'] } } }));

    const target = taskOps.kanbanMcpTargets({ home, appData: path.join(home, 'AppData') }).find(t => t.key === 'antigravity');
    assert.equal(target.file, primary, 'Antigravity yeni ortak MCP yapılandırmasını okur');
    assert.equal(taskOps.readKanbanMcpTargetStatus(target).installed, false, 'yalnız eski dosyada kayıt kurulu sayılmamalı');

    taskOps.installKanbanMcpTarget(target);
    assert.equal(taskOps.readKanbanMcpTargetStatus(target).installed, true);
    const p = JSON.parse(fs.readFileSync(primary, 'utf8'));
    assert.ok(p.mcpServers.rea, 'mevcut sunucular korunmalı');
    assert.ok(p.mcpServers['katman-kanban']);
    const l = JSON.parse(fs.readFileSync(legacy, 'utf8'));
    assert.notDeepEqual(l.mcpServers['katman-kanban'].args, ['x'], 'eski dosyadaki kayıt da güncellenmeli');
    assert.equal(fs.existsSync(path.join(gem, 'antigravity-ide', 'mcp_config.json')), false, 'olmayan eski dosya yaratılmamalı');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('Antigravity target falls back to legacy file when ~/.gemini/config is missing', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-mcp-home-'));
  try {
    fs.mkdirSync(path.join(home, '.gemini', 'antigravity'), { recursive: true });
    const target = taskOps.kanbanMcpTargets({ home, appData: home }).find(t => t.key === 'antigravity');
    assert.equal(target.file, path.join(home, '.gemini', 'antigravity', 'mcp_config.json'));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('installKanbanMcpTarget safely merges JSON and TOML configs without overwriting existing entries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-mcp-cfg-'));
  try {
    const jsonFile = path.join(tmpDir, 'mcp_config.json');
    fs.writeFileSync(jsonFile, JSON.stringify({ mcpServers: { existing: { command: 'echo' } } }, null, 2));
    const jsonTarget = { key: 'antigravity', label: 'Antigravity', format: 'json', file: jsonFile, dirCheck: tmpDir };
    assert.equal(taskOps.readKanbanMcpTargetStatus(jsonTarget).installed, false);
    taskOps.installKanbanMcpTarget(jsonTarget);
    assert.equal(taskOps.readKanbanMcpTargetStatus(jsonTarget).installed, true);
    const parsed = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    assert.ok(parsed.mcpServers.existing, 'mevcut MCP sunucuları korunmalı');
    assert.equal(parsed.mcpServers['katman-kanban'].command, 'node');

    const tomlFile = path.join(tmpDir, 'config.toml');
    fs.writeFileSync(tomlFile, 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "foo"\n');
    const tomlTarget = { key: 'codex', label: 'Codex', format: 'toml', file: tomlFile, dirCheck: tmpDir };
    assert.equal(taskOps.readKanbanMcpTargetStatus(tomlTarget).installed, false);
    taskOps.installKanbanMcpTarget(tomlTarget);
    assert.equal(taskOps.readKanbanMcpTargetStatus(tomlTarget).installed, true);
    const tomlTxt = fs.readFileSync(tomlFile, 'utf8');
    assert.match(tomlTxt, /\[mcp_servers\.other\]/);
    assert.match(tomlTxt, /\[mcp_servers\."katman-kanban"\]/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

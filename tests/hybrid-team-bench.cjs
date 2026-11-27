'use strict';
/**
 * Hibrit Ekip Modu Canlı CLI El Sıkışma & A/B Ölçüm Betiği (İsteğe Bağlı).
 * Kullanım:
 *   node tests/hybrid-team-bench.cjs --probe   # Kurulu Claude/Codex CLI ile yerel KatmanMcpBridge HTTP el sıkışması
 *   node tests/hybrid-team-bench.cjs --plan    # 3 görev × 3 tekrar A/B deney matrisini yazdırır
 */
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { KatmanMcpBridge, HYBRID_MEMBER_TOOLS } = require('../katman-mcp-bridge.cjs');
const { invocation, writeEphemeralMcpConfig } = require('../engine.cjs');

const BENCH_TASKS = [
  { id: 'cross-file-contract', title: 'Backend + UI + Test sözleşme senkronizasyonu', reps: 3 },
  { id: 'bug-fix-regression', title: 'İki modüllü hata düzeltme ve regresyon testi', reps: 3 },
  { id: 'refactor-with-qa', title: 'Davranış koruyan refaktör + QA doğrulaması', reps: 3 }
];

async function probeLocalBridge() {
  const bridge = new KatmanMcpBridge({
    getState: () => ({ project: process.cwd(), tasks: [], agents: [], teams: [], roomMessages: [] }),
    getRunContext: ctx => ({
      project: process.cwd(),
      runId: ctx.runId,
      teamId: ctx.teamId,
      statusPayload: { runId: ctx.runId, taskId: ctx.taskId, leadId: 'lead', jobs: [], plannedFiles: [], reservedFiles: [], observedChangedFiles: [] }
    })
  });
  const { url } = await bridge.start();
  const { token } = bridge.issueTicket({
    agentId: 'probe-agent', teamId: 'probe-team', taskId: 'probe-task', runId: 'probe-run',
    project: process.cwd(), allowedTools: HYBRID_MEMBER_TOOLS
  });
  try {
    const init = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })
    }).then(r => r.json());
    const tools = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    }).then(r => r.json());
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-probe-'));
    try {
      const clInv = invocation({ engine: 'claude', access: 'read', katmanMcp: { url, token, tmpDir } }, 'ping', process.cwd());
      const cxInv = invocation({ engine: 'codex', access: 'read', katmanMcp: { url, token, tmpDir } }, 'ping', process.cwd());
      const cfgPath = writeEphemeralMcpConfig(clInv.mcpConfigFileData, tmpDir);
      console.log(JSON.stringify({
        ok: true,
        bridgeUrl: url,
        protocolVersion: init.result?.protocolVersion,
        tools: (tools.result?.tools || []).map(t => t.name),
        claudeConfigWritten: fs.existsSync(cfgPath),
        claudeTokenInFlags: clInv.flags.join(' ').includes(token),
        codexTokenInFlags: cxInv.flags.join(' ').includes(token),
        codexBearerEnv: Boolean(cxInv.extraEnv?.KATMAN_MCP_TOKEN),
        versions: {
          claude: (() => { try { return execFileSync('claude', ['--version'], { encoding: 'utf8', timeout: 5000 }).trim(); } catch { return 'missing'; } })(),
          codex: (() => { try { return execFileSync('codex', ['--version'], { encoding: 'utf8', timeout: 5000 }).trim(); } catch { return 'missing'; } })()
        }
      }, null, 2));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } finally {
    await bridge.stop();
  }
}

if (process.argv.includes('--probe')) {
  probeLocalBridge().catch(err => { console.error(err); process.exit(1); });
} else {
  console.log(JSON.stringify({
    mode: 'A/B Benchmark Plan (hybridCollab: false vs true)',
    criteria: {
      maxTokenOverheadPct: 20,
      minQaFirstPassDelta: 0,
      maxCycleTimeOverheadPct: 15,
      requiredZeroFailures: ['leak', 'orphan', 'hung-consult']
    },
    tasks: BENCH_TASKS
  }, null, 2));
}

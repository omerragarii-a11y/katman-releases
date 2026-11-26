'use strict';
// Ortak yerel ön hazırlık (3 mod + 4 motor) ve Claude için kalıcı sıcak CLI oturum havuzu.
// Modele boş mesaj göndermez, kota tüketmez; ayar değişiminde geçersiz olur, kopmada soğuk yola düşer.

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const {
  engines,
  resolveTool,
  config: diskConfig,
  invocation,
  buildChildCliEnv,
  killTree,
  decode,
  cliInfo,
  testResult,
  normalizeContextTelemetry,
  extractMarkdownTodos,
  applyClaudeTaskTools,
  bindClaudeTaskResults,
  parseClaudeLimits,
  recordObservedQuota,
  createTurnTracker,
  execute: defaultFallbackExecute
} = require('./engine.cjs');
const { accessOf } = require('./profiles.cjs');

const MAX_WARM_SESSIONS = 4;
const WARM_IDLE_TTL_MS = 12 * 60 * 1000;
const INIT_TIMEOUT_MS = 25 * 1000;
const INTERRUPT_GRACE_MS = 1500;
const DEFAULT_THINK_IDLE_MS = 8 * 60 * 1000;
const DEFAULT_TOOL_IDLE_MS = 6 * 60 * 1000;

const COMMAND_TOOL = /^(bash|shell|command_execution|run_shell_command|run_command|command|exec|powershell|terminal)\b/i;

function hashStr(v) {
  const s = String(v || '');
  return s ? createHash('sha1').update(s).digest('hex').slice(0, 16) : '';
}

function sessionSignature(agent = {}, workdir = '') {
  return JSON.stringify({
    engine: agent.engine || '',
    model: agent.model || '',
    effort: agent.effort || '',
    fast: agent.fast || '',
    webMode: agent.webMode || 'default',
    access: accessOf(agent),
    normalChat: Boolean(agent.normalChat),
    workdir: String(workdir || ''),
    disabled: [...(Array.isArray(agent.disabled) ? agent.disabled : [])].sort(),
    memoryMcp: (agent.memoryMcp || []).map(m => `${m.name}:${m.url}`).sort(),
    systemHint: hashStr(agent.systemHint || '')
  });
}

function buildWarmClaudeFlags(agent, workdir) {
  const { flags, extraEnv } = invocation(agent, '', workdir, []);
  const out = [...flags];
  // invocation() -p --verbose --output-format stream-json üretir; kalıcı boru için --input-format stream-json ekle.
  if (!out.includes('--input-format')) {
    const idx = out.indexOf('--output-format');
    if (idx >= 0) out.splice(idx, 0, '--input-format', 'stream-json');
    else out.push('--input-format', 'stream-json');
  }
  return { flags: out, extraEnv };
}

class SessionPool {
  constructor({
    fallbackExecute = defaultFallbackExecute,
    spawnFn = spawn,
    resolveToolFn = resolveTool,
    configFn = diskConfig,
    onChange = () => {},
    maxWarm = MAX_WARM_SESSIONS,
    idleTtlMs = WARM_IDLE_TTL_MS,
    initTimeoutMs = INIT_TIMEOUT_MS,
    enabled = true
  } = {}) {
    this.fallbackExecute = fallbackExecute;
    this.spawnFn = spawnFn;
    this.resolveToolFn = resolveToolFn;
    this.configFn = configFn;
    this.onChange = onChange;
    this.maxWarm = Math.max(1, Number(maxWarm) || MAX_WARM_SESSIONS);
    this.idleTtlMs = Math.max(1000, Number(idleTtlMs) || WARM_IDLE_TTL_MS);
    this.initTimeoutMs = Math.max(500, Number(initTimeoutMs) || INIT_TIMEOUT_MS);
    this.enabled = enabled;
    this.warm = new Map();
    this.localMeta = new Map();
  }

  emitChange() {
    try { this.onChange(); } catch {}
  }

  // Arayüze gönderilecek hafif hazırlık durumu özeti.
  snapshot() {
    const out = {};
    for (const [key, meta] of this.localMeta.entries()) {
      out[key] = { ...meta };
    }
    for (const [key, entry] of this.warm.entries()) {
      out[key] = {
        ...(out[key] || {}),
        key,
        engine: entry.engine,
        model: entry.model,
        resolvedModel: entry.resolvedModel || '',
        state: entry.turn ? 'busy' : entry.state,
        persistent: true,
        mcpCount: entry.mcpCount || 0,
        readyMs: entry.readyMs || 0,
        updatedAt: entry.lastUsedAt || entry.startedAt
      };
    }
    return out;
  }

  stateOf(key) {
    const entry = this.warm.get(key);
    if (entry) {
      return {
        key,
        engine: entry.engine,
        model: entry.model,
        resolvedModel: entry.resolvedModel || '',
        state: entry.turn ? 'busy' : entry.state,
        persistent: true,
        mcpCount: entry.mcpCount || 0,
        readyMs: entry.readyMs || 0
      };
    }
    return this.localMeta.get(key) || null;
  }

  // 3 mod için ortak yerel ön hazırlık (+ Claude için isteğe bağlı kalıcı süreç başlatma).
  prepare(key, agent = {}, workdir = '', { persistent = true } = {}) {
    if (!key || !agent?.engine) return null;
    const sig = sessionSignature(agent, workdir);
    const now = Date.now();
    const prevLocal = this.localMeta.get(key);
    const prevWarm = this.warm.get(key);

    if (prevWarm && prevWarm.sig !== sig) {
      this.closeEntry(key, 'Ayarlar değişti.');
    }

    // 1) Yerel ön hazırlık (tüm motorlar): binary yolu + MCP/skill envanteri önbelleğe alınır.
    let tool = null;
    let dirOk = false;
    try {
      dirOk = Boolean(workdir && fs.existsSync(workdir));
      tool = this.resolveToolFn(agent.engine);
      if (tool && dirOk) {
        try { this.configFn(agent.engine, workdir); } catch {}
      }
    } catch {}

    const localRecord = {
      key,
      engine: agent.engine,
      model: agent.model || '',
      workdir: String(workdir || ''),
      sig,
      state: tool && dirOk ? 'local-ready' : 'unavailable',
      persistent: false,
      readyMs: Math.max(0, Date.now() - now),
      updatedAt: Date.now()
    };
    const changedLocal = !prevLocal || prevLocal.sig !== sig || prevLocal.state !== localRecord.state;
    this.localMeta.set(key, localRecord);

    // 2) Kalıcı sıcak süreç (şimdilik Claude Code, boşta ve şemasız oturumlarda).
    if (this.enabled && persistent && agent.engine === 'claude' && !agent.schema && tool && dirOk) {
      const existing = this.warm.get(key);
      if (existing && !existing.closed && existing.sig === sig) {
        if (!agent.resumeId || !existing.sessionId || existing.sessionId === agent.resumeId) {
          existing.lastUsedAt = Date.now();
          this.armIdleTimer(existing);
          return this.stateOf(key);
        }
        this.closeEntry(key, 'Oturum kimliği değişti.');
      }
      this.spawnWarmClaude(key, agent, workdir, sig, tool);
      return this.stateOf(key);
    }

    if (changedLocal) this.emitChange();
    return localRecord;
  }

  evictIfNeeded(keepKey) {
    if (this.warm.size < this.maxWarm) return;
    let oldestKey = '';
    let oldestAt = Infinity;
    for (const [k, entry] of this.warm.entries()) {
      if (k === keepKey || entry.turn) continue;
      const at = entry.lastUsedAt || entry.startedAt || 0;
      if (at < oldestAt) { oldestAt = at; oldestKey = k; }
    }
    if (oldestKey) this.closeEntry(oldestKey, 'Sıcak oturum kapasitesi doldu.');
  }

  armIdleTimer(entry) {
    if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = null; }
    if (entry.closed || entry.turn) return;
    entry.idleTimer = setTimeout(() => {
      if (!entry.closed && !entry.turn) {
        this.closeEntry(entry.key, 'Boşta kalma süresi doldu.');
      }
    }, this.idleTtlMs);
    entry.idleTimer.unref?.();
  }

  spawnWarmClaude(key, agent, workdir, sig, tool) {
    this.evictIfNeeded(key);
    let flags, extraEnv;
    try {
      ({ flags, extraEnv } = buildWarmClaudeFlags(agent, workdir));
    } catch {
      return null;
    }

    const startedAt = Date.now();
    const proc = this.spawnFn(tool.file, [...tool.args, ...flags], {
      cwd: workdir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: buildChildCliEnv(extraEnv)
    });

    let resolveReady, rejectReady;
    const readyPromise = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
    void readyPromise.catch(() => {});

    const entry = {
      key,
      engine: 'claude',
      model: agent.model || '',
      effort: agent.effort || '',
      sig,
      workdir,
      proc,
      startedAt,
      lastUsedAt: startedAt,
      readyAt: 0,
      readyMs: 0,
      state: 'warming',
      closed: false,
      sessionId: agent.resumeId || '',
      resolvedModel: '',
      mcpCount: 0,
      initEvent: null,
      turn: null,
      idleTimer: null,
      initTimer: null,
      readyPromise,
      resolveReady,
      rejectReady,
      stderrBuf: '',
      send: obj => {
        if (entry.closed || !proc.stdin || proc.stdin.destroyed || !proc.stdin.writable) {
          throw Error('Sıcak CLI oturumu kapandı.');
        }
        proc.stdin.write(JSON.stringify(obj) + '\n');
      }
    };

    const markReady = (initMeta = {}) => {
      if (entry.closed || entry.state === 'ready') return;
      entry.state = 'ready';
      entry.readyAt = Date.now();
      entry.readyMs = Math.max(0, entry.readyAt - entry.startedAt);
      if (initMeta.model) entry.resolvedModel = String(initMeta.model);
      if (Number.isFinite(initMeta.mcpCount)) entry.mcpCount = initMeta.mcpCount;
      clearTimeout(entry.initTimer);
      entry.initTimer = null;
      entry.resolveReady(entry);
      this.armIdleTimer(entry);
      this.emitChange();
    };

    entry.initTimer = setTimeout(() => {
      if (!entry.closed && entry.state === 'warming') {
        this.closeEntry(key, 'Sıcak oturum başlangıç zaman aşımı.');
      }
    }, this.initTimeoutMs);
    entry.initTimer.unref?.();

    const rl = createInterface({ input: proc.stdout });
    rl.on('line', line => {
      if (entry.closed) return;
      let e;
      try { e = JSON.parse(line); } catch { return; }

      if (e.type === 'control_response' && e.response?.request_id === 'katman-init') {
        const resp = e.response?.response || {};
        markReady({ model: resp.model || '', mcpCount: Array.isArray(resp.mcp_servers) ? resp.mcp_servers.length : undefined });
        return;
      }

      if (e.type === 'system' && e.subtype === 'init') {
        entry.initEvent = e;
        if (typeof e.session_id === 'string' && /^[\w-]{5,150}$/.test(e.session_id)) {
          entry.sessionId = e.session_id;
        }
        const mcpCount = Array.isArray(e.mcp_servers) ? e.mcp_servers.length : 0;
        markReady({ model: e.model || '', mcpCount });
      }

      if (entry.turn) {
        this.handleTurnEvent(entry, entry.turn, e);
      }
    });

    proc.stderr?.on('data', b => {
      entry.stderrBuf = (entry.stderrBuf + b).slice(-4000);
    });

    proc.stdin?.on('error', () => {});
    proc.once('error', err => this.closeEntry(key, err?.message || 'CLI süreç hatası.'));
    proc.once('close', code => this.closeEntry(key, code ? `CLI kapandı (kod ${code}).` : 'CLI kapandı.'));

    this.warm.set(key, entry);
    this.emitChange();

    // Kota tüketmeden, yapay kullanıcı mesajı göndermeden yalnızca initialize el sıkışması yap.
    try {
      entry.send({ type: 'control_request', request_id: 'katman-init', request: { subtype: 'initialize' } });
    } catch (err) {
      this.closeEntry(key, err?.message || 'Başlangıç isteği gönderilemedi.');
      return null;
    }

    return entry;
  }

  handleTurnEvent(entry, turn, e) {
    if (turn.settled) return;
    const { agent, onActivity, tracker } = turn;

    const tracked = tracker.onEvent(e);
    if (tracked.delta && !agent.schema) onActivity({ delta: tracked.delta });
    for (const td of tracked.toolDone) onActivity({ toolDone: td });

    if (e.type === 'rate_limit_event') {
      const q = parseClaudeLimits(e);
      if (Object.keys(q).length) recordObservedQuota('claude', q);
    }

    const sid = e.session_id || e.thread_id;
    if (typeof sid === 'string' && /^[\w-]{5,150}$/.test(sid)) {
      entry.sessionId = sid;
      if (sid !== turn.sessionId) {
        turn.sessionId = sid;
        onActivity({ session: sid });
      }
    }

    if (typeof e.total_cost_usd === 'number') turn.cost = e.total_cost_usd;
    try { for (const x of cliInfo(agent, e, turn.lifecycle)) onActivity(x); } catch {}

    if (e.type === 'system' && e.subtype === 'init') {
      const allTools = Array.isArray(e.tools) ? e.tools : [];
      const mcpTools = allTools.filter(t => /^mcp__/.test(String(t))).length;
      const sysTools = Math.max(0, allTools.length - mcpTools);
      const mcpServers = Array.isArray(e.mcp_servers)
        ? e.mcp_servers.map(s => typeof s === 'string' ? { name: s, status: 'connected' } : { name: s?.name || '', status: s?.status || 'connected' }).filter(s => s.name)
        : [];
      turn.contextState = {
        ...turn.contextState,
        resolvedModel: e.model ? String(e.model) : turn.contextState.resolvedModel,
        runtimeTools: allTools.length,
        runtimeMcpTools: mcpTools,
        runtimeSysTools: sysTools,
        runtimeMcpServers: mcpServers,
        runtimeSkills: Array.isArray(e.skills) ? e.skills.length : turn.contextState.runtimeSkills,
        runtimePlugins: Array.isArray(e.plugins) ? e.plugins.length : turn.contextState.runtimePlugins,
        updatedAt: Date.now()
      };
      onActivity({ context: { ...turn.contextState } });
    }
    if (e.type === 'assistant' && e.message?.usage) {
      const nextCtx = normalizeContextTelemetry('claude', e.message.usage, turn.contextState);
      if (nextCtx) { turn.contextState = nextCtx; onActivity({ context: { ...turn.contextState } }); }
    }
    if (e.type === 'result') {
      if (e.modelUsage && typeof e.modelUsage === 'object') {
        const first = Object.entries(e.modelUsage)[0];
        if (first) {
          const [mName, mVal] = first;
          if (mName && !turn.contextState.resolvedModel) turn.contextState.resolvedModel = mName;
          if (Number(mVal?.contextWindow) > 0) turn.contextState.contextWindow = Number(mVal.contextWindow);
          if (!turn.contextState.reported) {
            const nextCtx = normalizeContextTelemetry('claude', mVal, turn.contextState);
            if (nextCtx) turn.contextState = nextCtx;
          }
        }
      } else if (!turn.contextState.reported && e.usage) {
        const nextCtx = normalizeContextTelemetry('claude', e.usage, turn.contextState);
        if (nextCtx) turn.contextState = nextCtx;
      }
      if (turn.contextState.reported || turn.contextState.contextWindow) onActivity({ context: { ...turn.contextState } });
    }

    const d = decode('claude', e);
    if (d.response) turn.output = String(d.response).slice(-240000);
    if (d.usage) turn.usage = d.usage;
    if (d.say && d.say !== turn.lastSay && !agent.schema) {
      turn.lastSay = d.say;
      onActivity({ say: d.say });
      if (!turn.hasNativeTodos) {
        const mdTodos = extractMarkdownTodos(d.say);
        if (mdTodos) onActivity({ todos: mdTodos });
      }
    }
    if (Array.isArray(e?.message?.content)) {
      if (e.type === 'user') bindClaudeTaskResults(e.message.content, turn.claudeTaskState);
      const tk = applyClaudeTaskTools(e.message.content, turn.claudeTaskState);
      if (tk.todos) { turn.hasNativeTodos = true; onActivity({ todos: tk.todos }); }
      if (tk.focus) onActivity({ focus: tk.focus });

      // Arka plan komut olayları
      const nowTs = Date.now();
      if (e.type === 'assistant') {
        for (const x of e.message.content) {
          if (x?.type !== 'tool_use') continue;
          const nm = String(x.name || '');
          const isCmd = COMMAND_TOOL.test(nm) || /ctx_execute|execute|run_command|shell/i.test(nm);
          if (!isCmd && !x.input?.run_in_background) continue;
          const cmd = String(x.input?.command || x.input?.code || x.input?.CommandLine || x.input?.description || '').replace(/\s+/g, ' ').trim();
          const lbl = String(x.input?.description || x.input?.toolSummary || cmd || nm).slice(0, 120);
          const bid = String(x.id || ('bg-' + nowTs));
          const isBg = Boolean(x.input?.run_in_background);
          turn.bgToolMap.set(bid, { label: lbl, command: cmd.slice(0, 260), isBackground: isBg });
          onActivity({ bgTask: { id: bid, status: 'running', label: lbl, command: cmd.slice(0, 260), time: nowTs, isBackground: isBg } });
        }
      } else if (e.type === 'user') {
        for (const x of e.message.content) {
          if (x?.type !== 'tool_result' || !turn.bgToolMap.has(String(x.tool_use_id || ''))) continue;
          const bid = String(x.tool_use_id);
          const meta = turn.bgToolMap.get(bid);
          turn.bgToolMap.delete(bid);
          const outTxt = Array.isArray(x.content) ? x.content.map(c => c?.text || '').join('\n') : String(x.content || '');
          const stillBg = meta.isBackground || /running in (the )?background|background (task|command|process)|started in background/i.test(outTxt);
          onActivity({ bgTask: { id: bid, status: x.is_error ? 'failed' : (stillBg ? 'background' : 'done'), label: meta.label, command: meta.command, output: outTxt.trim().slice(-1600), time: nowTs, isBackground: stillBg } });
        }
      }
    }

    if (d.activity) { turn.inTool = true; onActivity(String(d.activity).slice(0, 1600)); }
    else if (e.type === 'user' && Array.isArray(e.message?.content) && e.message.content.some(x => x?.type === 'tool_result')) {
      turn.inTool = false;
    }
    if (d.todos) { turn.hasNativeTodos = true; onActivity({ todos: d.todos }); }
    if (d.focus) onActivity({ focus: String(d.focus).slice(0, 140) });

    const tested = testResult('claude', e, turn.testCalls);
    if (tested) onActivity({ test: { command: String(tested.command).slice(0, 300), passed: tested.passed } });
    if (d.error) turn.failure = String(d.error);

    turn.rearmIdle();

    if (e.type === 'result') {
      const text = String(turn.output || turn.lastSay || '').trim();
      if (turn.failure || !text) {
        turn.finish(false, Error((turn.failure || entry.stderrBuf.trim() || 'Motor yanıt üretmedi.').slice(-1400)));
      } else {
        turn.finish(true, {
          text,
          usage: turn.usage,
          context: turn.contextState.reported || turn.contextState.resolvedModel ? turn.contextState : null,
          sessionId: turn.sessionId || entry.sessionId || undefined,
          cost: turn.cost,
          timings: tracker.summary()
        });
      }
    }
  }

  runOnWarmEntry(entry, agent, prompt, signal, onActivity) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(Error('Çalışma durduruldu.'));
      if (entry.closed || entry.turn) return reject(Error('Sıcak oturum müsait değil.'));
      if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = null; }

      const tracker = createTurnTracker('claude', { warmHit: true });
      const cfg = agent._timeouts || {};
      const thinkIdleMs = Number(cfg.thinkIdleMs) || DEFAULT_THINK_IDLE_MS;
      const toolIdleMs = Number(cfg.toolIdleMs) || DEFAULT_TOOL_IDLE_MS;
      let idleTimer = null;
      let interruptTimer = null;

      const turn = {
        agent,
        onActivity,
        tracker,
        lifecycle: {},
        claudeTaskState: { seq: 0, items: new Map() },
        bgToolMap: new Map(),
        testCalls: new Map(),
        contextState: { engine: 'claude', reported: false, ...(entry.resolvedModel ? { resolvedModel: entry.resolvedModel } : {}) },
        output: '',
        lastSay: '',
        usage: undefined,
        cost: undefined,
        sessionId: entry.sessionId || '',
        failure: '',
        inTool: false,
        hasNativeTodos: false,
        settled: false,
        rearmIdle: () => {
          clearTimeout(idleTimer);
          if (turn.settled) return;
          const lim = turn.inTool ? toolIdleMs : thinkIdleMs;
          idleTimer = setTimeout(() => {
            if (turn.settled) return;
            this.closeEntry(entry.key, 'Zaman aşımı: sıcak oturum yanıt vermedi.');
          }, lim);
        },
        finish: (ok, val) => {
          if (turn.settled) return;
          turn.settled = true;
          clearTimeout(idleTimer);
          clearTimeout(interruptTimer);
          signal?.removeEventListener('abort', onAbort);
          if (entry.turn === turn) entry.turn = null;
          entry.lastUsedAt = Date.now();
          if (!entry.closed) this.armIdleTimer(entry);
          this.emitChange();
          if (ok) resolve(val); else reject(val);
        }
      };

      const onAbort = () => {
        if (turn.settled) return;
        try {
          entry.send({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } });
        } catch {}
        interruptTimer = setTimeout(() => {
          if (!turn.settled) {
            this.closeEntry(entry.key, 'Çalışma durduruldu.');
          }
        }, INTERRUPT_GRACE_MS);
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      entry.turn = turn;
      this.emitChange();
      onActivity({
        info: {
          title: 'CLI başlatıldı',
          text: `${engines.claude.name} sıcak oturum · model: ${entry.resolvedModel || agent.model || 'varsayılan'} · effort: ${agent.effort || 'varsayılan'}${entry.proc.pid ? ' · PID ' + entry.proc.pid : ''}`
        }
      });
      if (entry.initEvent) {
        try { for (const x of cliInfo(agent, entry.initEvent, turn.lifecycle)) onActivity(x); } catch {}
      }

      turn.rearmIdle();
      try {
        entry.send({ type: 'user', message: { role: 'user', content: prompt } });
      } catch (err) {
        this.closeEntry(entry.key, err?.message || 'Mesaj gönderilemedi.');
      }
    });
  }

  async execute(key, agent, prompt, workdir, signal, onActivity = () => {}, files = []) {
    if (!this.enabled || !key || agent?.engine !== 'claude' || agent?.schema) {
      return this.fallbackExecute(agent, prompt, workdir, signal, onActivity, files);
    }

    const sig = sessionSignature(agent, workdir);
    let entry = this.warm.get(key);

    // Oturum kimliği farklıysa (ör. kullanıcı eski başka bir oturuma döndü veya yeni resumeId geldi) sıcak süreci yenile.
    if (entry && !entry.closed) {
      const sidMismatch = Boolean(agent.resumeId && entry.sessionId && entry.sessionId !== agent.resumeId);
      if (entry.sig !== sig || sidMismatch || entry.turn) {
        if (!entry.turn) this.closeEntry(key, 'Oturum ayarları değişti.');
        entry = null;
      }
    }

    if (!entry || entry.closed) {
      const tool = this.resolveToolFn('claude');
      if (!tool || !workdir || !fs.existsSync(workdir)) {
        return this.fallbackExecute(agent, prompt, workdir, signal, onActivity, files);
      }
      entry = this.spawnWarmClaude(key, agent, workdir, sig, tool);
    }

    if (!entry || entry.closed) {
      return this.fallbackExecute(agent, prompt, workdir, signal, onActivity, files);
    }

    // Sıcak oturum henüz hazırlanıyorsa hazır olmasını bekle (abort'a duyarlı).
    if (entry.state === 'warming') {
      try {
        await new Promise((resolve, reject) => {
          if (signal?.aborted) return reject(Error('Çalışma durduruldu.'));
          const onAbort = () => reject(Error('Çalışma durduruldu.'));
          signal?.addEventListener('abort', onAbort, { once: true });
          entry.readyPromise.then(
            v => { signal?.removeEventListener('abort', onAbort); resolve(v); },
            err => { signal?.removeEventListener('abort', onAbort); reject(err); }
          );
        });
      } catch (err) {
        if (signal?.aborted) throw Error('Çalışma durduruldu.');
        // Başlatma başarısız olduysa güvenli soğuk yola düş.
        return this.fallbackExecute(agent, prompt, workdir, signal, onActivity, files);
      }
    }

    if (entry.closed || entry.state !== 'ready') {
      return this.fallbackExecute(agent, prompt, workdir, signal, onActivity, files);
    }

    try {
      return await this.runOnWarmEntry(entry, agent, prompt, signal, onActivity);
    } catch (err) {
      if (signal?.aborted) throw Error('Çalışma durduruldu.');
      // Sıcak süreç ilk yanıt öncesi koptuysa soğuk yola düş (yan etki oluşmadıysa).
      if (/Sıcak CLI oturumu kapandı|Sıcak oturum müsait değil|Mesaj gönderilemedi/i.test(String(err?.message || ''))) {
        return this.fallbackExecute(agent, prompt, workdir, signal, onActivity, files);
      }
      throw err;
    }
  }

  closeEntry(key, reason = 'Kapatıldı.') {
    const entry = this.warm.get(key);
    if (!entry || entry.closed) return;
    entry.closed = true;
    entry.state = 'closed';
    this.warm.delete(key);
    clearTimeout(entry.idleTimer); entry.idleTimer = null;
    clearTimeout(entry.initTimer); entry.initTimer = null;
    entry.rejectReady(Error(reason));
    if (entry.turn) {
      entry.turn.finish(false, Error(reason));
    }
    try { entry.proc.stdin?.destroy(); } catch {}
    try { entry.proc.stdout?.destroy(); } catch {}
    try { entry.proc.stderr?.destroy(); } catch {}
    if (entry.proc.pid && entry.proc.exitCode === null) {
      try { killTree(entry.proc); } catch {}
      try { entry.proc.kill(); } catch {}
    }
    this.emitChange();
  }

  invalidate(key) {
    if (!key) return;
    this.localMeta.delete(key);
    this.closeEntry(key, 'Oturum geçersiz kılındı.');
  }

  // Otomatik sıkıştırma başlamadan önce aynı oturuma ait boşta sıcak süreci serbest bırakır.
  releaseForCompaction(key, sessionId = '') {
    if (key && this.warm.has(key)) {
      const e = this.warm.get(key);
      if (!e.turn) this.closeEntry(key, 'Otomatik sıkıştırma için serbest bırakıldı.');
    }
    if (sessionId) {
      for (const [k, e] of [...this.warm.entries()]) {
        if (!e.turn && e.sessionId === sessionId) {
          this.closeEntry(k, 'Otomatik sıkıştırma için serbest bırakıldı.');
        }
      }
    }
  }

  clear() {
    for (const key of [...this.warm.keys()]) {
      this.closeEntry(key, 'Oturum havuzu temizlendi.');
    }
    this.localMeta.clear();
  }
}

module.exports = {
  SessionPool,
  sessionSignature,
  buildWarmClaudeFlags,
  MAX_WARM_SESSIONS,
  WARM_IDLE_TTL_MS
};

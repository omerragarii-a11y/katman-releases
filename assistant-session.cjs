const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const { tmpdir } = require('node:os');
const { resolveTool, killTree } = require('./engine.cjs');

let active;

function hashSystemPrompt(str = '') {
  const s = String(str || '').trim();
  return s ? createHash('sha1').update(s).digest('hex').slice(0, 16) : '';
}

function closeAssistantSession() {
  active?.close();
}

function openAssistantSession(engine, model, scope, options = {}) {
  const normModel = String(model || '');
  const normScope = String(scope || '');
  const systemPrompt = typeof options?.systemPrompt === 'string' ? options.systemPrompt.trim() : '';
  const systemPromptHash = hashSystemPrompt(systemPrompt);
  if (
    active?.engine === engine
    && active.model === normModel
    && active.scope === normScope
    && active.systemPromptHash === systemPromptHash
  ) {
    return active;
  }
  closeAssistantSession();
  const tool = resolveTool(engine);
  if (!tool) throw Error(`${engine} bulunamadı.`);
  const codex = engine === 'codex';
  const args = codex ? ['-c', 'mcp_servers={}', 'app-server'] : [
    '-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
    '--include-partial-messages', '--no-session-persistence', '--strict-mcp-config',
    '--disable-slash-commands', '--setting-sources', 'user', '--tools', '',
    '--settings', '{"disableAllHooks":true}', '--effort', 'low',
    ...(systemPrompt ? ['--system-prompt', systemPrompt] : []),
    ...(normModel ? ['--model', normModel] : [])
  ];
  const proc = spawn(tool.file, [...tool.args, ...args], {
    cwd: tmpdir(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
  });
  proc.stderr.resume();
  let closed = false, requestId = 0, turn, thread, ready, schemaUnsupported = false;
  const requests = new Map();
  const send = msg => {
    if (closed || !proc.stdin.writable) throw Error('Asistan model oturumu kapandı.');
    proc.stdin.write(JSON.stringify(msg) + '\n');
  };
  function rpc(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      requests.set(id, { resolve, reject });
      try { send({ id, method, params }); }
      catch (err) { requests.delete(id); reject(err); }
    });
  }
  function finish(err, result) {
    if (!turn) return;
    const current = turn;
    turn = undefined;
    if (err) current.reject(err);
    else current.resolve(result ?? current.text);
  }
  function close(err = Error('Asistan model oturumu kapandı.')) {
    if (closed) return;
    closed = true;
    if (active?.close === close) active = undefined;
    for (const req of requests.values()) req.reject(err);
    requests.clear();
    finish(err);
    proc.stdin.destroy();
    if (proc.pid && proc.exitCode === null) killTree(proc);
  }
  proc.once('error', close);
  proc.once('exit', () => close());
  proc.stdin.on('error', close);

  const lines = createInterface({ input: proc.stdout });
  lines.on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (closed) return;
    if (msg.id != null && msg.method) {
      send({ id: msg.id, error: { code: -32601, message: 'Bu asistan oturumu bu isteği desteklemiyor.' } });
      return;
    }
    if (msg.id != null && requests.has(msg.id)) {
      const req = requests.get(msg.id);
      requests.delete(msg.id);
      if (msg.error) req.reject(Error(msg.error.message || 'Model isteği başarısız.'));
      else req.resolve(msg.result);
      return;
    }
    if (!turn) return;
    const event = msg.params;
    if (codex && event?.turnId && turn.id && event.turnId !== turn.id) return;
    if (codex && msg.method === 'turn/started') turn.id = event.turn.id;
    if (!codex && msg.type === 'system' && msg.subtype === 'init') {
      turn.initialized = true;
      if (turn.cancelled) interrupt();
    }
    const delta = codex
      ? (msg.method === 'item/agentMessage/delta' ? event.delta : '')
      : (msg.type === 'stream_event' && msg.event?.delta?.type === 'text_delta' ? msg.event.delta.text : '');
    if (delta && !turn.cancelled) {
      turn.text += delta;
      turn.onDelta?.(delta);
    }
    if (codex && msg.method === 'item/completed' && event.item?.type === 'agentMessage') turn.finalText = event.item.text;
    if (codex && msg.method === 'turn/completed') {
      const result = event.turn;
      finish(result.status === 'completed' ? null : Error(result.error?.message || result.status), turn.finalText || turn.text);
    } else if (!codex && msg.type === 'result') {
      finish(msg.is_error ? Error('Claude yanıtı tamamlayamadı.') : null, msg.result || turn.text);
    }
  });

  function interrupt() {
    if (!turn) return;
    turn.cancelled = true;
    if (codex && turn.id) void rpc('turn/interrupt', { threadId: thread, turnId: turn.id }).catch(close);
    if (!codex && turn.initialized) {
      try { send({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } }); }
      catch (err) { close(err); }
    }
  }

  ready = codex ? (async () => {
    await rpc('initialize', { clientInfo: { name: 'katman_assistant', title: 'Katman Assistant', version: '1.0.0' } });
    send({ method: 'initialized' });
    const result = await rpc('thread/start', {
      ...(normModel ? { model: normModel } : {}),
      ...(systemPrompt ? { developerInstructions: systemPrompt } : {}),
      cwd: tmpdir(),
      sandbox: 'read-only',
      approvalPolicy: 'never',
      ephemeral: true
    });
    thread = result.thread.id;
  })() : Promise.resolve();
  const startupTimeout = setTimeout(() => close(Error('Model bağlantısı zaman aşımına uğradı.')), 8000);
  void ready.finally(() => clearTimeout(startupTimeout)).catch(close);

  async function executeSingleTurn(prompt, onDelta, signal, outputSchema) {
    let resolveTurn, rejectTurn;
    const done = new Promise((resolve, reject) => { resolveTurn = resolve; rejectTurn = reject; });
    void done.catch(() => {});
    const current = { done, resolve: resolveTurn, reject: rejectTurn, text: '', onDelta };
    turn = current;
    let interruptTimer;
    const abort = () => {
      interrupt();
      interruptTimer = setTimeout(() => close(signal.reason), 1800);
    };
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => close(Error('Model yanıtı zaman aşımına uğradı.')), 30000);
    try {
      if (codex) {
        const turnParams = {
          threadId: thread,
          effort: 'low',
          input: [{ type: 'text', text: prompt }],
          ...(outputSchema && !schemaUnsupported ? { outputSchema } : {})
        };
        void rpc('turn/start', turnParams).then(result => {
          if (turn !== current) return;
          current.id = result.turn.id;
          if (current.cancelled) interrupt();
        }, err => { if (turn === current) finish(err); });
      } else {
        send({ type: 'user', session_id: '', parent_tool_use_id: null, message: { role: 'user', content: prompt } });
      }
      const result = await done;
      signal.throwIfAborted();
      return result;
    } catch (err) {
      if (turn === current) finish(err);
      throw err;
    } finally {
      clearTimeout(timer);
      clearTimeout(interruptTimer);
      signal.removeEventListener('abort', abort);
    }
  }

  const session = {
    engine, model: normModel, scope: normScope, systemPromptHash, close, ready,
    async run(prompt, onDelta, signal, runOptions = {}) {
      await ready;
      signal.throwIfAborted();
      if (turn) await turn.done.catch(() => {});
      signal.throwIfAborted();
      if (closed || turn) throw Error('Asistan model oturumu şu anda hazır değil.');
      const outputSchema = runOptions?.outputSchema || null;
      try {
        return await executeSingleTurn(prompt, onDelta, signal, outputSchema);
      } catch (err) {
        if (
          codex
          && outputSchema
          && !schemaUnsupported
          && !closed
          && !signal.aborted
          && /schema|outputSchema|response_format|additionalProperties/i.test(String(err?.message || ''))
        ) {
          schemaUnsupported = true;
          return await executeSingleTurn(prompt, onDelta, signal, null);
        }
        throw err;
      }
    }
  };
  active = session;
  return session;
}

module.exports = { openAssistantSession, closeAssistantSession };

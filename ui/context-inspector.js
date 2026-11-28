// Bağlam, Önbellek (Cache) ve Ortam Denetçisi: CLI'dan gelen gerçek token/cache telemetrisi ve diskteki gerçek dosya boyutlarıyla çalışır.
import { esc, icon, avatar, mark, registry, memberDisplay, teamsOf } from './shared.js';

const CHARS_PER_TOKEN = 3.8;
const BUFFER_RATIO = 0.033;
const WARM_WINDOW_MS = 60 * 60 * 1000;
const EARLY_LEAD_MS = 5 * 60 * 1000;
const HOT_WINDOW_MS = 20 * 60 * 1000;
const COOLING_WINDOW_MS = 40 * 60 * 1000;

export function fmtWarmthAge(ms) {
  const m = Math.max(0, Math.floor((Number(ms) || 0) / 60000));
  if (m < 1) return 'az önce';
  if (m < 60) return `${m} dk önce`;
  const h = Math.floor(m / 60), rem = m % 60;
  return rem ? `${h} sa ${rem} dk önce` : `${h} sa önce`;
}

export function fmtWarmthRemain(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  if (totalSec <= 0) return '00:00 · Süre doldu';
  const m = Math.floor(totalSec / 60);
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s} kaldı`;
}

// 60 dakikalık geri sayım (20 / 20 / 20):
// 60–40 dk kaldı: Sıcak (Çalışıyor · Sıcak)
// 40–20 dk kaldı: Yavaş yavaş soğumaya başlıyor
// 20–0 dk kaldı:  Üşümeye başladı
// 0 dk kaldı:     Soğudu
export function computeCacheWarmth(lastActiveAt, { running = false, startedAt = 0, now = Date.now(), warmWindowMs = WARM_WINDOW_MS, hotWindowMs = HOT_WINDOW_MS, coolingWindowMs = COOLING_WINDOW_MS } = {}) {
  const ts = running ? (Number(startedAt) || now) : (Number(lastActiveAt) || 0);
  if (!ts) {
    return {
      level: 'idle',
      label: 'Henüz ısınmadı',
      shortLabel: 'Bekliyor',
      pct: 0,
      elapsedMs: 0,
      remainMs: 0,
      expiresAt: 0,
      warn: false,
      elapsedText: 'Henüz tur yok',
      remainText: 'İlk turda 60:00 başlar'
    };
  }
  const elapsedMs = Math.max(0, now - ts);
  const remainMs = Math.max(0, warmWindowMs - elapsedMs);
  const expiresAt = ts + warmWindowMs;
  const pct = Math.max(0, Math.min(100, Math.round((remainMs / Math.max(1, warmWindowMs)) * 100)));
  const warn = pct < 50;
  const elapsedText = running && elapsedMs < 60000 ? 'Şimdi aktif' : fmtWarmthAge(elapsedMs);
  const remainText = fmtWarmthRemain(remainMs);

  if (elapsedMs < hotWindowMs) {
    return {
      level: running ? 'live' : 'hot',
      label: running ? 'Çalışıyor · Sıcak' : 'Sıcak',
      shortLabel: running ? 'Çalışıyor' : 'Sıcak',
      pct,
      elapsedMs,
      remainMs,
      expiresAt,
      warn,
      elapsedText,
      remainText
    };
  }
  if (elapsedMs < coolingWindowMs) {
    return {
      level: 'warm',
      label: 'Yavaş yavaş soğumaya başlıyor',
      shortLabel: 'Soğumaya başlıyor',
      pct,
      elapsedMs,
      remainMs,
      expiresAt,
      warn,
      elapsedText,
      remainText
    };
  }
  if (elapsedMs < warmWindowMs) {
    return {
      level: 'cooling',
      label: 'Üşümeye başladı',
      shortLabel: 'Üşümeye başladı',
      pct,
      elapsedMs,
      remainMs,
      expiresAt,
      warn: true,
      elapsedText,
      remainText
    };
  }
  return {
    level: 'cold',
    label: 'Soğudu',
    shortLabel: 'Soğudu',
    pct: 0,
    elapsedMs,
    remainMs: 0,
    expiresAt,
    warn: true,
    elapsedText: fmtWarmthAge(elapsedMs),
    remainText: '00:00 · Önbellek süresi doldu'
  };
}

export function warmthAlertHtml(warmth, compaction = null) {
  const compState = compaction?.state || 'idle';
  if (compState === 'running') {
    return `<div class="chat-warmth-alert is-running" data-warmth-expires="${warmth?.expiresAt || 0}" role="status">
      <span class="cwa-ico">${icon('layers')}</span>
      <span class="cwa-copy"><strong data-cwa-title>Bağlam otomatik sıkıştırılıyor…</strong><small>Önce devam.md güncelleniyor, ardından oturum bağlamı sıkıştırılıyor.</small></span>
      <span class="cwa-pct mono" data-cwa-pct>…</span>
    </div>`;
  }
  if (!warmth || warmth.level === 'idle' || !warmth.warn) return '';
  const isCold = warmth.level === 'cold';
  const isFreezing = warmth.level === 'cooling';
  const cycleStart = warmth.expiresAt ? warmth.expiresAt - WARM_WINDOW_MS : 0;
  const compMatchesCycle = compState !== 'idle' && (isCold || warmth.remainMs <= EARLY_LEAD_MS || (compaction?.time && cycleStart && compaction.time >= cycleStart));

  if (compState === 'done' && compMatchesCycle) {
    const title = compaction.devamWritten
      ? 'Bağlam otomatik sıkıştırıldı · devam.md güncel'
      : 'Bağlam otomatik sıkıştırıldı';
    const hint = compaction.devamError
      ? `Sıkıştırma tamamlandı ancak devam.md yazılamadı: ${compaction.devamError}`
      : 'Sonraki turda kaldığın yerden devam edebilirsin.';
    return `<div class="chat-warmth-alert is-done" data-warmth-expires="${warmth.expiresAt || 0}" role="status">
      <span class="cwa-ico">${icon('layers')}</span>
      <span class="cwa-copy"><strong data-cwa-title>${esc(title)}</strong><small>${esc(hint)}</small></span>
      <span class="cwa-pct mono" data-cwa-pct>Hazır</span>
    </div>`;
  }
  if (compState === 'unsupported' && compMatchesCycle) {
    const title = isCold ? 'Önbellek soğudu (%0) · Sıkıştırma desteklenmiyor' : `Önbellek süresi dolmak üzere · Sıkıştırma desteklenmiyor`;
    const hint = compaction.devamWritten
      ? 'Bu motor programatik sıkıştırmayı desteklemiyor; kaldığın yer devam.md dosyasına kaydedildi.'
      : (compaction.reason || 'Bu motor programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.');
    return `<div class="chat-warmth-alert is-cooling" data-warmth-expires="${warmth.expiresAt || 0}" role="status">
      <span class="cwa-ico">${icon('layers')}</span>
      <span class="cwa-copy"><strong data-cwa-title>${esc(title)}</strong><small>${esc(hint)}</small></span>
      <span class="cwa-pct mono" data-cwa-pct>%${warmth.pct}</span>
    </div>`;
  }
  if (compState === 'failed' && compMatchesCycle) {
    const title = isCold ? 'Önbellek soğudu (%0) · Sıkıştırma başarısız' : 'Otomatik sıkıştırma başarısız';
    const hint = (compaction.lastError || 'Sıkıştırma tamamlanamadı.') + (compaction.devamWritten ? ' (devam.md kaydedildi)' : '');
    return `<div class="chat-warmth-alert is-error" data-warmth-expires="${warmth.expiresAt || 0}" role="status">
      <span class="cwa-ico">${icon('alert-triangle')}</span>
      <span class="cwa-copy"><strong data-cwa-title>${esc(title)}</strong><small>${esc(hint)}</small></span>
      <span class="cwa-pct mono" data-cwa-pct>%${warmth.pct}</span>
    </div>`;
  }

  const ico = isCold ? 'snowflake' : 'flame';
  const tone = isCold ? 'is-cold' : isFreezing ? 'is-cooling' : 'is-warm';
  const title = isCold
    ? 'Önbellek soğudu (%0)'
    : isFreezing
      ? `Önbellek üşümeye başladı (%${warmth.pct} · ${warmth.remainText})`
      : `Önbellek yavaş yavaş soğumaya başlıyor (%${warmth.pct} · ${warmth.remainText})`;
  const hint = isCold
    ? 'Süre doldu; boşta kaldığında devam.md güncellenip bağlam otomatik sıkıştırılır.'
    : (warmth.remainMs <= EARLY_LEAD_MS
      ? 'devam.md güncellenip bağlam otomatik sıkıştırılmak üzere.'
      : 'Süre dolmadan 5 dk kala devam.md güncellenip bağlam otomatik sıkıştırılacak.');
  return `<div class="chat-warmth-alert ${tone}" data-warmth-expires="${warmth.expiresAt || 0}" role="status">
    <span class="cwa-ico">${icon(ico)}</span>
    <span class="cwa-copy"><strong data-cwa-title>${esc(title)}</strong><small>${esc(hint)}</small></span>
    <span class="cwa-pct mono" data-cwa-pct>%${warmth.pct}</span>
  </div>`;
}

export function contextWindowFor(engine = '', model = '') {
  const m = String(model || '').toLowerCase();
  const e = String(engine || '').toLowerCase();
  if (/\[1m\]|1m\b/.test(m)) return 1_000_000;
  if (e === 'antigravity' || e === 'gemini' || /gemini/.test(m)) return 1_000_000;
  if (e === 'claude' || /claude/.test(m)) {
    if (/4[-.]6|4\.6|5[-.]5|sonnet-4-6|opus-4-6/.test(m)) return 1_000_000;
    return 200_000;
  }
  if (e === 'codex' || /codex|gpt-5|gpt-6|o3|o4/.test(m)) {
    if (/gpt-5\.[34]|5\.4|gpt-6/.test(m)) return 400_000;
    return 272_000;
  }
  return 200_000;
}

export function fmtTokens(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return (m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)) + 'M';
  }
  if (v >= 1000) {
    const k = v / 1000;
    return (k >= 100 ? k.toFixed(0) : k.toFixed(1)) + 'K';
  }
  return String(v);
}

export function fmtPct(ratio) {
  const p = Math.max(0, Math.min(100, (Number(ratio) || 0) * 100));
  if (p === 0) return '0%';
  if (p < 0.1) return '<0.1%';
  return p.toFixed(1) + '%';
}

function estimateTextTokens(text) {
  const len = String(text || '').length;
  return len ? Math.ceil(len / CHARS_PER_TOKEN) : 0;
}

// Eski kayıtlı yanıtlar (henüz reply.context alanı yokken) için usage'dan motor-doğru bağlam ve önbellek çıkarımı.
export function deriveTelemetryFromUsage(engine, u) {
  if (!u || typeof u !== 'object') return null;
  const num = v => Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0;
  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, reasoning = 0, contextTokens = 0;
  if (engine === 'claude') {
    input = num(u.input_tokens ?? u.input);
    output = num(u.output_tokens ?? u.output);
    cacheRead = num(u.cache_read_input_tokens ?? u.cacheReadInputTokens ?? u.cache?.read);
    cacheWrite = num(u.cache_creation_input_tokens ?? u.cacheCreationInputTokens ?? u.cache?.write);
    contextTokens = input + cacheRead + cacheWrite + output;
  } else if (engine === 'codex') {
    const totalIn = num(u.input_tokens ?? u.input ?? u.prompt_tokens);
    output = num(u.output_tokens ?? u.output ?? u.completion_tokens);
    cacheRead = Math.min(totalIn, num(u.cached_input_tokens ?? u.cache_read_input_tokens ?? u.prompt_tokens_details?.cached_tokens));
    input = Math.max(0, totalIn - cacheRead);
    contextTokens = totalIn + output;
  } else if (engine === 'opencode') {
    input = num(u.input ?? u.input_tokens);
    output = num(u.output ?? u.output_tokens);
    reasoning = num(u.reasoning);
    cacheRead = num(u.cache?.read ?? u.cache_read_input_tokens);
    cacheWrite = num(u.cache?.write ?? u.cache_creation_input_tokens);
    const rawTotal = num(u.total ?? u.total_tokens);
    contextTokens = rawTotal > 0 ? rawTotal : (input + cacheRead + cacheWrite + output + reasoning);
  } else {
    const totalIn = num(u.input_tokens ?? u.input ?? u.prompt_tokens ?? u.promptTokenCount);
    output = num(u.output_tokens ?? u.output ?? u.completion_tokens ?? u.candidatesTokenCount);
    cacheRead = num(u.cache_read_input_tokens ?? u.cached_input_tokens ?? u.cachedContentTokenCount ?? u.cache?.read);
    cacheWrite = num(u.cache_creation_input_tokens ?? u.cache?.write);
    const rawTotal = num(u.total_tokens ?? u.total ?? u.totalTokenCount);
    if (cacheRead > 0 && totalIn >= cacheRead && rawTotal > 0 && rawTotal <= totalIn + output + 50) {
      input = Math.max(0, totalIn - cacheRead);
      contextTokens = rawTotal;
    } else {
      input = totalIn;
      contextTokens = rawTotal > 0 ? rawTotal : (input + cacheRead + cacheWrite + output);
    }
  }
  const totalInput = input + cacheRead + cacheWrite;
  if (contextTokens <= 0 && totalInput <= 0) return null;
  return {
    engine,
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite,
    totalInput,
    cacheHitPct: totalInput > 0 ? Math.round((cacheRead / totalInput) * 100) : 0,
    contextTokens,
    reported: true
  };
}

function cleanMcpLabel(name) {
  const s = String(name || '').replace(/^katman_/, '').replace(/[-_]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'MCP';
}

function resolveCapabilities(s, engine, disabledList = []) {
  const info = s?.engines?.[engine] || {};
  const disabled = new Set(disabledList || []);
  const allSkillsOff = disabled.has('skills:*') || disabled.has('skill:*');
  const allPluginsOff = disabled.has('plugins:*') || disabled.has('plugin:*');
  const rawMcp = [...(info.mcp || [])];
  for (const extra of (s?.memoryMcp || [])) {
    if (extra?.name && !rawMcp.includes(extra.name)) rawMcp.push(extra.name);
  }
  const mcp = rawMcp.map(name => ({ name, label: cleanMcpLabel(name), active: !disabled.has('mcp:' + name) && !disabled.has(name) }));
  const skills = (info.skills || []).map(sk => {
    const name = typeof sk === 'string' ? sk : sk?.name || '';
    return { name, file: sk?.file || '', active: !allSkillsOff && !disabled.has('skills:' + name) && !disabled.has('skill:' + name) && !disabled.has(name) };
  }).filter(x => x.name);
  const plugins = (info.plugins || []).map(name => ({ name, active: !allPluginsOff && !disabled.has('plugins:' + name) && !disabled.has('plugin:' + name) && !disabled.has(name) }));
  return { info, mcp, skills, plugins, footprint: info.footprint || null };
}

export function computeContextSnapshot(s, opts = {}) {
  const { mode = 'normal', chat = null, council = null, target = '', session = '', selectedMember = '', now = Date.now() } = opts;
  const project = s?.project || '';
  const projectName = s?.projects?.find(p => p.folder === project)?.name || project.split(/[\\/]/).filter(Boolean).at(-1) || 'Proje';

  let engine = 'claude', model = '', effort = '', accessLabel = 'Kodlama', worktree = null, nativeId = '';
  let disabledList = [], instructionText = '', rolePromptText = '', messagesText = '', attachedFiles = [], attachedFolders = [];
  let telemetry = null, lastUpdatedAt = 0, completedTurns = 0, activeRuns = [];
  let team = null, members = [], focusAgent = null, customAgentsCount = 0, councilParticipants = [];
  let warmth = computeCacheWarmth(0, { now }), memberWarmth = [], compaction = { state: 'idle', count: 0, lastDoneAt: 0, time: 0, source: '', agent: '' };
  let lastTimings = null, warmSession = null, teamPhaseTimings = null;

  if (mode === 'council' && council) {
    councilParticipants = Array.isArray(council.participants) ? council.participants : [];
    const picked = councilParticipants.find(p => p.id === selectedMember) || councilParticipants.find(p => p.status === 'running') || councilParticipants[0] || null;
    engine = picked?.engine || 'claude';
    model = picked?.model || '';
    effort = picked?.effort || '';
    accessLabel = 'Salt okunur (Konsey)' + (council.contextOptions?.hooks === false ? ' · Hook kapalı' : '');
    nativeId = picked?.sessionId || '';
    disabledList = Array.isArray(picked?.disabled) ? picked.disabled : ['subagents:off'];
    instructionText = council.instruction || '';
    const msgs = (council.messages || []).filter(m => !picked || !m.by || m.by === picked.id);
    const priv = (picked && council.privateChats?.[picked.id]) || [];
    messagesText = [council.topic || '', ...msgs.map(m => String(m.text || '')), ...priv.map(m => String(m.text || ''))].join('\n');
    completedTurns = Number(picked?.turns) || 0;
    if (picked?.lastContext?.reported) {
      telemetry = { ...picked.lastContext, live: picked.status === 'running' };
    } else if (picked?.usage) {
      telemetry = deriveTelemetryFromUsage(engine, picked.usage);
    } else if (Number(picked?.tokens) > 0) {
      const tok = Number(picked.tokens);
      telemetry = { engine, input: tok, output: 0, cacheRead: 0, cacheWrite: 0, totalInput: tok, cacheHitPct: 0, contextTokens: tok, reported: true };
    }
    lastUpdatedAt = Number(picked?.lastActiveAt) || Number(telemetry?.updatedAt) || Number(council.updated) || 0;
    memberWarmth = councilParticipants.map(p => {
      const isBusy = p.status === 'running';
      const lastAt = Number(p.lastActiveAt) || Number(p.lastContext?.updatedAt) || 0;
      return {
        agent: { id: p.id, name: p.name, engine: p.engine },
        roleTop: p.name,
        name: p.model || registry[p.engine]?.name || p.engine,
        engineName: registry[p.engine]?.name || p.engine,
        lastActiveAt: lastAt,
        warmth: computeCacheWarmth(lastAt, { running: isBusy, startedAt: isBusy ? (Number(p.startedAt) || now) : 0, now })
      };
    });
    const focusEntry = picked ? memberWarmth.find(x => x.agent.id === picked.id) : memberWarmth[0];
    if (focusEntry) warmth = focusEntry.warmth;
    for (const p of councilParticipants) {
      if (p.status === 'running') {
        activeRuns.push({
          label: `${p.name}: ${p.liveStatus?.text || 'Düşünüyor'}`,
          since: Number(p.liveStatus?.since) || Number(p.startedAt) || now
        });
      }
    }
  } else if (mode === 'normal' && chat) {
    engine = chat.engine || 'claude';
    model = chat.model || '';
    effort = chat.effort || '';
    accessLabel = { read: 'Salt okunur', write: 'Kodlama', full: 'Tam erişim' }[chat.cliMode || 'write'] || 'Kodlama';
    worktree = chat.worktree || null;
    nativeId = chat.nativeSessionId || '';
    instructionText = chat.instruction || '';
    disabledList = Array.isArray(chat.disabled) ? chat.disabled : [];
    const msgs = chat.messages || [];
    messagesText = msgs.map(m => String(m.text || '')).join('\n');
    attachedFiles = msgs.flatMap(m => m.files || []);
    attachedFolders = [...new Set(msgs.flatMap(m => m.folders || []))];
    const doneReplies = msgs.filter(m => m.role === 'assistant' && !m.running);
    completedTurns = doneReplies.length;
    const liveReply = msgs.findLast(m => m.role === 'assistant' && m.running);
    const lastCtxReply = [...msgs].reverse().find(m => m.role === 'assistant' && (m.context?.reported || m.usage || m.tokens > 0));
    if (liveReply?.context?.reported) {
      telemetry = { ...liveReply.context, live: true };
    } else if (lastCtxReply?.context?.reported) {
      telemetry = { ...lastCtxReply.context };
    } else if (chat.lastContext?.reported) {
      telemetry = { ...chat.lastContext };
    } else if (lastCtxReply?.usage) {
      telemetry = deriveTelemetryFromUsage(lastCtxReply.engine || engine, lastCtxReply.usage);
    } else if (lastCtxReply?.tokens > 0) {
      telemetry = { engine, input: Number(lastCtxReply.tokens), output: 0, cacheRead: 0, cacheWrite: 0, totalInput: Number(lastCtxReply.tokens), cacheHitPct: 0, contextTokens: Number(lastCtxReply.tokens), reported: true };
    }
    if (liveReply?.context?.resolvedModel && !telemetry?.resolvedModel) {
      telemetry = { ...(telemetry || { reported: false }), resolvedModel: liveReply.context.resolvedModel, contextWindow: liveReply.context.contextWindow, runtimeMcpTools: liveReply.context.runtimeMcpTools, runtimeSysTools: liveReply.context.runtimeSysTools };
    }
    lastUpdatedAt = telemetry?.updatedAt || msgs.at(-1)?.time || chat.updatedAt || 0;
    const isRunning = (s.normalChatRunning || []).includes(chat.id);
    const liveStartAt = isRunning ? (Number(liveReply?.liveStatus?.since) || Number(liveReply?.time) || now) : 0;
    const lastDoneAt = Math.max(
      Number(telemetry?.updatedAt) || 0,
      Number(doneReplies.at(-1)?.time) || 0,
      Number(doneReplies.at(-1)?.steps?.at(-1)?.time) || 0,
      completedTurns > 0 ? (Number(chat.updatedAt) || 0) : 0
    );
    warmth = computeCacheWarmth(lastDoneAt, { running: isRunning, startedAt: liveStartAt, now });
    lastTimings = [...doneReplies].reverse().find(m => m?.timings)?.timings || null;
    warmSession = s?.sessionWarmth?.['normal:' + chat.id] || null;
    if (chat.compaction) {
      compaction = {
        state: chat.compaction.state || 'idle',
        count: Number(chat.compaction.count) || 0,
        lastDoneAt: Number(chat.compaction.lastDoneAt) || 0,
        time: Number(chat.compaction.time) || 0,
        source: String(chat.compaction.source || 'cli'),
        reason: String(chat.compaction.reason || ''),
        lastError: String(chat.compaction.lastError || ''),
        devamWritten: Boolean(chat.compaction.devamWritten),
        devamPath: String(chat.compaction.devamPath || ''),
        devamError: String(chat.compaction.devamError || ''),
        agent: ''
      };
    } else {
      const compSteps = msgs.flatMap(m => m.steps || []).filter(st => st?.type === 'turn-recover' || /Bağlam (?:otomatik olarak )?sıkıştırıldı/i.test(String(st?.title || '') + ' ' + String(st?.detail || '')));
      if (compSteps.length) {
        const last = compSteps.at(-1);
        compaction = { state: 'done', count: compSteps.length, lastDoneAt: Number(last.time) || 0, time: Number(last.time) || 0, source: last.type === 'turn-recover' ? 'recover' : 'cli', agent: '' };
      }
    }
    if (isRunning) {
      activeRuns.push({
        label: liveReply?.liveFocus?.text || liveReply?.liveStatus?.text || 'CLI yanıtı hazırlanıyor',
        since: liveReply?.liveStatus?.since || liveReply?.time || Date.now()
      });
    }
  } else {
    team = s?.teams?.find(t => t.id === target) || null;
    const person = s?.agents?.find(a => a.id === target) || null;
    members = team ? team.members.map(id => s.agents.find(a => a.id === id)).filter(Boolean) : (person ? [person] : []);
    focusAgent = team
      ? (selectedMember ? members.find(m => m.id === selectedMember) : null) || members.find(m => m.id === team.lead) || members[0] || null
      : person;
    engine = focusAgent?.engine || 'claude';
    model = focusAgent?.model || '';
    effort = focusAgent?.effort || '';
    disabledList = focusAgent?.disabled || [];
    const curSess = s?.sessions?.find(v => v.id === session && v.target === target);
    worktree = curSess?.worktree || null;
    instructionText = curSess?.instruction || '';
    const roleObj = focusAgent ? s?.roles?.find(r => r.id === focusAgent.role) : null;
    rolePromptText = [roleObj?.prompt || '', focusAgent?.instructions || ''].filter(Boolean).join('\n');
    // Mirrors profiles.runAccess: solo agents run with full access regardless of their stored team setting.
    const runAccess = focusAgent && !teamsOf(s, focusAgent.id).length ? 'full' : focusAgent?.access;
    accessLabel = runAccess === 'full' ? 'Tam erişim' : runAccess === 'read' ? 'Salt okunur' : 'Kodlama';
    const nativeEntries = Object.entries(s?.nativeSessions || {}).filter(([k]) => {
      try { const [owner, sess] = JSON.parse(k); return (owner === target || owner === focusAgent?.id) && sess === (session || '') } catch { return false }
    });
    nativeId = nativeEntries[0]?.[1] || '';

    const scopedMsgs = (s?.messages || []).filter(m => m.target === target && ((m.session ?? '') === (session || '')));
    const scopedTasks = (s?.tasks || []).filter(t => t.target === target && !t.queued && (t.session || '') === (session || ''));
    const scopedTaskIds = new Set(scopedTasks.map(t => t.id));
    const scopedFeed = (s?.feed || []).filter(f => scopedTaskIds.has(f.task));
    messagesText = scopedMsgs.map(m => String(m.text || '')).join('\n');
    attachedFiles = scopedTasks.flatMap(t => t.files || []);
    attachedFolders = [...new Set(scopedTasks.flatMap(t => t.folders || []))];
    const metrics = scopedTasks.flatMap(t => t.metrics || []);
    const filteredMetrics = team && selectedMember ? metrics.filter(m => m.agent === selectedMember) : metrics;
    completedTurns = filteredMetrics.length || scopedTasks.filter(t => t.status === 'Bitti').length;

    const latestTaskWithCtx = [...scopedTasks].reverse().find(t => {
      if (focusAgent && t.contextByAgent?.[focusAgent.id]?.reported) return true;
      return !selectedMember && t.contextByAgent && Object.values(t.contextByAgent).some(c => c?.reported);
    });
    const liveTask = scopedTasks.find(t => (s.running || []).includes(t.id));
    const liveAgentCtx = liveTask?.contextByAgent?.[focusAgent?.id];
    if (liveAgentCtx?.reported) {
      telemetry = { ...liveAgentCtx, live: true };
    } else if (latestTaskWithCtx) {
      const picked = (focusAgent && latestTaskWithCtx.contextByAgent?.[focusAgent.id]) || Object.values(latestTaskWithCtx.contextByAgent).find(c => c?.reported);
      if (picked) telemetry = { ...picked };
    } else if (filteredMetrics.length) {
      const lastM = filteredMetrics.at(-1);
      const tok = Number(lastM?.contextTokens || lastM?.tokens) || 0;
      if (tok > 0) {
        const cRead = Number(lastM?.cacheRead) || 0, cWrite = Number(lastM?.cacheWrite) || 0;
        const inp = lastM?.input != null ? Number(lastM.input) : Math.max(0, tok - cRead - cWrite - (Number(lastM?.output) || 0));
        const out = Number(lastM?.output) || 0;
        const totIn = inp + cRead + cWrite;
        telemetry = { engine: lastM.engine || engine, input: inp, output: out, cacheRead: cRead, cacheWrite: cWrite, totalInput: totIn, cacheHitPct: lastM?.cacheHitPct ?? (totIn > 0 ? Math.round((cRead / totIn) * 100) : 0), contextTokens: tok, contextWindow: lastM?.contextWindow || null, resolvedModel: lastM?.resolvedModel || '', reported: true };
      }
    }
    lastUpdatedAt = telemetry?.updatedAt || scopedMsgs.at(-1)?.time || scopedTasks.at(-1)?.created || 0;
    customAgentsCount = (s?.agents || []).filter(a => a.enabled).length;

    const lastActiveFor = agentId => {
      let best = 0;
      for (const t of scopedTasks) {
        const ct = Number(t.contextByAgent?.[agentId]?.updatedAt) || 0;
        if (ct > best) best = ct;
      }
      for (const f of scopedFeed) {
        if (f.agent === agentId && (f.type === 'turn-end' || f.type === 'done' || f.type === 'cli')) {
          const ft = Number(f.time) || 0;
          if (ft > best) best = ft;
        }
      }
      for (const m of scopedMsgs) {
        if (m.who === agentId) {
          const mt = Number(m.time) || 0;
          if (mt > best) best = mt;
        }
      }
      if (!best && scopedTasks.some(t => (t.metrics || []).some(mm => mm.agent === agentId))) {
        const mt = Math.max(...scopedTasks.filter(t => (t.metrics || []).some(mm => mm.agent === agentId)).map(t => Number(t.created) || 0));
        if (mt > best) best = mt;
      }
      return best;
    };

    memberWarmth = members.map(m => {
      const md = memberDisplay(s, m, team);
      const isBusy = Boolean(s?.busy?.[m.id]);
      const busySince = isBusy ? (Number(s?.busy?.[m.id]?.since) || now) : 0;
      const lastAt = lastActiveFor(m.id);
      return {
        agent: m,
        roleTop: md.roleTop,
        name: m.name,
        engineName: registry[m.engine]?.name || m.engine,
        lastActiveAt: lastAt,
        warmth: computeCacheWarmth(lastAt, { running: isBusy, startedAt: busySince, now })
      };
    });
    const focusEntry = focusAgent ? memberWarmth.find(x => x.agent.id === focusAgent.id) : memberWarmth[0];
    if (focusEntry) warmth = focusEntry.warmth;
    lastTimings = [...filteredMetrics].reverse().find(m => m?.timings)?.timings || null;
    if (focusAgent) warmSession = s?.sessionWarmth?.['agent:' + target + ':' + (session || '') + ':' + focusAgent.id] || null;
    if (team) {
      const latestTeamTask = [...scopedTasks].reverse().find(t => (t.metrics || []).some(m => m?.timings && m.stage) || t.teamTimings);
      if (latestTeamTask) {
        const phases = { plan: 0, job: 0, qa: 0, review: 0, planCount: 0, jobCount: 0, qaCount: 0, reviewCount: 0, firstJobStartMs: Number(latestTeamTask.teamTimings?.firstJobStartMs) || 0 };
        for (const m of latestTeamTask.metrics || []) {
          const dur = Number(m?.timings?.totalMs) || 0;
          if (!dur || !m.stage) continue;
          if (m.stage === 'plan') { phases.plan += dur; phases.planCount++ }
          else if (m.stage === 'job') { phases.job += dur; phases.jobCount++ }
          else if (m.stage === 'qa') { phases.qa += dur; phases.qaCount++ }
          else if (m.stage === 'review') { phases.review += dur; phases.reviewCount++ }
        }
        if (phases.planCount || phases.jobCount || phases.qaCount || phases.reviewCount || phases.firstJobStartMs) teamPhaseTimings = phases;
      }
    }

    const compMap = s?.compactionState || {};
    const memberComp = selectedMember ? compMap[JSON.stringify([target, session || '', selectedMember])] : null;
    const runningMemberComp = members.map(m => compMap[JSON.stringify([target, session || '', m.id])]).find(c => c?.state === 'running');
    const sessComp = compMap[JSON.stringify([target, session || ''])];
    const pickedComp = (selectedMember ? memberComp : (runningMemberComp || sessComp || memberComp));
    if (pickedComp) {
      compaction = {
        state: pickedComp.state || 'idle',
        count: Number(pickedComp.count) || 0,
        lastDoneAt: Number(pickedComp.lastDoneAt) || 0,
        time: Number(pickedComp.time) || 0,
        source: String(pickedComp.source || 'cli'),
        reason: String(pickedComp.reason || ''),
        lastError: String(pickedComp.lastError || ''),
        devamWritten: Boolean(pickedComp.devamWritten),
        devamPath: String(pickedComp.devamPath || ''),
        devamError: String(pickedComp.devamError || ''),
        agent: String(pickedComp.agent || '')
      };
    } else {
      const ledgerSum = s?.ledgerSummaries?.[target + '|' + (session || '')];
      const compEvents = scopedFeed.filter(f => f.type === 'ledger' || f.type === 'turn-recover' || /Bağlam (?:otomatik olarak )?sıkıştırıldı/i.test(String(f.title || '') + ' ' + String(f.detail || '')));
      if (compEvents.length) {
        const last = compEvents.at(-1);
        compaction = { state: 'done', count: compEvents.length, lastDoneAt: Number(last.time) || 0, time: Number(last.time) || 0, source: last.type === 'ledger' ? 'ledger' : last.type === 'turn-recover' ? 'recover' : 'cli', agent: String(last.agent || '') };
      } else if (ledgerSum?.time) {
        compaction = { state: 'done', count: 1, lastDoneAt: Number(ledgerSum.time) || 0, time: Number(ledgerSum.time) || 0, source: 'ledger', agent: team?.lead || '' };
      }
    }

    for (const m of members) {
      const b = s?.busy?.[m.id];
      if (b) activeRuns.push({ label: (team ? m.name + ': ' : '') + (b.activity || b.stage || 'Çalışıyor'), since: b.since || Date.now() });
    }
  }

  for (const term of (s?.terminals || [])) {
    if (!term.closed && term.working) activeRuns.push({ label: 'Terminal · ' + (term.label || term.engine || 'Kabuk'), since: term.workSince || term.startedAt || Date.now() });
  }

  const caps = resolveCapabilities(s, engine, disabledList);
  const activeMcp = caps.mcp.filter(m => m.active);
  const activeSkills = caps.skills.filter(sk => sk.active);
  const activePlugins = caps.plugins.filter(p => p.active);
  const graphMcpActive = activeMcp.filter(m => ['codegraph', 'codebase-memory-mcp', 'graft'].includes(m.name.toLowerCase())).map(m => m.name);
  const heavyMcpActive = activeMcp.filter(m => ['rea', 'testsprite', 'context-mode', 'token-savior'].includes(m.name.toLowerCase())).map(m => m.name);
  const effectiveModel = telemetry?.resolvedModel || model;
  const windowSize = Number(telemetry?.contextWindow) > 0 ? Number(telemetry.contextWindow) : contextWindowFor(engine, effectiveModel);

  // Diskteki gerçek dosya boyutlarından (CLAUDE.md, AGENTS.md, MEMORY.md, SKILL.md başlıkları) taban ölçüm
  // Yalnız proje bağlamı açıksa (Claude) kullanıcı düzeyi talimat dosyaları sabit yüke girmez.
  const userContextOff = engine === 'claude' && (disabledList || []).includes('context:user');
  const diskMemFiles = (caps.footprint?.memoryFiles || []).filter(f => !(userContextOff && (f.scope === 'user' || String(f.name || '').startsWith('~/'))));
  const memoryNotes = (s?.notes || []).filter(n => n?.text || n?.body);
  const diskMemTokens = diskMemFiles.reduce((sum, f) => sum + (Number(f.tokens) || 0), 0);
  const rawNoteTokens = memoryNotes.reduce((sum, n) => sum + estimateTextTokens(n.text || n.body || ''), 0);
  const hasDiskMemoryMd = diskMemFiles.some(f => /MEMORY\.md|Proje Hafızası/i.test(String(f.name || '')));
  const noteBudgetCap = Number(s?.memoryBudget) || 1200;
  // Tüm hafıza arşivini değil, oturum başına enjeksiyon bütçesiyle sınırlı payı say.
  const noteTokens = hasDiskMemoryMd ? Math.min(rawNoteTokens, noteBudgetCap) : Math.min(rawNoteTokens, noteBudgetCap * 2);
  const memoryTokens = diskMemTokens + noteTokens;

  const sysPromptTokens = Math.max(1200, estimateTextTokens(instructionText) + estimateTextTokens(rolePromptText) + 1200);
  const mcpToolCount = Number(telemetry?.runtimeMcpTools) || 0;
  const sysToolCount = Number(telemetry?.runtimeSysTools) || 0;
  const sysToolsTokens = sysToolCount > 0 ? sysToolCount * 480 : (engine === 'gemini' ? 5800 : engine === 'claude' ? 7600 : 4800);
  const mcpTokens = mcpToolCount > 0 ? mcpToolCount * 380 : (activeMcp.length * 1650);
  const skillsTokens = caps.footprint?.skillsHeaderTokens > 0
    ? Math.round(caps.footprint.skillsHeaderTokens * (caps.skills.length ? activeSkills.length / caps.skills.length : 1))
    : Math.min(18000, activeSkills.length * 110);
  const agentsTokens = customAgentsCount ? Math.min(6000, customAgentsCount * 320) : 0;
  const filesTokens = attachedFiles.length * 650 + attachedFolders.length * 320;
  const estMessagesTokens = estimateTextTokens(messagesText);

  const reported = Boolean(telemetry?.reported && Number(telemetry.contextTokens) > 0);
  const rawOverhead = mcpTokens + memoryTokens + sysPromptTokens + sysToolsTokens + skillsTokens + agentsTokens + filesTokens;

  let usedTokens = 0, messagesTokens = estMessagesTokens;
  let segMcp = mcpTokens, segMem = memoryTokens, segSysP = sysPromptTokens, segSysT = sysToolsTokens, segSkills = skillsTokens, segAgents = agentsTokens, segFiles = filesTokens;

  if (reported) {
    // CLI'dan gelen GERÇEK toplam bağlam penceresi kullanımı!
    usedTokens = Math.min(windowSize, Number(telemetry.contextTokens));
    if (rawOverhead + estMessagesTokens > usedTokens && rawOverhead > 0) {
      // Alt kategoriler gerçek toplamı asla aşmasın; mesaj payını koruyarak oranla
      const availForOverhead = Math.max(0, usedTokens - Math.min(estMessagesTokens, Math.round(usedTokens * 0.45)));
      const scale = availForOverhead / rawOverhead;
      segMcp = Math.round(segMcp * scale);
      segMem = Math.round(segMem * scale);
      segSysP = Math.round(segSysP * scale);
      segSysT = Math.round(segSysT * scale);
      segSkills = Math.round(segSkills * scale);
      segAgents = Math.round(segAgents * scale);
      segFiles = Math.round(segFiles * scale);
    }
    const scaledOverhead = segMcp + segMem + segSysP + segSysT + segSkills + segAgents + segFiles;
    messagesTokens = Math.max(0, usedTokens - scaledOverhead);
  } else {
    usedTokens = Math.min(windowSize, estMessagesTokens + rawOverhead);
  }

  const segments = [
    { id: 'messages', label: 'Mesajlar', tokens: messagesTokens, color: '#3b82f6' },
    { id: 'mcp', label: 'MCP araçları', tokens: segMcp, color: '#f97316', count: mcpToolCount || activeMcp.length },
    { id: 'memory', label: 'Hafıza dosyaları', tokens: segMem, color: '#10b981', count: diskMemFiles.length + memoryNotes.length },
    { id: 'sysprompt', label: 'Sistem talimatı', tokens: segSysP, color: '#eab308' },
    { id: 'systools', label: 'Sistem araçları', tokens: segSysT, color: '#94a3b8' },
    ...(segAgents ? [{ id: 'agents', label: 'Özel ajanlar', tokens: segAgents, color: '#38bdf8', count: customAgentsCount }] : []),
    ...(segSkills ? [{ id: 'skills', label: 'Beceriler (Skills)', tokens: segSkills, color: '#a78bfa', count: activeSkills.length }] : []),
    ...(segFiles ? [{ id: 'files', label: 'Ekli bağlam', tokens: segFiles, color: '#ec4899', count: attachedFiles.length + attachedFolders.length }] : [])
  ];

  const bufferTokens = Math.round(windowSize * BUFFER_RATIO);
  const freeTokens = Math.max(0, windowSize - usedTokens - bufferTokens);
  const usedRatio = windowSize > 0 ? Math.min(1, usedTokens / windowSize) : 0;

  return {
    mode,
    project,
    projectName,
    engine,
    engineName: registry[engine]?.name || engine,
    model: effectiveModel,
    effort,
    accessLabel,
    worktree,
    nativeId,
    team,
    members,
    focusAgent,
    selectedMember,
    windowSize,
    usedTokens,
    bufferTokens,
    freeTokens,
    usedRatio,
    usedPct: Math.round(usedRatio * 100),
    reported,
    live: Boolean(telemetry?.live),
    cache: {
      reported,
      input: Number(telemetry?.input) || 0,
      output: Number(telemetry?.output) || 0,
      reasoning: Number(telemetry?.reasoning) || 0,
      cacheRead: Number(telemetry?.cacheRead) || 0,
      cacheWrite: Number(telemetry?.cacheWrite) || 0,
      totalInput: Number(telemetry?.totalInput) || 0,
      hitPct: Number(telemetry?.cacheHitPct) || 0
    },
    segments,
    mcp: caps.mcp,
    activeMcp,
    runtimeMcpTools: mcpToolCount,
    diskMemFiles,
    skills: activeSkills,
    plugins: activePlugins,
    attachedFiles,
    attachedFolders,
    memoryNotes,
    activeRuns,
    completedTurns,
    lastUpdatedAt,
    warmth,
    memberWarmth,
    compaction,
    lastTimings,
    warmSession,
    teamPhaseTimings,
    graphMcpActive,
    heavyMcpActive,
    quota: caps.info?.quota || null
  };
}

export function inspectorTabBar(activeTab = 'status', usedPct = 0) {
  const isCtx = activeTab === 'context';
  return `<div class="insp-tabs" role="tablist" aria-label="Sağ panel sekmeleri">
    <button type="button" role="tab" class="insp-tab${!isCtx ? ' is-active' : ''}" data-action="inspectorTab" data-tab="status" aria-selected="${!isCtx}">${icon('activity')}<span>Durum</span></button>
    <button type="button" role="tab" class="insp-tab${isCtx ? ' is-active' : ''}" data-action="inspectorTab" data-tab="context" aria-selected="${isCtx}">${icon('layers')}<span>Bağlam</span><em class="insp-tab-pct">${usedPct}%</em></button>
  </div>`;
}

const CHECKPOINT_MODES = [['off', 'Kapalı'], ['local', 'Yerel özet (hızlı)'], ['agent', 'Ajanın kendi modeli'], ['model', 'Seçilen motor/model']];
export function checkpointSettingsHtml(s, isTeam = false) {
  const cfg = s?.compactionCheckpoint || { normal: 'local', team: 'local', engine: '', model: '' };
  const field = isTeam ? 'team' : 'normal';
  const opts = CHECKPOINT_MODES.map(([v, l]) => `<option value="${v}"${cfg[field] === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const engineOpts = [['', 'Ajanın motoru'], ...Object.entries(registry).map(([k, r]) => [k, r.name])]
    .map(([v, l]) => `<option value="${esc(v)}"${(cfg.engine || '') === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const modelRow = cfg[field] === 'model' ? `<label class="ctx-ccp-row"><span>Motor</span><select data-ccp="engine">${engineOpts}</select></label>
    <label class="ctx-ccp-row"><span>Model</span><input data-ccp="model" type="text" maxlength="120" placeholder="varsayılan" value="${esc(cfg.model || '')}"></label>` : '';
  return `<div class="ctx-ccp" title="Bağlam sıkıştırılmadan önce kaldığın yer hafızaya oturum notu olarak kaydedilir">
    <label class="ctx-ccp-row"><span>Sıkıştırma öncesi hafıza notu (${isTeam ? 'ekip' : 'sohbet/ajan'})</span><select data-ccp="${field}">${opts}</select></label>
    ${modelRow}
  </div>`;
}

export function contextInspectorHtml(s, opts = {}) {
  const ctx = computeContextSnapshot(s, opts);
  const memberStrip = ctx.mode === 'council' && Array.isArray(opts.council?.participants) && opts.council.participants.length > 0
    ? `<div class="ctx-member-strip" role="group" aria-label="Konsey motor bağlamı">
      ${opts.council.participants.map(p => {
      const sub = computeContextSnapshot(s, { ...opts, selectedMember: p.id });
      const isSel = (ctx.selectedMember || opts.council.participants[0]?.id) === p.id;
      return `<button type="button" class="ctx-member-pill${isSel ? ' is-active' : ''}" data-cn="ctxMember" data-id="${esc(p.id)}" title="${esc(p.name + ' · ' + (p.model || registry[p.engine]?.name || p.engine))}">${mark(p.engine)}<span>${esc(p.name)}</span><em>${sub.usedPct}%</em></button>`;
    }).join('')}
    </div>`
    : (ctx.team && ctx.members.length > 1 ? `<div class="ctx-member-strip" role="group" aria-label="Üye bağlam seçimi">
    <button type="button" class="ctx-member-pill${!ctx.selectedMember ? ' is-active' : ''}" data-action="inspectorMember" data-member="">${icon('users')}<span>Ekip</span></button>
    ${ctx.members.map(m => {
      const md = memberDisplay(s, m, ctx.team);
      const sub = computeContextSnapshot(s, { ...opts, selectedMember: m.id });
      return `<button type="button" class="ctx-member-pill${ctx.selectedMember === m.id ? ' is-active' : ''}" data-action="inspectorMember" data-member="${esc(m.id)}" title="${esc(md.roleTop + ' · ' + md.nameBottom + ' (' + registry[m.engine]?.name + ')')}">${avatar(m)}<span>${esc(m.name)}</span><em>${sub.usedPct}%</em></button>`;
    }).join('')}
  </div>`: '');

  const barSegments = ctx.segments.filter(seg => seg.tokens > 0).map(seg => {
    const pct = Math.max(0.6, (seg.tokens / ctx.windowSize) * 100);
    return `<span class="ctx-bar-seg" style="width:${pct.toFixed(2)}%;background:${seg.color}" title="${esc(seg.label + ': ' + fmtTokens(seg.tokens) + ' (' + fmtPct(seg.tokens / ctx.windowSize) + ')')}"></span>`;
  }).join('');

  const rowsHtml = ctx.segments.map(seg => `<div class="ctx-row">
    <span class="ctx-row-name"><i class="ctx-swatch" style="background:${seg.color}"></i><span>${esc(seg.label)}</span></span>
    <span class="ctx-row-val mono">${fmtTokens(seg.tokens)}</span>
    <span class="ctx-row-pct mono">${fmtPct(seg.tokens / ctx.windowSize)}</span>
  </div>`).join('');

  const cache = ctx.cache;
  const warmth = ctx.warmth;
  const isTeamWarmth = Boolean(ctx.team && ctx.memberWarmth.length > 0);

  const renderSingleWarmth = () => {
    const w = warmth;
    const cls = `is-${w.level}`;
    return `<div class="ctx-warmth-box" data-warmth-card data-warmth-expires="${w.expiresAt || 0}" data-warmth-running="${w.level === 'live' ? '1' : '0'}">
      <div class="ctx-warmth-head">
        <span class="ctx-warmth-title">${icon('flame')}<span>Isınma durumu</span></span>
        <span class="ctx-warmth-pill ${cls} mono" data-warmth-pill>${esc(w.label)}</span>
      </div>
      <div class="ctx-warmth-bar ${cls}" data-warmth-bar role="progressbar" aria-valuenow="${w.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Önbellek ısısı">
        <i style="width:${w.pct}%"></i>
      </div>
      <div class="ctx-warmth-meta">
        <span>Son tur: <em data-warmth-age>${esc(w.elapsedText)}</em></span>
        <span class="mono" data-warmth-remain>${esc(w.remainText)}</span>
      </div>
    </div>`;
  };

  const renderTeamWarmth = () => {
    const liveOrHot = ctx.memberWarmth.filter(x => x.warmth.level === 'live' || x.warmth.level === 'hot').length;
    const warmCnt = ctx.memberWarmth.filter(x => x.warmth.level === 'warm' || x.warmth.level === 'cooling').length;
    const coldCnt = ctx.memberWarmth.filter(x => x.warmth.level === 'cold').length;
    const summaryParts = [
      liveOrHot ? `${liveOrHot} sıcak` : '',
      warmCnt ? `${warmCnt} ılık` : '',
      coldCnt ? `${coldCnt} soğudu` : ''
    ].filter(Boolean);
    const summaryText = summaryParts.length ? summaryParts.join(' · ') : 'Bekliyor';
    const summaryTone = coldCnt ? 'is-cold' : liveOrHot ? 'is-hot' : warmCnt ? 'is-warm' : 'is-idle';
    const rows = ctx.memberWarmth.map(entry => {
      const w = entry.warmth;
      const cls = `is-${w.level}`;
      const selected = ctx.selectedMember === entry.agent.id;
      return `<button type="button" class="ctx-warmth-member${selected ? ' is-selected' : ''}" data-action="inspectorMember" data-member="${esc(entry.agent.id)}" title="${esc(entry.roleTop + ' · ' + entry.name + ' (' + entry.engineName + ') · ' + w.label)}">
        <div class="ctx-wm-top">
          <span class="ctx-wm-who">${avatar(entry.agent)}<span class="ctx-wm-names"><strong>${esc(entry.roleTop)}</strong><small>${esc(entry.name)} · ${esc(entry.engineName)}</small></span></span>
          <span class="ctx-warmth-pill ${cls} mono">${esc(w.shortLabel)}</span>
        </div>
        <div class="ctx-warmth-bar is-thin ${cls}"><i style="width:${w.pct}%"></i></div>
        <div class="ctx-wm-meta"><span>${esc(w.elapsedText)}</span><span class="mono">${esc(w.remainText)}</span></div>
      </button>`;
    }).join('');
    return `<div class="ctx-warmth-box is-team">
      <div class="ctx-warmth-head">
        <span class="ctx-warmth-title">${icon('flame')}<span>Ekip ısınma durumu</span></span>
        <span class="ctx-warmth-pill ${summaryTone} mono">${esc(summaryText)}</span>
      </div>
      <div class="ctx-warmth-list">${rows}</div>
    </div>`;
  };

  const warmthHtml = isTeamWarmth ? renderTeamWarmth() : renderSingleWarmth();

  const comp = ctx.compaction || { state: 'idle', count: 0 };
  const compSourceLabel = { cli: 'CLI otomatik', ledger: 'Oturum defteri', recover: 'Oturum yenileme', 'cache-early': '5 dk kala erken sıkıştırma', 'cache-expiry': '60 dk önbellek sayacı' }[comp.source] || 'Otomatik';
  const compAgentName = comp.agent ? (s?.agents?.find(a => a.id === comp.agent)?.name || '') : '';
  const compTimeLabel = comp.lastDoneAt ? new Date(comp.lastDoneAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
  const compRunning = comp.state === 'running';
  const compFailed = comp.state === 'failed';
  const compUnsupported = comp.state === 'unsupported';
  const compDone = !compRunning && !compFailed && !compUnsupported && comp.count > 0;
  const coldMembers = isTeamWarmth ? ctx.memberWarmth.filter(x => x.warmth.level === 'cold') : [];
  const coldHint = isTeamWarmth && coldMembers.length
    ? `${coldMembers.map(x => x.roleTop).slice(0, 2).join(', ')} soğudu; yeni turda önbellek yeniden ısıtılır.`
    : (!isTeamWarmth && warmth.level === 'cold'
      ? 'Önbellek 1 saatlik pencereyi aştığı için soğudu; yeni turda bağlam yeniden ısıtılır.'
      : '');
  const canManualCompact = ctx.mode !== 'normal' && ctx.mode !== 'council' && !ctx.activeRuns.length && ctx.completedTurns > 0;

  const compactionHtml = `<div class="ctx-compact-box${compRunning ? ' is-running' : compFailed ? ' is-error' : compDone ? ' is-done' : compUnsupported ? ' is-warn' : ''}">
    <div class="ctx-compact-head">
      <span class="ctx-compact-title">${icon('layers')}<span>Otomatik sıkıştırma</span></span>
      ${compRunning
      ? `<span class="ctx-compact-badge is-running"><i class="ctx-pulse-dot"></i>Sıkıştırılıyor…</span>`
      : compFailed
        ? `<span class="ctx-compact-badge is-error">Sıkıştırma hatası</span>`
        : compUnsupported
          ? `<span class="ctx-compact-badge is-ready">Programatik destek yok</span>`
          : compDone
            ? `<span class="ctx-compact-badge is-done mono">Sıkıştırıldı · ${esc(compTimeLabel)} (${comp.count}×)</span>`
            : `<span class="ctx-compact-badge is-ready">Otomatik hazır</span>`}
    </div>
    <div class="ctx-compact-desc">
      ${compRunning
      ? `${esc(compAgentName ? compAgentName + ' devam.md güncelleyip bağlamı sıkıştırıyor…' : 'devam.md güncellenip bağlam otomatik sıkıştırılıyor…')} (${esc(compSourceLabel)})`
      : compFailed
        ? `${esc(comp.lastError || 'Sıkıştırma doğrulanamadı.')}${comp.devamWritten ? ' Kaldığın yer devam.md dosyasına kaydedildi.' : ''}`
        : compUnsupported
          ? `${esc(comp.reason || 'Bu CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.')}${comp.devamWritten ? ' Kaldığın yer devam.md dosyasına kaydedildi.' : ''}`
          : compDone
            ? `Kaynak: ${esc(compSourceLabel)}${compAgentName ? ' · ' + esc(compAgentName) : ''}${comp.devamWritten ? ' · devam.md güncel' : ''}.${comp.devamError ? ' devam.md uyarısı: ' + esc(comp.devamError) + '.' : ''} Süre dolmadan 5 dk kala veya pencere doluluğunda otomatik çalışır.`
            : `Bağlam penceresi dolduğunda veya önbellek süresi dolmadan 5 dk kala devam.md güncellenip otomatik sıkıştırma yapılır (tampon %${Math.round(BUFFER_RATIO * 1000) / 10}).`}
    </div>
    ${coldHint ? `<div class="ctx-compact-cold-note">${esc(coldHint)}</div>` : ''}
    ${canManualCompact ? `<div class="ctx-compact-actions"><button type="button" class="ctx-compact-btn" data-action="sessionCompact" title="Mevcut geçmişi özetleyip temiz bir devam oturumu açar">${icon('sparkles')}<span>Şimdi özetle</span></button></div>` : ''}
    ${checkpointSettingsHtml(s, ctx.team)}
  </div>`;

  const fmtSec = ms => {
    const n = Math.max(0, Number(ms) || 0);
    return n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} sn`;
  };
  const perfNotes = [];
  if ((ctx.graphMcpActive || []).length >= 2) perfNotes.push(`${ctx.graphMcpActive.length} kod grafiği MCP'si aynı anda açık (${ctx.graphMcpActive.join(', ')})`);
  if ((ctx.heavyMcpActive || []).length) perfNotes.push(`Ağır/özel MCP aktif (${ctx.heavyMcpActive.join(', ')})`);
  const perfHtml = (ctx.lastTimings || ctx.warmSession || perfNotes.length) ? `<div class="ctx-perf-box">
    <div class="ctx-perf-head">
      <span class="ctx-compact-title">${icon('zap')}<span>Hız ve süre dökümü</span></span>
      ${ctx.warmSession?.state === 'ready'
      ? `<span class="ctx-compact-badge is-done">Sıcak oturum</span>`
      : ctx.warmSession?.state === 'warming'
        ? `<span class="ctx-compact-badge is-running">Hazırlanıyor…</span>`
        : ctx.lastTimings?.warmHit
          ? `<span class="ctx-compact-badge is-done">Sıcak tur</span>`
          : `<span class="ctx-compact-badge is-ready">Soğuk tur</span>`}
    </div>
    ${ctx.lastTimings ? `<div class="ctx-perf-grid mono">
      <span>Başlatma: <b>${esc(ctx.lastTimings.warmHit ? '0 ms (sıcak)' : fmtSec(ctx.lastTimings.startupMs))}</b></span>
      <span>İlk yanıt: <b>${esc(fmtSec(ctx.lastTimings.firstVisibleMs))}</b></span>
      <span>Araçlar: <b>${esc(fmtSec(ctx.lastTimings.toolTimeMs))} (${ctx.lastTimings.toolCount || 0})</b></span>
      <span>Toplam: <b>${esc(fmtSec(ctx.lastTimings.totalMs))}</b></span>
    </div>${ctx.lastTimings.mcpFailedCount ? `<div class="ctx-perf-note">Başlangıçta ${ctx.lastTimings.mcpFailedCount} MCP sunucusu bağlanamadı.</div>` : ''}${ctx.lastTimings.repeatedTools ? `<div class="ctx-perf-note">Son turda ${ctx.lastTimings.repeatedTools} tekrarlanan araç çağrısı görüldü.</div>` : ''}` : ''}
    ${ctx.teamPhaseTimings ? `<div class="ctx-perf-phases mono">
      ${ctx.teamPhaseTimings.planCount ? `<span>Plan: <b>${esc(fmtSec(ctx.teamPhaseTimings.plan))}</b></span>` : ''}
      ${ctx.teamPhaseTimings.firstJobStartMs ? `<span>İlk üye: <b>${esc(fmtSec(ctx.teamPhaseTimings.firstJobStartMs))}</b></span>` : ''}
      ${ctx.teamPhaseTimings.jobCount ? `<span>Üyeler (${ctx.teamPhaseTimings.jobCount}): <b>${esc(fmtSec(ctx.teamPhaseTimings.job))}</b></span>` : ''}
      ${ctx.teamPhaseTimings.qaCount ? `<span>QA: <b>${esc(fmtSec(ctx.teamPhaseTimings.qa))}</b></span>` : ''}
      ${ctx.teamPhaseTimings.reviewCount ? `<span>İnceleme: <b>${esc(fmtSec(ctx.teamPhaseTimings.review))}</b></span>` : ''}
    </div>`: ''}
    ${perfNotes.length ? `<div class="ctx-perf-warn">${esc(perfNotes.join(' · '))}. Araçlar > Yalın Kodlama ile hızlandırabilirsin.</div>` : ''}
  </div>`: '';

  const cacheHtml = cache.reported
    ? `<section class="ctx-section ctx-cache-sec">
      <header class="ctx-sec-head">
        <h3>Önbellek (Cache)</h3>
        <span class="ctx-cache-hit${cache.hitPct >= 50 ? ' is-good' : cache.hitPct > 0 ? ' is-mid' : ''} mono">%${cache.hitPct} isabet</span>
      </header>
      <div class="ctx-cache-bar" role="progressbar" aria-valuenow="${cache.hitPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Önbellek isabet oranı">
        <i style="width:${Math.min(100, cache.hitPct)}%"></i>
      </div>
      <div class="ctx-cache-grid">
        <div class="ctx-cache-cell"><span>Okuma</span><strong class="mono is-read">${fmtTokens(cache.cacheRead)}</strong></div>
        <div class="ctx-cache-cell"><span>Yazma</span><strong class="mono is-write">${fmtTokens(cache.cacheWrite)}</strong></div>
        <div class="ctx-cache-cell"><span>Yeni girdi</span><strong class="mono">${fmtTokens(cache.input)}</strong></div>
        <div class="ctx-cache-cell"><span>Çıktı</span><strong class="mono">${fmtTokens(cache.output)}</strong></div>
      </div>
      ${warmthHtml}
      ${compactionHtml}
      ${perfHtml}
    </section>`
    : `<section class="ctx-section ctx-cache-sec">
      <header class="ctx-sec-head"><h3>Önbellek (Cache)</h3><span class="ctx-source-tag">Bekleniyor</span></header>
      <div class="ctx-empty-note">İlk yanıt tamamlandığında CLI önbellek okuma/yazma ve isabet oranı burada gerçek veriyle görünür.</div>
      ${warmthHtml}
      ${compactionHtml}
      ${perfHtml}
    </section>`;

  const detailRow = (label, count, items) => {
    if (!count) return '';
    return `<details class="ctx-detail-row"><summary><span class="ctx-detail-lbl">${icon('chevron-right')}<span>${esc(label)}</span></span><span class="ctx-detail-cnt mono">${count}</span></summary><div class="ctx-detail-body">${items.map(it => `<span class="ctx-detail-chip">${esc(it)}</span>`).join('')}</div></details>`;
  };

  const drilldowns = [
    detailRow('MCP araçları', ctx.runtimeMcpTools || ctx.activeMcp.length, ctx.activeMcp.map(m => m.label)),
    detailRow('Hafıza dosyaları', ctx.diskMemFiles.length, ctx.diskMemFiles.map(f => `${f.name} (${fmtTokens(f.tokens)})`)),
    detailRow('Beceriler (Skills)', ctx.skills.length, ctx.skills.slice(0, 40).map(sk => sk.name)),
    detailRow('Eklentiler', ctx.plugins.length, ctx.plugins.map(p => p.name)),
    detailRow('Ekli dosyalar', ctx.attachedFiles.length + ctx.attachedFolders.length, [...ctx.attachedFiles.map(f => f.name || f.path), ...ctx.attachedFolders])
  ].filter(Boolean).join('');

  const visibleMcp = ctx.mcp.slice(0, 5);
  const extraMcp = ctx.mcp.slice(5);
  const renderMcpRow = m => `<div class="ctx-conn-row${m.active ? '' : ' is-off'}">
    <span class="ctx-conn-ico">${icon('plug')}</span>
    <span class="ctx-conn-name" title="${esc(m.name)}">${esc(m.label)}</span>
    <span class="ctx-conn-state ${m.active ? 'is-on' : 'is-off'}">${m.active ? 'Bağlı' : 'Kapalı'}</span>
  </div>`;

  const connectorsHtml = ctx.mcp.length
    ? visibleMcp.map(renderMcpRow).join('') + (extraMcp.length ? `<details class="ctx-more-conn"><summary>Daha fazla göster (${extraMcp.length})</summary>${extraMcp.map(renderMcpRow).join('')}</details>` : '')
    : `<div class="ctx-empty-note">Bu motor için yapılandırılmış MCP bağlayıcısı yok.</div>`;

  const updatedLabel = ctx.lastUpdatedAt
    ? new Date(ctx.lastUpdatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : 'Henüz tur yok';

  const bgHtml = `${ctx.activeRuns.map(r => `<div class="ctx-bg-row is-live">${icon('terminal')}<span class="ctx-bg-lbl" title="${esc(r.label)}">${esc(r.label)}</span><time class="mono" data-since="${r.since}" data-compact-time="1">0 sn</time></div>`).join('')}
    <div class="ctx-bg-row is-done">${icon('circle-check')}<span>${ctx.completedTurns} tamamlanan tur</span></div>`;

  const badgeClass = ctx.reported ? ' is-real' : '';
  const badgeText = ctx.live ? 'Canlı · CLI' : ctx.reported ? 'Gerçek · CLI' : 'Ön tarama';
  const badgeTip = ctx.reported
    ? 'Toplam bağlam ve önbellek değerleri doğrudan CLI telemetrisinden alındı'
    : 'Diskteki gerçek CLAUDE.md / MEMORY.md / SKILL.md boyutları ve aktif MCP sayısından hesaplandı; ilk turda CLI verisiyle güncellenir';

  return `<div class="ctx-panel">
    ${memberStrip}
    <section class="ctx-section">
      <header class="ctx-sec-head"><h3>Ortam</h3></header>
      <div class="ctx-env-list">
        <div class="ctx-env-row">${icon('laptop')}<span>Bu bilgisayar</span><em>Yerel</em></div>
        <div class="ctx-env-row" title="${esc(ctx.project)}">${icon('folder-open')}<span>${esc(ctx.projectName)}</span>${ctx.worktree ? `<em class="is-wt">⑂ ${esc(ctx.worktree.branch || 'yalıtılmış')}</em>` : ''}</div>
        <div class="ctx-env-row">${mark(ctx.engine)}<span title="${esc(ctx.engineName + (ctx.model ? ' · ' + ctx.model : ''))}">${esc(ctx.engineName)}${ctx.model ? ' · ' + esc(ctx.model) : ''}</span></div>
        <div class="ctx-env-row">${icon('shield-check')}<span>${esc(ctx.accessLabel)}</span>${ctx.nativeId ? `<em class="mono">${esc(ctx.nativeId.slice(0, 10))}…</em>` : '<em>Yeni oturum</em>'}</div>
      </div>
    </section>

    <section class="ctx-section">
      <header class="ctx-sec-head">
        <h3>Bağlam</h3>
        <div class="ctx-sec-right">
          <button type="button" class="ctx-refresh-btn" data-action="refreshContext" title="Diskteki hafıza, beceri ve bağlam değerlerini şimdi tazele" aria-label="Bağlamı yenile">${icon('refresh-cw')}</button>
          <span class="ctx-source-tag${badgeClass}" title="${esc(badgeTip)}">${esc(badgeText)}</span>
        </div>
      </header>
      <div class="ctx-usage-head">
        <strong>%${ctx.usedPct} kullanıldı</strong>
        <span class="mono">${fmtTokens(ctx.usedTokens)} / ${fmtTokens(ctx.windowSize)}</span>
      </div>
      <div class="ctx-meter" role="progressbar" aria-valuenow="${ctx.usedPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Bağlam doluluk oranı">
        ${barSegments}
      </div>
      <div class="ctx-rows">
        ${rowsHtml}
      </div>
      <div class="ctx-rows is-reserve">
        <div class="ctx-row is-muted">
          <span class="ctx-row-name"><i class="ctx-swatch is-buffer"></i><span>Otomatik sıkıştırma tamponu</span></span>
          <span class="ctx-row-val mono">${fmtTokens(ctx.bufferTokens)}</span>
          <span class="ctx-row-pct mono">${fmtPct(ctx.bufferTokens / ctx.windowSize)}</span>
        </div>
        <div class="ctx-row is-muted">
          <span class="ctx-row-name"><i class="ctx-swatch is-free"></i><span>Boş alan</span></span>
          <span class="ctx-row-val mono">${fmtTokens(ctx.freeTokens)}</span>
          <span class="ctx-row-pct mono">${fmtPct(ctx.freeTokens / ctx.windowSize)}</span>
        </div>
      </div>
      ${drilldowns ? `<div class="ctx-drilldowns">${drilldowns}</div>` : ''}
      <div class="ctx-foot-note">Son güncelleme: ${esc(updatedLabel)} · Tur sırasında ve bitince yenilenir.</div>
    </section>

    ${cacheHtml}

    <section class="ctx-section">
      <header class="ctx-sec-head">
        <h3>Bağlayıcılar (MCP)</h3>
        <div class="ctx-sec-right">
          ${ctx.mode === 'council' ? `<button type="button" class="ctx-manage-btn" data-cn="openTools" title="MCP, beceri ve eklentileri yönet">Yönet</button>` : `<button type="button" class="ctx-manage-btn" data-action="${ctx.mode === 'normal' ? 'normalChatTools' : 'chatTools'}" ${ctx.mode === 'normal' && opts.chat?.id ? `data-id="${esc(opts.chat.id)}"` : ''} title="MCP, beceri ve eklentileri yönet">Yönet</button>`}
          <span class="ctx-sec-cnt mono">${ctx.activeMcp.length}/${ctx.mcp.length}</span>
        </div>
      </header>
      <div class="ctx-conn-list">${connectorsHtml}</div>
    </section>

    <section class="ctx-section">
      <header class="ctx-sec-head"><h3>Arka plan işleri</h3></header>
      <div class="ctx-bg-list">${bgHtml}</div>
    </section>
  </div>`;
}

// 1 saniyelik canlı geri sayım: Isınma kartı ve %50 altı sohbet uyarı şeridini anlık günceller.
if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
  const tickWarmth = () => {
    const now = Date.now();
    document.querySelectorAll('[data-warmth-card][data-warmth-expires]').forEach(card => {
      const exp = Number(card.dataset.warmthExpires) || 0;
      if (!exp) return;
      const running = card.dataset.warmthRunning === '1';
      const w = computeCacheWarmth(exp - WARM_WINDOW_MS, { running, startedAt: running ? exp - WARM_WINDOW_MS : 0, now });
      const cls = `is-${w.level}`;
      const pill = card.querySelector('[data-warmth-pill]');
      if (pill) { pill.textContent = w.label; pill.className = `ctx-warmth-pill ${cls} mono` }
      const bar = card.querySelector('[data-warmth-bar]');
      if (bar) { bar.className = `ctx-warmth-bar ${cls}`; bar.setAttribute('aria-valuenow', String(w.pct)); const fill = bar.querySelector('i'); if (fill) fill.style.width = w.pct + '%' }
      const age = card.querySelector('[data-warmth-age]');
      if (age) age.textContent = w.elapsedText;
      const rem = card.querySelector('[data-warmth-remain]');
      if (rem) rem.textContent = w.remainText;
    });
    document.querySelectorAll('[data-warmth-alert-host][data-warmth-expires]').forEach(host => {
      const compState = host.dataset.compactionState || 'idle';
      if (compState === 'running' || compState === 'done' || compState === 'unsupported' || compState === 'failed') return;
      const exp = Number(host.dataset.warmthExpires) || 0;
      if (!exp) { if (host.innerHTML) host.innerHTML = ''; return }
      const w = computeCacheWarmth(exp - WARM_WINDOW_MS, { now });
      const nextHtml = warmthAlertHtml(w);
      if (!nextHtml) { if (host.innerHTML) host.innerHTML = ''; return }
      const curTitle = host.querySelector('[data-cwa-title]');
      const curPct = host.querySelector('[data-cwa-pct]');
      if (!curTitle || !curPct || host.dataset.warmthLevel !== w.level) {
        host.dataset.warmthLevel = w.level;
        host.innerHTML = nextHtml;
      } else {
        curTitle.textContent = w.level === 'cold' ? 'Önbellek soğudu (%0)' : w.level === 'cooling' ? `Önbellek üşümeye başladı (%${w.pct} · ${w.remainText})` : `Önbellek yavaş yavaş soğumaya başlıyor (%${w.pct} · ${w.remainText})`;
        curPct.textContent = `%${w.pct}`;
      }
    });
  };
  const wt = setInterval(tickWarmth, 1000);
  wt.unref?.();
}

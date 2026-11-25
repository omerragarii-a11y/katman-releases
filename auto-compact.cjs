const { randomUUID: id } = require('node:crypto');
const { compactSession, COMPACTION_SUPPORT } = require('./engine.cjs');
const { memberRole } = require('./profiles.cjs');

const EXPIRY_MS = 60 * 60 * 1000;
const DEFAULT_POLL_MS = 30 * 1000;

const checkpointSuffix = cp => (cp
  ? (cp.saved ? ' Kaldığımız yer hafızaya kaydedildi; sonraki turda buradan devam edilecek.' : ' Kaldığımız yer notu alındı; sonraki turda buradan devam edilecek.')
  : '');

// Takım üyesinin bu oturumdaki konuşmasını kontrol noktası için kullanıcı/ajan dökümüne çevirir.
function memberTranscript(s, target, session, agentId) {
  return (s.messages || [])
    .filter(m => m.target === target && (m.session || '') === (session || '') && (m.who === 'user' || m.who === agentId))
    .slice(-40)
    .map(m => ({ role: m.who === 'user' ? 'user' : 'assistant', text: m.text, time: m.time }));
}

function findNativeSessionFor(nativeSessions = {}, target, session, agentId) {
  let foundKey = '';
  let foundVal = '';
  for (const [k, v] of Object.entries(nativeSessions || {})) {
    if (!v || typeof v !== 'string') continue;
    let parsed;
    try { parsed = JSON.parse(k); } catch { continue }
    if (!Array.isArray(parsed) || parsed[0] !== target) continue;
    if ((parsed[1] || '') !== (session || '')) continue;
    if (!parsed.includes(agentId)) continue;
    foundKey = k;
    foundVal = v;
  }
  return { key: foundKey, sessionId: foundVal };
}

function actorLabelFor(s, team, agent) {
  if (!agent) return 'Ajan';
  if (team && team.lead === agent.id) return 'Takım lideri';
  if (team) {
    const rid = memberRole(team, agent);
    const role = (s.roles || []).find(r => r.id === rid);
    return role?.name ? `${agent.name} (${role.name})` : agent.name;
  }
  return agent.name;
}

class AutoCompactManager {
  constructor({
    getOffice,
    getNormalChat,
    compactFn = compactSession,
    checkpointFn = null,
    changed = () => {},
    save = () => {},
    expiryMs = EXPIRY_MS,
    pollMs = DEFAULT_POLL_MS
  } = {}) {
    this.getOffice = getOffice;
    this.getNormalChat = getNormalChat;
    this.compactFn = compactFn;
    this.checkpointFn = checkpointFn;
    this.changed = changed;
    this.save = save;
    this.expiryMs = expiryMs;
    this.pollMs = pollMs;
    this.inFlight = new Set();
    this.handledCycle = new Map();
    this.pendingAfterTurn = new Set();
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, this.pollMs);
    this.timer.unref?.();
  }

  // Sıkıştırmadan önce "kaldığımız yer" notu; hata sıkıştırmayı asla engellemez.
  async writeCheckpoint(req) {
    if (typeof this.checkpointFn !== 'function') return null;
    try {
      const cp = await this.checkpointFn(req);
      if (!cp?.text) return null;
      return { text: String(cp.text).slice(0, 4000), time: Date.now(), source: String(cp.source || 'local'), saved: Boolean(cp.saved) };
    } catch {
      return null;
    }
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.inFlight.clear();
    this.pendingAfterTurn.clear();
  }

  notifyTurnEnded(now = Date.now()) {
    if (!this.pendingAfterTurn.size) return;
    void this.tick(now);
  }

  async tick(now = Date.now()) {
    const office = this.getOffice?.();
    if (!office?.s) return [];
    const promises = [];

    // 1. Normal CLI Sohbetleri
    const ncMgr = this.getNormalChat?.();
    for (const chat of office.s.normalChats || []) {
      const p = this.checkNormalChat(chat, ncMgr, office.s.project, now);
      if (p) promises.push(p);
    }

    // 2. Bireysel Ajan ve Ekip Oturumları (Ekip modunda her üye ayrı takip edilir)
    const pairs = new Map();
    for (const m of office.s.messages || []) {
      if (!m?.target || m.who === 'system') continue;
      const sess = m.session || '';
      pairs.set(m.target + '\0' + sess, { target: m.target, session: sess });
    }
    for (const t of office.s.tasks || []) {
      if (!t?.target) continue;
      const sess = t.session || '';
      pairs.set(t.target + '\0' + sess, { target: t.target, session: sess });
    }

    for (const { target, session } of pairs.values()) {
      const team = (office.s.teams || []).find(t => t.id === target);
      const memberIds = team ? (team.members || []) : [target];
      for (const agentId of memberIds) {
        const p = this.checkAgentMember(office, target, session, team || null, agentId, now);
        if (p) promises.push(p);
      }
    }

    if (!promises.length) return [];
    return Promise.allSettled(promises);
  }

  checkNormalChat(chat, ncMgr, projectDir, now) {
    if (!chat?.id || !chat.nativeSessionId) return null;
    const key = 'normal:' + chat.id;
    if (this.inFlight.has(key)) return null;
    if (chat.compaction?.state === 'running') return null;

    const doneReplies = (chat.messages || []).filter(m => m.role === 'assistant' && !m.running);
    if (!doneReplies.length) return null;
    const lastReply = doneReplies.at(-1);
    const lastActiveAt = Math.max(
      Number(lastReply.context?.updatedAt) || 0,
      Number(lastReply.steps?.at(-1)?.time) || 0,
      Number(lastReply.time) || 0
    );
    if (!lastActiveAt || now - lastActiveAt < this.expiryMs) return null;

    if (this.handledCycle.get(key) === lastActiveAt || chat.compaction?.handledFor === lastActiveAt) return null;

    const isRunning = Boolean(ncMgr?.isRunning?.(chat.id) || (chat.messages || []).some(m => m.role === 'assistant' && m.running));
    if (isRunning) {
      this.pendingAfterTurn.add(key);
      return null;
    }

    this.pendingAfterTurn.delete(key);
    this.inFlight.add(key);
    this.handledCycle.set(key, lastActiveAt);

    const prev = chat.compaction || { count: 0, lastDoneAt: 0 };
    const workdir = ncMgr?.workdir?.(chat) || chat.worktree?.path || projectDir || '';
    chat.compaction = { ...prev, state: 'running', time: now, source: 'cache-expiry', handledFor: lastActiveAt };
    this.changed();

    return (async () => {
      try {
        const checkpoint = await this.writeCheckpoint({
          kind: 'normal',
          key: 'normal:' + chat.id,
          title: chat.title || '',
          messages: chat.messages || [],
          agent: { engine: chat.engine, model: chat.model || '' },
          cwd: workdir
        });
        const res = await this.compactFn(chat.engine, {
          sessionId: chat.nativeSessionId,
          cwd: workdir,
          model: chat.model || ''
        });
        const doneAt = Date.now();
        if (res?.ok && res?.confirmed) {
          if (res.sessionId) chat.nativeSessionId = String(res.sessionId).slice(0, 160);
          chat.compaction = {
            state: 'done',
            time: doneAt,
            lastDoneAt: doneAt,
            count: (prev.count || 0) + 1,
            source: 'cache-expiry',
            handledFor: lastActiveAt,
            ...(checkpoint ? { checkpoint } : {})
          };
          chat.messages.push({
            id: id(),
            role: 'system',
            kind: 'compaction',
            text: '60 dakikalık önbellek süresi dolduğu için sohbetin bağlamı otomatik olarak sıkıştırıldı.' + checkpointSuffix(checkpoint),
            time: doneAt
          });
        } else if (res?.unsupported) {
          const reason = String(res.reason || COMPACTION_SUPPORT[chat.engine]?.reason || 'Bu CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.');
          chat.compaction = {
            ...prev,
            state: 'unsupported',
            time: doneAt,
            source: 'cache-expiry',
            reason,
            handledFor: lastActiveAt
          };
          chat.messages.push({
            id: id(),
            role: 'system',
            kind: 'compaction-unsupported',
            text: reason,
            time: doneAt
          });
        } else {
          chat.compaction = {
            ...prev,
            state: 'failed',
            time: doneAt,
            source: prev.source || 'cli',
            lastError: String(res?.reason || 'Sıkıştırma doğrulanamadı.'),
            handledFor: lastActiveAt
          };
        }
      } catch (err) {
        chat.compaction = {
          ...prev,
          state: 'failed',
          time: Date.now(),
          source: prev.source || 'cli',
          lastError: String(err?.message || err).slice(0, 240),
          handledFor: lastActiveAt
        };
      } finally {
        this.inFlight.delete(key);
        this.save();
        this.changed();
      }
    })();
  }

  checkAgentMember(office, target, session, team, agentId, now) {
    const s = office.s;
    const agent = (s.agents || []).find(a => a.id === agentId);
    if (!agent) return null;

    const key = `agent:${target}:${session}:${agentId}`;
    if (this.inFlight.has(key)) return null;

    const compKey = JSON.stringify([target, session || '', agentId]);
    const prevComp = s.compactionState?.[compKey] || { count: 0, lastDoneAt: 0 };
    if (prevComp.state === 'running') return null;

    const scopedTasks = (s.tasks || []).filter(t => t.target === target && (t.session || '') === (session || ''));
    const taskIds = new Set(scopedTasks.map(t => t.id));
    let lastActiveAt = 0;
    for (const f of s.feed || []) {
      if (f.type === 'turn-end' && f.agent === agentId && (!f.task || taskIds.has(f.task))) {
        const ft = Number(f.time) || 0;
        if (ft > lastActiveAt) lastActiveAt = ft;
      }
    }
    for (const m of s.messages || []) {
      if (m.target === target && (m.session || '') === (session || '') && m.who === agentId) {
        const mt = Number(m.time) || 0;
        if (mt > lastActiveAt) lastActiveAt = mt;
      }
    }
    if (!lastActiveAt || now - lastActiveAt < this.expiryMs) return null;

    if (this.handledCycle.get(key) === lastActiveAt || prevComp.handledFor === lastActiveAt) return null;

    const native = findNativeSessionFor(s.nativeSessions, target, session, agentId);
    if (!native.sessionId) return null;

    // Üye şu an bir tur yürütüyorsa sıkıştırmayı tur bitince uygula; diğer üyeleri etkileme.
    if (office.busy?.has?.(agentId)) {
      this.pendingAfterTurn.add(key);
      return null;
    }

    this.pendingAfterTurn.delete(key);
    this.inFlight.add(key);
    this.handledCycle.set(key, lastActiveAt);

    const sessEntry = (s.sessions || []).find(x => x.id === (session || '') && x.target === target);
    const workdir = (sessEntry?.worktree?.path) || s.project || '';
    const actor = actorLabelFor(s, team, agent);

    s.compactionState ||= {};
    s.compactionState[compKey] = {
      ...prevComp,
      state: 'running',
      time: now,
      source: 'cache-expiry',
      agent: agentId,
      handledFor: lastActiveAt
    };
    this.changed();

    return (async () => {
      try {
        const checkpoint = await this.writeCheckpoint({
          kind: team ? 'team' : 'agent',
          key: compKey,
          title: (sessEntry?.title || actor || ''),
          messages: memberTranscript(s, target, session, agentId),
          agent: { engine: agent.engine, model: agent.model || '' },
          cwd: workdir
        });
        const res = await this.compactFn(agent.engine, {
          sessionId: native.sessionId,
          cwd: workdir,
          model: agent.model || ''
        });
        const doneAt = Date.now();
        if (res?.ok && res?.confirmed) {
          if (res.sessionId && native.key) s.nativeSessions[native.key] = String(res.sessionId).slice(0, 160);
          s.compactionState[compKey] = {
            state: 'done',
            time: doneAt,
            lastDoneAt: doneAt,
            count: (prevComp.count || 0) + 1,
            source: 'cache-expiry',
            agent: agentId,
            handledFor: lastActiveAt,
            ...(checkpoint ? { checkpoint } : {})
          };
          const msgText = (team && team.lead === agentId
            ? 'Takım liderinin bağlamı sıkıştırıldı.'
            : (team
              ? `${actor} üyesinin bağlamı sıkıştırıldı.`
              : `${actor} ajanının bağlamı sıkıştırıldı.`)) + checkpointSuffix(checkpoint);
          s.messages.push({
            id: id(),
            time: doneAt,
            target,
            session: session || '',
            who: 'system',
            kind: 'compaction',
            agent: agentId,
            text: msgText
          });
          s.messages = s.messages.slice(-1200);
          office.event?.('compaction', msgText, agentId, '', '60 dakikalık önbellek sayacı doldu');
        } else if (res?.unsupported) {
          const reason = String(res.reason || COMPACTION_SUPPORT[agent.engine]?.reason || 'Bu CLI aynı oturumda programatik sıkıştırmayı desteklemiyor; mevcut oturum korundu.');
          s.compactionState[compKey] = {
            ...prevComp,
            state: 'unsupported',
            time: doneAt,
            source: 'cache-expiry',
            agent: agentId,
            reason,
            handledFor: lastActiveAt
          };
          s.messages.push({
            id: id(),
            time: doneAt,
            target,
            session: session || '',
            who: 'system',
            kind: 'compaction-unsupported',
            agent: agentId,
            text: `${actor}: ${reason}`
          });
          s.messages = s.messages.slice(-1200);
        } else {
          s.compactionState[compKey] = {
            ...prevComp,
            state: 'failed',
            time: doneAt,
            source: prevComp.source || 'cli',
            agent: agentId,
            lastError: String(res?.reason || 'Sıkıştırma doğrulanamadı.'),
            handledFor: lastActiveAt
          };
        }
      } catch (err) {
        s.compactionState[compKey] = {
          ...prevComp,
          state: 'failed',
          time: Date.now(),
          source: prevComp.source || 'cli',
          agent: agentId,
          lastError: String(err?.message || err).slice(0, 240),
          handledFor: lastActiveAt
        };
      } finally {
        this.inFlight.delete(key);
        this.save();
        this.changed();
      }
    })();
  }
}

module.exports = { AutoCompactManager, EXPIRY_MS, findNativeSessionFor, actorLabelFor };

// Sesli asistan: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { resolveTool, observedQuota, execute } = require('../engine.cjs');
const memory = require('../memory.cjs');
const assistantMod = require('../assistant.cjs');
const todoMod = require('../todo-planner.cjs');
const { openAssistantSession, closeAssistantSession } = require('../assistant-session.cjs');

function create(K) {
  const ops = {
    assistantConfig: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const oldModel = [a.authMode, a.engine, a.model, a.apiProvider, a.apiModel, a.apiBaseUrl, a.voiceEngine].join('\0');
      const oldWhisper = a.whisperModel;
      if (typeof p?.mascot === 'string' && p.mascot.trim()) a.mascot = p.mascot.trim().slice(0, 32);
      if (typeof p?.floatingVisible === 'boolean') a.floatingVisible = p.floatingVisible;
      if (assistantMod.WATCH_MODES.includes(p?.watchMode)) {
        a.watchMode = p.watchMode;
        a.watchActions = p.watchMode !== 'off';
      } else if (typeof p?.watchActions === 'boolean') {
        a.watchActions = p.watchActions;
        a.watchMode = p.watchActions ? (a.watchMode === 'detailed' ? 'detailed' : 'normal') : 'off';
      }
      if (assistantMod.WATCH_SPEEDS.includes(p?.watchSpeed)) a.watchSpeed = p.watchSpeed;
      if (typeof p?.ttsEnabled === 'boolean') a.ttsEnabled = p.ttsEnabled;
      if (typeof p?.autoExecute === 'boolean') a.autoExecute = p.autoExecute;
      if (Number.isFinite(Number(p?.silenceMs))) a.silenceMs = Math.max(300, Math.min(4000, Math.round(Number(p.silenceMs))));
      if (['gemini', 'local'].includes(p?.voiceEngine)) {
        a.voiceEngine = p.voiceEngine;
        if (p.voiceEngine === 'gemini') {
          if (!p?.ttsEngine && !a.ttsEngine) a.ttsEngine = 'gemini';
          if (!p?.authMode) a.authMode = 'api';
          if (!p?.apiProvider) a.apiProvider = 'gemini';
          if (!a.apiModel) a.apiModel = 'gemini-3-flash-preview';
        } else if (a.ttsEngine === 'gemini' && !p?.ttsEngine) {
          a.ttsEngine = 'edge';
        }
      }
      if (['gemini', 'ema', 'antalia', 'edge'].includes(p?.ttsEngine)) a.ttsEngine = p.ttsEngine;
      if (assistantMod.GEMINI_VOICES.some(v => v.id === p?.geminiVoice)) a.geminiVoice = p.geminiVoice;
      if (assistantMod.EMA_VOICES.some(v => v.id === p?.emaVoice)) a.emaVoice = p.emaVoice;
      if (assistantMod.ANTALIA_VOICES.some(v => v.id === p?.antaliaVoice)) a.antaliaVoice = p.antaliaVoice;
      if (assistantMod.TTS_VOICES.some(v => v.id === p?.ttsVoice)) a.ttsVoice = p.ttsVoice;
      if (typeof p?.ttsRate === 'string' && assistantMod.TTS_RATES.includes(p.ttsRate)) a.ttsRate = p.ttsRate;
      if (typeof p?.whisperModel === 'string' && ['tiny', 'base', 'small'].includes(p.whisperModel)) a.whisperModel = p.whisperModel;
      if (['subscription', 'api'].includes(p?.authMode)) a.authMode = p.authMode;
      if (typeof p?.engine === 'string') a.engine = p.engine.trim().slice(0, 32);
      if (typeof p?.model === 'string') a.model = p.model.trim().slice(0, 120);
      if (typeof p?.apiProvider === 'string' && assistantMod.API_PROVIDERS[p.apiProvider]) a.apiProvider = p.apiProvider;
      if (typeof p?.apiModel === 'string') a.apiModel = p.apiModel.trim().slice(0, 120);
      if (typeof p?.apiBaseUrl === 'string') a.apiBaseUrl = p.apiBaseUrl.trim().slice(0, 300);
      if (p?.wakeWord && typeof p.wakeWord === 'object') {
        a.wakeWord = assistantMod.normalizeWakeConfig({ ...a.wakeWord, ...p.wakeWord });
      }
      if (p?.externalControl && typeof p.externalControl === 'object') {
        const nextCaps = p.externalControl.capabilities && typeof p.externalControl.capabilities === 'object'
          ? { ...(a.externalControl?.capabilities || {}), ...p.externalControl.capabilities }
          : a.externalControl?.capabilities;
        a.externalControl = assistantMod.normalizeExternalControl({
          ...a.externalControl,
          ...p.externalControl,
          ...(nextCaps ? { capabilities: nextCaps } : {})
        });
      }
      const apiKey = K.str(p?.apiKey, 300);
      const dictationGeminiKey = K.str(p?.dictationGeminiKey, 300);
      if (apiKey || dictationGeminiKey) {
        const keys = K.preferences.assistantApiKeys ||= {};
        if (apiKey) keys[a.apiProvider] = apiKey;
        if (dictationGeminiKey) keys.gemini = dictationGeminiKey;
        K.savePreferences();
      }
      if (oldModel !== [a.authMode, a.engine, a.model, a.apiProvider, a.apiModel, a.apiBaseUrl, a.voiceEngine].join('\0')) {
        K.liveAssistantTurn?.controller.abort();
        closeAssistantSession();
      }
      if (a.voiceEngine !== 'gemini' && oldWhisper !== a.whisperModel) {
        void assistantMod.warmupWhisper(a.whisperModel);
      }
      if (p?.ttsEngine === 'ema' || a.ttsEngine === 'ema') void assistantMod.warmupEma();
      if (p?.ttsEngine === 'antalia' || a.ttsEngine === 'antalia') void assistantMod.warmupAntalia();
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantSetApiKey: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const prov = assistantMod.API_PROVIDERS[p?.provider] ? p.provider : a.apiProvider;
      a.apiProvider = prov;
      if (typeof p?.apiModel === 'string') a.apiModel = p.apiModel.trim().slice(0, 120);
      if (typeof p?.apiBaseUrl === 'string') a.apiBaseUrl = p.apiBaseUrl.trim().slice(0, 300);
      K.preferences.assistantApiKeys = K.preferences.assistantApiKeys || {};
      if (typeof p?.apiKey === 'string' && p.apiKey.trim()) {
        K.preferences.assistantApiKeys[prov] = p.apiKey.trim().slice(0, 300);
      }
      const activeKey = K.preferences.assistantApiKeys[prov] || '';
      if (activeKey) {
        try {
          const detected = await assistantMod.fetchApiModels({ provider: prov, apiKey: activeKey, baseUrl: a.apiBaseUrl });
          if (detected.length) {
            K.preferences.assistantApiModels = K.preferences.assistantApiModels || {};
            K.preferences.assistantApiModels[prov] = detected;
            if (!a.apiModel && prov === 'gemini') {
              const g3 = detected.find(m => /gemini-3(?:\.\d+)?-flash/i.test(m.id));
              a.apiModel = g3 ? g3.id : detected[0].id;
            }
          }
        } catch { }
      }
      K.savePreferences(); K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantRefreshApiModels: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const prov = assistantMod.API_PROVIDERS[p?.provider] ? p.provider : a.apiProvider;
      const activeKey = K.preferences?.assistantApiKeys?.[prov] || '';
      if (!activeKey) throw Error('Önce bu sağlayıcı için API anahtarını kaydet.');
      const detected = await assistantMod.fetchApiModels({ provider: prov, apiKey: activeKey, baseUrl: a.apiBaseUrl });
      K.preferences.assistantApiModels = K.preferences.assistantApiModels || {};
      K.preferences.assistantApiModels[prov] = detected;
      if (!a.apiModel && prov === 'gemini' && detected.length) {
        const g3 = detected.find(m => /gemini-3(?:\.\d+)?-flash/i.test(m.id));
        a.apiModel = g3 ? g3.id : detected[0].id;
      }
      K.savePreferences(); K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantVoiceStatus: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const caps = await assistantMod.getVoiceCapabilities();
      if (caps.whisper && a.voiceEngine !== 'gemini') {
        void assistantMod.warmupWhisper(a.whisperModel || 'tiny');
      }
      if (caps.ema && a.ttsEngine === 'ema') {
        void assistantMod.warmupEma();
      }
      if (caps.antalia && a.ttsEngine === 'antalia') {
        void assistantMod.warmupAntalia();
      }
      return { ...caps, ready: Boolean(caps.ready || geminiKey), geminiDirect: Boolean(geminiKey) };
    }
    },
    assistantInstallEma: async (p, s, op) => {
      {
      const bundledUv = path.join(process.env.LOCALAPPDATA || '', 'hermes', 'bin', 'uv.exe');
      return assistantMod.installEma(resolveTool('uv') || (fs.existsSync(bundledUv) ? { file: bundledUv, args: [] } : null));
    }
    },
    assistantInstallWakeWord: async (p, s, op) => {
      {
      const bundledUv = path.join(process.env.LOCALAPPDATA || '', 'hermes', 'bin', 'uv.exe');
      return assistantMod.installWakeWord(resolveTool('uv') || (fs.existsSync(bundledUv) ? { file: bundledUv, args: [] } : null));
    }
    },
    assistantListMics: async (p, s, op) => {
      {
      return { mics: await assistantMod.listVoiceMics() };
    }
    },
    assistantWakeStart: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      return assistantMod.startWakeWordListener({
        mascot: a.mascot,
        wakeWord: a.wakeWord,
        whisperModel: a.whisperModel || 'base'
      });
    }
    },
    assistantWakeStop: async (p, s, op) => {
      {
      return assistantMod.stopWakeWordListener();
    }
    },
    assistantExtAddSite: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const name = K.str(p?.name, 60);
      const url = assistantMod.sanitizeSafeUrl(p?.url);
      if (!name) throw Error('Site adı boş olamaz.');
      if (!url) throw Error('Geçerli bir http veya https adresi gir (ör. https://www.trtizle.com).');
      const sites = [...(a.externalControl.allowedSites || [])];
      const existing = sites.find(x => x.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr') || x.url === url);
      if (existing) {
        existing.name = name;
        existing.url = url;
        existing.enabled = true;
      } else {
        sites.unshift({ id: 'site_' + randomUUID().slice(0, 8), name, url, enabled: true });
      }
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, allowedSites: sites });
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantExtToggleSite: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const sites = (a.externalControl.allowedSites || []).map(x => x.id === p?.id ? { ...x, enabled: !x.enabled } : x);
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, allowedSites: sites });
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantExtRemoveSite: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const sites = (a.externalControl.allowedSites || []).filter(x => x.id !== p?.id);
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, allowedSites: sites });
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantExtAddApp: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const name = K.str(p?.name, 60);
      const target = K.str(p?.target, 260);
      if (!name || !target) throw Error('Uygulama adı ve yolu/komutu gerekli.');
      if (/[;&|`$<>]/.test(target)) throw Error('Uygulama hedefinde güvenli olmayan karakterler kullanılamaz.');
      const customApps = [...(a.externalControl.customApps || []), { id: 'app_' + randomUUID().slice(0, 8), name, target, enabled: true }];
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, customApps });
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantExtRemoveApp: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const customApps = (a.externalControl.customApps || []).filter(x => x.id !== p?.id);
      a.externalControl = assistantMod.normalizeExternalControl({ ...a.externalControl, customApps });
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantSpeak: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const txt = K.str(p?.text, 1200);
      if (!txt) return null;
      const requestId = K.str(p?.requestId, 64);
      const controller = new AbortController();
      if (requestId) K.speechRequests.set(requestId, controller);
      const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const chosenTts = ['gemini', 'ema', 'antalia', 'edge'].includes(p?.engine)
        ? p.engine
        : (['gemini', 'ema', 'antalia', 'edge'].includes(a.ttsEngine) ? a.ttsEngine : (a.voiceEngine === 'gemini' ? 'gemini' : 'edge'));
      try {
        return await assistantMod.synthesizeSpeech({
          text: txt,
          engine: chosenTts,
          voice: K.str(p?.voice, 64) || a.ttsVoice,
          geminiVoice: K.str(p?.geminiVoice, 48) || a.geminiVoice || 'Kore',
          emaVoice: K.str(p?.emaVoice, 48) || a.emaVoice || 'ema:natural',
          antaliaVoice: K.str(p?.antaliaVoice, 48) || a.antaliaVoice || 'antalia:natural',
          geminiApiKey: geminiKey,
          rate: K.str(p?.rate, 16) || a.ttsRate,
          signal: controller.signal,
          onChunk: requestId ? ({ chunk, sampleRate }) => K.emit('assistant-stream', { requestId, chunk, sampleRate }) : null
        });
      } finally {
        K.speechRequests.delete(requestId);
      }
    }
    },
    assistantCancelSpeech: async (p, s, op) => {
      {
      for (const id of (Array.isArray(p?.ids) ? p.ids.slice(0, 40) : [])) K.speechRequests.get(id)?.abort();
      return null;
    }
    },
    assistantLiveStart: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      if (a.ttsEngine === 'ema') void assistantMod.warmupEma();
      if (a.ttsEngine === 'antalia') void assistantMod.warmupAntalia();
      if (a.voiceEngine === 'gemini' && geminiKey) {
        // Saf Gemini 3 Flash modu: Whisper / CLI oturumu baslatma!
        return null;
      }
      void assistantMod.warmupWhisper(a.whisperModel);
      const { engine, model } = assistantMod.resolveEngineAndModel(a.engine, a.model, K.engineData);
      if (a.authMode !== 'api' && ['claude', 'codex'].includes(engine) && K.engineData?.[engine]?.installed) {
        try {
          void openAssistantSession(engine, model, K.root(), {
            systemPrompt: assistantMod.buildLiveSystemPrompt()
          }).ready.catch(() => { });
        } catch { }
      }
      return null;
    }
    },
    assistantLiveCancel: async (p, s, op) => {
      {
      if (p?.close || p?.cancelPendingPlan || (p?.token && K.liveAssistantTurn?.token === p.token)) K.liveAssistantTurn?.controller.abort();
      if (p?.cancelPendingPlan) {
        const a = assistantMod.ensureAssistantState(s);
        a.pendingPlan = null;
        a.status = 'idle';
        K.save(); K.changed();
      }
      if (p?.close) {
        K.lastLiveUserTranscript = '';
        closeAssistantSession();
      }
      return null;
    }
    },
    assistantTranscribeLive: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      if (a.voiceEngine === 'gemini' && geminiKey) {
        // Saf Gemini modunda yerel Whisper kesinlikle cagrilmaz
        return { text: '' };
      }
      const text = await assistantMod.transcribeLivePcm({
        base64Audio: String(p?.base64Audio || ''),
        whisperModel: a.whisperModel || 'tiny'
      });
      return { text };
    }
    },
    assistantLiveTurn: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const turnStartedAt = Date.now();
      const elapsedTurnMs = () => Math.max(100, Date.now() - turnStartedAt);
      const isLive = op === 'assistantLiveTurn' || Boolean(p?.liveMode);
      const wantAutoExec = typeof p?.autoExecute === 'boolean' ? p.autoExecute : (a.autoExecute !== false);
      const streamToken = K.str(p?.streamToken, 48);
      const turn = isLive ? { token: streamToken, controller: new AbortController() } : null;
      if (turn) {
        K.liveAssistantTurn?.controller.abort();
        K.liveAssistantTurn = turn;
      }
      const signal = turn?.controller.signal || AbortSignal.timeout(30000);
      a.status = 'analyzing'; K.changed();
      try {
        const via = (op === 'assistantVoice' || (op === 'assistantLiveTurn' && p?.base64Audio)) ? 'voice' : 'text';
        const hasAudio = Boolean((op === 'assistantVoice' || op === 'assistantLiveTurn') && p?.base64Audio);
        const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
        const pureGeminiMode = a.voiceEngine === 'gemini' && Boolean(geminiKey);
        let useDirectGeminiAudio = hasAudio && (op === 'assistantVoice' || pureGeminiMode);

        let inputText = K.str(p?.text, 20000);
        let audioInline = null;
        let localSleepTranscript = '';

        // Probe short live PCM utterances for a named sleep command before sending audio to Gemini.
        if (isLive && useDirectGeminiAudio && p?.mimeType === 'audio/wav' && p.base64Audio.length <= 140000) {
          const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(1500)]);
          const transcript = await assistantMod.transcribeLivePcm({
            base64Audio: String(p.base64Audio), whisperModel: a.whisperModel, signal: probeSignal
          }).catch(() => '');
          signal.throwIfAborted();
          if (assistantMod.getMascotSleepTarget(transcript)) {
            localSleepTranscript = transcript;
            useDirectGeminiAudio = false;
          }
        }

        if (useDirectGeminiAudio) {
          audioInline = { base64: String(p.base64Audio), mimeType: K.str(p?.mimeType, 80) || 'audio/wav' };
          inputText = K.str(p?.fallbackText, 12000);
        } else if (hasAudio) {
          inputText = localSleepTranscript || await assistantMod.transcribeLivePcm({
            base64Audio: String(p?.base64Audio || ''),
            whisperModel: a.whisperModel,
            signal
          });
          signal.throwIfAborted();
          if (!inputText) {
            a.status = 'idle';
            if (isLive) {
              K.changed();
              return { state: K.snapshot(), empty: true };
            }
            a.lastReply = 'Ses kaydından net bir konuşma çözümlenemedi. Biraz daha net konuşabilir veya yazabilirsin.';
            K.changed();
            return { state: K.snapshot(), error: a.lastReply };
          }
        }

        const rawInterrupted = (p?.interruptedContext && typeof p.interruptedContext === 'object') ? p.interruptedContext : null;
        const interruptedContext = rawInterrupted ? {
          phase: K.str(rawInterrupted.phase, 24),
          prevUserText: K.str(rawInterrupted.prevUserText, 400) || (isLive ? K.lastLiveUserTranscript : ''),
          completedSteps: Array.isArray(rawInterrupted.completedSteps) ? rawInterrupted.completedSteps.slice(0, 6) : [],
          remainingSteps: Array.isArray(rawInterrupted.remainingSteps) ? rawInterrupted.remainingSteps.slice(0, 6) : []
        } : null;
        if (interruptedContext && a.pendingPlan) a.pendingPlan = null;
        if (isLive && inputText && !useDirectGeminiAudio) K.lastLiveUserTranscript = inputText;

        const activeSessPre = useDirectGeminiAudio
          ? assistantMod.ensureActiveSession(a)
          : assistantMod.appendSessionTurn(a, 'user', inputText, { via });
        let memInfo = null;
        try {
          const mr = memory.read(K.root());
          memInfo = { active: Boolean(mr?.active), count: (mr?.notes || []).length, titles: (mr?.notes || []).slice(0, 8).map(n => n.title) };
        } catch { }
        let topFiles = [];
        try {
          topFiles = fs.readdirSync(K.root()).filter(n => !n.startsWith('.') && n !== 'node_modules' && n !== 'dist').slice(0, 25);
        } catch { }
        const liveEngines = Object.fromEntries(Object.entries(K.engineData).map(([id, e]) => [id, { ...e, quota: { ...e.quota, ...observedQuota(id) } }]));
        const { stripVTControlCharacters } = require('node:util');
        const opOutputs = {};
        const projForOps = (K.preferences.projects || []).find(pj => pj.folder === K.root());
        for (const o of (projForOps?.operations || []).slice(0, 40)) {
          const ot = K.terminals.get('op-' + o.id);
          if (ot?.output) opOutputs[o.id] = stripVTControlCharacters(ot.output).slice(-320);
        }
        const liveUi = (p?.uiSnapshot && typeof p.uiSnapshot === 'object') ? p.uiSnapshot : null;
        const snap = assistantMod.buildAppContextSnapshot({
          ...s,
          appVersion: app.getVersion(),
          currentPage: K.str(p?.currentPage, 40),
          projects: K.preferences.projects || [],
          todoPlanner: todoMod.ensureTodoState(s),
          engines: liveEngines,
          terminals: [...K.terminals.values()].map(t => ({
            id: t.id, label: t.label, engine: t.engine, closed: t.closed, working: t.working, exitCode: t.exitCode,
            outputTail: t.output ? stripVTControlCharacters(t.output).slice(-320) : ''
          })),
          operationOutputs: opOutputs,
          memoryInfo: memInfo,
          topFiles,
          liveUi
        });
        const onStream = streamToken
          ? ev => { if (!signal.aborted) K.emit('assistant-stream', { token: streamToken, ...ev }); }
          : null;
        const plan = await assistantMod.analyzeRequest({
          text: inputText,
          audioInline,
          onStream,
          appSnap: snap,
          pendingPlan: a.pendingPlan,
          interruptedContext,
          sessionTurns: activeSessPre?.turns || [],
          revising: Boolean(p?.revising),
          liveMode: isLive,
          autoExecute: wantAutoExec,
          authMode: pureGeminiMode ? 'api' : (a.authMode || 'subscription'),
          engine: a.engine,
          model: a.model,
          apiProvider: pureGeminiMode ? 'gemini' : (a.apiProvider || 'gemini'),
          apiModel: pureGeminiMode ? (a.apiModel || 'gemini-3-flash-preview') : (a.apiModel || ''),
          apiBaseUrl: a.apiBaseUrl || '',
          apiKeys: { ...K.preferences?.assistantApiKeys, gemini: geminiKey },
          engineData: K.engineData,
          workdir: K.root(),
          executeFn: execute,
          signal,
          runLiveModel: (turn && !pureGeminiMode) ? (engine, model, prompt, onDelta, liveOpts = {}) =>
            openAssistantSession(engine, model, K.root(), { systemPrompt: liveOpts?.systemPrompt || assistantMod.buildLiveSystemPrompt() })
              .run(prompt, onDelta, signal, { outputSchema: liveOpts?.outputSchema || null }) : null
        });
        signal.throwIfAborted();
        if (plan?.empty) {
          a.status = 'idle';
          K.changed();
          return { state: K.snapshot(), empty: true };
        }
        if (useDirectGeminiAudio) {
          inputText = K.str(plan.transcript || inputText, 20000) || '(Sesli mesaj)';
          if (isLive) K.lastLiveUserTranscript = inputText;
          assistantMod.appendSessionTurn(a, 'user', inputText, { via: 'voice' });
        }
        if (plan.intent === 'sleep' || plan.shouldSleep) {
          const durationMs = elapsedTurnMs();
          a.lastReply = plan.reply || 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.';
          assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', durationMs });
          a.pendingPlan = null;
          a.status = 'idle';
          K.save(); K.changed();
          return { state: K.snapshot(), plan, transcript: inputText, shouldSleep: true, durationMs };
        }
        if (plan.intent === 'confirm' && a.pendingPlan?.items?.length) {
          const durationMs = elapsedTurnMs();
          a.lastReply = plan.reply || a.lastReply;
          assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', itemsCount: a.pendingPlan.items.length, durationMs });
          a.status = 'idle';
          K.save(); K.changed();
          return { state: K.snapshot(), plan, transcript: inputText, needsConfirmExecution: true, durationMs };
        }
        if (plan.intent === 'reject') {
          const durationMs = elapsedTurnMs();
          a.lastReply = plan.reply || a.lastReply;
          assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', durationMs });
          a.pendingPlan = null;
          a.status = 'idle';
          K.save(); K.changed();
          return { state: K.snapshot(), plan, transcript: inputText, durationMs };
        }
        const now = Date.now();
        if (plan.items?.length && wantAutoExec && assistantMod.isSafeForAutoExec(plan)) {
          // Yaptıklarını İzle AÇIKSA: 3B Sanal El ile kullanıcının gözü önünde adım adım uygulamak üzere planı hazırla
          if (isLive || a.watchActions !== false) {
            const niceReply = plan.reply && !/onaylaman yeterli|başla.? demen/i.test(plan.reply)
              ? plan.reply
              : `Tamamdır, istediğin ${plan.items.length === 1 ? 'işlemi' : plan.items.length + ' işlemi'} hemen yapıyorum.`;
            a.pendingPlan = {
              id: 'plan_' + randomUUID().slice(0, 8),
              createdAt: now,
              startedAt: turnStartedAt,
              transcript: plan.transcript || inputText,
              summary: plan.summary || '',
              reply: niceReply,
              warnings: [],
              filteredOutCount: plan.filteredOutCount || 0,
              items: plan.items
            };
            a.lastReply = niceReply;
            a.history.unshift({
              id: 'hist_' + randomUUID().slice(0, 8),
              timestamp: now,
              transcript: plan.transcript || inputText,
              summary: plan.summary || '',
              reply: niceReply,
              filteredOutCount: plan.filteredOutCount || 0,
              itemCount: plan.items.length
            });
            a.history = a.history.slice(0, 40);
            a.status = 'idle';
            K.save(); K.changed();
            return { state: K.snapshot(), plan: { ...plan, reply: niceReply }, transcript: inputText, autoExecWatch: true, durationMs: elapsedTurnMs() };
          }
          // Yaptıklarını İzle KAPALIYSA: arka planda anında uygula
          a.status = 'executing'; K.changed();
          const executedItems = [];
          const uiEffects = [];
          let navPage = '';
          for (const item of plan.items) {
            signal.throwIfAborted();
            const r = await K.executeSingleAssistantItem(s, a, item);
            if (r.navPage && item.action?.type === 'navigate') navPage = r.navPage;
            if (r.uiEffect) uiEffects.push(r.uiEffect);
            executedItems.push({
              title: item.title,
              type: item.action?.type || 'checklist_only',
              status: item.status,
              resultMessage: item.resultMessage || ''
            });
          }
          const okCount = executedItems.filter(x => x.status === 'done').length;
          const finalReply = assistantMod.buildCompletionReply(plan.items, plan.reply);
          const durationMs = elapsedTurnMs();
          a.lastReply = finalReply;
          a.pendingPlan = null;
          assistantMod.appendSessionTurn(a, 'assistant', finalReply, { via: 'text', executed: true, itemsCount: okCount, actions: executedItems, durationMs });
          a.history.unshift({
            id: 'hist_' + randomUUID().slice(0, 8),
            timestamp: now,
            transcript: plan.transcript || inputText,
            summary: plan.summary || '',
            reply: finalReply,
            filteredOutCount: plan.filteredOutCount || 0,
            itemCount: plan.items.length
          });
          a.history = a.history.slice(0, 40);
          a.status = 'idle';
          K.save(); K.changed();
          return { state: K.snapshot(), plan: { ...plan, reply: finalReply }, transcript: inputText, executedItems, navigatePage: navPage, uiEffects, didAutoExecBackground: true, durationMs };
        }
        const durationMs = elapsedTurnMs();
        a.lastReply = plan.reply || a.lastReply;
        assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { via: 'text', itemsCount: (plan.items || []).length, durationMs });
        if (plan.items?.length) {
          a.pendingPlan = {
            id: 'plan_' + randomUUID().slice(0, 8),
            createdAt: now,
            startedAt: turnStartedAt,
            transcript: plan.transcript || inputText,
            summary: plan.summary || '',
            reply: plan.reply || '',
            warnings: plan.warnings || [],
            filteredOutCount: plan.filteredOutCount || 0,
            items: plan.items
          };
          a.history.unshift({
            id: 'hist_' + randomUUID().slice(0, 8),
            timestamp: now,
            transcript: plan.transcript || inputText,
            summary: plan.summary || '',
            reply: plan.reply || '',
            filteredOutCount: plan.filteredOutCount || 0,
            itemCount: plan.items.length
          });
          a.history = a.history.slice(0, 40);
        }
        a.status = 'idle';
        K.save(); K.changed();
        return { state: K.snapshot(), plan, transcript: inputText, durationMs };
      } catch (err) {
        if (turn && signal.aborted) {
          if (K.liveAssistantTurn === turn) { a.status = 'idle'; K.changed(); }
          return { cancelled: true };
        }
        a.status = 'idle';
        a.lastReply = 'İsteğini incelerken bir hata oluştu: ' + String(err?.message || err);
        K.changed();
        throw err;
      } finally {
        if (turn && K.liveAssistantTurn === turn) K.liveAssistantTurn = undefined;
      }
    }
    },
    assistantExecItem: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const plan = a.pendingPlan;
      const idx = Number(p?.index);
      if (!plan?.items?.[idx] || (p?.planId && p.planId !== plan.id)) throw Error('Uygulanacak adım bulunamadı.');
      a.status = 'executing';
      const item = plan.items[idx];
      let navPage = '';
      let uiEffect = null;
      if (p?.uiAlreadyExecuted) {
        item.status = p?.uiError ? 'error' : 'done';
        if (typeof p?.resultMessage === 'string' && p.resultMessage.trim()) {
          item.resultMessage = K.str(p.resultMessage, 500);
        } else if (!item.resultMessage) {
          item.resultMessage = item.doneNarration || `${item.title} tamamlandı.`;
        }
        K.save(); K.changed();
      } else {
        ({ navPage, uiEffect } = await K.executeSingleAssistantItem(s, a, item));
      }
      const allDone = plan.items.every(x => x.status === 'done' || x.status === 'error');
      let summary = '';
      let durationMs = 0;
      if (allDone) {
        const okCount = plan.items.filter(x => x.status === 'done').length;
        const doneActs = plan.items.map(it => ({ title: it.title, type: it.action?.type || 'checklist_only', status: it.status, resultMessage: it.resultMessage || '' }));
        summary = `${okCount}/${plan.items.length} madde sırayla uygulandı.`;
        durationMs = Math.max(100, Date.now() - Number(plan.startedAt || plan.createdAt || Date.now()));
        a.lastReply = assistantMod.buildCompletionReply(plan.items, plan.reply);
        assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { executed: true, itemsCount: okCount, actions: doneActs, durationMs });
        a.pendingPlan = null;
        a.status = 'idle';
      }
      K.save(); K.changed();
      return {
        state: K.snapshot(),
        navigatePage: navPage || '',
        uiEffect: uiEffect || null,
        itemResultMessage: item.commandSummary || item.resultMessage || item.doneNarration || '',
        itemStatus: item.status,
        done: allDone,
        summary,
        ...(durationMs > 0 ? { durationMs } : {})
      };
    }
    },
    assistantConfirm: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      if (!a.pendingPlan?.items?.length) throw Error('Onay bekleyen bir plan bulunmuyor.');
      const execRes = await K.executeAssistantPendingPlan(s, a);
      return { state: K.snapshot(), navigatePage: execRes.navigatePage || '', uiEffects: execRes.uiEffects || [], summary: execRes.summary };
    }
    },
    assistantReject: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.pendingPlan = null;
      a.status = 'idle';
      a.lastReply = 'Tamam, iptal ettim. Sorun ne? İsteğinde neyi değiştirmemi veya düzeltmemi istersin? Sesle ya da yazarak anlat, hemen güncelleyeyim.';
      assistantMod.appendSessionTurn(a, 'assistant', a.lastReply);
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantEndSession: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      assistantMod.closeActiveSession(a);
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantDeleteSession: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.sessions = a.sessions.filter(x => x.id !== p?.id);
      if (a.activeSessionId === p?.id) a.activeSessionId = '';
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantClearSessions: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.sessions = [];
      a.activeSessionId = '';
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantToggleTask: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const t = a.tasks.find(x => x.id === p?.id);
      if (t) t.completed = !t.completed;
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantUpdateTask: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      const t = a.tasks.find(x => x.id === p?.id);
      if (t) {
        if (typeof p?.title === 'string' && p.title.trim()) t.title = p.title.trim().slice(0, 200);
        if (['high', 'medium', 'low'].includes(p?.priority)) t.priority = p.priority;
      }
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantDeleteTask: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.tasks = a.tasks.filter(x => x.id !== p?.id);
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantClearTasks: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.tasks = p?.mode === 'completed' ? a.tasks.filter(x => !x.completed) : [];
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantDeleteHistory: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.history = a.history.filter(x => x.id !== p?.id);
      K.save(); K.changed(); return K.snapshot();
    }
    },
    assistantClearHistory: async (p, s, op) => {
      {
      const a = assistantMod.ensureAssistantState(s);
      a.history = [];
      K.save(); K.changed(); return K.snapshot();
    }
    },
  };
  ops.assistantAnalyze = ops.assistantLiveTurn;
  ops.assistantVoice = ops.assistantLiveTurn;
  return ops;
}

module.exports = { create };

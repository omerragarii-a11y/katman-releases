// Yapılacaklar planlayıcısı: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const { randomUUID } = require('node:crypto');
const todoMod = require('../todo-planner.cjs');

function create(K) {
  const ops = {
    todoDictateVoice: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const base64Audio = String(p?.base64Audio || '').trim();
      const fallbackText = K.str(p?.fallbackText, 12000);
      if (!base64Audio && !fallbackText) throw Error('Analiz edilecek ses kaydı bulunamadı.');
      const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const result = await todoMod.distillTodosWithGemini({
        text: fallbackText,
        audioInline: base64Audio ? { base64: base64Audio, mimeType: K.str(p?.mimeType, 80) || 'audio/wav' } : null,
        apiKey: geminiKey,
        model: 'gemini-3-flash-preview',
        signal: AbortSignal.timeout(35000)
      });
      const { added, session } = todoMod.applyDistilledTodos(tp, result);
      K.save(); K.changed();
      return { state: K.snapshot(), result, addedCount: added.length, session };
    }
    },
    todoAnalyzeText: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const text = K.str(p?.text, 20000);
      if (!text) throw Error('Analiz edilecek bir metin yaz.');
      const geminiKey = K.preferences?.assistantApiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      const result = await todoMod.distillTodosWithGemini({
        text,
        apiKey: geminiKey,
        model: 'gemini-3-flash-preview',
        signal: AbortSignal.timeout(30000)
      });
      const { added, session } = todoMod.applyDistilledTodos(tp, result);
      K.save(); K.changed();
      return { state: K.snapshot(), result, addedCount: added.length, session };
    }
    },
    todoAddManual: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const item = todoMod.normalizeTodoItem({
        title: K.str(p?.title, 220),
        category: K.str(p?.category, 40),
        priority: K.str(p?.priority, 16),
        timeframe: K.str(p?.timeframe, 80),
        detail: K.str(p?.detail, 600)
      });
      if (!item) throw Error('Görev başlığı boş olamaz.');
      tp.tasks.unshift(item);
      tp.tasks = tp.tasks.slice(0, 300);
      K.save(); K.changed();
      return { state: K.snapshot(), item };
    }
    },
    todoToggle: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const t = tp.tasks.find(x => x.id === p?.id);
      if (t) t.completed = !t.completed;
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoUpdate: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const t = tp.tasks.find(x => x.id === p?.id);
      if (t) {
        if (typeof p?.title === 'string' && p.title.trim()) t.title = p.title.trim().slice(0, 220);
        if (typeof p?.detail === 'string') t.detail = p.detail.trim().slice(0, 600);
        if (typeof p?.timeframe === 'string') t.timeframe = p.timeframe.trim().slice(0, 80);
        if (todoMod.TODO_CATEGORIES.includes(p?.category)) t.category = p.category;
        if (todoMod.TODO_PRIORITIES.includes(p?.priority)) t.priority = p.priority;
      }
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoDelete: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const delIds = new Set(Array.isArray(p?.ids) ? p.ids.map(String) : (p?.id ? [String(p.id)] : []));
      if (delIds.size) tp.tasks = tp.tasks.filter(x => !delIds.has(x.id));
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoClear: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      tp.tasks = p?.mode === 'completed' ? tp.tasks.filter(x => !x.completed) : [];
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoDeleteSession: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      tp.sessions = tp.sessions.filter(x => x.id !== p?.id);
      if (tp.activeSessionId === p?.id) tp.activeSessionId = tp.sessions[0]?.id || '';
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoClearSessions: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      tp.sessions = [];
      tp.activeSessionId = '';
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoMarkSent: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const idSet = new Set(Array.isArray(p?.ids) ? p.ids.map(String) : []);
      const destLabel = K.str(p?.destLabel, 80) || 'Gönderildi';
      for (const t of tp.tasks) {
        if (idSet.has(t.id)) {
          t.sentCount = (Number(t.sentCount) || 0) + 1;
          t.lastSentTo = destLabel;
        }
      }
      K.save(); K.changed(); return K.snapshot();
    }
    },
    todoSendToBoard: async (p, s, op) => {
      {
      const tp = todoMod.ensureTodoState(s);
      const idList = Array.isArray(p?.ids) ? p.ids.map(String) : [];
      const picked = idList.length
        ? idList.map(id => tp.tasks.find(x => x.id === id)).filter(Boolean)
        : [];
      const customTitle = K.str(p?.title, 240);
      const customDesc = K.str(p?.description, 16000);
      const mode = p?.mode === 'per_task' && picked.length > 1 ? 'per_task' : 'single';
      const created = [];
      const now = Date.now();
      if (mode === 'per_task') {
        for (const item of picked) {
          const fmt = todoMod.formatTodosForSend([item]);
          const card = {
            id: randomUUID(),
            session: '',
            title: fmt.title || item.title.slice(0, 240),
            description: fmt.description || item.title,
            files: [],
            folders: [],
            status: 'Yapılacak',
            target: '',
            created: now,
            error: ''
          };
          s.tasks.push(card);
          created.push(card);
          item.sentCount = (Number(item.sentCount) || 0) + 1;
          item.lastSentTo = 'Görev Panosu';
        }
      } else {
        const fmt = todoMod.formatTodosForSend(picked);
        const title = customTitle || fmt.title;
        const description = customDesc || fmt.description || title;
        if (!title && !description) throw Error('Gönderilecek görev içeriği boş.');
        const card = {
          id: randomUUID(),
          session: '',
          title: (title || description.split('\n')[0]).slice(0, 240),
          description,
          files: [],
          folders: [],
          status: 'Yapılacak',
          target: '',
          created: now,
          error: ''
        };
        s.tasks.push(card);
        created.push(card);
        for (const item of picked) {
          item.sentCount = (Number(item.sentCount) || 0) + 1;
          item.lastSentTo = 'Görev Panosu';
        }
      }
      K.save(); K.changed();
      return { state: K.snapshot(), createdCount: created.length, cards: created };
    }
    },
  };
  return ops;
}

module.exports = { create };

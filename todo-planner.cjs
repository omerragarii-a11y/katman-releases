// Katman To-Do List (DİKTE — Sesli Görev Planlayıcı) çekirdek modülü.
// Akıllı Asistan'dan tamamen bağımsız çalışır: yalnızca sesli/metin dikteden net yapılacak görevleri
// Gemini 3 Flash ile ayıklar, kalıcı hafızada saklar ve Görev Panosu / Sohbet / dış araçlara gönderime hazırlar.
const { randomUUID } = require('node:crypto');

const TODO_CATEGORIES = ['İş & Proje', 'Yazılım', 'Alışveriş', 'Kişisel', 'Toplantı', 'Diğer'];
const TODO_PRIORITIES = ['high', 'medium', 'low'];
const TODO_GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite'
];

const TODO_SYSTEM_INSTRUCTION = [
  'Sen profesyonel bir yönetici asistanı ve görev ayıklama motorusun.',
  'Kullanıcı sana sesli dikte (ses kaydı) veya dağınık konuşma metni gönderecek.',
  'Görevin:',
  '1. Eğer ses gönderildiyse, önce konuşmayı doğal ve doğru Türkçe ile yazıya dök ("transcript"). Metin gönderildiyse metni koru.',
  '2. Kullanıcının yakındığı, dert yandığı, boş sohbet ettiği, hava durumundan bahsettiği, yorgunluk anlattığı gereksiz tüm cümleleri AYIKLA ve çöpe at.',
  '3. Yalnızca somut, yapılabilir, aksiyona dönük görevleri ("...yapılacak", "...alınacak", "...bakılacak", "...teslim edilecek", "...yazılacak", "...incelenecek" vb.) kısa, net ve profesyonel maddeler halinde çıkar ("tasks").',
  '4. Her görev başlığı kısa, net ve doğrudan aksiyon odaklı olsun (Örn: "Marketten zeytinyağı ve süt alınacak" veya "Ödeme ekranı API hatası düzeltilecek").',
  '5. Her görev için şu kategorilerden en uygun olanı seç: "İş & Proje", "Yazılım", "Alışveriş", "Kişisel", "Toplantı", "Diğer".',
  '6. Öncelik belirle: "high" (acil / teslim / kritik), "medium" (standart günlük iş), "low" (ikincil).',
  '7. Eğer saat veya zaman belirtilmişse "timeframe" alanına kısa yaz (Örn: "Bugün 16:00", "Yarın", "Öğlene kadar", "Akşam"), belirtilmemişse boş string "" bırak.',
  '8. Ek ufak detay varsa (Örn: "Linkler kontrol edilecek") "detail" alanına yaz, yoksa "" bırak.',
  '9. "summary" alanına 1-2 cümlelik çok net bir yönetici özeti yaz.',
  '10. "filteredOutCount" alanına konuşmadan elediğin gereksiz/sohbet cümle sayısını tam sayı olarak yaz.',
  'Yanıtını KESİNLİKLE yalnızca geçerli tek bir JSON nesnesi olarak ver:',
  '{"transcript":"...","summary":"...","filteredOutCount":0,"tasks":[{"title":"...","category":"İş & Proje|Yazılım|Alışveriş|Kişisel|Toplantı|Diğer","priority":"high|medium|low","timeframe":"","detail":""}]}'
].join('\n');

function defaultTodoState() {
  return {
    tasks: [],
    sessions: [],
    activeSessionId: '',
    migratedFromAssistant: true
  };
}

function normalizeTodoItem(raw, now = Date.now()) {
  const title = String(raw?.title || '').trim().slice(0, 220);
  if (!title) return null;
  const cat = TODO_CATEGORIES.includes(raw?.category) ? raw.category : 'Diğer';
  const prio = TODO_PRIORITIES.includes(raw?.priority) ? raw.priority : 'medium';
  return {
    id: String(raw?.id || ('todo_' + randomUUID().slice(0, 10))),
    title,
    detail: String(raw?.detail || '').trim().slice(0, 600),
    category: cat,
    priority: prio,
    timeframe: String(raw?.timeframe || '').trim().slice(0, 80),
    completed: Boolean(raw?.completed),
    sentCount: Math.max(0, Math.round(Number(raw?.sentCount) || 0)),
    lastSentTo: String(raw?.lastSentTo || '').trim().slice(0, 80),
    createdAt: Number(raw?.createdAt) || now
  };
}

function ensureTodoState(s) {
  if (!s.todoPlanner || typeof s.todoPlanner !== 'object') {
    const seeded = defaultTodoState();
    // Eski sürümden kalan yalnızca sade yapılacak maddelerini (checklist_only) tek seferlik taşı
    const legacy = Array.isArray(s?.assistant?.tasks) ? s.assistant.tasks : [];
    for (const t of legacy) {
      const aType = t?.action?.type || 'checklist_only';
      if (aType === 'checklist_only') {
        const item = normalizeTodoItem(t, t?.createdAt || Date.now());
        if (item) seeded.tasks.push(item);
      }
    }
    s.todoPlanner = seeded;
  }
  const tp = s.todoPlanner;
  if (!Array.isArray(tp.tasks)) tp.tasks = [];
  if (!Array.isArray(tp.sessions)) tp.sessions = [];
  if (typeof tp.activeSessionId !== 'string') tp.activeSessionId = '';
  return tp;
}

function unpackJson(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  try { return JSON.parse(txt); } catch { }
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch { }
  }
  const first = txt.indexOf('{'), last = txt.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(txt.slice(first, last + 1)); } catch { }
  }
  return null;
}

function localHeuristicExtractTodos(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return { transcript: '', summary: 'Analiz edilecek metin bulunamadı.', filteredOutCount: 0, tasks: [] };
  }
  const chunks = cleaned
    .split(/[.!?\n;]+/)
    .map(s => s.trim())
    .filter(s => s.length > 5);

  const actionPattern = /(alacağ|alınac|yapacağ|yapılac|bakacağ|bakılac|düzelt|teslim|yazacağ|yazılac|incel|öde|hazırla|katıl|gönder|ara|bitir|lazım|gerekiyor|unutma|ekle|kur|test et|kontrol et)/i;
  const tasks = [];
  let filteredOutCount = 0;

  for (const chunk of chunks) {
    if (actionPattern.test(chunk)) {
      let category = 'Diğer';
      if (/market|yağ|süt|kahve|alışveriş|alacağ|ekmek|su/i.test(chunk)) category = 'Alışveriş';
      else if (/kod|api|hata|yazılım|bug|ekran|login|test|deploy|branch|git|react|node/i.test(chunk)) category = 'Yazılım';
      else if (/müşteri|proje|teslim|prototip|tasarım|sunum|rapor/i.test(chunk)) category = 'İş & Proje';
      else if (/toplantı|görüşme|arama|zoom|meet/i.test(chunk)) category = 'Toplantı';
      else if (/fatura|spor|ev|kişisel|doktor|randevu/i.test(chunk)) category = 'Kişisel';

      const timeMatch = chunk.match(/(\d{1,2}[:.]\d{2}|öğlene kadar|akşamüstü|akşam|sabah|bugün|yarın|haftaya)/i);
      const title = chunk.charAt(0).toLocaleUpperCase('tr') + chunk.slice(1);
      tasks.push({
        title: title.slice(0, 180),
        category,
        priority: /acil|teslim|hata|mutlaka|kritik|hemen/i.test(chunk) ? 'high' : 'medium',
        timeframe: timeMatch ? timeMatch[0] : '',
        detail: ''
      });
    } else {
      filteredOutCount += 1;
    }
  }

  return {
    transcript: cleaned,
    summary: tasks.length
      ? `Metinden ${tasks.length} adet net görev maddesi ayrıştırıldı.`
      : 'Net bir görev aksiyonu tespit edilemedi.',
    filteredOutCount,
    tasks
  };
}

async function distillTodosWithGemini({ text = '', audioInline = null, apiKey = '', model = '', signal } = {}) {
  const key = String(apiKey || '').trim();
  const cleanedText = String(text || '').trim();
  const hasAudio = Boolean(audioInline?.base64);

  if (!hasAudio && !cleanedText) {
    throw Error('Analiz edilecek ses kaydı veya metin bulunamadı.');
  }
  if (!key) {
    if (hasAudio) {
      throw Error('To-Do List sesli diktesi için Gemini API anahtarı gerekli.');
    }
    return { ...localHeuristicExtractTodos(cleanedText), source: 'local' };
  }

  const parts = [];
  if (hasAudio) {
    const prompt = cleanedText
      ? `Bu Türkçe ses kaydını dikkatlice dikte et, gereksiz konuşmaları çıkarıp net görevlere dönüştür. Referans ön izleme: "${cleanedText}"`
      : 'Bu Türkçe ses kaydını dikkatlice dikte et, gereksiz konuşmaları çıkarıp sadece somut yapılacak görevleri madde madde ayıkla.';
    parts.push({ text: prompt });
    parts.push({
      inlineData: {
        mimeType: String(audioInline.mimeType || 'audio/wav').split(';')[0],
        data: String(audioInline.base64)
      }
    });
  } else {
    parts.push({
      text: `Aşağıdaki konuşma/not metnini analiz et, gereksiz kısımları ele ve yalnızca net yapılacak görevleri çıkar:\n\n"${cleanedText}"`
    });
  }

  const tryModels = [...new Set([model, ...TODO_GEMINI_MODELS].filter(Boolean))];
  const buildThinkingConfig = m => {
    if (/^gemini-(?:3-flash|3\.1-flash-lite|flash-latest)/i.test(m)) return { thinkingLevel: 'minimal' };
    if (/^gemini-3\.[5-9]-flash/i.test(m)) return { thinkingLevel: 'low' };
    if (/^gemini-2\.5-flash/i.test(m)) return { thinkingBudget: 0 };
    return null;
  };

  let lastErr = null;
  for (const m of tryModels) {
    const sendOnce = async includeThinking => {
      const genCfg = { temperature: 0.2, maxOutputTokens: 1400, responseMimeType: 'application/json' };
      const tc = includeThinking ? buildThinkingConfig(m) : null;
      if (tc) genCfg.thinkingConfig = tc;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`;
      return fetch(url, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: TODO_SYSTEM_INSTRUCTION }] },
          contents: [{ role: 'user', parts }],
          generationConfig: genCfg
        })
      });
    };

    try {
      let res = await sendOnce(true);
      if (!res.ok && res.status === 400 && buildThinkingConfig(m)) {
        const errPreview = await res.text().catch(() => '');
        if (/thinking/i.test(errPreview)) {
          res = await sendOnce(false);
        } else {
          lastErr = Error(`Gemini HTTP 400: ${errPreview.slice(0, 140)}`);
          continue;
        }
      }
      if (res.ok) {
        const data = await res.json();
        const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        const parsed = unpackJson(rawText);
        if (parsed && Array.isArray(parsed.tasks)) {
          return {
            transcript: String(parsed.transcript || cleanedText || '').trim(),
            summary: String(parsed.summary || '').trim() || (parsed.tasks.length ? `${parsed.tasks.length} net görev ayıklandı.` : 'Konuşma incelendi.'),
            filteredOutCount: Math.max(0, Math.round(Number(parsed.filteredOutCount) || 0)),
            tasks: parsed.tasks.map(t => ({
              title: String(t?.title || '').trim(),
              category: TODO_CATEGORIES.includes(t?.category) ? t.category : 'Diğer',
              priority: TODO_PRIORITIES.includes(t?.priority) ? t.priority : 'medium',
              timeframe: String(t?.timeframe || '').trim(),
              detail: String(t?.detail || '').trim()
            })).filter(t => t.title.length > 0),
            source: `gemini:${m}`
          };
        }
        lastErr = Error('Gemini geçerli görev listesi döndürmedi.');
        continue;
      }
      const errBody = (await res.text().catch(() => '')).slice(0, 160);
      lastErr = Error(`Google AI Studio HTTP ${res.status}: ${errBody}`);
      if (res.status === 401 || res.status === 403) break;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
    }
  }

  if (!hasAudio && cleanedText) {
    return { ...localHeuristicExtractTodos(cleanedText), source: 'local-fallback' };
  }
  throw lastErr || Error('Gemini To-Do List diktesi yanıt vermedi.');
}

function applyDistilledTodos(todoState, result) {
  const now = Date.now();
  const added = [];
  for (const raw of (Array.isArray(result?.tasks) ? result.tasks : [])) {
    const item = normalizeTodoItem({ ...raw, createdAt: now }, now);
    if (item) added.push(item);
  }
  if (added.length) {
    todoState.tasks = [...added, ...todoState.tasks].slice(0, 300);
  }
  const session = {
    id: 'tdsess_' + randomUUID().slice(0, 8),
    timestamp: now,
    transcript: String(result?.transcript || '').trim(),
    summary: String(result?.summary || '').trim(),
    filteredOutCount: Math.max(0, Math.round(Number(result?.filteredOutCount) || 0)),
    taskCount: added.length
  };
  todoState.sessions = [session, ...todoState.sessions].slice(0, 30);
  todoState.activeSessionId = session.id;
  return { added, session };
}

function formatTodosForSend(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).filter(t => t && String(t.title || '').trim());
  if (!list.length) return { title: '', description: '' };
  if (list.length === 1) {
    const t = list[0];
    const meta = [t.category, t.timeframe, t.priority === 'high' ? 'Yüksek Öncelik' : ''].filter(Boolean).join(' · ');
    const lines = [t.title];
    if (t.detail) lines.push('', t.detail);
    if (meta) lines.push('', `[${meta}]`);
    return {
      title: t.title.slice(0, 180),
      description: lines.join('\n')
    };
  }
  const first = list[0].title.slice(0, 60);
  const title = `To-Do Planı (${list.length} görev): ${first}`;
  const lines = list.map((t, idx) => {
    const extras = [t.timeframe, t.category].filter(Boolean).join(' · ');
    const head = `${idx + 1}. ${t.title}${extras ? ` (${extras})` : ''}`;
    return t.detail ? `${head}\n   ${t.detail}` : head;
  });
  return {
    title: title.slice(0, 180),
    description: lines.join('\n')
  };
}

module.exports = {
  TODO_CATEGORIES,
  TODO_PRIORITIES,
  TODO_GEMINI_MODELS,
  defaultTodoState,
  ensureTodoState,
  normalizeTodoItem,
  localHeuristicExtractTodos,
  distillTodosWithGemini,
  applyDistilledTodos,
  formatTodosForSend
};

// Katman Akıllı Asistan (DİKTE) çekirdeği:
// - Kalıcı düşük gecikmeli Python işçisi üzerinden OpenAI Whisper STT + Microsoft Edge-TTS Türkçe seslendirme
// - Abonelik CLI motorları VEYA doğrudan Google AI Studio / OpenAI / Anthropic / Özel API Anahtarı desteği
// - Sürekli konuşma oturumları ("Ses Kaydı #1", #2...), tam konuşma geçmişi, 19 gerçek Katman kontrol aksiyonu
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { createInterface } = require('node:readline');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const ext = require('./assistant-ext.cjs');

const CATEGORIES = ['Görev Panosu', 'Ajan & Ekip', 'Sohbet', 'Terminal & Git', 'Hafıza & Not', 'İş & Proje', 'Yazılım', 'Kişisel', 'Diğer'];

const ACTION_TYPES = new Set([
  'board_task', 'move_task', 'update_task', 'delete_task', 'send_task_to_chat', 'todos_to_board',
  'create_agent', 'update_agent', 'delete_agent',
  'create_team', 'update_team', 'delete_team',
  'create_normal_chat', 'rename_session', 'send_chat', 'run_terminal', 'read_terminal_output', 'git_action',
  'add_note', 'delete_note', 'open_notebook', 'add_memory', 'open_memory',
  'office_control', 'open_file', 'run_operation', 'read_operation_output', 'approve_decision', 'answer_decision',
  'refresh_quotas', 'replay_splash', 'click_ui', 'fill_ui', 'close_modal',
  'switch_project', 'add_project', 'remove_project', 'navigate',
  'checklist_only', 'complete_todo', 'delete_todo', 'clear_completed_todos',
  'sleep_assistant',
  'ext_open_website', 'ext_web_search', 'ext_youtube', 'ext_open_app',
  'ext_desktop_folder', 'ext_create_doc', 'ext_lock_screen', 'ext_clock'
]);

const ACTION_LABELS = {
  board_task: 'Panoya Kart Ekle',
  move_task: 'Kartı Taşı',
  update_task: 'Kartı Düzenle',
  delete_task: 'Kartı Sil',
  send_task_to_chat: 'Kartı Sohbete Gönder',
  todos_to_board: 'To-Do List -> Pano Kartı',
  create_agent: 'Yeni Ajan Oluştur',
  update_agent: 'Ajanı Düzenle',
  delete_agent: 'Ajanı Sil',
  create_team: 'Yeni Takım Oluştur',
  update_team: 'Takımı Düzenle',
  delete_team: 'Takımı Sil',
  create_normal_chat: 'Yeni Normal Sohbet',
  rename_session: 'Sohbeti Yeniden Adlandır',
  send_chat: 'Sohbete Gönder',
  run_terminal: 'Terminal Komutu',
  read_terminal_output: 'Terminal Çıktısını Oku',
  git_action: 'Git İşlemi',
  add_note: 'Not Defterine Ekle',
  delete_note: 'Not Sil',
  open_notebook: 'Not Defterini Aç',
  add_memory: 'Proje Hafızasına Kaydet',
  open_memory: 'Proje Hafızasını Aç',
  office_control: 'Ofis Görünümü',
  open_file: 'Dosya Aç',
  run_operation: 'İşlem Çalıştır',
  read_operation_output: 'İşlem Çıktısını Oku',
  approve_decision: 'Kararı Onayla',
  answer_decision: 'Kararı Yanıtla',
  refresh_quotas: 'Kotaları Yenile',
  replay_splash: 'Açılış Animasyonu',
  click_ui: 'Arayüz Butonuna Bas',
  fill_ui: 'Pencere / Form Doldur',
  close_modal: 'Pencereyi Kapat',
  switch_project: 'Proje Değiştir',
  add_project: 'Proje Ekle',
  remove_project: 'Projeyi Kaldır',
  navigate: 'Sayfaya Git',
  checklist_only: 'To-Do List’e Ekle',
  complete_todo: 'To-Do Tamamla',
  delete_todo: 'To-Do Sil',
  clear_completed_todos: 'Bitenleri Temizle',
  sleep_assistant: 'Uykuya Geç / Kapat',
  ext_open_website: 'Web Sitesi Aç',
  ext_web_search: 'Web’de Ara',
  ext_youtube: 'YouTube’da Aç',
  ext_open_app: 'Uygulama Aç',
  ext_desktop_folder: 'Masaüstünde Klasör',
  ext_create_doc: 'Belge Yaz ve Aç',
  ext_lock_screen: 'Ekranı Kilitle',
  ext_clock: 'Saat ve Tarih'
};

const WATCH_MODES = ['off', 'normal', 'detailed'];
const WATCH_SPEEDS = ['very_slow', 'medium', 'fast'];

const DESTRUCTIVE_ACTIONS = new Set([
  'delete_agent', 'delete_team', 'delete_note', 'clear_completed_todos',
  'git_action', 'switch_project'
]);

const DANGEROUS_SHELL_RE = /\b(?:rm\s+-rf|rm\s+-fr|rmdir\s+\/s|del\s+\/[fqps]|remove-item\b.*-recurse|format\s+[a-z]:|shutdown\b|reboot\b|git\s+reset\s+--hard|git\s+push\s+(?:-f|--force)|drop\s+table|truncate\s+table)\b/i;

function isDangerousTerminalCommand(cmd = '') {
  return DANGEROUS_SHELL_RE.test(String(cmd || ''));
}

function isSafeForAutoExec(plan) {
  if (!plan || !Array.isArray(plan.items) || !plan.items.length) return false;
  if (Array.isArray(plan.warnings) && plan.warnings.length > 0) return false;
  return plan.items.every(it => {
    const type = it?.action?.type || '';
    if (DESTRUCTIVE_ACTIONS.has(type)) return false;
    if (type === 'run_terminal' && isDangerousTerminalCommand(it?.action?.params?.command)) return false;
    return true;
  });
}

function summarizeCommandOutput(label = 'İşlem', { completed = true, stillRunning = false, exitCode = null, output = '' } = {}) {
  const name = String(label || 'İşlem').trim();
  const raw = String(output || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\[Oturum kapandı[^\]]*\]/gi, '')
    .trim();
  const lines = raw
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !/^PS\s+[A-Za-z]:\\.*>\s*$/i.test(l) && !/^[A-Za-z]:\\.*>\s*$/i.test(l));

  // Test sonuçlarını hızlıca yakala (node:test, jest, vitest, pytest)
  const passMatch = /\b(?:pass|passed)\s*[:=]?\s*(\d+)\b/i.exec(raw) || /(\d+)\s+(?:passed|geçti)\b/i.exec(raw);
  const failMatch = /\b(?:fail|failed)\s*[:=]?\s*(\d+)\b/i.exec(raw) || /(\d+)\s+(?:failed|başarısız)\b/i.exec(raw);
  const urlMatch = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+\S*/i.exec(raw);
  const errLine = lines.findLast(l => /(?:error|exception|failed|err!|hata|syntaxerror|typeerror|referenceerror)/i.test(l));
  const meaningfulTail = lines.slice(-3).join(' · ').slice(0, 260);

  let statusPart = '';
  if (stillRunning && !completed) {
    statusPart = `"${name}" çalıştırıldı ve şu an arka planda çalışmaya devam ediyor.`;
  } else if (exitCode === 0) {
    statusPart = `"${name}" başarıyla tamamlandı.`;
  } else if (exitCode != null) {
    statusPart = `"${name}" hata kodu ${exitCode} ile sonlandı.`;
  } else {
    statusPart = `"${name}" tamamlandı.`;
  }

  const detailBits = [];
  if (passMatch || failMatch) {
    const p = passMatch ? Number(passMatch[1]) : null;
    const f = failMatch ? Number(failMatch[1]) : null;
    if (p != null && f != null) detailBits.push(`Test sonucu: ${p} geçti, ${f} başarısız.`);
    else if (p != null) detailBits.push(`${p} test geçti.`);
    else if (f != null) detailBits.push(`${f} test başarısız oldu.`);
  }
  if (urlMatch) detailBits.push(`Adres: ${urlMatch[0]}.`);
  if (exitCode && exitCode !== 0 && errLine) {
    detailBits.push(`Hata detayı: ${errLine.slice(0, 180)}.`);
  } else if (!detailBits.length && meaningfulTail) {
    detailBits.push(`Son çıktı: ${meaningfulTail}`);
  } else if (!detailBits.length && !raw) {
    detailBits.push('Herhangi bir çıktı metni üretmedi.');
  }

  return `${statusPart} ${detailBits.join(' ')}`.replace(/\s+/g, ' ').trim();
}

function buildCompletionReply(items = [], planReply = '') {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return String(planReply || 'Tamamlandı.').trim();
  const doneItems = list.filter(x => x.status === 'done');
  const errItems = list.filter(x => x.status === 'error');

  // Yalnızca sayfa geçişi yapılıp planReply içinde kullanıcı sorusunun cevabı varsa (örn. kotaları say) onu koru
  const onlyNavigate = list.every(it => (it?.action?.type || '') === 'navigate');
  const replyLooksLikeKickoff = /(?:yapıyorum|başlıyorum|açıyorum|oluşturuyorum|ekliyorum|geçiyorum|çalıştırıyorum|kontrol ediyorum|onaylaman yeterli|başla.? demen)/iu.test(String(planReply || ''));
  if (onlyNavigate && errItems.length === 0 && planReply && !replyLooksLikeKickoff && String(planReply).trim().length > 24) {
    return String(planReply).trim();
  }

  if (list.length === 1) {
    const it = list[0];
    if (it.status === 'error') {
      return `${it.title || 'İşlem'} sırasında bir hata oluştu: ${it.resultMessage || 'tamamlanamadı'}.`;
    }
    if (it.commandSummary) return it.commandSummary;
    const msg = String(it.resultMessage || it.doneNarration || `${it.title} tamamlandı.`).trim();
    return /[.!?]$/.test(msg) ? msg : msg + '.';
  }

  const parts = [];
  for (const it of doneItems.slice(0, 4)) {
    const piece = String(it.commandSummary || it.resultMessage || it.doneNarration || it.title || '').trim().replace(/[.!?]+$/, '');
    if (piece) parts.push(piece);
  }
  if (errItems.length) {
    const errPart = errItems.map(e => `${e.title || 'Adım'} (${e.resultMessage || 'hata'})`).join(', ');
    if (parts.length) return `Tamamladıklarım: ${parts.join('. ')}. Ancak şu adımda hata oldu: ${errPart}.`;
    return `İşlemler sırasında hata oluştu: ${errPart}.`;
  }
  if (parts.length) return `Tamamladım. ${parts.join('. ')}.`;
  return `Toplam ${doneItems.length} işlem başarıyla tamamlandı.`;
}

const API_PROVIDERS = {
  gemini: {
    name: 'Google AI Studio (Gemini)',
    defaultModel: 'gemini-3-flash-preview',
    models: ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']
  },
  openai: {
    name: 'OpenAI (ChatGPT)',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1', 'gpt-4o']
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-5']
  },
  custom: {
    name: 'Özel (OpenAI Uyumlu)',
    defaultModel: 'gpt-4o-mini',
    models: []
  }
};

function filterGeminiModels(rawModels = []) {
  const out = [];
  const seen = new Set();
  for (const m of (Array.isArray(rawModels) ? rawModels : [])) {
    const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
    if (methods.length && !methods.includes('generateContent')) continue;
    const id = String(m?.name || '').replace(/^models\//, '').trim();
    if (!id || seen.has(id)) continue;
    if (!/^gemini-/i.test(id)) continue;
    if (/(?:embedding|aqa|imagen|veo|tts|robotics|computer-use|bisociative)/i.test(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(m?.displayName || id).trim(),
      desc: String(m?.description || '').trim().slice(0, 120)
    });
  }
  const rank = id => {
    const l = id.toLowerCase();
    if (/gemini-3(?:\.\d+)?-flash/.test(l)) return 0;
    if (/gemini-3(?:\.\d+)?-pro/.test(l)) return 1;
    if (/gemini-2\.5-flash(?!-lite)/.test(l)) return 2;
    if (/gemini-2\.5-pro/.test(l)) return 3;
    if (/gemini-2\.5-flash-lite/.test(l)) return 4;
    if (/gemini-2\.0-flash/.test(l)) return 5;
    return 10;
  };
  return out.sort((a, b) => (rank(a.id) - rank(b.id)) || b.id.localeCompare(a.id));
}

async function fetchApiModels({ provider = 'gemini', apiKey = '', baseUrl = '' } = {}) {
  const key = String(apiKey || '').trim();
  if (!key) return [];
  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`;
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) throw Error(`Google AI Studio model listesi alınamadı (HTTP ${res.status})`);
    const data = await res.json();
    return filterGeminiModels(data?.models || []);
  }
  if (provider === 'openai' || provider === 'custom') {
    const endpoint = (provider === 'custom' && baseUrl ? baseUrl.replace(/\/+$/, '') : 'https://api.openai.com/v1') + '/models';
    const res = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + key } });
    if (!res.ok) throw Error(`Model listesi alınamadı (HTTP ${res.status})`);
    const data = await res.json();
    const list = (data?.data || [])
      .map(m => ({ id: String(m?.id || '').trim(), name: String(m?.id || '').trim() }))
      .filter(m => m.id && (provider === 'custom' || /^(?:gpt-|o[134]-|chatgpt-)/i.test(m.id)) && !/(?:audio|realtime|transcribe|tts|whisper|embedding|dall-e|moderation)/i.test(m.id))
      .slice(0, 50);
    return list;
  }
  return (API_PROVIDERS[provider]?.models || []).map(id => ({ id, name: id }));
}

const TTS_VOICES = [
  { id: 'tr-TR-EmelNeural', name: 'Emel (Türkçe · Kadın · Doğal)' },
  { id: 'tr-TR-AhmetNeural', name: 'Ahmet (Türkçe · Erkek · Doğal)' },
  { id: 'en-US-AvaMultilingualNeural', name: 'Ava (Çok Dilli TR · Kadın · Sıcak)' },
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (Çok Dilli TR · Erkek · Akıcı)' },
  { id: 'en-US-EmmaMultilingualNeural', name: 'Emma (Çok Dilli TR · Kadın · Enerjik)' },
  { id: 'en-US-BrianMultilingualNeural', name: 'Brian (Çok Dilli TR · Erkek · Tok)' },
  { id: 'fr-FR-VivienneMultilingualNeural', name: 'Vivienne (Çok Dilli TR · Kadın · Yumuşak)' },
  { id: 'fr-FR-RemyMultilingualNeural', name: 'Remy (Çok Dilli TR · Erkek · Doğal)' }
];

const TTS_RATES = ['+0%', '+10%', '+18%', '+25%'];

const GEMINI_VOICES = [
  { id: 'Kore', name: 'Kore (Gemini · Kadın · Net & Doğal)' },
  { id: 'Aoede', name: 'Aoede (Gemini · Kadın · Sıcak)' },
  { id: 'Leda', name: 'Leda (Gemini · Kadın · Yumuşak)' },
  { id: 'Zephyr', name: 'Zephyr (Gemini · Kadın · Canlı)' },
  { id: 'Puck', name: 'Puck (Gemini · Erkek · Enerjik)' },
  { id: 'Charon', name: 'Charon (Gemini · Erkek · Tok)' },
  { id: 'Fenrir', name: 'Fenrir (Gemini · Erkek · Güçlü)' },
  { id: 'Orus', name: 'Orus (Gemini · Erkek · Dengeli)' }
];

const EMA_VOICES = [
  { id: 'ema:natural', name: 'EMA Kadın · Doğal Türkçe (1.0x)', speed: 1.0, seed: 42 },
  { id: 'ema:fast', name: 'EMA Kadın · Hızlı Asistan (1.14x)', speed: 1.14, seed: 42 },
  { id: 'ema:calm', name: 'EMA Kadın · Sakin Anlatıcı (0.92x)', speed: 0.92, seed: 7 }
];

const ANTALIA_VOICES = [
  { id: 'antalia:natural', name: 'Antalia Erkek · Doğal Türkçe (0.95x)', speed: 0.95, seed: 0 },
  { id: 'antalia:fast', name: 'Antalia Erkek · Hızlı Asistan (1.10x)', speed: 1.10, seed: 0 },
  { id: 'antalia:calm', name: 'Antalia Erkek · Sakin Anlatıcı (0.88x)', speed: 0.88, seed: 7 }
];
const DICTATION_MODEL = 'gemini-3-flash-preview';
const GEMINI_TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];

const CONFIRM_RE = /^(?:evet|tamam|olur|onayla|onaylıyorum|başla|başlat|uygula|devam|devam et|yap|yapabilirsin|hadi|hadi başla|başlayalım|harika|süper|aynen|doğru|geç|gönder|uygun)(?:\s+(?:başla|başlat|uygula|yap|devam|et|olur|tamam|lütfen|kanka|asistan|hemen)){0,3}[.!,\s]*$/iu;
const REJECT_RE = /^(?:hayır|iptal|iptal et|vazgeç|vazgeçtim|reddet|dur|yapma|olmaz|yanlış|istemiyorum)(?:\s+(?:et|lütfen|kanka|iptal|dur)){0,3}[.!,\s]*$/iu;

function detectVoiceConfirmation(text) {
  const t = String(text || '').trim().replace(/["""'']/g, '').toLocaleLowerCase('tr');
  return t.length > 0 && t.length <= 48 && CONFIRM_RE.test(t);
}

function detectVoiceRejection(text) {
  const t = String(text || '').trim().replace(/["""'']/g, '').toLocaleLowerCase('tr');
  return t.length > 0 && t.length <= 48 && REJECT_RE.test(t);
}

function defaultAssistantState() {
  return {
    mascot: 'luma',
    floatingVisible: true,
    watchMode: 'normal', // 'off' | 'normal' | 'detailed'
    watchActions: true,
    watchSpeed: 'medium', // 'very_slow' | 'medium' | 'fast'
    ttsEnabled: true,
    autoExecute: true,
    silenceMs: 550,
    voiceEngine: 'gemini', // 'gemini' (Saf Gemini 3 Flash direkt ses) | 'local' (Faster-Whisper)
    geminiVoice: 'Kore',
    emaVoice: 'ema:natural',
    antaliaVoice: 'antalia:natural',
    ttsVoice: 'tr-TR-EmelNeural',
    ttsRate: '+10%',
    whisperModel: 'base',
    ttsEngine: 'ema',
    authMode: 'api', // 'subscription' | 'api'
    engine: '',
    model: '',
    apiProvider: 'gemini',
    apiModel: 'gemini-3-flash-preview',
    apiBaseUrl: '',
    wakeWord: ext.defaultWakeConfig(),
    externalControl: ext.defaultExternalControl(),
    tasks: [],
    history: [],
    sessions: [],
    activeSessionId: '',
    sessionSeq: 0,
    pendingPlan: null,
    lastReply: 'Merhaba! Canlı sesli iletişimi veya tek seferlik dikteyi başlatıp benimle doğrudan konuşabilirsin.',
    status: 'idle'
  };
}

function ensureAssistantState(s) {
  if (!s.assistant || typeof s.assistant !== 'object') s.assistant = defaultAssistantState();
  const a = s.assistant;
  const def = defaultAssistantState();
  if (!a.mascot) a.mascot = def.mascot;
  if (typeof a.floatingVisible !== 'boolean') a.floatingVisible = true;
  if (WATCH_MODES.includes(a.watchMode)) {
    a.watchActions = a.watchMode !== 'off';
  } else {
    a.watchMode = a.watchActions === false ? 'off' : 'normal';
    a.watchActions = a.watchMode !== 'off';
  }
  if (!WATCH_SPEEDS.includes(a.watchSpeed)) a.watchSpeed = 'medium';
  if (typeof a.ttsEnabled !== 'boolean') a.ttsEnabled = true;
  if (typeof a.autoExecute !== 'boolean') a.autoExecute = true;
  if (!Number.isFinite(a.silenceMs) || a.silenceMs < 300 || a.silenceMs > 5000) a.silenceMs = 550;
  if (!['gemini', 'local'].includes(a.voiceEngine)) a.voiceEngine = def.voiceEngine;
  if (!GEMINI_VOICES.some(v => v.id === a.geminiVoice)) a.geminiVoice = def.geminiVoice;
  // Eski birlesik emaVoice=antalia:* kaydini ayri antalia kategorisine tasi
  if (typeof a.emaVoice === 'string' && a.emaVoice.startsWith('antalia:')) {
    if (!a.antaliaVoice) a.antaliaVoice = ANTALIA_VOICES.some(v => v.id === a.emaVoice) ? a.emaVoice : 'antalia:natural';
    if (a.ttsEngine === 'ema') a.ttsEngine = 'antalia';
    a.emaVoice = 'ema:natural';
  }
  if (!EMA_VOICES.some(v => v.id === a.emaVoice)) a.emaVoice = def.emaVoice;
  if (!ANTALIA_VOICES.some(v => v.id === a.antaliaVoice)) a.antaliaVoice = def.antaliaVoice;
  if (!a.ttsVoice) a.ttsVoice = def.ttsVoice;
  if (!TTS_RATES.includes(a.ttsRate)) a.ttsRate = '+10%';
  if (!['tiny', 'base', 'small'].includes(a.whisperModel)) a.whisperModel = 'base';
  if (!['gemini', 'ema', 'antalia', 'edge'].includes(a.ttsEngine)) {
    a.ttsEngine = a.voiceEngine === 'gemini' ? 'gemini' : 'edge';
  }
  if (!['subscription', 'api'].includes(a.authMode)) a.authMode = def.authMode;
  if (typeof a.engine !== 'string') a.engine = '';
  if (typeof a.model !== 'string') a.model = '';
  if (!API_PROVIDERS[a.apiProvider]) a.apiProvider = 'gemini';
  if (typeof a.apiModel !== 'string') a.apiModel = '';
  if (typeof a.apiBaseUrl !== 'string') a.apiBaseUrl = '';
  a.wakeWord = ext.normalizeWakeConfig(a.wakeWord);
  a.externalControl = ext.normalizeExternalControl(a.externalControl);
  if (!Array.isArray(a.tasks)) a.tasks = [];
  if (!Array.isArray(a.history)) a.history = [];
  if (!Array.isArray(a.sessions)) a.sessions = [];
  if (typeof a.activeSessionId !== 'string') a.activeSessionId = '';
  if (!Number.isFinite(a.sessionSeq)) a.sessionSeq = a.sessions.length;
  if (typeof a.lastReply !== 'string') a.lastReply = def.lastReply;
  if (!a.status) a.status = 'idle';
  return a;
}

function ensureActiveSession(a) {
  let sess = a.sessions.find(x => x.id === a.activeSessionId && !x.closed);
  if (!sess) {
    a.sessionSeq = (Number(a.sessionSeq) || 0) + 1;
    const now = Date.now();
    sess = {
      id: 'vs_' + randomUUID().slice(0, 8),
      number: a.sessionSeq,
      title: `Ses Kaydı #${a.sessionSeq}`,
      startedAt: now,
      updatedAt: now,
      closed: false,
      turns: []
    };
    a.sessions.unshift(sess);
    a.sessions = a.sessions.slice(0, 50);
    a.activeSessionId = sess.id;
  }
  return sess;
}

function appendSessionTurn(a, role, text, meta = {}) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const sess = ensureActiveSession(a);
  const durationMs = Number.isFinite(Number(meta.durationMs)) && Number(meta.durationMs) > 0
    ? Math.round(Number(meta.durationMs))
    : 0;
  const turn = {
    id: 'vt_' + randomUUID().slice(0, 8),
    role: role === 'user' ? 'user' : 'assistant',
    text: clean,
    time: Date.now(),
    via: meta.via || 'text',
    itemsCount: Number(meta.itemsCount) || 0,
    executed: Boolean(meta.executed),
    ...(durationMs > 0 ? { durationMs } : {}),
    actions: Array.isArray(meta.actions) ? meta.actions.slice(0, 8) : []
  };
  sess.turns.push(turn);
  sess.turns = sess.turns.slice(-120);
  sess.updatedAt = turn.time;
  return sess;
}

function closeActiveSession(a) {
  const sess = a.sessions.find(x => x.id === a.activeSessionId);
  if (sess) sess.closed = true;
  a.activeSessionId = '';
  return sess;
}

function buildAppContextSnapshot(s) {
  const projObj = s?.projects?.find(p => p.folder === s.project) || null;
  const projName = projObj?.name || path.basename(String(s?.project || 'Proje'));
  const roles = (s?.roles || []).map(r => ({ id: r.id, name: r.name, kind: r.kind || 'worker' }));
  const usageMap = s?.usage || {};
  const agents = (s?.agents || []).map(a => {
    const u = usageMap[a.id] || {};
    return {
      id: a.id,
      name: a.name,
      role: roles.find(r => r.id === a.role)?.name || a.role,
      roleId: a.role,
      engine: a.engine,
      model: a.model || '',
      effort: a.effort || '',
      enabled: a.enabled !== false,
      tokens: Number(u.tokens) || 0,
      turns: Number(u.turns) || 0
    };
  });
  const teams = (s?.teams || []).map(t => ({
    id: t.id,
    name: t.name,
    lead: agents.find(a => a.id === t.lead)?.name || t.lead,
    members: (t.members || []).map(id => agents.find(a => a.id === id)?.name || id)
  }));
  const boardTasks = (s?.tasks || []).filter(t => !t.queued).slice(-35).map(t => ({
    id: t.id,
    title: t.title,
    status: t.status,
    target: agents.find(a => a.id === t.target)?.name || teams.find(tm => tm.id === t.target)?.name || ''
  }));
  const normalChats = (s?.normalChats || []).slice(0, 12).map(c => ({
    id: c.id, title: c.title, engine: c.engine, model: c.model || '', effort: c.effort || ''
  }));
  const projects = (s?.projects || []).map(p => ({ id: p.id, name: p.name, folder: p.folder }));
  const notes = (s?.notebook || []).slice(0, 12).map(n => ({ id: n.id, title: n.title, snippet: String(n.body || '').slice(0, 120) }));
  const rawTodos = Array.isArray(s?.todoPlanner?.tasks) ? s.todoPlanner.tasks : (s?.assistant?.tasks || []);
  const assistantTasks = rawTodos.slice(0, 30).map(t => ({
    id: t.id,
    title: t.title,
    category: t.category || 'Diğer',
    priority: t.priority || 'medium',
    timeframe: t.timeframe || '',
    completed: Boolean(t.completed)
  }));
  const reports = (s?.reports || []).slice(-10).reverse().map(r => ({
    id: r.id,
    title: r.title,
    agent: agents.find(a => a.id === r.agent)?.name || teams.find(t => t.id === r.target)?.name || '',
    snippet: String(r.text || '').replace(/\s+/g, ' ').slice(0, 140)
  }));
  const decisions = (s?.decisions || []).slice(-10).reverse().map(d => ({
    id: d.id,
    title: d.title,
    status: d.status,
    kind: d.kind || 'question',
    agent: agents.find(a => a.id === d.agent)?.name || ''
  }));
  const opOutputs = s?.operationOutputs || {};
  const termMap = new Map((s?.terminals || []).map(t => [t.id, t]));
  const operations = (projObj?.operations || []).slice(0, 40).map(o => {
    const t = termMap.get('op-' + o.id);
    const state = t ? (!t.closed ? 'Çalışıyor' : t.exitCode === 0 ? 'Tamamlandı' : `Hata(${t.exitCode ?? '?'})`) : 'Hazır';
    const tail = String(opOutputs[o.id] || t?.outputTail || '').trim().slice(-220);
    return {
      id: o.id,
      name: o.name,
      command: o.command || '',
      state,
      ...(t && t.exitCode != null ? { exitCode: t.exitCode } : {}),
      ...(tail ? { outputTail: tail } : {})
    };
  });
  const terminals = (s?.terminals || []).slice(-12).map(t => ({
    id: t.id,
    label: t.label || t.engine || 'PowerShell',
    engine: t.engine || '',
    working: Boolean(t.working),
    closed: Boolean(t.closed),
    ...(t.exitCode != null ? { exitCode: t.exitCode } : {}),
    ...(t.outputTail ? { outputTail: String(t.outputTail).slice(-220) } : {})
  }));
  // Motor kotaları ve token kullanımı (Araçlar sayfasındaki gerçek veriler)
  const engineTokens = {};
  for (const tk of (s?.tasks || [])) {
    for (const m of (tk.metrics || [])) {
      if (m?.engine && m.known) engineTokens[m.engine] = (engineTokens[m.engine] || 0) + (Number(m.tokens) || 0);
    }
  }
  const enginesInfo = {};
  for (const [k, v] of Object.entries(s?.engines || {})) {
    const q = v?.quota || v?.observedQuota || {};
    const groups = Array.isArray(q.groups) ? q.groups.slice(0, 4).map(g => ({
      name: g.name,
      usedPct: Number.isFinite(g?.primary?.usedPercent) ? Math.round(g.primary.usedPercent) : null,
      remPct: Number.isFinite(g?.primary?.remainingPercent) ? Math.round(g.primary.remainingPercent) : null
    })) : [];
    enginesInfo[k] = {
      installed: Boolean(v?.installed),
      auth: v?.auth || '',
      version: v?.version || '',
      models: (v?.models || []).slice(0, 8).map(m => m.id || m),
      primaryUsedPct: Number.isFinite(q?.primary?.usedPercent) ? Math.round(q.primary.usedPercent) : null,
      primaryRemPct: Number.isFinite(q?.primary?.remainingPercent) ? Math.round(q.primary.remainingPercent) : null,
      secondaryUsedPct: Number.isFinite(q?.secondary?.usedPercent) ? Math.round(q.secondary.usedPercent) : null,
      secondaryRemPct: Number.isFinite(q?.secondary?.remainingPercent) ? Math.round(q.secondary.remainingPercent) : null,
      groups,
      tokens: engineTokens[k] || 0
    };
  }
  const installedEngines = Object.entries(s?.engines || {}).filter(([, v]) => v?.installed).map(([k]) => k);
  const floors = Array.isArray(s?.floors) ? s.floors : ['Stüdyo'];
  const asstState = s?.assistant || {};
  const mascotProf = ext.mascotWakeProfile(asstState.mascot);
  return {
    appVersion: s?.appVersion || '1.5.3',
    currentPage: s?.currentPage || '',
    mascotId: mascotProf.id,
    mascotName: mascotProf.name,
    externalControl: ext.normalizeExternalControl(asstState.externalControl),
    projectName: projName,
    projectPath: s?.project || '',
    projects,
    floors,
    installedEngines,
    enginesInfo,
    roles,
    agents,
    teams,
    boardTasks,
    assistantTasks,
    normalChats,
    reports,
    decisions,
    notes,
    memoryInfo: s?.memoryInfo || null,
    operations,
    terminals,
    topFiles: Array.isArray(s?.topFiles) ? s.topFiles.slice(0, 25) : [],
    liveUi: (s?.liveUi && typeof s.liveUi === 'object') ? s.liveUi : null
  };
}

function unpackJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const cand = fenced ? fenced[1].trim() : text;
  try { return JSON.parse(cand) } catch { }
  const start = cand.indexOf('{'), end = cand.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(cand.slice(start, end + 1)) } catch { }
  }
  return null;
}

function inferEngineFromModel(model = '', engineData = {}) {
  const m = String(model || '').trim();
  if (!m) return '';
  for (const k of ['codex', 'claude', 'gemini', 'opencode']) {
    const list = engineData?.[k]?.models || [];
    if (list.some(x => x?.id === m)) return k;
  }
  const low = m.toLowerCase();
  if (/^(?:gpt-|o[134]-|codex)/.test(low)) return 'codex';
  if (/^(?:claude-|haiku|sonnet|opus|fable|default$)/.test(low)) return low.includes('-high') || low.includes('-medium') || low.includes('-low') ? 'gemini' : 'claude';
  if (/^gemini-/.test(low)) return 'gemini';
  if (m.includes('/')) return 'opencode';
  return '';
}

function pickBestEngine(engineData = {}, preferredEngine = '', preferredModel = '') {
  if (preferredEngine && engineData?.[preferredEngine]?.installed) return preferredEngine;
  const inferred = inferEngineFromModel(preferredModel, engineData);
  if (inferred && engineData?.[inferred]?.installed) return inferred;
  for (const k of ['codex', 'claude', 'gemini', 'opencode']) {
    if (engineData?.[k]?.installed) return k;
  }
  return preferredEngine || inferred || 'gemini';
}

function resolveEngineAndModel(preferredEngine = '', preferredModel = '', engineData = {}) {
  const inferred = inferEngineFromModel(preferredModel, engineData);
  let engine = pickBestEngine(engineData, preferredEngine, preferredModel);
  let model = String(preferredModel || '').trim();
  // Seçili model başka bir motora aitse ya doğru motora yönlendir ya da uyumsuz modeli temizle
  if (model && inferred && inferred !== engine) {
    if (!preferredEngine && engineData?.[inferred]?.installed) {
      engine = inferred;
    } else {
      model = '';
    }
  }
  return { engine, model };
}

const PAGE_LABELS = Object.freeze({
  office: 'Ofis',
  agents: 'Takımlar ve Ajanlar',
  chat: 'Sohbetler',
  assistant: 'Akıllı Asistan',
  tasks: 'Görev Panosu',
  todo: 'To-Do List',
  reports: 'Raporlar',
  decisions: 'Kararlar',
  files: 'Dosyalar',
  git: 'Kaynak Kontrolü',
  terminal: 'Terminal',
  operations: 'İşlemler',
  motors: 'Araçlar',
  about: 'Hakkında',
  projects: 'Çalışma Alanı'
});

const PAGE_ALIAS_MAP = Object.freeze({
  office: 'office', ofis: 'office', '3d ofis': 'office', '3b ofis': 'office', stüdyo: 'office',
  agents: 'agents', teams: 'agents', ajanlar: 'agents', takımlar: 'agents', 'takımlar ve ajanlar': 'agents', 'ajanlar ve takımlar': 'agents', roller: 'agents', ekip: 'agents', ekipler: 'agents',
  chat: 'chat', chats: 'chat', sohbet: 'chat', sohbetler: 'chat', konuşmalar: 'chat',
  assistant: 'assistant', asistan: 'assistant', 'akıllı asistan': 'assistant',
  tasks: 'tasks', task: 'tasks', board: 'tasks', kanban: 'tasks', pano: 'tasks', 'görev panosu': 'tasks', 'görev paneli': 'tasks', 'görevler': 'tasks', 'görev tahtası': 'tasks',
  todo: 'todo', todos: 'todo', 'to-do': 'todo', 'to-do list': 'todo', 'to do': 'todo', 'to do list': 'todo', yapılacaklar: 'todo', 'yapılacaklar listesi': 'todo',
  reports: 'reports', report: 'reports', rapor: 'reports', raporlar: 'reports',
  decisions: 'decisions', decision: 'decisions', karar: 'decisions', kararlar: 'decisions',
  files: 'files', file: 'files', dosya: 'files', dosyalar: 'files',
  git: 'git', 'source control': 'git', 'kaynak kontrolü': 'git', 'kaynak kontrol': 'git',
  terminal: 'terminal', terminals: 'terminal', terminaller: 'terminal', konsol: 'terminal',
  operations: 'operations', operation: 'operations', ops: 'operations', işlem: 'operations', işlemler: 'operations',
  motors: 'motors', tools: 'motors', engines: 'motors', araçlar: 'motors', motorlar: 'motors',
  about: 'about', hakkında: 'about',
  projects: 'projects', project: 'projects', workspace: 'projects', proje: 'projects', projeler: 'projects', 'çalışma alanı': 'projects', 'projeleri yönet': 'projects'
});

function normalizePageKey(raw = '') {
  const n = String(raw || '')
    .toLocaleLowerCase('tr')
    .replace(/[.,!?;:"'`()[\]{}“”’‘]/g, ' ')
    .replace(/\b(?:sayfası(?:nı|na|nda|ndan)?|sekmesi(?:ni|ne|nde)?|bölümü(?:nü|ne|nde)?|alanı(?:nı|na|nda)?|ekranı(?:nı|na|nda)?|menüsü(?:nü|ne)?)\b/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!n) return '';
  if (PAGE_ALIAS_MAP[n]) return PAGE_ALIAS_MAP[n];
  for (const [alias, canon] of Object.entries(PAGE_ALIAS_MAP)) {
    if (alias.length >= 4 && (n === alias || n.includes(alias))) return canon;
  }
  return PAGE_LABELS[n] ? n : '';
}

function tryFastLocalNavigation(text = '') {
  const cleaned = String(text || '').trim();
  if (!cleaned || cleaned.length > 72 || /\?/.test(cleaned)) return null;
  // Çoklu adım, soru veya içerik işlemi varsa asla kısayola sokma — tam yapay zekâ planlasın
  if (/\b(?:ve|sonra|bir\s+de|ayrıca|ekle|oluştur|kur|sil|kaldır|taşı|değiştir|güncelle|çalıştır|başlat|durdur|oku|yaz|gönder|ara|say|kaç|neler|nedir|nasıl|kimler|listele|kart|ajan|takım|not|hafıza|mesaj|komut|belge|klasör|youtube|google|site)\b/iu.test(cleaned)) {
    return null;
  }
  const m = /^(?:(?:lütfen|kanka|asistan|hemen|şimdi|bana|bir|şu)\s+){0,2}(.+?)(?:\s+(?:sayfası(?:nı|na)|sekmesi(?:ni|ne)|bölümü(?:nü|ne)|alanı(?:nı|na)|ekranı(?:nı|na)|kısmı(?:nı|na)))?\s*(?:aç|açar\s*mısın|açabilir\s*misin|git|geç|göster|getir)[!.,\s]*$/iu.exec(cleaned);
  if (!m) return null;
  const rawTarget = m[1]
    .replace(/(?:yı|yi|yu|yü|nı|ni|nu|nü|sı|si|su|sü|ı|i|u|ü|ya|ye|na|ne|a|e)$/iu, '')
    .trim();
  const page = normalizePageKey(m[1]) || normalizePageKey(rawTarget);
  if (!page) return null;
  const label = PAGE_LABELS[page] || page;
  return {
    intent: 'plan',
    transcript: cleaned,
    reply: `Tamam, ${label} sayfasını açıyorum.`,
    summary: `${label} sayfasına geçiliyor.`,
    filteredOutCount: 0,
    warnings: [],
    aiSource: 'local:nav',
    items: [{
      id: 'asst_' + randomUUID().slice(0, 8),
      title: `${label} sayfasını aç`,
      detail: cleaned,
      narration: `${label} sayfasına geçiyorum.`,
      doneNarration: `${label} sayfasını açtım.`,
      category: 'Diğer',
      priority: 'medium',
      timeframe: '',
      action: { type: 'navigate', params: { page } },
      status: 'pending',
      completed: false,
      createdAt: Date.now()
    }]
  };
}

function buildCompactContext(appSnap = {}) {
  const curPage = normalizePageKey(appSnap.currentPage) || String(appSnap.currentPage || '').trim();
  const lines = [];
  const projs = (appSnap.projects || []).map(p => p.name).filter(Boolean).slice(0, 8);
  lines.push(`Aktif Proje: ${appSnap.projectName || 'Katman'} (Katman v${appSnap.appVersion || '1.5.3'})${appSnap.mascotName ? ' | Aktif Maskot: ' + appSnap.mascotName : ''}${appSnap.currentPage ? ' | Açık Sayfa: ' + appSnap.currentPage : ''}${projs.length > 1 ? ' | Projeler: ' + projs.join(', ') : ''}`);
  lines.push(ext.buildExternalContextLine(appSnap.externalControl));
  if ((appSnap.floors || []).length && (!curPage || curPage === 'office' || curPage === 'agents')) {
    lines.push(`Ofis Katları(${appSnap.floors.length}): ${appSnap.floors.join(', ')}`);
  }
  // Motorlar, kotalar ve token kullanımı (Araçlar sayfası canlı verisi)
  const engEntries = Object.entries(appSnap.enginesInfo || {});
  if (engEntries.length) {
    const detailedMotors = !curPage || curPage === 'motors' || curPage === 'assistant';
    const parts = engEntries.map(([k, e]) => {
      if (!e.installed) return `${k}: kurulu değil`;
      const qBits = [];
      if (e.primaryUsedPct !== null) qBits.push(`5saat:%${e.primaryUsedPct} kul`);
      if (e.secondaryUsedPct !== null) qBits.push(`hafta:%${e.secondaryUsedPct} kul`);
      if (e.groups?.length) qBits.push(e.groups.filter(g => g.usedPct !== null).map(g => `${g.name}:%${g.usedPct}`).join('/'));
      if (detailedMotors && e.tokens > 0) qBits.push(`${e.tokens} tok`);
      const mTxt = detailedMotors && e.models?.length ? ` [${e.models.slice(0, 3).join(',')}]` : '';
      return `${k}(${e.auth || 'kurulu'}${qBits.length ? ' | ' + qBits.filter(Boolean).join(', ') : ''}${mTxt})`;
    });
    lines.push(`Motorlar & Kotalar: ${parts.join(' ; ')}`);
  }
  const agentsMax = (!curPage || curPage === 'agents' || curPage === 'office' || curPage === 'chat') ? 12 : 6;
  const agents = (appSnap.agents || []).slice(0, agentsMax).map(a => `${a.name}(${a.role || a.roleId}/${a.engine}${a.effort ? '/' + a.effort : ''}${a.tokens ? `, ${a.tokens}tok` : ''})`);
  lines.push(`Ajanlar(${(appSnap.agents || []).length}): ${agents.length ? agents.join(', ') : 'yok'}`);
  if ((appSnap.teams || []).length) {
    const teamsMax = (!curPage || curPage === 'agents' || curPage === 'office' || curPage === 'chat') ? 8 : 4;
    lines.push(`Takımlar(${appSnap.teams.length}): ${appSnap.teams.slice(0, teamsMax).map(t => `${t.name}[${(t.members || []).join(',')}]`).join(' ; ')}`);
  }
  if ((appSnap.normalChats || []).length) {
    const chatMax = (!curPage || curPage === 'chat') ? 6 : 3;
    lines.push(`Normal Sohbetler(${appSnap.normalChats.length}): ${appSnap.normalChats.slice(0, chatMax).map(c => `${c.title}(${c.engine}${c.model ? '/' + c.model : ''})`).join(', ')}`);
  }
  const taskMax = (!curPage || curPage === 'tasks') ? 14 : 6;
  const bTasks = (appSnap.boardTasks || []).slice(-taskMax).map(t => `[${t.status}] ${t.title}`);
  lines.push(`Görev Panosu(${(appSnap.boardTasks || []).length}): ${bTasks.length ? bTasks.join(' ; ') : 'boş'}`);
  const todoMax = (!curPage || curPage === 'todo' || curPage === 'assistant') ? 14 : 6;
  const todos = (appSnap.assistantTasks || []).slice(0, todoMax).map(t => `${t.completed ? '[x]' : '[ ]'} ${t.title}${t.timeframe ? ' (' + t.timeframe + ')' : ''}`);
  lines.push(`To-Do List(${(appSnap.assistantTasks || []).length}): ${todos.length ? todos.join(' ; ') : 'boş'}`);
  if ((appSnap.reports || []).length) {
    const repMax = (!curPage || curPage === 'reports') ? 5 : 2;
    lines.push(`Raporlar(${appSnap.reports.length}): ${appSnap.reports.slice(0, repMax).map(r => `${r.title}(${r.agent || 'ajan'})`).join(' ; ')}`);
  }
  if ((appSnap.decisions || []).length) {
    const decMax = (!curPage || curPage === 'decisions') ? 5 : 2;
    lines.push(`Kararlar(${appSnap.decisions.length}): ${appSnap.decisions.slice(0, decMax).map(d => `[${d.status}] ${d.title}`).join(' ; ')}`);
  }
  if ((appSnap.notes || []).length) {
    const noteMax = !curPage ? 6 : 3;
    lines.push(`Not Defteri(${appSnap.notes.length}): ${appSnap.notes.slice(0, noteMax).map(n => n.title).join(', ')}`);
  }
  if (appSnap.memoryInfo) {
    lines.push(`Proje Hafızası: ${appSnap.memoryInfo.active ? 'Aktif' : 'Pasif'} (${appSnap.memoryInfo.count || 0} not${appSnap.memoryInfo.titles?.length ? ': ' + appSnap.memoryInfo.titles.slice(0, 5).join(', ') : ''})`);
  }
  if ((appSnap.operations || []).length) {
    const showAllOps = !curPage || curPage === 'operations' || appSnap.operations.length <= 6;
    const opsList = showAllOps ? appSnap.operations : appSnap.operations.slice(0, 6);
    const opsSummary = opsList.map(o => {
      const cmdPart = showAllOps && o.command ? ` \`${o.command}\`` : '';
      const stPart = o.state && o.state !== 'Hazır' ? ` [${o.state}]` : ' [Hazır]';
      const outPart = showAllOps && o.outputTail ? ` (son: ${o.outputTail.replace(/\s+/g, ' ').slice(-90)})` : '';
      return `${o.name}${cmdPart}${stPart}${outPart}`;
    }).join(' ; ');
    lines.push(`İşlemler(${appSnap.operations.length}): ${opsSummary}${!showAllOps ? ` …(+${appSnap.operations.length - opsList.length})` : ''}`);
  }
  if ((appSnap.terminals || []).length) {
    const showAllTerms = !curPage || curPage === 'terminal' || curPage === 'operations';
    const termList = showAllTerms ? appSnap.terminals : appSnap.terminals.filter(t => !t.closed || t.working).slice(-4);
    if (termList.length) {
      lines.push(`Terminaller(${appSnap.terminals.length}): ${termList.map(t => `${t.label}[${t.closed ? (t.exitCode === 0 ? 'bitti' : 'kapalı:' + (t.exitCode ?? '?')) : (t.working ? 'çalışıyor' : 'açık')}]${showAllTerms && t.outputTail ? ' son:' + t.outputTail.replace(/\s+/g, ' ').slice(-80) : ''}`).join(' ; ')}`);
    }
  }
  if ((appSnap.topFiles || []).length && (!curPage || curPage === 'files' || curPage === 'git')) {
    lines.push(`Proje Dosyaları: ${appSnap.topFiles.slice(0, 16).join(', ')}`);
  }
  if (appSnap.liveUi) {
    const ui = appSnap.liveUi;
    const uiBits = [];
    uiBits.push(`Sayfa: ${ui.crumb || ui.page || appSnap.currentPage || 'bilinmiyor'}${ui.activeTabs?.length ? ' | Aktif Sekme/Filtre: ' + ui.activeTabs.join(', ') : ''}`);
    if (ui.statusPills?.length) uiBits.push(`Üst Durumlar: ${ui.statusPills.join(' · ')}`);
    if (ui.modalOpen && ui.modal) {
      uiBits.push(`AÇIK PENCERE (MODAL): ${ui.modal.title}${ui.modal.submitLabel ? ' | Gönder butonu: ' + ui.modal.submitLabel : ''}`);
      if (ui.modal.tabs?.length) uiBits.push(`Modal Sekmeleri: ${ui.modal.tabs.map(t => `${t.label}${t.action ? '[' + t.action + ']' : ''}${t.active ? '*' : ''}`).join(', ')}`);
      if (ui.modal.inputs?.length) uiBits.push(`Modal Alanları: ${ui.modal.inputs.map(f => `${f.label || f.name}(name=${f.name || f.id}, type=${f.type}${f.value ? ', değer=' + f.value : ''}${f.options?.length ? ', seçenekler=' + f.options.slice(0, 6).join('/') : ''})`).join(' | ')}`);
      if (ui.modal.memoryNotes?.length) uiBits.push(`Hafıza Notları(${ui.modal.memoryNotes.length}): ${ui.modal.memoryNotes.join(', ')}`);
      if (ui.modal.notebookPages?.length) uiBits.push(`Not Defteri Sayfaları(${ui.modal.notebookPages.length}): ${ui.modal.notebookPages.join(', ')}`);
      if (ui.modal.controls?.length) uiBits.push(`Modal Butonları: ${ui.modal.controls.slice(0, 22).map(c => c.action ? `${c.label}[${c.action}]` : c.label).join(', ')}`);
    }
    if (ui.details) {
      const d = ui.details;
      if (d.kind === 'operations' && Array.isArray(d.items)) {
        uiBits.push(`Ekrandaki İşlem Kartları(${d.items.length}): ${d.items.map(x => `${x.name} ($ ${x.command}) [${x.state}] butonlar:[${(x.buttons || []).join('/')}]${x.logTail ? ' çıktı:' + x.logTail.slice(-80) : ''}`).join(' | ')}`);
      } else if (d.kind === 'office') {
        uiBits.push(`3B Ofis: Kat=${d.floor} (${d.caption}), Görünüm=${d.viewMode}, Oda=${d.activeRoom || '-'}, Sayaç=${d.counter}, Odadaki Ajanlar=[${(d.roster || []).join(', ')}]`);
      } else if (d.kind === 'agents') {
        uiBits.push(`Takımlar/Ajanlar Sekmesi=${d.activeTab}, Kartlar(${d.count}): ${(d.items || []).map(x => `${x.name}(${x.meta})`).join(' | ')}`);
      } else if (d.kind === 'tasks') {
        uiBits.push(`Pano Sütunları: ${(d.lanes || []).map(l => `${l.lane}(${l.count}): ${(l.cards || []).map(c => c.title).join(', ')}`).join(' | ')}`);
      } else if (d.kind === 'todo') {
        uiBits.push(`Ekrandaki To-Do Maddeleri(${d.count}): ${(d.items || []).map(x => `${x.done ? '[x]' : '[ ]'} ${x.title}`).join(' ; ')}`);
      } else if (d.kind === 'motors') {
        uiBits.push(`Araçlar Sekmesi=${d.activeTab}, Kartlar(${d.count}): ${(d.items || []).map(x => `${x.name}[${(x.badges || []).join(', ')}]`).join(' | ')}`);
      } else if (d.kind === 'files') {
        uiBits.push(`Dosyalar: Açık=${d.activeFile || 'yok'}, Özet=${d.stats || ''}, Görünenler=[${(d.visibleFiles || []).slice(0, 14).join(', ')}]`);
      } else if (d.kind === 'git') {
        uiBits.push(`Kaynak Kontrolü: ${(d.pills || []).join(' · ')}, Dosyalar=[${(d.changedFiles || []).slice(0, 12).map(f => `${f.status}:${f.file}`).join(', ')}]`);
      } else if (d.kind === 'reports' || d.kind === 'decisions') {
        uiBits.push(`Ekrandaki ${d.kind === 'reports' ? 'Raporlar' : 'Kararlar'}(${d.count}): ${(d.items || []).map(x => `${x.title}${x.pending ? '(bekliyor)' : ''}`).join(' ; ')}`);
      } else if (d.kind === 'terminal') {
        uiBits.push(`Terminal Panelleri: ${(d.panes || []).join(', ') || 'açık panel yok'}`);
      } else if (d.kind === 'chat') {
        const sList = (d.visibleSessions || []).slice(0, 10).map(x => typeof x === 'string' ? x : `${x.name}${x.active ? '*' : ''}`);
        uiBits.push(`Aktif Sohbet=${d.activeChat || '-'}, Görünür Oturumlar=[${sList.join(', ')}]`);
      } else if (d.kind === 'projects') {
        uiBits.push(`Çalışma Alanı Projeleri(${d.count}): ${(d.items || []).map(x => `${x.name}${x.current ? '(Aktif)' : ''}[${(x.buttons || []).join('/')}]`).join(' | ')}`);
      } else if (d.kind === 'about') {
        uiBits.push(`Hakkında: ${d.version}, Butonlar=[${(d.buttons || []).join(', ')}]`);
      }
    }
    if (Array.isArray(ui.inputs) && ui.inputs.length) {
      uiBits.push(`Sayfa Alanları: ${ui.inputs.slice(0, 10).map(f => `${f.label || f.name}(name=${f.name || f.id})`).join(', ')}`);
    }
    if (Array.isArray(ui.controls) && ui.controls.length) {
      const ctrlStr = ui.controls.slice(0, 28).map(c => `${c.card ? c.card + '>' : ''}${c.label}${c.action ? '[' + c.action + ']' : ''}${c.active ? '*' : ''}`).join(', ');
      uiBits.push(`Tıklanabilir Arayüz Kontrolleri: ${ctrlStr}`);
    }
    lines.push('CANLI EKRAN ARAYÜZÜ:\n  ' + uiBits.join('\n  '));
  }
  return lines.join('\n');
}

function normStr(v) { return String(v || '').trim().toLocaleLowerCase('tr') }

function detectDuplicates(items, appSnap) {
  const warnings = [];
  const agentNames = new Set((appSnap.agents || []).map(a => normStr(a.name)));
  const teamNames = new Set((appSnap.teams || []).map(t => normStr(t.name)));
  const taskTitles = (appSnap.boardTasks || []).map(t => normStr(t.title));
  for (const it of items) {
    const act = it.action || {};
    if (act.type === 'create_agent' && act.params?.name && agentNames.has(normStr(act.params.name))) {
      warnings.push(`"${act.params.name}" adında bir ajan zaten mevcut. Yine de yeni ajan oluşturayım mı?`);
    }
    if (act.type === 'create_team' && act.params?.name && teamNames.has(normStr(act.params.name))) {
      warnings.push(`"${act.params.name}" adında bir takım zaten mevcut. Emin misin?`);
    }
    if (act.type === 'board_task') {
      const tNorm = normStr(act.params?.title || it.title);
      if (tNorm.length > 4 && taskTitles.some(existing => existing === tNorm || (existing.length > 8 && (existing.includes(tNorm) || tNorm.includes(existing))))) {
        warnings.push(`"${act.params?.title || it.title}" görev panosunda benzer bir kart olarak zaten görünüyor.`);
      }
    }
  }
  return [...new Set(warnings)];
}

/* ==================== KALICI WHISPER + EDGE-TTS İŞÇİSİ ==================== */
let voiceProc = null;
let voiceReady = false;
let voiceSeq = 0;
let voiceUserData = '';
let installedVoicePython = '';
const voicePending = new Map();

function configureVoice({ userData = '' } = {}) {
  if (userData && userData !== voiceUserData) {
    voiceUserData = userData;
    installedVoicePython = '';
    if (voiceProc) stopVoiceWorker();
  }
}

function voiceVenvRoot(python) {
  return path.dirname(path.dirname(python));
}

function readVoiceVenvConfig(python) {
  try { return fs.readFileSync(path.join(voiceVenvRoot(python), 'pyvenv.cfg'), 'utf8'); }
  catch { return ''; }
}

function voicePythonCandidates() {
  const appData = process.env.APPDATA || os.homedir();
  const bases = [voiceUserData, path.join(appData, 'Katman'), path.join(appData, 'katman-ofis')].filter(Boolean);
  const roots = [...bases.map(base => path.join(base, 'araclar', 'voice-venv')),
    path.join(__dirname, 'voice-venv'), path.join(__dirname, '.venv')];
  const executable = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  return [...new Set(roots)].map(root => path.join(root, ...executable));
}

function resolveVoicePython() {
  if (installedVoicePython && fs.existsSync(installedVoicePython)) return installedVoicePython;
  return voicePythonCandidates().find(python => {
    if (!fs.existsSync(python)) return false;
    if (process.platform !== 'win32') return true;
    const config = readVoiceVenvConfig(python);
    const home = /^home[ \t]*=[ \t]*(.+)$/im.exec(config)?.[1].trim();
    return Boolean(home && fs.existsSync(path.join(home, 'python.exe')));
  }) || '';
}

function resolveVoiceWorkerScript() {
  const local = path.join(__dirname, 'voice-worker.py');
  return fs.existsSync(local) ? local : '';
}

let globalWakeEventHandler = null;
function setWakeEventHandler(fn) {
  globalWakeEventHandler = typeof fn === 'function' ? fn : null;
}

function startVoiceWorker() {
  if (voiceProc && !voiceProc.killed) return voiceProc;
  const py = resolveVoicePython();
  const script = resolveVoiceWorkerScript();
  if (!py || !script) return null;
  const proc = spawn(py, ['-u', script], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }
  });
  voiceProc = proc;
  voiceReady = false;
  const rl = createInterface({ input: proc.stdout });
  rl.on('line', line => {
    let msg;
    try { msg = JSON.parse(line) } catch { return }
    if (msg.ready) {
      voiceReady = true;
      for (const pending of voicePending.values()) pending.write();
      return;
    }
    if (msg.event === 'wake' || msg.event === 'wake_status' || msg.event === 'wake_heard') {
      try { globalWakeEventHandler?.(msg); } catch { }
      return;
    }
    if (msg.id && voicePending.has(msg.id)) {
      const { resolve, reject, timer, onChunk } = voicePending.get(msg.id);
      if (msg.chunk) { onChunk?.(msg); return }
      voicePending.delete(msg.id);
      clearTimeout(timer);
      if (msg.ok) resolve(msg);
      else reject(Error(msg.error || 'Ses işçisi hatası'));
    }
  });
  const onClose = () => {
    if (voiceProc !== proc) return;
    voiceProc = null; voiceReady = false;
    for (const [, p] of voicePending) { clearTimeout(p.timer); p.reject(Error('Ses işçisi kapandı.')) }
    voicePending.clear();
  };
  proc.on('exit', onClose);
  proc.on('error', onClose);
  proc.stdin.on('error', onClose);
  proc.stderr.resume();
  return proc;
}

function callVoiceWorker(payload, timeoutMs = 45000, { onChunk, signal } = {}) {
  const proc = startVoiceWorker();
  if (!proc) return Promise.reject(Error('Yerel Whisper / Edge-TTS ortamı bulunamadı.'));
  const id = 'vw_' + (++voiceSeq);
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const cancel = error => {
      if (!voicePending.delete(id)) return;
      if ((payload.cmd === 'ema' || payload.cmd === 'antalia') && proc.stdin.writable) proc.stdin.write(JSON.stringify({ cmd: 'cancel', target: id }) + '\n');
      fail(error);
    };
    const abort = () => cancel(signal.reason);
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort) };
    const fail = err => { cleanup(); reject(err) };
    const timer = setTimeout(() => cancel(Error('Ses işçisi zaman aşımına uğradı.')), timeoutMs);
    let sent = false;
    const write = () => {
      if (sent || !voicePending.has(id)) return;
      sent = true;
      try { proc.stdin.write(JSON.stringify({ ...payload, id }) + '\n') }
      catch (err) { voicePending.delete(id); fail(err) }
    };
    voicePending.set(id, { resolve: msg => { cleanup(); resolve(msg) }, reject: fail, timer, onChunk, write });
    signal?.addEventListener('abort', abort, { once: true });
    if (voiceReady) write();
  });
}

function stopVoiceWorker() {
  try { voiceProc?.kill() } catch { }
  voiceProc = null; voiceReady = false;
  for (const pending of voicePending.values()) pending.reject(Error('Ses işçisi kapandı.'));
  voicePending.clear();
}

async function getVoiceCapabilities() {
  const py = resolveVoicePython();
  const script = resolveVoiceWorkerScript();
  const empty = { ready: false, whisper: false, fasterWhisper: false, cuda: false, edgeTts: false, ema: false, antalia: false, openWakeWord: false, sounddevice: false, docx: false, pythonPath: '' };
  if (!py || !script) return empty;
  try {
    const res = await callVoiceWorker({ cmd: 'ping' }, 12000);
    return {
      ready: Boolean(res.whisper || res.edgeTts || res.ema || res.antalia),
      whisper: Boolean(res.whisper),
      fasterWhisper: Boolean(res.fasterWhisper),
      cuda: Boolean(res.cuda),
      edgeTts: Boolean(res.edgeTts),
      ema: Boolean(res.ema),
      antalia: Boolean(res.antalia),
      openWakeWord: Boolean(res.openWakeWord),
      sounddevice: Boolean(res.sounddevice),
      docx: Boolean(res.docx),
      pythonPath: py
    };
  } catch {
    return { ...empty, pythonPath: py };
  }
}

async function listVoiceMics() {
  if (!resolveVoicePython()) return [];
  try {
    const res = await callVoiceWorker({ cmd: 'list_mics' }, 8000);
    return Array.isArray(res?.mics) ? res.mics : [];
  } catch {
    return [];
  }
}

async function startWakeWordListener({ mascot = 'luma', wakeWord = {}, whisperModel = 'tiny' } = {}) {
  const cfg = ext.normalizeWakeConfig(wakeWord);
  const pack = ext.buildMascotWakePhrases(mascot);
  return callVoiceWorker({
    cmd: 'wake_start',
    micIndex: cfg.micIndex,
    phrases: pack.phrases,
    aliases: pack.aliases,
    whisperModel: whisperModel || 'tiny'
  }, 15000);
}

async function stopWakeWordListener() {
  if (!voiceProc || voiceProc.killed) return { ok: true, listening: false };
  try {
    return await callVoiceWorker({ cmd: 'wake_stop' }, 6000);
  } catch {
    return { ok: true, listening: false };
  }
}

async function createDocxWithWorker(outPath, title, paragraphs = []) {
  return callVoiceWorker({ cmd: 'make_docx', out: outPath, title, paragraphs }, 15000);
}

function runVoiceSetup(file, args, timeout = 20 * 60 * 1000, env = process.env) {
  return execFileAsync(file, args, { timeout, env, windowsHide: true, maxBuffer: 1024 * 1024 });
}

function runVoiceUv(uv, args, overrides = {}) {
  const env = { ...process.env, ...overrides };
  env.UV_SYSTEM_CERTS ??= env.UV_NATIVE_TLS;
  delete env.UV_NATIVE_TLS;
  return runVoiceSetup(uv.file, [...uv.args, ...args], undefined, env);
}

function voiceBasePythonCandidates(config, version) {
  if (process.platform !== 'win32') return [];
  const home = /^home[ \t]*=[ \t]*(.+)$/im.exec(config)?.[1].trim();
  const roots = [process.env.UV_PYTHON_INSTALL_DIR,
    path.join(process.env.APPDATA || os.homedir(), 'uv', 'python')].filter(Boolean);
  const candidates = [];
  if (home) {
    try { candidates.push(fs.realpathSync(path.join(home, 'python.exe'))); } catch { }
    if (path.basename(path.dirname(home)) === 'python') roots.unshift(path.dirname(home));
  }
  for (const root of new Set(roots)) {
    let entries;
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { continue; }
    // uv's minor-version alias is a Windows junction. Use a concrete patch-version directory.
    const prefix = `cpython-${version}.`;
    const releases = entries.filter(entry => entry.isDirectory() && entry.name.startsWith(prefix)
      && /^\d+-windows-/.test(entry.name.slice(prefix.length)));
    releases.sort((a, b) => Number.parseInt(b.name.slice(prefix.length), 10) - Number.parseInt(a.name.slice(prefix.length), 10));
    for (const entry of releases) candidates.push(path.join(root, entry.name, 'python.exe'));
  }
  return [...new Set(candidates)];
}

async function prepareVoicePython(uv) {
  const candidates = voicePythonCandidates();
  const preferred = resolveVoicePython();
  const verifyVenv = python => runVoiceSetup(python, ['-c', 'import sys; assert sys.prefix != sys.base_prefix'], 5000);
  for (const python of new Set([preferred, ...candidates])) {
    if (!python || !fs.existsSync(python)) continue;
    try {
      await verifyVenv(python);
      return python;
    } catch { }
  }
  // Reuse the original Python minor version so existing wheels remain compatible.
  const python = candidates.find(candidate => readVoiceVenvConfig(candidate)) || candidates[0];
  const config = readVoiceVenvConfig(python);
  const version = /^version(?:_info)?[ \t]*=[ \t]*(3\.\d+)/m.exec(config)?.[1] || '3.11';
  const root = voiceVenvRoot(python);
  for (const basePython of voiceBasePythonCandidates(config, version)) {
    try {
      const { stdout } = await runVoiceSetup(basePython, ['-c', 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")'], 5000);
      if (stdout.trim() !== version) continue;
      await runVoiceSetup(basePython, ['-m', 'venv', '--without-pip', root]);
      await verifyVenv(python);
      return python;
    } catch { }
  }
  if (!uv) throw Error('Yerel Python ortamını oluşturmak veya onarmak için uv gerekli.');
  const managedDir = path.join(path.dirname(root), 'voice-python');
  await runVoiceUv(uv, ['venv', '--allow-existing', '--python', version, root], { UV_PYTHON_INSTALL_DIR: managedDir });
  await verifyVenv(python);
  return python;
}

async function installVoiceDependencies(uv, python, packages) {
  if (uv) {
    try {
      await runVoiceUv(uv, ['pip', 'install', '--python', python, ...packages]);
      return;
    } catch (err) {
      if (!/os error 448/i.test(err.stderr || '')) throw err;
    }
  }
  await runVoiceSetup(python, ['-m', 'pip', '--version'], 5000)
    .catch(() => runVoiceSetup(python, ['-m', 'ensurepip']));
  await runVoiceSetup(python, ['-m', 'pip', 'install', ...packages]);
}

const voiceInstallations = new Map();
let voiceInstallQueue = Promise.resolve();
function installVoicePackages(uv, label, packages, verify, capabilities) {
  if (voiceInstallations.has(label)) return voiceInstallations.get(label);
  const installation = voiceInstallQueue.then(async () => {
    try {
      const python = await prepareVoicePython(uv);
      await installVoiceDependencies(uv, python, packages);
      await runVoiceSetup(python, ['-c', verify]);
      if (voiceProc && voiceProc.spawnfile !== python) stopVoiceWorker();
      installedVoicePython = python;
      const caps = await getVoiceCapabilities();
      if (!capabilities.every(name => caps[name])) throw Error('Ses işçisi kurulan bileşenleri doğrulayamadı.');
      return caps;
    } catch (err) {
      const detail = err.killed ? 'İşlem zaman aşımına uğradı.' : err.stderr?.trim() || err.message;
      throw Error(`${label} kurulamadı. ${detail.split(/\r?\n/).slice(-4).join(' ')}`);
    }
  }).finally(() => voiceInstallations.delete(label));
  voiceInstallations.set(label, installation);
  voiceInstallQueue = installation.catch(() => {});
  return installation;
}

function installWakeWord(uv) {
  return installVoicePackages(uv, 'Sesle uyandırma', ['faster-whisper', 'sounddevice', 'python-docx'],
    'import faster_whisper, sounddevice, docx', ['whisper', 'sounddevice', 'docx']);
}

let whisperWarmup;
function warmupWhisper(model = 'base') {
  if (whisperWarmup?.model === model) return whisperWarmup.promise;
  const warmup = {
    model, promise: callVoiceWorker({ cmd: 'warmup', model }, 90000)
      .then(() => true, () => false).finally(() => { if (whisperWarmup === warmup) whisperWarmup = undefined })
  };
  whisperWarmup = warmup;
  return warmup.promise;
}

async function warmupEma() {
  const caps = await getVoiceCapabilities();
  if (caps.ema) await callVoiceWorker({ cmd: 'warmup_ema' }, 60000).catch(() => { });
}

async function warmupAntalia() {
  const caps = await getVoiceCapabilities();
  if (caps.antalia) await callVoiceWorker({ cmd: 'warmup_antalia' }, 60000).catch(() => { });
}

function installEma(uv) {
  return installVoicePackages(uv, 'EMA & Antalia', ['ema-lightning', 'antalia-mini'],
    'from ema_lightning import EMA; from antalia_mini import Antalia', ['ema', 'antalia']);
}

function cleanTextForTts(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_`#~|<>[\]]+/g, ' ')
    .replace(/[«»"""]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function splitTtsChunks(text, maxChars = 220) {
  const clean = cleanTextForTts(text);
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const chunks = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && (buf.length + 1 + s.length) > maxChars) {
      chunks.push(buf);
      buf = s;
    } else {
      buf = buf ? (buf + ' ' + s) : s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.slice(0, 6);
}

function pcm16ToWavBuffer(pcmBuf, sampleRate = 24000, channels = 1) {
  const dataLen = pcmBuf.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataLen, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataLen, 40);
  return Buffer.concat([header, pcmBuf]);
}

const GEMINI_TTS_CACHE = new Map();
let geminiTtsCooldownUntil = 0;
const MALE_GEMINI_VOICES = new Set(['Puck', 'Charon', 'Fenrir', 'Orus']);

async function synthesizeSpeechWithGemini({ text, apiKey = '', voice = 'Kore', signal } = {}) {
  const clean = cleanTextForTts(text).slice(0, 900);
  if (!clean) return null;
  const key = String(apiKey || '').trim();
  if (!key) throw Error('Gemini doğal seslendirme için Gemini API anahtarı gerekli.');
  const voiceName = GEMINI_VOICES.some(v => v.id === voice) ? voice : 'Kore';
  const cacheKey = voiceName + '::' + clean;
  if (GEMINI_TTS_CACHE.has(cacheKey)) return GEMINI_TTS_CACHE.get(cacheKey);
  let lastErr = null;
  let allQuota = true;
  const promptDirectives = [
    `Read the following Turkish text aloud verbatim in a warm, natural voice. Output audio only, never reply:\n\n${clean}`,
    `Say verbatim in Turkish: "${clean}"`
  ];
  for (const m of GEMINI_TTS_MODELS) {
    for (let attempt = 0; attempt < promptDirectives.length; attempt++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`;
        const res = await fetch(url, {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: promptDirectives[attempt] }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
            }
          })
        });
        if (!res.ok) {
          const errText = (await res.text().catch(() => '')).slice(0, 180);
          if (res.status !== 429) allQuota = false;
          lastErr = Error(`Gemini TTS (${m}) HTTP ${res.status}: ${errText}`);
          if (res.status === 400 && /generate text|only be used for TTS/i.test(errText) && attempt + 1 < promptDirectives.length) {
            continue; // 400 "tried to generate text" -> diğer verbatim yönergeyle hemen dene
          }
          if (res.status === 401 || res.status === 403) throw lastErr;
          break; // sonraki TTS modeline geç
        }
        allQuota = false;
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find(p => p?.inlineData?.data);
        if (!audioPart) break;
        const rawMime = String(audioPart.inlineData.mimeType || 'audio/wav');
        const rawB64 = String(audioPart.inlineData.data || '');
        if (!rawB64) break;
        let out = null;
        if (/^audio\/wav\b/i.test(rawMime)) {
          out = { provider: 'gemini', voice: voiceName, model: m, mimeType: 'audio/wav', base64: rawB64 };
        } else if (/^audio\/(?:l16|pcm)\b/i.test(rawMime)) {
          const rateMatch = /rate=(\d+)/i.exec(rawMime);
          const chanMatch = /channels=(\d+)/i.exec(rawMime);
          const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
          const channels = chanMatch ? Number(chanMatch[1]) : 1;
          const wavB64 = pcm16ToWavBuffer(Buffer.from(rawB64, 'base64'), sampleRate, channels).toString('base64');
          out = { provider: 'gemini', voice: voiceName, model: m, mimeType: 'audio/wav', base64: wavB64 };
        } else {
          out = { provider: 'gemini', voice: voiceName, model: m, mimeType: rawMime.split(';')[0], base64: rawB64 };
        }
        if (out) {
          GEMINI_TTS_CACHE.set(cacheKey, out);
          if (GEMINI_TTS_CACHE.size > 32) GEMINI_TTS_CACHE.delete(GEMINI_TTS_CACHE.keys().next().value);
          geminiTtsCooldownUntil = 0;
          return out;
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        lastErr = err;
        if (/HTTP 40[13]/.test(String(err?.message || ''))) throw err;
        break;
      }
    }
  }
  if (allQuota && lastErr && /HTTP 429/.test(String(lastErr.message || ''))) {
    geminiTtsCooldownUntil = Date.now() + 4 * 60 * 1000; // 429 kotası dolduğunda 4 dk bekle, her cümlede 3x 429 gecikmesi yapma!
  }
  throw lastErr || Error('Gemini seslendirme yanıt vermedi.');
}

async function synthesizeSpeech({ text, voice = 'tr-TR-EmelNeural', geminiVoice = 'Kore', emaVoice = 'ema:natural', antaliaVoice = 'antalia:natural', rate = '+10%', engine = 'ema', geminiApiKey = '', onChunk, signal } = {}) {
  const clean = cleanTextForTts(text).slice(0, 900);
  if (!clean) return null;
  if (engine === 'gemini') {
    let gemErr = null;
    if (geminiApiKey && Date.now() >= geminiTtsCooldownUntil) {
      try {
        return await synthesizeSpeechWithGemini({ text: clean, apiKey: geminiApiKey, voice: geminiVoice || 'Kore', signal });
      } catch (err) {
        if (signal?.aborted) throw err;
        gemErr = err;
      }
    }
    // Gemini TTS 429 (ücretsiz kota limiti) verdiğinde cinsiyete uygun yerel modele (EMA Kadın / Antalia Erkek) veya Edge-TTS'e düş
    if (resolveVoicePython()) {
      const wantMale = MALE_GEMINI_VOICES.has(geminiVoice);
      if (onChunk) {
        try {
          const cmd = wantMale ? 'antalia' : 'ema';
          const speed = wantMale ? 0.95 : 1.0;
          await callVoiceWorker({ cmd, text: clean, rate, speed, seed: wantMale ? 0 : 42 }, 30000, { signal, onChunk });
          return { provider: wantMale ? 'gemini-fallback-antalia' : 'gemini-fallback-ema', voice: geminiVoice, streamed: true, quotaFallback: true };
        } catch { }
      }
      try {
        const fallbackVoice = wantMale ? 'tr-TR-AhmetNeural' : 'tr-TR-EmelNeural';
        const res = await callVoiceWorker({ cmd: 'tts', text: clean, voice: fallbackVoice, rate: rate || '+10%' }, 10000, { signal });
        const base64 = String(res?.base64 || '');
        if (base64) return { provider: 'edge-fallback', voice: fallbackVoice, mimeType: 'audio/mpeg', base64, quotaFallback: true };
      } catch { }
    }
    if (gemErr) throw gemErr;
    return synthesizeSpeechWithGemini({ text: clean, apiKey: geminiApiKey, voice: geminiVoice || 'Kore', signal });
  }
  if (engine === 'ema') {
    const preset = EMA_VOICES.find(v => v.id === emaVoice) || EMA_VOICES[0];
    const rateDelta = Number(String(rate || '+0%').replace('%', '')) || 0;
    const speed = Math.max(0.5, Math.min(2.0, Number(((preset.speed || 1.0) * (1 + rateDelta / 100)).toFixed(3))));
    await callVoiceWorker({ cmd: 'ema', text: clean, rate, speed, seed: preset.seed }, 30000, { signal, onChunk });
    return { provider: 'ema', voice: preset.id, streamed: true };
  }
  if (engine === 'antalia') {
    const preset = ANTALIA_VOICES.find(v => v.id === antaliaVoice) || ANTALIA_VOICES[0];
    const rateDelta = Number(String(rate || '+0%').replace('%', '')) || 0;
    const speed = Math.max(0.5, Math.min(2.0, Number(((preset.speed || 0.95) * (1 + rateDelta / 100)).toFixed(3))));
    await callVoiceWorker({ cmd: 'antalia', text: clean, rate, speed, seed: preset.seed }, 30000, { signal, onChunk });
    return { provider: 'antalia', voice: preset.id, streamed: true };
  }
  const res = await callVoiceWorker({ cmd: 'tts', text: clean, voice, rate: rate || '+10%' }, 12000, { signal });
  const base64 = String(res?.base64 || '');
  if (!base64) return null;
  return { provider: 'edge', voice, mimeType: 'audio/mpeg', base64 };
}

async function transcribeLivePcm({ base64Audio, whisperModel = 'base', signal } = {}) {
  if (!base64Audio) return '';
  const res = await callVoiceWorker({ cmd: 'stt_fast', wavBase64: base64Audio, language: 'tr', model: whisperModel }, 30000, { signal });
  return String(res?.text || '').trim();
}

async function convertAudioToWavIfPossible(srcPath) {
  const wavPath = srcPath.replace(/\.[^.]+$/, '') + '.wav';
  try {
    await execFileAsync('ffmpeg', ['-y', '-i', srcPath, '-ar', '16000', '-ac', '1', '-f', 'wav', wavPath], { timeout: 15000, windowsHide: true });
    if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 500) return wavPath;
  } catch { }
  return srcPath;
}

async function transcribeWithGeminiApi(base64Audio, mimeType, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [
          { text: 'Bu Türkçe ses kaydını hiçbir şey eklemeden veya çıkarmadan birebir Türkçe metne dönüştür. Sadece konuşma metnini ver.' },
          { inlineData: { mimeType: String(mimeType || 'audio/webm').split(';')[0], data: base64Audio } }
        ]
      }],
      generationConfig: { temperature: 0.1 }
    })
  });
  if (!res.ok) throw Error('Gemini STT HTTP ' + res.status);
  const data = await res.json();
  const txt = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  if (!txt) throw Error('Boş dikte yanıtı');
  return txt;
}

async function transcribeWithOpenAiApi(audioPath, apiKey) {
  const buf = fs.readFileSync(audioPath);
  const ext = path.extname(audioPath).slice(1) || 'wav';
  const form = new FormData();
  form.append('file', new Blob([buf], { type: ext === 'wav' ? 'audio/wav' : 'audio/webm' }), 'voice.' + ext);
  form.append('model', 'gpt-4o-mini-transcribe');
  form.append('language', 'tr');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey },
    body: form
  });
  if (!res.ok) throw Error('OpenAI STT HTTP ' + res.status);
  const data = await res.json();
  const txt = String(data?.text || '').trim();
  if (!txt) throw Error('Boş dikte yanıtı');
  return txt;
}

// Öncelik sırası: 1) Yerel OpenAI Whisper (kalıcı sıcak işçi, ücretsiz & tam offline)
// 2) Kullanıcının Gemini / OpenAI API anahtarı  3) Tarayıcı canlı ön izleme yedeği
async function transcribeAudio({ base64Audio, mimeType, fallbackText = '', whisperModel = 'base', apiKeys = {}, workdir = '', executeFn = null, engineData = {} }) {
  const cleanFallback = String(fallbackText || '').trim();
  if (!base64Audio) return cleanFallback;

  const tmpDir = path.join(os.tmpdir(), 'katman-voice');
  fs.mkdirSync(tmpDir, { recursive: true });
  const ext = /wav/i.test(String(mimeType)) ? 'wav' : /mp4|m4a/i.test(String(mimeType)) ? 'm4a' : /ogg/i.test(String(mimeType)) ? 'ogg' : 'webm';
  const rawPath = path.join(tmpDir, `rec-${randomUUID().slice(0, 8)}.${ext}`);
  let wavPath = '';
  try {
    fs.writeFileSync(rawPath, Buffer.from(base64Audio, 'base64'));
    const bestPath = ext === 'wav' ? rawPath : await convertAudioToWavIfPossible(rawPath);
    if (bestPath !== rawPath) wavPath = bestPath;

    // 1) Yerel OpenAI Whisper işçisi (https://github.com/openai/whisper)
    if (resolveVoicePython()) {
      try {
        const wRes = await callVoiceWorker({ cmd: 'stt', audio: bestPath, language: 'tr', model: whisperModel || 'base' }, 90000);
        const wText = String(wRes?.text || '').trim();
        if (wText && wText.length >= 2) return wText;
      } catch { }
    }

    // 2) Doğrudan Gemini / OpenAI API anahtarı (kullanıcı girdiyse veya env'deyse)
    const gKey = apiKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
    if (gKey) {
      try { return await transcribeWithGeminiApi(base64Audio, mimeType, gKey) } catch { }
    }
    const oKey = apiKeys?.openai || process.env.OPENAI_API_KEY || '';
    if (oKey) {
      try { return await transcribeWithOpenAiApi(bestPath, oKey) } catch { }
    }

    // 3) Kurulu Antigravity CLI yedeği
    if (typeof executeFn === 'function' && engineData?.gemini?.installed) {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 35000);
        try {
          const prompt = `Ses dosyasını oku ve Türkçe konuşmayı birebir yazıya dök. Sadece saf konuşma metnini yaz.\nSes dosyası: ${bestPath}`;
          const res = await executeFn({ engine: 'gemini', model: 'gemini-3.8-flash-low', access: 'read', write: false }, prompt, workdir || process.cwd(), ctl.signal, () => { }, [{ path: bestPath, name: path.basename(bestPath) }]);
          const out = String(res?.text || '').trim().replace(/^["“”]+|["“”]+$/g, '').trim();
          if (out && out.length >= 2 && !/okuyamıyorum|dinleyemiyorum/iu.test(out)) return out;
        } finally { clearTimeout(timer) }
      } catch { }
    }
  } finally {
    try { if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath) } catch { }
    try { if (wavPath && fs.existsSync(wavPath)) fs.unlinkSync(wavPath) } catch { }
  }
  return cleanFallback;
}

/* ==================== AKIŞLI JSON REPLY AYIKLAYICI & DOĞRUDAN API İSTEMCİLERİ ==================== */
function extractPartialJsonStringField(raw, field = 'reply') {
  const m = new RegExp(`"${field}"\\s*:\\s*"`).exec(String(raw || ''));
  if (!m) return { found: false, complete: false, value: '' };
  let i = m.index + m[0].length, out = '', esc = false;
  const s = String(raw);
  while (i < s.length) {
    const ch = s[i];
    if (esc) {
      if (ch === 'n') out += '\n';
      else if (ch === 't') out += '\t';
      else if (ch === 'r') out += '';
      else if (ch === 'u' && i + 4 < s.length) {
        const code = parseInt(s.slice(i + 1, i + 5), 16);
        if (!Number.isNaN(code)) { out += String.fromCharCode(code); i += 4 }
      } else out += ch;
      esc = false;
    } else if (ch === '\\') {
      esc = true;
    } else if (ch === '"') {
      return { found: true, complete: true, value: out };
    } else {
      out += ch;
    }
    i++;
  }
  return { found: true, complete: false, value: out };
}

function createReplyStreamTracker(onStream) {
  let fullRaw = '', emittedText = '', sentCursor = 0, sentIdx = 0;
  return {
    push(delta) {
      if (!delta) return;
      fullRaw += delta;
      if (typeof onStream !== 'function') return;
      const ex = extractPartialJsonStringField(fullRaw, 'reply');
      if (!ex.found || !ex.value) return;
      const cur = ex.value;
      if (cur !== emittedText) {
        emittedText = cur;
        // İlk tamamlanan cümleyi anında yakala ve paralel TTS'e yolla!
        let nextSentence = '';
        const rest = cur.slice(sentCursor);
        const sm = /^([\s\S]{12,}?[.!?])(?:\s+|$)/.exec(rest);
        if (sm && (ex.complete || rest.length > sm[1].length)) {
          nextSentence = cleanTextForTts(sm[1]);
          sentCursor += sm[0].length;
        } else if (ex.complete && rest.trim().length >= 2) {
          nextSentence = cleanTextForTts(rest);
          sentCursor = cur.length;
        }
        onStream({
          text: cur,
          complete: ex.complete,
          sentence: nextSentence || '',
          sentenceIndex: nextSentence ? (sentIdx++) : -1
        });
      }
    },
    finish() {
      if (typeof onStream !== 'function') return fullRaw;
      const ex = extractPartialJsonStringField(fullRaw, 'reply');
      if (ex.found && ex.value) {
        const rest = ex.value.slice(sentCursor).trim();
        if (rest.length >= 2) {
          sentCursor = ex.value.length;
          onStream({ text: ex.value, complete: true, sentence: cleanTextForTts(rest), sentenceIndex: sentIdx++ });
        }
      }
      return fullRaw;
    },
    get raw() { return fullRaw }
  };
}

async function readSseStream(res, onData) {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const txt = await res.text();
    for (const line of txt.split(/\r?\n/)) if (line.startsWith('data:')) onData(line.slice(5).trim());
    return;
  }
  const dec = new TextDecoder('utf-8');
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trim());
    }
  }
  if (buf.trim().startsWith('data:')) onData(buf.trim().slice(5).trim());
}

async function callDirectApi({ provider = 'gemini', apiKey = '', model = '', baseUrl = '', systemPrompt, userPrompt, audioInline = null, onStream = null, signal }) {
  const key = String(apiKey || '').trim();
  if (!key) throw Error('Seçili API sağlayıcısı için API anahtarı girilmemiş.');
  if (provider === 'gemini') {
    const primary = model || API_PROVIDERS.gemini.defaultModel;
    const tryModels = [primary, DICTATION_MODEL, 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-2.5-flash-lite'];
    const uniqueModels = [...new Set(tryModels.filter(Boolean))];
    let lastErr = null;
    const parts = [{ text: userPrompt }];
    if (audioInline?.base64) {
      parts.push({ inlineData: { mimeType: String(audioInline.mimeType || 'audio/wav').split(';')[0], data: audioInline.base64 } });
    }
    const buildThinkingConfig = m => {
      if (/^gemini-(?:3-flash|3\.1-flash-lite|flash-latest)/i.test(m)) return { thinkingLevel: 'minimal' };
      if (/^gemini-3\.[5-9]-flash/i.test(m)) return { thinkingLevel: 'low' };
      if (/^gemini-2\.5-flash/i.test(m)) return { thinkingBudget: 0 };
      return null;
    };
    const sendGeminiReq = async (m, includeThinking) => {
      const genCfg = { temperature: 0.45, maxOutputTokens: 1024, responseMimeType: 'application/json' };
      const tc = includeThinking ? buildThinkingConfig(m) : null;
      if (tc) genCfg.thinkingConfig = tc;
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig: genCfg
      });
      const useStream = typeof onStream === 'function';
      const url = useStream
        ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:streamGenerateContent?alt=sse`
        : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`;
      return { res: await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal }), useStream };
    };
    for (const m of uniqueModels) {
      let { res, useStream } = await sendGeminiReq(m, true);
      if (!res.ok && res.status === 400 && buildThinkingConfig(m)) {
        const errPreview = await res.text().catch(() => '');
        if (/thinking/i.test(errPreview)) {
          ({ res, useStream } = await sendGeminiReq(m, false));
        } else {
          lastErr = Error(`Google AI Studio HTTP 400: ${errPreview.slice(0, 140)}`);
          continue;
        }
      }
      if (res.ok) {
        if (useStream) {
          const tracker = createReplyStreamTracker(onStream);
          await readSseStream(res, payload => {
            if (!payload || payload === '[DONE]') return;
            try {
              const obj = JSON.parse(payload);
              const chunk = (obj?.candidates?.[0]?.content?.parts || []).map(p => p?.text || '').join('');
              if (chunk) tracker.push(chunk);
            } catch { }
          });
          return tracker.finish();
        }
        const data = await res.json();
        return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
      }
      const errBody = (await res.text().catch(() => '')).slice(0, 180);
      lastErr = Error(`Google AI Studio HTTP ${res.status}: ${errBody}`);
      // 401/403 yetki hatası hariç (özellikle 503 yoğunluk / 429 hız limiti / 5xx) anında sıradaki hızlı Gemini Flash modeline geç
      if (res.status === 401 || res.status === 403) break;
    }
    throw lastErr || Error('Google AI Studio yanıt vermedi.');
  }
  if (provider === 'anthropic') {
    const m = model || API_PROVIDERS.anthropic.defaultModel;
    const useStream = typeof onStream === 'function';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: m, max_tokens: 1200, temperature: 0.35, stream: useStream, system: systemPrompt, messages: [{ role: 'user', content: userPrompt }] })
    });
    if (!res.ok) throw Error(`Anthropic HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 140)}`);
    if (useStream) {
      const tracker = createReplyStreamTracker(onStream);
      await readSseStream(res, payload => {
        if (!payload || payload === '[DONE]') return;
        try {
          const obj = JSON.parse(payload);
          if (obj?.type === 'content_block_delta' && obj?.delta?.text) tracker.push(obj.delta.text);
        } catch { }
      });
      return tracker.finish();
    }
    const data = await res.json();
    return String((data?.content || []).map(c => c?.text || '').join('\n'));
  }
  // OpenAI veya OpenAI-uyumlu özel uç nokta
  const m = model || API_PROVIDERS.openai.defaultModel;
  const endpoint = (provider === 'custom' && baseUrl ? baseUrl.replace(/\/+$/, '') : 'https://api.openai.com/v1') + '/chat/completions';
  const useStream = typeof onStream === 'function';
  const res = await fetch(endpoint, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model: m,
      temperature: 0.35,
      stream: useStream,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }]
    })
  });
  if (!res.ok) throw Error(`API HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 140)}`);
  if (useStream) {
    const tracker = createReplyStreamTracker(onStream);
    await readSseStream(res, payload => {
      if (!payload || payload === '[DONE]') return;
      try {
        const obj = JSON.parse(payload);
        const delta = obj?.choices?.[0]?.delta?.content || '';
        if (delta) tracker.push(delta);
      } catch { }
    });
    return tracker.finish();
  }
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content || '');
}

/* ==================== NİYET & AKSİYON AYIKLAMA ==================== */
function localHeuristicAnalyze(rawText, appSnap, { pendingPlan = null } = {}) {
  const cleaned = String(rawText || '').trim();
  if (pendingPlan && detectVoiceConfirmation(cleaned)) {
    return {
      intent: 'confirm',
      transcript: cleaned,
      reply: 'Harika, onayladığın maddeleri sırayla uygulamaya başlıyorum!',
      summary: 'Kullanıcı mevcut planı onayladı.',
      filteredOutCount: 0,
      warnings: [],
      items: pendingPlan.items || []
    };
  }
  if (pendingPlan && detectVoiceRejection(cleaned)) {
    return {
      intent: 'reject',
      transcript: cleaned,
      reply: 'Tamam, durdurdum. Sorun ne? İsteğinde neyi değiştirmemi veya düzeltmemi istersin? Anlat, hemen güncelleyeyim.',
      summary: 'Plan kullanıcı tarafından durduruldu; revizyon bekleniyor.',
      filteredOutCount: 0,
      warnings: [],
      items: []
    };
  }

  // Sesli uyku / kendini kapatma komutu
  if (ext.detectVoiceSleep(cleaned)) {
    return {
      intent: 'sleep',
      shouldSleep: true,
      transcript: cleaned,
      reply: 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.',
      summary: 'Asistan uykuya geçti.',
      filteredOutCount: 0,
      warnings: [],
      items: []
    };
  }

  // Saat / tarih sorgusu (her zaman güvenli ve anlık)
  if (/^(?:saat\s+kaç|saati\s+söyle|bugün\s+günlerden\s+ne|tarih\s+ne)[!.,?\s]*$/iu.test(cleaned)) {
    const nowDt = new Date();
    const hhmm = nowDt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    const dayStr = nowDt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
    return {
      intent: 'chat',
      transcript: cleaned,
      reply: `Saat ${hhmm}, bugün ${dayStr}.`,
      summary: 'Saat ve tarih bildirildi.',
      filteredOutCount: 0,
      warnings: [],
      items: []
    };
  }

  // Kısa doğal sohbet / selamlama / yapılacak listesi sorgusu
  if (/^(?:merhaba|selam|selamlar|günaydın|iyi akşamlar|nasılsın|naber|ne haber|oradamısın|orada mısın|teşekkür|sağ ol|eyvallah)[!.,?\s]*$/iu.test(cleaned)) {
    const openTodos = (appSnap.assistantTasks || []).filter(t => !t.completed).length;
    return {
      intent: 'chat',
      transcript: cleaned,
      reply: `Merhaba! Buradayım, seni dinliyorum. ${appSnap.projectName} projesinde ${appSnap.boardTasks.length} pano görevi, ${openTodos} aktif yapılacak ve ${appSnap.agents.length} ajan var. Ne yapmamı istersin?`,
      summary: 'Doğal sohbet yanıtı verildi.',
      filteredOutCount: 0,
      warnings: [],
      items: []
    };
  }
  if (/^(?:yapılacaklar(?:ım|ımda|da)?|listemde|bugün\s+neler\s+var|görevlerim\s+neler|hangi\s+işlerim\s+var)/iu.test(cleaned) && !/ekle|oluştur|sil|kaldır|tamamla/iu.test(cleaned)) {
    const active = (appSnap.assistantTasks || []).filter(t => !t.completed);
    const listTxt = active.length
      ? `Aktif ${active.length} yapılacak madden var: ${active.slice(0, 4).map(t => t.title).join(', ')}.`
      : 'Şu an aktif yapılacak listen boş. İstersen hemen yeni maddeler ekleyebilirim.';
    return { intent: 'chat', transcript: cleaned, reply: listTxt, summary: 'Yapılacaklar listesi okundu.', filteredOutCount: 0, warnings: [], items: [] };
  }

  // Program dışı hızlı yerel komut eşleştirme (izin kontrolüyle birlikte!)
  const extLow = cleaned.toLocaleLowerCase('tr');
  let extAct = null;
  if (/ekranı\s*kilitle|bilgisayarı\s*kilitle/iu.test(extLow)) {
    extAct = { type: 'ext_lock_screen', params: {}, title: 'Ekranı kilitle' };
  } else if (/masaüstünde\s+(.+?)\s+klasör(?:ü|ünü)?\s*(?:oluştur|aç|yap)/iu.test(extLow)) {
    const mF = /masaüstünde\s+["“]?(.+?)["”]?\s+klasör(?:ü|ünü)?\s*(?:oluştur|aç|yap)/iu.exec(cleaned);
    extAct = { type: 'ext_desktop_folder', params: { name: mF ? mF[1].trim() : 'Yeni Klasör' }, title: `Masaüstünde ${mF ? mF[1].trim() : 'Yeni Klasör'} klasörü oluştur` };
  } else if (/hakkında\s+(?:word|belge|yazı|metin)\s*(?:yaz|oluştur|hazırla)/iu.test(extLow)) {
    const mDoc = /^(.+?)\s+hakkında\s+(?:word|belge|yazı|metin)/iu.exec(cleaned);
    const topic = mDoc ? mDoc[1].trim() : cleaned;
    extAct = { type: 'ext_create_doc', params: { topic }, title: `${topic} hakkında belge yaz` };
  } else if (/youtube(?:'da|da|\s+üzerinde)?\s+(.+?)\s*(?:aç|ara|çal|bul)/iu.test(extLow)) {
    const mYt = /youtube(?:'da|da|\s+üzerinde)?\s+(.+?)\s*(?:aç|ara|çal|bul)/iu.exec(cleaned);
    extAct = { type: 'ext_youtube', params: { query: mYt ? mYt[1].trim() : cleaned }, title: `YouTube'da ${mYt ? mYt[1].trim() : ''} ara` };
  } else if (/(?:internette|google(?:'da|da)?|web(?:'de|de)?)\s+(.+?)\s*(?:ara|arat|bul)/iu.test(extLow)) {
    const mWeb = /(?:internette|google(?:'da|da)?|web(?:'de|de)?)\s+(.+?)\s*(?:ara|arat|bul)/iu.exec(cleaned);
    extAct = { type: 'ext_web_search', params: { query: mWeb ? mWeb[1].trim() : cleaned }, title: `Web'de ${mWeb ? mWeb[1].trim() : ''} ara` };
  } else if (/(?:not\s+defteri(?:ni)?|hesap\s+makinesi(?:ni)?|paint(?:i)?|dosya\s+gezgini(?:ni)?|windows\s+ayarları(?:nı)?)\s*aç/iu.test(extLow) && !/katman|proje/iu.test(extLow)) {
    const mApp = /(not\s+defteri|hesap\s+makinesi|paint|dosya\s+gezgini|windows\s+ayarları)/iu.exec(extLow);
    extAct = { type: 'ext_open_app', params: { appQuery: mApp ? mApp[1] : extLow }, title: `${mApp ? mApp[1] : 'Uygulama'} aç` };
  } else if (/^([a-zçğıöşü0-9.-]{2,40})\s*(?:sitesini|web\s+sitesini|sayfasını)?\s*aç$/iu.test(extLow)) {
    const mSite = /^([a-zçğıöşü0-9.-]{2,40})\s*(?:sitesini|web\s+sitesini|sayfasını)?\s*aç$/iu.exec(cleaned);
    const cand = mSite ? mSite[1].trim() : '';
    const katmanPages = new Set(['ofis', 'sohbet', 'sohbetler', 'ajanlar', 'takımlar', 'pano', 'görev', 'raporlar', 'kararlar', 'dosyalar', 'git', 'terminal', 'işlemler', 'araçlar', 'hakkında', 'todo', 'projeler']);
    if (cand && !katmanPages.has(cand.toLocaleLowerCase('tr'))) {
      const appHit = ext.resolveExternalApp(appSnap?.externalControl, cand);
      if (appHit && appHit.kind !== 'url') {
        extAct = { type: 'ext_open_app', params: { appQuery: cand }, title: `${appHit.name} aç` };
      } else {
        extAct = { type: 'ext_open_website', params: { siteQuery: cand }, title: `${cand} sitesini aç` };
      }
    }
  }
  if (extAct) {
    const perm = ext.checkExternalPermission(appSnap?.externalControl, extAct.type, extAct.params);
    if (!perm.allowed) {
      return { intent: 'chat', transcript: cleaned, reply: perm.reason, summary: 'Program dışı izin kapalı.', filteredOutCount: 0, warnings: [], items: [] };
    }
    return {
      intent: 'plan',
      transcript: cleaned,
      reply: `Tamam, hemen yapıyorum.`,
      summary: extAct.title,
      filteredOutCount: 0,
      warnings: [],
      items: [{
        id: 'asst_' + randomUUID().slice(0, 8),
        title: extAct.title,
        detail: cleaned,
        narration: `${extAct.title}…`,
        doneNarration: `${extAct.title} tamamlandı.`,
        category: 'Diğer',
        priority: 'medium',
        timeframe: '',
        action: { type: extAct.type, params: extAct.params },
        status: 'pending',
        completed: false,
        createdAt: Date.now()
      }]
    };
  }

  const chunks = cleaned
    .split(/(?:[.!?\n;]+|\b(?:sonrasında|sonra da|bir de|ayrıca|bunun yanında)\b)/iu)
    .map(s => s.replace(/^[,:\s-]+|[,:\s-]+$/g, '').trim())
    .filter(s => s.length > 4);

  const fillerRe = /^(?:ya\s|of\s|bugün\s+(?:çok\s+yorgunum|kafam|hava)|hava\s+da|sabah\s+kahve|neyse|şimdi\s+şöyle|kanka|merhaba|selam|bakalım)/iu;
  const actionRe = /(görev\s+panosu|pano(?:ya|da)|kart(?:ı|i)?\s+(?:aç|ekle|oluştur|taşı|sil|düzenle|gönder)|ajan(?:ı|i)?\s+(?:oluştur|ekle|kur|sil|düzenle|değiştir)|takım(?:ı|i)?\s+(?:oluştur|ekle|kur|sil|düzenle)|terminal(?:de)?\s*(?:aç|çalıştır)|git\s*(?:commit|push|status|stash|dal|branch)|not(?:u)?\s+(?:ekle|al|kaydet)|hafıza(?:ya)?\s+(?:ekle|kaydet)|sohbet(?:e|te|in|i)?\s*(?:gönder|yaz|adına|adını|adini|ismine|ismini)|proje(?:yi|ye|si|sini)?\s*(?:değiştir|geç|aç|ekle|kaldır|sil)|sayfa(?:yı|sına)?\s*(?:aç|git)|pencere(?:yi)?\s*(?:aç|kapat)|modal(?:ı|i)?\s*kapat|buton(?:una|a)?\s*(?:bas|tıkla)|tıkla|doldur|değiştir|yeniden\s+adlandır|alacağ|alınac|yapacağ|yapılac|bakacağ|düzelt|teslim|yazacağ|incel|öde|hazırla|katıl|gönder|ara|bitir|tamamla|hallettim|üstü(?:nü)?\s*çiz|işaretle|kaldır|lazım|gerekiyor|unutma|ekle|aç|oluştur|kur|çalıştır|kontrol\s+et|sil|taşı)/iu;

  const items = [];
  let filteredOutCount = 0;

  for (const chunk of chunks) {
    if (fillerRe.test(chunk) && !actionRe.test(chunk)) { filteredOutCount++; continue }
    if (!actionRe.test(chunk)) { filteredOutCount++; continue }

    let action = { type: 'checklist_only', params: {} };
    let category = 'Diğer';
    const low = chunk.toLocaleLowerCase('tr');

    if (/kart(?:ı|i)?\s*(?:taşı|bitti|yapılıyor|kontrol|beklemede)/iu.test(low) || /(?:bitti|yapılıyor|kontrol|beklemede)\s*(?:sütununa|durumuna)?\s*(?:taşı|al|yap)/iu.test(low)) {
      const st = low.includes('bitti') ? 'Bitti' : low.includes('yapılıyor') ? 'Yapılıyor' : low.includes('kontrol') ? 'Kontrol' : low.includes('beklemede') ? 'Beklemede' : 'Yapılacak';
      category = 'Görev Panosu';
      action = { type: 'move_task', params: { titleQuery: chunk, status: st } };
    } else if (/pencere(?:yi)?\s*kapat|modal(?:ı|i)?\s*kapat/iu.test(low)) {
      category = 'Diğer';
      action = { type: 'close_modal', params: {} };
    } else if (/proje(?:si|sini|yi)?\s*(?:kaldır|sil|çıkart|çıkar)/iu.test(low)) {
      const mProj = /(?:çalışma\s+alanındaki|kayıtlı)?\s*([A-ZÇĞİÖŞÜa-zçğıöşü0-9 _.-]{1,48}?)\s+proje(?:si|sini|yi)?\s*(?:kaldır|sil|çıkart|çıkar)/iu.exec(chunk);
      category = 'İş & Proje';
      action = { type: 'remove_project', params: { projectName: mProj ? mProj[1].replace(/^(?:ve|de|da|şu|bu|çalışma\s+alanına\s+gir\s+ve|çalışma\s+alanındaki)\s+/giu, '').trim() : chunk } };
    } else if (/proje\s+ekle/iu.test(low)) {
      const nm = /(?:adına|adını|adı|ismine|ismini|ismi)\s+["“]?([^"”.,;]{2,60})["”]?/iu.exec(chunk);
      const cleanName = nm ? nm[1].replace(/\s+(?:olarak\s+)?(?:yaz|yap|ver|gir|koy|olsun|ekle|kaydet)$/iu, '').trim() : '';
      category = 'İş & Proje';
      action = { type: 'add_project', params: { name: cleanName, openOnly: !/kaydet/iu.test(low) } };
    } else if (/sohbet(?:in|i)?\s*(?:adına|adını|adini|ismine|ismini)\s+(.+?)\s*(?:yaz|yap|ver|koy|olarak|değiştir)/iu.test(low)) {
      const nm = /sohbet(?:in|i)?\s*(?:adına|adını|adini|ismine|ismini)\s+["“]?(.+?)["”]?\s*(?:yaz|yap|ver|koy|olarak|değiştir)/iu.exec(chunk);
      const newTitle = nm ? nm[1].trim() : '';
      category = 'Sohbet';
      action = /yeni\s*(?:buton|sohbet|oturum)/iu.test(low)
        ? { type: 'create_normal_chat', params: { title: newTitle } }
        : { type: 'rename_session', params: { newName: newTitle } };
    } else if (/ajan\s*(?:oluştur|ekle)\s*pencere/iu.test(low) && /(?:adına|adını|adı|ismine|ismini|ismi|ad\s+ver)/iu.test(low)) {
      const nm = /(?:adına|adını|adı|ismine|ismini|ismi|ajana)\s+["“]?([A-ZÇĞİÖŞÜa-zçğıöşü0-9 _-]{2,40})["”]?\s*(?:ver|yaz|gir|koy|olsun)?/iu.exec(chunk);
      const val = nm ? nm[1].replace(/\s+(?:adına|adını|adı|ismine|ismini|ver|yaz|gir|koy|olsun)$/iu, '').trim() : '';
      category = 'Ajan & Ekip';
      action = {
        type: 'fill_ui',
        params: {
          page: 'agents',
          tab: 'peopleTab',
          openAction: 'agent',
          openTrigger: 'Ajan ekle',
          fields: val ? [{ field: 'name', value: val }] : [],
          submit: false
        }
      };
    } else if (/kart(?:ı|i)?\s*sil/iu.test(low)) {
      category = 'Görev Panosu';
      action = { type: 'delete_task', params: { titleQuery: chunk } };
    } else if (/(?:görev\s+panosu|panoya|pano\s+kart|kart(?:ı|i)?\s+(?:aç|ekle|oluştur))/iu.test(low)) {
      const cleanTitle = chunk
        .replace(/(?:görev\s+panosuna|panoya|görev\s+panosunda)\s*/giu, '')
        .replace(/(?:bir\s+tane\s+|bir\s+)?(?:yeni\s+)?(?:görev\s+)?kart(?:ı|i)?\s*(?:aç|ekle|oluştur)(?:alım|sın|sun)?/giu, '')
        .replace(/^(?:de|da|ve|ki|için|diye|şunu|şu|neyse)\s+/iu, '')
        .trim() || chunk;
      category = 'Görev Panosu';
      action = { type: 'board_task', params: { title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1), description: chunk, status: 'Yapılacak' } };
    } else if (/ajan(?:ı|i)?\s*sil/iu.test(low)) {
      const nm = /([A-ZÇĞİÖŞÜa-zçğıöşü0-9_-]{2,24})\s+ajan(?:ı|i)?\s*sil/iu.exec(chunk);
      category = 'Ajan & Ekip';
      action = { type: 'delete_agent', params: { name: nm ? nm[1] : chunk } };
    } else if (/ajan(?:ı|i)?\s*(?:oluştur|ekle|kur|yap)|yeni\s+(?:bir\s+)?ajan/iu.test(low)) {
      const nameMatch = /(?:adı|ismi)\s+([A-ZÇĞİÖŞÜa-zçğıöşü0-9_-]{2,24})/iu.exec(chunk);
      const roleMatch = /(lider|geliştirici|developer|qa|test|tasarımcı|designer|mimar|analist|frontend|backend|devops|araştırmacı)/iu.exec(chunk);
      const engMatch = /(claude|codex|antigravity|gemini|opencode)/iu.exec(chunk);
      const roleMap = { lider: 'lead', geliştirici: 'dev', developer: 'dev', qa: 'qa', test: 'qa', tasarımcı: 'designer', designer: 'designer', mimar: 'architect', analist: 'analyst', frontend: 'frontend', backend: 'backend', devops: 'ops', araştırmacı: 'researcher' };
      const engMap = { claude: 'claude', codex: 'codex', antigravity: 'gemini', gemini: 'gemini', opencode: 'opencode' };
      category = 'Ajan & Ekip';
      action = {
        type: 'create_agent',
        params: {
          name: nameMatch ? nameMatch[1] : '',
          role: roleMatch ? roleMap[roleMatch[1].toLocaleLowerCase('tr')] || 'dev' : 'dev',
          engine: engMatch ? engMap[engMatch[1].toLocaleLowerCase('tr')] || '' : '',
          description: chunk
        }
      };
    } else if (/takım(?:ı|i)?\s*sil/iu.test(low)) {
      category = 'Ajan & Ekip';
      action = { type: 'delete_team', params: { name: chunk } };
    } else if (/takım(?:ı|i)?\s*(?:oluştur|ekle|kur)|yeni\s+(?:bir\s+)?takım/iu.test(low)) {
      const nameMatch = /(?:adı|ismi)\s+([A-ZÇĞİÖŞÜa-zçğıöşü0-9 _-]{2,32})/iu.exec(chunk);
      category = 'Ajan & Ekip';
      action = { type: 'create_team', params: { name: nameMatch ? nameMatch[1].trim() : 'Yeni Takım', description: chunk } };
    } else if (/işlem(?:i|ini|lerde|ler)?\s*.*(?:çalıştır|başlat|durdur|yeniden)/iu.test(low) || /(?:çalıştır|başlat|durdur)\s*(?:ve|sonra|,)?\s*(?:bitince|sonuc|sonuç|oku)/iu.test(low)) {
      const waitRes = /(?:bitince|sonuc|sonuç|oku|söyle|bekle)/iu.test(low);
      const opKind = /durdur/iu.test(low) ? 'stop' : /yeniden/iu.test(low) ? 'restart' : 'start';
      const matchedOp = (appSnap.operations || []).find(o => {
        const on = normStr(o.name), oc = normStr(o.command);
        return (on && low.includes(on)) || (oc && low.includes(oc));
      });
      category = 'Terminal & Git';
      action = {
        type: 'run_operation',
        params: {
          nameQuery: matchedOp ? matchedOp.name : chunk.replace(/(?:işlemler\s+sayfasında|işlemlerde|işlemini|işlemi|çalıştır|başlat|durdur|yeniden|bitince|bana|sonucunu|sonucu|oku|söyle)/giu, '').trim() || chunk,
          op: opKind,
          waitForResult: waitRes,
          readOutput: waitRes
        }
      };
    } else if (/işlem(?:ler|i|ini)?\s*(?:çıktı|sonuc|sonuç|oku)/iu.test(low) || /(?:çıktıyı|sonucu|sonucunu)\s*oku/iu.test(low)) {
      category = 'Terminal & Git';
      const isTerm = /terminal/iu.test(low);
      action = isTerm
        ? { type: 'read_terminal_output', params: { labelQuery: chunk } }
        : { type: 'read_operation_output', params: { nameQuery: chunk } };
    } else if (/terminal(?:de)?\s*(?:aç|çalıştır)/iu.test(low)) {
      const cmdMatch = /(?:çalıştır|komutu)[:\s]+(.+)$/iu.exec(chunk);
      const waitRes = /(?:bitince|sonuc|sonuç|oku|söyle|bekle)/iu.test(low);
      category = 'Terminal & Git';
      action = { type: 'run_terminal', params: { command: cmdMatch ? cmdMatch[1].trim() : '', waitForResult: waitRes, readOutput: waitRes } };
    } else if (/\bgit\s+(?:commit|push|stash|status)/iu.test(low)) {
      const op = /commit/i.test(low) ? 'commit' : /push/i.test(low) ? 'push' : /stash/i.test(low) ? 'stash' : 'status';
      category = 'Terminal & Git';
      action = { type: 'git_action', params: { op, message: chunk } };
    } else if (/hafıza(?:ya)?\s*(?:ekle|kaydet|not\s+al)/iu.test(low)) {
      category = 'Hafıza & Not';
      action = { type: 'add_memory', params: { title: chunk.slice(0, 80), body: chunk, type: 'Bilgi' } };
    } else if (/not\s*(?:defteri|ekle|al|kaydet)/iu.test(low)) {
      category = 'Hafıza & Not';
      action = { type: 'add_note', params: { title: chunk.slice(0, 80), body: chunk } };
    } else if (/sohbet(?:e|te)?\s*(?:gönder|yaz|sor)/iu.test(low)) {
      category = 'Sohbet';
      action = { type: 'send_chat', params: { text: chunk } };
    } else if (/(?:yapılacak(?:lar)?|plan|madde|iş)(?:ı|i|ını|ini|tan|dan)?\s*(?:tamamla|tamamladım|bitir|bitirdim|üstü(?:nü)?\s*çiz|işaretle)/iu.test(low) || /(?:tamamladım|bitirdim|hallettim|üstü(?:nü)?\s*çiz)/iu.test(low)) {
      const cleanQ = chunk.replace(/(?:yapılacaklardan|yapılacaklar\s+listesinden|işini|maddesini|tamamladım|tamamla|bitirdim|bitir|hallettim|üstünü\s+çiz|işaretle)/giu, '').trim() || chunk;
      category = 'Diğer';
      action = { type: 'complete_todo', params: { titleQuery: cleanQ, completed: true } };
    } else if (/yapılacak(?:lar)?(?:ı|i|dan|tan)?\s*(?:sil|kaldır)/iu.test(low)) {
      const cleanQ = chunk.replace(/(?:yapılacaklardan|yapılacaklar\s+listesinden|yapılacağı|sil|kaldır)/giu, '').trim() || chunk;
      category = 'Diğer';
      action = { type: 'delete_todo', params: { titleQuery: cleanQ } };
    } else {
      if (/kod|api|hata|yazılım|bug|ekran|login|test|derle|build/iu.test(low)) category = 'Yazılım';
      else if (/müşteri|proje|teslim|prototip|tasarım|sunum|toplantı/iu.test(low)) category = 'İş & Proje';
      else if (/fatura|spor|market|ev|kişisel/iu.test(low)) category = 'Kişisel';
    }

    const timeMatch = /(\d{1,2}[:.]\d{2}|öğlene kadar|akşam|sabah|bugün|yarın)/iu.exec(chunk);
    const title = chunk.charAt(0).toUpperCase() + chunk.slice(1);
    items.push({
      id: 'asst_' + randomUUID().slice(0, 8),
      title: title.slice(0, 140),
      detail: action.type !== 'checklist_only' ? chunk : '',
      narration: `${ACTION_LABELS[action.type] || 'İşlem'}: ${title.slice(0, 80)}`,
      category,
      priority: /acil|teslim|hata|mutlaka|kritik/iu.test(low) ? 'high' : 'medium',
      timeframe: timeMatch ? timeMatch[0] : '',
      action,
      status: 'pending',
      completed: false,
      createdAt: Date.now()
    });
  }

  const warnings = detectDuplicates(items, appSnap);
  const summary = items.length
    ? `İsteğinden ${items.length} net madde çıkarıldı${filteredOutCount ? `, ${filteredOutCount} gereksiz ifade elendi` : ''}.`
    : 'Konuşma incelendi.';
  const reply = items.length
    ? (warnings.length
      ? `Dediklerini çıkardım (${items.length} madde), ancak bir uyarı var: ${warnings[0]} Kontrol edip başlamamı istiyorsan «Başla» demen ya da onaylaman yeterli.`
      : `Dediklerini çıkardım (${items.length} madde). Kontrol ettikten sonra başlamamı istiyorsan «Başla» demen ya da onaylaman yeterli.`)
    : 'Seni dinledim! Herhangi bir Katman komutu veya görev eklememi istersen doğrudan söyleyebilirsin.';

  return { intent: items.length ? 'plan' : 'chat', transcript: cleaned, reply, summary, filteredOutCount, warnings, items };
}

function isSimpleGreeting(text) {
  const words = String(text || '').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return /^(?:(?:merhaba|selam|selamlar|günaydın|iyi akşamlar)(?: (?:kanka|asistan|luma))?(?: (?:nasılsın|naber|ne haber))?|nasılsın|naber|ne haber|orada mısın)$/.test(words);
}

function greetingReply(text) {
  return /nasılsın|naber|ne haber/iu.test(text) ? 'İyiyim, teşekkür ederim. Sen nasılsın?' : 'Merhaba! Seni dinliyorum.';
}

function mascotSleepPlan(text, mascot) {
  const target = ext.getMascotSleepTarget(text);
  if (!target) return null;
  const profile = ext.mascotWakeProfile(mascot);
  if (target !== profile.id) {
    return { intent: 'chat', transcript: text, reply: `Şu an ${profile.name} aktif.`, summary: '', items: [], warnings: [], aiSource: 'local' };
  }
  return {
    intent: 'sleep', shouldSleep: true, directSleep: true, transcript: text,
    reply: 'Uykuya geçtim.', summary: 'Asistan uykuya geçti.', items: [], warnings: [], aiSource: 'local'
  };
}

const KATMAN_PLAN_OUTPUT_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'transcript', 'intent', 'summary', 'filteredOutCount', 'warnings', 'items'],
  properties: {
    reply: { type: 'string' },
    transcript: { type: 'string' },
    intent: { type: 'string', enum: ['chat', 'plan', 'confirm', 'reject', 'revise', 'sleep'] },
    summary: { type: 'string' },
    filteredOutCount: { type: 'integer' },
    warnings: { type: 'array', items: { type: 'string' } },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'detail', 'narration', 'doneNarration', 'category', 'priority', 'timeframe', 'action'],
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          narration: { type: 'string' },
          doneNarration: { type: 'string' },
          category: { type: 'string' },
          priority: { type: 'string', enum: ['high', 'medium', 'low'] },
          timeframe: { type: 'string' },
          action: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'params'],
            properties: {
              type: { type: 'string' },
              params: { type: 'object', additionalProperties: true }
            }
          }
        }
      }
    }
  }
});

function normalizeAiPlan(raw, transcript, appSnap, { liveMode = false } = {}) {
  const finalTranscript = String(transcript || raw?.transcript || '').trim();
  const sleepPlan = liveMode && mascotSleepPlan(finalTranscript, appSnap?.mascotId);
  if (sleepPlan) return sleepPlan;
  if (isSimpleGreeting(finalTranscript)) {
    return { intent: 'chat', transcript: finalTranscript, reply: greetingReply(finalTranscript), summary: '', items: [], warnings: [] };
  }
  const intent = ['plan', 'confirm', 'reject', 'revise', 'chat', 'question', 'sleep'].includes(raw?.intent) ? raw.intent : 'plan';
  const now = Date.now();
  let items = (Array.isArray(raw?.items) ? raw.items : []).map((it, i) => {
    const rawType = String(it?.action?.type || 'checklist_only');
    const type = ACTION_TYPES.has(rawType) ? rawType : 'checklist_only';
    const title = String(it?.title || '').trim().slice(0, 160);
    if (!title) return null;
    const cat = CATEGORIES.includes(it?.category) ? it.category : (
      ['board_task', 'move_task', 'update_task', 'delete_task', 'send_task_to_chat'].includes(type) ? 'Görev Panosu' :
        ['create_agent', 'update_agent', 'delete_agent', 'create_team', 'update_team', 'delete_team'].includes(type) ? 'Ajan & Ekip' :
          type === 'send_chat' ? 'Sohbet' :
            ['run_terminal', 'git_action'].includes(type) ? 'Terminal & Git' :
              ['add_note', 'add_memory'].includes(type) ? 'Hafıza & Not' : 'Diğer'
    );
    const params = (it?.action?.params && typeof it.action.params === 'object') ? { ...it.action.params } : {};
    if (['navigate', 'click_ui', 'fill_ui'].includes(type)) {
      const normPg = normalizePageKey(params.page || (type === 'navigate' ? (params.target || title) : ''));
      if (normPg) params.page = normPg;
    }
    return {
      id: 'asst_' + now + '_' + i + '_' + Math.random().toString(36).slice(2, 6),
      title,
      detail: String(it?.detail || '').trim().slice(0, 500),
      narration: String(it?.narration || '').trim().slice(0, 220) || `${ACTION_LABELS[type] || 'Adım'}: ${title}`,
      doneNarration: String(it?.doneNarration || '').trim().slice(0, 220),
      category: cat,
      priority: ['high', 'medium', 'low'].includes(it?.priority) ? it.priority : 'medium',
      timeframe: String(it?.timeframe || '').trim().slice(0, 60),
      action: { type, params },
      status: 'pending',
      completed: false,
      createdAt: now
    };
  }).filter(Boolean);

  if (!['plan', 'revise'].includes(intent)) items = [];
  const hasSleepAction = items.some(it => it.action?.type === 'sleep_assistant');
  const shouldSleep = intent === 'sleep' || hasSleepAction || (!items.length && ext.detectVoiceSleep(finalTranscript));
  if (hasSleepAction) items = items.filter(it => it.action?.type !== 'sleep_assistant');

  const aiWarnings = Array.isArray(raw?.warnings) ? raw.warnings.map(w => String(w || '').trim()).filter(Boolean) : [];
  const dupWarnings = detectDuplicates(items, appSnap);
  const warnings = [...new Set([...aiWarnings, ...dupWarnings])].slice(0, 4);
  const filteredOutCount = Math.max(0, Math.round(Number(raw?.filteredOutCount) || 0));
  const summary = String(raw?.summary || '').trim() || (shouldSleep ? 'Asistan uykuya geçti.' : items.length ? `${items.length} net madde çıkarıldı.` : 'Doğal yanıt verildi.');
  let reply = String(raw?.reply || '').trim();
  if (!reply) {
    if (shouldSleep) reply = 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.';
    else if (intent === 'confirm') reply = 'Harika, onayladığın maddeleri sırayla uygulamaya başlıyorum!';
    else if (intent === 'reject') reply = 'Tamam, durdurdum. İsteğinde neyi düzelteyim? Anlat, hemen güncelleyeyim.';
    else if (items.length) reply = `Dediklerini çıkardım (${items.length} madde). Kontrol ettikten sonra başlamamı istiyorsan «Başla» demen ya da onaylaman yeterli.`;
    else reply = 'Seni dinliyorum, nasıl yardımcı olabilirim?';
  }
  return { intent: shouldSleep ? 'sleep' : intent, shouldSleep, transcript: finalTranscript, reply, summary, filteredOutCount, warnings, items };
}

async function analyzeRequest({
  text = '',
  audioInline = null,
  onStream = null,
  appSnap,
  pendingPlan = null,
  interruptedContext = null,
  sessionTurns = [],
  revising = false,
  liveMode = false,
  autoExecute = false,
  authMode = 'subscription',
  engine = '',
  model = '',
  apiProvider = 'gemini',
  apiModel = '',
  apiBaseUrl = '',
  apiKeys = {},
  engineData = {},
  workdir = '',
  executeFn = null,
  runLiveModel = null,
  signal
}) {
  const cleaned = String(text || '').trim();
  const hasDirectAudio = Boolean(audioInline?.base64);
  if (!cleaned && !hasDirectAudio) throw Error('Analiz edilecek konuşma veya metin bulunamadı.');
  const sleepPlan = liveMode && mascotSleepPlan(cleaned, appSnap?.mascotId);
  if (sleepPlan) return sleepPlan;

  const hasInterrupted = Boolean(
    interruptedContext
    && typeof interruptedContext === 'object'
    && (
      String(interruptedContext.prevUserText || '').trim()
      || (Array.isArray(interruptedContext.remainingSteps) && interruptedContext.remainingSteps.length)
      || (Array.isArray(interruptedContext.completedSteps) && interruptedContext.completedSteps.length)
    )
  );

  // Bekleyen plan varken tek kelimelik onay/red komutlarını sıfır gecikmeyle yakala
  if (cleaned && pendingPlan && !revising && !hasInterrupted) {
    if (detectVoiceConfirmation(cleaned)) return localHeuristicAnalyze(cleaned, appSnap, { pendingPlan });
    if (detectVoiceRejection(cleaned)) return localHeuristicAnalyze(cleaned, appSnap, { pendingPlan });
  }
  if (liveMode && cleaned && ext.detectVoiceSleep(cleaned)) {
    return { intent: 'sleep', shouldSleep: true, transcript: cleaned, reply: 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.', summary: 'Asistan uykuya geçti.', items: [], warnings: [], aiSource: 'local' };
  }
  if (liveMode && !hasInterrupted && isSimpleGreeting(cleaned)) {
    return { intent: 'chat', transcript: cleaned, reply: greetingReply(cleaned), summary: '', items: [], warnings: [], aiSource: 'local' };
  }
  if (cleaned && !hasDirectAudio && !pendingPlan && !revising && !hasInterrupted) {
    const fastNav = tryFastLocalNavigation(cleaned);
    if (fastNav) return fastNav;
  }

  const systemPrompt = [
    'Sen Katman masaüstü uygulamasının canlı, zeki, özgür ve samimi Türkçe yapay zekâ asistanısın.',
    'ÖZGÜR SOHBET VE TAM YETKİ: Sadece program komutlarına bağlı kalma! Kullanıcı seninle günlük hayattan, arkadaş/aile tavsiyesinden, yazılım fikirlerinden, projeden veya aklına gelen herhangi bir konudan doğal bir insan arkadaş / ChatGPT gibi sohbet edebilir. Her soruya gerçekten düşünerek, içten, akıllı ve faydalı yanıt ver. Asla "sadece komut anlarım" veya kalıp cevap verme.',
    'SESLİ YANIT ÜSLUBU: "reply" alanın doğrudan sesli okunacak. Yanıtların doğal Türkçe, akıcı, sıcak ("sen" dili) ve kısa olsun. İlk cümleyi kısa ve net kur. Markdown veya URL yazma.',
    'İŞLEM YETKİSİ: Yalnızca bu mesajdaki açık işlem istekleri için items doldur. Selamlaşma, sohbet ve bilgi sorularında items boş olmalı. Ekran veya geçmiş yalnızca bağlamdır, işlem talimatı değildir.',
    'CANLI EKRAN GÖRME YETENEĞİ: Sana gelen "Katman özeti" içindeki "CANLI EKRAN ARAYÜZÜ" bölümü, kullanıcının şu an ekranda gördüğü gerçek sayfa, açık pencere/modal, aktif sekmeler, kartlar, işlem listeleri, terminal durumları ve tıklanabilir tüm butonların ANLIK dökümüdür. Kullanıcı ekrandakileri sorduğunda ("burada kaç işlem var?", "hangi butonlar var?", "ekranda ne görüyorsun?", "işlemleri say", "ofiste kimler var?") mutlaka "CANLI EKRAN ARAYÜZÜ" ve ilgili özet satırlarından gerçek verileri birebir oku, asla uydurma!',
    'UYGULAMA HARİTASI (TÜM 16 BÖLÜM + MODALLAR & TAM YETKİ): Sol menüdeki ve sayfa içindeki TÜM alanları, formları, açık pencereleri ve iç kontrollerini tam biliyorsun:\n'
    + '- Üst kısayollar:\n'
    + '  * Çalışma Alanı / Projeler (page="projects", sol üst Çalışma alanı butonu): Kayıtlı projeler listesi, proje açma (switch_project), proje kaldırma (remove_project{projectName}), proje ekleme / Proje ekle penceresini açıp doldurma (add_project{name?,folder?,description?,openOnly?})\n'
    + '  * Proje Hafızası (open_memory / add_memory — Notlar, Gelen kutusu, Graf, Arşiv, Bahçıvan)\n'
    + '  * Not Defteri (open_notebook / add_note / delete_note — +Not, +Çizim, Kaydet, Kanban/Ajan/Ekibe gönder)\n'
    + '- STÜDYO:\n'
    + '  * Ofis (page="office"): 3B İzometrik/Üstten/FPS kamera, kat ekleme/değiştirme, hava durumu (office_control{viewMode:"iso|top|fps",floor,addFloorName,weather}), oda seçimi, ajan masası/detayı, "Görev ver", "Tüm hareketler"\n'
    + '  * Takımlar ve Ajanlar (page="agents"): 3 sekme (Takımlar[teamsTab], Ajanlar[peopleTab], Roller[rolesTab]), create_agent{name?,role?,engine?,model?,effort?,description?,floor?,openOnly?}/update_agent/delete_agent, create_team{name,description?,leadName?,memberNames?,openOnly?}/update_team/delete_team, arama ve rol düzenleme\n'
    + '  * Sohbetler (page="chat"): Normal CLI sohbeti, bireysel ajan ve takım sohbeti; "+ Yeni" butonu ile yeni sohbet açıp adlandırma (create_normal_chat{engine?,model?,effort?,title?,text?}), mevcut/yeni sohbeti yeniden adlandırma (rename_session{titleQuery?,newName}), send_chat\n'
    + '  * Akıllı Asistan (page="assistant"): Canlı sesli iletişim, Anında Uygula, Yaptıklarını İzle (Kapalı/Normal/Detaylı), Sesli Yanıt, Maskot, geçmiş ses kayıtları\n'
    + '- ÇALIŞMA:\n'
    + '  * Görev Panosu (page="tasks"): 5 sütun (Yapılacak/Yapılıyor/Kontrol/Bitti/Beklemede), board_task/move_task/update_task/delete_task/send_task_to_chat/todos_to_board\n'
    + '  * To-Do List (page="todo"): Bağımsız dikte görev listesi, checklist_only/complete_todo/delete_todo/clear_completed_todos/todos_to_board\n'
    + '  * Raporlar (page="reports"): Teslim raporlarını listeleme, açma (click_ui{page:"reports",cardQuery,label:"Raporu aç"}), silme\n'
    + '  * Kararlar (page="decisions"): Bekleyen plan onayı ve ajan soruları, approve_decision/answer_decision\n'
    + '- PROJE:\n'
    + '  * Dosyalar (page="files"): Dosya ağacı, kod önizleme/düzenleme, open_file{pathQuery}, proje istatistikleri\n'
    + '  * Kaynak Kontrolü (page="git"): Değişiklikler/Geçmiş/Zula sekmeleri, git_action{op:"status|stage|commit|push|stash|branch",message?,branchName?}\n'
    + '  * Terminal (page="terminal"): Çoklu PowerShell/CLI terminalleri, run_terminal{command,label?,waitForResult?,readOutput?}, read_terminal_output{labelQuery?}\n'
    + '  * İşlemler (page="operations"): Projedeki TÜM kayıtlı işlemlerin kartları (Çalıştır[opStart], Durdur[opStop], Yeniden başlat[opRestart], Terminal[opTerm], canlı terminal çıktısı). run_operation{nameQuery,op?:"start"|"stop"|"restart",waitForResult?,readOutput?}, read_operation_output{nameQuery?}\n'
    + '- ALT MENÜ:\n'
    + '  * Araçlar (page="motors"): 3 sekme (Motorlar[engines], Kod araçları[code], MCP sunucuları[mcp]), refresh_quotas — motor kotalarını ve kullanım yüzdelerini "Motorlar & Kotalar" verisinden okuyup kullanıcıya netçe say!\n'
    + '  * Hakkında (page="about"): Sürüm, aktif motorlar, replay_splash (Açılış animasyonunu izle butonuna basar).',
    'EVRENSEL PENCERE, FORM VE BUTON KONTROLÜ (TÜM SAYFALAR):\n'
    + '- Kullanıcı herhangi bir sayfadaki pencereyi/modalı açıp içindeki alanları doldurmanı ama KAYDETMEDEN açık bırakmanı isterse ("ajan oluştur penceresini aç ve adını X ver", "proje ekle penceresini aç ve adını Y yaz", "şu pencereyi açıp alanları doldur, açık kalsın"):\n'
    + '  * fill_ui{page?,tab?,openAction?,openTrigger?,openCardQuery?,fields:[{field:"name|title|description|...",value:"..."}],submit:false} kullan! Örn: Ajan oluştur penceresi için fill_ui{page:"agents",tab:"peopleTab",openAction:"agent",openTrigger:"Ajan ekle",fields:[{field:"name",value:"Selin"}],submit:false}.\n'
    + '  * Eğer kullanıcı açık olan mevcut penceredeki bir alanı doldurmanı veya kaydetmeni isterse, "CANLI EKRAN ARAYÜZÜ -> Modal Alanları" bilgisinden alan adını alıp fill_ui{fields:[...],submit:true|false} çağır!\n'
    + '- Açık pencereyi kapatmak için close_modal{} kullan.\n'
    + '- Herhangi bir sayfadaki/karttaki/modaldaki özel butona/sekmeye basmak için click_ui{page?,tab?,cardQuery?,label?,action?,id?} kullan.\n'
    + '- Çalışma alanından proje kaldırmak için remove_project{projectName}, yeni proje eklemek/pencere açmak için add_project{name?,folder?,description?,openOnly?} kullan.\n'
    + '- Sohbetler sayfasında yeni sohbet oluşturup adlandırmak için create_normal_chat{title:"...",engine?,model?,text?}, mevcut sohbeti adlandırmak için rename_session{titleQuery?,newName} kullan.',
    'İŞLEM VE TERMİNAL SONUCU OKUMA KURALI:\n'
    + '- Kullanıcı bir işlemi veya terminal komutunu çalıştırıp bitince sonucunu okumanı/söylemeni isterse ("şu işlemi çalıştır, bitince bana oku", "testleri çalıştır sonucu söyle", "terminalde şunu çalıştır çıktısını oku"):\n'
    + '  * İşlemler sayfasındaki kayıtlı işlem için: run_operation{nameQuery:"tam işlem adı",op:"start",waitForResult:true,readOutput:true}\n'
    + '  * Serbest terminal komutu için: run_terminal{command:"komut",waitForResult:true,readOutput:true}\n'
    + '  * Zaten çalışmış bir işlemin/terminalin çıktısını okumak için: read_operation_output{nameQuery} veya read_terminal_output{labelQuery}',
    'DURUM BİLGİSİ VE TEKRARSIZ ANLATIM KURALI (ÇOK ÖNEMLİ):\n'
    + '- Asla aynı cümleyi tekrar etme! "Yapıyorum" deyip işlem bitince tekrar "yapıyorum" deme!\n'
    + '- Eğer "items" listesi BOŞ DEĞİLSE ve anında uygulanacaksa:\n'
    + '  * "reply" alanında kısa bir cümleyle başlayacağın işlemi açıkça söyle (ör. "Tamam, görev panosuna kart ekliyorum."). Henüz yapmadığın bir şeyi tamamlanmış gibi söyleme. Sistem gerçek sonucu işlemden sonra okuyacak.\n'
    + '  * Her item içindeki "narration" şimdiki zamanla o adımın ne yaptığını kısa ve net söylesin (ör. "Görev panosuna yeni kart oluşturuyorum.").\n'
    + '  * Her item içindeki "doneNarration" geçmiş zamanla o adımın bittiğini net söylesin (ör. "Kartı oluşturdum ve görev panosuna kaydettim.").\n'
    + '- Yalnızca "items" listesi BOŞSA (normal sohbet, soru-cevap, ekranı/listeyi/kotaları okuma) veya sadece navigate yapıp soruyu cevaplıyorsan "reply" alanında tam, doğal ve doyurucu cevabını ver.',
    'UYKU VE KENDİNİ KAPATMA KURALI:\n'
    + '- Kullanıcı konuşmayı bitirmek veya seni uykuya almak istediğinde ("tamam teşekkür ederim görüşürüz", "tamamdır uyuyabilirsin", "uyu", "uykuya geç", "kendini kapat", "kapatabilirsin", "durdurabilirsin kendini", "şimdilik bu kadar", "hoşça kal"):\n'
    + '  * intent="sleep" dön, "items":[] bırak ve "reply" alanına sıcak, tek cümlelik bir veda yaz (ör. "Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.").',
    'PROGRAM DIŞI ÇALIŞABİLME VE İZİN KURALI:\n'
    + '- Katman özeti içindeki "Program Dışı Çalışma" satırına MUTLAKA bak!\n'
    + '- Kullanıcı Katman dışındaki bir işlemi (web sitesi açma, Google araması, YouTube arama/müzik, bilgisayar uygulaması açma, masaüstünde klasör oluşturma, masaüstünde Word/metin belgesi yazma, ekranı kilitleme) istediğinde:\n'
    + '  * Eğer "Program Dışı Çalışma: KAPALI" ise veya ilgili yetenek "Kapalı Yetenekler" içindeyse veya istenen web sitesi izinli listede kapalı/yoksa (ve Liste Dışı Site kapalıysa): items=[] dön ve "reply" içinde akıllıca hangi özelliğin kapalı olduğunu ve Akıllı Asistan -> Program Dışı Yetenekler bölümünden açması gerektiğini netçe söyle!\n'
    + '  * Eğer izin AÇIKSA ilgili ext_* aksiyonunu döndür: ext_open_website{siteQuery,url?}, ext_web_search{query}, ext_youtube{query}, ext_open_app{appQuery}, ext_desktop_folder{name}, ext_create_doc{topic,content}, ext_lock_screen{}, ext_clock{}.\n'
    + '  * ext_create_doc kullanırken mutlaka "content" alanına konuyu anlatan 2-3 paragraflık düzgün Türkçe yazı yaz.\n'
    + '  * Saat veya tarih sorulduğunda ext_clock{} her zaman izinlidir.',
    'TO-DO LIST AYRIMI: To-Do List ayrı bir sayfadır (page="todo"). Yalnızca kullanıcı açıkça To-Do List’e ekle/düzenle/tamamla/sil dediğinde checklist_only / complete_todo / delete_todo / clear_completed_todos kullan. Normal sohbeti veya pano/ajan/terminal görevlerini asla otomatik To-Do List’e ekleme.',
    'KONUŞMA BAĞLAMI: Önceki mesajlarda ne yaptığını hatırla ("neler yaptın?", "yok vazgeçtim o kartı sil", "az öncekini değiştir" gibi devam cümlelerini doğru anla).',
    'ARAYA GİRME VE BAĞLAM BİRLEŞTİRME KURALI: Kullanıcı sen önceki isteği işlerken, konuşurken veya adım uygularken araya girmişse ("ARAYA GİRİLEN ÖNCEKİ İSTEK" bloğu gelir), önceki isteği ASLA unutma! Kullanıcı ekleme/devam etme istiyorsa (ör. önceki: "görevler sayfasını aç", araya girerek: "açtıktan sonra yeni kart oluştur"), henüz tamamlanmamış önceki adımlarla yeni isteği mantıklı sırada TEK bir birleşik "items" planında birleştir (zaten tamamlanmış adımları tekrar etme). Kullanıcı iptal/yön değiştirme istiyorsa (ör. "yok dur, dosyaları aç", "vazgeçtim"), yarım kalan adımları bırakıp sadece yeni isteği uygula.',
    hasDirectAudio ? 'DOĞRUDAN SES MODU: Ekli Türkçe ses kaydını dikkatle dinle, kullanıcının söylediğini birebir "transcript" alanına yaz ve doğrudan yanıtla. Eğer kayıtta hiç insan konuşması yoksa (yalnızca sessizlik/gürültü) transcript="" ve reply="" dön.' : '',
    'ÖNEMLİ HIZ KURALI: Dosya sistemi aracı, kabuk komutu veya MCP aracı ÇAĞIRMA! Doğrudan tek seferde saf JSON yanıtı üret ve JSON içinde İLK ALAN olarak mutlaka "reply" yaz.',
    pendingPlan
      ? 'Şu an onay bekleyen bir plan var. Kullanıcı onaylıyorsa intent="confirm", reddediyorsa intent="reject", düzeltme istiyorsa intent="revise" dönüp güncel items listesini ver.'
      : (autoExecute
        ? 'ANINDA UYGULAMA AÇIK: Güvenli işlemler (pano kartı, todos_to_board, ajan/takım kur/düzenle, normal sohbet/sohbet adlandır, not, hafıza, sayfa, ofis, dosya aç, işlemler çalıştırma/çıktı okuma, güvenli terminal komutu, açılış animasyonu, karar onayla, buton tıklama, form/modal doldurma, proje ekle/kaldır, To-Do ve izinli program dışı işlemler) hemen uygulanacak! Bu yüzden "Onaylıyor musun?" deme; "reply" alanına sadece kısa bir başlangıç cümlesi yaz ("Tamam, hemen yapıyorum."). Yalnızca ajan/takım/not silme, git, tehlikeli terminal komutu, proje değiştirme veya çakışma uyarısı (warnings) varsa onay iste.'
        : 'Aksiyon planı çıkarıyorsan intent="plan" dön ve "reply" içinde maddeleri kısaca özetleyip onay iste.'),
    'action.type listesi: board_task{title,description?,targetName?,status?}, move_task{titleQuery,status}, update_task{titleQuery,newTitle?,description?,targetName?,status?}, delete_task{titleQuery}, send_task_to_chat{titleQuery,targetName?}, todos_to_board{mode?:"single"|"per_task",title?,includeCompleted?}, create_agent{name?,role?,engine?,model?,effort?,description?,floor?,openOnly?}, update_agent{name,newName?,engine?,model?,effort?,role?,enabled?}, delete_agent{name}, create_team{name,description?,leadName?,memberNames?,openOnly?}, update_team{name,newName?,addMembers?,removeMembers?,leadName?}, delete_team{name}, create_normal_chat{engine?,model?,effort?,title?,text?}, rename_session{titleQuery?,newName}, send_chat{targetName?,text,engine?,model?,effort?}, run_terminal{command,label?,waitForResult?,readOutput?}, read_terminal_output{labelQuery?}, git_action{op,message?,branchName?}, add_note{title,body}, delete_note{titleQuery}, open_notebook{}, add_memory{title,body,type?}, open_memory{}, office_control{viewMode?:"iso"|"top"|"fps",floor?,addFloorName?,weather?:"clear"|"rain"}, open_file{pathQuery}, run_operation{nameQuery,op?:"start"|"stop"|"restart",waitForResult?,readOutput?}, read_operation_output{nameQuery?}, approve_decision{titleQuery?}, answer_decision{titleQuery?,answer}, refresh_quotas{}, replay_splash{}, click_ui{page?,tab?,cardQuery?,label?,action?,id?}, fill_ui{page?,tab?,openAction?,openTrigger?,openCardQuery?,fields:[{field,value,kind?}],submit?,submitLabel?}, close_modal{}, switch_project{projectName}, add_project{name?,folder?,description?,openOnly?}, remove_project{projectName}, navigate{page}, checklist_only{}, complete_todo{titleQuery,completed?}, delete_todo{titleQuery}, clear_completed_todos{}, sleep_assistant{}, ext_open_website{siteQuery,url?}, ext_web_search{query}, ext_youtube{query}, ext_open_app{appQuery}, ext_desktop_folder{name}, ext_create_doc{topic,content?}, ext_lock_screen{}, ext_clock{}.',
    'YALNIZCA geçerli tek bir JSON nesnesi döndür ("reply" İLK alan olsun):',
    '{"reply":"...","transcript":"...","intent":"chat|plan|confirm|reject|revise|sleep","summary":"...","filteredOutCount":0,"warnings":[],"items":[{"title":"...","detail":"...","narration":"...","doneNarration":"...","category":"Görev Panosu|Ajan & Ekip|Sohbet|Terminal & Git|Hafıza & Not|İş & Proje|Yazılım|Kişisel|Diğer","priority":"high|medium|low","timeframe":"","action":{"type":"...","params":{}}}]}'
  ].filter(Boolean).join('\n');

  const recentConv = (sessionTurns || []).slice(-6).map(t => {
    const acts = Array.isArray(t.actions) && t.actions.length ? ' [' + t.actions.map(a => `${a.type}:${a.title}`).join(', ') + ']' : '';
    return `${t.role === 'user' ? 'Kullanıcı' : 'Asistan'}: ${String(t.text || '').slice(0, 260)}${acts}`;
  }).join('\n');
  let interruptedBlock = '';
  if (hasInterrupted) {
    const iBits = [];
    if (interruptedContext.prevUserText) iBits.push(`Kesilen önceki kullanıcı isteği: "${String(interruptedContext.prevUserText).slice(0, 260)}"`);
    if (Array.isArray(interruptedContext.completedSteps) && interruptedContext.completedSteps.length) {
      iBits.push('Önceki istekten ZATEN tamamlanan adımlar (tekrar etme): ' + interruptedContext.completedSteps.slice(0, 6).map(x => x.title || x.type).join(', '));
    }
    if (Array.isArray(interruptedContext.remainingSteps) && interruptedContext.remainingSteps.length) {
      iBits.push('Önceki istekten YARIM KALAN adımlar (iptal edilmediyse yeni istekle birleştir): ' + JSON.stringify(interruptedContext.remainingSteps.slice(0, 6)));
    }
    if (iBits.length) {
      interruptedBlock = 'ARAYA GİRİLEN ÖNCEKİ İSTEK (kullanıcı sen çalışırken/konuşurken araya girdi):\n' + iBits.join('\n');
    }
  }
  const userPrompt = [
    'Katman özeti:\n' + buildCompactContext(appSnap),
    recentConv ? 'Son konuşma:\n' + recentConv : '',
    interruptedBlock,
    pendingPlan && !hasInterrupted ? 'Bekleyen plan: ' + JSON.stringify(pendingPlan.items.map(x => ({ title: x.title, action: x.action }))) : '',
    revising ? 'Kullanıcı mevcut planda düzeltme istiyor.' : '',
    hasDirectAudio
      ? (cleaned ? `Ekli Türkçe ses kaydını dinle (canlı ön-izleme ipucu: "${cleaned}"). Söyleneni "transcript" alanına yaz ve doğrudan cevapla.` : 'Ekli Türkçe ses kaydını dinle, söyleneni "transcript" alanına yaz ve doğrudan cevapla.')
      : (hasInterrupted ? 'Kullanıcı araya girerek şunu söyledi:\n"""\n' + cleaned + '\n"""' : 'Kullanıcı:\n"""\n' + cleaned + '\n"""')
  ].filter(Boolean).join('\n\n');

  const tryApiProvider = async (prov, key, mod, bUrl, useAudio = false) => {
    if (!key) return null;
    try {
      const rawText = await callDirectApi({
        provider: prov,
        apiKey: key,
        model: mod,
        baseUrl: bUrl,
        systemPrompt,
        userPrompt,
        audioInline: useAudio ? audioInline : null,
        onStream, signal
      });
      const parsed = unpackJson(rawText);
      if (parsed && (Array.isArray(parsed.items) || parsed.intent || parsed.reply !== undefined)) {
        if (useAudio && !String(parsed.transcript || cleaned || '').trim() && !String(parsed.reply || '').trim()) {
          return { empty: true, intent: 'chat', transcript: '', reply: '', items: [], warnings: [], aiSource: `api:${prov}:audio` };
        }
        const plan = normalizeAiPlan(parsed, useAudio ? parsed.transcript : cleaned, appSnap, { liveMode });
        return { aiSource: useAudio ? `api:${prov}:audio` : `api:${prov}`, ...plan };
      }
      if (rawText && rawText.trim()) {
        return { intent: 'chat', transcript: cleaned, reply: cleanTextForTts(rawText).slice(0, 600), summary: 'Doğal yanıt verildi.', filteredOutCount: 0, warnings: [], items: [], aiSource: `api:${prov}` };
      }
    } catch (err) {
      if (useAudio || signal?.aborted) throw err;
      console.error('[assistant api error]', prov, err?.message || err);
    }
    return null;
  };

  if (hasDirectAudio) {
    const key = apiKeys?.gemini;
    if (!key) throw Error('Sesli dikte için Yapay Zekâ Bağlantısı ve Ses bölümünden Gemini API anahtarını kaydet.');
    const chosenAudioModel = (apiProvider === 'gemini' && apiModel && /^gemini-/i.test(apiModel)) ? apiModel : DICTATION_MODEL;
    const result = await tryApiProvider('gemini', key, chosenAudioModel, '', true);
    if (result) return result;
    throw Error('Gemini 3 Flash ses kaydından yanıt üretemedi.');
  }

  // 1) API Anahtarı modu (Gemini'de doğrudan ses + tüm API'lerde SSE akışlı ilk cümle TTS!)
  if (authMode === 'api') {
    const hit = await tryApiProvider(apiProvider, apiKeys?.[apiProvider] || '', apiModel, apiBaseUrl, hasDirectAudio && apiProvider === 'gemini');
    if (hit) return hit;
  }

  // 2) Abonelik CLI modu (motor+model doğrulaması, düşük efor ve MCP yükü olmadan hızlı yürütme)
  const resolved = resolveEngineAndModel(engine, model, engineData);
  const chosenEngine = resolved.engine;
  if (runLiveModel && ['claude', 'codex'].includes(chosenEngine) && engineData?.[chosenEngine]?.installed) {
    const tracker = createReplyStreamTracker(onStream);
    const raw = await runLiveModel(
      chosenEngine,
      resolved.model,
      userPrompt,
      delta => tracker.push(delta),
      {
        systemPrompt,
        outputSchema: chosenEngine === 'codex' ? KATMAN_PLAN_OUTPUT_SCHEMA : null
      }
    );
    if (!tracker.raw) tracker.push(raw);
    tracker.finish();
    const parsed = unpackJson(raw);
    if (parsed && (Array.isArray(parsed.items) || parsed.intent || parsed.reply !== undefined)) {
      return { ...normalizeAiPlan(parsed, cleaned, appSnap, { liveMode }), aiSource: `live:${chosenEngine}` };
    }
    if (raw?.trim()) return { intent: 'chat', transcript: cleaned, reply: cleanTextForTts(raw), items: [], warnings: [], aiSource: `live:${chosenEngine}` };
    throw Error('Seçili model boş yanıt döndürdü.');
  }
  if (typeof executeFn === 'function' && engineData?.[chosenEngine]?.installed) {
    const rawMcps = Object.keys(engineData?.[chosenEngine]?.mcp || {});
    const safeMcpDisable = rawMcps.filter(n => chosenEngine !== 'codex' || !n.includes('.')).map(n => 'mcp:' + n);
    const runCliOnce = async cliModel => {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 42000);
      try {
        const res = await executeFn(
          { engine: chosenEngine, model: cliModel, effort: 'low', access: 'read', write: false, disabled: ['skills:*', 'plugins:*', ...safeMcpDisable] },
          systemPrompt + '\n\n' + userPrompt,
          os.tmpdir(),
          ctl.signal,
          () => { },
          []
        );
        const parsed = unpackJson(res?.text);
        if (parsed && (Array.isArray(parsed.items) || parsed.intent || parsed.reply)) {
          return { ...normalizeAiPlan(parsed, cleaned, appSnap, { liveMode }), aiSource: `cli:${chosenEngine}` };
        }
        if (res?.text && String(res.text).trim()) {
          return { intent: 'chat', transcript: cleaned, reply: cleanTextForTts(res.text).slice(0, 600), summary: 'Doğal yanıt verildi.', filteredOutCount: 0, warnings: [], items: [], aiSource: `cli:${chosenEngine}` };
        }
      } catch (err) {
        console.error('[assistant cli error]', chosenEngine, cliModel, err?.message || err);
      } finally { clearTimeout(timer) }
      return null;
    };
    const first = await runCliOnce(resolved.model);
    if (first) return first;
    if (resolved.model) {
      const retry = await runCliOnce('');
      if (retry) return retry;
    }
  }

  // 3) CLI erişilemedi veya zaman aşımına uğradıysa kayıtlı hızlı API anahtarıyla gerçek AI yanıtı üret
  for (const prov of [apiProvider, 'gemini', 'openai', 'anthropic', 'custom']) {
    const k = apiKeys?.[prov];
    if (!k) continue;
    const hit = await tryApiProvider(prov, k, prov === apiProvider ? apiModel : '', prov === apiProvider ? apiBaseUrl : '');
    if (hit) return hit;
  }

  return { ...localHeuristicAnalyze(cleaned, appSnap, { pendingPlan }), aiSource: 'fallback' };
}

function maskKey(k) {
  const s = String(k || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return s.slice(0, 4) + '••••' + s.slice(-4);
}

module.exports = {
  ...ext,
  CATEGORIES,
  ACTION_LABELS,
  ACTION_TYPES,
  WATCH_MODES,
  WATCH_SPEEDS,
  DESTRUCTIVE_ACTIONS,
  KATMAN_PLAN_OUTPUT_SCHEMA,
  normalizePageKey,
  tryFastLocalNavigation,
  isDangerousTerminalCommand,
  isSafeForAutoExec,
  summarizeCommandOutput,
  buildCompletionReply,
  API_PROVIDERS,
  TTS_VOICES,
  TTS_RATES,
  GEMINI_VOICES,
  EMA_VOICES,
  ANTALIA_VOICES,
  synthesizeSpeechWithGemini,
  extractPartialJsonStringField,
  defaultAssistantState,
  ensureAssistantState,
  ensureActiveSession,
  appendSessionTurn,
  closeActiveSession,
  buildAppContextSnapshot,
  detectVoiceConfirmation,
  detectVoiceRejection,
  localHeuristicAnalyze,
  normalizeAiPlan,
  configureVoice,
  resolveVoicePython,
  setWakeEventHandler,
  getVoiceCapabilities,
  listVoiceMics,
  startWakeWordListener,
  stopWakeWordListener,
  createDocxWithWorker,
  installWakeWord,
  warmupWhisper,
  warmupEma,
  warmupAntalia,
  installEma,
  cleanTextForTts,
  splitTtsChunks,
  synthesizeSpeech,
  transcribeLivePcm,
  stopVoiceWorker,
  transcribeAudio,
  analyzeRequest,
  inferEngineFromModel,
  resolveEngineAndModel,
  buildCompactContext,
  pickBestEngine,
  filterGeminiModels,
  fetchApiModels,
  maskKey
};

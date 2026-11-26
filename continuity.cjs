'use strict';
// Kanıta dayalı To-Do mutabakatı (Görev 1) ve aynı sohbet içi rapor/liste bağlam sürekliliği (Görev 2).

const lower = s => String(s || '').toLocaleLowerCase('tr');
const normSpaces = s => String(s || '').replace(/\s+/g, ' ').trim();

// --- GÖREV 1: Kanıta dayalı To-Do mutabakatı ---

const FILE_TOKEN_RE = /(?:[\w.-]+\/)*[\w.-]+\.(?:cjs|mjs|js|ts|tsx|jsx|json|md|css|html|py|yml|yaml|sh|ps1|txt)\b/gi;
const TEST_STEP_RE = /(?:^|[^\p{L}\d])(test|doğrula|dogrula|kontrol|check|spec|jest|vitest|pytest|smoke)/iu;
const REPORT_STEP_RE = /(?:^|[^\p{L}\d])(rapor|özet|ozet|puanla|liste|teslim|sun|sonuç|sonuc)/iu;
const INSPECT_STEP_RE = /(?:^|[^\p{L}\d])(bağlam|baglam|yükle|yukle|oku|incele|tara|araştır|arastir|hafıza|hafiza)/iu;
const EDIT_STEP_RE = /(?:^|[^\p{L}\d])(kodla|düzenle|duzenle|uygula|düzelt|duzelt|ekle|yaz|güncelle|guncelle|oluştur|olustur|refaktör)/iu;

function extractReportCheckboxes(reportText) {
  const out = [];
  for (const raw of String(reportText || '').split(/\r?\n/)) {
    const m = /^\s*(?:[-*+]|\d+\.)\s+\[([ xX~✓✔/-])\]\s+(.+?)\s*$/.exec(raw);
    if (!m) continue;
    const mark = m[1].toLowerCase();
    const status = (mark === 'x' || mark === '✓' || mark === '✔') ? 'completed' : (mark === '~' || mark === '-' || mark === '/') ? 'in_progress' : 'pending';
    const text = normSpaces(m[2].replace(/\*\*|`/g, ''));
    if (text) out.push({ text, key: lower(text), status });
  }
  return out;
}

function wordsOf(s) {
  return [...new Set((lower(s).match(/[\p{L}\d]{3,}/gu) || []).filter(w => !['ve', 'ile', 'için', 'icin', 'bir', 'olan', 'gibi'].includes(w)))];
}

function bestCheckboxMatch(itemText, checkboxes) {
  if (!checkboxes.length) return null;
  const itemKey = lower(normSpaces(itemText));
  const itemWords = wordsOf(itemText);
  let best = null, bestScore = 0;
  for (const cb of checkboxes) {
    if (cb.key === itemKey || cb.key.includes(itemKey) || itemKey.includes(cb.key)) return cb;
    const cbWords = new Set(wordsOf(cb.text));
    if (!itemWords.length || !cbWords.size) continue;
    let hits = 0;
    for (const w of itemWords) if (cbWords.has(w)) hits++;
    const ratio = hits / Math.min(itemWords.length, cbWords.size);
    if (hits >= 2 && ratio >= 0.5 && ratio > bestScore) { bestScore = ratio; best = cb; }
  }
  return best;
}

function stepEvidenceFor(itemText, { steps = [], verification = null, reportText = '' } = {}) {
  const txt = String(itemText || '');
  const low = lower(txt);
  const toolSteps = (steps || []).filter(st => st && (st.type === 'tool' || st.type === 'test-pass' || st.type === 'test-fail'));
  const allDetailsLow = toolSteps.map(st => lower(String(st.detail || '') + ' ' + String(st.target || ''))).join('\n');

  // 1) Madde içinde belirli dosya/klasör adları geçiyorsa araç kayıtlarında gerçekten dokunuldu mu?
  const mentionedFiles = [...new Set((txt.match(FILE_TOKEN_RE) || []).map(f => lower(f)))];
  if (mentionedFiles.length) {
    const matched = mentionedFiles.filter(f => allDetailsLow.includes(f));
    if (matched.length > 0) return { status: 'completed', verified: 'steps' };
    // Dosya adları açıkça belirtilmiş ama hiçbirine dokunulmamışsa doğrulanamaz.
    return null;
  }

  // 2) Test / doğrulama adımı
  if (TEST_STEP_RE.test(low)) {
    if (verification?.status === 'passed' || toolSteps.some(st => st.type === 'test-pass')) {
      return { status: 'completed', verified: 'test' };
    }
    if (verification?.status === 'failed' || toolSteps.some(st => st.type === 'test-fail')) {
      return { status: 'failed', verified: 'test' };
    }
    return null;
  }

  // 3) Rapor / özet / puanlama / liste çıkarma adımı
  if (REPORT_STEP_RE.test(low) && String(reportText || '').trim().length >= 20) {
    return { status: 'completed', verified: 'report' };
  }

  // 4) Genel inceleme / okuma adımı
  if (INSPECT_STEP_RE.test(low) && toolSteps.some(st => st.kind === 'okuyor' || st.kind === 'okuma' || st.kind === 'arama')) {
    return { status: 'completed', verified: 'steps' };
  }

  // 5) Genel düzenleme / kodlama adımı
  if (EDIT_STEP_RE.test(low) && toolSteps.some(st => st.kind === 'yazıyor' || st.kind === 'düzenleme')) {
    return { status: 'completed', verified: 'steps' };
  }

  return null;
}

function reconcileTodos(todosObj, { steps = [], verification = null, reportText = '', completed = false, stopped = false, error = '' } = {}) {
  if (!todosObj || !Array.isArray(todosObj.items) || !todosObj.items.length) return todosObj;
  const checkboxes = completed ? extractReportCheckboxes(reportText) : [];
  let unverifiedCount = 0;

  const items = todosObj.items.map(raw => {
    const item = { ...raw };
    const st = String(item.status || 'pending');
    // Açıkça kesinleşmiş durumları koru.
    if (st === 'completed' || st === 'failed' || st === 'blocked' || st === 'cancelled') return item;

    if (stopped || error || !completed) {
      // Durdurulan veya hata alan turda yarım kalan adımı tamamlandı sayma; çalışıyorduysa yarım kaldı göster.
      if (st === 'in_progress') item.status = 'interrupted';
      return item;
    }

    // Tamamlanan tur: önce rapordaki açık onay kutularına bak.
    const cb = bestCheckboxMatch(item.text, checkboxes);
    if (cb) {
      if (cb.status === 'completed') { item.status = 'completed'; item.verified = 'report'; return item; }
      if (cb.status === 'pending') { item.status = 'pending'; return item; }
    }

    // Ardından gerçek araç ve test kanıtlarına bak.
    const ev = stepEvidenceFor(item.text, { steps, verification, reportText });
    if (ev) {
      item.status = ev.status;
      item.verified = ev.verified;
      return item;
    }

    // Bilgi yetersizse sahte tamamlandı veya dönen spinner bırakma; doğrulanamadığını açıkça işaretle.
    item.status = 'unverified';
    unverifiedCount++;
    return item;
  });

  return {
    ...todosObj,
    time: Date.now(),
    items,
    unverifiedCount
  };
}

function mergeResumedTodos(prevItems = [], nextItems = []) {
  const clean = (list) => (Array.isArray(list) ? list : [])
    .slice(0, 30)
    .map(x => ({ ...x, text: String(x?.text || '').slice(0, 240), status: String(x?.status || 'pending') }))
    .filter(x => x.text.trim());
  const prev = clean(prevItems);
  const next = clean(nextItems);
  if (!prev.length) return next;
  if (!next.length) return prev;
  const hasFixedPrev = prev.some(x => x.status === 'completed' || x.status === 'failed' || x.status === 'blocked');
  const keyOf = s => lower(normSpaces(s));
  const merged = prev.map(x => ({ ...x }));
  const indexByKey = new Map(merged.map((x, i) => [keyOf(x.text), i]));
  let overlap = 0;
  for (const nx of next) {
    const k = keyOf(nx.text);
    if (indexByKey.has(k)) {
      overlap++;
      const idx = indexByKey.get(k);
      const ex = merged[idx];
      if (!(ex.status === 'completed' && nx.status === 'pending')) {
        merged[idx] = { ...ex, ...nx };
      }
    }
  }
  if (overlap > 0) {
    for (const nx of next) {
      const k = keyOf(nx.text);
      if (!indexByKey.has(k)) {
        indexByKey.set(k, merged.length);
        merged.push(nx);
      }
    }
    return merged.slice(0, 30);
  }
  if (!hasFixedPrev) return next;
  const kept = prev.filter(x => x.status === 'completed' || x.status === 'failed' || x.status === 'blocked');
  const keptKeys = new Set(kept.map(x => keyOf(x.text)));
  return [...kept, ...next.filter(x => !keptKeys.has(keyOf(x.text)))].slice(0, 30);
}

// --- GÖREV 2: Aynı sohbet içi görev listesi ve rapor sürekliliği ---

const TURKISH_ORDINALS = {
  birinci: 1, ilk: 1, ikinci: 2, üçüncü: 3, ucuncu: 3, dördüncü: 4, dorduncu: 4,
  beşinci: 5, besinci: 5, altıncı: 6, altinci: 6, yedinci: 7, sekizinci: 8,
  dokuzuncu: 9, onuncu: 10
};

function detectTargetItemNumber(userText) {
  const t = String(userText || '');
  const patterns = [
    /(?:^|[\s(])(\d{1,2})\s*[.)]?\s*(?:maddeden|madde|nolu|numaralı|numarali|adımdan|adimdan|sıradan)/i,
    /\b(?:madde|item|step|#)\s*(\d{1,2})\b/i,
    /\b(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:aras|madd|numar)/i,
    /\b(\d{1,2})['’]?(?:ten|tan|den|dan)\s+devam\b/i,
    /\bfrom\s+(?:item|step|#)?\s*(\d{1,2})\b/i
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n >= 1 && n <= 30) return n;
    }
  }
  const low = lower(t);
  for (const [word, num] of Object.entries(TURKISH_ORDINALS)) {
    if (new RegExp(`\\b${word}\\s+(?:madd|adım|adim)`, 'i').test(low)) return num;
  }
  return 0;
}

const REPORT_REF_RE = /(az önce|az once|önceki|onceki|son|yukarıdaki|yukaridaki|bir önceki|bir onceki)\s+(yazdığın|yazdigin|verdiğin|verdigin|hazırladığın|hazirladigin)?\s*(rapor|yanıt|yanit|özet|ozet|liste|plan|çıktı|cikti)|raporda\s+ne\s+demi|ne\s+yazmıştın|ne\s+yazmistin|ne\s+demiştin|ne\s+demistin/i;
const CONTINUE_REF_RE = /(maddeden\s+devam|kalan\s+madd|sıradaki\s+madd|siradaki\s+madd|kaldığımız\s+yerden|kaldigimiz\s+yerden|devam\s+et|continue\s+from|remaining\s+items)/i;

function extractNumberedLists(messages = []) {
  const lists = [];
  for (let idx = 0; idx < messages.length; idx++) {
    const m = messages[idx];
    if (!m || m.role === 'system' || m.who === 'system') continue;
    const text = String(m.text || '');
    if (!text.trim()) continue;
    const lines = text.split(/\r?\n/);
    let cur = null;
    let heading = '';
    const flush = () => {
      if (cur && cur.items.length >= 3) {
        lists.push({
          id: `list-${idx}-${lists.length}`,
          messageIndex: idx,
          role: m.role || (m.who === 'user' ? 'user' : 'assistant'),
          title: cur.title || `Liste #${lists.length + 1}`,
          items: cur.items
        });
      }
      cur = null;
    };
    for (const raw of lines) {
      const trimmed = raw.trim();
      const headM = /^#{1,4}\s+(.+)$/.exec(trimmed);
      if (headM) {
        flush();
        heading = headM[1].replace(/\*\*/g, '').trim().slice(0, 100);
        continue;
      }
      const numM = /^(?:\*\*)?(\d{1,2})[.)](?:\*\*)?\s+(?:\[([ xX~✓✔-])\]\s+)?(.+)$/.exec(trimmed);
      if (numM) {
        const num = Number(numM[1]);
        const mark = (numM[2] || '').toLowerCase();
        const itemText = numM[3].trim();
        if (!cur) {
          if (num <= 2) cur = { title: heading, items: [{ num, text: itemText, done: mark === 'x' || mark === '✓' || mark === '✔' }] };
        } else {
          const prevNum = cur.items.at(-1).num;
          if (num === prevNum + 1 || (num > prevNum && num <= prevNum + 2)) {
            cur.items.push({ num, text: itemText, done: mark === 'x' || mark === '✓' || mark === '✔' });
          } else if (num === 1) {
            flush();
            cur = { title: heading, items: [{ num, text: itemText, done: mark === 'x' || mark === '✓' || mark === '✔' }] };
          } else {
            flush();
          }
        }
        continue;
      }
      // Madde devam satırı (girintili veya kısa açıklama)
      if (cur && trimmed && !/^```/.test(trimmed) && cur.items.at(-1).text.length < 360) {
        cur.items.at(-1).text += ' ' + trimmed;
      } else if (!trimmed && cur) {
        // Boş satır madde aralarında olabilir; hemen kesme.
      } else if (trimmed) {
        flush();
        if (!/^[-*•>]/.test(trimmed) && trimmed.length <= 100) heading = trimmed.replace(/\*\*/g, '');
      }
    }
    flush();
  }
  return lists;
}

function inferCompletedRange(messages, afterIdx) {
  const doneNums = new Set();
  for (let i = afterIdx + 1; i < messages.length; i++) {
    const m = messages[i];
    if (!m || m.role === 'user' || m.who === 'user' || m.role === 'system' || m.who === 'system') continue;
    const text = String(m.text || '');
    // "ilk 4 madde tamam", "1-4 tamamlandı", "1–4 bitti"
    const firstN = /ilk\s+(\d{1,2})\s+(?:madd|adım|adim).*?(tamam|bitti|yapıldı|yapildi|bitir|uygulandı|uygulandi)/i.exec(text);
    if (firstN) {
      const lim = Math.min(30, Number(firstN[1]) || 0);
      for (let k = 1; k <= lim; k++) doneNums.add(k);
    }
    const rangeM = /(\d{1,2})\s*[-–—]\s*(\d{1,2})(?:\.\s*(?:madd|adım|adim)|(?:\s+numaralı)?\s+(?:madd|adım|adim)|\s*\))?.*?(tamam|bitti|yapıldı|yapildi|uygulandı|uygulandi|çözüldü|cozuldu)/i.exec(text);
    if (rangeM) {
      const a = Number(rangeM[1]), b = Number(rangeM[2]);
      if (a >= 1 && b >= a && b <= 30) for (let k = a; k <= b; k++) doneNums.add(k);
    }
    // Checkboxes in later reports: - [x] 1. ... or - [x] Madde 1
    for (const line of text.split(/\r?\n/)) {
      const cm = /^\s*[-*+]\s+\[[xX✓✔]\]\s+(?:\*\*)?(?:madde\s*)?(\d{1,2})\b/i.exec(line);
      if (cm) doneNums.add(Number(cm[1]));
    }
  }
  return doneNums;
}

const IDLE_CONTINUITY_MS = 45 * 60 * 1000;

function buildContinuityContext({
  userText = '',
  messages = [],
  compacted = false,
  recovered = false,
  idleMs = 0,
  hasNativeSession = false
} = {}) {
  const prior = (messages || []).filter(m => m && m.role !== 'system' && m.who !== 'system' && !m.running && String(m.text || '').trim());
  const targetNum = detectTargetItemNumber(userText);
  const wantsReport = REPORT_REF_RE.test(String(userText || ''));
  const wantsContinue = targetNum > 0 || CONTINUE_REF_RE.test(String(userText || ''));
  const staleSession = Boolean(compacted || recovered || idleMs >= IDLE_CONTINUITY_MS);

  if (!wantsReport && !wantsContinue && !staleSession) return '';

  const assistantMsgs = prior.filter(m => m.role === 'assistant' || (m.who && m.who !== 'user'));
  const lastReport = assistantMsgs.at(-1) || null;
  const lists = extractNumberedLists(prior);

  const sections = [];

  if (wantsReport) {
    if (lastReport) {
      sections.push('Latest saved assistant report from this exact chat:\n' + String(lastReport.text).trim().slice(0, 6000));
    } else {
      sections.push('Note: There is NO previous assistant report recorded in this chat yet. State clearly that no earlier report exists in this chat.');
    }
  }

  if (wantsContinue || (staleSession && lists.length)) {
    const matchingLists = targetNum > 0
      ? lists.filter(l => l.items.some(it => it.num === targetNum))
      : lists;

    if (matchingLists.length >= 2 && targetNum > 0) {
      // İki farklı konuda liste varsa ve ikisi de açık görünüyorsa kullanıcıdan kısa netleştirme isteme bilgisini ver.
      const distinct = [];
      const seenTitles = new Set();
      for (const l of [...matchingLists].reverse()) {
        const tk = lower(l.title);
        if (!seenTitles.has(tk)) { seenTitles.add(tk); distinct.push(l); }
      }
      const userLow = lower(userText);
      const explicitPick = distinct.find(l => wordsOf(l.title).some(w => w.length >= 4 && userLow.includes(w)));
      const openDistinct = distinct.filter(l => {
        const done = inferCompletedRange(prior, l.messageIndex);
        return !done.has(targetNum);
      });
      if (!explicitPick && openDistinct.length >= 2) {
        const summary = openDistinct.slice(0, 3).map((l, i) => `${i + 1}) "${l.title}" — Madde ${targetNum}: ${l.items.find(x => x.num === targetNum)?.text.slice(0, 140)}`).join('\n');
        sections.push(
          'Multiple distinct task lists exist in this chat with item #' + targetNum + ' still open:\n' + summary +
          '\nIf the user did not specify which list they mean, ask ONE short Turkish clarifying question naming these lists before starting edits.'
        );
      } else {
        const chosen = explicitPick || openDistinct[0] || matchingLists.at(-1);
        sections.push(formatListBlock(chosen, prior, targetNum));
      }
    } else if (matchingLists.length === 1 || (matchingLists.length > 0 && targetNum === 0)) {
      const chosen = matchingLists.at(-1);
      sections.push(formatListBlock(chosen, prior, targetNum));
    } else if (wantsContinue && targetNum > 0 && !matchingLists.length) {
      sections.push(`Note: No numbered list containing item #${targetNum} was found in this chat's saved messages. Do not fabricate missing items; clearly inform the user.`);
    }

    // Aktif, sıkıştırılmamış yerel oturum son raporu zaten bağlamında tutar; yalnız taze/bayat oturumda ekle.
    if (wantsContinue && lastReport && !wantsReport && (!hasNativeSession || staleSession)) {
      sections.push('Latest saved assistant report from this chat (for continuation context):\n' + String(lastReport.text).trim().slice(0, 2600));
    }
  }

  if (!sections.length) return '';
  return [
    'Saved conversation continuity context from THIS chat (use this directly; do not ask the user to re-paste items listed below; do not redo already completed items):',
    ...sections
  ].join('\n\n');
}

function formatListBlock(list, priorMessages, targetNum) {
  const doneSet = inferCompletedRange(priorMessages, list.messageIndex);
  for (const it of list.items) if (it.done) doneSet.add(it.num);
  const completedNums = list.items.filter(it => doneSet.has(it.num) || (targetNum > 1 && it.num < targetNum)).map(it => it.num);
  const lines = list.items.map(it => {
    const isDone = doneSet.has(it.num) || (targetNum > 1 && it.num < targetNum);
    const mark = isDone ? '[TAMAMLANDI - tekrar yapma]' : (it.num === targetNum ? '[BURADAN DEVAM ET]' : '[AÇIK]');
    return `${it.num}. ${mark} ${it.text}`;
  });
  return [
    `Saved numbered task list ("${list.title}"):`,
    completedNums.length ? `Already completed items: ${completedNums.join(', ')} (do NOT redo these).` : '',
    lines.join('\n')
  ].filter(Boolean).join('\n');
}

// Bitmiş ama hiç uzlaştırılmamış (eski sürümden kalan) listeyi yüklemede bir kez uzlaştırır; çalışan/uzlaşmış listeye dokunmaz.
function settleStaleTodos(todosObj, { steps = [], verification = null, reportText = '', failed = false, error = '' } = {}) {
  const items = todosObj?.items;
  if (!Array.isArray(items) || !items.length || 'unverifiedCount' in todosObj) return todosObj;
  if (!items.some(t => t.status === 'pending' || t.status === 'in_progress')) return todosObj;
  return failed
    ? reconcileTodos(todosObj, { steps, verification, completed: false, stopped: true, error })
    : reconcileTodos(todosObj, { steps, verification, reportText, completed: true });
}

module.exports = {
  reconcileTodos,
  settleStaleTodos,
  mergeResumedTodos,
  extractReportCheckboxes,
  extractNumberedLists,
  detectTargetItemNumber,
  buildContinuityContext,
  IDLE_CONTINUITY_MS
};

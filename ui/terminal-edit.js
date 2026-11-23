// Terminal fare ile imleç taşıma (tıkla-konumlan) ve fare seçimi silme/değiştirme yardımcıları.
// Saf mantık xterm.js tamponu ve karakter genişlikleriyle çalışır; birim testleriyle doğrulanır.

const ARROW_LEFT = 'D';
const ARROW_RIGHT = 'C';

// Yaygın kabuk ve AI CLI prompt önekleri (Claude Code, Codex, OpenCode, PowerShell, CMD, Bash, REPL).
const PROMPT_PATTERNS = [
  // PowerShell: "PS C:\Users\foo> " veya "PS> "
  /^[\s\u00a0]*[│┃|]?[\s\u00a0]*PS(?:[\s\u00a0]+[^>]*?)?>[\s\u00a0]/,
  // Windows CMD: "C:\Users\foo>" veya "C:\Users\foo> "
  /^[\s\u00a0]*[│┃|]?[\s\u00a0]*[A-Za-z]:\\[^>]*>[\s\u00a0]?/,
  // Bash / Zsh / Git Bash: "user@host:~/dir$ " veya "root@host:/# "
  /^[\s\u00a0]*[│┃|]?[\s\u00a0]*[^\s@]+@[^\s:]+:[^$#%]*[$#%][\s\u00a0]/,
  // Python / Node REPL: ">>> " veya "... "
  /^[\s\u00a0]*[│┃|]?[\s\u00a0]*(?:>>>|\.\.\.)[\s\u00a0]/,
  // Claude Code / Codex / OpenCode / modern kabuklar: "❯ ", "› ", "> ", "$ ", "% "
  /^[\s\u00a0]*[│┃|]?[\s\u00a0]*[❯›>$%][\s\u00a0]/
];

// Yalnızca TUI istem satırları (sahte ters-video imleç araması için sıkı eşleşme).
const TUI_PROMPT_RE = /^[\s\u00a0]*[│┃|]?[\s\u00a0]*[❯›>][\s\u00a0]/;
// TUI durum çubuğu / ayırıcı çizgi satırları (park edilmiş VT imleci buralarda düzenleme yapmamalı).
const TUI_CHROME_RE = /^[\s\u00a0]*[─━═╭╮╰╯├┤┬┴┼▸▾●◆◇]/;

export function arrowSeq(dir, count, appCursorKeys = false) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return '';
  const prefix = appCursorKeys ? '\x1bO' : '\x1b[';
  const code = dir === 'left' ? ARROW_LEFT : ARROW_RIGHT;
  return (prefix + code).repeat(n);
}

export function promptStartColOf(rawLine) {
  const text = String(rawLine || '');
  if (!text) return 0;
  for (const re of PROMPT_PATTERNS) {
    const m = re.exec(text);
    if (m) return m[0].length;
  }
  return 0;
}

export function isTuiPromptLine(rawLine) {
  return TUI_PROMPT_RE.test(String(rawLine || ''));
}

export function editableEndColOf(rawLine, cursorX = 0) {
  const text = String(rawLine || '');
  let trimmed = text.replace(/[\s\u00a0]+$/, '');
  // TUI kutu çizgisiyle çevrili satırlar ("│ ❯ metin      │") için sağ kenarlığı temizle
  if (/^[\s\u00a0]*[│┃]/.test(text) && /[│┃]$/.test(trimmed)) {
    trimmed = trimmed.slice(0, -1).replace(/[\s\u00a0]+$/, '');
  }
  const trimmedLen = trimmed.length;
  const cur = Math.max(0, Math.floor(Number(cursorX) || 0));
  return Math.max(trimmedLen, cur);
}

function charStepCount(line, fromCol, toCol) {
  const a = Math.max(0, Math.min(fromCol, toCol));
  const b = Math.max(0, Math.max(fromCol, toCol));
  if (b <= a) return 0;
  if (line && typeof line.translateToString === 'function') {
    const slice = line.translateToString(false, a, b);
    return Array.from(slice).length;
  }
  const str = String(line || '');
  return Array.from(str.slice(a, b)).length || (b - a);
}

function findSingleInverseCursorCol(line, startCol, maxCols) {
  if (!line || typeof line.getCell !== 'function') return -1;
  const limit = Math.min(maxCols || line.length, line.length);
  const cell = typeof line.getCell === 'function' ? line.getCell(0) : null;
  if (!cell || typeof cell.isInverse !== 'function') return -1;
  let foundCol = -1;
  let count = 0;
  for (let x = startCol; x < limit; x++) {
    const c = line.getCell(x);
    if (!c) continue;
    const w = typeof c.getWidth === 'function' ? c.getWidth() : 1;
    if (w === 0) continue; // geniş karakterin ikinci hücresi
    if (c.isInverse()) {
      foundCol = x;
      count++;
      if (count > 1) return -1; // birden fazla ters-video hücre: imleç değil vurgu/banner
    }
  }
  return count === 1 ? foundCol : -1;
}

// Sarılmış (wrapped) tek mantıksal komut satırının başlangıç ve bitiş satır indekslerini bulur.
function wrappedLineBounds(buf, row) {
  let top = row;
  while (top > 0) {
    const ln = buf.getLine(top);
    if (!ln || !ln.isWrapped) break;
    top--;
  }
  let bottom = row;
  while (bottom + 1 < buf.length) {
    const next = buf.getLine(bottom + 1);
    if (!next || !next.isWrapped) break;
    bottom++;
  }
  return { top, bottom };
}

function countStepsAcrossRows(buf, cols, r1, c1, r2, c2) {
  if (r1 === r2) {
    return charStepCount(buf.getLine(r1), c1, c2);
  }
  let sr = r1, sc = c1, er = r2, ec = c2;
  if (r1 > r2) { sr = r2; sc = c2; er = r1; ec = c1; }
  let total = charStepCount(buf.getLine(sr), sc, cols);
  for (let r = sr + 1; r < er; r++) {
    total += charStepCount(buf.getLine(r), 0, cols);
  }
  total += charStepCount(buf.getLine(er), 0, ec);
  return total;
}

function resolveActivePromptContext(terminal, targetAbsRow) {
  const buf = terminal?.buffer?.active;
  if (!buf) return null;
  const cols = terminal.cols || 80;
  const absCursorY = buf.baseY + buf.cursorY;
  const cursorX = buf.cursorX;

  // 1) Gerçek VT imleci hedef satırın mantıksal (sarılmış dahil) satırındaysa doğrudan kullan
  const bounds = wrappedLineBounds(buf, absCursorY);
  if (targetAbsRow >= bounds.top && targetAbsRow <= bounds.bottom) {
    const topLine = buf.getLine(bounds.top);
    const rawTop = topLine ? topLine.translateToString(false) : '';
    const promptStart = promptStartColOf(rawTop);
    if (absCursorY === bounds.top && cursorX < promptStart) return null;
    // Prompt öneki yoksa ve satır TUI çerçeve/durum çizgisiyle başlıyorsa park edilmiş VT imlecidir
    if (promptStart === 0 && TUI_CHROME_RE.test(rawTop)) return null;
    const bottomLine = buf.getLine(bounds.bottom);
    const rawBottom = bottomLine ? bottomLine.translateToString(false) : '';
    const bottomEnd = editableEndColOf(rawBottom, absCursorY === bounds.bottom ? cursorX : 0);
    return {
      buf,
      cols,
      topRow: bounds.top,
      bottomRow: bounds.bottom,
      promptStart,
      bottomEnd: Math.min(cols, bottomEnd),
      cursorRow: absCursorY,
      cursorCol: cursorX
    };
  }

  // 2) Ink / Claude Code gibi TUI'lerde VT imleci alt durum çubuğuna park edilip
  //    prompt satırında tek hücrelik ters-video (inverse) sahte imleç çizilebilir.
  if (targetAbsRow >= buf.baseY && targetAbsRow < buf.baseY + (terminal.rows || 24)) {
    const line = buf.getLine(targetAbsRow);
    const raw = line ? line.translateToString(false) : '';
    if (isTuiPromptLine(raw)) {
      const promptStart = promptStartColOf(raw);
      const fakeX = findSingleInverseCursorCol(line, promptStart, cols);
      if (fakeX >= promptStart) {
        const lineEnd = Math.min(cols, editableEndColOf(raw, fakeX));
        return {
          buf,
          cols,
          topRow: targetAbsRow,
          bottomRow: targetAbsRow,
          promptStart,
          bottomEnd: lineEnd,
          cursorRow: targetAbsRow,
          cursorCol: fakeX
        };
      }
    }
  }

  return null;
}

// Saf tek-satır tıklama hesaplaması (birim testleri ve doğrudan çağrılar için)
export function computeClickMoveSequence({ rawLine, cursorX, targetCol, appCursorKeys = false }) {
  const promptStart = promptStartColOf(rawLine);
  const cur = Math.max(0, Math.floor(Number(cursorX) || 0));
  if (cur < promptStart) return '';
  const lineEnd = editableEndColOf(rawLine, cur);
  const clamped = Math.max(promptStart, Math.min(lineEnd, Math.floor(Number(targetCol) || 0)));
  if (clamped === cur) return '';
  const steps = charStepCount(rawLine, cur, clamped);
  return arrowSeq(clamped > cur ? 'right' : 'left', steps, appCursorKeys);
}

// Saf tek-satır seçim silme / üzerine yazma hesaplaması
export function computeSelectionEditSequence({
  rawLine,
  cursorX,
  selStartCol,
  selEndCol,
  replacement = '',
  appCursorKeys = false
}) {
  const promptStart = promptStartColOf(rawLine);
  const cur = Math.max(0, Math.floor(Number(cursorX) || 0));
  if (cur < promptStart) return null;
  const lineEnd = editableEndColOf(rawLine, cur);
  const rawStart = Math.min(selStartCol, selEndCol);
  const rawEnd = Math.max(selStartCol, selEndCol);
  const delStart = Math.max(promptStart, rawStart);
  const delEnd = Math.min(lineEnd, rawEnd);
  if (delEnd <= delStart) return null;

  const moveSteps = charStepCount(rawLine, cur, delEnd);
  const moveSeq = delEnd === cur ? '' : arrowSeq(delEnd > cur ? 'right' : 'left', moveSteps, appCursorKeys);
  const delSteps = charStepCount(rawLine, delStart, delEnd);
  if (delSteps <= 0) return null;
  return moveSeq + '\x7f'.repeat(delSteps) + String(replacement || '');
}

// xterm.js Terminal örneğinde tıklanan (absRow, col) hücresine imleç taşıma dizisi üretir
export function computeTerminalClickMove(terminal, absRow, clickedCol) {
  const ctx = resolveActivePromptContext(terminal, absRow);
  if (!ctx) return '';
  const appKeys = Boolean(terminal.modes?.applicationCursorKeysMode);
  const minCol = absRow === ctx.topRow ? ctx.promptStart : 0;
  const maxCol = absRow === ctx.bottomRow ? ctx.bottomEnd : ctx.cols;
  const targetCol = Math.max(minCol, Math.min(maxCol, clickedCol));

  if (absRow === ctx.cursorRow && targetCol === ctx.cursorCol) return '';
  const forward = absRow > ctx.cursorRow || (absRow === ctx.cursorRow && targetCol > ctx.cursorCol);
  const steps = countStepsAcrossRows(ctx.buf, ctx.cols, ctx.cursorRow, ctx.cursorCol, absRow, targetCol);
  return arrowSeq(forward ? 'right' : 'left', steps, appKeys);
}

// xterm.js Terminal örneğinde aktif prompt satırındaki fare seçimini silme/değiştirme dizisi üretir
export function computeTerminalSelectionEdit(terminal, selPos, replacement = '') {
  if (!terminal || !selPos?.start || !selPos?.end) return null;
  // Başlangıç ve bitişi sırala (sY, sX) <= (eY, eX)
  let sY = selPos.start.y;
  let sX = selPos.start.x;
  let eY = selPos.end.y;
  let eX = selPos.end.x;
  if (sY > eY || (sY === eY && sX > eX)) {
    [sY, sX, eY, eX] = [eY, eX, sY, sX];
  }

  const ctx = resolveActivePromptContext(terminal, sY);
  if (!ctx) return null;
  // Seçimin tamamı aktif mantıksal komut satırının içinde olmalı (geçmiş çıktıları etkileme)
  if (sY < ctx.topRow || eY > ctx.bottomRow) return null;

  const minStart = sY === ctx.topRow ? ctx.promptStart : 0;
  const maxStart = sY === ctx.bottomRow ? ctx.bottomEnd : ctx.cols;
  const minEnd = eY === ctx.topRow ? ctx.promptStart : 0;
  const maxEnd = eY === ctx.bottomRow ? ctx.bottomEnd : ctx.cols;

  const delStartCol = Math.max(minStart, Math.min(maxStart, sX));
  const delEndCol = Math.max(minEnd, Math.min(maxEnd, eX));
  if (sY === eY && delEndCol <= delStartCol) return null;

  const delSteps = countStepsAcrossRows(ctx.buf, ctx.cols, sY, delStartCol, eY, delEndCol);
  if (delSteps <= 0) return null;

  const appKeys = Boolean(terminal.modes?.applicationCursorKeysMode);
  const moveForward = eY > ctx.cursorRow || (eY === ctx.cursorRow && delEndCol > ctx.cursorCol);
  const moveSteps = countStepsAcrossRows(ctx.buf, ctx.cols, ctx.cursorRow, ctx.cursorCol, eY, delEndCol);
  const moveSeq = moveSteps > 0 ? arrowSeq(moveForward ? 'right' : 'left', moveSteps, appKeys) : '';

  return moveSeq + '\x7f'.repeat(delSteps) + String(replacement || '');
}

// Fare olayının xterm hücresindeki (absRow, col) karşılığını hesaplar
export function mouseEventToTerminalCell(terminal, host, ev) {
  const screen = host?.querySelector('.xterm-screen') || terminal?.element?.querySelector('.xterm-screen');
  if (!screen) return null;
  const rect = screen.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const relX = ev.clientX - rect.left;
  const relY = ev.clientY - rect.top;
  if (relX < -4 || relY < 0 || relX > rect.width + 24 || relY > rect.height) return null;

  const dim = terminal._core?._renderService?.dimensions?.css?.cell;
  const cellW = dim?.width > 1 ? dim.width : (rect.width / Math.max(1, terminal.cols));
  const cellH = dim?.height > 1 ? dim.height : (rect.height / Math.max(1, terminal.rows));
  if (!cellW || !cellH) return null;

  // Yatayda en yakın karakter sınırına yuvarla (harfin sağ yarısına tıklayınca sonrasına konumlan)
  const col = Math.max(0, Math.min(terminal.cols, Math.round(relX / cellW)));
  const viewRow = Math.max(0, Math.min(terminal.rows - 1, Math.floor(relY / cellH)));
  const buf = terminal.buffer?.active;
  if (!buf) return null;
  return { col, viewRow, absRow: buf.viewportY + viewRow };
}

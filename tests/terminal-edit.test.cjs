const test = require('node:test');
const assert = require('node:assert/strict');

function fakeBuffer(lines, { cursorX = 0, cursorY = 0, baseY = 0, viewportY = 0, cols = 80, rows = 24, appKeys = false } = {}) {
  const bufLines = lines.map(entry => {
    const text = typeof entry === 'string' ? entry : entry.text;
    const isWrapped = typeof entry === 'object' && Boolean(entry.isWrapped);
    const inverseCols = new Set((typeof entry === 'object' && entry.inverseCols) || []);
    const padded = text.padEnd(cols, ' ');
    return {
      isWrapped,
      length: cols,
      translateToString(trimRight = false, startCol = 0, endCol = cols) {
        const sub = padded.slice(startCol, endCol);
        return trimRight ? sub.replace(/\s+$/, '') : sub;
      },
      getCell(x) {
        const ch = padded[x] || ' ';
        return {
          getWidth: () => 1,
          getChars: () => ch,
          isInverse: () => (inverseCols.has(x) ? 1 : 0)
        };
      }
    };
  });
  return {
    cols,
    rows,
    modes: { applicationCursorKeysMode: appKeys, mouseTrackingMode: 'none' },
    buffer: {
      active: {
        baseY,
        viewportY,
        cursorX,
        cursorY,
        length: bufLines.length,
        getLine: y => bufLines[y]
      }
    }
  };
}

test('terminal-edit: prompt önek algılama (Claude Code, PowerShell, CMD, Bash, REPL)', async () => {
  const { promptStartColOf, editableEndColOf } = await import('../ui/terminal-edit.js');

  assert.equal(promptStartColOf('❯ asdadasdadasda'), 2);
  assert.equal(promptStartColOf('❯ '), 2);
  assert.equal(promptStartColOf('› merhaba'), 2);
  assert.equal(promptStartColOf('> test'), 2);
  assert.equal(promptStartColOf('PS C:\\proj> echo a > b'), 12);
  assert.equal(promptStartColOf('PS C:\\proj> '), 12);
  assert.equal(promptStartColOf('C:\\Users\\Avsta>dir'), 15);
  assert.equal(promptStartColOf('user@dev:~/app$ ls -la'), 16);
  assert.equal(promptStartColOf('>>> 2 + 2'), 4);
  assert.equal(promptStartColOf('│ ❯ kutulu metin     │'), 4);
  assert.equal(editableEndColOf('│ ❯ kutulu metin     │', 16), 16);
  assert.equal(editableEndColOf('❯ merhaba      ', 5), 9);
  assert.equal(editableEndColOf('❯ merhaba   ', 11), 11);
});

test('terminal-edit: kelime sağına veya içine tıklayınca imleç doğru yere taşınır', async () => {
  const { computeClickMoveSequence } = await import('../ui/terminal-edit.js');

  // İmleç kelimenin ortasında (col 5), kullanıcı kelimenin sağındaki boşluğa (col 25) tıklıyor
  assert.equal(
    computeClickMoveSequence({ rawLine: '❯ merhaba', cursorX: 5, targetCol: 25 }),
    '\x1b[C\x1b[C\x1b[C\x1b[C'
  );

  // İmleç kelimenin sonunda (col 9), kullanıcı 'h' harfine (col 5) tıklıyor
  assert.equal(
    computeClickMoveSequence({ rawLine: '❯ merhaba', cursorX: 9, targetCol: 5 }),
    '\x1b[D\x1b[D\x1b[D\x1b[D'
  );

  // Kullanıcı prompt sembolüne (col 0) tıklarsa imleç yalnızca girdi başlangıcına (col 2) gider
  assert.equal(
    computeClickMoveSequence({ rawLine: '❯ merhaba', cursorX: 9, targetCol: 0 }),
    '\x1b[D'.repeat(7)
  );

  // Application cursor keys modu aktifse \x1bOC / \x1bOD üretir
  assert.equal(
    computeClickMoveSequence({ rawLine: '❯ merhaba', cursorX: 5, targetCol: 20, appCursorKeys: true }),
    '\x1bOC'.repeat(4)
  );
});

test('terminal-edit: fare ile seçilen metni Backspace/Delete ile silme ve üzerine yazma', async () => {
  const { computeSelectionEditSequence } = await import('../ui/terminal-edit.js');

  // Kullanıcının ekran görüntüsündeki senaryo: "❯ asdadasdadasda" seçili (sağ boşluğa taşmış)
  assert.equal(
    computeSelectionEditSequence({
      rawLine: '❯ asdadasdadasda        ',
      cursorX: 16,
      selStartCol: 2,
      selEndCol: 23
    }),
    '\x7f'.repeat(14)
  );

  // Seçim prompt sembolünü de kapsasa bile yalnızca yazılan kısmı siler
  assert.equal(
    computeSelectionEditSequence({
      rawLine: '❯ asdadasdadasda',
      cursorX: 16,
      selStartCol: 0,
      selEndCol: 16
    }),
    '\x7f'.repeat(14)
  );

  // Ortadaki bir kelimeyi seçip silme: imleç önce seçimin sonuna gelir, sonra o kadar Backspace atar
  assert.equal(
    computeSelectionEditSequence({
      rawLine: '❯ merhaba dünya',
      cursorX: 15,
      selStartCol: 2,
      selEndCol: 9
    }),
    '\x1b[D'.repeat(6) + '\x7f'.repeat(7)
  );

  // Seçili metnin üstüne yeni harf yazma (replace)
  assert.equal(
    computeSelectionEditSequence({
      rawLine: '❯ asdadasdadasda',
      cursorX: 16,
      selStartCol: 2,
      selEndCol: 16,
      replacement: 'x'
    }),
    '\x7f'.repeat(14) + 'x'
  );

  // Yalnızca sağdaki boş alanı seçtiyse müdahale etme (null)
  assert.equal(
    computeSelectionEditSequence({
      rawLine: '❯ merhaba       ',
      cursorX: 9,
      selStartCol: 10,
      selEndCol: 15
    }),
    null
  );
});

test('terminal-edit: xterm buffer üzerinde sarılmış satır ve TUI sahte ters-video imleç desteği', async () => {
  const { computeTerminalClickMove, computeTerminalSelectionEdit } = await import('../ui/terminal-edit.js');

  // 1) Claude Code / Ink: VT imleci alt durum satırında, prompt satırında tek ters-video hücre var
  const tuiTerm = fakeBuffer([
    '────────────────────────',
    { text: '❯ asdadasdadasda', inverseCols: [16] },
    '────────────────────────',
    '▸ bypass permissions on'
  ], { cursorX: 0, cursorY: 3, baseY: 0, viewportY: 0, cols: 40, rows: 10 });

  // Kelimenin soluna tıkla (col 5) -> 11 kez sola git
  assert.equal(computeTerminalClickMove(tuiTerm, 1, 5), '\x1b[D'.repeat(11));
  // Seçimi sil (col 2..22) -> 14 kez Backspace
  assert.equal(
    computeTerminalSelectionEdit(tuiTerm, { start: { x: 2, y: 1 }, end: { x: 22, y: 1 } }),
    '\x7f'.repeat(14)
  );
  // Geçmiş / durum satırındaki seçime dokunma
  assert.equal(
    computeTerminalSelectionEdit(tuiTerm, { start: { x: 0, y: 3 }, end: { x: 10, y: 3 } }),
    null
  );

  // 2) PowerShell sarılmış 2 satırlık komut
  const wrappedTerm = fakeBuffer([
    { text: 'PS C:\\> 123456789012', isWrapped: false },
    { text: 'abcdef', isWrapped: true }
  ], { cursorX: 6, cursorY: 1, baseY: 0, viewportY: 0, cols: 20, rows: 10 });

  // İlk satırda col 8'e tıkla ('1') -> 6 + (20 - 8) = 18 kez sola git
  assert.equal(computeTerminalClickMove(wrappedTerm, 0, 8), '\x1b[D'.repeat(18));
  // İkinci satırda 'abcdef' sağındaki boşluğa (col 18) tıkla -> zaten col 6'da, hareket yok
  assert.equal(computeTerminalClickMove(wrappedTerm, 1, 18), '');
  // İkinci satırdaki 'abcdef' metnini tamamen seçip sil
  assert.equal(
    computeTerminalSelectionEdit(wrappedTerm, { start: { x: 0, y: 1 }, end: { x: 12, y: 1 } }),
    '\x7f'.repeat(6)
  );
});

test('terminal-edit: program ekranında yapay tuş üretmez ve ölçeklenmiş fare koordinatını eşler', async () => {
  const { computeTerminalClickMove, computeTerminalSelectionEdit, mouseEventToTerminalCell } = await import('../ui/terminal-edit.js');
  const term = fakeBuffer(['PS C:\\> komut'], { cursorX: 13, cursorY: 0, baseY: 0, viewportY: 0, cols: 20, rows: 10 });
  term.buffer.active.type = 'alternate';
  assert.equal(computeTerminalClickMove(term, 0, 9), '');
  assert.equal(computeTerminalSelectionEdit(term, { start: { x: 8, y: 0 }, end: { x: 12, y: 0 } }), null);
  const unknown = fakeBuffer(['Uygulama menüsü'], { cursorX: 14, cursorY: 0, baseY: 0, viewportY: 0, cols: 20, rows: 10 });
  assert.equal(computeTerminalClickMove(unknown, 0, 5), '');
  const screen = { getBoundingClientRect: () => ({ left: 10, top: 20, width: 240, height: 220 }) };
  const host = { querySelector: () => screen };
  term._core = { _renderService: { dimensions: { css: { cell: { width: 8, height: 16 } } } } };
  assert.deepEqual(mouseEventToTerminalCell(term, host, { clientX: 70, clientY: 87 }), { absRow: 3, viewRow: 3, col: 5 });
  assert.equal(mouseEventToTerminalCell(term, host, { clientX: 270, clientY: 87 }), null);
});

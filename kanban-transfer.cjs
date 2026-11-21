// Kanban Markdown kaydetme (Katman Office/Kanban Markdown Dosyaları · boşluk dolduran Görev N.md)
// + Warp Terminal, Claude Desktop ve Codex Masaüstü / CLI aktarım motoru.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

const MARKDOWN_SUBDIR = path.join('Katman Office', 'Kanban Markdown Dosyaları');
const TASK_MD_RE = /^(?:g[öo]rev)[\s_-]*(\d+)\.md$/i;
const MAX_DEEPLINK = 1900;

function markdownDir(project) {
  return path.join(path.resolve(project), MARKDOWN_SUBDIR);
}

// Klasördeki mevcut Görev N.md dosyalarına bakıp en küçük boş pozitif tam sayıyı döner (1, 2, 3...).
// Örneğin Görev 1.md silindiyse (2 ve 3 duruyorsa) sonraki yeni kart Görev 1.md olur.
function nextMarkdownNumber(dir) {
  const used = new Set();
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const m = TASK_MD_RE.exec(entry.name);
      if (m) {
        const n = Number(m[1]);
        if (Number.isInteger(n) && n >= 1) used.add(n);
      }
    }
  }
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

function insideProject(project, relOrAbs) {
  if (!relOrAbs || typeof relOrAbs !== 'string') return '';
  const root = path.resolve(project);
  const full = path.isAbsolute(relOrAbs) ? path.resolve(relOrAbs) : path.resolve(root, relOrAbs);
  const rel = path.relative(root, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return full;
}

function resolveMarkdownStatus(project, storedRelPath) {
  if (!project || !storedRelPath) return { exists: false, relPath: '', fullPath: '', fileName: '' };
  const full = insideProject(project, storedRelPath);
  if (!full || !fs.existsSync(full)) return { exists: false, relPath: '', fullPath: '', fileName: '' };
  const rel = path.relative(path.resolve(project), full).replace(/\\/g, '/');
  return { exists: true, relPath: rel, fullPath: full, fileName: path.basename(full) };
}

function buildMarkdownContent({ title = '', description = '', files = [], folders = [] }) {
  const body = String(description || '').trim() || String(title || '').trim() || 'Boş görev';
  const extras = [];
  if (Array.isArray(files) && files.length) {
    extras.push('## Ekler\n' + files.map(f => `- \`${f.name || path.basename(f.path || '')}\`${f.path ? ` (${f.path})` : ''}`).join('\n'));
  }
  if (Array.isArray(folders) && folders.length) {
    extras.push('## Seçili Klasörler\n' + folders.map(d => `- \`${d}\``).join('\n'));
  }
  return (extras.length ? `${body}\n\n---\n\n${extras.join('\n\n')}` : body) + '\n';
}

function saveTaskMarkdown(project, { title = '', description = '', files = [], folders = [], existingPath = '' } = {}) {
  const dir = markdownDir(project);
  fs.mkdirSync(dir, { recursive: true });
  const existing = resolveMarkdownStatus(project, existingPath);
  let fullPath, fileName, number, updated = false;
  if (existing.exists) {
    fullPath = existing.fullPath;
    fileName = existing.fileName;
    const m = TASK_MD_RE.exec(fileName);
    number = m ? Number(m[1]) : 0;
    updated = true;
  } else {
    number = nextMarkdownNumber(dir);
    fileName = `Görev ${number}.md`;
    fullPath = path.join(dir, fileName);
  }
  const content = buildMarkdownContent({ title, description, files, folders });
  fs.writeFileSync(fullPath, content, 'utf8');
  const relPath = path.relative(path.resolve(project), fullPath).replace(/\\/g, '/');
  return { path: fullPath, relPath, fileName, number, updated };
}

// ---------------------------------------------------------------------------
// Win32 pencere bulma / odaklama / yapıştırma / gönderme yardımcısı (PowerShell C#)
// ---------------------------------------------------------------------------
const WIN32_CS = String.raw`
using System;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class KatmanWinInfo {
  public int pid;
  public string handle;
  public string processName;
  public string title;
  public int x, y, width, height;
  public double scale;
}

public static class KatmanWinNative {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr x);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT rect);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);

  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort key, scan; public uint flags, time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mouse; [FieldOffset(0)] public KEYBDINPUT keyboard; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION data; }

  static INPUT Key(ushort vk, bool up) {
    var inp = new INPUT();
    inp.type = 1;
    inp.data.keyboard.key = vk;
    inp.data.keyboard.flags = up ? 2u : 0u;
    return inp;
  }

  public static void Chord(ushort vk, bool ctrl) {
    var list = new List<INPUT>();
    if (ctrl) list.Add(Key(17, false));
    list.Add(Key(vk, false));
    list.Add(Key(vk, true));
    if (ctrl) list.Add(Key(17, true));
    var arr = list.ToArray();
    if (SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) != (uint)arr.Length) {
      throw new Exception("SendInput başarısız.");
    }
  }

  public static KatmanWinInfo[] ListWindows(string[] names) {
    var found = new List<KatmanWinInfo>();
    var pidMap = new Dictionary<int, string>();
    foreach (var name in names) {
      try {
        foreach (var proc in Process.GetProcessesByName(name)) {
          pidMap[proc.Id] = proc.ProcessName;
          proc.Dispose();
        }
      } catch {}
    }
    if (pidMap.Count == 0) return found.ToArray();
    EnumWindows((h, p) => {
      try {
        if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        if (!pidMap.ContainsKey((int)pid)) return true;
        var cls = new StringBuilder(256); GetClassName(h, cls, 256);
        var clsStr = cls.ToString();
        if (clsStr == "Windows.UI.Core.CoreWindow" || clsStr == "ApplicationFrameWindow" || clsStr == "Shell_TrayWnd") {
          // Devam et ama boş başlıklı yardımcı pencereleri atla
        }
        var title = new StringBuilder(512); GetWindowText(h, title, 512);
        RECT rect; GetWindowRect(h, out rect);
        int w = rect.right - rect.left, hh = rect.bottom - rect.top;
        if (w < 120 || hh < 100) return true;
        uint dpi = GetDpiForWindow(h);
        found.Add(new KatmanWinInfo {
          pid = (int)pid,
          handle = h.ToInt64().ToString(),
          processName = pidMap[(int)pid],
          title = title.ToString(),
          x = rect.left, y = rect.top, width = w, height = hh,
          scale = dpi > 0 ? dpi / 96.0 : 1.0
        });
      } catch {}
      return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }

  public static bool FocusWindow(long handleVal) {
    IntPtr h = new IntPtr(handleVal);
    if (!IsWindow(h)) return false;
    if (IsIconic(h)) ShowWindowAsync(h, 9);
    IntPtr fg = GetForegroundWindow();
    uint fgPid; uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
    uint tPid; uint tTid = GetWindowThreadProcessId(h, out tPid);
    uint own = GetCurrentThreadId();
    try {
      if (fgTid != 0 && fgTid != own) AttachThreadInput(own, fgTid, true);
      if (tTid != 0 && tTid != own) AttachThreadInput(own, tTid, true);
      BringWindowToTop(h);
      SetForegroundWindow(h);
    } finally {
      if (tTid != 0 && tTid != own) AttachThreadInput(own, tTid, false);
      if (fgTid != 0 && fgTid != own) AttachThreadInput(own, fgTid, false);
    }
    System.Threading.Thread.Sleep(140);
    return GetForegroundWindow() == h || IsWindow(h);
  }

  public static void FocusAndDeliver(long handleVal, int tabDigit, bool newChatShortcut, bool doPaste, bool doSubmit, bool ctrlEnter) {
    if (!FocusWindow(handleVal)) throw new Exception("Hedef pencere odaklanamadı.");
    if (tabDigit >= 1 && tabDigit <= 9) {
      Chord((ushort)(48 + tabDigit), true);
      System.Threading.Thread.Sleep(240);
    }
    if (newChatShortcut) {
      Chord(78, true); // Ctrl+N
      System.Threading.Thread.Sleep(260);
    }
    if (doPaste) {
      Chord(86, true); // Ctrl+V
      System.Threading.Thread.Sleep(320);
    }
    if (doSubmit) {
      Chord(13, ctrlEnter); // Enter veya Ctrl+Enter
    }
  }
}
`;

function runPsWin32(command, timeout = 15000) {
  if (process.platform !== 'win32') return Promise.reject(Error('Bu özellik şu an Windows üzerinde desteklenir.'));
  const script = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Add-Type -TypeDefinition @'\n${WIN32_CS}\n'@; ${command}`;
  const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    execFile(
      psExe,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout, maxBuffer: 256 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(Error(String(stderr || err.message || 'Windows pencere işlemi başarısız.').trim().slice(0, 400)));
        else resolve(String(stdout || '').trim());
      }
    );
  });
}

async function listNativeWindows(processNames) {
  const arr = processNames.map(n => `'${String(n).replace(/'/g, '')}'`).join(',');
  const out = await runPsWin32(`$w=[KatmanWinNative]::ListWindows([string[]]@(${arr})); if($w.Length -eq 0){'[]'}else{ConvertTo-Json -InputObject $w -Compress}`);
  if (!out) return [];
  const parsed = JSON.parse(out);
  return Array.isArray(parsed) ? parsed : [parsed];
}

// ---------------------------------------------------------------------------
// Warp SQLite + Canlı Pencere/Sekme Eşleştirme
// ---------------------------------------------------------------------------
function warpSqlitePath() {
  return path.join(process.env.LOCALAPPDATA || '', 'warp', 'Warp', 'data', 'warp.sqlite');
}

function readWarpState(file = warpSqlitePath()) {
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=250; BEGIN');
    const cols = new Set(db.prepare('PRAGMA table_info(windows)').all().map(r => r.name));
    const geom = ['origin_x', 'origin_y', 'window_width', 'window_height'].filter(c => cols.has(c));
    const windows = db.prepare(`SELECT id, active_tab_index${geom.length ? ',' + geom.join(',') : ''} FROM windows ORDER BY id LIMIT 16`).all();
    const tabs = db.prepare("SELECT id, window_id, COALESCE(custom_title,'') AS title FROM tabs ORDER BY id LIMIT 128").all();
    const panes = db.prepare("SELECT p.id, n.tab_id, hex(p.uuid) AS uuid, COALESCE(p.cwd,'') AS cwd, COALESCE(l.custom_vertical_tabs_title,'') AS title, l.is_focused AS focused FROM terminal_panes p JOIN pane_nodes n ON n.id=p.id JOIN pane_leaves l ON l.pane_node_id=p.id AND l.kind='terminal' ORDER BY p.id LIMIT 512").all();
    return { windows, tabs, panes };
  } finally {
    db.close();
  }
}

function matchWarpFrames(nativeWins, state) {
  const map = new Map();
  if (!nativeWins.length || !state?.windows?.length) return map;
  if (nativeWins.length === 1 && state.windows.length === 1) {
    map.set(state.windows[0].id, nativeWins[0]);
    return map;
  }
  const unused = [...nativeWins];
  for (const w of state.windows) {
    let bestIdx = -1, bestScore = Infinity;
    for (let i = 0; i < unused.length; i++) {
      const f = unused[i], sc = f.scale || 1;
      const sx = Number(w.origin_x || 0) * sc, sy = Number(w.origin_y || 0) * sc;
      const sw = Number(w.window_width || 0) * sc, sh = Number(w.window_height || 0) * sc;
      const dist = Math.abs(f.x - sx) + Math.abs(f.y - sy) + Math.abs(f.width - sw) + Math.abs(f.height - sh);
      if (dist < bestScore) { bestScore = dist; bestIdx = i; }
    }
    if (bestIdx >= 0) {
      map.set(w.id, unused.splice(bestIdx, 1)[0]);
    }
  }
  return map;
}

const warpTargetCache = new Map();

async function listWarpTargets(projectDir = '') {
  const warpInstalled = fs.existsSync('C:\\Program Files\\Warp\\warp.exe') || fs.existsSync(warpSqlitePath());
  let native = [];
  try { native = await listNativeWindows(['warp']); } catch {}
  warpTargetCache.clear();
  const normProj = String(projectDir || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

  if (!native.length) {
    return {
      installed: warpInstalled,
      running: false,
      targets: [],
      message: warpInstalled
        ? 'Açık Warp penceresi yok. "Yeni Warp sekmesi aç" ile doğrudan proje klasöründe başlatabilirsin.'
        : 'Warp kurulu görünmüyor.'
    };
  }

  let state = null;
  try { state = readWarpState(); } catch {}
  const targets = [];

  if (state?.windows?.length) {
    const frames = matchWarpFrames(native, state);
    state.windows.forEach((win, wIdx) => {
      const frame = frames.get(win.id) || native[wIdx] || native[0];
      if (!frame) return;
      const tabs = state.tabs.filter(t => t.window_id === win.id);
      tabs.forEach((tab, tIdx) => {
        const tabPanes = state.panes.filter(p => p.tab_id === tab.id);
        const pane = tabPanes.find(p => p.focused) || tabPanes[0];
        const cwd = pane?.cwd || '';
        const title = tab.title || pane?.title || (cwd ? path.basename(cwd) : '') || frame.title || `Sekme ${tIdx + 1}`;
        const digit = tIdx < 8 ? tIdx + 1 : (tIdx === tabs.length - 1 ? 9 : 0);
        const active = win.active_tab_index === tIdx;
        const id = crypto.createHash('sha1').update(`${frame.handle}:${win.id}:${tab.id}`).digest('hex');
        const matchesProject = Boolean(normProj && cwd && cwd.replace(/\\/g, '/').toLowerCase().startsWith(normProj));
        const item = {
          id,
          windowLabel: `Warp ${wIdx + 1}`,
          title: String(title).slice(0, 140),
          cwd,
          tabIndex: tIdx + 1,
          active,
          matchesProject,
          available: digit > 0 || active
        };
        warpTargetCache.set(id, { ...item, handle: frame.handle, digit: active ? 0 : digit });
        targets.push(item);
      });
    });
  }

  if (!targets.length) {
    native.forEach((frame, i) => {
      const id = crypto.createHash('sha1').update(`win:${frame.handle}`).digest('hex');
      const item = {
        id,
        windowLabel: `Warp ${i + 1}`,
        title: frame.title || `Warp Penceresi ${i + 1}`,
        cwd: '',
        tabIndex: 1,
        active: true,
        matchesProject: false,
        available: true
      };
      warpTargetCache.set(id, { ...item, handle: frame.handle, digit: 0 });
      targets.push(item);
    });
  }

  return {
    installed: true,
    running: true,
    targets,
    message: `${targets.length} Warp hedefi hazır.`
  };
}

// ---------------------------------------------------------------------------
// Dış Uygulama (Claude Desktop & Codex Desktop) Algılama + Güvenilir Gönderim
// ---------------------------------------------------------------------------
async function detectDesktopApps() {
  if (process.platform !== 'win32') return { claude: { available: false }, codex: { available: false }, warp: { available: false } };
  const ps = `
    $out = @{
      warp = @{ installed = (Test-Path 'C:\\Program Files\\Warp\\warp.exe') -or (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\warp'); running = @(Get-Process -Name 'warp' -ErrorAction SilentlyContinue).Count -gt 0 }
      claude = @{ installed = $false; appId = ''; running = @(Get-Process -Name 'Claude' -ErrorAction SilentlyContinue).Count -gt 0; protocol = (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\claude') -or (Test-Path 'Registry::HKEY_CLASSES_ROOT\\claude') }
      codex = @{ installed = $false; appId = ''; running = $false; protocol = (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\codex') -or (Test-Path 'Registry::HKEY_CLASSES_ROOT\\codex') }
    }
    $cPkg = Get-AppxPackage -Name 'Claude' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cPkg) { $out.claude.installed = $true; $out.claude.appId = "$($cPkg.PackageFamilyName)!Claude" }
    elseif ($out.claude.protocol) { $out.claude.installed = $true }
    $xPkg = Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($xPkg) { $out.codex.installed = $true; $out.codex.appId = "$($xPkg.PackageFamilyName)!App" }
    elseif ($out.codex.protocol) { $out.codex.installed = $true }
    $xProcs = Get-Process -Name 'ChatGPT','Codex' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
    if ($xProcs) { $out.codex.running = $true }
    ConvertTo-Json -InputObject $out -Compress -Depth 4
  `;
  try {
    const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await execFileAsync(psExe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 10000 });
    return JSON.parse(String(stdout || '{}').trim());
  } catch {
    return { warp: { installed: false }, claude: { installed: false }, codex: { installed: false } };
  }
}

function buildDeliveryPayload({ title = '', description = '', files = [], folders = [], markdownPath = '', projectDir = '' }) {
  const text = String(description || '').trim() || String(title || '').trim();
  const notes = [];
  if (markdownPath) notes.push(`Görev Markdown dosyası: ${markdownPath}`);
  if (Array.isArray(files) && files.length) {
    notes.push('Ekli dosyalar:\n' + files.map(f => `- ${f.path || f.name}`).join('\n'));
  }
  if (Array.isArray(folders) && folders.length) {
    notes.push('Seçili klasörler: ' + folders.join(', '));
  }
  if (!notes.length) return text;
  return `${text}\n\n${notes.join('\n')}`;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitForWindow(processNames, timeoutMs = 8000, titleHint = '') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const wins = await listNativeWindows(processNames);
      if (wins.length) {
        if (titleHint) {
          const hit = wins.find(w => w.title.toLowerCase().includes(titleHint.toLowerCase()));
          if (hit) return hit;
        }
        return wins[0];
      }
    } catch {}
    await sleep(320);
  }
  return null;
}

async function sendToWarp({ targetId = '', openNew = false, text = '', files = [], folders = [], markdownPath = '', projectDir = '', submit = false, submitKey = 'enter', writeClipboard, openExternal }) {
  const payload = buildDeliveryPayload({ description: text, files, folders, markdownPath, projectDir });
  if (!payload.trim()) throw Error('Gönderilecek görev metni boş.');

  let handle = '', digit = 0, targetTitle = 'Warp';
  if (openNew || !targetId) {
    const url = projectDir ? `warp://action/new_tab?path=${encodeURIComponent(projectDir)}` : 'warp://action/new_tab';
    await openExternal(url);
    await sleep(900);
    const win = await waitForWindow(['warp'], 7000);
    if (!win) {
      writeClipboard(payload);
      return { ok: true, pasted: false, submitted: false, targetTitle: 'Warp', message: 'Warp açıldı ve görev metni panoya kopyalandı (Ctrl+V ile yapıştırabilirsin).' };
    }
    handle = win.handle;
    targetTitle = win.title || 'Warp (Yeni sekme)';
  } else {
    if (!warpTargetCache.has(targetId)) await listWarpTargets(projectDir);
    const picked = warpTargetCache.get(targetId);
    if (!picked) throw Error('Seçilen Warp sekmesi artık bulunamadı. Listeyi yenileyip tekrar seç.');
    handle = picked.handle;
    digit = picked.digit || 0;
    targetTitle = `${picked.windowLabel} · ${picked.title}`;
  }

  writeClipboard(payload);
  await sleep(80);
  const ctrlEnter = submitKey === 'ctrl-enter';
  await runPsWin32(`[KatmanWinNative]::FocusAndDeliver(${handle}, ${digit}, $false, $true, $${submit ? 'true' : 'false'}, $${ctrlEnter ? 'true' : 'false'})`);
  return {
    ok: true,
    pasted: true,
    submitted: Boolean(submit),
    targetTitle,
    message: submit
      ? `Görev "${targetTitle}" sekmesine yapıştırıldı ve başlatıldı.`
      : `Görev "${targetTitle}" sekmesine yapıştırıldı (Enter'a basılmadı).`
  };
}

async function launchAppViaShell(appId, fallbackUrl, openExternal) {
  if (appId) {
    try {
      const child = spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
      return true;
    } catch {}
  }
  if (fallbackUrl) {
    await openExternal(fallbackUrl);
    return true;
  }
  return false;
}

async function sendToDesktopApp({ app, mode = 'paste', text = '', title = '', files = [], folders = [], markdownPath = '', projectDir = '', newChat = false, submit = false, writeClipboard, openExternal }) {
  if (!['claude', 'codex'].includes(app)) throw Error('Geçersiz hedef uygulama.');
  const payload = buildDeliveryPayload({ title, description: text, files, folders, markdownPath, projectDir });
  if (!payload.trim()) throw Error('Gönderilecek görev metni boş.');

  // Her koşulda tam metni panoya al — hiçbir zaman veri kaybı olmaz!
  writeClipboard(payload);

  const info = await detectDesktopApps();
  const appMeta = info[app] || {};
  const label = app === 'claude' ? 'Claude Desktop' : 'Codex';

  // Derin bağlantı modu (kısa metinlerde veya özellikle seçildiğinde)
  if (mode === 'deeplink') {
    const base = app === 'claude' ? 'claude://claude.ai/new' : 'codex://threads/new';
    const url = new URL(base);
    if (payload.length <= MAX_DEEPLINK && (!files || !files.length)) {
      url.searchParams.set(app === 'claude' ? 'q' : 'prompt', payload);
    } else if (markdownPath) {
      url.searchParams.set(app === 'claude' ? 'q' : 'prompt', `Görevin tamamı "${markdownPath}" dosyasında. Önce bu dosyayı okuyup görevi uygula.`);
    } else {
      url.searchParams.set(app === 'claude' ? 'q' : 'prompt', payload.slice(0, 1400));
    }
    if (app === 'codex' && projectDir) url.searchParams.set('path', projectDir);
    await openExternal(url.toString());
    return {
      ok: true,
      pasted: false,
      submitted: false,
      targetTitle: label,
      message: `${label} derin bağlantıyla açıldı; tam metin ayrıca panoya kopyalandı.`
    };
  }

  // Varsayılan ve en güvenilir mod: Uygulamayı odakla / aç + doğrudan Win32 Ctrl+V ile yapıştır (+ isteğe bağlı Enter)!
  const procNames = app === 'claude' ? ['Claude'] : ['ChatGPT', 'Codex'];
  let win = (await listNativeWindows(procNames).catch(() => []))[0] || null;
  const wasRunning = Boolean(win);

  if (!win) {
    if (!appMeta.installed && !appMeta.protocol) {
      throw Error(`${label} bu bilgisayarda kurulu görünmüyor. Görev metni panoya kopyalandı.`);
    }
    const fallbackUrl = app === 'claude' ? 'claude://claude.ai/new' : (projectDir ? `codex://threads/new?path=${encodeURIComponent(projectDir)}` : 'codex://threads/new');
    await launchAppViaShell(appMeta.appId, fallbackUrl, openExternal);
    win = await waitForWindow(procNames, 10000);
    if (!win) {
      return {
        ok: true,
        pasted: false,
        submitted: false,
        targetTitle: label,
        message: `${label} başlatıldı ve görev metni panoya kopyalandı. Pencere açılınca Ctrl+V ile yapıştırabilirsin.`
      };
    }
    // Yeni açılan Electron uygulamasının girdi kutusunun hazırlanması için kısa bekleme
    await sleep(1400);
  }

  // Panoyu tekrar güvenceye al ve odaklayıp yapıştır
  writeClipboard(payload);
  await sleep(80);
  const triggerNew = Boolean(newChat && wasRunning);
  await runPsWin32(`[KatmanWinNative]::FocusAndDeliver(${win.handle}, 0, $${triggerNew ? 'true' : 'false'}, $true, $${submit ? 'true' : 'false'}, $false)`);
  return {
    ok: true,
    pasted: true,
    submitted: Boolean(submit),
    targetTitle: win.title || label,
    message: submit
      ? `Görev ${label} penceresine yapıştırıldı ve gönderildi.`
      : `Görev ${label} penceresine yapıştırıldı (kontrol edip Enter'a basabilirsin).`
  };
}

module.exports = {
  MARKDOWN_SUBDIR,
  markdownDir,
  nextMarkdownNumber,
  resolveMarkdownStatus,
  buildMarkdownContent,
  saveTaskMarkdown,
  listWarpTargets,
  detectDesktopApps,
  buildDeliveryPayload,
  sendToWarp,
  sendToDesktopApp
};

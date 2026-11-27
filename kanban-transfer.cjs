// Kanban Markdown kaydetme (Katman Office/Kanban Markdown Dosyaları · boşluk dolduran Görev N.md)
// + Warp Terminal, Antigravity, Claude Desktop ve Codex Masaüstü / CLI aktarım motoru.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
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

function deleteTaskMarkdown(project, storedRelPath) {
  const dir = path.resolve(markdownDir(project));
  const st = resolveMarkdownStatus(project, storedRelPath);
  if (!st.exists) return { deleted: false, existed: false, fileName: '' };
  const full = path.resolve(st.fullPath);
  const relToDir = path.relative(dir, full);
  if (!relToDir || relToDir.startsWith('..') || path.isAbsolute(relToDir) || !/\.md$/i.test(full)) {
    throw Error('Yalnızca Kanban Markdown klasöründeki .md dosyaları buradan silinebilir.');
  }
  fs.unlinkSync(full);
  return { deleted: true, existed: true, fileName: st.fileName, relPath: st.relPath };
}

// ---------------------------------------------------------------------------
// Win32 pencere bulma / odaklama / atomik PNG+DIB pano / yapıştırma yardımcısı
// ---------------------------------------------------------------------------
const WIN32_CS = String.raw`
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Windows.Media.Imaging;

public class KatmanWinInfo {
  public int pid;
  public string handle;
  public string processName;
  public string className;
  public string title;
  public int x, y, width, height;
  public double scale;
  public bool iconic;
  public bool visible;
}

public static class KatmanWinNative {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr x);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct WINDOWPLACEMENT {
    public int length; public int flags; public int showCmd;
    public POINT ptMinPosition; public POINT ptMaxPosition; public RECT rcNormalPosition;
  }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT rect);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT lpwndpl);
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
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);

  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort key, scan; public uint flags, time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mouse; [FieldOffset(0)] public KEYBDINPUT keyboard; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION data; }

  static void SendKey(ushort vk, bool up) {
    var inp = new INPUT();
    inp.type = 1;
    inp.data.keyboard.key = vk;
    inp.data.keyboard.scan = (ushort)MapVirtualKey(vk, 0);
    inp.data.keyboard.flags = up ? 2u : 0u;
    var arr = new INPUT[] { inp };
    if (SendInput(1u, arr, Marshal.SizeOf(typeof(INPUT))) != 1u) {
      throw new Exception("SendInput başarısız.");
    }
  }

  public static void ChordEx(ushort vk, bool ctrl, bool shift, bool alt) {
    if (ctrl) { SendKey(17, false); System.Threading.Thread.Sleep(25); }
    if (shift) { SendKey(16, false); System.Threading.Thread.Sleep(20); }
    if (alt) { SendKey(18, false); System.Threading.Thread.Sleep(20); }
    SendKey(vk, false);
    System.Threading.Thread.Sleep(40);
    SendKey(vk, true);
    System.Threading.Thread.Sleep(25);
    if (alt) { SendKey(18, true); System.Threading.Thread.Sleep(15); }
    if (shift) { SendKey(16, true); System.Threading.Thread.Sleep(15); }
    if (ctrl) { SendKey(17, true); System.Threading.Thread.Sleep(20); }
  }

  public static void Chord(ushort vk, bool ctrl) {
    ChordEx(vk, ctrl, false, false);
  }

  static Bitmap LoadAnyBitmap(string filePath) {
    try {
      using (var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
      using (var raw = Image.FromStream(fs, false, true)) {
        var bmp = new Bitmap(raw.Width, raw.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp)) {
          g.DrawImage(raw, 0, 0, raw.Width, raw.Height);
        }
        return bmp;
      }
    } catch {
      // WebP, AVIF, HEIF ve diğer modern formatlar için Windows WIC (PresentationCore) çözücüsü
      using (var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
        var decoder = BitmapDecoder.Create(fs, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
        var frame = decoder.Frames[0];
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(frame));
        using (var ms = new MemoryStream()) {
          encoder.Save(ms);
          ms.Position = 0;
          using (var raw = Image.FromStream(ms)) {
            var bmp = new Bitmap(raw.Width, raw.Height, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(bmp)) {
              g.DrawImage(raw, 0, 0, raw.Width, raw.Height);
            }
            return bmp;
          }
        }
      }
    }
  }

  // Panoya hem PNG akışı hem de CF_BITMAP/CF_DIB yazar; metin veya dosya yolu (CF_HDROP) koymaz.
  public static bool SetImageFromFile(string filePath) {
    if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath)) return false;
    using (var bmp = LoadAnyBitmap(filePath)) {
      var pngStream = new MemoryStream();
      bmp.Save(pngStream, ImageFormat.Png);
      pngStream.Position = 0;
      var dataObj = new DataObject();
      dataObj.SetData("PNG", false, pngStream);
      dataObj.SetImage(bmp);
      Clipboard.SetDataObject(dataObj, true, 15, 45);
      return true;
    }
  }

  public static void SetTextSafe(string text) {
    var dataObj = new DataObject();
    dataObj.SetData(DataFormats.UnicodeText, true, text);
    dataObj.SetData(DataFormats.Text, true, text);
    Clipboard.SetDataObject(dataObj, true, 15, 45);
  }

  static bool IsHelperClass(string cls) {
    if (string.IsNullOrEmpty(cls)) return false;
    return cls.IndexOf("Winit Thread Event Target", StringComparison.OrdinalIgnoreCase) >= 0
      || cls == "IME" || cls == "MSCTFIME UI" || cls == "Shell_TrayWnd" || cls == "tooltips_class32";
  }

  static RECT BestRect(IntPtr h, bool iconic) {
    RECT rect;
    GetWindowRect(h, out rect);
    if (iconic || (rect.right - rect.left) < 120 || (rect.bottom - rect.top) < 80) {
      var wp = new WINDOWPLACEMENT();
      wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
      if (GetWindowPlacement(h, ref wp)) {
        int nw = wp.rcNormalPosition.right - wp.rcNormalPosition.left;
        int nh = wp.rcNormalPosition.bottom - wp.rcNormalPosition.top;
        if (nw >= 120 && nh >= 80) return wp.rcNormalPosition;
      }
    }
    return rect;
  }

  public static KatmanWinInfo[] ListWindows(string[] names) {
    var found = new List<KatmanWinInfo>();
    var hiddenFallback = new List<KatmanWinInfo>();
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
        if (GetWindow(h, 4) != IntPtr.Zero) return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        if (!pidMap.ContainsKey((int)pid)) return true;
        var cls = new StringBuilder(256); GetClassName(h, cls, 256);
        var clsStr = cls.ToString();
        if (IsHelperClass(clsStr)) return true;
        bool vis = IsWindowVisible(h);
        bool icon = IsIconic(h);
        var title = new StringBuilder(512); GetWindowText(h, title, 512);
        RECT rect = BestRect(h, icon);
        int w = rect.right - rect.left, hh = rect.bottom - rect.top;
        uint dpi = GetDpiForWindow(h);
        var info = new KatmanWinInfo {
          pid = (int)pid,
          handle = h.ToInt64().ToString(),
          processName = pidMap[(int)pid],
          className = clsStr,
          title = title.ToString(),
          x = rect.left, y = rect.top, width = w, height = hh,
          scale = dpi > 0 ? dpi / 96.0 : 1.0,
          iconic = icon,
          visible = vis
        };
        if (vis) {
          if (!icon && (w < 120 || hh < 80)) return true;
          found.Add(info);
        } else if (w >= 200 && hh >= 120) {
          hiddenFallback.Add(info);
        }
      } catch {}
      return true;
    }, IntPtr.Zero);
    return (found.Count > 0 ? found : hiddenFallback).ToArray();
  }

  public static bool FocusWindow(long handleVal) {
    IntPtr h = new IntPtr(handleVal);
    if (!IsWindow(h)) return false;
    if (!IsWindowVisible(h)) {
      ShowWindowAsync(h, 5); // SW_SHOW
      System.Threading.Thread.Sleep(160);
    }
    if (IsIconic(h)) {
      ShowWindowAsync(h, 9); // SW_RESTORE
      System.Threading.Thread.Sleep(240);
    }
    for (int attempt = 0; attempt < 4; attempt++) {
      IntPtr fg = GetForegroundWindow();
      if (fg == h) break;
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
      System.Threading.Thread.Sleep(100);
    }
    System.Threading.Thread.Sleep(150);
    return GetForegroundWindow() == h || IsWindow(h);
  }

  // Antigravity açık sohbet giriş kutusu odakta değilse UI Automation ile kibarca odaklar.
  public static void TryFocusChatInput(long handleVal) {
    try {
      IntPtr h = new IntPtr(handleVal);
      uint winPid; GetWindowThreadProcessId(h, out winPid);
      var focused = AutomationElement.FocusedElement;
      if (focused != null && focused.Current.ProcessId == (int)winPid) {
        var ct = focused.Current.ControlType;
        var fName = (focused.Current.Name ?? "").ToLowerInvariant();
        if ((ct == ControlType.Edit || ct == ControlType.Document) &&
            (fName.Contains("ask") || fName.Contains("chat") || fName.Contains("mention") || fName.Contains("message") || fName.Contains("prompt") || fName.Contains("sohbet") || fName.Length == 0)) {
          return;
        }
      }
      var root = AutomationElement.FromHandle(h);
      if (root == null) return;
      var cond = new OrCondition(
        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document)
      );
      var all = root.FindAll(TreeScope.Descendants, cond);
      AutomationElement best = null;
      int bestScore = 0;
      for (int i = 0; i < all.Count && i < 160; i++) {
        var el = all[i];
        try {
          if (el.Current.IsOffscreen || !el.Current.IsEnabled || !el.Current.IsKeyboardFocusable) continue;
          string nm = ((el.Current.Name ?? "") + " " + (el.Current.HelpText ?? "") + " " + (el.Current.AutomationId ?? "")).ToLowerInvariant();
          int sc = 0;
          if (nm.Contains("ask anything") || nm.Contains("@ to mention")) sc = 100;
          else if (nm.Contains("chat") || nm.Contains("composer") || nm.Contains("prompt") || nm.Contains("sohbet")) sc = 70;
          else if (nm.Contains("message") || nm.Contains("reply") || nm.Contains("input")) sc = 40;
          if (sc > bestScore) { bestScore = sc; best = el; }
        } catch {}
      }
      if (best != null && bestScore >= 40) {
        best.SetFocus();
        System.Threading.Thread.Sleep(110);
      }
    } catch {}
  }

  public static void FocusAndDeliver(long handleVal, int tabDigit, bool newChatShortcut, bool doPaste, bool doSubmit, bool ctrlEnter) {
    if (!FocusWindow(handleVal)) throw new Exception("Hedef pencere odaklanamadı.");
    if (tabDigit >= 1 && tabDigit <= 9) {
      Chord((ushort)(48 + tabDigit), true);
      System.Threading.Thread.Sleep(260);
    }
    if (newChatShortcut) {
      Chord(78, true); // Ctrl+N
      System.Threading.Thread.Sleep(280);
    }
    if (doPaste) {
      Chord(86, true); // Ctrl+V
      System.Threading.Thread.Sleep(340);
    }
    if (doSubmit) {
      Chord(13, ctrlEnter); // Enter veya Ctrl+Enter
    }
  }

  // Tek STA oturumunda: pencereyi odaklar, her görseli gerçek PNG+Bitmap olarak Ctrl+V ile yapıştırır, sonra metni yapıştırır.
  public static int DeliverSequence(long handleVal, int tabDigit, int newChatMode, bool focusChatInput, string[] imagePaths, string textFilePath, bool doSubmit, bool ctrlEnter, int imageSettleMs) {
    if (!FocusWindow(handleVal)) throw new Exception("Hedef pencere odaklanamadı.");
    if (tabDigit >= 1 && tabDigit <= 9) {
      ChordEx((ushort)(48 + tabDigit), true, false, false);
      System.Threading.Thread.Sleep(260);
    }
    if (newChatMode == 1) {
      ChordEx(78, true, false, false); // Ctrl+N
      System.Threading.Thread.Sleep(380);
    } else if (newChatMode == 2) {
      ChordEx(76, true, true, false); // Ctrl+Shift+L (Antigravity yeni sohbet)
      System.Threading.Thread.Sleep(420);
    } else if (focusChatInput) {
      TryFocusChatInput(handleVal);
    }

    int pastedImages = 0;
    if (imagePaths != null) {
      foreach (var imgPath in imagePaths) {
        if (string.IsNullOrEmpty(imgPath) || !File.Exists(imgPath)) continue;
        if (!SetImageFromFile(imgPath)) {
          throw new Exception("Görsel panoya kopyalanamadı: " + Path.GetFileName(imgPath));
        }
        System.Threading.Thread.Sleep(150);
        ChordEx(86, true, false, false); // Ctrl+V
        pastedImages++;
        System.Threading.Thread.Sleep(Math.Max(450, imageSettleMs));
      }
    }

    if (!string.IsNullOrEmpty(textFilePath) && File.Exists(textFilePath)) {
      string text = File.ReadAllText(textFilePath, Encoding.UTF8);
      if (!string.IsNullOrWhiteSpace(text)) {
        SetTextSafe(text);
        System.Threading.Thread.Sleep(150);
        ChordEx(86, true, false, false); // Ctrl+V
        System.Threading.Thread.Sleep(260);
      }
    }

    if (doSubmit) {
      ChordEx(13, ctrlEnter, false, false);
    }
    return pastedImages;
  }
}
`;

function runPsWin32(command, timeout = 25000) {
  if (process.platform !== 'win32') return Promise.reject(Error('Bu özellik şu an Windows üzerinde desteklenir.'));
  const script = `$ProgressPreference='SilentlyContinue'\r\n$ErrorActionPreference='Stop'\r\n[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)\r\nAdd-Type -AssemblyName System.Windows.Forms,System.Drawing,PresentationCore,System.Xaml,UIAutomationClient,UIAutomationTypes\r\nAdd-Type -ReferencedAssemblies @('System.Windows.Forms','System.Drawing','PresentationCore','WindowsBase','System.Xaml','UIAutomationClient','UIAutomationTypes') -TypeDefinition @'\r\n${WIN32_CS}\r\n'@\r\n${command}\r\n`;
  const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const tmpPs1 = path.join(os.tmpdir(), `katman-win32-${crypto.randomUUID()}.ps1`);
  fs.writeFileSync(tmpPs1, '\uFEFF' + script, 'utf8');
  return new Promise((resolve, reject) => {
    execFile(
      psExe,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', tmpPs1],
      { windowsHide: true, timeout, maxBuffer: 512 * 1024 },
      (err, stdout, stderr) => {
        try { fs.unlinkSync(tmpPs1); } catch {}
        if (err) reject(Error(String(stderr || err.message || 'Windows pencere işlemi başarısız.').trim().slice(0, 400)));
        else resolve(String(stdout || '').replace(/^\uFEFF/, '').trim());
      }
    );
  });
}

function psSingleQuote(value) {
  return `'${String(value || '').replace(/'/g, "''")}'`;
}

async function writeImageToClipboardWin32(imagePath) {
  if (process.platform !== 'win32') return false;
  if (!imagePath || !fs.existsSync(imagePath)) return false;
  const out = await runPsWin32(`[KatmanWinNative]::SetImageFromFile(${psSingleQuote(imagePath)})`);
  return /^true$/i.test(out);
}

async function listNativeWindows(processNames) {
  const arr = processNames.map(n => `'${String(n).replace(/'/g, '')}'`).join(',');
  const out = await runPsWin32(`ConvertTo-Json -InputObject @([KatmanWinNative]::ListWindows([string[]]@(${arr}))) -Compress`);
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
    if (!unused.length) break;
    const tabs = (state.tabs || []).filter(t => t.window_id === w.id);
    const activeTab = tabs[w.active_tab_index];
    const activeTitles = [
      activeTab?.title,
      ...(state.panes || []).filter(p => p.tab_id === activeTab?.id && p.focused).map(p => p.title)
    ].filter(s => Boolean(s) && s.length >= 2);
    let bestIdx = 0, bestScore = Infinity;
    for (let i = 0; i < unused.length; i++) {
      const f = unused[i];
      const scales = [1, f.scale || 1];
      let geomDist = Infinity;
      for (const sc of scales) {
        const d =
          Math.abs(f.x / sc - Number(w.origin_x || 0)) +
          Math.abs(f.y / sc - Number(w.origin_y || 0)) +
          Math.abs(f.width / sc - Number(w.window_width || 0)) +
          Math.abs(f.height / sc - Number(w.window_height || 0));
        if (d < geomDist) geomDist = d;
      }
      const titleHit = activeTitles.some(t => f.title === t || f.title === `${t} — Warp` || f.title === `${t} - Warp`);
      const score = geomDist - (titleHit ? 400 : 0);
      if (score < bestScore) { bestScore = score; bestIdx = i; }
    }
    map.set(w.id, unused.splice(bestIdx, 1)[0]);
  }
  return map;
}

const warpTargetCache = new Map();

async function listWarpTargets(projectDir = '') {
  const warpInstalled = fs.existsSync('C:\\Program Files\\Warp\\warp.exe') || fs.existsSync(warpSqlitePath());
  let native = [], winError = '';
  try {
    native = await listNativeWindows(['warp', 'warp-preview']);
  } catch (err) {
    winError = String(err?.message || err || '');
  }
  warpTargetCache.clear();
  const normProj = String(projectDir || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

  if (!native.length) {
    return {
      installed: warpInstalled,
      running: false,
      targets: [],
      message: winError
        ? `Warp pencereleri taranamadı: ${winError}`
        : warpInstalled
          ? 'Açık Warp penceresi bulunamadı. Warp’ı açıp "Yenile"ye bas (iki uygulama aynı yetki düzeyinde olmalı).'
          : 'Warp kurulu görünmüyor.'
    };
  }

  let state = null;
  try { state = readWarpState(); } catch {}
  const targets = [];
  const usedHandles = new Set();

  if (state?.windows?.length) {
    const frames = matchWarpFrames(native, state);
    state.windows.forEach((win, wIdx) => {
      const frame = frames.get(win.id) || native[wIdx];
      if (!frame) return;
      usedHandles.add(frame.handle);
      const tabs = state.tabs.filter(t => t.window_id === win.id);
      if (!tabs.length) {
        const id = crypto.createHash('sha1').update(`win:${frame.handle}`).digest('hex');
        const item = {
          id,
          windowLabel: `Warp ${wIdx + 1}`,
          title: frame.title || `Warp Penceresi ${wIdx + 1}`,
          cwd: '',
          tabIndex: 1,
          active: true,
          iconic: Boolean(frame.iconic),
          matchesProject: false,
          available: true
        };
        warpTargetCache.set(id, { ...item, handle: frame.handle, digit: 0 });
        targets.push(item);
        return;
      }
      tabs.forEach((tab, tIdx) => {
        const tabPanes = state.panes.filter(p => p.tab_id === tab.id);
        const pane = tabPanes.find(p => p.focused) || tabPanes[0];
        const cwd = pane?.cwd || '';
        const title = tab.title || pane?.title || (cwd ? path.basename(cwd) : '') || frame.title || `Sekme ${tIdx + 1}`;
        const digit = tabs.length === 1 ? 0 : (tIdx < 8 ? tIdx + 1 : (tIdx === tabs.length - 1 ? 9 : 0));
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
          iconic: Boolean(frame.iconic),
          matchesProject,
          available: tabs.length === 1 || digit > 0 || active
        };
        warpTargetCache.set(id, { ...item, handle: frame.handle, digit });
        targets.push(item);
      });
    });
  }

  // SQLite'ta henüz görünmeyen ekstra açık Warp pencereleri varsa onları da listele
  native.forEach((frame, i) => {
    if (usedHandles.has(frame.handle)) return;
    const id = crypto.createHash('sha1').update(`win:${frame.handle}`).digest('hex');
    const item = {
      id,
      windowLabel: `Warp ${usedHandles.size + i + 1}`,
      title: frame.title || `Warp Penceresi ${i + 1}`,
      cwd: '',
      tabIndex: 1,
      active: true,
      iconic: Boolean(frame.iconic),
      matchesProject: false,
      available: true
    };
    warpTargetCache.set(id, { ...item, handle: frame.handle, digit: 0 });
    targets.push(item);
  });

  return {
    installed: true,
    running: true,
    targets,
    message: `${native.length} açık Warp penceresi · ${targets.length} sekme algılandı.`
  };
}

// ---------------------------------------------------------------------------
// Dış Uygulama (Antigravity, Claude Desktop & Codex Desktop) Algılama + Gönderim
// ---------------------------------------------------------------------------
const ANTIGRAVITY_PROCS = ['Antigravity IDE', 'Antigravity'];
const antigravityTargetCache = new Map();

function antigravityExecutablePath() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(local, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
    path.join(local, 'Programs', 'Antigravity', 'Antigravity.exe')
  ];
  return candidates.find(p => p && fs.existsSync(p)) || '';
}

async function listAntigravityTargets(projectDir = '') {
  const exePath = antigravityExecutablePath();
  let native = [], winError = '';
  try {
    native = await listNativeWindows(ANTIGRAVITY_PROCS);
  } catch (err) {
    winError = String(err?.message || err || '');
  }
  antigravityTargetCache.clear();
  const projBase = path.basename(String(projectDir || '').replace(/[\\/]+$/, '')).toLowerCase();

  if (!native.length) {
    return {
      installed: Boolean(exePath),
      running: false,
      targets: [],
      message: winError
        ? `Antigravity pencereleri taranamadı: ${winError}`
        : exePath
          ? 'Açık Antigravity penceresi bulunamadı. Gönder dediğinde başlatılır ya da açık pencereyi görmek için Yenile’ye bas.'
          : 'Antigravity bu bilgisayarda kurulu görünmüyor.'
    };
  }

  const targets = native.map((frame, i) => {
    const id = crypto.createHash('sha1').update(`agy:${frame.handle}`).digest('hex');
    const title = String(frame.title || `${frame.processName} ${i + 1}`).slice(0, 140);
    const matchesProject = Boolean(projBase && projBase.length >= 2 && title.toLowerCase().includes(projBase));
    const item = {
      id,
      windowLabel: frame.processName || 'Antigravity',
      title,
      iconic: Boolean(frame.iconic),
      matchesProject,
      active: i === 0
    };
    antigravityTargetCache.set(id, { ...item, handle: frame.handle });
    return item;
  });

  targets.sort((a, b) => Number(b.matchesProject) - Number(a.matchesProject) || Number(a.iconic) - Number(b.iconic));
  return {
    installed: true,
    running: true,
    targets,
    message: `${targets.length} açık Antigravity penceresi algılandı · Açık sohbetteki chat’e doğrudan yapıştırılır.`
  };
}

async function detectDesktopApps() {
  if (process.platform !== 'win32') return { claude: { available: false }, codex: { available: false }, warp: { available: false }, antigravity: { available: false } };
  const ps = `
    $local = $env:LOCALAPPDATA
    $agyExe1 = Join-Path $local 'Programs\\Antigravity IDE\\Antigravity IDE.exe'
    $agyExe2 = Join-Path $local 'Programs\\Antigravity\\Antigravity.exe'
    $out = @{
      warp = @{ installed = (Test-Path 'C:\\Program Files\\Warp\\warp.exe') -or (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\warp'); running = @(Get-Process -Name 'warp' -ErrorAction SilentlyContinue).Count -gt 0 }
      antigravity = @{ installed = (Test-Path $agyExe1) -or (Test-Path $agyExe2) -or (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\antigravity'); running = @(Get-Process -Name 'Antigravity IDE','Antigravity' -ErrorAction SilentlyContinue).Count -gt 0; protocol = (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\antigravity') -or (Test-Path 'Registry::HKEY_CLASSES_ROOT\\antigravity') }
      claude = @{ installed = $false; appId = ''; running = @(Get-Process -Name 'Claude' -ErrorAction SilentlyContinue).Count -gt 0; protocol = (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\claude') -or (Test-Path 'Registry::HKEY_CLASSES_ROOT\\claude') }
      codex = @{ installed = $false; appId = ''; running = $false; protocol = (Test-Path 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\codex') -or (Test-Path 'Registry::HKEY_CLASSES_ROOT\\codex') }
    }
    $cPkg = Get-AppxPackage -Name 'Claude' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cPkg) { $out.claude.installed = $true; $out.claude.appId = "$($cPkg.PackageFamilyName)!Claude" }
    elseif ($out.claude.protocol) { $out.claude.installed = $true }
    $xPkg = Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($xPkg) { $out.codex.installed = $true; $out.codex.appId = "$($xPkg.PackageFamilyName)!App" }
    elseif ($out.codex.protocol) { $out.codex.installed = $true }
    $xProcs = Get-Process -Name 'Codex','ChatGPT' -ErrorAction SilentlyContinue
    if ($xProcs) { $out.codex.running = $true }
    ConvertTo-Json -InputObject $out -Compress -Depth 4
  `;
  try {
    const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await execFileAsync(psExe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 10000 });
    return JSON.parse(String(stdout || '{}').trim());
  } catch {
    return { warp: { installed: false }, antigravity: { installed: false }, claude: { installed: false }, codex: { installed: false } };
  }
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|ico|tiff?|avif)$/i;

function isImageAttachment(file) {
  const target = String(file?.path || file?.name || '');
  return IMAGE_EXT_RE.test(target);
}

function splitAttachments(files = []) {
  const images = [];
  const others = [];
  for (const f of Array.isArray(files) ? files : []) {
    if (!f) continue;
    if (isImageAttachment(f)) {
      if (typeof f.path === 'string' && fs.existsSync(f.path)) images.push(f);
      // Görsel dosyası asla düz metin dosya yolu olarak eklenmez
    } else {
      others.push(f);
    }
  }
  return { images, others };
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
  if (!text) return notes.join('\n');
  return `${text}\n\n${notes.join('\n')}`;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function deliverImagesAndText({
  handle,
  digit = 0,
  newChat = false,
  newChatShortcut = '',
  focusChatInput = false,
  title = '',
  text = '',
  files = [],
  folders = [],
  markdownPath = '',
  projectDir = '',
  submit = false,
  ctrlEnter = false,
  imageSettleMs = 760,
  writeClipboard,
  writeImageClipboard,
  runDeliver,
  wait = sleep
}) {
  const { images, others } = splitAttachments(files);
  // Görseller asla metne dosya yolu olarak yazılmaz; yalnızca görsel olmayan diğer dosyalar metinde yer alır.
  const payload = buildDeliveryPayload({ title, description: text, files: others, folders, markdownPath, projectDir });

  // Testlerde özel runDeliver enjekte edildiyse enjekte edilen yolu koru
  if (typeof runDeliver === 'function') {
    let pastedImages = 0;
    let firstStep = true;
    for (const imgFile of images) {
      const copied = typeof writeImageClipboard === 'function' ? Boolean(await writeImageClipboard(imgFile.path)) : false;
      if (!copied) throw Error(`Görsel panoya kopyalanamadı: ${imgFile.name || path.basename(imgFile.path)}`);
      await wait(110);
      const stepDigit = firstStep ? digit : 0;
      const stepNewChat = firstStep && newChat;
      await runDeliver(`[KatmanWinNative]::FocusAndDeliver(${handle}, ${stepDigit}, $${stepNewChat ? 'true' : 'false'}, $true, $false, $false)`);
      firstStep = false;
      pastedImages++;
      await wait(460);
    }
    let pastedText = false;
    if (payload.trim()) {
      writeClipboard?.(payload);
      await wait(90);
      const stepDigit = firstStep ? digit : 0;
      const stepNewChat = firstStep && newChat;
      await runDeliver(`[KatmanWinNative]::FocusAndDeliver(${handle}, ${stepDigit}, $${stepNewChat ? 'true' : 'false'}, $true, $${submit ? 'true' : 'false'}, $${ctrlEnter ? 'true' : 'false'})`);
      firstStep = false;
      pastedText = true;
    } else if (pastedImages > 0 && submit) {
      await runDeliver(`[KatmanWinNative]::FocusAndDeliver(${handle}, 0, $false, $false, $true, $${ctrlEnter ? 'true' : 'false'})`);
    }
    return { pastedImages, pastedText, pathFilesCount: others.length };
  }

  // Gerçek Windows tek-STA atomik teslimat: tek seferde pencere odakla, her görseli PNG+DIB olarak Ctrl+V yapıştır, sonra metni yapıştır.
  const newChatMode = newChat ? (newChatShortcut === 'ctrl-shift-l' ? 2 : 1) : 0;
  let tmpTextFile = '';
  try {
    if (payload.trim()) {
      tmpTextFile = path.join(os.tmpdir(), `katman-xfer-${crypto.randomUUID()}.txt`);
      fs.writeFileSync(tmpTextFile, payload, 'utf8');
    }
    const imgArr = images.length
      ? `@(${images.map(f => psSingleQuote(f.path)).join(',')})`
      : '@()';
    const cmd = `[KatmanWinNative]::DeliverSequence(${handle}, ${digit}, ${newChatMode}, $${focusChatInput ? 'true' : 'false'}, [string[]]${imgArr}, ${psSingleQuote(tmpTextFile)}, $${submit ? 'true' : 'false'}, $${ctrlEnter ? 'true' : 'false'}, ${Math.max(450, Number(imageSettleMs) || 760)})`;
    const timeout = Math.max(25000, 12000 + images.length * 2500);
    const out = await runPsWin32(cmd, timeout);
    const pastedImages = Number(out) || 0;
    return { pastedImages, pastedText: Boolean(payload.trim()), pathFilesCount: others.length };
  } finally {
    if (tmpTextFile) {
      try { fs.unlinkSync(tmpTextFile); } catch {}
    }
  }
}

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

function formatDeliverySummary(targetLabel, { pastedImages, pastedText, pathFilesCount }, submit, verbSubmit = 'gönderildi') {
  const parts = [];
  if (pastedImages > 0) parts.push(`${pastedImages} görsel`);
  if (pastedText) parts.push('görev metni');
  const what = parts.length ? parts.join(' ve ') : 'Görev';
  const extra = pathFilesCount > 0 ? ` (${pathFilesCount} ek dosya yoluyla eklendi)` : '';
  return submit
    ? `${what} ${targetLabel} penceresine doğrudan yapıştırıldı ve ${verbSubmit}${extra}.`
    : `${what} ${targetLabel} penceresine doğrudan yapıştırıldı${extra}.`;
}

async function sendToWarp({ targetId = '', text = '', files = [], folders = [], markdownPath = '', projectDir = '', submit = false, submitKey = 'enter', writeClipboard, writeImageClipboard }) {
  const { images, others } = splitAttachments(files);
  const checkPayload = buildDeliveryPayload({ description: text, files: others, folders, markdownPath, projectDir });
  if (!checkPayload.trim() && !images.length) throw Error('Gönderilecek görev metni veya ek boş.');
  if (!targetId) throw Error('Önce açık bir Warp penceresi ve sekmesi seç.');

  if (!warpTargetCache.has(targetId)) await listWarpTargets(projectDir);
  const picked = warpTargetCache.get(targetId);
  if (!picked) throw Error('Seçilen açık Warp penceresi/sekmesi bulunamadı. Listeyi yenileyip tekrar seç.');

  const handle = picked.handle;
  const digit = picked.digit || 0;
  const targetTitle = `${picked.windowLabel} · Sekme ${picked.tabIndex}: ${picked.title}`;
  const ctrlEnter = submitKey === 'ctrl-enter';

  const result = await deliverImagesAndText({
    handle,
    digit,
    newChat: false,
    text,
    files,
    folders,
    markdownPath,
    projectDir,
    submit,
    ctrlEnter,
    imageSettleMs: 780,
    writeClipboard,
    writeImageClipboard
  });

  return {
    ok: true,
    pasted: result.pastedText || result.pastedImages > 0,
    pastedImages: result.pastedImages,
    submitted: Boolean(submit),
    targetTitle,
    message: formatDeliverySummary(`"${targetTitle}"`, result, submit, 'başlatıldı')
  };
}

async function sendToAntigravity({ targetId = '', text = '', title = '', files = [], folders = [], markdownPath = '', projectDir = '', newChat = false, submit = false, writeClipboard, writeImageClipboard }) {
  const { images, others } = splitAttachments(files);
  const checkPayload = buildDeliveryPayload({ title, description: text, files: others, folders, markdownPath, projectDir });
  if (!checkPayload.trim() && !images.length) throw Error('Gönderilecek görev metni veya ek boş.');

  let picked = null;
  if (targetId) {
    if (!antigravityTargetCache.has(targetId)) await listAntigravityTargets(projectDir);
    picked = antigravityTargetCache.get(targetId) || null;
  }

  let handle = picked?.handle || '';
  let targetTitle = picked?.title || 'Antigravity';
  let wasRunning = Boolean(handle);

  if (!handle) {
    const listed = await listAntigravityTargets(projectDir);
    const first = listed.targets[0];
    if (first && antigravityTargetCache.has(first.id)) {
      const cached = antigravityTargetCache.get(first.id);
      handle = cached.handle;
      targetTitle = cached.title || 'Antigravity';
      wasRunning = true;
    }
  }

  if (!handle) {
    const exePath = antigravityExecutablePath();
    if (!exePath) {
      if (checkPayload.trim()) writeClipboard?.(checkPayload);
      throw Error('Antigravity bu bilgisayarda kurulu görünmüyor.');
    }
    try {
      const child = spawn(exePath, projectDir ? [projectDir] : [], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
    } catch {}
    const win = await waitForWindow(ANTIGRAVITY_PROCS, 10000);
    if (!win) {
      if (checkPayload.trim()) writeClipboard?.(checkPayload);
      return {
        ok: true,
        pasted: false,
        submitted: false,
        targetTitle: 'Antigravity',
        message: 'Antigravity başlatıldı; pencere açılınca tekrar gönder veya Ctrl+V ile yapıştır.'
      };
    }
    handle = win.handle;
    targetTitle = win.title || 'Antigravity';
    await sleep(1600);
  }

  const triggerNew = Boolean(newChat && wasRunning);
  const result = await deliverImagesAndText({
    handle,
    digit: 0,
    newChat: triggerNew,
    newChatShortcut: triggerNew ? 'ctrl-shift-l' : '',
    focusChatInput: !triggerNew,
    title,
    text,
    files,
    folders,
    markdownPath,
    projectDir,
    submit,
    ctrlEnter: false,
    imageSettleMs: 820,
    writeClipboard,
    writeImageClipboard
  });

  return {
    ok: true,
    pasted: result.pastedText || result.pastedImages > 0,
    pastedImages: result.pastedImages,
    submitted: Boolean(submit),
    targetTitle,
    message: formatDeliverySummary(`Antigravity (${targetTitle})`, result, submit, 'gönderildi')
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

async function sendToDesktopApp({ app, mode = 'paste', text = '', title = '', files = [], folders = [], markdownPath = '', projectDir = '', newChat = false, submit = false, writeClipboard, writeImageClipboard, openExternal }) {
  if (app === 'antigravity') {
    return sendToAntigravity({ text, title, files, folders, markdownPath, projectDir, newChat, submit, writeClipboard, writeImageClipboard });
  }
  if (!['claude', 'codex'].includes(app)) throw Error('Geçersiz hedef uygulama.');
  const { images, others } = splitAttachments(files);
  const textOnlyPayload = buildDeliveryPayload({ title, description: text, files: others, folders, markdownPath, projectDir });
  if (!textOnlyPayload.trim() && !images.length) throw Error('Gönderilecek görev metni veya ek boş.');

  const info = await detectDesktopApps();
  const appMeta = info[app] || {};
  const label = app === 'claude' ? 'Claude Desktop' : 'Codex';

  // Derin bağlantı modu yalnızca görsel yokken kullanılır; görsel varsa her zaman doğrudan resim yapıştırma yapılır.
  if (mode === 'deeplink' && !images.length) {
    writeClipboard(textOnlyPayload);
    const base = app === 'claude' ? 'claude://claude.ai/new' : 'codex://threads/new';
    const url = new URL(base);
    if (textOnlyPayload.length <= MAX_DEEPLINK && !others.length) {
      url.searchParams.set(app === 'claude' ? 'q' : 'prompt', textOnlyPayload);
    } else if (markdownPath) {
      url.searchParams.set(app === 'claude' ? 'q' : 'prompt', `Görevin tamamı "${markdownPath}" dosyasında. Önce bu dosyayı okuyup görevi uygula.`);
    } else {
      url.searchParams.set(app === 'claude' ? 'q' : 'prompt', textOnlyPayload.slice(0, 1400));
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

  // Varsayılan ve tek görsel modu: Görselleri doğrudan gerçek resim (PNG+DIB Ctrl+V) olarak yapıştır!
  const procNames = app === 'claude' ? ['Claude'] : ['Codex', 'ChatGPT'];
  const allWins = await listNativeWindows(procNames).catch(() => []);
  let win = (app === 'codex' ? allWins.find(w => /^codex$/i.test(w.processName)) : null) || allWins[0] || null;
  const wasRunning = Boolean(win);

  if (!win) {
    if (textOnlyPayload.trim()) writeClipboard(textOnlyPayload);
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
        message: `${label} başlatıldı. Pencere açılınca tekrar gönder.`
      };
    }
    await sleep(1400);
  }

  const triggerNew = Boolean(newChat && wasRunning);
  const result = await deliverImagesAndText({
    handle: win.handle,
    digit: 0,
    newChat: triggerNew,
    title,
    text,
    files,
    folders,
    markdownPath,
    projectDir,
    submit,
    ctrlEnter: false,
    imageSettleMs: 780,
    writeClipboard,
    writeImageClipboard
  });

  return {
    ok: true,
    pasted: result.pastedText || result.pastedImages > 0,
    pastedImages: result.pastedImages,
    submitted: Boolean(submit),
    targetTitle: win.title || label,
    message: formatDeliverySummary(label, result, submit, 'gönderildi')
  };
}

module.exports = {
  MARKDOWN_SUBDIR,
  markdownDir,
  nextMarkdownNumber,
  resolveMarkdownStatus,
  buildMarkdownContent,
  saveTaskMarkdown,
  deleteTaskMarkdown,
  listWarpTargets,
  listAntigravityTargets,
  matchWarpFrames,
  detectDesktopApps,
  isImageAttachment,
  splitAttachments,
  deliverImagesAndText,
  buildDeliveryPayload,
  writeImageToClipboardWin32,
  sendToWarp,
  sendToAntigravity,
  sendToDesktopApp
};

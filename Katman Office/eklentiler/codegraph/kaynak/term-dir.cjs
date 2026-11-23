const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

function resolveDir(raw, fallback) {
  const candidate = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 4096) : fallback;
  if (!candidate) throw Error('Klasör belirtilmedi.');
  const resolved = fs.realpathSync(path.resolve(candidate));
  if (!fs.statSync(resolved).isDirectory()) throw Error('Klasör bulunamadı.');
  return resolved;
}

function listWindowsDrives() {
  const out = [];
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const drive = `${letter}:\\`;
    try {
      if (fs.existsSync(drive)) out.push({ name: drive, path: drive, hidden: false, isDrive: true });
    } catch {}
  }
  return out;
}

function browseDirectories(rawDir, fallback) {
  if (rawDir === '__DRIVES__' && process.platform === 'win32') {
    return { current: '__DRIVES__', label: 'Bilgisayar · Sürücüler', parent: null, isDrives: true, dirs: listWindowsDrives() };
  }
  const current = resolveDir(rawDir, fallback);
  const parentDir = path.dirname(current);
  const atRoot = parentDir === current;
  const parent = atRoot ? (process.platform === 'win32' ? '__DRIVES__' : null) : parentDir;
  let rawEntries;
  try {
    rawEntries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    throw Error('Bu klasör okunamıyor.');
  }
  const dirs = [];
  for (const entry of rawEntries) {
    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      try { isDir = fs.statSync(path.join(current, entry.name)).isDirectory(); } catch { isDir = false; }
    }
    if (!isDir) continue;
    dirs.push({
      name: entry.name,
      path: path.join(current, entry.name),
      hidden: entry.name.startsWith('.'),
      isDrive: false
    });
  }
  dirs.sort((a, b) => Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { current, label: current, parent, isDrives: false, dirs };
}

function listTreeEntries(baseRaw, relRaw, fallback) {
  const base = resolveDir(baseRaw, fallback);
  const rel = typeof relRaw === 'string' ? relRaw.trim().slice(0, 4096) : '';
  const target = fs.realpathSync(path.resolve(base, rel));
  const diff = path.relative(base, target);
  if (diff === '..' || diff.startsWith('..' + path.sep) || path.isAbsolute(diff)) {
    throw Error('Dizin dışı yol.');
  }
  return fs.readdirSync(target, { withFileTypes: true })
    .filter(e => !['node_modules', '.git'].includes(e.name) && !e.isSymbolicLink())
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .map(e => ({ name: e.name, dir: e.isDirectory(), rel: path.join(rel, e.name) }));
}

function buildCdCommand(profile, dir) {
  if (profile === 'powershell') {
    return `Set-Location -LiteralPath '${String(dir).replace(/'/g, "''")}'\r`;
  }
  if (profile === 'cmd') {
    return `cd /d "${String(dir).replace(/"/g, '')}"\r`;
  }
  return null;
}

function hasBusyChild(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || process.platform !== 'win32') return Promise.resolve(false);
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | Select-Object -ExpandProperty Name`],
      { timeout: 2500, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(false);
        const names = String(stdout || '')
          .split(/\r?\n/)
          .map(s => s.trim().toLowerCase())
          .filter(Boolean)
          .filter(n => n !== 'conhost.exe' && n !== 'openconsole.exe');
        resolve(names.length > 0);
      }
    );
  });
}

const VALID_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

function quotePsArg(v) {
  return `'${String(v).replace(/'/g, "''")}'`;
}

function buildAgentArgs(engineId, model = '', effort = '') {
  const cleanModel = typeof model === 'string' ? model.trim().slice(0, 160) : '';
  if (cleanModel && !/^[\w./:#@-]+$/.test(cleanModel)) throw Error('Geçersiz model kimliği.');
  const cleanEffort = VALID_EFFORTS.has(effort) ? effort : '';
  const args = [];
  if (engineId === 'codex') {
    if (cleanModel) args.push('-m', cleanModel);
    if (cleanEffort) args.push('-c', `model_reasoning_effort=${cleanEffort}`);
  } else if (engineId === 'claude') {
    if (cleanModel && cleanModel !== 'default') args.push('--model', cleanModel);
    if (cleanEffort) args.push('--effort', cleanEffort);
  } else if (engineId === 'gemini') {
    if (cleanModel) args.push('--model', cleanModel);
    if (cleanEffort) args.push('--effort', cleanEffort);
  } else if (engineId === 'opencode') {
    const resolved = cleanModel ? (cleanEffort && !cleanModel.includes('#') ? `${cleanModel}#${cleanEffort}` : cleanModel) : '';
    if (resolved) args.push('-m', resolved);
  }
  return { args, model: cleanModel, effort: cleanEffort };
}

function buildAgentCommand(engineId, bin, model = '', effort = '') {
  const { args, model: cleanModel, effort: cleanEffort } = buildAgentArgs(engineId, model, effort);
  const parts = [bin, ...args.map(a => (/^[\w./=:-]+$/.test(a) ? a : quotePsArg(a)))];
  return { cmd: parts.join(' '), model: cleanModel, effort: cleanEffort };
}

function inferTermActivity(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return '';
  if (/\b(read|reading|view|grep|glob|search|find)\b|okuyor|inceliyor/i.test(text)) return 'Dosya okuyor';
  if (/\b(edit|editing|patch|update|refactor)\b|düzenliyor/i.test(text)) return 'Düzenliyor';
  if (/\b(write|writing|create|creating)\b|yazıyor|oluşturuyor/i.test(text)) return 'Yazıyor';
  if (/\b(bash|shell|exec|command|running|test|npm|node|git)\b|çalıştır/i.test(text)) return 'Komut çalıştırıyor';
  if (/\b(think|thinking|reason|analyz|plan)\b|düşünüyor|planlıyor/i.test(text)) return 'Düşünüyor';
  return '';
}

module.exports = { resolveDir, listWindowsDrives, browseDirectories, listTreeEntries, buildCdCommand, hasBusyChild, buildAgentArgs, buildAgentCommand, inferTermActivity };

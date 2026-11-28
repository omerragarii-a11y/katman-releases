// Görevler, ekler, dış uygulamaya gönderim, Kanban ve görev kuyruğu: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const { dialog, shell, clipboard, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { buildSoloHandoffPackage } = require('../office.cjs');
const termDir = require('../term-dir.cjs');
const kanbanTransfer = require('../kanban-transfer.cjs');
const { openStore } = require('../office-store.cjs');
const { beginTaskTiming, endTaskTiming } = require('../task-timing.cjs');

function sortLaneTasks(tasks, status) {
  const indexed = [];
  for (let i = 0; i < (tasks || []).length; i++) {
    const t = tasks[i];
    if (t && t.status === status) indexed.push({ t, i });
  }
  indexed.sort((a, b) => {
    const pinDiff = Number(Boolean(b.t.pinned)) - Number(Boolean(a.t.pinned));
    if (pinDiff) return pinDiff;
    const aHas = Number.isFinite(a.t.boardOrder);
    const bHas = Number.isFinite(b.t.boardOrder);
    if (aHas && bHas && a.t.boardOrder !== b.t.boardOrder) return a.t.boardOrder - b.t.boardOrder;
    if (aHas !== bHas) return aHas ? 1 : -1;
    return b.i - a.i;
  });
  return indexed.map(x => x.t);
}

const KANBAN_MCP_SCRIPT = path.resolve(__dirname, '..', 'katman-kanban-mcp.cjs');
const KANBAN_MCP_SERVER_NAME = 'katman-kanban';

// Güncel Antigravity (masaüstü, IDE ve CLI) MCP sunucularını ~/.gemini/config/mcp_config.json içinden yükler;
// ~/.gemini/antigravity/mcp_config.json yalnız eski sürümlerde okunur. Ortak klasör varsa birincil hedef odur,
// mevcut eski dosyalar da aynı kayıtla güncellenir (yeni dosya yaratılmaz).
function antigravityMcpTarget(home) {
  const gemini = path.join(home, '.gemini');
  const shared = path.join(gemini, 'config', 'mcp_config.json');
  const legacy = [
    path.join(gemini, 'antigravity', 'mcp_config.json'),
    path.join(gemini, 'antigravity-ide', 'mcp_config.json')
  ];
  const useShared = fs.existsSync(path.dirname(shared));
  const file = useShared ? shared : legacy[0];
  return {
    key: 'antigravity', label: 'Antigravity', format: 'json', file,
    dirCheck: useShared ? path.dirname(shared) : path.dirname(legacy[0]),
    mirrors: legacy.filter(f => f !== file)
  };
}

function kanbanMcpTargets(opts = {}) {
  const home = opts.home || os.homedir();
  const appData = opts.appData || process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return [
    antigravityMcpTarget(home),
    { key: 'claudeDesktop', label: 'Claude Desktop', format: 'json', file: path.join(appData, 'Claude', 'claude_desktop_config.json'), dirCheck: path.join(appData, 'Claude') },
    { key: 'claudeCode', label: 'Claude Code CLI', format: 'json', file: path.join(home, '.claude.json'), dirCheck: home },
    { key: 'codex', label: 'Codex', format: 'toml', file: path.join(home, '.codex', 'config.toml'), dirCheck: path.join(home, '.codex') }
  ];
}

function readKanbanMcpTargetStatus(target) {
  const available = fs.existsSync(target.file) || fs.existsSync(target.dirCheck);
  let installed = false;
  if (fs.existsSync(target.file)) {
    try {
      const raw = fs.readFileSync(target.file, 'utf8');
      if (target.format === 'toml') {
        installed = new RegExp(`\\[mcp_servers\\.(?:"${KANBAN_MCP_SERVER_NAME}"|${KANBAN_MCP_SERVER_NAME})\\]`).test(raw);
      } else {
        const parsed = JSON.parse(raw || '{}');
        installed = Boolean(parsed?.mcpServers?.[KANBAN_MCP_SERVER_NAME]);
      }
    } catch { }
  }
  return { key: target.key, label: target.label, file: target.file, available, installed };
}

function installKanbanMcpTarget(target) {
  fs.mkdirSync(path.dirname(target.file), { recursive: true });
  const nodeExe = process.env.KATMAN_NODE_BIN || 'node';
  if (target.format === 'toml') {
    const raw = fs.existsSync(target.file) ? fs.readFileSync(target.file, 'utf8') : '';
    const sectionHeader = `[mcp_servers."${KANBAN_MCP_SERVER_NAME}"]`;
    const escapedPath = KANBAN_MCP_SCRIPT.replace(/\\/g, '\\\\');
    const block = `${sectionHeader}\ncommand = "${nodeExe}"\nargs = ["${escapedPath}"]\n`;
    const sectionRe = /\[mcp_servers\.(?:"katman-kanban"|katman-kanban)\][\s\S]*?(?=\n\[|$)/;
    const next = sectionRe.test(raw)
      ? raw.replace(sectionRe, block.trimEnd())
      : (raw.trimEnd() ? raw.trimEnd() + '\n\n' + block : block);
    fs.writeFileSync(target.file, next, 'utf8');
    return { key: target.key, label: target.label, installed: true };
  }
  const entry = { command: nodeExe, args: [KANBAN_MCP_SCRIPT] };
  writeJsonMcpEntry(target.file, entry);
  for (const mirror of target.mirrors || []) {
    if (!fs.existsSync(mirror)) continue;
    try { writeJsonMcpEntry(mirror, entry); } catch { } // eski dosya bozuksa birincil kurulum yine geçerli
  }
  return { key: target.key, label: target.label, installed: true };
}

function writeJsonMcpEntry(file, entry) {
  let parsed = {};
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, 'utf8').trim();
    if (raw) parsed = JSON.parse(raw);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = {};
  const mcpServers = parsed.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : {};
  const next = { ...parsed, mcpServers: { ...mcpServers, [KANBAN_MCP_SERVER_NAME]: entry } };
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf8');
}

function appendKanbanMcpTag(text, taskId, completeStatus = 'Bitti') {
  const base = String(text || '');
  if (!taskId) return base;
  const st = completeStatus === 'Kontrol' ? 'Kontrol' : 'Bitti';
  const tag = `[Katman Kanban · Görev #${taskId}: İş tamamlanınca katman_task_done(taskId="${taskId}", status="${st}") çağır.]`;
  if (base.includes(taskId) && base.includes('katman_task_done')) return base;
  return base.trim() ? `${base.trimEnd()}\n\n${tag}` : tag;
}

function transferTaskToProjectStore({ storeDir, targetFolder, taskData }) {
  const store = openStore(storeDir, targetFolder);
  try {
    const loaded = store.load();
    const state = loaded && typeof loaded === 'object' ? loaded : { project: targetFolder, tasks: [] };
    if (!Array.isArray(state.tasks)) state.tasks = [];
    const newTask = {
      id: taskData.id || randomUUID(),
      session: '',
      title: taskData.title,
      description: taskData.description,
      files: Array.isArray(taskData.files) ? taskData.files : [],
      folders: [],
      markdownPath: '',
      normalChatId: '',
      plan: Boolean(taskData.plan),
      status: taskData.status || 'Yapılacak',
      target: '',
      created: Date.now(),
      error: '',
      ...(taskData.fromProject ? { fromProject: taskData.fromProject } : {})
    };
    state.tasks.push(newTask);
    store.save(state);
    return newTask;
  } finally {
    store.close();
  }
}

const LANE_COLORS = Object.freeze(['#7dd3fc', '#c084fc', '#fbbf24', '#34d399', '#f472b6', '#fb923c', '#93c5fd', '#d2f47a']);
const MAX_CUSTOM_LANES = 20;
const MAX_TASK_GROUPS = 40;

function allStatusesFor(s, baseStatuses = ['Yapılacak', 'Yapılıyor', 'Kontrol', 'Bitti', 'Beklemede']) {
  const custom = Array.isArray(s?.customLanes) ? s.customLanes.map(l => l?.name).filter(Boolean) : [];
  return [...baseStatuses, ...custom];
}

function normalizeLaneName(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function normalizeGroupName(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function ensureTaskGroups(s) {
  if (!Array.isArray(s.taskGroups)) s.taskGroups = [];
  return s.taskGroups;
}

function createTaskGroup(s, { name, color, lane = 'Yapılacak', taskIds = [] } = {}) {
  const groups = ensureTaskGroups(s);
  if (groups.length >= MAX_TASK_GROUPS) throw Error(`En fazla ${MAX_TASK_GROUPS} kart grubu oluşturulabilir.`);
  const cleanName = normalizeGroupName(name);
  if (!cleanName) throw Error('Grup adı boş olamaz.');
  const lower = cleanName.toLocaleLowerCase('tr');
  if (groups.some(g => g && String(g.name || '').toLocaleLowerCase('tr') === lower)) {
    throw Error('Bu adda bir grup zaten var.');
  }
  const cleanColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)
    ? color
    : LANE_COLORS[groups.length % LANE_COLORS.length];
  const group = {
    id: 'tgrp-' + randomUUID().slice(0, 8),
    name: cleanName,
    color: cleanColor,
    lane: String(lane || 'Yapılacak'),
    collapsedByLane: {}
  };
  groups.push(group);
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).map(x => String(x || '').trim()).filter(Boolean));
  let assigned = 0;
  if (idSet.size && Array.isArray(s.tasks)) {
    for (const t of s.tasks) {
      if (t && idSet.has(t.id)) {
        t.groupId = group.id;
        assigned++;
      }
    }
  }
  return { group, assigned };
}

function renameTaskGroup(s, { id, name, color } = {}) {
  const groups = ensureTaskGroups(s);
  const gid = String(id || '').trim();
  const group = groups.find(g => g && g.id === gid);
  if (!group) throw Error('Kart grubu bulunamadı.');
  const cleanName = normalizeGroupName(name);
  if (!cleanName) throw Error('Grup adı boş olamaz.');
  const lower = cleanName.toLocaleLowerCase('tr');
  if (groups.some(g => g && g.id !== gid && String(g.name || '').toLocaleLowerCase('tr') === lower)) {
    throw Error('Bu adda başka bir grup zaten var.');
  }
  group.name = cleanName;
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) group.color = color;
  return group;
}

function deleteTaskGroup(s, { id } = {}) {
  const groups = ensureTaskGroups(s);
  const gid = String(id || '').trim();
  const idx = groups.findIndex(g => g && g.id === gid);
  if (idx < 0) throw Error('Kart grubu bulunamadı.');
  const [removed] = groups.splice(idx, 1);
  let ungrouped = 0;
  for (const t of s.tasks || []) {
    if (t && t.groupId === gid) {
      delete t.groupId;
      ungrouped++;
    }
  }
  return { removed, ungrouped };
}

function toggleTaskGroup(s, { id, lane = '' } = {}) {
  const groups = ensureTaskGroups(s);
  const gid = String(id || '').trim();
  const group = groups.find(g => g && g.id === gid);
  if (!group) throw Error('Kart grubu bulunamadı.');
  const laneKey = String(lane || '').trim();
  if (laneKey) {
    if (!group.collapsedByLane || typeof group.collapsedByLane !== 'object') group.collapsedByLane = {};
    group.collapsedByLane[laneKey] = !group.collapsedByLane[laneKey];
  } else {
    group.collapsed = !group.collapsed;
  }
  return group;
}

function assignTasksToGroup(s, { ids = [], groupId = '' } = {}) {
  const groups = ensureTaskGroups(s);
  const gid = String(groupId || '').trim();
  if (gid && !groups.some(g => g && g.id === gid)) {
    throw Error('Seçilen kart grubu bulunamadı.');
  }
  const idSet = new Set((Array.isArray(ids) ? ids : []).map(x => String(x || '').trim()).filter(Boolean));
  if (!idSet.size) throw Error('Gruba atanacak en az bir kart seçmelisin.');
  let updated = 0;
  for (const t of s.tasks || []) {
    if (!t || !idSet.has(t.id)) continue;
    if (gid) t.groupId = gid;
    else delete t.groupId;
    updated++;
  }
  return { updated, groupId: gid };
}

function create(K) {
  const commit = ({ saveNow = false } = {}) => {
    if (saveNow) K.save();
    K.changed();
    return K.snapshot();
  };
  const ensureExternalTaskInProgress = (s, p, { app, label, targetTitle = '', terminalId = '', viaMcp = false, completeStatus = 'Bitti', plannedTaskId = '' } = {}) => {
    const reqId = K.str(p?.taskId || plannedTaskId, 80);
    const old = reqId ? s.tasks.find(x => x.id === reqId) : null;
    const validFiles = (Array.isArray(p?.files) ? p.files : [])
      .filter(f => typeof f?.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path))
      .map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
    const rawDesc = K.str(p?.text || p?.description, 40000);
    const title = K.str(p?.title, 240) || old?.title || (rawDesc ? rawDesc.split('\n')[0].trim().slice(0, 100) : (validFiles[0]?.name || 'Görev'));
    const folders = [...new Set((Array.isArray(p?.folders) ? p.folders : []).map(v => {
      try {
        const dir = K.inside(v);
        if (fs.statSync(dir).isDirectory()) return path.relative(K.root(), dir) || '.';
      } catch { }
      return '';
    }).filter(Boolean))];
    const task = old || {
      id: reqId || randomUUID(),
      session: '',
      title,
      description: rawDesc || title,
      files: validFiles,
      folders,
      markdownPath: K.str(p?.markdownPath, 500),
      normalChatId: '',
      status: 'Yapılıyor',
      target: '',
      created: Date.now(),
      error: ''
    };
    if (old) {
      if (rawDesc) task.description = rawDesc;
      if (title) task.title = title;
      if (validFiles.length) task.files = validFiles;
      if (folders.length) task.folders = folders;
      if (p?.markdownPath) task.markdownPath = K.str(p.markdownPath, 500);
    }
    beginTaskTiming(task, Date.now(), { resume: task.status === 'Yapılıyor' || task.status === 'Beklemede' });
    task.status = 'Yapılıyor';
    task.externalRun = {
      app,
      label,
      targetTitle: K.str(targetTitle, 140),
      terminalId: K.str(terminalId, 120),
      startedAt: Date.now(),
      completedAt: 0,
      completedBy: '',
      viaMcp: Boolean(viaMcp),
      completeStatus: completeStatus === 'Kontrol' ? 'Kontrol' : 'Bitti'
    };
    K.upsert(s.tasks, task);
    K.save();
    K.changed();
    return task;
  };
  const ops = {
    attachments: async (p, s, op) => {
      return K.attachments();
    },
    attachmentThumb: async (p, s, op) => {
      { const f = path.resolve(p.path); if (path.dirname(f) !== K.attachDir() || !/[.](png|webp|jpe?g|gif|bmp)$/i.test(f) || !fs.existsSync(f) || fs.statSync(f).size > 12 * 1024 * 1024) return ''; const image = require('electron').nativeImage.createFromPath(f); if (image.isEmpty()) return ''; return image.resize({ width: 240 }).toDataURL() }
    },
    dropAttachments: async (p, s, op) => {
      return K.copyAttachments(p.paths);
    },
    pasteClipboard: async (p, s, op) => {
      {
      const dir = K.attachDir();
      if (typeof p?.dataUrl === 'string') {
        const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(p.dataUrl);
        if (!m || p.dataUrl.length > 20000000) throw Error('Geçersiz pano görseli.');
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const rawName = K.str(p.name, 120).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\.[^.]+$/, '') || ('gorsel-' + Date.now().toString().slice(-6));
        const name = `${rawName}.${ext}`, dst = path.join(dir, randomUUID() + '-' + name), buf = Buffer.from(m[2], 'base64');
        await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.writeFile(dst, buf, { flag: 'wx' });
        return [{ path: dst, name, size: buf.length }];
      }
      const dropped = [];
      if (process.platform === 'win32') {
        try {
          if (clipboard.has('CF_HDROP')) {
            const buf = clipboard.readBuffer('CF_HDROP');
            if (buf.length >= 20) {
              const off = buf.readUInt32LE(0), wide = buf.readUInt32LE(16) !== 0;
              const raw = buf.subarray(off).toString(wide ? 'utf16le' : 'latin1');
              for (const part of raw.split('\0')) { if (!part) break; dropped.push(part) }
            }
          } else if (clipboard.has('FileNameW')) {
            const raw = clipboard.readBuffer('FileNameW').toString('utf16le').split('\0')[0];
            if (raw) dropped.push(raw);
          }
        } catch { }
      }
      if (dropped.length) {
        const files = dropped.filter(fp => { try { return path.isAbsolute(fp) && fs.statSync(fp).isFile() } catch { return false } });
        if (files.length) return K.copyAttachments(files.slice(0, 100));
      }
      const img = clipboard.readImage();
      if (!img.isEmpty()) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
        const name = `ekran-${stamp}.png`, dst = path.join(dir, randomUUID() + '-' + name), buf = img.toPNG();
        await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.writeFile(dst, buf, { flag: 'wx' });
        return [{ path: dst, name, size: buf.length }];
      }
      return [];
    }
    },
    saveAnnotatedImage: async (p, s, op) => {
      {
      const orig = path.resolve(String(p?.path || ''));
      if (path.dirname(orig) !== K.attachDir()) throw Error('Ek bulunamadı.');
      if (typeof p?.png !== 'string' || p.png.length > 20000000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.png)) throw Error('Geçersiz çizim görseli.');
      const baseName = (path.basename(orig).slice(37).replace(/\.[^.]+$/, '') || 'gorsel').slice(0, 80);
      const name = `${baseName}.png`, dst = path.join(K.attachDir(), randomUUID() + '-' + name), buf = Buffer.from(p.png.slice(22), 'base64');
      await fs.promises.writeFile(dst, buf, { flag: 'wx' });
      return { path: dst, name, size: buf.length };
    }
    },
    contextFolder: async (p, s, op) => {
      { const r = await dialog.showOpenDialog(K.win, { defaultPath: K.root(), properties: ['openDirectory'] }); if (r.canceled) return null; return path.relative(K.root(), K.inside(r.filePaths[0])) || '.' }
    },
    deleteTask: async (p, s, op) => {
      {
        const t = s.tasks.find(t => t.id === p.id);
        const normalRunning = Boolean(t?.normalChatId && K.normalChat?.runs?.has(t.normalChatId) && (s.normalChats || []).find(c => c.id === t.normalChatId)?.messages?.some(m => m.running && m.kanbanTaskId === t.id));
        if (!t || K.office.runs.has(t.id) || normalRunning) throw Error('Çalışan veya bulunamayan kart silinemez.');
        K.clearQuota(t);
        s.tasks = s.tasks.filter(k => k.id !== p.id);
        if (Array.isArray(s.roomMessages)) s.roomMessages = s.roomMessages.filter(m => m?.taskId !== p.id);
        return commit({ saveNow: true });
      }
    },
    deleteTasks: async (p, s, op) => {
      {
      const { toDelete, remaining } = K.planBulkTaskDelete(s.tasks, p?.ids, K.office.runs, {
        normalChats: s.normalChats,
        normalChatRuns: K.normalChat?.runs
      });
      const deletedIds = new Set(toDelete.map(t => t.id));
      for (const t of toDelete) K.clearQuota(t);
      s.tasks = remaining;
      if (deletedIds.size && Array.isArray(s.roomMessages)) {
        s.roomMessages = s.roomMessages.filter(m => !deletedIds.has(m?.taskId));
      }
      return commit({ saveNow: true });
    }
    },
    moveTasks: async (p, s, op) => {
      if (!Array.isArray(p?.ids) || !p.ids.length) throw Error('Taşınacak kart listesi boş olamaz.');
      if (p.ids.length > 500) throw Error('Tek seferde en fazla 500 kart taşınabilir.');
      if (!allStatusesFor(s, K.statuses).includes(p.status)) throw Error('Hedef sütun geçersiz.');
      // Same eligibility rules as bulk delete: missing and running cards are skipped.
      const { toDelete: movable } = K.planBulkTaskDelete(s.tasks, p.ids, K.office.runs, {
        normalChats: s.normalChats,
        normalChatRuns: K.normalChat?.runs
      });
      const moving = movable.filter(t => t.status !== p.status);
      if (!moving.length) return commit();
      const movingIds = new Set(moving.map(t => t.id));
      for (const t of moving) { if (p.status !== 'Yapılıyor') endTaskTiming(t); t.status = p.status; }
      const rest = sortLaneTasks(s.tasks, p.status).filter(t => !movingIds.has(t.id));
      // Like single `move`: moved cards land at the top of their pinned/unpinned section, in selection order.
      [
        ...moving.filter(t => t.pinned), ...rest.filter(t => t.pinned),
        ...moving.filter(t => !t.pinned), ...rest.filter(t => !t.pinned)
      ].forEach((t, i) => { t.boardOrder = i; });
      return commit({ saveNow: true });
    },
    mergeTasks: async (p, s, op) => {
      const ids = Array.isArray(p?.ids) ? p.ids.map(x => String(x || '').trim()).filter(Boolean) : [];
      const isRunning = (t) => {
        if (!t) return false;
        if (K.office.runs.has(t.id)) return true;
        if (t.normalChatId && K.normalChat?.runs?.has(t.normalChatId)) {
          const nc = (s.normalChats || []).find(c => c.id === t.normalChatId);
          if (nc?.messages?.some(m => m.running && m.kanbanTaskId === t.id)) return true;
        }
        return false;
      };
      const validStatuses = allStatusesFor(s, K.statuses);
      const res = mergeTaskCards(s.tasks, ids, {
        title: K.str(p?.title, 240),
        status: validStatuses.includes(p?.status) ? p.status : '',
        keepOriginals: Boolean(p?.keepOriginals),
        isRunning,
        makeId: () => randomUUID()
      });
      for (const t of res.removed) K.clearQuota(t);
      s.tasks = res.tasks;
      if (res.removedIds.size && Array.isArray(s.roomMessages)) {
        s.roomMessages = s.roomMessages.filter(m => !res.removedIds.has(m?.taskId));
      }
      const state = commit({ saveNow: true });
      return { state, mergedId: res.merged.id, mergedCount: res.mergedCount, skippedRunning: res.skippedRunning };
    },
    saveTaskMarkdown: async (p, s, op) => {
      {
      const t = p?.id ? s.tasks.find(x => x.id === p.id) : null;
      const res = kanbanTransfer.saveTaskMarkdown(K.root(), {
        title: K.str(p?.title, 240),
        description: K.str(p?.description, 40000),
        files: Array.isArray(p?.files) ? p.files : [],
        folders: Array.isArray(p?.folders) ? p.folders : [],
        existingPath: K.str(p?.existingPath || t?.markdownPath, 500)
      });
      if (t) { t.markdownPath = res.relPath; K.save(); K.changed() }
      return res;
    }
    },
    taskMarkdownStatus: async (p, s, op) => {
      return kanbanTransfer.resolveMarkdownStatus(K.root(), K.str(p?.path, 500));
    },
    deleteTaskMarkdown: async (p, s, op) => {
      const t = p?.id ? s.tasks.find(x => x.id === p.id) : null;
      const targetPath = K.str(p?.path || t?.markdownPath, 500);
      const res = kanbanTransfer.deleteTaskMarkdown(K.root(), targetPath);
      if (t && t.markdownPath) {
        t.markdownPath = '';
        K.save();
        K.changed();
      }
      return res;
    },
    revealProjectFile: async (p, s, op) => {
      {
      const st = kanbanTransfer.resolveMarkdownStatus(K.root(), K.str(p?.path, 500));
      if (!st.exists) throw Error('Dosya artık bu konumda bulunmuyor.');
      shell.showItemInFolder(st.fullPath);
      return { ok: true };
    }
    },
    warpTargets: async (p, s, op) => {
      return kanbanTransfer.listWarpTargets(K.root());
    },
    antigravityTargets: async (p, s, op) => {
      return kanbanTransfer.listAntigravityTargets(K.root());
    },
    copyImageToClipboard: async (p, s, op) => {
      {
      let filePath = typeof p?.path === 'string' ? p.path.trim() : '';
      let tmpFile = '';
      try {
        if (!filePath && typeof p?.dataUrl === 'string') {
          const m = /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(p.dataUrl.trim());
          if (!m || p.dataUrl.length > 25000000) throw Error('Geçersiz görsel verisi.');
          const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
          tmpFile = path.join(os.tmpdir(), `katman-clip-${randomUUID()}.${ext}`);
          fs.writeFileSync(tmpFile, Buffer.from(m[2].replace(/\s+/g, ''), 'base64'));
          filePath = tmpFile;
        }
        if (!filePath || !fs.existsSync(filePath)) throw Error('Kopyalanacak görsel bulunamadı.');
        let ok = false;
        if (process.platform === 'win32') {
          try { ok = await kanbanTransfer.writeImageToClipboardWin32(filePath); } catch { }
        }
        if (!ok) {
          const img = nativeImage.createFromPath(filePath);
          if (!img || img.isEmpty()) throw Error('Görsel panoya kopyalanamadı.');
          clipboard.writeImage(img);
          ok = true;
        }
        return { ok };
      } finally {
        if (tmpFile) { try { fs.unlinkSync(tmpFile); } catch { } }
      }
    }
    },
    desktopAppsStatus: async (p, s, op) => {
      return kanbanTransfer.detectDesktopApps();
    },
    kanbanMcpStatus: async (p, s, op) => {
      const targets = kanbanMcpTargets().map(readKanbanMcpTargetStatus);
      return {
        bridgeRunning: Boolean(K.mcpBridge?.port),
        scriptPath: KANBAN_MCP_SCRIPT,
        targets
      };
    },
    installKanbanMcp: async (p, s, op) => {
      const key = K.str(p?.target, 40);
      const all = kanbanMcpTargets();
      const picked = key && key !== 'all'
        ? all.filter(t => t.key === key)
        : all.filter(t => readKanbanMcpTargetStatus(t).available);
      if (!picked.length) throw Error('Kurulacak uygun hedef yapılandırma klasörü bulunamadı.');
      const results = [];
      for (const target of picked) {
        results.push(installKanbanMcpTarget(target));
      }
      return {
        ok: true,
        installed: results,
        targets: kanbanMcpTargets().map(readKanbanMcpTargetStatus),
        message: results.length === 1
          ? `${results[0].label} için Katman Kanban MCP bağlandı (uygulamayı yeniden başlatınca aktif olur).`
          : `${results.length} hedef için Katman Kanban MCP bağlandı (${results.map(r => r.label).join(', ')}).`
      };
    },
    taskMarkExternalDone: async (p, s, op) => {
      const task = s.tasks.find(x => x.id === K.required(p?.id, 80));
      if (!task) throw Error('Kanban kartı bulunamadı.');
      const nextStatus = p?.status === 'Kontrol' ? 'Kontrol' : 'Bitti';
      task.status = nextStatus;
      endTaskTiming(task);
      if (task.externalRun && typeof task.externalRun === 'object') {
        task.externalRun.completedAt = Date.now();
        task.externalRun.completedBy = 'user';
      }
      return commit({ saveNow: true });
    },
    sendTaskToProject: async (p, s, op) => {
      const targetId = K.str(p?.projectId, 80);
      const targetFolderReq = K.str(p?.folder, 1000);
      const projects = Array.isArray(K.preferences?.projects) ? K.preferences.projects : [];
      const proj = targetId
        ? projects.find(x => x.id === targetId)
        : projects.find(x => x.folder && x.folder.toLowerCase() === targetFolderReq.toLowerCase());
      if (!proj || !proj.folder) throw Error('Hedef proje bulunamadı.');
      const curRoot = path.resolve(K.root()).toLowerCase();
      const dstRoot = path.resolve(proj.folder).toLowerCase();
      if (curRoot === dstRoot) throw Error('Kart zaten bu projede açık.');
      if (!fs.existsSync(proj.folder)) throw Error('Hedef proje klasörü diskte bulunamadı: ' + proj.folder);

      const files = (Array.isArray(p?.files) ? p.files : [])
        .filter(f => typeof f?.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path))
        .map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const description = K.str(p?.description, 40000);
      if (!description && !files.length) throw Error('Gönderilecek görev metni veya ek boş.');
      const title = K.str(p?.title, 240) || (description ? description.split('\n')[0].trim().slice(0, 100) : (files[0]?.name || 'Görev'));
      const status = K.statuses.includes(p?.status) ? p.status : 'Yapılacak';
      const curProjName = projects.find(x => x.folder && path.resolve(x.folder).toLowerCase() === curRoot)?.name || path.basename(K.root());

      const created = transferTaskToProjectStore({
        storeDir: K.base,
        targetFolder: proj.folder,
        taskData: {
          title,
          description: description || title,
          files,
          plan: Boolean(p?.plan),
          status,
          fromProject: curProjName
        }
      });

      let moved = false;
      const sourceId = K.str(p?.id, 80);
      if (p?.removeFromCurrent && sourceId) {
        const old = s.tasks.find(x => x.id === sourceId);
        const normalRunning = Boolean(old?.normalChatId && K.normalChat?.runs?.has(old.normalChatId) && (s.normalChats || []).find(c => c.id === old.normalChatId)?.messages?.some(m => m.running && m.kanbanTaskId === old.id));
        if (old && !K.office.runs.has(old.id) && !normalRunning) {
          K.clearQuota(old);
          s.tasks = s.tasks.filter(x => x.id !== sourceId);
          if (Array.isArray(s.roomMessages)) s.roomMessages = s.roomMessages.filter(m => m?.taskId !== sourceId);
          K.save();
          K.changed();
          moved = true;
        }
      }

      const projLabel = proj.name || path.basename(proj.folder);
      return {
        ok: true,
        taskId: created.id,
        targetProject: projLabel,
        targetFolder: proj.folder,
        status: created.status,
        moved,
        message: moved
          ? `Kart "${projLabel}" projesinin "${created.status}" sütununa taşındı.`
          : `Kart "${projLabel}" projesinin "${created.status}" sütununa gönderildi.`
      };
    },
    sendTasksToProject: async (p, s, op) => {
      const ids = [...new Set((Array.isArray(p?.ids) ? p.ids : []).map(x => String(x || '').trim()).filter(Boolean))];
      if (!ids.length) throw Error('Gönderilecek en az bir kart seçmelisin.');
      const targetId = K.str(p?.projectId, 80);
      const targetFolderReq = K.str(p?.folder, 1000);
      const projects = Array.isArray(K.preferences?.projects) ? K.preferences.projects : [];
      const proj = targetId
        ? projects.find(x => x.id === targetId)
        : projects.find(x => x.folder && x.folder.toLowerCase() === targetFolderReq.toLowerCase());
      if (!proj || !proj.folder) throw Error('Hedef proje bulunamadı.');
      const curRoot = path.resolve(K.root()).toLowerCase();
      const dstRoot = path.resolve(proj.folder).toLowerCase();
      if (curRoot === dstRoot) throw Error('Kartlar zaten bu projede açık.');
      if (!fs.existsSync(proj.folder)) throw Error('Hedef proje klasörü diskte bulunamadı: ' + proj.folder);

      const byId = new Map((s.tasks || []).map(t => [t.id, t]));
      const picked = ids.map(id => byId.get(id)).filter(Boolean);
      if (!picked.length) throw Error('Seçilen kartlar bulunamadı.');

      const keepStatus = Boolean(p?.keepStatus);
      const fixedStatus = K.statuses.includes(p?.status) ? p.status : 'Yapılacak';
      const curProjName = projects.find(x => x.folder && path.resolve(x.folder).toLowerCase() === curRoot)?.name || path.basename(K.root());
      const attachDir = K.attachDir();

      const store = openStore(K.base, proj.folder);
      const createdIds = [];
      try {
        const loaded = store.load();
        const dstState = loaded && typeof loaded === 'object' ? loaded : { project: proj.folder, tasks: [] };
        if (!Array.isArray(dstState.tasks)) dstState.tasks = [];
        const baseNow = Date.now();
        picked.forEach((t, idx) => {
          const validFiles = (Array.isArray(t.files) ? t.files : [])
            .filter(f => typeof f?.path === 'string' && path.dirname(path.resolve(f.path)) === attachDir && fs.existsSync(f.path))
            .map(f => ({ path: f.path, name: f.name || path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
          const st = keepStatus && K.statuses.includes(t.status) ? t.status : fixedStatus;
          const newTask = {
            id: randomUUID(),
            session: '',
            title: String(t.title || 'Görev').slice(0, 240),
            description: String(t.description || t.title || '').slice(0, 40000),
            files: validFiles,
            folders: [],
            markdownPath: '',
            normalChatId: '',
            plan: Boolean(t.plan),
            depth: t.depth || 'dengeli',
            goal: String(t.goal || '').slice(0, 2000),
            status: st,
            target: '',
            created: baseNow + idx,
            error: '',
            fromProject: curProjName
          };
          dstState.tasks.push(newTask);
          createdIds.push(newTask.id);
        });
        store.save(dstState);
      } finally {
        store.close();
      }

      let movedCount = 0;
      let skippedRunningMove = 0;
      if (p?.removeFromCurrent) {
        const removableIds = new Set();
        for (const t of picked) {
          const normalRunning = Boolean(t.normalChatId && K.normalChat?.runs?.has(t.normalChatId) && (s.normalChats || []).find(c => c.id === t.normalChatId)?.messages?.some(m => m.running && m.kanbanTaskId === t.id));
          if (K.office.runs.has(t.id) || normalRunning) {
            skippedRunningMove++;
            continue;
          }
          K.clearQuota(t);
          removableIds.add(t.id);
          movedCount++;
        }
        if (removableIds.size) {
          s.tasks = s.tasks.filter(k => !removableIds.has(k.id));
          if (Array.isArray(s.roomMessages)) s.roomMessages = s.roomMessages.filter(m => !removableIds.has(m?.taskId));
          K.save();
          K.changed();
        }
      }

      return {
        ok: true,
        count: createdIds.length,
        createdIds,
        movedCount,
        skippedRunningMove,
        targetProjectId: proj.id || '',
        targetProjectName: proj.name || path.basename(proj.folder),
        targetFolder: proj.folder,
        state: K.snapshot()
      };
    },
    sendToWarp: async (p, s, op) => {
      const submit = Boolean(p?.submit);
      const completeStatus = p?.completeStatus === 'Kontrol' ? 'Kontrol' : 'Bitti';
      const mcpNotify = Boolean(p?.mcpNotify && submit);
      const plannedTaskId = K.str(p?.taskId, 80) || (submit ? randomUUID() : '');
      const rawText = K.str(p?.text, 200000);
      const deliveryText = mcpNotify ? appendKanbanMcpTag(rawText, plannedTaskId, completeStatus) : rawText;
      const res = await kanbanTransfer.sendToWarp({
        targetId: K.str(p?.targetId, 80),
        text: deliveryText,
        files: Array.isArray(p?.files) ? p.files : [],
        folders: Array.isArray(p?.folders) ? p.folders : [],
        markdownPath: K.str(p?.markdownPath, 500),
        projectDir: K.root(),
        submit,
        submitKey: p?.submitKey === 'ctrl-enter' ? 'ctrl-enter' : 'enter',
        writeClipboard: v => clipboard.writeText(String(v || '')),
        writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || ''))
      });
      if (res?.ok && res?.submitted) {
        const task = ensureExternalTaskInProgress(s, { ...p, text: rawText }, {
          app: 'warp',
          label: 'Warp',
          targetTitle: res.targetTitle || 'Warp',
          viaMcp: mcpNotify,
          completeStatus,
          plannedTaskId
        });
        res.taskId = task.id;
        res.taskStatus = task.status;
        res.message = (res.message || 'Warp’a gönderildi.') + ' Kart "Yapılıyor" sütununa alındı.';
      }
      return res;
    },
    sendToAntigravity: async (p, s, op) => {
      const submit = Boolean(p?.submit);
      const completeStatus = p?.completeStatus === 'Kontrol' ? 'Kontrol' : 'Bitti';
      const mcpNotify = Boolean(p?.mcpNotify && submit);
      const plannedTaskId = K.str(p?.taskId, 80) || (submit ? randomUUID() : '');
      const rawText = K.str(p?.text, 200000);
      const deliveryText = mcpNotify ? appendKanbanMcpTag(rawText, plannedTaskId, completeStatus) : rawText;
      const res = await kanbanTransfer.sendToAntigravity({
        targetId: K.str(p?.targetId, 80),
        title: K.str(p?.title, 240),
        text: deliveryText,
        files: Array.isArray(p?.files) ? p.files : [],
        folders: Array.isArray(p?.folders) ? p.folders : [],
        markdownPath: K.str(p?.markdownPath, 500),
        projectDir: K.root(),
        newChat: Boolean(p?.newChat),
        submit,
        writeClipboard: v => clipboard.writeText(String(v || '')),
        writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || ''))
      });
      if (res?.ok && res?.submitted) {
        const task = ensureExternalTaskInProgress(s, { ...p, text: rawText }, {
          app: 'antigravity',
          label: 'Antigravity',
          targetTitle: res.targetTitle || 'Antigravity',
          viaMcp: mcpNotify,
          completeStatus,
          plannedTaskId
        });
        res.taskId = task.id;
        res.taskStatus = task.status;
        res.message = (res.message || 'Antigravity’ye gönderildi.') + ' Kart "Yapılıyor" sütununa alındı.';
      }
      return res;
    },
    sendToDesktopApp: async (p, s, op) => {
      const appKey = K.str(p?.app, 20);
      const appLabel = appKey === 'claude' ? 'Claude Desktop' : 'Codex';
      const submit = Boolean(p?.submit);
      const completeStatus = p?.completeStatus === 'Kontrol' ? 'Kontrol' : 'Bitti';
      const mcpNotify = Boolean(p?.mcpNotify && submit && p?.mode !== 'deeplink');
      const plannedTaskId = K.str(p?.taskId, 80) || (submit ? randomUUID() : '');
      const rawText = K.str(p?.text, 200000);
      const deliveryText = mcpNotify ? appendKanbanMcpTag(rawText, plannedTaskId, completeStatus) : rawText;
      const res = await kanbanTransfer.sendToDesktopApp({
        app: appKey,
        mode: p?.mode === 'deeplink' ? 'deeplink' : 'paste',
        title: K.str(p?.title, 240),
        text: deliveryText,
        files: Array.isArray(p?.files) ? p.files : [],
        folders: Array.isArray(p?.folders) ? p.folders : [],
        markdownPath: K.str(p?.markdownPath, 500),
        projectDir: K.root(),
        newChat: Boolean(p?.newChat),
        submit,
        writeClipboard: v => clipboard.writeText(String(v || '')),
        writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || '')),
        openExternal: u => shell.openExternal(u)
      });
      if (res?.ok && res?.submitted) {
        const task = ensureExternalTaskInProgress(s, { ...p, text: rawText }, {
          app: appKey || 'desktop',
          label: appLabel,
          targetTitle: res.targetTitle || appLabel,
          viaMcp: mcpNotify,
          completeStatus,
          plannedTaskId
        });
        res.taskId = task.id;
        res.taskStatus = task.status;
        res.message = (res.message || `${appLabel}’a gönderildi.`) + ' Kart "Yapılıyor" sütununa alındı.';
      }
      return res;
    },
    sendToKatmanTerminal: async (p, s, op) => {
      {
      const termId = K.str(p?.terminalId, 120);
      const term = K.terminals.get(termId);
      if (!term || term.closed) throw Error('Seçilen Katman terminali artık açık değil. Listeyi yenileyip tekrar seç.');
      const files = Array.isArray(p?.files) ? p.files : [];
      const folders = Array.isArray(p?.folders) ? p.folders : [];
      const { images, others } = kanbanTransfer.splitAttachments(files);
      const rawText = K.str(p?.text, 200000);
      const mdPath = K.str(p?.markdownPath, 500);
      const checkPayload = kanbanTransfer.buildDeliveryPayload({ description: rawText, files: others, folders, markdownPath: mdPath, projectDir: K.root() });
      if (!checkPayload.trim() && !images.length) throw Error('Gönderilecek görev metni veya ek boş.');

      const sleepMs = ms => new Promise(r => setTimeout(r, ms));
      let pastedImages = 0;

      // Öncelik 1: Görselleri doğrudan gerçek PNG+Bitmap pano görseli olarak yapıştır (dosya yolu asla yazılmaz!)
      for (const imgFile of images) {
        let copied = false;
        if (process.platform === 'win32') {
          try { copied = await kanbanTransfer.writeImageToClipboardWin32(String(imgFile.path || '')); } catch { }
        }
        if (!copied) {
          try {
            const img = nativeImage.createFromPath(String(imgFile.path || ''));
            if (img && !img.isEmpty()) { clipboard.writeImage(img); copied = true }
          } catch { }
        }
        if (!copied) throw Error(`Görsel panoya kopyalanamadı: ${imgFile.name || path.basename(String(imgFile.path || ''))}`);
        await sleepMs(160);
        if (term.closed) throw Error('Hedef Katman terminali gönderim sırasında kapandı.');
        // Claude Code Windows'ta görsel yapıştırma için Alt+V (\x1bv), diğer CLI'lar Ctrl+V (\x16) kullanır
        const pasteSeq = term.engine === 'claude' ? '\x1bv' : '\x16';
        term.p.write(pasteSeq);
        pastedImages++;
        // CLI'nin Windows panosundan görseli okuması için yeterli bekleme süresi
        await sleepMs(term.engine === 'claude' ? 1200 : 950);
      }

      // Öncelik 2: Metin + görsel olmayan ekler doğrudan PTY'ye yazılır (panodaki görsel bozulmaz!)
      const payload = kanbanTransfer.buildDeliveryPayload({ description: rawText, files: others, folders, markdownPath: mdPath, projectDir: K.root() });
      let pastedText = false;
      if (payload.trim()) {
        await sleepMs(90);
        if (term.closed) throw Error('Hedef Katman terminali gönderim sırasında kapandı.');
        const useBracketed = Boolean(term.engine) || await termDir.hasBusyChild(term.p.pid).catch(() => false);
        const normalized = payload.replace(/\r\n/g, '\n');
        term.p.write(useBracketed ? `\x1b[200~${normalized}\x1b[201~` : normalized.replace(/\n/g, ' '));
        pastedText = true;
      }

      const targetTitle = term.label || term.engine || 'Katman Terminal';
      const completeStatus = p?.completeStatus === 'Kontrol' ? 'Kontrol' : 'Bitti';
      let linkedTask = null;
      if (p?.submit) {
        await sleepMs(200);
        if (!term.closed) {
          linkedTask = ensureExternalTaskInProgress(s, { ...p, text: rawText }, {
            app: 'katman-terminal',
            label: 'Katman Terminal',
            targetTitle,
            terminalId: term.id,
            viaMcp: false,
            completeStatus
          });
          term.linkedTaskId = linkedTask.id;
          term.linkedTaskCompleteStatus = completeStatus;
          if (term.engine) term.submittedAt = Date.now();
          term.p.write('\r');
        }
      }

      const parts = [];
      if (pastedImages > 0) parts.push(`${pastedImages} görsel`);
      if (pastedText) parts.push('görev metni');
      const what = parts.length ? parts.join(' ve ') : 'Görev';
      const extra = others.length > 0 ? ` (${others.length} ek dosya yoluyla eklendi)` : '';
      return {
        ok: true,
        pasted: pastedImages > 0 || pastedText,
        pastedImages,
        pastedText,
        pathFilesCount: others.length,
        submitted: Boolean(p?.submit),
        targetTitle,
        taskId: linkedTask?.id || '',
        taskStatus: linkedTask?.status || '',
        message: p?.submit
          ? `${what} "${targetTitle}" terminaline yapıştırıldı, başlatıldı ve kart "Yapılıyor" sütununa alındı${extra}.`
          : `${what} "${targetTitle}" terminaline doğrudan yapıştırıldı${extra}.`
      };
    }
    },
    deleteReports: async (p, s, op) => {
      {
      if (p?.all) { s.reports = []; return commit({ saveNow: true }); }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek rapor seçilmedi.');
      s.reports = s.reports.filter(r => !ids.has(r.id));
      return commit({ saveNow: true });
    }
    },
    deleteDecisions: async (p, s, op) => {
      {
      const isLive = d => K.office.questions.has(d.id) || K.office.reviews.has(d.id);
      if (p?.all) { s.decisions = s.decisions.filter(isLive); return commit({ saveNow: true }); }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek karar seçilmedi.');
      if (ids.size === 1) {
        const only = s.decisions.find(d => ids.has(d.id));
        if (only && isLive(only)) throw Error('Aktif görevde yanıt veya onay bekleyen karar silinemez.');
      }
      s.decisions = s.decisions.filter(d => !ids.has(d.id) || isLive(d));
      return commit({ saveNow: true });
    }
    },
    deleteFeed: async (p, s, op) => {
      {
      const feedKey = e => e?.id || `${e?.time || 0}:${e?.type || ''}:${e?.title || ''}`;
      const types = Array.isArray(p?.types) && p.types.length ? new Set(p.types.filter(x => typeof x === 'string')) : null;
      if (p?.all) {
        s.feed = types ? s.feed.filter(e => !types.has(e.type)) : [];
        return commit({ saveNow: true });
      }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek kayıt seçilmedi.');
      s.feed = s.feed.filter(e => !ids.has(feedKey(e)));
      return commit({ saveNow: true });
    }
    },
    previewAttachment: async (p, s, op) => {
      { const f = path.resolve(p.path); if (path.dirname(f) !== K.attachDir()) throw Error('Ek bulunamadı.'); return K.preview(f) }
    },
    task: async (p, s, op) => {
      {
      const old = s.tasks.find(v => v.id === p.id); if (old && K.office.runs.has(old.id)) throw Error('Çalışan kart düzenlenemez.');
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const description = K.str(p.description, 40000), title = K.str(p.title, 240) || K.required(description, 100).split('\n')[0];
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = K.inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(K.root(), dir) || '.' }))];
      const session = p.session || old?.session || ''; if (session && !(old?.session === session && old.target === p.target) && !s.sessions.some(v => v.id === session && v.target === p.target)) throw Error('Oturum hedefi geçersiz.');
      const validStatuses = allStatusesFor(s, K.statuses);
      const task = { id: old?.id || randomUUID(), session, title, description, files, folders, markdownPath: K.str(p.markdownPath ?? old?.markdownPath, 500), normalChatId: K.str(p.normalChatId ?? old?.normalChatId, 80), approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval, autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff, autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove, plan: !!p.plan, depth: ['hızlı', 'dengeli', 'derin'].includes(p.depth) ? p.depth : (old?.depth || 'dengeli'), goal: K.str(p.goal, 2000), status: validStatuses.includes(p.status) ? p.status : 'Yapılacak', target: K.str(p.target, 80), created: old?.created || Date.now(), error: old?.error || '', ...(old?.pinned ? { pinned: true } : {}), ...(Number.isFinite(old?.boardOrder) ? { boardOrder: old.boardOrder } : {}), ...(old?.groupId ? { groupId: old.groupId } : {}), ...(old?.externalRun ? { externalRun: old.externalRun } : {}), ...(old?.fromProject ? { fromProject: old.fromProject } : {}), ...(old?.autopilot ? { autopilot: old.autopilot } : {}) };
      const responder = K.str(p.responder, 80); if (responder && responder !== task.target) { if (!s.agents.some(a => a.id === task.target)) throw Error('Ajan değiştirme yalnız bireysel sohbette yapılabilir.'); if (!s.agents.some(a => a.id === responder && a.enabled)) throw Error('Seçilen ajan bulunamadı veya kapalı.'); task.responder = responder }
      const mention = K.str(p.mention, 80); if (mention) { const team = s.teams.find(t => t.id === task.target); if (!team) throw Error('Üye etiketi yalnız takım sohbetinde kullanılabilir.'); if (!team.members.includes(mention) || team.paused?.includes(mention) || !s.agents.some(a => a.id === mention && a.enabled)) throw Error('Etiketlenen üye takımda değil veya kapalı.'); task.mention = mention; if (p.soloConsult === true) task.soloConsult = true }
      if (p.run) {
        const blocker = K.office.workdirBlocker(task, task.target);
        const busy = K.office.isBusy(task, task.target) || K.quotaHeld(task);
        if (p.sendNow && (busy || blocker)) {
          const minQ = s.tasks.filter(k => k.queued).reduce((m, k) => Math.min(m, k.queued), Date.now());
          task.queued = minQ - 1;
          if (blocker) task.waitInfo = blocker; else delete task.waitInfo;
          K.upsert(s.tasks, task);
          const { ids } = K.office.participants(task, task.target);
          const blocking = [...K.office.runs.entries()].filter(([, r]) => ids.some(k => r.ids.includes(k)));
          for (const qTask of s.tasks.filter(k => k.quotaWait && K.engineOf(k) === K.engineOf(task))) K.clearQuota(qTask);
          if (blocking.length) {
            for (const [, r] of blocking) r.ctl.abort();
          } else if (!blocker) {
            K.drainQueue();
          }
          const named = s.sessions.find(v => v.id === session && v.target === task.target && v.auto);
          if (named) { named.name = K.sessionTitle(title); named.auto = false }
          K.changed(); return task.id;
        }
        if (busy || blocker) {
          if (!old?.queued && s.tasks.filter(t => t.queued && t.target === task.target).length >= K.MAX_QUEUED) throw Error('Sırada en fazla ' + K.MAX_QUEUED + ' mesaj bekleyebilir.');
          task.queued = old?.queued || K.nextQueueStamp(s.tasks);
          if (blocker) task.waitInfo = blocker; else delete task.waitInfo;
        } else { delete task.waitInfo; K.runTask(task, task.target) }
      }
      K.upsert(s.tasks, task);
      const named = s.sessions.find(v => v.id === session && v.target === task.target && v.auto);
      if (named) { named.name = K.sessionTitle(title); named.auto = false }
      K.changed(); return task.id
    }
    },
    kanbanSendToCouncil: async (p, s) => {
      const task = s.tasks.find(item => item.id === p.id);
      if (!task) throw Error('Önce kartı kaydet.');
      if (K.office.runs.has(task.id) || task.status === 'Yapılıyor' || task.queued) throw Error('Çalışan veya sıradaki kart Konsey’e gönderilemez.');
      const active = (s.councils || []).find(c => c.sourceTaskId === task.id && K.council.isMainRunning(c.id));
      if (active) throw Error('Bu kart zaten Konsey’de çalışıyor.');
      const files = (p.files || task.files || []).filter(f => typeof f?.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path));
      const folders = (Array.isArray(p.folders) ? p.folders : task.folders || []).map(folder => path.relative(K.root(), K.inside(folder)) || '.');
      const description = K.str(p.description ?? task.councilSourceDescription ?? task.description, 40000);
      const topic = [description || task.title, folders.length ? 'İlgili proje klasörleri: ' + folders.join(', ') : ''].filter(Boolean).join('\n\n');
      const engines = Array.isArray(p.engines) ? [...new Set(p.engines)] : [];
      const c = K.council.create({ title: task.title, topic, participants: engines.map(engine => ({ engine })) });
      K.council.setTopic(c.id, topic, task.title, files);
      c.sourceTaskId = task.id;
      c.sourceTaskDescription = description;
      c.sourceTaskFolders = folders;
      if (p.destination) c.planDestination = p.destination;
      const run = p.start ? K.council.start(c.id) : null;
      K.save(); K.changed();
      if (!p.destination || !run) return { councilId: c.id };
      await run.promise;
      if (K.office.s !== s) throw Error('Proje değişti. Plan Konsey oturumunda kaldı.');
      if (c.phase !== 'done' || !c.finalPlan) throw Error(c.error || 'Konsey nihai plan oluşturamadı.');
      if (!s.tasks.includes(task)) throw Error('Kaynak kart değişti. Plan Konsey oturumunda kaldı.');
      if (p.destination.deliver === 'paste' || !c.consensus || !s.boardAutopilot?.active || s.boardAutopilot?.paused) {
        task.status = 'Beklemede';
        K.save(); K.changed();
        return { councilId: c.id };
      }
      return ops.kanbanApplyCouncilPlan({ id: c.id, destination: p.destination }, s);
    },
    kanbanApplyCouncilPlan: async (p, s) => {
      const c = K.council.find(K.required(p.id, 80));
      if (c.phase !== 'done' || !String(c.finalPlan || '').trim()) throw Error('Konseyin nihai planı hazır değil.');
      const task = c.sourceTaskId ? s.tasks.find(item => item.id === c.sourceTaskId) : null;
      if (c.sourceTaskId && !task) throw Error('Kaynak kart bulunamadı.');
      const dest = p.destination || c.planDestination;
      if (!dest || !['normal', 'agent', 'team'].includes(dest.kind)) throw Error('Bir sohbet hedefi seç.');
      const { kind, targetId, sessionId, engine, model, effort, deliver } = dest;
      if (sessionId && sessionId !== '__new__') {
        const exists = kind === 'normal' ? K.normalChat.list().some(chat => chat.id === sessionId)
          : (s.sessions || []).some(session => session.id === sessionId && session.target === targetId);
        if (!exists) throw Error('Seçilen oturum artık bulunamadı.');
      }
      const paste = deliver === 'paste';
      if (!paste && task && (task.status === 'Yapılıyor' || task.queued || (s.normalChats || []).some(chat => (chat.queue || []).some(item => item.kanbanTaskId === task.id)))) {
        throw Error('Kart zaten çalışıyor veya sırada.');
      }
      const version = Number(c.finalVersion) || 1;
      if (!paste && task && c.appliedPlanVersion === version) throw Error('Bu plan sürümü karta zaten gönderildi.');
      const original = c.sourceTaskDescription ?? task?.description ?? '';
      const plan = String(c.finalPlan).trim();
      const description = K.str(p.editedDraft?.text, 40000) || ('Konseyin nihai planını uygula.\n\n' + (original ? 'Görev:\n' + original.slice(0, 12000) + '\n\n' : '') + 'Nihai plan:\n' + plan).slice(0, 40000);
      const files = p.editedDraft?.files || c.files || task?.files || [];
      const folders = p.editedDraft?.folders || c.sourceTaskFolders || task?.folders || [];
      const result = await ops.kanbanSendToChat({
        id: task?.id, title: task?.title || c.title, kind, targetId, sessionId, engine, model, effort,
        deliver, description, files, folders, plan: false, autoApprove: dest.autoApprove, depth: dest.depth,
        councilSourceDescription: original,
        markdownPath: task?.markdownPath || c.markdownPath || ''
      }, s);
      if (paste) return { ...result, draft: { text: description, files, folders, councilId: c.id } };
      c.appliedTaskId = result.taskId;
      c.appliedPlanVersion = version;
      K.save(); K.changed();
      return result;
    },
    kanbanSendToChat: async (p, s, op) => {
      {
      const old = p.id ? s.tasks.find(v => v.id === p.id) : null;
      if (old && K.office.runs.has(old.id)) throw Error('Çalışan kart yeniden gönderilemez.');
      const files = (p.files || []).filter(f => typeof f.path === 'string' && path.dirname(path.resolve(f.path)) === K.attachDir() && fs.existsSync(f.path)).map(f => ({ path: f.path, name: path.basename(f.path).slice(37), size: fs.statSync(f.path).size }));
      const description = K.str(p.description, 40000);
      if (!description && !files.length) throw Error('Göndermek için önce görev metni yaz veya dosya ekle.');
      const title = K.str(p.title, 240) || (description ? description.split('\n')[0].trim().slice(0, 100) : (files[0]?.name || 'Görev'));
      const folders = [...new Set((Array.isArray(p.folders) ? p.folders : []).map(v => { const dir = K.inside(v); if (!fs.statSync(dir).isDirectory()) throw Error('Klasör bulunamadı.'); return path.relative(K.root(), dir) || '.' }))];
      const kind = ['normal', 'agent', 'team'].includes(p.kind) ? p.kind : 'normal';
      const reqSession = K.str(p.sessionId, 80);
      if (p.deliver === 'paste') {
        // Yalnız hedef oturumu hazırla; görev çalıştırılmaz, metin arayüzde sohbet kutusuna yapıştırılır.
        if (kind === 'normal') {
          let chat = reqSession && reqSession !== '__new__' ? K.normalChat.list().find(c => c.id === reqSession) : null;
          if (!chat) {
            chat = K.normalChat.create({ engine: K.str(p.engine, 40) || undefined, model: K.str(p.model, 200) || undefined, effort: K.str(p.effort, 40) || undefined, title: title.slice(0, 80) }, K.preferences.normalChatDefaults || {});
            K.prewarmNormalChat?.(chat);
          }
          K.save(); K.changed();
          return { kind: 'normal', target: '__normal__', sessionId: chat.id, paste: true, title: chat.title };
        }
        const pasteTarget = K.required(p.targetId, 80);
        if (kind === 'team' ? !s.teams.some(t => t.id === pasteTarget) : !s.agents.some(a => a.id === pasteTarget && a.enabled)) throw Error(kind === 'team' ? 'Seçilen ekip bulunamadı.' : 'Seçilen ajan bulunamadı veya kapalı.');
        let pasteSid = '';
        if (reqSession === '__new__') {
          pasteSid = randomUUID();
          s.sessions ||= [];
          s.sessions.push({ id: pasteSid, target: pasteTarget, name: K.sessionTitle(title), pinned: false, auto: false });
        } else if (reqSession && s.sessions.some(v => v.id === reqSession && v.target === pasteTarget)) pasteSid = reqSession;
        K.save(); K.changed();
        return { kind, target: pasteTarget, sessionId: pasteSid, paste: true };
      }
      const task = {
        id: old?.id || randomUUID(),
        session: '',
        title,
        description,
        files,
        folders,
        markdownPath: K.str(p.markdownPath ?? old?.markdownPath, 500),
        normalChatId: '',
        ...(typeof p.councilSourceDescription === 'string' ? { councilSourceDescription: K.str(p.councilSourceDescription, 40000) } : {}),
        approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval,
        autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff,
        autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove,
        plan: !!p.plan,
        depth: ['hızlı', 'dengeli', 'derin'].includes(p.depth) ? p.depth : (old?.depth || 'dengeli'),
        goal: K.str(p.goal, 2000),
        status: 'Yapılacak',
        target: '',
        created: old?.created || Date.now(),
        error: '',
        ...(old?.pinned ? { pinned: true } : {}),
        ...(Number.isFinite(old?.boardOrder) ? { boardOrder: old.boardOrder } : {}),
        ...(old?.autopilot ? { autopilot: old.autopilot } : {})
      };
      if (kind === 'normal') {
        let chat = reqSession && reqSession !== '__new__' ? K.normalChat.list().find(c => c.id === reqSession) : null;
        if (!chat) {
          chat = K.normalChat.create({
            engine: K.str(p.engine, 40) || undefined,
            model: K.str(p.model, 200) || undefined,
            effort: K.str(p.effort, 40) || undefined,
            title: title.slice(0, 80)
          }, K.preferences.normalChatDefaults || {});
        }
        const willQueue = K.normalChat.isRunning(chat.id);
        task.normalChatId = chat.id;
        task.status = willQueue ? 'Yapılacak' : 'Yapılıyor';
        K.upsert(s.tasks, task);
        K.office.event('task', willQueue ? 'Kanban görevi sohbet sırasına eklendi' : 'Kanban görevi sohbete gönderildi', null, task.id, chat.title || 'Normal CLI', { normalChat: chat.id, engine: chat.engine });
        K.normalChat.send({ id: chat.id, text: description || title, files, folders, plan: !!p.plan, kanbanTaskId: task.id });
        K.save();
        K.changed();
        return { kind: 'normal', target: '__normal__', sessionId: chat.id, taskId: task.id, title: chat.title, queued: willQueue };
      }
      const targetId = K.required(p.targetId, 80);
      if (kind === 'team') {
        if (!s.teams.some(t => t.id === targetId)) throw Error('Seçilen ekip bulunamadı.');
      } else {
        const ag = s.agents.find(a => a.id === targetId);
        if (!ag || !ag.enabled) throw Error('Seçilen ajan bulunamadı veya kapalı.');
      }
      let sid = '';
      if (reqSession === '__new__') {
        sid = randomUUID();
        s.sessions ||= [];
        s.sessions.push({ id: sid, target: targetId, name: K.sessionTitle(title), pinned: false, auto: false });
      } else if (reqSession && s.sessions.some(v => v.id === reqSession && v.target === targetId)) {
        sid = reqSession;
      }
      task.target = targetId;
      task.session = sid;
      const willQueue = K.office.isBusy(task, targetId) || K.quotaHeld(task);
      if (willQueue) {
        if (!old?.queued && s.tasks.filter(t => t.queued && t.target === targetId).length >= K.MAX_QUEUED) throw Error('Sırada en fazla ' + K.MAX_QUEUED + ' mesaj bekleyebilir.');
        task.queued = old?.queued || K.nextQueueStamp(s.tasks);
        task.status = 'Yapılacak';
      } else {
        K.runTask(task, targetId);
      }
      K.upsert(s.tasks, task);
      const named = s.sessions.find(v => v.id === sid && v.target === targetId && v.auto);
      if (named) { named.name = K.sessionTitle(title); named.auto = false }
      K.save();
      K.changed();
      return { kind, target: targetId, sessionId: sid, taskId: task.id, queued: willQueue };
    }
    },
    escalateToTeam: async (p, s, op) => {
      {
      const teamId = K.required(p.teamId, 80), session = K.str(p.session, 80), taskId = K.required(p.taskId, 80), note = K.str(p.note, 4000);
      const pkg = buildSoloHandoffPackage(s, teamId, session, taskId);
      const escalatedFrom = { ...pkg, note, preferSameAgent: p.preferSameAgent === true };
      const title = ('Takıma devir: ' + pkg.agentName + ' çalışması').slice(0, 240);
      const description = [
        `${pkg.agentName} (${pkg.roleName}) tarafından tek başına yürütülen çalışma takıma yönlendirildi.`,
        note ? `Kullanıcı notu: ${note}` : 'Takım lideri yapılan işlemleri, test sonuçlarını ve raporu inceleyerek sonraki adımları belirlesin.'
      ].join('\n');
      const task = { id: randomUUID(), session, title, description, files: [], folders: [], approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : undefined, autoHandoff: true, autoApprove: !!p.autoApprove, plan: !!p.plan, goal: '', status: 'Yapılacak', target: teamId, created: Date.now(), error: '', escalatedFrom };
      if (K.office.isBusy(task, teamId) || K.quotaHeld(task)) {
        if (s.tasks.filter(t => t.queued && t.target === teamId).length >= K.MAX_QUEUED) throw Error('Sırada en fazla ' + K.MAX_QUEUED + ' mesaj bekleyebilir.');
        task.queued = Date.now();
      } else K.runTask(task, teamId);
      K.upsert(s.tasks, task);
      K.changed(); return task.id
    }
    },
    pinTask: async (p, s, op) => {
      {
        const t = s.tasks.find(x => x.id === p?.id);
        if (!t) throw Error('Kart bulunamadı.');
        t.pinned = !t.pinned;
        const laneItems = sortLaneTasks(s.tasks, t.status);
        laneItems.forEach((item, idx) => { item.boardOrder = idx; });
        return commit({ saveNow: true });
      }
    },
    move: async (p, s, op) => {
      {
        const t = s.tasks.find(t => t.id === p.id);
        const validStatuses = allStatusesFor(s, K.statuses);
        if (!t || K.office.runs.has(t.id) || !validStatuses.includes(p.status)) throw Error('Kart taşınamadı.');
        const targetId = typeof p.targetId === 'string' && p.targetId !== t.id ? p.targetId : '';
        const position = p.position === 'after' ? 'after' : 'before';
        const statusChanged = t.status !== p.status;
        if (statusChanged && p.status !== 'Yapılıyor') endTaskTiming(t);
        t.status = p.status;
        if (typeof p.groupId === 'string') {
          const nextGid = p.groupId.trim();
          if (!nextGid) delete t.groupId;
          else if ((s.taskGroups || []).some(g => g && g.id === nextGid)) t.groupId = nextGid;
        }
        const laneList = sortLaneTasks(s.tasks, p.status).filter(x => x.id !== t.id);
        if (targetId) {
          const targetIdx = laneList.findIndex(x => x.id === targetId);
          if (targetIdx >= 0) {
            const targetCard = laneList[targetIdx];
            t.pinned = Boolean(targetCard.pinned);
            const insertAt = position === 'after' ? targetIdx + 1 : targetIdx;
            laneList.splice(insertAt, 0, t);
          } else {
            laneList.unshift(t);
          }
        } else if (statusChanged) {
          const firstUnpinned = laneList.findIndex(x => !x.pinned);
          const insertAt = t.pinned ? 0 : (firstUnpinned < 0 ? laneList.length : firstUnpinned);
          laneList.splice(insertAt, 0, t);
        } else {
          laneList.push(t);
        }
        laneList.forEach((item, idx) => { item.boardOrder = idx; });
        return commit({ saveNow: true });
      }
    },
    run: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === p.id); if (!t) throw Error('Kart bulunamadı.'); K.runTask(t, p.target || t.target); return commit(); }
    },
    recover: async (p, s, op) => {
      {
      // Startup offer for tasks cut off by a crash/close: resume all or dismiss.
      const list = s.tasks.filter(t => t.interrupted && t.status === 'Beklemede' && !K.office.runs.has(t.id));
      for (const t of list) { delete t.interrupted; if (p.mode === 'all' && t.target) K.runTask(t, t.target, { resume: true }) }
      return commit();
    }
    },
    resume: async (p, s, op) => {
      {
      const t = s.tasks.find(t => t.id === K.required(p.id, 80));
      if (!t) throw Error('Kart bulunamadı.');
      if (!t.target) throw Error('Kartın sahibi yok.');
      if (K.office.runs.has(t.id)) throw Error('Kart zaten çalışıyor.');
      const blocker = K.office.workdirBlocker(t, t.target);
      if (blocker) throw Error(`Ortak klasörde başka bir oturum yazıyor (${blocker.holderSession}). O işlem bitince devam edebilir veya oturumu yalıtabilirsin.`);
      delete t.interrupted; K.clearQuota(t); K.runTask(t, t.target, { resume: true }); return commit();
    }
    },
    quotaCancel: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === K.required(p.id, 80)); if (!t?.quotaWait) throw Error('Kota bekleyen görev bulunamadı.'); K.clearQuota(t); t.error = 'Kota beklemesi iptal edildi. ' + t.error.slice(0, 300); K.drainQueue(); return commit(); }
    },
    stop: async (p, s, op) => {
      K.office.runs.get(p.id)?.ctl.abort(); return commit();
    },
    taskSteer: async (p, s, op) => {
      return K.office.steerTask(K.required(p.task, 80), K.required(p.text, 1000));
    },
    leaderNote: async (p, s, op) => {
      await K.office.leaderNote(K.required(p.task, 80), K.required(p.text, 1000)); return commit();
    },
    jobControl: async (p, s, op) => {
      K.office.jobControl(K.required(p.task, 80), K.required(p.job, 80), K.required(p.action, 10)); return commit();
    },
    unqueue: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === p.id); if (!t?.queued || K.office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.'); s.tasks = s.tasks.filter(k => k.id !== t.id); return commit(); }
    },
    queueMove: async (p, s, op) => {
      {
      const t = s.tasks.find(t => t.id === K.required(p.id, 80));
      if (!t?.queued || K.office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.');
      const group = s.tasks.filter(k => k.queued && k.target === t.target && (k.session || '') === (t.session || '')).sort((a, b) => a.queued - b.queued);
      const idx = group.findIndex(k => k.id === t.id);
      const nextIdx = p.dir === 'up' ? idx - 1 : idx + 1;
      if (idx >= 0 && nextIdx >= 0 && nextIdx < group.length) {
        const tmp = group[idx].queued;
        group[idx].queued = group[nextIdx].queued;
        group[nextIdx].queued = tmp;
        if (group[idx].queued === group[nextIdx].queued) group[nextIdx].queued += 1;
      }
      return commit();
    }
    },
    queueSendNow: async (p, s, op) => {
      {
      const t = s.tasks.find(t => t.id === K.required(p.id, 80));
      if (!t?.queued || K.office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.');
      const minQ = s.tasks.filter(k => k.queued).reduce((m, k) => Math.min(m, k.queued), Date.now());
      t.queued = minQ - 1;
      const { ids } = K.office.participants(t, t.target);
      const blocking = [...K.office.runs.entries()].filter(([, r]) => ids.some(k => r.ids.includes(k)));
      for (const qTask of s.tasks.filter(k => k.quotaWait && K.engineOf(k) === K.engineOf(t))) K.clearQuota(qTask);
      if (blocking.length) {
        for (const [, r] of blocking) r.ctl.abort();
      } else {
        K.drainQueue();
      }
      return commit();
    }
    },
    answer: async (p, s, op) => {
      K.office.answer(p.id, K.required(p.text, 10000)); return commit();
    },
    delegateQuestion: async (p, s, op) => {
      {
      // Ön kontroller hemen hata verir; liderin kararı arka planda beklenir, sonucu olay akışına düşer.
      const key = K.required(p.id, 80), run = K.office.delegateQuestion(key);
      if (s.decisions.find(d => d.id === key)?.status === 'Lider karar veriyor') run.catch(() => {});
      else await run;
      return commit();
    }
    },
    planReview: async (p, s, op) => {
      {
      const d = s.decisions.find(d => d.id === p.decision && d.kind === 'plan'); if (!d || d.task !== p.task) throw Error('Onay bekleyen plan bulunamadı.');
      const jobs = p.action === 'edit' ? (Array.isArray(p.jobs) ? p.jobs.slice(0, 30) : []).map(j => ({ id: K.required(j?.id, 40), agent: K.required(j?.agent, 80), task: K.required(j?.task, 4000), after: (Array.isArray(j?.after) ? j.after : []).slice(0, 30).map(k => K.required(k, 40)) })) : undefined;
      K.office.planReview(d.id, p.action, jobs, K.str(p.note, 4000)); return commit();
    }
    },
    diffReviewGet: async (p, s, op) => {
      const dr = require('../diff-review.cjs');
      const rev = dr.getOrCreateReview(s, K.required(p.key, 120), { files: p.files, title: K.str(p.title, 200), verification: p.verification || null });
      const gate = dr.checkEvidenceGate(rev, { editedCount: rev.files.length, verification: rev.verification });
      return { review: rev, gate };
    },
    diffReviewComment: async (p, s, op) => {
      const dr = require('../diff-review.cjs');
      const rev = dr.getOrCreateReview(s, K.required(p.key, 120), {});
      const comment = dr.addFileComment(rev, { file: p.file, line: p.line, text: p.text, author: p.author || 'Kullanıcı' });
      K.save(); K.changed();
      return { review: rev, comment };
    },
    diffReviewToggleDod: async (p, s, op) => {
      const dr = require('../diff-review.cjs');
      const rev = dr.getOrCreateReview(s, K.required(p.key, 120), {});
      const item = dr.toggleDodItem(rev, K.required(p.dodId, 60), !!p.done);
      const gate = dr.checkEvidenceGate(rev, { editedCount: rev.files.length });
      K.save(); K.changed();
      return { review: rev, item, gate };
    },
    diffReviewRequestChanges: async (p, s, op) => {
      const dr = require('../diff-review.cjs');
      const rev = dr.getOrCreateReview(s, K.required(p.key, 120), {});
      const prompt = dr.buildChangeRequestPrompt(rev, K.str(p.note, 2000));
      K.save(); K.changed();
      return { review: rev, prompt };
    },
    multiRepoDiff: async (p, s, op) => {
      const dr = require('../diff-review.cjs');
      return { repos: dr.scanMultiRepoDiffs(K.root()) };
    },
    decisionCardAnswer: async (p, s, op) => {
      const dc = require('../decision-cards.cjs');
      const card = (s.decisionCards || []).find(c => c.id === K.required(p.id, 40));
      if (!card) throw Error('Karar kartı bulunamadı.');
      dc.answerDecision(card, p.value, { confirmIrreversible: !!p.confirmIrreversible, by: p.by || 'user' });
      K.save(); K.changed();
      return card;
    },
    decisionCardAck: async (p, s, op) => {
      const dc = require('../decision-cards.cjs');
      const card = (s.decisionCards || []).find(c => c.id === K.required(p.id, 40));
      if (!card) throw Error('Karar kartı bulunamadı.');
      dc.acknowledgeDecision(card);
      K.save(); K.changed();
      return card;
    },
    laneAdd: async (p, s, op) => {
      s.customLanes = Array.isArray(s.customLanes) ? s.customLanes : [];
      if (s.customLanes.length >= MAX_CUSTOM_LANES) throw Error(`En fazla ${MAX_CUSTOM_LANES} özel sütun eklenebilir.`);
      const name = normalizeLaneName(p?.name);
      if (!name) throw Error('Sütun adı boş olamaz.');
      const lower = name.toLocaleLowerCase('tr');
      if (allStatusesFor(s, K.statuses).some(x => x.toLocaleLowerCase('tr') === lower)) {
        throw Error('Bu adda bir sütun zaten var.');
      }
      const color = typeof p?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color)
        ? p.color
        : LANE_COLORS[s.customLanes.length % LANE_COLORS.length];
      s.customLanes.push({ id: 'lane-' + randomUUID().slice(0, 8), name, color });
      return commit({ saveNow: true });
    },
    laneRename: async (p, s, op) => {
      s.customLanes = Array.isArray(s.customLanes) ? s.customLanes : [];
      const lane = s.customLanes.find(l => l.id === K.required(p?.id, 60));
      if (!lane) throw Error('Özel sütun bulunamadı (sabit sütunlar yeniden adlandırılamaz).');
      const nextName = normalizeLaneName(p?.name);
      if (!nextName) throw Error('Sütun adı boş olamaz.');
      const lower = nextName.toLocaleLowerCase('tr');
      const dup = allStatusesFor(s, K.statuses).some(x => x !== lane.name && x.toLocaleLowerCase('tr') === lower);
      if (dup) throw Error('Bu adda başka bir sütun zaten var.');
      const oldName = lane.name;
      lane.name = nextName;
      if (typeof p?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color)) lane.color = p.color;
      if (oldName !== nextName) {
        for (const t of s.tasks || []) {
          if (t && t.status === oldName) t.status = nextName;
        }
      }
      return commit({ saveNow: true });
    },
    laneDelete: async (p, s, op) => {
      s.customLanes = Array.isArray(s.customLanes) ? s.customLanes : [];
      const idx = s.customLanes.findIndex(l => l.id === K.required(p?.id, 60));
      if (idx < 0) throw Error('Özel sütun bulunamadı (sabit sütunlar silinemez).');
      const [removed] = s.customLanes.splice(idx, 1);
      for (const t of s.tasks || []) {
        if (t && t.status === removed.name) t.status = 'Yapılacak';
      }
      return commit({ saveNow: true });
    },
    laneReorder: async (p, s, op) => {
      s.customLanes = Array.isArray(s.customLanes) ? s.customLanes : [];
      const idx = s.customLanes.findIndex(l => l.id === K.required(p?.id, 60));
      if (idx < 0) throw Error('Özel sütun bulunamadı.');
      if (p?.dir === 'left' || p?.dir === 'right') {
        const nextIdx = p.dir === 'left' ? idx - 1 : idx + 1;
        if (nextIdx >= 0 && nextIdx < s.customLanes.length) {
          const [item] = s.customLanes.splice(idx, 1);
          s.customLanes.splice(nextIdx, 0, item);
        }
        return commit({ saveNow: true });
      }
      const targetId = K.str(p?.targetId, 60);
      if (targetId && targetId !== s.customLanes[idx].id) {
        const [item] = s.customLanes.splice(idx, 1);
        const tIdx = s.customLanes.findIndex(l => l.id === targetId);
        if (tIdx >= 0) {
          const insertAt = p?.position === 'after' ? tIdx + 1 : tIdx;
          s.customLanes.splice(insertAt, 0, item);
        } else {
          s.customLanes.push(item);
        }
      }
      return commit({ saveNow: true });
    },
    taskGroupCreate: async (p, s, op) => {
      const validStatuses = allStatusesFor(s, K.statuses);
      const lane = validStatuses.includes(p?.lane) ? p.lane : 'Yapılacak';
      const { group, assigned } = createTaskGroup(s, {
        name: p?.name,
        color: p?.color,
        lane,
        taskIds: Array.isArray(p?.taskIds) ? p.taskIds : []
      });
      const state = commit({ saveNow: true });
      return { state, group, assigned };
    },
    taskGroupRename: async (p, s, op) => {
      const group = renameTaskGroup(s, { id: p?.id, name: p?.name, color: p?.color });
      const state = commit({ saveNow: true });
      return { state, group };
    },
    taskGroupDelete: async (p, s, op) => {
      const res = deleteTaskGroup(s, { id: p?.id });
      const state = commit({ saveNow: true });
      return { state, ...res };
    },
    taskGroupToggle: async (p, s, op) => {
      const group = toggleTaskGroup(s, { id: p?.id, lane: p?.lane });
      const state = commit({ saveNow: true });
      return { state, group };
    },
    taskGroupAssign: async (p, s, op) => {
      const res = assignTasksToGroup(s, { ids: Array.isArray(p?.ids) ? p.ids : [p?.id], groupId: p?.groupId });
      const state = commit({ saveNow: true });
      return { state, ...res };
    },
    boardAutopilot: async (p, s, op) => {
      const ap = K.boardAutopilot;
      if (!ap) throw Error('Otonom planlayıcı henüz hazır değil.');
      const sub = String(p?.op || 'status');
      if (sub === 'status') return ap.status();
      if (sub === 'configureTask') {
        const cfg = ap.configureTask(K.required(p?.taskId, 80), p?.config || {});
        return { config: cfg, status: ap.status(), state: K.snapshot() };
      }
      if (sub === 'applyDefaults') {
        const res = ap.applyDefaultsToTodo(p?.config || {}, { onlyUnconfigured: Boolean(p?.onlyUnconfigured) });
        return { ...res, status: ap.status(), state: K.snapshot() };
      }
      if (sub === 'start') {
        const st = ap.start({ onError: p?.onError });
        return { status: st, state: K.snapshot() };
      }
      if (sub === 'pause') {
        const st = ap.pause();
        return { status: st, state: K.snapshot() };
      }
      if (sub === 'resume') {
        const st = ap.resume();
        return { status: st, state: K.snapshot() };
      }
      if (sub === 'stop') {
        const st = ap.stop();
        return { status: st, state: K.snapshot() };
      }
      if (sub === 'setOnError') {
        const st = ap.setOnError(p?.onError);
        return { status: st, state: K.snapshot() };
      }
      throw Error('Geçersiz otonom işlem.');
    },
    decisionCardApply: async (p, s, op) => {
      const dc = require('../decision-cards.cjs');
      const card = (s.decisionCards || []).find(c => c.id === K.required(p.id, 40));
      if (!card) throw Error('Karar kartı bulunamadı.');
      dc.markDecisionApplied(card, K.str(p.evidence, 1000));
      K.save(); K.changed();
      return card;
    },
    permissionCardDecide: async (p, s, op) => {
      const dc = require('../decision-cards.cjs');
      const card = (s.permissionCards || []).find(c => c.id === K.required(p.id, 40));
      if (!card) throw Error('İzin kartı bulunamadı.');
      dc.decidePermissionCard(card, K.required(p.decision, 30), { by: 'user' });
      if (card.state === 'approved_session' && K.mcpBridge) {
        K.mcpBridge.recordSessionApproval(card.sessionKey, card.toolName);
      }
      K.save(); K.changed();
      return card;
    },
  };
  return ops;
}

function cardBlockText(t) {
  const title = String(t?.title || '').trim();
  const desc = String(t?.description || '').trim();
  if (!desc) return title;
  if (!title) return desc;
  const lowTitle = title.toLocaleLowerCase('tr');
  const lowDesc = desc.toLocaleLowerCase('tr');
  if (lowDesc === lowTitle || lowDesc.startsWith(lowTitle + '\n') || lowDesc.startsWith(lowTitle + ' —') || lowDesc.startsWith(lowTitle + ':')) {
    return desc;
  }
  return `${title}\n${desc}`;
}

function mergeTaskCards(tasks, ids, opts = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const uniqueIds = [...new Set((Array.isArray(ids) ? ids : []).map(x => String(x || '').trim()).filter(Boolean))];
  if (uniqueIds.length < 2) throw Error('Birleştirmek için en az 2 kart seçmelisin.');
  const byId = new Map(list.map(t => [t.id, t]));
  const isRunning = typeof opts.isRunning === 'function' ? opts.isRunning : () => false;
  const picked = [];
  let skippedRunning = 0;
  for (const id of uniqueIds) {
    const t = byId.get(id);
    if (!t) continue;
    if (isRunning(t)) { skippedRunning++; continue; }
    picked.push(t);
  }
  if (picked.length < 2) {
    throw Error(skippedRunning > 0
      ? 'Çalışan kartlar birleştirilemez. Birleştirmek için en az 2 durgun kart seç.'
      : 'Birleştirmek için en az 2 geçerli kart bulunamadı.');
  }
  const first = picked[0];
  const mergedDescription = picked.map(cardBlockText).filter(Boolean).join('\n\n').slice(0, 120000);
  const customTitle = String(opts.title || '').trim().slice(0, 240);
  const mergedTitle = customTitle || String(first.title || '').trim() || `Birleşik görev (${picked.length} kart)`;
  const mergedStatus = String(opts.status || '').trim() || first.status || 'Yapılacak';

  // Tüm görseller ve ek dosyalar seçim sırasıyla, yol bazlı tekilleştirilerek birleştirilir.
  const files = [];
  const seenFiles = new Set();
  for (const t of picked) {
    for (const f of (Array.isArray(t.files) ? t.files : [])) {
      const key = String(f?.path || f?.name || '').trim();
      if (!key || seenFiles.has(key)) continue;
      seenFiles.add(key);
      files.push({ ...f });
    }
  }

  // Klasörler seçim sırasıyla tekilleştirilir.
  const folders = [];
  const seenFolders = new Set();
  for (const t of picked) {
    for (const dir of (Array.isArray(t.folders) ? t.folders : [])) {
      const key = String(dir || '').trim();
      if (!key || seenFolders.has(key)) continue;
      seenFolders.add(key);
      folders.push(key);
    }
  }

  const goals = [...new Set(picked.map(t => String(t.goal || '').trim()).filter(Boolean))];
  const mergedGoal = goals.join('\n\n').slice(0, 4000);
  const anyPinned = picked.some(t => Boolean(t.pinned));
  const keepOriginals = Boolean(opts.keepOriginals);
  const makeId = typeof opts.makeId === 'function' ? opts.makeId : () => randomUUID();

  const merged = {
    id: makeId(),
    session: '',
    title: mergedTitle,
    description: mergedDescription,
    files,
    folders,
    markdownPath: '',
    normalChatId: '',
    approval: first.approval,
    autoHandoff: first.autoHandoff,
    autoApprove: first.autoApprove,
    plan: picked.some(t => Boolean(t.plan)),
    depth: first.depth || 'dengeli',
    goal: mergedGoal,
    status: mergedStatus,
    target: '',
    created: Date.now(),
    error: '',
    ...(anyPinned ? { pinned: true } : {}),
    ...(Number.isFinite(first.boardOrder) ? { boardOrder: first.boardOrder } : {})
  };

  if (keepOriginals) {
    return {
      merged,
      tasks: [...list, merged],
      removed: [],
      removedIds: new Set(),
      mergedCount: picked.length,
      skippedRunning
    };
  }

  const removedIds = new Set(picked.map(t => t.id));
  const firstIdx = list.findIndex(t => t.id === first.id);
  const nextTasks = [];
  let inserted = false;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (i === firstIdx && !inserted) {
      nextTasks.push(merged);
      inserted = true;
    }
    if (!removedIds.has(t.id)) nextTasks.push(t);
  }
  if (!inserted) nextTasks.push(merged);

  return {
    merged,
    tasks: nextTasks,
    removed: picked,
    removedIds,
    mergedCount: picked.length,
    skippedRunning
  };
}

module.exports = { create, sortLaneTasks, appendKanbanMcpTag, kanbanMcpTargets, readKanbanMcpTargetStatus, installKanbanMcpTarget, transferTaskToProjectStore, allStatusesFor, LANE_COLORS, mergeTaskCards, createTaskGroup, renameTaskGroup, deleteTaskGroup, toggleTaskGroup, assignTasksToGroup };

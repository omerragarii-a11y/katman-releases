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

function create(K) {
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
      { const t = s.tasks.find(t => t.id === p.id); if (!t || K.office.runs.has(t.id)) throw Error('Çalışan veya bulunamayan kart silinemez.'); K.clearQuota(t); s.tasks = s.tasks.filter(k => k.id !== p.id); return; }
    },
    deleteTasks: async (p, s, op) => {
      {
      const { toDelete, remaining } = K.planBulkTaskDelete(s.tasks, p?.ids, K.office.runs, {
        normalChats: s.normalChats,
        normalChatRuns: K.normalChat?.runs
      });
      for (const t of toDelete) K.clearQuota(t);
      s.tasks = remaining;
      return;
    }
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
    sendToWarp: async (p, s, op) => {
      return kanbanTransfer.sendToWarp({
      targetId: K.str(p?.targetId, 80),
      text: K.str(p?.text, 200000),
      files: Array.isArray(p?.files) ? p.files : [],
      folders: Array.isArray(p?.folders) ? p.folders : [],
      markdownPath: K.str(p?.markdownPath, 500),
      projectDir: K.root(),
      submit: Boolean(p?.submit),
      submitKey: p?.submitKey === 'ctrl-enter' ? 'ctrl-enter' : 'enter',
      writeClipboard: v => clipboard.writeText(String(v || '')),
      writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || ''))
    });
    },
    sendToAntigravity: async (p, s, op) => {
      return kanbanTransfer.sendToAntigravity({
      targetId: K.str(p?.targetId, 80),
      title: K.str(p?.title, 240),
      text: K.str(p?.text, 200000),
      files: Array.isArray(p?.files) ? p.files : [],
      folders: Array.isArray(p?.folders) ? p.folders : [],
      markdownPath: K.str(p?.markdownPath, 500),
      projectDir: K.root(),
      newChat: Boolean(p?.newChat),
      submit: Boolean(p?.submit),
      writeClipboard: v => clipboard.writeText(String(v || '')),
      writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || ''))
    });
    },
    sendToDesktopApp: async (p, s, op) => {
      return kanbanTransfer.sendToDesktopApp({
      app: K.str(p?.app, 20),
      mode: p?.mode === 'deeplink' ? 'deeplink' : 'paste',
      title: K.str(p?.title, 240),
      text: K.str(p?.text, 200000),
      files: Array.isArray(p?.files) ? p.files : [],
      folders: Array.isArray(p?.folders) ? p.folders : [],
      markdownPath: K.str(p?.markdownPath, 500),
      projectDir: K.root(),
      newChat: Boolean(p?.newChat),
      submit: Boolean(p?.submit),
      writeClipboard: v => clipboard.writeText(String(v || '')),
      writeImageClipboard: fp => kanbanTransfer.writeImageToClipboardWin32(String(fp || '')),
      openExternal: u => shell.openExternal(u)
    });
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

      if (p?.submit) {
        await sleepMs(200);
        if (!term.closed) {
          if (term.engine) term.submittedAt = Date.now();
          term.p.write('\r');
        }
      }

      const parts = [];
      if (pastedImages > 0) parts.push(`${pastedImages} görsel`);
      if (pastedText) parts.push('görev metni');
      const what = parts.length ? parts.join(' ve ') : 'Görev';
      const extra = others.length > 0 ? ` (${others.length} ek dosya yoluyla eklendi)` : '';
      const targetTitle = term.label || term.engine || 'Katman Terminal';
      return {
        ok: true,
        pasted: pastedImages > 0 || pastedText,
        pastedImages,
        pastedText,
        pathFilesCount: others.length,
        submitted: Boolean(p?.submit),
        targetTitle,
        message: p?.submit
          ? `${what} "${targetTitle}" terminaline doğrudan yapıştırıldı ve başlatıldı${extra}.`
          : `${what} "${targetTitle}" terminaline doğrudan yapıştırıldı${extra}.`
      };
    }
    },
    deleteReports: async (p, s, op) => {
      {
      if (p?.all) { s.reports = []; K.save(); return; }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek rapor seçilmedi.');
      s.reports = s.reports.filter(r => !ids.has(r.id));
      K.save(); return;
    }
    },
    deleteDecisions: async (p, s, op) => {
      {
      const isLive = d => K.office.questions.has(d.id) || K.office.reviews.has(d.id);
      if (p?.all) { s.decisions = s.decisions.filter(isLive); K.save(); return; }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek karar seçilmedi.');
      if (ids.size === 1) {
        const only = s.decisions.find(d => ids.has(d.id));
        if (only && isLive(only)) throw Error('Aktif görevde yanıt veya onay bekleyen karar silinemez.');
      }
      s.decisions = s.decisions.filter(d => !ids.has(d.id) || isLive(d));
      K.save(); return;
    }
    },
    deleteFeed: async (p, s, op) => {
      {
      const feedKey = e => e?.id || `${e?.time || 0}:${e?.type || ''}:${e?.title || ''}`;
      const types = Array.isArray(p?.types) && p.types.length ? new Set(p.types.filter(x => typeof x === 'string')) : null;
      if (p?.all) {
        s.feed = types ? s.feed.filter(e => !types.has(e.type)) : [];
        K.save(); return;
      }
      const ids = new Set((Array.isArray(p?.ids) ? p.ids : [p?.id]).filter(x => typeof x === 'string' && x));
      if (!ids.size) throw Error('Silinecek kayıt seçilmedi.');
      s.feed = s.feed.filter(e => !ids.has(feedKey(e)));
      K.save(); return;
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
      const task = { id: old?.id || randomUUID(), session, title, description, files, folders, markdownPath: K.str(p.markdownPath ?? old?.markdownPath, 500), normalChatId: K.str(p.normalChatId ?? old?.normalChatId, 80), approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval, autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff, autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove, plan: !!p.plan, depth: ['hızlı', 'dengeli', 'derin'].includes(p.depth) ? p.depth : (old?.depth || 'dengeli'), goal: K.str(p.goal, 2000), status: K.statuses.includes(p.status) ? p.status : 'Yapılacak', target: K.str(p.target, 80), created: old?.created || Date.now(), error: old?.error || '' };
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
      const task = {
        id: old?.id || randomUUID(),
        session: '',
        title,
        description,
        files,
        folders,
        markdownPath: K.str(p.markdownPath ?? old?.markdownPath, 500),
        normalChatId: '',
        approval: ['read', 'write', 'full'].includes(p.approval) ? p.approval : old?.approval,
        autoHandoff: typeof p.autoHandoff === 'boolean' ? p.autoHandoff : old?.autoHandoff,
        autoApprove: typeof p.autoApprove === 'boolean' ? p.autoApprove : old?.autoApprove,
        plan: !!p.plan,
        depth: ['hızlı', 'dengeli', 'derin'].includes(p.depth) ? p.depth : (old?.depth || 'dengeli'),
        goal: K.str(p.goal, 2000),
        status: 'Yapılacak',
        target: '',
        created: old?.created || Date.now(),
        error: ''
      };
      if (kind === 'normal') {
        let chat = reqSession && reqSession !== '__new__' ? K.normalChat.list().find(c => c.id === reqSession) : null;
        if (!chat) {
          chat = K.normalChat.create({
            engine: K.str(p.engine, 40) || undefined,
            model: K.str(p.model, 200) || undefined,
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
    move: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === p.id); if (!t || K.office.runs.has(t.id) || !K.statuses.includes(p.status)) throw Error('Kart taşınamadı.'); t.status = p.status; return; }
    },
    run: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === p.id); if (!t) throw Error('Kart bulunamadı.'); K.runTask(t, p.target || t.target); return; }
    },
    recover: async (p, s, op) => {
      {
      // Startup offer for tasks cut off by a crash/close: resume all or dismiss.
      const list = s.tasks.filter(t => t.interrupted && t.status === 'Beklemede' && !K.office.runs.has(t.id));
      for (const t of list) { delete t.interrupted; if (p.mode === 'all' && t.target) K.runTask(t, t.target, { resume: true }) }
      return;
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
      delete t.interrupted; K.clearQuota(t); K.runTask(t, t.target, { resume: true }); return;
    }
    },
    quotaCancel: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === K.required(p.id, 80)); if (!t?.quotaWait) throw Error('Kota bekleyen görev bulunamadı.'); K.clearQuota(t); t.error = 'Kota beklemesi iptal edildi. ' + t.error.slice(0, 300); K.drainQueue(); return; }
    },
    stop: async (p, s, op) => {
      K.office.runs.get(p.id)?.ctl.abort(); return;
    },
    taskSteer: async (p, s, op) => {
      return K.office.steerTask(K.required(p.task, 80), K.required(p.text, 1000));
    },
    leaderNote: async (p, s, op) => {
      K.office.leaderNote(K.required(p.task, 80), K.required(p.text, 1000)); return;
    },
    jobControl: async (p, s, op) => {
      K.office.jobControl(K.required(p.task, 80), K.required(p.job, 80), K.required(p.action, 10)); return;
    },
    unqueue: async (p, s, op) => {
      { const t = s.tasks.find(t => t.id === p.id); if (!t?.queued || K.office.runs.has(t.id)) throw Error('Sırada bekleyen mesaj bulunamadı.'); s.tasks = s.tasks.filter(k => k.id !== t.id); return; }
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
      return;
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
      return;
    }
    },
    answer: async (p, s, op) => {
      K.office.answer(p.id, K.required(p.text, 10000)); return;
    },
    delegateQuestion: async (p, s, op) => {
      {
      // Ön kontroller hemen hata verir; liderin kararı arka planda beklenir, sonucu olay akışına düşer.
      const key = K.required(p.id, 80), run = K.office.delegateQuestion(key);
      if (s.decisions.find(d => d.id === key)?.status === 'Lider karar veriyor') run.catch(() => {});
      else await run;
      return;
    }
    },
    planReview: async (p, s, op) => {
      {
      const d = s.decisions.find(d => d.id === p.decision && d.kind === 'plan'); if (!d || d.task !== p.task) throw Error('Onay bekleyen plan bulunamadı.');
      const jobs = p.action === 'edit' ? (Array.isArray(p.jobs) ? p.jobs.slice(0, 30) : []).map(j => ({ id: K.required(j?.id, 40), agent: K.required(j?.agent, 80), task: K.required(j?.task, 4000), after: (Array.isArray(j?.after) ? j.after : []).slice(0, 30).map(k => K.required(k, 40)) })) : undefined;
      K.office.planReview(d.id, p.action, jobs, K.str(p.note, 4000)); return;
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

module.exports = { create };

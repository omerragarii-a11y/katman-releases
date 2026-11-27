// Hafıza, bahçıvan ve hafıza araçları: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const { app, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { engines, scanCapabilities, execute } = require('../engine.cjs');
const memory = require('../memory.cjs');
const memoryTools = require('../memory-tools.cjs');
const gardener = require('../gardener.cjs');

function create(K) {
  const ops = {
    memoryMcp: async (p, s, op) => {
      { s.memoryMcp ||= []; const name = K.required(p.name, 48); if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name)) throw Error('Sunucu adı harf ile başlamalı.'); if (p.remove) s.memoryMcp = s.memoryMcp.filter(x => x.name !== name); else { const u = new URL(K.required(p.url, 2048)); if (u.protocol !== 'https:' || u.username || u.password || u.search) throw Error('Kimlik bilgisi içermeyen bir HTTPS MCP adresi gir.'); s.memoryMcp = s.memoryMcp.filter(x => x.name !== name).concat({ name, url: u.href }) } if (memory.read(K.root()).active) memory.change(K.root(), m => { m.mcp = s.memoryMcp }); K.changed(); return }
    },
    memory: async (p, s, op) => {
      return memory.open(K.root());
    },
    gardenStats: async (p, s, op) => {
      return { ...gardener.stats(K.root()), superseded: gardener.superseded(K.root()), running: K.gardenJob.running && K.gardenJob.project === K.root(), job: K.gardenStatus(K.root()) };
    },
    gardenStatus: async (p, s, op) => {
      return K.gardenStatus(K.root());
    },
    gardenDismiss: async (p, s, op) => {
      { if (!K.gardenJob.running) { K.gardenJob.result = null; K.gardenJob.error = ''; K.gardenJob.steps = []; K.gardenJob.activity = ''; K.changed() } return K.gardenStatus(K.root()) }
    },
    gardenSummary: async (p, s, op) => {
      {
      if (K.gardenJob.running) throw Error('Bahçıvan zaten arka planda çalışıyor.');
      const engine = K.required(p.engine, 20); if (!engines[engine]) throw Error('Geçersiz motor.');
      const dir = K.root();
      const opts = { engine, model: K.str(p.model, 120), effort: K.str(p.effort, 40), ...(Number(p.targetTokens) ? { targetTokens: Number(p.targetTokens) } : {}) };
      const ctrl = new AbortController();
      const kind = op === 'gardenAnalyze' ? 'analyze' : 'summary';
      Object.assign(K.gardenJob, {
        ctrl, running: true, kind, project: dir, engine, model: opts.model,
        startedAt: Date.now(), finishedAt: 0, activity: kind === 'analyze' ? 'Bahçıvan analizi başlatılıyor…' : 'Proje özeti hazırlanıyor…',
        steps: [{ time: Date.now(), title: 'Başlatıldı', detail: (engines[engine]?.name || engine) + (opts.model ? ' · ' + opts.model : ''), line: 'Başlatıldı · ' + (engines[engine]?.name || engine) }],
        result: null, error: ''
      });
      const timer = setTimeout(() => ctrl.abort(), K.GARDEN_TIMEOUT);
      const onActivity = detail => {
        if (!K.gardenJob.running) return;
        if (detail?.info) K.pushGardenStep(detail.info.title || 'CLI', detail.info.text || '');
        else if (detail?.focus) K.pushGardenStep('Odak', detail.focus);
        else if (typeof detail === 'string') K.pushGardenStep('İşlem', detail);
      };
      K.changed();
      (async () => {
        try {
          if (kind === 'analyze') {
            const res = await gardener.analyze(dir, dir, execute, opts, ctrl.signal, onActivity);
            K.gardenJob.result = res;
            K.pushGardenStep('Plan hazır', `${res.total} işlem önerildi${res.tokenEstimate ? ` · tahmini ${Math.round(res.tokenEstimate.beforeTokens / 100) / 10}K → ${Math.round(res.tokenEstimate.afterTokens / 100) / 10}K token` : ''}`);
          } else {
            await gardener.summarize(dir, dir, execute, opts, ctrl.signal, onActivity);
            K.refreshFootprints(dir);
            K.pushGardenStep('Özet hazır', 'Proje özeti Gelen kutusuna eklendi.');
          }
        } catch (err) {
          K.gardenJob.error = ctrl.signal.aborted ? 'Bahçıvan durduruldu.' : String(err?.message || err);
          K.pushGardenStep(ctrl.signal.aborted ? 'Durduruldu' : 'Hata', K.gardenJob.error);
        } finally {
          clearTimeout(timer);
          K.gardenJob.running = false;
          K.gardenJob.ctrl = null;
          K.gardenJob.finishedAt = Date.now();
          K.changed();
        }
      })();
      return K.gardenStatus(dir);
    }
    },
    gardenCancel: async (p, s, op) => {
      { K.gardenJob.ctrl?.abort(); return K.gardenStatus(K.root()) }
    },
    gardenApply: async (p, s, op) => {
      { if (!p.plan || typeof p.plan !== 'object') throw Error('Plan gerekli.'); const r = gardener.apply(K.root(), p.plan); K.gardenJob.result = null; K.gardenJob.error = ''; K.refreshFootprints(K.root()); K.changed(); return r }
    },
    gardenUndo: async (p, s, op) => {
      { const r = gardener.undo(K.root()); K.refreshFootprints(K.root()); K.changed(); return r }
    },
    memoryGlobal: async (p, s, op) => {
      { const g = memory.globalRoot(app.getPath('userData')); return p.op ? memory.action(g, p.op, p) : memory.open(g) }
    },
    memoryShare: async (p, s, op) => {
      { const n = memory.read(K.root()).notes.find(n => n.id === p.id); if (!n) throw Error('Geçersiz not.'); const g = memory.globalRoot(app.getPath('userData')); if (!memory.read(g).active) memory.action(g, 'init', {}); return memory.action(g, 'add', { title: n.title, body: n.body, type: n.type, tags: n.tags, source: path.basename(K.root()) }) }
    },
    memoryCli: async (p, s, op) => {
      return p.engine ? memory.linkCli(K.root(), String(p.engine)) : memory.cliStatus(K.root());
    },
    memoryExport: async (p, s, op) => {
      { const m = memory.read(K.root()); if (!m.active) throw Error('Önce proje hafızasını başlat.'); const r = await dialog.showSaveDialog(K.win, { defaultPath: path.join(app.getPath('downloads'), 'katman-hafiza-' + path.basename(K.root()) + '.' + (p.format === 'json' ? 'json' : 'md')), filters: p.format === 'json' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: 'Markdown', extensions: ['md'] }] }); if (r.canceled) return null; fs.writeFileSync(r.filePath, p.format === 'json' ? JSON.stringify(m.notes, null, 2) : fs.readFileSync(path.join(memory.location(K.root()), 'MEMORY.md'), 'utf8')); return r.filePath }
    },
    memoryAction: async (p, s, op) => {
      {
      const m = memory.action(K.root(), p.op, p);
      const syncMemFlags = (item, taskId) => {
        const pendingCnt = m.notes.filter(n => n.task === taskId && n.status === 'pending').length;
        const activeCnt = m.notes.filter(n => n.task === taskId && n.status === 'active').length;
        item.memoryPending = pendingCnt > 0;
        if (item.memoryResult || pendingCnt > 0 || activeCnt > 0) {
          item.memoryResult = {
            ...(item.memoryResult || {}),
            status: pendingCnt > 0 ? 'pending' : activeCnt > 0 ? 'saved' : 'none',
            pending: pendingCnt,
            added: activeCnt || item.memoryResult?.added || 0
          };
        }
      };
      for (const r of s.reports) syncMemFlags(r, r.task);
      for (const nc of s.normalChats || []) for (const msg of nc.messages || []) {
        if (msg.memoryPending || msg.memoryResult) syncMemFlags(msg, msg.id);
      }
      K.refreshFootprints(K.root()); K.changed(); return m;
    }
    },
    memorySaveReport: async (p, s, op) => {
      {
      const dir = K.root();
      const current = memory.read(dir);
      if (!current.active) return { active: false, auto: false, extracted: 0, added: 0, existing: 0, pending: 0, activeAdded: 0, pendingAdded: 0, alreadySaved: false };
      const sameText = (a, b) => String(a || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr') === String(b || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
      if (p.mode === 'normal') {
        const nc = (s.normalChats || []).find(c => c.id === p.chatId);
        const msg = nc?.messages?.find(x => x.id === p.messageId);
        if (!msg?.text) throw Error('Yanıt bulunamadı.');
        const title = nc.title || 'Normal sohbet';
        const res = memory.suggest(dir, { id: msg.id, title }, msg.text, [], { author: { engine: msg.engine || nc.engine, agent: 'Normal sohbet' }, confidence: 50 });
        msg.memoryPending = res.pending > 0;
        const alreadySaved = res.extracted === 0 && memory.read(dir).notes.some(n => sameText(n.body, msg.text));
        if (res.added > 0) K.refreshFootprints(dir);
        K.save(); K.changed();
        return { ...res, alreadySaved, title, text: msg.text, source: 'Normal sohbet', taskId: msg.id };
      }
      const msg = (s.messages || []).find(v => v.id === p.messageId);
      if (!msg?.text) throw Error('Yanıt bulunamadı.');
      const task = msg.task ? s.tasks.find(t => t.id === msg.task) : null;
      const report = msg.task ? s.reports.findLast(r => r.task === msg.task) : null;
      const team = s.teams.find(t => t.id === msg.target);
      const agent = s.agents.find(a => a.id === msg.who);
      const lastForTask = msg.task ? (s.messages || []).findLast(v => v.task === msg.task && v.who !== 'user') : null;
      const isFinalReport = Boolean(report && lastForTask?.id === msg.id);
      const rawText = isFinalReport ? report.text : msg.text;
      const decisions = isFinalReport ? s.decisions : [];
      const isLead = Boolean(team && agent && agent.id === team.lead && !(task?.soloAgent || task?.mention));
      const roleName = isLead ? 'Takım lideri' : s.roles.find(r => r.id === agent?.role)?.name;
      const taskRef = { id: task?.id || msg.id, title: task?.title || 'Sohbet yanıtı' };
      const res = memory.suggest(dir, taskRef, rawText, decisions, { author: agent && { engine: agent.engine, agent: agent.name, role: roleName }, confidence: isLead ? 80 : 60 });
      if (report) report.memoryPending = memory.read(dir).notes.some(n => n.task === report.task && n.status === 'pending');
      const alreadySaved = res.extracted === 0 && memory.read(dir).notes.some(n => sameText(n.body, rawText));
      if (res.added > 0) K.refreshFootprints(dir);
      K.save(); K.changed();
      return { ...res, alreadySaved, title: taskRef.title, text: rawText, source: agent?.name || 'Ajan', taskId: task?.id || msg.id };
    }
    },
    memoryFolder: async (p, s, op) => {
      {
      const dir = p.id ? memoryTools.folder(K.root(), p.id) : memory.location(K.root());
      if (!fs.existsSync(dir)) throw Error('Bu klasör henüz oluşmadı.');
      const error = await shell.openPath(dir); if (error) throw Error(error); return
    }
    },
    memoryGraph: async (p, s, op) => {
      return memoryTools.graphData(K.root(), p.id);
    },
    memoryPlugins: async (p, s, op) => {
      return memoryTools.list(K.root()).map(t => ({ ...t, auto: (s.autoIndexes || []).includes(t.id) }));
    },
    memoryToolsScan: async (p, s, op) => {
      return memoryTools.scanProject(K.root());
    },
    memoryToolsUnify: async (p, s, op) => {
      {
      const res = await memoryTools.unifyProject(K.root(), {
        linkTools: Array.isArray(p?.linkTools) ? p.linkTools : [],
        dedupeTools: Array.isArray(p?.dedupeTools) ? p.dedupeTools : [],
        mergeMemories: Array.isArray(p?.mergeMemories) ? p.mergeMemories : [],
        archiveExternal: Boolean(p?.archiveExternal)
      });
      for (const ek of Object.keys(K.engineData)) { try { const caps = scanCapabilities(ek, K.root()); K.engineData[ek] = { ...K.engineData[ek], ...caps } } catch { } }
      K.changed();
      return res;
    }
    },
    memoryToolsDetect: async (p, s, op) => {
      return memoryTools.detect(K.root(), null, !!p.force);
    },
    memoryToolsCheckAll: async (p, s, op) => {
      return memoryTools.checkUpdatesAll(K.root(), Array.isArray(p?.ids) ? p.ids : null);
    },
    memoryToolsBulkUpgrade: async (p, s, op) => {
      {
      const res = await memoryTools.bulkUpgrade(K.root(), Array.isArray(p?.ids) ? p.ids : []);
      for (const ek of Object.keys(K.engineData)) { try { const caps = scanCapabilities(ek, K.root()); K.engineData[ek] = { ...K.engineData[ek], ...caps } } catch { } }
      K.changed();
      return res;
    }
    },
    memoryToolsBulkIndex: async (p, s, op) => {
      {
      const res = await memoryTools.bulkIndex(K.root(), Array.isArray(p?.ids) ? p.ids : []);
      K.changed();
      return res;
    }
    },
    memoryToolVerify: async (p, s, op) => {
      {
      const dir = K.root();
      const scope = ['project', 'global', 'both'].includes(p?.scope) ? p.scope : 'both';
      if (p?.all) return memoryTools.verifyAll(dir, scope);
      if (!memoryTools.tools.includes(p?.id)) throw Error('Geçersiz araç.');
      return memoryTools.verify(dir, p.id, scope);
    }
    },
    memoryTool: async (p, s, op) => {
      {
      const dir = K.root(), k = p.id; if (!memoryTools.tools.includes(k)) throw Error('Geçersiz araç.');
      const progress = job => job.finally(() => K.changed());
      if (p.mode === 'auto') { if (memoryTools.NON_INDEX_TOOLS.has(k) || !memoryTools.state(dir)[k]?.linked) throw Error('İndeks aracı bağla.'); s.autoIndexes = (s.autoIndexes || []).filter(v => v !== k); if (p.value) s.autoIndexes.push(k); K.changed(); return }
      if (p.mode === 'unlink') { s.autoIndexes = (s.autoIndexes || []).filter(v => v !== k); memoryTools.unlink(dir, k); K.changed(); return }
      if (p.mode === 'index') return progress(memoryTools.index(dir, k));
      if (p.mode === 'install') return progress(memoryTools.install(dir, k, { scope: ['project', 'global', 'auto'].includes(p.scope) ? p.scope : 'auto', engines: Array.isArray(p.engines) ? p.engines : [], reinstall: Boolean(p.reinstall), profile: K.str(p.profile, 40) || 'default' }).then(res => { for (const ek of Object.keys(K.engineData)) { try { const caps = scanCapabilities(ek, dir); K.engineData[ek] = { ...K.engineData[ek], ...caps } } catch { } } return res }));
      if (p.mode === 'update') return progress(memoryTools.update(dir, k));
      if (p.mode === 'upgrade') return progress(memoryTools.upgradeTool(dir, k).then(res => { for (const ek of Object.keys(K.engineData)) { try { const caps = scanCapabilities(ek, dir); K.engineData[ek] = { ...K.engineData[ek], ...caps } } catch { } } return res }));
      if (p.mode === 'cancel') return memoryTools.cancel(dir, k);
      if (p.mode === 'check') return memoryTools.checkUpdate(dir, k);
      throw Error('Geçersiz eklenti işlemi.')
    }
    },
    projectInstruction: async (p, s, op) => {
      if (!Array.isArray(s.projectInstructions)) s.projectInstructions = [];
      const norm = v => String(v || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
      const collectSessions = () => {
        const globalSet = new Set(s.projectInstructions.map(x => norm(x.text)));
        const out = [];
        for (const nc of (s.normalChats || [])) {
          const txt = String(nc?.instruction || '').trim();
          if (!txt) continue;
          out.push({
            kind: 'normal',
            id: nc.id,
            name: nc.title || 'Normal CLI',
            text: txt,
            updatedAt: nc.updatedAt || nc.createdAt || 0,
            alreadyGlobal: globalSet.has(norm(txt))
          });
        }
        for (const sess of (s.sessions || [])) {
          const txt = String(sess?.instruction || '').trim();
          if (!txt) continue;
          const team = (s.teams || []).find(t => t.id === sess.target);
          const agent = (s.agents || []).find(a => a.id === sess.target);
          const targetName = team?.name || agent?.name || 'Sohbet';
          out.push({
            kind: team ? 'team' : 'agent',
            id: sess.id,
            target: sess.target,
            name: `${targetName} · ${sess.name || 'Oturum'}`,
            text: txt,
            updatedAt: sess.updatedAt || sess.created || 0,
            alreadyGlobal: globalSet.has(norm(txt))
          });
        }
        return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      };
      const subOp = String(p?.op || 'list');
      if (subOp === 'list') {
        return { items: s.projectInstructions, sessionInstructions: collectSessions() };
      }
      const { randomUUID } = require('node:crypto');
      const now = Date.now();
      if (subOp === 'add' || subOp === 'promote') {
        const text = K.str(p?.text, 4000).trim();
        if (!text) throw Error('Talimat metni boş olamaz.');
        const title = K.str(p?.title, 120).trim();
        const fromSession = K.str(p?.fromSession, 120).trim();
        const existing = s.projectInstructions.find(x => norm(x.text) === norm(text));
        if (existing) {
          existing.enabled = true;
          existing.updatedAt = now;
          if (title && !existing.title) existing.title = title;
          K.save(); K.changed();
          return { items: s.projectInstructions, sessionInstructions: collectSessions(), duplicate: true, item: existing };
        }
        const item = {
          id: randomUUID(),
          title: title || (fromSession ? fromSession.slice(0, 80) : text.split('\n')[0].slice(0, 60)),
          text,
          enabled: true,
          ...(fromSession ? { fromSession } : {}),
          createdAt: now,
          updatedAt: now
        };
        s.projectInstructions.unshift(item);
        K.save(); K.changed();
        return { items: s.projectInstructions, sessionInstructions: collectSessions(), promoted: subOp === 'promote', item };
      }
      if (subOp === 'edit') {
        const item = s.projectInstructions.find(x => x.id === K.required(p?.id, 60));
        if (!item) throw Error('Talimat bulunamadı.');
        const text = K.str(p?.text, 4000).trim();
        if (!text) throw Error('Talimat metni boş olamaz.');
        item.title = K.str(p?.title, 120).trim() || text.split('\n')[0].slice(0, 60);
        item.text = text;
        item.updatedAt = now;
        K.save(); K.changed();
        return { items: s.projectInstructions, sessionInstructions: collectSessions(), item };
      }
      if (subOp === 'toggle') {
        const item = s.projectInstructions.find(x => x.id === K.required(p?.id, 60));
        if (!item) throw Error('Talimat bulunamadı.');
        item.enabled = typeof p?.enabled === 'boolean' ? p.enabled : !item.enabled;
        item.updatedAt = now;
        K.save(); K.changed();
        return { items: s.projectInstructions, sessionInstructions: collectSessions(), item };
      }
      if (subOp === 'delete') {
        const idToDel = K.required(p?.id, 60);
        s.projectInstructions = s.projectInstructions.filter(x => x.id !== idToDel);
        K.save(); K.changed();
        return { items: s.projectInstructions, sessionInstructions: collectSessions() };
      }
      throw Error('Geçersiz talimat işlemi.');
    },
  };
  ops.gardenAnalyze = ops.gardenSummary;
  return ops;
}

module.exports = { create };

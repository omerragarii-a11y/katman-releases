// Asistan plan yürütücüsü: main.cjs içinden taşınan asistan plan yürütme fonksiyonları.
// K, main.cjs'in canlı bağlamıdır (getter/setter).
const { app, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { engines } = require('../engine.cjs');
const memory = require('../memory.cjs');
const assistantMod = require('../assistant.cjs');
const todoMod = require('../todo-planner.cjs');

function create(K) {
  async function waitForTerminalResult(term, { timeoutMs = 55000, idleSettleMs = 4200, minWaitMs = 2400 } = {}) {
    const { stripVTControlCharacters } = require('node:util');
    if (!term) return { completed: false, stillRunning: false, exitCode: null, output: '' };
    const startedAt = Date.now();
    let lastLen = String(term.output || '').length;
    let lastGrowthAt = startedAt;
  
    if (term.closed) {
      return {
        completed: true,
        stillRunning: false,
        exitCode: term.exitCode ?? 0,
        output: stripVTControlCharacters(term.output || '')
      };
    }
  
    return await new Promise(resolve => {
      let settled = false;
      const finish = (completed) => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        clearTimeout(hardTimer);
        resolve({
          completed,
          stillRunning: !term.closed,
          exitCode: term.closed ? (term.exitCode ?? 0) : null,
          output: stripVTControlCharacters(term.output || '')
        });
      };
  
      void Promise.resolve(term.finished).then(() => {
        setTimeout(() => finish(true), 120);
      }, () => finish(true));
  
      const poll = setInterval(() => {
        if (term.closed) return finish(true);
        const now = Date.now();
        const curLen = String(term.output || '').length;
        if (curLen > lastLen) {
          lastLen = curLen;
          lastGrowthAt = now;
        }
        if (lastLen > 60 && (now - startedAt) >= minWaitMs + idleSettleMs && (now - lastGrowthAt) >= idleSettleMs) {
          const clean = stripVTControlCharacters(term.output || '');
          if (/(?:listening|ready in|local:|http:\/\/localhost|http:\/\/127\.0\.0\.1|watching for|compiled successfully|server running)/i.test(clean)) {
            return finish(false);
          }
        }
      }, 300);
  
      const hardTimer = setTimeout(() => finish(Boolean(term.closed)), timeoutMs);
    });
  }

  async function executeSingleAssistantItem(s, a, item) {
    const norm = v => String(v || '').trim().toLocaleLowerCase('tr');
    const findTask = q => {
      const nq = norm(q);
      if (!nq) return null;
      return s.tasks.find(t => !t.queued && norm(t.title) === nq)
        || s.tasks.find(t => !t.queued && (norm(t.title).includes(nq) || nq.includes(norm(t.title))));
    };
    const findAgent = q => {
      const nq = norm(q);
      if (!nq) return null;
      return s.agents.find(ag => norm(ag.name) === nq) || s.agents.find(ag => norm(ag.name).includes(nq) || nq.includes(norm(ag.name)));
    };
    const findTeam = q => {
      const nq = norm(q);
      if (!nq) return null;
      return s.teams.find(tm => norm(tm.name) === nq) || s.teams.find(tm => norm(tm.name).includes(nq) || nq.includes(norm(tm.name)));
    };
    const findOperation = (ops, q) => {
      const list = Array.isArray(ops) ? ops : [];
      const nq = norm(q);
      if (!list.length) return null;
      if (!nq) return list[0];
      const exact = list.find(o => norm(o.name) === nq || norm(o.command) === nq);
      if (exact) return exact;
      const partial = list.find(o => norm(o.name).includes(nq) || nq.includes(norm(o.name)) || (o.command && (norm(o.command).includes(nq) || nq.includes(norm(o.command)))));
      if (partial) return partial;
      const tokens = nq.split(/[^a-zçğıöşü0-9]+/iu).filter(t => t.length >= 2);
      if (!tokens.length) return null;
      let best = null, bestHits = 0;
      for (const o of list) {
        const hay = norm(`${o.name} ${o.command || ''}`);
        const hits = tokens.filter(t => hay.includes(t)).length;
        if (hits > bestHits) { bestHits = hits; best = o; }
      }
      return bestHits > 0 ? best : null;
    };
    const profilesMod = require('../profiles.cjs');
    const { stripVTControlCharacters } = require('node:util');
    let navPage = '';
    let uiEffect = null;
    item.status = 'running';
    K.changed();
    try {
      const act = item.action || { type: 'checklist_only', params: {} };
      const pr = act.params || {};
      if (act.type === 'board_task') {
        const targetByName = pr.targetName ? (findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || '') : '';
        const newTask = {
          id: randomUUID(), session: '',
          title: K.str(pr.title || item.title, 240),
          description: K.str(pr.description || item.detail || item.title, 10000),
          files: [], folders: [],
          status: K.statuses.includes(pr.status) ? pr.status : 'Yapılacak',
          target: targetByName, created: Date.now(), error: ''
        };
        s.tasks.push(newTask);
        navPage = 'tasks';
        item.resultMessage = `Görev panosundaki "${newTask.status}" sütununa "${newTask.title}" kartını oluşturdum ve kaydettim.`;
      } else if (act.type === 'move_task') {
        const tk = findTask(pr.titleQuery || item.title);
        if (!tk) throw Error('Taşınacak pano kartı bulunamadı.');
        tk.status = K.statuses.includes(pr.status) ? pr.status : 'Bitti';
        navPage = 'tasks';
        item.resultMessage = `"${tk.title}" kartı "${tk.status}" sütununa taşındı.`;
      } else if (act.type === 'update_task') {
        const tk = findTask(pr.titleQuery || item.title);
        if (!tk) throw Error('Düzenlenecek pano kartı bulunamadı.');
        if (pr.newTitle) tk.title = K.str(pr.newTitle, 240);
        if (pr.description) tk.description = K.str(pr.description, 10000);
        if (K.statuses.includes(pr.status)) tk.status = pr.status;
        if (pr.targetName) tk.target = findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || tk.target;
        navPage = 'tasks';
        item.resultMessage = `"${tk.title}" kartı güncellendi.`;
      } else if (act.type === 'delete_task') {
        const tk = findTask(pr.titleQuery || item.title);
        if (!tk) throw Error('Silinecek pano kartı bulunamadı.');
        if (K.office.runs.has(tk.id)) throw Error('Çalışan kart silinemez.');
        s.tasks = s.tasks.filter(x => x.id !== tk.id);
        navPage = 'tasks';
        item.resultMessage = `"${tk.title}" kartı panodan silindi.`;
      } else if (act.type === 'send_task_to_chat') {
        const tk = findTask(pr.titleQuery || item.title);
        if (!tk) throw Error('Sohbete gönderilecek pano kartı bulunamadı.');
        const tId = pr.targetName ? (findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || '') : tk.target;
        if (tId) {
          tk.target = tId;
          K.runTask(tk, tId);
          item.resultMessage = `"${tk.title}" kartı sohbete gönderilip başlatıldı.`;
        } else {
          const nc = s.normalChats?.[0] || K.normalChat.create({ engine: assistantMod.pickBestEngine(K.engineData, a.engine) });
          K.normalChat.send({ id: nc.id, text: tk.title + (tk.description ? '\n\n' + tk.description : ''), files: tk.files || [], folders: tk.folders || [], plan: !!tk.plan, kanbanTaskId: tk.id });
          item.resultMessage = `"${tk.title}" kartı Normal CLI sohbetine gönderildi.`;
        }
        navPage = 'chat';
      } else if (act.type === 'create_agent') {
        const chosenEng = engines[pr.engine] ? pr.engine : assistantMod.pickBestEngine(K.engineData, a.engine);
        let roleId = String(pr.role || 'dev').toLowerCase();
        const tmpl = profilesMod.roleTemplates.find(r => r.id === roleId);
        if (!s.roles.some(r => r.id === roleId) && !tmpl) roleId = 'dev';
        if (roleId === 'lead') roleId = 'dev';
        if (tmpl && !s.roles.some(r => r.id === roleId)) s.roles.push({ ...tmpl });
        const existingNames = new Set(s.agents.map(ag => norm(ag.name)));
        const fallbackNames = ['Deniz', 'Selin', 'Kaan', 'Elif', 'Mert', 'Ada', 'Bora', 'Ece'];
        const agName = K.str(pr.name, 48) || fallbackNames.find(n => !existingNames.has(norm(n))) || ('Ajan ' + (s.agents.length + 1));
        const ag = profilesMod.agentProfile(s, { role: roleId, access: 'full', description: K.str(pr.description || item.detail, 500) }, {
          id: randomUUID(), name: agName, engine: chosenEng, role: roleId, floor: 1,
          model: K.str(pr.model, 160), effort: K.str(pr.effort, 40), fast: '', enabled: true, disabled: []
        });
        ag.scope = 'project';
        s.agents.push(ag);
        navPage = 'agents';
        item.resultMessage = `Ajan oluşturuldu: ${ag.name} (${engines[ag.engine]?.name || ag.engine})`;
      } else if (act.type === 'update_agent') {
        const ag = findAgent(pr.name || item.title);
        if (!ag) throw Error('Düzenlenecek ajan bulunamadı.');
        if (pr.newName) ag.name = K.str(pr.newName, 48);
        if (pr.engine && engines[pr.engine]) ag.engine = pr.engine;
        if (typeof pr.model === 'string' && pr.model.trim()) ag.model = K.str(pr.model, 160);
        if (typeof pr.effort === 'string' && pr.effort.trim()) ag.effort = K.str(pr.effort, 40);
        if (pr.role && (s.roles.some(r => r.id === pr.role) || profilesMod.roleTemplates.some(r => r.id === pr.role))) ag.role = pr.role;
        if (typeof pr.enabled === 'boolean') ag.enabled = pr.enabled;
        navPage = 'agents';
        item.resultMessage = `${ag.name} ajanı güncellendi.`;
      } else if (act.type === 'delete_agent') {
        const ag = findAgent(pr.name || item.title);
        if (!ag) throw Error('Silinecek ajan bulunamadı.');
        if (K.office.busy.has(ag.id)) throw Error('Çalışan ajan silinemez.');
        s.agents = s.agents.filter(x => x.id !== ag.id);
        for (const tm of s.teams) tm.members = (tm.members || []).filter(mid => mid !== ag.id);
        navPage = 'agents';
        item.resultMessage = `${ag.name} ajanı silindi.`;
      } else if (act.type === 'create_team') {
        const tName = K.str(pr.name || item.title, 60) || 'Yeni Takım';
        const lead = (pr.leadName && findAgent(pr.leadName)) || s.agents.find(ag => ag.enabled) || null;
        if (!lead) throw Error('Takım oluşturmak için önce en az bir ajan olmalı.');
        const memberIds = [lead.id];
        for (const mn of (Array.isArray(pr.memberNames) ? pr.memberNames : [])) {
          const hit = findAgent(mn);
          if (hit && !memberIds.includes(hit.id)) memberIds.push(hit.id);
        }
        s.teams.push({ id: randomUUID(), name: tName, description: K.str(pr.description || item.detail, 400), floor: 1, lead: lead.id, members: memberIds, paused: [], workspace: 'shared', scope: 'project' });
        navPage = 'agents';
        item.resultMessage = 'Takım oluşturuldu: ' + tName;
      } else if (act.type === 'update_team') {
        const tm = findTeam(pr.name || item.title);
        if (!tm) throw Error('Düzenlenecek takım bulunamadı.');
        if (pr.newName) tm.name = K.str(pr.newName, 60);
        for (const mn of (Array.isArray(pr.addMembers) ? pr.addMembers : [])) {
          const hit = findAgent(mn);
          if (hit && !tm.members.includes(hit.id)) tm.members.push(hit.id);
        }
        for (const mn of (Array.isArray(pr.removeMembers) ? pr.removeMembers : [])) {
          const hit = findAgent(mn);
          if (hit && hit.id !== tm.lead) tm.members = tm.members.filter(x => x !== hit.id);
        }
        if (pr.leadName) {
          const hit = findAgent(pr.leadName);
          if (hit) { if (!tm.members.includes(hit.id)) tm.members.push(hit.id); tm.lead = hit.id; }
        }
        navPage = 'agents';
        item.resultMessage = `${tm.name} takımı güncellendi.`;
      } else if (act.type === 'delete_team') {
        const tm = findTeam(pr.name || item.title);
        if (!tm) throw Error('Silinecek takım bulunamadı.');
        s.teams = s.teams.filter(x => x.id !== tm.id);
        navPage = 'agents';
        item.resultMessage = `${tm.name} takımı silindi.`;
      } else if (act.type === 'run_terminal') {
        const cmd = K.str(pr.command || '', 2000);
        const tid = 'asst-term-' + randomUUID().slice(0, 6);
        const lbl = K.str(pr.label || (cmd ? cmd.slice(0, 36) : 'Asistan Terminal'), 60);
        const term = K.makeTerminal(tid, lbl, cmd, { cwd: K.root() });
        navPage = 'terminal';
        if (cmd && (pr.waitForResult || pr.readOutput)) {
          item.resultMessage = `"${lbl}" komutu çalıştırılıyor, bitmesini bekliyorum…`;
          K.changed();
          const waitRes = await waitForTerminalResult(term, { timeoutMs: 55000 });
          const spoken = assistantMod.summarizeCommandOutput(lbl, waitRes);
          item.commandSummary = spoken;
          item.commandOutput = String(waitRes.output || '').slice(-1500);
          item.resultMessage = spoken;
        } else {
          item.resultMessage = cmd ? `Terminalde "${cmd.slice(0, 80)}" komutunu çalıştırdım.` : 'Yeni terminal açtım.';
        }
      } else if (act.type === 'read_terminal_output') {
        const list = [...K.terminals.values()];
        const lq = norm(pr.labelQuery || '');
        const hit = (lq ? list.findLast(t => norm(t.label).includes(lq) || norm(t.id).includes(lq)) : null) || list.at(-1) || null;
        if (!hit) throw Error('Okunacak açık veya yakın zamanda çalışmış terminal bulunamadı.');
        const cleanOut = stripVTControlCharacters(hit.output || '');
        const spoken = assistantMod.summarizeCommandOutput(hit.label || 'Terminal', {
          completed: Boolean(hit.closed),
          stillRunning: !hit.closed,
          exitCode: hit.closed ? (hit.exitCode ?? 0) : null,
          output: cleanOut
        });
        navPage = 'terminal';
        item.commandSummary = spoken;
        item.commandOutput = cleanOut.slice(-1500);
        item.resultMessage = spoken;
      } else if (act.type === 'git_action') {
        const op = String(pr.op || 'status');
        const { execFileSync } = require('node:child_process');
        const runGit = args => execFileSync('git', args, { cwd: K.root(), encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim();
        if (op === 'stage') { runGit(['add', '-A']); item.resultMessage = 'Tüm değişiklikler commit için hazırlandı.'; }
        else if (op === 'commit') { runGit(['add', '-A']); runGit(['commit', '-m', K.str(pr.message || item.title, 200)]); item.resultMessage = 'Değişiklikler commit edildi.'; }
        else if (op === 'push') { runGit(['push']); item.resultMessage = 'Değişiklikler uzak depoya gönderildi (push).'; }
        else if (op === 'stash') { runGit(['stash', 'push', '-m', K.str(pr.message || 'asistan', 120)]); item.resultMessage = 'Değişiklikler zulaya alındı (stash).'; }
        else if (op === 'branch' && pr.branchName) { runGit(['checkout', '-b', K.str(pr.branchName, 80)]); item.resultMessage = 'Yeni dal oluşturuldu: ' + pr.branchName; }
        else { const st = runGit(['status', '--short']); item.resultMessage = st ? `${st.split('\n').length} değişen dosya var.` : 'Çalışma ağacı temiz.'; }
        navPage = 'git';
      } else if (act.type === 'switch_project') {
        const proj = (K.preferences.projects || []).find(pj => norm(pj.name) === norm(pr.projectName) || norm(pj.name).includes(norm(pr.projectName)));
        if (!proj || !fs.existsSync(proj.folder)) throw Error('İstenen kayıtlı proje bulunamadı.');
        K.setProject(proj.folder);
        K.preferences.folder = proj.folder;
        K.savePreferences();
        item.resultMessage = `Projeye geçildi: ${proj.name}`;
      } else if (act.type === 'remove_project') {
        const list = Array.isArray(K.preferences.projects) ? K.preferences.projects : [];
        const q = norm(pr.projectName || item.title);
        const proj = list.find(pj => norm(pj.name) === q) || list.find(pj => q && (norm(pj.name).includes(q) || q.includes(norm(pj.name))));
        if (!proj) throw Error('Çalışma alanında kaldırılacak proje bulunamadı.');
        K.preferences.projects = list.filter(pj => pj.id !== proj.id);
        if (K.preferences.folder === proj.folder) {
          const next = K.preferences.projects.find(pj => fs.existsSync(pj.folder));
          if (next) { K.setProject(next.folder); K.preferences.folder = next.folder; }
        }
        K.savePreferences();
        navPage = 'projects';
        item.resultMessage = `"${proj.name}" projesini çalışma alanından kaldırdım.`;
      } else if (act.type === 'add_project') {
        const folderPath = K.str(pr.folder || '', 600);
        if (folderPath && !pr.openOnly && fs.existsSync(folderPath)) {
          const list = Array.isArray(K.preferences.projects) ? K.preferences.projects : [];
          const pName = K.str(pr.name || path.basename(folderPath), 80);
          const rec = { id: randomUUID(), name: pName, folder: folderPath, description: K.str(pr.description || '', 500), operations: [] };
          K.preferences.projects = [...list, rec];
          K.savePreferences();
          navPage = 'projects';
          item.resultMessage = `"${pName}" projesini çalışma alanına ekledim.`;
        } else {
          navPage = 'projects';
          uiEffect = {
            type: 'fillUi',
            page: 'projects',
            openAction: 'projectEdit',
            openTrigger: 'Proje ekle',
            fields: [
              ...(pr.name ? [{ field: 'name', value: K.str(pr.name, 80) }] : []),
              ...(pr.description ? [{ field: 'description', value: K.str(pr.description, 500) }] : [])
            ],
            submit: false
          };
          item.resultMessage = pr.name
            ? `Proje ekle penceresini açtım ve adını "${pr.name}" olarak doldurdum. Şu an ekranda açık görebilirsin.`
            : 'Proje ekle penceresini açtım. Şu an ekranda açık görebilirsin.';
        }
      } else if (act.type === 'rename_session') {
        const newName = K.str(pr.newName || pr.title || '', 80);
        if (!newName) throw Error('Yeni sohbet adı belirtilmedi.');
        const tq = norm(pr.titleQuery || '');
        const ncList = Array.isArray(s.normalChats) ? s.normalChats : [];
        let hitNc = tq ? ncList.find(c => norm(c.title) === tq || norm(c.title).includes(tq)) : ncList[0];
        if (hitNc) {
          hitNc.title = newName;
          hitNc.updated = Date.now();
          navPage = 'chat';
          uiEffect = { type: 'openNormalChat', id: hitNc.id };
          item.resultMessage = `Sohbetin adını "${newName}" olarak güncelledim.`;
        } else {
          const sessList = Array.isArray(s.sessions) ? s.sessions : [];
          const hitSess = (tq ? sessList.find(x => norm(x.name).includes(tq)) : sessList[0]) || null;
          if (!hitSess) throw Error('Yeniden adlandırılacak sohbet oturumu bulunamadı.');
          hitSess.name = newName;
          navPage = 'chat';
          item.resultMessage = `Oturumun adını "${newName}" olarak güncelledim.`;
        }
      } else if (act.type === 'fill_ui') {
        if (pr.page) navPage = String(pr.page).trim();
        const fields = Array.isArray(pr.fields) ? pr.fields.slice(0, 12).map(f => ({
          field: K.str(f?.field || f?.name || f?.label || '', 80),
          value: K.str(f?.value ?? '', 2000),
          kind: K.str(f?.kind || '', 24)
        })).filter(f => f.field) : [];
        uiEffect = {
          type: 'fillUi',
          page: navPage,
          tab: K.str(pr.tab || '', 60),
          openAction: K.str(pr.openAction || '', 60),
          openTrigger: K.str(pr.openTrigger || '', 80),
          openCardQuery: K.str(pr.openCardQuery || '', 100),
          fields,
          submit: Boolean(pr.submit),
          submitLabel: K.str(pr.submitLabel || '', 60)
        };
        const fieldSummary = fields.map(f => `${f.field}="${f.value.slice(0, 40)}"`).join(', ');
        item.resultMessage = pr.submit
          ? `Form alanlarını doldurup kaydettim${fieldSummary ? ` (${fieldSummary})` : ''}.`
          : `${pr.openTrigger ? `"${pr.openTrigger}" penceresini açtım` : 'Formu hazırladım'}${fieldSummary ? ` ve ${fieldSummary} bilgisini girdim` : ''}. Şu an ekranda açık, görebilirsin.`;
      } else if (act.type === 'close_modal') {
        uiEffect = { type: 'closeModal' };
        item.resultMessage = 'Açık pencereyi kapattım.';
      } else if (act.type === 'add_note') {
        s.notebook = Array.isArray(s.notebook) ? s.notebook : [];
        const note = { id: randomUUID(), title: K.str(pr.title || item.title, 120), body: K.str(pr.body || item.detail || item.title, 20000), updated: Date.now(), created: Date.now() };
        s.notebook.unshift(note);
        item.resultMessage = 'Not defterine kaydedildi: ' + note.title;
      } else if (act.type === 'add_memory') {
        if (!memory.read(K.root()).active) memory.action(K.root(), 'init', {});
        memory.action(K.root(), 'add', { title: K.str(pr.title || item.title, 120), body: K.str(pr.body || item.detail || item.title, 4000), type: ['Karar', 'Ders', 'Bilgi'].includes(pr.type) ? pr.type : 'Bilgi', tags: ['asistan'] });
        K.refreshFootprints(K.root());
        item.resultMessage = 'Proje hafızasına kaydedildi.';
      } else if (act.type === 'send_chat') {
        const msgText = K.str(pr.text || item.detail || item.title, 12000);
        const target = pr.targetName ? (findTeam(pr.targetName)?.id || findAgent(pr.targetName)?.id || '') : '';
        if (target) {
          const tk = { id: randomUUID(), session: '', title: msgText.split('\n')[0].slice(0, 100), description: msgText, files: [], folders: [], status: 'Yapılacak', target, created: Date.now(), error: '' };
          s.tasks.push(tk);
          K.runTask(tk, target);
          item.resultMessage = 'Sohbete gönderildi ve başlatıldı.';
        } else {
          const nc = s.normalChats?.[0] || K.normalChat.create({ engine: engines[pr.engine] ? pr.engine : assistantMod.pickBestEngine(K.engineData, a.engine) });
          K.normalChat.send({ id: nc.id, text: msgText });
          item.resultMessage = 'Normal CLI sohbetine gönderildi.';
        }
        navPage = 'chat';
      } else if (act.type === 'todos_to_board') {
        const tp = todoMod.ensureTodoState(s);
        const pool = pr.includeCompleted ? tp.tasks : tp.tasks.filter(t => !t.completed);
        if (!pool.length) throw Error('To-Do List’te taşınacak aktif görev bulunamadı.');
        const mode = pr.mode === 'per_task' && pool.length > 1 ? 'per_task' : 'single';
        const now = Date.now();
        if (mode === 'per_task') {
          for (const td of pool) {
            const fmt = todoMod.formatTodosForSend([td]);
            s.tasks.push({ id: randomUUID(), session: '', title: fmt.title || td.title.slice(0, 240), description: fmt.description || td.title, files: [], folders: [], status: 'Yapılacak', target: '', created: now, error: '' });
            td.sentCount = (Number(td.sentCount) || 0) + 1;
            td.lastSentTo = 'Görev Panosu';
          }
          item.resultMessage = `To-Do List’teki ${pool.length} görev ayrı Yapılacak kartları olarak Görev Panosuna eklendi.`;
        } else {
          const fmt = todoMod.formatTodosForSend(pool);
          const title = K.str(pr.title || fmt.title || `To-Do Görevleri (${pool.length})`, 240);
          s.tasks.push({ id: randomUUID(), session: '', title, description: fmt.description || title, files: [], folders: [], status: 'Yapılacak', target: '', created: now, error: '' });
          for (const td of pool) { td.sentCount = (Number(td.sentCount) || 0) + 1; td.lastSentTo = 'Görev Panosu'; }
          item.resultMessage = `To-Do List’teki ${pool.length} görev tek bir yeni Yapılacak kartına taşındı: ${title}`;
        }
        navPage = 'tasks';
      } else if (act.type === 'create_normal_chat') {
        const chosenEng = engines[pr.engine] ? pr.engine : assistantMod.pickBestEngine(K.engineData, a.engine, pr.model);
        const nc = K.normalChat.create({
          engine: chosenEng,
          model: K.str(pr.model, 160),
          effort: K.str(pr.effort, 40) || 'medium',
          title: K.str(pr.title, 80) || ''
        });
        const msgText = K.str(pr.text || item.detail || '', 16000);
        if (msgText) {
          K.normalChat.send({ id: nc.id, text: msgText });
        }
        navPage = 'chat';
        uiEffect = { type: 'openNormalChat', id: nc.id };
        item.resultMessage = `Yeni Normal CLI sohbeti açıldı (${engines[chosenEng]?.name || chosenEng}${nc.model ? ' · ' + nc.model : ''}${nc.effort ? ' · ' + nc.effort : ''})${msgText ? ' ve görev gönderildi.' : '.'}`;
      } else if (act.type === 'delete_note') {
        s.notebook = Array.isArray(s.notebook) ? s.notebook : [];
        const nq = norm(pr.titleQuery || item.title);
        const hit = s.notebook.find(n => norm(n.title) === nq) || s.notebook.find(n => nq && (norm(n.title).includes(nq) || nq.includes(norm(n.title))));
        if (!hit) throw Error('Silinecek not bulunamadı.');
        s.notebook = s.notebook.filter(n => n.id !== hit.id);
        item.resultMessage = `"${hit.title}" notu silindi.`;
      } else if (act.type === 'open_notebook') {
        uiEffect = { type: 'openNotebook' };
        item.resultMessage = 'Not defteri açıldı.';
      } else if (act.type === 'open_memory') {
        uiEffect = { type: 'openMemory' };
        item.resultMessage = 'Proje hafızası açıldı.';
      } else if (act.type === 'office_control') {
        if (pr.addFloorName) {
          s.floors = Array.isArray(s.floors) ? s.floors : ['Stüdyo'];
          s.floors.push(K.str(pr.addFloorName, 40));
        }
        navPage = 'office';
        uiEffect = {
          type: 'officeControl',
          viewMode: ['iso', 'top', 'fps'].includes(pr.viewMode) ? pr.viewMode : '',
          floor: Number.isFinite(Number(pr.floor)) ? Number(pr.floor) : 0,
          weather: ['clear', 'rain'].includes(pr.weather) ? pr.weather : ''
        };
        item.resultMessage = pr.addFloorName
          ? `Ofise yeni kat eklendi: ${pr.addFloorName}`
          : `Ofis görünümü güncellendi${pr.viewMode ? ' (' + pr.viewMode.toUpperCase() + ')' : ''}.`;
      } else if (act.type === 'open_file') {
        const q = norm(pr.pathQuery || item.title);
        let rel = String(pr.pathQuery || '').trim().replace(/\\/g, '/');
        try {
          const entries = fs.readdirSync(K.root());
          const exact = entries.find(e => norm(e) === q) || entries.find(e => norm(e).includes(q));
          if (exact) rel = exact;
        } catch { }
        navPage = 'files';
        uiEffect = { type: 'openFile', rel };
        item.resultMessage = `Dosya açılıyor: ${rel || 'Dosyalar'}`;
      } else if (act.type === 'run_operation') {
        const projObj = (K.preferences.projects || []).find(pj => pj.folder === K.root());
        const ops = projObj?.operations || [];
        const hit = findOperation(ops, pr.nameQuery || pr.command || item.title);
        if (!hit) throw Error('Bu projede eşleşen kayıtlı bir işlem bulunamadı.');
        const opKind = ['stop', 'restart'].includes(pr.op) ? pr.op : 'start';
        const tid = 'op-' + hit.id;
        if (opKind === 'stop' || opKind === 'restart') {
          const cur = K.terminals.get(tid);
          if (cur && !cur.closed) { try { cur.p.kill(); await cur.finished; } catch { } cur.closed = true; }
        }
        let term = K.terminals.get(tid) || null;
        if (opKind === 'start' || opKind === 'restart') {
          term = K.makeTerminal(tid, 'İşlem · ' + hit.name, hit.command || '', { cwd: hit.cwd ? path.resolve(K.root(), hit.cwd) : K.root() });
        }
        navPage = 'operations';
        uiEffect = { type: 'expandOperation', id: hit.id };
        if ((opKind === 'start' || opKind === 'restart') && term && (pr.waitForResult || pr.readOutput)) {
          item.resultMessage = `"${hit.name}" işlemi çalışıyor, tamamlanmasını bekliyorum…`;
          K.changed();
          const waitRes = await waitForTerminalResult(term, { timeoutMs: 55000 });
          const spoken = assistantMod.summarizeCommandOutput(hit.name, waitRes);
          item.commandSummary = spoken;
          item.commandOutput = String(waitRes.output || '').slice(-1500);
          item.resultMessage = spoken;
        } else {
          item.resultMessage = `"${hit.name}" işlemini ${opKind === 'stop' ? 'durdurdum' : opKind === 'restart' ? 'yeniden başlattım' : 'başlattım'}.`;
        }
      } else if (act.type === 'read_operation_output') {
        const projObj = (K.preferences.projects || []).find(pj => pj.folder === K.root());
        const ops = projObj?.operations || [];
        const hit = findOperation(ops, pr.nameQuery || item.title);
        if (!hit) throw Error('Çıktısı okunacak kayıtlı işlem bulunamadı.');
        const term = K.terminals.get('op-' + hit.id);
        if (!term) throw Error(`"${hit.name}" işlemi henüz çalıştırılmamış.`);
        const cleanOut = stripVTControlCharacters(term.output || '');
        const spoken = assistantMod.summarizeCommandOutput(hit.name, {
          completed: Boolean(term.closed),
          stillRunning: !term.closed,
          exitCode: term.closed ? (term.exitCode ?? 0) : null,
          output: cleanOut
        });
        navPage = 'operations';
        uiEffect = { type: 'expandOperation', id: hit.id };
        item.commandSummary = spoken;
        item.commandOutput = cleanOut.slice(-1500);
        item.resultMessage = spoken;
      } else if (act.type === 'approve_decision') {
        const nq = norm(pr.titleQuery || '');
        const pending = (s.decisions || []).filter(d => d.status === 'Onay bekliyor');
        const hit = (nq ? pending.find(d => norm(d.title).includes(nq)) : null) || pending[0];
        if (!hit) throw Error('Onay bekleyen karar/plan bulunamadı.');
        K.office.planReview(hit.id, 'approve');
        navPage = 'decisions';
        item.resultMessage = `Karar/plan onaylandı: ${hit.title}`;
      } else if (act.type === 'answer_decision') {
        const nq = norm(pr.titleQuery || '');
        const pending = (s.decisions || []).filter(d => d.status === 'Yanıt bekleniyor');
        const hit = (nq ? pending.find(d => norm(d.title).includes(nq)) : null) || pending[0];
        if (!hit) throw Error('Yanıt bekleyen karar sorusu bulunamadı.');
        const ans = K.str(pr.answer || item.detail || item.title, 4000);
        K.office.answer(hit.id, ans);
        navPage = 'decisions';
        item.resultMessage = `Karar yanıtlandı: ${hit.title}`;
      } else if (act.type === 'refresh_quotas') {
        navPage = 'motors';
        uiEffect = { type: 'refreshQuotas' };
        item.resultMessage = 'Araçlar sayfasını açtım ve motor kotalarını yeniledim.';
      } else if (act.type === 'replay_splash') {
        navPage = 'about';
        uiEffect = { type: 'replaySplash' };
        item.resultMessage = 'Hakkında sayfasına geçtim ve açılış animasyonunu başlattım.';
      } else if (act.type === 'click_ui') {
        if (pr.page) navPage = String(pr.page).trim();
        uiEffect = {
          type: 'clickUi',
          page: navPage,
          label: K.str(pr.label || item.title, 120),
          action: K.str(pr.action || '', 60),
          id: K.str(pr.id || '', 80),
          cardQuery: K.str(pr.cardQuery || '', 120)
        };
        item.resultMessage = `"${pr.label || pr.action || item.title}" butonuna tıkladım.`;
      } else if (act.type === 'navigate') {
        navPage = assistantMod.normalizePageKey(pr.page || pr.target || item.title) || String(pr.page || '').trim();
        const pageNames = { office: 'Ofis', agents: 'Takımlar ve Ajanlar', chat: 'Sohbetler', assistant: 'Akıllı Asistan', tasks: 'Görev Panosu', todo: 'To-Do List', reports: 'Raporlar', decisions: 'Kararlar', files: 'Dosyalar', git: 'Kaynak Kontrolü', terminal: 'Terminal', operations: 'İşlemler', motors: 'Araçlar', about: 'Hakkında', projects: 'Çalışma Alanı' };
        item.resultMessage = `${pageNames[navPage] || navPage || 'İlgili'} sayfasını açtım.`;
      } else if (act.type === 'complete_todo') {
        const tp = todoMod.ensureTodoState(s);
        const nq = norm(pr.titleQuery || item.title);
        const hit = tp.tasks.find(t => norm(t.title) === nq) || tp.tasks.find(t => nq && (norm(t.title).includes(nq) || nq.includes(norm(t.title))));
        if (!hit) throw Error('To-Do List içinde tamamlanacak madde bulunamadı.');
        hit.completed = pr.completed === false ? false : true;
        navPage = 'todo';
        item.resultMessage = hit.completed ? `"${hit.title}" To-Do List’te tamamlandı.` : `"${hit.title}" tekrar aktif yapıldı.`;
      } else if (act.type === 'delete_todo') {
        const tp = todoMod.ensureTodoState(s);
        const nq = norm(pr.titleQuery || item.title);
        const hit = tp.tasks.find(t => norm(t.title) === nq) || tp.tasks.find(t => nq && (norm(t.title).includes(nq) || nq.includes(norm(t.title))));
        if (!hit) throw Error('To-Do List içinde silinecek madde bulunamadı.');
        tp.tasks = tp.tasks.filter(t => t.id !== hit.id);
        navPage = 'todo';
        item.resultMessage = `"${hit.title}" To-Do List’ten silindi.`;
      } else if (act.type === 'clear_completed_todos') {
        const tp = todoMod.ensureTodoState(s);
        const before = tp.tasks.length;
        tp.tasks = tp.tasks.filter(t => !t.completed);
        navPage = 'todo';
        item.resultMessage = `To-Do List’ten ${before - tp.tasks.length} tamamlanan madde temizlendi.`;
      } else if (act.type === 'sleep_assistant') {
        uiEffect = { type: 'sleepAssistant' };
        item.resultMessage = 'Tamam, uykuya geçiyorum. İhtiyacın olduğunda seslenmen yeterli.';
      } else if (act.type === 'ext_clock') {
        const nowDt = new Date();
        const hhmm = nowDt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        const dayStr = nowDt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
        item.resultMessage = `Saat ${hhmm}, bugün ${dayStr}.`;
      } else if (['ext_open_website', 'ext_web_search', 'ext_youtube', 'ext_open_app', 'ext_desktop_folder', 'ext_create_doc', 'ext_lock_screen'].includes(act.type)) {
        const perm = assistantMod.checkExternalPermission(a.externalControl, act.type, pr);
        if (!perm.allowed) {
          item.resultMessage = perm.reason;
        } else if (act.type === 'ext_open_website') {
          await shell.openExternal(perm.resolvedUrl);
          item.resultMessage = `${perm.resolvedName || 'Web sitesi'} tarayıcıda açıldı.`;
        } else if (act.type === 'ext_web_search') {
          const q = K.str(pr.query || item.title, 240);
          if (!q) throw Error('Aranacak bir ifade belirtilmedi.');
          await shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q));
          item.resultMessage = `"${q}" için Google araması açıldı.`;
        } else if (act.type === 'ext_youtube') {
          const q = K.str(pr.query || item.title, 240);
          const url = q ? ('https://www.youtube.com/results?search_query=' + encodeURIComponent(q)) : 'https://www.youtube.com';
          await shell.openExternal(url);
          item.resultMessage = q ? `YouTube’da "${q}" araması açıldı.` : 'YouTube açıldı.';
        } else if (act.type === 'ext_open_app') {
          const appQ = K.str(pr.appQuery || item.title, 120);
          const resolvedApp = assistantMod.resolveExternalApp(a.externalControl, appQ);
          if (!resolvedApp) {
            item.resultMessage = `"${appQ}" uygulaması kayıtlı uygulamalar listesinde bulunamadı. İstersen Akıllı Asistan ayarlarındaki Program Dışı bölümünden özel uygulama olarak ekleyebilirsin.`;
          } else if (resolvedApp.kind === 'url' || resolvedApp.kind === 'uri') {
            await shell.openExternal(resolvedApp.target);
            item.resultMessage = `${resolvedApp.name} açıldı.`;
          } else {
            if (fs.existsSync(resolvedApp.target)) {
              await shell.openPath(resolvedApp.target);
            } else {
              const { spawn } = require('node:child_process');
              const child = spawn(resolvedApp.target, [], { detached: true, stdio: 'ignore', shell: false });
              child.unref();
            }
            item.resultMessage = `${resolvedApp.name} açıldı.`;
          }
        } else if (act.type === 'ext_desktop_folder') {
          const rawName = K.str(pr.name || item.title, 80).replace(/[<>:"/\\|?*]+/g, '').trim() || 'Yeni Klasör';
          let desktopDir = '';
          try { desktopDir = app.getPath('desktop'); } catch { }
          if (!desktopDir || !fs.existsSync(desktopDir)) {
            const homeDir = process.env.USERPROFILE || require('node:os').homedir();
            desktopDir = [
              path.join(homeDir, 'OneDrive', 'Masaüstü'),
              path.join(homeDir, 'OneDrive', 'Desktop'),
              path.join(homeDir, 'Desktop'),
              path.join(homeDir, 'Masaüstü')
            ].find(d => fs.existsSync(d)) || homeDir;
          }
          const folderPath = path.join(desktopDir, rawName);
          fs.mkdirSync(folderPath, { recursive: true });
          await shell.openPath(folderPath);
          item.resultMessage = `Masaüstünde "${rawName}" klasörünü oluşturdum ve açtım.`;
        } else if (act.type === 'ext_create_doc') {
          const topic = K.str(pr.topic || item.title, 100) || 'Belge';
          const safeBase = topic.replace(/[<>:"/\\|?*]+/g, '').trim().slice(0, 50) || 'Belge';
          const rawContent = K.str(pr.content || item.detail || `${topic} hakkında hazırlanan belge.`, 12000);
          const paragraphs = rawContent.split(/\n+/).map(x => x.trim()).filter(Boolean);
          let desktopDir = '';
          try { desktopDir = app.getPath('desktop'); } catch { }
          if (!desktopDir || !fs.existsSync(desktopDir)) desktopDir = require('node:os').homedir();
          let savedPath = '';
          try {
            const caps = await assistantMod.getVoiceCapabilities();
            if (caps.docx) {
              const docxPath = path.join(desktopDir, safeBase + '.docx');
              await assistantMod.createDocxWithWorker(docxPath, topic, paragraphs);
              savedPath = docxPath;
            }
          } catch { }
          if (!savedPath) {
            savedPath = path.join(desktopDir, safeBase + '.rtf');
            fs.writeFileSync(savedPath, assistantMod.buildRtfDocument(topic, paragraphs), 'utf8');
          }
          await shell.openPath(savedPath);
          item.resultMessage = `"${topic}" hakkında belgeyi oluşturup masaüstüne kaydettim ve açtım.`;
        } else if (act.type === 'ext_lock_screen') {
          const { execFile } = require('node:child_process');
          if (process.platform === 'win32') {
            execFile('rundll32.exe', ['user32.dll,LockWorkStation'], () => { });
          } else if (process.platform === 'darwin') {
            execFile('pmset', ['displaysleepnow'], () => { });
          }
          item.resultMessage = 'Ekranı kilitliyorum.';
        }
      } else {
        // Yalnızca açıkça To-Do List'e ekleme (checklist_only) istendiğinde To-Do List'e yaz
        const tp = todoMod.ensureTodoState(s);
        const created = todoMod.normalizeTodoItem({
          title: item.title,
          detail: item.detail || '',
          category: item.category || 'Diğer',
          priority: item.priority || 'medium',
          timeframe: item.timeframe || ''
        });
        if (created) {
          tp.tasks.unshift(created);
          tp.tasks = tp.tasks.slice(0, 300);
        }
        navPage = 'todo';
        item.resultMessage = 'To-Do List’e eklendi: ' + item.title;
      }
      item.status = 'done';
    } catch (err) {
      item.status = 'error';
      item.resultMessage = String(err?.message || err);
    }
    K.save(); K.changed();
    return { navPage, uiEffect };
  }

  async function executeAssistantPendingPlan(s, a) {
    const plan = a.pendingPlan;
    if (!plan?.items?.length) return { summary: 'Uygulanacak madde yok.', navigatePage: '', uiEffects: [] };
    a.status = 'executing';
    K.changed();
    let okCount = 0, navPage = '';
    const uiEffects = [];
    for (const item of plan.items) {
      const r = await executeSingleAssistantItem(s, a, item);
      if (r.navPage && (a.watchActions !== false || item.action?.type === 'navigate')) navPage = r.navPage;
      if (r.uiEffect) uiEffects.push(r.uiEffect);
      if (item.status === 'done') okCount++;
    }
    const summary = `${okCount}/${plan.items.length} madde sırayla uygulandı.`;
    const durationMs = Math.max(100, Date.now() - Number(plan.startedAt || plan.createdAt || Date.now()));
    a.lastReply = assistantMod.buildCompletionReply(plan.items, plan.reply);
    assistantMod.appendSessionTurn(a, 'assistant', a.lastReply, { executed: true, itemsCount: okCount, durationMs });
    a.pendingPlan = null;
    a.status = 'idle';
    K.save(); K.changed();
    return { summary, navigatePage: navPage, uiEffects, durationMs };
  }

  return { waitForTerminalResult, executeSingleAssistantItem, executeAssistantPendingPlan };
}

module.exports = { create };

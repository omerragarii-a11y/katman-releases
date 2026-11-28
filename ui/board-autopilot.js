// Kanban Otonom Görev Planlayıcı Arayüzü (Sıralı + Saatli Çalıştırma + Oturum Zinciri + Canlı Takip).
import { esc, icon, option, registry, modelsForEngine, effortLabel, teamOf } from './shared.js';
import { modal } from './forms.js';

const pad2 = n => String(n).padStart(2, '0');

export function formatScheduleBadge(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return 'Saat seçilmedi';
  const d = new Date(n);
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (sameDay) return hm;
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)} ${hm}`;
}

export function toDatetimeLocalValue(ts) {
  const n = Number(ts);
  const d = Number.isFinite(n) && n > 0 ? new Date(n) : new Date(Date.now() + 15 * 60 * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function sortTodoTasks(tasks) {
  const indexed = [];
  for (let i = 0; i < (tasks || []).length; i++) {
    const t = tasks[i];
    if (t && t.status === 'Yapılacak') indexed.push({ t, i });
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

export function normalizeUiAutopilot(raw = {}, s = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const trigger = ['sequential', 'scheduled', 'manual'].includes(src.trigger) ? src.trigger : 'sequential';
  const kind = ['normal', 'agent', 'team'].includes(src.kind) ? src.kind : 'normal';
  const sessionPolicy = ['new', 'previous', 'existing'].includes(src.sessionPolicy) ? src.sessionPolicy : 'new';
  const defaultEngine = Object.keys(registry).find(k => s?.engines?.[k]?.installed) || 'claude';
  const engine = String(src.engine || defaultEngine);
  const models = modelsForEngine(s, engine);
  const model = src.model || models[0]?.id || '';
  const curModel = models.find(m => m.id === model) || models[0];
  const efforts = curModel?.efforts || [];
  const effort = src.effort && (!efforts.length || efforts.includes(src.effort)) ? src.effort : (efforts[0] || '');
  const defaultAgent = (s?.agents || []).find(a => a.enabled && !teamOf(s, a.id))?.id || (s?.agents || []).find(a => a.enabled)?.id || '';
  const defaultTeam = (s?.teams || [])[0]?.id || '';
  const targetId = src.targetId || (kind === 'team' ? defaultTeam : kind === 'agent' ? defaultAgent : '');
  return {
    trigger,
    scheduledAt: trigger === 'scheduled' && Number(src.scheduledAt) > 0 ? Number(src.scheduledAt) : 0,
    kind,
    engine,
    model,
    effort,
    targetId,
    sessionPolicy,
    sessionId: sessionPolicy === 'existing' ? String(src.sessionId || '') : '',
    plan: Boolean(src.plan),
    autoApprove: Boolean(src.autoApprove),
    councilEnabled: Boolean(src.councilEnabled),
    councilEngines: Array.isArray(src.councilEngines) ? src.councilEngines : [],
    councilDeliver: src.councilDeliver === 'paste' ? 'paste' : 'send',
    depth: ['hızlı', 'dengeli', 'derin'].includes(src.depth) ? src.depth : 'dengeli'
  };
}

export function autopilotLaneSummary(s) {
  const ap = s?.boardAutopilot || {};
  const todos = sortTodoTasks(s?.tasks || []);
  const byId = new Map((s?.tasks || []).map(t => [t.id, t]));
  const ids = new Set(Array.isArray(ap.runTaskIds) ? ap.runTaskIds : []);
  for (const t of todos) {
    if ((t.autopilot?.trigger || 'sequential') !== 'manual') ids.add(t.id);
  }
  let done = 0, running = 0, waiting = 0, scheduled = 0, failed = 0;
  for (const id of ids) {
    const t = byId.get(id);
    if (!t) continue;
    if (t.status === 'Bitti' || t.status === 'Kontrol') done++;
    else if (t.status === 'Yapılıyor') running++;
    else if (t.status === 'Beklemede') failed++;
    else if (t.status === 'Yapılacak') {
      const tr = t.autopilot?.trigger || 'sequential';
      if (tr === 'scheduled') scheduled++;
      else if (tr === 'sequential') waiting++;
    }
  }
  return {
    active: Boolean(ap.active),
    paused: Boolean(ap.paused),
    onError: ap.onError === 'pause' ? 'pause' : 'skip',
    total: done + running + waiting + scheduled + failed,
    done,
    running,
    waiting,
    scheduled,
    failed,
    lastError: ap.lastError || ''
  };
}

export function taskAutopilotPillHtml(t, s) {
  if (!t || t.status !== 'Yapılacak') return '';
  const ap = t.autopilot;
  const activeRun = Boolean(s?.boardAutopilot?.active);
  if (!ap && !activeRun) return '';
  const tr = ap?.trigger || 'sequential';
  if (tr === 'manual') return '';
  if (tr === 'scheduled' && Number(ap?.scheduledAt) > 0) {
    return `<span class="taskcard-pill is-ap-sched" title="Otonom zamanlama: ${esc(formatScheduleBadge(ap.scheduledAt))}">${icon('clock')}${esc(formatScheduleBadge(ap.scheduledAt))}</span>`;
  }
  if (ap || activeRun) {
    const kindLbl = ap?.kind === 'team' ? 'Ekip' : ap?.kind === 'agent' ? 'Ajan' : 'CLI';
    return `<span class="taskcard-pill is-ap-seq" title="Otonom sıralı çalışma (${esc(kindLbl)})">${icon('bot')}Sıralı</span>`;
  }
  return '';
}

function collectPlannerTasks(s) {
  const todos = sortTodoTasks(s?.tasks || []);
  const byId = new Map((s?.tasks || []).map(t => [t.id, t]));
  const seen = new Set(todos.map(t => t.id));
  const extra = [];
  for (const id of (s?.boardAutopilot?.runTaskIds || [])) {
    if (seen.has(id)) continue;
    const t = byId.get(id);
    if (t) { seen.add(id); extra.push(t); }
  }
  // Önce aktif çalışanlar, sonra yapılacaklar (öncelik sırasıyla), sonra tamamlanan/bekleyenler
  const running = extra.filter(t => t.status === 'Yapılıyor');
  const finished = extra.filter(t => t.status !== 'Yapılıyor');
  return [...running, ...todos, ...finished];
}

let activeModalCtx = null;

export function refreshBoardAutopilotModalIfOpen(s) {
  if (!activeModalCtx) return;
  const host = document.querySelector('#bapRoot');
  if (!host || !host.isConnected) { activeModalCtx = null; return; }
  activeModalCtx.sync(s);
}

export function openBoardAutopilotModal({ getState, api, apply, toast, errorMsg, onGoToChat }) {
  let selectedTaskId = '';
  let draftCfg = null;
  let clockTimer = 0;
  let dragId = '';

  const getS = () => getState();

  const statusPill = (t, apState) => {
    if (t.status === 'Bitti') return '<span class="bap-st is-done">Bitti</span>';
    if (t.status === 'Kontrol') return '<span class="bap-st is-done">Kontrol</span>';
    if (t.status === 'Yapılıyor' || apState?.activeTaskId === t.id) return '<span class="bap-st is-run"><i></i>Yapılıyor</span>';
    if (t.status === 'Beklemede') return '<span class="bap-st is-err">Beklemede</span>';
    const tr = t.autopilot?.trigger || 'sequential';
    if (tr === 'manual') return '<span class="bap-st is-off">Hariç</span>';
    if (tr === 'scheduled') return `<span class="bap-st is-sched">${icon('clock')}${esc(formatScheduleBadge(t.autopilot?.scheduledAt))}</span>`;
    return '<span class="bap-st is-seq">Sıralı</span>';
  };

  const kindTag = (t) => {
    const k = t.autopilot?.kind || 'normal';
    return k === 'team' ? 'Ekip' : k === 'agent' ? 'Bireysel' : 'Normal CLI';
  };

  const buildShell = () => {
    const s = getS();
    const sum = autopilotLaneSummary(s);
    const items = collectPlannerTasks(s);
    if (!selectedTaskId || !items.some(t => t.id === selectedTaskId)) {
      selectedTaskId = items[0]?.id || '';
      draftCfg = null;
    }
    const selTask = items.find(t => t.id === selectedTaskId) || null;
    if (selTask && !draftCfg) draftCfg = normalizeUiAutopilot(selTask.autopilot, s);

    const nowClock = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const runBadge = sum.active
      ? (sum.paused
        ? `<span class="bap-run-pill is-paused">${icon('pause')}Duraklatıldı · ${sum.done}/${sum.total}</span>`
        : `<span class="bap-run-pill is-live"><i></i>Otonom aktif · ${sum.done}/${sum.total}</span>`)
      : `<span class="bap-run-pill is-idle">${icon('bot')}Hazır · ${sum.waiting + sum.scheduled} planlı kart</span>`;

    const topControls = sum.active
      ? (sum.paused
        ? `<button type="button" class="mini primary" data-bap-act="resume">${icon('play')}<span>Devam et</span></button>`
        : `<button type="button" class="mini" data-bap-act="pause">${icon('pause')}<span>Duraklat</span></button>`)
        + `<button type="button" class="mini danger" data-bap-act="stop">${icon('square')}<span>Durdur</span></button>`
      : `<button type="button" class="mini primary" data-bap-act="start" ${sum.waiting + sum.scheduled ? '' : 'disabled'}>${icon('play')}<span>Otonomu Başlat (${sum.waiting + sum.scheduled})</span></button>`;

    const todoRankMap = new Map(sortTodoTasks(s?.tasks || []).map((t, i) => [t.id, i + 1]));
    const listHtml = items.length
      ? items.map(t => {
        const rank = todoRankMap.get(t.id);
        const isSel = t.id === selectedTaskId;
        const canGo = Boolean(t.normalChatId || t.target);
        return `<button type="button" class="bap-item${isSel ? ' is-selected' : ''}${t.status === 'Bitti' ? ' is-done' : ''}${t.status === 'Yapılıyor' ? ' is-running' : ''}" data-bap-pick="${esc(t.id)}"${t.status === 'Yapılacak' ? ' draggable="true" title="Sırayı değiştirmek için sürükle"' : ''}>
          <span class="bap-rank">${t.status === 'Bitti' ? icon('check') : t.status === 'Yapılıyor' ? icon('play') : rank ? '#' + rank : '•'}</span>
          <div class="bap-item-copy">
            <strong>${esc(t.title || 'Başlıksız görev')}</strong>
            <div class="bap-item-sub">
              <span>${esc(kindTag(t))}</span>
              ${t.autopilot?.sessionPolicy === 'previous' ? '<span>· Önceki oturum</span>' : ''}
              ${canGo ? '<span class="bap-has-chat">· Oturum bağlı</span>' : ''}
            </div>
          </div>
          ${statusPill(t, s?.boardAutopilot)}
        </button>`;
      }).join('')
      : `<div class="bap-empty">${icon('inbox')}<p>Yapılacak sütununda kart bulunmuyor.</p><small>Önce görev panosunda Yapılacak sütununa kart ekle.</small></div>`;

    let detailHtml = `<div class="bap-empty">${icon('sliders-horizontal')}<p>Ayarlamak için soldan bir kart seç.</p></div>`;
    if (selTask && draftCfg) {
      const cfg = draftCfg;
      const canJump = Boolean(selTask.normalChatId || selTask.target);
      const isEditable = selTask.status === 'Yapılacak' || selTask.status === 'Beklemede';
      const engines = Object.entries(registry);
      const models = modelsForEngine(s, cfg.engine);
      const curModel = models.find(m => m.id === cfg.model) || models[0];
      const efforts = curModel?.efforts || [];
      const enabledAgents = (s?.agents || []).filter(a => a.enabled);
      const teams = s?.teams || [];

      let modeFields = '';
      if (cfg.kind === 'normal') {
        modeFields = `<div class="bap-row2">
          <label class="field"><span>CLI Motoru</span><select data-bap-field="engine">${engines.map(([k, r]) => option(k, r.name + (s?.engines?.[k]?.installed === false ? ' · kurulu değil' : ''), cfg.engine)).join('')}</select></label>
          <label class="field"><span>Model</span><select data-bap-field="model">${models.map(m => option(m.id, m.name || m.id, cfg.model)).join('') || option('', 'Varsayılan model', '')}</select></label>
        </div>
        <div class="bap-row2">
          <label class="field"><span>Akıl yürütme / Efor</span><select data-bap-field="effort" ${efforts.length ? '' : 'disabled'}>${efforts.length ? efforts.map(e => option(e, effortLabel(e), cfg.effort)).join('') : option('', 'Standart', '')}</select></label>
          <label class="check-row bap-check-inline"><input type="checkbox" data-bap-field="plan" ${cfg.plan ? 'checked' : ''}><span>Plan modu (salt okunur)</span></label>
        </div>`;
      } else if (cfg.kind === 'agent') {
        modeFields = `<div class="bap-row2">
          <label class="field"><span>Bireysel Ajan</span><select data-bap-field="targetId">${enabledAgents.length ? enabledAgents.map(a => option(a.id, `${a.name} · ${registry[a.engine]?.name || a.engine}`, cfg.targetId)).join('') : option('', 'Aktif ajan yok', '')}</select></label>
          <label class="check-row bap-check-inline"><input type="checkbox" data-bap-field="plan" ${cfg.plan ? 'checked' : ''}><span>Plan modu</span></label>
        </div>`;
      } else {
        modeFields = `<div class="bap-row2">
          <label class="field"><span>Ekip</span><select data-bap-field="targetId">${teams.length ? teams.map(tm => option(tm.id, `${tm.name} (${tm.members?.length || 0} üye)`, cfg.targetId)).join('') : option('', 'Ekip yok', '')}</select></label>
          <label class="field"><span>Ekip derinliği</span><select data-bap-field="depth">${[['hızlı', 'Hızlı'], ['dengeli', 'Dengeli'], ['derin', 'Derin']].map(([k, l]) => option(k, l, cfg.depth)).join('')}</select></label>
        </div>
        <div class="bap-row2">
          <label class="check-row bap-check-inline"><input type="checkbox" data-bap-field="autoApprove" ${cfg.autoApprove ? 'checked' : ''}><span>Oto onay (lider karar verir)</span></label>
          <label class="check-row bap-check-inline"><input type="checkbox" data-bap-field="plan" ${cfg.plan ? 'checked' : ''}><span>Plan modu</span></label>
        </div>`;
      }

      let existingSessionHtml = '';
      if (cfg.sessionPolicy === 'existing') {
        const opts = cfg.kind === 'normal'
          ? (s?.normalChats || []).map(c => option(c.id, `${c.title || 'Normal CLI'} · ${registry[c.engine]?.name || c.engine}`, cfg.sessionId)).join('')
          : (s?.sessions || []).filter(v => !cfg.targetId || v.target === cfg.targetId).map(v => option(v.id, v.name || 'Oturum', cfg.sessionId)).join('');
        existingSessionHtml = `<label class="field"><span>Mevcut oturum</span><select data-bap-field="sessionId">${opts || option('', 'Kayıtlı oturum yok (yeni açılır)', '')}</select></label>`;
      }

      const scheduleFields = cfg.trigger === 'scheduled'
        ? `<div class="bap-sched-box">
            <label class="field"><span>Başlangıç tarihi ve saati (bilgisayar saati)</span><input type="datetime-local" data-bap-field="scheduledAt" value="${esc(toDatetimeLocalValue(cfg.scheduledAt))}"></label>
            <div class="bap-sched-presets">
              <button type="button" class="mini" data-bap-offset="15">+15 dk</button>
              <button type="button" class="mini" data-bap-offset="30">+30 dk</button>
              <button type="button" class="mini" data-bap-offset="60">+1 saat</button>
              <button type="button" class="mini" data-bap-offset="120">+2 saat</button>
            </div>
          </div>`
        : '';

      detailHtml = `<div class="bap-detail-head">
        <div class="bap-detail-title">
          <h4>${esc(selTask.title || 'Başlıksız görev')}</h4>
          ${statusPill(selTask, s?.boardAutopilot)}
        </div>
        ${canJump ? `<button type="button" class="mini primary" data-bap-go-chat="${esc(selTask.id)}">${icon('arrow-up-right')}<span>Oturuma git</span></button>` : ''}
      </div>
      ${selTask.description ? `<p class="bap-detail-desc">${esc(String(selTask.description).slice(0, 220))}${selTask.description.length > 220 ? '…' : ''}</p>` : ''}
      ${selTask.error ? `<div class="bap-detail-err">${icon('triangle-alert')}<span>${esc(selTask.error)}</span></div>` : ''}
      <div class="bap-form${isEditable ? '' : ' is-readonly'}">
        <div class="bap-group">
          <span class="bap-label">Zamanlama türü</span>
          <div class="bap-seg" role="group">
            <button type="button" class="bap-seg-btn${cfg.trigger === 'sequential' ? ' is-active' : ''}" data-bap-seg="trigger" data-val="sequential">${icon('list-ordered')}<span>Sıralı</span></button>
            <button type="button" class="bap-seg-btn${cfg.trigger === 'scheduled' ? ' is-active' : ''}" data-bap-seg="trigger" data-val="scheduled">${icon('clock')}<span>Saate göre</span></button>
            <button type="button" class="bap-seg-btn${cfg.trigger === 'manual' ? ' is-active' : ''}" data-bap-seg="trigger" data-val="manual">${icon('eye-off')}<span>Hariç tut</span></button>
          </div>
          ${scheduleFields}
        </div>
        <div class="bap-group">
          <span class="bap-label">Çalışma modu</span>
          <div class="bap-seg" role="group">
            <button type="button" class="bap-seg-btn${cfg.kind === 'normal' ? ' is-active' : ''}" data-bap-seg="kind" data-val="normal">${icon('terminal')}<span>Normal CLI</span></button>
            <button type="button" class="bap-seg-btn${cfg.kind === 'agent' ? ' is-active' : ''}" data-bap-seg="kind" data-val="agent">${icon('bot')}<span>Bireysel</span></button>
            <button type="button" class="bap-seg-btn${cfg.kind === 'team' ? ' is-active' : ''}" data-bap-seg="kind" data-val="team">${icon('users')}<span>Ekip</span></button>
          </div>
          ${modeFields}
        </div>
        <div class="bap-group">
          <span class="bap-label">Oturum politikası</span>
          <select class="bap-select" data-bap-field="sessionPolicy">
            ${option('new', 'Her görev için yeni oturum aç (Önerilen · tam otonom)', cfg.sessionPolicy)}
            ${option('previous', 'Önceki kartın açtığı oturumdan devam et (Oturum zinciri)', cfg.sessionPolicy)}
            ${option('existing', 'Mevcut açık bir oturumdan devam et', cfg.sessionPolicy)}
          </select>
          ${existingSessionHtml}
        </div>
        <div class="bap-group">
          <label class="check-row bap-check-inline"><input type="checkbox" data-bap-field="councilEnabled" ${cfg.councilEnabled ? 'checked' : ''}><span>Zihin Konseyi ile çalış</span></label>
          ${cfg.councilEnabled ? `<fieldset><legend>Konsey motorları</legend>
            ${['claude', 'codex', 'gemini', 'opencode'].filter(engine => s.engines?.[engine]?.installed).map(engine => `<label class="check-row bap-check-inline"><input type="checkbox" data-bap-field="councilEngines" value="${engine}" ${cfg.councilEngines.includes(engine) ? 'checked' : ''}><span>${esc(registry[engine]?.name || engine)}</span></label>`).join('') || '<small>Kurulu Konsey motoru bulunamadı.</small>'}
          </fieldset>
          <label class="field"><span>Nihai plan hazır olduğunda</span><select data-bap-field="councilDeliver">
            ${option('send', 'Seçilen sohbette uygula', cfg.councilDeliver)}
            ${option('paste', 'Sohbet taslağı için Konsey’de beklet', cfg.councilDeliver)}
          </select></label>
          <small>Nihai plan, yukarıdaki sohbet ve oturum seçimine göre aktarılır.</small>` : ''}
        </div>
        <div class="bap-detail-acts">
          <button type="button" class="mini" data-bap-act="applyAll" title="Bu çalışma modu, motor ve oturum ayarını Yapılacak sütunundaki tüm kartlara uygula">${icon('copy-check')}<span>Tüm Yapılacaklara uygula</span></button>
          <button type="button" class="mini primary" data-bap-act="saveCard">${icon('check')}<span>Kartı kaydet</span></button>
        </div>
      </div>`;
    }

    return `<div id="bapRoot" class="bap-root">
      <div class="bap-topbar">
        <div class="bap-topbar-left">
          ${runBadge}
          <span class="bap-clock" id="bapClock" title="Bilgisayarın yerel saati">${icon('clock')}<span>${esc(nowClock)}</span></span>
        </div>
        <div class="bap-topbar-right">
          <label class="bap-err-policy" title="Bir kart hata verirse otonom sıranın davranışı">
            <span>Hata olursa:</span>
            <select data-bap-onerror>
              ${option('skip', 'Atla ve devam et', sum.onError)}
              ${option('pause', 'Sırayı duraklat', sum.onError)}
            </select>
          </label>
          ${topControls}
        </div>
      </div>
      ${sum.lastError ? `<div class="bap-banner-err">${icon('triangle-alert')}<span>Son uyarı: ${esc(sum.lastError)}</span></div>` : ''}
      <div class="bap-grid">
        <div class="bap-col-list">
          <div class="bap-col-head"><span>Pano sırası (${items.length} kart)</span><small>Üstten alta öncelikli</small></div>
          <div class="bap-list">${listHtml}</div>
        </div>
        <div class="bap-col-detail">${detailHtml}</div>
      </div>
    </div>`;
  };

  const renderIntoRoot = () => {
    const root = document.querySelector('#bapRoot');
    if (!root) return;
    const listScroll = root.querySelector('.bap-list')?.scrollTop || 0;
    const tpl = document.createElement('template');
    tpl.innerHTML = buildShell();
    root.replaceWith(tpl.content.firstElementChild);
    const nextRoot = document.querySelector('#bapRoot');
    const nextList = nextRoot?.querySelector('.bap-list');
    if (nextList) nextList.scrollTop = listScroll;
    bindRoot(nextRoot);
  };

  // Pano sırası: Yapılacak kartları sürükle-bırak ile yeniden sıralanır (arka uçta mevcut 'move' işlemi)
  const bindListDrag = (root) => {
    const list = root.querySelector('.bap-list');
    if (!list) return;
    const clearMarks = () => list.querySelectorAll('.is-drop-before,.is-drop-after,.is-dragging')
      .forEach(el => el.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging'));
    const dropTarget = e => {
      const el = e.target.closest?.('[data-bap-pick][draggable="true"]');
      if (!el || el.dataset.bapPick === dragId) return null;
      const r = el.getBoundingClientRect();
      return { el, pos: e.clientY > r.top + r.height / 2 ? 'after' : 'before' };
    };
    list.addEventListener('dragstart', e => {
      const el = e.target.closest?.('[data-bap-pick][draggable="true"]');
      if (!el) return;
      dragId = el.dataset.bapPick;
      el.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragId);
    });
    list.addEventListener('dragover', e => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const hit = dropTarget(e);
      list.querySelectorAll('.is-drop-before,.is-drop-after').forEach(el => el.classList.remove('is-drop-before', 'is-drop-after'));
      if (hit) hit.el.classList.add(hit.pos === 'after' ? 'is-drop-after' : 'is-drop-before');
    });
    list.addEventListener('drop', async e => {
      if (!dragId) return;
      e.preventDefault();
      const hit = dropTarget(e);
      const id = dragId;
      dragId = '';
      clearMarks();
      if (!hit) return;
      try {
        apply(await api('move', { id, status: 'Yapılacak', targetId: hit.el.dataset.bapPick, position: hit.pos }));
      } catch (err) { toast(errorMsg(err)); }
      renderIntoRoot();
    });
    list.addEventListener('dragend', () => {
      if (!dragId) return;
      dragId = '';
      clearMarks();
      renderIntoRoot();
    });
  };

  const bindRoot = (root) => {
    if (!root) return;
    bindListDrag(root);
    root.addEventListener('change', async e => {
      const errSel = e.target.closest?.('[data-bap-onerror]');
      if (errSel) {
        try {
          const res = await api('boardAutopilot', { op: 'setOnError', onError: errSel.value });
          if (res?.state) apply(res.state);
        } catch (err) { toast(errorMsg(err)); }
        return;
      }
      const fieldEl = e.target.closest?.('[data-bap-field]');
      if (!fieldEl || !draftCfg) return;
      const k = fieldEl.dataset.bapField;
      const s = getS();
      if (k === 'councilEnabled') {
        draftCfg.councilEnabled = fieldEl.checked;
        if (fieldEl.checked && !draftCfg.councilEngines.length) {
          draftCfg.councilEngines = ['claude', 'codex', 'gemini', 'opencode'].filter(engine => s.engines?.[engine]?.installed).slice(0, 2);
        }
        renderIntoRoot();
      } else if (k === 'councilEngines') {
        const selected = new Set(draftCfg.councilEngines);
        if (fieldEl.checked) selected.add(fieldEl.value);
        else selected.delete(fieldEl.value);
        draftCfg.councilEngines = [...selected];
      } else if (k === 'plan' || k === 'autoApprove') {
        draftCfg[k] = fieldEl.checked;
      } else if (k === 'scheduledAt') {
        const parsed = Date.parse(fieldEl.value);
        draftCfg.scheduledAt = Number.isFinite(parsed) ? parsed : 0;
      } else {
        draftCfg[k] = fieldEl.value;
        if (k === 'engine') {
          const models = modelsForEngine(s, draftCfg.engine);
          draftCfg.model = models[0]?.id || '';
          draftCfg.effort = models[0]?.efforts?.[0] || '';
          renderIntoRoot();
          return;
        }
        if (k === 'model') {
          const models = modelsForEngine(s, draftCfg.engine);
          const m = models.find(x => x.id === draftCfg.model);
          draftCfg.effort = m?.efforts?.[0] || '';
          renderIntoRoot();
          return;
        }
        if (k === 'sessionPolicy') {
          renderIntoRoot();
          return;
        }
      }
    });

    root.addEventListener('click', async e => {
      const pick = e.target.closest?.('[data-bap-pick]');
      if (pick) {
        selectedTaskId = pick.dataset.bapPick;
        const t = (getS()?.tasks || []).find(x => x.id === selectedTaskId);
        draftCfg = t ? normalizeUiAutopilot(t.autopilot, getS()) : null;
        renderIntoRoot();
        return;
      }
      const goBtn = e.target.closest?.('[data-bap-go-chat]');
      if (goBtn) {
        const tid = goBtn.dataset.bapGoChat;
        document.querySelector('#modal')?.close();
        onGoToChat?.(tid);
        return;
      }
      const seg = e.target.closest?.('[data-bap-seg]');
      if (seg && draftCfg) {
        const key = seg.dataset.bapSeg;
        const val = seg.dataset.val;
        draftCfg[key] = val;
        if (key === 'trigger' && val === 'scheduled' && !draftCfg.scheduledAt) {
          draftCfg.scheduledAt = Date.now() + 15 * 60 * 1000;
        }
        if (key === 'kind') {
          draftCfg = normalizeUiAutopilot({ ...draftCfg, kind: val, targetId: '' }, getS());
        }
        renderIntoRoot();
        return;
      }
      const offBtn = e.target.closest?.('[data-bap-offset]');
      if (offBtn && draftCfg) {
        const mins = Number(offBtn.dataset.bapOffset) || 15;
        draftCfg.trigger = 'scheduled';
        draftCfg.scheduledAt = Date.now() + mins * 60 * 1000;
        renderIntoRoot();
        return;
      }
      const actBtn = e.target.closest?.('[data-bap-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.bapAct;
      try {
        actBtn.disabled = true;
        if (act === 'saveCard' && selectedTaskId && draftCfg) {
          const res = await api('boardAutopilot', { op: 'configureTask', taskId: selectedTaskId, config: draftCfg });
          if (res?.state) apply(res.state);
          toast('Kartın otonom ayarı kaydedildi.');
          renderIntoRoot();
          return;
        }
        if (act === 'applyAll' && draftCfg) {
          const res = await api('boardAutopilot', { op: 'applyDefaults', config: draftCfg });
          if (res?.state) apply(res.state);
          toast(`${res?.updated || 0} Yapılacak kartına ayar uygulandı.`);
          renderIntoRoot();
          return;
        }
        if (act === 'start' || act === 'pause' || act === 'resume' || act === 'stop') {
          const res = await api('boardAutopilot', { op: act });
          if (res?.state) apply(res.state);
          const msgs = {
            start: 'Otonom görev yürütme başlatıldı.',
            pause: 'Otonom sıra duraklatıldı.',
            resume: 'Otonom sıra devam ediyor.',
            stop: 'Otonom görev yürütme durduruldu.'
          };
          toast(msgs[act]);
          renderIntoRoot();
        }
      } catch (err) {
        toast(errorMsg(err));
      } finally {
        if (actBtn.isConnected) actBtn.disabled = false;
      }
    });
  };

  modal('Otonom Görev Planlayıcı', buildShell(), '<button type="button" data-action="close">Kapat</button>', null, { kind: 'autopilot', glyph: 'bot' });
  const rootEl = document.querySelector('#bapRoot');
  bindRoot(rootEl);

  clockTimer = setInterval(() => {
    const el = document.querySelector('#bapClock span');
    if (!el) { clearInterval(clockTimer); return; }
    el.textContent = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }, 1000);

  const dlg = document.querySelector('#modal');
  const cleanup = () => {
    clearInterval(clockTimer);
    activeModalCtx = null;
  };
  dlg?.addEventListener('close', cleanup, { once: true });

  activeModalCtx = {
    sync: () => {
      // Kullanıcı sağ tarafta düzenleme yaparken sadece sol listeyi ve üst çubuğu tazele
      const root = document.querySelector('#bapRoot');
      if (!root) { cleanup(); return; }
      const focused = root.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
      // Sürükleme sırasında yeniden çizim sürüklenen öğeyi DOM'dan koparır
      if (!focused && !dragId) renderIntoRoot();
    }
  };
}

// Tamamlanan rapor kartının sağ kenarında duran dikey yetenek rayı:
// Görevde kullanılan Araçlar, MCP'ler, Beceriler (Skills) ve Komut/Test özetini
// hover açılır penceresiyle gösterir (Normal CLI, Bireysel Ajan ve Ekip Modu).
import { esc, icon } from './shared.js';
import { parseTool } from './step-cards.js';

const IGNORE_TOOL_RE = /^(yanıt hazırlanıyor|düşünüyor|araç kullanımı|hazırlanıyor|tamamlandı|token|cli|hata|soru|plan|devir)$/i;
const SHELL_TOOL_RE = /^(bash|shell|run_command|exec_command|terminal|cmd|powershell|command)$/i;
const SKILL_TOOL_RE = /^(skill|use_skill|load_skill|read_skill)$/i;
const KNOWN_MCP_PREFIX_RE = /^(codegraph_|graft_|testsprite_|windows_|katman_task_done|dak_|context7_|exa_|firecrawl_)/i;
const SKILL_PATH_RE = /[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md/i;

function bump(map, key, extra = {}) {
  const k = String(key || '').trim();
  if (!k) return;
  const cur = map.get(k);
  if (cur) {
    cur.count += 1;
    if (extra.tone && !cur.tone) cur.tone = extra.tone;
  } else {
    map.set(k, { name: k, count: 1, ...extra });
  }
}

function shortCmd(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return 'Komut';
  return s.length > 52 ? s.slice(0, 49) + '…' : s;
}

/**
 * Bir turun steps veya feed olaylarından Araçlar, MCP, Beceriler ve Komut/Test özetini çıkarır.
 * @param {Array<object>} events
 * @returns {{ tools: Array, mcps: Array, skills: Array, commands: Array, testPassed: number, testFailed: number, totalEvents: number }}
 */
export function collectTurnCapabilities(events) {
  const tools = new Map();
  const mcps = new Map();
  const skills = new Map();
  const commands = new Map();
  let testPassed = 0;
  let testFailed = 0;
  const list = Array.isArray(events) ? events : [];

  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    if (e.type === 'test-pass') {
      testPassed++;
      bump(commands, shortCmd(e.detail || e.title || 'Test geçti'), { tone: 'pass' });
      continue;
    }
    if (e.type === 'test-fail') {
      testFailed++;
      bump(commands, shortCmd(e.detail || e.title || 'Test kaldı'), { tone: 'fail' });
      continue;
    }
    if (e.type !== 'tool') continue;

    const { tool, target, basePath } = parseTool(e.detail || e.title || '');
    const rawTool = String(tool || '').trim();
    const rawTarget = String(target || basePath || '').trim();
    if (!rawTool || IGNORE_TOOL_RE.test(rawTool)) continue;

    // 1. Skill okuma veya çağırma kontrolü
    const skillPathMatch = SKILL_PATH_RE.exec(rawTarget);
    if (skillPathMatch) {
      bump(skills, skillPathMatch[1]);
      bump(tools, rawTool);
      continue;
    }
    if (SKILL_TOOL_RE.test(rawTool) || /^skill:/i.test(rawTool)) {
      const sName = rawTool.replace(/^skill:/i, '').trim();
      bump(skills, rawTarget || (sName && !SKILL_TOOL_RE.test(sName) ? sName : 'Skill'));
      continue;
    }

    // 2. MCP araçları (mcp__server__tool, mcp:server, call_mcp_tool veya bilinen MCP önekleri)
    if (/^mcp__/i.test(rawTool)) {
      const parts = rawTool.split('__').filter(Boolean);
      const label = parts.length >= 3 ? `${parts[1]} · ${parts.slice(2).join('_')}` : parts.slice(1).join(' · ') || rawTool;
      bump(mcps, label);
      continue;
    }
    if (/^mcp:/i.test(rawTool) || /^call_mcp_tool$/i.test(rawTool) || KNOWN_MCP_PREFIX_RE.test(rawTool)) {
      const label = /^call_mcp_tool$/i.test(rawTool) ? (rawTarget || 'MCP aracı') : rawTool.replace(/^mcp:/i, '');
      bump(mcps, label);
      continue;
    }

    // 3. Kabuk / Terminal komutları
    if (SHELL_TOOL_RE.test(rawTool) || e.kind === 'komut' || e.kind === 'test') {
      bump(commands, shortCmd(rawTarget || rawTool));
      bump(tools, rawTool);
      continue;
    }

    // 4. Standart araçlar (Read, Edit, Write, Grep, Glob, WebSearch vb.)
    bump(tools, rawTool);
  }

  const toSorted = m => [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr'));
  return {
    tools: toSorted(tools),
    mcps: toSorted(mcps),
    skills: toSorted(skills),
    commands: toSorted(commands),
    testPassed,
    testFailed,
    totalEvents: list.length
  };
}

function renderCapItem({ id, ico, label, emptyText, items, extraNote = '' }) {
  const count = items.length;
  const totalCalls = items.reduce((n, x) => n + (x.count || 1), 0);
  const used = count > 0;
  const shown = items.slice(0, 10);
  const more = Math.max(0, items.length - shown.length);

  const listHtml = used
    ? `<ul class="rcap-list">${shown.map(it => `<li class="rcap-row${it.tone ? ' is-' + it.tone : ''}"><span class="rcap-name" title="${esc(it.name)}">${esc(it.name)}</span>${it.count > 1 ? `<em class="rcap-cnt">×${it.count}</em>` : ''}</li>`).join('')}${more ? `<li class="rcap-more">+${more} diğer</li>` : ''}</ul>`
    : `<p class="rcap-empty">${esc(emptyText)}</p>`;

  return `<div class="rcap-slot${used ? ' is-used' : ' is-empty'} is-kind-${id}">
    <button type="button" class="rcap-btn" aria-label="${esc(label + (used ? ': ' + count + ' kullanıldı' : ': kullanılmadı'))}">
      ${icon(ico)}
      ${used ? `<span class="rcap-badge" aria-hidden="true">${count > 9 ? '9+' : count}</span>` : ''}
    </button>
    <div class="rcap-pop" role="tooltip">
      <div class="rcap-pop-head">
        <span class="rcap-pop-title">${icon(ico)}<strong>${esc(label)}</strong></span>
        <span class="rcap-pop-stat">${used ? `${count}${totalCalls > count ? ' · ' + totalCalls + ' çağrı' : ''}` : 'Yok'}</span>
      </div>
      ${extraNote ? `<div class="rcap-pop-note">${esc(extraNote)}</div>` : ''}
      ${listHtml}
    </div>
  </div>`;
}

/**
 * Rapor kartının sağ kenarına yerleşen dikey yetenek rayını üretir.
 * @param {Array<object>} events
 * @returns {string}
 */
export function reportCapRailHtml(events) {
  const caps = collectTurnCapabilities(events);
  const cmdNote = (caps.testPassed || caps.testFailed)
    ? `${caps.testPassed ? caps.testPassed + ' test geçti' : ''}${caps.testPassed && caps.testFailed ? ' · ' : ''}${caps.testFailed ? caps.testFailed + ' test kaldı' : ''}`
    : '';
  return `<aside class="report-cap-rail" aria-label="Görevde kullanılan araçlar ve yetenekler">`
    + renderCapItem({
      id: 'tools',
      ico: 'wrench',
      label: 'Araçlar',
      emptyText: 'Bu görevde harici araç kullanılmadı.',
      items: caps.tools
    })
    + renderCapItem({
      id: 'mcps',
      ico: 'plug',
      label: 'MCP',
      emptyText: 'Bu görevde MCP kullanılmadı.',
      items: caps.mcps
    })
    + renderCapItem({
      id: 'skills',
      ico: 'sparkles',
      label: 'Beceriler',
      emptyText: 'Bu görevde beceri (skill) kullanılmadı.',
      items: caps.skills
    })
    + renderCapItem({
      id: 'commands',
      ico: 'terminal',
      label: 'Komut & Test',
      emptyText: 'Bu görevde terminal komutu çalıştırılmadı.',
      items: caps.commands,
      extraNote: cmdNote
    })
    + `</aside>`;
}

/**
 * Rapor yetenek rayı için kırpılmayan (position: fixed) akıllı hover açılır penceresi.
 * Sağ taraftaki #chatSideDock veya ekran kenarıyla çakışacaksa otomatik olarak sola açılır.
 */
export function initGlobalReportCapHover() {
  if (typeof document === 'undefined' || document.body?.dataset?.reportCapBound) return;
  document.body.dataset.reportCapBound = '1';

  const pop = document.createElement('div');
  pop.id = 'reportCapPop';
  pop.className = 'report-cap-portal';
  pop.setAttribute('role', 'tooltip');
  pop.hidden = true;
  document.body.appendChild(pop);

  let openTimer = null, closeTimer = null, activeSlot = null;

  const clearTimers = () => {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = null;
    closeTimer = null;
  };

  const hide = () => {
    clearTimers();
    pop.classList.remove('is-visible');
    pop.hidden = true;
    activeSlot = null;
  };

  const scheduleHide = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(hide, 180);
  };

  const position = (slot) => {
    if (!slot?.isConnected) return;
    const r = slot.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, pad = 12;
    const dockRect = document.querySelector('#chatSideDock')?.getBoundingClientRect();
    const rightLimit = dockRect && dockRect.width > 0 ? Math.min(vw - pad, dockRect.left - 10) : (vw - pad);
    const pw = Math.min(256, vw - pad * 2);
    pop.style.width = pw + 'px';
    const ph = Math.min(pop.offsetHeight || 160, vh - pad * 2);

    const canRight = (r.right + 10 + pw) <= rightLimit;
    let left = canRight ? (r.right + 10) : (r.left - pw - 10);
    if (left < pad) left = Math.min(rightLimit - pw, Math.max(pad, r.right + 10));
    if (left + pw > vw - pad) left = Math.max(pad, vw - pad - pw);

    let top = r.top - 6;
    if (top + ph > vh - pad) top = Math.max(pad, vh - pad - ph);
    if (top < pad) top = pad;

    pop.dataset.side = canRight ? 'right' : 'left';
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  };

  const show = (slot) => {
    const srcPop = slot.querySelector('.rcap-pop');
    if (!srcPop) return;
    activeSlot = slot;
    pop.innerHTML = srcPop.innerHTML;
    pop.hidden = false;
    position(slot);
    requestAnimationFrame(() => {
      if (!pop.hidden && activeSlot === slot) pop.classList.add('is-visible');
    });
  };

  document.addEventListener('mouseover', e => {
    if (pop.contains(e.target)) { clearTimeout(closeTimer); return; }
    const slot = e.target.closest?.('.rcap-slot');
    if (!slot) return;
    clearTimeout(closeTimer);
    if (activeSlot === slot && !pop.hidden) return;
    clearTimeout(openTimer);
    const delay = !pop.hidden ? 60 : 130;
    openTimer = setTimeout(() => show(slot), delay);
  });

  document.addEventListener('mouseout', e => {
    const fromSlot = e.target.closest?.('.rcap-slot');
    const fromPop = pop.contains(e.target);
    if (!fromSlot && !fromPop) return;
    const to = e.relatedTarget;
    if (to && (pop.contains(to) || (activeSlot && activeSlot.contains(to)))) return;
    clearTimeout(openTimer);
    scheduleHide();
  });

  document.addEventListener('focusin', e => {
    const slot = e.target.closest?.('.rcap-slot');
    if (!slot) return;
    clearTimers();
    show(slot);
  });

  document.addEventListener('focusout', e => {
    if (!activeSlot) return;
    const to = e.relatedTarget;
    if (to && (pop.contains(to) || activeSlot.contains(to))) return;
    scheduleHide();
  });

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) hide(); });
  window.addEventListener('scroll', e => { if (!pop.hidden && !pop.contains(e.target)) hide(); }, true);
}

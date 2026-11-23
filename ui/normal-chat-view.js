// Ajan ve takımlardan tamamen bağımsız Normal CLI Sohbeti görünümü (Kavrix SWAP esintili, Katman tasarım diliyle bütünleşik).
import {btn,esc,icon,idAttr,mark,registry,stamp,modelsForEngine,effortLabel,teamOf} from './shared.js';
import {activityView,messageContext,messageImages} from './composer.js';
import {normalQuotaBox} from './resume.js';
import {normalQueueList} from './queue.js';
import {computeContextSnapshot,contextInspectorHtml,inspectorTabBar} from './context-inspector.js';
import {normalChatTurns,turnRailHtml} from './turn-rail.js';
import {collectSteps,parseTool,STEP_META} from './step-cards.js';
import {shortFileHint,statusFor,statusGlyphHtml,statusHtml} from './live-status.js';
import {renderTodoCard,renderTaskStepsPill} from './todos.js';
import {verifyBadge} from './verify.js';
import {fileLink,projectRel} from './file-link.js';
import {liveDiff,changesDockHtml,collectSessionChanges,formatRichReport,extractSummary} from './chat-view.js';

const stampClock = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const duration = ms => { const sec = Math.max(0, Math.floor((ms || 0) / 1000)); return sec < 60 ? sec + ' sn' : Math.floor(sec / 60) + ' dk ' + String(sec % 60).padStart(2, '0') + ' sn' };

const CLI_MODE_META = [
  ['read', 'eye', 'Salt okunur', 'Dosyaları yalnızca okur ve plan çıkarır; değişiklik yapmaz.'],
  ['write', 'code-2', 'Kodlama (CLI)', 'Standart CLI çalışma akışı; proje dosyalarını düzenleyip doğrulayabilir.'],
  ['full', 'zap', 'Tam erişim', 'CLI izin istemlerini atlar; proje dışına ve geniş komutlara erişebilir.']
];

const NORMAL_STARTERS = [
  ['compass', 'Projeyi özetle', 'Mimarisi, klasör düzeni ve temel akışlarını hızlıca çıkar', 'Bu projenin mimarisini, klasör yapısını ve temel çalışma akışını kısaca özetle.'],
  ['bug', 'Hata ayıkla', 'Belirli bir sorunun kök nedenini bul ve çözüm uygula', 'Şu hatanın kök nedenini kodda bulup düzelt ve ilgili testlerle doğrula: '],
  ['sparkles', 'Özellik geliştir', 'İstenen değişikliği planla, uygula ve test sonuçlarıyla bildir', 'Şu özelliği projeye temiz biçimde uygula ve testlerini çalıştırarak sonucu özetle: ']
];

function renderNormalTrace(s, m, providerName, isDetailed) {
  const feed = (m.steps || []).map(st => ({ ...st, task: m.id }));
  const steps = collectSteps(feed, m.id);
  if (!steps.length) return '';
  const counts = { okuma: 0, arama: 0, düzenleme: 0, düşünme: 0, test: 0, komut: 0 };
  for (const st of steps) if (st.kind in counts) counts[st.kind]++;
  const statPills = [
    counts.okuma && `${counts.okuma} okuma`,
    counts.arama && `${counts.arama} tarama`,
    counts.düzenleme && `${counts.düzenleme} düzenleme`,
    counts.düşünme && `${counts.düşünme} düşünme`,
    counts.test && `${counts.test} test`,
    counts.komut && `${counts.komut} komut`
  ].filter(Boolean);
  const lastStep = steps.at(-1);
  const warnStep = steps.findLast(st => st.kind === 'hata' || st.kind === 'kaldı');
  const previewStep = warnStep || lastStep;
  const previewText = previewStep ? (previewStep.target || previewStep.rest || previewStep.title || '') : '';
  const rows = steps.map(st => {
    const [ico] = STEP_META[st.kind] || STEP_META.diğer;
    const what = st.type === 'tool' ? st.target : (st.title || st.rest || '');
    const rel = st.kind === 'düzenleme' && projectRel(st.target, s.project);
    const targetHtml = rel ? fileLink(rel, String(what).slice(0, 140)) : what ? `<span class="trace-step-text">${esc(String(what).slice(0, 180))}</span>` : '';
    const detail = st.rest && st.rest !== what ? st.rest : '';
    return `<li class="trace-step trace-${esc(st.kind)}"><span class="trace-step-ico">${icon(ico)}</span><div class="trace-step-body"><div class="trace-step-line"><span class="trace-step-lbl">${statusHtml(st)}</span>${targetHtml}${st.count > 1 ? `<small class="trace-step-cnt">×${st.count}</small>` : ''}<time>${stampClock(st.time)}</time></div>${detail ? `<details class="trace-step-detail"><summary>${icon('chevron-right')}Ayrıntı</summary><pre>${esc(detail.slice(0, 900))}</pre></details>` : ''}</div></li>`;
  }).join('');
  return `<details class="msg-trace-card${isDetailed ? ' is-detailed' : ''}" data-trace-id="ntr-${esc(m.id)}"${isDetailed ? ' open' : ''}>
    <summary>
      <span class="trace-chev">${icon('chevron-right')}</span>
      <span class="trace-badge-ico">${icon('terminal')}</span>
      <strong class="trace-agent">${esc(providerName)}</strong>
      <span class="trace-count">${steps.length} adım</span>
      ${isDetailed ? `<span class="trace-stats">${statPills.map(p => `<span class="trace-stat-pill">${esc(p)}</span>`).join('')}</span>` : `<span class="trace-preview">${esc(previewText.slice(0, 110))}</span>`}
      <time class="trace-time">${stampClock(lastStep.time)}</time>
    </summary>
    <div class="trace-body"><ol class="trace-timeline">${rows}</ol></div>
  </details>`;
}

function renderNormalTodos(todos, running, { compact = false } = {}) {
  const items = todos?.items || [];
  if (!items.length) return '';
  return renderTodoCard({ items, title: 'Yapılacaklar', running, compact });
}

export function normalStepsHtml(s, chat) {
  if (!chat) return '';
  const liveMsg = (chat.messages || []).findLast(m => m.role === 'assistant' && m.running);
  if (!liveMsg) return '';
  const feed = (liveMsg.steps || []).map(st => ({ ...st, task: liveMsg.id }));
  const steps = collectSteps(feed, liveMsg.id);
  const recent = steps.slice(-3), older = steps.slice(0, -3);
  const provider = registry[liveMsg.engine || chat.engine]?.name || chat.engine;
  const row = (st, open, live) => {
    const [ico] = STEP_META[st.kind] || STEP_META.diğer;
    const what = st.type === 'tool' ? st.target : st.rest || st.title;
    const rel = st.kind === 'düzenleme' && projectRel(st.target, s.project);
    const target = rel ? fileLink(rel, String(what).slice(0, 160)) : what ? `<code class="step-target">${esc(String(what).slice(0, 160))}</code>` : '';
    const more = open && st.rest && what !== st.rest ? `<pre class="step-detail">${esc(st.rest.slice(0, 600))}</pre>` : '';
    return `<li class="step-card step-${esc(st.kind)}${live ? ' is-live' : ''}">${icon(ico)}<div class="step-main"><div class="step-line"><b>${esc(provider)}</b><span class="step-label">${statusHtml(st, { live })}</span>${target}${st.count > 1 ? `<small class="step-count">×${st.count}</small>` : ''}<time>${stamp(st.time)}</time></div>${more}</div></li>`;
  };
  const statusText = liveMsg.liveStatus?.text || 'Yanıt hazırlanıyor';
  const since = liveMsg.liveStatus?.since || liveMsg.time || Date.now();
  const body = (older.length ? `<details class="step-older"><summary>${older.length} önceki adım</summary><ol class="step-list">${older.map(st => row(st, false, false)).join('')}</ol></details>` : '')
    + (recent.length ? `<ol class="step-list">${recent.map((st, i) => row(st, true, i === recent.length - 1)).join('')}</ol>` : '');
  return `<section class="step-cards is-running normal-live-card" aria-label="CLI çalışma adımları" aria-live="polite">
    <header><span>${icon('terminal')}${esc(provider)} · ${esc(statusText.slice(0, 80))}</span><small><time data-since="${since}">${duration(Date.now() - since)}</time> · ${steps.length} adım</small></header>
    ${body}
  </section>${renderNormalTodos(liveMsg.todos, true)}`;
}

// Özet modda Normal CLI için sade canlı durum satırı (sağlayıcı + saat + animasyon + kısa durum + süre).
export function normalSummaryLiveHtml(s, chat) {
  if (!chat) return '';
  const liveMsg = (chat.messages || []).findLast(m => m.role === 'assistant' && m.running);
  if (!liveMsg) return '';
  const feed = (liveMsg.steps || []).map(st => ({ ...st, task: liveMsg.id }));
  const steps = collectSteps(feed, liveMsg.id);
  const lastStep = steps.at(-1);
  const rawStatus = liveMsg.liveStatus?.text || '';
  let bestStep = lastStep;
  if (!bestStep) {
    if (rawStatus && !/^yanıt hazırlanıyor/i.test(rawStatus)) {
      const { tool, target, rest } = parseTool(rawStatus);
      bestStep = target ? { type: 'tool', kind: 'diğer', tool, target, rest, title: rawStatus } : { type: 'cli', kind: 'cli', title: rawStatus, target: '', rest: '' };
    } else {
      bestStep = { type: 'tool', kind: 'düşünme', title: 'Düşünüyor', target: '', rest: '' };
    }
  }
  const st = statusFor(bestStep, { live: true });
  const fileHint = shortFileHint(bestStep);
  const focusText = String(liveMsg.liveFocus?.text || '').trim();
  const statusLabelText = focusText || st.text;
  const eng = liveMsg.engine || chat.engine;
  const provider = registry[eng]?.name || eng;
  const since = liveMsg.liveStatus?.since || liveMsg.time || Date.now();
  const clockStr = new Date(since).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const checklistHtml = renderNormalTodos(liveMsg.todos, true, { compact: true });
  return `<div class="summary-live-stack is-normal-summary-live" role="status" aria-live="polite" aria-label="Canlı CLI durumu">`
    + checklistHtml
    + `<div class="summary-live-row is-normal" data-status="${st.id}" data-anim="${esc(st.anim)}">`
    + `<div class="summary-live-avatar is-normal-mark">${mark(eng)}</div>`
    + `<div class="summary-live-body">`
    + `<div class="summary-live-head">`
    + `<strong class="summary-live-name">${esc(provider)}</strong>`
    + `<span class="summary-live-clock">${esc(clockStr)}</span>`
    + `</div>`
    + `<div class="summary-live-status">`
    + statusGlyphHtml(st, { live: true })
    + `<span class="summary-live-text${focusText ? ' is-focus' : ''}" title="${esc(statusLabelText)}">${esc(statusLabelText)}</span>`
    + (fileHint ? `<code class="summary-live-file" title="${esc(fileHint)}">${esc(fileHint)}</code>` : '')
    + `<span class="summary-live-dot" aria-hidden="true">·</span>`
    + `<time class="summary-live-elapsed" data-since="${since}" data-compact-time="1">${duration(Date.now() - since)}</time>`
    + `<button type="button" class="summary-live-peek" data-activity-view="detayli" title="Detaylı adımları aç" aria-label="Detaylı adımları aç">${icon('chevron-right')}</button>`
    + `</div>`
    + `</div>`
    + `</div>`
    + `</div>`;
}

export function normalInspectorHtml(s, chat) {
  if (!chat) return '<small class="records-empty">Bir normal CLI sohbeti seç veya başlat.</small>';
  const running = (s.normalChatRunning || []).includes(chat.id);
  const provider = registry[chat.engine] || { name: chat.engine, vendor: '' };
  const info = s.engines?.[chat.engine];
  const models = modelsForEngine(s, chat.engine);
  const modelObj = models.find(m => m.id === chat.model);
  const msgs = chat.messages || [];
  const tokens = msgs.reduce((n, m) => n + (Number(m.tokens) || 0), 0);
  const cost = msgs.reduce((n, m) => n + (typeof m.cost === 'number' ? m.cost : 0), 0);
  const hasCost = msgs.some(m => typeof m.cost === 'number');
  const edited = [...new Set(msgs.flatMap(m => m.edited || []))];
  const lastReply = [...msgs].reverse().find(m => m.role === 'assistant');
  const recentSteps = (lastReply?.steps || []).slice(-8).reverse();
  return `<div class="normal-insp-card">
      <div class="normal-insp-head">${mark(chat.engine)}<div><strong>${esc(provider.name)}</strong><small>${esc(info?.installed ? (info.auth || 'Kurulu') : 'Kurulum kontrol et')}</small></div></div>
      <dl class="normal-insp-meta">
        <div><dt>Model</dt><dd>${esc(modelObj?.name || chat.model || 'Sağlayıcı varsayılanı')}</dd></div>
        <div><dt>Efor</dt><dd>${esc(effortLabel(chat.effort))}</dd></div>
        <div><dt>CLI Modu</dt><dd>${esc(CLI_MODE_META.find(([k]) => k === chat.cliMode)?.[2] || 'Kodlama')}</dd></div>
        <div><dt>Oturum</dt><dd class="mono">${esc(chat.nativeSessionId ? chat.nativeSessionId.slice(0, 14) + '…' : 'Yeni turda oluşur')}</dd></div>
        <div><dt>Kullanım</dt><dd class="mono">${tokens ? tokens.toLocaleString('tr-TR') + ' token' : '—'}${hasCost ? ' · $' + cost.toFixed(4) : ''}</dd></div>
      </dl>
    </div>
    ${edited.length ? `<div class="normal-insp-box"><h3>Değişen dosyalar (${edited.length})</h3><div class="normal-insp-files">${edited.slice(0, 12).map(f => fileLink(f)).join('')}</div></div>` : ''}
    ${recentSteps.length ? `<div class="normal-insp-box"><h3>Son CLI adımları</h3><div class="agent-activity-log">${recentSteps.map(e => `<div><small>${stampClock(e.time)} · ${esc(e.title)}</small>${e.detail ? `<p>${esc(String(e.detail).slice(0, 160))}</p>` : ''}</div>`).join('')}</div></div>` : ''}
    ${liveDiff(s, running ? 1 : 0)}`;
}

export function normalChatView(s, chat, draft, ctx, directory) {
  const running = !!chat && (s.normalChatRunning || []).includes(chat.id);
  const isDetailed = activityView() === 'detayli';
  if (!chat) {
    const providerCards = Object.entries(registry).map(([k, r]) => {
      const info = s.engines?.[k], ok = !!info?.installed;
      return `<button type="button" class="normal-start-card" data-action="newNormalChat" data-engine="${esc(k)}">${mark(k)}<span><b>${esc(r.name)}</b><small>${esc(ok ? (info.auth || 'Hazır') : 'CLI kurulu değil')}</small></span>${icon('arrow-right')}</button>`;
    }).join('');
    return `<div class="conversation-space"><div class="chats conversation-grid is-normal-chat">
      ${directory}
      <section class="panel chat-main normal-chat-main" aria-label="Normal CLI sohbeti">
        <header class="chat-header"><div class="chat-header-identity row"><span class="normal-chat-emblem">${icon('terminal')}</span><div><h2>Normal CLI Sohbeti</h2><small>Ajan ve takımdan bağımsız doğrudan komut satırı oturumu</small></div></div></header>
        <div class="chat-log-wrap"><div class="chat-log conversation-log"><div class="conversation-thread"><div class="chat-welcome normal-welcome"><div class="chat-emblem is-normal">${icon('terminal')}</div><h2>Doğrudan CLI ile başla</h2><p>Herhangi bir ajan profili, rol veya takım ataması olmadan seçtiğin sağlayıcı, model ve akıl yürütme düzeyiyle doğrudan çalış.</p><div class="normal-start-grid">${providerCards}</div></div></div></div></div>
      </section>
      <aside id="chatInspector" class="panel chat-inspector" aria-label="CLI oturum ayrıntıları"><header><h2>CLI oturumu</h2><span class="chat-status"><i class="dot off"></i>Oturum seçilmedi</span></header><div id="normalInspector">${normalInspectorHtml(s, null)}</div></aside>
    </div></div>`;
  }

  const provider = registry[chat.engine] || { name: chat.engine, vendor: '', color: '#d3ed94' };
  const models = modelsForEngine(s, chat.engine);
  const currentModel = models.find(m => m.id === chat.model);
  const efforts = currentModel?.efforts?.length ? currentModel.efforts : (!chat.model ? [...new Set(models.flatMap(m => m.efforts || []))] : []);
  const tiers = currentModel?.tiers || [];
  const cliModeEntry = CLI_MODE_META.find(([k]) => k === chat.cliMode) || CLI_MODE_META[1];
  const msgs = chat.messages || [];
  const totalTokens = msgs.reduce((n, m) => n + (Number(m.tokens) || 0), 0);
  const totalCost = msgs.reduce((n, m) => n + (typeof m.cost === 'number' ? m.cost : 0), 0);
  const hasCost = msgs.some(m => typeof m.cost === 'number');
  const lastReply = [...msgs].reverse().find(m => m.role === 'assistant');
  const queue = chat.queue || [];

  const viewBar = msgs.length ? `<div class="chat-view-bar">
    <div class="chat-view-bar-left"><i class="dot ${isDetailed ? 'is-det' : 'is-sum'}"></i><span>${isDetailed ? '<strong>Detaylı mod</strong> · CLI adımları, araç çağrıları ve tüm çıktı' : '<strong>Özet modu</strong> · Canlı kısa CLI durumu ve temiz yanıtlar'}</span></div>
    <div class="chat-view-bar-switch" role="group" aria-label="Sohbet görünüm modu">
      <button type="button" data-activity-view="ozet" class="${!isDetailed ? 'active' : ''}" aria-pressed="${!isDetailed}">Özet</button>
      <button type="button" data-activity-view="detayli" class="${isDetailed ? 'active' : ''}" aria-pressed="${isDetailed}">Detaylı</button>
    </div>
  </div>`: '';

  const soloAvailable = (s.agents || []).filter(a => a.enabled && !teamOf(s, a.id));
  const modeCards = '<div class="chat-mode-cards is-triple">'
    + btn('newNormalChat', '<b>Normal Sohbet</b><small>Ajansız doğrudan CLI</small>', 'terminal', 'active')
    + (soloAvailable.length
      ? btn('channel', '<b>Bireysel</b><small>Bağımsız ajanla çalış</small>', 'message-square', '', idAttr(soloAvailable[0].id))
      : btn('agent', '<b>Bireysel</b><small>Bağımsız ajan oluştur</small>', 'user-plus', ''))
    + (s.teams?.length
      ? btn('channel', '<b>Ekip</b><small>Lider veya @üye çalışır</small>', 'users', '', idAttr(s.teams[0].id))
      : btn('roomAdd', '<b>Ekip</b><small>Yeni takım kur</small>', 'users', '')) + '</div>';

  const welcome = `${modeCards}<div class="chat-welcome normal-welcome">
    <div class="chat-emblem is-normal">${mark(chat.engine)}</div>
    <h2>${esc(provider.name)} ile doğrudan çalış</h2>
    <p>Ajansız normal CLI oturumu. Sağlayıcı, model ve akıl yürütme düzeyini alttaki çubuktan dilediğin zaman değiştir.</p>
    <div class="chat-starters">${NORMAL_STARTERS.map(([k, lbl, desc, prompt]) => `<button type="button" data-action="chatPrompt" class="chat-starter" data-prompt="${esc(prompt)}"><span class="chat-starter-top"><b>${esc(lbl)}</b><span class="chat-starter-ico">${icon(k)}</span></span><span class="chat-starter-desc">${esc(desc)}</span></button>`).join('')}</div>
  </div>`;

  const openDocks = ctx?.openChangeDocks instanceof Set ? ctx.openChangeDocks : new Set();
  const liveMsg = msgs.findLast(m => m.role === 'assistant' && m.running);
  const liveChangeItems = liveMsg ? collectSessionChanges([liveMsg], s.project) : [];

  const history = msgs.map((m, msgIdx) => {
    if (m.role === 'user') {
      const anchorId = 'turn-' + String(m.id || msgIdx);
      return `<article class="conversation-message is-user" data-who="user" data-turn-anchor="${esc(anchorId)}"><div class="message-avatar">${icon('user-round')}</div><div class="message-content"><div class="message-meta"><strong>Sen</strong><time>${stamp(m.time)}</time></div>${messageImages(m)}<div class="message-text">${esc(m.text)}</div><div class="reply-tools">${btn('normalChatFork', 'Buradan çatalla', 'git-branch', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}</div>${messageContext(m)}</div></article>`;
    }
    if (m.running) return '';
    const turnProvider = registry[m.engine || chat.engine]?.name || m.engine || provider.name;
    const traceHtml = renderNormalTrace(s, m, turnProvider, isDetailed);
    const turnStepsHtml = m.todos?.items?.length
      ? renderTaskStepsPill({ items: m.todos.items, durationMs: m.durationMs || 0, id: 'nts-' + m.id })
      : '';
    const turnChangeItems = collectSessionChanges([m], s.project);
    const turnDockId = 'ncd-' + m.id;
    const turnChangesHtml = turnChangeItems.length
      ? changesDockHtml(s, { running: false, items: turnChangeItems, open: openDocks.has(turnDockId), scopeLabel: 'Bu görev', id: turnDockId, compact: true })
      : '';
    const { headline, collapsible } = extractSummary(m.text || '');
    const richBody = m.text ? formatRichReport(m.text) : '';
    const isQuotaReply = Boolean(chat.quotaWait && chat.quotaWait.replyId === m.id);
    const cardBody = m.error && !m.text
      ? (isQuotaReply
        ? `<div class="work-error quota-inline-note"><span class="work-error-text">${esc(m.error)}</span></div>`
        : `<div class="work-error resumable"><span class="work-error-text">${esc(m.error)}</span>${btn('normalChatResume', 'Kaldığı yerden devam', 'rotate-cw', 'work-resume', idAttr(chat.id))}</div>`)
      : (!isDetailed && collapsible
        ? `<p class="report-headline">${esc(headline)}</p><div class="report-divider"></div><details class="report-accordion" data-report-id="nrp-${esc(m.id)}"><summary>${icon('chevron-right')}<span>Yanıtın tamamı</span></summary><div class="report-full-body">${richBody}</div></details>`
        : `<div class="report-full-body">${richBody}</div>`);
    const vTask = m.verification || m.edited?.length ? { status: 'Bitti', verification: m.verification, edited: m.edited } : null;
    const metaTag = [m.model || '', m.effort || '', m.durationMs ? duration(m.durationMs) : ''].filter(Boolean).join(' · ');
    return `<div class="agent-turn is-normal-turn">
      ${traceHtml}
      ${turnStepsHtml}
      <article class="conversation-message is-agent is-normal-msg">
        <div class="message-avatar is-normal-avatar">${mark(m.engine || chat.engine)}</div>
        <div class="message-content">
          <div class="message-text report-card${isDetailed ? ' is-detailed' : ''}">
            <div class="report-head">
              <div class="report-head-left">
                <strong class="report-author">${esc(turnProvider)}</strong>
                <span class="report-badge is-normal-badge">${icon('terminal')}CLI</span>
                ${metaTag ? `<span class="message-agent-tag">${esc(metaTag)}</span>` : ''}
                ${vTask ? verifyBadge(vTask, { compact: true }) : ''}
              </div>
              <time class="report-time">${stampClock(m.time)}</time>
            </div>
            ${cardBody}
          </div>
          ${turnChangesHtml}
          ${m.text ? `<div class="reply-tools">${btn('normalReplyCopy', 'Kopyala', 'copy', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}${btn('normalChatFork', 'Buradan çatalla', 'git-branch', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}</div>` : ''}
        </div>
      </article>
    </div>`;
  }).join('');

  const queueHtml = normalQueueList(chat, { open: ctx?.queueOpen !== false });

  const quotaBar = chat.quotaWait ? normalQuotaBox(chat) : '';
  const errorBar = !quotaBar && !running && lastReply?.error && lastReply.text ? `<div class="work-error resumable" role="status"><span class="work-error-text">${esc(lastReply.error)}</span>${btn('normalChatResume', 'Kaldığı yerden devam', 'rotate-cw', 'work-resume', idAttr(chat.id))}</div>` : '';

  const providerOptions = Object.entries(registry).map(([k, r]) => {
    const ok = s.engines?.[k]?.installed;
    return `<option value="${esc(k)}" ${chat.engine === k ? 'selected' : ''}>${esc(r.name + (ok === false ? ' · kurulu değil' : ''))}</option>`;
  }).join('');

  const modelListHtml = `<button type="button" class="listbtn${!chat.model ? ' active' : ''}" data-normal-model="" data-model-search="varsayılan default"><span class="normal-model-opt"><b>Sağlayıcı varsayılanı</b><small>CLI varsayılan modeli</small></span></button>` +
    models.map(m => `<button type="button" class="listbtn${chat.model === m.id ? ' active' : ''}" data-normal-model="${esc(m.id)}" data-model-search="${esc((m.name || '') + ' ' + m.id)}"><span class="normal-model-opt"><b>${esc(m.name || m.id)}</b><small class="mono">${esc(m.id)}${m.efforts?.length ? ' · ' + m.efforts.length + ' efor' : ''}</small></span></button>`).join('');

  const effortOptions = `<option value="" ${!chat.effort ? 'selected' : ''}>Varsayılan efor</option>` +
    efforts.map(e => `<option value="${esc(e)}" ${chat.effort === e ? 'selected' : ''}>${esc(effortLabel(e))}</option>`).join('');

  const cliModePop = `<details class="normal-cli-mode">
    <summary title="Normal CLI çalışma modu (Ajan Profil İzinlerinden bağımsızdır)">${icon(cliModeEntry[1])}<span>${esc(cliModeEntry[2])}</span></summary>
    <div class="permission-pop"><b>CLI çalışma modu</b><small class="normal-mode-note">Bu oturuma özeldir; ajan Profil İzinlerine bağlı değildir.</small>
      ${CLI_MODE_META.map(([k, ico, title, desc]) => `<label><input type="radio" name="normalCliMode" value="${k}" ${chat.cliMode === k ? 'checked' : ''} ${running ? 'disabled' : ''}><span><strong>${title}</strong><small>${desc}</small></span></label>`).join('')}
    </div>
  </details>`;

  const modelMenu = `<details class="normal-model-picker" id="normalModelPicker">
    <summary title="Model, hız ve web ayarları">${icon('cpu')}<span class="normal-model-label">${esc(currentModel?.name || chat.model || 'Varsayılan model')}</span>${icon('chevron-down')}</summary>
    <div class="normal-model-pop">
      <div class="pop-head"><span>${esc(provider.name)} Modelleri</span><em>${models.length} model</em></div>
      <div class="normal-model-search-wrap">${icon('search')}<input type="search" id="normalModelSearch" placeholder="Model ara…" aria-label="Model ara"></div>
      <div class="normal-model-list">${modelListHtml}</div>
      <div class="normal-model-extra">
        ${tiers.length ? `<label class="field"><span>Hız modu</span><select data-normal-setting="fast" ${running ? 'disabled' : ''}><option value="" ${!chat.fast ? 'selected' : ''}>Standart</option>${tiers.map(t => `<option value="${esc(t)}" ${chat.fast === t ? 'selected' : ''}>${esc(t === 'priority' ? 'Fast · öncelikli' : t)}</option>`).join('')}</select></label>` : ''}
        <label class="field"><span>Web araştırması</span><select data-normal-setting="webMode" ${running ? 'disabled' : ''}>
          <option value="default" ${(chat.webMode || 'default') === 'default' ? 'selected' : ''}>Varsayılan</option>
          <option value="on" ${chat.webMode === 'on' ? 'selected' : ''}>Açık</option>
          <option value="off" ${chat.webMode === 'off' ? 'selected' : ''}>Kapalı</option>
        </select></label>
      </div>
    </div>
  </details>`;

  const sendBtn = `<button type="submit" class="primary conversation-send" title="${running ? 'Sıraya ekle' : 'Gönder'}">${icon(running ? 'list-ordered' : 'send')}<span>${running ? 'Sıraya ekle' : 'Gönder'}</span></button>`;

  const inspTab = ctx?.inspectorTab === 'context' ? 'context' : 'status';
  const ctxSnap = computeContextSnapshot(s, { mode: 'normal', chat });
  const ctxHtml = inspTab === 'context' ? contextInspectorHtml(s, { mode: 'normal', chat }) : '';
  return `<div class="conversation-space"><div class="chats conversation-grid is-normal-chat">
    ${directory}
    <section class="panel chat-main normal-chat-main" aria-label="Normal CLI sohbeti">
      <header class="chat-header">
        <div class="chat-header-identity row">
          <span class="normal-chat-emblem">${mark(chat.engine)}</span>
          <div class="normal-head-copy">
            <div class="normal-head-title"><h2>${esc(chat.title)}</h2><span class="normal-cli-badge">NORMAL CLI</span></div>
            <small>${esc(provider.name)} · ${esc(currentModel?.name || chat.model || 'Varsayılan model')}${chat.effort ? ' · ' + esc(chat.effort) : ''}${running ? ' · Çalışıyor' : ''}</small>
          </div>
        </div>
        <div class="chat-header-actions">
          <div class="chat-toolbar-capsule">
            ${btn('normalChatWorktree', chat.worktree ? 'Yalıtılmış ⑂' : 'Yalıt', 'git-branch', 'mini' + (chat.worktree ? ' is-active-wt' : ''), idAttr(chat.id) + ' title="Bu CLI sohbetini ayrı git çalışma ağacında yürüt"')}
            ${btn('normalChatInstruction', chat.instruction ? 'Talimat ✓' : 'Talimat', 'scroll-text', 'mini' + (chat.instruction ? ' is-active-inst' : ''), idAttr(chat.id) + ' title="Bu CLI sohbetine sabit talimat ekle"')}
            <span class="normal-usage-pill" title="Bu CLI oturumundaki toplam kullanım">${icon('gauge')}${totalTokens ? totalTokens.toLocaleString('tr-TR') + ' token' : '—'}${hasCost ? ' · $' + totalCost.toFixed(3) : ''}</span>
          </div>
          ${running ? btn('normalChatStop', 'Durdur', 'square', 'mini danger', idAttr(chat.id)) : ''}
          <div class="chat-toolbar-icons">
            ${btn('deleteCurrentSession', '', 'trash-2', 'icon-btn', 'title="' + (running ? 'Çalışmayı durdur ve oturumu sil' : 'Bu oturumu sil') + '" aria-label="' + (running ? 'Çalışmayı durdur ve oturumu sil' : 'Bu oturumu sil') + '"')}
            ${btn('chatPanel', '', 'panel-right', 'icon-btn chat-panel-toggle', 'title="CLI oturum ayrıntıları" aria-label="CLI oturum ayrıntıları" aria-controls="chatInspector" aria-expanded="false"')}
          </div>
        </div>
      </header>
      <div class="chat-log-wrap">
        ${turnRailHtml(normalChatTurns(msgs))}
        <div class="chat-log conversation-log" id="chatLog" aria-label="Normal CLI mesaj geçmişi">
          <div class="conversation-thread ${isDetailed ? 'is-detailed-mode' : 'is-summary-mode'}">
            ${viewBar}
            ${history || welcome}
            <div id="normalSummaryLive">${normalSummaryLiveHtml(s, chat)}</div>
            <div id="normalSteps">${normalStepsHtml(s, chat)}</div>
            <div id="chatChangesDock">${changesDockHtml(s, { running, items: liveChangeItems, open: ctx?.changesOpen !== false, scopeLabel: 'Aktif görev', id: 'live', compact: true })}</div>
            ${quotaBar}${errorBar}
          </div>
        </div>
        <button type="button" id="btnScrollBottom" class="chat-scroll-btn" title="En alta in" aria-label="En alta in" hidden>${icon('arrow-down')}</button>
      </div>
      <div id="normalQueue" class="queue-dock-host">${queueHtml}</div>
      <form class="ctx-composer conversation-composer normal-composer" id="normalComposer" data-normal-id="${esc(chat.id)}">
        <div class="conversation-editor">
          <div class="composer-scope normal-scope">
            <span class="normal-scope-tag">${icon('terminal')} Bağımsız CLI</span>
            <span title="${esc(s.project)}">${icon('folder-open')} ${esc(s.projects?.find(p => p.folder === s.project)?.name || s.project.split(/[\\/]/).at(-1))}</span>
          </div>
          <textarea id="chatInput" data-normal-id="${esc(chat.id)}" placeholder="${esc(provider.name)} ile doğrudan konuş… · Ctrl+Enter ile gönder" aria-label="Mesaj" required rows="2">${esc(draft || '')}</textarea>
          <div class="conversation-toolbar normal-toolbar">
            <div class="normal-toolbar-left">
              <div id="chatContext" class="ctx-context"></div>
              ${cliModePop}
            </div>
            <div class="conversation-controls normal-controls">
              <div class="normal-engine-bar" role="group" aria-label="Sağlayıcı, model ve efor seçimi">
                <label class="normal-pill-select" title="CLI Sağlayıcı">
                  ${mark(chat.engine)}
                  <select data-normal-setting="engine" aria-label="Sağlayıcı" ${running ? 'disabled' : ''}>${providerOptions}</select>
                </label>
                ${modelMenu}
                <label class="normal-pill-select normal-effort-select" title="Akıl yürütme / efor düzeyi">
                  ${icon('sparkles')}
                  <select data-normal-setting="effort" aria-label="Akıl yürütme düzeyi" ${running || !efforts.length ? 'disabled' : ''}>${effortOptions}</select>
                </label>
              </div>
              ${btn('notebook', '', 'notebook-pen', 'icon-btn', 'aria-label="Not defteri"')}
              ${sendBtn}
            </div>
          </div>
        </div>
        <small class="conversation-key"><span>Normal CLI sohbeti · ajan/takım gerektirmez</span><span><kbd>Ctrl</kbd> + <kbd>Enter</kbd> ile gönder</span></small>
      </form>
    </section>
    <aside id="chatInspector" class="panel chat-inspector" aria-label="CLI oturum ayrıntıları"><header><h2>CLI oturumu</h2><span class="chat-status"><i class="dot ${running ? 'warm' : 'off'}"></i>${running ? 'Çalışıyor' : 'Hazır'}</span></header>${inspectorTabBar(inspTab, ctxSnap.usedPct)}<div class="insp-pane" data-insp-pane="status"${inspTab === 'context' ? ' hidden' : ''}><div id="normalInspector">${normalInspectorHtml(s, chat)}</div></div><div id="ctxContextPanel" class="insp-pane" data-insp-pane="context"${inspTab !== 'context' ? ' hidden' : ''}>${ctxHtml}</div></aside>
  </div></div>`;
}

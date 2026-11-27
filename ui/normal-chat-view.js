// Ajan ve takımlardan tamamen bağımsız Normal CLI Sohbeti görünümü (Kavrix SWAP esintili, Katman tasarım diliyle bütünleşik).
import { btn, esc, icon, idAttr, mark, registry, stamp, modelsForEngine, effortLabel, teamOf } from './shared.js';
import { activityView, messageContext, messageImages } from './composer.js';
import { normalQuotaBox } from './resume.js';
import { normalQueueList } from './queue.js';
import { computeContextSnapshot, contextInspectorHtml, inspectorTabBar, warmthAlertHtml } from './context-inspector.js';
import { countDisabledTools } from './chat-tools-modal.js';
import { normalChatTurns, turnRailHtml } from './turn-rail.js';
import { chatSideDockHtml } from './chat-side-dock.js';
import { collectSteps, parseTool, STEP_META, diffFor, fileExtBadgeHtml } from './step-cards.js';
import { shortFileHint, statusFor, statusGlyphHtml, statusHtml } from './live-status.js';
import { renderTaskStepsPill, deriveAutoTodos, todoDockHtml, resolveNormalTodoDock } from './todos.js';
import { renderTurnQuotaPill, renderSessionQuotaCard } from './quota-report.js';
import { renderSessionCodeStatsCard } from './session-code-stats.js';
import { verifyBadge } from './verify.js';
import { fileLink, projectRel } from './file-link.js';
import { liveDiff, changesDockHtml, collectSessionChanges, formatRichReport, extractSummary } from './chat-view.js';
import { buildInterleavedSegments, renderInterleavedTimelineHtml, renderRichStepRows, bgTaskCardHtml } from './interleaved-stream.js';
import { heartbeatStatusLineHtml } from './heartbeat-display.js';
import { richResultStripHtml, interactionCardsHtml } from './interaction-cards.js';
import { reportCapRailHtml } from './report-cap-rail.js';

const stampClock = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const duration = ms => {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  if (sec < 60) return sec + ' sn';
  const mins = Math.floor(sec / 60);
  const remSec = String(sec % 60).padStart(2, '0');
  if (mins < 60) return mins + ' dk ' + remSec + ' sn';
  const hrs = Math.floor(mins / 60);
  const remMin = String(mins % 60).padStart(2, '0');
  return hrs + ' sa ' + remMin + ' dk ' + remSec + ' sn';
};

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
  const { segments } = buildInterleavedSegments(feed, m.id, { finalText: m.text || '' });
  if (!segments.length) return '';
  const eng = m.engine || '';
  return renderInterleavedTimelineHtml(segments, {
    project: s.project,
    liveDiff: s.liveDiff || null,
    idPrefix: 'ntr-' + m.id,
    openGroups: isDetailed,
    authorFor: () => ({ glyph: eng ? `<span class="il-say-glyph is-cli">${mark(eng)}</span>` : '', name: providerName, tag: 'CLI' }),
    formatText: formatRichReport
  });
}

export function normalStepsHtml(s, chat) {
  if (!chat) return '';
  const liveMsg = (chat.messages || []).findLast(m => m.role === 'assistant' && m.running);
  if (!liveMsg) return '';
  const feed = (liveMsg.steps || []).map(st => ({ ...st, task: liveMsg.id }));
  const eng = liveMsg.engine || chat.engine;
  const provider = registry[eng]?.name || chat.engine;
  const streamText = String(liveMsg.liveStream || '').trim();
  const streamHtml = streamText ? `<div class="live-stream-preview">${formatRichReport(streamText.slice(-3000))}</div>` : '';
  const { segments } = buildInterleavedSegments(feed, liveMsg.id);
  if (segments.length) {
    return renderInterleavedTimelineHtml(segments, {
      project: s.project,
      liveDiff: s.liveDiff || null,
      idPrefix: 'nlv-' + liveMsg.id,
      openGroups: false,
      openLastGroup: true,
      liveLastGroup: true,
      authorFor: () => ({ glyph: `<span class="il-say-glyph is-cli">${mark(eng)}</span>`, name: provider, tag: 'CLI' }),
      formatText: formatRichReport
    }) + streamHtml;
  }
  const statusText = liveMsg.liveStatus?.text || 'Yanıt hazırlanıyor';
  const since = liveMsg.liveStatus?.since || liveMsg.time || Date.now();
  return `<div class="il-stream"><details class="il-step-group is-live" data-trace-id="nlv-${esc(liveMsg.id)}-init" open><summary><span class="il-step-sum">${esc(provider)} · ${esc(statusText.slice(0, 80))}</span><span class="il-live-pill"><i></i>sürüyor</span><span class="il-step-dur"><time data-since="${since}">${duration(Date.now() - since)}</time></span></summary></details></div>` + streamHtml;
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
  const { hasNarration, segments } = buildInterleavedSegments(feed, liveMsg.id);
  const narrationHtml = hasNarration
    ? renderInterleavedTimelineHtml(segments, {
      project: s.project,
      idPrefix: 'nsum-' + liveMsg.id,
      openGroups: false,
      skipTrailingSteps: true,
      authorFor: () => ({ glyph: `<span class="il-say-glyph is-cli">${mark(eng)}</span>`, name: provider, tag: 'CLI' }),
      formatText: formatRichReport
    })
    : '';
  const liveStreamTxt = String(liveMsg.liveStream || '').trim();
  const liveSnippet = liveStreamTxt ? liveStreamTxt.slice(-260).replace(/\s+/g, ' ') : '';
  const hbHtml = liveMsg.heartbeat ? heartbeatStatusLineHtml(liveMsg.heartbeat) : '';
  return `<div class="summary-live-stack is-normal-summary-live" data-flow-scope="solo" role="status" aria-live="polite" aria-label="Canlı CLI durumu">`
    + narrationHtml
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
    + hbHtml
    + `<button type="button" class="summary-live-peek" data-activity-view="detayli" title="Detaylı adımları aç" aria-label="Detaylı adımları aç">${icon('chevron-right')}</button>`
    + `</div>`
    + (liveSnippet ? `<div class="summary-live-stream">${esc(liveSnippet)}</div>` : '')
    + `</div>`
    + `</div>`
    + `</div>`;
}

function classifyInspectorStep(e) {
  const type = String(e?.type || '');
  const title = String(e?.title || '');
  const detail = String(e?.detail || '');
  if (type === 'done') return { ico: 'circle-check', tone: 'done', label: title || 'Tamamlandı' };
  if (type === 'error' || type === 'test-fail' || /başarısız|hata/i.test(title)) return { ico: 'triangle-alert', tone: 'err', label: title || 'Hata' };
  if (type === 'test-pass') return { ico: 'circle-check', tone: 'done', label: title || 'Testler geçti' };
  if (type === 'say') return { ico: 'message-square', tone: 'say', label: 'Ara güncelleme' };
  if (type === 'turn-recover' || /sıkıştır/i.test(title)) return { ico: 'layers', tone: 'info', label: title || 'Bağlam' };
  if (/token/i.test(title)) return { ico: 'activity', tone: 'meta', label: title };
  if (/yanıt yazıyor/i.test(title)) return { ico: 'sparkles', tone: 'say', label: title };
  if (type === 'tool') {
    const kind = String(e?.kind || '');
    if (kind === 'yazıyor') return { ico: 'file-pen', tone: 'edit', label: 'Düzenleme' };
    if (kind === 'okuyor') return { ico: 'file-text', tone: 'read', label: 'Okuma' };
    if (kind === 'komut') return { ico: 'terminal', tone: 'cmd', label: 'Komut' };
    return { ico: 'wrench', tone: 'tool', label: title || 'Araç' };
  }
  return { ico: 'circle-dot', tone: 'meta', label: title || (detail ? 'CLI adımı' : 'Etkinlik') };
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
  const cacheReadSum = msgs.reduce((n, m) => n + (Number(m.usageBreakdown?.cacheRead) || 0), 0);
  const cacheWriteSum = msgs.reduce((n, m) => n + (Number(m.usageBreakdown?.cacheWrite) || 0), 0);
  const cost = msgs.reduce((n, m) => n + (typeof m.cost === 'number' ? m.cost : 0), 0);
  const hasCost = msgs.some(m => typeof m.cost === 'number');
  const cacheTooltip = (cacheReadSum || cacheWriteSum)
    ? `Doğrudan: ${tokens.toLocaleString('tr-TR')} · Önbellek yazma: ${cacheWriteSum.toLocaleString('tr-TR')} · Önbellek okuma: ${cacheReadSum.toLocaleString('tr-TR')}`
    : 'Bu oturumdaki toplam token kullanımı';
  const edited = [...new Set(msgs.flatMap(m => m.edited || []))];
  const lastReply = [...msgs].reverse().find(m => m.role === 'assistant');
  const recentSteps = (lastReply?.steps || []).slice(-10).reverse();
  const modeEntry = CLI_MODE_META.find(([k]) => k === chat.cliMode) || CLI_MODE_META[1];
  const modeTone = chat.cliMode === 'full' ? 'is-full' : chat.cliMode === 'read' ? 'is-read' : 'is-write';
  const modelName = modelObj?.name || chat.model || 'Varsayılan';
  const effortText = effortLabel(chat.effort);
  const tokenText = tokens ? tokens.toLocaleString('tr-TR') : (msgs.some(m => m.role === 'assistant' && !m.running) ? 'Bilinmiyor' : '—');
  const costText = hasCost ? '$' + cost.toFixed(cost >= 10 ? 2 : 4) : '—';
  const hasWorkdirWait = (chat.queue || []).some(q => q.waitInfo?.reason === 'workdir-busy');
  const liveStateLabel = running ? 'Çalışıyor'
    : chat.compaction?.state === 'running' ? 'Sıkıştırılıyor'
      : chat.quotaWait ? 'Kota bekliyor'
        : hasWorkdirWait ? 'Yazma kilidi bekliyor'
          : lastReply?.error ? (/durduruldu/i.test(lastReply.error) ? 'Durduruldu' : 'Yarım kaldı')
            : (lastReply && !lastReply.running ? 'Tamamlandı' : 'Hazır');
  const authLabel = running ? 'Çalışıyor' : (liveStateLabel !== 'Hazır' && liveStateLabel !== 'Tamamlandı' ? liveStateLabel : (info?.installed ? (info.auth || 'Bağlı') : 'Kontrol et'));
  const authTone = running || chat.compaction?.state === 'running' ? 'is-live' : (chat.quotaWait || hasWorkdirWait || lastReply?.error ? 'is-warn' : (info?.installed ? 'is-ok' : 'is-warn'));
  const assistantMsgs = msgs.filter(m => m.role === 'assistant');
  const completedWorkMs = assistantMsgs.filter(m => !m.running).reduce((sum, m) => sum + Math.max(0, Number(m.durationMs) || 0), 0);
  const liveReply = running ? assistantMsgs.findLast(m => m.running) : null;
  const liveStart = liveReply ? (Number(liveReply.liveStatus?.since) || Number(liveReply.time) || Date.now()) : 0;
  const totalWorkMs = completedWorkMs + (liveStart ? Math.max(0, Date.now() - liveStart) : 0);
  const workCount = assistantMsgs.length;
  const workTimeHtml = liveStart
    ? `<time data-since="${liveStart}" data-total="${completedWorkMs}" data-compact-time="1">${esc(duration(totalWorkMs))}</time>`
    : (completedWorkMs > 0 ? esc(duration(completedWorkMs)) : '—');
  const sessionQuotaHtml = renderSessionQuotaCard(assistantMsgs.map(m => m.quotaReport).filter(Boolean));
  const codeTurns = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.role !== 'assistant') continue;
    let promptTitle = '';
    for (let j = i - 1; j >= 0; j--) {
      if (msgs[j]?.role === 'user') { promptTitle = String(msgs[j].text || '').split('\n')[0].trim(); break }
    }
    codeTurns.push({
      id: m.id,
      title: promptTitle,
      sessionChanges: m.sessionChanges,
      edited: m.edited,
      editedStats: m.editedStats
    });
  }
  const sessionCodeStatsHtml = renderSessionCodeStatsCard(codeTurns);
  const workSubText = workCount
    ? `${workCount} görev · ${liveStart ? 'süre akıyor' : 'oturum başından beri'}`
    : 'Henüz görev çalışmadı';

  const stepsHtml = recentSteps.map(e => {
    const meta = classifyInspectorStep(e);
    const rawDetail = String(e.detail || '').replace(/\s+/g, ' ').trim();
    const showDetail = rawDetail && rawDetail.toLowerCase() !== meta.label.toLowerCase();
    return `<li class="ni-step is-${meta.tone}">
      <span class="ni-step-ico">${icon(meta.ico)}</span>
      <div class="ni-step-body">
        <div class="ni-step-top">
          <strong class="ni-step-lbl">${esc(meta.label)}</strong>
          <time class="ni-step-time mono">${stampClock(e.time)}</time>
        </div>
        ${showDetail ? `<p class="ni-step-desc${meta.tone === 'meta' ? ' mono' : ''}" title="${esc(rawDetail.slice(0, 320))}">${esc(rawDetail.slice(0, 220))}</p>` : ''}
      </div>
    </li>`;
  }).join('');

  return `<div class="ni-panel">
    <section class="ni-section ni-hero-sec">
      <div class="ni-hero-head">
        <div class="ni-hero-id">
          ${mark(chat.engine)}
          <div class="ni-hero-copy">
            <strong>${esc(provider.name)}</strong>
            <small>${esc(provider.vendor || 'CLI Motoru')}</small>
          </div>
        </div>
        <span class="ni-status-pill ${authTone}">${running ? '<i class="ni-live-dot"></i>' : ''}${esc(authLabel)}</span>
      </div>
      <div class="ni-stat-grid">
        <div class="ni-stat-tile is-wide">
          <span class="ni-stat-lbl">Model ve Efor</span>
          <strong class="ni-stat-val" title="${esc(modelName)}">${esc(modelName)}</strong>
          <small class="ni-stat-sub">${esc(effortText)}</small>
        </div>
        <div class="ni-stat-tile">
          <span class="ni-stat-lbl">CLI Modu</span>
          <strong class="ni-stat-val"><span class="ni-mode-tag ${modeTone}">${esc(modeEntry[2])}</span></strong>
        </div>
        <div class="ni-stat-tile" title="${esc(cacheTooltip)}">
          <span class="ni-stat-lbl">Kullanım</span>
          <strong class="ni-stat-val mono">${esc(tokenText)}</strong>
          <small class="ni-stat-sub mono">${hasCost ? esc(costText) : 'token'}${cacheWriteSum > 50000 ? ' · önbellek yazma ' + Math.round(cacheWriteSum / 1000) + 'K' : ''}</small>
        </div>
        <div class="ni-stat-tile is-wide ni-worktime-tile${liveStart ? ' is-live' : ''}">
          <span class="ni-stat-lbl">${icon('clock')}<span>Toplam çalışma süresi</span></span>
          <strong class="ni-stat-val mono">${workTimeHtml}</strong>
          <small class="ni-stat-sub">${esc(workSubText)}</small>
        </div>
      </div>
      ${sessionQuotaHtml}
      ${sessionCodeStatsHtml}
      <div class="ni-session-row">
        <span class="ni-session-lbl">${icon('hash')}<span>Oturum</span></span>
        <code class="ni-session-id mono" title="${esc(chat.nativeSessionId || 'Yeni turda oluşur')}">${esc(chat.nativeSessionId ? chat.nativeSessionId.slice(0, 14) + '…' : 'Yeni turda oluşur')}</code>
      </div>
    </section>

    ${edited.length ? `<section class="ni-section">
      <header class="ni-sec-head"><h3>Değişen dosyalar</h3><span class="ni-sec-cnt mono">${edited.length}</span></header>
      <div class="normal-insp-files">${edited.slice(0, 12).map(f => fileLink(f)).join('')}</div>
    </section>` : ''}

    ${recentSteps.length ? `<section class="ni-section">
      <header class="ni-sec-head"><h3>Son CLI adımları</h3><span class="ni-sec-cnt mono">${recentSteps.length}</span></header>
      <ol class="ni-timeline">${stepsHtml}</ol>
    </section>` : ''}

    ${(() => {
      const liveMsg = msgs.findLast(m => m.role === 'assistant' && m.running);
      const scoped = liveMsg ? collectSessionChanges([liveMsg], s.project) : [];
      return liveDiff(s, running ? 1 : 0, scoped);
    })()}
  </div>`;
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
  const totalCacheRead = msgs.reduce((n, m) => n + (Number(m.usageBreakdown?.cacheRead) || 0), 0);
  const totalCacheWrite = msgs.reduce((n, m) => n + (Number(m.usageBreakdown?.cacheWrite) || 0), 0);
  const totalCost = msgs.reduce((n, m) => n + (typeof m.cost === 'number' ? m.cost : 0), 0);
  const hasCost = msgs.some(m => typeof m.cost === 'number');
  const usagePillTitle = (totalCacheRead || totalCacheWrite)
    ? `Doğrudan girdi+çıktı: ${totalTokens.toLocaleString('tr-TR')} · Önbellek yazma: ${totalCacheWrite.toLocaleString('tr-TR')} · Önbellek okuma: ${totalCacheRead.toLocaleString('tr-TR')}`
    : 'Bu CLI oturumundaki toplam kullanım';
  const lastReply = [...msgs].reverse().find(m => m.role === 'assistant');
  const queue = chat.queue || [];

  const viewModePill = `<div class="composer-view-switch" role="group" aria-label="Sohbet görünüm modu">
    <i class="dot ${isDetailed ? 'is-det' : 'is-sum'}" aria-hidden="true"></i>
    <button type="button" data-activity-view="ozet" class="${!isDetailed ? 'active' : ''}" aria-pressed="${!isDetailed}" title="Özet modu · Canlı kısa CLI durumu ve temiz yanıtlar">Özet</button>
    <button type="button" data-activity-view="detayli" class="${isDetailed ? 'active' : ''}" aria-pressed="${isDetailed}" title="Detaylı mod · CLI adımları, araç çağrıları ve tüm çıktı">Detaylı</button>
  </div>`;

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
    if (m.role === 'system') {
      const isWarn = m.kind === 'compaction-unsupported';
      return `<div class="chat-sys-notice${isWarn ? ' is-warn' : ''}" role="status">${icon(isWarn ? 'info' : 'layers')}<span>${esc(m.text)}</span><time class="mono">${stampClock(m.time)}</time></div>`;
    }
    if (m.role === 'user') {
      const anchorId = 'turn-' + String(m.id || msgIdx);
      return `<article class="conversation-message is-user" data-who="user" data-turn-anchor="${esc(anchorId)}"><div class="message-avatar">${icon('user-round')}</div><div class="message-content"><div class="message-meta"><strong>Sen</strong><time>${stamp(m.time)}</time></div>${messageImages(m)}<div class="message-text">${esc(m.text)}</div><div class="reply-tools">${btn('normalChatFork', 'Buradan çatalla', 'git-branch', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}</div>${messageContext(m)}</div></article>`;
    }
    if (m.running) return '';
    const turnProvider = registry[m.engine || chat.engine]?.name || m.engine || provider.name;
    const traceHtml = renderNormalTrace(s, m, turnProvider, isDetailed);
    const doneTodoItems = m.todos?.items?.length
      ? m.todos.items
      : (!m.error ? deriveAutoTodos(collectSteps((m.steps || []).map(st => ({ ...st, task: m.id })), m.id), { running: false }) : []);
    const turnStepsHtml = doneTodoItems.length
      ? renderTaskStepsPill({ items: doneTodoItems, durationMs: m.durationMs || 0, id: 'nts-' + m.id })
      : '';
    const turnQuotaHtml = !m.error && m.quotaReport
      ? renderTurnQuotaPill(m.quotaReport, { id: 'ntq-' + m.id })
      : '';
    const turnMetaBarHtml = (turnStepsHtml || turnQuotaHtml)
      ? `<div class="turn-meta-bar">${turnStepsHtml}${turnQuotaHtml}</div>`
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
    const vTask = !m.error && (m.verification || m.edited?.length) ? { status: 'Bitti', verification: m.verification, edited: m.edited } : null;
    const metaTag = [m.model || '', m.effort || '', m.durationMs ? duration(m.durationMs) : ''].filter(Boolean).join(' · ');
    return `<div class="agent-turn is-normal-turn">
      ${traceHtml}
      <article class="conversation-message is-agent is-normal-msg" data-turn-anchor="${esc('reply-' + String(m.id || msgIdx))}">
        <div class="message-avatar is-normal-avatar">${mark(m.engine || chat.engine)}</div>
        <div class="message-content">
          <div class="report-card-row">
            <div class="message-text report-card${isDetailed ? ' is-detailed' : ''}">
              <div class="report-head">
                <div class="report-head-left">
                  <strong class="report-author">${esc(turnProvider)}</strong>
                  <span class="report-badge is-normal-badge">${icon('terminal')}CLI</span>
                  ${metaTag ? `<span class="message-agent-tag">${esc(metaTag)}</span>` : ''}
                  ${vTask ? verifyBadge(vTask, { compact: true }) : ''}
                </div>
                <div class="report-head-right">
                  <time class="report-time">${stampClock(m.time)}</time>
                  ${m.text ? `<button type="button" class="report-expand-btn" data-action="openNormalReplyReader" data-id="${esc(chat.id)}" data-message="${esc(m.id)}" title="Detaylı belge okuyucuda aç" aria-label="Detaylı belge okuyucuda aç">${icon('maximize-2')}</button>` : ''}
                </div>
              </div>
              ${cardBody}
            </div>
            ${m.text ? reportCapRailHtml(m.steps || []) : ''}
          </div>
          ${richResultStripHtml(m.text, m.edited)}
          ${Array.isArray(m.screenshots) && m.screenshots.length ? `<div class="chat-shot-strip" aria-label="Tarayıcı ekran görüntüleri">${messageImages(m.screenshots)}</div>` : ''}
          ${turnChangesHtml}
          ${turnMetaBarHtml}
          ${m.text ? (() => {
            const mr = m.memoryResult;
            const memBadge = (m.memoryPending || mr?.status === 'pending')
              ? `<button type="button" class="mini reply-memory-pill is-pending" data-action="memoryInbox" title="Onay bekleyen hafıza önerilerini incele">${icon('brain')}<span>Hafızaya eklensin mi?${mr?.pending > 1 ? ' (' + mr.pending + ')' : ''}</span></button>`
              : mr?.status === 'saved'
                ? `<button type="button" class="mini reply-memory-pill is-saved" data-action="memory" title="Otomatik hafıza güncellendi · proje notlarını aç">${icon('brain')}<span>Otomatik hafıza güncellendi${mr.added > 0 ? ' (+' + mr.added + ')' : ''}</span></button>`
                : mr?.status === 'existing'
                  ? `<button type="button" class="mini reply-memory-pill is-existing" data-action="memory" title="Bu yanıttaki notlar zaten proje hafızasında">${icon('brain')}<span>Hafızada güncel</span></button>`
                  : '';
            return `<div class="reply-tools">${btn('openNormalReplyReader', 'Detaylı aç', 'book-open', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}${btn('normalReplyCopy', 'Kopyala', 'copy', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}${btn('normalChatFork', 'Buradan çatalla', 'git-branch', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}${btn('normalReplyMemory', 'Hafızaya ekle', 'brain', 'mini', 'data-id="' + esc(chat.id) + '" data-message="' + esc(m.id) + '"')}${memBadge}</div>`;
          })() : ''}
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

  const sendBtn = `<span class="send-btn-group">${running ? `<button type="button" id="normalSteerBtn" class="send-now-icon-btn" title="Turu kesmeden canlı yönlendir" aria-label="Turu kesmeden canlı yönlendir">${icon('navigation')}</button><button type="button" id="normalSendNowBtn" class="send-now-icon-btn" title="Mevcut işlemi durdur ve şimdi gönder" aria-label="Mevcut işlemi durdur ve şimdi gönder">${icon('zap')}</button>` : ''}<button type="submit" class="primary conversation-send" title="${running ? 'Sıraya ekle' : 'Gönder'}">${icon(running ? 'list-ordered' : 'send')}<span>${running ? 'Sıraya ekle' : 'Gönder'}</span></button></span>`;

  const inspTab = ctx?.inspectorTab === 'context' ? 'context' : 'status';
  const ctxSnap = computeContextSnapshot(s, { mode: 'normal', chat });
  const ctxHtml = inspTab === 'context' ? contextInspectorHtml(s, { mode: 'normal', chat }) : '';
  const disabledToolsCount = countDisabledTools(s, chat.engine, chat.disabled);
  const todoDockMarkup = ctx?.todoDockHtml ?? todoDockHtml(resolveNormalTodoDock(chat, collectSteps), { open: ctx?.todoOpen !== false });
  const warmRec = s.sessionWarmth?.['normal:' + chat.id] || null;
  const warmPillHtml = warmRec && !running
    ? (warmRec.state === 'warming'
      ? `<span class="session-warm-pill is-warming" title="CLI ve MCP bağlantıları arka planda hazırlanıyor"><i></i>Hazırlanıyor…</span>`
      : warmRec.state === 'ready'
        ? `<span class="session-warm-pill is-ready" title="Sıcak CLI oturumu hazır${warmRec.readyMs ? ' (' + warmRec.readyMs + ' ms)' : ''}"><i></i>Sıcak hazır</span>`
        : warmRec.state === 'local-ready'
          ? `<span class="session-warm-pill is-local" title="Yerel CLI yolu ve ayarlar önceden hazırlandı"><i></i>Hazır</span>`
          : '')
    : '';
  const highContextWarnHtml = !running && (ctxSnap.usedTokens >= 110_000 || totalCacheRead >= 3_000_000)
    ? `<div class="chat-sys-notice is-warn" role="status">${icon('gauge')}<span>Bağlam büyüdü (${Math.round(ctxSnap.usedTokens / 1000)}K${totalCacheRead >= 1_000_000 ? ' · önbellek okuma ' + (totalCacheRead / 1_000_000).toFixed(1) + 'M' : ''}). Her araç adımı daha yüksek okuma tüketir; devam ederken sıkıştırma veya yeni oturum açmayı düşünebilirsin.</span></div>`
    : '';
  const normalDockItems = [
    {
      action: 'normalChatWorktree',
      label: chat.worktree ? 'Yalıtılmış ⑂' : 'Yalıt',
      ico: 'git-branch',
      cls: chat.worktree ? 'is-active-wt' : '',
      badge: chat.worktree ? '⑂' : '',
      attrs: idAttr(chat.id),
      title: 'Bu CLI sohbetini ayrı git çalışma ağacında yürüt'
    },
    {
      action: 'normalChatImport',
      label: 'İçe aktar',
      ico: 'download',
      attrs: idAttr(chat.id),
      title: 'Yerel Claude Code veya Codex oturumunu içe aktar'
    },
    chat.nativeSessionId ? {
      action: 'normalChatOpenTerminal',
      label: 'Terminalde aç',
      ico: 'terminal',
      attrs: idAttr(chat.id),
      title: 'Bu CLI oturumunu terminalde aç'
    } : null,
    {
      action: 'normalChatInstruction',
      label: chat.instruction ? 'Talimat ✓' : 'Talimat',
      ico: 'scroll-text',
      cls: chat.instruction ? 'is-active-inst' : '',
      badge: chat.instruction ? '✓' : '',
      attrs: idAttr(chat.id),
      title: 'Bu CLI sohbetine sabit talimat ekle'
    },
    {
      action: 'normalChatTools',
      label: disabledToolsCount ? 'Araçlar · ' + disabledToolsCount + ' kapalı' : 'Araçlar',
      ico: 'wrench',
      cls: disabledToolsCount ? 'is-active-tools' : '',
      badge: disabledToolsCount ? String(disabledToolsCount) : '',
      attrs: idAttr(chat.id),
      title: 'Bu CLI oturumu için MCP sunucuları, beceriler ve eklentileri aç/kapat'
    },
    {
      action: 'openGlobalSearch',
      label: 'Ara & Dallar',
      ico: 'search',
      title: 'Tüm geçmişte FTS5 arama ve sohbet dallanma ağacı'
    },
    {
      action: 'toggleBrowserPane',
      label: s.browser?.open ? 'Tarayıcı açık' : 'Tarayıcı',
      ico: 'globe',
      cls: s.browser?.open ? 'is-active-browser' : '',
      badge: s.browser?.open && s.browser?.tabs?.length ? String(s.browser.tabs.length) : '',
      title: 'Katman gömülü yapay zekâ tarayıcısını aç/kapat (kalıcı oturum + AgentShot)'
    }
  ];
  const normalSideDockHtml = chatSideDockHtml(normalDockItems, { ariaLabel: 'Normal CLI sohbet araçları' });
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
          <div class="chat-header-metrics">
            <button type="button" class="normal-usage-pill" data-action="openCostBreakdown" title="${esc(usagePillTitle)}">${icon('gauge')}${totalTokens ? totalTokens.toLocaleString('tr-TR') + ' token' : (msgs.some(m => m.role === 'assistant' && !m.running) ? 'Token bilinmiyor' : '—')}${hasCost ? ' · $' + totalCost.toFixed(3) : ''}</button>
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
        ${normalSideDockHtml}
        <div class="chat-log conversation-log" id="chatLog" aria-label="Normal CLI mesaj geçmişi">
          <div class="conversation-thread ${isDetailed ? 'is-detailed-mode' : 'is-summary-mode'}">
            ${history || welcome}
            ${(chat.messages || []).some(m => m.memoryPending) ? btn('memoryInbox', 'Hafızaya eklensin mi? Önerileri incele', 'brain', 'chat-question') : ''}
            <div id="normalSummaryLive">${normalSummaryLiveHtml(s, chat)}</div>
            <div id="normalSteps">${normalStepsHtml(s, chat)}</div>
            <div id="chatChangesDock">${changesDockHtml(s, { running, items: liveChangeItems, open: ctx?.changesOpen !== false, scopeLabel: 'Aktif görev', id: 'live', compact: true })}</div>
            ${interactionCardsHtml(s, { sessionKey: 'normal:' + chat.id })}${quotaBar}${errorBar}
          </div>
        </div>
        <button type="button" id="btnScrollBottom" class="chat-scroll-btn" title="En alta in" aria-label="En alta in" hidden>${icon('arrow-down')}</button>
      </div>
      <div class="chat-fixed-docks">
        <div id="todoDock" class="todo-dock-host">${todoDockMarkup}</div>
        <div id="bgTasksDock" class="bg-dock-host">${ctx?.bgDockHtml || ''}</div>
      </div>
      <div id="chatWarmthAlert" data-warmth-alert-host data-warmth-expires="${ctxSnap.warmth?.expiresAt || 0}" data-compaction-state="${esc(ctxSnap.compaction?.state || 'idle')}">${warmthAlertHtml(ctxSnap.warmth, ctxSnap.compaction)}${highContextWarnHtml}</div>
      <div id="normalQueue" class="queue-dock-host">${queueHtml}</div>
      <form class="ctx-composer conversation-composer normal-composer" id="normalComposer" data-normal-id="${esc(chat.id)}">
        <div class="conversation-editor">
          <div class="composer-scope normal-scope">
            <span class="normal-scope-tag">${icon('terminal')} Bağımsız CLI</span>
            <span title="${esc(s.project)}">${icon('folder-open')} ${esc(s.projects?.find(p => p.folder === s.project)?.name || s.project.split(/[\\/]/).at(-1))}</span>
            <div class="composer-scope-right">${chat.engine === 'claude' ? (() => { const subOff = Array.isArray(chat.disabled) && chat.disabled.includes('subagents:off'); return `<button type="button" class="session-warm-pill ${subOff ? 'is-local' : 'is-warn'}" data-action="normalChatTools" title="${subOff ? 'Kota koruma etkin: Claude paralel alt ajan (Agent/Task) başlatamaz' : 'Uyarı: Claude bu sohbette paralel alt ajan başlatabilir. Kota koruması için tıkla ve kapat.'}">${icon(subOff ? 'shield-check' : 'alert-triangle')}<span>${subOff ? 'Alt ajan kapalı' : 'Alt ajan açık'}</span></button>`; })() : ''}${warmPillHtml}${viewModePill}</div>
          </div>
          <textarea id="chatInput" data-normal-id="${esc(chat.id)}" placeholder="${esc(provider.name)} ile doğrudan konuş… · Enter ile gönder" aria-label="Mesaj" required rows="2">${esc(draft || '')}</textarea>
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
        <small class="conversation-key"><span>Normal CLI sohbeti · ajan/takım gerektirmez</span><span><kbd>Enter</kbd> ile gönder · <kbd>Shift</kbd> + <kbd>Enter</kbd> yeni satır</span></small>
      </form>
    </section>
    <aside id="chatInspector" class="panel chat-inspector" aria-label="CLI oturum ayrıntıları"><header><h2>CLI oturumu</h2><span class="chat-status"><i class="dot ${running ? 'warm' : 'off'}"></i>${running ? 'Çalışıyor' : 'Hazır'}</span></header>${inspectorTabBar(inspTab, ctxSnap.usedPct)}<div class="insp-pane" data-insp-pane="status"${inspTab === 'context' ? ' hidden' : ''}><div id="normalInspector">${normalInspectorHtml(s, chat)}</div></div><div id="ctxContextPanel" class="insp-pane" data-insp-pane="context"${inspTab !== 'context' ? ' hidden' : ''}>${ctxHtml}</div></aside>
  </div></div>`;
}

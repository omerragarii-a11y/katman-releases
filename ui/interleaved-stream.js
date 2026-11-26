// Adım grupları ile canlı ara konuşmaları (narration / say) kronolojik sırayla birleştirir.
// Hem Normal CLI hem Bireysel Ajan hem Ekip Modu (canlı + geçmiş) için ortak kullanılır.
import { esc, icon } from './shared.js';
import { collectSteps, STEP_META, diffFor, fileExtBadgeHtml } from './step-cards.js';
import { statusFor, statusHtml } from './live-status.js';
import { fileLink, projectRel } from './file-link.js';

const stampClock = t => new Date(t || Date.now()).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const shortDur = ms => {
  const sec = Math.max(0, Math.round((ms || 0) / 1000));
  if (sec < 2) return '';
  return sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${String(sec % 60).padStart(2, '0')} sn`;
};
const normText = t => String(t || '').replace(/\s+/g, ' ').trim();

// Ham olay akışını kronolojik [{ kind: 'steps', steps, agent }, { kind: 'say', ... }] segmentlerine böler.
export function buildInterleavedSegments(rawEvents = [], taskId = '', { finalText = '', splitByAgent = false } = {}) {
  const own = (rawEvents || []).filter(e => !taskId || e.task === taskId);
  const segments = [];
  let bucket = [];
  let bucketAgent = null;
  let lastSayNorm = '';

  const flushBucket = () => {
    if (!bucket.length) return;
    const steps = collectSteps(bucket, taskId || bucket[0]?.task || '');
    if (steps.length) {
      const primaryAgent = bucketAgent || steps.find(st => st.agent)?.agent || null;
      segments.push({ kind: 'steps', steps, ...(primaryAgent ? { agent: primaryAgent } : {}) });
    }
    bucket = [];
    bucketAgent = null;
  };

  for (const e of own) {
    if (e?.type === 'say') {
      const txt = String(e.detail || e.text || '').trim();
      const n = normText(txt);
      if (!n || n === lastSayNorm) continue;
      flushBucket();
      lastSayNorm = n;
      segments.push({
        kind: 'say',
        id: e.id || ('say-' + segments.length),
        text: txt,
        time: e.time || Date.now(),
        agent: e.agent || null
      });
    } else {
      if (splitByAgent && e?.agent && bucketAgent && e.agent !== bucketAgent && (e.type === 'turn-start' || e.type === 'tool' || e.type === 'handoff')) {
        flushBucket();
      }
      if (e?.agent && !bucketAgent) bucketAgent = e.agent;
      bucket.push(e);
    }
  }
  flushBucket();

  // Final yanıtla birebir aynı olan son ara konuşmayı çift gösterim olmasın diye çıkar.
  const finalNorm = normText(finalText);
  if (finalNorm) {
    for (let i = segments.length - 1; i >= 0; i--) {
      if (segments[i].kind === 'say') {
        const sn = normText(segments[i].text);
        if (sn === finalNorm || (sn.length > 40 && finalNorm.startsWith(sn)) || (finalNorm.length > 40 && sn.startsWith(finalNorm))) {
          segments.splice(i, 1);
        }
        break;
      }
    }
  }

  // Son say silindiyse yan yana kalan aynı ajanlı steps segmentlerini tek grupta birleştir.
  const merged = [];
  for (const seg of segments) {
    const prev = merged.at(-1);
    if (seg.kind === 'steps' && prev?.kind === 'steps' && (!splitByAgent || prev.agent === seg.agent)) {
      prev.steps = [...prev.steps, ...seg.steps];
    } else {
      merged.push(seg);
    }
  }

  const hasNarration = merged.some(x => x.kind === 'say');
  const split = merged.flatMap(seg => seg.kind !== 'steps'
    ? [seg]
    : splitLongStepRun(seg.steps).map(steps => ({ ...seg, steps })));
  return { hasNarration, segments: split };
}

// Ajan ara not yazmadan uzun süre araç çağırdığında tek dev grup oluşmasın diye
// adımları evrelere (inceleme / düzenleme / doğrulama) göre böler.
// Karar yalnızca önceki adımlara bakar; akış uzadıkça önceki grup sınırları değişmez.
const AUTO_GROUP_TARGET = 8;
const AUTO_GROUP_MAX = 14;
const PHASE_OF_KIND = { arama: 'inceleme', okuma: 'inceleme', komut: 'inceleme', düzenleme: 'düzenleme', test: 'doğrulama', geçti: 'doğrulama', kaldı: 'doğrulama' };
export function splitLongStepRun(steps = []) {
  if (steps.length <= AUTO_GROUP_TARGET) return [steps];
  const chunks = [];
  let cur = [];
  let curPhase = '';
  for (const st of steps) {
    const phase = PHASE_OF_KIND[st.kind] || '';
    const phaseSwitch = Boolean(phase && curPhase && phase !== curPhase);
    if (cur.length >= AUTO_GROUP_MAX || (cur.length >= AUTO_GROUP_TARGET && phaseSwitch)) {
      chunks.push(cur);
      cur = [];
    }
    cur.push(st);
    if (phase) curPhase = phase;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

// Bir adım grubu için kompakt, insan okunur Türkçe özet üretir (ör. "3 dosya okundu, 2 dosya düzenlendi +95 -13 · 24 sn").
export function summarizeStepGroup(steps = []) {
  if (!steps.length) return { summary: '', hasError: false, errorCount: 0, count: 0, add: 0, del: 0, durationLabel: '' };
  const c = { okuma: 0, arama: 0, düzenleme: 0, komut: 0, test: 0, düşünme: 0, hata: 0, geçti: 0, kaldı: 0 };
  let add = 0, del = 0, minT = Infinity, maxT = 0;
  for (const st of steps) {
    if (st.kind in c) c[st.kind] += Math.max(1, Number(st.count) || 1);
    if (st.inlineDiff) { add += Number(st.inlineDiff.add) || 0; del += Number(st.inlineDiff.del) || 0 }
    const tm = Number(st.time) || 0;
    if (tm > 0) { if (tm < minT) minT = tm; if (tm > maxT) maxT = tm }
  }
  const parts = [];
  if (c.okuma) parts.push(c.okuma === 1 ? '1 dosya okundu' : `${c.okuma} dosya okundu`);
  if (c.arama) parts.push(c.arama === 1 ? '1 arama yapıldı' : `${c.arama} arama yapıldı`);
  if (c.düzenleme) parts.push(c.düzenleme === 1 ? '1 dosya düzenlendi' : `${c.düzenleme} dosya düzenlendi`);
  if (c.komut) parts.push(c.komut === 1 ? '1 komut çalıştırıldı' : `${c.komut} komut çalıştırıldı`);
  if (c.test || c.geçti || c.kaldı) {
    const tTotal = c.test || (c.geçti + c.kaldı);
    parts.push(tTotal === 1 ? '1 test çalıştırıldı' : `${tTotal} test çalıştırıldı`);
  }
  if (!parts.length) {
    const lastMeaningful = [...steps].reverse().find(st => st.title && st.type !== 'cli') || steps.at(-1);
    const fallback = lastMeaningful?.target || lastMeaningful?.title || `${steps.length} adım`;
    parts.push(String(fallback).slice(0, 90));
  }
  const errorCount = c.hata + c.kaldı;
  const durationLabel = minT < Infinity && maxT > minT ? shortDur(maxT - minT) : '';
  return { summary: parts.join(', '), hasError: errorCount > 0, errorCount, count: steps.length, add, del, durationLabel };
}

export function renderRichStepRows(steps, project = '', liveDiff = null, { liveLast = false } = {}) {
  return steps.map((st, idx) => {
    const isLive = Boolean(liveLast && idx === steps.length - 1);
    const [ico] = STEP_META[st.kind] || STEP_META.diğer;
    const isFileStep = st.type === 'tool' && (st.kind === 'düzenleme' || st.kind === 'okuma');
    const rawWhat = st.type === 'tool' ? st.target : (st.title || st.rest || '');
    const stText = statusFor(st).text;
    const hideDup = st.type === 'cli' && (rawWhat === stText || rawWhat === 'Araç başarısız' || rawWhat === 'CLI başlatıldı' || rawWhat === 'CLI yükledi' || rawWhat === 'Gerçek model');
    let targetHtml = '';
    if (st.type === 'cli' && st.title === 'Araç başarısız' && st.rest) {
      const cleanErr = String(st.rest).replace(/<\/?tool_use_error>/gi, '').replace(/^Araç başarısız:\s*/i, '').replace(/^Exit code\s+(-?\d+)/i, 'Çıkış kodu $1').trim();
      targetHtml = `<span class="trace-step-text" title="${esc(cleanErr)}">${esc(cleanErr.slice(0, 180))}</span>`;
    } else if (!hideDup && rawWhat) {
      if (isFileStep) {
        const cleanPath = st.basePath || st.target;
        const rel = project ? projectRel(cleanPath, project) : '';
        const disp = (rel || cleanPath) + (st.lineRange || '');
        const ext = fileExtBadgeHtml(cleanPath);
        targetHtml = ext + (rel ? fileLink(rel, disp.slice(0, 140)) : `<span class="trace-step-text">${esc(disp.slice(0, 150))}</span>`);
      } else {
        targetHtml = `<span class="trace-step-text">${esc(String(rawWhat).slice(0, 180))}</span>`;
      }
    }
    const diff = st.inlineDiff || (st.kind === 'düzenleme' && liveDiff ? diffFor(st.basePath || st.target, liveDiff) : null);
    const diffHtml = diff && !diff.binary && (diff.add || diff.del)
      ? `<span class="step-diff">${diff.add ? `<span class="diff-add">+${diff.add}</span>` : ''}${diff.del ? ` <span class="diff-del">−${diff.del}</span>` : ''}</span>`
      : '';
    const detail = st.rest && st.rest !== rawWhat ? st.rest : '';
    const dots = st.kind === 'devir' && isLive ? '<span class="handoff-dots" aria-hidden="true"><i></i><i></i><i></i></span>' : '';
    const durHtml = Number.isFinite(st.durationMs) && st.durationMs >= 200
      ? `<small class="trace-step-dur mono">${st.durationMs < 10000 ? (st.durationMs / 1000).toFixed(1) + ' sn' : Math.round(st.durationMs / 1000) + ' sn'}</small>`
      : '';
    const repHtml = st.repeated ? '<small class="trace-step-rep" title="Aynı araç bu turda yeniden çağrıldı">tekrar</small>' : '';
    return `<li class="trace-step trace-${esc(st.kind)}${isLive ? ' is-live' : ''}"><span class="trace-step-ico">${icon(ico)}</span><div class="trace-step-body"><div class="trace-step-line"><span class="trace-step-lbl">${statusHtml(st, { live: isLive })}</span>${targetHtml}${diffHtml}${dots}${st.count > 1 ? `<small class="trace-step-cnt">×${st.count}</small>` : ''}${durHtml}${repHtml}<time>${stampClock(st.time)}</time></div>${detail ? `<details class="trace-step-detail"><summary>${icon('chevron-right')}Ayrıntı</summary><pre class="trace-term-pre">${esc(detail.slice(0, 1200))}</pre></details>` : ''}</div></li>`;
  }).join('');
}

const basicInline = str => esc(str)
  .replace(/`([^`\n]+)`/g, '<code class="msg-inline-code">$1</code>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

function defaultFormatNarration(text) {
  return String(text || '').split('\n').map(line => {
    const t = line.trim();
    if (!t) return '<div class="rpt-gap"></div>';
    const bul = /^[-•*]\s+(.+)$/.exec(t);
    if (bul) return `<div class="rpt-bullet"><i class="rpt-dot"></i><div>${basicInline(bul[1])}</div></div>`;
    return `<p class="rpt-p">${basicInline(t)}</p>`;
  }).join('');
}

// Segment listesini 2-5. resimlerdeki gibi adım grubu + ara konuşma akışına çevirir.
export function renderInterleavedTimelineHtml(segments, {
  project = '',
  liveDiff = null,
  idPrefix = 'il',
  openGroups = false,
  openLastGroup = false,
  liveLastGroup = false,
  skipTrailingSteps = false,
  authorFor = null,
  stepAuthorFor = null,
  liveVerifyHtml = '',
  formatText = defaultFormatNarration
} = {}) {
  if (!Array.isArray(segments) || !segments.length) return '';
  const list = skipTrailingSteps && segments.at(-1)?.kind === 'steps'
    ? segments.slice(0, -1)
    : segments;
  if (!list.length) return '';
  const items = list.map((seg, idx) => {
    const isLast = idx === list.length - 1;
    if (seg.kind === 'steps') {
      const info = summarizeStepGroup(seg.steps);
      const gid = `${idPrefix}-g-${idx}`;
      const isLive = Boolean(liveLastGroup && isLast);
      const isOpen = Boolean(openGroups || (openLastGroup && isLast) || isLive);
      const diffPill = (info.add || info.del)
        ? `<span class="il-step-diff">${info.add ? `<span class="diff-add">+${info.add}</span>` : ''}${info.del ? ` <span class="diff-del">−${info.del}</span>` : ''}</span>`
        : '';
      const stepAuth = typeof stepAuthorFor === 'function' ? stepAuthorFor(seg) : null;
      const authorChip = stepAuth?.name
        ? `<span class="il-step-author">${stepAuth.glyph || ''}<b>${esc(stepAuth.name)}</b></span>`
        : '';
      const livePill = isLive ? `<span class="il-live-pill"><i></i>sürüyor</span>` : '';
      const olderCount = isLive && seg.steps.length > 8 ? seg.steps.length - 6 : 0;
      const bodyHtml = olderCount > 0
        ? `<details class="step-older il-older" data-trace-id="${esc(gid)}-old"><summary>${olderCount} önceki adım</summary><ol class="trace-timeline">${renderRichStepRows(seg.steps.slice(0, olderCount), project, liveDiff)}</ol></details><ol class="trace-timeline">${renderRichStepRows(seg.steps.slice(olderCount), project, liveDiff, { liveLast: isLive })}</ol>`
        : `<ol class="trace-timeline">${renderRichStepRows(seg.steps, project, liveDiff, { liveLast: isLive })}</ol>`;
      return `<details class="il-step-group${info.hasError ? ' has-error' : ''}${isLive ? ' is-live' : ''}" data-trace-id="${esc(gid)}"${isOpen ? ' open' : ''}>
        <summary>
          ${authorChip}
          <span class="il-step-sum">${esc(info.summary)}</span>
          ${diffPill}
          ${info.hasError ? `<span class="il-step-err">${info.errorCount} sorun</span>` : ''}
          ${info.durationLabel ? `<span class="il-step-dur">${esc(info.durationLabel)}</span>` : ''}
          ${livePill}
          ${isLive && liveVerifyHtml ? liveVerifyHtml : ''}
          <span class="il-step-cnt">${info.count} adım</span>
          <span class="il-step-chev">${icon('chevron-right')}</span>
        </summary>
        <div class="il-step-body">${bodyHtml}</div>
      </details>`;
    }
    const auth = typeof authorFor === 'function' ? authorFor(seg) : null;
    const badgeHtml = auth
      ? `<div class="il-say-head">${auth.glyph || ''}<strong class="il-say-author">${esc(auth.name || '')}</strong>${auth.tag ? `<span class="il-say-tag">${esc(auth.tag)}</span>` : ''}<time class="il-say-time">${stampClock(seg.time)}</time></div>`
      : '';
    return `<div class="il-say-block" data-say-id="${esc(seg.id || idx)}">
      ${badgeHtml}
      <div class="il-say-body">${formatText(seg.text)}</div>
    </div>`;
  }).join('');
  return `<div class="il-stream">${items}</div>`;
}

// Canlı çalışan komut veya arka plan işlemi kartı (süre sayacı, canlı çıktı, Durdur & Şimdi kontrol et).
export function bgTaskCardHtml({ bg = null, bgWait = null, chatId = '', taskId = '', running = false } = {}) {
  const active = bgWait
    ? { label: bgWait.label || 'Arka plan işlemi', command: bgWait.command || '', output: bgWait.output || '', since: bgWait.since || Date.now(), waiting: true, tries: bgWait.tries || 1 }
    : (running && bg && (bg.status === 'running' || bg.status === 'background')
      ? { label: bg.label || 'Komut çalışıyor', command: bg.command || '', output: bg.output || '', since: bg.startedAt || Date.now(), waiting: false, isBg: !!bg.isBackground }
      : null);
  if (!active) return '';
  const elapsed = shortDur(Date.now() - active.since) || '0 sn';
  const kindBadge = active.waiting
    ? 'Arka plan bekleniyor'
    : (active.isBg ? 'Arka plan işlemi' : 'Çalışan işlem');
  const stopBtn = chatId
    ? `<button type="button" class="mini danger bg-task-stop" data-action="normalChatBgStop" data-id="${esc(chatId)}" title="İşlemi durdur ve iptal edildiğini bildirerek devam et">${icon('square')}<span>Durdur</span></button>`
    : (taskId
      ? `<button type="button" class="mini danger bg-task-stop" data-action="stop" data-id="${esc(taskId)}" title="Çalışan işlemi durdur">${icon('square')}<span>Durdur</span></button>`
      : '');
  const checkBtn = active.waiting && chatId
    ? `<button type="button" class="mini bg-task-check" data-action="normalChatBgCheck" data-id="${esc(chatId)}" title="Sonucu şimdi kontrol et ve devam et">${icon('refresh-cw')}<span>Kontrol et</span></button>`
    : '';
  const logBody = [active.command ? `$ ${active.command}` : '', active.output || ''].filter(Boolean).join('\n\n');
  const logHtml = logBody
    ? `<details class="bg-task-log" data-trace-id="bglog-${esc(chatId || taskId || 'live')}"><summary>${icon('terminal')}<span>İşlem çıktısı ve komutu</span>${icon('chevron-right')}</summary><pre class="trace-term-pre">${esc(logBody.slice(0, 1800))}</pre></details>`
    : '';
  const hint = active.waiting
    ? `<small class="bg-task-hint">Otomatik kontrol sürüyor; tamamlanınca oturum kaldığı yerden devam eder. Durdurursan iptal edildi bilgisiyle devam eder.</small>`
    : '';
  return `<section class="bg-task-card${active.waiting ? ' is-waiting' : ' is-running'}" role="status" aria-live="polite" aria-label="Arka plan işlemi">
    <div class="bg-task-head">
      <div class="bg-task-left">
        <span class="bg-task-dot" aria-hidden="true"></span>
        <span class="bg-task-pill">${esc(kindBadge)}</span>
        <strong class="bg-task-title" title="${esc(active.label)}">${esc(active.label)}</strong>
      </div>
      <div class="bg-task-right">
        <time class="bg-task-elapsed" data-since="${active.since}">${esc(elapsed)}</time>
        ${checkBtn}${stopBtn}
      </div>
    </div>
    ${hint}
    ${logHtml}
  </section>`;
}

// 2. resimdeki gibi sohbet altında her modda (Özet/Detaylı) sabit görünen "Arka Plan İşlemleri" dock + açılır kartı.
export function bgTasksDockHtml(items = [], { open = true } = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) return '';
  const hasWait = list.some(x => x.waiting);
  const rowsHtml = list.map((it, i) => {
    const elapsed = shortDur(Date.now() - (it.since || Date.now())) || '0 sn';
    const stopBtn = it.kind === 'code'
      ? `<button type="button" class="mini danger bg-dock-act" data-bg-stop-code="${esc(it.runId)}" title="Komutu durdur">${icon('square')}<span>Durdur</span></button>`
      : it.kind === 'normal'
        ? `<button type="button" class="mini danger bg-dock-act" data-action="normalChatBgStop" data-id="${esc(it.chatId)}" title="Arka plan işlemini durdur ve devam et">${icon('square')}<span>Durdur</span></button>`
        : `<button type="button" class="mini danger bg-dock-act" data-action="stop" data-id="${esc(it.taskId)}" title="Görevi durdur">${icon('square')}<span>Durdur</span></button>`;
    const checkBtn = it.waiting && it.kind === 'normal'
      ? `<button type="button" class="mini bg-dock-act" data-action="normalChatBgCheck" data-id="${esc(it.chatId)}" title="Sonucu şimdi kontrol et">${icon('refresh-cw')}<span>Kontrol et</span></button>`
      : '';
    const logText = [it.command ? `$ ${it.command}` : '', it.output || ''].filter(Boolean).join('\n');
    const logToggle = logText
      ? `<details class="bg-task-log" data-trace-id="bgdock-${esc(it.id || i)}"><summary>${icon('terminal')}<span>Çıktı</span>${icon('chevron-right')}</summary><pre class="trace-term-pre">${esc(logText.slice(-1800))}</pre></details>`
      : '';
    return `<div class="bg-dock-item${it.waiting ? ' is-waiting' : ''}">
      <div class="bg-dock-item-top">
        <span class="bg-dock-ico">${icon('terminal')}</span>
        <strong class="bg-dock-name" title="${esc(it.label || 'İşlem')}">${esc(it.label || 'Arka plan işlemi')}</strong>
        <time class="bg-task-elapsed" data-since="${it.since || Date.now()}">${esc(elapsed)}</time>
        ${checkBtn}${stopBtn}
      </div>
      ${it.waiting ? '<small class="bg-task-hint">Otomatik kontrol sürüyor; tamamlanınca oturum kaldığı yerden devam eder.</small>' : ''}
      ${logToggle}
    </div>`;
  }).join('');
  const triggerLabel = list.length === 1
    ? (hasWait ? '1 arka plan işlemi bekleniyor' : '1 görev çalışıyor')
    : `${list.length} görev çalışıyor`;
  return `<div class="bg-dock${open ? ' is-open' : ''}${hasWait ? ' is-waiting' : ''}" role="region" aria-label="Arka Plan İşlemleri">
    ${open ? `<div class="bg-dock-card">
      <div class="bg-dock-head"><span>Arka Plan İşlemleri</span><button type="button" class="bg-dock-close" data-bg-dock-toggle title="Küçült">${icon('chevron-down')}</button></div>
      <div class="bg-dock-list">${rowsHtml}</div>
    </div>` : ''}
    <button type="button" class="bg-dock-trigger" data-bg-dock-toggle aria-expanded="${open}">
      <span class="bg-task-dot" aria-hidden="true"></span>
      <span>${esc(triggerLabel)}</span>
      <span class="bg-dock-trig-chev">${icon(open ? 'chevron-down' : 'chevron-up')}</span>
    </button>
  </div>`;
}

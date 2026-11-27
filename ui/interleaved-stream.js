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

  const consultById = new Map();
  const seenRoomNotes = new Set();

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
    } else if (e?.type === 'consult') {
      const cid = String(e.id || ('consult-' + segments.length));
      const existing = consultById.get(cid);
      if (existing) {
        existing.title = e.title || existing.title;
        existing.status = e.status || existing.status;
        existing.question = e.question ?? existing.question;
        existing.reply = e.reply ?? existing.reply;
        existing.durationMs = e.durationMs ?? existing.durationMs;
        existing.fromName = e.fromName || existing.fromName;
        existing.targetName = e.targetName || existing.targetName;
        existing.jobId = e.jobId || existing.jobId;
      } else {
        flushBucket();
        const seg = {
          kind: 'consult',
          id: cid,
          title: e.title || 'Ekip danışması',
          agent: e.agent || null,
          targetAgent: e.targetAgent || null,
          fromName: e.fromName || '',
          targetName: e.targetName || '',
          jobId: e.jobId || '',
          question: String(e.question || ''),
          reply: String(e.reply || ''),
          status: e.status || 'started',
          durationMs: e.durationMs || 0,
          time: e.time || Date.now()
        };
        consultById.set(cid, seg);
        segments.push(seg);
      }
    } else if (e?.type === 'room-note') {
      const rid = String(e.id || ('room-' + segments.length));
      if (seenRoomNotes.has(rid)) continue;
      seenRoomNotes.add(rid);
      flushBucket();
      segments.push({
        kind: 'room-note',
        id: rid,
        title: e.title || 'Ekip notu',
        agent: e.agent || null,
        jobId: e.jobId || '',
        severity: ['info', 'warning', 'critical'].includes(e.severity) ? e.severity : 'info',
        text: String(e.detail || e.text || '').trim(),
        time: e.time || Date.now()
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
  return { hasNarration, segments: merged };
}

// Adımları tek ana kapsül içinde kronolojik evre ağaçlarına (İnceleme / Düzenleme / Doğrulama) ayırır.
const AUTO_GROUP_TARGET = 8;
const AUTO_GROUP_MAX = 14;
const PHASE_OF_KIND = {
  arama: 'inceleme',
  okuma: 'inceleme',
  komut: 'inceleme',
  web: 'inceleme',
  düşünme: 'inceleme',
  plan: 'inceleme',
  bilgi: 'inceleme',
  düzenleme: 'düzenleme',
  test: 'doğrulama',
  geçti: 'doğrulama',
  kaldı: 'doğrulama',
  hata: 'doğrulama'
};
const PHASE_META = {
  inceleme: { id: 'inceleme', label: 'İnceleme', icon: 'search' },
  düzenleme: { id: 'düzenleme', label: 'Düzenleme', icon: 'pencil' },
  doğrulama: { id: 'doğrulama', label: 'Doğrulama', icon: 'shield-check' },
  diğer: { id: 'diğer', label: 'Çalışma', icon: 'layers' }
};
export function groupStepsByPhase(steps = []) {
  if (!Array.isArray(steps) || !steps.length) return [];
  const groups = [];
  for (const st of steps) {
    const phaseId = PHASE_OF_KIND[st.kind] || (groups.at(-1)?.phase || 'inceleme');
    const prev = groups.at(-1);
    if (prev && prev.phase === phaseId) {
      prev.steps.push(st);
    } else {
      const meta = PHASE_META[phaseId] || PHASE_META.diğer;
      groups.push({ phase: meta.id, label: meta.label, icon: meta.icon, steps: [st] });
    }
  }
  return groups;
}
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
  const startTime = minT < Infinity ? minT : 0;
  const endTime = maxT > 0 ? maxT : 0;
  const durationLabel = startTime && endTime > startTime ? shortDur(endTime - startTime) : '';
  return { summary: parts.join(', '), hasError: errorCount > 0, errorCount, count: steps.length, add, del, durationLabel, startTime, endTime };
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
      : (isLive && st.time
        ? `<small class="trace-step-dur is-live-dur mono"><time data-since="${st.time}">${esc(shortDur(Date.now() - st.time) || '0 sn')}</time></small>`
        : '');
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
      const durHtml = isLive && info.startTime
        ? `<span class="il-step-dur is-live-dur"><time data-since="${info.startTime}">${esc(shortDur(Date.now() - info.startTime) || '0 sn')}</time></span>`
        : (info.durationLabel ? `<span class="il-step-dur">${esc(info.durationLabel)}</span>` : '');
      const phases = groupStepsByPhase(seg.steps);
      const usePhaseTree = phases.length >= 2;
      const renderStepSlice = (stepList, traceKey, sliceLive) => {
        const olderCount = sliceLive && stepList.length > 8 ? stepList.length - 6 : 0;
        return olderCount > 0
          ? `<details class="step-older il-older" data-trace-id="${esc(traceKey)}-old"><summary>${olderCount} önceki adım</summary><ol class="trace-timeline">${renderRichStepRows(stepList.slice(0, olderCount), project, liveDiff)}</ol></details><ol class="trace-timeline">${renderRichStepRows(stepList.slice(olderCount), project, liveDiff, { liveLast: sliceLive })}</ol>`
          : `<ol class="trace-timeline">${renderRichStepRows(stepList, project, liveDiff, { liveLast: sliceLive })}</ol>`;
      };
      const bodyHtml = usePhaseTree
        ? `<div class="il-phase-tree">${phases.map((ph, pIdx) => {
            const pInfo = summarizeStepGroup(ph.steps);
            const isLastPhase = pIdx === phases.length - 1;
            const isLivePhase = Boolean(isLive && isLastPhase);
            const pId = `${gid}-p-${pIdx}`;
            const pDiff = (pInfo.add || pInfo.del)
              ? `<span class="il-step-diff">${pInfo.add ? `<span class="diff-add">+${pInfo.add}</span>` : ''}${pInfo.del ? ` <span class="diff-del">−${pInfo.del}</span>` : ''}</span>`
              : '';
            const pDur = isLivePhase && pInfo.startTime
              ? `<span class="il-phase-dur is-live-dur"><time data-since="${pInfo.startTime}">${esc(shortDur(Date.now() - pInfo.startTime) || '0 sn')}</time></span>`
              : (pInfo.durationLabel ? `<span class="il-phase-dur">${esc(pInfo.durationLabel)}</span>` : '');
            return `<details class="il-phase-group phase-${esc(ph.phase)}${pInfo.hasError ? ' has-error' : ''}${isLivePhase ? ' is-live' : ''}" data-trace-id="${esc(pId)}"${isLivePhase ? ' open' : ''}>
              <summary>
                <span class="il-phase-badge">${icon(ph.icon)}<span>${esc(ph.label)}</span></span>
                <span class="il-phase-sum">${esc(pInfo.summary)}</span>
                ${pDiff}
                ${pInfo.hasError ? `<span class="il-step-err">${pInfo.errorCount} sorun</span>` : ''}
                ${pDur}
                ${isLivePhase ? '<span class="il-live-pill"><i></i>sürüyor</span>' : ''}
                <span class="il-step-cnt">${pInfo.count} adım</span>
                <span class="il-step-chev">${icon('chevron-right')}</span>
              </summary>
              <div class="il-phase-body">${renderStepSlice(ph.steps, pId, isLivePhase)}</div>
            </details>`;
          }).join('')}</div>`
        : renderStepSlice(seg.steps, gid, isLive);
      return `<details class="il-step-group${info.hasError ? ' has-error' : ''}${isLive ? ' is-live' : ''}${usePhaseTree ? ' has-phases' : ''}" data-trace-id="${esc(gid)}"${isOpen ? ' open' : ''}>
        <summary>
          ${authorChip}
          <span class="il-step-sum">${esc(info.summary)}</span>
          ${diffPill}
          ${info.hasError ? `<span class="il-step-err">${info.errorCount} sorun</span>` : ''}
          ${durHtml}
          ${livePill}
          ${isLive && liveVerifyHtml ? liveVerifyHtml : ''}
          <span class="il-step-cnt">${info.count} adım</span>
          <span class="il-step-chev">${icon('chevron-right')}</span>
        </summary>
        <div class="il-step-body">${bodyHtml}</div>
      </details>`;
    }
    if (seg.kind === 'consult') {
      const stKey = ['started', 'answered', 'timeout', 'cancelled', 'rejected'].includes(seg.status) ? seg.status : 'started';
      const stLabel = { started: 'Danışıyor…', answered: 'Yanıtlandı', timeout: 'Zaman aşımı', cancelled: 'İptal edildi', rejected: 'Reddedildi' }[stKey];
      const durText = seg.durationMs ? shortDur(seg.durationMs) : (stKey === 'started' && seg.time ? `<time data-since="${seg.time}">${esc(shortDur(Date.now() - seg.time) || '0 sn')}</time>` : '');
      const jobBadge = seg.jobId ? `<span class="il-consult-job">${esc(seg.jobId)}</span>` : '';
      return `<section class="il-consult-card is-${esc(stKey)}" data-consult-id="${esc(seg.id)}">
        <div class="il-consult-head">
          <span class="il-consult-ico">${icon('message-circle')}</span>
          <strong class="il-consult-title">${esc(seg.title)}</strong>
          ${jobBadge}
          <span class="il-consult-status is-${esc(stKey)}">${esc(stLabel)}</span>
          ${durText ? `<span class="il-consult-dur">${durText}</span>` : ''}
          <time class="il-say-time">${stampClock(seg.time)}</time>
        </div>
        ${seg.question ? `<div class="il-consult-q"><b>Soru:</b> ${basicInline(seg.question)}</div>` : ''}
        ${seg.reply ? `<div class="il-consult-a"><b>Yanıt:</b> ${formatText(seg.reply)}</div>` : ''}
      </section>`;
    }
    if (seg.kind === 'room-note') {
      const sev = ['info', 'warning', 'critical'].includes(seg.severity) ? seg.severity : 'info';
      const sevLabel = { info: 'Bilgi', warning: 'Uyarı', critical: 'Kritik' }[sev];
      const jobBadge = seg.jobId ? `<span class="il-consult-job">${esc(seg.jobId)}</span>` : '';
      return `<section class="il-room-note is-${esc(sev)}" data-note-id="${esc(seg.id)}">
        <div class="il-room-head">
          <span class="il-room-sev is-${esc(sev)}">${esc(sevLabel)}</span>
          <strong class="il-room-title">${esc(seg.title)}</strong>
          ${jobBadge}
          <time class="il-say-time">${stampClock(seg.time)}</time>
        </div>
        <div class="il-room-body">${formatText(seg.text)}</div>
      </section>`;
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

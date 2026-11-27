// Etkilesimli Kartlar (N5 Izin/Guardrail, B5+E8 Karar Kartlari K-xxxx, N8 Zengin Sonuc Cubugu).
// Normal Sohbet, Bireysel Ajan ve Ekip Modu icin ortak UI bileseni.
import { esc, icon } from './shared.js';

const LOCALHOST_RE = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}(?:\/[^\s"'<>)]*)?/gi;
const READER_DOC_RE = /\.(md|mdx|markdown|txt)$/i;

export function richResultStripHtml(text, edited = []) {
  const src = String(text || '');
  const urls = [...new Set((src.match(LOCALHOST_RE) || []).map(u => u.replace(/[.,;!?]+$/, '')))].slice(0, 3);
  const cleanEdited = (Array.isArray(edited) ? edited : []).map(f => String(f || '').replace(/\\/g, '/').trim()).filter(Boolean);
  const docFiles = [...new Set(cleanEdited.filter(f => READER_DOC_RE.test(f)))].slice(0, 3);
  const folders = [...new Set(cleanEdited
    .map(clean => {
      const idx = clean.lastIndexOf('/');
      return idx > 0 ? clean.slice(0, idx) : '';
    })
    .filter(Boolean))].slice(0, 3);
  const firstFile = cleanEdited[0] || '';
  if (!urls.length && !docFiles.length && !folders.length && !firstFile) return '';

  const docBtns = docFiles.map(rel => {
    const base = rel.split('/').at(-1) || rel;
    return `<button type="button" class="mini rich-chip is-doc-chip" data-action="openDocFile" data-rel="${esc(rel)}" title="Belge okuyucuda aç: ${esc(rel)}">${icon('book-open')}<span>Belgeyi aç: ${esc(base)}</span></button>`;
  }).join('');
  const urlBtns = urls.map(u => `<a class="mini rich-chip" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="Yerel önizlemeyi aç">${icon('globe')}<span>Önizle: ${esc(u.replace(/^https?:\/\//, ''))}</span></a>`).join('');
  const revealBtn = firstFile
    ? `<button type="button" class="mini rich-chip" data-action="revealEditedFile" data-path="${esc(firstFile)}" title="Değişen dosyayı klasörde göster">${icon('folder-open')}<span>Klasörde göster</span></button>`
    : '';
  return `<div class="rich-result-bar" role="group" aria-label="Zengin sonuç kısayolları">${docBtns}${urlBtns}${revealBtn}</div>`;
}

export function pendingPermissionCardsHtml(s, { sessionKey = '' } = {}) {
  const cards = (s?.permissionCards || []).filter(c => c && c.state === 'bekliyor' && (!sessionKey || !c.sessionKey || c.sessionKey === sessionKey));
  if (!cards.length) return '';
  return cards.map(c => `<article class="plan-card permission-card is-risk-${esc(c.riskLevel || 'medium')}" data-perm-card="${esc(c.id)}" role="group" aria-label="İzin onayı">
    <header>${icon('shield-alert')}<div><strong>${esc(c.id)} · ${esc(c.summary)}</strong><small>${esc(c.kind === 'mcp_trust' ? 'MCP Güven Onayı' : c.kind === 'guardrail' ? 'Guardrail Koruması' : 'Araç İzni')}${c.toolName ? ' · ' + esc(c.toolName) : ''}${c.serverName ? ' · ' + esc(c.serverName) : ''} · Risk: ${esc(c.riskLevel || 'medium')}</small></div></header>
    ${c.detail ? `<p class="bodytext">${esc(c.detail.slice(0, 500))}</p>` : ''}
    <footer>
      <button type="button" class="danger" data-action="permissionDecide" data-id="${esc(c.id)}" data-decision="denied">${icon('x')}Reddet</button>
      <button type="button" data-action="permissionDecide" data-id="${esc(c.id)}" data-decision="approved_once">${icon('check')}Bu kez onayla</button>
      <button type="button" class="primary" data-action="permissionDecide" data-id="${esc(c.id)}" data-decision="approved_session">${icon('shield-check')}Bu oturumda izin ver</button>
    </footer>
  </article>`).join('');
}

export function pendingDecisionCardsHtml(s, { taskId = '', teamId = '' } = {}) {
  const cards = (s?.decisionCards || []).filter(c => c && c.state === 'bekliyor' && (!taskId || !c.taskId || c.taskId === taskId) && (!teamId || !c.teamId || c.teamId === teamId));
  if (!cards.length) return '';
  return cards.map(c => {
    const optsHtml = (c.options || []).length
      ? `<div class="dc-opts">${c.options.map(o => `<button type="button" class="mini${o.label === c.recommendation ? ' primary' : ''}" data-action="decisionCardQuickAnswer" data-id="${esc(c.id)}" data-val="${esc(o.label)}" data-irrev="${c.irreversible ? '1' : '0'}">${esc(o.label)}</button>`).join('')}</div>`
      : (c.type === 'evet_hayir'
        ? `<div class="dc-opts"><button type="button" class="mini primary" data-action="decisionCardQuickAnswer" data-id="${esc(c.id)}" data-val="__true__" data-irrev="${c.irreversible ? '1' : '0'}">Evet</button><button type="button" class="mini" data-action="decisionCardQuickAnswer" data-id="${esc(c.id)}" data-val="__false__" data-irrev="${c.irreversible ? '1' : '0'}">Hayır</button></div>`
        : `<div class="dc-opts"><button type="button" class="mini primary" data-action="decisionCardQuickAnswer" data-id="${esc(c.id)}" data-val="${esc(c.recommendation)}" data-irrev="${c.irreversible ? '1' : '0'}">Öneriyi kabul et</button></div>`);
    return `<article class="plan-card decision-card" data-decision-card="${esc(c.id)}" role="group" aria-label="Yapılandırılmış karar kartı">
      <header>${icon('git-pull-request')}<div><strong>${esc(c.id)} · ${esc(c.title)}</strong><small>Öneri: <b>${esc(c.recommendation)}</b> · ${esc(c.rationale)}${c.irreversible ? ' · Geri alınamaz işlem' : ''}</small></div></header>
      ${c.context ? `<p class="bodytext">${esc(c.context.slice(0, 600))}</p>` : ''}
      <footer>${optsHtml}</footer>
    </article>`;
  }).join('');
}

export function interactionCardsHtml(s, scope = {}) {
  return pendingPermissionCardsHtml(s, scope) + pendingDecisionCardsHtml(s, scope);
}

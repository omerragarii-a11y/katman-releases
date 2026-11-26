// Ortak Tur Bazli Diff Inceleme Penceresi (E12): Normal Sohbet, Bireysel Ajan ve Ekip Modu.
import { $, esc, icon } from './shared.js';
import { modal } from './forms.js';

export function buildDiffReviewHtml({ review, gate, repos = [] }) {
  const files = review?.files || [];
  const comments = review?.comments || [];
  const dod = review?.dod || [];
  const gateBadge = gate?.passed
    ? `<span class="verify-badge is-pass">${icon('check-circle')} Kanıt kapısı geçti</span>`
    : `<span class="verify-badge is-warn">${icon('alert-triangle')} ${esc((gate?.issues || ['Kanıt eksik'])[0])}</span>`;

  const filesHtml = files.length
    ? files.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('')
    : '<option value="genel">Genel</option>';

  const commentsHtml = comments.length
    ? comments.map(c => `<div class="dr-comment${c.resolved ? ' is-resolved' : ''}">
        <div class="dr-comment-head"><code>${esc(c.file)}${c.line ? ':' + c.line : ''}</code><small>Tur #${c.round || 1} · ${esc(c.author || 'Kullanıcı')}</small></div>
        <p>${esc(c.text)}</p>
      </div>`).join('')
    : '<div class="records-empty">Henüz dosya yorumu eklenmedi.</div>';

  const dodHtml = dod.map(item => `<label class="dr-dod-row">
    <input type="checkbox" data-dr-dod="${esc(item.id)}" ${item.done ? 'checked' : ''}>
    <span>${esc(item.text)}${item.required ? ' <em>(zorunlu)</em>' : ''}</span>
  </label>`).join('');

  const reposHtml = repos.length > 1
    ? `<div class="dr-repos"><h4>Çoklu Repo Durumu</h4>${repos.map(r => `<div class="dr-repo-row"><strong>${esc(r.name)}</strong><code class="mono">${esc(r.branch)}</code><span>${r.changedCount} değişiklik</span></div>`).join('')}</div>`
    : '';

  return `<div class="dr-shell">
    <div class="dr-head"><span><b>Tur #${review?.round || 1}</b> · ${files.length} dosya</span>${gateBadge}</div>
    <div class="dr-section">
      <h4>Tamamlanma Kriterleri (DoD)</h4>
      <div class="dr-dod-list">${dodHtml}</div>
    </div>
    <div class="dr-section">
      <h4>Dosya Yorumları (${comments.length})</h4>
      <div class="dr-comments">${commentsHtml}</div>
      <div class="dr-add-comment">
        <select id="drFile">${filesHtml}</select>
        <input id="drLine" type="number" min="1" placeholder="Satır" style="width:76px">
        <input id="drText" type="text" placeholder="Dosya için inceleme yorumu yaz…">
        <button type="button" class="mini" id="drAddBtn">Yorum ekle</button>
      </div>
    </div>
    ${reposHtml}
  </div>`;
}

export async function openDiffReviewModal({ key, title = 'Tur incelemesi', files = [], verification = null, api, toast, onRequestChanges }) {
  let data = await api('diffReviewGet', { key, title, files, verification });
  let reposRes = { repos: [] };
  try { reposRes = await api('multiRepoDiff', {}); } catch {}

  const render = () => {
    const host = $('#drRoot');
    if (!host) return;
    host.innerHTML = buildDiffReviewHtml({ review: data.review, gate: data.gate, repos: reposRes.repos || [] });
    host.onchange = async e => {
      const cb = e.target.closest('[data-dr-dod]');
      if (!cb) return;
      data = await api('diffReviewToggleDod', { key, dodId: cb.dataset.drDod, done: cb.checked });
      render();
    };
    const addBtn = host.querySelector('#drAddBtn');
    if (addBtn) {
      addBtn.onclick = async () => {
        const file = host.querySelector('#drFile')?.value || 'genel';
        const line = Number(host.querySelector('#drLine')?.value || 0) || null;
        const text = (host.querySelector('#drText')?.value || '').trim();
        if (!text) return toast?.('Yorum metni yazın.');
        data = await api('diffReviewComment', { key, file, line, text });
        render();
      };
    }
  };

  modal(
    'Tur İncelemesi · ' + title,
    '<div id="drRoot"></div>',
    '<button type="submit" class="primary">' + icon('rotate-cw') + 'Değişiklik isteği gönder</button>',
    async () => {
      const res = await api('diffReviewRequestChanges', { key, note: '' });
      toast?.('Değişiklik isteği oluşturuldu (Tur #' + res.review.round + ').');
      onRequestChanges?.(res.prompt, res.review);
    },
    { glyph: 'file-diff' }
  );
  render();
}

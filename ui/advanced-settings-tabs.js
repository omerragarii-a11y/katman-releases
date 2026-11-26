// Araçlar sayfasındaki gelişmiş yönetim sekmeleri:
// Çoklu Hesap Profilleri (N6), Rutin Yönetimi (B6), Beceri Önerisi & Senkronu (B10),
// Ekip Optimizasyonu (E11) ve CUA / Tarayıcı İzin Kapısı (B11).
import { esc, icon, btn, label, stamp } from './shared.js';
import { modal } from './forms.js';

const TRIGGER_LABELS = {
  interval: 'Aralıklı',
  daily: 'Günlük',
  on_project_open: 'Proje açılışında',
  on_test_fail: 'Test kaldığında'
};
const MODE_LABELS = {
  individual: 'Bireysel ajan',
  team: 'Ekip modu',
  normal: 'Normal sohbet'
};
const AUTONOMY_LABELS = {
  oneri: 'Yalnız öneri',
  onayli: 'Onaylı uygula',
  otomatik: 'Otomatik'
};
const CUA_DECISION_META = {
  allowed: { cls: 'is-ok', text: 'İzin verildi' },
  needs_approval: { cls: 'is-warn', text: 'Onay gerekli' },
  blocked_sensitive: { cls: 'is-err', text: 'Hassas engel' },
  approve_domain: { cls: 'is-ok', text: 'Alan adı onaylandı' }
};

let skillProposals = null;
let skillDraft = { name: '', content: '' };
let skillVersionsState = { name: '', versions: [] };
let teamOptSelectedId = '';
let teamOptAnalysis = null;
let teamOptLoading = false;
let cuaTestResult = null;

const actBtn = (op, text, ico, extra = '', cls = 'mini') =>
  btn('', text, ico, cls, 'data-adv="' + op + '" ' + extra).replace(' data-action=""', '');

const badge = (text, kind = '') => '<span class="badge tool-chip ' + kind + '">' + esc(text) + '</span>';

export function resetAdvancedState() {
  skillProposals = null;
  teamOptAnalysis = null;
  cuaTestResult = null;
}

export function advancedHeadButton(tab) {
  if (tab === 'accounts') return actBtn('accAdd', 'Profil ekle', 'plus', '', 'mini primary');
  if (tab === 'routines') return actBtn('rtAdd', 'Yeni rutin', 'plus', '', 'mini primary');
  if (tab === 'skills') return actBtn('skScan', 'Hafızadan öneri tara', 'sparkles', '', 'mini primary');
  if (tab === 'teamopt') return actBtn('toRefresh', 'Analizi yenile', 'refresh-cw', '', 'mini');
  if (tab === 'cua') return actBtn('cuaAdd', 'Alan adı onayla', 'shield-check', '', 'mini primary');
  return '';
}

// === 1. N6: Çoklu Hesap Profilleri ===
function renderAccountsTab(s) {
  const cfg = s?.accountProfiles || { enabled: false, termsAccepted: false, termsNotice: '', profiles: [] };
  const profiles = Array.isArray(cfg.profiles) ? cfg.profiles : [];
  const notice = cfg.termsNotice || 'Çoklu hesap profilleri yalnız kendi yetkili hesaplarınız ve sağlayıcı kullanım şartları çerçevesinde kullanılmalıdır.';

  const headerCard = `<section class="panel adv-banner">
    <div class="adv-banner-head">
      <div class="square">${icon('shield-check')}</div>
      <div class="grow">
        <h2>Çoklu Hesap Profilleri (Opt-in)</h2>
        <small>${esc(notice)}</small>
      </div>
      ${badge(cfg.enabled ? 'Aktif' : 'Kapalı', cfg.enabled ? 'tint' : '')}
    </div>
    <div class="adv-toggle-row">
      <label class="checkrow adv-check">
        <input type="checkbox" data-adv-check="terms" ${cfg.termsAccepted ? 'checked' : ''}>
        <span>Sağlayıcı kullanım şartları bildirimini okudum ve yalnızca kendi yetkili hesaplarım için kullanacağımı onaylıyorum.</span>
      </label>
      <label class="checkrow adv-check${cfg.termsAccepted ? '' : ' is-disabled'}">
        <input type="checkbox" data-adv-check="enabled" ${cfg.enabled ? 'checked' : ''} ${cfg.termsAccepted ? '' : 'disabled'}>
        <span><b>Çoklu hesap profili yönlendirmesini etkinleştir</b> (Claude <code>CLAUDE_CONFIG_DIR</code> / Codex <code>CODEX_HOME</code>)</span>
      </label>
    </div>
  </section>`;

  const listHtml = profiles.length
    ? `<div class="grid-cards adv-grid">${profiles.map(p => `<article class="panel card adv-card">
        <div class="cardtop">
          <div class="grow">
            <h2>${esc(p.name)}</h2>
            <small class="mono">${esc(p.engine === 'claude' ? 'Claude Code · CLAUDE_CONFIG_DIR' : 'Codex · CODEX_HOME')}</small>
          </div>
          ${badge(p.enabled ? 'Etkin' : 'Pasif', p.enabled ? 'tint' : '')}
          ${badge('Öncelik ' + p.priority)}
        </div>
        <code class="adv-path mono" title="${esc(p.configDir)}">${esc(p.configDir)}</code>
        <div class="row tool-actions">
          ${actBtn('accToggle', p.enabled ? 'Pasifleştir' : 'Etkinleştir', 'power', 'data-id="' + esc(p.id) + '"')}
          ${actBtn('accDelete', 'Sil', 'trash-2', 'data-id="' + esc(p.id) + '"')}
        </div>
      </article>`).join('')}</div>`
    : `<section class="panel adv-empty">
        <strong>Henüz kayıtlı hesap profili yok.</strong>
        <small>İzole bir klasörle Claude (<code>CLAUDE_CONFIG_DIR</code>) veya Codex (<code>CODEX_HOME</code>) profili ekleyebilirsin.</small>
        <div class="row">${actBtn('accAdd', 'İlk profili ekle', 'plus', '', 'mini primary')}</div>
      </section>`;

  return headerCard + listHtml;
}

// === 2. B6: Rutin Yönetimi ===
function renderRoutinesTab(s) {
  const routines = Array.isArray(s?.routines) ? s.routines : [];
  const agents = s?.agents || [];
  const teams = s?.teams || [];
  const targetName = r => {
    if (r.mode === 'normal') return 'Normal Sohbet';
    const t = teams.find(x => x.id === r.target);
    if (t) return 'Ekip: ' + t.name;
    const a = agents.find(x => x.id === r.target);
    if (a) return 'Ajan: ' + a.name;
    return r.target || 'Genel';
  };
  const now = Date.now();
  const banner = `<section class="panel adv-banner">
    <div class="adv-banner-head">
      <div class="square">${icon('clock')}</div>
      <div class="grow">
        <h2>Ajan Rutinleri ve Hatırlatıcılar</h2>
        <small>Rutinler Katman açıkken çalışır. Varsayılan olarak açık kullanıcı onayı olmadan görev başlatmaz; istediğin rutini erteleyebilir (snooze) veya kapatabilirsin.</small>
      </div>
      ${badge(routines.length + ' rutin', routines.length ? 'tint' : '')}
    </div>
  </section>`;

  if (!routines.length) {
    return banner + `<section class="panel adv-empty">
      <strong>Henüz tanımlı rutin yok.</strong>
      <small>Örneğin her 60 dakikada bir depo sağlığı taraması veya test kaldığında otomatik inceleme rutini ekleyebilirsin.</small>
      <div class="row">${actBtn('rtAdd', 'Yeni rutin oluştur', 'plus', '', 'mini primary')}</div>
    </section>`;
  }

  return banner + `<div class="grid-cards adv-grid">${routines.map(r => {
    const snoozed = r.snoozedUntil && r.snoozedUntil > now;
    const statusBadge = r.pendingApproval
      ? badge('Onay bekliyor', 'hot')
      : snoozed
        ? badge('Ertelendi', 'warn')
        : r.enabled
          ? badge('Aktif', 'tint')
          : badge('Duraklatıldı');
    return `<article class="panel card adv-card">
      <div class="cardtop">
        <div class="grow">
          <h2>${esc(r.title)}</h2>
          <small>${esc(MODE_LABELS[r.mode] || r.mode)} · ${esc(targetName(r))}</small>
        </div>
        ${statusBadge}
      </div>
      <p class="adv-prompt-preview">${esc(String(r.prompt || '').slice(0, 260))}</p>
      <div class="row tool-chips">
        ${badge((TRIGGER_LABELS[r.trigger] || r.trigger) + (r.trigger === 'interval' ? ' · ' + r.intervalMin + ' dk' : ''))}
        ${badge(r.requireApproval ? 'Onay kapılı' : 'Otomatik çalışır')}
        ${r.lastRunAt ? badge('Son çalışma: ' + stamp(r.lastRunAt)) : ''}
      </div>
      <div class="row tool-actions">
        ${r.pendingApproval ? actBtn('rtApprove', 'Onayla ve çalıştır', 'play', 'data-id="' + esc(r.id) + '"', 'mini primary') : ''}
        ${actBtn('rtSnooze', '30 dk ertele', 'clock', 'data-id="' + esc(r.id) + '"')}
        ${actBtn('rtToggle', r.enabled ? 'Duraklat' : 'Etkinleştir', 'power', 'data-id="' + esc(r.id) + '"')}
        ${actBtn('rtDelete', 'Sil', 'trash-2', 'data-id="' + esc(r.id) + '"')}
      </div>
    </article>`;
  }).join('')}</div>`;
}

// === 3. B10: Beceri Önerisi & Motorlar Arası Senkron ===
function renderSkillsTab() {
  const proposalsHtml = skillProposals === null
    ? `<div class="adv-sub-empty"><small>Proje hafızasında tekrarlanan kurallardan otomatik <code>SKILL.md</code> önerisi üretmek için üstteki <b>Hafızadan öneri tara</b> düğmesine tıkla.</small></div>`
    : !skillProposals.length
      ? `<div class="adv-sub-empty"><small>Tekrar eşiğine ulaşan hafıza etiketi bulunamadı (aynı etiketten en az 3 onaylı not gerekir).</small></div>`
      : `<div class="adv-proposal-list">${skillProposals.map((pr, idx) => `<div class="adv-proposal-row">
          <div class="grow">
            <b>${esc(pr.skillName)}</b>
            <small>#${esc(pr.tag)} · ${pr.noteCount} onaylı nottan derlendi</small>
          </div>
          ${actBtn('skUseDraft', 'Editöre aktar', 'arrow-down-right', 'data-idx="' + idx + '"', 'mini primary')}
        </div>`).join('')}</div>`;

  const versionsHtml = skillVersionsState.versions.length
    ? `<div class="adv-proposal-list">${skillVersionsState.versions.map(v => `<div class="adv-proposal-row">
        <code class="mono grow">${esc(v.versionId)}</code>
        ${actBtn('skRollback', 'Bu sürüme geri al', 'rotate-ccw', 'data-name="' + esc(skillVersionsState.name) + '" data-ver="' + esc(v.versionId) + '"')}
      </div>`).join('')}</div>`
    : `<small class="adv-muted">Sürüm geçmişini görmek için beceri adını yazıp <b>Sürümleri listele</b> düğmesine tıkla.</small>`;

  return `<section class="panel adv-banner">
      <div class="adv-banner-head">
        <div class="square">${icon('sparkles')}</div>
        <div class="grow">
          <h2>Beceri (Skill) Önerisi, Sürümleme ve Motorlar Arası Senkron</h2>
          <small>Tüm beceriler kaydedilmeden önce gizli anahtar taramasından geçer; <code>.claude/skills</code>, <code>.codex/skills</code> ve <code>.agents/skills</code> klasörlerine tek tıkla senkronlanır.</small>
        </div>
      </div>
      ${proposalsHtml}
    </section>
    <div class="grid-cards adv-grid">
      <section class="panel card adv-card">
        <div class="cardtop"><h2 class="grow">Beceri Senkron Editörü</h2>${badge('Sır taramalı', 'tint')}</div>
        <div class="fields adv-form">
          ${label('Beceri adı (slug)', '<input id="advSkillName" value="' + esc(skillDraft.name) + '" placeholder="ornek-kod-kurali">')}
          ${label('SKILL.md içeriği', '<textarea id="advSkillContent" rows="8" placeholder="---&#10;name: kural&#10;description: Kısa açıklama&#10;---&#10;&#10;# Kurallar">' + esc(skillDraft.content) + '</textarea>')}
          <div class="row adv-eng-checks">
            <label class="checkrow"><input type="checkbox" class="adv-sk-eng" value="claude" checked><span>Claude</span></label>
            <label class="checkrow"><input type="checkbox" class="adv-sk-eng" value="codex" checked><span>Codex</span></label>
            <label class="checkrow"><input type="checkbox" class="adv-sk-eng" value="agents" checked><span>Agents / Antigravity</span></label>
          </div>
          <div class="row tool-actions">
            ${actBtn('skSync', 'Sürümle ve senkronla', 'upload', '', 'mini primary')}
            ${actBtn('skListVer', 'Sürümleri listele', 'history', '')}
          </div>
        </div>
      </section>
      <section class="panel card adv-card">
        <div class="cardtop"><h2 class="grow">Sürüm Geçmişi ve Geri Alma</h2>${skillVersionsState.name ? badge(skillVersionsState.name) : ''}</div>
        ${versionsHtml}
      </section>
    </div>`;
}

// === 4. E11: Ekip Optimizasyonu ===
function renderTeamOptTab(s, ctx) {
  const teams = s?.teams || [];
  if (!teams.length) {
    return `<section class="panel adv-empty">
      <strong>Bu projede henüz tanımlı ekip yok.</strong>
      <small>Ekip oluşturup birkaç görev yürüttükten sonra üye verim dökümü ve optimizasyon önerileri burada görünür.</small>
    </section>`;
  }
  if (!teamOptSelectedId || !teams.some(t => t.id === teamOptSelectedId)) {
    teamOptSelectedId = teams[0].id;
    teamOptAnalysis = null;
  }
  const team = teams.find(t => t.id === teamOptSelectedId);
  if (!teamOptAnalysis && !teamOptLoading && ctx?.api) {
    teamOptLoading = true;
    void ctx.api('teamOptimization', { teamId: team.id }).then(res => {
      teamOptAnalysis = res;
    }).catch(() => {}).finally(() => {
      teamOptLoading = false;
      ctx.rerender?.();
    });
  }
  const undoInfo = s?.teamUndoSnapshots?.[team.id] || null;
  const autonomy = teamOptAnalysis?.autonomyMode || team.autonomyMode || 'oneri';
  const proposals = teamOptAnalysis?.proposals || [];
  const memberStats = teamOptAnalysis?.memberStats || [];

  const controls = `<section class="panel adv-banner">
    <div class="adv-banner-head">
      <div class="square">${icon('users-round')}</div>
      <div class="grow">
        <h2>Ekip Kompozisyonu ve Optimizasyon</h2>
        <small>Geçmiş ekip koşularındaki tur, token, maliyet ve hata verilerine göre rol ve paralellik iyileştirmeleri önerir; tüm değişiklikler geri alınabilir.</small>
      </div>
      ${undoInfo ? actBtn('toUndo', 'Son değişikliği geri al', 'rotate-ccw', 'data-team="' + esc(team.id) + '"', 'mini primary') : ''}
    </div>
    <div class="row adv-team-bar">
      <label class="adv-inline-select"><span>Ekip</span>
        <select data-adv-select="teamOpt">
          ${teams.map(t => `<option value="${esc(t.id)}" ${t.id === team.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
        </select>
      </label>
      <div class="adv-autonomy-group" role="group" aria-label="Otonomi modu">
        ${Object.entries(AUTONOMY_LABELS).map(([k, lbl]) =>
          `<button type="button" class="mini${autonomy === k ? ' primary' : ''}" data-adv="toAutonomy" data-team="${esc(team.id)}" data-mode="${esc(k)}">${esc(lbl)}</button>`
        ).join('')}
      </div>
    </div>
    ${undoInfo ? `<small class="adv-muted">Son uygulanan: <b>${esc(undoInfo.proposalTitle || 'Değişiklik')}</b> · ${stamp(undoInfo.at)}</small>` : ''}
  </section>`;

  const propHtml = `<section class="panel card adv-card">
    <div class="cardtop"><h2 class="grow">Optimizasyon Önerileri</h2>${badge(proposals.length + ' öneri', proposals.length ? 'hot' : 'tint')}</div>
    ${proposals.length ? `<div class="adv-proposal-list">${proposals.map(pr => `<div class="adv-proposal-row">
      <div class="grow">
        <b>${esc(pr.title)}</b>
        <small>${esc(pr.rationale)}</small>
      </div>
      ${pr.kind === 'tune_limits'
        ? actBtn('toApply', 'Uygula (geri alınabilir)', 'check', 'data-team="' + esc(team.id) + '" data-pid="' + esc(pr.id) + '"', 'mini primary')
        : badge('Takım Stüdyosundan ekle')}
    </div>`).join('')}</div>` : '<small class="adv-muted">Şu an için ek optimizasyon önerisi yok; ekip dengeli görünüyor.</small>'}
  </section>`;

  const statsHtml = `<section class="panel card adv-card">
    <div class="cardtop"><h2 class="grow">Üye Verim ve Maliyet Dökümü</h2>${badge(memberStats.length + ' üye')}</div>
    ${memberStats.length ? `<table class="adv-table">
      <thead><tr><th>Üye</th><th>Motor</th><th>Tur</th><th>Token</th><th>Maliyet</th><th>Ort. süre</th></tr></thead>
      <tbody>${memberStats.map(m => `<tr>
        <td><b>${esc(m.name)}</b></td>
        <td class="mono">${esc(m.engine)}</td>
        <td class="mono">${m.turns}</td>
        <td class="mono">${Number(m.tokens || 0).toLocaleString('tr-TR')}</td>
        <td class="mono">$${Number(m.cost || 0).toFixed(4)}</td>
        <td class="mono">${m.avgMs ? (m.avgMs / 1000).toFixed(1) + ' sn' : '—'}</td>
      </tr>`).join('')}</tbody>
    </table>` : '<small class="adv-muted">Henüz kayıtlı üye verimi yok.</small>'}
  </section>`;

  return controls + `<div class="grid-cards adv-grid">${propHtml}${statsHtml}</div>`;
}

// === 5. B11: CUA / Tarayıcı İzin Kapısı ===
function renderCuaTab(s) {
  const cua = s?.cuaState || { approvedDomains: {}, auditLog: [] };
  const domainEntries = Object.entries(cua.approvedDomains || {}).filter(([, list]) => Array.isArray(list) && list.length);
  const logs = Array.isArray(cua.auditLog) ? cua.auditLog : [];

  const banner = `<section class="panel adv-banner">
    <div class="adv-banner-head">
      <div class="square">${icon('globe')}</div>
      <div class="grow">
        <h2>CUA / Tarayıcı ve Bilgisayar Kullanımı İzin Kapısı</h2>
        <small>Ajanların tarayıcı veya dış adres erişimleri alan adı izniyle sınırlandırılır. Ödeme, şifre, 2FA/OTP ve banka işlemleri her koşulda otomatik engellenir.</small>
      </div>
      ${badge(domainEntries.reduce((n, [, l]) => n + l.length, 0) + ' izinli alan', 'tint')}
    </div>
    <div class="row adv-cua-test">
      <input id="advCuaSession" value="global" placeholder="Oturum anahtarı" style="max-width:160px">
      <input id="advCuaUrl" placeholder="https://localhost:3000 veya ödeme testi URL" class="grow">
      ${actBtn('cuaTest', 'Kapıyı test et', 'shield-check', '', 'mini')}
    </div>
    ${cuaTestResult ? `<div class="adv-test-out ${cuaTestResult.allowed ? 'is-ok' : (cuaTestResult.needsApproval ? 'is-warn' : 'is-err')}">
      <b>${cuaTestResult.allowed ? 'İzin verildi' : (cuaTestResult.needsApproval ? 'Onay gerekli' : 'Engellendi')}</b>
      <span>${esc(cuaTestResult.reason || (cuaTestResult.domain ? 'Alan adı onaylı: ' + cuaTestResult.domain : 'İşlem onaylandı.'))}</span>
    </div>` : ''}
  </section>`;

  const domainsCard = `<section class="panel card adv-card">
    <div class="cardtop"><h2 class="grow">Onaylı Alan Adları</h2>${actBtn('cuaAdd', 'Ekle', 'plus', '', 'mini primary')}</div>
    ${domainEntries.length ? `<div class="adv-proposal-list">${domainEntries.map(([sk, list]) => `<div class="adv-proposal-row">
      <div class="grow">
        <b class="mono">${esc(sk)}</b>
        <div class="row tool-chips">${list.map(d => badge(d, 'tint')).join('')}</div>
      </div>
      ${actBtn('cuaRevoke', 'İzni kaldır', 'x', 'data-session="' + esc(sk) + '"')}
    </div>`).join('')}</div>` : '<small class="adv-muted">Henüz onaylı alan adı yok.</small>'}
  </section>`;

  const auditCard = `<section class="panel card adv-card">
    <div class="cardtop"><h2 class="grow">Denetim Günlüğü</h2>${badge(logs.length + ' kayıt')}</div>
    ${logs.length ? `<div class="adv-log-list">${logs.slice(0, 20).map(ev => {
      const m = CUA_DECISION_META[ev.decision || ev.type] || { cls: '', text: ev.decision || ev.type || 'Olay' };
      return `<div class="adv-log-row">
        <span class="adv-pill ${m.cls}">${esc(m.text)}</span>
        <span class="mono grow">${esc(ev.domain || ev.url || ev.summary || '—')}</span>
        <small>${ev.time ? stamp(ev.time) : ''}</small>
      </div>`;
    }).join('')}</div>` : '<small class="adv-muted">Henüz CUA denetim kaydı oluşmadı.</small>'}
  </section>`;

  return banner + `<div class="grid-cards adv-grid">${domainsCard}${auditCard}</div>`;
}

export function renderAdvancedTab(tab, s, ctx) {
  if (tab === 'accounts') return renderAccountsTab(s);
  if (tab === 'routines') return renderRoutinesTab(s);
  if (tab === 'skills') return renderSkillsTab();
  if (tab === 'teamopt') return renderTeamOptTab(s, ctx);
  if (tab === 'cua') return renderCuaTab(s);
  return '';
}

const applySnap = (ctx, res) => {
  const snap = res && typeof res === 'object' ? (res.snapshot && res.snapshot.project !== undefined ? res.snapshot : (res.project !== undefined ? res : null)) : null;
  if (snap && ctx?.apply) ctx.apply(snap);
  else ctx?.rerender?.();
};

export async function handleAdvancedClick(b, s, ctx) {
  const op = b.dataset.adv;
  if (!op) return false;
  const errMsg = e => (ctx.errorMsg ? ctx.errorMsg(e) : String(e?.message || e));
  try {
    if (op === 'accAdd') {
      modal('Yeni Hesap Profili', `<div class="fields">
        ${label('Motor', '<select name="engine"><option value="claude">Claude Code (CLAUDE_CONFIG_DIR)</option><option value="codex">Codex (CODEX_HOME)</option></select>')}
        ${label('Profil adı', '<input name="name" required placeholder="Örn. İş Hesabı">')}
        ${label('İzole yapılandırma klasörü (mutlak yol)', '<div class="row"><input name="configDir" id="advAccDir" required class="grow" placeholder="C:\\Users\\...\\.claude-work"><button type="button" class="mini" id="advPickDir">Klasör seç</button></div>')}
        ${label('Öncelik (düşük sayı önce seçilir)', '<input name="priority" type="number" value="1" min="0" max="99">')}
      </div>`, '<button type="submit" class="primary">Profili kaydet</button>', async f => {
        const cur = s?.accountProfiles || { enabled: false, termsAccepted: false, profiles: [] };
        const id = 'prof-' + Date.now().toString(36);
        const profiles = [...(cur.profiles || []), {
          id,
          engine: String(f.get('engine') || 'claude'),
          name: String(f.get('name') || '').trim(),
          configDir: String(f.get('configDir') || '').trim(),
          priority: Number(f.get('priority')) || 0,
          enabled: true
        }];
        const nextSnap = await ctx.api('accountProfilesSave', { enabled: cur.enabled, termsAccepted: cur.termsAccepted, profiles });
        ctx.toast?.('Hesap profili eklendi.');
        applySnap(ctx, nextSnap);
      }, { glyph: 'shield-check' });
      const pickBtn = document.querySelector('#advPickDir');
      if (pickBtn) pickBtn.onclick = async () => {
        const picked = await ctx.api('pickFolder');
        if (picked && document.querySelector('#advAccDir')) document.querySelector('#advAccDir').value = picked;
      };
      return true;
    }
    if (op === 'accToggle' || op === 'accDelete') {
      const cur = s?.accountProfiles || { enabled: false, termsAccepted: false, profiles: [] };
      const pid = b.dataset.id;
      const profiles = op === 'accDelete'
        ? (cur.profiles || []).filter(p => p.id !== pid)
        : (cur.profiles || []).map(p => p.id === pid ? { ...p, enabled: !p.enabled } : p);
      const nextSnap = await ctx.api('accountProfilesSave', { enabled: cur.enabled, termsAccepted: cur.termsAccepted, profiles });
      ctx.toast?.(op === 'accDelete' ? 'Profil silindi.' : 'Profil durumu güncellendi.');
      applySnap(ctx, nextSnap);
      return true;
    }

    if (op === 'rtAdd') {
      const agents = s?.agents || [];
      const teams = s?.teams || [];
      const targetOptions = [
        ...agents.map(a => `<option value="${esc(a.id)}">Ajan · ${esc(a.name)}</option>`),
        ...teams.map(t => `<option value="${esc(t.id)}">Ekip · ${esc(t.name)}</option>`)
      ].join('');
      modal('Yeni Ajan Rutini', `<div class="fields">
        ${label('Rutin başlığı', '<input name="title" required placeholder="Örn. Günlük test ve kalite kontrolü">')}
        ${label('Görev metni', '<textarea name="prompt" rows="4" required placeholder="Çalıştırılacak görev talimatı..."></textarea>')}
        ${label('Çalışma modu', '<select name="mode"><option value="individual">Bireysel ajan</option><option value="team">Ekip modu</option><option value="normal">Normal sohbet</option></select>')}
        ${label('Hedef ajan / ekip', '<select name="target"><option value="">Seçimsiz (Normal sohbet)</option>' + targetOptions + '</select>')}
        ${label('Tetikleyici', '<select name="trigger"><option value="interval">Aralıklı (dakika)</option><option value="daily">Günlük</option><option value="on_project_open">Proje açılışında</option><option value="on_test_fail">Test kaldığında</option></select>')}
        ${label('Aralık (dakika, en az 5)', '<input name="intervalMin" type="number" value="60" min="5" max="1440">')}
        <label class="checkrow"><input type="checkbox" name="requireApproval" value="1" checked><span>Çalışmadan önce açık kullanıcı onayı iste (önerilen)</span></label>
      </div>`, '<button type="submit" class="primary">Rutini kaydet</button>', async f => {
        await ctx.api('routineSave', {
          title: String(f.get('title') || ''),
          prompt: String(f.get('prompt') || ''),
          mode: String(f.get('mode') || 'individual'),
          target: String(f.get('target') || ''),
          trigger: String(f.get('trigger') || 'interval'),
          intervalMin: Number(f.get('intervalMin')) || 60,
          requireApproval: f.has('requireApproval')
        });
        ctx.toast?.('Rutin oluşturuldu.');
        ctx.rerender?.();
      }, { glyph: 'clock' });
      return true;
    }
    if (op === 'rtApprove') {
      await ctx.api('routineApprove', { id: b.dataset.id });
      ctx.toast?.('Rutin onaylandı ve başlatıldı.');
      ctx.rerender?.();
      return true;
    }
    if (op === 'rtSnooze') {
      await ctx.api('routineSnooze', { id: b.dataset.id, minutes: 30 });
      ctx.toast?.('Rutin 30 dakika ertelendi.');
      ctx.rerender?.();
      return true;
    }
    if (op === 'rtToggle') {
      const nextSnap = await ctx.api('routineToggle', { id: b.dataset.id });
      ctx.toast?.('Rutin durumu güncellendi.');
      applySnap(ctx, nextSnap);
      return true;
    }
    if (op === 'rtDelete') {
      const nextSnap = await ctx.api('routineDelete', { id: b.dataset.id });
      ctx.toast?.('Rutin silindi.');
      applySnap(ctx, nextSnap);
      return true;
    }

    if (op === 'skScan') {
      const res = await ctx.api('skillPropose', { minRepeat: 3 });
      skillProposals = res?.proposals || [];
      ctx.toast?.(skillProposals.length ? `${skillProposals.length} beceri önerisi bulundu.` : 'Yeni beceri önerisi bulunamadı.');
      ctx.rerender?.();
      return true;
    }
    if (op === 'skUseDraft') {
      const pr = (skillProposals || [])[Number(b.dataset.idx)];
      if (pr) {
        skillDraft = { name: pr.skillName, content: pr.draft };
        ctx.rerender?.();
      }
      return true;
    }
    if (op === 'skSync') {
      const name = String(document.querySelector('#advSkillName')?.value || '').trim();
      const content = String(document.querySelector('#advSkillContent')?.value || '');
      const engines = [...document.querySelectorAll('.adv-sk-eng:checked')].map(x => x.value);
      skillDraft = { name, content };
      const res = await ctx.api('skillSync', { name, content, engines });
      ctx.toast?.(`Beceri sürümlendi (${res.version.versionId}) ve ${res.synced.written.length} hedefe senkronlandı.`);
      const vRes = await ctx.api('skillVersions', { name: res.version.name });
      skillVersionsState = { name: res.version.name, versions: vRes?.versions || [] };
      ctx.rerender?.();
      return true;
    }
    if (op === 'skListVer') {
      const name = String(document.querySelector('#advSkillName')?.value || '').trim();
      skillDraft.name = name;
      const vRes = await ctx.api('skillVersions', { name });
      skillVersionsState = { name, versions: vRes?.versions || [] };
      ctx.rerender?.();
      return true;
    }
    if (op === 'skRollback') {
      const name = b.dataset.name, versionId = b.dataset.ver;
      const res = await ctx.api('skillRollback', { name, versionId });
      skillDraft = { name: res.restored.name, content: res.restored.content };
      ctx.toast?.(`Beceri ${versionId} sürümüne geri alındı ve senkronlandı.`);
      ctx.rerender?.();
      return true;
    }

    if (op === 'toRefresh') {
      if (teamOptSelectedId) {
        teamOptAnalysis = await ctx.api('teamOptimization', { teamId: teamOptSelectedId });
        ctx.rerender?.();
      }
      return true;
    }
    if (op === 'toAutonomy') {
      const nextSnap = await ctx.api('teamAutonomySet', { teamId: b.dataset.team, autonomyMode: b.dataset.mode });
      teamOptAnalysis = await ctx.api('teamOptimization', { teamId: b.dataset.team });
      ctx.toast?.('Ekip otonomi modu güncellendi.');
      applySnap(ctx, nextSnap);
      return true;
    }
    if (op === 'toApply') {
      const res = await ctx.api('teamOptimizationApply', { teamId: b.dataset.team, proposalId: b.dataset.pid });
      teamOptAnalysis = await ctx.api('teamOptimization', { teamId: b.dataset.team });
      ctx.toast?.('Ekip önerisi uygulandı (geri alınabilir).');
      applySnap(ctx, res);
      return true;
    }
    if (op === 'toUndo') {
      const nextSnap = await ctx.api('teamOptimizationUndo', { teamId: b.dataset.team });
      teamOptAnalysis = await ctx.api('teamOptimization', { teamId: b.dataset.team });
      ctx.toast?.('Son ekip değişikliği geri alındı.');
      applySnap(ctx, nextSnap);
      return true;
    }

    if (op === 'cuaAdd') {
      modal('CUA Alan Adı İzni Ekle', `<div class="fields">
        ${label('Oturum anahtarı (genel için global)', '<input name="sessionKey" value="global" required>')}
        ${label('Alan adı (örn. localhost veya docs.example.com)', '<input name="domain" required placeholder="localhost">')}
      </div>`, '<button type="submit" class="primary">Alan adını onayla</button>', async f => {
        const res = await ctx.api('cuaApproveDomain', {
          sessionKey: String(f.get('sessionKey') || 'global').trim(),
          domain: String(f.get('domain') || '').trim()
        });
        ctx.toast?.('Alan adı CUA kapısına eklendi.');
        applySnap(ctx, res);
      }, { glyph: 'shield-check' });
      return true;
    }
    if (op === 'cuaRevoke') {
      const nextSnap = await ctx.api('cuaRevokeSession', { sessionKey: b.dataset.session });
      ctx.toast?.('Oturumun CUA alan adı izinleri kaldırıldı.');
      applySnap(ctx, nextSnap);
      return true;
    }
    if (op === 'cuaTest') {
      const sessionKey = String(document.querySelector('#advCuaSession')?.value || 'global').trim();
      const url = String(document.querySelector('#advCuaUrl')?.value || '').trim();
      cuaTestResult = await ctx.api('cuaEvaluate', { sessionKey, action: 'navigate', url, summary: url });
      ctx.rerender?.();
      return true;
    }
  } catch (err) {
    ctx.toast?.(errMsg(err));
    return true;
  }
  return false;
}

export async function handleAdvancedChange(el, s, ctx) {
  const errMsg = e => (ctx.errorMsg ? ctx.errorMsg(e) : String(e?.message || e));
  try {
    if (el.dataset.advCheck) {
      const cur = s?.accountProfiles || { enabled: false, termsAccepted: false, profiles: [] };
      const kind = el.dataset.advCheck;
      const termsAccepted = kind === 'terms' ? el.checked : cur.termsAccepted;
      const enabled = kind === 'enabled' ? el.checked : (termsAccepted ? cur.enabled : false);
      const nextSnap = await ctx.api('accountProfilesSave', { enabled, termsAccepted, profiles: cur.profiles || [] });
      ctx.toast?.('Çoklu hesap ayarı kaydedildi.');
      applySnap(ctx, nextSnap);
      return true;
    }
    if (el.dataset.advSelect === 'teamOpt') {
      teamOptSelectedId = el.value;
      teamOptAnalysis = await ctx.api('teamOptimization', { teamId: teamOptSelectedId });
      ctx.rerender?.();
      return true;
    }
  } catch (err) {
    ctx.toast?.(errMsg(err));
    ctx.rerender?.();
    return true;
  }
  return false;
}

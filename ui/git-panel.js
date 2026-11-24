// VS Code / Antigravity tarzı tam kapsamlı Source Control (Kaynak Kontrolü) ve Git Graph bileşeni.
import { esc, icon, btn } from './shared.js';
import { fileBadgeHtml } from './code-editor.js';

export const gitUiState = {
  viewMode: 'list',      // 'list' | 'tree'
  sortBy: 'path',        // 'path' | 'name' | 'status'
  changesOpen: true,
  stagedOpen: true,
  graphOpen: true,
  graphAuto: true,
  moreMenuOpen: false,
  commitMenuOpen: false,
  selectedCommit: '',
  commitDraft: '',
  busyKind: '',          // '' | 'commit' | 'generate' | 'push' | 'pull' | 'fetch' | 'sync' | 'refresh' | 'stage' | 'undo' | 'discard' | 'stash' | 'branch'
  busyLabel: '',
  statusBanner: null,    // { tone: 'working' | 'success' | 'error', text: string } | null
  inputFlash: false
};

export function statusLetterOf(code, staged = false) {
  const raw = String(code || '  ');
  if (raw === '??') return { letter: 'U', cls: 'is-untracked', title: 'Untracked (Takipsiz yeni dosya)' };
  const ch = staged ? raw[0] : (raw[1] !== ' ' ? raw[1] : raw[0]);
  if (ch === 'A') return { letter: 'A', cls: 'is-added', title: 'Index Added (Yeni eklendi)' };
  if (ch === 'D') return { letter: 'D', cls: 'is-deleted', title: 'Deleted (Silindi)' };
  if (ch === 'R') return { letter: 'R', cls: 'is-renamed', title: 'Renamed (Yeniden adlandırıldı)' };
  if (ch === 'C') return { letter: 'C', cls: 'is-added', title: 'Copied (Kopyalandı)' };
  return { letter: 'M', cls: 'is-modified', title: 'Modified (Değiştirildi)' };
}

export function splitFilePath(relPath) {
  const norm = String(relPath || '').replace(/\//g, '\\');
  const idx = norm.lastIndexOf('\\');
  if (idx < 0) return { base: norm, dir: '' };
  return { base: norm.slice(idx + 1), dir: norm.slice(0, idx) };
}

export function sortGitFiles(files, sortBy = 'path') {
  const copy = [...(files || [])];
  if (sortBy === 'name') {
    return copy.sort((a, b) => splitFilePath(a.name).base.localeCompare(splitFilePath(b.name).base, 'tr'));
  }
  if (sortBy === 'status') {
    return copy.sort((a, b) => String(a.code).localeCompare(String(b.code)) || a.name.localeCompare(b.name, 'tr'));
  }
  return copy.sort((a, b) => {
    const da = splitFilePath(a.name), db = splitFilePath(b.name);
    if (Boolean(da.dir) !== Boolean(db.dir)) return da.dir ? 1 : -1;
    return a.name.localeCompare(b.name, 'tr');
  });
}

function renderFileRow(f, staged, { activeFile = '', activeStaged = false, statBadgeHtml = () => '' } = {}) {
  const { base, dir } = splitFilePath(f.name);
  const st = statusLetterOf(f.code, staged);
  const isActive = activeFile === f.name && activeStaged === staged;
  const statHtml = statBadgeHtml(f.name, staged);
  return `<div class="sc-file-row${isActive ? ' is-active' : ''}" data-sc-file="${esc(f.name)}" data-staged="${staged}">
    <button type="button" class="sc-file-main" data-action="diff" data-name="${esc(f.name)}" data-staged="${staged}" data-code="${esc(f.code)}" title="${esc(f.name + ' · ' + st.title)}">
      ${fileBadgeHtml(base)}
      <span class="sc-file-name">${esc(base)}</span>
      ${dir ? `<span class="sc-file-dir">${esc(dir)}</span>` : ''}
      ${statHtml}
    </button>
    <div class="sc-file-acts">
      <button type="button" class="sc-ico-btn" data-sc-act="openFile" data-name="${esc(f.name)}" title="Open File (Dosyayı Aç)" aria-label="Dosyayı Aç">${icon('file-code')}</button>
      ${!staged ? `<button type="button" class="sc-ico-btn" data-sc-act="discardFile" data-name="${esc(f.name)}" data-code="${esc(f.code)}" title="Discard Changes (Değişiklikleri Geri Al)" aria-label="Değişiklikleri Geri Al">${icon('undo-2')}</button>` : ''}
      <button type="button" class="sc-ico-btn" data-action="${staged ? 'unstage' : 'stage'}" data-name="${esc(f.name)}" title="${staged ? 'Unstage Changes (Hazırlıktan Çıkar)' : 'Stage Changes (Hazırla)'}" aria-label="${staged ? 'Hazırlıktan Çıkar' : 'Hazırla'}">${icon(staged ? 'minus' : 'plus')}</button>
    </div>
    <span class="sc-status-letter ${st.cls}" title="${esc(st.title)}">${st.letter}</span>
  </div>`;
}

function renderTreeRows(files, staged, opts) {
  const groups = new Map();
  const rootFiles = [];
  for (const f of files) {
    const norm = String(f.name || '').replace(/\\/g, '/');
    const slash = norm.indexOf('/');
    if (slash < 0) {
      rootFiles.push(f);
    } else {
      const folder = norm.slice(0, slash);
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push(f);
    }
  }
  const folderHtml = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr')).map(([folder, list]) => {
    return `<details class="sc-tree-folder" open>
      <summary class="sc-tree-summary">${icon('chevron-right')}${icon('folder')}<span class="sc-tree-fname">${esc(folder)}</span><span class="sc-count-pill">${list.length}</span></summary>
      <div class="sc-tree-children">${list.map(f => renderFileRow(f, staged, opts)).join('')}</div>
    </details>`;
  }).join('');
  return rootFiles.map(f => renderFileRow(f, staged, opts)).join('') + folderHtml;
}

export function renderMoreActionsMenuHtml(state = gitUiState) {
  const isTree = state.viewMode === 'tree';
  const sort = state.sortBy || 'path';
  return `<div class="sc-popover sc-more-menu" role="menu" aria-label="Source Control More Actions">
    <button type="button" class="sc-menu-item" data-sc-act="toggleViewMode">
      <span>${isTree ? 'View as List (Liste Görünümü)' : 'View as Tree (Ağaç Görünümü)'}</span>
      <span class="sc-menu-mark">${icon(isTree ? 'list' : 'folder-tree')}</span>
    </button>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>View &amp; Sort</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item${sort === 'name' ? ' is-on' : ''}" data-sc-act="setSort" data-sort="name"><span>Sort by Name (Ada göre)</span>${sort === 'name' ? icon('check') : ''}</button>
        <button type="button" class="sc-menu-item${sort === 'path' ? ' is-on' : ''}" data-sc-act="setSort" data-sort="path"><span>Sort by Path (Yola göre)</span>${sort === 'path' ? icon('check') : ''}</button>
        <button type="button" class="sc-menu-item${sort === 'status' ? ' is-on' : ''}" data-sc-act="setSort" data-sort="status"><span>Sort by Status (Duruma göre)</span>${sort === 'status' ? icon('check') : ''}</button>
      </div>
    </details>
    <div class="sc-menu-sep"></div>
    <button type="button" class="sc-menu-item" data-sc-act="pull"><span>Pull</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="push"><span>Push</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="cloneModal"><span>Clone</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="checkoutModal"><span>Checkout to...</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="fetch"><span>Fetch</span></button>
    <div class="sc-menu-sep"></div>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Commit</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="commitPrimary"><span>Commit</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="commitStaged"><span>Commit Staged</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="commitAll"><span>Commit All</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="commitAmend"><span>Commit (Amend)</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="undoLastCommit"><span>Undo Last Commit</span></button>
        <div class="sc-menu-sep"></div>
        <button type="button" class="sc-menu-item" data-sc-act="commitAndPush"><span>Commit &amp; Push</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="commitAndSync"><span>Commit &amp; Sync</span></button>
      </div>
    </details>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Changes</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="stageAll"><span>Stage All Changes</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="unstageAll"><span>Unstage All Changes</span></button>
        <button type="button" class="sc-menu-item is-danger" data-sc-act="discardAll"><span>Discard All Changes</span></button>
      </div>
    </details>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Pull, Push</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="sync"><span>Sync</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="pull"><span>Pull</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="pullRebase"><span>Pull (Rebase)</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="push"><span>Push</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="pushForce"><span>Push (Force with Lease)</span></button>
      </div>
    </details>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Branch</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="checkoutModal"><span>Checkout to...</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="createBranchModal"><span>Create Branch...</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="renameBranchModal"><span>Rename Branch...</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="mergeBranchModal"><span>Merge Branch...</span></button>
        <button type="button" class="sc-menu-item is-danger" data-sc-act="deleteBranchModal"><span>Delete Branch...</span></button>
      </div>
    </details>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Remote</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="addRemoteModal"><span>Add Remote...</span></button>
        <button type="button" class="sc-menu-item is-danger" data-sc-act="removeRemoteModal"><span>Remove Remote...</span></button>
      </div>
    </details>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Stash</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="stashModal"><span>Stash Changes...</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="stashUntrackedModal"><span>Stash (Include Untracked)...</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="stashPop"><span>Pop Latest Stash</span></button>
        <button type="button" class="sc-menu-item" data-sc-act="stashApply"><span>Apply Latest Stash</span></button>
        <button type="button" class="sc-menu-item is-danger" data-sc-act="stashManage"><span>Manage / Drop Stashes...</span></button>
      </div>
    </details>
    <details class="sc-submenu">
      <summary class="sc-menu-item"><span>Tags</span>${icon('chevron-right')}</summary>
      <div class="sc-submenu-list">
        <button type="button" class="sc-menu-item" data-sc-act="createTagModal"><span>Create Tag...</span></button>
        <button type="button" class="sc-menu-item is-danger" data-sc-act="deleteTagModal"><span>Delete Tag...</span></button>
      </div>
    </details>
    <div class="sc-menu-sep"></div>
    <button type="button" class="sc-menu-item" data-sc-act="showGitOutput"><span>Show Git Output</span></button>
  </div>`;
}

export function renderCommitDropdownHtml() {
  return `<div class="sc-popover sc-commit-menu" role="menu" aria-label="Commit Actions">
    <button type="button" class="sc-menu-item" data-sc-act="commitPrimary"><span>Commit</span><small class="mono">Ctrl+Enter</small></button>
    <button type="button" class="sc-menu-item" data-sc-act="commitStaged"><span>Commit Staged</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="commitAll"><span>Commit All</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="commitAmend"><span>Commit (Amend)</span></button>
    <div class="sc-menu-sep"></div>
    <button type="button" class="sc-menu-item" data-sc-act="commitAndPush"><span>Commit &amp; Push</span></button>
    <button type="button" class="sc-menu-item" data-sc-act="commitAndSync"><span>Commit &amp; Sync</span></button>
  </div>`;
}

export function renderGraphSectionHtml(repoInfo, state = gitUiState) {
  const graph = Array.isArray(repoInfo?.graph) ? repoInfo.graph : [];
  const branch = repoInfo?.branch || 'master';
  const rowsHtml = graph.length
    ? graph.map((c, idx) => {
      const isHead = Boolean(c.isHead || idx === 0);
      const isLast = idx === graph.length - 1;
      const isSelected = state.selectedCommit === c.hash || state.selectedCommit === c.fullHash;
      const refPills = (c.refs || []).map(r => {
        const isCurrent = r === branch;
        return `<span class="sc-graph-ref${isCurrent ? ' is-current' : ''}" title="${esc(r)}">${isCurrent ? '<i class="sc-ref-target"></i>' : ''}${esc(r)}</span>`;
      }).join('');
      return `<button type="button" class="sc-graph-row${isHead ? ' is-head' : ''}${isSelected ? ' is-selected' : ''}" data-sc-act="inspectCommit" data-hash="${esc(c.hash)}" title="${esc(c.hash + ' · ' + c.subject + ' (' + c.author + ' · ' + c.date + ')')}">
        <span class="sc-graph-rail${idx === 0 ? ' is-first' : ''}${isLast ? ' is-last' : ''}" aria-hidden="true">
          <i class="sc-graph-node${isHead ? ' is-head' : ''}"></i>
        </span>
        <span class="sc-graph-subj">${esc(c.subject || '(mesaj yok)')}</span>
        <span class="sc-graph-author">${esc(c.author || '')}</span>
        ${refPills ? `<span class="sc-graph-refs">${refPills}</span>` : ''}
      </button>`;
    }).join('')
    : '<div class="sc-empty-hint">Henüz commit geçmişi yok.</div>';

  return `<section class="sc-graph-sec${state.graphOpen ? ' is-open' : ''}">
    <header class="sc-sec-bar sc-graph-bar">
      <button type="button" class="sc-sec-toggle" data-sc-act="toggleGraph" aria-expanded="${state.graphOpen}">
        ${icon(state.graphOpen ? 'chevron-down' : 'chevron-right')}
        <span>Graph</span>
      </button>
      <div class="sc-sec-acts">
        <button type="button" class="sc-text-btn" data-sc-act="toggleGraphAuto" title="Dal filtresi: Auto / All">${state.graphAuto ? 'Auto' : 'All'}</button>
        <button type="button" class="sc-ico-btn" data-sc-act="graphGoHead" title="Go to Current HEAD (Mevcut HEAD commit'ine git)" aria-label="HEAD commit">${icon('circle-dot')}</button>
        <button type="button" class="sc-ico-btn${state.busyKind === 'fetch' ? ' is-spinning' : ''}" data-sc-act="fetch" title="Fetch (Uzak değişiklikleri kontrol et)" aria-label="Fetch" ${state.busyKind ? 'disabled' : ''}>${icon('arrow-down-to-line')}</button>
        <button type="button" class="sc-ico-btn${state.busyKind === 'pull' ? ' is-spinning' : ''}" data-sc-act="pull" title="Pull (Uzak değişiklikleri çek)" aria-label="Pull" ${state.busyKind ? 'disabled' : ''}>${icon('download')}</button>
        <button type="button" class="sc-ico-btn${state.busyKind === 'sync' || state.busyKind === 'push' ? ' is-spinning' : ''}" data-sc-act="sync" title="Sync / Push (Uzak depoyla eşitle)" aria-label="Sync" ${state.busyKind ? 'disabled' : ''}>${icon('cloud')}</button>
        <button type="button" class="sc-ico-btn${state.busyKind === 'refresh' ? ' is-spinning' : ''}" data-action="gitRefresh" title="Refresh Graph (Grafiği yenile)" aria-label="Yenile" ${state.busyKind ? 'disabled' : ''}>${icon('refresh-cw')}</button>
        <button type="button" class="sc-ico-btn" data-action="gitTab" data-id="history" title="Tüm Commit ve Zula Yönetimi" aria-label="Geçmiş Yönetimi">${icon('ellipsis')}</button>
      </div>
    </header>
    ${state.graphOpen ? `<div class="sc-graph-list">${rowsHtml}</div>` : ''}
  </section>`;
}

export function renderSourceControlSidebarHtml(repoInfo, { state = gitUiState, activeFile = '', activeStaged = false, statBadgeHtml = () => '' } = {}) {
  const branch = repoInfo?.branch || 'HEAD';
  const allFiles = repoInfo?.files || [];
  const staged = sortGitFiles(allFiles.filter(f => ![' ', '?', '!'].includes(f.code[0])), state.sortBy);
  const changes = sortGitFiles(allFiles.filter(f => f.code[1] !== ' '), state.sortBy);
  const busyKind = String(state.busyKind || '');
  const isBusy = Boolean(busyKind);
  const isCommitting = busyKind === 'commit';
  const isGenerating = busyKind === 'generate';
  const isRefreshing = busyKind === 'refresh';
  const isStaging = busyKind === 'stage';
  const banner = state.statusBanner && state.statusBanner.text ? state.statusBanner : null;
  const renderList = (list, isStaged) => state.viewMode === 'tree'
    ? renderTreeRows(list, isStaged, { activeFile, activeStaged, statBadgeHtml })
    : list.map(f => renderFileRow(f, isStaged, { activeFile, activeStaged, statBadgeHtml })).join('');

  const stagedSection = staged.length ? `<div class="sc-group">
    <div class="sc-sec-bar">
      <button type="button" class="sc-sec-toggle" data-sc-act="toggleStaged" aria-expanded="${state.stagedOpen}">
        ${icon(state.stagedOpen ? 'chevron-down' : 'chevron-right')}
        <span>Staged Changes</span>
      </button>
      <div class="sc-sec-acts">
        <button type="button" class="sc-ico-btn" data-sc-act="openAllDiff" data-staged="true" title="Open Changes (Hazırlanan Farkları Aç)" aria-label="Open Changes">${icon('file-diff')}</button>
        <button type="button" class="sc-ico-btn${isStaging ? ' is-loading' : ''}" data-sc-act="unstageAll" title="Unstage All Changes (Tümünü Hazırlıktan Çıkar)" aria-label="Unstage All Changes" ${isBusy ? 'disabled' : ''}>${icon('minus')}</button>
        <span class="sc-count-pill">${staged.length}</span>
      </div>
    </div>
    ${state.stagedOpen ? `<div class="sc-file-list">${renderList(staged, true)}</div>` : ''}
  </div>` : '';

  const changesSection = `<div class="sc-group">
    <div class="sc-sec-bar">
      <button type="button" class="sc-sec-toggle" data-sc-act="toggleChanges" aria-expanded="${state.changesOpen}">
        ${icon(state.changesOpen ? 'chevron-down' : 'chevron-right')}
        <span>Changes</span>
      </button>
      <div class="sc-sec-acts">
        <button type="button" class="sc-ico-btn" data-sc-act="openAllDiff" data-staged="false" title="Open Changes (Tüm Değişiklik Farklarını Aç)" aria-label="Open Changes">${icon('file-diff')}</button>
        <button type="button" class="sc-ico-btn" data-sc-act="discardAll" title="Discard All Changes (Tüm Değişiklikleri Geri Al)" aria-label="Discard All Changes" ${changes.length && !isBusy ? '' : 'disabled'}>${icon('undo-2')}</button>
        <button type="button" class="sc-ico-btn${isStaging ? ' is-loading' : ''}" data-sc-act="stageAll" title="Stage All Changes (Tümünü Hazırla)" aria-label="Stage All Changes" ${changes.length && !isBusy ? '' : 'disabled'}>${icon('plus')}</button>
        <span class="sc-count-pill">${changes.length}</span>
      </div>
    </div>
    ${state.changesOpen ? `<div class="sc-file-list">${changes.length ? renderList(changes, false) : '<div class="sc-empty-hint">Çalışma ağacı temiz · bekleyen değişiklik yok.</div>'}</div>` : ''}
  </div>`;

  const bannerIcon = banner?.tone === 'error'
    ? icon('triangle-alert')
    : banner?.tone === 'success'
      ? icon('circle-check')
      : '<span class="sc-spin-dot" aria-hidden="true"></span>';

  const statusStripHtml = banner
    ? `<div class="sc-status-strip is-${esc(banner.tone || 'working')}" role="status" aria-live="polite">
        <span class="sc-status-ico">${bannerIcon}</span>
        <span class="sc-status-txt">${esc(banner.text)}</span>
        ${banner.tone !== 'working' ? `<button type="button" class="sc-status-close" data-sc-act="dismissStatus" title="Kapat" aria-label="Kapat">${icon('x')}</button>` : ''}
      </div>`
    : '';

  const commitBtnText = isCommitting
    ? (state.busyLabel || 'Commit ediliyor…')
    : `Commit${staged.length ? ` (${staged.length})` : ''}`;

  return `<aside class="panel sc-sidebar-panel${isBusy ? ' is-busy' : ''}">
    <header class="sc-top-head">
      <div class="sc-top-left">
        <span class="sc-top-title">${icon('chevron-down')}<span>Changes</span></span>
        <button type="button" class="sc-branch-chip" data-sc-act="checkoutModal" title="Dal değiştir veya yeni dal oluştur (${esc(branch)})" ${isBusy ? 'disabled' : ''}>
          ${icon('git-branch')}<span>${esc(branch)}</span>
        </button>
      </div>
      <div class="sc-top-acts">
        <button type="button" class="sc-ico-btn${isCommitting ? ' is-spinning' : ''}" data-sc-act="commitPrimary" title="${isCommitting ? esc(state.busyLabel || 'Commit ediliyor…') : 'Commit'}" aria-label="Commit" ${isBusy || !allFiles.length ? 'disabled' : ''}>${isCommitting ? '<span class="sc-spin-dot" aria-hidden="true"></span>' : icon('check')}</button>
        <button type="button" class="sc-ico-btn${isRefreshing ? ' is-spinning' : ''}" data-action="gitRefresh" title="${isRefreshing ? 'Yenileniyor…' : 'Refresh (Yenile)'}" aria-label="Refresh" ${isBusy ? 'disabled' : ''}>${icon('refresh-cw')}</button>
        <div class="sc-menu-anchor">
          <button type="button" class="sc-ico-btn${state.moreMenuOpen ? ' is-active' : ''}" data-sc-act="toggleMoreMenu" title="More Actions..." aria-label="More Actions..." aria-expanded="${state.moreMenuOpen}" ${isBusy ? 'disabled' : ''}>${icon('ellipsis')}</button>
          ${state.moreMenuOpen ? renderMoreActionsMenuHtml(state) : ''}
        </div>
      </div>
      <div class="sc-progress-bar${isBusy ? ' is-active' : ''}" aria-hidden="true"><i></i></div>
    </header>

    <div class="sc-commit-area">
      <div class="sc-input-wrap${isGenerating ? ' is-generating' : ''}${state.inputFlash ? ' is-generated' : ''}">
        <input id="scCommitInput" type="text" name="message" value="${esc(state.commitDraft || '')}" placeholder="${isGenerating ? 'Commit mesajı üretiliyor…' : `Message (Ctrl+Enter to commit on &quot;${esc(branch)}&quot;)`}" autocomplete="off" ${isCommitting || isGenerating ? 'disabled' : ''}>
        <button type="button" class="sc-generate-btn${isGenerating ? ' is-loading' : ''}" data-sc-act="generateMsg" title="${allFiles.length ? 'Değişen dosyalardan otomatik commit mesajı üret' : 'Mesaj üretmek için değişen dosya yok'}" ${isBusy || !allFiles.length ? 'disabled' : ''}>
          <span>${isGenerating ? 'Üretiliyor…' : 'Generate'}</span>${isGenerating ? '<span class="sc-spin-dot is-light" aria-hidden="true"></span>' : icon('sparkles')}
        </button>
      </div>
      <div class="sc-split-commit">
        <button type="button" class="sc-commit-main${isCommitting ? ' is-loading' : ''}" data-sc-act="commitPrimary" ${allFiles.length && !isBusy ? '' : 'disabled'}>
          ${isCommitting ? '<span class="sc-spin-dot is-light" aria-hidden="true"></span>' : icon('check')}<span>${esc(commitBtnText)}</span>
        </button>
        <div class="sc-menu-anchor">
          <button type="button" class="sc-commit-drop${state.commitMenuOpen ? ' is-active' : ''}" data-sc-act="toggleCommitMenu" title="More Actions..." aria-label="More Actions..." aria-expanded="${state.commitMenuOpen}" ${isBusy ? 'disabled' : ''}>
            ${icon('chevron-down')}
          </button>
          ${state.commitMenuOpen ? renderCommitDropdownHtml() : ''}
        </div>
      </div>
      ${statusStripHtml}
    </div>

    <div class="sc-changes-scroll">
      ${stagedSection}
      ${changesSection}
    </div>

    ${renderGraphSectionHtml(repoInfo, state)}
  </aside>`;
}

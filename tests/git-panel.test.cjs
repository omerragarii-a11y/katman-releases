const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const loadGitPanel = () => import(pathToFileURL(path.resolve(__dirname, '../ui/git-panel.js')).href);

test('Source Control paneli Changes, Generate, bölünmüş Commit açılır menüsü, Discard/Stage/Open ve Graph bileşenlerini çizer', async () => {
  const { renderSourceControlSidebarHtml, renderMoreActionsMenuHtml, renderCommitDropdownHtml, statusLetterOf, splitFilePath } = await loadGitPanel();

  assert.deepEqual(statusLetterOf('??'), { letter: 'U', cls: 'is-untracked', title: 'Untracked (Takipsiz yeni dosya)' });
  assert.deepEqual(statusLetterOf(' M'), { letter: 'M', cls: 'is-modified', title: 'Modified (Değiştirildi)' });
  assert.deepEqual(statusLetterOf('D '), { letter: 'D', cls: 'is-deleted', title: 'Deleted (Silindi)' });
  assert.deepEqual(splitFilePath('ui/fonts/syne-latin.woff2'), { base: 'syne-latin.woff2', dir: 'ui\\fonts' });

  const repoInfo = {
    branch: 'master',
    files: [
      { code: ' M', name: 'engine.cjs' },
      { code: '??', name: 'ui/git-panel.js' },
      { code: 'M ', name: 'main.cjs' }
    ],
    graph: [
      { fullHash: 'abcdef123456', hash: 'abcdef1', author: 'Ömer Ağarı', date: '2026-11-23', refs: ['master'], subject: 'versiyon 1.5', isHead: true },
      { fullHash: '123456abcdef', hash: '123456a', author: 'Ömer Ağarı', date: '2026-11-22', refs: [], subject: 'yedek 1', isHead: false }
    ]
  };

  const html = renderSourceControlSidebarHtml(repoInfo, {
    state: {
      viewMode: 'list',
      sortBy: 'path',
      changesOpen: true,
      stagedOpen: true,
      graphOpen: true,
      graphAuto: true,
      moreMenuOpen: true,
      commitMenuOpen: true,
      selectedCommit: '',
      commitDraft: ''
    }
  });

  // Üst bar, Generate, bölünmüş Commit ve açılır menü
  assert.match(html, /Generate/);
  assert.match(html, /data-sc-act="generateMsg"/);
  assert.match(html, /data-sc-act="commitPrimary"/);
  assert.match(html, /data-sc-act="toggleCommitMenu"/);
  assert.match(html, /data-sc-act="toggleMoreMenu"/);

  // Changes ve Staged Changes üst aksiyonları (Open Changes, Discard All, Stage All, Unstage All)
  assert.match(html, /data-sc-act="openAllDiff"/);
  assert.match(html, /data-sc-act="discardAll"/);
  assert.match(html, /data-sc-act="stageAll"/);
  assert.match(html, /data-sc-act="unstageAll"/);
  assert.match(html, /data-sc-act="discardFile"/);
  assert.match(html, /data-sc-act="openFile"/);

  // More Actions menüsü alt başlıkları
  const moreHtml = renderMoreActionsMenuHtml();
  for (const label of ['View as Tree', 'View &amp; Sort', 'Pull', 'Push', 'Clone', 'Checkout to...', 'Fetch', 'Commit', 'Changes', 'Pull, Push', 'Branch', 'Remote', 'Stash', 'Tags', 'Show Git Output']) {
    assert.ok(moreHtml.includes(label), 'More Actions menüsünde ' + label + ' bulunmalı');
  }

  // Commit dropdown
  const commitDrop = renderCommitDropdownHtml();
  assert.match(commitDrop, /Commit \(Amend\)/);
  assert.match(commitDrop, /Commit &amp; Push/);
  assert.match(commitDrop, /Commit &amp; Sync/);

  // Alt Graph alanı
  assert.match(html, /versiyon 1\.5/);
  assert.match(html, /Ömer Ağarı/);
  assert.match(html, /sc-graph-ref is-current/);
  assert.match(html, /master/);

  // Canlı busy durumları: Commit ediliyor, Mesaj üretiliyor, üst ilerleme çubuğu ve durum şeridi
  const commitBusyHtml = renderSourceControlSidebarHtml(repoInfo, {
    state: {
      viewMode: 'list', sortBy: 'path', changesOpen: true, stagedOpen: true, graphOpen: true, graphAuto: true,
      moreMenuOpen: false, commitMenuOpen: false, selectedCommit: '', commitDraft: 'feat: test',
      busyKind: 'commit', busyLabel: 'Commit ediliyor…',
      statusBanner: { tone: 'working', text: 'Commit ediliyor…' },
      inputFlash: false
    }
  });
  assert.match(commitBusyHtml, /sc-progress-bar is-active/);
  assert.match(commitBusyHtml, /Commit ediliyor…/);
  assert.match(commitBusyHtml, /sc-status-strip is-working/);

  const genBusyHtml = renderSourceControlSidebarHtml(repoInfo, {
    state: {
      viewMode: 'list', sortBy: 'path', changesOpen: true, stagedOpen: true, graphOpen: true, graphAuto: true,
      moreMenuOpen: false, commitMenuOpen: false, selectedCommit: '', commitDraft: '',
      busyKind: 'generate', busyLabel: 'Commit mesajı üretiliyor…',
      statusBanner: { tone: 'working', text: 'Commit mesajı üretiliyor…' },
      inputFlash: true
    }
  });
  assert.match(genBusyHtml, /Üretiliyor…/);
  assert.match(genBusyHtml, /sc-input-wrap is-generating is-generated/);
});

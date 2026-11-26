// Git işlemleri: main.cjs action() içinden taşınan işlemler.
// K, main.cjs'in canlı bağlamıdır (getter/setter); s = office.s, p = işlem verisi, op = işlem adı.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const termDir = require('../term-dir.cjs');

function create(K) {
  const ops = {
    git: async (p, s, op) => {
      return K.repo();
    },
    termGitSummary: async (p, s, op) => {
      {
      const gitDir = p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root();
      try {
        const [branch, rawStatus, rawBranches, diff] = await Promise.all([
          K.git(['branch', '--show-current'], { cwd: gitDir }).catch(() => ''),
          K.git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: gitDir, encoding: 'buffer' }).catch(() => Buffer.alloc(0)),
          K.git(['branch', '--format=%(refname:short)'], { cwd: gitDir }).catch(() => ''),
          K.deliveryDiff(gitDir).catch(() => null)
        ]);
        const statusList = K.parseStatus(rawStatus);
        const statusMap = new Map(statusList.map(f => [f.name, f.code]));
        const diffMap = new Map((diff?.files || []).map(f => [f.name, f]));
        const allPaths = [...new Set([...statusList.map(f => f.name), ...(diff?.files || []).map(f => f.name)])];
        const changedFiles = allPaths.slice(0, 200).map(pName => {
          const code = statusMap.get(pName) || ' M';
          const d = diffMap.get(pName);
          const status = code === '??' ? 'A' : (code[0] !== ' ' ? code[0] : code[1]) || 'M';
          return { path: pName, status, added: d?.add || 0, removed: d?.del || 0, binary: !!d?.binary };
        });
        const branches = String(rawBranches || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean);
        return {
          isRepo: true,
          branch: branch || 'HEAD',
          branches,
          filesCount: Math.max(statusList.length, diff?.count || 0),
          added: diff?.add || 0,
          removed: diff?.del || 0,
          changedFiles
        };
      } catch (e) {
        return { isRepo: false, branch: '', branches: [], filesCount: 0, added: 0, removed: 0, changedFiles: [] };
      }
    }
    },
    gitCheckout: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const target = K.required(p.branch, 120);
      if (target.startsWith('-') || /\s|\.\./.test(target)) throw Error('Geçersiz dal adı.');
      const rawBranches = await K.git(['branch', '--format=%(refname:short)'], { cwd: gitDir });
      const branches = String(rawBranches || '').split(/\r?\n/).map(b => b.trim()).filter(Boolean);
      if (!branches.includes(target)) throw Error('Yerel dal bulunamadı.');
      await K.git(['checkout', target], { cwd: gitDir });
      return { ok: true, branch: target };
    }
    },
    initGit: async (p, s, op) => {
      await K.git(['init']); return K.repo();
    },
    diff: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const selected = K.required(p.name, 4096);
      if (p?.code === '??') {
        const targetFile = K.insideDir(gitDir, selected);
        return K.preview(targetFile).text || 'Görsel veya ikili dosya.';
      }
      const args = ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-color', ...(p.staged ? ['--cached'] : []), '--', selected];
      return await K.git(args, { cwd: gitDir }) || 'Görüntülenecek fark yok.';
    }
    },
    gitDiffAll: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const args = ['diff', '--no-ext-diff', '--no-color', ...(p?.staged ? ['--cached'] : [])];
      return await K.git(args, { cwd: gitDir }) || 'Görüntülenecek fark yok.';
    }
    },
    gitCommitDetail: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const hash = K.required(p?.hash, 80);
      if (!/^[0-9a-f]{4,40}$/i.test(hash)) throw Error('Geçersiz commit kimliği.');
      return await K.git(['show', '--stat', '--patch', '--no-color', hash], { cwd: gitDir }) || 'Commit detayı bulunamadı.';
    }
    },
    gitOutput: async (p, s, op) => {
      return K.gitOutputLog;
    },
    stageAll: async (p, s, op) => {
      { const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root()); await K.git(['add', '-A', '--', '.'], { cwd: gitDir }); return K.repo(gitDir) }
    },
    gitUnstageAll: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      let head = true;
      try { await K.git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false }
      await K.git(head ? ['restore', '--staged', '.'] : ['rm', '-r', '--cached', '.'], { cwd: gitDir });
      return K.repo(gitDir);
    }
    },
    gitDiscard: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const f = K.required(p?.name, 4096);
      const rawStatus = await K.git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', f], { cwd: gitDir, encoding: 'buffer' }).catch(() => Buffer.alloc(0));
      const entry = K.parseStatus(rawStatus)[0];
      if (entry?.code === '??') {
        const targetPath = K.insideDir(gitDir, f);
        fs.rmSync(targetPath, { recursive: true, force: true });
      } else {
        let head = true;
        try { await K.git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false }
        if (head) await K.git(['--literal-pathspecs', 'checkout', 'HEAD', '--', f], { cwd: gitDir });
        else await K.git(['--literal-pathspecs', 'checkout', '--', f], { cwd: gitDir });
      }
      return K.repo(gitDir);
    }
    },
    gitDiscardAll: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      let head = true;
      try { await K.git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false }
      if (head) await K.git(['reset', '--hard', 'HEAD'], { cwd: gitDir }).catch(async () => { await K.git(['checkout', '--', '.'], { cwd: gitDir }) });
      else await K.git(['checkout', '--', '.'], { cwd: gitDir }).catch(() => { });
      if (p?.includeUntracked !== false) await K.git(['clean', '-fd'], { cwd: gitDir }).catch(() => { });
      return K.repo(gitDir);
    }
    },
    gitGenerateMessage: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const info = await K.repo(gitDir);
      const files = info.files || [];
      if (!files.length) throw Error('Commit mesajı üretmek için değişen dosya yok.');
      const staged = files.filter(f => ![' ', '?', '!'].includes(f.code[0]));
      const targetList = staged.length ? staged : files;
      const added = targetList.filter(f => f.code === '??' || f.code.includes('A'));
      const deleted = targetList.filter(f => f.code.includes('D'));
      const modified = targetList.filter(f => !added.includes(f) && !deleted.includes(f));
      const dirs = [...new Set(targetList.map(f => {
        const parts = f.name.replace(/\\/g, '/').split('/');
        return parts.length > 1 ? parts[0] : 'core';
      }))];
      const scope = dirs.length === 1 && dirs[0] !== 'core' ? `(${dirs[0]})` : (targetList.every(f => /^tests?[\\/]/i.test(f.name) || /\.test\./i.test(f.name)) ? '(test)' : targetList.every(f => /^ui[\\/]/i.test(f.name)) ? '(ui)' : '');
      const type = added.length && !modified.length && !deleted.length ? 'feat' : (targetList.every(f => /\.test\./i.test(f.name)) ? 'test' : (targetList.every(f => /\.(md|txt)$/i.test(f.name)) ? 'docs' : (added.length > modified.length ? 'feat' : 'chore')));
      const shortNames = targetList.slice(0, 3).map(f => f.name.replace(/\\/g, '/').split('/').pop());
      const tail = targetList.length > 3 ? ` ve +${targetList.length - 3} dosya` : '';
      const verb = added.length && !modified.length ? 'ekle' : deleted.length && !modified.length && !added.length ? 'kaldır' : 'güncelle';
      return { message: `${type}${scope}: ${shortNames.join(', ')}${tail} ${verb}` };
    }
    },
    gitAction: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const kind = K.required(p?.kind, 60);
      const noPromptEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
      const ensureIdentity = async () => {
        let id = await K.gitIdentity(gitDir);
        if (id.missing && id.githubConnected && id.githubName && id.githubEmail) {
          await K.setGitIdentity(gitDir, { name: id.githubName, email: id.githubEmail, global: true });
          id = await K.gitIdentity(gitDir);
        }
        if (id.missing) throw Error('GIT_IDENTITY_MISSING: Commit oluşturmak için Git kullanıcı adı ve e-posta gerekli.');
      };
      const ensureStagedIfNeeded = async (autoStage = false) => {
        const raw = await K.git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: gitDir, encoding: 'buffer' });
        const list = K.parseStatus(raw);
        const stg = list.filter(f => ![' ', '?', '!'].includes(f.code[0]));
        if (!stg.length && (autoStage || list.length)) await K.git(['add', '-A', '--', '.'], { cwd: gitDir });
      };
      if (kind === 'commitAll') {
        await ensureIdentity();
        await K.git(['add', '-A', '--', '.'], { cwd: gitDir });
        await K.git(['commit', '-m', K.required(p?.message, 4000)], { cwd: gitDir, timeout: 90000 });
      } else if (kind === 'commitAmend') {
        await ensureIdentity();
        await ensureStagedIfNeeded(false);
        const msg = K.str(p?.message, 4000);
        await K.git(msg ? ['commit', '--amend', '-m', msg] : ['commit', '--amend', '--no-edit'], { cwd: gitDir, timeout: 90000 });
      } else if (kind === 'commitAndPush' || kind === 'commitAndSync') {
        await ensureIdentity();
        await ensureStagedIfNeeded(true);
        await K.git(['commit', '-m', K.required(p?.message, 4000)], { cwd: gitDir, timeout: 90000 });
        if (kind === 'commitAndSync') await K.git(['pull', '--rebase'], { cwd: gitDir, timeout: 90000, env: noPromptEnv }).catch(() => { });
        const br = (await K.git(['branch', '--show-current'], { cwd: gitDir }).catch(() => '')).trim() || 'HEAD';
        await K.git(['push', '-u', 'origin', br], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'undoLastCommit') {
        await K.git(['reset', '--soft', 'HEAD~1'], { cwd: gitDir });
      } else if (kind === 'fetch') {
        await K.git(['fetch', '--all', '--prune'], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'pull') {
        await K.git(['pull', '--ff-only'], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'pullRebase') {
        await K.git(['pull', '--rebase'], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'push' || kind === 'pushForce') {
        const br = (await K.git(['branch', '--show-current'], { cwd: gitDir }).catch(() => '')).trim() || 'HEAD';
        const args = kind === 'pushForce' ? ['push', '--force-with-lease', '-u', 'origin', br] : ['push', '-u', 'origin', br];
        await K.git(args, { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'sync') {
        const br = (await K.git(['branch', '--show-current'], { cwd: gitDir }).catch(() => '')).trim() || 'HEAD';
        await K.git(['pull', '--rebase'], { cwd: gitDir, timeout: 90000, env: noPromptEnv }).catch(() => { });
        await K.git(['push', '-u', 'origin', br], { cwd: gitDir, timeout: 90000, env: noPromptEnv });
      } else if (kind === 'createBranch') {
        const name = K.required(p?.name, 120);
        if (name.startsWith('-') || /\s|\.\./.test(name)) throw Error('Geçersiz dal adı.');
        await K.git(['checkout', '-b', name], { cwd: gitDir });
      } else if (kind === 'renameBranch') {
        const name = K.required(p?.name, 120);
        if (name.startsWith('-') || /\s|\.\./.test(name)) throw Error('Geçersiz dal adı.');
        await K.git(['branch', '-m', name], { cwd: gitDir });
      } else if (kind === 'deleteBranch') {
        const name = K.required(p?.name, 120);
        await K.git(['branch', p?.force ? '-D' : '-d', name], { cwd: gitDir });
      } else if (kind === 'mergeBranch') {
        const name = K.required(p?.name, 120);
        await K.git(['merge', name], { cwd: gitDir });
      } else if (kind === 'addRemote') {
        const name = K.required(p?.name, 80), url = K.required(p?.url, 500);
        await K.git(['remote', 'add', name, url], { cwd: gitDir });
      } else if (kind === 'removeRemote') {
        const name = K.required(p?.name, 80);
        await K.git(['remote', 'remove', name], { cwd: gitDir });
      } else if (kind === 'stashPush' || kind === 'stashPushUntracked') {
        const msg = K.str(p?.message, 240);
        const args = ['stash', 'push', ...(kind === 'stashPushUntracked' ? ['-u'] : []), ...(msg ? ['-m', msg] : [])];
        await K.git(args, { cwd: gitDir });
      } else if (kind === 'stashPop') {
        await K.git(['stash', 'pop'], { cwd: gitDir });
      } else if (kind === 'stashApply') {
        await K.git(['stash', 'apply'], { cwd: gitDir });
      } else if (kind === 'createTag') {
        const name = K.required(p?.name, 120), msg = K.str(p?.message, 400);
        if (name.startsWith('-') || /\s/.test(name)) throw Error('Geçersiz etiket adı.');
        await K.git(msg ? ['tag', '-a', name, '-m', msg] : ['tag', name], { cwd: gitDir });
      } else if (kind === 'deleteTag') {
        const name = K.required(p?.name, 120);
        await K.git(['tag', '-d', name], { cwd: gitDir });
      } else if (kind === 'clone') {
        const url = K.required(p?.url, 600), sub = K.str(p?.folder, 200);
        const args = ['clone', url, ...(sub ? [sub] : [])];
        await K.git(args, { cwd: gitDir, timeout: 180000, env: noPromptEnv });
      } else {
        throw Error('Bilinmeyen Git işlemi: ' + kind);
      }
      return K.repo(gitDir);
    }
    },
    gitPull: async (p, s, op) => {
      { const gitDir = await K.gitRootOf(K.root()); await K.git(['pull', '--ff-only'], { cwd: gitDir, timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); return K.repo(gitDir) }
    },
    stage: async (p, s, op) => {
      { const gitDir = await K.gitRootOf(K.root()); await K.git(['--literal-pathspecs', 'add', '--', K.required(p.name, 4096)], { cwd: gitDir }); return K.repo(gitDir) }
    },
    unstage: async (p, s, op) => {
      { const gitDir = await K.gitRootOf(K.root()); const f = K.required(p.name, 4096); let head = true; try { await K.git(['rev-parse', '--verify', 'HEAD'], { cwd: gitDir }) } catch { head = false } await K.git(head ? ['--literal-pathspecs', 'restore', '--staged', '--', f] : ['--literal-pathspecs', 'rm', '--cached', '--', f], { cwd: gitDir }); return K.repo(gitDir) }
    },
    gitIdentity: async (p, s, op) => {
      { const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root()); return K.gitIdentity(gitDir) }
    },
    gitSetIdentity: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      await K.setGitIdentity(gitDir, { name: p.name, email: p.email, global: p.global !== false });
      return K.repo(gitDir);
    }
    },
    commit: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const msg = K.required(p.message, 4000);
      let id = await K.gitIdentity(gitDir);
      if (id.missing && p.authorName && p.authorEmail) {
        await K.setGitIdentity(gitDir, { name: p.authorName, email: p.authorEmail, global: p.global !== false });
        id = await K.gitIdentity(gitDir);
      }
      if (id.missing && id.githubConnected && id.githubName && id.githubEmail) {
        await K.setGitIdentity(gitDir, { name: id.githubName, email: id.githubEmail, global: true });
        id = await K.gitIdentity(gitDir);
      }
      if (id.missing) throw Error('GIT_IDENTITY_MISSING: Commit oluşturmak için Git kullanıcı adı ve e-posta (veya bağlı GitHub hesabı) gerekli.');
      const raw = await K.git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: gitDir, encoding: 'buffer' });
      const list = K.parseStatus(raw);
      const stg = list.filter(f => ![' ', '?', '!'].includes(f.code[0]));
      if (!stg.length && list.length && p?.autoStage !== false) {
        await K.git(['add', '-A', '--', '.'], { cwd: gitDir });
      }
      await K.git(['commit', '-m', msg], { cwd: gitDir, timeout: 90000 });
      return K.repo(gitDir);
    }
    },
    gitDeleteCommits: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      const keepChanges = p?.keepChanges !== false;
      const revRaw = await K.git(['rev-list', 'HEAD'], { cwd: gitDir }).catch(() => '');
      const revList = String(revRaw).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      if (!revList.length) throw Error('Silinecek commit bulunamadı.');
      const targetSet = new Set();
      if (p?.all) {
        for (const h of revList) targetSet.add(h);
      } else {
        const rawHashes = (Array.isArray(p?.hashes) ? p.hashes : [p?.hash]).filter(x => typeof x === 'string' && /^[0-9a-f]{4,40}$/i.test(x.trim()));
        if (!rawHashes.length) throw Error('Silinecek commit seçilmedi.');
        for (const h of rawHashes) {
          const full = (await K.git(['rev-parse', '--verify', h.trim() + '^{commit}'], { cwd: gitDir })).trim();
          if (revList.includes(full)) targetSet.add(full);
        }
        if (!targetSet.size) throw Error('Seçilen commit mevcut dalda bulunamadı.');
      }
      // 1) Tüm commit'ler siliniyorsa dal referansını güvenle kaldır (dosyalar korunur)
      if (targetSet.size >= revList.length) {
        const ref = await K.git(['symbolic-ref', 'HEAD'], { cwd: gitDir }).catch(() => '');
        if (ref) await K.git(['update-ref', '-d', ref.trim()], { cwd: gitDir });
        else await K.git(['update-ref', '-d', 'HEAD'], { cwd: gitDir });
        if (!keepChanges) await K.git(['reset', '--hard'], { cwd: gitDir }).catch(() => { });
        return K.repo(gitDir);
      }
      // 2) Seçilenler HEAD'den başlayarak ardışık en güncel commit'lerse doğrudan reset
      let prefixLen = 0;
      while (prefixLen < revList.length && targetSet.has(revList[prefixLen])) prefixLen++;
      if (prefixLen === targetSet.size) {
        await K.git(['reset', keepChanges ? '--soft' : '--hard', revList[prefixLen]], { cwd: gitDir });
        return K.repo(gitDir);
      }
      // 3) Ortadaki veya dağınık commit'leri kaldırmak için etkileşimsiz rebase drop
      const dirty = Boolean((await K.git(['status', '--porcelain'], { cwd: gitDir })).trim());
      let stashed = false;
      if (dirty) {
        await K.git(['stash', 'push', '-u', '-m', 'katman-delete-commits'], { cwd: gitDir });
        stashed = true;
      }
      const indices = revList.map((h, i) => targetSet.has(h) ? i : -1).filter(i => i >= 0);
      const oldestIdx = Math.max(...indices);
      const baseArg = oldestIdx === revList.length - 1 ? '--root' : revList[oldestIdx + 1];
      const editorScript = path.join(os.tmpdir(), `katman-git-drop-${randomUUID()}.cjs`);
      const dropArr = [...targetSet].map(h => h.toLowerCase());
      fs.writeFileSync(editorScript, `const fs=require('fs');const drops=${JSON.stringify(dropArr)};const f=process.argv[2];const out=fs.readFileSync(f,'utf8').split(/\\r?\\n/).filter(l=>{const m=/^(?:pick|p|reword|r|edit|e|squash|s|fixup|f)\\s+([0-9a-f]{4,40})\\b/i.exec(l.trim());if(!m)return true;const h=m[1].toLowerCase();return !drops.some(d=>d.startsWith(h)||h.startsWith(d));}).join('\\n')+'\\n';fs.writeFileSync(f,out,'utf8');`, 'utf8');
      try {
        await K.git(['rebase', '-i', baseArg], {
          cwd: gitDir,
          timeout: 90000,
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: '1',
            GIT_TERMINAL_PROMPT: '0',
            GIT_SEQUENCE_EDITOR: `"${process.execPath.replace(/\\/g, '/')}" "${editorScript.replace(/\\/g, '/')}"`
          }
        });
      } catch (err) {
        await K.git(['rebase', '--abort'], { cwd: gitDir }).catch(() => { });
        if (stashed) await K.git(['stash', 'pop'], { cwd: gitDir }).catch(() => { });
        throw Error('Seçilen commit daha yeni commit’lerle çakıştığı için işlem geri alındı. Önce üstteki commit’leri silmeyi dene.');
      } finally {
        fs.rmSync(editorScript, { force: true });
      }
      if (stashed) await K.git(['stash', 'pop'], { cwd: gitDir }).catch(() => { });
      return K.repo(gitDir);
    }
    },
    gitDeleteStashes: async (p, s, op) => {
      {
      const gitDir = await K.gitRootOf(p?.cwd ? termDir.resolveDir(p.cwd, K.root()) : K.root());
      if (p?.all) {
        await K.git(['stash', 'clear'], { cwd: gitDir });
        return K.repo(gitDir);
      }
      const refs = (Array.isArray(p?.refs) ? p.refs : [p?.ref])
        .filter(x => typeof x === 'string' && /^stash@\{\d+\}$/.test(x.trim()))
        .map(x => ({ ref: x.trim(), idx: Number(/\{(\d+)\}/.exec(x)[1]) }))
        .sort((a, b) => b.idx - a.idx);
      if (!refs.length) throw Error('Silinecek zula seçilmedi.');
      for (const item of refs) await K.git(['stash', 'drop', item.ref], { cwd: gitDir });
      return K.repo(gitDir);
    }
    },
  };
  return ops;
}

module.exports = { create };

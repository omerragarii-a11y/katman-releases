const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { WorkspaceGuard } = require('../workspace-guard.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');
const worktree = require('../worktree.cjs');

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function makeGitRepo(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  git(dir, ['init']);
  git(dir, ['config', 'user.name', 'Katman Test']);
  git(dir, ['config', 'user.email', 'test@katman.local']);
  fs.writeFileSync(path.join(dir, 'shared.txt'), 'baslangic\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a0\n');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b0\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', 'ilk commit']);
  return dir;
}

// Koordinatörlü gerçek giriş noktaları: NormalChatManager + Office + ortak drainQueue (main.cjs ile aynı kurallar).
function createHarness(root, { ncRunner, officeRunner, strictLock = false }) {
  const s = fresh(root);
  s.normalChats = [];
  const solo = {
    id: 'solo-agent',
    name: 'Deniz',
    role: s.roles[1].id,
    engine: 'claude',
    floor: 1,
    color: '#6ec1e4',
    look: 0,
    enabled: true,
    write: true,
    model: '',
    effort: '',
    fast: '',
    disabled: []
  };
  s.agents.push(solo);

  const guard = new WorkspaceGuard({ strictLock });
  const office = new Office(s, () => {}, officeRunner);
  office.workspaceGuard = guard;

  const taskDonePromises = new Map();
  let drain;

  const nc = new NormalChatManager(() => s, () => {}, ncRunner, {
    workspaceGuard: guard,
    onDrainAll: () => drain()
  });

  function startTask(task, target, opts) {
    const p = office.start(task, target, opts).finally(() => drain());
    taskDonePromises.set(task.id, p);
    return p;
  }

  function submitTask(task, target) {
    s.tasks.push(task);
    const blocker = office.workdirBlocker(task, target);
    if (office.isBusy(task, target) || blocker) {
      task.queued = Date.now() + s.tasks.length;
      if (blocker) task.waitInfo = blocker;
      return { queued: true, blocker };
    }
    const done = startTask(task, target);
    return { queued: false, done };
  }

  drain = () => {
    const candidates = [];
    for (const t of s.tasks) if (t.queued) candidates.push({ kind: 'task', time: t.queued, task: t });
    for (const c of s.normalChats) if (!nc.isRunning(c.id) && c.queue?.length) candidates.push({ kind: 'normal', time: c.queue[0].time, chat: c });
    candidates.sort((a, b) => a.time - b.time);
    for (const item of candidates) {
      if (item.kind === 'task') {
        const t = item.task;
        if (office.runs.has(t.id)) { delete t.queued; delete t.waitInfo; continue }
        if (office.isBusy(t, t.target)) continue;
        const b = office.workdirBlocker(t, t.target);
        if (b) { t.waitInfo = b; continue }
        delete t.queued; delete t.waitInfo;
        startTask(t, t.target);
      } else {
        nc.drainQueue(item.chat);
      }
    }
  };

  async function waitIdle() {
    for (let i = 0; i < 400; i++) {
      const anyTaskQueued = s.tasks.some(t => t.queued);
      const anyNcQueued = s.normalChats.some(c => c.queue?.length);
      if (!office.runs.size && !nc.isBusy() && !anyTaskQueued && !anyNcQueued) break;
      await new Promise(r => setTimeout(r, 15));
    }
    await Promise.allSettled([...taskDonePromises.values()]);
  }

  return { s, solo, team: s.teams[0], guard, office, nc, submitTask, startTask, drain, waitIdle };
}

test('1. Bağımsız işler: salt okunur ve yalıtılmış çalışma ağaçlarında üç mod gerçek eşzamanlı ilerler', async () => {
  const root = makeGitRepo('katman-conc-indep-');
  try {
    let activeNow = 0, maxConcurrent = 0;
    const arrived = [];
    let releaseBarrier;
    const barrier = new Promise(r => { releaseBarrier = r; });

    const enter = async (label, fn) => {
      activeNow++;
      if (activeNow > maxConcurrent) maxConcurrent = activeNow;
      arrived.push(label);
      if (arrived.length >= 3) releaseBarrier();
      await barrier;
      try { return await fn(); }
      finally { activeNow--; }
    };

    const h = createHarness(root, {
      ncRunner: async (spec, prompt, cwd, sig, onAct) => enter('normal', async () => {
        fs.writeFileSync(path.join(cwd, 'a.txt'), 'normal-degisikligi\n');
        onAct('Edit · ' + path.join(cwd, 'a.txt') + ' (+1 -1)');
        return { text: 'Normal rapor tamamlandı' };
      }),
      officeRunner: async (agent, prompt, cwd, sig, onAct) => {
        if (agent.id === h.solo.id) {
          return enter('solo', async () => {
            // Salt okunur plan/inceleme: ana klasörde okuma yapar
            const content = fs.readFileSync(path.join(cwd, 'shared.txt'), 'utf8');
            onAct('Read · shared.txt');
            return { text: 'Bireysel salt okunur rapor: ' + content.trim() };
          });
        }
        // Ekip modu (yalıtılmış worktree içinde)
        if (agent.id === h.team.lead && /Create a small executable plan/i.test(prompt)) {
          return { text: JSON.stringify({ plan: 'Ekip planı', jobs: [{ id: 'j1', agent: h.s.agents[1].id, task: 'b.txt yaz', after: [] }] }) };
        }
        if (agent.id === h.team.lead) {
          return { text: JSON.stringify({ approved: true, report: 'Ekip raporu tamamlandı', decisions: [], lessons: [] }) };
        }
        return enter('team', async () => {
          fs.writeFileSync(path.join(cwd, 'b.txt'), 'ekip-degisikligi\n');
          onAct('Edit · ' + path.join(cwd, 'b.txt') + ' (+1 -1)');
          return { text: 'Üye b.txt yazdı' };
        });
      }
    });

    // Normal sohbet: ana klasörde yazıyor
    const chat = h.nc.create({ engine: 'claude', cliMode: 'write' });
    // Ekip oturumu: ayrı Git çalışma ağacında yalıtılmış
    const teamSession = { id: 'team-s1', target: h.team.id, name: 'Ekip yalıtımlı', worktree: worktree.create(root, 'team-s1') };
    h.s.sessions.push(teamSession);

    const ncRes = h.nc.send({ id: chat.id, text: 'a.txt güncelle' });
    assert.equal(ncRes.queued, false);

    // Bireysel ajan: gerçekten salt okunur (plan: true) -> ana klasörde normal sohbetle eşzamanlı koşar
    const soloTask = { id: 't-solo-ro', title: 'Salt okunur inceleme', description: 'shared.txt oku', target: h.solo.id, session: '', plan: true, files: [] };
    const soloRes = h.submitTask(soloTask, h.solo.id);
    assert.equal(soloRes.queued, false);

    // Ekip modu: ayrı worktree -> eşzamanlı koşar
    const teamTask = { id: 't-team-wt', title: 'Ekip b.txt işi', description: 'b.txt düzenle', target: h.team.id, session: 'team-s1', files: [] };
    const teamRes = h.submitTask(teamTask, h.team.id);
    assert.equal(teamRes.queued, false);

    await h.waitIdle();

    assert.equal(maxConcurrent, 3, 'Üç mod gerçek eşzamanlı çalışmalı');
    assert.equal(chat.messages.at(-1).text, 'Normal rapor tamamlandı');
    assert.deepEqual(chat.messages.at(-1).edited, ['a.txt']);
    assert.match(h.s.reports.find(r => r.task === soloTask.id).text, /Bireysel salt okunur rapor: baslangic/);
    assert.equal(h.s.reports.find(r => r.task === teamTask.id).text, 'Ekip raporu tamamlandı');
    assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'normal-degisikligi\n');
    assert.equal(fs.readFileSync(path.join(teamSession.worktree.path, 'b.txt'), 'utf8'), 'ekip-degisikligi\n');
    assert.equal(fs.readFileSync(path.join(root, 'b.txt'), 'utf8'), 'b0\n');
    worktree.remove(root, teamSession.worktree);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('2a. Aynı dosyaya yazma (ortak klasör): Normal+Bireysel, Normal+Ekip ve Bireysel+Ekip sıralanır ve hiçbir değişiklik kaybolmaz', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-conc-serial-'));
  try {
    const file = path.join(root, 'shared.txt');
    fs.writeFileSync(file, '0\n');

    let concurrentWriters = 0, maxWriters = 0;
    const order = [];
    let releaseFirst;
    const firstGate = new Promise(r => { releaseFirst = r; });
    let firstEntered;
    const firstStarted = new Promise(r => { firstEntered = r; });

    const append = async (tag, cwd, waitGate) => {
      concurrentWriters++;
      if (concurrentWriters > maxWriters) maxWriters = concurrentWriters;
      order.push('start:' + tag);
      const before = fs.readFileSync(path.join(cwd, 'shared.txt'), 'utf8');
      if (waitGate) { firstEntered(); await firstGate; }
      fs.writeFileSync(path.join(cwd, 'shared.txt'), before + tag + '\n');
      order.push('end:' + tag);
      concurrentWriters--;
    };

    const h = createHarness(root, {
      strictLock: true,
      ncRunner: async (spec, prompt, cwd, sig, onAct) => {
        await append('normal', cwd, true);
        onAct('Edit · shared.txt (+1 -0)');
        return { text: 'Normal bitti' };
      },
      officeRunner: async (agent, prompt, cwd, sig, onAct) => {
        if (agent.id === h.solo.id) {
          await append('solo', cwd, false);
          onAct('Edit · shared.txt (+1 -0)');
          return { text: 'Bireysel bitti' };
        }
        if (agent.id === h.team.lead && /Create a small executable plan/i.test(prompt)) {
          return { text: JSON.stringify({ plan: 'P', jobs: [{ id: 'j1', agent: h.s.agents[1].id, task: 'Yaz', after: [] }] }) };
        }
        if (agent.id === h.team.lead) {
          return { text: JSON.stringify({ approved: true, report: 'Ekip bitti', decisions: [], lessons: [] }) };
        }
        await append('team', cwd, false);
        onAct('Edit · shared.txt (+1 -0)');
        return { text: 'Üye bitti' };
      }
    });

    const chat = h.nc.create({ engine: 'claude', cliMode: 'write' });
    const r1 = h.nc.send({ id: chat.id, text: 'Ortak dosyaya yaz' });
    assert.equal(r1.queued, false);
    await firstStarted;

    // İlk yazan aktifken Bireysel ve Ekip de aynı klasörde yazmak istiyor -> sıraya alınmalı!
    const soloTask = { id: 't-solo-w', title: 'Bireysel yaz', description: 'Ortak dosyaya yaz', target: h.solo.id, session: '', files: [] };
    const r2 = h.submitTask(soloTask, h.solo.id);
    assert.equal(r2.queued, true);
    assert.equal(soloTask.waitInfo?.reason, 'workdir-busy');
    assert.equal(soloTask.waitInfo?.holderMode, 'normal');

    const teamTask = { id: 't-team-w', title: 'Ekip yaz', description: 'Ortak dosyaya yaz', target: h.team.id, session: '', files: [] };
    const r3 = h.submitTask(teamTask, h.team.id);
    assert.equal(r3.queued, true);
    assert.equal(teamTask.waitInfo?.reason, 'workdir-busy');

    // İlk yazanı bırak -> Bireysel, ardından Ekip sırayla çalışmalı
    releaseFirst();
    await h.waitIdle();

    assert.equal(maxWriters, 1, 'Ortak klasörde aynı anda en fazla 1 yazan çalışmalı');
    assert.deepEqual(order, ['start:normal', 'end:normal', 'start:solo', 'end:solo', 'start:team', 'end:team']);
    const finalContent = fs.readFileSync(file, 'utf8');
    assert.equal(finalContent, '0\nnormal\nsolo\nteam\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('2b. Yalıtılmış çalışma ağaçlarında aynı dosyaya paralel yazma ve çakışan birleştirmede değişiklik koruması', async () => {
  const root = makeGitRepo('katman-conc-wt-');
  try {
    const wt1 = worktree.create(root, 'wt-normal');
    const wt2 = worktree.create(root, 'wt-solo');

    let active = 0, maxActive = 0, release;
    const gate = new Promise(r => { release = r; });

    const h = createHarness(root, {
      strictLock: true,
      ncRunner: async (spec, prompt, cwd) => {
        active++; if (active > maxActive) maxActive = active;
        if (active === 2) release();
        await gate;
        fs.writeFileSync(path.join(cwd, 'shared.txt'), 'normal-satir\n');
        active--;
        return { text: 'Normal wt bitti' };
      },
      officeRunner: async (agent, prompt, cwd) => {
        active++; if (active > maxActive) maxActive = active;
        if (active === 2) release();
        await gate;
        fs.writeFileSync(path.join(cwd, 'shared.txt'), 'solo-satir\n');
        active--;
        return { text: 'Solo wt bitti' };
      }
    });

    const chat = h.nc.create({ engine: 'claude', cliMode: 'write' });
    chat.worktree = wt1;
    h.s.sessions.push({ id: 's-solo-wt', target: h.solo.id, name: 'Solo wt', worktree: wt2 });

    const r1 = h.nc.send({ id: chat.id, text: 'shared.txt değiştir' });
    const soloTask = { id: 't-solo-wt', title: 'shared.txt değiştir', description: 'shared.txt değiştir', target: h.solo.id, session: 's-solo-wt', files: [] };
    const r2 = h.submitTask(soloTask, h.solo.id);
    assert.equal(r1.queued, false);
    assert.equal(r2.queued, false);
    await h.waitIdle();

    assert.equal(maxActive, 2, 'Ayrı çalışma ağaçları paralel yazabilmeli');
    assert.equal(fs.readFileSync(path.join(wt1.path, 'shared.txt'), 'utf8'), 'normal-satir\n');
    assert.equal(fs.readFileSync(path.join(wt2.path, 'shared.txt'), 'utf8'), 'solo-satir\n');

    // İlkini ana dala birleştir -> başarılı
    worktree.merge(root, wt1, 'Normal değişiklik');
    assert.equal(fs.readFileSync(path.join(root, 'shared.txt'), 'utf8').trim(), 'normal-satir');

    // İkincisini birleştir -> çakışma oluşur, geri alınır, hem ana dal hem wt2 korunur
    assert.throws(() => worktree.merge(root, wt2, 'Solo değişiklik'), /Birleştirme çakıştı, geri alındı: shared\.txt/);
    assert.equal(fs.readFileSync(path.join(root, 'shared.txt'), 'utf8').trim(), 'normal-satir');
    assert.equal(fs.readFileSync(path.join(wt2.path, 'shared.txt'), 'utf8').trim(), 'solo-satir');
    worktree.remove(root, wt2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('3. Önceden bilinmeyen yazma hedefi: promptta dosya adı geçmese bile yazma öncesi çakışma önlenir', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-conc-unknown-'));
  try {
    const secretFile = path.join(root, 'gizli-hedef.txt');
    fs.writeFileSync(secretFile, 'v0\n');
    let enteredFirst, releaseFirst;
    const firstIn = new Promise(r => { enteredFirst = r; });
    const gate = new Promise(r => { releaseFirst = r; });
    let overlap = false, running = 0;

    const h = createHarness(root, {
      strictLock: true,
      ncRunner: async (spec, prompt, cwd) => {
        running++; if (running > 1) overlap = true;
        enteredFirst();
        await gate;
        fs.writeFileSync(path.join(cwd, 'gizli-hedef.txt'), fs.readFileSync(path.join(cwd, 'gizli-hedef.txt'), 'utf8') + 'normal\n');
        running--;
        return { text: 'Tamam' };
      },
      officeRunner: async (agent, prompt, cwd) => {
        running++; if (running > 1) overlap = true;
        fs.writeFileSync(path.join(cwd, 'gizli-hedef.txt'), fs.readFileSync(path.join(cwd, 'gizli-hedef.txt'), 'utf8') + 'solo\n');
        running--;
        return { text: 'Tamam' };
      }
    });

    const chat = h.nc.create({ engine: 'claude', cliMode: 'write' });
    // İstemlerde hiçbir dosya adı geçmiyor
    h.nc.send({ id: chat.id, text: 'Projeyi iyileştir' });
    await firstIn;
    const soloTask = { id: 't-unknown', title: 'Kodları düzenle', description: 'Kodları düzenle', target: h.solo.id, session: '', files: [] };
    const res = h.submitTask(soloTask, h.solo.id);
    assert.equal(res.queued, true);
    releaseFirst();
    await h.waitIdle();

    assert.equal(overlap, false, 'Önceden bilinmeyen ortak dosya yazımı çakışmamalı');
    assert.equal(fs.readFileSync(secretFile, 'utf8'), 'v0\nnormal\nsolo\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('4. İptal, hata ve devam: çalışan görev durdurulunca veya hata verince bekleyen başlar, yarım kalan devam edebilir', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-conc-cancel-'));
  try {
    let entered1, entered2;
    const in1 = new Promise(r => { entered1 = r; });
    let failNext = false;
    let ncRuns = 0;

    const h = createHarness(root, {
      strictLock: true,
      ncRunner: async (spec, prompt, cwd, signal) => {
        ncRuns++;
        if (ncRuns === 1) {
          entered1();
          await new Promise((_, rej) => signal.addEventListener('abort', () => rej(Error('aborted')), { once: true }));
        }
        return { text: 'Normal devam tamamlandı' };
      },
      officeRunner: async (agent, prompt, cwd) => {
        if (failNext) {
          failNext = false;
          throw Error('Motor geçici hata verdi');
        }
        fs.writeFileSync(path.join(cwd, 'after-cancel.txt'), 'solo-ok\n');
        return { text: 'Bireysel başarıyla tamamlandı' };
      }
    });

    // Senaryo A: Normal sohbet iptal edilir -> bekleyen bireysel ajan başlar ve biter
    const chat = h.nc.create({ engine: 'claude', cliMode: 'write' });
    h.nc.send({ id: chat.id, text: 'Uzun iş' });
    await in1;

    const soloTask = { id: 't-wait-cancel', title: 'Bekleyen bireysel', description: 'Yaz', target: h.solo.id, session: '', files: [] };
    const rSolo = h.submitTask(soloTask, h.solo.id);
    assert.equal(rSolo.queued, true);

    h.nc.stop(chat.id);
    await h.waitIdle();

    assert.equal(chat.messages.at(-1).error, 'Çalışma durduruldu.');
    assert.equal(soloTask.status, 'Bitti');
    assert.equal(fs.readFileSync(path.join(root, 'after-cancel.txt'), 'utf8'), 'solo-ok\n');

    // Yarım kalan normal sohbet artık klasör boş olduğu için doğru oturumdan sürdürülebilir
    const resumed = h.nc.resume(chat.id);
    await resumed.done;
    assert.equal(chat.messages.at(-1).text, 'Normal devam tamamlandı');
    assert.equal(chat.messages.at(-1).error, '');

    // Senaryo B: Bireysel ajan hata verir -> bekleyen normal sohbet otomatik başlar
    failNext = true;
    const errTask = { id: 't-err', title: 'Hatalı görev', description: 'Hata ver', target: h.solo.id, session: '', files: [] };
    const pErr = h.submitTask(errTask, h.solo.id);
    assert.equal(pErr.queued, false);
    const queuedNc = h.nc.send({ id: chat.id, text: 'Hata sonrası çalışacak' });
    assert.equal(queuedNc.queued, true);
    await h.waitIdle();

    assert.equal(errTask.status, 'Beklemede');
    assert.match(errTask.error, /Motor geçici hata verdi/);
    assert.equal(chat.messages.at(-1).text, 'Normal devam tamamlandı');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('5. Varsayılan paralel çalışma: ayrı Normal sohbetler, Bireysel ajan ve Ekip aynı klasörde sıraya alınmadan paralel çalışır ve kardeş oturumdan haberdardır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-conc-parallel-'));
  try {
    let activeNow = 0, maxConcurrent = 0;
    let releaseAll;
    const gate = new Promise(r => { releaseAll = r; });
    const seenPrompts = {};

    const enter = async (key, prompt, fn) => {
      seenPrompts[key] = prompt;
      activeNow++;
      if (activeNow > maxConcurrent) maxConcurrent = activeNow;
      if (activeNow >= 3) releaseAll();
      await gate;
      try { return await fn(); }
      finally { activeNow--; }
    };

    const h = createHarness(root, {
      ncRunner: async (spec, prompt, cwd, sig, onAct) => {
        const key = spec.effort === 'high' ? 'nc2' : 'nc1';
        return enter(key, prompt, async () => {
          onAct('Edit · shared.txt (+1 -0)');
          return { text: key + ' bitti' };
        });
      },
      officeRunner: async (agent, prompt, cwd, sig, onAct) => {
        return enter('solo', prompt, async () => {
          onAct('Edit · solo.txt (+1 -0)');
          return { text: 'solo bitti' };
        });
      }
    });

    const c1 = h.nc.create({ engine: 'claude', title: 'Yeni sohbet', effort: 'medium', cliMode: 'write' });
    const c2 = h.nc.create({ engine: 'claude', title: 'high', effort: 'high', cliMode: 'write' });

    const r1 = h.nc.send({ id: c1.id, text: 'Görev 1' });
    const r2 = h.nc.send({ id: c2.id, text: 'Görev 2 (ayrı oturum)' });
    const soloTask = { id: 't-solo-par', title: 'Bireysel paralel görev', description: 'solo.txt yaz', target: h.solo.id, session: '', files: [] };
    const r3 = h.submitTask(soloTask, h.solo.id);

    // Aynı oturuma gelen 2. mesaj hâlâ kendi oturumunda sıraya alınır
    const sameChatQueued = h.nc.send({ id: c1.id, text: 'Aynı oturumda sıradaki' });

    assert.equal(r1.queued, false, '1. normal sohbet hemen başlamalı');
    assert.equal(r2.queued, false, '2. normal sohbet sıraya alınmadan paralel başlamalı');
    assert.equal(r3.queued, false, 'Bireysel ajan aynı klasörde paralel başlamalı');
    assert.equal(sameChatQueued.queued, true, 'Aynı sohbet kendi içinde sıraya almalı');

    await h.waitIdle();

    assert.equal(maxConcurrent, 3, '3 ayrı oturum gerçekten eşzamanlı çalışmalı');
    assert.match(seenPrompts.nc2, /Parallel sibling sessions currently running/i, '2. oturum kardeş oturumdan haberdar olmalı');
    assert.match(seenPrompts.nc2, /Yeni sohbet/);
    // İki normal sohbet aynı shared.txt dosyasına dokunduğu için canlı çakışma uyarısı kayda düşmeli
    const allSteps = [...c1.messages.flatMap(m => m.steps || []), ...c2.messages.flatMap(m => m.steps || [])];
    assert.ok(allSteps.some(st => /Aynı dosyaya eş zamanlı yazım/i.test(st.title)), 'Aynı dosya çakışması uyarı olarak işlenmeli');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const memory = require('../memory.cjs');
const { NormalChatManager } = require('../normal-chat.cjs');
const { Office, fresh } = require('../office.cjs');

const engines = () => ({ claude: { installed: true, models: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5', efforts: ['medium'] }] } });

async function runChat(root, replyText, { onRun } = {}) {
  const state = { project: root, normalChats: [] };
  const calls = [];
  const mgr = new NormalChatManager(() => state, () => {}, async (spec, prompt) => {
    calls.push({ spec, prompt });
    if (onRun) await onRun();
    return { text: replyText };
  }, { getEngineData: engines });
  const chat = mgr.create({ engine: 'claude' }, { engine: 'claude' });
  const turn = mgr.send({ id: chat.id, text: 'Değişiklikleri özetle' });
  await turn.done;
  return { chat, reply: turn.reply, calls };
}

test('normal sohbet yanıtındaki Karar/Ders satırları onay bekleyen hafıza önerisi olur', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-nc-mem-'));
  try {
    memory.action(root, 'init', {});
    const { reply, calls } = await runChat(root, 'Bitti.\nKarar: Paket yöneticisi — npm kullanılacak #araç\nDers: Testler geçici klasörde çalışmalı');
    const notes = memory.read(root).notes;
    assert.equal(notes.length, 2);
    assert(notes.every(n => n.status === 'pending'));
    assert.equal(reply.memoryPending, true);
    assert.deepEqual(notes.map(n => n.type).sort(), ['Ders', 'Karar']);
    assert(notes.every(n => n.source));
    assert.match(calls[0].spec.systemHint, /Allowed labels/);
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
});

test('otomatik kayıt açıkken normal sohbet Karar/Uyarı (iki nokta başlıklı) satırlarını aktif kaydeder ve MEMORY.md yazar', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-nc-auto-'));
  try {
    memory.action(root, 'init', {});
    memory.action(root, 'auto', { value: true });
    const text = [
      'Notlar `devam.md` dosyasına eklendi.',
      '',
      'Karar: Git yardımcıları ayrı modülde: Git işlemleri `git-tools.cjs` içinde; yeni git fonksiyonları oraya eklenecek ve `package.cjs` dosya listesine yazılacak #mimari',
      '',
      'Uyarı: Smoke testleri kırık: Paketli uygulama testlerinin çoğu eski arayüz elemanlarını arıyor, sadece plan-card geçiyor; düzeltilene kadar arayüz değişikliklerini elle dene #test',
      '',
      '```txt',
      'Uyarı: Kod bloğu içindeki sahte satır kaydedilmemeli',
      '```'
    ].join('\n');
    const { reply } = await runChat(root, text);
    const m = memory.read(root);
    assert.equal(m.notes.length, 2);
    assert(m.notes.every(n => n.status === 'active'));
    assert.equal(reply.memoryPending, false);
    const karar = m.notes.find(n => n.type === 'Karar');
    const uyari = m.notes.find(n => n.type === 'Uyarı');
    assert.equal(karar.title, 'Git yardımcıları ayrı modülde');
    assert.deepEqual(karar.tags, ['mimari']);
    assert.equal(uyari.title, 'Smoke testleri kırık');
    assert.deepEqual(uyari.tags, ['test']);
    const md = fs.readFileSync(path.join(root, 'Katman Office', 'hafiza', 'MEMORY.md'), 'utf8');
    assert.match(md, /## Git yardımcıları ayrı modülde · Karar/);
    assert.match(md, /## Smoke testleri kırık · Uyarı/);
    // Tekrar suggest kopya üretmemeli
    const again = memory.suggest(root, { id: reply.id, title: 'Tekrar' }, text, []);
    assert.equal(again.added, 0);
    assert.equal(again.existing, 2);
    assert.equal(memory.read(root).notes.length, 2);
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
});

test('tur sürerken hafıza açılırsa tamamlanma anında güncel ayarla kayıt yapılır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-nc-mid-'));
  try {
    await runChat(root, '**Karar:** Canlı açılış — tur sırasında açılan hafıza da kaydedilir #canli', {
      onRun: () => {
        memory.action(root, 'init', {});
        memory.action(root, 'auto', { value: true });
      }
    });
    const m = memory.read(root);
    assert.equal(m.notes.length, 1);
    assert.equal(m.notes[0].status, 'active');
    assert.equal(m.notes[0].title, 'Canlı açılış');
    assert.deepEqual(m.notes[0].tags, ['canli']);
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
});

test('ekip modunda üye çıktısı ile lider raporunda tekrarlanan karar ve ders kopya üretmez', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-team-dedup-'));
  try {
    memory.action(root, 'init', {});
    memory.action(root, 'auto', { value: true });
    const s = fresh(root), team = s.teams[0], dev = s.agents.find(a => a.id !== team.lead && team.members.includes(a.id));
    let leadCalls = 0;
    const office = new Office(s, () => {}, async (agent) => {
      if (agent.id === team.lead) {
        leadCalls++;
        if (leadCalls === 1) return { text: JSON.stringify({ plan: 'Plan', jobs: [{ id: 'j1', agent: dev.id, task: 'Uygula', after: [] }] }) };
        return {
          text: JSON.stringify({
            approved: true,
            report: 'Tamamlandı.',
            decisions: ['Karar: API sürümü — v2 kullanılacak #api'],
            lessons: ['Ders: Smoke testleri ayrı çalışır #test']
          })
        };
      }
      return { text: 'Bitti.\nKarar: API sürümü — v2 kullanılacak #api\nDers: Smoke testleri ayrı çalışır #test' };
    });
    require('./plan-helper.cjs').approvePlans(office);
    const task = { id: 'tm-dedup', title: 'Ekip görevi', description: 'Ekip görevi', files: [], session: 'S1' };
    s.tasks.push(task);
    await office.start(task, team.id);
    const report = s.reports.findLast(r => r.task === task.id);
    memory.suggest(root, task, report.text, s.decisions, { author: { engine: 'codex', agent: 'Ada', role: 'Takım lideri' }, confidence: 80 });
    const nonSession = memory.read(root).notes.filter(n => n.scope !== 'oturum');
    assert.equal(nonSession.length, 2);
    assert(nonSession.every(n => n.status === 'active'));
    assert.deepEqual(nonSession.map(n => n.type).sort(), ['Ders', 'Karar']);
    const md = fs.readFileSync(path.join(root, 'Katman Office', 'hafiza', 'MEMORY.md'), 'utf8');
    assert.match(md, /API sürümü/);
    assert.match(md, /Smoke testleri ayrı çalışır/);
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
});

test('hafıza kapalı projede normal sohbet hafıza yazmaz', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-nc-mem-'));
  try {
    await runChat(root, 'Karar: Bir şey — metin');
    assert.equal(fs.existsSync(path.join(root, 'Katman Office', 'hafiza', 'index.json')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
});

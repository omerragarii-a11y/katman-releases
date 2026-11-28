# Katman proje hafızası

## Codex sıcak oturum resume hatası · Uyarı

#codex #oturum #sikistirma

Codex sıcak oturum resume hatası — `spawnWarmCodex` threadId'yi resumeId ile başlatıyor, `thread/resume` atlanıyor; yeniden açılan app-server'da "thread not found".

## Tarayıcı araçları yalnızca Claude, Codex ve OpenCode motorlarına bildirilmeli · Uyarı

#tarayıcı #mcp

Tarayıcı araçları yalnızca Claude, Codex ve OpenCode motorlarına bildirilmeli — Gemini ve AGY bu araçları alamıyor

## Sürüm tutarlılığı · Uyarı

#surum

Sürüm tutarlılığı — package.json sürümü değişince installer.iss ve ui/index.html etiketi de aynı anda güncellenmeli; assistant-v153 testi bunu denetler

## Yanıt altı çekmecesi · Karar

#arayuz

Yanıt altı çekmecesi: süre/adım pili, kopyala ve onay bekleyen hafıza önerisi hep görünür; kota ve diğer araçlar `ui/reply-footer.js` çekmecesinde açılır

## Pano sırası sürükle-bırak · Karar

#görev-panosu #otonom

Pano sırası sürükle-bırak — `ui/board-autopilot.js` içinde `bindListDrag` sadece Yapılacak kartlarını sürükletir, bırakınca var olan `move` işlemini (`targetId`, `position`) çağırır; sürükleme sırasında `sync` listeyi yeniden çizmez

## Görev çalışma süresi · Karar

#gorev-panosu #sure

Görev çalışma süresi — Süre `task.timing` içinde dilim dilim tutulur (`task-timing.cjs`); sadece aktif çalışma sayılır, beklemedeki aralar sayılmaz; kartta canlı sayaç ve bitince gün/saat/dakika/saniye biçiminde toplam gösterilir.

## Tarayıcı bileti adres taşıyor · Karar

#tarayici #mcp

Tarayıcı bileti adres taşıyor — `issueBrowserTicket` artık `{url, token}` döndürüyor ve aynı oturum için bileti yeniden kullanıyor; normal sohbet, bireysel ajan ve hibritsiz ekipte tarayıcı açılır

## Tarayıcı bileti adressizdi · Karar

#tarayici #mcp

Tarayıcı bileti adressizdi — `issueBrowserTicket` `url` döndürmüyor, `engine.cjs:755` sunucuyu atlıyor; normal sohbet, bireysel ajan ve hibritsiz ekipte tarayıcı yok

## Tarayıcı smoke testi ayrı · Karar

#tarayıcı #test

Tarayıcı smoke testi ayrı — `tests/browser-smoke.cjs`, yerleşik görünümün panel kutusuyla %100 ve %125 zoom'da hizasını paketlenmiş exe üzerinde ölçer; tam desktop-smoke yerine tarayıcı değişikliklerinde bu çalıştırılır

## Görev panosunda toplu seçim ve silme · Karar

#kanban #toplu-silme #test

- `ui/app.js` içindeki `board()` ve `ui/board.css` için tasarlanan akış: seçim modu, Ctrl+tık, Ctrl+A, Esc, Tümünü seç, Seçimi kaldır ve onaylı Seçilenleri sil. Arayüz ile arka uç sözleşmesi aynı işte tutuldu.
- `main.cjs` içinde `deleteTask` yanına tek işlemde silen `deleteTasks` eklendi. Saf `planBulkTaskDelete(tasks, ids, runningIds)` yardımcısı Electron dışı testler için dışa aktarılır.
- Kimlikler boş olmayan, en çok 500 öğeli bir dizi olmalı. Her kimlik en çok 200 karakterli bir dize olmalı. Geçersiz girdiye Türkçe `Error` döner.
- `office.runs` ve aktif `normalChat.runs` içindeki `m.running && m.kanbanTaskId` eşleşmeleri çalışan kartları korur. Çalışan ve bulunamayan kartlar atlanır. Silinenler için `clearQuota(t)` çağrılır. Arayüz atlanan çalışan kartları hesaplayıp toast gösterir.
- QA planı birim testi, kod incelemesi ve paketlenmiş uygulamada smoke testi içerir.

Birleşen notlar: [[Görev panosu toplu silme op'u ve saf yardımcı]], [[Kanban çalışan kart koruması]], [[Görev panosunda  kartın içine girmeden hızlı bir şekilde silebilme kısa yolu koyalım. Mesela seçtiklerimiz olsun. CTRL'y]], [[Görev panosunda  kartın içine girmeden hızlı bir şekilde silebilme kısa yolu koyal…

## Bilet kayan TTL · Karar

#mcp #güvenlik

Bilet kayan TTL — setActiveJob bilet süresini tazeler, süresi dolmuş bileti siler

## Konsey son onay istemi kullanıcı notlarını içerir · Karar

#konsey

Konsey son onay istemi kullanıcı notlarını içerir — Yeniden tartışmada eklenen yönlendirmeler onay turuna da aktarılır; motorlar planı tartışma ve kullanıcı notlarıyla birlikte denetler

## Önbellek soğuma davranışı · Karar

#auto-compact #devam

Önbellek soğuma davranışı - Çalışan tur kesilmez; sıkıştırma boştayken ve süre dolmadan yapılmalı, öncesinde devam.md Katman verisinden yazılmalı

## Katman Claude ajanlarında global hook'lar kapalı · Karar

#claude #hook #erisim

Katman Claude ajanlarında global hook'lar kapalı — engine.cjs claude invocation `--settings` içinde `disableAllHooks:true`; kullanıcının ~/.claude hook'ları (context-mode, token-optimizer, RTK) çıktıyı görsele çevirip ajanı bozuyordu

## Takım çalışması dayanıklılığı: devam noktası, hata izolasyonu, QA doğrulama · Karar

#aktarilan #kavrix-brain

- `Office.team()` şu metotlara bölündü: teamSetup / planTeam / prepareJobs / executeJobs / performJob / qaGate / qaCheck / reviewTeam / record.
- Devam noktası `task.teamRun={plan,jobs,outputs}` (iş başına 6000 karakter). "Kaldığı yerden devam" plansız ve biten işler atlanarak sürer; normal başlatma bu kaydı siler.
- İş dalgaları `Promise.allSettled` ile koşar. Hata veren işin dışındaki işler ve bağımsız dallar tamamlanır, en sonda toplu hata atılır.
- QA "geçti" der ama aynı ajanın bu iş sırasında çalıştırdığı test komutu kalmışsa (`task.verification.source==='command'`) sonuç reddedilir.
- Takım limitlerine `maxParallel` (1-8, varsayılan 3) ve `jobMinutes` (1-240) eklendi. Motor kotası %90'ı aşınca dalga 1 işe iner.
- Eş zamanlı yazma çakışmaları `runs.get(task).conflicts` alanına düşer ve lider incelemesine "Office warnings" olarak eklenir.
- Testler: `tests/team-run.test.cjs`.

## Görev panosundan mesela sohbete gönderirken sohbete hemen tak diye gönderiyor. S · Bağlam

#otomatik

Hayır, takılmadım. Arka uçtan sonra arayüz tarafını da bağladım. Bir kanban görevini sohbete yollarken artık "Hemen gönder" ile "Sohbete yapıştır" arasında seçim yapabiliyorsun. Yapıştır seçiliyken görev çalışmıyor, metin ve ekler sohbet kutusuna konuyor, göndermeyi sen yapıyorsun. Uygulamayı açıp elle denemedim;… (Dosyalar: ui/kanban-dest.js, actions/task-ops.cjs, ui/forms.js, ui/app.js, ui/dialogs.css)

## Antigravity MCP yolu · Ders

#mcp #antigravity

Antigravity MCP yolu — Güncel Antigravity (masaüstü/IDE/CLI) MCP sunucularını `~/.gemini/config/mcp_config.json` içinden yükler; `~/.gemini/antigravity/mcp_config.json` eski yoldur. Yüklenen sunucular `~/.gemini/antigravity*/mcp/<ad>/` önbelleğinden doğrulanabilir.

## Kanka bu resimde çizdiğimiz kısımdan bizim normalde sohbetler penceresinde limit · Bağlam

#otomatik

Ofis görünümünün başlığına bir limit şeridi ekledim. Kurulu her motor için bir kart gösteriyor: Claude, Codex, Gemini ve Antigravity kartlarında 5 saatlik ve haftalık doluluk çubukları var. OpenCode gibi limit bilgisi olmayan motorlar yalnızca adla ve "Bağlı"/"Hazır" etiketiyle görünüyor. Birim testleri geçiyor ama… (Dosyalar: ui/quota-dock.js, ui/app.js)

## Harici canlı oturum · Bilgi

#canli-oturum #antigravity

Harici canlı oturum — Görev panosundan Antigravity/Claude/Codex'e gönderilen ve "Yapılıyor" durumundaki işler, `collectExternalRuns` ile Çalışan canlı oturumlar panelinde "Harici" kartı olarak görünür; tıklayınca görev açılır.

_Not: +18 ek onaylı kayıt tam arşivde korunuyor (`Katman Office/hafiza/index.json`)._
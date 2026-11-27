# Katman proje hafızası

## Tarayıcı araçları yalnızca Claude, Codex ve OpenCode motorlarına bildirilmeli · Uyarı

#tarayıcı #mcp

Tarayıcı araçları yalnızca Claude, Codex ve OpenCode motorlarına bildirilmeli — Gemini ve AGY bu araçları alamıyor

## Sürüm tutarlılığı · Uyarı

#surum

Sürüm tutarlılığı — package.json sürümü değişince installer.iss ve ui/index.html etiketi de aynı anda güncellenmeli; assistant-v153 testi bunu denetler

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

## Oturum bağlamı: Graphify güncelleme hatası · Bağlam

#oturum #graphify #araclar

- Araçlar bölümünde Graphify güncellenemiyor. Hatayı düzelt ve tekrarını önle.
- Önceki soru: Uyarı çıktığında uygulama ilgili işlemi otomatik yapıyor mu?

## Oturum bağlamı: Uzun ajan akışında ara durum · Bağlam

#oturum #akis #arayuz

- Ekip modu, bireysel ajan ve normal sohbette uzun adım akışına gerektiğinde ara durum bilgisi eklenmesi isteniyor.
- Daha önce çalışan davranış en az bir oturumda görülmedi. Tekrarlanmaması için nedenini incele.

## Dört kolun test ve entegrasyon durumu · Bilgi

#entegrasyon #test #paketleme

- Dört kol tamamlandı. Son tam `npm test` çalıştırması 557/557 geçti. Son değişikliklerden sonra paketleme ve smoke testleri çalıştırılmadı.
- İlk tam çalıştırmada eşzamanlı düzenlemeler sürerken supervisor ve BM25 gizli bilgi maskeleme testleri kırıldı. Kollar düzeltince iki test de geçti.
- Yeni kodun önemli kısmı henüz uygulamaya bağlanmadığı için çoğu özellik kullanıcıya görünmüyor.

## Oturum bağlamı: Katman raporunda tamamlanma kontrolü · Bağlam

#oturum #rapor #dogrulama

- `C:\Users\Avsta\.gemini\antigravity\brain\90e24215-5c18-46d1-a014-8abb4af3dce2\vi3ecode_agentspace_katman_rapor.md` içindeki maddelerin tamamlanıp tamamlanmadığını token tasarrufuyla kontrol et.
- Önceki istekte geçen proje yolu: `C:\Users\Avsta\Documents\ChatGPT\ai ofis 3d  pixxel\yapilacaklar ömer\katman-rapor-degerlendirme`.

## Görev panosunda toplu sütun taşıma · Bağlam

#kanban #toplu-tasima

Seçim modunda birden fazla kart seçilince alt çubukta `Sütuna taşı (N)` görünür. Açılan pencereden yerleşik veya özel hedef sütun seçilir. Dosyalar `actions/task-ops.cjs` ve `ui/app.js`.

## Windows’ta çocuk süreç iptali · Ders

#windows #memory-tools #iptal

- `memory-tools.cjs` satır 421 civarında `invoke()` içindeki `stop`, Windows’ta `taskkill /pid … /T /F` çağırıyordu. Callback hatası yutulduğunda veya komut kısıtlı Windows/AppContainer ortamında geciktiğinde çocuk süreç 30 saniye açık kalabiliyordu.
- `taskkill` callback’i hata dönerse veya kısa zaman aşımı dolarsa `child.kill()` yedeği devreye girer. Düzeltmeden sonra paketleme çalıştırılmadı.

Birleşen notlar: [[Windows süreç iptali yedeği]], [[Görev panosunda  kartın içine girmeden hızlı bir şekilde silebilme kısa yolu koyalım. Mesela seçtiklerimiz olsun. CTRL'y]]

## Worktree junction doğrulaması ve Step 12 · Ders

#windows #junction #worktree #test

- Junction oluşturulduktan sonra `readdir` ile okunabilirliğini doğrula. Okunamıyorsa bağlantıyı kaldır ve uyarı ver. Bozuk junction’ı `existsSync` göremediği için `lstat` kullan.
- Bu makinede junction oluşuyor ancak okunamıyor. Step 12 hatası ortam kısıtından kaynaklanıyor.

Birleşen notlar: [[Junction ortam kısıtı]], [[Junction doğrulaması]]

## Gömülü tarayıcı panel ölçüleri arayüz yakınlaştırmasına göre hesaplanmalı · Ders

#tarayıcı

Gömülü tarayıcı panel ölçüleri arayüz yakınlaştırmasına göre hesaplanmalı — yakınlaştırma %100 değilken görünüm kayıyor ve ayrı pencere gibi duruyor

_Not: +6 ek onaylı kayıt tam arşivde korunuyor (`Katman Office/hafiza/index.json`)._
# Sohbetler — Bireysel / Ekip Düzenleme Planı

Kaynak istek: `sohbetler_bireysel_ekip_duzenleme.md`
Referanslar: V1 (`C:\Users\Avsta\Desktop\reakopya\evren-ai`), Vi3ecode, V2 mevcut kod.
Durum işaretleri: `[ ]` yapılacak · `[~]` sürüyor · `[x]` bitti

## Alınan kararlar

- Ekip, plan modu KAPALI: lider planı kurar, onay beklemeden dağıtır.
- Ekip, plan modu AÇIK: lider ayrıntılı plan çıkarır → sohbet içi kartla onay → üyeler **yazma izniyle** uygular (bugün onaydan sonra da salt okunur kalıyor; düzeltilecek).
- Ekip sohbetinde `@Üye`: mesaj önce o üyeye gider; üye gerekirse devir yapabilir (V1 davranışı).
- Bireysel oturumda ajan değişirse oturum sürer; yeni ajan son mesajları bağlam alır; her mesajda yanıtlayan ajan yazar.

## Aşama 1 — Düzen ve paneller
- [x] Ana menü (Stüdyo/Çalışma/Projeler) sola kapanır/açılır.
- [x] Sol oturum alanı kapanır/açılır.
- [x] Sağ Ajan/Ekip Durumu paneli kapanır/açılır; orta alan genişler.
- [x] Panel durumları hatırlanır (localStorage).

## Aşama 2 — Mod ayrımı ve oturum listesi
- [x] Üstte Bireysel / Ekip seçimi; her modun oturumları ayrı.
- [x] Sol listede ajan değil oturumlar; ajan/üye tekrarları kalkar.
- [x] Ekle / adlandır / sabitle / sil liste içinde (ayrı pencere yok).
- [x] Oturum arama + Tümü / Aktif / Biten filtresi; sabitlenenler üstte.
- [x] Otomatik oturum adı (ilk mesajdan).
- [x] Okunmamış rozeti (bitti / soru / onay bekliyor).

## Aşama 3 — Bireysel mod
- [x] Alt kısımda aranabilir **Ajan Seçimi** (motor/model/araç seçimleri composer'dan kalkar). — `chat-agent-pick`, smoke: chat-settings
  - [x] Seçici aynı oturumda yanıtlayan ajanı değiştirir (oturum/geçmiş/taslak korunur, seçim oturum başına kalıcı, mesajda yanıtlayan etiketi). — `pickResponder`, `task.responder`, test: office.test + chat-settings smoke
- [x] Ajan Ayarları penceresine eksik motor/model/efor/araç ayarları taşınır; araç ayarları düzenlenebilir olur.
- [x] Ajan değişiminde oturum sürer; mesajlarda yanıtlayan ajan etiketi. — `message-agent-tag` (konuk), test: office.test
- [x] Bireysel sohbet takım akışını tetiklemez (tek CLI). — `start()` ajan hedefinde `team()` çağırmaz; responder yalnız ajan hedefinde kabul edilir

- [x] Bireysel oturum gerçek tek CLI ajanı gibi davranır: istemde takım rolü, lider/ekip talimatı ve "Team routing" yok; selam gibi kısa mesajlara dosya taramadan kısa yanıt istenir (`office.turn`). Dosya değiştirmeyen yanıtta "Test: Çalıştırılmadı" rozeti çıkmaz (`ui/verify.js`). Test: `tests/office.test.cjs`, `tests/verify.test.cjs`.

## Aşama 4 — Ekip modu
- [x] Ekip Motoru ve Takımlar sayfası üzerinden üye ayarı korunur. (Ekip Motoru penceresinde üye listesi + "Takım ayarlarını aç" kısayolu; smoke: chat-settings)
- [x] `@Üye` etiketleme: otomatik tamamlama, mesajda etiket, yalnız o üyeye yönlendirme, devir serbest. — `ui/mention.js` (sorgu/süzme/yerleştirme/hedef + klavye), `task.mention` → `Office.mentionRun` (lider planı atlanır, `Devir: @Üye` ile en çok 3 devir, takım dışı/kapalı üye reddedilir), mesajda `mention-chip`; test: mention.test, office.test, chat-settings smoke
- [x] Plan modu açık/kapalı davranışı (yukarıdaki kararlar). — `office.team`: kapalıyken onay kartı yok, plan hemen dağıtılır; açıkken lider salt okunur ayrıntılı plan yapar, onay sonrası işler `exec` ile yazma izniyle yürür; plan kutusuna açıklama; test: office.test (gate-off, gate-write)
- [x] Satır içi plan onay kartı: adım listesi + Onayla / Düzenle / Reddet. (`planCard`, bağımlılık "#n sonrası"; `tests/plan-card-smoke.cjs`)
- [x] Üyeye göre akış filtresi. — `ui/member-filter.js`: ekip başlığının altında çipler (Tümü + üyeler); kullanıcı mesajları bağlam için hep görünür, seçim sohbet başına yeniden çizimde korunur. Test: `tests/member-filter.test.cjs`, `tests/member-filter-smoke.cjs`.

## Aşama 5 — Sohbet içi durum ve kayıtlar
- [x] Sohbet içi adım kartları: okuma/arama/düzenleme/komut simgeleri, son 3 adım açık, +/- satır, devir kartı animasyonlu. — `ui/step-cards.js` + `step-cards.css`; aynı hedefli ardışık araçlar ×N toplanır, çalışırken açık/biten katlı, açık durumu yeniden çizimde korunur. Test: `tests/step-cards.test.cjs`, `tests/step-cards-smoke.cjs`.
- [x] Revizyonlar, Raporlar, Yapılacaklar her iki modda. `ui/revisions.js`: "Kararlar ve raporlar" penceresi dört sekme (Revizyonlar / Raporlar / Kararlar / Yapılacaklar, sayaçlı, ok tuşlu, son sekme hatırlanır). Revizyon = görev turları; düzeltme devri ve plan revizyonu yeni tur açar, neden gösterilir. Test: `tests/revisions.test.cjs`, `chat-settings-smoke`.
- [x] Canlı yapılacaklar (Claude TodoWrite / Codex todo_list). — `engine.cjs` dört CLI'nın listesini ayrıştırır (Gemini write_todos, OpenCode todowrite dahil), `office.todos()` görevde tutar, `ui/todos.js` + `todos.css` adımların altında ilerleme çubuklu panel; test: `tests/todos.test.cjs`, `tests/todos-smoke.cjs`.
- [x] Doğrulama rozetleri: testler Geçti / Kaldı / Çalıştırılmadı. — `engine.testResult()` dört CLI'da test komutunun çıkışını yakalar (Codex exit_code, Claude tool_result eşleme, Gemini çıkış kodu, OpenCode metadata.exit); ekip QA kararı da sayılır. `office.verify()` son sonucu `task.verification` içinde tutar, akışa "Testler geçti/kaldı" adımı ekler. `ui/verify.js` rozeti adım kartı başlığında, görev panosu kartında ve raporlarda; test komutu koşmadan biten görev "Çalıştırılmadı". Test: `tests/verify.test.cjs`, `tests/verify-smoke.cjs`.
- [x] Kart/rapordaki dosyaya tıklayınca Git sayfasında fark açılır. — `ui/file-link.js`: düzenleme adım kartındaki ve rapor kartındaki dosyalar (`report.files`, en çok 8 + kalan sayısı) bağlantı olur; proje dışı ve `..` içeren yollar bağlantı olmaz. Tıklayınca Git sayfası açılır, dosya listede seçilir, fark gösterilir; bekleyen değişiklik yoksa bildirim çıkar. Test: `tests/file-link.test.cjs`, `tests/file-link-smoke.cjs` (gerçek Git deposuyla).

## Aşama 6 — Akış ve dayanıklılık
- [x] Mesaj kuyruğu: ajan çalışırken yazılan mesaj sıraya girer. — `office.participants()/isBusy()` (yan etkisiz meşguliyet denetimi); `main.cjs` `task` eylemi meşgulken `task.queued` damgası koyar (hedef başına en çok 5), `drainQueue()` her iş bitince en eskiyi başlatır; `unqueue` sıradan çıkarır; uygulama kapanırsa sıradakiler "Beklemede"ye düşer, kendiliğinden koşmaz. `ui/queue.js`: gönder düğmesi meşgulken "Sıraya ekle" olur, thread sonunda numaralı sıra listesi + çıkarma düğmesi; kısmi yeniden çizimde de güncellenir. Test: `tests/queue.test.cjs`, `tests/queue-smoke.cjs` (sahte yavaş Codex CLI ile uçtan uca).
- [x] Kaldığı yerden devam (aynı CLI oturumu). — CLI oturum kimliği çalışma sırasında `office.nativeSeen()` ile hemen kaydedilir; görev yarıda kalınca hata kutusunda "Kaldığı yerden devam" düğmesi (`ui/resume.js`). `start(task,target,{resume:true})` aynı kartı sürdürür: aynı CLI oturumu `resume` edilir, görev metni yeniden gönderilmez, kısa "kaldığın yerden devam et" istemi gider; oturum yoksa tam istem + `RESUME_FALLBACK`. Test: `tests/resume.test.cjs`, `tests/resume-smoke.cjs` (sahte çöken Codex CLI ile).
- [x] Kota beklemesi: sıfırlanma saati + otomatik yeniden deneme. — `quota.cjs` (sıfırlanma ayrıştırma; bilinmiyorsa 10 dk geri çekilme, en çok 3 deneme, en fazla 6 sa), `main.cjs` zamanlayıcı + aynı CLI oturumunda `resume`, `ui/resume.js` geri sayım kutusu + "Şimdi dene"/"İptal". Testler: `tests/quota.test.cjs`, `tests/quota-ui.test.cjs`, `tests/quota-smoke.cjs`. Paket listesine `quota.cjs` eklendi; `tests/package-files.test.cjs` eksik modülü yakalar.
- [x] Masaüstü bildirimi (uygulama arka plandayken). — `notify.cjs`: görev bitti / durdu / kota beklemesi / soru / plan onayı; her olay bir kez; açılışta ve proje değişince mevcutlar sessiz tohumlanır; yalnız pencere odaksız/gizli/simge durumundayken; en çok 3 bildirim birden. Tıklayınca pencere öne gelir, `focus-chat` ile ilgili sohbet açılır. Testler: `tests/notify.test.cjs`, `tests/notify-smoke.cjs`.
- [x] `/` komutları: `/plan`, `/yeni`, `/rapor`, `/durdur`.
- [x] Oturum talimatı: oturuma sabit talimat, her göreve eklenir.
- [x] Oturum çatallama: bir mesajdan yeni oturum, o ana kadarki geçmiş bağlam.
- [ ] Düzenle ve yeniden gönder — limit güvenliği:
  - yalnız son kullanıcı mesajı; ajan çalışırken kapalı,
  - göndermeden önce onay; eski yanıt silik kalır, silinmez,
  - eski CLI oturumu sürdürülmez (çelişkili bağlam ve boşa token olmaz); kısaltılmış geçmişle yeni tur,
  - kota beklemesi ve kuyruk kurallarına uyar, art arda tetiklenemez.

## Aşama 6b — Güvenlik ve süreklilik
- [x] Yalıtılmış çalışma alanı: oturum isteğe bağlı git worktree'de çalışır, iş bitince birleştirilir. — `worktree.cjs`: oturum başlığındaki Yalıt düğmesi `katman/<oturum>` dalı açar (`.git/info/exclude` ile gizli); ajan orada koşar. Birleştir: değişiklikler kaydedilir, ana dala alınır, çakışmada geri alınır ve ağaç korunur; At: dal ve ağaç silinir. Ajan çalışırken kapalı. Testler: `tests/worktree.test.cjs`, `tests/worktree-smoke.cjs`.
- [x] Dosya çakışma koruması: ekipte aynı dosyaya eş zamanlı yazacak işler sıraya alınır, lider uyarılır. — `splitConflicts`: aynı dalgada aynı dosyayı anan yazabilir işler bir sonraki dalgaya kalır; lider adına "Dosya çakışması önlendi" olayı düşer. Test: `tests/session-ops.test.cjs`.
- [x] Çökme kurtarma: kapanışta çalışan görevler "Yarım kaldı"; açılışta devam önerisi.
- [x] Özetle ve devam et: token eşiğinde tek tıkla özet + yeni oturum.
- [x] Satır içi soru yanıtı: engelleyici sorular sohbet içinde seçenek/yanıt kutusuyla.

## Aşama 7 — Görünüm
- [x] V1 animasyonları V2'ye uyarlanır: giriş/solma, devir üç nokta, yapılacak işareti çizimi, nabız; `prefers-reduced-motion` ile kapanır.

## Doğrulama
- [x] Her aşamadan sonra `npm test` geçer.
- [x] Yeni mantık için birim testleri (plan modu, @ yönlendirme, oturum ayrımı, düzenle-yeniden gönder).
- [x] Paketleyip duman testi (`npm run package` + `tests/desktop-smoke.cjs`).

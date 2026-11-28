# Zihin Konseyi: Güvenilir Uzlaşma ve Sürümlü Plan

## Amaç
Zihin Konseyi'nin "uzlaşıldı" sonucunu güvenilir hale getirmek. Bunun için dört şey yapılacak:
- Oyları plan sürümüne bağlamak.
- Eksik, hatalı veya belirsiz oyları görünür kılmak.
- Yeniden tartışmanın gerçekten yeni bir tur açmasını sağlamak.
- Panoya ve hafızaya yalnızca onaydan geçmiş, kaynağı belli sürümü aktarmak.

Ayrıca konsey turlarında kodun düzgün okunmasını engelleyen hook davranışı ayarlanabilir olacak. Değişikliklerin etkisi gerçek motorlarla ölçülecek.

## Kapsam ve kararlar
- **Doğruluk önce gelir.** Codex'in iki bulgusu kodda doğrulandı ve başa alındı.
  - Eksik oylar uzlaşma sayılıyor: `sequential()` hata veren katılımcı için `null` dönüyor. Bu `null` filtrelenince itiraz listesi boş kalıyor ve `consensus: true` oluyor.
  - Yeniden açma 6. turda boşa düşüyor: `reopen()` `maxRounds`'u `MAX_ROUNDS` ile sınırlıyor, tartışma döngüsü hiç girmiyor.
- **Tek oy modeli.** Claude'un `unknown` → itiraz bulgusu aynı sorunun öbür yüzü, bu yüzden ikisi tek modelde çözülüyor.
  - Oy kategorileri: `agree` / `object` / `unknown` / `failed` / `missing`.
  - Revizyonu yalnızca `object` başlatır.
  - `unknown` için sürüm ve katılımcı başına bir kez kısa bir karar sorusu sorulur.
- **Beklenen inceleyiciler sabitlenir (Codex).** Liste döngü başında belirlenir. Hata veren motor sonraki sürümlerde de eksik olarak görünür. Daha az katılımcıyla sessizce "tam onay" çıkamaz.
- **Her sürümün kimliği olur (Codex).** Paralel modda her sentez, lider modunda her revizyon yeni bir kimlik alır. Lider modunda bir danışma yanıtı, yalnızca o sürüm için açık karar istendiyse onay sayılır.
- **Dosya ekleme sonraya kaldı (Codex).** Otomatik dosya ekleme ilk teslimde yok. Başka projeye aktarımda yollar ilgisiz dosyalarla eşleşebilir. İlk teslimde plan metni ve kaynak sürüm aktarılır. Dosya ekleme daha sonra, yalnızca aynı proje içinde ve kullanıcıya önizleme gösterilerek ele alınır.
- **Hook seçeneği kalıyor (Claude).** Motorlar kodu düzgün okuyamazsa plan kalitesi ölçülemez. Seçenek MCP erişiminden bağımsız olacak, mevcut davranış korunacak.
- **İstem küçültme ölçüme bağlı (iki katılımcı).** Tartışma istemi ancak ölçüm bir sorun gösterirse küçültülür.

## Uygulama adımları
1. **Ortak oy değerlendirmesi** (`council.cjs`)
   - Saf bir `evaluateVotes(expected, responses)` yardımcısı yaz. Her katılımcıya bir oy kategorisi atasın, konseye de dört sonuçtan birini versin: `full`, `partial` (eksik/hatalı oy var), `objection`, `solo` (tek motor kaldı). İtiraz ve eksik oy birlikte varsa ikisini de raporlasın.
   - Beklenen inceleyici listesini döngü başında sabitle. Her sürümün oylarını ayrı sakla, örneğin `c.votes[versionId]`.
   - `finalPhase` ve lider modunun onay dalı (~585) bu yardımcıyı kullansın. Tartışma oyları nihai onaya katılmasın.
   - `unknown` için bir kez "yalnızca KARAR satırını yaz" sorusu sor. Yine yanıt gelmezse oy `unknown` kalsın.
   - `c.consensus` yalnızca `full` sonuçta `true` olsun.
2. **Sürüm kimliği** (`council.cjs`)
   - `c.planVersion` her sentezde ve her lider revizyonunda artsın.
   - Lider v1 taslağı `finalPlan` alanına değil `draftPlan` alanına yazılsın.
   - `finalPlan` ve `finalVersion` yalnızca onay aşamasından geçmiş sürümü tutsun.
   - `leaderConsultPrompt` ve `approvalPrompt` istemlerinde sürüm numarası açıkça yazsın.
3. **Yeniden açmaya ayrı tur bütçesi** (`council.cjs` `reopen`)
   - `c.cycle` sayacını artır. Döngü içi tur sayacını sıfırla. `MAX_ROUNDS` sınırını döngü başına uygula.
   - Önceki `finalPlan`'ı `previousPlan` olarak sakla.
   - Kullanıcı notu yeni döngünün ilk tartışma isteminde "bu turun gündemi" olarak yer alsın. Son onay isteminde de bulunsun.
   - Tur ortasında durdurup devam etme davranışı iki protokolde de aynı olsun.
4. **Arayüzde gerçek durum** (`ui/council-view.js`, `ui/council.css`)
   - Yapay uzlaşma yüzdesini (aşamalara atanan %78 ve %88) kaldır.
   - Yerine aşamayı ve oy durumunu göster, örneğin "Son onay · 1/2 yanıt · 1 motor hata verdi".
   - Sonuç rozetleri: tam uzlaşma / eksik onay / itiraz / tek motor. `unknown` için "karar belirtmedi" rozeti.
   - Taslak ile son tamamlanmış sürüm ayrı gösterilsin.
   - Eski kayıtlarda oy kanıtı yoksa "oy kaydı yok (eski konsey)" yazsın.
   - Tüm metinler Türkçe olsun.
5. **Aktarımı sürüme bağla** (`actions/chat-ops.cjs`)
   - `councilToBoard`, `councilToProject`, `councilSaveMarkdown`, `councilToNotebook` ve `councilToMemory` yalnızca `finalPlan` / `finalVersion` kullansın. Lider taslağı aktarılamasın.
   - `councilToBoard` kartın kaynak sürümünü `c.boardPlanVersion` olarak saklasın. Daha yeni sürüm varsa kartı kendiliğinden değiştirmesin, "kartı güncelle" seçeneği dönsün.
   - `partial` sonuçta panoya aktarım serbest olsun. `councilToMemory` ise sonucu gösterip ayrıca kullanıcı onayı istesin.
   - Markdown yazımı başarısız olursa plan ekranda kalsın, hata Türkçe gösterilsin.
6. **Konsey turlarında hook seçeneği** (`council.cjs` `normalizeContextOptions`/`updateTools`, `engine.cjs` ~856, `ui/council-view.js`)
   - `contextOptions.hooks` (boolean) ekle. Varsayılan mevcut davranış (açık) olsun.
   - Seçenek kapalıysa ajan spec'ine bir işaret geçsin. `engine.cjs` bu işaretle MCP ayarından bağımsız olarak `settings.disableAllHooks = true` yazsın.
   - Ayarlar panelinde bir anahtar olsun: "Tasarruf hook'ları (rtk, context-mode)".
7. **Plan kalitesi ve bağlam** (`council.cjs`)
   - `debatePrompt`, `synthesisPrompt` ve `approvalPrompt` kritik her bulgu için dosya veya sembol, etki ve doğrulama adımı istesin.
   - Sentez, her kritik itirazın nasıl karşılandığını ya da neden açık kaldığını yazsın.
   - `memoryBlock` ve `decisionsBlock` metni kelime ortasında kesmesin. Bunun için kelime sınırına geri çekilip "…" ekleyen bir `clipWords` yardımcısı yazılsın.
8. **Hafıza notunu düzelt** (`Katman Office/hafiza/index.json`, öneri akışıyla)
   - "Katman Claude ajanlarında global hook'lar kapalı" notu artık koda uymuyor. Gerçek davranışla güncellensin: hook'lar yalnızca `noMcp` iç çağrılarında kapalı.

## Test ve doğrulama
- `tests/council.test.cjs`, oylar:
  - Sıfır oy.
  - Bir onay ve bir motor hatası (`partial`, `consensus: false`).
  - `unknown` → kısa soru → `unknown` kalır, revizyon açılmaz.
  - Revizyondan sonra eski sürümün oyu sayılmaz.
  - Hata veren motor sonraki sürümde de eksik görünür.
  - Lider modunda aynı vakalar.
- `tests/council.test.cjs`, yeniden açma:
  - 6. turdan sonra yeniden açma, iki protokolde de yeni bir tartışma turu üretir.
  - Kullanıcı notu ilk istemde yer alır.
  - Durdurup devam etme çalışır.
- `tests/council.test.cjs`, eski kayıtlar:
  - `normalizeCouncils` oy alanı olmayan eski kayıtları bozmadan yükler.
  - Hook işareti spec'e ve context-inspector'a yansır.
  - `clipWords` doğru keser.
- Yeni `tests/council-ops.test.cjs`:
  - Lider v1 taslağı aktarılamaz.
  - Bayat kart için "güncelle" seçeneği döner.
  - `partial` sonuçta panoya aktarım yapılabilir, hafızaya kayıt onay ister.
  - Saf yardımcılar Electron dışında test edilebilmesi için dışa aktarılsın.
- Genel kontrol: `npm test`. Markdown testleri yazılabilir bir klasörde de çalıştırılsın (Codex'in gördüğü `EPERM` hatası ortamdan kaynaklanıyor).
- Ölçüm: `npm run package`, ardından paketli uygulamada Claude Code ve Codex ile iki protokol aynı konuda koşulsun.
  - Karşılaştırılacaklar: çözülen kritik itiraz sayısı, süre, raporlanan token kullanımı. Hook seçeneği açık ve kapalı ayrı ayrı denensin.
  - İstem küçültme ve tur sayısı kararı bu sonuçlara göre verilsin.

## Riskler
- Eski kayıtlarda `consensus: true` oy kanıtı içermiyor. Geçiş sırasında bu kayıtlar "oy kaydı yok" olarak gösterilmeli, sessizce `full` sayılmamalı.
- Sabit inceleyici listesi, kalıcı olarak çöken bir motor yüzünden tam uzlaşmayı imkansız hale getirebilir. `partial` sonuçla iş akışı (aktarım, kopyalama) açık kalmalı.
- `unknown` için ek soru ve yeniden açmadaki yeni tur bütçesi süreyi ve kota tüketimini artırır. Soru katılımcı ve sürüm başına en çok bir kez sorulmalı, tur sınırı korunmalı.
- Hook'ları kapatmak rtk ve context-mode tasarrufunu kaldırır. Varsayılan mevcut davranış kalmalı, karar ölçüm sonucuna göre verilmeli.
- `finalPlan` ile `draftPlan` ayrımı, `finalPlan`'ı okuyan tüm yerleri etkiler: aktarım işlemleri, arayüz, `writePlanFile`. Hepsi aynı işte güncellenmeli.

## Görüş ayrılıkları
Yok. Tek açık konu, hook seçeneğinin varsayılan değeri. Geçici olarak mevcut davranış (açık) seçildi. Ölçümden sonra kullanıcı karar verecek.

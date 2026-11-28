# Zihin Konseyi · Birleşik Taslak Planlar

**Konu:** zihin konseyi geliştirme



## 1. Plan · Claude Code (Claude Code)

## Özet

Zihin Konseyi çalışır durumda ve iyi test edilmiş. `council.cjs` (999 satır) iki modu (paralel, lider) uçtan uca yürütüyor; `tests/council.test.cjs` içinde 15 senaryo var. Baştan yazmaya gerek yok. Asıl açıklar şunlar: KARAR satırı eksik kalınca gereksiz revizyon açılıyor, konsey turlarında kullanıcının hook'ları ajanın kod okumasını bozuyor ve nihai plan panoya yapısız aktarılıyor. Kod dosyalarında değişiklik yapmadım. Okuma için `sed`/`grep` çalıştırdım, codegraph indeksini de tazelemiş olabilirim.

## Bulgular

**Akış (`council.cjs`)**
- Aşamalar: `planningPhase` → `gateAfterPlanning` → sıralı tartışma (`debatePrompt`) → `synthesisPrompt` → `approvalPrompt`. Onay en çok `MAX_APPROVAL_REVISIONS` kez yeniden yazılıyor.
- Lider modunda `leaderConsultPrompt` ve `leaderRevisePrompt` var. `hasFreshLeaderRevision` maxRounds sınırında boşa bir sentez turunu atlıyor (testli).
- `normalizeCouncils` yarım kalan konseyleri `stopped` olarak yüklüyor. Durdurup yeniden başlatınca planlar korunuyor (testli).

**1. Belirsiz karar itiraz sayılıyor.** `parseVerdict` KARAR satırını bulamazsa `'unknown'` döndürüyor. Onay aşamasında `votes.filter(v => v.verdict !== 'agree')` kullanılıyor, yani KARAR satırını unutan bir motor itiraz etmiş gibi sayılıyor. Moderatör de "itirazları" gidermek için planı boşuna yeniden yazıyor ve revizyon hakkı harcanıyor. Testler bu durumu kapsamıyor.

**2. Konsey turlarında hook'lar açık ve okumayı bozuyor.** `engine.cjs:854-856`'da hook'lar yalnızca `noMcp` iç çağrılarında kapanıyor (`disableAllHooks:true`). Normal ajan turlarında, konsey dahil, açık kalıyorlar. Bu oturumda bunu doğrudan yaşadım:
- context-mode hook'u ~4 KB'yi aşan `sed` çıktılarını bir arama taslağıyla değiştirdi. `council.cjs`'i okumak için komutları birkaç kez daha küçük aralıklarla yeniden çalıştırmam gerekti.
- Salt okunur konsey turunda bu doğrudan kalite ve token kaybı demek.
- Ayrıca hafızadaki "Katman Claude ajanlarında global hook'lar kapalı" notu artık koda uymuyor (bkz. Uyarı satırı).

**3. Panoya aktarma yapısız.** `actions/chat-ops.cjs` `councilToBoard` görev açarken `files: []`, `folders: []` veriyor. `councilToProject` da `files: []` gönderiyor. Oysa sentez biçimi "Uygulama adımları (dosya yollarıyla)" istiyor, yani yollar planda var ama göreve geçmiyor.

**4. Bağlam metni kelime ortasında kesiliyor.** `decisionsBlock` her kararı `str(…, 240)` ile kesiyor. Bu oturumun istemi "… erişim eng" diye yarım kaldı. Hafıza notları da yarım geldi ("`m.run"). Küçük ama ajanı yanıltabilir.

**5. Tartışma istemi katılımcı sayısıyla doğrusal büyüyor.** `debatePrompt` her turda şunları yeniden gönderiyor:
- tüm diğer planlar (her biri `PEER_TEXT_LIMIT` kadar),
- o turda önce konuşanlar (her biri 5000),
- kendi görüşü (5000).

Birleşik taslak dosyası (`draftMarkdownPath`) zaten var ama yalnızca yol olarak anılıyor.

**6. Test boşlukları.** Test adlarına göre `unknown` kararlı onay, `councilToBoard`/`councilToProject`/`councilSaveMarkdown` işlemleri ve hook ayarının konsey turuna yansıması test edilmiyor.

## Plan

1. **Belirsiz kararı ayrı ele al** (`council.cjs`, onay ve tartışma döngüleri)
   - `unknown` gelirse o katılımcıya bir kez kısa bir soru sor: "Yalnızca son satırı yaz: KARAR: KATILIYORUM / KARAR: İTİRAZ".
   - Yine `unknown` gelirse oyu "belirsiz" olarak kaydet. Revizyonu yalnızca açık `object` oyları tetiklesin.
   - Arayüzde (`ui/council-view.js`) "karar belirtmedi" rozeti göster.
2. **Konsey turları için hook anahtarı** (`council.cjs` `updateTools`/`normalizeContextOptions`, `engine.cjs` ~856)
   - Yeni bir `contextOptions.hooks` alanı ekle (varsayılan: konseyde kapalı).
   - Kapalıysa ajan özelliğine bir işaret geç. `engine.cjs` bu işaretle `settings.disableAllHooks = true` yazsın.
   - Ayarlar panelinde Türkçe bir anahtar olsun: "Tasarruf hook'ları (rtk, context-mode)".
3. **Planı panoya yapısal aktar** (`actions/chat-ops.cjs` `councilToBoard`, `councilToProject`)
   - `finalPlan` içinden "Uygulama adımları" bölümündeki göreli yolları çıkaran saf bir yardımcı yaz (örneğin `council.cjs` içinde `extractPlanFiles`).
   - Yardımcı yalnızca kök içinde var olan dosyaları kabul etsin, en çok ~50 yol.
   - Sonucu `files`/`folders` alanlarına koy. Electron dışı test için dışa aktar.
4. **Kelime sınırında kes** (`council.cjs` `decisionsBlock`, `clip` kullanımları)
   - Son boşluğa geri çekilip "…" ekleyen bir `clipWords` yaz. `memoryBlock` ve `decisionsBlock`'ta onu kullan.
5. **Tartışma istemini küçült** (`council.cjs` `debatePrompt`)
   - 2. turdan itibaren tüm akran planları yerine birleşik taslağın özetini ve yalnızca son turdaki değişiklikleri/itirazları gönder.
   - Tam metin isteyen ajan için taslak dosya yolunu "oku" talimatıyla birlikte ver.
6. **Testler** (`tests/council.test.cjs`, yeni `tests/council-ops.test.cjs`)
   - `unknown` → kısa soru → belirsiz oy, revizyon açılmıyor.
   - Hook ayarı spec'e yansıyor.
   - `extractPlanFiles` kök dışı yolları ve olmayan yolları reddediyor.
   - `clipWords`.
   - Ardından `npm test`.
7. **Hafızayı düzelt:** "global hook'lar kapalı" notunu koddaki gerçek davranışla değiştir.

Öncelik sırası: 1, 2 ve 6 (doğruluk) → 3 → 4 ve 5.

## Riskler ve dikkat edilecekler

- **Adım 2:** Hook'ları kapatınca rtk'nın token tasarrufu kaybolur. Bu yüzden varsayılanı kullanıcı seçebilmeli.
- **Adım 3:** Yol çıkarma sezgisel çalışır. Kök dışı ve symlink yollar reddedilmeli, `memory.cjs`'teki symlink reddiyle tutarlı olmalı.
- **Adım 5:** Özet bağlamı azaltır. Motorlar diğerlerinin argümanlarını kaçırabilir, bu yüzden önce bir ayarın arkasında denenmeli.
- **Adım 1:** Ek soru turu süre ve kota tüketir. Katılımcı başına en çok bir kez yapılmalı.
- Kayıtlı konsey verileri `normalizeCouncils` ile geriye dönük uyumlu kalmalı: yeni alanlar opsiyonel olsun.

## Açık sorular

- Hook'lar konseyde varsayılan olarak kapalı mı olsun, yoksa yalnızca isteğe bağlı mı?
- "Belirsiz" oy uzlaşmayı engellesin mi, yoksa çekimser mi sayılsın?
- Panoya aktarmada plan tek görev olarak mı kalsın, yoksa adımlar ayrı görevlere mi bölünsün?

Uyarı: Hook hafıza notu eskidi — engine.cjs:854-856 tasarruf hook'larını normal ajan turlarında (konsey dahil) açık bırakıyor; yalnız noMcp iç çağrılarında disableAllHooks:true #engine #hooks #konsey

## 2. Plan · Codex (Codex)

## Özet

Zihin Konseyi’nde geliştirmeye değer en önemli alan, sonucun güvenilirliği. İki protokol de plan üretebiliyor, ancak son onayda hiç oy gelmediği halde konseyin tam uzlaşma ilan edebildiğini sahte motorlarla doğruladım. Önce uzlaşmayı ve yeniden tartışmayı düzeltmeyi, ardından plan sürümlerini ve aktarım davranışını görünür kılmayı öneriyorum.

## Bulgular

- **İki protokolün temeli var.** Paralel mod bağımsız planları topluyor, sıralı tartışma yürütüyor ve ortak plan yazıyor. Ana Beyin modu lider taslağını diğer motorlara sırayla sunuyor. Her ikisi de aynı `CouncilManager` ve motor çalıştırıcısını kullanıyor. [council.cjs:513](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:513>), [main.cjs:472](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/main.cjs:472>)
- **Onay hesabı eksik oyları kaybediyor.** `finalPhase()` başarısız yanıtları süzüyor ve itiraz listesi boşsa uzlaşma ilan ediyor. Sahte Claude ve Codex koşusunda tek inceleyici son onayda hata verdi. Sonuç `done`, `consensus: true`, **0 onay** oldu. Ana Beyin yolu da yalnızca dönen yanıtlara bakarak “tüm inceleyiciler onayladı” diyebiliyor. [council.cjs:575](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:575>), [council.cjs:666](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:666>)
- **Yeniden tartışma, yeni bir tartışma turunu garanti etmiyor.** `reopen()` eski tur sayacını koruyor ve üst sınırı 6’da kesiyor. Konsey zaten 6. turdaysa iki protokol de yeni tartışma döngüsünü atlıyor. Kullanıcı notları son onay isteminde zaten var. Eksik olan, bu notlarla yeni bir tartışma turunun gerçekten açılması. [council.cjs:361](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:361>), [council.cjs:564](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:564>), [council.cjs:627](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:627>), [council.cjs:968](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:968>)
- **Arayüzdeki uzlaşma yüzdesi aşama ilerlemesini de içeriyor.** Sentez aşamasına `%78`, onay aşamasına `%88` atanıyor. Tamamlanan ama uzlaşmayan bir plan en az `%60` gösteriliyor. Ayrıca Ana Beyin’in ilk taslağı `finalPlan` alanına yazılıyor ve panoya veya hafızaya aktarım için bu alanın dolu olması yeterli. Panoya tekrar aktarım mevcut kartı döndürdüğü için kartın metni eski sürümde kalabiliyor. [ui/council-view.js:119](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/ui/council-view.js:119>), [council.cjs:541](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/council.cjs:541>), [actions/chat-ops.cjs:73](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/actions/chat-ops.cjs:73>)
- **Test durumu.** `node --test tests/council.test.cjs` çalıştırıldı. 16 testin 14’ü geçti. Markdown yazımını kapsayan iki test, geçici klasör oluştururken `EPERM` ile durdu ve dosya yazma adımına ulaşmadı. Gerçek motorlar ve paketli masaüstü akışı doğrulanmadı. Proje dosyalarında değişiklik yapılmadı. [tests/council.test.cjs:230](<C:/Users/Avsta/Documents/ChatGPT/ai ofis 3d  pixxel/tests/council.test.cjs:230>)

## Plan

1. **Son onayı plan sürümüne bağla.** `council.cjs` içinde iki protokol için ortak bir onay değerlendirmesi kullan. Her sürümün beklenen inceleyicilerini ve sonuçlarını kaydet. Yanıtsız, hatalı veya geçersiz oyları görünür tut. Tartışma oylarını nihai onay hesabına katma. Tek motorla tamamlanma, eksik onay, açık itiraz ve tam onay için ayrı sonuçlar üret. `tests/council.test.cjs` içine sıfır oy, kısmi yanıt ve revizyon sonrası eski oy vakalarını ekle.
2. **Yeniden tartışmaya bağımsız tur bütçesi ver.** `council.cjs` içinde her yeniden açılışı ayrı bir tartışma döngüsü olarak kaydet. Kullanıcının son notunu ilk yeni tartışma turuna ve son onaya taşı. Önceki planı karşılaştırma için koru. Tur ortasında durdurup devam etme davranışını da belirginleştir ve iki protokol için 6. turdan sonra yeniden açma testi ekle.
3. **Taslak, son plan ve aktarım durumunu ayır.** `council.cjs` ve `ui/council-view.js` içinde son tamamlanmış sürümü, üzerinde çalışılan taslağı ve geçerli sürümün oy durumunu göster. “Uzlaşma skoru” yerine aşamayı ve gerçek sonucu göster, örneğin “Son onay · 1/2 yanıt · 1 motor hata verdi”. `actions/chat-ops.cjs` içinde panoya ve hafızaya aktarımda kaynak sürümü denetle. Yeni sürüm çıktığında kullanıcıya mevcut kartı güncelleme seçeneği ver. Markdown yazımı başarısız olursa planı ekranda tut ve kaydın durumunu göster.
4. **Plan kalitesini gerçek vakalarla ölç.** `council.cjs` içindeki tartışma, sentez ve son onay istemlerinde kritik bulgu için dosya veya sembol, etki ve doğrulama adımı iste. Sentezde kritik itirazın nasıl karşılandığını ya da neden açık kaldığını göster. Önce sahte motorlarla regresyonları, ardından paketli Windows uygulamasında Claude Code ve Codex ile iki protokolü doğrula. Aynı konuda iki protokolün çözdüğü kritik itirazları, süresini ve raporlanan token kullanımını karşılaştır. Tur sayısı veya varsayılan protokol değişikliğini bu sonuçlara göre değerlendir.

## Riskler ve dikkat edilecekler

- Eski kayıtlardaki `consensus: true` değeri tek başına sürüm bazlı oy kanıtı sağlamıyor. Geçmiş kayıtlar açılabilmeli ve oy kanıtı eksikse arayüz bunu açıkça göstermeli.
- Onay eksiği olduğunda eldeki plan hâlâ işe yarayabilir. Planı incelemeye ve kopyalamaya açık tutmak, onay durumunu doğru göstermenin önünde engel oluşturmuyor.
- Ek turlar gecikmeyi ve token kullanımını artırabilir. Önce mevcut tur sınırlarıyla ölçüm alınmalı. Markdown yazımı da yazılabilir Windows ortamında ayrıca doğrulanmalı.

## Açık sorular

- Eksik onayla kapanan plan, kullanıcı sonucu gördüğünü onayladıktan sonra panoya aktarılabilsin mi? Önerim, panoya aktarıma izin vermek ve proje hafızasına “Karar” olarak kaydetmek için ayrıca kullanıcı onayı istemek.

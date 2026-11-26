# Vi3ecode / AgentSpace Raporunun Değerlendirmesi ve Katman İçin Uygulanabilir Plan

Tarih: 2026-11-26
Kaynak rapor: `C:\Users\Avsta\.gemini\antigravity\brain\90e24215-...\vi3ecode_agentspace_katman_rapor.md`
Yöntem: Rapordaki her "Katman'da yok" iddiası Katman kaynak koduyla karşılaştırıldı. `npm test` çalıştırıldı (454/454 geçti, ~37 sn).

---

## 1. Kısa Hüküm

- Rapor genel olarak iyi bir **fikir kataloğu**. Vi3ecode ve AgentSpace'in mimarisini anlatan bölümler (2 ve 3) faydalı, ama bunları ben doğrulayamadım; ikili/asar incelemesine dayanıyor.
- Katman hakkındaki iddiaların **çoğu doğru**, ama **birkaçı yanlış veya abartılı** (aşağıda tablo var). Yanlış olanlar öncelik sırasını değiştiriyor.
- Raporun P0 listesi "rakipte var, bizde yok" mantığıyla kurulmuş, **fayda/efor ve ölçüm** mantığıyla değil. Örneğin Lazy MCP Proxy P0 gösterilmiş, ama Katman zaten seçilmeyen MCP'leri `--strict-mcp-config` ile hiç başlatmıyor; kazanç ölçülmeden yüksek efor harcamak yanlış olur.
- 38 maddenin tamamı teknik olarak yapılabilir, ama **hepsi yapılmamalı**. Aşağıda her madde için "yap / sonra / şimdilik yapma" kararı var.
- Raporun gözden kaçırdığı en önemli nokta: maddelerin yarısı (izin kartları, karar kartları, dinamik delegasyon, Kanban senkronu, ajan danışması) **tek bir ortak altyapıya** bağlı: Katman'ın kendi yerel MCP köprüsü. Bunu bir kez kurmak, beş-altı maddeyi aynı anda açar (bkz. Bölüm 4, A4).

---

## 2. Raporun Doğruluk Denetimi (Katman İddiaları)

| Madde | Rapordaki iddia | Koddaki gerçek durum | Sonuç |
| :--- | :--- | :--- | :--- |
| N1 / B1 / E2 | Sıcak havuz yalnızca Claude için | `session-pool.cjs:179` yalnızca `agent.engine === 'claude'` için havuz açıyor (en fazla 4 oturum, 12 dk TTL). Codex `exec resume`, OpenCode `--session` ile oturum devamı var ama süreç her mesajda soğuk başlıyor. | **Doğru** |
| N1 ek | Codex app-server kullanılmıyor | Katman zaten `codex app-server` ile JSON-RPC konuşuyor (`engine.cjs:406`, `483`, `1743`; envanter ve sıkıştırma için). Yani sıcak havuz için protokol altyapısı **hazır**. | Rapor eforu **olduğundan büyük** gösteriyor |
| N3 / B3 | "Yalın Kodlama yalnızca MCP'leri kapatır, skill filtrelenemez" | `engine.cjs:653/668`: `skills:*` kapalıysa `--disable-slash-commands` ekleniyor. `--setting-sources user` yalnızca katalog sorgusu (`engine.cjs:508`) ve asistan oturumunda (`assistant-session.cjs:38`) kullanılıyor, normal sohbette değil. Üst dizin `CLAUDE.md` sızıntısına karşı koruma yok. | **Kısmen yanlış** |
| N4 | Çalışan tura yönlendirme yok, "Şimdi gönder" turu iptal ediyor | `normal-chat.cjs:649 sendNow`: tur çalışıyorsa `abort()` + `preemptNext`. | **Doğru** |
| N5 | CLI'lar "çoğunlukla tam yetki" modunda | Erişim seviyesine göre değişiyor: Claude `plan / acceptEdits / bypassPermissions` (`engine.cjs:624`), Codex `read-only / workspace-write / danger-full-access` (`engine.cjs:604`). Sohbet içi etkileşimli izin kartı ise gerçekten yok. | **Abartılı**, ama eksik doğru |
| N7 | Her güncellemede tam `snapshot()` gönderiliyor | `main.cjs:317 sendState`: 100 ms throttle ile **tüm** durum (tüm `normalChats` mesajları dahil) renderer'a gidiyor. Senin makinede bir proje dosyası **1,48 MB** (`office-439632d5...json`). Akış sırasında saniyede ~10 kez bu boyutta yapı klonlanıyor. | **Doğru ve ölçülebilir**, rapordaki P1 bence **P0** |
| B4 / E5 | Canlılık / takılma katmanı yok | `engine.cjs:1056-1062`: 2 dk sessizlikte "Uzun süren işlem" uyarısı, araçta 6 dk / düşünmede 8 dk sessizlikte süreç sonlandırma, 15 dk araç sert sınırı, Antigravity için 20 sn onay-bekleme kurtarma (`isHeadlessApprovalWait`). Eksik olan: bu bilginin ofiste/rozette görünür bir "sağlık durumu" olarak gösterilmesi ve hook tabanlı kesin sinyal. | **Kısmen yanlış** |
| B7 / E1 | Worktree yalnızca Normal Sohbet için | `worktree.cjs` (52 satır) oturum bazlı; `office.cjs:332 workdir()` oturuma bağlı. Ekip işleri aynı klasörde koşuyor, çakışma yalnızca görev metnindeki dosya adlarından (`team-exec.cjs:31 fileMentions`) tahmin ediliyor. Önemli: `worktree.cjs` için birleştirme, çakışmada geri alma ve kirli klasör reddi **testleri zaten var ve geçiyor**. | **Doğru**, altyapı hazır |
| B8 | Bayat not tespiti yok | `gardener.cjs:19 stalePaths`: notta geçen dosya yolları artık yoksa "stale" olarak işaretleniyor ve arşiv önerisi yapılıyor. Vektör arama gerçekten yok (`memory.cjs:77 rank` anahtar kelime puanlaması). | **Kısmen yanlış** |
| E4 | Yalnızca çıkış kodu + timeout + 1 yeniden deneme | `team-exec.cjs:53` geçici hata deseni + 1 yeniden deneme doğru. Ama ek olarak `qaVerdict` + `runProjectTest` sahte "geçti" koruması ve `gitSnapshot` ile dosya değişikliği izleme var. Ekran/olay bazlı teşhis yok. | **Büyük ölçüde doğru** |
| E9 | Sabit `maxParallel` = 3, kota %90 kuralı | `team-exec.cjs:43`: `DEFAULT_MAX_PARALLEL=3`, `QUOTA_SERIAL_PCT=90`. | **Doğru** |
| E5 ek | Hook entegrasyonu yok | Doğru, hatta Katman bilinçli olarak `disableAllHooks:true` veriyor (`engine.cjs:645`). Hook eklenecekse bu ayarla birlikte tasarlanmalı. | **Doğru** |
| Bölüm 1 | 35 modül, 82 UI dosyası, 222 IPC, 454 test | 35 `.cjs`, 82 `ui/` dosyası, `main.cjs` içinde 220 `case`, 454 test geçiyor. | **Doğru** (IPC sayısı yaklaşık) |

Rapordaki CLI bayrakları hakkında not: `--setting-sources`, `--permission-prompt-tool`, `--input-format stream-json`, `codex app-server` gerçek ve Katman'da kısmen kullanılıyor. Rapordaki `--no-skills`, Codex app-server'da tur ortası "steer" metodu, OpenCode/Antigravity için ACP modu gibi ayrıntıları **ben doğrulamadım**; uygulamaya geçmeden önce her CLI'nın güncel sürümünde `--help` ile kontrol edilmeli.

---

## 3. Madde Madde Fizibilite ve Yeniden Önceliklendirme

Efor: D (düşük, 1 gün altı), O (orta, 1-3 gün), Y (yüksek, 1 hafta+).
Karar: **Yap** (yakın vade), **Sonra** (altyapı oturunca), **Yapma** (şimdilik, gerekçeli).

### 3.1 Normal Sohbet

| # | Yapılabilir mi? | Efor | Karar | Gerekçe / Nasıl |
| :--- | :--- | :--- | :--- | :--- |
| N1 Codex/ACP sıcak havuz | Evet | O | **Yap (Codex)** | Codex app-server JSON-RPC zaten konuşuluyor. `session-pool.cjs` arayüzüne Codex sürücüsü eklenir. OpenCode/Antigravity ACP desteği önce doğrulanmalı. Önce A2 (ölçüm) ile kazancı gör. |
| N2 Lazy MCP Proxy | Evet ama kırılgan | Y | **Yapma (şimdilik)** | Seçilmeyen MCP zaten başlamıyor. Proxy; OAuth'lu/HTTP MCP'ler, dinamik araç listeleri ve sırlarla uğraşmak zorunda. Ölçüm "MCP açılışı gerçekten darboğaz" derse tekrar bak. |
| N3 Skill ve üst dizin izolasyonu | Evet | D | **Yap** | Yalın modda normal sohbete de `--setting-sources` seçeneği; üst dizin talimatlarının ajan kimliğini ezmemesi için sistem istemine "proje bağlamı, kimlik değil" çerçevesi. Not: `user` kaynağını kapatmak kullanıcının eklenti skill'lerini de kapatır; bu bir seçenek olmalı, varsayılan değil. |
| N4 Tur ortası yönlendirme | Muhtemelen | D-O | **Yap (deneyerek)** | Claude havuz oturumunda stdin zaten açık. Çalışan tura yeni `user` mesajı yazıldığında CLI'nın davranışı (araya alma mı, sıraya koyma mı) küçük bir deneyle görülmeli. Çalışıyorsa "Yönlendir" düğmesi, iptal eden "Şimdi gönder"in yanına eklenir. |
| N5 İzin / elicitation kartları | Evet (Claude) | O-Y | **Sonra** | `--permission-prompt-tool` bir MCP aracı ister. A4 (Katman MCP köprüsü) kurulunca neredeyse bedava gelir. |
| N6 Çoklu hesap, limitte geçiş | Teknik olarak evet | O | **Yapma (şimdilik)** | `CLAUDE_CONFIG_DIR` / `CODEX_HOME` ile profil ayrımı mümkün. Ama limitleri aşmak için birden çok hesap kullanmak sağlayıcı kullanım şartlarına aykırı olabilir; önce şartlar kontrol edilmeli. Reset saatinde otomatik devam (`quota.cjs` zaten reset saati ayrıştırıyor) ise **yapılmalı** ve kolay. |
| N7 Delta IPC + donma izleyici | Evet | D-O | **Yap (ilk iş)** | Ölçülebilir en büyük performans kazancı. Akış metni ve adım kartları için ayrı hafif bir kanal (`chat-delta`), tam `snapshot()` yalnızca yapısal değişikliklerde. Donma izleyici: ana süreçte `setInterval` sapması ölçümü, birkaç satır. |
| N8 Önizleme kartı | Evet | O | **Sonra** | Electron `WebContentsView` ile gömülü önizleme. Ekran karesi `capturePage()` ile. |
| N9 CLI oturumu içe aktarma | Evet | D-O | **Yap** | Claude oturumları `~/.claude/projects/<klasör>/*.jsonl`, Codex `~/.codex/sessions` altında. Listele, proje eşle, `nativeSessionId` olarak ata, `--resume` ile devam et. Kullanıcıya doğrudan değer. |
| N10 Otomatik model yönlendirici | Evet | O | **Yapma** | Yanlış yönlendirme kaliteyi sessizce düşürür. Mesaj başına maliyet dökümü ise (kullanım verisi zaten ayrıştırılıyor) **Sonra** yapılabilir. |
| N11 Canlı terminal | Kısmen | D | **Yap (basit hali)** | `-p` modundaki oturuma TUI olarak bağlanılamaz. Ama "Terminalde aç" düğmesi, mevcut node-pty terminalinde `claude --resume <id>` çalıştırır. Bir düğme, büyük kazanç. Aynı oturuma iki süreç aynı anda yazmamalı: sohbet çalışırken düğme pasif olmalı. |
| N12 Dallanma ağacı + arama | Evet | O | **Sonra** | Tam metin arama JSON üzerinde basit bir tarama ile başlayabilir. Görsel ağaç düşük öncelik. |
| N13 SQLite | Evet | Y | **Yapma (şimdilik)** | Yerel modül (better-sqlite3) Electron paketlemesinde yeniden derleme ister. Önce A3 (durum dosyasını bölme) aynı sorunun çoğunu çözer. |

### 3.2 Bireysel Ajan

| # | Yapılabilir mi? | Efor | Karar | Gerekçe / Nasıl |
| :--- | :--- | :--- | :--- | :--- |
| B1 | = N1 | | | |
| B2 Ajana özel MCP/skill matrisi | Evet | D-O | **Yap** | Normal Sohbet'teki "Araçlar & MCP + Yalın" penceresi ajan profiline taşınır; `engine.cjs` zaten `disabled` listesiyle çalışıyor. |
| B3 | = N3 | | | |
| B4 Sağlık durumu | Evet | D | **Yap** | Zamanlayıcılar zaten var; eksik olan görünürlük. `onActivity` bilgisini ajan kartında / 3D ofiste rozet olarak göster ("Sessiz 3 dk", "İzin bekliyor"). |
| B5 Yapılandırılmış soru/karar kartı | Evet | O | **Yap** | MCP'siz başlanabilir: ajan yanıtında belirli bir JSON bloğu (`katman-soru`) çıkarırsa kart olur; zorunlu öneri + gerekçe, geri alınamaz işlemde varsayılanla ilerleme yasağı. Mevcut `Karar:` satırı ayrıştırma deseniyle aynı mantık. Sonra A4'e taşınır. |
| B6 Rutinler | Evet | O | **Sonra** | Uygulama açıkken çalışan basit zamanlayıcı. Uygulama kapalıyken çalışmaz; bunu kullanıcıya açık söylemek gerekir. |
| B7 Ajana worktree | Evet | D | **Yap** | `worktree.cjs` ve testleri hazır; ajan görevine `session` bağlamak yeterli. E1 ile birlikte yapılmalı. |
| B8 Hibrit bellek | Kısmen | O-Y | **Kısmen yap** | Bayatlık zaten var. Anahtar kelime puanlamasını BM25'e çevirmek ucuz ve iyi. Vektör embedding yerel model veya API ister: **Yapma**. Ajana özel hafıza katmanı **Sonra**. |
| B9 Ajan danışması | Evet | O | **Sonra** | A4 köprüsüyle `ask_agent` aracı olarak. |
| B10 Otomatik skill önerisi | Evet | O | **Yapma (şimdilik)** | Hafıza bahçıvanı (gardener) olgunlaşınca doğal uzantısı olur. |
| B11 Tarayıcı / CUA | Evet | Y | **Yapma** | Güvenlik yüzeyi büyük, kullanıcı isteği yok. Harici MCP ile zaten mümkün. |

### 3.3 Ekip Modu

| # | Yapılabilir mi? | Efor | Karar | Gerekçe / Nasıl |
| :--- | :--- | :--- | :--- | :--- |
| E1 İş başına worktree + merge | Evet | O | **Yap (ekipte ilk iş)** | En değerli ekip maddesi: şu an paralel üyeler aynı klasörde birbirini ezebilir. Plan: yazma yetkili her iş için `worktree.create`, dalga bitince sırayla `merge`; çakışmada iş lidere revizyon olarak döner. `git merge-tree --write-tree` ön kontrolü git 2.38+ ister; yoksa mevcut "merge + abort" yolu yeterli. Dikkat: worktree'de `node_modules` yok; Windows'ta junction ile bağlanmalı, yoksa üyelerin test komutları kırılır. Bu yapılınca `splitConflicts` yalnızca bir yedek önlem olur ve paralellik artar. |
| E2 | = N1 | | | |
| E3 Lider bağlam tazeleme | Evet | D-O | **Sonra** | Katman'da lider zaten ayrı turlarda çalışıyor. İnceleme turunu özetle yeni oturumda başlatmak basit bir ilk adım. |
| E4 Süpervizör | Evet | O | **Kısmen yap** | Hata sınıflandırma (kota / zaman aşımı / izin / boş çıktı) ve "dosya değişikliği yok ama başarılı dedi" kontrolü (`gitSnapshot` zaten var). Ekran tamponu analizi PTY gerektirir: **Yapma**. |
| E5 Hook / kalp atışı | Evet | O | **Sonra** | `--settings` ile yalnızca Katman'ın kendi Stop/Notification hook'u verilebilir; `disableAllHooks` ile çakışmaması tasarlanmalı. |
| E6 Dinamik delegasyon + oda | Evet | Y | **Sonra** | Mimari değişiklik. Ara adım: liderin inceleme turunda `validatePlan`'dan geçen ek iş üretebilmesi (DAG'a ekleme). Tam hali A4 ile. |
| E7 Derinlik yönlendirme | Evet | D | **Yap** | Düşük efor, yüksek kazanç. Plan onayına "Sen tek başına yap" seçeneği; kısa/basit mesajlarda lider tam plan yerine doğrudan yanıt verebilir. |
| E8 Ekip karar panosu | Evet | O | **Yap (B5 ile)** | Aynı kart altyapısı; paralel üyeler karar beklerken diğerleri bloklanmaz. |
| E9 Kaynak yöneticisi | Evet | D | **Yap** | `os.freemem()` ile paralel tavanı daraltma ve "15 sn'de 3 çökme" kesicisi, birkaç satırlık değişiklik. |
| E10 | = N6 | | | |
| E11 Otomatik ekip kurma | Evet | O | **Yapma (şimdilik)** | Kullanıcı kontrolündeki şablonlar yeterli. |
| E12 Tur diff inceleme | Evet | O | **Sonra** | E1 sonrası her iş bir branch olacağı için `git diff` ile doğal olarak gelir. |
| E13 Kanban MCP senkronu | Evet | O | **Sonra** | A4 köprüsüyle. |
| E14 Üye bazlı maliyet | Evet | D | **Sonra** | Kullanım verisi tur bazında zaten toplanıyor; üyeye göre gruplamak yeterli. |

---

## 4. Raporda Olmayan, Eklenmesi Gereken Maddeler

**A1. `main.cjs` bölünmeli (önce bu).** `main.cjs` 4.239 satır ve `action` içinde 220 `case` var; `assistant.cjs` 2.559, `engine.cjs` 1.800 satır. Rapordaki 38 maddenin çoğu bu dosyalara yeni dallar ekleyecek. Önce `action` switch'ini alan bazlı modüllere (sohbet, ekip, hafıza, kanban, terminal, ayarlar) ayırmak, sonraki her işi hem hızlandırır hem çakışma riskini düşürür. Davranış değişmez; mevcut 454 test güvence verir.

**A2. Önce ölç, sonra optimize et.** Rapordaki "4-10 sn MCP gecikmesi", "her mesajda soğuk başlangıç maliyeti" gibi rakamlar ölçülmemiş. Her turda motor bazında `süreç başlatma -> ilk olay -> ilk token -> bitiş` sürelerini kaydeden küçük bir telemetri (yerel, dışarı gönderilmeyen) ve basit bir panel. N1 ve N2'ye girip girmeme kararı bu verilerle verilmeli.

**A3. Ofis durum dosyasını bölmek (SQLite'tan önce).** En büyük proje dosyası 1,48 MB ve her kayıtta tamamı yeniden yazılıyor (`main.cjs:269`). Normal sohbetleri sohbet başına ayrı dosyalara (`chats/<id>.json`) taşımak, yazma maliyetini ve bellek kullanımını SQLite geçişinin eforunun küçük bir kısmıyla düşürür. N7 (delta IPC) ile birlikte yapılırsa ikisi birbirini tamamlar.

**A4. Katman yerel MCP köprüsü (ortak altyapı).** Katman'ın çalıştırdığı CLI'lara `--mcp-config` ile eklenen tek bir küçük stdio MCP sunucusu; ana süreçle yerel bir kanal (named pipe veya `127.0.0.1` + tek kullanımlık bilet) üzerinden konuşur. Bu tek parça şunları açar:
- N5: `--permission-prompt-tool` ile sohbet içi izin kartı
- B5 / E8: yapılandırılmış soru ve karar kartları (metin ayrıştırma yerine)
- E6: liderin koşu sırasında iş eklemesi / geri çekmesi
- E13: üyelerin Kanban kartlarını güncellemesi
- B9: ajanlar arası danışma

Güvenlik notu: köprü yalnızca yerel bağlantı kabul etmeli, bilet her oturum için yeni üretilmeli, araçlar ajanın erişim seviyesine (`profiles.cjs accessOf`) göre filtrelenmeli. Bu kısım yazılınca güvenlik incelemesinden geçmeli.

**A5. "Terminalde aç" hızlı kazancı.** N11'in tam hali yerine, sohbetin `nativeSessionId`'si ile mevcut node-pty terminalinde `claude --resume` / `codex resume` başlatan tek düğme. Kullanıcı CLI'ın kendi arayüzüne anında geçebilir.

**A6. Hukuki ve etik sınır.** Rapordaki modül adları ve davranışlar fikir kaynağı olarak kullanılabilir. AgentSpace `app.asar` içeriği veya Vi3ecode ikilisinden kod, metin, şema veya varlık kopyalanmamalı; her şey Katman'da sıfırdan, Katman'ın kendi tarzında yazılmalı. Çoklu hesapla limit aşma (N6/E10) için sağlayıcı şartları kontrol edilmeli.

**A7. Smoke testleri tek komuta bağlamak.** `*-smoke.cjs` testleri `npm test` dışında. Büyük değişikliklerden (N7, E1, A1) sonra paketleyip smoke çalıştıran bir `npm run smoke` betiği, gerilemeyi erken yakalar.

---

## 5. Önerilen Yol Haritası

Raporun 12 adımlık planı yerine, ölçüme ve ortak altyapıya dayanan daha kısa bir sıra:

### Faz 1: Temel ve hızlı kazançlar
1. **A1** `main.cjs` alan bazlı bölme (davranış değişmeden, testler yeşil kalarak)
2. **N7 + A3** delta akış kanalı + durum dosyasını bölme + donma ölçümü
3. **A2** motor bazlı süre telemetrisi
4. **E1 + B7** iş başına / ajan başına worktree ve sıralı merge
5. **E7** "Sen tek başına yap" ve basit mesajda tam plan atlama
6. **E9** RAM tabanlı paralel tavan + çökme fırtınası kesici
7. **N3 + B2** yalın profil ve skill izolasyonu, ajan profiline MCP/skill matrisi

### Faz 2: Etkileşim ve hız
8. **N4** tur ortası yönlendirme (deneyle doğrulanırsa)
9. **N1** Codex app-server sıcak havuzu (A2 verisi kazancı gösterirse)
10. **B5 + E8** soru/karar kartları (önce metin protokolü)
11. **N9 + A5** CLI oturumu içe aktarma ve "Terminalde aç"
12. **B4** ajan sağlık rozeti, **E4** hata sınıflandırma
13. Kota reset saatinde otomatik devam

### Faz 3: Ortak altyapı ve olgunluk
14. **A4** Katman MCP köprüsü, ardından N5, E6, E13, B9 bu köprü üzerine
15. **N8** önizleme kartı, **E12** tur diff inceleme, **N12** arama
16. **B6** rutinler, **E3** lider tazeleme, **B8** BM25

Bilinçli olarak dışarıda bırakılanlar: N2 (Lazy MCP, ölçüm gerektirmedikçe), N10 (otomatik model yönlendirici), N13 (SQLite), B10, B11, E11, çoklu hesap geçişi.

---

## 6. Doğrulanamayanlar ve Riskler

- Vi3ecode ve AgentSpace hakkındaki tüm ayrıntılar (modül adları, eşik değerleri, satır sayıları) rapordan alındı, tarafımdan doğrulanmadı.
- N4 (tur ortası yönlendirme) Claude CLI'ın stream-json davranışına bağlı; denemeden kesin söylenemez.
- Codex app-server'ın tur ortası yönlendirme metodu ve OpenCode/Antigravity ACP desteği CLI sürümüne bağlı; doğrulanmadı.
- N7'deki performans etkisi dosya boyutundan tahmin edildi; gerçek donma süresi A2 / donma ölçümüyle doğrulanmalı.
- Smoke testleri çalıştırılmadı; yalnızca `npm test` (454/454) çalıştırıldı.

Karar: Rapor Değerlendirmesi: Önce ölçüm ve ortak altyapı, sonra özellik; Lazy MCP, SQLite ve otomatik model yönlendirici şimdilik ertelendi. #mimari #yolharitasi
Ders: Rakip Rapor Doğrulaması: Dış raporlardaki "Katman'da yok" iddiaları kodla doğrulanmadan önceliğe çevrilmemeli; gardener bayatlık ve engine sessizlik izleyicisi zaten vardı. #surec

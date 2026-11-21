# Proje Hafızası, Bahçıvan ve Araçlar — Uygulama Planı

Kaynak istek: `katman-office-proje-havuzu-hafiza-mcp-gelistirme-plani.md`
Durum: Onaylandı (2026-11-19). 6 ek önerinin hepsi kabul edildi (bkz. §5). Sıra F1 → F6.

## Kullanıcı kararları

- Kapsam: **tam referans tasarım**: Notlar, Gelen kutusu, Graf (notlar), Arşiv, Aktif paneli, enjeksiyon aç/kapa, token ölçümü, Bahçıvan ve Özet.
- Araçlar: önce **mevcut kurulum algılanır**. Global kurulu araç "Kurulu" sayılır, hata vermez ve o kurulumla çalışılır. Yeniden kurulmaz. Kurulu değilse kullanıcı uygulama içinden **proje bazlı** kurabilir. Katman, CLI config dosyalarına (`~/.claude.json`, `~/.codex/config.toml` …) **yazmaz**, yalnız okur.
- Yerleşim: sol alttaki **Motorlar** butonu **Araçlar** olur. Tıklanınca bir pencere açılır. Sekmeler: Motorlar, Kod araçları, MCP sunucuları. Hafıza penceresindeki "Eklentiler" sekmesi buraya taşınır.
- Bahçıvan: **otomatik AI bakımı yok**. Yalnız **hatırlatıcı** olur: 25 yeni not ya da 14 gün dolunca rozet çıkar. Analizi kullanıcı başlatır. "Analiz Et" öncesinde "Yapay zekâ ile yapılır, sağlayıcı ücreti doğabilir" uyarısı görünür. Plan onaylanmadan hiçbir not değişmez.
- Görseller yalnız yol göstericidir. Mevcut tasarım dili (koyu tema, sarı vurgu) korunur.

## 0. Mevcut durum (kod incelemesi)

| Konu | Şu an | Yer |
|---|---|---|
| Depolama | `<proje>/Katman Office/hafiza/index.json` + üretilen `MEMORY.md`. Symlink reddi. tmp+rename yazımı. | `memory.cjs:3-21` |
| Not şeması | `id, title(120), body(24000), type, task, source, status(active/pending/archive/rejected), time`. 8 tür. Etiket, kapsam, güven, yazar ve bağlantı alanı yok. | `memory.cjs:2,28` |
| Proje ayrımı | Her proje kendi klasöründe. `root()` aktif projeyi seçer. Global hafıza yok. | `main.cjs` `memory.*(root())` |
| IPC | `memory`, `memoryAction` (init/add/auto/status), `memoryFolder`, `memoryGraph`, `memoryPlugins`, `memoryTool`, `memoryMcp` | `main.cjs:212-226` |
| Enjeksiyon | `memory.context`: kelime eşleşmesiyle en iyi 6 not, her biri 600 karakter. Yalnız `m.active` ile açılır. Ayrı enjeksiyon bayrağı ve token bütçesi yok. Skor 0 olsa bile son 6 not eklenir. | `memory.cjs:30`, `office.cjs:145` |
| Yakalama | Takım dışı turlara `Karar:`/`Ders:` talimatı eklenir. Görev sonunda `suggest`, kararları ve rapor satırlarını `pending` olarak kaydeder (`auto` açıksa `active`). | `office.cjs:146`, `memory.cjs:31-32`, `main.cjs:205` |
| Hafızaya kaydet | Sohbet yanıtında `replyMemory` → başlık/metin modalı → `add` | `ui/app.js:362`, `ui/memory.js` |
| Takım lideri | Hafızada özel rolü yok. Takım turları `Karar:` talimatı almaz. | `office.cjs:146` |
| UI | `ui/memory.js` modalı. Sekmeler: Notlar, Gelen kutusu, Hafıza grafiği, Arşiv, Bugün, Eklentiler. Graf sekmesi **kod indeksini** çizer, notları değil. | `ui/memory.js:6,12-24,35` |
| 3D graf | `bindGraph` (en çok 360 düğüm, 1800 kenar) | `ui/note-graph.js`, `memory-tools.cjs:32-43` |
| Bahçıvan / Özet / token ölçümü / dışa aktarma | **Yok** | — |
| Araçlar | `rtk, graft, codegraph, codebase-memory-mcp, graphify`. Önce proje kopyası aranır, sonra PATH (`find`). Kurulum proje içine yapılır. Sürüm ve güncelleme kontrolü yok. | `memory-tools.cjs:3-65` |
| Araç–ajan bağı | Yalnız metin rehberi ("Project tools: …"). MCP kaydı yok. | `memory-tools.cjs:16-23`, `office.cjs:153` |
| CLI envanteri | Codex/Claude/Gemini/OpenCode MCP, eklenti ve yetenekleri okunur. Ajan formunda seçim yapılır. | `engine.cjs:33-102`, `ui/forms.js:76-82` |
| Kenar menü | STÜDYO / ÇALIŞMA / PROJE grupları + altta Motorlar, Proje aç. Kaydırılabilir. | `ui/index.html:6-8`, `ui/app.js:13-17`, `ui/style.css:3` |
| Testler | `memory.test.cjs` (1 test), `memory-smoke.cjs`, `knowledge-smoke.cjs`. `memory-tools.cjs` için birim test yok. | `tests/` |

**Bulunan hatalar**
- `suggest`, satırı etiketiyle birlikte kaydediyor ("Karar: …"). Tekrar anahtarı ise etiketsiz.
- `memory.read` bozuk `index.json` dosyasında hata fırlatıyor.
- `install()` için kilit yok. Çift tıklama kurulumu iki kez başlatabilir.
- `find()` `.ps1` uzantısını ve göreli PATH girdilerini kaçırıyor. Örnek: `~/cbm/codebase-memory-mcp.exe` PATH dışında kalıyor.
- Araçlar ancak "Hafızayı başlat" sonrası yönetilebiliyor.
- `ui/memory.js:41` içinde ölü `data-enabled` kontrolü var.

**Korunacaklar**
- Proje içi depolama yolu.
- tmp+rename yazımı ve symlink reddi.
- Onaylı kayıt (pending → active).
- Tekrar önleme.
- Görev sonu otomatik indeksleme (`autoIndexes`).
- `memoryMcp` (HTTPS, ad tekilliği).
- Mevcut smoke test seçicileri (`[data-action=memory]`, `[data-tool=rtk]`). Değişirse testler de güncellenir.

## 1. Hedef akış

```mermaid
flowchart TD
  A[Proje seçilir] --> B[Proje hafızası penceresi]
  B --> C{Hafıza başlatıldı mı?}
  C -- Hayır --> D[Hafızayı başlat]
  D --> E
  C -- Evet --> E{Enjeksiyon açık mı?}
  E -- Evet --> F[İlgili notlar token bütçesiyle tura eklenir + ölçüm]
  E -- Hayır --> G[Notsuz tur]
  F --> H[Bireysel sohbet / takım turu]
  G --> H
  H --> I[Karar/Ders satırları, kararlar, Hafızaya kaydet]
  I --> J[Gelen kutusu: yazar, güven, etiket]
  J -- Kabul --> K[Notlar + MEMORY.md]
  J -- Reddet --> L[Reddedildi]
  K --> M{25 yeni not / 14 gün?}
  M -- Evet --> N[Bahçıvan rozeti: bakım zamanı]
  N --> O[Kullanıcı Bahçıvanı açar, ücret uyarısı]
  O --> P[Analiz Et: AI bakım planı JSON]
  P --> Q[Önizleme: birleştir/arşiv/etiket/sır]
  Q -- Onay --> R[Yedek al + uygula]
  Q -- Vazgeç --> K
  R --> S[Sonuç + Arşivden geri al]
```

```mermaid
flowchart TD
  T[Araçlar penceresi, Kod araçları sekmesi] --> U{Araç algılandı mı?}
  U -- Global --> V[Kurulu · global · sürüm]
  U -- Proje --> W[Kurulu · proje · sürüm]
  U -- Yok --> X[Eksik: Projeye kur]
  X --> W
  V --> Y[Projeye bağla]
  W --> Y
  Y --> Z[İndeksle / Yeniden indeksle, ilerleme]
  Z --> AA[Graf/Rapor görüntüle: graft, graphify]
  V --> AB[Güncelleme kontrolü: elle]
  AB -- Güncelleme var --> AC[Komutu göster / proje kurulumunu güncelle]
```

## 2. Fazlar

### F1 — Hafıza veri modeli ve sağlamlık (`memory.cjs`)
- Şemaya yeni alanlar eklenir:
  - `tags[]` (≤8, küçük harf)
  - `scope` (`proje` | `oturum`)
  - `confidence` (0–100)
  - `author {engine, agent, role}`
  - `links[]` (not id)
  - `updated`, `archivedAt`
  - `uses` (enjeksiyon sayacı)
- Eski notlar okunurken varsayılanla tamamlanır. Ayrı bir migrasyon gerekmez.
- `index.json` şu alanları kazanır:
  - `inject` (bool, `active` alanından ayrı)
  - `stats {turns, notesInjected, tokensInjected, lastTurn}`
  - `garden {lastRun, notesAtLastRun}`
- Hata düzeltmeleri:
  - `suggest` etiketsiz gövde kaydeder.
  - Bozuk `index.json` için `.bak` yedeği alınır ve boş durumla açılır. Kullanıcıya uyarı gösterilir.
- Yeni `memoryAction` işlemleri:
  - `edit` (başlık, gövde, tür, etiket)
  - `restore` (arşivden geri al)
  - `bulk` (çoklu kabul/ret)
  - `inject` (aç/kapa)
  - `export` (MEMORY.md + JSON, kaydet diyaloğu)
- Test: `memory.test.cjs` dosyasına migrasyon, edit/restore/bulk, bozuk dosya ve etiket temizliği testleri eklenir.

### F2 — Enjeksiyon, ölçüm ve takım hafızası (`memory.cjs`, `office.cjs`)
- `context(project, query, {budget})` seçimi:
  - Skor kaynakları: başlık, etiket ve gövde eşleşmesi.
  - Tür ağırlığı: Uyarı ve Karar notları önce gelir.
  - Skor 0 olan not eklenmez.
  - Token bütçesi varsayılan ~1200 tokendır (karakter/4 tahmini).
  - Dönüş değeri `{text, ids, tokens}` olur.
- `turn()` her turda `stats` ve `uses` sayaçlarını artırır. Enjeksiyon kapalıysa bağlam eklenmez.
- **Ölçüm dürüst olur.** "Enjekte edilen not/token, tur sayısı ve en çok kullanılan notlar" gösterilir. "Tasarruf" sayısı uydurulmaz, yalnız ölçülen veri gösterilir.
- Takım modu:
  - Lider plan turunda hafıza bağlamı alır ve `Karar:` talimatını görür.
  - Üye turları yalnız kendi işiyle ilgili notları alır (iş başlığı + açıklama sorgusu).
  - Üye önerileri `author.role` ile Gelen kutusuna düşer.
  - Liderin son raporundaki `Karar:` satırlarının güveni yüksek olur (lider koordinasyonu). Onay yine kullanıcıdadır.
- Ajan esnekliği: talimat "kalıcı değeri olan karar, ders, uyarı veya proje bilgisini istediğin türle yaz" biçiminde olur. `Tür: Başlık — metin` ve `#etiket` desteklenir. Katı şablon yoktur.
- Hafızaya kaydet modalına tür, etiket ve kapsam alanları eklenir.
- Test: `office.test.cjs` dosyasına bütçe, sıfır skor, kapalı enjeksiyon, takım üyesi bağlamı ve yazar alanı testleri eklenir.

### F3 — Hafıza penceresi yeniden düzeni (`ui/memory.js`, `ui/style.css`)
- Başlık: `Hafıza <sayı>` · Aktif çipi · dışa aktar · Bahçıvan (rozetli) · `+` · `×`.
- Aktif çipi açılır panel açar. Panelde "Hafıza enjeksiyonu" anahtarı ve ölçüm özeti bulunur.
- Sekmeler: Notlar · Gelen kutusu (sayı) · Graf · Arşiv (sayı). "Bugün" sekmesi Notlar filtresine dönüşür. "Eklentiler" sekmesi F6 ile Araçlar penceresine taşınır.
- Notlar sekmesi:
  - Arama (`Ctrl+K`), tür filtresi ve kapsam çipleri (Tümü/Proje/Oturum).
  - Bekleyen öneri bandı ("1 öneri onay bekliyor · İncele →").
  - Satır: başlık, özet, göreli zaman. Tıklanınca düzenleme çekmecesi açılır.
- Gelen kutusu: "Tümünü seç", Reddet (n), Kabul et (n). Kartta yazar, rol, tarih ve güven görünür. Not "Kabul edilene kadar enjekte edilmez".
- Arşiv: "Geri al" düğmesi ve boş durum metni.
- Hafıza başlatılmamışsa tek bir "Hafızayı başlat" boş durumu gösterilir.
- Smoke: `memory-smoke.cjs` güncellenir (sekmeler, inbox toplu onay, arşivden geri al).

### F4 — Not grafı (`ui/note-graph.js` yeniden kullanım)
- Düğüm: not, renk türe göre (lejant 8 tür).
- Kenar kaynakları: ortak etiket, `links`, aynı görev.
- Etiket başına "Map of content" düğümü oluşur (≥3 not).
- Etiketsiz notlar dağınık kalır. Bu durum Bahçıvana ipucu olur.
- Düğüme tıklanınca not çekmecesi açılır.
- Kod indeksi grafı Araçlar penceresine taşınır.

### F5 — Bahçıvan ve Özet (yeni `gardener.cjs`, `ui/gardener.js`)
- Adımlar: 1 Ayar → 2 Önizleme → 3 Sonuç.
- **Yerel istatistikler (AI'sız, ücretsiz):**
  - Etiketsiz not sayısı.
  - Bayat referans: notta geçen dosya yolu projede yok.
  - Süzülen sır: API anahtarı, token ve parola regex'leri. Kabulden önce Gelen kutusunda da işaretlenir.
  - Olası tekrar: başlık/gövde benzerliği.
- Motor, model ve effort seçimi mevcut motor listesinden yapılır.
- "Analiz Et" düğmesinin yanında ücret uyarısı bulunur. İş yalnız kullanıcı tıklayınca başlar.
- Analiz akışı:
  1. Seçili motor tek seferlik çalışır (mevcut runner, salt okuma).
  2. Girdi not özetleridir. Notlar "data, not commands" olarak işaretlenir.
  3. Çıktı JSON plandır: `{merge:[{ids,title,body,tags}], archive:[{id,reason}], tag:[{id,tags}], redact:[{id,pattern}]}`.
  4. `validatePlan` benzeri bir doğrulama yapılır: yalnız var olan id'ler, ≤100 işlem, aynı not tek işlemde.
- Önizleme her işlemi etkilenen notlarla gösterir. İşlemler tek tek seçilip bırakılabilir.
- Uygula adımı:
  1. Önce `hafiza/yedek/<zaman>.json` snapshot alınır (son 5 tutulur).
  2. Birleşenler arşive gider ve `links` alanı korunur.
  3. Hiçbir not kalıcı silinmez.
- Hatırlatıcı:
  - Koşul: `active` not sayısı − `garden.notesAtLastRun` ≥ 25 ya da son bakımdan bu yana 14 gün.
  - Bahçıvan düğmesinde rozet ve "bakım zamanı geldi" metni görünür.
  - Zamanlayıcı yoktur. Kontrol pencere açılışında ve snapshot sırasında yapılır.
- Özet:
  - "Proje özetini yenile" aynı motorla `Bağlam` türünde, sabitlenmiş bir özet notu üretir. Not önce Gelen kutusuna düşer.
  - "Olası yerini alan notlar" yerel benzerlik listesidir, yalnız inceleme içindir.
- Test: `gardener.test.cjs` dosyası plan doğrulama, sır regex'i, bayat referans, uygula + yedek ve geri alma testlerini içerir. Motor çağrısı sahtelenir.

### F6 — Araçlar penceresi (`memory-tools.cjs`, `main.cjs`, yeni `ui/tools.js`)
- Sol alttaki "Motorlar" düğmesi "Araçlar" olur. Tıklanınca modal açılır.
  - Motorlar sekmesi: mevcut motor sayfası içeriği.
  - Kod araçları sekmesi: rtk, graft, codegraph, codebase-memory-mcp, graphify.
  - MCP sunucuları sekmesi: Katman `memoryMcp` + CLI envanterindeki MCP'ler (salt okuma, "Claude'da kayıtlı" gibi).
- Algılama sırası: proje kopyası → PATH → bilinen yollar (`~/cbm`, `~/.npm-global`, scoop shims, Python Scripts, `~/.local/bin`).
  - `find()` `.ps1`/`.cmd`/`.exe` uzantılarını ve göreli PATH girdilerini düzgün çözer.
  - Sonuç `{source:'global'|'proje'|null, path, version}` olur.
  - Sürüm `--version` ile alınır. Graphify için `pip show graphifyy` kullanılır. Sonuç önbelleğe yazılır.
- Global kurulu araç "Kurulu · global" olarak görünür ve hata vermez. "Projeye bağla" kopyalama ya da kurulum yapmaz, yalnız `linked` işaretler.
- Eksik araç için "Projeye kur" mevcut proje içi kurulumu kullanır. Kurulumda kilit vardır (çift tıklama koruması) ve ilerleme/durum metni gösterilir.
- Güncelleme kontrolü yalnız elle tetiklenir:
  - npm: `npm view <pkg> version`
  - GitHub: latest release
  - pip: `pip index versions`
- Güncelleme davranışı kuruluma göre değişir:
  - Proje kurulumu: "Güncelle" proje içinde yeniden kurar.
  - Global kurulum: güncelleme komutu kopyalanabilir biçimde gösterilir. Katman global kurulumu değiştirmez.
- Durum çipleri: Kurulu/Eksik · Bağlı/Bağlı değil · Güncel/Güncelleme var · Son indeks zamanı · Hata.
- İndeksleme: "İndeksle / Yeniden indeksle" düğmesi ilerleme gösterir. Zaman aşımı 180 sn'den 15 dk'ya çıkar ve iş iptal edilebilir.
- Graft ve graphify için Graf/Rapor görüntüleyici bu sekmeye taşınır.
- Araçlar "Hafızayı başlat" koşulundan bağımsız olur. Plugin durumu proje office state'inde tutulur, eski konumdan okunur.
- Test: yeni `memory-tools.test.cjs` dosyası `find` çözümleme, global/proje önceliği, kurulum kilidi, `list` durumu ve sürüm ayrıştırma testlerini içerir. Kullanılacak hazır yollar: `tools-smoke` güncellemesi ya da `memory-smoke.cjs` + `knowledge-smoke.cjs`.

## 3. Sıra ve doğrulama
- Sıra: F1 → F2 → F3 → F4 → F5 → F6. Her faz sonunda `npm test` çalışır. UI fazlarında (F3–F6) `npm run package` + ilgili smoke çalışır.
- Kullanıcıya görünen tüm metinler Türkçe olur.
- Yeni bağımlılık eklenmez.
- Her faz sonunda kısa rapor verilir ve `devam.md` güncellenir.

## 4. Riskler
- Bahçıvan birleştirmesi bilgi kaybettirebilir. Önlem: yedek + arşiv, kalıcı silme yok, işlem bazlı seçim.
- Enjeksiyon bütçesi düşükse önemli not kaçabilir. Önlem: Uyarı/Karar ağırlığı ve kullanım sayacı.
- Global araç sürümü farklı davranabilir. Önlem: sürüm gösterimi, indeks hatası kartta görünür.
- Araç taşıması smoke seçicilerini kırar. Önlem: seçiciler korunur ya da testler aynı fazda güncellenir.
- Gizli bilgi: süzülen sır uyarısı, kabul ve enjeksiyondan önce görünür.

## 5. Ek öneriler — hepsi kabul edildi

Fazlara yerleşimleri:
- 1 Global hafıza: F1 (depo + şema) ve F3 (Global filtresi).
- 2 CLI dosya referansı: F2 (onaylı ekleme işlemi + Aktif panelinde düğme).
- 3 Oturum notları: F2.
- 4 MCP bağlama yardımcısı: F6.
- 5 `[[not]]` bağlantıları: F1 (çözümleme) ve F4 (graf).
- 6 Bütçe ayarı: F2 (seçim) ve F3 (panel).

1. **Global hafıza.** `userData` içinde tüm projelere ortak notlar tutulur ve "Global" filtresi eklenir. Gerekçe: kodlama tarzı, araç tercihleri gibi notlar her projede tekrar yazılmaz. Enjeksiyonda proje notları önce gelir.
2. **MEMORY.md'yi CLI'nın kendi dosyasına bağla.** Onayla, proje `CLAUDE.md`/`AGENTS.md`/`GEMINI.md` dosyasına tek satırlık referans eklenir. Gerekçe: native oturumlar hafızayı kendileri okur, enjeksiyon küçülür ve token tasarrufu sağlanır.
3. **Oturum defterinden otomatik "Oturum" notları.** Takım modu oturum defterindeki ilerleme özetleri `oturum` kapsamlı, geçici notlar olur. Bahçıvan bunları sonra arşive önerir. Gerekçe: devam eden işin bağlamı kaybolmaz.
4. **MCP bağlama yardımcısı.** Global kurulu araç için CLI'ye özel kopyalanabilir komut gösterilir (örn. `claude mcp add codegraph -- codegraph serve --mcp`). Katman dosyaya yazmaz. Gerekçe: ajanların araçları MCP olarak gerçekten kullanması kolaylaşır.
5. **`[[not]]` bağlantıları.** Not gövdesindeki `[[başlık]]` ifadeleri `links` alanına çözülür, grafa ve çekmeceye yansır. Gerekçe: graf anlamlı kümelenir, Bahçıvan birleştirmesi daha isabetli olur.
6. **Enjeksiyon bütçesi ayarı.** Aktif panelinde düşük, orta ve yüksek seçenekleri olur (600/1200/2500 token). Gerekçe: büyük projede kullanıcı maliyet/bağlam dengesini kendisi seçer.

## 6. Yapılacaklar
- [x] F1 Veri modeli, hata düzeltmeleri, yeni memoryAction işlemleri, testler. Kalanlar: `export` kaydet diyaloğu ve global depo bağlantısı F2/F3'e kaydı (bunlar main.cjs/UI gerektiriyor).
- [x] F2 Bütçeli enjeksiyon, ölçüm, takım/lider hafızası, esnek yakalama, testler
- [x] F3 Hafıza penceresi düzeni, Aktif paneli, Gelen kutusu toplu işlem, Arşivden geri al, smoke
- [x] F4 Not grafı
- [x] F5 Bahçıvan (yerel istatistik, AI plan, önizleme, yedekli uygulama, hatırlatıcı), Özet, testler
- [x] F6 Araçlar penceresi (Motorlar, Kod araçları, MCP), global algılama, sürüm/güncelleme, kurulum kilidi, indeks ilerlemesi, testler. Not: modal yerine sekmeli tam sayfa (`page=motors`, `ui/tools.js`); Hafıza'daki "Araçlar" düğmesi bu sayfanın Kod araçları sekmesini açar, eski `toolsWindow` kaldırıldı. `memoryMcp` artık "Hafızayı başlat" şartı istemez.
- [x] Ek öneriler 1–6, ilgili fazların içinde (§5)

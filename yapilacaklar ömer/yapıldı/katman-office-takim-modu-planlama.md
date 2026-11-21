# Katman Office — Ajan Takım Modu Geliştirme Planı

## 1. Düzenlenmiş Metin (Prompt)

### Görev ve hedef

Katman Office, farklı yapay zekâ modelleriyle ajan takımları kurulabilen bir **agentic office** uygulamasıdır. Bu çalışmada öncelikli odağımız **Sohbetler > Takım Modu** alanı, özellikle de ajanların birlikte çalışma düzeni ve bu sürecin kullanıcıya sunulma biçimidir. Gerektiğinde bireysel sohbet modundaki ortak bileşenleri de kapsayabilirsin.

**Bu aşamada kodlamaya veya değişiklikleri uygulamaya başlama.** Önce mevcut projeyi ve işleyen özelliklerini incele, aşağıdaki gereksinimler doğrultusunda uygulanabilir bir geliştirme planı hazırla. Planı birlikte değerlendirip onayladıktan sonra uygulama aşamasına geçeceğiz. Projeyi görmeden mimari, dosya yapısı veya teknik özellikler hakkında varsayımda bulunma.

### 1. Mevcut sistemi ve görev bağlamını anlama

- Takım sohbetleri, bireysel sohbetler, ajan rolleri, mevcut paralel çalışma ve görev devri mekanizmaları ile **Kararlar / Raporlar** alanını incele.
- Yeni bir oturumda görev geldiğinde önce kullanıcının isteğini, proje yapısını, ilgili hafıza klasörünü, mevcut kayıtları ve erişilebilir oturum bağlamını değerlendir.
- Eksik veya karar gerektiren noktaları kullanıcıya sor. Her görev için sabit bir kalıp uygulamak yerine görevin niteliğine uygun bir plan oluştur.
- Mevcut çalışan özellikleri korumaya ve sistemle uyumlu ilerlemeye özen göster.

### 2. Takım lideriyle planlama ve onay süreci

- **Takım modunda kullanıcının ana muhatabı takım lideri (Lead) olsun.** Lider, uygun güçlü model ve yüksek düşünme düzeyiyle görevi analiz etsin, gerektiğinde soru sorsun ve ekip için plan hazırlasın.
- Kullanıcı bir görev verdiğinde ekip **kendiliğinden işe başlamasın**. Önce liderle ihtiyaçlar, yaklaşım, iş bölümü ve kritik kararlar konuşulsun.
- Hazırlanan plan, mevcut **Kararlar / Raporlar** yapısına uygun, modern ve okunabilir bir arayüzde açılabilsin. Claude Code veya Codex masaüstü uygulamalarındaki anlaşılır çalışma deneyimini referans al; birebir kopyalama yapma.
- Uygun görevlerde yalnızca metin değil, tasarım ön izlemesi veya renk paleti gibi anlaşılmayı kolaylaştıran görsel plan öğeleri de sunulabilsin.
- Kullanıcı planı inceleyebilsin, değişiklik isteyebilsin ve liderle konuşarak planı tekrar tekrar düzenleyebilsin. Planın son hâli açıkça onaylanmadan ve **görevi başlatma komutu** verilmeden alt ajanlar uygulamaya geçmesin.
- Planı düzenleme, onaylama, konuşmaya devam etme ve görevi başlatma kararları arayüzde anlaşılır seçeneklerle yönetilsin.

### 3. Onay sonrası ekip çalışması ve karar yetkileri

- Açık başlatma komutundan sonra lider görevi uygun ajanlara dağıtsın; paralel çalışmayı, sıralamayı ve gerekli devirleri yönetsin.
- Lider her küçük işlemde veya her ajan devrinde gereksiz yere devreye girmesin. Ajanlar kendi görev alanlarında çalışabilsin; örneğin geliştirici → QA → gerekirse geliştirici döngüsü yürüyebilsin.
- Kritik hata, kapsam değişikliği veya önemli bir karar ortaya çıktığında ilgili ajan bunu lidere taşısın. Lider gerekli değerlendirmeyi yapsın; kullanıcı onayı gereken kararları kullanıcıya sunsun. Ardından ajan kaldığı yerden devam edebilsin.
- Bu akış belirli rol isimlerine veya tek bir görev türüne bağlı kalmasın; ekip, verilen işe uygun şekilde çalışsın.

### 4. Oturum hafızası, context, cache ve compact

- Takım lideri ve tüm ajanlar, **oturum boyunca** konuşmalara, yaptıkları işlere, okudukları kaynaklara, kararlara ve görev durumlarına yeniden erişebilsin. Uzun bekleme süreleri ve ajanlar arası devirler iş bağlamını kaybettirmesin.
- Mevcut context, cache ve **compact (bağlam sıkıştırma)** yeteneklerini incele. Sıkıştırmanın hangi aşamalarda yararlı olacağını, özellikle görev tamamlanması ve devir anlarını değerlendir.
- Gerekli bilgileri koruyarak bağlamı tazeleyecek; token, limit ve işlem maliyetini gereksiz artırmayacak bir yaklaşım planla.
- Her devirde gereksiz yeni CLI/terminal oturumu açılmasını önleyecek mevcut oturumun korunması veya devam ettirilmesi seçeneklerini araştır. Teknik çözümü mevcut altyapıyı inceleyerek belirle.
- Ajanın kaldığı işi ve devredilen görevin durumunu takip edilebilir tut; sıkıştırma veya bekleme nedeniyle önemli kararlar ve ilerleme kaybolmasın.

### 5. Sohbet arayüzü ve canlı çalışma görünürlüğü

- Hem takım modunda hem uygun ortak alanlarda bireysel modda, ajanın **düşünüyor, dosya okuyor, kod yazıyor, komut çalıştırıyor, test ediyor veya bekliyor** gibi anlık durumları modern ve sade biçimde görünsün.
- Okunan dosyanın adı, işlem adımı ve çalışmanın sürüp sürmediği anlaşılabilsin. Gereksiz bilgi kalabalığı oluşturma.
- **Özet / Ayrıntılı** görünüm seçeneği olsun: Özet görünüm temel ilerlemeyi, ayrıntılı görünüm ise gerektiğinde terminal/komut adımları ve daha kapsamlı işlem kayıtlarını göstersin.
- Genel sohbet alanında, **Kararlar / Raporlar** yakınında erişilebilir bir durum/aktivite paneli değerlendir. Kullanıcı buradan ajanın ne yaptığını kontrol edebilsin.
- Kod değişikliklerinde eklenen ve silinen satır sayıları (ör. `+41 / -29`) gösterilebilsin; açıldığında eklenen satırlar yeşil, kaldırılan satırlar kırmızı görülebilsin.
- Çalışan ajanların profil görselleri ve durumları belirgin olsun. Yüklenme, düşünme ve işlem animasyonları akıcı, ölçülü, profesyonel ve mevcut arayüzün tasarım diliyle uyumlu olsun.

### 6. Hafıza klasörü ve ajan farkındalığı

- Ajanlar, projede bulunan hafıza klasörünün ve ilgili hafıza yönteminin nerede, ne zaman ve nasıl kullanılacağını bilsin.
- Görevleri analiz ederken gerekli proje ve hafıza kayıtlarına baksın; mevcut bağlamı gereksiz yere yeniden keşfetmesin.
- Bu yaklaşım hem ekip modunda hem uygun olduğunda bireysel modda tutarlı çalışsın.

### 7. Plan çıktısı ve ek öneriler

Önce mevcut işleyişte geliştirilmesi gereken alanları tespit et; ardından **onay akışı, ajanlar arası iş bölümü ve devir, kritik kararların yönlendirilmesi, bağlamın korunması, sohbet arayüzü ve test/doğrulama** başlıklarını kapsayan, aşamalı bir geliştirme planı sun.

Planın sonunda, benim belirtmediğim ama takım modunu gerçekten iyileştirebilecek **5–6 somut öneri** getir. Önerileri kısa gerekçeleriyle ayrı ayrı sun; her biri için **Evet / Hayır** kararı verebileyim. Onaylamadığım önerileri plana dâhil etme.

**Öncelik:** Güvenilir ekip koordinasyonu, kullanıcı kontrolü, oturum sürekliliği, anlaşılır çalışma görünürlüğü ve mevcut sistemle uyum. **Bu görevde yalnızca inceleme ve planlama yap; kodlamaya geçmek için ayrıca onay bekle.**

---

## 2. UML / Akış Diyagramı

### A. Görevin planlanması ve kullanıcı onayı

```mermaid
flowchart TD
    A["Yeni takım oturumu / kullanıcı görevi"] --> B["Proje, hafıza ve mevcut akışı incele"]
    B --> C["Takım lideri görevi analiz eder"]
    C --> D{"Eksik bilgi veya karar var mı?"}
    D -->|Evet| E["Kullanıcıyla görüş ve netleştir"]
    E --> C
    D -->|Hayır| F["Planı ve uygun ön izlemeleri hazırla"]
    F --> G["Kararlar / Raporlar alanında planı göster"]
    G --> H{"Kullanıcı planı onayladı mı?"}
    H -->|Hayır / Revize| I["Liderle görüş, planı düzenle"]
    I --> F
    H -->|Evet| J["Açık başlatma komutunu bekle"]
    J --> K{"Görevi başlat komutu verildi mi?"}
    K -->|Hayır| J
    K -->|Evet| L["Lider ekip görev dağılımını başlatır"]
```

### B. Ajanların çalışması, devir ve bağlam sürekliliği

```mermaid
flowchart TD
    A["Lider iş bölümü ve yürütme sırasını belirler"] --> B["Ajanlar uygun biçimde çalışır / paralel ilerler"]
    B --> C["Durum ve işlem kayıtları görünür"]
    C --> D{"Kritik sorun veya karar var mı?"}
    D -->|Evet| E["Konuyu takım liderine taşı"]
    E --> F{"Kullanıcı kararı gerekli mi?"}
    F -->|Evet| G["Kullanıcıya sun ve kararını al"]
    G --> H["Kararı bağlama kaydet"]
    F -->|Hayır| H
    H --> B
    D -->|Hayır| I{"Ajanın görevi tamamlandı mı?"}
    I -->|Hayır| B
    I -->|Evet| J["Çıktıyı, durumu ve devir notlarını koru"]
    J --> K["Gerekiyorsa context compact uygula"]
    K --> L{"Sonraki ajan / QA / düzeltme var mı?"}
    L -->|Evet| M["Bağlamı koruyarak ilgili ajana devret"]
    M --> B
    L -->|Hayır| N["Lider sonuçları kullanıcıya sunar"]
```

---

## 3. To-Do List

### A. İnceleme ve planlama

- [ ] Sohbetler bölümündeki takım modu, bireysel mod ve mevcut ajan akışlarını incele.
- [ ] Lider, paralel çalışma, görev devri ve Kararlar / Raporlar bileşenlerini değerlendir.
- [ ] Proje hafızası, oturum kayıtları, context, cache ve compact özelliklerinin mevcut işleyişini tespit et.
- [ ] Gereksinimleri mevcut altyapıya göre aşamalı bir geliştirme planına dönüştür; henüz kodlama yapma.

### B. Lider, karar ve onay akışı

- [x] Takım liderini kullanıcı için ana iletişim noktası olarak planla. (F2: oto onayda sorular lidere)
- [x] Görev analizi, gerektiğinde soru sorma ve plan hazırlama akışını tanımla. (mevcut `question` + F1)
- [x] Plan görüntüleme, ön izleme, düzenleme ve tekrar değerlendirme deneyimini tasarla. (F1 plan kartı, Düzenle → revizyon ≤3)
- [x] Kullanıcı onayı ve ayrı başlatma komutu olmadan ekibin işe başlamamasını güvenceye alacak akışı planla. (F1 `planReview` kapısı)

### C. Ekip koordinasyonu

- [x] Onaydan sonra akıllı görev dağılımı ve paralel çalışma düzenini planla. (mevcut DAG + paralel adımlar)
- [x] Ajanlar arası doğrudan devir ve geliştirici–QA geri dönüş döngüsünü ele al. (mevcut handoff + QA geri dönüş)
- [x] Kritik sorunlarda lidere, gerektiğinde kullanıcıya başvurma sınırlarını belirle. (F2 `critical:true` → kullanıcı)
- [x] Liderin gereksiz yere her işleme katılmadığı çalışma düzenini planla. (lider yalnız plan/soru/rapor)

### D. Oturum ve bağlam yönetimi

- [x] Tüm ajanların oturum boyunca konuşma, karar ve görev durumuna erişimini planla. (F4 oturum defteri)
- [x] Uzun beklemelerde ve devirlerde bağlam kaybını önleyecek yöntemi belirle. (F4 defter + lider özeti)
- [x] Mevcut CLI/terminal oturumlarının gereksiz yeniden açılmasını önleme seçeneklerini incele. (`nativeSessions` / `resumeId`)
- [x] Uygun devir/tamamlama anlarında compact, cache ve context yönetimini değerlendir. (F4 `compactLedger`, bağlam taşınca yeni oturum)
- [x] Token ve limit kullanımını azaltırken önemli bilgileri koruma yaklaşımını tanımla. (6000 bütçe, Karar/Ders korunur, oturum token uyarısı)

### E. Sohbet arayüzü ve görünürlük

- [x] Ajanların anlık durumlarını, dosya ve işlem bilgilerini gösteren arayüzü planla. (F3 `activityKind` + canlı panel)
- [x] Özet / Ayrıntılı aktivite görünümleri ve durum panelini tasarla. (F3 Özet/Detay)
- [x] Komut adımları, kod değişiklik sayıları ve renkli diff görüntülemesini planla. (F3 `liveDiff`)
- [x] Ajan profil görselleri, durum işaretleri ve akıcı animasyonları düzenle. (avatar + durum noktası + nabız animasyonu, hareketi azalt desteği)
- [x] Uygun ortak iyileştirmeleri bireysel sohbet moduna da uyarlamayı değerlendir. (aynı panel bireysel sohbette "Ajan durumu")

### F. Son değerlendirme

- [x] Hafıza klasörünün ajanlar tarafından doğru kullanımını planla. (F5)
- [x] Hazırlanan planın mevcut sistemle uyumunu ve test/doğrulama yaklaşımını kontrol et. (44 birim + 14 smoke test)
- [x] Takım modu için 5–6 ek iyileştirme önerisini gerekçeleri ve Evet / Hayır kararlarıyla sun. (uygulama planı "Kullanıcı kararları")
- [x] Kullanıcının plan onayını bekle; uygulama/kodlama aşamasına kendiliğinden geçme. (onay alındı, sonra kodlandı)

---

**Rehber görseller:** Bu dosya yalnızca metinsel planı, UML şemalarını ve yapılacaklar listesini içerir. Rehber görseller ancak ayrıca onay verildikten sonra hazırlanır.

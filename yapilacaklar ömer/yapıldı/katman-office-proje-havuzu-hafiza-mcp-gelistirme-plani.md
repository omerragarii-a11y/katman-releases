# Katman Office — Proje Havuzu, Hafıza ve MCP Geliştirme Planı

## 1. Düzenlenmiş Metin (Prompt)

### Amaç ve çalışma sınırı

Katman Office uygulamasındaki **Proje Havuzu** alanını, her projeye özel çalışan bir **Second Brain (İkinci Beyin)** hafıza sistemi olarak geliştirmek istiyorum. Buna bağlı **eklenti ve MCP yönetimi** de güvenilir, anlaşılır ve profesyonel biçimde çalışmalı.

**Önce mevcut projeyi incele ve yalnızca geliştirme planını hazırla.** Mevcut hafıza, sohbet, takım modu, MCP/eklenti altyapısı ve arayüz akışlarını değerlendir. Henüz kodlama, kurulum, indeksleme, bakım veya veri değişikliği yapma. Uygulama aşamasına geçmek için onayımı bekle. Referans görseller mevcutsa tasarım açısından değerlendir; mevcut işleyen yapıyı gereksiz yere değiştirme.

### 1. Proje Havuzu ve arayüz düzeni

- Proje Havuzu açıldığında **Gelen, Notlar, Graph, Arşiv, Aktif, Bahçıvan ve Özet** gibi mevcut alanlar düzenli ve tutarlı bir yapıda sunulsun.
- Açma/kapatma, **Hafızayı Başlat** ve **Havuza Enjeksiyonu** kontrollerinin görevleri ve durumları açıkça anlaşılabilsin.
- Havuza Enjeksiyonu açıksa ilgili hafıza notları sohbet turlarına bağlam olarak eklenebilsin; kullanıcı bu özelliğin aktif olup olmayacağını seçebilsin.
- Arayüz modern, sade, profesyonel ve uygulamanın tasarım diliyle uyumlu olsun. Referans görseller yalnızca yol gösterici olarak değerlendirilsin.

### 2. Proje bazlı notlar ve ajan hafızası

- Hafıza **her proje için ayrı** tutulsun; farklı projelerin kayıtları birbirine karışmasın.
- Hem **bireysel sohbetlerde** hem de **takım modunda** yapılan işler, önemli kararlar, ilerleme ve gerekli proje bilgileri uygun biçimde hatırlanabilsin.
- Ajanlar kayıtların ne zaman ve nasıl oluşturulacağını görevin bağlamına göre belirleyebilsin; tek ve katı bir not şablonuna zorlanmasın.
- Takım modunda takım liderinin hafıza ile ilgili karar ve koordinasyon rolü mevcut yetki yapısına uygun biçimde değerlendirilsin.
- Sohbet içindeki **Hafızaya Kaydet** eylemi ve mevcut otomatik kayıt işleyişi incelenerek uyumlu hâle getirilsin.
- **Notlar, Gelen, Arşiv ve Graph** görünümleri kayıtları anlamlı biçimde incelemeye olanak versin.

### 3. Bahçıvan (hafıza bakımı)

- Bahçıvan bölümü tekrar eden notları tespit etme, birleştirme, etiketsiz kayıtları inceleme ve uygun notları arşive taşıma işlemlerini desteklesin.
- **Önce analiz ve bakım planı oluşturulsun. Kullanıcı onayı olmadan notlar değiştirilmesin.** Değişiklik öncesinde hangi kayıtların etkileneceği anlaşılabilsin.
- Desteklenen yapay zekâ modelleriyle analiz ve bakım işlemleri yürütülebilsin.
- **Otomatik Bakım** için desteklenen zamanlama özellikleri incelensin; zamanlanmış işlemlerin onay ve güvenlik davranışı netleştirilsin.
- **Özet** bölümündeki **Projeyi Yeniden Özetle** işlevi ve **Analiz Et** eylemi gözden geçirilip hafıza sistemiyle tutarlı çalışacak şekilde planlansın.

### 4. MCP ve eklenti yönetimi

- Eklenti/MCP alanını Proje Havuzu'ndan ayırıp uygun bir **Araçlar** bölümü altında toplama seçeneğini değerlendir. Sol menü gereksiz kalabalıklaşmasın; gerekirse kaydırılabilir bir yapı kullanılsın.
- Mevcut araçları incele: **RT2, Graph, Code Graph, Code Memory MCP ve Graphify**. Bu adların, kurulum türlerinin ve mevcut entegrasyon durumlarının projede doğrulanmasını sağla.
- Her aracın **MCP**, **eklenti** veya mevcut mimariye uygun başka bir bağlantı türü üzerinden nasıl çalıştığını incele. Aynı kurulumun gereksiz yere tekrarlanmasını önleyecek bir yaklaşım planla.
- Kullanıcıda **global olarak kurulu** araçları algıla; eksik olanların uygulama üzerinden isteğe bağlı kurulabilmesini planla. Yeni kullanıcıların da kolayca kurulum yapabilmesi hedeflensin.
- Araçların **kurulu/eksik**, **bağlı/bağlı değil**, **güncel/güncelleme var** gibi durumları anlaşılabilsin. Sürüm güncelleme, **indeksleme / yeniden indeksleme** ve ilgili kullanıcı kontrolleri değerlendirilsin.
- **Graphify** aracının sunduğu grafik görünümünün, uygun olduğunda uygulama içinde ilgili araç sayfasından açılabilmesi planlansın.
- Hafıza ve token kullanımına gerçekten katkı sağlayabilecek ek araçlar gerekirse araştırılsın; otomatik eklemek yerine bana öneri olarak sunulsun.

### 5. Beklenen plan ve karar süreci

Önce mevcut durum, eksikler, korunacak özellikler, yapılacak değişiklikler, arayüz düzeni ve doğrulama yaklaşımını içeren **aşamalı bir plan** oluştur. Hafızanın takım/bireysel sohbetlerde kullanımı, Bahçıvan'ın onaylı bakımı ve MCP'lerin kurulum-güncelleme-indeksleme akışları açıkça gösterilsin.

Plan sonunda gerçekten faydalı olacağını düşündüğün **5–6 ek öneriyi**, kısa gerekçeleriyle ve ayrı ayrı **Evet / Hayır** kararı verebileceğim şekilde sun. Onaylanmayan önerileri plana dahil etme.

**Bu aşamanın çıktısı yalnızca inceleme ve plan olmalı; uygulamayı başlatma.**

---

## 2. UML / Akış Diyagramları

### A. Proje bazlı hafıza ve sohbet akışı

```mermaid
flowchart TD
    A[Proje seçilir] --> B[Proje Havuzu açılır]
    B --> C[Hafızanın mevcut durumu incelenir]
    C --> D{Hafıza aktif mi?}
    D -->|Hayır| E[Hafızayı başlatma veya etkinleştirme seçeneği]
    E --> F[Hafıza kullanıma hazır]
    D -->|Evet| F
    F --> G{Havuza Enjeksiyonu açık mı?}
    G -->|Evet| H[İlgili notlar sohbet turuna bağlam olur]
    G -->|Hayır| I[Enjeksiyon olmadan sohbet sürer]
    H --> J[Bireysel ajan veya takım modu]
    I --> J
    J --> K[Görev, karar ve ilerleme değerlendirilir]
    K --> L{Hafızaya kayıt gerekli mi?}
    L -->|Evet| M[Uygun not proje hafızasına kaydedilir]
    L -->|Hayır| N[Sohbet sürer]
    M --> O[Notlar / Gelen / Graph / Arşiv]
```

### B. Bahçıvan ve MCP yönetimi

```mermaid
flowchart TD
    A[Proje Havuzu veya Araçlar] --> B{İşlem türü}
    B -->|Bahçıvan| C[Notları analiz et]
    C --> D[Bakım planını ve etkilenen kayıtları göster]
    D --> E{Kullanıcı onayladı mı?}
    E -->|Hayır| F[Verileri değiştirme]
    E -->|Evet| G[Onaylanan birleştirme / arşivleme işlemleri]
    G --> H[Hafıza görünümlerini güncelle]
    B -->|MCP / Eklenti| I[Kurulu ve global araçları algıla]
    I --> J{Araç mevcut mu?}
    J -->|Hayır| K[İsteğe bağlı kurulum seçeneği]
    J -->|Evet| L[Araç durumunu göster]
    K --> L
    L --> M[Güncelleme / indeksleme / grafik görünümü seçenekleri]
```

---

## 3. To-Do List

### Mevcut sistem analizi
- [ ] Proje Havuzu'nun mevcut bölümlerini, hafıza akışlarını ve görünümlerini incele.
- [ ] Bireysel sohbet ve takım modunun hafızayı nasıl kullandığını belirle.
- [ ] Mevcut MCP/eklenti altyapısını, araç adlarını ve global kurulumları doğrula.

### Proje Havuzu ve hafıza
- [ ] Gelen, Notlar, Graph, Arşiv, Aktif, Bahçıvan ve Özet arayüzlerini planla.
- [ ] Hafızayı Başlat, Aktif ve Havuza Enjeksiyonu kontrollerini netleştir.
- [ ] Proje bazlı hafıza ayrımını ve ajanların not tutma yaklaşımını tasarla.
- [ ] Sohbetten Hafızaya Kaydet ve mevcut otomatik kayıt davranışını değerlendir.
- [ ] Takım liderinin hafıza koordinasyonundaki rolünü belirle.

### Bahçıvan ve özet
- [ ] Tekrar birleştirme, etiketsiz not analizi ve arşivleme akışını planla.
- [ ] Analiz → bakım planı → kullanıcı onayı → değişiklik sırasını koru.
- [ ] Desteklenen modellerde otomatik/zamanlanmış bakım davranışını değerlendir.
- [ ] Projeyi Yeniden Özetle ve Analiz Et eylemlerini incele.

### MCP / Eklentiler
- [ ] Araçlar bölümünün menü yerleşimini ve tasarımını planla.
- [ ] RT2, Graph, Code Graph, Code Memory MCP ve Graphify entegrasyonlarını doğrula.
- [ ] MCP/eklenti kurulumlarının ilişkisini ve tekrar kurulum riskini değerlendir.
- [ ] Global kurulu araç algılama ve yeni kullanıcı kurulum akışını planla.
- [ ] Araç durumları, sürüm güncelleme ve indeksleme/yeniden indeksleme seçeneklerini planla.
- [ ] Graphify grafik görünümünün uygulama içinden erişimini değerlendir.

### Planın tamamlanması
- [ ] Mevcut yapı korunarak aşamalı geliştirme ve doğrulama planı oluştur.
- [ ] Hafıza/token verimliliği için 5–6 isteğe bağlı öneriyi Evet/Hayır biçiminde sun.
- [ ] Kullanıcı onayı olmadan kodlama, kurulum veya veri değişikliği başlatma.

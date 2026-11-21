# Takım Modu — Uygulama Planı

Kaynak istek: `katman-office-takim-modu-planlama.md`
Durum: Onaylandı (2026-11-18). Kodlamaya hazır.

## Kullanıcı kararları
- Plan onayı: Onayla / Düzenle / Reddet.
- Oto onay açık: ajan soruları önce lidere gider, kritikse kullanıcıya. Kapalı: her soru kullanıcıya.
- Oto onay plan onayını **etkilemez**. Plan kartı her zaman kullanıcı onayı bekler.
- Canlı görünüm: Özet (varsayılan, özet paneline uyarlanır) ve Detaylı (tam akış + canlı diff). Seçim **sohbet ayarlarında** (`ui/chat-settings.js`).
- Compact: CLI'nin kendi compact'ı + kural tabanlı oturum defteri (~1,5k token). Lider özeti yalnız gerektiğinde ve işler arasında.
- Sıra: plandaki sıra (F1 → F2 → F4 → F3 → F5 → F6).

## 0. Mevcut durum (kod incelemesi)

| Konu | Şu an | Yer |
|---|---|---|
| Lider | `team.lead` zorunlu. Lider JSON plan üretir. | `office.cjs:98-113` |
| Plan doğrulama | `validatePlan`: ≤30 iş, yalnız üyeler, döngüsüz DAG, `requireEdge`. | `office.cjs:179` |
| Plan onayı | **Yok.** Plan doğrulanınca hemen çalışır. Karar listesine yalnız bilgi olarak `Planlandı` düşer. | `office.cjs:113` |
| Yürütme | Hazır işler `Promise.all` ile paralel. `limits.parallel===false` ise sıralı. QA tekrar döngüsü `limits.reviews`. | `office.cjs:130-135` |
| Oto devir | Sohbet altında "Oto devir" kutusu → `task.autoHandoff`. Kapalıysa yalnız lidere gider. | `ui/chat-view.js:46`, `ui/app.js:158`, `main.cjs:409`, `office.cjs:159` |
| Ajan soruları | `{"question":...}` → `Office.question()` → her zaman kullanıcıya. | `office.cjs:47`, `office.cjs:90` |
| Bağlam | Son 12 mesaj × 1800 karakter (`history`). Native CLI oturumu `nativeSessions` ile sürdürülür. Takım turlarında geçmiş her seferinde yeniden gönderilir. | `office.cjs:155`, `office.cjs:64-86` |
| Compact | **Yok.** Yalnız CLI'nin kendi iç compact'ı var. | — |
| Token/maliyet | `task.metrics`, `s.usage`, `limits.turns/cost` bütçesi, Claude kota okuma. | `office.cjs:87-88,164-165`, `engine.cjs:146-160` |
| Canlı aktivite | Motor çıktısından araç adı + dosya/komut çözülüyor (`onActivity`). Feed olayı olarak düşüyor. Durum türü (okuyor/yazıyor/komut) ayrımı yok. | `engine.cjs:327-356` |
| Diff | İş bitince `deliveryDiff` (`git diff --numstat`). Canlı değil. | `main.cjs:193` |
| Hafıza | `Karar:`/`Ders:` satırları → bekleyen hafıza önerisi. Onay kullanıcıda. | `office.cjs:66`, `main.cjs:193` |

## 1. Hedef akış

```mermaid
flowchart TD
  A[Kullanıcı takıma görev yazar] --> B[Lider oturum defteri + hafızayı okur]
  B --> C[Lider JSON plan üretir]
  C --> D{validatePlan}
  D -- hata --> C
  D -- geçerli --> E[Plan kartı: Onayla / Düzenle / Reddet]
  E -- Reddet + not --> C
  E -- Düzenle --> D
  E -- Onayla --> F[İşler DAG sırasıyla, paralel çalışır]
  F --> G{Ajan soru sordu}
  G -- Oto onay kapalı --> U[Kullanıcı yanıtlar]
  G -- Oto onay açık --> L{Lider yanıtlar, kritik mi?}
  L -- hayır --> F
  L -- evet --> U
  U --> F
  F --> H[QA kontrolü]
  H --> I[Lider teslim raporu + diff + Karar/Ders önerileri]
  I --> J[Oturum defteri güncellenir]
```

## 2. Fazlar

### Faz 1 — Plan onay kapısı
- `office.cjs` `team()`: `validatePlan` sonrası `await this.reviewPlan(task, lead, plan, signal)`.
  - `question()` ile aynı Promise deseni. Karar kaydı: `{kind:'plan', status:'Onay bekliyor', jobs}`.
  - Sonuç: `approve` → çalış. `edit` → yeni `jobs` tekrar `validatePlan`'dan geçer. `reject` → not lidere gider, lider yeniden planlar (en fazla 3 revizyon).
  - Abort: `question()` gibi `İptal edildi`.
- `main.cjs`: yeni `case 'planReview'` (`task`, `decision`, `action`, `jobs`, `note`). `required`/`str` ile uzunluk sınırı.
- UI: sohbette plan kartı. Her iş için ajan seçimi, görev metni, bağımlılık. Butonlar: Onayla / Düzenle / Reddet.
- Test: `tests/office.test.cjs` → onay, ret+revizyon, düzenleme+doğrulama, iptal.

### Faz 2 — "Oto onay" butonu ve karar yönlendirme
- `ui/chat-view.js:46` yanına `Oto onay` kutusu (`name="autoApprove"`). `ui/app.js:158` aynı handler deseni. `main.cjs:409` `autoApprove` alanı (autoHandoff ile aynı).
- `office.cjs:90` soru yolu:
  - Oto onay **kapalı**: bugünkü gibi, her soru kullanıcıya.
  - Oto onay **açık**: soru önce lidere gider. Lider `{"answer":"...","critical":true|false}` döner.
    - `critical:false` → yanıt ajana gider. Karar kaydı `by:'lead'` ile görünür kalır.
    - `critical:true`, lider hatası veya JSON bozuksa → kullanıcıya sorulur.
  - Kritik tanımı lider promptunda sabit: geri dönüşsüz işlem, veri silme, güvenlik, para, kapsam dışı değişiklik, kullanıcının açık tercihi gereken konu.
  - Lider kendi sorusunu kendisi yanıtlamaz → kullanıcıya gider.
- Test: kritik olmayan yanıt ajana gider, kritik kullanıcıya düşer, bozuk JSON kullanıcıya düşer.

### Faz 3 — Canlı aktivite: Özet / Detaylı görünüm
- `engine.cjs`: saf fonksiyon `activityKind(text)` → `düşünüyor | okuyor | yazıyor | komut | test | diğer`.
  - Örnek eşleme: Read/Grep/Glob/read_file → okuyor. Edit/Write/apply_patch → yazıyor. Bash/shell/command_execution → komut. Komutta test/jest/node --test → test.
  - Birim testi.
- `office.cjs`: ajan başına anlık durum `s.live[agentId] = {kind, text, task, time}`. `changed()` çağrısı ~250 ms ile sınırlanır (çok sık state push olmasın).
- UI ayarı (sohbet ayarlarında): **Özet** (varsayılan) / **Detaylı**.
  - **Özet**: mevcut özet/yan panele uyarlanır. Her ajan için durum rozeti, son 3-5 aktivite satırı, iş ilerlemesi (bitti/çalışıyor/bekliyor).
  - **Detaylı**: ajan başına tam aktivite akışı (zaman damgalı araç/komut/dosya satırları ve ara yanıtlar), terminal görünümünde. Canlı diff: `yazıyor` olaylarından sonra 1,5 sn debounce ile mevcut `deliveryDiff` çağrılır, değişen dosyalar ve diff gösterilir.
- Not: Ham CLI JSON çıktısı gösterilmez, gürültü. Detaylı görünüm çözülmüş olayları gösterir.

### Faz 4 — Oturum defteri ve compact (önerilen yöntem)
Önerilen yöntem: **CLI'nin kendi compact'ı + Katman'ın ucuz oturum defteri**.
- Her ajanın native CLI oturumu (`resumeId`) sürer. Claude Code ve Codex kendi bağlamını kendisi compact eder. Katman buna karışmaz.
- Takım için ortak bilgi **oturum defteri**nde tutulur. Defter state'ten kural tabanlı üretilir, LLM çağrısı yok:
  - hedef, onaylı plan, iş durumları, her işin kısa çıktısı (ilk ~600 karakter), soru/yanıtlar, Karar/Ders satırları.
- Takım turlarında ham 12 mesajlık geçmiş yerine defter gönderilir. Bütçe ~6000 karakter (~1,5k token).
- Bütçe aşılırsa:
  1. Biten eski işlerin çıktısı tek satıra iner.
  2. Hâlâ aşıyorsa, iş arasında (asla iş ortasında değil) lider tek seferlik kısa özet yazar. Özet defterde eski kısmın yerini alır.
- Kurtarma: CLI "context too long" benzeri hata verirse o ajanın `resumeId` düşürülür, tur defterle yeniden denenir.
- Görünürlük: oturum toplam token/maliyeti ve eşik uyarısı özet panelinde.
- Test: defter bütçe kırpması, eski iş tek satıra iner, kurtarma yolunda `resumeId` sıfırlanır.

### Faz 5 — Hafıza klasörünün aktif kullanımı
- Lider plan turunda `Katman Office/hafiza/MEMORY.md` özeti prompta eklenir (mevcut hafıza bağlamı kullanılır; ekleme gerekiyorsa yalnız plan turuna).
- İş bitince lider raporunda Karar/Ders önerileri listelenir. Onay yine kullanıcıda; oto onay hafızaya yazmaz.
- Önce mevcut `turn()` hafıza bağlamı doğrulanacak. Zaten varsa yalnız lider plan turu için ayar yapılacak.

### Faz 6 — Rehber görsel
- Kod bitip onay verilince: akış şeması ve kısa kullanım rehberi (`yapilacaklar ömer/` altında).

## 3. Sıra ve bağımlılık
1. Faz 1 (plan kapısı) → 2. Faz 2 (oto onay) → 3. Faz 4 (defter) → 4. Faz 3 (canlı görünüm) → 5. Faz 5 → 6. Faz 6.
- Faz 3 bağımsız. İstenirse Faz 1 ile paralel yapılabilir.
- Her faz sonunda `npm test` çalıştırılır. Faz 1 ve Faz 3 sonunda `npm run package` + `node tests/desktop-smoke.cjs`.

## 4. Riskler
- Plan onayı beklerken uygulama kapanırsa bekleyen Promise kaybolur. Çözüm: açılışta `Onay bekliyor` kararları `İptal edildi` yapılır, görev `Beklemede` olur.
- Lider kritik soruyu yanlışlıkla "kritik değil" sayabilir. Lider yanıtları karar listesinde görünür kalır, kullanıcı sonradan görür.
- Canlı aktivite sık state push'u renderer'ı yorabilir. 250 ms sınırı ile çözülür.
- `nativeKey` takım üyeleri değişince oturumu sıfırlar (bilinçli). Defter bu kaybı telafi eder.

## 5. To-Do
- [x] Açık soruları kullanıcıyla netleştir
- [x] F1: `reviewPlan` + `planReview` op + plan kartı + testler
- [x] F2: `autoApprove` alanı + Oto onay kutusu + lider yanıt yolu + testler
- [x] F4: oturum defteri + bütçe + kurtarma + testler
- [x] F3: `activityKind` + `s.live` + Özet/Detaylı görünüm + canlı diff (renkli +/−). Özet/Detaylı seçimi hem ayarlar penceresinde hem durum panelindeki tek tık anahtarda (`localStorage` ile kalıcı). Çalışan ajan noktası nabız animasyonlu (hareketi azalt desteği var).
- [x] F5: lider plan turuna hafıza özeti
- [x] F6: rehber görsel. Kullanıcı kararıyla atlandı.
- [x] Paketle + smoke test (44/44 birim, 14/14 smoke PASS)

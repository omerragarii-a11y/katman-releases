# Katman Uygulama Sırası (Tüm Maddeler)

Kaynaklar:
- `vi3ecode_agentspace_katman_rapor.md` (N1-N13, B1-B11, E1-E14)
- `katman-rapor-degerlendirmesi.md` (A1-A7 ve düzeltilmiş durum tespiti)

Karar (2026-11-26, Ömer): Raporda geçen **her madde** yapılacak; değerlendirmede "yapma / sonra" denenler dahil. Hedef, bir daha geri dönülmeyecek sağlam bir temel.

Sıralama ilkesi: önce temel (kod yapısı, test, ölçüm), sonra depolama ve akış, sonra izolasyon, sonra motor/oturum katmanı, sonra ortak MCP köprüsü ve onun üstüne kurulan etkileşim özellikleri, en son ürün özellikleri. Her adımda: test yeşil, uygulama açılıyor, davranış gerilemesi yok.

Kalıcı kural (A6): AgentSpace / Vi3ecode yalnızca fikir kaynağıdır. Oradan kod, metin, şema veya varlık kopyalanmaz. Çoklu hesap özelliği sağlayıcı kullanım şartları kullanıcıya gösterilerek, kullanıcı açıkça açarsa çalışır.

Durum: `[ ]` bekliyor, `[~]` sürüyor, `[x]` bitti.

---

## Faz 0: Temel

- [~] **1. A1** `main.cjs` alan bazlı modüllere bölünür (`actions/`), davranış değişmez.
- [ ] **2. A7** `npm run smoke`: geliştirme Electron'u ile tüm smoke testlerini çalıştıran tek komut.
- [ ] **3. A2** Motor bazlı süre telemetrisi (başlatma, ilk olay, ilk token, bitiş, MCP açılışı), yerel panel.

## Faz 1: Depolama ve akış

- [ ] **4. N13 + A3** Yerel depo: `node:sqlite` (Electron 45 / Node 22, yerel modül derlemesi gerekmez). Sohbet, görev, olay ve rapor kayıtları satır bazlı; JSON'dan tek seferlik, yedekli geçiş; FTS ile tam metin arama altyapısı.
- [ ] **5. N7** Delta IPC: akış metni ve adım kartları için hafif kanal; tam `snapshot()` yalnızca yapısal değişiklikte. Ana süreç ve renderer donma izleyicileri (250 ms / 500 ms) ve özet.

## Faz 2: Ekip ve ajan izolasyonu

- [ ] **6. E1 + B7** İş başına ve ajan başına git worktree: disk kontrolü, `node_modules` junction, izinli `.env` bağlama, gizli dosya yasağı, en fazla 6 worktree, temizlik; `git merge-tree --write-tree` ön kontrolü, sıralı merge, çakışmada lidere revizyon.
- [ ] **7. E12** Tur bazlı diff inceleme: iş/tur başına değişiklik, dosya bazlı yorum, değişiklik isteği, tek tık birleştirme, rapor kanıt kapısı, DoD listesi, çoklu repo görünümü.
- [ ] **8. E7** Derinlik yönlendirme: `Hızlı / Dengeli / Derin`, "Sen tek başına yap", basit mesajda tam plan atlama.
- [ ] **9. E9** Kaynak yöneticisi: RAM/CPU baskısına göre paralel tavan, çökme fırtınası kesici, yanlış süreç öldürme koruması.

## Faz 3: Motor ve oturum katmanı

- [ ] **10. N3 + B3 + B2** Bağlam izolasyonu (`--setting-sources`, skill kapatma, üst dizin talimatı için "bağlam, kimlik değil" çerçevesi, sabit token yükü göstergesi) ve ajan profiline MCP / araç / skill yetki matrisi.
- [ ] **11. N1 + B1 + E2** Codex app-server sıcak havuzu (thread boşta doğrulaması, ayar değişince geçersiz kılma, Windows süreç ağacı temizliği) ve ACP destekleyen motorlar için park havuzu.
- [ ] **12. N4** Tur ortası yönlendirme (steer), iptal eden "Şimdi gönder"den ayrı.
- [ ] **13. N2** Lazy MCP proxy: disk şema önbelleği, ilk araç çağrısında başlatma, 10 dk boşta kapatma, sırları argv'ye koymama.
- [ ] **14. E5 + B4** Katman'a özel Claude hook'ları (Stop / Notification / UserPromptSubmit), statusLine kota zinciri, Codex rollout izleyici, `elapsed / silent / awaitingUser` kalp atışı, ofiste sağlık rozeti.
- [ ] **15. E4** Süpervizör: kesin iş durumları (`done / failed / timeout / undelivered / waiting_decision / closed_by_user / uncertain`), hata sınıflandırma, sahte başarı / sahte hata tespiti, yeniden teslim.
- [ ] **16. N6 + E10** Çoklu hesap profilleri (kullanıcı onaylı), limit park, reset saatinde otomatik devam, iş bazında park.

## Faz 4: Katman MCP köprüsü ve etkileşim

- [ ] **17. A4** Katman yerel MCP köprüsü: yerel kanal, oturum başına bilet, erişim seviyesine göre araç filtresi, güvenlik incelemesi.
- [ ] **18. N5** İzin, guardrail ve elicitation kartları (`--permission-prompt-tool`), "bu sefer / oturum boyu / reddet", MCP güven kartı.
- [ ] **19. B5 + E8** Yapılandırılmış karar kartları: tipler, zorunlu öneri + gerekçe, geri alınamaz işlem kilidi, son tarih politikası, `cevaplandı -> anlaşıldı -> uygulandı`, paralel üyeleri bloklamama.
- [ ] **20. E6** Dinamik delegasyon: liderin koşu sırasında iş ekleyip geri çekmesi, ekip odası ve `@mention`.
- [ ] **21. E13** Kanban MCP senkronu: üyelerin kart sahiplenmesi, durum, alt görev, DoD.
- [ ] **22. B9** Ajanlar arası danışma (özel not sızıntı korumalı) ve arka plan inceleme.

## Faz 5: Ürün özellikleri

- [ ] **23. N9 + A5 + N11** CLI oturumu içe aktarma, "Terminalde aç" (`--resume`), popout terminal.
- [ ] **24. N8** Zengin sonuç kartı: localhost önizleme, ekran karesi, klasörde göster.
- [ ] **25. N12** Sohbet dallanma ağacı ve tüm geçmişte arama (FTS üstünde).
- [ ] **26. N10 + E14** Motor/model yönlendirici (öneri modu, kullanıcı onaylı) ve mesaj / üye / dalga bazlı maliyet dökümü, takım kapsam sınırı.
- [ ] **27. B6** Bireysel ajan rutinleri ve hatırlatıcılar (onaylı aktivasyon, uygulama açıkken).
- [ ] **28. E3** Lider bağlam tazeleme ve bekleyen raporları tutma (`refreshHold`).
- [ ] **29. B8** Hibrit bellek: BM25, embedding (yerel veya API, seçmeli), ajana özel hafıza, bayatlık etiketinin aramaya yansıması, sır maskeleme.
- [ ] **30. B10** Tekrarlanan işlerden skill önerisi, onay, sürüm / geri alma, motorlar arası senkron, skill sır taraması.
- [ ] **31. E11** Hedefe göre ekip kompozisyonu önerisi, geri alınabilir uygulama, geçmiş koşulara göre optimizasyon.
- [ ] **32. B11** İzinli ve izlenebilir tarayıcı / bilgisayar kullanımı kapısı.

---

## İlerleme Günlüğü

- 2026-11-26: Sıra belirlendi. A1 başladı.

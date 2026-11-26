# Katman Uygulama Sırası (Tüm Maddeler)

Kaynaklar:
- Ana rapor: `vi3ecode_agentspace_katman_rapor.md` (N1-N13, B1-B11, E1-E14)
- Değerlendirme: `katman-rapor-degerlendirmesi.md` (A1-A7 ve düzeltilmiş durum tespiti)

Kararlar (2026-11-26, Ömer):
- Raporda geçen **her madde** yapılacak; değerlendirmede "yapma / sonra" denenler dahil.
- Üç mod (Sohbet, Bireysel Ajan, Ekip) aynı CLI çalıştırma katmanını kullanır. Her madde **ortak çekirdekte bir kez** yazılır. Bir moda özgü fark varsa aynı adımda o mod için **uyarlama** yapılır. Bir modda yapılıp diğerinde unutulan madde kalmaz.
- Bireysel Ajan = rol tanımlı CLI oturumu. Ekip = lider + üyeler, her biri yine CLI oturumu.

Kalıcı kural (A6): AgentSpace / Vi3ecode yalnızca fikir kaynağıdır; kod, metin, şema veya varlık kopyalanmaz. Çoklu hesap özelliği kullanıcı açıkça açarsa ve sağlayıcı şartları gösterilerek çalışır.

Test kuralı: Her adımda ilgili birim testleri. Smoke testleri en sonda, toplu.

Durum: `[ ]` bekliyor, `[~]` sürüyor, `[x]` bitti.

Her adımın satırı: **Ortak** (tek yerde yazılan çekirdek) / **Sohbet** / **Bireysel** / **Ekip** (mod uyarlaması).

---

## Faz 0: Temel

- [x] **1. A1** `main.cjs` alan modüllerine bölündü (`actions/*.cjs`, 191 işlem taşındı, `main.cjs` 4239 -> ~1400 satır).
- [x] **2. A7** `npm run smoke` tek komut (`smoke-run.cjs`, `tests/smoke-run.test.cjs`, `tests/package-files.test.cjs`).

## Faz 1: Akış ve depolama

- [x] **3. N7 + A2** Canlı yama kanalı + donma izleyici + tur telemetrisi (`perf-monitor.cjs`, `ui/live-merge.js`, `live` IPC kanalı).
- [x] **4. N13 + A3** `node:sqlite` depo, JSON'dan yedekli geçiş, FTS5 arama altyapısı (`office-store.cjs`).

## Faz 2: Motor ve oturum katmanı (üç mod ortak)

- [x] **5. N3 + B3 + B2** Bağlam izolasyonu (`CONTEXT_USER_OFF`, `SUBAGENTS_OFF` kota koruma), yetki matrisi, `ROLE_CONTEXT_NOTE`, Yalın Kodlama ön ayarı (`engine.cjs`, `ui/chat-tools-modal.js`, `ui/context-inspector.js`, `office.cjs`).
- [x] **6. N1 + B1 + E2** Sıcak oturum havuzu: Claude `stream-json` (50 dk TTL, önbellek penceresine hizalı) + Codex `app-server` JSON-RPC havuzu + ekip dalga başı ön ısıtma (`session-pool.cjs`, `main.cjs`, `tests/step3-pool-steer-lazy-quota.test.cjs`).
- [x] **7. N4** Tur ortası yönlendirme (`steer`): `SessionPool.steer()`, `normalChatSteer`, `taskSteer`, `leaderNote` canlı enjeksiyon, 3 modda "Yönlendir" düğmesi (`session-pool.cjs`, `normal-chat.cjs`, `office.cjs`, `ui/normal-chat-view.js`, `ui/chat-view.js`, `ui/app.js`).
- [x] **8. N2** Lazy MCP proxy (`mcp-lazy-proxy.cjs`): disk şema önbelleği, ilk `tools/call`'da başlatma, 10 dk boşta kapatma, sırlar yalnız env üzerinden (`engine.cjs`, `tests/step3-pool-steer-lazy-quota.test.cjs`).
- [x] **9. E5 + B4** Kalp atışı ve sağlık: `heartbeat.cjs` (`classifyHeartbeat`, `readCodexRolloutHeartbeat`), `ui/heartbeat-display.js`, `engine.cjs` `inTool`/`lastEventAt`, Normal Sohbet durum şeridi ve Bireysel/Ekip canlı rozetleri.
- [x] **10. E4** Süpervizör: `supervisor.cjs` (`classifyFailure`, `needsNoChangeRetry`, `isSuspiciousSuccess`) üç modda bağlı (`normal-chat.cjs`, `office.cjs`, `team-exec.cjs`).
- [x] **11. N6 + E10** Kota sıfırlanma geri yükleme (`quota.cjs` 5-hour limit / `out of usage credits` dahil), onaylı çoklu hesap profilleri (`account-profiles.cjs`, A6 şart onayı), ekipte tek iş kota parkı (`team-exec.cjs` `parkedQuotaJobs`).

## Faz 3: İzolasyon

- [x] **12. E1 + B7** Worktree genişletme (`worktree.cjs`): disk kontrolü (500 MB), Windows `node_modules` junction, izinli `.env`, gizli dosya birleştirme yasağı, max 6 sınır, bayat temizlik (`reapStale`), `git merge-tree --write-tree` ön çakışma denetimi (`tests/step4-worktree-diff-review.test.cjs`).
- [x] **13. E12** Tur bazlı diff inceleme (`diff-review.cjs`, `ui/diff-review-modal.js`): dosya/satır yorumları, değişiklik isteği promptu, kanıt kapısı, DoD kontrol listesi, çoklu repo diff taraması; 3 modda "Tur İncele" düğmesi.
- [x] **14. E7** Derinlik yönlendirme (`Hızlı / Dengeli / Derin` seçici, `actions/task-ops.cjs`, `office.cjs`) ve plan onayında "Sen tek başına yap" (`planSoloLead` -> `solo`).
- [x] **15. E9** Kaynak yöneticisi (`memoryParallelCap`), çökme fırtınası kesici (`CrashBreaker`), yanlış süreç öldürme koruması (`engine.cjs` `isSafeToKillPid`).

## Faz 4: Katman MCP köprüsü ve etkileşim

- [x] **16. A4** Katman yerel MCP köprüsü (`katman-mcp-bridge.cjs`): yalnız `127.0.0.1`, oturum başına kriptografik Bearer bileti (`timingSafeEqual`), erişim seviyesine göre araç filtresi (`tests/step5-mcp-bridge-workflows.test.cjs`).
- [x] **17. N5** İzin / guardrail / MCP güven kartları (`decision-cards.cjs` `P-xxxx`, `permission_request`, `permissionCardDecide`, oturum onay önbelleği).
- [x] **18. B5 + E8** Yapılandırılmış Karar Kartları (`decision-cards.cjs` `K-xxxx`, 5 tip, zorunlu öneri+gerekçe, geri alınamaz işlem kilidi, son tarih politikası, `bekliyor -> cevaplandi -> anlasildi -> uygulandi` el sıkışması, paralel ekip üyelerini bloklamama).
- [x] **19. E6** Dinamik delegasyon (`team_delegate`, `team_withdraw`) ve ekip odası `@mention` protokolü (`room_post`).
- [x] **20. E13** İki yönlü Kanban MCP senkronu (`kanban_list`, `kanban_claim`, `kanban_update`).
- [x] **21. B9** Ajanlar arası danışma (`ask_agent`, özel not ve sır maskeleme korumalı `sanitizeConsultationText`).

## Faz 5: Ürün özellikleri

- [x] **22. N9 + A5 + N11** CLI oturumu içe aktarma (`listNativeSessions`, `normalChatImportSession`, modal), 3 modda "Terminalde aç" (`normalChatOpenTerminal`, `openSessionTerminal`) ve popout terminal (`terminalPopout`).
- [x] **23. N8** Zengin sonuç kartı çekirdeği (`rich-results.cjs` `extractRichResults`: localhost önizleme URL, görsel/ekran karesi, değişen klasörler, `richResults` op).
- [x] **24. N12** Dallanma ağacı ve tüm geçmişte arama (`rich-results.cjs` `buildBranchTree`, `searchAllHistory` FTS5 + bellek yedekli, `branchTree` / `globalHistorySearch` ops).
- [x] **25. N10 + E14** Öneri modu model yönlendirici (`model-advisor.cjs` `suggestModelAndEffort`), mesaj/ajan/üye/aşama maliyet dökümü (`computeCostBreakdown`) ve takım kapsam sınırı doğrulayıcı (`validateScopePaths`).
- [x] **26. B6** Ajan rutinleri ve hatırlatıcılar (`routines.cjs` `RoutineManager`, erteleme/snooze, açık kullanıcı onayı kapısı, `routineSave` / `routineSnooze` ops).
- [x] **27. E3** Lider bağlam tazeleme ve `refreshHold` işçi raporu tamponlama (`office.cjs` `refreshLeaderContext`, `receiveWorkerReport`).
- [x] **28. B8** Hibrit bellek (`memory.cjs`): BM25 + alan ağırlıklı sıralama, sır maskeleme (`redact`), `MEMORY.md` yazma durdurma (`updateIndexOnly`) ve oturum içi tekrar enjeksiyon önleme (`excludeIds`), ajana özel hafıza (`agentId`), bayat dosya yolu tespiti (`detectStalePaths`).
- [x] **29. B10** Skill önerisi, sürümleme/geri alma, motorlar arası senkron ve sır taraması (`skill-ops.cjs`, `skillPropose` / `skillSync` ops).
- [x] **30. E11** Ekip kompozisyonu önerisi, otonomi modları, geri alma (undo) ve optimizasyon görünümü (`skill-ops.cjs` `analyzeTeamOptimization`, `applyTeamProposalWithUndo`, `teamOptimization` op).
- [x] **31. B11** İzinli tarayıcı / bilgisayar kullanımı kapısı (`skill-ops.cjs` `CuaPermissionGate`: alan adı onayı, hassas işlem engeli, denetim kaydı, `cuaEvaluate` / `cuaApproveDomain` ops).

---

## P0 Ek İyileştirmeler (Kota / Önbellek / Arayüz)

- [x] **Claude 5 saatlik kota yakalama**: `quota.cjs` `QUOTA_RE` artık `"You've hit your 5-hour limit · resets 12:50am (Europe/Istanbul) · out of usage credits"` biçimini yakalayıp otomatik reset beklemesine alır.
- [x] **Claude önbellek patlaması ve alt ajan koruması**: Sıcak oturum TTL 12 dk -> 50 dk (1 saatlik Claude önbellek penceresine hizalı); devam eden oturumda aynı hafıza notlarının her tur tekrar enjekte edilmesi ve `MEMORY.md`'nin her tur yeniden yazılması durduruldu; `subagents:off` (Yalın Kodlama dahil) ile kontrolsüz paralel alt ajan tüketimi kapatılabilir; 155K+ bağlam eşiğinde 200K uzun-bağlam fiyatına çıkmadan proaktif sıkıştırma eklendi.
- [x] **Hatalı tur arayüz düzeltmeleri**: Hatalı normal sohbet yanıtında sahte yeşil `✓ Geçti` doğrulama rozeti gizlendi; Claude `is_error` result olayında sahte `Token kullanımı` adımı üretilmez; üst çubuk ve sağ panelde önbellek yazma/okuma dökümü görünür.

## İlerleme Günlüğü

- 2026-11-26: Faz 0-5 arası tüm 31 madde ve P0 kota/önbellek/arayüz düzeltmeleri tamamlandı ve tam birim test paketiyle doğrulandı.

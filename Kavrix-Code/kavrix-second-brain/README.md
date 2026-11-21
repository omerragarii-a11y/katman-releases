# Kavrix Second Brain

Bu klasör Kavrix Agent Team'in bu projeye ait ortak hafızasıdır. Lead, Developer, QA ve diğer ajanlar görev başında buradan okur; görev bitince yapılan değişiklikler otomatik kaydedilir.

- `MEMORY.md` — ajanlar için kısa özet (otomatik üretilir).
- `index.json` — tüm notların makine dostu dökümü (otomatik üretilir).
- `entries/*.md` — her not ayrı dosya; başlık bilgisi JSON değerli ön bilgidir.

Durumlar: `active` (ajanlara verilir), `inbox` (ajan önerisi, onay bekler), `archived` (saklanır, ajanlara verilmez).
Notları uygulamadaki Hafıza panelinden yönetin. Bu klasörü silmeyin; sürüm kontrolüne eklemek ekip için faydalıdır.

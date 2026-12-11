# GeoRoute AI yol haritası

| Aşama | Sınır | Geçiş kanıtı |
| --- | --- | --- |
| 0 · Tasarım | Referanslar, üç yön, seçilmiş planlama yüzeyi ve erişilebilirlik. | Sekiz tasarım belgesi ile proje becerisi doğrulanır. |
| 1 · Mühendislik temeli | Sözleşme, ajanlar, Python/React iskeleti, Compose ve kilitli bağımlılıklar. Ankara veri örneği ve fizibilite. | Sağlık/hazırlık, tarayıcı başlangıcı, test, PostGIS ve elde edilebilir yol ağı smoke kanıtı. Sınırlar ve kalan işler kaydedilir. |
| 2 · Plan verileri | Kalıcı model, teslimat/araç/depo, doğrulamalı CSV/GeoJSON, harita/liste bağlantısı ve konum düzeltme. | Sentetik senaryoyu içe aktar, hatayı yönet, veriyi kaydet ve ekranda seç. |
| 3 · Yerel planlama | Yol matrisi, ardışık/en yakın/OR-Tools çalışmaları, kapasite/zaman penceresi, atanamayanların incelenmesi. | Değişmez çalışma, gerçek yol matrisi ve geometri, doğrulayıcı, karşılaştırma kuralları ve 10–500 nokta deneyi. |
| 4 · Operasyon arayüzü | Harita ve kuyruk, kaynak yönetimi, kısıt editörü, rota/atama ayrıntıları, kıyas ve kayıtlı değerler. | Bağımsız dört boyut görsel inceleme, uçtan uca yerel operasyon akışı ve yeniden üretilebilir ölçümler. |
| 5 · Asistan ve portföy teslimi | Bağlamsal Türkçe asistan, çevrimdışı sağlayıcı ve tamamlanmış operatör sunumu. | Kaynaklı cevap, gizlilik, açık eylem ve yayınlanabilir demo kanıtı. |

Phase 2 başlamadan kalıcı kaynakların OpenAPI şeması, revizyon ve içe aktarma semantiği ayrı sözleşme revizyonunda sabitlenir. Her aşamada açık blokajlar [ilerleme kaydına](PROGRESS.md) yazılır.

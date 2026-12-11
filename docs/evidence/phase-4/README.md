# GeoRoute AI Phase 2–4 doğrulama kanıtı

## Yol ağı ölçümü

OSRM 26.11.0 MLD, binek araç profili, 16.02.2024 Ankara OpenStreetMap arşivi ve trafik verisi yok. Yerel macOS ARM64, Python 3.13.2 ve OR-Tools 9.15.6755. Girdi tohumu 20261211. Her satır üç tekrarın medyanı, çözücü sınırı 5 saniye. Süre rota kümelerindeki toplam plan süresidir, çalışma süresi çözücü süresidir. Ham ölçüler, hizmet/sürüş süreleri, kapsam karmaları, araç yük oranları ve matris karmaları [road-benchmark.json](road-benchmark.json) dosyasında.

| Teslimat | Atanan | Sıralı km | En yakın km | CVRP km | VRPTW km | VRPTW medyanı |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 10 | 85,058 | 73,938 | 68,615 | 68,615 | 1,49 ms |
| 50 | 48 | 167,379 | 151,380 | 109,648 | 109,648 | 28,90 ms |
| 100 | 95 | 286,234 | 201,605 | 182,554 | 182,554 | 70,10 ms |
| 500 | 474 | 1.230,904 | 651,537 | 577,837 | 576,864 | 1.747,84 ms |

Her ölçekte atanan kimlik karması dört yöntem arasında aynıydı. CVRP müşteri zaman pencerelerini uygulamayan ayrı rejimdir, diğer üç sütun zaman pencerelerini uygular. 500 teslimatta iki OR-Tools yönteminin bazı tekrarlarında rota mesafesi değişti. Bu üç örnekli pilot, yöntemlerin tüm girdilerde aynı sonucu ürettiğini veya çözümün matematiksel olarak en iyi olduğunu göstermez. Atanmayanlar yol ağının çözülemediği sentetik konumları içerir. [Optimizasyon stratejisi](../../OPTIMIZATION_STRATEGY.md) · [GIS kaynağı](../../GEOSPATIAL_FEASIBILITY.md)

```sh
GEOROUTE_ROUTING_URL=http://127.0.0.1:15001 GEOROUTE_ROAD_DATA_DATE=2024-02-16 PYTHONPATH=backend \
  backend/.venv/bin/python scripts/benchmark.py --limit 5 --repeats 3 --matrices .local/benchmark
```

## Arayüz görüntüleri

11 Aralık 2026, Chromium headless, sentetik Ankara-100, yerel OSRM yol geometrisi, `tr-TR` ve Europe/Istanbul. Telefon görüntüleri dokunmatik öykünmeyle alınır. Her yakalama harita `data-map-ready` olana kadar bekler.

| Dosya | İçerik |
| --- | --- |
| `planlama-*`, `rota-*` | 1440 × 900, 1920 × 1080, 1280 × 800 ve 390 × 844 planlama ve seçili rota |
| `karsilastirma-1440x900`, `kisitlar-1440x900` | Eşdeğer çalışma karşılaştırması ve kısıt formu |
| `teslimatlar-1440x900`, `ice-aktarma-1440x900` | Teslimat ayrıntısı ve içe aktarma |
| `bos-1440x900`, `hata-390x844` | Boş çalışma alanı ve API hatası |
| `asistan-1440x900`, `asistan-390x844` | Atanamayan teslimat için asistan yanıtı ve kaynaklar |
| `rota-deuteranopi-1440x900` | Deuteranopi öykünmesinde rota ayrımı |

```sh
GEOROUTE_BASE_URL=http://127.0.0.1:5173 node scripts/phase4-visual.mjs
```

Betik `/runs` için revizyona bağlı tekilleştirme anahtarıyla iki çalışma ister, aynı revizyonda yeni kayıt üretmez.

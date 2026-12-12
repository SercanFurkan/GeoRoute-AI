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

11 Aralık 2026, Chromium headless, `tr-TR`, Europe/Istanbul. Telefon boyutu (390 × 844) dokunmatik ve `isMobile` öykünmesiyle alınır. Her yakalama `.planning-map-canvas[data-map-ready=true]` olana kadar bekler. Dosya adı `<ekran>-<genişlik>x<yükseklik>.png`.

**Kaynak.** Aksi belirtilmedikçe **canlı DEMO yığını** (web 127.0.0.1:5173, gerçek API, PostGIS, yerel OSRM, 2024-02-16 Ankara kesiti): sentetik Ankara senaryosu, 100 teslimat, 5 araç, 1 depo, revizyon 1, hizmet günü 14.12.2026. Gösterilen çalışma son tamamlanan CVRPTW çalışmasıdır (95/100 atanan, 5 atanamayan `unreachable`, 4 rota, `feasible`, doğrulama geçti, yakıt tahmini 12 L/100 km ve 45 TL/L). Tarayıcı bağlamları bu ayarları localStorage'a önceden yazar. Karşılaştırma tablosu aynı revizyon ve günün en son sıralı, en yakın ve CVRPTW çalışmalarından gelir. **Mock** dosyalar `page.route()` yanıtlarıyla üretilir, arka uç yoktur.

| Dosya (her biri 1920x1080, 1440x900, 1280x800, 390x844 için) | İçerik | Tür |
| --- | --- | --- |
| `planlama-*` | Rotalar kuyruğu ve haritada 4 rota, tümü görünür | canlı DEMO |
| `ozet-*` | Çalışma özeti açık (kalite, denetim, Tahmini yakıt). 390'da Çalışma ayrıntısı içinde | canlı DEMO |
| `rota-*` | Rota 01 ayrıntısı açık (bekleme, yük ve çalışma kullanımı, duraklar) | canlı DEMO |
| `atanamayan-*` | Atanamayanlar kuyruğu ve seçili teslimat nedeni (yol ağından ulaşılamıyor) | canlı DEMO (5 gerçek atanamayan) |
| `ayarlar-*` | Optimizasyon ayarları: algoritma, hedef, süre, araç listesi, yakıt | canlı DEMO |
| `karsilastirma-*` | Algoritma karşılaştırması: sıralı, en yakın, CVRPTW ve fark durumu | canlı DEMO |
| `teslimatlar-*`, `araclar-*`, `depolar-*` | Tablo öncelikli kaynak bölümleri | canlı DEMO |
| `harita-390x844`, `liste-390x844` | Yalnız telefon: seçili duraklı harita ve rota listesi | canlı DEMO |
| `kayitli-olcum-1440x900` | Kayıtlı ölçüm sekmesi (Phase 3 JSON, canlı çalışma değil) | canlı DEMO arayüzü, statik ölçüm verisi |
| `ice-aktarma-1440x900`, `asistan-1440x900`, `asistan-390x844`, `rota-deuteranopi-1440x900` | İçe aktarma penceresi, çevrimdışı mock asistan yanıtı, deuteranopi öykünmesi | canlı DEMO (asistan sağlayıcısı `offline_mock`) |
| `bos-mock-1440x900`, `bos-mock-390x844`, `bos-mock-liste-390x844` | Boş çalışma alanı | **mock** (workspace ve runs boş yanıt) |
| `hata-mock-1440x900`, `hata-mock-390x844` | API 503 `database_unavailable` | **mock** (503 yanıtı) |

Toplam 48 PNG, ayrıntılı yakalama günlüğü ve sayfa yatay taşma bulguları [capture-log.json](capture-log.json) dosyasında.

```sh
GEOROUTE_BASE_URL=http://127.0.0.1:5173 node scripts/phase4-visual.mjs
```

Betik eski PNG dosyalarını siler. Teslimat, araç ve depo kaydı değiştirmez. Üç yöntem (sıralı, en yakın, CVRPTW) bu revizyon ve gün için yakıt varsayımlı tamamlanmış çalışma olarak yoksa, revizyona bağlı tekilleştirme anahtarıyla yalnız onları ekler.

## Canlı entegrasyon testleri

`frontend/tests/live.spec.ts`, mock değil, gerçek web, API, PostGIS ve OSRM ile çalışır.

```sh
cd frontend
GEOROUTE_LIVE_DEMO_URL=http://127.0.0.1:5173 GEOROUTE_LIVE_BASE_URL=http://127.0.0.1:15175 npx playwright test live.spec.ts
```

DEMO paketi (12 adımlık sahip akışı) yalnız çalışma ekler ve localStorage ayarı yazar. QA paketi teslimat oluşturma, düzenleme, silme, CSV önizleme (yinelenen ve geçersiz satır), 409 ve 422 sözleşme durumları, araç alt kümesi ve uçtan uca akışı çalıştırır.

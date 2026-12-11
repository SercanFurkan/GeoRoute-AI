# Phase 3 rota optimizasyonu ölçümü

**11 Aralık 2026 · ölçülmüş değerler.** Ham çıktı [benchmark.json](benchmark.json). Veri sentetiktir, maliyetler tahmindir. Trafik kullanılmadı.

## Koşullar

| Alan | Değer |
| --- | --- |
| Veri | `generate_ankara.py`, tohum `20261211`, kimlikler `ankara-synthetic-{10,50,100,500}-seed-20261211`, hizmet günü 2026-12-14, Europe/Istanbul |
| Yol kaynağı | Yerel OSRM 26.11.0 MLD araç profili, Ankara OSM kesiti **16 Şubat 2024**, grafik `bbbike-ankara-20240216-b7f5f8c19f11414b`. Yönlü mesafe (m) ve süre (s) matrisi. Dört matris önceki dondurulmuş kopyayla bayt düzeyinde eşleşti. |
| Çözücü | OR-Tools 9.15.6755, `PATH_CHEAPEST_ARC` + `GREEDY_DESCENT`, LNS kapalı, `solution_limit=1000`, amaç mesafe. Süre sınırı 1/3/10/30 sn; bütçenin 1/3'ü zorunlu kapsama, kalanı kısmi kapsama kurtarması. |
| Tekrar | Algoritma başına bir kayıt dışı ısınma, sıraları dönüşümlü 3 ölçüm. Bütün hücrelerde üç tekrar aynı rotaları verdi. |
| Donanım | Apple M2, 8 mantıksal çekirdek, 8 GiB, macOS 26.5 arm64, CPython 3.13.2 |
| Kod | `7147672` + bu dilimin commit edilmemiş değişiklikleri (kayıt `code_revision`) |
| Yakıt varsayımı | 12 L/100 km, 45 TRY/L. Gösterim amaçlı sabit varsayım, ölçülmüş veya piyasa değeri değil. `litre = mesafe_m / 100000 × L/100km`, `maliyet = litre × TRY/L`. |

```sh
cd backend && GEOROUTE_ROUTING_URL=http://127.0.0.1:15001 GEOROUTE_ROAD_DATA_DATE=2024-02-16 \
  GEOROUTE_ROAD_GRAPH_ID=bbbike-ankara-20240216-b7f5f8c19f11414b PYTHONPATH=.:../scripts \
  ../.local/backend-venv/bin/python -W error ../scripts/benchmark.py --matrices ../.local/benchmark \
  > ../docs/evidence/phase-3/benchmark.json
```

## Sonuçlar

Mesafe km, plan süresi saat (seyahat + hizmet + bekleme), çalışma süresi çözücü medyanı (ms). Bütün koşularda bağımsız denetleyici **0 kısıt ihlali** saydı.

| Teslimat / araç | Yöntem | Atanan / atanamayan | Mesafe | Plan süresi | Araç | Yük oranı | Çözüm süresi | Tahmini yakıt TRY |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 / 1 | Sıralı | 10 / 0 | 85,1 | 3,91 | 1/1 | 0,38 | 0,08 | 459 |
| | En yakın | 10 / 0 | 73,9 | 3,85 | 1/1 | 0,38 | 0,08 | 399 |
| | OR-Tools VRPTW | 10 / 0 | 68,6 | 3,74 | 1/1 | 0,38 | 1,9 | 371 |
| 50 / 3 | Sıralı | 48 / 2 | 167,4 | 11,18 | 3/3 | 0,69 | 0,8 | 904 |
| | En yakın | 48 / 2 | 151,4 | 11,97 | 3/3 | 0,69 | 0,9 | 817 |
| | OR-Tools VRPTW | 48 / 2 | 109,6 | 9,99 | 3/3 | 0,69 | 32,8 | 592 |
| 100 / 5 | Sıralı | 95 / 5 | 286,2 | 20,38 | 4/5 | 0,99 | 2,3 | 1.546 |
| | En yakın | 95 / 5 | 201,6 | 18,36 | 4/5 | 0,99 | 3,0 | 1.089 |
| | OR-Tools VRPTW | 95 / 5 | 182,6 | 17,33 | 4/5 | 0,99 | 80,6 | 986 |
| 500 / 25 | Sıralı | 474 / 26 | 1.230,9 | 97,51 | 21/25 | 0,96 | 59,0 | 6.647 |
| | En yakın | 474 / 26 | 651,5 | 82,59 | 21/25 | 0,96 | 83,7 | 3.518 |
| | OR-Tools VRPTW | 474 / 26 | 573,1 | 82,32 | 21/25 | 0,96 | 3.117 | 3.095 |

**Karşılaştırma kapısı.** Sıralı, en yakın ve VRPTW her ölçekte aynı kimlik kümesini atadı ve aynı kısıt rejimini kullandı, bu yüzden farklar hesaplandı. VRPTW sıralı yönteme göre mesafeyi %19,3 / %34,5 / %36,2 / %53,4, plan süresini %4,4 / %10,6 / %15,0 / %15,6 azalttı. Aynı varsayımla tahmini yakıt maliyeti farkı 89 / 312 / 560 / 3.552 TRY. Kısıt rejimi farklı olduğu için CVRP her ölçekte `constraint_regime_changed` ile karşılaştırma dışında kaldı.

## Gözlemler ve sınırlar

- **Atanamayanların hepsi `unreachable`.** Bu teslimatlar için yönlü matriste depodan gidiş veya dönüş yolu yok (`null`). Matristeki erişilemez hücre sayısı 0 / 200 / 985 / 25.376. Neden matris kanıtına dayanır; kopuk yol parçaları 2024 OSM kesitine ve sentetik noktaların oturtulmasına aittir.
- **Optimallik iddiası yok.** OR-Tools her ölçekte `ROUTING_SUCCESS` döndü, sonuç `feasible` olarak kaydedildi. `ROUTING_OPTIMAL` görülmedi.
- **Bağlayıcı sınır çözüm limiti.** 500 teslimatta arama 30 sn yerine yaklaşık 3,1 sn'de 1.000 çözüm limitine ulaştı. Daha uzun arama daha iyi sonuç verebilir; bu koşu tekrar üretilebilirlik için limiti sabit tutar.
- **CVRP ve VRPTW aynı rotayı verdi.** Bu veri setinde pencereler (08.30–17.00 aralığı) seçilen rotayı bağlamadı. CVRP pencere beklemesi saymadığı için plan süresi daha kısa görünür ve karşılaştırılmaz.
- **API bloklanması ölçümü.** 500 teslimatlık VRPTW çözümü arka plan iş parçacığında koşarken ana iş parçacığının 10 ms uyku sonrası uyanma gecikmesi en çok 10,9 ms, medyan 8,8 ms oldu (137 örnek). OR-Tools Python geri çağrıları GIL'i kısa aralıklarla alıyor ama süreci kilitlemiyor.
- Tek tohum ve tek donanım. Sonuçlar bu kesit ve tohum için geçerlidir; saha süresi veya trafik içermez.

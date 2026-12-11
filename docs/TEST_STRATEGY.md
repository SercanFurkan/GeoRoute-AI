# GeoRoute AI test stratejisi

## Temel doğrulama

| Katman | Komut ve kanıt |
| --- | --- |
| Fixture | `python3 -B -m unittest discover -s scripts/data -v` ve `python3 scripts/data/generate_ankara.py \\| cmp - data/demo/ankara-100.json`. |
| Backend | `cd backend && uv sync --locked && uv run --locked pytest -q -W error`. Ağdan bağımsız liveness, hatalı/hazır olmayan bağımlılık ve Alembic temel sözleşmesi. |
| Frontend | `cd frontend && npm ci && npm run build`. Node 22.12+ ve kilit dosyası. |
| Tarayıcı | `cd frontend && npx playwright install chromium && npm run test:e2e`. Sağlık isteği kontrollü sözleşme senaryolarıyla sınanır. Yerel gerçek proxy ayrıca Compose ile sınanır. |
| Altyapı | Kökten `docker compose --env-file .env.example config --quiet`, ardından `docker compose --env-file .env.example up --build -d --wait`. `curl` ile 8000 canlılık/hazırlık, 5173 frontend/proxy. `docker compose exec -T db psql` ile PostGIS ve SRID. |
| PostGIS Pytest | Veritabanı göçü sonrası backend komutuna `GEOROUTE_TEST_DATABASE_URL` ekle. Yalnız proje test veritabanını hedefle. |
| GIS | [Tarihli yol ağını](GEOSPATIAL_FEASIBILITY.md) hazırla, yerel Table/Route yanıtı, pozitif ve ulaşılamayan örnekleri kaydet. Genel erişimli rota demo sunucusu CI girdisi olamaz. |

Test örnekleri, servis bağlanamazken liveness yanıtının açık kalması, readiness hatalarının sebep veya kimlik bilgilerini sızdırmaması, test verisi üretiminin deterministik olması ve proxy'nin gerçek API ile iletişimini kapsar.

## Sonraki dilimlerin testleri

- CSV ve GeoJSON için geçersiz koordinat, yinelenen kimlik, zaman formatı, yeniden deneme ve atomik kayıt. SQL ve PostGIS sorguları geçici test veritabanında.
- Solver için küçük elle doğrulanmış yönlü matrisler, veri kaynağı kesintisi, zaman penceresi, kapasite, aynı sayıda farklı atama ve teslimat çiftleri. Benchmark, semantik doğrulama ile performans ölçümünü ayrı kaydeder.
- AI için çevrimdışı mock, strict/extra-forbid argümanlar, erişilemeyen kimlik, eskimiş revizyon, metin içinden talimat ve üretim anahtarının yokluğu.
- Tarayıcı için planlama kritik iş akışları, mobil, klavye, ekran okuyucu, yükleme/hata ve görsel kontrol. Dört gerçek ekran görüntüsü, bağımsız inceleme ve sekiz ölçüt, [Phase 0 kabul koşullarına](design/UI_ACCEPTANCE_CRITERIA.md) göre kayda alınır.

Yerel sonuçlar [ilerleme kaydına](PROGRESS.md) test tarihi, sürüm ve gerçek çıktı ile yazılır. GitHub Actions, yalnız çalıştırma kaydı görüldüğünde uzak CI kanıtı sayılır.

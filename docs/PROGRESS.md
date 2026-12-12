# GeoRoute AI ilerleme kaydı

## Phase 2–4 uygulama

**Phase 2 · 11 Aralık 2026.** Kalıcı teslimat, araç ve depo yönetimi, CSV/GeoJSON içe aktarma, örnek senaryo, yerel Ankara altlığı ve OSRM uçları eklendi. Canlı PostGIS ile **42 test geçti**. Aynı demo ikinci kez yüklendiğinde revizyon ve kayıt sayıları değişmedi. Canlı Vite vekili üzerinden iki yönlü sonuç 2373 m/2902 m, GeoJSON 117 konum, ağ dışındaki nokta açık `unreachable`. Phase 2 tarayıcı import testi geçti. Phase 3 girdi sözleşmesi kilitlendi.

**Phase 4 · 11 Aralık 2026.** Operasyon arayüzü üç bağımsız inceleme ve düzeltme döngüsünden geçti. Son puanlar görsel incelik, özgünlük, kullanılabilirlik, bilgi hiyerarşisi ve işlevsel bütünlükte 8, harita etkileşimi, tutarlılık ve erişilebilirlikte 7. Durum **kabul bekliyor**, kalan ihlaller [tasarım incelemesinde](design/DESIGN_REVIEW.md#döngü-3--11-aralık-2026-son-döngü-p08-asistan-dahil). Dört boyut, karşılaştırma, kısıt, boş, hata, asistan ve deuteranopi görüntüleri [kanıt klasöründe](evidence/phase-4/README.md), `scripts/phase4-visual.mjs` ile yeniden üretilir. Backend **90 test**, Playwright **11 test**, yalıtılmış QA yığınında `live.spec.ts` uçtan uca geçti.

**Phase 4 tamamlama · 12 Aralık 2026.** Araç seçimi (`vehicle_ids`), çalışma özeti, optimizasyon ayarları, rota başına görünürlük ve desen kodlaması, tek Karşılaştır diyaloğu (algoritmalar, iki çalışma, kayıtlı ölçüm), Teslimatlar/Araçlar/Depolar tabloları, harita Katmanlar denetimi ve sığdırma. Backend **119 test**, Playwright mock **57 passed**, canlı `live.spec.ts` son koşu 6/7 (QA uçtan uca açık), 12 adımlı sahip akışı demo yığınında geçti. Üç bağımsız tasarım döngüsü: son puanlar 8 kategoride 8, Erişilebilirlik ve Duyarlı tasarım 7; kapı **geçmedi**, VoiceOver örneklemesi yok. [İnceleme](design/DESIGN_REVIEW.md) · [Kanıt](evidence/phase-4/README.md) · [Devir](HANDOFF.md)

**Phase 5 · 11 Aralık 2026 (başladı).** Salt okunur `POST /api/v1/assistant/ask`, sağlayıcı arayüzü, ağ çağrısı yapmayan çevrimdışı mock sağlayıcı, üç izinli araç, strict Pydantic modelleri, kapsam ve çağrı sınırları. Arayüzde teslimat ve rota ayrıntısında **Asistana sor** paneli, kaynak bağlantıları, eski bağlam bildirimi ve hata kurtarma. 11 backend ve 4 Playwright asistan testi. Gerçek Anthropic sağlayıcısı yok, ücretli çağrı yapılmadı. [API sözleşmesi](API_CONTRACT.md#phase-5--bağlamsal-asistan)

**Phase 3 · 11 Aralık 2026 (tamamlama dilimi).** Hedefli doğrulamada dört algoritmanın çalıştığı, ancak OR-Tools içe aktarmasının `-W error` altında çıkış kodu 139 ile çöktüğü görüldü. Kök neden macOS arm64 tekerleğinin SWIG 4.3.1 başlangıç kodu; dar uyarı filtresi, ana iş parçacığında içe aktarma ve alt süreç regresyon testiyle kapatıldı. Eklenenler: yapılandırılabilir amaç (`distance`/`duration`), bekleme süresi, araç ve yük kullanımı, bağımsız ihlal sayacı, `feasible`/`proven_optimal` ayrımı, şeffaf yakıt ve maliyet tahmini, eşit varsayımlı tasarruf karşılaştırması, `GET /runs/{id}/geometry`. Backend **116 test** geçti. 10/50/100/500 ölçümü gerçek yerel OSRM matrisiyle üç tekrarda aynı rotaları verdi, 0 ihlal; VRPTW sıralı yönteme göre mesafeyi %19–53 azalttı, 500 teslimat ≈3,1 sn. QA yığınında beş canlı çalışma tamamlandı, `live.spec.ts` geçti. [Ölçüm raporu](evidence/phase-3/BENCHMARK.md)

**11 Aralık 2026 · Phase 1.** React ve FastAPI çalışma alanları, kilitli bağımlılıklar, Alembic başlangıç göçü, Compose, PostGIS, yerel smoke ve tarayıcı testleri doğrulandı. Sağlık sözleşmesi sabitlendi. Bir sonraki dilim kalıcı plan verileri ve harita/liste bağlantısı. [API sözleşmesi](API_CONTRACT.md) · [Yol haritası](ROADMAP.md)

## Korunan bağlam ve ajanlar

- Başlangıçta [AGENTS.md](../AGENTS.md), sekiz Phase 0 tasarım belgesi, proje tasarım becerisi, repo yapısı ve Codex ayarları okundu. Sekiz belge ile tasarım becerisi başlangıç SHA-256 değerleriyle eşleşti. `AGENTS.md` mühendislik kurallarıyla genişletildi.
- CLI `0.171.0`, sürüme ait yapılandırma şeması ve GPT-6.2 Sol `medium`/`high` katalog kaydı doğrulandı. Eskiden `.codex/agents/` boştu. Dokuz yerel ajan profili ve dört paralel alt ajan sınırı eklendi. Gerçek oturum açılanlar Software Architect, GIS Engineer, Optimization Engineer, Backend Engineer, Frontend Engineer ve Code Reviewer. AI, DevOps ve QA profilleri yapılandırıldı. DevOps entegrasyonu ve son QA lider tarafından yürütüldü. [Sorumluluklar](AGENT_RESPONSIBILITIES.md)

## Çalıştırılan kontroller

| Kontrol | Gerçek çıktı veya kapsam |
| --- | --- |
| Backend · CPython 3.13.2 | `pytest -q -W error` ve izole Compose PostGIS adresi ile **17 passed in 0.61s**. Opsiyonel canlı veritabanı testi dahil. Hatalı DSN için API 503 ve temizlenmiş Alembic iletisi ayrıca sınandı. |
| Frontend · Node 22.23.5 | TypeScript ve Vite üretim derlemesi geçti. Playwright Chromium **4 passed in 4.8s**. MapLibre giriş paketi boyutu için Vite tavsiyesi açık. |
| Gerçek web/API | Compose web, API ve veritabanı `healthy`. 8000 canlılık **200** `{"status":"ok"}`, hazırlık **200** `{"status":"ready"}`, 5173 aynı köken proxy sağlığı **200** `{"status":"ok"}`. Yerel API veritabanı olmadan çalıştırıldığında canlılık 200, hazırlık 503. |
| Gerçek Chromium | Compose'un 5173 portu ile 1440 × 900, 1920 × 1080, 1280 × 800 ve 390 × 844 boyutlarında harita tuvali ve API durumu görüldü. Dış yatay taşma ve sayfa hatası gözlenmedi. Gerçek servis görüntüleri yerel `.local/phase1-browser/` dizininde. |
| Compose/PostGIS | Docker 29.8.1 ve Compose 5.5.1, Linux ARM64. PostgreSQL **17.12**, PostGIS **3.7**, Alembic `0001_postgis`. `ST_AsGeoJSON` boylam/enlem sırası, SRID 4326 ve 20 m yakın/uzak sorguları beklenen değerleri döndürdü. |
| Doğrulanmış yerel yol ağı | OSRM 26.11.0 MLD, tarihsel Ankara OSM arşivinde yönlü iki nokta matrisi, GeoJSON LineString ve `NoSegment` verdi. A → B 2372,8 m / 171,4 sn ve B → A 2901,8 m / 188,6 sn. [GIS ölçüm ve kaynakları](GEOSPATIAL_FEASIBILITY.md#observed-results) |
| Sentetik başlangıç verisi | `unittest discover -s scripts/data` **4/4**. Üretilen JSON kayıtlı 100 teslimat, beş araç ve bir depolu dosyayla birebir eşleşti. [Fixture](../data/demo/ankara-100.json) |
| OR-Tools | İzole CPython 3.13 macOS ARM64 ortamı `OR-Tools 9.15.6755 arm64 native solve: x=1`. Rota algoritmaları ve ölçek benchmark'ı için yöntem hazır. [Optimizasyon stratejisi](OPTIMIZATION_STRATEGY.md) |
| GitHub Actions | Backend, frontend/Chromium ve Compose için iş akışı eklendi. Bu oturumda uzak Actions çalışması yok. [CI](../.github/workflows/ci.yml) |

## Bağımsız inceleme

Code Reviewer TCP bazlı veritabanı hazırlık denetimini, CI komutunu, DSN hatalarının temizlenmesini ve PostGIS sürüm sabitlemesini yeniden inceledi. Frontend'in dört Playwright görüntüsünü ve 390 × 844 hata görüntüsünü görsel olarak kontrol etti. Görünür **Ankara’ya dön** ve tam görünür **Yeniden dene** odakı sonrası kabuk kullanılabilirlik puanı 7'den 8'e çıktı. İnceleyici görsel incelik, bilgi hiyerarşisi, harita etkileşimi, tutarlılık ve işlevselliği kabuk kapsamında 8/10 olarak kaydetti. Özgünlük ve erişilebilirlik için tam kapsamlı puan verilmedi. Phase 0 planlama iş akışlarının kabulü ve WCAG denetimi planlama özelliğiyle yapılır. [Kabul ölçütleri](design/UI_ACCEPTANCE_CRITERIA.md)

## Sınırlar

Güncel Türkiye yol arşivi indirmesi zaman aşımına, Orta Anadolu alternatifi HTTP 502'ye uğradı. Yerel smoke 16 Şubat 2024 tarihli gerçek Ankara OSM arşiviyle çalıştı. Güncel Türkiye yol kapsamı ve kopuk ağ çiftleri açık. 10/50/100/500 ölçümü tek tohum, tek donanım ve üç tekrarlık pilottur; OR-Tools optimum kanıtlamadı. Asistan yalnız çevrimdışı mock sağlayıcıyla çalışır, gerçek sağlayıcı sahibin onayını bekler. Phase 4 arayüzü kabul bekliyor. GitHub uzak deposu ve CI'ın ilk uzak koşusu yok. Bu sınırlar mühendislik temelinin doğrulamasından ayrı olarak [yol haritasına](ROADMAP.md) bağlandı.

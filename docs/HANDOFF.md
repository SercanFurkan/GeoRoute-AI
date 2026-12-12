# GeoRoute AI devir notu

Claude Code ve Codex oturuma bu dosyayı okuyarak başlar, bitirirken günceller ve commit eder. Aynı anda yalnız bir ajan dosya yazar.

## Durum

| Alan | Değer |
| --- | --- |
| Şu an kimde | Boşta |
| Aktif dal | `main` (push yok) |
| Son güncelleme | 12 Aralık 2026 · Claude Code (kullanım limiti nedeniyle son puanlama yapılmadan devredildi) |
| Güncel faz | Phase 4 tamamlama: uygulama bitti, son bağımsız döngüde 8/10 kategori 8, Erişilebilirlik ve Duyarlı tasarım 7. Lider düzeltmesi sonrası yeniden puanlanmadı. |

## Bu oturumda yapılan (commit 302fb9e → a09493f)

- **Backend**: `POST /runs` isteğe bağlı `vehicle_ids` (araç seçimi), `requested_vehicle_ids`, `unknown_vehicle_ids` 422. Sözleşme `docs/API_CONTRACT.md` "Phase 4 eki". Asistan süre biçimi arayüzle aynı (tam dakika).
- **Frontend**: Çalışma özeti (yan yuvada panel), Optimizasyon ayarları diyaloğu (algoritma açıklamaları, amaç, süre sınırı, araç seçimi, yakıt, ön kontrol, GG.AA.YYYY tarih), rota başına görünürlük + çizgi deseni (renk dışı ikinci kodlama), rota ayrıntısında bekleme/kullanım/yakıt (Tahmini), tek "Karşılaştır" diyaloğu (Algoritmalar + İki çalışma + Kayıtlı ölçüm sekmeleri, "Üç yöntemi çalıştır"), Teslimatlar/Araçlar/Depolar tablo ekranları (`ResourceTables.tsx`), harita Katmanlar denetimi, "Seçili rotaya sığdır", ilk açılışta plana sığdırma, etiket çakışma düzeltmeleri, her zaman bağlı canlı bölgeler.
- Terim "Kısıtları düzenle" → "Optimizasyon ayarları" (kod ve tasarım belgeleri).

## Son doğrulamalar (gerçekten çalıştırıldı)

| Kontrol | Sonuç |
| --- | --- |
| Backend `pytest -W error` + ruff | **119 passed**, temiz (QA PostGIS 15432) |
| Frontend lint, tsc, `npm run build` | temiz (yalnız >500 kB parça uyarısı) |
| Playwright mock | **57 passed**, 7 skipped (canlı) |
| Playwright canlı (`live.spec.ts`) | son koşu **6 passed, 1 failed**: QA yığını "end to end on QA data…" (satır 453). Önceki koşularda 7/7 geçti; son lider CSS değişikliği sonrası incelenmedi. **İlk iş bunu tekrar koş ve düzelt.** |
| Kanıt | `docs/evidence/phase-4/` 54 PNG, dört boyut, `scripts/phase4-visual.mjs` ile yeniden üretilir |
| Bağımsız kod incelemesi | kritik yok, 2 önemli + 5 küçük bulgu düzeltildi |

## Bağımsız tasarım incelemesi (3 döngü bitti)

Döngü 3 puanları: Görsel incelik 8, Özgünlük 8, Profesyonel görünüm 8, Bilgi hiyerarşisi 8, Harita etkileşimi 8, Kullanılabilirlik 8, Tutarlılık 8, **Erişilebilirlik 7**, **Duyarlı tasarım 7**, İşlevsel bütünlük 8. Kapı: **geçmedi**. Ayrıntı `docs/design/DESIGN_REVIEW.md` "Phase 4 tamamlama".

Döngü sonrası lider düzeltmeleri (puanlanmadı): R1 telefonda "Çalışma ayrıntısı" açılınca kapsam sayılarının kelime kelime kırılması (390/320'de artık tek satır sayılar, Playwright ölçümüyle doğrulandı), R2 1280'de kaynak sayfası kapsam çubuğu tam genişlik (1232 px), asistanın "17 sa 19 dk" farkı.

## Açık kalanlar

1. Canlı QA uçtan uca testinin son koşudaki hatası (yukarıda).
2. Gerçek ekran okuyucu (VoiceOver) örneklemesi hiç yapılmadı; Erişilebilirlik 8 için şart.
3. P2: kuzeybatı kümesinde durak numaraları 13/17/18 atanamayan elmaslarla çakışıyor (`rota-1440`); 1440/1920 yan panelde Konum iki satıra kırılıyor; telefon genişletilmiş kapsamda "Revizyon" ortalanmış görünüyor.
4. P01/P04/P06 inceleyici tarafından salt okunur sınırda kısmi: içe aktarma onayı, karma dosya ve bağımsız sağlayıcı hataları yalnız ekip testleriyle kanıtlı.
5. **Sahip geri bildirimi (12.12, yapıldı: düz çizgi):** rota çizgilerindeki kesikli/noktalı desen (R2–R4) ve ortak yolda üst üste binen çizgilerin çizgili görünümü garip bulunuyor. Desen, inceleyicinin renk körlüğü/gri ton bulgusu için eklendi (`MapWorkspace.tsx` line-dasharray). Öneri: varsayılan düz çizgi + beyaz kılıf + ortak koridorda `line-offset`, desen yalnız Katmanlar içinde "Desenli rota çizgileri" seçeneğiyle; rota çipleri renksiz kimliği taşımaya devam eder.
6. **Sahip geri bildirimi (12.12):** "Çalışma" seçicisi anlaşılmıyordu. Yapıldı (cfec40b): etiket "Rota sonucu", seçenekler "Sonuç 38 · Kapasite ve saat aralığı · 95/100 atandı · 182,6 km · 12/12 18:45 · en yeni", güncel plan / önceki plan sürümleri grupları, kimlik yok. Sonra (12.12) tüm arayüzde sade ad: `runs-api.ts` `algorithmNames` tek kaynak — Hızlı taslak (sıralı), En yakın durak, Yalnız yük sınırı (CVRP), Akıllı plan (CVRPTW); açıklamalar kısaltmasız; "Plan niteliği: Kurallara uyan plan (en iyisi olduğu kanıtlanmadı)". Rota çizgileri düz, her rotanın durakları kendi renginde numaralı. Kalan: kanıt PNG'leri ve tasarım belgeleri eski adları gösteriyor (`scripts/phase4-visual.mjs` ile yeniden üret), canlı spec yeni adlara çevrildi ama koşulmadı, belgelerde (DESIGN_SYSTEM "Harita kodlaması") desen kuralı güncellenmeli.
7. **Sahip geri bildirimi (12.12, yapıldı):** rota renginde numaralı damla imleçler (`pinImage`, MapWorkspace.tsx) ve seçili/üzerine gelinen noktada bilgi kartı (rota, durak, varış, hizmet; atanamayanda neden; depo). Kalan: genel yakınlaştırmada çakışan imleçler gizleniyor (küme halkası/sayı ile gösterilebilir), kanıt PNG'leri yeniden üretilmeli.
8. Yeniden puanlama (döngü 3 sonrası lider düzeltmeleri dahil) — AGENTS.md'ye göre döngü sınırı doldu; sahip karar verirse tek doğrulama turu.

## Çalıştırma

- Demo (sahip incelemesi): http://127.0.0.1:5173 (API 8000), 100 sentetik teslimat / 5 araç / 1 depo, revizyon 6 (kayıtlar fixture ile birebir). Yeniden kurma: `docker compose -p georoute-phase1-verify --env-file .env.example up -d --build --no-deps api web`
- QA (değişken test verisi): web 15175, API 18000, DB 15432, OSRM 15002. `POSTGRES_PORT=15432 GEOROUTE_API_PORT=18000 GEOROUTE_WEB_PORT=15175 GEOROUTE_ROUTING_PORT=15002 docker compose -p georoute-phase234-qa --env-file .env.example up -d --build --no-deps api web`
- Testler: `cd frontend && npx playwright test`; canlı: `GEOROUTE_LIVE_DEMO_URL=http://127.0.0.1:5173 GEOROUTE_LIVE_BASE_URL=http://127.0.0.1:15175 npx playwright test tests/live.spec.ts`. Backend: `cd backend && UV_PROJECT_ENVIRONMENT=../.local/backend-venv GEOROUTE_TEST_DATABASE_URL=postgresql+psycopg://georoute:georoute_local_only@127.0.0.1:15432/georoute /private/tmp/georoute-phase1-backend-venv/bin/uv run --locked pytest -q -W error`

## Bilinen sınırlar

- OR-Tools optimum kanıtı yok (`feasible`), trafik yok, yakıt çalışma başına filo varsayımı, kalıcı araç "uygunluk" alanı yok (çalışma başına seçim).
- 2024 OSM kesitinde 5/100 teslimat erişilemez (`unreachable`).
- Demo ve QA veritabanlarına canlı testlerden ek çalışma kayıtları eklendi (silinmedi).
- Gerçek Anthropic adaptörü ertelendi (mock). GitHub uzak depo ve CI ilk koşusu yok.

## Sıradaki işler

1. `live.spec.ts` QA uçtan uca hatasını düzelt, 7/7 al.
2. VoiceOver örneklemesi (sahip makinesinde) ve Açık kalanlar P2'leri; ardından sahip onayıyla tek doğrulama puanlaması → Phase 4 kabul.
3. Phase 5 devamı: gizlilik testi, portföy sunum belgesi. GitHub özel depo ve CI (sahip onayıyla).

## Çalışma kuralları

- Her dilim ayrı commit. Paralel çalışmada ayrı dal veya `git worktree` (`codex/...`, `claude/...`).
- Limit biterse: yarım işi "WIP" commit et, bu dosyayı güncelle, "Şu an kimde" → "Boşta".
- `uv` sabit 0.13.14: `/private/tmp/georoute-phase1-backend-venv/bin/uv` (tmp, kaybolabilir).

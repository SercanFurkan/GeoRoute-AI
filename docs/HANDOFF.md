# GeoRoute AI devir notu

Claude Code ve Codex oturuma bu dosyayı okuyarak başlar, bitirirken günceller ve commit eder. Aynı anda yalnız bir ajan dosya yazar.

## Durum

| Alan | Değer |
| --- | --- |
| Şu an kimde | Claude Code |
| Aktif dal | `main` (push yok) |
| Son güncelleme | 11 Aralık 2026 · Claude Code |
| Güncel faz | Phase 3 tamamlama dilimi bitti. Phase 4 kabul bekliyor, Phase 5 başladı (mock asistan). |

## Son yapılan (Phase 3 tamamlama)

- **OR-Tools 139 çökmesi çözüldü.** Yalnız `-W error` altında, macOS arm64 tekerleğinde (SWIG 4.3.1) oluşuyor; Linux aarch64 tekerleği (SWIG 4.4.1) etkilenmiyor. Dar uyarı filtresi + çözücünün `runs.py` yüklemesinde ana iş parçacığında içe aktarılması + alt süreç regresyon testi (mutasyonla doğrulandı). Ayrıntı `docs/OPTIMIZATION_STRATEGY.md` sonu.
- **Motor** (`backend/georoute_api/optimization.py`): `objective` (`distance`/`duration`), bekleme süresi, kalkış/dönüş, yük ve çalışma kullanımı, bağımsız ihlal sayacı (`validation`), `solution_quality` (`heuristic`/`feasible`/`proven_optimal`/`none`), `optimality_scope`, `search` ayarları, `plan_findings`.
- **Maliyet** (`backend/georoute_api/costs.py`, yeni): şeffaf formüllü yakıt/maliyet tahmini, `measured:false`; tasarruf yalnız karşılaştırılabilir ve aynı varsayımlı çalışmalarda.
- **API** (`backend/georoute_api/runs.py`): `RunRequest.objective`, `GET /runs/{id}/geometry` (GeoJSON), karşılaştırmada `cost_savings`, `solution_invalid`/`solver_failed` hata kodları, plan yoksa maliyet `null`. Sözleşme `docs/API_CONTRACT.md` Phase 3.
- **Ölçüm**: `scripts/benchmark.py` yeniden yazıldı; sonuç `docs/evidence/phase-3/benchmark.json`, rapor `docs/evidence/phase-3/BENCHMARK.md`.
- QA yığınının `api` ve `web` imajları yeni kodla yeniden kuruldu (DB korunarak).

## Benchmark özeti (gerçek yerel OSRM, 2024-02-16 kesiti, Apple M2)

| Teslimat | Atanan | Sıralı km | En yakın km | VRPTW km | VRPTW süre |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 10 | 85,1 | 73,9 | 68,6 | 1,9 ms |
| 50 | 48 | 167,4 | 151,4 | 109,6 | 33 ms |
| 100 | 95 | 286,2 | 201,6 | 182,6 | 81 ms |
| 500 | 474 | 1.230,9 | 651,5 | 573,1 | 3,1 sn |

Atanamayanların hepsi matris kanıtlı `unreachable`. 0 kısıt ihlali, üç tekrar aynı rotalar, OR-Tools `feasible` (optimum kanıtı yok). CVRP farklı kısıt rejimi olduğu için kıyas dışı.

## Son çalıştırılan doğrulamalar

| Kontrol | Sonuç | Kaynak |
| --- | --- | --- |
| Backend pytest `-W error` + ruff | **116 passed**, ruff temiz | QA PostGIS 15432, yalıtılmış şemalar |
| Bağımsız kod incelemesi | kritik yok; 1 önemli + 3 küçük bulgu düzeltildi | code-reviewer alt ajanı |
| Canlı API (QA 18000, gerçek OSRM) | 5 çalışma `completed`, `validation.passed`; geometri 5 özellik; çalışma sürerken `/health` en çok 25 ms | qa-engineer alt ajanı |
| Frontend Playwright | 11 passed, 1 skipped; `live.spec.ts` QA web 15175'e karşı 1 passed | qa-engineer alt ajanı |
| Benchmark | 4 ölçek × 4 yöntem × (1 ısınma + 3 tekrar) | `scripts/benchmark.py` |

## Bilinen sınırlar

- OR-Tools `solution_limit=1000` tekrar üretilebilirlik için sabit; arama süre sınırından önce duruyor. `duration` amacı her girdide seyahat süresini düşürmüyor (500'de düşürmedi). Optimum kanıtı yok.
- Tek tohum, tek donanım; trafik yok; yakıt fiyatı gösterim varsayımı (12 L/100 km, 45 TRY/L).
- 2024 OSM kesitinde kopuk yol parçaları nedeniyle 5/100 ve 26/500 teslimat erişilemez.
- QA veritabanına canlı test sırasında demo ve çalışma kayıtları eklendi (silinmedi).
- Gerçek Anthropic adaptörü ertelendi (sahip kararı, mock kalır). GitHub uzak depo ve CI ilk koşusu yok.

## Sıradaki işler

1. **Phase 4 için tam sıradaki iş:** arayüzde yeni sonuç alanlarını göster: `solution_quality` etiketi ("Uygun çözüm", optimum iddiası yok), rota başına bekleme ve kullanım, `cost_estimate` için "Tahmini" etiketi ve karşılaştırma panelinde `cost_savings`/`cost_savings_reason`; ardından kalan Phase 4 ihlalleri (`MapWorkspace.tsx` R2/R4 etiket çakışması, koşullu durum bölgeleri, "Çalışma alanına geç" `tabindex`, VoiceOver örneklemesi) ve yeni bağımsız 8 kategori puanlaması.
2. Phase 5 devamı: gizlilik testi, Compose demo yığınını (5173/8000) yeni imajla yeniden kurma, portföy sunum belgesi.
3. GitHub özel depo ve CI ilk uzak koşusu (sahibin onayıyla).

## Çalışma kuralları

- Her dilim ayrı commit. Paralel çalışılacaksa ayrı dal veya `git worktree` kullan (`codex/...`, `claude/...`).
- Bir ajanın limiti biterse: yarım işi commit et ("WIP"), bu dosyada "Sıradaki işler"i güncelle, "Şu an kimde" satırını "Boşta" yap.
- Backend testleri için `uv` sabit sürümü 0.13.14; bu makinede `/private/tmp/georoute-phase1-backend-venv/bin/uv`, ortam `UV_PROJECT_ENVIRONMENT=.local/backend-venv`. Benchmark komutu `docs/evidence/phase-3/BENCHMARK.md` içinde.

# GeoRoute AI devir notu

Claude Code ve Codex oturuma bu dosyayı okuyarak başlar, bitirirken günceller ve commit eder. Aynı anda yalnız bir ajan dosya yazar.

## Durum

| Alan | Değer |
| --- | --- |
| Şu an kimde | Boşta |
| Aktif dal | `main` |
| Son güncelleme | 11 Aralık 2026 · Claude Code |
| Son commit | Devir notu: Phase 4 kapanışı ve Phase 5 asistan |

## Son yapılan

- Phase 4 üç bağımsız inceleme ve düzeltme döngüsünden geçti. Durum **kabul bekliyor**: 5/8 kategori 8, harita etkileşimi, tutarlılık ve erişilebilirlik 7. Ayrıntı `docs/design/DESIGN_REVIEW.md`, görüntüler `docs/evidence/phase-4/` (17 PNG, `scripts/phase4-visual.mjs` ile üretilir).
- Eskimiş belgeler düzeltildi (`ARCHITECTURE.md`, `OPTIMIZATION_STRATEGY.md`, `PROGRESS.md` sınırlar).
- Phase 5 başladı: salt okunur `POST /api/v1/assistant/ask`, çevrimdışı mock sağlayıcı, üç izinli araç (`backend/georoute_api/assistant.py`), arayüzde **Asistana sor** paneli (`frontend/src/AssistantPanel.tsx`). Sözleşme `docs/API_CONTRACT.md` Phase 5 bölümünde.
- `frontend/tests/live.spec.ts` güncel arayüze uyarlandı ve yalıtılmış QA yığınında geçti.

## Yarım kalan

- Phase 4 kalan ihlaller: genel görünümde R2/R4 rota etiketlerinin çakışmada düşmesi ve durak numaralarının etiketi örtmesi (`MapWorkspace.tsx` etiket katmanı), koşullu durum bölgeleri (`AssistantPanel.tsx`, `RunPanels.tsx`, `PlanningDialogs.tsx`), "Çalışma alanına geç" hedefinde `tabindex`, gerçek ekran okuyucu (VoiceOver) örneklemesi. Döngü sonrası düzeltmeler yeniden puanlanmadı.
- Demo yığını (5173/8000) 11 Aralık 17:20 UTC itibarıyla güncel imajla çalışıyor, asistan ucu canlı. QA yığını (15175/18000) eski imajda.
- Gerçek Anthropic sağlayıcı adaptörü yok. `GEOROUTE_ASSISTANT_PROVIDER` yalnız `offline` kabul eder.

## Sıradaki işler

1. Phase 4 kalan ihlallerini düzelt, yeni bir bağımsız inceleme ile 8 kategoriyi yeniden puanla (kural: önceki üç döngü kapandı, yeni tur ayrı kayıt olarak yazılır).
2. Phase 5 devamı: asistan yanıtlarına gizlilik testi (ad/adres/plaka dış yüke gitmez), Compose imajlarını yeniden kurup canlı asistan kanıtı, portföy sunum belgesi.
3. Gerçek Anthropic adaptörü ertelendi: sahip şimdilik yalnız demo istiyor, asistan mock sağlayıcıyla kalır.
4. GitHub özel depo ve CI'ın ilk uzak koşusu (sahibin onayıyla).

## Son çalıştırılan doğrulamalar

| Kontrol | Sonuç | Kaynak |
| --- | --- | --- |
| Backend pytest + ruff | 90 passed, ruff temiz | QA PostGIS (15432), yalıtılmış şemalar |
| Frontend lint, build | geçti | `npm run lint`, `npm run build` |
| Frontend Playwright | 11 passed, 1 skipped | `npx playwright test` |
| Canlı uçtan uca | `live.spec.ts` 1 passed | Vite → QA API 18000 |
| Kanıt görüntüleri | 17 PNG | `GEOROUTE_BASE_URL=… node scripts/phase4-visual.mjs` (yerel API 18111) |

## Çalışma kuralları

- Her dilim ayrı commit. Paralel çalışılacaksa ayrı dal veya `git worktree` kullan (`codex/...`, `claude/...`).
- Bir ajanın limiti biterse: yarım işi commit et (mesajda "WIP" yaz), bu dosyada "Yarım kalan" ve "Sıradaki işler" bölümlerini güncelle, "Şu an kimde" satırını "Boşta" yap.
- Backend testleri için `uv` sabit sürümü 0.13.14; bu makinede `/private/tmp/georoute-phase1-backend-venv/bin/uv`, ortam `UV_PROJECT_ENVIRONMENT=.local/backend-venv`.

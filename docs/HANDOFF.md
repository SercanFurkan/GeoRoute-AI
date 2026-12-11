# GeoRoute AI devir notu

Claude Code ve Codex oturuma bu dosyayı okuyarak başlar, bitirirken günceller ve commit eder. Aynı anda yalnız bir ajan dosya yazar.

## Durum

| Alan | Değer |
| --- | --- |
| Şu an kimde | Boşta |
| Aktif dal | `main` |
| Son güncelleme | 11 Aralık 2026 · Claude Code |
| Son commit | Phase 0-4 mevcut durumu: ilk commit |

## Son yapılan

- Codex ile Phase 0–3 tamamlandı. Kanıtlar `docs/PROGRESS.md` ve `docs/evidence/phase-4/` altında.
- Phase 4 arayüz düzeltmeleri yapıldı. 11 Aralık 15:47–15:50 arasında `.local/phase4-product-design/` altına dört boyutta ekran görüntüsü alındı, build ve Playwright son koşusu geçti.
- Claude Code köprüsü eklendi: `CLAUDE.md`, `.claude/agents/` (9 rol), `.claude/skills/` bağları, bu dosya.

## Yarım kalan

- Phase 4 bağımsız incelemesi: 8 kategori puanı `docs/design/DESIGN_REVIEW.md` içine yazılmadı.
- `docs/PROGRESS.md` içinde Phase 4 girdisi yok, "Sınırlar" bölümü eskimiş (10/50/100/500 ölçümleri yapıldı).
- `docs/ARCHITECTURE.md` OR-Tools için "bir sonraki kesitte eklenir" diyor, artık eklendi.
- Phase 4 ekran görüntüleri `.local/` altında, git dışında.

## Sıradaki işler

1. Phase 4 kapanışı: dört boyutta ekran görüntülerini yenile, `code_reviewer` ile 8 kategoriyi puanla (her biri ≥ 8/10), görüntüleri `docs/evidence/phase-4/` altına taşı, `DESIGN_REVIEW.md` ve `PROGRESS.md` güncelle.
2. Eskimiş belge düzeltmeleri.
3. Phase 5: backend asistan modülü (sağlayıcı arayüzü, çevrimdışı mock, salt okunur 3 araç, strict Pydantic), arayüzde "Asistana sor", testler. Gerçek Anthropic çağrısı ücretli, ayrıca onay gerekir.
4. GitHub özel depo ve CI'ın ilk uzak koşusu (kullanıcı onayıyla).

## Son çalıştırılan doğrulamalar

| Kontrol | Sonuç | Kaynak |
| --- | --- | --- |
| Frontend Playwright | passed | `frontend/test-results/.last-run.json` (11 Aralık 15:47) |
| Backend pytest | son koşuda başarısız test yok | `backend/.pytest_cache` (11 Aralık 15:50) |

## Çalışma kuralları

- Her dilim ayrı commit. Paralel çalışılacaksa ayrı dal veya `git worktree` kullan (`codex/...`, `claude/...`).
- Bir ajanın limiti biterse: yarım işi commit et (mesajda "WIP" yaz), bu dosyada "Yarım kalan" ve "Sıradaki işler" bölümlerini güncelle, "Şu an kimde" satırını "Boşta" yap.

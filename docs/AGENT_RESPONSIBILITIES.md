# GeoRoute AI ajan sorumlulukları

Proje sahibi Sercan Furkan Gümüşdoğrayan. Takım lideri kapsam, sahiplik, sözleşme ve entegrasyonun son sorumlusudur. Bir iş atanmadan önce dosya sınırı belirlenir, paylaşılan dosyaya tek yazar atanır. Sözleşme sabitlenmeden frontend ile backend paralel uygulamaya başlamaz.

| Yerel profil | GPT-6.2 Sol | Varsayılan sahiplik ve inceleme |
| --- | --- | --- |
| `software_architect` | High | Mimari, sınırlar, ADR ve sözleşme kararları. Phase 0 Frontend Architect görevlerinin mimari kısmı. |
| `gis_engineer` | Medium | Coğrafi veri, PostGIS, yol ağı, atıf ve CRS. Phase 0 GIS Interface Specialist. |
| `optimization_engineer` | High | Matris tüketimi, solver, sentetik senaryo, çözüm doğrulama ve benchmark. |
| `backend_engineer` | Medium | `backend/` API, veri erişimi ve Alembic. GIS, AI ve solver alt modülleri açık atamayla sahiplerine verilir. |
| `frontend_engineer` | Medium | `frontend/`, tasarım sistemi uygulaması, Phase 0 Senior Product Designer ve UI/UX Researcher araştırma/iş akışı sorumlulukları. |
| `ai_engineer` | Medium | Sağlayıcı adaptörü, araç şeması, yetki ve çevrimdışı senaryolar. |
| `devops_engineer` | Medium | Compose, `infra/`, GitHub Actions, bağımlılık ve ortam güvenliği. |
| `qa_engineer` | Medium | Atanan test dosyaları, entegrasyon, tarayıcı ve çalışma kanıtı. |
| `code_reviewer` | High | Bağımsız kod, güvenlik ve tasarım incelemesi. Phase 0 Independent Design Reviewer. |

Codex CLI 0.171.0 katalog ve yapılandırma şemasıyla GPT-6.2 Sol High/Medium destekleri doğrulandı. Proje profilleri `.codex/agents/` altında. Phase 0 başlangıçta ayrı profil dosyası bırakmamıştı. Tasarım rolleri tabloda yeniden kullanılabiliyor ve [Phase 0 ajan kaydında](design/DESIGN_REVIEW.md) korunuyor. `max_concurrent_threads_per_session = 4` şema alanı mevcut `max_threads` eşanlamlı alanının yerini alır. Agent Security, sandbox ve onay ayarları korunur. [Codex subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) · [CLI 0.171.0 şeması](https://github.com/openai/codex/blob/rust-v0.171.0/codex-rs/core/config.schema.json)

## Phase 1 dosya ayrımı

- Lider `docs/API_CONTRACT.md`, kök nitelik dosyaları, kalan yönetim belgeleri, `infra/`, Compose ve CI. Mimari ajan `docs/ARCHITECTURE.md`. GIS ajanı `docs/GEOSPATIAL_FEASIBILITY.md`.
- Optimizasyon ajanı `docs/OPTIMIZATION_STRATEGY.md`, `data/demo/` ve `scripts/data/`. Backend ve frontend ajanları yalnız kendi çalışma alanları. İnceleme ajanı salt okunur bulgu verir. Lider çakışma ve ara yüz denetimi sonrasında gerekli entegrasyon düzeltmelerini yapar.
- Rapor biçimi, tamamlanan iş, değişen dosyalar, komut/çıktı kanıtı, risk ve engeller. Yerel ajan başlatma ve kalıcı profil yapılandırması birbirinden ayrı kaydedilir. Çalıştırma başına model veya ayarlar ancak kapsam gerektirdiğinde seçilir.

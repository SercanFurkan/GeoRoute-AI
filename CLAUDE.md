# Claude Code köprüsü

Bu projenin tek kural kaynağı `AGENTS.md` dosyasıdır. Codex ve Claude Code aynı kuralları ve aynı devir notunu kullanır.

@AGENTS.md
@docs/HANDOFF.md

## Claude Code notları

- Oturuma `docs/HANDOFF.md` okuyarak başla, "Şu an kimde" satırını `Claude Code` yap. Oturum biterken aynı dosyayı güncelle ve commit et.
- Alt ajanlar `.claude/agents/` altında. Her biri `.codex/agents/` içindeki aynı adlı rolün karşılığıdır. Rol tanımı değişirse ikisini birlikte güncelle.
- `AGENTS.md` içindeki "GPT-6.2 Sol High" ifadesini güçlü model (opus), "Medium" ifadesini standart model (sonnet) olarak oku.
- Beceriler `.agents/skills/` altında, `.claude/skills/` bu klasörlere sembolik bağdır. Yeni beceriyi `.agents/skills/` altına ekle ve bağını oluştur.
- Commit ve push için önce kullanıcıdan onay al. Her dilim ayrı commit olsun.

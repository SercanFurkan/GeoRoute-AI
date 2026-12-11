# GeoRoute AI ürün gereksinimleri

GeoRoute AI, Sercan Furkan Gümüşdoğrayan'ın Başarsoft staj portföyü için geliştirdiği bağımsız Ankara merkezli filo planlama aracıdır. Birincil kullanıcı teslimat, araç, depo ve zaman kısıtlarını kullanarak rota planlayan operasyon görevlisidir.

| Öncelik | Gereksinim ve kabul |
| --- | --- |
| Temel | Etkileşimli Ankara haritası. Yol altlığı, atıf ve veri kaynağı açık. Harita, liste ve detay aynı sabit kimliği kullanır. |
| Veri | Teslimat, araç ve depo kaydı. CSV ve WGS84 GeoJSON önizleme, alan eşleme, satır düzeltme ve güvenli yeniden içe aktarma. |
| Yol ve çözüm | Yönlü yol mesafesi/süre matrisi, sıralı ve en yakın komşu tabanları, OR-Tools CVRP/VRPTW, araç kapasitesi, zaman penceresi, vardiya ve hizmet süresi. Ulaşılamayan çift ve atanmamış teslimat gerekçesi görünür. |
| Sonuç | Rota sırası, geometri, toplam mesafe ve süre, tahmini yakıt ve maliyeti. Yakıt tüketim oranı ve birim fiyat kullanıcı girdisi ve zamanıyla kaydedilir. Tahmin ve gerçekleşen değer ayrı. |
| Karşılaştırma | Sabit plan girdi revizyonları; aynı talep ve atanan kimlikler, birimler ve ölçüm yöntemi varsa mesafe/süre farkı. Diğer durumlarda ham toplam ve gerekçe. |
| Kanıt | 10, 50, 100, 500 teslimat deneyleri aynı girdilerle tekrar üretilebilir. Ölçüm yöntemi, makine, solver, yol veri kaynağı ve sürümü kayda geçer. |
| AI ve çıktı | Seçili kayıt ve çalışma bağlamında Türkçe asistan; sağlayıcı bağımsız adaptör, çevrimdışı mock ve kesin doğrulama. Kaynağı ve kapsamı belli dışa aktarılabilir rapor. |

Phase 1 başlangıç senaryosu sabit tohumla üretilmiş 100 sentetik teslimat, beş araç ve bir depodan oluşur. Bu kayıtlar gerçek müşteri, iş emri veya saha hareketi temsil etmez. Sentetik koordinatın yol ağına uygunluğu sağlayıcıyla doğrulanır. Ulaşılamayan noktalar görünür ve düzeltilebilir. [Örnek veri](../data/demo/ankara-100.json) · [Optimizasyon stratejisi](OPTIMIZATION_STRATEGY.md)

Phase 1 çalışma kapsamı, proje iskeleti, sağlık yüzeyleri, veritabanı göçü, tekrarlanabilir sentetik girdi, test altyapısı ve fizibilite. Ürün işlevleri yürüyen dilimler halinde eklenir. Harita merkezli tasarım, WCAG 2.2 AA hedefi ve dört boyutlu tarayıcı incelemesi her büyük ekran için geçerlidir. [Yol haritası](ROADMAP.md) · [Görsel kabul](design/UI_ACCEPTANCE_CRITERIA.md)

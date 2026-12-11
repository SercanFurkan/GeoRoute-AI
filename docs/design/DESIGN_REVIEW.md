# GeoRoute AI tasarım incelemesi

**11 Aralık 2026 · Phase 0.** İnceleme kapsamı A yönü ve tasarım şartnameleri. Görsel ve işlevsel uygulama kabulü sonraki mühendislik aşamasında.

## Ajanlar ve katkılar

| Rol | Yerel Codex ajanı | Katkı |
| --- | --- | --- |
| UI/UX Researcher | `ux_researcher` | Routific, OptimoRoute, Onfleet. Resmi iş akışları ve iki yayıncı görselinin tarayıcı incelemesi. |
| Senior Product Designer | `product_designer` | Linear, Mobbin, Başarsoft. Görsel hiyerarşi ve yerel terimler. Linear görseli tarayıcıda incelendi. |
| Frontend Architect | `frontend_architect` | GraphHopper Maps'in iki boyutta görsel incelemesi, GraphHopper ve Google API sözleşmeleri, durum ve seçim mimarisi. |
| GIS Interface Specialist | `gis_specialist` | Felt, ArcGIS Online Map Viewer ve CARTO. Felt ve ArcGIS anonim görünümlerinin tarayıcı incelemesi. |
| Independent Design Reviewer | `independent_reviewer` | Önce yönü, ardından ilgili şartnameleri bağımsız olarak okudu. Aşağıdaki düzeltmeleri istedi. |

Ana ajan PTV ve Mapbox Studio'yu araştırdı, ekip bulgularını sentezledi ve proje belgelerini düzenledi. İlk grupta dört alt ajan başlatıldı. İncelemeci bir slot açıldıktan sonra devreye girdi. Araştırmada web araması ve agent-browser gerçekten çalıştırıldı. Ana ajan frontend-design, ui-ux-pro-max, skill-creator ve verification-before-completion becerilerini kullandı. Frontend Architect React UI Patterns, Vercel React Best Practices ve Web Design Guidelines rehberlerini gelecek uygulama için inceledi. Uygulama kodu, bağımlılık veya ücretli API eklenmedi. [Kaynaklar ve erişim sınırları](REFERENCE_RESEARCH.md)

## Bağımsız bulgular ve kararlar

| Döngü | Öncelik ve somut bulgu | Şartnamedeki düzeltme | Doğrulama |
| --- | --- | --- | --- |
| 1 | P0 · Açık kuyruk ve ayrıntı 1280'de haritayı daraltabilir. Mobil detay kapanışında odak veya kamera kaybolabilir. | Tek 320 px yuva, telefon için ayrı Harita/Liste ve tek tam boy detay, geniş görünümde 720 × 520 minimum. Filtre/sıra/kaydırma/odak iadesi. | Bağımsız yeniden okuma davranışı belge üzerinde doğruladı. Tarayıcı testi bekliyor. |
| 1 | P0 · Seçim ile odak karışırsa klavye gezinmesi haritayı oynatabilir. Sürükleme tek yol olarak kalabilir. | Hover, odak ve etkinleştirme ayrımı, açık sığdırma, alternatif taşıma/sıralama ve geri odak. | Bağımsız yeniden okuma birleşik davranışı inceledi. Manuel klavye ve yardımcı teknoloji testi bekliyor. |
| 1 | P0 · Daha az teslimat atayan çalışma kısa mesafeyi sahte iyileşme gibi gösterebilir. | Çalışma kapsamı ve yöntemini görünür kıl, aynı kimlik kümelerini kıyasla, kapsam farklıysa farkı kaldır ve gerekçeyi göster. | İkinci okumada kabul testi eksiği bulundu. Alt satırda giderildi. |
| 1 | P1 · Adres, kapasite ve sağlayıcı hatası tek mesaj olursa operatör düzeltme ve tekrar çalıştırma yolunu kaybeder. | Üç ayrı durum, satır/neden/kaynak, taslakta düzeltme ve geri dönüş, önceki çalışmayı koruma. | Bağımsız yeniden okuma akışı doğruladı. Masaüstü ve telefon operatör senaryosu bekliyor. |
| 1 | P1 · Asistan kapsamı sessizce değişir veya planı değiştirebilir. | Sabit plan/çalışma/kayıt etiketi, eski bağlam bildirimi, kaynağa bağlantı ve düzenlemenin açık form eylemi. | Bağımsız yeniden okumada görüldü. Uygulama kanıtı bekliyor. |
| 2 | P0 · P05 yalnız yüzde ve olumlu renk için yazılmıştı. Mutlak fark geçebilir, eşit adet ve farklı kimlik durumunun örneği yoktu. | P05, mutlak/yüzdelik farkı kaldırmayı, aynı adette farklı atama kimlikleri dahil olmak üzere açıkça sınar. | Belge ve örnek test hizalandı. Uygulama testi bekliyor. |
| 2 | P0 · Optimizasyon akışı kaydetme ve çalıştırma sırasını tel kafes kadar açık tarif etmiyordu. | UX §4, tel kafes §4 ve P03 aynı sırayı kullanır. Kısıtları kaydet, plan çubuğuna dön, Rotaları oluştur. | Belge uyumu kontrol edildi. Uygulama testi bekliyor. |

İlk inceleme sonrasında A yönü koşullu olarak uygulanabilir bulundu. İkinci incelemede bulunan iki tutarsızlık, tel kafes, akış ve kabul ölçütlerine aynı davranış yazılarak giderildi. Belge kontrolünde 25 göreli bağlantı ve beceri YAML biçimi doğrulandı. Renk tokenlarının hesaplanan kontrastı, ana düğme ve metin arasında 8,47:1, rota çizgileri için tanımlı kara ve su renklerine karşı 4,82:1–6,18:1. Bu değerler token çiftlerinin hesabıdır. Gerçek altlık testi bekliyor. [Tel kafesler](WIREFRAMES.md) · [Akışlar](UX_FLOWS.md) · [Kabul ölçütleri](UI_ACCEPTANCE_CRITERIA.md)

## Uygulamada doğrulanacaklar

Görüntüyle harita kullanılabilir alanı ve rota çizgilerinin gerçek altlıktaki ayrımı, yoğun tabloda Türkçe glifler, odağın panel/öğe değişiminde korunması, sağlayıcı ve hata sınırları, operatörün istisna → düzeltme → yeni çalışma → karşılaştırma görevini masaüstü ve telefonda bitirmesi. Yol ağı ve çözüm sağlayıcısının kullanım koşulları, Türkiye kapsaması ve geometri çıktısı teknik inceleme konusu.

Görsel incelik, özgünlük, kullanılabilirlik, bilgi hiyerarşisi, harita etkileşimi, tutarlılık, erişilebilirlik ve işlevsel bütünlük **değerlendirilmedi**. Rakip görüntüleri GeoRoute AI puanına dayanak oluşturmaz. Bir sonraki aşamada kanıt, puan ve açık kusurlar eklenir. [Puanlama ve kabul](UI_ACCEPTANCE_CRITERIA.md)

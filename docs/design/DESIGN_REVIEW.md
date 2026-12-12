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

## Phase 4 · operasyon arayüzü incelemesi

### Döngü 1 · 11 Aralık 2026

Bağımsız inceleyici (`code-reviewer`, salt okunur) 14 kanıt görüntüsünü açtı, canlı Compose yığınında (127.0.0.1:5173, sentetik Ankara-100, yerel OSRM) Chromium headless ile klavye, seçim, sığdırma, karşılaştırma, içe aktarma önizlemesi, 320 px ve %200 metin akışlarını çalıştırdı. Veri değiştiren istek gönderilmedi. Ekran okuyucu ve renk körlüğü simülasyonu yapılmadı.

| Kategori | Puan | Belirleyici kanıt |
| --- | ---: | --- |
| Görsel incelik | 6 | Dört görüntüde altlık eksik (yakalama harita boşta olmadan alındı). 390'da kontroller haritayı örtüyor, rota ayrıntısı kesiliyor, durak numaraları çakışıyor. |
| Özgünlük | 7 | Kendi tokenları ve rota renkleri uygulanmış. Atanamayan elmas/uyarı kodlaması ve seçili rota etiketi şartnameden eksik. |
| Kullanılabilirlik | 6 | Sonraki çalışmanın algoritması ve hizmet günü gizli, varsayılan tarih (11.12) veriyle (14.12) uyuşmuyor. Boş haritaya tıklama kamerayı taşıyor. |
| Bilgi hiyerarşisi | 7 | Başlık → kapsam → çalışma → kuyruk/harita/ayrıntı sırası net. Sonraki çalışma kapsamı ve kullanılmayan araç görünmüyor. |
| Harita etkileşimi | 6 | İki yönlü seçim ve sığdırma çalışıyor. Lejant şekli haritayla uyuşmuyor, Rota 03 ile teslimat işareti 1,40:1. |
| Tutarlılık | 6 | Şerit km/sa dk, ayrıntı ve karşılaştırma m/sn. "Kısıtları düzenle" ile "Optimizasyon ayarları" adları ayrışıyor. |
| Erişilebilirlik | 6 | Odak görünür ve geri dönüyor, 320 px ve %200'de dış taşma yok, token kontrastları geçiyor. Haritaya 116 Tab, atanamayan sayısı `aria-hidden`. Ekran okuyucu örneklemesi yok. |
| İşlevsel bütünlük | 7 | Karşılaştır, önizleme, Haritada göster, Liste/Harita, Yeniden dene çalışıyor. Karşılaştırmada sürüş/hizmet farkı açıklamasız "—". |

Kritik akışlar: P02 koşullu geçti. P01, P03–P07 kısmi. P08 Phase 5 kapsamında. Sonuç **kabul edilmedi**. Düzeltilecek bulgular: P0-1 görüntü yakalamanın harita hazır olmasını beklemesi, P1-1 birim birliği, P1-2 sonraki çalışma kapsamı ve tarih, P1-3 boş tıklama kamerası, P1-4 lejant/elmas kodlaması, P1-5 390 rota ayrıntısı, P1-6 klavye atlama yolu, P1-7 karşılaştırma farkları, P1-8 işaret/rota rengi ayrımı ve P2 terim, ekran okuyucu metni, 390 kontrol yerleşimi.

### Döngü 2 · 11 Aralık 2026

Frontend düzeltmelerinden sonra aynı inceleyici rolü yeni kodu (Vite, 127.0.0.1:15199) ve yeniden alınan 14 görüntüyü inceledi. Kendi Playwright betikleriyle Tab sırası, üç kuyrukta gezinme, odak dönüşü, boş tıklama, Ctrl/⌘ + tekerlek, 390 dokunmatik (tek/iki parmak), 320 px, %200 metin, gri ve deuteranopi/protanopi filtreleri ile erişilebilirlik ağacını sınadı. Veri değiştiren istek yok. Gerçek ekran okuyucu kullanılmadı. Ekip kanıtı: `frontend/tests/live.spec.ts` yalıtılmış QA yığınında içe aktarma → kaynak formları → Rotaları oluştur → karşılaştırma → 390 durak akışını geçti.

| Kategori | Puan | Belirleyici kanıt |
| --- | ---: | --- |
| Görsel incelik | 8 | Altlık dört boyutta tam, 390 rota ayrıntısı kesilmiyor, depo etiketi ayrık. 390'da harita ilk ekranın altına itiliyor, 320 px'te menü kesiliyor. |
| Özgünlük | 8 | Atanamayan elmas + "!", depo kare, teslimat nötr daire. Lejant birebir. Seçili rota etiketi yok. |
| Kullanılabilirlik | 8 | Sonraki çalışma ve hizmet günü görünür, tarih uyuşmazlığı uyarısı ve düzeltme yolu çalışıyor. Boş tıklama kamerayı oynatmıyor. |
| Bilgi hiyerarşisi | 8 | Gösterilen ve sonraki çalışma ayrı okunuyor. |
| Harita etkileşimi | 7 | İki yönlü seçim ve sığdırma çalışıyor. Rota etiketi ve görünürlük denetimi yok, deuteranopide Rota 01/04 ve 02/03 karışıyor. |
| Tutarlılık | 8 | km ve sa dk birleşti, "Kısıtları düzenle/kaydet" tek tip. Küçük biçim kalıntıları. |
| Erişilebilirlik | 7 | Haritaya 19 Tab (atlama bağlantısıyla 12), kuyruklarda tek Tab durağı, odak dönüyor, alan hatası bağlı. Koşullu eklenen canlı bölgeler, renksiz rota kimliği eksik, gerçek ekran okuyucu yok. |
| İşlevsel bütünlük | 8 | Denenen tüm görünür eylemler çalıştı. Playwright 7 geçti. |

Döngü 1'deki P0-1, P1-1–P1-7 düzeltildi. P1-8 kısmi. Sonuç **kabul edilmedi** (6/8 kategori ≥ 8). Döngü 3 hedefi: haritada seçili rota etiketi, yalnız seçili rotayı gösterme ve renksiz rota ayrımı, 390'da duraktan rotaya dönüş, sürekli canlı bölge, tek kaynaktan örnek hizmet günü, biçim kalıntıları, dokunmatik yönerge metni.

### Döngü 3 · 11 Aralık 2026 (son döngü, P08 asistan dahil)

İnceleyici yeni frontend ve yeni backend'i (Vite → yerel API → PostGIS, yerel OSRM) ve 17 görüntüyü inceledi. Asistan akışının tamamı (öneri, serbest soru, kaynak, Kayıtta göster, 502 sonrası Tekrar iste, eski bağlam, tamamlanmamış çalışmada gizlenme) ve 1440→1280→390→1440 geçişinde seçim korunması sınandı. Yalnız salt okunur `POST /assistant/ask` gönderildi. Gerçek ekran okuyucu kullanılmadı.

| Kategori | Puan | Belirleyici kanıt |
| --- | ---: | --- |
| Görsel incelik | 8 | Dört boyutta altlık tam, 320 px ve %200'de dış taşma yok, menü sarıyor. Yakın zoomda durak numarası rota etiketine biniyor. |
| Özgünlük | 8 | Rota çipleri (R1, seçilince "Rota 02"), elmas atanamayan, satır içi bağlamsal asistan, sohbet yüzeyi yok. |
| Kullanılabilirlik | 8 | Asistan akışı uçtan uca çalışıyor, mock sağlayıcının soruyu yorumlamadığı açıkça yazılı. 390'da duraktan rotaya dönüş odağı doğru durağa getiriyor. |
| Bilgi hiyerarşisi | 8 | Kaynak ve altlık bilgisi harita başlığında, ilk ekranda. Asistanda sabit kapsam satırı ve okunan kayıtlar. |
| Harita etkileşimi | 7 | Seçili rota etiketi ve "Yalnız seçili rotayı göster" geldi. 390 özet kartı seçili durağı örtüyordu, genel görünümde R2/R4 etiketleri çakışmada düşüyor. |
| Tutarlılık | 7 | Asistan metni arayüzden farklı biçim kullanıyordu (17 sa 20 dk ↔ 17 sa 19 dk, VRPTW ↔ Zaman aralıklı (CVRPTW), ISO tarih, "Rota ANK-V-03" ↔ "Rota 02"). |
| Erişilebilirlik | 7 | Tek sürekli canlı bölge, asistanda odak yönetimi ve geri dönüşü. "Bağlamı güncelle" sonrası odak kayboluyordu, bazı durum bölgeleri koşullu, genel görünümde renksiz rota ayrımı eksik, ekran okuyucu örneklemesi yok. |
| İşlevsel bütünlük | 8 | Denenen tüm görünür eylemler çalıştı, hata sonrası önceki yanıt korunuyor. |

Kritik akışlar: P05 geçti, P08 asistan kısmı geçti, P02 koşullu, P01/P03 ekip kanıtıyla koşullu, P04/P06/P07 kısmi.

**Sonuç: kabul bekliyor.** Üç döngü tamamlandı, 5/8 kategori 8/10.

Döngü sonrası lider düzeltmeleri (yeniden puanlanmadı): 390 seçim özeti haritanın dışına, akışa alındı ve durağı örtmüyor. Asistan metni arayüzle aynı biçimi kullanıyor (aşağı yuvarlanan süre, `16.02.2024`, algoritma adları, "Rota 01 (ANK-V-02)"); canlı yanıt "17 sa 19 dk" ve "Rota 01 (ANK-V-02)" verdi. "Bağlamı güncelle" odağı asistan başlığına taşıyor. Telefon görüntüleri dokunmatik öykünmeyle alınıyor. Backend 90 test, Playwright 11 test ve yalıtılmış `live.spec.ts` geçti.

Kalan ihlaller: genel görünümde R2/R4 rota etiketinin çakışmada düşmesi ve ortak koridorda çip konumu (`MapWorkspace.tsx` etiket katmanı, `icon-allow-overlap`), durak numaralarının rota etiketini örtmesi, asistan ve diyaloglardaki koşullu durum bölgeleri (`AssistantPanel.tsx`, `RunPanels.tsx`, `PlanningDialogs.tsx`), "Çalışma alanına geç" hedefinde `tabindex` eksikliği, gerçek ekran okuyucu (VoiceOver) örneklemesi. Bu maddeler yeniden inceleme gerektirir.


## Phase 4 tamamlama · 12 Aralık 2026

Yeni ekranlar (çalışma özeti, optimizasyon ayarları, karşılaştırma, kaynak tabloları, harita katmanları) için bağımsız inceleyici (`code-reviewer`, salt okunur, yalnız GET) her döngüde kanıt klasöründeki tüm görüntüleri açtı ve canlı demo yığınında (5173) Playwright ile 1280/1440/1920, 390 dokunmatik ve 320'de akışları sınadı. Gerçek ekran okuyucu kullanılmadı.

| Kategori | D1 | D2 | D3 |
| --- | ---: | ---: | ---: |
| Görsel incelik | 7 | 7 | 8 |
| Özgünlük | 8 | 8 | 8 |
| Profesyonel görünüm | 7 | 8 | 8 |
| Bilgi hiyerarşisi | 7 | 8 | 8 |
| Harita etkileşimi | 7 | 8 | 8 |
| Kullanılabilirlik | 7 | 8 | 8 |
| Tutarlılık | 7 | 8 | 8 |
| Erişilebilirlik | 7 | 7 | 7 |
| Duyarlı tasarım | 7 | 7 | 7 |
| İşlevsel bütünlük | 8 | 8 | 8 |

D1 14 bulgu (1280 harita yüksekliği, özetin haritayı itmesi, haritadan listeye kaydırma, teslimat → rota bağı, ilk sığdırma, telefon durak akışı, odak kaybı, birim/biçim, ham metinler, renksiz rota ayrımı), D2 9 bulgu (390 karşılaştırma taşması, 1280'de 455 px harita, telefonda ekran dışı odak, sıralama simgesi, biçim kalıntıları, hata durumunda etkin eylemler). Hepsi düzeltildi ve D3'te doğrulandı. D3 kalan: R1 telefonda "Çalışma ayrıntısı" açılınca kapsam sayılarının kırılması (WCAG 1.4.10), R2 1280 kaynak sayfası kapsam çubuğu, P2 durak/elmas çakışması, Konum satır kırılması, asistan süre farkı. Kritik akışlar: P02 ve P05 geçti, P03 ve P07 koşullu, P01/P04/P06 kısmi (salt okunur sınır).

**Sonuç: kabul edilmedi** (8/10 kategori 8). Döngü sonrası lider düzeltmeleri, yeniden puanlanmadı: R1 (390/320'de sayılar tek satır, ölçümle doğrulandı), R2 (1232 px), asistan süre biçimi. Kalan: VoiceOver örneklemesi, P2 çakışmalar, canlı QA uçtan uca testinin son koşudaki hatası.

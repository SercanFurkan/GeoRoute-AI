# GeoRoute AI rakip ve referans analizi

Her satır [referans arşivindeki](REFERENCE_RESEARCH.md) ürünün araştırma boyutlarını kapsar. Hücreler kamuya açık gözlemleri ve belgelendirilmiş davranışları kaydeder. **Belirsiz** erişilebilir kanıtla doğrulanamayan boyutu, **kapsam dışı** incelenen yüzeyle ilgisiz özelliği gösterir. Yazı ve renk tanımları görülen arayüze aittir. Kaynak CSS veya tam yetkili ürün testi üzerinden ölçüm yapılmadı.

## Gözlemler · yapı, bilgi, görsel dil

| Ürün | Yerleşim, bilgi mimarisi ve gezinme | Tipografi, boşluk, yoğunluk ve renk |
| --- | --- | --- |
| Routific | Simge şeridi, merkez harita, alt çizelge/tablo, yanda seçili ayrıntı. Teslimatlar ve rotalar ayrı girişler. | Sık sans, küçük çizelge etiketleri, nötr açık yüzey, mavi ana eylemler ve pastel harita. |
| OptimoRoute | Yönetim ve Plan & Optimize sekmeleri, sol sürücü listesi, harita, altta Orders/Routes/Timeline/Calendar. | Sık sans ve çok satırlı tablo, gri-beyaz yüzey, mavi kontroller, çok renkli numaralı işaretler. Çizelge yoğunluğu ayarlanabiliyor. |
| Onfleet | Harita ve yan görev grupları, ayrı tablo görünümü. Command Center rota/görev tablosundan harita çekmecesi açıyor. | Command Center yayıncı görseli sık sans ve renkli rota çizgileri gösteriyor. Genel token ve tablo satır ölçüsü belirsiz. |
| Başarsoft Rotaban | 2017 sunumunda solda iş alanı/gezinme ve dağılım ölçüleri, sağda harita. Ürün, kişi, araç, güzergâh ve optimizasyon kavramları kullanıyor. | Eski görsel yoğun veri ve numaralı/renkli noktalar gösteriyor. Güncel tipografi, aralıklar ve arayüz renkleri belirsiz. |
| PTV Route Optimizer | Ana sayfadan sipariş, araç ve optimizasyon alanlarına; merkezde depo, araç, sipariş, rota ve harita sayfaları. | Çoklu çalışma sayfaları belgeli. Görsel yoğunluk, tipografi, aralık ve renk belirsiz. |
| Felt | Üst araçlar, sol lejant veya liste, katman seçimine bağlı sağ ayrıntı, isteğe bağlı alt tablo, ana harita. | Canlı görüntüleyicide beyaz araç çubuğu ve panel, ince ayırıcı, sık nötr sans ve gri harita üzerinde renkli katmanlar. |
| ArcGIS Online Map Viewer | Koyu İçerik ve açık Ayarlar kenarları, bağımsız gizleme, merkez harita. Ayarlar seçime göre değişiyor. | Anonim görünümde sık nötr sans, ince ayırıcılar, mavi odak ve koyu araç şeridi. |
| CARTO Builder | Kaynak/katman yönetimi, merkez tuval, ayrı alt tablo ve sağ araç paneli. Üstte etkin filtre değerleri. | Görsel örneklerde sans ve ince kontroller, araç yerleşimi tek/çift sütun, yana takılı veya yüzen. Kesin tipografi, aralık ve renk ölçeği belirsiz. |
| Mapbox Studio | Sol katman ve özellik düzenleme, merkez harita, üst yayımlama, stil taslağı ve ayarlar. | Harita etiketlerinin stil ve yazısı denetlenebilir. Editörün gerçek tipografisi, boşlukları, yoğunluğu ve renk tokenları doğrulanmadı. |
| GraphHopper Maps | Masaüstünde harita üzerinde sol form, telefonda tam genişlikte üst form. Araç profili, rota noktaları, katman ve yakınlaştırma denetimleri. | İncelenen görünümde nötr sans, sık form, sakin altlık ve renkli başlangıç/varış simgeleri. |
| Linear | Düşük vurgulu kenar gezinmesi, ayrı konum ve görünüm çubukları, liste/board ve özel görünümler. | Resmi yenileme görsellerinde daha küçük işlevsel ikonlar, daha ferah dikey boşluk, sık sekmeler, yumuşak ayırıcı ve sıcak nötrler. |
| Mobbin | Explore → platform → ekran/akış. Örnekler ve koleksiyonlar, arama ve genel ekran görünümü. | Açık sayfa ve küçük resimler incelendi. Mobbin'in tam tipografi, renk ve aralık ölçeği doğrulanmadı. |

## Gözlemler · kontroller ve uç durumlar

| Ürün | Harita, tablo, filtre ve yan paneller | Rota ve durumlar | Duyarlılık ve erişilebilirlik |
| --- | --- | --- | --- |
| Routific | Harita modu, bağlı liste/zaman çizelgesi, seçimi görüntüye sığdırma, çizim/lasso, yeniden boyutlanan yan ayrıntı. Tablo/sıralama mevcut, birleşik filtre davranışı kısmen görüldü. | Adres inceleme, vardiya ve kapasite, optimizasyon, tamamlanma sayısı bildirimi, zaman/kapasite/adres nedeniyle kalanlar ve yeniden deneme. | Ayrı sürücü uygulaması. Planlayıcı dar tasarımı ve tam erişilebilirlik belirsiz. |
| OptimoRoute | Renkli rota/numaralı durak, sürücü listesi, yapılandırılabilir sipariş tablosu, arama ve canlı filtre, atanamayanlar paneli. | Tarih ve ayarlar → planla → sonuç ve satır gerekçesi → geri al/yeniden çalıştır. Genel yükleme ve hata kurtarma belirsiz. | Ayrı sürücü uygulaması. Planlayıcı dar tasarımı ve tam erişilebilirlik belirsiz. |
| Onfleet | Harita grupları ve yakınlaştırma, özelleşen görev tablosu/toplu seçim, tarih/ekip/durum filtreleri, çalışma alanı ve harita çekmecesi. | Atanmayan görevleri seç → araç/bölge ayarla → ilerleme → sayılar ve rota. Command Center boş durumda araçları gizleyebiliyor. Genel hata kurtarma belirsiz. | Mobil web Sidebar/Map belgeli. Kısayollar sınırlı yüzeylerde. WCAG 2.1 AA yayıncı hedefi, bağımsız uyum belirsiz. |
| Başarsoft Rotaban | Haritada güzergâh ve kişi konumu. Eski navigasyon ve sunum tablosu mevcut. Güncel uygulama tablosu, ayrıntı paneli ve filtreler belirsiz. | Adres, kişi/araç, araç doluluğu, süre/mesafe kısıtları, rota bölgesi ve KML çıktısı. Yükleme/hata belirsiz. | Web tabanlı. Mobil yeniden akış ve erişilebilirlik belirsiz. |
| PTV Route Optimizer | Depo/araç/sipariş/rota sayfaları, harita tam görünümü, sevk ekranı sıralama/sürükleme eylemleri. Filtre ve yan ayrıntı belirsiz. | İçe aktarma, veri eşitleme, rota oluşturma, durak düzenleme ve dışa aktarma. Genel yükleme/hata belirsiz. | Bazı işlevler için ok tuşları belgeli. Mobil ve daha geniş erişilebilirlik belirsiz. |
| Felt | Harita pan/zoom/sığdırma, alt veri tablosu ve satır/öznitelik filtresi, sağ Style/Filter/Data alanları. | Noktalar arası rota çizimi belgeli. Filo optimizasyonu kapsam dışı. Açık haritada görünür alan boş durumu gözlendi, yükleme/hata belirsiz. | Açık haritada haritaya/veriye atla ve adlandırılmış yakınlaştırma, editör kısayolları belgeli. Field App katlanır alt panel. Tam uyum belirsiz. |
| ArcGIS Online Map Viewer | Yakınlaştır/döndür, tabloda sütun sırası/görünürlük, koşullu filtre ve araç kenarları. Filtre düzenlemede eşleşmeyenleri solduruyor. | Yetkili Directions ile seyahat modu, ara durak, engel ve çöz. Filo sevki kapsam dışı. Anonim yükleme işareti ve boş katmanlar görüldü. Hata belirsiz. | Kılavuzda odak ve yardımcı teknoloji, anonim görünümde adlandırılmış denetimler. Dar görünüm ve bağımsız uyum belirsiz. |
| CARTO Builder | Harita denetimleri, sağda veri araçları, altta arama/sıralama/sayfalama tablosu. Tıklama coğrafi yakınlaştırma. Görünür alan ve tüm veri kapsamı ayrı. | Filo kapsam dışı. Kaynak güncelliği ve performans uyarısı belgeli, genel yükleme/hata belirsiz. | Telefonda tam genişlik araç, çift harita yığılır, düzenleme masaüstünde. Panel kısayolu belgeli. Tam erişilebilirlik belirsiz. |
| Mapbox Studio | Katman tipi, özellik filtresi ve stilleri, özellik inceleme ve harita kontrolü. Operasyon tablosu kapsam dışı. | Rota planlama kapsam dışı. Kaynak sınırı hata mesajı ve yayımlama gecikmesi belgeli. Genel yükleme belirsiz. | Harita kısayolları kılavuzda. Editörün mobil yeniden akışı ve erişilebilirliği belirsiz. |
| GraphHopper Maps | Araç profili, nokta ekleme ve sıralama, katman/konum/zoom düğmeleri. Filo tablosu ve operasyon filtresi kapsam dışı. | Alternatif rota ve nitelikler resmi ürün yazısında. Canlı oturumda ilk form görüldü. Dolu rota, yükleme, hata belirsiz. | 390 px biçimi görüldü. Erişilebilirlik ağacında bazı alanlar adlandırılmış, birkaç denetim adsız. Sürükleme alternatifi belirsiz. |
| Linear | Harita ve rota kapsam dışı. Liste gruplama ve özellikler, iç içe AND/OR filtre, URL kapsamı ve bir kapsam bilgi paneli. | Yükleme ve web hata yolu belirsiz. Mobil form hatasına kaydırma belgeli. | Kısayollar ve ayrı mobil ürün belgeli. Web yeniden akış ve tam uyum belirsiz. |
| Mobbin | Uygulama/pattern filtreleme, ekran önizleme ve tek tek akış izleme. Arama/date/tablo görselleri örnek uygulamaya ait. Mobbin'de GIS tablo ve rota kapsam dışı. | Açık örnekten giriş duvarına geçiş görüldü. Kendi yükleme/hata davranışı belirsiz. | Tab ve Cmd/Ctrl+K davranışları duyuruda. Tam erişilebilirlik ve mobil yeniden akış belirsiz. |

## Tasarım çıkarımları

Güçlü yön ve risk sütunu araştırmacı yorumudur. Öneriler GeoRoute AI için tasarım kararlarıdır.

| Ürün | Güçlü yön ve UX riski | GeoRoute kararı |
| --- | --- | --- |
| Routific | Bağlı seçim gezinmeyi kısaltır. Küçük çizelge etiketleri ve simgeler yoğunlaşabilir. | Liste/harita bağı korunur, ilk sürümde çizelge yerine açık durak sırası. |
| OptimoRoute | Atanmayan sipariş gerekçesi satırda. Üst üste işaret ve takvim/tablo yükü yüksek. | Gerekçeyi satıra indir, işaret kümeleri ve seçili rota odaklaması kullan. |
| Onfleet | Filtre ve görev grubu geçişi hızlı. Komuta tablosunun önceliği coğrafi özet bakışını azaltabilir. | Kuyruk ve filtre özetini al. Ana harita devamlı, yoğun tablo Teslimatlar ve Raporlar'da. |
| Rotaban | Türkçe sektörel kavramlar ve kısıtlar yakın bağlam sağlıyor. Eski karşılaştırma görseli kapsam eşliğini kanıtlamıyor. | Yerel terim ve birimler, karşılaştırmada talep/atanan kapsamı ve kaynak. |
| PTV | Depo, araç, sipariş ve rota ayrımı güçlü. Çoklu çalışma yüzeyinde bağlam dağılabilir. | Açık kaynak yönetimi, plan kapsamı sabit ve sürüklemesiz alternatifler. |
| Felt | Seçim ve veri ilişkisi kolay izleniyor. İki panel haritadan alan alıyor. | Sağ ayrıntıyı isteğe bağlı yap, 1280'de tek panel yuvası. |
| ArcGIS | Katman yönetimi ile seçili ayar ayrımı açık. Yoğun simge rayı öğrenme yükü. | Seçime bağlı panel, metinli kritik eylemler ve tanımlanmış odak. |
| CARTO | Alan/tüm veri ayrımı ve tablo bağlantısı güçlü. Kapsam unutulursa toplam değişimi yanlış okunabilir. | Harita filtresi açık seçim olsun, çalışma kapsamı ayrıca gösterilsin. |
| Mapbox Studio | Katman stili ve taslak/yayın ayrımı güçlü. Stil yönetimi planlamada dikkat dağıtabilir. | Harita altlığı sakin, düzenleme kısıtlı, taslak ve çalışma ayrı. |
| GraphHopper | Atıf ve dar form okunur. Karma dil ve adsız düğmeler ürün bütünlüğünü bozar. | Kaynak atfı görünür, tam Türkçe adlar ve telefon görünümü mod değiştirir. |
| Linear | Sakin gezinme ve filtre sürekliliği güçlü. Düşük vurgu ve simge kısaltması keşfi zorlaştırabilir. | Plan kapsamı ve görünümü ayır, ana eylem metinleri sürekli görünsün. |
| Mobbin | Akış dizileri geçişleri incelemeyi kolaylaştırır. Durağan ekranlar işlev kanıtı sayılmaz. | Tasarımlar görev dizileriyle belgelenir, gerçek tarayıcıyla sınanır. |

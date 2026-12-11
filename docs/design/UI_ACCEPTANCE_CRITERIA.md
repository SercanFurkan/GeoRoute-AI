# GeoRoute AI arayüz kabul ölçütleri

Bu kontrol listesi çalışan ekranların kabulü için kullanılır. Phase 0 belgeler, tel kafesler ve tasarım eleştirisi sağlar. Ekran görüntüsü, uçtan uca test veya erişilebilirlik puanı uygulama çalıştığında kaydedilir.

## Tarayıcı kanıtı

Dört boyut CSS pikseli cinsinden kullanılır. Her büyük ekran ve temel varyantı için gerçek tarayıcıda görüntü yakala ve her görüntüyü açarak incele. Kayda sürüm/commit, tarih, tarayıcı, boyut, verinin örnek veya canlı oluşu, durum, görüntü yolu ve bulgu ekle. Gerçek üretim verisi ve kişisel bilgi görüntü yerine maskeli/izinli test verisiyle korunur.

| Boyut | Planlama odak kontrolü |
| --- | --- |
| 1440 × 900 | Açık kuyruk ve ayrıntıyla harita en az 720 × 520. Çizgi, seçili durak, kontroller ve atıf görünür. |
| 1920 × 1080 | İki panel ve en az 720 × 520 harita, başlık/tablo hizası, çalışma kapsamı ve güvenli kamera sığdırması. |
| 1280 × 800 | 320 px tek kuyruk/ayrıntı yuvası. Geri dönüş filtre, sıra, kaydırma, seçim ve odağı korur. Harita en az 720 × 520. |
| 390 × 844 | Harita/Liste açık etiketli. Tek ayrıntı düzeyi. Düğme, marka, atıf ve kontrol güvenli alan içinde. Dış yatay taşma yok. |

Her boyutta metin kesilmesi, Türkçe glifler, sayı hizası, tablo taşması, kontroller, görsel hiyerarşi ve bileşen tutarlılığı incelenir. Dolu, boş, yükleme, hata ve dar/yoğun veri durumları için görüntü veya tekrar üretilebilir kanıt eklenir. 320 CSS px eşdeğeri ve 200% metin büyütme ayrıca kontrol edilir. Esas iki boyutlu harita veya tablo yerel taşabilir. Dış sayfa ve eşdeğer işlemler yeniden akabilmelidir. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Kritik akışlar

| ID | İşlem ve geçme koşulu |
| --- | --- |
| P01 | Plan/tarih/depo → örnek aç veya CSV aktar → eşle → geçerli satırı al. Karışık dosyada belirsiz adres, hatalı satır ve aynı kimlik ayrışır. Yeniden gönderim kayıtları çoğaltmaz. Konum adayı veya koordinatla düzelt. |
| P02 | Filtre ve liste satırı → harita seçimi → rota ve durak ayrıntısı → geri. İki yönlü seçim ve adlar eşleşir. Odağa gelmek kamera hareketi yapmaz, açık sığdırma çalışır. Seçili kaydı değiştirmeden 1440, 1280 ve 390 arasında geç. |
| P03 | Araç/depo seç → kapasite, vardiya ve zaman aralığı ayarla → ön kontrol → Kısıtları kaydet → plan çubuğundan Rotaları oluştur. Engelleyici sorun ilgili alana bağlanır. Sırada/hesaplanıyor durumu ve önceki sonuç görünür. Yenileme devam eden işi bulur, çift tıklama iş çoğaltmaz. |
| P04 | Aynı plan örneğinde belirsiz adres, geçerli konumlu kapasite aşımı ve sağlayıcı hatası. Sayıdan satıra ve kaynağa git. Konumu düzelt veya uygun aracı seç, gerekçe varsa plan dışı bırak, yeniden doğrula ve çalıştır. Önceki çalışma değişmez, kuyruk bağlamı korunur. Kaynaksız neden tahmin edilmez. Operatör bu akışı masaüstünde ve telefonda yapar. |
| P05 | Geçerli temel ve aday çalışma karşılaştırılır. Eşdeğer kapsam ve ölçüm yönteminde fark gösterilir. Talep aynı olsa bile daha az atanan veya aynı sayıda farklı kimlik atanan aday için mutlak ve yüzdelik mesafe/süre farkı gösterilmez. Ham toplamlar, talep ve atanan kesişimleri ile farkın neden hesaplanamadığı görünür. Profil, trafik, zaman ufku veya birim eşdeğerliği bozulduğunda da fark hesaplanmaz. Kamera kararlı, duraklar kimlikle eşleşir. |
| P06 | Altlık, adres çözme, yol geometrisi ve optimizasyon hataları bağımsız olarak tetiklenir. Sağlam kaynaklar kullanılabilir. Rota listesi ve hata kurtarma yolu görünür. Geometri, örnek veri ve trafik durumu hem haritada hem çıktıda doğru etiketlidir. |
| P07 | Klavyeyle plan, içe aktarma, filtre, ayrıntı, kısıt, çalıştır ve karşılaştır. Klavye ve tek işaretçi ile taşıma ve sıra değiştirme alternatifleri mevcut. Odak görünür, kapanışta geri gelir, açık panel altında kalmaz. En az bir ekran okuyucuyla durum metni, alan hatası ve satır/rota adları örneklenir. |
| P08 | Uygulanan sonraki modüller için araç/depo düzenle, rapor filtrele ve dışa aktar, asistan kapsamı eskimesini dene, ayar kaydı hata/kurtarma yolu. Asistan kaynağa gider ve kullanıcı işlemi olmadan planı değiştirmez. |

Manuel inceleme bulgusu ve var olan otomatik kontroller birlikte kaydedilir. Ölçümlerde normal metin 4,5:1, büyük metin ve anlamlı metin dışı öğeler 3:1. Klavye odağı, 2.4.11, tek işaretçi sürükleme alternatifi 2.5.7, hedef boyutu 2.5.8, görsel renk eşliği ve durum canlı bildirimleri kontrol edilir. Renk körlüğü simülasyonu ve renk kapalı ekranla rota kodu takip edilir. Hedef WCAG 2.2 AA, otomatik tarama tek başına yeterli kanıt sayılmaz. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Bağımsız inceleme ve puanlama

| Kategori | 8/10 için beklenen kanıt |
| --- | --- |
| Görsel incelik | Dört boyutta dengeli hizalama, tipografi, taşma ve piksel hatası incelemesi |
| Özgünlük | Kendi renk/token ve rota kodlama kararları, referanslardan dönüşüm izi |
| Kullanılabilirlik | Ana ve istisna operatör akışlarında anlaşılabilir eylem ve kurtarma |
| Bilgi hiyerarşisi | Plan kapsamı, harita, ana işlem, seçim ve çalışma durumunun açık sırası |
| Harita etkileşimi | Seçim eşliği, sığdırma, panel davranışı, atıf ve geometri kaynağı |
| Tutarlılık | Token, Türkçe, bileşen davranışları ve farklı yüzeylerde aynı veri |
| Erişilebilirlik | Manuel klavye, temel ekran okuyucu, kontrast, büyütme ve durum eşliği |
| İşlevsel bütünlük | Kabul kapsamındaki başarı ve hata yolları, çalışan aktif eylemler |

Bağımsız inceleyici her satır için 0–10 puan, görüntü/akış referansı ve somut gerekçe verir. 0 çalışmayan/yok, 4 temel işi aksatan, 6 kullanılabilir ama belirgin kusurlu, 8 kabul ölçütünü karşılayan, 10 olağan ve zor durumlarda doğrulanmış yüksek nitelik. Kanıt yoksa **Değerlendirilmedi**. Tüm kategoriler en az 8/10 ve ilgili kritik ölçütler geçmeden ekran kabul edilmez. Bunlar ekip içi değerlendirmelerdir.

Bir büyük ekran en fazla üç hedefli inceleme ve düzeltme döngüsü geçirir. Her döngüde bulgu, öncelik, kanıt, düzeltme, yeniden test sonucu ve kalan kusur yazılır. Üçüncü döngü sonunda kalan ölçüt ihlali **kabul bekliyor** olarak kaydedilir. [İnceleme kaydı](DESIGN_REVIEW.md)

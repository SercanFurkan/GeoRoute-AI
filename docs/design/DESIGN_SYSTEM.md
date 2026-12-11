# GeoRoute AI tasarım sistemi

Arayüz, yol haritasının okunabilirliğini koruyan kireç grisi yüzeyler, koyu mürekkep renkli yazı ve koyu petrol yeşili ana eylemler kullanır. Rota ve durak kimlikleri haritadan iş listesine uzanan görsel işaretlerdir. Yüzeyler çoğunlukla düz, ayırıcılar ince ve yoğunluk işin gerektirdiği kadar sıkıdır. Harita etiketleri ve rota geometrisi aynı görsel öncelik için yarıştığında seçili rota ve birincil yol etiketleri korunur.

## Temel tokenlar

| Token | Değer | Kullanım |
| --- | --- | --- |
| surface/base, surface/canvas | #FFFFFF, #F3F5F1 | Panel, çalışma alanı |
| surface/subtle, surface/hover | #F7F8F5, #EBEFEB | Tablo başlığı, satır üzerine gelme |
| text/primary, text/secondary | #182821, #4B5D54 | Başlık ve gövde, yardımcı metin |
| text/disabled, surface/disabled | #53635A, #E6EBE7 | Devre dışı kontrol ve açıklama |
| border/divider, border/control | #D3DCD5, #73877B | İç ayırıcı, işlevsel alan sınırı |
| action/primary, action/hover, action/pressed | #0D574A, #10463D, #093C33 | Ana düğme ve eylem metni |
| action/on-primary, action/selected | #FFFFFF, #DCEEE7 | Düğme etiketi, seçili öğe zemini |
| focus/ring, focus/inset | #214B86, #FFFFFF | İki tonlu odak |
| status/info, status/info-bg | #254981, #E9F0FC | Çalışma sürüyor, bilgi |
| status/success, status/success-bg | #215741, #E0F1E8 | Kayıt veya çalışma tamamlandı |
| status/warning, status/warning-bg | #744313, #F8EBD3 | Kontrol gerekli, atanmayan |
| status/danger, status/danger-bg | #9B2D39, #FBE7EA | Hata, geri alınamayan işlem |
| map/land, map/water, map/road | #EEF1EB, #DCE8EC, #FFFFFF | Açık altlık için renk hedefleri |
| map/label, map/casing | #40534A, #FFFFFF | Yer/yol etiketi, rota dış çizgisi |

Ayırıcı renk pasif sınırlar içindir. İşlevsel kontrol sınırları ve işaretler komşu renge karşı ölçülür. Metin için 4,5:1, WCAG büyük metin için 3:1, anlamlı grafik ve kontrol sınırları için 3:1 hedeflenir. Odak halkası açık zeminde 2 px çizgi ve 2 px açıklık kullanır. Koyu veya değişken altlıkta beyaz iç kılıf eklenir. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

- **Yazı tipi** IBM Plex Sans, ardından system-ui ve sans-serif. IBM Plex Mono ve monospace yedekleri yalnızca rota/çalışma kimliği ile koordinatlarda. Varsayılan ağırlıklar 400, 500 ve 600. Lisansı korunmuş Latin Extended dosyalarıyla `İ ı Ş ş Ğ ğ Ü ü Ö ö Ç ç` doğrulanır. [IBM Plex](https://github.com/IBM/plex)
- **Tipografi** Çalışma başlığı 22/28 px ve 600. Bölüm 16/22 ve 600. Ana metin ve form 14/20 ve 400. Sık satır ve düğme 13/18 ve 500. İkincil bilgi, ölçek ve atıf 12/16. Telefon form alanı 16/22. Sayı sütunları sağa hizalı ve tabular. 200% metin büyütmede satırlar genişleyebilir.
- **Boşluk** 2, 4, 8, 12, 16, 24, 32 ve 48 px. Satır yatay iç boşluğu 12, paneller 16, bölüm ayrımı 24. Normal tablo satırı en az 40 px, kompakt 36, dokunmatik işlem satırı 48. Masaüstü kontrol varsayılanı 36 px, dokunmatik hedef 44 px. WCAG 2.5.8 için 24 CSS px asgari ölçüsü ve standart istisnaları ayrıca denetlenir.
- **Köşe ve katman** 0 düz birleşim, 4 tablo eki ve işaret etiketi, 6 kontrol, 8 açılır yüzey. Dairesel form yalnızca durak ve sembollerde. Sabit paneller 1 px sınır ve gölgesiz. Menü ve diyalog için tek hafif gölge `0 4px 12px rgba(24,40,33,.14)`. Yığın sırası harita < harita kontrolleri < çalışma panelleri < açılır menü < modal.
- **İkon ve hareket** 16 px kontrol, 20 px gezinme, tek çizgi ailesi. Yakınlaştırma, katman, depo, konum, uyarı, filtre ve diğer işlevler anlaşılır erişilebilir ad alır. Yalnızca kısa kullanıcı başlatımlı durum geçişleri, 120–160 ms. Azaltılmış hareket tercihi animasyonsuz geçiş ve anında kamera hareketi kullanır.

## Bileşen davranışları

| Bileşen | Kural |
| --- | --- |
| Ana ve ikincil düğme | Görünüm başına bir ana işlem, örneğin Rotaları oluştur. Çerçeveli ikincil işlem, metin düğmesi ile geri/daha az kullanılan eylem. Riskli işlem kendi adı ve etkisiyle doğrulanır. İstek sürerken ad ve meşgul durumu korunur. |
| Form | Kalıcı üst etiket, alanın yanında birim ve yardım, alan altında düzeltme. Hata özeti ilgili ilk alana götürür. Kaydedilmeyen değerler hata sonrası korunur. Özel/dar zaman aralıklarında başlangıç ve bitiş için eşlenik klavye girişi. |
| Tablo ve kuyruk | Semantik tablo, sütun başlığı ve sıralama durumu. Kimlik/adres başta, sayılar sağda, satır seçimi için adlandırılmış kontrol. Sütun taşması yalnız tablo bölgesinde, dar ekranda öncelikli alanlar ve ayrıntı. Seçim tonu + kenar/işaret + programatik durum. Hover geçici, klavye odağı görünür. |
| Gezinme ve filtre | Üst gezinme metin etiketli. Görünüm değişimi, plan kapsamı ve veri filtreleri ayrı denetimler. Filtre özeti, sonuç adedi ve Temizle. Harita alanına göre filtre açıkça etkinleştirilir. |
| Durum | Metin ve simge. Atanamadı, Konum doğrulanmalı, Çalışma başarısız ve Teslim edilemedi farklı anlam taşır. Durum metni bilgi sağlar, salt renk taşıyan rozet kullanılmaz. |
| Boş | İlk kullanımda Teslimatları içe aktar veya Örnek planı aç. Filtre sıfır sonuçta Filtreleri temizle. Geçmiş ve sonuç yoksa ilgili kaynağı veya dönemi değiştir. |
| Yükleniyor | Veri bölgesine uygun boyutta iskelet, işlem için gerçek durum metni. Bilinmeyen ilerleme yüzdesiz. Mevcut çalışma tarih ve kimliğiyle gösterilebilir. Kritik geçişler canlı bölgeyle, tek sefer bildirilir. |
| Hata | Etkilenen bölge, kullanıcıya açık neden ve kurtarma eylemi. Harita hatasında liste, kaydetme hatasında form, çalışma hatasında önceki sonuç erişilebilir. Renk metin ve simgeyle desteklenir. |

## Harita kodlaması

| Rota renk yuvası | Çizgi | Referans kimliği |
| --- | --- | --- |
| route/01 | #1765A5 | R-01 |
| route/02 | #A74418 | R-02 |
| route/03 | #247044 | R-03 |
| route/04 | #744395 | R-04 |
| route/05 | #A03258 | R-05 |
| route/06 | #745B11 | R-06 |

Renk yuvası çalışma içinde kararlıdır. Renkler tekrarlandığında seçili rota, belirgin rota kimlik etiketi ve görünürlük denetimi ayrımı sağlar. Tek bir anda okunabilir rota seti seçilir. Atanmış durak düz dairede sıra numarası, depo kare işaret ve depo adı, atanamayan teslimat elmas ve uyarı simgesi, kümeler sayılı halka kullanır. Konumu belirsiz teslimat kuyrukta kalır. 3 px rota çizgisi, beyaz kılıf ve seçildiğinde 5 px çizgi, daha kalın kılıf ve rota etiketi. Şematik bağlantı kesik çizgi ve açıklama, geçmiş/senaryo geçişi metinsel sürüm etiketi alır. Düşük kontrastlı altlıkta dış kılıf koyulaştırılabilir. Harita ve listede aynı rota kodu, sıra ve simge gösterilir. Kontrast ve renk körlüğü simülasyonu gerçek altlık/zoom düzeylerinde yapılır.

Türkçe arayüz `tr-TR` tarih/sayı/sıralama ve 24 saat biçimini kullanır. Planın saat dilimi tarih ayarının yanında görünür. Başlangıç terimleri Plan, Teslimat, Durak, Atanamayanlar, Depo, Araç, Zaman aralığı, Hizmet süresi, Yol ağı ve Örnek veri. Durak rota içindeki sıralı konumdur. Teslimat planlanan iş kaydıdır.

# GeoRoute AI tasarım yönleri

Birincil kullanıcı, bir planlama gününde teslimatları adres, zaman aralığı ve taşıma kapasitesiyle eşleştiren filo planlayıcısıdır. Sık görevler teslimatı bulma, rota sırasını kontrol etme, atanmama nedenini inceleme ve aynı veriyle iki çalışma sonucunu karşılaştırmadır. Saha sürücüsü arayüzü bu tasarımın dışındadır. Bunlar ürün varsayımlarıdır. Operatör görüşmesi veya görev süresi ölçümü yapılmadı. [Referans araştırması](REFERENCE_RESEARCH.md)

## A. Harita merkezli operasyon çalışma alanı

```text
┌─ Plan bağlamı · tarih · kapsam ─────────── [Rotaları oluştur] ┐
│ İş kuyruğu            │ Harita              │ Seçim ayrıntısı* │
│ Teslimatlar / Rotalar  │ R-01, R-02         │ Duraklar / neden │
│ Atanamayanlar         │ Odak · Katmanlar   │ Eylem / kaynak   │
└───────────────────────┴─────────────────────┴──────────────────┘
* Yalnızca seçim veya açık bir görevle açılır.
```

Bir öğe kimliği harita, sıra listesi ve ayrıntıyı birbirine bağlar. Operatör filtreyi ve plan tarihini koruyarak teslimattan rotaya geçer. Rota kimliği, durak numarası, sembol ve çizgi kılıfı coğrafi hiyerarşiyi kurar. Karşılaştırma aynı haritada sürüm değişimiyle açılır. Yoğun nokta kümelerinde ikinci çalışma için harita konumu değişmez. [Routific görünüm kılavuzu](https://help.routific.com/en/articles/26-timeline-list-and-map-views-in-routific) · [OptimoRoute planlama kılavuzu](https://help.optimoroute.com/hc/en-us/articles/27712119329172-Intro-to-optimized-route-planning) · [Felt arayüz turu](https://help.felt.com/getting-started/tour-the-interface)

## B. Kurumsal lojistik komuta merkezi

```text
┌─ Tarih / Depo / Operasyon durumu ─────────── [Planı çalıştır] ┐
│ Atanamayanlar · Araç yükleri · Zaman aralığı çakışmaları      │
│ Araç × rota/durak çizelgesi │ Seçilen satır için rota haritası │
│ İstisna tablosu / toplu işlem│ Ayrıntı                         │
└─────────────────────────────┴─────────────────────────────────┘
```

Çalışma çizelgesi, filtreli iş listesi ve toplu işlemler birincildir. Yoğun filo düzenleme için etkili bir yön. Durakların yayılımını ve yoldaki üst üste binmeleri görmek için seçim başına harita etkileşimi artar. İlk kilometre taşında paralel çizelge, toplu düzenleme ve coğrafi etkileşimlerin hepsi test kapsamına girer. [Onfleet Command Center](https://onfleet.com/blog/onfleet-product-update-q4-2025/) · [OptimoRoute çizelge](https://help.optimoroute.com/hc/en-us/articles/27713882472084-View-and-configure-the-timeline)

## C. Minimal jeo-uzamsal analiz alanı

```text
┌─ Çalışma adı ─── Ara · Katmanlar · Sonuçlar ────────────────┐
│                         Geniş harita                       │
│                   ▪ Araştırma alanı      [Seçimi incele]  │
│ Seçili katman ve ölçek               [Veri panelini aç]    │
└───────────────────────────────────────────────────────────┘
```

Veri paneli ve katman özellikleri talep üzerine açılır. Harita karşılaştırması ve alan keşfi için alan sağlar. Sürekli teslimat ve istisna triyajında kuyruk tekrar açılır ve eylemlerin keşfi daha çok etkileşim ister. [Felt arayüz turu](https://help.felt.com/getting-started/tour-the-interface) · [CARTO harita yerleşimi](https://docs.carto.com/carto-user-manual/maps/map-layout)

## Değerlendirme ve karar

Nitel tasarım değerlendirmesi. Yönler taslak olduğundan puan ve ölçülmüş performans yoktur.

| Ölçüt | A · Harita merkezli | B · Komuta merkezi | C · Minimal analiz |
| --- | --- | --- | --- |
| Görev verimi | Seçim ve istisna aynı bağlamda | Toplu işlem güçlü, konum inceleme adımı artar | Tekil inceleme kolay, kuyruk triyajı daha adımlı |
| Görsel hiyerarşi | Birincil harita ve tek odaklı ayrıntı | Çizelge, tablo ve ölçüler aynı anda yarışır | En sakin görünüm, gizli kontroller zayıf keşfedilebilir |
| Bilgi yoğunluğu | Kuyrukta yüksek, haritada seçime bağlı | En yüksek, çizelge okuma yükü yüksek | Düşük, ayrıntı isteğe bağlı |
| Harita kullanımı | Sürekli, filtre/odak paylaşılır | Seçime bağlı ikincil görünüm | Çok geniş, bağlam katmanlarda |
| Erişilebilirlik | Liste eşliği, panel odağı tasarlanmalı | Çizelge için ek klavye ve metin yolu gerekir | Gizli işlemler ve açılır panel odağı tasarlanmalı |
| Özgünlük | Plan kapsamı, neden kuyruğu ve sürüm geçişi tek akışta | Yaygın filo çizelge düzeni | Yaygın GIS keşif düzeni |
| Uygulama karmaşıklığı | Orta-yüksek, tek harita ile sınırlı | Yüksek, çizelge ve iki yönlü toplu düzenleme | Orta, modlar çoğaldığında artar |
| Operatöre uygunluk | Planlama, inceleme ve düzeltme dengeli | Canlı sevk veya çoklu araç düzenleme güçlü | Seyrek analiz görevlerine daha uygun |

**Seçim A.** Routific ve OptimoRoute, eşleşen harita ve iş listesiyle rota ve durak geçişini gösteriyor. Felt ve Esri, haritayı koruyan seçime bağlı ayrıntı sunuyor. Bu örüntüler, sık istisna incelemesini aynı plan kapsamı içinde tutma kararını destekliyor. A'nın maliyeti eşzamanlı seçim ve panel yönetimi. 1280 genişliğinde ayrıntı kuyruk yuvasını kullanır, geniş masaüstünde ayrı açılır, telefonda görünüm değişimi açık etiketlerle yapılır. Komuta merkezinin filtre ve toplu iş desenleri Teslimatlar ve Raporlar için, minimal yönün katman yaklaşımı harita için kullanılır. [Görüntü ve kaynak kayıtları](REFERENCE_RESEARCH.md) · [Yerleşimler](WIREFRAMES.md)

## İlk mühendislik kilometre taşı

Planlama için tek dikey kesit tamamlanır. Plan/tarih/depo seçimi → etiketli örnek veri veya doğrulamalı teslimat içe aktarma → araç/depo seçimi → temel kısıtlar → çalışma durumları → rota/durak ve atanamayan teslimat incelemesi → adı ve girdisi belli iki kayıtlı çalışmanın karşılaştırması. Geometri ve çözüm çıktısı birbirinden ayrılır. Kullanılabilir yol profili ve sağlayıcı koşulları teknik incelemede doğrulanır. Yol geometrisi yoksa görünür hata ve liste yolu çalışır. Test düzeneği çalıştırması açıkça test/örnek olarak gösterilir. [Akışlar](UX_FLOWS.md) · [Kabul ölçütleri](UI_ACCEPTANCE_CRITERIA.md)

Raporlar, tam araç/depo yönetimi, genişletilmiş ayarlar ve asistan için akış tasarımı bu aşamada hazırdır. Bunların canlı yüzeyleri ayrı kapsam alır. İlk kesit, gereken araç ve depo kayıtlarını seçebilmeli ve yapılandırabilmelidir. İşlevi henüz sağlanmayan sekmeler kullanıcı arayüzünde etkin gösterilmez. [Yerleşimler](WIREFRAMES.md)

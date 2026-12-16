# GeoRoute AI

Ankara merkezli, bağımsız jeo-uzamsal teslimat planlama ve rota optimizasyonu. Proje sahibi Sercan Furkan Gümüşdoğrayan.

![Planlama çalışma alanı: teslimat listesi, yol ağı üzerinde dört rota ve plan özeti](docs/screenshots/planlama.jpg)

## Ekran görüntüleri

Görüntüler 100 sentetik teslimat, beş araç ve bir depodan oluşan örnek Ankara senaryosundan alınmıştır.

| | |
| --- | --- |
| ![Gerçek yol ağı üzerinde rota renginde numaralı duraklar](docs/screenshots/harita.jpg) | ![Seçili teslimatın haritadaki bilgi kartı ve ayrıntı paneli](docs/screenshots/teslimat-ayrintisi.jpg) |
| **Harita.** OSRM yol ağı geometrisi, rota renginde numaralı duraklar, atanamayan teslimat uyarıları. | **Teslimat ayrıntısı.** Rota, durak sırası, varış ve hizmet saatleri, zaman aralığı. |
| ![Algoritma, hedef, süre sınırı ve araç seçimi içeren optimizasyon ayarları](docs/screenshots/optimizasyon-ayarlari.jpg) | ![Üç yöntemin mesafe, süre ve atama karşılaştırması](docs/screenshots/karsilastirma.jpg) |
| **Optimizasyon ayarları.** Dört yöntem, hedef, çözüm süresi, araç seçimi ve ön kontrol. | **Karşılaştırma.** Hızlı taslak, En yakın durak ve Akıllı plan aynı veride; fark yüzdeleriyle. |
| ![Filtrelenebilir teslimat tablosu](docs/screenshots/teslimatlar.jpg) | ![Kapasite ve kullanım oranlarıyla araç tablosu](docs/screenshots/araclar.jpg) |
| **Teslimatlar.** Arama, filtre, sıralama ve haritada gösterme. | **Araçlar.** Kapasite, vardiya, yük ve çalışma kullanımı. |

## Yerel çalıştırma

İlk kurulumda [yerel OSRM grafiğini](infra/routing/README.md) hazırlayın. Ardından proje kökünde:

```sh
docker compose --env-file .env.example --profile routing up --build -d --wait
```

[Planlama arayüzü](http://127.0.0.1:5173/) · [API şeması](http://127.0.0.1:8000/docs)

**Örnek planı yükle** düğmesi 100 sentetik teslimat, beş araç ve Ankara deposunu ekler. Kendi koordinatlı teslimatlarınızı CSV veya GeoJSON ile önizleyip aktarabilirsiniz. Araç ve depoları üst gezinmeden yönetin. **Optimizasyon ayarları** ile algoritma, hizmet günü, zaman sınırı ve isteğe bağlı yakıt katsayılarını seçin. Ardından **Rotaları oluştur** ile kaydedilmiş çalışma başlatın. Rota, sıralı durak, atanamayanlar ve çalışma karşılaştırması aynı alanda açılır.

Harita altlığı ve OSRM grafiği **16.02.2024** tarihli Ankara OpenStreetMap verisini kullanır. Kaynak veriyi ve tarihi arayüzde görebilirsiniz. Trafik verisi kullanılmaz. Yakıt tüketimi ve maliyeti, girdiğiniz değerlerden hesaplanan tahminlerdir. Routing profili olmadan yerel harita ve kayıt yönetimi çalışır, rota isteği sağlayıcı hatasını gösterir. [Veri ve lisans bilgisi](docs/GEOSPATIAL_FEASIBILITY.md)

## Geliştirme ve doğrulama

Backend için Python 3.13 ve uv, frontend için Node 22 LTS gerekir. Dosyaları, çalıştırma komutlarını ve test senaryolarını [test stratejisinde](docs/TEST_STRATEGY.md) bulabilirsiniz. Proje ortamını kişiselleştirmek için `.env.example` ile `.env` oluşturun. Bu durumda `--env-file .env.example` seçeneğini çıkarın.

- [Mimari ve API](docs/ARCHITECTURE.md) · [API sözleşmesi](docs/API_CONTRACT.md)
- [Ölçüm ve ekran kanıtı](docs/evidence/phase-4/README.md) · [İlerleme ve sınırlar](docs/PROGRESS.md)
- [Sentetik Ankara senaryosu](data/demo/ankara-100.json) · [Yol haritası](docs/ROADMAP.md)

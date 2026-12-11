# GeoRoute AI optimizasyon stratejisi

## Karar

İlk optimizasyon kesiti, tek Ankara deposuna dönen araçlarla **kapasite ve zaman penceresi kısıtlı araç rotalama** (CVRPTW) uygular. Python 3.13 için aday motor `ortools==9.15.6755`. Sıralı yerleştirme ve en yakın uygun durak aynı modelin referans yöntemleridir. Karşılaştırmanın birincil ölçüsü, eşdeğer kapsamda tüm aktif rotaların toplam plan mesafesidir. Kapsama, plan süreleri ve çalışma süreleri ayrıca raporlanır. [OR-Tools kapasite örneği](https://developers.google.com/optimization/routing/cvrp) · [OR-Tools zaman penceresi örneği](https://developers.google.com/optimization/routing/vrptw) · [GeoRoute sonuç ve karşılaştırma akışı](design/UX_FLOWS.md#5-sonuç-istisna-ve-karşılaştırma)

11 Aralık 2026 tarihinde PyPI, `ortools-9.15.6755-cp313-cp313-macosx_11_0_arm64.whl` dosyasını ve `076565b803c85c4f87863e0616f537dd37f99c03e6f092e4068404f7b425d2b0` SHA-256 değerini yayımlıyordu. Yerel macOS ARM64 ve CPython 3.13.2 ortamında paket etiketi desteklendi. Ayrı bir uv ortamında sabit sürüm kuruldu, `pywrapcp` içe aktarıldı ve tek değişkenli örnek başarıyla çözüldü (`native solve: x=1`). Bu yerel paket doğrulamasıdır. Uygulama motoru Phase 3'te eklendi, 10/50/100/500 teslimat ölçümü [Phase 3 ölçüm raporunda](evidence/phase-3/BENCHMARK.md). [PyPI sürüm dosyaları](https://pypi.org/project/ortools/9.15.6755/#files) · [OR-Tools v9.15 sürümü](https://github.com/google/or-tools/releases/tag/v9.15)

## Örnek veri

[Ankara örneği](../data/demo/ankara-100.json) beş yaklaşık ilçe kümesine dağıtılmış 100 sentetik teslimat, bir sentetik depo ve beş araç içerir. Koordinatlar WGS84 enlem ve boylamdır. İlçe alanı küme etiketidir. Kaynak `synthetic`, hizmet günü `2026-12-14`, saat dilimi `Europe/Istanbul` ve varsayılan tohum `20261211` olarak sabitlenmiştir. Saat alanları hizmet günü yerel gece yarısından sonraki tam saniyelerdir. Kapasite ve talep aynı birimsiz yük ölçeğini kullanır. Araçlar 08.00–18.00 vardiyasına ve 120 yük birimi kapasiteye sahiptir. Teslimat talebi 4–6 birim, hizmet süresi 4, 6 veya 8 dakikadır. Teslimat pencereleri 08.30–15.00, 09.00–16.00 ve 09.30–17.00 aralıklarından seçilir. Dosyada rota, yol maliyeti, trafik veya saha olayı bulunmaz.

| Teslimat | Araç | Depo dahil matris boyutu | Önerilen arama üst sınırı (s) |
| ---: | ---: | ---: | ---: |
| 10 | 1 | 11 × 11 | 1 |
| 50 | 3 | 51 × 51 | 3 |
| 100 | 5 | 101 × 101 | 10 |
| 500 | 25 | 501 × 501 | 30 |

Her ölçek aynı tohumla kendi girdisini üretir ve beş kümenin her birine eşit sayıda kayıt verir. Kimliğin anlamı bağlı olduğu senaryo ve teslimat kaydıyla belirlenir. Ölçekler arasında performans gözlemi yapılabilir. Rota verimliliği aynı senaryonun teslimatları üzerinden karşılaştırılır. Arama sınırları önerilen deney ayarlarıdır.

```sh
python3 scripts/data/generate_ankara.py > data/demo/ankara-100.json
python3 scripts/data/generate_ankara.py --deliveries 500 > /tmp/georoute-ankara-500.json
python3 -B -m unittest discover -s scripts/data -v
shasum -a 256 data/demo/ankara-100.json
```

Varsayılan dosyanın SHA-256 değeri `4354b5e0842e50593d17a32b7479f3cf0cefab80e777880b34674417e3a8651d`. Üretici standart kütüphaneyle çalışır. Dosyaların birebir yeniden üretimi için Python 3.13.2 ve üreticinin aynı revizyonu kullanılır. [Veri üreticisi](../scripts/data/generate_ankara.py) · [Üretici testleri](../scripts/data/test_generate_ankara.py)

## Ortak girdi ve maliyet matrisi

- Her deney hücresinde bütün yöntemler aynı dondurulmuş senaryoyu, etkin teslimat ve araç kimliklerini, depo ve vardiyaları, hizmet sürelerini, kapsama politikasını ve yönlü maliyet matrisini alır. Kaynak dizisinin sırası sıralı yöntem için korunur. Matris indeksi depoyla başlar, kalıcı teslimat kimliği sırasıyla devam eder.
- **Yol ağı deneyi** sabitlenmiş tek bir sürüş profili ve OSM veri kesitiyle hazırlanır. Motor, profil ve veri kesiti sürümleri, girdi/oturtulan koordinatlar, matris içeriği ve SHA-256 özeti saklanır. OSRM Table gibi bir sağlayıcıdan süre ve mesafe birlikte istenir. Mesafe, seçilen yolun metre cinsinden uzunluğudur. Maliyet matrisi yönleri bağımsız korur. Kayda alınan matris her yöntemde yerel dosyadan okunur. 501 düğümlü matris için yerel servis sınırı doğrulanır veya aynı ağ ve oturtma ayarları kullanılarak yönlü bloklar birleştirilir. [OSRM Table sözleşmesi](https://github.com/Project-OSRM/osrm-backend/blob/master/docs/http.md#table-service)
- Her hücrede iki maliyet birlikte mevcuttur veya erişilemezlik açıkça `null` kaydedilir. Köşegen sıfırdır. Geçerli sonlu mesafe en yakın tam metreye, `0.5` yukarı kuralıyla çevrilir. Geçerli sonlu süre yukarı yuvarlanarak tam saniyeye çevrilir. Erişilemez yaylar modelde yasaktır. Başarısız istek veya eksik blok, girdi hatası olarak kaydedilir. Yol bulunamayan yaylar için OSRM `fallback_speed` etkinleştirilmez. [OSRM Table parametreleri](https://github.com/Project-OSRM/osrm-backend/blob/master/docs/http.md#table-service)
- **Şematik çevrimdışı deney** algoritma ve doğrulayıcı için bir kontrol sağlar. WGS84 koordinatlarında 6.371.000 m yarıçaplı haversine mesafesi ve sabit 35 km/sa hız kullanılır. Ortak yuvarlama uygulanır, süre ham mesafeden türetilir. Bu deneyde kaynak `synthetic_haversine`, geometri **Şematik**, trafik **Trafik verisi kullanılmadı** olarak kaydedilir. Sonuç yalnız aynı matrisle çalışan algoritmaların kontrolünde kullanılır.
- Matris, optimizasyon motoru, istenirse sonradan elde edilen rota geometrisi ve temel harita birbirinden ayrı kaynaklardır. Plan metrikleri dondurulmuş matristen hesaplanır. Geometri çağrısı başarısız olursa doğrulanmış rota sırası ve matris metrikleri kullanılabilir. Yol ağına ait olmayan geometri şematik olarak etiketlenir. [GeoRoute durum ve kaynak sözleşmesi](design/UX_FLOWS.md#durum-ve-kaynak-sözleşmesi)

## Uygulanacak model ve yöntemler

Her araç en çok bir depo–teslimatlar–depo turu yapar. Boş araç tur üretmez. Bir teslimat en çok bir kez ziyaret edilir ve bölünemez. Rota yükü, tüm teslimat taleplerinin toplamıdır ve aracın kapasitesini aşamaz. Servis başlangıcı kapalı müşteri penceresi `[başlangıç, bitiş]` içinde olur. Hizmet bitişi ve depoya dönüş vardiya bitişiyle uyumlu olmalıdır. Araç, bu modelde sabit vardiya başlangıcında depodan çıkar. Erken varışta beklemeye izin verilir. Depoda yükleme süresi ve saha trafiği girdisi bulunmadığından bu kesitte yol süresine eklenmez.

Sabit rota dizisi için ortak denetleyici şu hesabı yeniden yapar. `varış = önceki_hizmet_bitişi + seyahat_saniyesi`. `hizmet_başlangıcı = max(varış, pencere_başlangıcı)`. `hizmet_bitişi = hizmet_başlangıcı + hizmet_saniyesi`. Boş olmayan her rotada son duraktan depoya dönüş de hesaplanır. Bu en erken zaman çizelgesi aynı rota dizisinin ilk mümkün çizelgesidir ve bekleme metriklerini yöntemler arasında tutarlı kılar. OR-Tools zaman boyutunda kaynak durağın hizmet süresi artı yönlü seyahat süresi geçiş süresidir. Depo hizmet süresi sıfırdır.

| Yöntem | Yerleştirme |
| --- | --- |
| Sıralı | Etkin araçları kalıcı kimlik sırasıyla işler. Her adımda kaynak sırasındaki ilk uygun kalan teslimatı rotanın sonuna ekler. Adaylar için yük, zaman penceresi, yönlü yaylar ve zamanında depoya dönüş kontrol edilir. Ekleme kalmadığında sıradaki araca geçilir. |
| En yakın uygun durak | Aynı araç sırası, rota sonuna ekleme ve uygunluk denetimi kullanılır. Uygun adaylar arasında mevcut düğümden yönlü mesafesi en kısa olan seçilir. Eşitlik kalıcı teslimat kimliğiyle çözülür. |
| OR-Tools CVRPTW | Mesafe geri çağrısı tamsayı yönlü metre değerini kullanır. Kapasite boyutu araç limitlerini, zaman boyutu pencere ve vardiyaları uygular. İlk çözüm `PATH_CHEAPEST_ARC`, yerel arama `GREEDY_DESCENT` olarak başlar. Tam kapsama deneyinde tüm teslimatlar zorunludur ve amaç toplam rota metresini azaltmaktır. Arama kesilirse geçerli bulunan en iyi sonuç ve motor durumu birlikte kaydedilir. |

İlk iki yöntem yerel karar verir. Karşılaştırma için atanan tüm duraklar aynı denetleyiciden geçer. Denetleyici aşım, ihlal, kayıp veya yinelenen kimlik, geçersiz araç ve erişilemez yay bulursa sonuç reddedilir. Bir yöntemin tam kapsama sağlayamaması tek başına problemin olanaksız olduğunu göstermez. [OR-Tools arama ayarları](https://developers.google.com/optimization/routing/routing_options) · [Sürümlü arama durumları](https://github.com/google/or-tools/blob/v9.15/ortools/constraint_solver/routing_enums.proto)

### Tam kapsama sağlanamadığında

- Tam kapsama deneyinde `tam`, `kanıtlanmış olanaksız`, `çözüm bulunamadı`, `zaman sınırı`, `geçersiz girdi` ve `servis hatası` ayrıştırılır. Geçerli bir çözümle sınırda kapanmak ayrıca kaydedilir. OR-Tools ham durumu her zaman saklanır. `ROUTING_FAIL` ve `ROUTING_FAIL_TIMEOUT` kanıt sayılmaz. Algoritmik optimum yalnız doğrulanmış `ROUTING_OPTIMAL` ya da ilgili bağımsız kanıtla ifade edilir.
- Geçerli girdi için ayrı kısmi plan deneyi önce atanan teslimat sayısını artırır, eşit atama sayısında mesafeyi azaltır. OR-Tools için eşit tek-durak bırakma cezası `P = (|D| + |V|) × max_sonlu_yay_metresi + 1` seçilir. Tur başına bir dönüş yayı ve atanan durak başına bir giriş yayı olduğundan `P`, toplam rota mesafesinin üst sınırından büyüktür. `|D| × P + (P − 1)` değerinin imzalı 64 bit aralığında kaldığı denetlenir. Zaman sınırlı arama en yüksek kapsamanın bulunduğunu garanti etmez. İki referans yönteminin kısmi çıktısı aynı kapsam kuralıyla doğrulanır. [OR-Tools ziyaret bırakma cezaları](https://developers.google.com/optimization/routing/penalties)
- Her çalışma `atanamayan = talep edilen − atanan` kimlik kümesini üretir. Doğrudan kanıtlanmış neden örneği, tek teslimat talebinin tüm uygun araç kapasitelerini aşmasıdır. Toplam talebin filonun kapasitesini aşması plan düzeyinde bir kanıttır ve tek tek teslimatlara neden atamak için yeterli değildir. Kaynağı doğrulanmayan durak nedenleri **Neden belirtilmedi** olarak kalır. Trafik, gecikme ya da saha başarısızlığı çıkarımı yapılmaz.

## Ölçüler ve karşılaştırma kapısı

Her çalışmada plan ve çalışma kimliği, girdi revizyonu ve amaç/kısıt özeti, `talep_edilen`, `atanan`, `atanamayan` kimlik listeleri ve sayıları saklanır. Atanan ve atanamayan kümeleri ayrık olmalı ve birleşimleri talep edilen kümeyle birebir eşleşmelidir. Atama payı `|atanan| / |talep_edilen|` olup sıfır paydada `null` yazılır.

| Ölçü | Hesap |
| --- | --- |
| Toplam mesafe (m) | Boş olmayan rotalardaki tüm yönlü yayların metre toplamı, depo çıkışı ve dönüşü dahil. |
| Toplam seyahat süresi (s) | Aynı yayların tamsayı saniye toplamı. |
| Toplam hizmet ve bekleme (s) | Hizmet süreleri ve erken varış beklemeleri ayrı toplamlar halinde. |
| Toplam plan süresi (s) | Boş olmayan her rota için `depoya_dönüş − vardiya_başlangıcı` değerlerinin toplamı. Seyahat, hizmet ve bekleme toplamına eşit olmalıdır. |
| En geç depo dönüşü, araç kullanımı ve rota yükü | Aktif rotaların en geç kapanışı, açılan araç sayısı ve her rotada `talep / kapasite`. Aktif rota yoksa en geç dönüş `null`. |
| Kısıt denetimi | Kapasite, zaman penceresi, vardiya ve erişilemez yay ihlal sayıları ile kimlik hataları. Geçerli plan yoksa plan metrikleri `null`. |
| Çalışma süresi (ms) | Aynı monotonic saatle motor/algoritma kurulumu ve çalıştırma, doğrulama, matris hazırlama ve geometri alımı ayrı ölçülür. |

Verimlilik kıyası, **talep edilen ve atanan kümelerin ayrı ayrı kimlik düzeyinde eşitliğini** gerektirir. Geçerli iki çıktı ve eşdeğer plan kapsamı, hizmet günü/saat dilimi, yol profili ve ölçüm matrisi, zaman ufku, trafik yöntemi ve ölçü birimleri aranır. Kontrollü deneyde girdi revizyonu, amaç, kısıtlar ve kapsama politikası sabit tutulur. Ürün karşılaştırmasında iki çalışmanın girdi revizyonları, amaçları, motorları ve kısıtları görünür olmalıdır. Eşdeğerlik bozulursa iki ham ölçü kendi kapsamıyla kalır ve hem mutlak hem yüzdelik fark `null` olur. Kapsam nedeni, ortak, eklenen ve çıkarılan teslimat kimlikleriyle açıklanır. [GeoRoute karşılaştırma akışı](design/UX_FLOWS.md#5-sonuç-istisna-ve-karşılaştırma) · [Kabul ölçütü P05](design/UI_ACCEPTANCE_CRITERIA.md#kritik-akışlar)

Kapı açık ve ölçüler mevcutsa `fark = aday − temel`; `yüzde_fark = 100 × fark / temel`. Negatif değer adayın ölçüsünün daha düşük olduğunu belirtir. Temel sıfırsa mutlak fark hesaplanır ve yüzde `null` kalır. Tam kapsama veya eşit kısmi kapsam için ham toplamın nasıl elde edildiği ve paydası gösterilir. Ana deneyde kısmi ve tam kapsama sonuçları ayrı görünür.

## Deney ve tekrar üretim

1. Tablodaki dört ölçekte `20261211`, `20261212` ve `20261213` tohumları için girdi üret. Her tohum/ölçekte bütün yöntemleri aynı dondurulmuş girdiyle çalıştır. Şematik ve yol ağı deneyleri ayrı kayıt serileridir. Ağ matrisi edinilemezse seri **Çalıştırılmadı** olarak kalır.
2. Her hücre için yeni model kullan. Ölçümden önce yöntem başına bir kayıt dışı ısınma, ardından sıraları dönüşümlü beş ölçüm yap. Aynı makinede işlemleri tek tek çalıştır. Her denemenin sürelerini ve sonucunu kaydet. Beş tekrar için medyan ve min–maks, ayrıca tamamlanma ve zaman sınırı adetlerini ver. Motor süresi yerel matris hazırken ölçülür. Matris hazırlama ve geometri ağ süreleri ayrı raporlanır.
3. Tekrar üretim denetiminde Python, paket kilidi, OS/mimari, motor sürümü, etkin arama parametreleri, veri/matris dosyaları ve kimlik sırası sabitlenir. `use_cp=BOOL_TRUE`, `use_cp_sat=BOOL_FALSE`, `use_generalized_cp_sat=BOOL_FALSE`, `fallback_to_cp_sat_size_threshold=0` ayarları CP routing modunu seçer. Çözüm sınırı `solution_limit=1000`. Zaman sınırlı komşu tamamlama değişkenliğini azaltmak için LNS komşulukları devre dışı bırakılır ve etkin arama parametreleri saklanır. Performans koşusunda ayrıca tablodaki duvar saati sınırı kullanılır. Tekrar üretim koşusu aynı çözüm limitiyle çalışır ve dış 120 saniye korumasına takılırsa **zaman sınırı** kaydeder. Tekrar üretim, eşleşen koşu çıktılarıyla doğrulanır. [OR-Tools v9.15 parametre tanımları](https://github.com/google/or-tools/blob/v9.15/ortools/constraint_solver/routing_parameters.proto)
4. Her koşu için rota imzasını araç kimliği sırasıyla `(araç kimliği, sıralı durak kimlikleri)` ve sıralı atanamayan kimliklerinden oluştur. Kimlik, durum ve yeniden hesaplanan metriklerin tekrarlar arasında eşleşmesini denetle. İmzalar ayrışırsa süre sınırı ve parametrelerle birlikte kaydet. Kalıcı bir tekrar üretim iddiası için sınır tarafından kesilmeyen tekrarların eşleşmesi gerekir.
5. Ham çıktı, özet ve yeniden çalıştırma komutuyla birlikte senaryo ve matris SHA-256 değerlerini, kod revizyonunu, zaman damgasını, donanım ve sürümleri, yol veri kesitini, profil ve trafik yöntemini, hedefi, arama limitlerini, ham motor durumunu ve doğrulama çıktısını sakla. Sonuçlar kaydedilene dek hız ve tasarruf alanları boş kalır.

İlk uygulama sonrasında küçük elle denetlenebilir örnekler yönlü maliyet, depo dönüş ayağı, pencere kenarında hizmet başlangıcı, açılıştan önce bekleme, vardiya dışı dönüş, kapasite aşımı, tekrarlı kimlik ve ulaşılmaz yayı kapsamalıdır. Karşılaştırma denetimlerinde eşit adetli farklı teslimat kimlikleri, bir teslimatın eksik atanması, değişen profil/matris, değişen trafik yöntemi, birim/zaman ufku uyuşmazlığı ve sıfır payda ayrı örnekler olmalıdır. Bu fazda veri üretimi ve dağıtım etiketi doğrulandı. Rota çözücü, dondurulmuş yol matrisi, süre ve tasarruf ölçümleri ilk motor kesitine aittir.

## Phase 3 uygulama durumu · 11 Aralık 2026

**OR-Tools çıkış kodu 139.** Yeniden üretildi: `python -X faulthandler -W error -c "from ortools.constraint_solver import pywrapcp"` macOS arm64, CPython 3.13.2 ve `ortools 9.15.6755` ile `Segmentation fault` verir. macOS arm64 tekerleği SWIG **4.3.1** ile üretilmiş, modül açılışında `builtin type SwigPyPacked/SwigPyObject/swigvarlink has no __module__ attribute` DeprecationWarning yayımlar. `-W error` bu uyarıyı istisnaya çevirince SWIG başlangıç kodu hatayı denetlemeden devam eder ve süreç çöker. Aynı sürümün Linux aarch64 tekerleği SWIG **4.4.1** ile üretilmiş; QA konteynerinde (CPython 3.13.18) uyarı yok, çökme yok. CI `pytest -W error` kullandığı için sorun yalnız katı uyarı modunda ve SWIG 4.3.1 tekerleğinde görülür. Bağımlılık değiştirilmedi. Çözüm `optimization.py` içinde yalnız bu üç iletiyi tek içe aktarma boyunca yok sayan dar filtre; `catch_warnings` süreç genelinde olduğu için çözücü `runs.py` modül yüklemesinde ana iş parçacığında içe aktarılır. Regresyon testi çözücüyü `-W error`, `-W error::DeprecationWarning` ve `-W always` ile alt süreçte içe aktarıp çözer; filtre bozulduğunda iki mod -11 ile düşer (mutasyonla doğrulandı). [SWIG uyarı düzeltmeleri #2881/#3061/#3160](https://http-dist-git.apps.ocp.stg.fedoraproject.org/rpms/swig/compare/f43..rawhide)

- **Amaç.** `distance` yönlü metre, `duration` yönlü seyahat saniyesi toplamını azaltır. Bekleme ve hizmet amaçta yoktur. Yerel arama sezgisel olduğundan `duration` amacı her girdide daha kısa seyahat süresi garantilemez: 50 ve 100 teslimatta düşürdü, 500 teslimatta düşürmedi.
- **Çözüm niteliği.** `proven_optimal` yalnız `ROUTING_OPTIMAL` ile yazılır ve çözülen modele (bırakma cezaları dahil) aittir. Diğer başarılı OR-Tools sonuçları `feasible`, referans yöntemler `heuristic`.
- **Bağımsız denetim.** Her rota dondurulmuş matristen yeniden oynatılır; bilinmeyen araç/teslimat, yinelenen teslimat, boş rota, erişilemez yay, kapasite, zaman penceresi (CVRP hariç) ve vardiya/çalışma süresi ihlalleri sayılır. Sayaç sıfır değilse sonuç yayımlanmaz.
- **Yakıt ve maliyet.** Tahmindir, ölçülmüş değildir. Rota başına `litre = mesafe_m / 100000 × L/100km`, `maliyet = litre × TRY/L`. Sabit tüketim; yük, eğim, rölanti ve trafik etkisi yoktur. Tasarruf yalnız karşılaştırılabilir iki çalışmada ve aynı varsayımlarla hesaplanır.
- **Süre sınırı.** 1–60 sn yapılandırılabilir. `solution_limit=1000` tekrar üretilebilirlik için korunduğundan pilot ölçeklerde arama çoğu zaman süre sınırından önce durur (500 teslimatta ≈3 sn).

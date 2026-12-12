# GeoRoute AI kullanıcı akışları

## 1. Planlama çalışma alanı

1. Planlama açılır. Operatör plan, tarih, depo ve saat dilimini doğrular. İlk kullanımda boş plan açar veya kalıcı **Örnek veri** kaynağına sahip örnek planı yükler. Plan kayıtlı girdilerini ve son çalışmasını geri yükler.
2. Kuyrukta Teslimatlar, Rotalar ve Atanamayanlar arasında geçilir. Arama ve filtre özeti, eşleşen öğe sayısını bildirir. Harita alanı filtresi ayrıca açılır. Filtre yalnız görünümü etkiler. Çalıştırılacak kapsam, kısıt formunda açıkça seçilir ve özetlenir.
3. Listede veya haritada seçim, her iki yüzeyi aynı kimlikle günceller. **Ayrıntıyı aç** işlemi adres, konum kaynağı, sıra ve durum bilgilerini sunar. **Haritada odakla** açık bir kamera eylemidir. Kümelenen veya harita dışında kalan duraklar listeden erişilir. Bir satır klavye odağı aldığında kamera hareket etmez.
4. Rota seçilince çizgi ve duraklar öne çıkar. **Tüm rotalara sığdır** açık bir işlemdir. Operatör ilişkiyi gösteren **Rotaya git** ve **Teslimata git** bağlantılarıyla geçer. Kapatınca çağıran kontrol veya önceki kuyruğun sabit başlığı odaklanır. Filtre, sıra, kaydırma ve kamera korunur.

## 2. Teslimat yönetimi

1. Teslimatlar → **İçe aktar** → CSV veya mevcutsa sürümlenmiş örnek şablon → sütun eşleme ve önizleme. Zorunlu kimlik, adres veya koordinat, zaman aralığı, hizmet süresi ve talep birimleri açıkça gösterilir. Eşleme ekranı dosya satırını korur, aynı kimlikleri ve geçersiz satırları işaretler.
2. Önizleme eklenebilir, yinelenen ve hatalı satır sayısını verir. Operatör, geçerli satırları içe alıp alınmayacağını açıkça seçer. Aynı istek tekrarlandığında kopya oluşmaz. Satır hatası dosyaya geri izlenir. Dosya veya ağ hatasında eşleme saklanır.
3. Belirsiz adres **Konum doğrulanmalı** durumunda kalır. Aday adres ve yaklaşık konum, kaynak ve belirsizlikle gösterilir. Operatör aday seçer, harita iğnesi yerleştirir veya koordinat girer. Konum kaydedilir, kaynak etiketi güncellenir ve teslimat planlamaya hazır olur. Çözülemeyen adres listeye dönülebilir, koşuya uygun gibi gösterilmez.
4. Ayrıntıda planlama durumu ve varsa gerçek teslimat geçmişi ayrı bölümlerdir. **Teslim edilemedi** durumu yalnız kaynağı olan saha sonucu için kullanılır. Plan dışı bırakma gerekçesi ve kapsamı taslağa kaydedilir. Geçmiş çalışmalar değişmez.

## 3. Araç ve depo yönetimi

1. Kaynaklar → Araçlar veya Depolar → arama ve etkin/pasif filtresi → **Araç ekle** / **Depo ekle** ya da satır ayrıntısı.
2. Araç formunda ad/plaka, kapasite birimleri, vardiya, başlangıç ve bitiş deposu, yol profili. Depoda ad, adres, teyitli erişim noktası, çalışma aralığı. Depo konumu aday/koordinat yoluyla da girilir.
3. Kapasite ve saat doğrulaması → Kaydet → listede doğrula. Bağlı plan varsa pasife alma etkisini kaydetmeden göster. Kullanımdaki plan bağını koru. Taslağın yeniden çalıştırılması gerekiyorsa plan bazında bildir. Ağ hatasında form korunur.

## 4. Optimizasyon yapılandırması

1. Planlama → **Optimizasyon ayarları**. Hedef, araç ve depo kapsamı, kapasite, zaman aralığı, hizmet süresi, vardiya ve yol profili. Katı kısıtlar ve tercihler etiketlenir. Yalnızca sağlayıcının desteklediği parametreler düzenlenebilir.
2. Ön kontrol geçerli teslimat/araç sayısını, konum bekleyenleri, plan dışı öğeleri ve çakışmaları gösterir. Engelleyici hata ilgili alana veya kayda bağlanır. Operatör kapsamı ve değişiklikleri inceler, **Ayarları kaydet** ile taslağa yazar ve plan çubuğundan **Rotaları oluştur** ile gönderir.
3. Durum Sırada → Hesaplanıyor → Tamamlandı veya Başarısız. Son tamamlanmış çalışma kimliğiyle açık kalır. Ağ kopmasında yeniden bağlanıp mevcut iş sorgulanır. Gönderim aynı plan/girdi için iş anahtarıyla tekilleştirilir. Yeniden deneme kontrollü yeni çalışma oluşturabilir. İptal yalnız sağlayıcı ve iş durumu destekliyorsa gösterilir.

## 5. Sonuç, istisna ve karşılaştırma

1. Sonuç özeti çalışma kimliği, zaman, kapsam, atanan/atanamayan sayısı ve ölçülen plan mesafesi/süresini gösterir. Öğe seçimi durak sırasını, araç ve depo bilgilerini açar. Geometri hazır olduğunda harita çizilir. Geometri isteği başarısız fakat optimizasyon geçerliyse sıra ve sonuç listede kalır.
2. **Atanamayanlar** → satır → gerekçe ve kaynak. Motor olası neden veriyorsa olasılık dili kullanılır. Neden yoksa **Neden belirtilmedi**. Konum hatası, kapasite kısıtı ve servis hatası farklı durumlar. Uygun araç/depo seçimiyle kapasiteyi yeniden doğrula, adresi düzelt veya gerekçeli kapsam dışı bırak. Taslağı kaydet → yeniden çalıştır → aynı kuyruk ve seçim bağlamına dön. Çözülen satır görünümden çıkarsa odak kuyruk başlığına gider ve durum bildirilir.
3. **Karşılaştır** → temel çalışma ve aday → plan, hizmet tarihi/saat dilimi, girdi sürümleri, talep edilen ve atanan teslimat kimlikleri/sayıları, atanamayanlar ve nedenler, hedef/kısıt farkları, motor/yol profili, trafik yöntemi ve ölçü birimleri. Satır ve durak eşlemesi kalıcı teslimat kimliğiyle yapılır. Ortak, eklenen ve çıkarılan duraklar metinle gösterilir. Rota rengi veya sıra numarası çalışmalar arasında kimlik olarak kullanılmaz.
4. Mesafe/süre verimlilik farkı yalnız karşılaştırılabilir talep ve atanan teslimat kümeleriyle, eşdeğer profil, zaman ufku, trafik yöntemi ve ölçüm birimleriyle hesaplanır. Kısıt veya hedef değişiklikleri görünür. Kapsam değişirse iki değer tanımlayıcı kalır ve fark yerinde gerekçe görünür. Daha az atama yüzünden düşen toplam mesafe başarı gibi sunulmaz.
5. **Temel / Aday** görünümü aynı harita kamerasını paylaşır. Panelde adayın bir durak seçimi temel çalışmada mevcutsa eşleşir. Yalnız bir çalışmada olan durak için varlık durumu gösterilir. Operatör planı kaydeder veya sonuca geri döner. Çalışma kayıtları salt okunurdur.

## 6. Analiz ve raporlama

1. Raporlar → tarih aralığı, depo ve çalışma kapsamı → Uygula. Tablo çalışma kimliği, plan/gerçek veri türü, atama payı (atanan / talep edilen), mesafe, süre, veri zamanı ve kapsam taşır.
2. Ölçü ayrıntısı formül, payda ve kapsanan çalışma kimliklerini açar. Eksik veri **Veri yok** ve gerekçeyle işaretlenir. Geçmiş veri varsa gösterilir. Çizelge/grafik eklendiğinde birim, eksen ve tablo eşliği gerekir.
3. Dışa aktar önizlemesi tarih, filtre ve satır adedini gösterir. Çıktı hazırlanırken bekleme/yeniden deneme görünür. Boş sonuçta kapsam değiştirilebilir. Örnek veri ve tahmini metrikler çıktıda da belirtilir.

## 7. Bağlamsal AI asistanı

1. Operatör rota veya teslimat ayrıntısından **Asistana sor** seçer. Başlık plan, çalışma, girdi sürümü ve seçili kaydı sabitler. Örnek istemler doğrudan göreve bağlıdır, örneğin **Bu teslimat neden atanamadı?**
2. Asistan yanıtı çalışma/teslimat kaydına, gerekçeye ve ilgili bağlantıya dayanır. Bilgi eksikse kaynak eksikliği görünür. **Kayıtta göster** aynı seçimi açar. Plan değişirse **Bağlam güncel değil** görünür ve **Bağlamı güncelle** açık kullanıcı işlemidir.
3. Öneri taslak ve okunabilir olarak gösterilir. Yapılandırma değişikliği gerektiğinde kullanıcı ayar alanına gider, etkisini görür ve formdan kaydeder. Yanıt başarısızsa tekrar iste, önceki içerik ve plan görünümü korunur. Asistan kapalıyken harita ve kuyruk tam çalışır.

## 8. Ayarlar

1. Ayarlar → Görünüm ve dil, Planlama varsayılanları veya Veri kaynakları. Saat dilimi, birim, görünüm yoğunluğu ve azaltılmış hareket seçenekleri uygulanabildikleri yerde gösterilir.
2. Planlama varsayılanları yeni taslaklara uygulanır. Veri kaynağı ekranı temel harita, geocoder, çözüm motoru/yol profili, atıf, trafik yöntemi ve son bağlantı durumunu ayrı satırlarda gösterir. Mevcut yetkiyle değiştirilebilen ayarlar kaydedilir. Kaydedilmemiş değişiklikte çıkış uyarısı ve geri dönme yolu bulunur.
3. Ağ veya izin hatası kaydetmeyi engellerse girilen değerler korunur. Tekrar dene ve önceki değere dön seçenekleri görünür.

## Durum ve kaynak sözleşmesi

- Salt okunur çalışma kaydı, çalışma kimliği, girdi sürümü, tarih ve saat dilimi, kapsam, kısıtlar, hedef, motor ve yol profili, istenen/atanan teslimatlar, gerekçeler, başlangıç ve bitiş, geometri ve trafik bilgisi taşır. Girdi değiştirilince **Girdiler değişti** işareti görünür. Eski iş yanıtı yalnız kendi kimliğine bağlanır. Veri değiştirilmeden tekrar deneme ve yenileme aynı iş durumunu gösterir.
- Temel harita, adres çözümleme, yol geometrisi, optimizasyon ve saha olayları ayrı veri kaynakları ve hata sınırlarıdır. Gerçek yol ağında hesaplanan geometri **Yol ağı** etiketiyle görünür. Şematik veya eksik çizgi belirtilir. Doğrulanmış trafik verisi yoksa **Trafik verisi kullanılmadı** veya **Trafik verisi yok**. Saha olayları örneklenirse **Örnek veri** bilgisi görünür.
- Aynı kararlı kimlik liste, harita ve ayrıntıyı bağlar. Hover geçici, seçim kalıcı, klavye odağı bağımsızdır. Kamera harita katmanında saklanır. Yeniden boyutlandırma sırasında harita örneği ve seçim korunur. Adres veya kişisel veriler URL'ye eklenmez. Liste ve seçim, harita hazır olmadan kullanılabilir. [Google OptimizeTours](https://developers.google.com/maps/documentation/route-optimization/reference/rest/v1/projects.locations/optimizeTours) · [GraphHopper yol profilleri](https://docs.graphhopper.com/guides/map-data-and-routing-profiles) · [OSM karo politikası](https://operations.osmfoundation.org/policies/tiles/)

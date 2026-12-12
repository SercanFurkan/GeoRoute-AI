# GeoRoute AI tel kafesleri

Şemalar yerleşim ve etkileşim tarifidir. `[ ]` kontrol, `▾` seçim alanı, `◆` atanamayan teslimat, `■` depo, `①` durak. Kod ve öğe adları örnektir. Aşağıdaki ekranlar ilk kilometre taşı ile sonraki aşamaların tasarımını kapsar. [Uygulama kapsamı](DESIGN_DIRECTIONS.md)

## 1. Planlama · geniş masaüstü

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ GeoRoute AI   Planlama   Teslimatlar   Kaynaklar   Raporlar      Ayarlar   │
├───────────────────────────────────────────────────────────────────────────┤
│ Plan ▾   Tarih ▾   Depo ▾   Örnek veri   [Optimizasyon ayarları] [Rotaları oluştur] │
├───────────────────────────────────────────────────────────────────────────┤
│ Çalışma GR-04 · Tamamlandı           [Önceki çalışmalar] [Karşılaştır]    │
├─────────────────────┬──────────────────────────┬──────────────────────────┤
│ Teslimatlar Rotalar │ [Katmanlar]  [+] [−]      │ R-02  [Kapat]            │
│ Atanamayanlar      │ [Tüm rotalara sığdır]      │ Araç 02 / Merkez depo   │
│ [Ara] [Filtrele]   │             ③             │ Durak sırası             │
│ Filtre özeti · adet│       ① ─────── ②         │ 1  T-104  09.30–10.00   │
│ ► R-02 · 5 durak   │   ■   R-02       ◆        │ 2  T-112  10.00–11.00   │
│   R-04 · 8 durak   │ Altlık kaynağı · ölçek    │ [Teslimata git]         │
│                     │ Yol ağı · trafik yok      │ [Asistana sor]          │
└─────────────────────┴──────────────────────────┴──────────────────────────┘
```

Üst gezinme 52 px, plan kapsamı 56 px, çalışma durumu 44 px hedefi. Sol kuyruk 1920'de 352 px ve 1440'ta 320 px. Sağ ayrıntı geniş masaüstünde sırasıyla 368 ve 344 px. Açık iki panelle haritanın engellenmeyen kullanılabilir alanı ilgili masaüstü doğrulama görüntülerinde en az 720 × 520 CSS px. Alan yetersizse tek sol panel davranışına geçilir. Ayrıntı kapalıyken harita alanı genişler. Harita kontrolleri, işaret, seçili çizgi ve atıf açık alanın güvenli sınırına yerleşir. Ekran ızgarası haritanın kendisini daraltır, panel harita üzerine kalıcı olarak binmez.

## 1a. Planlama · dar masaüstü ve telefon

```text
1280 × 800                                  390 × 844
┌─ Gezinme / plan kapsamı / çalışma ─────┐   ┌─ [Menü]   Planlama         ┐
│ [Kuyruğa dön]     │ Harita             │   │ [Plan / Tarih / Depo]      │
│ R-02 ve duraklar  │ [Katmanlar] [+][-] │   │ [Rotaları oluştur]        │
│ [Haritada odakla] │ Yol ağı ve atıf    │   │ GR-04 [Çalışma ayrıntısı]  │
└───────────────────┴────────────────────┘   │ [Harita] [Liste]           │
                                             │ Katmanlar  [+] [−]         │
                                             │     ■ ─── ① ─── ②         │
                                             │         [Ayrıntıyı aç]     │
                                             │ Ölçek / atıf / yol kaynağı │
                                             └───────────────────────────┘
```

- **1024–1439 px** kuyruk ve ayrıntı, soldaki 320 px yuvayı kullanır. Ayrıntıya geçiş haritayı daraltmaz. **Kuyruğa dön** filtreyi, sıralamayı, liste kaydırmasını, seçili satırı ve odağı geri getirir. Karşılaştırma veya asistan da tek yardımcı yüzey kullanır.
- **1023 px ve altı** birincil Harita/Liste değişimi. Telefonda plan kapsamı ve çalışma ayrıntısı etiketli tekil denetimlerde. Harita görünümü açıkken seçilen işarette kısa seçim özeti ve Ayrıntıyı aç. Liste görünümü kuyruk sekmesi, filtre ve seçili öğeyi korur. Ayrıntı tek tam boy görünüm. Geri eylemi çağıran düğmeye, öğe yoksa ilgili kuyruk başlığına döner. Diğer modal yüzeyler sırayla açılır. İki açık çekmece veya üst üste modal oluşmaz.
- **Harita ve klavye** Liste ve haritaya geçiş bağlantıları, adlandırılmış yakınlaştırma ve sığdırma düğmeleri ve işaretin metin eşliği. Seçim; hover, odak ve etkinleştirme ile ayrı işlenir. Görünüm değişiminde kamera korunur. Kullanıcı tıklaması ile sığdırma, açık pane ve atıf alanını hesaba katar.

## 2. Teslimatlar

```text
Teslimatlar         [Ara] [Filtrele] [Teslimatları içe aktar]
Kimlik │ Adres │ Zaman aralığı │ Talep │ Durum │ [Ayrıntıyı aç]
─────────────────────────────────────────────────────────────
CSV → Sütunları eşle → Önizle ve doğrula → Geçerli satırları al
Ayrıntı: Adres adayları · Koordinat · [Konumu doğrula] [Planlamada göster]
```

Dar ekranda kimlik, adres ve durum kalır, diğer alanlar ayrıntıdadır. Önizleme, hata sayısı ve satır numaralarını dosyaya bağlar. Adres adayları ve koordinat girişi harita kullanmadan tamamlanabilir.

## 3. Araçlar ve depolar

```text
Kaynaklar    [Araçlar] [Depolar]        [Ara] [Etkinlik ▾] [Araç ekle]
Araç │ Kapasite / Birim │ Vardiya │ Başlangıç deposu │ Durum
Seçim ayrıntısı: Düzenle · İlişkili planlar · Kaydet
Depolar: Ad / adres / erişim noktası / çalışma aralığı   [Depo ekle]
```

Telefon ayrıntısı form görünümüdür. Plan ilişkisi etkisi kaydetme öncesi gösterilir. Depo konum seçimi doğrulanmış koordinat girişiyle de yapılabilir.

## 4. Optimizasyon ayarları

```text
Optimizasyon ayarları                                           [Kapat]
Kapsam: Plan / Tarih / Depolar / Araçlar / Teslimatlar
Hedef ▾  Yol profili ▾  Trafik yöntemi
Kapasite ve vardiya · Zaman aralığı ve hizmet süresi · Tercihler
Ön kontrol: Geçerli kapsam / Konum bekleyenler / Çakışan kayıtlar
[Vazgeç] [Ayarları kaydet]
```

Form taslak girdiyi kaydeder. Plan üst çubuğundaki Rotaları oluştur eylemi geçerli taslağı çalıştırır. Hatalı alanlara ön kontrol bağlantılarıyla ulaşılır. Kaydetme ve çalıştırma ayrı işlemlerdir.

## 5. Sonuç ve karşılaştırma

```text
Karşılaştır   [Temel çalışma ▾] [Aday çalışma ▾]        [Kapat]
Kapsam / profil / trafik yöntemi / zaman ve birim / fark açıklaması
Ölçü                      Temel             Aday          Fark
Talep / Atanan / Atanamayan
Plan mesafesi / Plan süresi                              —
Duraklar [Ortak] [Eklenen] [Çıkarılan] [Atanamayanlar]
                     Harita görünümü [Temel] [Aday]
```

Masaüstünde karşılaştırma, kuyruk/ayrıntı yerine sonuç paneli ve tek harita olarak açılır, gerektiğinde harita genişliği için bir panel kullanılır. Telefonda özet ve harita görünümü ayrı. Fark yokluğu açıklanır, gerçek sıfır ayrı gösterilir. Ortak olmayan durakların yokluk durumu seçimde görünür.

## 6. Analiz ve raporlar

```text
Raporlar     [Tarih aralığı] [Depo] [Çalışma türü] [Uygula]
Kaynak / Veri zamanı                               [Dışa aktar]
Çalışma │ Kapsam │ Atanan / Talep │ Plan mesafesi │ Plan süresi
Satır ayrıntısı: ölçüm tanımı · payda · kaynağa git
```

Filtre sonucu yoksa eylem Kapsamı değiştir. Telefonda satır özeti açılabilir. Ölçü türü plan veya gerçek olarak adlandırılır.

## 7. Bağlamsal AI asistanı

```text
R-02 ayrıntısı → Asistana sor
Asistan                                 [Ayrıntıya dön]
Bağlam: Plan · GR-04 · T-104
[Bu teslimat neden atanamadı?]
Yanıt özeti · Kaynak kayıt   [Kayıtta göster]
[Bu kayıt hakkında sor]     [Gönder]
```

Asistan ayrıntı yuvasını kullanır. Plan/çalışma değişiminde bağlam etiketi sabit kalır ve güncelleme eylemi görünür. Haritaya veya kaynağa geçiş seçim bağlamını korur.

## 8. Ayarlar

```text
Ayarlar                 Görünüm ve dil
Görünüm ve dil          Saat dilimi ▾  Birimler ▾  Yoğunluk ▾
Planlama varsayılanları Azaltılmış hareket [ ]    [Kaydet]
Veri kaynakları         Altlık / Adres / Yol ağı / Çözüm / Trafik
```

Telefon bölüm seçimi üstte. Kaynak satırları atıf, durum ve yapılandırmaya izin veriliyorsa düzenleme bağlantısı taşır. Hata içinde düzenleme korunur.

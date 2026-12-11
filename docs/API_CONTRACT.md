# GeoRoute AI HTTP sözleşmesi

**Phase 2 sözleşmesi sabitlendi.** Sağlık uçları Phase 1 biçimini korur. Bütün yollar `/api/v1` altında.

## Phase 1

| İstek | Yanıt | Anlam |
| --- | --- | --- |
| GET /api/v1/health | 200, `{"status":"ok"}` | API canlı. Bağımlılıklara sorgu atmaz. |
| GET /api/v1/ready | 200, `{"status":"ready"}` | Yapılandırılmış PostgreSQL erişilebilir ve PostGIS sorgusu yürütülebilir. |
| GET /api/v1/ready | 503, `{"status":"unavailable"}` | Veritabanı yapılandırılmamış veya erişilemiyor ya da PostGIS kullanılamıyor. Yanıta iç hata veya bağlantı bilgisi eklenmez. |

JSON yanıtlar UTF-8. API yerelde varsayılan 127.0.0.1:8000, Vite 127.0.0.1:5173. Tarayıcı aynı kökenden `/api/v1/health` çağırır, Vite `/api` yolunu API'ye iletir. Konteynerde sunucu tarafı proxy hedefi `http://api:8000`, tarayıcı hedefi yine göreli. Frontend sağlık kontrolü çalışma alanına erişimi engellemez. Başarısız HTTP, bozuk yanıt veya ağ hatasında bağlantının kurulamadığını bildirir, kontrollü yeniden deneme sunar. Hazırlık sonucu API canlılığı yerine kullanılamaz.

## Phase 2 · plan verileri

Tek yerel planlama alanı. `GET /workspace` yanıtı `{revision, deliveries, depots, vehicles}`. Liste ve çalışma alanı sabit kimlik sıralıdır. Geometri WGS84, `longitude` enlemden ayrıdır. Saniyeler plan gününün Europe/Istanbul yerel gece yarısından itibaren tam sayıdır.

| Kaynak | Yazılabilir alanlar |
| --- | --- |
| `/deliveries` | `id, name, longitude, latitude, demand_units, service_seconds, window_start_seconds, window_end_seconds` |
| `/depots` | `id, name, longitude, latitude` |
| `/vehicles` | `id, name, start_depot_id, end_depot_id, capacity_units, shift_start_seconds, shift_end_seconds, max_work_seconds` |

`GET /{resource}` liste dizisi, `POST /{resource}` kayıt 201, `PUT /{resource}/{id}` değiştirilmiş kayıt 200, `DELETE /{resource}/{id}` 204. Kayıt kaynağı `source: "manual" | "import" | "synthetic"`. Kimlik en çok 64 güvenli ASCII karakter. `X-Workspace-Revision` ondalık üstbilgisi isteğe bağlı revizyon önkoşulu. Yinelenen kimlik, referanslı depo silme veya revizyon uyuşmazlığı 409. Geçersiz alanlar 422. Ölçüler, pencere ve vardiya sırası doğrulanır. `max_work_seconds` pozitif ve vardiya uzunluğunu aşamaz.

- `POST /imports/preview` ve `POST /imports/commit`, JSON `{format:"csv"|"geojson", content:string}`. CSV başlıkları teslimat alanlarıyla aynı. GeoJSON FeatureCollection/Point, koordinatlar `[longitude,latitude]`, diğer alanlar `properties`. Her iki yanıt `{rows:[{row,id,status,message}], valid_count, imported_count}`. Satır durumu `valid`, `duplicate` veya `invalid`. Commit aynı içeriği yeniden doğrular, yalnız geçerli kayıtları tek işlemde ekler; yeniden gönderim kopya üretmez. Kapsam limiti 500 satır, 2 MiB.
- `POST /demo` tarihli sentetik fixture'ı ekler. Var olan çalışma alanını silmez, tekrar çağrıldığında aynı kimlikler çoğalmaz. Yanıt güncel çalışma alanıdır.
- `POST /routing/snap` giriş `{longitude,latitude}`, yanıt `{status:"snapped"|"unreachable",point:[longitude,latitude]|null, data_date}`.
- `POST /routing/matrix` ve `POST /routing/geometry` giriş `{points:[[longitude,latitude],...]}`. Matris yanıtı `{distances,durations,data_date}` (metre/saniye, ulaşılmaz hücreler null). Geometri yanıtı `{geometry:LineString|null,data_date}`. Sağlayıcı yoksa 503. Trafik kullanılmaz.

Uygulama gösterimi operasyonel veri, içe aktarılan veri ve sentetik örneği kaynak alanıyla ayırır. Genel API hataları `detail` nesnesiyle makine kodu ve kullanıcıya güvenli mesaj verir. FastAPI alan doğrulama biçimi korunur.

## Phase 3 · çalışma sonuçları

| Kaynak | Operasyon |
| --- | --- |
| `POST /runs` | JSON `{revision, algorithm, service_date, time_limit_seconds, objective, fuel_l_per_100_km, fuel_price_try_per_l}`. Algoritma `sequential`, `nearest`, `cvrp` veya `vrptw`. Limit 1–60 sn. `objective` isteğe bağlı `distance` (varsayılan) veya `duration` (yönlü seyahat saniyesi); diğer değer 422. Yakıt alanları isteğe bağlı ve birlikte kullanılır. `Idempotency-Key` isteğe bağlı. `202` ve `Location: /api/v1/runs/{id}`. Boş girdi 422, eski revizyon 409. |
| `GET /runs` | Son çalışmaların en yeni önce dizisi. `id, status, created_at, revision, request, data_date, result, error`. |
| `GET /runs/{id}` | Aynı şekil. Durum `queued`, `running`, `completed`, `failed`. Başarısız işte `error: {code,message}`. |
| `GET /runs/{id}/comparison?baseline_id=…` | `{comparable, reason, baseline, candidate, distance_delta_m, distance_delta_percent, duration_delta_seconds, duration_delta_percent, added_assigned_ids, removed_assigned_ids, cost_savings, cost_savings_reason}`. Temel ve aday, çalışma kaydıdır. `cost_savings` yalnız karşılaştırma geçerliyse ve iki çalışmanın yakıt varsayımları aynıysa dolu, aksi halde `null` ve neden `fuel_assumptions_missing`, `fuel_assumptions_differ` veya kapsam nedeni. |
| `GET /runs/{id}/geometry` | Tamamlanmış çalışmanın yol geometrileri, GeoJSON `FeatureCollection`. Özellik kimliği araç, `properties: {vehicle_id, stop_ids, distance_m, travel_seconds, geometry_source:"road_network"}`. Ek alanlar `run_id, road_source, missing_geometry_vehicle_ids`. Tamamlanmamış çalışma 409 `run_not_completed`, bilinmeyen 404. Geometri yoksa çizgi uydurulmaz, araç eksik listesinde kalır. |

**Phase 4 eki · araç seçimi (dondurulmuş, 11.12.2026).** `POST /runs` isteğe bağlı `vehicle_ids: string[] | null` alır. Yoksa veya `null` ise revizyondaki tüm araçlar kullanılır. Dolu ise 1–500 benzersiz kimlik, sıra önemsiz, sunucu kimlik sırasıyla saklar. Boş liste veya yinelenen kimlik 422 (FastAPI alan hatası). Revizyonda olmayan kimlik 422 `{detail:{code:"unknown_vehicle_ids", message, vehicle_ids:[...]}}`. Çözücü yalnız seçili araçları ve onların başlangıç/bitiş depolarını görür, seçilmeyen araç sonuçta rota almaz. Kayıt `request.vehicle_ids` alanını aynen döndürür (eski kayıtlarda yok veya `null`). Sonuç `requested_vehicle_ids` (çözücüye verilen araç kimlikleri, sıralı) taşır. Farklı araç kümesiyle yapılmış iki çalışma karşılaştırmada `constraints_changed` ile kıyas dışıdır. Yakıt tüketimi araç başına değil, çalışma başına filo varsayımıdır.

Tamamlanan sonuç `requested_ids, assigned_ids, unassigned, routes, algorithm, objective, total_distance_m, total_travel_seconds, total_service_seconds, total_waiting_seconds, total_duration_seconds, utilization, plan_findings, validation, runtime_ms, time_limit_seconds, status, solver_status, solution_quality, search, cost_estimate` içerir. `solution_quality` `heuristic` (sıralı/en yakın), `feasible`, `proven_optimal` (yalnız OR-Tools `ROUTING_OPTIMAL`) veya `none`. `validation` bağımsız yeniden oynatmanın `{passed, violations, checked}` özetidir; ihlalli çözüm yayımlanmaz, çalışma `solution_invalid` ile, OR-Tools modeli reddederse `solver_failed` ile başarısız olur. `optimality_scope` yalnız `proven_optimal` iken dolu: `solved_model` veya `solved_model_with_drop_penalties`. Plan yoksa `cost_estimate` `null`. `cost_estimate` yakıt girdisi yoksa `null`, varsa `{kind:"estimate", measured:false, basis, formula, assumptions, currency, total_fuel_litres, total_fuel_cost_try, …}`. `plan_findings.aggregate_demand_exceeds_fleet_capacity` plan düzeyinde kanıttır, tek durağa neden atamaz. OR-Tools tam kapsama ve kurtarma durumları ayrı kaydedilir. Rota `vehicle_id, stops, distance_m, travel_seconds, service_seconds, waiting_seconds, duration_seconds, departure_seconds, return_seconds, work_limit_seconds, load_units, capacity_units, load_utilization, work_utilization, geometry, geometry_status, fuel_litres, fuel_cost_try` taşır. Durak `delivery_id, arrival_seconds, service_start_seconds, departure_seconds`. Atanmayan `delivery_id, reason`; neden `capacity_exceeded`, `unreachable`, `time_window_infeasible`, `work_limit_exceeded` (tek teslimat için kanıtlanmış) veya `unknown` (**Neden belirtilmedi**). Yeni sonuçlar `locations:{deliveries,depots}` altında değişmez ad, kimlik ve konum, ayrıca matris özeti, yol kaynağı ve yapılandırılmış grafik kimliğini saklar. Rota geometri yokluğu çalışma metriklerini değiştirmez. Sonuçlar kalkış ve dönüş depolarını içerir. CVRP müşteri zaman penceresini atlayan ayrı kapasite modudur. CVRPTW ve iki referans yöntem müşteri pencerelerine uyar. Karşılaştırma farklı kısıt rejimlerini eşdeğer kabul etmez.

Çalışma kimlikleri UUID, teslimat ve kaynak kimlikleri sabit ASCII. Çalışma zamanı UTC, hizmet günü Europe/Istanbul. Mesafe metre, süre saniye, talep/kapasite birimsiz yük ölçeği. GeoJSON WGS84 ve sıra `[boylam, enlem]`. Farklar aynı istenen ve atanan kimlikler, hizmet günü, kısıt rejimi, yol tarihi/profili ve matris ile hesaplanır. Süre farkı toplam plan süresi üzerinden. Temel sıfırda yüzdelik fark boştur.

## Phase 5 · bağlamsal asistan

`POST /assistant/ask` salt okunurdur, planı veya çalışmayı değiştirmez. İstek `{question, context:{run_id, delivery_id?, vehicle_id?}}`. Soru boşluk kırpıldıktan sonra 1–500 karakter. Fazla alan, biçimsiz kimlik ve boş soru 422. Bilinmeyen çalışma 404 `run_not_found`.

| Alan | Yanıt anlamı |
| --- | --- |
| `status` | `answered` veya `insufficient_source`. Çalışma tamamlanmadıysa ya da seçili kayıt çalışmanın sonucunda yoksa ikincisi. |
| `answer` | Türkçe metin, en çok 2000 karakter. Yalnız araç çıktılarındaki kayıtlı değerlere dayanır. Kayıtlı neden yoksa **Neden belirtilmedi**. |
| `provider` | `offline_mock`. Ücretli sağlayıcı sahibin onayı ve sunucu yapılandırması olmadan etkinleşmez. |
| `context` | Sunucunun sabitlediği `{run_id, run_revision, current_revision, stale, delivery_id, vehicle_id}`. Plan revizyonu çalışmadan farklıysa `stale: true`. |
| `tool_calls` | Çalıştırılan araçlar `{name, ok}`. Argüman ve çıktı yanıtta yer almaz. |
| `sources` | Uygulamanın ürettiği `{kind:"run"|"delivery"|"route", id, label}` bağlantıları. Sağlayıcı kaynak üretemez. |

Araç izin listesi: `get_run_summary(run_id)`, `get_delivery_exception(run_id, delivery_id)`, `get_route_timeline(run_id, vehicle_id)`. Giriş ve çıkış modelleri Pydantic `strict=True, extra="forbid"`. Araçlar yalnız sabitlenmiş çalışmayı ve sabitlenmiş kaydı okuyabilir, aksi `out_of_scope`. Çıktılarda ad, adres ve plaka yoktur. En çok 4 araç çağrısı ve 3 sağlayıcı turu, aşılırsa 502 `assistant_tool_limit`. Sağlayıcı hatası 502 `assistant_provider_failed`, sağlayıcı yapılandırılmamışsa 503 `assistant_unavailable`. `GEOROUTE_ASSISTANT_PROVIDER` varsayılanı `offline`.

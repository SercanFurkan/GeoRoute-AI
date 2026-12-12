import type { LineString } from "geojson";
import { number, request, type Depot } from "./planning-api";

export type RunAlgorithm = "sequential" | "nearest" | "cvrp" | "vrptw";
export type RunStatus = "queued" | "running" | "completed" | "failed";
export type ResultStatus = "complete" | "partial" | "infeasible" | "timeout" | "no_solution";
export type UnassignedReason = "capacity_exceeded" | "unreachable" | "time_window_infeasible" | "work_limit_exceeded" | "unknown";
export type RunObjective = "distance" | "duration";
export type SolutionQuality = "heuristic" | "feasible" | "proven_optimal" | "none";
export type OptimalityScope = "solved_model" | "solved_model_with_drop_penalties";
export type ComparisonReason = "run_not_completed" | "requested_scope_changed" | "assigned_scope_changed" |
  "service_date_changed" | "constraint_regime_changed" | "road_source_changed" | "matrix_changed" |
  "constraints_changed" | "metrics_unavailable";
export type CostSavingsReason = "fuel_assumptions_missing" | "fuel_assumptions_differ";

export interface RunConfig {
  algorithm: RunAlgorithm;
  service_date: string;
  time_limit_seconds: number;
  /** Absent on records created before Phase 3; the backend then used the distance objective. */
  objective?: RunObjective;
  fuel_l_per_100_km?: number | null;
  fuel_price_try_per_l?: number | null;
  /** `null`/absent means every vehicle of the revision. */
  vehicle_ids?: string[] | null;
}

export interface RunValidation {
  passed: boolean;
  checked: string[];
  violations: Record<string, number>;
}

export interface RunUtilization {
  load_units: number;
  vehicles_used: number;
  vehicles_available: number;
  used_capacity_units: number;
  fleet_capacity_units: number;
  load_ratio_fleet: number | null;
  load_ratio_used_vehicles: number | null;
}

export interface RunCostEstimate {
  kind: "estimate";
  measured: false;
  basis?: string;
  currency?: string;
  assumptions?: string[];
  fuel_l_per_100_km?: number;
  fuel_price_try_per_l?: number;
  total_fuel_litres: number | null;
  total_fuel_cost_try: number | null;
}

export interface RunSearch {
  engine?: string;
  time_limit_ms?: number | null;
  solution_limit?: number | null;
  first_solution_strategy?: string;
  local_search_metaheuristic?: string;
  lns_operators?: string;
  excluded_before_search?: string[];
}

export interface RunPlanFindings {
  fleet_capacity_units?: number;
  requested_demand_units?: number;
  aggregate_demand_exceeds_fleet_capacity?: boolean;
}

export interface CostSavings {
  kind: "estimate";
  measured: false;
  estimated_fuel_savings_litres: number | null;
  estimated_cost_savings_try: number | null;
  estimated_cost_savings_percent: number | null;
}

export interface RunStop {
  delivery_id: string;
  arrival_seconds: number;
  service_start_seconds: number;
  departure_seconds: number;
}

export interface RunRoute {
  vehicle_id: string;
  start_depot_id: string;
  end_depot_id: string;
  stops: RunStop[];
  distance_m: number;
  travel_seconds: number;
  service_seconds: number;
  waiting_seconds?: number;
  duration_seconds: number;
  departure_seconds?: number;
  return_seconds?: number;
  work_limit_seconds?: number;
  load_units: number;
  capacity_units: number;
  load_utilization?: number | null;
  work_utilization?: number | null;
  geometry: LineString | null;
  geometry_status?: "available" | "unavailable";
  fuel_litres: number | null;
  fuel_cost_try: number | null;
}

export interface RunResult {
  requested_ids: string[];
  assigned_ids: string[];
  unassigned: { delivery_id: string; reason: UnassignedReason }[];
  routes: RunRoute[];
  total_distance_m: number | null;
  total_travel_seconds: number | null;
  total_service_seconds: number | null;
  total_waiting_seconds?: number | null;
  total_duration_seconds: number | null;
  runtime_ms: number;
  time_limit_seconds?: number;
  status: ResultStatus;
  solver_status: string;
  algorithm?: RunAlgorithm;
  objective?: RunObjective;
  solution_quality?: SolutionQuality;
  /** Only present when `solution_quality` is `proven_optimal`. */
  optimality_scope?: OptimalityScope | null;
  validation?: RunValidation;
  utilization?: RunUtilization;
  cost_estimate?: RunCostEstimate | null;
  plan_findings?: RunPlanFindings;
  search?: RunSearch | null;
  requested_vehicle_ids?: string[];
  constraint_regime?: "capacity" | "time_windows";
  constraints_sha256?: string;
  matrix_summary?: { sha256: string; point_count: number; unreachable_cells: number };
  road_source?: {
    provider: string;
    profile: string;
    data_date: string;
    traffic: string;
    distance_unit: string;
    duration_unit: string;
    timezone: string;
  };
  locations?: {
    deliveries: readonly (Depot & { demand_units?: number })[];
    depots: readonly Depot[];
  };
}

export interface RunRecord {
  id: string;
  status: RunStatus;
  created_at: string;
  revision: number;
  request: RunConfig & { revision: number };
  data_date: string | null;
  result: RunResult | null;
  error: { code: string; message: string } | null;
}

export interface RunComparison {
  comparable: boolean;
  reason: ComparisonReason | null;
  baseline: RunRecord;
  candidate: RunRecord;
  distance_delta_m: number | null;
  distance_delta_percent: number | null;
  duration_delta_seconds: number | null;
  duration_delta_percent: number | null;
  added_assigned_ids: string[];
  removed_assigned_ids: string[];
  cost_savings?: CostSavings | null;
  cost_savings_reason?: CostSavingsReason | ComparisonReason | null;
}

export const algorithmNames: Record<RunAlgorithm, string> = {
  sequential: "Hızlı taslak",
  nearest: "En yakın durak",
  cvrp: "Yalnız yük sınırı",
  vrptw: "Akıllı plan",
};

export const algorithmDescriptions: Record<RunAlgorithm, string> = {
  sequential: "Teslimatları listedeki sırayla araçlara dağıtır, yolu kısaltmaya çalışmaz. Diğer yöntemleri kıyaslamak için başlangıç noktasıdır.",
  nearest: "Her araç bir sonraki durak olarak en yakın uygun teslimata gider. Anında sonuç verir ama en kısa yolu garanti etmez.",
  cvrp: "Araçların taşıyabileceği yükü dikkate alarak en kısa rotaları arar. Müşterilerin teslim saatlerini dikkate almaz.",
  vrptw: "Önerilen yöntem. Araç yükünü, müşterilerin teslim saatlerini ve sürücülerin çalışma süresini birlikte gözeterek en kısa rotaları arar.",
}

export const objectiveNames: Record<RunObjective, string> = {
  distance: "En kısa mesafe",
  duration: "En kısa seyahat süresi",
};

/** What the objective does for each method (see backend optimization.py: sequential never reads it). */
export const objectiveEffect: Record<RunAlgorithm, string> = {
  sequential: "Hızlı taslak liste sırasını izler, hedef uygulanmaz.",
  nearest: "Bir sonraki durak seçilen hedefe göre en yakın teslimat olur. Toplam hedef iyileştirilmez.",
  cvrp: "Çözücü seçilen hedefi azaltmaya çalışır. Süre hedefi her girdide seyahat süresini düşürmeyebilir.",
  vrptw: "Çözücü seçilen hedefi azaltmaya çalışır. Süre hedefi her girdide seyahat süresini düşürmeyebilir.",
};

export const solutionQualityNames: Record<SolutionQuality, string> = {
  heuristic: "Hızlı yöntem sonucu",
  feasible: "Kurallara uyan plan (en iyisi olduğu kanıtlanmadı)",
  proven_optimal: "En iyi plan (kanıtlandı)",
  none: "Çözüm yok",
};

export const optimalityScopeNames: Record<OptimalityScope, string> = {
  solved_model: "Kanıt çözülen model için geçerlidir, planın tamamı için değil.",
  solved_model_with_drop_penalties: "Kanıt, atanmayan teslimat cezalarını içeren çözülen model için geçerlidir. Bütün teslimatları atama iddiası içermez.",
};

export const costSavingsReasonNames: Record<string, string> = {
  fuel_assumptions_missing: "Çalışmalardan en az birinde yakıt varsayımı yok. Maliyet farkı hesaplanamadı.",
  fuel_assumptions_differ: "İki çalışmanın yakıt varsayımları farklı. Maliyet farkı gösterilmez.",
};

export const runStatusNames: Record<RunStatus, string> = {
  queued: "Sırada",
  running: "Hesaplanıyor",
  completed: "Tamamlandı",
  failed: "Başarısız",
};

export const resultStatusNames: Record<ResultStatus, string> = {
  complete: "Tüm teslimatlar atandı",
  partial: "Kısmi atama",
  infeasible: "Kısıtlara uygun çözüm bulunamadı",
  timeout: "Çözüm süresi doldu",
  no_solution: "Çözüm bulunamadı",
};

export const unassignedReasonNames: Record<UnassignedReason, string> = {
  capacity_exceeded: "Uygun araç kapasitesi yok",
  unreachable: "Yol ağından ulaşılamıyor",
  time_window_infeasible: "Teslimat zaman aralığına yetişilemiyor",
  work_limit_exceeded: "Araç çalışma süresi sınırı aşılıyor",
  unknown: "Neden belirtilmedi",
};

export const comparisonReasonNames: Record<ComparisonReason, string> = {
  run_not_completed: "İki çalışmanın da tamamlanması gerekiyor.",
  requested_scope_changed: "Talep edilen teslimatlar farklı.",
  assigned_scope_changed: "Atanan teslimatlar farklı.",
  service_date_changed: "Hizmet günleri farklı.",
  constraint_regime_changed: "Uygulanan kısıt türleri farklı.",
  road_source_changed: "Yol ağı kaynakları farklı.",
  matrix_changed: "Yol maliyeti matrisleri farklı.",
  constraints_changed: "Planlama kısıtları farklı.",
  metrics_unavailable: "Toplam mesafe veya süre verisi eksik.",
};

export const runErrorNames: Record<string, string> = {
  revision_conflict: "Plan değişti. Güncel verileri açın.",
  idempotency_conflict: "Bu işlem anahtarı farklı bir çalışma için kullanıldı.",
  empty_scope: "Çalışma için teslimat, araç ve depo gerekli.",
  scope_limit: "Çalışma yol konumu sınırını aşıyor.",
  run_queue_full: "Çalışma kuyruğu dolu. Daha sonra yeniden deneyin.",
  run_not_found: "Çalışma bulunamadı.",
  routing_unavailable: "Yol ağı sağlayıcısı kullanılamıyor.",
  road_source_changed: "Yol ağı değişti. Yeni bir çalışma başlatın.",
  run_failed: "Çalışma tamamlanamadı.",
  solution_invalid: "Üretilen çözüm bağımsız kısıt denetiminden geçmedi ve yayımlanmadı.",
  solver_failed: "Çözücü bu planı çalıştıramadı.",
  unknown_vehicle_ids: "Seçilen araçlardan bazıları planda yok.",
};

/** The next step offered with a failed run, by error code. */
export const runErrorActions: Record<string, { retry: boolean; settings: boolean; hint: string }> = {
  routing_unavailable: { retry: true, settings: false, hint: "Yol ağı sağlayıcısı yanıt verince yeniden deneyin. Önceki sonuç aşağıda görünür." },
  run_queue_full: { retry: true, settings: false, hint: "Kuyruk boşalınca yeniden deneyin." },
  solver_failed: { retry: true, settings: true, hint: "Aynı girdi aynı sonucu verebilir. Yöntemi, hedefi veya araç seçimini değiştirmeyi deneyin." },
  solution_invalid: { retry: true, settings: true, hint: "Sonuç yayımlanmadı. Yöntemi veya araç seçimini değiştirerek yeniden deneyin." },
  unknown_vehicle_ids: { retry: false, settings: true, hint: "Araç seçimini güncelleyin." },
  empty_scope: { retry: false, settings: true, hint: "Teslimat, araç ve depo ekleyin veya araç seçimini kontrol edin." },
  scope_limit: { retry: false, settings: true, hint: "Araç seçimini daraltın." },
  revision_conflict: { retry: true, settings: false, hint: "Güncel plan verisiyle yeniden başlatın." },
  road_source_changed: { retry: true, settings: false, hint: "Yeni bir çalışma başlatın." },
  run_failed: { retry: true, settings: false, hint: "Yeniden deneyin." },
};

export function describeRunError(error: { code: string; message: string } | null | undefined) {
  if (!error) return "";
  const base = runErrorNames[error.code];
  return base && error.message && !base.includes(error.message) ? `${base} ${error.message}` : base ?? error.message;
}

export function formatRuntime(milliseconds: number | null | undefined) {
  if (milliseconds == null) return "Veri yok";
  if (milliseconds >= 1_000) return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(milliseconds / 1_000)} sn`;
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: milliseconds < 10 ? 2 : 0 }).format(milliseconds)} ms`;
}

const percentRatio = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });
export function formatRatio(ratio: number | null | undefined) {
  return ratio == null || !Number.isFinite(ratio) ? "Veri yok" : percentRatio.format(ratio);
}

const moneyNumber = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Currency is always shown as "985,79 TL": the amounts are TRY estimates, so the unit stays the same everywhere. */
export const tryFormat = { format: (value: number) => `${moneyNumber.format(value)} TL` };

const litreNumber = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** One litre format everywhere: one decimal, tr-TR separator. */
export function formatLitres(value: number | null | undefined) {
  return value == null ? "Veri yok" : `${litreNumber.format(value)} L`;
}

/** Plain-language solver outcome. The raw solver code stays available as a secondary hint (title / detail). */
export const solverStatusNames: Record<string, string> = {
  ROUTING_SUCCESS: "Çözüm bulundu",
  ROUTING_OPTIMAL: "Çözüm bulundu, en iyisi olduğu kanıtlandı",
  ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED: "Çözüm bulundu, arama süre sınırında durdu",
  ROUTING_FAIL: "Çözüm bulunamadı",
  ROUTING_FAIL_TIMEOUT: "Süre doldu, çözüm bulunamadı",
  ROUTING_INFEASIBLE: "Kısıtlara uygun çözüm yok",
  ROUTING_INVALID: "Çözücü girdiyi geçersiz buldu",
  ROUTING_NOT_SOLVED: "Çözücü çalıştırılmadı",
  HEURISTIC_COMPLETE: "Hızlı yöntem tüm teslimatları yerleştirdi",
  HEURISTIC_PARTIAL: "Hızlı yöntem bazı teslimatları yerleştiremedi",
};

export function solverStatusName(status: string | null | undefined) {
  return status ? solverStatusNames[status] ?? "Çözücü durumu tanınmıyor" : "Veri yok";
}

const profileNames: Record<string, string> = { driving: "sürüş", car: "sürüş", foot: "yürüyüş", bike: "bisiklet" };

/** Road-network provider as a person reads it, for example "Yerel yol ağı (OSRM, sürüş)". */
export function roadSourceName(source: { provider: string; profile: string } | null | undefined) {
  if (!source) return null;
  const provider = source.provider.toLowerCase() === "osrm" ? "Yerel yol ağı (OSRM" : `Yol ağı (${source.provider}`;
  return `${provider}, ${profileNames[source.profile.toLowerCase()] ?? source.profile})`;
}

export function routeLoadUtilization(route: RunRoute) {
  return route.load_utilization ?? (route.capacity_units > 0 ? route.load_units / route.capacity_units : null);
}

export function routeWorkUtilization(route: RunRoute) {
  return route.work_utilization ?? (route.work_limit_seconds ? route.duration_seconds / route.work_limit_seconds : null);
}

/** Mean load utilisation over the used routes, from route data so it works for older results too. */
export function meanLoadUtilization(result: RunResult | null | undefined) {
  const values = (result?.routes ?? []).map(routeLoadUtilization).filter((value): value is number => value != null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

/** The newest completed run per algorithm for one plan revision and service day. */
export function latestRunPerAlgorithm(runs: readonly RunRecord[], revision: number, serviceDate: string) {
  const latest: Partial<Record<RunAlgorithm, RunRecord>> = {};
  const candidates = runs
    .filter((record) => record.status === "completed" && record.result && record.revision === revision &&
      record.request.service_date === serviceDate)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  for (const record of candidates) latest[record.request.algorithm] ??= record;
  return latest;
}

const routeColors = ["#1765A5", "#A74418", "#247044", "#744395", "#A03258", "#745B11"];

export function routeColor(index: number) {
  return routeColors[index % routeColors.length];
}

/**
 * Line pattern per route slot, in line widths (empty = solid). Colour is never the only route encoding:
 * the map line, the route list sample and the inspector use the same pattern, next to the route chip.
 */
// Solid lines for every route (owner feedback 12.12): colour plus the R1… chips and numbered stops identify a route.
const routeDashes: readonly (readonly number[])[] = [[], [], [], [], [], []];
export const routeSlotCount = routeDashes.length;

export function routeDash(index: number) {
  return routeDashes[index % routeDashes.length];
}

export function routeName(index: number) {
  return `Rota ${String(index + 1).padStart(2, "0")}`;
}

export function formatDistance(metres: number | null | undefined) {
  if (metres == null) return "Veri yok";
  return metres < 1_000 ? `${number.format(metres)} m` : `${number.format(metres / 1_000)} km`;
}

export function formatDuration(seconds: number | null | undefined) {
  if (seconds == null) return "Veri yok";
  // Operational durations are shown to the minute; seconds only appear below one minute.
  if (seconds > 0 && seconds < 60) return `${Math.round(seconds)} sn`;
  const total = Math.round(seconds / 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours) return minutes ? `${hours} sa ${minutes} dk` : `${hours} sa`;
  return `${minutes} dk`;
}

export async function getRunComparison(candidateId: string, baselineId: string, signal?: AbortSignal) {
  const parameters = new URLSearchParams({ baseline_id: baselineId });
  return request<RunComparison>(`/runs/${encodeURIComponent(candidateId)}/comparison?${parameters}`, { signal });
}

export function dateLabel(value: string) {
  return value.split("-").reverse().join(".");
}

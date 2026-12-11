import type { LineString } from "geojson";
import { number, request, type Depot } from "./planning-api";

export type RunAlgorithm = "sequential" | "nearest" | "cvrp" | "vrptw";
export type RunStatus = "queued" | "running" | "completed" | "failed";
export type ResultStatus = "complete" | "partial" | "infeasible" | "timeout" | "no_solution";
export type UnassignedReason = "capacity_exceeded" | "unreachable" | "time_window_infeasible" | "work_limit_exceeded" | "unknown";
export type ComparisonReason = "run_not_completed" | "requested_scope_changed" | "assigned_scope_changed" |
  "service_date_changed" | "constraint_regime_changed" | "road_source_changed" | "matrix_changed" |
  "constraints_changed" | "metrics_unavailable";

export interface RunConfig {
  algorithm: RunAlgorithm;
  service_date: string;
  time_limit_seconds: number;
  fuel_l_per_100_km?: number | null;
  fuel_price_try_per_l?: number | null;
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
  duration_seconds: number;
  load_units: number;
  capacity_units: number;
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
  total_duration_seconds: number | null;
  runtime_ms: number;
  status: ResultStatus;
  solver_status: string;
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
}

export const algorithmNames: Record<RunAlgorithm, string> = {
  sequential: "Sıralı",
  nearest: "En yakın komşu",
  cvrp: "Kapasite kısıtlı (CVRP)",
  vrptw: "Zaman aralıklı (CVRPTW)",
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
};

const routeColors = ["#1765A5", "#A74418", "#247044", "#744395", "#A03258", "#745B11"];

export function routeColor(index: number) {
  return routeColors[index % routeColors.length];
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
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  if (hours) return `${hours} sa ${minutes} dk`;
  if (minutes) return remainder ? `${minutes} dk ${remainder} sn` : `${minutes} dk`;
  return seconds === 0 ? "0 dk" : `${remainder} sn`;
}

export async function getRunComparison(candidateId: string, baselineId: string, signal?: AbortSignal) {
  const parameters = new URLSearchParams({ baseline_id: baselineId });
  return request<RunComparison>(`/runs/${encodeURIComponent(candidateId)}/comparison?${parameters}`, { signal });
}

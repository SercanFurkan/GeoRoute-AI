import type { RunAlgorithm, SolutionQuality } from "./runs-api";

/**
 * Recorded Phase 3 measurement, copied by hand from docs/evidence/phase-3/benchmark.json
 * (captured_at 2026-12-11T18:37:37Z, code 7147672 + uncommitted changes). It is read-only reference data,
 * never fetched and never mixed with live runs. Report: docs/evidence/phase-3/BENCHMARK.md.
 * Regenerate this file from the JSON when the benchmark is re-run.
 */
export const benchmarkSource = {
  file: "docs/evidence/phase-3/benchmark.json",
  capturedAt: "11.12.2026",
  roadSource: "Yerel OSRM, Ankara OSM kesiti 16.02.2024, trafik yok",
  hardware: "Apple M2, 8 mantıksal çekirdek, 8 GiB, macOS arm64",
  solver: "OR-Tools 9.15.6755, PATH_CHEAPEST_ARC + GREEDY_DESCENT, LNS kapalı, çözüm limiti 1000, amaç mesafe",
  dataset: "Sentetik Ankara verisi, tek tohum 20261211, hizmet günü 14.12.2026",
  fuel: "12 L/100 km, 45 TL/L (gösterim varsayımı, ölçülmüş veya piyasa değeri değil)",
  repeats: "Yöntem başına 1 ısınma ve 3 ölçüm, çalışma süresi medyan",
} as const;

export interface BenchmarkRow {
  deliveries: number;
  vehicles: number;
  timeLimitSeconds: number;
  algorithm: RunAlgorithm;
  regime: "time_windows" | "capacity";
  status: "complete" | "partial";
  assigned: number;
  unassigned: number;
  distanceM: number;
  travelSeconds: number;
  planSeconds: number;
  runtimeMs: number;
  vehiclesUsed: number;
  loadRatio: number;
  fuelCostTry: number;
  quality: SolutionQuality;
  violations: number;
}

export const benchmarkRows: readonly BenchmarkRow[] = [
  { deliveries: 10, vehicles: 1, timeLimitSeconds: 1, algorithm: "sequential", regime: "time_windows", status: "complete",
    assigned: 10, unassigned: 0, distanceM: 85058, travelSeconds: 6209, planSeconds: 14074,
    runtimeMs: 0.075, vehiclesUsed: 1, loadRatio: 0.3833, fuelCostTry: 459.31, quality: "heuristic", violations: 0 },
  { deliveries: 10, vehicles: 1, timeLimitSeconds: 1, algorithm: "nearest", regime: "time_windows", status: "complete",
    assigned: 10, unassigned: 0, distanceM: 73938, travelSeconds: 5378, planSeconds: 13857,
    runtimeMs: 0.081, vehiclesUsed: 1, loadRatio: 0.3833, fuelCostTry: 399.27, quality: "heuristic", violations: 0 },
  { deliveries: 10, vehicles: 1, timeLimitSeconds: 1, algorithm: "cvrp", regime: "capacity", status: "complete",
    assigned: 10, unassigned: 0, distanceM: 68615, travelSeconds: 5151, planSeconds: 8751,
    runtimeMs: 2.374, vehiclesUsed: 1, loadRatio: 0.3833, fuelCostTry: 370.52, quality: "feasible", violations: 0 },
  { deliveries: 10, vehicles: 1, timeLimitSeconds: 1, algorithm: "vrptw", regime: "time_windows", status: "complete",
    assigned: 10, unassigned: 0, distanceM: 68615, travelSeconds: 5151, planSeconds: 13455,
    runtimeMs: 1.919, vehiclesUsed: 1, loadRatio: 0.3833, fuelCostTry: 370.52, quality: "feasible", violations: 0 },
  { deliveries: 50, vehicles: 3, timeLimitSeconds: 3, algorithm: "sequential", regime: "time_windows", status: "partial",
    assigned: 48, unassigned: 2, distanceM: 167379, travelSeconds: 13078, planSeconds: 40235,
    runtimeMs: 0.767, vehiclesUsed: 3, loadRatio: 0.6917, fuelCostTry: 903.85, quality: "heuristic", violations: 0 },
  { deliveries: 50, vehicles: 3, timeLimitSeconds: 3, algorithm: "nearest", regime: "time_windows", status: "partial",
    assigned: 48, unassigned: 2, distanceM: 151380, travelSeconds: 11840, planSeconds: 43095,
    runtimeMs: 0.913, vehiclesUsed: 3, loadRatio: 0.6917, fuelCostTry: 817.45, quality: "heuristic", violations: 0 },
  { deliveries: 50, vehicles: 3, timeLimitSeconds: 3, algorithm: "cvrp", regime: "capacity", status: "partial",
    assigned: 48, unassigned: 2, distanceM: 109648, travelSeconds: 9005, planSeconds: 27005,
    runtimeMs: 34.183, vehiclesUsed: 3, loadRatio: 0.6917, fuelCostTry: 592.1, quality: "feasible", violations: 0 },
  { deliveries: 50, vehicles: 3, timeLimitSeconds: 3, algorithm: "vrptw", regime: "time_windows", status: "partial",
    assigned: 48, unassigned: 2, distanceM: 109648, travelSeconds: 9005, planSeconds: 35968,
    runtimeMs: 32.764, vehiclesUsed: 3, loadRatio: 0.6917, fuelCostTry: 592.1, quality: "feasible", violations: 0 },
  { deliveries: 100, vehicles: 5, timeLimitSeconds: 10, algorithm: "sequential", regime: "time_windows", status: "partial",
    assigned: 95, unassigned: 5, distanceM: 286234, travelSeconds: 24792, planSeconds: 73373,
    runtimeMs: 2.294, vehiclesUsed: 4, loadRatio: 0.9896, fuelCostTry: 1545.66, quality: "heuristic", violations: 0 },
  { deliveries: 100, vehicles: 5, timeLimitSeconds: 10, algorithm: "nearest", regime: "time_windows", status: "partial",
    assigned: 95, unassigned: 5, distanceM: 201605, travelSeconds: 16206, planSeconds: 66083,
    runtimeMs: 2.975, vehiclesUsed: 4, loadRatio: 0.9896, fuelCostTry: 1088.67, quality: "heuristic", violations: 0 },
  { deliveries: 100, vehicles: 5, timeLimitSeconds: 10, algorithm: "cvrp", regime: "capacity", status: "partial",
    assigned: 95, unassigned: 5, distanceM: 182554, travelSeconds: 15262, planSeconds: 48142,
    runtimeMs: 79.564, vehiclesUsed: 4, loadRatio: 0.9896, fuelCostTry: 985.79, quality: "feasible", violations: 0 },
  { deliveries: 100, vehicles: 5, timeLimitSeconds: 10, algorithm: "vrptw", regime: "time_windows", status: "partial",
    assigned: 95, unassigned: 5, distanceM: 182554, travelSeconds: 15262, planSeconds: 62389,
    runtimeMs: 80.621, vehiclesUsed: 4, loadRatio: 0.9896, fuelCostTry: 985.79, quality: "feasible", violations: 0 },
  { deliveries: 500, vehicles: 25, timeLimitSeconds: 30, algorithm: "sequential", regime: "time_windows", status: "partial",
    assigned: 474, unassigned: 26, distanceM: 1230904, travelSeconds: 108040, planSeconds: 351047,
    runtimeMs: 58.984, vehiclesUsed: 21, loadRatio: 0.9556, fuelCostTry: 6646.88, quality: "heuristic", violations: 0 },
  { deliveries: 500, vehicles: 25, timeLimitSeconds: 30, algorithm: "nearest", regime: "time_windows", status: "partial",
    assigned: 474, unassigned: 26, distanceM: 651537, travelSeconds: 50461, planSeconds: 297330,
    runtimeMs: 83.664, vehiclesUsed: 21, loadRatio: 0.9556, fuelCostTry: 3518.3, quality: "heuristic", violations: 0 },
  { deliveries: 500, vehicles: 25, timeLimitSeconds: 30, algorithm: "cvrp", regime: "capacity", status: "partial",
    assigned: 474, unassigned: 26, distanceM: 573121, travelSeconds: 45099, planSeconds: 211539,
    runtimeMs: 3601.199, vehiclesUsed: 21, loadRatio: 0.9556, fuelCostTry: 3094.85, quality: "feasible", violations: 0 },
  { deliveries: 500, vehicles: 25, timeLimitSeconds: 30, algorithm: "vrptw", regime: "time_windows", status: "partial",
    assigned: 474, unassigned: 26, distanceM: 573121, travelSeconds: 45099, planSeconds: 296341,
    runtimeMs: 3116.94, vehiclesUsed: 21, loadRatio: 0.9556, fuelCostTry: 3094.85, quality: "feasible", violations: 0 },
];

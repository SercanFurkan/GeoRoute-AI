export type Source = "manual" | "import" | "synthetic";
export type ResourceKind = "deliveries" | "depots" | "vehicles";
export type Resource = { id: string; name: string; source: Source };
export type Depot = Resource & { longitude: number; latitude: number };
export type Delivery = Depot & {
  demand_units: number;
  service_seconds: number;
  window_start_seconds: number;
  window_end_seconds: number;
};
export type Vehicle = Resource & {
  start_depot_id: string;
  end_depot_id: string;
  capacity_units: number;
  shift_start_seconds: number;
  shift_end_seconds: number;
  max_work_seconds: number;
};
export type Workspace = { revision: number; deliveries: Delivery[]; depots: Depot[]; vehicles: Vehicle[] };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) {
    super(message);
    this.name = "ApiError";
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/v1${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    const validation = Array.isArray(detail) && detail.length ? detail[0] : null;
    const message = typeof detail?.message === "string" ? detail.message :
      validation ? `Alanı kontrol edin: ${validation.loc?.at(-1) ?? "girdi"}.` :
      `İşlem tamamlanamadı (HTTP ${response.status}).`;
    throw new ApiError(message, response.status, detail?.code ?? null);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const sourceName: Record<Source, string> = {
  manual: "Elle eklendi", import: "İçe aktarıldı", synthetic: "Örnek veri",
};

export function clock(value: number): string {
  return `${String(Math.floor(value / 3600)).padStart(2, "0")}:${String(Math.floor(value / 60) % 60).padStart(2, "0")}`;
}

export const number = Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

const coordinateNumber = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 5, maximumFractionDigits: 5 });
/** Every coordinate is shown latitude first with the tr-TR decimal comma: "39,93123 K · 32,85123 D". */
export function coordinateParts(latitude: number, longitude: number) {
  return [`${coordinateNumber.format(latitude)} K`, `${coordinateNumber.format(longitude)} D`] as const;
}
export function formatCoordinates(latitude: number, longitude: number) {
  return coordinateParts(latitude, longitude).join(" · ");
}

/** A coordinate or minute value as it is typed in forms: decimal comma, no grouping. */
export function decimalText(value: number) {
  return String(value).replace(".", ",");
}

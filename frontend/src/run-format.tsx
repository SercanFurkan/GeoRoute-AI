import type { ReactNode } from "react";
import { routeColor, routeDash } from "./runs-api";

const metricFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
const percentFormat = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 2 });

export function raw(value: number | null | undefined, unit = "") {
  return value == null ? "Veri yok" : `${metricFormat.format(value)}${unit ? ` ${unit}` : ""}`;
}

export type Delta = { value: number | null | undefined; percent?: number | null; format: (value: number) => string };

export function signed(value: number, format: (value: number) => string) {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${format(Math.abs(value))}`;
}

/** Candidate minus baseline, with an optional percentage; null when the value is missing. */
export function delta({ value, percent, format }: Delta): ReactNode {
  if (value == null) return null;
  return <>{signed(value, format)}{percent != null && (
    <> <span className="run-delta-percent">({signed(percent, (magnitude) => percentFormat.format(magnitude / 100))})</span></>
  )}</>;
}

export function countDelta(candidate: number | undefined, baseline: number | undefined): Delta {
  return { value: candidate == null || baseline == null ? null : candidate - baseline, format: (value) => `${metricFormat.format(value)} teslimat` };
}

export function measureDelta(candidate: number | null | undefined, baseline: number | null | undefined, format: (value: number) => string): Delta {
  if (candidate == null || baseline == null) return { value: null, format };
  const value = candidate - baseline;
  return { value, percent: baseline === 0 ? null : value / baseline * 100, format };
}

/** Route line sample: the slot's colour and dash pattern, as drawn on the map. Decorative, the route name is always next to it. */
export function RouteSwatch({ index }: { index: number }) {
  const dash = routeDash(index);
  return (
    <svg className="route-swatch" viewBox="0 0 28 6" width="28" height="6" aria-hidden="true" focusable="false">
      <line x1="0" y1="3" x2="28" y2="3" stroke={routeColor(index)} strokeWidth="3"
        strokeDasharray={dash.length ? dash.map((part) => part * 3).join(" ") : undefined} strokeLinecap={dash.length ? "butt" : "round"} />
    </svg>
  );
}

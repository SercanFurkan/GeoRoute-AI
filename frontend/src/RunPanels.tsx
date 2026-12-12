import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ApiError, clock, type Delivery, type Depot } from "./planning-api";
import { appliedObjective, qualityLabel } from "./RunSummary";
import { RouteSwatch, countDelta, delta, measureDelta, raw, type Delta } from "./run-format";
import {
  algorithmNames,
  comparisonReasonNames,
  costSavingsReasonNames,
  dateLabel,
  formatDistance,
  formatDuration,
  formatLitres,
  formatRatio,
  getRunComparison,
  routeLoadUtilization,
  routeName,
  roadSourceName,
  routeWorkUtilization,
  tryFormat,
  type RunComparison,
  type RunRecord,
  type RunRoute,
} from "./runs-api";
import "./runs.css";

export { RunConfigDialog } from "./RunConfigDialog";

const runTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

function runTitle(run: RunRecord) {
  return `${algorithmNames[run.request.algorithm]} · Revizyon ${run.revision} · ${runTimeFormat.format(new Date(run.created_at))}`;
}

type MetricRow = {
  label: string;
  measure: (run: RunRecord) => ReactNode;
  delta?: Delta;
  /** Rows without a numeric difference (text values) leave the difference cell empty. */
  plain?: boolean;
  /** Replaces the generic difference cell. */
  diff?: ReactNode;
};

function costDifference(comparison: RunComparison | undefined): ReactNode {
  if (!comparison?.comparable) return undefined;
  const savings = comparison.cost_savings;
  if (savings?.estimated_cost_savings_try != null) {
    // The API reports savings as baseline minus candidate; the table shows candidate minus baseline.
    return <>{delta({ value: -savings.estimated_cost_savings_try,
      percent: savings.estimated_cost_savings_percent == null ? null : -savings.estimated_cost_savings_percent,
      format: (value) => tryFormat.format(value) })} <span className="run-estimate-tag">Tahmini</span></>;
  }
  const reason = comparison.cost_savings_reason;
  return <span className="run-cell-note">{(reason && (costSavingsReasonNames[reason] ?? comparisonReasonNames[reason as keyof typeof comparisonReasonNames])) ||
    "Maliyet farkı hesaplanamadı."}</span>;
}

function ComparisonValues({ baseline, candidate, comparison }: {
  baseline: RunRecord;
  candidate: RunRecord;
  comparison?: RunComparison;
}) {
  const baseResult = baseline.result;
  const candidateResult = candidate.result;
  const comparable = comparison?.comparable === true;
  const pending = comparison === undefined;
  const cost = (run: RunRecord) => {
    const value = run.result?.cost_estimate?.total_fuel_cost_try;
    return value == null ? "Girilmedi" : <>{tryFormat.format(value)} <span className="run-estimate-tag">Tahmini</span></>;
  };
  const rows: MetricRow[] = [
    { label: "Çözüm niteliği", measure: ({ result }) => qualityLabel(result) ?? "Veri yok", plain: true },
    { label: "Hedef", measure: (run) => run.result ? appliedObjective(run.result, run) : "Veri yok", plain: true },
    { label: "Talep edilen", measure: ({ result }) => raw(result?.requested_ids.length),
      delta: countDelta(candidateResult?.requested_ids.length, baseResult?.requested_ids.length) },
    { label: "Atanan", measure: ({ result }) => raw(result?.assigned_ids.length),
      delta: countDelta(candidateResult?.assigned_ids.length, baseResult?.assigned_ids.length) },
    { label: "Atanamayan", measure: ({ result }) => raw(result?.unassigned.length),
      delta: countDelta(candidateResult?.unassigned.length, baseResult?.unassigned.length) },
    { label: "Plan mesafesi", measure: ({ result }) => formatDistance(result?.total_distance_m),
      delta: comparable ? { value: comparison.distance_delta_m, percent: comparison.distance_delta_percent, format: formatDistance } : undefined },
    { label: "Toplam plan süresi", measure: ({ result }) => formatDuration(result?.total_duration_seconds),
      delta: comparable ? { value: comparison.duration_delta_seconds, percent: comparison.duration_delta_percent, format: formatDuration } : undefined },
    { label: "Sürüş süresi", measure: ({ result }) => formatDuration(result?.total_travel_seconds),
      delta: comparable ? measureDelta(candidateResult?.total_travel_seconds, baseResult?.total_travel_seconds, formatDuration) : undefined },
    { label: "Hizmet süresi", measure: ({ result }) => formatDuration(result?.total_service_seconds),
      delta: comparable ? measureDelta(candidateResult?.total_service_seconds, baseResult?.total_service_seconds, formatDuration) : undefined },
    { label: "Bekleme süresi", measure: ({ result }) => formatDuration(result?.total_waiting_seconds),
      delta: comparable && baseResult?.total_waiting_seconds != null && candidateResult?.total_waiting_seconds != null ?
        measureDelta(candidateResult.total_waiting_seconds, baseResult.total_waiting_seconds, formatDuration) : undefined },
    { label: "Yakıt maliyeti", measure: cost, diff: costDifference(comparison) },
  ];
  const missing = pending ? "Fark yükleniyor." :
    !comparable ? (comparison.reason && comparisonReasonNames[comparison.reason]) || "Eşdeğerlik doğrulanamadı." : "Ölçü verisi eksik.";

  return (
    <table className="run-comparison-table">
      <caption className="sr-only">İki çalışmanın plan ölçüleri</caption>
      <thead><tr><th scope="col">Ölçü</th><th scope="col">Temel</th><th scope="col">Aday</th><th scope="col">Fark</th></tr></thead>
      <tbody>
        {rows.map((row) => {
          const difference = row.diff ?? (row.delta && delta(row.delta));
          return <tr key={row.label}>
            <th scope="row">{row.label}</th><td>{row.measure(baseline)}</td><td>{row.measure(candidate)}</td>
            <td>{row.plain ? null : difference ?? <span title={missing}>—<span className="sr-only"> Fark gösterilemiyor. {missing}</span></span>}</td>
          </tr>;
        })}
      </tbody>
    </table>
  );
}

function RunIdentity({ label, run, detailed = false }: { label: string; run: RunRecord; detailed?: boolean }) {
  const source = run.result?.road_source;
  return (
    <div className="run-identity">
      <h3>{label}</h3>
      <p>{algorithmNames[run.request.algorithm]} · Revizyon {run.revision}</p>
      <p>Hizmet günü {dateLabel(run.request.service_date)}</p>
      {detailed && <>
        <p>Yol ağı {source ? `${roadSourceName(source)} · ${dateLabel(source.data_date)}` : run.data_date ? dateLabel(run.data_date) : "Veri yok"}</p>
        <p>{source?.traffic === "none" ? "Trafik kullanılmadı" : "Trafik yöntemi belirtilmedi"}</p>
        <p className="run-id">{run.id}</p>
      </>}
    </div>
  );
}

/** "İki çalışma" tab of the comparison dialog: one candidate against a chosen baseline from the plan's completed runs. */
export function RunPairComparison({ runs, candidate, onPreview }: {
  runs: readonly RunRecord[];
  candidate: RunRecord | null;
  onPreview: (run: RunRecord) => void;
}) {
  const baselineLabelId = useId();
  const baselines = runs.filter((run) => run.id !== candidate?.id && run.status === "completed");
  const [baselineId, setBaselineId] = useState<string>();
  const baseline = baselines.find((run) => run.id === baselineId) ?? baselines[0];
  const baselineKey = baseline?.id;
  const candidateId = candidate?.id;
  const [retry, setRetry] = useState(0);
  const pair = `${candidate?.id ?? ""}/${baselineKey ?? ""}/${retry}`;
  const [response, setResponse] = useState<{ pair: string; data?: RunComparison; error?: string }>();
  const [previewId, setPreviewId] = useState<string>();
  const activeResponse = response?.pair === pair ? response : undefined;
  const comparison = activeResponse?.data;
  const baselineRun = comparison?.baseline ?? baseline;
  const candidateRun = comparison?.candidate ?? candidate ?? undefined;

  useEffect(() => {
    if (!baselineKey || !candidateId) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    void getRunComparison(candidateId, baselineKey, signal).then(
      (data) => { if (!controller.signal.aborted) setResponse({ pair, data }); },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResponse({
            pair,
            error: error instanceof ApiError ? error.message : "Karşılaştırma yüklenemedi.",
          });
        }
      },
    );
    return () => controller.abort();
  }, [baselineKey, candidateId, pair]);

  function preview(run: RunRecord) {
    setPreviewId(run.id);
    onPreview(run);
  }

  return (
    <div className="run-pair-body">
      {/* Live regions stay mounted so later text changes are announced. */}
      <p role="status" className="run-live-region">{baselineRun && !activeResponse ? "Karşılaştırma yükleniyor…" : null}</p>
      <div className="run-comparison-error">
        <p role="alert" className="planning-dialog__error run-live-region">{activeResponse?.error ?? null}</p>
        {activeResponse?.error && <button type="button" onClick={() => setRetry((previous) => previous + 1)}>Yeniden dene</button>}
      </div>
      {baselineRun && candidateRun ? (
        <>
          <div className="planning-dialog__field">
            <label htmlFor={baselineLabelId}>Temel çalışma</label>
            <select id={baselineLabelId} value={baselineRun.id} onChange={(event) => setBaselineId(event.currentTarget.value)}>
              {baselines.map((run) => <option value={run.id} key={run.id}>{runTitle(run)}</option>)}
            </select>
          </div>
          <div className="run-identity-grid">
            <RunIdentity label="Temel" run={baselineRun} />
            <RunIdentity label="Aday" run={candidateRun} />
          </div>
          <p className="planning-dialog__hint">Hizmet günü Europe/Istanbul saat dilimindedir.</p>
          {comparison && !comparison.comparable && <p className="planning-dialog__note">
            Ölçü farkı gösterilemiyor. {(comparison.reason && comparisonReasonNames[comparison.reason]) || "Eşdeğerlik doğrulanamadı."}
          </p>}
          <ComparisonValues baseline={baselineRun} candidate={candidateRun} comparison={comparison} />
          {comparison?.comparable && <p className="planning-dialog__hint">
            Fark, aday ölçüden temel ölçü çıkarılarak gösterilir.
            {(comparison.distance_delta_percent == null || comparison.duration_delta_percent == null) && " Temel ölçü sıfır olduğunda yüzdelik fark gösterilmez."}
            {" "}Maliyet farkı tahmindir: ölçülmüş tüketime değil, planlanan yol mesafesine ve aynı yakıt varsayımına dayanır.
          </p>}
          {comparison && (
            <dl className="run-assignment-changes">
              <dt>Atamaya eklenen teslimatlar</dt>
              <dd>{comparison.added_assigned_ids.length ? comparison.added_assigned_ids.join(", ") : "Yok"}</dd>
              <dt>Atamadan çıkarılan teslimatlar</dt>
              <dd>{comparison.removed_assigned_ids.length ? comparison.removed_assigned_ids.join(", ") : "Yok"}</dd>
            </dl>
          )}
          <details className="run-metadata">
            <summary>Çalışma künyesi</summary>
            <div className="run-identity-grid">
              <RunIdentity label="Temel" run={baselineRun} detailed />
              <RunIdentity label="Aday" run={candidateRun} detailed />
            </div>
          </details>
          <div className="run-preview-actions" role="group" aria-label="Harita görünümü">
            <button type="button" aria-pressed={previewId === baselineRun.id} onClick={() => preview(baselineRun)}>Temeli haritada göster</button>
            <button type="button" aria-pressed={previewId === candidateRun.id} onClick={() => preview(candidateRun)}>Adayı haritada göster</button>
          </div>
        </>
      ) : <p className="planning-dialog__note">Bu sekme iki tamamlanmış çalışmayı karşılaştırır. Seçili çalışmadan başka bir tamamlanmış çalışma gerekiyor.</p>}
    </div>
  );
}

/** Every time shown in the route inspector and comparison uses HH:MM (seconds are truncated). */
const stopTime = clock;

function Meter({ ratio }: { ratio: number | null }) {
  if (ratio == null) return null;
  return <span className="run-meter" aria-hidden="true"><i style={{ width: `${Math.min(Math.max(ratio, 0), 1) * 100}%` }} /></span>;
}

export function RouteInspector({ route, index, deliveries, depots = [], dataDate, assistant, highlightStopId, onStop, onFit, close }: {
  route: RunRoute;
  index: number;
  deliveries: readonly Pick<Delivery, "id" | "name" | "source">[];
  depots?: readonly Pick<Depot, "id" | "name">[];
  dataDate?: string | null;
  /** Assistant button and inline panel, supplied by the workspace. */
  assistant?: ReactNode;
  /** Stop that opened this inspector ("Rotada göster"): marked, scrolled into view and focused. */
  highlightStopId?: string | null;
  onStop: (deliveryId: string) => void;
  /** Fits the map to this route. */
  onFit?: () => void;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const hintId = useId();
  const desktop = () => window.matchMedia("(width >= 64rem)").matches;
  useLayoutEffect(() => {
    const stop = highlightStopId ? document.querySelector<HTMLElement>(`.run-stop-list [data-stop-id="${CSS.escape(highlightStopId)}"]`) : null;
    if (stop) {
      stop.scrollIntoView({ block: "center" });
      if (desktop()) stop.focus({ preventScroll: true });
    } else if (desktop()) heading.current?.focus();
  }, [route.vehicle_id, highlightStopId]);
  const deliveryById = new Map(deliveries.map((delivery) => [delivery.id, delivery]));
  const depotLabel = (id: string) => {
    const depot = depots.find((entry) => entry.id === id);
    return depot ? <>{depot.name} <span className="run-id">{id}</span></> : <span className="run-id">{id}</span>;
  };
  const loadRatio = routeLoadUtilization(route);
  const workRatio = routeWorkUtilization(route);
  const hasSchedule = route.departure_seconds != null && route.return_seconds != null;
  const sameDepot = route.start_depot_id === route.end_depot_id;

  // Two-column compact grid: the ordered stops start within the first screen of the inspector.
  const metrics: [string, ReactNode][] = [
    ...(hasSchedule ? [["Çıkış / dönüş", `${stopTime(route.departure_seconds!)} → ${stopTime(route.return_seconds!)}`] as [string, ReactNode]] : []),
    ["Plan mesafesi", formatDistance(route.distance_m)],
    ["Sürüş süresi", formatDuration(route.travel_seconds)],
    ["Hizmet süresi", formatDuration(route.service_seconds)],
    ["Bekleme süresi", route.waiting_seconds == null ? "Veri yok" : formatDuration(route.waiting_seconds)],
    ["Toplam plan süresi", formatDuration(route.duration_seconds)],
    ["Çalışma kullanımı", <><span>{formatRatio(workRatio)}{route.work_limit_seconds ? <> · <span className="nowrap">{formatDuration(route.work_limit_seconds)} sınır</span></> : ""}</span><Meter ratio={workRatio} /></>],
    ["Yük / kapasite", <><span>{raw(route.load_units)} / {raw(route.capacity_units)} birim · {formatRatio(loadRatio)}</span><Meter ratio={loadRatio} /></>],
    ["Yakıt (Tahmini)", formatLitres(route.fuel_litres)],
    ["Yakıt maliyeti (Tahmini)", route.fuel_cost_try == null ? "Veri yok" : tryFormat.format(route.fuel_cost_try)],
  ];

  return (
    <>
      <header className="panel-heading">
        <h2 ref={heading} tabIndex={-1}>{routeName(index)} ayrıntısı</h2>
        <button className="small-action" type="button" onClick={close}>Kapat</button>
      </header>
      <div className="inspector-body run-route-body">
        <div className="run-route-context">
          <RouteSwatch index={index} />
          <strong>Araç <span className="run-id">{route.vehicle_id}</span></strong>
          {onFit && <button className="small-action run-route-fit" type="button" disabled={!route.geometry}
            aria-describedby={hintId} onClick={onFit}>Rotaya sığdır</button>}
        </div>
        {assistant}
        <dl className="run-route-metrics">
          {sameDepot ? <div className="run-route-wide"><dt>Başlangıç ve bitiş deposu</dt><dd>{depotLabel(route.start_depot_id)}</dd></div> : <>
            <div className="run-route-wide"><dt>Başlangıç deposu</dt><dd>{depotLabel(route.start_depot_id)}</dd></div>
            <div className="run-route-wide"><dt>Bitiş deposu</dt><dd>{depotLabel(route.end_depot_id)}</dd></div>
          </>}
          {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p className="planning-dialog__hint" id={hintId}>
          {route.geometry
            ? `Geometri yol ağından alındı${dataDate ? ` · ${dateLabel(dataDate)}` : ""}.`
            : "Yol geometrisi kullanılamıyor. Mesafe, süre ve durak sırası çalışma sonucundan alınır."}
          {" "}Trafik kullanılmadı. Yakıt ölçülmemiş bir tahmindir.
        </p>
        <section className="run-stop-list" aria-label="Sıralı duraklar">
          <h3>Durak sırası <span className="planning-dialog__hint">Saat dilimi Europe/Istanbul</span></h3>
          <ol>
            {route.stops.map((stop) => {
              const delivery = deliveryById.get(stop.delivery_id);
              const current = stop.delivery_id === highlightStopId;
              return (
                <li key={stop.delivery_id} data-current={current || undefined}>
                  {delivery ? <button className="small-action" type="button" data-stop-id={stop.delivery_id} aria-current={current ? "true" : undefined}
                    onClick={() => onStop(stop.delivery_id)}>
                    {delivery.name}{!delivery.name.includes(stop.delivery_id) && <> <span className="run-id">{stop.delivery_id}</span></>}
                    {delivery.source === "synthetic" && <span className="planning-dialog__hint"> Örnek veri</span>}
                  </button> : <strong className="run-id">{stop.delivery_id}</strong>}
                  <dl className="run-stop-times">
                    <div><dt>Varış</dt><dd>{stopTime(stop.arrival_seconds)}</dd></div>
                    <div><dt>Hizmet başlangıcı</dt><dd>{stopTime(stop.service_start_seconds)}</dd></div>
                    <div><dt>Ayrılış</dt><dd>{stopTime(stop.departure_seconds)}</dd></div>
                  </dl>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </>
  );
}

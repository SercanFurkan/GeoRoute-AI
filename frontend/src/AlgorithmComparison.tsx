import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { benchmarkRows, benchmarkSource, type BenchmarkRow } from "./benchmark-data";
import { ApiError, number } from "./planning-api";
import { RunDialog } from "./RunDialog";
import { appliedObjective, qualityLabel } from "./RunSummary";
import { delta, measureDelta, raw, type Delta } from "./run-format";
import {
  algorithmNames,
  comparisonReasonNames,
  costSavingsReasonNames,
  dateLabel,
  formatDistance,
  formatDuration,
  formatRatio,
  formatRuntime,
  getRunComparison,
  latestRunPerAlgorithm,
  meanLoadUtilization,
  solutionQualityNames,
  tryFormat,
  type RunAlgorithm,
  type RunComparison,
  type RunConfig,
  type RunRecord,
} from "./runs-api";

const order: readonly RunAlgorithm[] = ["sequential", "nearest", "cvrp", "vrptw"];
/** Methods started by "Üç yöntemi çalıştır". CVRP is a different constraint regime and stays a separate run. */
export const comparisonBundle: readonly RunAlgorithm[] = ["sequential", "nearest", "vrptw"];
const regimeNames = { time_windows: "Kapasite ve zaman aralıkları", capacity: "Yalnız kapasite (zaman aralıkları yok sayılır)" } as const;
const runTime = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

type Response = { data?: RunComparison; error?: string };

function reasonText(comparison: RunComparison, candidate: RunRecord) {
  if (comparison.reason === "constraint_regime_changed") {
    const capacityOnly = [comparison.baseline, candidate].some((run) => run.request.algorithm === "cvrp");
    return capacityOnly ?
      "Kıyas dışı: CVRP zaman aralıklarını uygulamayan farklı bir kısıt rejimidir, mesafe ve süre farkı eşdeğer değildir." :
      comparisonReasonNames.constraint_regime_changed;
  }
  return (comparison.reason && comparisonReasonNames[comparison.reason]) || "Eşdeğerlik doğrulanamadı.";
}

function costCell(run: RunRecord, comparison: RunComparison | undefined, isBaseline: boolean): ReactNode {
  const estimate = run.result?.cost_estimate;
  const value = estimate?.total_fuel_cost_try;
  const head = value == null ? <span className="run-muted">Yakıt varsayımı girilmedi</span> : <>{tryFormat.format(value)} <span className="run-estimate-tag">Tahmini</span></>;
  if (isBaseline || !comparison?.comparable) return head;
  const savings = comparison.cost_savings;
  if (savings?.estimated_cost_savings_try != null) {
    const tryDelta: Delta = { value: -savings.estimated_cost_savings_try, percent: savings.estimated_cost_savings_percent == null ? null : -savings.estimated_cost_savings_percent, format: (v) => tryFormat.format(v) };
    return <>{head}<span className="run-cell-delta">{delta(tryDelta)} <span className="run-estimate-tag">Tahmini</span></span></>;
  }
  const reason = comparison.cost_savings_reason;
  return <>{head}<span className="run-cell-note">{(reason && (costSavingsReasonNames[reason] ?? comparisonReasonNames[reason as keyof typeof comparisonReasonNames])) || "Maliyet farkı hesaplanamadı."}</span></>;
}

export function AlgorithmComparisonDialog({ runs, revision, config, canRun, submitting, batch, pending, error, onRunAll, onSettings, close }: {
  runs: readonly RunRecord[];
  revision: number;
  config: RunConfig;
  canRun: boolean;
  submitting: boolean;
  batch: { total: number; sent: number; current: RunAlgorithm | null } | null;
  pending?: RunRecord;
  error: string;
  onRunAll: () => void;
  onSettings: () => void;
  close: () => void;
}) {
  const tabId = useId();
  const baselineId = useId();
  const [tab, setTab] = useState<"runs" | "recorded">("runs");
  const [chosenBaseline, setChosenBaseline] = useState<RunAlgorithm>();
  const [responses, setResponses] = useState<Record<string, Response>>({});
  const [retry, setRetry] = useState(0);

  const latest = useMemo(() => latestRunPerAlgorithm(runs, revision, config.service_date), [runs, revision, config.service_date]);
  const present = order.filter((algorithm) => latest[algorithm]);
  const missing = order.filter((algorithm) => !latest[algorithm]);
  const baselineAlgorithm = chosenBaseline && latest[chosenBaseline] ? chosenBaseline : present.includes("sequential") ? "sequential" : present[0];
  const baseline = baselineAlgorithm ? latest[baselineAlgorithm] : undefined;
  const candidates = present.filter((algorithm) => algorithm !== baselineAlgorithm).map((algorithm) => latest[algorithm]!);
  const pairKey = baseline ? candidates.map((run) => `${run.id}/${baseline.id}`).join(",") : "";

  const baselineRunId = baseline?.id;
  useEffect(() => {
    if (!baselineRunId || !pairKey) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    for (const pair of pairKey.split(",")) {
      const [candidateId] = pair.split("/");
      void getRunComparison(candidateId, baselineRunId, signal).then(
        (data) => { if (!controller.signal.aborted) setResponses((previous) => ({ ...previous, [pair]: { data } })); },
        (failure: unknown) => {
          if (!controller.signal.aborted) {
            setResponses((previous) => ({ ...previous, [pair]: { error: failure instanceof ApiError ? failure.message : "Karşılaştırma yüklenemedi." } }));
          }
        },
      );
    }
    return () => controller.abort();
  }, [baselineRunId, pairKey, retry]);

  const bundleLabel = comparisonBundle.map((algorithm) => algorithmNames[algorithm]).join(", ");
  const status = batch ? `Gönderiliyor ${batch.sent + 1}/${batch.total}: ${batch.current ? algorithmNames[batch.current] : ""}` :
    pending ? `${algorithmNames[pending.request.algorithm]} ${pending.status === "queued" ? "sırada" : "hesaplanıyor"}…` : "";
  const hasError = pairKey !== "" && pairKey.split(",").some((pair) => responses[pair]?.error);

  type Row = { label: string; cell: (run: RunRecord, isBaseline: boolean, comparison?: RunComparison) => ReactNode };
  const rows: Row[] = [
    { label: "Çözüm niteliği", cell: (run) => qualityLabel(run.result) ?? "Veri yok" },
    { label: "Kısıt rejimi", cell: (run) => run.result?.constraint_regime ? regimeNames[run.result.constraint_regime] : "Veri yok" },
    { label: "Hedef", cell: (run) => run.result ? appliedObjective(run.result, run) : "Veri yok" },
    { label: "Atanan / talep", cell: ({ result }) => result ? `${number.format(result.assigned_ids.length)}/${number.format(result.requested_ids.length)}` : "Veri yok" },
    { label: "Atanamayan", cell: ({ result }) => raw(result?.unassigned.length) },
    { label: "Yol mesafesi", cell: ({ result }, isBaseline, comparison) => <>{formatDistance(result?.total_distance_m)}
      {!isBaseline && comparison?.comparable && comparison.distance_delta_m != null && <span className="run-cell-delta">{delta({ value: comparison.distance_delta_m, percent: comparison.distance_delta_percent, format: formatDistance })}</span>}</> },
    { label: "Seyahat süresi", cell: ({ result }, isBaseline, comparison) => <>{formatDuration(result?.total_travel_seconds)}
      {!isBaseline && comparison?.comparable && <span className="run-cell-delta">{delta(measureDelta(result?.total_travel_seconds, comparison.baseline.result?.total_travel_seconds, formatDuration))}</span>}</> },
    { label: "Plan süresi", cell: ({ result }, isBaseline, comparison) => <>{formatDuration(result?.total_duration_seconds)}
      {!isBaseline && comparison?.comparable && comparison.duration_delta_seconds != null && <span className="run-cell-delta">{delta({ value: comparison.duration_delta_seconds, percent: comparison.duration_delta_percent, format: formatDuration })}</span>}</> },
    { label: "Çözücü çalışma süresi", cell: ({ result }) => formatRuntime(result?.runtime_ms) },
    { label: "Kullanılan araç", cell: ({ result }) => result ? `${result.utilization?.vehicles_used ?? result.routes.length}${result.utilization ? `/${result.utilization.vehicles_available}` : ""}` : "Veri yok" },
    { label: "Ortalama yük kullanımı", cell: ({ result }) => formatRatio(meanLoadUtilization(result)) },
    { label: "Yakıt maliyeti", cell: (run, isBaseline, comparison) => costCell(run, comparison, isBaseline) },
  ];

  function difference(run: RunRecord, isBaseline: boolean) {
    if (isBaseline) return <strong>Temel</strong>;
    if (!baseline) return null;
    const response = responses[`${run.id}/${baseline.id}`];
    if (!response) return "Fark yükleniyor…";
    if (response.error) return <span className="run-cell-note" data-tone="danger">{response.error}</span>;
    const comparison = response.data!;
    return comparison.comparable ? "Fark hesaplandı (aday − temel)" : <span className="run-cell-note">{reasonText(comparison, run)}</span>;
  }

  return (
    <RunDialog title="Algoritma karşılaştırması" size="xl" close={close}>
      <div className="planning-dialog__content run-algorithms-body">
        <div className="run-compare-tabs" role="group" aria-label="Karşılaştırma kaynağı">
          <button type="button" aria-pressed={tab === "runs"} onClick={() => setTab("runs")}>Bu planın çalışmaları</button>
          <button type="button" aria-pressed={tab === "recorded"} onClick={() => setTab("recorded")}>Kayıtlı ölçüm</button>
        </div>
        {tab === "runs" ? <>
          <p className="planning-dialog__hint">
            Revizyon {revision} · Hizmet günü {dateLabel(config.service_date)} (Europe/Istanbul). Her yöntem için bu revizyonun ve günün en son tamamlanan çalışması gösterilir.
            Fark yalnız sunucu iki çalışmayı karşılaştırılabilir bulduğunda hesaplanır.
          </p>
          <div className="run-bundle">
            <div>
              <strong>Üç yöntemi çalıştır</strong>
              <p className="planning-dialog__hint" id={`${tabId}-bundle`}>
                {bundleLabel} yöntemleri kayıtlı ayarlarla sırayla gönderilir
                ({number.format(config.time_limit_seconds)} sn sınır, {config.vehicle_ids ? `${config.vehicle_ids.length} seçili araç` : "tüm araçlar"}
                {config.fuel_l_per_100_km != null ? ", yakıt tahmini açık" : ", yakıt tahmini kapalı"}).
                CVRP farklı kısıt rejimi olduğu için pakete girmez, Optimizasyon ayarlarından ayrıca çalıştırılabilir.
              </p>
            </div>
            <div className="run-bundle__actions">
              <button className="primary-action" type="button" aria-describedby={`${tabId}-bundle`}
                disabled={!canRun || submitting || Boolean(pending)} onClick={onRunAll}>Üç yöntemi çalıştır</button>
              <button className="secondary-action" type="button" onClick={onSettings}>Optimizasyon ayarları</button>
            </div>
          </div>
          <p role="status" className="run-live-region run-bundle__status">{status || null}</p>
          <p role="alert" className="planning-dialog__error run-live-region">{error || null}</p>
          {present.length === 0 ? <p className="planning-dialog__note">Bu revizyon ve hizmet günü için tamamlanmış çalışma yok. Üç yöntemi çalıştırın.</p> : <>
            <div className="planning-dialog__field run-baseline">
              <label htmlFor={baselineId}>Temel yöntem</label>
              <select id={baselineId} value={baselineAlgorithm} onChange={(event) => setChosenBaseline(event.currentTarget.value as RunAlgorithm)}>
                {present.map((algorithm) => <option key={algorithm} value={algorithm}>{algorithmNames[algorithm]}</option>)}
              </select>
            </div>
            <div className="run-table-scroll" role="region" aria-label="Algoritma karşılaştırma tablosu" tabIndex={0}>
              <table className="run-comparison-table run-algorithm-table">
                <caption className="sr-only">Yöntemlerin en son çalışmaları. Fark, aday ölçüden temel ölçü çıkarılarak verilir.</caption>
                <thead>
                  <tr><th scope="col">Ölçü</th>{present.map((algorithm) => {
                    const run = latest[algorithm]!;
                    return <th scope="col" key={algorithm}>{algorithmNames[algorithm]}
                      <span className="run-col-meta">{runTime.format(new Date(run.created_at))} · <span className="run-id">{run.id.slice(0, 8)}</span></span></th>;
                  })}</tr>
                </thead>
                <tbody>
                  <tr><th scope="row">Fark durumu</th>{present.map((algorithm) =>
                    <td key={algorithm}>{difference(latest[algorithm]!, algorithm === baselineAlgorithm)}</td>)}</tr>
                  {rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{present.map((algorithm) => {
                    const run = latest[algorithm]!;
                    const isBaseline = algorithm === baselineAlgorithm;
                    const comparison = baseline && !isBaseline ? responses[`${run.id}/${baseline.id}`]?.data : undefined;
                    return <td key={algorithm}>{row.cell(run, isBaseline, comparison)}</td>;
                  })}</tr>)}
                </tbody>
              </table>
            </div>
            {hasError && <button className="small-action" type="button" onClick={() => setRetry((value) => value + 1)}>Karşılaştırmayı yeniden dene</button>}
            {missing.length > 0 && <p className="planning-dialog__hint">Bu revizyon ve gün için çalışma yok: {missing.map((algorithm) => algorithmNames[algorithm]).join(", ")}.</p>}
            <p className="planning-dialog__hint">Tahmini maliyet ölçülmüş tüketime değil, planlanan yol mesafesine ve girilen yakıt varsayımına dayanır.
              Çözüm niteliği, bir yöntemin optimum olduğunu değil kanıtın türünü gösterir.</p>
          </>}
        </> : <RecordedBenchmark />}
      </div>
      <footer className="planning-dialog__footer">
        <button type="button" onClick={close}>Kapat</button>
      </footer>
    </RunDialog>
  );
}

function sequentialFor(row: BenchmarkRow) {
  return benchmarkRows.find((other) => other.deliveries === row.deliveries && other.algorithm === "sequential");
}

function RecordedBenchmark() {
  const scales = [...new Set(benchmarkRows.map((row) => row.deliveries))];
  return (
    <section className="run-recorded" aria-labelledby="run-recorded-title">
      <h3 id="run-recorded-title">Kayıtlı ölçüm <span className="run-estimate-tag">Salt okunur</span></h3>
      <p className="planning-dialog__note">
        Bu tablo canlı çalışma değildir. Phase 3 ölçüm kaydından ({benchmarkSource.file}, {benchmarkSource.capturedAt}) alınmıştır ve bu plandaki çalışmalarla karıştırılmaz.
      </p>
      <dl className="run-recorded-facts">
        <div className="run-fact"><dt>Veri</dt><dd>{benchmarkSource.dataset}</dd></div>
        <div className="run-fact"><dt>Yol ağı</dt><dd>{benchmarkSource.roadSource}</dd></div>
        <div className="run-fact"><dt>Donanım</dt><dd>{benchmarkSource.hardware}</dd></div>
        <div className="run-fact"><dt>Çözücü</dt><dd>{benchmarkSource.solver}</dd></div>
        <div className="run-fact"><dt>Tekrar</dt><dd>{benchmarkSource.repeats}. Tek tohum, tek donanım.</dd></div>
        <div className="run-fact"><dt>Yakıt varsayımı</dt><dd>{benchmarkSource.fuel}</dd></div>
      </dl>
      <div className="run-table-scroll" role="region" aria-label="Kayıtlı ölçüm tablosu" tabIndex={0}>
        <table className="run-comparison-table run-benchmark-table">
          <caption className="sr-only">Teslimat ölçeği ve yönteme göre kayıtlı ölçüm sonuçları</caption>
          <thead><tr>
            <th scope="col">Ölçek</th><th scope="col">Yöntem</th><th scope="col">Atanan / atanamayan</th><th scope="col">Mesafe</th>
            <th scope="col">Plan süresi</th><th scope="col">Araç</th><th scope="col">Yük oranı</th><th scope="col">Çözüm süresi</th>
            <th scope="col">Yakıt (Tahmini)</th><th scope="col">Sıralıya göre mesafe</th>
          </tr></thead>
          {scales.map((scale) => {
            const group = benchmarkRows.filter((row) => row.deliveries === scale);
            return <tbody key={scale}>
              {group.map((row, index) => {
                const base = sequentialFor(row);
                const comparable = base && row.algorithm !== "sequential" && row.regime === base.regime && row.assigned === base.assigned;
                return <tr key={row.algorithm}>
                  {index === 0 && <th scope="rowgroup" rowSpan={group.length}>{number.format(row.deliveries)} teslimat<span className="run-col-meta">{row.vehicles} araç · {row.timeLimitSeconds} sn sınır</span></th>}
                  <th scope="row">{algorithmNames[row.algorithm]}<span className="run-col-meta">{solutionQualityNames[row.quality]}</span></th>
                  <td>{row.assigned} / {row.unassigned}</td>
                  <td>{formatDistance(row.distanceM)}</td>
                  <td>{formatDuration(row.planSeconds)}</td>
                  <td>{row.vehiclesUsed}/{row.vehicles}</td>
                  <td>{formatRatio(row.loadRatio)}</td>
                  <td>{formatRuntime(row.runtimeMs)}</td>
                  <td>{tryFormat.format(row.fuelCostTry)}</td>
                  <td>{row.algorithm === "sequential" ? "Temel" : comparable ?
                    delta(measureDelta(row.distanceM, base.distanceM, formatDistance)) :
                    <span className="run-cell-note">Kıyas dışı, farklı kısıt rejimi</span>}</td>
                </tr>;
              })}
            </tbody>;
          })}
        </table>
      </div>
      <p className="planning-dialog__hint">
        Her satırda bağımsız denetleyici 0 kısıt ihlali saydı. OR-Tools sonuçları “uygun çözüm” olarak kaydedildi, optimum kanıtı yok.
        CVRP zaman aralıklarını uygulamadığından plan süresi daha kısa görünür ve sıralıyla karşılaştırılmaz.
        Atanamayan teslimatların hepsi yol ağında erişilemez olarak kaydedildi. Saha süresi veya trafik içermez.
      </p>
    </section>
  );
}

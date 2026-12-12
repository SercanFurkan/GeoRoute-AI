import type { ReactNode, RefObject } from "react";
import { number } from "./planning-api";
import {
  algorithmNames,
  dateLabel,
  describeRunError,
  formatDistance,
  formatDuration,
  formatLitres,
  formatRatio,
  formatRuntime,
  objectiveNames,
  optimalityScopeNames,
  resultStatusNames,
  roadSourceName,
  runErrorActions,
  runStatusNames,
  solutionQualityNames,
  solverStatusName,
  tryFormat,
  type RunRecord,
  type RunResult,
} from "./runs-api";
import "./runs.css";

const runClock = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", timeStyle: "short" });

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="run-fact"><dt>{label}</dt><dd>{children}</dd></div>;
}

/** Objective as it was actually applied by the method (sequential never reads it). */
export function appliedObjective(result: Pick<RunResult, "algorithm" | "objective">, record: RunRecord) {
  const algorithm = result.algorithm ?? record.request.algorithm;
  const objective = result.objective ?? record.request.objective;
  if (algorithm === "sequential") return "Uygulanmaz (liste sırası)";
  if (!objective) return "Veri yok";
  return algorithm === "nearest" ? `${objectiveNames[objective]} (sonraki durak seçimi)` : objectiveNames[objective];
}

export function qualityLabel(result: RunResult | null | undefined) {
  return result?.solution_quality ? solutionQualityNames[result.solution_quality] : null;
}

/** `{passed, text}` such as "geçti, 7 kontrol" or "başarısız, 2 ihlal"; null for records without a validation. */
export function validationLabel(result: RunResult | null | undefined) {
  const validation = result?.validation;
  if (!validation) return null;
  const violations = Object.values(validation.violations ?? {}).reduce((sum, value) => sum + value, 0);
  return { passed: validation.passed, text: validation.passed ? `geçti, ${validation.checked.length} kontrol` : `başarısız, ${violations} ihlal` };
}

/**
 * The run summary. On desktop it is the "Çalışma özeti" mode of the single side slot ("panel"), so it never pushes the map.
 * On the phone it sits inline inside the Çalışma ayrıntısı disclosure ("inline").
 */
export function RunSummary({ run, id, mode, onShowUnassigned, onClose, headingRef }: {
  run: RunRecord;
  id: string;
  mode: "panel" | "inline";
  onShowUnassigned: () => void;
  onClose?: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const result = run.result;
  if (!result) return null;
  const body = <RunSummaryBody run={run} result={result} onShowUnassigned={onShowUnassigned} />;
  if (mode === "inline") {
    return <section className="run-summary" id={id} aria-label="Çalışma özeti">{body}</section>;
  }
  return (
    <aside className="plan-inspector run-summary-panel" id={id} aria-label="Çalışma özeti">
      <header className="panel-heading">
        <h2 ref={headingRef} tabIndex={-1}>Çalışma özeti</h2>
        <button className="small-action" type="button" onClick={onClose}>Kapat</button>
      </header>
      <div className="inspector-body">{body}</div>
    </aside>
  );
}

function RunSummaryBody({ run, result, onShowUnassigned }: { run: RunRecord; result: RunResult; onShowUnassigned: () => void }) {
  const estimate = result.cost_estimate;
  const utilization = result.utilization;
  const source = result.road_source;
  const algorithm = result.algorithm ?? run.request.algorithm;
  const limit = result.time_limit_seconds ?? run.request.time_limit_seconds;
  const solverBound = algorithm === "cvrp" || algorithm === "vrptw";
  const quality = qualityLabel(result);
  const validation = validationLabel(result);
  const findings = result.plan_findings;
  const search = result.search;
  const vehiclesUsed = utilization?.vehicles_used ?? result.routes.length;
  const vehiclesAvailable = utilization?.vehicles_available ?? result.requested_vehicle_ids?.length;

  return (
    <>
      <p className="run-summary-title">{algorithmNames[algorithm]} · <span className="run-id">{run.id.slice(0, 8)}</span> · {runClock.format(new Date(run.created_at))}</p>
      <div className="run-summary-groups">
        <div className="run-summary-group">
          <h3>Çözüm</h3>
          <dl>
            <Fact label="Sonuç">{resultStatusNames[result.status] ?? result.status}</Fact>
            <Fact label="Çözüm niteliği">{quality ?? "Veri yok"}</Fact>
            <Fact label="Çözücü durumu"><span title={result.solver_status ? `Çözücü kodu: ${result.solver_status}` : undefined}>{solverStatusName(result.solver_status)}</span></Fact>
            <Fact label="Hedef">{appliedObjective(result, run)}</Fact>
            <Fact label="Çalışma süresi">
              {formatRuntime(result.runtime_ms)}{solverBound ? ` / ${number.format(limit)} sn sınır` : " · sınır uygulanmaz"}
            </Fact>
          </dl>
        </div>
        <div className="run-summary-group">
          <h3>Kapsam</h3>
          <dl>
            <Fact label="Atanan / talep">{number.format(result.assigned_ids.length)}/{number.format(result.requested_ids.length)}</Fact>
            <Fact label="Atanamayan">
              {number.format(result.unassigned.length)}
              {result.unassigned.length > 0 && <> <button className="small-action run-inline-action" type="button" onClick={onShowUnassigned}>
                {result.unassigned.length} atanamayan teslimatı listele</button></>}
            </Fact>
            <Fact label="Kullanılan araç">{vehiclesAvailable != null ? `${number.format(vehiclesUsed)}/${number.format(vehiclesAvailable)}` : number.format(vehiclesUsed)}</Fact>
            <Fact label="Yük kullanımı">
              {utilization?.load_ratio_used_vehicles != null ? `${formatRatio(utilization.load_ratio_used_vehicles)} (kullanılan araçlar)` : "Veri yok"}
            </Fact>
            {utilization?.load_ratio_fleet != null && <Fact label="Filo yük oranı">{formatRatio(utilization.load_ratio_fleet)}</Fact>}
          </dl>
        </div>
        <div className="run-summary-group">
          <h3>Mesafe ve süre</h3>
          <dl>
            <Fact label="Yol mesafesi">{formatDistance(result.total_distance_m)}</Fact>
            <Fact label="Seyahat">{formatDuration(result.total_travel_seconds)}</Fact>
            <Fact label="Hizmet">{formatDuration(result.total_service_seconds)}</Fact>
            <Fact label="Bekleme">{formatDuration(result.total_waiting_seconds)}</Fact>
            <Fact label="Plan süresi">{formatDuration(result.total_duration_seconds)}</Fact>
          </dl>
        </div>
        <div className="run-summary-group">
          <h3>Yakıt <span className="run-estimate-tag">Tahmini</span></h3>
          {estimate ? <dl>
            <Fact label="Yakıt">{formatLitres(estimate.total_fuel_litres)}</Fact>
            <Fact label="Maliyet">{estimate.total_fuel_cost_try == null ? "Veri yok" : tryFormat.format(estimate.total_fuel_cost_try)}</Fact>
            {estimate.fuel_l_per_100_km != null && estimate.fuel_price_try_per_l != null &&
              <Fact label="Varsayım">{number.format(estimate.fuel_l_per_100_km)} L/100 km · {number.format(estimate.fuel_price_try_per_l)} TL/L</Fact>}
            <Fact label="Kaynak">Ölçülmedi. Planlanan yol mesafesinden hesaplandı.</Fact>
          </dl> : <p className="run-summary-empty">Yakıt varsayımı girilmedi. Optimizasyon ayarlarından tüketim ve fiyat girin.</p>}
        </div>
        <div className="run-summary-group">
          <h3>Denetim ve kaynak</h3>
          <dl>
            <Fact label="Kısıt denetimi">
              {validation ? <span data-passed={validation.passed}>{validation.text.charAt(0).toLocaleUpperCase("tr-TR") + validation.text.slice(1)}</span> : "Kayıt yok"}
            </Fact>
            <Fact label="Yol ağı">
              {source ? `${roadSourceName(source)} · ${dateLabel(source.data_date)}` :
                run.data_date ? dateLabel(run.data_date) : "Veri yok"}
            </Fact>
            <Fact label="Trafik">{!source ? "Trafik yöntemi belirtilmedi" : source.traffic === "none" ? "Kullanılmadı" : source.traffic}</Fact>
            <Fact label="Hizmet günü">{dateLabel(run.request.service_date)} · Europe/Istanbul</Fact>
            <Fact label="Plan revizyonu">{run.revision}</Fact>
          </dl>
        </div>
      </div>
      {quality && result.solution_quality === "proven_optimal" && result.optimality_scope &&
        <p className="run-summary-note">{optimalityScopeNames[result.optimality_scope]}</p>}
      {findings?.aggregate_demand_exceeds_fleet_capacity && <p className="run-summary-note">
        Plan bulgusu: toplam talep ({number.format(findings.requested_demand_units ?? 0)} birim) filo kapasitesini ({number.format(findings.fleet_capacity_units ?? 0)} birim) aşıyor.
        Bu bir plan düzeyi kanıtıdır, tek bir teslimatın atanamama nedeni sayılmaz.
      </p>}
      <details className="run-summary-search">
        <summary>Arama ayrıntıları</summary>
        <dl>
          <Fact label="Çözücü kodu"><span className="run-id">{result.solver_status}</span></Fact>
          {search?.engine && <Fact label="Motor">{search.engine}</Fact>}
          {search?.first_solution_strategy && <Fact label="İlk çözüm">{search.first_solution_strategy}</Fact>}
          {search?.local_search_metaheuristic && <Fact label="Yerel arama">{search.local_search_metaheuristic}</Fact>}
          {search?.lns_operators && <Fact label="LNS">{search.lns_operators === "disabled" ? "Kapalı" : search.lns_operators}</Fact>}
          {search?.solution_limit != null && <Fact label="Çözüm limiti">{number.format(search.solution_limit)}</Fact>}
          {search?.time_limit_ms != null && <Fact label="Arama bütçesi">{formatRuntime(search.time_limit_ms)}</Fact>}
          {search?.excluded_before_search && search.excluded_before_search.length > 0 &&
            <Fact label="Arama öncesi elenen">{search.excluded_before_search.length} teslimat</Fact>}
        </dl>
      </details>
    </>
  );
}

/**
 * One compact status line under the run strip: non-fatal result states and jobs in progress, followed by the
 * solution / provenance text. On the phone the partial-assignment warning and the source text fold into
 * "Çalışma ayrıntısı"; jobs in progress and failures stay visible.
 */
export function RunStateNotice({ pending, displayed, source, onShowUnassigned, onSettings }: {
  pending?: RunRecord;
  displayed: RunRecord | null;
  /** Solution quality, validation and road-network provenance of the displayed run. */
  source?: ReactNode;
  onShowUnassigned: () => void;
  onSettings: () => void;
}) {
  const result = displayed?.result;
  let tone: "info" | "warning" | null = null;
  let body: ReactNode = null;
  let fold = false;
  if (pending) {
    tone = "info";
    body = <>
      <strong>{algorithmNames[pending.request.algorithm]} · {runStatusNames[pending.status]}</strong>
      <span>Başlatıldı {runClock.format(new Date(pending.created_at))}. Durum otomatik yenileniyor.
        {displayed?.status === "completed" && " Önceki sonuç ekranda kalır."}</span>
    </>;
  } else if (displayed && result && displayed.status === "completed") {
    const assigned = `${number.format(result.assigned_ids.length)}/${number.format(result.requested_ids.length)}`;
    if (result.status === "partial") {
      tone = "warning";
      fold = true;
      body = <><strong>Kısmi atama</strong>
        <span>{assigned} teslimat atandı, {number.format(result.unassigned.length)} atanamayan teslimat</span>
        {result.unassigned.length > 0 && <button className="small-action" type="button" aria-label={`${result.unassigned.length} atanamayan teslimatı listede aç`}
          onClick={onShowUnassigned}>Listede aç</button>}</>;
    } else if (result.status === "infeasible" || result.status === "no_solution") {
      tone = "warning";
      body = <><strong>{resultStatusNames[result.status]}</strong>
        <span>Hiçbir teslimat atanmadı. Araç seçimini, kapasiteyi ve zaman aralıklarını gözden geçirin.</span>
        <button className="small-action" type="button" onClick={onSettings}>Optimizasyon ayarları</button></>;
    } else if (result.status === "timeout") {
      tone = "warning";
      body = <><strong>Çözüm süresi doldu · {assigned} teslimat atandı</strong>
        <span>Arama süre sınırında durdu ({number.format(result.time_limit_seconds ?? displayed.request.time_limit_seconds)} sn). Sınırı artırıp yeniden deneyin.</span>
        <button className="small-action" type="button" onClick={onSettings}>Optimizasyon ayarları</button></>;
    } else {
      fold = true;
    }
  }
  return <div className="run-state" data-tone={tone ?? undefined} data-fold={fold || (!tone && Boolean(source)) || undefined} hidden={!tone && !source}>
    {body}
    {source && <span className="run-state-source">{source}</span>}
  </div>;
}

/** Content of the failure alert: code-specific message, next step and recovery actions. */
export function RunFailureMessage({ run, previous, canRetry, onRetry, onSettings }: {
  run: RunRecord;
  /** The completed run still shown on screen, if any. */
  previous: RunRecord | null;
  canRetry: boolean;
  onRetry: () => void;
  onSettings: () => void;
}) {
  const code = run.error?.code ?? "run_failed";
  const action = runErrorActions[code] ?? runErrorActions.run_failed;
  return (
    <div className="run-failure">
      <p>
        <strong>Çalışma başarısız · {algorithmNames[run.request.algorithm]} · {runClock.format(new Date(run.created_at))}</strong>
        {" "}{describeRunError(run.error) || "Çalışma tamamlanamadı."}
        {" "}{action.hint}
        {previous && ` Gösterilen sonuç önceki tamamlanan çalışmaya ait (${previous.id.slice(0, 8)}).`}
      </p>
      <div className="run-failure__actions">
        {action.retry && <button className="small-action" type="button" disabled={!canRetry} onClick={onRetry}>Yeniden dene</button>}
        {action.settings && <button className="small-action" type="button" onClick={onSettings}>Optimizasyon ayarları</button>}
      </div>
    </div>
  );
}

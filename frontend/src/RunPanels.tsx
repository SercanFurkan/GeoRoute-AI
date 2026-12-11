import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { ApiError, clock, type Delivery, type Depot } from "./planning-api";
import {
  algorithmNames,
  comparisonReasonNames,
  getRunComparison,
  routeColor,
  routeName,
  type RunAlgorithm,
  type RunComparison,
  type RunConfig,
  type RunRecord,
  type RunRoute,
} from "./runs-api";
import "./dialogs.css";
import "./runs.css";

function RunDialog({ title, close, busy = false, wide = false, children }: {
  title: string;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const element = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = element.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    heading.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog ref={element} className={wide ? "planning-dialog run-dialog-wide" : "planning-dialog"} aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}>
      <header className="planning-dialog__header">
        <h2 ref={heading} id={id} tabIndex={-1}>{title}</h2>
      </header>
      {children}
    </dialog>
  );
}

type ConfigField = "service_date" | "time_limit_seconds" | "fuel_l_per_100_km" | "fuel_price_try_per_l";
type ConfigErrors = Partial<Record<ConfigField, string>>;
const fuelFields: readonly ConfigField[] = ["fuel_l_per_100_km", "fuel_price_try_per_l"];
const configFields: readonly ConfigField[] = ["service_date", "time_limit_seconds", ...fuelFields];

function parseFuel(value: string) {
  return /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(",", ".")) : NaN;
}

export function RunConfigDialog({ config, onSave, close }: {
  config: RunConfig;
  onSave: (config: RunConfig) => void | Promise<void>;
  close: () => void;
}) {
  const formId = useId();
  const [algorithm, setAlgorithm] = useState(config.algorithm);
  const [serviceDate, setServiceDate] = useState(config.service_date);
  const [fuelEnabled, setFuelEnabled] = useState(config.fuel_l_per_100_km != null || config.fuel_price_try_per_l != null);
  const [errors, setErrors] = useState<ConfigErrors>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const limit = Number(data.get("time_limit_seconds"));
    const consumption = fuelEnabled ? parseFuel(String(data.get("fuel_l_per_100_km") ?? "")) : null;
    const price = fuelEnabled ? parseFuel(String(data.get("fuel_price_try_per_l") ?? "")) : null;
    const nextErrors: ConfigErrors = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) || serviceDate.startsWith("0000")) {
      nextErrors.service_date = "Geçerli bir hizmet günü seçin.";
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 60) {
      nextErrors.time_limit_seconds = "1 ile 60 arasında bir tam sayı girin.";
    }
    const fuelError = "0 ile 1.000.000 arasında bir değer girin.";
    if (consumption !== null && (!Number.isFinite(consumption) || consumption < 0 || consumption > 1_000_000)) {
      nextErrors.fuel_l_per_100_km = fuelError;
    }
    if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1_000_000)) {
      nextErrors.fuel_price_try_per_l = fuelError;
    }

    setErrors(nextErrors);
    setError("");
    const invalid = configFields.find((field) => nextErrors[field]);
    if (invalid) {
      const node = form.elements.namedItem(invalid);
      if (node instanceof HTMLElement) node.focus();
      return;
    }

    setBusy(true);
    try {
      await onSave({
        algorithm,
        service_date: serviceDate,
        time_limit_seconds: limit,
        fuel_l_per_100_km: consumption,
        fuel_price_try_per_l: price,
      });
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Ayarlar kaydedilemedi. Yeniden deneyin.");
      setBusy(false);
    }
  }

  function fieldId(field: ConfigField) {
    return `${formId}-${field}`;
  }

  function fieldAttributes(field: ConfigField) {
    return {
      id: fieldId(field),
      name: field,
      "aria-invalid": Boolean(errors[field]),
      "aria-describedby": [
        field === "service_date" ? `${formId}-timezone` : null,
        errors[field] ? `${fieldId(field)}-error` : null,
      ].filter(Boolean).join(" ") || undefined,
      onChange(event: ChangeEvent<HTMLInputElement>) {
        if (field === "service_date") setServiceDate(event.currentTarget.value);
        if (errors[field]) setErrors((previous) => ({ ...previous, [field]: undefined }));
      },
    };
  }

  function fieldError(field: ConfigField) {
    return errors[field] && <span className="planning-dialog__field-error" id={`${fieldId(field)}-error`}>{errors[field]}</span>;
  }

  return (
    <RunDialog title="Optimizasyon ayarları" busy={busy} close={close}>
      <form id={formId} className="planning-dialog__content" onSubmit={(event) => void save(event)} noValidate>
        {error && <p role="alert" className="planning-dialog__error">{error}</p>}
        {Object.values(errors).some(Boolean) && <p role="alert" className="planning-dialog__error">İşaretli alanları kontrol edin.</p>}
        <fieldset disabled={busy} className="planning-dialog__editor">
          <legend className="sr-only">Çalışma ayarları</legend>
          <div className="planning-dialog__field">
            <label htmlFor={`${formId}-algorithm`}>Algoritma</label>
            <select id={`${formId}-algorithm`} value={algorithm} aria-describedby={`${formId}-constraints`}
              onChange={(event) => setAlgorithm(event.currentTarget.value as RunAlgorithm)}>
              {Object.entries(algorithmNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <p id={`${formId}-constraints`} className="planning-dialog__hint">
              {algorithm === "cvrp"
                ? "Bu yöntem kapasiteyi uygular. Teslimat zaman aralıkları hesaba katılmaz."
                : "Kapasite ve teslimat zaman aralıkları uygulanır."}
            </p>
          </div>
          <div className="planning-dialog__grid">
            <div className="planning-dialog__field">
              <label htmlFor={fieldId("service_date")}>Hizmet günü</label>
              <input type="date" required value={serviceDate} {...fieldAttributes("service_date")} />
              <p id={`${formId}-timezone`} className="planning-dialog__hint">
                {serviceDate ? `${dateLabel(serviceDate)} · ` : ""}Europe/Istanbul saat dilimi
              </p>
              {fieldError("service_date")}
            </div>
            <div className="planning-dialog__field">
              <label htmlFor={fieldId("time_limit_seconds")}>Çözüm süresi sınırı (saniye)</label>
              <input type="number" inputMode="numeric" min={1} max={60} step={1} required
                defaultValue={config.time_limit_seconds} {...fieldAttributes("time_limit_seconds")} />
              {fieldError("time_limit_seconds")}
            </div>
          </div>
          <fieldset className="planning-dialog__group">
            <legend>Yakıt tahmini</legend>
            <label className="run-fuel-toggle">
              <input type="checkbox" checked={fuelEnabled} aria-controls={`${formId}-fuel`} onChange={(event) => {
                setFuelEnabled(event.currentTarget.checked);
                setErrors((previous) => ({ ...previous, fuel_l_per_100_km: undefined, fuel_price_try_per_l: undefined }));
              }} />
              <span>Yakıt tahmini ekle (isteğe bağlı)</span>
            </label>
            <div className="planning-dialog__grid" id={`${formId}-fuel`} hidden={!fuelEnabled}>
              <div className="planning-dialog__field">
                <label htmlFor={fieldId("fuel_l_per_100_km")}>Tüketim (L/100 km)</label>
                <input type="text" inputMode="decimal" required={fuelEnabled}
                  defaultValue={config.fuel_l_per_100_km ?? ""} {...fieldAttributes("fuel_l_per_100_km")} />
                {fieldError("fuel_l_per_100_km")}
              </div>
              <div className="planning-dialog__field">
                <label htmlFor={fieldId("fuel_price_try_per_l")}>Yakıt fiyatı (TL/L)</label>
                <input type="text" inputMode="decimal" required={fuelEnabled}
                  defaultValue={config.fuel_price_try_per_l ?? ""} {...fieldAttributes("fuel_price_try_per_l")} />
                {fieldError("fuel_price_try_per_l")}
              </div>
            </div>
            {fuelEnabled && <p className="planning-dialog__hint">Tahmin yol mesafesi, tüketim ve girdiğiniz fiyatla hesaplanır.</p>}
          </fieldset>
        </fieldset>
      </form>
      <footer className="planning-dialog__footer">
        <button type="button" onClick={close} disabled={busy}>Vazgeç</button>
        <button className="planning-dialog__primary" type="submit" form={formId} disabled={busy}>
          {busy ? "Kaydediliyor…" : "Ayarları kaydet"}
        </button>
      </footer>
    </RunDialog>
  );
}

const metricFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
const deltaFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const percentFormat = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });
const fuelCostFormat = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const runTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

function raw(value: number | null | undefined, unit = "") {
  return value == null ? "Veri yok" : `${metricFormat.format(value)}${unit ? ` ${unit}` : ""}`;
}

function delta(value: number | null | undefined, unit: string, percent?: number | null) {
  if (value == null) return "—";
  return <>{deltaFormat.format(value)} {unit}{percent != null && (
    <> <span className="run-delta-percent">({percentFormat.format(percent / 100)})</span></>
  )}</>;
}

function runTitle(run: RunRecord) {
  return `${algorithmNames[run.request.algorithm]} · Revizyon ${run.revision} · ${runTimeFormat.format(new Date(run.created_at))}`;
}

function dateLabel(value: string) {
  return value.split("-").reverse().join(".");
}

type MetricRow = { label: string; measure: (run: RunRecord) => ReactNode; delta?: ReactNode };

function ComparisonValues({ baseline, candidate, comparison }: {
  baseline: RunRecord;
  candidate: RunRecord;
  comparison?: RunComparison;
}) {
  const rows: MetricRow[] = [
    { label: "Talep edilen", measure: ({ result }) => raw(result?.requested_ids.length) },
    { label: "Atanan", measure: ({ result }) => raw(result?.assigned_ids.length) },
    { label: "Atanamayan", measure: ({ result }) => raw(result?.unassigned.length) },
    { label: "Plan mesafesi", measure: ({ result }) => raw(result?.total_distance_m, "m"),
      delta: comparison?.comparable ? delta(comparison.distance_delta_m, "m", comparison.distance_delta_percent) : undefined },
    { label: "Toplam plan süresi", measure: ({ result }) => raw(result?.total_duration_seconds, "sn"),
      delta: comparison?.comparable ? delta(comparison.duration_delta_seconds, "sn", comparison.duration_delta_percent) : undefined },
    { label: "Sürüş süresi", measure: ({ result }) => raw(result?.total_travel_seconds, "sn") },
    { label: "Hizmet süresi", measure: ({ result }) => raw(result?.total_service_seconds, "sn") },
  ];

  return (
    <table className="run-comparison-table">
      <caption className="sr-only">İki çalışmanın plan ölçüleri</caption>
      <thead><tr><th scope="col">Ölçü</th><th scope="col">Temel</th><th scope="col">Aday</th><th scope="col">Fark</th></tr></thead>
      <tbody>
        {rows.map((row) => <tr key={row.label}>
          <th scope="row">{row.label}</th><td>{row.measure(baseline)}</td><td>{row.measure(candidate)}</td><td>{row.delta ?? "—"}</td>
        </tr>)}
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
        <p>Yol ağı {source ? `${source.provider.toUpperCase()} / ${source.profile} · ${dateLabel(source.data_date)}` : run.data_date ? dateLabel(run.data_date) : "Veri yok"}</p>
        <p>{source?.traffic === "none" ? "Trafik kullanılmadı" : "Trafik yöntemi belirtilmedi"}</p>
        <p className="run-id">{run.id}</p>
      </>}
    </div>
  );
}

export function ComparisonDialog({ runs, candidate, onPreview, close }: {
  runs: readonly RunRecord[];
  candidate: RunRecord;
  onPreview: (run: RunRecord) => void;
  close: () => void;
}) {
  const baselineLabelId = useId();
  const baselines = runs.filter((run) => run.id !== candidate.id && run.status === "completed");
  const [baselineId, setBaselineId] = useState<string>();
  const baseline = baselines.find((run) => run.id === baselineId) ?? baselines[0];
  const baselineKey = baseline?.id;
  const [retry, setRetry] = useState(0);
  const pair = `${candidate.id}/${baselineKey ?? ""}/${retry}`;
  const [response, setResponse] = useState<{ pair: string; data?: RunComparison; error?: string }>();
  const [previewId, setPreviewId] = useState<string>();
  const activeResponse = response?.pair === pair ? response : undefined;
  const comparison = activeResponse?.data;
  const baselineRun = comparison?.baseline ?? baseline;
  const candidateRun = comparison?.candidate ?? candidate;

  useEffect(() => {
    if (!baselineKey) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    void getRunComparison(candidate.id, baselineKey, signal).then(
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
  }, [baselineKey, candidate.id, pair]);

  function preview(run: RunRecord) {
    setPreviewId(run.id);
    onPreview(run);
  }

  return (
    <RunDialog title="Çalışmaları karşılaştır" wide close={close}>
      <div className="planning-dialog__content">
        {baselineRun ? (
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
            {!activeResponse && <p role="status">Karşılaştırma yükleniyor…</p>}
            {activeResponse?.error && <div className="run-comparison-error">
              <p role="alert" className="planning-dialog__error">{activeResponse.error}</p>
              <button type="button" onClick={() => setRetry((previous) => previous + 1)}>Yeniden dene</button>
            </div>}
            {comparison && !comparison.comparable && <p className="planning-dialog__note">
              Ölçü farkı gösterilemiyor. {(comparison.reason && comparisonReasonNames[comparison.reason]) || "Eşdeğerlik doğrulanamadı."}
            </p>}
            <ComparisonValues baseline={baselineRun} candidate={candidateRun} comparison={comparison} />
            {comparison?.comparable && <p className="planning-dialog__hint">
              Fark, aday ölçüden temel ölçü çıkarılarak gösterilir.
              {(comparison.distance_delta_percent == null || comparison.duration_delta_percent == null) && " Temel ölçü sıfır olduğunda yüzdelik fark gösterilmez."}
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
          </>
        ) : <p>Karşılaştırmak için başka bir tamamlanmış çalışma gerekiyor.</p>}
      </div>
      <footer className="planning-dialog__footer run-dialog-footer">
        {baselineRun && <div className="run-preview-actions" role="group" aria-label="Harita görünümü">
          <button type="button" aria-pressed={previewId === baselineRun.id} onClick={() => preview(baselineRun)}>Temeli haritada göster</button>
          <button type="button" aria-pressed={previewId === candidateRun.id} onClick={() => preview(candidateRun)}>Adayı haritada göster</button>
        </div>}
        <button type="button" onClick={close}>Kapat</button>
      </footer>
    </RunDialog>
  );
}

function stopTime(value: number) {
  const seconds = value % 60;
  return seconds ? `${clock(value)}:${String(seconds).padStart(2, "0")}` : clock(value);
}

export function RouteInspector({ route, index, deliveries, depots = [], dataDate, onStop, close }: {
  route: RunRoute;
  index: number;
  deliveries: readonly Pick<Delivery, "id" | "name" | "source">[];
  depots?: readonly Pick<Depot, "id" | "name">[];
  dataDate?: string | null;
  onStop: (deliveryId: string) => void;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (window.matchMedia("(width >= 64rem)").matches) heading.current?.focus();
  }, [route.vehicle_id]);
  const deliveryById = new Map(deliveries.map((delivery) => [delivery.id, delivery]));
  const depotLabel = (id: string) => {
    const depot = depots.find((entry) => entry.id === id);
    return depot ? `${depot.name} · ${id}` : id;
  };

  const metrics = [
    ["Plan mesafesi", raw(route.distance_m, "m")],
    ["Toplam plan süresi", raw(route.duration_seconds, "sn")],
    ["Sürüş süresi", raw(route.travel_seconds, "sn")],
    ["Hizmet süresi", raw(route.service_seconds, "sn")],
    ["Yük / kapasite", `${raw(route.load_units)} / ${raw(route.capacity_units)} birim`],
    ["Tahmini yakıt", raw(route.fuel_litres, "L")],
    ["Tahmini yakıt maliyeti", route.fuel_cost_try == null ? "Veri yok" : fuelCostFormat.format(route.fuel_cost_try)],
  ];

  return (
    <>
      <header className="panel-heading">
        <h2 ref={heading} tabIndex={-1}>{routeName(index)} ayrıntısı</h2>
        <button className="small-action" type="button" onClick={close}>Kapat</button>
      </header>
      <div className="inspector-body run-route-body">
        <div className="run-route-context">
          <span className="run-route-stroke" style={{ backgroundColor: routeColor(index) }} aria-hidden="true" />
          <strong>Araç <span className="run-id">{route.vehicle_id}</span></strong>
        </div>
        <dl className="run-route-metrics">
          <div><dt>Başlangıç deposu</dt><dd>{depotLabel(route.start_depot_id)}</dd></div>
          <div><dt>Bitiş deposu</dt><dd>{depotLabel(route.end_depot_id)}</dd></div>
          {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p className="planning-dialog__hint">
          {route.geometry
            ? `Geometri yol ağından alındı${dataDate ? ` · ${dateLabel(dataDate)}` : ""}.`
            : "Yol geometrisi kullanılamıyor. Mesafe, süre ve durak sırası çalışma sonucundan alınır."}
          {" "}Trafik kullanılmadı.
        </p>
        <section className="run-stop-list" aria-label="Sıralı duraklar">
          <h3>Durak sırası</h3>
          <p className="planning-dialog__hint">Saat dilimi Europe/Istanbul</p>
          <ol>
            {route.stops.map((stop) => {
              const delivery = deliveryById.get(stop.delivery_id);
              return (
                <li key={stop.delivery_id}>
                  {delivery ? <button className="small-action" type="button" onClick={() => onStop(stop.delivery_id)}>
                    {delivery.name} <span className="run-id">{stop.delivery_id}</span>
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

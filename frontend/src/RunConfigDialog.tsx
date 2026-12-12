import { useId, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { clock, number, type Workspace } from "./planning-api";
import { RunDialog } from "./RunDialog";
import {
  algorithmDescriptions,
  algorithmNames,
  dateLabel,
  formatDuration,
  objectiveEffect,
  objectiveNames,
  type RunAlgorithm,
  type RunConfig,
  type RunObjective,
} from "./runs-api";

type ConfigField = "service_date" | "time_limit_seconds" | "vehicles" | "fuel_l_per_100_km" | "fuel_price_try_per_l";
type ConfigErrors = Partial<Record<ConfigField, string>>;
const fuelFields: readonly ConfigField[] = ["fuel_l_per_100_km", "fuel_price_try_per_l"];
const configFields: readonly ConfigField[] = ["service_date", "time_limit_seconds", "vehicles", ...fuelFields];

function parseFuel(value: string) {
  return /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(",", ".")) : NaN;
}

/** Accepts GG.AA.YYYY (also / or - separators) and ISO YYYY-MM-DD. Returns the ISO date or null for anything that is not a real calendar day. */
function parseServiceDate(text: string): string | null {
  const value = text.trim();
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [year, month, day] = local ? [Number(local[3]), Number(local[2]), Number(local[1])] : iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : [0, 0, 0];
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function RunConfigDialog({ config, workspace, droppedVehicleIds = [], selectionReset = false, onSave, close }: {
  config: RunConfig;
  workspace: Pick<Workspace, "deliveries" | "vehicles">;
  /** Saved vehicle ids that no longer exist in the plan. */
  droppedVehicleIds?: readonly string[];
  /** True when none of the saved vehicle ids exist any more and all vehicles were selected instead. */
  selectionReset?: boolean;
  onSave: (config: RunConfig) => void | Promise<void>;
  close: () => void;
}) {
  const formId = useId();
  const { vehicles, deliveries } = workspace;
  const [algorithm, setAlgorithm] = useState<RunAlgorithm>(config.algorithm);
  const [objective, setObjective] = useState<RunObjective>(config.objective ?? "distance");
  // Chromium ignores the page language for <input type="date"> and would show MM/DD/YYYY, so the day is typed as GG.AA.YYYY.
  const [dateText, setDateText] = useState(dateLabel(config.service_date));
  const [fuelEnabled, setFuelEnabled] = useState(config.fuel_l_per_100_km != null || config.fuel_price_try_per_l != null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(config.vehicle_ids ?? vehicles.map((vehicle) => vehicle.id)));
  const [errors, setErrors] = useState<ConfigErrors>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const precheck = useMemo(() => {
    const chosen = vehicles.filter((vehicle) => selected.has(vehicle.id));
    const capacity = chosen.reduce((sum, vehicle) => sum + vehicle.capacity_units, 0);
    const demand = deliveries.reduce((sum, delivery) => sum + delivery.demand_units, 0);
    return { chosen: chosen.length, capacity, demand };
  }, [vehicles, deliveries, selected]);

  function toggle(id: string, checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
    if (errors.vehicles) setErrors((previous) => ({ ...previous, vehicles: undefined }));
  }

  function selectAll(all: boolean) {
    setSelected(new Set(all ? vehicles.map((vehicle) => vehicle.id) : []));
    if (errors.vehicles) setErrors((previous) => ({ ...previous, vehicles: undefined }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const limit = Number(data.get("time_limit_seconds"));
    const consumption = fuelEnabled ? parseFuel(String(data.get("fuel_l_per_100_km") ?? "")) : null;
    const price = fuelEnabled ? parseFuel(String(data.get("fuel_price_try_per_l") ?? "")) : null;
    const nextErrors: ConfigErrors = {};
    const serviceDate = parseServiceDate(dateText);
    if (!serviceDate) nextErrors.service_date = "Hizmet gününü GG.AA.YYYY biçiminde girin, örneğin 14.12.2026.";
    if (!Number.isInteger(limit) || limit < 1 || limit > 60) {
      nextErrors.time_limit_seconds = "1 ile 60 arasında bir tam sayı girin.";
    }
    if (vehicles.length > 0 && selected.size === 0) nextErrors.vehicles = "En az bir araç seçin.";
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
      const node = invalid === "vehicles" ? form.querySelector<HTMLElement>("input[data-vehicle]") : form.elements.namedItem(invalid);
      if (node instanceof HTMLElement) node.focus();
      return;
    }

    setBusy(true);
    try {
      // Every vehicle selected is stored as "all" so vehicles added later are included.
      const everyVehicle = vehicles.length === 0 || vehicles.every((vehicle) => selected.has(vehicle.id));
      await onSave({
        algorithm,
        objective,
        service_date: serviceDate!,
        time_limit_seconds: limit,
        fuel_l_per_100_km: consumption,
        fuel_price_try_per_l: price,
        vehicle_ids: everyVehicle ? null : vehicles.filter((vehicle) => selected.has(vehicle.id)).map((vehicle) => vehicle.id),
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
        field === "time_limit_seconds" ? `${formId}-limit-hint` : null,
        errors[field] ? `${fieldId(field)}-error` : null,
      ].filter(Boolean).join(" ") || undefined,
      onChange(event: ChangeEvent<HTMLInputElement>) {
        if (field === "service_date") setDateText(event.currentTarget.value);
        if (errors[field]) setErrors((previous) => ({ ...previous, [field]: undefined }));
      },
    };
  }

  function fieldError(field: ConfigField) {
    return errors[field] && <span className="planning-dialog__field-error" id={`${fieldId(field)}-error`}>{errors[field]}</span>;
  }

  const sequential = algorithm === "sequential";
  const exceeds = precheck.chosen > 0 && precheck.demand > precheck.capacity;

  return (
    <RunDialog title="Optimizasyon ayarları" busy={busy} close={close} size="settings">
      <form id={formId} className="planning-dialog__content" onSubmit={(event) => void save(event)} noValidate>
        <p role="alert" className="planning-dialog__error run-live-region">{error || (Object.values(errors).some(Boolean) ? "İşaretli alanları kontrol edin." : null)}</p>
        <fieldset disabled={busy} className="planning-dialog__editor">
          <legend className="sr-only">Çalışma ayarları</legend>
          <div className="run-config-layout">
          <div className="run-config-column">
          <fieldset className="run-algorithms">
            <legend>Algoritma</legend>
            {(Object.keys(algorithmNames) as RunAlgorithm[]).map((value) => (
              <label key={value} className="run-algorithm-option" data-selected={algorithm === value}>
                <input type="radio" name="algorithm" value={value} checked={algorithm === value}
                  aria-describedby={`${formId}-algorithm-${value}`} onChange={() => setAlgorithm(value)} />
                <span>
                  <strong>{algorithmNames[value]}</strong>
                  <small id={`${formId}-algorithm-${value}`}>{algorithmDescriptions[value]}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="planning-dialog__grid">
            <div className="planning-dialog__field">
              <label htmlFor={`${formId}-objective`}>Hedef</label>
              <select id={`${formId}-objective`} name="objective" value={objective} disabled={sequential}
                aria-describedby={`${formId}-objective-hint`} onChange={(event) => setObjective(event.currentTarget.value as RunObjective)}>
                {(Object.keys(objectiveNames) as RunObjective[]).map((value) => <option key={value} value={value}>{objectiveNames[value]}</option>)}
              </select>
              <p id={`${formId}-objective-hint`} className="planning-dialog__hint">{objectiveEffect[algorithm]}</p>
            </div>
            <div className="planning-dialog__field">
              <label htmlFor={fieldId("time_limit_seconds")}>Çözüm süresi sınırı (saniye)</label>
              <input type="number" inputMode="numeric" min={1} max={60} step={1} required
                defaultValue={config.time_limit_seconds} {...fieldAttributes("time_limit_seconds")} />
              <p id={`${formId}-limit-hint`} className="planning-dialog__hint">
                {sequential || algorithm === "nearest" ? "Bu yöntem anında çalışır, sınır uygulanmaz." : "Daha iyi rota aramak için ayrılan en uzun süre. Çoğu plan birkaç saniyede biter."}
              </p>
              {fieldError("time_limit_seconds")}
            </div>
          </div>
          <div className="planning-dialog__field">
            <label htmlFor={fieldId("service_date")}>Hizmet günü</label>
            <input type="text" inputMode="numeric" autoComplete="off" required maxLength={10} placeholder="GG.AA.YYYY" value={dateText}
              {...fieldAttributes("service_date")} />
            <p id={`${formId}-timezone`} className="planning-dialog__hint">
              Biçim GG.AA.YYYY, örneğin 14.12.2026 · Europe/Istanbul saat dilimi
            </p>
            {fieldError("service_date")}
          </div>
          </div>
          <div className="run-config-column">
          <fieldset className="planning-dialog__group" aria-describedby={errors.vehicles ? `${fieldId("vehicles")}-error` : `${formId}-vehicles-hint`}>
            <legend>Araçlar</legend>
            {(droppedVehicleIds.length > 0 || selectionReset) && <p className="planning-dialog__note">
              {selectionReset ?
                "Kayıtlı araç seçimindeki araçların hiçbiri planda yok. Tüm araçlar seçili açıldı." :
                `Kayıtlı seçimdeki ${droppedVehicleIds.length} araç planda yok ve çıkarıldı: ${droppedVehicleIds.join(", ")}.`}
            </p>}
            {vehicles.length === 0 ? <p className="planning-dialog__hint">Planda araç yok. Önce Araçlar bölümünden araç ekleyin.</p> : <>
              <div className="run-vehicle-actions">
                <span id={`${formId}-vehicles-hint`} className="planning-dialog__hint">
                  <strong>{number.format(precheck.chosen)}</strong>/{number.format(vehicles.length)} araç seçili. Seçilmeyen araç bu çalışmada rota almaz.
                </span>
                <button type="button" className="small-action" onClick={() => selectAll(true)}>Tümünü seç</button>
                <button type="button" className="small-action" onClick={() => selectAll(false)}>Seçimi temizle</button>
              </div>
              <div className="run-vehicle-scroll" role="region" aria-label="Araç listesi" tabIndex={0}>
                <table className="run-vehicle-table">
                  <caption className="sr-only">Çalışmada kullanılacak araçlar</caption>
                  <thead><tr><th scope="col">Seç</th><th scope="col">Araç</th><th scope="col">Kapasite</th><th scope="col">Vardiya</th><th scope="col">Çalışma sınırı</th></tr></thead>
                  <tbody>
                    {vehicles.map((vehicle, index) => <tr key={vehicle.id} data-selected={selected.has(vehicle.id)}>
                      <td><input type="checkbox" data-vehicle={index === 0 ? "first" : undefined} checked={selected.has(vehicle.id)}
                        aria-label={`${vehicle.name} (${vehicle.id}) çalışmaya dahil`}
                        onChange={(event) => toggle(vehicle.id, event.currentTarget.checked)} /></td>
                      <th scope="row"><span>{vehicle.name}</span>{!vehicle.name.includes(vehicle.id) && <small className="run-id"> {vehicle.id}</small>}</th>
                      <td>{number.format(vehicle.capacity_units)} birim</td>
                      <td>{clock(vehicle.shift_start_seconds)}–{clock(vehicle.shift_end_seconds)}</td>
                      <td>{formatDuration(vehicle.max_work_seconds)}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
              {fieldError("vehicles")}
            </>}
          </fieldset>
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
            <p className="planning-dialog__hint">
              Araç başına değil, bu çalışma için tek bir filo varsayımıdır. Değer girmezseniz yakıt ve maliyet hesaplanmaz.
              Sonuç “Tahmini” olarak işaretlenir. Planlanan yol mesafesinden hesaplanır, ölçülmüş tüketim değildir.
            </p>
          </fieldset>
          </div>
          </div>
        </fieldset>
      </form>
      <div className="run-precheck" data-warning={exceeds || precheck.chosen === 0}>
        <strong>Ön kontrol</strong>
        <span>{number.format(precheck.chosen)}/{number.format(vehicles.length)} araç</span>
        <span>Kapasite {number.format(precheck.capacity)} birim</span>
        <span>Talep {number.format(precheck.demand)} birim</span>
        <span>{number.format(deliveries.length)} teslimat</span>
        <span role="status" className="run-precheck__alerts">
          {precheck.chosen === 0 && vehicles.length > 0 && <span className="run-precheck__warning">Araç seçilmedi.</span>}
          {exceeds && <span className="run-precheck__warning">Toplam talep seçili araç kapasitesini aşıyor. Bazı teslimatlar atanamaz.</span>}
          {deliveries.length === 0 && <span className="run-precheck__warning">Teslimat yok.</span>}
        </span>
      </div>
      <footer className="planning-dialog__footer">
        <button type="button" onClick={close} disabled={busy}>Vazgeç</button>
        <button className="planning-dialog__primary" type="submit" form={formId} disabled={busy}>
          {busy ? "Kaydediliyor…" : "Ayarları kaydet"}
        </button>
      </footer>
    </RunDialog>
  );
}

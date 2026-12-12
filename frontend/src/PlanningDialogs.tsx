import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { ApiError, clock, decimalText, formatCoordinates, request } from "./planning-api";
import type { Delivery, Depot, ResourceKind, Vehicle, Workspace } from "./planning-api";
import "./dialogs.css";

type Resource = Delivery | Depot | Vehicle;
type ChangeHandler = (message: string) => void | Promise<void>;

type DialogActions = {
  close: () => void;
  onChanged: ChangeHandler;
};

type ResourceDialogProps = DialogActions & {
  kind: ResourceKind;
  record?: Resource;
  workspace: Workspace;
};

const RESOURCE_NAMES = { deliveries: "Teslimat", depots: "Depo", vehicles: "Araç" };
const IMPORT_LIMIT = 2 * 1024 * 1024;
const DELIVERY_FIELDS = "id,name,longitude,latitude,demand_units,service_seconds,window_start_seconds,window_end_seconds";

function Modal({ title, close, busy, className = "", children }: {
  title: string;
  close: () => void;
  busy: boolean;
  className?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleElement = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    element.showModal();
    titleElement.current?.focus();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog ref={dialog} className={`planning-dialog ${className}`} aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}>
      <header className="planning-dialog__header">
        <h2 ref={titleElement} id={titleId} tabIndex={-1}>{title}</h2>
      </header>
      {children}
    </dialog>
  );
}

function OperationError({ message }: { message: string }) {
  const target = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (message) target.current?.focus();
  }, [message]);
  return <p ref={target} className="planning-dialog__error" role="alert" tabIndex={-1}>{message}</p>;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message !== "Failed to fetch" ? error.message : fallback;
}

function formatTime(seconds: number) {
  const minutes = clock(seconds);
  const remainder = seconds % 60;
  return remainder ? `${minutes}:${String(remainder).padStart(2, "0")}` : minutes;
}

function parseTime(value: string) {
  const match = /^(\d{2}):([0-5]\d)(?::([0-5]\d))?$/.exec(value.trim());
  if (!match) return NaN;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0);
  return seconds <= 86400 ? seconds : NaN;
}

function parseDecimal(value: string) {
  const trimmed = value.trim();
  return /^-?\d+(?:[.,]\d+)?(?:e[+-]?\d+)?$/i.test(trimmed) ? Number(trimmed.replace(",", ".")) : NaN;
}

/** Durations are typed in minutes and sent to the API as whole seconds. */
function minutesText(seconds: number) {
  return decimalText(Number((seconds / 60).toFixed(3)));
}

function parseInteger(value: string) {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
}

type Field = {
  name: string;
  label: string;
  initial: string;
  type?: "integer" | "decimal" | "time" | "minutes";
  min?: number;
  max?: number;
  choices?: Depot[];
  readOnly?: boolean;
};

type Group = { label: string; fields: Field[] };
type FieldErrors = Partial<Record<string, string>>;
type Payload = Record<string, number | string>;

function resourceGroups(kind: ResourceKind, record: Resource | undefined, depots: Depot[]): Group[] {
  const groups: Group[] = [{ label: "Kimlik ve ad", fields: [
    { name: "id", label: "Kimlik", initial: record?.id ?? "", readOnly: Boolean(record) },
    { name: "name", label: "Ad", initial: record?.name ?? "" }
  ] }];

  if (kind === "vehicles") {
    const vehicle = record as Vehicle | undefined;
    return [...groups, { label: "Depolar", fields: [
      { name: "start_depot_id", label: "Başlangıç deposu", initial: vehicle?.start_depot_id ?? "", choices: depots },
      { name: "end_depot_id", label: "Bitiş deposu", initial: vehicle?.end_depot_id ?? "", choices: depots },
    ] }, { label: "Kapasite ve vardiya", fields: [
      { name: "capacity_units", label: "Kapasite (birim)", initial: String(vehicle?.capacity_units ?? 1), type: "integer", min: 1, max: 2147483647 },
      { name: "max_work_seconds", label: "En fazla çalışma (dk)", initial: minutesText(vehicle?.max_work_seconds ?? 32400), type: "minutes", min: 1, max: 1440 },
      { name: "shift_start_seconds", label: "Vardiya başlangıcı", initial: formatTime(vehicle?.shift_start_seconds ?? 28800), type: "time" },
      { name: "shift_end_seconds", label: "Vardiya bitişi", initial: formatTime(vehicle?.shift_end_seconds ?? 61200), type: "time" },
    ] }];
  }

  const located = record as Depot | Delivery | undefined;
  groups.push({ label: "Konum · WGS84", fields: [
    { name: "latitude", label: "Enlem", initial: located ? decimalText(located.latitude) : "", type: "decimal", min: -90, max: 90 },
    { name: "longitude", label: "Boylam", initial: located ? decimalText(located.longitude) : "", type: "decimal", min: -180, max: 180 },
  ] });
  if (kind === "deliveries") {
    const delivery = record as Delivery | undefined;
    groups.push({ label: "Teslimat koşulları", fields: [
      { name: "demand_units", label: "Talep (birim)", initial: String(delivery?.demand_units ?? 1), type: "integer", min: 0, max: 2147483647 },
      { name: "service_seconds", label: "Hizmet süresi (dk)", initial: minutesText(delivery?.service_seconds ?? 300), type: "minutes", min: 0, max: 1440 },
      { name: "window_start_seconds", label: "Zaman aralığı başlangıcı", initial: formatTime(delivery?.window_start_seconds ?? 28800), type: "time" },
      { name: "window_end_seconds", label: "Zaman aralığı bitişi", initial: formatTime(delivery?.window_end_seconds ?? 64800), type: "time" },
    ] });
  }
  return groups;
}

function validateField(field: Field, input: string): { value: number | string; error?: string } {
  const value = input.trim();
  if (!value) return { value, error: field.choices ? "Bir depo seçin." : "Bu alanı doldurun." };
  if (field.name === "id" && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) {
    return { value, error: "1–64 karakter kullanın. Kimlik harf veya rakamla başlamalı ve yalnız A–Z, a–z, rakam, nokta, tire veya alt çizgi içermeli." };
  }
  if (field.name === "name" && ([...value].length > 200 || value.includes("\0"))) {
    return { value, error: "Geçerli ve en fazla 200 karakterlik bir ad girin." };
  }
  if (field.choices && !field.choices.some((depot) => depot.id === value)) {
    return { value, error: "Listeden bir depo seçin." };
  }
  if (field.type === "time") {
    const seconds = parseTime(value);
    return { value: seconds, error: Number.isFinite(seconds) ? undefined : "SS:DD biçiminde 00:00 ile 24:00 arasında bir saat girin." };
  }
  if (field.type === "minutes") {
    const minutes = parseDecimal(value);
    if (!Number.isFinite(minutes) || minutes < field.min! || minutes > field.max!) {
      return { value: minutes, error: `${field.min!.toLocaleString("tr-TR")} ile ${field.max!.toLocaleString("tr-TR")} dakika arasında bir değer girin, örneğin 5 veya 4,5.` };
    }
    return { value: Math.round(minutes * 60) };
  }
  if (field.type === "integer" || field.type === "decimal") {
    const number = field.type === "integer" ? parseInteger(value) : parseDecimal(value);
    if (!Number.isFinite(number) || number < field.min! || number > field.max!) {
      const minimum = field.min!.toLocaleString("tr-TR");
      const maximum = field.max!.toLocaleString("tr-TR");
      return { value: number, error: `${minimum} ile ${maximum} arasında ${field.type === "integer" ? "bir tam sayı" : "bir değer"} girin.` };
    }
    return { value: number };
  }
  return { value };
}

function validateResource(kind: ResourceKind, fields: Field[], values: Record<string, string>) {
  const body: Payload = {};
  const errors: FieldErrors = {};
  for (const field of fields) {
    const result = validateField(field, values[field.name]);
    body[field.name] = result.value;
    if (result.error) errors[field.name] = result.error;
  }
  if (kind === "deliveries" && !errors.window_start_seconds && !errors.window_end_seconds &&
      Number(body.window_start_seconds) >= Number(body.window_end_seconds)) {
    errors.window_end_seconds = "Zaman aralığının bitişi başlangıcından sonra olmalı.";
  }
  if (kind === "vehicles" && !errors.shift_start_seconds && !errors.shift_end_seconds) {
    const duration = Number(body.shift_end_seconds) - Number(body.shift_start_seconds);
    if (duration <= 0) errors.shift_end_seconds = "Vardiya bitişi başlangıcından sonra olmalı.";
    if (duration > 0 && !errors.max_work_seconds && Number(body.max_work_seconds) > duration) {
      errors.max_work_seconds = "Çalışma süresi vardiya süresini aşamaz.";
    }
  }
  return { body, errors };
}

const OPERATION_STATUS = {
  save: "Kayıt kaydediliyor.", delete: "Kayıt siliniyor.", snap: "Yol ağında konum aranıyor.",
  refresh: "Güncel plan yükleniyor.", read: "Dosya okunuyor.", preview: "Önizleme hazırlanıyor.", commit: "Teslimatlar aktarılıyor.",
};

function ReferenceList({ vehicles, depots }: { vehicles: Vehicle[]; depots: Depot[] }) {
  const depotName = (id: string) => depots.find((depot) => depot.id === id)?.name ?? id;
  return (
    <ul className="planning-dialog__references">
      {vehicles.map((vehicle) => (
        <li key={vehicle.id}>
          <strong>{vehicle.name}</strong> ({vehicle.id})
          {vehicle.start_depot_id === vehicle.end_depot_id ? ` · başlangıç ve bitiş: ${depotName(vehicle.start_depot_id)}` :
            ` · başlangıç: ${depotName(vehicle.start_depot_id)}, bitiş: ${depotName(vehicle.end_depot_id)}`}
        </li>
      ))}
    </ul>
  );
}

type SnapResult = { status: "snapped" | "unreachable"; point: [number, number] | null; data_date: string | null };

export function ResourceDialog({ kind, record, workspace, close, onChanged }: ResourceDialogProps) {
  const formId = useId();
  const name = RESOURCE_NAMES[kind];
  const [snapshot, setSnapshot] = useState(workspace);
  const groups = resourceGroups(kind, record, snapshot.depots);
  const fields = groups.flatMap((group) => group.fields);
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((field) => [field.name, field.initial])));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<"refresh" | "changed" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [operation, setOperation] = useState<"save" | "delete" | "snap" | "refresh" | null>(null);
  const [candidate, setCandidate] = useState<SnapResult | null>(null);
  const [applied, setApplied] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const returnToDelete = useRef(false);
  const invalidField = useRef<string | null>(null);
  const busy = operation !== null;
  const depotReferences = kind === "depots" && record ? snapshot.vehicles.filter(
    (vehicle) => vehicle.start_depot_id === record.id || vehicle.end_depot_id === record.id
  ) : [];
  const path = record ? `/${kind}/${encodeURIComponent(record.id)}` : `/${kind}`;

  useLayoutEffect(() => {
    if (confirmDelete) backButton.current?.focus();
    else if (returnToDelete.current) deleteButton.current?.focus();
  }, [confirmDelete]);

  useLayoutEffect(() => {
    if (!invalidField.current) return;
    const control = form.current?.elements.namedItem(invalidField.current);
    invalidField.current = null;
    if (control instanceof HTMLElement) control.focus();
  }, [errors]);

  function setField(field: string, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
    setError("");
    if (field === "longitude" || field === "latitude") {
      setCandidate(null);
      setApplied(false);
    }
  }

  function showFieldErrors(next: FieldErrors) {
    invalidField.current = fields.find((field) => next[field.name])?.name ?? null;
    setErrors(next);
  }

  function writeError(failure: unknown, fallback: string) {
    if (failure instanceof ApiError && failure.code === "revision_conflict") {
      setConflict("refresh");
      if (confirmDelete) setConfirmDelete(false);
      setError("Plan başka bir işlemde değişti. Devam etmek için güncel planı yükleyin.");
    } else if (failure instanceof ApiError && failure.code === "depot_in_use") {
      setError(`${failure.message} Aşağıdaki araçların başlangıç veya bitiş deposunu değiştirdikten sonra silin.`);
      setConfirmDelete(false);
      void request<Workspace>("/workspace").then(setSnapshot, () => undefined);
    } else {
      setError(errorMessage(failure, fallback));
    }
    setOperation(null);
  }

  async function refreshSnapshot() {
    setOperation("refresh");
    try {
      const latest = await request<Workspace>("/workspace");
      const currentRecord = record && latest[kind].find(({ id }) => id === record.id);
      const sameRecord = !record || (currentRecord && Object.entries(record).every(
        ([key, value]) => Reflect.get(currentRecord, key) === value
      ));
      if (!sameRecord) {
        setConflict("changed");
        setError("Bu kayıt değiştirildi veya silindi. Girdiğiniz değerleri not edin ve güncel kaydı yeniden açın.");
        void onChanged("Plan verileri güncellendi.");
        return;
      }
      setSnapshot(latest);
      setConflict(null);
      setError("");
    } catch (failure) {
      setError(errorMessage(failure, "Güncel plan yüklenemedi. Yeniden deneyin."));
    } finally {
      setOperation(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || conflict) return;
    const result = validateResource(kind, fields, values);
    setError("");
    if (Object.keys(result.errors).length > 0) {
      showFieldErrors(result.errors);
      return;
    }

    setOperation("save");
    try {
      await request(path, {
        method: record ? "PUT" : "POST",
        headers: { "X-Workspace-Revision": String(snapshot.revision) },
        body: JSON.stringify(result.body),
      });
    } catch (failure) {
      writeError(failure, "Kayıt kaydedilemedi. Yeniden deneyin.");
      return;
    }
    void onChanged(`${name} kaydedildi.`);
    close();
  }

  async function remove() {
    setError("");
    setOperation("delete");
    try {
      await request(path, { method: "DELETE", headers: { "X-Workspace-Revision": String(snapshot.revision) } });
    } catch (failure) {
      writeError(failure, "Kayıt silinemedi. Yeniden deneyin.");
      return;
    }
    void onChanged(`${name} silindi.`);
    close();
  }

  async function snap() {
    const coordinateFields = fields.filter(({ type }) => type === "decimal");
    const coordinateErrors: FieldErrors = {};
    const point: Payload = {};
    for (const field of coordinateFields) {
      const validation = validateField(field, values[field.name]);
      point[field.name] = validation.value;
      if (validation.error) coordinateErrors[field.name] = validation.error;
    }
    setError("");
    if (Object.keys(coordinateErrors).length > 0) {
      showFieldErrors(coordinateErrors);
      return;
    }
    setCandidate(null);
    setApplied(false);
    setOperation("snap");
    try {
      setCandidate(await request<SnapResult>("/routing/snap", { method: "POST", body: JSON.stringify(point) }));
    } catch (failure) {
      setError(errorMessage(failure, "Yol ağına ulaşılamadı. Girilen konumu kullanabilirsiniz."));
    } finally {
      setOperation(null);
    }
  }

  function applyCandidate() {
    if (!candidate?.point) return;
    const [longitude, latitude] = candidate.point;
    setField("latitude", decimalText(latitude));
    setField("longitude", decimalText(longitude));
    setApplied(true);
    const control = form.current?.elements.namedItem("latitude");
    if (control instanceof HTMLElement) control.focus();
  }

  function cancel() {
    if (!confirmDelete) {
      close();
      return;
    }
    returnToDelete.current = true;
    setError("");
    setConfirmDelete(false);
  }

  if (confirmDelete) {
    return (
      <Modal title={`${name} kaydını sil`} close={cancel} busy={busy}>
        <div className="planning-dialog__content">
          <OperationError message={error} />
          <p role="status" className="sr-only">{operation ? OPERATION_STATUS[operation] : ""}</p>
          <p><strong>{record?.name}</strong> ({record?.id}) çalışma alanından kaldırılacak. Bu işlem geri alınamaz.</p>
        </div>
        <footer className="planning-dialog__footer">
          <button ref={backButton} type="button" onClick={cancel} disabled={busy}>Geri dön</button>
          <button className="planning-dialog__danger" type="button" onClick={() => void remove()} disabled={busy}>
            {operation === "delete" ? "Siliniyor…" : "Kaydı sil"}
          </button>
        </footer>
      </Modal>
    );
  }

  return (
    <Modal title={`${name} ${record ? "düzenle" : "ekle"}`} close={cancel} busy={busy}>
      <form ref={form} id={formId} noValidate onSubmit={(event) => void save(event)} className="planning-dialog__content">
        <OperationError message={error} />
        <p role="status" className="sr-only">{operation ? OPERATION_STATUS[operation] : ""}</p>
        {conflict === "refresh" ? <div>
          <button type="button" disabled={busy} onClick={() => void refreshSnapshot()}>
            {operation === "refresh" ? "Plan yükleniyor…" : "Güncel planı yükle"}
          </button>
        </div> : null}
        <p className="planning-dialog__error" role="alert">{Object.values(errors).some(Boolean) ? "İşaretli alanları kontrol edin." : ""}</p>
        {kind === "vehicles" && !snapshot.depots.length ? <p className="planning-dialog__note">Araç eklemek için önce en az bir depo ekleyin.</p> : null}
        <fieldset className="planning-dialog__editor" disabled={busy}>
          <legend className="sr-only">Kayıt alanları</legend>
          {groups.map((group) => (
            <fieldset key={group.label} className="planning-dialog__group">
              <legend>{group.label}</legend>
              <div className="planning-dialog__grid">
                {group.fields.map((field) => {
                  const id = `${formId}-${field.name}`;
                  const errorId = `${id}-error`;
                  const fieldError = errors[field.name];
                  const common = {
                    id, name: field.name, value: values[field.name], required: true,
                    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setField(field.name, event.currentTarget.value),
                    "aria-invalid": fieldError ? true : undefined,
                    "aria-describedby": fieldError ? errorId : undefined,
                  };
                  return (
                    <div key={field.name} className="planning-dialog__field">
                      <label htmlFor={id}>{field.label}</label>
                      {field.choices ? (
                        <select {...common}>
                          <option value="">Depo seçin</option>
                          {field.choices.map((depot) => <option key={depot.id} value={depot.id}>{depot.name} ({depot.id})</option>)}
                        </select>
                      ) : (
                        <input {...common} readOnly={field.readOnly}
                          inputMode={field.type === "integer" ? "numeric" : field.type === "decimal" || field.type === "minutes" ? "decimal" : undefined}
                          placeholder={field.type === "time" ? "SS:DD" : undefined}
                          autoComplete="off" spellCheck={false} />
                      )}
                      {fieldError ? <span id={errorId} className="planning-dialog__field-error">{fieldError}</span> : null}
                    </div>
                  );
                })}
              </div>
              {group.fields.some(({ type }) => type === "time") ? <p className="planning-dialog__hint">Saatler Türkiye saatiyle SS:DD biçimindedir. Gün sonu için 24:00 kullanılabilir.</p> : null}
              {group.label === "Kapasite ve vardiya" ? <p className="planning-dialog__hint">Çalışma süresi dakika cinsindendir. Yakıt tüketimi çalışma ayarlarında filo için girilir.</p> : null}
              {group.label === "Teslimat koşulları" ? <p className="planning-dialog__hint">Hizmet süresi dakika cinsindendir, örneğin 5 veya 4,5.</p> : null}
              {group.label === "Konum · WGS84" ? <p className="planning-dialog__hint">Önce enlem, sonra boylam. Ondalık ayırıcı olarak virgül veya nokta kullanılabilir.</p> : null}
              {group.fields.some(({ name }) => name === "longitude") ? (
                <div className="planning-dialog__snap">
                  <button type="button" onClick={() => void snap()} disabled={busy}>{operation === "snap" ? "Yol ağı aranıyor…" : "Yol ağında konum ara"}</button>
                  <div role="status">
                    {candidate?.status === "unreachable" ? <p>Yakında erişilebilir yol noktası bulunamadı. Girilen konum korundu.</p> : null}
                    {candidate?.point ? (
                      <div className="planning-dialog__note">
                        <p>Yol ağı adayı: {formatCoordinates(candidate.point[1], candidate.point[0])}. {candidate.data_date ? `Yol verisi ${candidate.data_date.split("-").reverse().join(".")}.` : ""}</p>
                        <button type="button" onClick={applyCandidate}>Aday konumu kullan</button>
                      </div>
                    ) : null}
                    {applied ? <p>Aday konum forma alındı. Kaydettiğinizde uygulanır.</p> : null}
                  </div>
                </div>
              ) : null}
            </fieldset>
          ))}
        </fieldset>
        {depotReferences.length > 0 ? (
          <div id={`${formId}-references`} className="planning-dialog__note">
            <p>Bu depo {depotReferences.length} araç tarafından kullanılıyor, bu yüzden silinemez. Silmek için bu araçların başlangıç veya bitiş deposunu değiştirin.</p>
            <ReferenceList vehicles={depotReferences} depots={snapshot.depots} />
          </div>
        ) : null}
      </form>
      <footer className="planning-dialog__footer">
        {record ? <button ref={deleteButton} className="planning-dialog__delete" type="button" onClick={() => {
          setError("");
          setConfirmDelete(true);
        }} disabled={busy || Boolean(conflict) || depotReferences.length > 0}
          aria-describedby={depotReferences.length > 0 ? `${formId}-references` : undefined}>Sil</button> : null}
        <button type="button" onClick={cancel} disabled={busy}>Vazgeç</button>
        <button className="planning-dialog__primary" type="submit" form={formId} disabled={busy || Boolean(conflict) || (kind === "vehicles" && !snapshot.depots.length)}>
          {operation === "save" ? "Kaydediliyor…" : "Kaydet"}
        </button>
      </footer>
    </Modal>
  );
}

type ImportFormat = "csv" | "geojson";
type ImportPayload = { format: ImportFormat; content: string };
type ImportStatus = "valid" | "duplicate" | "invalid";
type ImportResult = {
  rows: { row: number; id: string | null; status: ImportStatus; message: string | null }[];
  valid_count: number;
  imported_count: number;
};

const ROW_STATUS = { valid: "Geçerli", duplicate: "Yinelenen", invalid: "Geçersiz" };
const ROW_GLYPH = { valid: "✓", duplicate: "◆", invalid: "✕" };
const ROW_HINT = {
  valid: "Aktarılacak.",
  duplicate: "Bu kimlik dosyada veya planda zaten var. Satır atlanır.",
  invalid: "Alanlar geçersiz. Satır aktarılmaz.",
};

export function ImportDialog({ close, onChanged }: DialogActions) {
  const id = useId();
  const [format, setFormat] = useState<ImportFormat>("csv");
  const [fileName, setFileName] = useState("");
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState<{ input: ImportPayload; result: ImportResult } | null>(null);
  const [committed, setCommitted] = useState(false);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [error, setError] = useState("");
  const [operation, setOperation] = useState<"read" | "preview" | "commit" | null>(null);
  const busy = operation !== null;
  const result = preview?.result;
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const resultSummary = useRef<HTMLParagraphElement>(null);
  const returnToEditor = useRef(false);

  useLayoutEffect(() => {
    if (result) resultSummary.current?.focus();
    else if (returnToEditor.current) {
      editor.current?.focus();
      returnToEditor.current = false;
    }
  }, [result]);

  function clearPreview() {
    setPreview(null);
    setCommitted(false);
    setIssuesOnly(false);
    setError("");
  }

  async function readFile(file: File) {
    clearPreview();
    if (file.size > IMPORT_LIMIT) {
      if (fileInput.current) fileInput.current.value = "";
      setFileName("");
      setError("Dosya 2 MiB sınırını aşıyor. Teslimat verisi alanı korundu. Daha küçük bir dosya seçin.");
      return;
    }
    setOperation("read");
    try {
      const data = await file.text();
      if (/\.(geojson|json)$/i.test(file.name)) setFormat("geojson");
      else if (/\.csv$/i.test(file.name)) setFormat("csv");
      setFileName(file.name);
      setContent(data);
    } catch {
      if (fileInput.current) fileInput.current.value = "";
      setFileName("");
      setError("Dosya okunamadı. Yeniden dosya seçin veya veriyi yapıştırın.");
    } finally {
      setOperation(null);
    }
  }

  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearPreview();
    if (!content.trim()) {
      setError("Bir dosya seçin veya teslimat verisini yapıştırın.");
      return;
    }
    if (new TextEncoder().encode(content).length > IMPORT_LIMIT) {
      setError("Teslimat verisi 2 MiB sınırını aşıyor.");
      return;
    }
    const input = { format, content };
    setOperation("preview");
    try {
      const result = await request<ImportResult>("/imports/preview", { method: "POST", body: JSON.stringify(input) });
      setPreview({ input, result });
    } catch (failure) {
      setError(errorMessage(failure, "Önizleme hazırlanamıyor. Yeniden deneyin."));
    } finally {
      setOperation(null);
    }
  }

  async function commit() {
    if (!preview) return;
    setError("");
    setOperation("commit");
    try {
      const result = await request<ImportResult>("/imports/commit", { method: "POST", body: JSON.stringify(preview.input) });
      const message = `${result.imported_count} teslimat aktarıldı.`;
      void onChanged(message);
      if (result.imported_count === preview.result.valid_count && result.rows.length === result.imported_count) {
        close();
      } else {
        setPreview({ input: preview.input, result });
        setCommitted(true);
      }
    } catch (failure) {
      setError(errorMessage(failure, "Teslimatlar aktarılamadı. Önizlemeyi yeniden deneyebilir veya geçerli satırları aktarabilirsiniz."));
    } finally {
      setOperation(null);
    }
  }

  return (
    <Modal title="Teslimatları içe aktar" close={close} busy={busy} className="planning-dialog--import">
      <form id={id} className="planning-dialog__content" onSubmit={(event) => void inspect(event)}>
        <OperationError message={error} />
        {/* Always mounted: operation progress and the chosen file are announced from this one region. */}
        <p role="status" className="sr-only">{operation ? OPERATION_STATUS[operation] : fileName ? `Dosya seçildi: ${fileName}.` : ""}</p>
        {!result ? (
          <>
            <p>CSV veya WGS84 GeoJSON yükleyin. En fazla 500 satır ve 2 MiB aktarılabilir.</p>
            <div className="planning-dialog__grid">
              <div className="planning-dialog__field">
                <label htmlFor={`${id}-format`}>Dosya biçimi</label>
                <select id={`${id}-format`} value={format} disabled={busy} onChange={(event) => {
                  setFormat(event.currentTarget.value === "geojson" ? "geojson" : "csv");
                  clearPreview();
                }}>
                  <option value="csv">CSV</option>
                  <option value="geojson">GeoJSON</option>
                </select>
              </div>
              <div className="planning-dialog__field">
                <label htmlFor={`${id}-file`}>Teslimat dosyası</label>
                <div className="planning-dialog__file">
                  <span aria-hidden="true">Dosya seç</span>
                  <p id={`${id}-filename`}>{operation === "read" ? "Dosya okunuyor…" : fileName || "Dosya seçilmedi"}</p>
                  <input ref={fileInput} id={`${id}-file`} type="file" accept=".csv,.geojson,.json" disabled={busy}
                    aria-describedby={`${id}-filename`} onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (file) void readFile(file);
                    }} />
                </div>
              </div>
            </div>
            <div className="planning-dialog__field">
              <label htmlFor={`${id}-content`}>Teslimat verisi</label>
              <textarea ref={editor} id={`${id}-content`} value={content} rows={4} disabled={busy} spellCheck={false} onChange={(event) => {
                if (fileInput.current) fileInput.current.value = "";
                setFileName("");
                setContent(event.currentTarget.value);
                clearPreview();
              }} />
            </div>
            <details className="planning-dialog__format">
              <summary>{format === "csv" ? "CSV sütunları" : "GeoJSON alanları"}</summary>
              {format === "csv" ? <p><code>{DELIVERY_FIELDS}</code></p> : (
                <p><code>FeatureCollection</code> içinde <code>Point</code> kullanın.
                  Koordinat sırası <code>[boylam, enlem]</code>. <code>properties</code> alanları
                  <code> id, name, demand_units, service_seconds, window_start_seconds, window_end_seconds</code>.
                </p>
              )}
              <p>Zaman aralığı değerlerini plan gününün gece yarısından itibaren saniye olarak girin.</p>
            </details>
          </>
        ) : null}
        {result ? (
          <section className="planning-dialog__preview" aria-label="Aktarım sonucu">
            <p ref={resultSummary} tabIndex={-1}>
              {committed ? `${result.imported_count} teslimat aktarıldı.` : `${result.valid_count} geçerli satır.`}
              {" "}{result.rows.filter((row) => row.status === "duplicate").length} yinelenen,{" "}
              {result.rows.filter((row) => row.status === "invalid").length} geçersiz.
            </p>
            {!committed && result.valid_count === 0 ? <p>Aktarılacak satır yok. Veriyi düzeltin ve yeniden önizleyin.</p> : null}
            <p className="planning-dialog__hint">Satır numaraları dosyadaki satırlara karşılık gelir. CSV dosyasında ilk satır başlıktır.</p>
            {result.rows.some((row) => row.status !== "valid") ? (
              <label className="planning-dialog__check">
                <input type="checkbox" checked={issuesOnly} onChange={(event) => setIssuesOnly(event.currentTarget.checked)} />
                <span>Yalnız yinelenen ve geçersiz satırları göster ({result.rows.filter((row) => row.status !== "valid").length})</span>
              </label>
            ) : null}
            {result.rows.length > 0 ? (
              <table>
                <caption className="sr-only">Aktarım satırlarının doğrulama durumu</caption>
                <thead><tr><th scope="col">Dosya satırı</th><th scope="col">Kimlik</th><th scope="col">Durum</th></tr></thead>
                <tbody>{result.rows.filter((row) => !issuesOnly || row.status !== "valid").map((row) => (
                  <tr key={row.row} data-status={row.status}>
                    <td>{row.row}</td>
                    <td>{row.id ?? "—"}</td>
                    <td>
                      <strong><span aria-hidden="true">{ROW_GLYPH[row.status]} </span>{ROW_STATUS[row.status]}</strong>
                      <span>{row.message ?? ROW_HINT[row.status]}</span>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            ) : null}
          </section>
        ) : null}
      </form>
      <footer className="planning-dialog__footer">
        <button type="button" onClick={close} disabled={busy}>{committed ? "Kapat" : "Vazgeç"}</button>
        {result ? (
          <button type="button" disabled={busy} onClick={() => {
            returnToEditor.current = true;
            clearPreview();
          }}>Veriyi düzenle</button>
        ) : (
          <button className="planning-dialog__primary" type="submit" form={id} disabled={busy}>
            {operation === "preview" ? "Önizleniyor…" : "Önizle"}
          </button>
        )}
        {result && !committed && result.valid_count > 0 ? (
          <button className="planning-dialog__primary" type="button" onClick={() => void commit()} disabled={busy}>
            {operation === "commit" ? "Aktarılıyor…" : "Geçerli satırları aktar"}
          </button>
        ) : null}
      </footer>
    </Modal>
  );
}

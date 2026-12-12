import { useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { clock, number } from "./planning-api";
import type { Delivery, Depot, ResourceKind, Source, Vehicle, Workspace } from "./planning-api";
import { formatDuration, routeColor, routeName, runStatusNames, unassignedReasonNames } from "./runs-api";
import type { RunRecord, RunRoute } from "./runs-api";
import "./tables.css";

export type ResourceTableProps = {
  kind: ResourceKind;
  workspace: Workspace;
  run: RunRecord | null;
  selectedId: string | null;
  onSelect(id: string, trigger?: HTMLElement): void;
  onEdit(id: string): void;
  onAdd(): void;
  onShowOnMap?(id: string): void;
  /** Optional: delivery import entry point shown in the empty state. */
  onImport?(): void;
};

/** Fields added by the Phase 3 contract. Typed defensively because older runs may not carry them. */
type RouteUsage = { load_utilization?: number | null; work_utilization?: number | null };
type ScopedResult = { requested_vehicle_ids?: readonly string[] | null };

const NAMES = {
  deliveries: { singular: "Teslimat", plural: "Teslimatlar", article: "teslimat" },
  vehicles: { singular: "Araç", plural: "Araçlar", article: "araç" },
  depots: { singular: "Depo", plural: "Depolar", article: "depo" },
} as const;

const SOURCE_LABEL: Record<Source, string> = { synthetic: "Örnek", import: "İçe aktarılan", manual: "Elle" };
const collator = new Intl.Collator("tr-TR", { numeric: true, sensitivity: "base" });
const coordinate = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 5, maximumFractionDigits: 5 });
const percent = (value: number | null | undefined) => value == null ? null : `%${number.format(value * 100)}`;

type Tone = "ok" | "warn" | "muted";
type Status = {
  group: string;
  tone: Tone;
  glyph: string;
  label: string;
  detail?: string;
  routeIndex?: number;
  rank: number;
};

type Row = { id: string; name: string; source: Source; status: Status };
type Cell = ReactNode;
type Column<T> = {
  key: string;
  label: string;
  /** Narrow columns stay visible below 48rem; the rest move into the row disclosure. */
  narrow?: boolean;
  numeric?: boolean;
  /** Long text (for example depot names) wraps inside a bounded column instead of widening the table. */
  wrap?: boolean | "wide";
  sort(row: T): string | number | null;
  cell(row: T): Cell;
};

type Spec<T extends Row> = {
  columns: Column<T>[];
  statusLabel: string | null;
  statusFilters: { value: string; label: string }[];
  rows: T[];
};

function RouteChip({ index, children }: { index: number; children: ReactNode }) {
  return <span className="rt-route">
    <i className="rt-swatch" style={{ backgroundColor: routeColor(index) }} aria-hidden="true" />{children}
  </span>;
}

function StatusCell({ status }: { status: Status }) {
  const text = <span className="rt-status" data-tone={status.tone}>
    <span className="rt-status__main"><span className="rt-glyph" aria-hidden="true">{status.glyph}</span><span>{status.label}</span></span>
    {status.detail ? <small>{status.detail}</small> : null}
  </span>;
  return status.routeIndex === undefined ? text : <RouteChip index={status.routeIndex}>{text}</RouteChip>;
}

function runState(run: RunRecord | null, workspace: Workspace) {
  if (!run) return { kind: "none" as const };
  if (run.revision !== workspace.revision) return { kind: "stale" as const };
  if (!run.result) return { kind: "pending" as const, label: runStatusNames[run.status] };
  return { kind: "ready" as const, result: run.result };
}

function unknownStatus(state: ReturnType<typeof runState>): Status {
  if (state.kind === "stale") {
    return { group: "unknown", tone: "warn", glyph: "!", label: "Plan değişti", detail: "Son çalışma eski plana ait.", rank: 4 };
  }
  if (state.kind === "pending") {
    return { group: "unknown", tone: "muted", glyph: "…", label: state.label, rank: 3 };
  }
  return { group: "unknown", tone: "muted", glyph: "–", label: "Çalışma yok", rank: 5 };
}

function deliveryStatuses(workspace: Workspace, run: RunRecord | null): Map<string, Status> {
  const state = runState(run, workspace);
  const statuses = new Map<string, Status>();
  for (const delivery of workspace.deliveries) {
    if (state.kind !== "ready") {
      statuses.set(delivery.id, unknownStatus(state));
      continue;
    }
    const { result } = state;
    const routeIndex = result.routes.findIndex((route) => route.stops.some((stop) => stop.delivery_id === delivery.id));
    if (routeIndex >= 0) {
      const stop = result.routes[routeIndex].stops.findIndex((item) => item.delivery_id === delivery.id) + 1;
      statuses.set(delivery.id, {
        group: "assigned", tone: "ok", glyph: "✓", routeIndex, rank: routeIndex * 1000 + stop,
        label: `Atandı · ${routeName(routeIndex)} · ${stop}. durak`,
      });
      continue;
    }
    const issue = result.unassigned.find((item) => item.delivery_id === delivery.id);
    if (issue) {
      statuses.set(delivery.id, {
        group: "unassigned", tone: "warn", glyph: "◆", rank: 100_000,
        label: "Atanamadı", detail: unassignedReasonNames[issue.reason] ?? unassignedReasonNames.unknown,
      });
      continue;
    }
    statuses.set(delivery.id, {
      group: "unknown", tone: "muted", glyph: "–", rank: 200_000,
      label: "Çalışma kapsamında değil",
    });
  }
  return statuses;
}

function vehicleStatuses(workspace: Workspace, run: RunRecord | null) {
  const state = runState(run, workspace);
  const statuses = new Map<string, Status & { route?: RunRoute & RouteUsage }>();
  for (const vehicle of workspace.vehicles) {
    if (state.kind !== "ready") {
      statuses.set(vehicle.id, unknownStatus(state));
      continue;
    }
    const { result } = state;
    const routeIndex = result.routes.findIndex((route) => route.vehicle_id === vehicle.id);
    if (routeIndex >= 0) {
      const route = result.routes[routeIndex];
      statuses.set(vehicle.id, {
        group: "route", tone: "ok", glyph: "✓", routeIndex, rank: routeIndex, route,
        label: `${routeName(routeIndex)} · ${route.stops.length} durak`,
      });
      continue;
    }
    const requested = (result as ScopedResult).requested_vehicle_ids;
    if (requested && !requested.includes(vehicle.id)) {
      statuses.set(vehicle.id, { group: "not_selected", tone: "muted", glyph: "–", label: "Seçilmedi", rank: 1000 });
    } else {
      statuses.set(vehicle.id, { group: "unused", tone: "muted", glyph: "–", label: "Bu çalışmada kullanılmadı", rank: 900 });
    }
  }
  return statuses;
}

function Location({ record }: { record: Depot }) {
  return <span className="rt-mono">{coordinate.format(record.latitude)} K · {coordinate.format(record.longitude)} D</span>;
}

function sourceColumn<T extends Row>(): Column<T> {
  return { key: "source", label: "Kaynak", sort: (row) => SOURCE_LABEL[row.source], cell: (row) => SOURCE_LABEL[row.source] };
}

function idColumns<T extends Row>(): Column<T>[] {
  return [
    { key: "id", label: "Kimlik", narrow: true, sort: (row) => row.id, cell: (row) => <span className="rt-mono">{row.id}</span> },
    { key: "name", label: "Ad", narrow: true, sort: (row) => row.name, cell: (row) => row.name },
  ];
}

type DeliveryRow = Row & { record: Delivery };
type VehicleRow = Row & { record: Vehicle; route?: RunRoute & RouteUsage; depotNames: [string, string] };
type DepotRow = Row & { record: Depot; linked: Vehicle[]; starts: Vehicle[]; ends: Vehicle[] };

function deliverySpec(workspace: Workspace, run: RunRecord | null): Spec<DeliveryRow> {
  const statuses = deliveryStatuses(workspace, run);
  const rows = workspace.deliveries.map((record) => ({
    id: record.id, name: record.name, source: record.source, record, status: statuses.get(record.id)!,
  }));
  return {
    rows,
    statusLabel: "Atama durumu",
    statusFilters: [
      { value: "assigned", label: "Atandı" }, { value: "unassigned", label: "Atanamadı" },
      { value: "unknown", label: "Çalışma yok / geçersiz" },
    ],
    columns: [
      ...idColumns<DeliveryRow>(),
      { key: "location", label: "Konum", sort: (row) => row.record.latitude, cell: (row) => <Location record={row.record} /> },
      { key: "demand", label: "Talep", numeric: true, sort: (row) => row.record.demand_units, cell: (row) => number.format(row.record.demand_units) },
      { key: "service", label: "Hizmet süresi", numeric: true, sort: (row) => row.record.service_seconds, cell: (row) => formatDuration(row.record.service_seconds) },
      {
        key: "window", label: "Zaman aralığı", sort: (row) => row.record.window_start_seconds,
        cell: (row) => <span className="rt-nowrap">{clock(row.record.window_start_seconds)}–{clock(row.record.window_end_seconds)}</span>,
      },
      sourceColumn<DeliveryRow>(),
      {
        key: "status", label: "Atama durumu", narrow: true, sort: (row) => row.status.group === "unknown" ? 300_000 + row.status.rank : row.status.rank,
        cell: (row) => <StatusCell status={row.status} />,
      },
    ],
  };
}

function vehicleSpec(workspace: Workspace, run: RunRecord | null): Spec<VehicleRow> {
  const statuses = vehicleStatuses(workspace, run);
  const depotName = (id: string) => workspace.depots.find((depot) => depot.id === id)?.name ?? `${id} (kayıt yok)`;
  const rows = workspace.vehicles.map((record) => {
    const status = statuses.get(record.id)!;
    return {
      id: record.id, name: record.name, source: record.source, record, status, route: status.route,
      depotNames: [depotName(record.start_depot_id), depotName(record.end_depot_id)] as [string, string],
    };
  });
  const usage = (row: VehicleRow, field: keyof RouteUsage): Cell => {
    const value = percent(row.route?.[field]);
    if (row.status.group === "route" && value) return value;
    return <span className="rt-muted">{row.status.group === "unknown" && row.status.label === "Plan değişti" ? "Plan değişti" : "Veri yok"}</span>;
  };
  return {
    rows,
    statusLabel: "Atama durumu",
    statusFilters: [
      { value: "route", label: "Rota aldı" }, { value: "unused", label: "Bu çalışmada kullanılmadı" },
      { value: "not_selected", label: "Seçilmedi" }, { value: "unknown", label: "Çalışma yok / geçersiz" },
    ],
    columns: [
      ...idColumns<VehicleRow>(),
      { key: "capacity", label: "Kapasite (birim)", numeric: true, sort: (row) => row.record.capacity_units, cell: (row) => number.format(row.record.capacity_units) },
      {
        key: "shift", label: "Vardiya", sort: (row) => row.record.shift_start_seconds,
        cell: (row) => <span className="rt-nowrap">{clock(row.record.shift_start_seconds)}–{clock(row.record.shift_end_seconds)}</span>,
      },
      { key: "work", label: "Azami çalışma", numeric: true, sort: (row) => row.record.max_work_seconds, cell: (row) => formatDuration(row.record.max_work_seconds) },
      { key: "start", label: "Başlangıç deposu", wrap: true, sort: (row) => row.depotNames[0], cell: (row) => row.depotNames[0] },
      { key: "end", label: "Bitiş deposu", wrap: true, sort: (row) => row.depotNames[1], cell: (row) => row.depotNames[1] },
      sourceColumn<VehicleRow>(),
      {
        key: "status", label: "Atama durumu", narrow: true, wrap: "wide", sort: (row) => row.status.rank,
        cell: (row) => <StatusCell status={row.status} />,
      },
      {
        key: "load", label: "Yük kullanımı", numeric: true, sort: (row) => row.route?.load_utilization ?? null,
        cell: (row) => usage(row, "load_utilization"),
      },
      {
        key: "usage", label: "Çalışma kullanımı", numeric: true, sort: (row) => row.route?.work_utilization ?? null,
        cell: (row) => usage(row, "work_utilization"),
      },
    ],
  };
}

function depotSpec(workspace: Workspace): Spec<DepotRow> {
  const rows = workspace.depots.map((record) => {
    const starts = workspace.vehicles.filter((vehicle) => vehicle.start_depot_id === record.id);
    const ends = workspace.vehicles.filter((vehicle) => vehicle.end_depot_id === record.id);
    const linked = workspace.vehicles.filter((vehicle) => vehicle.start_depot_id === record.id || vehicle.end_depot_id === record.id);
    return { id: record.id, name: record.name, source: record.source, record, linked, starts, ends, status: unknownStatus({ kind: "none" }) };
  });
  const ids = (list: Vehicle[]) => list.length ? list.map((vehicle) => vehicle.id).join(", ") : "yok";
  return {
    rows,
    statusLabel: null,
    statusFilters: [],
    columns: [
      ...idColumns<DepotRow>(),
      { key: "location", label: "Konum", sort: (row) => row.record.latitude, cell: (row) => <Location record={row.record} /> },
      {
        key: "linked", label: "Bağlı araçlar", narrow: true, numeric: false, sort: (row) => row.linked.length,
        cell: (row) => <span className="rt-status">
          <span className="rt-status__main">{row.linked.length} araç</span>
          {row.linked.length ? <small>Başlangıç: {ids(row.starts)} · Bitiş: {ids(row.ends)}</small> : null}
        </span>,
      },
      sourceColumn<DepotRow>(),
    ],
  };
}

type SortState = { key: string; direction: "ascending" | "descending" } | null;

function compare(a: string | number | null, b: string | number | null, direction: 1 | -1) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
  return order * direction;
}

function DataTable<T extends Row>({ kind, spec, selectedId, onSelect, onEdit, onAdd, onShowOnMap, onImport }: {
  kind: ResourceKind;
  spec: Spec<T>;
  selectedId: string | null;
} & Pick<ResourceTableProps, "onSelect" | "onEdit" | "onAdd" | "onShowOnMap" | "onImport">) {
  const names = NAMES[kind];
  const baseId = useId();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const search = useRef<HTMLInputElement>(null);
  const filtering = Boolean(query.trim() || source || statusFilter);

  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    const matching = spec.rows.filter((row) =>
      (!needle || row.id.toLocaleLowerCase("tr-TR").includes(needle) || row.name.toLocaleLowerCase("tr-TR").includes(needle)) &&
      (!source || row.source === source) &&
      (!statusFilter || row.status.group === statusFilter));
    const column = sort && spec.columns.find((item) => item.key === sort.key);
    if (!sort || !column) return matching;
    const direction = sort.direction === "ascending" ? 1 : -1;
    return [...matching].sort((a, b) => compare(column.sort(a), column.sort(b), direction));
  }, [spec, query, source, statusFilter, sort]);

  function toggleSort(key: string) {
    setSort((current) => {
      if (current?.key !== key) return { key, direction: "ascending" };
      return current.direction === "ascending" ? { key, direction: "descending" } : null;
    });
  }

  function clearFilters() {
    setQuery("");
    setSource("");
    setStatusFilter("");
    search.current?.focus();
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (event.key !== "Enter" || event.repeat) return;
    event.preventDefault();
    onEdit(id);
  }

  const sortColumn = sort && spec.columns.find((column) => column.key === sort.key);
  const sortSummary = sort && sortColumn ? `${sortColumn.label} sütununa göre ${sort.direction === "ascending" ? "artan" : "azalan"} sırada.` : "Kayıt sırası.";
  const detailColumns = spec.columns.filter((column) => !column.narrow);

  if (spec.rows.length === 0) {
    return (
      <section className="rt" aria-labelledby={`${baseId}-title`}>
        <h2 id={`${baseId}-title`} className="sr-only">{names.plural} tablosu</h2>
        <div className="rt-empty">
          <strong>{names.singular} kaydı yok</strong>
          <p>{kind === "deliveries" ? "Teslimatları CSV veya GeoJSON olarak içe aktarın ya da tek tek ekleyin." :
            kind === "vehicles" ? "Araç eklemek için önce bir depo gerekir. Ardından kapasite ve vardiya girin." :
            "Depo konumunu koordinatla girin. Araçlar başlangıç ve bitiş için depo kullanır."}</p>
          <div className="rt-empty__actions">
            <button type="button" className="primary-action" onClick={onAdd}>
              İlk {names.article} kaydını ekle
            </button>
            {kind === "deliveries" && onImport ? <button type="button" className="secondary-action" onClick={onImport}>İçe aktar</button> : null}
          </div>
        </div>
        <p role="status" className="sr-only">0 kayıt.</p>
      </section>
    );
  }

  return (
    <section className="rt" aria-labelledby={`${baseId}-title`}>
      <h2 id={`${baseId}-title`} className="sr-only">{names.plural} tablosu</h2>
      <div className="rt-toolbar">
        <div className="rt-field rt-field--search">
          <label htmlFor={`${baseId}-search`}>Kimlik veya ada göre ara</label>
          <input ref={search} id={`${baseId}-search`} type="search" value={query} autoComplete="off" spellCheck={false}
            onChange={(event) => setQuery(event.currentTarget.value)} />
        </div>
        <div className="rt-field">
          <label htmlFor={`${baseId}-source`}>Kaynak</label>
          <select id={`${baseId}-source`} value={source} onChange={(event) => setSource(event.currentTarget.value)}>
            <option value="">Tümü</option>
            {(Object.keys(SOURCE_LABEL) as Source[]).map((value) => <option key={value} value={value}>{SOURCE_LABEL[value]}</option>)}
          </select>
        </div>
        {spec.statusLabel ? <div className="rt-field">
          <label htmlFor={`${baseId}-status`}>{spec.statusLabel}</label>
          <select id={`${baseId}-status`} value={statusFilter} onChange={(event) => setStatusFilter(event.currentTarget.value)}>
            <option value="">Tümü</option>
            {spec.statusFilters.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div> : null}
        <button type="button" className="secondary-action rt-clear" onClick={clearFilters} disabled={!filtering}>Filtreleri temizle</button>
        <button type="button" className="primary-action rt-add" onClick={onAdd}>{names.singular} ekle</button>
        <p role="status" className="rt-count">
          <strong>{rows.length} / {spec.rows.length} kayıt</strong>
          <span className="sr-only"> {sortSummary}</span>
        </p>
      </div>
      {kind === "vehicles" ? <p className="rt-note">
        Araç kullanılabilirliği kalıcı bir alan değildir. Hangi araçların çalışmaya katılacağı Optimizasyon ayarlarında seçilir.
        Yakıt tüketimi çalışma ayarlarında filo için girilir. Yük ve çalışma kullanımı son çalışmanın rota sonucundan gelir.
      </p> : null}
      <p className="rt-hint">Satır kimliğine basarak seçin. Enter ayrıntıyı düzenlemek için açar.</p>

      {rows.length === 0 ? (
        <div className="rt-empty" data-kind="no-match">
          <strong>Eşleşen kayıt yok</strong>
          <p>Aramayı veya filtreleri değiştirerek yeniden deneyin.</p>
          <button type="button" className="secondary-action" onClick={clearFilters}>Filtreleri temizle</button>
        </div>
      ) : (
        <div className="rt-region" role="region" aria-label={`${names.plural} tablosu, yatay kaydırılabilir`} tabIndex={0}>
          <table className="rt-table" data-kind={kind}>
            <caption className="sr-only">{names.plural}. {sortSummary}</caption>
            <thead>
              <tr>
                {spec.columns.map((column, index) => {
                  const active = sort?.key === column.key ? sort : null;
                  return (
                    <th key={column.key} scope="col" aria-sort={active ? active.direction : "none"}
                      className={`${column.narrow ? "" : "rt-secondary"} ${column.numeric ? "rt-num" : ""} ${index === 0 ? "rt-first" : ""}`}>
                      <button type="button" className="rt-sort" onClick={() => toggleSort(column.key)}>
                        <span>{column.label}</span>
                        <span className="rt-sort__mark" aria-hidden="true">{active ? active.direction === "ascending" ? "▲" : "▼" : ""}</span>
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="rt-actions"><span className="sr-only">İşlemler</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const selected = row.id === selectedId;
                const detailId = `${baseId}-detail-${row.id}`;
                const open = expanded.has(row.id);
                return [
                  <tr key={row.id} data-selected={selected} onDoubleClick={() => onEdit(row.id)}>
                    {spec.columns.map((column, index) => {
                      const className = `${column.narrow ? "" : "rt-secondary"} ${column.numeric ? "rt-num" : ""} ${column.wrap ? column.wrap === "wide" ? "rt-wrap rt-wrap--wide" : "rt-wrap" : ""}`;
                      if (index === 0) {
                        return (
                          <th key={column.key} scope="row" className={`${className} rt-first`}>
                            <button type="button" className="rt-select" aria-pressed={selected}
                              onClick={(event) => onSelect(row.id, event.currentTarget)} onKeyDown={(event) => keyDown(event, row.id)}>
                              <span className="rt-mono">{row.id}</span>
                              <span className="sr-only"> kaydını seç, Enter ile düzenle</span>
                            </button>
                          </th>
                        );
                      }
                      return <td key={column.key} className={className}>{column.cell(row)}</td>;
                    })}
                    <td className="rt-actions">
                      <button type="button" className="small-action rt-toggle" aria-expanded={open} aria-controls={detailId}
                        onClick={() => toggleExpanded(row.id)}>
                        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
                        <span className="sr-only">Ayrıntı {row.id}</span>
                      </button>
                      <span className="rt-buttons">
                        <button type="button" className="small-action" onClick={() => onEdit(row.id)}>
                          Düzenle<span className="sr-only"> {row.id}</span>
                        </button>
                        {onShowOnMap && kind !== "vehicles" ? <button type="button" className="small-action" onClick={() => onShowOnMap(row.id)}>
                          Haritada göster<span className="sr-only"> {row.id}</span>
                        </button> : null}
                      </span>
                    </td>
                  </tr>,
                  open ? (
                    <tr key={`${row.id}-detail`} id={detailId} className="rt-detail" data-selected={selected}>
                      <td colSpan={spec.columns.length + 1}>
                        <dl>
                          {detailColumns.map((column) => <div key={column.key}><dt>{column.label}</dt><dd>{column.cell(row)}</dd></div>)}
                        </dl>
                        <span className="rt-buttons">
                          <button type="button" className="small-action" onClick={() => onEdit(row.id)}>
                            Düzenle<span className="sr-only"> {row.id}</span>
                          </button>
                          {onShowOnMap && kind !== "vehicles" ? <button type="button" className="small-action" onClick={() => onShowOnMap(row.id)}>
                            Haritada göster<span className="sr-only"> {row.id}</span>
                          </button> : null}
                        </span>
                      </td>
                    </tr>
                  ) : null,
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ResourceTableBody(props: ResourceTableProps) {
  const { kind, workspace, run, ...rest } = props;
  const deliveries = useMemo(() => kind === "deliveries" ? deliverySpec(workspace, run) : null, [kind, workspace, run]);
  const vehicles = useMemo(() => kind === "vehicles" ? vehicleSpec(workspace, run) : null, [kind, workspace, run]);
  const depots = useMemo(() => kind === "depots" ? depotSpec(workspace) : null, [kind, workspace]);
  const common = { kind, selectedId: rest.selectedId, onSelect: rest.onSelect, onEdit: rest.onEdit, onAdd: rest.onAdd, onShowOnMap: rest.onShowOnMap, onImport: rest.onImport };
  if (deliveries) return <DataTable {...common} spec={deliveries} />;
  if (vehicles) return <DataTable {...common} spec={vehicles} />;
  return <DataTable {...common} spec={depots!} />;
}

export function ResourceTable(props: ResourceTableProps) {
  return <ResourceTableBody key={props.kind} {...props} />;
}

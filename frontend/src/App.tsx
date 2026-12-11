import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { MapWorkspace, type MapPoint, type MapRoute } from "./MapWorkspace";
import { ImportDialog, ResourceDialog } from "./PlanningDialogs";
import { AssistantPanel } from "./AssistantPanel";
import type { AssistantContext, AssistantSource } from "./assistant-api";
import { ComparisonDialog, RouteInspector, RunConfigDialog } from "./RunPanels";
import { clock, number, request, sourceName, type Delivery, type Depot, type ResourceKind, type Vehicle, type Workspace } from "./planning-api";
import { algorithmNames, formatDistance, formatDuration, resultStatusNames, routeColor, routeName, runStatusNames, unassignedReasonNames } from "./runs-api";
import { DEMO_SERVICE_DATE, usePlanningRuns } from "./usePlanningRuns";
import "./workspace.css";

type Item = Delivery | Depot | Vehicle;
type Selection = { kind: ResourceKind; id: string };
type Dialog = { type: "import" | "constraints" | "compare" } | { type: "resource"; kind: ResourceKind; record?: Item };
type Section = "planning" | ResourceKind;
type Queue = "deliveries" | "routes" | "unassigned";
type AssistantKind = "delivery" | "route";

const label = {
  deliveries: { singular: "Teslimat", plural: "Teslimatlar" },
  depots: { singular: "Depo", plural: "Depolar" },
  vehicles: { singular: "Araç", plural: "Araçlar" },
};
const empty: Workspace = { revision: 0, deliveries: [], vehicles: [], depots: [] };
const coordinateFormat = Intl.NumberFormat("tr-TR", { maximumFractionDigits: 5 });
const sections: [Section, string][] = [["planning", "Planlama"], ["deliveries", "Teslimatlar"], ["vehicles", "Araçlar"], ["depots", "Depolar"]];
const runDate = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

const dateLabel = (value: string) => value.split("-").reverse().join(".");

function queueRows(list: HTMLElement | null) {
  return [...list?.querySelectorAll<HTMLButtonElement>("button.queue-row") ?? []];
}

// Roving tabindex: the list is one Tab stop and the arrow keys move between rows.
function RovingList({ label, children }: { label: string; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const last = useRef<Element | null>(null);
  useEffect(() => {
    const rows = queueRows(list.current);
    const current = rows.find((row) => row === document.activeElement) ?? rows.find((row) => row === last.current) ??
      rows.find((row) => row.getAttribute("aria-pressed") === "true") ?? rows[0];
    rows.forEach((row) => { row.tabIndex = row === current ? 0 : -1; });
  });

  function move(event: KeyboardEvent<HTMLUListElement>) {
    const rows = queueRows(list.current);
    const index = rows.findIndex((row) => row === document.activeElement);
    if (index < 0) return;
    const target = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 :
      event.key === "PageDown" ? index + 8 : event.key === "PageUp" ? index - 8 :
      event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : null;
    if (target === null) return;
    event.preventDefault();
    rows[Math.min(Math.max(target, 0), rows.length - 1)]?.focus();
  }

  function track(event: FocusEvent<HTMLUListElement>) {
    last.current = event.target as Element;
    queueRows(list.current).forEach((row) => { row.tabIndex = row === (event.target as Element) ? 0 : -1; });
  }

  return <ul className="data-queue" ref={list} aria-label={`${label}. Satırlar arasında ok tuşlarıyla gezinin.`}
    onKeyDown={move} onFocus={track}>{children}</ul>;
}

export function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loadError, setLoadError] = useState("");
  const [section, setSection] = useState<Section>("planning");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [mobileView, setMobileView] = useState<"map" | "list">("map");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<Queue>("deliveries");
  const [routeId, setRouteId] = useState<string | null>(null);
  const [previewRunId, setPreviewRunId] = useState<string | null>(null);
  const [runDetails, setRunDetails] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{pointId: string; kind: MapPoint["kind"]; serial: number}>();
  const [assistant, setAssistant] = useState<AssistantKind | null>(null);
  const [onlySelectedRoute, setOnlySelectedRoute] = useState(false);
  const [mapReturn, setMapReturn] = useState<{ routeId: string; deliveryId: string } | null>(null);
  const assistantButton = useRef<HTMLButtonElement | null>(null);
  const queueFocus = useRef<HTMLButtonElement | null>(null);
  const queueTitle = useRef<HTMLHeadingElement | null>(null);
  const mapSwitch = useRef<HTMLButtonElement | null>(null);
  const data = workspace ?? empty;
  const hasExample = data.deliveries.some(({ source }) => source === "synthetic");
  const history = usePlanningRuns(hasExample ? DEMO_SERVICE_DATE : undefined);
  const run = history.selected;
  const previewRun = history.runs.find((record) => record.id === previewRunId);
  const displayedRun = previewRun ?? run;
  const result = displayedRun?.result;
  const routeList = result?.routes;
  const runLocations = result?.locations;
  const resultContext = section === "planning" && (queue !== "deliveries" || routeId !== null);
  const visibleLocations = resultContext ? runLocations : undefined;
  const showRoadResults = section === "planning" && (resultContext || displayedRun?.revision === data.revision);
  const unassignedIds = useMemo(() => new Set(result?.unassigned.map((item) => item.delivery_id)), [result]);
  const selectedRouteIndex = routeList?.findIndex((route) => route.vehicle_id === routeId) ?? -1;
  const selectedRoute = section === "planning" && selectedRouteIndex >= 0 ? routeList?.[selectedRouteIndex] : undefined;
  const displayingRoute = inspectorOpen && selectedRoute !== undefined;

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const deadline = AbortSignal.timeout(10000);
      const result = await request<Workspace>("/workspace", { signal: signal ? AbortSignal.any([deadline, signal]) : deadline });
      if (!Number.isInteger(result?.revision) || !Array.isArray(result.deliveries) ||
        !Array.isArray(result.depots) || !Array.isArray(result.vehicles)) throw new Error("Invalid workspace");
      if (!signal?.aborted) {
        setWorkspace(result);
        setLoadError("");
      }
    } catch {
      if (!signal?.aborted) setLoadError("Plan verileri yüklenemedi. API bağlantısını kontrol edip yeniden deneyin.");
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void load(controller.signal);
    });
    return () => controller.abort();
  }, [load]);

  const points = useMemo<MapPoint[]>(() => {
    const orders = new Map(selectedRoute?.stops.map((stop, index) => [stop.delivery_id, index + 1]));
    return [
      ...(visibleLocations?.deliveries ?? data.deliveries).map((item) => ({
        ...item, kind: "delivery" as const, order: orders.get(item.id),
        routeColor: selectedRouteIndex >= 0 ? routeColor(selectedRouteIndex) : undefined,
        unassigned: showRoadResults && unassignedIds.has(item.id),
      })),
      ...(visibleLocations?.depots ?? data.depots).map((item) => ({ ...item, kind: "depot" as const })),
    ];
  }, [data.deliveries, data.depots, visibleLocations, selectedRoute, selectedRouteIndex, showRoadResults, unassignedIds]);
  const mapRoutes = useMemo<MapRoute[]>(() => showRoadResults ? (routeList ?? []).flatMap((route, index) =>
    route.geometry && (!onlySelectedRoute || !routeId || route.vehicle_id === routeId) ? [{
      id: route.vehicle_id, name: routeName(index), color: routeColor(index), source: "road-network" as const,
      geometry: route.geometry,
    }] : []) : [], [routeList, showRoadResults, onlySelectedRoute, routeId]);
  const selectedPoint = selection?.kind === "deliveries" ? {id: selection.id, kind: "delivery" as const} :
    selection?.kind === "depots" ? {id: selection.id, kind: "depot" as const} : null;
  const editable = selection && data[selection.kind].find((item) => item.id === selection.id);
  const historical = selection?.kind === "deliveries" ? visibleLocations?.deliveries.find((item) => item.id === selection.id) :
    selection?.kind === "depots" ? visibleLocations?.depots.find((item) => item.id === selection.id) : undefined;
  const selected = historical ?? editable;
  const selectedIssue = selection?.kind === "deliveries" ?
    result?.unassigned.find((item) => item.delivery_id === selection.id) : undefined;
  const completedRun = displayedRun?.status === "completed" && result ? displayedRun : null;
  const runLabel = completedRun ? `Çalışma ${completedRun.id.slice(0, 8)}` : "";
  const kind = section === "planning" ? "deliveries" : section;
  const items = data[kind].filter(({ id, name }) =>
    `${name} ${id}`.toLocaleLowerCase("tr-TR").includes(query.trim().toLocaleLowerCase("tr-TR")));
  const canRun = !!(workspace && data.deliveries.length && data.vehicles.length && data.depots.length);
  const pending = history.runs.find((entry) => entry.id === history.waitingId) ??
    history.runs.find((entry) => entry.status === "queued" || entry.status === "running");
  const unusedVehicles = routeList && displayedRun?.revision === data.revision ?
    data.vehicles.filter((vehicle) => !routeList.some((route) => route.vehicle_id === vehicle.id)) : [];
  const completedCount = history.runs.filter((entry) => entry.status === "completed").length;

  function changeSection(next: Section) {
    setSection(next);
    setInspectorOpen(false);
    setAssistant(null);
    setMapReturn(null);
    setSelection(null);
    setRouteId(null);
    setQuery("");
    setMobileView(next === "planning" ? "map" : "list");
  }

  function choose(next: Selection, trigger?: HTMLButtonElement) {
    queueFocus.current = trigger ?? null;
    setMapReturn(null);
    setAssistant((open) => open === "delivery" && next.kind === "deliveries" ? open : null);
    setSelection(next);
    setRouteId(null);
    setInspectorOpen(true);
    focusMobileInspector();
  }

  function chooseRoute(id: string, trigger?: HTMLButtonElement) {
    queueFocus.current = trigger ?? null;
    setMapReturn(null);
    setAssistant((open) => open === "route" ? open : null);
    setRouteId(id);
    setSelection(null);
    setInspectorOpen(true);
    focusMobileInspector();
  }

  function focusMobileInspector() {
    if (!window.matchMedia("(width < 64rem)").matches) return;
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".plan-inspector button")?.focus());
  }

  function selectRun(id: string) {
    history.setRunId(id);
    setPreviewRunId(null);
    setRouteId(null);
    setInspectorOpen(false);
    setAssistant(null);
    setMapReturn(null);
  }

  function closeInspector() {
    setInspectorOpen(false);
    setAssistant(null);
    setMapReturn(null);
    requestAnimationFrame(() => {
      if (queueFocus.current?.getClientRects().length) queueFocus.current.focus();
      else if (queueTitle.current?.getClientRects().length) queueTitle.current.focus();
      else mapSwitch.current?.focus();
    });
  }

  async function changed(message: string) {
    setNotice(message);
    await load();
  }

  async function loadDemo() {
    setBusy(true);
    setActionError("");
    try {
      setWorkspace(await request<Workspace>("/demo", { method: "POST" }));
      history.saveConfig({ ...history.config, service_date: DEMO_SERVICE_DATE });
      setNotice("Ankara örnek senaryosu yüklendi.");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Örnek senaryo yüklenemedi.");
    } finally {
      setBusy(false);
    }
  }

  function skipToMap() {
    setMobileView("map");
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".planning-map-canvas canvas")?.focus());
  }

  function skipToList() {
    setMobileView("list");
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(".queue-panel .queue-row[tabindex='0']");
      (row ?? queueTitle.current)?.focus();
    });
  }

  function showOnMap(point: NonNullable<typeof selectedPoint>) {
    setMobileView("map");
    if (window.matchMedia("(width < 64rem)").matches) {
      setInspectorOpen(false);
      setAssistant(null);
      requestAnimationFrame(() => mapSwitch.current?.focus());
    }
    setFocusRequest((current) => ({ pointId: point.id, kind: point.kind, serial: (current?.serial ?? 0) + 1 }));
  }

  function closeAssistant() {
    setAssistant(null);
    requestAnimationFrame(() => assistantButton.current?.focus());
  }

  function returnToRoute() {
    if (!mapReturn) return;
    const { routeId: id, deliveryId } = mapReturn;
    setRouteId(id);
    setInspectorOpen(true);
    setMapReturn(null);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const stop = document.querySelector<HTMLElement>(`.plan-inspector [data-stop-id="${CSS.escape(deliveryId)}"]`);
      stop?.scrollIntoView({ block: "center" });
      stop?.focus();
    }));
  }

  function showSource(source: AssistantSource) {
    if (source.kind === "route") {
      setQueue("routes");
      chooseRoute(source.id);
    } else if (source.kind === "delivery") {
      setMapReturn(null);
      setAssistant((open) => open === "delivery" ? open : null);
      setSelection({ kind: "deliveries", id: source.id });
      setRouteId(null);
      setInspectorOpen(true);
      showOnMap({ id: source.id, kind: "delivery" });
    }
  }

  const assistantContext: { kind: AssistantKind; context: AssistantContext; label: string; suggestions: string[] } | null =
    !completedRun ? null :
    selectedRoute && displayingRoute ? {
      kind: "route", context: { run_id: completedRun.id, vehicle_id: selectedRoute.vehicle_id },
      label: `${runLabel} · ${routeName(selectedRouteIndex)} (${selectedRoute.vehicle_id})`,
      suggestions: ["Bu rotanın zaman çizelgesi nedir?"],
    } : selection?.kind === "deliveries" ? {
      kind: "delivery", context: { run_id: completedRun.id, delivery_id: selection.id },
      label: `${runLabel} · Teslimat ${selection.id}`,
      suggestions: [unassignedIds.has(selection.id) ? "Bu teslimat neden atanamadı?" : "Bu teslimat hangi rotada?"],
    } : null;
  const assistantToggle = assistantContext && <button ref={assistantButton} className="secondary-action" type="button"
    aria-expanded={assistant === assistantContext.kind} aria-controls="assistant-panel"
    onClick={() => assistant === assistantContext.kind ? closeAssistant() : setAssistant(assistantContext.kind)}>Asistana sor</button>;
  const assistantPanel = assistantContext && assistant === assistantContext.kind &&
    <AssistantPanel context={assistantContext.context} contextLabel={assistantContext.label}
      suggestions={assistantContext.suggestions} onShowSource={showSource} close={closeAssistant} />;

  const returnStop = mapReturn && selectedRoute?.vehicle_id === mapReturn.routeId ?
    selectedRoute.stops.findIndex((stop) => stop.delivery_id === mapReturn.deliveryId) : -1;
  const returnName = mapReturn ? (result?.locations?.deliveries ?? data.deliveries).find((item) => item.id === mapReturn.deliveryId)?.name ?? mapReturn.deliveryId : "";
  const mapSummary = mapReturn && selectedRoute && !inspectorOpen && <div className="map-selection-summary">
    <p><strong>{returnName}</strong><span>{routeName(selectedRouteIndex)}{returnStop >= 0 && ` · ${returnStop + 1}. durak`}</span></p>
    <button className="small-action" type="button" onClick={returnToRoute}>{routeName(selectedRouteIndex)} ayrıntısına dön</button>
  </div>;

  return (
    <>
      <a className="skip-workspace" href="#planning-content">Çalışma alanına geç</a>
      <header className="site-header product-header">
        <div className="wordmark">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M3 8v11h11M7 15l4-4 3 2 6-7m-5 0h5v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          GeoRoute AI
        </div>
        <nav aria-label="Ana gezinme">
          {sections.map(([id, name]) => (
            <button type="button" key={id} aria-current={section === id ? "page" : undefined}
              onClick={() => changeSection(id)}>{name}</button>
          ))}
        </nav>
      </header>
      <main className="product-workspace" id="planning-content">
        <header className="planning-head">
          <div>
            <h1>{section === "planning" ? "Planlama çalışma alanı" : label[section].plural}</h1>
            <p>Ankara <span aria-hidden="true">/</span> Europe/Istanbul
              {hasExample && <span className="demo-note">Örnek veri içerir</span>}
            </p>
          </div>
          <div className="planning-actions">
            <button className="secondary-action" type="button" onClick={() => setDialog({ type: "import" })}>İçe aktar</button>
            {section !== "planning" && <button className="primary-action" type="button"
              onClick={() => setDialog({ type: "resource", kind })}>{label[kind].singular} ekle</button>}
            {section === "planning" && !hasExample && <button className={canRun ? "secondary-action" : "primary-action"} type="button" disabled={!workspace || busy}
              onClick={() => void loadDemo()}>{busy ? "Örnek yükleniyor…" : "Örnek planı yükle"}</button>}
            {section === "planning" && <button className="secondary-action" type="button" onClick={() => setDialog({ type: "constraints" })}>Kısıtları düzenle</button>}
            {section === "planning" && (canRun || hasExample) && <button className="primary-action" type="button"
              aria-describedby={!canRun ? "run-explanation" : undefined}
              disabled={!canRun || history.submitting || Boolean(pending)}
              onClick={() => void history.submit(data.revision)}>Rotaları oluştur</button>}
          </div>
        </header>
        <div className="planning-context">
        <div className="scope-bar" aria-label="Plan kapsamı">
          <span><strong>{number.format(data.deliveries.length)}</strong> teslimat</span>
          <span><strong>{number.format(data.vehicles.length)}</strong> araç</span>
          <span><strong>{number.format(data.depots.length)}</strong> depo</span>
          {section === "planning" && <span className="scope-algorithm">Sonraki çalışma: {algorithmNames[history.config.algorithm]} · Hizmet günü {dateLabel(history.config.service_date)}</span>}
          <span className="scope-revision">{workspace ? `Revizyon ${data.revision}` : "Veri bekleniyor"}</span>
        </div>
        {section === "planning" && (history.runs.length > 0 || pending) && <div className="run-strip" data-mobile-expanded={runDetails}>
          <button className="mobile-run-toggle" type="button" aria-expanded={runDetails}
            onClick={() => setRunDetails((value) => !value)}>Çalışma ayrıntısı</button>
          <label className="run-history"><span>Çalışma</span>
            <select value={run?.id ?? ""} onChange={(event) => selectRun(event.target.value)}>
              {history.runs.map((item) => <option key={item.id} value={item.id}>
                {algorithmNames[item.request.algorithm]} · {runDate.format(new Date(item.created_at))} · {item.id.slice(0, 5)}
              </option>)}
            </select>
          </label>
          {pending && <span className="run-in-progress">{runStatusNames[pending.status]}…</span>}
          {result && <div className="run-metrics" aria-label="Operasyon istatistikleri">
            <span><strong>{result.assigned_ids.length}/{result.requested_ids.length}</strong> atanan</span>
            <span><strong>{formatDistance(result.total_distance_m)}</strong> yol</span>
            <span><strong>{formatDuration(result.total_duration_seconds)}</strong> plan süresi</span>
          </div>}
          {run?.status === "completed" && completedCount >= 2 && <button className="secondary-action run-compare" type="button"
            onClick={() => setDialog({ type: "compare" })}>Karşılaştır</button>}
        </div>}
        </div>
        {loadError && <div className="workspace-message" role="alert">{loadError}
          <button className="secondary-action" type="button" onClick={() => void load()}>Yeniden dene</button></div>}
        {actionError && <div className="workspace-message" role="alert">{actionError}</div>}
        {history.error && <div className="workspace-message" role="alert">{history.error}</div>}
        {section === "planning" && workspace && !canRun && hasExample && <p id="run-explanation">Çalışma için teslimat, araç ve depo gerekli.</p>}
        <p className="sr-only" role="status" aria-live="polite">{pending ? `Çalışma ${runStatusNames[pending.status].toLowerCase()}…` : notice}</p>
        {notice && <p className="workspace-notice">{notice}</p>}
        {section === "planning" && run?.error && <div className="workspace-message" role="alert">{run.error.message}</div>}
        {section === "planning" && previewRun && <div className="workspace-notice">
          <span>Harita önizlemesi · {algorithmNames[previewRun.request.algorithm]}</span>
          <button type="button" className="small-action" onClick={() => { setPreviewRunId(null); setRouteId(null); setInspectorOpen(false); }}>Seçili çalışmaya dön</button>
        </div>}
        {section === "planning" && result && displayedRun && <p className="run-source">
          {resultStatusNames[result.status] ?? result.status} · Yol ağı {displayedRun.data_date?.split("-").reverse().join(".") ?? "tarih bilinmiyor"} · Trafik verisi kullanılmadı
          {displayedRun.revision !== workspace?.revision && " · Plan değişti; bu çalışma önceki revizyona ait"}
          {displayedRun.request.service_date !== history.config.service_date && <span className="run-date-note">
            <strong>Uyarı:</strong> Gösterilen çalışmanın hizmet günü {dateLabel(displayedRun.request.service_date)}. Sonraki çalışma {dateLabel(history.config.service_date)} için oluşturulacak.
            {" "}<button className="small-action" type="button" onClick={() => setDialog({ type: "constraints" })}>Hizmet gününü değiştir</button>
          </span>}
        </p>}
        <div className="view-switch" role="group" aria-label="Yerleşim">
          <button ref={mapSwitch} type="button" aria-pressed={mobileView === "map"} onClick={() => setMobileView("map")}>Harita</button>
          <button type="button" aria-pressed={mobileView === "list"} onClick={() => setMobileView("list")}>Liste</button>
        </div>
        <div className="plan-grid" data-view={mobileView} data-inspector={displayingRoute || (inspectorOpen && !!selected)}>
          <section className="queue-panel" aria-labelledby="queue-title">
            <a className="skip-link" href="#map-title" onClick={(event) => { event.preventDefault(); skipToMap(); }}>Haritaya geç</a>
            {section === "planning" && <div className="queue-tabs" role="group" aria-label="Plan kuyruğu">
              {([["deliveries", "Teslimatlar"], ["routes", "Rotalar"], ["unassigned", "Atanamayanlar"]] as const).map(([key, title]) =>
                <button key={key} type="button" aria-pressed={queue === key}
                  onClick={() => { setQueue(key); closeInspector(); }}>{title}
                  {key === "unassigned" && result && <span> {result.unassigned.length}</span>}
                </button>)}
            </div>}
            <header className="panel-heading">
              <h2 id="queue-title" ref={queueTitle} tabIndex={-1}>
                {section === "planning" && queue === "routes" ? "Rota listesi" : section === "planning" && queue === "unassigned" ? "Atanmayan teslimatlar" :
                  section === "planning" ? label[kind].plural : "Kayıtlar"}
              </h2>
              {section === "planning" && queue === "deliveries" && <button className="small-action" type="button" onClick={() => setDialog({ type: "resource", kind })}>
                {label[kind].singular} ekle
              </button>}
            </header>
            {(section !== "planning" || queue === "deliveries") ? <><div className="queue-search">
              <label htmlFor="queue-search">Kimlik veya ada göre ara</label>
              <input id="queue-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`${label[kind].singular} ara`} />
            </div>
            {items.length === 0 && <div className="panel-empty">
              <strong>{workspace ? query ? "Eşleşen kayıt yok" : `${label[kind].singular} kaydı yok` : "Kayıtlar bekleniyor"}</strong>
              <p>{query ? "Aramayı değiştirerek yeniden deneyin." : "Kayıt ekleyebilir veya Ankara örnek planıyla başlayabilirsiniz."}</p>
              {query && <button type="button" className="small-action" onClick={() => setQuery("")}>Aramayı temizle</button>}
            </div>}
            {items.length > 0 && <RovingList label={`${label[kind].plural} listesi`}>
              {items.map((item) => {
                const active = selection?.kind === kind && selection.id === item.id;
                return <li key={item.id}>
                  <button type="button" className="queue-row" aria-pressed={active}
                    onClick={(event) => choose({ kind, id: item.id }, event.currentTarget)}>
                    <span><strong>{item.name}</strong>{!item.name.includes(item.id) && <small>{item.id}</small>}</span>
                    {section === "planning" && showRoadResults && unassignedIds.has(item.id) ?
                      <span className="queue-end queue-warning"><span aria-hidden="true">◆ </span>Atanamadı</span> :
                      <span className="queue-end">{item.source === "synthetic" ? "Örnek" : sourceName[item.source]}</span>}
                  </button>
                </li>;
              })}
            </RovingList>}</> : queue === "routes" ? (
              routeList?.length ? <><label className="queue-toggle">
                <input type="checkbox" checked={onlySelectedRoute && routeId !== null} disabled={routeId === null}
                  onChange={(event) => setOnlySelectedRoute(event.target.checked)} />
                <span>Yalnız seçili rotayı göster{routeId === null && <small> (önce bir rota seçin)</small>}</span>
              </label>
              <RovingList label="Rota listesi">
                {routeList.map((route, index) => <li key={route.vehicle_id}>
                  <button type="button" className="queue-row" aria-pressed={routeId === route.vehicle_id}
                    onClick={(event) => chooseRoute(route.vehicle_id, event.currentTarget)}>
                    <span><strong><i className="route-sample" style={{ color: routeColor(index) }} />{routeName(index)}</strong>
                      <small>{route.vehicle_id} · {route.stops.length} durak</small></span>
                    <span className="queue-end">{formatDistance(route.distance_m)}</span>
                  </button>
                </li>)}
              </RovingList>
              {unusedVehicles.length > 0 && <p className="queue-note">{unusedVehicles.length} araç kullanılmadı: {unusedVehicles.map((vehicle) => vehicle.id).join(", ")}</p>}</>
              : <p className="panel-empty">Görüntülenecek rota yok. Bir çalışma oluşturun veya geçmişten seçin.</p>
            ) : (
              result?.unassigned.length ? <RovingList label="Atanamayan teslimat listesi">
                {result.unassigned.map((issue) => {
                  const item = runLocations?.deliveries.find((row) => row.id === issue.delivery_id) ??
                    data.deliveries.find((row) => row.id === issue.delivery_id);
                  return <li key={issue.delivery_id}>
                    <button type="button" className="queue-row" aria-pressed={selection?.id === issue.delivery_id}
                      onClick={(event) => choose({ kind: "deliveries", id: issue.delivery_id }, event.currentTarget)}>
                      <span><strong>{item?.name ?? issue.delivery_id}</strong>
                        <small>{unassignedReasonNames[issue.reason] ?? "Neden belirtilmedi"}</small></span>
                    </button>
                  </li>;
                })}
              </RovingList> : <p className="panel-empty">{result ? "Bu çalışmada atanmayan teslimat yok." : "Atanmayan teslimatlar çalışma tamamlandığında görünür."}</p>
            )}
          </section>
          <div className="planning-map">
            <a className="skip-link" href="#queue-title" onClick={(event) => { event.preventDefault(); skipToList(); }}>Listeye geç</a>
            {mapSummary}
            <MapWorkspace points={points} selectedPoint={selectedPoint} focusRequest={focusRequest}
              routes={mapRoutes} selectedRoute={routeId} onSelectRoute={(id) => chooseRoute(id)}
              onSelectPoint={(point) => choose({ kind: point.kind === "depot" ? "depots" : "deliveries", id: point.id })} />
          </div>
          {displayingRoute && selectedRoute && <aside className="plan-inspector" aria-label="Rota ayrıntısı">
            <RouteInspector route={selectedRoute} index={selectedRouteIndex}
              deliveries={result?.locations?.deliveries ?? data.deliveries}
              depots={result?.locations?.depots ?? data.depots} dataDate={displayedRun?.data_date}
              assistant={assistantContext?.kind === "route" && <div className="assistant-slot">{assistantToggle}{assistantPanel}</div>}
              close={closeInspector} onStop={(id) => {
                const point = { id, kind: "delivery" as const };
                setMapReturn({ routeId: selectedRoute.vehicle_id, deliveryId: id });
                setSelection({ kind: "deliveries", id });
                showOnMap(point);
              }} />
          </aside>}
          {!displayingRoute && inspectorOpen && selected && selection && <aside className="plan-inspector" aria-label="Seçim ayrıntısı">
            <header className="panel-heading">
              <span>{label[selection.kind].singular} ayrıntısı</span>
              <button className="small-action" type="button" onClick={closeInspector}>Kapat</button>
            </header>
            <div className="inspector-body">
              <h2>{selected.name}</h2>
              <p className="identity">{selected.id} · {sourceName[selected.source]}</p>
              {selectedIssue && <p className="issue-description"><strong>Atanamadı</strong> · {unassignedReasonNames[selectedIssue.reason] ?? "Neden belirtilmedi"}</p>}
              <dl className="detail-fields">
                {"longitude" in selected && <><dt>Konum</dt><dd>{coordinateFormat.format(selected.latitude)}, {coordinateFormat.format(selected.longitude)}</dd></>}
                {editable && "demand_units" in editable && <><dt>Talep</dt><dd>{editable.demand_units} birim</dd>
                  <dt>Zaman aralığı</dt><dd>{clock(editable.window_start_seconds)}–{clock(editable.window_end_seconds)}</dd>
                  <dt>Hizmet süresi</dt><dd>{formatDuration(editable.service_seconds)}</dd></>}
                {"capacity_units" in selected && <><dt>Kapasite</dt><dd>{selected.capacity_units} birim</dd>
                  <dt>Vardiya</dt><dd>{clock(selected.shift_start_seconds)}–{clock(selected.shift_end_seconds)}</dd>
                  <dt>Depolar</dt><dd>{selected.start_depot_id} → {selected.end_depot_id}</dd></>}
              </dl>
              {historical && <p className="planning-dialog__hint">Ad ve konum seçili çalışmanın kaydından gelir. Talep, zaman aralığı ve hizmet süresi güncel plandan gelir.</p>}
              <div className="inspector-actions">
                {selectedPoint && <button className="secondary-action" type="button" onClick={() => showOnMap(selectedPoint)}>Haritada göster</button>}
                {editable && <button className="secondary-action" type="button"
                  onClick={() => setDialog({ type: "resource", kind: selection.kind, record: editable })}>Düzenle</button>}
                {assistantContext?.kind === "delivery" && assistantToggle}
              </div>
              {assistantContext?.kind === "delivery" && assistantPanel}
            </div>
          </aside>}
        </div>
      </main>
      {dialog?.type === "import" && <ImportDialog close={() => setDialog(null)} onChanged={changed} />}
      {dialog?.type === "resource" && <ResourceDialog {...dialog} workspace={data}
        close={() => setDialog(null)} onChanged={changed} />}
      {dialog?.type === "constraints" && <RunConfigDialog config={history.config}
        close={() => setDialog(null)} onSave={(next) => { history.saveConfig(next); setNotice("Kısıtlar kaydedildi."); }} />}
      {dialog?.type === "compare" && run && <ComparisonDialog candidate={run} runs={history.runs}
        close={() => setDialog(null)} onPreview={(preview) => {
          setPreviewRunId(preview.id); setRouteId(null); setInspectorOpen(false); setQueue("routes");
          setMobileView("map"); setDialog(null);
        }} />}
    </>
  );
}

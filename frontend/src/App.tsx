import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { MapWorkspace, type MapPoint, type MapRoute } from "./MapWorkspace";
import { ImportDialog, ResourceDialog } from "./PlanningDialogs";
import { AssistantPanel } from "./AssistantPanel";
import { ResourceTable } from "./ResourceTables";
import type { AssistantContext, AssistantSource } from "./assistant-api";
import { RouteInspector, RunConfigDialog } from "./RunPanels";
import { comparisonBundle } from "./AlgorithmComparison";
import { CompareDialog } from "./CompareDialog";
import { RouteSwatch } from "./run-format";
import { RunFailureMessage, RunStateNotice, RunSummary, qualityLabel, validationLabel } from "./RunSummary";
import { clock, coordinateParts, number, request, sourceName, type Delivery, type Depot, type ResourceKind, type Vehicle, type Workspace } from "./planning-api";
import {
  algorithmNames, dateLabel, formatDistance, formatDuration, formatRatio, resultStatusNames, routeColor, routeLoadUtilization, routeName,
  runStatusNames, unassignedReasonNames,
} from "./runs-api";
import { DEMO_SERVICE_DATE, configFromRecord, usePlanningRuns } from "./usePlanningRuns";
import "./workspace.css";

type Item = Delivery | Depot | Vehicle;
type Selection = { kind: ResourceKind; id: string };
type Dialog = { type: "import" | "compare" } | { type: "constraints"; back?: "compare" } |
  { type: "resource"; kind: ResourceKind; record?: Item };
type Section = "planning" | ResourceKind;
type Queue = "deliveries" | "routes" | "unassigned";
type AssistantKind = "delivery" | "route";

const label = {
  deliveries: { singular: "Teslimat", plural: "Teslimatlar" },
  depots: { singular: "Depo", plural: "Depolar" },
  vehicles: { singular: "Araç", plural: "Araçlar" },
};
const empty: Workspace = { revision: 0, deliveries: [], vehicles: [], depots: [] };
const sections: [Section, string][] = [["planning", "Planlama"], ["deliveries", "Teslimatlar"], ["vehicles", "Araçlar"], ["depots", "Depolar"]];
const runDate = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

const listIds = (items: readonly { id: string }[]) =>
  items.length > 12 ? `${items.slice(0, 12).map((item) => item.id).join(", ")} ve ${items.length - 12} araç daha` : items.map((item) => item.id).join(", ");

function useMediaQuery(query: string) {
  return useSyncExternalStore((notify) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", notify);
    return () => media.removeEventListener("change", notify);
  }, () => window.matchMedia(query).matches, () => false);
}

const phoneQuery = "(width < 64rem)";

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

const runClock = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function deliveryFacts(item: object) {
  const record = item as Partial<Delivery>;
  return record.demand_units !== undefined && record.window_start_seconds !== undefined && record.window_end_seconds !== undefined ?
    `Talep ${record.demand_units} birim · Teslim saati ${clock(record.window_start_seconds)}–${clock(record.window_end_seconds)}` : undefined;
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
  const [hiddenRoutes, setHiddenRoutes] = useState<{ runId: string | null; ids: readonly string[] }>({ runId: null, ids: [] });
  const [visibilityNote, setVisibilityNote] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [fitRequest, setFitRequest] = useState<{ routeIds: string[]; serial: number }>();
  const [mapReturn, setMapReturn] = useState<{ routeId: string; deliveryId: string } | null>(null);
  const [stopHighlight, setStopHighlight] = useState<{ routeId: string; deliveryId: string } | null>(null);
  const [inspectorFocus, setInspectorFocus] = useState(0);
  const assistantButton = useRef<HTMLButtonElement | null>(null);
  const queueFocus = useRef<HTMLButtonElement | null>(null);
  const queueTitle = useRef<HTMLHeadingElement | null>(null);
  const mapSwitch = useRef<HTMLButtonElement | null>(null);
  const summaryToggle = useRef<HTMLButtonElement | null>(null);
  const summaryHeading = useRef<HTMLHeadingElement | null>(null);
  const selectionHeading = useRef<HTMLHeadingElement | null>(null);
  const phone = useMediaQuery(phoneQuery);
  /** On the phone every switch to the map also brings it to the top of the screen so it uses the full viewport height. */
  function showMapView() {
    setMobileView("map");
    if (!window.matchMedia(phoneQuery).matches) return;
    requestAnimationFrame(() => document.querySelector(".planning-map")?.scrollIntoView({ block: "start" }));
  }
  /** After a phone switch to the map, focus goes to a control that is on screen: the "ayrıntısına dön" button, else the map. */
  function focusMapEntry() {
    if (!window.matchMedia(phoneQuery).matches) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(".map-selection-summary button") ??
        document.querySelector<HTMLElement>(".planning-map-canvas canvas");
      target?.focus({ preventScroll: true });
    }));
  }
  const data = workspace ?? empty;
  const hasExample = data.deliveries.some(({ source }) => source === "synthetic");
  const vehicleIds = useMemo(() => workspace ? workspace.vehicles.map((vehicle) => vehicle.id) : null, [workspace]);
  const history = usePlanningRuns(hasExample ? DEMO_SERVICE_DATE : undefined, vehicleIds);
  const run = history.selected;
  // A failed or unfinished selection never blanks the screen: the newest completed run stays displayed.
  const lastCompleted = history.runs.find((record) => record.status === "completed" && record.result) ?? null;
  const baseRun = run?.status === "completed" ? run : lastCompleted;
  const previewRun = history.runs.find((record) => record.id === previewRunId);
  const displayedRun = previewRun ?? baseRun;
  const result = displayedRun?.result;
  const routeList = result?.routes;
  const runLocations = result?.locations;
  const resultContext = section === "planning" && (queue !== "deliveries" || routeId !== null);
  const visibleLocations = resultContext ? runLocations : undefined;
  const showRoadResults = section === "planning" && (resultContext || displayedRun?.revision === data.revision);
  const unassignedIds = useMemo(() => new Set(result?.unassigned.map((item) => item.delivery_id)), [result]);
  // Where each assigned delivery sits in the displayed result: route, stop number and planned times.
  const assignments = useMemo(() => {
    const found = new Map<string, { routeIndex: number; vehicleId: string; order: number; arrival: number; serviceStart: number; departure: number }>();
    if (showRoadResults) {
      (routeList ?? []).forEach((route, routeIndex) => route.stops.forEach((stop, position) => found.set(stop.delivery_id, {
        routeIndex, vehicleId: route.vehicle_id, order: position + 1, arrival: stop.arrival_seconds,
        serviceStart: stop.service_start_seconds, departure: stop.departure_seconds,
      })));
    }
    return found;
  }, [routeList, showRoadResults]);
  const selectedRouteIndex = routeList?.findIndex((route) => route.vehicle_id === routeId) ?? -1;
  const selectedRoute = section === "planning" && selectedRouteIndex >= 0 ? routeList?.[selectedRouteIndex] : undefined;
  const displayingRoute = inspectorOpen && selectedRoute !== undefined;
  const hiddenIds = useMemo(() => new Set(hiddenRoutes.runId === displayedRun?.id ? hiddenRoutes.ids : []), [hiddenRoutes, displayedRun?.id]);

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
    // Every assigned stop shows its order number in its route colour, so each route reads as one coloured sequence.
    const shown = showRoadResults ? routeList ?? [] : selectedRoute ? [selectedRoute] : [];
    const orders = new Map(shown.flatMap((route) => route.stops.map((stop, index) => [stop.delivery_id, index + 1] as const)));
    const colors = new Map(shown.flatMap((route) => {
      const index = routeList?.indexOf(route) ?? selectedRouteIndex;
      return route.stops.map((stop) => [stop.delivery_id, routeColor(index)] as const);
    }));
    // Facts for the map card: route, stop order, arrival and service time from the displayed result.
    const facts = new Map(shown.flatMap((route) => {
      const index = routeList?.indexOf(route) ?? selectedRouteIndex;
      return route.stops.map((stop, order) => [stop.delivery_id,
        `${routeName(index)} · ${order + 1}. durak · Varış ${clock(stop.arrival_seconds)} · Hizmet ${formatDuration(stop.departure_seconds - stop.service_start_seconds)}`] as const);
    }));
    const issues = new Map(showRoadResults ? (result?.unassigned ?? []).map((item) =>
      [item.delivery_id, `Atanamadı · ${unassignedReasonNames[item.reason] ?? "Neden belirtilmedi"}`] as const) : []);
    // Which route each assigned delivery belongs to in the displayed result (lets the map dim and fit by stops).
    const owners = new Map<string, string>(showRoadResults ?
      (routeList ?? []).flatMap((route) => route.stops.map((stop) => [stop.delivery_id, route.vehicle_id] as const)) : []);
    return [
      ...(visibleLocations?.deliveries ?? data.deliveries).map((item) => ({
        ...item, kind: "delivery" as const, order: orders.get(item.id),
        routeColor: colors.get(item.id),
        detail: facts.get(item.id) ?? issues.get(item.id) ?? deliveryFacts(item),
        unassigned: showRoadResults && unassignedIds.has(item.id),
        routeId: owners.get(item.id),
      })),
      ...(visibleLocations?.depots ?? data.depots).map((item) => ({ ...item, kind: "depot" as const, detail: "Depo · Araçların çıkış ve dönüş noktası" })),
    ];
  }, [data.deliveries, data.depots, visibleLocations, selectedRoute, selectedRouteIndex, showRoadResults, unassignedIds, routeList, result]);
  const onlySelectedActive = onlySelectedRoute && routeId !== null;
  const mapRoutes = useMemo<MapRoute[]>(() => showRoadResults ? (routeList ?? []).flatMap((route, index) =>
    route.geometry && !hiddenIds.has(route.vehicle_id) && (!onlySelectedRoute || !routeId || route.vehicle_id === routeId) ? [{
      id: route.vehicle_id, name: routeName(index), color: routeColor(index), source: "road-network" as const,
      geometry: route.geometry, slot: index,
    }] : []) : [], [routeList, showRoadResults, onlySelectedRoute, routeId, hiddenIds]);
  const visibleRouteCount = (routeList ?? []).filter((route) =>
    !hiddenIds.has(route.vehicle_id) && (!onlySelectedActive || route.vehicle_id === routeId)).length;
  const routeNotice = useMemo(() => {
    if (!showRoadResults || !routeList?.length) return undefined;
    const withoutGeometry = routeList.filter((route) => !route.geometry).length;
    const hidden = routeList.filter((route) => route.geometry && hiddenIds.has(route.vehicle_id)).length;
    return [
      withoutGeometry > 0 && `${withoutGeometry} rota için yol geometrisi yok, çizgi gösterilemiyor. Mesafe ve süre çalışma sonucundan alınır.`,
      hidden > 0 && `${hidden} rota haritada gizli.`,
      onlySelectedRoute && routeId && "Yalnız seçili rota gösteriliyor.",
    ].filter(Boolean).join(" ") || undefined;
  }, [showRoadResults, routeList, hiddenIds, onlySelectedRoute, routeId]);
  const selectedPoint = selection?.kind === "deliveries" ? {id: selection.id, kind: "delivery" as const} :
    selection?.kind === "depots" ? {id: selection.id, kind: "depot" as const} : null;
  const editable = selection && data[selection.kind].find((item) => item.id === selection.id);
  const historical = selection?.kind === "deliveries" ? visibleLocations?.deliveries.find((item) => item.id === selection.id) :
    selection?.kind === "depots" ? visibleLocations?.depots.find((item) => item.id === selection.id) : undefined;
  const selected = historical ?? editable;
  const selectedIssue = selection?.kind === "deliveries" ?
    result?.unassigned.find((item) => item.delivery_id === selection.id) : undefined;
  const selectedAssignment = selection?.kind === "deliveries" ? assignments.get(selection.id) : undefined;
  const completedRun = displayedRun?.status === "completed" && result ? displayedRun : null;
  const runLabel = completedRun ? `Çalışma ${completedRun.id.slice(0, 8)}` : "";
  const kind = section === "planning" ? "deliveries" : section;
  const items = data[kind].filter(({ id, name }) =>
    `${name} ${id}`.toLocaleLowerCase("tr-TR").includes(query.trim().toLocaleLowerCase("tr-TR")));
  const unavailable = !workspace;
  const unavailableProps = unavailable ? { disabled: true, "aria-describedby": "workspace-unavailable" } : {};
  const canRun = !!(workspace && data.deliveries.length && data.vehicles.length && data.depots.length);
  const pending = history.runs.find((entry) => entry.id === history.waitingId) ??
    history.runs.find((entry) => entry.status === "queued" || entry.status === "running");
  const sameRevision = displayedRun?.revision === data.revision;
  const requestedVehicles = result?.requested_vehicle_ids;
  const idleVehicles = routeList && sameRevision ? data.vehicles.filter((vehicle) =>
    !routeList.some((route) => route.vehicle_id === vehicle.id) && (!requestedVehicles || requestedVehicles.includes(vehicle.id))) : [];
  const skippedVehicles = routeList && sameRevision && requestedVehicles ?
    data.vehicles.filter((vehicle) => !requestedVehicles.includes(vehicle.id)) : [];
  const selectedVehicleCount = history.config.vehicle_ids?.length ?? data.vehicles.length;
  const retryFailure = () => {
    if (!history.failure) return;
    const config = configFromRecord(history.failure);
    const known = config.vehicle_ids?.filter((id) => data.vehicles.some((vehicle) => vehicle.id === id));
    void history.submit(data.revision, { ...config, vehicle_ids: known?.length ? known : null });
  };
  const completedCount = history.runs.filter((entry) => entry.status === "completed").length;
  const showRunStrip = section === "planning" && (history.runs.length > 0 || Boolean(pending) || canRun);
  // The summary is a mode of the single side slot on desktop and stays inline inside Çalışma ayrıntısı on the phone.
  const summaryPanelShown = section === "planning" && !phone && summaryOpen && completedRun !== null;
  const inspectorShown = displayingRoute || (inspectorOpen && !!selected) || summaryPanelShown;

  const runNumbers = new Map([...history.runs].reverse().map((item, index) => [item.id, index + 1]));
  const runOptionLabel = (item: (typeof history.runs)[number]) => {
    const outcome = item.status === "completed" && item.result ?
      `${item.result.assigned_ids.length}/${item.result.requested_ids.length} atandı · ${formatDistance(item.result.total_distance_m)}` :
      runStatusNames[item.status];
    const latest = item.id === history.runs[0]?.id ? " · en yeni" : "";
    return `Sonuç ${runNumbers.get(item.id)} · ${algorithmNames[item.request.algorithm]} · ${outcome} · ${runClock.format(new Date(item.created_at))}${latest}`;
  };

  function changeSection(next: Section) {
    setSection(next);
    setInspectorOpen(false);
    setSummaryOpen(false);
    setAssistant(null);
    setMapReturn(null);
    setStopHighlight(null);
    setSelection(null);
    setRouteId(null);
    setQuery("");
    setMobileView(next === "planning" ? "map" : "list");
  }

  function choose(next: Selection, trigger?: HTMLButtonElement) {
    queueFocus.current = trigger ?? null;
    setMapReturn(null);
    setStopHighlight(null);
    setSummaryOpen(false);
    setAssistant((open) => open === "delivery" && next.kind === "deliveries" ? open : null);
    setSelection(next);
    setRouteId(null);
    setInspectorOpen(true);
    focusMobileInspector();
  }

  function setRoutesVisible(ids: readonly string[], visible: boolean) {
    const runKey = displayedRun?.id ?? null;
    const base = hiddenRoutes.runId === runKey ? hiddenRoutes.ids : [];
    const next = visible ? base.filter((id) => !ids.includes(id)) : [...new Set([...base, ...ids])];
    setHiddenRoutes({ runId: runKey, ids: next });
    // The visibility checkboxes change the map, not the page, so the change is announced explicitly.
    const total = routeList?.length ?? 0;
    const shown = (routeList ?? []).filter((route) => !next.includes(route.vehicle_id)).length;
    const name = ids.length === 1 ? routeName(routeList?.findIndex((route) => route.vehicle_id === ids[0]) ?? 0) : `${ids.length} rota`;
    setVisibilityNote(`${name} ${visible ? "gösterildi" : "gizlendi"}. ${shown}/${total} rota görünür.`);
  }

  function chooseRoute(id: string, trigger?: HTMLButtonElement) {
    // Choosing a route shows it: a selected route that is hidden on the map would have nothing to highlight.
    if (hiddenIds.has(id)) setRoutesVisible([id], true);
    queueFocus.current = trigger ?? null;
    setMapReturn(null);
    setStopHighlight(null);
    setSummaryOpen(false);
    setAssistant((open) => open === "route" ? open : null);
    setRouteId(id);
    setSelection(null);
    setInspectorOpen(true);
    focusMobileInspector();
  }

  /** "Rotada göster": the delivery's route opens in the inspector with the stop marked, the delivery stays selected on the map. */
  function showInRoute(deliveryId: string, vehicleId: string) {
    setQueue("routes");
    chooseRoute(vehicleId);
    setSelection({ kind: "deliveries", id: deliveryId });
    setStopHighlight({ routeId: vehicleId, deliveryId });
  }

  function focusMobileInspector() {
    if (!window.matchMedia(phoneQuery).matches) return;
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".plan-inspector button")?.focus());
  }

  function selectRun(id: string) {
    history.setRunId(id);
    setPreviewRunId(null);
    setRouteId(null);
    setInspectorOpen(false);
    setAssistant(null);
    setMapReturn(null);
    setStopHighlight(null);
  }

  function closeInspector() {
    setInspectorOpen(false);
    setAssistant(null);
    setMapReturn(null);
    setStopHighlight(null);
    requestAnimationFrame(() => {
      if (queueFocus.current?.getClientRects().length) queueFocus.current.focus();
      else if (queueTitle.current?.getClientRects().length) queueTitle.current.focus();
      else mapSwitch.current?.focus();
    });
  }

  function toggleSummary() {
    if (summaryOpen) {
      setSummaryOpen(false);
      requestAnimationFrame(() => summaryToggle.current?.focus());
      return;
    }
    setInspectorOpen(false);
    setAssistant(null);
    setMapReturn(null);
    setStopHighlight(null);
    setSummaryOpen(true);
  }

  // The summary opens with focus on its heading.
  useEffect(() => {
    if (summaryPanelShown) summaryHeading.current?.focus();
  }, [summaryPanelShown]);

  // "Haritada göster" from a table: focus lands on the selection's heading, not on the page body.
  useEffect(() => {
    if (inspectorFocus > 0) requestAnimationFrame(() => selectionHeading.current?.focus());
  }, [inspectorFocus]);

  // A selection made on the map brings its queue row into view (no focus change, no page scroll).
  useEffect(() => {
    const row = document.querySelector<HTMLElement>('.queue-panel .queue-row[aria-pressed="true"]');
    const list = row?.closest<HTMLElement>(".data-queue");
    if (!row || !list) return;
    const rowBox = row.getBoundingClientRect();
    const listBox = list.getBoundingClientRect();
    if (!rowBox.height) return;
    if (rowBox.top < listBox.top) list.scrollTop -= listBox.top - rowBox.top;
    else if (rowBox.bottom > listBox.bottom) list.scrollTop += rowBox.bottom - listBox.bottom;
  }, [selection, routeId, queue, mobileView, inspectorOpen, section, workspace]);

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

  function fitRoute(id: string) {
    setRoutesVisible([id], true);
    if (window.matchMedia(phoneQuery).matches) {
      setInspectorOpen(false);
      setAssistant(null);
      setMapReturn(null);
      focusMapEntry();
    }
    showMapView();
    setFitRequest((current) => ({ routeIds: [id], serial: (current?.serial ?? 0) + 1 }));
  }

  function openUnassigned() {
    setQueue("unassigned");
    setSummaryOpen(false);
    closeInspector();
    setMobileView("list");
    requestAnimationFrame(() => queueTitle.current?.focus());
  }

  function skipToWorkspace(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    document.getElementById("planning-content")?.focus();
  }

  function skipToMap() {
    showMapView();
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
    if (window.matchMedia(phoneQuery).matches) {
      setInspectorOpen(false);
      setAssistant(null);
      focusMapEntry();
    }
    showMapView();
    setFocusRequest((current) => ({ pointId: point.id, kind: point.kind, serial: (current?.serial ?? 0) + 1 }));
  }

  function showInPlanning(kind: "deliveries" | "depots", id: string) {
    changeSection("planning");
    if (kind === "deliveries") setQueue("deliveries");
    setSelection({ kind, id });
    setFocusRequest((current) => ({ pointId: id, kind: kind === "depots" ? "depot" : "delivery", serial: (current?.serial ?? 0) + 1 }));
    if (window.matchMedia(phoneQuery).matches) {
      // The phone shows the map with the record selected; the inspector would hide it.
      showMapView();
      focusMapEntry();
    } else {
      setInspectorOpen(true);
      setInspectorFocus((serial) => serial + 1);
    }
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

  const selectionInspector = !displayingRoute && inspectorOpen && selected && selection && <aside className="plan-inspector" aria-label="Seçim ayrıntısı">
            <header className="panel-heading">
              <span>{label[selection.kind].singular} ayrıntısı</span>
              <button className="small-action" type="button" onClick={closeInspector}>Kapat</button>
            </header>
            <div className="inspector-body">
              <h2 ref={selectionHeading} tabIndex={-1}>{selected.name}</h2>
              <p className="identity">{selected.id} · {sourceName[selected.source]}</p>
              {selectedIssue && <p className="issue-description"><strong>Atanamadı</strong> · {unassignedReasonNames[selectedIssue.reason] ?? "Neden belirtilmedi"}</p>}
              <dl className="detail-fields">
                {selectedAssignment && <>
                  <dt>Rota</dt><dd><span className="route-chip"><RouteSwatch index={selectedAssignment.routeIndex} />{routeName(selectedAssignment.routeIndex)}</span></dd>
                  <dt>Durak</dt><dd>{selectedAssignment.order}. durak</dd>
                  <dt>Varış</dt><dd>{clock(selectedAssignment.arrival)}</dd>
                  <dt>Hizmet başlangıcı</dt><dd>{clock(selectedAssignment.serviceStart)}</dd>
                  <dt>Ayrılış</dt><dd>{clock(selectedAssignment.departure)}</dd>
                </>}
                {"longitude" in selected && <><dt>Konum</dt><dd>{(() => { const [lat, lon] = coordinateParts(selected.latitude, selected.longitude);
                  return <><span className="nowrap">{lat}</span> · <span className="nowrap">{lon}</span></>; })()}</dd></>}
                {editable && "demand_units" in editable && <><dt>Talep</dt><dd>{editable.demand_units} birim</dd>
                  <dt>Zaman aralığı</dt><dd>{clock(editable.window_start_seconds)}–{clock(editable.window_end_seconds)}</dd>
                  <dt>Hizmet süresi</dt><dd>{formatDuration(editable.service_seconds)}</dd></>}
                {"capacity_units" in selected && <><dt>Kapasite</dt><dd>{selected.capacity_units} birim</dd>
                  <dt>Vardiya</dt><dd>{clock(selected.shift_start_seconds)}–{clock(selected.shift_end_seconds)}</dd>
                  <dt>Depolar</dt><dd>{selected.start_depot_id} → {selected.end_depot_id}</dd></>}
              </dl>
              {historical && <p className="planning-dialog__hint">Ad ve konum seçili çalışmanın kaydından gelir. Talep, zaman aralığı ve hizmet süresi güncel plandan gelir.</p>}
              <div className="inspector-actions">
                {selectedAssignment && <button className="secondary-action" type="button"
                  onClick={() => showInRoute(selection.id, selectedAssignment.vehicleId)}>Rotada göster</button>}
                {selectedPoint && <button className="secondary-action" type="button" onClick={() => showOnMap(selectedPoint)}>Haritada göster</button>}
                {editable && <button className="secondary-action" type="button"
                  onClick={() => setDialog({ type: "resource", kind: selection.kind, record: editable })}>Düzenle</button>}
                {assistantContext?.kind === "delivery" && assistantToggle}
              </div>
              {assistantContext?.kind === "delivery" && assistantPanel}
            </div>
          </aside>;

  // One compact line: solution quality, constraint check and road-network provenance of the displayed run.
  const sourceLine = section === "planning" && result && displayedRun ? <>
    {[
      result.status === "complete" ? resultStatusNames.complete : null,
      qualityLabel(result),
      validationLabel(result) ? `Kısıt denetimi: ${validationLabel(result)?.text}` : null,
      `Yol ağı ${displayedRun.data_date?.split("-").reverse().join(".") ?? "tarih bilinmiyor"}`,
      "Trafik verisi kullanılmadı",
    ].filter(Boolean).join(" · ")}
    {displayedRun.revision !== workspace?.revision && " · Plan değişti; bu çalışma önceki revizyona ait"}
    {displayedRun.request.service_date !== history.config.service_date && <span className="run-date-note">
      <strong>Uyarı:</strong> Gösterilen çalışmanın hizmet günü {dateLabel(displayedRun.request.service_date)}. Sonraki çalışma {dateLabel(history.config.service_date)} için oluşturulacak.
      {" "}<button className="small-action" type="button" onClick={() => setDialog({ type: "constraints" })}>Hizmet gününü değiştir</button>
    </span>}
  </> : null;

  const scopeCount = (count: number) => workspace ? number.format(count) : "—";

  return (
    <>
      <a className="skip-workspace" href="#planning-content" onClick={skipToWorkspace}>Çalışma alanına geç</a>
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
      <main className="product-workspace" id="planning-content" tabIndex={-1}>
        <header className="planning-head">
          <div>
            <h1>{section === "planning" ? "Planlama çalışma alanı" : label[section].plural}</h1>
            <p>Ankara <span aria-hidden="true">/</span> Europe/Istanbul
              {hasExample && <span className="demo-note">Örnek veri içerir</span>}
            </p>
          </div>
          <div className="planning-actions">
            <button className="secondary-action" type="button" onClick={() => setDialog({ type: "import" })}>İçe aktar</button>
            {section === "planning" && !hasExample && <button className={canRun ? "secondary-action" : "primary-action"} type="button" disabled={!workspace || busy}
              onClick={() => void loadDemo()}>{busy ? "Örnek yükleniyor…" : "Örnek planı yükle"}</button>}
            {section === "planning" && <button className="secondary-action" type="button" {...unavailableProps} onClick={() => setDialog({ type: "constraints" })}>Optimizasyon ayarları</button>}
            {section === "planning" && (canRun || hasExample) && <button className="primary-action" type="button"
              aria-describedby={!canRun ? "run-explanation" : undefined}
              disabled={!canRun || history.submitting || Boolean(pending)}
              onClick={() => void history.submit(data.revision)}>Rotaları oluştur</button>}
          </div>
        </header>
        {section === "planning" && <div className="view-switch" role="group" aria-label="Yerleşim">
          <button ref={mapSwitch} type="button" aria-pressed={mobileView === "map"} onClick={showMapView}>Harita</button>
          <button type="button" aria-pressed={mobileView === "list"} onClick={() => setMobileView("list")}>Liste</button>
        </div>}
        <div className="planning-context" data-mobile-expanded={runDetails}>
        <div className="scope-bar" aria-label="Plan kapsamı">
          <span className="scope-counts">
            <span><strong>{scopeCount(data.deliveries.length)}</strong> teslimat</span>
            <span><strong>{scopeCount(data.vehicles.length)}</strong> araç</span>
            <span><strong>{scopeCount(data.depots.length)}</strong> depo</span>
            <span className="scope-revision">{workspace ? `Revizyon ${data.revision}` : loadError ? "Veri yok" : "Veri bekleniyor"}</span>
            {phone && section === "planning" && result && result.unassigned.length > 0 && <button className="scope-unassigned" type="button"
              aria-label={`${result.unassigned.length} atanamayan teslimatı listede aç`} onClick={openUnassigned}>
              <span aria-hidden="true">◆ </span>{result.unassigned.length} atanamayan</button>}
          </span>
          {section === "planning" && workspace && <span className="scope-algorithm">Sonraki plan yöntemi: {algorithmNames[history.config.algorithm]}
            {data.vehicles.length > 0 && ` · ${number.format(selectedVehicleCount)}/${number.format(data.vehicles.length)} araç`} · Hizmet günü {dateLabel(history.config.service_date)}</span>}
          {section === "planning" && (history.droppedVehicleIds.length > 0 || history.selectionReset) && <span className="scope-warning">
            Kayıtlı araç seçiminde planda olmayan araç var, Optimizasyon ayarlarını kontrol edin.</span>}
          {showRunStrip && <button className="mobile-run-toggle" type="button" aria-expanded={runDetails} aria-controls="run-summary"
            onClick={() => setRunDetails((value) => !value)}>Çalışma ayrıntısı</button>}
        </div>
        {showRunStrip && <div className="run-strip" data-mobile-expanded={runDetails}>
          {history.runs.length > 0 && <label className="run-history"><span>Rota sonucu</span>
            <select value={run?.id ?? ""} onChange={(event) => selectRun(event.target.value)}>
              {([["Güncel plan", true], ["Önceki plan sürümleri", false]] as const).map(([group, current]) => {
                const entries = history.runs.filter((item) => (item.revision === data.revision) === current);
                return entries.length > 0 && <optgroup key={group} label={group}>
                  {entries.map((item) => <option key={item.id} value={item.id}>{runOptionLabel(item)}</option>)}
                </optgroup>;
              })}
            </select>
          </label>}
          {pending && <span className="run-in-progress">{runStatusNames[pending.status]}…</span>}
          {result && <div className="run-metrics" aria-label="Operasyon istatistikleri">
            <span><strong>{result.assigned_ids.length}/{result.requested_ids.length}</strong> atanan</span>
            <span><strong>{formatDistance(result.total_distance_m)}</strong> yol</span>
            <span><strong>{formatDuration(result.total_duration_seconds)}</strong> plan süresi</span>
          </div>}
          <div className="run-strip-actions run-compare">
            {result && <button ref={summaryToggle} className="secondary-action run-summary-toggle" type="button" aria-expanded={summaryPanelShown} aria-controls="run-summary"
              onClick={toggleSummary}>Çalışma özeti</button>}
            {(canRun || completedCount >= 2) && <button className="secondary-action" type="button"
              onClick={() => setDialog({ type: "compare" })}>Karşılaştır</button>}
          </div>
        </div>}
        {section === "planning" && <RunStateNotice pending={pending} displayed={displayedRun} source={sourceLine}
          onShowUnassigned={openUnassigned} onSettings={() => setDialog({ type: "constraints" })} />}
        {phone && section === "planning" && runDetails && completedRun && <RunSummary id="run-summary" mode="inline" run={completedRun} onShowUnassigned={openUnassigned} />}
        </div>
        <div className="workspace-alerts" role="alert">
          {loadError && <div className="workspace-message"><span>{loadError}</span>
            <button className="secondary-action" type="button" onClick={() => void load()}>Yeniden dene</button></div>}
          {actionError && <div className="workspace-message">{actionError}</div>}
          {history.error && <div className="workspace-message">{history.error}</div>}
          {section === "planning" && history.failure && <div className="workspace-message">
            <RunFailureMessage run={history.failure} previous={completedRun} canRetry={!history.submitting && !pending}
              onRetry={retryFailure} onSettings={() => setDialog({ type: "constraints" })} />
          </div>}
        </div>
        {section === "planning" && workspace && !canRun && hasExample && <p id="run-explanation">Çalışma için teslimat, araç ve depo gerekli.</p>}
        <p className="sr-only" role="status" aria-live="polite">{pending ? `Çalışma ${runStatusNames[pending.status].toLowerCase()}…` : history.announcement || notice}</p>
        <p className="sr-only" role="status" aria-live="polite" data-testid="route-visibility-status">{visibilityNote}</p>
        {unavailable && <p className="sr-only" id="workspace-unavailable">{loadError ? "Plan verileri yüklenemedi, bu işlem kullanılamıyor. Yeniden deneyin." : "Plan verileri yükleniyor, bu işlem yüklenince kullanılabilir."}</p>}
        {notice && <p className="workspace-notice">{notice}</p>}
        {section === "planning" && previewRun && <div className="workspace-notice">
          <span>Harita önizlemesi · {algorithmNames[previewRun.request.algorithm]}</span>
          <button type="button" className="small-action" onClick={() => { setPreviewRunId(null); setRouteId(null); setInspectorOpen(false); }}>Seçili çalışmaya dön</button>
        </div>}
        {section !== "planning" && <div className="resource-layout" data-inspector={inspectorOpen && !!selected}>
          <ResourceTable kind={section} workspace={data} run={completedRun}
            selectedId={selection?.kind === section ? selection.id : null}
            onSelect={(id, trigger) => choose({ kind: section, id }, trigger as HTMLButtonElement | undefined)}
            onEdit={(id) => { const record = data[section].find((item) => item.id === id); if (record) setDialog({ type: "resource", kind: section, record }); }}
            onAdd={() => setDialog({ type: "resource", kind: section })}
            onImport={() => setDialog({ type: "import" })}
            onShowOnMap={section === "vehicles" ? undefined : (id) => showInPlanning(section, id)} />
          {selectionInspector}
        </div>}
        {section === "planning" &&         <div className="plan-grid" data-view={mobileView} data-inspector={inspectorShown}>
          <section className="queue-panel" aria-labelledby="queue-title">
            <a className="skip-link" href="#map-title" onClick={(event) => { event.preventDefault(); skipToMap(); }}>Haritaya geç</a>
            {section === "planning" && <div className="queue-tabs" role="group" aria-label="Plan kuyruğu">
              {([["deliveries", "Teslimatlar"], ["routes", "Rotalar"], ["unassigned", "Atanamayan teslimatlar"]] as const).map(([key, title]) =>
                <button key={key} type="button" aria-pressed={queue === key}
                  onClick={() => { setQueue(key); setSummaryOpen(false); closeInspector(); }}>{title}
                  {key === "unassigned" && result && <span> {result.unassigned.length}</span>}
                </button>)}
            </div>}
            <header className="panel-heading">
              <h2 id="queue-title" ref={queueTitle} tabIndex={-1}>
                {section === "planning" && queue === "routes" ? "Rota listesi" : section === "planning" && queue === "unassigned" ? "Atanamayan teslimatlar" :
                  section === "planning" ? label[kind].plural : "Kayıtlar"}
              </h2>
              {section === "planning" && queue === "deliveries" && <button className="small-action" type="button" {...unavailableProps} onClick={() => setDialog({ type: "resource", kind })}>
                {label[kind].singular} ekle
              </button>}
            </header>
            {(section !== "planning" || queue === "deliveries") ? <><div className="queue-search">
              <label htmlFor="queue-search">Kimlik veya ada göre ara</label>
              <input id="queue-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`${label[kind].singular} ara`} />
            </div>
            {items.length === 0 && <div className="panel-empty">
              <strong>{workspace ? query ? "Eşleşen kayıt yok" : `${label[kind].singular} kaydı yok` : loadError ? "Veri yok" : "Kayıtlar bekleniyor"}</strong>
              <p>{query ? "Aramayı değiştirerek yeniden deneyin." : workspace ? "Kayıt ekleyebilir veya Ankara örnek planıyla başlayabilirsiniz." : loadError ? "Plan verileri yüklenemedi." : "Plan verileri yükleniyor."}</p>
              {query && <button type="button" className="small-action" onClick={() => setQuery("")}>Aramayı temizle</button>}
            </div>}
            {items.length > 0 && <RovingList label={`${label[kind].plural} listesi`}>
              {items.map((item) => {
                const active = selection?.kind === kind && selection.id === item.id;
                const assignment = section === "planning" ? assignments.get(item.id) : undefined;
                return <li key={item.id}>
                  <button type="button" className="queue-row" aria-pressed={active}
                    onClick={(event) => choose({ kind, id: item.id }, event.currentTarget)}>
                    <span><strong>{item.name}</strong>{!item.name.includes(item.id) && <small>{item.id}</small>}</span>
                    {section === "planning" && showRoadResults && unassignedIds.has(item.id) ?
                      <span className="queue-end queue-warning"><span aria-hidden="true">◆ </span>Atanamadı</span> :
                      assignment ? <span className="queue-end queue-assigned"><RouteSwatch index={assignment.routeIndex} />
                        <span>{routeName(assignment.routeIndex)} · {assignment.order}. durak</span></span> :
                      <span className="queue-end">{item.source === "synthetic" ? "Örnek" : sourceName[item.source]}</span>}
                  </button>
                </li>;
              })}
            </RovingList>}</> : queue === "routes" ? (
              routeList?.length ? <><label className="queue-toggle">
                <input type="checkbox" checked={onlySelectedActive} disabled={routeId === null}
                  onChange={(event) => {
                    setOnlySelectedRoute(event.target.checked);
                    setVisibilityNote(event.target.checked ? "Yalnız seçili rota gösteriliyor. 1 rota görünür." :
                      `Tüm seçili rotalar gösteriliyor. ${routeList.filter((route) => !hiddenIds.has(route.vehicle_id)).length}/${routeList.length} rota görünür.`);
                  }} />
                <span>Yalnız seçili rotayı göster{routeId === null && <small> (önce bir rota seçin)</small>}</span>
              </label>
              <div className="route-visibility-bar">
                <span><strong>{visibleRouteCount}</strong>/{routeList.length} görünür{onlySelectedActive && <small> · yalnız seçili</small>}</span>
                <button className="small-action" type="button" onClick={() => setRoutesVisible(routeList.map((route) => route.vehicle_id), true)}
                  disabled={hiddenIds.size === 0}>Tümünü göster</button>
                <button className="small-action" type="button" onClick={() => setRoutesVisible(routeList.map((route) => route.vehicle_id), false)}
                  disabled={hiddenIds.size >= routeList.length}>Tümünü gizle</button>
              </div>
              <RovingList label="Rota listesi">
                {routeList.map((route, index) => {
                  const hidden = hiddenIds.has(route.vehicle_id);
                  const load = routeLoadUtilization(route);
                  return <li key={route.vehicle_id} className="route-row">
                    <label className="route-visibility">
                      <input type="checkbox" checked={!hidden} aria-label={`${routeName(index)} haritada görünür`}
                        onChange={(event) => setRoutesVisible([route.vehicle_id], event.target.checked)} />
                    </label>
                    <button type="button" className="queue-row" aria-pressed={routeId === route.vehicle_id}
                      onClick={(event) => chooseRoute(route.vehicle_id, event.currentTarget)}>
                      <span><strong><RouteSwatch index={index} />{routeName(index)}{hidden && <small> · haritada gizli</small>}</strong>
                        <small>{route.vehicle_id} · {route.stops.length} durak{load != null && ` · yük ${formatRatio(load)}`}</small></span>
                      <span className="queue-end">{formatDistance(route.distance_m)}</span>
                    </button>
                  </li>;
                })}
              </RovingList>
              {idleVehicles.length > 0 && <p className="queue-note">Seçili ama rota almayan {idleVehicles.length} araç: {listIds(idleVehicles)}</p>}
              {skippedVehicles.length > 0 && <p className="queue-note">Bu çalışmaya seçilmeyen {skippedVehicles.length} araç: {listIds(skippedVehicles)}</p>}</>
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
              </RovingList> : <p className="panel-empty">{result ? "Bu çalışmada atanamayan teslimat yok." : "Atanamayan teslimatlar çalışma tamamlandığında görünür."}</p>
            )}
          </section>
          <div className="planning-map">
            <a className="skip-link" href="#queue-title" onClick={(event) => { event.preventDefault(); skipToList(); }}>Listeye geç</a>
            {mapSummary}
            <MapWorkspace points={points} selectedPoint={selectedPoint} focusRequest={focusRequest}
              routes={mapRoutes} selectedRoute={routeId} onSelectRoute={(id) => chooseRoute(id)}
              routeNotice={routeNotice} fitRequest={fitRequest}
              onSelectPoint={(point) => choose({ kind: point.kind === "depot" ? "depots" : "deliveries", id: point.id })} />
          </div>
          {displayingRoute && selectedRoute && <aside className="plan-inspector" aria-label="Rota ayrıntısı">
            <RouteInspector route={selectedRoute} index={selectedRouteIndex}
              deliveries={result?.locations?.deliveries ?? data.deliveries}
              depots={result?.locations?.depots ?? data.depots} dataDate={displayedRun?.data_date}
              highlightStopId={stopHighlight?.routeId === selectedRoute.vehicle_id ? stopHighlight.deliveryId : null}
              assistant={assistantContext?.kind === "route" && <div className="assistant-slot">{assistantToggle}{assistantPanel}</div>}
              onFit={() => fitRoute(selectedRoute.vehicle_id)}
              close={closeInspector} onStop={(id) => {
                const point = { id, kind: "delivery" as const };
                setMapReturn({ routeId: selectedRoute.vehicle_id, deliveryId: id });
                setSelection({ kind: "deliveries", id });
                showOnMap(point);
              }} />
          </aside>}
          {selectionInspector}
          {summaryPanelShown && completedRun && <RunSummary id="run-summary" mode="panel" run={completedRun} headingRef={summaryHeading}
            onShowUnassigned={openUnassigned} onClose={toggleSummary} />}
        </div>}
      </main>
      {dialog?.type === "import" && <ImportDialog close={() => setDialog(null)} onChanged={changed} />}
      {dialog?.type === "resource" && <ResourceDialog {...dialog} workspace={data}
        close={() => setDialog(null)} onChanged={changed} />}
      {dialog?.type === "constraints" && <RunConfigDialog config={history.config} workspace={data}
        droppedVehicleIds={history.droppedVehicleIds} selectionReset={history.selectionReset}
        close={() => setDialog(dialog.back ? { type: dialog.back } : null)}
        onSave={(next) => { history.saveConfig(next); setNotice("Optimizasyon ayarları kaydedildi."); }} />}
      {dialog?.type === "compare" && <CompareDialog close={() => setDialog(null)}
        algorithms={{ runs: history.runs, revision: data.revision, config: history.config,
          canRun, submitting: history.submitting, batch: history.batch, pending, error: history.error,
          onRunAll: () => void history.submitMany(data.revision, comparisonBundle),
          onSettings: () => setDialog({ type: "constraints", back: "compare" }) }}
        pair={{ candidate: baseRun, runs: history.runs, onPreview: (preview) => {
          setPreviewRunId(preview.id); setRouteId(null); setInspectorOpen(false); setQueue("routes");
          setDialog(null); showMapView();
        } }} />}
    </>
  );
}

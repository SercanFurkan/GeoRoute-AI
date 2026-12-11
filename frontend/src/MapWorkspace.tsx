import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeatureCollection, LineString, Point } from "geojson";
import {
  LngLatBounds,
  Map,
  Marker,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "./map.css";

setWorkerUrl(workerUrl);

export interface MapPoint {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  kind: "delivery" | "depot";
  source?: string;
  order?: number;
  routeColor?: string;
  unassigned?: boolean;
}

export interface MapRoute {
  id: string;
  geometry: LineString;
  color: string;
  name: string;
  source?: "road-network" | "schematic";
}

type PointIdentity = Pick<MapPoint, "id" | "kind">;

interface MapWorkspaceProps {
  points?: readonly MapPoint[];
  routes?: readonly MapRoute[];
  selectedPoint?: PointIdentity | string | null;
  selectedRoute?: string | null;
  onSelectPoint?: (point: MapPoint) => void;
  onSelectRoute?: (routeId: string) => void;
  focusRequest?: { pointId: string; serial: number; kind?: MapPoint["kind"] } | null;
  /** Rendered over the lower part of the map surface, for example a selection summary. */
  overlay?: ReactNode;
}

const ankara: [longitude: number, latitude: number] = [32.8597, 39.9334];
const initialZoom = 10;
const minZoom = 3;
const maxZoom = 18;
const localStyleUrl = "/basemap/style.json";
const styleUrl = import.meta.env.VITE_MAP_STYLE_URL?.trim() || localStyleUrl;
const pointSource = "georoute-planning-points";
const routeSource = "georoute-planning-routes";
const pointLayers = ["georoute-delivery", "georoute-unassigned", "georoute-depot"];
const routeLayers = ["georoute-route-path", "georoute-schematic-path"];
const emptyPoints: readonly MapPoint[] = [];
const emptyRoutes: readonly MapRoute[] = [];
const coordinateFormat = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const cooperativeHints = {
  "CooperativeGesturesHandler.WindowsHelpText": "Yakınlaştırmak için Ctrl + tekerlek kullanın",
  "CooperativeGesturesHandler.MacHelpText": "Yakınlaştırmak için ⌘ + tekerlek kullanın",
  "CooperativeGesturesHandler.MobileHelpText": "Haritayı kaydırmak için iki parmak kullanın",
};
const zoomFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

type MapState = "loading" | "available" | "unavailable";
type Basemap = "loading" | "configured" | "failed";

const basemapText: Record<Basemap, string> = {
  loading: "Altlık yükleniyor",
  configured: styleUrl === localStyleUrl ? "Yerel Ankara altlığı" : "Yapılandırılan altlık",
  failed: "Altlık yüklenemedi",
};

function pointKey({ kind, id }: PointIdentity) {
  return `${kind}:${id}`;
}

function pointsGeoJson(points: readonly MapPoint[], selected: MapPoint | null): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: points.map((point) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
      properties: {
        key: pointKey(point),
        kind: point.kind,
        selected: point === selected,
        color: point.routeColor && point.order ? point.routeColor : null,
        unassigned: Boolean(point.unassigned),
      },
    })),
  };
}

function routeLabelKey(route: MapRoute, long: boolean) {
  const number = route.name.match(/\d+/)?.[0] ?? route.name;
  return `georoute-route-label:${long ? route.name : `R${Number(number)}`}:${route.color}`;
}

// Route numbers are drawn as small images because the local basemap style has no glyph source.
// They give every route a name that does not depend on its colour.
function ensureRouteLabels(map: Map, routes: readonly MapRoute[]) {
  for (const route of routes) {
    for (const long of [false, true]) {
      const key = routeLabelKey(route, long);
      if (map.hasImage(key)) continue;
      const text = long ? route.name : `R${Number(route.name.match(/\d+/)?.[0] ?? 0)}`;
      const scale = 2;
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) return;
      const font = `600 ${long ? 13 : 11}px "IBM Plex Sans", system-ui, sans-serif`;
      context.font = font;
      const width = Math.ceil(context.measureText(text).width) + 14;
      const height = long ? 22 : 18;
      canvas.width = width * scale;
      canvas.height = height * scale;
      context.scale(scale, scale);
      context.font = font;
      context.fillStyle = "#ffffff";
      context.beginPath();
      context.roundRect(0, 0, width, height, 4);
      context.fill();
      context.fillStyle = route.color;
      context.beginPath();
      context.roundRect(1.5, 1.5, width - 3, height - 3, 3);
      context.fill();
      context.fillStyle = "#ffffff";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(text, width / 2, height / 2 + 0.5);
      map.addImage(key, context.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: scale });
    }
  }
}

function routesGeoJson(routes: readonly MapRoute[], selected: string | null): FeatureCollection<LineString> {
  return {
    type: "FeatureCollection",
    features: routes.map((route) => ({
      type: "Feature",
      geometry: route.geometry,
      properties: {
        key: route.id,
        color: route.color,
        schematic: route.source === "schematic",
        selected: route.id === selected,
        shortLabel: routeLabelKey(route, false),
        longLabel: routeLabelKey(route, true),
      },
    })),
  };
}

function addPlanningLayers(map: Map, container: HTMLElement) {
  const tokens = getComputedStyle(container);
  const ink = tokens.getPropertyValue("--color-ink").trim();
  const warning = tokens.getPropertyValue("--workspace-warning").trim() || "#744313";
  const base = tokens.getPropertyValue("--color-base").trim();
  const selected: ExpressionSpecification = ["boolean", ["get", "selected"], false];
  const hovered: ExpressionSpecification = ["boolean", ["feature-state", "hovered"], false];

  map.addSource(routeSource, { type: "geojson", data: routesGeoJson(emptyRoutes, null), promoteId: "key" });
  map.addSource(pointSource, { type: "geojson", data: pointsGeoJson(emptyPoints, null), promoteId: "key" });

  map.addLayer({
    id: "georoute-route-casing",
    type: "line",
    source: routeSource,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": base,
      "line-width": ["case", selected, 9, hovered, 8, 6],
    },
  });

  routeLayers.forEach((id, index) => {
    map.addLayer({
      id,
      type: "line",
      source: routeSource,
      filter: ["==", ["get", "schematic"], index === 1],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["case", selected, 5, hovered, 4, 3],
        ...(index === 1 ? { "line-dasharray": [2, 2] } : {}),
      },
    });
  });

  const labelLayout = {
    "symbol-placement": "line" as const,
    "icon-rotation-alignment": "viewport" as const,
    "icon-allow-overlap": false,
    "icon-padding": 6,
  };
  map.addLayer({
    id: "georoute-route-label",
    type: "symbol",
    source: routeSource,
    filter: ["!", selected],
    layout: { ...labelLayout, "icon-image": ["get", "shortLabel"], "symbol-spacing": 320 },
  });
  map.addLayer({
    id: "georoute-route-label-selected",
    type: "symbol",
    source: routeSource,
    filter: selected,
    layout: { ...labelLayout, "icon-image": ["get", "longLabel"], "symbol-spacing": 220, "symbol-sort-key": 0 },
  });

  map.addLayer({
    id: "georoute-point-selection",
    type: "circle",
    source: pointSource,
    filter: ["==", ["get", "selected"], true],
    paint: {
      "circle-color": base,
      "circle-radius": 12,
      "circle-stroke-color": ink,
      "circle-stroke-width": 2,
    },
  });

  const isUnassigned: ExpressionSpecification = ["boolean", ["get", "unassigned"], false];
  map.addLayer({
    id: pointLayers[0],
    type: "circle",
    source: pointSource,
    filter: ["all", ["==", ["get", "kind"], "delivery"], ["!", isUnassigned]],
    layout: { "circle-sort-key": ["case", selected, 1, 0] },
    paint: {
      "circle-color": ["coalesce", ["get", "color"], ink],
      "circle-radius": ["case", selected, 7, hovered, 7, 5.5],
      "circle-stroke-color": base,
      "circle-stroke-width": 2,
    },
  });

  const diamondSize = 36;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = diamondSize;
  const context = canvas.getContext("2d");
  if (context) {
    const half = diamondSize / 2;
    const diamond = (radius: number, fill: string) => {
      context.beginPath();
      context.moveTo(half, half - radius);
      context.lineTo(half + radius, half);
      context.lineTo(half, half + radius);
      context.lineTo(half - radius, half);
      context.closePath();
      context.fillStyle = fill;
      context.fill();
    };
    diamond(half - 1, base);
    diamond(half - 3, warning);
    diamond(half - 7, base);
    context.fillStyle = warning;
    context.fillRect(half - 1.5, half - 6, 3, 8);
    context.fillRect(half - 1.5, half + 4, 3, 3);
    map.addImage("georoute-unassigned-diamond", context.getImageData(0, 0, diamondSize, diamondSize), { pixelRatio: 2 });
    map.addLayer({
      id: pointLayers[1],
      type: "symbol",
      source: pointSource,
      filter: ["all", ["==", ["get", "kind"], "delivery"], isUnassigned],
      layout: {
        "icon-image": "georoute-unassigned-diamond",
        "icon-size": ["case", selected, 1.3, 1],
        "icon-overlap": "always",
        "icon-ignore-placement": true,
      },
    });
  }

  const pixelSize = 22;
  const pixels = new Uint8Array(pixelSize * pixelSize * 4);
  const color = ink.replace("#", "");
  for (let y = 0; y < pixelSize; y++) {
    for (let x = 0; x < pixelSize; x++) {
      const fill = x >= 3 && x < pixelSize - 3 && y >= 3 && y < pixelSize - 3;
      const channel = (index: number) => fill ? Number.parseInt(color.slice(index, index + 2), 16) : 255;
      pixels.set([channel(0), channel(2), channel(4), 255], (y * pixelSize + x) * 4);
    }
  }
  map.addImage("georoute-depot-square", { width: pixelSize, height: pixelSize, data: pixels }, { pixelRatio: 2 });
  map.addLayer({
    id: pointLayers[2],
    type: "symbol",
    source: pointSource,
    filter: ["==", ["get", "kind"], "depot"],
    layout: {
      "icon-image": "georoute-depot-square",
      "icon-size": ["case", selected, 1.35, 1],
      "icon-overlap": "always",
      "icon-ignore-placement": true,
    },
  });
}

function pointHit(map: Map, event: MapMouseEvent): MapGeoJSONFeature | undefined {
  const { x, y } = event.point;
  const layers = pointLayers.filter((layer) => map.getLayer(layer));
  if (!layers.length) return;
  const features = map.queryRenderedFeatures([[x - 12, y - 12], [x + 12, y + 12]], { layers });
  let nearest: MapGeoJSONFeature | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const feature of features) {
    if (feature.geometry.type !== "Point") continue;
    const [longitude, latitude] = feature.geometry.coordinates;
    const center = map.project([longitude, latitude]);
    const nextDistance = center.dist(event.point);
    if (nextDistance < distance) {
      distance = nextDistance;
      nearest = feature;
    }
  }
  return nearest;
}

function routeHit(map: Map, event: MapMouseEvent): MapGeoJSONFeature | undefined {
  const { x, y } = event.point;
  const layers = routeLayers.filter((layer) => map.getLayer(layer));
  return layers.length ? map.queryRenderedFeatures([[x - 8, y - 8], [x + 8, y + 8]], { layers })[0] : undefined;
}

function useCoarsePointer() {
  const [coarse, setCoarse] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return coarse;
}

export function MapWorkspace({
  points = emptyPoints,
  routes = emptyRoutes,
  selectedPoint = null,
  selectedRoute = null,
  onSelectPoint,
  onSelectRoute,
  focusRequest,
  overlay,
}: MapWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const appliedFocus = useRef<number | null>(null);
  const [mapState, setMapState] = useState<MapState>("loading");
  const [basemap, setBasemap] = useState<Basemap>("loading");
  const [basemapDate, setBasemapDate] = useState<string>();
  const [camera, setCamera] = useState({ longitude: ankara[0], latitude: ankara[1], zoom: initialZoom });
  const pointIndex = useMemo(() => new globalThis.Map(points.map((point) => [pointKey(point), point])), [points]);
  const routeIndex = useMemo(() => new globalThis.Map(routes.map((route) => [route.id, route])), [routes]);
  const activePoint = typeof selectedPoint === "string"
    ? pointIndex.get(selectedPoint) ?? points.find((point) => point.id === selectedPoint) ?? null
    : selectedPoint && pointIndex.get(pointKey(selectedPoint)) || null;
  const activeRoute = selectedRoute && routeIndex.get(selectedRoute);
  const pointsData = useMemo(() => pointsGeoJson(points, activePoint), [points, activePoint]);
  const routesData = useMemo(() => routesGeoJson(routes, selectedRoute), [routes, selectedRoute]);

  const refreshOverlays = useEffectEvent((map: Map) => {
    map.getContainer().dataset.mapReady = "false";
    ensureRouteLabels(map, routes);
    map.getSource<GeoJSONSource>(pointSource)?.setData(pointsData);
    map.getSource<GeoJSONSource>(routeSource)?.setData(routesData);
  });

  const getHit = useEffectEvent((map: Map, event: MapMouseEvent) => {
    const feature = (onSelectPoint && pointHit(map, event)) || (onSelectRoute && routeHit(map, event));
    if (!feature || typeof feature.id !== "string") return;
    const point = feature.source === pointSource ? pointIndex.get(feature.id) : undefined;
    const route = feature.source === routeSource ? routeIndex.get(feature.id) : undefined;
    if (point) return { feature, item: point, type: "point" as const };
    if (route) return { feature, item: route, type: "route" as const };
  });

  const selectHit = useEffectEvent((map: Map, event: MapMouseEvent) => {
    const hit = getHit(map, event);
    if (hit?.type === "point") onSelectPoint?.(hit.item);
    else if (hit?.type === "route") onSelectRoute?.(hit.item.id);
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const land = getComputedStyle(container).getPropertyValue("--color-map-land").trim();
    const offlineStyle: StyleSpecification = {
      version: 8,
      sources: {},
      layers: [{ id: "background", type: "background", paint: { "background-color": land } }],
    };

    let map: Map;
    try {
      map = new Map({
        container,
        style: styleUrl,
        center: ankara,
        zoom: initialZoom,
        minZoom,
        maxZoom,
        maxPitch: 0,
        dragRotate: false,
        doubleClickZoom: false,
        pitchWithRotate: false,
        cooperativeGestures: true,
        locale: cooperativeHints,
        attributionControl: { compact: false },
      });
    } catch {
      setMapState("unavailable");
      return;
    }

    mapRef.current = map;
    const canvas = map.getCanvas();
    canvas.setAttribute("aria-label", "Etkileşimli harita");
    canvas.setAttribute("aria-describedby", "map-instructions");
    map.keyboard.disableRotation();
    map.touchZoomRotate.disableRotation();
    map.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");

    const hover = new Popup({
      className: "planning-map-tooltip",
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      maxWidth: "min(16rem, 65vw)",
      offset: 12,
    });
    let hovered: MapGeoJSONFeature | undefined;

    function clearHover() {
      if (hovered && map.getSource(hovered.source)) {
        map.removeFeatureState({ source: hovered.source, id: hovered.id }, "hovered");
      }
      hovered = undefined;
      canvas.style.cursor = "";
      hover.remove();
    }

    let fallback = false;

    function useOfflineStyle() {
      if (fallback) return;
      fallback = true;
      clearHover();
      setBasemap("failed");
      map.setStyle(offlineStyle, { diff: false });
    }

    const setReady = (ready: boolean) => { container.dataset.mapReady = String(ready); };
    setReady(false);
    map.on("idle", () => setReady(true));
    map.on("movestart", () => setReady(false));
    map.on("sourcedataloading", () => setReady(false));

    let styleReady = false;
    const styleDeadline = window.setTimeout(useOfflineStyle, 8_000);
    map.on("style.load", () => {
      styleReady = true;
      setReady(false);
      window.clearTimeout(styleDeadline);
      const metadata = map.getStyle().metadata;
      const date = metadata && typeof metadata === "object" && "georoute:dataDate" in metadata
        ? metadata["georoute:dataDate"]
        : undefined;
      if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
        setBasemapDate(date.split("-").reverse().join("."));
      }
      addPlanningLayers(map, container);
      refreshOverlays(map);
      setMapState("available");
      if (!fallback) setBasemap("configured");
    });
    let disposed = false;
    map.on("error", (event) => {
      const sourceId = "sourceId" in event && typeof event.sourceId === "string" ? event.sourceId : null;
      if (sourceId === pointSource || sourceId === routeSource) return;
      // Only style loading and basemap source failures switch to the offline fallback.
      if (styleReady && !sourceId) return;
      // Validation can emit an error while MapLibre is still installing the current style.
      queueMicrotask(() => {
        if (!disposed) useOfflineStyle();
      });
    });
    map.on("webglcontextlost", () => setMapState("unavailable"));
    map.on("moveend", () => {
      const center = map.getCenter().wrap();
      setCamera({ longitude: center.lng, latitude: center.lat, zoom: map.getZoom() });
    });
    map.on("movestart", clearHover);
    map.on("click", (event) => {
      clearHover();
      selectHit(map, event);
    });
    map.on("mousemove", (event) => {
      const hit = getHit(map, event);
      if (!hit) {
        clearHover();
        return;
      }
      if (hovered?.id !== hit.feature.id || hovered?.source !== hit.feature.source) {
        clearHover();
        hovered = hit.feature;
        map.setFeatureState({ source: hovered.source, id: hovered.id }, { hovered: true });
        canvas.style.cursor = "pointer";
        hover.setText(hit.item.name);
      }
      hover.setLngLat(hit.type === "point"
        ? [hit.item.longitude, hit.item.latitude]
        : event.lngLat);
      if (!hover.isOpen()) hover.addTo(map);
    });
    map.on("mouseout", clearHover);

    return () => {
      disposed = true;
      window.clearTimeout(styleDeadline);
      hover.remove();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map) refreshOverlays(map);
  }, [pointsData, routesData]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState !== "available") return;
    const badges = points.flatMap((point) => {
      if (point.order === undefined) return [];
      const element = document.createElement("span");
      element.className = "map-stop-order";
      element.style.backgroundColor = point.routeColor ?? "#0d574a";
      element.textContent = String(point.order);
      element.setAttribute("aria-hidden", "true");
      const marker = new Marker({ element }).setLngLat([point.longitude, point.latitude]).addTo(map);
      return [{ element, marker, order: point.order, longitude: point.longitude, latitude: point.latitude }];
    }).sort((left, right) => left.order - right.order);
    // Numbers that would overlap a lower-numbered badge are hidden. The list keeps the full order.
    const declutter = () => {
      const shown: { x: number; y: number }[] = [];
      for (const badge of badges) {
        const { x, y } = map.project([badge.longitude, badge.latitude]);
        const overlaps = shown.some((other) => Math.hypot(other.x - x, other.y - y) < 19);
        badge.element.style.visibility = overlaps ? "hidden" : "";
        if (!overlaps) shown.push({ x, y });
      }
    };
    declutter();
    map.on("move", declutter);
    return () => {
      map.off("move", declutter);
      badges.forEach(({ marker }) => marker.remove());
    };
  }, [mapState, points]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState !== "available" || !focusRequest || appliedFocus.current === focusRequest.serial) return;
    const point = focusRequest.kind
      ? pointIndex.get(pointKey({ kind: focusRequest.kind, id: focusRequest.pointId }))
      : points.find((entry) => entry.id === focusRequest.pointId);
    if (!point) return;
    appliedFocus.current = focusRequest.serial;
    map.resize();
    map.jumpTo({
      center: [point.longitude, point.latitude],
      zoom: Math.max(map.getZoom(), 14),
    });
  }, [focusRequest, mapState, pointIndex, points]);

  function changeZoom(step: number) {
    const map = mapRef.current;
    if (map) map.jumpTo({ zoom: map.getZoom() + step });
  }

  function resetCamera() {
    mapRef.current?.jumpTo({ center: ankara, zoom: initialZoom });
  }

  function fitVisible() {
    const map = mapRef.current;
    if (!map) return;
    const bounds = new LngLatBounds();
    const matchingRoute = routes.find((route) => route.id === selectedRoute);
    const visibleRoutes = matchingRoute ? [matchingRoute] : routes;
    if (visibleRoutes.length) {
      for (const { geometry } of visibleRoutes) {
        for (const [longitude, latitude] of geometry.coordinates) bounds.extend([longitude, latitude]);
      }
    } else {
      for (const { longitude, latitude } of points) bounds.extend([longitude, latitude]);
    }
    if (!bounds.isEmpty()) {
      const wide = map.getContainer().clientWidth >= 640;
      map.fitBounds(bounds, { padding: { top: 40, right: wide ? 148 : 48, bottom: 46, left: 40 }, maxZoom: 14, duration: 0 });
    }
  }

  const touch = useCoarsePointer();
  const mapAvailable = mapState === "available";
  const latitude = `${coordinateFormat.format(Math.abs(camera.latitude))}° ${camera.latitude < 0 ? "G" : "K"}`;
  const longitude = `${coordinateFormat.format(Math.abs(camera.longitude))}° ${camera.longitude < 0 ? "B" : "D"}`;
  const showEmptyFallback = mapAvailable && basemap === "failed" && points.length === 0 && routes.length === 0;

  return (
    <section className="map-panel" aria-labelledby="map-title">
      <header className="map-panel-header">
        <h2 id="map-title">Harita</h2>
        {points.length > 0 && (
          <ul className="planning-map-legend" aria-label="Harita işaretleri">
            {points.some((point) => point.kind === "delivery" && !point.unassigned) && <li data-marker="delivery">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /></svg>Teslimat</li>}
            {points.some((point) => point.kind === "depot") && <li data-marker="depot">
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" /></svg>Depo</li>}
            {points.some((point) => point.unassigned) && <li data-marker="unassigned">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path className="outer" d="M8 .5 15.5 8 8 15.5.5 8Z" /><path className="inner" d="M8 3.5 12.5 8 8 12.5 3.5 8Z" />
                <path className="mark" d="M7.25 5h1.5v4h-1.5ZM7.25 10h1.5v1.5h-1.5Z" /></svg>Atanamadı (uyarı)</li>}
          </ul>
        )}
        <ul className="map-provenance" aria-label="Harita veri kaynakları">
          <li>{basemapText[basemap]}{basemap === "configured" && basemapDate && ` · ${basemapDate}`}</li>
          {routes.length === 0 && <li>Rota verisi yok</li>}
          {routes.some((route) => route.source === "road-network") && <li>Rota: Yol ağı</li>}
          {routes.some((route) => route.source === "schematic") && <li>Rota: Şematik</li>}
          {routes.some((route) => !route.source) && <li>Rota kaynağı belirtilmedi</li>}
        </ul>
      </header>

      <div className="map-surface">
        <div ref={containerRef} className="map-canvas planning-map-canvas" />
        {mapAvailable && (
          <div className="map-controls" role="group" aria-label="Harita denetimleri">
            <button type="button" onClick={() => changeZoom(1)} aria-label="Yakınlaştır" title="Yakınlaştır"
              aria-disabled={camera.zoom >= maxZoom}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10" /></svg>
            </button>
            <button type="button" onClick={() => changeZoom(-1)} aria-label="Uzaklaştır" title="Uzaklaştır"
              aria-disabled={camera.zoom <= minZoom}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" /></svg>
            </button>
            <button className="reset-camera" type="button" onClick={resetCamera}>
              Ankara’ya dön
            </button>
            {(routes.length > 0 || points.length > 0) && <button className="reset-camera" type="button" onClick={fitVisible}>
              Görünüme sığdır
            </button>}
          </div>
        )}

        {overlay}

        {(!mapAvailable || showEmptyFallback) && (
          <div className="map-notice">
            {showEmptyFallback && <span className="map-crosshair" aria-hidden="true" />}
            <p>
              {mapState === "loading" && "Harita hazırlanıyor"}
              {mapState === "unavailable" && "Harita görüntülenemiyor"}
              {showEmptyFallback && "Harita altlığı yüklenemedi"}
            </p>
          </div>
        )}
      </div>

      <footer className="map-panel-footer">
        {mapAvailable && (
          <p className="camera-position" data-testid="camera-position">
            <span>Merkez {latitude}, {longitude}</span>
            <span>Yakınlaştırma {zoomFormat.format(camera.zoom)}</span>
          </p>
        )}
      </footer>
      <div className="map-instructions planning-map-instructions" id="map-instructions">
        {activePoint ? (
          <span className="planning-map-selection">
            {activePoint.kind === "depot" ? "Seçili depo" : "Seçili teslimat"} · {activePoint.name}
            {activePoint.source === "synthetic" ? " (Örnek veri)" : ""}
          </span>
        ) : activeRoute ? (
          <span className="planning-map-selection">Seçili rota · {activeRoute.name}</span>
        ) : mapAvailable && (
          touch
            ? "Kayıtları haritadan veya listeden seçin. Haritayı iki parmakla kaydırıp yakınlaştırın. Düğmeler, Görünüme sığdır ve Liste görünümü aynı işleri yapar."
            : "Kayıtları haritadan veya listeden seçin. Harita odaktayken ok tuşlarıyla gezinin. Tekerlekle yakınlaştırmak için Ctrl veya ⌘ tuşunu basılı tutun."
        )}
      </div>
    </section>
  );
}

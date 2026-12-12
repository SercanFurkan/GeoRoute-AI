import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeatureCollection, LineString, Point } from "geojson";
import {
  LngLatBounds,
  Map,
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
import { routeDash, routeSlotCount } from "./runs-api";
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
  /** Route the stop belongs to. Optional; lets the map dim stops of inactive routes and fit a route's stops. */
  routeId?: string;
  /** Short operational facts shown in the map card, e.g. "Rota 01 · 3. durak · Varış 09:12". */
  detail?: string;
}

export interface MapRoute {
  id: string;
  geometry: LineString;
  color: string;
  name: string;
  source?: "road-network" | "schematic";
  /** Colour/pattern slot (0-based). Defaults to the position in `routes`. */
  slot?: number;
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
  /** Fits the camera to these routes (geometry, else their stop points) whenever `serial` changes. */
  fitRequest?: { routeIds: string[]; serial: number } | null;
  /** Persistent status line in the map footer, for example routes without road geometry. */
  routeNotice?: string;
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
const anchorSource = "georoute-planning-route-anchors";
const pointLayers = ["georoute-delivery", "georoute-unassigned", "georoute-depot"];
const pathLayers = Array.from({ length: routeSlotCount }, (_, slot) => `georoute-route-path-${slot}`);
const routeLayers = [...pathLayers, "georoute-schematic-path"];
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

// A route that is not selected, while another one is, stays at 3:1 or better against the
// basemap fills (measured for the six route/0x colours on land, green and water).
const inactiveRouteOpacity = 0.75;
const listPathHint = "Liste görünümü kullanılabilir.";

type MapState = "loading" | "available" | "unavailable";
type Basemap = "loading" | "configured" | "failed";
type LayerKey = "deliveries" | "depots" | "routes" | "numbers" | "unassigned";
type LayerState = Record<LayerKey, boolean>;

const basemapText: Record<Basemap, string> = {
  loading: "Altlık yükleniyor",
  configured: styleUrl === localStyleUrl ? "Yerel Ankara altlığı" : "Yapılandırılan altlık",
  failed: "Altlık yüklenemedi",
};

const layerOptions: { key: LayerKey; label: string }[] = [
  { key: "deliveries", label: "Teslimatlar" },
  { key: "depots", label: "Depolar" },
  { key: "routes", label: "Rotalar" },
  { key: "numbers", label: "Durak numaraları" },
  { key: "unassigned", label: "Atanamayan teslimatlar" },
];
const allLayersVisible: LayerState = { deliveries: true, depots: true, routes: true, numbers: true, unassigned: true };

// Style layer ids by the layer-control entry that owns them. Rings follow the point groups by filter.
const layerIds: Record<LayerKey, string[]> = {
  deliveries: ["georoute-delivery"],
  depots: ["georoute-depot", "georoute-depot-label"],
  routes: [
    "georoute-route-casing", ...routeLayers, "georoute-route-label",
    "georoute-route-label-selected", "georoute-route-anchor", "georoute-route-anchor-selected",
  ],
  numbers: ["georoute-stop-number", "georoute-stop-number-selected"],
  unassigned: ["georoute-unassigned"],
};

function pointKey({ kind, id }: PointIdentity) {
  return `${kind}:${id}`;
}

function pointGroup(point: MapPoint) {
  return point.kind === "depot" ? "depot" : point.unassigned ? "unassigned" : "delivery";
}

const stopImagePrefix = "georoute-stop:";
const depotLabelPrefix = "georoute-depot-label:";

function stopImageKey(order: number, color: string) {
  return `${stopImagePrefix}${order}:${color}`;
}

function pointsGeoJson(
  points: readonly MapPoint[],
  selected: MapPoint | null,
  selectedRoute: string | null,
): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: points.map((point) => {
      const numbered = point.order !== undefined && point.kind === "delivery" && !point.unassigned;
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
        properties: {
          key: pointKey(point),
          kind: point.kind,
          group: pointGroup(point),
          selected: point === selected,
          color: point.routeColor && point.order ? point.routeColor : null,
          unassigned: Boolean(point.unassigned),
          // Only stops that are known to belong to another route fade while a route is selected.
          inactive: Boolean(selectedRoute && numbered && point.routeId && point.routeId !== selectedRoute),
          order: point.order ?? 0,
          ...(numbered ? { stopImage: stopImageKey(point.order as number, point.routeColor ?? "#0d574a") } : {}),
          ...(point.kind === "depot" ? { labelImage: `${depotLabelPrefix}${point.name}` } : {}),
        },
      };
    }),
  };
}

function mapCard(title: string, detail?: string) {
  const card = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = title;
  card.append(heading);
  for (const line of detail?.split(" · ") ?? []) {
    const row = document.createElement("span");
    row.textContent = line;
    card.append(row);
  }
  return card;
}

function routeShortText(route: MapRoute) {
  return `R${Number(route.name.match(/\d+/)?.[0] ?? 0)}`;
}

function routeLabelKey(route: MapRoute, long: boolean) {
  const number = route.name.match(/\d+/)?.[0] ?? route.name;
  return `georoute-route-label:${long ? route.name : `R${Number(number)}`}:${route.color}`;
}

function textImage(
  text: string,
  { size, height, weight = 600, fill, ink, border, pad = 7 }:
    { size: number; height: number; weight?: number; fill: string; ink: string; border?: string; pad?: number },
) {
  const scale = 2;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  const font = `${weight} ${size}px "IBM Plex Sans", system-ui, sans-serif`;
  context.font = font;
  const width = Math.max(height, Math.ceil(context.measureText(text).width) + pad * 2);
  canvas.width = width * scale;
  canvas.height = height * scale;
  context.scale(scale, scale);
  context.font = font;
  context.fillStyle = border ?? "#ffffff";
  context.beginPath();
  context.roundRect(0, 0, width, height, Math.min(4, height / 2));
  context.fill();
  context.fillStyle = fill;
  context.beginPath();
  context.roundRect(1.5, 1.5, width - 3, height - 3, Math.min(3, height / 2));
  context.fill();
  context.fillStyle = ink;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, width / 2, height / 2 + 0.5);
  return { data: context.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: scale };
}

// Numbered stop pin: a teardrop in the route colour with a white rim and the stop number inside.
// The image is anchored at its tip (icon-anchor bottom), so the tip sits on the delivery location.
function pinImage(text: string, fill: string) {
  const scale = 2;
  const width = text.length > 2 ? 30 : 26;
  const height = 34;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  canvas.width = width * scale;
  canvas.height = height * scale;
  context.scale(scale, scale);
  const cx = width / 2;
  const r = width / 2 - 1.5;
  const cy = r + 1.5;
  const drawPin = (radius: number) => {
    context.beginPath();
    context.arc(cx, cy, radius, Math.PI * 0.8, Math.PI * 0.2);
    context.lineTo(cx, height - 1.5 - (r - radius));
    context.closePath();
  };
  context.shadowColor = "rgba(24, 40, 33, 0.28)";
  context.shadowBlur = 2;
  context.shadowOffsetY = 1;
  context.fillStyle = "#ffffff";
  drawPin(r);
  context.fill();
  context.shadowColor = "transparent";
  context.fillStyle = fill;
  drawPin(r - 2);
  context.fill();
  context.fillStyle = "#ffffff";
  context.font = `600 ${text.length > 2 ? 10 : 11}px "IBM Plex Sans", system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, cx, cy + 0.5);
  return { data: context.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: scale };
}

// Route numbers are drawn as small images because the local basemap style has no glyph source.
// They give every route a name that does not depend on its colour.
function ensureRouteLabels(map: Map, routes: readonly MapRoute[]) {
  for (const route of routes) {
    for (const long of [false, true]) {
      const key = routeLabelKey(route, long);
      if (map.hasImage(key)) continue;
      const image = textImage(long ? route.name : routeShortText(route), {
        size: long ? 13 : 11,
        height: long ? 22 : 18,
        fill: route.color,
        ink: "#ffffff",
        border: "#ffffff",
        pad: 7,
      });
      if (image) map.addImage(key, image.data, { pixelRatio: image.pixelRatio });
    }
  }
}

// Stop numbers and depot names are generated on demand, so no marker element exists per point.
function addMissingImage(map: Map, id: string) {
  if (map.hasImage(id)) return;
  const stop = id.startsWith(stopImagePrefix) ? /^georoute-stop:(\d+):(.+)$/.exec(id) : null;
  const image = stop
    ? pinImage(stop[1], stop[2])
    : id.startsWith(depotLabelPrefix)
      ? textImage(
        id.slice(depotLabelPrefix.length).replace(/^(.{26}).+$/, "$1…"),
        { size: 11, height: 20, weight: 600, fill: "#ffffff", ink: "#182821", border: "#182821", pad: 6 },
      )
      : null;
  if (image) map.addImage(id, image.data, { pixelRatio: image.pixelRatio });
}

// Images are added before the data that names them. The styleimagemissing handler is only a safety net.
function ensurePointImages(map: Map, points: readonly MapPoint[]) {
  for (const point of points) {
    if (point.kind === "depot") addMissingImage(map, `${depotLabelPrefix}${point.name}`);
    else if (point.order !== undefined && !point.unassigned) {
      addMissingImage(map, stopImageKey(point.order, point.routeColor ?? "#0d574a"));
    }
  }
}

function routesGeoJson(routes: readonly MapRoute[], selected: string | null): FeatureCollection<LineString> {
  return {
    type: "FeatureCollection",
    features: routes.map((route, index) => ({
      type: "Feature",
      geometry: route.geometry,
      properties: {
        key: route.id,
        color: route.color,
        schematic: route.source === "schematic",
        selected: route.id === selected,
        dim: Boolean(selected) && route.id !== selected,
        index,
        slot: (route.slot ?? index) % routeSlotCount,
        shortLabel: routeLabelKey(route, false),
        longLabel: routeLabelKey(route, true),
      },
    })),
  };
}

const metersPerDegreeLat = 110_540;
const metersPerDegreeLng = 111_320 * Math.cos((ankara[1] * Math.PI) / 180);
const anchorCandidates = 60;
// Anchors keep at least this clearance (m) from stops, other labels and other routes' lines when the geometry allows.
const clearanceCap = 2600;

// One label position per route, taken from the geometry. Candidates are spread along the route and the one
// with the most clearance from stops, from earlier routes' labels and from other routes' lines wins, so shared
// corridors and stop numbers do not hide it. These labels are placed first and may overlap, so every route keeps one.
function routeAnchorsGeoJson(
  routes: readonly MapRoute[],
  points: readonly MapPoint[],
  selected: string | null,
): FeatureCollection<Point> {
  // Depots weigh 2.5 times more: their name label extends well beside the square.
  const stops = points.map((point) => [
    point.longitude * metersPerDegreeLng,
    point.latitude * metersPerDegreeLat,
    point.kind === "depot" ? 0.4 : 1,
  ]);
  const metricLines = routes.map((route) => route.geometry.coordinates.map(([longitude, latitude]) =>
    [longitude * metersPerDegreeLng, latitude * metersPerDegreeLat]));
  const chosen: number[][] = [];
  const features: FeatureCollection<Point>["features"] = [];
  routes.forEach((route, index) => {
    const line = route.geometry.coordinates;
    if (line.length < 2) return;
    const metric = metricLines[index];
    const others = metricLines.filter((_, other) => other !== index);
    const cumulative = [0];
    for (let step = 1; step < metric.length; step++) {
      cumulative.push(cumulative[step - 1] + Math.hypot(metric[step][0] - metric[step - 1][0], metric[step][1] - metric[step - 1][1]));
    }
    const length = cumulative[cumulative.length - 1];
    if (!(length > 0)) return;
    let best: { score: number; coordinates: [number, number]; metric: number[] } | undefined;
    let segment = 1;
    for (let candidate = 6; candidate <= anchorCandidates - 7; candidate++) {
      const fraction = (candidate + 0.5) / anchorCandidates;
      const distance = fraction * length;
      while (segment < cumulative.length - 1 && cumulative[segment] < distance) segment++;
      const span = cumulative[segment] - cumulative[segment - 1] || 1;
      const t = Math.min(1, Math.max(0, (distance - cumulative[segment - 1]) / span));
      const here = [
        metric[segment - 1][0] + (metric[segment][0] - metric[segment - 1][0]) * t,
        metric[segment - 1][1] + (metric[segment][1] - metric[segment - 1][1]) * t,
      ];
      let nearestStop = Number.POSITIVE_INFINITY;
      for (const stop of stops) nearestStop = Math.min(nearestStop, Math.hypot(stop[0] - here[0], stop[1] - here[1]) * stop[2]);
      let nearestAnchor = Number.POSITIVE_INFINITY;
      for (const other of chosen) nearestAnchor = Math.min(nearestAnchor, Math.hypot(other[0] - here[0], other[1] - here[1]));
      // A chip on a corridor shared with another route would sit on both lines and name neither.
      let nearestLine = Number.POSITIVE_INFINITY;
      for (const other of others) {
        for (let vertex = 0; vertex < other.length; vertex += 1) {
          nearestLine = Math.min(nearestLine, Math.hypot(other[vertex][0] - here[0], other[vertex][1] - here[1]));
        }
      }
      // The selected route's label is wider, so it needs twice the clearance from stop numbers.
      const score = Math.min(nearestAnchor, nearestStop * (route.id === selected ? 0.5 : 1), nearestLine * 1.4, clearanceCap) - Math.abs(fraction - 0.5) * 100;
      if (!best || score > best.score) {
        const [a, b] = [line[segment - 1], line[segment]];
        best = { score, metric: here, coordinates: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
      }
    }
    if (!best) return;
    chosen.push(best.metric);
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: best.coordinates },
      properties: {
        route: route.id,
        selected: route.id === selected,
        dim: Boolean(selected) && route.id !== selected,
        index,
        shortLabel: routeLabelKey(route, false),
        longLabel: routeLabelKey(route, true),
      },
    });
  });
  return { type: "FeatureCollection", features };
}

function addPlanningLayers(map: Map, container: HTMLElement) {
  const tokens = getComputedStyle(container);
  const ink = tokens.getPropertyValue("--color-ink").trim();
  const warning = tokens.getPropertyValue("--workspace-warning").trim() || "#744313";
  const base = tokens.getPropertyValue("--color-base").trim();
  const selected: ExpressionSpecification = ["boolean", ["get", "selected"], false];
  const hovered: ExpressionSpecification = ["boolean", ["feature-state", "hovered"], false];
  const dim: ExpressionSpecification = ["boolean", ["get", "dim"], false];
  const inactive: ExpressionSpecification = ["boolean", ["get", "inactive"], false];
  // Hovered routes come back to full strength, selected ones are never dimmed.
  const routeOpacity: ExpressionSpecification = ["case", hovered, 1, dim, inactiveRouteOpacity, 1];

  map.addSource(routeSource, { type: "geojson", data: routesGeoJson(emptyRoutes, null), promoteId: "key" });
  map.addSource(anchorSource, { type: "geojson", data: routeAnchorsGeoJson(emptyRoutes, emptyPoints, null) });
  map.addSource(pointSource, { type: "geojson", data: pointsGeoJson(emptyPoints, null, null), promoteId: "key" });

  map.addLayer({
    id: "georoute-route-casing",
    type: "line",
    source: routeSource,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": base,
      "line-width": ["case", selected, 9, hovered, 8, 6],
      "line-opacity": routeOpacity,
    },
  });

  // One layer per colour/pattern slot: the dash pattern is a second route encoding next to the colour and the chip.
  pathLayers.forEach((id, slot) => {
    const dash = routeDash(slot);
    map.addLayer({
      id,
      type: "line",
      source: routeSource,
      filter: ["all", ["==", ["get", "schematic"], false], ["==", ["get", "slot"], slot]],
      layout: { "line-cap": dash.length ? "butt" : "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["case", selected, 5, hovered, 4, 3],
        "line-opacity": routeOpacity,
        ...(dash.length ? { "line-dasharray": [...dash] } : {}),
      },
    });
  });
  map.addLayer({
    id: "georoute-schematic-path",
    type: "line",
    source: routeSource,
    filter: ["==", ["get", "schematic"], true],
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["case", selected, 5, hovered, 4, 3],
      "line-opacity": routeOpacity,
      "line-dasharray": [2, 2],
    },
  });

  // Repeating labels along the line. They are optional: a collision with a stop number or another
  // label drops them. The anchor labels above guarantee one label per route.
  const lineLabel = {
    "symbol-placement": "line" as const,
    "icon-rotation-alignment": "viewport" as const,
    "icon-allow-overlap": false,
    "icon-padding": 36,
  };
  map.addLayer({
    id: "georoute-route-label",
    type: "symbol",
    source: routeSource,
    filter: ["!", selected],
    layout: { ...lineLabel, "icon-image": ["get", "shortLabel"], "symbol-spacing": 520, "symbol-sort-key": ["get", "index"] },
    paint: { "icon-opacity": ["case", dim, inactiveRouteOpacity, 1] },
  });
  map.addLayer({
    id: "georoute-route-label-selected",
    type: "symbol",
    source: routeSource,
    filter: selected,
    layout: { ...lineLabel, "icon-image": ["get", "longLabel"], "symbol-spacing": 420 },
  });

  // Hover ring: thin, no fill. Selection ring: thicker, white halo. Inactive: faded.
  map.addLayer({
    id: "georoute-point-selection",
    type: "circle",
    source: pointSource,
    filter: ["==", ["get", "selected"], true],
    paint: {
      "circle-color": base,
      "circle-radius": 13,
      "circle-stroke-color": ink,
      "circle-stroke-width": 2.5,
    },
  });
  // Circles are not part of label collision. A transparent symbol on every point puts the points
  // into it, so optional route labels placed along the line avoid stops and unassigned markers.
  map.addImage("georoute-point-footprint", { width: 1, height: 1, data: new Uint8Array(4) }, { pixelRatio: 1 / 16 });
  map.addLayer({
    id: "georoute-point-footprint",
    type: "symbol",
    source: pointSource,
    layout: { "icon-image": "georoute-point-footprint", "icon-allow-overlap": true },
  });
  map.addLayer({
    id: "georoute-point-hover",
    type: "circle",
    source: pointSource,
    paint: {
      "circle-color": base,
      "circle-opacity": 0,
      "circle-radius": 11,
      "circle-stroke-color": ink,
      "circle-stroke-width": 1.5,
      "circle-stroke-opacity": ["case", hovered, 0.85, 0],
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
      "circle-opacity": ["case", inactive, 0.55, 1],
      "circle-stroke-opacity": ["case", inactive, 0.55, 1],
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

  // Stop numbers. Lower numbers win a collision, the selected stop is drawn last and always shown.
  const hasStopImage: ExpressionSpecification = ["has", "stopImage"];
  const stopNumber = {
    "icon-image": ["get", "stopImage"] as ExpressionSpecification,
    "icon-anchor": "bottom" as const,
    "icon-padding": 0,
  };
  map.addLayer({
    id: "georoute-stop-number",
    type: "symbol",
    source: pointSource,
    filter: ["all", hasStopImage, ["!", selected]],
    layout: { ...stopNumber, "icon-allow-overlap": false, "symbol-sort-key": ["get", "order"] },
    paint: { "icon-opacity": ["case", inactive, 0.55, 1] },
  });

  // Depot names, as images because the style has no glyphs.
  map.addLayer({
    id: "georoute-depot-label",
    type: "symbol",
    source: pointSource,
    filter: ["==", ["get", "kind"], "depot"],
    layout: {
      "icon-image": ["get", "labelImage"],
      "icon-anchor": "left",
      "icon-offset": [14, 0],
      "icon-allow-overlap": false,
      "icon-padding": 2,
    },
  });

  // Route labels above stop numbers: they are placed first, so a number that would sit under one yields.
  const anchorLayout = { "icon-allow-overlap": true, "icon-rotation-alignment": "viewport" as const };
  map.addLayer({
    id: "georoute-route-anchor",
    type: "symbol",
    source: anchorSource,
    filter: ["!", selected],
    layout: { ...anchorLayout, "icon-image": ["get", "shortLabel"], "symbol-sort-key": ["get", "index"] },
    paint: { "icon-opacity": ["case", dim, inactiveRouteOpacity, 1] },
  });
  map.addLayer({
    id: "georoute-route-anchor-selected",
    type: "symbol",
    source: anchorSource,
    filter: selected,
    layout: { ...anchorLayout, "icon-image": ["get", "longLabel"] },
  });
  map.addLayer({
    id: "georoute-stop-number-selected",
    type: "symbol",
    source: pointSource,
    filter: ["all", hasStopImage, selected],
    layout: { ...stopNumber, "icon-allow-overlap": true, "icon-size": 1.25 },
  });
}

function applyLayerState(map: Map, layers: LayerState) {
  const visible: Record<LayerKey, boolean> = { ...layers, numbers: layers.numbers && layers.deliveries };
  for (const key of Object.keys(layerIds) as LayerKey[]) {
    for (const id of layerIds[key]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible[key] ? "visible" : "none");
    }
  }
  const groups = [
    layers.deliveries && "delivery",
    layers.unassigned && "unassigned",
    layers.depots && "depot",
  ].filter(Boolean);
  const inGroup: ExpressionSpecification = ["in", ["get", "group"], ["literal", groups]];
  if (map.getLayer("georoute-point-selection")) {
    map.setFilter("georoute-point-selection", ["all", ["==", ["get", "selected"], true], inGroup]);
  }
  if (map.getLayer("georoute-point-hover")) map.setFilter("georoute-point-hover", inGroup);
  if (map.getLayer("georoute-point-footprint")) map.setFilter("georoute-point-footprint", inGroup);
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

// Bounds of the routes' geometry. Without geometry, their stop points: matched by route id, or by
// route colour for points that carry no id.
function fitBounds(targetRoutes: readonly MapRoute[], ids: ReadonlySet<string>, points: readonly MapPoint[]) {
  const bounds = new LngLatBounds();
  for (const { geometry } of targetRoutes) {
    for (const [longitude, latitude] of geometry.coordinates) bounds.extend([longitude, latitude]);
  }
  if (bounds.isEmpty()) {
    const colors = new Set(targetRoutes.map((route) => route.color));
    for (const point of points) {
      if (point.kind !== "delivery" || point.order === undefined) continue;
      if (point.routeId ? ids.has(point.routeId) : point.routeColor && colors.has(point.routeColor)) {
        bounds.extend([point.longitude, point.latitude]);
      }
    }
  }
  return bounds;
}

function moveCamera(map: Map, bounds: LngLatBounds) {
  if (bounds.isEmpty()) return false;
  const wide = map.getContainer().clientWidth >= 640;
  // Instant, so it never conflicts with reduced-motion preferences.
  map.fitBounds(bounds, { padding: { top: 40, right: wide ? 148 : 48, bottom: 46, left: 40 }, maxZoom: 14, duration: 0 });
  return true;
}

export function MapWorkspace({
  points = emptyPoints,
  routes = emptyRoutes,
  selectedPoint = null,
  selectedRoute = null,
  onSelectPoint,
  onSelectRoute,
  focusRequest,
  fitRequest,
  routeNotice,
  overlay,
}: MapWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const layersButtonRef = useRef<HTMLButtonElement>(null);
  const mapRef = useRef<Map | null>(null);
  const appliedFocus = useRef<number | null>(null);
  const appliedFit = useRef<number | null>(null);
  // 0: nothing fitted yet, 1: fitted to the points, 2: fitted to the routes. Never moves the camera again after that.
  const initialFit = useRef<0 | 1 | 2>(0);
  const cameraMoved = useRef(false);
  const [mapState, setMapState] = useState<MapState>("loading");
  const [basemap, setBasemap] = useState<Basemap>("loading");
  const [basemapDate, setBasemapDate] = useState<string>();
  const [camera, setCamera] = useState({ longitude: ankara[0], latitude: ankara[1], zoom: initialZoom });
  const [layers, setLayers] = useState<LayerState>(allLayersVisible);
  const [layersOpen, setLayersOpen] = useState(false);
  const pointIndex = useMemo(() => new globalThis.Map(points.map((point) => [pointKey(point), point])), [points]);
  const routeIndex = useMemo(() => new globalThis.Map(routes.map((route) => [route.id, route])), [routes]);
  const activePoint = typeof selectedPoint === "string"
    ? pointIndex.get(selectedPoint) ?? points.find((point) => point.id === selectedPoint) ?? null
    : selectedPoint && pointIndex.get(pointKey(selectedPoint)) || null;
  const activeRoute = selectedRoute ? routeIndex.get(selectedRoute) ?? null : null;
  const activeRouteId = activeRoute?.id ?? null;
  // A card stays open on the selected point (click or list selection) with its operational facts.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState !== "available" || !activePoint) return;
    const card = new Popup({ className: "planning-map-card", closeButton: false, closeOnClick: false, focusAfterOpen: false,
      maxWidth: "min(17rem, 70vw)", offset: activePoint.order !== undefined && !activePoint.unassigned ? [0, -30] : 14 })
      .setLngLat([activePoint.longitude, activePoint.latitude])
      .setDOMContent(mapCard(activePoint.name, activePoint.detail))
      .addTo(map);
    return () => { card.remove(); };
  }, [activePoint, mapState]);
  const pointsData = useMemo(() => pointsGeoJson(points, activePoint, activeRouteId), [points, activePoint, activeRouteId]);
  const routesData = useMemo(() => routesGeoJson(routes, activeRouteId), [routes, activeRouteId]);
  const anchorsData = useMemo(() => routeAnchorsGeoJson(routes, points, activeRouteId), [routes, points, activeRouteId]);

  // Data reaches the map only through setData on the three sources. Nothing is created per feature.
  const refreshPoints = useEffectEvent((map: Map) => {
    map.getContainer().dataset.mapReady = "false";
    ensurePointImages(map, points);
    map.getSource<GeoJSONSource>(pointSource)?.setData(pointsData);
  });

  const refreshRoutes = useEffectEvent((map: Map) => {
    map.getContainer().dataset.mapReady = "false";
    ensureRouteLabels(map, routes);
    map.getSource<GeoJSONSource>(routeSource)?.setData(routesData);
    map.getSource<GeoJSONSource>(anchorSource)?.setData(anchorsData);
  });

  const applyLayers = useEffectEvent((map: Map) => applyLayerState(map, layers));

  // The camera fits the plan once, when its data first reaches the map (routes refine it once, only if nothing moved the
  // camera meanwhile). It is instant, so reduced-motion preferences are respected, and later data never moves it.
  const fitInitial = useEffectEvent((map: Map) => {
    const container = map.getContainer();
    // A hidden map (phone list view) has no size; the resize event retries when it becomes visible.
    if (!container.clientWidth || !container.clientHeight || initialFit.current === 2) return;
    if (initialFit.current === 1 && (cameraMoved.current || routes.length === 0)) return;
    const bounds = new LngLatBounds();
    for (const { geometry } of routes) for (const [longitude, latitude] of geometry.coordinates) bounds.extend([longitude, latitude]);
    for (const point of points) bounds.extend([point.longitude, point.latitude]);
    if (moveCamera(map, bounds)) initialFit.current = routes.length > 0 ? 2 : 1;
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
    map.on("movestart", (event) => {
      setReady(false);
      // Only the user's own gestures count; resize() and programmatic moves carry no original event.
      if (event.originalEvent) cameraMoved.current = true;
    });
    map.on("resize", () => fitInitial(map));
    map.on("sourcedataloading", () => setReady(false));
    map.on("styleimagemissing", (event) => addMissingImage(map, event.id));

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
      refreshPoints(map);
      refreshRoutes(map);
      applyLayers(map);
      fitInitial(map);
      setMapState("available");
      if (!fallback) setBasemap("configured");
    });
    let disposed = false;
    map.on("error", (event) => {
      const sourceId = "sourceId" in event && typeof event.sourceId === "string" ? event.sourceId : null;
      if (sourceId === pointSource || sourceId === routeSource || sourceId === anchorSource) return;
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
        hover.setDOMContent(mapCard(hit.item.name, hit.type === "point" ? hit.item.detail : undefined));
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
    if (map) refreshPoints(map);
  }, [pointsData]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) refreshRoutes(map);
  }, [routesData, anchorsData]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && mapState === "available") applyLayers(map);
  }, [layers, mapState]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && mapState === "available") fitInitial(map);
  }, [mapState, points, routes]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState !== "available" || !focusRequest || appliedFocus.current === focusRequest.serial) return;
    const point = focusRequest.kind
      ? pointIndex.get(pointKey({ kind: focusRequest.kind, id: focusRequest.pointId }))
      : points.find((entry) => entry.id === focusRequest.pointId);
    if (!point) return;
    appliedFocus.current = focusRequest.serial;
    cameraMoved.current = true;
    map.resize();
    map.jumpTo({
      center: [point.longitude, point.latitude],
      zoom: Math.max(map.getZoom(), 14),
    });
  }, [focusRequest, mapState, pointIndex, points]);

  // The request stays pending until it finds something to fit, for example while geometry loads.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState !== "available" || !fitRequest || appliedFit.current === fitRequest.serial) return;
    const ids = new Set(fitRequest.routeIds);
    cameraMoved.current = true;
    map.resize();
    const matching = routes.filter((route) => ids.has(route.id));
    // Wait only while the requested routes are still arriving; otherwise drop the request so it cannot move
    // the camera later without user action (for example after switching runs).
    if (moveCamera(map, fitBounds(matching, ids, points)) || matching.length === 0 && routes.length > 0) {
      appliedFit.current = fitRequest.serial;
    }
  }, [fitRequest, mapState, routes, points]);

  function changeZoom(step: number) {
    const map = mapRef.current;
    cameraMoved.current = true;
    if (map) map.jumpTo({ zoom: map.getZoom() + step });
  }

  function resetCamera() {
    cameraMoved.current = true;
    mapRef.current?.jumpTo({ center: ankara, zoom: initialZoom });
  }

  function fitVisible() {
    const map = mapRef.current;
    if (!map) return;
    cameraMoved.current = true;
    const bounds = new LngLatBounds();
    if (routes.length && layers.routes) {
      for (const { geometry } of routes) {
        for (const [longitude, latitude] of geometry.coordinates) bounds.extend([longitude, latitude]);
      }
    }
    if (bounds.isEmpty()) {
      for (const point of points) {
        const shown = point.kind === "depot" ? layers.depots : point.unassigned ? layers.unassigned : layers.deliveries;
        if (shown) bounds.extend([point.longitude, point.latitude]);
      }
    }
    moveCamera(map, bounds);
  }

  function fitSelectedRoute() {
    const map = mapRef.current;
    cameraMoved.current = true;
    if (map && activeRoute) moveCamera(map, fitBounds([activeRoute], new Set([activeRoute.id]), points));
  }

  function closeLayers(event: { key: string }) {
    if (event.key !== "Escape" || !layersOpen) return;
    const inside = controlsRef.current?.contains(document.activeElement);
    setLayersOpen(false);
    if (inside) layersButtonRef.current?.focus();
  }

  const touch = useCoarsePointer();
  const mapAvailable = mapState === "available";
  const latitude = `${coordinateFormat.format(Math.abs(camera.latitude))}° ${camera.latitude < 0 ? "G" : "K"}`;
  const longitude = `${coordinateFormat.format(Math.abs(camera.longitude))}° ${camera.longitude < 0 ? "B" : "D"}`;
  const showEmptyFallback = mapAvailable && basemap === "failed" && points.length === 0 && routes.length === 0;
  const basemapFailure = mapAvailable && basemap === "failed" && !showEmptyFallback;
  const hiddenLayers = layerOptions.filter(({ key }) => !layers[key]).length;
  const unavailableText = `Harita görüntülenemiyor. ${listPathHint}`;
  const basemapFailureText = `Harita altlığı yüklenemedi. ${listPathHint}`;
  // One always-mounted live region: map availability, then the current selection.
  const selectionText = activePoint
    ? `${activePoint.kind === "depot" ? "Seçili depo" : "Seçili teslimat"}: ${activePoint.name}`
    : activeRoute ? `Seçili rota: ${activeRoute.name}` : "";
  const availabilityText = mapState === "loading"
    ? "Harita hazırlanıyor"
    : mapState === "unavailable"
      ? unavailableText
      : basemap === "failed" ? basemapFailureText : "Harita hazır";
  const liveText = mapAvailable && selectionText
    ? basemap === "failed" ? `${basemapFailureText} ${selectionText}` : selectionText
    : availabilityText;

  return (
    <section className="map-panel" aria-labelledby="map-title" onKeyDown={closeLayers}>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="map-status">
        {liveText}
      </p>
      <header className="map-panel-header">
        <h2 id="map-title">Harita</h2>
        {points.length > 0 && (
          <ul className="planning-map-legend" aria-label="Harita işaretleri">
            {layers.deliveries && points.some((point) => point.kind === "delivery" && !point.unassigned) && <li data-marker="delivery">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /></svg>Teslimat</li>}
            {layers.depots && points.some((point) => point.kind === "depot") && <li data-marker="depot">
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" /></svg>Depo</li>}
            {layers.unassigned && points.some((point) => point.unassigned) && <li data-marker="unassigned">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path className="outer" d="M8 .5 15.5 8 8 15.5.5 8Z" /><path className="inner" d="M8 3.5 12.5 8 8 12.5 3.5 8Z" />
                <path className="mark" d="M7.25 5h1.5v4h-1.5ZM7.25 10h1.5v1.5h-1.5Z" /></svg>Atanamadı (uyarı)</li>}
            {hiddenLayers > 0 && <li className="planning-map-hidden">{hiddenLayers} katman gizli</li>}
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
          <div ref={controlsRef} className="map-controls" role="group" aria-label="Harita denetimleri">
            <button type="button" onClick={() => changeZoom(1)} aria-label="Yakınlaştır" title="Yakınlaştır"
              aria-disabled={camera.zoom >= maxZoom}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10" /></svg>
            </button>
            <button type="button" onClick={() => changeZoom(-1)} aria-label="Uzaklaştır" title="Uzaklaştır"
              aria-disabled={camera.zoom <= minZoom}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" /></svg>
            </button>
            <button className="map-control-text" type="button" onClick={resetCamera} title="Ankara’ya dön">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.5" /><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" /></svg>
              <span className="map-control-label">Ankara’ya dön</span>
            </button>
            {(routes.length > 0 || points.length > 0) && <button className="map-control-text" type="button" onClick={fitVisible} title="Görünüme sığdır">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></svg>
              <span className="map-control-label">Görünüme sığdır</span>
            </button>}
            {activeRoute && <button className="map-control-text" type="button" onClick={fitSelectedRoute} title="Seçili rotaya sığdır">
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><circle cx="8" cy="8" r="1.75" /></svg>
              <span className="map-control-label">Seçili rotaya sığdır</span>
            </button>}
            <button ref={layersButtonRef} className="map-control-text map-layers-toggle" type="button" title="Katmanlar"
              aria-expanded={layersOpen} aria-controls="map-layers-panel" onClick={() => setLayersOpen((open) => !open)}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2 14 5.5 8 9 2 5.5ZM2 8.5 8 12l6-3.5" /></svg>
              <span className="map-control-label">Katmanlar</span>
            </button>
            {layersOpen && (
              <div className="map-layers-panel" id="map-layers-panel" role="group" aria-label="Harita katmanları">
                {layerOptions.map(({ key, label }) => (
                  <label key={key}>
                    <input type="checkbox" checked={layers[key]}
                      onChange={(event) => setLayers((current) => ({ ...current, [key]: event.target.checked }))} />
                    {label}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {overlay}

        {(!mapAvailable || showEmptyFallback) && (
          <div className="map-notice">
            {showEmptyFallback && <span className="map-crosshair" aria-hidden="true" />}
            <p>
              {mapState === "loading" && "Harita hazırlanıyor"}
              {mapState === "unavailable" && unavailableText}
              {showEmptyFallback && basemapFailureText}
            </p>
          </div>
        )}
      </div>

      <footer className="map-panel-footer">
        {routeNotice && <p className="map-route-notice" data-testid="map-route-notice">{routeNotice}</p>}
        {basemapFailure && <p className="map-route-notice" data-testid="map-basemap-notice">{basemapFailureText}</p>}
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

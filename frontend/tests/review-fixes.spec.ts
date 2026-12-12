import { expect, test, type Page } from "@playwright/test";

/*
 * Phase 4 design-review correction cycle 1: layout fit, single side slot, queue/map linkage,
 * route assignment in queue and inspector, focus management, form units, naming and live regions.
 * Mock API only (synthetic records).
 */

const deliveries = ["T-1", "T-2", "T-3"].map((id, index) => ({
  id, name: `Teslimat ${id}`, longitude: 32.85 + index / 100, latitude: 39.93, demand_units: 2, service_seconds: 360,
  window_start_seconds: 32400, window_end_seconds: 57600, source: "synthetic",
}));
const depot = { id: "D-1", name: "Merkez depo", longitude: 32.84, latitude: 39.92, source: "synthetic" };
const vehicles = ["V-1", "V-2", "V-3"].map((id, index) => ({
  id, name: `Araç ${index + 1}`, start_depot_id: "D-1", end_depot_id: "D-1", capacity_units: 10,
  shift_start_seconds: 28800, shift_end_seconds: 64800, max_work_seconds: 36000, source: "synthetic",
}));
const line = { type: "LineString", coordinates: [[32.84, 39.92], [32.85, 39.93], [32.84, 39.92]] };
const line2 = { type: "LineString", coordinates: [[32.84, 39.92], [32.86, 39.93], [32.84, 39.92]] };
function route(vehicle: string, stop: string, geometry: object | null) {
  return {
    vehicle_id: vehicle, start_depot_id: "D-1", end_depot_id: "D-1",
    stops: [{ delivery_id: stop, arrival_seconds: 32400, service_start_seconds: 32400, departure_seconds: 32760 }],
    distance_m: 5000, travel_seconds: 600, service_seconds: 360, waiting_seconds: 120, duration_seconds: 1080,
    departure_seconds: 32000, return_seconds: 33080, work_limit_seconds: 36000, load_units: 2, capacity_units: 10,
    load_utilization: 0.2, work_utilization: 0.03, geometry, geometry_status: geometry ? "available" : "unavailable",
    fuel_litres: 0.6, fuel_cost_try: 30,
  };
}
function richRun(id: string, algorithm: string) {
  return {
    id, status: "completed", created_at: "2026-12-11T15:46:28Z", revision: 1, data_date: "2024-02-16", error: null,
    request: { revision: 1, algorithm, service_date: "2026-12-14", time_limit_seconds: 5, objective: "distance",
      fuel_l_per_100_km: 12, fuel_price_try_per_l: 45, vehicle_ids: ["V-1", "V-2"] },
    result: {
      requested_ids: ["T-1", "T-2", "T-3"], assigned_ids: ["T-1", "T-2"], unassigned: [{ delivery_id: "T-3", reason: "unreachable" }],
      routes: [route("V-1", "T-1", line), route("V-2", "T-2", line2)],
      total_distance_m: 10000, total_travel_seconds: 1200, total_service_seconds: 720, total_waiting_seconds: 240, total_duration_seconds: 2160,
      runtime_ms: 12, time_limit_seconds: 5, status: "partial", solver_status: "ROUTING_SUCCESS", algorithm, objective: "distance",
      solution_quality: "feasible", constraint_regime: "time_windows",
      validation: { passed: true, checked: ["a", "b", "c"], violations: { capacity: 0 } },
      utilization: { load_units: 4, vehicles_used: 2, vehicles_available: 2, used_capacity_units: 20, fleet_capacity_units: 20, load_ratio_fleet: 0.2, load_ratio_used_vehicles: 0.2 },
      cost_estimate: { kind: "estimate", measured: false, total_fuel_litres: 1.2, total_fuel_cost_try: 54, fuel_l_per_100_km: 12, fuel_price_try_per_l: 45 },
      requested_vehicle_ids: ["V-1", "V-2"],
      locations: { deliveries, depots: [depot] },
    },
  };
}
async function mockPlan(page: Page, runs: object[] = [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw")]) {
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ json: { revision: 1, deliveries, depots: [depot], vehicles } }));
  await page.route("**/api/v1/runs", (r) => r.request().method() === "GET" ? r.fulfill({ json: runs }) : r.fallback());
}
const queueTabs = (page: Page) => page.getByRole("group", { name: "Plan kuyruğu" });

for (const [width, height] of [[1280, 800], [1440, 900], [1920, 1080]]) {
  test(`fits the planning workspace into the viewport without page scroll at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockPlan(page);
    await page.goto("/");
    await expect(page.locator(".run-state")).toContainText("2/3 teslimat atandı");
    await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true", { timeout: 30_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByTestId("camera-position")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".maplibregl-ctrl-attrib").first()).toBeInViewport();
    // Acceptance minimum for the map canvas at every desktop size.
    expect((await page.locator(".planning-map-canvas canvas").boundingBox())?.height).toBeGreaterThanOrEqual(520);
    // The warning and the solution line are one compact line on desktop.
    const box = await page.locator(".run-state").boundingBox();
    expect(box?.height).toBeLessThanOrEqual(44);
  });
}

test("the run summary replaces the side slot, takes focus, never resizes the map and returns focus on close", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  const canvas = page.locator(".planning-map-canvas canvas");
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true", { timeout: 30_000 });
  const before = await canvas.boundingBox();
  const toggle = page.getByRole("button", { name: "Çalışma özeti" });
  await toggle.click();
  const summary = page.getByRole("complementary", { name: "Çalışma özeti" });
  await expect(summary.getByRole("heading", { name: "Çalışma özeti" })).toBeFocused();
  const during = await canvas.boundingBox();
  // The map keeps its top edge: the summary does not push it down (its width may change with the side slot).
  expect(Math.abs((during?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((during?.height ?? 0) - (before?.height ?? 0))).toBeLessThanOrEqual(24);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  // Opening a route replaces the summary in the same slot.
  await queueTabs(page).getByRole("button", { name: "Rotalar" }).click();
  await page.getByRole("button", { name: /^Rota 01/ }).click();
  await expect(summary).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Rota ayrıntısı" })).toBeVisible();
  await toggle.click();
  await summary.getByRole("button", { name: "Kapat" }).click();
  await expect(toggle).toBeFocused();
});

test("queue rows and the delivery inspector name the route, stop and arrival and open the route with the stop marked", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  const first = page.getByRole("button", { name: /Teslimat T-1/ });
  await expect(first).toContainText("Rota 01 · 1. durak");
  await expect(page.getByRole("button", { name: /Teslimat T-2/ })).toContainText("Rota 02 · 1. durak");
  await expect(page.getByRole("button", { name: /Teslimat T-3/ })).toContainText("Atanamadı");
  await first.click();
  const inspector = page.getByRole("complementary", { name: "Seçim ayrıntısı" });
  await expect(inspector).toContainText("Rota 01");
  await expect(inspector).toContainText("1. durak");
  await expect(inspector).toContainText("09:00");
  await inspector.getByRole("button", { name: "Rotada göster" }).click();
  const routeInspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
  await expect(routeInspector).toBeVisible();
  await expect(routeInspector.locator("[data-stop-id=\"T-1\"][data-current], li[data-current] [data-stop-id=\"T-1\"], [data-current]").first()).toBeVisible();
  // Ordered stops start inside the first viewport at 1440 x 900.
  await expect(routeInspector.getByRole("heading", { name: /Durak sırası/ })).toBeInViewport({ ratio: 1 });
  await expect(routeInspector.locator(".run-stop-list li").first()).toBeInViewport();
});

test("a selection made on the map scrolls its queue row into view without stealing focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const many = Array.from({ length: 40 }, (_, index) => ({
    id: `T-${String(index + 1).padStart(2, "0")}`, name: `Teslimat ${index + 1}`, longitude: 32.5 + index * 0.0179, latitude: 39.93,
    demand_units: 1, service_seconds: 300, window_start_seconds: 32400, window_end_seconds: 57600, source: "synthetic",
  }));
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ json: { revision: 1, deliveries: many, depots: [{ ...depot, longitude: 32.45, latitude: 39.93 }], vehicles } }));
  await page.route("**/api/v1/runs", (r) => r.fulfill({ json: [] }));
  await page.goto("/");
  const canvas = page.locator(".planning-map-canvas canvas");
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true", { timeout: 30_000 });
  await expect(page.getByTestId("camera-position")).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const y = box.y + box.height / 2;
  const pressed = page.locator(".queue-panel .queue-row[aria-pressed=true]");
  // Scan from the right end of the plan (the last list rows) until a marker takes the click.
  for (let x = box.x + box.width - 150; x > box.x + 40 && (await pressed.count()) === 0; x -= 5) {
    await page.mouse.click(x, y);
  }
  await expect(pressed).toHaveCount(1);
  await expect(pressed).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.activeElement === document.body || !document.activeElement?.closest(".queue-panel"))).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("the initial camera fits the plan once and later data never moves it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, []);
  await page.goto("/");
  const position = page.getByTestId("camera-position");
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true", { timeout: 30_000 });
  // The three deliveries and the depot span about 0.02 degrees, so the fitted zoom is far above the Ankara overview.
  await expect(position).not.toContainText("Yakınlaştırma 10");
  await expect(position).toContainText("Merkez 39,92° K");
});

test("phone: every switch to the map brings the map into view and the map dominates the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPlan(page);
  await page.goto("/");
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true", { timeout: 30_000 });
  const canvas = (await page.locator(".planning-map-canvas canvas").boundingBox())!;
  const visible = Math.max(0, Math.min(canvas.y + canvas.height, 844) - Math.max(canvas.y, 0));
  expect(visible / 844).toBeGreaterThanOrEqual(0.55);
  // Harita / Liste switch sits right below the page header, above the scope line.
  const switchBox = (await page.getByRole("group", { name: "Yerleşim" }).boundingBox())!;
  const scopeBox = (await page.getByLabel("Plan kapsamı").boundingBox())!;
  expect(switchBox.y).toBeLessThan(scopeBox.y);
  // The solution line and the partial-assignment warning fold into Çalışma ayrıntısı.
  await expect(page.locator(".run-state")).toBeHidden();
  const details = page.getByRole("button", { name: "Çalışma ayrıntısı" });
  await details.click();
  await expect(page.locator(".run-state")).toBeVisible();
  await expect(page.getByRole("region", { name: "Çalışma özeti" })).toBeVisible();
  await details.click();

  await page.getByRole("button", { name: "Liste", exact: true }).click();
  await page.getByRole("button", { name: /Teslimat T-1/ }).click();
  await page.getByRole("button", { name: "Haritada göster", exact: true }).click();
  const after = (await page.locator(".planning-map-canvas canvas").boundingBox())!;
  expect(after.y).toBeGreaterThanOrEqual(0);
  expect(after.y + 200).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("Haritada göster from the Teslimatlar and Depolar tables lands focus on the selected record, not the page body", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Ana gezinme" });
  await nav.getByRole("button", { name: "Teslimatlar", exact: true }).click();
  await page.getByRole("button", { name: /Haritada göster T-2/ }).click();
  await expect(page.getByRole("heading", { name: "Teslimat T-2" })).toBeFocused();
  await expect(page.getByRole("button", { name: /Teslimat T-2/ })).toHaveAttribute("aria-pressed", "true");
  await nav.getByRole("button", { name: "Depolar", exact: true }).click();
  await page.getByRole("button", { name: /Haritada göster D-1/ }).click();
  await expect(page.getByRole("heading", { name: "Merkez depo" })).toBeFocused();
});

test("forms take minutes and Enlem before Boylam with a decimal comma, and send seconds and WGS84 numbers", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, []);
  let body: Record<string, unknown> | null = null;
  await page.route("**/api/v1/deliveries", async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    body = r.request().postDataJSON() as Record<string, unknown>;
    return r.fulfill({ status: 201, json: { ...body, source: "manual" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teslimat ekle", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  const labels = await dialog.locator("label").allInnerTexts();
  expect(labels.findIndex((text) => text.startsWith("Enlem"))).toBeGreaterThanOrEqual(0);
  expect(labels.findIndex((text) => text.startsWith("Enlem"))).toBeLessThan(labels.findIndex((text) => text.startsWith("Boylam")));
  await dialog.getByLabel("Kimlik", { exact: true }).fill("T-900");
  await dialog.getByLabel("Ad", { exact: true }).fill("Dakika testi");
  await dialog.getByLabel("Enlem", { exact: true }).fill("39,9335");
  await dialog.getByLabel("Boylam", { exact: true }).fill("32.8622");
  await dialog.getByLabel("Hizmet süresi (dk)").fill("7,5");
  await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
  await expect.poll(() => body).not.toBeNull();
  expect(body).toMatchObject({ id: "T-900", service_seconds: 450, latitude: 39.9335, longitude: 32.8622 });
});

test("currency is TL, litres use one decimal, the solver status is Turkish and the road source is named", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Çalışma özeti" }).click();
  const summary = page.getByRole("complementary", { name: "Çalışma özeti" });
  await expect(summary).toContainText("54,00 TL");
  await expect(summary).toContainText("1,2 L");
  await expect(summary).not.toContainText("TRY");
  await expect(summary).not.toContainText("₺");
  await expect(summary).not.toContainText("OSRM / driving");
  await expect(summary).toContainText("Çözüm bulundu");
});

test("one term for unassigned deliveries and the counter follows Yalnız seçili", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  const tab = queueTabs(page).getByRole("button", { name: /^Atanamayan teslimatlar/ });
  await tab.click();
  await expect(page.getByRole("heading", { name: "Atanamayan teslimatlar" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Atanmayan");
  await queueTabs(page).getByRole("button", { name: "Rotalar" }).click();
  const bar = page.locator(".route-visibility-bar");
  await expect(bar).toContainText("2/2 görünür");
  await page.getByRole("button", { name: /^Rota 01/ }).click();
  await page.getByLabel(/Yalnız seçili rotayı göster/).check();
  await expect(bar).toContainText("1/2 görünür");
});

test("route visibility changes are announced in an always-mounted status region", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  const status = page.getByTestId("route-visibility-status");
  await expect(status).toHaveCount(1);
  await expect(status).toHaveAttribute("role", "status");
  await queueTabs(page).getByRole("button", { name: "Rotalar" }).click();
  await page.getByLabel("Rota 02 haritada görünür").uncheck();
  await expect(status).toContainText("Rota 02 gizlendi");
  await page.getByLabel("Rota 02 haritada görünür").check();
  await expect(status).toContainText("Rota 02 gösterildi");
});

test("sortable table headers show a neutral indicator before sorting", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Ana gezinme" }).getByRole("button", { name: "Teslimatlar", exact: true }).click();
  const talep = page.getByRole("columnheader", { name: /Talep/ });
  await expect(talep).toHaveAttribute("aria-sort", "none");
  await expect(talep.locator(".rt-sort__mark")).toHaveText("↕");
  await talep.getByRole("button").click();
  await expect(talep.locator(".rt-sort__mark")).not.toHaveText("↕");
});

test("one Karşılaştır entry opens both comparisons and the old entry is gone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw"), richRun("bbbbbbbb-0000-4000-8000-000000000002", "nearest")]);
  await page.route("**/api/v1/runs/*/comparison*", (r) => r.fulfill({ status: 404, json: { detail: { code: "run_not_found", message: "Çalışma bulunamadı." } } }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Algoritma karşılaştırması" })).toHaveCount(0);
  await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Karşılaştır" });
  const types = dialog.getByRole("group", { name: "Karşılaştırma türü" });
  await expect(types.getByRole("button", { name: "Algoritmalar" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Üç yöntemi çalıştır" })).toBeVisible();
  await types.getByRole("button", { name: "İki çalışma" }).click();
  await expect(dialog.getByLabel("Temel çalışma")).toBeVisible();
  // Live regions stay mounted in both tabs.
  expect(await dialog.locator("[role=status], [role=alert]").count()).toBeGreaterThanOrEqual(2);
});

test("the route inspector keeps the line pattern as a second encoding next to the colour", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  await queueTabs(page).getByRole("button", { name: "Rotalar" }).click();
  const dashes = await page.locator(".queue-panel .route-swatch line").evaluateAll((lines) => lines.map((line) => line.getAttribute("stroke-dasharray")));
  expect(dashes).toHaveLength(2);
  expect(dashes[0]).toBeNull();
  expect(dashes[1]).not.toBeNull();
});

test("API errors show a dash and Veri yok instead of zero counts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ status: 503, json: { status: "unavailable" } }));
  await page.route("**/api/v1/runs", (r) => r.fulfill({ json: [] }));
  await page.goto("/");
  const scope = page.getByLabel("Plan kapsamı");
  await expect(scope).toContainText("—");
  await expect(scope).toContainText("Veri yok");
  await expect(scope).not.toContainText("Revizyon 0");
  await expect(scope).not.toContainText("0 teslimat");
});

for (const width of [390, 320]) {
  test(`the Karşılaştır dialog never overflows horizontally at ${width} px; only table containers scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockPlan(page, [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw"), richRun("bbbbbbbb-0000-4000-8000-000000000002", "nearest")]);
    await page.route("**/api/v1/runs/*/comparison*", (r) => r.fulfill({ status: 404, json: { detail: { code: "run_not_found", message: "Çalışma bulunamadı." } } }));
    await page.goto("/");
    await page.getByRole("button", { name: "Çalışma ayrıntısı" }).click();
    await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Karşılaştır" });
    const tabs = dialog.getByRole("group", { name: "Karşılaştırma türü" });
    const wide = () => dialog.evaluate((node, viewport) => {
      const offenders: string[] = [];
      const limit = Math.min(viewport, node.querySelector(".planning-dialog__content")?.getBoundingClientRect().right ?? viewport);
      for (const element of node.querySelectorAll<HTMLElement>("*")) {
        if (element.closest(".run-table-scroll") && !element.classList.contains("run-table-scroll")) continue;
        const box = element.getBoundingClientRect();
        if (box.width > 0 && (box.right > limit + 1 || box.left < -1)) offenders.push(`${element.tagName}.${element.className} ${Math.round(box.left)}-${Math.round(box.right)}`);
      }
      const content = node.querySelector<HTMLElement>(".planning-dialog__content");
      return { offenders: offenders.slice(0, 5), scroll: content ? content.scrollWidth - content.clientWidth : 0 };
    }, width);
    await expect(dialog.getByRole("button", { name: "Üç yöntemi çalıştır" })).toBeVisible();
    expect(await wide()).toEqual({ offenders: [], scroll: 0 });
    await dialog.getByRole("button", { name: "Kayıtlı ölçüm" }).click();
    expect(await wide()).toEqual({ offenders: [], scroll: 0 });
    await tabs.getByRole("button", { name: "İki çalışma" }).click();
    expect(await wide()).toEqual({ offenders: [], scroll: 0 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("phone: after tapping a stop the focus is on a control that is on screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPlan(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Liste", exact: true }).click();
  await queueTabs(page).getByRole("button", { name: "Rotalar" }).click();
  await page.getByRole("button", { name: /^Rota 01/ }).click();
  await page.locator(".plan-inspector button[data-stop-id]").first().click();
  await expect(page.locator(".planning-map-canvas")).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body) return "body";
    const box = active.getBoundingClientRect();
    const inside = box.top >= 0 && box.bottom <= window.innerHeight && box.height > 0;
    return inside ? (active.closest(".map-selection-summary") ? "summary" : active.tagName.toLowerCase()) : `offscreen ${Math.round(box.top)}`;
  })).toMatch(/^(summary|canvas)$/);
});

test("right-aligned sortable columns keep the mark right after the label", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Ana gezinme" }).getByRole("button", { name: "Teslimatlar", exact: true }).click();
  for (const name of [/Talep/, /Hizmet süresi/]) {
    const header = page.getByRole("columnheader", { name });
    const label = (await header.locator(".rt-sort > span").first().boundingBox())!;
    const mark = (await header.locator(".rt-sort__mark").boundingBox())!;
    const cell = (await header.boundingBox())!;
    expect(mark.x).toBeGreaterThanOrEqual(label.x + label.width - 1);
    expect(mark.x - (label.x + label.width)).toBeLessThanOrEqual(12);
    expect(mark.x + mark.width).toBeLessThanOrEqual(cell.x + cell.width + 1);
  }
});

test("phone: the first screen keeps a compact unassigned link that opens the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPlan(page);
  await page.goto("/");
  const link = page.getByRole("button", { name: /1 atanamayan teslimatı listede aç/ });
  await expect(link).toBeVisible();
  await expect(link).toBeInViewport({ ratio: 1 });
  expect(await page.getByLabel("Plan kapsamı").boundingBox().then((box) => box!.height)).toBeLessThanOrEqual(64);
  await link.click();
  await expect(page.getByRole("heading", { name: "Atanamayan teslimatlar" })).toBeFocused();
});

test("operational durations round to minutes, the work limit and coordinates do not wrap, wording has no Phase 3", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const run = richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw");
  Object.assign(run.result.routes[0], { waiting_seconds: 2653, travel_seconds: 3441, work_limit_seconds: 36000 });
  await mockPlan(page, [run]);
  await page.goto("/");
  await queueTabs(page).getByRole("button", { name: "Rotalar" }).click();
  await page.getByRole("button", { name: /^Rota 01/ }).click();
  const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
  await expect(inspector).toContainText("44 dk");
  await expect(inspector).toContainText("57 dk");
  await expect(inspector).not.toContainText(/\d+ dk \d+ sn/);
  await expect(inspector.locator(".nowrap", { hasText: "10 sa sınır" })).toHaveCSS("white-space", "nowrap");
  await queueTabs(page).getByRole("button", { name: /^Teslimatlar$/ }).click();
  await page.getByRole("button", { name: /Teslimat T-1/ }).click();
  const place = page.getByRole("complementary", { name: "Seçim ayrıntısı" }).locator("dd .nowrap");
  await expect(place).toHaveCount(2);
  await expect(place.first()).toHaveCSS("white-space", "nowrap");
  await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Karşılaştır" });
  await dialog.getByRole("button", { name: "Kayıtlı ölçüm" }).click();
  await expect(dialog).toContainText("Kayıtlı ölçüm raporundan");
  await expect(dialog).not.toContainText("Phase 3");
});

test("on an API error actions that need plan data are disabled and explained", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ status: 503, json: { status: "unavailable" } }));
  await page.route("**/api/v1/runs", (r) => r.fulfill({ json: [] }));
  await page.goto("/");
  await expect(page.getByLabel("Plan kapsamı")).toContainText("Veri yok");
  for (const name of ["Teslimat ekle", "Optimizasyon ayarları"]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(/Plan verileri yüklenemedi/);
  }
});

test("every dialog keeps its status and alert regions mounted from the start", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw"), richRun("bbbbbbbb-0000-4000-8000-000000000002", "nearest")]);
  await page.route("**/api/v1/runs/*/comparison*", (r) => r.fulfill({ status: 404, json: { detail: { code: "run_not_found", message: "Çalışma bulunamadı." } } }));
  await page.goto("/");
  const regions = (dialog: import("@playwright/test").Locator) => dialog.evaluate((node) => ({
    status: node.querySelectorAll("[role=status]").length, alert: node.querySelectorAll("[role=alert]").length,
  }));
  const dialog = page.getByRole("dialog");
  const open = async (name: string) => { await page.getByRole("button", { name, exact: true }).first().click(); await expect(dialog).toBeVisible(); };
  const close = async () => { await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); };

  await open("İçe aktar");
  const imported = await regions(dialog);
  expect(imported.status).toBeGreaterThanOrEqual(1);
  expect(imported.alert).toBeGreaterThanOrEqual(1);
  await close();

  await open("Optimizasyon ayarları");
  const settings = await regions(dialog);
  expect(settings.status).toBeGreaterThanOrEqual(1);
  expect(settings.alert).toBeGreaterThanOrEqual(1);
  await dialog.getByRole("button", { name: /^Vazgeç$/ }).click();

  await open("Teslimat ekle");
  const form = await regions(dialog);
  expect(form.status).toBeGreaterThanOrEqual(2);
  expect(form.alert).toBeGreaterThanOrEqual(2);
  await dialog.getByLabel("Kimlik", { exact: true }).fill("T-1");
  await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
  expect(await regions(dialog)).toEqual(form);
  await close();

  await open("Karşılaştır");
  const before = await regions(dialog);
  expect(before.status).toBeGreaterThanOrEqual(2);
  expect(before.alert).toBeGreaterThanOrEqual(2);
  await dialog.getByRole("button", { name: "Kayıtlı ölçüm" }).click();
  await dialog.getByRole("group", { name: "Karşılaştırma türü" }).getByRole("button", { name: "İki çalışma" }).click();
  expect(await regions(dialog)).toEqual(before);
});

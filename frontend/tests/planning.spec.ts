import { expect, test } from "@playwright/test";

test("imports deliveries through preview and selects a persisted row", async ({ page }) => {
  const delivery = {
    id: "ANK-401", name: "Çankaya teslimatı", longitude: 32.85, latitude: 39.93,
    demand_units: 1, service_seconds: 300, window_start_seconds: 28800,
    window_end_seconds: 64800, source: "import",
  };
  let committed = false;
  await page.route("**/api/v1/workspace", (route) =>
    route.fulfill({ json: { revision: Number(committed), deliveries: committed ? [delivery] : [], vehicles: [], depots: [] } }));
  await page.route("**/api/v1/imports/*", async (route) => {
    committed = route.request().url().endsWith("/commit");
    await route.fulfill({ json: {
      rows: [{ row: 2, id: delivery.id, status: "valid", message: null }],
      valid_count: 1, imported_count: Number(committed),
    } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "İçe aktar", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Teslimat verisi").fill("id,name,longitude,latitude\nANK-401,Çankaya teslimatı,32.85,39.93");
  await dialog.getByRole("button", { name: "Önizle", exact: true }).click();
  await expect(dialog.getByText(delivery.id)).toBeVisible();
  await dialog.getByRole("button", { name: "Geçerli satırları aktar" }).click();
  await page.getByRole("button", { name: /Çankaya teslimatı/ }).click();
  await expect(page.getByRole("heading", { name: "Çankaya teslimatı" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Haritada göster" })).toBeVisible();
});

test("keeps the delivery queue to one Tab stop and offers skip links between list and map", async ({ page }) => {
  const deliveries = Array.from({ length: 40 }, (_, index) => ({
    id: `T-${String(index + 1).padStart(3, "0")}`, name: `Teslimat ${index + 1}`,
    longitude: 32.8 + index / 1000, latitude: 39.9, demand_units: 1, service_seconds: 300,
    window_start_seconds: 28800, window_end_seconds: 64800, source: "import",
  }));
  await page.route("**/api/v1/workspace", (route) => route.fulfill({ json: { revision: 1, deliveries, vehicles: [], depots: [] } }));
  await page.goto("/");
  const rows = page.locator(".queue-row");
  await expect(rows).toHaveCount(40);

  await page.getByLabel("Kimlik veya ada göre ara").focus();
  await page.keyboard.press("Tab");
  await expect(rows.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(rows.nth(39)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".queue-row:focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(rows.nth(39)).toBeFocused();

  const toMap = page.getByRole("link", { name: "Haritaya geç" });
  await toMap.focus();
  expect((await toMap.boundingBox())?.width).toBeGreaterThan(60);
  await page.keyboard.press("Enter");
  await expect(page.locator(".planning-map-canvas canvas")).toBeFocused();

  const toList = page.getByRole("link", { name: "Listeye geç" });
  await toList.focus();
  expect((await toList.boundingBox())?.width).toBeGreaterThan(60);
  await page.keyboard.press("Enter");
  await expect(rows.nth(39)).toBeFocused();
});

test("marks the map ready after the basemap has rendered", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true");
});

// Phase 4 completion: run results, optimization settings, run states, route visibility and the comparison dialog.
const demoDeliveries = ["T-1", "T-2", "T-3"].map((id, index) => ({
  id, name: `Teslimat ${id}`, longitude: 32.85 + index / 100, latitude: 39.93, demand_units: 2, service_seconds: 360,
  window_start_seconds: 32400, window_end_seconds: 57600, source: "synthetic",
}));
const demoDepot = { id: "D-1", name: "Merkez depo", longitude: 32.84, latitude: 39.92, source: "synthetic" };
const demoVehicles = ["V-1", "V-2", "V-3"].map((id, index) => ({
  id, name: `Araç ${index + 1}`, start_depot_id: "D-1", end_depot_id: "D-1", capacity_units: 10,
  shift_start_seconds: 28800, shift_end_seconds: 64800, max_work_seconds: 36000, source: "synthetic",
}));
const line = { type: "LineString", coordinates: [[32.84, 39.92], [32.85, 39.93], [32.84, 39.92]] };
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
function richRun(id: string, algorithm: string, extra: Record<string, unknown> = {}) {
  return {
    id, status: "completed", created_at: "2026-12-11T15:46:28Z", revision: 1, data_date: "2024-02-16", error: null,
    request: { revision: 1, algorithm, service_date: "2026-12-14", time_limit_seconds: 5, objective: "distance",
      fuel_l_per_100_km: 12, fuel_price_try_per_l: 45, vehicle_ids: ["V-1", "V-2"] },
    result: {
      requested_ids: ["T-1", "T-2", "T-3"], assigned_ids: ["T-1", "T-2"], unassigned: [{ delivery_id: "T-3", reason: "unreachable" }],
      routes: [route("V-1", "T-1", line), route("V-2", "T-2", null)],
      total_distance_m: 10000, total_travel_seconds: 1200, total_service_seconds: 720, total_waiting_seconds: 240, total_duration_seconds: 2160,
      runtime_ms: 12, time_limit_seconds: 5, status: "partial", solver_status: "ROUTING_SUCCESS", algorithm, objective: "distance",
      solution_quality: "feasible", constraint_regime: "time_windows",
      validation: { passed: true, checked: ["a", "b", "c"], violations: { capacity: 0 } },
      utilization: { load_units: 4, vehicles_used: 2, vehicles_available: 2, used_capacity_units: 20, fleet_capacity_units: 20, load_ratio_fleet: 0.2, load_ratio_used_vehicles: 0.2 },
      cost_estimate: { kind: "estimate", measured: false, total_fuel_litres: 1.2, total_fuel_cost_try: 54, fuel_l_per_100_km: 12, fuel_price_try_per_l: 45 },
      requested_vehicle_ids: ["V-1", "V-2"],
      locations: { deliveries: demoDeliveries, depots: [demoDepot] },
      ...extra,
    },
  };
}
async function mockPlan(page: import("@playwright/test").Page, runs: () => object[]) {
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ json: { revision: 1, deliveries: demoDeliveries, depots: [demoDepot], vehicles: demoVehicles } }));
  await page.route("**/api/v1/runs", (r) => r.request().method() === "GET" ? r.fulfill({ json: runs() }) : r.fallback());
}

test("shows the run summary with solution quality, estimate labels, validation and unassigned link", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, () => [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw")]);
  await page.goto("/");
  const stateLine = page.locator(".run-state");
  await expect(stateLine).toContainText("Kurallara uyan plan (en iyisi olduğu kanıtlanmadı)");
  await expect(stateLine).toContainText("Kısıt denetimi: geçti, 3 kontrol");
  await expect(stateLine).toContainText("2/3 teslimat atandı, 1 atanamayan teslimat");
  const toggle = page.getByRole("button", { name: "Çalışma özeti" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  // The summary is a mode of the single side slot: it never pushes the map and takes focus on its heading.
  const summary = page.getByRole("complementary", { name: "Çalışma özeti" });
  await expect(summary).toBeVisible();
  await expect(summary.getByRole("heading", { name: "Çalışma özeti" })).toBeFocused();
  await expect(summary).toContainText("Kurallara uyan plan (en iyisi olduğu kanıtlanmadı)");
  await expect(summary).toContainText("Çözüm bulundu");
  await expect(summary).toContainText("Çözücü kodu");
  await expect(summary).toContainText("54,00 TL");
  await expect(summary).toContainText("1,2 L");
  await expect(summary).toContainText("12 ms / 5 sn sınır");
  await expect(summary).toContainText("Bekleme");
  await expect(summary.getByText("Tahmini", { exact: true }).first()).toBeVisible();
  await expect(summary).toContainText("Ölçülmedi");
  await expect(summary).toContainText("Geçti, 3 kontrol");
  await expect(summary).toContainText("Trafik yöntemi belirtilmedi");
  await summary.getByRole("button", { name: /1 atanamayan teslimatı listele/ }).click();
  await expect(page.getByRole("heading", { name: "Atanamayan teslimatlar" })).toBeFocused();
  const map = await page.locator(".planning-map-canvas canvas").boundingBox();
  expect(map?.width).toBeGreaterThanOrEqual(720);
  expect(map?.height).toBeGreaterThanOrEqual(520);
});

test("routes queue hides single routes, reports missing geometry and lists vehicles that got no route", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, () => [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw")]);
  await page.goto("/");
  await page.getByRole("button", { name: "Rotalar", exact: true }).click();
  await expect(page.getByRole("button", { name: /Rota 01/ })).toContainText("yük %20");
  await expect(page.locator(".queue-note").filter({ hasText: "Bu çalışmaya seçilmeyen 1 araç: V-3" })).toBeVisible();
  await expect(page.locator(".map-status, .map-panel").getByText(/1 rota için yol geometrisi yok/).first()).toBeVisible();
  const visible = page.getByRole("checkbox", { name: "Rota 01 haritada görünür" });
  await expect(visible).toBeChecked();
  await visible.uncheck();
  await expect(page.getByRole("button", { name: /Rota 01/ })).toContainText("haritada gizli");
  await expect(page.getByText(/1 rota haritada gizli/).first()).toBeVisible();
  await page.getByRole("button", { name: /Rota 01/ }).click();
  await expect(visible).toBeChecked();
  const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
  await expect(inspector).toContainText("08:53 → 09:11");
  await expect(inspector).toContainText("Bekleme süresi");
  await expect(inspector).toContainText("%20");
  await expect(inspector.getByRole("button", { name: "Rotaya sığdır" })).toBeEnabled();
});

test("names the settings consistently, validates vehicle selection and saves it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, () => []);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
  const dialog = page.getByRole("dialog", { name: "Optimizasyon ayarları" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /Hızlı taslak/ })).toBeVisible();
  await expect(dialog.getByText(/Diğer yöntemleri kıyaslamak/)).toBeVisible();
  const precheck = dialog.locator(".run-precheck");
  await expect(precheck).toContainText("3/3 araç");
  await expect(precheck).toContainText("Kapasite 30 birim");
  await expect(precheck).toContainText("Talep 6 birim");
  await dialog.getByRole("radio", { name: /Hızlı taslak/ }).check();
  await expect(dialog.getByLabel("Hedef")).toBeDisabled();
  await dialog.getByRole("button", { name: "Seçimi temizle" }).click();
  await expect(precheck).toContainText("0/3 araç");
  await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
  await expect(dialog.getByText("En az bir araç seçin.")).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("İşaretli alanları kontrol edin.");
  await expect(dialog.getByRole("checkbox", { name: /Araç 1/ })).toBeFocused();
  await dialog.getByRole("checkbox", { name: /Araç 1/ }).check();
  await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
  await expect(dialog).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("georoute-run-config") ?? "null"));
  expect(saved).toMatchObject({ algorithm: "sequential", vehicle_ids: ["V-1"], objective: "distance" });
  await expect(page.locator(".scope-algorithm")).toContainText("1/3 araç");
});

test("types the service day as GG.AA.YYYY, rejects impossible days and saves the ISO date", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, () => []);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
  const dialog = page.getByRole("dialog", { name: "Optimizasyon ayarları" });
  const date = dialog.getByLabel("Hizmet günü");
  await expect(date).toHaveAttribute("type", "text");
  await expect(date).toHaveValue(/^\d{2}\.\d{2}\.\d{4}$/);
  await date.fill("31.02.2026");
  await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
  await expect(dialog.getByText("Hizmet gününü GG.AA.YYYY biçiminde girin")).toBeVisible();
  await expect(date).toBeFocused();
  await date.fill("15.12.2026");
  await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
  await expect(dialog).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("georoute-run-config") ?? "null"));
  expect(saved.service_date).toBe("2026-12-15");
});

test("shows the vehicle checklist without scrolling and one compact scope line on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, () => [richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw")]);
  await page.goto("/");
  const scope = page.locator(".scope-bar");
  expect((await scope.boundingBox())!.height).toBeLessThanOrEqual(40);
  await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
  const dialog = page.getByRole("dialog", { name: "Optimizasyon ayarları" });
  for (const vehicle of ["Araç 1", "Araç 2", "Araç 3"]) await expect(dialog.getByRole("checkbox", { name: new RegExp(vehicle) })).toBeInViewport({ ratio: 1 });
});

test("drops saved vehicle ids that are no longer in the plan and says so", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("georoute-run-config", JSON.stringify({
    algorithm: "vrptw", service_date: "2026-12-14", time_limit_seconds: 5, objective: "distance", vehicle_ids: ["V-1", "V-GONE"],
  })));
  await mockPlan(page, () => []);
  await page.goto("/");
  await expect(page.locator(".scope-warning")).toBeVisible();
  await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
  const dialog = page.getByRole("dialog", { name: "Optimizasyon ayarları" });
  await expect(dialog).toContainText("1 araç planda yok ve çıkarıldı: V-GONE");
  await expect(dialog.getByRole("checkbox", { name: /Araç 1/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /Araç 2/ })).not.toBeChecked();
});

test("keeps the previous result and offers a code-specific retry when a run fails", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const previous = richRun("aaaaaaaa-0000-4000-8000-000000000001", "vrptw");
  let runs: object[] = [previous];
  const bodies: Record<string, unknown>[] = [];
  let failing = true;
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ json: { revision: 1, deliveries: demoDeliveries, depots: [demoDepot], vehicles: demoVehicles } }));
  await page.route("**/api/v1/runs", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: runs });
    bodies.push(r.request().postDataJSON());
    const record = { ...richRun(`bbbbbbbb-0000-4000-8000-00000000000${bodies.length}`, "vrptw"),
      status: failing ? "failed" : "completed", result: failing ? null : previous.result,
      error: failing ? { code: "routing_unavailable", message: "Yol ağı sağlayıcısı yanıt vermedi." } : null };
    runs = [record, ...runs];
    return r.fulfill({ status: 202, json: record });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Rotaları oluştur" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "Çalışma başarısız" });
  await expect(alert).toContainText("Yol ağı sağlayıcısı kullanılamıyor.");
  await expect(alert).toContainText("önceki tamamlanan çalışmaya ait (aaaaaaaa)");
  await expect(page.locator(".run-metrics")).toContainText("2/3");
  failing = false;
  await alert.getByRole("button", { name: "Yeniden dene" }).click();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]).toMatchObject({ algorithm: "vrptw", vehicle_ids: ["V-1", "V-2"], objective: "distance", revision: 1 });
  await expect(alert).toHaveCount(0);
});

test("runs three methods one after another with distinct idempotency keys and no duplicate on double click", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const posts: { algorithm: string; key: string | undefined }[] = [];
  let runs: object[] = [];
  await page.route("**/api/v1/workspace", (r) => r.fulfill({ json: { revision: 1, deliveries: demoDeliveries, depots: [demoDepot], vehicles: demoVehicles } }));
  await page.route("**/api/v1/runs", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: runs });
    const body = r.request().postDataJSON() as { algorithm: string };
    posts.push({ algorithm: body.algorithm, key: r.request().headers()["idempotency-key"] });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const record = richRun(`cccccccc-0000-4000-8000-00000000000${posts.length}`, body.algorithm);
    runs = [record, ...runs];
    return r.fulfill({ status: 202, json: record });
  });
  await page.route("**/api/v1/runs/*/comparison*", (r) => r.fulfill({ status: 404, json: { detail: { code: "run_not_found", message: "Çalışma bulunamadı." } } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Karşılaştır" });
  await expect(dialog).toContainText("Bu revizyon ve hizmet günü için tamamlanmış çalışma yok");
  const run = dialog.getByRole("button", { name: "Üç yöntemi çalıştır" });
  await run.dblclick();
  await expect.poll(() => posts.length).toBe(3);
  await page.waitForTimeout(500);
  expect(posts.map((post) => post.algorithm)).toEqual(["sequential", "nearest", "vrptw"]);
  expect(new Set(posts.map((post) => post.key)).size).toBe(3);
});

test("shows the recorded measurement as a labelled read-only section", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockPlan(page, () => []);
  await page.goto("/");
  await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Karşılaştır" });
  await dialog.getByRole("button", { name: "Kayıtlı ölçüm" }).click();
  await expect(dialog.getByRole("heading", { name: /Kayıtlı ölçüm/ })).toBeVisible();
  await expect(dialog).toContainText("Bu tablo canlı çalışma değildir");
  await expect(dialog).toContainText("16.02.2024");
  await expect(dialog).toContainText("Apple M2");
  await expect(dialog.getByRole("rowheader", { name: /500 teslimat/ })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Akıllı plan.*573,1 km/ })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Yalnız yük sınırı.*Kıyas dışı/ }).first()).toBeVisible();
});

test("skip link moves focus to the workspace", async ({ page }) => {
  await mockPlan(page, () => []);
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Çalışma alanına geç" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#planning-content")).toBeFocused();
});

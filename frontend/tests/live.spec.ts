import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { RunComparison, RunRecord } from "../src/runs-api";

/*
 * LIVE INTEGRATION suites (not mock). Every request goes through the real web build, real API, PostGIS and local OSRM.
 * No page.route() stubbing is used in this file.
 *
 *   DEMO stack (read-only for plan data): GEOROUTE_LIVE_DEMO_URL, e.g. http://127.0.0.1:5173
 *     Holds the synthetic Ankara scenario (100 deliveries, 5 vehicles, 1 depot). The spec only creates runs, which are
 *     additive history, and writes optimization settings to browser localStorage. It never creates, edits or deletes
 *     deliveries, vehicles or depots.
 *   QA stack (mutating): GEOROUTE_LIVE_BASE_URL, e.g. http://127.0.0.1:15175
 *     Disposable polluted data. Create, edit, delete, CSV import, vehicle subset and 409 conflicts run here only.
 *
 * Both suites skip when their variable is unset. Mock suites (planning/workspace/resources/assistant) are separate files.
 */

const demoURL = process.env.GEOROUTE_LIVE_DEMO_URL;
const qaURL = process.env.GEOROUTE_LIVE_BASE_URL;

type Region = { vehicle_id: string };
// Planned stop times are shown to the minute (seconds are floored), as in the route inspector.
const hhmm = (seconds: number) =>
  `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}`;

async function mapReady(page: Page) {
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true", { timeout: 30_000 });
}

/** Enqueues through the visible button and waits on the real server status, not on a timer. */
async function pollRun(request: APIRequestContext, id: string, timeout = 60_000) {
  await expect.poll(async () => {
    const result = await request.get(`/api/v1/runs/${id}`);
    expect(result.ok(), await result.text()).toBe(true);
    const run = await result.json() as RunRecord;
    return { status: run.status, error: run.error };
  }, { timeout, message: `run ${id} did not complete` }).toEqual({ status: "completed", error: null });
  return await (await request.get(`/api/v1/runs/${id}`)).json() as RunRecord;
}

async function runOptimization(page: Page, request: APIRequestContext) {
  const enqueue = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/runs") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Rotaları oluştur", exact: true }).click();
  const response = await enqueue;
  expect(response.status(), await response.text()).toBe(202);
  const body = JSON.parse(response.request().postData() ?? "{}") as Record<string, unknown>;
  const { id } = await response.json() as RunRecord;
  const record = await pollRun(request, id);
  await expect(page.getByRole("combobox", { name: "Rota sonucu", exact: true })).toHaveValue(id);
  await expect(page.getByRole("button", { name: "Rotaları oluştur", exact: true })).toBeEnabled();
  return { record, body };
}

test.describe("LIVE integration · DEMO stack (no plan-data mutation)", () => {
  test.skip(!demoURL, "Set GEOROUTE_LIVE_DEMO_URL to the demo web origin (real API, PostGIS and OSRM).");
  test.use({ baseURL: demoURL });

  test("owner workflow: load, configure, run, inspect, compare, reload", async ({ page, request }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const dialog = page.getByRole("dialog");
    const nav = page.getByRole("navigation", { name: "Ana gezinme" });
    const queueTabs = page.getByRole("group", { name: "Plan kuyruğu" });
    const liveRegion = page.locator("p.sr-only[role=status]");
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    const workspace = await (await request.get("/api/v1/workspace")).json() as { revision: number; deliveries: unknown[]; vehicles: unknown[]; depots: unknown[] };
    expect({ deliveries: workspace.deliveries.length, vehicles: workspace.vehicles.length, depots: workspace.depots.length })
      .toEqual({ deliveries: 100, vehicles: 5, depots: 1 });

    await test.step("1. Load the app and see 100 delivery points on a ready map", async () => {
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Planlama çalışma alanı" })).toBeVisible();
      const scope = page.getByLabel("Plan kapsamı");
      await expect(scope).toContainText("100 teslimat");
      await expect(scope).toContainText("5 araç");
      await expect(scope).toContainText("1 depo");
      await expect(scope).toContainText(`Revizyon ${workspace.revision}`);
      await mapReady(page);
      await expect(page.getByTestId("map-status")).toHaveText("Harita hazır");
      await expect(page.getByRole("list", { name: "Harita işaretleri" })).toContainText("Teslimat");
      await expect(page.getByRole("list", { name: "Harita işaretleri" })).toContainText("Depo");
      await expect(page.getByRole("list", { name: "Harita veri kaynakları" })).toBeVisible();
      // The 100 points are WebGL features, so the DOM cannot count them: the list path must hold all 100 and the canvas must hold pixels.
      await queueTabs.getByRole("button", { name: /^Teslimatlar/ }).click();
      await expect(page.getByRole("list", { name: /^Teslimatlar listesi/ }).getByRole("listitem")).toHaveCount(100);
      const pixels = await page.locator(".planning-map-canvas canvas").first().screenshot();
      expect(pixels.length, "map canvas looks flat/empty").toBeGreaterThan(15_000);
    });

    await test.step("2. Open Araçlar and Depolar tables", async () => {
      await nav.getByRole("button", { name: "Araçlar", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Araçlar", level: 1 })).toBeVisible();
      const vehicles = page.getByRole("table", { name: /Araçlar/ });
      await expect(vehicles.getByRole("row")).toHaveCount(6);
      for (const column of ["Kimlik", "Kapasite (birim)", "Vardiya", "Atama durumu", "Yük kullanımı", "Çalışma kullanımı"]) {
        await expect(vehicles.getByRole("columnheader", { name: new RegExp(column.replace(/[()]/g, "\\$&")) })).toBeVisible();
      }
      await nav.getByRole("button", { name: "Depolar", exact: true }).click();
      await expect(page.getByRole("table", { name: /Depolar/ }).getByRole("row")).toHaveCount(2);
      await nav.getByRole("button", { name: "Planlama", exact: true }).click();
      await mapReady(page);
    });

    await test.step("3. Optimizasyon ayarları: CVRPTW, distance, 5 s, 12 L/100 km, 45 TL/L", async () => {
      await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
      await expect(dialog.getByRole("heading", { name: "Optimizasyon ayarları" })).toBeVisible();
      await dialog.getByRole("radio", { name: /CVRPTW/ }).check();
      await dialog.getByLabel("Hedef", { exact: true }).selectOption("distance");
      await dialog.getByLabel("Çözüm süresi sınırı (saniye)").fill("5");
      const fuel = dialog.getByLabel("Yakıt tahmini ekle (isteğe bağlı)");
      if (!(await fuel.isChecked())) await fuel.check();
      await dialog.getByLabel("Tüketim (L/100 km)").fill("12");
      await dialog.getByLabel("Yakıt fiyatı (TL/L)").fill("45");
      await expect(dialog.getByRole("checkbox", { name: /çalışmaya dahil/ })).toHaveCount(5);
      await expect(dialog).toContainText("5/5 araç seçili");
      await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(liveRegion.filter({ hasText: "Optimizasyon ayarları kaydedildi." })).toHaveCount(1);
      await expect(page.locator(".scope-algorithm")).toContainText("Sonraki çalışma: Zaman aralıklı (CVRPTW) · 5/5 araç");
      const stored = JSON.parse(await page.evaluate(() => localStorage.getItem("georoute-run-config") ?? "null"));
      expect(stored).toMatchObject({ algorithm: "vrptw", objective: "distance", time_limit_seconds: 5,
        fuel_l_per_100_km: 12, fuel_price_try_per_l: 45, vehicle_ids: null });
    });

    const { record: run, body } = await test.step("4. Rotaları oluştur and wait for completed via the real status", async () => {
      const started = await runOptimization(page, request);
      expect(started.body).toMatchObject({ revision: workspace.revision, algorithm: "vrptw", objective: "distance",
        time_limit_seconds: 5, fuel_l_per_100_km: 12, fuel_price_try_per_l: 45, vehicle_ids: null });
      expect(started.record.result?.validation?.passed).toBe(true);
      await expect(liveRegion.filter({ hasText: "Çalışma tamamlandı: Zaman aralıklı (CVRPTW)." })).toHaveCount(1);
      return started;
    });
    expect(body).toBeTruthy();
    const result = run.result!;
    expect(result.routes.length).toBeGreaterThan(0);

    await test.step("5. Inspect routes, select a route, select a stop and verify stop details", async () => {
      await queueTabs.getByRole("button", { name: "Rotalar", exact: true }).click();
      const routeList = page.getByRole("list", { name: "Rota listesi" });
      await expect(routeList.getByRole("listitem")).toHaveCount(result.routes.length);
      // Per-route visibility checkbox toggles and restores.
      const visibility = page.getByRole("checkbox", { name: /Rota 01 haritada görünür/ });
      await visibility.uncheck();
      await expect(page.locator(".route-visibility-bar")).toContainText(`${result.routes.length - 1}/${result.routes.length} görünür`);
      await expect(routeList).toContainText("haritada gizli");
      await visibility.check();
      await expect(page.locator(".route-visibility-bar")).toContainText(`${result.routes.length}/${result.routes.length} görünür`);

      await routeList.getByRole("button", { name: /Rota 01/ }).click();
      const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
      await expect(inspector.getByRole("heading", { name: "Rota 01 ayrıntısı" })).toBeFocused();
      const route = result.routes[0];
      await expect(inspector).toContainText(route.vehicle_id);
      await expect(inspector).toContainText("Yük / kapasite");
      await expect(inspector).toContainText(`${route.load_units} / ${route.capacity_units} birim`);
      await expect(inspector.getByText("Çalışma kullanımı", { exact: true })).toBeVisible();
      await expect(inspector.locator("dd").filter({ hasText: /%\s?\d/ }).first()).toBeVisible();
      await expect(inspector).toContainText("Bekleme süresi");
      await expect(inspector).toContainText("Yakıt (Tahmini)");
      await expect(page.getByText("Rota: Yol ağı", { exact: true })).toBeVisible();

      const stop = route.stops[0];
      const camera = page.getByTestId("camera-position");
      const before = await camera.innerText();
      const stopRow = inspector.locator("li").filter({ has: page.locator(`[data-stop-id="${stop.delivery_id}"]`) });
      await expect(stopRow.locator("dd").nth(0)).toHaveText(hhmm(stop.arrival_seconds));
      await expect(stopRow.locator("dd").nth(1)).toHaveText(hhmm(stop.service_start_seconds));
      await expect(stopRow.locator("dd").nth(2)).toHaveText(hhmm(stop.departure_seconds));
      expect(stop.arrival_seconds).toBeLessThanOrEqual(stop.service_start_seconds);
      expect(stop.service_start_seconds).toBeLessThan(stop.departure_seconds);
      await stopRow.locator("button[data-stop-id]").click();
      await expect(page.locator(".planning-map-selection")).toContainText("Seçili teslimat");
      await expect(camera).not.toHaveText(before);
      await mapReady(page);
    });

    await test.step("6. Çalışma özeti: quality, validation, estimated fuel", async () => {
      const toggle = page.getByRole("button", { name: "Çalışma özeti", exact: true });
      if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      const summary = page.getByRole("complementary", { name: "Çalışma özeti" });
      expect(result.solution_quality).toBe("feasible");
      await expect(summary).toContainText("Uygun çözüm");
      await expect(summary).toContainText("optimum kanıtı yok");
      await expect(summary).toContainText(/Geçti, \d+ kontrol/);
      await expect(summary.getByRole("heading", { name: /Yakıt/ }).getByText("Tahmini")).toBeVisible();
      await expect(summary).toContainText("12 L/100 km · 45 TL/L");
      await expect(summary).toContainText("Ölçülmedi");
      await expect(summary.getByText(/\d\s?TL/).first()).toBeVisible();
      await expect(summary).not.toContainText(/₺|TRY/);
      await expect(summary).toContainText("Çözücü durumu");
      await expect(summary).not.toContainText("OSRM / driving");
      await expect(summary).toContainText(`${result.assigned_ids.length}/${result.requested_ids.length}`);
      await expect(summary).toContainText("En kısa mesafe");
      await expect(summary).toContainText("Trafik");
      await expect(summary).toContainText("Kullanılmadı");
    });

    await test.step("7. Vehicle utilization in the route inspector and the Araçlar table", async () => {
      // The summary and the route inspector share one side slot: choosing a route replaces the summary.
      await queueTabs.getByRole("button", { name: "Rotalar", exact: true }).click();
      await page.getByRole("button", { name: /^Rota 01/ }).click();
      const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
      await expect(inspector).toContainText("Çalışma kullanımı");
      const usedVehicle = result.routes[0].vehicle_id;
      await nav.getByRole("button", { name: "Araçlar", exact: true }).click();
      const row = page.getByRole("table", { name: /Araçlar/ }).getByRole("row").filter({ hasText: usedVehicle });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("Rota 01");
      await expect(row).toContainText(/%\s?\d/);
      await nav.getByRole("button", { name: "Planlama", exact: true }).click();
      await mapReady(page);
    });

    await test.step("8. Atanamayan teslimatlar queue shows reasons, or the empty explanation", async () => {
      await queueTabs.getByRole("button", { name: /^Atanamayan teslimatlar/ }).click();
      if (result.unassigned.length === 0) {
        await expect(page.getByText("Bu çalışmada atanamayan teslimat yok.")).toBeVisible();
        return;
      }
      const list = page.getByRole("list", { name: "Atanamayan teslimat listesi" });
      await expect(list.getByRole("listitem")).toHaveCount(result.unassigned.length);
      const reasons: Record<string, string> = { unreachable: "Yol ağından ulaşılamıyor", capacity_exceeded: "Uygun araç kapasitesi yok",
        time_window_infeasible: "Teslimat zaman aralığına yetişilemiyor", work_limit_exceeded: "Araç çalışma süresi sınırı aşılıyor", unknown: "Neden belirtilmedi" };
      for (const reason of new Set(result.unassigned.map((issue) => issue.reason))) await expect(list).toContainText(reasons[reason]);
      await list.getByRole("listitem").first().getByRole("button").click();
      await expect(page.getByRole("complementary", { name: "Seçim ayrıntısı" })).toContainText("Atanamadı");
      await page.getByRole("complementary", { name: "Seçim ayrıntısı" }).getByRole("button", { name: "Kapat" }).click();
    });

    const bundle: string[] = [];
    page.on("response", (response) => {
      if (response.url().endsWith("/api/v1/runs") && response.request().method() === "POST") {
        void response.json().then((record: RunRecord) => bundle.push(record.id));
      }
    });

    await test.step("9-10. Karşılaştır, Üç yöntemi çalıştır, wait for completion", async () => {
      await expect(page.getByRole("button", { name: "Algoritma karşılaştırması" })).toHaveCount(0);
      await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
      await expect(dialog.getByRole("heading", { name: "Karşılaştır" })).toBeVisible();
      await dialog.getByRole("button", { name: "Üç yöntemi çalıştır" }).click();
      await expect(dialog.getByRole("status").filter({ hasText: /\S/ }).first()).toBeVisible();
      await expect.poll(() => bundle.length, { timeout: 30_000 }).toBe(3);
      const records = await Promise.all(bundle.map((id) => pollRun(request, id, 120_000)));
      expect(records.map((record) => record.request.algorithm).sort()).toEqual(["nearest", "sequential", "vrptw"]);
      for (const record of records) expect(record.result?.validation?.passed).toBe(true);
    });

    await test.step("11. Table shows sequential / nearest / CVRPTW with comparability text", async () => {
      const table = dialog.getByRole("table", { name: /Yöntemlerin en son çalışmaları/ });
      for (const name of ["Sıralı", "En yakın komşu", "Zaman aralıklı (CVRPTW)"]) {
        await expect(table.getByRole("columnheader", { name: new RegExp(name.replace(/[()]/g, "\\$&")) })).toBeVisible();
      }
      await expect(table.getByRole("row", { name: /Fark durumu/ })).toContainText("Temel");
      await expect(table.getByRole("row", { name: /Fark durumu/ })).toContainText(/Fark hesaplandı \(aday − temel\)|Kıyas dışı|eşdeğer/, { timeout: 30_000 });
      await expect(table.getByRole("row", { name: /Çözüm niteliği/ })).toContainText("Sezgisel çözüm");
      await expect(table.getByRole("row", { name: /Çözüm niteliği/ })).toContainText("Uygun çözüm");
      await expect(table.getByRole("row", { name: /Kısıt rejimi/ })).toContainText("Kapasite ve zaman aralıkları");
      await expect(table.getByRole("row", { name: /Yakıt maliyeti/ })).toContainText("Tahmini");
      await expect(dialog).toContainText("Çözüm niteliği, bir yöntemin optimum olduğunu değil kanıtın türünü gösterir.");
      await dialog.getByRole("button", { name: "Kayıtlı ölçüm" }).click();
      await expect(dialog).toContainText("Bu tablo canlı çalışma değildir.");
      await expect(dialog.getByRole("table", { name: /kayıtlı ölçüm sonuçları/ })).toBeVisible();
      await dialog.getByRole("button", { name: "Bu planın çalışmaları" }).click();
      await dialog.getByRole("button", { name: "Kapat", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    });

    await test.step("12. Reload: settings persist and the newest completed run is selected again", async () => {
      const newest = bundle[bundle.length - 1];
      await page.reload();
      await mapReady(page);
      await expect(page.locator(".scope-algorithm")).toContainText("Sonraki çalışma: Zaman aralıklı (CVRPTW) · 5/5 araç");
      await expect(page.getByRole("combobox", { name: "Rota sonucu", exact: true })).toHaveValue(newest);
      await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
      await expect(dialog.getByRole("radio", { name: /CVRPTW/ })).toBeChecked();
      await expect(dialog.getByLabel("Hedef", { exact: true })).toHaveValue("distance");
      await expect(dialog.getByLabel("Çözüm süresi sınırı (saniye)")).toHaveValue("5");
      await expect(dialog.getByLabel("Tüketim (L/100 km)")).toHaveValue("12");
      await expect(dialog.getByLabel("Yakıt fiyatı (TL/L)")).toHaveValue("45");
      await dialog.getByRole("button", { name: "Vazgeç" }).click();
      // Probe, not an assertion: an explicit pick of an older run is not stored, so it does not survive a reload.
      const picker = page.getByRole("combobox", { name: "Rota sonucu", exact: true });
      await picker.selectOption(run.id);
      await page.reload();
      const after = await page.getByRole("combobox", { name: "Rota sonucu", exact: true }).inputValue();
      test.info().annotations.push({ type: "probe", description: `explicit older run ${run.id.slice(0, 8)} after reload -> ${after.slice(0, 8)} (${after === run.id ? "persisted" : "not persisted, newest completed shown"})` });
    });

    expect(pageErrors).toEqual([]);

  });

  test("two completed runs compare on the real server with cost savings", async ({ request }) => {
    const runs = await (await request.get("/api/v1/runs")).json() as RunRecord[];
    const done = runs.filter((record) => record.status === "completed" && record.result?.cost_estimate?.total_fuel_cost_try != null);
    const sequential = done.find((record) => record.request.algorithm === "sequential");
    const candidate = done.find((record) => record.request.algorithm === "vrptw" && record.request.service_date === sequential?.request.service_date);
    test.skip(!sequential || !candidate, "No sequential and CVRPTW run with fuel assumptions on this stack yet.");
    const response = await request.get(`/api/v1/runs/${candidate!.id}/comparison?baseline_id=${sequential!.id}`);
    expect(response.ok(), await response.text()).toBe(true);
    const comparison = await response.json() as RunComparison;
    if (comparison.comparable) {
      expect(comparison.distance_delta_m).not.toBeNull();
      expect(comparison.cost_savings === null || comparison.cost_savings === undefined || typeof comparison.cost_savings.estimated_cost_savings_try === "number"
        || comparison.cost_savings_reason != null).toBe(true);
    } else {
      expect(comparison.reason).not.toBeNull();
    }
  });
});

test.describe("LIVE integration · QA stack (mutating, disposable data)", () => {
  test.skip(!qaURL, "Set GEOROUTE_LIVE_BASE_URL to the isolated QA web origin (real API, PostGIS and OSRM).");
  test.use({ baseURL: qaURL });

  test("create, edit and delete a uniquely identified delivery", async ({ page, request }) => {
    const suffix = `${Date.now()}`;
    const id = `QA4-DEL-${suffix}`;
    const dialog = page.getByRole("dialog");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await mapReady(page);
    const nav = page.getByRole("navigation", { name: "Ana gezinme" });
    await nav.getByRole("button", { name: "Teslimatlar", exact: true }).click();
    const table = page.getByRole("table", { name: /Teslimatlar/ });
    await expect(table).toBeVisible();

    await page.getByRole("button", { name: "Teslimat ekle", exact: true }).first().click();
    await dialog.getByLabel("Kimlik", { exact: true }).fill(id);
    await dialog.getByLabel("Ad", { exact: true }).fill(`QA fonksiyonel teslimat ${suffix}`);
    await dialog.getByLabel("Boylam", { exact: true }).fill("32,8622");
    await dialog.getByLabel("Enlem", { exact: true }).fill("39,9335");
    await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const row = table.getByRole("row").filter({ hasText: id });
    await expect(row).toHaveCount(1);
    expect((await request.get("/api/v1/deliveries")).ok()).toBe(true);
    const created = (await (await request.get("/api/v1/deliveries")).json() as { id: string; demand_units: number; source: string }[]).find((entry) => entry.id === id);
    expect(created).toMatchObject({ id, demand_units: 1, source: "manual" });

    await row.getByRole("button", { name: /kaydını seç/ }).click();
    await page.getByRole("button", { name: "Düzenle", exact: true }).click();
    await dialog.getByLabel("Talep (birim)").fill("3");
    await dialog.getByLabel("Ad", { exact: true }).fill(`QA düzenlenmiş teslimat ${suffix}`);
    await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(table.getByRole("row").filter({ hasText: id })).toContainText(`QA düzenlenmiş teslimat ${suffix}`);
    const edited = (await (await request.get("/api/v1/deliveries")).json() as { id: string; demand_units: number }[]).find((entry) => entry.id === id);
    expect(edited?.demand_units).toBe(3);

    await page.getByRole("button", { name: "Düzenle", exact: true }).click();
    await dialog.getByRole("button", { name: "Sil", exact: true }).click();
    await dialog.getByRole("button", { name: "Kaydı sil" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(table.getByRole("row").filter({ hasText: id })).toHaveCount(0);
    const remaining = await (await request.get("/api/v1/deliveries")).json() as { id: string }[];
    expect(remaining.some((entry) => entry.id === id)).toBe(false);
  });

  test("CSV import preview separates valid, duplicate and invalid rows; resubmission does not duplicate", async ({ page, request }) => {
    const suffix = `${Date.now()}`;
    const fresh = `QA4-IMP-${suffix}`;
    const dialog = page.getByRole("dialog");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "İçe aktar", exact: true }).click();
    const header = "id,name,longitude,latitude,demand_units,service_seconds,window_start_seconds,window_end_seconds";
    await dialog.getByLabel("Teslimat verisi").fill([
      header,
      `${fresh},QA içe aktarma ${suffix},32.8776,39.9169,1,300,32400,36000`,
      `${fresh},Aynı kimlik ikinci satır,32.8776,39.9169,1,300,32400,36000`,
      `QA4-BAD-${suffix},Koordinatı hatalı satır,199,39.9335,1,300,32400,36000`,
    ].join("\n"));
    await dialog.getByRole("button", { name: "Önizle", exact: true }).click();
    const preview = dialog.getByRole("region", { name: "Aktarım sonucu" });
    await expect(preview).toContainText("1 geçerli satır.");
    await expect(preview).toContainText("1 yinelenen, 1 geçersiz.");
    await expect(preview.getByRole("row", { name: new RegExp(`${fresh}`) }).first()).toBeVisible();
    await dialog.getByRole("button", { name: "Geçerli satırları aktar" }).click();
    await expect(preview).toContainText("1 teslimat aktarıldı.");
    await dialog.getByRole("button", { name: "Kapat", exact: true }).click();
    const list = await (await request.get("/api/v1/deliveries")).json() as { id: string }[];
    expect(list.filter((entry) => entry.id === fresh)).toHaveLength(1);
    expect(list.some((entry) => entry.id === `QA4-BAD-${suffix}`)).toBe(false);

    // Re-previewing the same file now reports the stored record as a duplicate and imports nothing.
    await page.getByRole("button", { name: "İçe aktar", exact: true }).click();
    await dialog.getByLabel("Teslimat verisi").fill([header, `${fresh},QA içe aktarma ${suffix},32.8776,39.9169,1,300,32400,36000`].join("\n"));
    await dialog.getByRole("button", { name: "Önizle", exact: true }).click();
    await expect(dialog.getByRole("region", { name: "Aktarım sonucu" })).toContainText("0 geçerli satır.");
    await expect(dialog.getByRole("region", { name: "Aktarım sonucu" })).toContainText("1 yinelenen");
    await expect(dialog.getByRole("button", { name: "Geçerli satırları aktar" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Vazgeç" }).click();
    await request.delete(`/api/v1/deliveries/${fresh}`);
  });

  test("API contract: stale revision gives 409, unknown or empty vehicle_ids give 422", async ({ request }) => {
    const workspace = await (await request.get("/api/v1/workspace")).json() as { revision: number };
    const stale = await request.post("/api/v1/runs", {
      headers: { "Idempotency-Key": `qa4-stale-${Date.now()}` },
      data: { revision: workspace.revision - 1, algorithm: "sequential", service_date: "2026-12-14", time_limit_seconds: 5 },
    });
    expect(stale.status(), await stale.text()).toBe(409);
    const unknown = await request.post("/api/v1/runs", {
      headers: { "Idempotency-Key": `qa4-unknown-${Date.now()}` },
      data: { revision: workspace.revision, algorithm: "sequential", service_date: "2026-12-14", time_limit_seconds: 5, vehicle_ids: ["NO-SUCH-VEHICLE"] },
    });
    expect(unknown.status()).toBe(422);
    expect(await unknown.json()).toMatchObject({ detail: { code: "unknown_vehicle_ids", vehicle_ids: ["NO-SUCH-VEHICLE"] } });
    const empty = await request.post("/api/v1/runs", {
      headers: { "Idempotency-Key": `qa4-empty-${Date.now()}` },
      data: { revision: workspace.revision, algorithm: "sequential", service_date: "2026-12-14", time_limit_seconds: 5, vehicle_ids: [] },
    });
    expect(empty.status()).toBe(422);
  });

  test("vehicle subset: only the chosen vehicles get routes and the UI reports the skipped ones", async ({ page, request }) => {
    test.setTimeout(120_000);
    const workspace = await (await request.get("/api/v1/workspace")).json() as { vehicles: { id: string; name: string }[] };
    expect(workspace.vehicles.length).toBeGreaterThanOrEqual(3);
    const chosen = workspace.vehicles.slice(0, 2);
    const dialog = page.getByRole("dialog");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => localStorage.removeItem("georoute-run-config"));
    await page.goto("/");
    await mapReady(page);

    await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
    await dialog.getByRole("radio", { name: /En yakın komşu/ }).check();
    await dialog.getByRole("button", { name: "Seçimi temizle" }).click();
    await expect(dialog).toContainText("Araç seçilmedi.");
    for (const vehicle of chosen) await dialog.getByRole("checkbox", { name: new RegExp(`${vehicle.id}\\) çalışmaya dahil`) }).check();
    await expect(dialog).toContainText(`2/${workspace.vehicles.length} araç seçili`);
    await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
    await expect(page.locator(".scope-algorithm")).toContainText(`2/${workspace.vehicles.length} araç`);

    const { record, body } = await runOptimization(page, request);
    expect([...(body.vehicle_ids as string[])].sort()).toEqual(chosen.map((vehicle) => vehicle.id).sort());
    expect([...(record.result?.requested_vehicle_ids ?? [])].sort()).toEqual(chosen.map((vehicle) => vehicle.id).sort());
    const routed = (record.result?.routes ?? []).map((route) => (route as unknown as Region).vehicle_id);
    expect(routed.length).toBeGreaterThan(0);
    for (const vehicle of routed) expect(chosen.map((entry) => entry.id)).toContain(vehicle);

    await page.getByRole("group", { name: "Plan kuyruğu" }).getByRole("button", { name: "Rotalar", exact: true }).click();
    await expect(page.getByRole("list", { name: "Rota listesi" }).getByRole("listitem")).toHaveCount(routed.length);
    await expect(page.locator(".queue-note").filter({ hasText: /Bu çalışmaya seçilmeyen/ })).toBeVisible();
  });

  test("end to end on QA data: depot, vehicle, import, run, inspect, compare, mobile list", async ({ page, request }) => {
    test.setTimeout(150_000);
    const suffix = Date.now();
    const depotId = `QA4-DEP-${suffix}`;
    const vehicleId = `QA4-VEH-${suffix}`;
    const deliveryId = `QA4-DEL2-${suffix}`;
    const exceptionId = `QA4-EXC-${suffix}`;
    const exceptionName = `Kapasite dışı QA teslimatı ${suffix}`;
    const dialog = page.getByRole("dialog");
    const nav = page.getByRole("navigation", { name: "Ana gezinme" });
    const camera = page.getByTestId("camera-position");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => localStorage.removeItem("georoute-run-config"));
    await page.goto("/");

    await test.step("Create a depot and vehicle through the resource forms", async () => {
      await nav.getByRole("button", { name: "Depolar" }).click();
      await page.getByRole("main").getByRole("button", { name: "Depo ekle", exact: true }).click();
      await dialog.getByLabel("Kimlik", { exact: true }).fill(depotId);
      await dialog.getByLabel("Ad", { exact: true }).fill("Kızılay QA deposu");
      await dialog.getByLabel("Boylam", { exact: true }).fill("32,8622");
      await dialog.getByLabel("Enlem", { exact: true }).fill("39,9335");
      await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await nav.getByRole("button", { name: "Araçlar" }).click();
      await page.getByRole("main").getByRole("button", { name: "Araç ekle", exact: true }).click();
      await dialog.getByLabel("Kimlik", { exact: true }).fill(vehicleId);
      await dialog.getByLabel("Ad", { exact: true }).fill("Ankara QA aracı");
      await dialog.getByLabel("Başlangıç deposu").selectOption(depotId);
      await dialog.getByLabel("Bitiş deposu").selectOption(depotId);
      await dialog.getByLabel("Kapasite (birim)").fill("10");
      await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("table", { name: /Araçlar/ }).getByRole("row").filter({ hasText: vehicleId })).toHaveCount(1);
    });

    await test.step("Import one valid, one capacity-exceeding and one invalid row", async () => {
      await nav.getByRole("button", { name: "Planlama" }).click();
      await page.getByRole("button", { name: "İçe aktar", exact: true }).click();
      await dialog.getByLabel("Teslimat verisi").fill([
        "id,name,longitude,latitude,demand_units,service_seconds,window_start_seconds,window_end_seconds",
        `${deliveryId},Kavaklıdere QA teslimatı,32.8776,39.9169,1,300,32400,36000`,
        `${exceptionId},${exceptionName},32.8622,39.9335,999999,300,32400,36000`,
        `QA4-INVALID-${suffix},Koordinatı hatalı teslimat,199,39.9335,1,300,32400,36000`,
      ].join("\n"));
      await dialog.getByRole("button", { name: "Önizle", exact: true }).click();
      await expect(dialog.getByRole("region", { name: "Aktarım sonucu" })).toContainText("2 geçerli satır. 0 yinelenen, 1 geçersiz.");
      await dialog.getByRole("button", { name: "Geçerli satırları aktar" }).click();
      await expect(dialog.getByRole("region", { name: "Aktarım sonucu" })).toContainText("2 teslimat aktarıldı. 0 yinelenen, 1 geçersiz.");
      await dialog.getByRole("button", { name: "Kapat", exact: true }).click();
    });

    const first = await test.step("Run CVRPTW, inspect the road route, stop and unassigned reason", async () => {
      await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
      await dialog.getByRole("radio", { name: /CVRPTW/ }).check();
      await dialog.getByLabel("Hizmet günü").fill("11.12.2026");
      await dialog.getByLabel("Çözüm süresi sınırı (saniye)").fill("2");
      await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
      const { record } = await runOptimization(page, request);
      expect(record.request).toMatchObject({ algorithm: "vrptw", service_date: "2026-12-11", time_limit_seconds: 2 });
      expect(record.result?.assigned_ids).toContain(deliveryId);
      expect(record.result?.unassigned).toContainEqual({ delivery_id: exceptionId, reason: "capacity_exceeded" });
      const route = record.result?.routes.find((entry) => entry.stops.some((stop) => stop.delivery_id === deliveryId));
      expect(route?.geometry?.type).toBe("LineString");
      expect(route?.geometry?.coordinates.length).toBeGreaterThan(2);
      const stop = route?.stops.find((entry) => entry.delivery_id === deliveryId);
      expect(stop?.service_start_seconds).toBeGreaterThanOrEqual(32400);
      expect(stop!.departure_seconds - stop!.service_start_seconds).toBe(300);

      await page.getByRole("group", { name: "Plan kuyruğu" }).getByRole("button", { name: "Rotalar", exact: true }).click();
      await page.getByRole("button", { name: new RegExp(`Rota .* ${route!.vehicle_id}`) }).click();
      const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
      await expect(inspector.getByRole("heading", { name: /Rota .* ayrıntısı/ })).toBeFocused();
      await expect(page.getByText("Rota: Yol ağı", { exact: true })).toBeVisible();
      await inspector.getByRole("button", { name: new RegExp(deliveryId) }).click();
      await expect(camera).toContainText("Merkez 39,92° K, 32,88° D");
      await page.getByRole("group", { name: "Plan kuyruğu" }).getByRole("button", { name: /^Atanamayan teslimatlar/ }).click();
      await page.getByRole("button", { name: new RegExp(exceptionName) }).click();
      await expect(page.getByRole("complementary", { name: "Seçim ayrıntısı" })).toContainText("Atanamadı · Uygun araç kapasitesi yok");
      return record;
    });

    await test.step("Compare two saved runs with fuel assumptions and preview the baseline", async () => {
      await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
      await dialog.getByLabel("Yakıt tahmini ekle (isteğe bağlı)").check();
      await dialog.getByLabel("Tüketim (L/100 km)").fill("8,5");
      await dialog.getByLabel("Yakıt fiyatı (TL/L)").fill("50");
      await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
      const { record: second } = await runOptimization(page, request);
      expect(second.id).not.toBe(first.id);
      expect(second.request).toMatchObject({ fuel_l_per_100_km: 8.5, fuel_price_try_per_l: 50 });
      expect(second.result?.routes[0]?.fuel_cost_try).toBeGreaterThan(0);
      await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
      await dialog.getByRole("group", { name: "Karşılaştırma türü" }).getByRole("button", { name: "İki çalışma" }).click();
      await dialog.getByLabel("Temel çalışma").selectOption(first.id);
      const comparison = await (await request.get(`/api/v1/runs/${second.id}/comparison?baseline_id=${first.id}`)).json() as RunComparison;
      expect(comparison).toMatchObject({ comparable: true, distance_delta_m: 0, duration_delta_seconds: 0 });
      await expect(dialog.getByRole("row", { name: /Plan mesafesi/ }).getByRole("cell").last()).toHaveText("0 m (%0)");
      await dialog.getByRole("button", { name: "Temeli haritada göster" }).click();
      await expect(page.getByText(/Harita önizlemesi/)).toBeVisible();
      await page.getByRole("button", { name: "Seçili çalışmaya dön" }).click();
      await expect(page.getByRole("combobox", { name: "Rota sonucu", exact: true })).toHaveValue(second.id);
    });

    await test.step("Inspect a route via the mobile list and show a stop on the map", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Liste", exact: true }).click();
      await expect(camera).toBeHidden();
      await page.getByRole("group", { name: "Plan kuyruğu" }).getByRole("button", { name: "Rotalar", exact: true }).click();
      const route = first.result?.routes.find((entry) => entry.stops.some((stop) => stop.delivery_id === deliveryId));
      const runDetails = page.getByRole("button", { name: "Çalışma ayrıntısı" });
      await runDetails.click();
      await page.getByRole("combobox", { name: "Rota sonucu", exact: true }).selectOption(first.id);
      await runDetails.click();
      await page.getByRole("button", { name: new RegExp(`Rota .* ${route!.vehicle_id}`) }).click();
      await page.getByRole("complementary", { name: "Rota ayrıntısı" }).getByRole("button", { name: new RegExp(deliveryId) }).click();
      // Focus moves to the on-screen "ayrıntısına dön" control (not the scrolled-away Harita switch).
      await expect(page.getByRole("button", { name: /ayrıntısına dön/ })).toBeFocused();
      await expect(camera).toBeVisible();
      await expect(camera).toContainText("Merkez 39,92° K, 32,88° D");
    });
  });
});

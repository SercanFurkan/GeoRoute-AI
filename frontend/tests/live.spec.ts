import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { RunComparison, RunRecord } from "../src/runs-api";

test.skip(!process.env.GEOROUTE_LIVE_BASE_URL, "Uses an isolated application database and local OSRM.");

async function runOptimization(page: Page, request: APIRequestContext) {
  const enqueue = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/runs") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Rotaları oluştur", exact: true }).click();
  const response = await enqueue;
  expect(response.status(), await response.text()).toBe(202);
  const { id } = await response.json() as RunRecord;
  await expect.poll(async () => {
    const result = await request.get(`/api/v1/runs/${id}`);
    expect(result.ok(), await result.text()).toBe(true);
    const run = await result.json() as RunRecord;
    return { status: run.status, error: run.error };
  }, { timeout: 45_000 }).toEqual({ status: "completed", error: null });
  const record = await (await request.get(`/api/v1/runs/${id}`)).json() as RunRecord;
  await expect(page.getByRole("combobox", { name: "Çalışma", exact: true })).toHaveValue(id);
  await expect(page.getByRole("button", { name: "Rotaları oluştur", exact: true })).toBeEnabled();
  return record;
}

test("plans imported deliveries on local roads and compares saved runs", async ({ page, request }) => {
  test.setTimeout(120_000);
  const suffix = Date.now();
  const depotId = `QA-DEP-${suffix}`;
  const vehicleId = `QA-VEH-${suffix}`;
  const deliveryId = `QA-DEL-${suffix}`;
  const exceptionId = `QA-EXC-${suffix}`;
  const importName = "Kavaklıdere QA teslimatı";
  const exceptionName = `Kapasite dışı QA teslimatı ${suffix}`;
  const dialog = page.getByRole("dialog");
  const nav = page.getByRole("navigation", { name: "Ana gezinme" });
  const camera = page.getByTestId("camera-position");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  await test.step("Create a depot and vehicle through the resource forms", async () => {
    await nav.getByRole("button", { name: "Depolar" }).click();
    await page.getByRole("main")
      .getByRole("button", { name: "Depo ekle", exact: true }).click();
    await dialog.getByLabel("Kimlik", { exact: true }).fill(depotId);
    await dialog.getByLabel("Ad", { exact: true }).fill("Kızılay QA deposu");
    await dialog.getByLabel("Boylam", { exact: true }).fill("32,8622");
    await dialog.getByLabel("Enlem", { exact: true }).fill("39,9335");
    await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(depotId) })).toBeVisible();

    await nav.getByRole("button", { name: "Araçlar" }).click();
    await page.getByRole("main")
      .getByRole("button", { name: "Araç ekle", exact: true }).click();
    await dialog.getByLabel("Kimlik", { exact: true }).fill(vehicleId);
    await dialog.getByLabel("Ad", { exact: true }).fill("Ankara QA aracı");
    await dialog.getByLabel("Başlangıç deposu").selectOption(depotId);
    await dialog.getByLabel("Bitiş deposu").selectOption(depotId);
    await dialog.getByLabel("Kapasite (birim)").fill("10");
    await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(vehicleId) })).toBeVisible();
  });

  await test.step("Preview valid and invalid CSV rows, then commit the valid deliveries", async () => {
    await nav.getByRole("button", { name: "Planlama" }).click();
    await page.getByRole("button", { name: "İçe aktar", exact: true }).click();
    await dialog.getByLabel("Teslimat verisi").fill([
      "id,name,longitude,latitude,demand_units,service_seconds,window_start_seconds,window_end_seconds",
      `${deliveryId},${importName},32.8776,39.9169,1,300,32400,36000`,
      `${exceptionId},${exceptionName},32.8622,39.9335,999999,300,32400,36000`,
      `QA-INVALID-${suffix},Koordinatı hatalı teslimat,199,39.9335,1,300,32400,36000`,
    ].join("\n"));
    await dialog.getByRole("button", { name: "Önizle", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("2 geçerli satır. 0 yinelenen, 1 geçersiz.");
    await dialog.getByRole("button", { name: "Geçerli satırları aktar" }).click();
    await expect(dialog.getByRole("status")).toHaveText("2 teslimat aktarıldı. 0 yinelenen, 1 geçersiz.");
    await dialog.getByRole("button", { name: "Kapat", exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(deliveryId) })).toBeVisible();
    await expect(page.getByRole("button", { name: /Koordinatı hatalı teslimat/ })).toHaveCount(0);
  });

  const first = await test.step("Run CVRPTW and inspect the road route, stop, and unassigned reason", async () => {
    await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
    await dialog.getByLabel("Algoritma").selectOption("vrptw");
    await dialog.getByLabel("Hizmet günü").fill("2026-12-11");
    await dialog.getByLabel("Çözüm süresi sınırı (saniye)").fill("2");
    await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();

    const run = await runOptimization(page, request);
    expect(run.request).toMatchObject({ algorithm: "vrptw", service_date: "2026-12-11", time_limit_seconds: 2 });
    expect(run.result?.assigned_ids).toContain(deliveryId);
    expect(run.result?.unassigned).toContainEqual({ delivery_id: exceptionId, reason: "capacity_exceeded" });
    const route = run.result?.routes.find((entry) => entry.stops.some((stop) => stop.delivery_id === deliveryId));
    expect(route?.geometry?.type).toBe("LineString");
    expect(route?.geometry?.coordinates.length).toBeGreaterThan(2);
    const stop = route?.stops.find((entry) => entry.delivery_id === deliveryId);
    expect(stop?.service_start_seconds).toBeGreaterThanOrEqual(32400);
    expect(stop?.departure_seconds).toBeLessThanOrEqual(36000);
    expect(stop!.departure_seconds - stop!.service_start_seconds).toBe(300);

    await page.getByRole("button", { name: "Rotalar", exact: true }).click();
    const routeButton = page.getByRole("button", { name: new RegExp(`Rota .* ${route!.vehicle_id}`) });
    await routeButton.click();
    const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
    await expect(inspector.getByRole("heading", { name: /Rota .* ayrıntısı/ })).toBeFocused();
    await expect(page.getByText("Rota: Yol ağı", { exact: true })).toBeVisible();
    await inspector.getByRole("button", { name: new RegExp(deliveryId) }).click();
    await expect(camera).toContainText("Merkez 39,92° K, 32,88° D");

    await page.getByRole("button", { name: /^Atanamayanlar/ }).click();
    await page.getByRole("button", { name: new RegExp(exceptionName) }).click();
    await expect(page.getByRole("complementary", { name: "Seçim ayrıntısı" }))
      .toContainText("Atanamadı · Uygun araç kapasitesi yok");
    return run;
  });

  await test.step("Compare two saved runs and preview the baseline road route", async () => {
    await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
    await dialog.getByLabel("Yakıt tahmini ekle (isteğe bağlı)").check();
    await dialog.getByLabel("Tüketim (L/100 km)").fill("8,5");
    await dialog.getByLabel("Yakıt fiyatı (TL/L)").fill("50");
    await dialog.getByRole("button", { name: "Ayarları kaydet" }).click();
    const second = await runOptimization(page, request);
    expect(second.id).not.toBe(first.id);
    expect(second.request).toMatchObject({ fuel_l_per_100_km: 8.5, fuel_price_try_per_l: 50 });
    expect(second.result?.routes[0]?.fuel_cost_try).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
    await dialog.getByLabel("Temel çalışma").selectOption(first.id);
    const comparisonResponse = await request.get(`/api/v1/runs/${second.id}/comparison?baseline_id=${first.id}`);
    expect(comparisonResponse.ok(), await comparisonResponse.text()).toBe(true);
    const comparison = await comparisonResponse.json() as RunComparison;
    expect(comparison).toMatchObject({ comparable: true, distance_delta_m: 0, duration_delta_seconds: 0 });
    await expect(dialog.getByRole("row", { name: /Plan mesafesi/ }).getByRole("cell").last()).toHaveText("0 m (%0)");
    await dialog.getByRole("button", { name: "Temeli haritada göster" }).click();
    await expect(page.getByText(/Harita önizlemesi/)).toBeVisible();
    await expect(page.getByText("Rota: Yol ağı", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Seçili çalışmaya dön" }).click();
    await expect(page.getByRole("combobox", { name: "Çalışma", exact: true })).toHaveValue(second.id);
  });

  await test.step("Inspect a route via the mobile list and show a stop on the map", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Liste", exact: true }).click();
    await expect(camera).toBeHidden();
    await page.getByRole("button", { name: "Rotalar", exact: true }).click();
    const route = first.result?.routes.find((entry) => entry.stops.some((stop) => stop.delivery_id === deliveryId));
    // At phone width the run selector sits behind the run details disclosure.
    const runDetails = page.getByRole("button", { name: "Çalışma ayrıntısı" });
    await runDetails.click();
    await page.getByRole("combobox", { name: "Çalışma", exact: true }).selectOption(first.id);
    await runDetails.click();
    await page.getByRole("button", { name: new RegExp(`Rota .* ${route!.vehicle_id}`) }).click();
    await page.getByRole("complementary", { name: "Rota ayrıntısı" })
      .getByRole("button", { name: new RegExp(deliveryId) }).click();
    await expect(page.getByRole("button", { name: "Harita", exact: true })).toBeFocused();
    await expect(camera).toBeVisible();
    await expect(camera).toContainText("Merkez 39,92° K, 32,88° D");
  });
});

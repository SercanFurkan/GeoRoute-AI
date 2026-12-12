import { expect, test, type Page } from "@playwright/test";

/*
 * ResourceTable acceptance (Frontend B). Mock API only.
 * These expectations assume App.tsx mounts <ResourceTable> for the Teslimatlar, Araçlar and Depolar
 * sections (section navigation buttons "Teslimatlar", "Araçlar", "Depolar"). Until that mount exists
 * these tests fail by design; they do not exercise the old queue list.
 */

const deliveries = [
  { id: "T-1", name: "Çankaya teslimatı", longitude: 32.85, latitude: 39.93, demand_units: 1, service_seconds: 360, window_start_seconds: 32400, window_end_seconds: 57600, source: "import" },
  { id: "T-2", name: "Kızılay teslimatı", longitude: 32.86, latitude: 39.92, demand_units: 4, service_seconds: 300, window_start_seconds: 32400, window_end_seconds: 57600, source: "synthetic" },
  { id: "T-3", name: "Yenimahalle teslimatı", longitude: 32.8, latitude: 39.97, demand_units: 2, service_seconds: 600, window_start_seconds: 36000, window_end_seconds: 64800, source: "manual" },
];
const depots = [
  { id: "D-1", name: "Merkez depo", longitude: 32.84, latitude: 39.92, source: "synthetic" },
  { id: "D-2", name: "Kuzey depo", longitude: 32.9, latitude: 40.0, source: "manual" },
];
const vehicles = ["V-1", "V-2", "V-3"].map((id, index) => ({
  id, name: `Araç ${index + 1}`, start_depot_id: "D-1", end_depot_id: index === 2 ? "D-2" : "D-1", capacity_units: 10,
  shift_start_seconds: 28800, shift_end_seconds: 64800, max_work_seconds: 36000, source: "synthetic",
}));
const run = {
  id: "58ab7746-8632-4c7c-920b-2ae56992aa71", status: "completed", created_at: "2026-12-11T15:46:28Z", revision: 1,
  data_date: "2024-02-16", error: null,
  request: { revision: 1, algorithm: "vrptw", service_date: "2026-12-14", time_limit_seconds: 5, fuel_l_per_100_km: null, fuel_price_try_per_l: null },
  result: {
    requested_ids: ["T-1", "T-2", "T-3"], assigned_ids: ["T-1"], requested_vehicle_ids: ["V-1", "V-3"],
    unassigned: [{ delivery_id: "T-2", reason: "capacity_exceeded" }, { delivery_id: "T-3", reason: "unreachable" }],
    routes: [{
      vehicle_id: "V-1", start_depot_id: "D-1", end_depot_id: "D-1",
      stops: [{ delivery_id: "T-1", arrival_seconds: 32400, service_start_seconds: 32400, departure_seconds: 32760 }],
      distance_m: 5000, travel_seconds: 600, service_seconds: 360, duration_seconds: 960, load_units: 1, capacity_units: 10,
      load_utilization: 0.1, work_utilization: 0.0267,
      geometry: null, fuel_litres: null, fuel_cost_try: null,
    }],
    total_distance_m: 5000, total_travel_seconds: 600, total_service_seconds: 360, total_duration_seconds: 960,
    runtime_ms: 10, status: "partial", solver_status: "ok",
    locations: { deliveries, depots },
  },
};

async function open(page: Page, section: "Teslimatlar" | "Araçlar" | "Depolar", workspaceRevision = 1) {
  await page.route("**/api/v1/workspace", (route) =>
    route.fulfill({ json: { revision: workspaceRevision, deliveries, depots, vehicles } }));
  await page.route("**/api/v1/runs", (route) => route.fulfill({ json: [run] }));
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: section, exact: true }).click();
}

test("deliveries table shows identity, units and run assignment status", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "Teslimatlar");
  const table = page.getByRole("table", { name: /Teslimatlar/ });
  await expect(table.getByRole("columnheader", { name: /Kimlik/ })).toBeVisible();
  for (const name of ["Ad", "Konum", "Talep", "Hizmet süresi", "Zaman aralığı", "Kaynak", "Atama durumu"]) {
    await expect(table.getByRole("columnheader", { name: new RegExp(name) })).toBeVisible();
  }
  await expect(page.getByRole("status").filter({ hasText: "3 / 3 kayıt" })).toBeVisible();
  await expect(table.getByRole("row", { name: /T-1/ })).toContainText("Atandı · Rota 01 · 1. durak");
  await expect(table.getByRole("row", { name: /T-2/ })).toContainText("Atanamadı");
  await expect(table.getByRole("row", { name: /T-2/ })).toContainText("Uygun araç kapasitesi yok");
  await expect(table.getByRole("row", { name: /T-1/ })).toContainText("İçe aktarılan");
  await expect(table.getByRole("row", { name: /T-3/ })).toContainText("Elle");
  await expect(table.getByRole("row", { name: /T-2/ })).toContainText("Örnek");
  await expect(table.getByRole("row", { name: /T-1/ })).toContainText("09:00–16:00");
});

test("search, filters and sort update the count and aria-sort, and can be cleared", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "Teslimatlar");
  const count = page.getByRole("status").filter({ hasText: "kayıt" });
  await page.getByLabel("Kimlik veya ada göre ara").fill("kızılay");
  await expect(count).toContainText("1 / 3 kayıt");
  await page.getByRole("button", { name: "Filtreleri temizle" }).first().click();
  await expect(count).toContainText("3 / 3 kayıt");

  await page.getByLabel("Atama durumu").selectOption("unassigned");
  await expect(count).toContainText("2 / 3 kayıt");
  await page.getByLabel("Kaynak").selectOption("manual");
  await expect(count).toContainText("1 / 3 kayıt");
  await page.getByLabel("Kimlik veya ada göre ara").fill("zzz");
  await expect(page.getByText("Eşleşen kayıt yok")).toBeVisible();
  await page.getByRole("button", { name: "Filtreleri temizle" }).last().click();
  await expect(count).toContainText("3 / 3 kayıt");
  await expect(page.getByLabel("Kimlik veya ada göre ara")).toBeFocused();

  const talep = page.getByRole("columnheader", { name: /Talep/ });
  await expect(talep).toHaveAttribute("aria-sort", "none");
  await talep.getByRole("button").click();
  await expect(talep).toHaveAttribute("aria-sort", "ascending");
  await talep.getByRole("button").click();
  await expect(talep).toHaveAttribute("aria-sort", "descending");
  await expect(page.getByRole("row").nth(1)).toContainText("T-2");
});

test("row selection button is pressed state and Enter opens edit", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "Teslimatlar");
  const select = page.getByRole("button", { name: /T-1 kaydını seç/ });
  await expect(select).toHaveAttribute("aria-pressed", "false");
  await select.click();
  await expect(select).toHaveAttribute("aria-pressed", "true");
  await select.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: /Teslimat düzenle/ })).toBeVisible();
});

test("marks assignments as changed when the plan revision moved on", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "Teslimatlar", 2);
  await expect(page.getByRole("row", { name: /T-1/ })).toContainText("Plan değişti");
});

test("vehicles table shows route usage, unselected vehicles and the availability note", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "Araçlar");
  const table = page.getByRole("table", { name: /Araçlar/ });
  await expect(table.getByRole("row", { name: /V-1/ })).toContainText("Rota 01 · 1 durak");
  await expect(table.getByRole("row", { name: /V-1/ })).toContainText("%10");
  await expect(table.getByRole("row", { name: /V-1/ })).toContainText("%2,7");
  await expect(table.getByRole("row", { name: /V-2/ })).toContainText("Seçilmedi");
  await expect(table.getByRole("row", { name: /V-3/ })).toContainText("Bu çalışmada kullanılmadı");
  await expect(table.getByRole("row", { name: /V-3/ })).toContainText("Kuzey depo");
  await expect(table.getByRole("row", { name: /V-3/ })).toContainText("Veri yok");
  await expect(page.getByText("Araç kullanılabilirliği kalıcı bir alan değildir")).toBeVisible();
  await expect(page.getByText("Hangi araçların çalışmaya katılacağı Optimizasyon ayarlarında seçilir.")).toBeVisible();
  await expect(page.getByText("Kısıtları düzenle")).toHaveCount(0);
});

test("tables never widen the page and keep the last column reachable at the review sizes", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const section of ["Teslimatlar", "Araçlar", "Depolar"] as const) {
      await open(page, section);
      await page.getByRole("table", { name: new RegExp(section) }).waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${section} ${width}`).toBe(width);
      if (width >= 1280) {
        const region = page.locator(".rt-region");
        const fits = await region.evaluate((node) => node.scrollWidth <= node.clientWidth);
        expect(fits, `${section} ${width} fits without horizontal scroll`).toBe(true);
        const last = page.getByRole("columnheader", { name: section === "Araçlar" ? /Çalışma kullanımı/ : /Kaynak/ });
        await expect(last).toBeInViewport({ ratio: 1 });
      }
    }
    await open(page, "Depolar");
    if (width >= 1280) await expect(page.getByRole("button", { name: /Haritada göster D-1/ })).toBeInViewport({ ratio: 1 });
  }
});

test("visually hidden labels in a scrolling table stay inside the table region", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "Araçlar");
  await page.addStyleTag({ content: ".rt-table { min-width: 2400px; }" });
  const region = page.locator(".rt-region");
  expect(await region.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
});

test("phone keeps delivery ids on one line", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "Teslimatlar");
  const id = page.getByRole("row", { name: /T-1/ }).locator(".rt-select .rt-mono");
  const box = await id.boundingBox();
  expect(box!.height).toBeLessThan(20);
});

test("depots table lists linked vehicles as start and end", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "Depolar");
  const table = page.getByRole("table", { name: /Depolar/ });
  await expect(table.getByRole("row", { name: /D-1/ })).toContainText("3 araç");
  await expect(table.getByRole("row", { name: /D-1/ })).toContainText("Başlangıç: V-1, V-2, V-3");
  await expect(table.getByRole("row", { name: /D-2/ })).toContainText("Bitiş: V-3");
});

test("phone width keeps priority columns, scrolls only inside the table and discloses the rest", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "Teslimatlar");
  const table = page.getByRole("table", { name: /Teslimatlar/ });
  await expect(table.getByRole("columnheader", { name: /Kimlik/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Atama durumu/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Zaman aralığı/ })).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const toggle = page.getByRole("button", { name: /Ayrıntı T-1/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".rt-detail").getByText("09:00–16:00")).toBeVisible();
  const afterOpen = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(afterOpen).toBeLessThanOrEqual(0);
});

test("empty workspace offers add and clear-filter recovery", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/v1/workspace", (route) => route.fulfill({ json: { revision: 0, deliveries: [], depots: [], vehicles: [] } }));
  await page.route("**/api/v1/runs", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Depolar", exact: true }).click();
  await expect(page.getByText("Depo kaydı yok")).toBeVisible();
  await page.getByRole("button", { name: /İlk depo kaydını ekle/ }).click();
  await expect(page.getByRole("dialog", { name: /Depo ekle/ })).toBeVisible();
});

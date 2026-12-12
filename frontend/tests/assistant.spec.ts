import { expect, test, type Page, type Route } from "@playwright/test";

const runId = "58ab7746-8632-4c7c-920b-2ae56992aa71";
const deliveries = ["T-1", "T-2", "T-3"].map((id, index) => ({
  id, name: `Teslimat ${id}`, longitude: 32.85 + index / 100, latitude: 39.93, demand_units: 1, service_seconds: 360,
  window_start_seconds: 32400, window_end_seconds: 57600, source: "import",
}));
const depot = { id: "D-1", name: "Merkez depo", longitude: 32.84, latitude: 39.92, source: "import" };
const vehicle = { id: "V-1", name: "Araç 1", start_depot_id: "D-1", end_depot_id: "D-1", capacity_units: 10,
  shift_start_seconds: 28800, shift_end_seconds: 64800, max_work_seconds: 36000, source: "import" };
const run = {
  id: runId, status: "completed", created_at: "2026-12-11T15:46:28Z", revision: 1, data_date: "2024-02-16", error: null,
  request: { revision: 1, algorithm: "vrptw", service_date: "2026-12-14", time_limit_seconds: 5, fuel_l_per_100_km: null, fuel_price_try_per_l: null },
  result: {
    requested_ids: ["T-1", "T-2", "T-3"], assigned_ids: ["T-1"],
    unassigned: [{ delivery_id: "T-2", reason: "capacity_exceeded" }, { delivery_id: "T-3", reason: "unreachable" }],
    routes: [{
      vehicle_id: "V-1", start_depot_id: "D-1", end_depot_id: "D-1",
      stops: [{ delivery_id: "T-1", arrival_seconds: 32400, service_start_seconds: 32400, departure_seconds: 32760 }],
      distance_m: 5000, travel_seconds: 600, service_seconds: 360, duration_seconds: 960, load_units: 1, capacity_units: 10,
      geometry: { type: "LineString", coordinates: [[32.84, 39.92], [32.85, 39.93], [32.84, 39.92]] },
      fuel_litres: null, fuel_cost_try: null,
    }],
    total_distance_m: 5000, total_travel_seconds: 600, total_service_seconds: 360, total_duration_seconds: 960,
    runtime_ms: 10, status: "partial", solver_status: "ok",
    locations: { deliveries, depots: [depot] },
  },
};

function answer(text: string, deliveryId: string | null, sources: object[]) {
  return {
    status: "answered", answer: text, provider: "offline_mock",
    context: { run_id: runId, run_revision: 1, current_revision: 1, stale: false, delivery_id: deliveryId, vehicle_id: null },
    tool_calls: [{ name: "get_run_summary", ok: true }, { name: "get_delivery_exception", ok: true }],
    sources: [{ kind: "run", id: runId, label: "Çalışma 58ab7746" }, ...sources],
  };
}

async function mockApi(page: Page, ask: (route: Route, body: { question: string; context: Record<string, string> }) => Promise<void>) {
  await page.route("**/api/v1/workspace", (route) =>
    route.fulfill({ json: { revision: 1, deliveries, depots: [depot], vehicles: [vehicle] } }));
  await page.route("**/api/v1/runs", (route) => route.fulfill({ json: [run] }));
  await page.route("**/api/v1/assistant/ask", (route) => ask(route, route.request().postDataJSON()));
}

test("asks the assistant about an unassigned delivery, shows sources and keeps the previous answer on error", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const bodies: unknown[] = [];
  let calls = 0;
  await mockApi(page, async (route, body) => {
    bodies.push(body);
    calls += 1;
    if (calls === 2) {
      await route.fulfill({ status: 502, json: { detail: { code: "assistant_provider_failed", message: "Asistan sağlayıcısı yanıt vermedi." } } });
      return;
    }
    await route.fulfill({ json: answer(calls === 1 ? "T-2 atanamadı. Kayıtlı neden: Uygun araç kapasitesi yok." : "Yeniden istenen yanıt.",
      "T-2", [{ kind: "delivery", id: "T-2", label: "Teslimat T-2" }]) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Atanamayan teslimatlar/ }).click();
  await page.getByRole("button", { name: /Teslimat T-2/ }).click();

  const inspector = page.getByRole("complementary", { name: "Seçim ayrıntısı" });
  const open = inspector.getByRole("button", { name: "Asistana sor" });
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  const panel = inspector.getByRole("region", { name: "Asistan" });
  await expect(panel.getByRole("heading", { name: "Asistan" })).toBeFocused();
  await expect(panel).toContainText(/Çalışma 58ab7746 · Teslimat T-2/);

  await panel.getByRole("button", { name: "Bu teslimat neden atanamadı?" }).click();
  const result = panel.getByRole("article", { name: "Asistan yanıtı" });
  await expect(result).toContainText("Kayıtlı neden: Uygun araç kapasitesi yok.");
  await expect(result).toContainText("Çalışma 58ab7746");
  await expect(result).toContainText("Teslimat T-2");
  await expect(result).toContainText("çalışma özeti, teslimat kaydı");
  expect(bodies[0]).toEqual({ question: "Bu teslimat neden atanamadı?", context: { run_id: runId, delivery_id: "T-2" } });

  await result.getByRole("button", { name: "Kayıtta göster" }).click();
  await expect(page.locator("#map-instructions")).toContainText("Seçili teslimat · Teslimat T-2");

  await panel.getByRole("textbox", { name: "Soru" }).fill("Başka bir soru");
  await panel.getByRole("button", { name: "Sor", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Asistan sağlayıcısı yanıt vermedi.");
  await expect(result).toContainText("Kayıtlı neden: Uygun araç kapasitesi yok.");
  await expect(result).toContainText("Bu teslimat neden atanamadı?");
  await panel.getByRole("button", { name: "Tekrar iste" }).click();
  await expect(result).toContainText("Yeniden istenen yanıt.");
  await expect(result).toContainText("Başka bir soru");
  // The alert region stays mounted (live regions must exist before their text changes) but is empty again.
  await expect(panel.getByRole("alert")).toBeEmpty();

  await panel.getByRole("button", { name: "Asistanı kapat" }).click();
  await expect(open).toBeFocused();
  await expect(panel).toHaveCount(0);
});

test("warns when the selection changes while the assistant is open and refreshes on request", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await mockApi(page, (route) => route.fulfill({ json: answer("Yanıt.", "T-2", []) }));
  await page.goto("/");
  await page.getByRole("button", { name: /^Atanamayan teslimatlar/ }).click();
  await page.getByRole("button", { name: /Teslimat T-2/ }).click();
  const inspector = page.getByRole("complementary", { name: "Seçim ayrıntısı" });
  await inspector.getByRole("button", { name: "Asistana sor" }).click();
  const panel = inspector.getByRole("region", { name: "Asistan" });
  await panel.getByRole("button", { name: "Bu teslimat neden atanamadı?" }).click();
  await expect(panel.getByRole("article")).toBeVisible();

  await page.getByRole("button", { name: /Teslimat T-3/ }).click();
  await expect(inspector.getByRole("heading", { name: "Teslimat T-3" })).toBeVisible();
  await expect(panel.getByRole("status").filter({ hasText: "Bağlam güncel değil" })).toBeVisible();
  await expect(panel).toContainText("Teslimat T-2");
  await panel.getByRole("button", { name: "Bağlamı güncelle" }).click();
  await expect(panel).toContainText("Teslimat T-3");
  await expect(panel.getByText("Bağlam güncel değil")).toHaveCount(0);
  await expect(panel.getByRole("article")).toHaveCount(0);
});

test("offers the assistant on a route and shows the route stop summary on the 390 px map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, (route) => route.fulfill({ json: answer("Rota yanıtı.", null, [{ kind: "route", id: "V-1", label: "Rota 01 (V-1)" }]) }));
  await page.goto("/");
  await page.getByRole("button", { name: "Liste", exact: true }).click();
  await page.getByRole("button", { name: "Rotalar", exact: true }).click();
  await page.getByRole("button", { name: /Rota 01/ }).click();
  const inspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
  await inspector.getByRole("button", { name: "Asistana sor" }).click();
  await expect(inspector).toContainText("Çalışma 58ab7746 · Rota 01 (V-1)");
  await inspector.getByRole("button", { name: "Bu rotanın zaman çizelgesi nedir?" }).click();
  await expect(inspector.getByRole("article")).toContainText("Rota yanıtı.");
  await inspector.getByRole("button", { name: "Asistanı kapat" }).click();

  await inspector.getByRole("button", { name: /Teslimat T-1/ }).click();
  const summary = page.locator(".map-selection-summary");
  await expect(summary).toContainText("Teslimat T-1");
  await expect(summary).toContainText("1. durak");
  await summary.getByRole("button", { name: "Rota 01 ayrıntısına dön" }).click();
  await expect(inspector.getByRole("button", { name: /Teslimat T-1/ })).toBeFocused();
});

test("offers a selected-route-only toggle that stays disabled until a route is chosen", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await mockApi(page, (route) => route.fulfill({ json: answer("Yanıt.", null, []) }));
  await page.goto("/");
  await page.getByRole("button", { name: "Rotalar", exact: true }).click();
  const only = page.getByLabel(/Yalnız seçili rotayı göster/);
  await expect(only).toBeDisabled();
  await page.getByRole("button", { name: /Rota 01/ }).click();
  await expect(only).toBeEnabled();
  await only.check();
  await expect(only).toBeChecked();
  await expect(page.locator(".planning-map-canvas")).toHaveAttribute("data-map-ready", "true");
});

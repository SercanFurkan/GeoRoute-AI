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

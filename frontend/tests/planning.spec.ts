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

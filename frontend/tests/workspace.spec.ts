import { expect, test } from "@playwright/test";

test("opens the Ankara map and reaches the workspace API through Vite", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  const responsePromise = page.waitForResponse((response) =>
    response.url() === "http://127.0.0.1:15173/api/v1/workspace" &&
    response.request().method() === "GET"
  );
  await page.goto("/");

  const response = await responsePromise;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ revision: 0, deliveries: [], vehicles: [], depots: [] });
  await expect(page.getByRole("heading", { name: "Planlama çalışma alanı" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Örnek planı yükle" })).toBeEnabled();
  await expect(page.getByText(/Yerel Ankara altlığı/)).toBeVisible();

  const map = page.getByRole("region", { name: "Harita", exact: true });
  const canvas = map.locator("canvas");
  await expect(canvas).toBeVisible();
  const position = map.getByTestId("camera-position");
  const ankaraCenter = "Merkez 39,93° K, 32,86° D";
  await expect(position).toContainText(ankaraCenter);

  const zoomIn = map.getByRole("button", { name: "Yakınlaştır", exact: true });
  await zoomIn.focus();
  await page.keyboard.press("Enter");
  await expect(zoomIn).toHaveCSS("outline-style", "solid");
  await expect(position).toContainText("Yakınlaştırma 11");
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect(position).not.toContainText(ankaraCenter);
  await map.getByRole("button", { name: "Ankara’ya dön" }).click();
  await expect(position).toContainText(ankaraCenter);
  await expect(position).toContainText("Yakınlaştırma 10");
  await canvas.click({ position: { x: 40, y: 40 } });
  await expect(position).not.toContainText(ankaraCenter);
  expect(consoleErrors).toEqual([]);
});

test("keeps the map, sources and controls visible at the review dimensions", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Örnek planı yükle" })).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const map = page.getByRole("region", { name: "Harita", exact: true });
    await expect(map.getByRole("button", { name: "Yakınlaştır", exact: true })).toBeInViewport();
    const reset = map.getByRole("button", { name: "Ankara’ya dön", exact: true });
    await expect(reset).toHaveText("Ankara’ya dön", { useInnerText: true });
    await expect(reset).toBeInViewport({ ratio: 1 });
    await expect(map.getByRole("list", { name: "Harita veri kaynakları" })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const bounds = await map.locator("canvas").boundingBox();
    if (width !== 390) {
      expect(bounds?.width).toBeGreaterThanOrEqual(720);
      expect(bounds?.height).toBeGreaterThanOrEqual(520);
    }
    await page.screenshot({ path: testInfo.outputPath(`${width}x${height}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("keeps the map available and retries an API error at 390 × 844", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let finishFirstRequest: () => void = () => {};
  const firstRequestPending = new Promise<void>((resolve) => {
    finishFirstRequest = resolve;
  });
  let count = 0;
  await page.route("**/api/v1/workspace", async (route) => {
    count += 1;
    if (count === 1) {
      await firstRequestPending;
      await route.fulfill({ status: 503, json: { status: "unavailable" } });
      return;
    }

    await route.fulfill({ status: 200, json: { revision: 0, deliveries: [], vehicles: [], depots: [] } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Örnek planı yükle" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Yakınlaştır", exact: true })).toBeEnabled();
  finishFirstRequest();

  await expect(page.getByRole("alert").filter({ hasText: "Plan verileri yüklenemedi" })).toBeVisible();
  const retry = page.getByRole("button", { name: "Yeniden dene" });
  await expect(retry).toBeInViewport({ ratio: 1 });
  await retry.focus();
  await expect(retry).toHaveCSS("outline-style", "solid");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: testInfo.outputPath("390x844-api-error.png") });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Örnek planı yükle" })).toBeEnabled();
  expect(count).toBe(2);
});

test("treats malformed and network responses as connectivity errors", async ({ page }) => {
  await page.route("**/api/v1/workspace", (route) =>
    route.fulfill({ contentType: "application/json", body: "{bad JSON}" }),
    { times: 1 },
  );
  await page.goto("/");
  const error = page.getByRole("alert").filter({ hasText: "Plan verileri yüklenemedi" });
  await expect(error).toBeVisible();

  const networkFailure = page.waitForEvent("requestfailed", { predicate: (request) => request.url().endsWith("/api/v1/workspace") });
  await page.route("**/api/v1/workspace", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Yeniden dene" }).click();
  await networkFailure;
  await expect(error).toBeVisible();
});

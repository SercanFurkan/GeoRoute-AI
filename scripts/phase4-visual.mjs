import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const base = (process.env.GEOROUTE_BASE_URL || "http://127.0.0.1:5173").replace(/\/$/, "");
const api = base + "/api/v1";
const folder = process.env.GEOROUTE_EVIDENCE_DIR || "docs/evidence/phase-4";
await mkdir(folder, { recursive: true });
const get = async (url, options) => {
  const response = await fetch(api + url, options);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
  return response.json();
};
const workspace = await get("/workspace");
assert.equal(workspace.deliveries.filter((delivery) => delivery.source === "synthetic").length, 100);
for (const algorithm of ["sequential", "vrptw"]) {
  const job = await get("/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": `portfolio-phase4-${algorithm}-r${workspace.revision}` },
    body: JSON.stringify({ revision: workspace.revision, algorithm, service_date: "2026-12-14", time_limit_seconds: 5,
      fuel_l_per_100_km: 8.5, fuel_price_try_per_l: 42 }),
  });
  let result = job;
  for (let index = 0; result.status === "queued" || result.status === "running"; index++) {
    assert.ok(index < 100, "Run timeout");
    await new Promise((resolve) => setTimeout(resolve, 500));
    result = await get(`/runs/${job.id}`);
  }
  assert.equal(result.status, "completed", JSON.stringify(result.error));
  assert.ok(result.result.routes.every((route) => route.geometry?.type === "LineString"));
  console.log(algorithm, result.id, result.result.assigned_ids.length, result.result.total_distance_m);
}
const runs = await get("/runs");
const best = runs.find((run) => run.status === "completed" && run.request.algorithm === "vrptw" && run.request.fuel_l_per_100_km !== null);
assert.ok(best);
const previous = runs.find((run) => run.status === "completed" && run.request.algorithm === "sequential" && run.request.fuel_l_per_100_km !== null);
assert.ok(previous);
const comparison = await get(`/runs/${best.id}/comparison?baseline_id=${previous.id}`);
assert.equal(comparison.comparable, true);
console.log("Comparable", comparison.distance_delta_m, comparison.duration_delta_seconds, best.result.road_source.graph_id);

const browser = await chromium.launch({headless:true});
const open = async ({ width, height }) => {
  // Phone captures emulate touch so touch-specific hints and controls are shown.
  const context = await browser.newContext({ locale: "tr-TR", timezoneId: "Europe/Istanbul", viewport: { width, height }, hasTouch: width < 768, isMobile: width < 768 });
  return context.newPage();
};
const mapReady = (page) => page.waitForFunction(() => {
  const canvas = document.querySelector(".planning-map-canvas");
  return canvas?.dataset.mapReady === "true";
}, undefined, { timeout: 20000 });
const capture = async (page, file) => {
  await page.evaluate(() => document.fonts.ready);
  await mapReady(page);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await mapReady(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  await page.screenshot({ path: `${folder}/${file}.png`, animations: "disabled" });
  console.log(file);
};

try {
  for (const [width, height] of [[1440,900], [1920,1080], [1280,800], [390,844]]) {
    const page = await open({ width, height });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base);
    const runDetails = page.getByRole("button", {name:"Çalışma ayrıntısı"});
    if (width === 390) await runDetails.click();
    await page.getByRole("combobox", {name: "Çalışma"}).selectOption(best.id);
    if (width === 390) await runDetails.click();
    await page.getByText("Rota: Yol ağı").waitFor();
    await page.getByText(/Yerel Ankara altlığı/).waitFor();
    await page.getByRole("button", {name:"Görünüme sığdır"}).click();
    await capture(page, `planlama-${width}x${height}`);
    if (width === 390) await page.getByRole("button", {name:"Liste", exact:true}).click();
    await page.getByRole("button", {name:"Rotalar", exact:true}).click();
    await page.getByRole("button", {name:/Rota 01/}).click();
    await page.getByRole("heading", {name:/Rota 01/}).waitFor();
    if (width !== 390) await page.getByRole("button", {name:"Görünüme sığdır"}).click();
    await capture(page, `rota-${width}x${height}`);
    if (width === 1440) {
      await page.getByRole("button", {name:"Karşılaştır", exact:true}).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("combobox",{name:"Temel çalışma"}).selectOption(previous.id);
      await dialog.getByText(/Fark, aday ölçüden/).waitFor({ timeout: 8000 });
      await capture(page, "karsilastirma-1440x900");
      await page.keyboard.press("Escape");
      await page.getByRole("button", {name:"Kısıtları düzenle",exact:true}).click();
      await capture(page, "kisitlar-1440x900");
      await page.keyboard.press("Escape");
      await page.getByRole("navigation").getByRole("button", {name:"Teslimatlar",exact:true}).click();
      await page.getByRole("button",{name:/ANK-D-001/}).first().click();
      await capture(page, "teslimatlar-1440x900");
      await page.getByRole("button",{name:"İçe aktar",exact:true}).click();
      await capture(page, "ice-aktarma-1440x900");
    }
    assert.deepEqual(errors, []);
    await page.context().close();
  }

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await open({ width, height });
    await page.goto(base);
    if (width === 390) await page.getByRole("button", {name:"Çalışma ayrıntısı"}).click();
    await page.getByRole("combobox", {name: "Çalışma"}).selectOption(best.id);
    if (width === 390) {
      await page.getByRole("button", {name:"Çalışma ayrıntısı"}).click();
      await page.getByRole("button", {name:"Liste", exact:true}).click();
    }
    await page.getByRole("button", {name:/^Atanamayanlar/}).click();
    await page.locator(".queue-row").first().click();
    await page.getByRole("button", {name:"Asistana sor"}).click();
    await page.getByRole("button", {name:"Bu teslimat neden atanamadı?"}).click();
    await page.getByText("Kayıtlı kaynağa dayalı yanıt").waitFor();
    await page.locator(".assistant-panel").scrollIntoViewIfNeeded();
    if (width === 390) await page.locator(".assistant-panel").evaluate((node) => node.scrollIntoView({ block: "start" }));
    await capture(page, `asistan-${width}x${height}`);
    await page.context().close();
  }

  // Route identity without colour: the same selected route under emulated deuteranopia.
  const vision = await open({ width: 1440, height: 900 });
  await vision.goto(base);
  await vision.getByRole("combobox", {name: "Çalışma"}).selectOption(best.id);
  await vision.getByRole("button", {name:"Rotalar", exact:true}).click();
  await vision.getByRole("button", {name:/Rota 02/}).click();
  await vision.getByRole("button", {name:"Görünüme sığdır"}).click();
  const session = await vision.context().newCDPSession(vision);
  await session.send("Emulation.setEmulatedVisionDeficiency", { type: "deuteranopia" });
  await capture(vision, "rota-deuteranopi-1440x900");
  await vision.context().close();

  const empty = await open({width:1440,height:900});
  await empty.route("**/api/v1/workspace", (route) => route.fulfill({json:{revision:0,deliveries:[],depots:[],vehicles:[]}}));
  await empty.route("**/api/v1/runs", (route) => route.fulfill({json:[]}));
  await empty.goto(base);
  await empty.getByText("Teslimat kaydı yok").waitFor();
  await empty.getByText(/Yerel Ankara altlığı/).waitFor();
  await capture(empty, "bos-1440x900");
  await empty.context().close();

  const error = await open({width:390,height:844});
  await error.route("**/api/v1/workspace", (route) => route.fulfill({status:503,json:{detail:{code:"database_unavailable"}}}));
  await error.route("**/api/v1/runs", (route) => route.fulfill({json:[]}));
  await error.goto(base);
  await error.getByRole("alert").waitFor();
  await error.getByText(/Yerel Ankara altlığı/).waitFor();
  await capture(error, "hata-390x844");
  await error.context().close();
} finally {
  await browser.close();
}

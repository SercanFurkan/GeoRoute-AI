// Phase 4 browser evidence. LIVE captures use the real web build, API, PostGIS and local OSRM of the DEMO stack.
// Files whose name carries "-mock-" are produced with page.route() stubs (empty workspace, 503) and are labelled so in README.md.
//
//   GEOROUTE_BASE_URL=http://127.0.0.1:5173 node scripts/phase4-visual.mjs
//
// The script never edits deliveries, vehicles or depots. It only reads runs and, when the three comparison methods
// (sequential, nearest, vrptw) are missing for the current revision and service day, creates them with a revision-bound
// Idempotency-Key so a repeated invocation does not add history.
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const base = (process.env.GEOROUTE_BASE_URL || "http://127.0.0.1:5173").replace(/\/$/, "");
const api = base + "/api/v1";
const folder = process.env.GEOROUTE_EVIDENCE_DIR || "docs/evidence/phase-4";
const serviceDate = "2026-12-14";
await mkdir(folder, { recursive: true });
if (!process.env.GEOROUTE_KEEP_OLD_PNG) {
  for (const name of await readdir(folder)) if (name.endsWith(".png")) await rm(`${folder}/${name}`);
}

const get = async (url, options) => {
  const response = await fetch(api + url, options);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
  return response.json();
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const workspace = await get("/workspace");
if (workspace.deliveries.length !== 100 || workspace.vehicles.length !== 5 || workspace.depots.length !== 1) {
  throw new Error(`Not the demo scenario: ${workspace.deliveries.length}/${workspace.vehicles.length}/${workspace.depots.length}`);
}

async function latest(algorithm) {
  const runs = await get("/runs");
  return runs.filter((run) => run.status === "completed" && run.revision === workspace.revision && run.request.algorithm === algorithm &&
    run.request.service_date === serviceDate && run.request.fuel_l_per_100_km != null && run.result?.solution_quality)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
}
for (const algorithm of ["sequential", "nearest", "vrptw"]) {
  if (await latest(algorithm)) continue;
  const job = await get("/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": `portfolio-phase4-v2-${algorithm}-r${workspace.revision}` },
    body: JSON.stringify({ revision: workspace.revision, algorithm, service_date: serviceDate, time_limit_seconds: 5, objective: "distance",
      fuel_l_per_100_km: 12, fuel_price_try_per_l: 45 }),
  });
  let result = job;
  for (let index = 0; result.status === "queued" || result.status === "running"; index++) {
    if (index > 200) throw new Error("Run timeout");
    await wait(500);
    result = await get(`/runs/${job.id}`);
  }
  if (result.status !== "completed") throw new Error(JSON.stringify(result.error));
  console.log("created", algorithm, result.id);
}
const best = await latest("vrptw");
if (!best) throw new Error("No completed vrptw run with fuel assumptions");
console.log("run", best.id, "unassigned", best.result.unassigned.length, "routes", best.result.routes.length);

const log = { base, captured: new Date().toISOString(), run_id: best.id, files: [], problems: [] };
const browser = await chromium.launch({ headless: true });
const open = async ({ width, height }) => {
  // Phone captures emulate touch so touch-specific hints and controls are shown.
  const context = await browser.newContext({ locale: "tr-TR", timezoneId: "Europe/Istanbul", viewport: { width, height },
    hasTouch: width < 768, isMobile: width < 768, deviceScaleFactor: 1 });
  // Owner-workflow settings (CVRPTW, distance, 5 s, 12 L/100 km, 45 TL/L) so the dialogs show the saved state, not first-visit defaults.
  await context.addInitScript((config) => localStorage.setItem("georoute-run-config", JSON.stringify(config)),
    { algorithm: "vrptw", objective: "distance", service_date: serviceDate, time_limit_seconds: 5, fuel_l_per_100_km: 12, fuel_price_try_per_l: 45, vehicle_ids: null });
  const page = await context.newPage();
  page.on("pageerror", (error) => log.problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error") log.problems.push(`console: ${message.text().slice(0, 160)}`); });
  return page;
};
const mapReady = async (page) => {
  if (await page.locator(".planning-map-canvas").count()) {
    await page.waitForFunction(() => document.querySelector(".planning-map-canvas")?.dataset.mapReady === "true", undefined, { timeout: 30000 });
  }
};
const capture = async (page, name) => {
  await page.evaluate(() => document.fonts.ready);
  await mapReady(page);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await mapReady(page);
  const { width } = page.viewportSize();
  const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  if (overflow.doc > width || overflow.body > width) log.problems.push(`${name}: horizontal page overflow doc=${overflow.doc} body=${overflow.body} viewport=${width}`);
  await page.screenshot({ path: `${folder}/${name}.png`, animations: "disabled" });
  log.files.push(name);
  console.log(name);
};
const section = (page, name) => page.getByRole("navigation", { name: "Ana gezinme" }).getByRole("button", { name, exact: true }).click();
const queue = (page, name) => page.getByRole("group", { name: "Plan kuyruğu" }).getByRole("button", { name }).click();

try {
  for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 800], [390, 844]]) {
    const size = `${width}x${height}`;
    const mobile = width < 768;
    const page = await open({ width, height });
    await page.goto(base);
    const details = page.getByRole("button", { name: "Çalışma ayrıntısı" });
    if (mobile) await details.click();
    await page.getByRole("combobox", { name: "Çalışma", exact: true }).selectOption(best.id);
    if (mobile) await details.click();
    await page.getByText("Rota: Yol ağı").waitFor();
    await mapReady(page);
    if (!mobile) await queue(page, "Rotalar");
    // No manual "Görünüme sığdır": the camera fits the plan once when the data first arrives.
    await capture(page, `planlama-${size}`);

    if (mobile) {
      // Map view is the default (planlama); the list view shows the route queue.
      await page.getByRole("button", { name: "Liste", exact: true }).click();
      await queue(page, "Rotalar");
      await capture(page, `liste-${size}`);
    }

    // Run summary open (Çalışma özeti). On desktop it is a mode of the side slot (no layout shift); on the phone it sits inside the Çalışma ayrıntısı disclosure.
    const summaryToggle = page.getByRole("button", { name: "Çalışma özeti", exact: true });
    if (mobile) await details.click();
    else if ((await summaryToggle.getAttribute("aria-expanded")) !== "true") await summaryToggle.click();
    await page.getByRole(mobile ? "region" : "complementary", { name: "Çalışma özeti" }).getByText("Uygun çözüm").first().waitFor();
    await capture(page, `ozet-${size}`);
    if (mobile) await details.click();
    else await summaryToggle.click();

    // Delivery rows name their route and stop; the delivery inspector shows route chip, stop number and arrival.
    if (mobile) await page.getByRole("button", { name: "Liste", exact: true }).click();
    await queue(page, /^Teslimatlar$/);
    await page.locator(".queue-row", { hasText: /Rota \d+ · \d+\. durak/ }).first().click();
    await page.getByRole("complementary", { name: "Seçim ayrıntısı" }).getByRole("button", { name: "Rotada göster" }).waitFor();
    await capture(page, `teslimat-rota-${size}`);
    if (width === 1440) {
      await page.getByRole("button", { name: "Rotada göster" }).click();
      await page.getByRole("complementary", { name: "Rota ayrıntısı" }).locator("li[data-current]").waitFor();
      await capture(page, `rota-durak-${size}`);
      await page.getByRole("complementary", { name: "Rota ayrıntısı" }).getByRole("button", { name: "Kapat" }).click();
    } else {
      await page.getByRole("complementary", { name: "Seçim ayrıntısı" }).getByRole("button", { name: "Kapat" }).click();
    }

    // Completed route results with the route inspector open.
    await queue(page, "Rotalar");
    await page.getByRole("button", { name: /Rota 01/ }).first().click();
    await page.getByRole("heading", { name: /Rota 01 ayrıntısı/ }).waitFor();
    if (!mobile) await page.getByRole("button", { name: "Seçili rotaya sığdır" }).click();
    await capture(page, `rota-${size}`);
    if (mobile) {
      // The phone shows one detail level: choosing a stop hands over to the map view, centred on that stop.
      await page.getByRole("complementary", { name: "Rota ayrıntısı" }).locator("button[data-stop-id]").first().click();
      await page.getByRole("button", { name: "Seçili rotaya sığdır" }).click();
      await page.locator(".planning-map .map-panel").evaluate((node) => node.scrollIntoView({ block: "start" }));
      await capture(page, `harita-${size}`);
      await page.getByRole("button", { name: "Liste", exact: true }).click();
    }

    // Unassigned queue with the reason detail.
    // At 1280 and 390 the queue and the inspector share one slot, so close the route inspector first.
    const routeInspector = page.getByRole("complementary", { name: "Rota ayrıntısı" });
    if (await routeInspector.count()) await routeInspector.getByRole("button", { name: "Kapat" }).click();
    await queue(page, /^Atanamayan teslimatlar/);
    const unassigned = page.getByRole("list", { name: "Atanamayan teslimat listesi" }).getByRole("button").first();
    if (await unassigned.count()) {
      await unassigned.click();
      await page.getByRole("complementary", { name: "Seçim ayrıntısı" }).waitFor();
    }
    await capture(page, `atanamayan-${size}`);
    if (await page.getByRole("complementary", { name: "Seçim ayrıntısı" }).count()) {
      await page.getByRole("complementary", { name: "Seçim ayrıntısı" }).getByRole("button", { name: "Kapat" }).click();
    }

    // Optimization settings dialog.
    if (mobile) await page.getByRole("button", { name: "Harita", exact: true }).click();
    await page.getByRole("button", { name: "Optimizasyon ayarları" }).click();
    await page.getByRole("dialog").getByRole("heading", { name: "Optimizasyon ayarları" }).waitFor();
    await capture(page, `ayarlar-${size}`);
    await page.getByRole("dialog").getByRole("button", { name: "Vazgeç" }).click();

    // One Karşılaştır entry: algorithm comparison with the three methods, and the two-run comparison.
    if (mobile) await details.click();
    await page.getByRole("button", { name: "Karşılaştır", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("table", { name: /Yöntemlerin en son çalışmaları/ }).waitFor();
    await dialog.getByText(/Fark hesaplandı|Kıyas dışı/).first().waitFor({ timeout: 15000 });
    await capture(page, `karsilastirma-${size}`);
    if (width === 1440) {
      await dialog.getByRole("group", { name: "Karşılaştırma türü" }).getByRole("button", { name: "İki çalışma" }).click();
      await dialog.getByLabel("Temel çalışma").waitFor();
      await capture(page, `karsilastirma-iki-calisma-${size}`);
      await dialog.getByRole("group", { name: "Karşılaştırma türü" }).getByRole("button", { name: "Algoritmalar" }).click();
      await dialog.getByRole("button", { name: "Kayıtlı ölçüm" }).click();
      await dialog.getByText("Bu tablo canlı çalışma değildir.").waitFor();
      await capture(page, `kayitli-olcum-${size}`);
    }
    await dialog.getByRole("button", { name: "Kapat", exact: true }).click();

    // Table-first resource sections.
    for (const [nav, file] of [["Teslimatlar", "teslimatlar"], ["Araçlar", "araclar"], ["Depolar", "depolar"]]) {
      await section(page, nav);
      await page.getByRole("table", { name: new RegExp(nav) }).waitFor();
      await capture(page, `${file}-${size}`);
    }
    if (width === 1440) {
      await section(page, "Teslimatlar");
      await page.getByRole("button", { name: "İçe aktar", exact: true }).click();
      await capture(page, `ice-aktarma-${size}`);
      await page.keyboard.press("Escape");
    }
    await page.context().close();
  }

  // Assistant answer for an unassigned delivery (offline mock provider, recorded-source answer).
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await open({ width, height });
    await page.goto(base);
    if (width === 390) await page.getByRole("button", { name: "Çalışma ayrıntısı" }).click();
    await page.getByRole("combobox", { name: "Çalışma", exact: true }).selectOption(best.id);
    if (width === 390) {
      await page.getByRole("button", { name: "Çalışma ayrıntısı" }).click();
      await page.getByRole("button", { name: "Liste", exact: true }).click();
    }
    await queue(page, /^Atanamayan teslimatlar/);
    await page.locator(".queue-row").first().click();
    await page.getByRole("button", { name: "Asistana sor" }).click();
    await page.getByRole("button", { name: "Bu teslimat neden atanamadı?" }).click();
    await page.getByText("Kayıtlı kaynağa dayalı yanıt").waitFor();
    if (width === 390) await page.locator(".assistant-panel").evaluate((node) => node.scrollIntoView({ block: "start" }));
    await capture(page, `asistan-${width}x${height}`);
    await page.context().close();
  }

  // Route identity without colour: the same selected route under emulated deuteranopia.
  const vision = await open({ width: 1440, height: 900 });
  await vision.goto(base);
  await vision.getByRole("combobox", { name: "Çalışma", exact: true }).selectOption(best.id);
  await queue(vision, "Rotalar");
  await vision.getByRole("button", { name: /Rota 02/ }).first().click();
  await vision.getByRole("button", { name: "Seçili rotaya sığdır" }).click();
  const session = await vision.context().newCDPSession(vision);
  await session.send("Emulation.setEmulatedVisionDeficiency", { type: "deuteranopia" });
  await capture(vision, "rota-deuteranopi-1440x900");
  await vision.context().close();

  // MOCK states (page.route stubs, no backend involved).
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const empty = await open({ width, height });
    await empty.route("**/api/v1/workspace", (route) => route.fulfill({ json: { revision: 0, deliveries: [], depots: [], vehicles: [] } }));
    await empty.route("**/api/v1/runs", (route) => route.fulfill({ json: [] }));
    await empty.goto(base);
    if (width < 768) {
      await mapReady(empty);
      await capture(empty, `bos-mock-${width}x${height}`);
      await empty.getByRole("button", { name: "Liste", exact: true }).click();
      await empty.getByText("Teslimat kaydı yok").waitFor();
      await capture(empty, `bos-mock-liste-${width}x${height}`);
    } else {
      await empty.getByText("Teslimat kaydı yok").waitFor();
      await capture(empty, `bos-mock-${width}x${height}`);
    }
    await empty.context().close();

    const error = await open({ width, height });
    await error.route("**/api/v1/workspace", (route) => route.fulfill({ status: 503, json: { detail: { code: "database_unavailable" } } }));
    await error.route("**/api/v1/runs", (route) => route.fulfill({ json: [] }));
    await error.goto(base);
    await error.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor();
    await capture(error, `hata-mock-${width}x${height}`);
    await error.context().close();
  }
} finally {
  await browser.close();
  await writeFile(`${folder}/capture-log.json`, JSON.stringify(log, null, 2) + "\n");
}
console.log(`files: ${log.files.length}, problems: ${log.problems.length}`);
for (const problem of log.problems) console.log("PROBLEM", problem);

import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, request } from "./planning-api";
import { algorithmNames, type RunAlgorithm, type RunConfig, type RunObjective, type RunRecord } from "./runs-api";

const configKey = "georoute-run-config";
const supported: readonly RunAlgorithm[] = ["sequential", "nearest", "cvrp", "vrptw"];
const objectives: readonly RunObjective[] = ["distance", "duration"];

// The workspace API carries no service date. The synthetic Ankara demo plan is defined for this service day,
// so the client uses it as the default for that data until the user saves another choice.
export const DEMO_SERVICE_DATE = "2026-12-14";

const fuelValue = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

function savedConfig(): RunConfig | null {
  try {
    const config = JSON.parse(localStorage.getItem(configKey) ?? "null") as Record<string, unknown> | null;
    if (config && supported.includes(config.algorithm as RunAlgorithm) && /^\d{4}-\d{2}-\d{2}$/.test(String(config.service_date))
        && Number.isInteger(config.time_limit_seconds) && (config.time_limit_seconds as number) >= 1 && (config.time_limit_seconds as number) <= 60) {
      const ids = Array.isArray(config.vehicle_ids) && config.vehicle_ids.every((id) => typeof id === "string") && config.vehicle_ids.length > 0 ?
        [...new Set(config.vehicle_ids as string[])] : null;
      return {
        algorithm: config.algorithm as RunAlgorithm,
        service_date: String(config.service_date),
        time_limit_seconds: config.time_limit_seconds as number,
        objective: objectives.includes(config.objective as RunObjective) ? config.objective as RunObjective : "distance",
        fuel_l_per_100_km: fuelValue(config.fuel_l_per_100_km),
        fuel_price_try_per_l: fuelValue(config.fuel_price_try_per_l),
        vehicle_ids: ids,
      };
    }
  } catch {
    // Use the local planning defaults if storage is unavailable.
  }
  return null;
}

function defaultConfig(): RunConfig {
  return {
    algorithm: "vrptw",
    service_date: new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date()),
    time_limit_seconds: 5,
    objective: "distance",
    fuel_l_per_100_km: null,
    fuel_price_try_per_l: null,
    vehicle_ids: null,
  };
}

/** The request body. Explicit keys because the API rejects unknown fields. */
function requestBody(config: RunConfig, revision: number) {
  return JSON.stringify({
    revision,
    algorithm: config.algorithm,
    service_date: config.service_date,
    time_limit_seconds: config.time_limit_seconds,
    objective: config.objective ?? "distance",
    fuel_l_per_100_km: config.fuel_l_per_100_km ?? null,
    fuel_price_try_per_l: config.fuel_price_try_per_l ?? null,
    vehicle_ids: config.vehicle_ids ?? null,
  });
}

/** Rebuild a run configuration from a stored request, for "Yeniden dene". */
export function configFromRecord(record: RunRecord): RunConfig {
  const { algorithm, service_date, time_limit_seconds, objective, fuel_l_per_100_km, fuel_price_try_per_l, vehicle_ids } = record.request;
  return { algorithm, service_date, time_limit_seconds, objective: objective ?? "distance",
    fuel_l_per_100_km: fuel_l_per_100_km ?? null, fuel_price_try_per_l: fuel_price_try_per_l ?? null, vehicle_ids: vehicle_ids ?? null };
}

export interface BatchProgress {
  total: number;
  sent: number;
  current: RunAlgorithm | null;
}

// Keep unchanged records by identity so polling does not rebuild results, maps and comparisons every tick,
// and keep records the client already knows (for example a just-submitted run) until the server lists them.
function mergeRuns(previous: RunRecord[], records: RunRecord[]) {
  const known = new Map(previous.map((record) => [record.id, record]));
  const listed = new Set(records.map((record) => record.id));
  const merged = records.map((record) => {
    const old = known.get(record.id);
    return old && old.status === record.status && (old.status === "completed" || old.status === "failed") ? old : record;
  });
  const extra = previous.filter((record) => !listed.has(record.id) && (record.status === "queued" || record.status === "running"));
  return extra.length ? [...extra, ...merged] : merged;
}

// defaultServiceDate is the demo day while the plan contains synthetic data. A saved user choice always wins.
// knownVehicleIds are the ids in the loaded workspace (null while loading): saved vehicle ids outside it are
// dropped, and `droppedVehicleIds` / `selectionReset` let the UI say so.
export function usePlanningRuns(defaultServiceDate?: string, knownVehicleIds?: readonly string[] | null) {
  const [saved, setSaved] = useState(savedConfig);
  const [fallback] = useState(defaultConfig);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [waitingId, setWaitingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [batch, setBatch] = useState<BatchProgress | null>(null);
  const activeSubmission = useRef(false);
  const attempts = useRef(new Map<string, string>());
  const knownKey = knownVehicleIds ? knownVehicleIds.join("\n") : null;

  const { config, droppedVehicleIds, selectionReset } = useMemo(() => {
    const base = saved ?? (defaultServiceDate ? { ...fallback, service_date: defaultServiceDate } : fallback);
    const ids = base.vehicle_ids ?? null;
    if (!ids || knownKey === null) return { config: base, droppedVehicleIds: [] as string[], selectionReset: false };
    const known = new Set(knownKey ? knownKey.split("\n") : []);
    const kept = ids.filter((id) => known.has(id));
    return {
      config: { ...base, vehicle_ids: kept.length ? kept : null },
      droppedVehicleIds: ids.filter((id) => !known.has(id)),
      selectionReset: kept.length === 0,
    };
  }, [saved, fallback, defaultServiceDate, knownKey]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void request<RunRecord[]>("/runs", { signal: controller.signal }).then((records) => {
        if (!controller.signal.aborted) setRuns((previous) => mergeRuns(previous, records));
      }).catch(() => {});
    });
    return () => controller.abort();
  }, []);

  const hasJobs = runs.some((record) => record.status === "queued" || record.status === "running");
  useEffect(() => {
    if (!hasJobs) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const records = await request<RunRecord[]>("/runs", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setRuns((previous) => mergeRuns(previous, records));
        setError("");
        const waiting = records.find((record) => record.id === waitingId);
        if (waiting?.status === "completed") {
          setRunId(waiting.id);
          setWaitingId(null);
          setAnnouncement(`Çalışma tamamlandı: ${algorithmNames[waiting.request.algorithm]}.`);
        } else if (waiting?.status === "failed") {
          // The previous result stays selected; the failure is reported next to it.
          setFailedId(waiting.id);
          setWaitingId(null);
          setAnnouncement(`Çalışma başarısız: ${algorithmNames[waiting.request.algorithm]}.`);
        }
      } catch {
        if (!controller.signal.aborted) setError("Çalışma durumu alınamadı. Bağlantı yeniden denetleniyor.");
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void refresh(), 850);
    }
    timer = setTimeout(() => void refresh(), 500);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [hasJobs, waitingId]);

  const selected = runs.find((record) => record.id === runId) ??
    runs.find((record) => record.status === "completed") ?? runs[0] ?? null;
  const failure = runs.find((record) => record.id === failedId && record.status === "failed") ??
    (selected?.status === "failed" ? selected : null);

  function saveConfig(next: RunConfig) {
    setSaved(next);
    try { localStorage.setItem(configKey, JSON.stringify(next)); } catch { /* Keep form values in memory. */ }
  }

  function describe(failureValue: unknown) {
    return failureValue instanceof ApiError || failureValue instanceof Error ? failureValue.message : "Çalışma başlatılamadı.";
  }

  // One POST with a stable Idempotency-Key per request body: a repeated body (network retry) reuses the key,
  // a body whose POST succeeded gets a fresh key next time.
  async function post(body: string) {
    const key = attempts.current.get(body) ?? crypto.randomUUID();
    attempts.current.set(body, key);
    const record = await request<RunRecord>("/runs", { method: "POST", body, headers: { "Idempotency-Key": key } });
    attempts.current.delete(body);
    setRuns((current) => [record, ...current.filter((item) => item.id !== record.id)]);
    return record;
  }

  function track(record: RunRecord) {
    if (record.status === "queued" || record.status === "running") setWaitingId(record.id);
    else if (record.status === "failed") setFailedId(record.id);
    else setRunId(record.id);
  }

  async function submit(revision: number, override?: RunConfig) {
    if (activeSubmission.current) return;
    activeSubmission.current = true;
    setSubmitting(true);
    setError("");
    setFailedId(null);
    setAnnouncement("");
    try {
      track(await post(requestBody(override ?? config, revision)));
    } catch (failureValue) {
      setError(describe(failureValue));
    } finally {
      activeSubmission.current = false;
      setSubmitting(false);
    }
  }

  // Sends the same saved settings once per algorithm, one POST after the other (each awaited), so the
  // comparison table can be produced from the UI. The shared guard also blocks a double click.
  async function submitMany(revision: number, algorithms: readonly RunAlgorithm[]) {
    if (activeSubmission.current) return;
    activeSubmission.current = true;
    setSubmitting(true);
    setError("");
    setFailedId(null);
    setAnnouncement("");
    let sent = 0;
    try {
      for (const algorithm of algorithms) {
        setBatch({ total: algorithms.length, sent, current: algorithm });
        const record = await post(requestBody({ ...config, algorithm }, revision));
        sent += 1;
        if (sent === algorithms.length) track(record);
        else if (record.status === "failed") setFailedId(record.id);
      }
      setAnnouncement(`${sent} çalışma gönderildi.`);
    } catch (failureValue) {
      setError(`${sent}/${algorithms.length} çalışma gönderildi. ${describe(failureValue)}`);
    } finally {
      activeSubmission.current = false;
      setSubmitting(false);
      setBatch(null);
    }
  }

  return { config, saveConfig, droppedVehicleIds, selectionReset, runs, selected, setRunId, submit, submitMany, submitting, batch,
    waitingId, failure, announcement, error };
}

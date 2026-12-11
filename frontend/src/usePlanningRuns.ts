import { useEffect, useRef, useState } from "react";
import { request } from "./planning-api";
import type { RunConfig, RunRecord } from "./runs-api";

const configKey = "georoute-run-config";
const supported = ["sequential", "nearest", "cvrp", "vrptw"];

// The workspace API carries no service date. The synthetic Ankara demo plan is defined for this service day,
// so the client uses it as the default for that data until the user saves another choice.
export const DEMO_SERVICE_DATE = "2026-12-14";

function savedConfig(): RunConfig | null {
  try {
    const config = JSON.parse(localStorage.getItem(configKey) ?? "null") as RunConfig | null;
    if (config && supported.includes(config.algorithm) && /^\d{4}-\d{2}-\d{2}$/.test(config.service_date)
        && Number.isInteger(config.time_limit_seconds) && config.time_limit_seconds >= 1 && config.time_limit_seconds <= 60) return config;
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
    fuel_l_per_100_km: null,
    fuel_price_try_per_l: null,
  };
}

// defaultServiceDate is the demo day while the plan contains synthetic data. A saved user choice always wins.
export function usePlanningRuns(defaultServiceDate?: string) {
  const [saved, setSaved] = useState(savedConfig);
  const [fallback] = useState(defaultConfig);
  const config = saved ?? (defaultServiceDate ? { ...fallback, service_date: defaultServiceDate } : fallback);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [waitingId, setWaitingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const activeSubmission = useRef(false);
  const previousAttempt = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void request<RunRecord[]>("/runs", { signal: controller.signal }).then((records) => {
        if (!controller.signal.aborted) setRuns(records);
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
        setRuns(records);
        setError("");
        const waiting = records.find((record) => record.id === waitingId);
        if (waiting?.status === "completed" || waiting?.status === "failed") {
          setRunId(waiting.id);
          setWaitingId(null);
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

  function saveConfig(next: RunConfig) {
    setSaved(next);
    try { localStorage.setItem(configKey, JSON.stringify(next)); } catch { /* Keep form values in memory. */ }
  }

  async function submit(revision: number) {
    if (activeSubmission.current) return;
    activeSubmission.current = true;
    setSubmitting(true);
    setError("");
    const body = JSON.stringify({ ...config, revision });
    const key = previousAttempt.current?.body === body ? previousAttempt.current.key : crypto.randomUUID();
    previousAttempt.current = { body, key };
    try {
      const record = await request<RunRecord>("/runs", { method: "POST", body, headers: { "Idempotency-Key": key } });
      previousAttempt.current = null;
      setRuns((current) => [record, ...current.filter((item) => item.id !== record.id)]);
      if (record.status === "queued" || record.status === "running") setWaitingId(record.id);
      else setRunId(record.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Çalışma başlatılamadı.");
    } finally {
      activeSubmission.current = false;
      setSubmitting(false);
    }
  }

  return { config, saveConfig, runs, selected, setRunId, submit, submitting, waitingId, error };
}

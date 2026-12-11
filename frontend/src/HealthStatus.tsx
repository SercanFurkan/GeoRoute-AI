import { useEffect, useState } from "react";

type Health = "loading" | "connected" | "error";

const messages: Record<Health, string> = {
  loading: "API bağlantısı denetleniyor",
  connected: "API bağlantısı kuruldu",
  error: "API bağlantısı kurulamadı",
};

export function HealthStatus() {
  const [health, setHealth] = useState<Health>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const deadline = window.setTimeout(() => controller.abort(), 8_000);
    let active = true;

    async function checkHealth() {
      try {
        const response = await fetch("/api/v1/health", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Health request failed");
        const body: unknown = await response.json();
        const healthy = typeof body === "object" && body !== null &&
          "status" in body && body.status === "ok";
        if (active) setHealth(healthy ? "connected" : "error");
      } catch {
        if (active) setHealth("error");
      } finally {
        window.clearTimeout(deadline);
      }
    }

    queueMicrotask(() => {
      if (active) void checkHealth();
    });
    return () => {
      active = false;
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [attempt]);

  function retry() {
    if (health === "loading") return;
    setHealth("loading");
    setAttempt(attempt + 1);
  }

  return (
    <section className="sidebar-section" aria-labelledby="health-title">
      <h2 id="health-title">API bağlantısı</h2>
      <div className="health-status" data-health={health} role="status" aria-atomic="true">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
          {health === "loading" && <path d="M8 4.75v3.5h2" stroke="currentColor" strokeWidth="1.5" />}
          {health === "connected" && <path d="m5 8 2 2 4-4" stroke="currentColor" strokeWidth="1.5" />}
          {health === "error" && <path d="M8 4.5v4.25M8 10v1.5" stroke="currentColor" strokeWidth="1.5" />}
        </svg>
        <span>{messages[health]}</span>
      </div>
      {(health === "error" || attempt > 0) && (
        <button className="text-button" type="button" onClick={retry} aria-disabled={health === "loading"}>
          {health === "connected" ? "Yeniden denetle" : "Yeniden dene"}
        </button>
      )}
    </section>
  );
}

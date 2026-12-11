import { request } from "./planning-api";

export interface AssistantContext {
  run_id: string;
  delivery_id?: string | null;
  vehicle_id?: string | null;
}

export interface AssistantSource {
  kind: "run" | "delivery" | "route";
  id: string;
  label: string;
}

export interface AssistantAnswer {
  status: "answered" | "insufficient_source";
  answer: string;
  provider: "offline_mock";
  context: {
    run_id: string;
    run_revision: number;
    current_revision: number;
    stale: boolean;
    delivery_id: string | null;
    vehicle_id: string | null;
  };
  tool_calls: { name: string; ok: boolean }[];
  sources: AssistantSource[];
}

export const providerNames: Record<AssistantAnswer["provider"], string> = {
  offline_mock: "Çevrimdışı örnek sağlayıcı",
};

export function askAssistant(question: string, context: AssistantContext, signal?: AbortSignal) {
  const body: AssistantContext = { run_id: context.run_id };
  if (context.delivery_id) body.delivery_id = context.delivery_id;
  if (context.vehicle_id) body.vehicle_id = context.vehicle_id;
  return request<AssistantAnswer>("/assistant/ask", {
    method: "POST", body: JSON.stringify({ question, context: body }), signal,
  });
}

export function sameContext(a: AssistantContext, b: AssistantContext) {
  return a.run_id === b.run_id && (a.delivery_id ?? null) === (b.delivery_id ?? null) &&
    (a.vehicle_id ?? null) === (b.vehicle_id ?? null);
}

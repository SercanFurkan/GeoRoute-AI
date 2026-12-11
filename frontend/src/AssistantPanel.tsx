import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { askAssistant, providerNames, sameContext, type AssistantAnswer, type AssistantContext, type AssistantSource } from "./assistant-api";
import "./assistant.css";

const toolNames: Record<string, string> = {
  get_run_summary: "çalışma özeti",
  get_delivery_exception: "teslimat kaydı",
  get_route_timeline: "rota zaman çizelgesi",
};

/**
 * Contextual, user-invoked assistant. The context is pinned when the panel opens;
 * a later selection change is shown and only applied through "Bağlamı güncelle".
 * The assistant never edits the plan: sources only navigate to existing records.
 */
export function AssistantPanel({ context, contextLabel, suggestions, onShowSource, close }: {
  context: AssistantContext;
  contextLabel: string;
  suggestions: string[];
  onShowSource: (source: AssistantSource) => void;
  close: () => void;
}) {
  const [pinned, setPinned] = useState(context);
  const [pinnedLabel, setPinnedLabel] = useState(contextLabel);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{ data: AssistantAnswer; question: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const inputId = useId();
  const contextChanged = !sameContext(pinned, context);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => () => controller.current?.abort(), []);

  async function ask(text: string) {
    const value = text.trim();
    if (!value || busy) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setBusy(true);
    setError(null);
    setLastQuestion(value);
    try {
      setAnswer({ data: await askAssistant(value, pinned, current.signal), question: value });
    } catch (failure) {
      if (current.signal.aborted) return;
      // Keep the previous answer visible; the plan view is untouched.
      setError(failure instanceof Error ? failure.message : "Asistan yanıt üretemedi.");
    } finally {
      if (controller.current === current) setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  function refreshContext() {
    controller.current?.abort();
    setPinned(context);
    setPinnedLabel(contextLabel);
    setAnswer(null);
    setError(null);
    setBusy(false);
    // The refresh button unmounts; keep focus inside the panel.
    heading.current?.focus();
  }

  return (
    <section className="assistant-panel" id="assistant-panel" aria-labelledby={titleId}>
      <header className="assistant-heading">
        <h3 id={titleId} ref={heading} tabIndex={-1}>Asistan</h3>
        <button className="small-action" type="button" onClick={close}>Asistanı kapat</button>
      </header>
      <p className="assistant-scope"><span>Kapsam</span> {pinnedLabel}</p>
      {/* Live regions are mounted from the start; only their text changes. */}
      <div className="assistant-notice" data-active={contextChanged}>
        <p role="status" className="assistant-live">{contextChanged ?
          <><strong>Bağlam güncel değil.</strong> Seçim değişti, yanıtlar hâlâ önceki kayda ait.</> : null}</p>
        {contextChanged && <button className="small-action" type="button" onClick={refreshContext}>Bağlamı güncelle</button>}
      </div>
      <p className="assistant-hint">
        {providerNames.offline_mock}: soruyu yorumlamaz, sabitlenen kaydın kayıtlı verisini salt okunur araçlarla özetler.
        Plan değiştirilmez.
      </p>
      {suggestions.length > 0 && <div className="assistant-suggestions" aria-label="Önerilen sorular" role="group">
        {suggestions.map((text) => <button key={text} className="small-action" type="button" disabled={busy}
          onClick={() => { setQuestion(text); void ask(text); }}>{text}</button>)}
      </div>}
      <form className="assistant-form" onSubmit={submit}>
        <label htmlFor={inputId}>Soru</label>
        <div>
          <input id={inputId} type="text" maxLength={500} value={question} autoComplete="off"
            onChange={(event) => setQuestion(event.target.value)} />
          <button className="secondary-action" type="submit" disabled={busy || !question.trim()}>Sor</button>
        </div>
      </form>
      <p role="status" aria-live="polite" className={busy ? "assistant-hint" : "sr-only"}>
        {busy ? "Yanıt hazırlanıyor…" : answer && !error ? "Yanıt hazır." : ""}
      </p>
      <div className="assistant-error" data-active={Boolean(error)}>
        <p role="alert" className="assistant-live">{error}</p>
        {error && lastQuestion && <button className="small-action" type="button" onClick={() => void ask(lastQuestion)}>Tekrar iste</button>}
      </div>
      {answer && <article className="assistant-answer" aria-label="Asistan yanıtı">
        <p className="assistant-status">
          {answer.data.status === "answered" ? "Kayıtlı kaynağa dayalı yanıt" : "Kaynak yetersiz"}
          {" · "}{providerNames[answer.data.provider]}
        </p>
        <p className="assistant-question"><span>Soru</span> {answer.question}</p>
        <p>{answer.data.answer}</p>
        {answer.data.context.stale && <p className="assistant-stale">
          Plan bu çalışmadan sonra değişti (revizyon {answer.data.context.run_revision} → {answer.data.context.current_revision}).
          Yanıt çalışmanın kayıtlı sonucuna dayanır.
        </p>}
        {answer.data.tool_calls.length > 0 && <p className="assistant-tools">
          <span>Okunan kayıt</span> {answer.data.tool_calls.map((call) =>
            `${toolNames[call.name] ?? call.name}${call.ok ? "" : " (başarısız)"}`).join(", ")}
        </p>}
        {answer.data.sources.length > 0 && <>
          <h4>Kaynaklar</h4>
          <ul className="assistant-sources">
            {answer.data.sources.map((source) => <li key={`${source.kind}-${source.id}`}>
              <span>{source.label}</span>
              {source.kind !== "run" && <button className="small-action" type="button"
                onClick={() => onShowSource(source)}>Kayıtta göster</button>}
            </li>)}
          </ul>
        </>}
      </article>}
    </section>
  );
}

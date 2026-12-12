import { useState, type ComponentProps } from "react";
import { AlgorithmComparison } from "./AlgorithmComparison";
import { RunDialog } from "./RunDialog";
import { RunPairComparison } from "./RunPanels";

type Tab = "algorithms" | "pair";

/**
 * Single "Karşılaştır" entry point. "Algoritmalar" compares the newest run of each method for the plan revision
 * and service day; "İki çalışma" compares the displayed run with a chosen baseline. Both tabs stay mounted
 * (the inactive one is hidden) so their requests, choices and live regions survive a tab change.
 */
export function CompareDialog({ algorithms, pair, close }: {
  algorithms: ComponentProps<typeof AlgorithmComparison>;
  pair: ComponentProps<typeof RunPairComparison>;
  close: () => void;
}) {
  const [tab, setTab] = useState<Tab>("algorithms");
  return (
    <RunDialog title="Karşılaştır" size="xl" close={close}>
      <div className="planning-dialog__content run-compare-hub">
        <div className="run-compare-tabs" role="group" aria-label="Karşılaştırma türü">
          <button type="button" aria-pressed={tab === "algorithms"} onClick={() => setTab("algorithms")}>Algoritmalar</button>
          <button type="button" aria-pressed={tab === "pair"} onClick={() => setTab("pair")}>İki çalışma</button>
        </div>
        <div hidden={tab !== "algorithms"}><AlgorithmComparison {...algorithms} /></div>
        <div hidden={tab !== "pair"}><RunPairComparison {...pair} /></div>
      </div>
      <footer className="planning-dialog__footer">
        <button type="button" onClick={close}>Kapat</button>
      </footer>
    </RunDialog>
  );
}

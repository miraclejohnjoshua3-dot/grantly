/** Tap-to-open plain-language explainer ("What is SOL?") for people new to crypto. Native <details>: no JS state, keyboard and screen-reader friendly. */
import { EXPLAIN, type ExplainKey } from "../lib/explainers";

export function Explain({ k, className = "" }: { k: ExplainKey; className?: string }) {
  const e = EXPLAIN[k];
  return (
    <details className={`explain ${className}`}>
      <summary><span className="explain-q" aria-hidden="true">?</span>{e.q}</summary>
      <p className="explain-a">{e.a}</p>
    </details>
  );
}

/** A row of explainers. */
export function Explainers({ keys }: { keys: ExplainKey[] }) {
  return (
    <div className="explainers">
      {keys.map((k) => <Explain key={k} k={k} />)}
    </div>
  );
}

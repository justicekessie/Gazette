import type { CheckFlag } from "@/lib/domain";
import { Icon } from "./Icon";

export function Flags({ flags, engine, model }: { flags: CheckFlag[]; engine?: string | null; model?: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {flags.map((f, i) => (
        <div key={i} className={`flag ${f.level}`}>
          <Icon name={f.level === "ok" ? "check" : f.level === "warning" ? "info" : "alert"} />
          <div>
            <b>{f.title}</b>
            {f.explanation}
            {f.sources.length > 0 && <div style={{ fontSize: 11.5, opacity: 0.8, marginTop: 3 }}>Sources: {f.sources.join(" · ")}</div>}
          </div>
        </div>
      ))}
      {engine && (
        <div className="engine-note">
          {engine === "claude" ? `Reviewed by Claude (${model}). AI suggests; people decide.` : "Rule-based checks of references, drafting style and conflicts. People decide."}
        </div>
      )}
    </div>
  );
}

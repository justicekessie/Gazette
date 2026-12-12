"use client";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";

const KEY = "gazette-density";

export function DensitySwitch() {
  const [d, setD] = useState<"compact" | "comfortable">("compact");
  useEffect(() => {
    try { if (localStorage.getItem(KEY) === "comfortable") setD("comfortable"); } catch {}
  }, []);
  useEffect(() => {
    document.body.classList.toggle("comfortable", d === "comfortable");
    try { localStorage.setItem(KEY, d); } catch {}
  }, [d]);
  return (
    <div className="density-wrap" style={{ position: "relative" }}>
      <div className="density" role="radiogroup" aria-label="Text density">
        {(["compact", "comfortable"] as const).map((k) => (
          <button key={k} role="radio" aria-checked={d === k} aria-label={k === "compact" ? "Compact" : "Comfortable"} className={d === k ? "on" : ""} onClick={() => setD(k)}>
            <Icon name={k === "compact" ? "dense" : "roomy"} size={15} />
          </button>
        ))}
      </div>
      <span className="density-hint">{d === "compact" ? "Compact — more on screen" : "Comfortable — larger, roomier"}</span>
    </div>
  );
}

/** Applies the saved density before first paint to avoid a flash. */
export const densityScript = `try{if(localStorage.getItem("${KEY}")==="comfortable")document.body.classList.add("comfortable")}catch(e){}`;

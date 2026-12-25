/** Small, abstract pictures of the legislative record. Server-safe: no hooks. */
import Link from "next/link";
import type { FingerprintBar } from "@/lib/fingerprint";
import { STATUS_LABEL } from "@/lib/fingerprint";

/** With many clauses, label the first, the last and every fifth, so labels never crowd or overflow. */
function axisLabel(i: number, n: number) {
  if (n <= 12) return true;
  return i === 0 || i === n - 1 || ((i + 1) % 5 === 0 && n - 1 - i >= 2);
}

/** One bar per clause: height = people taking part, colour = status. */
export function Fingerprint({ bars, height = 40, counts = false, axis = false, href, className = "" }: {
  bars: FingerprintBar[]; height?: number; counts?: boolean; axis?: boolean; href?: (key: string) => string; className?: string;
}) {
  if (!bars.length) return null;
  const max = Math.max(1, ...bars.map((b) => b.n));
  const summary = `Clause fingerprint: ${bars.length} clauses. ` + bars.filter((b) => b.status !== "settled").map((b) => `clause ${b.num} ${STATUS_LABEL[b.status].toLowerCase()}`).join(", ");
  return (
    <div className={`fp ${className}`} role="img" aria-label={summary} style={{ ["--fp-h" as string]: `${height}px` }}>
      <div className="fp-bars">
        {bars.map((b) => {
          const h = Math.max(3, Math.round((b.n / max) * height));
          const bar = <i className={`fp-${b.status}`} style={{ height: h }} />;
          const tip = `Clause ${b.num} · ${b.heading} · ${b.n} taking part · ${STATUS_LABEL[b.status]}`;
          return (
            <span key={b.key} className="fp-col" title={tip}>
              {counts && <small>{b.n}</small>}
              {href ? <Link href={href(b.key)} tabIndex={-1} aria-hidden>{bar}</Link> : bar}
            </span>
          );
        })}
      </div>
      {axis && <div className="fp-axis" aria-hidden>{bars.map((b, i) => <span key={b.key}>{axisLabel(i, bars.length) ? `s.${b.num}` : ""}</span>)}</div>}
    </div>
  );
}

export function FingerprintLegend() {
  return (
    <div className="fp-legend">
      <b>Clause fingerprint.</b> Height: people taking part. Colour: where each clause stands.
      <span><i className="fp-settled" />Settled</span><span><i className="fp-debated" />Debated</span>
      <span><i className="fp-amended" />Amended</span><span><i className="fp-conflict" />May conflict</span>
    </div>
  );
}

/** Stages on one line, with the current one marked. */
export function StageRail({ stages, current, labels = true, compact = false }: { stages: readonly string[]; current: number; labels?: boolean; compact?: boolean }) {
  return (
    <div className={`rail ${compact ? "compact" : ""}`} aria-label={`Stage ${current + 1} of ${stages.length}: ${stages[current] ?? ""}`}>
      <div className="rail-line">
        {stages.map((s, i) => <span key={s} className={i < current ? "done" : i === current ? "now" : ""} title={s} />)}
      </div>
      {labels && <div className="rail-labels" aria-hidden>{stages.map((s, i) => <span key={s} className={i === current ? "now" : ""}>{s}</span>)}</div>}
    </div>
  );
}

/** A thin bar showing how much of a window has gone. */
export function Meter({ pct, tone = "ink", label }: { pct: number; tone?: "ink" | "green" | "gold" | "red"; label?: string }) {
  return <span className={`meter ${tone}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></span>;
}

/** Bars over time, e.g. reports per hour. */
export function Spark({ values, height = 36, highlight }: { values: number[]; height?: number; highlight?: (v: number, i: number) => boolean }) {
  const max = Math.max(1, ...values);
  return (
    <div className="spark" style={{ height }} aria-hidden>
      {values.map((v, i) => <i key={i} className={highlight?.(v, i) ? "hot" : ""} style={{ height: Math.max(2, Math.round((v / max) * height)) }} />)}
    </div>
  );
}

/** A stacked bar of shares, e.g. support / oppose / unsure. */
export function Split({ parts }: { parts: { n: number; tone: "green" | "gold" | "red" | "grey" | "ink"; label: string }[] }) {
  const total = parts.reduce((s, p) => s + p.n, 0) || 1;
  return (
    <div className="split" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.n / total) * 100)}%`).join(", ")}>
      {parts.map((p) => p.n > 0 && <i key={p.label} className={p.tone} style={{ width: `${(p.n / total) * 100}%` }} />)}
    </div>
  );
}

/** Ghana's 16 regions on a rough geographic grid (north at the top). */
const REGION_GRID: Record<string, [number, number, string]> = {
  "Upper West": [1, 1, "Upper W."], "Upper East": [1, 4, "Upper E."],
  "Savannah": [2, 1, "Savannah"], "Northern": [2, 2, "Northern"], "North East": [2, 4, "North E."],
  "Bono": [3, 1, "Bono"], "Bono East": [3, 2, "Bono E."], "Oti": [3, 4, "Oti"],
  "Western North": [4, 1, "W. North"], "Ahafo": [4, 2, "Ahafo"], "Ashanti": [4, 3, "Ashanti"], "Eastern": [4, 4, "Eastern"], "Volta": [4, 5, "Volta"],
  "Western": [5, 1, "Western"], "Central": [5, 2, "Central"], "Greater Accra": [5, 4, "Gt. Accra"],
};

export function RegionTiles({ values, unit = "" }: { values: Record<string, number>; unit?: string }) {
  // Shade by rank, so one very large region does not wash out the rest.
  const sorted = Object.keys(REGION_GRID).map((r) => values[r] ?? 0).sort((a, b) => a - b);
  const rank = (v: number) => sorted.filter((x) => x < v).length / Math.max(1, sorted.length - 1);
  return (
    <div className="regions" role="table" aria-label="Participation by region">
      {Object.entries(REGION_GRID).map(([name, [row, col, short]]) => {
        const v = values[name] ?? 0, t = rank(v);
        const tone = v === 0 ? 0 : t >= 0.8 ? 4 : t >= 0.55 ? 3 : t >= 0.3 ? 2 : 1;
        return (
          <div key={name} role="row" className={`region r${tone}`} style={{ gridRow: row, gridColumn: col }} title={`${name}: ${v}${unit}`}>
            <span role="cell">{short}</span><b role="cell">{v}</b>
          </div>
        );
      })}
    </div>
  );
}

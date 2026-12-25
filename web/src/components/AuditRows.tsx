import Link from "next/link";
import { CATEGORY_LABEL, OUTCOME_LABEL, publicName, stageLabel } from "@/lib/domain";
import { ACTION_LABEL } from "@/lib/services/audit";

export type AuditRow = {
  seq: number;
  action: string;
  target: string;
  hash: string;
  createdAt: Date;
  actor: Parameters<typeof publicName>[0] | null;
  bill?: { slug: string; title: string } | null;
  data: Record<string, unknown>;
};

const KEY_LABEL: Record<string, string> = { as: "Recorded as", sitting: "Committee sitting", from: "From", to: "To", occurredAt: "Date", reference: "Reference", notice: "Gazette notice", version: "Version", label: "Label", outcome: "Outcome", opens: "Input opens", closes: "Input closes", clauses: "Clauses", changed: "Changed", added: "Added", removed: "Removed", status: "Status", clause: "Clause", count: "Count" };

function details(data: Record<string, unknown>) {
  return Object.entries(data)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => [KEY_LABEL[k] ?? k.charAt(0).toUpperCase() + k.slice(1), (k === "from" || k === "to") && typeof v === "string" ? stageLabel(v) : k === "outcome" && typeof v === "string" ? OUTCOME_LABEL[v] ?? v : k === "category" && typeof v === "string" ? CATEGORY_LABEL[v] ?? v : typeof v === "boolean" ? (v ? "Yes" : "No") : (k === "status" || k === "as") && typeof v === "string" ? (v.charAt(0).toUpperCase() + v.slice(1)).replace(/_/g, " ") : typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? v.slice(0, 10) : Array.isArray(v) ? `${v.length} items` : String(v)] as const);
}
const fmtDay = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" });
const fmtClock = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

/** One log for the public record and the admin audit page, grouped by day. Times are Ghana time (GMT). */
export function AuditRows({ rows, showTarget }: { rows: AuditRow[]; showTarget?: boolean }) {
  if (!rows.length) return <p className="rec-empty">Nothing recorded yet.</p>;
  const days: { day: string; rows: AuditRow[] }[] = [];
  for (const r of rows) {
    const day = fmtDay(r.createdAt);
    if (days.at(-1)?.day === day) days.at(-1)!.rows.push(r); else days.push({ day, rows: [r] });
  }
  return (
    <div className="log">
      {days.map((d) => (
        <section key={d.day} className="log-day">
          <h3 className="eyebrow">{d.day}</h3>
          <ol>
            {d.rows.map((r) => (
              <li key={r.seq} className="log-row">
                <span className="log-seq" title="Entry number">#{r.seq}</span>
                <time className="log-time" dateTime={r.createdAt.toISOString()}>{fmtClock(r.createdAt)}</time>
                <div className="log-main">
                  <p className="log-action">{ACTION_LABEL[r.action] ?? r.action}{r.bill && <> · <Link href={`/bills/${r.bill.slug}`}>{r.bill.title}</Link></>}</p>
                  <p className="log-by">{r.actor ? publicName(r.actor) : "System"}</p>
                  {details(r.data).length > 0 && <dl className="log-details">{details(r.data).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
                  {showTarget && <p className="log-target">{r.action} · {r.target}</p>}
                </div>
                <code className="log-hash" title={r.hash}>{r.hash.slice(0, 10)}…</code>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

import Link from "next/link";
import { publicName, stageLabel } from "@/lib/domain";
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

const fmtTime = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

function describe(data: Record<string, unknown>) {
  return Object.entries(data)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => (k === "from" || k === "to") && typeof v === "string" ? `${k}: ${stageLabel(v)}` : `${k}: ${typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? v.slice(0, 10) : Array.isArray(v) ? `${v.length} items` : String(v)}`)
    .join(" · ");
}

/** One table for the public record and the admin log. Times are Ghana time (GMT). */
export function AuditRows({ rows, showTarget }: { rows: AuditRow[]; showTarget?: boolean }) {
  if (!rows.length) return <p className="faint">Nothing recorded yet.</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <style>{`.audit-table th,.audit-table td{padding:6px 10px 6px 0}`}</style>
      <table className="audit-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: "left" }}>
            <th scope="col">#</th><th scope="col">When (GMT)</th><th scope="col">Action</th><th scope="col">By</th><th scope="col">Details</th><th scope="col">Hash</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.seq} style={{ borderTop: "1px solid var(--line, #e5e7eb)", verticalAlign: "top" }}>
              <td className="faint">{r.seq}</td>
              <td style={{ whiteSpace: "nowrap" }}>{fmtTime(r.createdAt)}</td>
              <td><b>{ACTION_LABEL[r.action] ?? r.action}</b>
                {r.bill && <div><Link href={`/bills/${r.bill.slug}`}>{r.bill.title}</Link></div>}
                {showTarget && <div className="faint" style={{ fontFamily: "ui-monospace,Menlo,monospace", fontSize: 11 }}>{r.action} · {r.target}</div>}</td>
              <td>{r.actor ? publicName(r.actor) : "System"}</td>
              <td className="muted">{describe(r.data)}</td>
              <td><code title={r.hash} style={{ fontSize: 11 }}>{r.hash.slice(0, 10)}…</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

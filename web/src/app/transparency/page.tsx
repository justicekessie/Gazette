import Link from "next/link";
import type { Metadata } from "next";
import { CATEGORY_LABEL } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { monthStart, transparencyReport } from "@/lib/services/moderation";

export const metadata: Metadata = { title: "Moderation transparency report" };
export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

function Bars({ data }: { data: Record<string, number> }) {
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (!rows.length) return <p className="faint" style={{ fontSize: 12.5 }}>None this month.</p>;
  return <>{rows.map(([c, n]) => (
    <div className="tr-bar" key={c}><span>{CATEGORY_LABEL[c] ?? c}</span><i style={{ width: `${(n / max) * 100}%` }} /><b>{fmtNum(n)}</b></div>
  ))}</>;
}

/** Public, monthly and anonymous: what moderation did, and why. */
export default async function Transparency({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const r = await transparencyReport(month);
  const start = monthStart(r.month);
  const prev = key(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1)));
  const nextD = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const next = nextD <= new Date() ? key(nextD) : null;
  const tile = (n: number | string, label: string) => <div className="card"><b>{typeof n === "number" ? fmtNum(n) : n}</b><span>{label}</span></div>;
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>MODERATION TRANSPARENCY REPORT</div>
      <div className="row"><h1 style={{ margin: "4px 0" }}>{MONTHS[start.getUTCMonth()]} {start.getUTCFullYear()}</h1><span className="spacer" />
        <Link className="btn sm" href={`/transparency?month=${prev}`}>← {prev}</Link>
        {next && <Link className="btn sm" href={`/transparency?month=${next}`}>{next} →</Link>}</div>
      <p className="muted">Every proposal is screened automatically. Anything flagged is held for a person to review; nothing is removed by a machine. People can also report proposals. Moderators publish, send back to the author to fix, or remove with a reason, and every removal can be appealed once to a different moderator. This report counts those decisions. It names no authors and no moderators.</p>
      <div className="tr-grid">
        {tile(r.submitted, "proposals submitted")}
        {tile(r.held, "held by automatic screening")}
        {tile(r.reports, "reports from the public")}
        {tile(r.published, "published or kept up after review")}
        {tile(r.returned, "sent back to the author to fix")}
        {tile(r.resubmitted, "fixed and resubmitted by authors")}
        {tile(r.removed, "removed")}
        {tile(r.escalated, "escalated to an admin")}
        {tile(r.medianHoursToDecision === null ? "—" : r.medianHoursToDecision < 1 ? "Under 1h" : `${r.medianHoursToDecision}h`, "median time to a decision")}
      </div>
      <div className="card" style={{ padding: 16, marginBottom: 12 }}><h3 style={{ marginTop: 0 }}>Why proposals were removed</h3><Bars data={r.removedByCategory} /></div>
      <div className="card" style={{ padding: 16, marginBottom: 12 }}><h3 style={{ marginTop: 0 }}>Why proposals were sent back</h3><Bars data={r.returnedByCategory} /></div>
      <div className="card" style={{ padding: 16, marginBottom: 12 }}><h3 style={{ marginTop: 0 }}>What people reported</h3><Bars data={r.reportsByCategory} /></div>
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Appeals</h3>
        <p style={{ margin: 0 }}>{fmtNum(r.appealsFiled)} appeal{r.appealsFiled === 1 ? "" : "s"} filed. Of those decided this month, {fmtNum(r.overturned)} restored the proposal and {fmtNum(r.upheld)} kept the removal.</p>
      </div>
    </div>
  );
}

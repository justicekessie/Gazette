import Link from "next/link";
import type { Metadata } from "next";
import { CATEGORY_LABEL } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { monthStart, transparencyReport } from "@/lib/services/moderation";
import { Split } from "@/components/viz";

export const metadata: Metadata = { title: "Moderation transparency report" };
export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const label = (k: string) => { const [y, m] = k.split("-").map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${y}`; };

function Reasons({ title, data, empty }: { title: string; data: Record<string, number>; empty: string }) {
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <section className="tr-reasons">
      <h3 className="eyebrow">{title}</h3>
      {rows.length ? <div className="themes">{rows.map(([c, n]) => (
        <div key={c} className="theme-row"><span>{CATEGORY_LABEL[c] ?? c}</span><b>{fmtNum(n)}</b><i><u style={{ width: `${(n / max) * 100}%` }} /></i></div>
      ))}</div> : <p className="panel-sub">{empty}</p>}
    </section>
  );
}

/** Public, monthly and anonymous: what moderation did, and why. */
export default async function Transparency({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const r = await transparencyReport(month);
  const start = monthStart(r.month);
  const prev = key(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1)));
  const nextD = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const next = nextD <= new Date() ? key(nextD) : null;
  const decided = r.published + r.returned + r.removed;
  const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");
  const median = r.medianHoursToDecision === null ? "—" : r.medianHoursToDecision < 1 ? "Under 1 h" : `${r.medianHoursToDecision} h`;
  const appealsDecided = r.overturned + r.upheld;
  return (
    <div className="howto transparency">
      <header className="ideas-head">
        <div>
          <div className="kicker">Moderation transparency report</div>
          <h1>{MONTHS[start.getUTCMonth()]} {start.getUTCFullYear()}</h1>
          <p className="dek">What moderation did this month, and why. It counts decisions; it names no authors and no moderators.</p>
          <nav className="tr-months" aria-label="Month">
            <Link className="chip" href={`/transparency?month=${prev}`}>← {label(prev)}</Link>
            {next && <Link className="chip" href={`/transparency?month=${next}`}>{label(next)} →</Link>}
          </nav>
        </div>
        <dl className="figures">
          <div><dt>proposals submitted</dt><dd>{fmtNum(r.submitted)}</dd></div>
          <div className="red"><dt>removed · {pct(r.removed, r.submitted)} of all</dt><dd>{fmtNum(r.removed)}</dd></div>
          <div><dt>median time to a decision</dt><dd>{median}</dd></div>
        </dl>
      </header>

      <div className="tr-grid2">
        <div>
          <section className="rec-sec">
            <div className="np-head"><h2>What happened to proposals</h2><span>{fmtNum(decided)} decided by a person this month</span></div>
            <ol className="tr-flow">
              <li><b>{fmtNum(r.submitted)}</b><span>submitted</span></li>
              <li><b>{fmtNum(r.held)}</b><span>held by automatic screening for a person to check</span></li>
              <li><b>{fmtNum(r.reports)}</b><span>reports from the public</span></li>
              <li><b>{fmtNum(r.escalated)}</b><span>escalated to an administrator</span></li>
            </ol>
            {decided > 0 ? (
              <div className="tr-outcome">
                <Split parts={[{ n: r.published, tone: "green", label: "Published or kept up" }, { n: r.returned, tone: "gold", label: "Sent back to fix" }, { n: r.removed, tone: "red", label: "Removed" }]} />
                <div className="tr-key">
                  <div><i className="green" /><b>{fmtNum(r.published)}</b> published or kept up after review <span>{pct(r.published, decided)}</span></div>
                  <div><i className="gold" /><b>{fmtNum(r.returned)}</b> sent back to the author to fix <span>{pct(r.returned, decided)}</span>{r.resubmitted > 0 && <em> · {fmtNum(r.resubmitted)} fixed and resubmitted</em>}</div>
                  <div><i className="red" /><b>{fmtNum(r.removed)}</b> removed, with a reason <span>{pct(r.removed, decided)}</span></div>
                </div>
              </div>
            ) : <p className="rec-empty">No moderation decisions were made this month.</p>}
          </section>

          <section className="rec-sec tr-three">
            <Reasons title="Why proposals were removed" data={r.removedByCategory} empty="Nothing was removed." />
            <Reasons title="Why proposals were sent back" data={r.returnedByCategory} empty="Nothing was sent back." />
            <Reasons title="What people reported" data={r.reportsByCategory} empty="No reports." />
          </section>

          <section className="rec-sec">
            <div className="np-head"><h2>Appeals</h2><span>Decided by a different moderator</span></div>
            <p className="tr-appeal"><b>{fmtNum(r.appealsFiled)}</b> appeal{r.appealsFiled === 1 ? " was" : "s were"} filed this month.{appealsDecided > 0 ? <> Of the {fmtNum(appealsDecided)} decided, <b>{fmtNum(r.overturned)}</b> restored the proposal and <b>{fmtNum(r.upheld)}</b> kept the removal.</> : " None was decided yet."}</p>
            {appealsDecided > 0 && <Split parts={[{ n: r.overturned, tone: "green", label: "Restored" }, { n: r.upheld, tone: "red", label: "Removal kept" }]} />}
          </section>

          <section className="rec-sec">
            <div className="np-head"><h2>Requests from authorities</h2><span>Courts, police and other bodies asking us to remove content</span></div>
            <p className="tr-appeal">{r.takedowns.received ? <><b>{fmtNum(r.takedowns.received)}</b> request{r.takedowns.received === 1 ? " was" : "s were"} received this month. We complied with <b>{fmtNum(r.takedowns.complied)}</b>, complied in part with <b>{fmtNum(r.takedowns.partly)}</b> and refused <b>{fmtNum(r.takedowns.refused)}</b>{r.takedowns.pending ? <>; <b>{fmtNum(r.takedowns.pending)}</b> {r.takedowns.pending === 1 ? "is" : "are"} still being considered</> : null}.</> : "No authority asked us to remove anything this month."}</p>
          </section>
        </div>

        <aside className="rec-side">
          <section className="panel dark">
            <h2 className="eyebrow">The rules moderators work by</h2>
            <p style={{ fontSize: 12.5, margin: "-4px 0 8px" }}><Link href="/rules" style={{ color: "inherit", textDecoration: "underline" }}>Read the full rules and every edition</Link></p>
            <ul className="tr-rules">
              <li>Nothing is removed by a machine. Screening only holds a proposal for a person to check.</li>
              <li>Nobody edits what you wrote. A proposal is published, sent back to fix, or removed.</li>
              <li>Every removal has a reason, and can be appealed once to a different moderator.</li>
              <li>Strong criticism of a bill or of officials is legitimate and stays up.</li>
            </ul>
          </section>
          <section className="panel">
            <h2 className="eyebrow">Read more</h2>
            <div className="kv">
              <div><Link href="/record">Official record of actions on bills</Link></div>
              <div><Link href="/how">How Ghazette works</Link></div>
              <div><Link href="/privacy">Privacy notice</Link></div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

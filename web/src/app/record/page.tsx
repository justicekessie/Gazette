import Link from "next/link";
import type { Metadata } from "next";
import { AuditRows } from "@/components/AuditRows";
import { chainHead, publicData, publicRecord, verifyAuditChain } from "@/lib/services/audit";
import { anchors } from "@/lib/services/governance";
import { db } from "@/lib/db";
import { AutoSelect } from "../compare/AutoSelect";

export const metadata: Metadata = { title: "Official record" };
export const dynamic = "force-dynamic";

/**
 * Public record of official actions on bills: intake, stages, input windows, versions, committee amendment
 * decisions and gazettement steps. Drawn from the tamper-evident audit log.
 */
export default async function RecordPage({ searchParams }: { searchParams: Promise<{ bill?: string; before?: string; verify?: string }> }) {
  const sp = await searchParams;
  const before = sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;
  const [rows, head, check, bills, dayAnchors] = await Promise.all([
    publicRecord({ billSlug: sp.bill, before, take: 50 }),
    chainHead(),
    sp.verify ? verifyAuditChain() : Promise.resolve(null),
    db.bill.findMany({ where: { OR: [{ track: "gazetted" }, { visibility: "public" }] }, orderBy: { title: "asc" }, select: { slug: true, title: true } }),
    anchors(7),
  ]);
  const last = rows.at(-1);
  const q = (extra: Record<string, string>) => "?" + new URLSearchParams({ ...(sp.bill ? { bill: sp.bill } : {}), ...extra }).toString();
  const billTitle = bills.find((b) => b.slug === sp.bill)?.title;
  return (
    <div className="howto record">
      <header className="ideas-head">
        <div>
          <div className="kicker">Official record</div>
          <h1>{billTitle ? <>Official actions on the {billTitle}</> : "Every official action on every bill"}</h1>
          <p className="dek">Each step the Office of the Clerk, the Speaker and committees take on a bill is written to a log that cannot be edited. For the story of one bill in plain language, see the <Link href={sp.bill ? `/insights?bill=${sp.bill}` : "/insights"}>Parliamentary record</Link>.</p>
        </div>
        {head && <dl className="figures"><div><dt>entries in the whole log, public and internal</dt><dd>{head.seq.toLocaleString("en-GB")}</dd></div></dl>}
      </header>

      <div className="rec-grid">
        <div>
          <form className="cmp-pick" method="get" style={{ margin: "18px 0 8px" }}>
            <label>Bill
              <AutoSelect name="bill" defaultValue={sp.bill ?? ""}>
                <option value="">All bills</option>
                {bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}
              </AutoSelect>
            </label>
            <noscript><button className="btn sm">Show</button></noscript>
          </form>
          <AuditRows rows={rows.map((r) => ({ ...r, bill: r.billRow, data: publicData(r.data) }))} />
          {last && rows.length === 50 && <p><Link className="btn sm" href={q({ before: String(last.seq) })}>Older entries →</Link></p>}
        </div>

        <aside className="rec-side">
          <section className="panel dark integrity">
            <h2 className="eyebrow">Can this record be trusted?</h2>
            <p>Every entry carries a fingerprint (a hash) that also covers the entry before it. If anyone changed or removed an entry, every fingerprint after it would stop matching.</p>
            {head ? (
              <>
                <p className="integ-k">Latest fingerprint · entry {head.seq.toLocaleString("en-GB")}</p>
                <code className="integ-hash">{head.hash}</code>
                <p className="integ-note">Keep a copy. If this value ever changes for the same entry number, the log was altered.</p>
              </>
            ) : <p>The log is empty.</p>}
            {check
              ? check.valid
                ? <p className="integ-ok">✓ Checked just now: all {check.count.toLocaleString("en-GB")} entries intact.</p>
                : <p className="integ-bad">✗ Broken at entry {check.brokenAt}: {check.reason}</p>
              : head && <Link className="btn" href={q({ verify: "1" })}>Check the whole chain now</Link>}
            {dayAnchors.length > 0 && <>
              <p className="integ-k" style={{ marginTop: 14 }}>Daily anchors</p>
              <p className="integ-note">The fingerprint at the end of each day. Anyone who kept a copy can check that history before it was not rewritten.</p>
              <ul className="anchors">{dayAnchors.map((a) => <li key={a.day}><span>{a.day} · entry {a.seq.toLocaleString("en-GB")}</span><code title={a.hash}>{a.hash.slice(0, 16)}…</code><b className={a.holds ? "ok-t" : "bad-t"}>{a.holds ? "✓" : "✗ changed"}</b></li>)}</ul>
            </>}
          </section>
          <section className="panel">
            <h2 className="eyebrow">What is recorded here</h2>
            <p className="panel-sub" style={{ margin: 0 }}>Bills brought in from the Gazette, steps in the House, public input windows, new versions, committee decisions on amendments, and gazettement requests and decisions. Moderation decisions are counted in the <Link href="/transparency">transparency report</Link> instead, without names.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

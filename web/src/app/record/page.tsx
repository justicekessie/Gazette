import Link from "next/link";
import type { Metadata } from "next";
import { AuditRows } from "@/components/AuditRows";
import { chainHead, publicData, publicRecord, verifyAuditChain } from "@/lib/services/audit";

export const metadata: Metadata = { title: "Official record" };
export const dynamic = "force-dynamic";

/**
 * Public record of official actions on bills: intake, stages, input windows, versions, committee amendment
 * decisions and gazettement steps. Drawn from the tamper-evident audit log.
 */
export default async function RecordPage({ searchParams }: { searchParams: Promise<{ bill?: string; before?: string; verify?: string }> }) {
  const sp = await searchParams;
  const before = sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;
  const [rows, head, check] = await Promise.all([
    publicRecord({ billSlug: sp.bill, before, take: 50 }),
    chainHead(),
    sp.verify ? verifyAuditChain() : Promise.resolve(null),
  ]);
  const last = rows.at(-1);
  const q = (extra: Record<string, string>) => "?" + new URLSearchParams({ ...(sp.bill ? { bill: sp.bill } : {}), ...extra }).toString();
  return (
    <div className="page" style={{ maxWidth: 1040 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>OFFICIAL RECORD</div>
      <h1 style={{ margin: "4px 0 8px" }}>Official actions on bills{rows[0]?.billRow && sp.bill ? `: ${rows[0].billRow.title}` : ""}</h1>
      <p className="muted">Every step the Office of the Clerk, the Speaker and committees take on a bill is written to an append-only audit log. Each entry is chained to the one before it by a cryptographic hash, so if anyone changed or removed an entry later, the chain would break from that point on.
        {sp.bill && <> <Link href="/record">Show all bills</Link>.</>}</p>

      <section className="card" style={{ padding: 14, margin: "12px 0 16px", fontSize: 13 }}>
        {head
          ? <>The log holds <b>{head.seq.toLocaleString("en-GB")}</b> entries. Latest hash: <code style={{ wordBreak: "break-all" }}>{head.hash}</code>. Keep a copy of it: if this value ever changes for the same entry number, the log was altered.</>
          : <>The log is empty.</>}
        <div style={{ marginTop: 8 }}>
          {check
            ? check.valid
              ? <span className="pill green">Chain verified: all {check.count.toLocaleString("en-GB")} entries intact</span>
              : <span className="pill red">Chain broken at entry {check.brokenAt}: {check.reason}</span>
            : <Link className="btn sm" href={q({ verify: "1" })}>Check the whole chain now</Link>}
        </div>
      </section>

      <AuditRows rows={rows.map((r) => ({ ...r, bill: r.billRow, data: publicData(r.data) }))} />
      {last && rows.length === 50 && <p><Link className="btn sm" href={q({ before: String(last.seq) })}>Older entries →</Link></p>}
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { canViewAuditLog } from "@/lib/permissions";
import { AuditRows } from "@/components/AuditRows";
import { ACTION_LABEL, adminLog, verifyAuditChain } from "@/lib/services/audit";

export const metadata: Metadata = { title: "Audit log", robots: { index: false } };
export const dynamic = "force-dynamic";

/** The full audit log, for administrators, the Clerk and the Speaker. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<{ scope?: string; action?: string; before?: string }> }) {
  const me = await currentUser();
  if (!canViewAuditLog(me)) notFound();
  const sp = await searchParams;
  const official = sp.scope !== "all";
  const action = sp.action && ACTION_LABEL[sp.action] ? sp.action : undefined;
  const before = sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;
  const [rows, check] = await Promise.all([adminLog({ official, action, before, take: 100 }), verifyAuditChain()]);
  const billIds = [...new Set(rows.map((r) => r.billId).filter((x): x is string => !!x))];
  const bills = new Map((await db.bill.findMany({ where: { id: { in: billIds } }, select: { id: true, slug: true, title: true } })).map((b) => [b.id, b]));
  const q = (extra: Record<string, string | undefined>) => {
    const p = { scope: official ? undefined : "all", action, ...extra };
    return "?" + new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1])).toString();
  };
  const last = rows.at(-1);
  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>AUDIT LOG</div>
      <h1 style={{ margin: "4px 0 8px" }}>Recorded actions</h1>
      <p className="muted">Append-only: the database refuses edits and deletions, and each entry’s hash covers the one before it. The <Link href="/record">official record</Link> shows the public part of this log.</p>
      <div style={{ margin: "8px 0 14px" }}>
        {check.valid
          ? <span className="pill green">Chain verified: {check.count.toLocaleString("en-GB")} entries intact · head <code>{check.head?.slice(0, 16) ?? "none"}</code></span>
          : <span className="pill red">Chain broken at entry {check.brokenAt}: {check.reason}</span>}
      </div>
      <form className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <select name="scope" defaultValue={official ? "official" : "all"} aria-label="Which actions">
          <option value="official">Official actions</option>
          <option value="all">All actions</option>
        </select>
        <select name="action" defaultValue={action ?? ""} aria-label="Action type">
          <option value="">Any action</option>
          {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn sm">Filter</button>
      </form>
      <AuditRows showTarget rows={rows.map((r) => ({ ...r, bill: r.billId ? bills.get(r.billId) ?? null : null, data: safeParse(r.data) }))} />
      {last && rows.length === 100 && <p><Link className="btn sm" href={q({ before: String(last.seq) })}>Older entries →</Link></p>}
    </div>
  );
}

function safeParse(s: string): Record<string, unknown> {
  try { return JSON.parse(s); } catch { return {}; }
}

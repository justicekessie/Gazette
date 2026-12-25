import { redirect } from "next/navigation";
import { switchAdminAccount } from "@/app/actions";
import Link from "next/link";
import { currentSession } from "@/lib/auth";
import { adminDetails, adminOverview } from "@/lib/services/admin";
import { fmtDate } from "@/lib/text";
import { DeskHead, Panel } from "@/components/Desk";
import { Meter } from "@/components/viz";

const ROLE: Record<string, string> = { citizen: "Citizens", clerk: "Clerk’s staff", speaker: "Speaker’s office", leader: "House leadership", moderator: "Moderators", admin: "Administrators" };
import { DomainError } from "@/lib/errors";

export const metadata = { title: "Administration", robots: { index: false, follow: false } };
export default async function Administration() {
  const session = await currentSession();
  if (!session || session.needs) redirect("/signin?next=/admin");
  const counts = await adminOverview(session.user.id, session.sessionId).catch((error) => {
    if (error instanceof DomainError) return null;
    throw error;
  });
  if (!counts)
    return (
      <main className="card auth-card access">
        <h1>Access denied</h1>
        <p>
          This session does not have administrator access. Sign in with an administrator account and complete two-factor
          authentication.
        </p>
        <form action={switchAdminAccount}>
          <button className="btn primary">Sign out and switch accounts</button>
        </form>
        <p>
          <Link href="/">Back to Ghazette</Link>
        </p>
      </main>
    );
  const d = await adminDetails();
  const down = d.services.filter((x) => !x.ok).length;
  const gaps = d.mps.people - d.mps.mfa;
  return (
    <div className="desk-page">
      <DeskHead
        kicker="Administration · read only"
        title={<>{d.chain.valid ? "The audit trail is intact" : "The audit trail is broken"}{d.escalated.length ? <>; {d.escalated.length === 1 ? "one escalation waits" : `${d.escalated.length} escalations wait`} for you.</> : "."}</>}
        figures={[{ n: counts.accounts, label: "active accounts" }, { n: counts.mfa, label: "two-step sign-in" }, { n: down, label: "services off", tone: down ? "gold" : undefined }, { n: counts.held + counts.reports, label: "held or reported", tone: counts.held + counts.reports ? "gold" : undefined }]}
        aside="This view changes nothing. Roles, bills and decisions are changed only by the desks that own them, and every change is in the audit trail."
      />
      <div className="svc-strip">
        {d.services.map((x) => <div key={x.name} className={`svc ${x.ok ? "ok" : "off"}`}><b>{x.name}</b><span>{x.note}</span></div>)}
      </div>
      <div className="desk-grid main-side">
        <div className="desk-col">
          <Panel title="Accounts and access" sub={`${counts.registered} password accounts · ${counts.locked} temporary locks`}>
            <div className="t-wrap"><table className="dt">
              <thead><tr><th>Role</th><th>People</th><th style={{ width: "40%" }}>Two-step sign-in</th></tr></thead>
              <tbody>
                {d.roles.filter((r) => r.people).map((r) => (
                  <tr key={r.role}><td>{ROLE[r.role]}</td><td className="num">{r.people}</td>
                    <td><div className="pair" style={{ gridTemplateColumns: "1fr 70px" }}><Meter pct={(r.mfa / r.people) * 100} tone={r.role === "citizen" ? "ink" : r.mfa === r.people ? "green" : "red"} label={`${ROLE[r.role]} with two-step sign-in`} /><b>{r.mfa} of {r.people}</b></div></td></tr>
                ))}
                <tr><td>Members of Parliament</td><td className="num">{d.mps.people}</td>
                  <td><div className="pair" style={{ gridTemplateColumns: "1fr 70px" }}><Meter pct={d.mps.people ? (d.mps.mfa / d.mps.people) * 100 : 0} tone={gaps ? "red" : "green"} label="MPs with two-step sign-in" /><b>{d.mps.mfa} of {d.mps.people}</b></div></td></tr>
              </tbody>
            </table></div>
            {gaps > 0 && <p className="bad-t" style={{ fontSize: 12, margin: "10px 0 0" }}>{gaps} MP{gaps === 1 ? " has" : "s have"} not turned on two-step sign-in.</p>}
          </Panel>
          <div className="dash-grid2">
            <Panel title="Audit trail">
              <p style={{ margin: "0 0 10px", fontSize: 12.5 }} className={d.chain.valid ? "ok-t" : "bad-t"}>{d.chain.valid ? `✓ Chain intact · ${d.chain.count.toLocaleString("en-GB")} recorded actions, checked just now.` : `✗ ${d.chain.reason}`}</p>
              <div className="kv">{d.recent.map((e) => <div key={e.seq}><span><span className="muted num">#{e.seq}</span> {e.action}</span><span className="muted">{fmtDate(e.createdAt)}</span></div>)}</div>
              <Link className="panel-sub" href="/audit" style={{ display: "block", marginTop: 8 }}>Open the audit log →</Link>
            </Panel>
            <Panel title="Publishing and moderation">
              <div className="kv">
                <div><span>Gazetted bills</span><b>{counts.bills}</b></div>
                <div><span>Held proposals</span><b>{counts.held}</b></div>
                <div><span>Unresolved reports</span><b>{counts.reports}</b></div>
                <div><span>Open appeals</span><b>{counts.appeals}</b></div>
              </div>
            </Panel>
          </div>
        </div>
        <div className="desk-col">
          <Panel tone="red" title="Escalated from moderation">
            {d.escalated.length ? d.escalated.map((p) => (
              <div key={p.id} className="esc"><b>{p.bill}</b><p>{p.note ?? p.reason}</p><span className="muted">{fmtDate(p.at)}</span></div>
            )) : <p className="panel-sub">Nothing escalated.</p>}
            <Link href="/moderation?filter=escalated" style={{ fontSize: 12, fontWeight: 600 }}>Open in the Moderation Room →</Link>
          </Panel>
          <Panel title="This week">
            <div className="kv">
              <div><span>New verified people</span><b>{d.week.newUsers}</b></div>
              <div><span>Proposals</span><b>{d.week.proposals}</b></div>
              <div><span>Removed after review</span><b>{d.week.removed}</b></div>
            </div>
          </Panel>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            <Link className="btn sm" href="/record">Public record</Link>
            <Link className="btn sm" href="/transparency">Transparency report</Link>
            <Link className="btn sm" href="/account#two-factor">Account security</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

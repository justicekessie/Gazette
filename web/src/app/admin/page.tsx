import { redirect } from "next/navigation";
import { switchAdminAccount } from "@/app/actions";
import Link from "next/link";
import { currentSession } from "@/lib/auth";
import { adminOverview } from "@/lib/services/admin";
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
  return (
    <main className="page">
      <span className="faint">ADMINISTRATION · READ ONLY</span>
      <h1>Ghazette overview</h1>
      <h2>Accounts and access</h2>
      <div className="stats-strip">
        <div>
          <b>{counts.accounts}</b>active accounts
        </div>
        <div>
          <b>{counts.registered}</b>password accounts
        </div>
        <div>
          <b>{counts.locked}</b>temporary locks
        </div>
        <div>
          <b>{counts.mfa}</b>two-factor enabled
        </div>
      </div>
      <h2>Publishing and moderation</h2>
      <div className="stats-strip">
        <div>
          <b>{counts.bills}</b>gazetted bills
        </div>
        <div>
          <b>{counts.held}</b>held proposals
        </div>
        <div>
          <b>{counts.reports}</b>unresolved reports
        </div>
        <div>
          <b>{counts.appeals}</b>open appeals
        </div>
      </div>
      <div className="guide-row">
        <Link className="btn" href="/moderation">
          Moderation
        </Link>
        <Link className="btn" href="/audit">
          Audit log
        </Link>
        <Link className="btn" href="/record">
          Public record
        </Link>
        <Link className="btn" href="/account#two-factor">
          Account security
        </Link>
      </div>
    </main>
  );
}

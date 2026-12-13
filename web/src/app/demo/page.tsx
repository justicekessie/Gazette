import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { demoMode } from "@/lib/auth";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import { demoSignIn } from "@/app/actions";

export const metadata: Metadata = { title: "Demo accounts" };

const WHAT: Record<string, string> = {
  "Citizen": "Read bills, propose changes and support proposals.",
  "Drafter (MP)": "Appointed to draft three bills. Opens change requests in the Drafting Room.",
  "Drafter (CSO)": "Civil society drafter appointed to the Public Data Access Bill.",
  "Drafter (expert)": "Legislative drafting expert appointed to two bills.",
  "Clerk": "Clerk’s Office: verifies MPs, records House steps and Gazette notices, and records committee amendment decisions.",
  "Majority Leader": "Plans House business: the Order Paper, the business statement and the caucus’s drafts.",
  "Committee chair": "Decides amendments to bills referred to the Committee on Communications.",
  "Moderator": "Reviews held and reported proposals, and decides appeals.",
  "Speaker & leadership": "Leadership dashboard and drafter appointments.",
};

const ERRORS: Record<string, string> = {
  secret: "Demo sign-in can't work yet: APP_SECRET isn't set on the server, or is still the placeholder. Set it to a long random value and redeploy.",
  missing: "This demo account isn't in the database. Either the database hasn't been seeded, or it was seeded with a different APP_SECRET from the one this server uses (accounts are found by a hash keyed with APP_SECRET). Run \"npm run db:seed\" (or \"npm run db:seed:reset\" to reload) with the same APP_SECRET as the server.",
};

export default async function Demo({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  if (!demoMode()) notFound();
  const { next, error } = await searchParams;
  return (
    <div className="page">
      <h1>Demo accounts</h1>
      <p className="muted">Sign in as one of the seeded accounts to try each role. This page only exists when <code>DEMO_MODE=true</code>. To try the real Ghana Card flow instead, use any well-formed card number on the sign-in page.</p>
      {error && ERRORS[error] && <div className="err" role="alert" style={{ marginBottom: 16 }}>{ERRORS[error]}</div>}
      <div className="demo-grid">
        {DEMO_ACCOUNTS.map((a) => (
          <form key={a.card} action={demoSignIn}>
            <input type="hidden" name="card" value={a.card} />
            <input type="hidden" name="next" value={next ?? ""} />
            <button type="submit"><span className="pill green" style={{ marginBottom: 6 }}>{a.label}</span><b>{a.fullName}</b><span className="muted" style={{ fontSize: 12.5 }}>{WHAT[a.label]}</span></button>
          </form>
        ))}
      </div>
    </div>
  );
}

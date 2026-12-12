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
  "Merge Panel (Clerk)": "Reviews change requests and records decisions with public reasons.",
  "Moderator": "Reviews held and reported proposals, and decides appeals.",
  "Speaker & leadership": "Leadership dashboard and drafter appointments.",
};

export default async function Demo({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!demoMode()) notFound();
  const { next } = await searchParams;
  return (
    <div className="page">
      <h1>Demo accounts</h1>
      <p className="muted">Sign in as one of the seeded accounts to try each role. This page only exists when <code>DEMO_MODE=true</code>. To try the real Ghana Card flow instead, use any well-formed card number on the sign-in page.</p>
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

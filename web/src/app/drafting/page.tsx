import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { draftingBills } from "@/lib/queries";

export const metadata: Metadata = { title: "Drafting Room" };
export const dynamic = "force-dynamic";

export default async function DraftingIndex() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/drafting");
  const bills = await draftingBills(user);
  if (bills.length === 1) redirect(`/drafting/${bills[0].slug}`);
  return (
    <div className="page">
      <h1>Drafting Room</h1>
      {bills.length ? (
        <>
          <p className="muted">Choose a bill you are appointed to draft.</p>
          <div className="demo-grid">{bills.map((b) => <Link key={b.slug} className="card" style={{ padding: 16, color: "inherit" }} href={`/drafting/${b.slug}`}><b>{b.title}</b></Link>)}</div>
        </>
      ) : <div className="empty">You are not appointed to draft any bill. Leadership appoints drafters for each bill.</div>}
    </div>
  );
}

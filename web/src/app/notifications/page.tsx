import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/text";
import { MarkAllRead } from "./MarkAllRead";
import { emailEnabled } from "@/lib/email/sender";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function Notifications() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/notifications");
  const [items, follows] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.follow.findMany({ where: { userId: user.id }, include: { bill: true } }),
  ]);
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <div className="row"><h1>Notifications</h1><span className="spacer" />{unread > 0 && <MarkAllRead />}</div>
      <p className="muted" style={{ marginTop: 0 }}>
        Updates on your proposals, the bills you follow{user.role !== "citizen" ? " and your work" : ""}.
        {follows.length > 0 && <> You follow: {follows.map((f, i) => <span key={f.billId}>{i > 0 && ", "}<Link href={`/bills/${f.bill.slug}`}>{f.bill.title}</Link></span>)}.</>}
      </p>
      {items.length ? (
        <div className="card" style={{ padding: 6 }}>
          {items.map((n) => (
            <Link key={n.id} href={n.link} className={`n-item ${n.readAt ? "" : "unread"}`} style={{ color: "inherit" }}>
              <span className="n-dot" aria-hidden="true" />
              <div style={{ flex: 1 }}><b>{n.title}</b><div className="muted n-body">{n.body}</div></div>
              <span className="faint" style={{ fontSize: 12, whiteSpace: "nowrap" }}>{fmtDate(n.createdAt)}</span>
            </Link>
          ))}
        </div>
      ) : <div className="empty">No notifications yet. Follow a bill or make a proposal and updates will appear here.</div>}
      <p className="faint" style={{ fontSize: 12, marginTop: 14 }}>
        {emailEnabled() ? <>Want these by email, as they happen or as a daily or weekly digest? Turn it on in <Link href="/account#email">your account</Link>.</> : "Email notifications are not switched on yet; updates appear here and on the bell."}
      </p>
    </div>
  );
}

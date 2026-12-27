import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { HOUSE_STAGES, stageIndex, stageLabel } from "@/lib/domain";
import { emailEnabled } from "@/lib/email/sender";
import { StageRail } from "@/components/viz";
import { MarkAllRead } from "./MarkAllRead";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

/** What each kind of notification is about, and its colour. */
const KIND: Record<string, { label: string; tone: string; group: "yours" | "bills" | "work" }> = {
  proposal_decided: { label: "Decision on your proposal", tone: "green", group: "yours" },
  proposal_linked: { label: "Your proposal was taken up", tone: "green", group: "yours" },
  reply: { label: "Reply", tone: "ink", group: "yours" },
  moderation: { label: "Moderation", tone: "red", group: "yours" },
  appeal_decided: { label: "Appeal decided", tone: "red", group: "yours" },
  idea_adopted: { label: "Your idea was adopted", tone: "green", group: "yours" },
  verification: { label: "Verification", tone: "ink", group: "yours" },
  bill_updated: { label: "Bill moved", tone: "blue", group: "bills" },
  stage: { label: "Step in the House", tone: "blue", group: "bills" },
  input_closing: { label: "Closing soon", tone: "gold", group: "bills" },
  decision: { label: "Committee decision", tone: "green", group: "bills" },
  cr_opened: { label: "Change request", tone: "blue", group: "work" },
  cr_decided: { label: "Change request decided", tone: "green", group: "work" },
  appointment: { label: "Appointment", tone: "ink", group: "work" },
  invitation: { label: "Invitation", tone: "ink", group: "work" },
  draft_suggestion: { label: "Suggestion on a draft", tone: "gold", group: "work" },
  gazettement: { label: "Gazettement", tone: "blue", group: "work" },
  appeal_opened: { label: "Appeal to decide", tone: "red", group: "work" },
};
const kind = (t: string) => KIND[t] ?? { label: "Update", tone: "ink", group: "bills" as const };
const FILTERS = [["all", "All"], ["unread", "Unread"], ["yours", "Your contributions"], ["bills", "Bills you follow"], ["work", "Your work"]] as const;
type Filter = (typeof FILTERS)[number][0];

function dayLabel(d: Date, now: Date) {
  const day = (x: Date) => Math.floor(new Date(x.toDateString()).getTime() / 86_400_000);
  const diff = day(now) - day(d);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

export default async function Notifications({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/notifications");
  const { show } = await searchParams;
  const filter: Filter = FILTERS.some(([k]) => k === show) ? (show as Filter) : "all";
  const [items, follows] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.follow.findMany({ where: { userId: user.id }, include: { bill: { select: { slug: true, title: true, stage: true, track: true, inputClosesAt: true } } } }),
  ]);
  const now = new Date();
  const unread = items.filter((n) => !n.readAt).length;
  const count = (f: Filter) => (f === "all" ? items.length : f === "unread" ? unread : items.filter((n) => kind(n.type).group === f).length);
  const shown = items.filter((n) => filter === "all" || (filter === "unread" ? !n.readAt : kind(n.type).group === filter));
  const days: { label: string; items: typeof shown }[] = [];
  for (const n of shown) {
    const label = dayLabel(n.createdAt, now);
    if (days.at(-1)?.label === label) days.at(-1)!.items.push(n); else days.push({ label, items: [n] });
  }
  const filters = FILTERS.filter(([k]) => k !== "work" || user.role !== "citizen" || count("work") > 0);

  return (
    <div className="howto notes">
      <header className="ideas-head">
        <div>
          <div className="kicker">Notifications</div>
          <h1>{unread ? <>{unread} new update{unread === 1 ? "" : "s"}</> : "You’re up to date"}</h1>
          <p className="dek">Updates on your proposals, the bills you follow{user.role !== "citizen" ? " and your work" : ""}.</p>
        </div>
        <dl className="figures">
          <div className={unread ? "gold" : ""}><dt>unread</dt><dd>{unread}</dd></div>
          <div><dt>bills you follow</dt><dd>{follows.length}</dd></div>
        </dl>
      </header>

      <div className="rec-grid">
        <section aria-label="Notifications">
          <div className="desk-tabs notes-tabs" role="tablist">
            {filters.map(([k, l]) => (
              <Link key={k} role="tab" aria-selected={filter === k} className={`desk-tab ${filter === k ? "on" : ""}`} href={k === "all" ? "/notifications" : `/notifications?show=${k}`}>{l} <span className="faint">{count(k)}</span></Link>
            ))}
            {unread > 0 && <span className="notes-mark"><MarkAllRead /></span>}
          </div>
          {days.length ? days.map((d) => (
            <section key={d.label} className="log-day">
              <h2 className="eyebrow">{d.label}</h2>
              <ol className="notes-list">
                {d.items.map((n) => {
                  const k = kind(n.type);
                  return (
                    <li key={n.id}>
                      <Link href={n.link} className={`note ${n.readAt ? "" : "unread"} tone-${k.tone}`}>
                        <span className="note-dot" aria-label={n.readAt ? undefined : "Unread"} />
                        <div className="note-main">
                          <span className="note-kind">{k.label}</span>
                          <p className="note-title">{n.title}</p>
                          {n.body && <p className="note-body">{n.body}</p>}
                        </div>
                        <time dateTime={n.createdAt.toISOString()}>{n.createdAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>
          )) : (
            <div className="ideas-empty">
              <h2>{filter === "all" ? "No notifications yet" : filter === "unread" ? "Nothing unread" : "Nothing here yet"}</h2>
              <p>{filter === "all" || filter === "bills" ? "Follow a bill or make a proposal, and updates will appear here: when it moves in the House, when public input is about to close, and when the committee decides your proposal." : filter === "unread" ? "You have read every update." : "Updates of this kind will appear here."}</p>
              {(filter === "all" || filter === "bills") && <Link className="btn" href="/">Find a bill to follow</Link>}
            </div>
          )}
        </section>

        <aside className="rec-side">
          <section className="panel">
            <h2 className="eyebrow">Bills you follow</h2>
            {follows.length ? follows.map((f) => {
              const days = f.bill.inputClosesAt ? Math.ceil((f.bill.inputClosesAt.getTime() - now.getTime()) / 86_400_000) : null;
              return (
                <Link key={f.billId} href={`/bills/${f.bill.slug}`} className="followed">
                  <span className="serif">{f.bill.title}</span>
                  {f.bill.track === "gazetted" && <StageRail stages={HOUSE_STAGES.map((s) => s.label)} current={stageIndex(f.bill.stage)} labels={false} compact />}
                  <span className="sub">{stageLabel(f.bill.stage, f.bill.track)}{days !== null && days >= 0 && days <= 14 ? ` · input closes ${days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}` : ""}</span>
                </Link>
              );
            }) : <p className="panel-sub">You don’t follow any bills yet. Press Follow on a bill to hear when it moves.</p>}
          </section>
          <section className="panel">
            <h2 className="eyebrow">Get these elsewhere</h2>
            <p className="panel-sub" style={{ marginTop: 0 }}>
              {emailEnabled() ? <>By email, as they happen or as a daily or weekly digest: turn it on in <Link href="/account#email">your account</Link>.</> : "Email notifications are not switched on yet; updates appear here and on the bell."}
              {" "}WhatsApp alerts are in <Link href="/account#whatsapp">your account</Link> too.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

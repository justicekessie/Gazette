import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canModerate } from "@/lib/permissions";
import { moderationQueue } from "@/lib/queries";
import { moderationTeam } from "@/lib/services/moderation";
import { voteActivityAlerts } from "@/lib/services/clause-votes";
import { db } from "@/lib/db";
import { DeskHead } from "@/components/Desk";
import { Spark } from "@/components/viz";
import { ModerationQueueView } from "./ModerationQueue";
import { exposureToday } from "@/lib/services/governance";
import { replyTemplates } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Moderation Room" };
export const dynamic = "force-dynamic";

const TABS = ["queue", "appeals", "votes", "decided", "team"] as const;
const FILTERS = ["all", "held", "reported", "escalated", "unclaimed", "mine", "duplicates"] as const;

export default async function Moderation({ searchParams }: { searchParams: Promise<{ tab?: string; filter?: string }> }) {
  const [{ tab, filter }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/moderation");
  if (!canModerate(user)) notFound();
  const since = new Date(Date.now() - 24 * 3_600_000);
  const [data, team, votes, reports] = await Promise.all([moderationQueue(user), moderationTeam(), voteActivityAlerts(), db.report.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } })]);
  const p = data.pending;
  const lanes = [
    { key: "held", label: "Held by screening", n: p.filter((x) => x.moderation === "held").length, sub: "never published yet" },
    { key: "reported", label: "Reported", n: p.filter((x) => x.moderation !== "held" && x.reports.length).length, sub: (() => { const n = p.filter((x) => x.burst).length; return n ? `${n} report burst${n === 1 ? "" : "s"}` : "by readers"; })() },
    { key: "appeals", label: "Appealed", n: data.appeals.length, sub: "needs a second moderator" },
    { key: "escalated", label: "Escalated", n: p.filter((x) => x.escalated).length, sub: "with the administrator" },
  ];
  const oldest = p.length ? Math.max(...p.map((x) => Date.now() - new Date(x.createdAt).getTime())) / 3_600_000 : 0;
  const hours = Array.from({ length: 24 }, (_, i) => reports.filter((r) => Math.floor((r.createdAt.getTime() - since.getTime()) / 3_600_000) === i).length);
  const peak = Math.max(...hours);
  const flagged = votes.filter((v) => v.signals.length);
  const total = p.length + data.appeals.length;
  const [exposure, teamTemplates] = await Promise.all([exposureToday(user), replyTemplates()]);
  return (
    <div className="desk-page">
      <DeskHead
        kicker="Moderation Room"
        title={total ? <>{total} item{total === 1 ? "" : "s"}{p.length ? <> · oldest waiting {oldest >= 48 ? `${Math.floor(oldest / 24)} days` : `${Math.max(1, Math.round(oldest))} hours`}</> : null}</> : "The queue is clear."}
        aside={<>Publish, send back to the author to fix, or remove with a reason; never edit what people wrote. Strong criticism of the bill or of officials stays up. <Link href="/rules">The rules</Link> · <Link href="/moderation/checks">Checks and settings</Link>. <span className="kbd-hints"><kbd>J</kbd><kbd>K</kbd> move · <kbd>P</kbd> publish · <kbd>R</kbd> remove · <kbd>T</kbd> return · <kbd>E</kbd> escalate</span></>}
      />
      {exposure.nudge && (
        <div className="break-note" role="status"><b>Time for a break?</b> You have handled {exposure.decided} items in the last day, {exposure.harmful} of them abusive or exposing someone’s personal details. Step away for a while. The queue will keep, and another moderator can pick it up.</div>
      )}
      <div className="lanes4">
        {lanes.map((l, i) => (
          <Link key={l.key} href={l.key === "appeals" ? "/moderation?tab=appeals" : `/moderation?filter=${l.key}`} className={`lane ${i === 0 && l.n ? "hot" : ""}`}>
            <span>{l.label}<small>{l.sub}</small></span><b>{l.n}</b>
          </Link>
        ))}
      </div>
      <div className="signals panel">
        <span className="eyebrow" style={{ margin: 0 }}>Signals · 24 h</span>
        <div className="signals-chart"><Spark values={hours} height={34} highlight={(v) => peak >= 5 && v === peak} /><div className="signals-axis"><span>24 hours ago</span><span>Now</span></div></div>
        <div className="signals-chips">
          <span className="st">{reports.length} report{reports.length === 1 ? "" : "s"}</span>
          {p.filter((x) => x.burst).length > 0 && <span className="st conflict">Report burst on {p.filter((x) => x.burst).length} item{p.filter((x) => x.burst).length === 1 ? "" : "s"}</span>}
          {p.filter((x) => x.clusterSize > 1).length > 0 && <span className="st debated">Possible duplicates</span>}
          {flagged.length > 0 && <Link className="st debated" href="/moderation?tab=votes">Unusual voting on {flagged.length} clause{flagged.length === 1 ? "" : "s"}</Link>}
        </div>
      </div>
      <ModerationQueueView
        key={`${tab}-${filter}`}
        data={data} team={team} votes={votes} me={user.id} teamTemplates={teamTemplates}
        initialTab={TABS.find((t) => t === tab) ?? "queue"}
        initialFilter={FILTERS.find((f) => f === filter) ?? "all"}
      />
    </div>
  );
}

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { amendmentsScope } from "@/lib/permissions";
import { mergeQueue } from "@/lib/queries";
import { db } from "@/lib/db";
import { fmtNum } from "@/lib/text";
import { DeskHead } from "@/components/Desk";
import { Icon } from "@/components/Icon";
import { MergePanel } from "./MergePanel";

export const metadata: Metadata = { title: "Committee Amendments Desk" };
export const dynamic = "force-dynamic";

export default async function Merge({ searchParams }: { searchParams: Promise<{ cr?: string }> }) {
  const [{ cr }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/merge");
  const scope = await amendmentsScope(user);
  if (scope !== "all" && scope.length === 0) notFound();
  const queue = await mergeQueue(scope);
  const open = queue.filter((q) => q.status === "open");
  const clauseIds = [...new Set(queue.map((q) => q.clauseId))];
  const grouped = clauseIds.length ? await db.clauseVote.groupBy({ by: ["clauseId", "stance"], where: { clauseId: { in: clauseIds }, user: { verifiedAt: { not: null } } }, _count: { _all: true } }) : [];
  const votes: Record<string, { support: number; oppose: number; unsure: number }> = {};
  for (const g of grouped) { const v = (votes[g.clauseId] ??= { support: 0, oppose: 0, unsure: 0 }); if (g.stance in v) v[g.stance as keyof typeof v] = g._count._all; }
  // Two open requests on one clause cannot both pass: deciding one makes the other stale.
  const byClause = new Map<string, typeof open>();
  for (const q of open) byClause.set(q.clauseId, [...(byClause.get(q.clauseId) ?? []), q]);
  const clashes = [...byClause.values()].filter((l) => l.length > 1);
  const now = Date.now();
  const avgWait = open.length ? open.reduce((s, q) => s + (now - new Date(q.createdAt).getTime()), 0) / open.length / 86_400_000 : 0;
  const supporters = open.reduce((s, q) => s + q.linked.reduce((n, p) => n + p.supportCount, 0), 0);
  return (
    <div className="desk-page">
      <DeskHead
        kicker={<>Committee Amendments Desk · {scope === "all" ? "Office of the Clerk: you record the committee’s decisions with the sitting date" : `Chair, ${scope.join(" and ")}`}</>}
        title={open.length ? <>{open.length === 1 ? "One change request" : `${open.length} change requests`} to decide.</> : "Every change request has a decision."}
        figures={[{ n: open.length, label: "open" }, { n: `${avgWait.toFixed(1)} d`, label: "average wait", tone: avgWait >= 7 ? "red" : undefined }, { n: queue.length - open.length, label: "decided" }, { n: fmtNum(supporters), label: "supporters waiting" }]}
      />
      {clashes.map((l) => (
        <div key={l[0].clauseId} className="clash" role="alert">
          <Icon name="alert" size={16} />
          <span><b>{l.map((q) => q.code).join(" and ")} both change clause {l[0].clauseNum} of the {l[0].billTitle}.</b> They cannot both pass: deciding one makes the other stale.</span>
          <Link href={`/compare?bill=${l[0].billSlug}&to=proposed`}>Compare them side by side</Link>
        </div>
      ))}
      <MergePanel queue={queue} userId={user.id} initialCode={cr} asClerk={scope === "all"} committees={scope === "all" ? [] : scope} votes={votes} />
    </div>
  );
}

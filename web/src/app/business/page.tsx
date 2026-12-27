import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canPlanBusiness, leaderCaucus } from "@/lib/permissions";
import { businessPlanner, caucusDrafts } from "@/lib/services/house";
import { fmtDate } from "@/lib/text";
import { DeskHead } from "@/components/Desk";
import { BusinessPlanner } from "./BusinessPlanner";
import { hasBackbenchSlot, mondayOf, statementFor, whipsFor } from "@/lib/services/business-committee";

export const metadata: Metadata = { title: "House business" };
export const dynamic = "force-dynamic";

/** Next Monday, or today if it is Monday (UTC dates). */
function nextMonday() {
  const d = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const add = (8 - d.getUTCDay()) % 7;
  return new Date(d.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ week?: string; caucus?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/business");
  if (!(await canPlanBusiness(user))) notFound();
  const week = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : nextMonday();
  const own = await leaderCaucus(user);
  const [plan, caucus] = await Promise.all([
    businessPlanner(week),
    caucusDrafts(user, own ? undefined : sp.caucus).catch(() => null),
  ]);
  const ready = plan.items.filter((i) => i.eligible).length;
  const [shared, whips] = await Promise.all([statementFor(week), whipsFor(user)]);
  const myOffice = own ? `${own}_leader` : null;
  return (
    <div className="desk-page">
      <DeskHead
        kicker="Leadership · House business"
        title={<>Week beginning {fmtDate(week)}: {ready ? `${ready === 1 ? "one item is" : `${ready} items are`} ready for the House.` : "nothing is ready for the House yet."}</>}
        figures={[{ n: ready, label: "ready", tone: ready ? "green" : undefined }, { n: plan.items.length - ready, label: "not yet eligible" }, ...(caucus ? [{ n: caucus.rows.length, label: `${caucus.caucus} caucus drafts` }] : [])]}
        aside="From the public record. The Business Committee settles the real Order Paper; nothing here schedules anything."
      />
      <BusinessPlanner plan={plan} caucus={caucus} isLeader={!!own} shared={shared} myOffice={myOffice} canPublish={own === "majority" || ["clerk", "admin"].includes(user.role)} backbench={hasBackbenchSlot(mondayOf(week))} whips={whips} />
    </div>
  );
}

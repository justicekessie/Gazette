import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canPlanBusiness, leaderCaucus } from "@/lib/permissions";
import { businessPlanner, caucusDrafts } from "@/lib/services/house";
import { BusinessPlanner } from "./BusinessPlanner";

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
  return <BusinessPlanner plan={plan} caucus={caucus} isLeader={!!own} />;
}

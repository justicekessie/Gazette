import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canAppoint, canViewDashboard } from "@/lib/permissions";
import { dashboard } from "@/lib/queries";
import { fmtNum } from "@/lib/text";
import { DeskHead } from "@/components/Desk";
import { Dashboard } from "./Dashboard";

export const metadata: Metadata = { title: "Leadership" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/dashboard");
  if (!canViewDashboard(user)) notFound();
  const data = await dashboard();
  return (
    <div className="desk-page">
      <DeskHead
        kicker="Leadership · public participation at a glance"
        title={<>{fmtNum(data.kpis.citizens)} verified people are taking part; {data.kpis.answeredPct}% of their proposals have an answer.</>}
        figures={[{ n: fmtNum(data.kpis.proposals), label: "citizen proposals" }, { n: `${data.kpis.answeredPct}%`, label: "answered · target 90%", tone: data.kpis.answeredPct < 50 ? "red" : data.kpis.answeredPct < 90 ? "gold" : "green" }, { n: data.kpis.openCRs, label: "change requests open" }, { n: data.kpis.merged, label: "merged" }]}
      />
      <Dashboard data={data} canAppoint={canAppoint(user)} />
    </div>
  );
}

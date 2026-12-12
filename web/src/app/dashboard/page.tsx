import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canAppoint, canViewDashboard } from "@/lib/permissions";
import { dashboard } from "@/lib/queries";
import { Dashboard } from "./Dashboard";

export const metadata: Metadata = { title: "Leadership" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/dashboard");
  if (!canViewDashboard(user)) notFound();
  return <Dashboard data={await dashboard()} canAppoint={canAppoint(user)} />;
}

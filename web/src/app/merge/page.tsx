import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { amendmentsScope } from "@/lib/permissions";
import { mergeQueue } from "@/lib/queries";
import { MergePanel } from "./MergePanel";

export const metadata: Metadata = { title: "Committee Amendments Desk" };
export const dynamic = "force-dynamic";

export default async function Merge({ searchParams }: { searchParams: Promise<{ cr?: string }> }) {
  const [{ cr }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/merge");
  const scope = await amendmentsScope(user);
  if (scope !== "all" && scope.length === 0) notFound();
  const queue = await mergeQueue(scope);
  return <MergePanel queue={queue} userId={user.id} initialCode={cr} asClerk={scope === "all"} committees={scope === "all" ? [] : scope} />;
}

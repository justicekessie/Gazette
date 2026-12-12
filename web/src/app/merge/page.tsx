import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canMerge } from "@/lib/permissions";
import { mergeQueue } from "@/lib/queries";
import { MergePanel } from "./MergePanel";

export const metadata: Metadata = { title: "Merge Panel" };
export const dynamic = "force-dynamic";

export default async function Merge({ searchParams }: { searchParams: Promise<{ cr?: string }> }) {
  const [{ cr }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/merge");
  if (!canMerge(user)) notFound();
  const queue = await mergeQueue();
  return <MergePanel queue={queue} userId={user.id} initialCode={cr} />;
}

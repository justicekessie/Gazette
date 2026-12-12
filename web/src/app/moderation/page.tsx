import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canModerate } from "@/lib/permissions";
import { moderationQueue } from "@/lib/queries";
import { moderationTeam } from "@/lib/services/moderation";
import { ModerationQueueView } from "./ModerationQueue";

export const metadata: Metadata = { title: "Moderation" };
export const dynamic = "force-dynamic";

const TABS = ["queue", "appeals", "decided", "team"] as const;
const FILTERS = ["all", "held", "reported", "escalated", "unclaimed", "mine", "duplicates"] as const;

export default async function Moderation({ searchParams }: { searchParams: Promise<{ tab?: string; filter?: string }> }) {
  const [{ tab, filter }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/moderation");
  if (!canModerate(user)) notFound();
  const [data, team] = await Promise.all([moderationQueue(user), moderationTeam()]);
  return (
    <ModerationQueueView
      data={data} team={team} me={user.id}
      initialTab={TABS.find((t) => t === tab) ?? "queue"}
      initialFilter={FILTERS.find((f) => f === filter) ?? "all"}
    />
  );
}

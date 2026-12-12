import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canModerate } from "@/lib/permissions";
import { moderationQueue } from "@/lib/queries";
import { ModerationQueueView } from "./ModerationQueue";

export const metadata: Metadata = { title: "Moderation" };
export const dynamic = "force-dynamic";

export default async function Moderation({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/moderation");
  if (!canModerate(user)) notFound();
  return <ModerationQueueView data={await moderationQueue()} me={user.id} initialTab={tab === "appeals" || tab === "decided" ? tab : "queue"} />;
}

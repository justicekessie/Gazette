import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { draftWorkspace } from "@/lib/services/drafts";
import { Workspace } from "./Workspace";

export const metadata: Metadata = { title: "Drafting workspace" };
export const dynamic = "force-dynamic";

const TABS = ["text", "people", "pack", "consultation", "versions"] as const;

export default async function DraftPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ slug }, { tab }, user] = await Promise.all([params, searchParams, currentUser()]);
  if (!user) redirect(`/signin?next=/drafts/${slug}`);
  const w = await draftWorkspace(user, slug);
  if (!w) notFound();
  return <Workspace w={w} initialTab={TABS.find((t) => t === tab) ?? "text"} />;
}

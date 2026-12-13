import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { draftingBills, draftingView } from "@/lib/queries";
import { DraftingRoom } from "./DraftingRoom";

export const metadata: Metadata = { title: "Drafting Room" };
export const dynamic = "force-dynamic";

export default async function Drafting({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ clause?: string }> }) {
  const [{ slug }, { clause }, user] = await Promise.all([params, searchParams, currentUser()]);
  if (!user) redirect(`/signin?next=/drafting/${slug}`);
  const view = await draftingView(slug, user);
  if (!view) notFound();
  const bills = await draftingBills(user);
  const roleLabel = user.role === "clerk" ? "Office of the Clerk" : user.title ?? user.organisation ?? "Appointed drafter";
  return <DraftingRoom key={`${slug}:${clause ?? ""}`} view={view} bills={bills} roleLabel={roleLabel} initialClause={clause} />;
}

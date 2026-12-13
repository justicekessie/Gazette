import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canAdoptBillIdea, canFileBillIdea, canModerate } from "@/lib/permissions";
import { ideasList } from "@/lib/services/house";
import { IdeasBoard } from "./IdeasBoard";

export const metadata: Metadata = { title: "Bill ideas" };
export const dynamic = "force-dynamic";

export default async function IdeasPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const [{ show }, user] = await Promise.all([searchParams, currentUser()]);
  const filter = show === "adopted" || (show === "mine" && user) ? (show as "adopted" | "mine") : "open";
  const [ideas, canAdopt] = await Promise.all([ideasList(user, filter), canAdoptBillIdea(user)]);
  return <IdeasBoard ideas={ideas} filter={filter} signedIn={!!user} canFile={canFileBillIdea(user)} canAdopt={canAdopt} canModerate={canModerate(user)} />;
}

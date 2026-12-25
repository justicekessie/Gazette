import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canAdoptBillIdea, canFileBillIdea, canModerate } from "@/lib/permissions";
import { ideasList } from "@/lib/services/house";
import { db } from "@/lib/db";
import { IdeasBoard } from "./IdeasBoard";

export const metadata: Metadata = { title: "Bill ideas" };
export const dynamic = "force-dynamic";

export default async function IdeasPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const [{ show }, user] = await Promise.all([searchParams, currentUser()]);
  const filter = show === "adopted" || (show === "mine" && user) ? (show as "adopted" | "mine") : "open";
  const [ideas, canAdopt, byStatus, mine] = await Promise.all([
    ideasList(user, filter), canAdoptBillIdea(user),
    db.billIdea.groupBy({ by: ["status"], _count: { _all: true } }),
    user ? db.billIdea.count({ where: { authorId: user.id } }) : Promise.resolve(0),
  ]);
  const n = (k: string) => byStatus.find((r) => r.status === k)?._count._all ?? 0;
  return <IdeasBoard ideas={ideas} filter={filter} signedIn={!!user} canFile={canFileBillIdea(user)} canAdopt={canAdopt} canModerate={canModerate(user)} counts={{ open: n("open"), adopted: n("adopted"), mine }} />;
}

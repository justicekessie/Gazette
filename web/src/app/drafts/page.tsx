import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canStartDraft } from "@/lib/permissions";
import { myDrafts } from "@/lib/services/drafts";
import { DraftsHome } from "./DraftsHome";

export const metadata: Metadata = { title: "Drafts" };
export const dynamic = "force-dynamic";

export default async function Drafts() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/drafts");
  const [rows, canStart] = await Promise.all([myDrafts(user), canStartDraft(user)]);
  return <DraftsHome rows={rows} canStart={canStart} />;
}

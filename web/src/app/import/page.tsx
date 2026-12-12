import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { canRecordHouseSteps, isMP } from "@/lib/permissions";
import { openaiConfigured } from "@/lib/ai/openai";
import { isOmitted } from "@/lib/import/types";
import { ImportWorkspace, type ImportTarget } from "./ImportWorkspace";

export const metadata: Metadata = { title: "Import a bill" };
export const dynamic = "force-dynamic";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ bill?: string }> }) {
  const [{ bill: slug }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect(`/signin?next=/import${slug ? `?bill=${encodeURIComponent(slug)}` : ""}`);
  const clerk = canRecordHouseSteps(user);
  const mp = await isMP(user);
  if (!clerk && !mp) notFound();

  let target: ImportTarget | null = null;
  if (slug) {
    const b = await db.bill.findUnique({ where: { slug }, include: { clauses: { orderBy: { order: "asc" } }, sponsorships: { where: { userId: user.id, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null } } } });
    if (!b) notFound();
    const allowed = b.track === "gazetted" ? clerk : b.sponsorships.length > 0;
    if (!allowed) notFound();
    target = { slug: b.slug, title: b.title, track: b.track, currentVersion: b.currentVersion, clauses: b.clauses.filter((c) => !isOmitted(c.text)).map((c) => ({ part: c.part, heading: c.heading, text: c.text })) };
  }
  return <ImportWorkspace target={target} canStartDraft={mp} isClerk={clerk} aiReady={openaiConfigured()} />;
}

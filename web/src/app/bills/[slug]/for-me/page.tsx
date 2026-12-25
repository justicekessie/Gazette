import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { billView } from "@/lib/queries";
import { fingerprint } from "@/lib/fingerprint";
import { ForMe } from "./ForMe";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const view = await billView((await params).slug, null);
  return { title: view ? `What the ${view.title} means for you` : "What this bill means for you" };
}

export default async function ForMePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await currentUser();
  const view = await billView(slug, user);
  if (!view) notFound();
  const fp = await fingerprint(view.id);
  const open = view.proposals.filter((p) => p.type !== "hidden" && !p.parentId);
  const top = new Map<string, { text: string; type: string; support: number }>();
  for (const p of open) if (!top.has(p.clauseKey) || top.get(p.clauseKey)!.support < p.supportCount) top.set(p.clauseKey, { text: p.type === "delete" || !p.text ? p.reason : p.text, type: p.type, support: p.supportCount });
  const closes = view.open ? new Date(Date.now() + view.daysLeft * 86_400_000).toISOString() : null;
  return (
    <ForMe
      bill={{ slug: view.slug, title: view.title, version: view.version, track: view.track, stage: view.stages[view.stage] ?? "", sponsor: view.sponsor, committee: view.committee, open: view.open, closes, firstReadingAt: view.firstReadingAt, aiAvailable: view.aiAvailable, signedIn: !!user, canPropose: view.canPropose }}
      clauses={view.clauses.map((c) => ({ key: c.key, num: c.num, heading: c.heading, text: c.text, gazettedText: c.gazettedText, plain: c.plain && !c.plain.stale ? c.plain.text : null, status: fp.find((b) => b.key === c.key)?.status ?? "settled", n: fp.find((b) => b.key === c.key)?.n ?? 0, top: top.get(c.key) ?? null }))}
    />
  );
}

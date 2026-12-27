import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canRecordHouseSteps } from "@/lib/permissions";
import { db } from "@/lib/db";
import { sittingsList } from "@/lib/services/sittings";
import { DeskHead } from "@/components/Desk";
import { SittingsDesk } from "./SittingsDesk";
import { notices as listNotices } from "@/lib/services/speaker";
import { publishedStatements } from "@/lib/services/business-committee";

export const metadata: Metadata = { title: "Sittings and the Order Paper" };
export const dynamic = "force-dynamic";

export default async function SittingsPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const [{ s }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/clerk/sittings");
  if (!canRecordHouseSteps(user)) notFound();
  const [rows, bills] = await Promise.all([
    sittingsList(),
    db.bill.findMany({ where: { track: "gazetted" }, orderBy: { title: "asc" }, select: { slug: true, title: true, stage: true, authenticatedAt: true, assentedAt: true, actNumber: true } }),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const admitted = (await listNotices({ status: "admitted" })).slice(0, 20);
  const statement = (await publishedStatements(1))[0] ?? null;
  const next = [...rows].reverse().find((r) => r.date >= today);
  const selected = rows.find((r) => r.date === s) ?? next ?? rows[0] ?? null;
  const toRecord = rows.filter((r) => r.date <= today && r.orderPaperPublishedAt && !r.votesPublishedAt).length;
  return (
    <div className="desk-page">
      <DeskHead
        kicker="Clerk’s Office · sittings of the House"
        title={next ? <>Next sitting: {new Date(next.date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}.</> : "No sitting is scheduled."}
        figures={[{ n: rows.filter((r) => r.date >= today).length, label: "sittings ahead" }, { n: toRecord, label: "Votes and Proceedings to record", tone: toRecord ? "gold" : undefined }, { n: bills.filter((b) => b.stage === "passed" && !b.assentedAt).length, label: "passed bills awaiting assent" }]}
        aside="Build each sitting’s Order Paper, then record what happened. Recording a bill as taken records that step on the bill itself."
      />
      <SittingsDesk sittings={rows} selectedId={selected?.id ?? null} bills={bills.map((b) => ({ ...b, authenticatedAt: b.authenticatedAt?.toISOString() ?? null, assentedAt: b.assentedAt?.toISOString() ?? null }))} today={today} admitted={admitted.map((n) => ({ id: n.id, kind: n.kind, title: n.title, by: n.by }))} statement={statement} />
    </div>
  );
}

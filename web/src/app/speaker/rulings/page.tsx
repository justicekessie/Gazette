import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideGazettement } from "@/lib/permissions";
import { db } from "@/lib/db";
import { rulings } from "@/lib/services/speaker";
import { DeskHead } from "@/components/Desk";
import { RulingDesk } from "./RulingDesk";

export const metadata: Metadata = { title: "Rulings from the Chair" };
export const dynamic = "force-dynamic";

export default async function SpeakerRulings() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/speaker/rulings");
  if (!canDecideGazettement(user)) notFound();
  const [rows, bills] = await Promise.all([rulings(), db.bill.findMany({ where: { OR: [{ track: "gazetted" }, { visibility: "public" }] }, orderBy: { title: "asc" }, select: { slug: true, title: true } })]);
  return (
    <div className="desk-page">
      <DeskHead kicker="Speaker’s Desk · rulings" title="Rulings from the Chair, kept as precedent." figures={[{ n: rows.length, label: "rulings on record" }]} aside="Every ruling you record is published on the public register of rulings, searchable by anyone." />
      <RulingDesk bills={bills} recent={rows.slice(0, 12)} who={user.fullName ?? "The Speaker"} />
    </div>
  );
}

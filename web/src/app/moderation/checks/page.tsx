import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canModerate } from "@/lib/permissions";
import { db } from "@/lib/db";
import { exposureToday, qualityByModerator, qualitySample } from "@/lib/services/governance";
import { replyTemplates } from "@/lib/services/settings";
import { DeskHead, Panel } from "@/components/Desk";
import { Meter } from "@/components/viz";
import { Checks } from "./Checks";

export const metadata: Metadata = { title: "Moderation checks" };
export const dynamic = "force-dynamic";

export default async function ChecksPage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/moderation/checks");
  if (!canModerate(user)) notFound();
  const [sample, quality, exposure, templates, bills, takedowns, team] = await Promise.all([
    qualitySample(user),
    qualityByModerator(),
    exposureToday(user),
    replyTemplates(),
    db.bill.findMany({ where: { OR: [{ track: "gazetted" }, { visibility: "public" }] }, orderBy: { title: "asc" }, select: { slug: true, title: true, sensitiveMode: true, sensitiveReason: true } }),
    db.takedownRequest.findMany({ orderBy: { receivedAt: "desc" }, take: 20 }),
    db.user.findMany({ where: { role: { in: ["moderator", "admin"] }, deletedAt: null }, select: { id: true, fullName: true, languages: true } }),
  ]);
  return (
    <div className="desk-page">
      <DeskHead kicker={<><Link href="/moderation">Moderation Room</Link> · checks</>} title="Checking our own decisions."
        figures={[{ n: sample.length, label: "decisions to review" }, { n: bills.filter((b) => b.sensitiveMode).length, label: "bills in sensitive mode", tone: bills.some((b) => b.sensitiveMode) ? "gold" : undefined }, { n: takedowns.filter((t) => t.status === "pending").length, label: "takedown requests pending" }, { n: exposure.decided, label: "items you handled today" }]}
        aside={<>A sample of other moderators’ decisions, chosen at random. Say whether you would have decided the same. Agreement rates show where the <Link href="/rules">rules</Link> need to be clearer.</>} />
      <div className="desk-grid main-side">
        <div className="desk-col">
          <Checks
            sample={sample.map((p) => ({ id: p.id, text: p.text || p.reason, outcome: p.moderation, category: p.moderationCategory, why: p.moderationReason, by: p.moderatedBy?.fullName ?? "A moderator", bill: p.bill.title, clause: p.clause.num }))}
            bills={bills}
            templates={templates}
            takedowns={takedowns.map((t) => ({ id: t.id, authority: t.authority, reference: t.reference, target: t.target, receivedAt: t.receivedAt.toISOString().slice(0, 10), status: t.status, reason: t.decisionReason }))}
            myLanguages={team.find((t) => t.id === user.id)?.languages ?? ""}
          />
        </div>
        <div className="desk-col">
          <Panel title="Agreement on review" sub="Last 90 days. How often a second moderator agreed.">
            {quality.length ? quality.map((q) => <div key={q.name} style={{ marginBottom: 10 }}><div className="row" style={{ fontSize: 12.5 }}><span>{q.name}</span><span className="spacer" /><b>{Math.round((q.agreed / q.reviewed) * 100)}%</b><span className="muted"> · {q.reviewed}</span></div><Meter pct={Math.round((q.agreed / q.reviewed) * 100)} tone={q.agreed / q.reviewed < 0.8 ? "gold" : "green"} /></div>) : <p className="panel-sub">No reviews yet.</p>}
          </Panel>
          <Panel title="Languages on the team" sub="Ask a colleague who reads the language before deciding.">
            <div className="kv">{team.map((t) => <div key={t.id}><span>{t.fullName}</span><b style={{ fontWeight: 400 }}>{t.languages || <span className="muted">not given</span>}</b></div>)}</div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

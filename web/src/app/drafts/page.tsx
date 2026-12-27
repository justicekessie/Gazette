import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canStartDraft, draftableBillIds } from "@/lib/permissions";
import { myDrafts } from "@/lib/services/drafts";
import { db } from "@/lib/db";
import { CONSTITUENCIES } from "@/lib/constituencies";
import { DRAFT_STAGES, HOUSE_STAGES, stageIndex, stageLabel } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { fingerprints } from "@/lib/fingerprint";
import { DeskHead, Needs, Panel, age, type Need } from "@/components/Desk";
import { Fingerprint, Meter, StageRail } from "@/components/viz";
import { DraftsHome } from "./DraftsHome";
import { GiveNotice } from "./GiveNotice";
import { whipsFor } from "@/lib/services/business-committee";
import { notices as listNotices } from "@/lib/services/speaker";

export const metadata: Metadata = { title: "MP's Desk" };
export const dynamic = "force-dynamic";

const ROLE: Record<string, string> = { lead: "Lead sponsor", co: "Co-sponsor", contributor: "Contributor", reviewer: "Reviewer" };
const DAY = 86_400_000;

export default async function Drafts() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/drafts");
  const now = new Date();
  const [rows, canStart, drafting, mp] = await Promise.all([
    myDrafts(user), canStartDraft(user), draftableBillIds(user),
    db.affiliation.findFirst({ where: { userId: user.id, kind: "mp", verifiedAt: { not: null }, revokedAt: null } }),
  ]);
  const mine = rows.filter((r) => !r.pending);
  const sponsorOf = mine.filter((r) => r.role === "lead" || r.role === "co");
  const draftBills = await db.bill.findMany({
    where: { slug: { in: mine.map((r) => r.slug) } },
    include: { gazettementRequests: { orderBy: { createdAt: "desc" }, take: 1 }, _count: { select: { draftSuggestions: { where: { status: "open" } }, proposals: { where: { parentId: null, moderation: "visible" } } } } },
  });
  const houseBills = drafting === "all" ? [] : await db.bill.findMany({ where: { id: { in: drafting } }, include: { _count: { select: { changeRequests: { where: { status: "open" } } } } }, orderBy: { gazettedAt: "desc" } });
  const fp = await fingerprints([...draftBills, ...houseBills].map((b) => b.id));

  // Needs you now
  const needs: Need[] = [];
  for (const b of draftBills) {
    const r = b.gazettementRequests[0];
    const role = mine.find((m) => m.slug === b.slug)?.role;
    if (r?.status === "returned" && (role === "lead" || role === "co"))
      needs.push({ id: `ret-${b.id}`, tone: "red", kind: "The Speaker returned your request", age: r.decidedAt ? age(r.decidedAt, now) : undefined, title: <>{b.title}</>, body: r.decisionReason ? <>“{r.decisionReason}” Fix the pack, then request gazettement again.</> : "Fix the pack, then request gazettement again.", actions: <Link className="btn primary sm" href={`/drafts/${b.slug}`}>Open the draft</Link> });
    if (b._count.draftSuggestions > 0 && (role === "lead" || role === "co"))
      needs.push({ id: `sug-${b.id}`, tone: "gold", kind: "Suggestions to review", title: <>{b._count.draftSuggestions} suggestion{b._count.draftSuggestions === 1 ? "" : "s"} on the {b.title}</>, body: "Co-sponsors can see your responses.", actions: <Link className="btn primary sm" href={`/drafts/${b.slug}`}>Review</Link> });
    if (b.stage === "consultation" && b.inputClosesAt && b.inputClosesAt > now && b.inputClosesAt.getTime() - now.getTime() < 7 * DAY)
      needs.push({ id: `con-${b.id}`, tone: "gold", kind: "Consultation", age: `closes ${fmtDate(b.inputClosesAt)}`, title: <>{b._count.proposals} responses on the {b.title}</>, body: "Read them before the window closes, and prepare your consultation report.", actions: <Link className="btn sm" href={`/bills/${b.slug}`}>See responses</Link> });
  }
  for (const r of rows.filter((x) => x.pending))
    needs.push({ id: `inv-${r.slug}-${r.role}`, tone: "ink", kind: "Invitation", title: <>{ROLE[r.role]} on the {r.title}?</>, body: `Invited by ${r.invitedBy ?? "a sponsor"}.`, actions: <Link className="btn primary sm" href={`/drafts/${r.slug}`}>Review invitation</Link> });

  // Regional pulse: verified voters in the MP's region against the national result, on the busiest clauses of open bills.
  const region = mp ? (Object.entries(CONSTITUENCIES).find(([, list]) => list.includes(mp.detail))?.[0] ?? user.region) : user.region;
  const busiest = await db.clauseVote.groupBy({ by: ["clauseId"], where: { user: { verifiedAt: { not: null } }, bill: { track: "gazetted", stage: { in: ["gazetted", "public_input", "committee"] } } }, _count: { _all: true }, orderBy: { _count: { clauseId: "desc" } }, take: 4 });
  const ids = busiest.map((b) => b.clauseId);
  const [national, local, clauses] = ids.length ? await Promise.all([
    db.clauseVote.groupBy({ by: ["clauseId", "stance"], where: { clauseId: { in: ids }, user: { verifiedAt: { not: null } } }, _count: { _all: true } }),
    db.clauseVote.groupBy({ by: ["clauseId", "stance"], where: { clauseId: { in: ids }, user: { verifiedAt: { not: null }, region } }, _count: { _all: true } }),
    db.clause.findMany({ where: { id: { in: ids } }, select: { id: true, num: true, heading: true, bill: { select: { title: true, slug: true } } } }),
  ]) : [[], [], []];
  const pct = (rows: { clauseId: string; stance: string; _count: { _all: number } }[], id: string) => {
    const r = rows.filter((x) => x.clauseId === id), t = r.reduce((s, x) => s + x._count._all, 0);
    return { pct: t ? Math.round(((r.find((x) => x.stance === "support")?._count._all ?? 0) / t) * 100) : null, n: t };
  };
  const pulse = ids.map((id) => ({ c: clauses.find((c) => c.id === id)!, local: pct(local, id), national: pct(national, id) })).filter((p) => p.c);

  const deadlines = [
    ...draftBills.filter((b) => b.inputClosesAt && b.inputClosesAt > now).map((b) => ({ at: b.inputClosesAt!, what: `Consultation closes · ${b.title}` })),
    ...houseBills.filter((b) => b.inputClosesAt && b.inputClosesAt > now).map((b) => ({ at: b.inputClosesAt!, what: `Public input closes · ${b.title}` })),
    ...houseBills.filter((b) => b.firstReadingAt && b.firstReadingAt > now).map((b) => ({ at: b.firstReadingAt!, what: `First reading · ${b.title}` })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, 6);

  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <div className="desk-page">
      <DeskHead
        kicker={mp ? <>MP for {mp.detail}{mp.extra ? ` · ${mp.extra} caucus` : ""}</> : "Your drafts"}
        title={<>{greeting}. {needs.length ? <>{needs.length === 1 ? "One thing needs" : `${needs.length} things need`} you today.</> : "Nothing needs you today."}</>}
        figures={[{ n: sponsorOf.length, label: "drafts you sponsor" }, { n: houseBills.length, label: "bills you draft on" }, { n: rows.filter((r) => r.pending).length, label: "invitations" }]}
      />
      <div className="desk-grid">
        <div className="desk-col"><Needs items={needs} empty="Nothing is waiting for you. New suggestions, invitations and the Speaker’s decisions will appear here." /></div>
        <div className="desk-col">
          <section>
            <div className="np-head" style={{ marginBottom: 8 }}><h2>Your bills</h2><span>Drafts you work on (Track A) and gazetted bills you are appointed to draft amendments on (Track B)</span></div>
            {draftBills.length + houseBills.length === 0 && <p className="need-empty">You are not working on any bills yet.</p>}
            {draftBills.map((b) => {
              const role = mine.find((m) => m.slug === b.slug)?.role ?? "";
              return (
                <article key={b.id} className="mybill panel">
                  <div className="mybill-top"><span className="kicker">Track A · {stageLabel(b.stage, "draft")}</span><span className="muted">{ROLE[role]} · {b.visibility === "public" ? "public" : "private"} · v{b.currentVersion}</span></div>
                  <h3><Link href={`/drafts/${b.slug}`}>{b.title}</Link></h3>
                  <div className="mybill-row">
                    <StageRail stages={DRAFT_STAGES.map((s) => s.label)} current={stageIndex(b.stage, "draft")} labels={false} compact />
                    <Fingerprint bars={fp.get(b.id) ?? []} height={26} className="mini" />
                    <p className="mybill-next"><b>Next:</b> {nextDraftStep(b.stage, b.gazettementRequests[0]?.status)}</p>
                  </div>
                </article>
              );
            })}
            {houseBills.map((b) => (
              <article key={b.id} className="mybill panel">
                <div className="mybill-top"><span className="kicker" style={{ color: "var(--blue)" }}>Track B · {stageLabel(b.stage)}</span><span className="muted">{b.committee}</span></div>
                <h3><Link href={`/drafting/${b.slug}`}>{b.title}</Link></h3>
                <div className="mybill-row">
                  <StageRail stages={HOUSE_STAGES.map((s) => s.label)} current={stageIndex(b.stage)} labels={false} compact />
                  <Fingerprint bars={fp.get(b.id) ?? []} height={26} className="mini" />
                  <p className="mybill-next"><Link href={`/business/brief/${b.slug}`}>Briefing pack</Link> · <b>Next:</b> {b._count.changeRequests ? `${b._count.changeRequests} change request${b._count.changeRequests === 1 ? "" : "s"} before the committee` : "Turn citizen proposals into change requests"}</p>
                </div>
              </article>
            ))}
          </section>
          {pulse.length > 0 && (
            <Panel title={`Regional pulse · ${region}`} sub={`How verified people in ${region} voted on the most-discussed clauses, against the national result. Constituencies are not recorded for citizens, so this is regional.`}>
              <div className="pulse">
                {pulse.map((p) => (
                  <div key={p.c.id} className="pulse-row">
                    <div><b>Clause {p.c.num}.</b> {p.c.heading}<span className="sub">{p.c.bill.title}</span></div>
                    <div className="pair">
                      <span>{region}</span><Meter pct={p.local.n >= 10 ? p.local.pct ?? 0 : 0} tone="ink" label={`${region} support`} /><b>{p.local.n >= 10 && p.local.pct != null ? `${p.local.pct}%` : "—"}</b>
                      <span>National</span><Meter pct={p.national.pct ?? 0} tone="green" label="National support" /><b>{p.national.pct != null ? `${p.national.pct}%` : "—"}</b>
                    </div>
                  </div>
                ))}
              </div>
              <p className="panel-sub">Share who support the clause as it stands. Regional figures from fewer than ten people are withheld.</p>
            </Panel>
          )}
        </div>
        <div className="desk-col">
          <Panel title="Deadlines">
            {deadlines.length ? <ol className="when">{deadlines.map((d) => <li key={d.what}><b>{fmtDate(d.at)}</b> · {d.what}</li>)}</ol> : <p className="panel-sub">No dates coming up.</p>}
          </Panel>
          {mp && await (async () => { const w = await whipsFor(user); return w.caucus && w.notices.length ? <Panel title={`Whip notices · ${w.caucus} caucus`} sub="From your caucus leadership. Seen only by the caucus."><div className="kv">{w.notices.slice(0, 4).map((n) => <div key={n.id}><span>{n.text}</span><b className="muted" style={{ fontWeight: 400 }}>{n.weekOf}</b></div>)}</div></Panel> : null; })()}
          {mp && <GiveNotice bills={[...draftBills.filter((b) => b.visibility === "public"), ...houseBills].map((b) => ({ slug: b.slug, title: b.title }))} mine={(await listNotices({ byId: user.id })).slice(0, 6)} />}
          <DraftsHome canStart={canStart} />
        </div>
      </div>
    </div>
  );
}

function nextDraftStep(stage: string, request?: string) {
  if (request === "returned") return "fix the pack and resubmit";
  if (stage === "drafting") return "invite co-sponsors, then open it to citizens";
  if (stage === "consultation") return "read the responses and write the consultation report";
  if (stage === "readiness") return "sign off the text and request gazettement";
  if (stage === "gazettement_requested") return "waiting for the Clerk and the Speaker";
  return "—";
}

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canRecordHouseSteps } from "@/lib/permissions";
import { clerkOffice } from "@/lib/queries";
import { openaiConfigured } from "@/lib/ai/openai";
import { gazettementQueue } from "@/lib/services/gazettement";
import { GAZETTE_NOTICE_DAYS, stageIndex } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { DeskHead, Needs, Panel, age, type Need } from "@/components/Desk";
import { ClerkOfficeView } from "./ClerkOffice";

export const metadata: Metadata = { title: "Clerk's Office" };
export const dynamic = "force-dynamic";

const FIRST = stageIndex("first_reading");
const DAY = 86_400_000;

export default async function Clerk({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/clerk");
  if (!canRecordHouseSteps(user)) notFound();
  const initial = tab === "intake" || tab === "accounts" || tab === "gazettement" ? tab : "bills";
  const [data, requests] = await Promise.all([clerkOffice(), gazettementQueue()]);
  const now = new Date();

  const needs: Need[] = [];
  for (const b of data.bills) {
    if (b.firstReadingAt && new Date(b.firstReadingAt) < now && b.stageIndex < FIRST)
      needs.push({ id: `fr-${b.slug}`, tone: "red", kind: "Statutory date passed", age: `since ${fmtDate(b.firstReadingAt)}`, title: <>Record the first reading of the {b.title}</>, body: "First reading was set for this date but no step has been recorded. Until it is, the bill’s public page shows the wrong stage.", actions: <Link className="btn primary sm" href="/clerk?tab=bills">Record step</Link> });
    if (b.stageIndex <= 1 && !b.inputClosesAt)
      needs.push({ id: `win-${b.slug}`, tone: "gold", kind: "Public input", title: <>Set the public input window for the {b.title}</>, body: "Citizens cannot take part until the window is set.", actions: <Link className="btn primary sm" href="/clerk?tab=bills">Set window</Link> });
  }
  for (const r of requests.open) {
    if (r.status === "approved")
      needs.push({ id: `gn-${r.id}`, tone: "red", kind: "Gazettement", age: r.decidedAt ? age(r.decidedAt, now) : undefined, title: <>{r.bill.title}: record the Gazette notice</>, body: `The Speaker approved it${r.decidedAt ? ` on ${fmtDate(r.decidedAt)}` : ""}. Record the notice once the Gazette is out.`, actions: <Link className="btn primary sm" href="/clerk?tab=gazettement">Record notice</Link> });
    else if (!r.clerkCheckedAt)
      needs.push({ id: `ck-${r.id}`, tone: "gold", kind: "Gazettement request", age: age(r.createdAt, now), title: <>Check the pack for the {r.bill.title}</>, body: `Version ${r.frozenVersion} is frozen while the request is open.`, actions: <Link className="btn primary sm" href="/clerk?tab=gazettement">Check pack</Link> });
    else if (!r.committeeAdvice)
      needs.push({ id: `adv-${r.id}`, tone: "gold", kind: "Gazettement request", age: age(r.createdAt, now), title: <>Record committee advice on the {r.bill.title}</>, body: "The Speaker cannot decide until the advice of the Committee on Private Members’ Bills is recorded.", actions: <Link className="btn primary sm" href="/clerk?tab=gazettement">Record advice</Link> });
  }
  const atRisk = needs.filter((n) => n.tone === "red").length;
  const mps = data.affiliations.filter((a) => a.kind === "mp").length;
  const clock = data.bills.filter((b) => b.stageIndex < FIRST && b.gazettedAt).map((b) => ({ ...b, earliest: b.urgent ? new Date(b.gazettedAt!) : new Date(new Date(b.gazettedAt!).getTime() + GAZETTE_NOTICE_DAYS * DAY) }));

  return (
    <div className="desk-page">
      <DeskHead
        kicker={<>Clerk’s Office · {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</>}
        title={needs.length ? <>The record is up to date, except {needs.length === 1 ? "one item" : `${needs.length} items`}.</> : "The record is up to date."}
        figures={[{ n: data.bills.length, label: "bills on the register" }, { n: atRisk, label: "dates at risk", tone: atRisk ? "red" : undefined }, { n: requests.open.length, label: "gazettement requests" }, { n: mps, label: "verified Members" }]}
      />
      <div className="desk-grid">
        <div className="desk-col"><Needs items={needs} empty="Nothing is overdue. Every recorded step matches the House’s timetable." /></div>
        <div className="desk-col"><ClerkOfficeView key={initial} data={data} requests={requests} initialTab={initial} aiReady={openaiConfigured()} /></div>
        <div className="desk-col">
          <Panel title="Statutory clock" sub={`First reading comes at least ${GAZETTE_NOTICE_DAYS} clear days after the Gazette, unless certified urgent.`}>
            {clock.length ? <div className="kv">{clock.map((b) => (
              <div key={b.slug}><span><Link href={`/bills/${b.slug}`} style={{ color: "var(--ink)" }}>{b.title.replace(/, \d{4}$/, "")}</Link><span className="sub muted" style={{ display: "block", fontSize: 11 }}>{b.urgent ? "Certified urgent" : `Input ${b.inputClosesAt ? `closes ${fmtDate(b.inputClosesAt)}` : "window not set"}`}</span></span><b className={b.earliest <= now ? "ok-t" : ""}>{b.earliest <= now ? "Eligible" : `From ${fmtDate(b.earliest)}`}</b></div>
            ))}</div> : <p className="panel-sub">No bill is waiting for first reading.</p>}
          </Panel>
          <Panel title="Recent gazettement decisions">
            {requests.recent.length ? <div className="kv">{requests.recent.slice(0, 5).map((r) => <div key={r.id}><span>{r.title}</span><b className={r.status === "published" ? "ok-t" : r.status === "declined" ? "bad-t" : "warn-t"}>{r.status}</b></div>)}</div> : <p className="panel-sub">None yet.</p>}
          </Panel>
          <Panel dark title="Everything here is public">
            <p style={{ fontSize: 12, margin: 0 }}>Each step, notice and verification you record appears on the bill’s page and in the <Link href="/audit">audit log</Link>, with your office as its source.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

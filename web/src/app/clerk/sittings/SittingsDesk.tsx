"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { SittingRow } from "@/lib/services/sittings";
import { ITEM_KIND_LABEL, OUTCOME_TEXT, PAPER_KIND_LABEL } from "@/lib/sittings-shared";
import { HOUSE_STAGES, stageIndex, stageLabel } from "@/lib/domain";
import { useToast } from "@/components/Toaster";
import * as A from "@/app/desk-actions";
import { DocPreview } from "@/components/DocEditor";

type Bill = { slug: string; title: string; stage: string; authenticatedAt: string | null; assentedAt: string | null; actNumber: string | null };
type R = { ok: true } | { ok: false; error: string } | { ok: true; data: unknown };
const long = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function SittingsDesk({ sittings, selectedId, bills, today, admitted = [], statement = null }: { sittings: SittingRow[]; selectedId: string | null; bills: Bill[]; today: string; admitted?: { id: string; kind: string; title: string; by: string }[]; statement?: { weekOf: string; body: string } | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<R>, ok?: string) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error); if (ok) toast(ok, "check"); router.refresh(); });
  const sel = sittings.find((s) => s.id === selectedId) ?? null;
  const [newDate, setNewDate] = useState("");
  const [meeting, setMeeting] = useState(sittings[0]?.meeting ?? "");
  const [item, setItem] = useState({ kind: "bill", billSlug: "", stage: "", title: "", detail: "" });
  const [paper, setPaper] = useState({ kind: "committee_report", billSlug: "", title: "", laidBy: "" });
  const [assent, setAssent] = useState<Record<string, { at: string; act: string }>>({});
  const bill = bills.find((b) => b.slug === item.billSlug);
  const nextStages = bill ? HOUSE_STAGES.filter((_, i) => i > stageIndex(bill.stage)) : [];
  const past = sel ? sel.date <= today : false;
  const published = !!sel?.orderPaperPublishedAt, closed = !!sel?.votesPublishedAt;
  const upcoming = sittings.filter((s) => s.date >= today).reverse(), earlier = sittings.filter((s) => s.date < today);

  return (
    <div className="desk-grid sit-grid">
      <aside className="desk-col">
        <section className="panel">
          <h2 className="eyebrow">Add a sitting</h2>
          <div className="field" style={{ marginTop: -6 }}>
            <label htmlFor="sd">Date</label><input id="sd" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            <label htmlFor="sm">Meeting</label><input id="sm" type="text" value={meeting} onChange={(e) => setMeeting(e.target.value)} placeholder="e.g. Third Meeting, Second Session" />
          </div>
          <button className="btn primary sm" style={{ marginTop: 10 }} disabled={pending || !newDate} onClick={() => run(async () => { const r = await A.createSittingAction({ date: newDate, meeting }); if (r.ok) router.push(`/clerk/sittings?s=${newDate}`); return r; }, "Sitting added")}>Add sitting</button>
        </section>
        <section className="panel sit-list">
          <h2 className="eyebrow">Calendar</h2>
          {[["Ahead", upcoming], ["Earlier", earlier]].map(([label, list]) => (list as SittingRow[]).length > 0 && (
            <div key={label as string}>
              <p className="sit-group">{label as string}</p>
              {(list as SittingRow[]).map((s) => (
                <Link key={s.id} href={`/clerk/sittings?s=${s.date}`} className={`sit-row ${s.id === selectedId ? "on" : ""}`}>
                  <b>{long(s.date)}</b>
                  <span className={`st ${s.votesPublishedAt ? "amended" : s.orderPaperPublishedAt ? "debated" : s.status === "cancelled" ? "conflict" : "settled"}`}>{s.votesPublishedAt ? "Recorded" : s.orderPaperPublishedAt ? "Order Paper out" : s.status === "cancelled" ? "Cancelled" : "Draft"}</span>
                </Link>
              ))}
            </div>
          ))}
          {!sittings.length && <p className="panel-sub">No sittings yet. Add the first one above.</p>}
        </section>
      </aside>

      <section className="desk-col">
        {error && <div className="err" role="alert">{error}</div>}
        {!sel ? <p className="need-empty">Add a sitting to start its Order Paper.</p> : (
          <>
            <div className="sit-head panel">
              <div>
                <span className="kicker" style={{ margin: 0 }}>{sel.meeting || "Sitting of Parliament"}</span>
                <h2 className="serif" style={{ font: "400 26px/1.2 var(--serif)", margin: "2px 0 4px" }}>{long(sel.date)}</h2>
                <span className="muted" style={{ fontSize: 12.5 }}>{published ? `Order Paper published ${new Date(sel.orderPaperPublishedAt!).toLocaleDateString("en-GB")}` : "Order Paper in draft"}{closed ? " · Votes and Proceedings published" : ""}</span>
              </div>
              <div className="sit-head-actions">
                <select aria-label="Sitting status" value={sel.status} disabled={pending || closed} onChange={(e) => run(() => A.updateSittingAction(sel.id, { status: e.target.value }), "Status saved")}>
                  {["scheduled", "held", "adjourned", "cancelled"].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
                </select>
                <Link className="btn sm" href={`/sittings/${sel.date}`}>Public page</Link>
                {!published && <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.publishOrderPaperAction(sel.id), "Order Paper published. Followers of each bill were told.")}>Publish Order Paper</button>}
                {published && past && !closed && <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.publishVotesAction(sel.id), "Votes and Proceedings published")}>Publish Votes and Proceedings</button>}
              </div>
            </div>

            <section className="panel">
              <div className="panel-head"><div><h2 className="eyebrow">{past && published ? "Votes and Proceedings" : "Order Paper"}</h2><p className="panel-sub">{past && published ? "Record what happened to each item. A bill marked taken moves to its new stage, dated this sitting." : "The day’s business, in order."}</p></div></div>
              <ol className="op-list">
                {sel.items.map((it, i) => (
                  <li key={it.id} className={`op-item ${it.outcome}`}>
                    <span className="op-n">{i + 1}</span>
                    <div className="op-main">
                      <span className="op-kind">{ITEM_KIND_LABEL[it.kind] ?? it.kind}{it.stage ? ` · ${stageLabel(it.stage)}` : ""}</span>
                      <p className="op-title">{it.bill ? <Link href={`/bills/${it.bill.slug}`}>{it.title}</Link> : it.title}</p>
                      {it.detail && <p className="op-detail">{it.detail}</p>}
                      {it.outcome !== "pending" && <p className={`op-outcome ${it.outcome}`}>{OUTCOME_TEXT[it.outcome]}{it.outcomeNote ? ` · ${it.outcomeNote}` : ""}</p>}
                    </div>
                    <div className="op-actions">
                      {past && published && !closed && it.outcome === "pending" && it.kind !== "prayers" && it.kind !== "announcements" ? (
                        <select aria-label={`What happened to ${it.title}`} defaultValue="" disabled={pending} onChange={(e) => { const v = e.target.value; if (!v) return; const note = v === "taken" ? "" : (window.prompt("Note for the record (optional)") ?? ""); run(() => A.recordOutcomeAction(it.id, { outcome: v, note }), v === "taken" && it.stage ? `${stageLabel(it.stage)} recorded on the bill` : "Recorded"); }}>
                          <option value="">Record…</option><option value="taken">Taken</option><option value="deferred">Deferred</option><option value="not_reached">Not reached</option><option value="withdrawn">Withdrawn</option>
                        </select>
                      ) : !published && (
                        <>
                          <button className="ask-icon" aria-label="Move up" disabled={pending || i === 0} onClick={() => run(() => A.moveItemAction(it.id, -1))}>↑</button>
                          <button className="ask-icon" aria-label="Move down" disabled={pending || i === sel.items.length - 1} onClick={() => run(() => A.moveItemAction(it.id, 1))}>↓</button>
                          <button className="ask-icon" aria-label="Remove" disabled={pending} onClick={() => run(() => A.removeItemAction(it.id))}>×</button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              {!closed && (
                <div className="op-add">
                  <div className="eyebrow" style={{ marginTop: 14 }}>Add business</div>
                  <div className="op-add-row">
                    <select aria-label="Kind" value={item.kind} onChange={(e) => setItem({ ...item, kind: e.target.value })}>
                      {Object.entries(ITEM_KIND_LABEL).filter(([k]) => k !== "prayers").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    {item.kind === "bill" ? (
                      <>
                        <select aria-label="Bill" value={item.billSlug} onChange={(e) => setItem({ ...item, billSlug: e.target.value, stage: "" })}>
                          <option value="">Choose a bill…</option>{bills.filter((b) => !["passed", "assent"].includes(b.stage)).map((b) => <option key={b.slug} value={b.slug}>{b.title} · now {stageLabel(b.stage)}</option>)}
                        </select>
                        <select aria-label="Stage" value={item.stage} onChange={(e) => setItem({ ...item, stage: e.target.value })} disabled={!bill}>
                          <option value="">Stage…</option>{nextStages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                        </select>
                      </>
                    ) : <input aria-label="Title" type="text" value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} placeholder="Title, e.g. Statement on flooding in Accra" />}
                  </div>
                  <input aria-label="Detail" type="text" value={item.detail} onChange={(e) => setItem({ ...item, detail: e.target.value })} placeholder="Detail (optional): who moves it, which Minister answers…" style={{ width: "100%", marginTop: 6 }} />
                  <button className="btn sm" style={{ marginTop: 8 }} disabled={pending} onClick={() => run(async () => { const r = await A.addItemAction(sel.id, item); if (r.ok) setItem({ kind: item.kind, billSlug: "", stage: "", title: "", detail: "" }); return r; }, "Added to the Order Paper")}>Add to the Order Paper</button>
                </div>
              )}
            </section>
            <section className="panel">
              <h2 className="eyebrow">Hansard</h2>
              <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem("h") as HTMLInputElement).value; run(() => A.updateSittingAction(sel.id, { hansardUrl: v }), "Hansard link saved"); }}>
                <input name="h" type="url" defaultValue={sel.hansardUrl ?? ""} placeholder="https://… link to the Official Report for this sitting" style={{ flex: 1 }} aria-label="Hansard link" />
                <button className="btn sm" disabled={pending}>Save</button>
              </form>
            </section>
          </>
        )}
      </section>

      <aside className="desk-col">
        {statement && (
          <section className="panel">
            <h2 className="eyebrow">Business statement · week of {statement.weekOf}</h2>
            <details><summary className="panel-sub" style={{ cursor: "pointer" }}>Agreed by the Business Committee. Read it while building the Order Papers.</summary><DocPreview body={statement.body} /></details>
          </section>
        )}
        {admitted.length > 0 && (
          <section className="panel">
            <h2 className="eyebrow">Admitted by the Speaker</h2>
            <p className="panel-sub" style={{ marginTop: -4 }}>Notices ready for an Order Paper.</p>
            {admitted.map((n) => {
              const onPaper = !!sel?.items.some((i) => i.title === n.title);
              return (
                <div key={n.id} className="after">
                  <span className="op-kind">{n.kind} · {n.by}</span><span className="serif">{n.title}</span>
                  {sel && !published && <button className="btn sm" disabled={pending || onPaper} onClick={() => run(() => A.addItemAction(sel.id, { kind: n.kind === "motion" ? "motion" : n.kind === "question" ? "question" : "statement", title: n.title, detail: `Notice given by ${n.by}` }), "Added to the Order Paper")}>{onPaper ? "On this Order Paper" : "Add to this sitting"}</button>}
                </div>
              );
            })}
          </section>
        )}
        <section className="panel">
          <h2 className="eyebrow">Lay a paper</h2>
          <div className="field" style={{ marginTop: -6 }}>
            <label htmlFor="pk">Paper</label>
            <select id="pk" value={paper.kind} onChange={(e) => setPaper({ ...paper, kind: e.target.value })}>{Object.entries(PAPER_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <label htmlFor="pb">Bill</label>
            <select id="pb" value={paper.billSlug} onChange={(e) => setPaper({ ...paper, billSlug: e.target.value })}><option value="">None</option>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select>
            <label htmlFor="pt">Title</label><input id="pt" type="text" value={paper.title} onChange={(e) => setPaper({ ...paper, title: e.target.value })} placeholder="Report of the Committee on …" />
            <label htmlFor="pl">Laid by</label><input id="pl" type="text" value={paper.laidBy} onChange={(e) => setPaper({ ...paper, laidBy: e.target.value })} placeholder="Chair of the Committee" />
          </div>
          <p className="panel-sub">{sel ? `Laid at the sitting of ${long(sel.date)}.` : "Choose a sitting first."} A committee report moves its bill to Report laid.</p>
          <button className="btn sm" disabled={pending || !sel} onClick={() => run(() => A.layPaperAction({ ...paper, sittingId: sel!.id, laidAt: sel!.date }), "Paper laid")}>Lay paper</button>
          {sel && sel.papers.length > 0 && <div className="kv" style={{ marginTop: 10 }}>{sel.papers.map((p) => <div key={p.id}><span>{PAPER_KIND_LABEL[p.kind]}: {p.title}</span><b>{p.laidBy}</b></div>)}</div>}
        </section>
        <section className="panel">
          <h2 className="eyebrow">After passage</h2>
          <p className="panel-sub" style={{ marginTop: -4 }}>Authenticate the passed text, then record assent and the Act’s number.</p>
          {bills.filter((b) => b.stage === "passed" || (b.stage === "assent" && b.actNumber)).map((b) => (
            <div key={b.slug} className="after">
              <b className="serif">{b.title}</b>
              {b.actNumber ? <span className="ok-t">Assented · {b.actNumber}</span>
                : !b.authenticatedAt ? <button className="btn sm" disabled={pending} onClick={() => run(() => A.authenticateBillAction(b.slug), "Authenticated for assent")}>Authenticate passed text</button>
                : (
                  <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                    <input type="date" aria-label="Assent date" value={assent[b.slug]?.at ?? ""} onChange={(e) => setAssent({ ...assent, [b.slug]: { at: e.target.value, act: assent[b.slug]?.act ?? "" } })} />
                    <input type="text" aria-label="Act number" placeholder="Act 1120" value={assent[b.slug]?.act ?? ""} onChange={(e) => setAssent({ ...assent, [b.slug]: { act: e.target.value, at: assent[b.slug]?.at ?? "" } })} style={{ width: 100 }} />
                    <button className="btn primary sm" disabled={pending} onClick={() => run(() => A.recordAssentAction(b.slug, { assentedAt: assent[b.slug]?.at ?? "", actNumber: assent[b.slug]?.act ?? "" }), "Assent recorded")}>Record assent</button>
                  </div>
                )}
              <Link href={`/bills/${b.slug}/marshalled`} className="panel-sub">Marshalled list of amendments</Link>
            </div>
          ))}
          {!bills.some((b) => b.stage === "passed" || b.actNumber) && <p className="panel-sub">No passed bill is waiting.</p>}
        </section>
        <section className="panel">
          <h2 className="eyebrow">Consideration Stage</h2>
          <p className="panel-sub" style={{ marginTop: -4 }}>Each bill’s marshalled list of the committee’s amendments, in clause order.</p>
          <div className="kv">{bills.filter((b) => ["report_laid", "second_reading", "consideration"].includes(b.stage)).map((b) => <div key={b.slug}><Link href={`/bills/${b.slug}/marshalled`}>{b.title}</Link><b>{stageLabel(b.stage)}</b></div>)}</div>
        </section>
      </aside>
    </div>
  );
}

"use client";
import { LegalEditor } from "@/components/LegalEditor";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { QueueItem } from "@/lib/queries";
import { CR_STATUS_LABEL, OUTCOME_LABEL, PROPOSAL_STATUS_LABEL, cap } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { decide } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { Diff } from "@/components/Diff";
import { Flags } from "@/components/Flags";
import { useToast } from "@/components/Toaster";
import { Split } from "@/components/viz";

const waitDays = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

type Outcome = "adopted" | "adopted_with_edits" | "not_adopted";

function worst(q: QueueItem) {
  return q.flags.some((f) => f.level === "conflict") ? "red" : q.flags.some((f) => f.level === "warning") ? "gold" : "green";
}

const today = () => new Date().toISOString().slice(0, 10);

type Votes = Record<string, { support: number; oppose: number; unsure: number }>;

export function MergePanel({ queue, userId, initialCode, asClerk, committees, votes = {} }: { queue: QueueItem[]; userId: string; initialCode?: string; asClerk: boolean; committees: string[]; votes?: Votes }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<"open" | "decided">(initialCode && queue.find((q) => q.code === initialCode)?.status !== "open" ? "decided" : "open");
  const list = queue.filter((q) => (tab === "open" ? q.status === "open" : q.status !== "open"));
  const [code, setCode] = useState<string | undefined>(initialCode ?? list[0]?.code);
  const [detail, setDetail] = useState(!!initialCode);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reason, setReason] = useState("");
  const [finalText, setFinalText] = useState("");
  const [sitting, setSitting] = useState(today());
  const [sheet, setSheet] = useState(false);
  const [pending, start] = useTransition();
  const cr = queue.find((q) => q.code === code) ?? list[0];

  useEffect(() => { setOutcome(null); setReason(""); setFinalText(cr?.newText ?? ""); }, [cr?.code]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.body.classList.toggle("has-mbar", detail);
    document.body.classList.toggle("sheet-open", sheet);
    document.body.classList.toggle("sheet-side", sheet);
    return () => document.body.classList.remove("has-mbar", "sheet-open", "sheet-side");
  }, [detail, sheet]);

  const counts = { open: queue.filter((q) => q.status === "open").length, decided: queue.filter((q) => q.status !== "open").length };
  const pick = (c: string) => { setCode(c); setDetail(true); window.scrollTo(0, 0); };
  const sup = cr ? cr.linked.reduce((s, p) => s + p.supportCount, 0) : 0;
  const own = cr?.authorId === userId;

  const record = () => {
    if (!cr || !outcome) return;
    if (reason.trim().length < 10) return toast("A public reason is required for every decision", "info");
    start(async () => {
      if (!sitting) return toast("Enter the date of the committee sitting", "info");
      const r = await decide({ crCode: cr.code, outcome, reason, finalText, billSlug: cr.billSlug, sittingDate: sitting });
      if (!r.ok) return toast(r.error, "info");
      toast(outcome === "not_adopted" ? `${cr.code} not adopted. ${fmtNum(r.data.supporters)} supporter${r.data.supporters === 1 ? "" : "s"} will see the reason.` : `Merged into v${r.data.version}. ${fmtNum(r.data.supporters)} supporter${r.data.supporters === 1 ? "" : "s"} will see the decision.`, outcome === "not_adopted" ? "x" : "merge");
      setTab("decided");
      router.refresh();
    });
  };

  const [view, setView] = useState<"tracked" | "sides">("tracked");
  const CHECK_LABEL: Record<string, string> = { green: "Checks clear", gold: "Checks: points to consider", red: "Checks: possible conflict" };
  const OPTS = [
    { o: "adopted" as const, mark: "✓", t: "Adopt", d: "Merge the amendment as written" },
    { o: "adopted_with_edits" as const, mark: "✎", t: "Adopt with amendments", d: "The committee settles the final wording" },
    { o: "not_adopted" as const, mark: "✕", t: "Not adopted", d: "The clause stays as it is" },
  ];
  const fmtSitting = (d: string) => d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "a date to choose";

  return (
    <>
      <div className={`ws ws-merge am ${detail ? "m-detail" : ""}`}>
        <aside className="ws-left am-docket" aria-label="Change requests">
          <div className="am-k">The docket</div>
          <div className="am-tabs" role="tablist">
            {(["open", "decided"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => { setTab(t); setCode(queue.find((q) => (t === "open" ? q.status === "open" : q.status !== "open"))?.code); }}>{t === "open" ? "To decide" : "Decided"} <b>{counts[t]}</b></button>)}
          </div>
          {list.length ? list.map((q, i) => {
            const w = waitDays(q.createdAt), sp = q.linked.reduce((s2, p) => s2 + p.supportCount, 0);
            return (
              <div key={q.code}>
                {(i === 0 || list[i - 1].billTitle !== q.billTitle) && <div className="am-bill">{q.billTitle}</div>}
                <div className={`am-item ${q.code === cr?.code ? "on" : ""}`} onClick={() => pick(q.code)} role="button" tabIndex={0} aria-current={q.code === cr?.code ? "true" : undefined} onKeyDown={(e) => e.key === "Enter" && pick(q.code)}>
                  <div className="am-item-top"><code>{q.code}</code><i className={`am-dot ${worst(q)}`} title={CHECK_LABEL[worst(q)]} /><span className="spacer" />{q.status === "open" ? <span className={w >= 7 ? "am-late" : ""}>{w === 0 ? "today" : `${w} day${w === 1 ? "" : "s"}`}</span> : <span className={`am-st ${q.status}`}>{CR_STATUS_LABEL[q.status]}</span>}</div>
                  <div className="am-item-t">{q.title}</div>
                  <div className="am-item-m">Clause {q.clauseNum} · {q.author}{sp ? <> · <b>{fmtNum(sp)}</b> supporters</> : null}</div>
                </div>
              </div>
            );
          }) : <p className="am-none">{tab === "open" ? "Nothing waits for a decision." : "No decisions yet."}</p>}
        </aside>

        <section className="ws-main am-main">
          {!cr ? <p className="dr-quiet" style={{ marginTop: 40 }}>Select a change request.</p> : (
            <>
              <button className="m-back m-only" onClick={() => setDetail(false)}><Icon name="back" size={18} /> The docket</button>
              <header className="am-head">
                <div className="am-head-k"><code>{cr.code}</code><span className={`am-st ${cr.status}`}>{CR_STATUS_LABEL[cr.status]}</span><span>Opened {fmtDate(cr.createdAt)}</span></div>
                <h1>{cr.title}</h1>
                <p><Link href={`/bills/${cr.billSlug}`}>{cr.billTitle}</Link> · Clause {cr.clauseNum}, <em>{cr.clauseHeading}</em></p>
              </header>

              <section className="am-doc">
                <div className="am-doc-bar">
                  <span className="am-k">The amendment</span>
                  <span className="am-seg" role="tablist">
                    <button role="tab" aria-selected={view === "tracked"} className={view === "tracked" ? "on" : ""} onClick={() => setView("tracked")}>Tracked</button>
                    <button role="tab" aria-selected={view === "sides"} className={view === "sides" ? "on" : ""} onClick={() => setView("sides")}>Side by side</button>
                  </span>
                </div>
                {view === "tracked"
                  ? <div className="am-sheet"><Diff from={cr.oldText} to={cr.newText} /></div>
                  : <div className="am-sides"><div><span className="am-k">As gazetted</span><p>{cr.oldText}</p></div><div><span className="am-k">As amended</span><p>{cr.newText || <em>The clause is deleted.</em>}</p></div></div>}
              </section>
              {cr.stale && <div className="flag warning" style={{ marginTop: 10 }}><Icon name="alert" /><div><b>The clause has changed since this request was opened</b>It can only be marked not adopted, or the drafter can open a fresh request on the current text.</div></div>}

              <section className="am-memo">
                <span className="am-k">From the drafter</span>
                <p>{cr.rationale}</p>
                <span className="am-sign">{cr.author}, {cr.authorRole}</span>
              </section>

              {votes[cr.clauseId] && (() => { const v = votes[cr.clauseId], t = v.support + v.oppose + v.unsure || 1; return (
                <section className="am-said">
                  <span className="am-k">The public on clause {cr.clauseNum} as it stands</span>
                  <Split parts={[{ n: v.support, tone: "green", label: "Support" }, { n: v.unsure, tone: "grey", label: "Unsure" }, { n: v.oppose, tone: "red", label: "Oppose" }]} />
                  <div className="said-key"><span><b>{Math.round((v.support / t) * 100)}%</b> support</span><span><b>{Math.round((v.unsure / t) * 100)}%</b> unsure</span><span><b>{Math.round((v.oppose / t) * 100)}%</b> oppose</span><span className="faint">{fmtNum(t)} verified votes</span></div>
                </section>); })()}

              <div className="m-only" style={{ marginTop: 16 }}>
                <div className="section-title"><span className="ai-mark"><Icon name="spark" size={13} /> Checks</span></div>
                <Flags flags={cr.flags} engine={cr.checkEngine} model={cr.checkModel} />
                <button className="btn" style={{ width: "100%", marginTop: 10, height: 42 }} onClick={() => setSheet(true)}><Icon name="users" size={15} /> {cr.linked.length} linked proposal{cr.linked.length === 1 ? "" : "s"} · {fmtNum(sup)} supporters</button>
              </div>

              {cr.status === "open" ? (
                own ? <p className="am-own"><b>You drafted this change request.</b> The committee’s chair, or the Clerk recording the committee’s decision, must decide it.</p> : (
                <section className="am-decide">
                  <h2 id="decisionTitle" style={{ scrollMarginTop: 70 }}><span className="am-k">The committee’s decision</span></h2>
                  <div className="am-opts" role="radiogroup" aria-label="Decision">
                    {OPTS.map((x) => (
                      <button key={x.o} role="radio" aria-checked={outcome === x.o} className={`am-opt ${x.o}${outcome === x.o ? " on" : ""}`} disabled={cr.stale && x.o !== "not_adopted"} onClick={() => setOutcome(x.o)}>
                        <span className="am-opt-m" aria-hidden>{x.mark}</span><b>{x.t}</b><span>{x.d}</span>
                      </button>
                    ))}
                  </div>
                  {outcome === "adopted_with_edits" && <div style={{ marginTop: 14 }}><LegalEditor value={finalText} onChange={setFinalText} base={cr.oldText} clauseNum={cr.clauseNum} label="Final wording" rows={5} /></div>}
                  {outcome && (
                    <div className="am-record">
                      <div className="am-record-row">
                        <label htmlFor="sitting" className="am-k">{asClerk ? "Sitting that took this decision" : "Committee sitting"}</label>
                        <input id="sitting" type="date" max={today()} value={sitting} onChange={(e) => setSitting(e.target.value)} />
                        {asClerk && <span className="am-note">The Clerk records the committee’s decision. The record names the committee and this sitting.</span>}
                      </div>
                      <label htmlFor="am-reason" className="am-k">The public reason</label>
                      <textarea id="am-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={outcome === "not_adopted" ? "e.g. The current wording already addresses this because…" : "e.g. Adopted to align the clause with…"} autoFocus />
                      <span className="am-note">Published in the decision log and sent to {fmtNum(sup)} supporter{sup === 1 ? "" : "s"} of the linked proposals.</span>
                    </div>
                  )}
                  <div className="dr-bar ws-actions am-bar">
                    <span className="dr-bar-msg">{outcome ? <>To be recorded: <b>{OPTS.find((x) => x.o === outcome)!.t}</b>, at the sitting of {fmtSitting(sitting)}{reason.trim().length < 10 ? ". Write the public reason." : "."}</> : <>Choose the committee’s decision.</>}</span>
                    <button className={`btn ${outcome === "not_adopted" ? "danger" : "primary"}`} id="recordD" disabled={pending || !outcome} onClick={record}>{pending ? <span className="spinner" /> : <Icon name={outcome === "not_adopted" ? "x" : "merge"} size={15} />} Record the decision</button>
                  </div>
                </section>)
              ) : cr.decision && (
                <section className={`am-decided ${cr.decision.outcome}`}>
                  <span className="am-stamp">{OUTCOME_LABEL[cr.decision.outcome]}</span>
                  <blockquote>{cr.decision.reason}</blockquote>
                  <span className="am-sign">{cr.decision.by} · {fmtDate(cr.decision.at)}</span>
                </section>
              )}
            </>
          )}
        </section>

        <aside className="ws-right dr-counsel" data-sheet="side" aria-label="Checks and citizen proposals">
          {cr && (
            <>
              <div className="sheet-head"><b>{cr.code} · evidence</b><button className="icon-btn sheet-x" onClick={() => setSheet(false)} aria-label="Close"><Icon name="x" /></button></div>
              <section className="dr-checks"><div className="dr-k"><Icon name="spark" size={12} /> Checks run by the drafter</div><Flags flags={cr.flags} engine={cr.checkEngine} model={cr.checkModel} /></section>
              <div className="dr-k dr-k-row" style={{ marginTop: 20 }}><span>Citizen proposals it answers</span><span>{fmtNum(sup)} supporter{sup === 1 ? "" : "s"}</span></div>
              <div className="dr-props">
                {cr.linked.length ? cr.linked.map((p) => (
                  <article key={p.id} className="dr-prop">
                    <div className="row"><span className={`dr-type ${p.type}`}>{cap(p.type)}</span><span className="am-pst">{PROPOSAL_STATUS_LABEL[p.status]}</span><span className="spacer" /><span className="dr-sup"><Icon name="up" size={11} /> {fmtNum(p.supportCount)}</span></div>
                    <p className="dr-reason">{p.reason}</p>
                    <span className="who" style={{ fontSize: 11.5, color: "var(--muted)" }}>{p.author}</span>
                  </article>
                )) : <p className="dr-quiet">None linked.</p>}
              </div>
              <div className="dr-k dr-k-row" style={{ marginTop: 20 }}><span>Other proposals on this clause</span><span>{cr.others.length}</span></div>
              <div className="am-others">
                {cr.others.length ? cr.others.map((p) => <div key={p.id}><span>{p.reason}</span><b>{fmtNum(p.supportCount)}</b></div>) : <p className="dr-quiet">None.</p>}
              </div>
            </>
          )}
        </aside>
      </div>
      <div className="sheet-backdrop" onClick={() => setSheet(false)} />
      {cr && (
        <nav className="mbar" aria-label="Review actions">
          <button className="btn mb-toc" onClick={() => setDetail(false)} aria-label="Back to queue"><Icon name="back" size={20} /></button>
          <button className="mb-clause" onClick={() => setSheet(true)}><small className="mb-ai"><span className={`pill ${worst(cr)}`} style={{ height: 16, padding: "0 5px" }}><Icon name={worst(cr) === "green" ? "check" : "alert"} size={10} /></span> AI · {cr.linked.length} linked · {fmtNum(sup)} supporters</small><span>{cr.code} · Clause {cr.clauseNum} {cr.clauseHeading}</span></button>
          {cr.status === "open" && !own && <button className="btn primary" onClick={() => document.getElementById("decisionTitle")?.scrollIntoView({ behavior: "smooth", block: "start" })}><Icon name="merge" size={16} /> Decide</button>}
        </nav>
      )}
    </>
  );
}

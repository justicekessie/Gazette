"use client";
import { useState } from "react";
import type { GazettementQueue } from "@/lib/services/gazettement";
import { cap } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { Icon } from "./Icon";

type Req = GazettementQueue["open"][number];
const MEMO: [string, string][] = [["policy", "Policy and principles"], ["defects", "Defects in the existing law"], ["remedy", "Remedy"], ["need", "Why it is needed"]];

/** The review pack for one Gazettement Request, as the Clerk and the Speaker see it. */
export function GazettementPack({ r }: { r: Req }) {
  const [showText, setShowText] = useState(false);
  const b = r.bill;
  const m = b.memorandum as Record<string, string | undefined>;
  return (
    <div className="pack">
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <span className="pill violet">Private member’s bill</span>
        <span className="pill outline">v{r.frozenVersion} (frozen)</span>
        <span className="faint" style={{ fontSize: 12 }}>Filed {fmtDate(r.createdAt)}</span>
      </div>
      <h3 style={{ margin: "8px 0 2px" }}>{b.title}</h3>
      <p className="muted" style={{ marginTop: 0 }}>{b.summary}</p>
      <div className="pack-section"><b>Sponsors</b>
        {b.sponsors.map((s) => <div key={s.name}>{s.name} · {s.role === "lead" ? "Lead sponsor" : "Co-sponsor"}{s.constituency && ` · ${s.constituency}`}{s.caucus && ` · ${cap(s.caucus)} caucus`} {s.signedOff ? <span className="pill green">Signed off</span> : <span className="pill red">Not signed off</span>}</div>)}
      </div>
      <div className="pack-section"><b>Explanatory memorandum</b>
        {MEMO.map(([k, l]) => <div key={k}><i>{l}.</i> {m[k] || <span className="faint">Not given.</span>}</div>)}
      </div>
      <div className="pack-section"><b>Fiscal impact</b><div>{b.fiscalImpact || <span className="faint">Not given.</span>}</div></div>
      <div className="pack-section"><b>Draftsperson’s legal opinion</b><div>{b.legalOpinion || <span className="faint">See the link.</span>}{b.legalOpinionUrl && <> <a href={b.legalOpinionUrl} target="_blank" rel="noreferrer">Open the opinion</a></>}</div></div>
      <div className="pack-section"><b>Public consultation</b>
        <div>{b.consultationHeld ? `${b.proposals} public proposals. ${b.consultationReport}` : "No public consultation was held."}</div>
      </div>
      <div className="pack-section"><b>Article 108 screen</b>
        {r.flags.length ? r.flags.map((f, i) => <div key={i} className={`flag ${f.level}`} style={{ marginTop: 4 }}><Icon name={f.level === "conflict" ? "alert" : "info"} /><div><b>Clause {f.num}, {f.heading}</b>{f.reason} <span className="faint">“{f.match}”</span></div></div>)
          : <div className="faint">Nothing flagged.</div>}
      </div>
      {r.clerkCheckedAt && <div className="pack-section"><b>Clerk’s check</b><div>Pack complete, {fmtDate(r.clerkCheckedAt)}.{r.clerkNote && ` ${r.clerkNote}`}</div></div>}
      {r.committeeAdvice && <div className="pack-section"><b>Committee on Private Members’ Bills</b><div>{r.committeeAdvice}</div></div>}
      <button className="linklike" onClick={() => setShowText(!showText)}>{showText ? "Hide" : "Read"} the frozen text ({b.clauses.length} clauses)</button>
      {showText && <div className="pack-text">{b.clauses.map((c) => <p key={c.key}><b>{c.num}. {c.heading}.</b> {c.text}</p>)}</div>}
    </div>
  );
}

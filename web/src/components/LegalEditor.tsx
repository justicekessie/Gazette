"use client";
/**
 * A clause-aware editor for the text of a law: inserts the next subsection, paragraph or subparagraph
 * marker, cross-references and defined terms; shows the structure, tracked changes against the
 * original, and checks numbering, cross-references and drafting style as you type.
 */
import { useMemo, useRef, useState } from "react";
import { useFullScreen } from "./useFullScreen";
import { crossReferences, definedTerms, nextMarker, numberingIssues, parseStructure } from "@/lib/legal-text";
import { structuralChecks } from "@/lib/ai/rules";
import { Diff } from "./Diff";
import { constitutionArticlesAction } from "@/app/law-actions";
import { constitutionCitations } from "@/lib/law-cite";

type ClauseRef = { num: number; heading: string };

export function LegalEditor({ value, onChange, base, clauses = [], clauseNum, label = "Clause text", rows = 6, id }: {
  value: string; onChange: (v: string) => void; base?: string; clauses?: ClauseRef[]; clauseNum?: number; label?: string; rows?: number; id?: string;
}) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const [view, setView] = useState<"edit" | "structure" | "changes">("edit");
  const [full, setFull] = useFullScreen();
  // The Constitution's articles, loaded the first time the citation menu is used (published text only).
  const [articles, setArticles] = useState<{ num: string; heading: string }[] | null>(null);
  const loadArticles = () => { if (articles === null) constitutionArticlesAction().then((r) => setArticles(r.ok ? r.data : [])); };
  const insert = (snippet: string, wrap = false) => {
    const el = ta.current; if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const sel = value.slice(a, b);
    const piece = wrap ? `“${sel || "term"}”` : snippet;
    const before = value.slice(0, a), after = value.slice(b);
    const pad = !wrap && before && !/\s$/.test(before) ? " " : "";
    const next = before + pad + piece + (wrap ? "" : " ") + after;
    onChange(next);
    requestAnimationFrame(() => { el.focus(); const pos = (before + pad + piece).length + (wrap ? 0 : 1); el.setSelectionRange(pos, pos); });
  };
  const pieces = useMemo(() => parseStructure(value), [value]);
  const issues = useMemo(() => {
    const out: { level: "conflict" | "warning"; text: string }[] = [];
    for (const n of numberingIssues(pieces)) out.push({ level: "warning", text: `Numbering: ${n}.` });
    for (const r of crossReferences(value, clauses.map((c) => c.num))) if (!r.ok && clauses.length) out.push({ level: "conflict", text: `Section ${r.num} does not exist in this bill.` });
    if (articles?.length) {
      const known = new Set(articles.map((a) => a.num));
      for (const c of constitutionCitations(value)) if (c.article && !known.has(c.article)) out.push({ level: "conflict", text: `The Constitution has no article ${c.article}.` });
    }
    if (clauseNum && crossReferences(value, [clauseNum]).some((r) => r.num === clauseNum)) out.push({ level: "warning", text: `This clause refers to itself as section ${clauseNum}: write “this section”.` });
    if (value.trim().length >= 15)
      for (const f of structuralChecks({ billTitle: "", clauses: [], clauseKey: "", newText: value, references: [] }).filter((f) => f.title === "Drafting style"))
        out.push({ level: "warning", text: f.explanation });
    return out;
  }, [pieces, value, clauses, clauseNum, articles]);
  const terms = definedTerms(value);
  const indent = ["", "le-1", "le-2", "le-3"];

  return (
    <div className={`legal-ed${full ? " ed-full" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? label : undefined}>
      {!full && (
        <div className="ed-cap"><span>{clauseNum ? `Clause ${clauseNum}` : "Legal text"}</span><i aria-hidden /><em>{label}</em>
          <span className="le-tabs" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === "edit"} className={view === "edit" ? "on" : ""} onClick={() => setView("edit")}>Edit</button>
          <button type="button" role="tab" aria-selected={view === "structure"} className={view === "structure" ? "on" : ""} onClick={() => setView("structure")}>Structure</button>
          {base !== undefined && <button type="button" role="tab" aria-selected={view === "changes"} className={view === "changes" ? "on" : ""} onClick={() => setView("changes")}>Tracked changes</button>}
          </span>
          <button type="button" className="ed-expand" onClick={() => { setView("edit"); setFull(true); }} title="Write with the whole screen" aria-label="Full screen">⤢</button>
        </div>
      )}
      {full && <div className="ed-full-head"><span className="ed-full-k">{clauseNum ? `Clause ${clauseNum}` : "Legal text"}</span><b>{label}</b><span className="spacer" /><span className="muted">Esc to leave</span><button type="button" className="btn sm primary" onClick={() => setFull(false)}>Done</button></div>}
      <div className="le-bar" role="toolbar" aria-label={`${label} tools`}>
        <button type="button" onClick={() => insert(nextMarker(value, 1))} title="Insert the next subsection">Subsection <b>{nextMarker(value, 1)}</b></button>
        <button type="button" onClick={() => insert(nextMarker(value, 2))} title="Insert the next paragraph">Paragraph <b>{nextMarker(value, 2)}</b></button>
        <button type="button" onClick={() => insert(nextMarker(value, 3))} title="Insert the next subparagraph">Sub-paragraph <b>{nextMarker(value, 3)}</b></button>
        {clauses.length > 0 && (
          <select aria-label="Insert a cross-reference" value="" onChange={(e) => { if (e.target.value) insert(`section ${e.target.value}`); }}>
            <option value="">Cross-reference…</option>
            {clauses.map((c) => <option key={c.num} value={c.num}>section {c.num} · {c.heading}</option>)}
          </select>
        )}
        <select aria-label="Cite the Constitution" value="" onFocus={loadArticles} onMouseDown={loadArticles} onChange={(e) => { if (e.target.value) insert(`article ${e.target.value} of the Constitution`); }}>
          <option value="">The Constitution…</option>
          {articles === null ? <option disabled>Loading…</option> : articles.length ? articles.map((a) => <option key={a.num} value={a.num}>article {a.num} · {a.heading.toLowerCase()}</option>) : <option disabled>Not yet published in the law library</option>}
        </select>
        <button type="button" onClick={() => insert("", true)} title="Mark the selected words as a defined term">“Defined term”</button>
        {full && (
          <span className="le-tabs" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === "edit"} className={view === "edit" ? "on" : ""} onClick={() => setView("edit")}>Edit</button>
          <button type="button" role="tab" aria-selected={view === "structure"} className={view === "structure" ? "on" : ""} onClick={() => setView("structure")}>Structure</button>
          {base !== undefined && <button type="button" role="tab" aria-selected={view === "changes"} className={view === "changes" ? "on" : ""} onClick={() => setView("changes")}>Tracked changes</button>}
          </span>
        )}
      </div>
      {full && view === "edit" ? (
        <div className="ed-split">
          <textarea ref={ta} id={id} aria-label={label} className="le-text" value={value} onChange={(e) => onChange(e.target.value)} autoFocus />
          <div className="ed-live" aria-label={base !== undefined ? "Tracked changes" : "Structure"}>
            <span className="ed-live-k">{base !== undefined ? "Tracked changes" : "Structure"}</span>
            {base !== undefined
              ? (value === base ? <p className="muted">No changes from the original.</p> : <Diff from={base} to={value} className="diff le-diff" />)
              : pieces.map((p, i) => <p key={i} className={indent[p.level]}>{p.label && <span className="le-mark">({p.label})</span>}{p.text}</p>)}
          </div>
        </div>
      ) : view === "edit" && <textarea ref={ta} id={id} aria-label={label} className="le-text" value={value} rows={rows} onChange={(e) => onChange(e.target.value)} />}
      {view === "structure" && (
        <div className="le-structure" aria-label="Structure of the text">
          {pieces.length ? pieces.map((p, i) => <p key={i} className={indent[p.level]}>{p.label && <span className="le-mark">({p.label})</span>}{p.text}</p>) : <p className="muted">Nothing written yet.</p>}
        </div>
      )}
      {view === "changes" && base !== undefined && <div className="le-structure">{value === base ? <p className="muted">No changes from the original.</p> : <Diff from={base} to={value} className="diff le-diff" />}</div>}
      <div className="le-checks" aria-live="polite">
        {issues.length ? issues.map((x, i) => <span key={i} className={x.level === "conflict" ? "bad-t" : "warn-t"}>● {x.text}</span>) : value.trim() ? <span className="ok-t">● Numbering, cross-references and drafting style look right.</span> : null}
        {terms.length > 0 && <span className="muted">Defines: {terms.map((t) => `“${t}”`).join(", ")}</span>}
        <span className="muted le-count">{value.trim() ? value.trim().split(/\s+/).length : 0} words</span>
      </div>
    </div>
  );
}

"use client";
import { Icon } from "./Icon";
import { LegalEditor } from "./LegalEditor";

export interface EditableClause { part: string; heading: string; text: string; verbatim?: boolean }
export type ClauseStatus = "same" | "changed" | "added";
const STATUS: Record<ClauseStatus, [string, string]> = { same: ["outline", "Unchanged"], changed: ["gold", "Changed"], added: ["green", "New"] };

/** Editable list of parts and clauses, for checking imported or pasted text before it is saved. */
export function ClauseEditor({ clauses, onChange, statuses, extra }: {
  clauses: EditableClause[];
  onChange: (c: EditableClause[]) => void;
  statuses?: (ClauseStatus | undefined)[];
  /** Rendered under a clause, e.g. a diff against the current text. */
  extra?: (i: number) => React.ReactNode;
}) {
  // Editing a clause means the reviewer has looked at it, so the "not word for word" mark goes.
  const edit = (i: number, k: "part" | "heading" | "text", v: string) => onChange(clauses.map((c, j) => (j === i ? { ...c, [k]: v, verbatim: k === "text" ? true : c.verbatim } : c)));
  return (
    <div>
      {clauses.map((c, i) => {
        const st = statuses?.[i];
        return (
          <div key={i} className={`card intake-clause${c.verbatim === false ? " unverified" : ""}`}>
            <div className="row">
              <b>{i + 1}.</b>
              <input aria-label={`Clause ${i + 1} part`} value={c.part} onChange={(e) => edit(i, "part", e.target.value)} style={{ width: 200 }} />
              <input aria-label={`Clause ${i + 1} heading`} value={c.heading} placeholder="Heading" onChange={(e) => edit(i, "heading", e.target.value)} style={{ flex: 1 }} />
              {st && <span className={`pill ${STATUS[st][0]}`}>{STATUS[st][1]}</span>}
              <button className="btn sm" type="button" aria-label={`Remove clause ${i + 1}`} onClick={() => onChange(clauses.filter((_, j) => j !== i))}><Icon name="x" size={13} /></button>
            </div>
            {c.verbatim === false && <div className="flag warning" style={{ margin: "6px 0" }}><Icon name="alert" size={14} /><div>Not found word for word in the file. Compare it with the original before saving.</div></div>}
            <LegalEditor value={c.text} onChange={(t) => edit(i, "text", t)} clauses={clauses.map((x, j) => ({ num: j + 1, heading: x.heading }))} clauseNum={i + 1} label={`Clause ${i + 1} text`} rows={4} />
            {extra?.(i)}
          </div>
        );
      })}
      <button className="btn sm" type="button" onClick={() => onChange([...clauses, { part: clauses.at(-1)?.part ?? "Part I", heading: "", text: "" }])}><Icon name="plus" size={13} /> Add a clause</button>
    </div>
  );
}

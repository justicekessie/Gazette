"use client";
import { LegalEditor } from "@/components/LegalEditor";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { DraftingView } from "@/lib/queries";
import type { CheckFlag } from "@/lib/domain";
import { CR_STATUS_LABEL, cap } from "@/lib/domain";
import { fmtNum, normaliseSpace } from "@/lib/text";
import { runDraftChecks, submitChangeRequest } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { Diff } from "@/components/Diff";
import { Flags } from "@/components/Flags";
import { useToast } from "@/components/Toaster";

const TYPE_PILL: Record<string, string> = { amend: "blue", delete: "red", insert: "green", keep: "outline" };
const STATUS_PILL: Record<string, string> = { open: "gold", merged: "green", rejected: "red" };
const isMobile = () => typeof window !== "undefined" && window.matchMedia("(max-width:860px)").matches;

export function DraftingRoom({ view, bills, roleLabel, initialClause }: { view: DraftingView; bills: { slug: string; title: string }[]; roleLabel: string; initialClause?: string }) {
  const router = useRouter();
  const toast = useToast();
  const startKey = initialClause && view.clauses.some((c) => c.key === initialClause) ? initialClause
    : [...view.clauses].sort((a, b) => view.proposals.filter((p) => p.clauseKey === b.key).length - view.proposals.filter((p) => p.clauseKey === a.key).length)[0].key;
  const clause = view.clauses.find((c) => c.key === startKey)!;
  const [text, setText] = useState(clause.text);
  const [rationale, setRationale] = useState("");
  const [linked, setLinked] = useState<string[]>([]);
  const [check, setCheck] = useState<{ id: string; text: string; flags: CheckFlag[]; engine: string; model: string | null } | null>(null);
  const [checking, startCheck] = useTransition();
  const [submitting, startSubmit] = useTransition();
  const [sheet, setSheet] = useState<null | "toc" | "side">(null);
  const ps = view.proposals.filter((p) => p.clauseKey === clause.key);
  const changed = normaliseSpace(text) !== normaliseSpace(clause.text);
  const checkCurrent = check && check.text === normaliseSpace(text);
  const branch = `change/${view.slug}-s${clause.num}-${clause.heading.toLowerCase().replace(/[^a-z]+/g, "-")}`;

  useEffect(() => {
    document.body.classList.add("has-mbar");
    return () => document.body.classList.remove("has-mbar", "sheet-open", "sheet-toc", "sheet-side");
  }, []);
  useEffect(() => {
    document.body.classList.toggle("sheet-open", !!sheet);
    document.body.classList.toggle("sheet-toc", sheet === "toc");
    document.body.classList.toggle("sheet-side", sheet === "side");
  }, [sheet]);

  const goClause = (key: string) => { setSheet(null); router.push(`/drafting/${view.slug}?clause=${key}`); };
  const runChecks = () => startCheck(async () => {
    if (isMobile()) document.getElementById("flagsInline")?.scrollIntoView({ behavior: "smooth", block: "center" });
    const r = await runDraftChecks(view.slug, clause.key, text);
    if (!r.ok) return toast(r.error, "info");
    setCheck({ id: r.data.checkRunId, text: normaliseSpace(text), flags: r.data.flags, engine: r.data.engine, model: r.data.model });
  });
  const open = () => {
    if (!changed) return toast("Make a change to the clause first", "info");
    if (!checkCurrent) return toast("Run AI checks on the final text before opening a change request", "info");
    if (normaliseSpace(rationale).length < 10) { document.getElementById("rat")?.focus(); return toast("Add a rationale for the committee", "info"); }
    startSubmit(async () => {
      const r = await submitChangeRequest({ billSlug: view.slug, clauseKey: clause.key, newText: text, rationale, checkRunId: check!.id, proposalIds: linked });
      if (!r.ok) return toast(r.error, "info");
      toast(`${r.data.code} opened and sent to the committee`, "merge");
      setText(clause.text); setRationale(""); setLinked([]); setCheck(null);
      router.refresh();
    });
  };
  const flagsView = checking
    ? <div className="flag ok" style={{ background: "var(--violet-soft)", borderColor: "#e0d8f7", color: "var(--violet)" }}><span className="spinner" /><div>Checking against this Bill and the reference law library…</div></div>
    : checkCurrent ? <Flags flags={check!.flags} engine={check!.engine} model={check!.model} />
    : <div className="faint" style={{ fontSize: 13 }}>{check ? "The text changed since the last check. Run the checks again." : "Run checks to find contradictions, broken cross-references and drafting problems. AI suggests; people decide."}</div>;

  const words = normaliseSpace(rationale).length;
  const steps = [
    { n: 1, t: "Amend the text", d: changed ? "Changed from the gazetted version" : "Edit the clause, or use citizen wording", done: changed },
    { n: 2, t: "Run the checks", d: checking ? "Checking…" : checkCurrent ? (check!.flags.length ? `${check!.flags.length} point${check!.flags.length === 1 ? "" : "s"} to consider` : "No problems found") : check ? "Text changed since the last check" : "Contradictions, cross-references, style", done: !!checkCurrent },
    { n: 3, t: "Note to the committee", d: words >= 10 ? `${linked.length} proposal${linked.length === 1 ? "" : "s"} linked` : "Why the change is needed", done: words >= 10 },
    { n: 4, t: "Open the request", d: "The committee decides in public", done: false },
  ];
  const ready = steps.slice(0, 3).every((x) => x.done);
  const crFor = (key: string) => view.changeRequests.filter((r) => r.clauseKey === key);
  const maxSup = Math.max(1, ...ps.map((x) => x.supportCount));

  return (
    <>
      <div className="ws ws-draft dr">
        <aside className="ws-left dr-index" data-sheet="toc" aria-label="Clauses and change requests">
          <div className="sheet-head"><b>Clauses</b><span className="faint" style={{ marginLeft: 8, fontSize: 12 }}>{view.title.replace(/, \d{4}$/, "")}</span><button className="icon-btn sheet-x" onClick={() => setSheet(null)} aria-label="Close"><Icon name="x" /></button></div>
          <div className="dr-bill">
            <span className="dr-k">The bill</span>
            <label className="dr-bill-pick">
              <span>{view.title}</span><Icon name="arrow" size={12} />
              <select value={view.slug} onChange={(e) => router.push(`/drafting/${e.target.value}`)} aria-label="Change the bill">
                {bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}
              </select>
            </label>
            <span className="dr-ver">Gazetted text, version {view.version}</span>
          </div>
          <div className="dr-k dr-k-row"><span>Clauses</span><span>Proposals</span></div>
          <ol className="dr-clauses">
            {view.clauses.map((c) => {
              const n = view.proposals.filter((p) => p.clauseKey === c.key).length;
              const crs = crFor(c.key);
              return (
                <li key={c.key}>
                  <button className={c.key === clause.key ? "on" : ""} onClick={() => goClause(c.key)} aria-current={c.key === clause.key ? "true" : undefined}>
                    <span className="dr-num">{c.num}</span>
                    <span className="dr-head">{c.heading}{crs.some((r) => r.status === "open") && <em className="dr-cr" title="A change request is open">CR</em>}</span>
                    {c.key === clause.key && changed && <span className="edited-dot" title="Edited" />}
                    {n > 0 && <span className="dr-n">{n}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="dr-k" style={{ marginTop: 18 }}>Change requests on this bill</div>
          {view.changeRequests.length ? view.changeRequests.map((r) => (
            <div key={r.code} className={`dr-req ${r.status}`}>
              <div className="row"><code>{r.code}</code><span className="spacer" /><span className="dr-req-st">{CR_STATUS_LABEL[r.status]}</span></div>
              <div className="dr-req-t">{r.title}</div>
            </div>
          )) : <p className="dr-none">None yet. The first one you open appears here.</p>}
        </aside>

        <section className="ws-main dr-main">
          <header className="dr-top">
            <div>
              <span className="dr-k">Drafting Room · {roleLabel}</span>
              <h1>{view.title}</h1>
            </div>
            <Link className="dr-link" href={`/bills/${view.slug}?clause=${clause.key}`}>Read it as the public does →</Link>
          </header>

          <ol className="dr-steps" aria-label="Procedure">
            {steps.map((x, i) => {
              const current = !x.done && steps.slice(0, i).every((y) => y.done);
              return <li key={x.n} className={`${x.done ? "done" : ""}${current ? " now" : ""}`}><span className="dr-step-n">{x.done ? "✓" : x.n}</span><div><b>{x.t}</b><span>{x.d}</span></div></li>;
            })}
          </ol>

          <div className="dr-clause">
            <span className="dr-k">Clause {clause.num}</span>
            <h2>{clause.heading}</h2>
            <span className="dr-branch" title="The working copy this change request is drafted on"><Icon name="branch" size={12} /> Working copy <code>{branch}</code> from v{view.version}</span>
          </div>
          <LegalEditor value={text} onChange={setText} base={clause.text} clauses={view.clauses.map((c) => ({ num: c.num, heading: c.heading }))} clauseNum={clause.num} label={clause.heading} rows={7} />

          <section className="dr-sec">
            <div className="dr-sec-h"><h3>Against the gazetted text</h3><span className="faint">version {view.version}</span><span className="spacer" />
              <button className="btn sm ghost" disabled={!changed} onClick={() => { setText(clause.text); setCheck(null); }}>Discard changes</button></div>
            {changed ? <div className="dr-diff"><Diff from={clause.text} to={text} /></div> : <p className="dr-quiet">No changes yet. Amend the clause above, or use wording from a citizen proposal.</p>}
          </section>

          <div className="m-only" style={{ marginTop: 14 }}><div className="section-title"><span className="ai-mark"><Icon name="spark" size={13} /> Checks</span></div><div id="flagsInline">{flagsView}</div></div>

          <section className="dr-memo">
            <div className="dr-memo-h"><span className="dr-k">Note to the committee</span><span className="faint">{view.committee || "The committee"} reads this with the change</span></div>
            <label htmlFor="rat" className="sr-only">Rationale for the committee</label>
            <textarea id="rat" value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Why is this change needed? Which citizen proposals does it answer?" />
            <div className="dr-linked">
              <span className="dr-k">Citizen proposals it answers</span>
              {linked.length ? linked.map((id) => { const p = view.proposals.find((x) => x.id === id)!; return (
                <div key={id} className="dr-link-row"><span className={`dr-type ${p.type}`}>{cap(p.type)}</span><span className="dr-link-t">{p.reason}</span><span className="dr-sup">{fmtNum(p.supportCount)}</span><button className="dr-unlink" aria-label="Unlink" onClick={() => setLinked(linked.filter((i) => i !== id))}><Icon name="x" size={12} /></button></div>
              ); }) : <p className="dr-quiet">Link the proposals this change answers. Their authors are told when the committee decides.</p>}
            </div>
          </section>

          <button className="btn m-only" style={{ width: "100%", marginTop: 8, height: 42 }} onClick={() => setSheet("side")}><Icon name="users" size={15} /> Browse {ps.length} citizen proposal{ps.length === 1 ? "" : "s"} on this clause</button>

          <div className="dr-bar ws-actions">
            <span className="dr-bar-msg">{ready ? <><b>Ready.</b> The committee will see the text, the checks and your note.</> : <>Still needed: {steps.slice(0, 3).filter((x) => !x.done).map((x) => x.t.toLowerCase()).join(", ")}.</>}</span>
            <button className="btn" onClick={runChecks} disabled={checking || !changed}><Icon name="spark" size={15} /> {checkCurrent ? "Check again" : "Run checks"}</button>
            <button className="btn primary" onClick={open} disabled={submitting}>{submitting ? <span className="spinner" /> : <Icon name="merge" size={15} />} Open change request</button>
          </div>
        </section>

        <aside className="ws-right dr-counsel" data-sheet="side" aria-label="Citizen proposals and checks">
          <div className="sheet-head"><b>Clause {clause.num} · {clause.heading}</b><button className="icon-btn sheet-x" onClick={() => setSheet(null)} aria-label="Close"><Icon name="x" /></button></div>
          <section className="dr-checks">
            <div className="dr-k"><Icon name="spark" size={12} /> Checks</div>
            {flagsView}
          </section>
          <div className="dr-k dr-k-row" style={{ marginTop: 20 }}><span>What citizens proposed</span><span>{ps.length}</span></div>
          <div className="dr-props">
            {ps.length ? ps.map((p) => (
              <article className={`dr-prop${linked.includes(p.id) ? " linked" : ""}`} key={p.id}>
                <div className="row"><span className={`dr-type ${p.type}`}>{cap(p.type)}</span><span className="spacer" /><span className="dr-sup"><Icon name="up" size={11} /> {fmtNum(p.supportCount)} supporters</span></div>
                <span className="dr-supbar" aria-hidden><i style={{ width: `${(p.supportCount / maxSup) * 100}%` }} /></span>
                {p.text && <blockquote>{p.text}</blockquote>}
                <p className="dr-reason">{p.reason}</p>
                <div className="row dr-prop-foot"><span className="who">{p.author}</span><span className="spacer" />
                  {p.text && p.type === "amend" && <button className="btn sm" onClick={() => { setText(p.text); if (!linked.includes(p.id)) setLinked([...linked, p.id]); setSheet(null); toast("Citizen wording inserted and proposal linked"); }}>Use wording</button>}
                  <button className={`btn sm ${linked.includes(p.id) ? "primary" : ""}`} onClick={() => setLinked(linked.includes(p.id) ? linked.filter((i) => i !== p.id) : [...linked, p.id])}>{linked.includes(p.id) ? <><Icon name="check" size={13} /> Linked</> : "Link"}</button>
                </div>
              </article>
            )) : <p className="dr-quiet">No citizen proposals on this clause.</p>}
          </div>
        </aside>
      </div>
      <div className="sheet-backdrop" onClick={() => setSheet(null)} />
      <nav className="mbar" aria-label="Drafting actions">
        <button className="btn mb-toc" onClick={() => setSheet("toc")} aria-label="Clauses"><Icon name="dense" size={20} /></button>
        <button className="mb-clause" onClick={() => setSheet("side")}><small>Clause {clause.num} · {ps.length} proposal{ps.length === 1 ? "" : "s"}{linked.length ? ` · ${linked.length} linked` : ""}</small><span>{clause.heading}</span></button>
        <button className="btn primary" onClick={open} disabled={submitting}><Icon name="merge" size={16} /> Submit</button>
      </nav>
    </>
  );
}

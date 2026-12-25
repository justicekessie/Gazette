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

  return (
    <>
      <div className="ws ws-draft">
        <aside className="ws-left" data-sheet="toc" aria-label="Clauses and change requests">
          <div className="sheet-head"><b>Clauses</b><span className="faint" style={{ marginLeft: 8, fontSize: 12 }}>{view.title.replace(/, \d{4}$/, "")}</span><button className="icon-btn sheet-x" onClick={() => setSheet(null)} aria-label="Close"><Icon name="x" /></button></div>
          <div className="section-title">Bill</div>
          <select className="select" style={{ width: "100%", marginBottom: 14 }} value={view.slug} onChange={(e) => router.push(`/drafting/${e.target.value}`)} aria-label="Bill">
            {bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}
          </select>
          <div className="section-title">Clauses</div>
          <div className="cl-list">
            {view.clauses.map((c) => {
              const n = view.proposals.filter((p) => p.clauseKey === c.key).length;
              return (
                <button key={c.key} className={c.key === clause.key ? "on" : ""} onClick={() => goClause(c.key)}>
                  <span className="faint" style={{ width: 20 }}>{c.num}</span>{c.heading}
                  {n > 0 && <span className="pill" style={{ marginLeft: "auto", height: 18 }}>{n}</span>}
                  {c.key === clause.key && changed && <span className="edited-dot" title="Edited" />}
                </button>
              );
            })}
          </div>
          <div className="section-title" style={{ marginTop: 16 }}>Change requests on this bill</div>
          {view.changeRequests.length ? view.changeRequests.map((r) => (
            <div key={r.code} className="queue-item" style={{ cursor: "default" }}>
              <div className="row"><span className="branch" style={{ fontSize: 11 }}>{r.code}</span><span className="spacer" /><span className={`pill ${STATUS_PILL[r.status]}`}>{CR_STATUS_LABEL[r.status]}</span></div>
              <div className="qt">{r.title}</div>
            </div>
          )) : <div className="faint" style={{ fontSize: 12.5, padding: "0 4px" }}>None yet.</div>}
        </aside>

        <section className="ws-main">
          <div className="ws-title"><h1>Drafting Room</h1><span className="pill violet">{roleLabel}</span></div>
          <div className="row muted branch-row" style={{ fontSize: 12, marginBottom: 14 }}>
            <span className="branch"><Icon name="branch" size={13} /> {branch}</span> from <span className="branch">v{view.version}</span>
            <span className="spacer" /><Link href={`/bills/${view.slug}?clause=${clause.key}`}>View in bill reader</Link>
          </div>
          <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>CLAUSE {clause.num}</div>
          <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>{clause.heading}</h2>
          <LegalEditor value={text} onChange={setText} base={clause.text} clauses={view.clauses.map((c) => ({ num: c.num, heading: c.heading }))} clauseNum={clause.num} label="Clause text" rows={7} />
          <div className="row" style={{ margin: "14px 0 8px" }}><b>Changes</b><span className="faint" style={{ fontSize: 12 }}>compared with v{view.version}</span><span className="spacer" />
            <button className="btn sm ghost" disabled={!changed} onClick={() => { setText(clause.text); setCheck(null); }}>Discard changes</button></div>
          {changed ? <Diff from={clause.text} to={text} /> : <div className="diff"><span className="faint" style={{ fontFamily: "var(--sans)", fontSize: 13 }}>No changes yet. Edit the clause above, or use wording from a citizen proposal.</span></div>}
          <div className="m-only" style={{ marginTop: 14 }}><div className="section-title"><span className="ai-mark"><Icon name="spark" size={13} /> AI checks</span></div><div id="flagsInline">{flagsView}</div></div>
          <div className="field"><label htmlFor="rat">Rationale for the committee</label>
            <textarea id="rat" value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Why is this change needed? Which citizen proposals does it respond to?" /></div>
          <div className="field"><label>Linked citizen proposals</label>
            {linked.length ? linked.map((id) => { const p = view.proposals.find((x) => x.id === id)!; return (
              <div key={id} className="linked"><span className={`pill ${TYPE_PILL[p.type]}`}>{cap(p.type)}</span><span style={{ flex: 1 }}>{p.reason}</span><span className="sup">{fmtNum(p.supportCount)} supporters</span></div>
            ); }) : <div className="faint" style={{ fontSize: 13 }}>Link the proposals this change responds to. Their status updates automatically when the committee decides.</div>}
          </div>
          <button className="btn m-only" style={{ width: "100%", marginTop: 8, height: 42 }} onClick={() => setSheet("side")}><Icon name="users" size={15} /> Browse {ps.length} citizen proposal{ps.length === 1 ? "" : "s"} on this clause</button>
          <div className="row ws-actions" style={{ marginTop: 20 }}><span className="spacer" />
            <button className="btn" onClick={runChecks} disabled={checking || !changed}><Icon name="spark" size={15} /> Run AI checks</button>
            <button className="btn primary" onClick={open} disabled={submitting}>{submitting ? <span className="spinner" /> : <Icon name="merge" size={15} />} Open change request</button>
          </div>
        </section>

        <aside className="ws-right" data-sheet="side" aria-label="Citizen proposals and AI checks">
          <div className="sheet-head"><b>Clause {clause.num} · {clause.heading}</b><button className="icon-btn sheet-x" onClick={() => setSheet(null)} aria-label="Close"><Icon name="x" /></button></div>
          <div className="section-title"><span className="ai-mark"><Icon name="spark" size={13} /> AI checks</span></div>
          <div style={{ marginBottom: 16 }}>{flagsView}</div>
          <div className="section-title">Citizen proposals on this clause</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {ps.length ? ps.map((p) => (
              <div className="prop" key={p.id}>
                <div className="row"><span className={`pill ${TYPE_PILL[p.type]}`}>{cap(p.type)}</span><span className="spacer" /><b style={{ color: "var(--brand-ink)", fontSize: 12.5 }}><Icon name="up" size={12} /> {fmtNum(p.supportCount)}</b></div>
                {p.text && <div className="ptext">{p.text}</div>}
                <div className="reason" style={{ fontSize: 13 }}>{p.reason}</div>
                <div className="row"><span className="who">{p.author}</span><span className="spacer" />
                  {p.text && p.type === "amend" && <button className="btn sm" onClick={() => { setText(p.text); if (!linked.includes(p.id)) setLinked([...linked, p.id]); setSheet(null); toast("Citizen wording inserted and proposal linked"); }}>Use wording</button>}
                  <button className={`btn sm ${linked.includes(p.id) ? "primary" : ""}`} onClick={() => setLinked(linked.includes(p.id) ? linked.filter((i) => i !== p.id) : [...linked, p.id])}>{linked.includes(p.id) ? <><Icon name="check" size={13} /> Linked</> : "Link"}</button>
                </div>
              </div>
            )) : <div className="empty">No citizen proposals on this clause.</div>}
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

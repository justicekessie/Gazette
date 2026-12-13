"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { SummaryWorkspace } from "@/lib/services/summaries";
import { approveSummaryAction, draftSummariesAction, saveSummaryAction, unpublishSummaryAction } from "@/app/actions";
import { subsections } from "@/lib/text";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

type Summary = SummaryWorkspace["bill"];
type Filter = "all" | "todo" | "published";

const needsWork = (s: Summary) => !s || s.status !== "approved" || s.stale;

function StatusPill({ s }: { s: Summary }) {
  if (!s) return <span className="pill outline">No summary</span>;
  if (s.status === "approved" && s.stale) return <span className="pill gold">Published · clause changed since</span>;
  if (s.status === "approved") return <span className="pill green"><Icon name="check" size={12} /> Published</span>;
  return <span className="pill gold">{s.engine === "openai" ? "AI draft · not checked" : "Draft · not published"}</span>;
}

export function SummaryEditor({ view }: { view: SummaryWorkspace }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [filter, setFilter] = useState<Filter>("all");
  const missing = view.clauses.filter((c) => needsWork(c.summary)).length + (needsWork(view.bill) ? 1 : 0);
  const published = view.clauses.filter((c) => c.summary?.status === "approved" && !c.summary.stale).length;

  const draftAll = () => start(async () => {
    const r = await draftSummariesAction(view.slug, "missing");
    if (!r.ok) return toast(r.error, "info");
    toast(r.data.clauses || r.data.bill ? `AI drafted ${r.data.clauses} clause summar${r.data.clauses === 1 ? "y" : "ies"}${r.data.bill ? " and the overview" : ""}. Check each one before publishing.` : "Every summary is already drafted.", "spark");
    router.refresh();
  });

  const shown = view.clauses.filter((c) => filter === "all" || (filter === "todo" ? needsWork(c.summary) : c.summary?.status === "approved"));

  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>PLAIN-LANGUAGE SUMMARIES</div>
      <h1 style={{ margin: "4px 0 6px" }}>{view.title}</h1>
      <p className="muted" style={{ maxWidth: 760 }}>
        Citizens see these beside the legal text, labelled as unofficial summaries that are not the law. Only summaries you publish are shown.
        Check every AI draft against the clause: it must say only what the clause says, in plain words. When an amendment changes a clause, its summary is marked for checking again.
      </p>
      <div className="row" style={{ flexWrap: "wrap", margin: "14px 0 18px" }}>
        <span className="pill green">{published} of {view.clauses.length} clauses published</span>
        {missing > 0 && <span className="pill gold">{missing} need{missing === 1 ? "s" : ""} work</span>}
        <span className="spacer" />
        <Link className="btn sm ghost" href={`/bills/${view.slug}`}><Icon name="back" size={14} /> Back to the bill</Link>
        <button className="btn sm primary" disabled={pending || !view.aiAvailable || missing === 0} onClick={draftAll}
          title={view.aiAvailable ? "Draft every missing or out-of-date summary. Published, current summaries are not touched." : "AI drafting is not set up on this server."}>
          {pending ? <span className="spinner" /> : <Icon name="spark" size={14} />} Draft missing with AI
        </button>
      </div>
      {!view.aiAvailable && (
        <div className="lang-note" style={{ maxWidth: "none" }}><Icon name="info" size={14} /> AI drafting is off on this server (no OpenAI key is set). You can still write and publish summaries by hand.</div>
      )}

      <SummaryCard view={view} target={null} title="Overview of the whole bill" source={null} s={view.bill} />

      <div className="row" style={{ margin: "26px 0 10px" }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Clauses</h2><span className="spacer" />
        <div className="sort" role="group" aria-label="Show">
          {([["all", "All"], ["todo", "Needs work"], ["published", "Published"]] as const).map(([k, l]) => (
            <button key={k} className={filter === k ? "on" : ""} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>
      {shown.length ? shown.map((c) => (
        <SummaryCard key={c.key} view={view} target={c.key} title={`${c.num}. ${c.heading}`} source={c.text} s={c.summary} />
      )) : <div className="empty">Nothing to show here.</div>}
    </div>
  );
}

function SummaryCard({ view, target, title, source, s }: { view: SummaryWorkspace; target: string | null; title: string; source: string | null; s: Summary }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [text, setText] = useState(s?.text ?? "");
  const [error, setError] = useState("");
  const [base, setBase] = useState(s?.text ?? "");
  // Pick up new text after an AI draft or a save, unless the person is mid-edit.
  if ((s?.text ?? "") !== base) { setBase(s?.text ?? ""); if (text === base) setText(s?.text ?? ""); }
  const dirty = text.trim() !== (s?.text ?? "").trim();
  const max = target === null ? 3000 : 1200;

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => start(async () => {
    setError("");
    const r = await fn();
    if (!r.ok) return setError(r.error);
    toast(done);
    router.refresh();
  });
  const redraft = () => start(async () => {
    setError("");
    const r = await draftSummariesAction(view.slug, target === null ? "bill" : { clause: target });
    if (!r.ok) return setError(r.error);
    toast("New AI draft ready. Check it before publishing.", "spark");
    router.refresh();
  });

  return (
    <section className="card" style={{ padding: 16, marginBottom: 12 }}>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 10 }}>
        <b style={{ fontSize: 14.5 }}>{title}</b><StatusPill s={s} /><span className="spacer" />
        {s?.engine === "openai" && !dirty && <span className="faint" style={{ fontSize: 12 }}><Icon name="spark" size={12} /> Drafted by AI{s.model && s.model !== "sample" ? ` (${s.model})` : ""}</span>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: source ? "minmax(0,1fr) minmax(0,1fr)" : "1fr", gap: 16 }} className="sum-grid">
        {source && (
          <div>
            <div className="faint" style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 4 }}>LEGAL TEXT</div>
            <div style={{ fontFamily: "var(--serif)", fontSize: 14, lineHeight: 1.55, maxHeight: 260, overflow: "auto" }}>{subsections(source).map((t, i) => <p key={i} style={{ margin: "0 0 6px" }}>{t}</p>)}</div>
          </div>
        )}
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor={`sum-${target ?? "bill"}`} style={{ marginTop: 0 }}>Plain-language summary</label>
          <textarea id={`sum-${target ?? "bill"}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={max}
            placeholder={target === null ? "What the bill does, who it affects, and its main duties, rights, time limits and penalties." : "One to three short sentences on what this clause does."}
            style={{ minHeight: target === null ? 140 : 110 }} />
          <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{text.length}/{max}</div>
          {s?.stale && s.status === "approved" && <div className="mod-banner held" style={{ marginTop: 8 }}>The {target === null ? "bill" : "clause"} has changed since this summary was published. Check it still fits, then approve it again or edit it.</div>}
          {error && <div className="err" role="alert">{error}</div>}
          <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
            <button className="btn sm primary" disabled={pending || text.trim().length < 20 || (!dirty && s?.status === "approved" && !s.stale)}
              onClick={() => dirty || !s ? run(() => saveSummaryAction(view.slug, target, text, true), "Published") : run(() => approveSummaryAction(view.slug, target), "Published")}>
              <Icon name="check" size={13} /> {dirty || !s ? "Save and publish" : s.stale ? "Still correct: publish" : "Publish"}
            </button>
            <button className="btn sm" disabled={pending || !dirty || text.trim().length < 20} onClick={() => run(() => saveSummaryAction(view.slug, target, text, false), "Saved as a draft")}>Save draft</button>
            {s?.status === "approved" && <button className="btn sm ghost" disabled={pending} onClick={() => run(() => unpublishSummaryAction(view.slug, target), "Taken down. It is a draft again.")}>Unpublish</button>}
            <span className="spacer" />
            <button className="btn sm ghost" disabled={pending || !view.aiAvailable} onClick={redraft} title={view.aiAvailable ? "Replace this with a new AI draft" : "AI drafting is not set up on this server."}>
              {pending ? <span className="spinner" /> : <Icon name="spark" size={13} />} {s ? "Redraft with AI" : "Draft with AI"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ThemeWorkspace } from "@/lib/services/themes";
import { editThemeAction, groupThemesAction, publishClauseThemesAction, setThemeStatusAction } from "@/app/actions";
import { fmtDate, fmtNum } from "@/lib/text";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

type Clause = ThemeWorkspace["clauses"][number];
type Theme = Clause["themes"][number];
type Filter = "todo" | "all";

const needsWork = (c: Clause, minItems: number) => c.themes.some((t) => t.status === "draft") || (c.input >= minItems && c.newSince > 0);

function StatusPill({ t }: { t: Theme }) {
  if (t.status === "published") return <span className="pill green"><Icon name="check" size={12} /> Published</span>;
  if (t.status === "hidden") return <span className="pill outline">Hidden</span>;
  return <span className="pill gold">{t.engine === "openai" ? "AI draft · not checked" : t.engine === "keywords" ? "Keyword draft · not checked" : "Draft"}</span>;
}

export function ThemeReview({ view }: { view: ThemeWorkspace }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [filter, setFilter] = useState<Filter>("todo");
  const todo = view.clauses.filter((c) => needsWork(c, view.minItems));
  const stale = view.clauses.filter((c) => c.input >= view.minItems && c.newSince > 0).length;
  const published = view.clauses.reduce((n, c) => n + c.themes.filter((t) => t.status === "published").length, 0);

  const groupAll = () => start(async () => {
    const r = await groupThemesAction(view.slug, "stale");
    if (!r.ok) return toast(r.error, "info");
    const d = r.data;
    toast(d.clauses ? `Grouped ${d.clauses} clause${d.clauses === 1 ? "" : "s"} into ${d.themes} draft themes. Check each before publishing.${d.skipped ? ` ${d.skipped} skipped because someone edited them meanwhile.` : ""}` : "Nothing new to group.", "spark");
    router.refresh();
  });

  const shown = filter === "all" ? view.clauses : todo;

  return (
    <div className="page" style={{ maxWidth: 1080 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>THEMES IN PUBLIC INPUT</div>
      <h1 style={{ margin: "4px 0 6px" }}>{view.title}</h1>
      <p className="muted" style={{ maxWidth: 780 }}>
        Proposals, replies and the reasons people give with their votes are grouped into a few main concerns per clause. Grouping makes drafts only.
        Check each theme against its quotes, rename it in neutral words, and publish it. The public, the dashboard and the MP report show published themes
        of at least {view.minGroup} people, labelled as grouped by AI, with quotes from published proposals and replies only. Reasons given with votes are never quoted in public, and no theme names anyone.
      </p>
      <div className="row" style={{ flexWrap: "wrap", margin: "14px 0 18px" }}>
        <span className="pill green">{published} theme{published === 1 ? "" : "s"} published</span>
        {stale > 0 && <span className="pill gold">{stale} clause{stale === 1 ? " has" : "s have"} new input to group</span>}
        <span className="spacer" />
        <Link className="btn sm ghost" href={`/bills/${view.slug}`}><Icon name="back" size={14} /> Back to the bill</Link>
        <button className="btn sm primary" disabled={pending || stale === 0} onClick={groupAll}
          title="Group every clause that has new input since it was last grouped. Regrouping a clause replaces its themes with new drafts.">
          {pending ? <span className="spinner" /> : <Icon name="spark" size={14} />} Group new input{view.aiAvailable ? " with AI" : ""}
        </button>
      </div>
      {!view.aiAvailable && (
        <div className="lang-note" style={{ maxWidth: "none" }}><Icon name="info" size={14} /> AI grouping is off on this server (no OpenAI key is set). Comments are grouped by shared keywords instead, which is cruder: rename or hide each theme before publishing.</div>
      )}
      {!view.readsVoteReasons && <p className="faint" style={{ fontSize: 12.5 }}>Vote reasons are counted in themes, but only the bill&apos;s drafters, the Clerk&apos;s office, leadership and MPs can read them, so they are not shown to you here.</p>}

      <div className="row" style={{ margin: "22px 0 10px" }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Clauses</h2><span className="spacer" />
        <div className="sort" role="group" aria-label="Show">
          {([["todo", `Needs work (${todo.length})`], ["all", "All clauses"]] as const).map(([k, l]) => (
            <button key={k} className={filter === k ? "on" : ""} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>
      {shown.length ? shown.map((c) => <ClauseCard key={c.key} view={view} c={c} />) : <div className="empty">{filter === "todo" ? "Nothing waiting. Every theme is checked." : "No clauses."}</div>}
    </div>
  );
}

function ClauseCard({ view, c }: { view: ThemeWorkspace; c: Clause }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const drafts = c.themes.filter((t) => t.status === "draft").length;
  const enough = c.input >= view.minItems;

  const regroup = () => start(async () => {
    if (c.themes.some((t) => t.status === "published" || t.edited) && !window.confirm("Regrouping replaces every theme on this clause, including published and renamed ones, with new drafts. Continue?")) return;
    setError("");
    const r = await groupThemesAction(view.slug, { clause: c.key });
    if (!r.ok) return setError(r.error);
    toast(`${r.data.themes} draft themes ready. Check them before publishing.`, "spark");
    router.refresh();
  });
  const publishAll = () => start(async () => {
    setError("");
    const r = await publishClauseThemesAction(view.slug, c.key);
    if (!r.ok) return setError(r.error);
    toast(`Published ${r.data} theme${r.data === 1 ? "" : "s"}`);
    router.refresh();
  });

  return (
    <section className="card" style={{ padding: 16, marginBottom: 12 }}>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 6 }}>
        <b style={{ fontSize: 14.5 }}>{c.num}. {c.heading}</b><span className="spacer" />
        <span className="faint" style={{ fontSize: 12 }}>
          {fmtNum(c.input)} piece{c.input === 1 ? "" : "s"} of input from {fmtNum(c.people)} {c.people === 1 ? "person" : "people"}{c.voteReasons ? ` (${fmtNum(c.voteReasons)} vote reasons)` : ""}
          {c.groupedAt ? ` · grouped ${fmtDate(c.groupedAt)}${c.newSince ? ` · ${fmtNum(c.newSince)} new since` : ""}` : ""}
        </span>
      </div>
      {error && <div className="err" role="alert">{error}</div>}
      {c.themes.length ? c.themes.map((t) => <ThemeRow key={t.id} view={view} t={t} />)
        : <div className="faint" style={{ fontSize: 13, margin: "6px 0" }}>{enough ? "Not grouped yet." : `Grouping starts once a clause has ${view.minItems} pieces of input.`}</div>}
      <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
        {drafts > 0 && <button className="btn sm primary" disabled={pending} onClick={publishAll}><Icon name="check" size={13} /> Publish {drafts} draft{drafts === 1 ? "" : "s"}</button>}
        <span className="spacer" />
        <button className="btn sm ghost" disabled={pending || !enough} onClick={regroup}>
          {pending ? <span className="spinner" /> : <Icon name="spark" size={13} />} {c.themes.length ? "Regroup" : "Group"}{view.aiAvailable ? " with AI" : " by keyword"}
        </button>
      </div>
    </section>
  );
}

function ThemeRow({ view, t }: { view: ThemeWorkspace; t: Theme }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(t.label);
  const [summary, setSummary] = useState(t.summary);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => start(async () => {
    setError("");
    const r = await fn();
    if (!r.ok) return setError(r.error);
    setEditing(false);
    toast(done);
    router.refresh();
  });

  return (
    <div style={{ borderTop: "1px solid var(--line)", padding: "10px 0", opacity: t.status === "hidden" ? 0.6 : 1 }}>
      {editing ? (
        <div>
          <div className="field" style={{ margin: 0 }}><label style={{ marginTop: 0 }} htmlFor={`tl-${t.id}`}>Name</label>
            <input id={`tl-${t.id}`} type="text" value={label} maxLength={90} onChange={(e) => setLabel(e.target.value)} /></div>
          <div className="field"><label htmlFor={`ts-${t.id}`}>What people in this group say</label>
            <textarea id={`ts-${t.id}`} value={summary} maxLength={400} onChange={(e) => setSummary(e.target.value)} style={{ minHeight: 70 }} /></div>
          {error && <div className="err" role="alert">{error}</div>}
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm primary" disabled={pending || label.trim().length < 3} onClick={() => run(() => editThemeAction(view.slug, t.id, label, summary, true), "Saved and published")}>Save and publish</button>
            <button className="btn sm" disabled={pending || label.trim().length < 3} onClick={() => run(() => editThemeAction(view.slug, t.id, label, summary, false), "Saved")}>Save</button>
            <button className="btn sm ghost" onClick={() => { setEditing(false); setLabel(t.label); setSummary(t.summary); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            <b>{t.label}</b><StatusPill t={t} />
            {!t.publicOk && <span className="pill outline" title={`Shown in public only from ${view.minGroup} people`}>Under {view.minGroup} people · not shown publicly</span>}
            <span className="spacer" />
            <span className="faint" style={{ fontSize: 12 }}>{fmtNum(t.people)} {t.people === 1 ? "person" : "people"} · {fmtNum(t.items)} item{t.items === 1 ? "" : "s"}</span>
          </div>
          {t.summary && <div className="muted" style={{ fontSize: 13.5, marginTop: 3 }}>{t.summary}</div>}
          <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>
            {t.engine === "openai" ? <><Icon name="spark" size={11} /> Grouped by AI{t.model ? ` (${t.model})` : ""}</> : t.engine === "keywords" ? "Grouped by keyword" : "Sample theme"}
            {t.edited && ` · renamed by ${t.editedBy ?? "a reviewer"}`}{t.reviewedAt && ` · last checked ${fmtDate(t.reviewedAt)}${t.reviewedBy ? ` by ${t.reviewedBy}` : ""}`}
          </div>
          {t.quotes.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <button className="linkish" style={{ fontSize: 12.5 }} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} {t.quotes.length} example{t.quotes.length === 1 ? "" : "s"}</button>
              {open && t.quotes.map((q, i) => (
                <blockquote key={i} style={{ margin: "6px 0 0", paddingLeft: 10, borderLeft: "2px solid var(--line)", fontSize: 13 }}>
                  {q.text}
                  <span className="faint" style={{ display: "block", fontSize: 11 }}>{q.kind === "vote" ? `Reason given with a ${q.stance} vote · never shown publicly` : q.kind === "reply" ? "Reply" : "Proposal"}</span>
                </blockquote>
              ))}
            </div>
          )}
          {error && <div className="err" role="alert">{error}</div>}
          <div className="row" style={{ marginTop: 8, gap: 6, flexWrap: "wrap" }}>
            {t.status !== "published" && <button className="btn sm primary" disabled={pending} onClick={() => run(() => setThemeStatusAction(view.slug, t.id, "published"), "Published")}><Icon name="check" size={13} /> Publish</button>}
            <button className="btn sm" disabled={pending} onClick={() => setEditing(true)}>Rename</button>
            {t.status === "published" && <button className="btn sm ghost" disabled={pending} onClick={() => run(() => setThemeStatusAction(view.slug, t.id, "draft"), "Taken down. It is a draft again.")}>Unpublish</button>}
            {t.status !== "hidden"
              ? <button className="btn sm ghost" disabled={pending} title="Hide a theme that repeats another or says nothing useful. It stays on record." onClick={() => run(() => setThemeStatusAction(view.slug, t.id, "hidden"), "Hidden")}>Hide</button>
              : <button className="btn sm ghost" disabled={pending} onClick={() => run(() => setThemeStatusAction(view.slug, t.id, "draft"), "Back to draft")}>Unhide</button>}
          </div>
        </>
      )}
    </div>
  );
}

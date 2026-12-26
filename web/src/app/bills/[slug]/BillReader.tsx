"use client";
import { Guide, ImproveReason } from "@/components/Guide";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useState, useTransition } from "react";
import type { BillView } from "@/lib/queries";
import { CATEGORY_LABEL, OUTCOME_LABEL, PROPOSAL_STATUS_LABEL, REPORT_CATEGORIES, MIN_GROUP_SIZE, STANCE_LABEL, cap, type VoteStance } from "@/lib/domain";
import { fmtDate, fmtNum, similarity, subsections } from "@/lib/text";
import { appealAction, followBillAction, reportAction, resubmitAction, submitProposal, supportProposal, voteOnClause, withdrawClauseVote } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { Meter, StageRail } from "@/components/viz";
import { AskGhazette } from "@/components/AskGhazette";
import { Diff } from "@/components/Diff";
import { Modal } from "@/components/Modal";
import { groupingNote } from "@/lib/themes/note";
import { useToast } from "@/components/Toaster";
import { ReactionBar, ViewsTab, VotePanel } from "./ClauseVotes";
import { Discussion, type ThreadActions } from "./Replies";
import { CiteText } from "@/components/CiteText";
import { ClauseMenu, useLongPress, type MenuClause, type MenuSection, type MenuVote } from "./ClauseMenu";
import { MinorityStatements } from "./MinorityStatements";
import type { MinorityStatementItem } from "@/lib/services/house";

type Proposal = BillView["proposals"][number];
const TYPE_PILL: Record<string, string> = { amend: "blue", delete: "red", insert: "green", keep: "outline" };
const STATUS_PILL: Record<string, string> = { under_review: "gold", adopted: "green", partly_adopted: "blue", not_adopted: "red", withdrawn: "" };
const VERB: Record<string, string> = { keep: "keeping", amend: "amending", delete: "deleting", insert: "adding to" };
const LANGS = ["English", "Twi", "Ewe", "Ga", "Dagbani", "Hausa", "Fante", "Nzema"];

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

const isMobile = () => typeof window !== "undefined" && window.matchMedia("(max-width:860px)").matches;

export function BillReader({ view, signedIn, verified, isOfficial, initialClause, initialTab, minority }: { view: BillView; signedIn: boolean; verified: boolean; isOfficial: boolean; initialClause?: string; initialTab?: string; minority?: { items: MinorityStatementItem[]; canFile: boolean; reportLaid: boolean } | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const mostDiscussed = useMemo(() => {
    const w = (k: string) => view.proposals.filter((p) => p.clauseKey === k && !p.parentId).reduce((s, p) => s + p.supportCount, 0) + (view.votes.clauses.find((c) => c.clauseKey === k)?.total ?? 0);
    return [...view.clauses].sort((a, b) => w(b.key) - w(a.key))[0]?.key;
  }, [view]);
  const [sel, setSel] = useState(initialClause && view.clauses.some((c) => c.key === initialClause) ? initialClause : mostDiscussed);
  const [tab, setTab] = useState(initialTab === "log" || initialTab === "versions" || initialTab === "views" ? initialTab : "text");
  const [plain, setPlain] = useState(false);
  const amended = view.clauses.some((c) => c.text !== c.gazettedText);
  const [asGazetted, setAsGazetted] = useState(false);
  const [lang, setLang] = useState("English");
  const [sort, setSort] = useState<"support" | "new">("support");
  const [proposing, setProposing] = useState(false);
  const [sheet, setSheet] = useState<null | "toc" | "side">(null);
  const [reporting, setReporting] = useState<Proposal | null>(null);
  const [appealing, setAppealing] = useState<Proposal | null>(null);
  const [fixing, setFixing] = useState<Proposal | null>(null);
  const [following, setFollowing] = useState(view.following);

  const clause = view.clauses.find((c) => c.key === sel) ?? view.clauses[0];
  const parts = [...new Set(view.clauses.map((c) => c.part))];
  // Top-level items on a clause, including placeholders for hidden ones that still have replies.
  const topLevel = (k: string) => view.proposals.filter((p) => p.clauseKey === k && !p.parentId);
  const forClause = (k: string) => topLevel(k).filter((p) => p.moderation !== "hidden");
  // Replies by the item they answer, most upvoted first.
  const tree = useMemo(() => {
    const m = new Map<string, Proposal[]>();
    for (const p of view.proposals) if (p.parentId) m.set(p.parentId, [...(m.get(p.parentId) ?? []), p]);
    for (const list of m.values()) list.sort((a, b) => b.supportCount - a.supportCount || a.createdAt.localeCompare(b.createdAt));
    return m;
  }, [view.proposals]);
  const props = useMemo(() => {
    const ps = topLevel(clause.key);
    return sort === "support" ? [...ps].sort((a, b) => b.supportCount - a.supportCount) : ps;
  }, [view.proposals, clause.key, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mobile sheets toggle body classes used by the CSS.
  useEffect(() => {
    document.body.classList.add("has-mbar");
    return () => document.body.classList.remove("has-mbar", "sheet-open", "sheet-toc", "sheet-side");
  }, []);
  useEffect(() => {
    document.body.classList.toggle("sheet-open", !!sheet);
    document.body.classList.toggle("sheet-toc", sheet === "toc");
    document.body.classList.toggle("sheet-side", sheet === "side");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !proposing && setSheet(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet, proposing]);

  // Scroll the selected clause into view on first load.
  useEffect(() => {
    if (!sel || sel === view.clauses[0]?.key) return;
    const el = document.querySelector<HTMLElement>(`.clause[data-c="${sel}"]`), doc = document.getElementById("doc");
    if (!el) return;
    if (isMobile() || !doc) el.scrollIntoView({ block: "center" });
    else doc.scrollTop = el.offsetTop - 120;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const select = useCallback((k: string, opts: { scroll?: boolean; openSheet?: boolean } = {}) => {
    setSel(k);
    if (opts.scroll) setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`.clause[data-c="${k}"]`), doc = document.getElementById("doc");
      if (!el) return;
      if (isMobile() || !doc) el.scrollIntoView({ behavior: "smooth", block: "center" });
      else doc.scrollTo({ top: el.offsetTop - 120, behavior: "smooth" });
    }, 50);
    if (opts.openSheet && isMobile()) setSheet("side");
    setRegionsOpen(false);
  }, []);

  /* ---------- right-click (and long-press) menu on a clause ---------- */
  const [menu, setMenu] = useState<null | { x: number; y: number; key: string }>(null);
  const [regionsOpen, setRegionsOpen] = useState(false);
  const openMenuAt = (x: number, y: number, key: string) => { select(key); setMenu({ x, y, key }); };
  const longPress = useLongPress(openMenuAt);
  const onClauseMenu = (e: React.MouseEvent<HTMLElement>, key: string) => {
    e.preventDefault();
    let { clientX: x, clientY: y } = e;
    // Opened from the keyboard (menu key or Shift+F10): place it at the clause's corner.
    if (!x && !y) { const r = e.currentTarget.getBoundingClientRect(); x = r.left + 24; y = r.top + 28; }
    openMenuAt(x, y, key);
  };
  const closeMenu = useCallback(() => {
    setMenu((m) => { if (m) document.querySelector<HTMLElement>(`.clause[data-c="${m.key}"]`)?.focus({ preventScroll: true }); return null; });
  }, []);
  const copy = (text: string, done: string) => {
    navigator.clipboard?.writeText(text).then(() => toast(done), () => toast("Could not copy. Select the text and copy it instead.", "info"));
  };
  /** Where to go before voting or supporting: sign in, or verify an account that is not verified yet. */
  const needAccess = (key: string) => {
    const next = encodeURIComponent(`/bills/${view.slug}?clause=${key}`);
    if (!signedIn) return router.push(`/signin?next=${next}`);
    toast("Verify your identity to vote or add support", "info");
    router.push(`/account?next=${next}#identity`);
  };
  const needSignIn = () => router.push(`/signin?next=${encodeURIComponent(`/bills/${view.slug}?clause=${clause.key}`)}`);
  const voteFromMenu = (key: string, s: VoteStance) => {
    const again = view.myVotes[key]?.stance === s;
    if (!signedIn || (!verified && !again)) return needAccess(key);
    start(async () => {
      const r = again ? await withdrawClauseVote(view.slug, key) : await voteOnClause(view.slug, key, s);
      if (!r.ok) return toast(r.error, "info");
      toast(again ? "Your vote is withdrawn" : `Vote recorded: ${STANCE_LABEL[s]}`);
      router.refresh();
    });
  };
  const menuSections = (key: string): MenuSection[] => {
    const c = view.clauses.find((x) => x.key === key)!;
    const res = view.votes.clauses.find((x) => x.clauseKey === key);
    const canVote = view.open && !isOfficial;
    return [
      [
        { key: "propose", icon: "plus", label: "Propose a change", disabled: !canVote, run: () => { select(key, { openSheet: true }); if (signedIn) setProposing(true); else router.push(`/signin?next=${encodeURIComponent(`/bills/${view.slug}?clause=${key}`)}`); } },
        { key: "discuss", icon: "users", label: "Proposals and discussion", hint: `${forClause(key).length}`, run: () => { setTab("text"); select(key, { openSheet: true }); setSheet("side"); } },
        { key: "regions", icon: "chart", label: "Results by region", disabled: !res || res.suppressed, hint: res?.suppressed ? `from ${MIN_GROUP_SIZE} votes` : undefined, run: () => { select(key, { openSheet: true }); setSheet("side"); setRegionsOpen(true); } },
        ...(c.plain ? [{ key: "plain", icon: "spark" as const, label: "Plain-language summary", on: plain, run: () => setPlain(!plain) }] : []),
        ...(view.canDraft ? [{ key: "draft", icon: "branch" as const, label: "Open in the Drafting Room", run: () => router.push(`/drafting/${view.slug}?clause=${key}`) }] : []),
      ],
      [
        { key: "link", icon: "arrow", label: "Copy link", run: () => copy(`${window.location.origin}/bills/${view.slug}?clause=${key}`, "Link copied") },
        { key: "text", icon: "doc", label: "Copy text", run: () => copy(`${c.num}. ${c.heading}\n${asGazetted ? c.gazettedText : c.text}`, "Clause text copied") },
      ],
    ];
  };
  const menuClause = (key: string): MenuClause => {
    const c = view.clauses.find((x) => x.key === key)!;
    const res = view.votes.clauses.find((x) => x.clauseKey === key);
    const split = res && !res.suppressed && res.support !== null ? { support: res.support, unsure: res.unsure ?? 0, oppose: res.oppose ?? 0 } : null;
    return { num: c.num, heading: c.heading, total: res?.total ?? 0, split, note: res?.suppressed ? `${res.total} vote${res.total === 1 ? "" : "s"} so far · shares shown from ${MIN_GROUP_SIZE}` : undefined };
  };
  const menuVotes = (key: string): MenuVote[] => {
    const mine = view.myVotes[key]?.stance;
    const canVote = view.open && !isOfficial;
    return (["support", "unsure", "oppose"] as VoteStance[]).map((s) => ({ key: s, label: STANCE_LABEL[s], on: mine === s, disabled: !canVote || pending, run: () => voteFromMenu(key, s) }));
  };
  const menuVoteNote = () => (isOfficial ? "officials do not vote in an official capacity" : !view.open ? (view.closedWhy ?? "voting is closed").replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase()) : undefined);

  const onPropose = () => (signedIn ? setProposing(true) : needSignIn());
  const onSupport = (p: Proposal) => {
    if (!signedIn || (!verified && !p.supported)) return needAccess(clause.key);
    start(async () => {
      const r = await supportProposal(p.id, view.slug);
      if (!r.ok) return toast(r.error, "info");
      if (r.data.supported) toast("Support recorded — one verified person, one voice");
      router.refresh();
    });
  };

  const onFollow = () => {
    if (!signedIn) return needSignIn();
    start(async () => {
      const r = await followBillAction(view.slug);
      if (!r.ok) return toast(r.error, "info");
      setFollowing(r.data.following);
      toast(r.data.following ? "Following: you’ll be notified about decisions and new versions" : "You no longer follow this bill", "bell");
    });
  };
  const threadActions: ThreadActions = {
    slug: view.slug, canAct: view.open && !isOfficial, signedIn, pending, onSupport, ago, onNeedSignIn: needSignIn,
    onReport: setReporting, onFix: setFixing, onAppeal: setAppealing,
  };
  const publicProps = props.filter((p) => p.moderation === "visible");
  const propCount = props.filter((p) => p.moderation !== "hidden").length;
  const total = publicProps.reduce((s, p) => s + p.supportCount, 0);
  const lead = Object.entries(publicProps.reduce<Record<string, number>>((m, p) => ((m[p.type] = (m[p.type] ?? 0) + p.supportCount), m), {})).sort((a, b) => b[1] - a[1])[0];
  const top = [...publicProps].sort((a, b) => b.supportCount - a.supportCount)[0];

  return (
    <>
      <div className="bill-head" id="billHead">
        <div className="bh-kicker">
          <Link href="/">Bills</Link><span aria-hidden>/</span>{view.draft ? "Drafts" : view.committee || "Before Parliament"}
          {!view.draft && <span className={`bh-status ${view.stageKey === "passed" || view.stageKey === "assent" ? "passed" : ""}`}>{view.stageKey === "passed" || view.stageKey === "assent"
            ? view.assent ? <><b>Now law.</b> Assented to on {new Date(view.assent.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}{view.assent.actNumber ? ` as ${view.assent.actNumber}` : ""}.</>
              : <><b>Passed by Parliament.</b> {view.stageKey === "assent" ? "Gone for Presidential assent." : "The House has passed this bill."}</>
            : <><b>Gazetted, before Parliament.</b> Changes now go through the committee.</>}</span>}
          {view.draft && <span className="bh-status draft"><b>Draft, not yet before Parliament.</b> Not gazetted or laid before the House.{view.draft.member && <> <Link href={`/drafts/${view.slug}`}>Open the drafting workspace</Link></>}</span>}
        </div>
        <div className="head-grid">
          <div>
            <h1>{view.title}</h1>
            <div className="bill-meta">
              {view.draft ? (
                <><span>Sponsors <b>{view.draft.sponsors.map((x) => x.name + (x.role === "lead" ? " (lead)" : "")).join(", ")}</b></span><span>Version <b>v{view.version}</b></span></>
              ) : (
                <><span>Sponsor <b>{view.sponsor}</b></span><span>Gazetted <b>{fmtDate(view.gazettedAt)}</b>{view.notice && <> · {view.notice.documentUrl ? <a href={view.notice.documentUrl} target="_blank" rel="noreferrer">{view.notice.number}</a> : view.notice.number}</>}</span>
                <span>First reading <b>{view.firstReadingAt ? fmtDate(view.firstReadingAt) : "Not yet set"}</b></span><span>Version <b>v{view.version}</b></span></>
              )}
              <span className="bill-links"><Link href={`/bills/${view.slug}/for-me`}>What it means for me</Link> · <Link href={`/compare?bill=${view.slug}`}>Compare versions</Link>{!view.draft && <> · <Link href={`/compare?bill=${view.slug}&mode=law`}>Existing law</Link></>}</span>
            </div>
            <div className="stage-mobile">Stage {view.stage + 1} of {view.stages.length} · <b>{view.stages[view.stage]}</b>{view.open ? ` · ${view.daysLeft} day${view.daysLeft === 1 ? "" : "s"} left` : ""}</div>
            <div className="bh-rail"><StageRail stages={view.stages} current={view.stage} /></div>
          </div>
          <div className="card countdown">
            {view.open ? (
              <>
                <span className="kicker" style={{ margin: 0 }}>{view.draft ? "Open for public consultation" : "Open for your say"}</span>
                <div><span className="big">{view.daysLeft === 0 ? "Closes today" : `${view.daysLeft} day${view.daysLeft === 1 ? "" : "s"}`}</span>{view.daysLeft > 0 && <span className="muted"> left to contribute</span>}</div>
                <Meter pct={100 - view.pct} tone="green" label="Time left to contribute" />
              </>
            ) : (
              <>
                <span className="kicker" style={{ margin: 0, color: "var(--muted)" }}>{view.stages[view.stage]}</span>
                <div className="muted" style={{ fontSize: 12.5 }}>Public input has closed. You can still read the bill and see the decision log.</div>
              </>
            )}
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              <button className={`btn sm ${following ? "" : "primary"}`} onClick={onFollow} disabled={pending}><Icon name={following ? "check" : "bell"} size={14} /> {following ? "Following" : "Follow"}</button>
              {view.canDraft && <Link className="btn sm" href={`/drafting/${view.slug}?clause=${clause.key}`}><Icon name="branch" size={14} /> Draft</Link>}
              {!view.draft && <a className="btn sm ghost" href={`/bills/${view.slug}/report`} title="Bill report for MPs: status, public input by clause and region, amendments"><Icon name="doc" size={14} /> Report</a>}
              {!view.draft && <a className="btn sm ghost" id="dlBtn" href={`/bills/${view.slug}/akn`} download><Icon name="download" size={14} /><span className="dl-long"> Akoma Ntoso XML</span></a>}
              {view.canEditSummaries && <Link className="btn sm ghost" href={`/bills/${view.slug}/summaries`}><Icon name="spark" size={14} /> Summaries</Link>}
              {view.canManageThemes && <Link className="btn sm ghost" href={`/bills/${view.slug}/themes`}><Icon name="chart" size={14} /> Themes</Link>}
            </div>
          </div>
        </div>
        <div className="tabs" role="tablist">
          {([["text", "Bill text"], ["views", "What people think"], ["log", "Decision log"], ["versions", "Versions"]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
              {l}{k === "log" && <span className="pill" style={{ marginLeft: 4 }}>{view.decisions.length}</span>}
            </button>
          ))}
        </div>
      </div>

      <HeadHeight />
      <AskGhazette slug={view.slug} version={String(view.version)} title={view.title} clause={{ key: clause.key, num: clause.num, heading: clause.heading }} aiAvailable={view.aiAvailable} onCite={(k) => { setTab("text"); setAsGazetted(false); select(k, { scroll: true }); }} />
      <div className="reader">
        <aside className="toc" data-sheet="toc" aria-label="Clauses">
          <div className="toc-head"><b>Clauses</b><span className="faint" style={{ marginLeft: 8, fontSize: 12 }}>{view.clauses.length} in {parts.length} parts</span>
            <button className="icon-btn sheet-x" onClick={() => setSheet(null)} aria-label="Close clause list"><Icon name="x" /></button></div>
          {parts.map((p) => (
            <Fragment key={p}>
              <h5>{p}</h5>
              {view.clauses.filter((c) => c.part === p).map((c) => {
                const n = forClause(c.key).length;
                return (
                  <button key={c.key} data-c={c.key} className={sel === c.key ? "on" : ""} onClick={() => { setSheet(null); setTab("text"); select(c.key, { scroll: true }); }}>
                    <span className="num">{c.num}</span><span>{c.heading}</span>{n > 0 && <span className="cnt">{n}</span>}
                  </button>
                );
              })}
            </Fragment>
          ))}
        </aside>

        <section className="doc" id="doc">
          {tab === "text" && (
            <>
              <div className="doc-tools">
                <label className="toggle"><input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} /><span className="sw" /><Icon name="spark" size={14} /> Plain-language summary</label>
                {amended && (
                  <div className="sort" role="group" aria-label="Which text to show">
                    <button className={!asGazetted ? "on" : ""} aria-pressed={!asGazetted} onClick={() => setAsGazetted(false)}>Working draft v{view.version}</button>
                    <button className={asGazetted ? "on" : ""} aria-pressed={asGazetted} onClick={() => setAsGazetted(true)}>As gazetted v1.0</button>
                  </div>
                )}
                <span className="spacer" />
                <select className="select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">{LANGS.map((l) => <option key={l}>{l}</option>)}</select>
              </div>
              <Guide key={view.version} view={view} lang={lang} select={key=>{setAsGazetted(false);select(key,{scroll:true})}} propose={view.canPropose ? key=>{select(key);onPropose()} : undefined}/>
              {plain && (
                <div className="bill-plain">
                  {view.plainSummary && <>
                    <span className="plain-label"><Icon name="spark" size={13} /> Plain-language overview · unofficial, not the law</span>
                    {view.plainSummary.text}{view.plainSummary.stale && <span className="faint" style={{ display: "block", fontSize: 12, marginTop: 4 }}>The bill has been amended since this overview was checked.</span>}
                  </>}
                  <div style={{ fontSize: 11.5, marginTop: view.plainSummary ? 6 : 0, opacity: .85 }}>Summaries are drafted with AI and checked by the bill&apos;s sponsor or the Clerk&apos;s Office before they appear. Only the legal text has force of law.</div>
                </div>
              )}
              {amended && <div className="lang-note"><Icon name="info" size={14} /> {asGazetted ? "This is the text as published in the Gazette. It never changes." : "This working draft includes amendments adopted since the bill was gazetted. The House decides them at the Consideration Stage; the gazetted text is unchanged."}</div>}
              <div className="paper">
                <div style={{ textAlign: "center", marginBottom: 10 }}>
                  <div className="faint" style={{ fontSize: 12, letterSpacing: ".12em", textTransform: "uppercase" }}>A Bill entitled</div>
                  <div style={{ fontFamily: "var(--serif)", fontSize: 24, marginTop: 4 }}>{view.title.replace(/, \d{4}$/, "")}</div>
                  <div className="muted" style={{ fontFamily: "var(--serif)", fontStyle: "italic", marginTop: 6 }}>{view.summary}</div>
                </div>
                {parts.map((p) => (
                  <Fragment key={p}>
                    <div className="part-title">{p}</div>
                    {view.clauses.filter((c) => c.part === p).map((c) => {
                      const n = forClause(c.key).length;
                      return (
                        <article key={c.key} data-c={c.key} tabIndex={0}
                          className={`clause ${sel === c.key ? "on" : ""} ${!asGazetted && c.text !== c.gazettedText ? "changed" : ""}`}
                          aria-haspopup="menu" aria-expanded={menu?.key === c.key}
                          onContextMenu={(e) => onClauseMenu(e, c.key)} {...longPress(c.key)}
                          onClick={() => select(c.key, { openSheet: true })} onKeyDown={(e) => e.key === "Enter" && select(c.key, { openSheet: true })}>
                          <div className="badges">{n > 0 && <span className="pill gold">{n} proposal{n > 1 ? "s" : ""}</span>}</div>
                          <h3 className="c-head"><span className="n">{c.num}.</span>{c.heading}</h3>
                          <div className="c-text">{subsections(asGazetted ? c.gazettedText : c.text).filter((t, i) => !(i === 0 && new RegExp(`^\\s*${c.num}\\.?\\s*$`).test(t))).map((t, i) => <p key={i}><CiteText text={t} linkTo={view.constitutionLinks ? "/law/constitution" : null} acts={view.actLinks} /></p>)}</div>
                          {/* Summaries describe the working draft; next to amended gazetted text they would mislead. */}
                          {plain && c.plain && !(asGazetted && c.text !== c.gazettedText) && (
                            <div className="plain"><Icon name="spark" size={14} /><span>
                              <span className="plain-label">Unofficial summary · not the law</span>{c.plain.text}
                              {c.plain.stale && <span className="plain-stale">Written for an earlier wording of this clause. It is being checked again.</span>}
                            </span></div>
                          )}
                          {plain && c.plain && asGazetted && c.text !== c.gazettedText && <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>The summary describes the amended working draft, so it is hidden next to the gazetted text.</div>}
                          <ReactionBar view={view} clauseKey={c.key} signedIn={signedIn} verified={verified} isOfficial={isOfficial} onNeedAccess={() => needAccess(c.key)} />
                        </article>
                      );
                    })}
                  </Fragment>
                ))}
              </div>
            </>
          )}
          {tab === "views" && <ViewsTab view={view} onOpenClause={(k) => { setTab("text"); select(k, { scroll: true, openSheet: true }); }} />}
          {tab === "log" && (
            <div className="paper">
              <h2 style={{ fontSize: 20, margin: "0 0 2px" }}>Decision log</h2>
              <p className="muted" style={{ margin: "0 0 12px" }}>Every proposal and change request receives a recorded decision with a reason. This log is public and permanent.</p>
              {view.decisions.length ? (
                <table className="t"><thead><tr><th>Clause</th><th>Item</th><th>Decision</th><th>Reason</th><th>Version</th></tr></thead>
                  <tbody>{view.decisions.map((d) => (
                    <tr key={d.id}><td><b>{d.clauseNum}</b> {d.clauseHeading}</td>
                      <td>{d.targetType === "change_request" ? `Change request ${d.targetRef}` : "Citizen proposal"}<div className="faint" style={{ fontSize: 12 }}>{fmtDate(d.createdAt)} · {d.by}</div></td>
                      <td><span className={`pill ${d.outcome === "not_adopted" ? "red" : "green"}`}>{OUTCOME_LABEL[d.outcome]}</span></td>
                      <td style={{ maxWidth: 280 }}>{d.reason}</td><td>v{d.version}</td></tr>
                  ))}</tbody></table>
              ) : <div className="empty">No decisions yet.</div>}
              {minority && <MinorityStatements slug={view.slug} items={minority.items} canFile={minority.canFile} reportLaid={minority.reportLaid} />}
              <p className="faint" style={{ fontSize: 12.5, marginTop: 14 }}>
                <b>Moderation on this bill:</b> {view.moderation.removed} proposal{view.moderation.removed === 1 ? "" : "s"} removed, {view.moderation.held} waiting for review, {view.moderation.restored} restored on appeal. Moderators publish or remove with a reason; they never edit what people wrote.
              </p>
            </div>
          )}
          {tab === "versions" && (
            <div className="paper">
              {view.steps.length > 0 && (
                <>
                  <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>Steps in the House</h2>
                  <table className="t" style={{ marginBottom: 22 }}><thead><tr><th>Date</th><th>Step</th><th>Record</th></tr></thead>
                    <tbody>{view.steps.map((s, i) => <tr key={i}><td>{fmtDate(s.occurredAt)}</td><td><b>{s.stage}</b></td><td className="muted">{s.reference ?? "—"}</td></tr>)}</tbody></table>
                </>
              )}
              <h2 style={{ fontSize: 20, margin: "0 0 2px" }}>Version history</h2>
              <p className="muted" style={{ margin: "0 0 12px" }}>Version 1.0 is the text as gazetted and never changes. Each adopted amendment creates a new numbered version of the working draft. Every version is hash-chained to the one before it, so the record cannot be quietly altered.</p>
              {view.versions.map((v) => {
                const c = view.clauses.find((x) => x.key === v.clauseKey);
                return (
                  <div key={v.number} className="card" style={{ padding: "14px 16px", marginBottom: 10 }}>
                    <div className="row" style={{ marginBottom: v.oldText ? 10 : 4, flexWrap: "wrap" }}>
                      <span className={`pill ${v.source === "gazette" ? "outline" : "green"}`}>v{v.number}</span>
                      <b>{v.source === "gazette" ? "As published in the Gazette" : v.source.startsWith("import: ") ? `Whole text: ${v.source.slice(8)}` : v.source === "import" || v.source === "draft" ? "First draft" : `Clause ${c?.num} · ${c?.heading}`}</b>
                      <span className="spacer" /><span className="faint" style={{ fontSize: 12 }}>{v.source !== "gazette" && !v.source.startsWith("import") && v.source !== "draft" && `${v.source} · `}{v.source.startsWith("import") && "Imported from a file · "}{fmtDate(v.createdAt)}</span>
                    </div>
                    {v.oldText && v.newText && <Diff from={v.oldText} to={v.newText} />}
                    <div className="hash" style={{ marginTop: 6 }}>sha256 {v.hash}</div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="side" id="side" data-sheet="side" aria-label="Contributions">
          <div className="side-head">
            <div className="row"><div style={{ flex: 1, minWidth: 0 }}><div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>CLAUSE {clause.num}</div><h3>{clause.heading}</h3></div>
              <button className="icon-btn sheet-x" onClick={() => setSheet(null)} aria-label="Close"><Icon name="x" /></button></div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn primary" style={{ flex: 1 }} disabled={!view.open || isOfficial} onClick={onPropose}><Icon name="plus" size={15} /> Propose a change</button>
            </div>
            {!view.open && <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Public input is closed for this bill.</div>}
            {view.open && isOfficial && <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Officials can’t submit proposals in an official capacity.</div>}
          </div>
          <div className="side-body">
            <VotePanel key={`${clause.key}-${regionsOpen}`} initialRegions={regionsOpen} view={view} clauseKey={clause.key} signedIn={signedIn} verified={verified} isOfficial={isOfficial} onNeedAccess={() => needAccess(clause.key)} />
            {view.themes[clause.key]?.themes.length ? <ClauseThemes t={view.themes[clause.key]} /> : (
              <div className="ai-box"><span className="ai-mark"><Icon name="spark" size={13} /> Summary of public input</span>
                <p>{publicProps.length && lead && top ? <>{fmtNum(total)} supporter{total === 1 ? "" : "s"} so far. Most support <b>{VERB[lead[0]]}</b> this clause. The leading concern: “{top.reason.split(".")[0]}.”</> : "No proposals yet on this clause. Be the first to share a view."}</p></div>
            )}
            <div className="row"><b style={{ fontSize: 14 }}>{propCount} proposal{propCount === 1 ? "" : "s"}</b><span className="spacer" />
              <div className="sort"><button className={sort === "support" ? "on" : ""} onClick={() => setSort("support")}>Most supported</button><button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>Newest</button></div></div>
            {props.length ? props.map((p) => p.moderation === "hidden" ? (
              <div className="prop is-hidden" key={p.id}>
                <div className="faint" style={{ fontSize: 12.5 }}>This proposal is no longer shown.</div>
                <Discussion root={p} tree={tree} a={threadActions} />
              </div>
            ) : (
              <div className={`prop ${p.moderation !== "visible" ? `is-${p.moderation}` : ""}`} key={p.id}>
                {p.moderation === "held" && <div className="mod-banner held"><b>Waiting for a moderator.</b> Only you can see this proposal until it has been reviewed, usually within a day.</div>}
                {p.moderation === "returned" && (
                  <div className="mod-banner held"><b>Sent back for you to fix.</b> {p.moderationReason} Only you can see it until you resubmit.
                    <div style={{ marginTop: 6 }}><button className="btn sm" onClick={() => setFixing(p)}>Edit and resubmit</button></div>
                  </div>
                )}
                {p.moderation === "removed" && (
                  <div className="mod-banner removed"><b>Removed by a moderator.</b> {p.moderationReason}
                    <div style={{ marginTop: 6 }}>{p.appealStatus === "open" ? "Your appeal is waiting for a different moderator." : p.appealStatus === "upheld" ? "Your appeal was reviewed and the removal stands." : <button className="btn sm" onClick={() => setAppealing(p)}>Appeal this decision</button>}</div>
                  </div>
                )}
                <div className="row"><span className={`pill ${TYPE_PILL[p.type]}`}>{cap(p.type)}</span><span className={`pill ${STATUS_PILL[p.status]}`}>{PROPOSAL_STATUS_LABEL[p.status]}</span><span className="spacer" /><span className="faint" style={{ fontSize: 11.5 }}>{ago(p.createdAt)}</span></div>
                {p.type === "delete" ? <div className="ptext del">Delete this clause</div> : p.text ? <div className="ptext">{p.text}</div> : null}
                <div className="reason">{p.reason}</div>
                {p.reply && <div className="reply"><b>{view.draft ? "Response from the sponsors" : "Response from the committee"}</b>{p.reply}</div>}
                <div className="row"><span className="who">{p.authorVerified && <Icon name="shield" size={13} />} {p.authorProfile ? <Link href={`/people/${p.authorId}`} style={{ color: "inherit" }}>{p.author}</Link> : p.author}{p.mine ? " (you)" : ""}{!p.authorVerified && " · identity not verified"}</span><span className="spacer" />
                  {!p.mine && p.moderation === "visible" && (p.reported ? <span className="faint" style={{ fontSize: 11.5 }}>Reported</span>
                    : <button className="linkish" style={{ color: "var(--faint)", fontWeight: 500 }} onClick={() => (signedIn ? setReporting(p) : needSignIn())}>Report</button>)}
                  <button className={`support ${p.supported ? "on" : ""}`} aria-pressed={p.supported} disabled={pending || !view.open || isOfficial || p.moderation !== "visible"} onClick={() => onSupport(p)}><Icon name="up" size={14} /> {fmtNum(p.supportCount)}</button></div>
                <Discussion root={p} tree={tree} a={threadActions} />
              </div>
            )) : <div className="empty">Nothing here yet.</div>}
          </div>
        </aside>
      </div>

      <div className="sheet-backdrop" onClick={() => setSheet(null)} />
      <nav className="mbar" aria-label="Bill actions">
        <button className="btn mb-toc" onClick={() => setSheet("toc")} aria-label="Clause list"><Icon name="dense" size={20} /></button>
        <button className="mb-clause" onClick={() => setSheet("side")}><small>Clause {clause.num} · {propCount} proposal{propCount === 1 ? "" : "s"}</small><span>{clause.heading}</span></button>
        <button className="btn primary" disabled={!view.open || isOfficial} onClick={onPropose}><Icon name="plus" size={16} /> Propose</button>
      </nav>

      {menu && (() => { const c = view.clauses.find((x) => x.key === menu.key)!; return <ClauseMenu x={menu.x} y={menu.y} title={`Clause ${c.num} · ${c.heading}`} clause={menuClause(menu.key)} votes={menuVotes(menu.key)} voteNote={menuVoteNote()} sections={menuSections(menu.key)} onClose={closeMenu} />; })()}
      {proposing && (
        <ProposeModal view={view} canSupport={verified} clauseKey={clause.key} onClose={() => setProposing(false)}
          onDone={(supportedExisting, held) => {
            setProposing(false); setSort("new"); router.refresh();
            toast(supportedExisting ? "Added your support to the existing proposal" : held ? "Submitted. A moderator will review it before it appears publicly." : "Proposal submitted. You’ll be notified when it is reviewed.", held ? "info" : "check");
            if (isMobile()) setSheet("side");
          }} />
      )}
      {reporting && <ReportModal p={reporting} slug={view.slug} onClose={() => setReporting(null)} onDone={() => { setReporting(null); router.refresh(); toast("Thanks. A moderator will review it; it stays visible meanwhile.", "shield"); }} />}
      {fixing && <ResubmitModal p={fixing} slug={view.slug} onClose={() => setFixing(null)} onDone={() => { setFixing(null); router.refresh(); toast("Sent back to the moderators. You’ll hear once it is reviewed.", "shield"); }} />}
      {appealing && <AppealModal p={appealing} slug={view.slug} onClose={() => setAppealing(null)} onDone={() => { setAppealing(null); router.refresh(); toast("Appeal sent. A different moderator will review it.", "shield"); }} />}
    </>
  );
}

/** Published themes on a clause: each of at least MIN_GROUP people, quoted without names. */
function ClauseThemes({ t }: { t: BillView["themes"][string] }) {
  const [open, setOpen] = useState<string | null>(null);
  const note = groupingNote(t.themes);
  return (
    <div className="ai-box">
      <span className="ai-mark"><Icon name="spark" size={13} /> Main concerns{note ? ` · ${note}` : ""}</span>
      <ul style={{ listStyle: "none", padding: 0, margin: "6px 0 0" }}>
        {t.themes.map((x) => (
          <li key={x.id} style={{ margin: "6px 0" }}>
            <div className="row" style={{ gap: 6, alignItems: "baseline" }}><b style={{ flex: 1 }}>{x.label}</b><span className="faint" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>{fmtNum(x.people)} people</span></div>
            {x.summary && <div className="muted" style={{ fontSize: 12.5 }}>{x.summary}</div>}
            {x.quotes.length > 0 && <button className="linkish" style={{ fontSize: 11.5 }} aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? "Hide examples" : "Examples"}</button>}
            {open === x.id && x.quotes.map((q, i) => <blockquote key={i} style={{ margin: "4px 0 0", paddingLeft: 8, borderLeft: "2px solid #e0d8f7", fontSize: 12.5 }}>“{q}”</blockquote>)}
          </li>
        ))}
      </ul>
      <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>
        Proposals, replies and vote reasons grouped into themes. Counts are verified people, each counted once per theme. Only themes of at least 10 people are shown{t.smaller ? `; ${t.smaller} smaller ${t.smaller === 1 ? "one is" : "ones are"} left out` : ""}. Examples are quoted without names.
      </div>
    </div>
  );
}

function ReportModal({ p, slug, onClose, onDone }: { p: Proposal; slug: string; onClose: () => void; onDone: () => void }) {
  const [category, setCategory] = useState<string>("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <Modal title={p.type === "reply" ? "Report this reply" : "Report this proposal"} eyebrow="MODERATION" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!category || pending} onClick={() => start(async () => { const r = await reportAction(p.id, category, note, slug); if (r.ok) onDone(); else setError(r.error); })}>Send report</button></>}>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Report proposals that break the community rules. Disagreeing with a proposal is not a reason to report it; support a different one or write your own.</p>
      <div className="field"><label>What is wrong?</label>
        {REPORT_CATEGORIES.map((c) => (
          <label key={c} className="toggle" style={{ display: "flex", margin: "6px 0", fontWeight: 400 }}>
            <input type="radio" name="cat" value={c} checked={category === c} onChange={() => setCategory(c)} style={{ display: "inline" }} /> {CATEGORY_LABEL[c]}
          </label>
        ))}
      </div>
      <div className="field"><label>Anything else? <span className="faint" style={{ fontWeight: 400 }}>(optional)</span></label><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></div>
      {error && <div className="err" role="alert">{error}</div>}
    </Modal>
  );
}

function ResubmitModal({ p, slug, onClose, onDone }: { p: Proposal; slug: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState(p.text);
  const [reason, setReason] = useState(p.reason);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const wording = p.type === "amend" || p.type === "insert";
  return (
    <Modal title="Fix and resubmit your proposal" eyebrow="MODERATION" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={pending} onClick={() => start(async () => { const r = await resubmitAction(p.id, text, reason, slug); if (r.ok) onDone(); else setError(r.error); })}>Resubmit</button></>}>
      <div className="mod-banner held" style={{ marginBottom: 10 }}><b>What to fix:</b> {p.moderationReason}</div>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Change what the moderator pointed out and send it back. A moderator reviews it again before it is public. Your supporters stay with it.</p>
      {wording && <div className="field"><label>Suggested wording</label><textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} /></div>}
      <div className="field"><label>Your reason</label><textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1500} /></div>
      {error && <div className="err" role="alert">{error}</div>}
    </Modal>
  );
}

function AppealModal({ p, slug, onClose, onDone }: { p: Proposal; slug: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <Modal title="Appeal the removal" eyebrow="MODERATION" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={pending} onClick={() => start(async () => { const r = await appealAction(p.id, text, slug); if (r.ok) onDone(); else setError(r.error); })}>Send appeal</button></>}>
      <div className="mod-banner removed" style={{ marginBottom: 10 }}><b>Reason given:</b> {p.moderationReason}</div>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>You can appeal once. A different moderator will read your proposal and your explanation, and either restore it or keep the removal, with a reason.</p>
      <div className="field"><label>Why should it be restored?</label><textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} /></div>
      {error && <div className="err" role="alert">{error}</div>}
    </Modal>
  );
}

/** Keeps the reader's pane height in step with the header's real height. */
function HeadHeight() {
  useEffect(() => {
    const set = () => { const h = document.getElementById("billHead"); if (h) document.documentElement.style.setProperty("--head-h", h.offsetHeight + "px"); };
    set();
    window.addEventListener("resize", set);
    const ro = new ResizeObserver(set);
    const h = document.getElementById("billHead");
    if (h) ro.observe(h);
    return () => { window.removeEventListener("resize", set); ro.disconnect(); };
  }, []);
  return null;
}

function ProposeModal({ view, canSupport, clauseKey, onClose, onDone }: { view: BillView; canSupport: boolean; clauseKey: string; onClose: () => void; onDone: (supportedExisting: boolean, held?: boolean) => void }) {
  const clause = view.clauses.find((c) => c.key === clauseKey)!;
  const [type, setType] = useState<"keep" | "amend" | "delete" | "insert">("amend");
  const [text, setText] = useState(clause.text);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const changeType = (t: typeof type) => {
    setType(t);
    if (t === "insert" && text === clause.text) setText("");
    if (t === "amend" && !text) setText(clause.text);
  };
  const probe = `${text !== clause.text ? text : ""} ${reason}`;
  const similar = useMemo(() => {
    if (probe.trim().length < 12) return null;
    return view.proposals.filter((p) => p.clauseKey === clauseKey && !p.mine && p.moderation === "visible")
      .map((p) => ({ p, s: similarity(probe, `${p.reason} ${p.text}`) }))
      .filter((x) => x.s > 0.15).sort((a, b) => b.s - a.s)[0]?.p ?? null;
  }, [probe, view.proposals, clauseKey]);

  const submit = () => start(async () => {
    setError("");
    const r = await submitProposal({ billSlug: view.slug, clauseKey, type, text, reason });
    if (r.ok) onDone(false, r.data.held); else setError(r.error);
  });
  const supportInstead = (id: string, already: boolean) => start(async () => {
    if (!already) { const r = await supportProposal(id, view.slug); if (!r.ok) return setError(r.error); }
    onDone(true);
  });

  return (
    <Modal eyebrow={`${view.title} · CLAUSE ${clause.num}`} title={`Propose a change to “${clause.heading}”`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={pending} onClick={submit}>{pending ? <span className="spinner" /> : null} Submit proposal</button></>}>
      <div className="field"><label>What do you want to do?</label>
        <div className="seg">{(["keep", "amend", "delete", "insert"] as const).map((t) => <button key={t} className={type === t ? "on" : ""} onClick={() => changeType(t)}>{cap(t)}</button>)}</div></div>
      {(type === "amend" || type === "insert") && (
        <div className="field"><label>{type === "insert" ? "New text to insert" : "Your suggested wording"}</label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 120, fontFamily: "var(--serif)", fontSize: 15 }} />
          {type === "amend" && text !== clause.text && <Diff from={clause.text} to={text} className="diff" />}
        </div>
      )}
      <div className="field"><label>Why? <span className="faint" style={{ fontWeight: 400 }}>— this helps drafters decide</span></label>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain the problem and who it affects…" /></div>
        <ImproveReason view={view} clause={clauseKey} reason={reason} apply={setReason}/>
      {similar && (
        <div className="similar">
          <div className="ai-mark" style={{ color: "var(--gold)" }}><Icon name="spark" size={13} /> Similar proposal found</div>
          <div style={{ margin: "6px 0 8px" }}>“{similar.reason}” — <b>{fmtNum(similar.supportCount)}</b> supporters</div>
          {(canSupport || similar.supported) && <button className="btn sm" disabled={pending} onClick={() => supportInstead(similar.id, similar.supported)}><Icon name="up" size={13} /> {similar.supported ? "You already support it — close" : "Support it instead"}</button>}
        </div>
      )}
      {error && <div className="err" role="alert">{error}</div>}
      <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}><Icon name="shield" size={13} /> Your name is never shown unless you chose to show it.</div>
    </Modal>
  );
}

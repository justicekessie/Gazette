"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { ModerationQueue } from "@/lib/queries";
import type { moderationTeam } from "@/lib/services/moderation";
import type { VoteAlert } from "@/lib/services/clause-votes";
import { CATEGORY_LABEL, REASON_TEMPLATES, REPORT_CATEGORIES, cap } from "@/lib/domain";
import { createContext, useContext } from "react";

/** Reply templates the moderation team has saved, offered next to the built-in ones. */
const TeamTemplates = createContext<{ name: string; body: string }[]>([]);
import { fmtDate } from "@/lib/text";
import { bulkModerateAction, claimAction, decideAppealAction, escalateAction, moderateAction, voteReviewAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

type Item = ModerationQueue["pending"][number];
type Team = Awaited<ReturnType<typeof moderationTeam>>;
type Tab = "queue" | "appeals" | "votes" | "decided" | "team";
type Filter = "all" | "held" | "reported" | "escalated" | "unclaimed" | "mine" | "duplicates";

const FILTERS: [Filter, string][] = [
  ["all", "Everything"], ["held", "Held by screening"], ["reported", "Reported"], ["escalated", "Escalated"],
  ["unclaimed", "Nobody on it"], ["mine", "Claimed by me"], ["duplicates", "Possible duplicates"],
];

function matches(p: Item, f: Filter) {
  switch (f) {
    case "held": return p.moderation === "held";
    case "reported": return p.reports.length > 0;
    case "escalated": return !!p.escalated;
    case "unclaimed": return !p.claimed;
    case "mine": return !!p.claimed?.mine;
    case "duplicates": return !!p.cluster;
    default: return true;
  }
}

function hoursAgo(iso: string) {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000);
  return h < 1 ? "just now" : h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function ProposalBody({ p }: { p: Item }) {
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {p.moderation === "held" && <span className="pill gold">{p.resubmissions ? `Resubmitted${p.resubmissions > 1 ? ` ×${p.resubmissions}` : ""}` : "Held by screening"}</span>}
        {p.moderation === "removed" && <span className="pill red">Removed</span>}
        {p.moderation === "returned" && <span className="pill blue">With author</span>}
        {p.reports.length > 0 && <span className="pill red">{p.reports.length} report{p.reports.length > 1 ? "s" : ""}</span>}
        <span className="pill outline">{cap(p.type)}</span>
        <span className="spacer" /><span className="faint" style={{ fontSize: 12 }}>{fmtDate(p.createdAt)}</span>
      </div>
      <div className="faint" style={{ fontSize: 12.5, marginTop: 6 }}><Link href={`/bills/${p.billSlug}?clause=${p.clauseKey}`}>{p.billTitle}</Link> · Clause {p.clauseNum} “{p.clauseHeading}” · {p.author}</div>
      {p.inReplyTo && <div className="faint" style={{ fontSize: 12.5, borderLeft: "2px solid var(--line)", paddingLeft: 8, margin: "4px 0" }}>In reply to: “{p.inReplyTo.length > 200 ? `${p.inReplyTo.slice(0, 200)}…` : p.inReplyTo}”</div>}
      {p.type === "delete" ? <div className="ptext" style={{ color: "var(--red)", textDecoration: "line-through" }}>Delete this clause</div> : p.text ? <div className="ptext">{p.text}</div> : null}
      <div style={{ fontSize: 13.5 }}>{p.reason}</div>
      {p.flags.length > 0 && (
        <div style={{ marginTop: 10 }}>{p.flags.map((f, i) => <div key={i} className="flag warning" style={{ marginTop: 4 }}><Icon name="info" /><div><b>{CATEGORY_LABEL[f.category]}</b>{f.reason}</div></div>)}</div>
      )}
      {p.reports.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}><b>Reports:</b> {p.reports.map((r, i) => <span key={i}>{i > 0 && " · "}{CATEGORY_LABEL[r.category]}{r.note ? ` (“${r.note}”)` : ""}</span>)}</div>
      )}
    </>
  );
}

/** What a moderator needs to judge the item fairly, without leaving the page. */
function Context({ p, onSelectCluster }: { p: Item; onSelectCluster: () => void }) {
  const h = p.history;
  const total = h.visible + h.held + h.returned + h.removed;
  const closes = p.closesAt ? new Date(p.closesAt) : null;
  const closingSoon = closes && closes > new Date() && closes.getTime() - Date.now() < 48 * 3_600_000;
  return (
    <div className="mc-context">
      {p.escalated && <div className="flag conflict"><Icon name="alert" /><div><b>Escalated {fmtDate(p.escalated.at)}. An admin decides this item.</b>{p.escalated.note}</div></div>}
      {p.burst && <div className="flag warning"><Icon name="alert" /><div><b>Report burst</b>Three or more reports arrived within an hour. Check whether this is a coordinated campaign against a legitimate view before removing.</div></div>}
      {p.cluster && <div className="flag warning"><Icon name="users" /><div><b>{p.clusterSize} near-identical items on this clause</b>Likely copy-and-paste. <button className="linklike" onClick={onSelectCluster}>Select all {p.clusterSize}</button> to decide them together.</div></div>}
      {closingSoon && <div className="flag warning"><Icon name="clock" /><div><b>Input closes {fmtDate(p.closesAt!)}</b>If this proposal is legitimate, publish it before the window shuts.</div></div>}
      <div className="mc-history">
        <b>Author’s record</b>
        {total <= 1 ? <span className="faint">First proposal from this person.</span> : (
          <span>{total} proposals: {h.visible} public, {h.held} waiting, {h.returned} sent back, {h.removed} removed</span>
        )}
      </div>
      <details className="mc-clause"><summary>Clause {p.clauseNum} as it stands</summary><div className="ptext">{p.clauseText}</div></details>
    </div>
  );
}

function Decide({ p, isAdmin, onDone, reasonRef, catRef }: {
  p: Item; isAdmin: boolean; onDone: (msg: string) => void;
  reasonRef: React.RefObject<HTMLTextAreaElement | null>; catRef: React.RefObject<HTMLSelectElement | null>;
}) {
  const [category, setCategory] = useState<string>(p.flags[0]?.category ?? p.reports[0]?.category ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const locked = (!!p.escalated && !isAdmin) || (!!p.claimed && !p.claimed.mine) || p.mine;

  const run = useCallback((what: "publish" | "remove" | "return" | "escalate" | "claim" | "release") => start(async () => {
    setError("");
    if ((what === "remove" || what === "return") && !category) { catRef.current?.focus(); return setError("Choose a category first."); }
    if ((what === "remove" || what === "return" || what === "escalate") && reason.trim().length < 10) { reasonRef.current?.focus(); return setError(what === "escalate" ? "Say why this needs an admin." : "Give the author a reason (at least 10 characters)."); }
    const r = what === "claim" || what === "release" ? await claimAction(p.id, what === "release")
      : what === "escalate" ? await escalateAction(p.id, reason)
      : await moderateAction(p.id, what, category, reason, p.billSlug);
    if (!r.ok) return setError(r.error);
    onDone({
      publish: p.moderation === "held" ? "Published. The author has been told." : "Reports dismissed; the proposal stays up.",
      remove: "Removed. The author has been told why and can appeal.",
      return: "Sent back. The author can fix it and resubmit.",
      escalate: "Escalated. Admins have been told.",
      claim: "Claimed for 15 minutes.",
      release: "Released.",
    }[what]);
  }), [category, reason, p, onDone, reasonRef, catRef]);

  // Keyboard shortcuts for the open item.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input, textarea, select, [role=dialog]")) return;
      const map: Record<string, Parameters<typeof run>[0]> = { p: "publish", x: "remove", r: "return", e: "escalate", c: p.claimed?.mine ? "release" : "claim" };
      if (map[e.key] && !locked) { e.preventDefault(); run(map[e.key]); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [run, locked, p.claimed]);

  if (p.mine) return <div className="faint mc-decide">You wrote this proposal, so another moderator decides it.</div>;
  if (p.escalated && !isAdmin) return <div className="faint mc-decide">Escalated to an admin. You can read it but not decide it.</div>;
  if (p.claimed && !p.claimed.mine) return <div className="faint mc-decide">{p.claimed.by} is reviewing this item. Their claim lapses after 15 minutes without a decision.</div>;
  const team = useContext(TeamTemplates);
  const templates = [...(category ? REASON_TEMPLATES[category] ?? [] : []), ...team.map((t) => t.body)];
  return (
    <div className="mc-decide">
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <select ref={catRef} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">Category…</option>
          {REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
        {templates.length > 0 && (
          <select value="" onChange={(e) => e.target.value && setReason(e.target.value)} aria-label="Start from a template">
            <option value="">Start from a template…</option>
            {templates.map((t) => <option key={t} value={t}>{t.length > 70 ? t.slice(0, 68) + "…" : t}</option>)}
          </select>
        )}
      </div>
      <textarea ref={reasonRef} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason shown to the author (or, to escalate, a note for the admin)" aria-label="Reason" maxLength={1500} />
      <div className="mc-buttons">
        <button className="btn primary" disabled={pending} onClick={() => run("publish")}><Icon name="check" size={14} /> {p.moderation === "held" ? "Publish" : "Keep up"} <kbd>P</kbd></button>
        <button className="btn" disabled={pending} onClick={() => run("return")}><Icon name="back" size={14} /> Return to author <kbd>R</kbd></button>
        <button className="btn danger" disabled={pending} onClick={() => run("remove")}><Icon name="x" size={14} /> Remove <kbd>X</kbd></button>
        <span className="spacer" />
        {!p.escalated && <button className="btn" disabled={pending} onClick={() => run("escalate")}><Icon name="alert" size={14} /> Escalate <kbd>E</kbd></button>}
        <button className="btn" disabled={pending} onClick={() => run(p.claimed?.mine ? "release" : "claim")}><Icon name="lock" size={14} /> {p.claimed?.mine ? "Release" : "Claim"} <kbd>C</kbd></button>
      </div>
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}

function BulkBar({ ids, onDone, onClear }: { ids: string[]; onDone: (msg: string) => void; onClear: () => void }) {
  const [category, setCategory] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const run = (action: "publish" | "remove" | "return") => start(async () => {
    setError("");
    const r = await bulkModerateAction(ids, action, category, reason);
    if (!r.ok) return setError(r.error);
    const { done, failed } = r.data;
    if (failed.length) setError(`${failed.length} not decided: ${[...new Set(failed.map((f) => f.error))].join(" ")}`);
    onDone(`${done} item${done === 1 ? "" : "s"} ${action === "publish" ? "published" : action === "remove" ? "removed" : "sent back"}.`);
    if (!failed.length) onClear();
  });
  return (
    <div className="mc-bulk">
      <div className="row"><b>{ids.length} selected</b><span className="spacer" /><button className="linklike" onClick={onClear}>Clear</button></div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category for selected">
          <option value="">Category…</option>
          {REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="One reason for all" aria-label="Reason for selected" />
      </div>
      <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <button className="btn sm primary" disabled={pending} onClick={() => run("publish")}>Publish all</button>
        <button className="btn sm" disabled={pending} onClick={() => run("return")}>Return all</button>
        <button className="btn sm danger" disabled={pending} onClick={() => run("remove")}>Remove all</button>
      </div>
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}

function Console({ data, onDone, initialFilter }: { data: ModerationQueue; onDone: (msg: string) => void; initialFilter: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [bill, setBill] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const catRef = useRef<HTMLSelectElement>(null);
  const lastIndex = useRef(0);

  const bills = useMemo(() => [...new Map(data.pending.map((p) => [p.billSlug, p.billTitle])).entries()], [data.pending]);
  const list = useMemo(() => data.pending.filter((p) => matches(p, filter) && (!bill || p.billSlug === bill)), [data.pending, filter, bill]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([f]) => [f, data.pending.filter((p) => matches(p, f)).length])), [data.pending]);

  // Keep a sensible item open as the list changes after each decision.
  useEffect(() => {
    if (!list.length) { setOpenId(null); return; }
    const i = list.findIndex((p) => p.id === openId);
    if (i >= 0) lastIndex.current = i;
    else setOpenId(list[Math.min(lastIndex.current, list.length - 1)].id);
  }, [list, openId]);
  useEffect(() => { setSelected((s) => new Set([...s].filter((id) => data.pending.some((p) => p.id === id)))); }, [data.pending]);

  const open = list.find((p) => p.id === openId) ?? null;
  const move = useCallback((d: number) => {
    const i = list.findIndex((p) => p.id === openId);
    const next = list[Math.max(0, Math.min(list.length - 1, i + d))];
    if (next) { setOpenId(next.id); document.getElementById(`mc-${next.id}`)?.scrollIntoView({ block: "nearest" }); }
  }, [list, openId]);
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input, textarea, select, [role=dialog]")) return;
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === " " && openId && t.tagName !== "BUTTON") { e.preventDefault(); toggle(openId); }
      else if (e.key === "/") { e.preventDefault(); reasonRef.current?.focus(); }
      else if (e.key === "?") setHelp((h) => !h);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [move, openId]);

  return (
    <div className="mc">
      <aside className="mc-filters">
        {FILTERS.map(([f, l]) => (
          <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{l}<span>{counts[f]}</span></button>
        ))}
        {bills.length > 1 && (
          <select value={bill} onChange={(e) => setBill(e.target.value)} aria-label="Bill">
            <option value="">All bills</option>
            {bills.map(([slug, title]) => <option key={slug} value={slug}>{title}</option>)}
          </select>
        )}
        {data.returned > 0 && <div className="faint" style={{ fontSize: 12, marginTop: 12 }}>{data.returned} sent back and waiting for their authors.</div>}
        <button className="linklike" style={{ marginTop: 12, fontSize: 12 }} onClick={() => setHelp((h) => !h)}>Keyboard shortcuts <kbd>?</kbd></button>
        {help && (
          <dl className="mc-keys">
            <dt>J / K</dt><dd>Next / previous</dd><dt>Space</dt><dd>Select for bulk</dd>
            <dt>P</dt><dd>Publish or keep up</dd><dt>R</dt><dd>Return to author</dd><dt>X</dt><dd>Remove</dd>
            <dt>E</dt><dd>Escalate to admin</dd><dt>C</dt><dd>Claim / release</dd><dt>/</dt><dd>Write the reason</dd>
          </dl>
        )}
      </aside>

      <div className="mc-list" role="listbox" aria-label="Moderation queue">
        {selected.size > 0 && <BulkBar ids={[...selected]} onDone={onDone} onClear={() => setSelected(new Set())} />}
        {list.length ? list.map((p) => (
          <div key={p.id} id={`mc-${p.id}`} role="option" aria-selected={p.id === openId} className={`mc-row ${p.id === openId ? "on" : ""}`} onClick={() => setOpenId(p.id)}>
            <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} onClick={(e) => e.stopPropagation()} aria-label="Select" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                <span className={`mc-age ${p.age}`} title="Time waiting">{hoursAgo(p.createdAt)}</span>
                {p.escalated && <span className="pill red">Escalated</span>}
                {p.moderation === "held" ? <span className="pill gold">{p.resubmissions ? "Resubmitted" : "Held"}</span> : <span className="pill red">{p.reports.length} report{p.reports.length > 1 ? "s" : ""}</span>}
                {p.burst && <span className="pill red">Burst</span>}
                {p.cluster && <span className="pill violet">×{p.clusterSize}</span>}
                <span className="spacer" />
                <span className="mc-score" title="Priority">{p.priority}</span>
              </div>
              <div className="mc-snip">{p.text || p.reason}</div>
              <div className="faint" style={{ fontSize: 11.5 }}>{p.billTitle} · Cl. {p.clauseNum}{p.claimed && <> · <Icon name="lock" size={11} /> {p.claimed.mine ? "You" : p.claimed.by}</>}</div>
            </div>
          </div>
        )) : <div className="empty">{data.pending.length ? "Nothing matches this filter." : "Nothing waiting. The queue is clear."}</div>}
      </div>

      <section className="mc-detail">
        {open ? (
          <div className="card mod-item" key={open.id}>
            <ProposalBody p={open} />
            <Context p={open} onSelectCluster={() => setSelected((s) => new Set([...s, ...data.pending.filter((x) => x.cluster === open.cluster).map((x) => x.id)]))} />
            <Decide p={open} isAdmin={data.isAdmin} onDone={onDone} reasonRef={reasonRef} catRef={catRef} />
          </div>
        ) : <div className="empty">Choose an item to review.</div>}
      </section>
    </div>
  );
}

function AppealItem({ a, me, onDone }: { a: ModerationQueue["appeals"][number]; me: string; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const own = a.proposal.moderatedById === me;
  const decide = (outcome: "upheld" | "overturned") => start(async () => {
    setError("");
    const r = await decideAppealAction(a.id, outcome, reason);
    if (!r.ok) return setError(r.error);
    onDone(outcome === "overturned" ? "Restored. The author has been told." : "Removal upheld. The author has been told why.");
  });
  return (
    <div className="card mod-item">
      <ProposalBody p={a.proposal} />
      <div className="mod-banner removed" style={{ marginTop: 10 }}><b>Removed {a.proposal.moderatedAt && fmtDate(a.proposal.moderatedAt)}{a.proposal.moderatedBy ? ` by ${a.proposal.moderatedBy}` : ""}:</b> {a.proposal.moderationCategory && CATEGORY_LABEL[a.proposal.moderationCategory]}. {a.proposal.moderationReason}</div>
      <div className="mod-banner held" style={{ marginTop: 6 }}><b>Author’s appeal ({fmtDate(a.createdAt)}):</b> {a.text}</div>
      <div className="mc-history" style={{ marginTop: 8 }}><b>Author’s record</b><span>{a.proposal.history.visible} public, {a.proposal.history.returned} sent back, {a.proposal.history.removed} removed</span></div>
      {own ? <div className="faint" style={{ marginTop: 10, fontSize: 12.5 }}>You removed this proposal, so a different moderator must decide the appeal.</div> : (
        <div className="mod-actions">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason shown to the author" aria-label="Reason" />
          <button className="btn primary" disabled={pending} onClick={() => decide("overturned")}>Restore</button>
          <button className="btn" disabled={pending} onClick={() => decide("upheld")}>Keep removed</button>
        </div>
      )}
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}

const OUTCOME: Record<string, [string, string]> = { removed: ["Removed", "red"], returned: ["Sent back", "blue"], held: ["Resubmitted", "gold"], visible: ["Published", "green"] };

const SIGNAL_LABEL: Record<string, string> = { burst: "Sudden burst", new_accounts: "Many new accounts", one_sided: "One-sided surge" };

function VoteAlertItem({ a, onDone }: { a: VoteAlert; onDone: (msg: string) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const act = (flag: boolean) => start(async () => {
    const r = await voteReviewAction(a.billSlug, a.clauseKey, flag, note);
    if (!r.ok) return setError(r.error);
    setNote("");
    onDone(flag ? "Results marked as under review. A notice now shows on the clause." : "Review closed. The notice is gone.");
  });
  return (
    <div className="card" style={{ padding: "14px 16px", marginBottom: 10 }}>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {a.signals.map((s) => <span key={s.kind} className="pill red">{SIGNAL_LABEL[s.kind]}</span>)}
        {a.flagged && <span className="pill gold">Under review</span>}
        <span className="spacer" /><span className="faint" style={{ fontSize: 12 }}>{a.votes} votes in total</span>
      </div>
      <div style={{ marginTop: 6 }}><Link href={`/bills/${a.billSlug}?clause=${a.clauseKey}`}>{a.billTitle}</Link> · Clause {a.clauseNum} “{a.clauseHeading}”</div>
      {a.signals.map((s) => <div key={s.kind} className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>{s.detail}</div>)}
      {a.flagged ? (
        <div className="row" style={{ marginTop: 10 }}><span className="faint" style={{ fontSize: 12.5, flex: 1 }}>Marked {fmtDate(a.flagged.at)}{a.flagged.note ? `: ${a.flagged.note}` : ""}</span>
          <button className="btn sm" disabled={pending} onClick={() => act(false)}>Close the review</button></div>
      ) : (
        <div className="row" style={{ marginTop: 10, gap: 8 }}>
          <input className="input" style={{ flex: 1 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What looks unusual? (kept internal)" maxLength={500} aria-label="Note" />
          <button className="btn sm primary" disabled={pending} onClick={() => act(true)}>Mark results as under review</button>
        </div>
      )}
      {error && <div className="err" role="alert" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

export function ModerationQueueView({ teamTemplates = [], ...rest }: { data: ModerationQueue; team: Team; votes: VoteAlert[]; me: string; initialTab: Tab; initialFilter: Filter; teamTemplates?: { name: string; body: string }[] }) {
  return <TeamTemplates.Provider value={teamTemplates}><QueueView {...rest} /></TeamTemplates.Provider>;
}

function QueueView({ data, team, votes, me, initialTab, initialFilter }: { data: ModerationQueue; team: Team; votes: VoteAlert[]; me: string; initialTab: Tab; initialFilter: Filter }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(initialTab);
  const done = useCallback((msg: string) => { toast(msg, "shield"); router.refresh(); }, [toast, router]);
  const tabs = [["queue", `Queue · ${data.pending.length}`], ["appeals", `Appeals · ${data.appeals.length}`], ["votes", `Votes · ${votes.filter((v) => v.signals.length).length}`], ["decided", "Recent decisions"], ["team", "Team"]] as const;
  return (
    <div className="desk-tool">
      <div className="desk-tabs" role="tablist" aria-label="Moderation">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
        <Link className="desk-tabs-link" href="/transparency">Public transparency report</Link>
      </div>
      {tab === "queue" && <Console data={data} onDone={done} initialFilter={initialFilter} />}
      {tab === "appeals" && (data.appeals.length ? data.appeals.map((a) => <AppealItem key={a.id} a={a} me={me} onDone={done} />) : <div className="empty">No open appeals.</div>)}
      {tab === "votes" && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Clauses where voting in the last week looks coordinated: a sudden burst, a wave of brand-new accounts, or a one-sided surge. Marking results as under review shows a public notice on the clause and is recorded on the public record; it never hides or deletes votes. Talk to an admin before acting on accounts.</p>
          {votes.length ? votes.map((a) => <VoteAlertItem key={`${a.billSlug}:${a.clauseKey}`} a={a} onDone={done} />) : <div className="empty">No unusual voting right now.</div>}
        </>
      )}
      {tab === "decided" && (data.decided.length ? (
        <table className="t"><thead><tr><th>Proposal</th><th>Outcome</th><th>Reason</th><th>When</th></tr></thead>
          <tbody>{data.decided.map((p) => {
            const [label, tone] = OUTCOME[p.moderation] ?? OUTCOME.visible;
            return (
              <tr key={p.id}><td style={{ maxWidth: 320 }}>{p.reason}<div className="faint" style={{ fontSize: 12 }}>{p.billTitle} · Clause {p.clauseNum}</div></td>
                <td><span className={`pill ${tone}`}>{label}</span>{p.appealStatus && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Appeal {p.appealStatus}</div>}</td>
                <td style={{ maxWidth: 260 }}>{p.moderation === "removed" || p.moderation === "returned" ? p.moderationReason : "—"}</td>
                <td>{p.moderatedAt && fmtDate(p.moderatedAt)}{p.moderatedBy && <div className="faint" style={{ fontSize: 12 }}>{p.moderatedBy}</div>}</td></tr>
            );
          })}</tbody></table>
      ) : <div className="empty">No decisions yet.</div>)}
      {tab === "team" && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>The last 30 days. The overturn rate is the share of a moderator’s appealed removals that a colleague restored. A high rate is a prompt to compare notes, not a score.</p>
          {team.length ? (
            <table className="t"><thead><tr><th>Moderator</th><th>Decisions</th><th>Published</th><th>Sent back</th><th>Removed</th><th>Escalated</th><th>Appealed</th><th>Overturned</th><th>Working on</th></tr></thead>
              <tbody>{team.map((t) => (
                <tr key={t.id}><td><b>{t.name}</b>{t.id === me && <span className="faint"> (you)</span>}</td><td>{t.decisions}</td><td>{t.published}</td><td>{t.returned}</td><td>{t.removed}</td><td>{t.escalated}</td><td>{t.appealed}</td>
                  <td>{t.appealed ? `${t.overturned} (${Math.round((t.overturned / t.appealed) * 100)}%)` : "—"}</td><td>{t.claimed || "—"}</td></tr>
              ))}</tbody></table>
          ) : <div className="empty">No decisions in the last 30 days.</div>}
        </>
      )}
    </div>
  );
}

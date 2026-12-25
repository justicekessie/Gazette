"use client";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import type { BillView } from "@/lib/queries";
import { MIN_GROUP_SIZE, OPINION_NOTICE, STANCE_LABEL, VOTE_STANCES, type VoteStance } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { loadVoteReasons, voteOnClause, withdrawClauseVote } from "@/app/actions";
import { useToast } from "@/components/Toaster";

type Result = BillView["votes"]["clauses"][number];
type Tally = { support: number; oppose: number; unsure: number; total: number };

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

/** Support / unsure / oppose as one stacked bar, with the numbers written out for screen readers. */
export function StanceBar({ t, compact = false }: { t: Tally; compact?: boolean }) {
  const label = `${pct(t.support, t.total)}% support, ${pct(t.unsure, t.total)}% unsure, ${pct(t.oppose, t.total)}% oppose, of ${fmtNum(t.total)} people`;
  return (
    <div className={`stance-bar ${compact ? "compact" : ""}`} role="img" aria-label={label} title={label}>
      {VOTE_STANCES.map((s) => t[s] > 0 && <i key={s} className={s} style={{ width: `${(t[s] / t.total) * 100}%` }} />)}
    </div>
  );
}

function Legend({ t }: { t: Tally }) {
  return (
    <div className="stance-legend">
      {VOTE_STANCES.map((s) => <span key={s}><i className={s} />{STANCE_LABEL[s]} <b>{pct(t[s], t.total)}%</b> <span className="faint">({fmtNum(t[s])})</span></span>)}
    </div>
  );
}

function asTally(r: Result): Tally | null {
  return r.suppressed ? null : { support: r.support!, oppose: r.oppose!, unsure: r.unsure!, total: r.total };
}

/** Region rows for one clause, with the small regions folded into "other regions". */
export function RegionBreakdown({ r }: { r: Result }) {
  if (r.suppressed) return null;
  return (
    <div className="region-split">
      <div className="rs-row rs-head" aria-hidden="true"><span>Region</span><span>Support · unsure · oppose</span><span className="val">Support, of voters</span></div>
      {r.regions.map((g) => (
        <div key={g.region} className="rs-row"><span>{g.region}</span><StanceBar t={g} compact /><span className="val">{pct(g.support, g.total)}% <span className="faint">of {fmtNum(g.total)}</span></span></div>
      ))}
      {r.other && <div className="rs-row"><span>Other regions, combined</span><StanceBar t={r.other} compact /><span className="val">{pct(r.other.support, r.other.total)}% <span className="faint">of {fmtNum(r.other.total)}</span></span></div>}
      {r.hiddenRegions > 0 && <p className="faint" style={{ fontSize: 11.5, margin: "4px 0 0" }}>{r.hiddenRegions} region{r.hiddenRegions === 1 ? "" : "s"} with fewer than {MIN_GROUP_SIZE} voters {r.other ? "are combined above" : "are not shown"}, so no one’s vote can be picked out.</p>}
    </div>
  );
}

const EMOJI: Record<VoteStance, string> = { support: "👍", oppose: "👎", unsure: "🤔" };
const REASON_PROMPT: Record<VoteStance, string> = {
  support: "What does this clause get right?", oppose: "What is wrong with this clause?", unsure: "What would help you decide?",
};

/**
 * One-tap reactions on a clause: tap to vote, tap a different one to change, tap yours again to take
 * it back. Counts appear only once the clause has MIN_GROUP_SIZE voters. After voting, a short reason
 * can be added; it goes to the drafters only.
 */
export function ReactionBar({ view, clauseKey, signedIn, verified, isOfficial, onNeedAccess, showClosedNote = false }: {
  view: BillView; clauseKey: string; signedIn: boolean; verified: boolean; isOfficial: boolean; onNeedAccess: () => void; showClosedNote?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const saved = view.myVotes[clauseKey] ?? null;
  // Optimistic: the tapped reaction lights up at once; the server's answer replaces it on refresh.
  const [mine, setMine] = useState<{ stance: VoteStance; reason: string | null } | null>(saved);
  const [savedKey, setSavedKey] = useState(JSON.stringify(saved));
  if (JSON.stringify(saved) !== savedKey) { setSavedKey(JSON.stringify(saved)); setMine(saved); }
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const r = view.votes.clauses.find((c) => c.clauseKey === clauseKey)!;
  const canVote = view.open && !isOfficial;

  // Why this person cannot vote here, said when they try rather than leaving a button that does nothing.
  const whyNot = isOfficial ? "Officials can’t vote in an official capacity. Use a personal citizen account to vote." : view.closedWhy ?? "Voting is closed for this bill.";
  const tap = (s: VoteStance) => {
    if (!canVote) return toast(whyNot, "info");
    // An account that is not verified can still take back a vote stored earlier.
    if (!signedIn || (!verified && mine?.stance !== s)) return onNeedAccess();
    const before = mine;
    if (mine?.stance === s) {
      setMine(null); setEditing(false);
      start(async () => {
        const res = await withdrawClauseVote(view.slug, clauseKey);
        if (!res.ok) { setMine(before); return toast(res.error, "info"); }
        router.refresh();
      });
      return;
    }
    setMine({ stance: s, reason: null });
    start(async () => {
      const res = await voteOnClause(view.slug, clauseKey, s);
      if (!res.ok) { setMine(before); return toast(res.error, "info"); }
      if (!before) toast("Vote recorded. One verified person, one vote.");
      router.refresh();
    });
  };
  const saveReason = () => {
    if (!mine) return;
    start(async () => {
      const res = await voteOnClause(view.slug, clauseKey, mine.stance, reason);
      if (!res.ok) return toast(res.error, "info");
      setEditing(false);
      toast("Reason sent to the drafters");
      router.refresh();
    });
  };
  const count = (s: VoteStance) => (r.suppressed ? null : r[s]);

  return (
    // Clicks here must not also select the clause underneath.
    <div className="reactions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="react-row" role="group" aria-label="Your view on this clause">
        {VOTE_STANCES.map((s) => {
          const on = mine?.stance === s;
          const n = count(s);
          return (
            <button key={s} type="button" className={`react ${s} ${on ? "on" : ""}`} aria-pressed={on} aria-label={`${STANCE_LABEL[s]}${n !== null ? `, ${n}` : ""}`} disabled={pending} aria-disabled={!canVote || undefined}
              title={canVote ? (on ? `Remove your “${STANCE_LABEL[s]}”` : STANCE_LABEL[s]) : whyNot}
              onClick={() => tap(s)}>
              <span className="emo" aria-hidden="true">{EMOJI[s]}</span><span className="lbl">{STANCE_LABEL[s]}</span>
              {n !== null && <span className="cnt">{fmtNum(n)}</span>}
            </button>
          );
        })}
        <span className="react-meta">
          {r.suppressed && r.total > 0 && <>{fmtNum(r.total)} voted · counts show from {MIN_GROUP_SIZE}</>}
          {!r.suppressed && <>{fmtNum(r.total)} voted</>}
          {r.flagged && <span className="pill gold" style={{ marginLeft: 6 }}>Under review</span>}
        </span>
      </div>
      {mine && canVote && verified && !editing && (
        <button type="button" className="linkish react-why" onClick={() => { setReason(mine.reason ?? saved?.reason ?? ""); setEditing(true); }}>
          {(mine.reason ?? saved?.reason) ? "Edit your reason" : "Add a reason (optional, for the drafters only)"}
        </button>
      )}
      {editing && mine && (
        <div className="vote-reason">
          <textarea value={reason} maxLength={280} autoFocus aria-label="Your reason" onChange={(e) => setReason(e.target.value)} placeholder={`${REASON_PROMPT[mine.stance]} Up to 280 characters. Sent to the drafters only, never shown publicly.`} />
          <div className="row"><button type="button" className="btn sm primary" disabled={pending} onClick={saveReason}>Send reason</button>
            <button type="button" className="btn sm ghost" disabled={pending} onClick={() => setEditing(false)}>Cancel</button></div>
        </div>
      )}
      {!canVote && showClosedNote && <div className="react-closed">{whyNot}</div>}
    </div>
  );
}

/** The voting box in the clause panel: your vote, then the results. */
export function VotePanel({ view, clauseKey, signedIn, verified, isOfficial, onNeedAccess, initialRegions = false }: {
  view: BillView; clauseKey: string; signedIn: boolean; verified: boolean; isOfficial: boolean; onNeedAccess: () => void; initialRegions?: boolean;
}) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const r = view.votes.clauses.find((c) => c.clauseKey === clauseKey)!;
  const [showRegions, setShowRegions] = useState(initialRegions);
  const [reasons, setReasons] = useState<null | { stance: VoteStance; reason: string; at: string }[]>(null);
  const t = asTally(r);
  const openReasons = () => start(async () => {
    if (reasons) return setReasons(null);
    const res = await loadVoteReasons(view.slug, clauseKey);
    if (!res.ok) return toast(res.error, "info");
    setReasons(res.data);
  });

  return (
    <div className="vote-box" aria-label="Your view on this clause">
      <b style={{ fontSize: 13 }}>Your view on this clause</b>
      <ReactionBar view={view} clauseKey={clauseKey} signedIn={signedIn} verified={verified} isOfficial={isOfficial} onNeedAccess={onNeedAccess} showClosedNote />
      {signedIn && !verified && !isOfficial && view.open && (
        <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{view.myVotes[clauseKey] ? "Your vote is not counted until you verify your identity." : "Only verified people can vote or add support."} <button type="button" className="linkish" style={{ fontSize: 12.5 }} onClick={onNeedAccess}>Verify now</button></div>
      )}

      <div className="vote-results">
        {r.flagged && <div className="mod-banner held" style={{ marginBottom: 6 }}><b>Under review.</b> Moderators are checking unusual voting on this clause. The results below may change.</div>}
        {t ? (
          <>
            <StanceBar t={t} />
            <Legend t={t} />
            <div className="row" style={{ marginTop: 4 }}>
              <span className="faint" style={{ fontSize: 11.5 }}>{fmtNum(r.total)} verified people voted</span><span className="spacer" />
              {(r.regions.length > 0 || r.other) && <button className="linkish" style={{ fontSize: 12 }} aria-expanded={showRegions} onClick={() => setShowRegions(!showRegions)}>{showRegions ? "Hide regions" : "By region"}</button>}
            </div>
            {showRegions && <RegionBreakdown r={r} />}
          </>
        ) : (
          <div className="faint" style={{ fontSize: 12 }}>{r.total ? `${fmtNum(r.total)} ${r.total === 1 ? "person has" : "people have"} voted. Results appear once ${MIN_GROUP_SIZE} people have voted, so no one’s vote can be picked out.` : "No votes yet."}</div>
        )}
        <p className="opinion-note">{OPINION_NOTICE}</p>
        {view.canReadReasons && (
          <>
            <button className="linkish" style={{ fontSize: 12 }} disabled={pending} onClick={openReasons}>{reasons ? "Hide reasons" : "Read the reasons people gave (drafters only)"}</button>
            {reasons && (reasons.length ? (
              <ul className="vote-reasons">{reasons.map((x, i) => <li key={i}><span className={`pill ${x.stance === "support" ? "green" : x.stance === "oppose" ? "red" : "gold"}`}>{STANCE_LABEL[x.stance]}</span> {x.reason}</li>)}</ul>
            ) : <div className="faint" style={{ fontSize: 12 }}>No reasons given yet.</div>)}
          </>
        )}
      </div>
    </div>
  );
}

/** The "Views" tab: every clause's result and where people took part from. */
export function ViewsTab({ view, onOpenClause }: { view: BillView; onOpenClause: (key: string) => void }) {
  const v = view.votes;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="paper">
      <h2 style={{ fontSize: 20, margin: "0 0 2px" }}>What people think, clause by clause</h2>
      <p className="muted" style={{ margin: "0 0 6px" }}>Verified people say whether they support, oppose or are unsure about each clause. One vote per person per clause; people can change their vote while public input is open.</p>
      <p className="opinion-note" style={{ marginTop: 0 }}>{OPINION_NOTICE} Splits are shown only for groups of at least {MIN_GROUP_SIZE} people.</p>
      <table className="t views-t">
        <thead><tr><th>Clause</th><th style={{ width: "42%" }}>Support · unsure · oppose</th><th style={{ textAlign: "right" }}>Voters</th></tr></thead>
        <tbody>{v.clauses.map((c) => {
          const t = asTally(c);
          return (
            <Fragment key={c.clauseKey}>
              <tr>
                <td><button className="linkish" onClick={() => onOpenClause(c.clauseKey)}><b>{c.num}</b> {c.heading}</button>{c.flagged && <span className="pill gold" style={{ marginLeft: 6 }}>Under review</span>}</td>
                <td>{t ? <><StanceBar t={t} compact /><div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{pct(t.support, t.total)}% support · {pct(t.unsure, t.total)}% unsure · {pct(t.oppose, t.total)}% oppose
                  {(c.regions.length > 0 || c.other) && <> · <button className="linkish" style={{ fontSize: 11.5 }} aria-expanded={open === c.clauseKey} onClick={() => setOpen(open === c.clauseKey ? null : c.clauseKey)}>{open === c.clauseKey ? "hide regions" : "by region"}</button></>}</div></>
                  : <span className="faint" style={{ fontSize: 12 }}>{c.total ? `Shown from ${MIN_GROUP_SIZE} voters` : "No votes yet"}</span>}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtNum(c.total)}</td>
              </tr>
              {open === c.clauseKey && <tr><td colSpan={3}><RegionBreakdown r={c} /></td></tr>}
            </Fragment>
          );
        })}</tbody>
      </table>

      <h2 style={{ fontSize: 20, margin: "22px 0 2px" }}>Where people took part from</h2>
      <p className="muted" style={{ margin: "0 0 10px" }}>{fmtNum(v.participants)} verified {v.participants === 1 ? "person has" : "people have"} voted on this bill. Regions are where people say they live.</p>
      {v.participation.regions.length || v.participation.other ? (
        <div className="bars">
          {v.participation.regions.map((r) => (
            <div key={r.region} className="bar-row"><span>{r.region}</span><div className="track"><div className="fill" style={{ width: `${pct(r.total, v.participants)}%` }} /></div><span className="val">{fmtNum(r.total)}</span></div>
          ))}
          {v.participation.other !== null && <div className="bar-row"><span>Other regions, combined</span><div className="track"><div className="fill" style={{ width: `${pct(v.participation.other, v.participants)}%`, background: "var(--line-strong)" }} /></div><span className="val">{fmtNum(v.participation.other)}</span></div>}
        </div>
      ) : <div className="empty">Regional figures appear once {MIN_GROUP_SIZE} people have voted.</div>}
      {v.participation.hiddenRegions > 0 && (v.participation.regions.length > 0 || v.participation.other !== null) && <p className="faint" style={{ fontSize: 12 }}>{v.participation.hiddenRegions} region{v.participation.hiddenRegions === 1 ? "" : "s"} with fewer than {MIN_GROUP_SIZE} voters {v.participation.other !== null ? "are combined" : "are not shown"}.</p>}
      <p className="faint" style={{ fontSize: 12 }}>Results by constituency will follow once constituencies can be verified.</p>
    </div>
  );
}

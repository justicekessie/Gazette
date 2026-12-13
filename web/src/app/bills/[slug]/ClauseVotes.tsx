"use client";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import type { BillView } from "@/lib/queries";
import { MIN_GROUP_SIZE, OPINION_NOTICE, STANCE_LABEL, VOTE_STANCES, type VoteStance } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { loadVoteReasons, voteOnClause, withdrawClauseVote } from "@/app/actions";
import { Icon } from "@/components/Icon";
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

/** The voting box in the clause panel: your vote, then the results. */
export function VotePanel({ view, clauseKey, signedIn, isOfficial, onNeedSignIn }: {
  view: BillView; clauseKey: string; signedIn: boolean; isOfficial: boolean; onNeedSignIn: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const mine = view.myVotes[clauseKey];
  const r = view.votes.clauses.find((c) => c.clauseKey === clauseKey)!;
  const [choice, setChoice] = useState<VoteStance | null>(null);
  const [reason, setReason] = useState("");
  const [showRegions, setShowRegions] = useState(false);
  const [reasons, setReasons] = useState<null | { stance: VoteStance; reason: string; at: string }[]>(null);
  const t = asTally(r);
  const canVote = view.open && !isOfficial;

  const pick = (s: VoteStance) => {
    if (!signedIn) return onNeedSignIn();
    setChoice(s);
    setReason(mine?.stance === s ? mine.reason ?? "" : "");
  };
  const submit = () => {
    if (!choice) return;
    start(async () => {
      const res = await voteOnClause(view.slug, clauseKey, choice, reason);
      if (!res.ok) return toast(res.error, "info");
      setChoice(null);
      toast(mine ? "Your vote is updated" : "Vote recorded. One verified person, one vote.");
      router.refresh();
    });
  };
  const withdraw = () => start(async () => {
    const res = await withdrawClauseVote(view.slug, clauseKey);
    if (!res.ok) return toast(res.error, "info");
    setChoice(null);
    toast("Your vote is withdrawn");
    router.refresh();
  });
  const openReasons = () => start(async () => {
    if (reasons) return setReasons(null);
    const res = await loadVoteReasons(view.slug, clauseKey);
    if (!res.ok) return toast(res.error, "info");
    setReasons(res.data);
  });

  return (
    <div className="vote-box" aria-label="Your view on this clause">
      <div className="row"><b style={{ fontSize: 13 }}>Your view on this clause</b><span className="spacer" />
        {mine && <span className={`pill ${mine.stance === "support" ? "green" : mine.stance === "oppose" ? "red" : "gold"}`}>You: {STANCE_LABEL[mine.stance]}</span>}</div>
      {canVote ? (
        <div className="vote-btns" role="group" aria-label="Vote">
          {VOTE_STANCES.map((s) => (
            <button key={s} className={`vbtn ${s} ${(choice ?? mine?.stance) === s ? "on" : ""}`} aria-pressed={(choice ?? mine?.stance) === s} disabled={pending} onClick={() => pick(s)}>
              <Icon name={s === "support" ? "check" : s === "oppose" ? "x" : "info"} size={14} /> {STANCE_LABEL[s]}
            </button>
          ))}
        </div>
      ) : (
        <div className="faint" style={{ fontSize: 12 }}>{isOfficial ? "Officials can’t vote in an official capacity." : "Voting is closed for this bill."}</div>
      )}
      {choice && (
        <div className="vote-reason">
          <label className="faint" style={{ fontSize: 12 }} htmlFor="vreason">Why? <span style={{ fontWeight: 400 }}>(optional, up to 280 characters, sent to the drafters only and never shown publicly)</span></label>
          <textarea id="vreason" value={reason} maxLength={280} onChange={(e) => setReason(e.target.value)} placeholder={choice === "oppose" ? "What is wrong with this clause?" : choice === "support" ? "What does this clause get right?" : "What would help you decide?"} />
          <div className="row"><button className="btn sm primary" disabled={pending} onClick={submit}>{mine ? "Update my vote" : "Cast my vote"}</button>
            <button className="btn sm ghost" disabled={pending} onClick={() => setChoice(null)}>Cancel</button><span className="spacer" />
            {mine && <button className="linkish" style={{ fontSize: 12 }} disabled={pending} onClick={withdraw}>Withdraw my vote</button>}</div>
        </div>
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
      <h2 style={{ fontFamily: "var(--serif)", fontWeight: 600, fontSize: 19, margin: "0 0 2px" }}>What people think, clause by clause</h2>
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

      <h2 style={{ fontFamily: "var(--serif)", fontWeight: 600, fontSize: 19, margin: "22px 0 2px" }}>Where people took part from</h2>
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

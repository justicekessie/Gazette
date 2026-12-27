"use client";
import { LegalEditor } from "@/components/LegalEditor";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import type { DraftWorkspace } from "@/lib/services/drafts";
import type { ReadinessView } from "@/lib/services/gazettement";
import { DRAFT_STAGES, PROPOSAL_STATUS_LABEL, cap, stageLabel } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import {
  closeConsultationAction, commentAction, decideSuggestionAction, editClauseAction, findCollaboratorsAction, inviteCoSponsorAction, inviteMemberAction,
  moveClauseAction, openConsultationAction, removeMemberAction, resolveCommentAction, respondConsultationAction, respondMemberAction, respondSponsorAction,
  saveVersionAction, setDraftStageAction, setVisibilityAction, suggestAction, updatePackAction, withdrawSponsorAction, withdrawSuggestionAction,
  requestGazettementAction, signOffAction, withdrawGazettementAction,
} from "../actions";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

type W = DraftWorkspace;
type Clause = W["clauses"][number];
type Tab = "text" | "people" | "pack" | "consultation" | "readiness" | "versions";
type Result = { ok: true } | { ok: false; error: string };

const MEMO: [keyof W["pack"]["memorandum"], string, string][] = [
  ["policy", "Policy and principles of the Bill", "What the Bill sets out to achieve and the principles behind it."],
  ["defects", "Defects in the existing law", "What is missing or wrong in the law today."],
  ["remedy", "The remedy the Bill provides", "How the Bill fixes those defects."],
  ["need", "Why the Bill is needed now", "The case for Parliament's time."],
];
const VIS_LABEL: Record<string, string> = { private: "Private: sponsors only", invited: "Invited: sponsors and workspace members", public: "Public: everyone can read" };
const ROLE_LABEL: Record<string, string> = { lead: "Lead sponsor", co: "Co-sponsor", contributor: "Contributor", reviewer: "Reviewer" };

/** Runs a server action, shows its error inline, and refreshes on success. */
function useAct() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const act = (fn: () => Promise<Result>, done?: string, after?: () => void) => start(async () => {
    setError("");
    const r = await fn();
    if (!r.ok) return setError(r.error);
    if (done) toast(done, "check");
    after?.();
    router.refresh();
  });
  return { act, pending, error, setError };
}

function Err({ e }: { e: string }) { return e ? <div className="err" role="alert">{e}</div> : null; }

function ClauseForm({ initial, submitLabel, needNote, onSubmit, onCancel, pending }: {
  initial: { part: string; heading: string; text: string }; submitLabel: string; needNote: boolean; pending: boolean;
  onSubmit: (v: { part: string; heading: string; text: string; note: string }) => void; onCancel: () => void;
}) {
  const [v, setV] = useState({ ...initial, note: "" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="ws-form">
      <div className="row" style={{ gap: 6 }}>
        <input aria-label="Part" placeholder="Part" value={v.part} onChange={set("part")} style={{ width: 140 }} />
        <input aria-label="Heading" placeholder="Marginal heading" value={v.heading} onChange={set("heading")} style={{ flex: 1 }} />
      </div>
      <LegalEditor value={v.text} onChange={(t) => setV({ ...v, text: t })} base={initial.text || undefined} label="Clause text" rows={5} />
      {needNote && <input aria-label="Why" placeholder="Why this change? (shown to the sponsors)" value={v.note} onChange={set("note")} />}
      <div className="row" style={{ gap: 6 }}>
        <button className="btn sm primary" disabled={pending} onClick={() => onSubmit(v)}>{submitLabel}</button>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function Comments({ w, clauseKey, suggestionId }: { w: W; clauseKey: string | null; suggestionId?: string }) {
  const list = w.comments.filter((c) => (suggestionId ? c.suggestionId === suggestionId : c.clauseKey === clauseKey && !c.suggestionId));
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const { act, pending, error } = useAct();
  const live = list.filter((c) => !c.resolved).length;
  if (!w.role) return null;
  return (
    <div className="ws-comments">
      <button className="linklike" onClick={() => setOpen(!open)}>{list.length ? `${live} open comment${live === 1 ? "" : "s"}${list.length > live ? `, ${list.length - live} resolved` : ""}` : "Comment"}</button>
      {open && (
        <div>
          {list.map((c) => (
            <div key={c.id} className={`ws-comment ${c.resolved ? "resolved" : ""}`}>
              <b>{c.author}</b> <span className="faint">{fmtDate(c.createdAt)}</span>
              <div>{c.body}</div>
              {(c.mine || w.role === "lead" || w.role === "co") && <button className="linklike" onClick={() => act(() => resolveCommentAction(w.slug, c.id))}>{c.resolved ? "Reopen" : "Resolve"}</button>}
            </div>
          ))}
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <input aria-label="Comment" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a comment for the workspace" style={{ flex: 1 }} />
            <button className="btn sm" disabled={pending || !body.trim()} onClick={() => act(() => commentAction(w.slug, { clauseKey, suggestionId: suggestionId ?? null, body }), undefined, () => setBody(""))}>Post</button>
          </div>
          <Err e={error} />
        </div>
      )}
    </div>
  );
}

function Suggestion({ w, s }: { w: W; s: W["suggestions"][number] }) {
  const sponsor = w.role === "lead" || w.role === "co";
  const [reason, setReason] = useState("");
  const { act, pending, error } = useAct();
  const tone = s.status === "accepted" ? "green" : s.status === "rejected" ? "red" : s.status === "withdrawn" ? "outline" : "gold";
  return (
    <div className="ws-suggestion">
      <div className="row" style={{ gap: 6 }}>
        <span className={`pill ${tone}`}>{s.status === "open" ? `Suggested ${s.kind === "insert" ? "new clause" : s.kind}` : cap(s.status)}</span>
        <span className="faint" style={{ fontSize: 12 }}>{s.author} · {fmtDate(s.createdAt)}</span>
      </div>
      {s.kind !== "delete" && <div className="ptext">{s.heading && <b>{s.heading}. </b>}{s.text}</div>}
      <div style={{ fontSize: 12.5 }}>{s.note}</div>
      {s.reason && <div className="faint" style={{ fontSize: 12.5 }}>Sponsors: {s.reason}</div>}
      {s.status === "open" && w.editable && (
        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
          {sponsor && <>
            <button className="btn sm primary" disabled={pending} onClick={() => act(() => decideSuggestionAction(w.slug, s.id, true, ""), "Accepted into the working text.")}>Accept</button>
            <input aria-label="Reason for not accepting" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, if not accepting" style={{ flex: 1, minWidth: 160 }} />
            <button className="btn sm" disabled={pending} onClick={() => act(() => decideSuggestionAction(w.slug, s.id, false, reason), "Not accepted. The author has been told why.")}>Don’t accept</button>
          </>}
          {s.mine && <button className="btn sm ghost" disabled={pending} onClick={() => act(() => withdrawSuggestionAction(w.slug, s.id))}>Withdraw</button>}
        </div>
      )}
      <Comments w={w} clauseKey={s.clauseKey} suggestionId={s.id} />
      <Err e={error} />
    </div>
  );
}

function ClauseCard({ w, c, first, last }: { w: W; c: Clause; first: boolean; last: boolean }) {
  const sponsor = w.role === "lead" || w.role === "co";
  const canSuggest = w.role === "contributor" || sponsor;
  const [mode, setMode] = useState<"" | "edit" | "insert" | "suggest" | "suggest-insert" | "suggest-delete">("");
  const [note, setNote] = useState("");
  const { act, pending, error } = useAct();
  const open = w.suggestions.filter((s) => s.clauseKey === c.key && (s.status === "open" || s.kind !== "insert"));
  const stats = w.consultation.byClause[c.key];
  if (c.omitted) return <div className="ws-clause omitted"><b>{c.num}. {c.heading}</b> <span className="faint">{c.text}</span></div>;
  return (
    <div className="ws-clause" id={`c-${c.key}`}>
      <div className="row" style={{ gap: 8 }}>
        <span className="faint" style={{ fontSize: 11.5 }}>{c.part}</span>
        {stats && <span className="pill blue" title="Public consultation">{stats.proposals} proposal{stats.proposals === 1 ? "" : "s"} · {stats.supporters} supporter{stats.supporters === 1 ? "" : "s"}</span>}
        <span className="spacer" />
        {w.editable && sponsor && !mode && <>
          <button className="icon-btn" title="Move up" disabled={first || pending} onClick={() => act(() => moveClauseAction(w.slug, c.key, "up"))}>↑</button>
          <button className="icon-btn" title="Move down" disabled={last || pending} onClick={() => act(() => moveClauseAction(w.slug, c.key, "down"))}>↓</button>
          <button className="btn sm ghost" onClick={() => setMode("edit")}>Edit</button>
          <button className="btn sm ghost" onClick={() => setMode("insert")}>Add clause after</button>
          <button className="btn sm ghost" disabled={pending} onClick={() => act(() => editClauseAction(w.slug, { kind: "delete", clauseKey: c.key }), "Clause removed.")}>Remove</button>
        </>}
        {w.editable && !sponsor && canSuggest && !mode && <>
          <button className="btn sm ghost" onClick={() => setMode("suggest")}>Suggest change</button>
          <button className="btn sm ghost" onClick={() => setMode("suggest-insert")}>Suggest clause after</button>
          <button className="btn sm ghost" onClick={() => setMode("suggest-delete")}>Suggest removing</button>
        </>}
      </div>
      <h3 className="ws-heading">{c.num}. {c.heading}</h3>
      {mode === "edit" || mode === "suggest" ? (
        <ClauseForm initial={c} submitLabel={mode === "edit" ? "Save clause" : "Send suggestion"} needNote={mode === "suggest"} pending={pending} onCancel={() => setMode("")}
          onSubmit={(v) => act(() => (mode === "edit"
            ? editClauseAction(w.slug, { kind: "amend", clauseKey: c.key, ...v })
            : suggestAction(w.slug, { kind: "amend", clauseKey: c.key, ...v })), mode === "edit" ? "Clause saved." : "Suggestion sent to the sponsors.", () => setMode(""))} />
      ) : <div className="ws-text">{c.text}</div>}
      {(mode === "insert" || mode === "suggest-insert") && (
        <ClauseForm initial={{ part: c.part, heading: "", text: "" }} submitLabel={mode === "insert" ? "Add clause" : "Send suggestion"} needNote={mode === "suggest-insert"} pending={pending} onCancel={() => setMode("")}
          onSubmit={(v) => act(() => (mode === "insert"
            ? editClauseAction(w.slug, { kind: "insert", clauseKey: c.key, ...v })
            : suggestAction(w.slug, { kind: "insert", clauseKey: c.key, ...v })), mode === "insert" ? "Clause added." : "Suggestion sent to the sponsors.", () => setMode(""))} />
      )}
      {mode === "suggest-delete" && (
        <div className="row ws-form" style={{ gap: 6 }}>
          <input aria-label="Why remove it" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why should this clause go?" style={{ flex: 1 }} />
          <button className="btn sm primary" disabled={pending} onClick={() => act(() => suggestAction(w.slug, { kind: "delete", clauseKey: c.key, note }), "Suggestion sent to the sponsors.", () => setMode(""))}>Send</button>
          <button className="btn sm" onClick={() => setMode("")}>Cancel</button>
        </div>
      )}
      {open.map((s) => <Suggestion key={s.id} w={w} s={s} />)}
      <Comments w={w} clauseKey={c.key} />
      <Err e={error} />
    </div>
  );
}

function TextTab({ w }: { w: W }) {
  const sponsor = w.role === "lead" || w.role === "co";
  const [label, setLabel] = useState("");
  const [adding, setAdding] = useState(false);
  const { act, pending, error } = useAct();
  const live = w.clauses.filter((c) => !c.omitted);
  const atStart = w.suggestions.filter((s) => s.kind === "insert" && s.clauseKey === null && s.status === "open");
  return (
    <>
      {!w.editable && <div className="flag warning" style={{ marginBottom: 12 }}><Icon name="lock" /><div><b>The text is frozen.</b>A Gazettement Request is open. The lead sponsor can withdraw it to make changes.</div></div>}
      {sponsor && w.editable && (
        <div className="card ws-bar">
          <span className="faint">Working text since v{w.version}. Save a version when the text reaches a point worth recording.</span>
          <input aria-label="Version label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. After the CSO round" />
          <button className="btn sm primary" disabled={pending} onClick={() => act(() => saveVersionAction(w.slug, label), "Version saved.", () => setLabel(""))}>Save version</button>
          <Err e={error} />
        </div>
      )}
      {sponsor && w.editable && (adding
        ? <ClauseForm initial={{ part: "Part I", heading: "", text: "" }} submitLabel="Add clause" needNote={false} pending={pending} onCancel={() => setAdding(false)}
            onSubmit={(v) => act(() => editClauseAction(w.slug, { kind: "insert", clauseKey: null, ...v }), "Clause added.", () => setAdding(false))} />
        : <button className="btn sm ghost" onClick={() => setAdding(true)} style={{ marginBottom: 8 }}><Icon name="plus" size={13} /> Add a clause at the start</button>)}
      {atStart.map((s) => <Suggestion key={s.id} w={w} s={s} />)}
      {w.clauses.map((c) => <ClauseCard key={c.key} w={w} c={c} first={live[0]?.key === c.key} last={live[live.length - 1]?.key === c.key} />)}
      <div className="card" style={{ padding: 14, marginTop: 12 }}><b>About the whole bill</b><Comments w={w} clauseKey={null} /></div>
    </>
  );
}

function Finder({ w, onPick, mpOnly }: { w: W; onPick: (p: { id: string; name: string; label: string }) => void; mpOnly?: boolean }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; label: string; isMP: boolean }[]>([]);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const search = () => start(async () => {
    setError("");
    const r = await findCollaboratorsAction(w.slug, q);
    if (!r.ok) return setError(r.error);
    setResults(r.data.filter((p) => !mpOnly || p.isMP));
  });
  return (
    <div>
      <div className="row" style={{ gap: 6 }}>
        <input className="search-input" aria-label="Search by name" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder={mpOnly ? "Find an MP by name" : "Find a verified CSO, expert or MP by name"} style={{ flex: 1 }} />
        <button className="btn sm" disabled={pending} onClick={search}><Icon name="search" size={13} /> Search</button>
      </div>
      {results.map((p) => (
        <div key={p.id} className="person-row"><div><b>{p.name}</b><div className="faint" style={{ fontSize: 12 }}>{p.label}</div></div><button className="btn sm" onClick={() => onPick(p)}>Invite</button></div>
      ))}
      <Err e={error} />
    </div>
  );
}

function PeopleTab({ w }: { w: W }) {
  const lead = w.role === "lead";
  const sponsor = lead || w.role === "co";
  const [role, setRole] = useState("contributor");
  const { act, pending, error } = useAct();
  return (
    <div className="ws-grid">
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Sponsors</h3>
        <p className="faint" style={{ marginTop: 0 }}>MPs who put their name to the bill. An invited MP becomes a co-sponsor only when they accept.</p>
        {w.sponsors.map((s) => (
          <div key={s.id} className="person-row">
            <div><b>{s.name}</b> <span className="pill outline">{ROLE_LABEL[s.role]}</span>{!s.accepted && <span className="pill gold">Invited</span>}
              <div className="faint" style={{ fontSize: 12 }}>{[s.constituency, s.caucus && `${cap(s.caucus)} caucus`].filter(Boolean).join(" · ")}</div></div>
          </div>
        ))}
        {w.role === "co" && <button className="btn sm ghost" disabled={pending} onClick={() => act(() => withdrawSponsorAction(w.slug), "You are no longer a co-sponsor.")}>Withdraw as co-sponsor</button>}
        {lead && <><h4>Invite a co-sponsor</h4><Finder w={w} mpOnly onPick={(p) => act(() => inviteCoSponsorAction(w.slug, p.id), `${p.name} has been invited.`)} /></>}
      </div>
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Workspace members</h3>
        <p className="faint" style={{ marginTop: 0 }}>Contributors suggest wording; reviewers read and comment. Each declares an interest when they join.</p>
        {w.members.length ? w.members.map((m) => (
          <div key={m.id} className="person-row">
            <div><b>{m.name}</b> <span className="pill outline">{ROLE_LABEL[m.role]}</span>{!m.accepted && <span className="pill gold">Invited</span>}
              {m.interest && <div className="faint" style={{ fontSize: 12 }}>Interest: {m.interest}</div>}</div>
            {sponsor && <button className="btn sm ghost" disabled={pending} onClick={() => act(() => removeMemberAction(w.slug, m.id), "Removed from the workspace.")}>Remove</button>}
          </div>
        )) : <div className="empty">No one yet.</div>}
        {sponsor && (
          <>
            <h4>Invite someone</h4>
            <div className="row" style={{ gap: 6, marginBottom: 6 }}>
              <label className="faint" htmlFor="m-role">As</label>
              <select id="m-role" value={role} onChange={(e) => setRole(e.target.value)}><option value="contributor">Contributor</option><option value="reviewer">Reviewer</option></select>
            </div>
            <Finder w={w} onPick={(p) => act(() => inviteMemberAction(w.slug, p.id, role), `${p.name} has been invited.`)} />
          </>
        )}
      </div>
      <Err e={error} />
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return <div className="field"><label>{title}</label><div className="faint" style={{ fontSize: 12, marginBottom: 4 }}>{hint}</div>{children}</div>;
}

function PackTab({ w }: { w: W }) {
  const sponsor = (w.role === "lead" || w.role === "co") && w.editable;
  const [memo, setMemo] = useState(w.pack.memorandum);
  const [fiscal, setFiscal] = useState(w.pack.fiscalImpact);
  const [opinion, setOpinion] = useState(w.pack.legalOpinion);
  const [url, setUrl] = useState(w.pack.legalOpinionUrl ?? "");
  const { act, pending, error } = useAct();
  return (
    <div className="card" style={{ padding: 18 }}>
      <h3 style={{ marginTop: 0 }}>Explanatory memorandum</h3>
      <p className="faint" style={{ marginTop: 0 }}>Article 106(2)(a) of the Constitution: every bill is accompanied by a memorandum setting out its policy and principles, the defects in the existing law, the remedies proposed, and the necessity for it.</p>
      {MEMO.map(([k, title, hint]) => (
        <Section key={k} title={title} hint={hint}>
          <textarea value={memo[k] ?? ""} onChange={(e) => setMemo({ ...memo, [k]: e.target.value })} readOnly={!sponsor} rows={4} />
        </Section>
      ))}
      <h3>Fiscal impact</h3>
      <Section title="Fiscal impact analysis" hint="What the Bill would cost and who bears it. Under Article 108, a private member’s bill cannot impose a tax or charge public funds; say how this one avoids that.">
        <textarea value={fiscal} onChange={(e) => setFiscal(e.target.value)} readOnly={!sponsor} rows={5} />
      </Section>
      <h3>Legal opinion</h3>
      <Section title="The Draftsperson’s opinion" hint="Standing Orders require a legal opinion on a private member’s bill. Paste it, link to it, or both.">
        <textarea value={opinion} onChange={(e) => setOpinion(e.target.value)} readOnly={!sponsor} rows={4} />
        <input type="text" aria-label="Link to the opinion" placeholder="https://… (optional)" value={url} onChange={(e) => setUrl(e.target.value)} readOnly={!sponsor} style={{ marginTop: 6 }} />
      </Section>
      {sponsor && <button className="btn primary" disabled={pending} onClick={() => act(() => updatePackAction(w.slug, { memorandum: memo, fiscalImpact: fiscal, legalOpinion: opinion, legalOpinionUrl: url }), "Pack saved.")}>Save pack</button>}
      <Err e={error} />
    </div>
  );
}

function ProposalResponse({ w, p }: { w: W; p: W["consultation"]["proposals"][number] }) {
  const [outcome, setOutcome] = useState<"adopted" | "partly_adopted" | "not_adopted">("adopted");
  const [reason, setReason] = useState("");
  const { act, pending, error } = useAct();
  const sponsor = w.role === "lead" || w.role === "co";
  return (
    <div className="ws-suggestion">
      <div className="row" style={{ gap: 6 }}><span className="pill outline">Clause {p.clauseNum}</span><span className="pill">{cap(p.type)}</span><span className="faint" style={{ fontSize: 12 }}>{p.supportCount} supporter{p.supportCount === 1 ? "" : "s"}</span><span className="spacer" /><span className={`pill ${p.status === "under_review" ? "gold" : "green"}`}>{PROPOSAL_STATUS_LABEL[p.status] ?? p.status}</span></div>
      {p.text && <div className="ptext">{p.text}</div>}
      <div style={{ fontSize: 12.5 }}>{p.reason}</div>
      {p.reply && <div className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>Your response: {p.reply}</div>}
      {sponsor && p.status === "under_review" && (
        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
          <select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
            <option value="adopted">Adopted</option><option value="partly_adopted">Partly adopted</option><option value="not_adopted">Not adopted</option>
          </select>
          <input aria-label="Public response" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Public response to the citizen" style={{ flex: 1, minWidth: 200 }} />
          <button className="btn sm primary" disabled={pending} onClick={() => act(() => respondConsultationAction(w.slug, p.id, outcome, reason), "Response published.")}>Respond</button>
        </div>
      )}
      <Err e={error} />
    </div>
  );
}

function ConsultationTab({ w }: { w: W }) {
  const lead = w.role === "lead";
  const sponsor = lead || w.role === "co";
  const today = new Date().toISOString().slice(0, 10);
  const inThree = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  const [opens, setOpens] = useState(today);
  const [closes, setCloses] = useState(inThree);
  const [report, setReport] = useState(w.consultation.report);
  const { act, pending, error } = useAct();
  const c = w.consultation;
  const answered = c.proposals.filter((p) => p.status !== "under_review").length;
  return (
    <div className="ws-grid">
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Who can see this draft</h3>
        {lead ? (
          <div className="field" style={{ marginTop: 0 }}>
            {(["private", "invited", "public"] as const).map((v) => (
              <label key={v} className="radio-row"><input type="radio" name="vis" checked={w.visibility === v} disabled={pending} onChange={() => act(() => setVisibilityAction(w.slug, v), "Visibility changed.")} /> {VIS_LABEL[v]}</label>
            ))}
          </div>
        ) : <p>{VIS_LABEL[w.visibility]}</p>}
        <p className="faint" style={{ fontSize: 12.5 }}>The lead sponsor decides. House leadership sees that a draft exists and its stage, but not a private draft’s text.</p>
        <h3>Stage</h3>
        <div className="stepper">{DRAFT_STAGES.map((s, i) => <div key={s.key} className={`step ${i < DRAFT_STAGES.findIndex((x) => x.key === w.stage) ? "done" : s.key === w.stage ? "now" : ""}`}>{s.label}</div>)}</div>
        {lead && w.editable && (
          <div style={{ marginTop: 12 }}>
            {c.open || c.scheduled ? (
              <>
                <p>Consultation {c.open ? "is open" : "opens"} {c.opensAt && fmtDate(c.opensAt)} to {c.closesAt && fmtDate(c.closesAt)}. <Link href={`/bills/${w.slug}`}>See the public page</Link></p>
                <button className="btn" disabled={pending} onClick={() => act(() => closeConsultationAction(w.slug), "Consultation closed.")}>Close consultation now</button>
              </>
            ) : (
              <>
                <b>Open a public consultation</b>
                <p className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>The draft becomes public. Everyone can read it, people with an account can propose changes, and verified people can support and vote until the closing date. At least 7 days, at most 90.</p>
                <div className="row" style={{ gap: 6 }}>
                  <input aria-label="Opens" value={opens} onChange={(e) => setOpens(e.target.value)} placeholder="YYYY-MM-DD" style={{ width: 120 }} />
                  <span>to</span>
                  <input aria-label="Closes" value={closes} onChange={(e) => setCloses(e.target.value)} placeholder="YYYY-MM-DD" style={{ width: 120 }} />
                  <button className="btn primary sm" disabled={pending} onClick={() => act(() => openConsultationAction(w.slug, opens, closes), "Consultation opened.")}>Open</button>
                </div>
              </>
            )}
            <div className="row" style={{ gap: 6, marginTop: 12 }}>
              {w.stage !== "readiness" && !c.open && <button className="btn sm" disabled={pending} onClick={() => act(() => setDraftStageAction(w.slug, "readiness"), "Moved to readiness review.")}>Move to readiness review</button>}
              {w.stage === "readiness" && <button className="btn sm" disabled={pending} onClick={() => act(() => setDraftStageAction(w.slug, "drafting"), "Back to drafting.")}>Back to drafting</button>}
            </div>
          </div>
        )}
        <Err e={error} />
      </div>
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>What we heard, what we changed</h3>
        {!c.held ? <div className="empty">No public consultation yet.</div> : (
          <>
            <p className="faint" style={{ marginTop: 0 }}>{c.proposals.length} public proposal{c.proposals.length === 1 ? "" : "s"}; {answered} answered. Each response is published beside the proposal.</p>
            <textarea aria-label="Consultation report" value={report} onChange={(e) => setReport(e.target.value)} readOnly={!sponsor || !w.editable} rows={6} placeholder="Summarise the main themes citizens raised and what you changed as a result. This goes in the Gazettement Request pack." style={{ width: "100%" }} />
            {sponsor && w.editable && <button className="btn sm primary" disabled={pending} onClick={() => act(() => updatePackAction(w.slug, { consultationReport: report }), "Report saved.")} style={{ marginTop: 6 }}>Save report</button>}
            <h4>Proposals, most supported first</h4>
            {c.proposals.map((p) => <ProposalResponse key={p.id} w={w} p={p} />)}
          </>
        )}
      </div>
    </div>
  );
}

const REQ_STATUS: Record<string, [string, string]> = {
  submitted: ["With the Clerk and the Speaker", "gold"], approved: ["Approved by the Speaker: awaiting the Gazette", "green"],
  returned: ["Returned", "red"], declined: ["Declined", "red"], withdrawn: ["Withdrawn", "outline"], published: ["Gazetted", "green"],
};

function ReadinessTab({ w, r, me }: { w: W; r: ReadinessView; me: string }) {
  const lead = w.role === "lead";
  const mine = r.sponsors.find((s) => s.userId === me);
  const { act, pending, error } = useAct();
  const open = r.requests.find((q) => q.status === "submitted" || q.status === "approved");
  const conflicts = r.screen.filter((f) => f.level === "conflict");
  return (
    <div className="ws-grid">
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Readiness checklist</h3>
        <p className="faint" style={{ marginTop: 0 }}>Everything the Speaker needs before approving gazettement. When every item is ticked, the lead sponsor files the request and the text freezes.</p>
        <ul className="checklist">
          {r.items.map((i) => (
            <li key={i.key} className={i.done ? "done" : ""}><span className="tick">{i.done ? "✓" : "○"}</span><div><b>{i.label}</b>{i.detail && <div className="faint" style={{ fontSize: 12 }}>{i.detail}</div>}</div></li>
          ))}
        </ul>
        {mine && mine.role === "co" && (
          mine.signedOffVersion === r.version
            ? <div className="flag ok"><Icon name="check" /><div><b>You signed off v{r.version}.</b>If the text changes and a new version is saved, you will be asked again.</div></div>
            : <button className="btn" disabled={pending} onClick={() => act(() => signOffAction(w.slug), `You signed off v${r.version}.`)}>Sign off v{r.version} as final</button>
        )}
        {lead && !open && <button className="btn primary" disabled={pending || !r.ready} onClick={() => act(() => requestGazettementAction(w.slug), "Request filed. The text is frozen.")} style={{ marginTop: 10 }}>Request gazettement</button>}
        {lead && open?.status === "submitted" && <button className="btn" disabled={pending} onClick={() => act(() => withdrawGazettementAction(w.slug), "Request withdrawn. You can edit the text again.")} style={{ marginTop: 10 }}>Withdraw request</button>}
        <Err e={error} />
      </div>
      <div>
        <div className="card" style={{ padding: 16, marginBottom: 14 }}>
          <h3 style={{ marginTop: 0 }}>Article 108 screen</h3>
          <p className="faint" style={{ marginTop: 0 }}>A private member’s bill cannot impose a tax, charge the Consolidated Fund or other public funds, withdraw public money, or remit a debt owed to the Government. This automatic screen flags wording to check. The Speaker makes the determination.</p>
          {r.screen.length ? r.screen.map((f, i) => (
            <div key={i} className={`flag ${f.level}`} style={{ marginTop: 6 }}><Icon name={f.level === "conflict" ? "alert" : "info"} /><div><b>Clause {f.num}, {f.heading}</b>{f.reason} <span className="faint">“{f.match}”</span></div></div>
          )) : <div className="flag ok"><Icon name="check" /><div><b>Nothing flagged.</b>The screen found no wording that looks like a tax or a charge on public funds.</div></div>}
          {conflicts.length > 0 && <p className="err">Clauses marked in red are likely to stop the Speaker approving the bill.</p>}
        </div>
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Requests</h3>
          {r.requests.length ? r.requests.map((q) => (
            <div key={q.id} className="ws-suggestion">
              <div className="row" style={{ gap: 6 }}><span className={`pill ${REQ_STATUS[q.status]?.[1] ?? ""}`}>{REQ_STATUS[q.status]?.[0] ?? q.status}</span><span className="faint" style={{ fontSize: 12 }}>v{q.frozenVersion} · filed {fmtDate(q.createdAt)}</span></div>
              <ol className="req-steps">
                <li className={q.clerkCheckedAt ? "done" : ""}>Clerk checks the pack{q.clerkCheckedAt && `: ${fmtDate(q.clerkCheckedAt)}`}{q.clerkNote && <div className="faint">“{q.clerkNote}”</div>}</li>
                <li className={q.committeeAdvice ? "done" : ""}>Committee on Private Members’ Bills advises{q.committeeAdvice && <div className="faint">“{q.committeeAdvice}”</div>}</li>
                <li className={q.decidedAt ? "done" : ""}>Speaker decides{q.decidedAt && `: ${fmtDate(q.decidedAt)}`}{q.decisionReason && <div className="faint">“{q.decisionReason}”{q.article108View && <> Article 108: {q.article108View}</>}</div>}</li>
                <li className={q.status === "published" ? "done" : ""}>Clerk records the Gazette notice</li>
              </ol>
            </div>
          )) : <div className="empty">No request filed yet.</div>}
        </div>
      </div>
    </div>
  );
}

function Invitation({ w }: { w: W }) {
  const [interest, setInterest] = useState("");
  const { act, pending, error } = useAct();
  const asSponsor = w.invited === "sponsor";
  return (
    <div className="flag warning" style={{ marginBottom: 16 }}>
      <Icon name="info" />
      <div style={{ flex: 1 }}>
        <b>You have been invited {asSponsor ? "to co-sponsor this bill" : "to this workspace"}.</b>
        {asSponsor ? "A co-sponsor puts their name to the bill and signs off the final text before it goes to the Speaker." : "Declare any interest you have in the bill. Everyone in the workspace sees it, and so does the public if the draft is opened for consultation."}
        <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }}>
          {!asSponsor && <input aria-label="Declared interest" value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="e.g. Represents the disability federation, or No interest to declare" style={{ flex: 1, minWidth: 240 }} />}
          <button className="btn sm primary" disabled={pending} onClick={() => act(() => (asSponsor ? respondSponsorAction(w.slug, true) : respondMemberAction(w.slug, true, interest)), "Welcome to the workspace.")}>Accept</button>
          <button className="btn sm" disabled={pending} onClick={() => act(() => (asSponsor ? respondSponsorAction(w.slug, false) : respondMemberAction(w.slug, false, "")), "Invitation declined.")}>Decline</button>
        </div>
        <Err e={error} />
      </div>
    </div>
  );
}

export function Workspace({ w, r, me, initialTab }: { w: W; r: ReadinessView; me: string; initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const tabs: [Tab, string][] = [["text", "Text"], ["people", `People · ${w.sponsors.length + w.members.length}`], ["pack", "Memorandum and pack"], ["consultation", "Consultation"], ["readiness", "Readiness and gazettement"], ["versions", "Versions"]];
  const openSuggestions = w.suggestions.filter((s) => s.status === "open").length;
  return (
    <div className="page" style={{ maxWidth: 1040 }}>
      <div className="crumbs"><Link href="/drafts">Drafts</Link> / {w.title}</div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <h1 style={{ margin: "4px 0" }}>{w.title}</h1><span className="spacer" />
        {w.visibility === "public" && <Link className="btn sm" href={`/bills/${w.slug}`}>Public page</Link>}
      </div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
        <span className="pill violet">Draft, not yet before Parliament</span>
        <span className="pill blue">{stageLabel(w.stage, "draft")}</span>
        <span className="pill outline">v{w.version}</span>
        <span className="pill outline">{cap(w.visibility)}</span>
        {w.role && <span className="pill green">You: {ROLE_LABEL[w.role]}</span>}
        {openSuggestions > 0 && <span className="pill gold">{openSuggestions} open suggestion{openSuggestions === 1 ? "" : "s"}</span>}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>{w.summary}</p>
      {w.invited && !w.role && <Invitation w={w} />}
      {w.role && (
        <>
          <div className="tabs" style={{ borderBottom: "1px solid var(--line)", marginBottom: 14 }}>
            {tabs.map(([k, l]) => <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          {tab === "text" && <TextTab w={w} />}
          {tab === "people" && <PeopleTab w={w} />}
          {tab === "pack" && <PackTab w={w} />}
          {tab === "consultation" && <ConsultationTab w={w} />}
          {tab === "readiness" && <ReadinessTab w={w} r={r} me={me} />}
          {tab === "versions" && (
            <table className="t"><thead><tr><th>Version</th><th>Label</th><th>Saved</th><th>Fingerprint</th></tr></thead>
              <tbody>{w.versions.map((v) => <tr key={v.number + v.hash}><td><b>v{v.number}</b></td><td>{v.label}</td><td>{fmtDate(v.createdAt)}</td><td className="faint" style={{ fontFamily: "monospace" }}>{v.hash}</td></tr>)}</tbody></table>
          )}
        </>
      )}
    </div>
  );
}

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { ClerkOffice } from "@/lib/queries";
import { BILL_TYPE_LABEL, GAZETTE_NOTICE_DAYS, HOUSE_STAGES, stageLabel } from "@/lib/domain";
import { parseBillText } from "@/lib/billtext";
import { fmtDate } from "@/lib/text";
import { intakeBillAction, recordStageAction, revokeAffiliationAction, resetTwoFactorAction, searchPeopleAction, setInputWindowAction, verifyAffiliationAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import { WindowCalendar } from "@/components/WindowCalendar";
import { windowProblem } from "@/lib/input-window";
import { ClauseEditor, type EditableClause } from "@/components/ClauseEditor";
import { FileImport, IMPORT_STASH, ImportNotes } from "@/components/FileImport";
import type { ParsedImport } from "@/lib/import/types";
import { useToast } from "@/components/Toaster";
import type { GazettementQueue } from "@/lib/services/gazettement";
import { GazettementDesk } from "./GazettementDesk";

type Bill = ClerkOffice["bills"][number];
type Tab = "bills" | "intake" | "accounts" | "gazettement";
const today = () => new Date().toISOString().slice(0, 10);
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const OFFICE_LABEL: Record<string, string> = { speaker: "Speaker", first_deputy_speaker: "First Deputy Speaker", second_deputy_speaker: "Second Deputy Speaker", majority_leader: "Majority Leader", minority_leader: "Minority Leader", committee_chair: "Committee chair", clerk: "Clerk" };

function StepModal({ bill, onClose, onDone }: { bill: Bill; onClose: () => void; onDone: (m: string) => void }) {
  const later = HOUSE_STAGES.filter((_, i) => i > bill.stageIndex);
  const [stage, setStage] = useState<string>(later[0]?.key ?? "");
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState("");
  const [committee, setCommittee] = useState(bill.committee);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const firstReadingIdx = HOUSE_STAGES.findIndex((s) => s.key === "first_reading");
  const crossesFirst = bill.stageIndex < firstReadingIdx && HOUSE_STAGES.findIndex((s) => s.key === stage) >= firstReadingIdx;
  const earliest = bill.gazettedAt && !bill.urgent ? new Date(new Date(bill.gazettedAt).getTime() + GAZETTE_NOTICE_DAYS * 86_400_000) : null;
  const tooEarly = crossesFirst && earliest && new Date(date) < new Date(earliest.toISOString().slice(0, 10));
  const save = () => start(async () => {
    setError("");
    const r = await recordStageAction({ billSlug: bill.slug, stage, occurredAt: date, reference, note, committee });
    if (!r.ok) return setError(r.error);
    onDone(`${stageLabel(stage)} recorded. Followers have been told.`);
  });
  return (
    <Modal title="Record a step in the House" eyebrow={bill.title} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={pending || !stage || !!tooEarly} onClick={save}>Record step</button></>}>
      {!later.length ? <div className="empty">This bill has completed every stage.</div> : (
        <div className="field">
          <label htmlFor="st-stage">Step</label>
          <select id="st-stage" value={stage} onChange={(e) => setStage(e.target.value)}>{later.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
          <label htmlFor="st-date">Date it happened</label>
          <input id="st-date" type="text" inputMode="numeric" placeholder="YYYY-MM-DD" value={date} onChange={(e) => setDate(e.target.value)} />
          {crossesFirst && earliest && <div className={tooEarly ? "err" : "faint"} style={{ fontSize: 12.5, marginTop: 6 }}>First reading can be on or after {fmtDate(earliest)}, {GAZETTE_NOTICE_DAYS} days after the Gazette, unless the Speaker certifies the bill as urgent.</div>}
          {crossesFirst && bill.urgent && <div className="faint" style={{ fontSize: 12.5, marginTop: 6 }}>Certified urgent: the {GAZETTE_NOTICE_DAYS}-day rule does not apply.</div>}
          {stage === "committee" && <><label htmlFor="st-com">Committee referred to</label><input id="st-com" type="text" value={committee} onChange={(e) => setCommittee(e.target.value)} /></>}
          <label htmlFor="st-ref">Record reference</label>
          <input id="st-ref" type="text" placeholder="e.g. Votes and Proceedings No. 12" value={reference} onChange={(e) => setReference(e.target.value)} />
          <label htmlFor="st-note">Note (optional)</label>
          <textarea id="st-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
      {error && <div className="err" role="alert">{error}</div>}
    </Modal>
  );
}

function WindowModal({ bill, onClose, onDone }: { bill: Bill; onClose: () => void; onDone: (m: string) => void }) {
  const ctx = useMemo(() => ({ gazettedAt: day(bill.gazettedAt) || null, firstReadingAt: day(bill.firstReadingAt) || null, urgent: !!bill.urgent, currentOpens: day(bill.inputOpensAt) || null, today: today() }), [bill]);
  const [opens, setOpens] = useState(day(bill.inputOpensAt));
  const [closes, setCloses] = useState(day(bill.inputClosesAt));
  const problem = opens && closes ? windowProblem(opens, closes, ctx) : null;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    setError("");
    if (problem) return setError(problem);
    const r = await setInputWindowAction(bill.slug, opens, closes);
    if (!r.ok) return setError(r.error);
    onDone("Public input window saved.");
  });
  return (
    <Modal title="Public input window" eyebrow={bill.title} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={pending || !opens || !closes || !!problem} onClick={save}>Save window</button></>}>
      <WindowCalendar opens={opens} closes={closes} onChange={(o, c) => { setOpens(o); setCloses(c); setError(""); }} ctx={ctx} />
      {problem && !error && <div className="wc-problem" role="status">{problem}</div>}
      {error && <div className="err" role="alert">{error}</div>}
    </Modal>
  );
}

function BillsTab({ bills, onDone }: { bills: Bill[]; onDone: (m: string) => void }) {
  const [step, setStep] = useState<Bill | null>(null);
  const [win, setWin] = useState<Bill | null>(null);
  if (!bills.length) return <div className="empty">No gazetted bills yet. Use “New gazetted bill” to bring one in.</div>;
  return (
    <>
      <div className="register">
        {bills.map((b) => {
          const earliest = b.gazettedAt ? new Date(new Date(b.gazettedAt).getTime() + (b.urgent ? 0 : GAZETTE_NOTICE_DAYS) * 86_400_000) : null;
          const beforeFirst = b.stageIndex < HOUSE_STAGES.findIndex((s) => s.key === "first_reading");
          const overdue = beforeFirst && b.firstReadingAt && new Date(b.firstReadingAt) < new Date();
          return (
            <article key={b.slug} className={`reg-row ${overdue ? "overdue" : ""}`}>
              <div className="reg-bill">
                <Link href={`/bills/${b.slug}`} className="serif">{b.title}</Link>
                <span className="sub">{BILL_TYPE_LABEL[b.billType]}{b.committee ? ` · ${b.committee}` : ""}{b.urgent ? " · Certified urgent" : ""}</span>
                <div className="reg-rail" aria-label={`Stage ${b.stageIndex + 1} of ${HOUSE_STAGES.length}: ${stageLabel(b.stage)}`}>
                  {HOUSE_STAGES.map((s, i) => <i key={s.key} title={s.label} className={i < b.stageIndex ? "done" : i === b.stageIndex ? "now" : ""} />)}
                </div>
              </div>
              <div className="reg-cell"><span className="reg-k">Stage</span><b>{stageLabel(b.stage)}</b>{b.lastStep && <span className="sub">{stageLabel(b.lastStep.stage)} · {fmtDate(b.lastStep.occurredAt)}{b.lastStep.reference ? ` · ${b.lastStep.reference}` : ""}</span>}</div>
              <div className="reg-cell"><span className="reg-k">Gazette notice</span>{b.notice ? <>{b.notice.documentUrl ? <a href={b.notice.documentUrl} target="_blank" rel="noreferrer">{b.notice.number}</a> : <b>{b.notice.number}</b>}<span className="sub">{fmtDate(b.notice.publishedAt)}</span></> : <span className="warn-t">Not recorded</span>}</div>
              <div className="reg-cell"><span className="reg-k">Checks</span>
                {beforeFirst
                  ? overdue ? <span className="bad-t">First reading set for {fmtDate(b.firstReadingAt!)} not recorded</span>
                    : earliest && earliest <= new Date() ? <span className="ok-t">{b.urgent ? "Urgent: may be read now" : `${GAZETTE_NOTICE_DAYS} clear days met`}</span>
                    : earliest ? <span>First reading from {fmtDate(earliest)}</span> : <span className="faint">—</span>
                  : <span className="ok-t">Record matches the House</span>}
                <span className="sub">{b.inputClosesAt ? `Input ${new Date(b.inputClosesAt) > new Date() ? "closes" : "closed"} ${fmtDate(b.inputClosesAt)}` : beforeFirst ? "Input window not set" : ""}</span>
              </div>
              <div className="reg-actions">
                <button className="btn sm primary" disabled={b.stage === "assent"} onClick={() => setStep(b)}>Record step</button>
                <button className="btn sm" onClick={() => setWin(b)}>Input window</button>
                <Link className="btn sm" href={`/import?bill=${b.slug}`}>New version</Link>
              </div>
            </article>
          );
        })}
      </div>
      {step && <StepModal bill={step} onClose={() => setStep(null)} onDone={(m) => { setStep(null); onDone(m); }} />}
      {win && <WindowModal bill={win} onClose={() => setWin(null)} onDone={(m) => { setWin(null); onDone(m); }} />}
    </>
  );
}

function IntakeTab({ onSaved, aiReady }: { onSaved: (slug: string) => void; aiReady: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ title: "", summary: "", billType: "government", sponsor: "", committee: "", tags: "", noticeNumber: "", publishedAt: today(), documentUrl: "", inputOpensAt: "", inputClosesAt: "" });
  const [raw, setRaw] = useState("");
  const [clauses, setClauses] = useState<EditableClause[]>([]);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const split = () => {
    const parsed = parseBillText(raw).map((c) => ({ part: c.part, heading: c.heading, text: c.text }));
    setClauses(parsed);
    setParsed(null);
    setChecked(false);
    setError(parsed.length ? "" : "No numbered clauses found. Check the text, or add clauses by hand.");
  };
  const loaded = (p: ParsedImport) => {
    setParsed(p);
    setF({ ...f, title: p.title || f.title, summary: p.summary || f.summary, sponsor: p.sponsor || f.sponsor, noticeNumber: p.noticeNumber || f.noticeNumber, publishedAt: p.documentDate || f.publishedAt });
    setClauses(p.clauses);
    setChecked(false);
    setError("");
  };
  const asVersion = (slug: string) => {
    if (!parsed) return;
    sessionStorage.setItem(IMPORT_STASH, JSON.stringify({ ...parsed, clauses }));
    router.push(`/import?bill=${encodeURIComponent(slug)}`);
  };
  const save = () => start(async () => {
    setError("");
    const r = await intakeBillAction({ ...f, clauses: clauses.map(({ part, heading, text }) => ({ part, heading, text })) });
    if (!r.ok) return setError(r.error);
    onSaved(r.data.slug);
  });
  return (
    <div className="card" style={{ padding: "6px 18px 18px" }}>
      <div className="field">
        <label>Upload the bill (fills in the form below)</label>
        <FileImport aiReady={aiReady} onParsed={loaded} />
        {parsed && <ImportNotes parsed={parsed} />}
        {parsed?.matches.map((m) => (
          <div key={m.slug} className="card import-match">
            <Icon name="info" size={15} />
            <div style={{ flex: 1, minWidth: 200 }}>This looks like <b>{m.title}</b> (v{m.currentVersion}), already on the platform: {m.changes.changed} clauses differ, {m.changes.added} new, {m.changes.removed} missing.</div>
            <button className="btn sm" type="button" onClick={() => asVersion(m.slug)}>Record as a new version of it</button>
          </div>
        ))}
        <label htmlFor="in-title">Title</label><input id="in-title" type="text" placeholder="e.g. Public Data Access Bill, 2026" value={f.title} onChange={set("title")} />
        <label htmlFor="in-summary">Summary for citizens</label><textarea id="in-summary" value={f.summary} onChange={set("summary")} placeholder="One or two plain sentences on what the bill does." />
        <div className="intake-grid">
          <div><label htmlFor="in-type">Bill type</label><select id="in-type" value={f.billType} onChange={set("billType")}><option value="government">Government bill</option><option value="private_member">Private member&apos;s bill</option></select></div>
          <div><label htmlFor="in-sponsor">Sponsor</label><input id="in-sponsor" type="text" placeholder="e.g. Minister for Communications" value={f.sponsor} onChange={set("sponsor")} /></div>
          <div><label htmlFor="in-committee">Committee (if known)</label><input id="in-committee" type="text" value={f.committee} onChange={set("committee")} /></div>
          <div><label htmlFor="in-tags">Topics, comma-separated</label><input id="in-tags" type="text" value={f.tags} onChange={set("tags")} /></div>
          <div><label htmlFor="in-notice">Gazette notice number</label><input id="in-notice" type="text" value={f.noticeNumber} onChange={set("noticeNumber")} /></div>
          <div><label htmlFor="in-pub">Gazette date</label><input id="in-pub" type="date" max={today()} value={f.publishedAt} onChange={set("publishedAt")} /></div>
          <div className="wide"><span className="wc-label">Public input window (optional)</span><WindowCalendar opens={f.inputOpensAt} closes={f.inputClosesAt} onChange={(o, c) => setF({ ...f, inputOpensAt: o, inputClosesAt: c })} ctx={{ gazettedAt: f.publishedAt || null }} />{(f.inputOpensAt || f.inputClosesAt) && <button type="button" className="linkish" style={{ fontSize: 12 }} onClick={() => setF({ ...f, inputOpensAt: "", inputClosesAt: "" })}>Clear the window</button>}</div>
        </div>
        <label htmlFor="in-url">Link to the Gazette PDF (optional)</label><input id="in-url" type="text" placeholder="https://" value={f.documentUrl} onChange={set("documentUrl")} />
        <label htmlFor="in-raw">Or paste the bill text</label>
        <textarea id="in-raw" style={{ minHeight: 160, fontFamily: "var(--serif)" }} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={"Paste the text of the bill from the Gazette PDF or Word file, from PART I onwards.\n\nPART I — Licensing\nElectronic licensing\n1. (1) An application for a licence shall be made electronically..."} />
        <div className="row" style={{ marginTop: 8 }}><button className="btn" onClick={split} disabled={!raw.trim()}><Icon name="scale" size={14} /> Split into clauses</button><span className="faint" style={{ fontSize: 12.5 }}>Check every clause below before saving. The saved text becomes version 1.0, as gazetted, and cannot be changed.</span></div>
      </div>
      {clauses.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ margin: "0 0 8px" }}>{clauses.length} clause{clauses.length > 1 ? "s" : ""} to check</h3>
          <ClauseEditor clauses={clauses} onChange={setClauses} />
        </div>
      )}
      {error && <div className="err" role="alert" style={{ marginTop: 10 }}>{error}</div>}
      <div className="row" style={{ marginTop: 16, flexWrap: "wrap" }}>
        {clauses.length > 0 && <label className="row" style={{ fontSize: 13, gap: 6 }}><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I have checked every clause against the Gazette. It cannot be changed after saving.</label>}
        <span className="spacer" /><button className="btn primary" disabled={pending || !clauses.length || !checked} onClick={save}>Save gazetted bill</button>
      </div>
    </div>
  );
}

type Person = { id: string; name: string; region: string; role: string; title: string | null; holds: string[]; twoFactor: boolean };

function VerifyForm({ p, onDone }: { p: Person; onDone: (m: string) => void }) {
  const [kind, setKind] = useState<"mp" | "office">("mp");
  const [detail, setDetail] = useState("");
  const [extra, setExtra] = useState("majority");
  const [office, setOffice] = useState("majority_leader");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    setError("");
    const r = await verifyAffiliationAction(kind === "mp" ? { userId: p.id, kind, detail, extra } : { userId: p.id, kind, detail: office, extra: office === "committee_chair" ? detail : undefined });
    if (!r.ok) return setError(r.error);
    onDone(`${p.name} verified.`);
  });
  return (
    <div className="verify-form">
      <select aria-label="Capacity" value={kind} onChange={(e) => setKind(e.target.value as "mp" | "office")}><option value="mp">Member of Parliament</option><option value="office">Office</option></select>
      {kind === "mp" ? (
        <><input aria-label="Constituency" placeholder="Constituency" value={detail} onChange={(e) => setDetail(e.target.value)} />
          <select aria-label="Caucus" value={extra} onChange={(e) => setExtra(e.target.value)}><option value="majority">Majority caucus</option><option value="minority">Minority caucus</option><option value="independent">Independent</option></select></>
      ) : (
        <><select aria-label="Office" value={office} onChange={(e) => setOffice(e.target.value)}><option value="majority_leader">Majority Leader</option><option value="minority_leader">Minority Leader</option><option value="committee_chair">Committee chair</option></select>
          {office === "committee_chair" && <input aria-label="Committee" placeholder="Committee" value={detail} onChange={(e) => setDetail(e.target.value)} />}</>
      )}
      <button className="btn sm primary" disabled={pending} onClick={save}>Verify</button>
      {error && <div className="err" role="alert" style={{ flexBasis: "100%" }}>{error}</div>}
    </div>
  );
}

/** For someone who lost their phone and their recovery codes. Check who they are first. */
function ResetTwoFactor({ p, onDone }: { p: Person; onDone: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!p.twoFactor) return null;
  const reset = () => start(async () => {
    setError("");
    const r = await resetTwoFactorAction(p.id, reason);
    if (!r.ok) return setError(r.error);
    onDone(`Two-factor sign-in reset for ${p.name}. They set it up again at their next sign-in.`);
  });
  if (!open) return <button className="btn sm" onClick={() => setOpen(true)}>Reset two-factor</button>;
  return (
    <div className="verify-form">
      <input aria-label="Reason" placeholder="How you confirmed who they are, for the record" value={reason} onChange={(e) => setReason(e.target.value)} style={{ flex: 1 }} />
      <button className="btn sm danger" disabled={pending || reason.trim().length < 5} onClick={reset}>Reset</button>
      <button className="btn sm" onClick={() => setOpen(false)}>Cancel</button>
      {error && <div className="err" role="alert" style={{ flexBasis: "100%" }}>{error}</div>}
    </div>
  );
}

function AccountsTab({ affiliations, onDone }: { affiliations: ClerkOffice["affiliations"]; onDone: (m: string) => void }) {
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState("");
  const [revoking, setRevoking] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const search = () => start(async () => {
    setError("");
    const r = await searchPeopleAction(q);
    if (!r.ok) return setError(r.error);
    setPeople(r.data);
  });
  const revoke = (id: string) => start(async () => {
    const r = await revokeAffiliationAction(id, reason);
    if (!r.ok) return setError(r.error);
    setRevoking(null); setReason(""); onDone("Verification revoked.");
  });
  const label = (a: ClerkOffice["affiliations"][number]) =>
    a.kind === "mp" ? `MP for ${a.detail} · ${a.extra ?? ""} caucus` : a.kind === "office" ? `${OFFICE_LABEL[a.detail] ?? a.detail}${a.extra ? ` · ${a.extra}` : ""}` : `${a.kind === "cso" ? "CSO" : "Expert"} · ${a.detail}`;
  return (
    <>
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <h3 style={{ margin: "0 0 4px" }}>Verify an MP or an office holder</h3>
        <div className="muted" style={{ fontSize: 13 }}>Check the person against the roll of Members before verifying. A verified MP can start private members&apos; bills; Majority and Minority Leaders get the leadership view.</div>
        <form className="row" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); search(); }}>
          <input className="search-input" aria-label="Search by name" placeholder="Search accounts by name" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
          <button className="btn" disabled={pending || q.trim().length < 2}><Icon name="search" size={14} /> Search</button>
        </form>
        {people && (people.length ? people.map((p) => (
          <div key={p.id} className="person-row">
            <div><b>{p.name}</b> <span className="faint" style={{ fontSize: 12 }}>{p.region}{p.title ? ` · ${p.title}` : ""}{p.holds.length ? ` · holds ${p.holds.join(", ")}` : ""}</span></div>
            <VerifyForm p={p} onDone={(m) => { setPeople(null); setQ(""); onDone(m); }} />
            <ResetTwoFactor p={p} onDone={(m) => { setPeople(null); setQ(""); onDone(m); }} />
          </div>
        )) : <div className="empty" style={{ marginTop: 10 }}>No accounts with that name.</div>)}
      </div>
      {error && <div className="err" role="alert">{error}</div>}
      <table className="t">
        <thead><tr><th>Person</th><th>Verified as</th><th>Since</th><th /></tr></thead>
        <tbody>{affiliations.map((a) => (
          <tr key={a.id}>
            <td><b>{a.name}</b></td><td>{label(a)}</td><td>{a.verifiedAt && fmtDate(a.verifiedAt)}</td>
            <td style={{ textAlign: "right" }}>{(a.kind === "mp" || (a.kind === "office" && a.detail !== "speaker" && a.detail !== "clerk")) && (revoking === a.id ? (
              <span className="row" style={{ justifyContent: "flex-end" }}><input aria-label="Reason" placeholder="Reason, for the record" value={reason} onChange={(e) => setReason(e.target.value)} /><button className="btn sm danger" disabled={pending} onClick={() => revoke(a.id)}>Revoke</button><button className="btn sm" onClick={() => setRevoking(null)}>Cancel</button></span>
            ) : <button className="btn sm" onClick={() => { setRevoking(a.id); setReason(""); }}>Revoke</button>)}</td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
}

export function ClerkOfficeView({ data, initialTab, aiReady, requests }: { data: ClerkOffice; initialTab: Tab; aiReady: boolean; requests: GazettementQueue }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(initialTab);
  const done = (m: string) => { toast(m, "check"); router.refresh(); };
  const tabs: [Tab, string][] = [["bills", `Gazetted bills · ${data.bills.length}`], ["intake", "New gazetted bill"], ["gazettement", `Gazettement desk · ${requests.open.length}`], ["accounts", "MPs and offices"]];
  return (
    <div className="desk-tool">
      <div className="desk-tabs" role="tablist" aria-label="Clerk's Office">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === "bills" && <BillsTab bills={data.bills} onDone={done} />}
      {tab === "intake" && <IntakeTab aiReady={aiReady} onSaved={(slug) => { toast("Bill saved as version 1.0, as gazetted.", "check"); router.push(`/bills/${slug}`); }} />}
      {tab === "gazettement" && <GazettementDesk q={requests} onDone={done} />}
      {tab === "accounts" && <AccountsTab affiliations={data.affiliations} onDone={done} />}
    </div>
  );
}

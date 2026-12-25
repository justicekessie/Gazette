"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import { CATEGORY_LABEL } from "@/lib/domain";
import * as A from "@/app/desk-actions";

type Sample = { id: string; text: string; outcome: string; category: string | null; why: string | null; by: string; bill: string; clause: number };
type Bill = { slug: string; title: string; sensitiveMode: boolean; sensitiveReason: string | null };
type Takedown = { id: string; authority: string; reference: string; target: string; receivedAt: string; status: string; reason: string | null };
const OUTCOME: Record<string, string> = { visible: "Published", removed: "Removed", returned: "Returned for editing" };
const TD: Record<string, string> = { pending: "Pending", complied: "Complied", partly: "Partly complied", refused: "Refused" };

export function Checks({ sample, bills, templates, takedowns, myLanguages }: { sample: Sample[]; bills: Bill[]; templates: { name: string; body: string }[]; takedowns: Takedown[]; myLanguages: string }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [tpl, setTpl] = useState(templates);
  const [langs, setLangs] = useState(myLanguages);
  const [td, setTd] = useState({ authority: "", reference: "", target: "", receivedAt: new Date().toISOString().slice(0, 10) });
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, done?: () => void) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error ?? "Something went wrong."); toast(ok, "check"); done?.(); router.refresh(); });
  return (
    <>
      {error && <div className="err" role="alert">{error}</div>}
      <section className="panel">
        <h2 className="eyebrow">Second opinion</h2>
        {sample.length ? sample.map((s) => (
          <article key={s.id} className="notice">
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}><span className={`st ${s.outcome === "removed" ? "conflict" : s.outcome === "returned" ? "debated" : "amended"}`}>{OUTCOME[s.outcome] ?? s.outcome}</span>{s.category && <span className="st">{CATEGORY_LABEL[s.category] ?? s.category}</span>}<span className="muted">by {s.by} · {s.bill}, clause {s.clause}</span></div>
            <p className="serif" style={{ fontSize: 14.5, color: "var(--ink)" }}>{s.text}</p>
            {s.why && <p><b>Reason given:</b> {s.why}</p>}
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button className="btn sm primary" disabled={pending} onClick={() => run(() => A.reviewDecisionAction(s.id, true), "Recorded: you agree")}>I would decide the same</button>
              <input type="text" aria-label="What you would have decided" placeholder="What you would have decided, and why" value={notes[s.id] ?? ""} onChange={(e) => setNotes({ ...notes, [s.id]: e.target.value })} style={{ flex: 1, minWidth: 220 }} />
              <button className="btn sm" disabled={pending} onClick={() => run(() => A.reviewDecisionAction(s.id, false, notes[s.id]), "Recorded: you disagree")}>I would not</button>
            </div>
          </article>
        )) : <p className="need-empty">Nothing to review: no recent decisions by other moderators.</p>}
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <h2 className="eyebrow">Sensitive mode</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>For a bill that draws abuse or personal stories: every new proposal and reply waits for a moderator before it appears.</p>
        <div className="t-wrap"><table className="dt"><tbody>{bills.map((b) => (
          <tr key={b.slug}><td className="serif">{b.title}{b.sensitiveMode && b.sensitiveReason ? <div className="muted" style={{ fontSize: 12 }}>{b.sensitiveReason}</div> : null}</td>
            <td style={{ width: 300 }}>{b.sensitiveMode
              ? <button className="btn sm" disabled={pending} onClick={() => run(() => A.setSensitiveModeAction(b.slug, false, ""), "Sensitive mode off")}>Turn off</button>
              : <div className="row" style={{ gap: 4 }}><input type="text" aria-label={`Reason for ${b.title}`} placeholder="Why" value={notes[b.slug] ?? ""} onChange={(e) => setNotes({ ...notes, [b.slug]: e.target.value })} /><button className="btn sm" disabled={pending} onClick={() => run(() => A.setSensitiveModeAction(b.slug, true, notes[b.slug] ?? ""), "Sensitive mode on")}>Turn on</button></div>}</td></tr>
        ))}</tbody></table></div>
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <h2 className="eyebrow">Takedown requests from authorities</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>Record every request to remove content from a court, the police or another authority. An administrator decides; every request and decision is counted in the transparency report.</p>
        <div className="field cd-grid">
          <div><label htmlFor="td-a">From</label><input id="td-a" type="text" value={td.authority} onChange={(e) => setTd({ ...td, authority: e.target.value })} placeholder="e.g. A court or the police" /></div>
          <div><label htmlFor="td-r">Their reference</label><input id="td-r" type="text" value={td.reference} onChange={(e) => setTd({ ...td, reference: e.target.value })} /></div>
          <div><label htmlFor="td-d">Received</label><input id="td-d" type="date" value={td.receivedAt} onChange={(e) => setTd({ ...td, receivedAt: e.target.value })} /></div>
          <div className="wide"><label htmlFor="td-t">What it asks to remove</label><input id="td-t" type="text" value={td.target} onChange={(e) => setTd({ ...td, target: e.target.value })} /></div>
        </div>
        <button className="btn sm" style={{ marginTop: 8 }} disabled={pending} onClick={() => run(() => A.recordTakedownAction(td), "Recorded for an administrator", () => setTd({ ...td, authority: "", reference: "", target: "" }))}>Record request</button>
        {takedowns.length > 0 && <div className="kv" style={{ marginTop: 12 }}>{takedowns.map((t) => <div key={t.id}><span>{t.authority}{t.reference ? ` · ${t.reference}` : ""}<span className="sub">{t.receivedAt} · {t.target}{t.reason ? ` · ${t.reason}` : ""}</span></span><b className={t.status === "pending" ? "warn-t" : ""}>{TD[t.status]}</b></div>)}</div>}
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <h2 className="eyebrow">Reply templates</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>Shared by the whole team and offered when you write a reason in the queue. Replace [brackets] before sending.</p>
        {tpl.map((t, i) => (
          <div key={i} className="field tpl-row">
            <input type="text" aria-label="Template name" value={t.name} onChange={(e) => setTpl(tpl.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <textarea aria-label="Template text" rows={2} value={t.body} onChange={(e) => setTpl(tpl.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
            <button className="btn sm" onClick={() => setTpl(tpl.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <div className="row" style={{ gap: 6, marginTop: 8 }}>
          <button className="btn sm" onClick={() => setTpl([...tpl, { name: "New template", body: "" }])}>Add a template</button>
          <button className="btn sm primary" disabled={pending} onClick={() => run(() => A.saveReplyTemplatesAction(tpl), "Templates saved for the team")}>Save templates</button>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <h2 className="eyebrow">Languages you read</h2>
        <div className="row" style={{ gap: 6 }}><input type="text" aria-label="Languages you read" value={langs} onChange={(e) => setLangs(e.target.value)} placeholder="English, Twi, Ewe, Ga, Dagbani, Hausa…" style={{ flex: 1 }} />
          <button className="btn sm" disabled={pending} onClick={() => run(() => A.setLanguagesAction(langs.split(",")), "Saved")}>Save</button></div>
      </section>
    </>
  );
}

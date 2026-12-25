"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DocEditor } from "@/components/DocEditor";
import { useToast } from "@/components/Toaster";
import * as A from "@/app/desk-actions";

type RoleReq = { id: string; userName: string; fromRole: string; role: string; reason: string; mine: boolean; at: string };
type DataReq = { id: string; kind: string; detail: string; contact: string; due: string; overdue: boolean; signedIn: boolean };
type Takedown = { id: string; authority: string; reference: string; target: string; receivedAt: string };
type Ops = { id: string; kind: string; title: string; body: string; at: string; by: string };
const ROLES = ["citizen", "clerk", "speaker", "leader", "moderator", "admin"];
const KIND: Record<string, string> = { access: "A copy of their data", correct: "Correct their data", delete: "Delete their data", object: "Stop a use of their data", other: "Something else" };
const OPS: Record<string, string> = { backup_drill: "Backup check", restore_drill: "Restore drill", incident: "Incident" };

export function Governance(props: { roleReqs: RoleReq[]; dataReqs: DataReq[]; takedowns: Takedown[]; ops: Ops[]; maintenance: { on: boolean; message: string }; rules: { version: number; body: string } }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [text, setText] = useState<Record<string, string>>({});
  const t = (k: string) => text[k] ?? "";
  const put = (k: string, v: string) => setText({ ...text, [k]: v });
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, done?: () => void) => start(async () => { setError(""); const r = await fn(); if (!r.ok) return setError(r.error ?? "Something went wrong."); toast(ok, "check"); done?.(); router.refresh(); });
  // Role change: find the account, then ask.
  const [found, setFound] = useState<{ id: string; fullName: string | null; role: string; region: string }[]>([]);
  const [pick, setPick] = useState<string>("");
  const [role, setRole] = useState("moderator");
  const find = () => start(async () => { setError(""); const r = await A.findAccountsAction(t("q")); if (!r.ok) return setError(r.error); setFound(r.data ?? []); setPick(r.data?.[0]?.id ?? ""); });
  const [maint, setMaint] = useState(props.maintenance.message);
  const [rules, setRules] = useState(props.rules.body);
  const [op, setOp] = useState({ kind: "backup_drill", title: "", body: "", at: new Date().toISOString().slice(0, 10) });
  return (
    <div className="gov">
      {error && <div className="err" role="alert">{error}</div>}
      <section className="panel">
        <div className="panel-head"><div><h2 className="eyebrow">Role changes</h2><p className="panel-sub">Two administrators: one asks, a different one approves. The account is signed out so the new role applies at once.</p></div></div>
        {props.roleReqs.map((r) => (
          <article key={r.id} className="notice">
            <b>{r.userName}</b>: {r.fromRole} → <b>{r.role}</b> <span className="muted">· {r.at}</span><p>{r.reason}</p>
            {r.mine ? <p className="muted">You asked for this. Another administrator must approve it.</p> : (
              <div className="row" style={{ gap: 6 }}><button className="btn sm primary" disabled={pending} onClick={() => run(() => A.decideRoleChangeAction(r.id, true), "Approved. The role has changed.")}>Approve</button><button className="btn sm" disabled={pending} onClick={() => run(() => A.decideRoleChangeAction(r.id, false), "Rejected")}>Reject</button></div>
            )}
          </article>
        ))}
        <div className="field cd-grid">
          <div className="wide"><label htmlFor="rc-q">Find the account by name</label><div className="row" style={{ gap: 6 }}><input id="rc-q" type="text" value={t("q")} onChange={(e) => put("q", e.target.value)} onKeyDown={(e) => e.key === "Enter" && find()} /><button className="btn sm" disabled={pending} onClick={find}>Find</button></div></div>
          {found.length > 0 && <>
            <div><label htmlFor="rc-p">Account</label><select id="rc-p" value={pick} onChange={(e) => setPick(e.target.value)}>{found.map((f) => <option key={f.id} value={f.id}>{f.fullName} · {f.role} · {f.region}</option>)}</select></div>
            <div><label htmlFor="rc-r">New role</label><select id="rc-r" value={role} onChange={(e) => setRole(e.target.value)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
            <div className="wide"><label htmlFor="rc-w">Why</label><input id="rc-w" type="text" value={t("why")} onChange={(e) => put("why", e.target.value)} /></div>
          </>}
        </div>
        {found.length > 0 && <button className="btn sm primary" style={{ marginTop: 8 }} disabled={pending || !pick} onClick={() => run(() => A.requestRoleChangeAction({ userId: pick, role, reason: t("why") }), "Sent for a second administrator’s approval", () => setFound([]))}>Ask for approval</button>}
      </section>

      <section className="panel">
        <h2 className="eyebrow">Data protection requests {props.dataReqs.length > 0 && <span className="eyebrow-n">{props.dataReqs.length}</span>}</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>From the privacy notice. Answer within 30 days. A signed-in person is told in Ghazette; otherwise reply to the contact given.</p>
        {props.dataReqs.length ? props.dataReqs.map((r) => (
          <article key={r.id} className="notice">
            <div className="row" style={{ gap: 8 }}><span className="st">{KIND[r.kind]}</span><span className={r.overdue ? "bad-t" : "muted"}>Due {r.due}{r.overdue ? " · overdue" : ""}</span><span className="spacer" /><span className="muted">{r.signedIn ? "Signed-in account" : r.contact}</span></div>
            <p>{r.detail}</p>
            <textarea aria-label="Reply" rows={2} value={t(r.id)} onChange={(e) => put(r.id, e.target.value)} placeholder="Your reply, as the person will see it" style={{ width: "100%" }} />
            <div className="row" style={{ gap: 6, marginTop: 6 }}><button className="btn sm primary" disabled={pending} onClick={() => run(() => A.closeDataRequestAction(r.id, "done", t(r.id)), "Closed as done")}>Done</button><button className="btn sm" disabled={pending} onClick={() => run(() => A.closeDataRequestAction(r.id, "refused", t(r.id)), "Closed as refused")}>Refuse, with reasons</button></div>
          </article>
        )) : <p className="need-empty">No open requests.</p>}
      </section>

      {props.takedowns.length > 0 && (
        <section className="panel">
          <h2 className="eyebrow">Takedown requests to decide</h2>
          {props.takedowns.map((r) => (
            <article key={r.id} className="notice">
              <b>{r.authority}</b>{r.reference ? ` · ${r.reference}` : ""} <span className="muted">· received {r.receivedAt}</span><p>{r.target}</p>
              <input type="text" aria-label="Reason for the decision" placeholder="Reason for the decision (published as a count)" value={t(r.id)} onChange={(e) => put(r.id, e.target.value)} style={{ width: "100%" }} />
              <div className="row" style={{ gap: 6, marginTop: 6 }}>{(["complied", "partly", "refused"] as const).map((s) => <button key={s} className={`btn sm ${s === "refused" ? "" : s === "complied" ? "primary" : ""}`} disabled={pending} onClick={() => run(() => A.decideTakedownAction(r.id, s, t(r.id)), "Decided")}>{s === "complied" ? "Comply" : s === "partly" ? "Comply in part" : "Refuse"}</button>)}</div>
            </article>
          ))}
        </section>
      )}

      <section className="panel">
        <h2 className="eyebrow">Maintenance mode</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>Shows a banner on every page and pauses new proposals, replies, support and votes. Reading carries on.</p>
        <input type="text" aria-label="Banner message" value={maint} onChange={(e) => setMaint(e.target.value)} placeholder="Message on the banner" style={{ width: "100%" }} />
        <div className="row" style={{ gap: 6, marginTop: 8 }}>
          {props.maintenance.on
            ? <button className="btn sm primary" disabled={pending} onClick={() => run(() => A.setMaintenanceAction(false, maint), "Maintenance mode off")}>Turn off</button>
            : <button className="btn sm" disabled={pending} onClick={() => run(() => A.setMaintenanceAction(true, maint), "Maintenance mode on")}>Turn on</button>}
          <span className={props.maintenance.on ? "warn-t" : "muted"} style={{ fontSize: 12.5 }}>{props.maintenance.on ? "On now" : "Off"}</span>
        </div>
      </section>

      <section className="panel">
        <h2 className="eyebrow">Moderation rules · edition {props.rules.version}</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>Publishing makes a new edition. Earlier editions stay on the public rules page.</p>
        <DocEditor title="Moderation rules" value={rules} onChange={setRules} rows={12} />
        <div className="row" style={{ gap: 6, marginTop: 8 }}><input type="text" aria-label="What changed" placeholder="What changed in this edition" value={t("rnote")} onChange={(e) => put("rnote", e.target.value)} style={{ flex: 1 }} /><button className="btn sm primary" disabled={pending} onClick={() => run(() => A.publishRulesAction(rules, t("rnote")), "New edition published")}>Publish edition {props.rules.version + 1}</button></div>
      </section>

      <section className="panel">
        <h2 className="eyebrow">Operations log</h2>
        <p className="panel-sub" style={{ marginTop: -4 }}>Backup checks, restore drills and incidents, so the next administrator knows what was tested and what went wrong.</p>
        <div className="field cd-grid">
          <div><label htmlFor="op-k">Kind</label><select id="op-k" value={op.kind} onChange={(e) => setOp({ ...op, kind: e.target.value })}>{Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label htmlFor="op-d">Date</label><input id="op-d" type="date" value={op.at} onChange={(e) => setOp({ ...op, at: e.target.value })} /></div>
          <div className="wide"><label htmlFor="op-t">Title</label><input id="op-t" type="text" value={op.title} onChange={(e) => setOp({ ...op, title: e.target.value })} placeholder="e.g. Restored last night’s backup to a test database" /></div>
          <div className="wide"><label htmlFor="op-b">What happened</label><textarea id="op-b" rows={3} value={op.body} onChange={(e) => setOp({ ...op, body: e.target.value })} /></div>
        </div>
        <button className="btn sm" style={{ marginTop: 8 }} disabled={pending} onClick={() => run(() => A.recordOpsAction(op), "Recorded", () => setOp({ ...op, title: "", body: "" }))}>Record</button>
        {props.ops.length > 0 && <div className="kv" style={{ marginTop: 12 }}>{props.ops.map((o) => <div key={o.id}><span>{o.title}<span className="sub">{o.body}</span></span><b className={o.kind === "incident" ? "bad-t" : ""} style={{ fontWeight: 500 }}>{OPS[o.kind]} · {o.at}</b></div>)}</div>}
      </section>
    </div>
  );
}

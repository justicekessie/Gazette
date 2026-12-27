"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { DocEditor } from "@/components/DocEditor";
import { agreeStatementAction, issueWhipAction, publishStatementAction, saveStatementAction } from "@/app/desk-actions";
import type { BusinessPlan, CaucusDrafts } from "@/lib/services/house";
import { businessStatement } from "@/lib/business-statement";
import { cap } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { useToast } from "@/components/Toaster";

type Shared = { body: string; status: string; agreedBy: string[]; publishedAt: string | null } | null;
type Whip = { id: string; weekOf: string; text: string; by: string; at: string };

export function BusinessPlanner({ plan, caucus, isLeader, shared, myOffice, canPublish, backbench, whips }: { plan: BusinessPlan; caucus: CaucusDrafts | null; isLeader: boolean; shared: Shared; myOffice: string | null; canPublish: boolean; backbench: boolean; whips: { caucus: string | null; notices: Whip[] } }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>(plan.items.filter((i) => i.eligible).map((i) => i.slug));
  const statement = useMemo(() => businessStatement(plan, picked), [plan, picked]);
  const [body, setBody] = useState(shared?.body ?? statement);
  const [busy, startBusy] = useTransition();
  const [err, setErr] = useState("");
  const [whip, setWhip] = useState("");
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, done?: () => void) => startBusy(async () => { setErr(""); const r = await fn(); if (!r.ok) return setErr(r.error ?? "Something went wrong."); toast(ok); done?.(); router.refresh(); });
  const toggle = (slug: string) => setPicked((p) => (p.includes(slug) ? p.filter((s) => s !== slug) : [...p, slug]));
  const sections = [...new Set(plan.items.map((i) => i.section))];
  const go = (q: Record<string, string>) => router.push(`/business?${new URLSearchParams({ week: plan.weekOf, ...(caucus && !isLeader ? { caucus: caucus.caucus } : {}), ...q })}`);

  return (
    <div className="desk-tool biz">
      <div className="biz-grid">
      <div className="card panel biz-statement" style={{ marginBottom: 16 }}>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}><h2 className="serif" style={{ margin: 0, font: "400 22px/1.2 var(--serif)" }}>Business statement <span className="faint" style={{ font: "400 12px var(--sans)" }}>{shared ? { draft: "Draft", agreed: "Agreed by both Leaders", published: "Published" }[shared.status] : "Not started"} · week beginning {fmtDate(plan.weekOf)}</span></h2><span className="spacer" />
          <button className="btn sm" onClick={() => navigator.clipboard?.writeText(body).then(() => toast("Copied"), () => toast("Copy failed", "info"))}>Copy text</button></div>
        <p className="faint" style={{ fontSize: 12.5 }}>One shared draft for the Business Committee. Start from the bills ticked under Order Paper candidates; any edit means both Leaders agree again.</p>
        {backbench && <div className="bb-note"><b>Backbench business this week.</b> This week has the last Wednesday of the month: set aside the monthly slot for backbenchers’ business.</div>}
        {err && <div className="err" role="alert">{err}</div>}
        <DocEditor title="Business statement" value={body} onChange={setBody} readOnly={shared?.status === "published"} rows={18}
          templates={[{ name: "Rebuild from the ticked bills", body: statement + (backbench ? "\n\nBACKBENCH BUSINESS\nWednesday: one hour for business chosen by backbench Members." : "") }]}
          signedOff={shared?.status === "published" ? `Published${shared.publishedAt ? ` on ${new Date(shared.publishedAt).toLocaleDateString("en-GB")}` : ""}` : null} />
        {shared?.status !== "published" && (
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
            <button className="btn sm" disabled={busy} onClick={() => act(() => saveStatementAction(plan.weekOf, body), "Draft saved for the Business Committee")}>Save draft</button>
            {myOffice && <button className="btn sm" disabled={busy || !shared || shared.agreedBy.includes(myOffice)} onClick={() => act(() => agreeStatementAction(plan.weekOf), "Agreed")}>{shared?.agreedBy.includes(myOffice) ? "You have agreed" : "Agree this statement"}</button>}
            {canPublish && <button className="btn sm primary" disabled={busy || shared?.status !== "agreed"} onClick={() => act(() => publishStatementAction(plan.weekOf), "Published. The Clerk builds the Order Papers from it.")}>Publish</button>}
            <span className="muted" style={{ fontSize: 12 }}>{["majority_leader", "minority_leader"].map((o) => `${o === "majority_leader" ? "Majority" : "Minority"} Leader: ${shared?.agreedBy.includes(o) ? "agreed" : "not yet"}`).join(" · ")}</span>
          </div>
        )}
      </div>

      <div className="card panel" style={{ marginBottom: 16 }}>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
          <h2 className="eyebrow" style={{ margin: 0 }}>Order Paper candidates</h2><span className="spacer" />
          <label className="faint" htmlFor="week" style={{ fontSize: 13 }}>Week beginning</label>
          <input id="week" type="date" value={plan.weekOf} onChange={(e) => e.target.value && go({ week: e.target.value })} />
        </div>
        {plan.items.length ? sections.map((s) => (
          <div key={s} style={{ marginTop: 14 }}>
            <div className="section-title">{s}</div>
            {plan.items.filter((i) => i.section === s).map((i) => (
              <div key={i.slug} className="biz-item">
                <input type="checkbox" aria-label={`Include ${i.title}`} checked={picked.includes(i.slug)} onChange={() => toggle(i.slug)} />
                <div>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    <Link href={`/bills/${i.slug}`}><b>{i.title}</b></Link> <Link className="faint" style={{ fontSize: 12 }} href={`/business/brief/${i.slug}`}>Briefing pack</Link>
                    <span className={`pill ${i.eligible ? "green" : "gold"}`}>{i.eligible ? `Ready for ${i.item}` : `${i.item}: not yet`}</span>
                    {i.billType === "private_member" && <span className="pill outline">Private member’s bill</span>}
                  </div>
                  <div className="faint" style={{ fontSize: 12.5 }}>Now at {i.stage}{i.committee && ` · ${i.committee}`}{i.earliest && ` · earliest First Reading ${fmtDate(i.earliest)}`}</div>
                  {i.notes.length > 0 && <ul className="biz-notes">{i.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                </div>
              </div>
            ))}
          </div>
        )) : <div className="empty" style={{ marginTop: 10 }}>No bills are waiting for a House step.</div>}
      </div>

      </div>
      {caucus && (
        <div className="card panel">
          <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
            <h2 className="eyebrow" style={{ margin: 0 }}>{cap(caucus.caucus)} caucus drafts</h2><span className="spacer" />
            {caucus.canSwitch && (
              <select aria-label="Caucus" value={caucus.caucus} onChange={(e) => go({ caucus: e.target.value })}>
                {["majority", "minority", "independent"].map((c) => <option key={c} value={c}>{cap(c)} caucus</option>)}
              </select>
            )}
          </div>
          <p className="faint" style={{ fontSize: 12.5 }}>Private members’ drafts that MPs of this caucus sponsor. A draft’s text belongs to its sponsors: unless it is public or you are part of it, you see only that it exists and its stage.</p>
          {caucus.rows.length ? (
            <table className="t"><thead><tr><th>Draft</th><th>Sponsors</th><th>Stage</th></tr></thead>
              <tbody>{caucus.rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.title ? (r.slug ? <Link href={`/bills/${r.slug}`}>{r.title}</Link> : r.workspace ? <Link href={`/drafts/${r.workspace}`}>{r.title}</Link> : r.title) : <span className="faint">Private draft</span>}
                    {r.visibility === "public" && <span className="pill violet" style={{ marginLeft: 6 }}>Public</span>}</td>
                  <td>{r.sponsors ? r.sponsors.join(", ") : <span className="faint">Not shown</span>}</td>
                  <td>{r.stage}</td>
                </tr>
              ))}</tbody></table>
          ) : <div className="empty">No drafts sponsored by this caucus.</div>}
        </div>
      )}
      {whips.caucus && (
        <div className="card panel" style={{ marginTop: 16 }}>
          <h2 className="eyebrow" style={{ margin: 0 }}>{whips.caucus[0].toUpperCase() + whips.caucus.slice(1)} caucus whip notices</h2>
          <p className="faint" style={{ fontSize: 12.5 }}>Seen only by this caucus’s verified MPs and its leader. Never published.</p>
          {isLeader && (
            <div className="row" style={{ gap: 6, alignItems: "flex-start", marginBottom: 10 }}>
              <textarea aria-label="Whip notice" rows={2} value={whip} onChange={(e) => setWhip(e.target.value)} placeholder="e.g. Three-line whip: all Members to be present for the division on the Road Traffic (Amendment) Bill, Wednesday." style={{ flex: 1 }} />
              <button className="btn sm primary" disabled={busy} onClick={() => act(() => issueWhipAction({ weekOf: plan.weekOf, text: whip }), "Whip notice issued to the caucus", () => setWhip(""))}>Issue</button>
            </div>
          )}
          {whips.notices.length ? <div className="kv">{whips.notices.map((w) => <div key={w.id}><span>{w.text}</span><b className="muted" style={{ fontWeight: 400 }}>{w.weekOf}</b></div>)}</div> : <p className="faint" style={{ fontSize: 12.5 }}>No whip notices yet.</p>}
        </div>
      )}
    </div>
  );
}

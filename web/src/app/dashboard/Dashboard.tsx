"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { dashboard } from "@/lib/queries";
import { STAGES } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { appoint, revoke } from "@/app/actions";
import { groupingNote } from "@/lib/themes/note";
import { useToast } from "@/components/Toaster";

type Data = Awaited<ReturnType<typeof dashboard>>;

export function Dashboard({ data, canAppoint }: { data: Data; canAppoint: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [billId, setBillId] = useState(data.bills.find((b) => data.themes.some((t) => t.billId === b.id))?.id ?? data.bills[0]?.id);
  const [allRegions, setAllRegions] = useState(false);
  const [grown, setGrown] = useState(false);
  const [form, setForm] = useState({ userId: data.candidates[0]?.id ?? "", bill: data.bills.find((b) => b.stage <= 6)?.slug ?? "", days: 60 });
  const [pending, start] = useTransition();
  useEffect(() => { const t = requestAnimationFrame(() => setGrown(true)); return () => cancelAnimationFrame(t); }, []);

  const themes = data.themes.filter((t) => t.billId === billId);
  const maxT = Math.max(1, ...themes.map((t) => t.count));
  const maxR = Math.max(1, ...data.regions.map((r) => r.n));
  const bill = data.bills.find((b) => b.id === billId);

  return (
    <div className="dash">
      <div className="row dash-head">
        <div><div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>OFFICE OF THE SPEAKER · LEADERSHIP VIEW</div><h1 style={{ fontSize: 21, margin: 0, letterSpacing: "-.015em" }}>Public participation at a glance</h1></div>
        <span className="spacer" />
      </div>
      <nav className="dash-jump" aria-label="Dashboard sections">
        {[["kpis", "Overview"], ["pipeline", "Pipeline"], ["themes", "Citizens say"], ["regions", "Regions"], ["appointments", "Drafters"]].map(([k, l]) => (
          <button key={k} onClick={() => document.getElementById(`sec-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{l}</button>
        ))}
      </nav>
      <div className="kpis" id="sec-kpis">
        {[["Verified participants", fmtNum(data.kpis.citizens), "Verified citizens on the platform"], ["Citizen proposals", fmtNum(data.kpis.proposals), "Across all bills"], ["Proposals answered", `${data.kpis.answeredPct}%`, "Target: 90% before Consideration"], ["Change requests", `${data.kpis.openCRs} open`, `${data.kpis.merged} merged`]].map(([l, v, d]) => (
          <div key={l} className="card kpi"><div className="muted" style={{ fontSize: 12.5, fontWeight: 500 }}>{l}</div><div className="v">{v}</div><div className="d">{d}</div></div>
        ))}
      </div>
      <div className="card panel" id="sec-pipeline" style={{ marginBottom: 16 }}>
        <h3>Legislative pipeline <span className="pipe-hint">Swipe ›</span></h3><div className="muted" style={{ fontSize: 13 }}>Bills on the platform by stage</div>
        <div className="pipeline">{STAGES.map((s, i) => { const bs = data.bills.filter((b) => b.stage === i); return (
          <div key={s} className={`pipe ${bs.length ? "" : "pipe-empty"}`} style={bs.length ? { background: "var(--brand-soft)" } : undefined}>
            <div className="pn">{bs.length}</div><div className="pl">{s}</div>{bs.map((b) => <div key={b.id} className="pb">{b.title.replace(/ Bill, \d{4}$/, "")}</div>)}
          </div>); })}</div>
      </div>
      <div className="dash-grid">
        <div className="card panel" id="sec-themes">
          <div className="row panel-head"><div><h3>What citizens are saying</h3><div className="muted" style={{ fontSize: 13 }}>Main concerns in proposals, replies and vote reasons, by people{groupingNote(themes) ? ` · ${groupingNote(themes)}` : ""}. Themes under 10 people are not shown.</div></div><span className="spacer" />
            <select className="select" value={billId} onChange={(e) => setBillId(e.target.value)} aria-label="Bill">{data.bills.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select></div>
          <div className="bars">{themes.length ? themes.map((t) => (
            <div key={`${t.clauseNum}-${t.label}`} className="bar-row"><span>{t.label}{t.clauseNum != null && <span className="faint" style={{ fontSize: 11.5 }}> · clause {t.clauseNum}</span>}</span><div className="track"><div className="fill" style={{ width: grown ? `${(t.count / maxT) * 100}%` : 0 }} /></div><span className="val">{fmtNum(t.count)}</span></div>
          )) : <div className="empty">No themes yet for this bill.</div>}</div>
          {themes.length > 0 && bill && (
            <div className="ai-box" style={{ marginTop: 20 }}><span className="ai-mark">Briefing — {bill.title}</span>
              <ul className="brief" style={{ paddingLeft: 18, margin: "10px 0 4px" }}>
                <li><b>Strongest signal:</b> {themes[0].label.toLowerCase()} ({fmtNum(themes[0].count)} people).</li>
                {themes[1] && <li><b>Second:</b> {themes[1].label.toLowerCase()} ({fmtNum(themes[1].count)}).</li>}
                <li><b>Open change requests:</b> {data.kpis.openCRs} across all bills awaiting a committee decision.</li>
                <li><b>Responsiveness:</b> {data.kpis.answeredPct}% of proposals have a recorded response.</li>
              </ul>
              <div className="faint" style={{ fontSize: 11.5 }}>Built from live platform data.</div></div>
          )}
        </div>
        <div className={`card panel ${allRegions ? "regions-all" : ""}`} id="sec-regions"><h3>Participation by region</h3><div className="muted" style={{ fontSize: 13 }}>Verified people who proposed, supported or voted on clauses, all bills</div>
          <div className="bars">{data.regions.map((r, i) => (
            <div key={r.region} className={`bar-row region-row ${i >= 6 ? "more" : ""}`}><span>{r.region}</span><div className="track"><div className="fill" style={{ width: grown ? `${(r.n / maxR) * 100}%` : 0, background: "#3c8f6c" }} /></div><span className="val">{fmtNum(r.n)}</span></div>
          ))}</div>
          <button className="btn reg-more" onClick={() => setAllRegions(!allRegions)}>{allRegions ? "Show top 6 regions" : "Show all 16 regions"}</button>
        </div>
      </div>
      <div className="card panel" id="sec-appointments" style={{ marginTop: 16 }}>
        <h3>Appointed drafters</h3><div className="muted" style={{ fontSize: 13 }}>Drafting rights are granted per bill and expire automatically.</div>
        {data.appointments.length ? (
          <table className="t" style={{ marginTop: 10 }}><thead><tr><th>Person</th><th>Bill</th><th>Expires</th>{canAppoint && <th />}</tr></thead>
            <tbody>{data.appointments.map((a) => (
              <tr key={a.id}><td><b>{a.name}</b><div className="faint" style={{ fontSize: 12 }}>{a.title}</div></td><td>{a.bill}</td><td>{fmtDate(a.expiresAt)}</td>
                {canAppoint && <td style={{ textAlign: "right" }}><button className="btn sm" disabled={pending} onClick={() => start(async () => { const r = await revoke(a.id); if (!r.ok) return toast(r.error, "info"); toast("Appointment revoked"); router.refresh(); })}>Revoke</button></td>}</tr>
            ))}</tbody></table>
        ) : <div className="empty" style={{ marginTop: 10 }}>No active appointments.</div>}
        {canAppoint && data.candidates.length > 0 && (
          <form className="appoint-form" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await appoint(form.userId, form.bill, form.days); if (!r.ok) return toast(r.error, "info"); toast("Drafter appointed"); router.refresh(); }); }}>
            <div><label htmlFor="ap-user">Person</label><select id="ap-user" value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>{data.candidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
            <div><label htmlFor="ap-bill">Bill</label><select id="ap-bill" value={form.bill} onChange={(e) => setForm({ ...form, bill: e.target.value })}>{data.bills.filter((b) => b.stage <= 6).map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select></div>
            <div><label htmlFor="ap-days">Days</label><input id="ap-days" type="number" min={1} max={180} value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })} /></div>
            <button className="btn primary" disabled={pending}>Appoint</button>
          </form>
        )}
      </div>
    </div>
  );
}

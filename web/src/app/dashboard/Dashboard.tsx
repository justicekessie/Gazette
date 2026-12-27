"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { dashboard } from "@/lib/queries";
import { STAGES } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { appoint, revoke } from "@/app/actions";
import { groupingNote } from "@/lib/themes/note";
import { useToast } from "@/components/Toaster";
import Link from "next/link";
import { RegionTiles } from "@/components/viz";

type Data = Awaited<ReturnType<typeof dashboard>>;

export function Dashboard({ data, canAppoint }: { data: Data; canAppoint: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [billId, setBillId] = useState(data.bills.find((b) => data.themes.some((t) => t.billId === b.id))?.id ?? data.bills[0]?.id);
  const [grown, setGrown] = useState(false);
  const [form, setForm] = useState({ userId: data.candidates[0]?.id ?? "", bill: data.bills.find((b) => b.stage <= 6)?.slug ?? "", days: 60 });
  const [pending, start] = useTransition();
  useEffect(() => { const t = requestAnimationFrame(() => setGrown(true)); return () => cancelAnimationFrame(t); }, []);

  const themes = data.themes.filter((t) => t.billId === billId);
  const maxT = Math.max(1, ...themes.map((t) => t.count));
  const bill = data.bills.find((b) => b.id === billId);

  const lowest = [...data.regions].sort((a, b) => a.n - b.n).slice(0, 3);
  const PASSED = STAGES.indexOf("Passed");
  return (
    <div className="desk-tool">
      <section className="panel" id="sec-pipeline" style={{ marginBottom: 16 }}>
        <div className="panel-head"><div><h2 className="eyebrow">Before the House</h2><p className="panel-sub">Every bill on the platform, by stage.</p></div><Link className="btn sm" href="/business">House business →</Link></div>
        <div className="lane-board">{STAGES.map((st, i) => { const bs = data.bills.filter((b) => b.stage === i); return (
          <div key={st} className={`lb-col ${bs.length ? "" : "none"} ${i >= PASSED ? "done" : ""}`}>
            <div className="lb-head"><span>{st}</span><b>{bs.length}</b></div>
            {bs.map((b) => <Link key={b.id} href={`/bills/${b.slug}`} className="lb-bill">{b.title.replace(/ Bill, \d{4}$/, "")}</Link>)}
          </div>); })}</div>
      </section>
      <div className="dash-grid2">
        <section className="panel" id="sec-themes">
          <div className="panel-head"><div><h2 className="eyebrow">What citizens are saying</h2><p className="panel-sub">Main concerns in proposals, replies and vote reasons, counted by people{groupingNote(themes) ? ` · ${groupingNote(themes)}` : ""}. Themes under 10 people are not shown.</p></div>
            <select className="select" value={billId} onChange={(e) => setBillId(e.target.value)} aria-label="Bill">{data.bills.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select></div>
          <div className="themes">{themes.length ? themes.map((t) => (
            <div key={`${t.clauseNum}-${t.label}`} className="theme-row"><span>{t.label}{t.clauseNum != null && <em> · clause {t.clauseNum}</em>}</span><b>{fmtNum(t.count)}</b><i><u style={{ width: grown ? `${(t.count / maxT) * 100}%` : 0 }} /></i></div>
          )) : <div className="need-empty">No themes yet for this bill.</div>}</div>
          {themes.length > 0 && bill && (
            <div className="brief-box"><div className="eyebrow">Briefing · {bill.title}</div>
              <ul>
                <li><b>Strongest signal:</b> {themes[0].label.toLowerCase()} ({fmtNum(themes[0].count)} people).</li>
                {themes[1] && <li><b>Second:</b> {themes[1].label.toLowerCase()} ({fmtNum(themes[1].count)}).</li>}
                <li><b>Open change requests:</b> {data.kpis.openCRs} across all bills awaiting a committee decision.</li>
                <li><b>Responsiveness:</b> {data.kpis.answeredPct}% of proposals have a recorded response.</li>
              </ul>
              <p className="panel-sub">Built from live platform data.</p></div>
          )}
        </section>
        <section className="panel" id="sec-regions">
          <div className="panel-head"><div><h2 className="eyebrow">Who is taking part</h2><p className="panel-sub">Verified people who proposed, supported or voted on clauses, by region. North at the top.</p></div></div>
          <RegionTiles values={Object.fromEntries(data.regions.map((r) => [r.region, r.n]))} unit=" people" />
          <div className="fp-legend" style={{ marginTop: 10 }}><span><i style={{ background: "#EEF4F0" }} />Fewer</span><span><i style={{ background: "#8FC1A2" }} /></span><span><i style={{ background: "#0B6B43" }} />More</span></div>
          {lowest.length > 0 && <p className="panel-sub" style={{ marginTop: 10 }}>Fewest taking part: {lowest.map((r) => `${r.region} (${fmtNum(r.n)})`).join(", ")}. Consider radio, SMS and USSD outreach there.</p>}
        </section>
      </div>
      <section className="panel" id="sec-appointments" style={{ marginTop: 16 }}>
        <div className="panel-head"><div><h2 className="eyebrow">Appointed drafters</h2><p className="panel-sub">Drafting rights are granted per bill and expire automatically.</p></div></div>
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
      </section>
    </div>
  );
}

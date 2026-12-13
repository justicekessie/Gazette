"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { BusinessPlan, CaucusDrafts } from "@/lib/services/house";
import { businessStatement } from "@/lib/business-statement";
import { cap } from "@/lib/domain";
import { fmtDate } from "@/lib/text";
import { useToast } from "@/components/Toaster";

export function BusinessPlanner({ plan, caucus, isLeader }: { plan: BusinessPlan; caucus: CaucusDrafts | null; isLeader: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>(plan.items.filter((i) => i.eligible).map((i) => i.slug));
  const statement = useMemo(() => businessStatement(plan, picked), [plan, picked]);
  const toggle = (slug: string) => setPicked((p) => (p.includes(slug) ? p.filter((s) => s !== slug) : [...p, slug]));
  const sections = [...new Set(plan.items.map((i) => i.section))];
  const go = (q: Record<string, string>) => router.push(`/business?${new URLSearchParams({ week: plan.weekOf, ...(caucus && !isLeader ? { caucus: caucus.caucus } : {}), ...q })}`);

  return (
    <div className="page">
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>HOUSE LEADERSHIP</div>
      <h1 style={{ marginTop: 2 }}>House business</h1>
      <p className="muted" style={{ maxWidth: 760 }}>Bills the procedure allows on the Order Paper, from the public record, and a draft business statement to start from. The Business Committee settles the real Order Paper; nothing here schedules anything.</p>

      <div className="card panel" style={{ marginBottom: 16 }}>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
          <h3 style={{ margin: 0 }}>Order Paper candidates</h3><span className="spacer" />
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
                    <Link href={`/bills/${i.slug}`}><b>{i.title}</b></Link>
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

      <div className="card panel" style={{ marginBottom: 16 }}>
        <div className="row"><h3 style={{ margin: 0 }}>Draft business statement</h3><span className="spacer" />
          <button className="btn sm" onClick={() => navigator.clipboard?.writeText(statement).then(() => toast("Copied"), () => toast("Copy failed", "info"))}>Copy text</button></div>
        <p className="faint" style={{ fontSize: 12.5 }}>Built from the bills ticked above. Edit it in your own document before it is presented.</p>
        <pre className="statement" aria-label="Draft business statement">{statement}</pre>
      </div>

      {caucus && (
        <div className="card panel">
          <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
            <h3 style={{ margin: 0 }}>{cap(caucus.caucus)} caucus drafts</h3><span className="spacer" />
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
    </div>
  );
}

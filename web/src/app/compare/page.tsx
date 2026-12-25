import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { records } from "@/lib/records";
import { STAGES, stageIndex, stagesFor } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { fingerprints } from "@/lib/fingerprint";
import { alignVersions, collapseSame, countMarks, periodParts, relatedLaw, type Row, type SnapClause } from "@/lib/compare";
import { Diff } from "@/components/Diff";
import { Fingerprint, FingerprintLegend, StageRail } from "@/components/viz";
import { AutoSelect } from "./AutoSelect";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare bills, versions and existing law" };

type Mode = "versions" | "law" | "bills";
type SP = { bill?: string; mode?: string; from?: string; to?: string; other?: string };

export default async function Compare({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const mode: Mode = sp.mode === "law" || sp.mode === "bills" ? sp.mode : "versions";
  const bills = await db.bill.findMany({ where: { visibility: "public" }, orderBy: { gazettedAt: "desc" }, select: { id: true, slug: true, title: true, track: true } });
  const bill = bills.find((b) => b.slug === sp.bill) ?? bills[0];
  if (!bill) return <div className="page"><h1>Compare</h1><p className="muted">There are no public bills to compare yet.</p></div>;
  const tab = (m: Mode, label: string) => <Link className={`chip ${mode === m ? "on" : ""}`} aria-current={mode === m ? "page" : undefined} href={`/compare?bill=${bill.slug}&mode=${m}`}>{label}</Link>;
  return (
    <div className="cmp">
      <div className="kicker">Compare</div>
      <form className="cmp-title" method="get">
        <input type="hidden" name="mode" value={mode} />
        <h1>
          <label className="sr" htmlFor="cmp-bill">Bill</label>
          <AutoSelect id="cmp-bill" name="bill" defaultValue={bill.slug} className="title-select">{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</AutoSelect>
        </h1>
        <noscript><button className="btn sm">Show</button></noscript>
      </form>
      <p className="cmp-dek">{mode === "versions" ? "What has changed, and what would change if the open change requests were adopted." : mode === "law" ? "How this bill sits beside the existing law it touches." : "Two bills side by side."}</p>
      <nav className="cmp-tabs" aria-label="What to compare">{tab("versions", "Version with version")}{tab("law", "Bill with existing law")}{tab("bills", "Bill with another bill")}</nav>
      {mode === "versions" && <Versions billId={bill.id} slug={bill.slug} sp={sp} />}
      {mode === "law" && <Law billId={bill.id} slug={bill.slug} />}
      {mode === "bills" && <Bills a={bill} bills={bills} other={sp.other} />}
    </div>
  );
}

async function Versions({ billId, slug, sp }: { billId: string; slug: string; sp: SP }) {
  const [versions, clauses, open] = await Promise.all([
    db.billVersion.findMany({ where: { billId }, orderBy: { createdAt: "asc" } }),
    db.clause.findMany({ where: { billId }, orderBy: { order: "asc" }, select: { key: true, num: true, heading: true, text: true } }),
    db.changeRequest.findMany({ where: { billId, status: "open" }, orderBy: { createdAt: "asc" }, include: { clause: { select: { key: true } }, links: { include: { proposal: { select: { supportCount: true } } } } } }),
  ]);
  const snap = (s: string): SnapClause[] => { try { return JSON.parse(s); } catch { return []; } };
  const options = [
    ...versions.map((v) => ({ id: v.number, label: `v${v.number} · ${v.source === "gazette" ? "as gazetted" : v.source.startsWith("CR-") ? `after ${v.source}` : v.source} · ${fmtDate(v.createdAt)}`, clauses: snap(v.snapshot) })),
    ...(open.length ? [{ id: "proposed", label: `With the ${open.length} open change request${open.length === 1 ? "" : "s"} adopted`, clauses: applyRequests(clauses, open) }] : []),
  ];
  if (options.length < 2) return <p className="cmp-empty">This bill has one version and no open change requests, so there is nothing to compare yet. When the committee proposes or adopts a change, it will appear here.</p>;
  const from = options.find((o) => o.id === sp.from) ?? options[0];
  const to = options.find((o) => o.id === sp.to && o.id !== from.id) ?? options[options.length - 1];
  const rows = alignVersions(from.clauses, to.clauses);
  const counts = countMarks(rows);
  // Why each clause changed: the change request behind it, and any competing requests.
  const byKey = new Map<string, typeof open>();
  for (const cr of open) byKey.set(cr.clause.key, [...(byKey.get(cr.clause.key) ?? []), cr]);
  const merged = new Map(versions.filter((v) => v.clauseKey && v.source.startsWith("CR-")).map((v) => [v.clauseKey!, v.source]));
  const decided = await db.changeRequest.findMany({ where: { code: { in: [...merged.values()] } }, select: { code: true, title: true } });
  const why = (r: Row) => {
    if (r.mark === "same") return null;
    const crs = to.id === "proposed" ? byKey.get(r.key) ?? [] : [];
    if (crs.length) return (
      <>
        {crs.map((cr) => <div key={cr.code}><b>{cr.code}</b> {cr.title}<span className="sub">{fmtNum(cr.links.reduce((n, l) => n + l.proposal.supportCount, 0))} supporters of linked proposals</span></div>)}
        {crs.length > 1 && <div className="bad-t" style={{ fontSize: 11.5, marginTop: 4 }}>{crs.map((c) => c.code).join(" and ")} both change this clause. Only one can be adopted.</div>}
      </>
    );
    const code = merged.get(r.key);
    return code ? <div><b>{code}</b> {decided.find((d) => d.code === code)?.title}<span className="sub">Adopted by the committee</span></div> : <span className="muted">—</span>;
  };
  const sym: Record<Row["mark"], string> = { same: "=", changed: "Δ", added: "+", removed: "−" };
  return (
    <>
      <form method="get" className="cmp-pick panel">
        <input type="hidden" name="bill" value={slug} /><input type="hidden" name="mode" value="versions" />
        <label>From<AutoSelect name="from" defaultValue={from.id}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</AutoSelect></label>
        <span className="cmp-arrow" aria-hidden>→</span>
        <label>To<AutoSelect name="to" defaultValue={to.id}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</AutoSelect></label>
        <noscript><button className="btn sm">Compare</button></noscript>
        <dl className="figures">
          <div><dt>clauses changed</dt><dd>{counts.changed}</dd></div>
          <div><dt>added</dt><dd>{counts.added}</dd></div>
          <div><dt>removed</dt><dd>{counts.removed}</dd></div>
        </dl>
        <div className="changemap" role="img" aria-label={`Change map: ${counts.changed} changed, ${counts.added} added, ${counts.removed} removed of ${rows.length} clauses`}>
          {rows.map((r) => <span key={r.key} className={r.mark} title={`Clause ${r.num}: ${r.mark}`}><i /><b>{sym[r.mark]}</b><i /><small>s.{r.num}</small></span>)}
        </div>
      </form>
      <div className="t-wrap panel" style={{ padding: 0 }}>
        <table className="dt cmp-table">
          <thead><tr><th style={{ width: "11%" }}>Clause</th><th style={{ width: "33%" }}>{from.label.split(" · ")[0]}</th><th style={{ width: "33%" }}>{to.id === "proposed" ? "If adopted" : to.label.split(" · ")[0]}</th><th>Why it changed</th></tr></thead>
          <tbody>
            {collapseSame(rows).map((r) => "same" in r ? (
              <tr key={r.same[0].key} className="same-row"><td><b>{r.same.length > 1 ? `${r.same[0].num}–${r.same[r.same.length - 1].num}` : r.same[0].num}</b><span className="sub">Unchanged</span></td><td className="muted" colSpan={2}>{r.same.map((c) => c.heading).join(" · ")}</td><td className="muted">—</td></tr>
            ) : (
              <tr key={r.key}>
                <td><b>{r.num}</b><span className="sub">{r.heading}</span></td>
                <td className="serif">{r.from === null ? <span className="muted">Not in this version</span> : r.mark === "removed" ? <del>{r.from}</del> : <Diff from={r.from} to={r.to ?? ""} className="diff only-del" />}</td>
                <td className="serif">{r.to === null ? <span className="bad-t">Removed</span> : r.from === null ? <ins>{r.to}</ins> : <Diff from={r.from} to={r.to} className="diff only-ins" />}</td>
                <td>{why(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="panel-sub"><Link href={`/compare?bill=${slug}&mode=law`}>Compare this bill with existing law →</Link></p>
    </>
  );
}

/** The current text with each open change request applied (the first one wins where two compete). */
function applyRequests(clauses: SnapClause[], open: { newText: string; clause: { key: string } }[]): SnapClause[] {
  const next = new Map<string, string>();
  for (const cr of open) if (!next.has(cr.clause.key)) next.set(cr.clause.key, cr.newText);
  return clauses.map((c) => ({ ...c, text: next.get(c.key) ?? c.text }));
}

async function Law({ billId, slug }: { billId: string; slug: string }) {
  const clauses = await db.clause.findMany({ where: { billId }, orderBy: { order: "asc" }, select: { key: true, num: true, heading: true, text: true } });
  const reviewed = (await records()).acts;
  const refs = reviewed.length ? reviewed.map((r) => ({ ...r, isSample: false })) : await db.referenceDoc.findMany({ where: process.env.NODE_ENV === "production" && process.env.DEMO_MODE !== "true" ? { isSample: false } : {} });
  const matches = relatedLaw(clauses, refs, 0.12);
  const differing = matches.filter((m) => m.differs).length;
  const Hl = ({ text }: { text: string }) => <>{periodParts(text).map((p, i) => p.period ? <mark key={i} className="period">{p.text}</mark> : <span key={i}>{p.text}</span>)}</>;
  return (
    <>
      <div className="np-head" style={{ marginTop: 8 }}><h2>Bill with existing law</h2><span>{matches.length} of {clauses.length} clauses overlap with an Act in the reference library{differing ? ` · ${differing} set${differing === 1 ? "s" : ""} a different time limit` : ""}</span></div>
      {!refs.length && <p className="cmp-empty">The reference library is empty, so there is no existing law to compare with.</p>}
      {refs.length > 0 && !matches.length && <p className="cmp-empty">No clause in this bill closely matches an Act in the reference library ({refs.map((r) => r.citation).join(", ")}).</p>}
      {matches.map((m) => (
        <article key={m.clause.key} className="law panel">
          <div className="law-side">
            <div className="eyebrow">This bill · clause {m.clause.num} · {m.clause.heading}</div>
            <p className="serif"><Hl text={m.clause.text} /></p>
            <Link className="panel-sub" href={`/bills/${slug}?clause=${m.clause.key}`}>Read the clause →</Link>
          </div>
          <div className="law-side">
            <div className="eyebrow">{m.ref.title} · {m.ref.citation}</div>
            <p className="serif"><Hl text={m.ref.text} /></p>
          </div>
          <div className="law-foot">
            {m.differs
              ? <span className="bad-t">■ Different time limits for similar steps: {m.ours.join(" / ")} days here, {m.theirs.join(" / ")} days in {m.ref.citation}.</span>
              : <span className="ok-t">■ No difference in time limits found.</span>}
            <span className="muted">Matched by shared wording ({Math.round(m.score * 100)}%). {m.ref.isSample ? "Reference text is a sample excerpt: check it against the official Act." : "Reference text from the reviewed records file."}</span>
          </div>
        </article>
      ))}
    </>
  );
}

async function Bills({ a, bills, other }: { a: { id: string; slug: string; title: string; track: string }; bills: { id: string; slug: string; title: string; track: string }[]; other?: string }) {
  const b = bills.find((x) => x.slug === other && x.slug !== a.slug) ?? bills.find((x) => x.slug !== a.slug);
  if (!b) return <p className="cmp-empty">There is only one public bill.</p>;
  const full = await db.bill.findMany({ where: { id: { in: [a.id, b.id] } }, include: { clauses: { orderBy: { order: "asc" }, select: { key: true, num: true, heading: true } }, _count: { select: { proposals: { where: { parentId: null, moderation: "visible" } } } } } });
  const fp = await fingerprints([a.id, b.id]);
  return (
    <>
      <form method="get" className="cmp-pick panel">
        <input type="hidden" name="bill" value={a.slug} /><input type="hidden" name="mode" value="bills" />
        <label>Compare with<AutoSelect name="other" defaultValue={b.slug}>{bills.filter((x) => x.slug !== a.slug).map((x) => <option key={x.slug} value={x.slug}>{x.title}</option>)}</AutoSelect></label>
        <noscript><button className="btn sm">Compare</button></noscript>
      </form>
      <div className="two-bills">
        {[a, b].map((x) => {
          const f = full.find((y) => y.id === x.id)!;
          const stages = stagesFor(f.track).map((s) => s.label);
          return (
            <section key={x.slug} className="panel">
              <div className="kicker">{f.track === "draft" ? "Draft by MPs" : STAGES[stageIndex(f.stage)]}</div>
              <h2 className="serif" style={{ font: "400 22px/1.2 var(--serif)", margin: "0 0 6px" }}><Link href={`/bills/${f.slug}`} style={{ color: "var(--ink)" }}>{f.title}</Link></h2>
              <p className="muted" style={{ fontSize: 12.5 }}>{f.summary}</p>
              <StageRail stages={stages} current={stageIndex(f.stage, f.track)} />
              <div style={{ margin: "18px 0 6px" }}><Fingerprint bars={fp.get(f.id) ?? []} height={60} axis /></div>
              <div className="kv" style={{ marginTop: 10 }}>
                <div><span>Sponsor</span><b>{f.sponsor}</b></div><div><span>Committee</span><b>{f.committee}</b></div>
                <div><span>Clauses</span><b>{f.clauses.length}</b></div><div><span>Proposals</span><b>{f._count.proposals}</b></div><div><span>Version</span><b>v{f.currentVersion}</b></div>
              </div>
              <ol className="clause-list">{f.clauses.map((c) => <li key={c.key}><Link href={`/bills/${f.slug}?clause=${c.key}`}>{c.heading}</Link></li>)}</ol>
            </section>
          );
        })}
      </div>
      <FingerprintLegend />
    </>
  );
}

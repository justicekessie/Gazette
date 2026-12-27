import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { records } from "@/lib/records";
import { stageIndex, stageLabel, stagesFor } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { fingerprints } from "@/lib/fingerprint";
import { alignVersions, collapseSame, countMarks, periodParts, relatedLaw, type Row, type SnapClause } from "@/lib/compare";
import { Diff } from "@/components/Diff";
import { Fingerprint, FingerprintLegend, StageRail } from "@/components/viz";
import { AutoSelect } from "./AutoSelect";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare bills, versions and existing law" };

type Mode = "versions" | "law" | "bills";
type SP = { bill?: string; mode?: string; from?: string; to?: string; other?: string; view?: string };
type BillRef = { id: string; slug: string; title: string; track: string };

export default async function Compare({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const mode: Mode = sp.mode === "law" || sp.mode === "bills" ? sp.mode : "versions";
  const bills = await db.bill.findMany({ where: { visibility: "public" }, orderBy: { gazettedAt: "desc" }, select: { id: true, slug: true, title: true, track: true } });
  const bill = bills.find((b) => b.slug === sp.bill) ?? bills[0];
  if (!bill) return <div className="howto"><h1>Compare</h1><p className="muted">There are no public bills to compare yet.</p></div>;
  const MODES: [Mode, string][] = [["versions", "Version with version"], ["law", "With existing law"], ["bills", "With another bill"]];
  return (
    <div className="cmp2">
      <div className="cmp-bar">
        <form method="get" className="cmp-bar-in">
          <input type="hidden" name="mode" value={mode} />
          <span className="cmp-bar-k">Compare</span>
          <label className="sr" htmlFor="cmp-bill">Bill</label>
          <AutoSelect id="cmp-bill" name="bill" defaultValue={bill.slug} className="cmp-bar-bill">{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</AutoSelect>
          <noscript><button className="btn sm">Show</button></noscript>
          <nav className="cmp-modes" aria-label="What to compare">
            {MODES.map(([m, l]) => <Link key={m} href={`/compare?bill=${bill.slug}&mode=${m}`} className={mode === m ? "on" : ""} aria-current={mode === m ? "page" : undefined}>{l}</Link>)}
          </nav>
        </form>
      </div>
      <div className="cmp-body">
        {mode === "versions" && <Versions bill={bill} sp={sp} />}
        {mode === "law" && <Law bill={bill} />}
        {mode === "bills" && <Bills a={bill} bills={bills} other={sp.other} />}
      </div>
    </div>
  );
}

/** The current text with each open change request applied (the first one wins where two compete). */
function applyRequests(clauses: SnapClause[], open: { newText: string; clause: { key: string } }[]): SnapClause[] {
  const next = new Map<string, string>();
  for (const cr of open) if (!next.has(cr.clause.key)) next.set(cr.clause.key, cr.newText);
  return clauses.map((c) => ({ ...c, text: next.get(c.key) ?? c.text }));
}

async function Versions({ bill, sp }: { bill: BillRef; sp: SP }) {
  const [versions, clauses, open] = await Promise.all([
    db.billVersion.findMany({ where: { billId: bill.id }, orderBy: { createdAt: "asc" } }),
    db.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" }, select: { key: true, num: true, heading: true, text: true } }),
    db.changeRequest.findMany({ where: { billId: bill.id, status: "open" }, orderBy: { createdAt: "asc" }, include: { clause: { select: { key: true } }, links: { include: { proposal: { select: { supportCount: true } } } } } }),
  ]);
  const snap = (s: string): SnapClause[] => { try { return JSON.parse(s); } catch { return []; } };
  const options = [
    ...versions.map((v) => ({ id: v.number, short: `v${v.number}`, label: `v${v.number} · ${v.source === "gazette" ? "as gazetted" : v.source.startsWith("CR-") ? `after ${v.source}` : v.source} · ${fmtDate(v.createdAt)}`, clauses: snap(v.snapshot) })),
    ...(open.length ? [{ id: "proposed", short: "If adopted", label: `With the ${open.length} open change request${open.length === 1 ? "" : "s"} adopted`, clauses: applyRequests(clauses, open) }] : []),
  ];
  if (options.length < 2) return (
    <>
      <h1 className="cmp-h">The {bill.title} has not changed.</h1>
      <p className="cmp-empty">It has one version and no open change requests, so there is nothing to compare yet. When the committee proposes or adopts a change, it will appear here. You can still <Link href={`/compare?bill=${bill.slug}&mode=law`}>compare it with existing law</Link>.</p>
    </>
  );
  const from = options.find((o) => o.id === sp.from) ?? options[0];
  const to = options.find((o) => o.id === sp.to && o.id !== from.id) ?? options[options.length - 1];
  const inline = sp.view === "inline";
  const rows = alignVersions(from.clauses, to.clauses);
  const counts = countMarks(rows);
  const total = counts.changed + counts.added + counts.removed;
  const byKey = new Map<string, typeof open>();
  for (const cr of open) byKey.set(cr.clause.key, [...(byKey.get(cr.clause.key) ?? []), cr]);
  const merged = new Map(versions.filter((v) => v.clauseKey && v.source.startsWith("CR-")).map((v) => [v.clauseKey!, v.source]));
  const decided = await db.changeRequest.findMany({ where: { code: { in: [...merged.values()] } }, select: { code: true, title: true } });
  const q = (extra: Record<string, string>) => `/compare?${new URLSearchParams({ bill: bill.slug, from: from.id, to: to.id, ...(inline ? { view: "inline" } : {}), ...extra })}`;
  const sym: Record<Row["mark"], string> = { same: "=", changed: "Δ", added: "+", removed: "−" };
  const MARK: Record<Row["mark"], string> = { same: "Unchanged", changed: "Changed", added: "Added", removed: "Removed" };

  const why = (r: Row) => {
    const crs = to.id === "proposed" ? byKey.get(r.key) ?? [] : [];
    if (crs.length) return (
      <>
        {crs.map((cr) => (
          <div key={cr.code} className="why-item"><b>{cr.code}</b> {cr.title}<span>{fmtNum(cr.links.reduce((n, l) => n + l.proposal.supportCount, 0))} people support the proposals it answers</span></div>
        ))}
        {crs.length > 1 && <div className="why-clash">{crs.map((c) => c.code).join(" and ")} both change this clause; only one can be adopted. This view shows {crs[0].code}.</div>}
      </>
    );
    const code = merged.get(r.key);
    return code ? <div className="why-item"><b>{code}</b> {decided.find((d) => d.code === code)?.title}<span>Adopted by the committee</span></div> : null;
  };

  return (
    <>
      <h1 className="cmp-h">{total ? <>{counts.changed ? `${counts.changed} of ${rows.length} clauses ${to.id === "proposed" ? "would change" : "changed"}` : "No clause changed"}{counts.added ? `, ${counts.added} added` : ""}{counts.removed ? `, ${counts.removed} removed` : ""}{to.id === "proposed" ? " if the open change requests were adopted." : "."}</> : "The two versions are the same."}</h1>
      <form method="get" className="cmp-sentence">
        <input type="hidden" name="bill" value={bill.slug} /><input type="hidden" name="mode" value="versions" />{inline && <input type="hidden" name="view" value="inline" />}
        <span>From</span>
        <AutoSelect name="from" defaultValue={from.id} aria-label="From version">{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</AutoSelect>
        <span>to</span>
        <AutoSelect name="to" defaultValue={to.id} aria-label="To version">{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</AutoSelect>
        <noscript><button className="btn sm">Compare</button></noscript>
        <span className="spacer" />
        <span className="cmp-view" role="group" aria-label="Layout">
          <Link href={q({ view: "side" }).replace("&view=inline", "")} className={!inline ? "on" : ""} aria-current={!inline ? "true" : undefined}>Side by side</Link>
          <Link href={q({ view: "inline" })} className={inline ? "on" : ""} aria-current={inline ? "true" : undefined}>Track changes</Link>
        </span>
      </form>

      <nav className="cmap" aria-label="Change map">
        {rows.map((r) => (
          <a key={r.key} href={r.mark === "same" ? undefined : `#cl-${r.key}`} className={r.mark} title={`Clause ${r.num}, ${r.heading}: ${MARK[r.mark].toLowerCase()}`} aria-disabled={r.mark === "same" ? true : undefined}>
            <i /><b>{sym[r.mark]}</b><small>{r.num}</small>
          </a>
        ))}
      </nav>
      <div className="cmap-key"><span><i className="changed" />Changed</span><span><i className="added" />Added</span><span><i className="removed" />Removed</span><span><i className="same" />Unchanged</span></div>

      <div className="changes">
        {collapseSame(rows).map((r) => "same" in r ? (
          <details key={r.same[0].key} className="same-run">
            <summary>{r.same.length > 1 ? `Clauses ${r.same[0].num}–${r.same[r.same.length - 1].num}` : `Clause ${r.same[0].num}`} unchanged <span>{r.same.map((c) => c.heading).join(" · ")}</span></summary>
            {r.same.map((c) => <p key={c.key}><b>{c.num}. {c.heading}.</b> {c.to}</p>)}
          </details>
        ) : (
          <article key={r.key} id={`cl-${r.key}`} className={`change ${r.mark}`}>
            <header><span className={`st ${r.mark === "removed" ? "conflict" : "amended"}`}>{MARK[r.mark]}</span><h2>Clause {r.num} · {r.heading}</h2><Link href={`/bills/${bill.slug}?clause=${r.key}`}>In the bill →</Link></header>
            {inline ? (
              <div className="change-one serif">{r.from === null ? <ins>{r.to}</ins> : r.to === null ? <del>{r.from}</del> : <Diff from={r.from} to={r.to} className="diff" />}</div>
            ) : (
              <div className="change-two">
                <div><span className="eyebrow">{from.short}</span><div className="serif">{r.from === null ? <span className="muted">Not in this version</span> : r.mark === "removed" ? <del>{r.from}</del> : <Diff from={r.from} to={r.to ?? ""} className="diff only-del" />}</div></div>
                <div><span className="eyebrow">{to.short}</span><div className="serif">{r.to === null ? <span className="bad-t">Removed</span> : r.from === null ? <ins>{r.to}</ins> : <Diff from={r.from} to={r.to} className="diff only-ins" />}</div></div>
              </div>
            )}
            {why(r) && <footer className="why">{why(r)}</footer>}
          </article>
        ))}
      </div>
    </>
  );
}

async function Law({ bill }: { bill: BillRef }) {
  const clauses = await db.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" }, select: { key: true, num: true, heading: true, text: true } });
  const reviewed = (await records()).acts;
  const refs = reviewed.length ? reviewed.map((r) => ({ ...r, isSample: false })) : await db.referenceDoc.findMany({ where: process.env.NODE_ENV === "production" && process.env.DEMO_MODE !== "true" ? { isSample: false } : {} });
  const matches = relatedLaw(clauses, refs, 0.12);
  const differing = matches.filter((m) => m.differs).length;
  const Hl = ({ text }: { text: string }) => <>{periodParts(text).map((p, i) => p.period ? <mark key={i} className="period">{p.text}</mark> : <span key={i}>{p.text}</span>)}</>;
  return (
    <>
      <h1 className="cmp-h">{!refs.length ? "There is no existing law loaded to compare with." : matches.length ? <>{matches.length} clause{matches.length === 1 ? " overlaps" : "s overlap"} with existing law{differing ? <>; <span className="bad-t">{differing} set{differing === 1 ? "s" : ""} a different time limit</span></> : "; no time limits differ"}.</> : "No clause closely matches existing law."}</h1>
      <p className="cmp-sub">Matched by shared wording against {refs.length ? refs.map((r) => r.citation).join(", ") : "the reference library"}. Time periods are highlighted. {refs.some((r) => r.isSample) && "Reference texts marked as samples must be checked against the official Act."}</p>
      {matches.map((m) => (
        <article key={m.clause.key} className={`lawcard ${m.differs ? "differs" : ""}`}>
          <div className="law-col">
            <span className="eyebrow">This bill · clause {m.clause.num}</span>
            <h2>{m.clause.heading}</h2>
            <p className="serif"><Hl text={m.clause.text} /></p>
            <Link href={`/bills/${bill.slug}?clause=${m.clause.key}`}>Read the clause →</Link>
          </div>
          <div className="law-verdict" aria-label={m.differs ? "Different time limits" : "No difference in time limits"}>
            {m.differs ? <><b>{m.ours.join("/")} days</b><span>here</span><i>≠</i><b>{m.theirs.join("/")} days</b><span>in {m.ref.citation}</span></> : <><i className="ok">=</i><span>No difference in time limits</span></>}
          </div>
          <div className="law-col">
            <span className="eyebrow">{m.ref.citation}{m.ref.isSample ? " · sample excerpt" : ""}</span>
            <h2>{m.ref.title}</h2>
            <p className="serif"><Hl text={m.ref.text} /></p>
            <span className="muted" style={{ fontSize: 12 }}>{Math.round(m.score * 100)}% shared wording</span>
          </div>
        </article>
      ))}
    </>
  );
}

async function Bills({ a, bills, other }: { a: BillRef; bills: BillRef[]; other?: string }) {
  const b = bills.find((x) => x.slug === other && x.slug !== a.slug) ?? bills.find((x) => x.slug !== a.slug);
  if (!b) return <p className="cmp-empty">There is only one public bill.</p>;
  const [full, fp, people] = await Promise.all([
    db.bill.findMany({ where: { id: { in: [a.id, b.id] } }, include: { clauses: { orderBy: { order: "asc" }, select: { key: true, num: true, heading: true } }, _count: { select: { proposals: { where: { parentId: null, moderation: "visible" } }, changeRequests: { where: { status: "open" } } } } } }),
    fingerprints([a.id, b.id]),
    Promise.all([a.id, b.id].map((id) => db.clauseVote.groupBy({ by: ["userId"], where: { billId: id, user: { verifiedAt: { not: null } } } }).then((r) => r.length))),
  ]);
  const [A, B] = [a, b].map((x) => full.find((y) => y.id === x.id)!);
  const now = new Date();
  const left = (x: typeof A) => (x.inputClosesAt && x.inputClosesAt > now ? `${Math.ceil((x.inputClosesAt.getTime() - now.getTime()) / 86_400_000)} days left` : "Closed");
  const rows: [string, (x: typeof A, i: number) => React.ReactNode][] = [
    ["Where it stands", (x) => <><b>{stageLabel(x.stage, x.track)}</b><StageRail stages={stagesFor(x.track).map((s) => s.label)} current={stageIndex(x.stage, x.track)} labels={false} compact /></>],
    ["Kind", (x) => (x.track === "draft" ? "Members’ draft, not yet before Parliament" : x.billType === "private_member" ? "Private member’s bill" : "Government bill")],
    ["Public input", (x) => left(x)],
    ["Clauses at a glance", (x) => <Fingerprint bars={fp.get(x.id) ?? []} height={40} />],
    ["Clauses", (x) => x.clauses.length],
    ["Verified people who voted", (_x, i) => fmtNum(people[i])],
    ["Citizen proposals", (x) => x._count.proposals],
    ["Change requests open", (x) => x._count.changeRequests],
    ["Version", (x) => `v${x.currentVersion}`],
    ["Sponsor", (x) => x.sponsor],
    ["Committee", (x) => x.committee || "—"],
  ];
  return (
    <>
      <h1 className="cmp-h">{A.title} and {B.title}, side by side.</h1>
      <form method="get" className="cmp-sentence">
        <input type="hidden" name="bill" value={a.slug} /><input type="hidden" name="mode" value="bills" />
        <span>Compare with</span>
        <AutoSelect name="other" defaultValue={b.slug} aria-label="The other bill">{bills.filter((x) => x.slug !== a.slug).map((x) => <option key={x.slug} value={x.slug}>{x.title}</option>)}</AutoSelect>
        <noscript><button className="btn sm">Compare</button></noscript>
      </form>
      <div className="t-wrap">
        <table className="vs">
          <thead><tr><th /><th><Link href={`/bills/${A.slug}`}>{A.title}</Link></th><th><Link href={`/bills/${B.slug}`}>{B.title}</Link></th></tr></thead>
          <tbody>
            <tr><th scope="row">What it does</th><td className="serif">{A.summary}</td><td className="serif">{B.summary}</td></tr>
            {rows.map(([label, f]) => <tr key={label}><th scope="row">{label}</th><td>{f(A, 0)}</td><td>{f(B, 1)}</td></tr>)}
            <tr><th scope="row">Clause headings</th>{[A, B].map((x) => <td key={x.id}><ol className="vs-list">{x.clauses.map((c) => <li key={c.key}><Link href={`/bills/${x.slug}?clause=${c.key}`}>{c.heading}</Link></li>)}</ol></td>)}</tr>
          </tbody>
        </table>
      </div>
      <FingerprintLegend />
    </>
  );
}

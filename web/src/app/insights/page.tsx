import Link from "next/link";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { homeBills } from "@/lib/queries";
import { records, publishable } from "@/lib/records";
import { audiences, rankClauses } from "@/lib/guide";
import { HOUSE_STAGES, OUTCOME_LABEL, stageIndex, stageLabel } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { fingerprint } from "@/lib/fingerprint";
import { Fingerprint, Split, StageRail } from "@/components/viz";
import { AutoSelect } from "../compare/AutoSelect";

export const metadata: Metadata = { title: "Parliamentary record" };
export const dynamic = "force-dynamic";

type Src = { source: string; reviewer: string; date: string };
function Evidence({ row }: { row: Src }) {
  return <span className="evidence"><a href={row.source} rel="noreferrer">Source ↗</a> · reviewed by {row.reviewer}, {fmtDate(row.date)}</span>;
}

type Entry = { at: Date; kind: "gazette" | "house" | "version" | "committee" | "publication" | "next"; title: React.ReactNode; detail?: React.ReactNode };
const KIND: Record<Entry["kind"], string> = { gazette: "Gazette", house: "In the House", version: "New version", committee: "Committee decision", publication: "Publication", next: "Coming up" };

export default async function Insights({ searchParams }: { searchParams: Promise<{ bill?: string; member?: string; clause?: string }> }) {
  const [q, bills, data] = await Promise.all([searchParams, homeBills(), records()]);
  const b = bills.find((x) => x.slug === q.bill) ?? bills[0];
  if (!b) return <div className="howto"><h1>Parliamentary record</h1><p className="muted">There are no bills before Parliament yet.</p></div>;

  const [full, fp] = await Promise.all([
    db.bill.findUnique({
      where: { id: b.id },
      include: {
        gazetteNotice: true,
        stageEvents: { orderBy: { occurredAt: "asc" } },
        versions: { orderBy: { createdAt: "asc" }, select: { number: true, source: true, hash: true, createdAt: true, clauseKey: true } },
        decisions: { orderBy: { createdAt: "asc" }, include: { clause: { select: { num: true, heading: true } } } },
        hearings: { orderBy: { receivedAt: "asc" } },
        papersLaid: { orderBy: { laidAt: "asc" } },
      },
    }),
    fingerprint(b.id),
  ]);
  const match = (r: { slug: string; version: string }) => r.slug === b.slug && r.version === b.version;
  const now = new Date();

  // One chronology, from the platform's own record and the reviewed records file.
  const entries: Entry[] = [];
  if (full?.gazetteNotice) entries.push({ at: full.gazetteNotice.publishedAt, kind: "gazette", title: <>Published in the Gazette · {full.gazetteNotice.documentUrl ? <a href={full.gazetteNotice.documentUrl} rel="noreferrer">{full.gazetteNotice.number}</a> : full.gazetteNotice.number}</>, detail: "Version 1.0 is the text as gazetted." });
  for (const e of full?.stageEvents ?? []) if (e.stage !== "gazetted" || !full?.gazetteNotice)
    entries.push({ at: e.occurredAt, kind: "house", title: stageLabel(e.stage), detail: [e.reference, e.note].filter(Boolean).join(" · ") || undefined });
  for (const v of full?.versions ?? []) if (v.number !== "1.0")
    entries.push({ at: v.createdAt, kind: "version", title: <>Version {v.number}{v.source.startsWith("CR-") ? <> · after {v.source}</> : null}</>, detail: <>Fingerprint <code>{v.hash.slice(0, 12)}</code>, chained to the version before.</> });
  for (const d of full?.decisions ?? [])
    entries.push({ at: d.sittingDate ?? d.createdAt, kind: "committee", title: <>{d.targetType === "change_request" ? d.targetRef : "A citizen proposal"} on clause {d.clause.num}, {d.clause.heading}: <b className={d.outcome === "not_adopted" ? "bad-t" : "ok-t"}>{OUTCOME_LABEL[d.outcome] ?? d.outcome}</b></>, detail: d.reason });
  for (const h of full?.hearings ?? [])
    entries.push({ at: h.receivedAt, kind: "committee", title: <>{h.kind === "hearing" ? "Public hearing" : "Memorandum"} from {h.fromName}</>, detail: h.summary });
  for (const p of full?.papersLaid ?? [])
    entries.push({ at: p.laidAt, kind: "house", title: <>Laid before the House: {p.title}</>, detail: `By ${p.laidBy}` });
  for (const p of data.publications.filter(match))
    entries.push({ at: new Date(p.date), kind: "publication", title: <>{p.title} · {p.reference}</>, detail: <Evidence row={p} /> });
  entries.sort((x, y) => x.at.getTime() - y.at.getTime());
  const upcoming: Entry[] = [];
  if (full?.inputClosesAt && full.inputClosesAt > now) upcoming.push({ at: full.inputClosesAt, kind: "next", title: "Public input closes" });
  if (full?.firstReadingAt && full.firstReadingAt > now && stageIndex(full.stage) < stageIndex("first_reading")) upcoming.push({ at: full.firstReadingAt, kind: "next", title: "First reading (date set)" });
  upcoming.sort((x, y) => x.at.getTime() - y.at.getTime());

  // Divisions: reviewed records of how each MP voted.
  const member = typeof q.member === "string" ? q.member.trim() : "";
  const allVotes = data.votes.filter(match);
  const divisions = [...new Set(allVotes.map((v) => v.division))].map((d) => {
    const rows = allVotes.filter((v) => v.division === d);
    const n = (k: string) => rows.filter((r) => r.vote === k).length;
    return { name: d, for: n("For"), against: n("Against"), abstained: n("Abstained"), absent: n("Absent") };
  });
  const votes = allVotes.filter((r) => (r.member + " " + r.constituency).toLowerCase().includes(member.toLowerCase()));

  // Constituency opinion: reviewed, voluntary, groups under ten withheld.
  const clause = b.clauses.find((c) => c.key === q.clause) ?? b.clauses[0];
  const opinions = data.opinions.filter((r) => match(r) && r.key === clause?.key && publishable(r));
  const affects = Object.entries(audiences).slice(1).map(([label, terms]) => ({ label, n: rankClauses(b.clauses, "", terms).length }));

  return (
    <div className="howto record">
      <div className="kicker">Parliamentary record</div>
      <form className="cmp-title" method="get">
        <h1><label className="sr" htmlFor="rec-bill">Bill</label>
          <AutoSelect id="rec-bill" name="bill" defaultValue={b.slug} className="title-select">{bills.map((x) => <option key={x.slug} value={x.slug}>{x.title}</option>)}</AutoSelect>
        </h1>
        <noscript><button className="btn sm">Show</button></noscript>
      </form>
      <p className="dek">Everything recorded about this bill, from its publication in the Gazette to the votes in the House. A missing record does not mean absence or opposition.</p>

      <div className="rec-grid">
        <div>
          <section className="rec-sec">
            <div className="np-head"><h2>Timeline</h2><span>{entries.length} recorded event{entries.length === 1 ? "" : "s"}</span></div>
            <ol className="tl">
              {entries.map((e, i) => (
                <li key={i} className={`tl-${e.kind}`}>
                  <time dateTime={e.at.toISOString()}>{fmtDate(e.at)}</time>
                  <div><span className="tl-kind">{KIND[e.kind]}</span><p className="tl-title">{e.title}</p>{e.detail && <p className="tl-detail">{e.detail}</p>}</div>
                </li>
              ))}
              <li className="tl-today"><time>{fmtDate(now)}</time><div><span className="tl-kind">Today</span><p className="tl-title">Now at {HOUSE_STAGES[b.stage]?.label ?? "—"}</p></div></li>
              {upcoming.map((e, i) => (
                <li key={`u${i}`} className="tl-next"><time>{fmtDate(e.at)}</time><div><span className="tl-kind">{KIND.next}</span><p className="tl-title">{e.title}</p></div></li>
              ))}
            </ol>
            <p className="panel-sub">Every official action is also in the tamper-evident <Link href={`/record?bill=${b.slug}`}>official record</Link>.</p>
          </section>

          <section className="rec-sec">
            <div className="np-head"><h2>How MPs voted</h2><span>Reviewed division records</span></div>
            {divisions.length ? (
              <>
                {divisions.map((d) => {
                  const total = d.for + d.against + d.abstained + d.absent;
                  return (
                    <div key={d.name} className="division">
                      <div className="row"><b className="serif" style={{ fontSize: 16 }}>{d.name}</b><span className="spacer" /><span className="muted">{total} recorded</span></div>
                      <Split parts={[{ n: d.for, tone: "green", label: "For" }, { n: d.against, tone: "red", label: "Against" }, { n: d.abstained, tone: "gold", label: "Abstained" }, { n: d.absent, tone: "grey", label: "Absent" }]} />
                      <div className="said-key"><span><b>{d.for}</b> for</span><span><b>{d.against}</b> against</span><span><b>{d.abstained}</b> abstained</span><span><b>{d.absent}</b> absent</span></div>
                    </div>
                  );
                })}
                <form method="get" className="ask-row" style={{ margin: "16px 0 10px" }}>
                  <input type="hidden" name="bill" value={b.slug} />
                  <input name="member" aria-label="MP or constituency" defaultValue={member} placeholder="Find an MP or constituency" />
                  <button className="btn primary sm">Search</button>
                </form>
                {votes.length ? (
                  <div className="t-wrap"><table className="dt">
                    <thead><tr><th>Member</th><th>Constituency</th><th>Division</th><th>Vote</th><th>Source</th></tr></thead>
                    <tbody>{votes.slice(0, 60).map((r, i) => <tr key={i}><td>{r.member}</td><td>{r.constituency}</td><td>{r.division}</td><td><b className={r.vote === "For" ? "ok-t" : r.vote === "Against" ? "bad-t" : ""}>{r.vote}</b></td><td><Evidence row={r} /></td></tr>)}</tbody>
                  </table></div>
                ) : <p className="muted">No member matches “{member}”.</p>}
              </>
            ) : <p className="rec-empty">No division on this bill has been recorded yet. Votes appear here once the House divides and the record has been reviewed against the official Votes and Proceedings.</p>}
          </section>

          <section className="rec-sec">
            <div className="np-head"><h2>Constituency opinion</h2><span>Voluntary responses, not a poll</span></div>
            <form method="get" className="cmp-pick" style={{ marginBottom: 12 }}>
              <input type="hidden" name="bill" value={b.slug} />
              <label>Clause<AutoSelect name="clause" defaultValue={clause?.key}>{b.clauses.map((c) => <option key={c.key} value={c.key}>{c.num}. {c.heading}</option>)}</AutoSelect></label>
              <noscript><button className="btn sm">Show</button></noscript>
            </form>
            {opinions.length ? (
              <div className="opinion">
                <svg viewBox="0 0 300 400" role="img" aria-label="Map of constituency responses, north up" className="op-map">
                  <text x="12" y="22" fontSize="12">↑ N</text>
                  {opinions.map((r, i) => (
                    <g key={r.constituency} transform={`translate(${24 + (r.lon + 4) * 41} ${373 - (r.lat - 4) * 42})`}>
                      <title>{r.constituency}</title>
                      <circle r="10" fill={r.support > r.oppose ? "#0B6B43" : r.oppose > r.support ? "#B3261E" : "#D9A21B"} />
                      <text textAnchor="middle" fill="white" fontSize="10" y="3">{i + 1}</text>
                    </g>
                  ))}
                </svg>
                <ol className="op-list">
                  {opinions.map((r) => {
                    const t = r.support + r.oppose + r.unsure;
                    return (
                      <li key={r.constituency}>
                        <div className="row"><b>{r.constituency}</b><span className="spacer" /><span className="muted">{fmtNum(t)} responses</span></div>
                        <Split parts={[{ n: r.support, tone: "green", label: "Support" }, { n: r.unsure, tone: "grey", label: "Unsure" }, { n: r.oppose, tone: "red", label: "Oppose" }]} />
                        <Evidence row={r} />
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : <p className="rec-empty">No reviewed constituency figures for clause {clause?.num}. Groups of fewer than ten people are never shown.</p>}
          </section>

          <section className="rec-sec">
            <div className="np-head"><h2>Reference library</h2><span>Acts this bill may touch</span></div>
            {data.acts.length ? data.acts.map((r) => (
              <details key={r.citation} className="act">
                <summary><b>{r.citation}</b> · {r.title}</summary>
                <p>{r.text}</p><Evidence row={r} />
              </details>
            )) : <p className="rec-empty">No reviewed texts are loaded. Sample excerpts used elsewhere for demonstration are not shown here. You can still <Link href={`/compare?bill=${b.slug}&mode=law`}>compare this bill with existing law</Link> using the sample library.</p>}
          </section>
        </div>

        <aside className="rec-side">
          <section className="panel">
            <h2 className="eyebrow">Where it stands</h2>
            <StageRail stages={HOUSE_STAGES.map((s) => s.label)} current={b.stage} labels={false} compact />
            <p className="serif" style={{ font: "400 20px/1.2 var(--serif)", margin: "10px 0 12px" }}>{HOUSE_STAGES[b.stage]?.label}</p>
            <div className="kv">
              <div><span>Sponsor</span><b>{b.sponsor}</b></div>
              <div><span>Committee</span><b>{b.committee}</b></div>
              {full?.gazetteNotice && <div><span>Gazette notice</span><b>{full.gazetteNotice.number}</b></div>}
              <div><span>Current version</span><b>v{b.version}</b></div>
              <div><span>People taking part</span><b>{fmtNum(b.participants)}</b></div>
              <div><span>Committee decisions</span><b>{full?.decisions.length ?? 0}</b></div>
            </div>
          </section>
          <section className="panel">
            <h2 className="eyebrow">The bill at a glance</h2>
            <Fingerprint bars={fp} height={50} axis href={(k) => `/bills/${b.slug}?clause=${k}`} />
            {fp.every((x) => x.n === 0) && <p className="panel-sub">No one has voted or proposed on this bill on Ghazette yet.</p>}
          </section>
          <section className="panel">
            <h2 className="eyebrow">Who it may affect</h2>
            <p className="panel-sub" style={{ marginTop: -4 }}>Clauses whose words match each group. A starting point, not a finding.</p>
            <div className="affects">{affects.map((a) => <Link key={a.label} href={`/bills/${b.slug}/for-me`} className={a.n ? "" : "none"}><span>{a.label}</span><b>{a.n}</b></Link>)}</div>
          </section>
          <div className="rec-links">
            <Link className="btn primary" href={`/bills/${b.slug}`}>Read the bill</Link>
            <Link className="btn" href={`/compare?bill=${b.slug}`}>Compare versions</Link>
            <Link className="btn" href={`/record?bill=${b.slug}`}>Official record</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

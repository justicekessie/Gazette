"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ConsultationDraft, HomeBill } from "@/lib/queries";
import type { FingerprintBar } from "@/lib/fingerprint";
import { STAGES, stageIndex } from "@/lib/domain";
import { fmtDate, fmtNum } from "@/lib/text";
import { Icon } from "@/components/Icon";
import { Fingerprint, FingerprintLegend, Meter, StageRail } from "@/components/viz";

const FILTERS = [["all", "All bills"], ["open", "Open for your say"], ["committee", "In committee"], ["floor", "On the floor"], ["passed", "Passed"]] as const;
type F = (typeof FILTERS)[number][0];
type Bill = HomeBill & { fp: FingerprintBar[] };
type Lead = { top: { text: string; reason: string; type: string; num: number; support: number; cr: string | null } | null; openCRs: number; proposals: number; clauses: number; answeredPct: number } | null;

const PASSED = stageIndex("passed");
const daysLeft = (n: number) => (n === 0 ? "closes today" : `${n} day${n === 1 ? "" : "s"} left`);
const FIRST = stageIndex("first_reading");
function matchesFilter(b: HomeBill, f: F) {
  return f === "all" || (f === "open" && b.stage <= 1) || (f === "committee" && b.stage >= 2 && b.stage <= 4) || (f === "floor" && b.stage >= 5 && b.stage <= 7) || (f === "passed" && b.stage >= 8);
}
const RAIL = ["Gazetted", "Your say", "1st reading", "Committee", "Floor", "Passed"];
const railIndex = (stage: number) => (stage <= 1 ? stage : stage <= 2 ? 2 : stage <= 4 ? 3 : stage <= 7 ? 4 : 5);

export function HomeClient({ bills, stats, drafts = [], leadSlug, lead, today }: {
  bills: Bill[]; stats: { users: number; proposals: number; bills: number; answeredPct: number }; drafts?: ConsultationDraft[];
  leadSlug: string | null; lead: Lead; today: string;
}) {
  const [q, setQ] = useState("");
  const [f, setF] = useState<F>("all");
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement)?.tagName)) { e.preventDefault(); input.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const query = q.trim().toLowerCase();
  const hits = useMemo(() => {
    if (query.length < 2) return [];
    const out: { slug: string; title: string; num: number; key: string; before: string; match: string; after: string }[] = [];
    for (const b of bills) for (const c of b.clauses) {
      const src = `${c.heading} — ${c.text}`, i = src.toLowerCase().indexOf(query);
      if (i >= 0) { const s0 = Math.max(0, i - 40); out.push({ slug: b.slug, title: b.title, num: c.num, key: c.key, before: (s0 > 0 ? "…" : "") + src.slice(s0, i), match: src.slice(i, i + query.length), after: src.slice(i + query.length, i + query.length + 70) + "…" }); }
    }
    return out.slice(0, 6);
  }, [bills, query]);

  const L = bills.find((b) => b.slug === leadSlug) ?? null;
  const open = bills.filter((b) => b.open);
  const before = bills.filter((b) => b.stage >= FIRST && b.stage < PASSED);
  const passed = bills.filter((b) => b.stage >= PASSED);
  const list = bills.filter((b) => matchesFilter(b, f) && (!query || `${b.title} ${b.summary} ${b.tags.join(" ")}`.toLowerCase().includes(query)));
  const date = new Date(today).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="frontpage">
      <div className="np-dateline"><span>{date}</span><span>{fmtNum(stats.users)} registered · {fmtNum(stats.proposals)} proposals · {stats.answeredPct}% answered</span></div>
      <div className="nameplate">
        <div className="np-name">Ghazette</div>
        <p>Every bill before Parliament, clause by clause, open to every citizen</p>
      </div>
      <div className="np-sections">
        <nav aria-label="Sections">
          <a href="#open">Open for your say</a><a href="#house">Before the House</a><a href="#all">All bills</a>
          <Link href="/ideas">Bill ideas</Link><Link href="/insights">Parliamentary record</Link><Link href="/compare">Compare</Link>
          {L && <Link href={`/bills/${L.slug}/for-me`}>What it means for me</Link>}
        </nav>
        <div className="np-search" role="search">
          <Icon name="search" size={15} />
          <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bills and clauses" placeholder="Search bills, clauses, topics"
            onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) router.push(`/bills/${hits[0].slug}?clause=${hits[0].key}`); }} />
          <kbd>/</kbd>
          {hits.length > 0 && (
            <div className="np-hits">
              {hits.map((h) => (
                <Link key={h.slug + h.key} href={`/bills/${h.slug}?clause=${h.key}`}>
                  <b>{h.title} · Clause {h.num}</b><span>{h.before}<mark>{h.match}</mark>{h.after}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {L && (
        <section className="lead" aria-labelledby="lead-title">
          <div className="lead-main">
            <div className="kicker">{L.open ? `Open for your say · ${daysLeft(L.daysLeft)}` : STAGES[L.stage]}</div>
            <h1 id="lead-title"><Link href={`/bills/${L.slug}`}>{L.title}</Link></h1>
            <p className="dek">{L.summary}</p>
            <p className="byline">Sponsor: {L.sponsor} · {L.committee}{L.gazettedAt && <> · Gazetted {fmtDate(L.gazettedAt)}</>}</p>
            <div className="lead-fp">
              <Fingerprint bars={L.fp} height={150} counts axis href={(k) => `/bills/${L.slug}?clause=${k}`} />
              <FingerprintLegend />
            </div>
            <div className="row" style={{ flexWrap: "wrap", marginTop: 16 }}>
              <Link className="btn primary" href={`/bills/${L.slug}`}>Read the bill</Link>
              <Link className="btn" href={`/bills/${L.slug}/for-me`}>What it means for me</Link>
              <Link className="btn" href={`/compare?bill=${L.slug}&mode=law`}>Compare with existing law</Link>
            </div>
          </div>
          <aside className="lead-side">
            <h2 className="eyebrow">Where it stands</h2>
            <StageRail stages={RAIL} current={railIndex(L.stage)} />
            <p className="small-note">
              {L.open && L.closesAt && <>Public input closes <b>{fmtDate(L.closesAt)}</b>. </>}
              {L.firstReadingAt ? <>First reading {new Date(L.firstReadingAt) > new Date(today) ? "set for" : "on"} <b>{fmtDate(L.firstReadingAt)}</b>.</> : L.stage < FIRST && <>First reading no earlier than 14 clear days after the Gazette.</>}
            </p>
            {lead && (
              <dl className="lead-stats">
                <div><dd>{fmtNum(L.participants)}</dd><dt>verified people took part</dt></div>
                <div><dd>{lead.proposals}</dd><dt>proposals on {lead.clauses} clause{lead.clauses === 1 ? "" : "s"}</dt></div>
                <div><dd>{lead.openCRs}</dd><dt>changes being drafted</dt></div>
                <div><dd>{lead.answeredPct}%</dd><dt>of proposals answered</dt></div>
              </dl>
            )}
            {lead?.top && (
              <figure className="quote">
                <h2 className="eyebrow">Most supported</h2>
                <blockquote>“{lead.top.text.length > 180 ? lead.top.text.slice(0, 180) + "…" : lead.top.text}”</blockquote>
                <figcaption>{lead.top.type === "delete" ? "Remove" : lead.top.type === "amend" ? "Change" : lead.top.type === "insert" ? "Add to" : "Keep"} clause {lead.top.num} · {lead.top.support} supporters{lead.top.cr && <> · linked to {lead.top.cr}</>}</figcaption>
              </figure>
            )}
          </aside>
        </section>
      )}

      <section id="open" className="np-section">
        <div className="np-head"><h2>Open for your say</h2><span>{open.length} bill{open.length === 1 ? "" : "s"} taking public input</span></div>
        {open.length ? open.map((b) => (
          <Link key={b.slug} href={`/bills/${b.slug}`} className="np-row">
            <div><h3>{b.title}</h3><p>{b.summary}</p></div>
            <Fingerprint bars={b.fp} height={26} className="mini" />
            <div className="np-left"><b>{daysLeft(b.daysLeft)}</b><Meter pct={100 - b.pct} label="Time left to take part" /></div>
            <div className="np-people">{fmtNum(b.participants)} people</div>
          </Link>
        )) : <p className="muted">No bill is taking public input today. Bills open for input as soon as they are published in the Gazette.</p>}
      </section>

      <div className="np-cols" id="house">
        <section>
          <div className="np-head"><h2>Before the House</h2></div>
          {before.length ? before.map((b) => (
            <Link key={b.slug} href={`/bills/${b.slug}`} className="np-item">
              <span className="kicker">{STAGES[b.stage]}{b.urgent && " · certified urgent"}</span>
              <span className="serif">{b.title}</span>
              <StageRail stages={STAGES.slice(0, PASSED + 1)} current={b.stage} labels={false} compact />
            </Link>
          )) : <p className="muted">No bills are before the House.</p>}
        </section>
        <section>
          <div className="np-head"><h2>Drafts open for consultation</h2></div>
          {drafts.length ? drafts.map((d) => (
            <Link key={d.slug} href={`/bills/${d.slug}`} className="np-item">
              <span className="kicker" style={{ color: "var(--blue)" }}>Draft by MPs · {daysLeft(d.daysLeft)}</span>
              <span className="serif">{d.title}</span>
              <span className="muted" style={{ fontSize: 12 }}>Sponsored by {d.sponsors} · {d.proposals} proposals. Not yet before Parliament.</span>
            </Link>
          )) : <p className="muted">No private members’ drafts are open for consultation.</p>}
          {passed.length > 0 && <>
            <div className="np-head" style={{ marginTop: 22 }}><h2>Recently passed</h2></div>
            {passed.slice(0, 3).map((b) => <Link key={b.slug} href={`/bills/${b.slug}`} className="np-item"><span className="kicker" style={{ color: "var(--muted)" }}>{STAGES[b.stage]}</span><span className="serif">{b.title}</span></Link>)}
          </>}
        </section>
        {L && (
          <aside className="promo">
            <span className="kicker" style={{ color: "var(--gold-fill)" }}>New</span>
            <h2>What would this bill change for you?</h2>
            <p>Tell us a little about yourself. Nothing leaves your device. You get the clauses that matter to you in plain language, each linked to the law it comes from.</p>
            <Link className="btn" href={`/bills/${L.slug}/for-me`}>Try it on the {L.title.replace(/, \d{4}$/, "")}</Link>
          </aside>
        )}
      </div>

      <section id="all" className="np-section">
        <div className="np-head"><h2>All bills</h2>
          <div className="chips" style={{ margin: 0 }}>{FILTERS.map(([k, l]) => <button key={k} className={`chip ${f === k ? "on" : ""}`} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}</div>
        </div>
        <div className="t-wrap">
          <table className="dt np-table">
            <thead><tr><th style={{ width: "40%" }}>Bill</th><th>Stage</th><th style={{ width: "22%" }}>Clauses</th><th>People</th><th>Version</th></tr></thead>
            <tbody>
              {list.length ? list.map((b) => (
                <tr key={b.slug}>
                  <td className="serif"><Link href={`/bills/${b.slug}`}>{b.title}</Link><span className="sub">{b.tags.join(" · ")}</span></td>
                  <td>{b.open ? <span className="st amended">Open · {daysLeft(b.daysLeft)}</span> : <span className="st">{STAGES[b.stage]}</span>}</td>
                  <td><Fingerprint bars={b.fp} height={18} className="mini" /></td>
                  <td className="num">{fmtNum(b.participants)}</td>
                  <td className="num">v{b.version}</td>
                </tr>
              )) : <tr><td colSpan={5} className="muted">No bills match. Try a different filter or search.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ConsultationDraft, HomeBill } from "@/lib/queries";
import { STAGES, stageIndex } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { Icon } from "@/components/Icon";

const FILTERS = [["all", "All bills"], ["open", "Open for input"], ["committee", "In committee"], ["floor", "On the floor"], ["passed", "Passed"]] as const;
type F = (typeof FILTERS)[number][0];

function matchesFilter(b: HomeBill, f: F) {
  return f === "all" || (f === "open" && b.stage <= 1) || (f === "committee" && b.stage >= 2 && b.stage <= 4) || (f === "floor" && b.stage >= 5 && b.stage <= 7) || (f === "passed" && b.stage >= 8);
}

const PASSED = stageIndex("passed");

export function HomeClient({ bills, stats, drafts = [] }: { bills: HomeBill[]; stats: { users: number; proposals: number; bills: number; answeredPct: number }; drafts?: ConsultationDraft[] }) {
  const [interest,setInterest]=useState("");
  const [left,setLeft]=useState(bills[0]?.slug??"");
  const [right,setRight]=useState(bills[1]?.slug??"");
  useEffect(()=>{try{setInterest(localStorage.getItem("gazette-topic")??"")}catch{}},[]);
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
  const list = bills.filter((b) => matchesFilter(b, f) && (!query || `${b.title} ${b.summary} ${b.tags.join(" ")}`.toLowerCase().includes(query)));
  const hits = useMemo(() => {
    if (query.length < 2) return [];
    const out: { slug: string; title: string; num: number; key: string; before: string; match: string; after: string }[] = [];
    for (const b of bills) for (const c of b.clauses) {
      const src = `${c.heading} — ${c.text}`, i = src.toLowerCase().indexOf(query);
      if (i >= 0) { const s0 = Math.max(0, i - 40); out.push({ slug: b.slug, title: b.title, num: c.num, key: c.key, before: (s0 > 0 ? "…" : "") + src.slice(s0, i), match: src.slice(i, i + query.length), after: src.slice(i + query.length, i + query.length + 70) + "…" }); }
    }
    return out.slice(0, 5);
  }, [bills, query]);

  return (
    <div className="home">
      <section className="hero">
        <h1>Every bill. Your voice.</h1>
        <p>Read bills published in the Gazette, propose changes clause by clause, and see exactly what Parliament did with your input.</p>
        <div className="search" role="search">
          <span className="s-ico"><Icon name="search" size={20} /></span>
          <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bills"
            placeholder="Search bills, clauses or topics — try “fees”, “water” or “mining”"
            onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) router.push(`/bills/${hits[0].slug}?clause=${hits[0].key}`); }} />
          <kbd>/</kbd>
        </div>
        {hits.length > 0 && (
          <div className="results"><div className="card" style={{ padding: 6, boxShadow: "var(--shadow)" }}>
            {hits.map((h) => (
              <Link key={h.slug + h.key} className="result" href={`/bills/${h.slug}?clause=${h.key}`} style={{ color: "inherit" }}>
                <span className="r-ico"><Icon name="doc" /></span>
                <div><b>{h.title} · Clause {h.num}</b><span className="muted" style={{ fontSize: 13 }}>{h.before}<mark>{h.match}</mark>{h.after}</span></div>
              </Link>
            ))}
          </div></div>
        )}
        <div className="chips">
          {FILTERS.map(([k, l]) => <button key={k} className={`chip ${f === k ? "on" : ""}`} onClick={() => setF(k)}>{l}</button>)}
        </div>
      </section>
      <div className="stats-strip">
        <div><b>{stats.bills}</b>bills on the platform</div>
        <div><b>{fmtNum(stats.users)}</b>registered participants</div>
        <div><b>{fmtNum(stats.proposals)}</b>citizen proposals</div>
        <div><b>{stats.answeredPct}%</b>of proposals answered</div>
      </div>
      <div className="guide">
        <div className="guide-row"><strong>For you</strong>
          <select aria-label="Preferred topic" value={interest} onChange={e=>{setInterest(e.target.value);try{localStorage.setItem("gazette-topic",e.target.value)}catch{}}}>
            <option value="">Choose a topic on this device</option>
            {[...new Set(bills.flatMap(b=>b.tags))].map(t=><option key={t}>{t}</option>)}
          </select>
          <Link href="/insights">Parliamentary record ↗</Link>
        </div>
        {interest&&bills.filter(b=>b.tags.includes(interest)).sort((a,b)=>Number(b.open)-Number(a.open)||a.daysLeft-b.daysLeft).slice(0,3).map(b=><p key={b.slug}><Link href={"/bills/"+b.slug}>{b.title}</Link> · {b.open?b.daysLeft+" days left":"Input closed"}</p>)}
        {bills.length>1&&<details><summary>Compare two bills</summary>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,260px),1fr))",gap:16}}>
          {[left,right].map((slug,i)=>{
            const b=bills.find(x=>x.slug===slug);
            return b&&<section key={i}><select aria-label={"Bill "+(i+1)} value={slug} onChange={e=>(i?setRight:setLeft)(e.target.value)}>{bills.map(x=><option key={x.slug} value={x.slug}>{x.title}</option>)}</select>
              <p>v{b.version} · {STAGES[b.stage]} · {b.clauses.length} clauses</p><p>{b.summary}</p>
              {b.clauses.map(c=><details key={c.key}><summary>{c.num}. {c.heading}</summary>{c.text}</details>)}
            </section>
          })}</div>
        </details>}
      </div>
      <div className="grid-head"><h2>{f === "all" ? "Recently gazetted" : FILTERS.find(([k]) => k === f)![1]}</h2></div>
      <div className="bill-grid">
        {list.length ? list.map((b) => (
          <Link key={b.slug} href={`/bills/${b.slug}`} className="card bill-card" style={{ color: "inherit" }}>
            <div className="row">
              <span className={`pill ${b.open ? "green" : b.stage >= 8 ? "outline" : "blue"}`}>{b.open ? "● Open for input" : STAGES[b.stage]}</span>
              <span className="spacer" /><span className="tag">{b.tags[0]}</span>
            </div>
            <div className="house-tag">{b.stage >= PASSED ? "Passed by Parliament" : "Gazetted, before Parliament"}</div>
            <h3>{b.title}</h3>
            <p>{b.summary}</p>
            {b.open && (
              <div>
                <div className="row" style={{ fontSize: 12, marginBottom: 6 }}><b>{b.daysLeft} days left</b><span className="spacer" /><span className="muted">closes before first reading</span></div>
                <div className="progress"><i style={{ width: `${b.pct}%` }} /></div>
              </div>
            )}
            <div className="meta">
              <span><Icon name="users" size={13} /> {fmtNum(b.participants)}</span>
              <span><Icon name="doc" size={13} /> {b.clauses.length} clauses</span>
              <span>v{b.version}</span>
              <span className="spacer" />
              <span style={{ color: "var(--brand)", fontWeight: 600 }}>Read <Icon name="arrow" size={13} /></span>
            </div>
          </Link>
        )) : <div className="empty" style={{ gridColumn: "1/-1" }}>No bills match. Try a different filter or search.</div>}
      </div>
      {drafts.length > 0 && f === "all" && !query && (
        <>
          <div className="grid-head"><h2>Drafts open for consultation</h2></div>
          <p className="muted" style={{ marginTop: -6 }}>Private members’ bills their sponsors have opened to citizens before asking the Speaker to gazette them. They are not yet before Parliament.</p>
          <div className="bill-grid">
            {drafts.map((d) => (
              <Link key={d.slug} href={`/bills/${d.slug}`} className="card bill-card" style={{ color: "inherit" }}>
                <div className="row"><span className="pill violet">Draft, not yet before Parliament</span></div>
                <div className="draft-tag">Draft by MPs, not a law or a bill before the House yet</div>
                <h3>{d.title}</h3>
                <p>{d.summary}</p>
                <div className="row" style={{ fontSize: 12 }}><b>{d.daysLeft} days left</b><span className="spacer" /><span className="muted">Sponsored by {d.sponsors}</span></div>
                <div className="meta"><span><Icon name="doc" size={13} /> {d.proposals} proposals</span><span>v{d.version}</span><span className="spacer" /><span style={{ color: "var(--brand)", fontWeight: 600 }}>Read <Icon name="arrow" size={13} /></span></div>
              </Link>
            ))}
          </div>
        </>
      )}
      <div className="how-band">
        {[["Read", "Every gazetted bill, clause by clause, with plain-language summaries."], ["Propose", "Suggest to keep, amend, delete or insert a clause — or support an existing proposal."], ["Draft", "Appointed MPs, CSOs and experts turn proposals into change requests."], ["Decide & publish", "The committee decides, and every proposal gets a public answer."]]
          .map(([h, p], i) => <div className="card" key={h}><div className="n">{i + 1}</div><h4>{h}</h4><p>{p}</p></div>)}
      </div>
    </div>
  );
}

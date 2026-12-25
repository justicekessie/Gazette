"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { audiences, rankClauses } from "@/lib/guide";
import { STATUS_LABEL, type ClauseStatus } from "@/lib/fingerprint";
import { fmtDate } from "@/lib/text";
import { Diff } from "@/components/Diff";
import { AskGhazette } from "@/components/AskGhazette";

type Audience = Exclude<keyof typeof audiences, "Everyone">;
const WHO: { key: Audience; label: string; hint: string }[] = [
  { key: "Students", label: "Student", hint: "School, university, training" },
  { key: "Businesses", label: "Business owner", hint: "Firms, traders, employers" },
  { key: "Farmers", label: "Farmer", hint: "Crops, land, water" },
  { key: "Workers", label: "Worker", hint: "Jobs, wages, workplaces" },
  { key: "Families", label: "Parent or carer", hint: "Children, homes, health" },
  { key: "Journalists", label: "Journalist or researcher", hint: "Records, data, requests" },
];
const STORE = "ghazette-about-me";
type C = { key: string; num: number; heading: string; text: string; gazettedText: string; plain: string | null; status: ClauseStatus; n: number; top: { text: string; type: string; support: number } | null };
type B = { slug: string; title: string; version: string; track: string; stage: string; sponsor: string; committee: string; open: boolean; closes: string | null; firstReadingAt: string | null; aiAvailable: boolean; signedIn: boolean; canPropose: boolean };

const short = (t: string, n = 200) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t);
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const WANT: Record<string, string> = { delete: "remove this clause", amend: "change the wording", insert: "add to it", keep: "keep it as it is" };

export function ForMe({ bill, clauses }: { bill: B; clauses: C[] }) {
  const [sel, setSel] = useState<Audience[]>([]);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(STORE) ?? "[]"); if (Array.isArray(v)) setSel(v.filter((x) => WHO.some((w) => w.key === x))); } catch {} }, []);
  const toggle = (a: Audience) => {
    const next = sel.includes(a) ? sel.filter((x) => x !== a) : [...sel, a];
    setSel(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch {}
  };

  const { mine, general, nothingFor } = useMemo(() => {
    const hits = new Map<Audience, C[]>(sel.map((a) => [a, rankClauses(clauses, "", audiences[a])]));
    const keys = new Set([...hits.values()].flat().map((c) => c.key));
    const mine = clauses.filter((c) => keys.has(c.key));
    const general = [...clauses].filter((c) => !keys.has(c.key)).sort((a, b) => b.n - a.n).slice(0, Math.max(3, 5 - mine.length));
    return { mine, general, nothingFor: sel.filter((a) => !hits.get(a)?.length) };
  }, [sel, clauses]);
  const shown = clauses.find((c) => c.key === active) ?? mine[0] ?? general[0] ?? null;
  const debated = (xs: C[]) => xs.filter((c) => c.status === "debated" || c.status === "conflict").length;
  const labels = sel.map((a) => "a " + WHO.find((w) => w.key === a)!.label.toLowerCase());

  const briefing = !sel.length
    ? <>Choose who you are above, and this page picks out the clauses that matter to you. Until then, here is what people are talking about most.</>
    : mine.length
      ? <>For {list(labels)}: <b>{mine.length} clause{mine.length === 1 ? "" : "s"}</b> touch{mine.length === 1 ? "es" : ""} you directly{debated(mine) ? <>, and <b>{debated(mine)}</b> {debated(mine) === 1 ? "is" : "are"} still being debated</> : <>, and none is being debated</>}. {bill.open ? <>You can still have your say{bill.closes ? <> until <b>{fmtDate(bill.closes)}</b></> : null}.</> : "Public input has closed."}</>
      : <>Nothing in this bill is aimed specifically at {list(labels)}. The points that apply to everyone are below.</>;

  const timeline = [
    { when: bill.closes ? fmtDate(bill.closes) : "Closed", what: "Public input closes", done: !bill.open },
    { when: bill.firstReadingAt ? fmtDate(bill.firstReadingAt) : "Not yet set", what: "First reading in the House", done: !!bill.firstReadingAt && new Date(bill.firstReadingAt) < new Date() },
    { when: "After it passes", what: "Committee, debate and votes", done: false },
    { when: "Not yet set", what: "Comes into force on a date the Act or the Minister sets", done: false },
  ];

  const Point = ({ c, yours }: { c: C; yours: boolean }) => (
    <article className={`brief-pt ${shown?.key === c.key ? "on" : ""}`}>
      <span className="brief-num" aria-hidden>{c.num}</span>
      <div className="brief-body">
        <div className="brief-tags"><span className={`st ${c.status}`}>{STATUS_LABEL[c.status]}</span>{yours && <span className="mine">Especially for you</span>}<span className="brief-cl">Clause {c.num} · {c.heading}</span></div>
        <h3>{c.plain ?? c.heading}</h3>
        {c.top && c.status !== "settled" && <p className="brief-want"><b>{c.top.support} {c.top.support === 1 ? "person wants" : "people want"} to {WANT[c.top.type] ?? "change it"}:</b> “{short(c.top.text, 150)}”</p>}
        <div className="brief-actions">
          <button className="linkish" onClick={() => setActive(c.key)} aria-pressed={shown?.key === c.key}>Read the clause</button>
          {bill.open && (bill.canPropose ? <Link href={`/bills/${bill.slug}?clause=${c.key}`}>Have your say on it →</Link> : !bill.signedIn && <Link href={`/signin?next=${encodeURIComponent(`/bills/${bill.slug}?clause=${c.key}`)}`}>Sign in to have your say →</Link>)}
        </div>
      </div>
    </article>
  );

  return (
    <div className="forme2">
      <header className="ideas-head">
        <div>
          <div className="kicker">Your guide to this bill</div>
          <h1>What the {bill.title} would change for you</h1>
          <p className="dek">Plain-language points drawn from the bill’s own words, each linked to its clause, and whether that clause is still being debated.</p>
        </div>
        <div className="fm-status">
          <span className="kicker" style={{ margin: 0, color: bill.open ? "var(--brand)" : "var(--muted)" }}>{bill.open ? "Open for your say" : bill.stage}</span>
          <b>{bill.open && bill.closes ? `Until ${fmtDate(bill.closes)}` : bill.stage}</b>
          <Link href={`/bills/${bill.slug}`}>Read the whole bill →</Link>
        </div>
      </header>

      <section className="who-step" aria-labelledby="who-h">
        <div className="who-step-head"><h2 id="who-h">Who are you?</h2><span>Choose any that fit. This stays on your device and is never sent to us.</span></div>
        <div className="who-tiles">
          {WHO.map((w) => (
            <button key={w.key} className={`who-tile ${sel.includes(w.key) ? "on" : ""}`} aria-pressed={sel.includes(w.key)} onClick={() => toggle(w.key)}>
              <b>{w.label}</b><span>{w.hint}</span><i aria-hidden>{sel.includes(w.key) ? "✓" : "+"}</i>
            </button>
          ))}
        </div>
      </section>

      <p className="briefing" aria-live="polite">{briefing}</p>

      <div className="fm-grid">
        <main>
          {mine.length > 0 && (
            <section className="brief-sec">
              <h2 className="eyebrow">Affects you directly</h2>
              {mine.map((c) => <Point key={c.key} c={c} yours />)}
            </section>
          )}
          {nothingFor.length > 0 && mine.length > 0 && <p className="nothing">Nothing is aimed specifically at {list(nothingFor.map((a) => "a " + WHO.find((w) => w.key === a)!.label.toLowerCase()))}.</p>}
          <section className="brief-sec">
            <h2 className="eyebrow">{sel.length ? "Applies to everyone" : "What people are talking about"}</h2>
            {general.map((c) => <Point key={c.key} c={c} yours={false} />)}
          </section>

          <section className="brief-sec">
            <h2 className="eyebrow">When it would apply</h2>
            <ol className="fm-time">
              {timeline.map((t) => <li key={t.what} className={t.done ? "done" : ""}><b>{t.when}</b><span>{t.what}</span></li>)}
            </ol>
            <p className="panel-sub">Now at: {bill.stage}. Sponsor: {bill.sponsor}.</p>
          </section>
          <p className="fm-ask-hint">Still have a question? Ask Ghazette, bottom right. Answers come only from this bill, with the clause quoted.</p>
        </main>

        <aside className="forme-source">
          {shown && (
            <div className="source">
              <h2 className="eyebrow">The clause itself</h2>
              <h3 className="serif">Clause {shown.num} · {shown.heading}</h3>
              {shown.text !== shown.gazettedText
                ? <><p className="panel-sub">As gazetted, with the changes made since:</p><Diff from={shown.gazettedText} to={shown.text} className="diff source-text" /></>
                : <p className="source-text">{shown.text}</p>}
              {shown.plain && <div className="plainwords"><b>In plain words:</b> {shown.plain}<span>Summary reviewed and approved before publication.</span></div>}
              <div className="source-actions">
                {bill.canPropose && bill.open && <Link className="btn primary" href={`/bills/${bill.slug}?clause=${shown.key}`}>Propose a change to this clause</Link>}
                <Link className="btn" href={`/bills/${bill.slug}?clause=${shown.key}`}>Read it in the bill</Link>
                <Link className="btn" href={`/compare?bill=${bill.slug}&mode=law`}>Compare with existing law</Link>
              </div>
            </div>
          )}
        </aside>
      </div>

      <AskGhazette slug={bill.slug} version={bill.version} title={bill.title} clause={shown ? { key: shown.key, num: shown.num, heading: shown.heading } : undefined}
        aiAvailable={bill.aiAvailable} onCite={(k) => { setActive(k); document.querySelector(".forme-source")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} />
    </div>
  );
}

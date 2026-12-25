"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { consult } from "@/app/guide-actions";
import { audiences, rankClauses } from "@/lib/guide";
import { STATUS_LABEL, type ClauseStatus } from "@/lib/fingerprint";
import { fmtDate } from "@/lib/text";
import { Diff } from "@/components/Diff";

type Audience = Exclude<keyof typeof audiences, "Everyone">;
const WHO: { key: Audience; label: string }[] = [
  { key: "Students", label: "Student" }, { key: "Businesses", label: "Business owner" }, { key: "Farmers", label: "Farmer" },
  { key: "Workers", label: "Worker" }, { key: "Families", label: "Parent or carer" }, { key: "Journalists", label: "Journalist or researcher" },
];
const STORE = "ghazette-about-me";
type C = { key: string; num: number; heading: string; text: string; gazettedText: string; plain: string | null; status: ClauseStatus; n: number; top: { text: string; type: string; support: number } | null };
type B = { slug: string; title: string; version: string; track: string; stage: string; sponsor: string; committee: string; open: boolean; closes: string | null; firstReadingAt: string | null; aiAvailable: boolean; signedIn: boolean; canPropose: boolean };

const short = (t: string, n = 240) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t);

export function ForMe({ bill, clauses }: { bill: B; clauses: C[] }) {
  const [sel, setSel] = useState<Audience[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<{ label: string; items: { num: number; key?: string; answer: string; quote: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(STORE) ?? "[]"); if (Array.isArray(v)) setSel(v.filter((x) => WHO.some((w) => w.key === x))); } catch {} }, []);
  const toggle = (a: Audience) => {
    const next = sel.includes(a) ? sel.filter((x) => x !== a) : [...sel, a];
    setSel(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch {}
  };

  const { points, mineKeys, nothingFor } = useMemo(() => {
    const hitsBy = new Map<Audience, C[]>(sel.map((a) => [a, rankClauses(clauses, "", audiences[a])]));
    const mine = new Set([...hitsBy.values()].flat().map((c) => c.key));
    const busiest = [...clauses].sort((a, b) => b.n - a.n).slice(0, 4);
    const ordered = [...clauses.filter((c) => mine.has(c.key)), ...busiest.filter((c) => !mine.has(c.key))].slice(0, Math.max(4, mine.size));
    return { points: ordered, mineKeys: mine, nothingFor: sel.filter((a) => !hitsBy.get(a)?.length) };
  }, [sel, clauses]);
  const shown = points.find((c) => c.key === active) ?? points[0] ?? null;

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const question = q.trim();
    if (question.length < 3) return;
    setBusy(true);
    const audience = (sel[0] ?? "Everyone") as keyof typeof audiences;
    const ai = bill.aiAvailable ? await consult({ slug: bill.slug, question, audience, version: bill.version }).catch(() => null) : null;
    if (ai?.length) setAnswer({ label: "AI explanation. Check the quoted clause before relying on it.", items: ai.map((a) => ({ ...a, key: clauses.find((c) => c.num === a.num)?.key })) });
    else {
      const found = rankClauses(clauses, question, audiences[audience]);
      setAnswer({ label: found.length ? `The clauses that match your question, version ${bill.version}` : "No clause matches those words. Try different words, or read the whole bill.", items: found.map((c) => ({ num: c.num, key: c.key, answer: c.plain ?? c.heading, quote: c.text })) });
    }
    setBusy(false);
  }

  const timeline = [
    bill.closes && { when: fmtDate(bill.closes), what: "Public input closes", done: false },
    bill.firstReadingAt ? { when: fmtDate(bill.firstReadingAt), what: "First reading in the House", done: new Date(bill.firstReadingAt) < new Date() } : { when: "Not yet set", what: "First reading in the House", done: false },
    { when: "Not yet set", what: "Comes into force on the date the Act or the Minister sets", done: false },
  ].filter(Boolean) as { when: string; what: string; done: boolean }[];

  return (
    <div className="forme">
      <header className="forme-head">
        <div className="kicker">Your guide to this bill</div>
        <h1>What the {bill.title} would change for you</h1>
        <p>Plain-language points drawn from the bill’s own words. Every point links to the clause it comes from and says whether that clause is still being debated.</p>
      </header>
      <div className="forme-grid">
        <aside className="panel forme-about">
          <h2 className="eyebrow">About you</h2>
          <p className="panel-sub" style={{ marginTop: -4 }}>Choose any that fit. This stays on your device and is never sent to us.</p>
          <div className="who">
            {WHO.map((w) => <button key={w.key} className={`chip ${sel.includes(w.key) ? "on" : ""}`} aria-pressed={sel.includes(w.key)} onClick={() => toggle(w.key)}>{w.label}</button>)}
          </div>
          <h2 className="eyebrow" style={{ marginTop: 20 }}>When it would apply</h2>
          <ol className="when">
            {timeline.map((t) => <li key={t.what} className={t.done ? "done" : ""}><b>{t.when}</b> · {t.what}</li>)}
          </ol>
          <p className="panel-sub">Now at: {bill.stage}. Sponsor: {bill.sponsor}.</p>
        </aside>

        <main className="forme-main">
          <div className="np-head" style={{ borderBottom: 0 }}><h2>{sel.length ? "What changes for you" : "What people are talking about"}</h2><span>{points.length} points</span></div>
          {points.map((c) => (
            <article key={c.key} className={`point ${shown?.key === c.key ? "on" : ""}`}>
              <button className="point-hit" onClick={() => setActive(c.key)} aria-label={`Show the source of clause ${c.num}`} />
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <span className="st ink">Clause {c.num}</span>
                <span className={`st ${c.status}`}>{STATUS_LABEL[c.status]}</span>
                {mineKeys.has(c.key) && <span className="mine">Especially for you</span>}
              </div>
              <h3>{c.plain ?? c.heading}</h3>
              <p>{short(c.text)}</p>
              {c.top && c.status !== "settled" && <p className="point-debate">Most supported proposal ({c.top.support} people): “{short(c.top.text, 140)}”</p>}
            </article>
          ))}
          {nothingFor.length > 0 && (
            <p className="nothing">Nothing in this bill is aimed specifically at {nothingFor.map((a) => WHO.find((w) => w.key === a)!.label.toLowerCase()).join(" or ")}s. The general points above still apply to everyone.</p>
          )}

          <section className="ask">
            <h2>Ask about this bill</h2>
            <form onSubmit={ask} className="ask-row">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: could my university be charged for this data?" aria-label="Your question" maxLength={1000} />
              <button className="btn primary" disabled={busy}>{busy ? "Looking…" : "Ask"}</button>
            </form>
            {!bill.signedIn && bill.aiAvailable === false && <p className="panel-sub">Answers come from matching your words to the clauses. Sign in for AI explanations where they are available.</p>}
            {answer && (
              <div className="answer" aria-live="polite">
                <p className="panel-sub" style={{ marginTop: 0 }}>{answer.label}</p>
                {answer.items.map((a, i) => (
                  <div key={i} className="answer-item">
                    <p>{a.answer} <button className="cite" onClick={() => a.key && setActive(a.key)}>[clause {a.num}]</button></p>
                    <blockquote>{short(a.quote, 300)}</blockquote>
                  </div>
                ))}
                <p className="panel-sub">From the bill text and the public record only. Not legal advice.</p>
              </div>
            )}
          </section>
        </main>

        <aside className="forme-source">
          {shown && (
            <div className="source">
              <h2 className="eyebrow">Source</h2>
              <h3 className="serif">Clause {shown.num} · {shown.heading}</h3>
              {shown.status === "amended" || shown.text !== shown.gazettedText
                ? <><p className="panel-sub">As gazetted, with the changes made since:</p><Diff from={shown.gazettedText} to={shown.text} className="diff source-text" /></>
                : <p className="source-text">{shown.text}</p>}
              {shown.plain && <div className="plainwords"><b>In plain words:</b> {shown.plain}<span>Summary approved for publication by the sponsor’s team.</span></div>}
              <div className="source-actions">
                {bill.canPropose && <Link className="btn primary" href={`/bills/${bill.slug}?clause=${shown.key}`}>Propose a change to this clause</Link>}
                <Link className="btn" href={`/bills/${bill.slug}?clause=${shown.key}`}>Read it in the bill</Link>
                <Link className="btn" href={`/compare?bill=${bill.slug}&mode=law`}>Compare with existing law</Link>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

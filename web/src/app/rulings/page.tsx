import Link from "next/link";
import type { Metadata } from "next";
import { rulings } from "@/lib/services/speaker";
import { DocPreview } from "@/components/DocEditor";
import { PrintButton } from "@/app/business/brief/[slug]/PrintButton";

export const metadata: Metadata = { title: "Rulings from the Chair" };
export const dynamic = "force-dynamic";

type Row = Awaited<ReturnType<typeof rulings>>[number];
const fmt = (s: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
/** A plain-text line around the first match, for search results. */
function excerpt(r: Row, q: string) {
  if (!q) return null;
  // Search line by line so headings never run into the text around them.
  const lines = r.body.split("\n").map((l) => l.replace(/^#+\s*|^\s*[-•]\s+|\*\*/g, "").trim()).filter(Boolean);
  const line = lines.find((l) => l.toLowerCase().includes(q.toLowerCase()));
  if (!line) return null;
  const at = line.toLowerCase().indexOf(q.toLowerCase()), start = Math.max(0, at - 70), end = at + q.length + 100;
  return { before: (start ? "…" : "") + line.slice(start, at), hit: line.slice(at, at + q.length), after: line.slice(at + q.length, end) + (end < line.length ? "…" : "") };
}
/** The kind of ruling, from its title or first heading. */
const kindOf = (r: Row) => /article 108/i.test(r.body.slice(0, 200)) ? "Article 108 opinion" : /admissib/i.test(r.body.slice(0, 200)) ? "Admissibility" : /point of order/i.test(r.body.slice(0, 200)) ? "Point of order" : "Ruling";

export default async function Rulings({ searchParams }: { searchParams: Promise<{ q?: string; topic?: string; r?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100), topic = sp.topic ?? "";
  const [all, found] = await Promise.all([rulings(), q ? rulings(q) : null]);
  const topics = new Map<string, number>();
  for (const r of all) for (const t of r.tags) topics.set(t, (topics.get(t) ?? 0) + 1);
  const list = (found ?? all).filter((r) => !topic || r.tags.includes(topic));
  const open = list.find((r) => r.id === sp.r) ?? list[0] ?? null;
  const related = open ? all.filter((r) => r.id !== open.id && r.tags.some((t) => open.tags.includes(t))).slice(0, 4) : [];
  const href = (p: { q?: string; topic?: string; r?: string }) => {
    const u = new URLSearchParams();
    const next = { q, topic, ...p };
    if (next.q) u.set("q", next.q); if (next.topic) u.set("topic", next.topic); if (p.r) u.set("r", p.r);
    const s = u.toString(); return s ? `/rulings?${s}` : "/rulings";
  };
  const years = new Map<string, Row[]>();
  for (const r of list) years.set(r.date.slice(0, 4), [...(years.get(r.date.slice(0, 4)) ?? []), r]);
  const bills = new Set(all.filter((r) => r.bill).map((r) => r.bill!.slug)).size;
  return (
    <div className="rl">
      <header className="rl-head">
        <div>
          <div className="kicker">Rulings from the Chair</div>
          <h1>How the Speaker has ruled.</h1>
          <p className="dek">Rulings on points of order, on what business is admissible and on Article 108, kept as precedent. A ruling binds how the House works until the Chair rules otherwise.</p>
        </div>
        <dl className="opx-figs">
          <div><dd>{all.length}</dd><dt>ruling{all.length === 1 ? "" : "s"}</dt></div>
          <div><dd>{topics.size}</dd><dt>topics</dt></div>
          <div><dd>{bills}</dd><dt>bill{bills === 1 ? "" : "s"} concerned</dt></div>
        </dl>
      </header>

      <form method="get" className="rl-search" role="search">
        {topic && <input type="hidden" name="topic" value={topic} />}
        <input name="q" defaultValue={q} placeholder="Search the rulings" aria-label="Search rulings" />
        <button className="btn primary">Search</button>
        {(q || topic) && <Link className="btn" href="/rulings">Clear</Link>}
      </form>
      {topics.size > 0 && (
        <nav className="rl-topics" aria-label="Topics">
          <Link href={href({ topic: "" })} className={!topic ? "on" : ""}>All <b>{all.length}</b></Link>
          {[...topics].sort((a, b) => b[1] - a[1]).map(([t, n]) => <Link key={t} href={href({ topic: t })} className={topic === t ? "on" : ""}>{t} <b>{n}</b></Link>)}
        </nav>
      )}

      {!all.length ? <p className="rec-empty">No rulings have been recorded yet.</p> : (
        <div className={`rl-grid${sp.r ? " reading" : ""}`}>
          <aside className="rl-index" aria-label="Rulings">
            <p className="rl-count">{q || topic ? <>{list.length} ruling{list.length === 1 ? "" : "s"}{q ? <> matching “{q}”</> : null}{topic ? <> on {topic}</> : null}</> : "Most recent first"}</p>
            {[...years].map(([y, rows]) => (
              <div key={y}>
                <h2 className="rl-year">{y}</h2>
                {rows.map((r) => {
                  const ex = excerpt(r, q);
                  return (
                    <Link key={r.id} href={href({ r: r.id })} className={`rl-item${open?.id === r.id ? " on" : ""}`} aria-current={open?.id === r.id ? "true" : undefined}>
                      <span className="rl-date">{fmt(r.date, { day: "numeric", month: "short" })} · {kindOf(r)}</span>
                      <b>{r.title}</b>
                      {ex && <span className="rl-ex">{ex.before}<mark>{ex.hit}</mark>{ex.after}</span>}
                      {r.tags.length > 0 && <span className="rl-tags">{r.tags.join(" · ")}</span>}
                    </Link>
                  );
                })}
              </div>
            ))}
            {!list.length && <p className="rec-empty">{q ? `No ruling mentions “${q}”.` : "No ruling on this topic."}</p>}
          </aside>

          {open && (
            <article className="rl-doc">
              <div className="rl-doc-head">
                <span className="rl-kind">{kindOf(open)}</span>
                <h2>{open.title}</h2>
                <p className="rl-meta">{fmt(open.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · {open.by}</p>
                <div className="rl-chips">
                  {open.bill && <Link className="rl-chip bill" href={`/bills/${open.bill.slug}`}>{open.bill.title} →</Link>}
                  {open.tags.map((t) => <Link key={t} className="rl-chip" href={href({ topic: t, q: "" })}>{t}</Link>)}
                </div>
              </div>
              <div className="rl-body"><DocPreview body={open.body} /></div>
              <footer className="rl-foot">
                <div>
                  <span className="rl-cite-k">Cite as</span>
                  <code className="rl-cite">Ruling of the Speaker, {fmt(open.date)}: {open.title}</code>
                </div>
                <PrintButton />
              </footer>
              {related.length > 0 && (
                <section className="rl-related">
                  <h3 className="eyebrow">On the same topics</h3>
                  {related.map((r) => <Link key={r.id} href={href({ r: r.id })}><span>{fmt(r.date, { day: "numeric", month: "short", year: "numeric" })}</span>{r.title}</Link>)}
                </section>
              )}
            </article>
          )}
        </div>
      )}
    </div>
  );
}

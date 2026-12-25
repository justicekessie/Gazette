import Link from "next/link";
import type { Metadata } from "next";
import { rulings } from "@/lib/services/speaker";
import { DocPreview } from "@/components/DocEditor";

export const metadata: Metadata = { title: "Rulings from the Chair" };
export const dynamic = "force-dynamic";

export default async function Rulings({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const rows = await rulings(q.slice(0, 100));
  return (
    <div className="howto">
      <header className="ideas-head">
        <div>
          <div className="kicker">Rulings from the Chair</div>
          <h1>How the Speaker has ruled</h1>
          <p className="dek">Rulings on points of order, admissibility and Article 108, kept as precedent and open to everyone.</p>
        </div>
      </header>
      <form method="get" className="ask-row" style={{ margin: "20px 0" }}>
        <input name="q" defaultValue={q} placeholder="Search rulings: a topic, an Order, a bill" aria-label="Search rulings" />
        <button className="btn primary sm">Search</button>
      </form>
      {rows.length ? rows.map((r) => (
        <article key={r.id} className="ruling">
          <div className="idea-meta"><span className="st">{r.date}</span>{r.tags.map((t) => <span key={t} className="idea-tag">{t}</span>)}<span className="spacer" /><span>{r.by}</span></div>
          <h2>{r.title}</h2>
          {r.bill && <p className="muted" style={{ fontSize: 12.5 }}>On the <Link href={`/bills/${r.bill.slug}`}>{r.bill.title}</Link></p>}
          <details><summary>Read the ruling</summary><DocPreview body={r.body} /></details>
        </article>
      )) : <p className="rec-empty">{q ? `No ruling matches “${q}”.` : "No rulings have been recorded yet."}</p>}
    </div>
  );
}

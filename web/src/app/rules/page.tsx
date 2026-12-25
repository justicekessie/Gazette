import Link from "next/link";
import type { Metadata } from "next";
import { rulebook } from "@/lib/services/settings";
import { DocPreview } from "@/components/DocEditor";

export const metadata: Metadata = { title: "Moderation rules" };
export const dynamic = "force-dynamic";

export default async function Rules({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  const all = await rulebook();
  const shown = all.find((r) => String(r.version) === v) ?? all[0];
  const fmt = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="howto">
      <header className="ideas-head">
        <div>
          <div className="kicker">Moderation rules · edition {shown.version}{shown === all[0] ? " (current)" : ""}</div>
          <h1>What we take down, and what we never do</h1>
          <p className="dek">The rules every moderator follows. Each edition is kept, so you can see what changed and when.</p>
        </div>
      </header>
      <div className="rules-grid">
        <article className="panel"><DocPreview body={shown.body} /></article>
        <aside>
          <h2 className="eyebrow">Editions</h2>
          <ol className="editions">{all.map((r) => (
            <li key={r.version} className={r === shown ? "on" : ""}><Link href={r === all[0] ? "/rules" : `/rules?v=${r.version}`}><b>Edition {r.version}</b>{r.publishedAt ? <> · {fmt(r.publishedAt)}</> : null}</Link><span>{r.note}</span></li>
          ))}</ol>
          <p className="panel-sub"><Link href="/transparency">Moderation transparency report</Link></p>
        </aside>
      </div>
    </div>
  );
}

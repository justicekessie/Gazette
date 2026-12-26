import Link from "next/link";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canKeepLibrary, libraryIndex } from "@/lib/services/law";

export const metadata: Metadata = { title: "Law library" };
export const dynamic = "force-dynamic";

export default async function LawLibrary() {
  const user = await currentUser();
  const keeper = canKeepLibrary(user);
  const works = await libraryIndex({ withPending: keeper });
  const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="lw">
      <header className="lw-head">
        <div>
          <div className="kicker">Law library</div>
          <h1>The laws of Ghana, to read and to cite.</h1>
          <p className="dek">The Constitution first, then Acts of Parliament. Every text names its source and who checked it. These are unofficial copies: the authoritative text is the official print.</p>
        </div>
      </header>
      <div className="lw-shelf">
        {works.length ? works.map((w) => (
          <Link key={w.slug} href={`/law/${w.slug}${!w.published && w.pending ? "?preview=1" : ""}`} className={`lw-book ${w.kind}`}>
            <span className="lw-spine" aria-hidden />
            <span className="lw-k">{w.kind === "constitution" ? "Constitution" : "Act"} · {w.citation}</span>
            <b>{w.title}</b>
            <span className="lw-meta">{w.published ? <>{w.published.asAtLabel} · {w.published._count.provisions} provisions{w.published.reviewedAt ? ` · checked ${fmt(w.published.reviewedAt)}` : ""}</> : <>Imported {w.pending ? fmt(w.pending.importedAt) : ""} · not yet published</>}</span>
            {keeper && w.pending && <span className="lw-flag">Waiting for review</span>}
          </Link>
        )) : <p className="rec-empty">The library is being prepared. The Constitution will appear here once the Office of the Clerk has checked it against the official print.</p>}
      </div>
      <section className="lw-about">
        <h2 className="eyebrow">How texts get here</h2>
        <ol>
          <li><b>Imported</b> from a named source, with a fingerprint of the exact file used.</li>
          <li><b>Checked</b> by the Office of the Clerk against the official print. Corrections are made openly and listed beside the text they change.</li>
          <li><b>Published</b> with the name of the person who checked it, and the date.</li>
        </ol>
      </section>
    </div>
  );
}

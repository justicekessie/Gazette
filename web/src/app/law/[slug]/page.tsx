import type { ReviewNote, LawText } from "@/lib/services/law";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canKeepLibrary, lawText, publishedActs, searchLaw, type LawBlock } from "@/lib/services/law";
import { CiteButton, CorrectText, PublishLaw } from "./LawTools";
import { CiteText } from "@/components/CiteText";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: slug === "constitution" ? "The Constitution" : "Law library" };
}

const fmt = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const kindWord = (k: string) => (k === "article" ? "Article" : k === "section" ? "Section" : "");

/** "Part A" in a Schedule with parts; "First Schedule", "Schedule 1A" where an Act has several Schedules. */
const schLabel = (num?: string | null) => !num ? "" : /^[A-Z]$/.test(num) ? `Part ${num}` : /^\d/.test(num) ? `Schedule ${num}` : `${num} Schedule`;

/** Amendment notes printed with a provision in a consolidated reprint. */
function History({ items }: { items: { text: string; page?: boolean }[] }) {
  if (!items?.length) return null;
  const tied = items.filter((h) => !h.page), page = items.filter((h) => h.page);
  return (
    <aside className="lw-hist">
      {tied.map((h, i) => <p key={i}>{h.text}</p>)}
      {page.length > 0 && (
        <details>
          <summary>{page.length} amendment note{page.length === 1 ? "" : "s"} printed on the same page</summary>
          {page.map((h, i) => <p key={i}>{h.text}</p>)}
        </details>
      )}
    </aside>
  );
}

/** The points the import could not settle, grouped by section and linked to it. */
function ReviewPoints({ notes, provisions, isConst, preview }: { notes: ReviewNote[]; provisions: LawText["provisions"]; isConst: boolean; preview: boolean }) {
  if (!notes.length) return null;
  const unit = isConst ? "article" : "section";
  const eidOf = (n: ReviewNote["section"]) => provisions.find((p) => (p.kind === "section" || p.kind === "article") && p.parent !== "sch" && String(p.num) === String(n))?.eid;
  const general = notes.filter((n) => n.section == null);
  const groups = new Map<string, string[]>();
  for (const n of notes) if (n.section != null) groups.set(String(n.section), [...(groups.get(String(n.section)) ?? []), n.text]);
  const ordered = [...groups.entries()].sort((a, b) => Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0]));
  const q = preview ? "?preview=1" : "";
  return (
    <details className="lw-points">
      <summary>
        <span className="lw-k">To check against the print</span>
        <b>{notes.length} point{notes.length === 1 ? "" : "s"}</b> in {ordered.length} {unit}{ordered.length === 1 ? "" : "s"}{general.length ? ` and ${general.length} about the whole text` : ""}
        <i aria-hidden>Show</i>
      </summary>
      {general.length > 0 && <ul className="lw-points-gen">{general.map((n, i) => <li key={i}>{n.text}</li>)}</ul>}
      <ol className="lw-points-list">
        {ordered.map(([sec, items]) => {
          const eid = eidOf(sec);
          return (
            <li key={sec}>
              {eid ? <a href={`${q}#${eid}`} className="lw-points-sec">{isConst ? "Art." : "s."} {sec}</a> : <span className="lw-points-sec">{isConst ? "Art." : "s."} {sec}</span>}
              <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

export default async function LawReader({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; preview?: string }> }) {
  const [{ slug }, sp, user] = await Promise.all([params, searchParams, currentUser()]);
  const keeper = canKeepLibrary(user);
  const preview = keeper && sp.preview === "1";
  const law = await lawText(slug, { preview });
  if (!law) notFound();
  // Citations link only to texts the public can read.
  const [acts, constPublished] = await Promise.all([publishedActs(), lawText("constitution").then(Boolean)]);
  const constLink = constPublished ? "/law/constitution" : null;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const hits = q ? await searchLaw(slug, q, { preview }) : [];
  const pending = law.version.status === "pending";
  const isConst = law.work.kind === "constitution";
  const unit = (k: string) => (k === "section" ? "section" : "article");
  const citeOf = (p: { kind: string; num: string | null; parent: string | null }) =>
    p.kind === "article" ? `article ${p.num} of ${law.work.shortTitle}`
    : p.kind === "section" && isConst ? `section ${p.num} of the ${p.parent?.startsWith("sch_2") ? "Second" : "First"} Schedule to ${law.work.shortTitle}`
    : p.kind === "section" && p.parent === "sch" ? `Part ${p.num} of the Schedule to ${law.work.shortTitle}`
    : p.kind === "section" ? `section ${p.num} of ${law.work.shortTitle}`
    : law.work.shortTitle;
  // Review points per section number, shown beside the text while the version waits for review.
  const pointsBy = new Map<string, string[]>();
  if (pending) for (const n of law.version.reviewNotes) if (n.section != null) pointsBy.set(String(n.section), [...(pointsBy.get(String(n.section)) ?? []), n.text]);
  const corrBy = new Map<string, typeof law.corrections>();
  for (const c of law.corrections) corrBy.set(c.eid, [...(corrBy.get(c.eid) ?? []), c]);

  // Contents: chapters (and schedules), their parts, and the articles under each.
  const tops = law.provisions.filter((p) => ["preamble", "longtitle", "chapter", "schedule"].includes(p.kind) || (p.kind === "part" && !p.parent));
  const under = (eid: string) => law.provisions.filter((p) => p.parent === eid);

  const Blocks = ({ eid, blocks }: { eid: string; blocks: LawBlock[] }) => (
    <div className="lw-blocks">
      {blocks.map((b, i) => (
        <p key={i} id={b.label && b.level === 1 ? `${eid}__${b.label}` : undefined} className={`lw-b l${b.level}${b.label ? " lab" : ""}`}>
          {b.label && <span className="lw-lab">({b.label})</span>}<span>{isConst ? <CiteText text={b.text} inside acts={acts} /> : <CiteText text={b.text} linkTo={constLink} acts={acts} />}</span>
        </p>
      ))}
    </div>
  );

  return (
    <div className="lw lw-read">
      <header className="lw-head">
        <div>
          <div className="kicker"><Link href="/law">Law library</Link> · {law.work.citation}</div>
          <h1>{law.work.title}</h1>
          <p className="lw-asat">{law.version.asAtLabel} · <span className="lw-unofficial">Unofficial copy</span></p>
        </div>
        <div className="lw-seal" aria-hidden><span>Republic of Ghana</span><b>{isConst ? "1992" : law.work.citation.replace(/^Act\s*/, "")}</b><span>{isConst ? "Constitution" : "Act of Parliament"}</span></div>
      </header>

      {pending ? (
        <section className="lw-review">
          <div>
            <span className="lw-k">Waiting for review: not public</span>
            <h2>Check this text against the official print before it is published.</h2>
            <p>Imported {fmt(law.version.importedAt)} from {law.version.sourceName}. {law.version.sourceNote}</p>
            <p>Fix any differences with “Correct text” on the {isConst ? "article" : "section"}; each correction is kept and shown.</p>
            <p className="lw-prov"><a href={law.version.sourceUrl} rel="noreferrer">Source file ↗</a> · SHA-256 <code>{law.version.sourceSha256.slice(0, 16)}…</code> · {law.corrections.length} correction{law.corrections.length === 1 ? "" : "s"} so far</p>
          </div>
          <ReviewPoints notes={law.version.reviewNotes} provisions={law.provisions} isConst={isConst} preview={preview} />
          <PublishLaw slug={slug} versionId={law.version.id} example={isConst ? "e.g. Checked in full against the official print of the 1992 Constitution as amended by the Constitution of the Republic of Ghana (Amendment) Act, 1996 (Act 527)." : `e.g. Checked in full against the Government Gazette print of the ${law.work.title}.`} />
        </section>
      ) : (
        <p className="lw-provline">Checked against the official print by {law.version.reviewedByName}{law.version.reviewedAt ? `, ${fmt(law.version.reviewedAt)}` : ""}{law.version.reviewNote ? `: “${law.version.reviewNote}”` : ""}. Source: <a href={law.version.sourceUrl} rel="noreferrer">{law.version.sourceName}</a>.{law.corrections.length ? ` ${law.corrections.length} correction${law.corrections.length === 1 ? "" : "s"} made against the official print, shown beside the text.` : ""}{keeper && <> <Link href={`/law/${slug}?preview=1`}>Review desk</Link></>}</p>
      )}

      <div className="lw-grid">
        <aside className="lw-toc" aria-label="Contents">
          <form method="get" className="lw-search" role="search">
            {preview && <input type="hidden" name="preview" value="1" />}
            <input name="q" defaultValue={q} placeholder={`Search ${law.work.shortTitle}`} aria-label={`Search ${law.work.shortTitle}`} />
          </form>
          <nav>
            {tops.map((t) => {
              const kids = under(t.eid);
              const label = t.kind === "chapter" ? `Chapter ${t.num}` : t.kind === "part" ? (t.num && !isConst ? `Part ${t.num}` : "") : t.kind === "schedule" && !isConst ? "Schedule" : t.heading?.split(".")[0];
              const title = t.kind === "chapter" || t.kind === "part" ? t.heading : t.kind === "schedule" ? (isConst ? t.heading?.split(". ").slice(1).join(". ") : "") : "";
              return t.kind === "preamble" || t.kind === "longtitle" ? <a key={t.eid} href={`#${t.eid}`} className="lw-toc-top">{t.kind === "preamble" ? "Preamble" : "Long title"}</a> : (
                <details key={t.eid} className="lw-toc-ch">
                  <summary><span>{label}</span>{title}</summary>
                  {kids.map((k) => k.kind === "part" && isConst
                    ? <div key={k.eid} className="lw-toc-part"><a href={`#${k.eid}`}>Part {k.num}. {k.heading}</a>{under(k.eid).map((a) => <a key={a.eid} href={`#${a.eid}`} className="lw-toc-art"><b>{a.num}</b>{a.heading}</a>)}</div>
                    : <a key={k.eid} href={`#${k.eid}`} className="lw-toc-art"><b>{k.num}</b>{k.heading}</a>)}
                </details>
              );
            })}
          </nav>
        </aside>

        <article className="lw-text">
          {q && (
            <section className="lw-hits">
              <div className="lw-hits-h"><b>{hits.length} {hits.length === 1 ? "result" : "results"}</b> for “{q}” <Link href={`/law/${slug}${preview ? "?preview=1" : ""}`}>Clear</Link></div>
              {hits.map((h) => (
                <a key={h.eid} href={`#${h.eid}`} className="lw-hit">
                  <span>{h.kind === "preamble" ? "Preamble" : h.kind === "longtitle" ? "Long title" : `${kindWord(h.kind)} ${h.num}`} · {h.heading}</span>
                  {h.excerpt && <em>{h.excerpt.before}<mark>{h.excerpt.hit}</mark>{h.excerpt.after}</em>}
                </a>
              ))}
            </section>
          )}
          {law.provisions.map((p) => {
            if (p.kind === "chapter" || (p.kind === "schedule" && isConst)) return (
              <h2 key={p.eid} id={p.eid} className="lw-chapter"><span>{p.kind === "chapter" ? `Chapter ${p.num}` : p.heading?.split(". ")[0]}</span>{p.kind === "chapter" ? p.heading : p.heading?.split(". ").slice(1).join(". ")}</h2>
            );
            if (p.kind === "schedule") return <div key={p.eid} id={p.eid}><h2 className="lw-chapter"><span>{law.provisions.filter((x) => x.parent === p.eid).length > 1 && !law.provisions.some((x) => x.parent === p.eid && /^[A-Z]$/.test(x.num ?? "")) ? "Schedules" : "Schedule"}</span></h2><History items={p.history} /></div>;
            if (p.kind === "part" && !isConst) {
              const hc = corrBy.get(p.eid) ?? [];
              return (
                <div key={p.eid} id={p.eid} className="lw-group-wrap">
                  <h3 className="lw-part lw-group">{p.num && <span className="lw-group-num">Part {p.num}</span>}{p.heading}{keeper && law.version.status !== "withdrawn" && <span className="lw-art-tools lw-group-tools"><CorrectText slug={slug} versionId={law.version.id} eid={p.eid} title="the group heading" blocks={[]} heading={p.heading} label="Correct" /></span>}</h3>
                  <History items={p.history} />
                  {hc.length > 0 && <aside className="lw-corr"><b>Corrected against the official print</b>{hc.map((c, i) => <p key={i}><del>{c.before}</del> <ins>{c.after}</ins> <span>{c.note} · {c.by}, {fmt(c.at)}</span></p>)}</aside>}
                </div>
              );
            }
            if (p.kind === "part") return <h3 key={p.eid} id={p.eid} className="lw-part"><span>Part {p.num}</span>{p.heading}</h3>;
            const corr = corrBy.get(p.eid) ?? [];
            return (
              <section key={p.eid} id={p.eid} className={`lw-art ${p.kind}`}>
                <header>
                  {p.kind === "preamble" || p.kind === "longtitle" ? <h4>{p.kind === "preamble" ? "Preamble" : "Long title"}</h4> : <h4><span className="lw-num">{p.parent === "sch" ? schLabel(p.num) : `${p.num}.`}</span>{p.heading}{p.parent !== "sch" && pointsBy.has(String(p.num)) && <span className="lw-flag" title={pointsBy.get(String(p.num))!.join("\n")}>{pointsBy.get(String(p.num))!.length} to check</span>}</h4>}
                  <span className="lw-art-tools">
                    <a href={`#${p.eid}`} className="lw-anchor" aria-label={`Link to ${unit(p.kind)} ${p.num ?? ""}`}>#</a>
                    <CiteButton cite={citeOf(p)} />
                    {(p.kind === "article" || p.kind === "section") && p.parent !== "sch" && <Link className="lw-cite lw-amend" href={`/law/${slug}/amend/${p.eid}${preview ? "?preview=1" : ""}`}>Amend</Link>}
                    {keeper && law.version.status !== "withdrawn" && <CorrectText slug={slug} versionId={law.version.id} eid={p.eid} title={p.kind === "preamble" ? "Preamble" : p.kind === "longtitle" ? "Long title" : `${kindWord(p.kind)} ${p.num}`} blocks={p.blocks} heading={p.heading} />}
                  </span>
                </header>
                <History items={p.history} />
                <Blocks eid={p.eid} blocks={p.blocks} />
                {corr.length > 0 && (
                  <aside className="lw-corr">
                    <b>Corrected against the official print</b>
                    {corr.map((c, i) => <p key={i}><del>{c.before}</del> <ins>{c.after}</ins> <span>{c.note} · {c.by}, {fmt(c.at)}</span></p>)}
                  </aside>
                )}
              </section>
            );
          })}
          <footer className="lw-colophon">
            <p>{law.work.title}, {law.version.asAtLabel.toLowerCase()}. Unofficial copy taken from {law.version.sourceName}. The authoritative text is the official print.</p>
            <p>Source file SHA-256: <code>{law.version.sourceSha256}</code> · Work identifier <code>{law.work.frbr}</code></p>
          </footer>
        </article>
      </div>
    </div>
  );
}

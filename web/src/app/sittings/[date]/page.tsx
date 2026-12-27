import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { sittingsList, ITEM_KIND_LABEL, OUTCOME_TEXT, PAPER_KIND_LABEL } from "@/lib/services/sittings";
import { HOUSE_STAGES, stageIndex, stageLabel } from "@/lib/domain";
import { PrintButton } from "@/app/business/brief/[slug]/PrintButton";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ date: string }> }): Promise<Metadata> {
  return { title: `Order Paper, ${(await params).date}` };
}
const ROUTINE = ["prayers", "announcements"];
const fmt = (s: string, o: Intl.DateTimeFormatOptions) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });

export default async function SittingPage({ params, searchParams }: { params: Promise<{ date: string }>; searchParams: Promise<{ view?: string }> }) {
  const [{ date }, sp] = await Promise.all([params, searchParams]);
  const all = await sittingsList({ publicOnly: true });
  const i = all.findIndex((r) => r.date === date);
  if (i < 0) notFound();
  const s = all[i], newer = all[i - 1], older = all[i + 1];
  const hasVotes = !!s.votesPublishedAt;
  const votes = hasVotes && sp.view !== "order";
  const business = s.items.filter((x) => !ROUTINE.includes(x.kind));
  const bills = s.items.filter((x) => x.bill);
  const n = (o: string) => business.filter((x) => x.outcome === o).length;
  const short = (d: string) => fmt(d, { weekday: "short", day: "numeric", month: "short" });
  return (
    <div className="opx opx-one">
      <nav className="opx-crumbs">
        <Link href="/sittings">← All sittings</Link>
        <span className="spacer" />
        {older && <Link href={`/sittings/${older.date}`}>‹ {short(older.date)}</Link>}
        {newer && <Link href={`/sittings/${newer.date}`}>{short(newer.date)} ›</Link>}
      </nav>
      <div className="opx-doc-grid">
        <div>
          {hasVotes && (
            <div className="opx-tabs" role="tablist">
              <Link role="tab" aria-selected={!votes} className={!votes ? "on" : ""} href={`/sittings/${date}?view=order`}>Order Paper</Link>
              <Link role="tab" aria-selected={votes} className={votes ? "on" : ""} href={`/sittings/${date}`}>Votes and Proceedings</Link>
            </div>
          )}
          <article className="op-sheet">
            <p className="op-house">Parliament of Ghana{s.meeting ? ` · ${s.meeting}` : ""}</p>
            <h1>{votes ? "Votes and Proceedings" : "Order Paper"}</h1>
            <p className="op-date">{fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}{s.status === "cancelled" ? " · Sitting cancelled" : s.status === "adjourned" ? " · Adjourned" : ""}</p>
            {votes && <p className="op-note">What the House did with each item on the Order Paper.</p>}
            <ol className="op-public">
              {s.items.map((it) => (
                <li key={it.id} className={ROUTINE.includes(it.kind) ? "routine" : ""}>
                  <span className="op-kind">{ITEM_KIND_LABEL[it.kind] ?? it.kind}</span>
                  <p className="op-title">{it.bill ? <Link href={`/bills/${it.bill.slug}`}>{it.title}</Link> : it.title}</p>
                  {it.detail && <p className="op-detail">{it.detail}</p>}
                  {votes && !ROUTINE.includes(it.kind) && <p className={`op-stamp ${it.outcome}`}>{OUTCOME_TEXT[it.outcome]}{it.outcomeNote ? <span>{it.outcomeNote}</span> : null}</p>}
                </li>
              ))}
            </ol>
            {s.papers.length > 0 && (<><h2 className="op-sub">Papers laid</h2><ul className="op-papers">{s.papers.map((p) => <li key={p.id}>{PAPER_KIND_LABEL[p.kind]}: {p.bill ? <Link href={`/bills/${p.bill.slug}`}>{p.title}</Link> : p.title} <span className="muted">· laid by {p.laidBy}</span></li>)}</ul></>)}
            <p className="op-foot">Published by the Office of the Clerk{hasVotes ? "" : ". The Votes and Proceedings follow after the sitting."}</p>
          </article>
        </div>

        <aside className="opx-side">
          <section className="panel">
            <h2 className="eyebrow">This sitting</h2>
            <dl className="opx-sum">
              <div><dd>{business.length}</dd><dt>items of business</dt></div>
              <div><dd>{bills.length}</dd><dt>bill{bills.length === 1 ? "" : "s"}</dt></div>
              {hasVotes ? <>
                <div><dd className="ok-t">{n("taken")}</dd><dt>taken</dt></div>
                <div><dd className={n("deferred") + n("not_reached") ? "warn-t" : ""}>{n("deferred") + n("not_reached")}</dd><dt>deferred or not reached</dt></div>
              </> : <div><dd>{s.papers.length}</dd><dt>papers laid</dt></div>}
            </dl>
            <div className="opx-docs-list">
              <span><i className="on">OP</i> Order Paper published</span>
              <span><i className={hasVotes ? "on" : ""}>V&amp;P</i> {hasVotes ? "Votes and Proceedings published" : "Votes and Proceedings to follow"}</span>
              <span><i className={s.hansardUrl ? "on" : ""}>H</i> {s.hansardUrl ? <a href={s.hansardUrl} rel="noreferrer">Read the Hansard ↗</a> : "Hansard not yet linked"}</span>
            </div>
            <PrintButton />
          </section>
          {bills.length > 0 && (
            <section className="panel">
              <h2 className="eyebrow">Bills on this paper</h2>
              {bills.map((it) => (
                <div key={it.id} className="opx-bill">
                  <Link href={`/bills/${it.bill!.slug}`} className="serif">{it.bill!.title}</Link>
                  <span className="opx-sub">Now at {stageLabel(it.bill!.stage)}: step {stageIndex(it.bill!.stage) + 1} of {HOUSE_STAGES.length}</span>
                  <span className="opx-step" aria-hidden>{HOUSE_STAGES.map((x, k) => <i key={x.label} className={k < stageIndex(it.bill!.stage) ? "done" : k === stageIndex(it.bill!.stage) ? "now" : ""} />)}</span>
                  <span className="opx-sub"><Link href={`/insights?bill=${it.bill!.slug}`}>Its record</Link>{it.bill!.stage === "consideration" ? <> · <Link href={`/bills/${it.bill!.slug}/marshalled`}>Marshalled amendments</Link></> : null}</span>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

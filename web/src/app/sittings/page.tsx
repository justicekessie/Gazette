import Link from "next/link";
import type { Metadata } from "next";
import { sittingsList, ITEM_KIND_LABEL, type SittingRow } from "@/lib/services/sittings";
import { publishedStatements } from "@/lib/services/business-committee";
import { DocPreview } from "@/components/DocEditor";
import { stageLabel } from "@/lib/domain";

export const metadata: Metadata = { title: "Order Paper" };
export const dynamic = "force-dynamic";

const d = (s: string) => new Date(s + "T00:00:00Z");
const fmt = (s: string, o: Intl.DateTimeFormatOptions) => d(s).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const long = (s: string) => fmt(s, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const ROUTINE = ["prayers", "announcements"];

/** What the House did with the substantive items of a sitting. */
function tally(s: SittingRow) {
  const items = s.items.filter((i) => !ROUTINE.includes(i.kind));
  const n = (o: string) => items.filter((i) => i.outcome === o).length;
  return { items: items.length, taken: n("taken"), deferred: n("deferred") + n("not_reached"), withdrawn: n("withdrawn") };
}
function DateBlock({ date, big }: { date: string; big?: boolean }) {
  return (
    <div className={`opx-date${big ? " big" : ""}`} aria-hidden>
      <span>{fmt(date, { weekday: "short" })}</span>
      <b>{fmt(date, { day: "numeric" })}</b>
      <span>{fmt(date, { month: "short" })}</span>
    </div>
  );
}

export default async function OrderPaper() {
  const [rows, statements] = await Promise.all([sittingsList({ publicOnly: true }), publishedStatements(1)]);
  const today = new Date().toISOString().slice(0, 10);
  const ahead = rows.filter((r) => r.date >= today && r.status !== "cancelled").reverse();
  const featured = ahead[0] ?? rows[0] ?? null;
  const upcoming = !!ahead[0];
  const months = new Map<string, SittingRow[]>();
  for (const r of rows) { const k = r.date.slice(0, 7); months.set(k, [...(months.get(k) ?? []), r]); }
  const billsTaken = new Set(rows.flatMap((r) => r.items.filter((i) => i.bill && i.outcome === "taken").map((i) => i.bill!.slug))).size;
  const statement = statements[0];
  return (
    <div className="opx">
      <header className="opx-head">
        <div>
          <div className="kicker">Order Paper · Parliament of Ghana</div>
          <h1>{upcoming ? <>Next sitting: {fmt(featured!.date, { weekday: "long", day: "numeric", month: "long" })}.</> : featured ? <>The House last sat on {fmt(featured.date, { weekday: "long", day: "numeric", month: "long" })}.</> : "No Order Paper yet."}</h1>
          <p className="dek">Each sitting’s Order Paper lists the business before the House. After the sitting, the Votes and Proceedings record what was done with each item. Both are published by the Office of the Clerk.</p>
        </div>
        <dl className="opx-figs">
          <div><dd>{ahead.length}</dd><dt>coming sitting{ahead.length === 1 ? "" : "s"}</dt></div>
          <div><dd>{rows.length - ahead.length}</dd><dt>sittings on record</dt></div>
          <div><dd>{billsTaken}</dd><dt>bill{billsTaken === 1 ? "" : "s"} taken</dt></div>
        </dl>
      </header>

      {featured && (
        <section className="opx-feature">
          <div className="opx-feature-side">
            <span className="opx-tag">{upcoming ? "Next sitting" : "Latest sitting"}</span>
            <DateBlock date={featured.date} big />
            <p className="opx-meeting">{featured.meeting || "Sitting of Parliament"}</p>
            <p className="opx-status">{featured.status === "cancelled" ? "Sitting cancelled" : featured.votesPublishedAt ? "Votes and Proceedings published" : upcoming ? "Order Paper published" : "Votes and Proceedings to follow"}</p>
            <Link className="btn primary" href={`/sittings/${featured.date}`}>{featured.votesPublishedAt ? "Read what was done" : "Read the Order Paper"}</Link>
          </div>
          <ol className="opx-preview">
            {featured.items.map((it, i) => (
              <li key={it.id} className={ROUTINE.includes(it.kind) ? "routine" : ""}>
                <span className="n">{i + 1}</span>
                <div>
                  <span className="opx-kind">{ITEM_KIND_LABEL[it.kind] ?? it.kind}</span>
                  <p>{it.bill ? <Link href={`/bills/${it.bill.slug}`}>{it.title}</Link> : it.title}</p>
                  {it.bill && <span className="opx-sub">Now at {stageLabel(it.bill.stage)}</span>}
                </div>
                {featured.votesPublishedAt && !ROUTINE.includes(it.kind) && <span className={`opx-out ${it.outcome}`}>{it.outcome === "taken" ? "Taken" : it.outcome === "deferred" ? "Deferred" : it.outcome === "not_reached" ? "Not reached" : it.outcome === "withdrawn" ? "Withdrawn" : ""}</span>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="opx-grid">
        <section>
          <div className="np-head"><h2>The sitting calendar</h2><span>Every published Order Paper</span></div>
          {rows.length ? [...months].map(([m, list]) => (
            <div key={m} className="opx-month">
              <h3>{fmt(m + "-01", { month: "long", year: "numeric" })}</h3>
              {list.map((r) => {
                const t = tally(r), bills = r.items.filter((i) => i.bill);
                const future = r.date >= today;
                return (
                  <Link key={r.id} href={`/sittings/${r.date}`} className={`opx-row${r.status === "cancelled" ? " off" : ""}`}>
                    <DateBlock date={r.date} />
                    <div className="opx-row-main">
                      <b>{bills.length ? bills.map((i) => i.title).join(" · ") : `${t.items} item${t.items === 1 ? "" : "s"} of business`}</b>
                      <span>{r.meeting || "Sitting"}{r.status === "cancelled" ? " · cancelled" : ""}{r.papers.length ? ` · ${r.papers.length} paper${r.papers.length === 1 ? "" : "s"} laid` : ""}</span>
                    </div>
                    <div className="opx-row-end">
                      {r.votesPublishedAt
                        ? <span className="opx-tally">{t.taken} taken{t.deferred ? ` · ${t.deferred} deferred` : ""}{t.withdrawn ? ` · ${t.withdrawn} withdrawn` : ""}</span>
                        : <span className="opx-tally muted">{future ? "Order Paper" : "Votes to follow"}</span>}
                      <span className="opx-docs"><i className="on" title="Order Paper">OP</i><i className={r.votesPublishedAt ? "on" : ""} title="Votes and Proceedings">V&amp;P</i><i className={r.hansardUrl ? "on" : ""} title="Hansard">H</i></span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )) : <p className="rec-empty">No Order Paper has been published yet.</p>}
        </section>

        <aside className="opx-side">
          {statement && (
            <section className="panel">
              <h2 className="eyebrow">Business statement</h2>
              <p className="panel-sub" style={{ marginTop: -4 }}>Week beginning {fmt(statement.weekOf, { day: "numeric", month: "long" })}. Agreed by the Business Committee.</p>
              <details className="opx-stmt"><summary>Read the statement</summary><DocPreview body={statement.body} /></details>
            </section>
          )}
          <section className="panel dark">
            <h2 className="eyebrow">Three papers for every sitting</h2>
            <dl className="opx-explain">
              <div><dt><i className="on">OP</i> Order Paper</dt><dd>Before the sitting: the business the House will take, in order.</dd></div>
              <div><dt><i className="on">V&amp;P</i> Votes and Proceedings</dt><dd>After the sitting: what was done with each item, which bill moved to which stage.</dd></div>
              <div><dt><i className="on">H</i> Hansard</dt><dd>The Official Report: every word spoken in the House.</dd></div>
            </dl>
          </section>
          <section className="panel">
            <h2 className="eyebrow">Also from the House</h2>
            <ul className="opx-links">
              <li><Link href="/rulings">Rulings from the Chair</Link></li>
              <li><Link href="/insights">The parliamentary record of each bill</Link></li>
              <li><Link href="/record">The official record</Link></li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

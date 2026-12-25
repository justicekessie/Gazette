import Link from "next/link";
import type { Metadata } from "next";
import { sittingsList } from "@/lib/services/sittings";
import { publishedStatements } from "@/lib/services/business-committee";
import { DocPreview } from "@/components/DocEditor";

export const metadata: Metadata = { title: "Sittings of Parliament" };
export const dynamic = "force-dynamic";

const long = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default async function Sittings() {
  const [rows, statements] = await Promise.all([sittingsList({ publicOnly: true }), publishedStatements(1)]);
  const today = new Date().toISOString().slice(0, 10);
  const ahead = rows.filter((r) => r.date >= today).reverse(), past = rows.filter((r) => r.date < today);
  const Row = ({ r }: { r: (typeof rows)[number] }) => {
    const bills = r.items.filter((i) => i.bill);
    return (
      <Link href={`/sittings/${r.date}`} className="sitting-card">
        <span className="kicker" style={{ margin: 0 }}>{r.meeting || "Sitting"}{r.status === "cancelled" ? " · cancelled" : ""}</span>
        <b className="serif">{long(r.date)}</b>
        <span className="muted">{bills.length ? bills.map((i) => i.title).join(" · ") : `${r.items.length} items of business`}</span>
        <span className="sc-flags"><span className="st settled">Order Paper</span>{r.votesPublishedAt && <span className="st amended">Votes and Proceedings</span>}{r.hansardUrl && <span className="st">Hansard</span>}</span>
      </Link>
    );
  };
  return (
    <div className="howto">
      <header className="ideas-head">
        <div>
          <div className="kicker">Sittings of Parliament</div>
          <h1>The House’s business, day by day</h1>
          <p className="dek">Each sitting’s Order Paper lists the business before the House. Once the sitting is over, the Votes and Proceedings record what was done. Published by the Office of the Clerk.</p>
        </div>
      </header>
      {statements[0] && <section className="rec-sec"><div className="np-head"><h2>Business statement</h2><span>Week beginning {new Date(statements[0].weekOf + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}</span></div><div className="panel"><DocPreview body={statements[0].body} /></div></section>}
      <section className="rec-sec"><div className="np-head"><h2>Coming up</h2><span>{ahead.length} sitting{ahead.length === 1 ? "" : "s"}</span></div>
        {ahead.length ? <div className="sitting-cards">{ahead.map((r) => <Row key={r.id} r={r} />)}</div> : <p className="rec-empty">No Order Paper has been published for a coming sitting yet.</p>}
      </section>
      <section className="rec-sec"><div className="np-head"><h2>Earlier sittings</h2><span>{past.length}</span></div>
        {past.length ? <div className="sitting-cards">{past.map((r) => <Row key={r.id} r={r} />)}</div> : <p className="rec-empty">No earlier sittings are on record.</p>}
      </section>
    </div>
  );
}

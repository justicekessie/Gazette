import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { sittingsList, ITEM_KIND_LABEL, OUTCOME_TEXT, PAPER_KIND_LABEL } from "@/lib/services/sittings";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ date: string }> }): Promise<Metadata> {
  return { title: `Order Paper, ${(await params).date}` };
}

export default async function SittingPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  const s = (await sittingsList({ publicOnly: true })).find((r) => r.date === date);
  if (!s) notFound();
  const long = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const votes = !!s.votesPublishedAt;
  return (
    <div className="howto op-doc">
      <div className="op-sheet">
        <p className="op-house">Parliament of Ghana{s.meeting ? ` · ${s.meeting}` : ""}</p>
        <h1>{votes ? "Votes and Proceedings" : "Order Paper"}</h1>
        <p className="op-date">{long}{s.status === "cancelled" ? " · Sitting cancelled" : s.status === "adjourned" ? " · Adjourned" : ""}</p>
        {votes && <p className="op-note">This record shows what the House did with each item on the Order Paper.</p>}
        <ol className="op-public">
          {s.items.map((it) => (
            <li key={it.id}>
              <span className="op-kind">{ITEM_KIND_LABEL[it.kind] ?? it.kind}</span>
              <p className="op-title">{it.bill ? <Link href={`/bills/${it.bill.slug}`}>{it.title}</Link> : it.title}</p>
              {it.detail && <p className="op-detail">{it.detail}</p>}
              {votes && it.kind !== "prayers" && it.kind !== "announcements" && <p className={`op-outcome ${it.outcome}`}>{OUTCOME_TEXT[it.outcome]}{it.outcomeNote ? `. ${it.outcomeNote}` : ""}</p>}
            </li>
          ))}
        </ol>
        {s.papers.length > 0 && (<><h2 className="eyebrow" style={{ marginTop: 24 }}>Papers laid</h2><ul className="op-papers">{s.papers.map((p) => <li key={p.id}>{PAPER_KIND_LABEL[p.kind]}: {p.bill ? <Link href={`/bills/${p.bill.slug}`}>{p.title}</Link> : p.title} · laid by {p.laidBy}</li>)}</ul></>)}
        <p className="op-foot">{s.hansardUrl ? <><a href={s.hansardUrl} rel="noreferrer">Read the Official Report (Hansard) ↗</a> · </> : null}<Link href="/sittings">All sittings</Link> · Published by the Office of the Clerk{votes ? "" : ". The Votes and Proceedings follow after the sitting."}</p>
      </div>
    </div>
  );
}

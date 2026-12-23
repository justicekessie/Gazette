import Link from "next/link";
import { homeBills } from "@/lib/queries";
import { records, publishable } from "@/lib/records";
import { audiences, rankClauses } from "@/lib/guide";

export const dynamic = "force-dynamic";
function Evidence({ row }: { row: { source: string; reviewer: string; date: string } }) {
  return (
    <small>
      {" "}
      <a href={row.source} rel="noreferrer">
        Source ↗
      </a>{" "}
      · Reviewed by {row.reviewer} · {row.date}
    </small>
  );
}
export default async function Insights({
  searchParams,
}: {
  searchParams: Promise<{ bill?: string; member?: string; clause?: string }>;
}) {
  const [q, bills, data] = await Promise.all([searchParams, homeBills(), records()]);
  const b = bills.find((x) => x.slug === q.bill) ?? bills[0];
  const clause = b?.clauses.find((c) => c.key === q.clause) ?? b?.clauses[0];
  const match = (r: { slug: string; version: string }) => r.slug === b?.slug && r.version === b?.version;
  const rows = data.opinions.filter((r) => match(r) && r.key === clause?.key && publishable(r));
  const member = typeof q.member === "string" ? q.member.trim().toLowerCase() : "";
  const votes = data.votes.filter((r) => match(r) && (r.member + " " + r.constituency).toLowerCase().includes(member));
  return (
    <main className="page insights">
      <Link href="/">← All bills</Link>
      <h1>Parliamentary record</h1>
      <p>Follow a bill from publication to a recorded vote. Missing records do not indicate absence or opposition.</p>
      {b && (
        <>
          <form>
            <select aria-label="Bill" name="bill" defaultValue={b.slug}>
              {bills.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.title}
                </option>
              ))}
            </select>{" "}
            <button className="btn primary">View record</button>
          </form>
          <h2>
            <Link href={"/bills/" + b.slug}>
              {b.title} · v{b.version}
            </Link>
          </h2>
          {data.publications.filter(match).map((r) => (
            <p key={r.reference}>
              {r.title} · {r.reference}
              <Evidence row={r} />
            </p>
          ))}
          <section className="guide">
            <h2>Impact screening</h2>
            <p>Potentially relevant provisions by topic. Check the original wording before drawing conclusions.</p>
            {Object.entries(audiences)
              .slice(1)
              .map(([label, terms]) => {
                const hits = rankClauses(b.clauses, "", terms);
                return (
                  <details key={label}>
                    <summary>
                      {label} · {hits.length} matches
                    </summary>
                    {!hits.length && "No matching terms. Indirect effects may still exist."}
                    {hits.map((c) => (
                      <p key={c.key}>
                        <Link href={"/bills/" + b.slug + "?clause=" + encodeURIComponent(c.key)}>
                          {c.num}. {c.heading}
                        </Link>{" "}
                        — {c.text.slice(0, 300)}
                        {c.text.length > 300 ? "…" : ""}
                      </p>
                    ))}
                  </details>
                );
              })}
          </section>
          <section className="guide">
            <h2>Constituency opinion</h2>
            <form>
              <input type="hidden" name="bill" value={b.slug} />
              <select name="clause" aria-label="Clause" defaultValue={clause?.key}>
                {b.clauses.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.num}. {c.heading}
                  </option>
                ))}
              </select>
              <button className="btn">Show results</button>
            </form>
            <p>
              Voluntary responses by constituency. Groups of fewer than ten are withheld. These are not representative
              polls.
            </p>
            {rows.length ? (
              <>
                <svg
                  viewBox="0 0 300 400"
                  role="img"
                  aria-label="Geographic plot of constituency support, north up"
                  style={{ maxWidth: 350, background: "#eef5f2" }}
                >
                  <text x="12" y="22">
                    ↑ N
                  </text>
                  {rows.map((r, i) => (
                    <g
                      key={r.constituency}
                      transform={"translate(" + (24 + (r.lon + 4) * 41) + " " + (373 - (r.lat - 4) * 42) + ")"}
                    >
                      <title>{r.constituency}</title>
                      <circle r="10" fill={r.support > r.oppose ? "#17654b" : "#764719"} />
                      <text textAnchor="middle" fill="white" fontSize="10" y="3">
                        {i + 1}
                      </text>
                    </g>
                  ))}
                </svg>
                <ol>
                  {rows.map((r) => (
                    <li key={r.constituency}>
                      {r.constituency} · {r.support} support · {r.oppose} oppose · {r.unsure} unsure
                      <Evidence row={r} />
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p>No publishable constituency figures for this clause.</p>
            )}
          </section>
          <section className="guide">
            <h2>MP voting record</h2>
            <form>
              <input type="hidden" name="bill" value={b.slug} />
              <input
                name="member"
                aria-label="MP or constituency"
                defaultValue={member}
                placeholder="MP or constituency"
              />
              <button className="btn">Search</button>
            </form>
            {!votes.length && <p>No matching reviewed division records.</p>}
            {votes.map((r, i) => (
              <p key={i}>
                <b>{r.member}</b> · {r.constituency} · {r.division} · {r.vote}
                <Evidence row={r} />
              </p>
            ))}
          </section>
        </>
      )}
      <section className="guide">
        <h2>Reference library</h2>
        {!data.acts.length && <p>No reviewed texts loaded. Demo excerpts are excluded.</p>}
        {data.acts.map((r) => (
          <details key={r.citation}>
            <summary>
              {r.citation} · {r.title}
            </summary>
            <Evidence row={r} />
            <p style={{ whiteSpace: "pre-wrap" }}>{r.text}</p>
          </details>
        ))}
      </section>
    </main>
  );
}

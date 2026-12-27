import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { marshalledList } from "@/lib/services/sittings";
import { OUTCOME_LABEL, stageLabel } from "@/lib/domain";
import { Diff } from "@/components/Diff";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Marshalled list of amendments" };

export default async function Marshalled({ params }: { params: Promise<{ slug: string }> }) {
  const m = await marshalledList((await params).slug);
  if (!m) notFound();
  return (
    <div className="howto op-doc">
      <div className="op-sheet">
        <p className="op-house">Parliament of Ghana · Consideration Stage</p>
        <h1>Marshalled list of amendments</h1>
        <p className="op-date"><Link href={`/bills/${m.slug}`}>{m.title}</Link> · {m.committee || "Committee"} · now at {stageLabel(m.stage)}</p>
        <p className="op-note">The committee’s recommended amendments, in clause order, for the House to consider. Each was decided at a committee sitting with a public reason.</p>
        {m.items.length ? (
          <ol className="mar-list">
            {m.items.map((it, i) => (
              <li key={it.code}>
                <div className="mar-head"><b>{i + 1}. Clause {it.num}, {it.heading}</b><span>{it.code} · {OUTCOME_LABEL[it.outcome]}{it.sitting ? ` · committee sitting ${it.sitting}` : ""}</span></div>
                <p className="mar-title">{it.title}</p>
                {it.oldText && it.newText ? <Diff from={it.oldText} to={it.newText} className="diff mar-diff" /> : <p className="serif">{it.newText}</p>}
                <p className="mar-reason"><b>Reason:</b> {it.reason}</p>
              </li>
            ))}
          </ol>
        ) : <p className="rec-empty">The committee has not adopted any amendment to this bill.</p>}
      </div>
    </div>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { rulebook } from "@/lib/services/settings";
import { transparencyReport } from "@/lib/services/moderation";
import { DocPreview } from "@/components/DocEditor";
import { categoryOf, editionChanges, shapeRules } from "@/lib/rules-shape";
import { fmtNum } from "@/lib/text";

export const metadata: Metadata = { title: "Moderation rules" };
export const dynamic = "force-dynamic";

const fmt = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const TONE_MARK: Record<string, string> = { remove: "✕", return: "↺", keep: "✓", rights: "§", plain: "•" };
const FLOW = [
  ["You write", "A proposal or reply on a clause."],
  ["Screening", "A machine may hold it for a person to look at. It never removes anything."],
  ["A moderator decides", "Publish it, send it back for you to fix, or remove it, always with the rule and a reason."],
  ["You can appeal", "Once. A different moderator decides, and the outcome is counted in the transparency report."],
];

export default async function Rules({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  const [all, month] = await Promise.all([rulebook(), transparencyReport()]);
  const shown = all.find((r) => String(r.version) === v) ?? all[0];
  const current = shown === all[0];
  const prev = all.find((r) => r.version === shown.version - 1);
  const changes = prev ? editionChanges(prev.body, shown.body) : null;
  const { lead, sections } = shapeRules(shown.body);
  const used = (term: string | null, tone: string) => {
    const c = term ? categoryOf(term) : null;
    if (!c || !current) return null;
    const n = (tone === "return" ? month.returnedByCategory : month.removedByCategory)[c] ?? 0;
    return `${fmtNum(n)} ${tone === "return" ? "returned" : "removed"} this month`;
  };
  const decided = month.published + month.removed + month.returned;
  return (
    <div className="ru">
      <header className="ru-head">
        <div>
          <div className="kicker">Moderation rules · edition {shown.version}{current ? ", in force" : ", replaced"}</div>
          <h1>What we take down, and what we never do.</h1>
          <p className="dek">Every moderator works to these rules, and every removal names the one it broke. Each edition is kept, so you can see what changed and when.</p>
        </div>
        <div className="ru-seal" aria-hidden>
          <span>Edition</span><b>{shown.version}</b><span>{shown.publishedAt ? fmt(shown.publishedAt) : "First edition"}</span>
        </div>
      </header>

      {!current && <div className="ru-old" role="status">You are reading edition {shown.version}, which has been replaced. <Link href="/rules">Read the rules in force (edition {all[0].version})</Link>.</div>}

      <ol className="ru-flow" aria-label="What happens to what you write">
        {FLOW.map(([t, d], i) => <li key={t}><span className="ru-n">{i + 1}</span><b>{t}</b><p>{d}</p></li>)}
      </ol>

      <div className="ru-grid">
        <div>
          {lead.length > 0 && <div className="ru-lead">{lead.map((l, i) => <p key={i}>{l}</p>)}</div>}
          {sections.length ? sections.map((s) => (
            <section key={s.heading} className={`ru-sec ${s.tone}`}>
              <h2><span className="ru-mark" aria-hidden>{TONE_MARK[s.tone]}</span>{s.heading}</h2>
              {s.intro.map((p, i) => <p key={i} className="ru-intro">{p}</p>)}
              {s.items.length > 0 && (
                <ul className={s.items.some((x) => x.term) ? "ru-cards" : "ru-list"}>
                  {s.items.map((it, i) => {
                    const n = used(it.term, s.tone);
                    return it.term
                      ? <li key={i}><b>{it.term}</b><p>{it.text.charAt(0).toUpperCase() + it.text.slice(1)}</p>{n && <span className="ru-used">{n}</span>}</li>
                      : <li key={i}>{it.text}</li>;
                  })}
                </ul>
              )}
            </section>
          )) : <article className="panel"><DocPreview body={shown.body} /></article>}
        </div>

        <aside className="ru-side">
          <section className="panel dark">
            <h2 className="eyebrow">The rules in use this month</h2>
            <dl className="ru-figs">
              <div><dd>{fmtNum(month.published)}</dd><dt>published</dt></div>
              <div><dd>{fmtNum(month.returned)}</dd><dt>sent back to fix</dt></div>
              <div><dd>{fmtNum(month.removed)}</dd><dt>removed</dt></div>
              <div><dd>{fmtNum(month.overturned)}</dd><dt>restored on appeal</dt></div>
            </dl>
            {decided > 0 && <div className="ru-bar" aria-label="Share of decisions">
              <i className="pub" style={{ flex: month.published }} /><i className="ret" style={{ flex: month.returned }} /><i className="rem" style={{ flex: month.removed }} />
            </div>}
            <Link href="/transparency" className="ru-link">The full transparency report →</Link>
          </section>

          <section className="panel">
            <h2 className="eyebrow">Editions</h2>
            <ol className="ru-eds">{all.map((r) => (
              <li key={r.version} className={r === shown ? "on" : ""}>
                <Link href={r === all[0] ? "/rules" : `/rules?v=${r.version}`}><b>Edition {r.version}</b>{r === all[0] ? <em>in force</em> : null}</Link>
                <span>{[r.publishedAt ? fmt(r.publishedAt) : null, r.note].filter(Boolean).join(" · ")}</span>
              </li>
            ))}</ol>
          </section>

          {changes && (changes.added.length > 0 || changes.removed.length > 0) && (
            <section className="panel">
              <h2 className="eyebrow">What changed from edition {prev!.version}</h2>
              <ul className="ru-diff">
                {changes.added.map((l, i) => <li key={`a${i}`} className="add"><span>Added</span>{l}</li>)}
                {changes.removed.map((l, i) => <li key={`r${i}`} className="del"><span>Removed</span>{l}</li>)}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

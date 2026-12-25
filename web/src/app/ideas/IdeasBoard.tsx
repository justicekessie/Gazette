"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { IdeaItem } from "@/lib/services/house";
import { fmtDate } from "@/lib/text";
import { adoptIdeaAction, closeIdeaAction, fileIdeaAction } from "@/app/house-actions";
import { useToast } from "@/components/Toaster";

const FILTERS = [["open", "Open ideas"], ["adopted", "Adopted by an MP"], ["mine", "My ideas"]] as const;

export function IdeasBoard({ ideas, filter, signedIn, canFile, canAdopt, canModerate, counts }: { ideas: IdeaItem[]; filter: string; signedIn: boolean; canFile: boolean; canAdopt: boolean; canModerate: boolean; counts: { open: number; adopted: number; mine: number } }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({ title: "", problem: "", proposal: "", tags: "" });
  const [adopting, setAdopting] = useState<string | null>(null);
  const [billTitle, setBillTitle] = useState("");

  const file = () => start(async () => {
    const r = await fileIdeaAction(form);
    if (!r.ok) return toast(r.error, "info");
    toast("Idea filed. MPs can now see it.");
    setForm({ title: "", problem: "", proposal: "", tags: "" });
    router.refresh();
  });
  const adopt = (id: string) => start(async () => {
    const r = await adoptIdeaAction(id, billTitle);
    if (!r.ok) return toast(r.error, "info");
    toast("Draft started. The idea’s author has been told.");
    router.push(`/drafts/${r.data.slug}`);
  });
  const [closing, setClosing] = useState<string | null>(null);
  const [closeReason, setCloseReason] = useState("");
  const close = (i: IdeaItem, reason = "") => {
    start(async () => { const r = await closeIdeaAction(i.id, reason); if (!r.ok) return toast(r.error, "info"); toast(i.mine ? "Idea withdrawn" : "Idea closed"); router.refresh(); });
  };

  const count = { open: counts.open, adopted: counts.adopted, mine: counts.mine } as Record<string, number>;
  return (
    <div className="ideas">
      <header className="ideas-head">
        <div>
          <div className="kicker">Bill ideas</div>
          <h1>Laws Ghanaians want written</h1>
          <p className="dek">Anyone can suggest a law. Only an MP can introduce a private member’s bill, so a verified MP can adopt an idea here and start drafting it. Whoever filed the idea stays credited. An idea is not a bill and has no legal effect.</p>
        </div>
        <dl className="figures">
          <div><dt>open ideas</dt><dd>{counts.open}</dd></div>
          <div className="green"><dt>adopted by an MP</dt><dd>{counts.adopted}</dd></div>
        </dl>
      </header>

      <ol className="idea-path" aria-label="How an idea becomes a bill">
        {[["You file an idea", "The problem, and what the law should do."], ["An MP adopts it", "It becomes a private member’s draft, with you credited."], ["Drafting and consultation", "Sponsors write the text and open it to citizens."], ["The Speaker decides", "If approved, it is gazetted and goes before the House."]].map(([t, d], i) => (
          <li key={t}><span>{i + 1}</span><b>{t}</b><small>{d}</small></li>
        ))}
      </ol>

      <div className="ideas-grid">
        <section aria-label="Ideas">
          <div className="desk-tabs" role="tablist">
            {FILTERS.filter(([k]) => k !== "mine" || signedIn).map(([k, l]) => (
              <Link key={k} role="tab" aria-selected={filter === k} className={`desk-tab ${filter === k ? "on" : ""}`} href={k === "open" ? "/ideas" : `/ideas?show=${k}`}>{l} <span className="faint">{count[k]}</span></Link>
            ))}
          </div>
          {ideas.length ? ideas.map((i) => (
            <article key={i.id} className={`idea ${i.status}`}>
              <div className="idea-meta">
                <span className={`st ${i.status === "adopted" ? "amended" : i.status === "closed" ? "settled" : "debated"}`}>{i.status === "adopted" ? "Adopted" : i.status === "closed" ? "Closed" : "Open"}</span>
                {i.tags.map((t) => <span key={t} className="idea-tag">{t}</span>)}
                <span className="spacer" /><span>{i.author} · {fmtDate(i.createdAt)}</span>
              </div>
              <h2>{i.title}</h2>
              <div className="idea-cols">
                <div><h3 className="eyebrow">The problem</h3><p>{i.problem}</p></div>
                <div><h3 className="eyebrow">What the law should do</h3><p>{i.proposal}</p></div>
              </div>
              {i.status === "adopted" && (
                <p className="idea-adopted">Adopted by <b>{i.adoptedBy}</b>{i.bill ? <> as <Link href={`/bills/${i.bill.slug}`}>{i.bill.title}</Link> ({i.bill.stage})</> : <> · draft in preparation ({i.adoptedStage}), not yet public</>}.</p>
              )}
              {i.status === "open" && (canAdopt || i.mine || canModerate) && (
                <div className="idea-actions">
                  {canAdopt && (adopting === i.id ? (
                    <>
                      <input aria-label="Bill title" placeholder={`${i.title} Bill`} value={billTitle} onChange={(e) => setBillTitle(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
                      <button className="btn primary sm" disabled={pending} onClick={() => adopt(i.id)}>Start draft</button>
                      <button className="btn sm" onClick={() => setAdopting(null)}>Cancel</button>
                    </>
                  ) : <button className="btn primary sm" onClick={() => { setAdopting(i.id); setBillTitle(""); }}>Adopt as a draft bill</button>)}
                  <span className="spacer" />
                  {i.mine ? <button className="btn sm" disabled={pending} onClick={() => close(i)}>Withdraw</button>
                    : canModerate && (closing === i.id ? (
                      <><input aria-label="Reason for closing" placeholder="Reason, shown to the author" value={closeReason} onChange={(e) => setCloseReason(e.target.value)} style={{ minWidth: 220 }} />
                        <button className="btn danger sm" disabled={pending} onClick={() => close(i, closeReason)}>Close idea</button></>
                    ) : <button className="btn sm" onClick={() => { setClosing(i.id); setCloseReason(""); }}>Close</button>)}
                </div>
              )}
            </article>
          )) : (
            <div className="ideas-empty">
              <h2>{filter === "mine" ? "You haven’t filed any ideas yet." : filter === "adopted" ? "No idea has been adopted yet." : "No open ideas yet."}</h2>
              <p>{filter === "adopted" ? "When an MP adopts an idea, it appears here with the draft it became." : "What problem should a new law fix? Describe it in a few sentences: MPs read these ideas when deciding what to draft."}</p>
              {filter !== "adopted" && canFile && <a className="btn" href="#i-title">Suggest a law</a>}
            </div>
          )}
        </section>

        <aside className="idea-form panel">
          <h2>Suggest a law</h2>
          {!signedIn ? <p className="panel-sub"><Link href="/signin?next=/ideas">Sign in</Link> to file an idea. Every idea comes from a verified person.</p>
            : !canFile ? <p className="panel-sub">Officials stay neutral, so they can’t file bill ideas.</p> : (
            <form onSubmit={(e) => { e.preventDefault(); file(); }}>
              <p className="panel-sub">Your idea is public under your display name. Leave out phone numbers, emails and links.</p>
              <div className="field"><label htmlFor="i-title">Title</label><input id="i-title" type="text" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Free sanitary pads in public schools" /></div>
              <div className="field"><label htmlFor="i-problem">The problem</label><textarea id="i-problem" value={form.problem} onChange={(e) => setForm({ ...form, problem: e.target.value })} placeholder="What is going wrong today, and who does it affect?" /></div>
              <div className="field"><label htmlFor="i-proposal">What the law should do</label><textarea id="i-proposal" value={form.proposal} onChange={(e) => setForm({ ...form, proposal: e.target.value })} placeholder="What should change? Who would do what?" /></div>
              <div className="field"><label htmlFor="i-tags">Topics <span className="faint" style={{ fontWeight: 400 }}>optional, separated by commas</span></label><input id="i-tags" type="text" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Education, Health" /></div>
              <button className="btn primary" style={{ width: "100%", marginTop: 16, height: 40 }} disabled={pending}>File idea</button>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}

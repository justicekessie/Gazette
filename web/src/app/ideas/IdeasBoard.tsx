"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { IdeaItem } from "@/lib/services/house";
import { fmtDate } from "@/lib/text";
import { adoptIdeaAction, closeIdeaAction, fileIdeaAction } from "@/app/house-actions";
import { useToast } from "@/components/Toaster";

const FILTERS = [["open", "Open ideas"], ["adopted", "Adopted by an MP"], ["mine", "My ideas"]] as const;

export function IdeasBoard({ ideas, filter, signedIn, canFile, canAdopt, canModerate }: { ideas: IdeaItem[]; filter: string; signedIn: boolean; canFile: boolean; canAdopt: boolean; canModerate: boolean }) {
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

  return (
    <div className="page">
      <h1>Bill ideas</h1>
      <p className="muted" style={{ maxWidth: 760 }}>Anyone can suggest a law Ghana needs. Only an MP can introduce a private member’s bill, so a verified MP can adopt an idea here and start drafting it. The person who filed the idea stays credited. An idea is not a bill and has no legal effect.</p>
      <div className="ideas-grid">
        <div>
          <div className="sort" style={{ marginBottom: 14 }} role="tablist">
            {FILTERS.filter(([k]) => k !== "mine" || signedIn).map(([k, l]) => <Link key={k} role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} href={k === "open" ? "/ideas" : `/ideas?show=${k}`} style={{ flex: 1, textAlign: "center" }}>{l}</Link>)}
          </div>
          {ideas.length ? ideas.map((i) => (
            <article key={i.id} className="card idea-card">
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                <span className={`pill ${i.status === "adopted" ? "green" : i.status === "closed" ? "outline" : "blue"}`}>{i.status === "adopted" ? "Adopted" : i.status === "closed" ? "Closed" : "Open"}</span>
                {i.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                <span className="spacer" /><span className="faint" style={{ fontSize: 12 }}>{i.author} · {fmtDate(i.createdAt)}</span>
              </div>
              <h3>{i.title}</h3>
              <div className="idea-part"><b>The problem</b>{i.problem}</div>
              <div className="idea-part"><b>What the law should do</b>{i.proposal}</div>
              {i.status === "adopted" && (
                <div className="faint" style={{ fontSize: 13, marginTop: 8 }}>Adopted by <b>{i.adoptedBy}</b>{i.bill ? <> as <Link href={`/bills/${i.bill.slug}`}>{i.bill.title}</Link> ({i.bill.stage})</> : <> · draft in preparation ({i.adoptedStage}), not yet public</>}.</div>
              )}
              {i.status === "open" && (
                <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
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
          )) : <div className="empty">{filter === "mine" ? "You haven’t filed any ideas yet." : filter === "adopted" ? "No ideas have been adopted yet." : "No open ideas yet. Be the first."}</div>}
        </div>
        <aside className="card" style={{ padding: "14px 16px" }}>
          <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>Suggest a law</h2>
          {!signedIn ? <p className="muted" style={{ fontSize: 13.5 }}><Link href="/signin?next=/ideas">Sign in with your Ghana Card</Link> to file an idea.</p>
            : !canFile ? <p className="muted" style={{ fontSize: 13.5 }}>Officials stay neutral, so they can’t file bill ideas.</p> : (
            <form onSubmit={(e) => { e.preventDefault(); file(); }}>
              <p className="faint" style={{ fontSize: 12.5, margin: "0 0 8px" }}>Your idea is public under your display name. Leave out phone numbers, emails and links.</p>
              <div className="field"><label htmlFor="i-title">Title</label><input id="i-title" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Free sanitary pads in public schools" /></div>
              <div className="field"><label htmlFor="i-problem">The problem</label><textarea id="i-problem" value={form.problem} onChange={(e) => setForm({ ...form, problem: e.target.value })} placeholder="What is going wrong today, and who does it affect?" /></div>
              <div className="field"><label htmlFor="i-proposal">What the law should do</label><textarea id="i-proposal" value={form.proposal} onChange={(e) => setForm({ ...form, proposal: e.target.value })} placeholder="What should change? Who would do what?" /></div>
              <div className="field"><label htmlFor="i-tags">Topics <span className="faint" style={{ fontWeight: 400 }}>(optional, comma separated)</span></label><input id="i-tags" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Education, Health" /></div>
              <button className="btn primary" style={{ width: "100%" }} disabled={pending}>File idea</button>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { BillView } from "@/lib/queries";
import { LIMITS, REPLY_MAX_DEPTH } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { replyAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toaster";

type Proposal = BillView["proposals"][number];

export interface ThreadActions {
  slug: string;
  canAct: boolean;
  signedIn: boolean;
  pending: boolean;
  onSupport: (p: Proposal) => void;
  onReport: (p: Proposal) => void;
  onFix: (p: Proposal) => void;
  onAppeal: (p: Proposal) => void;
  onNeedSignIn: () => void;
  ago: (iso: string) => string;
}

/** Count of replies below a proposal, at any depth, that the viewer can see. */
export function countReplies(children: Map<string, Proposal[]>, id: string): number {
  return (children.get(id) ?? []).reduce((n, c) => n + 1 + countReplies(children, c.id), 0);
}

function ReplyBox({ parent, a, onDone }: { parent: Proposal; a: ThreadActions; onDone: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="reply-box">
      <textarea autoFocus value={text} maxLength={LIMITS.replyMax} onChange={(e) => setText(e.target.value)} placeholder="Add to the discussion. Keep it about the clause." aria-label="Your reply" />
      {error && <div className="err" role="alert">{error}</div>}
      <div className="row"><button className="btn sm primary" disabled={pending || text.trim().length < LIMITS.replyMin} onClick={() => start(async () => {
        const r = await replyAction(parent.id, text, a.slug);
        if (!r.ok) return setError(r.error);
        setText(""); onDone(); router.refresh();
        toast(r.data.held ? "Sent. A moderator will review it before it appears publicly." : "Reply posted", r.data.held ? "info" : "check");
      })}>Reply</button><button className="btn sm ghost" onClick={onDone}>Cancel</button></div>
    </div>
  );
}

/** One reply and, below it, its own replies (most upvoted first). */
function ReplyItem({ p, depth, tree, a }: { p: Proposal; depth: number; tree: Map<string, Proposal[]>; a: ThreadActions }) {
  const [replying, setReplying] = useState(false);
  const kids = tree.get(p.id) ?? [];
  if (p.moderation === "hidden") return (
    <div className="rp is-hidden">
      <div className="faint" style={{ fontSize: 12 }}>This reply is no longer shown.</div>
      {kids.length > 0 && <div className="thread">{kids.map((k) => <ReplyItem key={k.id} p={k} depth={depth + 1} tree={tree} a={a} />)}</div>}
    </div>
  );
  return (
    <div className={`rp ${p.moderation !== "visible" ? `is-${p.moderation}` : ""}`}>
      {p.moderation === "held" && <div className="mod-banner held"><b>Waiting for a moderator.</b> Only you can see this reply until it has been reviewed.</div>}
      {p.moderation === "returned" && <div className="mod-banner held"><b>Sent back for you to fix.</b> {p.moderationReason} <button className="btn sm" onClick={() => a.onFix(p)}>Edit and resubmit</button></div>}
      {p.moderation === "removed" && <div className="mod-banner removed"><b>Removed by a moderator.</b> {p.moderationReason} {p.appealStatus === "open" ? "Your appeal is waiting." : p.appealStatus === "upheld" ? "The removal stands." : <button className="btn sm" onClick={() => a.onAppeal(p)}>Appeal</button>}</div>}
      <div className="rp-text">{p.reason}</div>
      <div className="row">
        <span className="who">{p.authorVerified && <Icon name="shield" size={12} />} {p.authorProfile ? <Link href={`/people/${p.authorId}`} style={{ color: "inherit" }}>{p.author}</Link> : p.author}{p.mine ? " (you)" : ""}{!p.authorVerified && " · identity not verified"} · {a.ago(p.createdAt)}</span>
        <span className="spacer" />
        {p.moderation === "visible" && depth < REPLY_MAX_DEPTH && a.canAct && <button className="linkish" style={{ fontSize: 11.5 }} onClick={() => (a.signedIn ? setReplying(!replying) : a.onNeedSignIn())}>Reply</button>}
        {!p.mine && p.moderation === "visible" && (p.reported ? <span className="faint" style={{ fontSize: 11 }}>Reported</span>
          : <button className="linkish" style={{ color: "var(--faint)", fontWeight: 500, fontSize: 11.5 }} onClick={() => (a.signedIn ? a.onReport(p) : a.onNeedSignIn())}>Report</button>)}
        <button className={`support sm ${p.supported ? "on" : ""}`} aria-pressed={p.supported} aria-label={`Upvote, ${p.supportCount} so far`} disabled={a.pending || !a.canAct || p.moderation !== "visible"} onClick={() => a.onSupport(p)}><Icon name="up" size={12} /> {fmtNum(p.supportCount)}</button>
      </div>
      {replying && <ReplyBox parent={p} a={a} onDone={() => setReplying(false)} />}
      {kids.length > 0 && <div className="thread">{kids.map((k) => <ReplyItem key={k.id} p={k} depth={depth + 1} tree={tree} a={a} />)}</div>}
    </div>
  );
}

/** Discussion under a proposal: a reply button, and the thread once opened. */
export function Discussion({ root, tree, a }: { root: Proposal; tree: Map<string, Proposal[]>; a: ThreadActions }) {
  const total = countReplies(tree, root.id);
  const [open, setOpen] = useState(false);
  const [replying, setReplying] = useState(false);
  const kids = tree.get(root.id) ?? [];
  if (root.moderation !== "visible" && !total) return null;
  return (
    <div className="discussion">
      <div className="row">
        {total > 0 && <button className="linkish" style={{ fontSize: 12 }} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide replies" : `${total} repl${total === 1 ? "y" : "ies"}`}</button>}
        {root.moderation === "visible" && a.canAct && <button className="linkish" style={{ fontSize: 12 }} onClick={() => { if (!a.signedIn) return a.onNeedSignIn(); setReplying(!replying); setOpen(true); }}>Reply</button>}
      </div>
      {replying && <ReplyBox parent={root} a={a} onDone={() => setReplying(false)} />}
      {open && kids.length > 0 && <div className="thread">{kids.map((k) => <ReplyItem key={k.id} p={k} depth={1} tree={tree} a={a} />)}</div>}
    </div>
  );
}

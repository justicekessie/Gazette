"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { LegalEditor } from "@/components/LegalEditor";
import { Diff } from "@/components/Diff";
import { useToast } from "@/components/Toaster";
import { amendingBillTitle, draftAmendment, insertedLabel, partOf, provisionText, targets, type AmendKind, type AmendProvision, type AmendWork } from "@/lib/amend";
import { amendingBillAction, amendmentIdeaAction, amendmentToDraftAction } from "@/app/law-actions";

const KINDS: [AmendKind, string, string][] = [
  ["substitute", "Replace the wording", "New text for the whole provision or one part of it"],
  ["words", "Change some words", "Substitute or delete particular words"],
  ["insert", "Insert a new part", "Add a subsection after an existing one"],
  ["repeal", "Repeal", "Remove the provision, or one part of it"],
];

export function AmendStudio({ slug, preview, work, provision, who, drafts }: {
  slug: string; preview: boolean; work: AmendWork; provision: AmendProvision;
  who: "guest" | "mp" | "citizen" | "official"; drafts: { slug: string; title: string }[];
}) {
  const router = useRouter(); const toast = useToast();
  const part = partOf(work);
  const parts = targets(provision);
  const [kind, setKind] = useState<AmendKind>("substitute");
  const [target, setTarget] = useState<string | null>(parts[0] ?? null);
  const targetText = (t: string | null) => {
    if (!t) return provisionText(provision.blocks);
    const i = provision.blocks.findIndex((b) => b.label === t && b.level === 1);
    let j = i + 1; while (j < provision.blocks.length && !(provision.blocks[j].level <= 1 && provision.blocks[j].label)) j++;
    return provisionText(provision.blocks.slice(i, j)).replace(/^\(\w+\)\s*/, "");
  };
  const [text, setText] = useState(targetText(parts[0] ?? null));
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const pickTarget = (t: string | null) => { setTarget(t); if (kind === "substitute") setText(targetText(t)); };
  const pickKind = (k: AmendKind) => {
    setKind(k);
    if (k === "insert") { setTarget(parts[parts.length - 1] ?? null); setText(""); }
    if (k === "substitute") setText(targetText(target));
  };
  const d = useMemo(() => draftAmendment(work, provision, { kind, target, text, find, replace }), [work, provision, kind, target, text, find, replace]);
  const full = d.error ? "" : `${d.heading}\n${d.clause}`;

  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(drafts[0]?.slug ?? "");
  const [why, setWhy] = useState("");
  const run = (fn: () => Promise<{ ok: true; data: { slug?: string; id?: string } } | { ok: false; error: string }>, ok: string, go?: (d: { slug?: string; id?: string }) => string) => start(async () => {
    setError("");
    const r = await fn();
    if (!r.ok) return setError(r.error);
    toast(ok, "check");
    if (go) router.push(go(r.data));
  });
  const unit = work.kind === "constitution" ? "article" : "section";

  return (
    <div className="am-grid">
      <section className="am-now">
        <span className="lw-k">As it stands</span>
        <h2><span className="lw-num">{provision.num}.</span>{provision.heading}</h2>
        <div className="lw-blocks">
          {provision.blocks.map((b, i) => <p key={i} className={`lw-b l${b.level}${b.label ? " lab" : ""}${target && b.label === target && b.level === 1 ? " am-hit" : ""}`}>{b.label && <span className="lw-lab">({b.label})</span>}<span>{b.text}</span></p>)}
        </div>
        <Link className="am-back" href={`/law/${slug}${preview ? "?preview=1" : ""}#${provision.kind === "article" ? `art_${provision.num}` : `sec_${provision.num}`}`}>← Back to the {work.kind === "constitution" ? "Constitution" : "Act"}</Link>
      </section>

      <section className="am-work">
        <span className="lw-k">The change</span>
        <div className="am-kinds" role="radiogroup" aria-label="Kind of amendment">
          {KINDS.map(([k, t, s]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`am-kind${kind === k ? " on" : ""}`} onClick={() => pickKind(k)} disabled={k === "insert" && !parts.length}>
              <b>{t}</b><span>{s}</span>
            </button>
          ))}
        </div>

        <div className="am-target">
          <span className="lw-k">{kind === "insert" ? `After ${part}` : "Which part"}</span>
          <div className="am-chips">
            {kind !== "insert" && <button type="button" className={target === null ? "on" : ""} onClick={() => pickTarget(null)}>The whole {unit}</button>}
            {parts.map((t) => <button key={t} type="button" className={target === t ? "on" : ""} onClick={() => pickTarget(t)}>{part} ({t})</button>)}
          </div>
        </div>

        {kind === "substitute" && (
          <LegalEditor value={text} onChange={setText} base={targetText(target)} label={target ? `New ${part} (${target})` : `New ${unit} ${provision.num}`} clauseNum={undefined} rows={6} />
        )}
        {kind === "insert" && target && (
          <LegalEditor value={text} onChange={setText} label={`New ${part} (${insertedLabel(target, parts)})`} rows={5} />
        )}
        {kind === "words" && (
          <div className="am-words field">
            <label htmlFor="am-f">Words as they are now</label>
            <input id="am-f" type="text" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Copy the exact words from the text on the left" />
            <label htmlFor="am-r">Replace with <span className="muted">(leave empty to delete them)</span></label>
            <input id="am-r" type="text" value={replace} onChange={(e) => setReplace(e.target.value)} />
          </div>
        )}
        {kind === "repeal" && <p className="am-note">{target ? `${part[0].toUpperCase()}${part.slice(1)} (${target}) will be removed.` : `The whole ${unit} will be removed.`} Check what else refers to it.</p>}

        <div className="am-out">
          <div className="am-out-bar"><span className="lw-k">The amending clause</span>{!d.error && <button type="button" className="lw-cite" onClick={() => navigator.clipboard?.writeText(full).then(() => toast("Amending clause copied"))}>Copy</button>}</div>
          {d.error ? <p className="am-wait">{d.error}</p> : (
            <div className="am-clause"><b>{d.heading}</b>{d.clause.split("\n").map((l, i) => l ? <p key={i}>{l}</p> : null)}</div>
          )}
        </div>
        {!d.error && d.after !== d.before && (
          <div className="am-out">
            <div className="am-out-bar"><span className="lw-k">The {unit} as amended</span></div>
            <div className="am-diff"><LineDiff before={d.before} after={d.after} /></div>
          </div>
        )}
      </section>

      <aside className="am-send">
        <span className="lw-k">What next</span>
        {error && <div className="err" role="alert">{error}</div>}
        {who === "mp" && (
          <>
            {drafts.length > 0 && (
              <div className="am-card">
                <b>Add to a draft bill</b>
                <select value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Draft bill">{drafts.map((x) => <option key={x.slug} value={x.slug}>{x.title}</option>)}</select>
                <button className="btn primary sm" disabled={pending || !!d.error || !draft} onClick={() => run(() => amendmentToDraftAction(draft, { heading: d.heading, text: d.clause }), "Added to the draft bill", (r) => `/drafts/${r.slug}`)}>Add as a clause</button>
              </div>
            )}
            <div className="am-card">
              <b>Start an amending bill</b>
              <span className="am-sub">{amendingBillTitle(work)}, with this as its first operative clause.</span>
              <button className="btn sm" disabled={pending || !!d.error} onClick={() => run(() => amendingBillAction({ title: amendingBillTitle(work), summary: `Amends ${d.heading.replace(/^(Amendment|Repeal) of /, "")}.`, heading: d.heading, text: d.clause }), "Amending bill started", (r) => `/drafts/${r.slug}`)}>Start the bill</button>
            </div>
          </>
        )}
        {who === "citizen" && (
          <div className="am-card">
            <b>Send it to MPs as a bill idea</b>
            <label htmlFor="am-why" className="am-sub">Why the law should change: the problem it causes now.</label>
            <textarea id="am-why" rows={4} value={why} onChange={(e) => setWhy(e.target.value)} />
            <button className="btn primary sm" disabled={pending || !!d.error} onClick={() => run(() => amendmentIdeaAction({ title: `${d.heading}`.slice(0, 120), problem: why, proposal: `${d.heading}\n\n${d.clause}`, tags: work.citation }), "Sent as a bill idea", () => "/ideas")}>Send the idea</button>
          </div>
        )}
        {who === "guest" && <div className="am-card"><b>Sign in to use it</b><span className="am-sub">MPs can put the amendment in a draft bill; verified citizens can send it to MPs as a bill idea.</span><Link className="btn sm" href={`/signin?next=${encodeURIComponent(`/law/${slug}/amend/${provision.kind === "article" ? "art" : "sec"}_${provision.num}`)}`}>Sign in</Link></div>}
        {who === "official" && <div className="am-card"><span className="am-sub">Officials stay neutral, so they can draft and copy an amendment here but not propose one.</span></div>}
        <p className="am-fine">The clause follows the usual form for amending legislation. Have it checked by a legislative drafter before it goes into a bill.</p>
      </aside>
    </div>
  );
}

/** The provision before and after, line by line: changed lines show their tracked changes, added and removed lines are marked whole. */
function LineDiff({ before, after }: { before: string; after: string }) {
  const key = (l: string) => l.trim().match(/^\((\w+)\)/)?.[1] ?? null;
  const a = before.split("\n"), b = after.split("\n");
  const rows: { kind: "same" | "changed" | "added" | "removed"; from?: string; to?: string }[] = [];
  let i = 0;
  for (const line of b) {
    const k = key(line);
    const j = a.findIndex((x, n) => n >= i && (x === line || (k !== null && key(x) === k)));
    if (j < 0) { rows.push({ kind: "added", to: line }); continue; }
    for (; i < j; i++) rows.push({ kind: "removed", from: a[i] });
    rows.push(a[j] === line ? { kind: "same", to: line } : { kind: "changed", from: a[j], to: line });
    i = j + 1;
  }
  for (; i < a.length; i++) rows.push({ kind: "removed", from: a[i] });
  // Keep each level's indent: provisionText indents nested lines with two spaces per level.
  const pad = (l?: string) => ({ paddingLeft: `${6 + ((l ?? "").match(/^ */)![0].length / 2) * 26}px` });
  return (
    <div className="am-lines">
      {rows.map((r, n) => r.kind === "same" ? <div key={n} style={pad(r.to)}>{r.to}</div>
        : r.kind === "changed" ? <div key={n} className="chg" style={pad(r.to)}><Diff from={r.from!.trim()} to={r.to!.trim()} /></div>
        : r.kind === "added" ? <div key={n} className="add" style={pad(r.to)}>{r.to}</div>
        : <div key={n} className="del" style={pad(r.from)}>{r.from}</div>)}
      {!rows.length && <div className="del">The whole provision is repealed.</div>}
    </div>
  );
}

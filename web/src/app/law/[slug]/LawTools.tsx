"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toaster";
import { Modal } from "@/components/Modal";
import { correctLawAction, publishLawAction } from "@/app/law-actions";
import type { LawBlock } from "@/lib/services/law";

/** Copy a citation in the form bills use, e.g. "article 108 of the Constitution". */
export function CiteButton({ cite }: { cite: string }) {
  const toast = useToast();
  return <button type="button" className="lw-cite" onClick={() => navigator.clipboard?.writeText(cite).then(() => toast(`Copied: ${cite}`), () => toast("Copy failed", "info"))}>Copy citation</button>;
}

export function PublishLaw({ slug, versionId, example }: { slug: string; versionId: string; example: string }) {
  const router = useRouter(); const toast = useToast();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const go = () => start(async () => {
    setError("");
    const r = await publishLawAction(slug, versionId, note);
    if (!r.ok) return setError(r.error);
    toast("Published in the law library", "check");
    router.push(`/law/${slug}`);
  });
  return (
    <div className="lw-pub">
      <label htmlFor="lw-note" className="lw-k">What you checked it against</label>
      <textarea id="lw-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={example} />
      {error && <div className="err" role="alert">{error}</div>}
      <button type="button" className="btn primary" disabled={pending} onClick={go}>Publish for everyone to read</button>
    </div>
  );
}

export function CorrectText({ slug, versionId, eid, title, blocks, heading, label = "Correct text" }: { slug: string; versionId: string; eid: string; title: string; blocks: LawBlock[]; heading?: string | null; label?: string }) {
  const router = useRouter(); const toast = useToast();
  const [open, setOpen] = useState(false);
  // -1 is the heading.
  const [i, setI] = useState(blocks.length ? 0 : -1);
  const [text, setText] = useState(blocks[0]?.text ?? heading ?? "");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const save = () => start(async () => {
    setError("");
    const r = await correctLawAction(slug, { versionId, eid, blockIndex: i, text, note });
    if (!r.ok) return setError(r.error);
    toast("Correction recorded", "check");
    setOpen(false); setNote("");
    router.refresh();
  });
  return (
    <>
      <button type="button" className="lw-cite" onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title={`Correct ${title}`} eyebrow="Against the official print" onClose={() => setOpen(false)}
          footer={<><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" disabled={pending} onClick={save}>Record correction</button></>}>
          <div className="field">
            <label htmlFor="lc-b">Which part</label>
            <select id="lc-b" value={i} onChange={(e) => { const n = Number(e.target.value); setI(n); setText(n === -1 ? heading ?? "" : blocks[n]?.text ?? ""); }}>
              {heading && <option value={-1}>Heading: {heading.slice(0, 60)}</option>}
              {blocks.map((b, n) => <option key={n} value={n}>{b.label ? `(${b.label}) ` : ""}{b.text.slice(0, 70)}{b.text.length > 70 ? "…" : ""}</option>)}
            </select>
            <label htmlFor="lc-t">Text as in the official print</label>
            <textarea id="lc-t" rows={6} value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: "var(--serif)", fontSize: 15.5 }} />
            <label htmlFor="lc-n">What the correction is based on</label>
            <input id="lc-n" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Official print, page 3: comma, not full stop" />
          </div>
          <p className="panel-sub">The correction is shown under the article, with the text before and after, your note and your name.</p>
          {error && <div className="err" role="alert">{error}</div>}
        </Modal>
      )}
    </>
  );
}
